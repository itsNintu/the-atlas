#!/usr/bin/env bun
// Explicit opt-in for an operator-controlled Anthropic Messages gateway.
import {isAbsolute,resolve} from "node:path";
import {Client} from "./client.ts";
import {messagesRelay} from "./transient.ts";
import {loadCredential,privateJson,origin} from "./wire.ts";
import {authorizeTurn} from "./authority.ts";

async function launch(){
  const [config,mode,...args]=process.argv.slice(2);
  const cfg=privateJson(config);
  if(!["interactive","submit"].includes(mode)||!["claude","claude-code"].includes(cfg.host)||
     ![cfg.executable,cfg.credential_file,cfg.state].every(x=>typeof x==="string"&&isAbsolute(x))||
     process.env.ANTHROPIC_CUSTOM_HEADERS || process.env.ATLAS_RELAY_INSTANCE ||
     origin(cfg.upstream)!==origin(process.env.ANTHROPIC_BASE_URL||"https://api.anthropic.com") ||
     ["CLAUDE_CODE_USE_BEDROCK","CLAUDE_CODE_USE_VERTEX","CLAUDE_CODE_USE_FOUNDRY"].some(k=>process.env[k]))
    throw Error("unavailable");
  if(cfg.plugin_dir&&!isAbsolute(cfg.plugin_dir))throw Error("unavailable");
  if(mode==="submit"&&args.length)throw Error("unavailable");
  const session=crypto.randomUUID(),project=process.cwd();
  const text=mode==="submit"?(await Bun.stdin.text()).trim():"";
  let client:Client|undefined,relay:ReturnType<typeof messagesRelay>|undefined;
  try{
    // Valid, explicitly configured host and upstream. A missing binding, a
    // local pause or a parent observer leaves the original host usable, with
    // Atlas disabled. Never select a different upstream or credential.
    if(!process.env.ATLAS_CAPTURE_HOST||process.env.ATLAS_CAPTURE_HOST==="claude-code"){
      try{
        client=new Client(loadCredential(cfg.credential_file,"claude-code"),cfg.state,{project,
          timeout_ms:cfg.timeout_ms,token_budget:cfg.token_budget});
        if(client.enabled(session)){
          const allowed=mode!=="submit"||authorizeTurn(client,{session,turn:crypto.randomUUID(),text,project,
            occurred_at:new Date().toISOString(),visibility:cfg.share_owner===true?"shared":"private"});
          if(allowed)relay=messagesRelay(client,cfg.upstream);
        }
      }catch{console.error("Atlas unavailable. Starting Claude Code without memory.")}
    }
    const argv=[cfg.executable];
    if(relay&&cfg.plugin_dir)argv.push("--plugin-dir",cfg.plugin_dir);
    if(mode==="submit"){
      // Deliberate one-turn owner input on stdin. No command-line prompt, no
      // project file expansion, no parsing Claude's stdout or terminal screen.
      argv.push("-p","--session-id",session);
    }else argv.push(...args);
    const env=relay?{...process.env,...relay.env,ATLAS_CAPTURE_HOST:"claude-code",
      ATLAS_CREDENTIAL_FILE:resolve(cfg.credential_file),ATLAS_STATE_DIR:resolve(cfg.state)}:
      {...process.env,ATLAS_CAPTURE_HOST:"disabled"};
    const child=Bun.spawn(argv,{stdin:mode==="submit"?Buffer.from(text):"inherit",stdout:"inherit",stderr:"inherit",env});
    process.exitCode=await child.exited;
  }finally{relay?.close();client?.close()}
}
if(import.meta.main)try{await launch()}catch{console.error("Atlas launcher unavailable. Check runtime, binding, host and upstream settings.");process.exitCode=1}
