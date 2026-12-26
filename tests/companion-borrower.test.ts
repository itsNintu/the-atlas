import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {plainObject} from "../src/companion-event-actions.ts";

const loans=[
  ["I need my tent back. Who borrowed it from me?", "I lent my tent to Asha for a camping trip.",
    "I borrowed a tent from Jan.", "I lent out my tent for the holiday weekend.", "I lent the tent poles to Mark."],
  ["We want our spare helmets back. Do you remember who borrowed them from us?",
    "We lent our spare helmets to Ariel.", "We borrowed spare helmets from Drew.",
    "We lent out our spare helmets.", "I lent my spare helmets to Theo."],
  ["My blue cloak came back wet after the school play. Who’d borrowed it from me?",
    "I lent Rae my blue cloak at the school play and it came back wet.",
    "I borrowed my blue cloak from Hugo for the school play.", "I lent out my blue cloak for the school play.",
    "I lent Kyle my blue cloak at the spring fair."],
  ["Who borrowed my tea tray from me?", "I lent Jovita my tea tray for the afternoon.",
    "I borrowed the tea tray from Jo.", "I lent out my tea tray.", "I lent Jo my tea towel."],
  ["I lent someone my old sewing machine for a month. Who was it again?",
    "My cousin Jean borrowed my old sewing machine from me for a month while she was deciding whether to buy one.",
    "I lent out my old sewing machine for a month.", "I borrowed a sewing machine for a month from Lou.",
    "I lent my old sewing machine to Vic for a week and replaced it a month later."],
  ["Our spare canoe was out on loan all summer. Who borrowed it from us?",
    "We lent our spare canoe to the woman who teaches our children for the whole summer.",
    "We lent somebody our spare canoe for the summer.", "We borrowed a spare canoe from a friend for the entire summer.",
    "We lent our spare canoe to Mel for a summer festival."],
  ["Who was it that I let borrow my pop-up canopy for the market?",
    "For the market I lent my sister my pop-up canopy.",
    "I let somebody borrow my pop-up canopy for the market.", "I borrowed a pop-up canopy from Zoe for the market.",
    "I lent my pop-up canopy to Jake for a picnic two days after the market."],
  ["That umbrella of mine, who did I lend it to?",
    "It started raining so I let Haru borrow my umbrella.",
    "I lent out my umbrella and got wet on the way home.",
    "I loaned my rain jacket to Pete before the downpour."],
  ["That blanket of ours, who did we loan it to?",
    "We lent Tam our blanket.",
    "We lent out our blanket last night.",
    "I let Tam borrow my blanket."],
  ["Who did I let use my spare tent at camp?",
    "Robin's tent got soaked at camp. I lent her my spare tent and slept under the trees.",
    "I loaned my spare tent out at camp in the rain.",
    "I let Ben use my spare tent when he stayed with his cousins."],
];
for(const [i,[query,direct,...others]] of loans.entries()) {
  test("a borrower needs the speaker as lender and the complete object — "+query,async()=>{
    expect(passageRelevant(query,direct)).toBe(true);
    for(const text of others) expect(passageRelevant(query,text),text).toBe(false);
    const offered:string[]=[];
    const rows=await runStory("loan-"+i,async({add,ask,forget})=>{
      for(const [j,text] of others.entries()) await add("other"+j,j+1,text,{predicate:"personal_moment"});
      await ask("missing",query,"No attributed borrower.");
      await add("loan",7,direct,{predicate:"personal_moment"});
      await ask("with",query,"Identify the borrower.");
      await forget("loan");
      await ask("removed",query,"No attributed borrower.");
    },false,undefined,{enabled:()=>true,async score({texts}) {
      offered.push(...texts);
      return texts.map(t=>t===direct ? 1 : 90);
    }});
    for(const row of rows) {
      expect(row.skipped_sources).toEqual([]);
      expect(row.packed_sources,row.label).toEqual(row.label==="with"?["loan"]:[]);
      if(row.label==="removed") expect(row.source_messages).not.toContain("loan");
    }
    for(const text of others) expect(offered).not.toContain(text);
  });
}

test("an adjacent owner can identify a borrower only for the same uninterrupted event",()=>{
  const q="Who did we let use our spare tent at camp?";
  expect(passageRelevant(q,"We let Gia borrow our spare tent at camp.")).toBe(true);
  for (const text of [
    "Maya's tent got soaked at camp. We lent her our spare tent at the beach.",
    "Maya's tent got soaked at camp. Later we lent her our spare tent.",
    "Maya's tent got soaked at camp. We lent her our spare tent a month later.",
    "Maya's tent got soaked at camp. We lent her our spare tent for the summer trip.",
    "Maya and Sara's tent got soaked at camp. We lent her our spare tent.",
    "Maya's tent got soaked at camp. We lent her our spare tent and lent it to Bea.",
    "Maya's tent got soaked at camp. I lent her our spare tent.",
    "Maya's tent got soaked at camp. She lent us her spare tent.",
    "Maya's tent got soaked at camp. We lent her our spare tent at camp last year.",
    "I heard that we let Gia borrow our spare tent at camp.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("the loan of a named possession must preserve the explicit owner",()=>{
  const shared="That umbrella of ours, who did I lend it to?";
  expect(passageRelevant(shared,"I lent our umbrella to Claire.")).toBe(true);
  expect(passageRelevant(shared,"We lent our umbrella to Claire.")).toBe(false);
  expect(passageRelevant(shared,"I lent my umbrella to Claire.")).toBe(false);
  expect(passageRelevant("That umbrella and bag of ours, who did I lend them to?","I lent our umbrella to Lee.")).toBe(false);
  const q="That umbrella of mine, who did I lend it to?";
  for (const text of [
    "I lent out my umbrella. Rina lent hers to Ivy.",
    "I let Faye borrow our umbrella.",
    "I let Faye borrow her umbrella.",
    "I almost let Faye borrow my umbrella.",
    "I wished it would rain so I let Faye borrow my umbrella.",
    "I lent my umbrella stand to Steven.",
    "I let Bert borrow my umbrella and let Jill borrow it later.",
    "I let Len borrow an umbrella. It was Carol's.",
    "I let Sal borrow my umbrella. Actually I meant my coat.",
    "I let Pat borrow my umbrella. No, I lent it to Faye.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});
test("particles in compound objects stay bound to their words",()=>{
  for(const phrase of ["pop-up canopy","stand-in microphone","clip-on lamp","carry-on bag"]) expect(plainObject(phrase)).toBe(true);
  for(const phrase of ["up the road","stand in front","tent and stakes","his tent with mine","-up","pop--up","tent-"])
    expect(plainObject(phrase)).toBe(false);
});
test("uncertainty about a loan itself still blocks the passage",()=>{
  const q="I lent someone my tent for a month. Who was it again?";
  for (const text of [
    "I wonder whether Lou borrowed my tent from me for a month.",
    "Maybe Lou borrowed my tent from me for a month while she was deciding whether to buy one.",
    "My friend borrowed the tent from me for a month. I was mistaken.",
    "I was deciding whether to lend Jo my tent for a month.",
    "Lou borrowed my tent from me for a month without my permission.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});
test("a new loan question cannot inherit a missing, ambiguous or mismatched object",async()=>{
  const rows=await runStory("loan-unspecified",async({add,ask})=>{
    await add("loan",3,"I lent my radio to Hazel.",{predicate:"personal_moment"});
    for(const q of [
      "Who borrowed it from me?", "Do you remember who borrowed it from me?",
      "I need my radio and my tent back. Who borrowed it from me?",
      "My neighbor needs his radio back. Who borrowed it from me?",
      "I need my radio back. Who borrowed it from us?",
      "I need my radio back. Please don't use my history. Who borrowed it from me?",
    ]) await ask(q,q,"No identified loan.");
  },false);
  for(const row of rows) expect(row.packed_sources,row.label).toEqual([]);
});
