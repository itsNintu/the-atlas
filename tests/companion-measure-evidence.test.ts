import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

// Exercise ordinary matching and the optional comparison. The reader
// deliberately prefers any incomplete account it gets to see.
const cases=[
  ["How long did it take me to repair the balcony rail?",
    "It took me forty minutes to repair the balcony rail with my drill.",
    "It took me two bolts to repair the balcony rail."],
  ["What distance did I cover on my morning ride to the orchard?",
    "On my morning ride to the orchard I covered 17 kilometers.",
    "On my morning ride to the orchard I covered the route in 70 minutes."],
  ["What did my pottery lesson cost at the community center?",
    "My pottery lesson at the community center cost me twelve euros.",
    "I paid for my pottery lesson at the community center in cash on Tuesday."],
  ["How much did I get charged for cleaning my winter coat?",
    "I got charged 28 dollars for cleaning my winter coat.",
    "I got charged for cleaning my winter coat when I left it at the cleaners for three days."],
  // The explicit amount, ingredient and destination can be checked
  // directly. A stated requirement still needs the optional comparison.
  ["How much salt did I add to the soup at the picnic?",
    "I added two teaspoons of salt to the soup at the picnic.",
    "I added salt to the soup at the picnic and boiled it for ten minutes.","direct"],
  ["How much fuel did I need for my scooter trip?",
    "I needed two litres of fuel for my scooter trip.",
    "I needed fuel for my scooter trip, which took three hours."],
  ["What was my final bird count on the evening walk?",
    "On the evening walk I counted 27 birds by the canal.",
    "I counted birds all evening on the walk and took photographs."],
  ["How many ribbons survived the rain in my garden?",
    "I checked my garden after the rain and 14 ribbons had survived.",
    "I collected the ribbons that survived the rain in my garden and packed them into three boxes."],
] as const;

for (const [index,[query,answer,partial,route]] of cases.entries()) {
  test("a related event alone cannot supply a measurement for "+query,async()=>{
    const offered:string[]=[];
    const read=(reader:boolean)=>runStory("measure-"+index,async({add,ask,forget})=>{
      await add("partial",4,partial,{predicate:"personal_moment"});
      await ask("partial",query,"Unknown.",true);
      await add("answer",3,answer,{predicate:"personal_moment"});
      await ask("mixed",query,"Measurement.",true);
      await forget("answer");
      await ask("removed",query,"Unknown.",true);
    },false,undefined,reader?{enabled:()=>true,async score({texts}){
      offered.push(...texts);
      return texts.map(text=>text===answer ? 25 : 100);
    }}:undefined);
    for (const ordinary of [false,true]) {
      expect(passageRelevant(query,answer,ordinary)).toBe(true);
      expect(passageRelevant(query,partial,ordinary)).toBe(false);
    }
    for (const reader of [false,true]) {
      const rows=await read(reader);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.agent_context).not.toContain(partial);
        expect(row.packed_sources).not.toContain("partial");
        if (row.label!=="mixed") {
          expect(row.packed_sources).toEqual([]);
          expect(row.agent_context).not.toContain(answer);
        } else if (reader || route==="direct") {
          expect(row.packed_sources).toEqual(["answer"]);
          expect(row.agent_context).toContain(answer);
        }
      }
    }
    expect(offered).toEqual(route==="direct"?[]:[answer]);
  });
}

test("the reader can still compare an eligible answer, and cannot award a score after deletion",async()=>{
  const [query,answer,partial]=cases[0];
  const offered:string[][]=[];
  const [only,removed]=await runStory("reader-measure",async({add,ask,forget})=>{
    await add("answer",4,answer,{predicate:"personal_moment"});
    await ask("only",query,"Duration.",true);
    await forget("answer");
    await add("partial",3,partial,{predicate:"personal_moment"});
    await ask("removed",query,"Unknown.",true);
  },false,undefined,{enabled:()=>true,async score({texts}){
    offered.push([...texts]);
    return texts.map(()=>100);
  }});
  expect(offered).toEqual([[answer]]);
  expect(only.packed_sources).toEqual(["answer"]);
  expect(only.agent_context).toContain(answer);
  expect(removed.packed_sources).toEqual([]);
  expect(removed.agent_context).not.toContain(answer);
});

test("a number needs the requested unit, category and occasion",()=>{
  for (const [query,answer,other] of [
    ["How many minutes did I wait in the foyer?","I waited 45 min in the foyer.","I waited two hours in the foyer."],
    ["How far did we cycle today?","We cycled 5.5 km today.","We cycled for half an hour today."],
    ["How much did my parcel weigh?","My parcel weighed half a kilo.","My parcel cost thirty euros."],
    ["How many cups of milk did I use in the sauce?","I used a cup of milk in the sauce.","I used milk and two cups of broth in the sauce."],
    ["How many roses did I pick?","I picked a dozen roses.","I picked roses from five bushes."],
    ["How many books did we read?","We read two novels.","We read books for three weeks."],
    ["What was our final bird count on the morning walk?","We counted eight birds on the morning walk.","We counted six birds before the morning walk."],
    ["How much salt did I use?","I used 10g of salt.","I used salt and a teaspoon of pepper."],
    ["What did my lesson cost at the music school?","I paid £12.50 for my lesson at the music school.","I paid £7 for my lesson at the pool."],
    ["What was my time for the 400m race?","I finished the 400m race in 63 seconds.","I watched Sal finish the 400m race in 64 seconds."],
    ["How much did the museum ticket cost me?","My museum ticket was free.","I bought a museum ticket. I paid $4 for tea."],
    ["How much time did I spend sketching?","I spent an hour sketching.","I finished sketching at 5:30."],
    ["How much of the film did I watch?","I watched a third of the film.","I watched some of the film."],
    ["How long did I work?","I worked for five hours.","I worked a second shift."],
    ["How many students did I bring?","My students were Kim and Lee.","My students were tired and hungry."],
    ["How much did I pay for my lunch?","I paid fifteen dollars for my lunch.","I paid for my lunch. Lin said “I paid ten dollars.”"],
    ["How much did I pay for the hat?","I paid $8 for the hat.","I paid for the hat and spent $15 on lunch."],
  ]) {
    expect(passageRelevant(query,answer),answer).toBe(true);
    expect(passageRelevant(query,other),other).toBe(false);
  }
});

test("ordinary questions, explicit lists and references to previously named items stay eligible",()=>{
  for (const [query,answer] of [
    ["How many colors did I use?","I used these colors: red, blue and green."],
    ["How many students did I bring?","My students were Kim and Lee."],
    ["How many white pebbles did I find?","I searched the pebbles. I found four white ones."],
    ["How many times did I return?","I returned twice before dark."],
    ["How long was my workbench?","My workbench was 1.5 metres long."],
    ["How far along am I with the mural?","I finished the central figure on my mural."],
    ["How much did I miss my sister?","I missed my sister terribly."],
    ["How much fun did I have with my cousins?","I had a lot of fun with my cousins."],
    ["What did I pay for at the pool?","I paid for a towel at the pool."],
    ["Do you remember how far I got on the quilt?","I finished the first square of the quilt."],
  ]) expect(passageRelevant(query,answer),query).toBe(true);
});
