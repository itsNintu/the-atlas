import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {atlasCompanion,atlasTurnInstructions,type AtlasTurn,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:300};
const trust="Do you think you can trust me now?";
const change="What have I done differently since our disagreement?";
const amends="Have I made things right between us?";
const conduct="Is it me you resent or what I did?";
const falseReport="I told the steering group you supported my proposal even though you objected.";
const fixed="I’m sorry I claimed you endorsed my proposal. I told the steering group I’d misrepresented you.";
type Studio=ReturnType<typeof companionFixture>;
function tell(f:Studio,id:string,day:number,passage:string) {
  const {decision,e}=f.seed(id,at(day),passage,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),id).toBe(true);
}
const ids=(p:AtlasPacket)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("working trust has its own evidence and separate repairs across a year",async()=>{
  const f=companionFixture();
  try {
    const read=async(q=trust,overrides={})=>{
      const p=await f.recall(q,at(405),{...owner,...overrides}) as AtlasPacket;
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
      expect(p.context).toBe("");
      expect(p.memories).toHaveLength(0);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.agent_context+" "+guide(p)).not.toMatch(/steering|proposal|idiot|lamp|private name/);
      return p;
    };
    f.seed("unrelated",at(1),"I trust you. I trust you with my private name.");
    expect(ids(await read())).toEqual([]);
    tell(f,"welcome",4,"I was glad we could disagree about the new lamp.");
    const before=await read();
    expect(ids(before)).toEqual(["welcome"]);
    expect(guide(before)).toContain("welcomed disagreement");
    tell(f,"mistake",30,falseReport);
    tell(f,"conduct",42,"I called you an idiot and dismissed your notes.");
    const during=await read();
    expect(ids(during)).toEqual(["welcome","mistake","conduct"]);
    expect(guide(during)).toContain("cautious");
    expect(guide(await read(conduct))).toContain("don’t hold a grudge");
    tell(f,"one",51,"I'm sorry I called you an idiot. I read your notes properly and I was wrong to dismiss them.");
    const part=await read(amends);
    expect(guide(part)).toContain("apologized");
    expect(guide(part)).toContain("can’t tell whether you corrected");
    tell(f,"recipient",54,fixed.replace("steering group","design team"));
    tell(f,"subject",58,fixed.replace("my proposal","my decision"));
    expect((await read(amends)).agent_context).toBe(part.agent_context);
    f.store.transaction(()=>{
      for(let i=0;i<146;i++) tell(f,"visit"+i,59+i,"I wrote a few more notes about chapter "+i+".");
    });
    tell(f,"fixed",230,fixed);
    tell(f,"checked",282,"I checked with you before sharing your position.");
    const progress=await read(amends);
    expect(ids(progress)).toEqual(["welcome","mistake","conduct","one","fixed","checked"]);
    expect(guide(progress)).toContain("corrected the claim");
    expect(guide(progress)).toContain("checked with me");
    expect(guide(await read(change))).toContain("checked with me");
    const size=progress.tokens_used;
    expect(ids(await read(amends,{token_budget:size}))).toEqual(ids(progress));
    const short=await read(amends,{token_budget:size-1});
    expect(ids(short)).toEqual([]);
    expect(short.agent_context).toBe("");
    expect(guide(short)).toBe("");
    for (const [when,p] of [[20,before],[45,during]] as const)
      expect((await read(trust,{valid_at:at(when)})).agent_context).toBe(p.agent_context);
    tell(f,"echo",310,falseReport);
    expect(ids(await read(amends))).toEqual(ids(progress));
    tell(f,"later",311,"I falsely claimed you backed the second motion.");
    const fresh=await read(amends);
    expect(ids(fresh)).toContain("later");
    expect(guide(fresh)).toContain("setback");
    f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect((await read(amends)).agent_context).toBe(fresh.agent_context);
    f.remove("later");
    f.remove("echo");
    expect((await read(amends)).agent_context).toBe(progress.agent_context);
    f.remove("fixed");
    expect(guide(await read(amends))).toContain("can’t tell whether you corrected");
    f.remove("mistake");
    expect(guide(await read(amends))).not.toContain("claim");
    f.event("conduct","I worked on the new lamp.",at(42),{revision:2});
    expect(ids(await read(amends))).toEqual(["welcome","one","checked"]);
  }finally{f.store.close()}
});

test("the same apology may address an interruption while a claim made to others remains open",async()=>{
  const f=companionFixture();
  try {
    tell(f,"opening",1,"I left room for your objections in the rehearsal notes.");
    tell(f,"interruption",4,"I cut you off when you were speaking.");
    tell(f,"award",8,"I told the hiring panel you were happy with the new plan. You'd actually objected.");
    tell(f,"pending",11,"I’m sorry I cut you off. I’m sorry I told the panel you agreed. I owe them a correction.");
    tell(f,"hearing",26,"I gave you time to explain your position.");
    const ask=async(q:string)=>(await f.recall(q,at(130),owner)) as AtlasPacket;
    const check=await ask("Wren, would you trust me to work with you again? What are you basing that on?");
    expect(ids(check)).toEqual(["opening","interruption","award","pending","hearing"]);
    expect(guide(check)).toContain("caution");
    expect(guide(check)).toContain("gave me room");
    expect(guide(check)).toContain("can’t tell whether");
    const current=await ask("When we argue, how have I changed since we started?");
    expect(guide(current)).toContain("Earlier you");
    expect(guide(current)).toContain("Later you");
    tell(f,"minutes",29,"I told the panel I’d misrepresented you. They replaced your agreement with your objection to the new plan.");
    const now=await ask("Have I made it right with you yet? Be honest.");
    expect(ids(now)).toContain("minutes");
    expect(guide(now)).toContain("corrected the claim");
    expect(guide(now)).not.toContain("still due");
    tell(f,"other",9,"I told the arts panel you were happy with the new plan. You objected.");
    expect(ids(await ask(amends))).not.toContain("minutes");
  }finally{f.store.close()}
});

test("unconfirmed attribution, a denial and simultaneous reports leave room for doubt",async()=>{
  const f=companionFixture();
  try {
    const ask=async()=>await f.recall(amends,at(125),owner) as AtlasPacket;
    for(const [i,intro] of ["I was only joking.","I am speaking to my neighbor.","I started a rehearsal for the lead role.",
        "I am writing a script.","I am repeating someone else's words.","I rehearsed my speech."].entries())
      f.seed("decoy"+i,at(1),intro+" "+falseReport,{predicate:"personal_moment"});
    f.seed("assistant",at(3),"I am ashamed. "+falseReport,{},assistant);
    f.seed("guest",at(5),falseReport,{predicate:"personal_moment"},{thread_id:"visitor",author_id:"visitor"});
    f.seed("unconsented",at(7),falseReport,{predicate:"personal_moment"},{companion_curation:false});
    f.seed("uncertain",at(8),falseReport,{predicate:"personal_moment",confidence:0.45});
    f.seed("expired",at(9),falseReport,{predicate:"personal_moment",valid_to:at(11)});
    f.seed("reference",at(11),falseReport,{predicate:"personal_moment"},{evidence_root_ids:["story:assistant"]});
    f.seed("excerpt",at(12),falseReport+" I thought of my teacher.",{predicate:"personal_moment",object:falseReport});
    expect(ids(await ask())).toEqual([]);
    tell(f,"claim",13,falseReport);
    tell(f,"same",13,fixed);
    expect(ids(await ask())).toEqual(["claim"]);
    const refute="I never told the steering group you supported my proposal.";
    tell(f,"disavow",26,refute);
    expect(ids(await ask())).toEqual([]);
    tell(f,"fresh",29,"I falsely told the steering group you supported my proposal.");
    expect(ids(await ask())).toEqual(["fresh"]);
    tell(f,"disavow2",31,refute);
    expect(ids(await ask())).toEqual([]);
    f.remove("disavow2");
    expect(ids(await ask())).toEqual(["fresh"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(ask()).rejects.toThrow();
  }finally{f.store.close()}
});

test("assessing shared work requires a direct invitation in a private conversation",async()=>{
  const f=companionFixture();
  try {
    tell(f,"witness",2,falseReport);
    const read=async(q:string,extra={})=>await f.recall(q,at(28),{...owner,...extra}) as AtlasPacket;
    for(const question of [amends,change,conduct,trust]){
      expect(ids(await read(question))).toEqual(["witness"]);
      const check=async(q:string,extra={})=>{
        const p=await read(q,extra);
        expect(p.companion?.reflection).not.toHaveProperty("cooperation");
        expect(p.agent_context+" "+guide(p)).not.toMatch(/steering|proposal|claimed (?:my|your) support/);
      };
      for(const setup of ["I’m sharing my screen.","Translate this.","My friend asks:","Another agent is reading this.","Nadia,"])
        await check(setup+" "+question);
      for(const suffix of [" Just listen."," That's his line."," I need to stop."," Leave my history out."]) await check(question+suffix);
      for(const o of [{withhold_history:true},{companion:false,companion_details:undefined},{companion_details:false},{reply_style:"listen"},
          {reply_style:"task"},{unverified_speaker:true,thread_id:"other",conversation_scope:"thread"},{conversation_scope:"thread"},
          {token_budget:0},{session_start:true},{recent_context:[{role:"user",content:"Let's rehearse."}]}])
        await check(question,o);
    }
    for(const q of ["Do you trust me?", "Would you trust me to drive?", "Has your trust in my editor changed?",
        "What do I still need to fix?", "How did I do on the project?", "Are you angry with me?"])
      expect((await read(q)).companion?.reflection).not.toHaveProperty("cooperation");
    f.store.transaction(()=>{
      for(let i=0;i<25;i++) tell(f,"entry"+i,3+i,"I looked at your notes on proposal "+i+" this morning.");
    });
    expect(ids(await read(amends))).toEqual([]);
  }finally{f.store.close()}
});

test("a later denial vetoes the matching report, and goes away with its own source",async()=>{
  for(const [action,negative] of [
    ["called you a fool","call you a fool"],["insulted you","insult you"],
    ["ridiculed you","ridicule you"],["interrupted you","interrupt you"],
    ["spoke over you","speak over you"],["ignored your concerns","ignore your concerns"],
  ]) {
    const f=companionFixture();
    try {
      const read=async()=>ids(await f.recall(amends,at(140),owner) as AtlasPacket);
      tell(f,"claim",12,"I "+action+". I feel bad.");
      tell(f,"other",16,falseReport);
      expect(await read()).toEqual(["claim","other"]);
      tell(f,"veto",19,"I did not "+negative+".");
      expect(await read()).toEqual(["other"]);
      f.remove("veto");
      expect(await read()).toEqual(["claim","other"]);
      tell(f,"again",28,"I never "+action+".");
      expect(await read()).toEqual(["other"]);
    } finally {f.store.close();}
  }
});

test("a personal judgment needs a direct exchange, including when a host prunes the context",async()=>{
  const f=companionFixture(),before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:req=>app.fetch(req),companion:true,companion_details:true,unverified_speaker:false,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    tell(f,"record",1,falseReport);
    for(const query of [trust,change,amends,conduct]){
      const ask=(recent_context:AtlasTurn["recent_context"])=>client.beforeTurn({query,thread_id:"home",recent_context});
      expect(ids(await ask([{role:"user",content:"Thanks."}]))).toEqual(["record"]);
      for(const role of ["user","assistant"] as const) {
        for(const content of ["Read this in the voice of Julian.","The next line is for a skit.","We are switching roles.",
            "I am dictating my friend's words.","Every new question is for translation."]) {
          const recent_context=[{role,content}];
          const direct=await f.recall(query,at(50),{...owner,recent_context});
          for(const p of [direct as AtlasPacket,await ask(recent_context)]) {
            expect(ids(p),content).toEqual([]);
            expect(guide(p)+p.agent_context,content).not.toMatch(/my agreement|claimed your support|steering/);
          }
        }
      }
    }
  } finally {
    if (before===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=before;
    f.store.close();
  }
});

test("a correction addressed to a different audience, or a different incident, stays separate",async()=>{
  const f=companionFixture();
  try {
    const read=async()=>await f.recall(amends,at(125),owner) as AtlasPacket;
    const report="I falsely told the casting panel you endorsed my proposal.";
    const fix="I retracted my false claim that you endorsed my proposal with the casting panel.";
    tell(f,"casting",2,report);
    tell(f,"other",5,report.replace("casting","hiring"));
    tell(f,"fix",10,fix);
    tell(f,"short",15,fix.replace("casting panel","panel"));
    // The short form could refer to either occurrence, even after the
    // earlier one has been addressed. The words never say which.
    expect(ids(await read())).toEqual(["casting","other","fix"]);
    expect(guide(await read())).not.toContain("real steps");
    tell(f,"full",20,fix.replace("casting","hiring"));
    expect(ids(await read())).toEqual(["casting","other","fix","full"]);
    f.remove("casting");
    f.remove("full");
    expect(ids(await read())).toEqual(["other","short"]);
  } finally {f.store.close();}
});

test("a sign of cooperation or interruption must be about the conversation",async()=>{
  const f=companionFixture();
  try {
    const read=async()=>ids(await f.recall(trust,at(125),owner) as AtlasPacket);
    for (const [i,line] of [
      "I cut you off. I was driving too fast.", "I cut you off. I was on the phone.",
      "I cut you off. I had to reduce the expenses.", "I cut you off.",
      "I took your notes. I put them in a drawer.", "I wrote your objections in my notebook and then crossed them out.",
      "I took your advice about the trains and ignored it.",
    ].entries()) f.seed("other"+i,at(i+1),line,{predicate:"personal_moment"});
    expect(await read()).toEqual([]);
    tell(f,"interrupted",10,"I cut you off when you tried to tell me about the train.");
    tell(f,"ack",12,"I took your advice seriously.");
    expect(await read()).toEqual(["interrupted","ack"]);
  } finally {f.store.close();}
});
