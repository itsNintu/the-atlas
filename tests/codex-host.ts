import {copyFileSync,mkdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {lab} from "./connect-lab.ts";
import {install} from "../scripts/install-client.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {keyOf} from "../plugins/atlas-memory/scripts/wire.ts";
import {authorizeTurn} from "../plugins/atlas-memory/scripts/authority.ts";
import {prepareMessages} from "../plugins/atlas-memory/scripts/transient.ts";

export async function codexHost(binary:string,c:Awaited<ReturnType<Awaited<ReturnType<typeof lab>>["bind"]>>){
  if(!binary?.startsWith("/"))throw Error("Supply absolute Codex executable");
  const dir=join(c.home,".config/the-atlas/codex");
  const stage=await install({home:c.home,host:"codex",action:"stage"});
  copyFileSync(c.file,join(dir,"client.json"));
  const env={CODEX_HOME:join(c.home,".codex"),TMPDIR:join(c.home,"tmp"),
    HTTP_PROXY:"http://127.0.0.1:1",HTTPS_PROXY:"http://127.0.0.1:1"};
  for(const folder of [env.CODEX_HOME,env.TMPDIR])mkdirSync(folder,{mode:0o700});
  const plugin=async(...args:string[])=>{
    const p=await c.run([binary,"plugin",...args],"",env);
    if(p.code!==0)throw Error("Local marketplace command failed "+args[0]);
    return p.out;
  };
  await plugin("marketplace","add",join(dir,"current/market"));
  const installed=JSON.parse(await plugin("add","atlas-memory@the-atlas","--json"));
  const root=installed.installedPath;
  assert.ok(root.startsWith(env.CODEX_HOME+"/"));
  const list=JSON.parse(await plugin("list","--marketplace","the-atlas","--json"));
  assert.ok(list.installed.some((x:any)=>x.pluginId==="atlas-memory@the-atlas"&&x.enabled));
  const events=JSON.parse(readFileSync(join(root,"hooks/hooks.json"),"utf8")).hooks;
  const client=new Client(c.c,join(dir,"state"),{project:c.home});
  const session=crypto.randomUUID(),instance=keyOf(crypto.randomUUID());
  let nativeTurn="";
  async function hook(name:string,turn:string,data:any={},extra:any={}){
    if(name==="UserPromptSubmit")nativeTurn=turn;
    assert.equal(events[name][0].hooks[0].command,'sh "${PLUGIN_ROOT}/hooks/run.sh"');
    // Run the installed callback *as a fixture*. Never change recorded hook trust.
    const r=await c.run(["sh",join(root,"hooks/run.sh")],
      {hook_event_name:name,session_id:session,cwd:c.home,turn_id:turn,...data},
      {CODEX_HOME:env.CODEX_HOME,PLUGIN_ROOT:root,ATLAS_RELAY_INSTANCE:instance,...extra});
    assert.equal(r.code,0);assert.equal(r.err,"");assert.deepEqual(JSON.parse(r.out),{});
  }
  const authorize=(text:string,turn:string)=>authorizeTurn(client,{session,turn,project:c.home,
    text,occurred_at:new Date().toISOString(),visibility:"shared"});
  async function prepare(text:string){
    const request={input:[{role:"user",content:[{type:"input_text",text}]}]};
    await prepareMessages(client,session,instance,request,undefined,nativeTurn);
    return request;
  }
  return {client,session,authorize,hook,prepare,stage,async close(){
    client.close();await plugin("remove","atlas-memory@the-atlas");await plugin("marketplace","remove","the-atlas");
  }};
}
