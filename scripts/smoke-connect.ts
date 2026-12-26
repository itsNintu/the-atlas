#!/usr/bin/env bun
// Exercise the public commands from the checkout. Start a real server on a
// random loopback port with worker execution disabled and an empty home.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const repo=resolve(import.meta.dir,"..");
const [flag,clientRoot,...extra]=process.argv.slice(2);
if(flag!==undefined&&(flag!=="--client-root"||!clientRoot||extra.length))
  throw Error("Use --client-root with the extracted trusted client directory");
const clients=clientRoot?resolve(clientRoot):repo;
const home=mkdtempSync(join(tmpdir(),"atlas clean install "));
const env={HOME:home,TMPDIR:home,BUN_TMPDIR:home,XDG_CONFIG_HOME:join(home,".config"),
  PATH:dirname(process.execPath)+":/usr/bin:/bin",THE_ATLAS_DB:join(home,"test.sqlite"),
  THE_ATLAS_HOST:"127.0.0.1",THE_ATLAS_PORT:"0",THE_ATLAS_WORKER:"false"};
const admin=join(home,"admin.json"),base=join(env.XDG_CONFIG_HOME,"the-atlas/portable");
const file=join(base,"client.json"),state=join(base,"state"),cli=join(base,"current/connect.js");
const input="Synthetic favorite notebook is green.";
const project=join(home,"project with spaces"),session="synthetic";
const cmd=(op:string,...args:string[])=>[cli,op,file,state,...args];
async function run(argv:string[],body?:unknown,expected=0){
  const p=Bun.spawn([process.execPath,"--no-env-file",...argv],{cwd:repo,env,stdout:"pipe",stderr:"pipe",
    stdin:body===undefined?"ignore":Buffer.from(JSON.stringify(body))});
  const [code,stdout,stderr]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);
  for(const path of [admin,file]){
    if(!existsSync(path))continue;
    const c=JSON.parse(readFileSync(path,"utf8"));
    for(const secret of [c.token,c.capture_key,input])if(secret)assert.ok(!(stdout+stderr).includes(secret),"sensitive output");
  }
  assert.equal(code,expected,"Unexpected command exit for "+argv[1]);
  return JSON.parse(stdout);
}
const server=Bun.spawn([process.execPath,"--no-env-file","src/server.ts"],{cwd:repo,env,stdin:"ignore",stdout:"pipe",stderr:"pipe"});
const timer=setTimeout(()=>server.kill(),25000);
try{
  const line=await server.stdout.getReader().read();
  const hello=JSON.parse(new TextDecoder().decode(line.value));
  assert.equal(hello.event,"listening");
  assert.equal(hello.worker_enabled,false);
  const url=new URL(hello.url);
  assert.equal(url.hostname,"127.0.0.1");
  const bootstrap=["src/cli.ts","bootstrap","--url",url.origin,"--name","Synthetic","--credential-file",admin];
  const receipt=await run(bootstrap);
  assert.equal(receipt.secret_printed,false);
  assert.equal(receipt.token,undefined);
  await run(bootstrap,undefined,1);
  const installer=[join(clients,"scripts/install-client.ts")];
  const stage=await run([...installer,"stage","portable"]);
  assert.equal(stage.selected,true);
  assert.equal((await run([...installer,"status","portable"])).revision,stage.revision);
  assert.equal((await run(cmd("doctor"))).code,"enrollment_required");
  const enroll=[cli,"enroll",admin,file,url.origin,"sample","portable","personal"];
  const binding=await run(enroll);
  assert.equal(binding.workspace_id,receipt.workspace_id);
  assert.equal((await run(enroll,undefined,1)).error,"file_exists");
  assert.deepEqual(await run([...enroll,"--finish"]),binding);
  const doctor=()=>run(cmd("doctor"));
  const a=await doctor();
  assert.equal(a.connected,true);
  assert.equal(a.local.signal,"unseen");
  assert.equal(a.remote.active,0);
  for(const p of [admin,file,join(state,"connect-v1.sqlite")])assert.equal(statSync(p).mode&0o777,0o600);
  const example=[join(clients,"examples/portable.ts"),file,state];
  const event={session,id:"1",text:input,at:new Date().toISOString()};
  await run(cmd("pause","session",session));
  assert.equal((await run(example,event)).capture,"private");
  await run(cmd("resume","session",session));
  assert.equal((await run(example,event)).capture,"private");
  await run(cmd("pause","project",project));
  assert.equal((await run(cmd("status","project",project))).disabled,true);
  await run(cmd("resume","project",project));
  assert.equal((await run(cmd("status","project",project))).disabled,false);
  const allowed={...event,id:"2"};
  const logged=await run(example,allowed);
  assert.deepEqual(logged,{capture:"captured",context_injected:false,delivered:1});
  assert.equal((await run(example,allowed)).capture,"duplicate");
  const pending=await doctor();
  assert.equal(pending.remote.current_jobs.queued,1);
  assert.equal(pending.latest.owner_input.status,"queued");
  assert.equal(pending.local.activity.delivered.n,1);
  assert.equal(pending.local.activity.injected,undefined);
  assert.equal((await run(cmd("erase-session",session))).delivered,1);
  assert.equal((await doctor()).remote.active,0);
  assert.equal((await run(example,{...event,id:"3"})).capture,"private");
  await run([cli,"grants",admin,url.origin,binding.principal_id,"user:alex","none"]);
  assert.deepEqual((await doctor()).grants.read,["agent:sample"]);
  assert.equal((await run([cli,"revoke",admin,url.origin,a.credential])).revoked,true);
  assert.equal((await doctor()).code,"unauthorized");
  console.log(JSON.stringify({ok:true,bun:Bun.version,release:stage.revision,checks:["empty_home","bootstrap","enroll","0600",
    "pause","resume","project","capture","durable","dedup","queue","delete","grants","revoke"],
    scope:"Loopback server, fresh SQLite, real CLI and example. Workers off. No inference."}));
}finally{
  clearTimeout(timer);
  if(server.exitCode===null)server.kill();
  await server.exited;
  rmSync(home,{recursive:true,force:true});
}
