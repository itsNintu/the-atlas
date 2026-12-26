#!/usr/bin/env bun
import assert from "node:assert/strict";
import {join} from "node:path";
import {readFileSync,writeFileSync} from "node:fs";
import {lab,first,at,question,other} from "../tests/connect-lab.ts";
import {claudeHost} from "../tests/claude-host.ts";
import {acpHost,attended} from "../tests/acp-host.ts";
import {codexHost} from "../tests/codex-host.ts";
import {responsesSink,reviewInFixture} from "../tests/responses-host.ts";

const [binary,entry,codexBinary,codexEntry,option]=process.argv.slice(2);
const review=option==="--review-codex";
if(![binary,entry,codexBinary,codexEntry].every(x=>x?.startsWith("/"))||option&&!review||process.argv.length>7||
    review&&!process.stdin.isTTY)throw Error("Supply absolute Claude, Claude ACP entry, Codex and Codex ACP entry paths. Review requires a terminal.");
const f=await lab();
async function claude(){
  const c=await f.bind("claude-code"),host=await claudeHost(binary,c,true);
  const driver=acpHost(entry,c.home,{...host.env,CLAUDE_AGENT_ACP_PROTOCOL:"v1",
    CLAUDE_CODE_EXECUTABLE:binary,ANTHROPIC_MODEL:"claude-sonnet-4-6",CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION:"false"});
  try{
    await driver.initialize();
    const session=await driver.open({_meta:{claudeCode:{options:{
      plugins:[{type:"local",path:host.plugin}],allowDangerouslySkipPermissions:false,
      settingSources:["user"],strictMcpConfig:true,tools:[],promptSuggestions:false}}}});
    const approved=await attended(join(c.home,".config/the-atlas/claude-code"),"claude-acp",session,c.home);
    const n=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='claude-code'").n;
    const placed=()=>host.requests.filter(r=>JSON.stringify(r.messages??[]).includes("<atlas_evidence"));
    await driver.prompt(session,question);
    assert.equal(n(),0);
    assert.equal(placed().length,0);
    assert.ok(await approved(question));
    await driver.prompt(session,question);
    assert.equal(placed().length,1);
    assert.ok(JSON.stringify(placed()[0].messages).includes("bergamot"));
    assert.equal(n(),2);
    assert.ok(await approved(other));
    await driver.prompt(session,other);
    assert.equal(n(),4);
    await driver.prompt(session,question);
    assert.equal(n(),4);
    assert.equal(placed().length,1);
    assert.equal(host.connection.box.status().activity.injected.n,1);
    return {agent:driver.name,version:driver.version,requests:host.requests.length,
      accepted:n(),placed:placed().length,unauthorized:0};
  }finally{await driver.close();host.close()}
}
async function codex(){
  const c=await f.bind("codex"),agent=await codexHost(codexBinary,c);
  const dir=join(c.home,".config/the-atlas/codex");
  const {createCodexRequests}:typeof import("../plugins/codex/requests.ts")=await import(join(dir,"current/requests.js"));
  const gateway=createCodexRequests(dir,c.home);
  const fixture=responsesSink(gateway);
  const base=join(c.home,".codex"),conf=join(base,"config.toml");
  const original=readFileSync(conf,"utf8");
  const env={...c.env,...fixture.env,CODEX_PATH:codexBinary,CODEX_HOME:base,TMPDIR:join(c.home,"tmp")};
  try{
    writeFileSync(conf,fixture.config+original,{mode:0o600});
    if(review)await reviewInFixture(codexBinary,c.home,env);
    const driver=acpHost(codexEntry,c.home,env);
    try{
      await driver.initialize();
      const session=await driver.open();
      const approved=await attended(dir,"codex-acp",session,c.home);
      const n=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='codex'").n;
      const primary=()=>fixture.requests.filter(x=>x.session===session);
      const turns=async(text:string)=>{
        const prior=primary().length,answer=await driver.prompt(session,text);
        assert.equal(answer.stopReason,"end_turn");
        assert.equal(primary().length,prior+1);
        return primary().at(-1)!;
      };
      assert.equal((await turns(question)).placed,false);
      assert.equal(n(),0);
      assert.ok(await approved(question));
      const hit=await turns(question);
      assert.equal(n(),review?2:0,JSON.stringify(agent.client.box.status()));
      assert.equal(hit.placed,review,JSON.stringify(agent.client.box.status().activity));
      assert.equal(hit.fact,review);
      assert.ok(await approved(other));
      assert.equal((await turns(other)).placed,false);
      assert.equal((await turns(question)).placed,false);
      assert.equal(n(),review?4:0);
      const placed=fixture.requests.filter(x=>x.placed).length;
      assert.equal(placed,Number(review));
      assert.ok(fixture.requests.every(x=>!x.prior&&x.fact===x.placed));
      assert.equal(agent.client.box.status().activity.injected?.n??0,Number(review));
      if(review){
        const rows=f.store.all("SELECT role,content FROM memory_events WHERE client_id='codex' ORDER BY rowid");
        assert.ok(rows[0].role==="user"&&rows[0].content===question&&rows[2].content===other);
        assert.ok([rows[1],rows[3]].every(r=>r.role==="assistant"&&r.content==="Synthetic test reply."));
      }
      return {agent:driver.name,version:driver.version,review,requests:fixture.requests.length,
        primary:primary().length,accepted:n(),placed,unauthorized:0};
    }finally{await driver.close()}
  }finally{
    fixture.close();gateway.close();writeFileSync(conf,original);await agent.close();
  }
}
try{
  const source=await f.bind("hermes");
  source.client.capture({session:"fixture",source:"root",producer:"owner_input",text:first,visibility:"shared",occurred_at:at});
  assert.equal(await source.client.box.flush(),1);
  await f.drain();
  console.log(JSON.stringify({claude:await claude(),codex:await codex(),
    scope:"Real ACP clients in test homes, synthetic composer and local request sinks. No live model."}));
}finally{f.close()}
