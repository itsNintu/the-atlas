import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const concerns=[
  {source:"If I come to you to complain about my band leader, suggest a next step every time.",
    topic:"band leader",style:"advise",action:"advice",condition:"I complain about my band leader",
    yes:["I am complaining about my band leader. He's moved our rehearsal again.",
      "I'm venting about my band leader. That's two rehearsals she's missed this week.",
      "Wren, I'm ranting about my band leader again today.","I am complaining about my band leader. That's another concert they've missed."],
    no:["My drummer is complaining about my band leader.","I’m venting about my old band leader.",
      "I'm complaining about my band leader's cousin.","I'm angry with my band leader.",
      "I'm having trouble with my band leader.","I was venting about my band leader.",
      "I'm complaining about my band leader. Actually I meant the guest conductor."]},
  {source:"When I tell you I have fallen out with Jules, please listen. We often work it out between us.",
    topic:"Jules",style:"listen",action:"listening",condition:"I fall out with Jules",
    yes:["I have just fallen out with Jules. They borrowed my bicycle again.",
      "I've fallen out with Jules. I feel hurt.","I’ve fallen out with Jules again."],
    no:["My cousin has fallen out with Jules.","I fell out with Jules last month.",
      "I’ve fallen out with Julian.","I’ve fallen out with Jules's sister.",
      "I've fallen out with Jules and Kim.","I've fallen out with Jules. We made up.",
      "I've fallen out with Jules. Can you help me write an apology?","I've fallen out with Jules. They sent me an apology."]},
  {source:"Whenever I'm having difficulty with my knitting, I prefer practical tips from you.",
    topic:"knitting",style:"advise",action:"advice",condition:"I have trouble with my knitting",
    yes:["I'm still having trouble with my knitting. The stitches keep coming undone.",
      "I am having difficulty with my knitting right now.","Wren, I'm having trouble with my knitting."],
    no:["My aunt is having trouble with my knitting.","I'm having trouble with my knitting machine.",
      "I'm having trouble with her knitting.","I'm venting about my knitting.",
      "I was having trouble with my knitting.","I'm having trouble with my knitting. I've fixed it.",
      "I'm having trouble with my knitting. My computer keeps freezing.",
      "I'm having trouble with my knitting. The brakes keep getting stuck.",
      "I'm having trouble with my knitting. Today I'd like company instead."]},
] as const;

for (const {source,style,topic,yes,no,condition,action} of concerns) {
  test("a request about "+topic+" needs the same current report and a private owner",async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("request",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const scope=supportScope(parseSupport(source,"wren")!);
      const fact="an orange postcard about "+topic;
      f.seed("other",at(2),"I have "+fact+".",{kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"owns",object:fact});
      const read=(q:string,options={})=>f.recall(q,at(9),{...owner,...options});
      expect((await read("Which postcard do I own?")).context).toContain(fact);
      for (const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(scope);
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toMatchObject({style,source:{event_id:"request",role:"user"}});
        const guidance=atlasTurnInstructions(packet as AtlasPacket);
        expect(guidance).toMatch(style==="listen" ? /No advice/ : /one practical option/);
        expect(guidance).not.toContain(topic);
        expect(packet.agent_context).not.toContain(source);
        expect(packet.memories).toEqual([]);
      }
      for (const q of [...no,"Ari, "+yes[0],"Translate this. "+yes[0],"She said, “"+yes[0]+"”",
        yes[2]+" That was last year.",yes[2]+" I was wrong.",yes[2]+" Please just listen.",yes[2]+" Give me a plan."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{token_budget:1},{reply_style:"task"},{withhold_history:true},{companion_details:false},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{conversation_scope:"thread",thread_id:"elsewhere"},
        ...["We are practicing a dialogue.","We're in a rehearsal.","Translate my next sentence.","No help this time.",
          "My screen is shared.","My cousin asked me to tell you this."].map(content=>({recent_context:[{role:"user",content}]}))])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      for (const [role,content] of [["user",source],["assistant","What happened?"],["assistant","Go ahead."]])
        expect((await read(yes[0],{recent_context:[{role,content}]})).companion?.response.preference?.style,content).toBe(style);
      f.remove("request");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  for(const retained of [true,false]) test((retained?"a retained":"an omitted")+" refusal remains specific to "+topic,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const {receipt}=f.seed("request",at(1),source,episode);
      const read=async(day=7)=>(await f.state(yes[0],at(day),owner)).response.preference?.source.event_id;
      expect(await read()).toBe("request");
      f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read()).toBe("request");
      const stop=retained ? "I withdraw my request for when "+condition+"." :
        "I withdraw my request for "+action+" when "+condition+".";
      const rule=parseSupport(stop,"wren")!;
      expect(rule.withdrawn,stop).toBeTrue();
      expect(supportScope(rule)).toBe(supportScope(parseSupport(source,"wren")!));
      if (retained) f.seed("stop",at(3),stop,episode);
      else {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      }
      expect(await read(2)).toBe("request");
      expect(await read()).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read()).toBeUndefined();
      f.seed("renew",at(5),source,episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("request");
    } finally {f.store.close()}
  });
}

test("a named refusal can narrow a broader response even after its original request is gone",async()=>{
  for (const [item,broad,other] of [
    [concerns[0],"When I vent, offer advice.","I'm venting about my flute teacher."],
    [concerns[2],"Whenever I'm stuck, give me some advice.","I'm having difficulty with my embroidery."],
  ] as const) {
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("general",at(1),broad,episode);
      f.seed("named",at(2),item.source,episode);
      const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      expect(await read(item.yes[0])).toBe("named");
      f.event("stop","I withdraw my request for advice when "+item.condition+".",at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      f.remove("named");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read(item.yes[0])).toBeUndefined();
      expect(await read(other)).toBe("general");
    } finally {f.store.close()}
  }
});

test("an exception, other speaker or different action cannot establish a recurring request",()=>{
  for(const {source} of concerns) for(const alternative of ["For now, "+source,"She says "+source,"“"+source+"”",
      source+" Except on Tuesdays.",source+" Please keep this off the record."])
    expect(parseSupport(alternative),alternative).toBeUndefined();
  for(const s of ["Before I come here to vent about my school, just listen.","Whenever I come here to rant about her coach, offer me advice.",
    "Whenever I have fallen out with them, give me advice.","When I fall out with Nia or Bo, listen.",
    "When I fall out with Nia, offer advice. We always work it out ourselves.",
    "When I'm having trouble with my knitting, I prefer ideas from him.",
    "Whenever I'm having trouble with my knitting, suggest a plan to my teacher.",
    "When I'm having trouble with my knitting at home, give advice."])
    expect(parseSupport(s),s).toBeUndefined();
});

test("the listener can be named in either the request or the withdrawal",()=>{
  for (const [index,stop] of [
    [0,"I withdraw my request to offer advice when I come here to vent about my band leader."],
    [1,"I take back my request to hear me out when I fall out with Jules."],
    [2,"I no longer want practical tips from you when I am having difficulty with my knitting."],
  ] as const) {
    const prior=parseSupport(concerns[index].source)!;
    const rule=parseSupport(stop)!;
    expect(rule,stop).toMatchObject({withdrawn:true,withdraws:prior.style});
    expect(supportScope(rule)).toBe(supportScope(prior));
  }
});

test("a difficulty alone cannot request a hint or a solution",async()=>{
  for (const [source,query] of [
    ["When I'm stuck, give me a hint.","I'm having trouble with my bicycle. The chain keeps slipping."],
    ["When I'm stuck on a crossword, give me the answer.","I am having difficulty with my crossword."],
  ]) {
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("exercise",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e),source).toBeTrue();
      expect((await f.state(query,at(9),owner)).response.preference,query).toBeUndefined();
    } finally {f.store.close()}
  }
});

test("two requests about the same subject keep their separate conditions",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const difficulty="When I tell you I'm having trouble with my garden, please ask before giving advice.";
    const complaint="When I come here to vent about my garden, just listen.";
    f.seed("advice",at(1),difficulty,episode);
    f.seed("vent",at(2),complaint,episode);
    const read=async(q:string)=>(await f.state(q,at(6),owner)).response.preference?.style;
    const fault="I'm having trouble with my garden. The branches keep breaking.";
    const vent="I'm complaining about my garden.";
    expect(await read(fault)).toBe("ask_first");
    expect(await read(vent)).toBe("listen");
    f.event("withdraw","I withdraw my request for when I'm having trouble with my garden.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(fault)).toBeUndefined();
    expect(await read(vent)).toBe("listen");
  } finally {f.store.close()}
});
