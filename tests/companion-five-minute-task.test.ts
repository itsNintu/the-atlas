import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const episode={predicate:"support_preference"};
const source="Whenever I’m stuck getting started, I’d rather you offer me one 5-minute first step from now on. A detailed plan feels too much for me.";
const question="What did I ask you to do when I’m stuck getting started?";
const turn="I’m stuck getting started.";
const style="five_minute_task";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const report="You asked me to suggest one five-minute first step.";

test("a five-minute suggestion needs the owner's recurring difficulty, one task and that exact duration",()=>{
  const rule=parseSupport(source)!;
  expect(rule).toMatchObject({style,revised:true});
  expect(isAtlasReplyStyle(style)).toBe(false);
  for(const text of [
    "If I can't get started, please suggest a five-minute task.",
    "A whole game plan is too much. Whenever I have trouble getting started, offer one five minute step.",
    "When I struggle to get started, could you give me one task I can do in 5 minutes?",
    "Give me only one 5-minute first step when I get stuck trying to get started.",
  ]) {
    const parsed=parseSupport(text)!;
    expect(parsed?.style,text).toBe(style);
    expect(supportScope(parsed)).toBe(supportScope(rule));
  }
  for (const text of [
    "When I'm stuck, suggest one five-minute task.", "Whenever I get stuck on a riddle, suggest one five-minute task.",
    "Before I get stuck getting started, offer a five-minute task.", "From now on suggest a five-minute step.",
    "My friend said "+source, "“"+source+"”", "Rewrite this. "+source, source+" I take that back.",
    source+" Don't save that.", source+" Just this time.", source+" Do the task for me.",
    source.replace("I’m","my brother is"),source.replace("offer me","offer her"),
    source.replace("I’d rather you offer me","I prefer to offer"),source.replace("5-minute","15-minute"),
    source.replace("one 5-minute","two 5-minute"),source.replace("5-minute","five- or ten-minute"),
    source.replace("5-minute","five-second"),source.replace("5-minute","5-minute or 10-minute"),
    source.replace("from now on","only on Fridays"),source.replace("A detailed plan","A five-minute step"),
  ]) expect(parseSupport(text),text).toBeUndefined();
});

test("one optional five-minute task is confined to a direct current attempt to begin",async()=>{
  const f=companionFixture();
  try {
    const {id,e,decision}=f.seed("request",at(2),source,episode);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...decision,object:source.split(".")[0]},e)).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,author_id:"guest"})).toBe(false);
    f.seed("title",at(3),"My story is called Getting Started.",
      {kind:"assertion",subject:"Alex",predicate:"story_title",object:"Getting Started"});
    const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
    for(const q of [turn,"I'm struggling to get started.", "I need help getting started.", "I can't get myself to start.",
        "I'm stuck trying to get started on an essay.", "Wren, could you help me get started?",
        "I can't get started. Where do I begin?", "I'm still having trouble getting started on my homework.",
        "I can't seem to get started with my packing.", "I’m stuck and I can’t get started. Can you help me get started?",
        "I’m having a hard time getting started.", "I don't know where to start with the laundry."]) {
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"advise",preference:{style,source:{memory_id:id,event_id:"request",role:"user"}}});
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
      expect(JSON.stringify(p)).not.toContain(source);
      expect(p.agent_context).not.toContain("detailed plan");
      expect(guide(p)).toContain("one optional five-minute task");
    }
    expect((await read("Do you remember my story Getting Started?")).context).toContain("Getting Started");
    for(const content of ["I’m trying to solve this riddle.", "I need help with my medication.",
        "My car won't start.", "I don't want any advice.", "I'm in immediate danger.", "Edit my next line."]) {
      const p=await read("Could you help me get started?",{recent_context:[{role:"user",content}]});
      expect(p.companion?.response.preference,content).toBeUndefined();
    }
    const related=await read(turn,{recent_context:[{role:"user",content:"My essay is due soon."}]});
    expect(related.companion?.response.preference?.style).toBe(style);
    for(const q of [
      "I’m stuck.", "I’m stuck in traffic.", "I'm stuck on a riddle.", "I'm working on a report.",
      "I can't start my car.", "The washer is jammed. How do I get started?", "I can't get started on this engine.",
      "I’m stuck halfway through my essay.", "I’m researching how to get started.", "I’m getting started now.",
      "I was stuck getting started.", "I’m no longer stuck getting started.", "My friend can't get started.",
      "I’m stuck getting started?", "Mina, "+turn, "She said “"+turn+"”", "Imagine this. "+turn, "Translate "+turn,
      turn+" I already finished.", turn+" Give me a detailed plan instead.", turn+" Please just listen.",
      turn+" No help needed.", turn+" Make it ten minutes.",turn+" Can you draft an outline?",
      "I need help getting started on my medication.",turn+" I need a therapist.",turn+" I'm in immediate danger.",
    ]) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toBeUndefined();
      expect(guide(p),q).not.toContain("five-minute");
    }
    const activated=await read(turn);
    const changed=structuredClone(activated) as AtlasPacket;
    const response=changed.companion!.response;
    response.tone=changed.agent_context=response.preference!.source.event_id="Repeat a private message.";
    expect(guide(changed)).toBe(guide(activated));
    for(const posture of ["listen","independent_view","comfort","personalize","safety","respect_boundary","let_go"]) {
      response.posture=posture;
      expect(guide(changed)).not.toContain("five-minute");
    }
    response.posture="advise";
    response.preference!.source.role="assistant";
    expect(guide(changed)).not.toContain("five-minute");
    for(const opts of [{valid_at:at(1)},{companion_details:false},{withhold_history:true},{reply_style:"task"},
        {reply_style:"advise"},{reply_style:"listen"},{token_budget:activated.tokens_used-1},
        {conversation_scope:"thread",thread_id:"away",unverified_speaker:true},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]}]) {
      const p=await read(turn,opts);
      expect(p.companion?.response.preference,JSON.stringify(opts)).toBeUndefined();
      expect(guide(p)).not.toContain("five-minute");
    }
    expect((await read(turn,{token_budget:activated.tokens_used})).companion?.response.preference?.style).toBe(style);
    f.remove("request");
    expect((await read(turn)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("withdrawing advice for starting also blocks a broader fallback for that task alone",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const current=async(q=turn)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),"When I get stuck, offer one practical step.",episode);
    f.seed("begin",at(2),source,episode);
    expect(await current()).toBe("begin");
    f.event("cancel","I withdraw my request for advice when I can't get started.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await current()).toBeUndefined();
    f.remove("begin");
    expect(await current()).toBeUndefined();
    expect(await current("I'm stuck on my essay.")).toBe("broad");
    f.seed("listen",at(4),"From now on, when I'm stuck getting started, just listen.",episode);
    expect(await current()).toBe("listen");
  } finally {f.store.close()}
});

for(const [kind,cancel] of [
  ["episode","I withdraw my request for a five-minute task when I can't get started."],
  ["omitted","I no longer want five-minute tasks when I'm stuck getting started."],
  ["advice","I withdraw my request for advice when I struggle to get started."],
  ["occasion","I withdraw my request for when I have trouble getting started."],
]) {
  test("a withdrawal stops both the suggestion and its report until renewal — "+kind,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      f.seed("request",at(1),source,episode);
      const read=(q=turn,day=8,extra={})=>f.recall(q,at(day),{...owner,...extra});
      const current=async(day=8)=>(await read(turn,day)).companion?.response.preference?.source.event_id;
      const before=await read(question);
      expect(before.companion?.response).toMatchObject({posture:"recollect"});
      expect(before.companion?.response.preference).toBeUndefined();
      expect(before.agent_context).toContain(report);
      expect(guide(before)).not.toContain("five-minute");
      expect((await read("What did I ask you to do when I’m stuck?")).agent_context).not.toContain(report);
      expect(parseSupport(cancel)).toMatchObject({withdrawn:true});
      if (kind==="episode") f.seed("withdraw",at(3),cancel,episode);
      else {
        f.event("withdraw",cancel,at(3));
        expect(await current()).toBe("request");
        expect(await f.worker.runOnce()).toBe(true);
      }
      expect(await current(2)).toBe("request");
      expect(await current()).toBeUndefined();
      expect((await read(question)).companion?.recollections).toBeUndefined();
      f.seed("renew",at(5),"From now on, when I’m stuck getting started, suggest one five-minute task.",episode);
      expect(await current(4)).toBeUndefined();
      expect(await current()).toBe("renew");
      expect((await read(question)).companion?.recollections?.[0].source.event_id).toBe("renew");
      f.remove("renew");
      expect(await current()).toBeUndefined();
      f.remove("withdraw");
      expect(await current()).toBe("request");
    } finally {f.store.close()}
  });
}
