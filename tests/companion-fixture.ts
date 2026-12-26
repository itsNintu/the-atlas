import { Store, now, type Actor } from "../src/store.ts";
import { Memory, MemoryWorker } from "../src/memory.ts";
import { type Decision, type MemoryInference } from "../src/inference.ts";

// Synthetic, explicitly authored evidence. These fixtures exercise the real
// storage/retrieval path without claiming that a model extracted any examples.
export const at = (day: number, hour = 12) => new Date(Date.UTC(2026, 0, day, hour)).toISOString();
export const offline: MemoryInference = {
  async curate() { throw new Error("Unexpected curation in deterministic fixture"); },
  async embed() { throw new Error("Unexpected embedding in lexical fixture"); },
};

export function companionFixture(path = ":memory:", inference = offline) {
  const store = new Store(path);
  const owner = store.bootstrap("Synthetic studio");
  const actor = store.authenticate(owner.token);
  const memory = new Memory(store, inference);
  const worker = new MemoryWorker(store, inference);
  memory.bind(actor, actor.id, "wren");
  const event = (event_id: string, content: string, when: string, options: Record<string, unknown> = {}, person: Actor = actor) =>
    memory.event(person, {
      client_id: "story", event_id, agent_id: "wren", thread_id: "home", revision: 1, operation: "upsert",
      role: "user", author_id: "alex", occurred_at: when, observed_at: when, content, companion_curation:true, ...options,
    });
  const seed = (eventId: string, when: string, content: string, claim: Partial<Decision> = {},
      options: Record<string, unknown> = {}, person: Actor = actor) => {
    const receipt = event(eventId, content, when, options, person);
    const e = store.one("SELECT e.* FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk WHERE j.id=?", receipt.job_id);
    // These authored scenarios include explicitly published assertions and
    // historical preference withdrawals. Give those witnesses the requested
    // audience directly. Normal companion intake always creates a private
    // control and the service worker cannot publish it.
    if (e.companion_curation===1 && (claim.scope==="user:alex" || claim.scope==="business:alex"))
      store.run("UPDATE memory_event_controls SET visibility='shared' WHERE event_pk=?",e.id);
    const decision: Decision = {
      kind: "episode", subject: "Speaker", predicate: "shared_experience", object: content,
      valid_from: when, valid_to: null, scope: "agent:" + e.agent_id, object_entity: false,
      importance: 0.6, confidence: 0.9, evidence_event_ids: [eventId], ...claim,
    };
    const id = store.transaction(()=>{
      const memoryId = worker.apply(e, decision, undefined, "disabled", memory.authorize(person, e.agent_id));
      const completed=now();
      store.run("UPDATE memory_jobs SET status='succeeded', completed_at=? WHERE id=?", completed, receipt.job_id);
      store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?", completed, e.id);
      worker.completeHandovers(e,completed);
      return memoryId;
    });
    return { id, e, receipt, decision };
  };
  const recall = (query = "Hello", when = at(20), extra: Record<string, unknown> = {}, person = actor) =>
    memory.recall(person, {agent_id: "wren", thread_id: "home", query, valid_at: when,
      companion: true, embedding_wait_ms: 0, ...extra});
  const state = async (...args: Parameters<typeof recall>) => {
    const packet = await recall(...args);
    if (!packet.companion) throw new Error("Missing companion in synthetic scenario");
    return packet.companion;
  };
  const remove = (eventId: string, revision = 2) => event(eventId, "", at(25), { operation: "delete", revision });
  return { store, owner, actor, memory, worker, event, seed, recall, state, remove };
}

export const assistant = { role: "assistant", author_id: "agent:wren" };
