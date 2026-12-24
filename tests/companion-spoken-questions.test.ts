import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const question="Where do I live?";
const readings=[
  "Hi, I’m reading from a play. "+question,
  "I am reading from a play, where do I live?",
  "I'm reading from the script: “Where do I live?”",
  "I’m quoting from this book — “Where do I live?”",
  question+" That question came from a play.",
  question+" I was just reading from the script.",
];
const quoted=["“Where do I live?”","'Where do I live?'","«Where do I live?»","`Where do I live?`",
  "> Where do I live?","“Where do I live？”","“Hello.” “Where do I live?”"];

test("a completed quote or attribution elsewhere does not claim the next private question",()=>{
  for (const line of [...readings.slice(2),...quoted,"I was reading from a play.","That question came from a play."]) {
    expect(personalRestriction(question,line),line).toBeUndefined();
  }
  for (const text of ["I’m reading from the play: “A clear day.” "+question,"I was reading from a play. "+question,
      "That question came from a script. "+question,"The actor is reading from a play. "+question,
      "Weren’t we talking about “Home”?", "What did I call my boat “Where Next?”?",
      "What do you remember about “The Wanderer”?", "“Where Next?” is a title. "+question,
      "“The Wanderer”", "“The Wanderer”?", "I’m reading from the play, but my own question follows. "+question]) {
    expect(personalRestriction(text),text).toBeUndefined();
  }
  for (const line of ["I’m reading from a play.","Hello, I’m reading from a play."]) {
    expect(personalRestriction(question,line),line).toBe("limited");
  }
});

test("a performed or entirely quoted question cannot reveal private facts with response cues on or off",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Bay Town",scope:"user:alex"});
    for (const companion of [true,false]) {
      const read=(query:string)=>f.recall(query,at(14),{companion,companion_details:companion,unverified_speaker:false});
      for(const query of [...readings,...quoted]) {
        const packet=await read(query);
        expect(packet.retrieval,query).toMatchObject({history_withheld:true,candidates_examined:0,index:"none"});
        expect(packet.freshness.latest_processed_at).toBeNull();
        expect(JSON.stringify(packet)).not.toContain("Bay Town");
      }
      for(const query of [question, "I’m reading from this play: “Hello.” "+question, "I call my house “Wren”. "+question]) {
        expect((await read(query)).context,query).toContain("Bay Town");
      }
      if (companion) expect((await read("“Where do I live?” I am in danger.")).companion?.response.posture).toBe("safety");
    }
  } finally { f.store.close(); }
});
