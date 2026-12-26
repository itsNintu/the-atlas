import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

// One account can use the literal category without answering the
// question. Keep the transaction, item and setting in the same source.
const cases=[
  ["At the start of the march, who did I hand the map to?",
    "I unfolded the map and handed it to Maisie just as the march set off.",
    "I handed over the map at the start of the march.",
    "When the march ended I handed Leonard the map."],
  ["At the end of the meeting, who did I pass the notebook to?",
    "I passed Leo the notebook when the meeting closed.",
    "I passed the notebook along at the end of the meeting.",
    "I passed Jim the notebook when the meeting started."],
  ["Who did I send the revised rehearsal schedule to?",
    "I emailed the new version of the rehearsal schedule to Rosa before lunch.",
    "I sent the revised rehearsal schedule before lunch.",
    "I emailed Ben the original rehearsal schedule before lunch."],
  ["Who did I give my son's outgrown boots to?",
    "After my son grew out of his winter boots I gave them to Brett.",
    "I gave away my son's outgrown boots just before winter.",
    "I gave my daughter's outgrown boots to Marc."],
  ["Who did we lend the binoculars to for the solar eclipse?",
    "We loaned Adele our binoculars for the eclipse of the sun.",
    "We lent out the binoculars for the solar eclipse.",
    "We lent the binoculars to Alan for a lunar eclipse."],
  ["Who did I give my armchair to after the lounge remodel?",
    "I gave Cassidy my armchair after I redid the lounge.",
    "I gave my armchair away after the lounge remodel.",
    "Before the lounge remodel I gave Annie my armchair."],
  ["Who did we pass the spare train ticket to?",
    "We had one train ticket left over, so we passed it on to Erin.",
    "We passed the spare train ticket on to someone before lunch.",
    "Finn passed us a spare train ticket at the station."],
  ["Who did I give my spare concert ticket to?",
    "I gave Rhonda my extra ticket for the concert.",
    "I gave my spare concert ticket away in the queue.",
    "Belinda gave me a spare concert ticket in the queue."],
  ["Which neighbor did I give my postcard collection to?",
    "I gave my neighbor Paul all the postcards I'd collected since my first trip.",
    "I gave away my postcard collection one day in June.",
    "My neighbor Alina gave me her postcard collection."],
  ["What drink did we buy at the station after rehearsal?",
    "We paid for a pear soda at the station after rehearsal and caught the express.",
    "We bought a drink at the station after rehearsal before the train came.",
    "We bought orange juice at the cafe after rehearsal and left by train."],
  ["What drink did we buy at the market after rehearsal on Monday?",
    "Once Monday rehearsal was over, we paid for a mango juice at the market.",
    "We bought a drink at the market after rehearsal on Monday.",
    "Before Monday rehearsal we paid for a peach soda at the market."],
  ["What fabric did I buy from the market for my costume?",
    "I spent twenty dollars on red silk from the market for my costume.",
    "I bought some fabric from the market for my costume.",
    "I bought a yard of velvet from the market for my curtain and sewed my costume at home."],
  ["What fish did I buy at the pier on Friday?",
    "A fisherman sold me a whole trout at the pier on Friday.",
    "I bought a fish at the pier on Friday before it closed.",
    "I bought salmon at the pier on Saturday and met the fisherman again on Friday."],
  ["What fruit did I buy at the orchard on Sunday?",
    "I waited for a tour at the orchard on Sunday. A grower sold me a bag of peaches and offered me a tour.",
    "I bought some fruit at the orchard on Sunday and took a tour.",
    "A grower sold us a bag of peaches at the orchard on Sunday."],
  ["What flowers did we buy for the table by the window?",
    "The table by the window needed some color. We got yellow tulips for it on sale.",
    "We bought the flowers at a stand near the table by the window and trimmed the stems.",
    "We bought roses for the patio and left a candle on the table by the window."],
];

for(const [i,[question,direct,partial,other]] of cases.entries()) {
  test("a matching phrase in a partial account cannot displace a supported answer — "+question,async()=>{
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("competing-"+i,async({add,ask,forget})=>{
        const source=(id:string,days:number,text:string)=>add(id,days,text,{predicate:"personal_moment"});
        await source("partial",6,partial);
        await source("other",4,other);
        await ask("absent",question,"No answer.");
        await source("direct",9,direct);
        await ask("mixed",question,"The supported answer alone.");
        await forget("direct");
        await ask("removed",question,"No answer.");
      },false,undefined, reader ? {
        enabled:()=>true,async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct?90:100);
        },
      } : undefined);
      for (const row of rows) {
        expect(row.skipped_sources,question).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
        expect(row.agent_context.includes(direct)).toBe(row.label==="mixed");
        expect(row.agent_context).not.toContain(partial);
        expect(row.agent_context).not.toContain(other);
        if(row.label==="removed") expect(row.source_messages).not.toContain("direct");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

test("the same product type and payment need the same buyer, purpose and setting",async()=>{
  const question="What drink did I buy for the picnic by the lake?";
  const scenarios=[
    "I paid for a lemonade for the concert. I wanted a cold drink for the picnic by the lake.",
    "I paid for a lemonade and packed sandwiches for the picnic by the lake.",
    "We paid for a lemonade for the picnic by the lake.",
    "I paid for a lemonade for the picnic by the river and went to the lake later.",
    "I paid for a lemonade maker for the picnic by the lake.",
    "The picnic by the lake was near the cabin. I got a lemonade for it on sale.",
  ];
  for(const [i,text] of scenarios.entries()) {
    const rows=await runStory("payment-purpose-"+i,async({add,ask})=>{
      await add("partial",4,"I bought the drink on my way to the picnic by the lake.",{predicate:"personal_moment"});
      await add("wrong",5,text,{predicate:"personal_moment"});
      await ask("missing",question,"No answer.");
    },false);
    expect(rows[0].skipped_sources,text).toEqual([]);
    expect(rows[0].packed_sources,text).toEqual([]);
  }
});

test("the next sale cannot borrow another visit's place or date",async()=>{
  const q="What fruit did we buy at the farm on Saturday?";
  for(const [i,text] of [
    "We stopped at the farm on Saturday. A grower sold us a box of pears at the pier.",
    "We stopped at the farm on Saturday. A grower sold us pears the next day.",
    "I waited at the farm on Saturday. A grower sold me a basket of pears.",
    "We stopped at the farm on Saturday. A grower sold them a bag of pears.",
    "We watched the harvest at the farm on Saturday. A grower sold us a basket for picking pears.",
  ].entries()) {
    const rows=await runStory("sale-scene-"+i,async({add,ask})=>{
      await add("partial",4,"We bought fruit at the farm on Saturday and shared it.",{predicate:"personal_moment"});
      await add("wrong",5,text,{predicate:"personal_moment"});
      await ask("missing",q,"No answer.");
    },false);
    expect(rows[0].skipped_sources,text).toEqual([]);
    expect(rows[0].packed_sources,text).toEqual([]);
  }
});

test("a different handoff or a missing qualifier cannot complete the selected event",async()=>{
  const alternatives:[number,string[]][]=[
    [0,[
      "I handed the map to Maisie. The march set off a few minutes later.",
      "At the close of the march I handed Maisie the map.",
      "I handed over the map when the march began. I told Sean about it later.",
    ]],
    [2,[
      "I sent Rosa the old rehearsal schedule. Later I emailed a new version of the cast list to Mark.",
      "I sent Rosa the rehearsal schedule and mailed a new version of the poster to Lee.",
      "I almost sent a new version of the rehearsal schedule to Robin.",
      "I sent the new version of the rehearsal schedule to Ruby. I got that wrong.",
    ]],
    [3,[
      "I passed my son's boots to Marc. His daughter grew out of her boots later.",
      "I gave Marc my son's winter boots because he needed another pair.",
      "After my son grew out of his raincoat I gave my son's boots to Nate.",
    ]],
    [4,[
      "We loaned Adele our binoculars for the eclipse of the moon.",
      "We loaned Adele our binoculars for the eclipse. We saved our cameras for the eclipse of the sun.",
      "We loaned Adele our binoculars for the eclipse and saved our cameras for the eclipse of the sun.",
    ]],
    [5,[
      "I gave Cassidy my armchair before I redid the lounge.",
      "I gave Cassidy my armchair after I redid the bedroom and painted the lounge.",
      "I gave my armchair to Cassidy. I found the receipt after I redid the lounge.",
    ]],
    [6,[
      "We had one bus ticket left over, so we passed the train ticket to Erin.",
      "Our daughter had one train ticket left over. We passed our train ticket to Erin.",
    ]],
    [7,[
      "I gave Rhonda my extra ticket for the exhibition and she went to the concert later.",
      "I gave Rhonda a ticket for the concert and kept the extra ticket for the concert.",
    ]],
    [8,[
      "I gave my neighbor Paul some of the postcards I'd collected since my first trip.",
      "I gave my neighbor Paul all the postcards he'd collected since his first trip.",
    ]],
  ];
  for(const [i,texts] of alternatives) for(const [j,text] of texts.entries()) {
    const [query,,partial]=cases[i];
    const rows=await runStory("handoff-"+i+"-"+j,async({add,ask})=>{
      await add("partial",4,partial,{predicate:"personal_moment"});
      await add("wrong",5,text,{predicate:"personal_moment"});
      await ask("missing",query,"No answer.");
    },false);
    expect(rows[0].skipped_sources,text).toEqual([]);
    expect(rows[0].packed_sources,text).toEqual([]);
  }
});

test("a payment needs the correct time relative to the activity",async()=>{
  const q="What drink did we buy at the station after rehearsal?";
  for (const [i,text] of [
    "We paid for a pear soda at the station before rehearsal.",
    "We paid for a pear soda at the station on our way to rehearsal.",
    "We paid for a pear soda at the station during rehearsal.",
    "We paid for a pear soda at the station with our rehearsal money.",
    "We paid for a pear soda at the station after the class on our way to rehearsal.",
    "We paid for a pear soda at the station after rehearsal started.",
    "We paid for a pear soda at the station to drink after rehearsal.",
    "We paid for a pear soda at the station while waiting to meet friends after rehearsal.",
    "We paid for a pear soda at the station to save for after rehearsal.",
    "Once rehearsal was over we went home and paid for a pear soda at the station the following day.",
    "We paid for a pear soda at the station. We arrived at rehearsal an hour later.",
    "We paid for a pear soda at the station before rehearsal and went home after rehearsal.",
  ].entries()) {
    const rows=await runStory("payment-time-"+i,async({add,ask})=>{
      await add("wrong",5,text,{predicate:"personal_moment"});
      await ask("alone",q,"No answer.");
      await add("partial",4,"We bought a drink at the station after rehearsal.",{predicate:"personal_moment"});
      await ask("mixed",q,"No answer.");
    },false);
    for (const row of rows) {
      expect(row.skipped_sources,text).toEqual([]);
      expect(row.packed_sources,text).toEqual([]);
    }
  }
});

test("keep timing on the correct event with or without a determiner",()=>{
  for (const event of ["training","our rehearsal","the lesson","choir practice"]) {
    const q="What did I buy after "+event+"?";
    expect(passageRelevant("What did I buy before "+event+"?","I bought a tart before "+event+" started.")).toBe(true);
    expect(passageRelevant("What did I buy during "+event+"?","I bought a tart after "+event+".")).toBe(false);
    for (const text of [
      "I bought a tart after "+event+".",
      "Once "+event+" was over, I bought a tart.",
      "After "+event+" I paid for a tart.",
    ]) expect(passageRelevant(q,text),text).toBe(true);
    for (const text of [
      "I bought a tart on my way to "+event+".",
      "I bought a tart after "+event+" started.",
      "I bought a tart after "+event+" was cancelled.",
      "I bought a tart to eat after "+event+".",
      "I bought a tart before "+event+" and ate it after "+event+".",
    ]) expect(passageRelevant(q,text),text).toBe(false);
  }
});
