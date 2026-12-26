import { afterEach, expect, test } from "bun:test";
import { brainFixture } from "../scripts/brain-fixture.ts";
import { BrowserAuth } from "../src/browser-auth.ts";
import { CONNECT_PROTOCOL, discover } from "../src/connector.ts";
import { upgradeConnector } from "../src/connector-upgrade.ts";
import { hostedTransition } from "../src/hosted-transition.ts";
import { hash, id, now, type Store } from "../src/store.ts";

const base="https://atlas.creator.gg/v1/memory/connector/transition/";
const stores:Store[]=[];
afterEach(()=>{for(const s of stores.splice(0))s.close()});

function fixture(sharing="private",client_id="hermes"){
  const f=brainFixture(), {builder,store,memory,builderKey}=f;
  stores.push(store);
  const old=builderKey.token,token=id("fixture"),proof=id("capture"),principal=builder.id;
  const body={principal_id:principal,agent_id:"builder",credential_id:builderKey.credential_id,
    token_hash:hash(token),connector:{protocol:CONNECT_PROTOCOL,client_id,sharing,proof_hash:hash(proof)}};
  const call=async(path:string,approval?:string,options:{
    value?:unknown;raw?:string;headers?:Record<string,string>;token?:string;key?:string;url?:string;
  }={})=>{
    const response=await hostedTransition(memory,new Request(options.url??base+path,{
      method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":options.key??id("attempt"),
        Authorization:"Bearer "+(options.token??old),...options.headers},
      body:options.raw??JSON.stringify(options.value??body),
    }),approval);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const raw=await response.text();
    for(const value of [token,proof,old,body.token_hash,body.connector.proof_hash])expect(raw).not.toContain(value);
    return {status:response.status,...JSON.parse(raw)};
  };
  const prepare=async(key?:string)=>{
    const p=await call("prepare",undefined,{key});
    expect(p.status).toBe(200);
    const {digest,expires_at}=p.data;
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(expires_at).toBeGreaterThan(Date.now());
    expect(expires_at).toBeLessThanOrEqual(Date.now()+1_800_000);
    const approval=JSON.stringify({expires_at,digests:[digest]});
    return {approval,digest,expires_at};
  };
  const browser=()=>{
    const auth=new BrowserAuth(store),session=hash(id("session"));
    store.run("INSERT INTO browser_accounts VALUES(?,?,?,1)","fixture",builder.workspace_id,f.actor.id);
    store.run("INSERT INTO browser_agent_access VALUES(?,?)","fixture",principal);
    store.run("INSERT INTO browser_sessions VALUES(?,?,?,?,?,NULL)",session,"fixture","{}","fiction",Date.now()+86_400_000);
    const key=store.issueKey(principal);
    store.run("INSERT INTO browser_credentials VALUES(?,?,?)",session,principal,key.credential_id);
    const s=store.one("SELECT s.*,a.workspace_id,a.principal_id FROM browser_sessions s JOIN browser_accounts a USING(identity_key)");
    return {key,actor:()=>auth.actor(s,"builder")};
  };
  const recall=(scope:string)=>{
    const recall=id("recall");
    store.run("INSERT INTO memory_recalls VALUES(?,?,?,?,?,?)",recall,principal,"builder","fiction","[]",now());
    store.run("INSERT INTO memory_delivery_links VALUES(?,?,?,?,NULL)",recall,id("memory"),principal,scope);
    return recall;
  };
  const grants=()=>store.all("SELECT scope,action FROM memory_grants WHERE principal_id=? ORDER BY scope,action",principal);
  return {...f,body,old,token,proof,principal,call,prepare,grants,browser,recall};
}

for(const [sharing,client_id] of [["private","hermes"],["personal","claude-code"]]){
  test("one-time hosted transition preserves identity and history, narrows "+client_id+" to "+sharing,async()=>{
    const f=fixture(sharing,client_id), {store,builder,memory,principal}=f;
    const browser=f.browser(), oldBrowser=browser.actor();
    f.add("Harbor","uses","orchid","agent:builder");
    f.add("Shared","uses","opal");
    const before=store.all("SELECT * FROM memory_events ORDER BY id");
    const grants=f.grants();
    const privatePacket=f.recall("agent:builder"),personalPacket=f.recall("user:alex");
    f.recall("business:alex");
    const key=id("request"), a=await f.prepare(key);
    expect((await f.prepare(key)).digest).toBe(a.digest);
    expect(f.grants()).toEqual(grants);
    expect(store.authenticate(f.old)).toEqual(builder);
    expect(()=>store.authenticate(f.token)).toThrow();
    const result=await f.call("commit",a.approval);
    expect(result.status).toBe(200);
    const actor=store.authenticate(f.token);
    expect(result.data).toMatchObject({agent_id:"builder",principal_id:principal,workspace_id:builder.workspace_id,
      previous_credential:builder.credential_id,credential_id:actor.credential_id,sharing,client_id});
    expect(actor).toEqual({...builder,credential_id:result.data.credential_id});
    expect(actor.credential_id).not.toBe(builder.credential_id);
    expect(()=>store.authenticate(f.old)).toThrow();
    expect(()=>discover(memory,actor,f.old)).toThrow();
    const discovery=discover(memory,actor,f.proof);
    expect(discovery).toMatchObject({sharing,client_id,capture:"attested",proof_verified:true});
    const scopes=sharing==="personal"?["agent:builder","user:alex"]:["agent:builder"];
    for(const action of ["read","write","delete"])expect(discovery.grants[action].sort()).toEqual(scopes);
    expect(f.grants()).toEqual(grants.filter(g=>scopes.includes(g.scope)));
    expect(browser.actor()).toEqual(oldBrowser);
    expect(memory.authorize(oldBrowser,"builder").sort()).toEqual(scopes);
    expect(store.all("SELECT * FROM memory_events ORDER BY id")).toEqual(before);
    const retained=store.all("SELECT recall_id FROM memory_delivery_links").map(r=>r.recall_id).sort();
    expect(retained).toEqual((sharing==="personal"?[privatePacket,personalPacket]:[privatePacket]).sort());
    expect(store.one("SELECT count(*) n FROM memory_connector_upgrades").n).toBe(0);
    expect((await f.call("commit",a.approval)).status).toBe(401);
    expect((await f.call("commit",a.approval,{token:f.token})).status).toBe(403);
    const persisted=JSON.stringify([store.all("SELECT * FROM audit"),store.all("SELECT * FROM idempotency")]);
    for(const v of [f.old,f.proof,f.token,a.digest])expect(persisted).not.toContain(v);
  });
}

test("only a unique nonadmin legacy machine bearer and exact endpoint may prepare",async()=>{
  const f=fixture(),{store,call,body}=f;
  const browser=f.browser();
  for(const token of [f.boot.token,browser.key.token,id("unknown")]){
    const value={...body,credential_id:token===browser.key.token?browser.key.credential_id:body.credential_id};
    expect((await call("prepare",undefined,{token,value})).status).toBeGreaterThanOrEqual(400);
  }
  for(const name of ["Cookie","Origin","X-Atlas-Capture-Key","Proxy-Authorization","X-Api-Key"])
    expect((await call("prepare",undefined,{headers:{[name]:"extra"}})).status).toBe(401);
  for(const url of [base+"wrong",base+"prepare?test=1",base.replace("https:","http:")+"prepare",base.replace("atlas.","fixture.")+"prepare"])
    expect((await call("prepare",undefined,{url})).status).toBe(404);
  expect((await call("prepare",undefined,{key:""})).status).toBe(400);
  expect((await call("prepare",undefined,{raw:"bad"})).status).toBe(400);
  expect((await call("prepare",undefined,{raw:"a".repeat(4097)})).status).toBe(413);
  expect((await call("prepare",undefined,{headers:{"Content-Type":"text/plain"}})).status).toBe(415);
  for(const extra of [
    {workspace_id:f.builder.workspace_id},{principal_id:f.actor.id},{credential_id:id("key")},{agent_id:"another"},
    {token_hash:body.connector.proof_hash},{token_hash:hash(f.old)},{token_hash:hash(f.boot.token)},
    ...[{client_id:"other"},{sharing:"personal_and_business"},{proof_hash:hash(f.old)},{test:true}]
      .map(c=>({connector:{...body.connector,...c}})),
  ])expect((await call("prepare",undefined,{value:{...body,...extra}})).status).toBeGreaterThanOrEqual(400);
  store.issueKey(f.principal);
  expect((await call("prepare")).status).toBe(409);
  expect(store.one("SELECT count(*) n FROM memory_connector_upgrades").n).toBe(0);
});

test("deployment approval is exact and time-bounded, and separately consumed from machine approval",async()=>{
  const f=fixture(), {store,call,body}=f;
  const foreign=await fixture().prepare();
  expect((await call("commit",foreign.approval)).status).toBe(409);
  const {approval,digest,expires_at}=await f.prepare();
  const consent={expires_at,digests:[digest]};
  for(const a of [undefined,"bad",foreign.approval,...[
    {expires_at:Date.now()-1000},{expires_at:expires_at+1},{digests:[digest,digest]},
    {digests:[digest,"not a digest"]},{digests:[]},{digests:[hash("other")]},{other:true},
  ].map(extra=>JSON.stringify({...consent,...extra}))])
    expect((await call("commit",a)).status).toBe(403);
  for(const value of [
    {...body,connector:{...body.connector,sharing:"personal"}},{...body,token_hash:hash(id("test"))},
    {...body,connector:{...body.connector,proof_hash:hash(id("proof"))}},
  ])expect((await call("commit",approval,{value})).status).toBe(409);
  store.run("UPDATE derived_brain_reset_state SET epoch=epoch+1");
  expect((await call("commit",approval)).status).toBe(409);
  store.run("UPDATE memory_connector_upgrades SET expires_at=0");
  expect((await call("commit",approval)).status).toBe(409);
  expect(store.authenticate(f.old)).toEqual(f.builder);
  expect(f.grants()).toHaveLength(9);
});

test("admin approvals and hosted one-use requests have separate lifecycles",async()=>{
  const f=fixture(), {store,actor,builder,body}=f;
  const original={...body,connector:{...body.connector,sharing:"personal_and_business"}};
  expect(()=>upgradeConnector(store,builder,body,true)).toThrow();
  const {approval}=await f.prepare();
  expect(()=>upgradeConnector(store,builder,original,false)).toThrow();
  expect(()=>upgradeConnector(store,actor,original,false)).toThrow();
  expect(upgradeConnector(store,builder,original,true).prepared).toBe(true);
  expect((await f.call("commit",approval)).status).toBe(409);
  expect((await f.call("prepare")).status).toBe(409);
  expect(upgradeConnector(store,actor,original,false)).toMatchObject({sharing:"personal_and_business",principal_id:builder.id});
  expect(f.grants()).toHaveLength(9);
  expect((await f.call("commit",approval)).status).toBe(401);
});

test("grant changes, key changes and revocation after prepare block commit without mutation",async()=>{
  for(const change of ["grants","spaces","extra-key","new-digest","revoked"]){
    const f=fixture(), {store,builder,principal}=f;
    const a=await f.prepare();
    if(change==="grants")store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='write'",principal);
    if(change==="spaces"){
      const project=id("project"),space=id("space");
      store.run("INSERT INTO projects VALUES(?,?,?,?)",project,builder.workspace_id,"Fictional",now());
      store.run("INSERT INTO spaces VALUES(?,?,?,?,?,?,?)",space,builder.workspace_id,project,"Sample","shared",f.actor.id,now());
      store.run("INSERT INTO grants VALUES(?,?,'read')",space,principal);
    }
    if(change==="extra-key")store.issueKey(principal);
    if(change==="new-digest")store.run("INSERT INTO credentials VALUES(?,?,?,?,NULL)",id("key"),f.actor.id,hash(f.proof),now());
    if(change==="revoked")store.run("UPDATE credentials SET revoked_at=? WHERE id=?",now(),builder.credential_id);
    const grants=f.grants();
    expect((await f.call("commit",a.approval)).status).toBe(change==="revoked"?401:409);
    expect(f.grants()).toEqual(grants);
    expect(store.one("SELECT count(*) n FROM memory_connectors").n).toBe(0);
    if(change!=="revoked")expect(store.authenticate(f.old)).toEqual(builder);
  }
});

test("queued jobs and dependent replies block a cutover, historical failures retain provenance",async()=>{
  const f=fixture(),{store,builder}=f;
  const a=await f.prepare();
  const e=f.event("fiction","The fictional garden opens in May.",builder);
  for(const status of ["queued","running","retry"]){
    store.run("UPDATE memory_jobs SET status=? WHERE id=?",status,e.job_id);
    expect((await f.call("prepare")).error.code).toBe("pending_work");
    expect((await f.call("commit",a.approval)).error.code).toBe("pending_work");
  }
  store.run("UPDATE memory_jobs SET status='failed' WHERE id=?",e.job_id);
  const r=f.recall("business:alex");
  store.run("INSERT INTO memory_reply_receipts VALUES(?,?)",e.id,r);
  expect((await f.call("commit",a.approval)).status).toBe(409);
  expect(store.authenticate(f.old)).toEqual(builder);
  store.run("DELETE FROM memory_reply_receipts WHERE event_pk=?",e.id);
  const before=store.one("SELECT * FROM memory_events WHERE id=?",e.id);
  expect((await f.call("commit",a.approval)).status).toBe(200);
  expect(store.one("SELECT * FROM memory_events WHERE id=?",e.id)).toEqual(before);
  expect(store.one("SELECT status FROM memory_jobs WHERE id=?",e.job_id).status).toBe("failed");
});

test("mid-commit storage failure rolls back grants, deliveries, keys, and one-time receipt",async()=>{
  const f=fixture(),{store}=f;
  const a=await f.prepare();
  const packet=f.recall("business:alex");
  store.db.exec("CREATE TRIGGER simulated_failure BEFORE UPDATE ON credentials BEGIN SELECT RAISE(ABORT,'fictional'); END;");
  expect((await f.call("commit",a.approval)).status).toBe(500);
  expect(store.authenticate(f.old)).toEqual(f.builder);
  expect(()=>store.authenticate(f.token)).toThrow();
  expect(f.grants()).toHaveLength(9);
  expect(store.one("SELECT recall_id FROM memory_delivery_links").recall_id).toBe(packet);
  expect(store.one("SELECT count(*) n FROM memory_connectors").n).toBe(0);
  store.db.exec("DROP TRIGGER simulated_failure");
  expect((await f.call("commit",a.approval)).status).toBe(200);
});
