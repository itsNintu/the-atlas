import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"an earlier request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

const lessons=[
  ["Whenever I ask you about astronomy, please use plain words.","astronomy","plain",[
    "I've got an astronomy question. How does a star form?",
    "I have a question about astronomy. What is a lunar eclipse?",
    "Wren, I've got an astronomy question. Why do stars twinkle?",
    "What is astronomy?",
  ],[
    "I've got an astronomy exam. How does a star form?",
    "My friend has an astronomy question. Why do stars twinkle?",
    "I've got an astronomy question. How does an engine work?",
    "I had a question about astronomy. How does a star form?",
    "I have an astronomy question for my son. How does a star form?",
    "I have a question about astronomy. Can you tell her how stars form?",
    "I have a question about astronomy. What telescope should I buy?",
    "I have a question about astronomy. What is a lighthouse? How does a star form?",
    "I have an astronomy question? How does a star form?",
    "I've got an astronomy question. What is a lunar eclipse in technical terms?",
    "Why do stars twinkle?",
  ]],
  ["Please keep your replies short when I ask about bus schedules.","bus schedules","brief",[
    "How do I read a bus schedule?",
    "How can I interpret these symbols on the bus schedule?",
    "How do I read the small numbers in my bus schedule?",
    "What do the dots on bus schedules mean?",
  ],[
    "How do I read an article about the bus schedule?",
    "How do I read his bus schedule?",
    "How does my son read a bus schedule?",
    "How do I read a bus schedule aloud?",
    "How do I read a story on a bus schedule?",
    "How do I find the bus schedules?",
    "How do I read the train schedule?",
    "How do I read the bus schedule app?",
    "How does a bus schedule generator work?",
    "Explain the bus schedule in detail.",
    "Please be thorough. Could you explain the bus schedule?",
    "Go into detail. How do I read the bus schedule?",
    "Explain the bus schedule. I need a long answer this time.",
  ]],
  ["Use simple words when you explain insurance to me.","insurance","plain",[
    "How do insurance premiums work?",
    "Can you explain a car insurance deductible?",
    "What is an insurance copay?",
    "Could you explain insurance?",
  ],[
    "Can you explain my insurance paperwork?",
    "How does an insurance agent work?",
    "Can you explain how an insurance premium calculator works?",
    "How does a deductible work?",
    "How does her insurance work?",
    "My nephew wants to know. How do insurance premiums work?",
    "My friend asked me. How do insurance premiums work?",
    "What does the insurance broker say about insurance?",
    "I bought insurance. How does a calculator work?",
    "Could you explain insurance to my mum?",
    "Please use technical terms. Can you explain how insurance works?",
    "Please use formal terminology. How does an insurance premium work?",
    "Use jargon for this one. How do insurance premiums work?",
  ]],
  ["When I ask questions about mortgages, explain it in simple terms.","mortgages","plain",[
    "How does a mortgage payment work?", "What is a mortgage rate?",
  ],[
    "How do lenders work?", "What is a mortgage broker?", "What is a mortgage payment calculator?",
  ]],
] as const;

for (const [source,topic,style,questions,foils] of lessons) {
  test("an explanation about "+topic+" requires the subject on the current question",async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren");
      expect(rule).toMatchObject({trigger:"explanation",topic,style,revised:false});
      const {decision,e}=f.seed("lesson",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(query:string)=>f.recall(query,at(8),owner);
      for(const query of questions) {
        expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(3);
        expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(rule!));
        const packet=await read(query);
        expect(packet.companion?.response.preference,query).toMatchObject({style,source:{event_id:"lesson",role:"user"}});
        expect(packet.agent_context,query).not.toContain(source);
      }
      for(const query of [...foils,"Please quote this. "+questions[0],questions[0]+" Just listen today."]) {
        expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(0);
        expect((await read(query)).companion?.response.preference,query).toBeUndefined();
      }
    } finally {f.store.close()}
  });
}

test("a subject introduction needs a related explanation in the same message",()=>{
  const questions=[
    ["astronomy","Why do stars twinkle?"], ["biology","How do cells divide?"],
    ["chemistry","How do atoms form ions?"], ["geology","What causes earthquakes?"],
    ["statistics","What is the median?"],
  ];
  for (const [field,expected] of questions) {
    const rule=parseSupport("Whenever I ask about "+field+", please be brief.","wren");
    expect(rule).toBeDefined();
    const intro="I have a question about "+field+". ";
    for (const [,ask] of questions) {
      const q=intro+ask;
      expect(supportMatch(rule!,q,responseTurn(q),[],"wren"),q).toBe(expected===ask ? 3 : 0);
      expect(supportMatch(rule!,ask,responseTurn(ask),[intro],"wren"),ask).toBe(0);
    }
  }
});

test("relaying a question cannot invite a narrow or general explanation preference",async()=>{
  const f=companionFixture();
  try {
    f.seed("broad",at(1),"When you explain things, please be brief.",episode);
    f.seed("narrow",at(2),lessons[2][0],episode);
    const query="How does an insurance deductible work?";
    const read=async(prefix:string)=>(await f.state(prefix+query,at(8),owner)).response.preference?.source.event_id;
    for(const start of ["She asked me.","Tell my friend.","I’m quoting a classmate.","I’m asking on behalf of a customer.",
        "My teacher wants to know.","My brother has a question.","Please repeat the following question."])
      expect(await read(start+" "),start).toBeUndefined();
    for (const start of ["I have another question. ","I finally picked a plan. ",""]) expect(await read(start)).toBe("narrow");
  } finally {f.store.close()}
});

test("a question attributed to someone else, a qualification or a request for one answer cannot set a subject default",()=>{
  for (const source of [
    "When my brother asks about chemistry, explain it in simple terms.",
    "If I ask about your chemistry, use plain words.",
    "Whenever I ask about a map for my brother, use simple words.",
    "When I ask about chemistry tomorrow, keep your answers short.",
    "Whenever I ask about the weather or traffic, use simple terms.",
    "When I ask about this schedule, keep your replies short.",
    "Whenever I ask about something, be brief.",
    "Before I ask about chemistry, explain it in simple terms.",
    "Keep it brief when I ask about a schedule. Just this once.",
    "I asked about chemistry. I usually prefer plain words.",
    "She said “When I ask about chemistry, please use plain words.”",
    "When I ask about schedules, give me a hint.",
    "Whenever I ask about cameras, celebrate with me.",
  ]) expect(parseSupport(source,"wren"),source).toBeUndefined();
});

test("only a protected private owner gets guidance about the named subject",async()=>{
  const f=companionFixture(), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const [source,,,questions]=lessons[1];
    const {id}=f.seed("lesson",at(1),source,episode);
    const app=new App(f.store);
    app.memory=f.memory;
    const read=async (input={},options={})=>{
      const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:req=>app.fetch(req),
        unverified_speaker:false,companion:true,companion_details:true,embedding_wait_ms:0,...options});
      await client.verifyAgent("wren",f.actor.workspace_id);
      return client.beforeTurn({query:questions[0],thread_id:"station",token_budget:220,...input});
    };
    const answer=await read();
    expect(answer.companion?.response.preference).toEqual({style:"brief",source:{
      memory_id:id,client_id:"story",event_id:"lesson",revision:1,role:"user",occurred_at:at(1)}});
    expect(atlasTurnInstructions(answer)).toContain("one or two short sentences");
    expect(atlasTurnInstructions(answer)).not.toContain("bus schedule");
    for(const input of [{withhold_history:true},{reply_style:"task"},{token_budget:1}])
      expect((await read(input)).companion?.response.preference).toBeUndefined();
    for(const config of [{unverified_speaker:true},{companion_details:false}])
      expect((await read({},config)).companion?.response.preference).toBeUndefined();
    f.remove("lesson");
    expect((await read()).companion?.response.preference).toBeUndefined();
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

for(const route of ["episode","shared","omitted"]) for(const [broad,subject,query,other] of [
  ["things","astronomy","I have an astronomy question. How do stars form?","How do volcanoes form?"],
  ["astronomy","planets","I have an astronomy question. What is a planet?","I have an astronomy question. What is a comet?"],
  ["astronomy","stars","I have an astronomy question. Why does a star shine?","I have an astronomy question. What is an orbit?"],
  ["astronomy","galaxies","I have an astronomy question. How does a galaxy form?","I have an astronomy question. What is a moon?"],
  ["geology","volcanoes","I have a geology question. Why does a volcano erupt?","I have a geology question. What causes earthquakes?"],
  ["chemistry","molecules","I have a chemistry question. What is a molecule?","I have a chemistry question. What is an isotope?"],
  ["things","bus schedules","How do I read a bus schedule?","How do I read a train schedule?"],
  ["things","insurance","What is an insurance deductible?","What is an insurance agent?"],
  ["insurance","insurance deductibles","How does an insurance deductible work?","How does an insurance premium work?"],
  ["insurance","car insurance deductibles","How does a car insurance deductible work?","How does a home insurance deductible work?"],
  ["car insurance","insurance premiums","How does a car insurance premium work?","How does a car insurance deductible work?"],
  ["car insurance","deductibles","How does a car insurance deductible work?","How does a car insurance premium work?"],
  ["mortgages","mortgage rates","How does a mortgage rate work?","What is a mortgage payment?"],
]) {
  test("withdrawal via "+route+" for "+subject+" survives removal of the narrower preference",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(text:string)=>(await f.state(text,at(9),owner)).response.preference?.source.event_id;
      f.seed("wide",at(1),"When you explain "+broad+", keep your answers brief.",episode);
      f.seed("narrow",at(2),"Whenever I ask about "+subject+", use simple words.",episode);
      expect(await read(query)).toBe("narrow");
      expect(await read(other)).toBe("wide");
      const stop="I withdraw my request for when I ask about "+subject+".";
      if(route==="omitted") {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(3),stop,route==="episode"?episode:shared);
      expect(await read(query)).toBeUndefined();
      f.remove("narrow");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(query)).toBeUndefined();
      expect(await read(other)).toBe("wide");
      f.remove("stop");
      expect(await read(query)).toBe("wide");
    } finally {f.store.close()}
  });
}

test("a named explanation withdrawal needs a complete condition and the requested action",()=>{
  for(const text of [
    "I withdraw my request to use plain language.",
    "I withdraw my request to use plain language for her when I ask about maps.",
    "I withdraw my request to ask someone to use plain language when I ask about maps.",
    "I withdraw my request to be gentle when I ask about maps.",
    "I withdraw my request for using technical words when I ask about maps.",
    "I withdraw my request for using plain language when I ask my sister about maps.",
    "I withdraw my request for using jargon when I ask about maps.",
    "I withdraw my request for using simple words when I ask about maps and schedules.",
    "I withdraw my request to keep your replies brief when I ask about maps today.",
    "What if I withdraw my request to use simple words when I ask about maps?",
    "I withdraw my request to use plain language when I ask about maps. Actually keep it.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

for (const [action,removed,other] of [
  ["to use plain words","plain","brief"], ["for using plain language","plain","brief"],
  ["to keep your replies short","brief","plain"], ["for keeping your replies short","brief","plain"],
] as const) test("only the stated response is withdrawn "+action,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const style={plain:"use simple words",brief:"keep your replies brief"};
    const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.style;
    const schedule="How do I read a ferry schedule?";
    const change="I withdraw my request "+action+" whenever I ask about ferry schedules.";
    expect(parseSupport(change)).toEqual({trigger:"explanation",topic:"ferry schedules",withdrawn:true,withdraws:removed,revised:true});
    f.seed("wide",at(1),"When you explain things, "+style[removed]+".",episode);
    expect(await read(schedule)).toBe(removed);
    f.event("stop",change,at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(schedule)).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await read(schedule)).toBeUndefined();
    expect(await read("How do I read a bus schedule?")).toBe(removed);
    f.seed("other",at(3),"Whenever I ask about ferry schedules, "+style[other]+".",episode);
    expect(await read(schedule)).toBe(other);
    f.remove("other");
    expect(await read(schedule)).toBeUndefined();
    f.remove("stop");
    expect(await read(schedule)).toBe(removed);
  } finally {f.store.close()}
});

for (const route of ["shared","omitted"]) test("a historical "+route+" explanation marker still blocks the newer plural form",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async()=>(await f.state("How do I read a tide chart?",at(9),owner)).response.preference?.style;
    f.seed("style",at(1),"Whenever I ask about tide charts, use plain language.",episode);
    expect(await read()).toBe("plain");
    const change="I withdraw my request for plain language when we discuss how a tide chart works.";
    if (route==="shared") f.seed("stop",at(2),change,shared);
    else {
      f.event("stop",change,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
    }
    const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
    const old=JSON.stringify(["topic","how a tide chart works"]);
    const key=hash(JSON.stringify([...(route==="shared"?[]:["private"]),id,old,"plain"]));
    f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
    expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",id).withdrawal_key).toBe(key);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read()).toBeUndefined();
    f.remove("stop");
    expect(await read()).toBe("plain");
  } finally {f.store.close()}
});
