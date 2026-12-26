import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const ask="When I feel overwhelmed, please ";
const mood="I'm overwhelmed by the paperwork. ";
const question="What's a transit permit?";
const episode={predicate:"support_preference"};

test("a definition after a personal disclosure needs no facts from the owner's history",async()=>{
  const f=companionFixture();
  try {
    f.seed("record",at(1),"My transit permit is in the red box.",
      {kind:"assertion",subject:"Transit permit",predicate:"location",object:"in the red box"});
    const read=(q:string,extra={})=>f.recall(q,at(6),{...owner,...extra});
    for (const saved of [false,true]) {
      if (saved) f.seed("request",at(2),ask+"keep your replies short.",episode);
      const p=await read(mood+question);
      expect(p.memories).toEqual([]);
      expect(p.context).not.toContain("red box");
      expect(p.agent_context).not.toContain("red box");
      expect(p.companion?.response.preference?.style).toBe(saved?"brief":undefined);
      expect(atlasTurnInstructions(p as AtlasPacket)).toMatch(/answer.*directly/i);
      const historical=await read(mood+"Where did I put my transit permit?");
      expect(historical.context).toContain("red box");
      expect(historical.companion?.response.preference).toBeUndefined();
    }
    for (const extra of [{withhold_history:true},{companion_details:false},{token_budget:1},{reply_style:"task"},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"other"},
      {recent_context:[{role:"user",content:"I'm rehearsing my next line."}]}])
      expect((await read(mood+question,extra)).companion?.response.preference).toBeUndefined();
    f.remove("request");
    expect((await read(mood+question)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("an owner asking a direct question can keep a preference about how the answer is worded",async()=>{
  for (const [words,style,guide] of [
    ["keep your replies short","brief",/short sentences/],["be brief and gentle","brief_gentle",/gentle tone/],
    ["use plain language","plain",/plain words/],["avoid jokes","no_jokes",/jokes and teasing/],
    ["avoid pet names","no_pet_names",/without pet names/],
  ] as const) {
    const f=companionFixture();
    try {
      const source=ask+words+".";
      f.seed("request",at(1),source,episode);
      for(const q of [mood+question,"I feel overwhelmed. What does probate mean?",
        "I'm overwhelmed. How does an induction motor work?", "I'm overwhelmed. Can you explain evaporation?"]) {
        const p=await f.recall(q,at(6),owner);
        expect(p.companion?.response.preference,q+" | "+style).toMatchObject({style,source:{event_id:"request",role:"user"}});
        expect(p.agent_context).not.toContain(source);
        expect(atlasTurnInstructions(p as AtlasPacket)).toMatch(guide);
      }
    } finally {f.store.close()}
  }
  for(const action of ["give me practical advice","just listen","encourage me","ask me before offering advice"]) {
    const f=companionFixture();
    try {
      f.seed("request",at(1),ask+action+".",episode);
      expect((await f.state(mood+question,at(6),owner)).response.preference,action).toBeUndefined();
      expect((await f.state(mood.trim(),at(6),owner)).response.preference?.source.event_id,action).toBe("request");
    } finally {f.store.close()}
  }
});

test("a second question, an attributed line or a different request cannot use a past format here",async()=>{
  const f=companionFixture();
  try {
    f.seed("request",at(1),ask+"keep your replies short.",episode);
    for (const q of [
      "Am I overwhelmed? "+question,"I'm overwhelmed? "+question,"My friend feels overwhelmed. "+question,
      "I’m overwhelmed. She asked me to ask. "+question, "If I feel overwhelmed. "+question,
      mood+"What is my transit permit number?",mood+"What did you say a transit permit was?",
      mood+"What's your plan?",mood+"How does that work?",mood+"Can you explain my options?",
      mood+"Can you explain what I asked for?",mood+"What should I do?",mood+"How do I get a transit permit?",
      mood+"Can you explain permits in detail?",mood+question+" Please take your time.",
      mood+question+" What about a visa?",mood+question+" That's her question.",
      mood+"I’m fine now. "+question, mood+"Just listen.",mood+"Do you remember?",
    ]) expect((await f.state(q,at(6),owner)).response.preference,q).toBeUndefined();
  } finally {f.store.close()}
});

test("a withdrawal for this feeling limits a broader request on a definition",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    f.seed("normal",at(1),"Always keep your replies short.",episode);
    const active=async()=>(await f.state(mood+question,at(6),owner)).response.preference;
    expect((await active())?.source.event_id).toBe("normal");
    f.event("stop","I withdraw my request for when I feel overwhelmed.",at(2));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await active()).toBeUndefined();
    f.remove("stop");
    expect((await active())?.source.event_id).toBe("normal");
  } finally {f.store.close()}
});

test("protected definition requests can use an applicable style without looking up personal history",async()=>{
  const f=companionFixture();
  try {
    f.seed("location",at(1),"My insurance deductible is in the brown notebook.",
      {kind:"assertion",subject:"Insurance deductible",predicate:"location",object:"in the brown notebook"});
    f.seed("story",at(2),"I paid my insurance deductible at the new dental office.",{predicate:"personal_moment"});
    f.seed("wording",at(3),"When you explain insurance, please use everyday words.",episode);
    const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
    for (const query of ["What's an insurance deductible?","How does an insurance deductible work?",
      "I'm tired. What is an insurance deductible?", "I feel worried about the papers. What's an insurance deductible?",
      "I have a form to complete. What is an insurance deductible?"]) {
      const p=await read(query);
      expect(p.memories,query).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.companion?.response.preference?.style,query).toBe("plain");
      expect(p.agent_context).not.toContain("brown notebook");
      expect(p.agent_context).not.toContain("dental office");
      for (const extra of [{companion:false,companion_details:false},{companion_details:false},
          {reply_style:"task"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"other"}]) {
        const more=await read(query,extra);
        expect(more.memories,query).toEqual([]);
        expect(more.companion?.response.preference).toBeUndefined();
      }
    }
    for(const query of ["Where did I write down my insurance deductible?",
      "I'm tired. Where did I write down my insurance deductible?"])
      expect((await read(query)).context,query).toContain("brown notebook");
  } finally {f.store.close()}
});

test("a personal definition request takes precedence over a saved conversational action",async()=>{
  for (const [feeling,action] of [["worried","just listen"],["embarrassed","give me practical advice"],
    ["tired","ask me before offering advice"],["sad","encourage me"]]) {
    const f=companionFixture();
    try {
      f.seed("request",at(1),"When I feel "+feeling+", please "+action+".",episode);
      const disclosure="I feel "+feeling+".";
      const active=async(q:string)=>(await f.state(q,at(7),owner)).response.preference;
      for (const question of ["What's a building permit?", "What does zoning mean?", "How does a heat pump work?"])
        expect(await active(disclosure+" "+question),feeling+" "+question).toBeUndefined();
      expect((await active(disclosure))?.source.event_id,disclosure).toBe("request");
    } finally {f.store.close()}
  }
});
