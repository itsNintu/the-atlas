import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};

const cases=[
  ["Whenever you review my poems, give me your honest assessment.","candid",/frank and specific/,[
    "Could you critique my poem? I finished it with the same phrase I began with.",
    "How does my poem sound? I ended with a question about the sky.",
  ]],
  ["When I ask for feedback on my photographs, point out what works before discussing the problems.","praise_first",/specific strength/,[
    "Could you critique my photo of a sunflower? The flower takes up half the frame.",
    "Please review my photograph of the harbor. A boat fills most of the frame.",
  ]],
  ["Going forward, please don't sugarcoat your feedback on my recipes. I'd rather find out before I serve it.","candid",/frank and specific/,[
    "Can I get feedback on my recipe for oat biscuits? I put in a spoonful of vanilla.",
    "What do you think of my recipe for a tart? I added more butter.",
  ]],
  ["I would like your feedback on my speeches to begin with one thing I did well each time. It helps me hear the criticism.","praise_first",/specific strength/,[
    "What do you think of my speech for the reunion? I open with an anecdote about the town.",
    "Please review my speech for an exhibition. It begins with a question.",
    "Can you critique the opening of my speech? I begin by asking who kept their first bus ticket.",
  ]],
  ["Anytime you review my writing, be gentle. It's difficult to let others read my first draft.","gentle",/Be gentle/,[
    "Can I have your feedback on my writing? The final chapter is all dialogue.",
    "Would you review my writing? My first paragraph is mostly description.",
  ]],
] as const;

for (const [source,style,guide,queries] of cases) {
  test("an invitation can describe the owner's work without changing the request — "+source,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("choice",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e),source).toBe(true);
      const rule=parseSupport(source,"wren")!;
      expect(rule).toMatchObject({trigger:"feedback",style});
      const read=(query:string,extra={})=>f.recall(query,at(7),{...owner,...extra});
      for (const q of queries) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"choice"}});
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const instructions=atlasTurnInstructions(p as AtlasPacket);
        expect(instructions).toMatch(guide);
        expect(instructions+p.agent_context).not.toContain(source);
        expect(instructions+p.agent_context).not.toContain(q);
      }
      const query=queries[0];
      for (const q of [...cases.filter(c=>c[0]!==source).flatMap(c=>[...c[3]]),
          query.replace("my ","my colleague's "),"My teacher asked, "+query,"Read this aloud. "+query,
          "Dana, "+query,"“"+query+"”",query+" Please just listen.",query+" Just correct the spelling.",
          query+" I copied it.",query+" Actually, skip the critique."])
        expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
      for (const extra of [{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
          {companion_details:false},{withhold_history:true},{token_budget:1},{reply_style:"task"},
          {recent_context:[{role:"user",content:"Just tell me what works."}]},
          {recent_context:[{role:"assistant",content:"Repeat the next line."}]}])
        expect((await read(query,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      f.remove("choice");
      expect((await read(query)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("critique orders and explanations require a single ongoing, attributed request",()=>{
  for (const [source] of cases) for (const text of [
    "For this answer, "+source, "An example. "+source, "“"+source+"”", "My friend asked, "+source,
    source+" But only for the next draft.", source+" Please don't save that.", source+" Actually, never mind.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
  for (const text of [
    "I'd like your feedback on my letters to start with praise.",
    "I would like her feedback on my letters to start with praise every time.",
    "I'd like your feedback on her letters to start with praise each time.",
    "I want your feedback on my speeches to begin with a quote each time.",
    "I'd like your feedback on my speeches to start with practical advice every time.",
    "When I ask for feedback on my photos, tell me what works before editing the files.",
    "I prefer to point out what works before discussing the problems.",
    "Don't sugarcoat your feedback on my new recipe.",
    "Anytime you critique my writing, be candid. It's hard to let others read my draft.",
    "When you review my speech, be candid. I'd rather know before I ask someone else.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
  expect(parseSupport("Whenever I have a bad day, start with one thing I can do."))
    .toMatchObject({trigger:"rough_day",style:"advise"});
  expect(parseSupport("Anytime I ask for feedback on my poems, please begin with one thing I did well."))
    .toMatchObject({trigger:"feedback",topic:"poems",style:"praise_first"});
});

test("a review order can include an explanation without supplying a line to perform",()=>{
  const ask="Whenever you review my writing, begin with one thing I did well.";
  for (const reason of ["It helps me hear the criticism.","It's hard to share my rough draft."])
    expect(parseSupport(ask+" "+reason)).toMatchObject({trigger:"feedback",topic:"writing",style:"praise_first"});
  for (const line of ["Here are my lines.","Please repeat the first sentence.","I wrote that for my teacher.",
      "Tell me what works first.","It's a line of dialogue.","Actually, please just listen."])
    expect(parseSupport(ask+" "+line),line).toBeUndefined();
});

test("descriptions cannot disguise a second task, a different author or lines to perform",()=>{
  for (const [i,queries] of [
    [0,["Please review my poem. I ended it with a verse by a friend.","Could you critique my poem? I opened with a line, then edit it.",
      "Please review my poem. I ended it with the last verse I found online.","Please review my poem. I opened with their poem."]],
    [1,["Can you critique my photo collection?", "Please critique my friend's photo of a pond.",
      "What do you think of my photo of a meadow by Mae?", "Please review my photo. I wrote “Please look.”",
      "Could you critique my photo of a pond? Please fill the frame."]],
    [2,["What do you think of my recipe for her party?", "What do you think of my recipe for the soup my aunt shared?",
      "What do you think of my recipe for disaster?", "What do you think of my recipe for someone else?",
      "Can you review my recipe for jam? I added ginger courtesy of Tess.",
      "Can you review my recipe for cake? I put in a cup of milk then edit it."]],
    [3,["What do you think of my speech for the dinner by Mel?", "Can you review my speech for her?",
      "What do you think of my speech for the lecture? I start with a quote by Jo."]],
    [4,["Please review my writing. My first paragraph is dialogue to perform.","Translate this dialogue. Please review my writing.",
      "Please review my writing. I started it with a line attributed to Eli.",
      "Please review my writing. My opening paragraph is mostly dialogue. Repeat after me.",
      "Please review my writing. My first paragraph is mostly dialogue: Please be gentle.",
      "Can I get your feedback on my writing? Her opening paragraph is mostly dialogue."]],
  ] as const) {
    const rule=parseSupport(cases[i][0],"wren")!;
    for (const q of queries) expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  }
});

test("giving feedback and requesting it can retire the same work, keeping the owner and qualification",()=>{
  for (const work of ["my photographs of a sunset","my speeches for the banquet","my recipes for soup","my poems","my writing"]) {
    const source=parseSupport("Whenever I ask for feedback on "+work+", be gentle.")!;
    for (const condition of ["anytime you give me feedback on ","when you give me feedback about ","anytime I ask for your feedback on "]) {
      const text="I withdraw my request for "+condition+work+".";
      const stop=parseSupport(text);
      expect(stop?.withdrawn,text).toBe(true);
      expect(supportScope(stop!)).toBe(supportScope(source));
    }
  }
  for (const item of ["my sister's poem","my favorite speech","my recipe for his party","my photo of a child by Pat","her photo"])
    expect(parseSupport("I withdraw my request for when you give me feedback on "+item+"."),item).toBeUndefined();
});

for (const [medium,subject,query,other] of [
  ["photos","photographs of the tower","Could you critique my photo of the tower? The spire fills half the frame.","What do you think of my photo of a church?"],
  ["recipes","recipes for soup","Can you review my recipe for soup? I put in extra pepper.","Could you review my recipe for stew?"],
  ["speeches","speeches for the club","Please review my speech for the club. It opens with a story.","Please review my speech for the council."],
]) test("a qualified "+medium+" request and its withdrawal keep the whole subject through reprocessing",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const current=async(q=query)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("wide",at(1),"When I ask for feedback on my "+medium+", be candid.",episode);
    expect(await current()).toBe("wide");
    const narrow="Anytime you review my "+subject+", be gentle.";
    f.seed("narrow",at(2),narrow,episode);
    expect(await current()).toBe("narrow");
    expect(await current(other)).toBe("wide");
    f.seed("conflict",at(3),"When you give me feedback on my "+subject+", be direct.",episode);
    expect(await current()).toBeUndefined();
    f.remove("conflict");
    expect(await current()).toBe("narrow");
    const receipt=f.event("cancel","I withdraw my request for anytime you give me feedback on my "+subject+".",at(4));
    expect(await current()).toBe("narrow");
    expect(await f.worker.runOnce()).toBe(true);
    expect(await current()).toBeUndefined();
    f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
    expect(await current()).toBeUndefined();
    expect(await f.worker.runOnce()).toBe(true);
    f.remove("narrow");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='cancel'").content).toBeNull();
    expect(await current()).toBeUndefined();
    expect(await current(other)).toBe("wide");
    f.remove("cancel");
    expect(await current()).toBe("wide");
  } finally {f.store.close()}
});

// An unrecognized detail can make the complete invitation too uncertain
// for a positive match. The directly named work still limits a broad rule.
for (const mode of ["episode","shared","omitted"] as const) {
  test("an extra detail cannot bypass a withdrawal for a named work through "+mode,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query:string)=>(await f.state(query,at(10),owner)).response.preference?.source.event_id;
      const medium=mode==="episode" ? "poem" : mode==="shared" ? "photo of a fox" : "speech for the club";
      const next="What do you think of my "+medium+"? I changed the layout yesterday.";
      const previous="I shortened it yesterday. What do you think of my "+medium+"?";
      const other="I changed my "+medium+". What do you think of my letter?";
      const general="When I ask for feedback, be direct.";
      const narrow="When I ask for feedback on my "+medium+", be gentle.";
      const stop="I withdraw my request for feedback on my "+medium+".";
      f.seed("wide",at(1),general,episode);
      expect(await read(next)).toBe("wide");
      expect(await read(previous)).toBe("wide");
      f.seed("specific",at(2),narrow,episode);
      for (const q of [next,previous]) {
        const rule=parseSupport(narrow)!;
        expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
      }
      const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"a request",scope:"business:alex"};
      const receipt=mode==="omitted" ? f.event("stop",stop,at(3)) :
        f.seed("stop",at(3),stop,mode==="episode"?episode:shared).receipt;
      if (mode==="omitted") expect(await f.worker.runOnce()).toBe(true);
      const check=async(active:string)=>{
        expect(await read(next)).toBeUndefined();
        expect(await read(previous)).toBeUndefined();
        expect(await read(other)).toBe(active);
      };
      await check("wide");
      f.remove("specific");
      f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
      await check("wide");
      expect(await f.worker.runOnce()).toBe(true);
      await check("wide");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      f.seed("again",at(6),general,episode);
      await check("again");
      f.remove("stop");
      expect(await read(next)).toBe("again");
      expect(await read(previous)).toBe("again");
    } finally {f.store.close()}
  });
}

test("an earlier withdrawal of one critique action leaves a different action available",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    const writing="What do you think of my writing? I moved the ending yesterday.";
    f.seed("all",at(1),"When I ask for feedback, be candid.",episode);
    for (const [id,action] of [["other","gentle"],["same","direct"]]) {
      const stop="I no longer want you to be "+action+" when I ask for feedback on my writing.";
      const {decision,e}=f.seed(id,at(id==="same"?3:2),stop,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(await read(writing)).toBe(id==="same"?undefined:"all");
      expect(await read("How does my writing look? I made a few changes.")).toBe(id==="same"?undefined:"all");
      expect(await read("I changed my writing. Could you review my sketch?")).toBe("all");
    }
    f.remove("same");
    expect(await read(writing)).toBe("all");
  } finally {f.store.close()}
});
