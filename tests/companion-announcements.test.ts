import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const question="Where do I live?";
test("a new announcement or press release can specify a public use by itself",()=>{
  for(const start of ["I need","We’d like","Could you draft","Help me write","Please prepare","Write me"]) {
    for(const text of ["an announcement","a short announcement","a press release","a brief press release"]) {
      const order=start+" "+text+".";
      expect(personalRestriction(order+" "+question),order).toBe("public");
      expect(personalRestriction(question,undefined,[order,"The call has ended."]),order).toBe("public");
      for(const example of ["Kay said, "+order,"She read “"+order+"” over the PA.",order+" That was just a line.",
        "Translate “"+order+"”",start+" "+text+" for practice."]) {
        expect(personalRestriction(example+" "+question),example).toBeUndefined();
        expect(personalRestriction(question,example),example).toBeUndefined();
      }
    }
  }
  for(const other of ["I need an announcement from last night.","I need the press release.",
    "I need directions to the PA system.","I need to borrow the PA system to make an announcement.",
    "What did my announcement say?","Can you find my press release?","I wrote a press release.",
    "I need a private note.","I need an announcement for my own records.","I don’t need an announcement."]) {
    expect(personalRestriction(other+" "+question),other).toBeUndefined();
    expect(personalRestriction(question,other),other).toBeUndefined();
  }
});

test("a public text request protects private stories and activity even with history cues disabled",async()=>{
  const f=companionFixture();
  try {
    f.seed("story",at(3),"My nephew Kelly made me lunch on the first day back at work.",{predicate:"personal_moment"});
    f.seed("home",at(4),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Bay Town",scope:"user:alex"});
    f.event("pending","I have another story.",at(5));
    for(const companion of [true,false]) {
      const read=(query:string)=>f.recall(query,at(14),{companion,companion_details:companion,unverified_speaker:false});
      for(const query of ["I need an announcement. What did my nephew show me outside the opera house?",
        "I need a short press release. "+question]) {
        const packet=await read(query);
        expect(packet.retrieval).toMatchObject({history_withheld:true,index:"none",candidates_examined:0});
        expect(packet.freshness).toMatchObject({latest_accepted_at:null,pending_count:0});
        expect(JSON.stringify(packet)).not.toMatch(/Kelly|Bay Town/);
      }
      expect((await read(question)).context).toContain("Bay Town");
    }
  } finally { f.store.close(); }
});
