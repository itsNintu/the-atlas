import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {contextualPurchase,purchase} from "../src/companion-event-purchase.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("an amount must belong to this buyer's completed transaction",()=>{
  for (const query of [
    "Remind me, what was it I spent $14 on at the flower show?",
    "What did I spend 14 bucks on at the flower show?",
  ]) {
    for (const text of [
      "I spent 14 dollars on a pepper plant at the flower show.",
      "I paid $14 for a stone planter at the flower show.",
      "I bought a lemon tree for $14 at the flower show.",
    ]) expect(passageRelevant(query,text),text).toBe(true);
    for (const text of [
      "I spent fourteen minutes at the flower show.",
      "I spent $14 on something at the flower show.",
      "I paid $15 for a lemon tree at the flower show.",
      "I paid $14 for entry to the flower show.",
      "I spent $8 on a lemon tree worth $14 at the flower show.",
      "I bought a rose for $8 at the flower show. My friend spent $14 on a tub.",
      "I spent $14 on a lemon tree at the trade show. The flower show came later.",
    ]) expect(passageRelevant(query,text),text).toBe(false);
  }
});

test("a proposed purchase or a near miss cannot answer what was paid for",()=>{
  const ask="Which print did we end up paying for at the gallery?";
  for (const report of [
    "We finally bought a linocut of the river at the gallery.",
    "We compared five prints before buying a blue woodcut at the gallery.",
    "We liked the snow scene enough to buy it at the gallery.",
  ]) expect(passageRelevant(ask,report),report).toBe(true);
  for (const report of [
    "We nearly bought a linocut of the river at the gallery.",
    "We supposedly paid for a watercolour at the gallery.",
    "We decided to buy a blue woodcut at the gallery.",
    "We liked the snow scene but decided against buying it at the gallery.",
    "We left the gallery before buying a print.",
    "We bought a different print at the gallery.",
    "We bought one at the gallery.",
    "My brother paid for a watercolour at the gallery.",
    "We paid for a woodcut at the gallery. I was wrong.",
  ]) expect(passageRelevant(ask,report),report).toBe(false);
});

test("an order and a payment must agree on the buyer and item",()=>{
  const query="Any chance you remember what we ordered and paid for from the bakery?";
  for (const text of [
    "We ordered and paid for a pecan loaf from the bakery.",
    "We ordered a pecan loaf from the bakery. We paid by card.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "We ordered a pecan loaf from the bakery.",
    "We ordered a pecan loaf from the bakery. A neighbour paid for it.",
    "We ordered a pecan loaf from the bakery. We paid cash for parking.",
    "We paid the bakery for a loaf.",
    "We ordered a pie from the cafe. We paid by card and walked past the bakery.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("a named instrument identifies the relevant purchase",()=>{
  const query="I know I redeemed my museum voucher at the pavilion. What did I get with it?";
  for (const text of [
    "I cashed in my museum voucher at the pavilion to buy a dinosaur model.",
    "I bought a glass bead with my museum voucher at the pavilion.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I redeemed my museum voucher at the pavilion.",
    "I bought a glass bead with my school voucher at the pavilion.",
    "I bought the model at the pavilion. My cousin used the museum voucher.",
    "I used the museum voucher for a badge at the theatre. I visited the pavilion later.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
  const coins="What did we buy with our last two tokens at the pool?";
  expect(passageRelevant(coins,"We dropped our last two tokens into the machine at the pool and got a towel.")).toBe(true);
  expect(passageRelevant(coins,"We dropped our last two tokens into the machine at the pool and Theo got a towel.")).toBe(false);
  expect(passageRelevant(coins,"We got a towel for a dollar at the pool. We saved our last two tokens.")).toBe(false);
});

test("ordinary uses of get, pay or spend don't open a purchase check",()=>{
  for (const ask of [
    "what did i spend my afternoon on at the park",
    "what did i pay for the desk",
    "what time did i buy a ticket",
    "what did i get for my birthday",
    "what did i get with it",
    "what did i buy at the pier and where did we eat",
  ]) expect(purchase(ask),ask).toBeUndefined();
  for (const ask of [
    "i received a birthday card. what did i get with it",
    "my neighbour used a voucher. what did i get with it",
    "i used my discount voucher. what did we get with it",
    "i never used my discount voucher. what did i get with it",
    "i used a voucher. she gave me a ticket. what did i get with it",
    "i was in charge of the parade. what did i get for the volunteers",
  ]) expect(contextualPurchase(ask),ask).toBeUndefined();
});

test("the purpose, payment and report of a charge must agree",()=>{
  const intended="I noticed a charge from the garden shop. What did I get for the balcony?";
  expect(passageRelevant(intended,"I put a folding chair for the balcony on my card at the garden shop.")).toBe(true);
  expect(passageRelevant(intended,"I put a rug for the patio on my card at the garden shop. I swept the balcony later.")).toBe(false);
  expect(passageRelevant(intended,"I put a table for the balcony on my card at the craft shop.")).toBe(false);
  expect(passageRelevant(intended,"I went to the garden shop for the balcony. They ran my card.")).toBe(false);
});

test("a pronoun requires an unambiguous choice by the same person",()=>{
  const ask="Which design did I buy at the stationery shop?";
  expect(passageRelevant(ask,"I chose a red and gold star at the stationery shop. I bought it.")).toBe(true);
  for (const report of [
    "I chose a design at the stationery shop. I bought it.",
    "My friend chose a postcard at the stationery shop. I bought it.",
    "I chose a lighthouse and a boat at the stationery shop. I bought it.",
    "I chose a red and gold star and a boat at the stationery shop. I bought it.",
    "I chose a red and gold star at the art shop. I bought it.",
    "I chose a blue carpet at the stationery shop. I bought it.",
    "I chose a postcard at the stationery shop. My friend bought it.",
  ]) expect(passageRelevant(ask,report),report).toBe(false);
});

for (const [query,answer,detail,partial,nearby] of [
  ["I remember my order at the stationery shop. Which design did I pay for?",
    "I selected a red and gold star at the stationery shop. I bought it.","red and gold star",
    "I selected a design at the stationery shop. I bought it.",
    "My cousin chose a blue and white flower at the stationery shop. I bought it."],
  ["What was the souvenir we picked up for cash at the lighthouse?",
    "We bought a brass compass at the lighthouse. We paid cash.","brass compass",
    "We visited the lighthouse and paid cash for a souvenir.",
    "We bought a poster at the lighthouse. We paid by card."],
  ["I remember the narrow lane by the bookstall. What was the only thing I bought there?",
    "I found the bookstall in a narrow lane. All I bought was a nautical chart.","nautical chart",
    "I bought one thing at the bookstall in the narrow lane.",
    "I walked along the narrow lane. My brother bought a guidebook at the bookstall."],
  ["Can you jog my memory about the thing we bought for the balcony after the storm?",
    "We bought a cedar bench for the balcony after the storm.","cedar bench",
    "We spent some money on the balcony after the storm.",
    "We borrowed a table for the balcony after the storm."],
]) test("keep a single answer and abstain after withdrawal for "+query,async()=>{
  const f=companionFixture();
  try {
    for (const [id,text] of [["item",answer],["vague",partial],["other",nearby]]) {
      const {decision,e}=f.seed(id,at(id==="item"?3:5),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
    }
    const check=async(expected:string[])=>{
      for (const read of [false,true]) {
        const offered:string[]=[];
        f.memory.reader=read ? {enabled:()=>true,async score(r){
          offered.push(...r.texts);
          return r.texts.map(()=>30);
        }} : undefined;
        const packet=await f.recall(query,at(15),{valid_at:undefined,unverified_speaker:false,
          companion_details:true,token_budget:220});
        expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected);
        if (expected.length) expect(packet.agent_context).toContain(detail);
        else expect(packet.agent_context).not.toContain(detail);
        for (const control of [partial,nearby]) {
          expect(offered).not.toContain(control);
          expect(packet.agent_context).not.toContain(control);
        }
      }
    };
    await check(["item"]);
    f.remove("item");
    await check([]);
  } finally { f.store.close() }
});
