import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {examplePacket} from "../scripts/companion-python-guidance.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const request={predicate:"support_preference"};
const change="Let's change how you help when I get stuck choosing a gift. Ask about the person first from now on, instead of listing ideas right away.";
const habitual="When I need help choosing a present, please ask me who it's for first.";
const cancel="I withdraw my request for asking about the recipient when I need help choosing gifts.";
const omits={...offline,async curate(){return {decisions:[]}}};
const current="I'm stuck choosing a gift.";
const guide=/who the gift is for/;

test("ask about the intended recipient only in an open gift choice",async()=>{
  const f=companionFixture();
  try {
    const {decision,e}=f.seed("change",at(2),change,request);
    expect(parseSupport(change,"wren")).toEqual({trigger:"decision",topic:"gift",style:"ask_recipient",revised:true});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(isAtlasReplyStyle("ask_recipient")).toBe(false);
    const read=(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
    for (const q of [current,"I'm stuck picking out a present.","Please help me pick a gift.",
        "I need help choosing a birthday present.","Which gift should I get?","I'm trying to choose a wedding gift."]) {
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"ask_first",
        preference:{style:"ask_recipient",source:{role:"user",event_id:"change"}}});
      expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(guide);
      expect(p.agent_context,q).not.toContain(change);
    }
    for (const q of ["I'm stuck choosing a gift for my dad.","Help me pick a present for Ravi.",
        "Which gift should I buy for Lina?","Which gift should I buy her?","I need help picking a gift card.",
        "I need help choosing a wedding dress.", "Help me choose a present tense verb.", "Which gift shop should I choose?",
        "My roommate is stuck choosing a gift.", "I already chose a present.", "I'm trying to wrap a present.",
        "I was stuck choosing a gift.","I need a gift.", "I got a present.", "Could you help me choose two classes?",
        "Which gift should I buy? No questions.", "I'm buying a present for Sam. Help me pick a gift.",
        current+" It's for Lana.",current+" Just recommend one.",current+" Just listen.",
        "I'm in immediate danger. "+current,"She said “"+current+"”", "Translate this. "+current]) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toBeUndefined();
      expect(atlasTurnInstructions(p as AtlasPacket),q).not.toMatch(guide);
    }
    for (const options of [{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
        {companion_details:false},{reply_style:"task"},{token_budget:1},
        {recent_context:[{role:"user",content:"The present is for my dad."}]}])
      expect((await read(current,options)).companion?.response.preference).toBeUndefined();
    const unrelated=await read(current,{recent_context:[{role:"user",content:"Thanks for your help."}]});
    expect(unrelated.companion?.response.preference?.style).toBe("ask_recipient");
    for (const posture of ["listen","independent_view","advise","safety","respect_boundary","let_go"])
      expect(atlasTurnInstructions(examplePacket(posture,{preference:{style:"ask_recipient"}}))).not.toMatch(guide);
  } finally {f.store.close()}
});

test("only an addressed question about a recurring gift choice can establish this response",()=>{
  for (const line of [habitual,"Whenever I ask you to help me choose a gift, ask who the gift is for.",
      "When I get stuck picking a present, ask about the recipient first."])
    expect(parseSupport(line),line).toMatchObject({trigger:"decision",style:"ask_recipient"});
  for (const line of [change+" Just today.",change+" Please don't save this.","My friend said "+change,
      "When I ask you to help me choose, ask about the person first.",
      "When I need help choosing an apartment, ask me who it's for.",
      "Whenever I get stuck choosing a gift, ask my sister about the recipient.",
      "When he needs help choosing a gift, ask about the person first.",
      "Ask about the person first.","Can you ask who this gift is for?",
      "Let's change how you help when I get stuck choosing a gift. Ask about the person then buy something.",
      "I need help choosing a gift. Ask about the person first."])
    expect(parseSupport(line),line).toBeUndefined();
});

test("a more specific decision request can change, be withdrawn, and be renewed across gift spellings",async()=>{
  const f=companionFixture(":memory:",omits);
  try {
    const read=async(q=current,day=9)=>(await f.state(q,at(day),owner)).response.preference?.source.event_id;
    f.seed("prior",at(1),"Whenever I ask you to help me choose a present, give me one practical step.",request);
    expect(await read("Help me choose a present.")).toBe("prior");
    f.seed("change",at(2),change,request);
    expect(await read()).toBe("change");
    expect(parseSupport(cancel)).toMatchObject({withdrawn:true,trigger:"decision",withdraws:"ask_recipient"});
    f.event("stop",cancel,at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(current,2)).toBe("change");
    expect(await read()).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await read("I need help choosing a wedding gift.")).toBeUndefined();
    f.seed("renew",at(5),habitual,request);
    expect(await read()).toBe("renew");
    f.remove("renew");
    expect(await read()).toBeUndefined();
    f.remove("stop");
    expect(await read()).toBe("change");
    f.remove("change");
    expect(await read()).toBe("prior");
  } finally {f.store.close()}
});
