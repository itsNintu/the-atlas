import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const reopening="What did I buy at the kiosk the morning the bridge reopened?";
const rehearsal="What did we buy at the bakery after our choir rehearsal?";

for (const [i,[query,direct,other]] of [
  [reopening,"My purchase at the kiosk the morning the bridge reopened was a paper lantern.",
    "I bought a postcard at the kiosk the morning the bridge closed."],
  [rehearsal,"After our choir rehearsal we went to the bakery and bought a plum tart.",
    "We bought a loaf at the bakery and ate it after our choir rehearsal."],
].entries()) {
  test("a purchase from a different visit stays out of protected recall — "+query,async()=>{
    for (const withReader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("purchase-time-"+i,async({add,ask,forget})=>{
        await add("direct",5,direct,{predicate:"personal_moment"});
        await ask("alone",query,"The reported purchase.");
        await add("other",3,other,{predicate:"personal_moment"});
        await ask("both",query,"Only the matching visit.");
        await forget("direct");
        await ask("withdrawn",query,"No evidence.");
      },false,undefined,withReader ? {
        enabled:()=>true,async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===other?100:20);
        },
      } : undefined);
      for (const row of rows) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="withdrawn"?[]:["direct"]);
        expect(row.agent_context,row.label).not.toContain(other);
        if (row.label==="withdrawn") expect(row.agent_context).not.toContain(direct);
      }
      expect(offered).not.toContain(other);
    }
  });
}

test("a period identified by an event constrains the same purchase as the venue",()=>{
  for (const ordinary of [true,false]) {
    for (const text of [
      "I bought a postcard at the kiosk on the morning the bridge reopened.",
      "The morning the bridge reopened I paid for a newspaper at the kiosk.",
      "I bought gum and mints at the kiosk the morning that the bridge reopened.",
    ]) expect(passageRelevant(reopening,text,ordinary),text).toBe(true);
    for (const text of [
      "I bought a postcard at the kiosk.",
      "I bought a postcard at the kiosk the morning before the bridge reopened.",
      "I bought a postcard at the kiosk the evening the bridge reopened.",
      "I bought a postcard at the kiosk the morning the tunnel reopened.",
      "I bought a postcard at the kiosk for the morning the bridge reopened.",
      "I bought a postcard at the kiosk after the morning the bridge reopened.",
      "I bought a postcard the morning the bridge reopened.",
      "I bought a postcard at the shop the morning the bridge reopened. I returned to the kiosk later.",
      "I bought a postcard at the kiosk. I sent it the morning the bridge reopened.",
      "I bought a postcard at the kiosk and mailed it the morning the bridge reopened.",
      "I mailed a letter the morning the bridge reopened, then I bought a postcard at the kiosk the next day.",
      "The morning the bridge reopened I browsed and bought a postcard at the kiosk the next day.",
      "I bought something at the kiosk the morning the bridge reopened.",
    ]) expect(passageRelevant(reopening,text,ordinary),text).toBe(false);
  }
});

test("a period can stand alone and can contain a particle or an intervening preposition",()=>{
  const snow="What did I buy the day it snowed?";
  expect(passageRelevant(snow,"I bought a scarf the day it snowed.")).toBe(true);
  expect(passageRelevant(snow,"I bought a scarf the day it rained.")).toBe(false);
  expect(passageRelevant(snow,"I bought it the day it snowed.")).toBe(false);
  expect(passageRelevant(snow,"I bought the thing the day it snowed.")).toBe(false);
  expect(passageRelevant("Which tool did I buy the day it snowed?","I bought a hammer the day it snowed.")).toBe(true);
  const move="What did we buy at the warehouse the year we moved out of town?";
  expect(passageRelevant(move,"The year we moved out of town we bought a desk at the warehouse.")).toBe(true);
  expect(passageRelevant(move,"We bought a desk at the warehouse the year we moved into town.")).toBe(false);
  expect(passageRelevant(move,"The year we moved out of town we visited the warehouse. We bought a desk at the warehouse a year later.")).toBe(false);
});

test("a relative occasion needs its direction on the purchase or its introduction",()=>{
  expect(passageRelevant("What did I buy after the show?","I bought a card and used it after show.")).toBe(false);
  for (const text of [
    "After our choir rehearsal we paid for a plum tart at the bakery.",
    "We bought a tart at the bakery after our choir rehearsal.",
  ]) expect(passageRelevant(rehearsal,text),text).toBe(true);
  for (const text of [
    "We bought a loaf at the bakery before our choir rehearsal.",
    "We bought a loaf at the bakery during our choir rehearsal.",
    "We bought a loaf at the bakery. After our choir rehearsal we ate it.",
    "We bought a loaf at the bakery and ate it after our choir rehearsal.",
    "We bought a loaf at the bakery after the game. We had our choir rehearsal later.",
    "We bought a loaf at the bakery on the way to our choir rehearsal.",
  ]) expect(passageRelevant(rehearsal,text),text).toBe(false);
});

test("a visit that nearly made us late precedes the event, unless the purchase has its own setting",()=>{
  const question="What did I buy at the arcade before my cello recital?";
  const delay="I almost missed my cello recital because I went to the arcade to look around.";
  for (const intro of [delay,"Before my cello recital I stopped at the arcade."]) {
    expect(passageRelevant(question,intro+" I paid for a puzzle and ran home.")).toBe(true);
    for (const text of [
      "I bought a puzzle later that week.",
      "I bought a puzzle after my cello recital.",
      "I bought a puzzle at the florist.",
      "My aunt bought a puzzle.",
    ]) expect(passageRelevant(question,intro+" "+text),text).toBe(false);
    expect(passageRelevant(question.replace("before","after"),intro+" I paid for a puzzle.")).toBe(false);
  }
  for (const intro of [
    "I nearly missed my cello recital because she went to the arcade.",
    "She nearly missed my cello recital because I stopped at the arcade.",
    "After my cello recital I stopped at the arcade.",
    "Before my cello recital I went to the arcade and left.",
  ]) expect(passageRelevant(question,intro+" I paid for a puzzle."),intro).toBe(false);
});
