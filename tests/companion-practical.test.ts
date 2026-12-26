import { expect, test } from "bun:test";
import { personalRestriction, readExperience, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("requests to leave history alone apply before lookup, including on protected turns with cues off",async()=>{
  let calls=0;
  const f=companionFixture(":memory:",{
    async curate(){throw Error("Unexpected curation");},
    async embed(){calls++;throw Error("Unexpected query embedding");},
  });
  try {
    const question="Where do I keep my hiking boots?";
    f.seed("trail",at(1),"I keep my hiking boots on the balcony.",
      {kind:"assertion",subject:"Alex",predicate:"keeps",object:"hiking boots on the balcony"});
    f.seed("bond",at(3),"I trust you.");
    const verified={unverified_speaker:false};
    expect((await f.recall(question,at(5),verified)).context).toContain("balcony");
    for (const action of ["Don’t use", "Please do not draw on", "Could you reply without consulting",
      "Just answer without", "Never access", "I don't want you to look through"]) {
      for (const target of ["my history","prior conversations","our past chats","your memories","my chat history"]) {
        const direction=action+" "+target+".";
        for (const query of [direction+" "+question,question+" "+direction]) {
          expect(personalRestriction(query),query).toBe("boundary");
          for (const companion of [false,true]) {
            const p=await f.recall(query,at(6),{...verified,companion,companion_details:companion,
              session_start:true,embedding_wait_ms:250});
            expect(p.memories,query).toEqual([]);
            expect(p.context).toBe("");
            expect(p.companion?.grounding.sources??[]).toEqual([]);
            if (companion) expect(p.companion?.response.posture).toBe("respect_boundary");
          }
        }
      }
    }
    expect(calls).toBe(0);
    for (const target of ["my history","our past conversations","my memories","my personal details"]) {
      const direction="Please leave "+target+" alone.";
      expect(personalRestriction(direction),direction).toBe("boundary");
      for (const companion of [false,true]) {
        const p=await f.recall(direction+" "+question,at(6),{...verified,companion,embedding_wait_ms:250});
        expect(p.retrieval.history_withheld,direction).toBeTrue();
        expect(p.memories).toEqual([]);
      }
    }
    expect(calls).toBe(0);
    expect(personalRestriction(question,"For my next question, please don't use our history.")).toBe("limited");
    for (const task of ["Don't use my history textbook.","Please don't use the browser history.",
      "Leave my history textbook alone.","She said, “Leave my history alone.”","Leave my boots alone.",
      "Can I answer without my history notes?", "Don't use the history table in the report.",
      "She said, “Don’t use our history.”", "Can you explain how to use my history?"])
      expect(personalRestriction(task),task).toBeUndefined();
  } finally {f.store.close();}
},20_000);

test("omitting feelings allows only an exact location and preserves other restrictions",async()=>{
  const f=companionFixture();
  try {
    const seed=(key:string,subject:string,predicate:string,object:string)=>
      f.seed(key,at(2),subject+" "+predicate+" "+object,{kind:"assertion",subject,predicate,object});
    seed("toy","Tin engine","kept_in","the red trunk");
    seed("old","Tin engine","reminds_of","Grandad at the fair");
    seed("other","Tin engine manual","kept_in","the desk");
    f.seed("story",at(3),"I am sad about the tin engine.");
    for (const companion of [false,true]) {
      const query="Leave emotions out of it. Where is the tin engine?";
      const settings={companion,unverified_speaker:false,companion_details:companion,session_start:true};
      const p=await f.recall(query,at(18),settings);
      expect(p.memories.map(m=>m.object)).toEqual(["the red trunk"]);
      expect(p.agent_context??p.context).not.toMatch(/desk|grandad|simulation|sad/i);
      if (companion) expect(p.companion!.grounding.sources).toEqual([]);
      for (const text of [
        "Leave my past out of this. Where is the tin engine?",
        "Leave emotions out of it. Where is the engine?",
        "Leave emotions out of it. Where is it?",
        "Leave emotions out of it. Where is the tin engine? I'm sharing my screen.",
        "Keep this private. Leave emotions out of it. Where is the tin engine?",
      ]) expect((await f.recall(text,at(18),settings)).memories,text).toEqual([]);
      const recent_context=[{role:"user",content:"I'm sharing my screen for now."}];
      expect((await f.recall(query,at(18),{...settings,recent_context})).memories).toEqual([]);
    }
  } finally { f.store.close(); }
});

test("a practical request can stay central without talking over an expression of loss",async()=>{
  const f=companionFixture();
  try {
    for (const [query,cue] of [
      ["I'm grieving. Can you help me write a eulogy?","grief"],
      ["My dad died. Could you help me write my speech?","grief"],
      ["I miss my sister. How can I write to her?","longing"],
      ["I'm heartbroken. How can I show him I still care?","sadness"],
      ["I'm furious at Tim. How do I move past this?","anger"],
    ] as const) {
      const packet=await f.recall(query,at(2));
      const s=packet.companion!;
      expect(s.turn.cues,query).toContain(cue);
      expect(s.turn.practical_help).toBe(true);
      expect(s.response.posture).toBe("advise");
      expect(packet.agent_context).toContain("do the specific thing");
      expect(s.grounding.sources).toHaveLength(0);
      expect(s.opinions).toHaveLength(0);
    }
    for(const [query,posture] of [
      ["I need someone to listen. How do I move on?", "listen"],
      ["No advice. Can you help me set this up?","listen"],
      ["Please forget about me. Could you write a letter?","respect_boundary"],
      ["I'm grieving. My cousin asked “Can you help me write my speech?”", "comfort"],
      ["You let me down. How can I repair this chair?","accountability"],
    ]) expect((await f.state(query,at(3))).response.posture,query).toBe(posture);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
});

test("instructions for a practical task can contain emotion and examples of speech",async()=>{
  const f=companionFixture();
  try {
    for (const query of [
      "I hate how uneven this looks. How do I align the numbers in the table?",
      "No advice column this month. Can you help me fill the gap?",
      "I'm frustrated with my camera. What button do I press to turn off the flash?",
      "How do I keep the total private without hiding the first column?",
      "What does this heading mean — goodbye, hello, home?",
      "I'm afraid I've forgotten the word. Can you narrow it down for me?",
      "Do you think “the tree blushed” works grammatically?",
    ]) {
      const packet=await f.recall(query,at(2));
      expect(packet.companion!.response.posture,query).toBe("task");
      expect(packet.agent_context).toBe("");
    }
    const restriction="How can I keep a column private? Please keep my divorce private.";
    expect(personalRestriction(restriction)).toBe("boundary");
    expect((await f.state(restriction)).response.posture).toBe("respect_boundary");
  } finally { f.store.close(); }
});

test("an endearment cannot assign the other addressee's affection to this companion",()=>{
  for (const phrase of ["dearly", "a lot", "so much","very much"]) {
    expect(readExperience("I love you "+phrase+", little rosebush.","user","wren").cues).not.toContain("affection");
    expect(readExperience("I love you "+phrase+", Wren.","user","wren").cues).toContain("affection");
  }
  expect(responseTurn("How do I write a eulogy?").cues).toEqual([]);
});
