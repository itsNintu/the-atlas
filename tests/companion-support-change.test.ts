import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import {possibleWithdrawal} from "../src/memory-schema.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:200};
const direct={predicate:"support_preference"};
const cancelled=[
  ["When I'm discouraged, give me a little pep talk.","I rescind my request for a pep talk when I'm discouraged.",
    "When I'm discouraged, just listen.","I feel discouraged."],
  ["When I feel lonely, cheer me up.","Scratch what I said about cheering me up whenever I'm lonely.",
    "When I'm lonely, ask before giving advice.","I feel lonely."],
  ["When I'm exhausted, keep your replies brief.","That old rule about keeping your replies short when I'm exhausted? Please drop it.",
    "When I'm exhausted, just listen.","I'm exhausted."],
  ["When I share my drawings, begin with something positive.","I am withdrawing my request that you start with praise when we discuss my drawings.",
    "Whenever I share my drawings, be direct.","What do you think of my drawing?"],
  ["Every time I mention my commute, ask me a question.","Please retire the rule about asking me questions each time I mention my commute.",
    "When I mention my commute, listen first.","I want to talk about my commute."],
  ["When I'm stuck on an equation, give me a small hint.","I no longer want hints when I'm stuck on an equation.",
    "When I'm stuck on an equation, suggest a practical step.","I'm stuck on an equation."],
  ["When I'm embarrassed, avoid jokes.","I rescind my request for no jokes when I'm embarrassed.",
    "When I'm embarrassed, just listen.","I feel embarrassed."],
  ["When I'm discouraged, don't make jokes.","I withdraw my request to avoid jokes when I'm discouraged.",
    "When I'm discouraged, offer me advice.","I feel discouraged."],
  ["When I'm discouraged, don't joke.","Please retire the rule about avoiding jokes when I'm discouraged.",
    "When I'm discouraged, just listen.","I feel discouraged."],
  ["When I vent, just listen.","I withdraw my request to listen when I vent.",
    "When I vent, give me advice.","I am venting."],
] as const;

for (const [request,change,other,q] of cancelled) {
  test("a named cancellation works without extracting a replacement for "+request,async()=>{
    const before=parseSupport(request)!,undo=parseSupport(change)!,independent=parseSupport(other)!;
    expect(undo,change).toMatchObject({withdrawn:true,revised:true,withdraws:before.style});
    expect(supportScope(undo)).toBe(supportScope(before));
    expect(supportScope(independent)).toBe(supportScope(before));
    expect(independent.style).not.toBe(before.style);
    for (const initial of [request,other]) {
      const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
      try {
        const {decision,e}=f.seed("origin",at(1),initial,direct);
        expect(companionEpisodeAllowed(decision,e),initial).toBe(true);
        expect(companionEpisodeAllowed({...decision,object:change},{...e,content:change}),change).toBe(true);
        expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS may_withdraw FROM (SELECT ? AS content)`,change).may_withdraw).toBe(1);
        const active=async(day=9)=>(await f.state(q,at(day),owner)).response.preference?.style;
        const start=initial===request?before.style:independent.style;
        expect(await active(),q).toBe(start);
        f.event("cancel",change,at(3));
        expect(await active()).toBe(start);
        expect(await f.worker.runOnce()).toBe(true);
        expect(await active(2)).toBe(start);
        expect(await active()).toBe(initial===request?undefined:start);
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(await active()).toBe(initial===request?undefined:start);
        f.remove("cancel");
        expect(await active()).toBe(start);
      } finally {f.store.close()}
    }
  });
}

test("a withdrawal needs a complete unambiguous statement about a supported action",()=>{
  for (const [,change] of cancelled) {
    for(const s of ["“"+change+"”", "She said "+change, "I'm only pretending. "+change,change+" Only for this answer.",
      "My character says "+change,change+" Please keep it private.",change+" Maybe."])
      expect(parseSupport(s),s).toBeUndefined();
  }
  for (const text of [
    "Please cancel my appointment when I travel.","I retract my request for applause for my son whenever I win.",
    "Please drop the rule about reviewing our designs.", "That rule about keeping your replies short when I feel tired?",
    "That rule about keeping your replies short when I feel tired? Please drop it?", "I withdraw my request when I feel tired?",
    "Please drop the rule about giving me advice when Mary is sad.", "Please retire the rule about asking me questions whenever she feels tired.",
    "I withdraw my request for her to give me advice when I'm worried.", "I no longer want to give advice when I'm worried.",
    "I no longer want jokes when I'm discouraged.", "I no longer want no jokes when I'm discouraged.",
    "I withdraw my request for you to play jokes on her when I'm discouraged.",
    "Scratch what I said about listening to music when I'm lonely.", "I take back my request that you ask Peter for a hint when I'm stuck.",
    "When I ask for help with one, please tell me the solution.", "When I ask for help with my divorce, give me the solution.",
    "When I ask for help with a family problem, give me the answer.",
    "When I ask for help with a breathing exercise, give me the solution.",
    "I used to tell others to just listen, but now when I am sad, be direct.",
    "I used to want my friend to give me advice, but now just listen when I'm sad.",
    "I used to prefer advice. Just listen.", "When I'm worried, I used to like advice. Now listen when I'm anxious about the gym.",
    "I changed my mind about feedback on my stories. When I'm angry, ask what I need.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

test("a request to solve an exercise alone or receive less help takes priority this turn",async()=>{
  for(const [source,style] of [
    ["When I'm stuck on equations, show me the answer.","solution"],
    ["When I'm stuck on an equation, give me a hint.","hint"],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("request",at(1),source,direct);
      const read=async(tail="")=>(await f.state("I'm stuck on an equation."+tail,at(3),owner)).response.preference?.style;
      expect(await read(),source).toBe(style);
      for(const override of [
        "I want to solve this myself.", "Let me do it alone.", "I'd like to work it out on my own.",
        "I want to find the answer on my own.", "Let me try it myself.", "No spoilers.", "Only a hint, please.",
        "Don't spoil it.", "I'll work it out on my own.", "I want to figure it out myself.",
        "Just a clue.", "Can I have a hint?", "I could use a hint.", "I want the answer.", "No help, please.",
      ]) expect(await read(" "+override),override).toBeUndefined();
      expect(await read()).toBe(style);
    } finally {f.store.close()}
  }
});

for(const [prior,revision,style,q,foil,guide] of [
  ["When I’m worried about a concert, offer me one practical step.",
    "When I worry about a concert, I used to want advice. Now I'd like you to listen each time.",
    "listen","I'm worried about the concert.","I'm worried about a deadline.",/No advice/],
  ["When you review my reports, be gentle.",
    "I changed my mind about how you review my reports. Going forward, tell me what is hard to follow.",
    "clarity","Could you review my report?","Please critique this poem.",/hard to follow/],
  ["When I ask you for help with a crossword, give me a hint.",
    "I've changed my mind about crosswords. When I ask for help with one, show me the answer instead of hints.",
    "solution","I need some help with a crossword.","I need some help with an equation.",/Give the solution/],
] as const) test("a scoped revision preserves the situation and changes the action to "+style,async()=>{
  const f=companionFixture();
  try {
    const earlier=parseSupport(prior)!,now=parseSupport(revision)!;
    expect(now,revision).toMatchObject({style,revised:true});
    expect(supportScope(now)).toBe(supportScope(earlier));
    const read=(q:string,day=8)=>f.recall(q,at(day),owner);
    const initial=f.seed("initial",at(1),prior,direct);
    const changed=f.seed("revision",at(3),revision,direct);
    for(const {decision,e} of [initial,changed]) expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect((await read(q,2)).companion?.response.preference?.style,q).toBe(earlier.style);
    const current=await read(q);
    expect(current.companion?.response.preference).toMatchObject({style,source:{event_id:"revision"}});
    expect(atlasTurnInstructions(current as AtlasPacket)).toMatch(guide);
    expect((await read(foil)).companion?.response.preference).toBeUndefined();
    expect((await read(q+" Just listen for now.")).companion?.response.preference).toBeUndefined();
    f.remove("revision");
    expect((await read(q)).companion?.response.preference?.style).toBe(earlier.style);
  } finally {f.store.close()}
});
