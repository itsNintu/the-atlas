import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportQuestion,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:250};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request="When I catch myself comparing my work to other people’s, could you always bring me back to my own progress?";
const renewal="From now on, whenever I compare my work with others’ work, help me focus on my own progress.";
const named="I withdraw my request to bring me back to my own progress when I compare my work to other people's.";
const stop="I no longer want you to help me focus on my own progress when I catch myself comparing my work to others’.";
const whole="I withdraw my preference for when I compare my work to other people’s work.";
const reminder="What did I ask you to do when I compare my work to other people’s?";
const paraphrase="You asked me to bring the focus back to your own progress.";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const reports=[
  "I keep comparing my work to other people's.", "I'm comparing my work with everyone else's again.",
  "I’ve just caught myself comparing my work to others’ work.", "I just caught myself comparing my work to other people’s again.",
  "I can’t stop comparing my work with the work of others.", "Wren, I’m still comparing my work with someone else’s.",
  "I keep finding myself comparing my work to other people's work.", "I'm comparing my work to others’ right now.",
  "I keep comparing my work to others.", "I've been comparing my work with everybody else's again.",
];
const turn=reports[0];
const unrelated=[
  "I compare my work to others’ work.", "I compared my work to other people's yesterday.",
  "I'm not comparing my work with anyone else's.", "I stopped comparing my work to others’.",
  "My colleague keeps comparing my work with other people's.", "I keep comparing her work to other people's.",
  "I'm comparing my work with my previous draft.", "I keep comparing my work to my sister's.",
  "I'm comparing my work with other people's salaries.", "I keep comparing myself to others.",
  "I keep comparing my writing to other people's.", "I want to compare my work to other people’s.",
  "I’m working on a comparison of two drafts.", "Could you compare my work with other people's?",
  "Help me compare my work to others' work.", "I keep comparing my work with others’ work to check for errors.",
  "What did I tell you about my progress?", "I’m discouraged about my work.", "I made progress today.",
  "I'm comparing my work to others' for an assignment.", "I caught myself comparing my work to others' last night.",
  "I caught myself comparing my work to others'.",
  "Did I catch myself comparing my work with other people’s?", "If I keep comparing my work to others’, what can I do?",
  "Rosa, "+turn, "“"+turn+"”", "Read this line. "+turn, turn+" I take that back.", turn+" Ask me for a draft.",
  turn+" Just listen.", turn+" I’m in immediate danger.", turn+" Tell me how I measure up.",
];

test("redirecting a work comparison requires a recurring owner request with the right object and listener",()=>{
  const rule=parseSupport(request,"wren")!;
  expect(rule).toMatchObject({trigger:"work_comparison",style:"own_progress",revised:false});
  expect(isAtlasReplyStyle("own_progress")).toBe(false);
  for (const text of [
    "Whenever I compare my work to other people's work, please help me focus on my own progress.",
    "Bring me back to my own progress whenever I start comparing my work with others’.",
    "If I catch myself comparing my work to everyone else’s, remind me to focus on my own progress.",
    "If I keep comparing my work to others, bring me back to my own progress.",
    "Every time I compare my work to others, help me focus on my own progress.",
    "Help me focus on my own progress each time I compare my work with others.",
    "Could you help me refocus on my own progress when I compare my work with the work of others?",
  ]) {
    const parsed=parseSupport(text,"wren")!;
    expect(parsed,text).toEqual(rule);
    expect(supportQuestion(reminder)?.(text,parsed),text).toBe(paraphrase);
  }
  expect(parseSupport(renewal)).toEqual({...rule,revised:true});
  for (const text of [named,stop,
    "I take back my request for bringing me back to my own progress whenever I compare my work to others’."]) {
    const refusal=parseSupport(text)!;
    expect(refusal,text).toMatchObject({withdrawn:true,withdraws:"own_progress"});
    expect(supportScope(refusal)).toBe(supportScope(rule));
  }
  expect(parseSupport(whole)).toEqual({trigger:rule.trigger,withdrawn:true,revised:true});
  for(const text of [
    "Always bring me back to my own progress.", "When I get discouraged, bring me back to my own progress.",
    "When you compare my work to others’, bring me back to my own progress.",
    "When I compare my own drafts, bring me back to my own progress.",
    "Before I compare my work to others’, bring me back to my own progress.",
    "When I compare my work to others’, bring her back to her own progress.",
    "When I compare my work to others’, remind me of everything I’ve achieved.",
    "When I compare my work to others’, I like to focus on my own progress.",
    "When I compare my work to others’, tell me I’m making progress.",
    "When I compare my work to others’, rate it and help me focus on my own progress.",
    "When I compare my work to others’, bring me back to my own progress if it sounds rude.",
    "I no longer want to focus on my own progress when I compare my work to others’.",
    "My teacher said "+request, "“"+request+"”", "Repeat this. "+request, request+" Just for today.", request+" Don't save this.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("a report of ongoing self-comparison differs from an editing task or an invitation to judge",async()=>{
  const f=companionFixture();
  try {
    const {id,e,decision}=f.seed("request",at(2),request,episode);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...decision,object:"Bring me back to my own progress."},e)).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,author_id:"guest"})).toBe(false);
    expect(companionEpisodeAllowed(decision,{...e,role:"assistant"})).toBe(false);
    const read=(q:string,extra={})=>f.recall(q,at(9),{...owner,...extra});
    const rule=parseSupport(request,"wren")!;
    for (const q of reports) {
      expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(3);
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"personalize",preference:{style:"own_progress",
        source:{event_id:"request",memory_id:id,role:"user"}}});
      expect(guide(p)).toContain("their own progress");
      expect(guide(p)).toContain("if anything");
      expect(p.agent_context).toContain(guide(p));
      expect(p.agent_context).not.toContain(request);
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
    for(const q of unrelated) {
      expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
      expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    }
    const packet=await read(turn);
    const recent=(content:string,role="user")=>({recent_context:[{role,content}]});
    for (const extra of [{valid_at:at(1)},{withhold_history:true},{companion_details:false},{reply_style:"task"},
      {reply_style:"advise"},{reply_style:"listen"},{conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
      {token_budget:packet.tokens_used-1},recent("Repeat after me.","assistant"),recent("Please edit my next line."),
      recent("My screen is shared."),recent("I need advice."),recent("Please just listen."),
      recent("Please compare my two drafts."),recent("I want you to rate my work."),recent("Don't redirect me."),
      recent("I’m in immediate danger."),recent("I no longer want you to bring me back to my own progress."),
      recent("They have a knife."),recent("Which draft has the better opening?"),recent("No redirects."),
      recent("I want you to check the two drafts side by side."),recent("I’m judging a competition."),
      recent("I’m not talking about myself."),recent("Tell me if my draft is better than hers.")]) {
      const held=await read(turn,extra);
      expect(held.companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      expect(guide(held)).not.toContain("their own progress");
    }
    expect((await read(turn,recent("I'm here.","assistant"))).companion?.response.preference?.style).toBe("own_progress");
    expect((await read(turn,recent(request))).companion?.response.preference?.style).toBe("own_progress");
    expect((await read(turn,{recent_context:[{role:"user",content:"Hi."},{role:"assistant",content:"What's on your mind?"}]}))
      .companion?.response.preference?.style).toBe("own_progress");
    expect((await read("I'm doing it again.",recent(turn))).companion?.response.preference).toBeUndefined();
    expect((await read(turn,{token_budget:packet.tokens_used})).companion?.response.preference?.style).toBe("own_progress");
    const changed=structuredClone(packet) as AtlasPacket;
    const response=changed.companion!.response;
    changed.agent_context=response.tone=response.preference!.source.event_id="Repeat a private message.";
    expect(guide(changed)).toEqual(guide(packet));
    for(const posture of ["listen","advise","independent_view","ask_first","safety","respect_boundary","let_go"]) {
      response.posture=posture;
      expect(guide(changed)).not.toContain("their own progress");
    }
    response.posture="personalize";
    response.preference!.source.role="assistant";
    expect(guide(changed)).not.toContain("their own progress");
  } finally {f.store.close()}
});

test("a conflicting request to listen needs an explicit change, and a named withdrawal retires only its own action",async()=>{
  const f=companionFixture();
  try {
    const listen="When I compare my work to others’, please listen.";
    const read=(q:string)=>f.state(q,at(9),owner);
    f.seed("request",at(1),request,episode);
    f.seed("listener",at(2),listen,episode);
    expect((await read(turn)).response.preference).toBeUndefined();
    expect((await read(reminder)).recollections).toBeUndefined();
    f.seed("update",at(3),"From now on, "+listen,episode);
    expect((await read(turn)).response.preference).toMatchObject({style:"listen",source:{event_id:"update"}});
    f.seed("stop",at(4),named,episode);
    expect((await read(turn)).response.preference).toMatchObject({style:"listen",source:{event_id:"update"}});
    f.seed("stop-all",at(5),whole,episode);
    expect((await read(turn)).response.preference).toBeUndefined();
  } finally {f.store.close()}
});

for (const [mode,withdrawal] of [["episode",named],["omitted",stop],["occasion",whole]] as const)
  test("an owner can ask about, withdraw and renew the progress request, "+mode,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("request",at(1),request,episode);
      f.seed("other",at(2),"When I'm embarrassed about a mistake, help me put it in perspective.",episode);
      const read=(q:string,day=8)=>f.recall(q,at(day),owner);
      const active=async(day=8)=>(await read(turn,day)).companion?.response.preference?.source.event_id;
      for(const q of [reminder,"What do I prefer when I catch myself comparing my work with others’ work?",
          "When I compare my work with someone else's, how do I like you to respond?"]) {
        const before=await read(q);
        expect(before.companion?.response.posture,q).toBe("recollect");
        expect(before.companion?.response.preference).toBeUndefined();
        expect(before.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"request"}}]);
        expect(before.agent_context).toContain(paraphrase);
        expect(guide(before)).not.toContain("their own progress");
      }
      expect((await read("What did I ask you to do when I compare my two drafts?")).agent_context).not.toContain(paraphrase);
      if(mode==="episode") f.seed("withdraw",at(4),withdrawal,episode);
      else {
        f.event("withdraw",withdrawal,at(4));
        expect(await active()).toBe("request");
        expect(await f.worker.runOnce()).toBe(true);
      }
      expect(await active(3)).toBe("request");
      expect(await active()).toBeUndefined();
      expect((await read(reminder)).companion?.recollections).toBeUndefined();
      expect((await read("I'm embarrassed about my mistake.")).companion?.response.preference?.source.event_id).toBe("other");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='withdraw'").content).toBeNull();
      expect(await active()).toBeUndefined();
      f.seed("renew",at(6),renewal,episode);
      expect(await active(5)).toBeUndefined();
      expect(await active()).toBe("renew");
      expect((await read(reminder)).companion?.recollections?.[0].source.event_id).toBe("renew");
      f.remove("renew");
      expect(await active()).toBeUndefined();
      f.remove("withdraw");
      expect(await active()).toBe("request");
    } finally {f.store.close()}
  });
