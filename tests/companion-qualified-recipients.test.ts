import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const examples=[
  ["Who did we pass the news about the rescue on to first?",
    "Imani was the first person we told about the rescue. We called right away.",
    "We passed on the news about the rescue for the first time that evening.",
    "We told Alan about the rescue second. The first call was over by then."],
  ["Who did I lend twenty dollars to for a new helmet?",
    "I spotted Kelsey twenty bucks for a replacement helmet and she paid me back later.",
    "I lent out twenty dollars for a new helmet after practice.",
    "I lent Arun twenty dollars for a new racket. I also bought a new helmet."],
  ["At the beginning of the regatta, who did we hand the stopwatch to?",
    "We checked the stopwatch and handed it to Petra just as the regatta began.",
    "We handed over the stopwatch at the beginning of the regatta.",
    "When the regatta ended at the pier, we handed the stopwatch to Drew."],
  ["Who did I hand the official science badge to at the school?",
    "I handed Vera the official science badge at the school and she pinned it on.",
    "I handed over the official science badge at the school.",
    "At the school I handed Zack the official badge from the chess club."],
];
for (const [i,[query,direct,partial,other]] of examples.entries()) {
  test("a qualified recipient survives competing wording and disappears after erasure — "+query,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      for (const text of [partial,other]) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
    for (const wrong of [partial,other]) {
      const offered:string[]=[];
      const rows=await runStory("qualifier-"+i,async({add,ask,forget})=>{
        await add("other",4,wrong,{predicate:"personal_moment"});
        await ask("unsupported",query,"No recipient.");
        await add("direct",7,direct,{predicate:"personal_moment"});
        await ask("mixed",query,"Only the requested recipient.");
        await forget("direct");
        await ask("withdrawn",query,"No recipient.");
      },false,undefined,{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===direct?25:80);
        },
      });
      for (const row of rows) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
        expect(row.agent_context.includes(direct),row.label).toBe(row.label==="mixed");
        expect(row.agent_context,row.label).not.toContain(wrong);
        if (row.label==="withdrawn") expect(row.source_messages).not.toContain("direct");
      }
      expect(offered).not.toContain(wrong);
    }
  });
}

test("the first listener must be first for this news and this speaker",()=>{
  const [query]=examples[0];
  for (const text of [
    "We told Alma about the rescue first.",
    "The first person we told about the rescue was Alma.",
    "We passed the news about the rescue on to Alma first.",
    "We passed on the news about the rescue to our cousin first.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "Alma told us about the rescue first.",
    "Alma was the first person I told about the rescue.",
    "Alma was the first person we told about the rescue boat.",
    "We passed the news about the rescue on to Alma.",
    "We told Alma about the rescue first thing in the morning.",
    "We almost told Alma about the rescue first.",
    "We told someone about the rescue first.",
    "We told Alma about the rescue first. I made that up.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("the requested loan amount and purpose qualify the same person",()=>{
  const [query]=examples[1];
  for (const text of [
    "I lent twenty dollars to Lorna for a new helmet.",
    "I lent Lorna twenty bucks for a new helmet.",
    "I loaned my cousin twenty dollars for a replacement helmet.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "Lorna lent me twenty dollars for a new helmet.",
    "We lent Lorna twenty dollars for a new helmet.",
    "I lent Lorna one hundred twenty dollars for a new helmet.",
    "I lent Lorna twenty euros for a new helmet.",
    "I lent Lorna twenty dollars for a new helmet cover.",
    "I lent Lorna twenty dollars and paid for a new helmet.",
    "I lent Lorna twenty dollars.",
    "I nearly lent Lorna twenty dollars for a new helmet.",
    "I lent her twenty dollars for a new helmet.",
    "I spotted someone twenty dollars for a new helmet.",
    "I lent Lorna twenty dollars for a new helmet. I was wrong.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("event phases are attached to the handoff and can run either way",()=>{
  const [opening]=examples[2],closing=opening.replace("beginning","end");
  for (const [first,last] of [
    ["At the start of the regatta we handed the stopwatch to Jan.","At the end of the regatta we handed Jan the stopwatch."],
    ["We handed Jan the stopwatch when the regatta started.","We handed Jan the stopwatch when the regatta finished."],
    ["We handed Jan the stopwatch just as the regatta set off.","We handed Jan the stopwatch as the regatta ended."],
  ]) {
    expect(passageRelevant(opening,first),first).toBe(true);
    expect(passageRelevant(closing,first),first).toBe(false);
    expect(passageRelevant(closing,last),last).toBe(true);
    expect(passageRelevant(opening,last),last).toBe(false);
  }
  for (const text of [
    "We handed the stopwatch to Jan before the regatta started.",
    "We handed Jan the stopwatch after the regatta ended.",
    "We handed Jan the stopwatch when the practice began.",
    "We handed Jan the stopwatch and took a photo at the start of the regatta.",
    "We handed Jan the stopwatch. The regatta began.",
    "At the beginning of the regatta we handed Jan the stopwatch when the regatta ended.",
  ]) expect(passageRelevant(opening,text),text).toBe(false);
});

test("an explicitly different source cannot stand in for the item's missing modifier",()=>{
  const [query]=examples[3];
  for (const text of [
    "I handed my brother the official science badge at the school.",
    "At the school I handed the official badge from the science club to Don.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "At the school I handed the official badge from the debate club to Don.",
    "At the school I handed the official badge from the chess club by the science exhibit to Don.",
    "I handed Don the official badge from the chess club at the school science exhibit.",
    "At the school I handed Don the official badge from chess club.",
    "I handed the official badge from the music society to Dona at the school. I taught science.",
    "I handed Don the official badge from the book club at the school.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});
