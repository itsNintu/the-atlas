import {join} from "node:path";
import {Client} from "../atlas-memory/scripts/client.ts";
import {keyOf,sha256,loadCredential,machineText,PROTOCOL,request} from "../atlas-memory/scripts/wire.ts";
import {toolsAllowed} from "../atlas-memory/scripts/tools.ts";
import {stdin} from "../atlas-memory/scripts/wire.ts";
import {consumeTicket} from "../atlas-memory/scripts/authority.ts";
import {matchLocator} from "../atlas-memory/scripts/locator.ts";

// Called locally by the extension. The RPC channel alone does not identify a person.
export async function paradev(client:Client,b:any){
  const {session,project}=b, box=client.box;
  if(b.protocol!==PROTOCOL||!session||typeof session!=="string"||!project||typeof project!=="string"||
     b.project!==client.options.project || client.cred.client_id!=="paradev")throw Error("bad_input");
  const key="active:"+keyOf(session);
  if(b.action==="identify")return {matched:matchLocator(client,session,project,b.reference)};
  if(b.action==="input"){
    if(typeof b.text!=="string"||machineText(b.text))return {state:"ignored"};
    return box.atomic(()=>{
      box.set(key,undefined);
      const t=consumeTicket(client,b);
      if(!t){box.tick("unattested");return {state:"unattested"}}
      const capture=client.capture({session,source:"u:"+t.turn,occurred_at:t.occurred_at,producer:"owner_input",
        text:b.text,visibility:t.visibility,revision:1});
      if(capture!=="captured")return {state:capture};
      const nonce=crypto.randomUUID();
      box.set(key,{proof:keyOf(nonce,project,t.turn),hash:sha256(b.text),expires:Date.now()+3600000});
      return {state:"captured",turn:t.turn,epoch:t.epoch,nonce};
    });
  }
  const active=box.get(key);
  if(!active||active.expires<Date.now()||!b.nonce||keyOf(b.nonce,project,b.turn)!==active.proof||
     !client.enabled(session)||b.epoch!==(box.get("privacy_epoch")||0))return {state:"withheld"};
  if(b.action==="context"){
    if(sha256(b.text)!==active.hash)return {state:"withheld"};
    const d=await client.packet({session,turn:b.turn,query:b.text});
    if(box.get(key)?.proof!==active.proof)return {state:"withheld"};
    return d;
  }
  if(b.action==="continuation"){
    if(!await client.continuing(session,b.turn,b.epoch,b.recall_id)||box.get(key)?.proof!==active.proof)
      return {state:"withheld"};
    box.tick("continuation");
    return {state:"current"};
  }
  if(b.action==="review"){
    const withheld={state:"withheld"};
    const live=()=>box.get(key)?.proof===active.proof && client.enabled(session) &&
      b.epoch===(box.get("privacy_epoch")||0) && toolsAllowed(client,session,project);
    const recall=box.get("answer:"+keyOf(session,b.turn));
    if(!live()||!recall?.id||recall.expires<Date.now())return withheld;
    const r=await request(client.cred,"/v1/memory/confirm",850,JSON.stringify({review:true,protocol:PROTOCOL,
      client_id:"paradev",agent_id:client.cred.agent_id,capture_epoch:box.get("capture_epoch")??0,
      thread_id:box.thread(session),recall_id:recall.id}));
    if(r.status===401||r.status===403)box.block(r.status===401?"auth_lost":"grant_denied");
    if(!live()||r.data?.current!==true||r.data?.recall_id!==recall.id)return withheld;
    if(!Array.isArray(r.data.sources))return withheld;
    const sources=r.data.sources.slice(0,8).map((s:any)=>{
      if(!/^memory_[a-f0-9-]{36}$/.test(s?.id)||!/^[a-z][a-z0-9-]{0,63}$/.test(s.client)||
         !["user","inter_agent","assistant"].includes(s.role)||!Number.isFinite(s.confidence)||
         !Number.isInteger(s.revision)||!Number.isInteger(s.support_count))throw Error("bad_response");
      return {id:s.id,client:s.client,role:s.role,revision:s.revision,confidence:s.confidence,
        occurred_at:new Date(s.occurred_at).toISOString(),recorded_at:new Date(s.recorded_at).toISOString(),
        support_count:s.support_count};
    });
    if(!sources.length)return withheld;
    box.tick("reviewed");
    return {state:"current",sources};
  }
  if(b.action==="assistant"){
    if(typeof b.turn!=="string"||!b.turn||typeof b.id!=="string"||!b.id||typeof b.text!=="string"||
       !Number.isFinite(b.at))throw Error("bad_input");
    const state=client.capture({session,source:"a:"+b.turn+":"+b.id,occurred_at:new Date(b.at).toISOString(),
      producer:"assistant_reply",reply_to:b.turn,text:b.text,visibility:"private",revision:1});
    return {state};
  }
  if(b.action==="end"){
    box.set(key,undefined);
    if(b.recall_id)client.injected(session,b.turn,b.recall_id);
    return {delivered:await box.flush(850)};
  }
  throw Error("bad_input");
}
if(import.meta.main)try{
  const b=await stdin(),dir=process.argv[2];
  const client=new Client(loadCredential(join(dir,"client.json"),"paradev"),join(dir,"state"),
    {timeout_ms:1500,project:b.project});
  try{process.stdout.write(JSON.stringify(await paradev(client,b)))}finally{client.close()}
}catch{process.exitCode=1}
