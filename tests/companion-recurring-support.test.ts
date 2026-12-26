import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:200};
const cases:[string,SupportStyle,string,string[],RegExp][]=[
  ["Could we make it a rule that you check with me before giving advice whenever I'm sad?",
    "ask_first","I'm feeling sad.",["I feel anxious.","I'm sad. What should I do?"],/Hold advice/],
  ["Going forward, ask me first before giving advice when I'm making a decision.",
    "ask_first","I'm weighing my options.",["What do you recommend?","I'm weighing my luggage."],/Hold advice/],
  ["Make listening your default whenever I talk about my writing group.",
    "listen","I want to talk about my writing group.",["I want to talk about my hiking group.","Can you help me find a writing group?"],/No advice/],
  ["Whenever I ask you to review my drawings, go easy on me.",
    "gentle","Could you review my drawing?",["Could you review my essay?","Could you review her drawing?"],/Be gentle/],
  ["Whenever I sound overwhelmed, offer me just one thing I can try.",
    "advise","I feel overwhelmed.",["I feel great.","I feel overwhelmed. Can you just listen?"],/one practical option/],
  ["Each time I'm stuck on a crossword, give me a small hint without the solution.",
    "hint","I'm stuck on a crossword.",["I'm stuck on a grant application.","I'm stuck on a crossword. Tell me the answer."],/one small hint/],
  ["When I feel lonely, give me a pep talk.",
    "encourage","I feel lonely tonight.",["My friend feels lonely.","I'm tired.","I feel lonely. No pep talk today."],/little encouragement/],
  ["When I ask for reassurance, keep your replies short.",
    "brief","I need some reassurance.",["I need directions.","I'd like a detailed explanation."],/one or two short sentences/],
  ["If I tell you I'm embarrassed, please avoid jokes.",
    "no_jokes","I feel embarrassed.",["I'm pleased.","She was embarrassed.","I'm embarrassed. Tell me a joke."],/jokes and teasing/],
  ["When we talk about choices, always ask me what matters most first.",
    "ask_priorities","I'm deciding between two jobs.",["Which would you recommend?","I've already decided.","I'm weighing the ingredients."],/what matters most/],
  ["When you give me feedback on my sketches, start with praise.",
    "praise_first","What do you think of my sketch?",["Do you like her sketch?","What do you think of my plans?"],/specific strength/],
  ["Whenever I mention my garden, ask me a question.",
    "ask_question","I want to talk about my garden.",["My garden is behind the house. How do I build a fence?","My neighbor started a garden."],/one gentle follow-up/],
];

for (const [request,style,trigger,foils,instruction] of cases) {
  test("the later reply uses a private "+style+" request only in its situation",async()=>{
    const rule=parseSupport(request);
    expect(rule?.style,request).toBe(style);
    expect(supportMatch(rule!,trigger,responseTurn(trigger)),trigger).toBeGreaterThan(0);
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("preference",at(1),request,{predicate:"support_preference"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(q=trigger,opts={})=>f.recall(q,at(5),{...owner,...opts});
      const packet=await read();
      expect(packet.companion?.response.preference).toMatchObject({style,source:{role:"user",event_id:"preference"}});
      expect(packet.agent_context).toContain("Standing preference");
      expect(packet.agent_context).not.toContain(request);
      const guide=atlasTurnInstructions(packet as AtlasPacket);
      expect(guide).toMatch(instruction);
      expect(guide).not.toContain(request);
      for(const q of [...foils,"I am in immediate danger. "+trigger,"Don't record this. "+trigger,"She said “"+trigger+"”"]) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(p.agent_context,q).not.toContain("Standing preference");
      }
      for(const opts of [{companion_details:false},{token_budget:1},{withhold_history:true},
          {conversation_scope:"thread",unverified_speaker:true,thread_id:"other"},{reply_style:"task"}]) {
        const p=await read(trigger,opts);
        expect(p.companion?.response.preference,JSON.stringify(opts)).toBeUndefined();
      }
      f.remove("preference");
      expect((await read()).companion?.response.preference).toBeUndefined();
    } finally { f.store.close() }
  });
}

test("editing, urgency, other people and one-time requests cannot set a default",()=>{
  for(const [request] of cases) {
    for(const s of ["For this reply only, "+request, "Please edit this. "+request, "She asked me to say "+request,
        "“"+request+"”", "Here's an example. "+request, "My sister's request is "+request,
        request+" Only for tonight.",request+" I was joking.",request+" Don't remember that.",request+" Call an ambulance.",
        request+" Make an exception for my best friend.",request+" And save what I say."])
      expect(parseSupport(s),s).toBeUndefined();
  }
  for(const text of [
    "If my daughter is embarrassed, don't joke.", "When I'm stuck, I need you to give Pete a hint.",
    "When I feel overwhelmed, give me one thing I can try today.", "When I feel lonely, I give myself a pep talk.",
    "I like to keep my replies short.", "I prefer short stories.", "I don't like the jokes in that novel.",
    "I prefer that you never critique my writing.", "Whenever I ask about the news, start by praising me.",
    "Whenever I get stuck on a problem, give me the answer and pretend it was a hint.",
    "Could we make it a rule that you tell my sister what matters to me when I vent?",
    "When we talk about decisions, tell me what my priorities should be.",
    "Whenever we talk about money, ask me for my password.", "Make listening to music your default when I'm sad.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});
