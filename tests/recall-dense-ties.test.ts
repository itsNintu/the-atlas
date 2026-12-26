import { expect, test } from "bun:test";
import { indexedCandidates } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("dense equal scores use all authorized ties and keep stronger matches after the sample", () => {
  const f = companionFixture();
  try {
    const stranger = f.store.authenticate(f.store.bootstrap("Another archive").token);
    f.memory.bind(stranger,stranger.id,"wren");
    const scope = "agent:wren";
    const known = new Set<string>();
    const strong = new Set<string>();
    let last = "";
    f.store.transaction(()=>{
      for (let i=0; i<1180; i++) {
        const guest = i%23===1;
        const actor = i%29===2 ? stranger : f.actor;
        const predicate = i%13===3 ? "displayed_at" : "kept_in";
        const subject = "Rucksack "+i;
        const object = "linen bag "+i;
        const row = f.seed("bag-"+i,at(1),subject+" is in a "+object+".",{
          scope, kind:"assertion", subject, predicate, object,
        },guest ? {thread_id:"visitor", author_id:"friend"} : {},actor);
        if (!guest && actor===f.actor && predicate==="kept_in") known.add(row.id);
      }
      // A late group beats every score in the first few hundred matches.
      // Other speakers and excluded predicates have stronger claims too.
      for (let i=0; i<130; i++) {
        const guest = i<80;
        const predicate = i<115 && !guest ? "displayed_at" : "kept_in";
        const row = f.seed("late-"+i,at(2),"The rucksack is in lot "+i+".",{
          scope, kind:"assertion",subject:"Rucksack",predicate,object:"lot "+i,
        },guest ? {thread_id:"visitor",author_id:"friend"} : {});
        if (!guest && predicate==="kept_in") {
          known.add(row.id);
          strong.add(row.id);
          last=row.id;
        }
      }
    });
    f.store.run("INSERT INTO memory_search(memory_search,rank) VALUES('rank','bm25(0.1,3.0,2.0)')");
    const verify=()=>{
      const expected = f.store.all(`SELECT m.id FROM memory_search
        CROSS JOIN memories m ON m.rowid=memory_search.rowid
        WHERE memory_search MATCH '"rucksack"' AND m.workspace_id=? AND m.scope=?
          AND m.id IN (SELECT value FROM json_each(?))
        ORDER BY bm25(memory_search),m.id LIMIT 96`,f.actor.workspace_id,scope,JSON.stringify([...known]));
      expect(expected).toHaveLength(96);
      expect(new Set(expected.slice(0,strong.size).map(r=>r.id))).toEqual(strong);
      for (const k of [1,8,15,16,44,96]) {
        const rows = indexedCandidates(f.store,f.actor.workspace_id,[scope],"rucksack",
          undefined,undefined,k,["displayed_at"],"","owner");
        expect(rows.map(r=>r.id)).toEqual(expected.slice(0,k).map(r=>r.id));
      }
    };
    verify();
    f.remove("late-129");
    known.delete(last);
    strong.delete(last);
    verify();
  } finally {
    f.store.close();
  }
},15_000);
