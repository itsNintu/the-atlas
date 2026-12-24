import { createConnection } from "node:net";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { setting } from "./config.ts";
import type { Reader } from "./companion-reader.ts";

// Local Bun server only. A direct connection to an operator-owned Unix
// socket avoids network fallback, redirects, HTTP proxies and bearer tokens.
// The same OS user and directory are trusted. Only scores cross back.
export function localReader(path:string, wait:number, enabled:Reader["enabled"]):Reader {
  if (!isAbsolute(path) || /[\0\r\n]/.test(path) || Buffer.byteLength(path)>103 ||
      !Number.isInteger(wait) || wait<1 || wait>500) throw Error("Invalid local reader settings");
  const directory=dirname(path);
  function privateSocket() {
    try {
      const folder=lstatSync(directory), file=lstatSync(path), uid=process.getuid?.();
      if (uid==null || realpathSync(directory)!==directory || !folder.isDirectory() || !file.isSocket() ||
          folder.uid!==uid || file.uid!==uid || ((file.mode|folder.mode)&0o077)!==0) return;
      return [folder.dev,folder.ino,file.dev,file.ino].join("/");
    } catch {return;}
  }
  let active=0;
  const score:Reader["score"]=(req,canSend)=>new Promise(resolve=>{
    const deadline=performance.now()+wait;
    if (active>=2) return resolve(undefined);
    const identity=privateSocket();
    if (!identity) return resolve(undefined);
    const data=JSON.stringify(req)+"\n";
    if (Buffer.byteLength(data)>12_288 || performance.now()>=deadline) return resolve(undefined);
    const conn=createConnection({path,allowHalfOpen:false});
    active++;
    let closed=false,sent=false,body="";
    const finish=(scores?:number[])=>{
      if (closed) return;
      closed=true;
      active--;
      clearTimeout(timer);
      conn.destroy();
      resolve(performance.now()<deadline ? scores : undefined);
    };
    const timer=setTimeout(()=>finish(),Math.max(1,deadline-performance.now()));
    conn.on("error",()=>finish());
    conn.once("close",()=>finish());
    conn.once("connect",()=>{
      if (closed) return;
      try {
        // A timer alone cannot bound a queued event. Recheck the live
        // workspace, caller, source set and deadline at the last write.
        if (performance.now()>=deadline || privateSocket()!==identity ||
            !canSend() || performance.now()>=deadline) return finish();
        sent=true;
        conn.write(data);
      } catch {finish();}
    });
    conn.on("data",chunk=>{
      if (closed) return;
      if (!sent || performance.now()>=deadline || chunk.length>180 || (body+=chunk.toString()).length>180) return finish();
      if (!body.includes("\n")) return;
      if (body.indexOf("\n")!==body.length-1) return finish();
      try {
        const values=JSON.parse(body);
        if (Array.isArray(values) && values.length===req.texts.length &&
            values.every(v=>Number.isFinite(v) && Math.abs(v)<=200)) return finish(values);
      } catch {}
      finish();
    });
  });
  return {score,enabled};
}

// Selecting the score service is a server decision. A request cannot set
// the path or authorize another workspace using a bare agent name.
export function configuredReader(env:Record<string,string|undefined>=process.env) {
  const file=()=>setting("READER_SOCKET",env);
  const allow=()=>(setting("READER_AGENTS",env)??"").split(",").map(v=>v.trim()).filter(Boolean);
  const path=file();
  if (!path) return;
  const agents=allow();
  if (!agents.length || agents.some(entry=>!/^ws_[a-z0-9_-]+\/[a-z0-9][a-z0-9_-]{0,63}$/.test(entry)))
    throw Error("Set READER_AGENTS to explicit workspace/agent pairs");
  const wait=()=>Number(setting("READER_WAIT_MS",env)??50);
  const limit=wait();
  return localReader(path,limit,(workspace,agent)=>
    file()===path && wait()===limit && allow().includes(workspace+"/"+agent));
}
