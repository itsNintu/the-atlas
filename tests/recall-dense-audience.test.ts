import { expect, test } from "bun:test";
import { indexedCandidates, queryTerms, type Audience } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// Ground truth comes from known source ownership. Deliberately skip all
// optimized audience and ranking logic in this independent FTS reference.
test("dense lexical ties preserve score order for guests, owners, exclusions and interleaved tenants", () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Second synthetic archive").token);
    f.memory.bind(other,other.id,"wren");
    const visitor = { agent:"wren", thread:"parcel", guest:true };
    const theirs:string[] = [], own:string[] = [];
    const scope = "agent:wren";
    f.store.transaction(() => {
      for (let i=0; i<544; i++) {
        const subject = "Compass case "+i;
        const object = "box "+i+" under the " + "painted ".repeat(i%11) + "bench";
        const guest = i%2===0;
        const actor = i%67===0 ? other : f.actor;
        const predicate = i%23===0 ? "parked_at" : "kept_in";
        const row = f.seed("box-"+i,at(2),subject+" is in "+object+".", {
          kind:"assertion", subject, object, predicate, scope,
        },guest ? { thread_id:visitor.thread, author_id:"visitor" } : {},actor);
        if (actor===f.actor && predicate==="kept_in") (guest ? theirs : own).push(row.id);
      }
    });
    // A persistent alternate rank configuration must not change bm25().
    f.store.run("INSERT INTO memory_search(memory_search,rank) VALUES('rank','bm25(0.2,5.0,7.0)')");
    function verify(audience:Audience, known:string[]) {
      for (const query of ["Compass case", "Painted box kept_in", "Compass 109"]) {
        const match = queryTerms(query).map(t=>'"'+t+'"').join(" OR ");
        const expected = f.store.all(`SELECT m.id FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
          WHERE memory_search MATCH ? AND m.workspace_id=? AND m.scope=? AND m.id IN (SELECT value FROM json_each(?))
          ORDER BY bm25(memory_search),m.id LIMIT 96`,match,f.actor.workspace_id,scope,JSON.stringify(known));
        expect(expected).toHaveLength(96);
        for(const k of [1,31,96]){
          const rows=indexedCandidates(f.store,f.actor.workspace_id,[scope],query,undefined,undefined,k,["parked_at"],"",audience);
          expect(rows.map(r=>r.id)).toEqual(expected.slice(0,k).map(r=>r.id));
        }
      }
    }
    verify(visitor,theirs);
    verify("owner",own);
    // The owner event count drives the cost estimate. The pending events
    // do not supply any new searchable memories.
    f.store.transaction(()=>{
      for(let i=0;i<1800;i++) f.event("next-"+i, "Where did the compass case go?", at(3));
    });
    verify("owner",own);
    verify(visitor,theirs);

    // Once the conversation exceeds the event probe, broad guest queries
    // also run through the ranked stream. The new events add no supports.
    f.store.transaction(()=>{
      for (let i=0;i<3900;i++) f.event("visitor-"+i,"Has the parcel arrived?",at(4),
        {thread_id:visitor.thread,author_id:"visitor"});
    });
    verify(visitor,theirs);
  } finally {
    f.store.close();
  }
},15_000);
