import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const clues=[
  ["I'm drawing a blank. Who did I hand the ballot box over to after voting?",
   "After voting I checked the seal and turned the ballot box over to the town clerk.",
   "After voting I handed over the ballot box outside the hall.",
   "I handed the ballot box over to Morgan before voting."],
  ["What did I buy at the autumn market?",
   "I bought a bag of roasted chestnuts at the autumn market and ate half on the way home.",
   "I bought something at the autumn market and ate half on the way home.",
   "I bought a hot cider in the park and ate a snack at the autumn market."],
];

for (const [i,[query,direct,partial,other]] of clues.entries()) {
  test("the speaker's own action has to answer "+query,async()=>{
    expect(passageRelevant(query,direct),direct).toBe(true);
    for (const text of [partial,other]) for (const mode of [true,false])
      expect(passageRelevant(query,text,mode),text).toBe(false);
    for(const reader of [false,true]) {
      const sent:string[]=[];
      const result=await runStory("clues-"+i,async({add,ask,forget})=>{
        await add("direct",1,direct,{predicate:"personal_moment"});
        await ask("only",query,"A particular participant or purchase.");
        await add("partial",2,partial,{predicate:"personal_moment"});
        await add("other",3,other,{predicate:"personal_moment"});
        await ask("several",query,"The same answer.");
        await forget("direct");
        await ask("gone",query,"Unknown.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          sent.push(...texts);
          return texts.map(()=>50);
        },
      }:undefined);
      for (const row of result) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="gone"?[]:["direct"]);
      }
      expect(sent.every(text=>text===direct)).toBe(true);
    }
  });
}

test("an opener cannot supply a recipient or override a refusal",async()=>{
  const query="Who did I give the spare backpack to?";
  const rows=await runStory("opener-scope",async({add,ask})=>{
    await add("gift",1,"I gave the spare backpack to Yvonne.",{predicate:"personal_moment"});
    await ask("plain","I am drawing a blank. "+query,"Yvonne.");
    await ask("not requested","Do not use my history. I'm drawing a blank. "+query,"Withhold.");
    await ask("quoted",'I am drawing a blank. Ana asked, "'+query+'"',"Withhold.");
    await ask("missing","I'm drawing a blank. Who did I give it to?","Withhold.");
  });
  expect(rows.map(row=>row.packed_sources)).toEqual([["gift"],[],[],[]]);
});

test("a later visit and a longer venue name cannot supply a purchase location",()=>{
  const query="What did I buy at the autumn market?";
  for (const text of [
    "I bought a pencil and went to lunch at the autumn market.",
    "I bought a pencil and picked up my bag at the autumn market.",
    "I bought a pencil and my roommate ate at the autumn market.",
    "I bought a pencil at the autumn market and garden fair.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("a remembered payment and the given place must belong to one personal purchase",async()=>{
  const query="I remember paying in coins. What did I buy at the campsite shop?";
  const purchase="I paid for a roll of tape with coins at the campsite shop";
  const direct=purchase+" after I noticed a tear in my sleeping bag.";
  const controls=[
    "I bought a bottle of water at the campsite shop.",
    "I paid by card for a bottle of water at the campsite shop.",
    "I paid for a bottle of water at the campsite shop and paid for parking with coins.",
    "I paid for a toy with coins at the bakery. I bought fruit at the campsite shop.",
    "I bought a purse with coins inside at the campsite shop.",
    "I paid for it with coins at the campsite shop.",
    "I paid for a snack at the campsite shop with coins from the fountain. I made that up.",
    "My aunt paid for a roll of tape with coins at the campsite shop.",
    "At the campsite shop I wished I had paid in coins for the tape.",
    "I paid in coins for a notebook at a stall next to the campsite shop.",
    "I paid for a pencil with coins at the campsite shop after promising to pay by card. Correction, it was free.",
  ];
  for (const mode of [true,false]) {
    expect(passageRelevant(query,direct,mode)).toBe(true);
    for (const text of controls) expect(passageRelevant(query,text,mode),text).toBe(false);
  }
  const sent:string[]=[];
  const rows=await runStory("remembered-payment",async({add,ask,forget})=>{
    await add("coins",1,direct,{predicate:"personal_moment"});
    await ask("direct",query,"A roll of tape.");
    await add("method",2,controls[1],{predicate:"personal_moment"});
    await add("place",3,controls[9],{predicate:"personal_moment"});
    await ask("mixed",query,"A roll of tape.");
    await forget("coins");
    await ask("gone",query,"Unknown.");
  },false,undefined,{enabled:()=>true,async score({texts}){sent.push(...texts);return texts.map(()=>50)}});
  for(const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.label==="gone"?[]:["coins"]);
    expect(row.agent_context.includes(purchase)).toBe(row.label!=="gone");
    expect(row.agent_context).not.toContain("sleeping bag");
  }
  expect(sent).toEqual([]);
});

test("a method is explicit in both the reminder and the receipt",()=>{
  for(const [method,paid] of [
    ["in coins","I paid in coins for a roll of tape at the campsite shop."],
    ["in cash","I bought a map at the campsite shop with cash."],
    ["by card","I paid by card for a packet of needles at the campsite shop."],
    ["by credit card","I paid for a pan by credit card at the campsite shop."],
  ]) {
    const q="I remember paying "+method+". What did I buy at the campsite shop?";
    expect(passageRelevant(q,paid),paid).toBe(true);
    expect(passageRelevant(q,paid.replace("campsite shop","campground"))).toBe(false);
    expect(passageRelevant(q,"I paid for the tent with tokens at the campsite shop.")).toBe(false);
  }
});
