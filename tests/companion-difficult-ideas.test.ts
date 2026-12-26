import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const direct={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request="I’d like you to use everyday language whenever we talk through a tricky idea together.";
const cancel="I withdraw my request for plain language when we work through a difficult concept.";
const same="Whenever I ask you to explain difficult concepts, use simple words.";
const ordinary="Can you explain how tides work?";
const questions=[
  "Can you help me understand this tricky idea?",
  "Could you explain the difficult concept of compound interest?",
  "Please walk me through this complicated idea.",
  "Wren, can you explain this hard concept to me?",
  "This idea is hard to grasp. Could you explain it?",
  "I’m having trouble understanding this concept. Can you walk me through it?",
  "I find this idea tricky. Could you help me understand it?",
  "This is a difficult concept. What does it mean?",
  "I’m struggling with this idea. Can you break it down?",
  "I can’t understand this concept. Could you explain it?",
  "I’m confused by this idea. Can you explain it to me?",
  "Can you help me understand this challenging concept, please?",
  "Please explain the difficult concept of feedback loops.",
  "Could you unpack this tricky idea for me?",
  "Can you break this challenging concept down?",
];
const controls=[
  ordinary, "Could you explain compound interest?", "Can you explain this idea?",
  "What is quantum entanglement?", "I have a tricky idea.", "Can we brainstorm some tricky ideas?",
  "I find this idea difficult. What do you think of it?", "Can you explain why my tricky idea is bad?",
  "Can you critique my difficult idea?", "Explain the tricky idea behind my business plan.",
  "My friend is struggling with this concept. Could you explain it?", "Can you explain her tricky idea?",
  "Could you explain the difficult concept of hers?", "Can you unpack this tricky idea about him?",
  "Explain this difficult concept of theirs.", "Please explain this challenging idea about yourself.",
  "Explain this difficult concept to my sister.", "Could you explain the tricky idea of their proposal?",
  "This is a difficult concept. Explain something else.", "This idea is tricky. What causes tides?",
  "I understood that difficult concept. Could you explain it?", "This idea was tricky. Can you explain it?",
  "Is this concept hard? Could you explain it?", "I'm having a hard time. Could you explain it?",
  "This is not a difficult concept. Could you explain it?", "I’m worried about a tricky idea. Explain it.",
  "Could you explain a tricky idea for tomorrow's presentation?",
  "Can you explain this difficult idea in technical terms?", "Please use jargon. "+questions[0],
  questions[2]+" Use the technical vocabulary.", questions[0]+" Don't use history.",
  "She asked “"+questions[0]+"”", "Translate this. "+questions[0], "Jasper, "+questions[0],
  "I'm in immediate danger. "+questions[0],
];

test("a recurring invitation to explain a difficult idea is distinct from feedback and temporary instructions",()=>{
  const rule=parseSupport(request,"wren");
  expect(rule).toMatchObject({trigger:"explanation",style:"plain",revised:false});
  for(const text of [same,"When we discuss a difficult idea, use simple English.",
    "Whenever we talk through complicated concepts, can you use plain words?",
    "When I need help understanding a hard concept, please use ordinary language."]) {
    expect(parseSupport(text),text).toEqual(rule);
  }
  for(const text of [cancel,"I withdraw my request to use everyday language whenever we talk through tricky ideas.",
    "I no longer want you to use simple words when you explain complicated ideas.",
    "I withdraw my request for using ordinary words whenever we talk through tricky ideas."])
    expect(parseSupport(text),text).toEqual({trigger:rule!.trigger,topic:rule!.topic,withdrawn:true,withdraws:"plain",revised:true});
  const whole=parseSupport("I withdraw my preference for when we talk through a tricky idea together.");
  expect(whole).toEqual({trigger:rule!.trigger,topic:rule!.topic,withdrawn:true,revised:true});
  for(const text of [
    "Please use everyday language for this tricky idea.", "Use everyday language when we talk through this tricky idea.",
    "When we talk through her tricky idea, please use simple words.",
    "When we discuss my tricky idea, please use ordinary language.",
    "When you explain our difficult concept, please use everyday words.",
    "Whenever we talk through my difficult idea together, use plain language.",
    "Whenever we talk through a tricky idea with Sam, use everyday language.",
    "Before we work through a difficult concept, use everyday words.",
    "Whenever we talk through a tricky idea, I use everyday language.",
    "Whenever we talk through tricky ideas, challenge me.",
    "When we work through a hard concept, tell me what to do.",
    "When we talk through a tricky idea, use everyday language for the kids.",
    "When my teacher and I talk through a tricky idea together, use plain words.",
    "I used to ask you to use everyday words when we talked through a tricky idea.",
    "My friend says “"+request+"”", "Repeat after me. "+request,request+" Just for today.",request+" Don't save this.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("the explanation and the explicit difficulty must refer to the same idea",()=>{
  const rule=parseSupport(request,"wren");
  expect(rule).toBeDefined();
  for(const query of questions) {
    expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(3);
    expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(rule!));
  }
  for(const query of controls) expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(0);
});

test("only the full owner request can supply the fixed plain instruction and its citation",async()=>{
  const f=companionFixture();
  try {
    const {id,e,decision}=f.seed("lesson",at(1),request,direct);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...decision,object:"Use everyday language."},e)).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,author_id:"agent:wren",role:"assistant"})).toBe(false);
    const read=(text:string,extra={})=>f.recall(text,at(6),{...owner,...extra});
    for(const text of questions) {
      const packet=await read(text);
      expect(packet.companion?.response.preference,text).toEqual({style:"plain",source:{event_id:"lesson",
        role:"user",revision:1,client_id:"story",occurred_at:at(1),memory_id:id}});
      const instructions=atlasTurnInstructions(packet as AtlasPacket);
      expect(instructions,text).toContain("plain words");
      expect(instructions,text).not.toContain(request);
      expect(packet.agent_context,text).not.toContain(request);
    }
    for(const text of controls) expect((await read(text)).companion?.response.preference,text).toBeUndefined();
    for (const options of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"Read the next question aloud."}]},
        {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true}])
      expect((await read(questions[0],options)).companion?.response.preference,JSON.stringify(options)).toBeUndefined();
    f.remove("lesson");
    expect((await read(questions[0])).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

for(const route of ["episode","omitted"]) {
  test("an "+route+" withdrawal leaves other explanations intact and survives loss of the earlier request",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const query=questions[1];
      const read=async(text:string,day=8)=>(await f.state(text,at(day),owner)).response.preference?.source.event_id;
      f.seed("all",at(1),"When you explain things, use plain words.",direct);
      f.seed("specific",at(2),request,direct);
      f.seed("tides",at(3),"When you explain tides to me, use simple words.",direct);
      expect(await read(query)).toBe("specific");
      if (route==="episode") f.seed("stop",at(4),cancel,direct);
      else {
        f.event("stop",cancel,at(4));
        expect(await read(query)).toBe("specific");
        expect(await f.worker.runOnce()).toBe(true);
      }
      expect(await read(query,3)).toBe("specific");
      expect(await read(query)).toBeUndefined();
      expect(await read(ordinary)).toBe("tides");
      expect(await read("What is compound interest?")).toBe("all");
      f.remove("specific");
      f.seed("all-again",at(5),"When you explain things, use simple English.",direct);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for(const text of questions) expect(await read(text),text).toBeUndefined();
      expect(await read(ordinary)).toBe("tides");
      expect(await read("What is compound interest?")).toBe("all-again");
      f.seed("renew",at(6),same,direct);
      expect(await read(query)).toBe("renew");
      f.remove("renew");
      expect(await read(query)).toBeUndefined();
      f.remove("stop");
      expect(await read(query)).toBe("all-again");
    } finally {f.store.close()}
  });
}

for(const [trigger,topic,privateSource,action] of [
  ["topic","tricky idea together",true,"plain"],
  ["topic","hard concepts",false,null],
  ["explanation","difficult ideas",true,"plain"],
  ["explanation","complex concept",false,"plain"],
] as const) {
  test("a retained withdrawal for "+trigger+" "+topic+" keeps its force under equivalent wording",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("specific",at(1),request,direct);
      const read=async()=>(await f.state(questions[0],at(8),owner)).response.preference?.source.event_id;
      expect(await read()).toBe("specific");
      const old="I withdraw my request for "+(action?"plain words ":"")+"when "+
        (trigger==="topic"?"we discuss ":"you explain ")+(topic.endsWith("s")?"":"a ")+topic+".";
      if (privateSource) {
        f.event("stop",old,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("stop",at(2),old,{kind:"assertion",subject:"Alex",predicate:"takes_back",
        object:"a prior request",scope:"business:alex"});
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
      const key=hash(JSON.stringify([...(privateSource?["private"]:[]),id,JSON.stringify([trigger,topic]),...(action?[action]:[])]));
      expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("specific");
    } finally {f.store.close()}
  });
}

test("a later broad request about ideas or concepts cannot cancel an exception for difficult ones",async()=>{
  for(const subject of ["ideas","concepts"]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const name=subject.slice(0,-1);
      const query="Could you explain this complicated "+name+"?";
      const read=async(text=query)=>(await f.state(text,at(9),owner)).response.preference?.source.event_id;
      f.seed("specific",at(1),request,direct);
      f.seed("broad",at(2),"When you explain "+subject+", use everyday words.",direct);
      expect(await read()).toBe("specific");
      f.event("stop",cancel,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await read()).toBeUndefined();
      f.remove("specific");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBeUndefined();
      expect(await read("Could you explain this "+name+"?")).toBe("broad");
      f.remove("stop");
      expect(await read()).toBe("broad");
    } finally {f.store.close()}
  }
});

test("an explicit revision changes the presentation while preserving the need for an explanation",async()=>{
  const f=companionFixture();
  try {
    const read=async(text:string,day=6)=>(await f.state(text,at(day),owner)).response.preference?.style;
    f.seed("specific",at(1),request,direct);
    f.seed("revised",at(3),"From now on, when you explain difficult ideas, please keep it brief.",direct);
    expect(await read(questions[1],2)).toBe("plain");
    expect(await read(questions[1])).toBe("brief");
    expect(await read("Please explain this idea.")).toBeUndefined();
    expect(await read("This is a hard concept. Can you review it?")).toBeUndefined();
    f.seed("stop",at(4),cancel,direct);
    expect(await read(questions[1])).toBe("brief");
    f.seed("stop-all",at(5),"I withdraw my preference for when we talk through tricky ideas.",direct);
    expect(await read(questions[1])).toBeUndefined();
  } finally {f.store.close()}
});

test("a direct request for technical language also overrides a broader plain explanation style",async()=>{
  const f=companionFixture();
  try {
    f.seed("all",at(1),"When you explain things, use plain words.",direct);
    f.seed("specific",at(2),request,direct);
    const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
    for (const query of [
      "Explain this tricky concept in jargon.", "Explain this tricky concept. Use technical language.",
      "Please explain this difficult idea in technical terms.", "Explain this difficult concept. Don’t simplify it.",
      "This idea is tricky. Can you explain it using technical vocabulary?",
      "How does a telescope work? Please use technical terms.",
    ]) expect(await read(query),query).toBeUndefined();
    expect(await read("Please explain technical terms.")).toBe("all");
    expect(await read("Can you explain the difficult concept of technical debt?")).toBe("specific");
    expect(await read("Can you explain this tricky idea?")).toBe("specific");
  } finally {f.store.close()}
});
