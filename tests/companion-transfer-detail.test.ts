import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {directStatements} from "../src/companion-cues.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const ride="Which cyclist did I hand the spare wheel to at kilometer eight?";
const posted="Whose name was on the package of mittens we shipped in June?";
const cases=[
  [ride,"I saw my friend Sam cycling past the eight-kilometer marker and handed him the spare wheel.",
    "I handed a spare wheel to one of the cyclists at kilometer eight.",
    "At kilometer seven I handed the spare wheel to a cyclist named Jo."],
  [posted,"In June we addressed the package of mittens to Blair and shipped it from the local post office.",
    "In June we shipped the package of mittens from the post office.",
    "We addressed the package of mittens to Morgan and shipped it in May."],
  ["Who did we give the bicycle to when we left the village?",
    "We gave Lila our bicycle on the day we left the village.",
    "We gave the bicycle away when we left the village.",
    "We gave our bicycle to Devon when we arrived in the village."],
  ["Who did I give the last of my raspberry jelly to?",
    "The last jar of my raspberry jelly went to Kim. I gave it to her at the picnic.",
    "I gave away the last of my raspberry jelly at the picnic.",
    "I gave Drew the last of my raspberry juice for the picnic."],
] as const;

for(const [i,[query,answer,partial,other]] of cases.entries()) {
  test("a supported recipient needs the specific handoff — "+query,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const text of [other,partial]) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("handoff-"+i,async({add,ask,forget})=>{
        const put=(key:string,days:number,text:string)=>add(key,days,text,{predicate:"personal_moment"});
        await put("other",5,other);
        await ask("other",query,"No recipient established.");
        await put("partial",4,partial);
        await ask("partial",query,"No recipient established.");
        await put("answer",6,answer);
        await ask("all",query,"One named recipient.");
        await forget("answer");
        await ask("withdrawn",query,"No recipient established.");
      },false,undefined,!reader?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===answer ? 10 : 90);
        },
      });
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="all"?["answer"]:[]);
        expect(row.agent_context.includes(answer)).toBe(row.label==="all");
        expect(row.agent_context).not.toContain(other);
        expect(row.agent_context).not.toContain(partial);
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(other);
    }
  });
}

test("the time of a trip belongs to giving the item, not using it",()=>{
  const q="Who did I give the blue lamp to when I left the city?";
  for (const text of [
    "I gave the blue lamp to Jo after the day I left the city.",
    "I gave the blue lamp to Jo for Blair to use when I left the city.",
    "When I left the city I waited a week and gave the blue lamp to Quinn.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
  expect(passageRelevant(q,"When I left the city I gave the blue lamp to Quinn.")).toBe(true);
});

test("a post office is a place only inside an ordinary firsthand mailing",()=>{
  const text=cases[1][1];
  expect([...directStatements(text,true,true)]).toEqual([text.slice(0,-1).toLowerCase()]);
  for(const example of [
    "In a post I read, we shipped a package from the post office.",
    "In the script we shipped a package from the post office.",
    "Translate this. "+text, "I made up this story. "+text,"“"+text+"”",
  ]) expect([...directStatements(example,true,true)].some(s=>s.includes("shipped")),example).toBe(false);
});

test("a dated addressee cannot come from a second package, an address without dispatch or a destination",()=>{
  const text="We shipped the package of mittens addressed to Shea in June.";
  expect(passageRelevant(posted,text)).toBe(true);
  for (const wrong of [
    "We addressed the package of mittens to Dara in June.",
    "In June we shipped the package of mittens to the warehouse.",
    "In June we shipped the package of mittens addressed to my friend.",
    "We shipped the package of mittens in June. Ari posted some hats the same day.",
    "We sent the package of mittens to Shea in June.",
    "I shipped the package of mittens addressed to Rory in June.",
    "In June we addressed the package of mittens to Tess and shipped it in July.",
    "We shipped the package of mittens addressed to Dara and Kim in June.",
    text+" Actually it was Lee.",
    text+" We shipped the package of mittens addressed to Lin in June.",
  ]) expect(passageRelevant(posted,wrong),wrong).toBe(false);
});

test("the right participant, distance, units and action must be reported together",()=>{
  const event="I handed the spare wheel to a cyclist named Jo at kilometer eight.";
  for (const correct of [event,"At the eight-kilometre mark I handed cyclist Sam the spare wheel."])
    expect(passageRelevant(ride,correct),correct).toBe(true);
  for (const wrong of [
    "I saw Sam running past the eight-kilometer marker and handed him the spare wheel.",
    "I saw Sam cycling past the eight-mile marker and handed him the spare wheel.",
    "I saw Sam cycling past the eight-kilometer marker and later handed him the spare wheel.",
    "I saw Nora and Sam cycling past the eight-kilometer marker and handed him the spare wheel.",
    "I passed the spare wheel to a cyclist named Lou at kilometer eight.",
    "I handed the spare wheel to a cyclist at kilometer eight.",
    "I saw Sam cycling past the eight-kilometer marker and the coach handed him the spare wheel.",
    "I saw Sam cycling past the eight-kilometer marker and handed him the spare wheel cover.",
    "I saw Sam cycling past the eight-kilometer marker and handed him the spare wheel at kilometer nine.",
    "Ari handed the spare wheel to a cyclist named Jo at kilometer eight.",
    event+" I was mistaken.",
    event+" I handed the spare wheel to a cyclist named Lin at kilometer eight.",
  ]) expect(passageRelevant(ride,wrong),wrong).toBe(false);
});

const competing=[
  ["Can you recall who borrowed our amplifier for the street fair?",
    "We lent Darcy our amplifier for the street fair.",
    "Fran borrowed our amplifier for the street fair."],
  ["Who took the baton from me when I handed it over between races?",
    "I handed Fran the baton between races.",
    "Dylan took the baton from me when I handed it over between races."],
  ["Who did I give the blue bicycle to?",
    "I gave Morgan the blue bicycle.",
    "I gave the blue bicycle to Robin."],
  ["Who did I pass the silver trophy to?",
    "I passed the silver trophy to Devon.",
    "I passed Lynn the silver trophy."],
  ["Who did I lend my telescope to?",
    "I lent my telescope to Jules.",
    "I lent Blair my telescope."],
  [posted,"In June we addressed the package of mittens to Blair and shipped it.",
    "We shipped the package of mittens addressed to Shea in June."],
] as const;

for(const [i,[query,first,second]] of competing.entries()) {
  test("a singular question stays open while two handoffs qualify — "+query,async()=>{
    for(const text of [first,second]) expect(passageRelevant(query,text),text).toBe(true);
    for(const reader of [false,true]) {
      const rows=await runStory("competing-"+i,async({add,ask,forget})=>{
        await add("first",7,first,{predicate:"personal_moment"});
        await ask("only",query,"The first recipient.");
        await add("second",3,second,{predicate:"personal_moment"});
        await ask("both",query,"Unresolved.");
        await forget("first");
        await ask("one",query,"The second recipient.");
        await forget("second");
        await ask("neither",query,"Unresolved.");
      },false,undefined,!reader?undefined:{
        enabled:()=>true,
        async score({texts}) {return texts.map(text=>text===first ? 99 : 1);},
      });
      for(const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="only"?["first"]:row.label==="one"?["second"]:[]);
        expect(row.agent_context.includes(first),row.label).toBe(row.label==="only");
        expect(row.agent_context.includes(second),row.label).toBe(row.label==="one");
      }
    }
    expect(passageRelevant(query,first+" "+second)).toBe(false);
  });
}
