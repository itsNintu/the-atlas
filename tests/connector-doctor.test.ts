import {expect,test} from "bun:test";
import {at,first,lab,question} from "./connect-lab.ts";
import {dispatch} from "../plugins/atlas-memory/scripts/connect.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {relay,toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";

const event={source:"m",session:"s",occurred_at:at,producer:"owner_input" as const,text:first,visibility:"shared" as const};
test("manual lookups have redacted activity independent of automatic capture, injection and an inactive observer",async()=>{
  const f=await lab(),author=await f.bind("hermes"),p=await f.bind("portable"),c=p.client;
  const session="native-tool-session",project="/manual/lookups";
  const rpc=(name:string,args:any={})=>relay(c,session,project,
    {jsonrpc:"2.0",method:"tools/call",id:1,params:{name,arguments:args}});
  try{
    author.client.capture(event);await author.client.box.flush();await f.drain();
    expect((await rpc("recall",{query:question})).error).toBeDefined();
    expect(c.box.status().activity.manual_recall).toBeUndefined();
    toolsAccess(c,session,project,true);
    expect((await rpc("recall",{query:question})).result.structuredContent.context).toContain("bergamot");
    expect((await rpc("status")).result.isError).toBeUndefined();
    expect((await rpc("recall",{query:3})).result.isError).toBe(true);
    f.setOnline(false);
    expect((await rpc("graph")).error).toBeDefined();
    f.setOnline(true);
    toolsAccess(c,session,project,false);
    expect((await rpc("recall",{query:question})).error).toBeDefined();
    const report=await c.doctor();
    expect(report.local.signal).toBe("unseen");
    const activity=report.local.activity;
    expect(activity.manual_recall).toMatchObject({n:1,last_at:expect.any(Number)});
    expect(activity.manual_status.n).toBe(1);
    expect(activity.manual_tool_error.n).toBe(2);
    for(const field of ["captured","injected","emitted","recall","manual_graph"])expect(activity[field]).toBeUndefined();
    for(const text of [question,"bergamot",project,session,p.c.token,p.c.capture_key!])
      expect(JSON.stringify(report)).not.toContain(text);
  }finally{f.close()}
});

test("doctor separates fresh installation, queue, accepted, digested and actual delivery, with redacted idle and blocked states",async()=>{
  const f=await lab(),c=await f.bind("hermes"),b=c.client.box;
  const check=async()=>{
    const result:any=await c.client.doctor();
    for(const secret of [c.c.token,c.c.capture_key!,c.home,first,"bergamot","synthetic-reply"])expect(JSON.stringify(result)).not.toContain(secret);
    return result;
  };
  try{
    expect(await check()).toMatchObject({connected:true,local:{signal:"unseen"},remote:{current_jobs:{},active:0}});
    b.capture(event);
    expect(await check()).toMatchObject({local:{signal:"recent",outbox:{pending:1}},remote:{active:0}});
    b.capture({...event,source:"reply",text:"synthetic-reply",producer:"assistant_reply",visibility:"private"});
    await b.flush();
    expect(await check()).toMatchObject({remote:{active:2,current_jobs:{queued:2}}});
    await f.drain();
    const known=await check();
    expect(known).toMatchObject({remote:{active:0,current_jobs:{succeeded:2}},
      latest:{owner_input:{status:"succeeded",learned:1},assistant_reply:{status:"succeeded",learned:0}}});
    const receipt=(session:string,turn:string,recall_id:string)=>dispatch(c.client,
      {protocol:PROTOCOL,action:"receipt",stage:"injected",session,turn,recall_id});
    expect(await receipt("s","none","fabricated")).toMatchObject({recorded:false});
    const packet=await c.client.recall({session:"s",turn:"turn",query:question});
    expect(packet.context).toContain("bergamot");
    expect(await receipt("s","turn",packet.recall_id!)).toMatchObject({recorded:false});
    expect(await c.client.emit("s",packet,()=>true)).toBe(true);
    expect(await receipt("s","turn","unrelated")).toMatchObject({recorded:false});
    const offered=await check();
    expect(offered.local.activity.emitted.n).toBe(1);
    expect(offered.local.activity.injected).toBeUndefined();
    expect(await receipt("s","turn",packet.recall_id!)).toMatchObject({recorded:true});
    expect(await receipt("s","turn",packet.recall_id!)).toMatchObject({recorded:false});
    expect((await check()).local.activity.injected.n).toBe(1);
    b.db.run("UPDATE activity SET last_at=?",[Date.now()-2*86400000]);
    expect(await check()).toMatchObject({local:{signal:"quiet"},remote:{active:0}});
    b.privacy("global","",true);
    expect((await check()).local.signal).toBe("paused");
    b.privacy("global","",false);
    b.block("auth_lost");
    expect(await check()).toMatchObject({connected:true,local:{signal:"blocked",blocked:"auth_lost"}});
    f.setOnline(false);expect(await check()).toMatchObject({connected:false,local:{signal:"blocked"}});
  }finally{f.close()}
});

test("per-job reads, diagnostics and reprocessing cannot cross withdrawn shared grants even if private access remains",async()=>{
  const f=await lab(),c=await f.bind("hermes"),b=c.client.box;
  try{
    b.capture(event);await b.flush();await f.drain();
    const job=b.get("last_job");
    const get=(path:string)=>f.call("GET","/v1/memory/"+path,undefined,c.c.token);
    expect((await get("jobs/"+job)).status).toBe(200);
    const withdraw=await f.call("POST","/v1/memory/grants",{principal_id:c.binding.principal_id,scope:"user:alex",actions:[]});
    expect(withdraw.status).toBe(200);
    expect((await get("jobs/"+job)).status).toBe(404);
    expect((await get("jobs?agent_id=hermes")).body.data).toEqual([]);
    expect((await get("connector")).body.data.remote.current_jobs).toEqual({});
    expect((await f.call("POST","/v1/memory/jobs/"+job+"/reprocess",{
      agent_id:"hermes",expected_revision:1,reason_code:"fixture"},c.c.token)).status).toBe(404);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_jobs").n).toBe(1);
  }finally{f.close()}
});

test("a held provider, skipped job and terminal failure remain distinguishable from a clean idle server",async()=>{
  const f=await lab(),c=await f.bind("hermes"),b=c.client.box;
  const init=process.env.THE_ATLAS_NATIVE_WORKER;
  try{
    process.env.THE_ATLAS_NATIVE_WORKER="true";
    for(const suffix of ["one","two","three"])b.capture({...event,source:suffix});
    await b.flush();
    const jobs=f.store.all("SELECT id FROM memory_jobs ORDER BY rowid");
    f.store.run("UPDATE memory_jobs SET status='skipped' WHERE id=?",jobs[0].id);
    f.store.run("UPDATE memory_jobs SET status='failed',error_code='curation_budget' WHERE id=?",jobs[1].id);
    f.store.run("UPDATE memory_jobs SET status='retry' WHERE id=?",jobs[2].id);
    const {recordProviderHold}=await import("../src/provider-availability.ts");
    const {ApiError}=await import("../src/errors.ts");
    recordProviderHold(f.store,"luna",new ApiError(503,"native_quota","Synthetic hold",true,
      {upstream_status:429,upstream_category:"provider_capacity",retry_after_ms:120000}));
    const result:any=await c.client.doctor();
    expect(result).toMatchObject({connected:true,providers:{luna:"held"},remote:{
      active:1,current_jobs:{failed:1,skipped:1,retry:1}}});
    expect(result.alerts).toContain("provider_hold");
    expect(result.alerts).toContain("failed_jobs");
    expect(result.remote.next_probe_at.luna).toBeGreaterThan(Date.now());
    expect(JSON.stringify(result)).not.toContain("Synthetic hold");
  }finally{
    if(init===undefined)delete process.env.THE_ATLAS_NATIVE_WORKER;else process.env.THE_ATLAS_NATIVE_WORKER=init;
    f.close()
  }
});

test("graph processing and recall freshness cannot reveal a revoked shared source through agent grants",async()=>{
  const f=await lab(),c=await f.bind("hermes"),other=await f.bind("portable");
  try{
    const graph=async(scopes?:string[])=>(await f.call("POST","/v1/memory/graph",
      {agent_id:c.c.agent_id,scopes},c.c.token)).body.data;
    const freshness=async(device:typeof c)=>(await f.call("POST","/v1/recall",
      {agent_id:device.c.agent_id,thread_id:"question",query:question},device.c.token)).body.data.freshness;
    c.client.capture(event);await c.client.box.flush();
    expect((await graph()).processing.jobs).toMatchObject([{status:"queued",count:1}]);
    expect((await graph(["agent:hermes"])).processing.jobs).toHaveLength(0);
    expect((await freshness(c)).pending_count).toBe(1);
    expect((await freshness(other)).pending_count).toBe(0);
    await f.drain();
    await f.call("POST","/v1/memory/grants",{principal_id:c.binding.principal_id,scope:"user:alex",actions:[]});
    expect((await graph()).processing).toMatchObject({jobs:[],last_accepted_at:null});
    expect(await freshness(c)).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
    expect(f.app.memory.events(f.store.authenticate(c.c.token),c.c.agent_id)).toHaveLength(0);
    c.client.capture({...event,source:"local",visibility:"private",text:"Local."});
    await c.client.box.flush();
    expect((await graph()).processing.jobs).toMatchObject([{status:"queued",count:1}]);
    expect((await freshness(c)).pending_count).toBe(1);
    expect(f.app.memory.events(f.store.authenticate(c.c.token),c.c.agent_id)).toHaveLength(1);
  }finally{f.close()}
});

test("client diagnostics in the existing graph separate job states, support revisions and the caller's own binding",async()=>{
  const f=await lab(),c=await f.bind("paradev"),other=await f.bind("hermes");
  try{
    c.client.capture(event);await c.client.box.flush();await f.drain();
    const graph=async(device:typeof c)=>(await f.call("POST","/v1/memory/graph",
      {agent_id:device.c.agent_id},device.c.token)).body.data;
    const mine=await graph(c),theirs=await graph(other);
    expect(mine.processing).toMatchObject({client_id:"paradev",capture:"attested",jobs:[{status:"succeeded",count:1}]});
    expect(mine.processing.last_accepted_at).toBeTruthy();
    expect(theirs.processing).toMatchObject({client_id:"hermes",jobs:[],last_accepted_at:null});
    expect(theirs.edges[0].sources[0]).toMatchObject({role:"user",author_id:"alex",revision:1,client_id:"paradev"});
    for(const g of [mine,theirs]){
      const status=JSON.stringify(g.processing);
      for(const secret of [first,"bergamot",c.c.token,c.c.capture_key!,c.binding.principal_id,"thread_id","proof_hash"])expect(status).not.toContain(secret);
    }
  }finally{f.close()}
});
