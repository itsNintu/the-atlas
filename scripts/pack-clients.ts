import {createHash} from "node:crypto";
import {writeFileSync} from "node:fs";
import {join,posix} from "node:path";

// Export individual files from an immutable Git snapshot. Never recurse into a
// working plugin directory, which can contain device keys, journals or settings.
const group=(root:string,paths:string)=>paths.split(" ").map(file=>root+"/"+file);
export const clientFiles=[
  ".bun-version",".agent-marketplace.json",".claude-plugin/marketplace.json","LICENSE","NOTICE","SECURITY.md",
  "scripts/install-client.ts","examples/portable.ts",
  ...group("docs","client-kit.md connectors.md connect-protocol.md connector-recovery.md connector-evidence.md"),
  ...group("plugins/atlas-memory",".claude-plugin/plugin.json .mcp.json README.md hooks/hooks.json"),
  ...group("plugins/atlas-memory/scripts","atlas.ts authority.ts client.ts connect.ts controls.ts enrollment.ts launch.ts locator.ts outbox.ts run.sh tools.ts transcript.ts transient.ts wire.ts"),
  ...group("plugins/codex","bridge.ts hooks/hooks.json hooks/run.sh marketplace.json plugin.json requests.ts"),
  ...group("plugins/hermes","__init__.py adapter.py bridge.ts native.py plugin.yaml review.py"),
  ...group("plugins/paradev","README.md bridge.ts composer.ts extension.ts plugin.json skills/atlas-memory-review/SKILL.md")
].sort();
export const companionFiles=[
  ".bun-version","LICENSE","NOTICE","SECURITY.md","src/companion-launch.ts","src/errors.ts",
  "docs/companion-kit.md","docs/companion.md","docs/contract.md","scripts/companion-draft-model/README.md",
  ...group("plugins/atlas-companion","README.md python.md stdio.md client.ts conversation.ts message-loop.ts stdio.ts"),
  ...group("plugins/atlas-companion","atlas_companion.py message_loop.py atlas_review.py review.ts review-terms.ts review-data.json"),
].sort();
const source=join(import.meta.dir,"..");

export const packClients=(output:string,cwd=source)=>pack(output,cwd,"connect");
export const packCompanion=(output:string,cwd=source)=>pack(output,cwd,"companion");
async function pack(output:string,cwd:string,kind:"connect"|"companion"){
  const companion=kind==="companion";
  const prefix="atlas-"+kind+"-v1/";
  const sources=companion?companionFiles:clientFiles;
  function git(...args:string[]){
    const p=Bun.spawnSync(["git","-c","tar.umask=0077",...args],{cwd,stdout:"pipe",stderr:"pipe",stdin:"ignore"});
    if(p.exitCode!==0)throw Error("client_snapshot_unavailable");
    return p.stdout;
  }
  const revision=git("rev-parse","--verify","HEAD^{commit}").toString().trim();
  const names=[...sources,"package.json"];
  const entries=git("ls-tree","-r","-z",revision,"--",...names).toString().split("\0").filter(Boolean);
  if(entries.length!==names.length||entries.some(line=>!/^100(644|755) blob /.test(line)||!names.includes(line.split("\t")[1]!)))
    throw Error("invalid_client_sources");
  const read=(path:string)=>git("show",revision+":"+path).toString();
  const pin=read(".bun-version").trim();
  if(Bun.version!==pin)throw Error("runtime_mismatch");
  const root=JSON.parse(read("package.json"));
  const version=companion?root.version:JSON.parse(read("plugins/atlas-memory/.claude-plugin/plugin.json")).version;
  const scripts=companion?{cli:"bun --no-env-file --no-install src/companion-launch.ts"}:
    {connect:root.scripts.connect,"install:client":root.scripts["install:client"]};
  if(![version,...Object.values(scripts)].every(v=>typeof v==="string"&&v))throw Error("bad_client_metadata");
  const pkg=JSON.stringify({name:"atlas-"+kind+"-clients",version,private:true,type:"module",license:"Apache-2.0",
    engines:{bun:pin},scripts},null,2)+"\n";
  // The root README is a copy of a guide in docs/. Rebase both sibling
  // and parent links, preserving fragments, absolute URLs and local anchors.
  const guide=companion?read("docs/companion-kit.md").replace(
    /\]\((?![a-z][a-z\d+.-]*:|\/)([^#?)\s]+)/gi,(_,path)=>"]("+posix.join("docs",path)
  ):read("docs/client-kit.md");
  const extras={"README.md":guide,
    "package.json":pkg,"REVISION":revision+"\n"};
  const tar=git("archive","--format=tar","--prefix="+prefix,
    ...Object.entries(extras).map(([k,v])=>"--add-virtual-file="+prefix+k+":"+v),revision,"--",...sources);
  const bytes=Bun.gzipSync(new Uint8Array(tar),{level:9});
  const files=await new Bun.Archive(bytes).files();
  const expected=[...sources,...Object.keys(extras)];
  if(files.size!==expected.length||expected.some(name=>!files.has(prefix+name)))throw Error("incomplete_client_archive");
  for(const [name,value] of Object.entries(extras))
    if(await files.get(prefix+name)!.text()!==value)throw Error("invalid_client_archive");
  writeFileSync(output,bytes,{flag:"wx",mode:0o600});
  return {revision,version,bun:pin,files:files.size,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
}

if(import.meta.main){
  const companion=process.argv[2]==="--companion";
  const [file,...extra]=process.argv.slice(companion?3:2);
  if(!file||extra.length)throw Error("Expected a new archive path");
  console.log(JSON.stringify(await (companion?packCompanion:packClients)(file)));
}
