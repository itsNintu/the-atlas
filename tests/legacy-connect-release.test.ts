import { expect, test } from "bun:test";
import { Memory } from "../src/memory.ts";
import { Store } from "../src/store.ts";

function fixture() {
  const store = new Store(":memory:");
  const actor = store.authenticate(store.bootstrap("Synthetic release rehearsal").token);
  const memory = new Memory(store);
  memory.bind(actor,actor.id,"demo");
  const at = "2026-01-01T00:00:00.000Z";
  const event = (id:string, extra:Record<string,unknown>={}) => memory.event(actor,{
    agent_id:"demo", client_id:"hermes", thread_id:"conversation", role:"user", author_id:"alex",
    occurred_at:at, observed_at:at, event_id:id, revision:1, operation:"upsert",
    content:"Synthetic communication", ...extra,
  });
  return {store,event};
}

test("legacy explicit references use point lookups for bare, qualified and unresolved roots",()=>{
  const {store,event}=fixture();
  try {
    event("a:b",{client_id:"c:d",evidence_root_ids:["source"]});
    const plans:string[]=[];
    for(const method of ["all","one"] as const){
      const run=store[method].bind(store);
      store[method]=((sql:string,...params:unknown[])=>{
        if(sql.includes("SELECT DISTINCT e.roots_json")||sql.includes("json_each(?) p"))
          plans.push(...runPlan(sql,params));
        return run(sql,...params);
      }) as typeof store[typeof method];
    }
    function runPlan(sql:string,params:unknown[]){
      return store.db.query("EXPLAIN QUERY PLAN "+sql).all(...params).map(x=>x.detail);
    }
    for(const ref of ["a:b","c:d:a:b","unresolved"]){
      event("reply-"+ref,{evidence_root_ids:[ref]});
      const row=store.one("SELECT roots_json FROM memory_events WHERE event_id=?","reply-"+ref);
      expect(JSON.parse(row.roots_json)).toEqual([ref==="unresolved"?ref:"source"]);
    }
    expect(plans.join("\n")).toContain("root_id=?");
    expect(plans.join("\n")).toContain("memory_head_bare");
    expect(plans.join("\n")).toContain("memory_head_qualified");
    event("b",{client_id:"c:d:a",evidence_root_ids:["other"]});
    expect(()=>event("ambiguous",{evidence_root_ids:["c:d:a:b"]})).toThrow("Protected source identity");
  }finally{store.close()}
});

test("legacy shrink and regrowth only reuses a trailing part of the same live source",()=>{
  const {store,event}=fixture();
  try {
    for(const client_id of ["hermes","claude-code"]){
      const root=client_id+"-original";
      const source=(index:number,count:number,revision:number,operation="upsert",changes={})=>
        event(root+":part:"+index,{client_id,revision,operation,evidence_root_ids:[root],
          metadata:{part_count:count,part_index:index},...changes});
      source(0,2,1);source(1,2,1);
      source(0,1,2);source(1,2,2,"delete");
      expect(source(1,2,3).status).toBe("stale");
      source(0,2,3);
      expect(source(1,2,3,"upsert",{thread_id:"different"}).status).toBe("stale");
      expect(source(1,2,3).status).toBe("accepted");
      source(0,3,4);
      expect(source(1,3,4).status).toBe("accepted");
      source(1,3,5,"delete");source(0,3,5,"delete");
      expect(source(0,3,6).status).toBe("stale");
      expect(source(1,3,6).status).toBe("stale");
    }
  }finally{store.close()}
});
