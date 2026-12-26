// Local metadata lookup only. A chat reference is neither an attestation
// nor a capability to read memory. The CLI requires this device's private
// binding. Store only a few short-lived, authenticated ciphertexts.
import {createCipheriv,createDecipheriv,createHmac,randomBytes} from "node:crypto";
import {isAbsolute} from "node:path";
import type {Client} from "./client.ts";
import {keyOf,PROTOCOL} from "./wire.ts";

const prefix="active:identify:";
function key(c:Client,code:string){
  const k=c.cred.capture_key;
  if(!k||c.cred.protocol!==PROTOCOL||c.cred.client_id!=="paradev"||!/^[a-f0-9]{20}$/.test(code))throw Error("bad_input");
  return createHmac("sha256",k).update(keyOf("session-lookup-v1",c.cred.agent_id,c.cred.url,code)).digest();
}
const aad=(expires:number,epoch:number)=>Buffer.from(keyOf(expires,epoch));
const valid=(s:string,max:number)=>typeof s==="string"&&s.length>0&&s.length<=max&&!/[\p{Cc}\p{Cs}\p{Cf}]/u.test(s);
function allowed(c:Client,session:string,project:string){
  return valid(session,512)&&valid(project,4096)&&isAbsolute(project)&&c.enabled(session,project);
}

export function startLocator(c:Client){
  const box=c.box;
  return box.atomic(()=>{
    if(!c.enabled(""))throw Error("unknown_reference");
    const {n}=box.db.query("SELECT COUNT(*) n FROM local_state WHERE k GLOB 'active:identify:*'").get() as {n:number};
    if(n>=16)throw Error("backpressure");
    const reference=randomBytes(10).toString("hex"),expires=Date.now()+120000;
    key(c,reference);
    box.set(prefix+keyOf(reference),{expires,epoch:box.get("privacy_epoch")||0,waiting:true});
    return {reference,command:"/atlas-session "+reference,expires};
  });
}

function current(c:Client,v:any){
  const now=Date.now();
  return v&&v.epoch===(c.box.get("privacy_epoch")||0)&&Number.isSafeInteger(v.expires)&&v.expires>now&&v.expires<=now+120000;
}

// Nothing is recorded just because an RPC caller sends a command. Only
// the first matching submission against an open local check can respond.
export function matchLocator(c:Client,session:string,project:string,code:string){
  if(typeof code!=="string"||!/^[a-f0-9]{20}$/.test(code))return false;
  const box=c.box,name=prefix+keyOf(code);
  return box.atomic(()=>{
    const v=box.get(name);
    if(!current(c,v)||v.waiting!==true||!allowed(c,session,project))return false;
    const {epoch,expires}=v,iv=randomBytes(12);
    const seal=createCipheriv("aes-256-gcm",key(c,code),iv);
    seal.setAAD(aad(expires,epoch));
    const encrypted=Buffer.concat([seal.update(JSON.stringify({session,project})),seal.final()]);
    box.set(name,{expires,epoch,iv:iv.toString("hex"),tag:seal.getAuthTag().toString("hex"),data:encrypted.toString("base64")});
    return true;
  });
}

export function identify(c:Client,code:string){
  const box=c.box,k=key(c,code),name=prefix+keyOf(code);
  const result=box.atomic(()=>{
    const v=box.get(name);
    if(!v||v.waiting)return;
    box.set(name,undefined);
    if(!current(c,v))return;
    try{
      const open=createDecipheriv("aes-256-gcm",k,Buffer.from(v.iv,"hex"));
      open.setAAD(aad(v.expires,v.epoch));
      open.setAuthTag(Buffer.from(v.tag,"hex"));
      const raw=Buffer.concat([open.update(Buffer.from(v.data,"base64")),open.final()]);
      const {session,project}=JSON.parse(raw.toString("utf8"));
      if(allowed(c,session,project))return {session,project};
    }catch{/* A damaged reference never reveals unauthenticated bytes. */}
  });
  if(!result)throw Error("unknown_reference");
  return result;
}
