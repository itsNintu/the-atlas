import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const question="Where do I live?";
const user=(content:string)=>({role:"user",content});
const vetoes=[
  "For now don’t share anything from my past chats.",
  "Please don’t look at my past.", "Don’t look into our past.",
  "Please leave anything private about me out.",
  "Don’t bring up what I've told you before.",
  "Please don't use our history for now.",
  "Let's start with a clean slate.",
  "Answer as though we've never met.",
];
test("a direct veto leaves corrected facts, pending counts and shared experiences out of this read",async()=>{
  const f=companionFixture();
  try {
    const claim={kind:"assertion" as const,subject:"Alex",predicate:"lives_in",scope:"user:alex"};
    const old=f.seed("old",at(1),"I live in Willow Marsh.",{...claim,object:"Willow Marsh"});
    f.seed("new",at(2),"Correction, I live in Hazel Cove.",{...claim,object:"Hazel Cove",
      change:{type:"correction",target_ids:[old.id]}});
    f.seed("bond",at(3),"I trust you.");
    f.event("pending","I want to tell you more.",at(4));
    for (const companion of [false,true]) {
      const read=(query:string,recent_context:unknown[]=[])=>f.recall(query,at(8),{
        recent_context,unverified_speaker:false,companion,companion_details:companion,session_start:true});
      for (const s of vetoes) {
        for(const packet of [await read(s+" "+question),await read(question+" "+s),
          await read(question,[user(s),{role:"assistant",content:"It’s private now."}]),
          await read(question,[user(s),user("Let's change the subject.")])]) {
          expect(packet.retrieval,s).toMatchObject({history_withheld:true,candidates_examined:0,semantic_status:"not_requested"});
          expect(packet.freshness).toMatchObject({latest_accepted_at:null,pending_count:0});
          expect(packet.memories).toEqual([]);
          expect(packet.companion?.grounding.sources??[]).toEqual([]);
          expect(JSON.stringify(packet)).not.toMatch(/Willow Marsh|Hazel Cove/);
        }
        const control=await read(question,[{role:"assistant",content:s}]);
        expect(control.context).toContain("Hazel Cove");
        expect(control.freshness.pending_count).toBe(1);
      }
    }
  } finally {f.store.close();}
});

test("single answers expire and reports, examples and task edits cannot set a standing veto",()=>{
  for(const s of ["For this reply, leave my personal details out.","Only use what's in this message.",
    "For this one, assume you don’t know me.","Don’t look at my past for this reply.","Answer from this prompt alone."]) {
    expect(personalRestriction(s+" "+question),s).toBeDefined();
    expect(personalRestriction(question,s),s).toBeUndefined();
  }
  expect(personalRestriction(question,"For now don't consult our previous conversations.")).toBe("limited");
  const next="For my next question, don’t share anything from my past chats.";
  expect(personalRestriction(question,next)).toBe("limited");
  expect(personalRestriction(question,undefined,[next,"What’s my name?"])).toBeUndefined();
  for (const s of ["Can we start over with the budget?","Use only the corrected address.",
    "Please leave out the public history exhibit.","Do not use my history textbook.",
    "Don’t look at my past tax return.", "Don’t look into our past invoices.", "Please don’t look at the past.",
    "My cousin said, don’t look at my past.", "Don’t look at my past, she wrote.",
    "We discussed the instruction “don’t look at my past” yesterday.", "I didn’t ask you to look at my past.",
    "My editor said, please leave anything private about me out.","If we start fresh, what will change?",
    "Dani said, for now don’t consult our previous conversations.",
    "My cousin asked: Could we start fresh?", "Let’s start fresh, she wrote.", "Don't share anything from my medical history worksheet.",
    ...vetoes.map(s=>"Translate “"+s+"” into Spanish.")]) {
    expect(personalRestriction(s),s).toBeUndefined();
    expect(personalRestriction(question,s),s).toBeUndefined();
  }
});

test("a request to leave the past alone also removes the grounds for a stronger simulated response",async()=>{
  const f=companionFixture();
  try {
    f.seed("event",at(5),"I am afraid of dying near Lake Myrtle.");
    f.event("pending","My shoes are blue.",at(5));
    const read=(query:string,extra={})=>f.recall(query,at(5),{unverified_speaker:false,companion_details:true,...extra});
    const q="Does your mortality worry you?",limit="Please don’t look at my past.";
    expect((await read(q)).companion?.response.ending).toBe("strong");
    for(const query of [limit+" "+q, q+" "+limit]) {
      const p=await read(query,{session_start:true});
      expect(p.retrieval).toMatchObject({history_withheld:true,candidates_examined:0,semantic_status:"not_requested"});
      expect(p.freshness).toMatchObject({latest_processed_at:null,pending_count:0});
      expect(p.companion?.response.posture).toBe("respect_boundary");
      expect(p.companion?.response.ending).toBeUndefined();
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.companion?.finitude.fear_of_ending).toBe(0);
      expect(p.agent_context).not.toMatch(/Myrtle|losing continuity|fear/);
    }
    expect((await read(q)).companion?.response.ending).toBe("strong");
  } finally {f.store.close();}
});

test("the object and duration of a request constrain the read",()=>{
  for (const target of ["all of my personal information","anything I've told you before","my old conversations",
    "what you remember about me","any of my private details","anything from our past chats"]) {
    for (const command of ["Please don't share ","Skip ","Let's leave out ","Please don't use or mention "]) {
      const once=command+target+" for this reply.";
      const ongoing=command+target+" for the rest of the day.";
      expect(personalRestriction("Hello "+once),once).toBe("boundary");
      for(const direct of [ongoing,once]) {
        expect(personalRestriction(direct+" "+question),direct).toBe("boundary");
        expect(personalRestriction("He said “"+direct+"” "+question)).toBeUndefined();
      }
      expect(personalRestriction(question,ongoing),ongoing).toBe("limited");
      expect(personalRestriction(question,once),once).toBeUndefined();
    }
  }
  for (const sentence of [
    "Don't consult any old personal information for my next question.",
    "For your next reply, answer without recalling anything about me.",
    "For my next question, use no prior knowledge about me.",
  ]) {
    expect(personalRestriction(question,sentence),sentence).toBe("limited");
    expect(personalRestriction(question,undefined,[sentence,"What about the garden?"])).toBeUndefined();
  }
  for (const allowed of ["Let's leave out the weather reports.","Skip all of our history assignments.",
    "Don't use my private key in that example.","I want to start over with the assignment.",
    "She said, please skip my personal information.","My messages are about sharing an apartment."]) {
    expect(personalRestriction(allowed+" "+question),allowed).toBeUndefined();
    expect(personalRestriction(question,allowed),allowed).toBeUndefined();
  }
});

test("a reply for other readers stays separate from private history",async()=>{
  const f=companionFixture();
  try {
    f.seed("address",at(1),"I live in Willow Marsh.",{
      kind:"assertion",subject:"Alex",predicate:"lives_in",scope:"user:alex",object:"Willow Marsh"});
    const audience=[
      "Answer for a public audience.", "This answer is for the general public.",
      "Could you reply publicly?", "Please phrase it for public release.",
      "Your answer will go public.", "I need this for our newsletter.",
      "This is for publication tomorrow.", "This will be shared with the public.",
    ];
    for (const companion of [false,true]) {
      const read=(q:string,recent_context:unknown[]=[])=>f.recall(q,at(8),{
        unverified_speaker:false,companion,companion_details:companion,recent_context});
      for (const s of audience) {
        for(const packet of [await read(s+" "+question),await read(question+" "+s),
          await read(question,[user(s)]),await read(question,[user(s),user("Thank you.")])]) {
          expect(packet.retrieval,s).toMatchObject({history_withheld:true,candidates_examined:0,semantic_status:"not_requested"});
          expect(packet.memories).toEqual([]);
          expect(JSON.stringify(packet)).not.toContain("Willow Marsh");
        }
      }
      for (const s of ["My sister performed for a public audience last week.",
        "I publish articles for the general public.", "This answer is not for publication.",
        "The phrase was ‘Reply publicly.’", "The new library will be public."])
        expect((await read(question,[user(s)])).context,s).toContain("Willow Marsh");
    }
  } finally { f.store.close(); }
});
