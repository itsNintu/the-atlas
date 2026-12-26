import { expect, test } from "bun:test";
import { companionPredicates } from "../src/companion-contract.ts";
import { personalAccounts, recollections, type CompanionRead } from "../src/companion-evidence.ts";
import { indexedCandidates } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const scope = "agent:wren";
const guest = { thread_id:"away", author_id:"visitor" };
const story = { predicate:"personal_moment" };
type Fixture = ReturnType<typeof companionFixture>;

// Observe the real candidate windows, including provisional shortfalls.
// The independent reference uses only known, authorized IDs on each list.
function windows(f: Fixture) {
  const all = f.store.all.bind(f.store);
  const calls: { ids:string[]; plan:string[] }[] = [];
  f.store.all = (sql,...args) => {
    const rows = all(sql,...args);
    if (sql.includes("memory_search MATCH") && sql.includes("ORDER BY")) {
      calls.push({ids:rows.map(r=>r.id),plan:all("EXPLAIN QUERY PLAN "+sql,...args).map(r=>r.detail)});
    }
    return rows;
  };
  const expected = (match:string, known:string[], limit:number, order:string) =>
    all("SELECT m.id FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid " +
      "WHERE memory_search MATCH ? AND m.id IN (SELECT value FROM json_each(?)) " +
      "ORDER BY " + order + ",m.id LIMIT ?", match, JSON.stringify(known), limit).map(r=>r.id);
  return { calls, expected };
}

test("dense fact searches reject excluded episodes and keep eligible winners beyond a guest prefix", () => {
  const f = companionFixture();
  try {
    const own:string[] = [], both:string[] = [];
    f.store.transaction(()=>{
      for (let i=0;i<550;i++)
        both.push(f.seed("story-"+i, at(1), "I picked pears in orchard row "+i+" with my cousin.",story).id);
      for (let i=0;i<850;i++) {
        const subject = "Parcel "+i;
        const visitor = i<290;
        const object = visitor ? "bin "+i : "a wooden crate in orchard shed "+i;
        const row = f.seed("item-"+i,at(2),subject+" is in "+object+".",
          {kind:"assertion",scope,subject,predicate:"kept_in",object},visitor ? guest : {});
        if (!visitor) { own.push(row.id); both.push(row.id); }
      }
      // Enough owner events for a large mixed-audience search. Pending
      // messages supply no searchable memories or support for any winner.
      for (let i=0;i<1000;i++) f.event("later-"+i,"Has my parcel arrived?",at(3));
    });
    f.store.run("INSERT INTO memory_search(memory_search,rank) VALUES('rank','bm25(0.1,2.5,6.0)')");
    const { calls, expected } = windows(f);
    const search = (query:string, exclude:string[]) => {
      calls.length=0;
      return indexedCandidates(f.store,f.actor.workspace_id,[scope],query,undefined,undefined,
        96,exclude,"","owner").map(r=>r.id);
    };
    const ordinary = expected('"orchard"',own,96,"bm25(memory_search)");
    expect(ordinary).toHaveLength(96);
    expect(search("orchard",companionPredicates)).toEqual(ordinary);
    expect(calls[0].plan).toContainEqual(expect.stringMatching(/SEARCH m USING INDEX memory_ordinary_posting_v1 .*rowid=/));
    expect(search("orchard",["agent_favors"])).toEqual(expected('"orchard"',both,96,"bm25(memory_search)"));
    expect(calls[0].plan.join("\n")).not.toContain("memory_ordinary_posting_v1");
    expect(search("parcel",companionPredicates)).toEqual(expected('"parcel"',own,96,"bm25(memory_search)"));
    expect(calls.map(c=>c.ids.length)).toEqual([0,96]);
    expect(search("wooden",companionPredicates)).toEqual(expected('"wooden"',own,96,"bm25(memory_search)"));
    expect(calls.map(c=>c.ids.length)).toEqual([96]);
  } finally { f.store.close(); }
},15_000);

test("tied stories keep source checks, onset and ID order even when the leading accounts are ineligible", () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Neighboring studio").token);
    f.memory.bind(other,other.id,"wren");
    const own:string[] = [], others:string[] = [];
    f.store.transaction(()=>{
      for (let i=0;i<110;i++) {
        f.seed("visitor-"+i,at(5),"I lost my scarf by gate "+i+".",story,
          i%2 ? guest : {companion_curation:false});
      }
      for (let i=0;i<540;i++) {
        const foreign = i%10===0;
        const text = "I tied my scarf onto a weathered wooden gate near platform "+i+".";
        const row = f.seed("gate-"+i,at(1+i%2),text,story,{},foreign ? other : f.actor);
        (foreign ? others : own).push(row.id);
      }
    });
    const {calls,expected} = windows(f);
    const read = (actor:typeof f.actor, known:string[], word="scarf") => {
      calls.length=0;
      const access:CompanionRead = { workspace:actor.workspace_id, agent:"wren", thread:"home",
        details:true, validAt:at(50), recordedAt:at(1000), query:"Where did I tie my scarf?" };
      const answers = personalAccounts(f.memory, actor, access, [word]);
      const ids = expected('object : "'+word+'"',known,25,"bm25(memory_search),m.valid_from DESC");
      expect(ids).toHaveLength(25);
      expect(calls.at(-1)?.ids).toEqual(ids);
      expect(answers.map(a=>a.source.memory_id).sort()).toEqual(ids.slice(0,24).sort());
    };
    read(f.actor,own);
    expect(calls.map(c=>c.ids.length)).toEqual([0,25]);
    read(f.actor,own,"weathered");
    expect(calls.map(c=>c.ids.length)).toEqual([25]);
    read(other,others);
    expect(calls[0].plan).toContainEqual(expect.stringMatching(/SEARCH m USING COVERING INDEX memories_scope .*rowid=/));
    expect(calls[0].plan.join("\n")).not.toMatch(/SCAN (m|s|e)\b/);
  } finally { f.store.close(); }
},15_000);

test("a dated phrase checks consent and speaker before counting its overflow row", () => {
  const f=companionFixture();
  try {
    const ids:string[] = [];
    f.store.transaction(()=>{
      for (let i=0;i<180;i++) {
        const allowed=i<84;
        const row=f.seed("trip-"+i,at(allowed?1+i%2:3),
          "I am proud of my first solo trip. I left from platform "+i+".",{},
          allowed ? {} : i%2 ? guest : {companion_curation:false});
        if (allowed) ids.push(row.id);
      }
    });
    const {calls,expected}=windows(f);
    const access:CompanionRead = { workspace:f.actor.workspace_id, agent:"wren", thread:"home",
      details:true, validAt:at(50), recordedAt:at(1000), query:"How did I feel about my first solo trip?" };
    const matches=recollections(f.memory,f.actor,access,["my","first","solo","trip"]);
    const refs=expected('object : "my first solo trip"',ids,65,"m.valid_from DESC");
    expect(refs).toHaveLength(65);
    expect(calls.map(c=>c.ids)).toEqual([refs]);
    expect(calls[0].plan).toContainEqual(expect.stringContaining("CO-ROUTINE ranked"));
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) expect(refs.slice(0,64)).toContain(m.source.memory_id);
  } finally { f.store.close(); }
});

test("small interleaved workspaces keep every eligible fact and story across long posting lists",()=>{
  const f=companionFixture();
  try {
    const other=f.store.authenticate(f.store.bootstrap("Neighboring studio").token);
    f.memory.bind(other,other.id,"wren");
    const facts:string[]=[], stories:string[]=[];
    f.store.transaction(()=>{
      for (let i=0;i<2060;i++) {
        f.seed("foreign-"+i,at(3),"I saw a red kite above the orchard by fence "+i+".",story,{},other);
        // Hits fall on either side of the sample, interleaved with
        // unrelated workspaces, visitors and unconsented accounts.
        if (i%40!==0 || i>=440 && i<=560) continue;
        const subject="Parcel "+i,object="the orchard kiosk near fence "+i;
        const fact=f.seed("local-"+i,at(2),subject+" is at "+object+".",
          {kind:"assertion",scope,subject,predicate:"kept_at",object},i%120===0 ? guest : {});
        if (i%120) facts.push(fact.id);
        const row=f.seed("visit-"+i,at(1+i%3),"I tied a kite to the orchard fence at post "+i+".",
          story,i%120===0 ? {companion_curation:false} : {});
        if (i%120) stories.push(row.id);
      }
    });
    const {calls,expected}=windows(f);
    const read:CompanionRead={workspace:f.actor.workspace_id, agent:"wren",thread:"home",details:true,
      validAt:at(20), recordedAt:at(1000), query:"Where did I tie my kite?"};
    const ordinary=indexedCandidates(f.store,read.workspace,[scope],"orchard",undefined,undefined,
      96,companionPredicates,"","owner");
    expect(ordinary.map(r=>r.id)).toEqual(expected('"orchard"',facts,96,"bm25(memory_search)"));
    expect(calls[0].plan).toContainEqual(expect.stringContaining("MATERIALIZE eligible"));
    expect(calls[0].plan).toContainEqual(expect.stringContaining("memory_ordinary_posting_v1"));
    expect(calls[0].plan).toContainEqual(expect.stringMatching(/memory_search VIRTUAL TABLE INDEX \d+:M\d+[<>]{2}$/));
    const rows=personalAccounts(f.memory,f.actor,read,["kite"]);
    const ids=expected('object : "kite"',stories,25,"bm25(memory_search),m.valid_from DESC");
    expect(ids).toHaveLength(25);
    expect(calls.at(-1)?.ids).toEqual(ids);
    expect(rows.map(a=>a.source.memory_id).sort()).toEqual(ids.slice(0,24).sort());
    expect(calls.at(-1)?.plan).toContainEqual(expect.stringMatching(/USING COVERING INDEX memories_scope .*scope=\?\)$/));
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    expect(()=>personalAccounts(f.memory,f.actor,read,["kite"])).toThrow("Agent graph grant required");
  } finally { f.store.close(); }
},25_000);
