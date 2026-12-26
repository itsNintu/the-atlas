// MCP stdio grants are explicit, short-lived, read-only and revocable locally.
// The host never receives either of the credential strings.
import {createInterface} from "node:readline";
import {type Client} from "./client.ts";
import {keyOf, origin, responseText} from "./wire.ts";

export function toolsAccess(c:Client,session:string,project:string,enable:boolean){
  if(typeof session!=="string"||!session.trim()||session.length>512||typeof project!=="string"||
     !project.trim()||project.length>4096 || (enable&&!c.enabled(session,project)))throw Error("bad_scope");
  const key="active:tools:"+keyOf(session,project);
  c.box.set(key,enable?{epoch:c.box.get("privacy_epoch")||0,expires:Date.now()+3600000}:undefined);
}
export function toolsAllowed(c:Client,session:string,project:string){
  const entry=c.box.get("active:tools:"+keyOf(session,project));
  return !!entry && entry.epoch===(c.box.get("privacy_epoch")||0) && entry.expires>Date.now() &&
    c.enabled(session,project);
}
export async function relay(c:Client|undefined,session:string,project:string,r:any){
  const envelope={jsonrpc:"2.0",id:r?.id??null},fail={...envelope,error:{code:-32602,message:"Tool unavailable"}};
  if(r?.jsonrpc!=="2.0"||!["string","number"].includes(typeof r.id))return;
  if(r.method==="initialize")return {...envelope,result:{serverInfo:{name:"atlas-memory",version:"1.1.0"},
    capabilities:{tools:{}},protocolVersion:["2025-11-25","2025-06-18","2025-03-26","2024-11-05"].includes(r.params?.protocolVersion)?r.params.protocolVersion:"2025-06-18"}};
  if(r.method==="ping")return {...envelope,result:{}};
  if(!c||!toolsAllowed(c,session,project))return r.method==="tools/list"?{...envelope,result:{tools:[]}}:fail;
  if(!["tools/list","tools/call"].includes(r.method)||r.method==="tools/call"&&!["recall","graph","status"].includes(r.params?.name))return fail;
  // Count authorized manual calls only. Never let an active tool relay
  // make an idle or missing automatic observer look healthy.
  const tool=r.method==="tools/call"?r.params.name:undefined;
  let success=false;
  try{
    if(r.method==="tools/call"&&r.params.name==="recall"){
      const args=r.params.arguments;
      if(!args||Array.isArray(args)||typeof args!=="object")return fail;
      r={...r,params:{...r.params,arguments:{...args,thread_id:c.box.thread(session)}}};
    }
    const res=await fetch(origin(c.cred.url)+"/mcp",{method:"POST",redirect:"manual",signal:AbortSignal.timeout(3500),
      headers:{Authorization:"Bearer "+c.cred.token,"X-Atlas-Capture":"automatic","Content-Type":"application/json",
        "X-Atlas-Capture-Epoch":String(c.box.get("capture_epoch")??0),
        Accept:"application/json, text/event-stream"},body:JSON.stringify(r)});
    if(res.status===401||res.status===403)c.box.block(res.status===401?"auth_lost":"grant_denied");
    if(res.status!==200||Number(res.headers.get("content-length"))>1_000_000){await res.body?.cancel();return fail}
    const body=await responseText(res);
    if(!body)return fail;
    const data=JSON.parse(body);
    const normalized=JSON.stringify(data);
    if(normalized.includes(c.cred.token)||c.cred.capture_key && normalized.includes(c.cred.capture_key))return fail;
    if(data?.jsonrpc!=="2.0"||data.id!==r.id||!toolsAllowed(c,session,project))return fail;
    if(r.method==="tools/list"){
      if(!Array.isArray(data.result?.tools))return fail;
      data.result.tools=data.result.tools.filter((v:any)=>["graph","recall","status"].includes(v?.name));
    }
    success=Array.isArray(data.result?.content)&&!data.result.isError&&!data.error;
    return data;
  }catch{return fail}
  finally{
    if(tool)try{c.box.tick(success?"manual_"+tool:"manual_tool_error")}catch{/* Diagnostics cannot interrupt a tool. */}
  }
}

export async function serveTools(c:Client|undefined,session:string,project:string){
  const reader=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of reader){
    if(line.length>300000)continue;
    try{
      const response=await relay(c,session,project,JSON.parse(line));
      if(response)process.stdout.write(JSON.stringify(response)+"\n");
    }catch{/* Only valid JSON-RPC messages get a response. */}
  }
}
