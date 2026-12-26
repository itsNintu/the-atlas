import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const examples=[
  {source:"Each time I start grumbling about my commute, hear me out without trying to fix things.",
    style:"listen",guide:/No advice/,action:"listening",when:"I complain about my commute",
    yes:["Ugh, this commute. All this time waiting for the tram and then two arrive at once.",
      "Ugh, my commute. I waited ages for the train.", "I'm grumbling about my commute again.",
      "I'm venting about my commute.","Wren, I'm complaining about my commute."],
    no:["My commute was lovely for once. I got a seat on the bus.",
      "Ugh, my commute. I love waiting for the train.","Ugh, this commute. A seat at last!",
      "Ugh, this wait. My commute was a breeze.","Ugh, this commute. I waited ages for my lunch.",
      "Ugh, my sister's commute. She waited ages for the train.","I'm grumbling about my commute time prediction app.",
      "I'm grumbling about my appointment. The commute was easy.","I was grumbling about my commute.",
      "My colleague is grumbling about my commute.", "We were grumbling about our commute.",
      "I'm grumbling about my commute. I meant my rent.",
      "I'm grumbling about my commute. Actually I was quoting a play.",
      "I'm grumbling about my commute. I was talking about last year.",
      "I'm grumbling about my commute. I just made that up."]},
  {source:"Whenever I vent about my noisy neighbor, please check if I want advice.",
    style:"ask_first",guide:/Hold advice/,action:"asking if I want suggestions",when:"I grumble about my noisy neighbor",
    yes:["I'm fed up with the neighbor upstairs. That stereo is shaking the glasses on my desk again.",
      "I'm annoyed with my neighbor. Their music is keeping me awake.",
      "I'm grumbling about my neighbor. Their music is keeping me awake.",
      "I'm fed up with my neighbor. They keep playing loud music.",
      "I'm venting about my noisy neighbor."],
    no:["I'm angry with the driver of that noisy truck. My neighbor upstairs can hear it too.",
      "I'm fed up with the neighbor upstairs.", "I'm fed up with the neighbor upstairs. My own music is loud.",
      "I'm fed up with my neighbor. Their music is lovely.", "I'm fed up with my neighbor. The traffic is keeping me awake.",
      "My neighbor is fed up with me. My music is keeping them awake.",
      "I'm fed up with my neighbor's brother. His music is keeping me awake.",
      "I'm fed up with my neighbor. Their music was keeping me awake last year.",
      "I'm fed up with my neighbor. They used to play loud music.",
      "I'm venting about my roommate. Their music is keeping me awake.",
      "I'm complaining about my noisy neighbor. I was talking about last year.",
      "I'm fed up with my noisy neighbor. I just made that up."]},
] as const;

for(const {source,style,guide,when,action,yes,no} of examples) {
  test("a current complaint can identify the occasion for "+when,async()=>{
    const f=companionFixture();
    try {
      const {e,decision}=f.seed("ask",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const request=parseSupport(source,"wren")!;
      expect(request).toMatchObject({trigger:"vent",style});
      f.seed("fact",at(2),yes[0],{kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"said",object:yes[0]});
      const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      for(const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(request));
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toMatchObject({style,source:{event_id:"ask",role:"user"}});
        const instructions=atlasTurnInstructions(packet as AtlasPacket);
        expect(instructions).toMatch(guide);
        expect(instructions).not.toContain(request.topic!);
        expect(packet.agent_context).not.toContain(source);
        expect(packet.memories).toEqual([]);
      }
      for(const q of [...no,"Kim, "+yes[0],"Translate this. "+yes[0],"She said, “"+yes[0]+"”",
          ...[" Actually I was mistaken."," I was kidding."," Please just listen."," I need advice.",
              " What should I do?"," That was last year."," That was a line from a play."].map(t=>yes[0]+t)])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for(const opts of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"other"},
          ...["My screen is shared.","No help today.","We're in a rehearsal.","Translate the next sentence."].map(content=>({recent_context:[{role:"user",content}]}))])
        expect((await read(yes[0],opts)).companion?.response.preference,JSON.stringify(opts)).toBeUndefined();
      expect((await read(yes[0],{recent_context:[{role:"assistant",content:"What happened?"}]})).companion?.response.preference?.style).toBe(style);
      f.remove("ask");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a refusal survives an omitted extraction and raw expiry for "+when,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async()=>(await f.state(yes[0],at(9),owner)).response.preference?.source.event_id;
      f.seed("ask",at(1),source,episode);
      expect(await read()).toBe("ask");
      const stop="I withdraw my request for "+action+" when "+when+".";
      expect(parseSupport(stop,"wren"),stop).toMatchObject({withdrawn:true,withdraws:style});
      f.event("stop",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read()).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read()).toBeUndefined();
      f.seed("renew",at(3),source,episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("ask");
    } finally {f.store.close()}
  });
}

for (const [broad,when,query,other] of [
  ["I vent",examples[0].when,examples[0].yes[0],"I'm venting about my bike."],
  ["I vent",examples[1].when,examples[1].yes[0],"I'm venting about my bike."],
  ["I vent about my neighbor",examples[1].when,examples[1].yes[0],"I'm venting about my neighbor."],
  ["I vent about the neighbor upstairs",examples[1].when,examples[1].yes[0],"I'm venting about the neighbor upstairs."],
  ["I vent about my noisy neighbor","I complain about the neighbor upstairs",examples[1].yes[0],
    "I'm fed up with the neighbor downstairs. Their music is keeping me awake."],
  ["I vent about my neighbor","I complain about the neighbor upstairs",examples[1].yes[0],
    "I'm fed up with the neighbor downstairs. Their music is keeping me awake."],
  ["I vent about my neighbor",examples[1].when,examples[1].yes[1],"I'm fed up with my neighbor."],
]) test("renewing "+broad+" leaves the exception for "+query,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const request="Whenever "+broad+", please just listen.";
    f.seed("broad",at(1),request,episode);
    expect(await read(query)).toBe("broad");
    f.event("stop","I withdraw my request for listening when "+when+".",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(query)).toBeUndefined();
    f.seed("again",at(3),request,episode);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read(query)).toBeUndefined();
    expect(await read(other)).toBe("again");
    f.remove("stop");
    expect(await read(query)).toBe("again");
  } finally {f.store.close()}
});

test("two different requests about the same person's location and noise can conflict",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.style;
    f.seed("noise",at(1),examples[1].source,episode);
    f.seed("location",at(2),"When I vent about the neighbor upstairs, just listen.",episode);
    expect(await read(examples[1].yes[0])).toBeUndefined();
    expect(await read(examples[1].yes[1])).toBe("ask_first");
    expect(await read("I'm fed up with the neighbor upstairs.")).toBe("listen");
  } finally {f.store.close()}
});

test("a temporary request, assigned line or another speaker cannot establish an ongoing style",()=>{
  for(const {source} of examples) for(const text of ["My friend said "+source,"“"+source+"”","Translate this. "+source,
      "For today, "+source,source+" Please don't remember this.",source+" Unless I'm tired."])
    expect(parseSupport(text,"wren"),text).toBeUndefined();
  for(const text of ["When we grumble about the commute, please just listen.","When she grumbles, give me advice.",
      "If my sister grumbles about my commute, just listen.","When I pretend to grumble, just listen."])
    expect(parseSupport(text,"wren"),text).toBeUndefined();
});
