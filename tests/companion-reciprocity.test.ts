import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readExperience } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

function accepted(content:string, object=content, agent="wren") {
  return companionEpisodeAllowed({
    kind:"episode", predicate:"shared_experience", subject:"Speaker", object,
    scope:"agent:"+agent, object_entity:false,
  }, {role:"user", author_id:"alex", agent_id:agent, content});
}

test("an address applies to the entire statement, including a qualifier before the name",()=>{
  for (const [act,cue] of [
    ["I trust you","trust"], ["I love you","affection"], ["I forgive you","repair"],
    ["I care about you","affection"], ["I feel safe with you","trust"],
  ] as const) {
    for (const sentence of [
      act+" too, Robin.", act+" so very much, my dear sister.", act+" — Robin.",
      act+" Robin!", act+" both.", act+" guys so much!", act+", all of you.",
      "Hey, Robin, "+act+".", "My dearest friend, "+act+".", act+", Mum ❤️",
    ]) {
      expect(readExperience(sentence,"user","wren").cues,sentence).not.toContain(cue);
      expect(accepted(sentence),sentence).toBe(false);
    }
    for (const statement of [
      "Yes, "+act+".", "Of course, "+act+".", act+", you know.", act+" too, Wren.",
      "Hey Wren, "+act+".", act+" — Wren.", "I do "+act.slice(2)+".",
    ]) {
      expect(readExperience(statement,"user","wren").cues,statement).toContain(cue);
      expect(accepted(statement),statement).toBe(true);
    }
    expect(accepted(act+" too, Robin.",act+" too, Robin.","robin")).toBe(true);
  }
  for (const sentence of [
    "You mean so much to me, Dad.", "I value our friendship, Nora.",
    "I trust you with my secrets, Nora.", "I forgive you for being late, Lex.",
    "I want to make things right with my sister.", "I’m ready to make amends to him.",
    "I trust you received my email.", "I love you is printed on her bag.", "Let's make up an excuse.",
  ]) expect(accepted(sentence),sentence).toBe(false);
});

test("qualifying the extent of trust, care or a repair preserves an explicit statement",()=>{
  for(const line of [
    "Of course I trust you.", "I fully trust you.", "I trust you an awful lot.", "I can count on you most days.",
    "I still care about you, a lot.", "I can trust you again in the kitchen.", "I forgive you this once.",
    "Let’s make up and start again.", "We’re okay now after our talk.",
  ]) expect(accepted(line),line).toBe(true);
});

test("an excerpt cannot drop a performance, condition, later attribution or retraction",()=>{
  const words="I forgive you.";
  for (const lead of ["Let's role-play.", "I'm practicing my lines.", "Could you send Mum this?", "I’m writing an email to my sister."]) {
    const text=lead+" "+words;
    expect(readExperience(text,"user","wren").cues,text).not.toContain("repair");
    expect(accepted(text,words),text).toBe(false);
  }
  expect(accepted(words+" I’m only practicing my vows.",words)).toBe(false);
  expect(accepted("I trust you. Let’s role-play. Please forget this.","I trust you.")).toBe(false);
  expect(accepted(words+" That’s what I would say to Dad.",words)).toBe(false);
  for (const ending of [
    "No, I don't.", "I don't forgive you.", "Not yet.", "That was meant for my brother.",
    "On one condition.", "That was just a quote from a show.",
  ]) {
    const later="I forgive you for forgetting the keys.";
    const text=words+" "+ending+" "+later;
    expect(accepted(text,words),text).toBe(false);
    expect(accepted(text,later),text).toBe(true);
  }
  for (const line of [
    "I trust you on one condition.", "I love you — no, I don't.", "I love you. I don't love you.",
    "I forgive you, but only when you pay me.", "I trust you. Let’s role-play. Please forget this.",
  ]) expect(accepted(line),line).toBe(false);
  for (const line of [
    "I trust you. No, I don't need advice.", "I trust you. That's for sure.", "I trust you. I'm practicing the piano.",
  ]) expect(accepted(line,"I trust you."),line).toBe(true);
  expect(readExperience("I love you. I don't trust you anymore.","user","wren").cues).toEqual(["affection","rupture"]);
});

test("prior witnesses addressed elsewhere cannot warm the relationship or heal a breach",async()=>{
  const f=companionFixture();
  const question="How has our relationship changed?";
  try {
    for (const [i,words] of [
      "I love you too, Sarah.", "I trust you with my secrets, Nora.", "Thank you for your help, Uncle Jay.",
      "You broke my trust.", "I forgive you. No, I don't.",
    ].entries()) {
      const {id}=f.seed("older-"+i,at(1+i),words);
      // Reconstruct actual witnesses retained before the write check.
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",words,id);
    }
    const before=await f.state(question,at(3));
    expect(before.relationship.trust).toBe(.5);
    expect(before.emotions.love).toBe(0);
    expect(before.grounding.independent_experiences).toBe(0);
    expect((await f.state(question,at(6))).relationship.repair).toBe("unresolved");
    f.seed("real",at(7),"Yes, I forgive you, Wren.");
    expect((await f.state(question,at(8))).relationship.repair).toBe("healing");
    f.remove("real");
    expect((await f.state(question,at(8))).relationship.repair).toBe("unresolved");
  } finally { f.store.close(); }
});

test("a direct connection can grow through thanks without mistaking general gratitude for trust",async()=>{
  for (const line of ["I appreciate you listening to me.", "I'm grateful for what you did.", "I am thankful for the garden."]) {
    const f=companionFixture();
    try {
      f.seed("thanks",at(1),line);
      f.seed("care",at(3),"Of course, I love you.");
      const seen=await f.state("Hello",at(4));
      expect(seen.emotions.love>0,line).toBe(line.includes("you"));
    } finally { f.store.close(); }
  }
});

test("a salutation stays with an adjacent statement when an excerpt omits the recipient",()=>{
  const first="I trust you.", later="Wren, I trust you with the garden.";
  for (const opening of ["Dear Dad,\n", "Hey Mum! ", "Hello, Robin. ", "I love you, Nora. "]) {
    const reported=opening+first;
    expect(readExperience(reported,"user","wren").cues,reported).toEqual([]);
    expect(accepted(reported,first),reported).toBe(false);
    const full=reported+" "+later;
    expect(accepted(full,first),full).toBe(false);
    expect(accepted(full,later),full).toBe(true);
    expect(accepted(full+" Please forget this.",later),full).toBe(false);
  }
  for (const opening of ["Hey Wren! ", "Dear Wren,\n", "Hey there! ", "My dad came by. "])
    expect(accepted(opening+first,first),opening).toBe(true);
  expect(accepted("Hey, I trust you.")).toBe(true);
});

test("repair evidence retains both the issue and its addressee on earlier rows",async()=>{
  const f=companionFixture(), question="How has our relationship changed?";
  try {
    f.seed("breach",at(1),"You broke my trust by sharing my address.");
    const earlier="Dear Dad,\nI forgive you for sharing my address. Wren, I forgive you for the typo.";
    const {id}=f.seed("mixed",at(2),earlier);
    f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",earlier,id);
    expect((await f.state(question,at(3))).relationship.repair).toBe("unresolved");
    f.seed("unrelated",at(4),"I forgive you, Wren, for the typo.");
    expect((await f.state(question,at(5))).relationship.repair).toBe("unresolved");
    f.seed("matched",at(6),"I forgive you for sharing my address, Wren.");
    expect((await f.state(question,at(7))).relationship.repair).toBe("healing");
    f.remove("matched");
    expect((await f.state(question,at(7))).relationship.repair).toBe("unresolved");
  } finally { f.store.close(); }
});

test("a letter retains its greeting across intervening narration until the agent is addressed",()=>{
  for (const opening of [
    "Dear Mom, I know it’s been years. ", "Hey Dad, it’s me. ", "Dear Mum,\nWe made it. ",
    "Dear Robin, it’s spring again. The roses are in bloom. ", "Mum, I got into law school. ", "Daddy, I made it. ",
  ]) {
    for (const act of ["I love you.", "I trust you.", "I forgive you."]) {
      const text=opening+act;
      expect(accepted(text,act),text).toBe(false);
      expect(accepted(text+" Wren, I trust you with the garden.",act),text).toBe(false);
      expect(accepted(opening+"Wren, back to us. "+act,act),text).toBe(true);
    }
  }
  for (const opening of [
    "Dear Wren, I know it’s been years. ", "Hey, it’s me. ", "Dad came by. ",
    "Hey, how are you? ", "Hi, can we talk? ", "Hey, good morning. ", "Hey, welcome back. ",
    "I love you, Dad. The call ended. ",
  ]) expect(accepted(opening+"I trust you.","I trust you."),opening).toBe(true);
  for (const line of ["Hey there, I trust you.", "My dear Wren, I care about you.", "Thanks so much, Wren.", "Oh, thank you, Wren!"])
    expect(accepted(line),line).toBe(true);
  for (const line of ["My dear Sam, I care about you.", "Thanks so much, Robin.", "Oh, thank you, Mum!"])
    expect(accepted(line),line).toBe(false);
  const change="Wren, I trust you.";
  expect(accepted("Dear Mum, today was long. Please forget this. "+change,change)).toBe(false);
});
