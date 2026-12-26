import { afterEach, beforeEach, expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import type { Decision } from "../src/inference.ts";
import { MemoryWorker, memoryTokens } from "../src/memory.ts";
import { Store, now, type Actor } from "../src/store.ts";

// These tests apply explicit synthetic claims to an in-memory graph and run
// lexical recall. No extraction, saved credentials or provider calls are used.
const agent_id = "lark", thread_id = "evening-chat", client_id = "journal";
const day = (n: number) => new Date(Date.UTC(2025, 3, n, 9)).toISOString();
const earlier = (time: string) => new Date(Date.parse(time) - 1).toISOString();
const audition = "How did I feel about my violin audition?";
const cleanup = "Do you remember how I felt about the river cleanup?";
let store: Store, actor: Actor, worker: MemoryWorker;

beforeEach(() => {
  store = new Store(":memory:");
  actor = store.authenticate(store.bootstrap("Community arts group").token);
  worker = new MemoryWorker(store);
  worker.memory.bind(actor, actor.id, agent_id);
});
afterEach(() => store.close());

type Entry = {
  author?: string;
  thread?: string;
  revision?: number;
  from?: string;
  until?: string;
  change?: Decision["change"];
};

function capture(event_id: string, date: number, content: string | null, options: Entry = {}) {
  const author_id = options.author ?? "alex";
  return worker.memory.event(actor, {
    agent_id, client_id, event_id, thread_id: options.thread ?? thread_id,
    role: author_id === "agent:" + agent_id ? "assistant" : "user", author_id,
    revision: options.revision ?? 1, operation: content === null ? "delete" : "upsert",
    occurred_at: day(date), observed_at: day(date), content, companion_curation:true,
  });
}

function save(event_id: string, date: number, content: string,
  claim: Pick<Decision, "kind" | "subject" | "predicate" | "object">, options: Entry = {}) {
  const { job_id } = capture(event_id, date, content, options);
  const event = store.one("SELECT * FROM memory_events WHERE job_id=?", job_id);
  const decision: Decision = {
    ...claim, scope: "agent:" + agent_id, object_entity: false,
    valid_from: options.from ?? day(date), valid_to: options.until ?? null,
    confidence: 0.9, importance: 0.8, evidence_event_ids: [event_id], change: options.change,
  };
  if (!companionEpisodeAllowed(decision, event)) throw new Error("Invalid synthetic episode " + event_id);
  const { memory } = worker;
  const scopes = memory.authorize(actor, agent_id, "write");
  const targets = (options.change?.target_ids ?? []).map(id => {
    const prior = store.one("SELECT * FROM memories WHERE id=?", id);
    return { ...prior, supports: memory.communicationSupport(prior) };
  });
  return store.transaction(() => {
    worker.validate([decision], event, scopes, targets);
    const id = worker.apply(event, decision, undefined, "disabled", memory.authorize(actor, agent_id));
    // A shared claim may predate this statement. Its approval becomes
    // visible at the successful job's completion, including that instant.
    const recorded = now();
    store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?", recorded, job_id);
    store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?", now(), event.id);
    return { id, recorded };
  });
}

function episode(event_id: string, date: number, content: string, options: Entry = {}) {
  return save(event_id, date, content, {
    kind: "episode", subject: "speaker", predicate: "shared_experience", object: content,
  }, options);
}

function ask(query: string, options: Record<string, unknown> = {}) {
  return worker.memory.recall(actor, {
    agent_id, thread_id, query, companion: true, valid_at: day(28), embedding_wait_ms: 0, ...options,
  });
}

async function observations(query: string, options: Record<string, unknown> = {}) {
  const { companion } = await ask(query, options);
  expect(companion?.reflection?.focus).toBe("reminiscence");
  return companion!.reflection!.observations;
}

test("a personal retrospective keeps mixed feelings and dates in the order they were shared", async () => {
  const after = episode("walking-home", 12, "I'm relieved about my violin audition.");
  const before = episode("in-the-wings", 9, "I'm excited and nervous about my violin audition.");
  episode("lesson", 13, "I'm sad about my violin lesson.");
  episode("reply", 14, "I'm proud of my violin audition.", { author: "agent:" + agent_id });

  const packet = await ask(audition, { response_format: "native-v1" });
  const moments = packet.companion?.reflection?.observations;
  expect(packet.companion?.reflection?.focus).toBe("reminiscence");
  expect(moments?.map(m => m.source.memory_id)).toEqual([before.id, after.id]);
  expect(moments?.[0]?.source).toMatchObject({
    role: "user", client_id, event_id: "in-the-wings", revision: 1, occurred_at: day(9),
  });
  expect(moments?.[0]?.signals.toSorted()).toEqual(["anxiety", "joy"]);
  expect(moments?.[1]?.signals).toEqual(["relief"]);
  expect(packet.companion?.response.milestones_included).toBe(true);
  expect(packet.agent_context).toMatch(/2025-04-09.*\bjoy\b.*2025-04-12.*\brelief\b/s);
  expect(packet.agent_context).toMatch(/tentative|partial|suggest/i);
  expect(packet.agent_context).not.toMatch(/memory_|in-the-wings|walking-home|sadness|pride|violin/i);
  expect(packet.context).toBe("");
  expect(packet.memories).toEqual([]);
  expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
  const short = await ask(audition, { token_budget: packet.tokens_used - 1 });
  expect(short.tokens_used).toBe(memoryTokens(short.agent_context!));
  expect(short.tokens_used).toBeLessThan(packet.tokens_used);
  expect(short.companion?.response.milestones_included).toBe(false);
  expect(short.agent_context).not.toMatch(/2025-04-|\b(?:joy|anxiety|relief)\b/);
  // A positive instruction to recall the feelings requires the evidence to fit too.
  expect(short.agent_context).not.toContain(packet.companion!.response.tone);
});

test("separate topics inside a single utterance keep their own feelings", async () => {
  episode("plans", 8, "I'm proud of the river cleanup. I'm anxious about the hospital visit.");
  const packet = await ask(cleanup);
  expect(packet.companion?.reflection?.observations.map(m => m.signals)).toEqual([["pride"]]);
  expect(JSON.stringify(packet)).not.toMatch(/\bhospital\b|\bvisit\b|I'm proud|I'm anxious/);
  expect(packet.agent_context).not.toContain("anxiety");
  expect((await observations("How did I feel about the hospital visit?")).map(m => m.signals)).toEqual([["anxiety"]]);
});

test("a shared first-person subject can introduce two distinct topics", async () => {
  episode("busy-day", 8, "I'm relieved about my driving test but nervous about my first recital.");
  const driving = await observations("How did I feel about my driving test?");
  const music = await observations("How did I feel about my first recital?");
  expect(driving.map(m => m.signals)).toEqual([["relief"]]);
  expect(music.map(m => m.signals)).toEqual([["anxiety"]]);
});

test("a nonspecific article can still identify a named event", async () => {
  episode("neighbors", 6, "I'm grateful for the river cleanup.");
  const moments = await observations("How did I feel about a river cleanup?");
  expect(moments.map(m => m.signals)).toEqual([["gratitude"]]);
});

test("a speaker's reaction to someone else's audition cannot stand in for their own audition", async () => {
  episode("sibling", 3, "I'm proud of my sister's violin audition.");
  expect(await observations(audition)).toEqual([]);
  const other = await observations("How did I feel about my sister's violin audition?");
  expect(other.map(m => m.signals)).toEqual([["pride"]]);
});

test("before and after distinguish what was expressed even without an exact event date", async () => {
  episode("practice", 4, "I'm anxious before my violin audition.");
  episode("results", 8, "I'm relieved after my violin audition.");
  const before = await observations("How did I feel before my violin audition?");
  const after = await observations("How did I feel after my violin audition?");
  expect(before.map(m => m.source.event_id)).toEqual(["practice"]);
  expect(after.map(m => m.source.event_id)).toEqual(["results"]);
  expect(await observations("How did I feel during my violin audition?")).toEqual([]);
});

test("a person can revisit a named moment they shared", async () => {
  episode("opening", 7, "I'm thrilled about my first pottery exhibition.");
  const moments = await observations("Do you remember what I shared about my first pottery exhibition?");
  expect(moments.map(m => m.signals)).toEqual([["joy"]]);
});

test("an older named moment stays discoverable beyond the recent experience limit", async () => {
  episode("opening", 1, "I'm thrilled about my first pottery exhibition.");
  for (let i = 2; i <= 70; i++)
    episode("class-" + i, i, "I'm proud of the work from pottery lesson " + i + ".");
  const { companion } = await ask("How did I feel about my first pottery exhibition?", { valid_at: day(71) });
  expect(companion?.grounding.window_full).toBe(true);
  expect(companion?.reflection?.observations.map(m => m.source.event_id)).toEqual(["opening"]);
});

test("a greeting, a task, a quotation, and a change of subject keep an earlier disclosure private", async () => {
  episode("opening", 7, "I'm thrilled about my first pottery exhibition.");
  for (const query of [
    "Hello!",
    "Write an invitation for my first pottery exhibition.",
    "What do you remember about my first pottery exhibition?",
    "How did my sister feel about my first pottery exhibition?",
    "Please translate “How did I feel about my first pottery exhibition?”",
    "How did I feel about my first pottery exhibition? Actually, let's change the subject.",
  ]) {
    const packet = await ask(query, { session_start: true });
    expect(packet.companion?.reflection?.focus, query).not.toBe("reminiscence");
    expect(packet.agent_context, query).not.toMatch(/2025-04-07|\bjoy\b|I'm thrilled/i);
    expect(packet.memories, query).toEqual([]);
  }
});

test("ordinary questions about what the person said preserve factual recall on the same topic", async () => {
  episode("trouble", 4, "I'm frustrated about my printer settings.");
  const profile = save("manual", 5, "My printer settings use the matte paper profile.", {
    kind: "assertion", subject: "Printer settings", predicate: "uses_profile", object: "matte paper",
  });
  for (const query of [
    "What did I tell you about my printer settings?",
    "Do you remember what I told you about my printer settings?",
  ]) {
    const baseline = await ask(query, { companion: false });
    expect(baseline.memories.map(m => m.id), query).toEqual([profile.id]);
    const packet = await ask(query);
    expect(packet.companion?.reflection?.focus, query).not.toBe("reminiscence");
    expect(packet.memories.map(m => m.id), query).toEqual([profile.id]);
    expect(packet.context, query).toBe(baseline.context);
    expect(packet.agent_context, query).toContain("matte paper");
    expect(packet.agent_context, query).not.toMatch(/frustrated|anger|2025-04-04/);
  }
});

test("an unknown detail cannot borrow a feeling from a similar episode or recent chat", async () => {
  episode("park", 7, "I'm grateful for the river cleanup.");
  episode("meeting", 9, "I'm upset about the building permit appeal.");
  const packet = await ask("How did I feel about the river cleanup permit appeal?", {
    recent_context: [{ role: "assistant", content: "You were excited about the river cleanup permit appeal." }],
  });
  expect(packet.companion?.reflection?.focus).toBe("reminiscence");
  expect(packet.companion?.reflection?.observations).toEqual([]);
  expect(packet.companion?.response.milestones_included).toBe(false);
  expect(packet.agent_context).not.toMatch(/2025-04-|gratitude|sadness|\bjoy\b|excited/i);
  expect(packet.agent_context).toMatch(/no |unknown|uncertain|insufficient|couldn.t|didn.t|unavailable/i);
});

test("an assistant's own reaction and a pending user message cannot answer a first-person question", async () => {
  episode("answer", 7, "I'm excited about the river cleanup.", { author: "agent:" + agent_id });
  capture("incoming", 8, "I'm relieved about the river cleanup.");
  const moments = await observations(cleanup, {
    recent_context: [{ role: "user", content: "I'm nervous about the river cleanup." }],
  });
  expect(moments).toEqual([]);
});

test("anonymous chat stays local, without borrowing an owner or claiming a verified speaker", async () => {
  episode("before-handoff", 2, "I'm sad about my violin audition.");
  episode("host", 3, "I'm nervous about my violin audition.", { thread: "host-chat" });
  const author = "mcp:user:unknown";
  episode("guest-one", 4, "I'm proud of my violin audition.", { author, thread: "guest-chat" });
  episode("guest-two", 5, "I'm relieved about my violin audition.", { author });
  const packet = await ask(audition);
  expect(packet.companion?.reflection?.observations.map(m => m.source.event_id)).toEqual(["guest-two"]);
  expect(packet.companion?.grounding.sources.map(m => m.event_id)).toEqual(["guest-two"]);
  expect(packet.agent_context).toMatch(/this (?:chat|conversation|thread)|unverified|anonymous/i);
  expect(packet.agent_context).not.toMatch(/alex|2025-04-0[234]|pride|anxiety|sadness/i);
  // Asking about a date before the guest arrived cannot turn that guest into the host.
  expect(await observations(audition, { valid_at: day(4) })).toEqual([]);
  expect((await observations(audition, { thread_id: "host-chat" })).map(m => m.source.event_id)).toEqual(["host"]);
  capture("guest-two", 5, null, { author, revision: 2 });
  expect(await observations(audition, { conversation_scope: "agent" })).toEqual([]);
});

test("source time, valid time and recorded time independently bound the retrospective", async () => {
  const { recorded } = episode("form", 5, "I'm nervous about my violin audition.", { from: day(3), until: day(9) });
  expect(await observations(audition, { valid_at: earlier(day(5)) })).toEqual([]);
  expect(await observations(audition, { valid_at: day(5), recorded_at: earlier(recorded) })).toEqual([]);
  expect(await observations(audition, { valid_at: day(5), recorded_at: recorded })).toHaveLength(1);
  expect(await observations(audition, { valid_at: earlier(day(9)) })).toHaveLength(1);
  expect(await observations(audition, { valid_at: day(9) })).toEqual([]);
});

test("a change of feeling closes the former state at the exact instant the new state begins", async () => {
  const original = episode("signup", 4, "I'm nervous about the river cleanup.");
  episode("orientation", 8, "I'm excited about the river cleanup.", {
    change: { type: "state_change", target_ids: [original.id] },
  });
  const before = await observations(cleanup, { valid_at: earlier(day(8)) });
  const after = await observations(cleanup, { valid_at: day(8) });
  expect(before.map(m => m.source.event_id)).toEqual(["signup"]);
  expect(after.map(m => m.source.event_id)).toEqual(["orientation"]);
});

test("a corrected attribution does not survive as a formerly true feeling", async () => {
  const original = episode("confusion", 4, "I'm worried about the river cleanup.");
  episode("clarification", 8, "I'm worried about the bridge closure.", {
    change: { type: "correction", target_ids: [original.id] },
  });
  expect(await observations(cleanup, { valid_at: day(6) })).toEqual([]);
  expect(await observations(cleanup)).toEqual([]);
  expect(await observations("How did I feel about the bridge closure?")).toHaveLength(1);
});

test("pending revisions, erasure, and revoked grants apply even to a past snapshot", async () => {
  const original = episode("diary", 7, "I'm grateful for the river cleanup.");
  const snapshot = { valid_at: day(8), recorded_at: original.recorded };
  expect(await observations(cleanup, snapshot)).toHaveLength(1);
  capture("diary", 7, "I'm proud of the river cleanup.", { revision: 2 });
  expect(await observations(cleanup, snapshot)).toEqual([]);
  expect(await observations(cleanup)).toEqual([]);
  const revised = episode("diary", 7, "I'm relieved about the river cleanup.", { revision: 3 });
  expect((await observations(cleanup))[0]?.source.revision).toBe(3);
  capture("diary", 7, null, { revision: 4 });
  expect(await observations(cleanup, { recorded_at: revised.recorded })).toEqual([]);
  store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope=? AND action='read'", actor.id, "agent:" + agent_id);
  await expect(ask(cleanup, snapshot)).rejects.toMatchObject({ code: "memory_grant_required" });
});

test("opt-out and tiny budgets keep private text out of the response", async () => {
  episode("arrival", 11, "I'm thrilled about the river cleanup.");
  const plain = await ask(cleanup, { companion: false });
  expect(plain.companion).toBeUndefined();
  expect(plain.context).toBe("");
  expect(plain.memories).toEqual([]);
  for (const token_budget of [0, 1]) {
    const packet = await ask(cleanup, { token_budget });
    expect(packet.agent_context).toBe("");
    expect(packet.tokens_used).toBe(0);
    expect(packet.companion?.response.milestones_included ?? false).toBe(false);
    expect(JSON.stringify(packet)).not.toContain("I'm thrilled");
  }
});
