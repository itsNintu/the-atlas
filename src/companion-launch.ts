import {closeSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, unlinkSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {parseArgs} from "node:util";
import {stdioConfiguration} from "../plugins/atlas-companion/stdio.ts";
import {ApiError,fail} from "./errors.ts";

export type ConversationAccess = "shared" | "guest" | "owner";
export const stdioUsage = "companion-stdio --credential-file AGENT_FILE --config-file NEW_FILE --access shared|guest|owner [--details] [--agent-id ID] [--workspace-id ID]";

// Both the repository CLI and the standalone kit take the origin and
// credential together from an explicit agent file. Never use CLI defaults.
export async function stdioCommand(args:string[]) {
  const usage=()=>fail(400,"invalid_request","Usage: "+stdioUsage+". Personal details require --access owner.");
  const text={type:"string"} as const;
  let parsed;
  try {
    parsed=parseArgs({args,tokens:true,options:{
      "credential-file":text,"config-file":text,access:text,"agent-id":text,"workspace-id":text,details:{type:"boolean"},
    }});
  } catch { return usage(); }
  const {values,tokens}=parsed;
  const {access,details=false,"credential-file":agent,"config-file":file}=values;
  if(tokens.length!==Object.keys(values).length || !agent || !file ||
      access!=="owner" && access!=="guest" && access!=="shared" || details && access!=="owner")
    return usage();
  return stdioLauncher(agent,file,access,details,values["agent-id"],values["workspace-id"]);
}

// The launcher can be pasted into an MCP host. Neither the credential
// nor the conversation identity belongs in the command or environment.
export async function stdioLauncher(agentFile:string, configFile:string, access:ConversationAccess,
    details:boolean, expectedAgent?:string, expectedWorkspace?:string) {
  const file=resolve(configFile);
  const config=await stdioConfiguration(resolve(agentFile),access,details,expectedAgent,expectedWorkspace)
    .catch(()=>fail(400,"stdio_binding_required",
      "Check the private agent file, server address, agent and workspace. Owner access also needs the server owner mapping."));
  const data=JSON.stringify(config,null,2)+"\n";
  if (Buffer.byteLength(data)>16_384) fail(400,"invalid_config","Choose a shorter credential path.");
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  let fd:number;
  try { fd=openSync(file,"wx",0o600); }
  catch { return fail(409,"config_file_unavailable","Choose a new file in a writable private directory. Existing files are never overwritten."); }
  try {
    fchmodSync(fd,0o600);
    writeFileSync(fd,data);
    fsyncSync(fd);
  } catch {
    // Only remove the incomplete file that we just created.
    const active=fstatSync(fd);
    const path=lstatSync(file,{throwIfNoEntry:false});
    if (path?.ino===active.ino && path.dev===active.dev) unlinkSync(file);
    fail(500,"config_write_failed","Could not save the private conversation file.");
  } finally { closeSync(fd); }
  return {mcpServers:{atlas:{
    command:process.execPath,
    args:["--no-env-file",resolve(import.meta.dir,"../plugins/atlas-companion/stdio.ts")],
    env:{THE_ATLAS_COMPANION_CONFIG:file},
  }}};
}

// No server, database, credential issuance or provider code in the host kit.
if(import.meta.main) {
  const [command,...args]=process.argv.slice(2);
  try {
    if(!command || ["help","-h","--help"].includes(command)) console.log(stdioUsage);
    else if(command==="companion-stdio") console.log(JSON.stringify(await stdioCommand(args),null,2));
    else fail(400,"invalid_request","Usage: "+stdioUsage);
  } catch(error) {
    console.log(JSON.stringify({error:error instanceof ApiError ? {code:error.code,message:error.message} :
      {code:"cli_error",message:"Check file permissions and server availability."}}));
    process.exitCode=1;
  }
}
