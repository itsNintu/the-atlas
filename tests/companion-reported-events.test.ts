import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const buy="What did I buy at the market?";
const give="Who did I give the lantern to?";
const hand="Who did I hand the lantern to?";
const fixtures=[
  [buy,"I bought a radio at the market.","I heard that I bought a lamp at the market."],
  [buy,"I nearly missed the train and bought a radio at the market.","I pretended I bought a lamp at the market."],
  [buy,"After I heard the news, I bought a radio at the market.","My cousin claimed I bought a lamp at the market."],
  [give,"I told my uncle that I gave the lantern to Ari.","I was told that I gave the lantern to Ed."],
  [hand,"Ines, our manager, was outside. I handed her the lantern.",
    "Ola was standing next to a woman. I handed her the lantern."],
  [hand,"Don was already standing by the door, so I handed him the lantern.",
    "Jon was walking towards another boy. I handed him the lantern."],
] as const;

for (const [i,[query,account,other]] of fixtures.entries()) {
  test("a specific event needs a confirmed action and a clear recipient — "+other,async()=>{
    const offered:string[]=[];
    const rows=await runStory("reported-"+i,async({add,ask,forget})=>{
      await add("other",3,other,{predicate:"personal_moment"});
      await ask("other",query,"No evidence.");
      await add("report",5,account,{predicate:"personal_moment"});
      await ask("both",query,"Only the report.");
      await forget("report");
      await ask("withdrawn",query,"No evidence.");
    },false,undefined,{
      enabled:()=>true,async score({texts}) {
        offered.push(...texts);
        return texts.map(t=>t===other?100:20);
      },
    });
    for (const [j,row] of rows.entries()) {
      expect(row.skipped_sources,row.label).toEqual([]);
      expect(row.packed_sources,row.label).toEqual(j===1?["report"]:[]);
      expect(row.agent_context,row.label).not.toContain(other);
    }
    expect(offered).not.toContain(other);
  });
}

test("a report can include somebody else's words or an earlier near miss",()=>{
  for(const [question,statement] of [[buy,"bought a lamp at the market."],[give,"gave the lantern to Lou."]]) {
    for (const head of ["I heard I","I heard that I","He said I","She recalled that I","A friend told me I",
      "I was told I","I pretended that I","I denied I","My colleague claimed I","I almost","I reportedly",
      "I wrongly reported that I","We left and I pretended I"]) {
      for (const ordinary of [true,false]) expect(passageRelevant(question,head+" "+statement,ordinary),head).toBe(false);
    }
    for (const head of ["I","I finally","I told my cousin that I","I nearly missed the bus and",
      "After I heard the bell, I","I almost missed the bus but I","I heard the whistle and I"]) {
      for (const ordinary of [true,false]) expect(passageRelevant(question,head+" "+statement,ordinary),head).toBe(true);
    }
  }
});

test("a pronoun needs a single person in the preceding encounter",()=>{
  for(const prior of ["Mila was waiting with her aunt.","Mila was waiting with a visitor.","Mila was waiting beside a woman.",
    "Mila was waiting for someone.","Mila was waiting with our mechanic.","Mila was talking to him.",
    "Mila met her manager.","Mila was working with my cousin.","Mila was standing near the new student."])
    expect(passageRelevant(hand,prior+" I handed her the lantern."),prior).toBe(false);
  for(const text of [
    "Mila was waiting beside the desk. I handed her the lantern.",
    "I was fixing the bike while Mila, the mechanic, was outside. I handed her the lantern.",
    "Mila was already standing on the ramp when I slipped, so I handed her the lantern.",
    "In the dark I almost bumped into Mila as I handed her the lantern.",
  ]) expect(passageRelevant(hand,text),text).toBe(true);
});
