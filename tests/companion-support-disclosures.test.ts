import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"a standing request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const examples=[
  {
    source:"Please hear me out when I've had a tough day at the print shop. I get enough advice at work.",
    occasion:"I'm having a hard day at the print shop",style:"listen",instruction:/No advice/,
    yes:["I've had a bad day at the print shop. The copier broke down during the lunch rush.",
      "I had a rough day at the print shop today. I missed the deadline.", "I'm having a difficult day at the print shop.",
      "I've had a rough day at the print shop. The wind kept blowing everything off my counter.",
      "I'm having a tough day at the print shop. The rain soaked all my prints.",
      "I have had a hard day at the print shop. The power kept going out."],
    no:["I've had a bad day at the bike shop. I missed the print shop meeting.",
      "I've had a tough day at work.", "My colleague had a tough day at the print shop.",
      "I had a bad day at the print shop. The copier jammed.", "I've had a rough day at the print shop for my manager.",
      "I've had a hard day at the print shop. The copier broke down last winter.",
      "I've had a rough day at the print shop. The wind kept blowing everything off her counter.",
      "I've had a bad day at the print shop. The rain soaked my prints last winter.",
      "I've had a bad day at the print shop. The rain soaked my prints, but I’m fine now.",
      "I've had a rough day at the print shop. The power kept going out in the play.",
      "I had a hard day at the print shop. The rain soaked all my prints."],
  },{
    source:"Whenever I have a hard day at work, please leave the teasing out of your answer.",
    occasion:"I have a difficult day at work",style:"no_jokes",instruction:/jokes and teasing/,
    yes:["I had a difficult day at work. The morning meetings were a mess.", "I'm having a rough day at work.",
      "I've had a hard day at work. The printer quit halfway through the afternoon shift.", "I had a bad day at work."],
    no:["I had a hard day at school. Work was a mess.", "I had a tough day at work yesterday.",
      "My sister had a tough day at work. The meetings were a mess.", "I had a bad day at work. Tell me a joke.",
      "I'm having a bad day at work. The meeting wasn't a mess.", "I'm having a bad day at work. Make me laugh.",
      "I'm having a bad day at work. The previous line was a joke.", "I had a bad day at work. My script was a disaster."],
  },{
    source:"Some encouragement from you would really help when I feel discouraged about my skating lessons.",
    occasion:"I feel discouraged about my skating lessons",style:"encourage",instruction:/encouragement/,
    yes:["I feel discouraged about my skating lessons. Turning is still a struggle.",
      "I'm discouraged about my skating lessons.", "I'm feeling discouraged about my skating lessons. I fell twice."],
    no:["I feel discouraged about my tennis lessons. My skating lessons are a struggle.",
      "I feel discouraged. My skating lessons are a struggle.", "I'm discouraged about my skating lessons schedule.",
      "I feel discouraged about my skating lessons. I changed my mind.", "My cousin is discouraged about my skating lessons.",
      "I feel discouraged about my skating lessons. That was a line from a play.",
      "I feel discouraged about my skating lessons. The earlier line was a joke.",
      "I feel discouraged about my skating lessons. I could use a joke.",
      "I feel discouraged about my skating lessons. I was speaking for my brother.",
      "I feel discouraged about my skating lessons. I was describing last year.",
      "I get discouraged about my skating lessons."],
  },{
    source:"Each time I say I'm ready to give up on the cello, please encourage me. These little boosts help me.",
    occasion:"I say I'm ready to give up on the cello",style:"encourage",instruction:/encouragement/,
    yes:["I'm ready to give up on the cello. My fingers still slip all over the place.",
      "I am ready to give up on the cello.", "I feel like giving up on playing the cello. I still can't reach the notes."],
    no:["I'm ready to give up on the guitar. My cello is harder.", "I was ready to give up on the cello.",
      "I gave up on the cello.", "I'm not ready to give up on the cello.", "I'm ready to give up on the cello lessons.",
      "I'm ready to give up on learning the cello.", "My cousin is ready to give up on the cello.",
      "I'm ready to give up on the cello. I decided to keep going.",
      "I'm ready to give up on the cello. My character still slides all over the place.",
      "I'm ready to give up on the cello. I just got over it.",
      "I'm ready to give up on the cello. I tried to give up."],
  },
] as const;

for(const {source,occasion,style,instruction,yes,no} of examples) {
  test("a brief detail can continue the owner's report for "+occasion,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren")!;
      expect(rule?.style,source).toBe(style);
      const {decision,e}=f.seed("request",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      f.seed("unrelated",at(2),yes[0],{kind:"assertion",subject:"Alex",predicate:"said",object:yes[0],scope:"user:alex"});
      const read=(q:string,opt={})=>f.recall(q,at(9),{...owner,...opt});
      for(const q of [...yes,"Wren, "+yes[0]]) {
        expect(supportMatch(rule,q,responseTurn(q,undefined,"wren"),[],"wren"),q).toBe(3);
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toMatchObject({style,source:{event_id:"request",role:"user"}});
        expect(atlasTurnInstructions(packet as AtlasPacket)).toMatch(instruction);
        expect(packet.agent_context).not.toContain(source);
        expect(packet.memories).toEqual([]);
        expect(packet.retrieval.semantic_status).toBe("not_requested");
      }
      const opening=yes[0].split(".")[0]+".";
      for(const q of [...no,"Rae, "+yes[0],"My friend said, “"+yes[0]+"”","Translate this. "+yes[0],
        opening+" Is that what I told you?",opening+" I want advice.",opening+" Just listen.",
        opening+" I was kidding.",opening+" Forget this.",opening+" I’m in immediate danger."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for(const opt of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:2},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"Edit my next line."}]},
        {recent_context:[{role:"assistant",content:"Here's my next line."}]},
        {recent_context:[{role:"user",content:"We're in a rehearsal."}]}])
        expect((await read(yes[0],opt)).companion?.response.preference,JSON.stringify(opt)).toBeUndefined();
      f.remove("request");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("the matching refusal survives raw expiry for "+occasion,async()=>{
    const stop="I withdraw my request for when "+occasion+".";
    const cancellation=parseSupport(stop,"wren")!;
    expect(cancellation?.withdrawn,stop).toBeTrue();
    expect(supportScope(cancellation)).toBe(supportScope(parseSupport(source,"wren")!));
    for(const mode of ["episode","shared","omitted"]) {
      const f=companionFixture(":memory:",omitted);
      try {
        const read=async()=>(await f.state(yes[0],at(9),owner)).response.preference?.source.event_id;
        f.seed("original",at(1),source,episode);
        expect(await read()).toBe("original");
        if (mode==="omitted") {
          const job=f.event("stop",stop,at(2)).job_id!;
          expect(await f.worker.runOnce()).toBeTrue();
          expect(await read()).toBeUndefined();
          const next=f.memory.reprocess(f.actor,"wren",job,1,"review");
          expect(await read()).toBeUndefined();
          expect(await f.worker.runOnce()).toBeTrue();
          expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",next.job_id).status).toBe("succeeded");
        } else f.seed("stop",at(2),stop,mode==="shared"?shared:episode);
        expect(await read(),mode).toBeUndefined();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        expect(await read(),mode).toBeUndefined();
        f.seed("renew",at(3),source,episode);
        expect(await read()).toBe("renew");
        f.remove("renew");
        expect(await read()).toBeUndefined();
        f.remove("stop");
        expect(await read()).toBe("original");
      } finally {f.store.close()}
    }
  });
}

test("temporary wishes, other speakers and extra conditions cannot create a standing request",()=>{
  for(const {source} of examples) for(const q of [source+" Only today.",source+" Please don't remember this.",
    source+" Unless I say otherwise.","My teacher says "+source,"Translate this. "+source,"“"+source+"”"])
    expect(parseSupport(q,"wren"),q).toBeUndefined();
  for(const q of [
    "When I have a bad day at the print shop after school, please listen.",
    "Before I have a rough day at the shop, please leave out the jokes.",
    "Whenever I have a bad day at the office, I prefer quiet company.",
    "When I feel discouraged about my training, encouragement from my teacher would help.",
    "A little encouragement from you would help me write an essay when I feel discouraged.",
    "Whenever we say we're ready to give up on the cello, please encourage me.",
    "Whenever I say she's ready to give up on the harp, please encourage me.",
    "Whenever I say I'm ready to give up on life, encourage me.",
    "When I'm ready to give up on the team captain, give me a pep talk.",
    "When I'm ready to give up, give me a pep talk.",
    "When I'm ready to give up on the piano after practice, please encourage me.",
    "When I give up on the piano, please encourage me.",
  ]) expect(parseSupport(q,"wren"),q).toBeUndefined();
});

for(const [broad,refusal,affected,other] of [
  ["On rough days, please listen.","you to listen on rough days at the print shop",examples[0].yes[0],
    "I'm having a hard day at the book shop."],
  ["Whenever I feel down, give me a pep talk.","you to encourage me when I feel discouraged about my skating lessons",
    examples[2].yes[0],"I feel discouraged about my tennis lessons. My skating lessons are still a struggle."],
]) test("a specific withdrawal still limits a renewed "+broad,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const see=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),broad,episode);
    expect(await see(affected)).toBe("broad");
    const stop="I withdraw my request for "+refusal+".";
    expect(parseSupport(stop,"wren")?.withdrawn,stop).toBeTrue();
    f.event("stop",stop,at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    f.seed("again",at(3),broad,episode);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await see(affected)).toBeUndefined();
    expect(await see(other)).toBe("again");
    f.remove("stop");
    expect(await see(affected)).toBe("again");
  } finally {f.store.close()}
});

for(const [example,exact,unrelated] of [
  [examples[0],["for you to listen","to listen"],"for advice"],
  [examples[1],["to leave the jokes out of your reply","for no jokes"],"for listening"],
  [examples[2],["for a little encouragement from you","to encourage me"],"for gentle replies"],
  [examples[3],["for a few words of encouragement","for you to give me some encouragement"],"for gentle replies"],
] as const) test("an action-specific refusal for "+example.occasion+" leaves distinct actions alone",async()=>{
  const {source,occasion,style,yes}=example;
  const f=companionFixture(":memory:",omitted);
  try {
    const see=async()=>(await f.state(yes[0],at(8),owner)).response.preference?.style;
    f.seed("original",at(1),source,episode);
    for(const [i,action] of [unrelated,...exact].entries()) {
      const stop="I withdraw my request "+action+" when "+occasion+".";
      const parsed=parseSupport(stop,"wren");
      expect(parsed?.withdrawn,stop).toBeTrue();
      expect(parsed?.withdrawn && parsed.withdraws===style,stop).toBe(i>0);
      f.event("stop"+i,stop,at(2+i));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await see(),stop).toBe(i ? undefined : style);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await see(),stop).toBe(i ? undefined : style);
      f.remove("stop"+i);
      expect(await see()).toBe(style);
    }
  } finally {f.store.close()}
});

test("an earlier literal day topic continues to veto only its full venue",async()=>{
  for(const privateSource of [true,false]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const {source,yes}=examples[0];
      const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      f.seed("request",at(1),source,episode);
      f.seed("other",at(1),source.replace("print shop","bike shop"),episode);
      const stop="I withdraw my request for when I mention a hard day at the print shop.";
      if (privateSource) {
        f.event("stop",stop,at(2));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(2),stop,shared);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
      const key=hash(JSON.stringify([...(privateSource?["private"]:[]),id,JSON.stringify(["topic","hard day at the print shop"])]));
      expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read(yes[0])).toBeUndefined();
      expect(await read(yes[0].replace("print shop","bike shop"))).toBe("other");
      f.remove("stop");
      expect(await read(yes[0])).toBe("request");
    } finally {f.store.close()}
  }
});

test("retiring encouragement keeps a separate request for gentle replies",async()=>{
  for(const {occasion,yes} of [examples[2],examples[3]]) {
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("gentle",at(1),"When "+occasion+", please be gentle with me.",episode);
      const see=async()=>(await f.state(yes[0],at(9),owner)).response.preference?.style;
      expect(await see()).toBe("gentle");
      f.event("stop","I withdraw my request for encouragement from you when "+occasion+".",at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await see()).toBe("gentle");
    } finally {f.store.close()}
  }
});
