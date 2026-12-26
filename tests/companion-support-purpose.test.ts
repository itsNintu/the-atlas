import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const exercise="I'm stuck on a number puzzle";
const ask="give me one little hint";
const listen="just listen and let me get it all out";

test("reserving the answer is part of a hint request only for the same speaker and problem",()=>{
  for (const action of ["give me just one hint so I get to finish it myself",
      "offer me a clue so that I can solve it on my own",
      "show me a small hint so I can figure it out myself",
      "give me only one clue so I can work it out on my own"]) {
    const source="If "+exercise+", "+action+".";
    expect(parseSupport(source,"wren"),source).toMatchObject({style:"hint",trigger:"stuck",topic:"number puzzle"});
  }
  for (const action of ["show my sister a hint so I can solve it myself","give me a hint so she can solve it herself",
      "give me a hint so I can finish my homework myself","give me a hint so I can solve it myself on weekends",
      "give me two hints so I can solve it myself","give me a hint so I can't finish it myself",
      "give me a hint so I can finish it myself and then check my answer",
      "give me a hint so I can finish it myself if there's time","give me a hint so I can solve it myself just this once"])
    expect(parseSupport("When "+exercise+", "+action+".","wren"),action).toBeUndefined();
  for (const action of ["give me a hint","offer me one clue","show me just one hint"])
    expect(parseSupport("I withdraw my request to "+action+" when "+exercise+".","wren"),action)
      .toMatchObject({withdrawn:true,trigger:"stuck",topic:"number puzzle",withdraws:"hint"});
  for (const action of ["give my brother a clue","give me a hint about tomorrow",
      "give me clues and solutions","give myself a hint","give me a hint for this one"])
    expect(parseSupport("I withdraw my request to "+action+" when "+exercise+".","wren"),action).toBeUndefined();
});

test("listening can give the speaker room to talk without granting a second action",()=>{
  for (const action of [listen,"listen and let me vent","listen to me and let me talk it through",
      "please listen and let me finish","listen and let me get this out"])
    expect(parseSupport("Whenever I vent, "+action+".","wren"),action).toMatchObject({trigger:"vent",style:"listen"});
  for (const action of ["listen and let her get it out","listen to my partner and let me finish",
      "listen and let me get it out on Friday","listen and let me go","listen and let me finish my report",
      "listen and let me vent and then tell me what to do","listen and then offer advice"])
    expect(parseSupport("When I vent, "+action+".","wren"),action).toBeUndefined();
});

for(const [source,stop,style,question,override,other] of [
    ["When "+exercise+", "+ask+" so I can solve it myself.",
      "I withdraw my request to give me a hint when "+exercise+".","hint",
      exercise+". Three consecutive numbers total 90. Can you help me?",
      exercise+". Three consecutive numbers total 90. Show me the complete answer with the steps.",
      "I'm stuck on a word puzzle."],
    ["When I vent, "+listen+".","I withdraw my request to listen and let me vent when I vent.","listen",
      "I'm venting about work.", "Can I vent? Nobody thanked me for helping out.", "What happened at work?"],
  ] as const) {
  test("only the approved and surviving request can supply a "+style+" preference",async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const {decision,e}=f.seed("request",at(1),source,{predicate:"support_preference"});
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const rule=parseSupport(source,"wren")!,removed=parseSupport(stop,"wren");
      expect(removed).toMatchObject({withdrawn:true,withdraws:style});
      expect(supportScope(removed!)).toBe(supportScope(rule));
      const read=(q:string,flags={})=>f.recall(q,at(6),{...owner,...flags});
      const packet=await read(question);
      expect(packet.companion?.response.preference,question).toMatchObject({style,source:{event_id:"request"}});
      expect(atlasTurnInstructions(packet as AtlasPacket)).not.toContain(source);
      expect((await read(other)).companion?.response.preference).toBeUndefined();
      const one=await read(override);
      expect(one.companion?.response.preference).toBeUndefined();
      if(style==="listen") expect(one.companion?.response.posture).toBe("listen");
      for (const flags of [{companion_details:false},{withhold_history:true},
          {recent_context:[{role:"user",content:"I'm reading this for my play."}]}])
        expect((await read(question,flags)).companion?.response.preference).toBeUndefined();
      expect((await read(question)).companion?.response.preference?.style).toBe(style);
      f.event("withdrawal",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect((await read(question)).companion?.response.preference).toBeUndefined();
      f.remove("withdrawal");
      expect((await read(question)).companion?.response.preference?.style).toBe(style);
      f.remove("request");
      expect((await read(question)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}
