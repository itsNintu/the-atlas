import { test, expect } from "bun:test";
import { hash, id, now } from "../src/store.ts";
import { fixture } from "./helpers.ts";

async function setup() {
  const f = await fixture();
  const token = id("test"), key = id("capture"), client_id = "demo", agent_id = "personal";
  const protocol = "atlas-connect-v1";
  const connector = { protocol, client_id, proof_hash: hash(key), sharing: "personal" };
  const provision = (extra = {}) => f.call("POST", "/v1/memory/agents", {
    agent_id, name: "Synthetic", token_hash: hash(token), connector, ...extra,
  });
  const r = await provision();
  expect(r.status).toBe(200);
  expect(JSON.stringify(r)).not.toContain(hash(key));
  const event = { protocol, client_id, agent_id, event_id: "one", thread_id: "turns", producer: "owner_input",
    occurred_at: now(), observed_at: now(), content: "I like citrus tea.", revision: 1, operation: "upsert" };
  async function post(body: any, proof = key, request = id("test")) {
    const response = await f.app.fetch(new Request("http://localhost/v1/events",{
      method:"POST",body:JSON.stringify(body),
      headers:{"Content-Type":"application/json","Idempotency-Key":request,Authorization:"Bearer "+token,"X-Atlas-Capture-Key":proof},
    }));
    return { status:response.status, body:await response.json() as any };
  }
  const read = (path:string, actor=token)=>f.call("GET","/v1/memory/"+path,undefined,actor);
  return {...f, provision, post, read, event, key, token, agent_id, principal:r.body.data.principal_id};
}
test("discovery is binding-scoped, cannot elevate or restore grants and never discloses proof",async()=>{
  const f = await setup();
  try {
    const discovery = await f.read("connector");
    expect(discovery.status).toBe(200);
    expect(discovery.body.data).toMatchObject({protocol:f.event.protocol,client_id:"demo",agent_id:f.agent_id,
      workspace_id:f.owner.workspace_id,principal_id:f.principal,token_budget:1200});
    expect(discovery.body.data.grants.read.sort()).toEqual(["agent:personal","user:alex"]);
    expect(JSON.stringify(discovery)).not.toContain(hash(f.key));
    expect((await f.read("connector",f.owner.token)).status).toBe(403);
    expect((await f.read("connector",f.other.token)).status).toBe(403);
    expect((await f.provision({agent_id:"second",token_hash:hash(id("other")),connector:{protocol:"future"}})).status).toBe(400);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='write'",f.principal);
    await f.call("POST","/v1/memory/bind",{principal_id:f.principal,agent_id:f.agent_id});
    expect((await f.post(f.event)).status).toBe(403);
    expect((await f.read("connector")).body.data.grants.write).toEqual([]);
  } finally { f.store.close(); }
});
test("origin is server-bound and proof required even on replay, typed envelopes fail closed",async()=>{
  const f=await setup();
  try {
    const r=await f.post(f.event,f.key,"same");
    expect(r.status).toBe(200);
    const receipt=r.body.data;
    expect(receipt).toMatchObject({durable:true,status:"accepted",event_id:"one",revision:1});
    expect((await f.post(f.event,"wrong","same")).status).toBe(403);
    expect((await f.post(f.event,f.key,"same")).body.data.idempotent_replay).toBe(true);
    for(const extra of [{role:"user"},{author_id:"alex"},{producer:"tool"},{producer:"peer_message"},{metadata:{display:"Alex"}},
      {client_id:"unbound"},{agent_id:"unbound"},{protocol:"future"},{protocol:undefined},{content:[]},{content:""}])
      expect([400,403]).toContain((await f.post({...f.event,...extra})).status);
    expect(f.store.one("SELECT role,author_id FROM memory_events")).toEqual({role:"user",author_id:"alex"});
    expect((await f.post({...f.event,producer:"assistant_reply",event_id:"reply"})).status).toBe(200);
    expect(f.store.one("SELECT role,author_id FROM memory_events WHERE event_id='reply'")).toEqual({role:"assistant",author_id:"agent:personal"});
    expect((await f.post({...f.event,revision:2,producer:"assistant_reply"})).status).toBe(409);
    const state=await f.read("jobs/"+receipt.job_id);
    expect(state.body.data).toMatchObject({job_id:receipt.job_id,status:"queued",current:true,learned:0});
    expect(JSON.stringify(state)).not.toContain("citrus");
    expect((await f.read("jobs/"+receipt.job_id,f.owner.token)).status).toBe(403);
  } finally { f.store.close(); }
});
test("scope revocation applies to shared submissions, old write receipts, revisions and deletes",async()=>{
  const f=await setup();
  try {
    const shared={...f.event,visibility:"shared"};
    expect((await f.post(shared,f.key,"same")).status).toBe(200);
    const body={principal_id:f.principal,scope:"user:alex",actions:["read"]};
    const grant=(options={},token=f.owner.token)=>f.call("POST","/v1/memory/grants",{...body,...options},token);
    expect((await grant({},f.token)).status).toBe(403);
    expect((await grant({},f.other.token)).status).toBe(404);
    for (const scope of ["business:alex","agent:other","space:demo"])
      expect((await grant({scope})).status).toBe(400);
    expect((await grant({actions:["not-an-action"]})).status).toBe(400);
    expect((await grant()).status).toBe(200);
    expect((await f.post(shared,f.key,"same")).status).toBe(403);
    expect((await f.post({...f.event,revision:2})).status).toBe(403);
    expect((await f.post({...f.event,revision:2,operation:"delete",content:""})).status).toBe(403);
    expect((await f.post({...shared,event_id:"other"})).status).toBe(403);
    expect((await f.post({...f.event,event_id:"my-private-event"})).status).toBe(200);
    expect(f.store.one("SELECT status FROM memory_jobs ORDER BY rowid LIMIT 1").status).toBe("cancelled");
    expect((await grant({actions:[]})).status).toBe(200);
    expect((await f.read("connector")).body.data.grants.read).toEqual(["agent:personal"]);
    expect((await grant({scope:"agent:personal",actions:[]})).status).toBe(200);
    expect((await f.read("connector")).status).toBe(403);
  }finally{f.store.close()}
});
test("upserts may narrow a logical source but a later edit cannot publish private speech",async()=>{
  const f=await setup();
  try{
    const shared={...f.event,visibility:"shared"};
    expect((await f.post(shared)).status).toBe(200);
    expect((await f.post({...f.event,revision:2,visibility:"private"})).status).toBe(200);
    expect((await f.post({...shared,revision:3})).status).toBe(409);
    expect((await f.post({...shared,event_id:"other"})).status).toBe(200);
    const head=f.store.one("SELECT revision FROM memory_heads WHERE event_id='one'");
    expect(head.revision).toBe(2);
    expect((await f.post({...f.event,revision:3,operation:"delete",content:""})).status).toBe(200);
  }finally{f.store.close()}
});
test("legacy writers cannot adopt a protected source root or use an event alias to taint a connector",async()=>{
  const f=await setup();
  try{
    expect((await f.post(f.event)).status).toBe(200);
    const root=f.store.one("SELECT root_id FROM memory_roots").root_id;
    const a=f.store.authenticate(f.owner.token);
    f.app.memory.bind(a,a.id,"legacy");
    for (const alias of [root,"one","demo:one"]) {
      const event={client_id:"legacy",event_id:"copied",agent_id:"legacy",role:"user",author_id:"alex",content:"A discussion",
        operation:"upsert",thread_id:"t",revision:1,occurred_at:now(),observed_at:now(),evidence_root_ids:[alias]};
      expect((await f.call("POST","/v1/events",event)).status).toBe(403);
    }
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close()}
});

test("a later connector identity cannot take over a different principal's custom legacy root",async()=>{
  const f=await setup();
  try {
    const a=f.store.authenticate(f.owner.token);
    f.app.memory.bind(a,a.id,"legacy");
    for (const root of ["one","demo:one"]) {
      const event={client_id:"legacy",event_id:"custom-"+root,agent_id:"legacy",role:"user",author_id:"alex",
        content:"I finished the station clock.",operation:"upsert",thread_id:"t",revision:1,
        occurred_at:now(),observed_at:now(),evidence_root_ids:[root]};
      expect((await f.call("POST","/v1/events",event)).status).toBe(200);
    }
    expect((await f.post(f.event)).status).toBe(200);
    expect((await f.post({...f.event,revision:2,operation:"delete",content:""})).status).toBe(200);
    const rows=f.store.all("SELECT status,content FROM memory_events WHERE client_id='legacy'");
    expect(rows).toEqual(Array(2).fill({status:"pending",content:"I finished the station clock."}));
  } finally {f.store.close();}
});
