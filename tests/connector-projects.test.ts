import {expect,test} from "bun:test";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {toolsAccess,toolsAllowed} from "../plugins/atlas-memory/scripts/tools.ts";
import {authorizeTurn,consumeTicket,withdrawTicket} from "../plugins/atlas-memory/scripts/authority.ts";
import {lab,first,question,at} from "./connect-lab.ts";

const item={session:"thread",source:"note",producer:"owner_input" as const,occurred_at:at,revision:1,
  text:first,visibility:"shared" as const};
const updated="I prefer the private garden blend for breakfast.";
const a="/desk/A",b="/desk/B";

test("a bound host cannot attest or redeem a ticket for another project",async()=>{
  const f=await lab(),p=await f.bind("paradev"),bound=new Client(p.c,p.state,{project:a});
  try{
    const attestation={session:"tab",turn:"this-turn",project:b,text:question,
      occurred_at:new Date().toISOString(),visibility:"private" as const};
    expect(authorizeTurn(bound,attestation)).toBe(false);
    expect(authorizeTurn(p.client,attestation)).toBe(true);
    expect(withdrawTicket(bound,attestation)).toBe(false);
    expect(consumeTicket(bound,attestation)).toBeUndefined();
    expect(consumeTicket(p.client,attestation)?.turn).toBe(attestation.turn);
  }finally{bound.close();f.close()}
});

test("a client tied to a project cannot use a different tool scope or replace the privacy epoch on an old offer",async()=>{
  const f=await lab(),p=await f.bind("portable"),bound=new Client(p.c,p.state,{project:a});
  try{
    p.client.capture(item);await p.client.box.flush();await f.drain();
    const d=await bound.packet({session:"thread",turn:"first",query:question});
    expect(d.context).toContain("bergamot");
    bound.box.privacy("project",a,true);
    toolsAccess(p.client,"thread",b,true);
    expect(toolsAllowed(p.client,"thread",b)).toBe(true);
    expect(toolsAllowed(bound,"thread",b)).toBe(false);
    expect(()=>toolsAccess(bound,"thread",b,true)).toThrow("bad_scope");
    bound.box.privacy("project",a,false);
    expect(await bound.continuing("thread","first",bound.box.get("privacy_epoch"),d.recall_id!)).toBe(false);
  }finally{bound.close();f.close()}
});

test("revising a reply cannot change its parent turn even when one of the turns received no evidence",async()=>{
  const f=await lab(),p=await f.bind("portable"),c=p.client;
  try{
    c.capture(item);await c.box.flush();await f.drain();
    const received=await c.packet({session:"thread",turn:"with",query:question});
    expect(received.context).toContain("bergamot");
    const initial={...item,producer:"assistant_reply" as const,text:"A reply.",source:"answer",reply_to:"without"};
    expect(c.capture(initial)).toBe("captured");
    const edit={...initial,revision:2,text:"An edited reply."};
    expect(c.capture({...edit,reply_to:"with"})).toBe("quarantined");
    expect(c.capture({...edit,reply_to:"other"})).toBe("quarantined");
    expect(c.capture({...edit,reply_to:undefined})).toBe("quarantined");
    expect(c.capture(edit)).toBe("captured");
    expect(c.capture({...initial,source:"reply",reply_to:"with"})).toBe("captured");
    expect(c.capture({...edit,source:"reply"})).toBe("quarantined");
    expect(c.capture({...edit,source:"reply",reply_to:"with"})).toBe("captured");
    expect(c.capture({...edit,source:"reply",revision:3,reply_to:undefined,operation:"delete",text:""})).toBe("captured");
  }finally{f.close()}
});

test("each edited version needs explicit sharing and cannot publish a private revision",async()=>{
  const f=await lab(),p=await f.bind("portable");
  try{
    const c=p.client;
    c.options.project=a;
    f.decisions.set(updated,{scope:"agent:portable",subject:"Alex",predicate:"breakfast_tea_preference",object:"private garden blend"});
    expect(c.capture(item)).toBe("captured");
    await c.box.flush();await f.drain();
    expect(c.capture({...item,text:updated,revision:2,visibility:undefined})).toBe("captured");
    await c.box.flush();
    const visibility=()=>f.store.one("SELECT visibility FROM memory_event_controls JOIN memory_heads USING(event_pk)").visibility;
    expect(visibility()).toBe("private");
    expect(c.capture({...item,text:updated,revision:3})).toBe("captured");
    await c.box.flush();
    expect(visibility()).toBe("private");
    await f.drain();
    const r=await f.bind("paradev");
    expect((await r.client.packet({session:"elsewhere",turn:"t",query:question})).count).toBe(0);
  }finally{f.close()}
});

test("a project switch cannot reassign a source, bypass its pause or prevent its deletion",async()=>{
  const f=await lab(),p=await f.bind("portable"),alias=new Client(p.c,p.state,{project:b});
  try{
    p.client.options.project=a;
    expect(p.client.capture(item)).toBe("captured");
    expect(alias.capture({...item,revision:2,text:updated})).toBe("quarantined");
    p.client.box.privacy("project",a,true);
    expect(await alias.box.flush()).toBe(0);
    expect(alias.capture({...item,revision:3,text:updated})).not.toBe("captured");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(alias.capture({...item,revision:4,operation:"delete",text:""})).toBe("captured");
    expect(await alias.box.flush()).toBe(1);
    expect(f.store.one("SELECT operation,content FROM memory_events")).toEqual({operation:"delete",content:null});
  }finally{alias.close();f.close()}
});

test("changing projects cannot place an in-memory offer or acknowledge, continue or claim its reply from a second process",async()=>{
  const f=await lab(),w=await f.bind("hermes"),p=await f.bind("portable"),alias=new Client(p.c,p.state,{project:b});
  try{
    w.client.capture(item);await w.client.box.flush();await f.drain();
    const c=p.client;
    const q={session:"native",turn:"one",query:question};
    c.options.project=a;
    const pending=await c.recall(q);
    expect(pending.context).toContain("bergamot");
    c.options.project=b;
    expect(await c.emit(q.session,pending,()=>true)).toBe(false);
    c.options.project=a;
    const received=await c.packet({...q,turn:"two"});
    const id=received.recall_id!;
    expect(received.context).toContain("bergamot");
    expect(alias.injected(q.session,"two",id)).toBe(false);
    expect(await alias.continuing(q.session,"two",received.epoch!,id)).toBe(false);
    const reply={...item,session:q.session,source:"answer",producer:"assistant_reply" as const,text:"A real reply.",reply_to:"two"};
    expect(alias.capture(reply)).toBe("quarantined");
    expect(c.injected(q.session,"two",id)).toBe(true);
    expect(await c.continuing(q.session,"two",received.epoch!,id)).toBe(true);
    expect(c.capture(reply)).toBe("captured");
  }finally{alias.close();f.close()}
});

test("a wrong-project helper cannot consume another project's pending placement",async()=>{
  const f=await lab(),w=await f.bind("portable"),p=await f.bind("hermes"),alias=new Client(p.c,p.state,{project:b});
  try{
    w.client.capture(item);await w.client.box.flush();await f.drain();
    const c=p.client;
    const q={session:"native",turn:"one",query:question};
    c.options.project=a;
    const pending=await c.recall(q);
    expect(c.transfer(q.session,pending)).toBe(true);
    expect(await alias.acceptOffer(q.session,q.turn,pending.recall_id!,()=>true)).toBe(false);
    expect(await c.acceptOffer(q.session,q.turn,pending.recall_id!,()=>true)).toBe(true);
  }finally{alias.close();f.close()}
});

test("a missing project fails closed during any project pause without stopping another identified project",async()=>{
  const f=await lab(),p=await f.bind("portable"),known=new Client(p.c,p.state,{project:b});
  try{
    const unlabelled=p.client;
    expect(unlabelled.capture(item)).toBe("captured");
    unlabelled.box.privacy("project",a,true);
    unlabelled.box.privacy("project","/desk/C",true);
    expect(unlabelled.box.status()).toMatchObject({paused:false,project_required:true,spool:{n:0}});
    const later={...item,source:"later"};
    expect(unlabelled.capture(later)).toBe("private");
    expect(known.capture({...item,source:"other"})).toBe("captured");
    expect(await known.box.flush()).toBe(1);await f.drain();
    unlabelled.box.privacy("project",a,false);
    const ask=(c:Client,turn:string)=>c.packet({session:"thread",turn,query:question});
    const fresh=new Client(p.c,p.state);
    try{
      expect(await ask(fresh,"private")).toMatchObject({state:"skipped",context:""});
      expect((await ask(known,"ok")).context).toContain("bergamot");
      expect(f.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(1);
      fresh.box.privacy("project","/desk/C",false);
      expect(fresh.box.status()).toMatchObject({paused:false,project_required:false});
      expect(fresh.capture(later)).toBe("private");
      expect(await fresh.box.flush()).toBe(0);
      expect((await ask(fresh,"resumed")).context).toContain("bergamot");
      expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
    }finally{fresh.close()}
  }finally{known.close();f.close()}
});

test("an omitted project on a late reply cannot become an independent source after offer expiry",async()=>{
  const f=await lab(),p=await f.bind("portable"),c=new Client(p.c,p.state,{project:a});
  try{
    c.capture(item);await c.box.flush();await f.drain();
    const d=await c.packet({session:"thread",turn:"first",query:question});
    expect(d.context).toContain("bergamot");
    c.box.db.run("UPDATE local_state SET v=json_set(v,'$.expires',1) WHERE k GLOB 'answer:*'");
    c.box.maintain();
    const reply={...item,source:"response",producer:"assistant_reply" as const,text:"A late reply.",reply_to:"first"};
    expect(p.client.capture(reply)).toBe("quarantined");
    expect(c.capture(reply)).toBe("captured");
    await c.box.flush();
    expect(f.store.one("SELECT recall_id FROM memory_reply_receipts").recall_id).toBe(d.recall_id);
  }finally{c.close();f.close()}
});
