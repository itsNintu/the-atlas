import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:220};
const episode={predicate:"support_preference"};
const noClaims={...offline,async curate(){return {decisions:[]}}};
const reports=[
  {subject:"anagrams",yes:[
    "I'm still stuck on an anagram of rates. The answer should be a flower.",
    "This anagram of listen has me stumped. The word is supposed to be an adjective.",
    "I'm stuck on an anagram of ideas. The word has five letters.",
    "I am stumped by this anagram. The last letter is n."],
    no:["I worked out the anagram of rates.","I'm stuck on an anagram of my name.",
      "I'm stuck on an anagram of a puzzle.",
      "I'm stuck on a book of anagrams.","I'm stuck on an anagram of rates and a crossword.",
      "I'm stuck on an anagram of rates. The answer is stare.",
      "I'm stuck on an anagram of rates. The answer should be a hint.",
      "I'm stuck on an anagram of rates. The game starts in ten minutes.",
      "I'm stuck on a word puzzle. The answer should be a flower."]},
  {subject:"a riddle",yes:[
    "This riddle has me stumped. It's about something that has an eye but cannot see.",
    "The logic riddle has me completely stumped. It has legs but can't run.",
    "The riddle has me stumped. It has two hands.",
    "This riddle has me stumped. What has a neck but no head?",
    "This riddle has stumped me. It's about a little house with no doors."],
    no:["My little brother has me stumped.","This riddle has my brother stumped.",
      "I wrote a riddle about a house.","The book of riddles has me stumped.",
      "That riddle had me stumped.","This riddle has me stumped. I know the answer now.",
      "This riddle has me stumped. It's about a game I invented.",
      "This riddle has me stumped. It's about a bird but never mind.",
      "This riddle has me stumped. It has expired.",
      "This riddle has me stumped. It's about a bird but enough now.",
      "This riddle has me stumped. It's about a different puzzle.",
      "This riddle has me stumped. What trains run at noon but not in the morning?",
      "This riddle has me stumped. What has a face but no nose and can you call my friend?",
      "This riddle has me stumped. It's about something that has wheels but can't turn and I need an answer.",
      "This riddle has me stumped. The bus is late.","This riddle has me stumped?"]},
  {subject:"chess puzzles",yes:[
    "I'm stuck on this chess puzzle. Black has to win in three moves and I can't figure out how.",
    "This chess puzzle has me stumped. White to move. Mate in two.",
    "This chess puzzle has me stumped. How do I force checkmate in two?",
    "I'm stuck on a chess puzzle. The white queen is on g3."],
    no:["I'm stuck on a chess puzzle book.","I finished my chess puzzle. This crossword has me stumped.",
      "The word puzzle has me stumped.","His chess puzzle has me stumped.",
      "This chess puzzle has me stumped. How do I find a move to Chicago?",
      "I'm stuck on this chess puzzle. White has to win in three moves but I found the answer.",
      "I'm stuck on this chess puzzle. Black has to win in two moves and I want to try alone.",
      "I'm stuck on a chess puzzle. My friend has to win in three moves.",
      "I'm stuck on this chess puzzle. The interview starts at 2."]},
] as const;

for(const {subject,yes,no} of reports) {
  test("a firsthand difficulty can describe the task without asking for the answer — "+subject,async()=>{
    const request="Whenever I get stuck on "+subject+", give me a small hint.";
    const f=companionFixture();
    try {
      f.seed("want",at(1),request,episode);
      const rule=parseSupport(request,"wren")!;
      const read=(text:string,extra={})=>f.recall(text,at(7),{...owner,...extra});
      for(const text of yes) {
        expect(currentSupportConditions(text,"wren")?.map(supportScope),text).toContain(supportScope(rule));
        const packet=await read(text);
        expect(packet.companion?.response.preference,text).toMatchObject({style:"hint",source:{event_id:"want",role:"user"}});
        const directions=atlasTurnInstructions(packet as AtlasPacket);
        expect(directions).toMatch(/one small hint/);
        expect(directions).not.toContain(text);
        expect(packet.agent_context).not.toContain(request);
      }
      for(const text of [...no,"He says "+yes[0],"“"+yes[0]+"”","Translate this. "+yes[0],
          yes[0]+" I solved it.",yes[0]+" Just tell me the answer.",yes[0]+" No clues today."]) {
        const packet=await read(text);
        expect(packet.companion?.response.preference,text).toBeUndefined();
        expect(atlasTurnInstructions(packet as AtlasPacket),text).not.toMatch(/one small hint/);
      }
      for(const extra of [{companion_details:false},{withhold_history:true},{reply_style:"task"},
          {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
          {recent_context:[{role:"assistant",content:"Repeat after me."}]},
          {recent_context:[{role:"user",content:"My classmate asked me to ask."}]},
          {recent_context:[{role:"user",content:"I want to solve it myself."}]}])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      f.remove("want");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("changing the order of a difficulty report preserves its exact subject for hints and refusals",()=>{
  const tasks=["anagram","riddle","chess puzzle","logic puzzle","word puzzle","sudoku","crossword","equation","geometry exercise"];
  const rules=tasks.map(task=>parseSupport("Whenever I get stuck on the "+task+", give me a hint.","wren")!);
  for(const task of tasks) for(const query of ["I'm stuck on this "+task+".","The "+task+" has me stumped.","This "+task+" has stumped me."]) {
    const turn=responseTurn(query,undefined,"wren");
    const scopes=currentSupportConditions(query,"wren")?.map(supportScope);
    for(const rule of rules) {
      expect(supportMatch(rule,query,turn,[],"wren")>0,query+" / "+rule.topic).toBe(rule.topic===task);
      expect(scopes?.includes(supportScope(rule)),query+" / "+rule.topic).toBe(rule.topic===task);
    }
  }
});

test("a retained refusal still limits a broader hint on the same exercise",async()=>{
  for(const [broad,scope,query,other] of [
    ["I get stuck","I get stuck on anagrams",reports[0].yes[0],reports[1].yes[0]],
    ["I get stuck on anagrams","I get stuck on an anagram of rates",reports[0].yes[0],"I'm stuck on an anagram of rate."],
    ["I get stuck","I get stuck on riddles",reports[1].yes[0],reports[2].yes[0]],
    ["I get stuck on puzzles","I get stuck on a chess puzzle",reports[2].yes[0],"I'm stuck on a word puzzle."],
    ["I need help","I get stuck on a chess puzzle",reports[2].yes[2],"Help me with this word puzzle."],
  ]) {
    const f=companionFixture(":memory:",noClaims);
    try {
      const read=async(text:string,day=6)=>(await f.state(text,at(day),owner)).response.preference?.source.event_id;
      f.seed("want",at(1),"Whenever "+broad+", give me a hint.",episode);
      expect(await read(query),query).toBe("want");
      f.event("stop","I withdraw my request for hints when "+scope+".",at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(query,2),scope).toBe("want");
      expect(await read(query),scope).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(query),scope).toBeUndefined();
      expect(await read(other),other).toBe("want");
      f.remove("stop");
      expect(await read(query),scope).toBe("want");
    } finally {f.store.close()}
  }
});
