import assert from "node:assert/strict";
import {dirname,isAbsolute,join} from "node:path";
import {readFileSync} from "node:fs";

export async function attended(directory:string,adapter:"claude-acp"|"codex-acp",sessionId:string,cwd:string) {
  const {createComposer}:typeof import("../plugins/paradev/composer.ts")=await import(join(directory,"current/composer.ts"));
  const actor={},tab={},composer=createComposer(directory,()=>actor,adapter);
  return async (text:string)=>{
    const turn=crypto.randomUUID(),prompt=[{type:"text",text}];
    const mark=composer.mark(actor,cwd,turn,text,"shared",tab,sessionId);
    return await composer.before(mark,{tab,sessionId,cwd,adapter,prompt,observer:"inner",kind:"turn"});
  };
}

// Exercise the real ACP v1 agents bundled by a host. Only synthetic projects,
// local provider endpoints and disposable SDK configuration belong here.
// A client request for a permission, file, terminal or extension is denied.
export function acpHost(entry:string,home:string,env:Record<string,string>){
  assert.ok(isAbsolute(entry)&&isAbsolute(home)&&env.HOME===home);
  const info=JSON.parse(readFileSync(join(dirname(entry),"../package.json"),"utf8"));
  assert.ok(["@agentclientprotocol/claude-agent-acp","@agentclientprotocol/codex-acp"].includes(info.name));
  const child=Bun.spawn([process.execPath,"--no-env-file",entry],{
    cwd:home,stdin:"pipe",stdout:"pipe",stderr:"pipe",
    env:{...env,PATH:dirname(process.execPath)+":/usr/bin:/bin",
      HTTP_PROXY:"http://127.0.0.1:1",HTTPS_PROXY:"http://127.0.0.1:1",NO_PROXY:"127.0.0.1,localhost"}});
  const errors=new Response(child.stderr).text();
  const input=child.stdout.getReader(),decoder=new TextDecoder();
  const notices:string[]=[];
  let count=0,buffer="";
  const send=async(payload:object)=>{
    child.stdin.write(JSON.stringify({jsonrpc:"2.0",...payload})+"\n");
    await child.stdin.flush();
  };
  async function rpc(method:string,params:Record<string,unknown>){
    const id=++count;
    const timeout=setTimeout(()=>child.kill("SIGKILL"),25_000);
    try{
      await send({method,id,params});
      for(let i=0;i<512;i++){
        while(!buffer.includes("\n")){
          const b=await input.read();
          if(b.done)throw Error("ACP ended during "+method);
          buffer+=decoder.decode(b.value,{stream:true});
          assert.ok(buffer.length<8_000_000);
        }
        const line=buffer.slice(0,buffer.indexOf("\n"));buffer=buffer.slice(line.length+1);
        if(!line.trim())continue;
        const m=JSON.parse(line);
        if(m.method){
          if(m.params?.update?.sessionUpdate)notices.push(m.params.update.sessionUpdate);
          if(m.id!==undefined)await send({id:m.id,error:{code:-32601,message:"Unavailable in fixture"}});
          continue;
        }
        if(m.id!==id)continue;
        if(m.error)throw Error("ACP "+method+" failed "+Number(m.error.code));
        return m.result;
      }
      throw Error("Too many ACP events");
    }finally{clearTimeout(timeout)}
  }
  async function close(){
    child.stdin.end();
    const stop=setTimeout(()=>child.kill("SIGKILL"),2000);
    try{await child.exited;await errors}finally{clearTimeout(stop)}
  }
  return {name:info.name,version:info.version,notices,rpc,close,
    async initialize(){
      const r=await rpc("initialize",{protocolVersion:1,clientCapabilities:{},clientInfo:{name:"atlas-fixture",version:"1"}});
      assert.equal(r.protocolVersion,1);
      return r;
    },
    async open(extra:Record<string,unknown>={}){
      const r=await rpc("session/new",{cwd:home,mcpServers:[],...extra});
      assert.ok(r.sessionId&&typeof r.sessionId==="string");
      return r.sessionId as string;
    },
    prompt:(sessionId:string,text:string)=>rpc("session/prompt",{sessionId,prompt:[{type:"text",text}]})
  };
}
