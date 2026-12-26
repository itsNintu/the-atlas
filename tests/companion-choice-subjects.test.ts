import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const choices=[
  {
    text:"When I need help picking a workshop, ask about my priorities before you suggest one.",
    condition:"I need help choosing workshops",action:"ask what matters most",style:"ask_priorities",
    current:["I'm torn between a woodcut workshop and a mosaic workshop at the library.",
      "Should I attend a singing workshop or a drum workshop?", "I am choosing between the late workshop and the early one."],
    other:["I'm torn between a workshop and a train ticket.", "I'm torn between two teachers in my workshop.",
      "I am choosing between a workshop manual and a notebook.", "Which workshop should I book for Len?"],
  },
  {
    text:"Every time I'm torn between two fellowship offers, ask me which one I would regret turning down. It helps me understand what matters most.",
    condition:"I can't decide between two fellowship offers",action:"ask which option I'd regret passing up",style:"ask_regret",
    current:["I can't decide between two fellowship offers. One’s in Leeds and the other’s in York.",
      "I'm torn between a summer fellowship offer and a winter fellowship offer.",
      "Wren, I am torn between two fellowship offers."],
    other:["I need help choosing a fellowship offer.", "I am torn between three fellowship offers.",
      "I can't decide between two jobs. Both offer a fellowship.", "I am torn between a fellowship offer and a job offer.",
      "I'm torn between two fellowship offers. Both have expired.", "I'm torn between two fellowship offers. One is for her."],
  },
  {
    text:"Ask me what I value most each time I need help choosing a place to live. I get sidetracked by the cost.",
    condition:"I need help picking a place to live",action:"ask about my priorities",style:"ask_priorities",
    current:["Which flat should I rent? One has a garden.", "Help me choose between a house and an apartment.",
      "I need help picking an apartment."],
    other:["Which hotel should I book?", "I need help choosing a place to stay.", "Which apartment building should I choose?",
      "I'm choosing between two holiday apartments.", "I'm looking at apartments. Which bus should I take?"],
  },
  {
    text:"If I can’t choose between two trips, please ask which choice I would regret missing more.",
    condition:"I'm torn between two trips",action:"ask which one I'd regret missing",style:"ask_regret",
    current:["I can't decide between an overnight trip to Lisbon and a rail trip in Spain.",
      "I am still torn between a weekend at the lake and a hiking trip.", "I cannot decide between two trips."],
    other:["I'm torn between a ferry and a train for the trip.", "I'm torn between a trip to Madrid and a weekend at home.",
      "I can't decide between two drivers on business trips.", "I can't decide between two canceled trips.",
      "I can't decide between two day trips and three night trips.", "I'm torn between planning a trip and taking a trip.",
      "I chose the trip to Oslo.", "I am going in circles about this decision."],
  },
  {
    text:"Whenever I'm choosing between evening classes, ask what matters most to me.",
    condition:"I'm choosing between evening classes",action:"ask me what matters most",style:"ask_priorities",
    current:["I'm torn between a weekend evening class and a weekday evening class near campus."],
    other:["I’m torn between a morning class and an evening class.", "I’m choosing between two evening class schedules.",
      "I'm torn between two classes.", "Should I take the evening class or the early class?"],
  },
] as const;

for (const {text,condition,action,style,current,other} of choices) {
  test("keep use, reporting and withdrawal together when "+condition,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const rule=parseSupport(text,"wren")!;
      expect(rule).toMatchObject({style,trigger:"decision"});
      const {decision,e}=f.seed("ask",at(1),text,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
      const guide=style==="ask_regret" ? "regret missing" : "what matters most";
      for (const q of current) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const p=await read(q);
        expect(p.companion?.response,q).toMatchObject({posture:"ask_first",preference:{style,source:{event_id:"ask",role:"user"}}});
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain(guide);
        expect(p.agent_context).not.toContain(text);
      }
      const question="What did I ask you to do when "+condition+"?";
      const report=await read(question);
      expect(report.companion?.response.posture,question).toBe("recollect");
      expect(report.companion?.response.preference).toBeUndefined();
      expect(report.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"ask"}}]);
      expect(report.agent_context).toContain(guide);
      expect(atlasTurnInstructions(report as AtlasPacket)).not.toContain(guide);
      const q=current[0];
      for (const negative of [...other,"He said “"+q+"”","Translate this. "+q,q+" Just listen.",
          q+" No questions.",q+" I've made up my mind.",q+" Choose for me."])
        expect((await read(negative)).companion?.response.preference,negative).toBeUndefined();
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"advise"},{token_budget:1},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
          {recent_context:[{role:"assistant",content:"Translate the next line."}]},
          {recent_context:[{role:"user",content:"My neighbor is using the chat."}]}]) {
        expect((await read(q,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
        expect((await read(question,extra)).companion?.recollections).toBeUndefined();
      }
      for (const content of ["Please just listen.","I already decided.","Please compare the pros and cons.",
          style==="ask_regret"?"Which one would you regret turning down?":"What matters most to you?"])
        expect((await read(q,{recent_context:[{role:"user",content}]})).companion?.response.preference,content).toBeUndefined();
      const cancel="I withdraw my request to "+action+" when "+condition+".";
      const veto=parseSupport(cancel)!;
      expect(veto,cancel).toMatchObject({withdrawn:true,withdraws:style});
      expect(supportScope(veto)).toBe(supportScope(rule));
      f.event("stop",cancel,at(3));
      expect((await read(q)).companion?.response.preference?.source.event_id).toBe("ask");
      expect(await f.worker.runOnce()).toBe(true);
      expect((await read(q,{valid_at:at(2)})).companion?.response.preference?.style).toBe(style);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for (const q of current) expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      expect((await read(question)).companion?.recollections).toBeUndefined();
      f.remove("stop");
      expect((await read(q)).companion?.response.preference?.style).toBe(style);
      f.remove("ask");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
      expect((await read(question)).companion?.recollections).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a named difficulty cannot supply a different request, a different speaker or a decision outcome",()=>{
  for (const text of [
    "Whenever I am torn between two boats, ask me which one I would regret buying.",
    "Whenever I am torn between two jobs, ask me which one I'd regret taking.",
    "Whenever I am torn between two workshops, ask me which one I'd regret turning down.",
    "Before I am torn between two offers, ask which one I'd regret missing.",
    "Whenever I'm torn between two trips, ask which option she would regret missing.",
    "When I'm torn between my parents' trips, ask which option I'd regret missing.",
    "When I can't decide between his two offers, ask which option I'd regret turning down.",
    "Whenever I'm torn between two trips, ask my brother which one I would regret missing.",
    "When I'm torn between options, ask which one I'd regret missing.",
    "I want to pick a course. Ask which one I'd regret missing.",
    "Whenever I can't choose between two jobs, ask what I should value most.",
    "If I cannot decide between two courses, ask which one I would regret missing just this once.",
    "When I can't decide between two jobs, ask which one I'd regret passing up and recommend it.",
    "I withdraw my request to ask which one she would regret missing when I can't decide between two trips.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("the gift recipient question still applies while the owner is torn between presents",async()=>{
  const f=companionFixture();
  try {
    const q="I'm torn between two presents.";
    f.seed("broad",at(1),"When I need help choosing a gift, ask who it is for.",episode);
    const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    expect(await read(q)).toBe("broad");
    f.seed("local",at(2),"When I'm torn between two gifts, ask about the recipient.",episode);
    expect(await read(q)).toBe("local");
    expect(await read("I am torn between two gifts for Mei.")).toBeUndefined();
    expect(await read("Which present should I buy?")).toBe("broad");
  } finally {f.store.close()}
});

test("retiring a narrower question does not retire a different one or allow a broad fallback after a full refusal",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const broad="When I need help picking a workshop, ask about my priorities.";
    const specific="If I can't decide between two workshops, ask which option I'd regret missing.";
    const q="I'm torn between a sculpture workshop and a film workshop.";
    const other="I'm torn between three workshops.";
    const question="What did I ask you to do when I am torn between two workshops?";
    const read=(q:string)=>f.state(q,at(9),owner);
    const chosen=async(q:string)=>(await read(q)).response.preference?.source.event_id;
    f.seed("general",at(1),broad,episode);
    expect(await chosen(q)).toBe("general");
    expect((await read(question)).recollections).toBeUndefined();
    f.seed("specific",at(2),specific,episode);
    expect(await chosen(q)).toBe("specific");
    expect((await read(question)).recollections?.[0].source.event_id).toBe("specific");
    expect((await read(question.replace("two","three"))).recollections).toBeUndefined();
    expect(await chosen(other)).toBe("general");
    f.event("named","I no longer want to be asked which one I'd regret missing when I'm torn between two workshops.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect((await read(question)).recollections).toBeUndefined();
    expect(await chosen(q)).toBe("general");
    f.event("whole","I withdraw my request for when I am torn between two workshops.",at(4));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await chosen(q)).toBeUndefined();
    f.remove("specific");
    expect(await chosen(q)).toBeUndefined();
    expect(await chosen(other)).toBe("general");
    f.seed("again",at(5),specific,episode);
    expect(await chosen(q)).toBe("again");
    f.remove("again");
    expect(await chosen(q)).toBeUndefined();
    f.remove("whole");
    expect(await chosen(q)).toBe("general");
  } finally {f.store.close()}
});

test("a retained decision refusal from before distinct indecision scopes can still suppress the request",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const q="I am torn between two courses.";
    const query="How do I like you to respond when I am torn between two courses?";
    const read=(q:string)=>f.state(q,at(7),owner);
    f.seed("original",at(1),"When I'm torn between two courses, ask what matters most to me.",episode);
    expect((await read(q)).response.preference?.style).toBe("ask_priorities");
    f.event("old","I withdraw my request for when I'm torn between two courses.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='old'");
    const key=hash(JSON.stringify(["private",id,JSON.stringify(["decision","courses"])]));
    f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
    expect((await read(q)).response.preference).toBeUndefined();
    expect((await read(query)).recollections).toBeUndefined();
    f.remove("old");
    expect((await read(q)).response.preference?.style).toBe("ask_priorities");
    expect((await read(query)).recollections?.[0].source.event_id).toBe("original");
  } finally {f.store.close()}
});
