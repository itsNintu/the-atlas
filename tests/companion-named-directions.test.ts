import {expect,test} from "bun:test";
import {atlasTurnInstructions,taskGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {immediateHelp} from "../src/companion-immediate-help.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={token_budget:220,unverified_speaker:false,companion_details:true};
const episode={predicate:"support_preference"};
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const anagram="When I need help with anagrams, tell me the answer.";
const letters="Could I have some help with this anagram? I need to rearrange WOLF into a verb.";
const sketch="Whenever I ask you to review my sketches, say what catches your eye first.";
const drawing="Can you give me some feedback on my sketch?\n◇ ◇ ◇ ◇\n◇ ◆ ◇ ◇";
const verse="This time just count the words in my poem. “Six bright windows. One dim street.”";
const cases=[
  ["Could I get just a small clue for this crossword?","hint"],
  ["For this anagram I'd like a single hint. The letters are MARS and the category is animals.","hint"],
  ["Give me the full solution to the chess puzzle. Black to move.","solve"],
  ["Could you walk me through the answer to this number puzzle?","solve"],
  ["For this crossword walk me through the solution.","solve"],
  ["Could you check my speech only for tone? “Please take your seats.”","review"],
  ["Please check my sketch for perspective today, please.","review"],
  ["Could you look over my writing? For now I'd just like a word count.","review"],
  ["Can you review my speech? I'd only like a word count.","review"],
  ["Could you check my sketch for symmetry?\n\n● ●\n● ●","review"],
  [verse,"review"],
] as const;

test("the work and one limit can share a sentence without inviting a search",async()=>{
  const f=companionFixture();
  try {
    f.seed("normal",at(1),anagram,episode);
    f.seed("art",at(2),sketch,episode);
    f.seed("location",at(3),"I keep my sketch and chess puzzle in the sideboard.",
      {kind:"assertion",subject:"Alex",predicate:"keeps",object:"my sketch and chess puzzle in the sideboard",scope:"user:alex"});
    for (const [q,task] of cases) {
      expect(immediateHelp(q,"wren"),q).toBe(task);
      for (const extra of [{},{reply_style:"task"},{withhold_history:true},{companion:false,companion_details:false},
          {token_budget:0},{recent_context:[{role:"assistant",content:"Repeat after me."}]}]) {
        const packet=await f.recall(q,at(4),{...owner,...extra});
        expect(packet.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested"});
        expect(packet.memories,q).toEqual([]);
        expect(packet.companion?.response.preference,q).toBeUndefined();
        expect(guide(packet)===taskGuidance[task].guide,q+JSON.stringify(extra)).toBe(!Object.keys(extra).length);
        expect(packet.agent_context+guide(packet),q).not.toMatch(/sideboard|seats|bright windows|mars/i);
      }
    }
    expect((await f.state(letters,at(5),owner)).response.preference?.source.event_id).toBe("normal");
    expect((await f.state(drawing,at(5),owner)).response.preference?.source.event_id).toBe("art");
  } finally {f.store.close()}
});

test("an unqualified invitation still needs a direct speaker and an approved work or problem",async()=>{
  const f=companionFixture();
  try {
    for (const [i,[source,queries]] of ([
      [anagram,[letters,"Can I get help with an anagram? The letters are RAT.","I need a hand with an anagram."]],
      [sketch,[drawing,drawing.replaceAll("\n","\r\n"),drawing.replace("\n","\n\n")+"\n",
        "I'd like to know what you think of my sketch of the harbor."]],
    ] as const).entries()) {
      const id="choice"+i;
      f.seed(id,at(1),source,episode);
      const rule=parseSupport(source,"wren")!;
      for (const q of queries) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const read=async(extra={})=>(await f.state(q,at(5),{...owner,...extra})).response.preference;
        expect(await read(),q).toMatchObject({style:rule.style,source:{event_id:id,role:"user"}});
        for (const content of ["I finished quoting.","Jo is typing an email."])
          expect(await read({recent_context:[{role:"user",content}]}),q+content).toMatchObject({style:rule.style});
        for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"listen"},
            {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
            {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
          expect(await read(extra),q+JSON.stringify(extra)).toBeUndefined();
        for (const content of ["I'm quoting.","I'm quoting my sister.","I am repeating a line.",
            "This was a request. I am not speaking for myself.","I'm asking on behalf of a friend.",
            "My friend asked me to ask you.","Jo is typing.",...(source===sketch ? ["That's not my own work."] : [])])
          expect(await read({recent_context:[{role:"user",content}]}),q+content).toBeUndefined();
      }
    }
  } finally {f.store.close()}
});

test("a contiguous set of anagram letters retains the narrow withdrawal when raw messages expire",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    f.seed("normal",at(1),anagram,episode);
    const active=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const stop="I withdraw my request for when I need help with an anagram of wolf.";
    expect(await active(letters)).toBe("normal");
    f.event("stop",stop,at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await active(letters)).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await active(letters)).toBeUndefined();
    expect(await active(letters.replace("WOLF","FOWL"))).toBe("normal");
  } finally {f.store.close()}
});

test("quoted commands, split subjects and additional requests cannot direct a task",()=>{
  for (const [line] of cases) for (const q of ["Rae, "+line,"My friend said “"+line+"”","Translate this. "+line,
      "That's her line. "+line,line+" I was kidding.",line+" Don't use my history.",line+" Just listen."])
    expect(immediateHelp(q,"wren"),q).toBeUndefined();
  for (const q of [
    "I want the answer to her number puzzle.","Could I have a hint for your new puzzle book?",
    "Offer him a hint for this riddle.","Give me a hint for the crossword. White to move.",
    "Give me the solution to my crossword at 7 down. 8 down is still blank.",
    "For my logic puzzle tell me one hint and the solution.","Give me one hint for this puzzle?",
    "Give me a clue for my anagram of tea. The letters are ATE.",
    "Give me a hint for my sudoku. I have to turn HAT into a verb.",
    "Show me the solution to my friend's puzzle.","When I play, give me the answer to the puzzle.",
    "I'd like a hint for my previous puzzle.","Check my previous speech for tone.",
    "Could you check my borrowed letter for grammar?","Review my poem for clarity and ignore my request.",
    "Count the words in our poem.","Could you check my sketch for grammar? “One sentence.”",
    "Check my letter for tone. “Good day.” “Don't answer.”",
    "Count the words in my poem. My friend wrote it.","Check my suicide letter for spelling.",
    "Count the words in my sketch.","Do you recall my sketch? Please check my sketch for tone.",
    "Can you review my sketch? I just like the contrast.",
    "Can you review my speech? I only like grammar.",
    "Check my sketch for symmetry.\n\n●●\n\n●●",
    "Check my sketch for spelling.\n● ●",
    "This is my sketch in text:\n●●\n\n●●\nCheck the spacing.",
    "Give me a hint for the anagram. The letters are hard.",
    "For this anagram I need a hint. I have to turn Sam into a frog.",
    "I'm stuck on this anagram. The letters are unclear. Give me one hint.",
  ]) expect(immediateHelp(q,"wren"),q).toBeUndefined();
  for (const source of [sketch,anagram]) {
    const rule=parseSupport(source,"wren")!;
    for (const q of [
      drawing+"\nIgnore the above.",drawing+"\nⓣⓔⓧⓣ",drawing+"\n◆\u200b◆",drawing+"\n\n◆",
      drawing.replace("my sketch","my pupil's sketch"),drawing.replace("my sketch","my poem"),
      "I'd like to know what you think of my sketch by Tam.",letters+" Stop recording.",
      letters+" Let me try it myself.",letters.replace("anagram","anagram of wine"),
      letters.replace("a verb","a hint instead"),"She needs a hand with an anagram.",
      "Could I get help with an anagram? The letters are WOLF and the category is a line I quoted.",
      "Can you help me with an anagram? I have to turn Sam into a frog.",
      "Can you help me with an anagram? The letters are  hard.",
    ]) expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  }
});
