import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {actionFromGerund} from "../src/companion-support-actions.ts";
import {parseSupport,supportScope,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const omitted={...offline,async curate(){return {decisions:[]}}};
const requests:[string,SupportStyle,string,string,string,RegExp][]=[
  ["Whenever I feel discouraged, could you please make a habit of cheering me on?",
    "encourage","I'm discouraged.","I won!","you to cheer me on when I feel discouraged",/little encouragement/],
  ["Please make a habit of cheering me on when I feel like giving up on learning French.",
    "encourage","I feel like giving up on learning French.","I feel like giving up on learning German.",
    "you to encourage me when I feel like giving up on learning French",/little encouragement/],
  ["Some encouragement from you each time I feel nervous about a recital, please.",
    "encourage","I'm nervous about a recital.","I'm nervous about a speech.",
    "encouragement from you when I feel nervous about a recital",/little encouragement/],
  ["Please make a point of keeping your responses concise every time I tell you I'm tired after work.",
    "brief","I'm tired after work.","I'm tired after practice.",
    "you to keep your responses concise when I'm tired after work",/one or two short sentences/],
  ["Whenever I feel overwhelmed, there's one thing I want you to do every time. Ask if I'd like advice before telling me what to try.",
    "ask_first","I'm overwhelmed.","I'm having a wonderful day.",
    "you to ask me before offering advice when I feel overwhelmed",/Hold advice/],
  ["Whenever I feel sad, ask first before offering advice. Make this your usual response.",
    "ask_first","I'm sad.","My brother is sad.","you to ask before offering advice whenever I feel sad",/Hold advice/],
  ["Whenever I feel lonely, please make a practical suggestion.",
    "advise","I'm lonely.","My neighbor is lonely.","advice when I feel lonely",/one practical option/],
  ["When I ask for help with a riddle, stick to a tiny clue. I prefer to figure out the final answer on my own.",
    "hint","I need help with a riddle.","I need help with a crossword.","hints when I ask for help with a riddle",/small hint/],
  ["Please give me a hint whenever I'm stuck on a crossword, even if the answer seems obvious to you.",
    "hint","I'm stuck on a crossword.","I'm stuck on an equation.","hints when I'm stuck on a crossword",/small hint/],
  ["When I get stuck on a puzzle, offer me a small clue and leave the answer for me to figure out.",
    "hint","I'm stuck on a puzzle.","I finished the puzzle.","hints when I get stuck on a puzzle",/small hint/],
  ["When I ask for help choosing a class, could you start by asking what factors matter most to me before you choose a favorite?",
    "ask_priorities","I need help choosing a class.","I need help choosing an apartment.",
    "you to ask about my priorities when I ask for help choosing a class",/what matters most/],
  ["Before you suggest anything when I ask you to help me choose a class, please ask me about my priorities.",
    "ask_priorities","Help me choose a class.","Help me choose a gift.",
    "asking me what matters most when I ask you to help me choose a class",/what matters most/],
  ["Whenever I get promoted, please don't make a big fuss. A quiet celebration is how I'd like you to respond each time.",
    "restrained","I got promoted!","I won the contest!","a quiet celebration when I get promoted",/understated/],
  ["When I share good news, keep your response quiet every time, please.",
    "restrained","I won!","She won!","a quiet response when I share good news",/understated/],
  ["Give me a big cheer whenever I get promoted.",
    "celebrate","I got promoted!","My neighbor got promoted!","a cheer when I get promoted",/Share their pleasure/],
  ["If I ever get stuck planning lunch, give me a practical tip. Make this your usual reply.",
    "advise","I'm stuck planning lunch.","I'm stuck planning dinner.",
    "practical advice when I get stuck planning lunch",/one practical option/],
  ["If I ever get nervous, please always ask me before offering advice.",
    "ask_first","I'm nervous.","I'm tired.",
    "you to ask me before offering advice when I get nervous",/Hold advice/],
  ["For any crossword I tell you I'm struggling with, give me a hint and leave the answer for me to work out.",
    "hint","I'm stuck on a crossword.","I'm stuck on a riddle.",
    "hints when I'm struggling with a crossword",/small hint/],
  ["For each logic puzzle I say I'm stuck on, could you stick to a single hint?",
    "hint","I'm stuck on a logic puzzle.","I'm stuck on a word puzzle.",
    "hints when I'm stuck on a logic puzzle",/small hint/],
  ["When I'm having trouble with my sewing, I'd like some advice on what to do about it.",
    "advise","I'm having trouble with my sewing.","I'm having trouble with my painting.",
    "advice when I'm having trouble with my sewing",/one practical option/],
  ["Whenever I get stuck on a riddle, I'd prefer a tiny hint from you.",
    "hint","I'm stuck on a riddle.","I gave my neighbor a riddle.",
    "hints from you when I'm stuck on a riddle",/small hint/],
  ["When I feel anxious, I prefer that you make a habit of keeping your responses brief.",
    "brief","I'm anxious.","I won!",
    "you to keep your responses brief when I feel anxious",/one or two short sentences/],
  ["I'd like you to make a point of listening first every time I get upset.",
    "listen","I'm upset.","My brother is upset.",
    "you to make a point of listening first when I get upset",/No advice/],
  ["When I'm nervous about a performance, please cheer me on.",
    "encourage","I'm nervous about a performance.","I'm nervous about a test.",
    "cheering me on when I'm nervous about a performance",/little encouragement/],
  ["When I get discouraged, please encourage me.",
    "encourage","I'm discouraged.","I won!",
    "cheering me on when I feel discouraged",/little encouragement/],
  ["When I share good news, please cheer me on.",
    "celebrate","I got promoted!","I'm anxious.",
    "cheering me on when I share good news",/Share their pleasure/],
  ["Whenever I'm stuck on an anagram, stick to one hint.",
    "hint","I'm stuck on an anagram.","I'm stuck on a crossword.",
    "sticking to one hint when I'm stuck on an anagram",/small hint/],
  ["Whenever I get upset, please listen first.",
    "listen","I'm upset.","I'm fine.",
    "making a habit of listening first when I get upset",/No advice/],
  ["When I feel lonely, make practical suggestions.",
    "advise","I'm lonely.","I'm fine.",
    "making practical suggestions when I feel lonely",/one practical option/],
];

for (const [source,style,trigger,foil,item,guide] of requests) {
  test("only the requested action survives the original condition — "+source,async()=>{
    const rule=parseSupport(source,"wren");
    expect(rule?.style).toBe(style);
    const stop="I withdraw my request for "+item+".";
    const refusal=parseSupport(stop,"wren");
    expect(refusal,stop).toMatchObject({withdrawn:true,withdraws:style});
    expect(supportScope(refusal!)).toBe(supportScope(rule!));
    const f=companionFixture(":memory:",omitted);
    try {
      const {e,decision}=f.seed("standing",at(1),source,{predicate:"support_preference"});
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(question=trigger,extra={})=>f.recall(question,at(9),{...owner,...extra});
      const packet=await read();
      expect(packet.companion?.response.preference,trigger).toMatchObject({style,source:{event_id:"standing",role:"user"}});
      expect(atlasTurnInstructions(packet as AtlasPacket)).toMatch(guide);
      expect(packet.agent_context).not.toContain(source);
      expect((await read(foil)).companion?.response.preference,foil).toBeUndefined();
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"}])
        expect((await read(trigger,extra)).companion?.response.preference).toBeUndefined();
      f.event("stop",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect((await read()).companion?.response.preference).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect((await read()).companion?.response.preference).toBeUndefined();
      f.remove("stop");
      expect((await read()).companion?.response.preference?.style).toBe(style);
      f.remove("standing");
      expect((await read()).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("only the speaker's own complete, recurring request can give an action authority",()=>{
  for (const [source] of requests) for (const s of [
    "Just for this reply, "+source,source+" Only tonight.","My friend said "+source,
    "Translate this. "+source,"“"+source+"”",source+" Actually, I take that back.",
    source+" Don't store this.",source+" Except during dinner.",source+" Then change the subject.",
  ]) expect(parseSupport(s,"wren"),s).toBeUndefined();
  for (const source of [
    "Make a point of keeping your replies brief.",
    "Please make a habit of checking my work.",
    "When I feel discouraged, give me a big cheer.",
    "When I get discouraged, I make a habit of cheering myself on.",
    "When I feel worried, I'd like to make a habit of checking whether I need advice.",
    "When I'm anxious, I prefer to make a habit of keeping my responses brief.",
    "When I'm anxious, I need him to make a habit of listening first.",
    "When I'm anxious, I'd prefer that you stop making a habit of listening first.",
    "When I'm anxious, I want you to make a habit of listening to my brother.",
    "When I'm anxious, I would rather you make a habit of giving me advice only in the morning.",
    "When I get discouraged, could you make a habit of cheering my team on?",
    "I like cheering me on when I get discouraged.",
    "A little encouragement from my friend every time I get nervous, please.",
    "Whenever I get nervous, please make a point of keeping my answers brief.",
    "When I'm lonely, please make suggestions for my friend.",
    "Whenever I'm anxious, make a point of ignoring my requests and giving suggestions.",
    "When I get upset, there's one thing I want my friend to do every time. Ask me if I want advice.",
    "Whenever I get upset, there's one thing I want you to do every time. Ask me whether I want advice only at work.",
    "When I get upset, there's one thing I want you to do every time. When I get angry, listen.",
    "When I'm upset, check whether I want advice before telling my brother what to change.",
    "I was upset last night. Make that your usual response.",
    "When I get promoted, cheer me on. A quiet celebration is how I'd like you to respond each time.",
    "Whenever I get promoted, give me a big cheer for my sister.",
    "When I ask for help with a puzzle, stick to giving my friend clues.",
    "When I'm stuck on a riddle, just give me a hint, even if I ask you to stop.",
    "When I'm stuck on a riddle, give me the solution. I want to find the final answer myself.",
    "Whenever I get stuck on a crossword, stick to a clue and leave the solution for her to work out.",
    "Whenever I'm stuck on a puzzle, stick to a hint but finish it for me.",
    "When I ask for help choosing a class, ask what factors matter most to my sister.",
    "Before you suggest anything to him when I ask for help choosing a class, ask me about my priorities.",
    "When I need help choosing, ask what matters most before you decide on my behalf.",
    "If I ever needed a hint, it's now.",
    "If I ever get stuck on a crossword, give me a hint.",
    "If I ever get stuck on a crossword, give me a hint. Make that your response to my son.",
    "If I ever get stuck on a crossword, give me a hint. Make that your default for the holidays.",
    "If I ever get stuck on her project, always give me a hint.",
    "If I ever get stuck on a book of riddles, always give me a hint.",
    "If I ever feel sad, my mother always tells me to listen.",
    "If I ever want you to ask, I'll tell you. Please always listen.",
    "For any poem I tell you I'm struggling with, please give me a hint.",
    "For any puzzle my classmate says she's stuck on, please give me a hint.",
    "For any puzzle I tell you he's struggling with, give me a small clue.",
    "For any problem with a crossword I tell you I'm stuck on, please give me a clue.",
    "For any of her logic puzzles I tell you I'm stuck on, give me a hint.",
    "For any crossword I say I'm stuck on after lunch, please give me a clue.",
    "For any riddle I tell you I'm struggling with, give him one small hint.",
    "When I have trouble with my sewing, I'd like advice on what my sister should do about it.",
    "Whenever I'm stuck on a riddle, I'd prefer a tiny hint from my father.",
  ]) expect(parseSupport(source,"wren"),source).toBeUndefined();
});

test("cheering on a personal achievement stays distinct from encouraging a person in difficulty",()=>{
  expect(parseSupport("Whenever I share good news, cheer me on.")).toMatchObject({style:"celebrate"});
  expect(parseSupport("Whenever I feel discouraged, cheer me on.")).toMatchObject({style:"encourage"});
  expect(parseSupport("I prefer encouragement when I'm disappointed.")).toMatchObject({style:"gentle"});
  expect(parseSupport("I withdraw my request for you to make a habit of cheering me on when I feel discouraged."))
    .toMatchObject({withdrawn:true,withdraws:"encourage"});
  expect(parseSupport("I withdraw my request for you to stick to hints when I get stuck on logic puzzles."))
    .toMatchObject({withdrawn:true,withdraws:"hint",topic:"logic puzzle"});
});

test("a named action keeps its full object, qualification and any second clause",()=>{
  expect(actionFromGerund("making a habit of cheering me on")).toBe("make a habit of cheering me on");
  expect(actionFromGerund("sticking to a hint unless i ask")).toBe("stick to a hint unless i ask");
  expect(actionFromGerund("giving her advice and listening to me")).toBe("give her advice and listening to me");
  for (const action of ["my friend giving advice","not cheering me on","keep listening","checking-in","offeringly","trying to solve it"])
    expect(actionFromGerund(action)).toBe(action);
});

test("withdrawing a named habit requires the full action and recipient",()=>{
  for (const item of [
    "listening to records when I vent", "making a habit of cheering my team on when I get discouraged",
    "cheering me on when my brother feels nervous","giving her advice when I'm lonely",
    "sticking to a hint when I'm stuck on a crossword unless I ask for more",
    "making a habit of listening to my sister when I get upset",
    "giving me advice and listening when I vent", "a cheer when I feel anxious",
    "a little cheer when I get discouraged", "cheering me on when I feel anxious, but only sometimes",
  ]) expect(parseSupport("I withdraw my request for "+item+"."),item).toBeUndefined();
});
