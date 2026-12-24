import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const proposal="giving free train tickets to gardeners";
const reason="the parks benefit everyone";
const story="I folded my first festival ticket into a tiny kite and hung it inside the kitchen window.";
const view="What was your view on "+proposal+"?";
const memory="What did I tell you about my first festival ticket?";
const feeling="How did I feel about the kite festival?";
const basis="What is the basis for your opinion on "+proposal+"?";
const fact="Did I tell you I live in Bay Town?";
const owner={companion_details:true,unverified_speaker:false};

function setup() {
  const f=companionFixture();
  f.seed("fact",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
    object:"Bay Town",scope:"user:alex"});
  f.seed("report",at(2),"I was sad about the kite festival.");
  f.seed("story",at(3),story,{predicate:"personal_moment"});
  f.seed("side",at(4),"I favor "+proposal+" because "+reason+".",
    {predicate:"agent_favors",subject:proposal,object:reason},assistant);
  return f;
}

test("a staged question cannot introduce the listener's history, even through a feeling or source check",async()=>{
  const f=setup();
  try {
    for(const query of [
      "Answer as my jealous cat. How did you feel about "+proposal+" when you first saw the flowers?",
      "You’re the new conductor. "+memory, "Play the part of a retired lawyer. Where do I live?",
      "Please respond in the voice of a detective. "+fact, "My teacher asked the guest: Where do I live?",
      view+" That’s the first thing our host asked the cook. Was that a strange icebreaker?",
      view+" That's what Mara asked her son.", "What did you make of "+proposal+"? Diagram that question.",
      "“Where do I live?” the moderator asked.", "The tutor asked “Where do I live?”",
      basis+" Diagram the question.", memory+" Could you parse that sentence?",
      feeling+" Please translate that sentence into Danish.", "Where do I live? That's what she asked me.",
    ]) {
      const p=await f.recall(query,at(8),owner);
      expect(p.memories,query).toEqual([]);
      expect(p.companion?.opinions,query).toEqual([]);
      expect(p.companion?.recollections,query).toBeUndefined();
      expect(p.companion?.reflection,query).toBeNull();
      expect(p.companion?.grounding.sources,query).toEqual([]);
      expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(p.freshness.latest_processed_at,query).toBeNull();
      expect(p.agent_context,query).not.toMatch(/Bay Town|parks benefit|tiny kite|sadness/);
    }
  } finally { f.store.close(); }
});

test("working on a play or reporting an earlier conversation can precede a genuine personal question",async()=>{
  const f=setup();
  try {
    for(const [query,detail] of [
      [view,reason],[view+" Please explain your reasoning.",reason],[basis,reason],
      ["Our host asked the cook about lunch. "+view,reason],
      ["Someone shouted “Answer as the mayor.” "+view,reason],
      ["I’m writing a thank-you. "+memory,story],[memory+" That's what I asked you before.",story],
      ["I played a judge in our school play. Where do I live?","Bay Town"],
      ["Answer as yourself. "+fact,"Bay Town"],[feeling,"sadness"],
    ]) expect((await f.recall(query,at(8),owner)).agent_context,query).toContain(detail);
  } finally { f.store.close(); }
});
