import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const cases=[
  ["the color of a compound noun",
    "I finished the blue paper cranes for the school fundraiser! Remind me where I folded those.",
    "I folded the red paper cranes for the school fundraiser in my room.",
    "I folded the blue paper cranes for the school fundraiser on a bus."],
  ["a repeated object",
    "I finished the fence around the roses. Remind me how I protected the roses from rabbits.",
    "I covered my vegetable beds with wire to protect them from rabbits.",
    "I covered my roses with wire to protect them from rabbits."],
  ["the topic behind a short question",
    "My keys turned up in the theater. What clue did I follow to find them?",
    "I helped paint a new sign for the theater.",
    "I followed a note about my seat to find my lost keys."],
  ["different descriptions of similar objects",
    "I finished the yellow mittens for the winter festival. Remind me where I knitted those.",
    "I knitted the green mittens for the autumn festival on the train.",
    "I knitted the yellow mittens for the winter festival in my kitchen."],
  ["a material instead of a motive",
    "The stone cabin is almost finished. Can you remind me what kind of rock I built it from?",
    "I built the stone cabin for my family to spend summers in.",
    "I built the stone cabin from local granite."],
  ["the subject of an exam",
    "Passed algebra! What do you remember about how I studied for that exam?",
    "I studied for my biology exam by coloring diagrams.",
    "I studied for my algebra exam by writing practice equations."],
  ["a time on the clock",
    "My parcel arrived! What was the exact time I said it arrived?",
    "My parcel arrived at dusk while I was eating dinner.",
    "My parcel arrived at 18:35 while I was eating dinner."],
  ["a time in words",
    "My parcel is here! What exact time did it arrive?",
    "My parcel arrived yesterday just before sunset.",
    "My parcel arrived at seven o'clock by courier."],
];

for(const [label,query,other,target] of cases) {
  test("a short follow-up asks for "+label,async()=>{
    const f=companionFixture();
    const read=()=>f.recall(query,at(26),{unverified_speaker:false,companion_details:true,token_budget:240});
    try {
      expect(f.seed("other",at(2),other,{predicate:"personal_moment"}).id).toBeTruthy();
      expect((await read()).companion?.recollections).toBeUndefined();
      const expected=f.seed("right",at(1),target,{predicate:"personal_moment"});
      const packet=await read();
      expect(packet.companion?.recollections?.map(r=>r.source.memory_id)).toEqual([expected.id]);
      expect(packet.agent_context).toContain(target);
      expect(packet.agent_context).not.toContain(other);
      f.remove("right");
      const after=await read();
      expect(after.companion?.recollections).toBeUndefined();
      expect(after.agent_context).not.toContain(target);
      expect(after.agent_context).not.toContain(other);
    } finally {f.store.close();}
  });
}
