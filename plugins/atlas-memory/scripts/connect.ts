#!/usr/bin/env bun
// Private local stdio boundary for trusted host adapters. Not a model tool.
import { Client, enroll, upgrade, type Options } from "./client.ts";
import { stdin, PROTOCOL, loadCredential, type Speech, instant, speechFields } from "./wire.ts";
import { authorizeTurn, withdrawTicket } from "./authority.ts";
import { control, manage } from "./controls.ts";
import { serveTools, toolsAccess } from "./tools.ts";
import { identify, startLocator } from "./locator.ts";

const output=(v:unknown)=>process.stdout.write(JSON.stringify(v)+"\n");
function shape(v:any,fields:string[]){
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!fields.includes(k)))throw Error("bad_input");
}
function speech(v:any):Speech{
  shape(v,speechFields);
  return v;
}
const help=`Atlas connector (atlas-connect-v1)
  enroll ADMIN_FILE NEW_FILE URL AGENT CLIENT private|personal|personal_and_business [--finish]
  upgrade ADMIN_FILE LEGACY_FILE NEW_FILE URL CLIENT SHARING [--finish]
  doctor FILE STATE [hermes|claude-code]     Check grants, local health, jobs and providers
  status FILE STATE [session ID|project PATH]     Check local delivery and privacy
  pause|resume FILE STATE [session ID|project PATH]     Omit the scope for all sessions
  flush FILE STATE                           Attempt bounded delivery
  retry FILE STATE SEQUENCE                  Release one reviewed outbox item
  reauthorize FILE STATE                     Accept current grants, withhold pre-change work
  erase-session FILE STATE ID                Permanently fence a session and queue withdrawals
  why FILE STATE MEMORY_ID                   Inspect the fact, its sources and review digest
  correct FILE STATE MEMORY_ID SCOPE SHA256  Read the owner's literal correction from stdin
  forget FILE STATE MEMORY_ID SCOPE SHA256   Withdraw the reviewed sources
  grants ADMIN_FILE URL PRINCIPAL SCOPE read,write,delete|none
  revoke ADMIN_FILE URL CREDENTIAL_ID
  identify FILE STATE [REFERENCE]            Start a Paradev session check or read it once
  attest|withdraw-ticket FILE STATE [CLIENT] Read an exact turn authorization from stdin
  allow-tools|deny-tools FILE STATE          Read session and project JSON from stdin
  mcp FILE STATE                             Read-only tools for ATLAS_MCP_SESSION and cwd
  stdio FILE STATE CLIENT                    One trusted adapter request on stdin
Use private files (0600) and a separate state directory (0700) for each binding.
See docs/connectors.md for the input formats, activation steps and recovery limits.`;

const bounded=(v:unknown,n=512)=>typeof v==="string"&&!!v.trim()&&v.length<=n&&!v.includes("\0");
function validate(input:any):Options {
  if(input?.protocol!==PROTOCOL)throw Error("unsupported_protocol");
  const fields=["protocol","action","options"];
  if(input.action==="turn"||input.action==="recall"){
    for(const key of ["valid_at","recorded_at"]){
      if(input[key]!==undefined&&!instant(input[key]))throw Error("bad_input");
      fields.push(key);
    }
  }
  const o:Options=input.options===undefined?{}:input.options;
  shape(o,["timeout_ms","token_budget","project"]);
  if(o.project!==undefined&&!bounded(o.project,4096))throw Error("bad_input");
  for(const k of ["timeout_ms","token_budget"] as const)
    if(o[k]!==undefined&&(!Number.isSafeInteger(o[k])||o[k]!<0))throw Error("bad_input");
  switch(input.action){
    case "turn":{
      shape(input,[...fields,"event","turn"]);
      const e=speech(input.event);
      if(e.producer!=="owner_input"||e.operation==="delete"||!bounded(input.turn))throw Error("untrusted_turn");
      break;
    }
    case "capture":
      shape(input,[...fields,"events","flush_ms"]);
      if(!Array.isArray(input.events)||!input.events.length||input.events.length>128||
        input.flush_ms!==undefined&&(!Number.isSafeInteger(input.flush_ms)||input.flush_ms<0))throw Error("bad_input");
      break;
    case "recall":
      shape(input,[...fields,"session","turn","query"]);
      if(!bounded(input.session)||!bounded(input.turn)||!bounded(input.query,2_000_000))throw Error("bad_input");
      break;
    case "status":case "doctor":case "flush":shape(input,fields);break;
    case "receipt":
      shape(input,[...fields,"session","turn","stage","recall_id"]);
      if(input.stage!=="injected"||![input.session,input.turn,input.recall_id].every(v=>bounded(v)))throw Error("bad_input");
      break;
    default:throw Error("bad_input");
  }
  return o;
}
export async function dispatch(client:Client,input:any){
  validate(input);
  switch(input.action){
    case "turn":{
      const e=speech(input.event);
      const capture=client.capture(e);
      if(!["captured","duplicate"].includes(capture))return {capture,state:"skipped",context:""};
      const d=await client.packet({session:e.session,turn:input.turn,query:e.text,
        valid_at:input.valid_at,recorded_at:input.recorded_at});
      return {capture,...d};
    }
    case "capture":{
      // One bounded stdio request needs one durable commit. Keep individual
      // outcomes for malformed events, and never hold the WAL during delivery.
      const captured=client.box.atomic(()=>input.events.map((e:any)=>{
        try{return client.capture(speech(e))}
        catch(err){if((err as Error).message==="backpressure"){client.box.tick("backpressure");return "backpressure"}
          if((err as Error).message==="bad_input"){client.box.tick("quarantined");return "quarantined"}throw err}
      }));
      const delivered=Number.isFinite(input.flush_ms)&&input.flush_ms>0?await client.box.flush(Math.min(3000,input.flush_ms)):0;
      return {captured,delivered};
    }
    case "recall":{
      const {session,turn,query,valid_at,recorded_at}=input;
      return client.packet({session,turn,query,valid_at,recorded_at});
    }
    case "status":return client.box.status();
    case "doctor":return client.doctor();
    case "flush":return {delivered:await client.box.flush(4000),local:client.box.status()};
    case "receipt":{
      return {recorded:client.injected(input.session,input.turn,input.recall_id)};
    }
    default:throw Error("bad_input");
  }
}
async function run(args:string[]){
  const [cmd,file,dir,...rest]=args;
  if(!cmd||["help","--help","-h"].includes(cmd)){console.log(help);return}
  if(!file||!dir)throw Error("usage");
  if(cmd==="grants"||cmd==="revoke"){
    output(await manage(cmd,file,dir,rest));return;
  }
  if(cmd==="upgrade"){
    if(rest.length<4||rest.length>5||rest[4]&&rest[4]!=="--finish")throw Error("usage");
    output(await upgrade(file,dir,rest[0],rest[1],rest[2],rest[3] as any,rest[4]==="--finish"));return;
  }
  if(cmd==="enroll"){
    if(rest.length<4||rest.length>5||rest[4]&&rest[4]!=="--finish")throw Error("usage");
    output(await enroll(file,dir,rest[0],rest[1],rest[2],rest[3] as any,rest[4]==="--finish"));return;
  }
  if(cmd==="mcp"){
    const project=process.cwd(),session=process.env.ATLAS_MCP_SESSION||"";
    let c:Client|undefined;
    try{
      if(session&&session.length<=512)c=new Client(loadCredential(file),dir,{project});
    }catch{/* A missing binding advertises zero tools. */}
    try{await serveTools(c,session,project)}finally{c?.close()}
    return;
  }
  const body=cmd==="stdio"?await stdin():{protocol:PROTOCOL,action:cmd};
  const o=cmd==="stdio"?validate(body):{};
  if(cmd==="stdio"&&(rest.length!==1||!rest[0]))throw Error("usage");
  if(!["stdio","doctor","status","flush","why","correct","forget","erase-session","attest","withdraw-ticket","identify",
    "allow-tools","deny-tools","pause","resume","reauthorize","retry"].includes(cmd))throw Error("usage");
  const legacy=["status","doctor","flush"].includes(cmd)&&(rest[0]==="claude-code"||rest[0]==="hermes")?rest[0]:undefined;
  const signing=cmd==="attest"||cmd==="withdraw-ticket";
  if(signing&&(rest.length>1||rest.length===1&&!rest[0]))throw Error("usage");
  if(legacy&&rest.length!==1)throw Error("usage");
  let cred;
  try{
    if(cmd==="doctor"&&legacy){
      const report=await Client.legacyDoctor(file,dir,legacy);
      if(report){output({protocol:PROTOCOL,...report});return}
    }
    cred=loadCredential(file,cmd==="stdio"||signing?rest[0]:legacy,cmd==="doctor"?undefined:legacy);
  }
  catch(e){
    if((e as any)?.code==="ENOENT"&&(cmd==="doctor"||cmd==="status")){
      output({protocol:PROTOCOL,connected:false,code:"enrollment_required"});return;
    }
    throw e;
  }
  const client=new Client(cred,dir,o);
  try{
    if(cmd==="identify"){
      if(rest.length>1)throw Error("usage");
      output(rest.length?identify(client,rest[0]):startLocator(client));return;
    }
    if(cmd==="status"&&!legacy&&rest.length){
      if(!["project","session"].includes(rest[0])||rest.length!==2||!bounded(rest[1],rest[0]==="project"?4096:512))throw Error("usage");
      const scope=rest[0];
      const disabled=scope==="project"?client.box.disabled("",rest[1]):client.box.disabled(rest[1]);
      output({protocol:PROTOCOL,...client.box.status(),scope,disabled});return;
    }
    if((["doctor","status","flush"].includes(cmd)&&rest.length!==(legacy?1:0))||
       (["reauthorize","allow-tools","deny-tools"].includes(cmd)&&rest.length)||
       cmd==="retry"&&rest.length!==1)throw Error("usage");
    if(["why","correct","forget"].includes(cmd)){
      output(await control(client,cmd,rest));return;
    }
    if(cmd==="erase-session"){
      if(rest.length!==1)throw Error("usage");
      client.box.forgetSession(rest[0]);
      output({delivered:await client.box.flush(5000),local:client.box.status()});return;
    }
    if(cmd==="attest"||cmd==="withdraw-ticket"){
      const input=await stdin();
      shape(input,["session","turn","project","text","occurred_at","visibility",...(cmd==="withdraw-ticket"?["text_sha256"]:[])]);
      if(cmd==="withdraw-ticket"){output({accepted:withdrawTicket(client,input)});return}
      const accepted=authorizeTurn(client,{...input,occurred_at:input.occurred_at??new Date().toISOString(),
        turn:input.turn??crypto.randomUUID(),visibility:input.visibility??"private"});
      output({accepted});return;
    }
    if(cmd==="allow-tools"||cmd==="deny-tools"){
      const input=await stdin();
      shape(input,["session","project"]);
      const {session,project}=input;
      toolsAccess(client,session,project,cmd==="allow-tools");
      output({enabled:cmd==="allow-tools"});return;
    }
    if(cmd==="pause"||cmd==="resume"){
      const scope=rest[0]||"global";
      if(scope!=="session"&&scope!=="project"&&scope!=="global")throw Error("bad_input");
      if(rest.length!==(scope==="global"?0:2))throw Error("bad_input");
      client.box.privacy(scope,rest[1]||"",cmd==="pause");
      output({scope,paused:cmd==="pause"});return;
    }
    if(cmd==="reauthorize"){
      const d=await client.doctor();
      if(!d.connected||!d.grants||!["write","delete","read"].every(a=>d.grants![a].includes("agent:"+client.cred.agent_id)))
        throw Error("authorization_required");
      const result=client.box.authorize(d.capture_epoch);
      output({connected:true,...result,local:client.box.status()});return;
    }
    if(cmd==="retry"){
      output({released:client.box.release(Number(rest[0]))});return;
    }
    const result=await dispatch(client,body);
    output({protocol:PROTOCOL,...result});
  }finally{client.close()}
}
if(import.meta.main){
  try{await run(process.argv.slice(2))}
  catch(e){
    const code=(e as Error)?.message;
    const safe=["unsafe_file","unsafe_spool","unsafe_directory","usage","bad_input","authorization_required","enrollment_required",
      "file_exists","binding_conflict","upgrade_unconfirmed","pending_work","bad_enrollment","invalid_origin","binding_mismatch","binding_changed","enrollment_unconfirmed","bad_scope",
      "memory_context_changed","capture_epoch_changed","memory_grant_required","not_found","unauthorized","invalid_request",
      "connector_denied","invalid_correction_target","withdrawal_unavailable","invalid_response","offline","timeout",
      "too_large","untrusted_turn","retry_denied","unsupported_protocol","backpressure","unknown_reference"].includes(code)?code:
      (e as any)?.code==="EEXIST"?"file_exists":"unavailable";
    output({protocol:PROTOCOL,error:safe});process.exitCode=1;
  }
}
