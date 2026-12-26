import { expect, test } from "bun:test";
import { resetDerivedBrain } from "../src/derived-reset.ts";
import { recallFreshness } from "../src/memory-freshness.ts";
import { hash } from "../src/store.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

type Audience = "owner" | "guest";
const empty = { latest_accepted_at: null, latest_processed_at: null, pending_count: 0, capture_only_count: 0 };
const visitor = { author_id: "visitor" };

function fixture() {
  const f = companionFixture();
  const add = (day: number, who = {}, status = "pending", person = f.actor) => {
    const receipt = f.event("event-" + day, "I am here.", at(day), who, person);
    // Fix delivery and processing times independently of the wall clock.
    f.store.run("UPDATE memory_events SET accepted_at=?, processed_at=?, status=? WHERE job_id=?",
      at(day, 15), status === "processed" ? at(day, 16) : null, status, receipt.job_id);
  };
  const read = (audience?: Audience, thread?: string, valid = at(100), recorded = at(100), grants = ["agent:wren", "user:alex"]) =>
    recallFreshness(f.store, f.actor.workspace_id, "wren", grants, valid, recorded, thread, audience);
  return { ...f, add, read };
}

test("freshness hides other speakers' latest dates, processed work, pending and capture-only counts", () => {
  const f = fixture();
  try {
    f.add(1, {}, "processed");
    f.add(2);
    f.add(3, visitor, "processed");
    f.add(4, visitor);
    f.add(5, visitor, "captured");
    f.add(6, assistant, "processed");
    f.add(7, assistant);
    f.add(8, { role: "inter_agent", author_id: "agent:jay" }, "captured");
    expect(f.read("owner")).toEqual({ latest_accepted_at: at(2, 15), latest_processed_at: at(1, 16), pending_count: 1, capture_only_count: 0 });
    expect(f.read("guest", "home")).toEqual({ latest_accepted_at: at(5, 15), latest_processed_at: at(3, 16), pending_count: 1, capture_only_count: 1 });
    expect(f.read(undefined, "home")).toEqual({ latest_accepted_at: at(8, 15), latest_processed_at: at(6, 16), pending_count: 3, capture_only_count: 2 });
    expect(f.read("guest")).toEqual(empty);
    expect(f.read("guest", "home", at(100), at(100), [])).toEqual(empty);
    expect(f.read("owner", "elsewhere")).toEqual(empty);
  } finally { f.store.close(); }
});

test("a marked reply narrows itself while a speaker upsert restricts replies throughout the conversation", () => {
  const f = fixture();
  try {
    f.add(1, assistant, "processed");
    f.add(2, { ...assistant, metadata: { conversation_audience: "agent" } });
    f.add(3, { ...assistant, metadata: { conversation_audience: "thread" } }, "captured");
    f.add(4, { role: "inter_agent", author_id: "agent:jay", metadata: { conversation_audience: "thread" } });
    f.add(5, { role: "inter_agent", author_id: "agent:jay", metadata: { conversation_audience: "agent" } }, "captured");
    expect(f.read("owner")).toEqual({ latest_accepted_at: at(5, 15), latest_processed_at: at(1, 16), pending_count: 1, capture_only_count: 1 });
    expect(f.read("guest", "home")).toEqual({ latest_accepted_at: at(4, 15), latest_processed_at: null, pending_count: 1, capture_only_count: 1 });
    f.add(6, visitor);
    f.event("event-6", "", at(7), { ...visitor, operation: "delete", revision: 2 });
    expect(f.read("owner")).toEqual(empty);
    expect(f.read("owner", "home", at(2), at(2))).toEqual(empty);
    resetDerivedBrain(f.store, "RESET_DERIVED_BRAIN");
    expect(f.read("guest", "home")).toEqual(empty);
    f.add(8, assistant);
    expect(f.read("owner")).toEqual(empty);
    expect(f.read("guest", "home").pending_count).toBe(1);
  } finally { f.store.close(); }
});

test("a large guest batch with identical timestamps preserves earlier eligible replies and owner-only heads", () => {
  const f = fixture();
  try {
    f.add(1, {}, "processed");
    f.add(2, assistant, "processed");
    for (let i = 3; i < 2100; i++) f.add(i, { ...visitor, thread_id: "away" }, "processed");
    f.store.run("UPDATE memory_events SET accepted_at=?, processed_at=? WHERE thread_id='away'", at(3, 15), at(3, 16));
    expect(f.read("owner")).toEqual({ ...empty, latest_accepted_at: at(2, 15), latest_processed_at: at(2, 16) });
    // The original reply is now in a mixed conversation. The owner's own
    // user message remains eligible even without a shared-scope grant.
    f.add(2101, visitor);
    expect(f.read("owner", undefined, at(4), at(4), ["agent:wren"])).toEqual({
      ...empty, latest_accepted_at: at(1, 15), latest_processed_at: at(1, 16),
    });
  } finally { f.store.close(); }
});

for (const mixed of [false,true])
test("indexed owner and guest freshness matches independent current-head aggregation across dates and grants, mixed privacy="+mixed, () => {
  const f = fixture();
  try {
    f.memory.provision(f.actor, { agent_id: "jay", name: "Another bird", token_hash: hash("synthetic-jay") });
    const jay = f.store.authenticate("synthetic-jay");
    const elsewhere = f.store.authenticate(f.store.bootstrap("Other studio").token);
    f.memory.bind(elsewhere, elsewhere.id, "wren");
    const participants = [{}, visitor, assistant, { role: "inter_agent", author_id: "agent:lark" }];
    for (let day = 1; day <= 90; day++) {
      const person = day % 7 === 0 ? elsewhere : day % 5 === 0 ? jay : f.actor;
      const index = day % participants.length;
      f.add(day, {
        ...participants[index], agent_id: person === jay ? "jay" : "wren",
        companion_curation:mixed && day%8===0,
        thread_id: index < 2 ? ["home", "away"][index] : ["home", "away", "replies"][day % 3],
        metadata: { conversation_audience: [undefined, "thread", "agent"][Math.floor(day / 4) % 3] },
      }, ["pending", "captured", "processed"][day % 3], person);
    }
    const all = f.store.all("SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.workspace_id=?", f.actor.workspace_id);
    for (const audience of ["owner", "guest"] as const) {
      for (const thread of [undefined, "home", "away", "replies"]) {
        if (audience === "guest" && !thread) continue;
        for (const grants of [["agent:wren"], ["agent:wren", "user:alex"], ...(thread ? [] : [["user:alex"], []])]) {
          const visible = all.filter(e => {
            const own = e.agent_id === "wren" && grants.includes("agent:wren");
            const shared = !e.companion_curation && e.role === "user" && e.author_id === "alex" && grants.includes("user:alex");
            if (thread ? (!own || e.thread_id !== thread) : (!own && !shared)) return false;
            const wantsOwner = audience === "owner";
            if (e.role === "user") return (e.author_id === "alex") === wantsOwner;
            const marker = JSON.parse(e.metadata_json).conversation_audience;
            if (marker === (wantsOwner ? "thread" : "agent")) return false;
            // This fixture assigns strictly increasing intake times.
            if (!wantsOwner && !marker && !all.some(x => x.agent_id === e.agent_id && x.thread_id === e.thread_id &&
              x.role === "user" && x.author_id !== "alex" && x.accepted_at < e.accepted_at)) return false;
            return !all.some(x => x.agent_id === e.agent_id && x.thread_id === e.thread_id && x.role === "user" &&
              (x.author_id === "alex") !== wantsOwner);
          });
          for (const valid of [at(1), at(51), at(100)]) for (const recorded of [at(3), at(68, 15), at(100)]) {
            const count = (status: string) => visible.filter(e => e.accepted_at <= recorded && e.occurred_at <= valid && e.status === status).length;
            const latest = (field: string) => visible.map(e => e[field]).filter(Boolean).sort().at(-1) ?? null;
            expect(f.read(audience, thread, valid, recorded, grants)).toEqual({
              latest_accepted_at: latest("accepted_at"), latest_processed_at: latest("processed_at"),
              pending_count: count("pending"), capture_only_count: count("captured"),
            });
          }
        }
      }
    }
  } finally { f.store.close(); }
});
