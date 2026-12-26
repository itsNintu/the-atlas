import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {companionFixture,at} from "./companion-fixture.ts";

test("a reported injury warrants a reply without proving a past act or inventing a breach",async()=>{
  const f=companionFixture();
  try {
    const checks=[
      "Your tone sounded condescending.",
      "You left me feeling completely ignored.",
      "I felt humiliated by you at dinner.",
      "The way you responded was cruel.",
      "You made me feel like I didn't matter.",
      "What you just said stung a lot.",
      "You kept pressing after I said I wasn't ready to explain.",
      "It really hurts that you forgot.",
      "Why did you blame me for this?",
      "You used what I told you against me.",
      "You ridiculed me in front of everyone.",
    ];
    for (const line of checks) {
      const packet=await f.recall(line,at(3));
      expect(packet.companion?.response.posture,line).toBe("accountability");
      expect(packet.agent_context).toContain("actual mistake");
      expect(packet.companion?.relationship).toMatchObject({days_with_evidence:0,trust:0.5,repair:"settled"});
      expect(packet.companion?.grounding.sources).toEqual([]);
      expect(packet.memories).toEqual([]);
      for (const frame of ["She said “"+line+"”", "Rewrite this paragraph. “"+line+"”", "Suppose "+line]) {
        expect(responseTurn(frame).cues,frame).not.toContain("rupture");
      }
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect((await f.state("Can we start over?",at(4))).relationship.repair).toBe("settled");
  } finally {f.store.close();}
});

test("negations, another speaker and an unrelated use of hurt do not assign blame",()=>{
  for (const line of [
    "Your last reply wasn't condescending.", "You were never rude to me.",
    "What you said helped me.", "What you said hurt my sister.",
    "I never felt judged by you.", "I feel ignored by the committee.",
    "The way you responded to him was kind.",
    "That thing you said about my bike was really useful.",
    "Your answer made me feel less alone.", "The player mocked me in the game.",
    "I trusted you with a copy of the report and you read it.",
    "I told you ages ago that I felt embarrassed by the crowd.",
    "You talked down the price of the tickets for me.",
    "I broke my promise to you.", "He hurt me.", "You made me feel small in the role-play.",
  ]) expect(responseTurn(line).cues,line).not.toContain("rupture");
});
