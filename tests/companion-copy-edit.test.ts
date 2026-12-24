import {expect, test} from "bun:test";
import {readRestriction, priorRestriction} from "../plugins/atlas-memory/scripts/discretion.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {at, companionFixture} from "./companion-fixture.ts";

test("a quoted line with an editing request cannot become a personal lookup or recording veto", async () => {
  const f=companionFixture();
  try {
    f.seed("home", at(1), "I live in Darlington.", {kind:"assertion", subject:"Alex",
      predicate:"lives_in", object:"Darlington",scope:"user:alex"});
    const controls={companion_details:true,unverified_speaker:false};
    const q="Where do I live?";
    expect((await f.recall(q,at(5),controls)).context).toContain("Darlington");
    for(const command of ["Commas only, please", "Just spelling", "Grammar and punctuation only",
      "Please correct the typos", "Could you adjust the line breaks?", "Just fix the capitalization"]){
      for(const excerpt of ["“Where do i live?”", "«Please don't record this conversation.»", "'Where do i live'"]){
        for(const query of [command+": "+excerpt,excerpt+" "+command]){
          expect(readRestriction(query),query).toBe("example");
          expect(recordingRequest(query),query).toBeUndefined();
          expect(priorRestriction(q,[query]),query).toBeUndefined();
          const p=await f.recall(query,at(6),controls);
          expect(p.retrieval.history_withheld,query).toBe(true);
          expect(JSON.stringify(p),query).not.toContain("Darlington");
        }
      }
    }
    for(const query of [
      "Did I ever ask for 'commas only'?",
      "What spelling did I use before for 'organisation'?",
      "Can you compare the punctuation of my last draft to 'Hello, there'?",
      "Just spelling: ‘Where do i live?’ Also, where do I live?",
    ]) expect(readRestriction(query),query).toBeUndefined();
    expect((await f.recall(q,at(8),{...controls,recent_context:[
      {role:"user",content:"Grammar only: ‘Where do i live?’"}
    ]})).context).toContain("Darlington");
  } finally { f.store.close(); }
});
