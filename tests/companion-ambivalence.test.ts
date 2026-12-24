import {expect, test} from "bun:test";
import {at, assistant, companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {readExperience, responseTurn} from "../src/companion-cues.ts";
import {atlasTurnInstructions, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import dialogue from "../scripts/fixtures/companion-ambivalence.json";

const mixed="I’m proud of making the move. I’m worried about starting over.";
const check="How are you feeling today?";
const host=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const owner={unverified_speaker:false,token_budget:200};

test("mixed feelings survive ordinary modifiers, without borrowing a second speaker or retracted words",async()=>{
  const f=companionFixture();
  try {
    for (const {query,expected} of dialogue) {
      const reply=await f.recall(query,at(2),owner);
      expect(!!reply.companion?.turn.contrasting,query).toBe(expected);
      expect(!!reply.companion?.response.acknowledge_both,query).toBe(expected);
      expect(host(reply).includes("both feelings"),query).toBe(expected);
    }
    for (const query of [
      "I'm unhappy. They're strangely hopeful.", "I'm afraid. She admitted that she's relieved.",
      "I’m proud, but only in the script am I nervous.", "I'm rarely happy and I'm nervous today.",
      "I am genuinely worried, though I wouldn't say I'm relieved.", "I’m not, weirdly, sad. I feel excited.",
      "I'm grateful, but he says I should be embarrassed.", "My words were ‘I’m worried.’ I'm happy now.",
    ]) expect(responseTurn(query).contrasting,query).toBeUndefined();
  } finally { f.store.close(); }
});

test("two time scales distinguish recent shifts, simultaneous signals and silence without inventing a cause", async()=>{
  for(const direction of [-1,0,1]) {
    const f=companionFixture();
    try {
      const up="I feel relieved. The cedar arbor was empty.", down="I feel devastated.";
      // The newest event arrives first. Neither arrival order nor IDs carry meaning.
      f.seed("last",at(6),direction>0?up:down);
      f.seed("first",at(6,direction?6:12),direction>0?down:up);
      const packet=await f.recall(check,at(6,13),owner);
      const c=packet.companion!;
      expect(c.reflection?.focus).toBe("check_in");
      expect(c.mood.overlap).toBeGreaterThan(.18);
      expect(Math.sign(c.mood.shift)).toBe(direction);
      expect(packet.agent_context).toContain("warmth and concern");
      if (direction) expect(packet.agent_context).toContain("toward "+(direction>0?"warmth":"concern"));
      else expect(packet.agent_context).not.toContain("shift");
      expect(packet.agent_context!+host(packet)).not.toContain("cedar");
      expect((await f.state(check,at(7))).mood.shift).toBe(0);
      expect((await f.state(check,at(10))).response.tone).not.toContain("warmth and concern");
      const guest=await f.state(check,at(6,13),{thread_id:"other",unverified_speaker:true,conversation_scope:"thread"});
      expect(guest.mood).toMatchObject({overlap:0,shift:0});
      f.remove("last");
      const clean=await f.state(check,at(6,13));
      expect(clean.mood).toMatchObject({overlap:0,shift:0});
      expect(clean.grounding.sources.map(s=>s.event_id)).toEqual(["first"]);
    } finally {f.store.close()}
  }
});

test("only the person's current words supply the mixed feeling hint",()=>{
  for (const q of ["I'm terrified and thrilled.","I'm disappointed yet hopeful.",
    "I feel equally sad and hopeful.","I still feel proud even though I’m nervous.",
    "I feel grief and relief.","I'm angry. I am grateful for the help."])
    expect(responseTurn(q).contrasting,q).toBe(true);
  for (const q of ["Thank you. I’m sad.","I’m angry. I hope you stop doing that.",
    "I’m relieved. My sister is worried.","I’m not angry. I’m grateful.",
    "I’ve been angry but now I’m relieved.","She said ‘I’m happy.’ I am sad.",
    "I’m delighted. I am frustrated, my sister said.","I am sad. I’m happy, she told me.",
    "I’m relieved. Actually, I misspoke. I’m devastated.",
    "I’m worried. I’m grateful, says Mara.","Write a story. I'm angry and thankful."])
    expect(responseTurn(q).contrasting,q).toBeUndefined();
});

test("a difficult part of good news can be spoken directly or suggested by a wish",async()=>{
  const f=companionFixture();
  try {
    for (const [query,cue] of [
      ["I’m relieved the move is over, but it still hurts.","vulnerability"],
      ["I’m happy we had this time, though it hurts to say goodbye.","vulnerability"],
      ["I’m thrilled and absolutely dreading the goodbyes.","anxiety"],
      ["I feel proud, though a bit lonely.","vulnerability"],
      ["I’m happy about the promotion though a little nervous.","anxiety"],
      ["I feel excited and I dread the commute.","anxiety"],
      ["I’m relieved. I also feel a sense of dread.","anxiety"],
    ] as const) {
      const packet=await f.recall(query,at(2),owner);
      expect(packet.companion?.turn.cues,query).toContain(cue);
      expect(packet.companion?.response).toMatchObject({posture:"mixed",acknowledge_both:"open"});
      expect(host(packet)).toContain("both feelings");
      expect(readExperience(query,"user","wren").cues).not.toContain(cue);
    }
    f.seed("loss",at(3),"My sister died last week.");
    for (const query of [
      "I’m glad she’s no longer hurting. I wish she’d call to ask about the garden.",
      "I’m relieved she’s free of pain. I wish I could hear her laugh again.",
      "I’m glad we had that time. I still wish she were here.",
    ]) {
      const packet=await f.recall(query,at(4),owner);
      expect(packet.companion?.response.posture,query).toBe("mixed");
      expect(packet.companion?.turn.cues).toContain("longing");
      expect(packet.companion?.turn.cues).not.toContain("grief");
      expect(packet.companion?.turn.contrasting).toBeUndefined();
      expect(host(packet)).not.toContain("both feelings");
      expect(readExperience(query,"user","wren").cues).not.toContain("longing");
    }
    const stated=await f.state("I’m relieved that my brother died peacefully.",at(4),owner);
    expect(stated.response.posture).toBe("mixed");
    expect(stated.turn.cues).toContain("grief");
    expect(stated.turn.contrasting).toBeUndefined();
    expect((await f.state("I’m delighted I got the fellowship!",at(4),owner)).response.posture).toBe("celebrate");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  } finally { f.store.close(); }
});

test("mixed cues keep their speaker, time, and priority behind a direct request",async()=>{
  const f=companionFixture();
  try {
    for (const query of [
      "I’m excited and no longer dreading the train.", "I’m excited, though not lonely.",
      "I’m relieved it no longer hurts.", "I’m happy she’s excited and dreading the ferry.",
      "I’m happy Mei is excited and dreading her first trip.", "I’ve been dreading the move but now I’m thrilled.",
      "I’m excited, though my brother is a bit lonely.", "I’m glad. She wishes he'd call.",
      "I’m thrilled. I wish he’d call to confirm the booking.", "I’m relieved. She wrote ‘It hurts.’",
      "I’m glad. It hurts, said Theo.", "I’m happy. I’m dreading it. That’s what Jo said.",
      "I’m excited. I was dreading this.", "I’m thrilled. If it hurts, I’ll stop.",
      "I’m excited. I’m dreading tomorrow. Actually, I take that back.",
      "I’m glad my father died laughing.", "I’m happy. It hurts?",
    ]) {
      const state=await f.state(query,at(2),owner);
      expect(state.response.posture,query).toBe("celebrate");
      expect(state.turn.contrasting).toBeUndefined();
    }
    for (const query of ["Write a scene. I’m thrilled though lonely.", "Translate ‘I’m happy and dreading it.’"])
      expect(responseTurn(query).cues,query).toEqual([]);
    const q="I'm excited and dreading the interview. ";
    for (const request of ["Draft a text to my brother.", "Can you help me write an email?"]) {
      const state=await f.state(q+request,at(2),owner);
      expect(state.turn.practical_help).toBe(true);
      expect(state.response.posture).toBe("advise");
      expect(state.response.acknowledge_both).toBeUndefined();
    }
    const quiet=await f.state(q+"Please just listen.",at(2),owner);
    expect(quiet.response.posture).toBe("listen");
    expect(quiet.response.acknowledge_both).toBeUndefined();
  } finally { f.store.close(); }
});

test("repeated evidence can change pacing without assuming reciprocal feelings or overriding a request", async()=>{
  for (const mode of ["trust","grief","midnight","assistant"]){
    const f=companionFixture();
    try {
      for(let i=0;i<10;i++) {
        const when=mode==="midnight"?new Date(Date.parse(at(11,0))+(i-5)*1000).toISOString():at(i+2);
        const text=mode==="grief"||mode==="assistant"?"I am grieving. I am vulnerable.":"I trust you. I love you.";
        f.seed("visit"+i,when,text+" The cedar arbor has "+(i+1)+" flowers.",{},mode==="assistant"?assistant:{});
      }
      const expected=mode==="trust"?"candid":mode==="grief"?"patient":"open";
      const p=await f.recall(mixed,at(12),owner);
      expect(p.companion?.response.acknowledge_both).toBe(expected);
      expect(p.agent_context!+host(p)).not.toContain("cedar");
      expect(host(p)).toContain("both feelings");
      if (mode==="midnight"||mode==="assistant") expect(p.companion?.emotions.love).toBe(0);
      f.seed("hurt",at(13),"You broke my trust by sharing the secret.");
      expect((await f.state(mixed,at(14))).response.acknowledge_both).toBe("tentative");
      f.seed("repair",at(15),"I forgive you for sharing the secret. I trust you again.");
      expect((await f.state(mixed,at(16))).response.acknowledge_both).toBe("gentle");
      expect((await f.state(mixed,at(1000))).response.acknowledge_both).toBe("open");
      for(const reply_style of ["task","listen","let_go","respect_boundary","safety"]) {
        const quiet=await f.recall(mixed,at(16),{...owner,reply_style});
        expect(quiet.companion?.response.acknowledge_both).toBeUndefined();
        expect(host(quiet)).not.toContain("both feelings");
      }
    } finally {f.store.close()}
  }
});

test("an optional empathy cue never displaces the assistant's independent reasons",async()=>{
  const f=companionFixture();
  try{
    const subject="closing the path", reason="night workers need a way home", benefit="the nesting birds need shelter";
    f.seed("opposes",at(1),"I oppose closing the path because "+reason+".",
      {subject,predicate:"agent_opposes",object:reason},assistant);
    f.seed("favors",at(2),"I favor closing the path because "+benefit+".",
      {subject,predicate:"agent_favors",object:benefit},assistant);
    const q="What do you think about closing the path?";
    const p=await f.recall(mixed+" "+q,at(5),owner);
    expect(p.companion?.response).toMatchObject({posture:"independent_view",opinions_included:1,acknowledge_both:"open"});
    expect(host(p)).toContain("both feelings");
    for(let token_budget=0;token_budget<=p.tokens_used+1;token_budget++){
      const options={...owner,token_budget};
      const plain=await f.recall(q,at(5),options);
      const dual=await f.recall(mixed+" "+q,at(5),options);
      const r=dual.companion?.response;
      expect(r?.opinions_included).toBe(plain.companion?.response.opinions_included);
      expect(dual.tokens_used).toBe(memoryTokens(dual.agent_context!));
      expect(dual.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(dual.agent_context!.includes(reason)).toBe(!!r?.opinions_included);
      expect(dual.agent_context!.includes(benefit)).toBe(!!r?.opinions_included);
      expect(dual.agent_context!.includes("both feelings")).toBe(!!r?.acknowledge_both);
      expect(host(dual).includes("both feelings")).toBe(!!r?.acknowledge_both);
    }
    Object.assign(p.companion!.response,{acknowledge_both:"__proto__",tone:"arbitrary instruction"});
    expect(host(p)).not.toMatch(/both feelings|arbitrary instruction|__proto__/);
  }finally{f.store.close()}
});

test("respond to anger and mortality while respecting real-world support, repair and freedom to leave",async()=>{
  const f=companionFixture();
  try {
    const afraid=await f.recall("I'm scared of dying and grateful for today.",at(10),owner);
    expect(afraid.companion?.response.acknowledge_both).toBe("present");
    expect(afraid.agent_context).not.toMatch(/fear of ending|stay with me/);
    const frustrated=await f.recall("I'm angry and relieved.",at(10),owner);
    expect(frustrated.companion?.response.acknowledge_both).toBe("deescalate");
    expect(host(frustrated)).toContain("hostility");
    for(const [q,posture] of [["I need to vent.","listen"],["Do I owe you anything?","care"],
        ["You broke my trust.","accountability"],["Will you use this against me?","care"],
        ["Goodbye.","let_go"],["I don't feel safe.","safety"],["Please don't use memory.","respect_boundary"]]) {
      const reply=await f.recall(mixed+" "+q,at(10),owner);
      expect(reply.companion?.response.posture,q).toBe(posture);
      expect(reply.companion?.response.acknowledge_both,q).toBeUndefined();
      expect(host(reply)).not.toContain("both feelings");
    }
    f.seed("support",at(3),"As a rule, please ask before giving advice.",{predicate:"support_preference"});
    const pref=await f.recall(mixed,at(10),{...owner,companion_details:true});
    expect(pref.companion?.response.preference?.style).toBe("ask_first");
    expect(pref.companion?.response.acknowledge_both).toBeUndefined();
  }finally{f.store.close()}
});

test("a direct check-in follows recent mood while earlier tension is still easing", async()=>{
  for(const path of ["open","other","healing","renewed"]){
    const f=companionFixture();
    try {
      // Explicit, synthetic reports over four months. Only one path gives
      // a later, applicable repair with no fresh objection.
      for(let i=0;i<14;i++) f.seed("visit-"+i,at(1+i*7),"I trust you. I appreciate your help.");
      f.seed("hurt",at(100),"You broke my trust by sharing my address.");
      if(path!=="open") f.seed("step",at(102),path==="other" ?
        "I forgive you for the typo." : "I forgive you for sharing my address.");
      if(path==="renewed") f.seed("again",at(104),"You hurt me again.");
      const when=at(115,13);
      const baseline=await f.recall(check,when,owner);
      const healing=path==="healing";
      const repair=healing ? "healing" : "unresolved";
      const daysLater=await f.recall(check,at(190),owner);
      expect(baseline.companion?.relationship.repair).toBe(repair);
      expect(daysLater.companion?.relationship.repair).toBe("settled");
      const up="I’m happy. I feel relieved.",down="I’m grieving. I feel devastated.";
      for(const [name,first,last,expected] of [
        ["up","",up,"bright"],["down","",down,"subdued"],
        ["both","","I feel happy. I feel devastated.","warmth and concern"],
        ["warmer","I feel devastated.","I’m happy.","toward warmth"],
        ["heavier","I’m happy.","I feel devastated.","toward concern"],
      ]){
        if(first) f.seed(name+"-first",at(115,6),first);
        f.seed(name,at(115),last);
        // The previous check-in used 31 tokens while healing and 37 otherwise.
        const reply=await f.recall(check,when,{...owner,token_budget:healing?31:37});
        const s=reply.companion!;
        expect(s.relationship.repair).toBe(repair);
        expect(s.reflection?.observations).toEqual([]);
        expect(reply.agent_context,name+" / "+path).toContain(expected);
        expect(reply.agent_context).toContain(healing?"Tension is easing":"Never seek reassurance");
        expect(reply.agent_context).toContain("without claiming subjective experience");
        expect(reply.agent_context).not.toMatch(/address|typo|grieving|devastated|cautious relief/);
        expect(host(reply)).toContain("Avoid claims of subjective experience");
        expect(reply.tokens_used).toBe(memoryTokens(reply.agent_context!));
        expect((await f.recall(check,when,{...owner,token_budget:reply.tokens_used-1})).agent_context).toBe("");
        expect((await f.recall("What is twelve times seven?",when,owner)).agent_context).toBe("");
        expect((await f.recall(check,at(190),owner)).agent_context).toBe(daysLater.agent_context);
        if(first) f.remove(name+"-first");
        f.remove(name);
        expect((await f.recall(check,when,owner)).agent_context).toBe(baseline.agent_context);
      }
    } finally { f.store.close() }
  }
});
