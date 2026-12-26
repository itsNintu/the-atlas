import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedStyle} from "../src/companion-support-actions.ts";
import {parseSupport,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const requests:[string,SupportStyle,string][]=[
  ["If I get anxious, I always want a little pep talk from you.","encourage","I'm anxious."],
  ["When I get upset, check whether I need suggestions before you offer any.","ask_first","I'm upset."],
  ["Whenever I feel homesick, don't call me by nicknames.","no_pet_names","I feel homesick again."],
  ["When I'm grieving, let me talk it through.","listen","I'm grieving."],
  ["When I'm angry, hear me out without offering fixes.","listen","I'm angry."],
  ["When I ask you for feedback on my article, begin with what works well.","praise_first","Please review my article."],
  ["When I ask for feedback on my work, start with something you like.","praise_first","Please review my work."],
  ["Whenever I need feedback, tell me what's good about it first.","praise_first","Please review my work."],
  ["Whenever I get some good news, don't make a big deal of it.","restrained","I got promoted!"],
  ["When I share good news, make a fuss over my good news.","celebrate","I won!"],
  ["When I feel sad, leave the jokes out of your response.","no_jokes","I am sad."],
  ["When I share good news, ask me what I'm most proud of.","ask_achievement","I just won the tournament."],
  ["Whenever I experience a setback, ask me what still feels doable.","ask_doable","I had a setback."],
  ["If I'm stuck on a crossword, could you offer a tiny clue and leave the rest to me?","hint","I'm stuck on a crossword."],
  ["Whenever I get stuck on a puzzle, I'd rather you give me a small clue and stop there.","hint","I'm stuck on a puzzle."],
  ["If I am stuck on an equation, a hint works best for me.","hint","I am stuck on an equation."],
  ["Whenever I need help with a puzzle, nudge me in the right direction without revealing the solution.","hint","I need help with a puzzle."],
  ["When I get stuck on a puzzle, a subtle hint is all I need.","hint","I am stuck on a puzzle."],
  ["When I feel discouraged, check with me whether I am open to suggestions before you give any.","ask_first","I feel discouraged."],
  ["If I get nervous, ask whether I'm up for ideas first.","ask_first","I'm nervous."],
  ["When I have to decide, find out what matters most to me before suggesting an option.","ask_priorities","I'm weighing my options."],
  ["When I'm deciding, I'd always like you to ask me which of my priorities comes first.","ask_priorities","I'm deciding between two apartments."],
  ["When I feel anxious, a couple of sentences from you will do.","brief","I am feeling anxious."],
  ["Whenever I'm exhausted, please answer in a sentence or two.","brief","I'm exhausted."],
  ["Whenever I'm disappointed, please leave the teasing out.","no_jokes","I feel disappointed."],
  ["When I feel lonely, leave out any nicknames.","no_pet_names","I'm lonely."],
  ["If I'm grieving, let me talk for a bit before you give me advice.","listen","I am grieving."],
  ["When I'm scared, I could always use a little encouragement from you.","encourage","I'm scared."],
  ["When I feel discouraged, that's your cue to encourage me.","encourage","I'm discouraged."],
  ["When I ask for feedback on my work, please give me your frank assessment, even if it hurts.","candid","Could you review my work?"],
  ["Whenever I share a plan, give it to me straight.","candid","What do you think of my plan?"],
  ["Whenever you explain things, I'd love it if you'd stick to plain everyday terms.","plain","How does a volcano work?"],
  ["Whenever I bring you an idea, play devil's advocate and tell me what could go wrong.","challenge","What do you think of my idea?"],
  ["Whenever I'm struggling, please offer me one simple thing I could do next.","advise","I'm struggling."],
  ["Whenever I ask you to review my essays, start by telling me one thing that works.","praise_first","Please review my essay."],
];

test("recurring requests keep the requested action and its original speaker",async()=>{
  for(const [source,style,query] of requests) {
    const f=companionFixture();
    try {
      expect(parseSupport(source,"wren")?.style,source).toBe(style);
      const {decision,e}=f.seed("request",at(1),source,{predicate:"support_preference"});
      expect(companionEpisodeAllowed(decision,e),source).toBe(true);
      const read=async(extra={})=>f.recall(query,at(6),{companion_details:true,unverified_speaker:false,token_budget:220,...extra});
      const packet=await read();
      expect(packet.companion?.response.preference,source+" → "+query).toMatchObject({style,source:{event_id:"request",role:"user"}});
      const guide=atlasTurnInstructions(packet as AtlasPacket);
      expect(guide,source).toBeTruthy();
      expect(guide,source).not.toContain(source);
      expect((await read({withhold_history:true})).companion?.response.preference,source).toBeUndefined();
      f.remove("request");
      expect((await read()).companion?.response.preference,source).toBeUndefined();
    } finally {f.store.close()}
  }
});

test("a matching style never authorizes a one-off, a report or a disavowal",()=>{
  for(const [s] of requests) for(const source of [
    "My mother said "+s, "This time only, "+s, s+" Just for today.", "“"+s+"”",
    "I was thinking of saying "+s, s+" Actually, never mind.", s+" Keep it private.",
    "Can you edit this? "+s, s+" No, I take that back.",
  ]) expect(parseSupport(source),source).toBeUndefined();
});

test("qualified actions require the right person, object and direction",()=>{
  for(const text of [
    "When I feel sad, I want to hear a pep talk from you.",
    "When I feel sad, I want a pep talk from my sister.",
    "When I feel nervous, check whether I need suggestions before you give her any.",
    "Whenever I feel homesick, don't call my family by nicknames.",
    "When I lose someone, I want to talk it through.",
    "When I'm angry, let him talk it out.",
    "Whenever you review my articles, start with something you like about the author.",
    "Whenever you review my articles, tell me what's good about her first.",
    "When I share good news, don't make a big deal of my accent.",
    "When I feel sad, leave the jokes out of your messages to my sister.",
    "When I'm worried, I'd rather just listen.", "When I am scared, I would like to be gentle.",
    "When I'm stuck, I'd prefer to give a clue.", "When I'm stuck, I want someone to give me a clue.",
    "If I am stuck on an equation, I've always preferred to give advice.",
    "When I'm nervous, I like listening.", "Whenever I'm worried, you listen.",
    "When I'm sad, you give me advice.", "When I'm overwhelmed, my preference is to just listen.",
    "When I'm sad, I like it when my friend encourages me.", "Please leave out the nicknames.",
    "When I get nervous, I would love to offer him some encouragement.",
    "When I'm stuck, let her give me a clue.", "When I'm stuck, tell my friend one tiny hint.",
    "When I'm stuck, offer me a hint and then solve it.", "When I'm stuck, suggest a clue for my brother.",
    "If I'm stuck, nudge me in the right direction without giving her the solution.",
    "When I feel nervous, ask if I'm up for a joke.", "If I'm anxious, ask him if I want advice.",
    "When I grieve, listen to my playlist before giving advice.",
    "When I grieve, let me vent before giving advice to my partner.",
    "Whenever I'm upset, I don't want you to give my sister advice.",
    "Whenever I ask for feedback, give me her candid opinion.",
    "When I ask for feedback, tell me what my reviewer thinks.",
    "If I ask for advice, find out what matters most to my neighbor.",
    "Whenever I need to decide, ask which option I would regret the most.",
    "When I get stuck, give me a list of things to try next.",
    "When I'm lonely, a sentence or two from him will do.",
    "When I'm lonely, I could use encouragement from my parents.",
    "When I'm discouraged, give me a pep talk with jokes.",
    "When I share good news, ask my friends what I'm most proud of.",
    "Whenever you explain things, use plain everyday objects as examples.",
    "When I'm sad, don't let my friends call me nicknames.",
    "Whenever I share my work, start by telling me one thing my editor likes.",
    "When I'm tired, keep it short and change the subject.",
  ]) expect(parseSupport(text),text).toBeUndefined();
  expect(requestedStyle("tell me the solution","anxiety",true)).toBeUndefined();
  expect(requestedStyle("give me a tiny clue","general",true)).toBeUndefined();
  expect(requestedStyle("ask me what i value most","feedback",true)).toBeUndefined();
  expect(requestedStyle("offer a small hint","stuck",false)).toBeUndefined();
});
