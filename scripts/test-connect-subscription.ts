#!/usr/bin/env bun
// Run in a separate process. Only --subscription-service allows provider
// requests. Two disposable Connect clients talk to a fresh Atlas on loopback.
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {isAbsolute,join} from "node:path";
import {Client,enroll} from "../plugins/atlas-memory/scripts/client.ts";
import {control,manage} from "../plugins/atlas-memory/scripts/controls.ts";
import {loadCredential,request} from "../plugins/atlas-memory/scripts/wire.ts";
import {App} from "../src/app.ts";
import {TYPESAFE_JEV_URL,validJevTrialKey} from "../src/config.ts";
import {inferenceStatus,type MemoryInference} from "../src/inference.ts";
import {readJevKeyFile} from "../src/jev-key-file.ts";
import {MemoryWorker} from "../src/memory.ts";
import {inspectReadOnlySignIn} from "../src/native-luna.ts";
import {Store} from "../src/store.ts";
import {MeasuredService} from "./companion-native-service.ts";
import {trialProvider} from "./test-companion-native.ts";

const luna="gpt-6-luna",jev="jev-1.14.0";
function requireCheck(value:unknown):asserts value {
  if(!value)throw Error("trial_failed");
}
// Failure-only diagnostics: use allowlisted labels, never the source, query,
// provider response, claim text, IDs, raw error or an unvalidated status.
const label=(value:unknown,...allowed:string[])=>allowed.find(k=>k===value)??"other";
function claimShape(row:any,preference:boolean){
  const kind=label(row.kind,"assertion","episode","hypothesis");
  if(!preference)return {kind};
  const words=(v:string)=>v.toLowerCase().match(/[a-z]+/g)?.join(" ")??"";
  const p=words(row.predicate),v=words(row.object);
  const field=/^(?:prefers?|preference|preferred|favou?rite)$/.test(p)?"generic":
    /\btea\b/.test(p)?(/\bbreakfast\b/.test(p)?"item_and_setting":"item"):
    /\b(?:drink|beverage)s?\b/.test(p) && /\bbreakfast\b/.test(p)?"setting_and_category":
    /\bbreakfast\b/.test(p)?(/\bfor breakfast\b/.test(p)?"for_setting":
      /\bat breakfast\b/.test(p)?"at_setting":"setting"):"other";
  const value=/\btea for breakfast$/.test(v)?"item_for_setting":/\btea at breakfast$/.test(v)?"item_at_setting":
    /\btea with breakfast$/.test(v)?"item_with_setting":/\btea\b/.test(v)?
      (/\bbreakfast\b/.test(v)?"item_and_setting":"item"):/\bbreakfast\b/.test(v)?"setting":"other";
  return {kind,subject:words(row.subject)==="alex"?"owner":"other",field,value};
}
type Diagnostic={check:string;state?:string;count?:number;matches?:number;effective?:boolean;claim?:ReturnType<typeof claimShape>};
export function progress(){
  return {stage:"configuration",diagnostic:undefined as Diagnostic|undefined,failures:0,enrolled:0,learned:0,confirmed:0,abstained:0,
    shared:false,followup:false,negative:false,isolated:false,corrected:false,withdrawn:false,revoked:false};
}

// The lifecycle is callable with authored decisions for offline tests. Only
// the entry point below can evaluate live transport and validated usage.
export async function connectLifecycle(inference:MemoryInference,p:ReturnType<typeof progress>,
    allowLoopback:(origin:string)=>void){
  p.stage="workspace";
  const home=mkdtempSync(join(tmpdir(),"atlas-connect-"));
  const close:Array<()=>unknown>=[];
  try {
    const store=new Store(":memory:");
    close.push(()=>store.close());
    const app=new App(store);
    app.memory.inference=inference;
    const worker=new MemoryWorker(store,inference);
    const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:r=>app.fetch(r)});
    close.push(()=>server.stop(true));
    const url=server.url.origin;
    allowLoopback(url);
    const admin=join(home,"owner.json"),owner=store.bootstrap("Synthetic Connect");
    writeFileSync(admin,JSON.stringify(owner),{flag:"wx",mode:0o600});
    p.stage="enrollment";
    async function bind(name:string){
      const file=join(home,name+".json");
      const binding=await enroll(admin,file,url,name,name,"personal");
      const client=new Client(loadCredential(file,name),join(home,name),{timeout_ms:5000,token_budget:900});
      close.push(()=>client.close());
      const status=await client.doctor();
      requireCheck(status.connected && status.capture==="attested" && status.credential &&
        status.workspace===owner.workspace_id && status.principal===binding.principal_id &&
        status.grants?.read.includes("user:alex") && status.grants.read.includes("agent:"+name));
      p.enrolled++;
      return {client,credential:status.credential as string,principal:status.principal};
    }
    const first=await bind("portable-one"),second=await bind("portable-two");
    requireCheck(first.principal!==second.principal && first.credential!==second.credential);
    const left=first.client,right=second.client;
    async function say(client:Client,stage:string,text:string,value:string,visibility:"private"|"shared"="shared"){
      p.stage=stage;
      const diag:Diagnostic=p.diagnostic={check:"capture"};
      const {agent_id,client_id}=client.cred;
      const occurred_at=new Date(Date.now()-(5-p.learned)*86400000).toISOString();
      requireCheck(client.capture({source:stage,session:stage,occurred_at,producer:"owner_input",revision:1,
        text,visibility})==="captured" && await client.box.flush(3000)===1);
      const e=store.one(`SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
        WHERE e.agent_id=? AND e.client_id=? AND e.thread_id=? AND e.status='pending'`,
        agent_id,client_id,client.box.thread(stage));
      requireCheck(e && e.content===text && e.occurred_at===occurred_at && e.author_id==="alex" &&
        e.role==="user" && e.revision===1 && app.memory.visibility(e.id)===visibility);
      diag.check="worker";
      requireCheck(await worker.runOnce() && !p.failures);
      p.stage=stage+"_admission";
      const admission=store.one("SELECT decision FROM memory_event_admissions WHERE job_id=?",e.job_id);
      diag.check="admission";
      diag.state=label(admission?.decision,"durable_candidate","session_episode","uncertain","noise","session_context","unavailable");
      requireCheck(admission && ["durable_candidate","session_episode","uncertain"].includes(admission.decision));
      p.stage=stage+"_learned";
      const job=(await client.doctor()).last_job;
      diag.check="job";
      diag.state=label(job?.status,"succeeded","failed","retry","skipped","cancelled","queued","running");
      requireCheck(job?.current && job.status==="succeeded" && job.attempts===1 && Number(job.learned)>0);
      const scope=visibility==="shared"?"user:alex":"agent:"+agent_id;
      const claims=store.all(`SELECT m.* FROM memories m JOIN memory_supports s ON s.memory_id=m.id
        WHERE s.event_pk=?`,e.id);
      const matching=claims.filter(m=>m.object.toLowerCase().includes(value));
      diag.check="learned_scope";
      diag.count=claims.length;
      diag.matches=matching.length;
      requireCheck(claims.every(m=>m.scope===scope));
      diag.check="learned_value";
      requireCheck(matching.length===1);
      const claim=claimShape(matching[0],visibility==="shared");
      p.learned++;
      return {claim,id:matching[0].id as string,client_id,event_id:e.event_id as string,occurred_at,value,scope};
    }
    type Claim=Awaited<ReturnType<typeof say>>;
    async function read(client:Client,stage:string,query:string,claim?:Claim,session=stage){
      p.stage=stage;
      const diag:Diagnostic=p.diagnostic={check:"recall",claim:claim?.claim};
      const d=await client.recall({session,turn:stage,query});
      diag.state=label(d.state,"ready","abstained","failed","duplicate","skipped","withheld","enrollment_required");
      diag.count=d.count;
      requireCheck(!p.failures && d.recall_id);
      if(!claim){
        diag.check="abstention";
        requireCheck(d.state==="abstained" && !d.context && !d.count && d.tokens_used===0);
        p.abstained++;
        p.diagnostic=undefined;
        return;
      }
      diag.check="selection";
      if(d.state!=="ready" || d.count!==1){
        const m=store.one("SELECT * FROM memories WHERE id=?",claim.id);
        const at=new Date().toISOString();
        diag.effective=!!m && !!app.memory.effective(m,at,at);
        throw Error("trial_failed");
      }
      let context="";
      diag.check="confirmation";
      requireCheck(await client.emit(session,d,s=>{context=s}));
      diag.check="injection";
      requireCheck(client.injected(session,stage,d.recall_id));
      diag.check="packet";
      const [row]=JSON.parse(context.split("\n")[2]);
      const source=row.source;
      const fact=row.fact.split(" (never-true")[0].toLowerCase();
      requireCheck(row.id===claim.id && !row.conflict && !row.historical && fact.includes(claim.value) &&
        (stage!=="corrected" || !fact.includes("bergamot")));
      diag.check="citation";
      requireCheck(source.client===claim.client_id &&
        source.revision===1 && source.role==="user" && source.speaker==="alex" && source.occurred_at===claim.occurred_at);
      diag.check="inspection";
      const proof=await control(client,"why",[claim.id]);
      diag.check="support";
      const [support]=proof.supports;
      requireCheck(proof.effective && proof.scope===claim.scope && proof.support_count===1 &&
        support.method==="curation" && support.event_id===claim.event_id && support.client_id===claim.client_id &&
        support.revision===source.revision && support.author_id===source.speaker && support.role===source.role &&
        support.occurred_at===source.occurred_at && support.observed_at===source.observed_at);
      p.confirmed++;
      p.diagnostic=undefined;
      return proof;
    }

    const tea="What tea do I prefer for breakfast?",glazing="Which glazing does Pomelo use?";
    const previous=await say(left,"preference","I always prefer bergamot tea for breakfast.","bergamot");
    await read(right,"shared",tea,previous);
    p.shared=true;
    await read(right,"followup","How do you know?",previous,"shared");
    p.followup=true;
    await read(right,"unrelated","What is the elevation of the highest peak in the Pyrenees?");
    p.negative=true;
    const secret=await say(right,"private","I chose marigold glazing for my private Pomelo project.","marigold","private");
    await read(right,"private_control",glazing,secret);
    await read(left,"private_denied",glazing);
    p.stage="private_inspection";
    const denied=await request(left.cred,"/v1/memory/inspect",3000,JSON.stringify({
      agent_id:left.cred.agent_id,memory_id:secret.id}));
    requireCheck(denied.status===404 && denied.code==="not_found");
    p.isolated=true;
    const current=await say(right,"correction",
      "Correction to my breakfast tea preference. My earlier mention of bergamot was a mistake. I always prefer jasmine tea.","jasmine");
    const review=await read(left,"corrected",tea,current);
    p.stage="correction_link";
    requireCheck(store.one("SELECT 1 FROM memory_changes WHERE target_id=? AND replacement_id=? AND type='correction'",
      previous.id,current.id));
    p.corrected=true;
    p.stage="withdrawal";
    requireCheck(review.withdrawal?.sources===2);
    const removal=await control(left,"forget",[current.id,current.scope,review.proof_sha256]);
    requireCheck(removal.forgotten===2);
    await read(right,"forgotten",tea);
    await read(right,"independent",glazing,secret);
    p.withdrawn=true;

    // Issue an offer before revocation. Confirmation must reach Atlas and
    // fail authorization, even if the original local deadline is still open.
    p.stage="revocation";
    const offered=await right.recall({session:"pending",turn:"first",query:glazing});
    requireCheck(offered.state==="ready" && offered.context.includes(secret.id));
    await manage("revoke",admin,url,[second.credential]);
    let delivered=false;
    requireCheck(!await right.emit("pending",offered,()=>{delivered=true}) && !delivered &&
      right.box.get("blocked")==="auth_lost");
    const revoked=await right.doctor();
    requireCheck(!revoked.connected && revoked.status===401 && (await left.doctor()).connected);
    p.revoked=true;
  } finally {
    try {for(const f of close.reverse())await f();}
    finally {rmSync(home,{recursive:true,force:true});}
  }
}

const result={...progress(),state:"not_run",mode:"unconfigured",embeddings:false,
  requests:{subscription:0,jev:0},tokens:{input:0,output:0},elapsed_ms:0,
  usage:undefined as MeasuredService["usage"]|undefined,
  failure:undefined as {provider:"subscription"|"jev";http_status:number|null}|undefined};
async function main(){
  const [mode,home,file]=process.argv.slice(2);
  if(process.argv.length!==5 || !["--subscription-check","--subscription-service"].includes(mode) ||
     !isAbsolute(home) || !isAbsolute(file))return;
  result.mode=mode==="--subscription-check"?"subscription_configuration":"subscription_connect";
  result.stage="jev";
  const key=readJevKeyFile(file);
  if(!validJevTrialKey(key) || [process.env.THE_ATLAS_PROVIDER_API_KEY,process.env.THREADATLAS_PROVIDER_API_KEY,
    process.env.OPENAI_API_KEY].includes(key))return;
  result.stage="oauth";
  const signIn=await inspectReadOnlySignIn(home,key);
  if(signIn.expiresAt<=Date.now()+60000)return;
  if(signIn.jevConflict){result.stage="jev";return;}
  if(mode==="--subscription-check"){
    result.state="configured_offline";
    result.stage="complete";
    return;
  }
  result.state="failed";
  result.stage="route";
  for(const name of Object.keys(process.env))
    if(/^(?:THE_ATLAS_|THREADATLAS_|ATLAS_|OPENAI_|CODEX_|(?:HTTP|HTTPS|ALL)_PROXY$|BUN_CONFIG_VERBOSE_FETCH)/i.test(name))
      delete process.env[name];
  Object.assign(process.env,{
    THE_ATLAS_NATIVE_WORKER:"true",THE_ATLAS_WORKER:"true",THE_ATLAS_CODEX_HOME:home,
    THE_ATLAS_OPENAI_ROUTE:"subscription",THE_ATLAS_OAUTH_READ_ONLY:"true",THE_ATLAS_EXTRACTION_MODEL:luna,
    THE_ATLAS_CODEX_REASONING_EFFORT:"low",THE_ATLAS_EMBEDDING_DISABLED:"true",THE_ATLAS_INFERENCE_TIMEOUT_MS:"60000",
    THE_ATLAS_JEV_API_KEY:key,THE_ATLAS_JEV_URL:TYPESAFE_JEV_URL,THE_ATLAS_JEV_MODEL:jev,
  });
  const start=performance.now(),original=globalThis.fetch;
  let local="";
  globalThis.fetch=(async(input:unknown,init?:RequestInit)=>{
    if(local && typeof input==="string" && input.startsWith(local+"/v1/") && init?.redirect==="manual")
      return original(input,{...init,proxy:false,verbose:false});
    const provider=trialProvider(input,init,signIn.accountId,key);
    if(!provider || result.failures || result.requests.jev+result.requests.subscription>=32){
      result.failures++;
      throw Error("blocked_request");
    }
    result.requests[provider]++;
    try{
      const r=await original(input as string,{...init,proxy:false,verbose:false,tls:{rejectUnauthorized:true}});
      if(!r.ok){
        result.failures++;
        result.failure??={provider,http_status:r.status};
      }
      return r;
    }catch{
      result.failures++;
      result.failure??={provider,http_status:null};
      throw Error("request_failed");
    }
  }) as typeof fetch;
  const service=new MeasuredService(result);
  result.usage=service.usage;
  try{
    const status=inferenceStatus("service");
    requireCheck(status.digestion==="configured" && status.openai_route==="subscription" &&
      status.curate==="atlas_native_oauth_http_sse" && status.admission==="jev_single_decision_pipeline" &&
      status.embedding==="disabled_explicitly" && status.model===luna);
    await connectLifecycle(service,result,origin=>{local=origin;});
    result.stage="accounting";
    const usage=service.usage;
    requireCheck(!result.failures && result.learned===3 && usage.subscription>=result.learned && usage.jev>=result.learned &&
      usage.subscription===result.requests.subscription && usage.jev===result.requests.jev);
  }finally{
    globalThis.fetch=original;
    delete process.env.THE_ATLAS_JEV_API_KEY;
    result.elapsed_ms=Math.round(performance.now()-start);
    await service.close();
  }
  result.stage="complete";
  result.state="passed_service";
}

if(import.meta.main){
  try{await main();}
  catch{if(result.state==="failed")result.failures ||= 1;}
  console.log(JSON.stringify(result));
  if(result.stage!=="complete")process.exitCode=result.state==="not_run"?2:1;
}
