// Explicit, synthetic curation decisions check the source audience. A
// model's choice of a different predicate cannot change that audience.
import {expect,test} from "bun:test";
import {randomBytes} from "node:crypto";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import type {Decision,MemoryInference} from "../src/inference.ts";
import {MemoryWorker} from "../src/memory.ts";
import {memoryGraph} from "../src/memory-graph.ts";
import {inspectMemory} from "../src/owner-controls.ts";
import {EvidenceBatch} from "../src/recall-hydration.ts";
import {Store,hash,now} from "../src/store.ts";

const content="I supported a later bus because I missed the last one after choir practice.";
const occurred_at="2026-02-02T12:00:00.000Z",thread_id="outings";

function assertion(e:any,scope:string):Decision {
  return {kind:"assertion",subject:"Alex",predicate:"supported",object:e.content.slice("I supported ".length,-1),
    scope,object_entity:false,valid_from:e.occurred_at,valid_to:null,evidence_event_ids:[e.event_id],
    importance:0.8,confidence:0.9};
}

function setup(scope="agent:wren",episode=false) {
  const store=new Store(":memory:");
  const admin=store.authenticate(store.bootstrap("Synthetic").token);
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=["wren","robin"].map(id=>admin.workspace_id+"/"+id).join(",");
  const calls:any[]=[];
  const inference:MemoryInference={
    async curate(input) {
      calls.push(input);
      const e=input.event;
      const d=assertion(e,scope);
      const decisions=[d];
      if(episode)decisions.push({...d,kind:"episode",scope:"agent:wren",subject:"speaker",
        predicate:"personal_moment",object:e.content});
      return {decisions};
    },
    async embed(){return {model:"disabled",vectors:[]};},
  };
  const app=new App(store);
  app.memory.inference=inference;
  const worker=new MemoryWorker(store,inference);
  function agent(agent_id:string) {
    const token="ta_"+randomBytes(32).toString("base64url");
    app.memory.provision(admin,{agent_id,name:agent_id,token_hash:hash(token)});
    const actor=store.authenticate(token);
    const client=(curate=true)=>atlasCompanion({
      endpoint:"http://127.0.0.1/mcp",fetch:r=>app.fetch(r),token,unverified_speaker:false,
      companion:true,companion_curation:curate,embedding_wait_ms:0,
    });
    return {
      actor,client,
      events:()=>app.memory.events(actor,agent_id),
      read:async()=>(await client().beforeTurn({thread_id:"return",query:"choir practice",token_budget:500})).context,
    };
  }
  const wren=agent("wren"),robin=agent("robin");
  const capture=async(text=content,curate=true)=>wren.client(curate).remember({
    thread_id,messages:[{message_id:"first",role:"user",occurred_at,content:text}],
  });
  const heads=()=>store.all("SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.operation='upsert'");
  const close=()=>{
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    store.close();
  };
  return {wren,robin,app,worker,store,heads,calls,capture,close};
}

test("a verified owner cannot publish a manual conversation to another agent through ordinary assertions",async()=>{
  for (const scope of ["user:alex","business:alex"]) for (const episode of [false,true]) {
    const f=setup(scope,episode);
    try {
      expect(f.app.memory.authorize(f.wren.actor,"wren","write")).toContain(scope);
      expect(f.app.memory.authorize(f.robin.actor,"robin")).toContain(scope);
      expect((await f.capture()).accepted).toBe(1);
      expect(f.wren.events()).toHaveLength(1);
      expect(f.robin.events()).toEqual([]);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
      expect(f.store.one("SELECT status,error_code FROM memory_jobs"))
        .toEqual({status:"retry",error_code:"curator_scope_violation"});
      expect(f.store.all("SELECT id FROM memories")).toEqual([]);
      expect(await f.robin.read()).toBe("");
    } finally {f.close();}
  }
});

test("private owner capture survives curation changes, correction, reprocessing and deletion",async()=>{
  for (const curate of [true,false]) {
    const f=setup();
    try {
      expect((await f.capture(content,curate)).accepted).toBe(1);
      expect(await f.worker.runOnce()).toBe(true);
      expect(await f.wren.read()).toContain("choir practice");
      expect(await f.robin.read()).toBe("");
      const next=content.replace("choir practice","band practice");
      expect((await f.capture(next,!curate)).accepted).toBe(1);
      const [current]=f.heads();
      expect(current.companion_curation).toBe(Number(curate));
      expect(f.app.memory.visibility(current.id)).toBe("private");
      expect(await f.wren.read()).not.toContain("choir practice");
      expect(await f.worker.runOnce()).toBe(true);
      f.app.memory.reprocess(f.wren.actor,"wren",current.job_id,2,"synthetic_check");
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls.map(c=>c.allowed_scopes)).toEqual(Array(3).fill(["agent:wren"]));
      expect(f.robin.events()).toEqual([]);
      expect((await f.wren.client().forget({thread_id,message_ids:["first"]})).deleted).toBe(1);
      expect(f.store.all("SELECT id FROM memories")).toEqual([]);
      expect(f.robin.events()).toEqual([]);
    } finally {f.close();}
  }
});

test("all parts of a manual message stay private through resize, even with episode curation off",async()=>{
  const f=setup();
  try {
    for (const [i,text] of [content,"a".repeat(91_000)+content,"a".repeat(91_000)+content+" More.",content].entries()) {
      expect((await f.capture(text,i%2!==0)).accepted).toBe(1);
      const rows=f.heads();
      expect(rows.length).toBe(text.length>90_000 ? 2 : 1);
      expect(rows.every(e=>f.app.memory.visibility(e.id)==="private" && e.companion_curation===0)).toBe(true);
      expect(f.robin.events()).toEqual([]);
    }
  } finally {f.close();}
});

test("direct companion sources use private grants while independent ordinary REST capture keeps its scope",async()=>{
  for (const companion of [true,false]) {
    const f=setup(companion ? "agent:wren" : "user:alex");
    try {
      f.app.memory.event(f.wren.actor,{agent_id:"wren",thread_id,role:"user",author_id:"alex",
        client_id:"direct",event_id:"turn",revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,
        content,companion_curation:companion});
      expect(await f.worker.runOnce()).toBe(true);
      if(companion) {
        expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
        expect(f.robin.events()).toEqual([]);
        expect(await f.robin.read()).toBe("");
      } else {
        expect(f.calls[0].allowed_scopes).toContain("user:alex");
        expect(await f.robin.read()).toContain("choir practice");
      }
    } finally {f.close();}
  }
});

test("a pending capture from before the visibility marker stays private without a data migration",async()=>{
  for (const manual of [false,true]) {
    const f=setup("user:alex");
    try {
      if(manual)await f.capture(content,false);
      else f.app.memory.event(f.wren.actor,{agent_id:"wren",thread_id,role:"user",author_id:"alex",client_id:"direct",
        event_id:"legacy",revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,content,companion_curation:true});
      const [e]=f.heads();
      f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",e.id);
      expect(f.app.memory.visibility(e.id)).toBe("private");
      expect(f.wren.events()).toHaveLength(1);
      expect(f.robin.events()).toEqual([]);
      const p=await f.app.memory.recall(f.robin.actor,{agent_id:"robin",thread_id:"return",query:"choir practice",embedding_wait_ms:0});
      expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
      expect(await f.robin.read()).toBe("");
      expect(f.store.all("SELECT event_pk FROM memory_event_controls")).toEqual([]);
    } finally {f.close();}
  }
});

type Fixture=ReturnType<typeof setup>;
function direct(f:Fixture,event_id:string,text=content,companion_curation=false,agent_id="wren") {
  const row={agent_id,thread_id,role:"user",author_id:"alex",client_id:"direct",event_id,
    revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,content:text,companion_curation};
  f.app.memory.event(agent_id==="wren"?f.wren.actor:f.robin.actor,row);
  return row;
}

// Older services accepted these decisions with an ordinary shared grant.
// Construct their stored evidence directly, without running a provider or
// trying to reproduce those writes through the current service.
function publish(f:Fixture,e:any,scope:string,claim:Partial<Decision>={}) {
  const d={...assertion(e,scope),...claim};
  const id=f.worker.apply(e,d,undefined,"disabled",f.app.memory.authorize(f.wren.actor,"wren"));
  f.store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?",now(),e.job_id);
  f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
  return id;
}

test("previously published manual and companion evidence stays out of shared reads, history and worker inputs",async()=>{
  for (const manual of [true,false]) for (const scope of ["user:alex","business:alex"]) {
    const f=setup();
    try {
      if(manual)await f.capture(content,false);
      else direct(f,"legacy",content,true);
      const [e]=f.heads();
      f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",e.id);
      const id=publish(f,e,scope);
      const local=publish(f,e,"agent:wren");
      const memory=f.app.memory;
      expect(await f.wren.read()).toContain("choir practice");
      expect(memory.support({id:local})).toHaveLength(1);
      expect(memory.support({id})).toEqual([]);
      const robin=f.robin.actor;
      const snapshot=now();
      for(const retained of [true,false]) {
        if(!retained)f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",e.id);
        expect(f.robin.events()).toEqual([]);
        expect(await f.robin.read()).toBe("");
        const p=await memory.recall(robin,{agent_id:"robin",thread_id:"return",query:"choir practice",
          recorded_at:snapshot,embedding_wait_ms:0});
        expect(p.memories).toEqual([]);
        expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
        for(const owner_view of [true,false]) {
          const graph=memoryGraph(memory,robin,{agent_id:"robin",owner_view,include_history:true,recorded_at:snapshot});
          expect(graph.edges).toEqual([]);
          expect(graph.nodes).toEqual([]);
        }
        expect(()=>inspectMemory(memory,robin,{agent_id:"robin",memory_id:id})).toThrow(expect.objectContaining({code:"not_found"}));
        expect(memory.candidates(robin.workspace_id,[scope],"choir practice")).toEqual([]);
      }
      direct(f,"other","I supported a longer choir practice.",false,"robin");
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0].candidates).toEqual([]);
      expect(JSON.stringify(f.calls)).not.toContain("last one after");
      expect(f.store.one("SELECT event_pk FROM memory_supports WHERE memory_id=?",id)).toEqual({event_pk:e.id});
      expect(f.store.one("SELECT * FROM memory_event_controls WHERE event_pk=?",e.id)).toBeNull();
    } finally {f.close();}
  }
});

test("one public witness keeps a claim available without crediting a private source, even in a batch",async()=>{
  const f=setup("user:alex");
  try {
    direct(f,"hidden",content,true);
    const [e]=f.heads();
    f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",e.id);
    const id=publish(f,e,"user:alex");
    const separate=direct(f,"separate");
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.all("SELECT event_pk FROM memory_supports WHERE memory_id=?",id)).toHaveLength(2);
    const memory=f.app.memory,robin=f.robin.actor;
    const ids=[id];
    for (const name of ["Tuesday","Wednesday","Thursday"]) {
      direct(f,name,"I supported choir practice on "+name+".");
      const item=f.heads().find(x=>x.event_id===name);
      ids.push(publish(f,item,"user:alex"));
    }
    const batch=new EvidenceBatch(f.store,robin.workspace_id,["user:alex"],now());
    batch.prime(ids.map(id=>({id})));
    const witnesses=(s:any[])=>s.map(x=>x.event_id);
    expect(witnesses(batch.get(id)!.supports)).toEqual(["separate"]);
    expect(witnesses(batch.get(id)!.origins)).toEqual(["separate"]);
    expect(witnesses(memory.support({id}))).toEqual(["separate"]);
    const read=async()=>(await memory.recall(robin,{agent_id:"robin",thread_id:"return",query:"choir practice",
      token_budget:1200,embedding_wait_ms:0})).memories.find(m=>m.id===id);
    expect(witnesses((await read()).supports)).toEqual(["separate"]);
    const edges=memoryGraph(memory,robin,{agent_id:"robin",owner_view:true}).edges;
    expect(witnesses(edges.find(x=>x.id===id)!.sources)).toEqual(["separate"]);
    expect(witnesses(memory.candidates(robin.workspace_id,["user:alex"],"choir practice").find(x=>x.id===id)!.supports))
      .toEqual(["separate"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",robin.id);
    expect(await read()).toBeUndefined();
    f.store.run("INSERT INTO memory_grants VALUES(?,'user:alex','read')",robin.id);
    memory.event(f.wren.actor,{...separate,operation:"delete",revision:2});
    expect(await read()).toBeUndefined();
    expect(memory.support({id})).toEqual([]);
    expect(f.store.one("SELECT event_pk FROM memory_supports WHERE memory_id=?",id)).toEqual({event_pk:e.id});
  } finally {f.close();}
});

test("a private change and its alias cannot rewrite a public claim, including through entity equivalence",async()=>{
  const f=setup();
  try {
    const memory=f.app.memory,scope="user:alex",workspace=f.robin.actor.workspace_id;
    direct(f,"public","The Bluebird is kept at the quay.");
    const [original]=f.heads();
    const id=publish(f,original,scope,{subject:"Bluebird",predicate:"kept_at",object:"the quay"});
    direct(f,"hidden","Bluebird is really called Evening Star, also known as Silver Finch. It is kept on the river.",true);
    const secret=f.heads().find(e=>e.event_id==="hidden");
    f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",secret.id);
    const revised=publish(f,secret,scope,{subject:"Evening Star",predicate:"kept_at",object:"the river",
      entity_aliases:[{canonical:"Evening Star",aliases:["Bluebird","Silver Finch"]}],change:{type:"correction",target_ids:[id]}});
    const subject=(key:string)=>f.store.one("SELECT subject_id FROM memories WHERE id=?",key).subject_id;
    const from=subject(id),to=subject(revised);
    f.store.run("INSERT INTO memory_entity_equivalences VALUES (?,?,?,?,?,?)",workspace,scope,from,to,secret.id,now());
    expect(memory.canonicalEntity(workspace,scope,from)).toBe(from);
    expect(memory.entity(workspace,"Bluebird",[],[scope]).label).toBe("Bluebird");
    expect(memory.entity(workspace,"Silver Finch",[],[scope]).label).toBe("Silver Finch");
    const read=()=>memoryGraph(memory,f.robin.actor,{agent_id:"robin",include_history:true});
    const graph=read();
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({id,status:"active",object:"the quay"});
    expect(graph.changes).toEqual([]);
    expect(JSON.stringify(graph)).not.toContain("Evening Star");
    expect(JSON.stringify(graph)).not.toContain("the river");
    expect(memory.candidates(workspace,[scope],"Bluebird")[0]?.changes).toEqual([]);
    // An independent public proof still works. The private message cannot
    // invalidate that equivalence, either.
    f.store.run("INSERT INTO memory_entity_equivalences VALUES (?,?,?,?,?,?)",workspace,scope,from,to,original.id,now());
    f.store.run("INSERT INTO memory_entity_equivalence_invalidations VALUES (?,?,?,?,?,?,?,?,?)",
      workspace,scope,from,to,original.id,secret.id,"synthetic_check","synthetic",now());
    expect(memory.canonicalEntity(workspace,scope,from)).toBe(to);
    f.store.run("INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)","revision",original.id,id,null,"retraction",occurred_at,now());
    f.store.run("INSERT INTO memory_change_invalidations VALUES (?,?,?,?,?,?)",
      "revision",secret.job_id,f.wren.actor.id,"synthetic_check","synthetic",now());
    expect(read().edges[0]?.status).toBe("retracted");
    expect(read().changes).toMatchObject([{id:"revision",invalidated_at:null,invalidation_reason:null}]);
    expect(f.store.all("SELECT id FROM memory_changes")).toHaveLength(2);
  } finally { f.close(); }
});

test("an unmarked retelling inherits a private root or intermediate speaker through digestion, retention and edits",async()=>{
  for(const kind of ["root","reference","reply","ordinary"]) {
    const privacy=kind!=="ordinary";
    const f=setup(privacy?"agent:wren":"user:alex");
    try {
      const memory=f.app.memory;
      const base={agent_id:"wren",thread_id,role:"user",author_id:"alex",client_id:"direct",content,
        revision:1,operation:"upsert",occurred_at,observed_at:occurred_at};
      const record=(event_id:string,extra={})=>{
        memory.event(f.wren.actor,{...base,event_id,...extra});
        return f.heads().find(x=>x.event_id===event_id);
      };
      const visibility=(e:any)=>memory.visibility(e.id);
      const stored=(e:any)=>f.store.one("SELECT visibility FROM memory_event_controls WHERE event_pk=?",e.id)?.visibility;
      const prior=record("prior",{content:"I prefer boat rides."});
      publish(f,prior,"user:alex",{predicate:"prefers",object:"boat rides"});
      const read=async()=>(await memory.recall(f.robin.actor,{agent_id:"robin",thread_id:"return",
        query:"choir practice",token_budget:0,embedding_wait_ms:0})).freshness;
      const before=await read();
      const first=record("first",{companion_curation:privacy,evidence_root_ids:[kind==="root"?"custom":"direct:prior"]});
      publish(f,first,"agent:wren");
      const middle=record("middle",kind==="reply"?{role:"assistant",author_id:"agent:wren",
        causal_parent_ids:["direct:first"]}:{evidence_root_ids:[kind==="root"?"custom":"direct:first"]});
      publish(f,middle,"agent:wren");
      const last=record("last",{evidence_root_ids:["direct:middle"]});
      const expected=privacy?"private":undefined;
      expect(stored(middle),kind).toBe(expected);
      expect(stored(last),kind).toBe(expected);
      // A release without the marker could have retained every intermediate
      // ID after expiring the bodies. Only the prior public root survives
      // flattening in the reference and reply variants.
      f.store.run("DELETE FROM memory_event_controls");
      f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE event_id IN ('first','middle')");
      expect(visibility(middle),kind).toBe(expected);
      expect(visibility(last),kind).toBe(expected);
      expect(f.robin.events().some(x=>x.id===last.id),kind).toBe(!privacy);
      if(privacy)expect(await read(),kind).toEqual(before);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls[0].allowed_scopes.includes("user:alex"),kind).toBe(!privacy);
      expect((await f.robin.read()).includes("choir practice"),kind).toBe(!privacy);
      if(privacy) {
        // Reproduce a historical publication and then an edit that no
        // longer names the protected source. Neither may widen access.
        const id=publish(f,last,"user:alex");
        expect(memory.support({id})).toEqual([]);
        expect(await f.robin.read()).toBe("");
        expect(await read()).toEqual(before);
        const edit=record("last",{revision:2,evidence_root_ids:["replacement"]});
        expect(stored(edit)).toBe("private");
        expect(await read()).toEqual(before);
      }
    } finally {f.close();}
  }
});

test("a shared retelling needs a bounded dependency proof, even with no private root on its own row",()=>{
  const f=setup();
  try {
    const ids=f.store.transaction(()=>{
      const seen:string[]=[];
      for(let i=0;i<513;i++) {
        const name="retelling-"+i;
        direct(f,name);
        const id=f.store.one("SELECT event_pk FROM memory_heads WHERE workspace_id=? AND client_id='direct' AND event_id=?",
          f.wren.actor.workspace_id,name).event_pk;
        // Stage a long historical chain directly to keep the setup linear.
        if(i)f.store.run("INSERT INTO memory_source_references VALUES(?,?)",id,seen[i-1]);
        seen.push(id);
      }
      return seen;
    });
    expect(f.app.memory.visibility(ids[511])).toBeUndefined();
    expect(f.app.memory.visibility(ids[512])).toBe("private");
    f.store.run("UPDATE memory_events SET companion_curation=1 WHERE id=?",ids[0]);
    expect(f.app.memory.visibility(ids[511])).toBe("private");
  } finally {f.close();}
});

test("a reply cannot use row order to pick between two possible parents",()=>{
  const f=setup();
  try {
    const ordinary=direct(f,"duplicate");
    f.app.memory.event(f.wren.actor,{...ordinary,client_id:"private",companion_curation:true});
    for(const parent of ["duplicate","direct:duplicate","private:duplicate","missing"]) {
      const event_id="reply-"+parent;
      f.app.memory.event(f.wren.actor,{...ordinary,event_id,role:"assistant",author_id:"agent:wren",
        causal_parent_ids:[parent],evidence_root_ids:["root-"+parent]});
      const reply=f.heads().find(e=>e.event_id===event_id);
      expect(f.app.memory.visibility(reply.id),parent).toBe(parent==="direct:duplicate"?undefined:"private");
    }
  } finally {f.close();}
});

test("a direct edit predating private controls keeps the first companion audience after raw expiry",async()=>{
  const f=setup();
  try {
    const initial=direct(f,"turn",content,true);
    const memory=f.app.memory;
    memory.event(f.wren.actor,{...initial,revision:2,companion_curation:false,content:content+" I still do."});
    // Both revisions were written before control rows existed. Only the
    // superseded revision still carries the companion flag.
    f.store.run("DELETE FROM memory_event_controls");
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE revision=1");
    f.store.run("UPDATE memory_events SET companion_curation=0 WHERE revision=2");
    const [edit]=f.heads();
    expect(edit.companion_curation).toBe(0);
    expect(memory.visibility(edit.id)).toBe("private");
    expect(f.robin.events()).toEqual([]);
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
    const id=publish(f,edit,"user:alex");
    expect(memory.support({id})).toEqual([]);
    expect(await f.robin.read()).toBe("");
    expect(await f.wren.read()).toContain("choir practice");
  } finally {f.close();}
});

for(const root of ["later","direct:later"]) {
  test("a private source arriving before digestion narrows an earlier explicit retelling of "+root,async()=>{
    const f=setup();
    try {
      const memory=f.app.memory;
      memory.event(f.wren.actor,{agent_id:"wren",thread_id,role:"user",author_id:"alex",client_id:"direct",
        event_id:"early",revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,
        content,evidence_root_ids:[root]});
      const [early]=f.heads();
      const later=direct(f,"later",content,true);
      expect(memory.visibility(early.id)).toBe("private");
      expect(f.robin.events()).toEqual([]);
      const pending=await memory.recall(f.robin.actor,{agent_id:"robin",thread_id:"return",query:"choir practice",
        token_budget:0,embedding_wait_ms:0});
      expect(pending.freshness).toMatchObject({pending_count:0,latest_accepted_at:null});
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls[0].event.event_id).toBe("early");
      expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
      // An older worker could have saved a shared witness with a different
      // root at digestion. Losing the parent cannot make it public again.
      const id=publish(f,early,"user:alex");
      expect(memory.support({id})).toEqual([]);
      expect(await f.robin.read()).toBe("");
      memory.event(f.wren.actor,{...later,revision:2,operation:"delete"});
      expect(memory.support({id})).toEqual([]);
      expect(await f.robin.read()).toBe("");
      expect(await f.wren.read()).toBe("");
    } finally {f.close();}
  });
}

test("deleting a retelling cannot withdraw a later source's own generated identity",async()=>{
  for (const history of [false,true]) for (const resolved of [false,true]) {
    const f=setup();
    try {
      const memory=f.app.memory;
      const root="direct:later";
      const early={agent_id:"wren",thread_id,role:"user",author_id:"alex",client_id:"direct",
        event_id:"early",revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,
        content,evidence_root_ids:[root]};
      memory.event(f.wren.actor,early);
      const [copy]=f.heads();
      const erase=()=>memory.event(f.wren.actor,{...early,evidence_root_ids:[],revision:2,operation:"delete"});
      if(!resolved)erase();
      direct(f,"later",content,true);
      const original=f.heads().find(e=>e.event_id==="later");
      if(history && resolved) {
        // An older release let the first explicit reference claim a
        // generated identity before the source arrived.
        f.store.run("UPDATE memory_roots SET owner_event_pk=? WHERE root_id=?",copy.id,root);
      }
      if(resolved)erase();
      expect(f.store.one("SELECT owner_event_pk,forgotten_at FROM memory_roots WHERE root_id=?",root))
        .toEqual({owner_event_pk:original.id,forgotten_at:null});
      expect(f.heads().map(e=>[e.id,e.status,e.content])).toEqual([[original.id,"pending",content]]);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls.map(c=>c.event.event_id)).toEqual(["later"]);
      expect(await f.wren.read()).toContain("choir practice");
      expect(await f.robin.read()).toBe("");
    } finally {f.close();}
  }
});

test("a bare parent resolved during digestion stays bound when another client later uses that ID",async()=>{
  for (const old of [false,true]) {
    const f=setup();
    try {
      const memory=f.app.memory;
      memory.event(f.wren.actor,{agent_id:"wren",thread_id,role:"user",author_id:"alex",client_id:"direct",
        event_id:"early",revision:1,operation:"upsert",occurred_at,observed_at:occurred_at,
        content,evidence_root_ids:["later"]});
      const [copy]=f.heads();
      const later=direct(f,"later",content,true);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls[0].allowed_scopes).toEqual(["agent:wren"]);
      expect(f.store.one("SELECT roots_json FROM memory_supports WHERE event_pk=?",copy.id)?.roots_json)
        .toEqual('["direct:later"]');
      // Earlier workers retained the digested roots without retaining
      // the late intermediate reference itself.
      if(old)f.store.run("DELETE FROM memory_source_references WHERE event_pk=?",copy.id);
      else expect(f.store.one("SELECT source_pk FROM memory_source_references WHERE event_pk=?",copy.id)?.source_pk)
        .toBe(f.heads().find(e=>e.event_id==="later").id);
      memory.event(f.wren.actor,{...later,client_id:"other",companion_curation:false,content:"A different message."});
      expect(await f.robin.read()).toBe("");
      memory.event(f.wren.actor,{...later,revision:2,operation:"delete"});
      expect(f.store.one("SELECT status,content FROM memory_events WHERE id=?",copy.id))
        .toEqual({status:"forgotten",content:null});
      expect(f.store.all("SELECT memory_id FROM memory_supports")).toEqual([]);
      expect(f.heads().find(e=>e.client_id==="other").content).toBe("A different message.");
    } finally {f.close();}
  }
});

test("private-only legacy matches cannot displace a shared fact before recall and curation limits",async()=>{
  const f=setup("user:alex");
  try {
    const memory=f.app.memory,workspace=f.robin.actor.workspace_id;
    direct(f,"ordinary");
    const [ordinary]=f.heads();
    const id=publish(f,ordinary,"user:alex");
    const candidates=()=>memory.candidates(workspace,["user:alex"],"choir practice").map(c=>c.id);
    const before=await f.robin.read();
    expect(before).toContain("choir practice");
    expect(candidates()).toEqual([id]);
    // Each shorter account outranks the shared statement in word search.
    // A full lexical window still has just one eligible result.
    f.store.transaction(()=>{
      for(let i=0;i<96;i++) {
        const {event_id}=direct(f,"old-"+i,"I supported choir practice "+i+".",true);
        const source=f.store.one("SELECT * FROM memory_events WHERE workspace_id=? AND client_id='direct' AND event_id=?",
          workspace,event_id);
        f.store.run("DELETE FROM memory_event_controls WHERE event_pk=?",source.id);
        publish(f,source,"user:alex");
      }
    });
    expect(memoryGraph(memory,f.robin.actor,{agent_id:"robin",owner_view:true}).edges.map(e=>e.id)).toEqual([id]);
    expect({recall:await f.robin.read(),candidates:candidates()}).toEqual({recall:before,candidates:[id]});
  } finally {f.close();}
});
