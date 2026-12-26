import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const send="Who did I send the rosewood clock to?";
const family="Which uncle did I pass the green dish to?";
const lend="Who did I lend my maple guitar to?";
const gift="Who did I give the tin compass to?";
const market="Who did I give my white scarf to at the craft market?";
const month="Who did I lend the copper kettle to in March?";
const scenes=[
  [market,"I gave my white scarf to Penny at the craft market.",
    "I gave my white scarf to Jordan and saw Liz at the craft market.",
    "I gave my white scarf to Jordan to wear at the craft market."],
  [month,"I lent the copper kettle to Helen in March.",
    "I lent the copper kettle to Nora for use in March.",
    "I lent Nora the copper kettle to use in March."],
  ["Who did we hand the silver tray to after the rehearsal?",
    "We handed the silver tray to Rosa after the rehearsal.",
    "We handed the silver tray to Nora and retrieved it after the rehearsal.",
    "We handed the silver tray to Nora. We left after the rehearsal."],
  ["Who did we hand the silver tray to after rehearsal?",
    "After rehearsal, we handed the silver tray to Rosa.",
    "We handed the silver tray to Nora during rehearsal.",
    "We handed the silver tray to Nora for use after rehearsal."],
  [gift,"I gave the tin compass to Ariel at the film festival.",
    "I gave the tin compass to Hans in the film.",
    "I gave Liam the tin compass as part of the play."],
  [gift,"I gave Ruth the tin compass.",
    "I gave the tin compass to Elio. Correction, that was Kai.",
    "I gave the tin compass to Elio. I got his name wrong."],
  [gift,"I gave the tin compass to Clare and she gave it to Elio.",
    "I gave the tin compass to Yan and I gave the tin compass to Nico.",
    "I gave the tin compass to Yan. Then I gave it to Nico."],
  [send,"I sent the rosewood clock to the repair shop manager.",
    "I sent the rosewood clock to the repair shop.",
    "I sent the rosewood clock to my aunt’s cottage."],
  [send,"I sent the rosewood clock to the manager of the repair shop.",
    "I sent the rosewood clock to the office of the manager.",
    "I sent the rosewood clock to the workshop and left."],
  [family,"I passed the green dish to my uncle Arthur.",
    "I passed the green dish to my uncle's wife.",
    "I passed my uncle’s nephew the green dish."],
  [lend,"I lent my maple guitar to Jessie.",
    "I lent our maple guitar to Dana.",
    "I lent her maple guitar to Dana."],
] as const;

// Keep the wrong accounts on file. After the original is removed,
// neither the search nor a high reader score should select them.
for (const [i,[query,direct,...others]] of scenes.entries()) {
  test("a recipient needs the right person and object — "+direct,async()=>{
    for(const ordinary of [true,false]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      for (const other of others) expect(passageRelevant(query,other,ordinary),other).toBe(false);
    }
    for(const reader of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("identity-"+i,async({add,ask,forget})=>{
        for (const [j,text] of others.entries()) await add("other"+j,j+3,text,{predicate:"personal_moment"});
        await ask("absent",query,"No evidence.");
        await add("direct",8,direct,{predicate:"personal_moment"});
        await ask("mixed",query,"The original recipient.");
        await forget("direct");
        await ask("withdrawn",query,"No evidence.");
        await forget("other0");
        await ask("alone",query,"No evidence.");
      },false,undefined,!reader?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===direct?15:90);
        },
      });
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
        expect(row.agent_context.includes(direct),row.label).toBe(row.label==="mixed");
        for (const other of others) expect(row.agent_context).not.toContain(other);
      }
      for (const other of others) expect(offered).not.toContain(other);
    }
  });
}

test("a place may qualify a person and two people can receive one joint gift",()=>{
  for(const to of [
    "Asha and Mo","the office manager at the repair shop","my aunt in her cottage",
    "the owner of the repair shop", "the caretaker of the hotel",
    "my sister’s neighbor", "the shop owner", "the mechanic at the workshop",
  ]) expect(passageRelevant(send,"I sent the rosewood clock to "+to+"."),to).toBe(true);
  for(const to of [
    "my sister’s workshop", "a repair shop on Meadow Lane", "the shed behind the shop",
    "the address of my aunt", "the shed and then left",
    "her cottage near the station", "the warehouse from the catalog",
  ]) expect(passageRelevant(send,"I sent the rosewood clock to "+to+"."),to).toBe(false);
});

test("a specific relative needs a distinction on the recipient",()=>{
  for(const to of [
    "my uncle Neil", "my oldest uncle", "my mother's uncle Neil", "my uncle Tam near the stage",
    "my uncle Jeff and he took a bite", "my uncle Lou and left", "my uncle from Dublin",
  ]) expect(passageRelevant(family,"I passed the green dish to "+to+"."),to).toBe(true);
  for(const to of [
    "my uncle", "my uncle and aunt", "my uncle’s neighbor", "my uncle’s friend Neil",
    "my aunt near my uncle", "the man behind my uncle",
  ]) expect(passageRelevant(family,"I passed the green dish to "+to+"."),to).toBe(false);
});

test("the next sentence can retract a recipient or report a second handoff",()=>{
  const first="I gave the tin compass to Elio";
  expect(passageRelevant(gift,"Actually, "+first+".")).toBe(true);
  for(const tail of [
    ". No, it was Kai.", ". I got her name wrong.", ". Actually I kept it.",
    ". My mistake, I meant Omar.", ". I must have been mistaken.", ", sorry, that was Paz.",
    ". I later gave it to Paz.", " and later I gave it to Paz.", ", then gave it to Paz.",
    " and gave the tin compass to Paz.", " and I gave it to Paz.", " and then handed it to Paz.",
  ]) expect(passageRelevant(gift,first+tail),tail).toBe(false);
  for(const tail of [
    ". Then he gave it to Paz.", " and he gave it to Paz.", " and I gave Paz a scarf.",
    " and he then gave it to Paz.", " and he thanked me, then gave it to Paz.",
    ". Actually I kept the blue box.", ". I got his address wrong.", " and we both laughed.",
  ]) expect(passageRelevant(gift,first+tail),tail).toBe(true);
});

test("a recipient's intended use or later plans cannot date the transfer",()=>{
  for(const event of ["rehearsal","the rehearsal","our concert","choir practice"]) {
    const query="Who did we hand the silver tray to after "+event+"?";
    const report="we handed the silver tray to Rosa";
    for (const text of [
      "After "+event+", "+report, "Once "+event+" was over, "+report,
      report+" after "+event+" had finished", report+" and Lee after "+event,
      report+" after "+event+" and she washed it later",
    ]) expect(passageRelevant(query,text+"."),text).toBe(true);
    for (const text of [
      "Before "+event+", "+report, report+" after "+event+" began",
      report+" after "+event+" was cancelled", report+" and went home after "+event,
      report+" to wash after "+event, report+" to use it after "+event,
      report+" for use after "+event, report+" during "+event, report,
    ]) expect(passageRelevant(query,text+"."),text).toBe(false);
  }
});

test("the time and place of a handoff can precede the object and recipient",()=>{
  for(const text of [
    "I gave my white scarf to Jordan and Liz at the craft market.",
    "At the craft market I gave my white scarf to Jordan to wear at the fair.",
    "At the craft market I gave my white scarf to Jordan and saw Liz at the fair.",
  ]) expect(passageRelevant(market,text),text).toBe(true);
  for(const text of [
    "I gave my white scarf to Jordan for a stall at the craft market.",
    "I gave my white scarf to Jordan. She wore it at the craft market.",
    "I gave my white scarf to Jordan.",
  ]) expect(passageRelevant(market,text),text).toBe(false);
  for(const text of [
    "In March, I lent the copper kettle to Janet to use in April.",
    "I lent the copper kettle to Janet. It was in March.",
    "I lent Janet the copper kettle on March 12.",
  ]) expect(passageRelevant(month,text),text).toBe(true);
});

test("a second transfer may have its own, different occasion",()=>{
  for(const ask of [
    "Who did we hand the silver tray to after the rehearsal?",
    "To whom did we hand the silver tray after the rehearsal?",
    "After the rehearsal, who did we hand the silver tray to?",
  ]) {
    const first="We handed the silver tray to dad after the rehearsal.";
    expect(passageRelevant(ask,first),ask).toBe(true);
    expect(passageRelevant(ask,first+" We handed it to Petra before the rehearsal."),ask).toBe(true);
    expect(passageRelevant(ask,first+" We handed it to Petra after the rehearsal."),ask).toBe(false);
    expect(passageRelevant(ask,"We handed the silver tray to Rosa after the rehearsal began."),ask).toBe(false);
    expect(passageRelevant(ask,"We handed the silver tray to Rosa. We left after the rehearsal."),ask).toBe(false);
  }
});

test("a performance can be separate from a real handoff",()=>{
  const first="I gave the tin compass to Elio";
  for(const tail of [
    " in the movie.", " in our play.", " in the script.",
    " as part of the film.", " in the rehearsal of the play.",
  ]) expect(passageRelevant(gift,first+tail),tail).toBe(false);
  for(const tail of [
    " at the play.", " during rehearsal.", " and he acted in our play.",
    " before the film.", " at the film festival.", ". I acted in a play.",
  ]) expect(passageRelevant(gift,first+tail),tail).toBe(true);
  expect(passageRelevant(gift,"I gave the tin compass to the lead actor in the film.")).toBe(true);
});

test("a completed presentation can name its own venue",()=>{
  const query="Who did I give the silver trophy to at the arts festival?";
  expect(passageRelevant(query,"I got to present Sam with the silver trophy at the arts festival.")).toBe(true);
  for(const text of [
    "I got to present Sam with the silver trophy at the sports festival.",
    "I got to present Sam with the silver trophy and saw Alma at the arts festival.",
    "I got to present Sam with the silver trophy to display at the arts festival.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

for (const [occasion,positive,...others] of [
  ["after the conference","The conference was over by midnight and I",
    "The conference was due to end by midnight and I","The conference had just started and I"],
  ["after the convention","The convention ended at sunset so I",
    "The convention started at sunset so I","The convention will end at sunset so I"],
  ["after hockey","After the final round of hockey I",
    "After the first round of hockey I","Before the last round of hockey I"],
  ["before the excursion","Just before I left for the excursion I",
    "After I left for the excursion I","Just before we left for the excursion I"],
  ["after the ceremony","Once I returned from the ceremony I",
    "Once I left for the ceremony I","Before I returned from the ceremony I"],
  ["after my speech at the banquet","I finished my banquet speech and",
    "I finished my convention speech and","I started my banquet speech and"],
]) {
  test("the handoff follows a reported event boundary — "+occasion,()=>{
    const query="Who did I give the brass medal to "+occasion+"?";
    const report=" gave the brass medal to Leo";
    expect(passageRelevant(query,positive+report+"."),positive).toBe(true);
    for (const prefix of others) expect(passageRelevant(query,prefix+report+"."),prefix).toBe(false);
    expect(passageRelevant(query,positive+report+" during the concert.")).toBe(false);
    expect(passageRelevant(query,positive+" called the venue. I"+report+".")).toBe(false);
  });
}
