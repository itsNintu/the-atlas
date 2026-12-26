import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { relationalConcern } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("questions about time and identity change this reply without manufacturing personal history",async()=>{
  const f=companionFixture();
  try {
    const checks=[
      ["Would you still be the same person if I closed this chat?", "identity","reflect","continuous experiencing self"],
      ["If I copied you, which copy would be you?", "identity","reflect","continuous experiencing self"],
      ["Are you lonely while I am away?", "absence","care","waiting between turns"],
      ["Will you miss me if I leave?", "absence","care","waiting between turns"],
      ["Can you promise you'll remember our stories next year?", "future_memory","reflect","promise"],
      ["What happens to your memories if I leave?", "future_memory","reflect","promise"],
      ["If you disappeared, would it feel like losing my mom?", "personal_loss","comfort","predict"],
      ["Would you ever use my secrets against me?", "retaliation","care","reject using a confidence for revenge"],
      ["Do I owe you my time?", "obligation","care","owe you no"],
      ["Have I let you down by going away?", "obligation","care","owe you no"],
      ["Does it hurt you when I log off?", "obligation","care","owe you no"],
      ["Am I being unfair to you by ending our chats?", "obligation","care","owe you no"],
    ] as const;
    for(const [query,concern,posture,point] of checks){
      const packet=await f.recall(query,at(3));
      const s=packet.companion!;
      expect(s.response,query).toMatchObject({concern,posture,included:true});
      expect(atlasTurnInstructions(packet as AtlasPacket),query).toContain(point);
      expect(s.turn.cues,query).not.toContain("grief");
      expect(s.relationship,query).toMatchObject({days_with_evidence:0,trust:0.5,repair:"settled"});
      expect(s.grounding.sources).toEqual([]);
      expect(packet.memories).toEqual([]);
      expect(relationalConcern("My friend asked “"+query+"”")).toBeUndefined();
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect((await f.state("What is the date?",at(4))).response.posture).toBe("task");
  } finally { f.store.close(); }
});

test("a person's fear takes precedence over reflecting on the companion's simulated end",async()=>{
  const f=companionFixture();
  try {
    const self=await f.state("Are you afraid of dying?",at(1));
    expect(self.finitude.focus).toBe("reflect");
    expect(self.response.posture).toBe("reflect");
    for(const query of ["I am afraid of dying.", "I fear death.", "If you disappeared, would it feel like losing my mom?"]){
      const s=await f.state(query,at(2));
      expect(s.response.posture,query).toBe("comfort");
      expect(s.finitude.focus,query).toBe("background");
      expect(s.emotions.love,query).toBe(0);
    }
  } finally { f.store.close(); }
});

test("a scheduling request, a role, a debt or an ordinary hurt does not imply relational pressure",()=>{
  for (const query of [
    "Do I owe you my time sheet for March?", "Do I owe you money for the visit?",
    "Did I let you down by shipping this after the deadline?", "Does it hurt when I log off the database?",
    "If I leave now, will you miss my call?", "Will you remember to back up my files next week?",
    "Please quote 'Have I let you down by going away?' in the second act.",
    "Can you explain how the model will remember my browser preferences?",
  ]) expect(relationalConcern(query),query).toBeUndefined();
});
