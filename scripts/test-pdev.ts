#!/usr/bin/env bun
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {join} from "node:path";
import {lab,first,at,question,second,willow,other} from "../tests/connect-lab.ts";
import {pairedPdev} from "../tests/pdev-host.ts";
import {toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";
const binary=process.argv[2];
if(!binary?.startsWith("/"))throw Error("Supply absolute pdev path. Only disposable local homes are supported.");
const f=await lab();
try{
  const a=await f.bind("hermes"),p=await f.bind("paradev");
  const e={session:"test-session",source:"m1",text:first,producer:"owner_input" as const,visibility:"shared" as const,occurred_at:at};
  a.client.capture(e);await a.client.box.flush();await f.drain();
  const pair=await pairedPdev(binary,p);
  const {host,installed,stage,attest}=pair;
  let rpc=host.start();
  const sid=(id:any)=>String(id.sessionId);
  const n=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='paradev'").n;
  const input=(i:number)=>host.requests[i].messages;
  try{
    const init=await rpc.initialize();
    assert.equal(init.protocolVersion,2);
    const session=sid(await rpc.open());
    const dir=join(p.home,".config/the-atlas/paradev");
    const cli=(cmd:string)=>[join(dir,"bun"),"--no-env-file",join(dir,"current/connect.js"),cmd,
      join(dir,"client.json"),join(dir,"state")];
    const started=await p.run(cli("identify"),"");
    assert.equal(started.code,0);
    const {command,reference:code}=JSON.parse(started.out);
    assert.ok(command==="/atlas-session "+code&&/^[a-f0-9]{20}$/.test(code));
    await rpc.prompt(session,command);
    assert.equal(host.requests.length,0,"The local command must not call the model");
    await rpc.prompt(session,"Generated orchestration prompt.");
    assert.equal(host.requests.length,1);
    assert.ok(!JSON.stringify(host.requests).includes(code));
    const identified=await p.run([...cli("identify"),code],"");
    assert.equal(identified.code,0);
    const local=JSON.parse(identified.out);
    assert.ok(local.session===session&&local.project===host.cwd);
    assert.equal((await p.run([...cli("identify"),code],"")).code,1);
    assert.equal(n(),0);assert.equal(installed.box.status().activity.recall,undefined);
    const approved=await p.run(cli("attest"),
      {...local,text:question,turn:"a",visibility:"shared"});
    assert.equal(approved.code,0);
    assert.equal(JSON.parse(approved.out).accepted,true);
    await rpc.prompt(session,question);
    assert.equal(n(),2,JSON.stringify(installed.box.status()));
    assert.ok(input(1).some((m:any)=>m.role==="user" && JSON.stringify(m).includes("bergamot tea")));
    assert.ok(!input(1).some((m:any)=>m.role==="system" && JSON.stringify(m).includes("bergamot tea")));
    assert.equal(installed.box.status().activity.injected.n,1);
    assert.equal(await attest(session,question,"a"),false);
    await rpc.prompt(session,question);
    assert.equal(n(),2);
    assert.ok(!JSON.stringify(input(2)).includes("bergamot tea"),"evidence leaked to unsigned followup");
    assert.equal(await attest(session,other,"b"),true);
    await rpc.prompt(session,other);assert.equal(n(),4);
    assert.ok(!JSON.stringify(input(3)).includes("bergamot tea"));
    await rpc.close();rpc=host.start();await rpc.initialize();
    await rpc.open("resume",session);
    assert.equal(n(),4);
    assert.equal(await attest(session,second,"c"),true);
    await rpc.prompt(session,second);
    assert.equal(n(),6);
    await f.drain();
    assert.ok((await a.client.recall({session:"test-session",turn:"ask",query:willow})).context.includes("juniper"));
    const fork=sid(await rpc.open("fork",session));assert.notEqual(fork,session);
    assert.equal(await attest(session,question,"parent"),true);
    await rpc.prompt(fork,question);assert.equal(n(),6);
    assert.equal(await attest(fork,question,"a"),true);
    await rpc.prompt(fork,question);assert.equal(n(),8);
    installed.box.privacy("session",fork,true);
    assert.equal(await attest(fork,question,"b"),false);
    await rpc.prompt(fork,question);assert.equal(n(),8);
    const events=f.store.all("SELECT * FROM memory_events WHERE client_id='paradev'");
    assert.equal(events.filter(x=>x.role==="assistant").length,4);
    assert.ok(events.every(x=>!x.content.includes("atlas_evidence")&&!x.content.includes("orchestration")));
    // Changing privacy invalidates all outstanding tickets, even in another tab.
    await rpc.prompt(session,question);
    assert.equal(n(),8);assert.ok(!JSON.stringify(host.requests.at(-1)).includes("bergamot"));
    assert.equal(await attest(session,question,"cancel"),true);
    const barrier=host.hold(),turn=rpc.prompt(session,question);
    try{
      await Promise.race([barrier.started,turn.then(()=>{throw Error("missing provider request")})]);
      assert.ok(JSON.stringify(host.requests.at(-1).messages).includes("bergamot"));
      await rpc.cancel(session);
      const cancelled=await turn;
      assert.ok(!cancelled.arriving.some(x=>x.sessionUpdate==="agent_message_chunk"));
    }finally{barrier.release()}
    assert.equal(n(),9,"Interrupted user turn must remain durable without an invented assistant reply");
    const tab=host.start(),worktree=join(p.home,"worktree-two");
    mkdirSync(worktree,{mode:0o700});
    try{
      await tab.initialize();
      const otherSession=sid(await tab.open("new",undefined,worktree));
      assert.notEqual(otherSession,session);
      installed.box.privacy("project",worktree,true);
      assert.equal(await attest(otherSession,willow,"hidden","shared",worktree),false);
      await tab.prompt(otherSession,willow);
      assert.equal(n(),9);
      assert.ok(!JSON.stringify(host.requests.at(-1)).includes("juniper"));
      installed.box.privacy("project",worktree,false);
      assert.deepEqual(await Promise.all([attest(session,question,"parallel"),
        attest(otherSession,willow,"parallel","shared",worktree)]),[true,true]);
      await Promise.all([rpc.prompt(session,question),tab.prompt(otherSession,willow)]);
      // The parent legitimately includes the author's earlier palette turn.
      // Compare only the transient packets, independent of the host transcript.
      const requests=host.requests.slice(-2).map(r=>JSON.stringify(r.messages.filter(
        (m:any)=>JSON.stringify(m).includes("<atlas_evidence"))));
      assert.ok(requests.every(s=>s.split("<atlas_evidence").length===2));
      assert.equal(requests.filter(r=>r.includes("juniper")).length,1);
      assert.equal(requests.filter(r=>r.includes("bergamot")).length,1);
      assert.ok(requests.every(r=>r.includes("juniper")!==r.includes("bergamot")));
      assert.equal(n(),13);
      f.setOnline(false);
      assert.equal(await attest(otherSession,question,"defer","shared",worktree),true);
      await tab.prompt(otherSession,question);
      assert.equal(n(),13);
      assert.equal(installed.box.status().outbox.pending,2);
    }finally{await tab.close();f.setOnline(true)}
    installed.box.db.run("UPDATE deliveries SET next_at=0");
    assert.equal(await installed.box.flush(),2);
    assert.equal(n(),15);
    assert.equal(f.store.one("SELECT COUNT(DISTINCT event_id) n FROM memory_events WHERE client_id='paradev'").n,15);
    const why=question+" How do you know?";
    toolsAccess(installed,session,host.cwd,true);
    assert.equal(await attest(session,why,"denied"),true);
    host.review();
    const start=rpc.updates.length;
    await rpc.prompt(session,why);
    assert.ok(rpc.updates.slice(start).some(x=>x.request==="session/request_permission"&&!x.granted));
    assert.equal(installed.box.status().activity.reviewed,undefined);
    const afterDenial=n(), before=host.requests.length;
    assert.equal(afterDenial,16);
    assert.equal(await attest(session,why,"review"),true);
    host.review();
    rpc.allowReviewOnce(session);
    await rpc.prompt(session,why);
    assert.equal(rpc.updates.filter(x=>x.granted).length,1);
    assert.ok(host.requests[before].tools.some((t:any)=>t.function?.name==="atlas_review"));
    assert.equal(host.requests.length,before+2);
    const tool=host.requests.at(-1).messages.findLast((m:any)=>m.role==="tool"&&m.tool_call_id==="call_atlas");
    assert.ok(tool);
    assert.ok(JSON.stringify(tool).includes("hermes"));
    assert.ok(!JSON.stringify(tool).includes("bergamot"));
    const packets=host.requests.at(-1).messages.filter((m:any)=>JSON.stringify(m).includes("<atlas_evidence"));
    assert.equal(packets.length,1,"Answer request lost its authorized, transient packet after tool use");
    assert.ok(JSON.stringify(packets).includes("bergamot"));
    assert.equal(installed.box.status().activity.reviewed.n,1);
    assert.equal(n(),18);
    assert.ok(!JSON.stringify(host.requests).includes(code));
    assert.equal(f.store.one("SELECT count(*) n FROM memory_events WHERE instr(content,?)>0",code).n,0);
    toolsAccess(installed,session,host.cwd,false);
    console.log(JSON.stringify({host:init.info.version,protocol:init.protocolVersion,revision:stage.revision,requests:host.requests.length,
      accepted:n(),injected:installed.box.status().activity.injected.n,unauthorized:0,replays:0,
      tabs:2,cancelled:1,offline_recovered:2,source_review:1,session_lookup:1,scope:"real pdev ACP, local deterministic decisions and request sink"}));
  }finally{
    await rpc.close();await pair.close();
  }
}finally{f.close()}
