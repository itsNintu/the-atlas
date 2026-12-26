#!/usr/bin/env bun
// Local, deterministic, on-disk load and selection probe. No provider tokens,
// existing client data, background service or hosted endpoints are used.
import assert from "node:assert/strict";
import {dirname,join} from "node:path";
import {matrix,recallMatrix} from "../tests/recall-matrix.ts";
import {at,first,question,lab} from "../tests/connect-lab.ts";
import {install} from "./install-client.ts";
import {memoryTokens} from "../src/memory.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";

const since=(start:number)=>performance.now()-start;
const rounded=(v:number)=>Math.round(v*100)/100;
function percentiles(values:number[]){
  assert.ok(values.length);
  const sorted=values.slice().sort((a,b)=>a-b);
  const p=(q:number)=>rounded(sorted[Math.ceil(q*sorted.length)-1]!);
  return {n:values.length,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
}
const source={session:"example",source:"owner",text:first,occurred_at:at,producer:"owner_input" as const,visibility:"shared" as const};
async function cold(){
  const f=await lab();
  try{
    const a=await f.bind("hermes"),b=await f.bind("portable");
    assert.equal(a.client.capture(source),"captured");
    assert.equal(await a.client.box.flush(),1);
    await f.drain();
    const d=await b.client.packet({session:"tab",query:question,turn:"first"});
    assert.ok(d.context.includes("bergamot"));
  }finally{f.close()}
}

async function benchmark(){
  const {f,b,c,run}=await recallMatrix();
  const positive:number[]=[],negative:number[]=[],coldCli:number[]=[],coldServer:number[]=[],queued:number[]=[];
  const payload:number[]=[],budget=700;
  let relevant=0,correct=0,expected=0,selected=0,abstentions=0;
  const clock=performance.now();
  try{
    for(const item of matrix){
      const {selected:got,packet}=await run(item);
      assert.deepEqual(got.slice().sort(),item.want.slice().sort());
      if(item.want.length)relevant++;
      else if(!got.length)abstentions++;
      correct+=got.filter(x=>item.want.includes(x)).length;
      expected+=item.want.length;selected+=got.length;
      if(packet.tokens_used)payload.push(packet.tokens_used);
      assert.equal(memoryTokens(packet.context),packet.tokens_used);
      assert.ok(packet.tokens_used<=budget);
    }
    for(let i=0;i<6;i++)for(const item of matrix){
      const start=performance.now();
      const answer=await run(item);
      (item.want.length?positive:negative).push(since(start));
      assert.deepEqual(answer.selected.slice().sort(),item.want.slice().sort());
    }
    const base=join(c.home,".config/the-atlas/portable");
    await install({action:"stage",home:c.home,host:"portable"});
    const cli=[join(base,"bun"),join(base,"current/connect.js"),"stdio",c.file,c.state,"portable"];
    for(let i=0;i<32;i++){
      const start=performance.now();
      const r=await c.run(cli,{protocol:PROTOCOL,action:"recall",turn:"fresh"+i,session:"fixture",query:question});
      coldCli.push(since(start));
      assert.equal(r.code,0);
      assert.ok(JSON.parse(r.out).context.includes("bergamot"));
    }
    for(let i=0;i<10;i++){
      const start=performance.now();
      const r=await c.run([process.execPath,import.meta.path,"--fresh"],"",{
        PATH:dirname(process.execPath)+":/usr/bin:/bin",BUN_TMPDIR:c.home});
      coldServer.push(since(start));
      assert.equal(r.code,0);
    }
    const backlog=8192;
    const start=performance.now(),box=b.client.box;
    box.atomic(()=>{
      for(let n=0;n<backlog;n++)assert.equal(box.capture({...source,session:"tab"+n%32,source:"m"+n,
        visibility:"private",text:"Synthetic offline conversation line "+n+"."}),"captured");
    });
    const capturedMs=since(start);
    assert.equal(box.capture(source),"backpressure");
    const spool=box.status().spool;
    const before=f.store.one("SELECT COUNT(*) n FROM memory_events").n;
    f.setOnline(false);
    assert.equal(await box.flush(150),0);
    f.setOnline(true);
    box.db.run("UPDATE deliveries SET next_at=0");
    let durable=0,reopen=0,doctorMs=0;
    const flushStarted=performance.now();
    while(durable<backlog){
      const n=await box.flush(10000,256);
      assert.ok(n>0,"No forward progress");
      durable+=n;
      const start=performance.now();
      const client=new Client(b.c,b.state);
      reopen+=since(start);
      try{
        const a=performance.now();
        const r=await run(matrix[0]!,client);
        queued.push(since(a));
        assert.deepEqual(r.selected,["tea"]);
      }finally{client.close()}
    }
    const flushedMs=since(flushStarted);
    const end=f.store.one("SELECT COUNT(*) n FROM memory_events").n;
    const diagnose=performance.now();
    const status=await b.client.doctor();
    doctorMs=since(diagnose);
    const duplicate=durable-(end-before);
    assert.equal(status.remote?.active,backlog);
    assert.equal(status.local.spool.n,0);
    assert.equal(duplicate,0);
    assert.equal(box.capture({...source,session:"tab0",source:"m0",text:"Synthetic offline conversation line 0.",visibility:"private"}),"duplicate");
    const withdrawn=await f.call("POST","/v1/memory/grants",{principal_id:c.binding.principal_id,scope:"user:alex",actions:[]});
    assert.equal(withdrawn.status,200);
    assert.equal((await c.client.packet({session:"tab",query:question,turn:"revoked"})).count,0);
    const outage=performance.now();
    f.setOnline(false);
    const unavailable=await c.client.packet({session:"tab",query:question,turn:"offline"});
    const failMs=since(outage);
    assert.equal(unavailable.state,"failed");
    assert.equal(unavailable.context,"");
    console.log(JSON.stringify({
      bun:Bun.version,scope:"Local synthetic SQLite WAL + loopback, supplied assertions and one test-vector paraphrase. No live model.",
      selection:{cases:matrix.length,relevant,expected,correct,selected,abstentions,precision:correct/selected,recall:correct/expected,
        token_ceiling:budget,nonempty_tokens:percentiles(payload)},
      latency_ms:{fresh_process_boot_enroll_capture_digest_recall:coldServer.length&&percentiles(coldServer),
        installed_client_process:percentiles(coldCli),positive_with_confirmation:percentiles(positive),empty:percentiles(negative),
        positive_during_backlog:percentiles(queued),offline_503:rounded(failMs),doctor_full_backlog:rounded(doctorMs)},
      backlog:{initial:backlog,bytes:spool.bytes,conversations:32,capture_one_transaction_ms:rounded(capturedMs),accepted:durable,duplicate,
        pending_digestion:status.remote?.active,reopen_mean_ms:rounded(reopen/queued.length),flush_with_recall_ms:rounded(flushedMs)},
      check:"All packets compared to expected source IDs, exclusions, exact tokens, replay and revocation asserted",
      elapsed_ms:rounded(since(clock))
    },null,2));
  }finally{f.close()}
}

if(process.argv[2]==="--fresh")await cold();
else await benchmark();
