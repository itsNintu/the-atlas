import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request="Whenever I pitch you a new project idea, challenge my assumptions.";
const reason="Even if it looks promising at first, I want to know where my logic might break down.";
const pitch="I have an idea for a new project. We could exchange seeds, and obviously everyone has room for plants.";
const broad="When I run a project idea by you, question my reasoning.";
const other="Here is my project idea. We could host an exhibition.";

test("a challenge to a new idea is tied to the kind of work and its owner's present recommendation",async()=>{
  const f=companionFixture();
  try {
    const rule=parseSupport(request+" "+reason,"wren");
    expect(rule).toMatchObject({trigger:"feedback",topic:"new project idea",presented:true,style:"challenge"});
    const {decision,e}=f.seed("pitch",at(1),request+" "+reason,episode);
    expect(companionEpisodeAllowed(decision,e)).toBeTrue();
    expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBeFalse();
    const read=(query:string,extra={})=>f.recall(query,at(6),{...owner,...extra});
    for(const q of [pitch,"I've got a new project idea. We should launch a book drive.",
      "Here's my idea for a new project. I could make recycled baskets.",
      "I've got an idea for a new project. We could share tools and surely people need drills.",
      "Let me run a new project idea by you. We could open a library."]) {
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style:"challenge",source:{event_id:"pitch",role:"user"}});
      expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(/counterargument/);
      expect(p.agent_context,q).not.toContain(request);
      expect(p.agent_context,q).not.toContain(q);
      expect(p.memories,q).toEqual([]);
    }
    const opening="I have an idea for a new project. ";
    const action="We could lend books.";
    for(const q of [other,pitch.replace("new project","new club"),pitch.replace("a new project","my existing project"),
      pitch.replace("a new project","our new project"),pitch.replace("I have","My cousin has"),pitch.replace("I have","I had"),
      pitch.replace("I have","We have"),pitch.replace("We could","They could"),pitch.replace("We could","We could have"),
      opening+"We did that last year.",opening+"We could host a sale if everyone agrees.",opening+"Jo says we could lend books.",
      opening+"We could share an idea my friend had.",opening+"We could start a project as requested by Kim.",
      opening+"We could host a workshop even though I have second thoughts.",opening+"We could quote a line by Kim.",
      opening+"We could share a line by Kim.",opening+"We could share her idea.",opening+"We could share an example from Jo.",opening+"We could host an event and ask for volunteers.",
      opening+"We could share tools, and surely everyone wants praise.",opening+"We could host a class, and surely you should agree.",
      opening+"We could host a class, and surely everyone needs you to agree.",opening+"We could host a class, and surely everyone has a different idea.",
      "Please translate this. "+pitch,"Mia, "+pitch,"My friend said, "+pitch,"“"+pitch+"”",pitch+" Don't challenge me this time.",
      pitch+" Just listen.",pitch+" Please forget that.",pitch+" I changed my mind.",opening+action+" I was only joking."])
      expect(supportMatch(rule!,q,responseTurn(q),[],"wren"),q).toBe(0);
    for(const extra of [{withhold_history:true},{companion_details:false},{token_budget:1},{reply_style:"task"},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
      {recent_context:[{role:"user",content:"This is my partner’s idea."}]},
      {recent_context:[{role:"user",content:"I borrowed this idea."}]},
      {recent_context:[{role:"user",content:"I copied her idea."}]},
      {recent_context:[{role:"user",content:"This idea came from my neighbor."}]},
      {recent_context:[{role:"user",content:"The next idea is a quote."}]},
      {recent_context:[{role:"user",content:"I copied a project idea from my partner."}]},
      {recent_context:[{role:"user",content:"This is her idea for a new project."}]},
      {recent_context:[{role:"user",content:"Please skip the criticism."}]},
      {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
      expect((await read(pitch,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
    for (const content of ["I borrowed a sketch from Jo.","I copied a story idea from Jo."])
      expect((await read(pitch,{recent_context:[{role:"user",content}]})).companion?.response.preference?.style).toBe("challenge");
    f.remove("pitch");
    expect((await read(pitch)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("a reason for challenging the owner's thinking cannot create, qualify or reverse that instruction",()=>{
  const intro="Each time I run a new club idea by you, push back on my reasoning.";
  for(const explanation of [reason,"I’d like to hear where my reasoning might fall apart.",
    "Even if it sounds easy, I would like to know where my argument could go wrong."]) {
    const rule=parseSupport(intro+" "+explanation,"wren");
    expect(rule,explanation).toMatchObject({style:"challenge",topic:"new club idea",presented:true});
    const q="I've got an idea for a new club. We could trade records on Saturdays, and surely everyone has time to spare.";
    expect(supportMatch(rule!,q,responseTurn(q),[],"wren")).toBe(3);
    for(const kind of ["my club","our club","my existing club","a new service"]) {
      const compared=q.replace("a new club",kind);
      expect(supportMatch(rule!,compared,responseTurn(compared),[],"wren"),kind).toBe(0);
    }
  }
  for(const source of [reason,"Maybe "+request,request+" Maybe "+reason,request+" I might want some feedback.",request+" "+reason+" Only on weekends.",
    "Please always challenge my assumptions. "+reason,
    request.replace("I pitch","I might pitch")+" "+reason,request.replace("challenge","I might want you to challenge")+" "+reason,
    request.replace("challenge my assumptions","be gentle")+" "+reason,request+" "+reason.replace("my logic","their logic"),
    request+" "+reason.replace("Even if","Only if"),request+" "+reason.replace("I want","My sister wants"),
    request+" "+reason.replace("I want","I used to want"),request+" "+reason+" Don't save that.",
    request.replace("I pitch you","I pitch her"),request.replace("I pitch","they pitch"),"“"+request+" "+reason+"”",
    "My sister said "+request+" "+reason,request.replace("Whenever","Before"),"I withdraw my request for when I pitch you a new project idea. "+reason])
    expect(parseSupport(source,"wren"),source).toBeUndefined();
  for(const source of ["When I ask for feedback on new project ideas, challenge my assumptions.",
    "Whenever I ask for your opinion, be direct.","When I share an idea, challenge my reasoning.",
    "Whenever I pitch you an idea for my project, question my reasoning.",request.replace("challenge my assumptions","be gentle")]){
    const rule=parseSupport(source,"wren")!;
    expect(rule,source).toBeDefined();
    expect(supportMatch(rule,pitch,responseTurn(pitch),[],"wren"),source).toBe(0);
  }
});

for(const mode of ["episode","marker","older marker","earlier short marker"]) test(mode+" keeps a withdrawn challenge from falling back to a broader idea",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q=pitch)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    const stop="I withdraw my request to question my assumptions when I pitch you an idea for a new project.";
    expect(supportScope(parseSupport(stop)!)).toBe(supportScope(parseSupport(request)!));
    f.seed("wide",at(1),broad,episode);
    expect(await read()).toBe("wide");
    f.seed("new",at(2),request,episode);
    expect(await read()).toBe("new");
    expect(await read(other)).toBe("wide");
    if (mode==="episode") f.seed("retire",at(3),stop,episode);
    else {
      f.event("retire",stop,at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      if (mode==="older marker" || mode==="earlier short marker") {
        const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='retire'");
        const name=mode==="older marker"?"idea for a new project":"new project";
        const key=hash(JSON.stringify(["private",id,JSON.stringify(["feedback",name]),"challenge"]));
        f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      }
    }
    expect(await read()).toBeUndefined();
    f.remove("new");
    f.seed("repeat",at(4),broad,episode);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='retire'").content).toBeNull();
    expect(await read()).toBeUndefined();
    expect(await read(other)).toBe("repeat");
    f.seed("renew",at(5),request,episode);
    expect(await read()).toBe("renew");
    f.remove("renew");
    expect(await read()).toBeUndefined();
    f.remove("retire");
    expect(await read()).toBe("repeat");
  } finally {f.store.close()}
});

test("an invitation about an existing club keeps its original target",()=>{
  const query="Here is my idea for my chess club. We should meet on Fridays.";
  const rule=parseSupport("Whenever I pitch you an idea for my chess club, challenge my assumptions.","wren")!;
  expect(rule).toMatchObject({trigger:"feedback",topic:"idea for my chess club",presented:true,style:"challenge"});
  expect(supportMatch(rule,query,responseTurn(query),[],"wren")).toBe(3);
  for(const target of ["our chess club","a new club","my club","a club","a new chess club"]) {
    const other=query.replace("my chess club",target);
    expect(supportMatch(rule,other,responseTurn(other),[],"wren"),target).toBe(0);
  }
});

test("a request for a gentler review and unresolved conflicts still block a broader challenge",async()=>{
  const f=companionFixture();
  try {
    const read=async(q=pitch)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    f.seed("wide",at(1),broad,episode);
    f.seed("gentle",at(2),"When I pitch you an idea for a new project, be gentle.",episode);
    expect(await read()).toBeUndefined();
    const invited="Could you review my new project idea?";
    expect(await read(invited)).toBe("gentle");
    f.seed("conflict",at(3),request,episode);
    expect(await read()).toBeUndefined();
    expect(await read(invited)).toBeUndefined();
    f.seed("clear",at(4),"From now on, whenever I pitch you a new project idea, challenge my assumptions.",episode);
    expect(await read()).toBe("clear");
    expect(await read(other)).toBe("wide");
  } finally {f.store.close()}
});
