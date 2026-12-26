import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const subject="the name of the coach I sent the travel pass to?";
const question="What was "+subject;
const account="Our coach Ana asked for the travel pass, so I sent it to her on Tuesday.";
const partial="I sent the travel pass to our coach on Wednesday.";
const similar="I sent my coach Sam the travel schedule last night.";

test("a recipient's name needs an explicit person on the requested transfer",async()=>{
  const questions=["What was ","What is ","What’s ","Do you remember ","Can you recall "].map(start=>start+subject);
  for (const reader of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("travel-pass",async({add,ask,forget})=>{
      const record=(id:string,day:number,text:string)=>add(id,day,text,{predicate:"personal_moment"});
      const check=async(stage:string)=>{
        for (const q of questions) await ask(stage+" "+q,q,"Use only a named recipient.");
      };
      await record("answer",8,account);
      await check("alone");
      await record("partial",4,partial);
      await record("other",3,similar);
      await check("mixed");
      await record("second",1,"I sent the travel pass to our coach Malik.");
      await check("ambiguous");
      await forget("second");
      await check("restored");
      await forget("answer");
      await check("withdrawn");
    },false,undefined,reader ? {
      enabled:()=>true,
      async score({texts}) {
        offered.push(...texts);
        return texts.map(text=>text===account?10:90);
      },
    } : undefined);
    for (const row of rows) {
      expect(row.skipped_sources,row.label).toEqual([]);
      const available=/^(?:alone|mixed|restored) /.test(row.label);
      expect(row.packed_sources,row.label).toEqual(available?["answer"]:[]);
      expect(row.agent_context.includes(account),row.label).toBe(available);
      expect(row.agent_context,row.label).not.toContain(partial);
      expect(row.agent_context,row.label).not.toContain(similar);
      if (row.label.startsWith("withdrawn")) expect(row.source_messages,row.label).not.toContain("answer");
    }
    expect(offered.every(text=>text===account)).toBe(true);
  }
});

test("the title, name and item have to refer to one transaction",()=>{
  const supported=[
    "I sent the travel pass to my coach Uma.",
    "I sent the travel pass to a coach named Lara.",
    "I sent our coach Dani the travel pass.",
    "My coach Ash asked for a travel pass, so I sent it to them.",
  ];
  const unsupported=[
    partial,similar,
    "I sent the travel pass to our coach. Ana was there.",
    "I sent the travel pass to the librarian Ana.",
    "I lent the travel pass to my coach Ana.",
    "Ana sent the travel pass to my coach.",
    "I sent a travel pass holder to my coach Ana.",
    "We sent the travel pass to our coach Ana.",
    "Our coach Ana got the travel pass from me.",
    "I heard I sent the travel pass to my coach Ana.",
    "I almost sent the travel pass to my coach Ana.",
    "Our coach Ana asked for the travel pass and a badge, so I sent it to her.",
    "Our coach Ana asked for a travel pass for Lee, so I sent it to him.",
    "Our coach Ana met Lee, who asked for the travel pass, so I sent it to her.",
    "Our coach Ana asked for the travel pass, so Pat sent it to her.",
    "Our coach Ana asked for the travel pass, so I sent it to her desk.",
    "Our coach Ana asked for the travel pass, so I sent it to Ellis.",
    "Our coach Ana asked for a parking pass, so I sent it to her.",
    "Our coach Ana asked for the travel pass. I sent it to her.",
    "Our coach Ana asked for the travel pass, so I sent it to her. I was mistaken.",
    "I sent my coach Tova the travel pass and sent it to my coach Ana as well.",
    "I sent the travel pass to my coach Ana or our coach Tova.",
  ];
  for (const ordinary of [true,false]) {
    for (const s of supported) expect(passageRelevant(question,s,ordinary),s).toBe(true);
    for (const s of unsupported) expect(passageRelevant(question,s,ordinary),s).toBe(false);
  }
});

test("a name request preserves the speaker, complete item and actual recipient",async()=>{
  for (const [q,answer,incomplete] of [
    ["What was the name of the person I lent the chess clock to?",
      "I lent the chess clock to Muna.","I lent the chess clock to my cousin."],
    ["What is the name of the person we passed the brass ring to?",
      "We passed our friend Jon the brass ring.","We passed someone the brass ring."],
    ["What's the name of the person I handed the entry badge to?",
      "I handed the entry badge to Lena.","I handed the entry badge to our director."],
    ["What was the name of the person we gave the pottery wheel to?",
      "We gave Tala the pottery wheel.","We gave the pottery wheel to our neighbor."],
  ]) {
    const rows=await runStory("recipient-name",async({add,ask,forget})=>{
      await add("unnamed",4,incomplete,{predicate:"personal_moment"});
      await add("answer",6,answer,{predicate:"personal_moment"});
      await ask("found",q,"Use the named person.");
      await forget("answer");
      await ask("withdrawn",q,"No name.");
    },false);
    for (const row of rows) {
      expect(row.skipped_sources,q).toEqual([]);
      expect(row.packed_sources,q).toEqual(row.label==="found"?["answer"]:[]);
      expect(row.agent_context,q).not.toContain(incomplete);
    }
  }
});

test("an attributed or withheld question cannot open a personal account",async()=>{
  const f=companionFixture();
  try {
    f.seed("trip",at(1),account,{predicate:"personal_moment"});
    const read=async (query:string,options={})=>{
      const row=await f.recall(query,at(8),{companion_details:true,unverified_speaker:false,valid_at:undefined,...options});
      expect(row.memories,query).toEqual([]);
      return row.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    expect(await read(question)).toEqual(["trip"]);
    for (const q of [question,"What's "+subject,"Can you recall "+subject]) {
      for (const query of [
        "Tara asked, "+q,"“"+q+"”","I think she asked "+q,q+" Tara asked.",q+" This is the example.",
        "For my script. "+q,"Please translate "+q,"I'm sharing my screen. "+q,
      ]) expect(await read(query),query).toEqual([]);
    }
    for (const options of [
      {withhold_history:true},{unverified_speaker:true,thread_id:"visitor",conversation_scope:"thread"},
      {thread_id:"other",conversation_scope:"thread"},{token_budget:2},{companion_details:false},
      {recent_context:[{role:"user",content:"My sister is reading this with me."}]},
    ]) expect(await read(question,options)).toEqual([]);
    f.remove("trip");
    expect(await read(question)).toEqual([]);
  } finally { f.store.close(); }
});

test("a description of making a mailed item belongs to that item and sender",async()=>{
  const query="What was the name of the person I sent the carved robin to?";
  const direct="I sent the small robin I had carved to Jade in a cardboard box. It got there on time.";
  const wrong="I sent the small robin I'd painted to Mae in a cardboard box.";
  const partial="I sent the carved robin to someone in a padded envelope.";
  for (const text of [
    direct,
    "I sent the robin I carved to Jude. It arrived safely.",
    "I sent the little robin I’d carved to Bea in a padded envelope. It got there just in time for her graduation.",
    "I sent Lane the robin I carved in a sealed box.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    wrong,partial,
    "I sent the robin I had carved to Jess and Jo in a padded envelope.",
    "I sent the robin I had carved to Jo in a box addressed to Mae.",
    "I sent the robin I had carved to Jo in a box. It got there after we sent it to Mae.",
    "I sent the robin I had carved to Jo. It got there late. I made that up.",
    "I sent the robin I had carved to Jo. It actually went to Mae.",
    "I sent the robin we had carved to Jo.",
    "We sent the robin I had carved to Jo.",
    "I sent the robin I almost carved to Jo.",
    "I sent the robin I'd carved a wing for to Jo.",
    "I sent a drawing of the robin I carved to Jo.",
    "I sent the robin stencil I had carved to Jo.",
    "I sent a robin to Jo in a cardboard box. I carved the box.",
    "I sent a carved sparrow to Jo in a cardboard box.",
  ]) expect(passageRelevant(query,text),text).toBe(false);

  const scarf="Do you recall the name of the person we sent the embroidered scarf to?";
  const gift="We sent the scarf we'd embroidered to Rowan in a box. It got there safely.";
  expect(passageRelevant(scarf,gift)).toBe(true);
  expect(passageRelevant(scarf,gift.replace("we'd","they'd"))).toBe(false);
  expect(passageRelevant(scarf,gift.replace("scarf","silk scarf"))).toBe(false);
  expect(passageRelevant(scarf,gift.replace("It got there","Ali got it"))).toBe(false);
  const questions=[query,"Do you recall the name of the person I sent the carved robin to?"];
  for (const compare of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("wooden-bird",async({add,ask,forget})=>{
      await add("target",8,direct,{predicate:"personal_moment"});
      await add("partial",4,partial,{predicate:"personal_moment"});
      await add("similar",1,wrong,{predicate:"personal_moment"});
      for (const q of questions) await ask("before "+q,q,"Use the supported recipient.");
      await forget("target");
      for (const q of questions) await ask("after "+q,q,"No evidence.");
    },false,undefined,compare ? {
      enabled:()=>true,
      async score({texts}) {
        offered.push(...texts);
        return texts.map(text=>text===direct?10:100);
      },
    } : undefined);
    for (const row of rows) {
      expect(row.skipped_sources,row.label).toEqual([]);
      const present=row.label.startsWith("before");
      expect(row.packed_sources,row.label).toEqual(present?["target"]:[]);
      expect(row.agent_context.includes(direct),row.label).toBe(present);
      expect(row.agent_context,row.label).not.toContain(wrong);
      expect(row.agent_context,row.label).not.toContain(partial);
    }
    expect(offered.every(text=>text===direct)).toBe(true);
  }
});
