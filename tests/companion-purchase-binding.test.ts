import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const market="What did I buy at the harvest market?";
const seller="What did I buy from the village potter?";
const venueFirst="What did I buy at the harvest market from the village potter?";
const vendorFirst="What did I buy from the village potter at the harvest market?";
const purpose="What did I buy for the cabin at the harvest market?";

for (const [query,answer,other] of [
  [seller,"I ended up buying a teapot from the village potter.",
    "I bought a bowl for the village potter from the town store."],
  [market,"I ended up buying a purple shawl at the harvest market.",
    "I only paid for admission to the harvest market."],
  [venueFirst,"I bought a teapot from the village potter at the harvest market.",
    "I bought a mug from the town shop at the harvest market. I met the village potter later."],
  [vendorFirst,"At the harvest market, the village potter sold me a teapot.",
    "The village potter sold me a mug at the winter market. We talked about the harvest market."],
  [purpose,"I ended up buying a wool blanket for the cabin at the harvest market.",
    "I was at the harvest market. I bought a chair for the cabin at the summer bazaar."],
]) test("keep the purchase tied to the requested sale for "+query,async()=>{
  for (const reverse of [false,true]) {
    const f=companionFixture();
    try {
      const sources=[["item",answer],["other",other]];
      for (const [id,text] of reverse?sources.reverse():sources) {
        const {decision,e}=f.seed(id,at(id==="item"?3:7),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      }
      const check=async(expected:string[])=>{
        for (const reader of [false,true]) {
          const offered:string[]=[];
          f.memory.reader=reader?{enabled:()=>true,async score(r){
            offered.push(...r.texts);
            return r.texts.map(t=>t===answer?30:12);
          }}:undefined;
          const p=await f.recall(query,at(12),{valid_at:undefined,unverified_speaker:false,
            companion_details:true,token_budget:220});
          expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected);
          expect(p.agent_context).not.toContain(other);
          expect(offered).not.toContain(other);
        }
      };
      await check(["item"]);
      f.remove("item");
      await check([]);
    } finally { f.store.close() }
  }
});

test("both the venue and the seller have to match in either order",()=>{
  for (const ask of [venueFirst,vendorFirst]) {
    for (const report of [
      "At the harvest market, the village potter sold me a teapot.",
      "I bought a teapot at the harvest market from the village potter.",
      "I paid the village potter for a teapot at the harvest market.",
    ]) expect(passageRelevant(ask,report),report).toBe(true);
    for (const report of [
      "I bought a teapot for the village potter at the harvest market.",
      "I paid the village potter for a teapot at the county fair. We discussed the harvest market.",
      "I went to the harvest market and the village potter sold me a teapot at the spring fair.",
    ]) expect(passageRelevant(ask,report),report).toBe(false);
  }
});

test("the seller must supply the purchased item",()=>{
  for (const report of [
    "I bought a bowl from the baker after talking with the village potter.",
    "I met the village potter. I bought a bowl from a local shop.",
    "I bought a bowl with the village potter.",
    "I got a call from the village potter.",
    "I paid the village potter for a bowl from a different shop.",
  ]) expect(passageRelevant(seller,report),report).toBe(false);
});

test("a different intended use cannot borrow the purpose from elsewhere in a report",()=>{
  expect(passageRelevant(purpose,"I bought a chair for her office at the harvest market. I left it in the cabin.")).toBe(false);
});

test("a choice at a stall and the subsequent payment must name the same item",()=>{
  const stall="What did we buy from the craft stall?";
  expect(passageRelevant(stall,"We chose a bowl at the craft stall. We paid for the bowl.")).toBe(true);
  expect(passageRelevant(stall,"We chose a bowl at the craft stall. We paid for a shovel.")).toBe(false);
});

test("a visit, free sample, request or recovered item alone cannot answer a purchase question",()=>{
  expect(passageRelevant(market,"I remember buying a purple shawl at the harvest market.")).toBe(true);
  for (const report of [
    "I paid two dollars for entry to the harvest market.",
    "I got lost for half an hour at the harvest market.",
    "I took home a free sample at the harvest market.",
    "I saved a receipt for what I bought at the harvest market.",
    "I ordered a child to stop running at the harvest market.",
    "I picked up a red glove I dropped at the harvest market.",
  ]) expect(passageRelevant(market,report),report).toBe(false);
});
