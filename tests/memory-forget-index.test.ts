import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";

test("forget seeks root owners and both directions of entity references, preserving unrelated scopes", () => {
  const f = companionFixture();
  const { store, actor } = f;
  try {
    const other = store.authenticate(store.bootstrap("Another synthetic household").token);
    f.memory.bind(other,other.id,"wren");
    const put = (id:string, subject:string, scope:string, who=actor) => {
      const saved=f.seed(id,at(1),subject+" knows Dana.",{
        kind:"assertion",subject,scope,predicate:"knows",object:"Dana",object_entity:true,
      },{},who);
      return store.one(`SELECT m.id,m.subject_id,t.entity_id FROM memories m
        JOIN memory_entity_targets t ON t.memory_id=m.id WHERE m.id=?`,saved.id);
    };
    const local=put("letter","Rae","agent:wren");
    const shared=put("profile","Kit","user:alex");
    const remote=put("letter","Rae","agent:wren",other);
    expect(shared.entity_id).toBe(local.entity_id);
    expect(remote.entity_id).not.toBe(local.entity_id);
    f.seed("copy",at(2),"I am happy.",{},{evidence_root_ids:["story:letter"]});

    const all=store.all.bind(store),run=store.run.bind(store);
    const queries:{sql:string,args:any[]}[]=[];
    store.all=(sql,...args)=>{
      if (sql.includes("WITH RECURSIVE links")) queries.push({sql,args});
      return all(sql,...args);
    };
    store.run=(sql,...args)=>{
      if (sql.startsWith("DELETE FROM memory_entities ")) queries.push({sql,args});
      return run(sql,...args);
    };
    f.remove("letter");
    store.all=all;
    store.run=run;
    const entities=()=>store.all("SELECT id FROM memory_entities").map(r=>r.id).sort();
    expect(entities()).toEqual([shared.subject_id,shared.entity_id,remote.subject_id,remote.entity_id].sort());
    expect(store.all("SELECT id FROM memories").map(r=>r.id).sort()).toEqual([shared.id,remote.id].sort());
    f.remove("profile");
    expect(entities()).toEqual([remote.subject_id,remote.entity_id].sort());
    expect(store.all("PRAGMA foreign_key_check")).toEqual([]);
    const plans=queries.flatMap(({sql,args})=>all("EXPLAIN QUERY PLAN "+sql,...args).map(r=>r.detail));
    expect(plans).toContainEqual(expect.stringMatching(/^SEARCH r .*\(workspace_id=\? AND root_id=\?\)/));
    expect(plans).toContainEqual(expect.stringContaining("memory_subject_reference (subject_id=?)"));
    expect(plans).toContainEqual(expect.stringContaining("memory_target_reference (entity_id=?)"));
  } finally { store.close(); }
});
