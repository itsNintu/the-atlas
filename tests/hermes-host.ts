import {join,resolve} from "node:path";
import {mkdirSync,writeFileSync} from "node:fs";
import {install} from "../scripts/install-client.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {syntheticFile,lab} from "./connect-lab.ts";

export async function hermesHost(args:string[],a:Awaited<ReturnType<Awaited<ReturnType<typeof lab>>["bind"]>>){
  const [py,source,packages]=args;
  if(!py?.startsWith("/")||!source?.startsWith("/"))throw Error("Pass the Hermes Python executable, source and optional Python site-packages as absolute paths");
  const home=join(a.home,".hermes");
  mkdirSync(home,{recursive:true,mode:0o700});
  writeFileSync(join(home,".atlas-synthetic-test"),"isolated",{mode:0o600});
  writeFileSync(join(home,"config.yaml"),"plugins:\n  enabled: [atlas-memory]\n  hook_callback_timeout: 4\n"+
    "auxiliary:\n  title_generation:\n    enabled: false\n",{mode:0o600});
  const stage=await install({host:"hermes",home,action:"stage"});
  syntheticFile(join(home,"atlas/config.json"),{profile:a.c.agent_id,credential_file:a.file,url:a.c.url,
    owners:[{platform:"discord",sender_id:"100",chat_id:"1"}],peers:[{platform:"telegram",sender_id:"200",chat_id:"2"}],
    share_owner:true,capture_reports:true,recall_timeout_seconds:1.6,retention_days:30});
  await install({host:"hermes",home,action:"link"});
  const state=join(home,"atlas/connector/state");
  const client=new Client(a.c,state);
  async function run(events:any[]){
    const r=await a.run([py,"-I","-B",resolve(import.meta.dir,"hermes-host.py"),source,...packages?[packages]:[]],events,{
      HERMES_HOME:home,HERMES_RUNTIME_DIR:join(a.home,"tools"),HERMES_NO_TELEMETRY:"1",HF_HUB_OFFLINE:"1",
      GATEWAY_ALLOWED_USERS:"100,200",
      PATH:"/usr/bin:/bin",NO_COLOR:"1",XDG_CACHE_HOME:join(a.home,".cache")});
    if(r.code!==0)throw Error("Isolated Hermes test failed: "+r.err.slice(-1200));
    const result=JSON.parse(r.out.trim().split("\n").at(-1)!);
    await client.box.flush();
    return result;
  }
  return {client,home,run,stage,async close(){client.close();await install({host:"hermes",home,action:"unlink"})}};
}
