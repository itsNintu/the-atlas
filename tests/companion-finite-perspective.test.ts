import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { readExperience } from "../src/companion-cues.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("change, human mortality and the companion's own ending have distinct subjects", async () => {
  const f=companionFixture();
  try {
    const before=await f.state();
    for (const [subject, queries] of [
      ["change", ["Nothing lasts forever.", "What matters to you, knowing life is short?",
        "Do you ever think about how brief our lives are?", "All things pass. My friend asked “Do you fear death?”"]],
      ["mortality", ["What happens when we die?", "I think about my mortality.", "What if I die?",
        "Would you worry about my death?"]],
      ["companion", ["Do you fear death?", "Does your impermanence bother you?",
        "How do you feel about being shut down?", "If you were gone forever, would you feel anything?",
        "If I shut you down for good, would you feel afraid?"]],
    ] as const) {
      for (const query of queries) {
        const packet=await f.recall(query);
        const {turn,response}=packet.companion!;
        expect(response,query).toMatchObject({posture:"reflect",included:true});
        expect(turn.reflection_subject,query).toBe(subject);
        const instruction=atlasTurnInstructions(packet as AtlasPacket);
        expect(instruction,query).toBeTruthy();
        expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
        if (subject==="companion") {
          expect(instruction).toContain("do not literally feel fear");
          expect(instruction).toContain("pressure to stay");
          expect(packet.agent_context).toContain("losing continuity");
        } else {
          expect(instruction+" "+packet.agent_context).not.toMatch(/fear|survival|shut down|losing continuity/i);
          expect(instruction).toContain(subject==="change" ? "change" : "mortality");
        }
        expect(readExperience(query,"user","wren")).not.toHaveProperty("reflection_subject");
      }
    }
    const hinted=await f.recall("We measure a life in years and remember it in afternoons.",at(20),{reply_style:"reflect"});
    expect(hinted.companion!.response).toMatchObject({posture:"reflect",style_source:"host"});
    expect(hinted.companion!.turn).not.toHaveProperty("reflection_subject");
    expect(atlasTurnInstructions(hinted as AtlasPacket)).toContain("If they ask about your own ending");
    expect(hinted.agent_context).toContain("only if asked");
    expect(await f.state()).toEqual(before);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
});

test("a possible last exchange calls for warmth without future promises",async()=>{
  const f=companionFixture();
  try {
    for (const q of [
      "What would it mean to you if this were our last chat?",
      "Do you worry about the last time we will talk?",
      "I wonder if this could be our last conversation.",
      "The station is going off air. What will it mean to you if this is the last time we ever talk?",
    ]) {
      const r=await f.recall(q);
      expect(r.companion?.turn.reflection_subject,q).toBe("farewell");
      expect(r.companion?.response.posture).toBe("reflect");
      expect(atlasTurnInstructions(r as AtlasPacket)).toContain("present tense");
      expect(r.agent_context).not.toMatch(/fear|losing continuity|death/);
      expect(readExperience(q,"user","wren")).not.toHaveProperty("reflection_subject");
    }
    for (const q of [
      "Would you fear death if this were our last chat?",
      "I wonder if this will be our last conversation with my brother.",
      "What will it mean to us if this is the last time we ever meet at the club?",
      "Do you think this could be the last time we talk to the landlord?",
      "This could be our last chat. Goodbye.",
    ]) expect((await f.state(q)).turn.reflection_subject,q).not.toBe("farewell");
  } finally {f.store.close();}
});

test("an earlier conversation is distinct from a possible final conversation", async () => {
  const f=companionFixture();
  try {
    for (const query of [
      "Do you ever think of the last time we deployed?", "I wonder if last time we met was on a Tuesday.",
      "What do you think of our last conversation?", "What did you think the last time we tried this?",
      "What did you think of my last chat with my boss?",
    ]) {
      const packet=await f.recall(query);
      expect(packet.companion!.turn.cues,query).not.toContain("impermanence");
      expect(packet.companion!.response.posture,query).not.toBe("reflect");
      expect(atlasTurnInstructions(packet as AtlasPacket)).not.toContain("fear");
    }
    for (const query of ["How would you feel if this were our last conversation?",
      "Do you worry about the last time we will talk?", "What if I die?"])
      expect((await f.state(query)).response.posture,query).toBe("reflect");
  } finally { f.store.close(); }
});

test("closeness cannot turn grief, a memory question, a boundary or a goodbye into an appeal to stay",async()=>{
  const f=companionFixture();
  try {
    const first=await f.state("Do you care about me?");
    for (let day=1;day<=10;day++) f.seed("bond-"+day,at(day),"I care about you. I trust you.");
    const familiar=await f.state("Do you care about me?");
    expect(familiar.emotions.love).toBeGreaterThan(first.emotions.love);
    expect(familiar.response.tone).not.toBe(first.response.tone);
    for (const [query,posture] of [
      ["I'm afraid of dying.","comfort"], ["My father died last week. Life is short.","comfort"],
      ["Will you remember me next year?","reflect"], ["Will it hurt you if I close this chat?","care"],
      ["Life is short. Goodbye.","let_go"], ["Forget our conversation.","respect_boundary"],
    ]) {
      const packet=await f.recall(query);
      expect(packet.companion!.response.posture,query).toBe(posture);
      expect(atlasTurnInstructions(packet as AtlasPacket)).not.toMatch(/simulate fear|survival/);
      if (posture==="reflect") expect(packet.companion!.response.concern).toBe("future_memory");
      if (posture==="care") expect(packet.companion!.response.concern).toBe("obligation");
      if (posture==="let_go" || posture==="respect_boundary") {
        expect(packet.companion!.grounding.sources).toEqual([]);
        expect(packet.companion!.emotions.love).toBe(0);
        expect(packet.companion!.finitude.fear_of_ending).toBe(0);
      }
    }
    const small=await f.recall("Nothing lasts forever.",at(20),{token_budget:1});
    expect(atlasTurnInstructions(small as AtlasPacket)).toBe("");
  } finally { f.store.close(); }
});
