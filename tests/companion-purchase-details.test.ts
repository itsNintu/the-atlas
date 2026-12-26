import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const taste="What dessert did we buy from the counter beside the fountain?";
const cake="We sampled several desserts at the counter beside the fountain and chose a lemon tart. We paid for a slice.";
const swatch="Which shade of paint did we buy during the clearance sale for our study?";
const finish="We compared swatches during the clearance sale. We bought a litre of deep turquoise for our study.";
const trip="What snack did we buy by the pier on the ride out to the island?";
const snack="We stopped on the ride out to the island. We bought a bag of almonds from a vendor by the pier.";

for (const [i,[query,direct,partial,other]] of [
  [taste,cake,
    "We sampled several desserts at the counter beside the fountain and chose a lemon tart. We asked about the price of a slice.",
    "We sampled several desserts at the counter beside the fountain and chose a brownie. They paid for a slice."],
  [swatch,finish,
    "We liked red paint for our study during the clearance sale. We bought a tin of paint.",
    "We bought blue paint for our bedroom during the clearance sale. Our study was next."],
  [trip,snack,
    "We stopped to buy a snack by the pier on the ride out to the island. We paid cash.",
    "We bought some crackers by the pier on the ride back from the island."],
  ["What shoes did we buy for our recital?","We bought tan loafers for our recital.",
    "We bought some shoes for our recital and took them home.",
    "We bought hiking boots for our summer camp. We wore them to our recital."],
].entries()) {
  test("an item needs a supporting transaction under every requested condition — "+query,async()=>{
    for (const withReader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("transaction-"+i,async({add,ask,forget})=>{
        await add("partial",3,partial,{predicate:"personal_moment"});
        await ask("partial",query,"No item established.");
        await add("other",4,other,{predicate:"personal_moment"});
        await ask("controls",query,"No evidence.");
        await add("direct",5,direct,{predicate:"personal_moment"});
        await ask("mixed",query,"Only the named item.");
        await forget("direct");
        await ask("withdrawn",query,"No evidence.");
      },false,undefined,withReader ? {
        enabled:()=>true,async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct?20:100);
        },
      } : undefined);
      for (const row of rows) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
        expect(row.agent_context,row.label).not.toContain(partial);
        expect(row.agent_context,row.label).not.toContain(other);
        if (row.label==="withdrawn") expect(row.agent_context).not.toContain(direct);
      }
      expect(offered).not.toContain(other);
      expect(offered).not.toContain(partial);
    }
  });
}

test("a paid serving must refer to the sole named choice from the requested selection",()=>{
  expect(passageRelevant(taste,cake)).toBe(true);
  expect(passageRelevant("What bread did I buy from the mill shop?",
    "I tried three breads at the mill shop and settled on black rye. I paid by weight for a small piece.")).toBe(true);
  expect(passageRelevant("What cake did I buy at the cafe?",
    "I tried three cakes at the cafe and selected a carrot cake. I paid for a slice.")).toBe(true);
  for (const text of [
    cake.replace("the fountain","the gallery"),
    cake.replace("We sampled","They sampled"),
    cake.replace("We paid","They paid"),
    cake.replace("desserts","soups"),
    cake.replace("a lemon tart","a dessert"),
    cake.replace("a lemon tart","a lemon tart and a brownie"),
    cake.replace("a lemon tart","a lemon tart or a brownie"),
    cake.replace("a lemon tart","a sandwich"),
    cake.replace("chose","almost chose"),
    cake.replace("a slice","a slice of bread"),
    cake.replace("a slice","a slice elsewhere"),
    cake.replace("We paid","We never paid"),
    cake.replace("We paid","We planned to pay"),
  ]) expect(passageRelevant(taste,text),text).toBe(false);
});

test("a colour belongs to the item and the purpose of this purchase",()=>{
  expect(passageRelevant("What colour paint did we buy for our study during the clearance sale?",finish)).toBe(true);
  for (const text of [
    finish,
    "During the clearance sale we bought pale blue paint for our study.",
    "We bought a can of red paint for our study during the clearance sale.",
  ]) expect(passageRelevant(swatch,text),text).toBe(true);
  for (const text of [
    finish.replace("We compared","They compared"),
    finish.replace("during","before"),
    finish.replace("our study","our hall"),
    finish.replace("deep turquoise","paint"),
    finish.replace("deep turquoise","white primer"),
    finish.replace("We bought","We considered buying"),
    finish.replace("We bought","The next week we bought"),
    "We rejected blue paint for our study during the clearance sale. We bought plain paint.",
    "We bought green or blue paint for our study during the clearance sale.",
    "We bought a blue paint brush for our study during the clearance sale.",
    "We bought paint for our study during the clearance sale. We drove home in our red car.",
  ]) expect(passageRelevant(swatch,text),text).toBe(false);
  const scarf="What color scarf did I buy at the gift shop?";
  expect(passageRelevant(scarf,"I bought a dark blue scarf at the gift shop.")).toBe(true);
  expect(passageRelevant(scarf,"I bought a blue silk scarf with a fringe at the gift shop.")).toBe(true);
  expect(passageRelevant(scarf,"I bought a wool scarf at the gift shop. I wore a blue coat.")).toBe(false);
  expect(passageRelevant(scarf,"I bought a wool scarf with red tassels at the gift shop.")).toBe(false);
});

test("a stop on a journey has a location and a direction",()=>{
  expect(passageRelevant(trip,snack)).toBe(true);
  expect(passageRelevant(trip,"On our ride out to the island we bought crackers by the pier.")).toBe(true);
  for (const text of [
    snack.replace("the pier","the station"),
    snack.replace("out to","back from"),
    snack.replace("the island","the airport"),
    snack.replace("We stopped","They stopped"),
    snack.replace("We bought","We wanted to buy"),
    snack.replace("by the pier","by the pier the next day"),
    snack.replace("by the pier","by the pier on the ride back from the island"),
    snack.replace("a bag of almonds","something"),
    "We bought crackers by the pier and ate them on the ride out to the island.",
    "We bought crackers at the market on the ride out to the island. We ate them by the pier.",
    "We rested by the pier on the ride out to the island and bought crackers at the depot.",
    "We stopped by the pier on the ride out to the island and bought crackers the next day.",
  ]) expect(passageRelevant(trip,text),text).toBe(false);
});

test("a repeated purpose does not identify a product",()=>{
  const tickets="What tickets did I buy for the outing?";
  expect(passageRelevant(tickets,"I bought two tickets for the outing.")).toBe(false);
  expect(passageRelevant(tickets,"I bought some tickets for the outing.")).toBe(false);
  expect(passageRelevant(tickets,"I bought cinema tickets for the outing.")).toBe(true);
  expect(passageRelevant("What tickets did I buy at the kiosk?",
    "I bought tickets for a matinee at the kiosk.")).toBe(true);
});
