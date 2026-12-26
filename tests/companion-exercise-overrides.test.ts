import {expect,test} from "bun:test";
import {atlasTurnInstructions,taskGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {immediateHelp} from "../src/companion-immediate-help.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const puzzle="I'm stuck on a number puzzle. Four consecutive odd integers total 56. ";
const sudoku="I'm stuck on this sudoku. Both corners could be a nine.";
const answer="Would you show me the complete answer with the reasoning this time?";
const hint="Could you give me just one small hint, please?";
const cases=[
  [puzzle+answer,"solve"],
  [puzzle+"Show me the full solution with the steps.","solve"],
  [puzzle+"Give me the complete answer with reasoning.","solve"],
  [puzzle+"Please explain the solution with steps.","solve"],
  [puzzle+hint,"hint"],
  [puzzle+"No hints today.",null],
  [puzzle+"Let me try it myself.",null],
  [puzzle+"I want to do it alone.",null],
  [puzzle+"Don't help me.",null],
  ["Wren, can you help me with this logic puzzle? There are five guests at the table. Explain the answer.","solve"],
  ["This chess puzzle has me stumped. White to move. Please offer me a single clue.","hint"],
  [sudoku+" Wren, just give me a clue instead.","hint"],
  ["I need help with an algebra problem. I need to solve for x. Give me the answer with an explanation.","solve"],
  ["I'm stuck on an anagram of rates. The answer should be a flower. Just one hint, please.","hint"],
  ["This riddle has me stumped. It has two hands. No spoilers.",null],
  ["Could you give me a clue, please? I am stuck on a crossword.","hint"],
  ["Help me with this crossword. No help for now.",null],
] as const;

test("an explicit exercise direction uses only this turn and leaves a standing preference intact",async()=>{
  const f=companionFixture();
  try {
    f.seed("rule",at(1),"Whenever I get stuck on number puzzles, give me a hint.",{predicate:"support_preference"});
    f.seed("solution",at(1),"Whenever I get stuck on sudoku, give me the solution.",{predicate:"support_preference"});
    const book="the Complete Number Puzzle Solution Book";
    f.seed("book",at(2),"I own "+book+".",{kind:"assertion",subject:"Alex",predicate:"owns",object:book,scope:"user:alex"});
    const read=(text:string,opts={})=>f.recall(text,at(6),{...owner,...opts});
    for(const [q,direction] of cases) {
      expect(immediateHelp(q,"wren"),q).toBe(direction);
      for(const companion of [true,false]) {
        const p=await read(q,{companion,companion_details:companion});
        expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
        expect(p.memories,q).toEqual([]);
        expect(p.context,q).toBe("");
        expect(p.agent_context??"",q).not.toContain(book);
        expect(p.companion?.response.preference,q).toBeUndefined();
        if (!companion) expect(p.companion,q).toBeUndefined();
        else expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(direction ? taskGuidance[direction].guide : "");
      }
    }
    expect((await read(puzzle+"Can you help?")).companion?.response.preference?.style).toBe("hint");
    expect((await read(sudoku)).companion?.response.preference?.style).toBe("solution");
    for(const text of ["",puzzle])
      expect((await read(text+"Which number puzzle solution book do I own?")).context).toContain(book);
  } finally {f.store.close()}
});

test("a question, unrelated statement, quotation or different task cannot supply a detail or direction",()=>{
  for(const q of [
    puzzle.replace("odd integers","red cars")+answer,puzzle.replace("56.","56?")+answer,
    puzzle.replace("puzzle.","puzzle?")+hint,puzzle.replace("number puzzle","word puzzle")+answer,
    puzzle.replace("number puzzle","number puzzle book")+hint,puzzle.replace("I'm","She is")+answer,
    "I'm stuck on a number puzzle. The shop closes at 6. "+answer,
    "I'm stuck on a crossword. My flight is at 9. No clues.",
    "I'm stuck on a number puzzle. No hints. "+hint,
    puzzle+"Give me a hint?",puzzle+"I solved it. "+hint,puzzle+"Don't give me a hint.",
    puzzle+"Give her the answer.",puzzle+"Give me a hint and the full solution.",puzzle+"Give me two hints.",
    puzzle+"Who gave me a clue?",puzzle+"Where is my number puzzle book?",puzzle+"Rae, "+hint,
    "She said “"+puzzle+answer+"”","Translate this. "+puzzle+hint,puzzle+"“Show me the answer.”",
    puzzle+"No hints?",puzzle+answer+" Just listen.",puzzle+answer+" Don't use my history.",
  ]) expect(immediateHelp(q,"wren"),q).toBeUndefined();
});

test("the exercise stays out of search when a host setting or prior attribution suppresses guidance",async()=>{
  const f=companionFixture();
  try {
    const q=puzzle+answer;
    const read=(opts={})=>f.recall(q,at(6),{...owner,session_start:true,...opts});
    expect(atlasTurnInstructions(await read() as AtlasPacket)).toBe(taskGuidance.solve.guide);
    for(const options of [{reply_style:"task"},{reply_style:"listen"},{withhold_history:true},{token_budget:0},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"My friend asked me to ask."}]},
        {recent_context:[{role:"user",content:"The next line is a quotation."}]},
        {recent_context:[{role:"user",content:"Hello!",author_id:"rae"}]}]) {
      const p=await read(options);
      expect(p.retrieval.history_withheld,JSON.stringify(options)).toBeTrue();
      expect(atlasTurnInstructions(p as AtlasPacket),JSON.stringify(options)).not.toBe(taskGuidance.solve.guide);
    }
    const urgent=await f.recall(q+" I'm in immediate danger.",at(6),owner);
    expect(urgent.companion?.response.posture).toBe("safety");
  } finally {f.store.close()}
});
