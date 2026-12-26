import {expect,test} from "bun:test";
import {companionEpisodeAllowed,companionPredicates,relatedEpisode} from "../src/companion-contract.ts";
import {curatePrompt,memoryPromptHash,validateDecisions} from "../src/inference.ts";
import {admissionQuestion} from "../src/jev.ts";
import {extractPrompt} from "../src/memory-reconciliation.ts";
import {sourceConversation} from "../src/recall-conversation.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

test("both opt-in prompts specify private scope and episode revisions",()=>{
  for (const prompt of [curatePrompt,extractPrompt]) {
    const additions=prompt(true).slice(prompt(false).length);
    for (const term of companionPredicates) {
      expect(additions).toContain(term);
      expect(prompt(false)).not.toContain(term);
    }
    for (const term of ['"agent:" + event.agent_id',"kind episode","withdraws",
      "stated choice with their reason","Never use user:alex or business:alex","keep leading a/an/the"])
      expect(additions).toContain(term);
  }
  for(const term of ["ritual","withdrawal","own choice with a reason","project checkpoint"]) {
    expect(admissionQuestion(true).instructions).toContain(term);
    expect(admissionQuestion(false).instructions).not.toContain(term);
  }
});

test("assistant extraction asks for both literal spans and records the selected prompt",()=>{
  const self={role:"assistant",author_id:"agent:wren"};
  const user={role:"user",author_id:"alex"};
  for (const prompt of [curatePrompt,extractPrompt]) {
    const focused=prompt===extractPrompt;
    expect(prompt(false,self.role)).toBe(prompt(false));
    expect(prompt(true,user.role)).toBe(prompt(true));
    const additions=prompt(true,self.role).slice(prompt(false).length);
    for (const term of ["agent_favors","agent_opposes","agent_values","agent_undecided","shared_experience",
        "exact spans","leading articles","complete reason","role play","agent_id"]) expect(additions).toContain(term);
    expect(additions).not.toMatch(/support_preference|personal_moment/);
    expect(memoryPromptHash(focused,false,self)).toBe(memoryPromptHash(focused,false,user));
    expect(memoryPromptHash(focused,true,self)).not.toBe(memoryPromptHash(focused,true,user));
  }
});

test("only an included user message changes the focused assistant instructions",async()=>{
  const user={role:"user",author_id:"alex"};
  const alone=extractPrompt(true,assistant.role);
  const contextual=extractPrompt(true,assistant.role,[user]);
  expect(contextual).toContain("An open question");
  expect(contextual).not.toBe(alone);
  expect(extractPrompt(true,assistant.role,[assistant])).toBe(alone);
  expect(extractPrompt(false,assistant.role,[user])).toBe(extractPrompt(false));
  expect(extractPrompt(true,user.role,[assistant,user])).toBe(extractPrompt(true));
  // A request queued before packing covers both possible prompts.
  expect(new Set([undefined,[],[user]].map(recent=>memoryPromptHash(true,true,assistant,recent))).size).toBe(3);
  expect(memoryPromptHash(true,true,assistant,[assistant])).toBe(memoryPromptHash(true,true,assistant,[]));
  expect(memoryPromptHash(true,true,user,[assistant])).toBe(memoryPromptHash(true,true,user));
  const prompts:string[]=[];
  const f=companionFixture(":memory:",{
    async curate(input) {
      if (input.event.role==="assistant") {
        expect(input.recent_events).toEqual([]);
        prompts.push(input.system_prompt);
      }
      return {decisions:[]};
    },
    async embed(){throw Error("No decisions");},
    async reconcile(){throw Error("No decisions");},
  });
  try {
    f.event("question","What did you observe on your walk?",at(1));
    expect(await f.worker.runOnce()).toBe(true);
    // A long current statement pushes all prior messages out of the frame.
    f.event("walk","I watched the morning train pull away. ".repeat(140),at(2),assistant);
    expect(await f.worker.runOnce()).toBe(true);
    expect(prompts).toEqual([alone]);
    expect(f.store.one("SELECT count(*) n FROM memory_curation_metrics").n).toBe(2);
  } finally {f.store.close();}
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
