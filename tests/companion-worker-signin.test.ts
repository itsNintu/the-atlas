import {expect,test} from "bun:test";
import {mkdtempSync,readdirSync,readFileSync,rmSync,unlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {MemoryWorker} from "../src/memory.ts";
import {ATLAS_RESPONSES_URL} from "../src/native-luna.ts";
import {at,fixture} from "./helpers.ts";

// Use a real service queue with all network access intercepted. JEV
// unavailability leaves the extraction decision to the native worker.
async function writable(run:(f:ReturnType<typeof setup>)=>Promise<void>) {
  const home=mkdtempSync(join(tmpdir(),"atlas-writable-"));
  const file=join(home,"auth.json");
  const env={
    THE_ATLAS_NATIVE_WORKER:"true",THE_ATLAS_WORKER:"true",THE_ATLAS_CODEX_HOME:home,
    THE_ATLAS_OPENAI_ROUTE:"subscription",THE_ATLAS_OAUTH_READ_ONLY:"false",
    THE_ATLAS_EMBEDDING_DISABLED:"true",THE_ATLAS_JEV_API_KEY:"jev-example",
    THE_ATLAS_JEV_URL:"http://127.0.0.1:1/jev",
  };
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  const fetch=globalThis.fetch;
  Object.assign(process.env,env);
  const {app,store,owner,call}=await fixture();
  function setup() {
    const actor=store.authenticate(owner.token);
    app.memory.bind(actor,actor.id,"wren");
    const event=(id:string)=>app.memory.event(actor,{
      client_id:"synthetic",agent_id:"wren",role:"user",author_id:"alex",operation:"upsert",
      thread_id:"trial",event_id:id,revision:1,observed_at:at,occurred_at:at,
      content:"I finished knitting the green scarf.",metadata:{},
    });
    const signIn=(account:string,seconds=3600,pending=false)=>{
      const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+seconds,
        "https://api.openai.com/auth":{chatgpt_account_id:account}})).toString("base64url");
      const raw=JSON.stringify({tokens:{access_token:"local."+payload+".synthetic",refresh_token:"fixture"},
        ...(pending ? {atlas_refresh_ambiguous_at:at} : {})});
      writeFileSync(file,raw,{mode:0o600});
      return raw;
    };
    signIn("first");
    const worker=new MemoryWorker(store,app.memory.inference);
    const status=async()=>(await call("GET","/v1/status")).body.memory_inference.digestion;
    const requests:string[]=[];
    const duringAdmission=(change:()=>void)=>{
      globalThis.fetch=(async(input:unknown):Promise<Response>=>{
        requests.push(String(input));
        if (String(input)===env.THE_ATLAS_JEV_URL) change();
        throw Error("No network in synthetic admission check");
      }) as typeof globalThis.fetch;
    };
    return {home,file,store,worker,signIn,status,event,requests,duringAdmission,jev:env.THE_ATLAS_JEV_URL};
  }
  try { await run(setup()); }
  finally {
    globalThis.fetch=fetch;
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
    store.close();
    rmSync(home,{recursive:true,force:true});
  }
}

for (const state of ["missing","malformed","different","different-expired","interrupted"] as const) {
  test("writable sign-in becomes "+state+" between admission and extraction",()=>writable(async f=>{
    const {job_id}=f.event("first");
    f.event("second");
    let replacement:string|undefined;
    f.duringAdmission(()=>{
      if (state==="missing") unlinkSync(f.file);
      else if (state==="malformed") writeFileSync(f.file,replacement="{");
      else if (state==="interrupted") replacement=f.signIn("first",-1,true);
      else replacement=f.signIn("second",state==="different"?3600:-1);
    });
    const job=()=>f.store.one("SELECT status,attempts,error_code,lease_token,lease_until FROM memory_jobs WHERE id=?",job_id);
    expect(await f.worker.runOnce()).toBe(true);
    expect(job()).toEqual({status:"retry",attempts:0,lease_token:null,lease_until:null,
      error_code:state.startsWith("different")?"native_identity_mismatch":"native_oauth_required"});
    expect(await f.status()).toBe("native_auth_required");
    f.store.run("UPDATE memory_jobs SET available_at=0 WHERE id=?",job_id);
    expect(await f.worker.runOnce()).toBe(false);
    expect(f.store.one("SELECT status,attempts FROM memory_jobs WHERE id<>?",job_id)).toEqual({status:"queued",attempts:0});
    expect(f.requests).toEqual([f.jev]);
    expect(readdirSync(f.home)).toEqual(replacement?["auth.json"]:[]);
    if (replacement) expect(readFileSync(f.file,"utf8")).toBe(replacement);
    f.signIn("first",4000);
    expect(await f.status()).toBe("configured");
    expect(job().attempts).toBe(0);
  }));
}

test("a writable provider rejection is distinct from a missing local sign-in",()=>writable(async f=>{
  const {job_id}=f.event("first");
  globalThis.fetch=(async(input:unknown)=>{
    f.requests.push(String(input));
    if (String(input)===f.jev) throw Error("Admission unavailable");
    return new Response(null,{status:403});
  }) as typeof globalThis.fetch;
  expect(await f.worker.runOnce()).toBe(true);
  expect(f.requests).toEqual([f.jev,ATLAS_RESPONSES_URL]);
  expect(f.store.one("SELECT status,attempts,error_code FROM memory_jobs WHERE id=?",job_id))
    .toEqual({status:"failed",attempts:1,error_code:"native_oauth_required"});
}));

test("invalid provider configuration still retires only expired final leases",()=>writable(async f=>{
  const first=f.event("first").job_id;
  const next=f.event("next").job_id;
  const last=f.event("last").job_id;
  f.store.run("UPDATE memory_jobs SET status='running',attempts=max_attempts,lease_token='a',lease_until=1 WHERE id=?",first);
  f.store.run("UPDATE memory_jobs SET status='running',attempts=1,lease_token='b',lease_until=1 WHERE id=?",next);
  f.store.run("UPDATE memory_jobs SET status='running',attempts=max_attempts,lease_token='c',lease_until=? WHERE id=?",Date.now()+60000,last);
  f.duringAdmission(()=>{});
  process.env.THE_ATLAS_OAUTH_READ_ONLY="ture";
  const state=(id:string)=>f.store.one("SELECT status,error_code,lease_token FROM memory_jobs WHERE id=?",id);
  expect(await f.worker.runOnce()).toBe(false);
  expect(state(first)).toEqual({status:"failed",error_code:"lease_exhausted",lease_token:null});
  expect(state(next)).toEqual({status:"running",error_code:null,lease_token:"b"});
  expect(state(last)).toEqual({status:"running",error_code:null,lease_token:"c"});
  expect(f.requests).toEqual([]);
}));
