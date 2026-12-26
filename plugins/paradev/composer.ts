// Optional host-side seam. Runs in the authenticated Paradev host only.
// Never export mark() as an RPC, extension, SDK or model tool. The owner
// capability and the returned handle are in-memory references, not IDs.
import { spawn } from "node:child_process";
import { isAbsolute,join } from "node:path";
import { createHash } from "node:crypto";

type Owner = object;
const hosts={"pdev-acp":"paradev","claude-acp":"claude-code","codex-acp":"codex"} as const;
type Request = {
  tab:object;
  cwd:string;sessionId:string;adapter:string;kind:"turn"|"steer"|"subagent"|"handoff";
  prompt:unknown[];observer:"extension"|"inner"|"none";
};
type Mark = {
  tab:object;sessionId:string;
  owner:Owner;project:string;turn:string;digest:string;created:number;visibility:"private"|"shared";
};
type Input={session:string;project:string;turn:string;text:string;occurred_at:string;visibility:"private"|"shared"};
type Cancellation={session:string;project:string;turn:string;text_sha256:string};
type Dispatch={cancel:Cancellation;approval:Promise<boolean|undefined>;withdrawal?:Promise<boolean>};
const digest=(text:string)=>createHash("sha256").update(text).digest("hex");

function authorize(root:string,client:string,input:Input|Cancellation,action:"attest"|"withdraw-ticket"="attest"):Promise<boolean|undefined>{
  return new Promise(resolve=>{
    const child=spawn(join(root,"bun"),["--no-env-file",join(root,"current/connect.js"),action,join(root,"client.json"),join(root,"state"),client],
      {cwd:root,env:{PATH:"/usr/bin:/bin"},stdio:["pipe","pipe","ignore"]});
    const timer=setTimeout(()=>{child.kill("SIGKILL");resolve(undefined)},800);
    let result="";
    child.stdin.on("error",()=>{});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",s=>{result+=s;if(result.length>4096)child.kill()});
    child.once("error",()=>{clearTimeout(timer);resolve(undefined)});
    child.once("close",code=>{
      clearTimeout(timer);
      try{
        const accepted=code===0?JSON.parse(result).accepted:undefined;
        resolve(typeof accepted==="boolean"?accepted:undefined);
      }catch{resolve(undefined)}
    });
    child.stdin.end(JSON.stringify(input));
  });
}

export function createComposer(root:string,currentOwner:()=>Owner|undefined,adapter:keyof typeof hosts="pdev-acp") {
  if (!isAbsolute(root)||!Object.hasOwn(hosts,adapter))throw Error("Select an absolute, trusted connector installation");
  const client=hosts[adapter],observer=adapter==="pdev-acp"?"extension":"inner";
  const pending=new WeakMap<object,Mark>();
  const dispatched=new WeakMap<object,Dispatch>();
  function cancel(handle:object,d:Dispatch):Promise<boolean>{
    // Wait for the in-progress writer before withdrawing. If a timeout or
    // missing response obscured its commit, withdraw that exact turn too.
    return d.withdrawal??=d.approval.then(async accepted=>{
      if(accepted===false)return true;
      return await authorize(root,client,d.cancel,"withdraw-ticket")===true;
    }).catch(()=>false).finally(()=>{dispatched.delete(handle)});
  }
  function check(mark:Mark,request:Request):Input|undefined{
    if(request.tab!==mark.tab || request.sessionId!==mark.sessionId || request.cwd!==mark.project ||
       request.adapter!==adapter || request.kind!=="turn" || request.observer!==observer ||
       request.prompt.length!==1)return;
    const part=request.prompt[0] as any;
    if(part?.type!=="text" || typeof part.text!=="string" || digest(part.text)!==mark.digest)return;
    return {session:request.sessionId,project:request.cwd,turn:mark.turn,text:part.text,
      occurred_at:new Date(mark.created).toISOString(),visibility:mark.visibility};
  }
  return {
    // Call only from the separately authenticated owner UI action. Carry
    // the handle with the in-memory queue entry. It cannot survive a journal
    // round trip, a structured clone, or a handoff to another process.
    mark(actor:Owner,project:string,turn:string,text:string,visibility:"private"|"shared",tab:object,sessionId:string){
      if(!actor || typeof actor!=="object" || actor!==currentOwner() || typeof project!=="string" ||
         !isAbsolute(project) || !turn || !tab || typeof tab!=="object" || typeof sessionId!=="string" ||
         !sessionId || typeof text!=="string" || !text.trim() || text.trimStart().startsWith("/") || text.length>2_000_000)return;
      const handle=Object.freeze({});
      pending.set(handle,{owner:actor,tab,sessionId,project,turn,digest:digest(text),created:Date.now(),visibility});
      return handle;
    },
    // Await immediately before the serialized main session/prompt dispatch.
    // With no authorization the normal host request still goes through.
    async before(handle:object|undefined,request:Request):Promise<boolean>{
      if(!handle)return false;
      const mark=pending.get(handle);
      pending.delete(handle);
      try{
        if(!mark || mark.owner!==currentOwner() || Date.now()-mark.created>90000 || mark.created>Date.now()+2000)return false;
        const input=check(mark,request);
        if(!input)return false;
        const d:Dispatch={approval:authorize(root,client,input),cancel:{turn:mark.turn,session:mark.sessionId,
          project:mark.project,text_sha256:mark.digest}};
        dispatched.set(handle,d);
        if(!await d.approval || d.withdrawal || mark.owner!==currentOwner() || !check(mark,request)){
          await cancel(handle,d);return false;
        }
        return true;
      }catch{
        const d=dispatched.get(handle);
        if(d)await cancel(handle,d);
        return false;
      }
    },
    // Use when a turn is cancelled or the adapter changes before dispatch.
    async abandon(handle:object|undefined,_request?:Request):Promise<boolean>{
      if(!handle)return false;
      if(pending.delete(handle))return true;
      const d=dispatched.get(handle);
      return d?cancel(handle,d):false;
    },
  };
}
