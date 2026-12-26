// Standalone pdev / Pi extension. Install only in user-owned extension discovery.
// No project files, session transcript, tool payloads, stdout or model credentials.
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";

type Session={session:string;project:string};
type Active=Session & {nonce:string;turn:string;hash:string;epoch:number;placed?:string;answered:boolean;
  anchor?:{index:number;timestamp?:number};packet?:{context:string;recall_id:string}};
type Call=(input:any,timeout:number)=>Promise<any>;
const digest=(text:string)=>createHash("sha256").update(text).digest("hex");
const root=()=>join(process.env.XDG_CONFIG_HOME||join(homedir(),".config"),"the-atlas","paradev");
const invoke:Call=async(input,timeout)=>{
  const dir=root();
  if(!existsSync(join(dir,"client.json")))return;
  return new Promise(resolve=>{
    // The installer pins the absolute Bun executable with a private symlink.
    const child=spawn(join(dir,"bun"),["--no-env-file",join(dir,"current","bridge.js"),dir],{
      cwd:dir,env:{HOME:homedir(),PATH:"/usr/bin:/bin"},stdio:["pipe","pipe","ignore"]});
    const timer=setTimeout(()=>{child.kill("SIGKILL");resolve(undefined)},timeout);
    let result="";
    child.stdin.on("error",()=>{});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",x=>{result+=x;if(result.length>64000)child.kill()});
    child.once("error",()=>{clearTimeout(timer);resolve(undefined)});
    child.once("close",code=>{
      clearTimeout(timer);
      try{resolve(code===0?JSON.parse(result):undefined)}catch{resolve(undefined)}
    });
    child.stdin.end(JSON.stringify({protocol:"atlas-connect-v1",...input}));
  });
};
const sessionOf=(ctx:any):Session=>({session:ctx.sessionManager.getSessionId(),project:ctx.cwd});
const exposed=(m:any)=>Array.isArray(m?.content)?m.content.filter((p:any)=>p?.type==="text" && typeof p.text==="string")
  .map((p:any)=>p.text).join("\n\n"):typeof m?.content==="string"?m.content:"";

// Follow only complete, in-order tool cycles of this exact authenticated
// input. No tool names, arguments, results or private reasoning are projected.
function paired(messages:any[]){
  const seen=new Set<string>(),pending=new Set<string>();
  for(const msg of messages){
    if(msg?.role==="assistant"&&!pending.size&&Array.isArray(msg.content)){
      const calls=msg.content.filter((p:any)=>p?.type==="toolCall");
      if(!calls.length)return false;
      for(const {id} of calls){
        if(typeof id!=="string"||!id||seen.has(id))return false;
        seen.add(id);pending.add(id);
      }
    }else if(msg?.role!=="toolResult"||!pending.delete(msg.toolCallId))return false;
  }
  return seen.size>0&&!pending.size;
}

export function register(pi:any,call:Call=invoke){
  if(process.env.ATLAS_CAPTURE_HOST && process.env.ATLAS_CAPTURE_HOST!=="paradev")return;
  const turns=new Map<string,Active>();
  const admitting=new Map<string,object>();
  // Never show the path, native ID or consent state in the chat. The local
  // CLI can redeem a reference once with this installation's private key.
  pi.registerCommand?.("atlas-session",{
    description:"Match this session to a pending local check. Grants no memory access.",
    async handler(args:string,ctx:any){
      try{
        const reference=args?.trim();
        if(!/^[a-f0-9]{20}$/.test(reference)||ctx.hasUI!==true||ctx.mode!=="rpc")return;
        await call({...sessionOf(ctx),action:"identify",reference},1000);
      }catch{/* No available local helper. */}
    },
  });
  // Optional explicit review. No principal, query, scope or session can be
  // supplied by the model. This returns receipts for the current packet only.
  pi.registerTool?.({
    name:"atlas_review",label:"Atlas sources",
    description:"Only if the user asks how you know a remembered fact, check sources for the evidence supplied this turn. Requires separate local consent.",
    parameters:{type:"object",properties:{},additionalProperties:false},
    async execute(_id:string,args:unknown,signal:AbortSignal|undefined,_update:unknown,ctx:any){
      const unavailable={content:[{type:"text",text:"Atlas sources are unavailable for this turn."}],details:{}};
      try{
        if(signal?.aborted||!args||typeof args!=="object"||Object.keys(args).length)return unavailable;
        const s=sessionOf(ctx),t=turns.get(s.session);
        if(!t?.placed||s.project!==t.project)return unavailable;
        const result=await call({...s,action:"review",turn:t.turn,nonce:t.nonce,epoch:t.epoch},1400);
        if(!result?.sources?.length||signal?.aborted||turns.get(s.session)!==t)return unavailable;
        return {content:[{type:"text",text:JSON.stringify({sources:result.sources})}],details:{}};
      }catch{return unavailable}
    },
  });
  const on=(kind:string,fn:(e:any,c:any,s:Session)=>any)=>pi.on(kind,async(e:any,c:any)=>{
    try{
      const s=sessionOf(c);
      if(!s.session||!s.project)return;
      return await fn(e,c,s);
    }catch{ /* An unavailable connector must never abort the host. */ }
  });
  on("input",async(e,ctx,s)=>{
    admitting.delete(s.session);
    turns.delete(s.session);
    if(ctx.hasUI!==true||ctx.mode!=="rpc"||e.source!=="rpc"||typeof e.text!=="string"||!e.text.trim()||
        e.images?.length||e.text.trimStart().startsWith("/")||e.streamingBehavior==="steer")return;
    const attempt={},hash=digest(e.text);
    admitting.set(s.session,attempt);
    try{
      const result=await call({...s,action:"input",text:e.text},1000);
      if(result?.state!=="captured")return;
      const turn={...s,nonce:result.nonce,turn:result.turn,hash,epoch:result.epoch,answered:false};
      if(admitting.get(s.session)!==attempt){
        // The original request was eligible. Let its upload finish, but a
        // cancelled, resumed or replaced turn has no further authority.
        await finish(turn);
        return;
      }
      turns.set(s.session,turn);
    }finally{if(admitting.get(s.session)===attempt)admitting.delete(s.session)}
  });
  on("context",async(e,_ctx,s)=>{
    const t=turns.get(s.session),m=e.messages?.at(-1);
    if(!t||t.project!==s.project)return;
    const continuation=t.answered&&m?.role==="toolResult";
    const index=Array.isArray(e.messages)?e.messages.findLastIndex((msg:any)=>msg?.role==="user"):-1;
    const user=index>=0?e.messages[index]:undefined;
    const plain=typeof user?.content==="string"||Array.isArray(user?.content)&&
      user.content.every((p:any)=>p?.type==="text"&&typeof p.text==="string");
    const text=plain?exposed(user):"";
    const timestamp=Number.isFinite(user?.timestamp)?user.timestamp:undefined;
    if(!plain||digest(text)!==t.hash||continuation&&!paired(e.messages.slice(index+1))||
        t.anchor&&(index!==t.anchor.index||timestamp!==t.anchor.timestamp)||
        !continuation&&m?.role!=="user"){
      // The signed human prompt is already in custody. Close the association
      // now so message_end cannot attribute a different reply to the owner.
      turns.delete(s.session);
      await finish(t);
      return;
    }
    if(t.answered&&!continuation)return;
    const turn={...s,nonce:t.nonce,turn:t.turn,epoch:t.epoch};
    if(continuation){
      if(!t.packet)return;
      const recheck=await call({...turn,action:"continuation",recall_id:t.packet.recall_id},1250);
      if(recheck?.state!=="current"){t.packet=undefined;return}
    }else{
      t.answered=true;
      t.anchor={index,timestamp};
      const packet=await call({...turn,action:"context",text},2100);
      if(!packet?.context||!packet.recall_id)return;
      t.packet={context:packet.context,recall_id:packet.recall_id};
    }
    if(!t.packet||turns.get(s.session)!==t)return;
    // This array is transient model input. Do not append this message to the session.
    t.placed=t.packet.recall_id;
    return {messages:[...e.messages.slice(0,index),
      {role:"user",content:[{type:"text",text:t.packet.context}],timestamp:Date.now()},...e.messages.slice(index)]};
  });
  on("message_end",async(e,_ctx,s)=>{
    const t=turns.get(s.session),m=e.message;
    if(!t||!t.answered||t.project!==s.project||m?.role!=="assistant"||
       !["stop","length","toolUse","aborted"].includes(m.stopReason)||!Number.isFinite(m.timestamp))return;
    const text=exposed(m);
    if(!text.trim())return;
    const id=digest(JSON.stringify([m.responseId||"",m.timestamp]));
    await call({...s,action:"assistant",nonce:t.nonce,turn:t.turn,epoch:t.epoch,id,text,at:m.timestamp},1000);
  });
  async function finish(t:Active){
    await call({session:t.session,project:t.project,nonce:t.nonce,turn:t.turn,epoch:t.epoch,recall_id:t.placed,action:"end"},1400);
  }
  const end=async(_e:any,_ctx:any,s:Session)=>{
    admitting.delete(s.session);
    const t=turns.get(s.session);turns.delete(s.session);
    if(t)await finish(t);
  };
  on("agent_end",end);
  on("session_shutdown",end);
  on("session_start",(_e,_ctx,s)=>{admitting.delete(s.session);turns.delete(s.session)});
}
export default function atlas(pi:any){register(pi)}
