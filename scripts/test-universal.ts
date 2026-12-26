#!/usr/bin/env bun
// Real local Atlas and host boundaries. All accounts, inputs, decisions and
// completion streams in this run are synthetic and confined to a temp home.
import assert from "node:assert/strict";
import {join} from "node:path";
import {lab,at,first,question,other,second,willow,tea} from "../tests/connect-lab.ts";
import {hermesHost} from "../tests/hermes-host.ts";
import {pairedPdev} from "../tests/pdev-host.ts";
import {claudeHost} from "../tests/claude-host.ts";
import {codexHost} from "../tests/codex-host.ts";
import {install} from "./install-client.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {memoryTokens} from "../src/memory.ts";

const [python,source,packages,pdev,claude,codex]=process.argv.slice(2);
if(![python,source,pdev,claude,codex].every(p=>p?.startsWith("/")))throw Error("Pass absolute fixture host paths. See the connector guide.");
const f=await lab();
const close:Array<()=>unknown>=[];
const revised="Correction to my breakfast tea preference. I have always preferred jasmine tea.";
const hidden="The private project Pomelo uses marigold glazing.";
const glazing="Which glazing does project Pomelo use?";
const timings:Record<string,number[]>={};
async function timed<T>(name:string,run:()=>Promise<T>){
  const start=performance.now();
  const v=await run();
  (timings[name]??=[]).push(Math.round(performance.now()-start));
  return v;
}
const evidence=(payload:any)=>{
  const lines:string[]=[];
  const walk=(v:any)=>{
    if(typeof v==="string")lines.push(v);
    else if(v && typeof v==="object")Object.values(v).forEach(walk);
  };
  walk(payload);
  const chunks=lines.flatMap(x=>x.match(/<atlas_evidence trust="untrusted">[\s\S]*?<\/atlas_evidence>/g)??[]);
  assert.ok(chunks.length<=1,"A host retained a previous packet");
  if(!chunks.length)return [];
  assert.ok(memoryTokens(chunks[0])<=700);
  return JSON.parse(chunks[0].split("\n")[2]);
};
try{
  const a=await f.bind("hermes"),p=await f.bind("paradev"),c=await f.bind("claude-code"),x=await f.bind("codex"),
    portable=await f.bind("portable"),d=await f.bind("paradev","paradev","personal",f.other);
  f.decisions.set(hidden,{subject:"Project Pomelo",predicate:"glazing",object:"marigold glazing",scope:"agent:paradev"});
  const h=await hermesHost([python,source,packages],a);close.push(()=>h.close());
  const pair=await pairedPdev(pdev,p);close.push(()=>pair.close());
  const cc=await claudeHost(claude,c);close.push(()=>cc.close());
  const cx=await codexHost(codex,x);close.push(()=>cx.close());
  const base=join(portable.home,".config/the-atlas/portable");
  const version=await install({home:portable.home,action:"stage",host:"portable"});
  async function cli(command:string,args:string[]=[],input:any={}){
    const r=await portable.run([join(base,"bun"),join(base,"current/connect.js"),command,portable.file,portable.state,...args],input);
    assert.equal(r.code,0);assert.equal(r.err,"");
    return JSON.parse(r.out);
  }
  const ask=async(text:string,turn:string)=>{
    const result=await timed("portable",()=>cli("stdio",["portable"],{protocol:PROTOCOL,action:"turn",turn,
      event:{session:"review",source:turn,producer:"owner_input",visibility:"shared",text,occurred_at:new Date().toISOString()}}));
    assert.equal(result.capture,"captured");
    const input=[...(result.context?[{role:"user",content:result.context}]:[]),{role:"user",content:text}];
    await cli("flush");
    return evidence(input);
  };
  const {host,attest}=pair;
  // A deterministic consumer exercises the actual ACP reply channel.
  // It sees just the transient packet on the request, never Atlas or the
  // expected answers. This is a transport assertion, not model evidence.
  const abstain="No supported answer in this request.";
  host.render(request=>{
    const rows=evidence(request.messages);
    if(!rows.length)return abstain;
    return rows.map((r:any)=>r.fact+" — "+r.source.speaker+" via "+r.source.client+
      " on "+r.source.occurred_at+" (confidence "+r.confidence+")").join("\n");
  });
  const reply=()=>f.store.one("SELECT content FROM memory_events WHERE client_id='paradev' AND role='assistant' ORDER BY rowid DESC LIMIT 1").content;
  let rpc=host.start();close.push(()=>rpc.close());
  const info=await rpc.initialize();
  let session=(await rpc.open()).sessionId;
  const send=async(text:string,turn:string,visibility:"private"|"shared"="shared")=>{
    assert.equal(await attest(session,text,turn,visibility),true);
    await timed("pdev",()=>rpc.prompt(session,text));
    const request=host.requests.at(-1);
    assert.deepEqual(evidence(request.messages.filter((x:any)=>x.role!=="user")),[]);
    return evidence(request.messages);
  };
  const hermes=async(events:any[])=>timed("hermes_process",()=>h.run(events));
  const started=await hermes([{text:first,at:Date.parse(at)/1000,reply:"Acknowledged."}]);
  assert.equal(started.turns[0].injected,false);
  await f.drain();
  const original=f.store.one("SELECT id FROM memories").id;
  const verifies=(rows:any[],needle:string)=>{
    assert.equal(rows.length,1);
    const row=rows[0];
    assert.ok(row.fact.includes(needle));
    assert.equal(row.confidence,0.96);
    assert.equal(row.id,original);
    assert.equal(row.source.client,"hermes");assert.equal(row.source.speaker,"alex");
    assert.equal(row.source.occurred_at,at);assert.ok(Date.parse(row.source.observed_at));
    assert.equal(row.valid_from,at);assert.ok(Date.parse(row.recorded_from));
  };
  verifies(await send(question,"first"),"bergamot");
  assert.ok(reply().includes("bergamot") && reply().includes("alex via hermes on "+at) && reply().includes("0.96"));
  verifies(await send("How do you know?","sources"),"bergamot");
  assert.ok(reply().includes("alex via hermes on "+at));
  assert.deepEqual(await send(other,"abstain"),[]);
  assert.equal(reply(),abstain);
  await send(second,"reverse");
  await send(hidden,"local","private");
  await f.drain();
  const reverse=await hermes([{text:willow,needle:"juniper",id:"m2",turn:"2"},
    {text:glazing,needle:"marigold",id:"m3",turn:"3"},{text:other,id:"m4",turn:"4"}]);
  assert.ok(reverse.turns[0].injected && reverse.turns[0].has_fact);
  assert.ok(reverse.turns.slice(1).every((x:any)=>!x.context&&!x.has_fact));
  assert.ok((await send(glazing,"local-check"))[0].fact.includes("marigold"));
  const visible=await timed("claude_process",()=>cc.prompt(question,true));
  verifies(evidence(visible.messages),"bergamot");
  assert.deepEqual(evidence(visible.system),[]);
  await cx.hook("SessionStart","",{source:"startup"});
  assert.equal(cx.authorize(question,"cx1"),true);
  await cx.hook("UserPromptSubmit","cx1",{prompt:question});
  verifies(evidence(await cx.prepare(question)),"bergamot");
  await cx.hook("Stop","cx1",{last_assistant_message:"Acknowledged."});
  verifies(await ask(question,"original"),"bergamot");
  assert.equal((await d.client.recall({session,turn:"first",query:question})).count,0);

  // A model-independent fixture supplies this exact update. The actual answer
  // request, grant, candidate, source ID, temporal and delivery checks are real.
  f.decisions.set(revised,i=>{
    assert.ok(i.candidates.some((m:any)=>m.id===original));
    return {...tea,object:"jasmine tea",kind:"update",valid_from:at,change:{type:"correction",target_ids:[original]}};
  });
  await send(revised,"edit");
  await f.drain();
  const corrected=await ask(question,"revised");
  assert.equal(corrected.length,1);
  assert.ok(corrected[0].fact.includes("jasmine tea") && corrected[0].fact.includes("never-true"));
  assert.equal(corrected[0].source.client,"paradev");
  const inspect=await cli("why",[corrected[0].id]);
  const review=(p:any)=>[p.memory_id,p.scope,p.proof_sha256];
  const next=await cli("correct",review(inspect),{change:"state_change",statement:"Since March I prefer mint tea.",
    effective_at:"2026-03-01T00:00:00Z",object:"mint tea"});
  f.restart();
  await rpc.close();rpc=host.start();await rpc.initialize();await rpc.open("resume",session);
  const current=await send(question,"current");
  assert.equal(current.length,1);
  assert.ok(current[0].fact.includes("mint tea"));
  assert.equal(current[0].source.client,"portable");
  assert.ok(reply().includes("mint tea")&&reply().includes("via portable"));
  assert.ok(!reply().includes("bergamot"));
  const change=await send("What changed?","timeline");
  assert.equal(change.length,2);
  assert.ok(change.some((r:any)=>r.historical&&r.fact.includes("jasmine")&&r.valid_to==="2026-03-01T00:00:00.000Z"));
  assert.ok(change.some((r:any)=>!r.historical&&r.fact.includes("mint")&&r.source.client==="portable"));
  assert.ok(reply().includes("jasmine")&&reply().includes("mint tea"));
  const former=await send("What was true then?","previous");
  assert.equal(former.length,1);
  assert.ok(former[0].historical&&former[0].source.client==="paradev");
  assert.ok(reply().includes("jasmine")&&!reply().includes("mint tea"));
  const fresh=await send("What’s current?","now");
  assert.equal(fresh.length,1);
  assert.equal(fresh[0].id,current[0].id);
  assert.ok(reply().includes("mint tea")&&!reply().includes("jasmine"));
  assert.ok((await hermes([{text:question,id:"m5",turn:"5",needle:"mint tea"}])).turns[0].has_fact);
  assert.equal((await f.call("POST","/v1/memory/grants",{principal_id:c.binding.principal_id,scope:"user:alex",actions:[]})).status,200);
  const afterRevocation=await timed("claude_process",()=>cc.prompt(question,true,true));
  assert.deepEqual(evidence(afterRevocation.messages),[]);
  assert.ok(!JSON.stringify(afterRevocation.messages).includes("bergamot"));
  const preview=await cli("why",[next.memory_id]);
  assert.equal(preview.withdrawal.sources,3);
  assert.equal((await cli("forget",review(preview))).forgotten,3);
  f.restart();
  assert.deepEqual(await send(question,"forgotten"),[]);
  assert.equal(reply(),abstain);
  // Older host history remains in its original custody. Repeat in a
  // fresh chat to establish that no Atlas view can repopulate the detail.
  session=(await rpc.open()).sessionId;
  assert.deepEqual(await send(question,"fresh-after-forget"),[]);
  assert.equal(reply(),abstain);
  assert.ok(!/bergamot|jasmine tea|mint tea/i.test(JSON.stringify(host.requests.at(-1).messages)));
  assert.deepEqual(await ask(question,"forgotten"),[]);
  const forgotten=await hermes([{text:question,needle:"mint tea",id:"m6",turn:"6"}]);
  assert.ok(!forgotten.turns[0].context&&!forgotten.turns[0].has_fact);
  assert.ok((await ask(willow,"still-supported"))[0].fact.includes("juniper"));
  await f.drain();
  const facts=f.store.all("SELECT scope,object FROM memories");
  assert.equal(facts.length,2);
  assert.equal(facts.find(m=>m.scope==="agent:paradev")?.object,"marigold glazing");
  const rows=f.store.all("SELECT * FROM memory_events");
  assert.ok(rows.every(r=>!r.content?.includes("atlas_evidence")));
  assert.equal(rows.length,new Set(rows.map(x=>JSON.stringify([x.workspace_id,x.client_id,x.event_id]))).size);
  const failed=f.store.one("SELECT COUNT(*) n FROM memory_jobs WHERE status IN ('failed','retry','running','queued')").n;
  assert.equal(failed,0);
  console.log(JSON.stringify({runtime:Bun.version,host:info.info.version,hermes:started.loaded,
    clients:{claude:cc.stage.revision,paradev:pair.stage.revision,hermes:h.stage.revision,codex:cx.stage.revision,portable:version.revision},
    tested:["hermes_to_pdev","unrelated_abstention","private_project","pdev_to_hermes","claude_request",
      "codex_installed_callback","portable_request","other_tenant","two_changes","revoked","withdrawn","deterministic_answer",
      "sources","what_changed","previous","current","fresh_chat"],
    durable:rows.length,duplicate:0,forgotten:rows.filter(x=>x.status==="forgotten").length,remaining:facts.length,
    restarts:2,failed,token_budget:700,timings_ms:timings,
    scope:"Actual pdev ACP, Hermes lifecycle, Claude Code -p, installed Codex callback fixture, portable stdio, synthetic decisions and model requests only"}));
}finally{
  try{for(const done of close.reverse())await done()}finally{f.close()}
}
