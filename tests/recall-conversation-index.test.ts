import { expect, test } from "bun:test";
import { indexedCandidates, type Audience } from "../src/memory-index.ts";
import { hash } from "../src/store.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const visitor = { author_id: "mcp:user:unknown" };
const guest = { agent: "wren", thread: "workshop", guest: true };
const byThread = { ...guest, guest: false };
type Fixture = ReturnType<typeof companionFixture>;

// Deliberately identical coordinates force the vector ranking to choose by
// importance. These are index fixtures, without an extraction or embed call.
function add(f: Fixture, id: string, thread_id: string, speaker: Record<string, unknown>,
  priority = 1, scope = "agent:wren", actor = f.actor) {
  const subject = "Compass case", object = (priority < 1 ? "under the weathered wood floor beside the old bench in " : "") + "locker " + id;
  const row = f.seed(id, at(1), subject + " is in " + object, {
    kind: "assertion", predicate: "kept_in", subject, object, scope, importance: priority,
  }, { thread_id, ...speaker }, actor);
  f.store.run("UPDATE memories SET embedding_json=?,embedding_model=? WHERE id=?", "[1,0]", "coordinates", row.id);
  return row.id;
}

function candidates(f: Fixture, audience?: Audience, k = 96) {
  const search = (query: string, expansion = "", vector?: number[]) =>
    indexedCandidates(f.store, f.actor.workspace_id, ["agent:wren"], query, vector, "coordinates",
      k, ["shared_experience"], expansion, audience).map(row => row.id);
  return [
    search("compass"),
    search("unknown", "compass"),
    search("", "", [1,0]),
    search("case", "locker", [1,0]),
  ];
}

for (const mode of ["guest", "owner", "long guest"] as const) {
  test(mode + " lookup admits local sources before lexical, expansion and vector limits", () => {
    const f = companionFixture();
    try {
      const owner = mode === "owner";
      const other = f.store.authenticate(f.store.bootstrap("Independent workshop").token);
      f.memory.bind(other, other.id, "wren");
      f.store.transaction(() => {
        for (let i = 0; i < 180; i++)
          add(f, "foreign-" + i, "another", owner ? visitor : {});
        // Same thread label and agent in a different workspace, and same
        // workspace but an excluded scope, must not expand eligibility.
        add(f, "elsewhere", guest.thread, owner ? {} : visitor, 1, "agent:wren", other);
        add(f, "other-scope", guest.thread, owner ? {} : visitor, 1, "business:alex");
        if (mode === "long guest") {
          for (let i = 0; i < 270; i++)
            add(f, "prior-owner-" + i, guest.thread, {});
        }
      });
      const wanted = add(f, "local", guest.thread, owner ? {} : visitor, 0.2);
      for (const results of candidates(f)) {
        expect(results.length).toBeGreaterThanOrEqual(96);
        expect(results).not.toContain(wanted);
      }
      for (const k of [1, 8, 96])
        for (const results of candidates(f, owner ? "owner" : guest, k))
          expect(results).toEqual([wanted]);
    } finally { f.store.close(); }
  });
}

test("assistant-only visitor messages keep their audience even before a person speaks", () => {
  const f = companionFixture();
  try {
    const ours = add(f, "private", guest.thread, { ...assistant, metadata: { conversation_audience: "agent" } });
    const theirs = add(f, "anonymous", guest.thread, { ...assistant, metadata: { conversation_audience: "thread" } });
    const check = (audience: Audience, wanted: string[]) => {
      for (const results of candidates(f, audience))
        expect([...results].sort()).toEqual([...wanted].sort());
    };
    check("owner", [ours]);
    check(guest, [theirs]);
    check(byThread, [ours, theirs]);
    const first = add(f, "speaker", guest.thread, visitor);
    check("owner", []);
    check(guest, [first, theirs]);
    const second = add(f, "householder", guest.thread, {});
    const reply = add(f, "legacy", guest.thread, assistant);
    const relay = add(f, "relay", guest.thread, { role: "inter_agent", author_id: "agent:swift" });
    check(guest, [first]);
    check("owner", [second]);
    check(byThread, [ours, theirs, first, second, reply, relay]);
    f.event("householder", "", at(2), { thread_id: guest.thread, revision: 2, operation: "delete" });
    check(guest, [first]);
    check("owner", []);
  } finally { f.store.close(); }
});

test("a thread lookup matches the requested agent even for shared scope and repeated labels", () => {
  const f = companionFixture();
  try {
    const scope = "user:alex";
    const local = add(f, "local", guest.thread, {}, 0.3, scope);
    const token = crypto.randomUUID();
    f.memory.provision(f.actor, { agent_id: "swift", name: "Another bird", token_hash: hash(token) });
    const other = f.store.authenticate(token);
    const adjacent = add(f, "adjacent", guest.thread, { agent_id: "swift" }, 1, scope, other);
    const wrongThread = add(f, "different", "another", {}, 1, scope);
    for (const audience of [byThread, { ...byThread, agent: "swift" }]) {
      const rows = indexedCandidates(f.store, f.actor.workspace_id, [scope], "compass", [1,0],
        "coordinates", 1, [], "case", audience);
      expect(rows.map(row => row.id)).toEqual(audience === byThread ? [local] : [adjacent]);
      expect(rows.map(row => row.id)).not.toContain(wrongThread);
    }
  } finally { f.store.close(); }
});

test("short and long histories rank the same eligible sources, even with pending messages", () => {
  const f = companionFixture();
  try {
    const eligible = new Map<Audience, string[]>([["owner", []], [guest, []], [byThread, []]]);
    f.store.transaction(() => {
      f.event("first-visitor","I dropped by the workshop.",at(1),{...visitor,thread_id:guest.thread});
      for (let i = 0; i < 64; i++) {
        const local = i % 4 < 2;
        const speaker = local ? (i % 2 ? visitor : assistant) : (i % 2 ? assistant : {});
        const id = add(f, "item-" + i, local ? guest.thread : "home", speaker, (1 + i % 5)/5);
        eligible.get(local ? guest : "owner")!.push(id);
        if (local) eligible.get(byThread)!.push(id);
      }
    });
    const read = () => [...eligible].map(([audience, allowed]) => {
      const all = candidates(f, audience);
      for (const items of all)
        expect(items.toSorted()).toEqual(allowed.toSorted());
      return [1, 4, 16, 32].map(k => candidates(f, audience, k));
    });
    const before = read();
    f.store.transaction(() => {
      for (let i = 0; i < 260; i++) f.event("pending-" + i, "Where is the compass?", at(2),
        { ...visitor, thread_id: guest.thread });
    });
    expect(read()).toEqual(before);
  } finally { f.store.close(); }
});
