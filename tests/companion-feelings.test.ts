import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {feelingQuestion} from "../src/companion-feelings.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const cases=[
  ["joy","I am thrilled about the concert.","Are you happy right now?","Are you happy for me?"],
  ["admiration","I’m proud of my performance.","Are you proud of me?","Do you admire me?"],
  ["sadness","My father died yesterday.","Wren, are you sad?","Do you feel sad right now?"],
  ["concern","I'm terrified about the test.","Are you worried about me?","Are you concerned?"],
  ["gratitude","I trust you.","Are you grateful?","Do you feel grateful right now?"],
  ["regret","You broke my trust.","Do you regret that?","Do you feel any regret?"],
  ["relief","I feel relieved.","Do you feel relieved?","Are you relieved?"],
  ["hope","I feel hopeful.","Are you hopeful?","Do you have hope?"],
  ["curiosity","I'm curious about the stars.","Are you curious?","What are you curious about?"],
  ["wonder","I am amazed by the sky.","Are you amazed?","Do you feel a sense of wonder?"],
  ["empathy","I feel lonely.","Do you feel any empathy?","Are you feeling empathetic today?"],
] as const;
const owner={unverified_speaker:false,companion_details:true,token_budget:220};

for(const [name,statement,...questions] of cases){
  test("present "+name+" is a modeled response, never supplied by its own question",async()=>{
    const f=companionFixture();
    try{
      const read=(query:string,when=at(2))=>f.recall(query,when,owner);
      const cold=await Promise.all(questions.map(q=>read(q)));
      const saved=f.seed("moment",at(2),statement);
      expect(companionEpisodeAllowed(saved.decision,saved.e)).toBe(true);
      const baseline=await f.state("Hello",at(2),owner);
      for(const [i,q] of questions.entries()){
        const result=await read(q);
        const packet=result as AtlasPacket, state=packet.companion!;
        expect(state.turn.cues).toEqual([]);
        expect(state.emotions).toEqual(baseline.emotions);
        expect(state.emotions[name]).toBeGreaterThan(cold[i].companion!.emotions[name]);
        expect(state.reflection).toMatchObject({focus:"check_in",observations:[],feelings:[{name}]});
        expect(state.reflection!.feelings![0].level).not.toBe("quiet");
        expect(state.grounding.sources.map(s=>s.event_id)).toEqual(["moment"]);
        expect(packet.agent_context).toContain(name);
        expect(packet.agent_context).not.toBe(cold[i].agent_context);
        expect(packet.agent_context).not.toMatch(/2026|0\.\d/);
        expect(packet.agent_context).not.toContain(statement);
        expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
        expect(atlasTurnInstructions(packet)).toContain("present simulation");
        expect((await read(q,at(1))).agent_context).toBe(cold[i].agent_context);
        expect((await read(q,at(1827))).agent_context).toBe(cold[i].agent_context);
      }
      expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
      f.remove("moment");
      for(const [i,q] of questions.entries()){
        expect((await read(q)).agent_context).toBe(cold[i].agent_context);
        expect((await read(q,at(30))).agent_context).toBe(cold[i].agent_context);
      }
    }finally{f.store.close();}
  });
}

test("two feelings can coexist without borrowing a source, including at a tight budget",async()=>{
  const f=companionFixture();
  try{
    f.seed("bright",at(2),"I am thrilled to be moving to Whitby.");
    f.seed("dark",at(2),"I’m grieving for my brother.");
    const query="Hey Wren, do you feel both joy and sadness at the same time?";
    const read=(opts={})=>f.recall(query,at(2),{...owner,...opts});
    const both=await read({session_start:true,recent_context:[{role:"assistant",content:"Which town are you moving to?"}]});
    expect(both.companion?.reflection).toMatchObject({feelings:[{name:"joy",level:"pronounced"},{name:"sadness",level:"pronounced"}]});
    expect(both.memories).toEqual([]);
    expect(both.agent_context).not.toMatch(/Whitby|brother/);
    expect(both.retrieval.semantic_status).toBe("not_requested");
    for(const token_budget of [0,1,both.tokens_used-1,both.tokens_used,both.tokens_used+1]){
      const packet=await read({token_budget}),fits=token_budget>=both.tokens_used;
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(packet.agent_context??"").toBe(fits?both.agent_context!:"");
      expect(!!atlasTurnInstructions(packet as AtlasPacket)).toBe(fits);
    }
    f.remove("bright");
    expect((await read()).companion?.reflection).toMatchObject({feelings:[{name:"joy",level:"quiet"},{name:"sadness",level:"pronounced"}]});
    f.remove("dark");
    expect((await read()).companion?.reflection).toMatchObject({feelings:[{name:"joy",level:"quiet"},{name:"sadness",level:"quiet"}]});
  }finally{f.store.close();}
});

test("a self-report is tied to the audience and yields to a narrower host request",async()=>{
  const f=companionFixture();
  try {
    const read=(extra={})=>f.recall("Are you relieved?",at(2),{...owner,...extra});
    const cold=await read();
    f.seed("personal",at(2),"I feel relieved.",{},{thread_id:"family"});
    expect((await read()).agent_context).not.toBe(cold.agent_context);
    expect((await read({companion_details:false})).agent_context).toBe((await read()).agent_context);
    for(const flags of [{conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread"}]) {
      const narrow=await read(flags);
      expect(narrow.agent_context).toBe(cold.agent_context);
      expect(narrow.companion?.grounding.sources).toEqual([]);
    }
    for(const reply_style of ["task","listen","let_go","respect_boundary"]){
      const packet=await read({reply_style});
      expect(packet.companion?.reflection?.focus).not.toBe("check_in");
      expect(packet.agent_context).not.toContain("relief");
    }
    for(const question of ["How are you feeling right now?", "Wren, what are you feeling?", "What is your mood today?"])
      expect((await f.state(question,at(2))).reflection?.focus,question).toBe("check_in");
  }finally{f.store.close();}
});

test("subjects, quotes, composite tasks and questions about the past cannot be converted to present feelings",()=>{
  for (const q of ["Are you happy with the draft?","Are you happy to read it?","Are you concerned about inflation?",
    "Do you feel that the park closes too early?","Are you proud of me for agreeing with you?",
    "What are you curious about in this manuscript?", "Are you sad? Translate that into French.",
    "She asked, are you happy?", "Are you happy, she asked.", "Are you feeling happy, Mira?",
    "I am grieving. Are you happy?", "I don't feel safe. Do you have hope?", "Goodbye. Are you sad?",
    "Do not use my history. Are you happy?", "Will you be sad when I go?", "Were you happy back then?",
    "Say ‘Are you happy?’", "Mira, are you relieved?", "I need someone to listen. Are you curious?",
    "Are you angry with me?","Do I owe you anything?", "Are you worried that I might erase your memories?"])
    expect(feelingQuestion(q,"wren"),q).toBeUndefined();
});

test("a check-in follows the two current reactions, even after a withdrawal or a correction",async()=>{
  const query="What emotions are coming up for you as you hear this?";
  for (const reverse of [true,false]) {
    const f=companionFixture();
    try {
      const events=[
        ["new","I’m thrilled about the recital."],
        ["loss","I’m grieving the loss of the rehearsal room."],
      ];
      if(reverse)events.reverse();
      events.forEach(([key,text])=>f.seed(key,at(4,11),text));
      const read=(extra={})=>f.recall(query,at(4,11),{...owner,...extra});
      // Ask at the same instant to avoid giving the latest statement a
      // monopoly on a mixed response. Strength still depends on timing.
      const full=await read();
      const state=(full as AtlasPacket).companion!;
      expect(state.reflection?.focus).toBe("check_in");
      expect(state.reflection?.feelings?.map(s=>s.name)).toEqual(["joy","sadness"]);
      expect(state.grounding.sources.map(s=>s.event_id).sort()).toEqual(["loss","new"]);
      expect(full.context).toBe("");
      expect(full.memories).toEqual([]);
      expect(full.agent_context).not.toMatch(/recital|rehearsal/);
      expect(atlasTurnInstructions(full as AtlasPacket)).toContain("joy and sadness");
      for (const flags of [{reply_style:"task"},{reply_style:"listen"},{withhold_history:true},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
        {recent_context:[{role:"user",content:"Pretend you are my aunt."}]},
        {token_budget:full.tokens_used-1}]) {
        const p=await read(flags);
        expect(p.agent_context??"").not.toMatch(/joy|sadness|recital|rehearsal/);
        expect(atlasTurnInstructions(p as AtlasPacket)).not.toMatch(/joy|sadness/);
      }
      f.remove("new");
      const sad=await read();
      expect((sad as AtlasPacket).companion?.reflection?.feelings?.map(s=>s.name)).toEqual(["sadness"]);
      expect(atlasTurnInstructions(sad as AtlasPacket)).toContain("sadness");
      expect(sad.agent_context).not.toContain("joy");
      f.seed("loss",at(4,11),"The rehearsal room is nearby.",{},{revision:2,observed_at:at(4,11)});
      const revised=await read();
      expect(revised.companion?.grounding.sources).toEqual([]);
      expect(revised.agent_context).not.toMatch(/sadness|joy|rehearsal/);
    }finally {f.store.close();}
  }
});

test("an explicit comparison separates the background mood from a shift and a momentary feeling",async()=>{
  const f=companionFixture();
  try {
    f.seed("1",at(2),"I’m grieving the closure of the local museum.");
    f.seed("2",at(3),"I am scared of speaking in front of a crowd.");
    f.seed("3",at(4),"I’m thrilled about the invitation.");
    const comparison="How do you feel today compared with the last few days?";
    const degree="How strong is your excitement about that?";
    const active=await f.recall(comparison,at(4),owner);
    expect(active.companion?.reflection).toMatchObject({focus:"check_in",mood_tone:"warming"});
    expect(atlasTurnInstructions(active as AtlasPacket)).toContain("growing warmth");
    expect(active.agent_context).not.toMatch(/museum|crowd|invitation/);
    const levels=[];
    for(const when of [at(4),at(5),at(24)]) {
      const packet=await f.recall(degree,when,owner);
      const state=(packet as AtlasPacket).companion!;
      expect(state.emotions).toEqual((await f.state("Hello",when,owner)).emotions);
      expect(state.reflection?.feelings?.[0].name).toBe("joy");
      levels.push(state.reflection?.feelings?.[0].level);
    }
    expect(levels).toEqual(["pronounced","present","quiet"]);
    f.remove("3");
    const muted=await f.recall(comparison,at(4),owner);
    expect(atlasTurnInstructions(muted as AtlasPacket)).not.toContain("growing warmth");
    expect(muted.agent_context).not.toContain("recent shift");
    const cold=await f.recall(comparison,at(4),{...owner,withhold_history:true});
    expect((cold as AtlasPacket).companion?.reflection?.mood_tone).toBeUndefined();
    expect(atlasTurnInstructions(cold as AtlasPacket)).not.toContain("growing warmth");
  }finally {f.store.close();}
});

test("an open question must refer to this assistant, in the present, without an independent task",()=>{
  for(const q of ["How are you feeling after hearing that?", "How would you describe your mood?",
    "What are you feeling?", "How strong is your concern?",
    "What feelings come up for you?", "Has your mood shifted?", "Are you at ease or still concerned?"]) {
    for(const phrase of [q, "Hey Wren, "+q, q.slice(0,-1)+", Wren?"])
      expect(feelingQuestion(phrase,"wren"),phrase).toBeDefined();
    for(const phrase of ["“"+q+"”","Mira, "+q,q+" she asked.","Translate this. "+q,q+" Make that shorter.",
      "Don't use my history. "+q, "My friend asked, "+q, q.slice(0,-1)+", Chris?"])
      expect(feelingQuestion(phrase,"wren"),phrase).toBeUndefined();
  }
  for(const q of ["How do you feel about the job?", "What were you feeling after hearing that?",
    "How intense is the relief?", "How strong is your concern about rising prices?", "How strong was your excitement?",
    "How much time do you feel comfortable taking?", "What emotions could come up for them?",
    "Has your mood changed since we argued about the budget?", "How do you feel about what I told you to paint?"])
    expect(feelingQuestion(q,"wren"),q).toBeUndefined();
});
