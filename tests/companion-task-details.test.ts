import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {parseSupport,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:220};
const source={predicate:"support_preference"};
const noProposal={...offline,async curate(){return {decisions:[]}}};

const exercises:[string,SupportStyle,string[],string[],RegExp][]=[
  ["Whenever I get stuck on a sudoku, offer a small hint.","hint",[
    "I'm stuck on a sudoku. The cells in the bottom row can only be 3 or 7.",
    "I am stuck on a sudoku. A pair of cells in the second column can be 5 or 8.",
    "I'm stuck on sudoku."],[
    "I'm working on a sudoku app.", "I'm stuck on the sudoku app.", "She's stuck on sudoku.",
    "I'm stuck on a sudoku. Can you explain the rules?", "I'm stuck on a sudoku. These cells can only be 3 or 5. Give me the answer.",
    "I was stuck on sudoku. I solved it.", "I'm stuck on sudoku. My meeting can be at 3 or 5."],/one small hint/],
  ["When I ask for help with geometry homework, give me a clue.","hint",[
    "Could you help me with my geometry homework? I need to find the area of a triangle.",
    "Can you help me with my geometry homework? I have to calculate the angle at B."],[
    "I'm helping Jim with geometry homework.", "Help me with geometry homework for my kid.",
    "Help me with my geometry homework. I need to find an apartment.",
    "Help me with my geometry homework. I have to calculate the area, but don't help.",
    "Can you help me with geometry homework? I need to find the angle for him."],/one small hint/],
  ["Whenever I need help with my algebra homework, start with a hint.","hint",[
    "Please help me with my algebra homework. I have to factor x squared plus five.",
    "I need help with algebra homework. I need to solve for x."],[
    "I need help with my algebra homework. I have to call my friend.",
    "I need help with physics homework. I have to factor x squared plus five.",
    "Can you help me with my algebra homework? I have to factor in the cost of paper."],/one small hint/],
  ["When I get stuck on a riddle, a tiny hint is all I need.","hint",[
    "I'm stuck on a riddle about a man who walks on water but never gets wet.",
    "I'm stuck on a riddle about a little animal that carries a light."],[
    "I solved a riddle about a musician.", "I'm stuck on a riddle about a cat. Just tell me the answer.",
    "I'm stuck on a riddle about a dog, but I want to solve it myself.",
    "I'm stuck on a riddle about my sister.", "I'm stuck on a riddle book.",
    "I'm stuck on a riddle about a traveler who was real, not fictional.",
    "I'm stuck on a riddle about a traveler who carries a bag. Never mind."],/one small hint/],
  ["When I need help picking a class, ask about my priorities first.","ask_priorities",[
    "I need help picking a class. I'm torn between a pottery class and a drawing class.",
    "Help me choose a class. I'm deciding between a ceramics class and a workshop."],[
    "I need help picking a class. I'm torn between a day trip and a new bike.",
    "I need help picking a class. She is torn between a painting class and a workshop.",
    "I need help picking a class. I'm torn between a pottery class and a bike. Can you pick one?",
    "I need help picking a classroom. I'm torn between a large room and a small room.",
    "I need help picking a class. I'm torn between my colleague's class and a workshop."],/what matters most/],
  ["When I can't decide where to go on holiday, ask me what matters most first.","ask_priorities",[
    "I can't decide where to go on holiday. I'm down to the lake or the mountains.",
    "I cannot decide where to go on holiday."],[
    "I can't decide where to go for dinner.", "I can't decide where to go on holiday for my sister.",
    "I finally decided where to go on holiday.", "I can't decide where to go on holiday. Just pick one.",
    "I can't decide where to go on holiday. I'm down to the lake or my friend can help."],/what matters most/],
];
for (const [request,style,questions,other,guide] of exercises) {
  test("keep the task together with its details for "+request,async()=>{
    expect(parseSupport(request,"wren")?.style).toBe(style);
    const f=companionFixture();
    try {
      f.seed("rule",at(1),request,source);
      const read=(q:string,extra={})=>f.recall(q,at(6),{...owner,...extra});
      for(const q of questions) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"rule"}});
        expect(atlasTurnInstructions(p as AtlasPacket)).toMatch(guide);
        expect(p.agent_context).not.toContain(request);
      }
      for (const q of [...other,"Imagine this. "+questions[0],"My colleague said “"+questions[0]+"”",questions[0]+" No more questions."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"}])
        expect((await read(questions[0],extra)).companion?.response.preference).toBeUndefined();
      f.remove("rule");
      expect((await read(questions[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close();}
  });
}

test("task details cannot bypass a withdrawn exception when the named request is gone",async()=>{
  for (const [general,scope,style,query,unrelated] of [
    ["Whenever I get stuck, give me a hint.","I get stuck on a riddle","hint",exercises[3][2][0],"I'm stuck on a logic puzzle."],
    ["Whenever I am choosing between options, ask about my priorities.","I can't decide where to go on holiday","ask_priorities",exercises[5][2][0],"I'm choosing between two workshops."],
  ] as const) {
    const f=companionFixture(":memory:",noProposal);
    try {
      const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.style;
      f.seed("rule",at(1),general,source);
      expect(await read(query),general).toBe(style);
      f.event("withdraw","I withdraw my request for when "+scope+".",at(2));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await read(query),scope).toBeUndefined();
      expect(await read(unrelated)).toBe(style);
      f.remove("withdraw");
      expect(await read(query)).toBe(style);
    } finally {f.store.close();}
  }
});
