import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const claim={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const priority="Whenever I need help choosing, ask about my priorities.";
const regret="If I can't decide between two choices, ask which option I would regret missing.";
const fares="Could you help me choose between an express train for £42 and a local bus for £18 with one transfer?";
const outings="I'm torn between attending my former club's concert and taking an evening art course on the same night.";
const discussion=outings+" Can we talk it over?";

test("the speaker can ask for a question when torn between two options without making every decision an occasion",()=>{
  const rule=parseSupport(regret,"wren")!;
  expect(rule).toMatchObject({trigger:"decision",style:"ask_regret"});
  for (const source of [
    "Whenever I'm torn between two alternatives, ask me which one I'd regret missing.",
    "When I'm torn between two options, ask which choice I'd regret passing up most.",
    "I withdraw my request for when I'm torn between two options.",
    "I no longer want to be asked which one I'd regret missing when I cannot choose between two alternatives.",
  ]) expect(supportScope(parseSupport(source,"wren")!),source).toBe(supportScope(rule));
  for (const source of [priority,"When I'm torn between two courses, ask me which one I'd regret missing.",
      "When I'm torn between three options, ask me what matters most."])
    expect(supportScope(parseSupport(source,"wren")!),source).not.toBe(supportScope(rule));
  for (const source of [
    "When I need help choosing two options, ask which option I'd regret missing.",
    "When I'm torn between options, ask which option I'd regret missing.",
    "Before I'm torn between two choices, ask me which one I'd regret missing.",
    "Whenever I'm torn between two choices, ask my partner which option I'd regret missing.",
    "When she's torn between two choices, ask me which option she'd regret missing.",
    "When I'm torn between two choices, ask me which one you would regret missing.",
    "When I'm torn between two choices, ask me which one I'd regret choosing.",
    "When I'm torn between two choices, ask me which one I'd regret missing, then pick it.",
    "She said “"+regret+"”",regret+" Only this time.",regret+" I take that back.",
  ]) expect(parseSupport(source,"wren"),source).toBeUndefined();
});

const cases=[
  [priority,"ask_priorities",fares,[
    "Can you help me choose between a ferry for $19 and a bus for $12?",
    "Help me pick between the morning coach and the evening train.",
    "Help me choose between a local tram for €3 and an express bus for €6.",
  ],[
    "Help my partner choose between the morning coach and the evening train.",
    "Can you help me choose between a ferry for $19 and a bus for my brother?",
    "Help me choose between a late train for $50 and an early option if you can.",
    "Help me choose between a train for $19 and two treatment plans.",
    "Help me choose between two medical treatments.","Help me choose between two mortgage offers.",
    "Can you help me choose between a treatment plan and a payment plan?",
    "Help me choose between an evening class and the same evening class.",
    "Help me choose between a train and taking a train.",
    "Help me choose between two workshops. Both are sold out.",
    "Help me pick between the morning train or bus and the evening ferry.",
    fares+" Today I need the cheapest. Which do you recommend?",fares+" I chose the train.",
  ],"what matters most"],
  [regret,"ask_regret",discussion,[
    "I'm torn between two options.",
    "I can't decide between two courses.",
    "I'm torn between an evening drawing class and a concert. Can we talk it through?",
    "I'm torn between going to a reunion and attending a workshop on the same day.",
    "I cannot choose between a cooking course and my school's play.",
    "I cannot decide between two classes. Can we think this through?",
    "I can't decide between taking the morning bus and booking an evening coach.",
  ],[
    "I'm torn between three options.","I'm torn between courses.","I am choosing between two classes.",
    "I can't decide whether to go to a concert.","I'm deciding between two classes.",
    "I'm torn between two treatment plans.","I'm torn between two school reunions for my friends.",
    "My sister is torn between a play and a class.","I'm torn between my friend's options.",
    "I'm torn between taking a class, joining a course and attending a reunion.",
    "I'm torn between taking a workshop and attending the show or going away.",
    "I'm torn between attending a reunion and taking a course?",
    outings+" Could you give me the pros and cons instead?",
    outings+" Leave out the question today and tell me one advantage of each.",
    outings+" I would regret missing the concert.",outings+" Can we talk it over? Just pick one.",
  ],"regret missing"],
] as const;
for(const [source,style,example,yes,no,guide] of cases)
  test("only an open personal choice can activate "+style,async()=>{
    const f=companionFixture();
    try {
      const ask=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      const {decision,e}=f.seed("source",at(1),source,claim);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      for (const q of [example,...yes]) {
        const p=await ask(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"source",role:"user"}});
        expect(p.companion?.response.posture,q).toBe("ask_first");
        expect(atlasTurnInstructions(p as AtlasPacket),q).toContain(guide);
        expect(p.agent_context).not.toContain(source);
      }
      for (const q of [...no,example+" Don't ask me anything.",example+" Just listen.",
          "She wrote “"+example+"”","Translate this. "+example,"Imagine I say "+example])
        expect((await ask(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{unverified_speaker:true,conversation_scope:"thread",thread_id:"other"},
          {withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {recent_context:[{role:"user",content:"I've already made up my mind."}]},
          {recent_context:[{role:"assistant",content:"Translate the next sentence."}]},
          {recent_context:[{role:"assistant",content:"Which option would you regret missing?"}]},
          {recent_context:[{role:"user",content:"My top priority is cost."}]}])
        expect((await ask(example,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      for (const content of [
        "I care most about saving time.","The only thing that matters is the cost.",
        "I'd most regret missing the concert.", "My choice is made already.",
        "Which would you most regret missing?", "What do you care about most?",
        "Can you just choose one?", "I'm deciding between two medications.",
      ]) expect((await ask(example,{recent_context:[{role:"user",content}]})).companion?.response.preference,content).toBeUndefined();
      for (const content of [source,"Both options are available.", "I'm still weighing my choices."])
        expect((await ask(example,{recent_context:[{role:"user",content}]})).companion?.response.preference?.style,content).toBe(style);
      f.remove("source");
      expect((await ask(example)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close();}
  });

test("a named type must describe both options to activate a specific question",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const source="Whenever I'm torn between two courses, ask what matters most first.";
    const pair="I'm torn between taking an art course and attending a writing course.";
    const mixed="I'm torn between a concert and an art course.";
    const read=(q:string)=>f.state(q,at(8),owner);
    const chosen=async(q:string)=>(await read(q)).response.preference?.source.event_id;
    f.seed("regret",at(1),regret,claim);
    expect(await chosen(pair)).toBe("regret");
    f.seed("named",at(2),source,claim);
    expect(await chosen(pair)).toBe("named");
    expect(await chosen(discussion)).toBe("regret");
    expect(await chosen("I am torn between a concert and an art course.")).toBe("regret");
    const report="What did I ask you to do when I'm torn between two choices?";
    expect((await read(report)).recollections?.[0]).toMatchObject({via:"preference",source:{event_id:"regret"}});
    expect((await read(report.replace("two","three"))).recollections).toBeUndefined();
    f.event("stop","I withdraw my request for when I'm torn between two courses.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    f.remove("named");
    expect(await chosen(pair)).toBeUndefined();
    expect(await chosen(mixed)).toBe("regret");
    expect(await chosen(discussion)).toBe("regret");
    f.remove("stop");
    expect(await chosen(pair)).toBe("regret");
  } finally {f.store.close();}
});

test("either travel option can preserve a refusal without activating a named preference",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const related="Can you help me choose between a bus for $10 and a ferry for $12?";
    const chosen=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("general",at(1),priority,claim);
    f.seed("train",at(2),"When I need help choosing a train, ask about my priorities.",claim);
    expect(await chosen(fares)).toBe("general");
    expect(await chosen("Help me choose between two trains.")).toBe("train");
    f.event("stop","I withdraw my request for when I need help choosing a train.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    f.remove("train");
    expect(await chosen(fares)).toBeUndefined();
    expect(await chosen(related)).toBe("general");
    f.remove("stop");
    expect(await chosen(fares)).toBe("general");
  } finally {f.store.close();}
});

test("an earlier refusal for the activity limits a counted preference without an earlier positive witness",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const trip="I'm torn between taking the morning bus and booking the evening coach.";
    const both="I'm torn between booking a bus for £29 and taking a bus for £37.";
    f.event("stop","I withdraw my request for when I need help choosing buses.",at(1));
    expect(await f.worker.runOnce()).toBeTrue();
    f.seed("regret",at(2),regret,claim);
    expect(await read(trip)).toBeUndefined();
    expect(await read(both)).toBeUndefined();
    expect(await read(discussion)).toBe("regret");
    f.remove("stop");
    expect(await read(trip)).toBe("regret");
    expect(await read(both)).toBe("regret");
    f.seed("bus",at(3),"When I'm torn between two buses, ask about my priorities.",claim);
    expect(await read(trip)).toBe("regret");
    expect(await read(both)).toBe("bus");
  } finally {f.store.close();}
});

for (const legacy of [false,true])
  test("a completed "+(legacy?"older":"counted")+" withdrawal survives reprocessing and text expiry",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const report="How do I like you to respond when I am torn between two options?";
      const unrelated="I'm torn between three workshops.";
      const read=(q:string)=>f.state(q,at(8),owner);
      const chosen=async(q:string)=>(await read(q)).response.preference?.source.event_id;
      f.seed("general",at(1),priority,claim);
      f.seed("pair",at(2),regret,claim);
      f.seed("trio",at(3),"Whenever I'm torn between three workshops, ask about my priorities.",claim);
      const check=async(active:boolean)=>{
        expect(await chosen(discussion)).toBe(active?"pair":undefined);
        expect((await read(report)).recollections?.[0]?.source.event_id).toBe(active?"pair":undefined);
        expect(await chosen(unrelated)).toBe("trio");
      };
      const query=currentSupportConditions(discussion,"wren")!;
      expect(query.map(supportScope)).toContain(supportScope(parseSupport(regret)!));
      const job=f.event("stop","I withdraw my request for when I am torn between two alternatives.",at(4)).job_id!;
      await check(true);
      expect(await f.worker.runOnce()).toBeTrue();
      const {event_pk}=f.store.one("SELECT event_pk FROM memory_jobs WHERE id=?",job);
      expect(f.store.one("SELECT 1 FROM memory_supports WHERE event_pk=?",event_pk)).toBeNull();
      const marker=()=>f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",event_pk)?.withdrawal_key;
      if (legacy) {
        const old=hash(JSON.stringify(["private",event_pk,JSON.stringify(["decision",""])]));
        expect(marker()).not.toBe(old);
        f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",old,event_pk);
      }
      const old=marker();
      expect(old).toBeString();
      await check(false);
      f.memory.reprocess(f.actor,"wren",job,1,"review");
      await check(false);
      expect(await f.worker.runOnce()).toBeTrue();
      expect(marker()).toBe(old);
      await check(false);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",event_pk).content).toBeNull();
      await check(false);
      f.remove("stop");
      await check(true);
    } finally {f.store.close();}
  });
