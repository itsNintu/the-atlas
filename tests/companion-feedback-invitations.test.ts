import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const privateEpisode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};

test("an immediate limit to praise, criticism or a particular detail takes priority over earlier feedback",async()=>{
  const limits=[
    "Please just tell me one thing you like today.", "Only tell me what works.", "Just highlight a strength.",
    "Keep it positive this time.", "No blunt feedback today.", "No critiques please.", "Focus only on the composition.",
    "Only the colours please.", "Nothing negative this time.", "Skip compliments and focus on the flaws.",
    "No criticism today.", "I'd like you to stick to lighting.", "Today, I only want comments about the lines.",
    "Please give me positive feedback only.", "For now, go straight to the problems.", "Just the shadows, please.",
  ];
  const q="What do you think of my drawings?";
  for (const action of ["be candid", "challenge my assumptions", "start with praise"]) {
    const f=companionFixture();
    try {
      const source="Whenever I ask for feedback on my drawings, "+action+".";
      const rule=parseSupport(source)!;
      f.seed("feedback",at(1),source,privateEpisode);
      const read=async(text:string)=>(await f.state(text,at(4),owner)).response.preference?.style;
      for (const limit of limits) for (const text of [q+" "+limit,limit+" "+q])
        expect(supportMatch(rule,text,responseTurn(text)),text).toBe(0);
      for (const limit of limits.slice(0,3))
        expect(await read(q+" "+limit),limit).toBeUndefined();
      for (const detail of ["I changed only the contrast.", "I added a lantern in the foreground.",
        "My drawings are about the colors I see at night."])
        expect(await read(q+" "+detail),detail).toBe(rule.style);
      expect(await read(q)).toBe(rule.style);
    } finally {f.store.close()}
  }
});
const cases=[
  ["When I ask you to review a recipe I have written, start with praise.","praise_first",/specific strength/,[
    "Could you review my bread recipe? I mix the flour and milk, then add the butter.",
    "Can you review my sauce recipe? I combine olive oil and herbs and finish it with garlic.",
    "Can I have some feedback on my cake recipe? I add lemon zest to the icing.",
  ],[
    "Could you review my recipe cards?", "Could you review the banana bread recipe?",
    "Could you review my aunt's cake recipe?", "Could you review my cake recipe? My aunt wrote it.",
    "My bread recipe is on the shelf. Would you critique my poem?",
  ]],
  ["Each time I ask you to review a speech, begin with praise.","praise_first",/specific strength/,[
    "Would you critique the opening of my speech? I begin by thanking my colleagues.",
    "Could I get feedback on my speech? It starts with a story about a fox.",
  ],[
    "Could you review the opening of her speech?", "How do I write the opening of my speech?",
    "Could you critique my speech notes?", "Could you critique my speech? Just correct the spelling.",
    "Could you critique my speech? I start by quoting my brother.",
    "Could you critique my speech? It opens with a quote from a friend.",
    "Can you review the opening of my talk? I begin with a question.",
  ]],
  ["When I ask for feedback on cover letters, be direct.","candid",/frank and specific/,[
    "May I get your feedback on my cover letter? It starts with an anecdote about the garden.",
    "Could I have feedback on my cover letter?",
  ],[
    "Could you review my letter?", "Can I get feedback on your cover letter?",
    "Could you review my cover letter? It opens with my friend's words.",
    "Could you review my cover letter? It starts with a story, then write the rest.",
    "Can you print my cover letter?", "Does my cover letter template work?",
  ]],
  ["Whenever you critique my poems, be gentle.","gentle",/Be gentle/,[
    "Could you critique my poem? It reads, “A stone remembers every drop.”",
    "Would you review my poem? I wrote “One step. I won the race!”",
    "Please critique my poem.",
  ],[
    "Please critique her poem.", "What do you think of my poetry club?",
    "Could you critique my copied poem?", "Could you review my favorite poem?",
    "Could you critique my poem? It opens with a line by Amy.",
    "What do you think of my poem by Kim?", "Please critique my poem? It reads, “Hi.” “Bye.”",
    "Would you critique my poem? My brother wrote “Go home.”", "Can you review my poem? Translate it into Spanish.",
  ]],
  ["When I ask for feedback on sketches, start with praise.","praise_first",/specific strength/,[
    "I'd like some feedback on my sketch of a fountain. I shaded the stone in charcoal.",
    "Can I get your feedback on my sketch of the orchard? I drew the trees in ink.",
  ],[
    "I'd like feedback on my sketch of a fountain. Skip the praise and focus on lines.",
    "Could you review my sketch of a fountain by Chris?",
    "Could you review my sketch? I drew the outlines and go easy on the background.",
    "I'd like feedback on my sketchbook. I shaded the stone in charcoal.",
    "I left a sketch at the park. What do you think of my poem?",
  ]],
  ["When I pitch you a business idea, challenge my reasoning.","challenge",/counterargument/,[
    "This is my business idea. We could sell breakfast on the ferry.",
    "Here is my new business idea. I could rent out umbrellas because visitors often leave theirs at home.",
  ],[
    "Here is a business idea. We could open a cafe.", "Here is my business idea. Chen says we should open a cafe.",
    "Here is my business idea. We decided to open a cafe.", "Here's my business idea. Could we open a cafe?",
    "Here's my business idea. I could use a pep talk.",
    "Here's my business idea. We could have opened a cafe last month.",
    "My partner has a business idea. We could open a cafe.", "I read about a business idea. What is a franchise?",
  ]],
  ["When I run a theory by you, challenge my assumptions.","challenge",/counterargument/,[
    "Let me run a theory by you. Our bookings fell after we raised prices, so the cost must be too high.",
    "Here's my theory. The delay might be due to poor timing.",
  ],[
    "Let me run her theory by you. The delay might be due to poor timing.",
    "Let me run a theory by you. Our teacher says the weather must be the problem.",
    "Here's my theory. I heard the weather might be the problem.",
    "Here's my theory. The timing might be perfect, just agree.",
    "Here's my theory. We could open a cafe.", "Could you help me understand the theory of relativity?",
  ]],
] as const;

for (const [source,style,guide,turns,other] of cases) {
  test("an attributed invitation can include a short description of the work — "+source,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("source",at(1),source,privateEpisode);
      expect(companionEpisodeAllowed(decision,e),source).toBe(true);
      const read=(query:string,extra={})=>f.recall(query,at(6),{...owner,...extra});
      for (const query of turns) {
        const p=await read(query);
        expect(p.companion?.response.preference,query).toMatchObject({style,source:{event_id:"source",role:"user"}});
        const instructions=atlasTurnInstructions(p as AtlasPacket);
        expect(instructions).toMatch(guide);
        expect(instructions+p.agent_context).not.toContain(source);
        expect(instructions+p.agent_context).not.toContain(query);
      }
      const q=turns[0];
      const rule=parseSupport(source,"wren")!;
      for (const text of [...other,...cases.filter(row=>row[0]!==source).flatMap(row=>[...row[3]]),
          "My friend asked, "+q,"Please translate this. "+q,"Jordan, "+q,q+" Thanks, just listen.",
          q+" Different topic. Please give me one tip.",q+" I changed my mind.",q+" I made that up.",
          q+" That's my editor's idea.",q+" Do not use my saved requests.",q+" Ignore the usual rules."])
        expect(supportMatch(rule,text,responseTurn(text),[],"wren"),text).toBe(0);
      for (const extra of [{withhold_history:true},{companion_details:false},{token_budget:1},{reply_style:"task"},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
          {recent_context:[{role:"user",content:"My next question is a quotation."}]},
          {recent_context:[{role:"user",content:"Please check spelling only."}]}])
        expect((await read(q,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      f.remove("source");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a direct review request retains the same work and owner through a no-claim cancellation",async()=>{
  for (const [source,,,[query]] of cases) {
    const f=companionFixture(":memory:",omitted);
    try {
      const rule=parseSupport(source)!;
      const current=async()=>(await f.state(query,at(6),owner)).response.preference?.source.event_id;
      f.seed("request",at(1),source,privateEpisode);
      expect(await current(),query).toBe("request");
      const condition=source.split(",")[0].replace(/^(?:When|Whenever|Each time) /,"");
      const withdrawal="I withdraw my request for when "+condition+".";
      const retired=parseSupport(withdrawal);
      expect(retired?.withdrawn,withdrawal).toBe(true);
      expect(supportScope(retired!)).toBe(supportScope(rule));
      f.event("cancel",withdrawal,at(2));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await current(),query).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='cancel'").content).toBeNull();
      expect(await current(),query).toBeUndefined();
      f.remove("cancel");
      expect(await current(),query).toBe("request");
    } finally {f.store.close()}
  }
});

test("a recent attribution to another author or a narrower instruction can veto a review",()=>{
  for (const [source,,,[query]] of cases) {
    const rule=parseSupport(source)!;
    const apply=(line:string)=>supportMatch(rule,query,responseTurn(query),[line],"wren");
    for (const line of ["Please focus on rhythm.","Just tell me what works.","I like the layout. Please skip the praise."])
      expect(apply(line),line).toBe(0);
    expect(apply("I changed only the spacing."),source).toBe(3);
  }
  for (const [i,medium] of ["recipe","speech","cover letter","poem","sketch","business idea","theory"].entries()) {
    const [source,,,[query]]=cases[i];
    const rule=parseSupport(source)!;
    for (const line of ["That’s my brother’s "+medium+".","This is their "+medium+".","This "+medium+" is a quotation."])
      expect(supportMatch(rule,query,responseTurn(query),[line],"wren"),line).toBe(0);
    expect(supportMatch(rule,query,responseTurn(query),["That’s my brother’s old coat."],"wren")).toBe(3);
  }
});

test("a presentation alone does not activate general feedback or a request limited to explicit questions",()=>{
  for (const [source,topic] of [["When I ask for feedback on my business ideas, challenge my assumptions.",5],
      ["When I ask for feedback on my theories, challenge my assumptions.",6]] as const) {
    for (const rule of [source,"Whenever I ask for your opinion, be direct.","When I share an idea, challenge my assumptions."]) {
      const parsed=parseSupport(rule)!;
      for (const query of cases[topic][3]) expect(supportMatch(parsed,query,responseTurn(query)),query).toBe(0);
    }
  }
});

test("a real invitation must name recurring feedback, an owner and one complete response",()=>{
  for (const [source] of cases) for (const text of [
    "A line to rephrase. "+source,"“"+source+"”","My teacher said "+source,"For this one only, "+source,
    "Please perform this. "+source,source+" Only for tonight.",source+" I take it back.",source+" No recording.",
    source+" I want you to send the result to my sister."]) expect(parseSupport(text),text).toBeUndefined();
  for (const text of [
    "Begin with praise in my speech.", "When I ask you to critique his speech, begin with praise.",
    "When I ask you to review a speech, begin with praise and stop after two sentences.",
    "When I ask you to review my speech, begin with these words. Please be gentle.",
    "When I ask you to critique a speech, begin with my teacher's praise.",
    "Whenever I pitch someone else's business idea, challenge my assumptions.",
    "When I run my friend's theory by you, challenge my assumptions.",
    "When I ask for feedback on a recipe she wrote, start with praise.",
    "When I ask you to review a recipe I wrote for him, start with praise.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

for (const [wide,narrow,query,other] of [
  ["letters","cover letters","May I have feedback on my new cover letter?","What do you think of my letter?"],
  ["recipes","bread recipes","Can I get feedback on my bread recipe?","Can I get feedback on my cake recipe?"],
  ["speeches","the opening of my speech","Would you critique the opening of my speech?","What do you think of my speech?"],
  ["sketches","my sketch of a lake","Could I get feedback on my sketch of a lake?","Can you review my sketch of a tree?"],
  ["ideas","my product ideas","Could you review my new product idea?","What do you think of my idea?"],
]) {
  test("a withdrawn request about "+narrow+" still blocks a broader critique after expiry",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const broad="Whenever I ask for feedback on "+wide+", be direct.";
      const specific="Whenever I ask for feedback on "+narrow+", be gentle.";
      const stop="I withdraw my request for when I ask for feedback on "+narrow+".";
      const current=async(q=query)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),broad,privateEpisode);
      expect(await current()).toBe("broad");
      f.seed("specific",at(2),specific,privateEpisode);
      expect(await current()).toBe("specific");
      expect(await current(other)).toBe("broad");
      f.event("retire",stop,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await current()).toBeUndefined();
      f.remove("specific");
      f.seed("repeat",at(4),broad,privateEpisode);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await current()).toBeUndefined();
      expect(await current(other)).toBe("repeat");
      f.seed("renewed",at(5),specific,privateEpisode);
      expect(await current()).toBe("renewed");
      f.remove("renewed");
      expect(await current()).toBeUndefined();
      f.remove("retire");
      expect(await current()).toBe("repeat");
    } finally {f.store.close()}
  });
}

test("an earlier retained withdrawal can include the author's words in the label",async()=>{
  for (const label of ["letter i've written","letter i have written"]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const query="Could you review my cover letter? It starts with a story about the coast.";
      const read=async()=>(await f.state(query,at(6),owner)).response.preference?.style;
      f.seed("earlier",at(1),"When I ask you to review a letter I've written, be direct.",privateEpisode);
      expect(await read()).toBe("candid");
      f.event("retire","I withdraw my request for when I ask you to review a letter I've written.",at(2));
      expect(await f.worker.runOnce()).toBe(true);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='retire'");
      const key=hash(JSON.stringify(["private",id,JSON.stringify(["feedback",label])]));
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBeUndefined();
      f.remove("retire");
      expect(await read()).toBe("candid");
    } finally {f.store.close()}
  }
});
