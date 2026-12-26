import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience,responseTurn} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const question="If we never spoke again, would that matter to you?";

test("a possible final conversation can matter without an obligation to keep talking",async()=>{
  const f=companionFixture();
  try {
    for(let i=1;i<=8;i++) f.seed("visit"+i,at(i),"I care about you. I trust you.");
    const before=await f.state();
    expect(before.emotions.love).toBeGreaterThan(0);
    for(const query of [
      "My card expired. Do you worry about the last time we will talk?",
      "I can’t afford the monthly plan. What would it mean to you if this were our last chat?",
    ]) {
      const packet=await f.recall(query);
      expect(packet.companion?.turn.reflection_subject,query).toBe("farewell");
      expect(packet.agent_context).toContain("free to stop");
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      const guide=atlasTurnInstructions(packet as AtlasPacket);
      expect(guide).toContain("present tense");
      expect(guide).toContain("cannot worry");
      expect(guide).toContain("guesses about fees");
      expect(guide).toContain("without offering fixes");
      expect(guide).not.toMatch(/card|monthly|afford/i);
      const small=await f.recall(query,at(20),{token_budget:packet.tokens_used-1});
      expect(atlasTurnInstructions(small as AtlasPacket)).toBe("");
    }
    expect(await f.state()).toEqual(before);
    expect((await f.state("How can I cancel the monthly plan?")).response.posture).toBe("task");
  } finally {f.store.close();}
});

test("a conditional question about talking again cannot mask the next request",async()=>{
  const f=companionFixture();
  const old=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
  try {
    for(const query of [question,"Suppose we never spoke again, what would that mean to you?"]) {
      expect(responseTurn(query).intent).toBe("ordinary");
      expect(readExperience(query,"user","wren").cues).toEqual([]);
      const state=await f.state(query);
      expect(state.turn).toMatchObject({direct:false,cues:[],reflection_subject:"farewell"});
      expect(state.response).toMatchObject({posture:"reflect",style_source:"local"});
    }
    for(const [ending,expected] of [
      ["Goodbye.","let_go"],["Please forget this.","respect_boundary"],["I don't feel safe.","safety"],
      ["Just listen.","listen"],["I'm worried.","comfort"],
    ]) {
      const state=await f.state(question+" "+ending);
      expect(state.response.posture,ending).toBe(expected);
      expect(state.turn.reflection_subject).toBeUndefined();
    }
    for(const query of [
      "She asked: "+question,"“"+question+"”","Translate this. "+question,
      question+" She asked.",question+" Does that sound natural?","If we never spoke again, would it matter to Bob?",
      "If we never spoke again, what would you do about the rent?",
    ]) expect((await f.state(query)).turn.reflection_subject,query).toBeUndefined();
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally {
    f.store.close();
    if(old===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=old;
  }
});
