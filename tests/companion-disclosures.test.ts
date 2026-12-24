import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readExperience, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

type Story = ReturnType<typeof companionFixture>;
const time = (minute:number) => new Date(Date.UTC(2026, 0, 3, 12, minute)).toISOString();

// Explicitly authored decisions exercise validation, storage and projection.
function save(f:Story, id:string, minute:number, text:string) {
  const {decision,e} = f.seed(id,time(minute),text);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  expect(companionEpisodeAllowed(decision,e)).toBe(true);
}

test("a later check-in can hold relief and longing together without inferring bereavement or a bond", async()=>{
  const f = companionFixture();
  try {
    save(f,"homecoming",0,"I’m relieved, but I miss her.");
    for (let i=1;i<=48;i++) save(f,"visit-"+i,i,"I'm curious about exhibit "+i+".");
    const next = await f.recall("How are you?",at(4));
    const state = next.companion!;
    expect(state.mood.overlap).toBeGreaterThan(0.18);
    expect(state.emotions.relief).toBeGreaterThan(0);
    expect(state.emotions.empathy).toBeGreaterThan(0.35);
    expect(state.emotions.concern).toBeGreaterThan(0);
    expect(state.relationship.trust).toBe(0.5);
    expect(state.emotions.love).toBe(0);
    expect(state.emotions.sadness).toBe(0);
    expect(state.finitude.awareness).toBe(0.26);
    expect(next.agent_context).toMatch(/warmth and concern/);
    expect(next.agent_context).not.toMatch(/grief|death|miss her/);
    expect((await f.state("How are you?",at(24))).mood.overlap).toBe(0);
    f.remove("homecoming");
    const erased = await f.state("How are you?",at(4));
    expect(erased.mood.overlap).toBe(0);
    expect(erased.emotions.concern).toBe(0);
  } finally { f.store.close(); }
});

test("past disclosures are available on a named request, with the right speaker and tense",async()=>{
  const f = companionFixture();
  const signals = async(query:string)=>(await f.state(query,at(5))).reflection?.observations.map(o=>[o.source.event_id,o.signals.toSorted()]);
  try {
    save(f,"test",0,"I was terrified before my driving test but relieved after my driving test.");
    save(f,"concert",1,"I remember feeling excited and nervous about my first recital.");
    save(f,"award",2,"I felt really proud about my award and my brother was sad about his audition.");
    const present = await f.state("How are you?",time(3));
    expect(present.grounding.independent_experiences).toBe(0);
    expect(present.relationship.days_with_evidence).toBe(0);
    expect(present.emotions.concern).toBe(0);
    expect(present.emotions.relief).toBe(0);
    for (let i=3;i<=98;i++) save(f,"tour-"+i,i,"I'm curious about exhibit "+i+".");
    expect(await signals("How did I feel before my driving test?")).toEqual([["test",["anxiety"]]]);
    expect(await signals("How did I feel after my driving test?")).toEqual([["test",["relief"]]]);
    expect(await signals("How did I feel during my driving test?")).toEqual([]);
    expect(await signals("How did I feel about my first recital?")).toEqual([["concert",["anxiety","joy"]]]);
    expect(await signals("How did I feel about my award?")).toEqual([["award",["pride"]]]);
    expect(await signals("How did I feel about his audition?")).toEqual([]);
    f.remove("test");
    expect(await signals("How did I feel before my driving test?")).toEqual([]);
  } finally { f.store.close(); }
});

test("an addressed assertion is distinct from a conditional, quotation, question or someone else's words",async()=>{
  const f = companionFixture();
  try {
    const lines=[
      "I love you, Dad.", "I trust you, she told me.", "I love you, Iris whispered.",
      "I forgive you on condition that you apologize.", "I trust you if you can keep a secret.",
      "I trust you. He sent me that.", "I love you. That was her line.",
      "I love you?", "The script says: I love you.", "“I trust you.”",
      "I felt terrified about my audition, said the nurse.", "I was proud of my robot, just kidding.",
    ];
    for (const [i,line] of lines.entries()) {
      // Prior rows may predate a write check. Read-time checks must hold too.
      const {e,decision}=f.seed("example-"+i,time(i),line);
      expect(companionEpisodeAllowed(decision,e)).toBe(false);
    }
    const state=await f.state("How are you?",at(4));
    expect(state.grounding.independent_experiences).toBe(0);
    expect(state.relationship.trust).toBe(0.5);
    save(f,"direct",40,"I trust you, Wren.");
    expect((await f.state("How are you?",at(4))).relationship.trust).toBeGreaterThan(0.5);
  } finally { f.store.close(); }
});

test("a clipped sentence cannot hide a later attribution or borrow a different affirmation",async()=>{
  const f=companionFixture();
  try {
    save(f,"breach",0,"You broke my trust.");
    for (const [i,ending] of [
      "\nI was only quoting her.", "Translate that into German.", "But only if you apologize.",
      "That was a joke.", "I said that to my brother.", "Can you proofread that?",
    ].entries()) {
      const {decision,e}=f.seed("detached-"+i,time(i+1),"I forgive you. "+ending,{object:"I forgive you."});
      expect(companionEpisodeAllowed(decision,e)).toBe(false);
    }
    expect((await f.state("How are we doing?",at(4))).relationship.repair).toBe("unresolved");
    const first="I trust you.", last="I trust you with the garden.";
    const source=first+" I was quoting Mom. "+last;
    const {decision,e}=f.seed("distinct",time(9),source,{object:last});
    expect(companionEpisodeAllowed({...decision,object:first},e)).toBe(false);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    const separate=f.seed("own",time(10),first+" Could you translate that invitation?",{object:first});
    expect(companionEpisodeAllowed(separate.decision,separate.e)).toBe(true);
  } finally { f.store.close(); }
});

test("missing someone needs an explicit speaker and personal object",()=>{
  for (const text of ["I miss them.", "I still miss my little sister.", "I'm missing Dad tonight.",
    "I miss my mother’s voice.", "I miss hearing her laugh.", "I miss having my parents here.",
    "I really miss him so much.", "I've been missing my dog.", "I'm relieved but miss her."])
    expect(readExperience(text,"user","wren").cues).toContain("longing");
  for (const text of ["I don't miss her.", "He misses my sister.", "I miss my sister's flight.",
    "I miss her point.", "I'm missing my mother's ring.", "I miss my deadline.", "If I miss her, I'll call."])
    expect(readExperience(text,"user","wren").cues).toEqual([]);
});

test("first-person idioms preserve time, topic and attribution without expanding trust",async()=>{
  const f=companionFixture();
  try {
    save(f,"concert",0,"I was on top of the world after my recital but on edge before my interview.");
    save(f,"move",1,"I felt quite homesick during my semester abroad.");
    const ask=async(query:string)=>(await f.state(query,at(4))).reflection?.observations.map(o=>o.signals);
    expect(await ask("How did I feel after my recital?")).toEqual([["joy"]]);
    expect(await ask("How did I feel before my interview?")).toEqual([["anxiety"]]);
    expect(await ask("How did I feel during my semester abroad?")).toEqual([["longing"]]);
    expect((await f.state("How are you?",at(4))).grounding.independent_experiences).toBe(0);
    save(f,"update",2,"I'm feeling pretty lonely today.");
    expect((await f.state("How are you?",at(4))).emotions.concern).toBeGreaterThan(0);
    for(const line of ["I’m kind of close to you.", "I was frightened, I was only joking.",
      "I’m pleased to help.", "She was seething.", "I was in a panic room."])
      expect(readExperience(line,"user","wren")).toMatchObject({cues:[],reported:[]});
  } finally { f.store.close(); }
});

test("the current turn can hold longing and relief without inferring permanent loss",async()=>{
  const f=companionFixture();
  try {
    const live="I'm relieved but I still miss him.";
    expect(responseTurn(live)).toMatchObject({contrasting:true});
    const state=await f.state(live);
    expect(state.emotions.empathy).toBeGreaterThan(0.35);
    expect(state.emotions.relief).toBeGreaterThan(0);
    expect(state.finitude.awareness).toBe(0.26);
    expect(state.emotions.sadness).toBe(0);
    for(const text of ["If I miss him, I'll call.", "I miss her, she told me.", "She said “I miss him”.",
      "I miss her point.", "I still miss my mother's ring.", "I miss her, said Dad."])
      expect(responseTurn(text).cues,text).not.toContain("longing");
    expect((await f.state("How are you?")).emotions.concern).toBe(0);
  } finally {f.store.close();}
});

test("a setting before a disclosure stays with that feeling across sessions",async()=>{
  const f=companionFixture();
  try {
    save(f,"flowers",1,"When I laid the flowers, I felt grief and gratitude.");
    save(f,"candles",2,"After the vigil, I felt gratitude but was worried before the train ride.");
    const read=async (topic:string,flags={})=>(await f.state("Do you remember how I felt "+topic+"?",at(10),
      {thread_id:"later",unverified_speaker:false,...flags})).reflection?.observations.map(o=>[o.source.event_id,o.signals.toSorted()]);
    expect(await read("when I laid the flowers")).toEqual([["flowers",["gratitude","grief"]]]);
    expect(await read("after the vigil")).toEqual([["candles",["gratitude"]]]);
    expect(await read("before the train ride")).toEqual([["candles",["anxiety"]]]);
    expect(await read("after the vigil",{conversation_scope:"thread"})).toEqual([]);
    expect((await f.state("Hello",time(3))).grounding.independent_experiences).toBe(0);
    f.remove("candles");
    expect(await read("after the vigil")).toEqual([]);
  } finally {f.store.close()}
});

test("a repeated verb can change the reported feeling, a denial or another speaker cannot supply it",async()=>{
  const f=companionFixture();
  try {
    save(f,"before",1,"I felt fear before the reunion, not after the reunion.");
    save(f,"other",2,"I was sad before the vote but Nora got angry after the reunion.");
    save(f,"ambiguous",3,"I was relieved when Charlie was safe and felt worried after the reunion.");
    save(f,"own",4,"I was grateful during the reunion but felt anger after the reunion.");
    const read=async (when:string)=>(await f.state("How did I feel "+when+" the reunion?")).reflection?.observations.map(o=>o.signals);
    expect(await read("before")).toEqual([["anxiety"]]);
    expect(await read("during")).toEqual([["gratitude"]]);
    expect(await read("after")).toEqual([["anger"]]);
    f.remove("own");
    expect(await read("after")).toEqual([]);
  } finally {f.store.close()}
});

test("a following correction can disown a feeling even when the proposed passage stops early",()=>{
  const object="I felt angry after the recital.";
  const claim={kind:"episode" as const,subject:"Speaker",scope:"agent:wren",predicate:"shared_experience",object};
  const accepts=(content:string)=>companionEpisodeAllowed(claim,{content,agent_id:"wren",author_id:"alex",role:"user"});
  expect(accepts(object+" That was how my brother felt, not me.")).toBe(false);
  expect(accepts(object+" That was how my brother felt too.")).toBe(true);
  expect(accepts(object+" That was my brother’s idea, not mine.")).toBe(true);
  expect(readExperience("I felt grief counseling helped.","user","wren").reported).toEqual([]);
});
