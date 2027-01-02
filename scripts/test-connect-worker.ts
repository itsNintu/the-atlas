#!/usr/bin/env bun
// Load Wrangler's real dry-run bundle in workerd with all outbound networking
// denied. Only the synthetic fixture created here can be used as a source.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,isAbsolute} from "node:path";
import {canonical,hash} from "../src/store.ts";
import {MIGRATION_TABLES,migrationManifest} from "../src/migration.ts";
import {Client,enroll} from "../plugins/atlas-memory/scripts/client.ts";
import {loadCredential,request,type Credential} from "../plugins/atlas-memory/scripts/wire.ts";
import {control,manage} from "../plugins/atlas-memory/scripts/controls.ts";
import {lab,first,at,question} from "../tests/connect-lab.ts";
import {workerAudience,workerEpisode} from "../tests/worker-companion.ts";
import {syntheticProviders} from "../tests/native-provider-fixture.ts";
import {workerHosted} from "../tests/worker-hosted.ts";

const options=process.argv.slice(2),marker=options.indexOf("--hosts");
const hosts=marker>=0?options.splice(marker).slice(1):undefined;
if(hosts)assert.ok(hosts.length===5&&hosts.every((file,i)=>i===2&&!file||isAbsolute(file)),
  "Supply the five installed host paths from the verification guide");
function selectRuntime(){
  const args=options;
  if(!args.length)return createRequire(import.meta.url)("workerd") as {default:string;compatibilityDate:string;version:string};
  const binary=args[1];
  assert.ok(args.length===2&&args[0]==="--runtime"&&binary&&isAbsolute(binary),"Use --runtime with an absolute path to a trusted local workerd");
  const proc=Bun.spawnSync([binary,"--version"],{env:{PATH:"/usr/bin:/bin"},stdin:"ignore",timeout:5000});
  // Recent releases also report their V8 version on the following line.
  const date=/^workerd (\d{4}-\d{2}-\d{2})(?:\r?\nv8 \d+(?:\.\d+){2,3})?$/.exec(proc.stdout.toString().trim())?.[1];
  assert.ok(proc.exitCode===0&&date,"Expected a local workerd binary");
  return {default:binary,compatibilityDate:date,version:date};
}
const runtime=selectRuntime();
const root=resolve(import.meta.dir,"..");
const output=join(root,".private/cloudflare-dry-run");
const config=JSON.parse(readFileSync(join(root,"wrangler.jsonc"),"utf8"));
const compatibilityDate=config.compatibility_date;
assert.ok(runtime.compatibilityDate>=compatibilityDate,
  `workerd supports ${runtime.compatibilityDate}, but wrangler.jsonc requires ${compatibilityDate}. Update workerd or supply --runtime.`);
const home=mkdtempSync(join(tmpdir(),"atlas-workerd-"));
const key=crypto.randomUUID()+crypto.randomUUID();
const quote=JSON.stringify;
const db="AtlasDurableObject";
const directory=join(home,"storage");
const modules:string[]=[];
function prepare(){
  mkdirSync(directory,{mode:0o700});
  mkdirSync(join(home,"hosted"),{mode:0o700});
  const files=readdirSync(output);
  assert.ok(files.includes("cloudflare.js"),"Run bun run build:cloudflare first");
  const bundle=readFileSync(join(output,"cloudflare.js"),"utf8");
  function copy(name:string,type:string){
    copyFileSync(join(output,name),join(home,name));
    modules.push('(name='+quote(name)+','+type+'=embed '+quote(name)+')');
  }
  copy("cloudflare.js","esModule");
  for(const [,name] of bundle.matchAll(/from "\.\/([\w.-]+\.(?:js|html|css|ttf|svg))"/g))
    copy(name!,name!.endsWith(".ttf")?"data":"text");
  assert.ok(modules.length>=12);
}

async function serve(importing:boolean,listen=0,fixturePort?:number,owners?:string,hosted=false){
  assert.ok(!importing||!fixturePort);
  // There is no network service beyond this single loopback test responder.
  // The reserved .invalid names cannot point to a configured production base.
  const settings=fixturePort?{
    WORKER:"true",NATIVE_WORKER:"true",PROVIDER_API_KEY:"local-fixture",OPENAI_PROJECT_ID:"proj_fixture",
    OPENAI_BASE_URL:"https://test.invalid/v1",EXTRACTION_MODEL:"fixture-extraction",EMBEDDING_MODEL:"fixture-embedding",
    JEV_URL:"https://test.invalid/jev",JEV_API_KEY:"local-jev-fixture",JEV_MODEL:"fixture-admission",
  }:{WORKER:"false",EMBEDDING_DISABLED:"true"};
  const bindings=[
    '(name="ATLAS_DURABLE_OBJECT",durableObjectNamespace=(className="'+db+'"))',
    // A previous deployment may have retained either alias with --keep-vars.
    '(name="'+(owners===undefined?"THE_ATLAS_":"THREADATLAS_")+'MCP_OWNER_AGENTS",text="manual")',
    ...(owners===undefined ? [] : ['(name="THE_ATLAS_HOSTED_MCP_OWNERS",text='+quote(owners)+')']),
    ...Object.entries(settings).map(([k,v])=>'(name="THE_ATLAS_'+k+'",text='+quote(v)+')')
  ];
  if(importing)bindings.push('(name="THE_ATLAS_MIGRATION_TOKEN",text='+quote(key)+')');
  const body=`using Workerd = import "/workerd/workerd.capnp";
    const config :Workerd.Config = (
      services=[
        (name="internet",network=(allow=[],deny=["0.0.0.0/0","::/0","unix","unix-abstract"])),
        ${fixturePort?'(name="provider",external=(address="127.0.0.1:'+fixturePort+'",http=())),':''}
        (name="disk",disk=(path="${hosted?"hosted":"storage"}",writable=true)),
        (name="fixture",worker=(
          modules=[${modules.join(",")}],
          globalOutbound="${fixturePort?"provider":"internet"}",
          compatibilityDate="${compatibilityDate}",
          compatibilityFlags=${JSON.stringify(config.compatibility_flags)},
          bindings=[${bindings.join(",")}],
          durableObjectNamespaces=[(className="${db}",uniqueKey="atlas_connect_local",enableSql=true)],
          durableObjectStorage=(localDisk="disk")
        ))
      ],
      sockets=[(name="http",address="127.0.0.1:${listen}",http=(${hosted?'forwardedProtoHeader="X-Forwarded-Proto"':''}),service="fixture")]
    );`;
  writeFileSync(join(home,"server.capnp"),body,{mode:0o600});
  const child=Bun.spawn([runtime.default,"serve","--control-fd=1","server.capnp"],{
    cwd:home,stdin:"ignore",stdout:"pipe",stderr:"pipe",env:{HOME:home,TMPDIR:home,PATH:"/usr/bin:/bin"}});
  const errors=new Response(child.stderr).text();
  const watch=setTimeout(()=>child.kill(),hosts&&fixturePort?150000:45000);
  async function stop(){
    clearTimeout(watch);
    if(child.exitCode===null)child.kill();
    await child.exited;
    return (await errors).replaceAll(key,"[redacted]");
  }
  try{
    const r=await child.stdout.getReader().read();
    const port=JSON.parse(new TextDecoder().decode(r.value).trim()||"{}").port;
    assert.ok(Number.isInteger(port)&&port>0&&port<65536);
    return {url:"http://127.0.0.1:"+port,port,stop};
  }catch{
    const log=await stop();
    // Never print the rendered configuration or a binding value.
    throw Error("Local workerd startup failed. "+log.split("\n").filter(x=>!x.includes("binding")).slice(0,3).join(" ").slice(0,360));
  }
}

async function migrate(f:Awaited<ReturnType<typeof lab>>,url:string){
  async function call(path:string,body:any){
    const res=await fetch(url+"/internal/migration/v1/"+path,{method:"POST",redirect:"manual",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
    assert.equal(res.status,200,"Local migration "+path+" returned "+res.status);
    return res.json() as Promise<any>;
  }
  const expected=migrationManifest(f.store);
  let applied=0;
  for(const table of MIGRATION_TABLES){
    const columns=f.store.all('PRAGMA table_info("'+table+'")').map(c=>c.name);
    const rows=f.store.all('SELECT * FROM "'+table+'" ORDER BY rowid').map(r=>columns.map(k=>r[k]));
    if(!rows.length)continue;
    const payload={table,columns,rows};
    const batch={...payload,batch_id:"local",batch_sha256:hash(canonical(payload))};
    assert.equal((await call("batch",batch)).rows,rows.length,table);
    assert.equal((await call("batch",batch)).idempotent_replay,true,table);
    applied++;
  }
  const result=await call("finalize",{expected});
  assert.equal(result.quick_check,"ok");
  assert.equal(result.foreign_key_violations,0);
  assert.deepEqual(result.tables,expected.tables);
  return applied;
}

// Start with an existing queued event and the worker enabled. No direct
// calls to pump(), the decision parser, the database or an admin route.
async function alarms(port:number,writer:Credential,reader:Credential,fixture:Awaited<ReturnType<typeof lab>>,
    legacyToken:string,foreign:Credential){
  const p=syntheticProviders(true);
  const workspace=fixture.owner.workspace_id;
  const opened:Client[]=[];
  let host:Awaited<ReturnType<typeof serve>>|undefined;
  try{
    host=await serve(false,port,p.sink.port,workspace+"/manual,"+workspace+"/paradev");
    const left=new Client({...writer,url:host.url},join(home,"alarm-writer"),{timeout_ms:4000});
    opened.push(left);
    const right=new Client({...reader,url:host.url},join(home,"client"),{timeout_ms:4000});
    opened.push(right);
    const job_ms:number[]=[];
    async function waitForJob(c:Client,want:string){
      const start=performance.now(),end=start+14000;
      let state;
      do{
        const result=await c.doctor();
        state=result.last_job;
        if(state?.status===want||state?.status==="failed")break;
        await Bun.sleep(75);
      }while(performance.now()<end);
      job_ms.push(Math.round(performance.now()-start));
      assert.equal(state?.status,want,JSON.stringify({state,phases:p.phases}));
      return state;
    }
    const initial=await waitForJob(left,"succeeded");
    assert.equal(initial?.learned,1);
    await workerAudience(host.url,legacyToken,workspace,true);
    const read=async(c:Client,turn:string)=>c.packet({session:"test-alarm",turn,query:question});
    const answer=await read(right,"first");
    assert.ok(answer.context.includes("bergamot"));
    const slowQuery="Which tea do I prefer for breakfast?";
    const correlated=right.box.status().activity.embedding_ok?.n??0;
    assert.ok(correlated>0);
    p.set("slow_embedding");
    right.options.timeout_ms=1500;
    const fallbackStarted=performance.now();
    const fallback=await right.packet({session:"slow",query:slowQuery,turn:"delayed"});
    const fallback_ms=Math.round(performance.now()-fallbackStarted);
    assert.ok(fallback.context.includes("bergamot"));
    assert.ok((await right.doctor()).alerts?.includes("embedding_timeout"));
    assert.ok(fallback_ms<1500);
    p.set("respond");
    const recovered=await right.packet({session:"slow",query:slowQuery,turn:"recovered"});
    assert.ok(recovered.context.includes("bergamot"));
    assert.equal(right.box.status().activity.embedding_ok.n,correlated+1);
    assert.ok(!(await right.doctor()).alerts?.includes("embedding_timeout"));
    right.options.timeout_ms=4000;
    const c=right.cred;
    const denied=await request(c,"/v1/events",3000,JSON.stringify({protocol:c.protocol,agent_id:c.agent_id,
      client_id:c.client_id,thread_id:"machine",event_id:"forbidden",producer:"owner_input",operation:"upsert",
      revision:1,occurred_at:at,observed_at:at,content:"<task-notification>test-forbidden-machine-content</task-notification>"}),"test-wrapper");
    assert.equal(denied.status,400);
    assert.equal(denied.code,"automatic_status_notification");
    const edit={session:"correction",source:"note",producer:"owner_input" as const,visibility:"shared" as const,
      occurred_at:"2026-04-02T00:00:00.000Z",text:"My earlier statement was mistaken. I prefer jasmine tea for breakfast."};
    assert.equal(right.capture(edit),"captured");
    assert.equal(await right.box.flush(3000),1);
    assert.equal((await waitForJob(right,"succeeded"))?.learned,1);
    const current=await read(left,"corrected");
    assert.equal(current.count,1);
    assert.ok(current.context.includes("jasmine")&&current.context.includes("never-true"));
    for(const phase of ["durable_candidate","extract","identity","relevant","reconcile","embedding"])
      assert.ok(p.phases.includes(phase),phase);
    assert.equal(p.phases.filter(x=>x==="durable_candidate").length,2);
    const companion=await workerEpisode(host.url,legacyToken,workspace,reader.token,foreign.token);
    assert.equal(p.phases.filter(x=>x==="durable_candidate").length,3);
    const installs=hosts?await (await import("../tests/worker-hosts.ts")).workerHosts(fixture,host.url,hosts):undefined;
    p.set("responses_hold");
    assert.equal(left.capture({...edit,session:"hold",source:"hold",text:"I take breakfast at nine."}),"captured");
    assert.equal(await left.box.flush(3000),1);
    const held=await waitForJob(left,"retry");
    assert.equal(held?.error,"native_quota");
    assert.equal(held?.attempts,0);
    const report=await left.doctor();
    assert.ok(report.alerts?.includes("provider_hold"));
    assert.ok(!JSON.stringify(report).includes("sensitive-test"));
    assert.ok(!p.phases.includes("rejected"));
    return {succeeded:3,companion,retry:1,provider_hold:true,requests:p.calls.length,job_ms,fallback_ms,installs};
  }finally{
    for(const c of opened)c.close();
    await host?.stop();
    await p.sink.stop(true);
  }
}

async function manualMcp(url:string,token:string){
  let turn=0;
  const tool=async(name:string,args:any)=>{
    const r=await fetch(url+"/mcp",{method:"POST",redirect:"error",
      headers:{"content-type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify({jsonrpc:"2.0",id:++turn,method:"tools/call",params:{name,
        arguments:{thread_id:"demo:session",...args}}})});
    assert.equal(r.status,200);
    return (await r.json() as any).result;
  };
  const normal={message_id:"manual",role:"user",content:"A synthetic note."};
  const failed=await tool("remember",{messages:[normal,{...normal,role:"tool",message_id:"noise"}]});
  assert.ok(failed.isError);
  const erase=async()=>(await tool("forget",{message_ids:["manual"]})).structuredContent.results[0].status;
  assert.equal(await erase(),"not_found");
  for(const text of ["x".repeat(89999)+"🌳 initial",normal.content,"y".repeat(95000)]){
    const send=async()=>(await tool("remember",{messages:[{...normal,content:text}]})).structuredContent?.results[0];
    const receipt=await send();
    assert.equal(receipt?.status,"accepted");
    assert.equal(receipt.parts,text.length>90000?2:1);
    assert.equal((await send())?.status,"unchanged");
  }
  assert.equal(await erase(),"deleted");
  assert.equal((await tool("remember",{messages:[normal]})).structuredContent.results[0].status,"stale");
}

const f=await lab();
try{
  prepare();
  const a=await f.bind("hermes"),b=await f.bind("paradev"),other=await f.bind("paradev","paradev","personal",f.other);
  const legacyToken=hash(crypto.randomUUID());
  assert.equal((await f.call("POST","/v1/memory/agents",{agent_id:"manual",name:"Manual",
    token_hash:hash(legacyToken)})).status,200);
  const message={session:"fixture",source:"origin",producer:"owner_input" as const,text:first,occurred_at:at,visibility:"shared" as const};
  assert.equal(a.client.capture(message),"captured");
  assert.equal(await a.client.box.flush(),1);
  await f.drain();
  const prior=await b.client.packet({session:"original",turn:"read",query:question});
  assert.ok(prior.context.includes("bergamot"));
  b.client.capture({session:"original",source:"reply",producer:"assistant_reply",reply_to:"read",
    occurred_at:at,text:"Synthetic reply to the earlier question."});
  assert.equal(await b.client.box.flush(),1);
  await f.drain();
  const memory=f.store.one("SELECT id FROM memories").id;
  assert.equal(a.client.capture({...message,revision:3}),"captured");
  assert.equal(await a.client.box.flush(),1);
  assert.equal(f.store.one("SELECT revision FROM memory_heads WHERE client_id='hermes'").revision,3);
  assert.equal(f.store.one("SELECT COUNT(*) n FROM memories WHERE id=?",memory).n,1);
  const firstRun=await serve(true);
  let tables;
  try{tables=await migrate(f,firstRun.url)}finally{await firstRun.stop()}
  let receipt="";
  const file=join(home,"portable.json"),state=join(home,"portable");
  for(const step of ["imported","corrected","forgotten"]){
    const host=await serve(false,firstRun.port,undefined,step==="corrected"?"manual":undefined);
    const opened:Client[]=[];
    try{
      const client=new Client({...b.c,url:host.url},join(home,"client"),{timeout_ms:4000});
      opened.push(client);
      const foreign=new Client({...other.c,url:host.url},join(home,"foreign"),{timeout_ms:4000});
      opened.push(foreign);
      assert.equal((await fetch(host.url+"/internal/migration/v1/manifest")).status,404);
      assert.equal((await client.doctor()).connected,true);
      assert.equal((await foreign.packet({session:"ask",turn:step,query:question})).context,"");
      if(step==="imported")await enroll(a.admin,file,host.url,"separate","portable","personal");
      const portable=new Client(loadCredential(file,"portable"),state);
      opened.push(portable);
      const status=await portable.doctor();
      assert.ok(status.connected && status.credential && status.principal);
      const d=await client.packet({session:"ask",turn:step,query:question});
      if(step==="imported"){
        assert.ok(d.context.includes("bergamot"));
        await workerAudience(host.url,legacyToken,f.owner.workspace_id,false);
        await manualMcp(host.url,legacyToken);
        const sources=await client.packet({session:"ask",turn:"sources",query:"How do you know?"});
        assert.equal(sources.count,1);
        assert.ok(sources.context.includes("bergamot"));
        const delayed=new Client({...a.c,url:host.url},join(home,"delayed"));
        opened.push(delayed);
        assert.equal(delayed.capture({...message,revision:2,text:"Outdated intermediate version."}),"captured");
        assert.equal(await delayed.box.flush(3000),0);
        assert.equal(delayed.box.status().outbox.stale,1);
        const input={...message,text:"My synthetic workbench has a maple top."};
        assert.equal(portable.capture(input),"captured");
        assert.equal(await portable.box.flush(3000),1);
        assert.equal(portable.capture(input),"duplicate");
        const edited={...input,text:"My synthetic workbench has a cedar top.",revision:2};
        assert.equal(portable.capture(edited),"captured");
        assert.equal(await portable.box.flush(3000),1);
        assert.equal(portable.capture(edited),"duplicate");
        const active=await portable.doctor();
        assert.equal(active.latest?.owner_input?.status,"queued");
        assert.equal(active.remote?.active,1);
        assert.ok(active.alerts?.includes("worker_disabled"));
        await manage("grants",a.admin,host.url,[status.principal,"user:alex","none"]);
        assert.deepEqual((await portable.doctor()).grants?.read,["agent:separate"]);
        assert.equal((await portable.packet({session:"ask",turn:"private",query:question})).state,"abstained");
        const p=await control(client,"why",[memory]);
        const c=client.cred;
        const body={agent_id:c.agent_id,client_id:c.client_id,protocol:c.protocol,scope:p.scope,
          memory_id:memory,expected_sha256:p.proof_sha256,change:"correction",
          statement:"I prefer jasmine tea for breakfast.",object:"jasmine tea for breakfast"};
        const result=await request(c,"/v1/memory/correct",5000,JSON.stringify(body),"workerd-correction");
        assert.equal(result.status,200,result.code??"missing correction");
        receipt=result.data.memory_id;
      }else if(step==="corrected"){
        // A bare slug in the new setting cannot enable even a unique agent.
        await workerAudience(host.url,legacyToken,f.owner.workspace_id,false);
        assert.deepEqual(status.grants?.read,["agent:separate"]);
        await manage("grants",a.admin,host.url,[status.principal,"user:alex","read,write,delete"]);
        const restored=await portable.doctor();
        assert.ok(restored.reauthorization_required);
        assert.equal(restored.latest?.owner_input?.status,"cancelled");
        portable.box.authorize(restored.capture_epoch!);
        portable.box.forgetSession(message.session);
        assert.equal(await portable.box.flush(3000),1);
        assert.equal(portable.box.status().pending_deletions,0);
        // A correction explicitly identifies the mistaken value as never
        // true. It must not be a second selected fact or a former state.
        assert.equal(d.count,1);
        const [row]=JSON.parse(d.context.split("\n")[2]!);
        assert.equal(row.id,receipt);
        const [positive,negated]=row.fact.split(" (never-true, not a former state: ");
        assert.ok(positive.includes("jasmine")&&!positive.includes("bergamot"));
        assert.ok(negated.includes("bergamot"));
        const p=await control(client,"why",[receipt]);
        assert.equal(p.withdrawal.sources,2);
        const result=await control(client,"forget",[receipt,p.scope,p.proof_sha256]);
        assert.equal(result.forgotten,2);
      }else{
        assert.equal(d.context,"");
        assert.equal(d.state,"abstained");
        assert.equal(status.remote?.active,0);
        assert.equal(status.capture_epoch,1);
        await manage("revoke",a.admin,host.url,[status.credential]);
        assert.equal((await portable.doctor()).connected,false);
        const queued=new Client({...a.c,url:host.url},join(home,"alarm-writer"));
        opened.push(queued);
        assert.equal(queued.capture({...message,session:"before-restart",source:"new-source"}),"captured");
        assert.equal(await queued.box.flush(3000),1);
        assert.equal((await queued.doctor()).last_job?.status,"queued");
      }
    }finally{for(const c of opened)c.close();await host.stop()}
  }
  const alarm=await alarms(firstRun.port,a.c,b.c,f,legacyToken,other.c);
  const hosted=await workerHosted(port=>serve(false,0,port,undefined,true));
  console.log(JSON.stringify({ok:true,workerd:runtime.version,compatibilityDate,configuredDate:config.compatibility_date,
    tables,storage:"local Durable Object SQLite",reopens:4,alarm,hosted,
    checks:["migration","batch_replay","manual_mcp","enroll","capture","edit","grant_change","job_cancellation","reauthorize","erase_session",
      "revoke","isolation","recall","confirm","correction","withdrawal","stale_revision","sources"],
    scope:"Synthetic loopback requests and local storage with programmed HTTP responses. No live provider or deployment."}));
}finally{f.close();rmSync(home,{recursive:true,force:true})}
