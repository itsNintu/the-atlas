import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const categories=[
  ["tool","a claw hammer","a scarf"],
  ["tool","a box of chisels","a box of tools"],
  ["tool","a steel wrench","a hammer handle"],
  ["food","a cheese sandwich","a cookbook"],
  ["snack","a packet of almonds","a napkin"],
  ["drink","a bottle of lemonade","an empty glass"],
  ["fruit","a basket of oranges","a painting of oranges"],
  ["flowers","a bunch of lilies","a book about lilies"],
  ["fabric","three meters of linen","a pair of scissors"],
  ["plant","a small cactus","a ceramic planter"],
  ["appliance","a toaster","a toaster cover"],
  ["shoes","a pair of hiking boots","a pair of socks"],
  ["watch","a silver watch","a pocket watch chain"],
  ["dessert","a chocolate brownie","a cake plate"],
];
test("bind a concrete category to the purchased product at any venue length",()=>{
  for (const [category,product,other] of categories) for (const place of [
    "market","swap meet","outlet near the station",
  ]) {
    const question="What "+category+" did I buy at the "+place+"?";
    for (const ordinary of [false,true]) {
      const direct="I bought "+product+" at the "+place+".";
      const control="I bought "+other+" at the "+place+".";
      expect(passageRelevant(question,direct,ordinary),question+" "+direct).toBe(true);
      expect(passageRelevant(question,control,ordinary),question+" "+control).toBe(false);
      expect(passageRelevant(question,control+" I already owned "+product+".",ordinary),question+" "+control).toBe(false);
    }
  }
});

test("a separate activity cannot supply the kind of product sold",()=>{
  const game="Which game did we pay for at the club?";
  expect(passageRelevant(game,"At the club we loved Marble Road enough to buy it and played it all night.")).toBe(true);
  expect(passageRelevant(game,"At the club we loved Marble Road enough to buy it and played tennis.")).toBe(false);
  expect(passageRelevant(game,"We bought a paperweight at the club. We played cards.")).toBe(false);
  const blend="I remember the coffee at the cafe. Which blend did I buy?";
  expect(passageRelevant(blend,"I bought a bag of mountain roast at the cafe. I brewed it the next day.")).toBe(true);
  expect(passageRelevant(blend,"I bought a bag of coffee at the cafe. I brewed it the next day.")).toBe(false);
  expect(passageRelevant(blend,"I bought a tray of mugs at the cafe. I brewed coffee the next day.")).toBe(false);
  expect(passageRelevant("What fish did I buy at the dock?",
    "A vendor sold me fresh trout at the dock and told me to keep it cold.")).toBe(true);
});

for (const [category,product,other] of [categories[0],categories[3]]) {
  test("exclude an unrelated purchase from protected comparison and after withdrawal for "+category,async()=>{
    const offered:string[]=[];
    const question="What "+category+" did I buy at the swap meet?";
    const target="I bought "+product+" at the swap meet.";
    const control="I bought "+other+" at the swap meet.";
    const rows=await runStory("category-"+category,async({add,ask,forget})=>{
      await add("control",3,control,{predicate:"personal_moment"});
      await ask("alone",question,"No evidence.");
      await add("target",8,target,{predicate:"personal_moment"});
      await ask("together",question,"Only the named product.");
      await forget("target");
      await ask("withdrawn",question,"No evidence.");
    },false,undefined,{enabled:()=>true,async score(r){
      offered.push(...r.texts);
      return undefined;
    }});
    for (const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.packed_sources,row.label).toEqual(row.label==="together"?["target"]:[]);
      expect(row.agent_context.includes(target),row.label).toBe(row.label==="together");
      expect(row.agent_context).not.toContain(control);
    }
    expect(offered).not.toContain(control);
  });
}
