import {test,expect} from "bun:test";
import {join} from "node:path";
import {lab,at,first,question,script} from "./connect-lab.ts";
import {request,PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";

const e={session:"one",source:"m",occurred_at:at,producer:"owner_input" as const,visibility:"shared" as const,text:first};
async function setup(){
  const f=await lab();
  const a=await f.bind("hermes"),b=await f.bind("paradev"),c=await f.bind("portable");
  const d=await f.bind("hermes","hermes","personal",f.other);
  const x=await f.bind("claude-code","claude-code","private");
  a.client.capture(e);await a.client.box.flush();await f.drain();
  const initial=f.store.one("SELECT * FROM memories");
  function inspect(id=initial.id,as=b,extra={}){
    return request(as.c,"/v1/memory/inspect",2500,JSON.stringify({agent_id:as.c.agent_id,memory_id:id,...extra}));
  }
  const base=(as=b)=>({agent_id:as.c.agent_id,protocol:PROTOCOL,client_id:as.c.client_id});
  const post=(path:string,body:any,as=b,key:string=crypto.randomUUID())=>
    request(as.c,"/v1/memory/"+path,2500,JSON.stringify({...base(as),...body}),key);
  const recall=async(as=c,extra={})=>(await f.call("POST","/v1/recall",{agent_id:as.c.agent_id,thread_id:"q",query:question,...extra},as.c.token)).body.data;
  const change=(preview:any,object:string)=>({memory_id:preview.memory_id,scope:preview.scope,expected_sha256:preview.proof_sha256,
    change:"correction",object,statement:"I actually prefer "+object+" for breakfast."});
  const forget=(preview:any)=>({memory_id:preview.memory_id,scope:preview.scope,expected_sha256:preview.proof_sha256});
  return {...f,a,b,c,d,x,initial,inspect,base,post,recall,change,forget};
}

test("inspection and declared correction use current proof and both grants, preserve time and distinguish source authority",async()=>{
  const f=await setup();
  try{
    const {initial,b,c}=f;
    const result=await f.inspect();
    expect(result.status).toBe(200);
    const p=result.data;
    expect(p).toMatchObject({memory_id:initial.id,scope:"user:alex",effective:true,withdrawal:{sources:1},kind:"assertion"});
    expect(p.supports[0]).toMatchObject({client_id:"hermes",author_id:"alex",occurred_at:at,method:"curation"});
    expect((await f.inspect(initial.id,f.d)).status).toBe(404);
    expect((await f.inspect(initial.id,f.x)).status).toBe(404);
    expect((await f.inspect(initial.id,b,{agent_id:"hermes"})).status).toBe(403);
    expect((await f.call("POST","/v1/memory/inspect",{agent_id:b.c.agent_id,memory_id:initial.id})).status).toBe(403);
    const body=f.change(p,"jasmine tea");
    expect((await f.call("POST","/v1/memory/correct",{...f.base(),...body},b.c.token)).status).toBe(403);
    for(const extra of [{statement:"A different statement."},{change:"overwrite"},{role:"user"},{object:""}])
      expect((await f.post("correct",{...body,...extra})).status).toBe(400);
    expect((await f.post("correct",{...body,expected_sha256:"0".repeat(64)})).status).toBe(409);
    const recorded_at=new Date().toISOString();
    await Bun.sleep(4);
    const correction=await f.post("correct",body,b,"same");
    expect(correction.status).toBe(200);
    expect((await f.post("correct",body,b,"same")).data).toMatchObject({idempotent_replay:true});
    expect((await f.post("correct",body)).status).toBe(409);
    expect(f.seen).toHaveLength(1);
    const current=await f.recall();
    expect(current.memories.map((m:any)=>m.object)).toEqual(["jasmine tea"]);
    expect(current.memories[0].corrections[0].meaning).toBe("never_true_not_former_state");
    expect((await f.recall(c,{recorded_at})).memories.map((m:any)=>m.id)).toEqual([initial.id]);
    const p2=(await f.inspect(correction.data.memory_id,c)).data;
    expect(p2.supports[0]).toMatchObject({client_id:"paradev",author_id:"alex",method:"owner_assertion"});
    expect((await f.inspect()).data.effective).toBe(false);
    const a=await f.post("correct",{...f.change(p2,"mint tea"),change:"state_change",effective_at:"2026-03-01T00:00:00Z"},c);
    expect(a.status).toBe(200);
    expect((await f.recall()).memories.map((m:any)=>m.object)).toEqual(["mint tea"]);
    expect((await f.recall(c,{valid_at:"2026-02-15T00:00:00Z"})).memories.map((m:any)=>m.object)).toEqual(["jasmine tea"]);
    const job=await f.call("POST","/v1/memory/jobs/"+a.data.job_id+"/reprocess",{agent_id:c.c.agent_id,expected_revision:1,reason_code:"no_inference"},c.c.token);
    expect(job.status).toBe(409);
    const preview=(await f.inspect(a.data.memory_id,c)).data;
    expect(preview.withdrawal.sources).toBe(3);
    const revoke=(actions:string[])=>f.call("POST","/v1/memory/grants",{principal_id:b.binding.principal_id,scope:initial.scope,actions});
    await revoke(["read"]);
    expect((await f.post("correct",body,b,"same")).status).toBe(403);
    expect((await f.post("forget",f.forget(preview))).status).toBe(403);
    await revoke([]);
    expect((await f.inspect(preview.memory_id,b)).status).toBe(404);
    expect((await f.recall(b)).memories).toHaveLength(0);
    expect((await f.post("forget",f.forget(p),c)).status).toBe(409);
    expect((await f.post("forget",f.forget(preview),c,"forget")).data).toMatchObject({forgotten:3});
    expect((await f.post("forget",f.forget(preview),c,"forget")).data.idempotent_replay).toBe(true);
    expect((await f.inspect(initial.id,c)).status).toBe(404);
    expect((await f.recall()).context).toBe("");
    expect((await f.recall(c,{recorded_at})).context).toBe("");
    for(const table of ["memories","memory_changes","memory_supports","memory_alias_sources","memory_vector_buckets","memory_entities"])
      expect(f.store.one("SELECT count(*) n FROM "+table).n).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL OR metadata_json IS NOT NULL").n).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memory_versions WHERE snapshot_json IS NOT NULL").n).toBe(0);
    expect(f.a.client.capture({...e,text:"A delayed edit.",revision:500})).toBe("captured");
    await f.a.client.box.flush();await f.drain();
    expect(f.a.client.box.status().outbox.stale).toBe(1);
    expect(f.seen).toHaveLength(1);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
    expect((await f.a.client.doctor()).last_job?.current).toBe(false);
  }finally{f.close()}
});

test("regrant is a generation fence across clocks and offline outboxes, explicit reauthorization cannot replay an old event",async()=>{
  const f=await setup();
  try{
    const {a}=f;
    a.client.capture({...e,source:"delayed",occurred_at:"2099-01-01T00:00:00.000Z"});
    const actions=(actions:string[])=>f.call("POST","/v1/memory/grants",{principal_id:a.binding.principal_id,scope:"user:alex",actions});
    await actions(["read"]);
    await actions(["read","write","delete"]);
    expect(await a.client.box.flush()).toBe(0);
    expect(a.client.box.status().blocked).toBe("grant_denied");
    expect((await a.client.doctor()).reauthorization_required).toBe(true);
    const r=await a.run([process.execPath,join(script,"connect.ts"),"reauthorize",a.file,a.state],"");
    expect(JSON.parse(r.out)).toMatchObject({connected:true,withheld:1});
    expect(await a.client.box.flush()).toBe(0);
    expect(a.client.capture({...e,source:"new"})).toBe("captured");
    expect(await a.client.box.flush()).toBe(1);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
  }finally{f.close()}
});

test("a source also used for identity in another scope cannot be withdrawn or diagnosed as a single-scope event",async()=>{
  const f=await setup();
  try{
    const {initial,a}=f;
    const before=(await f.inspect()).data;
    const source=f.store.one("SELECT * FROM memory_events");
    const actor=f.store.authenticate(a.c.token);
    // A legacy decision can leave an alias behind after a separate support
    // was repaired. The remaining assertion is no longer its only effect.
    f.store.run("INSERT INTO memory_alias_sources VALUES(?,?,?,?,?)",
      actor.workspace_id,"business:alex","other-name",initial.subject_id,source.id);
    expect((await f.inspect()).data.withdrawal).toBeNull();
    expect((await f.post("forget",f.forget(before))).status).toBe(409);
    expect((await a.client.doctor()).latest?.owner_input?.status).toBe("unavailable");
    expect(f.app.memory.events(actor,"hermes")).toHaveLength(0);
    expect((await f.recall(a)).freshness.latest_accepted_at).toBeNull();
    expect(a.client.capture({...e,operation:"delete",revision:2,text:""})).toBe("captured");
    expect(await a.client.box.flush()).toBe(0);
    expect(a.client.box.status().blocked).toBe("grant_denied");
    expect(f.store.one("SELECT count(*) n FROM memory_alias_sources WHERE scope='business:alex'").n).toBe(1);
  }finally{f.close()}
});

test("installed operator CLI uses the preview proof, grants and revokes without leaking credentials",async()=>{
  const {install}=await import("../scripts/install-client.ts");
  const f=await setup();
  try {
    const {c}=f;
    const stage=await install({action:"stage",home:c.home,host:"portable"});
    const dir=join(c.home,".config/the-atlas/portable");
    expect(stage.revision).toBeTruthy();
    async function run(cmd:string,rest:string[],input:any={},manage=false){
      const r=await c.run([join(dir,"bun"),join(dir,"current/connect.js"),cmd,
        ...(manage?[c.admin,f.url]:[c.file,c.state]),...rest],input);
      expect(r.err).toBe("");
      for(const secret of [c.c.token,c.c.capture_key!,f.owner.token])expect(r.out).not.toContain(secret);
      return JSON.parse(r.out);
    }
    const doctor=await run("doctor",[]);
    expect(doctor.connected).toBe(true);
    expect(JSON.stringify(doctor)).not.toContain("bergamot");
    const a=await run("why",[f.initial.id]);
    const args=(p:any)=>[p.memory_id,p.scope,p.proof_sha256];
    const b=await run("correct",args(a),{statement:"My new preference is lavender tea.",object:"lavender tea",change:"state_change"});
    expect(b.method).toBe("owner_assertion");
    const p=await run("why",[b.memory_id]);
    expect(p.withdrawal.sources).toBe(2);
    expect((await run("forget",args(p))).forgotten).toBe(2);
    expect((await run("why",[b.memory_id])).error).toBe("not_found");
    expect((await run("grants",[doctor.principal,"user:alex","none"],{},true)).actions).toEqual([]);
    expect((await run("doctor",[])).grants.read).toEqual(["agent:portable"]);
    expect((await run("revoke",[doctor.credential],{},true)).revoked).toBe(true);
    expect((await run("doctor",[])).code).toBe("unauthorized");
  }finally{f.close()}
});
