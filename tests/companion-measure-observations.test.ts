import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {standaloneMeasure} from "../src/companion-event-measure.ts";

const measures=[
  ["How far did we cycle after the wind stopped?",
    "We cycled four miles after the wind stopped.","Our jackets were muddy.",
    "We cycled eight miles before the wind stopped."],
  ["How much did I pay for the climbing rope?",
    "I paid twenty dollars for the climbing rope.","My sister still has the invoice.",
    "My sister paid seven dollars for the climbing rope."],
  ["How much did I pay for the concert poster?",
    "I paid nine dollars for the concert poster.","My father saved the receipt.",
    "I paid nine dollars for the concert ticket. My father saved the poster."],
];

for (const [i,[q,first,aside,other]] of measures.entries()) {
  test("a later observation stays outside the cited measure — "+q,async()=>{
    const rows=await runStory("short-observation-"+i,async({add,ask,forget})=>{
      const put=(key:string,day:number,s:string)=>add(key,day,s,{predicate:"personal_moment"});
      await put("other",1,other);
      await ask("absent",q,"Unknown.");
      await put("answer",3,first+" "+aside);
      await ask("present",q,"Report the measure alone.");
      await forget("answer");
      await ask("removed",q,"Unknown.");
    },false);
    for (const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.packed_sources).toEqual(row.label==="present"?["answer"]:[]);
      expect(row.agent_context.includes(first)).toBe(row.label==="present");
      expect(row.agent_context).not.toContain(aside);
      expect(row.agent_context).not.toContain(other);
    }
  });
}

test("custody and physical state may not conceal a correction or a new quantity",()=>{
  const first="I paid fifteen dollars for the lamp.";
  for (const later of [
    "My brother kept the rest.", "My sister had the actual amount.", "My uncle kept the receipt for six dollars.",
    "My mother still has the wrong receipt.", "My brother paid the invoice.", "Our shoes were wet in my dream.",
    "My hands were cold and I misread the price.", "My estimate was incorrect.", "My sister kept the receipt?",
  ]) expect(standaloneMeasure(first+" "+later,first,later),later).toBe(false);
});
