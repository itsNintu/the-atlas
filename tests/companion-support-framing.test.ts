import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const preference={predicate:"support_preference"};
const requests:[string,SupportStyle,string,string,RegExp][]=[
  ["When I ask for help choosing a class, ask about my priorities. I get sidetracked by the times.",
    "ask_priorities","I need help choosing a class.","I need help choosing a gift.",/what matters most/],
  ["Whenever I'm upset, hear me out. I often know what I will do after I've vented.",
    "listen","I'm upset.","My mother is upset.",/No advice/],
  ["When I feel disappointed, avoid jokes. I take setbacks very hard.",
    "no_jokes","I am disappointed.","We won!",/jokes and teasing/],
  ["Whenever I bring you a plan, question my reasoning. It's easy for me to notice only facts that support it.",
    "challenge","What do you think of my plan?","Did I submit my plan?",/counterargument|counterpoint|objection|Challenge/],
  ["When I'm exhausted I prefer short replies from you. Long answers are hard for me to follow.",
    "brief","I'm exhausted.","My coworker is exhausted.",/one or two short sentences/],
  ["I prefer everyday words when you explain engines. The technical terms often confuse me.",
    "plain","Why do engines run hot?","What is a car?",/plain words/],
  ["Whenever I get stuck on a crossword, just a little nudge. Leave the answer for me to work out.",
    "hint","I'm stuck on a crossword.","I finished the crossword.",/small hint/],
  ["When I get frustrated, suggest one step. That's often enough to get me started.",
    "advise","I'm frustrated.","I was frustrated.",/one practical option/],
  ["Please ask me before offering suggestions each time I'm lonely. Sometimes I just need to say it out loud.",
    "ask_first","I feel lonely.","Am I lonely?",/Hold advice/],
  ["When you review my essays, begin with what works well. It helps me take in the feedback.",
    "praise_first","Could you review my essay?","Do you remember my essay?",/specific strength/],
  ["Go easy on me when you review my stories. I'm still finding my voice.",
    "gentle","Please review my story.","Please review her story.",/Be gentle/],
  ["Whenever I feel lonely, avoid nicknames. They feel out of place.",
    "no_pet_names","I'm lonely.","I felt lonely.",/without pet names/],
  ["When I vent about my commute, just listen. I've had enough people tell me to take the train.",
    "listen","I am venting about my commute.","I am venting about my neighbors.",/No advice/],
  ["I'm still learning to draw. Please be gentle whenever you review my drawings.",
    "gentle","Could you review my drawing?","Could you review my essay?",/Be gentle/],
  ["Could you ask whether I want advice when I feel sad? Sometimes I just need to talk.",
    "ask_first","I feel sad.","My brother feels sad.",/Hold advice/],
  ["When I'm stuck on a puzzle, give me a small hint. I want to solve it on my own.",
    "hint","I'm stuck on a puzzle.","I solved the puzzle.",/small hint/],
  ["On days when I tell you I'm exhausted, keep your answers short. Can we make that our usual approach?",
    "brief","I'm exhausted. How does a radio work?","My partner is exhausted.",/one or two short sentences/],
  ["When I'm embarrassed, leave out the jokes, would you?",
    "no_jokes","I feel embarrassed.","I'm glad.",/jokes and teasing/],
  ["Can we keep it low-key whenever I share a win? I get ahead of myself otherwise.",
    "restrained","I won!","He won!",/understated/],
  ["I used to ask for suggestions when I was anxious. Going forward, please just listen.",
    "listen","I'm feeling anxious.","I'm feeling angry.",/No advice/],
  ["When I get nervous, please keep your replies gentle and concise.",
    "brief_gentle","I am nervous.","I am tired.",/gentle.*short/i],
  ["On days when I tell you I'm tired, a sentence or two from you is enough. Could we make this the norm?",
    "brief","I'm tired. What causes an eclipse?","My brother is tired.",/one or two short sentences/],
  ["If I say I'm feeling anxious, keep your reply short.",
    "brief","I'm anxious.","I never said I was anxious.",/one or two short sentences/],
  ["It's a routine I'd like us to adopt. Every time I need help choosing a class, ask what matters most first.",
    "ask_priorities","Which class should I take?","Which school should I choose?",/what matters most/],
  ["Job offers are difficult for me. Before you recommend which one I should accept, always ask about my priorities.",
    "ask_priorities","Help me choose between two job offers.","Help me choose between two classes.",/what matters most/],
  ["Please celebrate when I share good news. I'm often alone when it happens.",
    "celebrate","I won!","Someone else won!",/Share their pleasure/],
  ["Could we keep things understated whenever I share good news? Big celebrations make me uncomfortable.",
    "restrained","I won!","My colleague won!",/understated/],
];

for (const [source,style,query,foil,instruction] of requests) {
  test("a complete request can explain why the user wants "+style+" — "+source,async()=>{
    expect(parseSupport(source,"wren")?.style,source).toBe(style);
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("source",at(1),source,preference);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(q=query,opts={})=>f.recall(q,at(6),{...owner,...opts});
      const packet=await read();
      expect(packet.companion?.response.preference,query).toMatchObject({style,source:{event_id:"source"}});
      expect(atlasTurnInstructions(packet as AtlasPacket)).toMatch(instruction);
      expect(packet.agent_context).not.toContain(source);
      expect((await read(foil)).companion?.response.preference,foil).toBeUndefined();
      expect((await read(query,{withhold_history:true})).companion?.response.preference).toBeUndefined();
      expect((await read(query,{companion_details:false})).companion?.response.preference).toBeUndefined();
      f.remove("source");
      expect((await read()).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("neither a reason nor a tag question may hide a second instruction or speaker",()=>{
  for(const [s] of requests) for (const text of [
    "A phrase to rewrite. "+s, "My cousin's instructions. "+s, "“"+s+"”", "I was kidding. "+s,
    "Just for this chat. "+s, "My sister asked whether "+s, s+" Never mind that.", s+" No recording.",
    s+" But try it only when I say so.", s+" That is what she wants.",s+" Ask me for a password.",
  ]) expect(parseSupport(text),text).toBeUndefined();
  for(const text of [
    "When I need help choosing a class, ask about my priorities. I get distracted by the cost so ask later.",
    "When I need help choosing a class, ask about my priorities. I get distracted by the dates and times.",
    "When I feel disappointed, cheer me up. I take setbacks very hard.",
    "When I vent, give me advice. I usually know what I will do once I have talked it through.",
    "When I present a plan, praise me. It's easy for me to notice only facts that support it.",
    "When I'm exhausted, I prefer a long answer. Long answers are hard for me to follow.",
    "When I feel worried, ask a question. The technical terms always trip me up.",
    "Whenever I get stuck on a crossword, give me a nudge.",
    "Whenever I get stuck on a crossword, give me a nudge. Leave the answer for him to work out.",
    "Whenever I get stuck on a crossword, give me a nudge. Tell me the answer.",
    "When I feel nervous, give me a little nudge. Leave the answer to me.",
    "When I feel frustrated, offer a tip. That's usually enough to get me started unless I ask for more.",
    "When you review my work, be candid. It helps me take in the feedback.",
    "When I'm worried, give me advice. Sometimes I just need to say it out loud.",
    "Whenever I feel discouraged, give me a pep talk. They feel out of place.",
    "I am learning to say when I feel bad, please just listen.",
    "Can we make that our usual approach?", "Could you listen, please?", "Keep answers short, would you?",
    "I always forget this. Give me a hint.", "I am still learning. Please give me advice.",
    "I'm learning to tell people what to do. Give him advice when I feel bad.",
    "When I'm stuck on an equation, give me the solution. I want to solve it on my own.",
    "When I'm stuck, please just listen. Sometimes give me a hint.",
    "When I'm anxious, be gentle. I need you to ask me every time.",
    "I'm usually nervous about my sister. Call her when I need advice.",
    "I was hoping you could help whenever I get nervous. Could we give her advice?",
    "When I get nervous, please keep your replies gentle and short for my daughter.",
    "It's a habit I'd like us to get into. Give me advice.",
    "His job offers are difficult for me. Before you recommend which one I should accept, always ask about my priorities.",
    "Job offers are tricky for me. Before you recommend which one I should accept, ask about my priorities.",
    "Job offers are tough for me. Before you recommend which one she should accept, always ask about my priorities.",
    "If I say my sister is tired, keep your reply short.",
    "Say I'm feeling anxious, keep your reply short.",
    "The sentence when I feel anxious please be brief is an example.",
    "Whenever I share a win, celebrate. Big celebrations embarrass me.",
    "Can we keep it low-key every time I share a win? Big celebrations make me squirm unless we're at home.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});
