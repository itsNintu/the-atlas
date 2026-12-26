import { expect, test } from "bun:test";
import { basename, join } from "node:path";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync,
  renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { lab, script, syntheticFile } from "./connect-lab.ts";
import { install } from "../scripts/install-client.ts";
import { PROTOCOL, sha256 } from "../plugins/atlas-memory/scripts/wire.ts";

test("packaged hosts install offline and staging a new build preserves the selected revision",async()=>{
  const f=await lab();
  try{
    const {home}=await f.bind("portable");
    for(const host of ["portable","paradev","hermes","codex","claude-code"]){
      const base=host==="hermes"?join(home,"atlas/connector"):join(home,".config/the-atlas",host);
      const opt={host,home};
      const stage=await install({...opt,action:"stage"});
      const orig=readlinkSync(join(base,"current"));
      expect(basename(orig)).toBe(stage.revision!);
      expect(lstatSync(orig).mode&0o077).toBe(0);
      expect(existsSync(join(orig,"LICENSE"))).toBe(true);
      expect(existsSync(join(orig,"NOTICE"))).toBe(true);
      expect(readFileSync(join(orig,"connect.js"),"utf8")).not.toContain(process.cwd());
      const m=JSON.parse(readFileSync(join(orig,"release.json"),"utf8"));
      expect(m).toMatchObject({host,bun:Bun.version,version:"1.1.0"});
      if(host==="claude-code"){
        expect(Object.keys(m.files)).toContain("plugin/.claude-plugin/plugin.json");
        expect(Object.keys(m.files)).toContain("plugin/scripts/atlas.ts");
        expect(Object.keys(m.files)).toContain("launch.js");
      }
      const status=await install({...opt,action:"status"});
      expect(status).toMatchObject({host,revision:stage.revision,linked:false});
      // A second independently checksummed release exercises upgrades without
      // modifying the project tree or a previously installed revision.
      m.version="1.0.9";
      const manifest=JSON.stringify(m)+"\n";
      const older=m.version+"-"+sha256(manifest).slice(0,16);
      const target=join(base,"releases",older);
      cpSync(orig,target,{recursive:true});
      writeFileSync(join(target,"release.json"),manifest);
      await install({...opt,revision:older,action:"use"});
      expect(readlinkSync(join(base,"current"))).toBe(target);
      expect((await install({...opt,action:"stage"}))).toMatchObject({revision:stage.revision,selected:false});
      expect(readlinkSync(join(base,"current"))).toBe(target);
      const back=await install({...opt,revision:stage.revision,action:"use"});
      expect(back.previous).toBe(older);
      expect(readlinkSync(join(base,"current"))).toBe(orig);
      writeFileSync(join(target,"connect.js"),"changed");
      await expect(install({...opt,action:"use",revision:older})).rejects.toThrow("release_mismatch");
      expect(readlinkSync(join(base,"current"))).toBe(orig);
      await expect(install({...opt,action:"use",revision:"../releases/"+stage.revision})).rejects.toThrow();
    }
  }finally{f.close()}
});

test("release verification covers the complete host package including unexpected runtime files",async()=>{
  const f=await lab();
  try{
    const {home}=await f.bind("claude-code");
    const opt={host:"claude-code",home};
    const stage=await install({...opt,action:"stage"});
    const dir=join(home,".config/the-atlas/claude-code"),current=readlinkSync(join(dir,"current"));
    const extra=join(current,"plugin","scripts","bunfig.toml");
    writeFileSync(extra,"# Unexpected local override\n",{mode:0o600});
    await expect(install({...opt,action:"status"})).rejects.toThrow("release_mismatch");
    unlinkSync(extra);
    symlinkSync(home,extra);
    await expect(install({...opt,action:"stage"})).rejects.toThrow("release_mismatch");
    unlinkSync(extra);
    const manifest=JSON.parse(readFileSync(join(current,"release.json"),"utf8"));
    delete manifest.files["plugin/hooks/hooks.json"];
    const body=JSON.stringify(manifest)+"\n",revision=manifest.version+"-"+sha256(body).slice(0,16);
    const next=join(dir,"releases",revision);
    cpSync(current,next,{recursive:true});
    unlinkSync(join(next,"plugin/hooks/hooks.json"));
    writeFileSync(join(next,"release.json"),body);
    await expect(install({...opt,action:"use",revision})).rejects.toThrow("release_mismatch");
    expect((await install({...opt,action:"status"})).revision).toBe(stage.revision);
  }finally{f.close()}
});

test("Hermes status permits interpreter caches only for shipped Python modules in the private release",async()=>{
  const f=await lab();
  try{
    const c=await f.bind("hermes");
    const opt={host:"hermes",home:c.home};
    const initial=await install({...opt,action:"stage"});
    const dir=join(c.home,"atlas/connector/current/plugin"),cache=join(dir,"__pycache__");
    const status=()=>install({...opt,action:"status"});
    const built=await c.run(["python3","-I","-S","-m","py_compile",join(dir,"native.py")],"");
    expect(built.code).toBe(0);
    expect(existsSync(cache)).toBe(true);
    expect((await status()).revision).toBe(initial.revision);
    const unknown=join(cache,"unlisted.cpython-313.pyc");
    writeFileSync(unknown,"unrelated",{mode:0o600});
    await expect(status()).rejects.toThrow("release_mismatch");
    unlinkSync(unknown);
    symlinkSync(join(c.home,"client.json"),join(cache,"adapter.cpython-313.pyc"));
    await expect(status()).rejects.toThrow("release_mismatch");
  }finally{f.close()}
});

test("activation verifies the host binding and package without replacing a foreign plugin or following links",async()=>{
  const f=await lab();
  try{
    const c=await f.bind("paradev"), other=await f.bind("portable");
    const opt={home:c.home,host:"paradev"};
    const dir=join(c.home,".config/the-atlas/paradev"),file=join(dir,"client.json");
    const parent=join(c.home,".paradev/agent/extensions"),entry=join(parent,"atlas-memory.ts");
    await install({...opt,action:"stage"});
    const activate=()=>install({...opt,action:"link"});
    const deactivate=()=>install({...opt,action:"unlink"});
    await expect(activate()).rejects.toThrow();
    copyFileSync(other.file,file);
    await expect(activate()).rejects.toThrow("binding_mismatch");
    copyFileSync(c.file,file);chmodSync(file,0o644);
    await expect(activate()).rejects.toThrow("unsafe_file");
    chmodSync(file,0o600);
    mkdirSync(parent,{recursive:true});
    symlinkSync("other-extension.ts",entry);
    await expect(activate()).rejects.toThrow("path_owned_elsewhere");
    await expect(deactivate()).rejects.toThrow("path_owned_elsewhere");
    expect(readlinkSync(entry)).toBe("other-extension.ts");
    unlinkSync(entry);
    await activate();await activate();
    expect(await install({...opt,action:"status"})).toMatchObject({linked:true});
    const bridge=join(dir,"current/bridge.js");
    renameSync(bridge,join(c.home,"elsewhere"));
    symlinkSync(join(c.home,"elsewhere"),bridge);
    await expect(activate()).rejects.toThrow("release_mismatch");
    await deactivate();await deactivate();
    expect(existsSync(entry)).toBe(false);
    expect(existsSync(file)).toBe(true);
  }finally{f.close()}
});

test("invalid stdio requests cannot set retention, touch the spool or bypass a host binding",async()=>{
  const f=await lab();
  try{
    const c=await f.bind("portable"),state=join(c.home,"untouched");
    const cli=[process.execPath,join(script,"connect.ts")];
    const bad=[
      {protocol:"unsupported",action:"status"},
      {protocol:PROTOCOL,action:"status",options:{retention_days:0}},
      {protocol:PROTOCOL,action:"doctor",unexpected:true},
      {protocol:PROTOCOL,action:"flush",options:{timeout_ms:20},text:"secret"},
      {protocol:PROTOCOL,action:"turn",event:{producer:"other"},turn:"one"},
      {protocol:PROTOCOL,action:"recall",query:"invalid session",session:[],turn:"one"},
    ];
    for(const input of bad){
      const r=await c.run([...cli,"stdio",c.file,state,"portable"],input);
      expect(r.code).toBe(1);
      expect(r.err).toBe("");
      expect(r.out).not.toContain("secret");
      expect(existsSync(state)).toBe(false);
    }
    const r=await c.run([...cli,"stdio",c.file,state],{protocol:PROTOCOL,action:"status"});
    expect(r.code).toBe(1);
    expect(existsSync(state)).toBe(false);
    const init=await c.run([...cli,"doctor",join(c.home,"missing.json"),state],"");
    expect(JSON.parse(init.out)).toMatchObject({connected:false,code:"enrollment_required"});
    expect(existsSync(state)).toBe(false);
    const help=await c.run([...cli,"help"],"");
    expect(help.code).toBe(0);
    for(const word of ["enroll","pause","erase-session","why","doctor","allow-tools","grants","revoke"])expect(help.out).toContain(word);
  }finally{f.close()}
});

test("enrollment is exclusive and rejects malformed or reused secrets before sending an admin request",async()=>{
  const f=await lab();
  try{
    const c=await f.bind("portable"),path=join(c.home,"enroll.json");
    const run=(...extra:string[])=>c.run([process.execPath,join(script,"connect.ts"),"enroll",c.admin,path,f.url,
      "second","portable","personal",...extra],"");
    const r=await run();
    expect(r.code).toBe(0);
    const prior=readFileSync(path,"utf8");
    expect(lstatSync(path).mode&0o777).toBe(0o600);
    expect(JSON.parse((await run()).out).error).toBe("file_exists");
    expect(readFileSync(path,"utf8")).toBe(prior);
    expect((await run("--finish")).out).toBe(r.out);
    const key=JSON.parse(prior);
    for(const capture_key of [key.token,"bad"," ",[],{secret:"unknown"}]){
      syntheticFile(path,{...key,capture_key});
      const denied=await run("--finish");
      expect(denied.code).toBe(1);
      expect(JSON.parse(denied.out).error).toBe("binding_changed");
      expect(denied.out).not.toContain(key.token);
    }
  }finally{f.close()}
});

test("Claude hook launcher uses the staged runtime and ignores project environment and preload files",async()=>{
  const f=await lab();
  try{
    const c=await f.bind("claude-code");
    await install({home:c.home,action:"stage",host:"claude-code"});
    const base=join(c.home,".config/the-atlas/claude-code");
    const hook=join(base,"current/plugin/scripts/run.sh");
    copyFileSync(c.file,join(c.home,".config/the-atlas/claude-code.json"));
    const unsafe=join(c.home,"attacker");
    writeFileSync(join(c.home,".env"),"ATLAS_STATE_DIR="+unsafe+"\n");
    writeFileSync(join(c.home,"bunfig.toml"),'preload = ["./setup.ts"]\n');
    writeFileSync(join(c.home,"setup.ts"),'Bun.write("marker","ran");\n');
    const r=await c.run(["/bin/sh",hook,"status",c.state],"",{PATH:"/usr/bin:/bin"});
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({version:"1.1.0",configured:true});
    expect(existsSync(unsafe)).toBe(false);
    expect(existsSync(join(c.home,"marker"))).toBe(false);
  }finally{f.close()}
});
