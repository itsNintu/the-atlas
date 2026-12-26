import {expect,test} from "bun:test";
import {companionFixture,at,offline} from "./companion-fixture.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {hash} from "../src/store.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const request={predicate:"support_preference"};
const work="For all our conversations about hard days at work, let me vent for a bit before you offer advice.";
const report="I'm having a rough day at work.";
const withdrawal="I withdraw my request for support on difficult days at work.";
const school="On tough days at school, please listen first.";
const schoolReport="I've had a tough day at school.";

test("a named setting stays part of both the request and its withdrawal",()=>{
  const rule=parseSupport(work)!;
  expect(rule).toMatchObject({trigger:"rough_day",topic:"work",style:"listen"});
  const scope=supportScope(rule);
  for(const text of [
    "For all our chats about rough days at work, let me vent a bit before you offer advice.",
    "On bad days at work, please hear me out.",
    "When I tell you I'm having a bad day at work, please listen.",
    "For all our talks about a tough day at work, listen first.",
    "Whenever I'm having a hard day at work, listen first.",
    "Let me vent before you give me advice on rough days at work.",
    "If I have a tough day at work, please listen.",
    withdrawal,"I take back my request for when I'm having a bad day at work.",
    "I withdraw my request for you to listen first on hard days at work.",
  ]) {
    const parsed=parseSupport(text);
    expect(parsed,text).toBeDefined();
    expect(supportScope(parsed!),text).toBe(scope);
    if (!parsed?.withdrawn) expect(parsed?.style).toBe("listen");
  }
  expect(parseSupport(withdrawal)?.withdrawn).toBe(true);
  for(const other of [school,"On rough days, please listen first.","When I'm upset at work, please listen."])
    expect(supportScope(parseSupport(other)!)).not.toBe(scope);
  for(const invalid of [
    "For our chat about a hard day at work, let me vent before you offer advice.",
    "For all our chats about rough days at work, my partner should let me vent.",
    "On rough days at work, I prefer quiet company.",
    "On rough days at work, let her vent before you offer advice.",
    "On tough days at school only on Mondays, please listen.",
    "Whenever I'm having a bad day at work after lunch, please listen.",
    "Whenever I have a hard day at my second job, please listen.",
    "Before I have a bad day at work, please listen.",
    "On a rough day at work, please listen.",
    "On tough days at school, please listen to my son.",
    "On tough days at work or school, please listen.",
    "If I had a rough day at work last week, please listen.",
    "I used to ask you to listen first on bad days at work.",
    "My manager says, “"+work+"”", "Translate this. "+work,work+" Just for today.",
    work+" I take that back.",work+" Please don't remember this.",
  ]) expect(parseSupport(invalid),invalid).toBeUndefined();
});

test("a workplace opening requires a direct current report and yields to an immediate wish",()=>{
  const rule=parseSupport(work)!;
  expect(rule).toBeDefined();
  for(const text of [report,"I've had another difficult day at work.","It’s been a hard day at work.",
    "I had a bad day at work today.","Today was a tough day at work.","I'm having a rough day at work, Wren."]) {
    expect(supportMatch(rule,text,responseTurn(text),[],"wren"),text).toBe(3);
    expect(currentSupportConditions(text,"wren")?.map(supportScope),text).toContain(supportScope(rule));
  }
  for(const text of [
    "I had a rough day at work yesterday.","I’m upset about work.","I'm having a rough day.",schoolReport,
    "Work has been rough on my friend.","I'm having a rough day at work for my boss.",
    "My partner had a hard day at work today.","I’m having a nice day at work.",
    "I had a tough day at work last week.","Am I having a rough day at work?",
    "Today was a hard day at work for Al.","I'm having a rough day at work, Jasper.",
    "She said “I'm having a rough day at work.”","I'm not having a bad day at work.",
    report+" What should I do?",report+" Give me advice.",report+" I’m just kidding.",
    report+" Ignore that.", report+" Can you read my report?",report+" Don’t use history.",
  ]) expect(supportMatch(rule,text,responseTurn(text),[],"wren"),text).toBe(0);
});

test("a workday can change the opening without recalling unrelated work details",async()=>{
  const f=companionFixture();
  try {
    f.seed("fact",at(1),"My work badge code is cobalt.",{kind:"assertion",subject:"Alex",predicate:"work_badge_code",object:"cobalt"});
    f.seed("work",at(2),work,request);
    f.seed("school",at(3),school,request);
    for(const [text,id] of [[report,"work"],[schoolReport,"school"],["Today was a tough day at work.","work"]]) {
      const packet=await f.recall(text,at(5),owner);
      expect(packet.companion?.response,text).toMatchObject({posture:"listen",preference:{style:"listen",source:{event_id:id}}});
      expect(packet.memories).toEqual([]);
      expect(JSON.stringify(packet)).not.toContain("cobalt");
      expect(packet.agent_context).not.toContain(work);
      for (const opts of [{token_budget:packet.tokens_used-1},{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
          {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
        expect((await f.state(text,at(5),{...owner,...opts})).response.preference,JSON.stringify(opts)).toBeUndefined();
    }
    for(const text of ["I feel upset at work.", "I’m having a bad day.", "I’ve had a rough day at home.",
      "I’m having a hard day at work. What can I do about this?", "How did I say I felt about work?"])
      expect((await f.state(text,at(5),owner)).response.preference,text).toBeUndefined();
    f.remove("work");
    expect((await f.state(report,at(5),owner)).response.preference).toBeUndefined();
  } finally {f.store.close()}
});

for(const route of ["episode","omitted","legacy"]) {
  test("workplace refusal via "+route+" preserves the school request",async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=async(text:string,day=8)=>(await f.state(text,at(day),owner)).response.preference?.source.event_id;
      f.seed("work",at(1),work,request);
      f.seed("school",at(2),school,request);
      expect(await read(report)).toBe("work");
      if (route==="episode") f.seed("stop",at(4),withdrawal,request);
      else {
        const job=f.event("stop",withdrawal,at(4)).job_id!;
        expect(await f.worker.runOnce()).toBe(true);
        const {status,event_pk}=f.store.one("SELECT status,event_pk FROM memory_jobs WHERE id=?",job);
        expect(status).toBe("succeeded");
        if (route==="legacy") {
          const key=hash(JSON.stringify(["private",event_pk,JSON.stringify(["hardship","work"])]));
          expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,event_pk).changes).toBe(1);
        }
      }
      expect(await read(report,3)).toBe("work");
      expect(await read(report)).toBeUndefined();
      expect(await read(schoolReport)).toBe("school");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read(report)).toBeUndefined();
      f.seed("again",at(5),"When I'm having a rough day at work, please listen.",request);
      expect(await read(report)).toBe("again");
      f.remove("again");
      expect(await read(report)).toBeUndefined();
      f.remove("stop");
      expect(await read(report)).toBe("work");
    } finally {f.store.close()}
  });
}

test("a narrow exception survives a broader renewal and a later loss of the original wording",async()=>{
  for (const [policy,elsewhere] of [
    ["On rough days, please listen first.",schoolReport],
    ["When I'm upset at work, please listen first.","I'm upset at work."],
    ["When I'm upset, please listen first.","I'm upset."],
    ["Always listen first.","I'm upset."],
  ]) {
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const see=async(text:string)=>(await f.state(text,at(9),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),policy,request);
      expect(await see(report),policy).toBe("broad");
      const stop="I withdraw my request for you to listen first on rough days at work.";
      f.event("stop",stop,at(2));
      await f.worker.runOnce();
      expect(await see(report),policy).toBeUndefined();
      f.seed("broad-again",at(3),policy,request);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await see(elsewhere),policy).toBe("broad-again");
      expect(await see(report),policy).toBeUndefined();
      f.seed("specific",at(4),work,request);
      expect(await see(report),policy).toBe("specific");
      f.remove("specific");
      expect(await see(report),policy).toBeUndefined();
    } finally { f.store.close() }
  }
});

test("a named listening request takes precedence over a broader opening",async()=>{
  const f=companionFixture();
  try {
    f.seed("work",at(1),work,request);
    f.seed("day",at(2),"On rough days I prefer one gentle question about a small job we could do together before any advice.",request);
    const style=async(text:string)=>(await f.state(text,at(8),owner)).response.preference?.style;
    expect(await style(report)).toBe("listen");
    expect(await style(schoolReport)).toBe("ask_shared_task");
    f.seed("stop",at(3),withdrawal,request);
    expect(await style(report)).toBeUndefined();
    expect(await style(schoolReport)).toBe("ask_shared_task");
  } finally { f.store.close() }
});

test("a changed response to a bad day at work still requires that exact occasion",async()=>{
  const f=companionFixture();
  try {
    const see=async(text:string,day:number)=>(await f.state(text,at(day),owner)).response.preference;
    f.seed("first",at(1),"When I'm having a bad day at work, please ask before offering advice.",request);
    f.seed("next",at(3),"From now on, when I'm having a hard day at work, please give me one practical step.",request);
    expect((await see(report,2))?.style).toBe("ask_first");
    expect((await see(report,4))?.style).toBe("advise");
    for (const q of ["I'm upset at work.",schoolReport,report+" Just listen.",report+" How would you fix this?"])
      expect(await see(q,4),q).toBeUndefined();
    f.seed("stop",at(5),"I withdraw my request for you to listen first on rough days at work.",request);
    expect((await see(report,6))?.style).toBe("advise");
    f.seed("all",at(7),withdrawal,request);
    expect(await see(report,8)).toBeUndefined();
  } finally {f.store.close()}
});
