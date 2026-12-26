import {expect,test} from "bun:test";
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,unlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {clientFiles,companionFiles,packClients,packCompanion} from "../scripts/pack-clients.ts";

async function fixture(home:string,kind:"connect"|"companion") {
  const companion=kind==="companion";
  const files=companion?companionFiles:clientFiles,pack=companion?packCompanion:packClients;
  const name=companion?"atlas-companion":"hermes";
  const repository=join(home,"checkout"),dest=join(home,"extracted"),file=join(home,"kit.tar.gz");
  const env={HOME:home,PATH:process.env.PATH!,HERMES_HOME:join(home,"hermes"),
    XDG_CONFIG_HOME:join(home,".config"),GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",BUN_CONFIG_NO_INSTALL:"1"};
  const git=(...args:string[])=>{
    const p=Bun.spawnSync(["git","-c","user.name=Fixture","-c","user.email=fixture@example.invalid",...args],
      {cwd:repository,env,stdin:"ignore",stderr:"pipe",stdout:"pipe"});
    expect(p.exitCode).toBe(0);
    return p.stdout.toString().trim();
  };
  for(const path of [...files,"package.json"]){
    mkdirSync(dirname(join(repository,path)),{recursive:true,mode:0o700});
    copyFileSync(join(import.meta.dir,"..",path),join(repository,path));
  }
  for(const extra of ["plugins/"+name+"/unrelated.py","plugins/"+name+"/credentials.json",".env","settings.json","outbox.sqlite"])
    writeFileSync(join(repository,extra),"synthetic-unlisted-record");
  git("init","-q");
  const snapshot=()=>{git("add","-A");git("commit","-qm","synthetic test source")};
  snapshot();
  const revision=git("rev-parse","HEAD");
  writeFileSync(join(repository,companion?"plugins/atlas-companion/client.ts":"scripts/install-client.ts"),"UNCOMMITTED_SOURCE");
  const result=await pack(file,repository);
  expect(result.revision).toBe(revision);
  expect(result.files).toBe(files.length+3);
  expect(statSync(file).mode&0o777).toBe(0o600);
  expect(await pack(join(home,"copy.tar.gz"),repository)).toEqual(result);
  await expect(pack(file,repository)).rejects.toThrow();
  const data=readFileSync(file);
  const archive=new Bun.Archive(data);
  for(const entry of (await archive.files()).values()){
    const body=await entry.text();
    expect(body).not.toContain("synthetic-unlisted-record");
    expect(body).not.toContain("UNCOMMITTED_SOURCE");
  }
  mkdirSync(dest,{mode:0o700});
  await archive.extract(dest);
  const kit=join(dest,"atlas-"+kind+"-v1");
  expect(readFileSync(join(kit,"REVISION"),"utf8").trim()).toBe(revision);
  return {repository,kit,env,snapshot};
}

test("offline client kit is scoped, reproducible, exclusive and stages each host from a clean private home",async()=>{
  const home=mkdtempSync(join(tmpdir(),"atlas-kit-"));
  try{
    const {repository,kit,env,snapshot}=await fixture(home,"connect");
    const run=(...args:string[])=>{
      const p=Bun.spawnSync([process.execPath,"--no-env-file",...args],
        {cwd:kit,env,stdin:"ignore",stdout:"pipe",stderr:"pipe"});
      expect(p.exitCode).toBe(0);
      return p.stdout.toString();
    };
    expect(run("run","connect","help")).toContain("atlas-connect-v1");
    for(const host of ["hermes","paradev","claude-code","codex","portable"]){
      const stage=JSON.parse(run("run","install:client","stage",host));
      const status=JSON.parse(run("run","install:client","status",host));
      expect(status).toMatchObject({host,revision:stage.revision,linked:false,selected:true});
      // An operator can invoke the exact same installer from a different directory.
      const outside=Bun.spawnSync([process.execPath,"--no-env-file",join(kit,"scripts/install-client.ts"),"stage",host],
        {cwd:home,env,stdin:"ignore",stdout:"pipe",stderr:"pipe"});
      expect(outside.exitCode).toBe(0);
      expect(JSON.parse(outside.stdout.toString())).toMatchObject({revision:stage.revision,previous:stage.revision,selected:true});
    }
    const smoke=JSON.parse(run(join(import.meta.dir,"../scripts/smoke-connect.ts"),"--client-root",kit));
    expect(smoke).toMatchObject({ok:true,checks:expect.arrayContaining(["enroll","durable","dedup","delete","revoke"])});
    expect(existsSync(join(kit,"node_modules"))).toBe(false);
    expect(existsSync(join(kit,"src"))).toBe(false);
    expect(existsSync(join(home,".paradev","agent","extensions","atlas-memory.ts"))).toBe(false);
    expect(existsSync(join(env.HERMES_HOME,"plugins","atlas-memory"))).toBe(false);
    const source=join(repository,"plugins/hermes/bridge.ts");
    unlinkSync(source);
    snapshot();
    const bad=join(home,"bad.tar.gz");
    await expect(packClients(bad,repository)).rejects.toThrow("invalid_client_sources");
    symlinkSync("credentials.json",source);
    snapshot();
    await expect(packClients(bad,repository)).rejects.toThrow("invalid_client_sources");
    expect(existsSync(bad)).toBe(false);
  }finally{rmSync(home,{recursive:true,force:true})}
},30000);

test.skipIf(process.platform==="win32")("the companion kit runs both hosts and stdio from a clean home without installed packages",async()=>{
  const home=mkdtempSync(join(tmpdir(),"atlas companion kit "));
  try {
    const {repository,kit,env,snapshot}=await fixture(home,"companion");
    for(const [,link] of readFileSync(join(kit,"README.md"),"utf8").matchAll(/\]\(([^#)]+)/g))
      expect(existsSync(join(kit,link)),link).toBe(true);
    const run=(argv:string[],cwd=kit)=>{
      const p=Bun.spawnSync(argv,{cwd,env,stdin:"ignore",stdout:"pipe",stderr:"pipe",timeout:35_000});
      expect(p.exitCode).toBe(0);
      expect(p.stderr.length).toBe(0);
      return p.stdout.toString().trim();
    };
    const bun=[process.execPath,"--no-env-file","--no-install"];
    expect(run([...bun,"run","--silent","cli","help"])).toStartWith("companion-stdio ");
    expect(run([...bun,"-e",`
      import {openMessageLoop} from "./plugins/atlas-companion/message-loop.ts";
      import {reviewCompanionDraft} from "./plugins/atlas-companion/review.ts";
      console.log(typeof openMessageLoop,reviewCompanionDraft("I’ll remember you forever.").status);`])).toBe("function review");
    expect(run(["python3","-I","-S","-B","-c",`
import sys
sys.path.insert(0, "plugins/atlas-companion")
from message_loop import MessageLoop
from atlas_review import review_companion_draft
print(MessageLoop.__name__, review_companion_draft("I’ll remember you forever.").status)`])).toBe("MessageLoop review");
    const trial=join(import.meta.dir,"../scripts/test-companion-cloud.ts");
    const report=JSON.parse(run([...bun,trial,"--client-root",kit],home));
    expect(report).toMatchObject({ok:true,checks:expect.arrayContaining([
      "typescript","typescript_loop","python","python_loop","owner_stdio","shared_stdio","edit","forget","withdrawn_assertion",
      "typescript_support","python_support","support_override","typescript_task","python_task","task_capture",
      "review_controls","quoted_pitch","unavailable_sketch",
      "support_isolation","speaker_change",
      "assigned_lines","scripted_request","scripted_withdrawal","scripted_request_edit","scripted_withdrawal_edit",
      "support_reprocess","withdrawn_support","removed_support",
      "typescript_incident","python_incident","typescript_reasons","python_reasons","paired_edits","paired_deletions"
    ])});
    for(const path of ["node_modules","src/server.ts","src/cli.ts","plugins/atlas-memory","data"])
      expect(existsSync(join(kit,path))).toBe(false);
    const source=join(repository,"plugins/atlas-companion/client.ts");
    unlinkSync(source);
    symlinkSync("credentials.json",source);
    snapshot();
    await expect(packCompanion(join(home,"bad.tar.gz"),repository)).rejects.toThrow("invalid_client_sources");
  } finally {rmSync(home,{recursive:true,force:true})}
},45_000);

// Give each broken kit an isolated home and a full rehearsal timeout.
// A missing loop can leave the low-level client usable. A stale one may
// change the guidance or even capture a withheld exchange without a receipt.
for(const [file,stage,old,replacement] of [
  ["message-loop.ts","typescript_loop"],
  ["message_loop.py","python"],
  ["message_loop.py","task_capture","if packet.history_withheld:",
    "if packet.history_withheld:\n                turn.after_turn(delivered)"],
  ["atlas_companion.py","python_support","Suggest one optional five-minute task","Offer several tasks"],
  ["atlas_companion.py","python_reasons","quote the complete user statement","paraphrase the last line"],
  ["client.ts","typescript_incident","recount the incident with its specific detail","make up an incident"],
] as const) {
  test.skipIf(process.platform==="win32")("the cloud rehearsal rejects a broken companion kit at "+stage,async()=>{
    const home=mkdtempSync(join(tmpdir(),"atlas broken kit "));
    try {
      const {kit,env}=await fixture(home,"companion");
      const path=join(kit,"plugins/atlas-companion",file);
      if(old) {
        const original=readFileSync(path,"utf8");
        expect(original).toContain(old);
        writeFileSync(path,original.replace(old,replacement));
      } else unlinkSync(path);
      const trial=join(import.meta.dir,"../scripts/test-companion-cloud.ts");
      const p=Bun.spawnSync([process.execPath,"--no-env-file","--no-install",trial,"--client-root",kit],
        {cwd:home,env,stdin:"ignore",stdout:"pipe",stderr:"pipe",timeout:35_000});
      expect(p.exitCode).toBe(1);
      expect(p.stdout.length).toBe(0);
      expect(JSON.parse(p.stderr.toString())).toEqual({ok:false,stage});
    } finally {rmSync(home,{recursive:true,force:true})}
  },45_000);
}
