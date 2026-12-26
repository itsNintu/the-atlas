#!/usr/bin/env bun
// Real explicit MCP in an isolated Claude CLI. No plugin hook or owner ticket.
import assert from "node:assert/strict";
import {lab,first,question,at} from "../tests/connect-lab.ts";
import {claudeHost} from "../tests/claude-host.ts";
import {toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";

const f=await lab();
try{
  const a=await f.bind("hermes"),c=await f.bind("claude-code");
  a.client.capture({session:"source",source:"m",producer:"owner_input",text:first,occurred_at:at,visibility:"shared"});
  await a.client.box.flush();await f.drain();
  const h=await claudeHost(process.argv[2],c);
  try{
    const session=crypto.randomUUID();
    const toolNames=(body:any)=>body.tools?.map((t:any)=>t.name).filter((s:string)=>s.startsWith("mcp__atlas__")).sort()??[];
    const count=()=>f.store.one("SELECT COUNT(*) n FROM memory_recalls").n;
    const absent=await h.explicit(question,crypto.randomUUID());
    assert.equal(absent.length,1);
    assert.deepEqual(toolNames(absent[0]),[]);
    assert.equal(count(),0);
    toolsAccess(h.connection,session,c.home,true);
    const ok=await h.explicit(question,session);
    assert.deepEqual(toolNames(ok[0]),["mcp__atlas__graph","mcp__atlas__recall","mcp__atlas__status"]);
    assert.equal(ok.length,2);
    assert.ok(!JSON.stringify(ok[0]).includes("bergamot"));
    const last=ok[1].messages.at(-1).content;
    const result=last.find((x:any)=>x.type==="tool_result"&&x.tool_use_id==="toolu_synthetic_recall");
    assert.ok(result&&!result.is_error,"Expected one successful explicit MCP recall");
    assert.ok(JSON.stringify(result).includes("bergamot"));
    assert.ok(JSON.stringify(result).includes("<atlas_evidence"));
    assert.equal(count(),1);
    assert.equal(f.store.one("SELECT thread_id FROM memory_recalls").thread_id,c.client.box.thread(session));
    toolsAccess(h.connection,session,c.home,false);
    const off=await h.explicit(question,session,true);
    assert.equal(count(),1);
    assert.ok(off.length===1||off.length===2);
    if(off.length===2)assert.ok(off[1].messages.at(-1).content.some((x:any)=>x.type==="tool_result"&&x.is_error));
    const fresh=await h.explicit(question,crypto.randomUUID());
    assert.equal(fresh.length,1);
    assert.deepEqual(toolNames(fresh[0]),[]);
    assert.ok(!JSON.stringify(fresh).includes("bergamot"));
    assert.ok(!JSON.stringify(fresh).includes("<atlas_evidence"));
    assert.equal(count(),1);
    assert.equal(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='claude-code'").n,0);
    const local=(await c.client.doctor()).local;
    assert.equal(local.activity.manual_recall?.n,1);
    assert.equal(local.activity.injected,undefined);
    assert.equal(local.signal,"unseen");
    for(const key of [c.c.capture_key!,c.c.token])assert.ok(!JSON.stringify(h.requests).includes(key));
    console.log(JSON.stringify({requests:h.requests.length,explicit:count(),tools:toolNames(ok[0]),after_withdrawal:toolNames(off[0]),
      previous_tool_result_in_history:JSON.stringify(off[0]).includes("bergamot"),fresh_clear:true,captured:0,
      scope:"Installed Claude Code and staged local stdio MCP, disposable home and programmed loopback responses."}));
  }finally{h.close()}
}finally{f.close()}
