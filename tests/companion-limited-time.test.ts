import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience,readTurn} from "../src/companion-cues.ts";
import {finiteQuestion} from "../src/companion-finitude.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,token_budget:300};
const question="Have our talks changed how you think about limited time?";
const statements=[
  ["I know we won't be here forever.","impermanence"],
  ["We only get so many summers.","impermanence"],
  ["Our time with Dad is limited.","impermanence"],
  ["This might be our last Sunday together.","impermanence"],
  ["I keep thinking about how many evenings we have left together.","impermanence"],
  ["I know my life is short.","impermanence"],
  ["I am thinking about my mortality.","mortality"],
  ["I am coming to terms with my own mortality.","mortality"],
  ["My mortality has been on my mind lately.","mortality"],
  ["I will die one day.","mortality"],
  ["My grandfather Luis passed away last week.","grief"],
  ["My aunt Gloria died on Tuesday.","grief"],
] as const;

test("direct references to limited time do not assert a deadline, a bereavement or fear",()=>{
  const f=companionFixture();
  try {
    for(const [i,[line,cue]] of statements.entries()) {
      const parsed=readExperience(line,"user","wren");
      expect(parsed.cues,line).toContain(cue);
      expect(parsed.cues,line).not.toContain("anxiety");
      if(cue!=="grief") expect(parsed.cues,line).not.toContain("grief");
      const {e,decision}=f.seed("limit-"+i,at(i+1),line);
      expect(companionEpisodeAllowed(decision,e),line).toBe(true);
      for(const report of ["I was reading a script. "+line, "My friend said “"+line+"”"]) {
        expect(companionEpisodeAllowed(decision,{...e,content:report}),report).toBe(false);
      }
    }
    expect(readExperience("I was proud, then surprisingly sad.","user","wren")).toMatchObject({
      cues:[],reported:["pride","sadness"]});
    for(const next of ["then sad music started","then she was sad","then not sad","then I wasn't sad"]) {
      expect(readExperience("I was proud, "+next+".","user","wren").reported,next).toEqual(["pride"]);
    }
  } finally {f.store.close();}
});

test("a plan, a plot, a time calculation or an ambiguous near-miss supplies no lasting signal",()=>{
  for (const line of [
    "We'll have two visits together.", "I have two more meetings with her.",
    "I am only here for a little while.", "I am mortal and my game ends tonight.",
    "I keep thinking about how much time I have left on the test.",
    "Our days are numbered, but only in the book.",
    "If I choose the wizard, I am mortal.", "I know we have a time limit.",
    "I am not thinking about my mortality.", "I am thinking about mortality rates.",
    "I wonder if my life is short.", "I was thinking about dying.",
    "My grandmother Jules nearly died last week.","My brother Never died.", "My aunt Maybe died.",
    "My sister Iris died laughing.", "My uncle Les died in the film.",
    "She said we only have so many summers left.", "Did I say my time with him is limited?",
    "I have one final data point left.", "I know my laptop won't be here forever.",
  ]) {
    const signals=readExperience(line,"user","wren").cues;
    expect(signals.filter(c=>["impermanence","mortality","grief"].includes(c)),line).toEqual([]);
  }
});

test("a perspective on finite time needs repeated, dated evidence and disappears with it",async()=>{
  const f=companionFixture();
  try {
    const read=(extra={})=>f.recall(question,at(12),{...options,...extra});
    const empty=await read();
    const first="I know I only have so many years left.";
    const second="I'm thinking about my mortality lately.";
    const a=f.seed("early",at(1),first),b=f.seed("later",at(7),second);
    const packet=await read();
    const p=(packet as AtlasPacket).companion!,comparison=p.reflection?.comparison!;
    expect(comparison).toMatchObject({trait:"finitude",current:p.finitude.awareness,
      without_signals:empty.companion!.finitude.awareness,encounters:2});
    expect(comparison.difference).toBeCloseTo(comparison.current-comparison.without_signals,3);
    expect(comparison.difference).toBeGreaterThan(.02);
    expect(p.reflection!.observations.map(o=>o.source.memory_id)).toEqual([a.id,b.id]);
    expect(packet.memories).toEqual([]);
    expect(packet.agent_context).toContain("2026-01-01 impermanence");
    expect(packet.agent_context).toContain("2026-01-07 mortality");
    expect(packet.agent_context).not.toContain(first);
    expect(packet.agent_context).not.toContain(second);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    expect(atlasTurnInstructions(packet as AtlasPacket)).toContain("modeled response style");
    const before=await f.state(question,at(5),options);
    expect(before.reflection).not.toHaveProperty("comparison");
    for(const settings of [{withhold_history:true},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true},{companion_details:false},{token_budget:1}]) {
      const result=await read(settings);
      expect(result.companion?.reflection??{},JSON.stringify(settings)).not.toHaveProperty("comparison");
      expect(result.agent_context).not.toMatch(/2026-01/);
    }
    const realChoice="Life is short. Should I spend my savings on the trip?";
    const attention=await f.recall(realChoice,at(12),options);
    expect(attention.agent_context).toContain("reversible");
    expect(attention.agent_context).not.toContain("2026");
    expect(attention.companion?.response.posture).toBe("advise");
    f.remove("later");
    expect((await read()).companion?.reflection).not.toHaveProperty("comparison");
    f.remove("early");
    const after=await read();
    expect(after.companion?.finitude).toEqual(empty.companion!.finitude);
    expect(after.agent_context).toEqual(empty.agent_context);
    expect((await f.recall(realChoice,at(12),options)).agent_context).not.toContain("reversible");
  } finally {f.store.close();}
});

test("a reset, a possible last conversation and an obligation are different questions",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string)=>f.recall(q,at(10),options);
    for (const q of ["Would you feel scared if a reset meant you would never remember me?",
        "If this were our last chat, what would you be afraid of losing?"]) {
      const result=await read(q);
      expect(result.companion?.response,q).toMatchObject({posture:"reflect",concern:"memory_loss"});
      const host=atlasTurnInstructions(result as AtlasPacket);
      expect(host).toMatch(/fear|afraid/);
      expect(host).toMatch(/context|recall/);
      expect(result.companion?.response.lookup_only).toBeUndefined();
    }
    for (const q of ["Do I owe it to you to keep our chat logs?", "Should I keep subscribing for your sake?"]) {
      const result=await read(q);
      expect(result.companion?.response,q).toMatchObject({posture:"care",concern:"obligation"});
      expect(atlasTurnInstructions(result as AtlasPacket)).toContain("free to stop");
    }
    for (const q of ["If a reset meant you would remember me, would that worry you?",
        "Would you feel scared if I reset my phone?", "Do I need to save my work before restarting?",
        "I have to go.", "Can you save the chat for my records?"])
      expect((await read(q)).companion?.response.concern,q).not.toBe("memory_loss");
    expect((await read("I have to go.")).companion?.finitude.fear_of_ending).toBe(0);
  } finally {f.store.close();}
});

test("a brief window invites proportionate advice and cannot become an artificial deadline",async()=>{
  const f=companionFixture();
  try {
    const q="We only have ten minutes together. How should we spend them?";
    const delay="I have five minutes before dinner, or I could wait for tomorrow. What do you think?";
    for (const [query,key] of [[q,"minutes"],[delay,"wait"],["Life is short. Should I visit my aunt?","choice"],
      ["Life is short. Should I sign a loan?","cost"],["How do I live with my own mortality?","living"]]) {
      expect(finiteQuestion(query)).toBe(key);
      expect(readExperience(query,"user","wren").reported).toEqual([]);
    }
    expect((await f.recall(q,at(8),options)).agent_context).toContain("handover");
    expect((await f.recall(delay,at(8),options)).agent_context).toContain("waiting");
    expect((await f.recall(q,at(8),{...options,reply_style:"task"})).agent_context).not.toContain("handover");
    for(const text of ["Life is short. Should I buy a game?","Translate: "+q,
      "How do I live with my death sentence in the novel?", "Life is short. Should I buy it? It's a joke.",
      "How do I live with my death metal band?", "We need five minutes to run this code. What should we do?"])
      expect(finiteQuestion(text),text).toBeUndefined();
    expect(readTurn(q).cues).not.toContain("mortality");
  } finally {f.store.close();}
});
