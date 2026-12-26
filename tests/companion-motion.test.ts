import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {eventAgreement,eventWords} from "../src/companion-bindings.ts";
import {directStatements} from "../src/companion-cues.ts";

const incidents=[
  ["What did I carry down from the loft for the market?",
    "I came down from the loft with an old lamp for the market.",
    "I carried the new boxes up to the loft for the market."],
  ["What did I hear on the drive out to visit my sister?",
    "I heard bells on the drive out to my sister’s house.",
    "I heard a radio play on the drive back from my sister’s place."],
  ["What did I drop when I came down the stairs at the dock?",
    "When I came down the stairs at the dock I dropped my keys.",
    "When I went up the stairs at the dock I dropped a coin."],
  ["Who helped me take the cabinet apart when I moved?",
    "Morgan helped me take the cabinet apart when I moved.",
    "Lee helped me put the cabinet back together when I moved."],
  ["How did I take the wooden chair apart last winter?",
    "I took the wooden chair apart with a tiny saw last winter.",
    "I assembled the wooden chair with a drill last winter."],
];

for (const scoring of [false,true]) test("reversed actions stay out after withdrawal "+(scoring?"with a contrary scorer":"without a reader"),async()=>{
  for (const [i,[question,target,other]] of incidents.entries()) {
    const sent:string[]=[];
    const rows=await runStory("motion"+i,async({add,ask,forget})=>{
      await add("target",5,target,{predicate:"personal_moment"});
      await add("other",1,other,{predicate:"personal_moment"});
      await ask("competing",question,"Only the requested direction.");
      await forget("target");
      await ask("deleted",question,"No matching account.");
    },false,undefined,scoring ? {
      enabled:()=>true,
      // The stand-in favors the opposite action if it gets that option.
      async score({texts}) {
        sent.push(...texts);
        return texts.map(t=>t===other ? 80 : 20);
      },
    } : undefined);
    expect(sent,question).toEqual(scoring?[target]:[]);
    expect(rows.at(-1)?.skipped_sources??[]).toEqual([]);
    expect(rows.map(r=>r.packed_sources),question).toEqual([["target"],[]]);
    expect(rows[0].agent_context).toContain(target);
    for (const row of rows) expect(row.agent_context).not.toContain(other);
  }
});

test("only an explicit contradiction about the same place or object can veto an account",()=>{
  const fits=(ask:string,story:string)=>{
    const line=[...directStatements(story,true,true)].join(" ");
    return eventAgreement(ask,new Set())(line,eventWords(line),story);
  };
  const q="what did i hear on the way to the north gate";
  expect(fits(q,"I went from the north tower to the north gate and heard bells.")).toBe(true);
  expect(fits(q,"I went to the north tower from the north gate and heard bells.")).toBe(false);
  expect(fits(q,"I heard a knock and found a letter from the north gate.")).toBe(true);
  expect(fits(q,"A sign said “On the way from the north gate”. I heard bells.")).toBe(true);
  expect(fits(q,"I walked from the north gate. A sign said “On the way to the north gate”.")).toBe(false);
  expect(fits("what did i hear between the north gate and the north tower",
    "I walked from the north gate to the north tower.")).toBe(true);
  const puzzle="who helped me put my puzzle together";
  expect(fits(puzzle,"I took my puzzle apart with Vik.")).toBe(false);
  expect(fits(puzzle,"I took apart my puzzle with Vik.")).toBe(false);
  expect(fits(puzzle,"I put together my puzzle with Vik.")).toBe(true);
  expect(fits(puzzle,"I took the shelf apart with Vik and we worked on the puzzle.")).toBe(true);
});

test("being locked out does not describe a journey out of the building",()=>{
  const ask="who helped me get back into the workshop after class";
  const fits=(line:string)=>eventAgreement(ask,new Set())(line,eventWords(line),line);
  for (const lockout of ["i locked myself","i was locked","i got locked"]) {
    expect(fits(lockout+" out of the workshop after class joe answered my call")).toBeTrue();
    expect(fits(lockout+" out of the workshop before class joe answered my call")).toBeFalse();
    expect(fits(lockout+" out of the workshop after class joe led me out of the workshop")).toBeFalse();
  }
  expect(fits("joe helped me walk out of the workshop after class")).toBeFalse();
  expect(fits("i carried a locked case out of the workshop after class")).toBeFalse();
});
