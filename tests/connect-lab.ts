// Disk and transport are real. Only the language decision step is deterministic.
// Each synthetic case explicitly supplies the assertion its source is allowed to support.
import { mkdtempSync,writeFileSync,mkdirSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { fixture } from "./helpers.ts";
import { MemoryWorker } from "../src/memory.ts";
import { type Decision, type MemoryInference } from "../src/inference.ts";
import { Client, enroll } from "../plugins/atlas-memory/scripts/client.ts";
import { type Sharing, loadCredential } from "../plugins/atlas-memory/scripts/wire.ts";

export const script=join(import.meta.dir,"../plugins/atlas-memory/scripts");
export const first="I always prefer bergamot tea for breakfast.";
export const question="What tea do I prefer for breakfast?";
export const second="The Willow project uses the juniper palette.";
export const willow="What is the color palette for project Willow?";
export const other="Which mountains are in the Pyrenees?";
export const tea={subject:"Alex",predicate:"breakfast_tea_preference",object:"bergamot tea for breakfast"};
export const palette={subject:"Willow project",predicate:"color_palette",object:"juniper palette"};
export const at="2026-02-01T00:00:00.000Z";
export function syntheticFile(path:string,obj:unknown){
  writeFileSync(path,JSON.stringify(obj),{mode:0o600});
}
export async function lab(){
  const dir=mkdtempSync(join(tmpdir(),"connect-lab-"));
  const f=await fixture(join(dir,"atlas.sqlite"));
  const seen:any[]=[];
  const decisions=new Map<string,Partial<Decision>|((i:any)=>Partial<Decision>)>([[first,tea],[second,palette]]);
  const synthetic:MemoryInference={
    async curate(i){
      seen.push(i);
      const d=decisions.get(i.event.content);
      if(!d)return {decisions:[{kind:"nothing"}]};
      return {decisions:[{kind:"assertion",scope:"user:alex",importance:0.85,confidence:0.96,
        valid_from:i.event.occurred_at,valid_to:null,evidence_event_ids:[i.event.event_id],...typeof d==="function"?d(i):d}]};
    },
    async embed(){return {vectors:[],model:"disabled"}}
  };
  f.app.memory.inference=synthetic;
  let worker=new MemoryWorker(f.store,synthetic);
  // Re-open the same on-disk file with all-new Store and App components.
  // Keep the loopback address and test caller stable.
  function restart(){
    f.store.close();
    f.store=new Store(join(dir,"atlas.sqlite"));
    Object.assign(f.app,new App(f.store));
    f.app.memory.inference=synthetic;
    worker=new MemoryWorker(f.store,synthetic);
  }
  let online=true;
  const server=Bun.serve({port:0,hostname:"127.0.0.1",fetch:r=>online?f.app.fetch(r):new Response("",{status:503})});
  const url=server.url.origin;
  const clients:Client[]=[];
  async function bind(host:string,agent=host,sharing:Sharing="personal",tenant=f.owner,service=url){
    if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(service))throw Error("local_fixture_required");
    const home=join(dir,"devices",String(clients.length));mkdirSync(home,{recursive:true,mode:0o700});
    const admin=join(home,"admin.json"),file=join(home,"client.json"),state=join(home,"state");
    syntheticFile(admin,tenant);
    const binding=await enroll(admin,file,service,agent,host,sharing);
    const c=loadCredential(file,host);
    const client=new Client(c,state,{timeout_ms:5000});clients.push(client);
    const env={HOME:home,PATH:process.env.PATH!,TMPDIR:home,XDG_CONFIG_HOME:join(home,".config"),PYTHONDONTWRITEBYTECODE:"1"};
    async function run(argv:string[],data:any,extra:any={}){
      const proc=Bun.spawn(argv,{stdin:Buffer.from(typeof data==="string"?data:JSON.stringify(data)),
        cwd:home,env:{...env,...extra},stdout:"pipe",stderr:"pipe"});
      const [out,err,code]=await Promise.all([new Response(proc.stdout).text(),new Response(proc.stderr).text(),proc.exited]);
      return {out,err,code};
    }
    return {client,home,env,admin,file,state,binding,c,run};
  }
  async function drain(){
    for(let n=0;n<128;n++)if(!await worker.runOnce())return;
    throw Error("unexpected worker backlog");
  }
  return {...f,get store(){return f.store},url,dir,bind,seen,decisions,drain,synthetic,restart,setOnline:(b:boolean)=>online=b,
    close(){server.stop(true);for(const c of clients)c.close();f.store.close();rmSync(dir,{recursive:true,force:true})}};
}
