import {test,expect} from "bun:test";
import {Database} from "bun:sqlite";
import {join} from "node:path";
import {chmodSync,existsSync,mkdirSync,readFileSync,statSync,writeFileSync} from "node:fs";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {at,lab,script} from "./connect-lab.ts";

const base={session:"fixture",text:"Ordinary spoken message.",source:"event",occurred_at:at,revision:1,producer:"owner_input" as const};
test("upgrading across a populated 1.0.1 Claude database neither touches nor delivers the old queue",async()=>{
  const f=await lab(),c=await f.bind("claude-code");
  const dir=join(c.home,"old");
  mkdirSync(dir,{mode:0o700});
  const path=join(dir,"outbox.sqlite");
  try{
    const old=new Database(path);
    old.exec(`CREATE TABLE identities(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,digest TEXT NOT NULL,envelope TEXT NOT NULL);
      CREATE TABLE outbox(id TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,acked INTEGER NOT NULL DEFAULT 0,
        superseded INTEGER NOT NULL DEFAULT 0,receipt TEXT,error TEXT,created REAL NOT NULL,PRIMARY KEY(id,revision));
      CREATE TABLE receipts(sequence INTEGER PRIMARY KEY,kind TEXT NOT NULL,session TEXT,details TEXT NOT NULL,created REAL NOT NULL);
      INSERT INTO outbox(id,revision,body,created) VALUES ('demo',1,'{"content":"old synthetic payload"}',1);
      INSERT INTO receipts(kind,session,details,created) VALUES ('recall','s','{}',1);`);
    old.close();
    chmodSync(path,0o600);
    const before=readFileSync(path);
    const client=new Client(c.c,dir);
    try{
      expect(await client.box.flush()).toBe(0);
      expect(client.capture(base)).toBe("captured");
      expect(await client.box.flush()).toBe(1);
      expect(client.box.status()).toMatchObject({legacy_detected:true,legacy_pending:null});
    }finally{client.close()}
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(existsSync(path+"-wal")).toBe(false);
    expect(statSync(join(dir,"connect-v1.sqlite")).mode&0o077).toBe(0);
    expect(f.store.all("SELECT content FROM memory_events")).toEqual([{content:base.text}]);
  }finally{f.close()}
});

test("a corrupt record cannot silently acknowledge or hold the rest of its stream, and only a new revision fixes it",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const b=c.client.box;
  try{
    for(let i=1;i<=3;i++)b.capture({...base,source:"m"+i,text:"fixture "+i});
    b.db.run("UPDATE deliveries SET body='corrupt synthetic sentinel' WHERE sequence=2");
    expect(await b.flush()).toBe(2);
    expect(b.status().outbox).toEqual({delivered:2,quarantined:1});
    expect(f.store.all("SELECT content FROM memory_events ORDER BY rowid").map(r=>r.content)).toEqual(["fixture 1","fixture 3"]);
    expect(b.release(2)).toBe(0);
    expect(JSON.stringify(b.status())).not.toContain("sentinel");
    expect(b.capture({...base,source:"m2",revision:2,text:"corrected fixture"})).toBe("captured");
    expect(await b.flush()).toBe(1);
    expect(b.status().outbox).toEqual({delivered:3});
    expect((await c.client.doctor()).connected).toBe(true);
  }finally{f.close()}
});

test("a full 8192-record backlog keeps prior split deletions, enforces backpressure atomically, and reserves space for erasure",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const b=c.client.box;
  try{
    const large="x".repeat(90001);
    b.capture({...base,text:large});
    b.capture({...base,revision:2});
    b.atomic(()=>{
      for(let i=0;i<8190;i++)b.capture({...base,session:"queue-"+i%32,source:"m"+i});
    });
    expect(b.status().spool.n).toBe(8192);
    expect(b.capture({...base,revision:3,text:large})).toBe("backpressure");
    expect(b.capture({...base,source:"one-too-many"})).toBe("backpressure");
    expect(b.status().spool.n).toBe(8192);
    expect(b.status().activity.backpressure.n).toBe(2);
    expect(b.db.query("SELECT COUNT(*) n FROM sources").get()).toEqual({n:8191});
    expect(b.capture({...base,source:"tombstone",operation:"delete",text:"",revision:4})).toBe("captured");
    expect(b.status().spool.n).toBe(8193);
    expect(await b.flush(3000,3)).toBe(3);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_heads").n).toBe(3);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE operation='delete'").n).toBe(2);
    expect(f.store.one("SELECT content FROM memory_events WHERE operation='upsert'").content).toBe(base.text);
    expect(b.capture({...base,revision:3,text:large})).toBe("captured");
    expect(b.status().spool.n).toBe(8192);
    b.db.run("UPDATE deliveries SET created=1");
    b.maintain(1);
    expect(b.status().spool).toEqual({n:0,bytes:0});
    expect(b.status().outbox.expired).toBe(8192);
    expect(b.capture({...base,source:"m3",session:"queue-3"})).toBe("duplicate");
  }finally{f.close()}
},20000);

test("head-of-line retry reports the actual next due time while another stream remains free",async()=>{
  const f=await lab(),c=await f.bind("portable");
  try{
    c.client.capture(base);
    c.client.capture({...base,source:"second"});
    c.client.capture({...base,source:"third",session:"other"});
    const future=Date.now()+300000;
    c.client.box.db.run("UPDATE deliveries SET next_at=? WHERE sequence=1",[future]);
    expect(await c.client.box.flush()).toBe(1);
    expect(c.client.box.status().next_at).toBe(future);
    expect(c.client.box.capture({...base,source:"bad-date",occurred_at:"2026-02-31T00:00:00Z"})).toBe("quarantined");
    c.client.box.db.run("UPDATE deliveries SET next_at=0");
    expect(await c.client.box.flush()).toBe(2);
    expect(f.store.all("SELECT operation FROM memory_events")).toHaveLength(3);
  }finally{f.close()}
});

test("SIGKILL after durable acceptance and before local receipt preserves one job, one source and a bounded lease",async()=>{
  const f=await lab(),c=await f.bind("portable");
  let proc:ReturnType<typeof Bun.spawn>|undefined;
  try{
    const fetch=f.app.fetch.bind(f.app);
    let interrupted=false;
    f.app.fetch=async r=>{
      const res=await fetch(r);
      if(!interrupted&&r.url.endsWith("/events")&&res.ok){
        interrupted=true;proc!.kill("SIGKILL");
        await proc!.exited;
      }
      return res;
    };
    const body={protocol:c.c.protocol,action:"capture",events:[base],flush_ms:2200};
    proc=Bun.spawn([process.execPath,join(script,"connect.ts"),"stdio",c.file,c.state,"portable"],{
      cwd:c.home,env:c.env,stdin:Buffer.from(JSON.stringify(body)),stdout:"ignore",stderr:"ignore"});
    await proc.exited;
    expect(interrupted).toBe(true);
    expect(proc.signalCode).toBe("SIGKILL");
    f.restart();
    const fresh=new Client(c.c,c.state);
    try{
      expect(fresh.capture(base)).toBe("duplicate");
      expect(await fresh.box.flush()).toBe(0);
      const until=fresh.box.status().next_at;
      expect(until).toBeGreaterThan(Date.now());
      expect(until).toBeLessThanOrEqual(Date.now()+15000);
      fresh.box.db.run("UPDATE deliveries SET lease_until=0");
      expect(await fresh.box.flush()).toBe(1);
      expect(fresh.box.status().outbox).toEqual({delivered:1});
      expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(1);
      expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(1);
    }finally{fresh.close()}
  }finally{f.close()}
});

test("multiple independent writers and flushers converge on the newest revision under real WAL locks",async()=>{
  const f=await lab(),c=await f.bind("portable");
  try{
    const cli=[process.execPath,join(script,"connect.ts"),"stdio",c.file,c.state,"portable"];
    const writers=await Promise.all(Array.from({length:8},(_,i)=>
      c.run(cli,{protocol:c.c.protocol,action:"capture",events:[{...base,revision:i+1,text:"edit "+(i+1)},
        ...Array.from({length:6},(_,n)=>({...base,source:"event"+n,session:"tab"+i}))]})));
    expect(writers.map(r=>r.code)).toEqual(Array(8).fill(0));
    expect(c.client.box.status().spool.n).toBe(49);
    const results=await Promise.all(Array.from({length:5},()=>c.run(cli,{protocol:c.c.protocol,action:"flush"})));
    expect(results.map(r=>r.code)).toEqual(Array(5).fill(0));
    expect(results.reduce((n,r)=>n+JSON.parse(r.out).delivered,0)).toBe(49);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(49);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(49);
    expect(f.store.one("SELECT revision,content FROM memory_events WHERE content LIKE 'edit%'")).toEqual({revision:8,content:"edit 8"});
    expect(c.client.box.status().spool).toEqual({n:0,bytes:0});
  }finally{f.close()}
},12000);

test("a failed stdio capture leaves no committed prefix and an invalid record stays isolated on retry",async()=>{
  const f=await lab(),c=await f.bind("portable"),box=c.client.box;
  try{
    const cli=[process.execPath,join(script,"connect.ts"),"stdio",c.file,c.state,"portable"];
    const input={protocol:c.c.protocol,action:"capture",events:[
      base,{...base,source:"invalid",extra:true},...Array(125).fill(base),{...base,source:"second",revision:2}]};
    box.db.exec(`CREATE TRIGGER stop_write BEFORE INSERT ON deliveries WHEN NEW.revision=2
      BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END`);
    const failed=await c.run(cli,input);
    expect(failed.code).toBe(1);
    expect(JSON.parse(failed.out).error).toBe("unavailable");
    expect(box.status().spool).toEqual({n:0,bytes:0});
    expect(box.db.query("SELECT COUNT(*) n FROM sources").get()).toEqual({n:0});
    box.db.exec("DROP TRIGGER stop_write");
    const retry=await c.run(cli,input);
    expect(retry.code).toBe(0);
    expect(JSON.parse(retry.out).captured).toEqual(["captured","quarantined",...Array(125).fill("duplicate"),"captured"]);
    expect(box.status().spool.n).toBe(2);
    expect(box.status().activity.quarantined.n).toBe(1);
    expect(await box.flush()).toBe(2);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(2);
  }finally{f.close()}
});

test("a competing first writer gets the lock wait during the switch to WAL",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const dir=join(c.home,"fresh"),file=join(dir,"connect-v1.sqlite");
  try{
    mkdirSync(dir,{mode:0o700});
    writeFileSync(file,"",{mode:0o600,flag:"wx"});
    const writer=new Database(file);
    try{
      writer.exec("PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE");
      const start=performance.now();
      expect(()=>new Client(c.c,dir)).toThrow(/locked/);
      expect(performance.now()-start).toBeGreaterThanOrEqual(250);
    }finally{writer.close()}
    const fresh=new Client(c.c,dir);
    try{
      expect(fresh.box.db.query("PRAGMA journal_mode").get()).toEqual({journal_mode:"wal"});
      expect(fresh.box.db.query("PRAGMA busy_timeout").get()).toEqual({timeout:350});
      expect(fresh.capture(base)).toBe("captured");
    }finally{fresh.close()}
  }finally{f.close()}
});

test("WAL contention never replays work after entering the transaction",async()=>{
  const f=await lab(),c=await f.bind("portable"),box=c.client.box;
  const other=new Client(c.c,c.state);
  try{
    const timeout=()=>box.db.query("PRAGMA busy_timeout").get();
    const configured=timeout();
    let calls=0;
    other.box.db.exec("BEGIN IMMEDIATE");
    try{
      expect(()=>box.atomic(()=>calls++)).toThrow(/locked/);
      expect(calls).toBe(0);
      expect(timeout()).toEqual(configured);
    }finally{other.box.db.exec("ROLLBACK")}
    const error=Object.assign(new Error("busy inside the callback"),{code:"SQLITE_BUSY"});
    expect(()=>box.atomic(()=>{
      calls++;
      box.capture(base);
      throw error;
    })).toThrow(error);
    expect(calls).toBe(1);
    expect(timeout()).toEqual(configured);
    expect(box.status().spool.n).toBe(0);
    expect(box.capture(base)).toBe("captured");
  }finally{other.close();f.close()}
});

test("32 MiB UTF-8 body cap applies before the row cap with a separate tombstone reserve",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const b=c.client.box;
  try{
    const text="豆".repeat(1_900_000);
    for(let i=0;i<5;i++)expect(b.capture({...base,source:"large"+i,text})).toBe("captured");
    const before=b.status().spool;
    expect(before.bytes).toBeGreaterThan(28_500_000);
    expect(before.bytes).toBeLessThan(32*1024**2);
    expect(before.n).toBeLessThan(8192);
    expect(b.capture({...base,source:"large5",text})).toBe("backpressure");
    expect(b.status().spool).toEqual(before);
    expect(b.capture({...base,source:"large0",revision:2,operation:"delete",text:""})).toBe("captured");
    expect(b.capture({...base,source:"large5",text})).toBe("captured");
    expect(b.status().spool.bytes).toBeLessThan(32*1024**2);
    b.db.run("UPDATE deliveries SET created=1"); b.maintain(1);
    expect(b.status().spool.bytes).toBe(0);
  }finally{f.close()}
},15000);

test("client-wide Retry-After survives reopening, and a busy stream cannot bypass it",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const b=c.client.box;
  try{
    let attempts=0;
    f.app.fetch=async()=>{attempts++;return new Response(null,{status:429,headers:{"Retry-After":"60"}})};
    b.capture(base);b.capture({...base,session:"other"});
    const before=Date.now();
    await b.flush();
    expect(attempts).toBe(1);
    const fresh=new Client(c.c,c.state);
    try{
      fresh.capture({...base,session:"third"});
      await fresh.box.flush();
      expect(attempts).toBe(1);
      expect(b.status().next_at).toBeGreaterThanOrEqual(before+60000);
      expect(b.status().problems[0]).toMatchObject({state:"pending",error:"rate_limited"});
    }finally{fresh.close()}
  }finally{f.close()}
});

test("repeated transient failures back off, become visible, and can be retried once after inspection",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const b=c.client.box;
  try{
    b.capture(base);
    f.setOnline(false);
    for(let i=0;i<12;i++){
      b.db.run("UPDATE deliveries SET next_at=0");
      const start=Date.now();
      expect(await b.flush()).toBe(0);
      const due=b.status().next_at;
      if(i<11){
        expect(due).toBeGreaterThanOrEqual(start+1000*2**i);
        expect(due).toBeLessThanOrEqual(Date.now()+1500*2**i);
      }
    }
    expect(b.status().outbox).toEqual({quarantined:1});
    f.setOnline(true);expect(await b.flush()).toBe(0);
    expect(b.release(1)).toBe(1);
    expect(b.release(1)).toBe(0);
    expect(await b.flush()).toBe(1);
    expect(b.status().outbox).toEqual({delivered:1});
  }finally{f.close()}
});
