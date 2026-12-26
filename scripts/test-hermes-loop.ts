#!/usr/bin/env bun
// Real conversation loop with a synthetic HTTP sink. No inference provider.
import assert from "node:assert/strict";
import {join} from "node:path";
import {lab,second,willow,at} from "../tests/connect-lab.ts";
import {hermesHost} from "../tests/hermes-host.ts";
import {hermesResponder} from "../tests/hermes-responder.ts";

const f=await lab();
try{
  const a=await f.bind("hermes"),p=await f.bind("paradev");
  const h=await hermesHost(process.argv.slice(2),a);
  const sampleFile=join(a.home,"example.txt");
  const {calls,sink}=hermesResponder(sampleFile);
  try{
    await Bun.write(sampleFile,"Synthetic excluded tool output.");
    p.client.capture({session:"two",source:"u",producer:"owner_input",text:second,occurred_at:at,visibility:"shared"});
    await p.client.box.flush();await f.drain();
    const sample={op:"conversation",session:"real-turn",text:willow,id:"fixture",origin:sink.url.origin};
    await h.run([sample,{...sample,no_ingress:true,id:"unsigned"}]);
    const accepted=f.store.all("SELECT role,content FROM memory_events WHERE client_id='hermes' ORDER BY accepted_at");
    const summary=calls.map(b=>({roles:b.messages.map((m:any)=>m.role),question:JSON.stringify(b.messages.at(-1)).includes(willow),
      packet:JSON.stringify(b).includes("atlas_evidence"),turn:JSON.stringify(b.messages.at(-1)).includes("juniper"),
      tools:b.tools?.length||0}));
    assert.equal(calls.length,3,JSON.stringify(summary));
    assert.equal(JSON.stringify(calls[0].messages.at(-1)).includes("juniper"),true,JSON.stringify(h.client.box.status()));
    assert.equal(JSON.stringify(calls[1].messages.at(-1)).includes("Synthetic excluded tool output."),true,JSON.stringify(summary));
    assert.equal(JSON.stringify(calls[1].messages).includes("juniper"),true,JSON.stringify(summary));
    assert.equal(JSON.stringify(calls[2]).includes("juniper"),false);
    assert.equal(JSON.stringify(calls[2]).includes("atlas_evidence"),false);
    assert.equal(h.client.box.status().activity.injected?.n,1);
    assert.equal(h.client.box.status().activity.continuation?.n,1);
    assert.deepEqual(accepted.map(x=>x.content).sort(),[willow,"Synthetic loopback answer."].sort());
    console.log(JSON.stringify({requests:calls.length,accepted:accepted.length,approved_injected:true,unapproved_injected:false,
      scope:"Installed Hermes AIAgent conversation loop and read_file, disposable profile, loopback response fixture"}));
  }finally{sink.stop(true);await h.close()}
}finally{f.close()}
