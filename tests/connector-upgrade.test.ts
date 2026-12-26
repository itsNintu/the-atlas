import {test,expect} from "bun:test";
import {join} from "node:path";
import {existsSync,readFileSync,statSync} from "node:fs";
import {lab,script,at,first,question,syntheticFile} from "./connect-lab.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {PROTOCOL,sha256,loadCredential,request} from "../plugins/atlas-memory/scripts/wire.ts";
import {id} from "../src/store.ts";

async function legacyDevice(){
  const f=await lab();
  const fixture=await f.bind("portable","observer");
  const agent_id="cedar",client_id="hermes",token=id("test");
  const issued=(await f.call("POST","/v1/memory/agents",{agent_id,token_hash:sha256(token),name:"Cedar"})).body.data;
  const key=join(fixture.home,"old.json"),file=join(fixture.home,"enrolled.json"),state=join(fixture.home,"new");
  const original={agent_id,name:"Cedar",url:f.url,token};
  syntheticFile(key,original);
  const body={agent_id,principal_id:issued.principal_id,credential_id:issued.credential_id,token_hash:sha256(id("new")),
    connector:{client_id,protocol:PROTOCOL,sharing:"personal_and_business",proof_hash:sha256(id("test"))}};
  const event=(message:string,text=first,extra={})=>f.call("POST","/v1/events",{client_id,event_id:message,agent_id,thread_id:"before",role:"user",
    author_id:"alex",operation:"upsert",revision:1,occurred_at:at,observed_at:at,content:text,...extra},token);
  const call=async(action:string,body:any,actor:string)=>
    f.call("POST","/v1/memory/connector/"+action,body,actor);
  const prepare=(b=body,a=token)=>call("prepare",b,a);
  const accept=(b=body,a=f.owner.token)=>call("upgrade",b,a);
  const run=(...extra:string[])=>fixture.run([process.execPath,join(script,"connect.ts"),"upgrade",fixture.admin,
    key,file,f.url,client_id,"personal_and_business",...extra],"");
  return {f,fixture,agent_id,client_id,token,issued,key,file,state,original,body,event,prepare,accept,run};
}

test("legacy upgrade needs matching private agent and administrator approvals without enlarging a grant",async()=>{
  const x=await legacyDevice(),{f,prepare,accept,body}=x;
  try{
    expect((await accept()).status).toBe(409);
    for(const denied of [f.owner.token,f.other.token,x.fixture.c.token])
      expect((await prepare(body,denied)).status).toBe(403);
    expect((await prepare({...body,connector:{...body.connector,sharing:"private"}})).status).toBe(409);
    expect((await prepare()).status).toBe(200);
    expect((await accept(body,x.token)).status).toBe(403);
    expect((await accept(body,f.other.token)).status).toBe(404);
    expect((await accept({...body,token_hash:sha256(id("other"))})).status).toBe(409);
    expect((await accept({...body,connector:{...body.connector,proof_hash:sha256(id("other"))}})).status).toBe(409);
    f.store.run("UPDATE memory_connector_upgrades SET expires_at=0");
    expect((await accept()).status).toBe(409);
    expect((await prepare()).status).toBe(200);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='delete' AND scope='user:alex'",body.principal_id);
    expect((await accept()).status).toBe(409);
    expect((await prepare()).status).toBe(200);
    expect((await accept()).status).toBe(200);
    expect(f.store.one("SELECT count(*) n FROM memory_grants WHERE principal_id=? AND action='delete' AND scope='user:alex'",body.principal_id).n).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memory_connector_upgrades").n).toBe(0);
    expect(()=>f.store.authenticate(x.token)).toThrow();
  }finally{f.close()}
});

test("new private credential and proof keep the existing principal, private knowledge and immutable source history",async()=>{
  const {f,fixture,original,token,key,issued,file,state,event,run,client_id,agent_id}=await legacyDevice();
  try{
    f.decisions.set(first,{subject:"Alex",predicate:"tea_preference",object:"bergamot tea for breakfast",scope:"agent:cedar"});
    expect((await event("known")).status).toBe(200);
    const held=await run();
    expect(JSON.parse(held.out)).toMatchObject({error:"pending_work"});
    expect(held.code).toBe(1);
    expect(statSync(file).mode&0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(key,"utf8"))).toEqual(original);
    expect(f.store.authenticate(token).id).toBe(issued.principal_id);
    await f.drain();
    const legacy=new Client(loadCredential(key,client_id,"hermes"),join(fixture.home,"legacy"));
    try{
      const proof=await f.call("POST","/v1/recall",{agent_id,query:question,thread_id:"prior"},token);
      expect(proof.body.data.context).toContain("bergamot");
      expect(await legacy.packet({session:"t",turn:"t",query:question})).toMatchObject({
        context:"",state:"enrollment_required",count:0});
      expect(legacy.box.status().activity.enrollment_required.n).toBe(1);
    }finally{legacy.close()}
    const before=f.store.all("SELECT * FROM memory_events");
    const ok=await run("--finish");
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.out)).toMatchObject({principal_id:issued.principal_id,workspace_id:f.owner.workspace_id,client_id,agent_id,
      previous_credential:issued.credential_id});
    expect(JSON.parse((await run()).out)).toMatchObject({error:"file_exists"});
    expect((await run("--finish")).out).toBe(ok.out);
    const cred=loadCredential(file,client_id);
    expect(cred.token).not.toBe(token);
    const diagnostics=ok.out+ok.err+held.out+held.err+JSON.stringify(f.store.all("SELECT * FROM idempotency"));
    for(const secret of [token,cred.token,cred.capture_key!,f.owner.token,first])expect(diagnostics).not.toContain(secret);
    f.restart();
    expect(f.store.all("SELECT * FROM memory_events")).toEqual(before);
    expect((await event("late")).status).toBe(401);
    const active=new Client(cred,state);
    try{
      expect((await active.doctor()).grants?.read.sort()).toEqual(["agent:cedar","business:alex","user:alex"]);
      expect((await active.packet({session:"t",turn:"new",query:question})).context).toContain("bergamot");
      expect((await fixture.client.packet({session:"t",turn:"new",query:question})).context).toBe("");
      expect((await f.call("POST","/v1/recall",{agent_id,query:question,thread_id:"legacy"})).status).toBe(403);
      expect(active.capture({session:"new",source:"message",producer:"owner_input",text:"New speech.",occurred_at:at})).toBe("captured");
      expect(await active.box.flush()).toBe(1);
    }finally{active.close()}
    expect(existsSync(key)).toBe(true);
  }finally{f.close()}
});

test("conflicting machine keys or revocation during preparation prevent cutover",async()=>{
  const {f,prepare,accept,issued}=await legacyDevice();
  try{
    expect((await prepare()).status).toBe(200);
    const other=f.store.issueKey(issued.principal_id);
    expect((await accept()).status).toBe(409);
    f.store.run("UPDATE credentials SET revoked_at=? WHERE id IN (?,?)",at,other.credential_id,issued.credential_id);
    expect((await accept()).status).toBe(409);
    expect(f.store.one("SELECT count(*) n FROM memory_connectors WHERE principal_id=?",issued.principal_id).n).toBe(0);
  }finally{f.close()}
});

test("doctor checks the host proof without making a capture, even when the bearer is valid",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  const wrong=new Client({...c.c,capture_key:id("other")},join(c.home,"wrong"));
  try{
    const result=await wrong.doctor();
    expect(result).toMatchObject({connected:false,code:"connector_denied",status:403});
    expect(wrong.box.status().blocked).toBe("grant_denied");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect((await c.client.doctor()).connected).toBe(true);
  }finally{wrong.close();f.close()}
});

test("if the upgrade receipt is lost, --finish authenticates the committed key pair without duplicating the agent",async()=>{
  const {f,run,file,token,issued}=await legacyDevice();
  try{
    const http=f.app.fetch.bind(f.app);
    let dropped=false;
    f.app.fetch=async req=>{
      const response=await http(req);
      if(!dropped&&new URL(req.url).pathname==="/v1/memory/connector/upgrade"&&response.ok){
        dropped=true;return new Response("",{status:503});
      }
      return response;
    };
    expect((await run()).code).toBe(1);
    expect(dropped).toBe(true);
    expect(()=>f.store.authenticate(token)).toThrow();
    const secret=readFileSync(file,"utf8");
    f.restart();
    const confirmed=await run("--finish");
    expect(confirmed.code).toBe(0);
    expect(JSON.parse(confirmed.out).principal_id).toBe(issued.principal_id);
    expect(readFileSync(file,"utf8")).toBe(secret);
    expect(f.store.one("SELECT count(*) n FROM credentials WHERE principal_id=? AND revoked_at IS NULL",issued.principal_id).n).toBe(1);
  }finally{f.close()}
});

for(const form of ["single","legacy_parts","retained","shared_owner"]){
  test("upgraded source withdrawal covers a reviewed "+form+" and its new correction without restoring the old claim",async()=>{
    const {f,file,event,run,agent_id,client_id,fixture}=await legacyDevice();
    const scope=form==="shared_owner"?"user:alex":"agent:cedar";
    try{
      f.decisions.set(first,{subject:"Alex",predicate:"tea_preference",object:"bergamot tea for breakfast",scope});
      const parts=form==="legacy_parts"?2:1;
      for(let n=0;n<parts;n++){
        const key=parts===1?"primary":"primary:part:"+n;
        const extra=parts===1?{}:{evidence_root_ids:["primary"],metadata:{part_index:n,part_count:parts}};
        expect((await event(key,n===0?first:"Another part of the same message.",extra)).status).toBe(200);
      }
      await f.drain();
      if(form==="retained")f.store.run("UPDATE memory_events SET metadata_json=NULL,content=NULL");
      expect((await run()).code).toBe(0);
      const c=loadCredential(file,client_id);
      const view=async(id:string)=> (await request(c,"/v1/memory/inspect",2000,JSON.stringify({agent_id,memory_id:id}))).data;
      const base=(p:any)=>({agent_id,client_id,protocol:PROTOCOL,memory_id:p.memory_id,scope,expected_sha256:p.proof_sha256});
      const m=f.store.one("SELECT id FROM memories");
      const p=await view(m.id);
      expect(p.withdrawal).toMatchObject({sources:parts,legacy_sources:parts});
      if(form==="shared_owner"){
        const read=await request(fixture.c,"/v1/memory/inspect",2000,JSON.stringify({agent_id:"observer",memory_id:m.id}));
        expect(read.data.withdrawal).toBeNull();
      }
      const change=await request(c,"/v1/memory/correct",3000,JSON.stringify({...base(p),statement:"I meant mint tea.",
        object:"mint tea",change:"correction"}),"changed");
      expect(change.status).toBe(200);
      f.restart();
      const next=await view(change.data.memory_id);
      expect(next.withdrawal).toMatchObject({sources:parts+1,legacy_sources:parts});
      expect((await request(c,"/v1/memory/forget",3000,JSON.stringify(base(next)),"remove")).data.forgotten).toBe(parts+1);
      f.restart();
      expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(0);
      expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL OR status<>'forgotten'").n).toBe(0);
    }finally{f.close()}
  });
}

test("even a private legacy marker cannot authorize withdrawal of another conversation via a reused root",async()=>{
  const {f,file,event,run,agent_id,client_id}=await legacyDevice();
  try{
    f.decisions.set(first,{subject:"Alex",predicate:"tea_preference",object:"bergamot tea for breakfast",scope:"agent:cedar"});
    const extra={metadata:{visibility:"private"},evidence_root_ids:["prior-shared-root"]};
    await event("one",first,extra);await event("different","Separate private message.",{...extra,thread_id:"another"});
    await f.drain();
    expect((await run()).code).toBe(0);
    const c=loadCredential(file,client_id),memory_id=f.store.one("SELECT id FROM memories").id;
    const {data}=await request(c,"/v1/memory/inspect",2000,JSON.stringify({agent_id,memory_id}));
    expect(data.withdrawal).toBeNull();
    const r=await request(c,"/v1/memory/forget",3000,JSON.stringify({agent_id,memory_id,protocol:PROTOCOL,
      client_id,scope:"agent:cedar",expected_sha256:data.proof_sha256}),"refuse");
    expect(r.code).toBe("withdrawal_unavailable");
    // Guessing the old native event ID must not bypass the review guard
    // or take ownership of the shared root under the new proof.
    for(const operation of ["delete","upsert"]){
      const response=await request(c,"/v1/events",3000,JSON.stringify({agent_id,protocol:PROTOCOL,client_id,
        event_id:"one",thread_id:"before",producer:"owner_input",occurred_at:at,observed_at:at,revision:2,
        operation,content:operation==="delete"?"":"Replaced private message."}),"direct-"+operation);
      expect(response.code).toBe("event_identity_conflict");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(2);
  }finally{f.close()}
});

for (const scope of ["agent:cedar","business:alex","user:alex"]) {
  test("legacy freshness respects "+scope+" even without a visibility marker after cutover",async()=>{
    const {f,file,run,event,fixture,agent_id,client_id,issued}=await legacyDevice();
    try{
      f.decisions.set(first,{subject:"Alex",predicate:"tea_preference",object:"bergamot tea for breakfast",scope});
      await event("legacy-first");await f.drain();
      expect(f.store.one("SELECT COUNT(*) n FROM memory_event_controls").n).toBe(0);
      expect((await run()).code).toBe(0);
      const c=loadCredential(file,client_id);
      const read=async(agent:string,token:string)=>(await f.call("POST","/v1/recall",{
        agent_id:agent,query:question,thread_id:"time"},token)).body.data;
      expect((await read(agent_id,c.token)).freshness.latest_accepted_at).toBeTruthy();
      const elsewhere=await read("observer",fixture.c.token);
      if(scope==="user:alex")expect(elsewhere.freshness.latest_accepted_at).toBeTruthy();
      else{
        expect(elsewhere.memories).toHaveLength(0);
        expect(elsewhere.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null});
      }
      if(scope.startsWith("agent:"))return;
      expect((await f.call("POST","/v1/memory/grants",{principal_id:issued.principal_id,scope,actions:[]})).status).toBe(200);
      const result=await read(agent_id,c.token);
      expect(result.memories).toHaveLength(0);
      expect(result.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null});
    }finally{f.close()}
  });
}

test("principal-based legacy Hermes keys use authenticated discovery for diagnostics and recoverable upgrades",async()=>{
  const {f,fixture,key,file,state,run,issued,agent_id,token}=await legacyDevice();
  try{
    const previous={url:f.url,token,principal_id:issued.principal_id,credential_id:issued.credential_id};
    syntheticFile(key,previous);
    const cli=(action:string)=>fixture.run([process.execPath,join(script,"connect.ts"),action,key,state,"hermes"],"");
    const result=await cli("doctor");
    expect(JSON.parse(result.out)).toMatchObject({connected:true,agent:agent_id,principal:issued.principal_id,
      credential:issued.credential_id,client:"hermes",capture:"legacy",protocol:PROTOCOL});
    expect(result.code).toBe(0);
    expect(result.out+result.err).not.toContain(token);
    expect(f.store.one("SELECT count(*) n FROM memory_connector_upgrades").n).toBe(0);
    expect(existsSync(file)).toBe(false);
    // A diagnostic lookup cannot implicitly enable the observer or flush.
    expect((await cli("flush")).code).toBe(1);
    expect(()=>loadCredential(key,"hermes","hermes")).toThrow();
    const upgraded=await run();
    expect(upgraded.code).toBe(0);
    expect(JSON.parse(upgraded.out)).toMatchObject({agent_id,principal_id:issued.principal_id,
      previous_credential:issued.credential_id});
    expect(()=>f.store.authenticate(token)).toThrow();
    const retry=await run("--finish");
    expect(retry.code).toBe(0);
    expect(retry.out).toBe(upgraded.out);
    expect(readFileSync(key,"utf8")).toBe(JSON.stringify(previous));
    expect((await cli("doctor")).out).not.toContain(token);
    expect(loadCredential(file,"hermes").agent_id).toBe(agent_id);
    syntheticFile(key,{...previous,credential_id:id("key")});
    expect((await run("--finish")).code).toBe(1);
  }finally{f.close()}
});

test("legacy diagnostics and upgrade reject conflicting or partial identity before creating local state",async()=>{
  const {f,fixture,key,file,state,run,issued,agent_id,token}=await legacyDevice();
  try{
    const previous={url:f.url,token,principal_id:issued.principal_id,credential_id:issued.credential_id};
    for(const changed of [
      {principal_id:id("agent")},{credential_id:id("key")},{principal_id:undefined},
      {credential_id:undefined},{workspace_id:id("workspace")},{agent_id:"incorrect"},
      {agent_id,principal_id:id("agent")},{protocol:"future"},{client_id:"hermes"},{capture_key:"secret"}
    ]){
      syntheticFile(key,{...previous,...changed});
      const check=await fixture.run([process.execPath,join(script,"connect.ts"),"doctor",key,state,"hermes"],"");
      expect(JSON.parse(check.out).connected).not.toBe(true);
      expect(check.out+check.err).not.toContain(token);
      expect(existsSync(state)).toBe(false);
      const upgrade=await run();
      expect(upgrade.code).toBe(1);
      expect(upgrade.out+upgrade.err).not.toContain(token);
      expect(existsSync(file)).toBe(false);
    }
    expect(f.store.one("SELECT count(*) n FROM memory_connector_upgrades").n).toBe(0);
    expect(f.store.authenticate(token).id).toBe(issued.principal_id);
  }finally{f.close()}
});

test("an enrolled bearer stripped of its proof cannot masquerade as a legacy client",async()=>{
  const {f,fixture,key,file,state,run,agent_id}=await legacyDevice();
  try{
    expect((await run()).code).toBe(0);
    const {url,token}=loadCredential(file,"hermes");
    syntheticFile(key,{url,agent_id,token});
    const result=await fixture.run([process.execPath,join(script,"connect.ts"),"doctor",key,state,"hermes"],"");
    expect(JSON.parse(result.out).connected).not.toBe(true);
    expect(existsSync(state)).toBe(false);
    const c=new Client(loadCredential(key,"hermes","hermes"),join(fixture.home,"other-state"));
    try{expect((await c.doctor()).connected).toBe(false)}finally{c.close()}
  }finally{f.close()}
});

test("legacy inspection keeps an enrolled proof and refuses an offline or mismatched legacy service",async()=>{
  const {f,fixture,key,file,issued,token,run}=await legacyDevice();
  try{
    const state=join(fixture.home,"validation");
    const inspect=(path:string)=>fixture.run([process.execPath,join(script,"connect.ts"),"doctor",path,state,"hermes"],"");
    syntheticFile(key,{url:f.url,token,principal_id:issued.principal_id,credential_id:issued.credential_id});
    f.setOnline(false);
    expect(JSON.parse((await inspect(key)).out).connected).not.toBe(true);
    expect((await run()).code).toBe(1);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(state)).toBe(false);
    f.setOnline(true);
    expect((await run()).code).toBe(0);
    const ok=await inspect(file);
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.out)).toMatchObject({connected:true,capture:"attested",client:"hermes",principal:issued.principal_id});
    expect(ok.out+ok.err).not.toContain(loadCredential(file,"hermes").capture_key!);
  }finally{f.close()}
});
