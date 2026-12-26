import {expect,test} from "bun:test";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const episode={predicate:"support_preference"};
const mood="I feel overwhelmed.";
const question="How did I ask you to respond when I feel overwhelmed?";
const listen="When I feel overwhelmed, please just listen.";
const advise="When I feel overwhelmed, please give me practical advice.";
const revised="When I feel overwhelmed, please give me practical advice from now on instead of just listening.";

test("a requested practical tip can replace listening without overriding the current turn",async()=>{
  const f=companionFixture();
  try {
    f.seed("prior",at(1),"When I vent, please listen first.",episode);
    const request="I’ve changed my mind. When I vent, give me a practical tip instead of just listening.";
    const b=f.seed("later",at(3),request,episode);
    expect(companionEpisodeAllowed(b.decision,b.e)).toBe(true);
    expect(parseSupport(request)).toMatchObject({trigger:"vent",style:"advise",replaces:"listen"});
    const state=async(q="I’m venting.",day=6)=>f.state(q,at(day),owner);
    expect((await state(undefined,2)).response.preference?.style).toBe("listen");
    expect((await state()).response.preference).toMatchObject({style:"advise",source:{event_id:"later"}});
    const question="How did I ask you to respond when I vent?";
    const report=await f.recall(question,at(6),owner);
    expect(report.agent_context).toContain("You asked me to offer one practical tip.");
    expect(report.companion?.response.preference).toBeUndefined();
    expect((await state("I need to vent. Just listen today.")).response.posture).toBe("listen");
    expect((await state("I’m upset.")).response.preference).toBeUndefined();
    f.remove("later");
    expect((await state()).response.preference?.style).toBe("listen");
  } finally {f.store.close();}
});

test("the approved source for a change controls exactly which request is current",async()=>{
  for(const [initial,update,style,report] of [
    [listen,revised,"advise","You asked me for practical advice."],
    [advise,"When I feel overwhelmed, listen first rather than offering suggestions.","listen","You asked me to listen first."],
    [listen,"When I feel overwhelmed, please suggest one next step instead of just listening.","advise","You asked me to suggest one next step."],
  ]) {
    const f=companionFixture();
    try {
      const a=f.seed("early",at(1),initial,episode);
      const b=f.seed("late",at(3),update,episode);
      expect(companionEpisodeAllowed(b.decision,b.e)).toBe(true);
      expect(relatedEpisode(b.decision,{...a.decision,subject:"Speaker",predicate:episode.predicate,supports:[a.e]},b.e)).toBe(true);
      const current=async(day=8)=>(await f.state(mood,at(day),owner)).response.preference;
      expect((await current(2))?.source.event_id).toBe("early");
      expect(await current()).toMatchObject({style,source:{event_id:"late"}});
      const p=await f.recall(question,at(8),owner);
      expect(p.agent_context).toContain(report);
      expect(p.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"late"}}]);
      expect(JSON.stringify(p)).not.toContain(update);
      f.seed("stop",at(4),"I withdraw my request for when I feel overwhelmed.",episode);
      expect(await current()).toBeUndefined();
      expect((await f.state(question,at(8),owner)).recollections).toBeUndefined();
      f.remove("stop");
      expect((await current())?.source.event_id).toBe("late");
      f.remove("late");
      expect((await current())?.source.event_id).toBe("early");
    } finally {f.store.close();}
  }
});

test("a named alternative alone cannot settle ties or replace other requests",async()=>{
  for(const [initial,day] of [[listen,3],["When I feel overwhelmed, please ask before offering advice.",1]] as const) {
    const f=companionFixture();
    try {
      f.seed("early",at(day),initial,episode);
      f.seed("late",at(3),revised.replace(" from now on",""),episode);
      expect((await f.state(mood,at(8),owner)).response.preference).toBeUndefined();
      expect((await f.state(question,at(8),owner)).recollections).toBeUndefined();
    } finally {f.store.close();}
  }
});

test("a replacement needs two complete alternatives and a direct standing request",()=>{
  for(const q of [
    "“"+revised+"”","She wrote, "+revised,"Proofread this. "+revised,revised+" Actually, I take that back.",
    revised+" Don't save it.",revised.replace("from now on","today"),revised.replace("give me","don't give me"),
    revised.replace("give me","give her"),revised.replace("listening.","listening to the recording."),
    revised.replace("just listening","not listening"),revised.replace("advice","advice or silence"),
    "When I feel overwhelmed, please don't just listen instead of giving advice.",
  ]) expect(parseSupport(q),q).toBeUndefined();
});
