import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

const examples=[
  ["Which instrument did I buy for the audition at the academy?",
   "I bought a cello for my audition at the academy. I played it every day.",
   "I bought an instrument for the audition at the academy.",
   "I bought a clarinet for my audition at the academy concert hall."],
  ["What was my big purchase at the camping expo last May?",
   "I bought a canvas tent at the camping expo last May. It was my biggest purchase in years.",
   "I talked about my big purchase at the camping expo last May.",
   "I bought a big saucepan at the camping expo last May."],
  ["What was our only purchase at the flea market?",
   "Our only purchase at the flea market was a toy car.",
   "We finally made our only purchase at the flea market.",
   "We bought a coffee grinder at the flea market and a broom too."],
] as const;

for (const [i,[query,source,partial,other]] of examples.entries()) {
  test("a description identifies the product through withdrawal — "+query,async()=>{
    expect(passageRelevant(query,source)).toBe(true);
    for(const text of [other,partial,source+" I got that wrong."]) expect(passageRelevant(query,text),text).toBe(false);
    for(const inverted of [false,true]){
      const offered:string[]=[];
      const rows=await runStory("described-sale-"+i,async({add,ask,forget})=>{
        const write=(name:string,d:number,text:string)=>add(name,d,text,{predicate:"personal_moment"});
        await write("other",1,other);
        await ask("other",query,"Unknown.");
        await write("source",2,source);
        await write("partial",3,partial);
        await ask("mixed",query,"The specific product.");
        await forget("source");
        await ask("removed",query,"Unknown.");
      },false,undefined,inverted?{enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(text=>text===source?26:96);
      }}:undefined);
      expect(rows.map(r=>r.packed_sources)).toEqual([[],["source"],[]]);
      expect(offered.filter(t=>t!==source)).toEqual([]);
      for(const row of rows){
        expect(row.skipped_sources).toEqual([]);
        expect(row.agent_context.includes(source)).toBe(row.label==="mixed");
        for(const text of [other,partial]) expect(row.agent_context).not.toContain(text);
      }
    }
  });
}

test("the buyer, purpose, location and subtype must describe the same item",()=>{
  const question="Which tools did we buy for the repair at the boathouse?";
  for(const text of [
    "We bought chisels for our repair at the boathouse.",
    "We bought a set of chisels for the repair at the boathouse.",
    "We purchased two screwdrivers for the repair at the boathouse.",
    "At the boathouse we bought two screwdrivers for the repair.",
  ]) expect(passageRelevant(question,text),text).toBe(true);
  for(const text of [
    "I bought a drill for my repair at the boathouse.",
    "We bought a new toolbox at the boathouse.",
    "We bought tools for the repair at the boathouse.",
    "We bought saws at the boathouse. The repair was a success.",
    "We bought chisels for his repair at the boathouse.",
    "We bought a drill for the fair at the boathouse.",
    "We bought a hammer for the repair at the boathouse restaurant.",
    "We bought an apron for the repair at the boathouse and later found a hammer.",
    "We bought a poster of hammers for the repair at the boathouse.",
    "We bought Nora a drill for the repair at the boathouse.",
    "We bought a drill for the repair at the boathouse. We purchased another one later.",
  ]) expect(passageRelevant(question,text),text).toBe(false);
});

test("a beneficiary and an object being repaired are distinct from an occasion",()=>{
  expect(passageRelevant("What gift did we buy for the kids at the planetarium?",
    "We pooled our pocket money and bought the kids a star chart at the planetarium.")).toBe(true);
  expect(passageRelevant("What fabric did I buy for the bench at the market?",
    "I brought a cushion from the bench to the market. Four yards of striped cotton cost me less than a new cushion would have.")).toBe(true);
});

test("size and exclusivity describe the transaction, not the product or a later trip",()=>{
  const query="What was our big purchase at the park sale?";
  for(const text of [
    "Our big purchase at the park sale was a kayak.",
    "At the park sale we bought a kayak. It was our biggest purchase that summer.",
    "We spent most of our savings on an oak desk at the park sale.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for(const text of [
    "Our only purchase at the park sale was a kayak.",
    "Our big purchase at the park sale was a bargain.",
    "Our big purchase at the park sale was a waste of money.",
    "We bought a big mirror at the park sale.",
    "We bought a canoe at the park sale. It was his biggest purchase.",
    "We bought a spoon at the park sale. The canoe was our big purchase.",
    "We bought a boat and a spoon at the park sale. It was our big purchase.",
    "We bought a tent at the park sale. It was our smallest purchase.",
    "We used her savings to buy a camera at the park sale.",
    "We spent most of our day on a kayak at the park sale.",
    "We bought a tent at the park sale. It was our biggest purchase until we bought an office.",
    "I bought a tent at the park sale. It was our big purchase.",
    "We bought a kayak at the park sale. It was our big purchase in a dream.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
  const largest=query.replace("big","biggest");
  expect(passageRelevant(largest,"Our big purchase at the park sale was a canoe.")).toBe(false);
  expect(passageRelevant(largest,"Our biggest purchase at the park sale was a new canoe.")).toBe(true);
  expect(passageRelevant(query.replace("big","only"),
    "Our only purchase at the park sale was a new canoe. It was one of several.")).toBe(false);
});
