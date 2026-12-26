import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const request="Who did I give my spare set of garage keys to before the holiday?";
const partial="I gave out my spare set of garage keys before the holiday.";
const transfer="Before the holiday I gave Lee ";
const positive=[
  transfer+"my spare garage keys.",
  transfer+"the spare keys to my garage.",
  "I gave the spare keys to my garage to Lee before the holiday.",
  "Before I left for the holiday I gave our caretaker the spare keys for the garage.",
];
const negative=[
  "my only garage key", "the spare garage key", "my regular garage keys",
  "my set of garage keys", "the spare keys to their garage", "her spare garage keys",
  "the spare garage keys to my house", "my spare van keys", "the spare keys to my garage door", "my spare garage keychain",
];

test("a spare set requires the plural keys, matching owner, destination and spare status",()=>{
  for(const text of positive) expect(passageRelevant(request,text),text).toBe(true);
  for(const item of negative) expect(passageRelevant(request,transfer+item+"."),item).toBe(false);
  expect(passageRelevant(request,"Lee was the one I gave my spare garage keys to before the holiday.")).toBe(true);
  const other="Who did we lend our set of spare garden shed keys to?";
  expect(passageRelevant(other,"We lent Ira our spare garden shed keys.")).toBe(true);
  expect(passageRelevant(other,"We lent Ira our extra keys to the garden shed.")).toBe(true);
  expect(passageRelevant(other,"We lent Ira our spare shed keys.")).toBe(false);
  expect(passageRelevant(other,"We lent Ira our spare keys to my garden shed.")).toBe(false);
});

test("a reference can point back to one whole set or to the plural keys",()=>{
  const ask="Who did I give my spare set of garage keys to?";
  for(const text of [
    "I packed my spare garage keys. I gave them to Lee.",
    "I picked up my spare garage keys and gave them to Lee.",
    "I packed a spare set of garage keys. I gave it to Lee.",
  ]) expect(passageRelevant(ask,text),text).toBe(true);
  for(const text of [
    "I packed a set of garage keys. I gave them to Lee.",
    "I packed my spare garage keys and my van keys. I gave them to Lee.",
    "I packed spare garage keys. I gave it to Lee.",
  ]) expect(passageRelevant(ask,text),text).toBe(false);
});

for (const [i,direct] of positive.entries()) {
  test("an account with 'set' cannot displace the actual handoff — "+direct,async()=>{
    for(const reader of [false,true]) {
      const other=transfer+negative[i]+".";
      const offered:string[]=[];
      const rows=await runStory("spare-"+i,async({add,ask,forget})=>{
        const put=(key:string,day:number,text:string)=>add(key,day,text,{predicate:"personal_moment"});
        await put("partial",2,partial);
        await put("other",5,other);
        await ask("absent",request,"No answer.");
        await put("direct",7,direct);
        await ask("mixed",request,"The reported recipient.");
        await forget("direct");
        await ask("withdrawn",request,"No answer.");
      },false,undefined,reader?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===direct?15:90);
        },
      }:undefined);
      for (const row of rows) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
        expect(row.agent_context).not.toContain(partial);
        expect(row.agent_context).not.toContain(other);
        if(row.label==="withdrawn") expect(row.source_messages).not.toContain("direct");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}
