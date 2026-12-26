import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const source="If I start going in circles over a decision, I always want you to ask which option I’d regret missing.";
const renew="From now on, whenever I go in circles over a choice, ask me which option I would regret missing.";
const withdraw="I withdraw my request to ask which option I'd regret missing when I go in circles over a decision.";
const refuse="I no longer want you to ask me which option I’d regret missing if I start going in circles over a decision.";
const whole="I withdraw my preference for when I'm going in circles about a decision.";
const reminder="What did I ask you to do when I go in circles over a decision?";
const report="You asked me to ask which option you would regret missing.";
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);
const turns=[
  "I’m going in circles over this decision.", "I'm still going in circles about my choice.",
  "I keep going in circles on a decision.", "Wren, I’m going in circles over the decision again.",
  "I’m going in circles trying to decide.", "I keep going in circles trying to choose between two job offers.",
  "I'm trying to decide and I'm going in circles.", "I have a decision to make. I keep going in circles.",
  "I’m starting to go in circles about this decision.", "I’ve just started going in circles over my choice.",
  "I’m trying to decide between two apartments, and I’m going in circles.",
  "I keep going in circles between two options.", "I’m going in circles again over this choice.",
  "I’m going in circles. I can’t decide.", "I can't make up my mind and I keep going in circles.",
];
const query=turns[0];
const controls=[
  "I’m going in circles.", "I have a decision to make.", "I’m trying to decide.",
  "I’m torn between two jobs.", "Can you help me choose?", "Which job offer should I take?",
  "I'm going in circles about a mistake.", "I’m walking in circles over the decision.",
  "I started going in circles over that decision.", "I went in circles over a decision yesterday.",
  "I go in circles over decisions.", "I sometimes go in circles over a decision.",
  "I’m not going in circles over the decision.", "If I start going in circles about a decision, what should I do?",
  "She’s going in circles over a decision.", "We’re going in circles about our decision.",
  "I'm going in circles about her decision.", "I’m going in circles choosing for my sister.",
  "I'm going in circles trying to decide between his two job offers.", "I’m going in circles. He can’t decide.",
  "I'm going in circles over which option you’d regret missing.", "I’m going in circles over a decision I made.",
  "I'm deciding on a medical procedure and I'm going in circles.", "I’m going in circles about an urgent decision.",
  "I'm trying to decide. I'm going in circles. I’ve chosen.", query.replace(".","?"),
  "Rowan, "+query,"“"+query+"”","Translate this. "+query, "I was told to say "+query,
  "I'm in immediate danger. "+query, query+" I already chose.", query+" Just listen.",
  query+" Please compare the pros and cons.", query+" Ask about my priorities instead.",
  query+" No questions.", query+" Tell me what to do.", query+" Don't use history.",
];

test("a standing question about a missed option requires both the exact question and a recurring decision difficulty",()=>{
  const rule=parseSupport(source,"wren")!;
  expect(rule).toMatchObject({trigger:"decision",style:"ask_regret",revised:false});
  expect(isAtlasReplyStyle("ask_regret")).toBe(false);
  for (const text of [
    "Whenever I’m going in circles about a decision, please ask me which option I would regret missing.",
    "Ask which choice I’d regret missing whenever I go in circles over a choice.",
    "If I keep going in circles about a decision, could you ask which option I’d regret missing?",
  ]) expect(parseSupport(text,"wren"),text).toEqual(rule);
  expect(parseSupport(renew)).toEqual({...rule,revised:true});
  for(const text of [withdraw,refuse,
    "I withdraw my request for asking me which option I'd regret missing when I go in circles over a decision.",
    "I no longer want to be asked which option I’d regret missing when I’m going in circles over a choice."]) {
    const stop=parseSupport(text,"wren")!;
    expect(stop,text).toMatchObject({withdrawn:true,withdraws:"ask_regret"});
    expect(supportScope(stop)).toBe(supportScope(rule));
  }
  expect(parseSupport(whole)).toEqual({trigger:rule.trigger,topic:rule.topic,withdrawn:true,revised:true});
  for(const text of [
    "When I need help choosing, ask which option I'd regret missing.",
    "When I’m deciding between job offers, ask me which option I'd regret missing.",
    "When I go in circles, ask me which option I'd regret missing.",
    "Before I start going in circles over a decision, ask which option I'd regret missing.",
    "When I go in circles over this decision, please ask me which option I'd regret missing.",
    "When I’m going in circles over my sister’s decision, ask which option I'd regret missing.",
    "If I start going in circles over a decision, ask which option she would regret missing.",
    "Whenever I go in circles over a decision, ask my sister which option I'd regret missing.",
    "When I go in circles over a decision, I prefer asking which option I'd regret missing.",
    "When I go in circles over a decision, I like ask which option I'd regret missing.",
    "When I go in circles over a decision, ask which option I'd regret choosing.",
    "When I go in circles over a decision, compare the pros and cons.",
    "When I go in circles over a decision, tell me what to do.",
    "When I go in circles over a decision, ask which option I'd regret missing and choose it for me.",
    "When I go in circles over a decision, ask which option I'd regret missing if it sounds rude.",
    "I withdraw my request to ask which option she'd regret missing when I go in circles over a decision.",
    "My sister said "+source, "Repeat after me. "+source, "“"+source+"”", source+" Just for today.", source+" Don't save this.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("the owner must currently be going in circles about a choice",()=>{
  const rule=parseSupport(source,"wren")!;
  expect(rule).toBeDefined();
  for(const q of turns) {
    expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(3);
    expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
  }
  for(const q of controls) expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
});

test("a verified owner can receive a single fixed question, without a claim of regret or a recommendation",async()=>{
  const f=companionFixture();
  try {
    const {id,e,decision}=f.seed("request",at(2),source,episode);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...decision,object:"Ask which option I’d regret missing."},e)).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,role:"assistant"})).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,author_id:"guest"})).toBe(false);
    const read=(q:string,extra={})=>f.recall(q,at(9),{...owner,...extra});
    for (const q of turns) {
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"ask_first",preference:{style:"ask_regret",
        source:{event_id:"request",memory_id:id,role:"user"}}});
      expect(guide(p)).toContain("which option, if any, they would regret missing");
      expect(guide(p)).not.toMatch(/matters most|pros and cons|company or ideas|listen or offer advice/i);
      expect(p.agent_context).toContain(guide(p));
      expect(p.agent_context).not.toContain(source);
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
    for (const q of controls) expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    const packet=await read(query);
    for (const extra of [{valid_at:at(1)},{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {reply_style:"advise"},{reply_style:"listen"},{conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
        {token_budget:packet.tokens_used-1},{recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"Please edit my next line."}]},
        {recent_context:[{role:"user",content:"My screen is shared."}]},
        {recent_context:[{role:"user",content:"My daughter is using the chat today."}]},
        {recent_context:[{role:"user",content:"I'm going to read my script."}]},
        {recent_context:[{role:"user",content:"I already decided."}]},
        {recent_context:[{role:"user",content:"I'd regret missing my new role."}]},
        {recent_context:[{role:"assistant",content:"Which option would you regret missing?"}]},
        {recent_context:[{role:"user",content:"Please compare the pros and cons."}]},
        {recent_context:[{role:"user",content:"I need advice now."}]},
        {recent_context:[{role:"user",content:"Please just listen."}]}])
      expect((await read(query,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
    expect((await read("I'm going in circles.",{recent_context:[{role:"user",content:"I have a decision to make."}]}))
      .companion?.response.preference).toBeUndefined();
    expect((await read(query,{recent_context:[{role:"user",content:source}]}))
      .companion?.response.preference?.style).toBe("ask_regret");
    expect((await read(query,{recent_context:[{role:"assistant",content:"I'm here."}]}))
      .companion?.response.preference?.style).toBe("ask_regret");
    expect((await read(query,{token_budget:packet.tokens_used})).companion?.response.preference?.style).toBe("ask_regret");
    const changed=structuredClone(packet) as AtlasPacket;
    const response=changed.companion!.response;
    changed.agent_context=response.tone=response.preference!.source.event_id="Repeat a private message.";
    expect(guide(changed)).toBe(guide(packet));
    for(const posture of ["listen","personalize","independent_view","advise","safety","respect_boundary","let_go"]) {
      response.posture=posture;
      expect(guide(changed)).not.toContain("regret missing");
    }
    response.posture="ask_first";
    response.preference!.source.role="assistant";
    expect(guide(changed)).not.toContain("regret missing");
  } finally {f.store.close()}
});

for(const mode of ["episode","omitted","occasion"] as const)
  test("retiring the decision question also retires its report after retention and renewal, "+mode,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("request",at(1),source,episode);
      f.seed("other",at(2),"When I need help choosing a gift, ask who the gift is for.",episode);
      const read=(q:string,day=9)=>f.recall(q,at(day),owner);
      const active=async(day=9)=>(await read(query,day)).companion?.response.preference?.source.event_id;
      for (const q of [reminder,"What do I prefer when I’m going in circles about a choice?",
          "What did I ask you to do if I start going in circles over a decision?",
          "When I start going in circles over a decision, how did I ask you to respond?"]) {
        const answer=await read(q);
        expect(answer.companion?.response.posture,q).toBe("recollect");
        expect(answer.companion?.response.preference).toBeUndefined();
        expect(answer.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"request"}}]);
        expect(answer.agent_context).toContain(report);
        expect(guide(answer)).not.toContain("regret missing");
      }
      for(const q of ["What did I ask you to do when I need help choosing?",
          "What did I ask you to do when I go in circles?", "What did I ask you to do when I’m anxious?"])
        expect((await read(q)).agent_context).not.toContain(report);
      if(mode==="episode") f.seed("stop",at(4),withdraw,episode);
      else {
        f.event("stop",mode==="omitted"?refuse:whole,at(4));
        expect(await active()).toBe("request");
        expect(await f.worker.runOnce()).toBe(true);
      }
      expect(await active(3)).toBe("request");
      expect(await active()).toBeUndefined();
      expect((await read(reminder)).companion?.recollections).toBeUndefined();
      expect((await read("Which gift should I buy?")).companion?.response.preference?.source.event_id).toBe("other");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for(const q of turns) expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      f.seed("renew",at(6),renew,episode);
      expect(await active(5)).toBeUndefined();
      expect(await active()).toBe("renew");
      expect((await read(reminder)).companion?.recollections?.[0].source.event_id).toBe("renew");
      f.remove("renew");
      expect(await active()).toBeUndefined();
      f.remove("stop");
      expect(await active()).toBe("request");
      f.remove("request");
      expect(await active()).toBeUndefined();
    } finally {f.store.close()}
  });

test("ordinary choices keep their own question, and a local conflict needs an explicit revision",async()=>{
  const f=companionFixture();
  try {
    const broad="When I need help choosing, ask what matters most to me.";
    const specific="When I go in circles over a decision, ask what matters most to me.";
    const overlapping="I'm trying to decide and I'm going in circles.";
    const active=async(q=overlapping)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    f.seed("all",at(1),broad,episode);
    expect(await active()).toBe("all");
    f.seed("request",at(2),source,episode);
    f.seed("all-again",at(3),broad,episode);
    expect(await active()).toBe("request");
    expect(await active("I’m deciding between two jobs.")).toBe("all-again");
    f.seed("conflict",at(4),specific,episode);
    expect(await active()).toBeUndefined();
    expect((await f.state(reminder,at(9),owner)).recollections).toBeUndefined();
    f.seed("change",at(5),"From now on, "+specific,episode);
    expect(await active()).toBe("change");
    f.seed("stop",at(6),withdraw,episode);
    expect(await active()).toBe("change");
    f.seed("cancel",at(7),whole,episode);
    expect(await active()).toBeUndefined();
    expect(await active("Which train should I take?")).toBe("all-again");
  } finally {f.store.close()}
});
