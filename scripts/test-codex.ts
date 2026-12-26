#!/usr/bin/env bun
import assert from "node:assert/strict";
import {lab,at,question,first} from "../tests/connect-lab.ts";
import {codexHost} from "../tests/codex-host.ts";
const f=await lab();
try{
  const a=await f.bind("hermes"),c=await f.bind("codex");
  a.client.capture({session:"one",source:"m",producer:"owner_input",text:first,occurred_at:at,visibility:"shared"});
  await a.client.box.flush();await f.drain();
  const h=await codexHost(process.argv[2],c);
  try{
    const n=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='codex'").n;
    await h.hook("SessionStart","",{source:"startup"});
    await h.hook("UserPromptSubmit","unsigned",{prompt:question});
    assert.ok(!JSON.stringify(await h.prepare(question)).includes("bergamot"));
    assert.equal(n(),0);
    assert.equal(h.authorize(question,"one"),true);
    await h.hook("UserPromptSubmit","one",{prompt:question,agent_id:"child"});
    await h.hook("UserPromptSubmit","one",{prompt:question},{ATLAS_CAPTURE_HOST:"paradev"});
    assert.deepEqual(h.client.box.status().outbox,{});
    await h.hook("UserPromptSubmit","one",{prompt:question});
    await h.hook("UserPromptSubmit","one",{prompt:question});
    assert.ok(!JSON.stringify(await h.prepare("wrong prompt")).includes("bergamot"));
    const data=await h.prepare(question);
    assert.ok(data.input[0]!.content[0]!.text.includes("bergamot"));
    assert.equal(data.input[0]!.role,"user");
    assert.ok(!JSON.stringify(await h.prepare(question)).includes("bergamot"));
    await h.hook("Stop","one",{last_assistant_message:"Synthetic test reply."});
    await h.hook("Stop","one",{last_assistant_message:"duplicate"});
    assert.equal(n(),2,JSON.stringify(h.client.box.status()));
    assert.equal(h.authorize(question,"two"),true);
    await h.hook("UserPromptSubmit","two",{prompt:question});
    await h.hook("Interrupt","two");
    await h.hook("Stop","two",{last_assistant_message:"Late reply."});
    assert.equal(n(),3);
    assert.ok(!JSON.stringify(await h.prepare(question)).includes("bergamot"));
    await h.hook("SessionEnd","two");
    console.log(JSON.stringify({revision:h.stage.revision,accepted:n(),injected:1,unauthorized:0,
      scope:"real CLI local marketplace install/list/remove, directly invoked installed callbacks, local request fixture, hook trust untouched"}));
  }finally{await h.close()}
}finally{f.close()}
