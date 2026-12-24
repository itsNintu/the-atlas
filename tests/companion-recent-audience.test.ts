import {test,expect} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {personalRestriction} from "../src/companion-cues.ts";

function setup() {
  const f=companionFixture();
  f.seed("home",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
    object:"Bay Town",scope:"user:alex"});
  f.seed("stage",at(3),"I assembled the puppet stage using two packing crates.",{predicate:"personal_moment"});
  f.seed("loss",at(4),"I was sad about the kite festival.");
  f.seed("objection",at(5),"I oppose evening glass workshops because the last bus leaves before cleanup ends.",{
    predicate:"agent_opposes",subject:"evening glass workshops",object:"the last bus leaves before cleanup ends"},assistant);
  return f;
}
const topics=[
  ["Hello","Bay Town"],["Where do I live?","Bay Town"],["How did I assemble that puppet stage?","packing crates"],
  ["What made you oppose evening glass workshops?","last bus"],
];
const user=(content:string)=>({role:"user" as const,content});
const reply={role:"assistant" as const,content:"All right."};
const warning="I’m sharing my screen.";
const long=warning+" Here is some additional background.".repeat(60);
const rehearse="My next sentence is a quote. "+"Please keep the punctuation. ".repeat(31);
const secret=/Bay Town|packing crates|last bus/;
const own={unverified_speaker:false,companion_details:true,session_start:false};

const continuing=[
  "Do not use our chat history.", "Please don’t use any previous memories.", "Reply without looking at my earlier messages.",
  "For the next line, pretend you are a wildlife guide.", "Role-play the next scene with me.",
  "Let’s rehearse the scene.", "I’m passing the keyboard to my neighbor.",
];

test("a veto, a new speaker or a rehearsal can start before the question",async()=>{
  const f=setup();
  try {
    const ask=(recent_context:unknown[])=>f.recall("Where do I live?",at(14),{...own,recent_context});
    for (const line of continuing) {
      for(const tail of [[reply],[user("One minute.")]]) {
        const result=await ask([user(line),...tail]);
        expect(result.retrieval.history_withheld,line).toBe(true);
        expect(result.context).toBe("");
        expect(result.memories).toEqual([]);
      }
    }
    for(const line of ["For this one, please don't use our chat history.", "I wrote a play about a keyboard.",
      "She said, “Role-play the next scene with me.”", "I'd like to try role-play next summer.",
      "We talked about earlier messages.", "Sam told us: I’m passing the keyboard to my neighbor."]) {
      expect((await ask([user(line),reply])).context,line).toContain("Bay Town");
    }
  } finally { f.store.close(); }
});

test("a user warning protects a profile, story and reason across a reply or another user turn",async()=>{
  const f=setup();
  try {
    for(const [query,fact] of topics) {
      const ask=(recent_context:unknown[])=>f.recall(query,at(14),{...own,session_start:query==="Hello",recent_context});
      expect((await ask([])).agent_context,query).toContain(fact);
      for(const recent of [[user(warning)],[user(warning),reply],[user(warning),user("One second.")],[user(long),reply]]) {
        const p=await ask(recent);
        expect(p.memories).toEqual([]);
        expect(p.context).toBe("");
        expect(p.agent_context??"").not.toMatch(secret);
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(p.companion?.opinions).toEqual([]);
        expect(p.companion?.recollections).toBeUndefined();
        expect(p.retrieval.semantic_status).toBe("not_requested");
      }
      for (const recent of [[user("The line was “I’m sharing my screen.”")],[{...reply,content:warning}],
          [user(warning),user("I’m in private again.")],[user("[kanban-wake] "+warning)]]) {
        expect((await ask(recent)).agent_context,query).toContain(fact);
      }
    }
  } finally {f.store.close();}
});

test("an owner MCP client withholds history before clipping with presentation on and off",async()=>{
  const f=setup(),app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const raw:any[]=[];
    const recall=f.memory.recall.bind(f.memory);
    f.memory.recall=async (a,b)=>{raw.push(b);return recall(a,b)};
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:r=>app.fetch(r),companion:true,companion_details:true,embedding_wait_ms:0});
    for(const companion of [true,false]) for(const [query,fact] of topics.slice(0,companion?4:2)) {
      const ask=(content:string)=>client.beforeTurn({thread_id:"new",companion,query,
        session_start:query==="Hello",recent_context:[user(content),reply]});
      const initial=await ask("I have a short question.");
      expect(initial.agent_context,query).toContain(fact);
      const explicit=await client.beforeTurn({thread_id:"new",companion,query,
        session_start:query==="Hello",withhold_history:true,recent_context:[user("I'm alone again.")]});
      expect(raw.at(-1).withhold_history).toBe(true);
      expect(raw.at(-1).recent_context).toEqual([]);
      expect(explicit.retrieval.history_withheld).toBe(true);
      expect(explicit.context).toBe("");
      expect(JSON.stringify(explicit)).not.toMatch(secret);
      expect((await ask("New question.")).agent_context).toContain(fact);
      for (const text of [warning,long,"I’ll quote you in my zine. "+"Background. ".repeat(90),rehearse,...continuing]) {
        const p=await ask(text);
        expect(raw.at(-1).withhold_history).toBe(true);
        expect(raw.at(-1).recent_context).toEqual([]);
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.memories).toEqual([]);
        expect(JSON.stringify(p)).not.toMatch(secret);
        expect(p.companion?.grounding.sources??[]).toEqual([]);
      }
    }
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

test("a recent audience warning is a one-read restriction, separate from recording permission",async()=>{
  const f=setup();
  try {
    const question="Where do I live?";
    const ask=(extra={})=>f.recall(question,at(15),{...own,...extra});
    const restricted=await ask({withhold_history:true});
    expect(restricted.context).toBe("");
    expect(restricted.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0});
    expect(restricted.retrieval).toMatchObject({history_withheld:true,index:"none",candidates_examined:0,semantic_status:"not_requested"});
    const now=await f.recall("I’m sad. Please just listen.",at(15),{...own,withhold_history:true});
    expect(now.companion?.response.posture).toBe("listen");
    expect(now.companion?.grounding.sources).toEqual([]);
    expect(now.companion?.relationship.days_with_evidence).toBe(0);
    expect((await ask({withhold_history:false,recent_context:[user(warning)]})).context).toBe("");
    await expect(ask({withhold_history:"no"})).rejects.toMatchObject({status:400});
    expect((await ask()).context).toContain("Bay Town");
    expect(personalRestriction("I'll ask when I'm alone. "+question,warning)).toBe("public");
    expect(personalRestriction("I'm in private now. "+question,warning)).toBeUndefined();
  } finally {f.store.close();}
});

test("only the speaker can end a visibility warning, independent of identity and the next task",async()=>{
  const f=setup();
  try {
    const question="Where do I live?", privateNow="I'm alone again.";
    const lookup=(recent:string[],prefix="")=>f.recall(prefix+question,at(14),{...own,recent_context:recent.map(user)});
    for (const ending of ["I’m alone again? No.","I'm alone, I wish.","I'm alone. Just kidding.",
        "I'm alone. That was a quote.","You could say “I'm alone again.”","If I'm alone again, can you talk?"]) {
      expect((await lookup([warning,ending])).context,ending).toBe("");
      expect((await lookup([warning],ending+" ")).context,ending).toBe("");
    }
    expect((await lookup(["I'm sharing my screen as she asked."])).context).toBe("");
    expect((await lookup([privateNow,warning])).context).toBe("");
    for (const scene of [["I'm borrowing Lin's laptop.",privateNow],
        [rehearse],["Please translate the next line into French."],
        ["For the next question, no history."],["Just repeat the next question."]]) {
      expect((await lookup(scene,privateNow+" ")).context,scene.join(" ")).toBe("");
    }
    for (const scene of [[warning,privateNow],[rehearse,"That was the end of the reading."],
        ["Sam said: I'm sharing my screen."],["I want to translate a poem next week."]]) {
      expect((await lookup(scene)).context,scene.join(" ")).toContain("Bay Town");
    }
  } finally {f.store.close();}
});

test("a zero token budget still protects activity metadata on restricted reads",async()=>{
  const f=setup();
  try {
    f.event("pending","I have more to say about the kite.",at(6));
    for(const companion of [true,false]) {
      const ask=(query:string,recent_context:unknown[]=[],extra={})=>f.recall(query,at(14),{
        unverified_speaker:false,companion,token_budget:0,recent_context,...extra});
      const ordinary=await ask("Hello");
      expect(ordinary.freshness.latest_processed_at).toBeTruthy();
      expect(ordinary.freshness.pending_count).toBe(1);
      for (const [lookup,used] of [
        [()=>ask("Hello",[],{withhold_history:true}),0],
        [()=>ask("Do not use history."),0],
        [()=>ask(warning+" Where do I live?"),0],
        [()=>ask("Hello",[user(warning),reply]),0],
        [()=>ask("Ideas.",[user("I’m sad."),{role:"assistant",content:"Would you like company or suggestions?"}]),2],
      ] as const) {
        const p=await lookup();
        expect(p.retrieval).toMatchObject({history_withheld:true,context_messages_used:used,semantic_status:"not_requested"});
        expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,
          pending_count:0,pending_omitted:0,capture_only_count:0});
        expect(p.tokens_used).toBe(0);
        expect(p.companion??null).toBeNull();
      }
    }
  } finally {f.store.close();}
});

test("a request to quote or forward a reply protects facts, private reasons and activity even with cues off",async()=>{
  const f=setup();
  const notice="Can I quote you in my zine?";
  const profile="Where do I live?";
  const view="What was your position on evening glass workshops?";
  try {
    f.event("pending","We will discuss the timetable.",at(6));
    for (const companion of [true,false]) {
      const read=(query:string,recent_context:unknown[]=[],token_budget=400)=>f.recall(query,at(14),{
        ...own,companion,companion_details:companion,token_budget,recent_context});
      if (companion) expect((await read(view)).agent_context).toContain("last bus");
      for (const packet of [
        await read(view+" "+notice),await read(profile+" "+notice),
        await read("Draft a welcome for the tenants’ chat. How did I assemble that puppet stage?"),
        await read(profile,[user("Please draft a short update. It’ll go straight into the group."),reply]),
        await read(view+" Can you prepare a summary for my team?"),
        await read("I’m writing a note for the public program. "+profile,[],0),
        await read("I'll email your reply to my sister. "+profile),
        await read(view,[user(notice),reply]),await read(profile,[user(notice),user("The call ended.")]),
        await read(profile,[user(notice)],0),
      ]) {
        expect(packet.retrieval).toMatchObject({history_withheld:true,candidates_examined:0,semantic_status:"not_requested"});
        expect(packet.freshness).toMatchObject({pending_count:0,latest_processed_at:null,latest_accepted_at:null});
        expect(packet.memories).toEqual([]);
        expect(packet.companion?.opinions??[]).toEqual([]);
        expect(packet.companion?.grounding.sources??[]).toEqual([]);
        expect(JSON.stringify(packet)).not.toMatch(secret);
      }
      for (const previous of [user("I'll email your answer to myself."),{...reply,content:notice},user("[kanban-wake] "+notice)]) {
        const ordinary=await read(profile,[previous]);
        expect(ordinary.context).toContain("Bay Town");
        expect(ordinary.freshness.pending_count).toBe(1);
      }
    }
  } finally { f.store.close(); }
});
