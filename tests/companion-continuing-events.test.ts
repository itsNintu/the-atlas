import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

const state="When the ferry was late, who did I give the newspapers to?";
const change="When the vase broke, who did I hand the broom to?";
const visit="What did I pay for at the depot when the road closed?";

const scenes=[
  [state,"The ferry was late again. I gave the newspapers to Amira while I waited on the pier.",
    "The ferry was late. I gave the newspapers to Fran after the ferry arrived."],
  [change,"I was in the studio when I broke the vase, so I handed the broom to Rue.",
    "I was in the studio before I broke the vase, so I handed the broom to Ali."],
  [visit,"When the road closed I went to the depot. I left with a map that cost me six dollars.",
    "When the road closed I went to the depot. I left with a pen that cost me five dollars the next morning."],
] as const;

for (const [i,[query,answer,other]] of scenes.entries()) {
  test("the current action shares the reported occasion — "+query,async()=>{
    for (const withReader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("occasion-"+i,async({add,ask,forget})=>{
        await add("other",3,other,{predicate:"personal_moment"});
        await ask("other",query,"No evidence.");
        await add("direct",5,answer,{predicate:"personal_moment"});
        await ask("both",query,"Only the first-hand account.");
        await forget("direct");
        await ask("withdrawn",query,"No evidence.");
      },false,undefined,withReader ? {
        enabled:()=>true,async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===other?100:20);
        },
      } : undefined);
      for (const [j,row] of rows.entries()) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(j===1?["direct"]:[]);
        expect(row.agent_context,row.label).not.toContain(other);
      }
      expect(offered).not.toContain(other);
    }
  });
}

test("only an immediately preceding unqualified state can set the scene",()=>{
  expect(passageRelevant(state,"The ferry was still late. I gave the newspapers to Marcus.")).toBe(true);
  for (const text of [
    "The ferry was early. I gave the newspapers to Marcus.",
    "The ferry was late yesterday. I gave the newspapers to Marcus.",
    "The ferry was late. I gave the newspapers to Marcus the next day.",
    "The ferry was late. I gave the newspapers to Marcus when the bus arrived.",
    "The ferry was late. I gave the newspapers to Marcus while the ferry was on time.",
    "The ferry was late. I gave the newspapers to Marcus while I was at school.",
    "The ferry was late. I gave the newspapers to Marcus in 2024.",
    "The ferry was late. I gave the newspapers to Marcus at home.",
    "The ferry was late. I went for a walk, then I gave the newspapers to Marcus.",
    "The ferry was late. I gave the newspapers to Marcus before the sailing.",
    "The ferry was late. I went home and gave the newspapers to Marcus.",
    "I heard that the ferry was late. I gave the newspapers to Marcus.",
  ]) expect(passageRelevant(state,text),text).toBe(false);
});

test("explicit changes preserve subject, object and timing",()=>{
  expect(passageRelevant(change,"When I broke the vase I handed the broom to Lou.")).toBe(true);
  const freeze="When the lake froze, who did I hand the rope to?";
  expect(passageRelevant(freeze,"When the lake froze I handed the rope to Dan.")).toBe(true);
  expect(passageRelevant(freeze,"When the lake thawed I handed the rope to Dan.")).toBe(false);
  for (const text of [
    "When I broke the vase stand I handed the broom to Lou.",
    "I handed the broom to Lou after I broke the vase.",
    "I handed the broom to Lou after the others arrived when I broke the vase.",
    "I handed the broom to Lou when I broke the vase I bought.",
    "I handed the broom to Lou and left when I broke the vase.",
    "When I dropped the vase I handed the broom to Lou.",
    "I nearly broke the vase. I handed the broom to Lou.",
    "When I broke the vase I went outside. I handed the broom to Lou.",
  ]) expect(passageRelevant(change,text),text).toBe(false);
  expect(passageRelevant("What did I buy when the band played?","I bought a coat when I played the band.")).toBe(false);
});

test("the end of a visit must share an actor and a single setting",()=>{
  expect(passageRelevant(visit,"When the road closed I entered the depot. I left with a map that cost me six dollars, so I could plan a route at home.")).toBe(true);
  for (const text of [
    "When the road closed she went to the depot. I left with a map that cost me six dollars.",
    "When the road opened I went to the depot. I left with a map that cost me six dollars.",
    "When the road closed I went to the mall. I left with a map that cost me six dollars.",
    "When the road closed I went to the depot and left. I left with a map that cost me six dollars.",
    "When the road closed I went to the depot. I left with a map that cost me six dollars in June.",
    "When the road closed I went to the depot. I left with a map that cost me six dollars at home.",
    "When the road closed I left the depot. I left with a map that cost me six dollars.",
    "When the road closed I went to the depot yesterday. I left with a map that cost me six dollars.",
    "When the road closed I went to the depot. I bought a map that cost me six dollars.",
    "When the road closed I went to the depot. I left the store with a map that cost me six dollars.",
  ]) expect(passageRelevant(visit,text),text).toBe(false);
});
