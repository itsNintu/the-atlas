import { expect, test } from "bun:test";
import { companionPredicates } from "../src/companion-contract.ts";
import { indexedCandidates, queryTerms } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

type Fixture = ReturnType<typeof companionFixture>;

// Independent reference for the former pair of complete FTS searches. A
// candidate already found by a direct query or a vector keeps its position.
function reference(f: Fixture, scopes: string[], query: string, expansion: string, k: number,
  excluded: string[], semantic: string[] = []) {
  const search = (q: string) => {
    const terms = queryTerms(q);
    if (!terms.length || !scopes.length) return [];
    const allowed = excluded.length ? `AND m.predicate NOT IN (${excluded.map(() => "?")})` : "";
    return f.store.all(`SELECT m.id FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
      WHERE memory_search MATCH ? AND m.workspace_id=? AND m.scope IN (${scopes.map(() => "?")}) ${allowed}
      ORDER BY bm25(memory_search),m.id LIMIT ?`,
      terms.map(t => `"${t}"`).join(" OR "), f.actor.workspace_id, ...scopes, ...excluded, k)
      .map(r => r.id);
  };
  return [...new Set([...search(query), ...semantic, ...search(query + " " + expansion)])];
}

test("sparse query expansion preserves tied winners, vector order and scope boundaries", () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Separate test archive").token);
    f.memory.bind(other, other.id, "wren");
    const add = (id: string, subject: string, object: string, scope = "user:alex", actor = f.actor) =>
      f.seed(id, at(1), `${subject} is in ${object}.`,
        { kind: "assertion", subject, predicate: "kept_in", object, scope }, {}, actor).id;
    f.store.transaction(() => {
      for (let i = 0; i < 120; i++) add("p" + i, "Pouch " + i, "storage locker");
    });
    const joint = add("both", "Compass pouch", "oak drawer");
    const extra = add("extra", "Compass", "brass tin");
    const vectorOnly = add("vector", "Thermos", "linen bag");
    const hidden = add("other", "Compass pouch", "violet box", "user:alex", other);
    const business = add("work", "Compass pouch", "blue desk", "business:alex");
    const privateEpisode = f.seed("memory", at(2), "I feel proud of the compass pouch.").id;
    // This tests index ordering with explicit coordinates, without a provider.
    for (const id of [vectorOnly, hidden, business, privateEpisode])
      f.store.run("UPDATE memories SET embedding_json=?,embedding_model=? WHERE id=?", "[1,0]", "coordinates", id);
    const scopes = ["user:alex", "agent:wren"];
    const calls: string[] = [];
    const all = f.store.all.bind(f.store);
    f.store.all = (sql: string, ...args: any[]) => {
      if (sql.includes("bm25(memory_search)")) calls.push(args[0]);
      return all(sql, ...args);
    };
    const get = (expansion: string) => indexedCandidates(f.store, f.actor.workspace_id,
      scopes, "pouch", [1,0], "coordinates", 96, companionPredicates, expansion).map(r => r.id);
    const ids = get("compass");
    expect(calls).toEqual(['"pouch"', '("pouch") AND ("compass")', '("compass") NOT ("pouch")']);
    expect(ids).toEqual(reference(f, scopes, "pouch", "compass", 96, companionPredicates, [vectorOnly]));
    expect(ids).toContain(joint);
    expect(ids.indexOf(vectorOnly)).toBe(96);
    expect(ids.indexOf(extra)).toBeGreaterThan(96);
    for (const id of [hidden, business, privateEpisode]) expect(ids).not.toContain(id);

    calls.length = 0;
    const dense = get("locker");
    expect(calls).toEqual(['"pouch"', '"pouch" OR "locker"']);
    expect(dense).toEqual(reference(f, scopes, "pouch", "locker", 96, companionPredicates, [vectorOnly]));
    calls.length = 0;
    const direct = get("pouch the pouch");
    expect(calls).toEqual(['"pouch"']);
    calls.length = 0;
    // High-scoring terms in another workspace, a different scope or a
    // private episode cannot trigger a second ranking or add identifiers.
    expect(get("violet blue proud")).toEqual(direct);
    expect(calls).toEqual(['"pouch"']);
    // The direct term matches only excluded private evidence. Eligible
    // scores and tie order are unchanged when only the extra terms run.
    calls.length = 0;
    const noDirect=indexedCandidates(f.store,f.actor.workspace_id,scopes,"proud",
      undefined,undefined,96,companionPredicates,"compass");
    expect(calls).toEqual(['"proud"', '"compass"']);
    expect(noDirect.map(r=>r.id)).toEqual(reference(f,scopes,"proud","compass",96,companionPredicates));
    f.remove("both");
    expect(get("compass")).not.toContain(joint);
  } finally { f.store.close(); }
});

test("expanded candidates match full BM25 across stems, Unicode, phrases, ties and query limits", () => {
  const f = companionFixture();
  try {
    let state = 34981;
    const next = (n: number) => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) % n;
    };
    const words = ["color", "colors", "favours", "favor", "favorite", "café", "cafe", "駅前",
      "field", "fields", "northern", "bikes", "street_festival", "street", "festivals",
      "running", "run", "runs", "runner", "plum", "the", "estación", "kept_in", "ชา"];
    const text = (n: number) => Array.from({length:n}, () => words[next(words.length)]).join(" ");
    const scopes = f.memory.authorize(f.actor, "wren");
    f.store.transaction(() => {
      for (let i = 0; i < 84; i++) {
        const subject = text(2), object = text(3);
        f.seed("item-" + i, at(i + 1), `${subject} is in ${object}.`, {
          kind: "assertion", subject, object, predicate: "kept_in", scope: scopes[next(scopes.length)],
        });
      }
    });
    for (let i = 0; i < 400; i++) {
      const chosen = scopes.filter(() => next(3) > 0);
      const k = [1, 2, 4, 8, 16, 96][next(6)];
      const exclude = i % 2 ? companionPredicates : [];
      const query = i % 20 === 0 ? Array.from({length:32}, (_,j) => "term" + j).join(" ") : text(next(7));
      const extra = text(1 + next(6));
      const rows = indexedCandidates(f.store, f.actor.workspace_id, chosen, query,
        undefined, undefined, k, exclude, extra);
      expect(rows.map(r => r.id), `#${i} ${query} + ${extra}`)
        .toEqual(reference(f, chosen, query, extra, k, exclude));
    }
  } finally { f.store.close(); }
});
