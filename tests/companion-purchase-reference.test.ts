import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const station="What did I purchase at the station just before boarding my train to York?";
const train="I had five minutes until boarding for York when I noticed a leather notebook in a station bookshop. I bought it and wrote in it on the train.";
const gift="What did I buy for Milo when his kettle cracked?";
const pot="When Milo’s kettle cracked, I started shopping for a replacement. I bought him a steel teapot.";

for (const [i,[query,direct,partial,other]] of [
  [station,train,
    "Before boarding my train to York I saw a poster at the station. I put my wallet away.",
    "I spotted a map at the station before boarding my train to York. I bought it at the museum the next day."],
  [gift,pot,
    "When Milo’s kettle cracked, I started shopping for a replacement. I bought him something.",
    "When Milo’s kettle cracked, I started shopping for a replacement. I bought Bea a glass jug."],
].entries()) {
  test("two adjacent reports need the same buyer and a clear reference — "+query,async()=>{
    for (const withReader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("shopping-reference-"+i,async({add,ask,forget})=>{
        await add("partial",4,partial,{predicate:"personal_moment"});
        await add("other",3,other,{predicate:"personal_moment"});
        await ask("controls",query,"No evidence.");
        await add("direct",5,direct,{predicate:"personal_moment"});
        await ask("both",query,"The named purchase only.");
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
        expect(row.packed_sources,row.label).toEqual(row.label==="both"?["direct"]:[]);
        expect(row.agent_context,row.label).not.toContain(other);
        expect(row.agent_context,row.label).not.toContain(partial);
        if (row.label==="withdrawn") expect(row.agent_context).not.toContain(direct);
      }
      expect(offered).not.toContain(other);
      expect(offered).not.toContain(partial);
    }
  });
}

test("a sighting can supply 'it' for a single purchase before the same departure",()=>{
  const start="Just before boarding my train for York I spotted a green scarf at the station.";
  for (const text of [
    train,
    start+" I paid for it.",
    "I bought a scarf in the station before boarding my train to York.",
    "I bought a scarf in the station just before boarding my train to York. It was a chilly trip.",
    "I had only a few minutes before boarding the train to York when I found a notebook at the station kiosk. I purchased it.",
  ]) expect(passageRelevant(station,text),text).toBe(true);
  for (const text of [
    train.replace("for York","for Leeds"),
    train.replace("on the train","on the ferry"),
    train.replace("wrote in it","my cousin wrote in it"),
    train.replace("in a station bookshop","in a museum bookshop"),
    train.replace("I noticed","we noticed"),
    train.replace("I had","we had"),
    train.replace("five minutes","two days"),
    train.replace("I bought","I nearly bought"),
    train.replace("a leather notebook","a notebook and a pencil"),
    start+" We bought it.",
    start+" I bought it after boarding.",
    start+" I bought it online.",
    start+" I bought it for someone the next day.",
    start+" I remembered I had bought it last week.",
    "I bought a scarf at the station after boarding my train to York.",
    "I bought a scarf at the station before boarding my train to Leeds. I got to York later.",
    "I bought a scarf at the station before boarding my train to York. I made that up.",
  ]) expect(passageRelevant(station,text),text).toBe(false);
});

test("a shopping trip can identify a beneficiary without introducing a second person",()=>{
  for (const text of [
    pot,
    "When Milo's kettle cracked I looked for something smaller. I bought a coffee pot for him.",
    "When Milo's kettle cracked I bought him a steel teapot.",
    "I bought Milo a steel teapot when his kettle cracked.",
    "I bought Milo a steel teapot when his kettle cracked. He loved it.",
  ]) expect(passageRelevant(gift,text),text).toBe(true);
  for (const text of [
    pot.replace("Milo","Rory"),
    pot.replace("kettle","cup"),
    pot.replace("cracked","arrived"),
    pot.replace("When","Before"),
    pot.replace("I started","we started"),
    pot.replace("I bought","we bought"),
    pot.replace("him","her"),
    pot.replace("him","Milo’s brother"),
    pot.replace("him","Rory"),
    pot.replace("replacement","replacement with Rory"),
    pot.replace("a replacement","Rory"),
    pot.replace("a replacement","a friend"),
    pot.replace("a steel teapot","a steel teapot the following week"),
    pot.replace("a steel teapot","a steel teapot last Tuesday"),
    pot.replace("a steel teapot","a new one"),
    pot.replace("started shopping for a replacement","wrote a letter to Rory"),
    "I bought Rory a steel teapot when his kettle cracked. Milo liked it.",
    "I bought Milo a steel teapot when Rory's kettle cracked.",
    "I bought Milo a steel teapot when his kettle cracked. I made that up.",
  ]) expect(passageRelevant(gift,text),text).toBe(false);
});
