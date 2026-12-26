import {expect,test} from "bun:test";
import {atlasTurnInstructions,taskGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};

for (const {request,stop,related,unrelated} of [
  {
    request:"Whenever I need help choosing, ask about my priorities.",
    stop:"I withdraw my request for when I need help choosing a train.",
    related:[
      "Help me choose between two trains.",
      "Could you help me choose between a bus and a train?",
      "Help me choose between an express train for £42 and a local bus for £18 with one transfer.",
    ],
    unrelated:"Could you help me choose between a ferry and a bus?",
  },
  {
    request:"When I win a competition, keep things understated.",
    stop:"I withdraw my request for a quiet response when I share good news about a chess tournament.",
    related:[
      "I won a chess tournament!",
      "I won my first chess tournament!",
      "Guess what? I won the regional chess tournament!",
    ],
    unrelated:"I won my first tennis tournament!",
  },
]) for (const legacy of [true,false]) {
  test((legacy?"an earlier episode":"a retained refusal")+" still limits “"+request+"” on a qualified subject",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      const check=async(active:boolean)=>{
        expect(await chosen(unrelated)).toBe("request");
        for (const q of related) expect(await chosen(q),q).toBe(active?"request":undefined);
      };
      f.seed("request",at(1),request,episode);
      await check(true);
      if (legacy) {
        f.seed("stop",at(2),stop,episode);
        f.store.run("DELETE FROM memory_preference_sources WHERE event_pk IN (SELECT id FROM memory_events WHERE event_id='stop')");
      } else {
        f.event("stop",stop,at(2));
        expect(await f.worker.runOnce()).toBeTrue();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      }
      await check(false);
      f.remove("stop");
      await check(true);
    } finally {f.store.close()}
  });
}

test("an indefinite amount cannot supply the other person's measurement for arithmetic",async()=>{
  const f=companionFixture();
  try {
    f.seed("progress",at(1),"When I compare myself with others, remind me to look at my own progress.",episode);
    const read=async(detail:string)=>{
      const query="I'm comparing myself to my friend. "+detail+" I went from 5 to 10. What's the current gap between us?";
      const packet=await f.recall(query,at(8),owner);
      expect(packet.companion?.response.preference).toBeUndefined();
      return atlasTurnInstructions(packet as AtlasPacket);
    };
    expect(await read("She can lift 60 pounds.")).toBe(taskGuidance.gap.guide);
    for (const detail of ["She can do a lot.","She can do a little.","He reads a bit.","She can do one more."])
      expect(await read(detail),detail).not.toBe(taskGuidance.gap.guide);
  } finally {f.store.close()}
});
