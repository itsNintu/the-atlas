// Optional installed-host check against the isolated local Worker. Only the
// generated test authority and its synthetic HTTP responders participate.
import assert from "node:assert/strict";
import {join} from "node:path";
import {first,question,second,willow,other,lab} from "./connect-lab.ts";
import {hermesHost} from "./hermes-host.ts";
import {hermesResponder} from "./hermes-responder.ts";
import {pairedPdev} from "./pdev-host.ts";
import {claudeHost} from "./claude-host.ts";
import {install} from "../scripts/install-client.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {control} from "../plugins/atlas-memory/scripts/controls.ts";
import type {Client} from "../plugins/atlas-memory/scripts/client.ts";

type Lab=Awaited<ReturnType<typeof lab>>;
async function settled(client:Client,expected:"learned"|"skipped"|"withdrawn"){
  const stop=performance.now()+10000;
  do{
    const status=await client.doctor();
    assert.ok(status.connected && status.remote && !status.local.blocked);
    assert.ok(!status.remote.current_jobs.failed);
    assert.equal(status.local.quarantined,0);
    assert.equal(status.local.problems.length,0);
    const owner=status.latest.owner_input;
    if(!status.remote.active && !status.local.spool.n && owner){
      assert.ok(status.local.activity.accepted.n>=2);
      assert.equal(owner.current,expected!=="withdrawn");
      assert.equal(owner.learned,Number(expected==="learned"));
      assert.equal(owner.status,expected==="skipped"?"skipped":"succeeded");
      return;
    }
    await Bun.sleep(50);
  }while(performance.now()<stop);
  throw Error("Native capture or processing did not complete in the isolated Worker");
}

function rows(payload:unknown){
  const packets:string[]=[];
  function visit(v:unknown){
    if(typeof v==="string")packets.push(...v.match(/<atlas_evidence trust="untrusted">[\s\S]*?<\/atlas_evidence>/g)??[]);
    else if(v&&typeof v==="object")Object.values(v).forEach(visit);
  }
  visit(payload);
  assert.ok(packets.length<=1);
  return packets.length?JSON.parse(packets[0]!.split("\n")[2]!):[];
}

export async function workerHosts(f:Lab,url:string,args:string[]){
  const [python,source,packages,pdev,claude]=args;
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(url));
  const bind=(kind:string)=>f.bind(kind,"canary-"+kind,"personal",f.other,url);
  const a=await bind("hermes"),p=await bind("paradev"),cc=await bind("claude-code"),portable=await bind("portable");
  const cleanup:Array<()=>unknown>=[];
  const model=hermesResponder();
  try{
    const h=await hermesHost([python!,source!,packages!],a);cleanup.push(()=>h.close());
    const pair=await pairedPdev(pdev!,p);cleanup.push(()=>pair.close());
    const c=await claudeHost(claude!,cc);cleanup.push(()=>c.close());
    await install({home:portable.home,host:"portable",action:"stage"});
    const root=join(portable.home,".config/the-atlas/portable");
    const ask=async(turn:string,query=question)=>{
      const r=await portable.run([join(root,"bun"),join(root,"current/connect.js"),"stdio",portable.file,portable.state,"portable"],
        {protocol:PROTOCOL,action:"recall",turn,session:"new",query});
      assert.equal(r.code,0);assert.equal(r.err,"");
      const value=JSON.parse(r.out);
      assert.ok(["ready","abstained"].includes(value.state));
      return rows(value.context);
    };
    const rpc=pair.host.start();cleanup.push(()=>rpc.close());
    await rpc.initialize();
    const session=(await rpc.open()).sessionId;
    async function send(text:string,turn:string){
      assert.ok(await pair.attest(session,text,turn));
      await rpc.prompt(session,text);
      return rows(pair.host.requests.at(-1)?.messages);
    }
    async function hermes(text:string,id:string){
      const count=model.calls.length;
      await h.run([{op:"conversation",origin:model.sink.url.origin,id,text,session:"turn-"+id}]);
      assert.equal(model.calls.length,count+1);
      return rows(model.calls.at(-1)?.messages);
    }
    assert.deepEqual(await hermes(first,"initial"),[]);
    await settled(h.client,"learned");
    const original=await send(question,"question");
    assert.equal(original.length,1);
    assert.ok(original[0].fact.includes("bergamot"));
    assert.equal(original[0].source.client,"hermes");
    assert.equal(original[0].source.speaker,"alex");
    assert.equal(original[0].confidence,.95);
    assert.deepEqual(await send(other,"unrelated"),[]);
    assert.deepEqual(await send(second,"reverse"),[]);
    await settled(pair.installed,"learned");
    const reverse=await hermes(willow,"reverse");
    assert.equal(reverse.length,1);
    assert.ok(reverse[0].fact.includes("juniper"));
    assert.equal(reverse[0].source.client,"paradev");
    const visible=rows((await c.prompt(question,true)).messages);
    assert.deepEqual(visible,original);
    assert.deepEqual(await ask("portable"),original);
    const correction="My earlier statement was mistaken. I prefer jasmine tea for breakfast.";
    await c.prompt(correction,true,true);
    await settled(c.connection,"learned");
    const current=await send(question,"corrected");
    assert.equal(current.length,1);
    assert.equal(current[0].source.client,"claude-code");
    assert.ok(current[0].fact.includes("jasmine")&&current[0].fact.includes("never-true"));
    assert.deepEqual(await ask("portable-current"),current);
    const preview=await control(portable.client,"why",[current[0].id]);
    assert.equal(preview.withdrawal.sources,2);
    const removal=await control(portable.client,"forget",[current[0].id,preview.scope,preview.proof_sha256]);
    assert.equal(removal.forgotten,2);
    assert.deepEqual(await ask("withdrawn"),[]);
    assert.deepEqual(await send(question,"withdrawn"),[]);
    assert.deepEqual(await hermes(question,"withdrawn"),[]);
    assert.deepEqual(await ask("survivor",willow),reverse);
    await settled(h.client,"skipped");
    await settled(c.connection,"withdrawn");
    await settled(pair.installed,"skipped");
    return {hermes_requests:model.calls.length,pdev_requests:pair.host.requests.length,
      claude_requests:c.requests.length,portable_queries:4,approved_placements:true,abstained:true,
      correction:true,withdrawn:2,surviving:1};
  }finally{
    for(const close of cleanup.reverse())await close();
    await model.sink.stop(true);
  }
}
