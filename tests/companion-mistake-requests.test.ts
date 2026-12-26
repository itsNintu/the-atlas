import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const check="When I mention a mistake I've made, check if I want advice before giving any. Sometimes I have a plan already.";
const kind="Be patient with me whenever I get something wrong during an audition.";
const slip="I messed up at my audition. I sang the high note too soon.";
const error="I made a mistake with the tickets. I booked two seats instead of three.";

for (const [source,style,query,other,instruction] of [
  [kind,"gentle",slip,"I made a mistake during my recital. My audition went well.",/Be gentle/],
  [check,"ask_first",error,"The clerk made a mistake with my tickets. I asked for three seats.",/Hold advice/],
] as const) test("a standing "+style+" request needs a current mistake of the owner's",async()=>{
  const f=companionFixture();
  try {
    const {decision,e}=f.seed("rule",at(1),source,episode);
    const rule=parseSupport(source,"wren");
    expect(rule).toMatchObject({style,trigger:"mistake"});
    expect(companionEpisodeAllowed(decision,e)).toBeTrue();
    const read=(q:string,opt={})=>f.recall(q,at(8),{...owner,...opt});
    for(const q of [query,"Wren, "+query,"I've just made a mistake during the audition.",
        "I got the timing wrong at my audition.", "I put the wrong song on during the audition.",
        ...(style==="ask_first" ? ["I got the date wrong.","I entered the wrong price.","I mixed up the names."] : [])]) {
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"rule"}});
      expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(instruction);
      expect(p.agent_context).not.toContain(source);
    }
    const alone="I made a mistake at my audition.";
    for(const q of [other,"Lina, "+query,"For the script. "+query,"Say this. "+query,"My brother thinks "+alone,
        "I was asked whether "+alone,"What if I made a mistake at my audition?","I made a mistake at my audition last week.",
        "We made a mistake at my audition.", "I nearly messed up during my audition.","I made a mistake at my audition?",
        alone+" I rehearsed that line.",alone+" I corrected the problem.",alone+" I was just pretending.",alone+" It wasn't me.",
        "I messed up and fixed it.", "I made a mistake in the play.", alone+" I made that up.", alone+" I acted out that line.",
        alone+" I fixed it.",alone+" Can you suggest a fix?",alone+" Just listen.",alone+" Be blunt.",alone+" No history."])
      expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    for(const opt of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
        {recent_context:[{role:"user",content:"My screen is shared."}]},
        {recent_context:[{role:"user",content:"We’re rehearsing this scene."}]},
        {recent_context:[{role:"assistant",content:"I’m in character now."}]},
        {recent_context:[{role:"assistant",content:"This is a rehearsal."}]}])
      expect((await read(query,opt)).companion?.response.preference,JSON.stringify(opt)).toBeUndefined();
    for (const content of ["How did the rehearsal go?","I just finished rehearsing."]) {
      const p=await read(query,{recent_context:[{role:"assistant",content}]});
      expect(p.companion?.response.preference?.style).toBe(style);
    }
    f.remove("rule");
    expect((await read(query)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("neither a different owner nor a changed occasion establishes a personal mistake request",()=>{
  for(const phrase of ["we make a mistake","I mention a mistake my aunt made","I tell you about a mistake I might make",
    "I discuss a mistake I made as a child","I mess up at school for the first time","I mess up during his performance"])
    expect(parseSupport("Whenever "+phrase+", be gentle."),phrase).toBeUndefined();
  for(const text of ["Before I make a mistake, be gentle.", "I made a mistake. Be gentle.",
    "When I make a mistake, ask whether she wants suggestions before offering any.", "This is a rehearsal. "+kind])
    expect(parseSupport(text),text).toBeUndefined();
  const rehearsal=parseSupport("When I make a mistake at rehearsal, listen first.");
  expect(rehearsal).toMatchObject({trigger:"mistake",topic:"rehearsal",style:"listen"});
});

test("a narrower refusal still limits a renewed request even if extraction omitted the refusal",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    const broad="Whenever I make a mistake, please be gentle.";
    f.seed("broad",at(1),broad,episode);
    f.seed("named",at(2),kind,episode);
    expect(await read(slip)).toBe("named");
    expect(await read(error)).toBe("broad");
    f.event("stop","I withdraw my request for gentle replies when I tell you about a mistake I made at an audition.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(slip)).toBeUndefined();
    f.remove("named");
    f.seed("again",at(4),broad,episode);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await read(slip)).toBeUndefined();
    expect(await read("I used the wrong music at the audition.")).toBeUndefined();
    expect(await read("I used the wrong music at the recital.")).toBe("again");
    expect(await read(error)).toBe("again");
    f.remove("stop");
    expect(await read(slip)).toBe("again");
  } finally {f.store.close()}
});

for (const [subject,legacy,query] of [
  ["a mistake I made","mistake i made",error],
  ["a mistake I've made during my audition","mistake i've made during my audition",slip],
]) test("a retained withdrawal still covers "+subject,async()=>{
  for(const route of ["new","private","shared"]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async()=>(await f.state(query,at(9),owner)).response.preference?.style;
      f.seed("rule",at(1),check,episode);
      expect(await read()).toBe("ask_first");
      const withdrawal="I withdraw my request for when I mention "+subject+".";
      if (route==="shared") f.seed("stop",at(2),withdrawal,{kind:"assertion",subject:"Alex",predicate:"takes_back",
        object:"a standing request",scope:"business:alex"});
      else {
        f.event("stop",withdrawal,at(2));
        expect(await f.worker.runOnce()).toBeTrue();
      }
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
      if(route!=="new") {
        const key=hash(JSON.stringify([...(route==="private"?["private"]:[]),id,JSON.stringify(["topic",legacy])]));
        expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
      }
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("ask_first");
    } finally {f.store.close()}
  }
});

test("an interrupted job cannot establish a mistake withdrawal",async()=>{
  const f=companionFixture();
  try {
    f.seed("rule",at(1),check,episode);
    const job=f.event("stop","I withdraw my request for when I make a mistake.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job.job_id).status).toBe("failed");
    expect((await f.state(error,at(8),owner)).response.preference?.style).toBe("ask_first");
  } finally {f.store.close()}
});

// Loading the query reader first can hide a cycle through the memory
// index. Start the service and the request reader in fresh processes.
test("mistake support and question parsing initialize independently",()=>{
  for(const module of ["memory","companion-support"]) {
    const child=Bun.spawnSync([process.execPath,"--no-env-file","--no-install","-e",`
      import "./src/${module}.ts";
      import {completedAction,pastAction} from "./src/companion-questions.ts";
      if (!completedAction("drew") || !pastAction.test("sang")) process.exit(1);
    `],{cwd:join(import.meta.dir,"..")});
    expect(child.exitCode,child.stderr.toString()).toBe(0);
  }
});
