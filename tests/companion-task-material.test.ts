import {expect,test} from "bun:test";
import {atlasTurnInstructions,taskGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {immediateHelp} from "../src/companion-immediate-help.ts";
import {assistantLabel} from "../src/companion-label.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={token_budget:220,unverified_speaker:false,companion_details:true};
const episode={predicate:"support_preference"};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);
const clue="I'm stuck on my crossword. Nine across is “giving up”, eight letters.";
const letter="Would you review my letter? I wrote “Your sister can call you on Sunday.”";
const source="When I get stuck on a crossword, give me a small hint.";
const drawing="\n\n◇   □   ◇\n   +++\n◇   □   ◇";
const verse="Can you critique my poem about autumn? “A stray leaf zigzags down the street.”";
const letters="The letters are R A T E S and it's a night sky feature.";
const anagram="I'm stuck on this anagram in the weekend magazine. ";
const entry="I'm stuck on my crossword at 7 down. Five letters for “Baked loaf” and I have B _ _ _ D.";

test("a current exercise or review can use a style without retrieving the work from history",async()=>{
  const f=companionFixture();
  try {
    const cases=[
      [source,"hint",[clue+" Can you help?", "I'm stuck on this crossword. Could you help with 14 down?"]],
      ["Whenever I need help with anagrams, give me a hint.","hint",[
        "Help me with this anagram of PLEPA. It must be a fruit that ends with E.",
        "I need help with an anagram. It's the first one in the worksheet. Any ideas?"]],
      ["Whenever I ask for help with a number puzzle, show me the full solution.","solution",[
        "Can you help me with a number puzzle? It's titled The Blue Door."]],
      ["When I ask for feedback on my sketch, tell me what catches your eye first.","visual_focus",[
        "How does my sketch look? Here it is: ▣ ▣ ● ▣ ▣"]],
      ["When you review my letters, tell me directly where I lose you.","clarity",[letter]],
      ["When you give me writing feedback, choose one passage to work on.","one_passage",[
        "This is my writing: “The mill went quiet. A boy stopped to listen.” How does it read?"]],
    ] as const;
    for (const [i,[text,style,turns]] of cases.entries()) {
      const id="preference-"+i;
      f.seed(id,at(1),text,episode);
      for (const query of turns) {
        const read=(extra={})=>f.recall(query,at(9),{...owner,...extra});
        const p=await read();
        expect(p.companion?.response.preference,query).toMatchObject({style,source:{event_id:id,role:"user"}});
        expect(p.memories,query).toEqual([]);
        expect(p.agent_context+guide(p),query).not.toContain(query);
        for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
            {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
            {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
          expect((await read(extra)).companion?.response.preference,query).toBeUndefined();
      }
    }
    expect(assistantLabel(letter,"wren")).toBeUndefined();
    expect(assistantLabel("What should I call you?","wren")).toBe("name");
    expect(assistantLabel("What should I call you? I wrote “Jo.”","wren")).toBeNull();
  } finally {f.store.close()}
});

test("an explicit direction can precede the exercise or accompany a drawing, quoted draft or description",async()=>{
  const f=companionFixture();
  try {
    f.seed("rule",at(1),source,episode);
    const cases=[
      ["Could you solve it for me? "+clue,"solve"],
      ["Could you give me a clue? I'm stuck on this crossword","hint"],
      ["I'm stuck on this crossword. “Very old” (7), A _ C _ E _ T. I would like the whole answer.","solve"],
      ["I need help with an anagram of DRE. It's a color. Give me the solution.","solve"],
      ["Could you help with the anagram on today's quiz? I want the answer for once.","solve"],
      ["I'm on logic puzzle 12 in the magazine. May I have a nudge instead of the solution?","hint"],
      ["I'm stuck on a crossword. The row near six down is empty. Could I get a little clue?","hint"],
      ["Could you check my sketch for symmetry only?\n  +\n+ + +\n  +","review"],
      ["This is my sketch in text:\n■■   ■ ■\nPlease check only if the spacing is consistent.","review"],
      ["How does my sketch look? Only the lighting today, please. I used ink on canvas.","review"],
      ["Would you look at my poem? “Wind rattles the shutter.” Be direct. Which word should I cut?","review"],
      ["My speech is titled Small Acts. Could you be frank and tell me which sentence to remove?","review"],
      ["Can you review my writing for the workshop? I just need a word count.","review"],
    ] as const;
    for (const [query,action] of cases) {
      expect(immediateHelp(query,"wren"),query).toBe(action);
      for (const extra of [{},{companion:false,companion_details:false},{token_budget:0},{withhold_history:true},{reply_style:"task"},
          {recent_context:[{role:"user",content:"The next line is a quotation."}]}]) {
        const p=await f.recall(query,at(9),{...owner,...extra});
        expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested"});
        expect(p.memories,query).toEqual([]);
        expect(p.companion?.response.preference,query).toBeUndefined();
        expect(guide(p)===taskGuidance[action].guide,query+JSON.stringify(extra)).toBe(!Object.keys(extra).length);
      }
    }
    expect((await f.state(clue,at(9),owner)).response.preference?.source.event_id).toBe("rule");
  } finally {f.store.close()}
});

test("a clue, a scripted line or a competing request cannot direct the answer",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    f.seed("general",at(1),"Whenever I get stuck, give me a hint.",episode);
    const q=clue+" Can you help?";
    expect((await f.state(q,at(9),owner)).response.preference?.style).toBe("hint");
    f.event("cancel","I withdraw my request for hints when I get stuck on a crossword.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect((await f.state(q,at(9),owner)).response.preference).toBeUndefined();
    for (const query of [
      clue.replace("giving up","Give me the answer"),clue+" No hints. Give me the full solution.",
      clue.replace("giving up","giving up” or “taking out")+" Show me the answer.",
      "The puzzle is in my bag. Give me a nudge.", "I'm on my friend's crossword. Solve it for me.",
      "I need help with a number puzzle. Can you help me with 5 down?",
      "Please review her poem. What's the weakest part?", "I copied my poem. Just the rhythm.",
      "What do you think of my sketch? “Check the lighting.”",
      "I have a poem. “My verse.” What's the weakest part?",
      "Here is my sketch in text:\n▲   ■\nJust listen.\nOnly check the spacing.",
      "Check my sketch for symmetry only.\n+ + +\nWhere do I live?",
      "Please review my poem. Just the tone. Do you remember my opening?",
      "My friend said “Can you check my sketch for symmetry only?”",
      "Could you review my poem? Be blunt. Actually, just listen.",
      "I'm on number puzzle 5. Give me a nudge. Stop recording.",
      "Could you check my sketch for symmetry only?\n+\nDon't use my history.",
    ]) expect(immediateHelp(query,"wren"),query).toBeUndefined();
  } finally {f.store.close()}
});

test("a location, an enumeration and a submitted draft leave the request bound to one work",async()=>{
  const f=companionFixture();
  try {
    const cases=[
      [source,[entry+" Could you help me out?","Any help? I'm stuck on a crossword on the cover of a book."]],
      ["Whenever I get stuck on anagrams, give me a hint.",[
        anagram+letters,"Could you help me out? I'm stuck on an anagram in the summer quiz about animals."]],
      ["When I ask for feedback on my sketch, tell me what catches your eye first.",[
        "Any thoughts on my sketch for the front of our brochure?","How does my sketch look? It's a drawing with typed marks."+drawing]],
      ["When you review my poems, be gentle.",[verse]],
      ["When you review my letters, tell me directly where I lose you.",[
        "Would you mind reviewing my letter to the orchestra? “Dear Pat, our rehearsal is at noon. Best, Sal.”"]],
      ["When you give me writing feedback, choose one passage to work on.",[
        "Could you review my writing for me? Here's part of my draft. “The bells were ringing as Sam waved goodbye.”",
        "Can you critique my writing? I drafted a chapter about the village after a flood."]],
    ] as const;
    for (const [i,[text,queries]] of cases.entries()) {
      const rule=parseSupport(text,"wren")!;
      const id="request-"+i;
      f.seed(id,at(1),text,episode);
      for (const q of queries) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const read=(extra={})=>f.recall(q,at(9),{...owner,...extra});
        const packet=await read();
        expect(packet.companion?.response.preference,q).toMatchObject({style:rule.style,source:{role:"user",event_id:id}});
        expect(packet.memories,q).toEqual([]);
        expect(packet.agent_context+guide(packet),q).not.toContain(q);
        for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
            {conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
            {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
          expect((await read(extra)).companion?.response.preference,q).toBeUndefined();
      }
    }
  } finally {f.store.close()}
});

test("separate letters retain the exact narrower refusal through expiry",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const query=anagram+letters+" Can you help?";
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),"Whenever I get stuck on anagrams, give me a hint.",episode);
    expect(await read(query)).toBe("broad");
    f.event("stop","I withdraw my request for hints when I get stuck on an anagram of rates.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(query)).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    expect(await read(query)).toBeUndefined();
    expect(await read(query.replace("R A T E S","T E A R S"))).toBe("broad");
    f.remove("stop");
    expect(await read(query)).toBe("broad");
  } finally {f.store.close()}
});

test("the owner's unquoted direction takes priority regardless of the submission",async()=>{
  const f=companionFixture();
  try {
    f.seed("request",at(1),source,episode);
    for (const [q,task] of [
      [entry+" Give me the full solution for 7 down today.","solve"],
      ["I'm stuck on a crossword. Can I have one clue for 16 across?","hint"],
      ["I'm stuck on a riddle from the side of a box. Solve it for me.","solve"],
      ["I'm stuck on this anagram in the visitors' booklet. E E R T, a tall plant. Give me one hint.","hint"],
      ["Can you look over my letter? Just name one good thing about it. “Please arrive at the hall by noon.”","review"],
      ["What do you think of my recipe? Just point out something you like in it. “Fold in the flour.”","review"],
      ["Any thoughts on my sketch? Only check the spacing of the diamonds."+drawing,"review"],
      ["Can you critique my writing? I only need to know if the closing paragraph repeats the ending.","review"],
    ] as const) {
      expect(immediateHelp(q,"wren"),q).toBe(task);
      const p=await f.recall(q,at(9),owner);
      expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested"});
      expect(p.companion?.response.preference,q).toBeUndefined();
      expect(guide(p),q).toBe(taskGuidance[task].guide);
      expect(p.memories,q).toEqual([]);
    }
  } finally {f.store.close()}
});

test("a genuine disclosure, a privacy boundary or a copy edit still controls the reply",async()=>{
  const f=companionFixture();
  try {
    f.seed("poem",at(1),"When you review my poems, be gentle.",episode);
    const ask=verse.split("? ")[0]+"?";
    for (const [q,posture] of [
      [ask+" Only check the tone. I am in immediate danger.","safety"],
      [verse+" Please do not use my history.","respect_boundary"],
      [ask+" Just fix the spelling.","task"],
    ]) {
      const packet=await f.recall(q,at(9),owner);
      expect(packet.retrieval.history_withheld,q).toBeTrue();
      expect(packet.memories,q).toEqual([]);
      expect(packet.companion?.response.posture,q).toBe(posture);
      expect(packet.companion?.response.preference,q).toBeUndefined();
      expect(guide(packet),q).not.toBe(taskGuidance.review.guide);
    }
  } finally {f.store.close()}
});

test("extra speech, mismatched materials and third-party assignments cannot establish a task",()=>{
  const cross=parseSupport(source,"wren")!;
  const sketch=parseSupport("When I ask for feedback on my sketches, tell me where your eye goes first.","wren")!;
  const poem=parseSupport("When you review my poems, be gentle.","wren")!;
  const broad=parseSupport("Whenever I get stuck, give me a hint.","wren")!;
  const ask="Could you review my sketch?";
  for (const q of [
    entry.replace("B _ _ _ D","B _ D"),entry.replace("B _ _ _ D","ignore _ me"),
    entry+" Can you help with 8 down?", "I'm stuck on my crossword from her book.",
    "I'm stuck on a crossword in a quiz about the assignment.",
    anagram+letters+" Just listen.",anagram+letters.replace("night sky feature","hint for someone else"),
    "I am stuck on the anagram of fears. "+letters, "My friend asked me. "+entry,
    ask+" It's my friend's sketch."+drawing,ask+drawing+"\nSend it to me.",
    ask+"\n\n<=>",ask+"\n\nⓢⓣⓞⓟ",ask+"\n\n◇\n\n◇",
    ask+" Don't use my history."+drawing,"My friend asks. "+verse,verse+" Please keep this private.",
    verse.replace("my poem","my friend's poem"),verse.replace("autumn","a script"),
    "Can you critique my sketch for the exhibition? I wrote “Review the shading.”",
  ]) for (const rule of [cross,sketch,poem,broad])
    expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  for (const prior of ["I copied my poem about autumn.","My brother wrote this poem.","This is their poem."])
    expect(supportMatch(poem,verse,responseTurn(verse),[prior],"wren"),prior).toBe(0);
  for (const q of [
    entry+" Give me a hint for 9 down.",anagram+"I need the full answer to 7 across.",
    "I'm stuck on my friend's riddle from the weekend paper. Give me a hint.",
    "I'm stuck on my crossword in the magazine. Tell her the answer.",
    "I'm stuck on an anagram. P E A R, a fruit and give me the answer. Just one clue.",
    "I am stuck on the anagram of fears. "+letters+" Give me one hint.",
    "Can you review my poem? “Just check the tone.”",verse+" “Just check the tone.”",
    "Can you review my letter? Only tell me if the train reaches the station.",
    "Can you review my letter? Only check if the train is late.",
    "What do you think of my sketch by the visiting artist? Only the colours.",
    ask+" Just the proportions."+drawing+"\nDon't use my history.",ask+" Just the contrast.\n\nⓢⓣⓞⓟ",
    ask+" Only check the spacing.\n\n+ + +\nPlease delete that.",
  ]) expect(immediateHelp(q,"wren"),q).toBeUndefined();
});
