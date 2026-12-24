import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../src/store.ts";
import { Memory, MemoryWorker } from "../src/memory.ts";
import { indexedCandidates, vectorBuckets } from "../src/memory-index.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const writers = (s: Store) => s.all(`SELECT name,sql FROM sqlite_master
  WHERE type='trigger' AND name IN ('memory_search_insert','memory_search_update') ORDER BY name`);
const buckets = (s: Store, id: string) => s.all(
  "SELECT bucket FROM memory_vector_buckets WHERE memory_id=? ORDER BY bucket", id).map(r => r.bucket);

test("a local runtime change replaces mismatched index writers without rebuilding existing memories", () => {
  const dir = mkdtempSync(join(tmpdir(),"atlas-index-runtime-"));
  const path = join(dir,"story.sqlite");
  const f = companionFixture(path);
  let s = f.store;
  try {
    const first = f.seed("first", at(1), "The violin is in the attic.", {
      kind:"assertion", scope:"user:alex", subject:"Violin", predicate:"stored_in", object:"the attic",
    });
    const update = "UPDATE memories SET embedding_json=?,embedding_model=? WHERE id=?";
    s.run(update, "[1,0]", "old", first.id);
    const original = writers(s);
    expect(original).toHaveLength(2);
    const before = s.one("SELECT * FROM memory_supports WHERE memory_id=?", first.id);
    expect(buckets(s,first.id)).toEqual(vectorBuckets([1,0]));

    // Recreate the alternate runtime's persisted trigger shape. This works
    // with only one local Bun installation, with or without Database.function.
    for (const {name,sql} of original) {
      const changed = typeof s.db.function === "function"
        ? sql.replace(/INSERT INTO memory_vector_buckets [^;]+;/, "")
        : sql.replace(/END$/, "SELECT atlas_memory_buckets(new.embedding_json); END");
      expect(changed).not.toBe(sql);
      s.db.exec(`DROP TRIGGER ${name}; ${changed};`);
    }
    // Any bucket rebuild during the next open would abort immediately.
    s.db.exec(`CREATE TRIGGER no_backfill BEFORE INSERT ON memory_vector_buckets
      BEGIN SELECT RAISE(ABORT,'unexpected index rebuild'); END;`);
    s.close();
    s = new Store(path);
    expect(writers(s)).toEqual(original);
    expect(s.one("SELECT * FROM memory_supports WHERE memory_id=?", first.id)).toEqual(before);
    expect(buckets(s,first.id)).toEqual(vectorBuckets([1,0]));
    const actor = s.authenticate(f.owner.token);
    expect(actor.id).toBe(f.actor.id);
    s.db.exec("DROP TRIGGER no_backfill;");

    const memory = new Memory(s,offline);
    const receipt = memory.event(actor, {
      client_id:"story", event_id:"next", agent_id:"wren", thread_id:"home", revision:1,
      role:"user", author_id:"alex", operation:"upsert", content:"The harp is in the studio.",
      occurred_at:at(2), observed_at:at(2),
    });
    const event = s.one("SELECT * FROM memory_events WHERE job_id=?",receipt.job_id);
    const scopes = memory.authorize(actor,"wren");
    const next = new MemoryWorker(s,offline).apply(event, {
      ...first.decision, subject:"Harp", object:"the studio", valid_from:at(2), evidence_event_ids:["next"],
    }, [0,1], "new", scopes);
    expect(buckets(s,next)).toEqual(vectorBuckets([0,1]));
    s.run(update, "[-1,0]", "revised", next);
    expect(buckets(s,next)).toEqual(vectorBuckets([-1,0]));
    const ids = (query: string, vector?: number[], model?: string) =>
      indexedCandidates(s,actor.workspace_id,scopes,query,vector,model).map(row=>row.id);
    expect(ids("",[-1,0],"revised")).toEqual([next]);
    expect(ids("",[0,1],"new")).toEqual([]);
    expect(ids("harp")).toEqual([next]);
    expect(ids("violin")).toEqual([first.id]);
    const schema = s.one("PRAGMA schema_version");
    s.close();
    s = new Store(path);
    expect(s.one("PRAGMA schema_version")).toEqual(schema);
    expect(ids("",[-1,0],"revised")).toEqual([next]);
    expect(s.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    s.close();
    rmSync(dir, {recursive:true,force:true});
  }
});
