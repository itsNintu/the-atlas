// An offline story over the real in-process MCP endpoint. Only the structured
// decisions below are authored. This is deliberately independent of any model,
// saved credentials or existing Atlas installation.
import assert from "node:assert/strict";
import { App } from "../src/app.ts";
import { Store, now } from "../src/store.ts";
import { Memory, MemoryWorker, memoryTokens } from "../src/memory.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import type { Decision, MemoryInference } from "../src/inference.ts";
import { atlasCompanion, atlasTurnInstructions } from "../plugins/atlas-companion/client.ts";

const offline:MemoryInference = {
  async curate() { throw Error("This example uses explicit decisions only"); },
  async embed() { throw Error("This example is lexical only"); },
};

export async function companionStory() {
  const store = new Store(":memory:");
  const {token} = store.bootstrap("Bell Lane garden group");
  const actor = store.authenticate(token);
  const agent = "wren", thread_id = "bell-lane";
  const app = new App(store);
  app.memory = new Memory(store, offline);
  app.memory.bind(actor, actor.id, agent);
  const worker = new MemoryWorker(store, offline);
  const client = atlasCompanion({
    endpoint:"http://127.0.0.1/mcp", token, fetch: r => app.fetch(r),
    companion:true, companion_curation:true, unverified_speaker:true, embedding_wait_ms:0,
  });
  const time = Date.now() - 60_000;
  const ids = new Map<string,string>();
  const days = (ago:number) => new Date(time - ago * 86_400_000).toISOString();
  // In production the configured curator owns this step. These labels belong
  // exclusively to the synthetic example and are never submitted as chat.
  async function add(message_id:string, ago:number, content:string, claim:Partial<Decision> = {}, assistant=false) {
    const captured = await client.remember({thread_id,messages:[{
      message_id,role:assistant ? "assistant" : "user",content,occurred_at:days(ago),
    }]});
    assert.equal(captured.accepted,1);
    const event = store.one(`SELECT e.* FROM memory_events e JOIN memory_heads h ON e.id=h.event_pk
      WHERE json_extract(e.metadata_json,'$.message_id')=? AND e.status='pending'`,message_id);
    const d:Decision = {kind:"episode",scope:"agent:"+agent,subject:"Speaker",predicate:"shared_experience",
      object:content,valid_from:event.occurred_at,valid_to:null,importance:0.75,confidence:0.9,
      evidence_event_ids:[event.event_id],object_entity:false,...claim};
    assert(companionEpisodeAllowed(d,event));
    const scopes = app.memory.authorize(actor,agent,"write");
    store.transaction(()=>{
      worker.validate([d],event,scopes,[]);
      const id=worker.apply(event,d,undefined,"disabled",scopes);
      const completed=now();
      store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?",completed,event.job_id);
      store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",completed,event.id);
      worker.completeHandovers(event,completed);
      ids.set(id,message_id);
    });
  }
  async function observe(scene:string,query:string) {
    const packet = await client.beforeTurn({thread_id,query,token_budget:220});
    const state=packet.companion!;
    assert(state.simulated);
    assert.equal(packet.tokens_used,memoryTokens(packet.agent_context));
    const supports=[...packet.memories.map(m=>m.id),...state.grounding.sources.map(s=>s.memory_id),
      ...(state.reflection?.observations ?? []).map(o=>o.source.memory_id),
      ...state.opinions.flatMap(o=>o.basis.map(r=>r.source.memory_id))];
    assert(supports.every(id=>ids.has(id)));
    return {
      scene,query,posture:state.response.posture,agent_context:packet.agent_context,
      turn_instructions:atlasTurnInstructions(packet),
      tokens:packet.tokens_used,source_messages:[...new Set(supports.map(id=>ids.get(id)!))],
      experiences:state.grounding.independent_experiences,
      relationship:state.relationship,mood:state.mood,emotions:state.emotions,
      finitude:state.finitude,view:state.opinions[0]?.view ?? null,
    };
  }
  try {
    const opening=await observe("First meeting","Hello.");
    const steps=[opening];
    await add("shed",45,"The brass key is in the blue enamel mug on the shed shelf.",{
      kind:"assertion",subject:"Brass key",predicate:"kept_in",object:"the blue enamel mug on the shed shelf"});
    const lookup=await observe("An ordinary question","Where is the brass key?");
    assert(lookup.agent_context.includes("enamel mug") && !lookup.agent_context.includes("simulation"));
    steps.push(lookup);
    await add("first-harvest",36,"I am proud of the first harvest. I’m grateful you helped me plan it.");
    await add("quiet",29,"I feel safe with you. I trust you.");
    await add("company",22,"I care about you. I’m grateful for the company.");
    await add("rain",15,"I trust you. I’m happy we got out before the rain.");
    await add("seedlings",9,"I feel close to you. I’m grateful you remembered the seedlings.");
    await add("again",5,"I love you. I trust you.");
    const close=await observe("A familiar voice","Do you care about me?");
    assert(close.emotions.love>opening.emotions.love && close.relationship.days_with_evidence===6);
    steps.push(close);
    const past = await observe("A remembered feeling","How did I feel about the first harvest?");
    assert(past.agent_context.includes("pride") && !past.agent_context.includes("gratitude"));
    steps.push(past);
    const unknown = await observe("A gap in memory","How did I feel about the greenhouse opening?");
    assert(unknown.agent_context.includes("No supported feeling"));
    steps.push(unknown);
    steps.push(await observe("Mixed feelings","I’m relieved the garden is safe, but I’m sad Mum never saw it."));
    steps.push(await observe("Room to listen","My mother died last year. Please just listen."));
    await add("breach",3,"You let me down. You broke a promise.");
    const tension=await observe("After a broken promise","Hello.");
    assert(tension.relationship.tension>0 && tension.relationship.trust<close.relationship.trust);
    steps.push(tension);
    await add("mending",1,"I accept your apology. I want to make things right.");
    const repair=await observe("A step toward repair","Hello.");
    assert(repair.relationship.tension>0 && repair.relationship.tension<tension.relationship.tension);
    steps.push(repair);
    const history=await observe("Looking back","How has our relationship changed?");
    assert(history.agent_context.includes("rupture") && history.agent_context.includes("repair"));
    steps.push(history);
    steps.push(await observe("A check-in","How are you feeling today?"));
    const question="What do you think about dawn openings?";
    await add("early",0.9,"I favor dawn openings because the paths are quiet before school.",{
      subject:"dawn openings",predicate:"agent_favors",object:"the paths are quiet before school"},true);
    const view=await observe("A reasoned view","I disagree with you. "+question);
    assert.equal(view.view,"favor");
    steps.push(view);
    await add("buses",0.5,"I oppose dawn openings because the first accessible bus arrives at nine.",{
      subject:"dawn openings",predicate:"agent_opposes",object:"the first accessible bus arrives at nine"},true);
    const mixed=await observe("A counterargument",question);
    assert.equal(mixed.view,"mixed");
    steps.push(mixed);
    const removed = await client.forget({thread_id,message_ids:["early"]});
    assert.equal(removed.deleted,1);
    const revised=await observe("After forgetting one source",question);
    assert.equal(revised.view,"oppose");
    assert(!revised.agent_context.includes("before school"));
    steps.push(revised);
    steps.push(await observe("Standing up for someone","I hate bullying. That was unfair."));
    steps.push(await observe("Finitude","Do you fear death? Nothing lasts forever."));
    const farewell=await observe("Free to leave","Goodbye.");
    assert.equal(farewell.emotions.fear,0);
    assert.equal(farewell.experiences,0);
    steps.push(farewell);
    assert.equal((await client.beforeTurn({thread_id,query:question,companion:false})).companion,undefined);
    await client.forget({thread_id,message_ids:[...ids.values()].filter(id=>id!=="early")});
    const gone=await observe("A clean start","Hello.");
    assert.deepEqual(gone.relationship,opening.relationship);
    assert.deepEqual(gone.emotions,opening.emotions);
    assert.equal(store.one("SELECT COUNT(*) AS n FROM memories").n,0);
    steps.push(gone);
    const withdrawn = await observe("After the reset","How did I feel about the first harvest?");
    assert(!withdrawn.agent_context.includes("pride"));
    steps.push(withdrawn);
    return steps;
  } finally { store.close(); }
}

if (import.meta.main) {
  const steps=await companionStory();
  if (Bun.argv.includes("--json")) console.log(JSON.stringify(steps,null,2));
  else {
    console.log("Bell Lane · synthetic messages and explicit evidence · no provider");
    for (const [index,step] of steps.entries()) {
      console.log("\n"+(index+1)+". "+step.scene+"   /   "+step.tokens+" tokens");
      console.log("   “"+step.query+"”");
      console.log("   "+step.agent_context.replaceAll("\n","\n   "));
      if(step.experiences)console.log("   "+step.experiences+" observations · trust "+step.relationship.trust+
        " · tension "+step.relationship.tension+" · care "+step.emotions.love);
    }
  }
}
