import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import {keyOf,origin,privateJson,PROTOCOL,request,sha256,type Credential,type Sharing} from "./wire.ts";

type Prior={workspace_id:string;principal_id:string;credential_id:string;fingerprint:string};
type Secret=Credential & {capture_key:string;prior?:Prior};
const uuid=/^[a-z]+_[a-f0-9-]{36}$/;
const key=()=>"ta_"+randomBytes(36).toString("hex");

const validAgent=(v:unknown):v is string=>typeof v==="string"&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(v);

function settings(adminFile:string,url:string,client:string,sharing:Sharing){
  const admin=privateJson(adminFile);
  const target=origin(url);
  if(typeof admin.token!=="string"||admin.token.length<16||admin.url && origin(admin.url)!==target ||
     typeof client!=="string"||!/^[a-z][a-z0-9-]{0,63}$/.test(client)||
     !["personal","private","personal_and_business"].includes(sharing))throw Error("bad_enrollment");
  return {target,admin:admin.token as string,client,sharing};
}

// Reserve and sync the credential before any remote mutation. Never rewrite
// it. A lost response can use the same key pair with --finish.
function reserve(path:string,cfg:ReturnType<typeof settings>&{agent:string},resume?:Secret,prior?:Prior):Secret{
  const {target,agent,client,sharing,admin}=cfg;
  const c:Secret=resume??{protocol:PROTOCOL,url:target,token:key(),capture_key:key(),
    agent_id:agent,client_id:client,sharing,prior};
  if(!resume){
    mkdirSync(dirname(path),{mode:0o700,recursive:true});
    const fd=openSync(path,"wx",0o600);
    try{writeFileSync(fd,JSON.stringify(c)+"\n");fsyncSync(fd)}finally{closeSync(fd)}
  }
  if(c.protocol!==PROTOCOL||target!==c.url||agent!==c.agent_id||client!==c.client_id||sharing!==c.sharing||
    ![c.token,c.capture_key].every(v=>typeof v==="string"&&/^ta_[a-f0-9]{72}$/.test(v))||
    c.token===c.capture_key||[c.token,c.capture_key].includes(admin))throw Error("binding_changed");
  return c;
}
function digests(c:Secret) {
  return {agent_id:c.agent_id,token_hash:sha256(c.token),connector:{
    protocol:PROTOCOL,client_id:c.client_id,proof_hash:sha256(c.capture_key),sharing:c.sharing}};
}
export async function enroll(adminFile:string,path:string,url:string,agent:string,client:string,sharing:Sharing,finish=false){
  if(!validAgent(agent))throw Error("bad_enrollment");
  const cfg=settings(adminFile,url,client,sharing);
  const c=reserve(path,{...cfg,agent},finish?privateJson(path):undefined);
  if(c.prior)throw Error("binding_changed");
  const r=await request({...c,token:cfg.admin},"/v1/memory/agents",6000,JSON.stringify({
    ...digests(c),name:agent}),"connect:"+keyOf(c.token,c.capture_key));
  if(!r.data || r.data.agent_id!==agent || !uuid.test(r.data.principal_id)||!uuid.test(r.data.workspace_id))
    throw Error("enrollment_unconfirmed");
  return {protocol:PROTOCOL,client_id:client,agent_id:agent,principal_id:r.data.principal_id,workspace_id:r.data.workspace_id,sharing};
}

// Two historical key formats exist. Resolve a missing slug only through
// the authenticated service, and compare every identity supplied on disk.
// This does not authorize capture or convert a legacy file in place.
type LegacyKey={url:string;token:string;agent_id?:string;principal_id?:string;credential_id?:string;workspace_id?:string};
const validId=(v:unknown):v is string=>typeof v==="string"&&uuid.test(v);
function legacyKey(raw:Record<string,unknown>):LegacyKey {
  const {token,agent_id,principal_id,credential_id,workspace_id}=raw;
  const partial=(principal_id===undefined)!==(credential_id===undefined);
  if(["protocol","capture_key","client_id"].some(k=>Object.hasOwn(raw,k))||
     typeof token!=="string"||token.length<16||typeof raw.url!=="string"||
     partial||(agent_id===undefined&&principal_id===undefined)||
     agent_id!==undefined&&!validAgent(agent_id)||
     principal_id!==undefined&&!validId(principal_id)||
     credential_id!==undefined&&!validId(credential_id)||
     workspace_id!==undefined&&!validId(workspace_id))throw Error("bad_enrollment");
  return {url:origin(raw.url),token,agent_id,principal_id,credential_id,workspace_id};
}
function matches(old:LegacyKey,binding:any):binding is Required<Pick<LegacyKey,"agent_id"|"principal_id"|"credential_id"|"workspace_id">>{
  return validAgent(binding?.agent_id)&&[binding.credential_id,binding.principal_id,binding.workspace_id].every(validId)&&
    (["agent_id","principal_id","credential_id","workspace_id"] as const)
      .every(k=>old[k]===undefined||old[k]===binding[k]);
}
async function discoverLegacy(old:LegacyKey){
  const h=await request(old,"/v1/memory/connector",4000);
  const d=h.data;
  if(d?.capture!=="legacy"||d.proof_verified!==false||d.protocol!==PROTOCOL||!matches(old,d))
    throw Error(h.code??"binding_mismatch");
  return h;
}
export async function legacyDiagnosis(file:string,client:"hermes"|"claude-code"){
  const raw=privateJson(file);
  if(raw.protocol===PROTOCOL)return; // Use the ordinary proof-bearing path.
  const old=legacyKey(raw),response=await discoverLegacy(old);
  const credential:Credential={agent_id:response.data.agent_id,token:old.token,url:old.url,client_id:client};
  return {credential,response};
}

export async function upgrade(adminFile:string,existingFile:string,path:string,url:string,client:string,sharing:Sharing,finish=false){
  const old=legacyKey(privateJson(existingFile));
  const cfg=settings(adminFile,url,client,sharing);
  if(old.url!==cfg.target||old.token===cfg.admin)throw Error("bad_enrollment");
  if(!finish&&existsSync(path))throw Error("file_exists");
  // A completed upgrade invalidates the original bearer. Finish must
  // validate the stored approval instead of rediscovering with a dead key.
  const resume:Secret|undefined=finish?privateJson(path):undefined;
  const binding=resume?{...resume.prior,agent_id:resume.agent_id}:(await discoverLegacy(old)).data;
  if(!matches(old,binding))throw Error("binding_changed");
  const {agent_id:agent,credential_id,principal_id,workspace_id}=binding;
  const fingerprint=keyOf(old.token,cfg.target,agent);
  const previous:Credential={agent_id:agent,token:old.token,url:cfg.target,client_id:client};
  const c=reserve(path,{...cfg,agent},resume,{credential_id,principal_id,workspace_id,fingerprint});
  const p=c.prior;
  if(!p||p.fingerprint!==fingerprint||[c.token,c.capture_key].includes(old.token))throw Error("binding_changed");
  const receipt=(d:any)=>{
    if(!d||d.workspace_id!==p.workspace_id||d.principal_id!==p.principal_id||d.client_id!==client||
       d.agent_id!==c.agent_id||d.sharing!==sharing||!uuid.test(d.credential_id)||d.credential_id===p.credential_id)
      throw Error("upgrade_unconfirmed");
    return {protocol:PROTOCOL,client_id:client,agent_id:c.agent_id,principal_id:p.principal_id,workspace_id:p.workspace_id,
      previous_credential:p.credential_id,credential_id:d.credential_id,sharing};
  };
  if(finish){
    // A committed upgrade revokes the original key. Confirm the new pair
    // before asking the old principal to approve anything again.
    const probe=await request(c,"/v1/memory/connector",4000);
    if(probe.data?.capture==="attested"&&probe.data.proof_verified===true)return receipt(probe.data);
    if(probe.status!==401)throw Error(probe.code??"upgrade_unconfirmed");
  }
  const body=JSON.stringify({...digests(c),credential_id:p.credential_id,principal_id:p.principal_id});
  const prepared=await request(previous,"/v1/memory/connector/prepare",4000,body,"prepare:"+crypto.randomUUID());
  if(!prepared.data?.prepared||prepared.data.id!==p.principal_id)throw Error(prepared.code??"upgrade_unconfirmed");
  const result=await request({...previous,token:cfg.admin},"/v1/memory/connector/upgrade",6000,body,"upgrade:"+keyOf(body));
  if(!result.data)throw Error(result.code??"upgrade_unconfirmed");
  return receipt(result.data);
}
