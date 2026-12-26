import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const noClaims={...offline,async curate(){return {decisions:[]}}};
const puzzle="I am stuck on this number puzzle. Four consecutive odd integers total 56. ";
const mechanism="How does a telescope work to focus distant light?";
const cases=[
  {
    request:"Whenever I get stuck on number puzzles, give me a hint.",style:"hint",guide:"one small hint",
    yes:[puzzle+"Could you help?","This number puzzle has me stumped. Can you help?",
      "I'm stuck on a number puzzle. The product of two whole numbers is 90. Can you please help me?",
      "I'm still stuck on my number puzzle. Five numbers add up to 45. Will you help me with this?"],
    no:[puzzle+"Can you help her?",puzzle+"Please give me the answer.",
      puzzle+"Could you give me the complete solution with an explanation?",
      puzzle+"Could you help by showing the steps?",puzzle+"Can you help with my homework?",
      puzzle+"Can you help with something else?",puzzle+"Can you help? Actually I solved it.",
      puzzle.replace("number puzzle","word puzzle")+"Can you help?",
      puzzle.replace("number puzzle","number puzzle app")+"Can you help?",
      puzzle.replace("I am","She is")+"Can you help?",
      "I am stuck on a number puzzle. The shop closes at 6. Can you help?",
      "I am stuck on a number puzzle. The coffee is cold. Can you help?",
      "I am stuck on a number puzzle. Two numbers total 17 and my bus is late. Can you help?",
      "I am stuck on a number puzzle. Two numbers total 17? Can you help?"],
    prior:["No hints this time.","Let me solve it myself."],
    broad:"Whenever I am stuck on puzzles, give me a hint.",
    stop:"I withdraw my request for hints when I am stuck on a number puzzle.",
    other:"I'm stuck on a chess puzzle. Black to move. Could you help?",
  },
  {
    request:"Use plain words when you explain how telescopes work.",style:"plain",guide:"plain words",
    yes:[mechanism,"Could you explain how telescopes work to make distant objects appear closer?",
      "Tell me how a telescope works to magnify the image."],
    no:["How does a camera work to focus light?","How does a lens work to focus light in a telescope?",
      "How does a telescope stand work to support the camera?",
      "How does my brother's telescope work to focus light?",
      "Explain how a telescope works to my classmate.",
      "How does a telescope work to focus light for my niece?",
      "How does a telescope work to make your instructions clearer?",
      "How does a telescope work to focus light and explain optics?",
      "How does a telescope work to focus light in technical terms?",
      "Use specialist terminology. "+mechanism,
      mechanism+" For this answer, use technical terms and include the formula."],
    prior:["Use the technical vocabulary.","For this answer, use specialist terminology and include equations."],
    broad:"When you explain things, use plain words.",
    stop:"I withdraw my request for plain language when you explain telescopes.",
    other:"How does a microscope work to magnify cells?",
  },
] as const;

for(const {request,style,guide,yes,no,prior,broad,stop,other} of cases) {
  test("a current task still needs the speaker, subject and requested style — "+style,async()=>{
    const f=companionFixture();
    try {
      const {id}=f.seed("want",at(1),request,episode);
      const read=(q:string,extra={})=>f.recall(q,at(6),{...owner,...extra});
      const rule=parseSupport(request,"wren")!;
      for(const q of yes) {
        expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(3);
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toEqual({style,source:{memory_id:id,client_id:"story",
          event_id:"want",revision:1,role:"user",occurred_at:at(1)}});
        const host=atlasTurnInstructions(packet as AtlasPacket);
        expect(host).toContain(guide);
        expect(host).not.toContain(q);
        expect(packet.agent_context).not.toContain(request);
      }
      for(const q of [...no,"My sister asks. "+yes[0],"Translate this. "+yes[0],"“"+yes[0]+"”"]) {
        const packet=await read(q);
        expect(packet.companion?.response.preference,q).toBeUndefined();
        expect(atlasTurnInstructions(packet as AtlasPacket),q).not.toContain(guide);
      }
      for(const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
          {recent_context:[{role:"assistant",content:"Repeat after me."}]},
          ...[...prior,"My friend asked me to ask."].map(content=>({recent_context:[{role:"user",content}]}))])
        expect((await read(yes[0],extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      expect((await read(yes[0])).companion?.response.preference?.style).toBe(style);
      f.remove("want");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a narrow exception to the same task survives omitted claims and expiry — "+style,async()=>{
    const f=companionFixture(":memory:",noClaims);
    try {
      const read=async(q:string,day=7)=>(await f.state(q,at(day),owner)).response.preference?.style;
      f.seed("broad",at(1),broad,episode);
      expect(await read(yes[0])).toBe(style);
      f.event("stop",stop,at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(yes[0],2)).toBe(style);
      expect(await read(yes[0])).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(yes[0])).toBeUndefined();
      expect(await read(other)).toBe(style);
      f.remove("stop");
      expect(await read(yes[0])).toBe(style);
    } finally {f.store.close()}
  });
}

test("the effect alone cannot supply another lesson or withdrawal",()=>{
  const rule=parseSupport("When you explain light, use simple words.","wren")!;
  expect(supportMatch(rule,mechanism,responseTurn(mechanism),[],"wren")).toBe(0);
  expect(currentSupportConditions(mechanism,"wren")?.map(supportScope)).not.toContain(supportScope(rule));
});

test("a one-turn solution request needs neither a puzzle hint nor overlapping profile facts",async()=>{
  const f=companionFixture();
  try {
    f.seed("want",at(1),cases[0].request,episode);
    const book="the Complete Number Puzzle Solution Book";
    f.seed("book",at(2),"I own "+book+".",{kind:"assertion",subject:"Alex",predicate:"owns",object:book,scope:"user:alex"});
    const read=(q:string)=>f.recall(q,at(6),owner);
    expect((await read("Which number puzzle solution book do I own?")).context).toContain(book);
    for(const task of ["I'm stuck on a number puzzle. ",puzzle])
      for(const ask of ["Can you explain the answer?","Could you give me the full solution with an explanation?",
          "Would you show me the complete answer with the reasoning this time?","Let me try it myself."]) {
        const packet=await read(task+ask);
        expect(packet.companion?.response.preference,ask).toBeUndefined();
        expect(packet.memories,ask).toEqual([]);
        expect(packet.agent_context,ask).not.toContain(book);
      }
    for (const ask of ["Can you help?", "Can you help me?", "Could you help me?", "Will you help me?"]) {
      const packet=await read(puzzle+ask);
      expect(packet.companion?.response.preference?.style,ask).toBe("hint");
      expect(packet.memories).toEqual([]);
      expect(packet.retrieval.semantic_status).toBe("not_requested");
      expect(packet.agent_context).not.toContain(book);
    }
    expect((await read("Can you help me?")).companion?.response.preference).toBeUndefined();
    expect((await read("Which number puzzle solution book do I own?")).context).toContain(book);
  } finally {f.store.close()}
});

test("a broad explanation preference cannot bypass the learner or a current wording request",()=>{
  const plain=parseSupport(cases[1].broad,"wren")!;
  const brief=parseSupport("When you explain things, keep your answers brief.","wren")!;
  for(const q of ["Explain how a telescope works to my cousin.","Please explain how a telescope works to Yuna.",
      "How does a microscope work to magnify an image for my sister?"])
    for(const rule of [plain,brief]) expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  for(const q of [mechanism+" Use technical terminology and include the formula.",
      "Use technical terms and include equations. "+mechanism,mechanism.slice(0,-1)+" in specialist language?"]) {
    expect(supportMatch(plain,q,responseTurn(q),[],"wren"),q).toBe(0);
    expect(supportMatch(brief,q,responseTurn(q),[],"wren"),q).toBeGreaterThan(0);
  }
});
