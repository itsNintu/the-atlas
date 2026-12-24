import {expect,test} from "bun:test";
import {companionEpisodeAllowed,companionPredicates,relatedEpisode} from "../src/companion-contract.ts";
import {curatePrompt,validateDecisions} from "../src/inference.ts";
import {admissionQuestion} from "../src/jev.ts";
import {extractPrompt} from "../src/memory-reconciliation.ts";
import {sourceConversation} from "../src/recall-conversation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("both opt-in prompts specify private scope and episode revisions",()=>{
  for (const prompt of [curatePrompt,extractPrompt]) {
    const additions=prompt(true).slice(prompt(false).length);
    for (const term of companionPredicates) {
      expect(additions).toContain(term);
      expect(prompt(false)).not.toContain(term);
    }
    for (const term of ['"agent:" + event.agent_id',"kind episode","withdraws"])
      expect(additions).toContain(term);
  }
  for(const term of ["ritual","withdrawal"]) {
    expect(admissionQuestion(true).instructions).toContain(term);
    expect(admissionQuestion(false).instructions).not.toContain(term);
  }
});

// Explicitly authored legacy change and focused extraction shapes.
test("both curation routes can represent an explicit withdrawal in the private episode",()=>{
  const content="I withdraw my request about feedback on my illustrations.";
  const event={content,agent_id:"wren",role:"user",author_id:"alex"};
  const prior={predicate:"support_preference",subject:"speaker",supports:[event],
    object:"Please be honest whenever I share my illustrations with you."};
  for(const change of [undefined,{type:"state_change",target_ids:["previous"]}]) {
    const [d]=validateDecisions({decisions:[{
      kind:"episode",scope:"agent:wren",subject:"speaker",predicate:prior.predicate,object:content,
      object_entity:false,valid_from:at(4),valid_to:null,importance:0.7,confidence:0.9,
      evidence_event_ids:["withdrawal"],change,
    }]}).decisions;
    expect(companionEpisodeAllowed(d,event)).toBe(true);
    expect(relatedEpisode(d,prior,event)).toBe(true);
    expect(companionEpisodeAllowed({...d,scope:"user:alex"},event)).toBe(false);
    expect(companionEpisodeAllowed({...d,kind:"update"},event)).toBe(false);
  }
});

test("curation sees both representations while the reply respects a private withdrawal",async()=>{
  const f=companionFixture();
  try {
    const original="Please be honest whenever I share my illustrations with you.";
    const withdrawal="I withdraw my request about feedback on my illustrations.";
    const first=f.seed("ask",at(2),original,{kind:"assertion",subject:"Alex",predicate:"prefers_feedback"});
    const second=f.seed("withdraw",at(4),withdrawal,{predicate:"support_preference"});
    const scopes=f.memory.authorize(f.actor,"wren");
    const context=sourceConversation(f.store,second.e,scopes);
    const candidates=f.memory.candidates(f.actor.workspace_id,scopes,"illustrations",24,undefined,context);
    expect(new Set(candidates.map(c=>c.id))).toEqual(new Set([first.id,second.id]));
    for (const day of [3,5]) {
      const packet=await f.recall("What do you think of my illustrations?",at(day),
        {companion_details:true,unverified_speaker:false});
      expect(packet.companion?.response.preference?.style).toBe(day===3?"candid":undefined);
      expect(JSON.stringify(packet)).not.toContain(original);
      expect(JSON.stringify(packet)).not.toContain(withdrawal);
    }
  } finally { f.store.close(); }
});
