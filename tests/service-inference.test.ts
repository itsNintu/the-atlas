import {test, expect} from "bun:test";
import {Inference} from "../src/inference.ts";
import {ApiError} from "../src/errors.ts";
import {NativeOpenAIWorker} from "../src/native-openai.ts";
import {recordProviderHold} from "../src/provider-availability.ts";
import {OpenAICompatible, providerStatus} from "../src/provider.ts";
import {Memory, MemoryWorker, memoryTokens} from "../src/memory.ts";
import {at, first, lab, question, tea} from "./connect-lab.ts";

// Intercept at the last local transport seam. The legacy command is a
// deliberately nonexistent marker and no command or external URL is used.
const config={
  WORKER:"true", NATIVE_WORKER:"false", PROVIDER_API_KEY:"synthetic",
  PROVIDER_BASE_URL:"http://127.0.0.1:1", OPENAI_BASE_URL:"http://127.0.0.1:1",
  JEV_API_KEY:"", CODEX_HOME:"", INFERENCE_COMMAND:'["missing-fixture"]',
  EMBED_COMMAND:"", EMBED_URL:"", EMBEDDING_DISABLED:"false"
};
function configure(extra:Record<string,string>={},ambient:Record<string,string|undefined>={}){
  const old=new Map<string,string|undefined>();
  const env=Object.fromEntries(Object.entries({...config,...extra}).map(([k,v])=>["THE_ATLAS_"+k,v]));
  for(const [key,v] of Object.entries({...env,...ambient})){
    old.set(key,process.env[key]);
    if(v===undefined)delete process.env[key];else process.env[key]=v;
  }
  return ()=>{for(const [k,v] of old)if(v===undefined)delete process.env[k];else process.env[k]=v};
}

const nativeConfig={
  NATIVE_WORKER:"true",JEV_API_KEY:"private-marker",JEV_URL:"https://example.invalid/jev",
  CODEX_HOME:"/unused/private-marker",OAUTH_READ_ONLY:"false",INFERENCE_COMMAND:"",
};
const ambient={THE_ATLAS_OPENAI_ROUTE:undefined,THREADATLAS_OPENAI_ROUTE:undefined,
  THREADATLAS_PROVIDER_API_KEY:"legacy",THREADATLAS_JEV_API_KEY:"legacy-jev",OPENAI_API_KEY:"private-marker-openai"};
const unusableKeys=[""," \t ","private-marker extra","private-marker\n","private-marker\u007f","private-marker\u200b"];
const invalidEndpoints=["http://private-marker.invalid/api","private-marker","ftp://localhost/private-marker",
  "https:private-marker","https://private-marker@example.invalid","https://example.invalid/#private-marker"];

test("malformed active settings stop service claims before any provider request",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const defaults={
    ...nativeConfig,OPENAI_PROJECT_ID:"proj_test",EXTRACTION_MODEL:"local/model-1",JEV_MODEL:"jury",
    EMBEDDING_MODEL:"vector",CODEX_REASONING_EFFORT:"low",INFERENCE_TIMEOUT_MS:"1000",
  };
  const restore=configure(defaults,ambient);
  try{
    c.client.capture({source:"settings",producer:"owner_input",visibility:"shared",session:"t",text:first,occurred_at:at});
    await c.client.box.flush();
    const worker=new MemoryWorker(f.store);
    f.app.memory.inference=worker.inference;
    const calls:string[]=[];
    for(const fn of ["audit","curate","embed"])
      (worker.inference as any)[fn]=async()=>{calls.push(fn);throw Error("unexpected dispatch")};
    const held=async(name:string,value:string,provider?:"luna"|"jev")=>{
      const env="THE_ATLAS_"+name,previous=process.env[env]!;
      process.env[env]=value;
      const digestion=name==="WORKER"?"worker_disabled":"provider_setting_invalid";
      expect(await worker.runOnce()).toBe(false);
      expect(calls).toEqual([]);
      expect(f.store.one("SELECT attempts,status FROM memory_jobs")).toEqual({attempts:0,status:"queued"});
      expect(f.store.one("SELECT 1 FROM memory_event_admissions")).toBeNull();
      const {body}=await f.call("GET","/v1/status");
      const doctor=await c.client.doctor();
      expect(body.memory_inference).toMatchObject({digestion,worker_enabled:name!=="WORKER"});
      expect(doctor.alerts).toContain(digestion);
      if(name!=="WORKER")expect(body.memory_inference.invalid_provider_setting).toBe(env);
      if(provider){
        expect(body.memory_inference.availability[provider]).toMatchObject({configured:false,state:"not_configured"});
        expect(doctor.providers?.[provider]).toBe("not_configured");
      }
      expect(JSON.stringify([body,doctor])).not.toContain("private-marker");
      process.env[env]=previous;
    };
    for(const value of ["False","  FALSE ","0","","private-marker"])await held("WORKER",value);
    for(const value of ["", "  ", "private-marker\nsecond"]){
      await held("EXTRACTION_MODEL",value,"luna");
      await held("CODEX_REASONING_EFFORT",value,"luna");
      await held("JEV_MODEL",value,"jev");
      await held("EMBEDDING_MODEL",value);
    }
    for(const value of ["0","-1","NaN","Infinity","private-marker"])await held("INFERENCE_TIMEOUT_MS",value,"luna");
    await held("OPENAI_PROJECT_ID","private-marker\nsecond","luna");
    await held("EMBEDDING_DISABLED","private-marker");
    process.env.THE_ATLAS_EMBEDDING_DISABLED="true";
    process.env.THE_ATLAS_EMBEDDING_MODEL="";
    for(const value of ["true","  TRUE ","1"]){
      process.env.THE_ATLAS_WORKER=value;
      expect(worker.inference.ready!()).toBe(true);
    }
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    process.env.THE_ATLAS_OPENAI_PROJECT_ID="bad\nheader";
    expect(worker.inference.ready!()).toBe(true);
    process.env.THE_ATLAS_JEV_MODEL="";
    expect(worker.inference.ready!()).toBe(false);
  }finally{restore();f.close()}
});

test("invalid provider settings stop claims before JEV and show the same reason in status and doctor",async()=>{
  const f=await lab(),c=await f.bind("portable"),restore=configure(nativeConfig,ambient);
  try{
    c.client.capture({source:"settings",producer:"owner_input",visibility:"shared",session:"t",text:first,occurred_at:at});
    await c.client.box.flush();
    const worker=new MemoryWorker(f.store);
    f.app.memory.inference=worker.inference;
    process.env.THE_ATLAS_CODEX_HOME=c.home+"/private-marker";
    const calls:string[]=[];
    for(const fn of ["audit","curate","embed"])
      (worker.inference as any)[fn]=async()=>{calls.push(fn);throw Error("unexpected provider call")};
    const blocked=async(reason:string,provider?:"luna"|"jev")=>{
      expect(await worker.runOnce()).toBe(false);
      expect(calls).toEqual([]);
      expect(f.store.one("SELECT attempts,status FROM memory_jobs")).toEqual({attempts:0,status:"queued"});
      expect(f.store.one("SELECT 1 FROM memory_event_admissions")).toBeNull();
      const {body}=await f.call("GET","/v1/status");
      const doctor=await c.client.doctor();
      expect(body.memory_inference.digestion).toBe(reason);
      expect(doctor.alerts).toContain(reason);
      expect(doctor.remote?.active).toBe(1);
      if(provider){
        expect(body.memory_inference.availability[provider]).toMatchObject({configured:false,state:"not_configured"});
        expect(doctor.providers?.[provider]).toBe("not_configured");
      }
      expect(JSON.stringify([body,doctor])).not.toContain("private-marker");
      return body;
    };
    // A mistaken credential assignment must stop the entire job before
    // admission, including when a different OpenAI key has priority.
    for(const provider of ["THE_ATLAS_PROVIDER_API_KEY","THREADATLAS_PROVIDER_API_KEY","OPENAI_API_KEY"]){
      process.env.THE_ATLAS_JEV_API_KEY=process.env[provider]!;
      await blocked("jev_required","jev");
    }
    for(const invalid of unusableKeys){
      process.env.THE_ATLAS_JEV_API_KEY=invalid;
      await blocked("jev_required","jev");
      process.env.THE_ATLAS_JEV_API_KEY="private-marker";
      process.env.THE_ATLAS_PROVIDER_API_KEY=invalid;
      const masked=await blocked("native_auth_required","luna");
      expect(masked.memory_inference).toMatchObject({curate:"atlas_native_openai_responses",native_route_configured:false});
      expect(masked.provider.configured).toBe(false);
      process.env.THE_ATLAS_PROVIDER_API_KEY="dedicated";
    }
    for(const [key,provider] of [["OPENAI_BASE_URL","luna"],["JEV_URL","jev"],["EMBED_URL"],["PROVIDER_BASE_URL"]] as const){
      const env="THE_ATLAS_"+key,original=process.env[env]!;
      for(const invalid of invalidEndpoints){
        process.env[env]=invalid;
        const body=await blocked("provider_url_invalid",provider);
        expect(body.memory_inference.native_route_configured).toBe(provider!=="luna");
        if(key==="PROVIDER_BASE_URL")expect(body.provider.configured).toBe(false);
      }
      process.env[env]=original;
    }
    // A separate embedding endpoint supersedes the compatible base. A
    // subscription uses neither API base, even with ambient credentials.
    process.env.THE_ATLAS_PROVIDER_BASE_URL="https://example.invalid/v1?private-marker";
    await blocked("provider_url_invalid");
    process.env.THE_ATLAS_EMBED_URL="http://[::1]:8080/embed?private-marker";
    expect(worker.inference.ready!()).toBe(true);
    process.env.THE_ATLAS_OPENAI_BASE_URL="private-marker";
    process.env.THE_ATLAS_PROVIDER_API_KEY="";
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    expect(worker.inference.ready!()).toBe(true);
    process.env.THE_ATLAS_OAUTH_READ_ONLY="private-marker";
    const invalidMode=await blocked("native_auth_required","luna");
    expect(invalidMode.memory_inference).toMatchObject({native_route_configured:false,
      invalid_oauth_setting:"THE_ATLAS_OAUTH_READ_ONLY"});
    process.env.THE_ATLAS_OAUTH_READ_ONLY="false";
    const missing=await blocked("native_auth_required","luna");
    expect(missing.memory_inference.native_route_configured).toBe(true);
    process.env.THE_ATLAS_EMBED_URL="private-marker";
    await blocked("provider_url_invalid");
    process.env.THE_ATLAS_EMBEDDING_DISABLED="true";
    expect(worker.claim()).toMatchObject({status:"queued",attempts:1});
  }finally{restore();f.close()}
});

test("native and compatible transports reject masked credentials and invalid URLs locally",async()=>{
  const restore=configure(nativeConfig,ambient);
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=(async()=>{calls++;throw Error("unexpected dispatch")}) as unknown as typeof fetch;
  try{
    const worker=new Inference("service"),facts=new OpenAICompatible();
    for (const invalid of unusableKeys) {
      process.env.THE_ATLAS_JEV_API_KEY=invalid;
      await expect(worker.audit({})).rejects.toMatchObject({code:"jev_unconfigured"});
      process.env.THE_ATLAS_JEV_API_KEY="private-marker";
      const explicit=new NativeOpenAIWorker({apiKey:invalid});
      await expect(explicit.structured({},"test")).rejects.toMatchObject({code:"native_auth_required"});
      process.env.THE_ATLAS_PROVIDER_API_KEY=invalid;
      expect(providerStatus().configured).toBe(false);
      await expect(worker.curate({})).rejects.toMatchObject({code:"native_auth_required"});
      await expect(worker.embed([first])).rejects.toMatchObject({code:"embedding_required"});
      await expect(facts.embed([first])).rejects.toMatchObject({code:"provider_unavailable"});
      process.env.THE_ATLAS_PROVIDER_API_KEY="dedicated";
    }
    for(const invalid of invalidEndpoints){
      process.env.THE_ATLAS_OPENAI_BASE_URL=process.env.THE_ATLAS_PROVIDER_BASE_URL=process.env.THE_ATLAS_JEV_URL=invalid;
      await expect(worker.curate({})).rejects.toMatchObject({code:"native_configuration"});
      await expect(worker.audit({})).rejects.toMatchObject({code:"jev_configuration"});
      await expect(facts.embed([first])).rejects.toMatchObject({code:"provider_configuration"});
      for(const url of ["",invalid]){
        process.env.THE_ATLAS_EMBED_URL=url;
        await expect(worker.embed([first])).rejects.toMatchObject({code:"provider_configuration"});
      }
    }
    expect(calls).toBe(0);
  }finally{globalThis.fetch=original;restore()}
});

test("malformed request fields stop direct native and foreground embedding calls locally",async()=>{
  const restore=configure({...nativeConfig,EXTRACTION_MODEL:"fixture",JEV_MODEL:"jury",EMBEDDING_MODEL:"vector",
    OPENAI_PROJECT_ID:"proj_test",INFERENCE_TIMEOUT_MS:"1000"},ambient);
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=(async()=>{calls++;throw Error("unexpected dispatch")}) as unknown as typeof fetch;
  try{
    const worker=new Inference("service");
    process.env.THE_ATLAS_JEV_MODEL=" ";
    await expect(worker.audit({})).rejects.toMatchObject({code:"jev_configuration"});
    process.env.THE_ATLAS_EXTRACTION_MODEL="";
    await expect(worker.curate({})).rejects.toMatchObject({code:"native_configuration"});
    await expect(new OpenAICompatible().extract({},at)).rejects.toMatchObject({code:"provider_configuration"});
    expect(providerStatus().configured).toBe(false);
    process.env.THE_ATLAS_EXTRACTION_MODEL="fixture";
    process.env.THE_ATLAS_OPENAI_PROJECT_ID="bad\nheader";
    await expect(worker.curate({})).rejects.toMatchObject({code:"native_configuration"});
    await expect(worker.embed([first])).rejects.toMatchObject({code:"provider_configuration"});
    process.env.THE_ATLAS_OPENAI_PROJECT_ID="proj_test";
    process.env.THE_ATLAS_EMBEDDING_MODEL=" ";
    expect(providerStatus().configured).toBe(false);
    await expect(worker.embed([first])).rejects.toMatchObject({code:"provider_configuration"});
    await expect(new OpenAICompatible().embed([first])).rejects.toMatchObject({code:"provider_configuration"});
    process.env.THE_ATLAS_EMBEDDING_DISABLED=" True ";
    expect((await worker.embed([first])).vectors).toEqual([]);
    process.env.THE_ATLAS_EMBEDDING_DISABLED="typo";
    await expect(worker.embed([first])).rejects.toMatchObject({code:"embedding_required"});
    expect(calls).toBe(0);
  }finally{globalThis.fetch=original;restore()}
});

test("status and connector check only the selected read-only sign-in and preserve hold information",async()=>{
  const f=await lab(),c=await f.bind("portable");
  const restore=configure({...nativeConfig,OAUTH_READ_ONLY:"true",CODEX_HOME:c.home+"/private-marker"},ambient);
  const worker=new Inference("service");
  f.app.memory.inference=worker;
  try{
    expect(worker.signIn).toBeUndefined();
    process.env.THE_ATLAS_OPENAI_ROUTE="invalid";
    expect(worker.signIn).toBeUndefined();
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    process.env.THE_ATLAS_CODEX_HOME="";
    expect(worker.signIn).toBeUndefined();
    delete process.env.THE_ATLAS_OPENAI_ROUTE;
    process.env.THE_ATLAS_PROVIDER_API_KEY="";
    delete process.env.OPENAI_API_KEY;
    const check=async(digestion:string,state="not_configured")=>{
      const status=(await f.call("GET","/v1/status")).body.memory_inference;
      const discovery=(await f.call("GET","/v1/memory/connector",undefined,c.c.token)).body.data;
      const luna={configured:false,state};
      expect(status).toMatchObject({digestion,availability:{luna}});
      expect(discovery).toMatchObject({digestion,providers:{luna}});
      expect(JSON.stringify([status,discovery])).not.toContain("private-marker");
    };
    await check("native_auth_required");
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    process.env.THE_ATLAS_CODEX_HOME=c.home+"/private-marker";
    process.env.THE_ATLAS_JEV_API_KEY="";
    await check("jev_required");
    process.env.THE_ATLAS_JEV_API_KEY="private-marker";
    await check("embedding_required");
    recordProviderHold(f.store,"luna",new ApiError(503,"native_quota","private-marker",true,{upstream_status:429}));
    await check("embedding_required","held");
    const report=await c.client.doctor();
    expect(report.alerts).toContain("embedding_required");
    expect(report.alerts).toContain("provider_hold");
  }finally{restore();f.close()}
});

test("default service keeps unconfigured jobs queued without dispatch, attempts or exposure to a legacy command",async()=>{
  const f=await lab(),c=await f.bind("portable"),restore=configure();
  try{
    c.client.capture({source:"statement",producer:"owner_input",visibility:"shared",session:"t",text:first,occurred_at:at});
    await c.client.box.flush();
    const worker=new MemoryWorker(f.store);
    const calls:string[]=[];
    for(const fn of ["command","call","curate","audit","embed"])
      (worker.inference as any)[fn]=async()=>{calls.push(fn);throw Error("unexpected provider call")};
    const held=async(reason:string)=>{
      expect(await worker.runOnce()).toBe(false);
      expect(calls).toEqual([]);
      expect(f.store.one("SELECT attempts,status FROM memory_jobs")).toEqual({attempts:0,status:"queued"});
      const d=await c.client.doctor();
      expect(d.remote?.active).toBe(1);
      expect(d.alerts).toContain(reason);
    };
    await held("native_required");
    process.env.THE_ATLAS_NATIVE_WORKER="true";
    await held("jev_required");
    process.env.THE_ATLAS_JEV_API_KEY="fixture";
    await held("embedding_required");
    process.env.THE_ATLAS_EMBEDDING_DISABLED="true";
    process.env.THE_ATLAS_WORKER="false";
    await held("worker_disabled");
    process.env.THE_ATLAS_WORKER="true";
    expect(worker.claim()).toMatchObject({status:"queued",attempts:1});
    expect(calls).toEqual([]);
  }finally{restore();f.close()}
});

test("service refuses standalone command and chat transports for every memory phase, including query embedding",async()=>{
  const f=await lab(),restore=configure();
  try{
    const inference=new Memory(f.store).inference;
    const calls:string[]=[];
    for(const fn of ["command","call"])(inference as any)[fn]=async()=>{calls.push(fn);throw Error("unexpected transport")};
    for(const cmd of [config.INFERENCE_COMMAND,""]){
      process.env.THE_ATLAS_INFERENCE_COMMAND=cmd;
      for(const phase of ["curate","resolveEntities","reconcile"]){
        await expect((inference as any)[phase]({})).rejects.toMatchObject({code:"native_required"});
      }
    }
    process.env.THE_ATLAS_EMBED_COMMAND=config.INFERENCE_COMMAND;
    await expect(inference.embed([first])).rejects.toMatchObject({code:"embedding_required"});
    process.env.THE_ATLAS_EMBEDDING_DISABLED="true";
    expect((await inference.embed([first])).vectors).toEqual([]);
    expect(calls).toEqual([]);
  }finally{restore();f.close()}
});

test("direct service embeddings use the selected OpenAI project and reject an unexpected response model",async()=>{
  const f=await lab(),projects:Array<string|null>=[];
  let wrong=false;
  const service=Bun.serve({port:0,hostname:"127.0.0.1",async fetch(req){
    projects.push(req.headers.get("openai-project"));
    const body=await req.json() as any;
    return Response.json({model:wrong?"other-model":body.model,data:[{index:0,embedding:[1,2]}]});
  }});
  const base=service.url.origin+"/v1";
  const restore=configure({NATIVE_WORKER:"true",OPENAI_PROJECT_ID:"proj_test_only",
    PROVIDER_BASE_URL:base,OPENAI_BASE_URL:base+"/",INFERENCE_COMMAND:"",EMBEDDING_MODEL:"synthetic-vectors"});
  try{
    const i=new Memory(f.store).inference;
    expect((await i.embed([question])).model).toBe("synthetic-vectors");
    expect(projects).toEqual(["proj_test_only"]);
    const prev=i.embeddingIdentity!();
    process.env.THE_ATLAS_OPENAI_PROJECT_ID="proj_changed";
    expect(i.embeddingIdentity!()).not.toBe(prev);
    wrong=true;
    await expect(i.embed([question])).rejects.toMatchObject({code:"invalid_embedding"});
    expect(projects.at(-1)).toBe("proj_changed");
    wrong=false;
    process.env.THE_ATLAS_PROVIDER_BASE_URL=base+"/separate";
    expect((await i.embed([question])).model).toBe("synthetic-vectors");
    expect(projects.at(-1)).toBeNull();
  }finally{restore();await service.stop(true);f.close()}
});

for(const transport of ["openai","envelope"])test(transport+" query deadline cancels an HTTP read, preserves authority and retries cleanly",async()=>{
  const f=await lab(),w=await f.bind("hermes"),r=await f.bind("claude-code");
  const paths:string[]=[];
  let stalled=true,cancelled=0;
  const service=Bun.serve({port:0,hostname:"127.0.0.1",async fetch(req){
    paths.push(new URL(req.url).pathname);
    const b=await req.json() as any;
    if(stalled){
      // Start sending a body so an implementation that only times out the
      // first byte would still be blocked here.
      return new Response(new ReadableStream({
        start(stream){stream.enqueue(new TextEncoder().encode("{"))},
        cancel(){cancelled++},
      }));
    }
    return Response.json(transport==="openai"
      ?{model:b.model,data:[{index:0,embedding:[1,0]}]}
      :{protocol:b.protocol,request_id:b.request_id,output:{model:b.input.model,vectors:[[1,0]]}});
  }});
  const base=service.url.origin;
  const restore=configure({NATIVE_WORKER:"true",OPENAI_PROJECT_ID:"proj_test_only",PROVIDER_BASE_URL:base,
    OPENAI_BASE_URL:base,EMBED_URL:transport==="envelope"?base+"/embed":"",INFERENCE_COMMAND:""});
  try{
    w.client.capture({source:"statement",producer:"owner_input",visibility:"shared",session:"t",text:first,occurred_at:at});
    await w.client.box.flush();await f.drain();
    f.app.memory.inference=new Memory(f.store).inference;
    r.client.options.timeout_ms=300;
    const ask=(turn:string)=>r.client.packet({query:question,turn,session:"b"});
    expect((await ask("slow")).context).toContain("bergamot");
    expect((await r.client.doctor()).alerts).toContain("embedding_timeout");
    for(let i=0;i<50&&!cancelled;i++)await Bun.sleep(5);
    expect(cancelled).toBe(1);
    stalled=false;
    expect((await ask("normal")).context).toContain("bergamot");
    expect((await r.client.doctor()).alerts).not.toContain("embedding_timeout");
    expect((await ask("cached")).context).toContain("bergamot");
    expect(paths).toEqual(Array(2).fill(transport==="openai"?"/embeddings":"/embed"));
    expect(r.client.box.status().activity.embedding_ok.n).toBe(2);
  }finally{restore();await service.stop(true);f.close()}
});

// Real service transports and parsers. Only the model decisions and HTTP
// failures are programmed. This exercises no account, CLI or live extraction.
test("connector through native service transports retries a 429 and invalid response, routes bounded phases and captures only evidence",async()=>{
  const f=await lab(),a=await f.bind("hermes"),b=await f.bind("paradev");
  const phases:string[]=[],paths:string[]=[],bodies:any[]=[],sizes:number[]=[];
  const usage={input_tokens:1,output_tokens:1};
  let attempt=0;
  const service=Bun.serve({port:0,hostname:"127.0.0.1",async fetch(req){
    const path=new URL(req.url).pathname;
    paths.push(path);
    const body=await req.json() as any;
    bodies.push(body);
    if(path==="/jev"){
      const criteria=body.questions.decision.criteria;
      const choice=Object.keys(criteria)[0];
      phases.push(choice);
      return Response.json({model:body.model,usage,answers:{decision:{type:"choice",confidence:1,choice,
        probabilities:Object.fromEntries(Object.keys(criteria).map(k=>[k,Number(k===choice)]))}}});
    }
    if(path==="/embed"){
      phases.push("embedding");
      return Response.json({request_id:body.request_id,protocol:body.protocol,
        output:{vectors:body.input.texts.map(()=>[.1,.2,.3]),model:body.input.model}});
    }
    if(path!=="/v1/responses")return new Response("",{status:404});
    const message=body.input[0].content[0].text;
    sizes.push(memoryTokens(body.instructions)+memoryTokens(message));
    const input=JSON.parse(message.slice(message.indexOf("\n")+1));
    phases.push(input.phase??"extract");
    if(++attempt===1)return new Response("sensitive synthetic error",{status:429,headers:{"Retry-After":"90"}});
    if(attempt===2)return Response.json({status:"completed",model:body.model,output:{unexpected:"shape"}});
    const record=input.phase==="identity"?{identity:{subject:input.incoming[0].subject,object:input.incoming[0].object,entity_aliases:[]}}:
      input.phase==="reconcile"?{assessments:input.candidates.map((c:any)=>({id:c.id,disposition:"unaffected"}))}:
      {decisions:[{kind:"assertion",scope:"user:alex",valid_from:input.event.occurred_at,valid_to:null,confidence:.95,importance:.9,
        evidence_event_ids:[input.event.event_id],...input.event.content===first?tea:
          {subject:"Alex",predicate:"tea_accompaniment",object:"buttered toast"}}]};
    return Response.json({model:body.model,status:"completed",usage,output:[
      {type:"reasoning",summary:[]},{type:"message",content:[{type:"output_text",text:JSON.stringify(record)}]}]});
  }});
  const restore=configure({NATIVE_WORKER:"true",JEV_API_KEY:"fixture",JEV_URL:service.url.origin+"/jev",
    EMBED_URL:service.url.origin+"/embed",OPENAI_BASE_URL:service.url.origin+"/v1",INFERENCE_COMMAND:'["unused-test-adapter"]'});
  const w=new MemoryWorker(f.store);
  f.app.memory.inference=w.inference;
  try{
    const speech={session:"s",producer:"owner_input" as const,text:first,occurred_at:at,visibility:"shared" as const,source:"one"};
    expect(a.client.capture({...speech,producer:"tool_result" as any,text:"hidden-synthetic-output"})).not.toBe("captured");
    expect(a.client.capture(speech)).toBe("captured");await a.client.box.flush();
    const job=()=>f.store.one("SELECT status,attempts,error_code FROM memory_jobs ORDER BY rowid LIMIT 1");
    expect(await w.runOnce()).toBe(true);
    expect(job()).toEqual({status:"retry",attempts:0,error_code:"native_quota"});
    expect(await w.runOnce()).toBe(false);
    expect(phases).toEqual(["durable_candidate","extract"]);
    const health=await a.client.doctor();
    expect(health.alerts).toContain("provider_hold");
    expect(JSON.stringify(health)).not.toContain("sensitive synthetic error");
    f.store.run("UPDATE memory_provider_holds SET hold_until=0");
    f.store.run("UPDATE memory_jobs SET available_at=0");
    expect(await w.runOnce()).toBe(true);
    expect(job()).toEqual({status:"retry",attempts:1,error_code:"native_invalid_response"});
    f.store.run("UPDATE memory_jobs SET available_at=0");
    expect(await w.runOnce()).toBe(true);
    expect(job()).toEqual({status:"succeeded",attempts:2,error_code:null});
    expect(a.client.capture({...speech,source:"two",text:"With my bergamot tea I like buttered toast."})).toBe("captured");
    await a.client.box.flush();
    expect(await w.runOnce()).toBe(true);
    expect(f.store.all("SELECT status,error_code FROM memory_jobs")).toEqual([
      {status:"succeeded",error_code:null},{status:"succeeded",error_code:null}]);
    expect((await b.client.packet({query:question,session:"later",turn:"t"})).context).toContain("bergamot");
    for(const phase of ["area_0","relevant","reconcile","identity","embedding"])expect(phases).toContain(phase);
    expect(phases.filter(p=>p==="durable_candidate")).toHaveLength(2);
    expect(paths.every(p=>["/v1/responses","/jev","/embed"].includes(p))).toBe(true);
    for(const [index,b] of bodies.entries()){
      if(paths[index]==="/jev")expect(Object.keys(b.questions)).toEqual(["decision"]);
      if(paths[index]==="/v1/responses")expect(b).toMatchObject({tools:[],store:false,stream:false});
    }
    expect(JSON.stringify(bodies)).not.toContain("hidden-synthetic-output");
    expect(Math.max(...sizes)).toBeLessThanOrEqual(4096);
  }finally{restore();await service.stop(true);f.close()}
});
