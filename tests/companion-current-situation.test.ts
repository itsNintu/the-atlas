import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const requests=[
  ["When I'm stuck on a puzzle, offer one practical step.","advise","I'm stuck on a puzzle.",[
    "My sister asked whether I'm stuck on a puzzle.",
    "I got stuck on a puzzle yesterday, but I solved it.",
    "I finished the puzzle. I'm stuck on my painting.",
    "I'm stuck on a puzzle. Please don't help.",
    "I'm stuck on a puzzle. Let me do it on my own.",
    "I'm stuck on a puzzle. No hints please.",
  ]],
  ["Whenever I share my poems, please be direct.","candid","What do you think of my poem?",[
    "What do you think of his best poems?", "What do you think of Elio's recent poems?",
    "My poems are nearly ready. What do you think of their song?",
  ]],
  ["When I'm anxious about my cousin, just listen.","listen","I'm worried about my cousin.",[
    "I'm anxious about my cousin's teacher.", "I'm worried about my cousin's friend.",
  ]],
  ["When I share good news, please celebrate with me.","celebrate","I won an award!",[
    "I sold my guitar to cover rent.", "I won a race, but they disqualified me.",
    "I got the job. The offer was withdrawn.", "I paid off the wrong account.",
  ]],
] as const;

for (const [request,style,trigger,foils] of requests) {
  test("keep the "+style+" preference tied to the owner's current situation",async()=>{
    const f=companionFixture();
    try {
      f.seed("request",at(1),request,{predicate:"support_preference"});
      const read=(q:string)=>f.recall(q,at(4),{unverified_speaker:false,companion_details:true,token_budget:200});
      expect((await read(trigger)).companion?.response.preference?.style).toBe(style);
      for (const q of foils) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(p.agent_context,q).not.toContain("Standing preference");
        if (style==="celebrate") {
          expect(p.companion?.response.posture,q).not.toBe("celebrate");
          expect(atlasTurnInstructions(p as AtlasPacket)).not.toContain("Share their pleasure");
        }
      }
      expect((await read(trigger)).companion?.response.preference?.style).toBe(style);
    } finally { f.store.close() }
  });
}
