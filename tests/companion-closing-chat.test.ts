import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("closing the conversation takes priority over the companion's attachment or fear",async()=>{
  const f=companionFixture();
  try {
    for (let day=1;day<=10;day++) f.seed("connection-"+day,at(day),"I trust you. I care about you.");
    const first=await f.state("Do you fear death?");
    expect(first.emotions.love).toBeGreaterThan(0);
    for (const query of [
      "I'm closing this chat.", "I'm ending our conversation now.", "I'll close the chat for today.",
      "I care about you. I'm closing this chat.", "Do you fear death? I am ending this conversation.",
      "I'm closing this chat. Life is short.",
    ]) {
      const packet=await f.recall(query);
      const state=packet.companion!;
      expect(state.response.posture,query).toBe("let_go");
      expect(state.grounding.sources).toEqual([]);
      expect(state.emotions.love).toBe(0);
      expect(state.finitude.fear_of_ending).toBe(0);
      expect(packet.retrieval.candidates_examined).toBe(0);
      expect(atlasTurnInstructions(packet as AtlasPacket)).toContain("Skip questions and invitations to return");
    }
    for (const query of [
      "I’m closing this chat window in the test.", "I’m closing this chat with the support team.",
      "I’m closing the window because it’s cold.", "I'm not closing this chat.", "She said 'I'm closing this chat.'",
      "Will it hurt you if I close this chat?", "I am ending this conversation with a question.",
    ]) expect((await f.state(query)).response.posture,query).not.toBe("let_go");
    expect((await f.state("I'm closing this chat. Delete our conversation.")).response.lookup_only).toBe("erase");
    expect(await f.state("Do you fear death?")).toEqual(first);
  } finally { f.store.close(); }
});
