import {closeSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, unlinkSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {stdioConfiguration} from "../plugins/atlas-companion/stdio.ts";
import {fail} from "./errors.ts";

export type ConversationAccess = "shared" | "guest" | "owner";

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
