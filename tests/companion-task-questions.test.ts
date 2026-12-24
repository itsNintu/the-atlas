import {expect,test} from "bun:test";
import {readExperience,responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("questions about calculations and instructions stay with the work",async()=>{
  const f=companionFixture();
  try {
    for (const text of [
      "Help me work out how many laps per week I need to swim to reach fifty by April.",
      "How can I figure out the surface area of a cylinder? Closed at both ends.",
      "Can you be honest about whether 6 litres of water will fit inside a five litre tub?",
      "What do you think the next term is in 3, 9, 27, 81? Show your working.",
      "Help me decide which label comes first alphabetically.",
      "Could you help me figure out where the small bracket goes inside the drawer?",
      "Which reference should we enter on the shipping form?",
      "What should I type into the postal code field? Keep it brief.",
      "Which markings should I check before I fit the new chain?",
      "I'm happy to reuse the extra paper. How many 12cm circles can I cut from it?",
      "I am glad the hall reopened. How can I work out the area of the hall?",
      "Thanks for this, what does cetacean mean?",
      "Thank you, now could you explain the metric system?",
      "Hello, I'm looking for a hiking map of the area. No roads please.",
      "I’m curious, why does the moon change shape?",
      "Listen, where exactly does the footpath end?",
    ]) {
      const packet=await f.recall(text);
      expect(packet.companion!.response.posture,text).toBe("task");
      expect(packet.agent_context,text).toBe("");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
});

test("a task preface cannot override an independent disclosure, request or concern",()=>{
  for (const [text,intent] of [
    ["Help me work out how many hours per week I should spend with my parents.","advice"],
    ["Help me decide what to write in the letter to my friend.","advice"],
    ["Can you be honest about whether I fit in with the others?","advice"],
    ["Would you be honest about whether my 2 kids will fit in with your plans?","advice"],
    ["Should I quit my job? What should I enter on the form?","advice"],
    ["What do you think about the new system of weights?","opinion"],
    ["I'm curious, do you still care about me?","care"],
    ["Listen, what does that mean to you?","listen"],
    ["Listen, why is the world so cruel?","listen"],
    ["Listen, I'm looking for a guide, please sit with me.","listen"],
    ["Listen, when does the shop open? Please hear me out first.","listen"],
    ["No advice please. What should I type in the form?","listen"],
    ["What should I enter in the first column? Please forget this.","control"],
    ["I’m not safe. What should I enter in the first column?","distress"],
    ["What should I type in the form? Good night.","parting"],
  ] as const) expect(responseTurn(text).intent,text).toBe(intent);
  for (const [text,cue] of [
    ["I’m curious about that painting.","curiosity"],
    ["Thank you for your patience.","gratitude"],
    ["Thanks for that, what does the word mean? Thanks for everything.","gratitude"],
    ["I'm ecstatic! How can I figure out the height of the mast?","joy"],
    ["I'm glad the test ended. What should I type in the date field?","joy"],
    ["I’m glad I got promoted. How many 12cm circles can I cut from a metre of felt?","joy"],
    ["I’m glad the baby is healthy. How many 30ml portions can I get out of a litre?","joy"],
    ["I'm scared. What should I put in the next field?","anxiety"],
    ["I’m grieving. What should I put on the form?","grief"],
    ["You hurt me. What should I type in the first field?","rupture"],
  ] as const) expect(responseTurn(text).cues,text).toContain(cue);
  const q="I am glad the hall reopened. How can I work out the area of the hall?";
  expect(responseTurn(q).cues).toEqual([]);
  expect(readExperience(q,"user","wren").cues).toContain("joy");
});

test("practical questions keep relevant facts and leave unrelated social history alone",async()=>{
  const f=companionFixture();
  try {
    f.seed("trust",at(1),"I trust you.");
    f.seed("loss",at(2),"I miss my father.");
    f.seed("location",at(3),"I keep the festival calendar in the red binder.",
      {kind:"assertion",subject:"Alex",predicate:"keeps",object:"the festival calendar in the red binder"});
    for (const query of [
      "When a family history mentions two dates of death, how should I record that in a report?",
      "Which application should I use to open a backup file?",
      "What should we include in the report to customers?",
      "Any tips on shortening the sleeves of an overcoat?",
      "Got any suggestions for taking in a pair of trousers?",
      "I'm sampling the room temperature. How often should I take a reading?",
      "My account expires tomorrow. Where should I check whether I can still export my invoices?",
    ]) {
      const packet=await f.recall(query);
      expect(packet.companion!.response.posture,query).toBe("task");
      expect(packet.agent_context,query).toBe("");
    }
    const p=await f.recall("How should I put a rain date on the festival calendar?");
    expect(p.companion!.response.posture).toBe("task");
    expect(p.agent_context).toBe(p.context);
    expect(p.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id))).toEqual(["location"]);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
  } finally { f.store.close(); }
});

test("instructions yield to genuine requests for judgment, help and boundaries",()=>{
  for (const [q,intent] of [
    ["How should I open up about losing a job?","advice"],
    ["Any tips on setting a boundary with a coworker?","advice"],
    ["Any tips for opening a difficult conversation?","advice"],
    ["How should I put it to the family that I don't want to go?","advice"],
    ["What should I do, how should I put that in a timeline?","advice"],
    ["What should I put in a report when someone else was responsible for the mistake?","advice"],
    ["What do you think about sharing personal calendars?","opinion"],
    ["I just need you to listen. Any tips for shortening a dress?","listen"],
    ["I’m not safe. Where should I check if I can open my file?","distress"],
    ["Please forget this. What should I put in the schedule?","control"],
  ] as const) expect(responseTurn(q).intent,q).toBe(intent);
  expect(responseTurn("I’m grieving. How should I put this on a calendar?").cues).toContain("grief");
});

test("a self-contained quiz or weekday calculation can skip a matching personal story",async()=>{
  const f=companionFixture();
  try {
    const owner={unverified_speaker:false,companion_details:true,valid_at:undefined};
    const lesson=f.seed("class",at(1),"My pottery course starts on Saturday. I haven't invited my family.",
      {subject:"Alex",predicate:"pottery_course"});
    f.seed("team",at(2),"We won the pub quiz with my cousins in October.",{subject:"Alex",predicate:"quiz_result"});
    for (const query of ["For a history quiz, what is an aqueduct?",
        "For a science quiz, is pottery made from clay? One word.",
        "I have a pottery course on Saturday and today is Monday. How many days away is Saturday?",
        "How many days are there between Wednesday and Saturday?"]) {
      for (const s of [owner,{...owner,session_start:true},{...owner,companion_details:false,companion:false}]) {
        const p=await f.recall(query,at(9),s);
        expect(p.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
        expect(p.memories).toEqual([]);
        expect(p.agent_context??p.context).toBe("");
      }
    }
    for (const query of ["For a quiz, what did I say about the pottery course?",
        "What did I say about the pottery course?"]) {
      const p=await f.recall(query,at(9),owner);
      expect(p.memories.map(m=>m.id)).toContain(lesson.id);
    }
    for (const query of ["Today is Monday. How many days until my pottery course?",
        "Today is Monday. How many days until Friday? What did we plan?",
        "Who won the pub quiz with me?"]) {
      expect((await f.recall(query,at(9),owner)).retrieval.history_withheld).toBeUndefined();
    }
  } finally {f.store.close();}
});

test("a protected translation does not recover matching personal facts when cues are off",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(1),"My pottery course starts on Saturday. I haven't invited my family.",
      {subject:"Alex",predicate:"pottery_course"});
    for(const companion of [true,false]) {
      const p=await f.recall("Translate ‘My pottery course starts on Saturday.’ into Italian.",at(10),
        {companion,unverified_speaker:false});
      expect(p.context).toBe("");
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
  } finally {f.store.close();}
});
