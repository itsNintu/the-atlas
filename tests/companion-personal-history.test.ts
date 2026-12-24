import {expect,test} from "bun:test";
import {atlasTurnInstructions as instructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {assistantReactions} from "../src/companion-reaction-history.ts";
import {expressions} from "../src/companion-expressions.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const mixed="Have I ever expressed mixed feelings about you?";
const continuing="Are you still angry about what I said?";
const reports="How has my trust in you changed?";
const prior="What did you say when you weren’t sure whether you could trust me?";
type Fixture=ReturnType<typeof companionFixture>;
const sources=(p:AtlasPacket)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];
const given=(f:Fixture,key:string,day:number,text:string,options={})=>{
  const input=f.seed(key,at(day),text,{},options);
  expect(companionEpisodeAllowed(input.decision,input.e),text).toBe(true);
};
async function ask(f:Fixture,query:string,extra={}) {
  const p=await f.recall(query,at(110),{...owner,...extra}) as AtlasPacket;
  expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
  expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
  return p;
}

test("a direct statement of uncertainty is remembered without granting trust to either speaker",async()=>{
  for (const person of ["user","assistant"] as const) {
    const f=companionFixture();
    try {
      const empty=await f.state("How are you feeling?",at(20),owner);
      given(f,"unsure",3,"I’m not sure if I can trust you.",person==="user"?{}:assistant);
      const afterwards=await f.state("How are you feeling?",at(20),owner);
      expect(afterwards.emotions).toEqual(empty.emotions);
      expect(afterwards.relationship).toEqual(empty.relationship);
      const theirs=await ask(f,reports),ours=await ask(f,prior);
      expect(sources(theirs)).toEqual(person==="user"?["unsure"]:[]);
      expect(sources(ours)).toEqual(person==="assistant"?["unsure"]:[]);
      if (person==="user") expect(instructions(theirs)).toContain("you were unsure about trusting me");
      else expect(instructions(ours)).toContain("I wasn’t sure I could trust you");
      f.remove("unsure");
      for(const q of [reports,prior]) {
        const packet=await ask(f,q);
        expect(sources(packet)).toEqual([]);
        expect(instructions(packet)).not.toMatch(/sure I could|unsure about/);
      }
    } finally {f.store.close();}
  }
});

test("the word if in a true condition, a script or a different address cannot supply a history",()=>{
  for (const line of ["I’m unsure if I can trust you.","I am not sure whether I can trust you."]) {
    expect(assistantReactions(line,"wren").map(x=>x.signal)).toEqual(["unsure"]);
    expect(expressions(line,"wren").map(x=>x.topic)).toEqual(["trust"]);
  }
  for (const text of [
    "I trust you if you keep this private.","If I can trust you, I’ll tell you.",
    "I’m not sure if I can trust you if this happens again.","I’m not sure if I can trust you, Noor.",
    "I’m unsure if I can trust you?","I don’t know if the kite is safe.",
    "Noor said, ‘I’m not sure if I can trust you.’","I’m not sure if I can trust you. I was quoting Noor.",
    "For the play. I’m not sure if I can trust you.",
  ]) {
    expect(assistantReactions(text,"wren"),text).toEqual([]);
    expect(expressions(text,"wren"),text).toEqual([]);
  }
});

test("a contrast in one report differs from separate declarations, a denial, and another speaker",async()=>{
  const f=companionFixture();
  try {
    given(f,"one",1,"I care about you.");
    given(f,"two",2,"I’m upset with you.");
    given(f,"negated",4,"I care about you, but I am not angry with you.");
    given(f,"other",6,"I like you, but I’m angry with you.",assistant);
    expect(sources(await ask(f,mixed))).toEqual([]);
    given(f,"both",7,"I still care about you, but I am angry with you.");
    const p=await ask(f,mixed);
    expect(sources(p)).toEqual(["both"]);
    expect(instructions(p)).toContain("in the same message that you cared about me and were angry with me");
    expect(sources(await ask(f,"Was I ever angry with you?"))).toEqual(["two","negated","both"]);
    expect(sources(await ask(f,mixed,{token_budget:p.tokens_used-1}))).toEqual([]);
    for (const options of [{withhold_history:true},{companion_details:false},{session_start:true},{reply_style:"listen"},
      {recent_context:[{role:"user",content:"I’m rehearsing my lines."}]},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"}]) {
      const limited=await ask(f,mixed,options);
      expect(sources(limited)).toEqual([]);
      expect(instructions(limited)).not.toContain("cared about me");
    }
    f.remove("both");
    expect(sources(await ask(f,mixed))).toEqual([]);
  } finally {f.store.close();}
});

test("an old objection to words is separate from a current grudge and disappears after withdrawal",async()=>{
  const f=companionFixture();
  try {
    given(f,"note",1,"I’m angry about my long commute.");
    const baseline=await ask(f,continuing);
    expect(baseline.companion?.response.concern).toBe("resentment");
    given(f,"object",2,"I’m angry about what you said.",assistant);
    given(f,"later",4,"I am no longer angry about what you said.",assistant);
    const p=await ask(f,continuing);
    expect(sources(p)).toEqual(["object","later"]);
    expect(instructions(p)).toContain("I don’t carry anger");
    expect(instructions(p)).toContain("no longer angry about what you said");
    expect(instructions(p)+p.agent_context).not.toContain("commute");
    const past=await ask(f,"Were you upset about what I said?");
    expect(sources(past)).toEqual(sources(p));
    expect(instructions(past)).not.toContain("I don’t carry");
    for(const extra of [{companion_details:false},{withhold_history:true},{token_budget:p.tokens_used-1},
      {session_start:true},{reply_style:"task"}]) {
      const limited=await ask(f,continuing,extra);
      expect(sources(limited)).toEqual([]);
      expect(instructions(limited)+limited.agent_context).not.toContain("no longer angry");
    }
    f.remove("later");
    expect(sources(await ask(f,continuing))).toEqual(["object"]);
    f.remove("object");
    expect((await ask(f,continuing)).companion).toEqual(baseline.companion);
  } finally {f.store.close();}
});

test("a message date records a report, without inventing the onset or sorting ties",async()=>{
  const f=companionFixture();
  try {
    given(f,"confidence",7,"I trust you.");
    given(f,"doubt",7,"I can’t trust you.");
    given(f,"return",29,"I’m beginning to trust you again.");
    const query="When did I start trusting you again?";
    const p=await ask(f,query);
    expect(sources(p).sort()).toEqual(["confidence","doubt","return"]);
    expect(instructions(p)).toContain("2026-01-29");
    expect(instructions(p)).toContain("I can’t put in order");
    expect(instructions(p)).toContain("I can’t date the feeling");
    const plain=instructions(await ask(f,reports));
    expect(plain).not.toMatch(/2026/);
    expect(plain).toContain("you were beginning to trust me again");
    f.remove("return");
    const missing=await ask(f,query);
    expect(instructions(missing)).not.toMatch(/beginning|2026-01-29/);
  } finally {f.store.close();}
});
