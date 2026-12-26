import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

// A completed sale, payment or delivery is insufficient on its own.
// Require its other participant in both the ordinary and reader paths.
const exchanges=[
  ["Who did I sell the garden bench to?",
    "I sold the garden bench to my next-door neighbor for forty dollars.",
    "I sold the garden bench for forty dollars in cash.",
    "I bought a garden bench from Petra."],
  ["Who bought our blue kayak from us?",
    "We sold our blue kayak to Ellen.",
    "We sold our blue kayak at the end of summer.",
    "We bought our blue kayak from Brian."],
  ["Who did we sell the camera to again?",
    "Gwen bought the camera from us for a trip.",
    "We sold the camera at the market.",
    "I sold the camera to Gwen at the market."],
  ["Who did we pay the cleaning deposit to?",
    "We paid Ms. Ortega the cleaning deposit in cash.",
    "We paid the cleaning deposit in two installments.",
    "Gina paid us the cleaning deposit."],
  ["Who did I forward the studio invoice to?",
    "I forwarded the studio invoice to Omar for his records.",
    "I forwarded the studio invoice from my phone.",
    "I sent Omar a copy of the studio invoice."],
  ["Do you remember who we texted the travel plans to?",
    "We texted Jonah the travel plans.",
    "We texted the travel plans from the hotel.",
    "We emailed the travel plans to Zoe."],
  ["Who did I donate the painting to?",
    "I donated the painting to Mr. Kim at the fundraiser.",
    "I donated the painting at the fundraiser.",
    "Ruth donated the painting to me."],
  ["Who did I transfer the train tickets to?",
    "I transferred both train tickets to Alexa via the website.",
    "I transferred the train tickets online.",
    "I transferred my train ticket refund to my savings account."],
  ["Who did I toss the frisbee to?",
    "I tossed the frisbee to Martin in the park.",
    "I tossed the frisbee across the park.",
    "I watched my sister toss the frisbee to Martin."],
  ["Who did I share my travel album with?",
    "I shared my travel album with Anya after class.",
    "I shared my travel album online.",
    "I shared my family album with Anya."],
  ["Who did we leave the suitcase with at the station?",
    "We left the suitcase with the attendant at the station.",
    "We left the suitcase at the station.",
    "We left the suitcase with Eliza before going to the station."],
  ["Who did we drop the stew off with?",
    "We dropped off the stew with Marco at the shelter.",
    "We dropped the stew off in a thermos.",
    "We dropped the casserole off with Marco."],
] as const;

for (const [i,[query,direct,partial,other]] of exchanges.entries()) {
  test("a named recipient and action are required for "+query,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      for (const text of [partial,other])
        expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("action-"+i,async({add,ask,forget})=>{
        const put=(key:string,day:number,text:string)=>add(key,day,text,{predicate:"personal_moment"});
        await put("direct",2,direct);
        await ask("direct",query,"The recipient.");
        await put("partial",4,partial);
        await put("other",5,other);
        await ask("mixed",query,"The recipient.");
        await forget("direct");
        await ask("gone",query,"Missing evidence.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(()=>50);
        },
      }:undefined);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="gone"?[]:["direct"]);
        expect(row.agent_context.includes(direct),row.label).toBe(row.label!=="gone");
      }
      for (const wrong of [partial,other]) expect(offered).not.toContain(wrong);
    }
  });
}

const sale="Who bought my stone planter from me?";
const rejections=[
  [sale,[
    "My stone planter bought a lot of interest from me.",
    "The shop bought my stone planter from me.",
    "My friend said Paula bought my stone planter from me.",
    "Paula said that I sold my stone planter to Martin.",
    "I sold our stone planter to Martin.",
    "I sold my stone planter stand to Martin.",
    "I sold my stone planter with its stand to Martin.",
    "I sold my stone planter of flowers to Martin.",
    "I sold my stone planter for a dollar to raise money.",
    "I sold the stone planter to the shelf.",
    "I sold my stone planter to a customer or a friend.",
    "I almost sold my stone planter to Martín.",
    "I sold my stone planter to Martín. Actually, I sold it to June.",
    "June bought my stone planter from me. Actually, Morgan bought it.",
    "June bought my stone planter from me and Leo bought it from me too.",
    "I sold my stone planter to May and sold it to Leo too.",
    "I sold my stone planter to May. I sold my stone planter to Leo.",
    "May bought my stone planter from me after Leo bought it from me.",
    "I sold my stone planter to May or June.",
    "I sold my stone planter to May and June.",
    "May bought my stone planter from us.",
    "Aunt Ruth bought my stone planter from a shop and a vase from me.",
    "June bought my stone planter after taking a loan from me.",
    "She said, “I sold my stone planter to Dr. Fox.”",
  ]],
  ["Who did we pay the deposit to?",[
    "We paid the deposit to secure the cottage.",
    "We paid it to Leila and discussed the deposit.",
    "We paid the deposit to the account last week.",
    "I paid Mr. Fu the deposit.",
    "We paid Mr. Fu for the deposit.",
    "We paid the deposit to Ms. Fu. Correction, we paid Mr. Li.",
  ]],
  ["Who did I transfer the tickets to?",[
    "I transferred the tickets to my savings account.",
    "I transferred the tickets to the new folder.",
    "I transferred the tickets to the customer's account.",
    "I transferred the tickets to June's phone.",
  ]],
  ["Who did I share the photo with?",[
    "I shared the photo with a caption.",
    "I shared the photo with a sticker on the back.",
    "I shared the photo online and went home with Alex.",
  ]],
  ["Who did we drop off the envelope with?",[
    "We dropped the envelope with my neighbor.",
    "We dropped off the envelope with a return label.",
    "We dropped off the envelope with the seal broken.",
  ]],
  ["Who did I leave my suitcase with at the station?",[
    "I left my suitcase with a sticker at the station.",
    "I left my suitcase with the handle up at the station.",
    "I left my suitcase with Fleur and met Ann at the station.",
    "I left my suitcase with Fleur at the station cafe.",
    "I left my suitcase with Fleur before eating lunch at the station.",
  ]],
] as const;

for (const [query,controls] of rejections) test("ambiguous or incomplete exchanges stay out of the reader for "+query,()=>{
  for (const text of controls) for (const ordinary of [true,false])
    expect(passageRelevant(query,text,ordinary),text).toBe(false);
});

test("two possible buyers stay unresolved until only one sale survives",async()=>{
  for (const reader of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("multiple-buyers",async({add,ask,forget})=>{
      await add("first",1,"I sold my stone planter to Martín.",{predicate:"personal_moment"});
      await add("second",2,"June bought my stone planter from me.",{predicate:"personal_moment"});
      await ask("both",sale,"Unknown buyer.");
      await forget("second");
      await ask("one",sale,"Martín.");
    },false,undefined,reader?{
      enabled:()=>true,
      async score({texts}) {
        offered.push(...texts);
        return texts.map(()=>50);
      },
    }:undefined);
    expect(rows.map(row=>row.packed_sources)).toEqual([[],["first"]]);
    expect(offered.every(text=>!text.includes("June"))).toBe(true);
  }
});
