import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const send="Who did I send the brass lantern to?";
const hand="Who did I hand the brass lantern to?";
const give="Who did I give the brass lantern to?";
const examples=[
  [send,"I sent the brass lantern to the airport manager in Tokyo.",
    "I sent the brass lantern to the airport in Tokyo."],
  [send,"I sent the brass lantern to my aunt.",
    "I sent the brass lantern to my aunt's new cabin."],
  [send,"I sent the brass lantern to the storage manager.",
    "I sent the brass lantern to my storage locker."],
  [hand,"Lena was leaving. I handed her the brass lantern.",
    "Christmas was approaching. I handed him the brass lantern."],
  [hand,"I met Lena. I handed her the brass lantern.",
    "The Rhine was rising. I handed her the brass lantern."],
  [hand,"I bumped into Ed. I handed him the brass lantern.",
    "My aunt met Lena. I handed her the brass lantern."],
  [give,"Nora received the brass lantern from me.",
    "I only watched my brother distribute the gifts. The brass lantern went to Nora."],
  [give,"The brass lantern went to my cousin. I gave it to her on the bus.",
    "The brass lantern went to my cousin. I watched the awards."],
  [give,"I finally gave the brass lantern to Noor.",
    "I nearly gave the brass lantern to Noor."],
  [give,"I told my aunt that I gave the brass lantern to Noor.",
    "My brother wrongly claimed that I gave the brass lantern to Noor. I kept it."],
  [give,"I gave Noor the brass lantern intended for Lena.",
    "I denied that I gave the brass lantern to Noor."],
  [give,"I gave the brass lantern to Noor instead of Lena.",
    "I heard a rumor that I gave the brass lantern to Noor."],
];

for (const [i,[question,target,other]] of examples.entries()) {
  test("recipient evidence excludes this account — "+other,async()=>{
    for (const answerFirst of [true,false]) {
      const offered:string[]=[];
      const rows=await runStory("recipient-"+i,async({add,ask,forget})=>{
        const record=(correct:boolean,day:number)=>add(correct?"answer":"other",day,
          correct?target:other,{predicate:"personal_moment"});
        await record(answerFirst,8);
        await ask("alone",question,answerFirst?"Only the recipient.":"No evidence.");
        await record(!answerFirst,4);
        await ask("together",question,"Only the recipient.");
        await forget("answer");
        await ask("withdrawn",question,"No evidence.");
      },false,undefined,answerFirst?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===other?80:20);
        },
      });
      const expected=[answerFirst?["answer"]:[],["answer"],[]];
      for (const [j,row] of rows.entries()) {
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(expected[j]);
        expect(row.agent_context.includes(target),row.label).toBe(expected[j].length===1);
        expect(row.agent_context,row.label).not.toContain(other);
      }
      expect(offered).not.toContain(other);
    }
  });
}

test("a name in a nearby encounter must identify just one person",()=>{
  for (const prior of ["I spotted Ed.","I met May.","I met Faraday.","April asked for it.","Will said he will wait."])
    expect(passageRelevant(hand,prior+" I handed them the brass lantern."),prior).toBe(true);
  for (const prior of ["I went to Rome.","My aunt went to Rome.","Jo asked my aunt to wait.",
    "Jo asked the woman to wait.","I met Jo and Lena.","I nearly met Jo."])
    expect(passageRelevant(hand,prior+" I handed her the brass lantern."),prior).toBe(false);
});

test("both the sender and an actual recipient need support",()=>{
  for (const text of [
    "I distributed the prizes. The brass lantern went to Lena.",
    "The brass lantern went to Lena from me.",
    "After I heard the bell, I gave the brass lantern to Noor.",
    "I gave the brass lantern intended for Lena to Noor.",
    "I gave the brass lantern to Noor instead of my brother.",
    "I gave the brass lantern to the manager in my office.",
  ]) expect(passageRelevant(give,text),text).toBe(true);
  for (const text of [
    "I distributed the prizes. The brass lantern went to Lena from my brother.",
    "I heard that I gave the brass lantern to Noor.",
    "I pretended I gave the brass lantern to Noor.",
    "Nora supposedly received the brass lantern from me.",
    "I gave the brass lantern to the intended recipient.",
    "I gave the brass lantern to her instead of Noor.",
    "I gave the blue lantern to Noor instead of the brass lantern.",
    "I gave the brass lantern to my storage locker instead of Noor.",
    "The brass lantern went to a locker. I gave it to her.",
  ]) expect(passageRelevant(give,text),text).toBe(false);
});
