import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,type SupportStyle} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const privateOwner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const situations:[string,SupportStyle,string[],string[],RegExp][]=[
  ["Whenever I ask you to help me choose a workshop, ask me what matters most first.","ask_priorities",
    ["Help me choose between two workshops.","Should I take the beginner photography workshop or the advanced one?",
      "Which workshop should I attend? They both start on Monday."],
    ["I chose the photography workshop. Which bus should I take?",
      "My colleague is choosing a workshop. How can I help her?",
      "I'm considering two workshops. Just pick one for me.",
      "I'm deciding between two workshops. Which bus should I take?",
      "I'm deciding between two workshops. I already picked the early one.",
      "Help me choose a workshop. Don't ask me anything.",
      "I have two workshops in mind. Which would you recommend?",
      "I teach a workshop. I'm choosing between two train tickets.",
      "Help me choose a workshop location."],/what matters most/],
  ["When I need help choosing an apartment, please ask about my priorities.","ask_priorities",
    ["I'm torn between two apartments.","Which apartment should I rent? One is near work."],
    ["I signed the lease for my apartment. What should I pack?",
      "I'm torn between two apartment buildings for my brother.",
      "What do you think of my apartment?", "My aunt needs help choosing an apartment."],/what matters most/],
  ["When I ask you to help me decide between two offers, ask me what I care about most.","ask_priorities",
    ["I'm trying to pick between two offers.", "Could you help me decide between two offers?"],
    ["I have two offers. What is an offer letter?", "I turned down both offers. Now I'm deciding between two jobs."],/what matters most/],
  ["When I ask you to help me choose a class, offer one practical step.","advise",
    ["I'm choosing between two classes."],
    ["I teach a class. Should I sell my bike?", "I need help with my class timetable."],/one practical option/],
  ["When you explain tides to me, please use everyday words.","plain",
    ["Can you explain how tides change during a storm?", "What causes the tides?"],
    ["I read a book about tides. What is an earthquake?", "How do I search for a book about tides?",
      "Could you explain tides to my niece?", "I know about tides. Can you explain orbits?"],/plain words/],
  ["Whenever I ask how telescopes work, please use plain language.","plain",
    ["How does a telescope focus light?", "What does a mirror do inside a telescope?"],
    ["How does a compass find north?", "My telescope is new. How do I buy a carrying case?", "What does a telescope salesman do?",
      "The book is about telescopes. What does the title mean?"],/plain words/],
  ["When I ask what inflation means, use simple words.","plain",
    ["What does inflation mean?", "What is inflation?"],
    ["What does inertia mean?", "I read a report on inflation. What does equity mean?"],/plain words/],
  ["Whenever we discuss how engines work, always use simple English.","plain",
    ["Could you explain the role of pistons in an engine?"],
    ["I'm repairing my engine. What is the weather like?", "What are the best engines to buy?"],/plain words/],
  ["With logic puzzles, could you always give me one hint?","hint",
    ["I need some help with a logic puzzle.", "Could you help me with a logic puzzle?"],
    ["I'm writing a logic puzzle. Can you give me an example?", "I need help with a logic puzzle generator.",
      "I finished the logic puzzle. Now I need help with a riddle.",
      "I need help with a logic puzzle. How do I open a bank account?",
      "I need help with a logic puzzle. No hints, please."],/one small hint/],
  ["For equations I bring you, I prefer a hint.","hint",
    ["I am stumped by an equation. How do I solve it?","Please help me solve an equation."],
    ["Please help me draw a diagram.", "I solved my equation. What does this graph show?",
      "I'm stuck on an equation. What are tomorrow's bus times?", "My child is stuck on an equation."],/one small hint/],
  ["When I ask for help with geometry, give me a small hint.","hint",
    ["I'm stuck on a geometry exercise. The hexagon has a side of three. How do I find the hexagon's perimeter?",
      "I need help with a geometry problem."],
    ["I'm stuck on a geometry exercise. What's the time?", "I need help with an essay about geometry.",
      "I need help with geometry. Actually I already solved it.", "My roommate is working on geometry. I need help with history."],/one small hint/],
  ["When I ask for help with a word puzzle, tell me the answer.","solution",
    ["I need help with a word puzzle.","I need help with a word puzzle. The third letter is D."],
    ["I need help with a word puzzle. Actually I finished it.",
      "I need help with a word puzzle. Can we talk about a film instead?",
      "I need help with a word puzzle. I just want a clue for now.",
      "I need help with a word puzzle. Let me try it first.", "I need help with a word puzzle. A hint would do.",
      "I need help with a word puzzle. What time is it? My bus leaves at seven.",
      "I need help with a word puzzle. Is the weather cold? The third letter is D.",
      "I'm stumped by a word puzzle? How do I solve it?",
      "I need help with a word puzzle for my cousin.", "I need help with the word puzzle app."],/Give the solution/],
];

for(const [request,style,positives,foils,instruction] of situations) {
  test("a scoped task request requires the current task for "+request,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("instruction",at(1),request,episode);
      expect(companionEpisodeAllowed(decision,e),request).toBe(true);
      const read=(q:string,options={})=>f.recall(q,at(8),{...privateOwner,...options});
      for(const q of positives) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"instruction",role:"user"}});
        if (style==="ask_priorities") expect(p.companion?.response.posture,q).toBe("ask_first");
        expect(atlasTurnInstructions(p as AtlasPacket),q).toMatch(instruction);
        expect(p.agent_context,q).not.toContain(request);
      }
      for(const q of [...foils,"She asked me to say “"+positives[0]+"”",positives[0]+" Just listen this time."]) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(p.agent_context,q).not.toContain("Standing preference");
      }
      for(const opts of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1}])
        expect((await read(positives[0],opts)).companion?.response.preference).toBeUndefined();
      f.remove("instruction");
      expect((await read(positives[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a one-time exercise or another person's task cannot establish recurring help",()=>{
  for(const text of [
    "For a logic puzzle, give me a hint.", "With this puzzle, could you always give me a hint?",
    "When you explain the weather to a child, use simple words.", "When I ask you to help her choose a class, ask about my priorities.",
    "When I ask you to help me choose a class for him, ask me what matters most.", "When I ask you to help me choose one, ask about my priorities.",
    "When my aunt needs help choosing an apartment, ask me what matters most.", "When you explain a puzzle to my sister, use simple words.",
    "When I ask you for help with a word puzzle, give my neighbor a hint.",
    "When I need help choosing an apartment, can you ask about my priorities just this once?",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

test("a private withdrawal still blocks a broader suggestion for the same choice",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const style=async(q:string)=>(await f.state(q,at(8),privateOwner)).response.preference?.source.event_id;
    const q="I'm deciding between two apartments.";
    f.seed("broad",at(1),"Whenever I'm choosing between options, ask about my priorities.",episode);
    f.seed("specific",at(2),"When I ask for help choosing an apartment, ask me what matters most.",episode);
    expect(await style(q)).toBe("specific");
    f.event("cancel","I withdraw my request for when I ask for help choosing an apartment.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await style(q)).toBeUndefined();
    f.remove("specific");
    expect(await style(q)).toBeUndefined();
    expect(await style("I'm deciding between two workshops.")).toBe("broad");
    f.remove("cancel");
    expect(await style(q)).toBe("broad");
  } finally {f.store.close()}
});

test("a retained request to stop simplifying one subject leaves other explanations alone",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const read=async(q:string)=>(await f.state(q,at(8),privateOwner)).response.preference?.source.event_id;
    const q="How does an engine work?";
    f.seed("original",at(1),"When you explain things, use plain words.",episode);
    f.seed("narrower",at(2),"Whenever I ask how engines work, use simple English.",episode);
    expect(await read(q)).toBe("narrower");
    f.event("cancel","I withdraw my request for when I ask how engines work.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(q)).toBeUndefined();
    f.remove("narrower");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read("Can you explain engines?")).toBeUndefined();
    expect(await read(q)).toBeUndefined();
    expect(await read("How does a solar panel work?")).toBe("original");
    f.remove("cancel");
    expect(await read(q)).toBe("original");
  } finally {f.store.close()}
});
