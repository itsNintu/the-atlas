import {randomBytes,timingSafeEqual} from "node:crypto";
import {type Client} from "./client.ts";
import {keyOf,origin,sha256} from "./wire.ts";

const slot=(session:string)=>"active:request:"+keyOf(session);
const lifetime=3600000;
export type Live={attempt:string;turn:string;index:number;id:string;text:string;expires:number};
export function arm(client:Client,query:{session:string;turn:string;query:string;prompt?:string},instance:string) {
  if(!/^[0-9a-f]{64}$/.test(instance)||!client.enabled(query.session))return;
  client.box.set(slot(query.session),{turn:query.turn,digest:sha256(query.query),instance,
    attempt:randomBytes(16).toString("hex"),prompt:query.prompt,project:keyOf(client.options.project??""),
    epoch:client.box.get("privacy_epoch")||0,expires:Date.now()+90000});
  client.box.tick("request_armed");
}
export function disarm(client:Client,session:string,prompt?:string){
  const key=slot(session);
  client.box.atomic(()=>{
    const t=client.box.get(key);
    if(t && (!prompt||!t.prompt||prompt===t.prompt))client.box.set(key,undefined);
  });
}

// Tool continuations cannot start a turn. Require a complete suffix of
// paired Messages calls/results, with no new user text, after the same ask.
function paired(messages:any[],index:number){
  if(index>=messages.length-2 || (messages.length-index-1)%2)return false;
  const seen=new Set<string>();
  for(let n=index+1;n<messages.length;n+=2){
    const a=messages[n],r=messages[n+1];
    if(a?.role!=="assistant"||r?.role!=="user"||!Array.isArray(a.content)||!Array.isArray(r.content))return false;
    const ids=new Set<string>();
    for(const v of a.content)if(v?.type==="tool_use"){
      if(typeof v.id!=="string"||!v.id||seen.has(v.id))return false;
      ids.add(v.id);seen.add(v.id);
    }
    if(!ids.size||ids.size!==r.content.length)return false;
    for(const v of r.content)if(v?.type!=="tool_result"||!ids.delete(v.tool_use_id))return false;
  }
  return true;
}

// Responses puts calls and results directly in the input array. Check
// ordering and IDs only. Reject unrecognized items and new user input.
function pairedResponses(items:any[],index:number) {
  const pending=new Map<string,string>(),seen=new Set<string>();
  for(let i=index+1;i<items.length;i++){
    const v=items[i],type=v?.type,id=v?.call_id;
    if(!v||v.role!==undefined)return false;
    if(type==="reasoning"&&!pending.size&&i<items.length-1)continue;
    if(typeof id!=="string"||!id||id.length>256)return false;
    if(type==="function_call"||type==="custom_tool_call"){
      if(seen.has(id))return false;
      seen.add(id);pending.set(id,type+"_output");
    }else if(pending.get(id)!==type||!pending.delete(id))return false;
  }
  return seen.size>0&&!pending.size;
}

// This runs inside a trusted, operator-selected gateway. It neither
// receives nor persists a transcript from the hook. Only the last submitted
// text block can consume a short-lived match. There is no history search.
export async function prepareMessages(client:Client,session:string,instance:string,payload:any,live?:Map<string,Live>,nativeTurn?:string){
  const responses=client.cred.client_id==="codex";
  const type=responses?"input_text":"text";
  const messages=responses?payload?.input:payload?.messages;
  if(!session||!Array.isArray(messages)||!messages.length)return false;
  const key=slot(session);
  const eligible=(t:any)=>!!t && t.expires>Date.now() &&
    t.epoch===(client.box.get("privacy_epoch")||0) && client.enabled(session);
  const matches=(t:any)=>t.instance===instance && t.project===keyOf(client.options.project??"") &&
    (!responses||!!nativeTurn&&nativeTurn===t.prompt);
  const valid=(t:any)=>eligible(t)&&matches(t);
  const active=client.box.get(key);
  // A stale request may arrive while another turn is using tools. Only
  // clear evidence when its actual ticket or local authority has expired.
  if(live)for(const [id,entry] of live)if(entry.expires<=Date.now())live.delete(id);
  if(!eligible(active)){live?.delete(session);return false}
  if(live?.get(session)?.attempt!==active.attempt)live?.delete(session);
  if(!matches(active))return false;
  const cont=active.spent?live?.get(session):undefined;
  if(active.spent&&(!cont||cont.attempt!==active.attempt||cont.expires<=Date.now()||
      !(responses?pairedResponses:paired)(messages,cont.index)))return false;
  const index=cont?.index??messages.length-1;
  const last=messages[index];
  if(last?.role!=="user")return false;
  const parts=Array.isArray(last.content)?last.content:typeof last.content==="string"?[{type,text:last.content}]:[];
  const input=parts.at(-1);
  if(input?.type!==type || typeof input.text!=="string" || active.digest!==sha256(input.text) ||
      parts.slice(0,-1).some((p:any)=>responses || p?.type!=="text" || typeof p.text!=="string" ||
        !/^<system-reminder>[\s\S]*<\/system-reminder>\s*$/.test(p.text)))return false;
  function place(text:string){
    const now=client.box.get(key);
    if(!valid(now)||now.attempt!==active.attempt||!now.spent)return false;
    // Make the original ask last. No cache directive is added to the evidence.
    last.content=[...parts.slice(0,-1),{type,text},input];
    return true;
  }
  if(cont){
    if(!await client.continuing(session,active.turn,active.epoch,cont.id)||!place(cont.text))return false;
    client.box.tick("continuation");return true;
  }
  const ticket=client.box.atomic(()=>{
    const t=client.box.get(key);
    if(!valid(t)||t.attempt!==active.attempt||t.spent)return;
    client.box.set(key,{...t,spent:true,expires:Date.now()+lifetime});
    return t;
  });
  if(!ticket)return false;
  const d=await client.recall({session,turn:ticket.turn,query:input.text});
  return client.emit(session,d,text=>{
    if(!place(text))return false;
    if(live&&client.cred.protocol&&d.recall_id){
      live.delete(session);
      if(live.size>=32)live.delete(live.keys().next().value!);
      live.set(session,{attempt:active.attempt,turn:ticket.turn,text,index,id:d.recall_id,expires:Date.now()+lifetime});
    }
    return true;
  });
}

const HEADER="x-atlas-local-run";
/** Process-local transport for the opt-in Claude launcher. No general proxy:
 * loopback, ephemeral port and key, one fixed upstream, no redirects, no logs. */
export function messagesRelay(client:Client,upstream:string){
  const target=origin(upstream);
  if(client.cred.client_id!=="claude-code"||target===client.cred.url)throw Error("invalid_target");
  const secret=randomBytes(32).toString("hex"),instance=sha256(secret);
  const live=new Map<string,Live>();
  const local=Bun.serve({
    hostname:"127.0.0.1",port:0,idleTimeout:0,maxRequestBodySize:64*1024*1024,
    async fetch(r){
      const key=r.headers.get(HEADER)||"",u=new URL(r.url);
      if(!/^[a-f0-9]{64}$/.test(key)||!timingSafeEqual(Buffer.from(key),Buffer.from(secret))||
        r.headers.has("origin")||!["GET","POST"].includes(r.method)||!u.pathname.startsWith("/v1/"))
        return new Response(null,{status:403});
      const headers=new Headers(r.headers);
      for(const k of [HEADER,"host","content-length","transfer-encoding","connection","proxy-authorization"])headers.delete(k);
      headers.set("accept-encoding","identity");
      const session=headers.get("x-claude-code-session-id")||"";
      let body:Uint8Array<ArrayBuffer>|string|undefined,placed:Live|undefined;
      if(r.method==="POST"){
        body=new Uint8Array(await r.arrayBuffer());
        if(u.pathname==="/v1/messages" && !headers.has("content-encoding") && headers.get("content-type")?.startsWith("application/json")){
          try{
            const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(body));
            if(await prepareMessages(client,session,instance,data,live)){
              body=JSON.stringify(data);
              placed=live.get(session);
            }
          }catch{/* Forward the original request unchanged if memory is unavailable. */}
        }
      }
      try{
        const response=await fetch(target+u.pathname+u.search,{method:r.method,signal:r.signal,redirect:"manual",
          headers,body,decompress:false});
        if(response.status>=300&&response.status<400)return new Response(null,{status:502});
        if(placed&&response.ok){
          try{
            client.box.tick("placed");
            client.injected(session,placed.turn,placed.id);
          }catch{/* A receipt failure cannot break an upstream response. */}
        }
        const result=new Headers(response.headers);
        for(const k of ["connection","transfer-encoding","content-length"])result.delete(k);
        return new Response(response.body,{status:response.status,headers:result});
      }catch{return new Response(null,{status:502})}
    },error(){return new Response(null,{status:502})}
  });
  return {instance,env:{ANTHROPIC_BASE_URL:local.url.origin,ANTHROPIC_CUSTOM_HEADERS:HEADER+": "+secret,ATLAS_RELAY_INSTANCE:instance},
    close(){local.stop(true);live.clear()}};
}
