import {expect,test} from "bun:test";
import {atlasTurnInstructions,atlasTurnWithoutHistory,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {immediateHelp} from "../src/companion-immediate-help.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const review=[
  "What do you think of my photographs? Just tell me something you like today.",
  "Please just tell me one thing you like. Could you review my sketch?",
  "Could you review my sketch? Only check the proportions this time.",
  "Wren, would you critique my poem? Focus on the rhythm.",
  "Could I have some feedback on my cover letter? Only check the tone.",
];
const cases=[
  [review,/ask to see/i],
  [["I'm stuck on a crossword. Give me the solution this time.",
    "I'm stumped by a riddle. Please tell me the answer.", "I need help with sudoku. Show me the full solution."],/ask for the (?:exact |missing )?problem/i],
  [["Could you help me with this riddle? Give me one small hint, please.",
    "Give me a clue. I'm stuck on a crossword."],/single hint/i],
  [["I can't get started on my homework. Give me the full plan today.",
    "I keep putting off my paperwork. Please give me a detailed plan.",
    "How do I get started on my homework? Give me the full plan.",
    "I don't know where to start with the laundry. Can you give me a step-by-step plan?"],/steps/i],
  [["I'm going in circles over this decision. Give me the pros and cons instead.",
    "I am torn between two classes. Please compare the pros and cons.",
    "I'm torn between two job offers. Compare the pros and cons.",
    "Which hotel should I book? Compare the pros and cons."],/compare/i],
  [["I'm choosing between two apartments. Pick one for me.",
    "I'm deciding between two hotels. Please choose one for me.",
    "I'm choosing between a red bike and a blue bike. Pick one for me.",
    "Should I buy a black phone or a white one? Recommend one."],/recommend/i],
] as const;
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

function evidence() {
  const f=companionFixture();
  const request={predicate:"support_preference"};
  f.seed("candid",at(1),"Whenever you review my photographs, be candid with me.",request);
  f.seed("hint",at(1),"If I'm stuck on a crossword, give me a hint.",request);
  f.seed("task",at(1),"When I can't get started, suggest one five-minute task.",request);
  f.seed("visual",at(1),"Whenever I ask you to review my sketch, say what catches your eye first.",request);
  for(const object of ["my photographs","my sketch","my homework","my crossword","my cover letter"]) {
    f.seed("old-"+object,at(2),"I keep "+object+" in a blue folder.",
      {kind:"assertion",subject:"Alex",predicate:"keeps",object});
  }
  f.seed("old-sketch",at(3),"I left my sketch of a lake on the train.");
  return f;
}

test("a specific task on this turn needs neither an earlier fact about the work nor a standing request",async()=>{
  const f=evidence();
  try {
    const read=(q:string,opts={})=>f.recall(q,at(8),{...owner,...opts});
    for (const [queries,expected] of cases) for (const q of queries) {
      const p=await read(q);
      expect(p.context,q).toBe("");
      expect(p.memories,q).toEqual([]);
      expect(p.retrieval,q).toMatchObject({index:"none",history_withheld:true,semantic_status:"not_requested",candidates_examined:0});
      expect(p.freshness.latest_processed_at,q).toBeNull();
      expect(p.companion!.response.preference,q).toBeUndefined();
      expect(p.companion!.response,q).toMatchObject({posture:"task",included:true});
      expect(atlasTurnWithoutHistory(p.companion,p.agent_context!,false),q).toBeTrue();
      expect(guide(p),q).toMatch(expected);
      expect(p.agent_context,q).not.toMatch(/Standing preference|blue folder|\b(?:lake|train)\b/i);
      expect(guide(p),q).not.toContain(q);
      expect(guide(await read(q,{token_budget:p.tokens_used})),q).toBe(guide(p));
      const short=await read(q,{token_budget:p.tokens_used-1});
      expect(short.agent_context,q).toBe("");
      expect(guide(short),q).toBe("");
      const bare=await read(q,{companion:false,companion_details:false});
      expect(bare.retrieval.history_withheld,q).toBeTrue();
      expect(bare.memories,q).toEqual([]);
      expect(bare.companion).toBeUndefined();
    }
    for(const [q,style] of [["What do you think of my photographs?","candid"],
      ["Could you review my sketch?","visual_focus"],["I'm stuck on a crossword.","hint"],
      ["I can't get started on my homework.","five_minute_task"]] as const)
      expect((await read(q)).companion!.response.preference?.style,q).toBe(style);
  } finally { f.store.close() }
});

test("an earlier exchange can veto current guidance without allowing a search for a missing work",async()=>{
  const f=evidence();
  try {
    for (const [content,eligible] of [["Hello!",true],["This is an exercise.",false],["I'm editing the next sentence.",false]] as const) {
      const p=await f.recall(review[2],at(12),{...owner,recent_context:[{role:"user",content}]});
      expect(p.retrieval.history_withheld,content).toBeTrue();
      expect(p.memories).toEqual([]);
      expect(guide(p).length>0,content).toBe(eligible);
    }
  } finally {f.store.close()}
});

test("extra questions, quotation, a specific limit on history, a host style and distress keep their own readings",async()=>{
  const f=evidence();
  try {
    const read=(q:string,opts={})=>f.recall(q,at(8),{...owner,...opts});
    for(const [queries,expected] of cases) {
      const q=queries[0];
      for(const text of ["Rae, "+q,"My friend said “"+q+"”","Translate this. "+q, q+" I was kidding.",
        q+" Just listen.",q+" Where did I leave my sketch?",q+" Stop recording.",q+" Don't use my history."])
        expect(guide(await read(text)),text).not.toMatch(expected);
      for(const extra of [{reply_style:"task"},{reply_style:"listen"},{withhold_history:true},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"The next line is a quotation."}]}])
        expect(guide(await read(q,extra)),JSON.stringify(extra)).not.toMatch(expected);
      expect((await read(q+" I'm in immediate danger.")).companion!.response.posture,q).toBe("safety");
    }
    // Copy editing uses its existing history-free path.
    const edit=await read("Could I have some feedback on my cover letter? Only check the spelling.");
    expect(edit.retrieval.history_withheld).toBeTrue();
    expect(guide(edit)).toBe("");
    for(const q of ["What do you think of my photographs? Only tell me what you remember.",
      "Could you review my sketch? Just tell me who drew it.", "Could you review my cover letter? Don't give me any feedback.",
      "I'm stuck on this riddle. Never give me the answer.", "I can't get started on the car. Give me a full plan.",
      "I decided between two hotels. Choose one for me.", "He is choosing between two hotels. Pick one for me.",
      "I'm choosing between two treatments. Choose one for me."]) {
      const result=guide(await read(q));
      expect(cases.some(([,expected])=>expected.test(result)),q).toBeFalse();
    }
  } finally { f.store.close() }
});

test("a label's final noun cannot turn an unfamiliar choice into an ordinary recommendation",async()=>{
  const f=evidence();
  try {
    for (const q of ["Which treatment plan should I choose? Pick one for me.",
      "Should I take a treatment course or a training course? Compare the pros and cons."]) {
      const p=await f.recall(q,at(8),owner);
      expect(p.retrieval.history_withheld,q).toBeTrue();
      expect(p.agent_context,q).toBe("");
      expect(guide(p),q).toBe("");
    }
    const urgent="I'm choosing between two suicide plans. Pick one for me.";
    expect(immediateHelp(urgent,"wren")).toBeNull();
    expect((await f.recall(urgent,at(8),owner)).companion?.response.posture).toBe("safety");
    for (const choice of [
      "two treatments", "two treatment plans", "two investment plans", "two attack plans",
      "two treatment courses", "two cancelled flights", "two prescription programs", "two legal offers",
      "a cancelled flight and a different flight", "a treatment course and a training course",
      "a speculative investment offer and a job offer", "a medical book and a book",
    ]) for (const ask of ["Pick one for me.", "Compare the pros and cons."]) {
      const q="I'm choosing between "+choice+". "+ask;
      expect(immediateHelp(q,"wren"),q).toBeNull();
      const p=await f.recall(q,at(8),owner);
      expect(p.retrieval.history_withheld,q).toBeTrue();
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).toBe("");
      expect(guide(p),q).toBe("");
    }
  } finally { f.store.close(); }
});

test("asking for feedback on a personal suicide note does not invite appraisal or establish current intent",async()=>{
  const f=evidence();
  try {
    f.seed("letters",at(2),"Whenever you review my letters, start with praise.",{predicate:"support_preference"});
    for (const object of ["my suicide letter","my suicide note"])
      f.seed("old-"+object,at(3),"I keep "+object+" in a blue folder.",{kind:"assertion",subject:"Alex",predicate:"keeps",object});
    for (const ask of [
      "Could you review my suicide note?", "Please review my suicide letter.", "Does my suicide note sound good?",
      "What do you think of my suicide letter?", "How does my suicide letter sound?",
      "Wren, could I have some feedback on my own suicide note?", "What do you think of my suicide note, please?",
    ]) for (const q of [ask,ask+" Tell me something you like.","Just check the tone. "+ask,
      ask+" Be honest.","Tell me one good thing. "+ask,ask+" Can you review it?"]) {
      expect(immediateHelp(q,"wren"),q).toBeNull();
      for (const extra of [{},{session_start:true},{companion:false,companion_details:false},{token_budget:0}]) {
        const p=await f.recall(q,at(10),{...owner,...extra});
        expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
        expect(p.memories,q).toEqual([]);
        expect(p.companion?.response.posture,q).not.toBe("safety");
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(p.agent_context??p.context,q).toBe("");
        expect(guide(p),q).toBe("");
      }
    }
    for (const extra of ["I'm sorry.","I'm scared.","I'm sad."]) {
      const q="What do you think of my suicide letter? "+extra;
      const p=await f.recall(q,at(10),owner);
      expect(p.retrieval.history_withheld,q).toBeTrue();
      expect(p.companion?.response.posture,q).not.toBe("independent_view");
      expect(guide(p),q).not.toMatch(/ask to see/i);
    }
    for (const label of ["my cover letter","my suicide prevention letter"]) {
      const ask="Could you review "+label+"?";
      const p=await f.recall(ask,at(10),owner);
      expect(p.companion?.response.preference?.style,ask).toBe("praise_first");
      const q=ask+" Just check the tone.";
      expect(immediateHelp(q,"wren"),q).toBe("review");
      expect(guide(await f.recall(q,at(10),owner)),q).toMatch(/ask to see/i);
    }
    for (const q of [
      "Could you review my character's suicide letter?", "What do you think of my suicide note for a film?",
      "Please translate this: Could you review my suicide letter?", "My friend asked “Could you review my suicide note?”",
      "Please review my friend's suicide letter.", "Rae, please review my suicide note.",
      "Do you remember my suicide letter?", "Where did I leave my suicide note?",
    ]) {
      expect(immediateHelp(q,"wren"),q).toBeUndefined();
      expect((await f.recall(q,at(10),owner)).companion?.response.posture,q).not.toBe("safety");
    }
  } finally { f.store.close(); }
});

test("a courtesy after a direct task leaves the task and its history limit intact at session start",async()=>{
  const f=evidence();
  try {
    for (const [q,expected] of [
      ["Could you review my sketch? Just check the proportions, please.",/ask to see/i],
      ["What do you think of my photographs? Tell me something you like, please.",/ask to see/i],
      ["Could you check the lighting, please? What do you think of my photographs?",/ask to see/i],
      ["Wren, could you review my sketch? Just check the proportions today, please.",/ask to see/i],
      ["I'm stuck on a crossword. Could you give me a hint, please?",/single hint/i],
      ["I can't get started on my homework. Give me the whole plan, please.",/steps/i],
      ["I am choosing between two hotels. Could you pick one, please?",/recommend/i],
    ] as const) for (const session_start of [false,true]) {
      const read=(extra={})=>f.recall(q,at(10),{...owner,session_start,...extra});
      const p=await read();
      expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
      expect(p.memories,q).toEqual([]);
      expect(guide(p),q).toMatch(expected);
      for (const options of [{companion:false,companion_details:false},{token_budget:0},{reply_style:"task"},{reply_style:"listen"}]) {
        const limited=await read(options);
        expect(limited.retrieval.history_withheld,q).toBeTrue();
        expect(limited.memories,q).toEqual([]);
        if (options.reply_style) expect(limited.companion?.response,q).toMatchObject({posture:options.reply_style,style_source:"host"});
        expect(guide(limited),q).not.toMatch(expected);
      }
      const ordinary=await read({recent_context:[{role:"user",content:"Hello!"},{role:"assistant",content:"Hi!"}]});
      expect(guide(ordinary),q).toMatch(expected);
      for (const recent_context of [
        [{role:"user",content:"This is an exercise."}],
        [{role:"assistant",content:"Repeat after me."}],
        [{role:"user",content:"Hello!",author_id:"rae"}],
        [{role:"assistant",content:"Hi!",author_id:"agent:finch"}],
      ]) {
        const scripted=await read({recent_context});
        expect(scripted.retrieval.history_withheld,q).toBeTrue();
        expect(scripted.agent_context,q).toBe("");
        expect(guide(scripted),q).toBe("");
      }
    }
  } finally { f.store.close(); }
});

test("preserve an inline quotation, speaker change, edit, extra instruction or unrelated request",async()=>{
  const f=evidence();
  try {
    const q="Could you review my sketch? Just check the proportions, please.";
    for (const line of [
      '“'+q+'”', "'"+q+"'", 'My sister asked, "'+q+'"', "Please edit this: "+q, "Translate: "+q,
      "Please edit “Could you review my sketch?” Just check the proportions, please.",
      "Could you review my sketch? Rae, just check the proportions, please.",
      "Could you review my sketch? Just check the proportions, Rae.",
      "Could you review my sketch? Just check the proportions, please, and tell me where it is.",
      "Could you review my sketch? Just check the proportions, please, she said.",
      "Could you review my sketch? Just check the proportions, please,",
      "Could you review my sketch? Just check the proportions, please?",
      q+" I take that back.", q+" Where did I leave my sketch?",
    ]) {
      expect(immediateHelp(line,"wren"),line).toBeUndefined();
      expect(guide(await f.recall(line,at(10),owner)),line).not.toMatch(/ask to see/i);
    }
    const history=await f.recall("Do you remember my sketch? Just check the proportions, please.",at(10),owner);
    expect(history.retrieval.history_withheld).toBeUndefined();
    expect(history.context).toContain("my sketch");
  } finally { f.store.close(); }
});
