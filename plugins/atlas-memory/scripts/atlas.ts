#!/usr/bin/env bun
import {existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {Client} from "./client.ts";
import {loadCredential,privateJson,stdin} from "./wire.ts";
import {arm,disarm} from "./transient.ts";
import {checkpoint} from "./transcript.ts";
import {serveTools} from "./tools.ts";
export {transcriptMessages} from "./transcript.ts";

export const VERSION="1.1.0";
const dir=()=>join(process.env.XDG_CONFIG_HOME||join(homedir(),".config"),"the-atlas");
const credentialPath=()=>process.env.ATLAS_CREDENTIAL_FILE||join(dir(),"claude-code.json");
const settingsPath=()=>process.env.ATLAS_SETTINGS_FILE||join(dir(),"claude-code.settings.json");

const events:Record<string,string>={start:"SessionStart",prompt:"UserPromptSubmit",stop:"Stop",interrupt:"Interrupt",
  failure:"StopFailure",compact:"PreCompact",end:"SessionEnd"};
function open(data:string,project:string){
  if(!existsSync(credentialPath()))return;
  const cred=loadCredential(credentialPath(),"claude-code","claude-code");
  const cfg=existsSync(settingsPath())?privateJson(settingsPath()):{};
  if(!cred.protocol && cfg.owner_author_id!=="alex")return;
  return new Client(cred,data,{project,timeout_ms:Math.min(3000,1000*(cfg.recall_timeout_seconds??1.5)),
    token_budget:cfg.max_recall_tokens,retention_days:cfg.retention_days});
}
export async function main(argv=process.argv.slice(2)){
  const [mode,dataArg]=argv;
  const data=process.env.ATLAS_STATE_DIR||(dataArg && !dataArg.includes("$"+"{")?dataArg:process.env.CLAUDE_PLUGIN_DATA)||
    join(homedir(),".claude","plugins","data","atlas-memory");
  if(mode==="mcp"){
    const session=process.env.CLAUDE_CODE_SESSION_ID||"",project=process.env.CLAUDE_PROJECT_DIR||"";
    let client:Client|undefined;
    try{if(session&&project&&process.env.CLAUDE_CODE_SESSION_ATTENDED==="1")client=open(data,project)}catch{}
    try{await serveTools(client,session,project)}finally{client?.close()}
    return;
  }
  if(mode==="status"||mode==="doctor"){
    const client=open(data,"");
    try{console.log(JSON.stringify({version:VERSION,configured:!!client,...(client?
      mode==="doctor"?await client.doctor():client.box.status():{})}))}finally{client?.close()}
    return;
  }
  if(!Object.hasOwn(events,mode))return;
  const input=await stdin();
  if(input?.hook_event_name!==events[mode] || typeof input.cwd!=="string" || !input.cwd ||
    process.env.CLAUDE_CODE_SESSION_ID && input.session_id!==process.env.CLAUDE_CODE_SESSION_ID ||
    process.env.ATLAS_CAPTURE_HOST && process.env.ATLAS_CAPTURE_HOST!=="claude-code")return;
  const client=open(data,input.cwd);
  if(!client)return;
  try{
    const q=checkpoint(client,mode,input);
    if(!input.agent_id&&!input.agent_type&&input.session_id){
      if(q && process.env.ATLAS_RELAY_INSTANCE)arm(client,q,process.env.ATLAS_RELAY_INSTANCE);
      else disarm(client,input.session_id,["stop","interrupt","failure"].includes(mode)?input.prompt_id:undefined);
      if(q&&!process.env.ATLAS_RELAY_INSTANCE)client.box.tick("transient_unavailable");
    }
    if(mode!=="prompt" && mode!=="start")await client.box.flush(mode==="stop"?1350:850);
  }finally{client.close()}
}
if(import.meta.main){
  try{await main()}catch{
    if(["status","doctor"].includes(process.argv[2]))console.log(JSON.stringify({configured:false,error:"unavailable"}));
  }
}
