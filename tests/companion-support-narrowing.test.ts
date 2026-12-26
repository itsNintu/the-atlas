import {expect,test} from "bun:test";
import {currentSupportConditions,parseSupport} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const privateOwner={unverified_speaker:false,companion_details:true,token_budget:230};
const request={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"a prior request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

test("a habit in the reason cannot turn a single request into a standing one",async()=>{
  const f=companionFixture();
  try {
    for (const [index,text] of [
      "I'm usually nervous. Please just listen.",
      "I'm always nervous. Please give me advice.",
      "Please give me advice. I always jump to conclusions.",
      "Just listen. I'm usually embarrassed.",
    ].entries()) {
      expect(parseSupport(text),text).toBeUndefined();
      f.seed("once"+index,at(index+1),text,request);
      expect((await f.state("I'm upset.",at(9),privateOwner)).response.preference).toBeUndefined();
    }
    for (const text of ["From now on, please listen.","As a rule, just listen.","Please always listen."]) {
      expect(parseSupport(text),text).toMatchObject({trigger:"general",style:"listen"});
    }
  } finally {f.store.close()}
});

const matrix=[
  ["When I need help choosing a class, ask about my priorities.", "I need help choosing an evening class",
    "Which evening class should I take?", "Which morning class should I take?"],
  ["Whenever I ask you to help me choose a job, ask what matters most.", "I need help choosing summer jobs",
    "Help me choose between two summer jobs.", "Help me choose between two weekend jobs."],
  ["When you explain engines, use plain words.", "you explain diesel engines",
    "How does a diesel engine work?", "How does a steam engine work?"],
  ["When you explain things, use plain words.", "you explain cameras",
    "What does aperture do inside a camera?", "What does the mirror do inside a telescope?"],
  ["When I need help with algebra, give me a hint.", "I need help with algebra problems",
    "I need help with an algebra problem.", "I need help with an algebra equation."],
  ["When I need help with geometry, give me a clue.", "I need help with geometry exercises",
    "I'm stuck on a geometry exercise. How do I solve it?", "I'm stuck on a geometry problem. How do I solve it?"],
  ["When you explain things, use plain words.", "you explain engines",
    "How does a diesel engine work?", "How does a diesel engine controller work?"],
  ["When you explain things, use plain words.", "you explain engines",
    "How does an engine move a car?", "How does a motor move a car?"],
  ["When you explain things, use plain words.", "you explain engines",
    "What does the piston do in my diesel engine?", "What does the mirror do in my camera?"],
  ["When you explain things, use plain words.", "you explain cameras",
    "How do the shutters on a film camera move?", "How do the shutters on a window move?"],
  ["When you explain things, use plain words.", "you explain motors",
    "Could you explain how a motor turns a fan?", "Could you explain how a motor controller turns a fan?"],
  ["When you explain things, use plain words.", "you explain sensors",
    "Walk me through sensors.", "Walk me through sensor calibration."],
  ["When you explain things, use plain words.", "you explain cameras",
    "What's a camera?", "What's a camera bag?"],
  ["When you explain engines, use plain words.", "you explain diesel engines",
    "How do valves in diesel engines affect speed?", "How do valves in steam engines affect speed?"],
  ["When you explain things, use plain words.", "you explain steam engines",
    "What does a piston in a steam engine do?", "What does a piston in a diesel engine do?"],
  ["When you explain things, use plain words.", "you explain telescopes",
    "How do telescopes focus light?", "How does a telescope dealer move a telescope?"],
  ["When you explain things, use plain words.", "you explain batteries",
    "Explain circuits. Walk me through batteries.", "Explain batteries. What is a circuit?"],
  ["When I ask you to help me choose, ask me about my priorities.", "I need help choosing a place to stay",
    "Which place should I book? One is a hotel.", "Which place should I book? One is a concert venue."],
  ["Whenever I ask for your opinion, be gentle.", "I show you a draft email",
    'Here is my proposed reply to my manager. "Call me." Is that too much?', 'Here is my caption. "Email me." How does it sound?'],
  ["Whenever I ask for your opinion, be gentle.", "I ask for feedback on messages",
    "What do you think of my draft email?", "What do you think of my draft essay?"],
  ["Whenever I ask for your opinion, be gentle.", "I ask for feedback on responses",
    "How does my proposed response sound?", "How does my proposed message sound?"],
  ["Whenever I ask for your opinion, be gentle.", "I ask for feedback on watercolors",
    "Please review my watercolor painting.", "Please review my acrylic painting."],
  ["Whenever I ask for your opinion, be gentle.", "I ask for feedback on paintings",
    "What do you think of my watercolor painting?", "What do you think of my charcoal drawing?"],
  ["Whenever I ask for your opinion, be gentle.", "I ask for feedback on watercolor paintings",
    "How does my watercolor painting look?", "How does my oil painting look?"],
  ["When I ask you to help me choose, ask me about my priorities.", "I need help choosing a class",
    "Which evening class should I take?", "Which apartment should I choose?"],
  ["Whenever I need help, give me a hint.", "I need help with geometry",
    "I need help with a geometry problem.", "I need help with an algebra problem."],
];

for (const [source,occasion,query,other] of matrix) for (const mode of ["private","published","omitted"]) {
  test("a narrower "+mode+" withdrawal cannot expose a wider preference — "+query,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("original",at(1),source,request);
      const cancelled="I withdraw my request for when "+occasion+".";
      expect(parseSupport(cancelled)?.withdrawn,cancelled).toBe(true);
      const read=async(q:string)=>(await f.state(q,at(10),privateOwner)).response.preference?.source.event_id;
      expect(await read(query)).toBe("original");
      expect(await read(other)).toBe("original");
      expect(await read("I'm in immediate danger. "+query)).toBeUndefined();
      if (mode==="omitted") {
        f.event("stop",cancelled,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("stop",at(2),cancelled,mode==="private"?request:shared);
      expect(await read(query)).toBeUndefined();
      expect(await read(other)).toBe("original");
      expect(await read(query.replace(" ","\n"))).toBeUndefined();
      expect(await read(query.replace(" ","\t"))).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(query)).toBeUndefined();
      expect(await read(other)).toBe("original");
      f.remove("stop");
      expect(await read(query)).toBe("original");
    }finally{f.store.close()}
  });
}

test("a named task can have its own response, change of mind and edit",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("general",at(1),matrix[0][0],request);
    const narrower="When I need help choosing evening classes, offer me one practical step.";
    f.seed("specific",at(2),narrower,request);
    const read=async(q=matrix[0][2])=>(await f.state(q,at(8),privateOwner)).response.preference?.source.event_id;
    expect(await read()).toBe("specific");
    expect(await read(matrix[0][3])).toBe("general");
    f.event("withdraw","I withdraw my request for when I need help choosing an evening class.",at(3));
    await f.worker.runOnce();
    expect(await read()).toBeUndefined();
    expect(await read(matrix[0][3])).toBe("general");
    f.seed("renew",at(4),"From now on, when I need help choosing an evening class, ask about my priorities.",request);
    expect(await read()).toBe("renew");
    f.remove("renew");
    expect(await read()).toBeUndefined();
    f.event("withdraw","I withdraw my request for when I need help choosing a morning class.",at(5),{revision:2});
    await f.worker.runOnce();
    expect(await read()).toBe("specific");
    expect(await read(matrix[0][3])).toBeUndefined();
  }finally{f.store.close()}
});

test("an overflow of potential conditions cannot hide a specific refusal",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("broad",at(1),"When you explain things, use plain words.",request);
    f.event("stop","I withdraw my request for when you explain engines.",at(2));
    expect(await f.worker.runOnce()).toBe(true);
    const q="I'm tired. I feel nervous. I'm lonely. How does a diesel engine work?";
    expect((await f.state(q,at(7),privateOwner)).response.preference).toBeUndefined();
  }finally{f.store.close()}
});

test("the subject limit withholds a preference even when the refusal would be near the end",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("broad",at(1),"When you explain things, use plain words.",request);
    f.event("stop","I withdraw my request for when you explain sensors.",at(2));
    expect(await f.worker.runOnce()).toBe(true);
    const read=async(text:string)=>(await f.state(text,at(7),privateOwner)).response.preference?.source.event_id;
    const detailed="Explain how pistons in train engines on tracks under bridges at stations turn wheels on tracks with sensors.";
    expect(currentSupportConditions(detailed,"wren")).toBeUndefined();
    expect(await read(detailed)).toBeUndefined();
    expect(await read("Explain how pistons in train engines turn wheels.")).toBe("broad");
  }finally{f.store.close()}
});
