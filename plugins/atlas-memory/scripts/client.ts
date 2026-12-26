import {keyOf,PROTOCOL,type Credential,type Http,type Speech,type Snapshot,request,machineText,verifyPacket,scrub,evidence,instant} from "./wire.ts";
import { legacyDiagnosis } from "./enrollment.ts";
export { enroll, upgrade } from "./enrollment.ts";
import { Outbox } from "./outbox.ts";

export type Options={timeout_ms?:number;token_budget?:number;project?:string;retention_days?:number};
export type Question=Snapshot&{session:string;turn:string;query:string;recent?:{role:"user"|"assistant";content:string}[]};
export type Delivery={context:string;recall_id?:string;tokens_used:number;count:number;epoch?:number;state:string};
const empty=(state:string):Delivery=>({context:"",state,tokens_used:0,count:0});
const limited=(v:number|undefined,def:number,max:number)=>Number.isFinite(v)?Math.max(0,Math.min(max,Math.floor(v!))):def;
const bounded=(x:unknown):x is string=>typeof x==="string" && x.length<=512 && !!x.trim();
const uuid=/^[a-z]+_[a-f0-9-]{36}$/;
type JobStatus={status:string;current?:boolean;learned?:number;attempts?:number;error?:string};

/** The adapter supplies typed, authenticated host events. Never parse a transcript as a command. */
export class Client {
  readonly box:Outbox;
  private issued=new WeakMap<Delivery,{session:string;turn:string;deadline:number;project:string}>();
  constructor(readonly cred:Credential,dir:string,readonly options:Options={}){
    this.box=new Outbox(dir,cred,options.retention_days);
  }
  close(){this.box.close()}
  observes(){return !process.env.ATLAS_CAPTURE_HOST || process.env.ATLAS_CAPTURE_HOST===this.cred.client_id}
  capture(s:Speech){return this.observes()?this.box.capture(s,this.options.project):"ignored" as const}
  enabled(session:string,project=this.options.project){
    return (this.options.project===undefined||this.options.project===project)&&
      (project===undefined||typeof project==="string"&&!!project.trim()&&project.length<=4096&&!project.includes("\0"))&&
      this.observes()&&!this.box.get("blocked")&&!this.box.disabled(session,project);
  }
  private project(){return this.box.projectKey(this.options.project)}
  async recall(q:Question):Promise<Delivery>{
    const box=this.box,c=this.cred;
    const budget=limited(this.options.token_budget,700,1200);
    const ms=limited(this.options.timeout_ms,1500,5000);
    if(!q||Object.keys(q).some(k=>!["session","turn","query","recent","valid_at","recorded_at"].includes(k))||
      !bounded(q.session)||!bounded(q.turn)||typeof q.query!=="string"||machineText(q.query)||
      q.valid_at!==undefined&&!instant(q.valid_at)||q.recorded_at!==undefined&&!instant(q.recorded_at)||
      !this.enabled(q.session)||!budget||!ms){
      box.tick("recall_skipped");return empty("skipped");
    }
    const epoch=box.get("privacy_epoch")||0,project=this.project();
    if(!box.atomic(()=>!box.replyParent(q.session,q.turn)&&box.reserve(q.session,q.turn))){
      box.tick("recall_duplicate");return empty("duplicate");
    }
    const prior=Array.isArray(q.recent)?q.recent.slice(-2).filter(x=>x&&Object.keys(x).every(k=>k==="role"||k==="content")&&
      ["user","assistant"].includes(x.role)&&
      typeof x.content==="string" && !machineText(x.content)).map(x=>({role:x.role,content:scrub(x.content).slice(-600)})):[];
    const started=performance.now();
    const r=await request(c,"/v1/recall",ms,JSON.stringify({agent_id:c.agent_id,thread_id:box.thread(q.session),
      protocol:c.protocol,client_id:c.protocol?c.client_id:undefined,
      capture_epoch:c.protocol?(box.get("capture_epoch")??0):undefined,
      valid_at:q.valid_at,recorded_at:q.recorded_at,
      max_embedding_ms:c.protocol?Math.floor(ms*0.6):undefined,
      query:scrub(q.query).slice(0,16000),recent_context:prior,session_start:false,token_budget:budget,
      response_format:"native-v1",delivery_format:"evidence-v1"}));
    const details={http:r.status,ms:Math.round(performance.now()-started)};
    const packet=verifyPacket(r,budget,c,q);
    if(!packet || c.protocol && !packet.framed){
      if(r.status===401||r.status===403)box.block(r.status===401?"auth_lost":"grant_denied");
      box.audit("recall_failure",q.session,details);
      return empty("failed");
    }
    // A legacy profile can keep private custody during an explicit
    // transition. It cannot re-confirm a packet or bind reply lineage.
    if(!c.protocol&&packet.context){box.tick("enrollment_required");return empty("enrollment_required")}
    if(!this.enabled(q.session)||project!==this.project()||epoch!==(box.get("privacy_epoch")||0))return empty("withheld");
    const semantic=r.data?.retrieval?.semantic_status;
    if(semantic==="embedding_timeout"||semantic==="available")box.tick(semantic==="available"?"embedding_ok":"embedding_timeout");
    else if(semantic&&semantic!=="disabled"&&semantic!=="not_requested")box.tick("embedding_failed");
    box.audit("recall",q.session,{...details,hits:packet.memories.length,tokens:packet.tokens_used});
    const d=Object.freeze({context:evidence(packet),count:packet.memories.length,tokens_used:packet.tokens_used,
      state:packet.context?"ready":"abstained",recall_id:packet.recall_id,epoch});
    if(d.context){
      this.issued.set(d,{session:q.session,turn:q.turn,deadline:started+ms,project});
      // A possible dependency is conservative. It is not an injection receipt.
      if(c.protocol)box.set("answer:"+keyOf(q.session,q.turn),{id:d.recall_id,project,expires:Date.now()+2*86400000});
    }
    return d;
  }
  private async confirm(session:string,recall_id:string,ms:number,continuation=false){
    if(ms<1||!Number.isFinite(ms))return false;
    const c=this.cred;
    const r=await request(c,"/v1/memory/confirm",ms,JSON.stringify({
      agent_id:c.agent_id,client_id:c.client_id,protocol:c.protocol,thread_id:this.box.thread(session),
      capture_epoch:this.box.get("capture_epoch")??0,recall_id,continuation:continuation||undefined}));
    if(r.status===401||r.status===403)this.box.block(r.status===401?"auth_lost":"grant_denied");
    return r.data?.current===true&&r.data.recall_id===recall_id;
  }
  /** Transfer a single offer between two trusted callbacks. Only the ID,
   * privacy generation and remaining deadline cross the process boundary
   * on disk. The host must keep the evidence private until acceptOffer. */
  transfer(session:string,d:Delivery){
    const grant=this.issued.get(d);
    if(!grant||session!==grant.session||!this.cred.protocol)return false;
    this.issued.delete(d);
    return this.box.atomic(()=>{
      const key="answer:"+keyOf(session,grant.turn),entry=this.box.get(key);
      const ms=Math.floor(grant.deadline-performance.now()),started=Date.now();
      if(ms<1||entry?.id!==d.recall_id||entry.project!==grant.project||grant.project!==this.project()||!this.enabled(session)||
         d.epoch!==(this.box.get("privacy_epoch")||0))return false;
      this.box.set(key,{...entry,offer:{started,deadline:started+ms,epoch:d.epoch}});
      return true;
    });
  }
  async acceptOffer(session:string,turn:string,id:string,claim:()=>boolean){
    if(!id||!this.cred.protocol)return false;
    const key="answer:"+keyOf(session,turn);
    // Consume before the network boundary. Another callback or process
    // may neither place in parallel nor revive an interrupted placement.
    const offer=this.box.atomic(()=>{
      const entry=this.box.get(key);
      if(entry?.id!==id||entry.project!==this.project()||!entry.offer||entry.emitted)return;
      this.box.set(key,{...entry,offer:undefined});
      return entry.offer;
    });
    const eligible=()=>offer&&offer.started<=Date.now()&&offer.deadline>Date.now()&&
      offer.epoch===(this.box.get("privacy_epoch")||0)&&this.enabled(session);
    if(!eligible()||!await this.confirm(session,id,Math.min(850,offer.deadline-Date.now()))){
      this.box.tick("delivery_withheld");return false;
    }
    return this.box.atomic(()=>{
      const actual=this.box.get(key);
      if(!eligible()||actual?.id!==id||actual.project!==this.project()||actual.emitted||!claim())return false;
      this.box.set(key,{...actual,emitted:Date.now(),epoch:offer.epoch});
      this.box.tick("emitted");return true;
    });
  }
  /** Revalidate once before handing evidence to a host. No cache of packet text. */
  async emit(session:string,d:Delivery,write:(s:string)=>unknown){
    const grant=this.issued.get(d);
    if(!grant||session!==grant.session)return false;
    this.issued.delete(d);
    const live=()=>performance.now()<grant.deadline&&this.project()===grant.project&&this.enabled(session)&&
      d.epoch===(this.box.get("privacy_epoch")||0);
    if(!d.context||!live())return false;
    const c=this.cred;
    if(c.protocol){
      if(!d.recall_id||!await this.confirm(session,d.recall_id,grant.deadline-performance.now())||!live()){
        this.box.tick("delivery_withheld");return false;
      }
    }
    if(write(d.context)===false)return false;
    this.box.atomic(()=>{
      if(c.protocol){
        const key="answer:"+keyOf(session,grant.turn),prior=this.box.get(key);
        if(prior?.id===d.recall_id)this.box.set(key,{...prior,emitted:Date.now(),epoch:d.epoch});
      }
      this.box.tick("emitted");
    });
    return true;
  }
  // An adapter may report insertion separately from receiving a packet.
  // This remains a host receipt, never evidence that a model used a fact.
  injected(session:string,turn:string,id:string){
    if(!bounded(session)||!bounded(turn)||!bounded(id))return false;
    const box=this.box;
    return box.atomic(()=>{
      const entry=box.get("answer:"+keyOf(session,turn));
      if(!entry?.emitted||entry.id!==id||entry.project!==this.project()||entry.emitted<Date.now()-3600000||
        entry.epoch!==(box.get("privacy_epoch")||0)||!this.enabled(session)||
        !box.reserve(session,"injected:"+turn))return false;
      box.tick("injected");return true;
    });
  }
  /** Confirm a continuation of an already delivered packet. No tool data
   * or prior input leaves the host, and there is no new recall selection. */
  async continuing(session:string,turn:string,epoch:number,id:string){
    const c=this.cred;
    const live=()=>{
      const source=this.box.get("answer:"+keyOf(session,turn));
      return source?.id===id&&source.project===this.project()&&source.epoch===epoch&&source.emitted&&source.expires>Date.now()&&
        this.enabled(session)&&epoch===(this.box.get("privacy_epoch")||0);
    };
    if(!c.protocol||!id||!live())return false;
    return await this.confirm(session,id,850,true)&&live();
  }
  async packet(q:Question) {
    const d=await this.recall(q);
    if(!d.context||await this.emit(q.session,d,()=>{}))return d;
    return empty("withheld");
  }
  static async legacyDoctor(file:string,dir:string,host:"hermes"|"claude-code"){
    const checked=await legacyDiagnosis(file,host);
    if(!checked)return;
    const client=new Client(checked.credential,dir);
    try{return await client.report(checked.response)}finally{client.close()}
  }
  async doctor(){
    return this.report(await request(this.cred,"/v1/memory/connector",2500));
  }
  private async report(h:Http){
    const c=this.cred,d=h.data;
    if(!d || d.protocol!==PROTOCOL || d.agent_id!==c.agent_id ||
       (!c.protocol&&(d.capture!=="legacy"||d.proof_verified!==false)) || (c.protocol &&
       (d.capture!=="attested" || d.proof_verified!==true || c.client_id!==d.client_id || d.sharing!==c.sharing))||
       !uuid.test(d.workspace_id)||!uuid.test(d.principal_id)||!uuid.test(d.credential_id)||
       !Number.isSafeInteger(d.capture_epoch)||d.capture_epoch<0||
       !["read","write","delete"].every(a=>Array.isArray(d.grants?.[a]))){
      if(h.status===401||h.status===403)this.box.block(h.status===401?"auth_lost":"grant_denied");
      return {connected:false,code:h.code??"bad_discovery",status:h.status,local:this.box.status()};
    }
    const grants=Object.fromEntries(["read","write","delete"].map(a=>[a,d.grants[a].filter((x:string)=>
      ["agent:"+c.agent_id,"user:alex","business:alex"].includes(x)) as string[]]));
    const statuses=["queued","running","retry","skipped","succeeded","failed","cancelled"];
    const recent=["owner_input","assistant_reply","peer_message","declared"].map(k=>[k,this.box.get("last_job:"+k)]);
    const last=this.box.get("last_job");
    const ids=[...new Set([last,...recent.map(([,v])=>v)].filter(v=>typeof v==="string"&&uuid.test(v)))];
    const jobs=new Map<string,JobStatus>(await Promise.all(ids.map(async id=>{
      const v=(await request(c,"/v1/memory/jobs/"+id,1800)).data;
      if(v?.job_id===id&&statuses.includes(v.status)&&Number.isSafeInteger(v.learned)&&Number.isSafeInteger(v.attempts))
        return [id,{status:v.status,current:v.current===true,learned:v.learned,attempts:v.attempts,
          error:/^[a-z][a-z0-9_]{1,64}$/.test(v.error_code??"")?v.error_code:undefined}] as const;
      return [id,{status:"unavailable"}] as const;
    })));
    const latest=Object.fromEntries(recent.filter(([,v])=>jobs.has(v)).map(([k,v])=>[k,jobs.get(v)]));
    const providers=Object.fromEntries(Object.entries(d.providers??{}).filter(([k])=>["luna","jev"].includes(k))
      .map(([k,v]:[string,any])=>[k,["available","held","not_configured","probing","unavailable"].includes(v?.state)?v.state:"unknown"]));
    const needsAuthorization=d.capture_epoch!==(this.box.get("capture_epoch")??0);
    if(needsAuthorization)this.box.block("grant_denied");
    const local=this.box.status();
    const current_jobs=Object.fromEntries(statuses.filter(k=>Number.isSafeInteger(d.remote?.current_jobs?.[k])&&
      d.remote.current_jobs[k]>=0).map(k=>[k,d.remote.current_jobs[k]]));
    const remote=d.remote?.current_jobs?{current_jobs,active:["queued","retry","running"].reduce((n,k)=>n+(current_jobs[k]||0),0),
      last_accepted_at:Date.parse(d.remote.last_accepted_at)||null,
      next_probe_at:Object.fromEntries(Object.keys(providers).map(k=>[k,Date.parse(d.providers[k].next_probe_at)||null]))}:undefined;
    const alerts:string[]=[];
    if(["worker_disabled","native_required","native_auth_required","jev_required","embedding_required","provider_url_invalid","provider_setting_invalid"].includes(d.digestion))
      alerts.push(d.digestion);
    if(local.signal==="quiet"||local.signal==="clock_skew")alerts.push(local.signal);
    if(local.activity.clock_adjusted?.last_at>Date.now()-86400000)alerts.push("clock_adjusted");
    for(const kind of ["embedding_timeout","embedding_failed"])if(local.activity[kind]?.last_at>
      Math.max(Date.now()-86400000,local.activity.embedding_ok?.last_at??0))alerts.push(kind);
    if(local.blocked)alerts.push(local.blocked);
    if(needsAuthorization)alerts.push("reauthorization_required");
    if(!grants.write.includes("agent:"+c.agent_id))alerts.push("write_disabled");
    if(local.retry_until)alerts.push("rate_limited");
    if(local.unconfirmed_deletions||local.unconfirmed_erasures)alerts.push("deletion_unconfirmed");
    if(local.quarantined||local.outbox.quarantined)alerts.push("quarantine");
    if((local.oldest_ms??0)>=3600000)alerts.push("old_queue");
    if(local.legacy_detected)alerts.push("legacy_outbox_present");
    if(Object.values(providers).includes("held"))alerts.push("provider_hold");
    if(current_jobs.failed)alerts.push("failed_jobs");
    return {connected:true,protocol:d.protocol,capture:d.capture==="attested"?"attested":"legacy",
      workspace:d.workspace_id,principal:d.principal_id,agent:c.agent_id,client:c.client_id,
      credential:d.credential_id,capture_epoch:d.capture_epoch,reauthorization_required:needsAuthorization,
      grants,providers,last_job:jobs.get(last),latest,remote,alerts,local};
  }
}
