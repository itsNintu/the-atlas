import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {directStatements} from "../src/companion-cues.ts";
import {purchase} from "../src/companion-event-purchase.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const price="What did I spend $14 on at the flower show?";
const order="What did we order and pay for from the bakery?";
const print="Which print did we pay for at the gallery?";
const seller="What did I buy from the farmers market?";
const cash="What was the souvenir we picked up for cash at the lighthouse?";

test("an exact amount cannot be part of a price, estimate, range or discount",()=>{
  for (const report of [
    "I bought a blue vase for $14.00 at the flower show.",
    "I paid the florist $14 for orchids at the flower show.",
    "I spent exactly 14 dollars on orchids at the flower show.",
    "The florist sold me a vase for $14 at the flower show.",
  ]) expect(passageRelevant(price,report),report).toBe(true);
  for (const report of [
    "I bought a blue vase for $14.50 at the flower show.",
    "I bought a blue vase for $14,500 at the flower show.",
    "I bought a tray for $14 less than the asking price at the flower show.",
    "I paid a $14 deposit for a ticket at the flower show.",
    "I spent about $14 on roses at the flower show.",
    "I spent less than 14 dollars on tulips at the flower show.",
    "I paid 14 dollars and 60 cents for tulips at the flower show.",
    "I bought a blue vase for 14 dollars and 60 cents at the flower show.",
    "The florist sold me a vase worth $14 for $8 at the flower show.",
    "The roses at the flower show cost me more than $14.",
    "I spent $14 each on two trays at the flower show.",
  ]) expect(passageRelevant(price,report),report).toBe(false);
  const check=purchase("what did i spend $14.50 on at the flower show")!;
  for (const [amount,expected] of [["$14.50",true],["14.50 dollars",true],["14 dollars and 50 cents",true],
    ["$14",false],["$14.05",false]] as const) {
    const text="I spent "+amount+" on orchids at the flower show.";
    expect(check([...directStatements(text,true,true)],text),amount).toBe(expected);
  }
});

test("a receipt belongs to the same order and the same customer",()=>{
  for (const q of [order,"Any chance you remember what we ordered and paid for from the bakery?"]) {
    for (const text of [
      "We ordered and paid for a baguette from the bakery.",
      "We ordered a pie from the bakery. We paid cash.",
      "We ordered a pie from the bakery. We paid by card at the bakery.",
      "We ordered a pie from the bakery. We paid by card for the pie.",
      "We ordered a pie from the bakery. We paid for it by card.",
    ]) expect(passageRelevant(q,text),text).toBe(true);
    for (const text of [
      "We ordered a pie from the bakery. We never paid for it.",
      "We ordered a pie from the bakery. We paid cash to the driver.",
      "We ordered a pie from the bakery. We paid by card at the butcher.",
      "We ordered a pie from the bakery and paid cash at the butcher.",
      "We ordered a pie from the bakery. We went to the butcher and paid cash.",
      "We ordered a pie from the bakery. We paid by card for the taxi.",
      "We ordered a pie from the bakery. Our aunt paid for it.",
      "We ordered a pie from the bakery. We paid for it but our card was declined.",
    ]) expect(passageRelevant(q,text),text).toBe(false);
  }
  expect(passageRelevant(cash,"We bought a scarf by card at the lighthouse. We paid cash to the driver.")).toBe(false);
  const bakery="What did we pay for at the bakery?";
  expect(passageRelevant(bakery,"We paid for a cake at the bakery but our card was declined.")).toBe(false);
  expect(passageRelevant(bakery,"We visited the bakery. We paid for a cake.")).toBe(true);
  expect(passageRelevant(seller,"My sister chose a pear at the farmers market. I paid for the pear.")).toBe(false);
});

test("the purchase must actually use the named means of payment",()=>{
  const shop="I noticed a charge from the garden shop. What did I get for the balcony?";
  const credit="I used my museum voucher at the pavilion. What did I get with it?";
  expect(passageRelevant(shop,"I bought a chair for the balcony at the garden shop.")).toBe(true);
  expect(passageRelevant(shop,"I bought a chair for the balcony at the outlet after visiting the garden shop.")).toBe(false);
  expect(passageRelevant(credit,"I bought a poster using my museum voucher at the pavilion.")).toBe(true);
  expect(passageRelevant(credit,"I bought a poster with a picture of my museum voucher at the pavilion.")).toBe(false);
  expect(passageRelevant("What did I pay cash for at the pool?","I paid cash for a towel at the pool.")).toBe(true);
  expect(passageRelevant("What did I pay cash for at the pool?","I paid by card for a towel at the pool.")).toBe(false);
});

test("a category identifies the item bought, including a choice followed by a pronoun",()=>{
  for (const text of ["We paid for a framed print at the gallery.","We paid for an etching at the gallery."])
    expect(passageRelevant(print,text),text).toBe(true);
  for (const text of [
    "We paid for parking at the gallery.",
    "We paid for lunch at the gallery. We browsed the prints.",
    "We saw a print at the gallery and bought a postcard.",
    "We won the bidding on a woodcut print at the gallery. The bill is still due.",
  ]) expect(passageRelevant(print,text),text).toBe(false);
  const novel="Which novel did I buy at the bookshop?";
  expect(passageRelevant(novel,"I chose a mystery novel at the bookshop. I bought it.")).toBe(true);
  for (const text of [
    "I chose a guide to writing a novel at the bookshop. I bought it.",
    "I bought a book about novel writing at the bookshop.",
    "I bought a cookbook at the bookshop.",
  ]) expect(passageRelevant(novel,text),text).toBe(false);
});

test("a place mentioned in a journey need not be the seller or the site of payment",()=>{
  for (const text of [
    "I bought a scarf on my way home from the farmers market.",
    "I bought a scarf after returning from the farmers market.",
    "I bought a train ticket from the farmers market to the station.",
  ]) expect(passageRelevant(seller,text),text).toBe(false);
  const site="What did I buy at the farmers market?";
  for (const text of [
    "I paid for a train ticket to the farmers market.",
    "I came home with a gift from a friend at the farmers market.",
    "I went to the farmers market and bought a bag of flour on the train home.",
  ]) expect(passageRelevant(site,text),text).toBe(false);
});

test("a direct sale can name a subtype, a purpose or an enclosing venue",()=>{
  const tool="What tool did we buy at the repair cafe?";
  for (const text of [
    "We bought a claw hammer at the repair cafe.",
    "We watched the volunteers at the repair cafe. An apprentice sold us a small vise.",
  ]) expect(passageRelevant(tool,text),text).toBe(true);
  for (const text of [
    "We left the repair cafe. We bought a wrench.",
    "They visited the repair cafe. We bought a wrench.",
    "We bought something at the repair cafe. We bought pliers.",
    "We bought a tool catalog at the repair cafe.",
  ]) expect(passageRelevant(tool,text),text).toBe(false);
  expect(passageRelevant("What drink did I buy at the beach?",
    "I spent a fiver on lemonade to drink at the beach.")).toBe(true);
  const book="What book did I buy at the festival in the library?";
  expect(passageRelevant(book,"I went to the festival at the library and bought a copy of Star Park.")).toBe(true);
  expect(passageRelevant(book,"I bought a novel at the festival in the town hall. I returned it to the library.")).toBe(false);
  expect(passageRelevant("What did I buy for the picnic at the canteen?",
    "I made sandwiches for the picnic and bought a mug at the canteen.")).toBe(false);
});

test("follow-up cash details must continue the same payment",()=>{
  for (const text of [
    "We ordered rolls from the bakery. We paid with cash we had saved.",
    "We ordered rolls from the bakery. We paid cash and received three coins in change.",
  ]) expect(passageRelevant(order,text),text).toBe(true);
  for (const text of [
    "We ordered rolls from the bakery. We paid cash we had saved for a cab.",
    "We ordered rolls from the bakery. We paid cash for parking and got change.",
  ]) expect(passageRelevant(order,text),text).toBe(false);
});

test("a seller or named source of funds must belong to the purchase",()=>{
  const seller="What did I buy off my cousin?";
  expect(passageRelevant(seller,"I bought a desk off my cousin.")).toBe(true);
  expect(passageRelevant(seller,"My cousin was relocating, so I bought a desk off her.")).toBe(true);
  expect(passageRelevant(seller,"I sold my cousin an armchair.")).toBe(false);
  expect(passageRelevant(seller,"My cousin was browsing, so I bought a desk off the landlord.")).toBe(false);
  const funds="What did we buy online with our summer savings?";
  expect(passageRelevant(funds,"We used our summer savings to order a camera online.")).toBe(true);
  expect(passageRelevant(funds,"We bought a tent online with our summer savings.")).toBe(true);
  for (const text of [
    "We used our summer savings to order a camera. We listed our telescope online.",
    "We bought a camera online with a gift card. We used our summer savings for a tent.",
    "We spent our summer savings online.",
  ]) expect(passageRelevant(funds,text),text).toBe(false);
});

for (const [query,answer,other] of [
  [price,"I bought a blue vase for $14 at the flower show.",
    "I spent less than $14 on tulips at the flower show."],
  [price,"I bought a blue vase for $14 at the flower show.",
    "I bought a card for $14.50 at the flower show."],
  [order,"We ordered and paid for a baguette from the bakery.",
    "We ordered a pie from the bakery. We never paid for it."],
  [order,"We ordered and paid for a baguette from the bakery.",
    "We ordered a pie from the bakery. We paid by card at the butcher."],
  ["What did we pay for at the bakery?","We paid for a baguette at the bakery.",
    "We ordered a pie at the bakery. We paid cash for a taxi."],
  [cash,"We bought a brass compass at the lighthouse. We paid cash.",
    "We bought a scarf by card at the lighthouse. We paid cash to the driver."],
  [print,"We paid for a woodcut print at the gallery.",
    "We paid for lunch at the gallery. We browsed the prints."],
  [seller,"I bought a jar of honey from the farmers market.",
    "I bought a scarf on my way home from the farmers market."],
]) test("exclude unrelated sales before comparison and after withdrawal — "+other,async()=>{
  const f=companionFixture();
  try {
    const add=(id:string,text:string,day:number)=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
    };
    const check=async(expected:string[])=>{
      for (const observe of [false,true]) {
        const offered:string[]=[];
        f.memory.reader=observe?{enabled:()=>true,async score(r){
          offered.push(...r.texts);
          return undefined;
        }}:undefined;
        const p=await f.recall(query,at(15),{valid_at:undefined,unverified_speaker:false,
          companion_details:true,token_budget:220});
        expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected);
        expect(p.agent_context!.includes(answer)).toBe(expected.length>0);
        expect(p.agent_context).not.toContain(other);
        expect(offered).not.toContain(other);
      }
    };
    add("other",other,7);
    await check([]);
    add("answer",answer,4);
    await check(["answer"]);
    f.remove("answer");
    await check([]);
  } finally { f.store.close() }
});
