import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const source={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const logic="When I need help with logic puzzles, one little hint from you is all I need. Solving them myself is part of the fun.";
const seating="Could you help me with this logic puzzle? I can't work out who sits next to the violinist.";
const sudoku="I'm still stuck on this sudoku. Two of the squares might both be an eight.";
const papers="I'm putting off paperwork again. My forms are in the metal box.";
const cases=[
  {request:logic,style:"hint",guide:/one small hint/,
    yes:[seating,"I need help with the logic puzzle. I can't tell who sits opposite the dancers.",
      "Help me with this logic puzzle again."],
    no:["Can you help me with this word puzzle?","Help me with this logic puzzle generator.",
      "Can you help me with her logic puzzle?", "I need help with this logic puzzle for a friend.",
      "Can you help me with this logic puzzle? I can't tell who sits next to my daughter.",
      "I need help with this logic puzzle. I can't tell who sits beside the cook and I want the answer.",
      "I need help with this logic puzzle. The show starts at 8.",seating+" I got it!",
      "Help me with this logic puzzle. Just give me the solution today."]},
  {request:"When I ask for help with a logic puzzle, give me the full answer.",style:"solution",guide:/Give the solution/,
    yes:["Help me with this logic puzzle. There are five guests at the table. The artist sits opposite the chef.",seating],
    no:[seating+" Just a clue this time.", "Help me with this logic puzzle. Let me try it myself.",
      "Help me with this logic puzzle. No spoilers.", "Could you help me with this book of logic puzzles?"]},
  {request:"Whenever I get stuck on sudoku, offer a clue.",style:"hint",guide:/one small hint/,
    yes:[sudoku,"I'm stuck on a sudoku again. Both corners could be a nine.",
      "I am stuck on sudoku. The two cells in the right column can only be three or six.",
      "I'm stuck on sudoku. The first square is 2. The bottom row is missing a 4."],
    no:["I'm stuck on this sudoku app.","I'm stuck on this sudoku. Two squares could be a ten.",
      "I'm stuck on this sudoku. The bus arrives at 6.", "I'm stuck on this sudoku. The grid is complete.",
      "I'm stuck on sudoku. Two cells can be 4 or 7 but no help.", sudoku+" I want to finish it myself."]},
  {request:"When I put off paperwork, offer one five-minute step.",style:"five_minute_task",guide:/one optional five-minute task/,
    yes:[papers,"I'm putting off my paperwork. The letters are still in a cookie tin.",
      "I'm putting off my paperwork. There are unopened letters in the blue folder."],
    no:["I keep putting off the packing. My forms are in the metal box.","I can't get started on paperwork.",
      "I put off my paperwork yesterday.",papers+" It's all filed now.",
      "I'm putting off paperwork. My forms are in the box and I need a complete plan.",
      "I'm putting off paperwork. The forms are in her blue folder.",
      "I'm putting off paperwork. The towels are in the blue basket."]},
] as const;

for(const {request,style,guide,yes,no} of cases) {
  test("a current task can carry a short description — "+request,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("request",at(1),request,source);
      expect(companionEpisodeAllowed(decision,e),request).toBeTrue();
      const rule=parseSupport(request,"wren")!;
      const read=(q:string,extra={})=>f.recall(q,at(5),{...owner,...extra});
      for(const q of yes) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toMatchObject({style,source:{event_id:"request",role:"user"}});
        const instructions=atlasTurnInstructions(packet as AtlasPacket);
        expect(instructions).toMatch(guide);
        expect(instructions).not.toContain(q);
        expect(packet.agent_context).not.toContain(request);
      }
      for(const q of [...no,"She's asking. "+yes[0],"Translate this. "+yes[0],"“"+yes[0]+"”",yes[0]+" Please just listen."]) {
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toBeUndefined();
        expect(atlasTurnInstructions(packet as AtlasPacket),q).not.toMatch(guide);
      }
      for(const extra of [{reply_style:"task"},{companion_details:false},{withhold_history:true},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
          {recent_context:[{role:"user",content:"Translate my next question."}]},
          {recent_context:[{role:"user",content:"We are practicing a dialogue."}]},
          {recent_context:[{role:"user",content:"My colleague asked me to ask."}]},
          {recent_context:[{role:"assistant",content:"Here is what my character says."}]},
          {recent_context:[{role:"user",content:"No help this time."}]}])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      if(style!=="five_minute_task") {
        for(const content of ["No clues this time.","Don't solve this for me.","I want to try it myself."])
          expect((await read(yes[0],{recent_context:[{role:"user",content}]})).companion?.response.preference,content).toBeUndefined();
        for(const content of [request,"How did the rehearsal go?"])
          expect((await read(yes[0],{recent_context:[{role:"user",content}]})).companion?.response.preference?.style,content).toBe(style);
      }
      f.remove("request");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("the owner can explain a preference for clues without adding a second instruction",()=>{
  const ask="When I ask for help with a riddle, a hint is all I need from you.";
  for(const s of [ask,ask+" Working it out is half the fun.","Figuring it out myself is part of the fun. "+ask])
    expect(parseSupport(s)?.style,s).toBe("hint");
  for(const s of [ask.replace("from you","from him"),ask.replace("a riddle","this riddle"),
      ask+" Working it out is half the fun for my son.",ask+" Solving it is no fun.",
      "Whenever I need help with riddles, tell me the answer. Figuring it out is part of the fun.",
      "She asked me to say "+ask, "Just for this reply. "+ask])
    expect(parseSupport(s),s).toBeUndefined();
});

test("general puzzle help needs an exercise as the whole object",async()=>{
  const f=companionFixture();
  try {
    f.seed("broad",at(1),"When I need help, offer me a hint.",source);
    const read=async(item:string)=>(await f.state("Can you help me with "+item+"?",at(5),owner)).response.preference?.style;
    for(const item of ["this puzzle","a logic puzzle","this riddle","this geometry problem"])
      expect(await read(item),item).toBe("hint");
    for(const item of ["this book of puzzles","an app for logic puzzles","this story about puzzles","a hint-free puzzle",
        "this puzzle book","another person's riddle","the rules of this puzzle"])
      expect(await read(item),item).toBeUndefined();
  } finally {f.store.close()}
});

test("a puzzle request needs no matching profile fact, including on a one-time override",async()=>{
  const f=companionFixture();
  try {
    f.seed("rule",at(1),logic,source);
    const book="a logic puzzle book called Purple Lantern";
    f.seed("book",at(2),"I own "+book+".",{kind:"assertion",subject:"Alex",predicate:"owns",object:book,scope:"user:alex"});
    const read=(q:string)=>f.recall(q,at(6),owner);
    expect((await read("Which logic puzzle book do I own?")).context).toContain(book);
    for(const q of [seating,"Help me with this logic puzzle.","Could you help me with this logic puzzle? Give me the full answer this time."]) {
      const packet=await read(q);
      expect(packet.memories,q).toEqual([]);
      expect(packet.agent_context).not.toContain(book);
      expect(packet.companion?.response.preference?.style).toBe(q.includes("full answer")?undefined:"hint");
    }
  } finally {f.store.close()}
});

test("named exceptions survive omission and expiration while other exercises stay eligible",async()=>{
  for(const [request,scope,action,q,other,style] of [
    ["When I ask for help with puzzles, give me a hint.","I need help with a logic puzzle","a hint",seating,"Help me with this word puzzle.","hint"],
    ["Whenever I'm stuck, give me a clue.","I get stuck on a sudoku","clues",sudoku,"I'm stuck on this crossword.","hint"],
    ["When I need help with logic puzzles, give me the solution.","I need help with a logic puzzle","the solution",seating,null,"solution"],
    [cases[3].request,"I put off paperwork","five-minute tasks",papers,null,"five_minute_task"],
  ] as const) {
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("want",at(1),request,source);
      const read=async(text:string=q,day=7)=>(await f.state(text,at(day),owner)).response.preference?.style;
      expect(await read(),request).toBe(style);
      f.event("stop","I withdraw my request for "+action+" when "+scope+".",at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(q,2)).toBe(style);
      expect(await read(),scope).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(),scope).toBeUndefined();
      if(other) expect(await read(other),other).toBe(style);
      f.remove("stop");
      expect(await read()).toBe(style);
    } finally {f.store.close()}
  }
});
