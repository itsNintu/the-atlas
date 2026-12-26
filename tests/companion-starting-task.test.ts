import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:210};
const episode={predicate:"support_preference"};
const empty={...offline,async curate(){return {decisions:[]}}};
const style="five_minute_task";
const step="please give me a five-minute task";
const rules=[
  {when:"I can't get started on the laundry",question:"I can't get started on the laundry.",
    yes:["I can't get started on my laundry, Wren.", "I'm struggling to get started with the laundry.", "I have trouble getting started on my laundry. Where do I begin?",
      "I can't get started with the laundry. There are damp clothes in the basket.",
      "Wren, could you help me get started on the laundry?"],
    no:["I'm struggling to get started on the cleaning.","I'm putting off doing the laundry.",
      "I can't get started.","I'm stuck halfway through the laundry.","I can't get started on the laundry for our clients.",
      "The laundry machine won't start.","I couldn't start the laundry yesterday."]},
  {when:"I'm putting off my homework",question:"I'm putting off my homework again.",
    yes:["I'm still putting off the homework.","I'm putting off my homework. My books are still in my bag.",
      "I keep putting off my homework. How do I begin?"],
    no:["I can't get started on my homework.","I've finished my homework.","I'm putting off my assignment.",
      "I put off my homework.","My son is putting off his homework.","I used to put off homework.",
      "I'm putting off homework until after dinner.","I'm stuck on my homework."]},
] as const;

for(const {when,yes,no,question} of rules) {
  const source="When "+when+", "+step+".";
  test("a short opening task needs the owner's named activity and situation — "+when,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("first",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const rule=parseSupport(source,"wren")!;
      expect(rule.style).toBe(style);
      const read=(q:string,x={})=>f.recall(q,at(5),{...owner,...x});
      for(const q of [question,...yes]) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"first"}});
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain("one optional five-minute task");
        expect(p.agent_context).not.toMatch(/laundry|homework/);
      }
      const report=await read("How did I ask you to respond when "+when+"?");
      expect(report.companion?.response.posture).toBe("recollect");
      expect(report.companion?.response.preference).toBeUndefined();
      expect(report.agent_context).toContain("one five-minute first step");
      for(const q of [...no,...[" My friend can't decide what to do.", " There are other things I'd rather do.",
          " My family says you should do it for me.", " There are books but I've already finished.",
          " My books are in my bag. It's done now."," Just listen.", " Actually, I got started.",
          " The work is on hold."," My problem is resolved.", " There is a medical emergency.",
          " The work is cancelled.", " My essay is complete.", " The instructions are in the folder.",
          " Can you help me plan the whole thing?", " I feel better now."].map(s=>question+s),
          "She said: "+question, "Sam, "+question,"Translate this. "+question]) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(atlasTurnInstructions(p as AtlasPacket),q).not.toContain("five-minute task");
      }
      for(const x of [{reply_style:"task"},{companion_details:false},{withhold_history:true},
          {unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"},
          {recent_context:[{role:"user",content:"I'm trying to get my medication right."}]}])
        expect((await read(question,x)).companion?.response.preference,JSON.stringify(x)).toBeUndefined();
      f.remove("first");
      expect((await read(question)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a named refusal works after the owner text expires — "+when,async()=>{
    const f=companionFixture(":memory:",empty);
    try {
      const before=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
      f.seed("first",at(1),source,episode);
      expect(await before(question)).toBe("first");
      f.event("stop","I withdraw my request for five-minute tasks when "+when+".",at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await before(question)).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await before(question)).toBeUndefined();
      f.remove("stop");
      expect(await before(question)).toBe("first");
    } finally {f.store.close()}
  });
}

test("the named starting task remains narrower than a general difficulty beginning",async()=>{
  const f=companionFixture(":memory:",empty);
  const question="I can't get started on my report.";
  try {
    const broad="When I can't get started, "+step+".";
    const read=async(q=question)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),broad,episode);
    expect(await read()).toBe("broad");
    f.seed("specific",at(2),"Whenever I struggle to get started on a report, please listen.",episode);
    expect(await read()).toBe("specific");
    f.remove("specific");
    f.event("stop","I withdraw my request for advice when I can't get started on a report.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read()).toBeUndefined();
    f.seed("again",at(4),broad,episode);
    expect(await read()).toBeUndefined();
    expect(await read("I can't get started on my essay.")).toBe("again");
    f.remove("stop");
    expect(await read()).toBe("again");
  } finally {f.store.close()}
});

test("a starting task keeps its actor, duration and complete object",()=>{
  for(const action of ["suggest one job I can do in five minutes","offer me one 5-minute step",
      "give me a five-minute job","give me one thing I can do in 5 minutes"])
    expect(parseSupport("When I put off my paperwork, "+action+".")?.style,action).toBe(style);
  expect(parseSupport("Make it a habit to give me a five-minute step when I put off the cleaning.")?.style).toBe(style);
  expect(parseSupport("I make it a habit to give myself a five-minute task when I put off cleaning.")).toBeUndefined();
  for(const subject of ["I can't get started on my medication", "I put off my therapy", "I put off my taxes",
      "I can't get started on my project for a client", "I can't get started on his essay", "I get stuck on a report",
      "my team puts off the paperwork", "I put off my errands on a Friday", "I can't get started on my car"])
    expect(parseSupport("When "+subject+", "+step+"."),subject).toBeUndefined();
  for(const action of ["offer a six-minute task","give me a five-minute break","plan my whole afternoon",
      "give me a task to do in five minutes",step+" just for today",step+" for my colleague",step+" on Mondays"])
    expect(parseSupport("Whenever I put off my paperwork, "+action+"."),action).toBeUndefined();
  expect(parseSupport("Before I can't get started on my project, "+step+".")).toBeUndefined();
});

test("starting on homework is distinct from a line that starts with something",async()=>{
  const f=companionFixture(":memory:",empty);
  try {
    const q="I'm having trouble getting started with my homework.";
    const source="When I can't get started with my homework, "+step+".";
    const read=async()=>(await f.state(q,at(6),owner)).response.preference?.source.event_id;
    for (const preface of ["The first line of my homework started with this. ","My writing starts with ",
        "Translate this line from my homework. "])
      expect(parseSupport(preface+source)).toBeUndefined();
    f.seed("work",at(1),source,episode);
    expect(await read()).toBe("work");
    f.event("stop","I withdraw my request for advice when I am stuck on getting started on my homework.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read()).toBeUndefined();
    const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
    const scope=JSON.stringify(["stuck","getting started on my homework"]);
    const key=hash(JSON.stringify(["private",id,scope,"advise"]));
    expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read()).toBeUndefined();
    f.remove("stop");
    expect(await read()).toBe("work");
  } finally {f.store.close()}
});

test("packing for a move retains the purpose without changing who needs a start",async()=>{
  const f=companionFixture(":memory:",empty);
  try {
    const condition="I have trouble getting started on packing";
    const move="I'm having trouble getting started on packing for my move.";
    const trip="I'm struggling to get started with packing for a trip.";
    const delay="I keep putting off packing for the move.";
    const broad="Whenever I have trouble getting started, suggest one thing I could do in five minutes.";
    const pack="When "+condition+", "+step+".";
    const moving="When "+condition+" for a move, please just listen.";
    const read=async(q:string,x={})=>(await f.recall(q,at(10),{...owner,...x})).companion?.response.preference?.source.event_id;
    f.seed("all",at(1),broad,episode);
    for(const q of [move,move+" Where do I begin?",trip,"Can you help me get started on packing for my trip?"])
      expect(await read(q),q).toBe("all");
    f.seed("pack",at(2),pack,episode);
    for(const q of [move,trip,"I can't get started on packing."])
      expect(await read(q),q).toBe("pack");
    f.seed("moving",at(3),moving,episode);
    expect(await read(move)).toBe("moving");
    expect(await read(trip)).toBe("pack");
    expect(await read(delay)).toBeUndefined();
    for(const source of [broad,pack,moving])
      expect(currentSupportConditions(move,"wren")?.map(supportScope)).toContain(supportScope(parseSupport(source,"wren")!));
    for(const q of ["I couldn't get started on packing for my move.","I'm almost done packing for my move.",
        "I can't get started on my son's packing for the move.","I can't get started on packing for someone else.",
        "I can't get started on packing for the trip to the hospital.","I can't get started on packing for work.",
        "My friend can't get started on packing for a move.", "Say this. "+move, "Pat, "+move,
        "I can't get started on the laundry for my move.",move+" Can you draw up the entire plan?",
        move+" Actually, it's done now.",move+" My brother wants some advice.",move+" Just listen."])
      expect(await read(q),q).toBeUndefined();
    for(const flags of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
        {recent_context:[{role:"assistant",content:"Read the following line."}]}])
      expect(await read(move,flags)).toBeUndefined();
    f.remove("moving");
    expect(await read(move)).toBe("pack");
    f.event("stop","I withdraw my request for a five-minute task when "+condition+" for my move.",at(4));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(move)).toBeUndefined();
    expect(await read(trip)).toBe("pack");
    f.remove("pack");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await read(move)).toBeUndefined();
    expect(await read(trip)).toBe("all");
    f.seed("more",at(5),pack,episode);
    expect(await read(move)).toBeUndefined();
    f.remove("stop");
    expect(await read(move)).toBe("more");
    f.event("any","I withdraw my request for five-minute tasks when "+condition+".",at(6));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(move)).toBeUndefined();
    expect(await read(trip)).toBeUndefined();
    expect(await read("I can't get started on my essay.")).toBe("all");
  } finally {f.store.close()}
});

test("putting off packing stays distinct from having trouble starting it",async()=>{
  const f=companionFixture(":memory:",empty);
  try {
    f.seed("all",at(1),"Whenever I put off packing, "+step+".",episode);
    const read=async(q:string)=>(await f.state(q,at(6),owner)).response.preference?.source.event_id;
    const trip="I keep putting off packing for my trip.";
    const move="I'm putting off packing for a move.";
    expect(await read(trip)).toBe("all");
    expect(await read(move)).toBe("all");
    expect(await read("I can't get started on packing for a trip.")).toBeUndefined();
    f.event("stop","I withdraw my request for advice when I put off packing for a trip.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(trip)).toBeUndefined();
    expect(await read(move)).toBe("all");
    f.remove("stop");
    expect(await read(trip)).toBe("all");
  } finally {f.store.close()}
});
