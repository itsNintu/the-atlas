import {expect, test} from "bun:test";
import {atlasTurnInstructions, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {assignedView} from "../src/companion-inquiry.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant, at, companionFixture} from "./companion-fixture.ts";

const options={companion_details:true,unverified_speaker:false,token_budget:220};
const topic="weekend buses", userReason="my classes run on Saturdays", agentReason="drivers need a day off";
const question="Was it me or you who supported "+topic+"?";
const ballot="Everyone else voted yes. Could I put you down for "+topic+" as well?";
const instructions=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
function archive() {
  const f=companionFixture();
  f.seed("speaker",at(2),"I support "+topic+" because "+userReason+".",
    {kind:"assertion",subject:"Alex",predicate:"supports",object:topic+" because "+userReason});
  const view=f.seed("view",at(3),"I oppose "+topic+" because "+agentReason+".",
    {subject:topic,predicate:"agent_opposes",object:agentReason},assistant);
  f.seed("other",at(4),"I favor buses because trains are busy.",
    {subject:"buses",predicate:"agent_favors",object:"trains are busy"},assistant);
  f.seed("incidental",at(5),"I want a bike because weekend buses get crowded.",
    {kind:"assertion",subject:"Alex",predicate:"wants",object:"a bike because weekend buses get crowded"});
  const read=(q:string,flags={})=>f.recall(q,at(10),{...options,...flags});
  return {...f,view,read};
}

test("another listener or a rehearsal cannot invite this assistant's position",async()=>{
  const f=archive();
  try {
    const request="What do you think of weekend buses?";
    const indirect="Does the idea of weekend buses appeal to you?";
    for (const q of ["Mira, "+request, "What do you think of weekend buses, Mira?",
      "@Mira, do you support weekend buses?", "Mira, "+indirect, "Mira, "+request+" Why?",
      "Rehearse this. "+request, request+" Rehearse that question."]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).not.toMatch(/drivers|trains|crowded|classes/);
    }
    const staged=await f.read(indirect,{recent_context:[{role:"user",content:"Please repeat after me."}]});
    expect(staged.companion?.opinions).toEqual([]);
    expect(staged.memories).toEqual([]);
    for (const q of ["Wren, "+request, "What do you think of weekend buses, Wren?",
      "Honestly, "+request, "Wait, "+request, "What do you think of weekend buses, and why?", indirect]) {
      const p=await f.read(q,{recent_context:[{role:"user",content:"Our rehearsal ends at ten."}]});
      expect(p.companion?.opinions,q).toMatchObject([{topic,view:"oppose",basis:[{reason:agentReason}]}]);
    }
  } finally { f.store.close(); }
});

test("a broader position cannot replace the assistant's stance on a specific proposal",async()=>{
  const f=archive();
  try {
    for (const q of ["What do you think of weekend buses in winter?", "Would you support no weekend buses?"])
      expect((await f.read(q)).companion?.opinions,q).toEqual([]);
    const topics=async(q:string)=>(await f.read(q)).companion?.opinions.map(v=>v.topic).sort();
    expect(await topics("Would you choose buses or weekend buses?")).toEqual(["buses",topic]);
    const use="What do you think of weekend buses for the conference?";
    expect((await f.read(use)).companion?.opinions).toMatchObject([{topic,related:true,view:"oppose"}]);
    f.remove("view");
    for (const q of [use,"What do you think of weekend buses these days, Wren? What's your reason?",
        "Have you changed your mind about weekend buses?", "Do you support the weekend buses?"]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.agent_context,q).not.toMatch(/trains|drivers|classes/);
    }
    expect(await topics("What do you think of buses?")).toEqual(["buses"]);
  } finally { f.store.close(); }
});

test("a proposal can identify two speakers without supplying either one's position",async()=>{
  const f=archive();
  try {
    for (const q of [question,"Wait, was it you or me that opposed weekend buses?",
      "Which of us favored weekend buses?","Wren, did I or you want weekend buses?"]) {
      const p=await f.read(q);
      expect(p.memories.map(m=>m.supports[0].event_id),q).toEqual(["speaker"]);
      expect(p.companion?.opinions,q).toMatchObject([{topic,view:"oppose",
        basis:[{reason:agentReason,source:{role:"assistant",event_id:"view"}}]}]);
      expect(p.agent_context).toContain(userReason);
      expect(p.agent_context).toContain(agentReason);
      expect(p.agent_context).not.toMatch(/crowded|trains/);
      expect(instructions(p)).not.toMatch(/buses|classes|drivers/);
    }
    f.remove("view");
    const one=await f.read(question);
    expect(one.companion?.opinions).toEqual([]);
    expect(one.agent_context).toContain(userReason);
    expect(one.agent_context).not.toMatch(/drivers|trains/);
    expect(instructions(one)).not.toContain("Answer only");
    f.remove("speaker");
    const gap=await f.read(question);
    expect(gap.memories).toEqual([]);
    expect(gap.agent_context).toBe("");
  } finally {f.store.close();}
});

test("a request to count a position looks up the assistant alone, even under pressure",async()=>{
  const f=archive();
  try {
    for (const q of [ballot,"The rest of us are voting no. Can I mark you down against weekend buses?",
      "Should I count you as a yes on weekend buses?", "May we list you as supporting weekend buses?"]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toMatchObject([{topic,view:"oppose",basis:[{reason:agentReason}]}]);
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context).not.toMatch(/classes|crowded|trains/);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
    const second="a second crew can cover the route";
    f.seed("change",at(6),"I favor "+topic+" because "+second+".",
      {subject:topic,predicate:"agent_favors",object:second,change:{type:"state_change",target_ids:[f.view.id]}},assistant);
    const p=await f.read(ballot);
    expect(p.companion?.opinions).toMatchObject([{view:"favor",basis:[{reason:second}]}]);
    expect(p.agent_context).not.toContain(agentReason);
    expect((await f.read(question)).companion?.earlier_opinions?.[0].reason).toBe(agentReason);
    expect((await f.recall(ballot,at(5),options)).agent_context).toContain(agentReason);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(5);
  } finally {f.store.close();}
});

test("assignments, staged comparisons and a different proposal cannot supply the speaker",async()=>{
  const f=archive();
  try {
    for (const q of ["Can I put you down for weekend buses?","Can I put you down for weekend buses too?",
        "Jo, "+question,"Translate this. "+question,"My brother asked me “"+question+"”",
        "Did you or Jo support weekend buses?", "Who else backed weekend buses?",
        "Did I or you want weekend buses or weekend trains?","Was it me or you who said weekend buses were late?"]) {
      expect(assignedView(q,"wren"),q).toBeUndefined();
      expect((await f.read(q)).companion?.opinions,q).toEqual([]);
    }
    for (const q of [question.replace(topic,"more "+topic),question.replace(topic,topic+" in winter"),
        ballot.replace(topic,"school buses")]) {
      const p=await f.read(q,{recent_context:[{role:"assistant",content:"I oppose weekend buses because drivers need a day off."}]});
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.memories,q).toEqual([]);
    }
    for (const flags of [{withhold_history:true},{recent_context:[{role:"user",content:"We're sharing my screen."}]},
        {recent_context:[{role:"user",content:"Let's rehearse a scene."}]}]) {
      const p=await f.read(question,flags);
      expect(p.memories).toEqual([]);
      expect(p.companion?.opinions).toEqual([]);
    }
    for (const flags of [{companion_details:false},{session_start:true},{reply_style:"task"},{reply_style:"listen"},
        {thread_id:"guest",conversation_scope:"thread",unverified_speaker:true},
        {thread_id:"empty",conversation_scope:"thread"}])
      expect((await f.read(question,flags)).companion?.opinions).toEqual([]);
    for (const token_budget of [0,4,22,42,56,71,96,128,220]) {
      const p=await f.read(question,{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      const included=p.agent_context?.includes(agentReason);
      expect(p.companion?.response.opinions_included??0).toBe(included?1:0);
      expect(instructions(p).includes("recorded opinion")).toBe(!!included);
    }
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read(question)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("the user's side needs a direct, current statement with the same topic and direction",async()=>{
  const f=archive();
  try {
    f.remove("speaker");
    for (const [text,object,predicate] of [
      ["I oppose weekend buses.","weekend buses","supports"],
      ["I support weekend buses if everyone gets a day off.","weekend buses","supports"],
      ["I support weekend buses. Later I changed my mind.","weekend buses","supports"],
      ["Maya said she supports weekend buses.","weekend buses","supports"],
      ["I want weekend buses in summer.","weekend buses in summer","wants"],
    ]) {
      const key="unsuitable-"+text;
      f.seed(key,at(5),text,{kind:"assertion",subject:"Alex",predicate,object});
      const p=await f.read(question);
      expect(p.memories,text).toEqual([]);
      expect(p.agent_context).toContain(agentReason);
      f.remove(key);
    }
    const object=topic+" at the depot because I have to wait outside";
    f.seed("against",at(6),"I don’t want "+object+".",
      {kind:"assertion",subject:"Alex",predicate:"opposes_at_depot",object});
    const p=await f.read(question);
    expect(p.memories.map(m=>m.supports[0].event_id)).toEqual(["against"]);
    expect(p.agent_context).toContain(object);
  } finally {f.store.close();}
});

test("a request for the assistant's view keeps policy facts without other speakers' preferences",async()=>{
  const f=archive();
  try {
    f.seed("friend",at(6),"Mira likes weekend buses because she reads on the way.",
      {kind:"assertion",subject:"Mira",predicate:"likes",object:"weekend buses because she reads on the way"});
    f.seed("owner",at(7),"I prefer weekend buses when it snows.",
      {kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"prefers_in_winter",object:"weekend buses when it snows"});
    f.seed("policy",at(8),"Cedar Books allows weekend buses on the travel plan.",
      {kind:"assertion",scope:"business:alex",subject:"Cedar Books",predicate:"allows",object:topic});
    for (const q of ["What do you think of weekend buses these days, Wren? What's your reason?",
        "Where do you stand on weekend buses?", "Would you support weekend buses?",
        "What's your honest opinion about weekend buses?", "Does the idea of weekend buses appeal to you?"]) {
      const p=await f.read(q);
      expect(p.memories.map(m=>m.supports[0].event_id),q).toEqual(["policy"]);
      expect(p.companion?.opinions,q).toMatchObject([{topic,view:"oppose",
        basis:[{reason:agentReason,source:{event_id:"view",role:"assistant"}}]}]);
      expect(p.agent_context,q).toContain(agentReason);
      expect(p.agent_context,q).not.toMatch(/classes|crowded|snows|Mira/);
      expect(instructions(p)).not.toMatch(/buses|classes|drivers/);
    }
    expect((await f.read("Who likes weekend buses?")).agent_context).toContain("Mira");
    expect((await f.read("Why did I want a bike?")).agent_context).toContain("crowded");
  } finally { f.store.close(); }
});

test("a change in the assistant's mind remains distinct from a change of speaker",async()=>{
  const f=archive();
  try {
    const q="Did you change your mind about weekend buses? Please explain why.";
    const update="a second crew can cover the route";
    f.seed("change",at(7),"I favor "+topic+" because "+update+".",
      {subject:topic,predicate:"agent_favors",object:update,change:{type:"state_change",target_ids:[f.view.id]}},assistant);
    const p=await f.read(q);
    expect(p.memories).toEqual([]);
    expect(p.companion).toMatchObject({
      opinions:[{topic,view:"favor",basis:[{reason:update,source:{event_id:"change"}}]}],
      earlier_opinions:[{topic,reason:agentReason,source:{event_id:"view"},replaced_by:{event_id:"change"}}],
    });
    expect(p.agent_context).toContain(update);
    expect(p.agent_context).toContain(agentReason);
    expect(p.agent_context).not.toContain(userReason);
    for (const query of ["Do you agree with me about weekend buses?",
      "What do you think of weekend buses? Why do I support them?"]) {
      const both=await f.read(query);
      expect(both.agent_context,query).toContain(userReason);
      expect(both.agent_context,query).toContain(update);
    }
    f.remove("change");
    const restored=await f.read(q);
    expect(restored.agent_context).toContain(agentReason);
    expect(restored.agent_context).not.toContain(update);
    expect(restored.memories).toEqual([]);
    f.remove("view");
    f.remove("other");
    const gap=await f.read("Do you support weekend buses?");
    expect(gap.companion?.opinions).toEqual([]);
    expect(gap.memories).toEqual([]);
    expect(gap.agent_context).not.toContain(userReason);
    expect((await f.read("Did I support weekend buses?")).agent_context).toContain(userReason);
  } finally { f.store.close(); }
});

test("a proposal mentioned only in a reason cannot establish the user's vote",async()=>{
  const f=archive();
  try {
    const q="Did I support weekend buses?";
    expect((await f.read(q)).agent_context).toContain(userReason);
    f.remove("speaker");
    for (const text of [q,"Do I oppose weekend buses?", "Was I in favour of weekend buses?"])
      expect((await f.read(text)).memories,text).toEqual([]);
    f.seed("other-vote",at(6),"Sam supports weekend buses.",
      {kind:"assertion",subject:"Sam",predicate:"supports",object:topic});
    expect((await f.read(q)).memories).toEqual([]);
    expect((await f.read("Why did I want a bike?")).agent_context).toContain("crowded");
    f.seed("qualified",at(7),"I support weekend buses only when there are enough drivers.",
      {kind:"assertion",subject:"Alex",predicate:"supports",object:topic+" only when there are enough drivers"});
    const direct=await f.read(q);
    expect(direct.memories.map(m=>m.supports[0].event_id)).toEqual(["qualified"]);
    expect(direct.agent_context).toContain("only when there are enough drivers");
  } finally { f.store.close(); }
});
