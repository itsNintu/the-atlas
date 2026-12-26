import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220,valid_at:undefined};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"earlier request",scope:"business:alex"};
const pitch="Here is my plan for the bakery. I'll open early because commuters will stop for breakfast.";
const confidence="I believe my plan for the bakery cannot fail. Everyone loves fresh bread.";
const studies=[
  {
    request:"Each time I pitch you a plan for the bakery, question my assumptions. I often count on a long queue.",
    stop:"I withdraw my request to challenge my reasoning when I pitch you a plan for the bakery.",
    when:"I pitch you a plan for the bakery",
    yes:[pitch, "Here's my plan for the bakery. I will stay open late.",
      "This is my plan for the bakery. We could offer cake on weekends.",
      "Here's my plan for the bakery. We should train the staff early.",
      "My plan for the bakery is to open earlier.",
      "Here's my plan for the bakery. We'll sell sandwiches because people leaving the pool are bound to be hungry."],
    no:[confidence,"My plan for the bakery was a success.",pitch.replace("bakery","book shop"),pitch.replace("the bakery","my bakery"),
      pitch.replace("my plan","my proposal"),"My partner wants to see my plan for the bakery.",
      "Here's my plan for the bakery. The chef will open early.","Here's my plan for the bakery. I'll tell you what my partner thinks.",
      "Here's my plan for the bakery. I should have opened earlier.","Here's my plan for the bakery. I'll repeat a line from the play.",
      "Here's my plan for the bakery. I'll open late, but don't challenge my reasoning.",
      "Here's my plan for the bakery. I could withdraw the whole proposal.",
      "Here's my plan for the bakery. I'll copy a line from the play.",
      "Here's my plan for the bakery. I will act out a scene.",
      "Here's my plan for the bakery. I will open late according to Rui.",
      "My plan for the bakery is to read this aloud.","My plan for the bakery is to train the staff if Rui agrees.",
      "Here's my plan for the bakery. I will open early because my brother suggested it."],
  },
  {
    request:"Whenever I tell you I think my plan can't fail, please challenge my reasoning. I could use a second pair of eyes.",
    stop:"I no longer want you to push back on my reasoning when I believe my plan cannot fail.",
    when:"I think my plan can't fail",
    yes:[confidence,"My plan can't fail.", "I think my plan for a morning produce market can't possibly fail. Everyone needs fresh food.",
      "I'm convinced my plan is foolproof.", "I think my plan is guaranteed to work.",
      "My plan is foolproof. Cyclists need water."],
    no:[pitch,"I thought my plan couldn't fail.", "Rui believes my plan can't fail.", "I think our plan can't fail.",
      "My plan could fail.", "I don't believe my plan can't fail.","I think his plan cannot fail.",
      "My plan can't fail unless the road closes.","My plan can't fail. Actually, I'm having second thoughts.",
      "Is my plan guaranteed to work?", "My plan can't fail. My brother said so.", "My plan can't fail. I was kidding.",
      "My plan can't fail. Everyone thinks I need advice.", "My plan can't fail. Everyone wants you to agree."],
  },
] as const;

for(const {request,when,yes,no} of studies) {
  test("the owner's present claim determines whether to question their reasoning when "+when,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(request,"wren");
      expect(rule,request).toMatchObject({trigger:"feedback",presented:true,style:"challenge"});
      const {decision,e}=f.seed("challenge",at(1),request,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBeFalse();
      f.seed("fact",at(2),yes[0],{kind:"assertion",subject:"Alex",predicate:"said",object:yes[0],scope:"user:alex"});
      const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      for(const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style:"challenge",source:{event_id:"challenge",role:"user"}});
        expect(p.companion?.opinions,q).toEqual([]);
        expect(p.agent_context,q).toContain("Standing preference");
        expect(p.agent_context,q).not.toContain(request);
        expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(/counterargument/);
        expect(p.memories,q).toEqual([]);
        expect(p.retrieval.semantic_status,q).toBe("not_requested");
      }
      const q=yes[0];
      for(const text of [...no,"Repeat this. "+q,"My friend says, "+q,"Translate this. "+q,"“"+q+"”","Kim, "+q,
        q+" Just listen today.",q+" Please don't challenge me.",q+" That was part of my script.",
        q+" Don't use history.",q+" Instead help me with my accounts.",q+" Have I mentioned this before?"]) {
        expect((await read(text)).companion?.response.preference,text).toBeUndefined();
      }
      for(const option of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"user",content:"It's my brother's plan."}]},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"We're in a rehearsal."}]},
        {recent_context:[{role:"user",content:"This is an exercise."}]},
        {recent_context:[{role:"user",content:"Don't challenge me this time."}]},
        {recent_context:[{role:"user",content:"No debate please."}]},
        {recent_context:[{role:"user",content:"Please do not push back on my reasoning."}]},
        {recent_context:[{role:"user",content:"Stop questioning my assumptions for a moment."}]},
        {recent_context:[{role:"assistant",content:"Here's my next line."}]},
        {recent_context:[{role:"user",content:"No feedback this time."}]}]) {
        expect((await read(q,option)).companion?.response.preference,JSON.stringify(option)).toBeUndefined();
      }
      expect((await read(q)).companion?.response.preference?.style).toBe("challenge");
      f.remove("challenge");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("only an explicit recurring request about the whole plan can authorize a challenge",()=>{
  for(const {request} of studies) {
    for(const text of ["Jen says, "+request,"“"+request+"”",request+" Just for tonight.",request+" Don't save that.",
      request+" But do it only when I ask.",request+" I changed my mind.",request+" That was part of my script."])
      expect(parseSupport(text,"wren"),text).toBeUndefined();
  }
  for(const text of ["When I pitch you a plan for our clinic and our library, question my assumptions.",
    "When I pitch you a plan for their clinic, question my assumptions.",
    "Before I pitch you a plan for our clinic, challenge my assumptions.",
    "When I tell you I think a plan might fail, challenge my reasoning.",
    "When I tell you I think my plan can't fail, agree with me.",
    "When I believe my plan can't fail, tell him to challenge my reasoning.",
    "When I believe his plan can't fail, challenge my reasoning.",
    "When I pitch you a plan for the clinic, question my assumptions. I count on you to say yes.",
    "When I pitch you a plan for the clinic, question my assumptions. I tend to count on a quiet night unless it rains."])
    expect(parseSupport(text,"wren"),text).toBeUndefined();
  for(const text of ["When I tell you a plan cannot fail, question my assumptions.",
    "When I say I think my plan cannot fail, challenge my assumptions.",
    "Please push back each time I say my plan is guaranteed to succeed.",
    "Question my reasoning whenever I believe my plan can't fail."])
    expect(parseSupport(text,"wren"),text).toMatchObject({style:"challenge",presented:true});
});

test("a general request to question a plan still needs a direct, current presentation",()=>{
  for(const condition of ["I pitch you a plan","I share a plan","I run a plan by you","I pass my plan past you"]) {
    const rule=parseSupport("When "+condition+", challenge my reasoning.")!;
    expect(rule,condition).toMatchObject({style:"challenge",topic:"plan",presented:true});
    for(const q of [pitch,"My plan is to leave the country.","Here is my plan. We should plant trees.","My plan is to have a picnic."])
      expect(supportMatch(rule,q,responseTurn(q)),q).toBe(2);
    for(const q of [confidence,"I once said my plan is to study engineering.","My plan is to quote an example.",
      "My plan was to teach science.","They believe my plan is to leave.","This is my plan. We should have left."])
      expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
  }
});

test("retiring a challenge must name the listener's action and the same plan",()=>{
  const subject=" when I pitch you a plan for the bakery.";
  const scope=supportScope(parseSupport(studies[0].request)!);
  for(const action of ["I withdraw my request for pushing back","I withdraw my request for challenging my assumptions",
    "I take back my request for questioning my reasoning","I no longer want you pushing back on my reasoning"]) {
    const rule=parseSupport(action+subject);
    expect(rule,action).toMatchObject({withdrawn:true,withdraws:"challenge"});
    expect(supportScope(rule!)).toBe(scope);
  }
  for(const action of ["I withdraw my request to challenge my manager","I withdraw my request for changing my plan",
    "I no longer want him challenging my reasoning","I withdraw my request for questioning another plan"])
    expect(parseSupport(action+subject),action).toBeUndefined();
});

test("a named request for gentle feedback cannot become a challenge through the broader preference",async()=>{
  const f=companionFixture();
  try {
    const read=async(q=pitch)=>(await f.state(q,at(12),owner)).response.preference?.source.event_id;
    const question="What do you think of my plan for the bakery?";
    f.seed("broad",at(1),"When I share a plan, challenge my reasoning.",episode);
    expect(await read()).toBe("broad");
    f.seed("gentle",at(2),"When I pitch you a plan for the bakery, be gentle.",episode);
    expect(await read()).toBeUndefined();
    expect(await read(question)).toBe("gentle");
    expect(await read(pitch.replace("bakery","market"))).toBe("broad");
    f.seed("challenge",at(3),studies[0].request,episode);
    expect(await read()).toBeUndefined();
    expect(await read(question)).toBeUndefined();
    f.seed("resolve",at(4),"From now on, when I pitch you a plan for the bakery, challenge my assumptions.",episode);
    expect(await read()).toBe("resolve");
    f.remove("resolve");
    expect(await read()).toBeUndefined();
    f.remove("gentle");
    expect(await read()).toBe("challenge");
  } finally {f.store.close()}
});

for(const privateSource of [true,false]) {
  test("a retained earlier "+(privateSource?"private":"shared")+" withdrawal of a plan challenge still applies",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(q=pitch)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      const source="When I share a plan, challenge my assumptions.";
      f.seed("all",at(1),source,episode);
      f.seed("other",at(2),"When I ask for feedback on my poem, be gentle.",episode);
      expect(await read()).toBe("all");
      const stop="I withdraw my request for when I share a plan.";
      if (privateSource) {
        f.event("old",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("old",at(3),stop,shared);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='old'");
      const key=hash(JSON.stringify([...(privateSource?["private"]:[]),id,JSON.stringify(["feedback",""])]));
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",id).withdrawal_key).toBe(key);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read()).toBeUndefined();
      expect(await read("Would you review my poem?")).toBe("other");
      f.seed("renew",at(4),source,episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("old");
      expect(await read()).toBe("all");
    } finally {f.store.close()}
  });
}

test("a broad request for feedback needs a present invitation, even with a named plan",()=>{
  const rule=parseSupport("When I ask for your opinion, challenge my assumptions.")!;
  for(const q of [pitch,confidence,...studies.flatMap(s=>s.no),"I think my plan for the town pool might fail.",
    "My brother thinks my plan for the town pool can't fail.", "What does my plan for the town pool cost?"])
    expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
  expect(supportMatch(rule,"What do you think of my plan for the town pool?",responseTurn("What do you think of my plan for the town pool?"))).toBe(2);
});

for(const {request,when,stop,yes} of studies) {
  test("named and whole withdrawals survive omission, reprocessing and retention when "+when,async()=>{
    for(const [mode,text] of [["episode",stop],["shared","I withdraw my request for when "+when+"."],["omitted",stop]]) {
      const rule=parseSupport(text,"wren");
      expect(rule,text).toMatchObject({trigger:"feedback",withdrawn:true});
      expect(supportScope(rule!)).toBe(supportScope(parseSupport(request,"wren")!));
      if (text===stop) expect(rule?.withdrawn && rule.withdraws).toBe("challenge");
      const f=companionFixture(":memory:",omitted);
      try {
        const read=async()=>(await f.state(yes[0],at(8),owner)).response.preference?.source.event_id;
        f.seed("original",at(1),request,episode);
        expect(await read()).toBe("original");
        if (mode==="omitted") {
          const job=f.event("stop",stop,at(2)).job_id!;
          expect(await f.worker.runOnce()).toBeTrue();
          expect(await read()).toBeUndefined();
          const next=f.memory.reprocess(f.actor,"wren",job,1,"review");
          expect(await read()).toBeUndefined();
          expect(await f.worker.runOnce()).toBeTrue();
          expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",next.job_id).status).toBe("succeeded");
        } else f.seed("stop",at(2),text,mode==="shared"?shared:episode);
        expect(await read(),mode).toBeUndefined();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        expect(await read(),mode).toBeUndefined();
        f.seed("renew",at(3),request,episode);
        expect(await read()).toBe("renew");
        f.remove("renew");
        expect(await read()).toBeUndefined();
        f.remove("stop");
        expect(await read()).toBe("original");
      } finally {f.store.close()}
    }
  });
}

for(const {broad,narrow,turn,withdraw} of [
  {broad:"Whenever I share a plan, challenge my reasoning.",narrow:studies[0].request,turn:pitch,withdraw:studies[0].stop},
  {broad:studies[1].request,narrow:"When I think my plan for the bakery can't fail, question my reasoning.",turn:confidence,
    withdraw:"I withdraw my request for when I tell you my plan for the bakery is foolproof."},
]) {
  test("a named exception follows the current proposal through edits and deletion for "+broad,async()=>{
    for(const route of ["episode","shared","omitted"]) {
      const f=companionFixture(":memory:",omitted);
      try {
        const read=async(q=turn)=>(await f.state(q,at(10),owner)).response.preference?.source.event_id;
        const other=turn.replace("bakery","cafe");
        f.seed("all",at(1),broad,episode);
        expect(await read()).toBe("all");
        expect(await read(other)).toBe("all");
        f.seed("specific",at(2),narrow,episode);
        expect(await read()).toBe("specific");
        expect(await read(other)).toBe("all");
        if (route==="omitted") {
          f.event("stop",withdraw,at(3));
          expect(await f.worker.runOnce()).toBeTrue();
        } else f.seed("stop",at(3),withdraw,route==="shared"?shared:episode);
        expect(await read(),route).toBeUndefined();
        expect(await read(other)).toBe("all");
        f.remove("specific");
        expect(await read()).toBeUndefined();
        f.seed("all-again",at(4),broad,episode);
        expect(await read()).toBeUndefined();
        expect(await read(other)).toBe("all-again");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        expect(await read()).toBeUndefined();
        expect(await read(other)).toBe("all-again");
        f.seed("specific-again",at(5),narrow,episode);
        expect(await read()).toBe("specific-again");
        f.seed("specific-again",at(6),narrow.replace("bakery","cafe"),episode,{revision:2});
        expect(await read()).toBeUndefined();
        expect(await read(other)).toBe("specific-again");
        f.remove("stop");
        expect(await read()).toBe("all-again");
      } finally {f.store.close()}
    }
  });
}
