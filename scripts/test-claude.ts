#!/usr/bin/env bun
import assert from "node:assert/strict";
import {lab,first,question,at,other} from "../tests/connect-lab.ts";
import {claudeHost} from "../tests/claude-host.ts";
const f=await lab();
try{
  const a=await f.bind("hermes"),c=await f.bind("claude-code");
  a.client.capture({session:"one",source:"m",producer:"owner_input",text:first,occurred_at:at,visibility:"shared"});
  await a.client.box.flush();await f.drain();
  const h=await claudeHost(process.argv[2],c);
  try{
    const n=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='claude-code'").n;
    const one=await h.prompt(question,false);
    assert.equal(n(),0);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n,0);
    assert.ok(!JSON.stringify(one).includes("bergamot"));
    const signed=await h.prompt(question,true,true);
    assert.equal(n(),2,JSON.stringify(c.client.box.status()));
    assert.ok(JSON.stringify(signed.messages).includes("bergamot"),"missing delivery");
    assert.ok(!JSON.stringify(signed.system).includes("bergamot"));
    const after=await h.prompt(other,false,true);
    assert.equal(n(),2);
    const previousRetained=JSON.stringify(after.messages).includes("bergamot");
    assert.equal(previousRetained,false);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n,1);
    const rows=f.store.all("SELECT * FROM memory_events WHERE client_id='claude-code'");
    assert.deepEqual(rows.map(x=>x.content).sort(),[question,"Synthetic test reply."].sort());
    const offset=h.requests.length;
    const follow=await h.prompt(question,true,true,true);
    assert.equal(h.requests.length-offset,2);
    assert.ok(JSON.stringify(follow.messages).includes("tool_result"));
    assert.ok(JSON.stringify(follow.messages).includes("bergamot"),"Missing authorized evidence on final answer request");
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n,2);
    assert.equal(n(),4);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content LIKE '%excluded tool%' OR content LIKE '%atlas_evidence%'").n,0);
    const late=await h.prompt(other,false,true);
    assert.ok(!JSON.stringify(late.messages).includes("bergamot"));
    const launched=await h.launch(question);
    assert.ok(JSON.stringify(launched.messages).includes("bergamot"));
    assert.equal(n(),6);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n,3);
    assert.equal(c.client.box.status().activity.placed.n,4);
    assert.equal(c.client.box.status().activity.injected.n,3);
    assert.equal(c.client.box.status().activity.continuation.n,1);
    for(const policy of ["unconfigured","nested"] as const){
      const r=await h.launch(question,policy);
      assert.ok(!JSON.stringify(r).includes("atlas_evidence"));
      assert.equal(n(),6);
    }
    c.client.box.privacy("project",c.home,true);
    const paused=await h.launch(question);
    assert.ok(!JSON.stringify(paused).includes("atlas_evidence"));
    assert.equal(n(),6);
    c.client.box.privacy("project",c.home,false);
    f.setOnline(false);
    const outage=await h.launch(question);
    assert.ok(!JSON.stringify(outage).includes("atlas_evidence"));
    assert.equal(n(),6);
    assert.equal(c.client.box.status().outbox.pending,2);
    f.setOnline(true);
    c.client.box.db.run("UPDATE deliveries SET next_at=0");
    assert.equal(await c.client.box.flush(),2);
    assert.equal(n(),8);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n,3);
    console.log(JSON.stringify({revision:h.stage.revision,requests:h.requests.length,accepted:n(),unsigned_recalls:0,approved_injected:true,previousRetained,
      placed:4,injected:3,offline_recovered:2,without_memory:["unsigned","unconfigured","nested","paused","offline"],
      scope:"real Claude Code CLI -p, Read continuation and submit launcher, loopback sink and deterministic decisions"}));
  }finally{h.close()}
}finally{f.close()}
