import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const loans=[
  ["I’m trying to remember the name of the person I lent the bike pump to. Who was it?",
    "I lent the bike pump to Camila for a week.",
    "I loaned someone the bike pump for a week.",
    "I lent the bike lock to Ryan for a week."],
  ["Can you recall who borrowed our amplifier for the street fair?",
    "We loaned Darcy our amplifier for the street fair. It sounded great.",
    "We lent out our amplifier for the street fair.",
    "We borrowed our amplifier from Carmen for the street fair."],
  ["Who took the baton from me when I handed it over between races?",
    "I handed Jules the baton between races so I could get some water.",
    "I handed off the baton between races and got some water.",
    "I took the baton from Sam when he handed it over between races."],
] as const;

for (const [i,[query,answer,partial,resemblance]] of loans.entries()) {
  test("require the requested recipient and object through removal — "+query,async()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const text of [partial,resemblance]) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
    for (const initial of ["target","partial","other"] as const) {
      const offered:string[]=[];
      const rows=await runStory("named-loan-"+i,async({add,ask,forget})=>{
        const sources={target:answer,partial,other:resemblance};
        const record=(key:keyof typeof sources)=>add(key,key==="target"?8:4,sources[key],{predicate:"personal_moment"});
        await record(initial);
        await ask("alone",query,"Use only a supported recipient.");
        for (const key of ["target","partial","other"] as const) if (key!==initial) await record(key);
        await ask("together",query,"Identify the recipient.");
        await forget("target");
        await ask("withdrawn",query,"No evidence.");
      },false,undefined,initial==="target"?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===answer?10:90);
        },
      });
      for (const row of rows) {
        const supported=row.label==="together" || row.label==="alone" && initial==="target";
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,initial+" "+row.label).toEqual(supported?["target"]:[]);
        expect(row.agent_context.includes(answer),row.label).toBe(supported);
        expect(row.agent_context,row.label).not.toContain(partial);
        expect(row.agent_context,row.label).not.toContain(resemblance);
        if (row.label==="withdrawn") expect(row.source_messages).not.toContain("target");
      }
      expect(offered).not.toContain(partial);
      expect(offered).not.toContain(resemblance);
    }
  });
}

test("a request for a name needs a named borrower of the complete item",()=>{
  const [q]=loans[0];
  for (const text of [
    "I loaned the bike pump to Jules.",
    "I lent my cousin Beth the bike pump for the weekend.",
    "Jules borrowed the bike pump from me.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for (const text of [
    "I loaned the bike pump to my sister.",
    "I loaned the bike pump to my sister for Beth.",
    "I lent them the bike pump.",
    "I loaned the bike pump to my coworker. Cam offered to help.",
    "I loaned the bike pump handle to Jules.",
    "I borrowed the bike pump from Jules.",
    "We lent the bike pump to Jules.",
    "I heard that I lent the bike pump to Jules.",
    "I lent the bike pump to Jules. I was mistaken.",
    "I lent the bike pump to either Jules or Mara.",
    "Jules borrowed the bike pump from Mara and got a patch kit from me.",
    "Jules borrowed the bike pump from me. I loaned the bike pump to Mara.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("the loan and its purpose belong together, even when the lender is implicit",()=>{
  for (const intro of ["","Do you remember ","Can you recall "]) {
    const q=intro+"who borrowed our amplifier for the street fair?";
    for (const text of [
      "We loaned our amplifier to Jade for the street fair.",
      "For the street fair we lent our amplifier to Jade.",
      "Our cousin borrowed our amplifier for the street fair.",
      "Jade borrowed our amplifier from us for the street fair.",
    ]) expect(passageRelevant(q,text),text).toBe(true);
    for (const text of [
      "We lent our amplifier to Jade for the street fair rehearsal.",
      "We lent our amplifier to Jade for a graduation. We played at the street fair.",
      "We lent our amplifier to Jade and rented a drum kit for the street fair.",
      "I lent our amplifier to Jade for the street fair.",
      "We lent my amplifier to Jade for the street fair.",
      "We lent Jade our amplifier cable for the street fair.",
      "Jade borrowed our amplifier from my brother for the street fair.",
      "Jade borrowed our amplifier from Leo for the street fair and got a microphone from us.",
      "Jade borrowed our amplifier for the street fair from Leo and borrowed a microphone from us.",
      "We lent Jade our amplifier for a rehearsal for the street fair.",
      "We lent Jade our amplifier to practice for the street fair.",
      "We lent Jade our amplifier for the street fair and Kit borrowed it for the same event.",
      "We lent Jade our amplifier for the street fair. Kit borrowed our amplifier for the street fair.",
      "Jade borrowed our amplifier for the street fair without asking.",
      "Jade loaned us our amplifier for the street fair.",
      "We borrowed our amplifier for the street fair.",
      "We almost lent our amplifier to Jade for the street fair.",
      "We lent our amplifier to Jade for the street fair. I made that up.",
      "We lent Jade our amplifier for the street fair. In fact, it was Sana.",
      "Jade borrowed our amplifier for practice and we sang for the street fair.",
    ]) expect(passageRelevant(q,text),text).toBe(false);
  }
});

test("the named person received the handoff from this speaker at the stated time",()=>{
  const [q]=loans[2];
  for (const text of [
    "I handed Marie the baton between races.",
    "I handed the baton to Marie between races.",
    "Between races, I handed the baton to Marie.",
    "I handed over the baton to Marie between races.",
    "Marie took the baton from me when I handed it over between races.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for (const text of [
    "Marie handed me the baton between races.",
    "I handed Marie the baton to carry between races.",
    "I handed the baton to Marie for use between races.",
    "I handed the baton to Marie between races and handed it to John later.",
    "I handed Marie the baton between races. I handed Tom the baton between races.",
    "I handed the baton to Marie after the races.",
    "I handed the baton to Marie. I got water between races.",
    "I handed the baton to Marie and got some water between races.",
    "Between races I handed the baton to Marie between lessons.",
    "I handed Marie the baton case between races.",
    "I nearly handed Marie the baton between races.",
    "Marie took the baton from me between races without asking.",
    "I heard I handed Marie the baton between races.",
    "I handed Marie the baton between races. I got that wrong.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});


test("the named sender must agree with the source of the handoff in the question",async()=>{
  const rows=await runStory("contradictory-sender",async({add,ask})=>{
    await add("direct",3,"I handed the baton to Marie between races.",{predicate:"personal_moment"});
    await add("other",4,"Marie took the baton from me when I handed it over between races.",{predicate:"personal_moment"});
    for(const question of [
      "Who took the baton from me when we handed it over between races?",
      "Can you recall who received the baton from us as I handed it over between races?",
      "Who got the baton from me when we handed it over between races?",
    ]) await ask(question,question,"No answer to a mismatched request.");
  },false);
  for (const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual([]);
  }
});

test("a lender before or after the occasion belongs to the requested loan",async()=>{
  const questions=[
    "Who borrowed the guitar from me for the camp concert?",
    "Who borrowed my guitar for the camp concert from me?",
    "Do you remember who borrowed my guitar from me for the camp concert?",
    "Who borrowed my guitar for the camp concert?",
  ];
  const direct="I lent my guitar to Leon for the camp concert.";
  const other="Mira borrowed my guitar from me for the camp concert rehearsal.";
  const different="Mira borrowed my guitar at the studio. I also played piano for the camp concert.";
  const rows=await runStory("loan-concert",async({add,ask,forget})=>{
    await add("other",3,other,{predicate:"personal_moment"});
    await add("different",4,different,{predicate:"personal_moment"});
    await add("answer",7,direct,{predicate:"personal_moment"});
    for(const q of questions) await ask("found "+q,q,"Identify the borrower.");
    await forget("answer");
    for(const q of questions) await ask("removed "+q,q,"No supported borrower.");
  },false);
  for (const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.label.startsWith("found")?["answer"]:[]);
  }
});

test("forgetting a borrower's name is separate from doubting the loan",async()=>{
  const subject="the name of the person I lent the repair kit to";
  const queries=[
    ...["I can't remember ","I don't recall ","I've forgotten ","I forgot "].map(start=>start+subject+". Who was it?"),
    "Do you remember "+subject+"?",
    "Can you recall who I loaned the repair kit to?",
    "Who was the person I loaned the repair kit to?",
    "I know I lent the repair kit to somebody. Who was it?",
    "Who did I loan the repair kit to?",
    "Which person did I loan the repair kit to?",
    "I don’t remember who I lent the repair kit to. Can you recall who?",
  ];
  const answer="I loaned the repair kit to Elisa for the weekend.";
  const incomplete="I lent the repair kit to someone while I was on holiday.";
  const other="I lent the repair manual to Fred for the holiday.";
  const rows=await runStory("asking-about-loans",async({add,ask,forget})=>{
    await add("answer",8,answer,{predicate:"personal_moment"});
    await add("incomplete",4,incomplete,{predicate:"personal_moment"});
    await add("other",3,other,{predicate:"personal_moment"});
    for (const q of queries) await ask("found "+q,q,"Identify the borrower.");
    await forget("answer");
    for(const q of queries) await ask("absent "+q,q,"No evidence.");
  },false);
  for (const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.label.startsWith("found")?["answer"]:[]);
    expect(row.agent_context,row.label).not.toContain(incomplete);
    expect(row.agent_context,row.label).not.toContain(other);
  }
  for(const q of queries) {
    expect(passageRelevant(q,"I almost lent the repair kit to Elisa."),q).toBe(false);
    expect(passageRelevant(q,"I lent the repair kit to Elisa. I was mistaken."),q).toBe(false);
    if (q.includes("the name of")) expect(passageRelevant(q,"I lent the repair kit to my cousin."),q).toBe(false);
  }
});

test("a loan that might not have happened cannot inherit another borrower's name",async()=>{
  const questions=[
    "I can't remember whether I lent the repair kit to someone. Who was it?",
    "I think I lent the repair kit to somebody. Who was it?",
    "I almost loaned the repair kit to someone. Who was it?",
    "I forgot the name of the person who almost borrowed my repair kit. Who was it?",
    "I never lent the repair kit to anyone. Who was it?",
  ];
  const rows=await runStory("uncertain-loan",async({add,ask})=>{
    await add("loan",4,"I loaned the repair kit to Elisa for the weekend.",{predicate:"personal_moment"});
    await add("unnamed",2,"I lent the repair kit to someone for the holiday.",{predicate:"personal_moment"});
    for (const q of questions) await ask(q,q,"No supported loan.");
  },false);
  for(const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual([]);
  }
});
