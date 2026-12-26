#!/usr/bin/env bun
// Offline user-local packaging. The first stage selects a revision in a new
// directory. Upgrades and rollbacks always require an explicit "use".
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { loadCredential, origin, privateJson, sha256 } from "../plugins/atlas-memory/scripts/wire.ts";

const base=join(import.meta.dir,"..");
const scripts=join(base,"plugins","atlas-memory","scripts");
const version="1.1.0";
const pin=readFileSync(join(base,".bun-version"),"utf8").trim();
const revisionName=/^\d+\.\d+\.\d+-[a-f0-9]{16}$/;
const hosts=["paradev","portable","hermes","codex","claude-code"];
type Installation={host:string;home:string;config?:string;action:"stage"|"link"|"unlink"|"use"|"status";revision?:string};
type Result={host:string;action:string;revision?:string;previous?:string|null;selected?:boolean;linked?:boolean};
function linkTarget(path:string) {
  try{
    if(!lstatSync(path).isSymbolicLink())throw Error("path_owned_elsewhere");
    return readlinkSync(path);
  }catch(e){if((e as any).code==="ENOENT")return;throw e}
}
function switchLink(target:string,path:string,old:(v:string)=>boolean){
  const existing=linkTarget(path);
  if(existing===target)return;
  if(existing&&!old(existing))throw Error("path_owned_elsewhere");
  if(!existing){symlinkSync(target,path);return}
  const tmp=path+"."+crypto.randomUUID();
  symlinkSync(target,tmp);
  try{renameSync(tmp,path)}catch(e){unlinkSync(tmp);throw e}
}
function checkDir(dir:string,strict=true){
  const st=lstatSync(dir);
  if(!st.isDirectory()||st.uid!==process.getuid!()||st.mode&(strict?0o077:0o022))throw Error("unsafe_directory");
}
// Do not traverse symlinks below the selected user config or host root.
function children(root:string,parts:string[],create=false){
  let path=root;
  for(const name of parts){
    path=join(path,name);
    if(!existsSync(path)){
      if(!create)continue;
      mkdirSync(path,{recursive:true,mode:0o700});
    }
    checkDir(path,false);
  }
  return path;
}
async function bundle(file:string) {
  // Bun emits module path comments relative to the caller's working directory.
  // Omit those comments so the same source always selects the same release
  // without disclosing the operator's directory. Keep identifiers unchanged.
  const result=await Bun.build({entrypoints:[file],target:"bun",format:"esm",sourcemap:"none",
    minify:{whitespace:true,identifiers:false,syntax:false}});
  if(!result.success||result.outputs.length!==1)throw Error("build_failed");
  return result.outputs[0]!.text();
}
// Staging and verification use the same list. An internally consistent
// manifest missing a host entry point cannot be selected for rollback.
function layout(host:string){
  const files:Record<string,{path:string;build?:boolean}>={};
  const copy=(src:string,dest=src)=>{files[dest]={path:join(base,src)}};
  const build=(path:string,dest:string)=>{files[dest]={path,build:true}};
  build(join(scripts,"connect.ts"),"connect.js");
  copy("LICENSE");copy("NOTICE");
  if(["paradev","codex","claude-code"].includes(host))copy("plugins/paradev/composer.ts","composer.ts");
  if(host==="paradev"){
    build(join(base,"plugins/paradev/bridge.ts"),"bridge.js");
    copy("plugins/paradev/extension.ts","extension.ts");
  }
  if(host==="hermes"){
    build(join(base,"plugins/hermes/bridge.ts"),"bridge.js");
    for(const file of ["plugin.yaml","__init__.py","adapter.py","native.py","review.py"])
      copy("plugins/hermes/"+file,"plugin/"+file);
  }
  if(host==="codex"){
    build(join(base,"plugins/codex/requests.ts"),"requests.js");
    copy("plugins/codex/marketplace.json","market/.agents/plugins/marketplace.json");
    for(const name of ["plugin.json","hooks/hooks.json","hooks/run.sh"])
      copy("plugins/codex/"+name,"market/plugins/atlas-memory/"+name);
    build(join(base,"plugins/codex/bridge.ts"),"market/plugins/atlas-memory/hooks/bridge.js");
  }
  if(host==="claude-code"){
    for(const name of [".claude-plugin/plugin.json",".mcp.json","scripts/run.sh","hooks/hooks.json"])
      copy("plugins/atlas-memory/"+name,"plugin/"+name);
    build(join(scripts,"atlas.ts"),"plugin/scripts/atlas.ts");
    build(join(scripts,"launch.ts"),"launch.js");
  }
  return files;
}
async function packaged(host:string) {
  const files:Record<string,string>={};
  for(const [file,source] of Object.entries(layout(host)))
    files[file]=source.build?await bundle(source.path):readFileSync(source.path,"utf8");
  const checksums=Object.fromEntries(Object.keys(files).sort().map(name=>[name,sha256(files[name])]));
  const manifest=JSON.stringify({host,bun:pin,version,files:checksums})+"\n";
  const revision=version+"-"+sha256(manifest).slice(0,16);
  return {revision,files:{...files,"release.json":manifest}};
}

// A checksum detects incomplete packages or local changes. It does not
// authenticate a distributor. Only stage from a checkout you already trust.
function checked(path:string){
  const st=lstatSync(path);
  if(!st.isFile()||st.nlink!==1||st.uid!==process.getuid!()||st.mode&0o077||st.size>8_000_000)throw Error("release_mismatch");
  return readFileSync(path,"utf8");
}
function verifyTree(dir:string,host:string,files:string[]){
  const expected=new Set([...files,"release.json"]);
  const parents=new Set<string>(["."]);
  for(const file of expected)
    for(let p=dirname(file);p!==".";p=dirname(p))parents.add(p);
  // Verify each ancestor before inspecting anything beneath it.
  for(const parent of [...parents].sort()){
    const path=join(dir,parent);
    checkDir(path);
    for(const name of readdirSync(path)){
      const relative=join(parent,name);
      if(expected.has(relative)||parents.has(relative))continue;
      // An installed Python host may cache the modules it imports. Only
      // allow its ordinary, owner-controlled cache for listed source files.
      if(host!=="hermes"||relative!=="plugin/__pycache__")throw Error("release_mismatch");
      const cache=join(dir,relative);
      checkDir(cache,false);
      for(const filename of readdirSync(cache)){
        const match=/^([a-z_]+)\.[\w-]+(?:\.opt-[12])?\.pyc$/.exec(filename);
        const st=lstatSync(join(cache,filename));
        if(!match||!expected.has("plugin/"+match[1]+".py")||!st.isFile()||st.nlink!==1||
           st.uid!==process.getuid!()||st.mode&0o022)throw Error("release_mismatch");
      }
    }
  }
}
function verify(releases:string,revision:string|undefined,host:string){
  if(!revision || !revisionName.test(revision))throw Error("unknown_release");
  const dir=join(releases,revision);
  if(!existsSync(dir))throw Error("unknown_release");
  try{
    checkDir(dir);
    const raw=checked(join(dir,"release.json"));
    const m=JSON.parse(raw);
    if(m.host!==host||m.bun!==pin||m.version+"-"+sha256(raw).slice(0,16)!==revision||!m.files?.["connect.js"])
      throw Error("release_mismatch");
    const required=Object.keys(layout(host));
    if(Object.keys(m.files).length!==required.length)throw Error("release_mismatch");
    verifyTree(dir,host,required);
    for(const name of required)if(sha256(checked(join(dir,name)))!==m.files[name])throw Error("release_mismatch");
  }catch{throw Error("release_mismatch")}
  return dir;
}
async function stage(host:string,releases:string){
  const {revision,files}=await packaged(host);
  const dest=join(releases,revision);
  if(!existsSync(dest)){
    const tmp=mkdtempSync(join(releases,".stage-"));
    try{
      for(const [name,data] of Object.entries(files)){
        const path=join(tmp,name);
        mkdirSync(dirname(path),{recursive:true,mode:0o700});
        writeFileSync(path,data,{mode:0o600,flag:"wx"});
      }
      try{renameSync(tmp,dest)}catch(e){
        if(!["EEXIST","ENOTEMPTY"].includes((e as any).code))throw e;
      }
    }finally{if(existsSync(tmp))rmSync(tmp,{recursive:true,force:true})}
  }
  verify(releases,revision,host);
  return revision;
}
function binding(host:string,dir:string){
  const path=host==="hermes"?join(dir,"../config.json"):join(dir,"client.json");
  if(!existsSync(path))throw Error("stage_and_enroll_first");
  if(host==="hermes"){
    const cfg=privateJson(path);
    if(typeof cfg.credential_file!=="string"||!isAbsolute(cfg.credential_file))throw Error("binding_mismatch");
    const cred=loadCredential(cfg.credential_file,"hermes","hermes");
    if(cred.agent_id!==cfg.profile || origin(cfg.url)!==cred.url)throw Error("binding_mismatch");
  }else loadCredential(path,host);
}

export async function install(options:Installation):Promise<Result>{
  if(process.platform==="win32"||Bun.version!==pin)throw Error("runtime_mismatch");
  const {host,action}=options;
  if(!hosts.includes(host))throw Error("unsupported_host");
  if(!["stage","use","link","unlink","status"].includes(action)||
    (action==="use"?!options.revision:options.revision!==undefined))throw Error("bad_action");
  if(!isAbsolute(options.home)||options.config&&!isAbsolute(options.config))throw Error("unsafe_directory");
  const home=resolve(options.home);
  const create=action==="stage";
  const dir=host==="hermes"?children(home,["atlas","connector"],create):
    children(resolve(options.config||join(home,".config")),["the-atlas",host],create);
  const current=join(dir,"current"), releases=join(dir,"releases");
  const entry=host==="paradev"?join(children(home,[".paradev","agent","extensions"]),"atlas-memory.ts"):
    host==="hermes"?join(children(home,["plugins"]),"atlas-memory"):undefined;
  const target=join(current,host==="hermes"?"plugin":"extension.ts");
  if(action==="unlink"){
    // Still allow removal of our exact link if a release is damaged or gone.
    if(!entry)throw Error("no_host_link");
    const existing=linkTarget(entry);
    if(existing===target)unlinkSync(entry);
    else if(existing)throw Error("path_owned_elsewhere");
    return {host,action,linked:false};
  }
  if(!existsSync(dir))throw Error("stage_first");
  checkDir(dir);
  if(create)mkdirSync(releases,{recursive:true,mode:0o700});
  checkDir(releases);
  const valid=(v:string)=>dirname(v)===releases&&revisionName.test(basename(v));
  const currentPath=linkTarget(current);
  if(currentPath&&!valid(currentPath))throw Error("path_owned_elsewhere");
  const previous=currentPath?basename(currentPath):null;
  if(action==="stage"){
    const revision=await stage(host,releases);
    // Never replace another runtime on a staging operation.
    switchLink(process.execPath,join(dir,"bun"),()=>false);
    if(!previous)switchLink(join(releases,revision),current,()=>false);
    return {host,action,revision,previous,selected:!previous||revision===previous};
  }
  if(linkTarget(join(dir,"bun"))!==process.execPath)throw Error("runtime_mismatch");
  if(action==="use"){
    const dest=verify(releases,options.revision,host);
    switchLink(dest,current,valid);
    return {host,action,revision:options.revision,previous,selected:true};
  }
  if(!previous)throw Error("stage_first");
  verify(releases,previous,host);
  if(action==="link"){
    if(!entry)throw Error("no_host_link");
    binding(host,dir);
    mkdirSync(dirname(entry),{recursive:true,mode:0o700});
    switchLink(target,entry,()=>false);
  }
  return {host,action,revision:previous,selected:true,linked:!!entry&&linkTarget(entry)===target};
}
if(import.meta.main)try{
  const [action,host,revision,...extra]=process.argv.slice(2);
  if(!action||["help","-h","--help"].includes(action)){
    console.log("bun scripts/install-client.ts stage|status|use|link|unlink HOST [REVISION]\nHosts include "+hosts.join(", ")+
      ". Set HERMES_HOME explicitly for Hermes. Only Paradev and Hermes have host links.");
  }else{
    const home=host==="hermes"?process.env.HERMES_HOME:homedir();
    if(!home)throw Error("specify_hermes_home");
    if(extra.length)throw Error("bad_action");
    console.log(JSON.stringify(await install({action:action as Installation["action"],host,home,config:process.env.XDG_CONFIG_HOME,revision})));
  }
}catch(e){
  const code=(e as Error)?.message;
  console.error("Connector install failed ("+(/^[a-z_]{1,48}$/.test(code)?code:"check_paths_and_runtime")+")");
  process.exitCode=1;
}
