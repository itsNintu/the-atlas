import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"a prior request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

const examples=[
  {
    source:"Whenever we talk about waves, use everyday words with me, please.",
    condition:"we discuss waves",topic:"waves",trigger:"topic",
    reports:[
      "I don't understand why the wave is so much higher when there's a strong wind.",
      "Wren, I still don't understand why the waves are bigger.",
      "I can't understand how a wave works.",
    ],
    controls:[
      "I don't understand why the wind is so much stronger when there are waves.",
      "I don't understand why the wave machine is faster.",
      "I don't understand why the wave is higher for my sister.",
      "I didn't understand why the wave was higher.",
      "I don't understand why my wave is higher.",
      "I don't understand why the wave is higher and the cloud is darker.",
      "I don't understand why the wave is higher when there's a camera in the room.",
    ],
  },
  {
    source:"Please always use plain language with me when the subject is how chemical reactions work.",
    condition:"the subject is how chemical reactions work",topic:"chemical reactions",trigger:"explanation",
    reports:[
      "I can't make sense of how atoms turn into molecules in a chemical reaction.",
      "I cannot understand how chemicals are converted into gas in a chemical reaction.",
      "I do not understand how chemical reactions work.",
    ],
    controls:[
      "I can't make sense of how atoms turn into molecules in a reaction.",
      "I can't make sense of how atoms turn into molecules in a nuclear reaction.",
      "I can't make sense of the entry about chemical reactions in the index.",
      "I can't make sense of how atoms turn into molecules in a chemical reaction diagram.",
      "I can't make sense of how he changes water into gas in a chemical reaction.",
      "I cannot understand how chemical reactions work for my friend.",
      "I can't make sense of how atoms turn into molecules outside a chemical reaction.",
    ],
  },
] as const;

for (const {source,topic,trigger,reports,controls} of examples)
  test("a first-person learning report needs its own named subject for "+topic,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren");
      expect(rule).toMatchObject({trigger,topic,style:"plain",revised:false});
      const {decision,e,id}=f.seed("lesson",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(query:string,extra={})=>f.recall(query,at(8),{...owner,...extra});
      for (const text of reports) {
        expect(supportMatch(rule!,text,responseTurn(text),[],"wren"),text).toBe(3);
        expect(currentSupportConditions(text,"wren")?.map(supportScope),text).toContain(supportScope(rule!));
        const packet=await read(text);
        expect(packet.companion?.response.preference,text).toEqual({style:"plain",source:{
          memory_id:id,client_id:"story",event_id:"lesson",revision:1,role:"user",occurred_at:at(1)}});
        const instructions=atlasTurnInstructions(packet as AtlasPacket);
        expect(instructions).toContain("plain words");
        expect(instructions).not.toContain(topic);
        expect(packet.agent_context).not.toContain(source);
      }
      const report=reports[0];
      for(const text of [...controls,"I know. "+report,"My brother said “"+report+"”","Please repeat this. "+report,
          "Nora, "+report,report+" Please use technical terms.",report+" I've figured it out.",report+" Just listen.",
          report.replace("I ","They "),report.replace("I ","Yesterday I "),report.replace("."," in technical terms.")]) {
        expect(supportMatch(rule!,text,responseTurn(text),[],"wren"),text).toBe(0);
        expect((await read(text)).companion?.response.preference,text).toBeUndefined();
      }
      for(const extra of [{token_budget:1},{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{companion_details:false},
          {reply_style:"task"},{recent_context:[{role:"assistant",content:"Repeat after me."}]},
          {recent_context:[{role:"user",content:"My teacher wants to know."}]}])
        expect((await read(report,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      for (const content of ["Please use technical terms.","Don't simplify this.","I want technical language for the next question.",
          "I am preparing my script.","She said:","My niece wrote the following:","My friend is typing.",
          "You can respond to my teacher directly.","What does your sister want to ask?"])
        expect((await read(report,{recent_context:[{role:"user",content}]})).companion?.response.preference,content).toBeUndefined();
      f.remove("lesson");
      expect((await read(report)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

test("a lesson about an impersonal subject cannot come from a personal, borrowed or temporary condition",()=>{
  const report="I can't understand how a camera works.";
  for(const condition of ["I miss my cameras","we discuss my cameras","I think about cameras","I talk about my cameras",
      "you explain our cameras","we talk about our cameras","we discuss a book about cameras"]) {
    const rule=parseSupport("Whenever "+condition+", please use plain words.","wren");
    if(rule) expect(supportMatch(rule,report,responseTurn(report),[],"wren"),condition).toBe(0);
  }
  for(const item of ["my cameras","our cameras","his cameras","cameras for my niece","cameras and motors",
      "cameras or engines","things","their projects","this camera","cameras today","cameras in school"])
    expect(parseSupport("Always use simple words when the subject is how "+item+" work.","wren"),item).toBeUndefined();
  for(const action of ["offer one practical step","celebrate with me","give me a hint"]) {
    const rule=parseSupport("When we discuss cameras, "+action+".","wren");
    if(rule) expect(supportMatch(rule,report,responseTurn(report),[],"wren"),action).toBe(0);
  }
  const earlier=parseSupport(examples[0].source,"wren")!;
  for(const query of ["I want to talk about waves.","I miss the waves."])
    expect(supportMatch(earlier,query,responseTurn(query),[],"wren"),query).toBe(2);
});

for (const route of ["episode","shared","omitted"]) for(const {condition,source,reports,topic} of examples)
  test("withdrawal via "+route+" survives expiry and an unrelated renewal for "+topic,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query=reports[0] as string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
      const broad="When you explain things, use plain words.";
      f.seed("general",at(1),broad,episode);
      f.seed("specific",at(2),source,episode);
      expect(await read()).toBe("specific");
      const action=route==="omitted" ? "to use plain words" : "for plain language";
      const stop="I withdraw my request "+action+" when "+condition+".";
      expect(parseSupport(stop,"wren")).toMatchObject({withdrawn:true,topic,withdraws:"plain"});
      if(route==="omitted") {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(3),stop,route==="episode"?episode:shared);
      expect(await read()).toBeUndefined();
      f.remove("specific");
      f.seed("broad",at(4),broad,episode);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read()).toBeUndefined();
      expect(await read("I don't understand how a telescope works.")).toBe("broad");
      f.seed("renew",at(5),source,episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      if (route==="shared") {
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
        expect(await read()).toBe("broad");
        f.store.run("INSERT INTO memory_grants VALUES (?,'business:alex','read')",f.actor.id);
        expect(await read()).toBeUndefined();
      }
      f.remove("stop");
      expect(await read()).toBe("broad");
    } finally {f.store.close()}
  });

for (const route of ["episode","shared","omitted"]) for (const [source,condition] of [
  ["we discuss a wave","we talk about waves"],["we discuss waves","we talk about a wave"],
  ["we discuss waves","you explain a wave"],["you explain waves","we discuss a wave"],
]) test("only a later matching lesson renews "+condition+" via "+route+" for "+source,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(query=examples[0].reports[0] as string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
    const request="Whenever "+source+", use plain words.";
    f.seed("lesson",at(1),request,episode);
    expect(await read()).toBe("lesson");
    const stop="I withdraw my request for when "+condition+".";
    if (route==="omitted") {
      f.event("cancel",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
    } else f.seed("cancel",at(2),stop,route==="shared"?shared:episode);
    expect(await read()).toBeUndefined();
    f.seed("at-same-time",at(2),request,episode);
    f.seed("new-topic",at(3),"When we discuss cameras, use plain words.",episode);
    expect(await read()).toBeUndefined();
    expect(await read("I can't understand how a camera works.")).toBe("new-topic");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='cancel'").content).toBeNull();
    expect(await read()).toBeUndefined();
    f.seed("renew",at(4),request,episode);
    expect(await read()).toBe("renew");
    f.remove("renew");
    expect(await read()).toBeUndefined();
    f.remove("cancel");
    expect(await read()).toBe("at-same-time");
  } finally {f.store.close()}
});

test("a competing lesson cannot be resolved by recency or a personal discussion",async()=>{
  const f=companionFixture();
  try {
    const read=async(query:string,extra={})=>(await f.state(query,at(9),{...owner,...extra})).response.preference?.source.event_id;
    const text=examples[0].reports[0];
    f.seed("general",at(1),"When you explain things, use plain words.",episode);
    expect(await read(text,{recent_context:[{role:"assistant",content:"Act out the next question."}]})).toBeUndefined();
    f.seed("words",at(2),examples[0].source,episode);
    f.seed("short",at(3),"Whenever you explain a wave, keep it brief.",episode);
    expect(await read(text)).toBeUndefined();
    expect(await read("I want to talk about waves.")).toBe("words");
    expect(await read("Could you explain a wave?")).toBe("short");
    expect(await read("I don't understand how a clock works.")).toBe("general");
    f.remove("short");
    expect(await read(text)).toBe("words");
  } finally {f.store.close()}
});

test("a request to use plain words can be withdrawn only for its named discussion",()=>{
  const stop="I withdraw my request to use plain words when we discuss cameras.";
  expect(parseSupport(stop,"wren")).toMatchObject({trigger:"topic",topic:"cameras",withdraws:"plain",withdrawn:true});
  expect(parseSupport("I withdraw my request for whenever the subject is how cameras work.","wren"))
    .toMatchObject({trigger:"explanation",topic:"cameras",withdrawn:true});
  for (const other of ["my cameras","his cameras","an example about cameras","cameras and telescopes","this camera"])
    expect(parseSupport(stop.replace("cameras",other),"wren"),other).toBeUndefined();
  for (const action of ["be gentle","keep your replies brief","offer a practical step","give advice","ask her to use plain words"])
    expect(parseSupport(stop.replace("use plain words",action),"wren"),action).toBeUndefined();
  expect(parseSupport(stop.replace("we discuss","I miss"),"wren")).toBeUndefined();
  expect(parseSupport(stop+" Actually keep it.","wren")).toBeUndefined();
});

test("a process must be the one transforming the input to the output",()=>{
  const processes=[
    ["a generator","motion","electricity"],["a transformer","high voltage","low voltage"],
    ["an auction","bids","prices"],["a calculation","scores","percentages"],["a simulation","numbers","images"],
  ];
  for (const [topic,from,to] of processes) {
    const source="When the subject is how "+topic+" works, use simple terms.";
    const rule=parseSupport(source,"wren");
    expect(rule,source).toMatchObject({trigger:"explanation",style:"plain"});
    const report="I can't understand how "+from+(from.endsWith("s")?" turn":" turns")+" into "+to+" in ";
    for (const [which] of processes) {
      const text=report+which+".";
      expect(supportMatch(rule!,text,responseTurn(text),[],"wren"),text).toBe(which===topic?3:0);
    }
    for (const text of [report+topic+" manual.",report+topic+" for him.",report+topic+" and a camera.",
        report+topic+". Instead, tell me a joke.",report.replace(from,"her "+from)+topic+"."])
      expect(supportMatch(rule!,text,responseTurn(text),[],"wren"),text).toBe(0);
  }
});
