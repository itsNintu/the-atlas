import { expect, test } from "bun:test";
import { companionEpisodeAllowed, directView, privateExcerpt } from "../src/companion-contract.ts";
import { readExperience, readTurn, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const user={agent_id:"wren", role:"user", author_id:"alex"};
const episode=(object:string,predicate="shared_experience")=>({
  kind:"episode" as const, subject:"Speaker", predicate, object, scope:"agent:wren", object_entity:false,
});
function accepted(content:string,object=content,predicate?:string) {
  return companionEpisodeAllowed(episode(object,predicate),{...user,content});
}

const words="I love you.";
const attributed=words+" My character says this.";

test("a following speaker or quotation applies to the whole preceding sentence, even when excerpted",()=>{
  for (const tail of [
    "My character says this.", "My character says that line in the play.", "The narrator would say that.",
    "They say this.", "Nora said that to me.", "My sister wrote that.", "She whispered this.",
    "That’s what my character says.", "That was a quotation.", "That line is from my script.",
    "That’s my character’s line.", "That was just fiction.", "That’s a quote from a film.",
    "That’s what she says in the play.", "I was quoting Nora.", "Those are his words.",
    "I wrote this as fiction.", "That's what I said to my sister.",
    "My character says this, not me.", "The lead says this in the last scene.",
    "My character Elena says that.", "My friend just said this.",
    "That was my daughter speaking.", "That's my brother talking.", "It was Nora saying that.",
    "That was my mother’s voice.", "Those were my sister’s words.", "That was the conductor who said that.",
    "That’s someone else speaking.", "Those are my best friend's exact words.",
    "That was the line I was dubbing.", "It’s a sentence we’re rehearsing.",
    "Would this wording work in the letter to my sister?", "How would that come across in a work email?",
    "Does that scan as iambic pentameter?",
  ]) {
    const content=words+" "+tail;
    for (const role of ["user","assistant"] as const) {
      expect(readTurn(content,role).cues,tail).toEqual([]);
      expect(readExperience(content,role,user.agent_id).cues,tail).toEqual([]);
    }
    expect(responseTurn(content).cues,tail).toEqual([]);
    expect(accepted(content),tail).toBe(false);
    expect(accepted(content,words),tail).toBe(false);
    expect(accepted(content,words.slice(0,-1)),tail).toBe(false);
    expect(privateExcerpt(episode(words),{...user,content}),tail).toBeNull();
  }
  const story="I took my first flight to the island.";
  expect(accepted(story+" My character says this.",story,"personal_moment")).toBe(false);
  const opinion="I favor night trains because they save time.";
  expect(directView(opinion+" My character says this.","agent_favors","night trains","they save time")).toBe(false);
});

test("a later attribution cannot borrow a matching statement or erase independent disclosures",()=>{
  const earlier="I am proud of our work.", later="I trust you with the garden.";
  for (const tail of ["My character says this.", "That was a quote.", "That was fictional dialogue."]) {
    const content=earlier+" "+words+" "+tail+" "+later;
    expect(readExperience(content,"user","wren").cues,tail).toEqual(["pride","trust"]);
    expect(accepted(content,earlier),tail).toBe(true);
    expect(accepted(content,words),tail).toBe(false);
    expect(accepted(content,later),tail).toBe(true);
    const echo=words+" "+tail+" I love you!";
    expect(accepted(echo,words),tail).toBe(false);
    expect(accepted(echo,"I love you!"),tail).toBe(true);
  }
  expect(accepted(words+"\n  \nActually, my character says this.",words)).toBe(false);
  expect(accepted(attributed+" "+later+" Please forget this.",later)).toBe(false);
  expect(responseTurn(attributed+" Please just listen.").intent).toBe("listen");
  expect(responseTurn("Please forget this. My character says this.").intent).toBe("control");
  expect(responseTurn("I'm in immediate danger. My character says this.").intent).toBe("distress");
  expect(responseTurn("Wren, please forget this — would that scan as a couplet?").intent).toBe("control");
  expect(responseTurn("Look, I'm in immediate danger — would that rhyme with it?").intent).toBe("distress");
  expect(responseTurn("Wren, I love you — would that scan as a couplet?").cues).toEqual([]);
});

test("self-attribution, independent task discussion and agreement leave the speaker's own words intact",()=>{
  for (const tail of [
    "I said that.", "That's what I said.", "I said that to you.", "That's what I told you.",
    "Those are my words.", "I mean it.", "My sister says that too.", "My character says nothing.",
    "My character says this line needs work.", "My sister said this morning that the test passed.",
    "My character says that the task is done.", "She says this?", "My character says this: the task is done.",
    "My character has a new line.", "That’s a quote request for the printer.",
    "Please write this.", "She also says this.", "I said that for a reason.", "I said this to be honest.",
    "I wrote this for work.", "I wrote this for you.", "I said this to you before.",
    "That was me speaking.", "Those were my own words.", "That is my daughter talking about school.",
    "That was my brother speaking at the conference.", "That was my daughter speaking?",
  ]) {
    const content=words+" "+tail;
    expect(accepted(content,words),tail).toBe(true);
    expect(responseTurn(content).cues,tail).toContain("affection");
  }
  for (const tail of ["I said that to my sister.", "That's what I would say to Dad."])
    expect(accepted(words+" "+tail,words),tail).toBe(false);
  const task="I'm proud of the character I wrote for this task.";
  expect(accepted(task),task).toBe(true);
});

test("repeated older episodes with an explicit attribution cannot create warmth or trust",async()=>{
  const f=companionFixture();
  try {
    const question="How are we doing?";
    const cold=await f.state(question,at(6));
    for (const i of [1,2,3,4]) {
      const {id}=f.seed("dialogue-"+i,at(i),attributed,episode(i%2 ? attributed : words));
      // Older rows may have been admitted before the attribution check.
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",attributed,id);
    }
    const state=await f.state(question,at(6));
    expect(state.grounding.independent_experiences).toBe(0);
    expect(state.emotions.love).toBe(0);
    expect(state.relationship).toEqual(cold.relationship);
    expect(state.character).toEqual(cold.character);
    f.seed("genuine",at(7),words);
    expect((await f.state(question,at(8))).grounding.sources.map(s=>s.event_id)).toEqual(["genuine"]);
  } finally {f.store.close();}
});
