import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {requestedEventDetail} from "../src/companion-event-detail.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const dated="What did we order from the deli on Tuesday?";
const lunch="What did I order for breakfast at the hotel?";
const web="What did we order online for the greenhouse?";
const purpose="What did I order for the upstairs reading room?";
const shop="What did we pick up at the fruit stand?";
const dispenser="What did I get from the vending machine at the gym?";
const flowers="Which flowers did I get at the airport florist?";
const relative="What did we get Mum for her birthday?";
const gift="What did we get for the girls’ graduation?";
const self="What did I get myself as a retirement present?";
const choice="Remind me what we got at the winter market.";
const scenes=[
  [dated,"We ordered and paid for two cheese platters from the deli on Tuesday.",
    "We placed an order from the deli on Tuesday.",
    "On Thursday we ordered a pasta salad from the deli."],
  [lunch,"I ordered smoked trout for breakfast at the hotel and paid later.",
    "I ordered breakfast at the hotel and paid later.",
    "I ordered a salad for lunch at the hotel."],
  [web,"We ordered a new heater online for the greenhouse.",
    "We paid for our online order for the greenhouse.",
    "We ordered a fan for the greenhouse in person."],
  [purpose,"I ordered a floor lamp for the upstairs reading room.",
    "I placed an order for the upstairs reading room.",
    "I ordered a table for the downstairs reading room."],
  [dispenser,"I bought a bottle of juice from the vending machine at the gym.",
    "I got my change from the vending machine at the gym.",
    "I bought a soda from the vending machine at the library."],
  [relative,"We chipped in and bought Mum a wool coat for her birthday.",
    "We bought Mum a birthday present.",
    "We bought Mum a camera for her retirement."],
  [choice,"A pair of mittens caught our eye at the winter market. We bought them.",
    "We made a purchase at the winter market.",
    "My neighbors bought a kettle at the winter market."],
] as const;
const paraphrases=[
  [shop,"We stopped at the fruit stand and bought a sack of pears.",
    "We paid for a purchase at the fruit stand.",
    "We picked up raspberries at the corner store."],
  [flowers,"I bought a bunch of red roses from the florist at the airport.",
    "I bought flowers at the airport florist.",
    "I got some lilies from the florist at the stadium."],
  [gift,"For the girls’ graduation we pooled our money and bought a canoe.",
    "We bought the girls a joint graduation gift.",
    "We bought new backpacks for the girls’ camping trip."],
  [self,"I treated myself to a steel watch for retirement.",
    "I bought myself a retirement gift.",
    "I bought my sister a pearl necklace as a retirement present."],
] as const;

for(const [query,answer,...others] of [...scenes,...paraphrases]) {
  test("require the item and the complete acquisition — "+query,()=>{
    for(const ordinary of [false,true]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for(const other of others) expect(passageRelevant(query,other,ordinary),other).toBe(false);
    }
  });
}

for(const [index,[query,answer,...others]] of [...scenes,...paraphrases].entries()) {
  test("keep the correct source until removal — "+query,async()=>{
    for(const read of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("acquisition-"+index,async({add,ask,forget})=>{
        await add("answer",5,answer,{predicate:"personal_moment"});
        await ask("alone",query,"The named item.");
        for(const [j,text] of others.entries()) await add("other"+j,j+2,text,{predicate:"personal_moment"});
        await ask("mixed",query,"The named item.");
        await forget("answer");
        await ask("withdrawn",query,"Unknown.");
      },false,undefined,!read?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===answer?15:90);
        },
      });
      for(const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="withdrawn"?[]:["answer"]);
        expect(row.agent_context.includes(answer),row.label).toBe(row.label!=="withdrawn");
        for(const other of others) expect(row.agent_context).not.toContain(other);
      }
      for(const other of others) expect(offered).not.toContain(other);
    }
  });
}

test("a second action or plan cannot fill in an order",()=>{
  for(const text of [
    "I nearly ordered a side of toast for breakfast at the hotel.",
    "I ordered something for breakfast at the hotel.",
    "I ordered my usual for breakfast at the hotel.",
    "I ordered food for breakfast at the hotel.",
    "I ordered a sandwich at the hotel and stayed for breakfast.",
    "I ordered an omelet for breakfast. I ate at the hotel.",
    "I ordered an omelet for breakfast at the hotel. I made that up.",
    "I heard I ordered an omelet for breakfast at the hotel.",
    "I dreamed I ordered an omelet for breakfast at the hotel.",
    "I ordered an omelet for breakfast at the hotel. Correction, I had soup.",
    "I ordered an omelet for breakfast at the hotel in our school play.",
    "I ordered the staff to serve breakfast at the hotel.",
    "I ordered fruit for breakfast at the hotel restaurant across town.",
  ]) expect(passageRelevant(lunch,text),text).toBe(false);
  for(const text of [
    "On Tuesday, we ordered a vegetable tray from the deli.",
    "We ordered a vegetable tray on Tuesday from the deli.",
    "We placed an order for a vegetable tray on Tuesday from the deli.",
    "We put in an order for a vegetable tray from the deli on Tuesday.",
  ]) expect(passageRelevant(dated,text),text).toBe(true);
  for(const text of [
    "We ordered a loaf from the deli.",
    "We ordered a loaf from the deli and called on Tuesday.",
    "We ordered a loaf on Tuesday and paid for soup from the deli.",
    "We ordered a loaf from the deli for delivery on Tuesday.",
    "We ordered a loaf from the deli on Friday. On Tuesday we paid.",
  ]) expect(passageRelevant(dated,text),text).toBe(false);
});

test("a shop visit, choice or gift must belong to the same buyer",()=>{
  for(const text of [
    "We passed the fruit stand and bought a bag of cherries.",
    "We stopped at the fruit stand and bought lemons at the grocery store.",
    "We stopped at the fruit stand and bought lemons in the corner shop.",
    "We stopped at the fruit stand and bought a pear after we left.",
    "We got lost at the fruit stand.",
    "We picked up our aunt at the fruit stand.",
    "We picked up Clara at the fruit stand.",
    "We picked up a cold at the fruit stand.",
    "We got a refund at the fruit stand.",
    "We paid for parking at the fruit stand.",
    "We picked up the order at the fruit stand.",
    "We got a carton of eggs on the way home from the fruit stand.",
  ]) expect(passageRelevant(shop,text),text).toBe(false);
  for(const text of [
    "A pair of socks caught my eye at the winter market. We bought them.",
    "An apron and a hat caught our eye at the winter market. We bought them.",
    "A pair of socks caught our eye at the winter market. We bought them online.",
    "A pair of socks caught our eye at the winter market. We bought it.",
    "A pair of socks caught our eye at the winter market. We nearly bought them.",
    "A pair of socks caught our eye at the winter market. Our friends bought them.",
  ]) expect(passageRelevant(choice,text),text).toBe(false);
  for(const text of [
    "We bought Mum a birthday gift for her birthday.",
    "We got Mum something for her birthday.",
    "We bought Mum's friend a scarf for her birthday.",
    "We bought a scarf for her birthday. Mum loved it.",
  ]) expect(passageRelevant(relative,text),text).toBe(false);
});

test("a reported item can precede the payment or be named in the order",()=>{
  for(const [query,text] of [
    [choice,"A green blanket caught our eye at the winter market. We bought it for $25."],
    [choice,"A pair of ski boots caught our eye at the winter market. We bought them for half price."],
    [web,"We placed an online order for a watering can for the greenhouse."],
    [shop,"We picked up a dozen plums at the fruit stand."],
    [shop,"We got fresh pears from the fruit stand."],
    [relative,"We bought a framed map for Mum for her birthday."],
    [self,"I bought myself a watch as a retirement gift."],
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for(const [query,text] of [
    [web,"We ordered everything online for the greenhouse."],
    [web,"We ordered a pot for the greenhouse and paid online."],
    [web,"We ordered a plant online and built a shelf for the greenhouse."],
    [web,"We ordered the online version for the greenhouse."],
    [self,"I bought a coat for retirement."],
    [gift,"We got together for the girls’ graduation."],
    [gift,"We bought new rings for our friends for the girls’ graduation."],
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("leave other senses of get and pick up outside this check",()=>{
  for(const ask of [
    "what did i get for my birthday",
    "what did we get for winning the relay at the sports festival",
    "what did we get in exchange for our car",
    "what did i get done on tuesday",
    "what did we pick up at the bus stop",
    "who did i pick up at the market",
  ]) expect(requestedEventDetail(ask),ask).toBeUndefined();
});
