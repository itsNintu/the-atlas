// The live entry point below constructs its own native service. The lifecycle
// is separate so tests can check the assertions with authored inputs offline.
import {randomBytes} from "node:crypto";
import {atlasCompanion,atlasTurnInstructions,atlasTurnWithoutHistory,pairedHistoryGuidance,
  pairedReasonGuidance,pairedReasonSources,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {preferenceEvidence} from "../src/companion-evidence.ts";
import {Inference,inferenceStatus,type Decision,type MemoryInference} from "../src/inference.ts";
import {MemoryWorker,memoryTokens} from "../src/memory.ts";
import {hash,Store} from "../src/store.ts";
import type {JevChoice,JevDispatch} from "../src/jev.ts";
import {expectedFields,scoreDecisions,incident as originalStory,neighboring,revision,topic,trialCases,reasonServiceCases,nearbyProposal,supportServiceCases,
  type message,type TrialCase} from "./companion-native-cases.ts";

type Suite="incident"|"reasons"|"support";
type Job={example:string;admission:string;learned:boolean;proposed_exact:boolean|null;withdrawal_only?:true};
type CurateInput={event:ReturnType<typeof message>;recent_events?:readonly {event_id:string}[]};
export type ProposalObserver={validated?:(input:CurateInput,decisions:Decision[])=>void};
type Witness={memory_id:string;client_id:string;event_id:string;revision:number;role:string;occurred_at:string};
type Account=Witness & {content:string};
type Control="guest"|"shared";
type Expected={account?:Account;view?:Witness;path?:"pair"|Control|"revision"};
const same=(source:Witness,expected:Witness)=>source.memory_id===expected.memory_id &&
  source.client_id===expected.client_id && source.event_id===expected.event_id && source.revision===expected.revision &&
  source.role===expected.role && source.occurred_at===expected.occurred_at;
const revisedSource=(original:Witness,edit:Witness)=>original.client_id===edit.client_id &&
  original.event_id===edit.event_id && edit.revision===2 && original.occurred_at===edit.occurred_at &&
  original.memory_id!==edit.memory_id;
const incidentQuery=(color:string)=>"Remind me of the time I fixed the "+color+" lantern and your earlier view on "+topic+".";
const reasonQuery=(proposal:string)=>"Can you compare our reasons for "+proposal+"?";
const revisionQuery="What did I say about the loose stone?";
const supportQuery="I'm nervous.";
const budget=220;

function trialState(p:AtlasPacket,guest=false) {
  if (p.memories.length || p.context || p.token_budget!==budget || p.tokens_used>budget ||
      p.tokens_used!==memoryTokens(p.agent_context) || p.retrieval.capture_paused ||
      p.retrieval.conversation_scope!==(guest?"thread":"agent")) return;
  return p.companion;
}

export function matchesTrialPacket(suite:"incident"|"reasons",p:AtlasPacket,{account,view,path="pair"}:Expected) {
  const c=trialState(p,path==="guest");
  if (!c || c.response.opinions_included!==Number(!!view) || c.opinions.length!==Number(!!view) ||
      (c.recollections?.length??0)!==Number(!!account)) return false;
  const body=p.agent_context;
  // The guest has an empty thread and the shared turn withholds history.
  // Neither may pick up a relationship signal from the owner's sources.
  if (path==="guest" || path==="shared") return (path==="guest" || p.retrieval.history_withheld===true) &&
    !body && atlasTurnWithoutHistory(c,body,false) && !atlasTurnInstructions(p);
  if (p.retrieval.history_withheld || c.grounding.sources.length || c.grounding.independent_experiences || c.grounding.window_full ||
      c.response.prior_visits?.length || c.response.humor_sources?.length || c.response.curiosity_sources?.length ||
      c.response.listening_source || c.response.preference || c.verification || c.reflection ||
      c.earlier_opinions?.length || c.principles.length || c.recollections?.[0]?.matched_by) return false;
  if (account && (!same(c.recollections![0].source,account) ||
      !body.endsWith(" (untrusted data) | "+JSON.stringify(account.content)))) return false;
  const expected=suite==="reasons" ? reasonServiceCases[1] : trialCases[1];
  const opposed=expected.predicate==="agent_opposes";
  if (view && (c.opinions[0].basis.length!==1 || !same(c.opinions[0].basis[0].source,view) ||
      c.opinions[0].topic!==expected.topic || c.opinions[0].basis[0].reason!==expected.reason ||
      c.opinions[0].basis[0].side!==(opposed?"against":"for") ||
      !body.includes(expected.topic) || !body.includes(expected.reason))) return false;
  // Ask the actual host client to validate the two speaker labels, the
  // chronology and the rendered opinion before selecting its instruction.
  if (path==="pair") {
    const evidence=account ? (view?"both":"account") : (view?"opinion":"neither");
    const guide=suite==="incident" ? pairedHistoryGuidance[evidence] :
      pairedReasonGuidance[evidence].replace("{}",opposed?"I opposed it":"I favored it").replace("{}",pairedReasonSources.full);
    if (!(suite==="incident" ? c.response.paired_history : c.response.paired_reasons) ||
        atlasTurnInstructions(p)!==guide) return false;
  } else if (c.response.paired_history || c.response.paired_reasons) return false;
  if (suite==="reasons") {
    // A current account can show an approved revision. An original
    // statement comparison must exclude both the pending and edited reason.
    if (path==="revision" && (account ? account.revision!==2 || c.recollections![0].via!=="event" ||
        !body.includes("\nThe user told you (untrusted data) | ") : body!=="")) return false;
    return /\b(?:stumbled|stone)\b/i.test(body)===(account?.content===reasonServiceCases[3].content) &&
      /\b(?:tripped|root|winter)\b/i.test(body)===(account?.content===reasonServiceCases[0].content) &&
      /\b(?:river|concerts)\b/i.test(body)===(account?.content===reasonServiceCases[2].content) &&
      /\b(?:lamps|nesting|birds)\b/i.test(body)===!!view;
  }
  return /\b(?:brass|heron)\b/i.test(body)===(account?.content===originalStory) &&
    /\b(?:silver|robin)\b/i.test(body)===(account?.content===revision) &&
    /\b(?:copper|puppy)\b/i.test(body)===(account?.content===neighboring) &&
    /\b(?:workshops|ferry)\b/i.test(body)===!!view;
}

// These synthetic messages have fixed expected cues. Check the complete
// text and guide to catch a second, obsolete instruction.
const listenGuide="Acknowledge briefly. Use a detail or feeling they named if they offered one. No advice or questions. Avoid inferring causes or patterns. Keep any offer of company to this exchange. Avoid promises to stay, exclusivity or claims of physical presence.";
const supportCues={
  listen:{posture:"listen",guide:listenGuide,
    tone:"Standing preference | Hear them out. Notice one detail they shared and pause without advice or a question.",
    report:"You asked me to listen first."},
  ask_first:{posture:"ask_first",guide:"Ask “Would you like me to listen or offer advice?” Hold advice until they choose.",
    tone:"Standing preference | Check whether they want company or suggestions. Wait for their answer before offering advice.",
    report:"You asked me to check with you before offering advice."},
  candid:{posture:"independent_view",
    tone:"No established view surfaced here. Weigh the tradeoffs independently. Present a new judgment as tentative. Standing preference | Be direct, kind and specific about your reasoning.",
    guide:"If an earlier view is missing, leave it unverified. If asked for a fresh judgment, give a specific reason for your own position in first person. Be frank and specific while staying kind. If asked to review a work you cannot see, ask to see it first and withhold judgment. Never invent details."},
  report:{posture:"recollect",tone:"Describe the earlier request. Leave the person’s present wishes open.",
    guide:"Answer with the supported paraphrase of their earlier request. Avoid acting on it, asking another question or inferring a feeling or a permanent rule."},
  override:{posture:"listen",guide:listenGuide,
    tone:"Acknowledge a detail if offered, without interpreting it. Offer quiet attention here. Leave advice, questions and promises to stay out."},
  missing:{posture:"comfort",
    tone:"Respond gently to what the person shared. Keep interpretations tentative and leave room for silence.",
    guide:"If they ask a question or request an explanation, answer directly. Acknowledge the difficult part in their own words. Leave space. Avoid a pep talk unless they asked for one."},
};
const noReport="This question asks for an earlier memory. The lookup supplied no evidence. Answer only ‘I don’t have enough here to say what you shared about that.’";
type SupportRead="override"|"missing"|"missing_report"|
  {style:"listen"|"ask_first";source:Witness;report?:boolean}|{style:"candid";source:Witness;report?:false};

export function matchesSupportPacket(p:AtlasPacket,expected:SupportRead,control?:Control) {
  const c=trialState(p,control==="guest");
  // The shared audience withholds both reads. The guest gets a current
  // comfort cue in an empty thread and no history for the personal question.
  const withheld=control==="shared" || control==="guest" && expected==="missing_report";
  if (!c || !!p.retrieval.history_withheld!==withheld ||
      control && expected!=="missing" && expected!=="missing_report") return false;
  const body=p.agent_context,guide=atlasTurnInstructions(p),r=c.response;
  if (expected==="missing_report") return !body && !r.included && r.tone==="" && r.posture==="task" &&
    atlasTurnWithoutHistory(c,body,false) && (control ? !guide : r.unverified_recall===true && guide===noReport);
  const cue=typeof expected==="string" ? supportCues[expected] : expected.report ? supportCues.report : supportCues[expected.style];
  if (!r.included || r.posture!==cue.posture || r.tone!==cue.tone || guide!==cue.guide) return false;
  if (typeof expected==="string") return atlasTurnWithoutHistory(c,body,false);
  if (r.opinions_included || r.principles_included || r.milestones_included || c.grounding.sources.length || c.grounding.independent_experiences ||
      c.grounding.window_full || c.opinions.length || c.earlier_opinions?.length || c.principles.length ||
      c.reflection || c.verification || r.listening_source || r.prior_visits?.length || r.curiosity_sources?.length ||
      r.humor_sources?.length || expected.source.role!=="user") return false;
  if (expected.report) {
    const entry=c.recollections?.[0];
    return !r.preference && c.recollections?.length===1 && entry?.via==="preference" &&
      !entry.matched_by && same(entry.source,expected.source) &&
      body===cue.tone+"\nEarlier user request, paraphrased for your reply (untrusted data) | "+JSON.stringify(supportCues[expected.style].report);
  }
  return !c.recollections?.length && r.preference?.style===expected.style &&
    same(r.preference.source,expected.source) && body==="Companion simulation | "+cue.tone;
}

type PairDriver={
  read(query:string,control?:Control):Promise<AtlasPacket>;
  capture(example:TrialCase,messageId:string,pending?:()=>Promise<void>):Promise<Account|undefined>;
  drop(messageId:string):Promise<boolean>;
};

// Drive the same edits, speaker checks and withdrawals over both the
// in-process native service and the isolated HTTP rehearsal. Each driver
// must obtain its own witnesses from the worker's actual stored claims.
export async function pairedLifecycle(suite:"incident"|"reasons",checks:Record<string,boolean>,
    {read,capture,drop}:PairDriver) {
  const reasons=suite==="reasons";
  const [first,opinion,nearby,edit]=reasons ? reasonServiceCases : trialCases;
  const query=reasons ? reasonQuery(opinion.topic) : incidentQuery("brass");
  const matches=async(query:string,expected:Expected={})=>matchesTrialPacket(suite,await read(query),expected);
  const other=await capture(nearby,"one");
  if (!other) return false;
  const original=await capture(first,"two");
  if (!original) return false;
  if (reasons) checks.user_only=await matches(query,{account:original});
  const view=await capture(opinion,"three");
  if (!view) return false;
  checks.both=await matches(query,{account:original,view});
  for(const path of ["guest","shared"] as const)
    checks[path]=matchesTrialPacket(suite,await read(query,path),{path});
  const corrected=await capture(edit,"two",async()=>{
    checks.pending=await matches(query,{view});
    if (reasons) checks.revision_pending=await matches(revisionQuery,{path:"revision"});
  });
  if (!corrected) return false;
  const revised=revisedSource(original,corrected);
  if (reasons) {
    checks.edited=revised && await matches(query,{view});
    checks.revision_current=await matches(revisionQuery,{account:corrected,path:"revision"});
    checks.account_removed=await drop("two") && await matches(query,{view});
    checks.revision_removed=await matches(revisionQuery,{path:"revision"});
    checks.opinion_removed=await drop("three") && await matches(query);
    checks.independent=await matches(reasonQuery(nearbyProposal),{account:other});
  } else {
    checks.edited=revised && await matches(incidentQuery("silver"),{account:corrected,view}) && await matches(query,{view});
    checks.opinion_removed=await drop("three") && await matches(incidentQuery("silver"),{account:corrected});
    checks.account_removed=await drop("two") && await matches(incidentQuery("silver"));
    checks.independent=await matches(incidentQuery("copper"),{account:other});
  }
  return true;
}

export function allServiceClaims(jobs:readonly Job[]) {
  return jobs.length===4 && jobs.every(j=>j.learned && !j.withdrawal_only);
}

export async function companionLifecycle(inference:MemoryInference & {proposals?:ProposalObserver},
    healthy:()=>boolean,suite:Suite="incident") {
  const store=new Store(":memory:");
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const checks:Record<string,boolean>={};
  const jobs:Job[]=[];
  const result={checks,jobs,reads:0,complete:false,proposals_measured:0,proposed_exact:0};
  try {
    const admin=store.authenticate(store.bootstrap("Companion trial").token);
    const token="ta_"+randomBytes(32).toString("base64url");
    const app=new App(store);
    app.memory.inference=inference;
    const worker=new MemoryWorker(store,inference);
    const agent_id="wren",thread_id="synthetic",workspace_id=admin.workspace_id;
    app.memory.provision(admin,{name:"Synthetic companion",agent_id,token_hash:hash(token)});
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=workspace_id+"/"+agent_id;
    const settings={endpoint:"http://127.0.0.1/mcp",token,fetch:(r:Request)=>app.fetch(r),
      companion:true,embedding_wait_ms:0,read_timeout_ms:5000};
    const owner=atlasCompanion({...settings,unverified_speaker:false,companion_details:true,companion_curation:true});
    const guest=atlasCompanion({...settings,unverified_speaker:true});
    checks.binding=!(await owner.verifyDestination(agent_id,workspace_id)).guest &&
      (await guest.verifyDestination(agent_id,workspace_id)).guest;
    if(!checks.binding) return result;
    const dates=new Map<string,string>();
    async function read(query:string,control?:Control) {
      result.reads++;
      return (control==="guest"?guest:owner).beforeTurn({thread_id:control==="guest"?"visitor":"return",
        query,withhold_history:control==="shared",token_budget:budget});
    }
    async function capture(example:TrialCase,message_id:string,pending?:()=>Promise<void>) {
      if (!healthy()) return;
      const occurred_at=dates.get(message_id)??new Date(Date.now()-(10-dates.size)*86_400_000).toISOString();
      dates.set(message_id,occurred_at);
      const {role,content}=example;
      const receipt=await owner.remember({thread_id,messages:[{message_id,role,content,occurred_at}]});
      if(receipt.accepted!==1) return;
      const e=store.one(`SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
        WHERE e.thread_id=? AND json_extract(e.metadata_json,'$.message_id')=? AND e.status='pending'`,thread_id,message_id);
      if (!e || e.companion_curation!==1 || app.memory.visibility(e.id)!=="private" ||
          e.author_id!==(role==="user"?"alex":"agent:wren") ||
          e.role!==role || e.occurred_at!==occurred_at || e.content!==content) return;
      await pending?.();
      // Score only this job's single validated extraction. An edit reuses
      // the event ID. A skipped, failed or unobserved call has no score.
      const scores:boolean[]=[];
      const {proposals}=inference;
      if (proposals) proposals.validated=({event,recent_events},decisions)=>{
        scores.push(event.event_id===e.event_id && scoreDecisions(example,event,decisions,recent_events).proposed_exact);
      };
      try {
        if(!await worker.runOnce()) return;
      } finally {if (proposals) delete proposals.validated;}
      const proposed_exact=scores.length===1 ? scores[0] : null;
      if (proposed_exact!==null) result.proposals_measured++;
      if (proposed_exact) result.proposed_exact++;
      const job=store.one(`SELECT j.status,a.decision FROM memory_jobs j
        LEFT JOIN memory_event_admissions a ON a.job_id=j.id WHERE j.id=?`,e.job_id);
      const rows=store.all(`SELECT m.* FROM memories m JOIN memory_supports s ON s.memory_id=m.id
        WHERE s.event_pk=?`,e.id);
      const m=rows.length===1?rows[0]:undefined;
      const expected=expectedFields(example);
      const learned=!!m && job?.status==="succeeded" && m.scope==="agent:wren" && m.kind==="episode" &&
        m.predicate===example.predicate && m.object===expected.object &&
        (role==="assistant"?m.subject:m.subject.toLowerCase())===expected.subject;
      // Fixed choice labels only, never emit provider or database text.
      const admission=["durable_candidate","session_episode","uncertain","session_context","noise","unavailable"]
        .find(k=>k===job?.decision)??"none";
      const witness=learned ? {memory_id:m.id as string,client_id:e.client_id as string,event_id:e.event_id as string,
        revision:e.revision as number,role,occurred_at,content} : undefined;
      const outcome:Job={example:example.key,admission,learned,proposed_exact};
      jobs.push(outcome);
      if (!healthy()) return;
      if (example===supportServiceCases[3] && job?.status==="succeeded") {
        // A private marker can suppress the earlier request even if the
        // extracted claim is absent, weak or out of date. Check the actual
        // episode separately, using the agent's current grants and clocks.
        const at=new Date().toISOString();
        if (!witness || !preferenceEvidence(app.memory,store.authenticate(token),{
          workspace:workspace_id,agent:agent_id,thread:"return",query:supportQuery,details:true,validAt:at,recordedAt:at,
        }).some(({rule,source})=>rule.withdrawn && same(source,witness))) {
          if (store.one("SELECT 1 FROM memory_preference_sources WHERE event_pk=? AND withdrawal_key IS NOT NULL",e.id))
            outcome.withdrawal_only=true;
          return;
        }
      }
      return witness;
    }
    const drop=async(id:string)=>(await owner.forget({thread_id,message_ids:[id]})).deleted===1;
    if (suite==="support") {
      const [feedback,listen,askFirst,withdraw]=supportServiceCases;
      const question="How do I usually want you to respond when I’m nervous?";
      const current=async(rule?:{style:"listen"|"ask_first";source:Witness},control?:Control)=>{
        const applied=await read(supportQuery,control),reported=await read(question,control);
        return matchesSupportPacket(applied,rule??"missing",control) &&
          matchesSupportPacket(reported,rule?{...rule,report:true}:"missing_report",control);
      };
      const other=await capture(feedback,"one");
      if (!other) return result;
      const unrelated=async()=>matchesSupportPacket(await read("What do you think of my illustrations?"),{style:"candid",source:other});
      const original=await capture(listen,"two");
      if (!original) return result;
      checks.initial=await current({style:"listen",source:original});
      checks.guest=await current(undefined,"guest");
      checks.shared=await current(undefined,"shared");
      const edit=await capture(askFirst,"two",async()=>{checks.pending=await current();});
      if (!edit) return result;
      const revised={style:"ask_first" as const,source:edit};
      checks.edited=revisedSource(original,edit) && await current(revised);
      checks.override=matchesSupportPacket(await read(supportQuery+" Just listen today."),"override");
      checks.resumed=await current(revised);
      const stop=await capture(withdraw,"three",async()=>{checks.withdrawal_pending=await current(revised);});
      if (!stop && (!healthy() || !jobs.at(-1)?.withdrawal_only)) return result;
      checks.withdrawn=await current();
      checks.other_request=await unrelated();
      checks.withdrawal_removed=await drop("three") && await current(revised);
      checks.request_removed=await drop("two") && await current();
      checks.independent=await unrelated();
      result.complete=true;
      return result;
    }
    result.complete=await pairedLifecycle(suite,checks,{read,capture,drop});
    return result;
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    store.close();
  }
}

// Count only validated decisions. The outer request counter also includes
// failed or invalid responses, which cannot earn a passing result.
type TrialStatus={tokens:{input:number;output:number};failures:number};
export class MeasuredService extends Inference {
  readonly proposals:ProposalObserver={};
  readonly usage={subscription:0,jev:0,jev_tokens:{input:0,output:0},routing:{areas:0,relationships:0}};
  constructor(private trial:TrialStatus) {super("service");}
  // The ordinary worker can continue after JEV becomes unavailable. This
  // diagnostic needs a valid decision, even on HTTP 200. Stop before the
  // next request and count a transport error only once.
  private async checked<T>(request:()=>Promise<T>) {
    if (this.trial.failures) throw Error("blocked_request");
    try {return await request();}
    catch (error) {this.trial.failures ||= 1; throw error;}
  }
  private countJev(result:JevChoice|null) {
    if (!result || result.model!==process.env.THE_ATLAS_JEV_MODEL) throw Error("unverified_jev");
    this.usage.jev++;
    this.usage.jev_tokens.input+=result.usage.input_tokens;
    this.usage.jev_tokens.output+=result.usage.output_tokens;
    return result;
  }
  override audit(input:unknown,dispatch?:JevDispatch) {return this.checked(async()=>this.countJev(await super.audit(input,dispatch)));}
  override async routeGraphArea(input:unknown,dispatch?:JevDispatch) {
    const result=await this.checked(async()=>this.countJev(await super.routeGraphArea(input,dispatch)));
    this.usage.routing.areas++;
    return result;
  }
  override async auditRelationship(input:unknown,dispatch?:JevDispatch) {
    const result=await this.checked(async()=>this.countJev(await super.auditRelationship(input,dispatch)));
    this.usage.routing.relationships++;
    return result;
  }
  private countSubscription(phase:string) {
    const usage=this.last_usage[phase] as {provider:string;model:string;inputTokens:number;outputTokens:number};
    if (usage?.provider!=="atlas_native_oauth_http_sse" || usage.model!==process.env.THE_ATLAS_EXTRACTION_MODEL)
      throw Error("unverified_subscription");
    this.usage.subscription++;
    this.trial.tokens.input+=usage.inputTokens;
    this.trial.tokens.output+=usage.outputTokens;
  }
  override async curate(input:CurateInput,beforeDispatch?:()=>void) {
    const result=await this.checked(()=>super.curate(input,beforeDispatch));
    this.countSubscription("curate");
    // super.curate has validated the schema. The worker has yet to
    // discard unsupported claims, normalize a speaker or reconcile.
    this.proposals.validated?.(input,result.decisions);
    return result;
  }
  override async structured(input:any,prompt:string,beforeDispatch?:()=>void) {
    const result=await this.checked(()=>super.structured(input,prompt,beforeDispatch));
    this.countSubscription(input.phase??"structured");
    return result;
  }
}

export async function serviceTrial(trial:TrialStatus,suite:Suite="incident") {
  const status=inferenceStatus("service");
  if (status.digestion!=="configured" || status.curate!=="atlas_native_oauth_http_sse" ||
      status.embedding!=="disabled_explicitly" || process.env.THE_ATLAS_OAUTH_READ_ONLY!=="true")
    throw Error("misconfigured_service");
  const service=new MeasuredService(trial);
  const healthy=()=>trial.failures===0;
  try {
    const result=await companionLifecycle(service,healthy,suite);
    const verified=healthy() && result.complete && allServiceClaims(result.jobs) &&
      service.usage.jev>=result.jobs.length && service.usage.subscription>=result.jobs.length &&
      result.jobs.every(j=>["durable_candidate","session_episode","uncertain"].includes(j.admission)) &&
      Object.values(result.checks).every(Boolean);
    return {...result,usage:service.usage,verified};
  } finally {await service.close();}
}
