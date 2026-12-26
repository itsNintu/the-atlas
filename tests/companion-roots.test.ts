import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Memory } from "../src/memory.ts";
import { Store } from "../src/store.ts";
import { assistant, at, companionFixture, offline } from "./companion-fixture.ts";

// Each message introduces a new root and may also cite earlier ones. These
// indices define the test history independently of the SQLite ownership rows.
const parents: number[][] = [
  [], [], [], [], [0], [0], [1], [2], [3],
  [4, 5], [5, 6], [6, 7], [8], [9, 10], [10, 11], [13], [14], [15, 16],
  [12, 17], [18, 9], [19], [20, 18], [21], [22, 19],
];
const message = (i: number) => "letter-" + i;
const root = (i: number) => "source-" + i;

function survivingHistory(removed: number) {
  // Withdrawal follows directed dependence, while counting independent
  // experiences joins surviving messages in either direction.
  const depends = (i: number): boolean => i === removed || parents[i].some(depends);
  const survivors = [...parents.keys()].filter(i => !depends(i));
  const visited = new Set<number>();
  const visit = (i: number) => {
    if (visited.has(i)) return;
    visited.add(i);
    for (const j of survivors) if (parents[i].includes(j) || parents[j].includes(i)) visit(j);
  };
  const originals = survivors.filter(i => {
    if (visited.has(i)) return false;
    visit(i);
    return true;
  });
  return { survivors, originals };
}

for (const change of ["edit", "delete"]) {
  test(`every ${change} in a branching retelling history agrees with independent reachability`, async () => {
    for (const source of parents.keys()) {
      const f = companionFixture();
      try {
        const initial = parents.map((links, i) =>
          f.seed(message(i), at(i + 1), "I trust you.", {}, {
            evidence_root_ids: [i, ...links].map(root), thread_id: "conversation-" + (i % 5),
          }));
        const { survivors, originals } = survivingHistory(source);
        const live = survivors.map(i => initial[i].id);
        const experiences = originals.map(i => initial[i].id);
        if (change === "delete") f.remove(message(source));
        else {
          const fresh = f.seed(message(source), at(25), "I am grateful.", {}, {
            revision: 2, evidence_root_ids: ["replacement"],
          });
          live.push(fresh.id);
          experiences.push(fresh.id);
        }
        const label = change + " " + message(source);
        const ids = (sql: string) => f.store.all(sql).map(r => r.id).sort();
        live.sort();
        expect(ids("SELECT id FROM memories"), label).toEqual(live);
        expect(ids("SELECT memory_id AS id FROM memory_supports"), label).toEqual(live);
        expect(ids("SELECT memory_id AS id FROM memory_versions WHERE snapshot_json IS NOT NULL"), label).toEqual(live);
        expect(ids("SELECT root_id AS id FROM memory_roots WHERE forgotten_at IS NOT NULL"), label)
          .toEqual([...parents.keys()].filter(i => !survivors.includes(i)).map(root).sort());
        expect(ids(`SELECT e.event_id AS id FROM memory_events e JOIN memory_jobs j ON j.event_pk=e.id
          WHERE e.status='forgotten' AND e.content IS NULL AND e.metadata_json IS NULL AND j.status='cancelled'`), label)
          .toEqual([...parents.keys()].filter(i => i !== source && !survivors.includes(i)).map(message).sort());
        const { grounding } = await f.state("Hello", at(26));
        expect(grounding.independent_experiences, label).toBe(experiences.length);
        expect(grounding.sources.map(s => s.memory_id), label).toEqual(experiences);
        expect(f.store.all("PRAGMA foreign_key_check"), label).toEqual([]);
      } finally { f.store.close(); }
    }
  });
}

test("late mixed roots stay withdrawn while independent support, new evidence and a second workspace survive", async () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Second synthetic studio").token);
    f.memory.bind(other, other.id, "wren");
    const original = f.seed("letter", at(1), "I trust you.", {}, { evidence_root_ids: ["first"] });
    const independent = f.seed("separate", at(1), "I trust you.", {}, { evidence_root_ids: ["second"] });
    expect(independent.id).toBe(original.id);
    f.seed("both", at(2), "I trust you.", {}, { evidence_root_ids: ["first", "second", "third"] });
    f.seed("reply", at(3), "I am grateful.", {}, { ...assistant, causal_parent_ids: ["both", "story:both"] });
    const remote = f.seed("letter", at(1), "I am proud.", {}, { evidence_root_ids: ["first"] }, other);
    f.seed("both", at(2), "I am proud.", {}, { evidence_root_ids: ["first", "second", "third"] }, other);
    const remoteState = await f.state("Hello", at(20), {}, other);
    expect(remoteState.grounding.sources.map(s => s.memory_id)).toEqual([remote.id]);
    f.remove("letter");
    expect(f.memory.support({ id: original.id }).map(s => s.event_id)).toEqual(["separate"]);
    expect((await f.state()).grounding.sources.map(s => s.event_id)).toEqual(["separate"]);
    const late = (id: string, roots: string[]) =>
      f.event(id, "I trust you.", at(26), { evidence_root_ids: roots }).job_id;
    expect(late("late", ["third", "fourth", "second"])).toBeNull();
    expect(late("later", ["fourth", "fifth"])).toBeNull();
    expect(late("last", ["fifth"])).toBeNull();
    expect(late("still-live", ["second"])).toBeTruthy();
    expect(f.store.all(`SELECT status,content,metadata_json FROM memory_events
      WHERE event_id IN ('late','later','last')`)).toEqual(Array(3).fill({
      status: "forgotten", content: null, metadata_json: null,
    }));
    // Withdrawal of a parent retires the dependent identity too. New
    // speech needs a fresh identity even when the client changed its roots.
    expect(f.event("both", "I am grateful.", at(27), { revision: 2, evidence_root_ids: ["fresh"] }))
      .toMatchObject({status:"stale",job_id:null});
    const fresh = f.seed("new", at(27), "I am grateful.", {}, { evidence_root_ids: ["fresh"] });
    expect((await f.state("Hello", at(28))).grounding.sources.map(s => s.memory_id))
      .toEqual([independent.id, fresh.id]);
    expect(late("old-copy", ["third"])).toBeNull();
    expect(await f.state("Hello", at(20), {}, other)).toEqual(remoteState);
    expect(f.store.all("SELECT forgotten_at FROM memory_roots WHERE workspace_id=?", other.workspace_id))
      .toEqual(Array(3).fill({ forgotten_at: null }));
  } finally { f.store.close(); }
});

test("an edit citing its own descendant cannot restore a circular chain of evidence", async () => {
  const f = companionFixture();
  try {
    f.seed("first", at(1), "I trust you.", {}, { evidence_root_ids: ["a"] });
    f.seed("second", at(2), "I trust you.", {}, { evidence_root_ids: ["a", "b"] });
    const edit = f.event("first", "I trust you.", at(3), { revision: 2, evidence_root_ids: ["a", "b"] });
    expect(edit.job_id).toBeNull();
    // The owners of a and b now each reference both roots. A second
    // withdrawal must terminate and leave both roots closed.
    f.remove("second");
    expect(f.store.all("SELECT root_id FROM memory_roots WHERE forgotten_at IS NULL")).toEqual([]);
    expect(f.store.all("SELECT id FROM memories")).toEqual([]);
    expect((await f.state()).grounding.sources).toEqual([]);
    expect(f.store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally { f.store.close(); }
});

test("new default identities stay independent of other clients' bare IDs and qualified references take precedence", async () => {
  const f = companionFixture();
  try {
    f.seed("story:parent", at(1), "I am grateful.", {}, { client_id: "other" });
    const parent = f.seed("parent", at(2), "I trust you.");
    const child = f.seed("child", at(3), "I trust you.", {}, { evidence_root_ids: ["story:parent"] });
    for (const item of [parent, child])
      expect(f.memory.support({ id: item.id })[0].evidence_root_ids).toEqual(["story:parent"]);
    f.event("story:parent", "", at(4), { client_id: "other", operation: "delete", revision: 2 });
    expect((await f.state()).grounding.sources.map(s => s.memory_id)).toEqual([parent.id]);
    expect(f.memory.support({ id: child.id })).toHaveLength(1);
    f.remove("parent");
    expect(f.memory.support({ id: child.id })).toEqual([]);
  } finally { f.store.close(); }
});

test("a direct revision inherits its custom roots, closes earlier retellings and can support new ones", async () => {
  const f = companionFixture();
  try {
    const custom = ["envelope", "postmark"];
    f.seed("parent", at(1), "I trust you.", {}, { evidence_root_ids: custom });
    const first = f.seed("retelling", at(2), "I trust you.", {}, { evidence_root_ids: ["story:parent"] });
    const edited = f.seed("parent", at(3), "I am grateful.", {}, { revision: 2 });
    expect(f.memory.support({ id: first.id })).toEqual([]);
    expect(f.memory.support({ id: edited.id })[0].evidence_root_ids).toEqual(custom);
    const again = f.seed("newer", at(4), "I am grateful.", {}, { evidence_root_ids: ["parent"] });
    expect(f.memory.support({ id: again.id })[0].evidence_root_ids).toEqual(custom);
    expect((await f.state()).grounding.sources.map(s => s.revision)).toEqual([2]);
    f.remove("parent", 3);
    for (const id of custom)
      expect(f.event("late-" + id, "I am grateful.", at(26), { evidence_root_ids: [id] }).job_id).toBeNull();
    expect((await f.state()).grounding.sources).toEqual([]);
  } finally { f.store.close(); }
});

for (const parent of ["future", "story:future"]) {
  test(`a late parent (${parent}) withdraws previously processed, partially digested and pending replies`, async () => {
    const f = companionFixture();
    try {
      const reply = { ...assistant, causal_parent_ids: [parent], thread_id: "reply" };
      f.seed("early", at(2), "I am grateful.", {}, reply);
      const partial = f.event("partial", "You enjoy lavender walks.", at(3), reply);
      f.event("pending", "Those walks sound lovely.", at(4), {
        ...reply, role: "inter_agent", author_id: "agent:finch",
      });
      const source = f.seed("future", at(1), "I am grateful for our lavender walks.");
      // Exercise the second root resolution at digestion time, between
      // capture and final completion, with an explicitly authored assertion.
      const e = f.store.one("SELECT * FROM memory_events WHERE job_id=?", partial.job_id);
      const id = f.worker.apply(e, {
        ...source.decision, kind: "assertion", subject: "Alex", predicate: "enjoys", object: "lavender walks",
        valid_from: at(3), evidence_event_ids: ["partial"],
      }, undefined, "disabled", f.memory.authorize(f.actor, "wren"));
      expect(f.memory.support({ id })[0].evidence_root_ids).toEqual(["story:future"]);
      f.remove("future");
      expect(f.store.all(`SELECT e.status,e.content,j.status AS job FROM memory_events e
        JOIN memory_jobs j ON j.event_pk=e.id WHERE e.thread_id='reply'`))
        .toEqual(Array(3).fill({ status: "forgotten", content: null, job: "cancelled" }));
      expect(f.store.all("SELECT id FROM memories")).toEqual([]);
      const result = await f.recall("lavender walks");
      expect(result.context).toBe("");
      expect(result.companion?.grounding.sources).toEqual([]);
      expect(f.event("late", "I am grateful.", at(26), reply).job_id).toBeNull();
    } finally { f.store.close(); }
  });

  test(`deleting a reply sent before its parent (${parent}) preserves the parent's independent evidence`, async () => {
    const f = companionFixture();
    try {
      f.seed("reply", at(2), "I am grateful.", {}, { ...assistant, causal_parent_ids: [parent] });
      const original = f.seed("future", at(1), "I trust you.");
      const { grounding } = await f.state();
      expect(grounding.independent_experiences).toBe(1);
      expect(grounding.sources.map(s => s.memory_id)).toEqual([original.id]);
      f.remove("reply");
      expect((await f.state()).grounding.sources.map(s => s.memory_id)).toEqual([original.id]);
      expect(f.event("another", "I am grateful.", at(26), { ...assistant, causal_parent_ids: [parent] }).job_id).toBeTruthy();
    } finally { f.store.close(); }
  });

  test(`a reply edited without new roots still depends on its late parent (${parent})`, async () => {
    const f = companionFixture();
    try {
      f.seed("reply", at(2), "I am grateful.", {}, { ...assistant, causal_parent_ids: [parent] });
      f.seed("future", at(1), "I trust you.");
      const edit = f.seed("reply", at(3), "I am proud.", {}, { ...assistant, revision: 2 });
      f.remove("future");
      expect(f.memory.support({ id: edit.id })).toEqual([]);
      expect(f.store.one("SELECT status,content FROM memory_events WHERE id=?", edit.e.id))
        .toEqual({ status: "forgotten", content: null });
      expect((await f.state()).grounding.sources).toEqual([]);
    } finally { f.store.close(); }
  });

  test(`a deleted reply cannot reserve a late parent's identity (${parent}) after a WAL reopen`, () => {
    const directory = mkdtempSync(join(tmpdir(), "atlas-roots-"));
    const path = join(directory, "stories.sqlite");
    try {
      const reply = { ...assistant, causal_parent_ids: [parent] };
      const f = companionFixture(path);
      try {
        f.event("reply", "I am grateful.", at(2), reply);
        f.remove("reply");
      } finally { f.store.close(); }
      const store = new Store(path);
      try {
        const actor = store.authenticate(f.owner.token);
        const memory = new Memory(store, offline);
        const source = {
          agent_id: "wren", thread_id: "home", client_id: "story", event_id: "future", revision: 1,
          role: "user", author_id: "alex", occurred_at: at(1), observed_at: at(26),
          operation: "upsert", content: "I trust you.",
        };
        expect(memory.event(actor, source).job_id).toBeTruthy();
        expect(memory.event(actor, {
          ...source, ...reply, event_id: "another", occurred_at: at(26), content: "That means a lot.",
        }).job_id).toBeTruthy();
        memory.event(actor, { ...source, operation: "delete", revision: 2, content: "" });
        expect(store.one("SELECT status,content FROM memory_events WHERE event_id='another'"))
          .toEqual({ status: "forgotten", content: null });
      } finally { store.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}

test("only memories used by withdrawn outcomes are recounted, and cancelled replies cannot reinforce them again", async () => {
  const f = companionFixture();
  try {
    const claim = { kind: "assertion" as const, subject: "Alex", predicate: "enjoys", object: "lavender walks" };
    const first = f.seed("favorite", at(1), "I enjoy lavender walks.", claim);
    const second = f.seed("relax", at(2), "Lavender walks help me relax.", { ...claim, predicate: "relaxes_with" });
    const shared = f.seed("time", at(3), "I prefer lavender walks at dawn.", {
      ...claim, predicate: "prefers", object: "lavender walks at dawn", scope: "user:alex",
    });
    f.event("owner", "I trust you.", at(4));
    f.event("bridge", "I appreciate the trust.", at(5), {
      role: "inter_agent", author_id: "agent:finch", evidence_root_ids: ["owner", "bridge-root"],
    });
    const feedback = async (name: string, used: string[], roots: string[]) => {
      const { recall_id } = await f.recall("lavender walks");
      f.event(name, "A lavender walk sounds relaxing.", at(6), { ...assistant, causal_parent_ids: roots });
      const send = () => f.memory.feedback(f.actor, {
        agent_id: "wren", recall_id, outcome_event_id: name, used_memory_ids: used,
      });
      expect(send().evidence_added).toBe(false);
      return { send, recall_id };
    };
    const utility = (item: { id: string }) =>
      f.store.one("SELECT use_count,last_used_at FROM memories WHERE id=?", item.id);
    const independent = await feedback("independent", [first.id, shared.id], []);
    const obsolete = await feedback("answer", [first.id, second.id, first.id], ["bridge-root"]);
    await feedback("continuation", [second.id], ["answer"]);
    expect(utility(first).use_count).toBe(2);
    expect(utility(second).use_count).toBe(2);
    const untouched = utility(shared);
    // Observe even a redundant rewrite of an unrelated scope.
    f.store.db.exec(`CREATE TEMP TABLE recounted (id TEXT);
      CREATE TEMP TRIGGER observe_recount AFTER UPDATE OF use_count,last_used_at ON memories
      BEGIN INSERT INTO recounted VALUES (new.id); END;`);
    f.remove("owner");
    expect(f.store.all("SELECT id FROM recounted ORDER BY id").map(r => r.id)).toEqual([first.id, second.id].sort());
    const remaining = f.store.all("SELECT recall_id,created_at FROM memory_feedback");
    expect(remaining.map(r => r.recall_id)).toEqual([independent.recall_id]);
    expect(utility(first)).toEqual({ use_count: 1, last_used_at: remaining[0].created_at });
    expect(utility(second)).toEqual({ use_count: 0, last_used_at: null });
    expect(utility(shared)).toEqual(untouched);
    expect(obsolete.send).toThrow(expect.objectContaining({ code: "invalid_feedback" }));
    expect(utility(first).use_count).toBe(1);
    expect(utility(second).use_count).toBe(0);
  } finally { f.store.close(); }
});

for (const lost of ["read", "write", "source"]) {
  test(`feedback rechecks every selected memory after losing the shared ${lost}`, async () => {
    const f = companionFixture();
    try {
      const local = f.seed("favorite", at(1), "I enjoy lavender walks.", {
        kind: "assertion", subject: "Alex", predicate: "enjoys", object: "lavender walks",
      });
      const shared = f.seed("time", at(2), "I prefer lavender walks at dawn.", {
        kind: "assertion", subject: "Alex", predicate: "prefers", object: "lavender walks at dawn", scope: "user:alex",
      });
      const { recall_id, memories } = await f.recall("lavender walks");
      expect(memories.map(m => m.id).sort()).toEqual([local.id, shared.id].sort());
      f.event("answer", "A lavender walk sounds lovely.", at(3), assistant);
      if (lost === "source") f.remove("time");
      else f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action=?", f.actor.id, lost);
      const send = (used_memory_ids: string[]) => f.memory.feedback(f.actor, {
        agent_id: "wren", recall_id, outcome_event_id: "answer", used_memory_ids,
      });
      expect(() => send([local.id, shared.id])).toThrow(expect.objectContaining(lost==="source"
        ? {code:"invalid_feedback",status:400} : {code:"memory_grant_required",status:403}));
      expect(f.store.all("SELECT recall_id FROM memory_feedback")).toEqual([]);
      expect(f.store.all("SELECT id FROM memories WHERE use_count<>0 OR last_used_at IS NOT NULL")).toEqual([]);
      expect(send([local.id])).toMatchObject({ reinforced: 1, evidence_added: false });
    } finally { f.store.close(); }
  });
}
