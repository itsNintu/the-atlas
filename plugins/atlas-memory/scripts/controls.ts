import type {Client} from "./client.ts";
import {keyOf,origin,privateJson,PROTOCOL,request,stdin,type Credential} from "./wire.ts";

// These operations are intentionally absent from the host stdio dispatcher
// and MCP. Actions are scoped to the exact review and require a host key.
export async function control(client:Client,command:string,args:string[]){
  const c=client.cred;
  const [memory_id,scope,expected_sha256]=args;
  if(!/^memory_[a-f0-9-]{36}$/.test(memory_id))throw Error("usage");
  const base={agent_id:c.agent_id,memory_id};
  if(command==="why"){
    if(args.length!==1)throw Error("usage");
    const r=await request(c,"/v1/memory/inspect",4000,JSON.stringify(base));
    if(r.data?.memory_id!==memory_id||!Array.isArray(r.data.supports)||!/^[a-f0-9]{64}$/.test(r.data.proof_sha256))
      throw Error(r.code??"invalid_response");
    return r.data;
  }
  if(c.protocol!==PROTOCOL||!c.capture_key||client.box.get("blocked"))throw Error("authorization_required");
  if(args.length!==3||!["user:alex","business:alex","agent:"+c.agent_id].includes(scope)||
      !/^[a-f0-9]{64}$/.test(expected_sha256))throw Error("usage");
  const declared=command==="correct"?await stdin(32768):{};
  if(!declared || typeof declared!=="object" || Array.isArray(declared) ||
     Object.keys(declared).some(k=>!["statement","object","change","effective_at"].includes(k)))throw Error("bad_input");
  const body={...base,protocol:c.protocol,client_id:c.client_id,capture_epoch:client.box.get("capture_epoch")??0,
    scope,expected_sha256,...declared};
  const content=JSON.stringify(body);
  const r=await request(c,"/v1/memory/"+command,5000,content,"owner:"+keyOf(command,content));
  if(!r.data||r.data.id!==memory_id)throw Error(r.code??"invalid_response");
  if(command==="forget")return {memory_id,forgotten:Number(r.data.forgotten),affected:Number(r.data.affected)};
  if(!/^memory_[a-f0-9-]{36}$/.test(r.data.memory_id)||!/^mjob_[a-f0-9-]{36}$/.test(r.data.job_id))
    throw Error("invalid_response");
  client.box.set("last_job",r.data.job_id);
  client.box.set("last_job:declared",r.data.job_id);
  client.box.tick("declared");
  return {memory_id:r.data.memory_id,job_id:r.data.job_id,method:"owner_assertion"};
}

export async function manage(command:string,file:string,url:string,args:string[]){
  const saved=privateJson(file),target=origin(url);
  if(typeof saved.token!=="string"||saved.token.length<16||saved.url && origin(saved.url)!==target)throw Error("bad_input");
  const c:Credential={url:target,token:saved.token,client_id:"admin",agent_id:"admin"};
  const [principal,scope,permissions]=args;
  if(command==="revoke"){
    if(args.length!==1||!/^key_[a-f0-9-]{36}$/.test(principal))throw Error("usage");
    const r=await request(c,"/v1/credentials/"+principal+"/revoke",5000,"{}","revoke:"+principal);
    if(r.data?.revoked!==true||r.data.id!==principal)throw Error(r.code??"invalid_response");
    return {credential_id:principal,revoked:true};
  }
  if(args.length!==3||!/^prn_[a-f0-9-]{36}$/.test(principal)||!/^((user|business):alex|agent:[a-z0-9_-]{1,64})$/.test(scope))
    throw Error("usage");
  const actions=permissions==="none"?[]:permissions.split(",");
  if(actions.some(x=>!["read","write","delete"].includes(x))||new Set(actions).size!==actions.length)throw Error("usage");
  const b={principal_id:principal,scope,actions};
  const r=await request(c,"/v1/memory/grants",5000,JSON.stringify(b),"grant:"+crypto.randomUUID());
  if(r.data?.principal_id!==principal||r.data.scope!==scope||JSON.stringify(r.data.actions)!==JSON.stringify(actions))
    throw Error(r.code??"invalid_response");
  return {...b,capture_epoch:Number(r.data.capture_epoch)};
}
