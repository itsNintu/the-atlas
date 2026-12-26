import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const noClaim={...offline,async curate(){return {decisions:[]}}};
const priorities=(when:string)=>"Whenever "+when+", ask me what matters most.";
const choices=[
  {
    when:"I'm torn between two day trips",broad:"I need help picking a trip",
    yes:["I can't decide on a day trip. It's either a hike in the hills or a bike ride along the canal.",
         "I'm choosing a day trip. I'm torn between a walk by the coast and a garden tour.",
         "Wren, I cannot decide on a day trip. I'm down to a museum tour or a walk through the park."],
    other:"I'm torn between three day trips.",
    no:["I can't decide on a day trip.", "I can't decide on a trip. It’s either a hike or a museum visit.",
        "I'm choosing a day trip. I'm down to a walk by the coast and a garden tour.",
        "I can't decide on a day trip. It's either a train ticket or a guidebook.",
        "I can't decide on a day trip. It's either a day trip or a bike.",
        "I can't decide on a day trip. It's either an overnight trip or a night trip.",
        "I can't decide on a day trip. I'm torn between two day trips and two other options.",
        "I'm torn between three day trips. It's either a hike or a long walk.",
        "I can't decide on a day trip. It's either a hike or a walk or a picnic.",
        "I can't decide on a day trip. It's either my sister's plan or mine.",
        "I can't decide on a day trip. It's either a trip for my aunt or a trip for my uncle.",
        "I've decided on a day trip. Now I'm torn between two hikes.",
        "I can't decide on a day trip. It's either a hike or a walk?",
        "I can't decide on a day trip. It's either a hike or you pick for me."],
  },{
    when:"I'm trying to choose a wedding gift",broad:"I need help choosing a gift",
    yes:["I'm trying to pick a wedding present. I'm down to a teapot and a pair of mugs.",
         "I'm choosing a wedding gift. It's either a set of bowls or a vase.",
         "I'm picking out a wedding present.",
         "I'm trying to choose a wedding gift."],
    other:"I need help picking a birthday present.",
    no:["I chose a wedding present. I'm down to a bag and a box for it.",
        "I'm trying to pick up a wedding present.", "I'm trying to pick out her wedding present.",
        "I'm trying to choose a wedding present. I'm down to three guests and a table.",
        "I'm trying to choose a wedding present. I'm down to a teapot and a pair of mugs for my brother.",
        "I'm trying to choose a wedding present. It's either a mug or I can ask her.",
        "I'm trying to choose a wedding present. I'm down to a pottery class and a night class.",
        "I'm trying to choose a wedding present. It's either a medical treatment or a financial plan.",
        "I'm trying to choose a wedding present. I'm down to a teapot and a taxi to the station."],
  },{
    when:"I'm choosing a bike",broad:"I'm deciding between options",
    yes:["I'm torn between a city bike and a red one with a bell.",
         "I can't choose between a yellow bike with a rack and a black one.",
         "I'm picking a bike.",
         "I am choosing a bike."],
    other:"I'm choosing between two cars.",
    no:["I'm choosing a bike for my neighbor.", "I'm choosing a bike rack.",
        "I'm torn between a bike rack and a red one with a bell.",
        "I'm torn between a bike and a red bag with a bell.",
        "I'm torn between a city bike and a red one with my brother.",
        "I'm torn between a bike and a red one with a friend.",
        "I'm torn between a red one with a rack and a black one.",
        "I'm torn between a city bike and a red one with a bell and a basket.",
        "I picked a bike. Now I'm choosing a light and a bell for it."],
  },
];

for (const {when,broad,yes,other,no} of choices) {
  test("the whole open decision must identify the occasion when "+when,async()=>{
    const f=companionFixture();
    try {
      const request=priorities(when);
      const rule=parseSupport(request,"wren");
      expect(rule).toMatchObject({trigger:"decision",style:"ask_priorities"});
      const {e,decision}=f.seed("specific",at(1),request,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      for (const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style:"ask_priorities",source:{event_id:"specific"}});
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain("what matters most");
        expect(p.agent_context).not.toContain(request);
      }
      const question="What did I ask you to do when "+when+"?";
      expect((await read(question)).companion?.recollections?.[0]?.source.event_id,question).toBe("specific");
      for(const q of [...no,other,yes[0]+" I've made up my mind.",yes[0]+" Just choose for me.",
          yes[0]+" No questions.","Imagine this. "+yes[0],"My friend said “"+yes[0]+"”"])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{companion_details:false},{withhold_history:true},{reply_style:"advise"},
          {recent_context:[{role:"assistant",content:"What matters most to you?"}]},
          {recent_context:[{role:"user",content:"I already picked one."}]},
          {recent_context:[{role:"user",content:"I've made my choice."}]},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      f.remove("specific");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("retiring a choice without a claim blocks a broader question when "+when,async()=>{
    const f=companionFixture(":memory:",noClaim);
    try {
      const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),priorities(broad),episode);
      expect(await read(yes[0])).toBe("broad");
      f.seed("specific",at(2),priorities(when),episode);
      expect(await read(yes[0])).toBe("specific");
      const job=f.event("stop","I withdraw my request to ask what matters most when "+when+".",at(3)).job_id;
      expect(await f.worker.runOnce()).toBeTrue();
      const {event_pk,status}=f.store.one("SELECT event_pk,status FROM memory_jobs WHERE id=?",job);
      expect(status).toBe("succeeded");
      expect(f.store.one("SELECT 1 FROM memory_supports WHERE event_pk=?",event_pk)).toBeNull();
      expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",event_pk)?.withdrawal_key).toBeString();
      expect(await read(yes[0])).toBeUndefined();
      f.remove("specific");
      for (const q of yes) expect(await read(q),q).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",event_pk).content).toBeNull();
      for (const q of yes) expect(await read(q),q).toBeUndefined();
      expect(await read(other)).toBe("broad");
      f.remove("stop");
      expect(await read(yes[0])).toBe("broad");
    } finally {f.store.close()}
  });
}

test("another decision maker, a delivery and a narrower condition cannot establish a general choice",()=>{
  for (const when of ["I'm trying to pick up a gift","I'm choosing his bike","I'm choosing a bike for my cousin",
    "my aunt is choosing a bike","I'm trying to decide whether to choose a bike","I'm choosing a bike only after a test ride",
    "I'm choosing a bike instead of a car","I'm trying to choose a bike but I change my mind",
    "I'm trying to choose a bike or a car","I'm choosing my doctor's treatment plan"])
    expect(parseSupport(priorities(when)),when).toBeUndefined();
});

test("a named choice needs two compatible options before a two-option question applies",async()=>{
  const f=companionFixture();
  try {
    f.seed("two",at(1),"When I'm torn between two workshops, ask which one I'd regret missing.",episode);
    const check=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.style;
    expect(await check("I can't decide on a workshop. It's either a painting workshop or a dance workshop.")).toBe("ask_regret");
    expect(await check("I'm choosing a workshop. I'm torn between a film workshop and a music workshop.")).toBe("ask_regret");
    for (const q of [
      "I can't decide on a workshop. It's either a painting workshop or a lecture.",
      "I can't decide on a workshop. It's either two painting workshops or three music workshops.",
      "I'm choosing a workshop. I'm down to a painting workshop and a dance workshop.",
      "I'm choosing a workshop. She is torn between a film workshop and a music workshop.",
    ]) expect(await check(q),q).toBeUndefined();
  } finally {f.store.close()}
});
