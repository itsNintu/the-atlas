import { expect, test } from "bun:test";
import { companionPredicates } from "../src/companion-contract.ts";
import { indexedCandidates, type Audience } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

type Fixture = ReturnType<typeof companionFixture>;
const scope = "business:alex";
const home = { agent: "wren", thread: "home", guest: false };
const away = { agent: "wren", thread: "away", guest: true };

// Synthetic publications with identical coordinates. Shorter descriptions
// win BM25 and the vector tie goes to the more important claim.
function add(f: Fixture, key: string, object: string, options: Record<string,unknown> = {}, importance = 1) {
  const row = f.seed(key, at(1), "The satchel is in " + object + ".", {
    kind: "assertion", subject: "Satchel", predicate: "kept_in", object, scope, importance,
  }, options);
  f.store.run("UPDATE memories SET embedding_json='[1,0]',embedding_model='coordinates' WHERE id=?",row.id);
  return row;
}

function check(f: Fixture, audience: Audience | undefined, expected: string[]) {
  const search = (query: string, extra = "", vector?: number[]) =>
    indexedCandidates(f.store,f.actor.workspace_id,[scope],query,vector,"coordinates",
      1,companionPredicates,extra,audience).map(row=>row.id);
  expect(search("satchel")).toEqual(expected);
  expect(search("unmatched","satchel")).toEqual(expected);
  expect(search("","",[1,0])).toEqual(expected);
}

test("one current source must satisfy both scope and audience before a candidate can rank", () => {
  const f = companionFixture();
  try {
    const held = add(f,"held","locker fourteen");
    f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",held.e.id);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",held.e.id);
    const visitor = add(f,"visitor","locker fourteen",{thread_id:away.thread,author_id:"visitor"});
    expect(visitor.id).toBe(held.id);
    check(f,undefined,[held.id]);
    check(f,away,[held.id]);
    check(f,home,[]);
    check(f,"owner",[]);

    const witness = add(f,"ordinary","locker fourteen",{companion_curation:false});
    expect(witness.id).toBe(held.id);
    check(f,"owner",[held.id]);
    check(f,home,[held.id]);
    f.remove("ordinary");
    check(f,"owner",[]);
    check(f,home,[]);
    check(f,away,[held.id]);
    f.store.run("UPDATE memory_event_controls SET visibility='excluded' WHERE event_pk=?",visitor.e.id);
    check(f,away,[]);
    check(f,undefined,[]);
  } finally { f.store.close(); }
});

test("private sources cannot fill a dense posting or vector window ahead of a permitted match", () => {
  const f = companionFixture();
  try {
    f.store.transaction(()=>{
      for (let i=0; i<550; i++) {
        const {e} = add(f,"prior-"+i,"locker "+i);
        if (i%2) f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",e.id);
        else f.store.run("UPDATE memory_event_controls SET visibility='private' WHERE event_pk=?",e.id);
      }
    });
    const allowed = add(f,"ordinary","the wooden crate at the back of the storeroom",
      {companion_curation:false},0.2);
    check(f,undefined,[allowed.id]);
    check(f,"owner",[allowed.id]);
    check(f,home,[allowed.id]);
    // A busy visitor thread changes the index plan for the owner query.
    f.store.transaction(()=>{
      for (let i=0; i<260; i++) f.event("later-"+i,"Where is the parcel?",at(2),
        {thread_id:away.thread,author_id:"visitor"});
    });
    check(f,"owner",[allowed.id]);
    check(f,away,[]);
  } finally { f.store.close(); }
},15_000);

test("an interleaved posting list cannot admit a private publication when episodes are excluded", () => {
  const f = companionFixture();
  try {
    const prior = add(f,"prior","locker five");
    f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",prior.e.id);
    // Excluded episodes occupy the posting sample. Only two ordinary
    // assertions match, on opposite sides of the resulting rowid range.
    f.store.transaction(()=>{
      for (let i=0; i<2050; i++)
        f.seed("visit-"+i,at(1),"I carried my satchel to gate "+i+".",{predicate:"personal_moment"});
    });
    const allowed = add(f,"permitted","the blue basket beneath the wooden bench",{companion_curation:false},0.2);
    check(f,"owner",[allowed.id]);
    check(f,undefined,[allowed.id]);
  } finally { f.store.close(); }
},20_000);
