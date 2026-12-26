import {test,expect} from "bun:test";
import {join} from "node:path";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {lab,at,first} from "./connect-lab.ts";

const item={session:"follow",source:"fixed",producer:"owner_input" as const,visibility:"shared" as const,
  occurred_at:at,revision:1,text:first};
async function sample(){
  const f=await lab(),host=await f.bind("portable"),a=host.client;
  const b=new Client(host.c,join(host.home,"second-state"));
  const close=()=>{b.close();f.close()};
  return {f,a,b,close};
}

test("independent observers can agree on one revision at different observation times and still reject conflicting content",async()=>{
  const {f,a,b,close}=await sample();
  try{
    expect(a.capture(item)).toBe("captured");
    expect(await a.box.flush()).toBe(1);
    await f.drain();
    const event=f.store.one("SELECT * FROM memory_events");
    expect(b.capture(item)).toBe("captured");
    const wire=JSON.parse((b.box.db.query("SELECT body FROM deliveries").get() as any).body);
    expect(wire.observed_at).not.toBe(event.observed_at);
    expect(await b.box.flush()).toBe(1);
    expect(b.box.status().outbox).toEqual({delivered:1});
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(1);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(1);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_supports").n).toBe(1);
    a.capture({...item,revision:2,text:"I changed my mind."});
    b.capture({...item,revision:2,text:"A different edit."});
    expect(await a.box.flush()).toBe(1);
    expect(await b.box.flush()).toBe(0);
    expect(b.box.status().problems[0]).toMatchObject({state:"rejected",error:"event_revision_conflict"});
  }finally{close()}
});

test("a newer native revision with identical text prevents a late edit without a second extraction",async()=>{
  const {f,a,b,close}=await sample();
  try{
    a.capture(item);
    expect(await a.box.flush()).toBe(1);
    await f.drain();
    const m=f.store.one("SELECT id FROM memories").id;
    b.capture({...item,revision:2,text:"The interim preference was mint."});
    expect(a.capture({...item,revision:3})).toBe("captured");
    expect(await a.box.flush()).toBe(1);
    f.restart();
    expect(await b.box.flush()).toBe(0);
    expect(b.box.status().outbox.stale).toBe(1);
    await f.drain();
    expect(f.seen).toHaveLength(1);
    expect(f.store.one("SELECT id FROM memories")).toEqual({id:m});
    expect(f.store.one("SELECT revision FROM memory_heads")).toEqual({revision:3});
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(1);
    expect(b.capture({...item,revision:3,text:"Another preference."})).toBe("captured");
    expect(await b.box.flush()).toBe(0);
    expect(b.box.status().problems[0]).toMatchObject({state:"rejected",error:"event_revision_conflict"});
    expect(a.capture({...item,revision:4,operation:"delete",text:""})).toBe("captured");
    expect(await a.box.flush()).toBe(1);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(0);
  }finally{close()}
});

test("a new writer can grow a previously shortened message without reusing its terminal tombstones",async()=>{
  const {f,a,b,close}=await sample();
  const large="a".repeat(90000);
  try{
    a.capture({...item,text:large+"initial"});
    expect(await a.box.flush()).toBe(2);
    a.capture({...item,revision:2,text:"shortened"});
    expect(await a.box.flush()).toBe(2);
    f.restart();
    b.capture({...item,revision:3,text:large+"regrown"});
    expect(await b.box.flush()).toBe(2);
    expect(b.box.status().outbox.stale).toBeUndefined();
    const rows=()=>f.store.all(`SELECT e.content FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
      WHERE e.operation='upsert' AND e.status NOT IN('forgotten','superseded') ORDER BY e.event_id`);
    expect(rows().map(r=>r.content)).toEqual([large,"regrown"]);
    a.capture({...item,revision:3,text:large+"regrown"});
    expect(await a.box.flush()).toBe(2);
    expect(rows().map(r=>r.content)).toEqual([large,"regrown"]);
    a.capture({...item,revision:4,text:"",operation:"delete"});
    await a.box.flush();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
  }finally{close()}
});
