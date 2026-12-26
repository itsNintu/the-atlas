import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,assistant,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const regret="If I can't choose between two plans, ask which option I would regret missing before we go over the pros and cons.";
const priorities="Whenever I'm choosing between everyday choices, ask me what I value most before you recommend one.";
const plans="My sister's recital and the final performance of the school play are both on Friday night. I'm torn because I can only attend one.";
const purchase="I'm choosing a fan for my office. One clips to the desk and the other sits on a stand. Which one should I buy?";
const cases=[
  {
    source:regret,condition:"I'm torn between two plans",style:"ask_regret",instruction:"regret missing",
    yes:[plans,"The concert and my friend's party are on the same evening. I can't decide which to attend.",
      "I'm torn between two plans.","I'm torn between a picnic and a concert on the same day.",
      "I'm torn between two school plays."],
    no:["I'm torn between plans.","I'm torn between three plans.","I'm torn between two options.",
      "I'm choosing between two plans.","I'm torn between two mortgage plans.","I'm torn between two phone plans.",
      "I'm torn between two workshops.","I can't decide between a train and a bus.",
      "I'm torn between a recital and attending the recital on the same day.",
      "The recital and a recital overlap. I can't decide which to attend.",
      plans.replace("I can only attend","he can only attend"),plans.replace("I'm torn","She's torn"),
      plans.replace("I can only attend one","I can attend both"),plans.replace("recital","appointment"),
      plans.replace("school play","school play and a concert"),plans.replace("Friday night","my calendar"),
      plans.replace("recital","surgery"),plans.replace("I'm torn","I was torn"),plans.replace("night.","night?"),
      plans+" Please skip the question and compare the two instead."],
    stop:"I withdraw my request to ask which choice I'd regret missing when I am torn between two plans.",
    narrower:"I withdraw my request for when I need help choosing a play.",
  },{
    source:priorities,condition:"I'm choosing between everyday options",style:"ask_priorities",instruction:"what matters most",
    yes:[purchase,"Wren, I'm picking out a lamp for my bedside table. One stands on a base and the other clamps to a shelf. Which should I get?",
      "Help me choose between a reading lamp and a desk lamp.","Which kitchen stool should I buy?",
      "Which lamp should I get for my desk?",
      "I am choosing a rug for my bedroom. One is red while the other is green. Which should I get?"],
    no:["I'm picking a lamp for my sister.","I'm picking up a lamp.","Which tablet should I take?",
      "I'm choosing between two job offers.","Which loan should I get?","Help me choose a phone plan.",
      "Help me choose between a laboratory lamp and a bedside lamp.",
      "Help me choose between a surgical lamp and a table lamp.","Which lamp should I get for my brother?",
      "I'm choosing a lamp. One is cheaper and the other is out of stock.",
      purchase.replace("my office","my colleague"),purchase.replace("choosing","repairing"),
      purchase.replace("choosing a fan","choosing a medication"),purchase.replace("I'm","He's"),
      purchase.replace("my office","my sister's office"),purchase.replace("my office.","my office?"),
      purchase.replace("sits on a stand","is a medical device"),purchase.replace("a fan","a fan warranty"),
      purchase.replace("sits on a stand","sits on a stand and just pick that one"),
      purchase.replace("Which one should I buy?","Which one should I buy for her?"),
      purchase+" Just recommend one without any questions."],
    stop:"I withdraw my request to ask about my priorities when I'm choosing between everyday options.",
    narrower:"I withdraw my request for when I need help choosing fans.",
  },
] as const;

for (const {source,condition,style,instruction,yes,no,stop,narrower} of cases) {
  test("a personal choice needs a complete current occasion for "+style,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren");
      expect(rule).toMatchObject({trigger:"decision",style});
      const {decision,e}=f.seed("request",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      const query=yes[0];
      for (const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
        const packet=await read(q);
        expect(packet.companion?.response,q).toMatchObject({posture:"ask_first",preference:{style,source:{event_id:"request"}}});
        expect(atlasTurnInstructions(packet as AtlasPacket)).toContain(instruction);
        expect(packet.agent_context).not.toContain(source);
      }
      const question="What did I ask you to do when "+condition+"?";
      const report=await read(question);
      expect(report.companion?.recollections?.[0]?.source.event_id,question).toBe("request");
      expect(report.companion?.response.preference).toBeUndefined();
      for (const q of [...no,"Translate this. "+query,"He said “"+query+"”",query+" Just listen.",
          query+" No questions.",query+" I've already decided.",query+" Don't use my history."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
          {recent_context:[{role:"assistant",content:"Translate the next sentence."}]},
          {recent_context:[{role:"assistant",content:"Which option would you regret missing?"}]},
          {recent_context:[{role:"assistant",content:"Which event would you regret missing?"}]},
          {recent_context:[{role:"user",content:"For this one just choose one and tell me why."}]},
          {recent_context:[{role:"user",content:"Skip the priorities question and list the tradeoffs."}]},
          {recent_context:[{role:"user",content:"My top priority is cost."}]}])
        expect((await read(query,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      expect((await read(query)).companion?.response.preference?.style).toBe(style);
      f.remove("request");
      expect((await read(query)).companion?.response.preference).toBeUndefined();
      expect((await read(question)).companion?.recollections).toBeUndefined();
    } finally {f.store.close();}
  });

  test("a surviving refusal still limits "+style+" on the named choice",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      const veto=parseSupport(stop);
      expect(veto).toMatchObject({withdrawn:true,withdraws:style});
      expect(supportScope(veto!)).toBe(supportScope(parseSupport(source)!));
      f.event("narrow",narrower,at(1));
      expect(await f.worker.runOnce()).toBeTrue();
      f.seed("request",at(2),source,episode);
      expect(await chosen(yes[0])).toBeUndefined();
      expect(await chosen(yes[1])).toBe("request");
      f.event("full",stop,at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='full'").content).toBeNull();
      expect(await chosen(yes[1])).toBeUndefined();
      f.remove("full");
      expect(await chosen(yes[1])).toBe("request");
      expect(await chosen(yes[0])).toBeUndefined();
      f.remove("narrow");
      expect(await chosen(yes[0])).toBe("request");
    } finally {f.store.close();}
  });

  test("removing an assignment cannot make its words a source of "+style,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const chosen=async()=>(await f.state(yes[0],at(8),owner)).response.preference?.source.event_id;
      f.event("exercise","Translate the next sentence.",at(1),assistant);
      expect(await f.worker.runOnce()).toBeTrue();
      f.seed("assigned",at(2),source,episode);
      expect(await chosen()).toBeUndefined();
      f.remove("exercise");
      expect(await chosen()).toBeUndefined();
      f.seed("independent",at(4),source,episode,{thread_id:"later"});
      expect(await chosen()).toBe("independent");
    } finally {f.store.close();}
  });
}

test("only an ordered regret question and genuine competing plans can select the more specific request",async()=>{
  const ordered=regret.replace("we go over","we get into");
  expect(parseSupport(ordered)).toEqual(parseSupport(regret));
  expect(parseSupport("I withdraw my request to ask which one I'd regret missing before we get into the pros and cons when I'm torn between two plans."))
    .toEqual(parseSupport(cases[0].stop));
  for (const text of [regret.replace("missing","attending"),regret.replace("missing","turning down"),
      regret.replace("we go over","we ignore"),regret.replace("we go over","my sister goes over"),
      regret.replace("two plans","two treatment plans"),regret.replace("I would","she would"),
      regret.replace("ask which","ask my cousin which"),regret.replace("cons.","cons and recommend one."),
      regret+" Just this once.", "Translate this. "+regret])
    expect(parseSupport(text),text).toBeUndefined();
  const f=companionFixture();
  try {
    const chosen=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("pair",at(1),"When I'm torn between two options, ask what matters most to me.",episode);
    expect(await chosen(plans)).toBe("pair");
    f.seed("plans",at(2),regret,episode);
    expect(await chosen(plans)).toBe("plans");
    expect(await chosen("I'm torn between two classes.")).toBe("pair");
    f.seed("play",at(3),"When I need help choosing a play, ask what matters most.",episode);
    expect(await chosen(plans)).toBe("plans");
    f.seed("competing",at(4),"When I'm torn between two plans, ask about my priorities.",episode);
    expect(await chosen(plans)).toBeUndefined();
    f.remove("competing");
    expect(await chosen(plans)).toBe("plans");
  } finally {f.store.close();}
});

test("the qualifier on a single performance can still veto an otherwise applicable question",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("request",at(1),regret,episode);
    f.event("refusal","I withdraw my request for when I need help choosing a final performance.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    const chosen=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    expect(await chosen(plans)).toBeUndefined();
    expect(await chosen(plans.replace("final","opening"))).toBe("request");
  } finally {f.store.close();}
});
