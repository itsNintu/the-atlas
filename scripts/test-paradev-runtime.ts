#!/usr/bin/env bun
// Optional integration with a separately supplied, trusted Paradev checkout.
// Bundle that checkout's public ACP adapter surface only, under a throwaway
// home. No change to the source tree, desktop account or live host service.
import assert from "node:assert/strict";
import {isAbsolute,join} from "node:path";
import {lab,first,at,question,second,willow} from "../tests/connect-lab.ts";
import {pairedPdev} from "../tests/pdev-host.ts";

const [root,binary,zod,marked]=process.argv.slice(2);
if(!root||!binary||process.argv.length>6||process.argv.length===5||
   !process.argv.slice(2).every(isAbsolute))
  throw Error("Provide a trusted Paradev checkout and pdev binary. Offline checkouts can also supply the zod and marked ESM entry paths.");
async function runtime(dir:string){
  const aliases:Record<string,string>={
    "@superset/chat/protocol":join(root,"packages/chat/src/protocol/index.ts"),
    "@superset/chat/core":join(root,"packages/chat/src/core/index.ts"),
    "@superset/shared/workspace-attachments":join(root,"packages/shared/src/workspace-attachments.ts"),
  };
  if(zod&&marked)Object.assign(aliases,{zod,marked});
  const build=await Bun.build({entrypoints:[join(root,"packages/chat-runtime/src/harness/acp/index.ts")],
    target:"bun",throw:false,plugins:[{name:"approved-local-sources",setup(b){
      b.onResolve({filter:/^(?:@superset\/|zod$|marked$)/},a=>aliases[a.path]?{path:aliases[a.path]}:undefined);
    }}]});
  assert.ok(build.success&&build.outputs.length===1,"Check the source version and its installed dependencies");
  const script=join(dir,"runtime.mjs");
  await Bun.write(script,build.outputs[0]!);
  return (await import(script)).AcpAdapter;
}

const f=await lab();
try{
  const Adapter=await runtime(f.dir),dev=await f.bind("paradev"),h=await f.bind("hermes");
  h.client.capture({producer:"owner_input",session:"origin",source:"initial",occurred_at:at,visibility:"shared",text:first});
  await h.client.box.flush();await f.drain();
  const p=await pairedPdev(binary,dev),{host,installed}=p;
  const rootDir=join(dev.home,".config/the-atlas/paradev");
  const cli=(cmd:string,args:string[]=[],body:any="")=>dev.run([join(rootDir,"bun"),"--no-env-file",
    join(rootDir,"current/connect.js"),cmd,join(rootDir,"client.json"),join(rootDir,"state"),...args],body);
  const messageCount=()=>f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='paradev'").n;
  host.render(req=>JSON.stringify(req.messages).includes("bergamot")?"Fixture received the tea source.":"No supplied tea source.");
  async function open(resume?:string){
    const events:any[]=[];
    const adapter=new Adapter({command:binary,args:["acp"],env:host.env,cwd:host.cwd,
      clientApprovalModes:true,protocolVersion:2,forkAtMessage:true});
    const stream=adapter.start({cwd:host.cwd,...resume?{resume:{harnessSessionId:resume}}:{}});
    const reader=(async()=>{for await(const e of stream)events.push(e)})();
    const close=async()=>{await adapter.dispose();await reader};
    const until=async(fn:()=>boolean,stage:string)=>{
      const end=Date.now()+12000;
      while(!fn()){
        if(Date.now()>end||events.some(e=>e.session?.status==="dead"))throw Error("ACP runtime failed during "+stage);
        await Bun.sleep(10);
      }
    };
    try{
      await until(()=>events.some(x=>x.session?.harnessSessionId),"start");
      const session=events.find(x=>x.session?.harnessSessionId).session.harnessSessionId;
      assert.ok(!resume||session===resume,"Resume changed the native ID");
      const prompt=async(text:string)=>{
        const offset=events.length;
        adapter.prompt([{type:"text",text}]);
        await until(()=>{
          const delivered=events.slice(offset);
          return delivered.some(x=>x.turn?.status==="completed")&&delivered.some(x=>x.session?.status==="idle");
        },"turn");
        return events.slice(offset).map(e=>e.item).filter(Boolean);
      };
      return {session,prompt,events,close};
    }catch(e){await close();throw e}
  }
  let pipe;
  try{
    pipe=await open();
    const start=await cli("identify");
    assert.equal(start.code,0,"A terminal can start a local session lookup");
    const {command,reference}=JSON.parse(start.out);
    assert.ok(/^\/atlas-session [a-f0-9]{20}$/.test(command));
    const result=await pipe.prompt(command);
    assert.equal(host.requests.length,0);
    assert.ok(!JSON.stringify(result).includes(pipe.session)&&!JSON.stringify(result).includes(host.cwd));
    const located=await cli("identify",[reference]);
    assert.equal(located.code,0);
    const local=JSON.parse(located.out);
    assert.ok(local.session===pipe.session&&local.project===host.cwd);
    assert.equal((await cli("identify",[reference])).code,1);
    const menu=pipe.events.find(e=>e.session?.availableCommands)?.session.availableCommands??[];
    const listed=menu.some((v:any)=>v.name==="atlas-session");
    const silent=await pipe.prompt(question);
    assert.ok(silent.some(x=>x.kind==="agent_message"&&x.text==="No supplied tea source."));
    assert.equal(messageCount(),0);assert.equal(installed.box.status().activity.recall,undefined);
    const approval=await cli("attest",[],{...local,turn:"owner-1",text:question,visibility:"shared"});
    assert.ok(approval.code===0&&JSON.parse(approval.out).accepted===true);
    const answer=await pipe.prompt(question);
    assert.ok(answer.some(x=>x.kind==="agent_message"&&x.text==="Fixture received the tea source."));
    assert.equal(messageCount(),2);
    assert.equal(installed.box.status().activity.injected.n,1);
    const id=pipe.session;
    await pipe.close();pipe=await open(id);
    assert.equal(messageCount(),2);
    assert.ok(await p.attest(id,second,"owner-2"));
    await pipe.prompt(second);
    assert.equal(messageCount(),4);
    await f.drain();
    const back=await h.client.packet({session:"check",turn:"reverse",query:willow});
    assert.ok(back.context.includes("juniper"));
    assert.equal(host.requests.length,3);
    assert.ok(!JSON.stringify(host.requests).includes(reference));
    assert.ok(!JSON.stringify(pipe.events).includes("<atlas_evidence"));
    assert.ok(!f.store.one("SELECT 1 FROM memory_events WHERE instr(content,?) OR instr(content,'<atlas_evidence')",reference));
    console.log(JSON.stringify({runtime:"Paradev AcpAdapter",listed,session_lookup:1,lookup_model_requests:0,
      resumed:true,requests:host.requests.length,accepted:messageCount(),injected:installed.box.status().activity.injected.n,
      reverse:true,unauthorized:0,scope:"Local adapter source with installed pdev ACP, scripted reply and synthetic decisions. No desktop UI or live provider."}));
  }finally{await pipe?.close();await p.close()}
}finally{f.close()}
