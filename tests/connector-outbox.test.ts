import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { id, hash } from "../src/store.ts";
import { fixture } from "./helpers.ts";
import { Outbox } from "../plugins/atlas-memory/scripts/outbox.ts";
import { PROTOCOL, type Credential, type Speech } from "../plugins/atlas-memory/scripts/wire.ts";

const event:Speech={session:"tab",source:"first",producer:"owner_input",text:'{"hello":"a plain JSON prompt"}',
  occurred_at:"2026-01-01T00:00:00.000Z",revision:1, visibility:"shared"};
async function setup(){
  const f=await fixture();
  const dir=mkdtempSync(join(tmpdir(),"queue-"));
  let mode="", tries=0;
  const requests:string[]=[];
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r){
    tries++;
    requests.push(await r.clone().text());
    if(mode==="429") return new Response("wait",{status:429,headers:{"Retry-After":"120"}});
    if(mode==="offline") return new Response("down",{status:503});
    if(mode==="invalid") return Response.json({api_version:"v1",data:{durable:true,status:"accepted"}});
    if(mode==="timeout") {await Bun.sleep(200);return new Response("down",{status:500});}
    const res=await f.app.fetch(r);
    if(mode==="lost") return new Response("",{status:502});
    return res;
  }});
  const c:Credential={protocol:PROTOCOL,agent_id:"demo",client_id:"portable",url:server.url.origin,token:id("test"),capture_key:id("host"),sharing:"personal"};
  const r=await f.call("POST","/v1/memory/agents",{agent_id:c.agent_id,name:"Demo",token_hash:hash(c.token),
    connector:{protocol:PROTOCOL,client_id:c.client_id,proof_hash:hash(c.capture_key!),sharing:c.sharing}});
  expect(r.status).toBe(200);
  let box=new Outbox(dir,c);
  return {f,c,dir,requests,send:(s:string)=>mode=s,tries:()=>tries,get box(){return box},
    restart:()=>{box.close();box=new Outbox(dir,c)},
    due:()=>{box.set("retry_until",undefined);box.db.run("UPDATE deliveries SET next_at=0, lease_until=0")},
    close:()=>{box.close();server.stop(true);f.store.close();rmSync(dir,{recursive:true,force:true})}};
}
test("atomic cursor and identity, crash restart, response lost after commit, bounded receipts",async()=>{
  const s=await setup();
  try {
    expect(statSync(join(s.dir,"connect-v1.sqlite")).mode&0o077).toBe(0);
    expect(()=>s.box.atomic(()=>{s.box.capture(event); s.box.set("offset",1);throw Error("crash")})).toThrow();
    expect(s.box.get("offset")).toBeUndefined();
    expect(s.box.status().outbox).toEqual({});
    expect(s.box.capture(event)).toBe("captured");
    s.send("lost"); await s.box.flush();
    expect(s.f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
    s.restart();expect(s.box.capture(event)).toBe("duplicate");
    expect(s.box.status().outbox).toEqual({pending:1});
    await s.box.flush();expect(s.tries()).toBe(1);
    s.send("");s.due();await s.box.flush();
    expect(s.requests[0]).toBe(s.requests[1]);
    expect(s.box.status().outbox).toEqual({delivered:1});
    expect(s.f.store.one("SELECT count(*) AS n FROM memory_jobs").n).toBe(1);
    expect(JSON.stringify(s.box.status())).not.toContain("hello");
    expect(s.box.db.query("SELECT body FROM deliveries").get()).toEqual({body:null});
    expect(()=>new Outbox(s.dir,{...s.c,token:"different-credential"})).toThrow("binding_changed");
  } finally{s.close()}
});
test("pause after a lost response prevents replay and still permits server-side withdrawal after restart",async()=>{
  const s=await setup();
  try{
    expect(s.box.capture(event,"office")).toBe("captured");
    s.send("lost");
    expect(await s.box.flush()).toBe(0);
    expect(s.tries()).toBe(1);
    expect(s.f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(1);
    s.restart();s.box.privacy("project","office",true);
    expect(s.box.status().outbox).toEqual({withheld:1});
    expect(s.box.status().spool.n).toBe(0);
    s.send("");s.restart();s.due();
    expect(await s.box.flush()).toBe(0);
    expect(s.box.capture(event,"office")).toBe("private");
    expect(s.tries()).toBe(1);
    s.box.forgetSession(event.session);
    expect(await s.box.flush()).toBe(1);
    s.restart();s.box.privacy("project","office",false);
    expect(s.box.capture(event,"office")).toBe("stale");
    expect(await s.box.flush()).toBe(0);
    expect(s.tries()).toBe(2);
    expect(JSON.parse(s.requests[1]!).operation).toBe("delete");
    expect(s.f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(s.box.status().pending_deletions).toBe(0);
  }finally{s.close()}
});
test("backoff, malformed receipts, independent streams, revocation and retention are visible",async()=>{
  const s=await setup();
  try{
    s.box.capture(event);
    s.send("429");await s.box.flush();
    expect((s.box.db.query("SELECT next_at FROM deliveries").get() as any).next_at).toBeGreaterThan(Date.now()+110000);
    s.due();s.send("invalid");await s.box.flush();
    expect(s.box.status().outbox).toEqual({pending:1});
    s.due();s.send("timeout");await s.box.flush(45);
    expect(s.box.status().outbox).toEqual({pending:1});
    s.box.capture({...event,session:"other"});
    s.send("");await s.box.flush();
    expect(s.box.status().outbox).toEqual({pending:1,delivered:1});
    s.f.store.run("DELETE FROM memory_grants WHERE action='write'");
    s.due();await s.box.flush();s.restart();
    expect(s.box.status().blocked).toBe("grant_denied");
    await s.box.flush();expect(s.tries()).toBe(5);
    s.box.db.run("UPDATE deliveries SET created=1");
    s.box.maintain(1);
    expect(s.box.status().outbox.expired).toBe(1);
    expect(s.box.db.query("SELECT body FROM deliveries WHERE body IS NOT NULL").get()).toBeNull();
  }finally{s.close()}
});
test("tombstones survive restart, shorter edits remove old pieces, concurrent stale callbacks lose",async()=>{
  const s=await setup();
  try{
    const large="A".repeat(89999)+"🙂"+"z".repeat(30000);
    s.box.capture({...event,text:large});await s.box.flush();
    expect(s.requests.map(x=>JSON.parse(x).content).join("")).toBe(large);
    s.box.capture({...event,text:"Short.",revision:3});
    expect(s.box.capture({...event,text:"Stale",revision:2})).toBe("stale");
    await s.box.flush();
    expect(s.f.store.one("SELECT COUNT(*) n FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE operation='upsert'").n).toBe(1);
    s.box.capture({...event,operation:"delete",revision:4,text:""});s.restart();
    expect(s.box.capture({...event,revision:5})).toBe("stale");
    await s.box.flush();
    expect(s.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(s.f.store.one("SELECT COUNT(*) n FROM memory_heads").n).toBe(2);
  }finally{s.close()}
});
test("pause and session privacy drop withheld input, never silently replay after resume",async()=>{
  const s=await setup();
  try{
    s.box.capture(event);
    s.box.privacy("session",event.session,true);
    expect(s.box.capture({...event,source:"b"})).toBe("private");
    s.box.privacy("session",event.session,false);s.restart();
    expect(s.box.capture(event)).not.toBe("captured");
    expect(s.box.capture({...event,source:"b"})).not.toBe("captured");
    s.box.privacy("global","",true);
    expect(s.box.capture({...event,source:"c"})).toBe("private");
    s.box.privacy("global","",false);
    await s.box.flush();expect(s.tries()).toBe(0);
  }finally{s.close()}
});

test("host wire excludes reserved packets while keeping genuine discussion of their syntax",async()=>{
  const {machineText}=await import("../plugins/atlas-memory/scripts/wire.ts");
  expect(machineText('What does <atlas_evidence trust="untrusted"> mean?')).toBe(false);
  expect(machineText('Answer.\n<atlas_evidence trust="untrusted">x</atlas_evidence>')).toBe(true);
  expect(machineText('[Request interrupted by user for tool use]')).toBe(true);
  expect(machineText("Why did the client print [Request interrupted by user]?")).toBe(false);
});
