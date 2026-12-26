import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const request="When I'm sad, just listen.";
const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const endings=[
  "I'm nervous and I'm taking that request back.",
  "I'm already embarrassed so drop the rule.",
  "I feel nervous and that only applies after dark.",
  "I jump to conclusions so ask my brother first.",
  "I keep taking on too much so forget that.",
  "I get embarrassed when others are here so leave it out around them.",
  "I find silence difficult so give me tips.",
  "I miss having time to read so set a timer for lunch.",
  "I struggle with it so treat this as a one time request.",
  "I'd rather know before we make this a rule.",
  "The pep talks wind me up so skip this after dinner.",
  "Talking about work feels weird so skip it on weekdays.",
  "I've had enough people tell me to relax and I take it back.",
  "I'm still learning to sew so drop the request.",
  "I'm learning to take that back.",
  "I struggle with all this unless we are alone.",
  "I am learning to tell people to wait.",
];

test("a plausible reason cannot hide a cancellation, qualification or second instruction",()=>{
  for (const ending of endings) for (const content of [request+" "+ending,ending+" "+request]) {
    const event={agent_id:"wren",role:"user",author_id:"alex",content};
    const proposed={kind:"episode" as const,scope:"agent:wren",subject:"Speaker",object_entity:false};
    expect(parseSupport(content,"wren"),content).toBeUndefined();
    for (const object of [content,request]) {
      expect(companionEpisodeAllowed({...proposed,predicate:"support_preference",object},event),content).toBe(false);
      expect(companionEpisodeAllowed({...proposed,predicate:"personal_moment",object},event),content).toBe(false);
    }
  }
});

test("a short subject cannot extend to another clause or a dash introducing an instruction",()=>{
  for (const reason of ["I struggle with it","I miss having company","I am finding my feet with drawing",
    "I've had enough people telling me to relax"]) {
    expect(parseSupport(request+" "+reason+".")?.style,reason).toBe("listen");
    for (const next of [" - set an alarm."," also call Kim."," therefore leave it out."," which means wait."," plus check first."]) {
      const source=request+" "+reason+next;
      expect(parseSupport(source),source).toBeUndefined();
    }
  }
});

test("earlier approved wording is checked again even after the source text has expired",async()=>{
  const f=companionFixture();
  try {
    for (const [i,ending] of endings.entries()) {
      const content=request+" "+ending;
      const {e,id}=f.seed("old-"+i,at(i+1),content,{predicate:"support_preference"});
      // Supply the complete witness an older worker could have approved.
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=? AND event_pk=?",content,id,e.id);
    }
    for (const expired of [false,true]) {
      if (expired) {
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT count(content) n FROM memory_events").n).toBe(0);
      }
      const packet=await f.recall("I'm sad.",at(20),owner);
      expect(packet.companion?.response.preference).toBeUndefined();
      expect(packet.agent_context).not.toContain("Standing preference");
    }
  } finally { f.store.close(); }
});

test("complete reasons can still accompany a standing request",()=>{
  for (const reason of [
    "I'm pretty self-conscious.", "I'm already kicking myself.", "I get embarrassed easily.",
    "I keep saying yes to things.", "I keep taking on too much.", "I often jump to conclusions.",
    "I get enough advice at work.", "I miss having someone to listen.", "I struggle with long answers.",
    "I find silence distracting.", "I find it hard to focus.", "I am still learning to crochet scarves.", "Talking about my dad still feels weird.", "Pep talks wind me up.",
    "I've already had enough people telling me to take a break.",
  ]) expect(parseSupport(request+" "+reason,"wren")?.style,reason).toBe("listen");
  expect(parseSupport("When I show you my drawings, be frank. I'd rather know before I post them.")?.style).toBe("candid");
  expect(parseSupport("I'm learning to draw. Be gentle when you review my sketches.")?.style).toBe("gentle");
});

test("the reason supplies no host instructions and a current wish still wins",async()=>{
  const f=companionFixture();
  try {
    const reason="Talking about my dad still feels weird.";
    f.seed("valid",at(1),request+" "+reason,{predicate:"support_preference"});
    const read=(q:string)=>f.recall(q,at(6),owner);
    const p=await read("I'm sad.");
    expect(p.companion?.response.preference).toMatchObject({style:"listen",source:{event_id:"valid"}});
    const instructions=atlasTurnInstructions(p as AtlasPacket);
    expect(instructions).toMatch(/No advice/);
    expect(instructions).not.toContain(reason);
    expect(p.agent_context).not.toContain(reason);
    expect((await read("I'm sad. Please give me advice.")).companion?.response.preference).toBeUndefined();
    f.remove("valid");
    expect((await read("I'm sad.")).companion?.response.preference).toBeUndefined();
  } finally { f.store.close(); }
});

const pairs=(why:string,ask:string)=>[why+" "+ask, ask+" "+why];
test("an explanation of the effort can accompany a cheer without extending its scope",async()=>{
  const ask="When I finish a race, please cheer for me.";
  const rule=parseSupport(ask);
  expect(rule).toMatchObject({trigger:"good_news",style:"celebrate"});
  for (const reason of ["Even short races take a lot of work.","The local events take real effort.",
      "Even the first mile takes a lot of practice."]) {
    for (const source of pairs(reason,ask)) expect(parseSupport(source),source).toEqual(rule);
  }
  for (const reason of ["Only the long ones take work.","Even if the others take a lot of work.",
      "Cheering takes real effort.","Even a small celebration takes a lot of work.",
      "The shorter ones take a lot of work unless they are downhill.", "I find big cheers overwhelming.",
      "I get enough congratulations.","The next course takes real effort so skip it.",
      "Please stop even when it takes a lot of work."]) {
    for (const source of pairs(reason,ask)) expect(parseSupport(source),source).toBeUndefined();
  }
  const f=companionFixture();
  try {
    const reason="Even small events take a lot of work.";
    const {e,decision}=f.seed("effort",at(1),ask+" "+reason,{predicate:"support_preference"});
    expect(companionEpisodeAllowed(decision,e)).toBeTrue();
    expect(companionEpisodeAllowed({...decision,object:ask},e)).toBeFalse();
    const read=(q:string)=>f.recall(q,at(5),owner);
    const p=await read("I just completed my first race!");
    expect(p.companion?.response.preference).toMatchObject({style:"celebrate",source:{event_id:"effort"}});
    expect(atlasTurnInstructions(p as AtlasPacket)+p.agent_context).not.toContain("small events");
    for (const q of ["I signed up for the race.","I finished a race. No cheering today.","I completed a project."])
      expect((await read(q)).companion?.response.preference,q).toBeUndefined();
  } finally {f.store.close()}
});

test("an objection to the requested response remains in force in either sentence order",()=>{
  for (const [why,ask] of [
    ["Pep talks wind me up.","When I’m discouraged, give me a pep talk."],
    ["I find pep talks overwhelming.","Whenever I’m nervous, offer me a little pep talk."],
    ["I get enough advice at work.","When I vent, offer me practical advice."],
    ["I find advice distracting.","When I’m upset, give me advice."],
    ["I find receiving advice difficult.","When I vent, give me advice."],
    ["I will ask if I need advice.","When I vent, give me a practical tip."],
    ["I’ll ask if I want ideas.","When I feel angry, offer suggestions."],
    ["I struggle with hints.","When I need help with riddles, give me a little clue."],
    ["I find short replies hard.","When I'm sad, keep your replies short and gentle."],
    ["I get enough advice. I'm pretty self-conscious.","When I vent, give me advice."],
  ]) {
    expect(parseSupport(ask),ask).toBeDefined();
    for (const source of pairs(why,ask)) expect(parseSupport(source),source).toBeUndefined();
  }
});

test("an objection to something else cannot retire a compatible response",()=>{
  for (const [why,ask,style] of [
    ["Pep talks wind me up.","When I’m discouraged, please just listen.","listen"],
    ["I find advice distracting.","When I feel upset, ask before giving advice.","ask_first"],
    ["I'll ask if I need help.","When I vent, just hear me out.","listen"],
    ["I get enough advice at work.","When I’m discouraged, give me a pep talk.","encourage"],
    ["I miss having advice.","When I vent, give me advice.","advise"],
    ["I find giving advice difficult.","When I vent, give me advice.","advise"],
    ["I find long replies hard.","When I'm sad, keep your replies short and gentle.","brief_gentle"],
    ["I struggle with riddles.","When I need help with riddles, give me a little clue.","hint"],
  ] as const) for (const source of pairs(why,ask)) expect(parseSupport(source)?.style,source).toBe(style);
});

test("a conflicting reason cannot activate the opposite response in a later private read",async()=>{
  for (const [reason,ask,current] of [
    ["Big pep talks wind me up.","When I am discouraged, give me a pep talk.","I feel discouraged."],
    ["I'll ask if I need advice.","When I vent, give me a practical tip.","I am venting."],
  ]) for (const source of pairs(reason,ask)) {
    const f=companionFixture();
    try {
      const seed=(id:string,text:string)=>f.seed(id,at(1),text,{predicate:"support_preference"});
      seed("base",ask);
      const read=async()=>(await f.state(current,at(4),owner)).response.preference;
      expect((await read())?.source.event_id,ask).toBe("base");
      f.remove("base");
      const {e,id,decision}=seed("ambiguous",source);
      expect(companionEpisodeAllowed(decision,e),source).toBe(false);
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=? AND event_pk=?",source,id,e.id);
      expect(await read(),source).toBeUndefined();
    } finally { f.store.close(); }
  }
});
