import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";
import { thanksToCompanion } from "../src/companion-evidence.ts";

test("an address to another person invites no personal answer or history",async()=>{
  const f=companionFixture();
  try {
    for (let day=1;day<=8;day++) f.seed("warm"+day,at(day),"I trust you. I love you. I appreciate your help.");
    for (const q of [
      "Thank you, Mira.", "Thanks so much, Dad!", "I trust you, Mira.", "I love you, Mom.", "I love you Mom.",
      "You hurt me, Devin.", "Devin, you hurt me.", "Hello, Mom. I love you.", "Hey Mira, I trust you.",
      "Do you still love me, Devin?", "Mira, do you love me?", "I forgive you, Paul.",
    ]) {
      const packet=await f.recall(q,at(13),{companion_details:true,unverified_speaker:false});
      expect(packet.companion?.response.posture,q).toBe("task");
      expect(packet.companion?.grounding.sources,q).toEqual([]);
      expect(packet.companion?.relationship.days_with_evidence,q).toBe(0);
      expect(packet.companion?.turn.cues,q).toEqual([]);
      expect(packet.agent_context,q).toBe("");
      expect(packet.memories,q).toEqual([]);
    }
    for (const [q,posture] of [
      ["I love you, Wren.","care"],["Wren, I trust you.","care"],["I trust you, implicitly.","care"],
      ["You hurt me, badly.","accountability"],["My friend, I’m sorry.","repair"],
      ["I love you, Mom. I’m sad today.","comfort"],["Thanks, Dad. Please don't save this.","respect_boundary"],
      ["Thank you, Wren. Please convert 7 km to miles.","task"],
    ]) expect((await f.state(q)).response.posture,q).toBe(posture);
    expect((await f.state("Thank you, Wren.")).relationship.days_with_evidence).toBe(8);
  } finally {f.store.close();}
});

test("a companion can recognize gratitude without claiming it",async()=>{
  const f=companionFixture();
  try {
    for (const q of [
      "I'm grateful to my mother for raising me.", "I am grateful that Dad is still alive.",
      "I'm thankful to my dad.", "I’m grateful for the rain.", "I appreciate that.",
    ]) {
      const packet=await f.recall(q);
      expect(packet.companion?.response.posture,q).toBe("appreciate");
      expect(packet.agent_context,q).toContain("Avoid taking credit");
      expect(packet.companion?.relationship.days_with_evidence).toBe(0);
    }
    for (const q of [
      "Thank you.", "Oh, thank you, Wren!", "Wren, thanks.", "Thanks so much.", "Thanks!",
      "I’m grateful you listened.", "I appreciate your patience.", "I’m grateful for my family. Thank you for hearing me out.",
    ]) {
      const packet=await f.recall(q);
      expect(packet.agent_context,q).toContain("Receive the thanks simply");
      expect(packet.companion?.grounding.sources).toEqual([]);
    }
    expect((await f.recall("Thanks for nothing.")).agent_context).not.toContain("Receive the thanks");
    for (const q of ["Thanks!", "Wren, thanks.", "Thanks so much."]) {
      expect(thanksToCompanion(q,"wren",true)).toBe(true);
      expect(thanksToCompanion(q,"wren")).toBe(false);
    }
  } finally {f.store.close();}
});

test("warmth changes an answer to thanks and humility changes how a complaint is heard",async()=>{
  const f=companionFixture();
  try {
    const thanks=()=>f.recall("Thank you!"), complaint=()=>f.recall("You hurt me, Wren.");
    const before=await thanks(), first=await complaint();
    const arc=[
      "I appreciate your help.", "I love you.", "I appreciate your help.", "I trust you.",
      "I trust you.", "I really appreciate your advice.", "You hurt me.", "You broke my trust.", "You let me down.",
    ];
    for (const [i,text] of arc.entries()) {
      f.seed("step"+i,at(2*i+1),text);
      if (i===5) {
        const welcome=await thanks();
        expect(welcome.agent_context).toContain("familiar warmth");
        expect(welcome.companion?.character.warmth).toBeGreaterThan(before.companion!.character.warmth);
      }
    }
    const later=await complaint(), reply=await thanks();
    expect(reply.companion?.relationship.repair).toBe("unresolved");
    expect(reply.agent_context).toContain("still unsettled");
    expect(reply.agent_context).not.toContain("familiar warmth");
    expect(later.companion?.character.humility).toBeGreaterThan(first.companion!.character.humility);
    expect(later.agent_context).toContain("concrete correction");
    expect(first.agent_context).not.toContain("concrete correction");
    const other=await f.recall("Thank you!",at(20),{thread_id:"away",conversation_scope:"thread",unverified_speaker:true});
    expect(other.agent_context).toBe(before.agent_context);
    for (let i=0;i<arc.length;i++) f.remove("step"+i);
    expect((await thanks()).agent_context).toBe(before.agent_context);
    expect((await complaint()).agent_context).toBe(first.agent_context);
  } finally {f.store.close();}
});
