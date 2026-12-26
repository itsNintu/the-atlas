import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope,supportMatch} from "../src/companion-support.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"an earlier request",scope:"business:alex"};

const cases=[
  {
    source:"Could you make a habit of cheering me on when I feel like giving up on learning the violin?",
    stop:"I withdraw my request for when I feel like giving up on learning violin.",
    style:"encourage",instruction:/little encouragement/,
    yes:["I'm about ready to quit violin. I still can't get through an entire piece.",
      "I am almost ready to quit violin. I cannot play a simple tune.",
      "I feel like giving up on learning violin.", "I'm ready to give up on learning the violin.",
      "I feel like giving up on learning violin. I practised for three hours.",
      "I feel like giving up on learning the violin. I can't even finish a song.",
      "I'm ready to quit learning the violin.", "I feel like giving up on learning to play the violin."],
    no:["I'm about ready to quit violin.", "I'm ready to quit violin. I can't get through this book.",
      "I gave up on learning the violin.", "I quit violin. I still can't get through a song.",
      "I'm ready to quit violin. I can't play the piano.", "I'm ready to quit my violin lessons.",
      "I'm ready to quit violin. I can't play a song but I was only kidding.",
      "I'm ready to give up on playing the violin.", "I feel like giving up on the violin.",
      "I'm ready to quit the orchestra. My violin lessons are going well.",
      "I feel like giving up on learning the flute.", "I feel like giving up on learning the violin at school.",
      "My teacher is ready to quit violin. I still can't play a simple tune.",
      "I feel like giving up on learning the violin. I changed my mind.",
      "I feel like giving up on learning the violin. I still can't play a tune and I take that back."],
  },{
    source:"Whenever I feel overwhelmed, please ask before offering advice.",
    stop:"I withdraw my request for you to ask before offering advice when I'm overwhelmed.",
    style:"ask_first",instruction:/Hold advice/,
    yes:["I'm overwhelmed. Even deciding where to put the furniture feels like too much.",
      "I feel overwhelmed. Just figuring out where to start feels impossible.",
      "I feel overwhelmed. Choosing a meal feels overwhelming.", "I'm overwhelmed. Just getting out of bed feels impossible."],
    no:["I thought I would feel overwhelmed. Choosing a meal feels impossible.",
      "My sister is overwhelmed. Even finding the keys feels impossible.",
      "I'm overwhelmed with joy. Even choosing a card feels like too much.",
      "I'm overwhelmed. Even deciding where to put the furniture feels like too much for my brother.",
      "I'm overwhelmed. Even deciding where to put the furniture felt like too much last month.",
      "I'm overwhelmed. Even choosing a book feels impossible, but that's not true.",
      "I'm overwhelmed. Even deciding where to put the furniture feels like too much. I'm fine now.",
      "I'm overwhelmed. Even deciding where to put the furniture feels like too much?",
      "I'm overwhelmed. Even asking for advice feels like too much.",
      "I'm overwhelmed. Even telling you to stop feels impossible.",
      "I'm overwhelmed. Even telling a joke feels impossible.",
      "I'm overwhelmed. Just choosing a book feels impossible. How do I organize these?",
      "I'm overwhelmed. Actually I meant my sister.", "I'm overwhelmed. I take that back."],
  },
] as const;

for (const {source,stop,style,instruction,yes,no} of cases) {
  test("the same participant, difficulty and current wish must remain clear — "+style,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren")!;
      expect(rule?.style,source).toBe(style);
      const {decision,e}=f.seed("ask",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      f.seed("unrelated",at(2),yes[0],{kind:"assertion",subject:"Alex",predicate:"said",object:yes[0],scope:"user:alex"});
      const read=(q:string,opt={})=>f.recall(q,at(7),{...owner,...opt});
      for(const q of [...yes,"Wren, "+yes[0]]) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"ask"}});
        expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(instruction);
        expect(p.agent_context).not.toContain(source);
        expect(p.memories,q).toEqual([]);
        expect(p.retrieval.semantic_status,q).toBe("not_requested");
      }
      const opening=yes[0].split(".")[0]+". ";
      for(const q of [...no,"Pat, "+yes[0],"My friend said, “"+yes[0]+"”","Translate this. "+yes[0],
        opening+"Just listen.",opening+"Give me advice.",opening+"I was joking.",opening+"Forget that.",
        opening+"I'm in immediate danger."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for(const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:2},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
          {recent_context:[{role:"assistant",content:"Repeat after me."}]},
          {recent_context:[{role:"user",content:"Translate the next sentence."}]}])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
    } finally {f.store.close()}
  });

  test("an explicit cancellation stays effective through raw expiry — "+style,async()=>{
    const rule=parseSupport(source,"wren"),withdrawal=parseSupport(stop,"wren");
    expect(rule?.style).toBe(style);
    expect(withdrawal?.withdrawn).toBeTrue();
    expect(supportScope(rule!)).toBe(supportScope(withdrawal!));
    for(const mode of ["omitted","shared","episode"]) {
      const f=companionFixture(":memory:",omitted);
      try {
        f.seed("original",at(1),source,episode);
        const read=async(q:string)=>(await f.recall(q,at(7),owner)).companion?.response.preference?.source.event_id;
        expect(await read(yes[0])).toBe("original");
        if(mode==="omitted") {
          const job=f.event("stop",stop,at(3)).job_id!;
          expect(await f.worker.runOnce()).toBeTrue();
          expect(await read(yes[0])).toBeUndefined();
          f.memory.reprocess(f.actor,"wren",job,1,"review");
          expect(await read(yes[0])).toBeUndefined();
          expect(await f.worker.runOnce()).toBeTrue();
        } else f.seed("stop",at(3),stop,mode==="episode"?episode:shared);
        expect(await read(yes[0])).toBeUndefined();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        for(const q of yes) expect(await read(q),mode+" "+q).toBeUndefined();
        f.remove("stop");
        expect(await read(yes[0])).toBe("original");
        f.remove("original");
        expect(await read(yes[0])).toBeUndefined();
      } finally {f.store.close()}
    }
  });
}

test("learning a named instrument and simply playing it keep distinct scopes",()=>{
  for(const name of ["cello","piano","drums","electric guitar","double bass"]) {
    const rule=(subject:string)=>parseSupport("When I feel like giving up on "+subject+", please encourage me.","wren")!;
    const learning=rule("learning the "+name),playing=rule("playing the "+name);
    expect(learning?.topic).toBe("learning "+name);
    expect(playing?.topic).toBe("playing the "+name);
    expect(supportScope(rule("learning "+name))).toBe(supportScope(learning));
    for (const [q,learn,play] of [
      ["I feel like giving up on learning the "+name+".",3,0],
      ["I feel like giving up on playing the "+name+".",0,3],
      ["I'm about ready to quit "+name+". I still can't play a whole song.",3,0],
      ["I'm about ready to quit "+name+". I still can't focus on my homework.",0,0],
      ["I'm about ready to quit "+name+". My sister still can't play a whole song.",0,0],
      ["I'm about ready to quit "+name+". I still can't play a whole song. Actually I'm fine.",0,0],
    ] as const) {
      const turn=responseTurn(q,undefined,"wren");
      expect(supportMatch(learning,q,turn,[],"wren"),q).toBe(learn);
      expect(supportMatch(playing,q,turn,[],"wren"),q).toBe(play);
    }
  }
  for(const when of ["I feel like giving up on learning the score","I feel like giving up on learning the piano at school",
      "I am about ready to quit life","I am ready to quit the team","she feels like giving up on learning the piano",
      "I am ready to quit violin","I quit learning the piano","I feel like giving up on learning the flute and the piano"])
    expect(parseSupport("Whenever "+when+", please encourage me."),when).toBeUndefined();
});

test("withdrawing support for learning keeps a different rule for playing the same instrument",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("lesson",at(1),"Whenever I feel like giving up on learning piano, encourage me.",episode);
    f.seed("playing",at(2),"Whenever I feel like giving up on playing the piano, please listen first.",episode);
    const source=async(q:string)=>(await f.recall(q,at(8),owner)).companion?.response.preference?.source.event_id;
    const playing="I feel like giving up on playing the piano.";
    const lesson="I'm about ready to quit piano. I still can't play a simple tune.";
    expect(await source(lesson)).toBe("lesson");
    expect(await source(playing)).toBe("playing");
    for(const opening of [playing,"I feel like giving up on learning the piano."])
      for(const extra of ["I can't play the violin.","Even choosing a meal feels impossible."])
        expect(await source(opening+" "+extra),opening+" "+extra).toBeUndefined();
    f.event("stop","I withdraw my request for when I'm ready to quit learning the piano.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await source(lesson)).toBeUndefined();
    expect(await source("I feel like giving up on learning piano.")).toBeUndefined();
    expect(await source(playing)).toBe("playing");
    f.remove("stop");
    expect(await source(lesson)).toBe("lesson");
  } finally {f.store.close()}
});

test("an extra task description cannot defeat a narrower retained exception",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const broad="When I'm overwhelmed, please ask me before giving advice.";
    const detail=". Even deciding where to put the papers feels like too much.";
    const read=async(topic:string)=>(await f.recall("I'm overwhelmed by "+topic+detail,at(8),owner))
      .companion?.response.preference?.source.event_id;
    f.seed("broad",at(1),broad,episode);
    expect(await read("schoolwork")).toBe("broad");
    f.event("stop","I withdraw my request for when I'm overwhelmed by schoolwork.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read("schoolwork")).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    f.seed("repeat",at(4),broad,episode);
    expect(await read("schoolwork")).toBeUndefined();
    expect(await read("paperwork")).toBe("repeat");
    f.remove("stop");
    expect(await read("schoolwork")).toBe("repeat");
  } finally {f.store.close()}
});
