import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const examples=[
  ["How much oil did I pour into the skillet?",
    "I poured a quarter cup of oil into my skillet. I covered the pan with a lid.",
    "I poured oil into the skillet and cooked a quarter cup of peas.",
    "I poured a cup of oil into her skillet."],
  ["How many stickers did we print for the fundraiser?",
    "We printed two dozen stickers for the fundraiser and packed them in a box.",
    "We printed stickers for the fundraiser and packed them in a dozen boxes.",
    "I printed a dozen stickers for the fundraiser."],
  ["How far did I walk to the museum?",
    "I walked 2.5 miles to the museum, carrying a bag of fruit.",
    "I walked to the museum, carrying a six pound bag of fruit.",
    "I walked three miles from the museum, carrying my backpack."],
  ["How many minutes did we wait at the pier?",
    "We waited 25 minutes at the pier, then we went for tea.",
    "We waited at the pier, then we spent 25 minutes at the diner.",
    "We waited 25 seconds at the pier, then we went for tea."],
  ["How much did I pay for the lantern?",
    "I paid $12 for the lantern. I wrapped it in a cloth.",
    "I paid for the lantern. I paid $12 for a bag.",
    "I paid $10 for the lantern shade and wrapped it in a cloth."],
] as const;

for (const [i,[query,answer,partial,other]] of examples.entries()) {
  test("the complete quantity precedes a second action for "+query,async()=>{
    const calls:string[]=[];
    const rows=await runStory("independent-measure-"+i,async({add,ask,forget})=>{
      await add("other",5,other,{predicate:"personal_moment"});
      await add("partial",4,partial,{predicate:"personal_moment"});
      await ask("missing",query,"Unknown.");
      await add("answer",6,answer,{predicate:"personal_moment"});
      await ask("present",query,"Measured.");
      await forget("answer");
      await ask("withdrawn",query,"Unknown.");
    },false,undefined,{enabled:()=>true,async score({texts}){calls.push(...texts);return undefined}});
    const [first,aside]=answer.split(/(?<=[.!?])\s+/);
    for (const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.packed_sources).toEqual(row.label==="present"?["answer"]:[]);
      if (row.label==="present") expect(row.agent_context).toContain(first);
      else expect(row.agent_context).not.toContain(first);
      if (aside) expect(row.agent_context).not.toContain(aside);
    }
    expect(calls).toEqual([]);
  });
}

test("a personal destination still needs the same participant after a correction",async()=>{
  const f=companionFixture();
  const [query,answer]=examples[0];
  const selected=async()=>(await f.recall(query,at(9),{
    unverified_speaker:false,companion_details:true,valid_at:undefined,
  })).companion?.recollections?.map(row=>row.source.event_id)??[];
  try {
    f.seed("answer",at(1),answer,{predicate:"personal_moment"});
    f.seed("other",at(2),"I never poured oil into her skillet.",{predicate:"personal_moment"});
    f.seed("joint",at(3),"We never poured oil into our skillet.",{predicate:"personal_moment"});
    expect(await selected()).toEqual(["answer"]);
    f.seed("mine",at(4),"I never poured oil into my skillet.",{predicate:"personal_moment"});
    expect(await selected()).toEqual([]);
    f.remove("mine");
    expect(await selected()).toEqual(["answer"]);
    f.seed("ordinary",at(5),"I never poured oil into the skillet.",{predicate:"personal_moment"});
    expect(await selected()).toEqual([]);
  } finally {f.store.close()}
});

test("a second action cannot recast, qualify or attribute the answer",async()=>{
  const f=companionFixture();
  const positive="I mailed five letters";
  const ask=async()=>f.recall("How many letters did I mail?",at(26),{
    unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,
  });
  try {
    for (const [i,end] of [
      "and made the whole thing up.",
      "and exaggerated the count.",
      "and copied the statement from a textbook.",
      "and put the real numbers on paper.",
      "and took the other letters to my office.",
      "and packed an extra letter for tomorrow.",
      "and left half behind.",
      "and stored the receipts at my clinic.",
      "and gave the rest to my neighbor.",
      "and handed the next batch to my sister.",
      "and packed them for a rehearsal.",
      "and mailed ten letters from the office.",
      ". I overstated the total.",
      ". I quoted my neighbor.",
      ". I kept the real amount secret.",
      ". I packed my bag. That was a rough guess.",
    ].entries()) {
      const text=positive+(end.startsWith(".") ? "" : " ")+end,key="other"+i;
      const {decision,e}=f.seed(key,at(i+1),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
      expect((await ask()).companion?.recollections??[],text).toEqual([]);
      f.remove(key);
    }
    const measured=positive+". I closed the gate.";
    f.seed("real",at(19),measured,{predicate:"personal_moment"});
    expect((await ask()).companion?.recollections?.[0].via).toBe("excerpt");
    f.seed("different",at(20),"I mailed six letters and closed the gate.",{predicate:"personal_moment"});
    expect((await ask()).companion?.recollections??[]).toEqual([]);
    f.remove("different");
    f.seed("denied",at(21),"I never mailed those letters.",{predicate:"personal_moment"});
    expect((await ask()).companion?.recollections??[]).toEqual([]);
    f.remove("denied");
    expect((await ask()).agent_context).toContain(positive);
  } finally {f.store.close()}
});
