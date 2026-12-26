import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const preference={predicate:"support_preference"};
const decline="No more picking a favorite for me.";
const request="Whenever I ask you to help me choose, ask what matters most to me instead.";
const replacement=decline+" "+request;

test("an owner can replace advice with a question about priorities and later retire that request",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const initial="When I need help choosing, offer me one practical step.";
    const withdrawal="I withdraw my request for asking me about my priorities whenever I ask you to help me choose.";
    const q="Which apartment should I choose?";
    const read=(query=q,day=7,options={})=>f.recall(query,at(day),{...owner,...options});
    const current=async(day=7)=>(await read(q,day)).companion?.response.preference;
    const rule=parseSupport(replacement,"wren")!;
    expect(rule).toEqual({style:"ask_priorities",trigger:"decision",revised:true});
    for (const text of [initial,withdrawal]) expect(supportScope(parseSupport(text)!)).toBe(supportScope(rule));
    const old=f.seed("old",at(1),initial,preference);
    const change=f.seed("change",at(3),replacement,preference);
    for (const {e,decision} of [old,change]) expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...change.decision,object:request},change.e)).toBe(false);
    expect(await current(2)).toMatchObject({style:"advise",source:{event_id:"old"}});
    const packet=await read();
    expect(packet.companion?.response).toMatchObject({posture:"ask_first",
      preference:{style:"ask_priorities",source:{event_id:"change",revision:1,role:"user"}}});
    expect(atlasTurnInstructions(packet as AtlasPacket)).toBe(
      "Ask what matters most to them in this choice. Ask one open question and pause. Leave out examples, assumptions and recommendations.");
    expect(packet.agent_context).not.toContain(decline);
    expect(packet.agent_context).not.toContain(request);
    for (const other of [
      "Can you help me choose a class?", "Which job offer should I take?", "I'm deciding between two apartments.",
    ]) expect((await read(other)).companion?.response.preference?.style,other).toBe("ask_priorities");
    for (const other of [
      "I could use some advice.", "I already chose an apartment.", "Which apartment should she choose?",
      "She asked me to say “Which apartment should I choose?”",q+" Don't ask me anything.",
      "I'm choosing between two jobs. Just pick one for me.", q+" Just listen this time.",
    ]) expect((await read(other)).companion?.response.preference,other).toBeUndefined();
    for (const options of [{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{companion_details:false},{token_budget:1}])
      expect((await read(q,7,options)).companion?.response.preference).toBeUndefined();
    f.event("cancel",withdrawal,at(5));
    expect((await current())?.source.event_id).toBe("change");
    expect(await f.worker.runOnce()).toBe(true);
    expect((await current(4))?.source.event_id).toBe("change");
    expect(await current()).toBeUndefined();
    f.remove("cancel");
    expect((await current())?.source.event_id).toBe("change");
    f.remove("change");
    expect((await current())?.source.event_id).toBe("old");
  } finally {f.store.close()}
});

for (const [source,query,foil] of [
  ["Please stop deciding for me. Whenever I'm choosing between apartments, ask about my priorities.",
    "Which apartment should I rent?", "Which house should I buy?"],
  ["I don't want you to make the choice for me anymore. Every time I ask you to help me choose between job offers, ask me what I care about most instead.",
    "Help me choose between two job offers.", "Help me choose between two housing offers."],
  ["Don't choose for me. Instead, when I ask for help choosing a class, please check what I value most.",
    "Which class should I take?", "Which workshop should I attend?"],
  ["I no longer want you to pick one for me. Ask about my priorities whenever I need help choosing a course.",
    "I need help choosing a course.", "I need help choosing a gift."],
  ["No more making decisions for me. Whenever I need help choosing a gift, could you ask what matters most first?",
    "Help me choose a gift.", "Help me choose a class."],
] as const) test("a revision preserves the named choice in "+source,async()=>{
  const f=companionFixture();
  try {
    expect(parseSupport(source,"wren")).toMatchObject({trigger:"decision",style:"ask_priorities",revised:true});
    const {e,decision}=f.seed("change",at(1),source,preference);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    const style=async(q:string)=>(await f.state(q,at(2),owner)).response.preference?.style;
    expect(await style(query),query).toBe("ask_priorities");
    expect(await style(foil),foil).toBeUndefined();
    f.remove("change");
    expect(await style(query)).toBeUndefined();
  } finally {f.store.close()}
});

test("a change about one kind of choice leaves the broader request in effect for other choices",async()=>{
  const f=companionFixture();
  try {
    f.seed("usual",at(1),"When I need help choosing, offer me one practical step.",preference);
    f.seed("narrow",at(2),"No more choosing for me. Every time I need help choosing an apartment, ask what matters most.",preference);
    const active=async(query:string)=>(await f.state(query,at(3),owner)).response.preference?.source.event_id;
    expect(await active("Which apartment should I rent?")).toBe("narrow");
    expect(await active("Which house should I buy?")).toBe("usual");
    f.remove("narrow");
    expect(await active("Which apartment should I rent?")).toBe("usual");
  } finally {f.store.close()}
});

test("both the rejected choice and the replacement must be direct, complete and about the owner",()=>{
  for (const text of [
    decline,"“"+replacement+"”","My aunt said "+replacement,"Please rewrite "+replacement,
    replacement+" I take that back.",replacement+" Keep this private.",replacement+" Only for today.",
    "No more picking a favorite for her. "+request,"I don't want my sister to decide for me. "+request,
    "Don't pick a class for me. "+request,"Don't choose for me when I am tired. "+request,
    "Don't choose for me today. "+request, "Can you stop deciding for me? "+request,
    decline+" Ask about my priorities.",decline+" When I ask you for advice, ask about my priorities.",
    decline+" When I'm deciding for my brother, ask what matters most.",
    decline+" When my mother asks you to help her choose, ask me what matters most.",
    decline+" When I ask you to help me choose, ask my sister what matters most.",
    decline+" Whenever I need help choosing a class, ask which of her goals comes first.",
    decline+" Whenever I need help choosing a course for my son, ask what I value most.",
    decline+" Whenever I ask you to help me choose, asking what matters most.",
    decline+" Whenever I ask you to help me choose, please listen instead.",
    decline+" Whenever I ask you to help me choose, don't ask about my priorities.",
    decline+" Whenever I ask you to help me choose, ask about my priorities and send a message.",
    decline+" Whenever I ask you to help me choose, ask about my priorities just this once.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});
