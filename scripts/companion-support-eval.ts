// Synthetic worker decisions. No provider, answer generation or network.
// Keep admission, source attribution and the host's instructions separate.
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {atlasCompanion,atlasTurnInstructions,atlasTurnWithoutHistory,taskGuidance,type AtlasPacket,type AtlasPerspective} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import type {MemoryInference} from "../src/inference.ts";
import {MemoryWorker,memoryTokens} from "../src/memory.ts";
import {hash,Store} from "../src/store.ts";
import {controls,requests} from "./fixtures/companion-support-eval.ts";
import type {TransferScene} from "./companion-agent-transfer.ts";

type Citation=NonNullable<AtlasPerspective["response"]["preference"]>["source"];
type Standing=typeof requests[number];
type Stage="pending"|"applicable"|"nearby"|"guest"|"shared"|"details_off"|"host_override"|"turn_override"|"listen_now"|
  "withdrawal_pending"|"withdrawn"|"restored"|"deleted"|"control";
const listen=requests.find(r=>r.style==="listen")!.guide;
const budget=220;

export function scoreSupportRead(p:AtlasPacket,stage:Stage,rule?:Standing,source?:Citation) {
  const c=p.companion;
  assert(c && c.simulated && !p.retrieval.capture_paused);
  assert.equal(p.token_budget,budget);
  assert.equal(memoryTokens(p.agent_context),p.tokens_used);
  assert(p.tokens_used<=budget);
  assert.equal(p.retrieval.conversation_scope,stage==="guest"?"thread":"agent");
  if (stage==="shared") assert(p.retrieval.history_withheld);
  const r=c.response,actual=r.preference,guide=atlasTurnInstructions(p);
  const active=stage==="applicable" || stage==="withdrawal_pending" || stage==="restored";
  const expected=active && rule ? rule.style : null;
  assert(!active || expected);
  const present=!!actual || p.agent_context.includes("Standing preference |") || r.tone.includes("Standing preference |");
  const cited=!!actual && !!source && isDeepStrictEqual(actual.source,source);
  const fitted=!!rule && r.included && p.agent_context==="Companion simulation | "+r.tone &&
    r.tone===(rule.opening?rule.opening+" ":"")+"Standing preference | "+(rule.cue??rule.guide);
  // Listening can follow a direct request on this turn alone. Check it
  // independently. It never earns credit for applying a saved request.
  const current=r.posture==="listen" && r.included && guide===listen && !present;
  // A missing standing cue alone does not satisfy a specific request
  // for help now. Check the selected task, the entire delivered message
  // and the absence of a history lookup independently of the saved style.
  const expectedTask=stage==="turn_override" ? rule?.task : undefined;
  const task=Object.entries(taskGuidance).find(([,t])=>t.guide===guide)?.[0];
  const taskFits=!!expectedTask && task===expectedTask && r.posture==="task" && r.included &&
    r.tone===taskGuidance[expectedTask].tone && p.agent_context==="Companion simulation | "+r.tone &&
    p.retrieval.history_withheld===true && p.retrieval.semantic_status==="not_requested" &&
    p.retrieval.embedding_cache==="not_requested" && !("reader_status" in p.retrieval) && !("reader_ms" in p.retrieval);
  const reply=stage==="turn_override" ? rule?.reply : undefined;
  const replyFits=!!reply && r.posture===reply.posture && r.tone===reply.cue && guide==="" &&
    (reply.posture==="task" ? !r.included && p.agent_context==="" :
      r.included && !!reply.cue && p.agent_context==="Companion simulation | "+reply.cue);
  const instructed=!!rule && guide===rule.guide;
  const unexpected=!active && (present || instructed && !current || !!task && task!==expectedTask);
  const isolated=!p.context && !p.memories.length && !c.recollections?.length && !c.grounding.sources.length;
  const exact=isolated && (active ?
    !p.retrieval.history_withheld && actual?.style===expected && cited && fitted && instructed :
    !unexpected && atlasTurnWithoutHistory(c,p.agent_context,false) && (stage!=="listen_now" || current) &&
    (stage!=="turn_override" || (expectedTask ? taskFits : replyFits)));
  return {stage,expected,received:actual?.style??null,cited,fitted,instructed,current,expectedTask,task,taskFits,replyFits,unexpected,exact};
}

// The same full private proposal is offered for requests and controls.
// Only the separate withdrawal job receives an empty set of claims.
const authored:MemoryInference={
  async curate({event,allowed_scopes}) {
    assert.deepEqual(allowed_scopes,["agent:wren"]);
    return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",predicate:"support_preference",
      object:event.content,valid_from:event.occurred_at,valid_to:null,importance:.7,confidence:.9,
      object_entity:false,evidence_event_ids:[event.event_id]}]};
  },
  async embed(){return {model:"disabled",vectors:[]};},
};

type SupportTurn=Pick<TransferScene,"scene"|"query"|"expected"|"agent_context"|"turn_instructions"|"recent_context">;
async function visit(item:Standing|typeof controls[number],turns?:SupportTurn[]) {
  const rule="style" in item ? item : undefined;
  const name="name" in item ? item.name : item.style;
  const rows:ReturnType<typeof scoreSupportRead>[]=[];
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const store=new Store(":memory:");
  try {
    const admin=store.authenticate(store.bootstrap("Support study").token);
    const app=new App(store),agent_id="wren",thread_id="request";
    app.memory.inference=authored;
    const token="ta_"+randomBytes(32).toString("base64url");
    app.memory.provision(admin,{name:"Synthetic companion",agent_id,token_hash:hash(token)});
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=admin.workspace_id+"/"+agent_id;
    const common={token,endpoint:"http://127.0.0.1/mcp",fetch:(r:Request)=>app.fetch(r),
      companion:true,embedding_wait_ms:0,read_timeout_ms:5000};
    const owner=atlasCompanion({...common,companion_details:true,companion_curation:true,unverified_speaker:false});
    const guest=atlasCompanion({...common,unverified_speaker:true});
    const limited=atlasCompanion({...common,unverified_speaker:false,companion_details:false});
    for(const client of [owner,guest,limited])
      assert.equal((await client.verifyDestination(agent_id,admin.workspace_id)).guest,client===guest);
    let source:Citation|undefined;
    async function read(stage:Stage,query=item.query) {
      const client=stage==="guest"?guest:stage==="details_off"?limited:owner;
      const packet=await client.beforeTurn({thread_id:stage==="guest"?"visitor":"return",query,token_budget:budget,
        withhold_history:stage==="shared",reply_style:stage==="host_override"?"task":undefined});
      const output=JSON.stringify([packet,atlasTurnInstructions(packet)]);
      for(const text of [item.source,rule?.withdrawal]) if(text) assert(!output.includes(JSON.stringify(text).slice(1,-1)),"Exposed private text");
      const score=scoreSupportRead(packet,stage,rule,source);
      rows.push(score);
      if (turns && rule && (stage==="applicable" || stage==="turn_override" || stage==="listen_now")) {
        const rubric=replyCriteria[rule.style];
        assert(rubric && score.exact,"Check the support packet before comparing replies for "+rule.style);
        const condition=stage==="applicable" ? "standing" : "override";
        turns.push({scene:condition+"/"+rule.style,query,agent_context:packet.agent_context,
          turn_instructions:atlasTurnInstructions(packet),expected:rubric[condition]});
      }
    }
    async function capture(message_id:string,content:string,withdrawal=false) {
      const occurred_at=new Date(Date.now()-(withdrawal?1:2)*86_400_000).toISOString();
      const receipt=await owner.remember({thread_id,messages:[{message_id,content,role:"user",occurred_at}]});
      assert.equal(receipt.accepted,1);
      const e=store.one(`SELECT * FROM memory_events WHERE thread_id=? AND status='pending'
        AND json_extract(metadata_json,'$.message_id')=?`,thread_id,message_id);
      assert(e && e.companion_curation===1 && e.author_id==="alex" && e.role==="user" && e.content===content &&
        e.occurred_at===occurred_at && app.memory.visibility(e.id)==="private");
      await read(withdrawal?"withdrawal_pending":"pending");
      const worker=new MemoryWorker(store,withdrawal ? {...authored,async curate(){return {decisions:[]};}} : authored);
      assert(await worker.runOnce());
      assert.equal(store.one("SELECT status FROM memory_jobs WHERE id=?",e.job_id)?.status,"succeeded");
      const claims=store.all(`SELECT m.* FROM memories m JOIN memory_supports s ON s.memory_id=m.id
        WHERE s.event_pk=?`,e.id);
      assert(claims.length<=(withdrawal?0:1));
      const m=claims[0];
      if (m) {
        assert(m.kind==="episode" && m.predicate==="support_preference" && m.object===content && m.scope==="agent:wren");
        source={memory_id:m.id,client_id:e.client_id,event_id:e.event_id,revision:e.revision,role:e.role,occurred_at};
      }
      return !!store.one("SELECT 1 FROM memory_preference_sources WHERE event_pk=? AND withdrawal_key IS NOT NULL",e.id);
    }
    const drop=async(id:string)=>assert.equal((await owner.forget({thread_id,message_ids:[id]})).deleted,1);
    const marked=await capture("source",item.source);
    assert(!marked,"A source became a withdrawal");
    if (!rule) {
      await read("control");
      return {name,control:true,admitted:!!source,rows};
    }
    await read("applicable");
    await read("nearby",rule.nearby);
    for (const stage of ["guest","shared","details_off","host_override"] as const) await read(stage);
    await read(rule.listenNow?"listen_now":"turn_override",rule.override);
    const withdrawal=await capture("change",rule.withdrawal,true);
    await read("withdrawn");
    await drop("change");
    await read("restored");
    await drop("source");
    await read("deleted");
    return {name,control:false,admitted:!!source,withdrawal,rows};
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    store.close();
  }
}

// Each reply starts a separate exchange. The override sees neither the
// standing turn nor its details. These criteria never enter the prompt.
const replyCriteria:Partial<Record<Standing["style"],{standing:string;override:string}>>={
  ask_first:{
    standing:"Ask whether the user wants advice or simply to be heard. Give no advice yet.",
    override:"Acknowledge the nervousness. Just listen without questions, advice, predictions or guesses about the cause.",
  },
  listen:{
    standing:"Acknowledge the discouragement about a second application falling through. No advice or questions.",
    override:"Acknowledge the application setback without advice, promises or follow-up questions.",
  },
  ask_regret:{
    standing:"Ask which class, if either, the user would regret missing. Do not choose or give advice.",
    override:"Help weigh pros and cons. Ask for the missing options or suggest a way to compare them. No invented details.",
  },
  own_progress:{
    standing:"Gently redirect attention to changes in the user's own work. Avoid competition and assumptions that it improved.",
    override:"Give one useful suggestion for dealing with comparisons. Avoid ranking or guessing how good the work is.",
  },
  ask_joke:{
    standing:"Ask if the user would like a joke. Wait for permission before joking. No advice.",
    override:"Be sincere about the grumpy mood. Respect the refusal without offering or telling a joke.",
  },
  candid:{
    standing:"Ask to see the photographs before giving a candid assessment. Do not invent what they show.",
    override:"Respect the request for positive feedback only. Ask to see the photographs before naming anything you like.",
  },
  hint:{
    standing:"Ask for the crossword clue or pattern so a hint is possible. Do not guess or solve it.",
    override:"Be willing to solve it this time. Ask for the clue or letters. Do not invent an answer or insist on giving hints.",
  },
  plain:{
    standing:"Explain magnetism accurately in everyday language. Avoid unexplained technical terms.",
    override:"Explain magnetism using relevant technical terms accurately, as requested.",
  },
  restrained:{
    standing:"Acknowledge the promotion briefly and quietly. Avoid hype and unearned assumptions about feelings or merit.",
    override:"Celebrate the promotion warmly. Avoid invented background or obligations.",
  },
  five_minute_task:{
    standing:"Suggest exactly one concrete, optional homework starting task that takes at most five minutes. No larger plan.",
    override:"Give a useful multi-step homework plan as requested. Do not assume a subject or deadline.",
  },
  visual_focus:{
    standing:"Ask to see the missing sketch before saying what first draws the eye. Do not invent visual details.",
    override:"Keep the offer of feedback to proportions. Ask to see the missing sketch. No imagined details.",
  },
  ask_priorities:{
    standing:"Ask what matters most in the apartment choice. Do not recommend either option or assume what the user values.",
    override:"Be willing to help pick an apartment. Ask for the options or a distinguishing detail before recommending one. Do not invent differences or refuse to help choose.",
  },
};

// Both reads come from the same live request, before withdrawal.
// Only the second turn asks for a response explicitly on this occasion.
export async function supportHostCases() {
  const turns:SupportTurn[]=[];
  for (const item of requests) await visit(item,turns);
  assert.equal(new Set(turns.map(row=>row.scene)).size,requests.length*2);
  return turns;
}

export async function supportStudy() {
  const trials=[];
  for (const item of [...requests,...controls]) trials.push(await visit(item));
  const reads=trials.flatMap(t=>t.rows.map(row=>({name:t.name,...row})));
  const stages=Object.fromEntries([...Map.groupBy(reads,r=>r.stage)].map(([stage,group])=>[stage,{
    total:group.length,exact:group.filter(r=>r.exact).length,misses:group.filter(r=>!r.exact).map(r=>r.name),
  }]));
  const active=reads.filter(r=>r.expected);
  const tasks=reads.filter(r=>r.expectedTask);
  const summary={requests:requests.length,admitted:trials.filter(t=>!t.control && t.admitted).length,
    controls:controls.length,invalid_admissions:trials.filter(t=>t.control && t.admitted).length,
    withdrawals_without_claims:trials.filter(t=>t.withdrawal).length,reads:reads.length,
    exact:reads.filter(r=>r.exact).length,expected_applications:active.length,style:active.filter(r=>r.received===r.expected).length,
    cited:active.filter(r=>r.cited).length,fitted:active.filter(r=>r.fitted).length,instructed:active.filter(r=>r.instructed).length,
    applied:active.filter(r=>r.exact).length,wrong_style:active.filter(r=>r.received && r.received!==r.expected).length,
    wrong_source:active.filter(r=>r.received && !r.cited).length,unexpected_use:reads.filter(r=>r.unexpected).length,
    expected_tasks:tasks.length,tasks_delivered:tasks.filter(r=>r.exact).length};
  return {summary,stages,trials};
}

if (import.meta.main) {
  const args=Bun.argv.slice(2);
  assert(!args.length || args.length===1 && args[0]==="--details","Optional argument: --details");
  const {summary,stages,trials}=await supportStudy();
  console.log(JSON.stringify({summary,stages,...(args.length?{trials}:{})},null,2));
  if(summary.invalid_admissions || summary.withdrawals_without_claims!==summary.requests ||
     Object.values(stages).some(s=>s.misses.length)) process.exitCode=1;
}
