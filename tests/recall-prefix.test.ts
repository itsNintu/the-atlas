import { expect, test } from "bun:test";
import { indexedCandidates, queryTerms } from "../src/memory-index.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("dense search keeps late winners and retries a short ID prefix in full score order", () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Separate archive").token);
    f.memory.bind(other,other.id,"wren");
    const scope = "agent:wren", known: string[] = [], late: string[] = [];
    f.store.transaction(() => {
      for (let i=0; i<2310; i++) {
        // Interleave ineligible sources with both ordinary and late matches.
        const hidden = i%457;
        const actor = hidden===1 ? other : f.actor;
        const guest = hidden===2;
        const lane = hidden===3 ? "business:alex" : scope;
        const predicate = hidden===4 ? "shown_at" : "kept_in";
        const strong = i>=2285;
        const subject = strong ? "Camera" : "Camera strap "+i;
        // A short gold run and scattered amber hits each form a stronger
        // tie. Neither can supply 96 matches, even across the whole DB.
        const color = i>=2050 && i<2178 && i%2===0 ? "amber"
          : i>=2178 && i<2206 ? "gold" : "blue";
        const box = i>=2305 || hidden<=4 ? "amber box " : "box ";
        const object = strong ? box+i : color+" café locker "+i;
        const row = f.seed("camera-"+i,at(1),subject+" is in "+object+".",{
          kind:"assertion",scope:lane,subject,predicate,object,
        },guest ? {thread_id:"away",author_id:"guest"} : {},actor);
        if (actor===f.actor && !guest && lane===scope && predicate==="kept_in") {
          known.push(row.id);
          if (strong) late.push(row.id);
        }
      }
    });
    f.store.run("INSERT INTO memory_search(memory_search,rank) VALUES('rank','bm25(0.1,3.0,8.0)')");
    const all = f.store.all.bind(f.store), windows: string[][] = [];
    f.store.all = (sql,...args) => {
      const rows = all(sql,...args);
      if (sql.includes("memory_search MATCH")) windows.push(rows.map(r=>r.id));
      return rows;
    };
    function check(query: string, k: number) {
      windows.length=0;
      const match = queryTerms(query).map(term=>'"'+term+'"').join(" OR ");
      const expected = all(`SELECT m.id FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
        WHERE memory_search MATCH ? AND m.id IN (SELECT value FROM json_each(?))
        ORDER BY bm25(memory_search),m.id LIMIT ?`,match,JSON.stringify(known),k).map(r=>r.id);
      const actual = indexedCandidates(f.store,f.actor.workspace_id,[scope],query,
        undefined,undefined,k,["shown_at"],"","owner").map(r=>r.id);
      expect(actual).toEqual(expected);
      expect(windows.at(-1)).toEqual(expected);
      return actual;
    }
    const ids = check("CAMERAS!",96);
    expect(windows).toHaveLength(1);
    expect(new Set(ids.slice(0,late.length))).toEqual(new Set(late));
    for (const k of [1,16,95,97]) check("Café / kept_in",k);
    check("camera gold",96);
    expect(windows).toHaveLength(1);
    check("camera amber",96);
    expect(windows).toHaveLength(2);
    expect(windows[0].length).toBeLessThan(96);
    expect(windows[0]).toEqual(expect.arrayContaining(late.slice(-5)));
    expect(windows[0].every(id=>known.includes(id))).toBe(true);
    f.remove("camera-2309");
    expect(check("camera amber",96)).not.toContain(late.at(-1));
  } finally {
    f.store.close();
  }
},20_000);
