import {expect,test} from "bun:test";
import {chmodSync,existsSync,mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {App} from "../src/app.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const posix=test.skipIf(process.platform==="win32");
const cli=join(import.meta.dir,"../src/cli.ts");
const entry=join(import.meta.dir,"../plugins/atlas-companion/stdio.ts");
const setup=()=> {
  const dir=mkdtempSync(join(tmpdir(),"atlas launcher "));
  const file=(p:string)=>join(dir,p);
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const workspace=f.actor.workspace_id;
  const requests:string[]=[];
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r) {
    const body=await r.clone().json() as any;
    requests.push(body.params?.name??body.method);
    return app.fetch(r);
  }});
  const key={url:server.url.origin,agent_id:"finch",name:"Synthetic",token:crypto.randomUUID()};
  f.memory.provision(f.actor,{agent_id:key.agent_id,name:key.name,token_hash:hash(key.token)});
  const actor=f.store.authenticate(key.token);
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=workspace+"/finch";
  writeFileSync(file("agent.json"),JSON.stringify(key),{mode:0o600});
  const privateStrings=[key.token,f.owner.token,workspace,"agent.json","Synthetic"];
  const env={BUN_CONFIG_VERBOSE_FETCH:"curl",THE_ATLAS_URL:"http://127.0.0.1:1"};
  async function run(args:string[]) {
    const proc=Bun.spawn([process.execPath,"--no-env-file",cli,"companion-stdio",...args],{
      cwd:dir,stdout:"pipe",stderr:"pipe",env,timeout:10000,
    });
    const [code,raw,stderr]=await Promise.all([proc.exited,new Response(proc.stdout).text(),new Response(proc.stderr).text()]);
    expect(stderr.length).toBe(0);
    for(const marker of privateStrings) expect(raw.includes(marker)).toBe(false);
    return {code,out:JSON.parse(raw)};
  }
  const args=(dest:string,access:string,more:string[]=[])=>["--config-file",dest,"--credential-file","agent.json","--access",access,...more];
  const read=(p:string)=>JSON.parse(readFileSync(file(p),"utf8"));
  const launch=async(out:any)=>{
    const {command,args,env:settings}=out.mcpServers.atlas;
    const proc=Bun.spawn([command,...args],{
      cwd:tmpdir(),env:{...env,...settings},stdin:"pipe",stdout:"pipe",stderr:"pipe",timeout:8000,
    });
    const rpc=(method:string,id?:number,params?:object)=>JSON.stringify({jsonrpc:"2.0",method,id,params})+"\n";
    const raw=new Response(proc.stdout).text(),err=new Response(proc.stderr).text();
    proc.stdin.write(rpc("initialize",1,{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"trial",version:"1"}})+
      rpc("notifications/initialized")+rpc("tools/list",2)+rpc("tools/call",3,{
        name:"recall",arguments:{query:"Where is the brass key?",withhold_history:false}
      }));
    await proc.stdin.end();
    const [code,stdout,stderr]=await Promise.all([proc.exited,raw,err]);
    expect(code).toBe(0);
    expect(stderr.length).toBe(0);
    for(const marker of [...privateStrings,dir])expect(stdout.includes(marker)).toBe(false);
    const lines=stdout.trim().split("\n").map(line=>JSON.parse(line));
    expect(lines.find(m=>m.id===2).result.tools.map((t:any)=>t.name)).toEqual(["recall"]);
    return lines.find(m=>m.id===3).result;
  };
  return {f,file,key,actor,workspace,requests,args,run,read,launch,async close(){
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    await server.stop(true);
    f.store.close();
    rmSync(dir,{recursive:true,force:true});
  }};
};

posix("the printed launcher works from another directory and honors all three access settings",async()=>{
  const s=setup();
  const {f,file,actor,workspace,requests,args,run,read,launch}=s;
  try{
    const entries=[];
    for(const access of ["owner","guest","shared"]) {
      const dest="new directory/"+access+".json";
      const {code,out}=await run(args(dest,access,access==="owner"?["--details","--agent-id","finch","--workspace-id",workspace]:[]));
      expect(code).toBe(0);
      expect(requests.splice(0)).toEqual(["ping","status"]);
      expect(out).toEqual({mcpServers:{atlas:{command:process.execPath,args:["--no-env-file",entry],
        env:{THE_ATLAS_COMPANION_CONFIG:file(dest)}}}});
      const config=read(dest);
      expect(config).toEqual({credential_file:file("agent.json"),agent_id:"finch",workspace_id:workspace,
        companion:true,unverified_speaker:access!=="owner",companion_details:access==="owner",
        withhold_history:access==="shared",embedding_wait_ms:0,thread_id:expect.any(String)});
      expect(config.thread_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(statSync(file(dest)).mode&0o777).toBe(0o600);
      entries.push({out,thread:config.thread_id,access});
    }
    expect(new Set(entries.map(e=>e.thread)).size).toBe(3);
    expect(f.store.one("SELECT count(*) AS n FROM memory_recalls").n).toBe(0);
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
    for(const {access,thread,out} of entries){
      const object=access+" luggage";
      f.seed("key-"+access,at(2),"The brass key is in "+object+".",
        {kind:"assertion",subject:"Brass key",predicate:"kept_in",object},
        {agent_id:"finch",author_id:access==="owner"?"alex":"visitor",thread_id:thread},actor);
      const result=await launch(out);
      expect(requests.splice(0)).toEqual(["ping","status","recall"]);
      expect(result.isError).toBeUndefined();
      const context=result.content[0].text;
      for(const e of entries)expect(context.includes(e.access+" luggage")).toBe(e.access===access&&access!=="shared");
    }
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    expect((await launch(entries[0].out)).isError).toBe(true);
    expect(requests).toEqual(["ping","status"]);
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(3);
  }finally{await s.close()}
},20_000);

posix("setup rejects a mismatched destination, untrusted files and incompatible switches before saving",async()=>{
  const s=setup();
  const {file,args,run,requests}=s;
  try{
    const name="bad.json";
    for(const extra of [["--details"],["--details","--details"],["--url","http://127.0.0.1:1"],["--db","elsewhere"],
        ["--access","owner"],["--thread-id","room"],["--token","example"],["--capture"]]){
      const {code,out}=await run(args(name,"guest",extra));
      expect(code).toBe(1);
      expect(out.error.code).toBe("invalid_request");
    }
    expect((await run(args(name,"public"))).code).toBe(1);
    expect((await run(args(name,"owner",["--agent-id","wren"]))).code).toBe(1);
    chmodSync(file("agent.json"),0o644);
    expect((await run(args(name,"shared"))).code).toBe(1);
    chmodSync(file("agent.json"),0o600);
    symlinkSync(file("agent.json"),file("other.json"));
    expect((await run(args(name,"guest").map(a=>a==="agent.json"?"other.json":a))).code).toBe(1);
    expect(requests).toEqual([]);
    expect((await run(args(name,"guest",["--workspace-id","wrong"]))).code).toBe(1);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    expect((await run(args(name,"owner"))).code).toBe(1);
    expect(requests).toEqual(["ping","status","ping","status"]);
    expect(existsSync(file(name))).toBe(false);
  }finally{await s.close()}
},25_000);

posix("concurrent attempts create one exclusive file and preserve existing files and links",async()=>{
  const s=setup();
  const {file,args,run,read}=s;
  try{
    const runOnce=()=>run(args("session","guest"));
    const both=await Promise.all([runOnce(),runOnce()]);
    expect(both.map(x=>x.code).sort()).toEqual([0,1]);
    const original=read("session");
    symlinkSync(file("session"),file("link"));
    for(const dest of ["session","link","agent.json"]){
      const {code,out}=await run(args(dest,"owner"));
      expect(code).toBe(1);
      expect(out.error.code).toBe("config_file_unavailable");
    }
    expect(read("session")).toEqual(original);
    expect(read("agent.json").token===s.key.token).toBe(true);
  }finally{await s.close()}
},15_000);
