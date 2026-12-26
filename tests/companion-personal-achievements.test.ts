import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const preference={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const broad="When I share good news, please cheer for me.";
const examples=[
  ["pass an exam","tell you I passed an exam",[
    "I passed my chemistry exam!", "I passed my final exams!", "I passed the bar exam with honors.", "I finally passed the entrance exam.", "I've aced my final maths exam today!",
  ],[
    "I sat my exam.", "I finished my driving exam.", "I passed my exam paper to the supervisor.",
    "I nearly passed the exam.", "I was told I might pass the exam.", "I passed the exam to him.", "I passed the exam last year.",
    "I passed my cousin's exam.", "My daughter passed her final exam.", "I just passed my physical exam.",
    "I passed my final exam. I failed the course.", "I passed a practice exam.", "I helped him pass his exam.",
  ]],
  ["complete a race","tell you I've finished a race",[
    "I finished the road race today.", "I completed the 5k race in 25 minutes.", "I've completed my second 10 km race!", "I finished my first marathon!",
  ],[
    "I registered for the race.", "I signed up for my first marathon!", "I completed my race registration.",
    "I finished the race poster.", "I completed the road race registration in 25 minutes.", "We finished the road race.", "I completed our race plan.",
    "My colleague finished the race.", "I finished the race yesterday.", "I completed the race in a game.",
    "I was assigned to finish the race.", "I nearly finished the race.", "I finished the race. They disqualified me.",
  ]],
  ["get a poem published","tell you I got one of my poems published",[
    "I got my poem published!", "My poem was just published in an anthology.", "I had another poem published this morning.",
    "I published my new poem in a literary magazine.",
  ],[
    "I got a poem accepted.", "I got an article published.", "I had my friend's poem published.",
    "I need a poem published.", "My poem is being published.", "I edited a poem published last year.",
    "I got a poem published by mistake.", "I got my poem published in a game.", "I got the poem published for her.",
  ]],
  ["get a story published","tell you I've had a story published",[
    "I got my short story published in a literary journal.", "My story has been published!", "I got a story published in the summer issue of a magazine.",
  ],[
    "I submitted my story to a literary journal.", "A story was published in the paper.", "I got my poem published.",
    "I published the story for my friend.", "I got someone else's story published.", "I was asked to get a story published.",
    "I got a story published in the journal, but they retracted it.", "My short story will be published tomorrow.",
  ]],
  ["share a personal best","beat my personal record",[
    "I set a personal record!", "I broke my personal best in the 800 metres.", "I beat my personal best in cycling!",
    "I shaved a minute off my fastest swim!", "I've just set a new personal record in the 5k.",
  ],[
    "I tied my personal record.", "I beat his personal best.", "I bought a personal best tracker.",
    "I was one second off my personal best.", "I set my personal best last week.", "I hope to improve my personal record.",
    "My sister broke my personal record.", "I set a new personal record in the game.", "Can I set a new personal record?",
  ]],
  ["get a promotion","tell you I've been promoted",[
    "I was promoted at the clinic!", "I got promoted at the factory. I'll be managing the night shift.",
    "I just earned a promotion at work and I'm thrilled!",
  ],[
    "The manager got a promotion at the clinic.", "I got a promotion code at the pharmacy.",
    "I got a promotion at the factory yesterday.", "I got a promotion at the factory. I wish I hadn't.",
    "I got a promotion at the store. I need help drafting a reply.", "I got a promotion at the clinic last year.",
  ]],
] as const;

for (const [condition,alternative,reports,misses] of examples) {
  test("the standing style needs a personal result after “I "+condition+"”",async()=>{
    const f=companionFixture();
    try {
      const text="Whenever I "+condition+", keep things understated.";
      const cancel="I take back my request for a quiet response when I "+alternative+".";
      const rule=parseSupport(text);
      expect(rule).toMatchObject({trigger:"good_news",style:"restrained"});
      const veto=parseSupport(cancel);
      expect(veto).toMatchObject({withdrawn:true,withdraws:"restrained"});
      expect(supportScope(rule!)).toBe(supportScope(veto!));
      const {decision,e}=f.seed("source",at(1),text,preference);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
      expect(companionEpisodeAllowed({...decision,predicate:"shared_experience"},e)).toBe(false);
      expect(companionEpisodeAllowed(decision,{...e,role:"assistant",author_id:"agent:wren"})).toBe(false);
      const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      for (const q of reports) {
        const current=currentSupportConditions(q,"wren")?.map(supportScope);
        expect(current,q).toContain(supportScope(rule!));
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toMatchObject({style:"restrained",source:{event_id:"source",role:"user"}});
        expect(atlasTurnInstructions(packet as AtlasPacket),q).toContain("understated");
        expect(packet.agent_context,q).not.toContain(text);
      }
      const q=reports[0];
      for (const other of [...misses, ...examples.flatMap(([c,,yes])=>c===condition ? [] : [yes[0]]),
          q+" Please cheer me on.", q+" No fuss today.",q+" It didn't happen.",q+" Ignore my usual preference.",
          "My friend wrote “"+q+"”","Did I tell you that "+q.toLowerCase().slice(0,-1)+"?","Off the record. "+q]) {
        expect((await read(other)).companion?.response.preference,other).toBeUndefined();
      }
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}])
        expect((await read(q,extra)).companion?.response.preference).toBeUndefined();
      f.remove("source");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a no-claim withdrawal for “I "+condition+"” survives losing the request",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const query=reports[0];
      const read=async(q:string=query)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),broad,preference);
      f.seed("specific",at(2),"Whenever I "+alternative+", please cheer for me.",preference);
      expect(await read()).toBe("specific");
      f.event("withdraw","I take back my request for a cheer when I "+condition+".",at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await read()).toBeUndefined();
      f.remove("specific");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='withdraw'").content).toBeNull();
      for (const q of reports) expect(await read(q),q).toBeUndefined();
      expect(await read("I won a medal!")).toBe("broad");
      f.remove("withdraw");
      expect(await read()).toBe("broad");
    } finally {f.store.close()}
  });
}

test("a specific recurring event cannot lose an unrecognized qualification",()=>{
  expect(parseSupport("When I sign up for a race, cheer me on.")?.trigger).toBe("commitment");
  for (const body of ["complete my first race","finish a race for my friend","pass this exam",
      "pass an exam on time","get a story published by July","get a poem published for my mother",
      "set a record","set her personal record","get promoted to lead engineer","get a promotion next month"])
    expect(parseSupport("When I "+body+", cheer me on."),body).toBeUndefined();
});

test("paperwork and assignments cannot invoke a stored cheer",()=>{
  const rule=parseSupport(broad)!;
  for (const q of ["I passed my exam paper to the teacher.", "I passed the exam results to the principal.",
      "I completed my race registration.", "I completed a race poster.", "I completed the race assignment.",
      "I completed my assignment.", "I completed my exam application.", "I completed the registration form.",
      "I completed my homework.", "I passed my exam last year.", "I passed my exam but the results were invalidated.",
      "I completed my first race yesterday.", "I completed the race. I wish I hadn't."])
    expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
});

test("activity-specific instructions outrank all records, with a separate withdrawal for that activity",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("running",at(1),"When I set a personal record in running, keep it low-key.",preference);
    f.seed("records",at(2),"When I set a personal best, please cheer for me.",preference);
    f.seed("all",at(3),broad,preference);
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const run="I beat my personal best in running!",row="I took two seconds off my fastest row!";
    expect(await read(run)).toBe("running");
    expect(await read(row)).toBe("records");
    // A distance alone cannot identify running as the activity.
    expect(await read("I broke my personal record in the 200 metres!")).toBe("records");
    f.event("stop","I withdraw my request for when I beat my personal best in running.",at(4));
    expect(await f.worker.runOnce()).toBe(true);
    f.remove("running");
    expect(await read(run)).toBeUndefined();
    expect(await read(row)).toBe("records");
    f.remove("stop");
    expect(await read(run)).toBe("records");
  } finally {f.store.close()}
});

test("an earlier retained record refusal stays effective without providing positive evidence",async()=>{
  for (const [trigger,topic] of [["feedback","personal best"],["topic","personal record"]]) {
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("all",at(1),broad,preference);
      const condition=trigger==="feedback" ? "share a personal best" : "tell you about a personal record";
      f.event("cancel","I withdraw my request for when I "+condition+".",at(2));
      expect(await f.worker.runOnce()).toBe(true);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='cancel'");
      const key=hash(JSON.stringify(["private",id,JSON.stringify([trigger,topic])]));
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      expect(await read("I set a new personal best in the pool.")).toBeUndefined();
      expect(await read("I set a personal best!")).toBeUndefined();
      expect(await read("I won a prize!")).toBe("all");
      f.remove("cancel");
      expect(await read("I set a personal record!")).toBe("all");
    } finally {f.store.close()}
  }
});

test("a retained named refusal for a sport vetoes only the same action for that sport",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("record",at(1),"Every time I set a personal record, keep it low-key.",preference);
    f.event("cancel","I withdraw my request for a quiet response when I share a personal best in swimming.",at(2));
    expect(await f.worker.runOnce()).toBe(true);
    const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='cancel'");
    const key=hash(JSON.stringify(["private",id,JSON.stringify(["feedback","personal best in swimming"]),"restrained"]));
    f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const swim="I broke my personal record in the pool.";
    expect(await read(swim)).toBeUndefined();
    expect(await read("I beat my personal best in rowing.")).toBe("record");
    f.seed("other",at(3),"From now on, whenever I set a personal record, celebrate with me.",preference);
    expect(await read(swim)).toBe("other");
  } finally {f.store.close()}
});
