import {test,expect} from "bun:test";
import {join} from "node:path";
import {lab,at,first,script} from "./connect-lab.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {authorizeTurn,consumeTicket} from "../plugins/atlas-memory/scripts/authority.ts";
import {toolsAccess,toolsAllowed} from "../plugins/atlas-memory/scripts/tools.ts";

const speech={session:"s",text:first,producer:"owner_input" as const,source:"x",occurred_at:at,visibility:"shared" as const};
const day=86400000;
test("operator CLI and concurrent readers honor a host's chosen payload lifetime on every open",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  try{
    for(const days of [1,60]){
      const state=join(c.home,"test-"+days);
      const writer=new Client(c.c,state,{retention_days:days});
      try{
        writer.capture(speech);
        const created=Date.now()-day*(days===1?2:31);
        writer.box.db.run("UPDATE deliveries SET created=?",[created]);
        const run=await c.run([process.execPath,join(script,"connect.ts"),"flush",c.file,state],"");
        expect(run.code).toBe(0);
        const result=JSON.parse(run.out);
        expect(result.delivered).toBe(days===1?0:1);
        expect(result.local.retention_days).toBe(days);
        expect(result.local.outbox[days===1?"expired":"delivered"]).toBe(1);
      }finally{writer.close()}
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  }finally{f.close()}
});

test("a long-lived flusher cannot upload a row that expires just after maintenance or a policy change",async()=>{
  const f=await lab(),c=await f.bind("hermes"),real=Date.now;
  const b=c.client.box;
  try{
    const now=real(); Date.now=()=>now;
    c.client.capture(speech);
    b.db.run("UPDATE deliveries SET created=?",[now-day+2]);
    const changed=new Client(c.c,c.state,{retention_days:1});
    changed.close();
    b.maintain();
    Date.now=()=>now+2;
    expect(await b.flush()).toBe(0);
    expect(b.status()).toMatchObject({retention_days:1,outbox:{expired:1},next_expiry_at:null});
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  }finally{Date.now=real;f.close()}
});

test("clock rollback across a process restart revokes tickets, preserves relative leases and retry-after, and never rewrites a body",async()=>{
  const f=await lab(),c=await f.bind("portable"),real=Date.now;
  try{
    const old=real()+7*day;
    Date.now=()=>old;
    const b=c.client.box;
    const approval={session:"s",turn:"u",text:first,project:"/fixture",occurred_at:new Date(old).toISOString(),visibility:"shared" as const};
    expect(authorizeTurn(c.client,approval)).toBe(true);
    toolsAccess(c.client,"s","/fixture",true);
    expect(c.client.capture(speech)).toBe("captured");
    b.db.run("UPDATE deliveries SET lease_until=?,next_at=?",[old+15000,old+120000]);
    b.set("retry_until",old+120000);
    const body=b.db.query("SELECT body FROM deliveries").get();
    const now=real();
    Date.now=()=>now;
    const next=new Client(c.c,c.state);
    try{
      const status=next.box.status();
      expect(consumeTicket(next,approval)).toBeUndefined();
      expect(toolsAllowed(c.client,"s","/fixture")).toBe(false);
      expect(status.activity.clock_adjusted.n).toBe(1);
      expect(status.next_at).toBe(now+120000);
      expect(status.retry_until).toBe(now+120000);
      expect(next.box.db.query("SELECT lease_until,created FROM deliveries").get()).toEqual({lease_until:now+15000,created:now});
      expect(b.db.query("SELECT body FROM deliveries").get()).toEqual(body);
      expect(await next.box.flush()).toBe(0);
      Date.now=()=>now+120001;
      expect(await next.box.flush()).toBe(1);
      expect(f.store.one("SELECT content,occurred_at FROM memory_events")).toEqual({content:first,occurred_at:at});
      expect(next.box.status().activity.accepted.n).toBe(1);
      expect((await next.doctor()).alerts).toContain("clock_adjusted");
    }finally{next.close()}
  }finally{Date.now=real;f.close()}
});

test("a failed write cannot restore tool access on the first read after a clock rollback",async()=>{
  const f=await lab(),c=await f.bind("portable"),real=Date.now;
  const box=c.client.box,now=real();
  try{
    Date.now=()=>now;
    toolsAccess(c.client,"s","/fixture",true);
    expect(toolsAllowed(c.client,"s","/fixture")).toBe(true);
    Date.now=()=>now-90000;
    expect(()=>box.atomic(()=>{
      box.capture(speech);
      throw Error("synthetic write failure");
    })).toThrow("synthetic write failure");
    expect(toolsAllowed(c.client,"s","/fixture")).toBe(false);
    expect(box.get("privacy_epoch")).toBe(1);
    expect(box.status()).toMatchObject({spool:{n:0},activity:{clock_adjusted:{n:1}}});
  }finally{Date.now=real;f.close()}
});

test("a long-lived reader checks the clock of an approval issued by another writer",async()=>{
  const f=await lab(),c=await f.bind("portable"),real=Date.now;
  const writer=new Client(c.c,c.state),now=real();
  try{
    Date.now=()=>now+90000;
    toolsAccess(writer,"s","/fixture",true);
    expect(toolsAllowed(c.client,"s","/fixture")).toBe(true);
    Date.now=()=>now;
    expect(toolsAllowed(c.client,"s","/fixture")).toBe(false);
    expect(toolsAllowed(writer,"s","/fixture")).toBe(false);
    expect(c.client.box.status().activity.clock_adjusted.n).toBe(1);
  }finally{Date.now=real;writer.close();f.close()}
});

test("an active client cannot extend a tool approval on a backward jump, or send expired payloads without a restart",async()=>{
  const f=await lab(),c=await f.bind("portable"),real=Date.now;
  const local=new Client(c.c,join(c.home,"long"),{retention_days:1});
  try{
    const now=real();
    toolsAccess(local,"s","/fixture",true);
    expect(toolsAllowed(local,"s","/fixture")).toBe(true);
    Date.now=()=>now-90000;
    expect(toolsAllowed(local,"s","/fixture")).toBe(false);
    const before=local.box.get("privacy_epoch");
    expect(before).toBe(1);
    local.capture(speech);
    Date.now=()=>now+day;
    expect(await local.box.flush()).toBe(0);
    expect(local.box.status()).toMatchObject({outbox:{expired:1},spool:{n:0,bytes:0}});
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(local.box.get("privacy_epoch")).toBe(before);
  }finally{Date.now=real;local.close();f.close()}
});

test("a confirmed deletion is separate from accepted intake, with fresh stage timestamps and no payload in diagnostics",async()=>{
  const f=await lab(),c=await f.bind("portable"),b=c.client.box;
  try{
    c.client.capture(speech);await b.flush();await f.drain();
    expect(b.status().activity.accepted.n).toBe(1);
    c.client.capture({...speech,operation:"delete",text:""});await b.flush();
    const d=await c.client.doctor();
    expect(d.local.activity).toMatchObject({captured:{n:2},accepted:{n:1},delivered:{n:2},withdrawn:{n:1}});
    expect(d.local.activity.accepted.last_at).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toContain(first);
  }finally{f.close()}
});

test("blocked and quarantined uploads expose their next local retention deadline without another network attempt",async()=>{
  const f=await lab(),c=await f.bind("portable"),real=Date.now;
  const local=new Client(c.c,join(c.home,"offline"),{retention_days:2});
  const now=real();
  try{
    Date.now=()=>now;
    local.capture(speech);local.box.block("auth_lost");
    expect(local.box.status()).toMatchObject({next_expiry_at:now+2*day});
    expect(await local.box.flush()).toBe(0);
    Date.now=()=>now+2*day;
    expect(await local.box.flush()).toBe(0);
    expect(local.box.status()).toMatchObject({next_expiry_at:null,blocked:"auth_lost",spool:{n:0,bytes:0}});
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  }finally{Date.now=real;local.close();f.close()}
});
