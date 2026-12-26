import {expect,test} from "bun:test";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Inference} from "../src/inference.ts";
import {ApiError} from "../src/errors.ts";
import {ATLAS_RESPONSES_URL} from "../src/native-luna.ts";
import {recordProviderHold} from "../src/provider-availability.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Real queues, file reads and service transports with every fetch intercepted.
// Only failures are injected. No result can create an extracted memory.
const jev="http://127.0.0.1:1/jev", api="http://127.0.0.1:1/v1";
const config:Record<string,string|undefined>={
  THE_ATLAS_WORKER:"true",THE_ATLAS_NATIVE_WORKER:"true",THE_ATLAS_OPENAI_BASE_URL:api,
  THE_ATLAS_OPENAI_ROUTE:undefined,THREADATLAS_OPENAI_ROUTE:undefined,THE_ATLAS_CODEX_HOME:undefined,
  THE_ATLAS_PROVIDER_API_KEY:"test",THE_ATLAS_OAUTH_READ_ONLY:"false",THE_ATLAS_JEV_API_KEY:"test-jev",
  THE_ATLAS_EXTRACTION_MODEL:"test",THE_ATLAS_JEV_MODEL:"test",THE_ATLAS_INFERENCE_TIMEOUT_MS:"1000",
  THE_ATLAS_EMBEDDING_DISABLED:"true",THE_ATLAS_EMBED_URL:"",THE_ATLAS_EMBED_COMMAND:"",
  THE_ATLAS_JEV_URL:jev,THE_ATLAS_JEV_CONCURRENCY:"1",
};
function configure(values:typeof config) {
  for(const [key,value] of Object.entries(values)) {
    if(value===undefined) delete process.env[key];
    else process.env[key]=value;
  }
}

async function isolated(run:(fixture:ReturnType<typeof setup>)=>Promise<void>) {
  const original=globalThis.fetch;
  const previous=Object.fromEntries(Object.keys(config).map(key=>[key,process.env[key]]));
  configure(config);
  const home=mkdtempSync(join(tmpdir(),"atlas-dispatch-"));
  const inference=new Inference("service");
  const f=companionFixture(":memory:",inference);
  function setup() {
    const signIn=(seconds:number,account="first")=>{
      process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
      process.env.THE_ATLAS_CODEX_HOME=home;
      const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+seconds,
        "https://api.openai.com/auth":{chatgpt_account_id:account}})).toString("base64url");
      writeFileSync(join(home,"auth.json"),JSON.stringify({tokens:{
        access_token:"local."+payload+".unused",refresh_token:"synthetic",
      }}),{mode:0o600});
    };
    const job=(id:string)=>f.store.one("SELECT status,attempts,error_code FROM memory_jobs WHERE id=?",id);
    const admission=(id:string)=>f.store.one("SELECT decision,model FROM memory_event_admissions WHERE job_id=?",id);
    const calls:string[]=[];
    const intercept=(act:(url:string,body:any)=>Promise<number|Response|void>)=>{
      globalThis.fetch=(async(url:unknown,init:RequestInit)=>{
        calls.push(String(url));
        const result=await act(String(url),JSON.parse(String(init.body)));
        if(result instanceof Response) return result;
        if(result) return new Response(null,{status:result});
        throw Error("Synthetic network failure");
      }) as typeof fetch;
    };
    // Keep one admission in flight until the other is waiting for the slot.
    const pair=async(change:()=>void,status?:number)=>{
      const first=Promise.withResolvers<void>(),waiting=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
      intercept(async()=>{
        if(calls.length===1) {first.resolve();await release.promise;return status;}
      });
      const a=f.event("trip","I just returned from Oslo.",at(2),{thread_id:"away"});
      const done=f.worker.runOnce();
      await first.promise;
      const audit=inference.audit.bind(inference);
      inference.audit=(...args)=>{
        const request=audit(...args);
        waiting.resolve();
        return request;
      };
      const b=f.event("painting","I painted the lantern blue.",at(3));
      const next=f.worker.runOnce();
      try {await waiting.promise;change();}
      finally {release.resolve();await Promise.all([done,next]);}
      return [a.job_id!,b.job_id!];
    };
    return {...f,signIn,inference,job,admission,calls,intercept,pair};
  }
  try {await run(setup());}
  finally {
    globalThis.fetch=original;
    configure(previous);
    f.store.close();
    rmSync(home,{recursive:true,force:true});
  }
}

for(const change of ["deletion","edit","write revocation","previous turn withdrawal"])
  test("a queued JEV admission checks for "+change+" before sending",()=>isolated(async f=>{
    if(change==="previous turn withdrawal")
      f.seed("earlier",at(1),"I bought a paper lantern.");
    const [,id]=await f.pair(()=>{
      if(change==="deletion") f.remove("painting");
      if(change==="edit") f.event("painting","I painted the lantern green.",at(3),{revision:2});
      if(change==="write revocation")
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='write'",f.actor.id);
      if(change==="previous turn withdrawal") f.remove("earlier");
    });
    expect(f.calls.filter(url=>url===jev)).toHaveLength(1);
    expect(f.admission(id)).toBeNull();
    expect(f.job(id)).toMatchObject(change==="previous turn withdrawal"?
      {status:"retry",error_code:"curation_context_changed"}:{status:"cancelled"});
    expect(f.store.one("SELECT 1 FROM memory_provider_holds")).toBeNull();
  }));

for(const [setting,value] of Object.entries({
  OPENAI_ROUTE:"subscription",WORKER:"false",PROVIDER_API_KEY:" ",OPENAI_BASE_URL:"invalid",
  JEV_API_KEY:"",JEV_URL:"invalid",EMBED_COMMAND:"unavailable",
  EXTRACTION_MODEL:"",JEV_MODEL:" ",INFERENCE_TIMEOUT_MS:"invalid",
}))
  test("a change to "+setting+" pauses both jobs and preserves only the attempted admission",()=>isolated(async f=>{
    const ids=await f.pair(()=>{
      process.env["THE_ATLAS_"+setting]=value;
      if(setting==="EMBED_COMMAND") process.env.THE_ATLAS_EMBEDDING_DISABLED="false";
    });
    expect(f.calls).toEqual([jev]);
    expect(f.admission(ids[0])).toEqual({decision:"unavailable",model:"jev_unavailable"});
    expect(f.admission(ids[1])).toBeNull();
    for(const id of ids) expect(f.job(id)).toEqual({status:"retry",attempts:0,
      error_code:setting==="OPENAI_ROUTE"?"native_route_changed":"memory_configuration_changed"});
    expect(f.store.one("SELECT 1 FROM memory_provider_holds")).toBeNull();
    f.store.run("UPDATE memory_jobs SET available_at=0");
    expect(await f.worker.runOnce()).toBe(false);
    configure(config);
    for(const _ of ids) expect(await f.worker.runOnce()).toBe(true);
    expect(f.calls.filter(url=>url===jev)).toHaveLength(2);
    expect(f.calls.filter(url=>url===api+"/responses")).toHaveLength(2);
    for(const id of ids) expect(f.job(id)).toEqual({status:"retry",attempts:1,error_code:"native_unavailable"});
  }));

test("a new JEV key conflict blocks a waiting admission and restores both attempts",()=>isolated(async f=>{
  const [first,next]=await f.pair(()=>{process.env.THE_ATLAS_JEV_API_KEY=process.env.THE_ATLAS_PROVIDER_API_KEY!;});
  expect(f.calls).toEqual([jev]);
  expect(f.admission(first)).toMatchObject({decision:"unavailable"});
  expect(f.admission(next)).toBeNull();
  for(const id of [first,next]) expect(f.job(id)).toEqual({status:"retry",attempts:0,error_code:"memory_configuration_changed"});
}));

test("a copied subscription token blocks both the next admission and extraction after a queue wait",()=>isolated(async f=>{
  f.signIn(3600);
  const [first,next]=await f.pair(()=>{process.env.THE_ATLAS_JEV_API_KEY="synthetic";});
  expect(f.calls).toEqual([jev]);
  expect(f.admission(first)).toMatchObject({decision:"unavailable"});
  expect(f.admission(next)).toBeNull();
  for(const id of [first,next])
    expect(f.job(id)).toEqual({status:"retry",attempts:0,error_code:"memory_configuration_changed"});
  f.store.run("UPDATE memory_jobs SET available_at=0");
  expect(await f.worker.runOnce()).toBe(false);
  process.env.THE_ATLAS_JEV_API_KEY="replacement-jev";
  for(const _ of [first,next]) expect(await f.worker.runOnce()).toBe(true);
  expect(f.calls.filter(url=>url===jev)).toHaveLength(2);
  expect(f.calls.filter(url=>url===ATLAS_RESPONSES_URL)).toHaveLength(2);
}));

test("a queued JEV request rechecks the subscription account after waiting",()=>isolated(async f=>{
  f.signIn(3600);
  const [first,next]=await f.pair(()=>f.signIn(7200,"second"));
  expect(f.calls).toEqual([jev]);
  expect(f.admission(first)).toEqual({decision:"unavailable",model:"jev_unavailable"});
  expect(f.admission(next)).toBeNull();
  expect(f.job(first)).toEqual({status:"retry",attempts:0,error_code:"native_identity_mismatch"});
  expect(f.job(next)).toEqual({status:"retry",attempts:0,error_code:"memory_configuration_changed"});
}));

test("a JEV payment hold reaches the next waiter before its slot is released",()=>isolated(async f=>{
  const [first,next]=await f.pair(()=>{},402);
  expect(f.calls).toEqual([jev,api+"/responses",api+"/responses"]);
  expect(f.admission(first)).toEqual({decision:"unavailable",model:"jev_http_error"});
  expect(f.admission(next)).toEqual({decision:"unavailable",model:"jev_circuit_open"});
  expect(f.store.all("SELECT provider,upstream_status FROM memory_provider_holds"))
    .toEqual([{provider:"jev",upstream_status:402}]);
}));

test("a wrong-model JEV probe cannot skip a message or clear the hold",()=>isolated(async f=>{
  recordProviderHold(f.store,"jev",new ApiError(503,"jev_http_error","JEV HTTP 402",false,{upstream_status:402}),0);
  f.intercept(async url=>{
    if(url===jev) return Response.json({model:"unexpected-model",usage:{input_tokens:1,output_tokens:1},
      answers:{decision:{type:"choice",choice:"noise",confidence:1,probabilities:{
        durable_candidate:0,session_episode:0,session_context:0,noise:1,uncertain:0}}}});
  });
  const id=f.event("painting","I painted my lantern blue.",at(3)).job_id!;
  await f.worker.runOnce();
  expect(f.calls).toEqual([jev,api+"/responses"]);
  expect(f.admission(id)).toEqual({decision:"unavailable",model:"jev_invalid_response"});
  expect(f.job(id)).toEqual({status:"retry",attempts:1,error_code:"native_unavailable"});
  expect(f.store.one("SELECT upstream_status,probe_token,probe_until FROM memory_provider_holds WHERE provider='jev'"))
    .toEqual({upstream_status:402,probe_token:null,probe_until:null});
  expect(f.store.one("SELECT 1 FROM memories")).toBeNull();
}));

test("a new Luna hold defers already claimed work without paying for a queued admission",()=>isolated(async f=>{
  let deadline=0;
  const ids=await f.pair(()=>{
    deadline=recordProviderHold(f.store,"luna",new ApiError(503,"native_quota","Capacity",true,
      {upstream_status:429,retry_after_ms:30_000}));
  });
  expect(f.calls).toEqual([jev]);
  expect(f.admission(ids[0])).toEqual({decision:"unavailable",model:"jev_unavailable"});
  expect(f.admission(ids[1])).toBeNull();
  for(const id of ids) {
    expect(f.job(id)).toEqual({status:"retry",attempts:0,error_code:"native_circuit_open"});
    expect(f.store.one("SELECT available_at FROM memory_jobs WHERE id=?",id)?.available_at).toBe(deadline);
  }
  expect(await f.worker.runOnce()).toBe(false);
  // A real recovery attempt may now claim one of the jobs.
  f.store.run("UPDATE memory_provider_holds SET hold_until=0");
  f.store.run("UPDATE memory_jobs SET available_at=0");
  expect(await f.worker.runOnce()).toBe(true);
  expect(f.calls.filter(url=>url===api+"/responses")).toHaveLength(1);
  expect(f.store.one("SELECT probe_token,hold_until FROM memory_provider_holds"))
    .toEqual({probe_token:null,hold_until:0});
}));

test("a capacity hold while replacing a rejected token stops a second subscription request",()=>isolated(async f=>{
  f.signIn(3600);
  f.intercept(async url=>{
    if (url!==ATLAS_RESPONSES_URL) return;
    recordProviderHold(f.store,"luna",new ApiError(503,"native_quota","Capacity",true,
      {upstream_status:402,retry_after_ms:30_000}));
    f.signIn(7200);
    return 401;
  });
  const id=f.event("workshop","I glazed the bowl at the workshop.",at(1)).job_id!;
  await f.worker.runOnce();
  expect(f.calls).toEqual([jev,ATLAS_RESPONSES_URL]);
  expect(f.job(id)).toEqual({status:"retry",attempts:0,error_code:"native_circuit_open"});
  expect(f.store.one("SELECT upstream_status FROM memory_provider_holds WHERE provider='luna'"))
    .toEqual({upstream_status:402});
}));

test("a graph-area request waiting on a retry checks its candidate again",()=>isolated(async f=>{
  f.intercept(async()=>{});
  const id=f.event("painting","I painted my lantern blue.",at(3)).job_id!;
  await f.worker.runOnce();
  expect(f.admission(id)).toEqual({decision:"unavailable",model:"jev_unavailable"});
  f.store.run("UPDATE memory_jobs SET available_at=? WHERE id=?",Date.now()+60_000,id);
  f.seed("earlier",at(1),"My lantern is made of glass.",
    {kind:"assertion",subject:"Lantern",predicate:"material",object:"glass"},{thread_id:"other"});
  const entered=Promise.withResolvers<void>(),queued=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  f.calls.length=0;
  f.intercept(async()=>{
    if(f.calls.length===1) {entered.resolve();await release.promise;}
  });
  f.event("trip","I just returned from Oslo.",at(2),{thread_id:"away"});
  const first=f.worker.runOnce();
  await entered.promise;
  const route=f.inference.routeGraphArea.bind(f.inference);
  f.inference.routeGraphArea=(...args)=>{
    const request=route(...args);
    queued.resolve();
    return request;
  };
  f.store.run("UPDATE memory_jobs SET available_at=0 WHERE id=?",id);
  const next=f.worker.runOnce();
  try {await queued.promise;f.remove("earlier");}
  finally {release.resolve();await Promise.all([first,next]);}
  expect(f.calls).toEqual([jev,api+"/responses"]);
  expect(f.job(id)).toMatchObject({status:"retry",error_code:"curation_context_changed"});
  expect(f.store.one("SELECT 1 FROM memory_jev_routes")).toBeNull();
}));

test("a candidate withdrawn during the first relationship check blocks the waiting checks",()=>isolated(async f=>{
  for(const name of ["bronze","glass","wood"])
    f.seed(name,at(1),"My lantern is made of "+name+".",
      {kind:"assertion",subject:"Lantern",predicate:"material",object:name},{thread_id:"other"});
  let relationships=0;
  f.intercept(async(_url,body)=>{
    if(body.state?.candidate && ++relationships===1) f.remove("bronze");
  });
  const id=f.event("painting","I painted my lantern blue.",at(3)).job_id!;
  await f.worker.runOnce();
  expect(f.calls).toEqual([jev,jev,jev]);
  expect(relationships).toBe(1);
  expect(f.job(id)).toMatchObject({status:"retry",error_code:"curation_context_changed"});
  expect(f.store.one("SELECT 1 FROM memory_jev_routes WHERE kind='relationship'")).toBeNull();
}));

for(const stage of ["extract","identity","reconcile"])
  test("a same-account OAuth renewal rechecks the source before retrying "+stage,()=>isolated(async f=>{
    f.signIn(3600);
    // Supply only the authored extraction needed to reach each later phase.
    if(stage!=="extract") f.inference.curate=async({event})=>({decisions:[{
      kind:"assertion",scope:"agent:wren",subject:"Lantern",predicate:"color",object:"blue",
      valid_from:event.occurred_at,valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id],
    }]});
    if(stage==="reconcile") f.inference.resolveEntities=async()=>({
      identity:{subject:"Lantern",object:"blue",entity_aliases:[]},
    });
    let phase:string|undefined;
    f.intercept(async(url,body)=>{
      if(url!==ATLAS_RESPONSES_URL) return;
      const text=body.input[0].content[0].text;
      phase=JSON.parse(text.slice(text.indexOf("\n")+1)).phase??"extract";
      f.remove("painting");
      f.signIn(7200);
      return 401;
    });
    const id=f.event("painting","I painted the lantern blue.",at(3)).job_id!;
    await f.worker.runOnce();
    expect(phase).toBe(stage);
    expect(f.calls).toEqual([jev,ATLAS_RESPONSES_URL]);
    expect(f.job(id)).toMatchObject({status:"cancelled"});
    expect(f.store.one("SELECT 1 FROM memories")).toBeNull();
  }));
