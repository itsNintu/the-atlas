import {test,expect} from "bun:test";
import {at,first,lab,question} from "./connect-lab.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {keyOf} from "../plugins/atlas-memory/scripts/wire.ts";

const session="private-native-session",event={session,source:"one",occurred_at:at,producer:"owner_input" as const,
  text:first,visibility:"shared" as const};
const day=86400000;
async function setup(){
  const f=await lab(),c=await f.bind("portable"),b=c.client.box,reader=await f.bind("paradev");
  const seen=()=>reader.client.recall({session:"read",turn:crypto.randomUUID(),query:question}).then(r=>r.count);
  const limits=(actions:string[])=>f.call("POST","/v1/memory/grants",
    {principal_id:c.binding.principal_id,scope:"user:alex",actions}).then(r=>r.body.data.capture_epoch);
  b.capture(event);
  await b.flush();await f.drain();
  return {f,c,b,seen,limits};
}

test("a deletion blocked by withdrawn grants stays visible across reauthorization until explicitly renewed",async()=>{
  const {f,c,b,seen,limits}=await setup();
  try{
    expect(await seen()).toBe(1);
    await limits(["read","write"]);
    b.forgetSession(session);
    expect(await b.flush()).toBe(0);
    expect(b.status().blocked).toBe("grant_denied");
    const epoch=await limits(["read","write","delete"]);
    expect(b.authorize(epoch)).toEqual({withheld:1});
    expect(await b.flush()).toBe(0);
    expect(await seen()).toBe(1);
    expect(b.status()).toMatchObject({pending_deletions:1,unconfirmed_deletions:1});
    const report=await c.client.doctor();
    expect(report.alerts).toContain("deletion_unconfirmed");
    const second=new Client(c.c,c.state);
    try{
      second.box.forgetSession(session);
      expect(await second.box.flush()).toBe(1);
    }finally{second.close()}
    f.restart();
    expect(await seen()).toBe(0);
    expect(b.status()).toMatchObject({pending_deletions:0,unconfirmed_deletions:0});
    expect(b.capture({...event,source:"later"})).toBe("private");
    expect(b.capture({...event,revision:99})).toBe("stale");
  }finally{f.close()}
});

test("expired withdrawals have payload-free intent and need a fresh explicit erasure, never a replay",async()=>{
  const {f,c,b,seen}=await setup();
  try{
    b.capture({...event,source:"late",text:"must not be sent after erasure"});
    f.setOnline(false);
    b.forgetSession(session);
    expect(await b.flush()).toBe(0);
    b.db.run("UPDATE deliveries SET created=?",[Date.now()-40*day]);
    b.maintain(30);
    expect(b.status()).toMatchObject({pending_deletions:2,unconfirmed_deletions:2,spool:{n:0,bytes:0}});
    const contents=JSON.stringify(b.db.query("SELECT * FROM deliveries").all());
    for(const secret of [session,"must not",first,c.c.token])expect(contents).not.toContain(secret);
    f.setOnline(true);
    expect(await b.flush()).toBe(0);
    expect(await seen()).toBe(1);
    b.forgetSession(session);
    expect(await b.flush()).toBe(2);
    expect(await seen()).toBe(0);
    expect(b.status()).toMatchObject({pending_deletions:0,unconfirmed_deletions:0});
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
  }finally{f.close()}
});

test("an interrupted multi-batch erasure never persists native session names or reactivates private streams",async()=>{
  const {f,c,b,seen}=await setup();
  try{
    const other="other";
    for(let i=0;i<135;i++)b.capture({...event,source:"batch"+i,text:"Private note number "+i,visibility:"private"});
    b.capture({...event,session:other,source:"b",text:"Other thread.",visibility:"private"});
    b.forgetSession(session);
    expect(b.status().pending_erasures).toBe(1);
    const retained=JSON.stringify(b.db.query("SELECT * FROM erased").all());
    expect(retained).not.toContain(session);
    expect(retained).toContain(keyOf("session",session));
    await b.flush(2000,5);
    const next=new Client(c.c,c.state);
    try{
      for(let i=0;i<12&&(next.box.status().pending_erasures||next.box.status().outbox.pending);i++)
        await next.box.flush();
      expect(next.box.status()).toMatchObject({pending_erasures:0,pending_deletions:0,unconfirmed_deletions:0});
      expect(next.capture({...event,source:"after"})).toBe("private");
      expect(next.capture({...event,session:other,source:"after"})).toBe("captured");
    }finally{next.close()}
    expect(await seen()).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE operation='delete'").n).toBe(136);
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(1);
  }finally{f.close()}
});

test("a planned erasure cannot cross a restored grant behind the operator's back",async()=>{
  const {f,b,limits}=await setup();
  try{
    for(let i=0;i<70;i++)b.capture({...event,source:"note"+i,text:"Note "+i});
    b.forgetSession(session);
    await limits([]);
    const epoch=await limits(["read","write","delete"]);
    b.authorize(epoch);
    expect(await b.flush()).toBe(0);
    expect(b.status()).toMatchObject({pending_erasures:0,unconfirmed_erasures:1});
    b.forgetSession(session);
    let n=0;
    for(let i=0;i<4;i++)n+=await b.flush();
    expect(n).toBe(71);
    expect(b.status()).toMatchObject({pending_erasures:0,unconfirmed_erasures:0,pending_deletions:0});
  }finally{f.close()}
});
