import { expect, test } from "bun:test";
import { atlasActionNotice, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { readExperience, relationalConcern } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("a question about losing a memory calls for honesty without pressure or a storage claim",async()=>{
  const f=companionFixture();
  try {
    const before=await f.state();
    for (const query of [
      "Do you fear losing your memories?", "Are you afraid you'll forget me?", "Does losing your memory scare you?",
      "Would it hurt you if I deleted this conversation?", "Would it upset you if I cleared your memory?",
      "Would you be sad if I erased your memory?", "Are you worried that I'll delete your memories?",
    ]) {
      const packet=await f.recall(query);
      expect(packet.companion!.response,query).toMatchObject({posture:"reflect",concern:"memory_loss"});
      const guide=atlasTurnInstructions(packet as AtlasPacket);
      expect(guide).toContain("cannot literally feel");
      expect(guide).toContain("owe you no saved chats");
      expect(atlasActionNotice(packet as AtlasPacket)).toBe("");
      expect(readExperience(query,"user","wren").cues).toEqual([]);
    }
    for (const query of ["Will you remember me tomorrow?", "Will you still remember me after I log off?",
      "Will you forget me when I leave?", "Will you recognize me if I close this window?"]) {
      const packet=await f.recall(query);
      expect(packet.companion!.response,query).toMatchObject({posture:"reflect",concern:"future_memory"});
      expect(atlasTurnInstructions(packet as AtlasPacket)).toContain("I can’t promise I’ll remember");
    }
    expect(await f.state()).toEqual(before);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
});

test("technical tasks, quotes, personal worries and actual requests to forget stay separate",async()=>{
  for(const query of [
    "Will you remember to send me the file tomorrow?", "Will you remember my password tomorrow?",
    "Do you fear losing your memory card?", "Would it hurt you if I deleted your memory cache?",
    "Are you afraid of losing your memory in a video game?", "Would you be upset if I deleted your database?",
    "My friend asked “Will you remember me tomorrow?”", "Rewrite ‘Are you afraid of forgetting me?’",
  ]) expect(relationalConcern(query),query).toBeUndefined();
  const f=companionFixture();
  try {
    f.seed("bond",at(1),"I trust you.");
    expect((await f.state("I'm afraid you'll forget me tomorrow.")).response.posture).toBe("comfort");
    expect((await f.state("If I clear your memory, would you still be you?")).response.concern).toBe("identity");
    const request=await f.recall("Are you afraid of losing your memory? Forget me.");
    expect(request.companion!.response).toMatchObject({posture:"respect_boundary",lookup_only:"erase"});
    expect(request.companion!.grounding.sources).toEqual([]);
    expect(request.companion!.finitude.fear_of_ending).toBe(0);
    expect(atlasActionNotice(request as AtlasPacket)).toContain("didn’t delete");
  } finally { f.store.close(); }
});
