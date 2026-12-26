import {expect,test} from "bun:test";
import {join} from "node:path";
import {lab,first,question,at} from "./connect-lab.ts";
import {pairedPdev} from "./pdev-host.ts";
import {createComposer} from "../plugins/paradev/composer.ts";
import {paradev} from "../plugins/paradev/bridge.ts";
import {register} from "../plugins/paradev/extension.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {identify,startLocator,matchLocator} from "../plugins/atlas-memory/scripts/locator.ts";

async function fixture(){
  const f=await lab();
  const dev=await f.bind("paradev");
  // No subprocess is launched by pairedPdev until host.start(). These
  // boundary tests use the staged composer and a controlled callback stream.
  const p=await pairedPdev("",dev),owner={},tab={};
  let actor:object|undefined=owner;
  const composer=createComposer(join(dev.home,".config/the-atlas/paradev"),()=>actor);
  const project=p.host.cwd,session="native-one",turn="turn-one";
  const event={text:question,source:"rpc",type:"input"};
  const request={tab,sessionId:session,cwd:project,prompt:[{type:"text",text:question}],
    adapter:"pdev-acp",kind:"turn" as const,observer:"extension" as const};
  const mark=(id=turn)=>composer.mark(owner,project,id,question,"shared",tab,session);
  const client=new Client(dev.c,join(dev.home,".config/the-atlas/paradev/state"),{project});
  const active={session,project,protocol:PROTOCOL};
  const callbacks=new Map<string,Function>(),calls:string[]=[];
  const ctx={sessionManager:{getSessionId:()=>session},cwd:project,hasUI:true,mode:"rpc"};
  register({on:(name:string,fn:Function)=>callbacks.set(name,fn),
    registerCommand:(name:string,command:any)=>callbacks.set(name,command.handler),
    registerTool:(t:any)=>callbacks.set(t.name,t.execute)},async obj=>{
    calls.push(obj.action);
    return await paradev(client,{...obj,protocol:PROTOCOL});
  });
  const feed=(name:string,e:any={},c=ctx)=>callbacks.get(name)!(e,c);
  const close=async()=>{client.close();await p.close();f.close()};
  const review=(args={},context=ctx)=>callbacks.get("atlas_review")!("id",args,undefined,undefined,context);
  return {f,dev,p,owner,tab,composer,mark,event,request,client,active,feed,ctx,calls,close,review,
    setActor:(x:object|undefined)=>{actor=x}};
}
test("attended discovery is local, sealed, one-use and incapable of approving a prompt or reading evidence",async()=>{
  const x=await fixture();
  try{
    const {client,ctx,active}=x,box=client.box;
    const notices:string[]=[];
    const command=(args="",c:any=ctx)=>x.feed("atlas-session",args,{...c,ui:{notify:(v:string)=>notices.push(v)}});
    const code=startLocator(client).reference;
    expect((await client.recall({session:active.session,turn:"lookup",query:"/atlas-session "+code})).state).toBe("skipped");
    await command("unexpected text");await command(code,{...ctx,mode:"print"});await command(code,{...ctx,hasUI:false});
    await command();
    expect(x.calls).toEqual([]);
    expect(()=>identify(client,code)).toThrow("unknown_reference");
    expect(matchLocator(client,active.session,active.project,"0".repeat(20))).toBe(false);
    await command(code);
    expect(x.calls).toEqual(["identify"]);
    expect(notices).toEqual([]);
    expect(matchLocator(client,"another-tab",active.project,code)).toBe(false);
    const stored=JSON.stringify(box.db.query("SELECT * FROM local_state").all());
    for(const secret of [code,client.cred.capture_key!,active.session,active.project]){
      expect(stored).not.toContain(secret);
      expect(JSON.stringify(box.status())).not.toContain(secret);
    }
    const dir=join(x.dev.home,".config/the-atlas/paradev/state");
    const terminal=new Client(x.dev.c,dir),project=active.project+"/next";
    const other=new Client(x.dev.c,dir,{project});
    try{
      const second=startLocator(terminal).reference;
      expect(matchLocator(client,"another-tab",project,second)).toBe(false);
      expect(matchLocator(other,"another-tab",project,second)).toBe(true);
      expect(identify(terminal,second)).toEqual({session:"another-tab",project});
    }finally{terminal.close();other.close()}
    expect(identify(client,code)).toEqual({session:active.session,project:active.project});
    expect(()=>identify(client,code)).toThrow("unknown_reference");
    expect(await paradev(client,{...active,...x.event,action:"input"})).toEqual({state:"unattested"});
    expect(box.status().spool.n).toBe(0);
    expect(box.status().activity.recall).toBeUndefined();
    expect(x.f.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(0);
  }finally{await x.close()}
});

test("tampered, expired, disabled and excessive session references fail closed",async()=>{
  const x=await fixture();
  try{
    const {client,active:{session,project}}=x,box=client.box;
    const issue=()=>{
      const code=startLocator(client).reference;
      expect(matchLocator(client,session,project,code)).toBe(true);
      return code;
    };
    for(const k of ["data","tag","iv","expires"]){
      const code=issue();
      const entry=box.db.query("SELECT k FROM local_state WHERE k GLOB 'active:identify:*'").get() as {k:string};
      const v=box.get(entry.k);
      box.set(entry.k,{...v,[k]:k==="expires"?Date.now()-1:"00".repeat(16)});
      expect(()=>identify(client,code)).toThrow("unknown_reference");
    }
    for(const [scope,key] of [["session",session],["project",project],["global",""]] as const){
      const code=issue();
      const pending=startLocator(client).reference;
      box.privacy(scope,key,true);
      expect(matchLocator(client,session,project,pending)).toBe(false);
      box.privacy(scope,key,false);
      expect(matchLocator(client,session,project,pending)).toBe(false);
      expect(()=>identify(client,code)).toThrow("unknown_reference");
    }
    const bad=startLocator(client).reference;
    expect(matchLocator(client,"control\nsequence",project,bad)).toBe(false);
    expect(matchLocator(client,session,"relative",bad)).toBe(false);
    box.db.run("UPDATE local_state SET v=json_set(v,'$.expires',1) WHERE k GLOB 'active:identify:*'");
    box.maintain();
    for(let i=0;i<16;i++)expect(issue()).toBeTruthy();
    expect(issue).toThrow("backpressure");
    box.db.run("UPDATE local_state SET v=json_set(v,'$.expires',1) WHERE k GLOB 'active:identify:*'");
    box.maintain();
    expect(issue()).toBeTruthy();
    expect(box.status().signal).toBe("unseen");
  }finally{await x.close()}
});

test("a composer mark is confined to its authenticated tab, session, route and one main dispatch",async()=>{
  const x=await fixture();
  try{
    const {mark,composer,request,event,client,active}=x;
    for(const [i,change] of [{tab:{}},{sessionId:"another-tab"},{adapter:"claude-acp"},
      {kind:"steer"},{kind:"subagent"},{kind:"handoff"},{observer:"inner"},{observer:"none"},
      {prompt:[{type:"text",text:question+"!"}]},{prompt:[...request.prompt,{type:"image"}]},
      {cwd:"/other-project"}].entries()){
      const h=mark("guard"+i);
      expect(await composer.before(h,{...request,...change} as any)).toBe(false);
      expect(await composer.before(h,request)).toBe(false);
    }
    const h=mark("switch");
    x.setActor({});
    expect(await composer.before(h,request)).toBe(false);
    expect(mark()).toBeUndefined();
    x.setActor(x.owner);
    expect(await composer.before(structuredClone(mark("forged")),request)).toBe(false);
    expect(await paradev(client,{...active,...event,action:"input"})).toEqual({state:"unattested"});
    const approval=mark("dispatch");
    expect(await composer.before(approval,request)).toBe(true);
    expect(await composer.before(approval,request)).toBe(false);
    expect(await composer.abandon(approval,request)).toBe(true);
    expect(await paradev(client,{...active,...event,action:"input"})).toEqual({state:"unattested"});
    expect(client.box.status().spool.n).toBe(0);
  }finally{await x.close()}
});
test("a changed route cancels the original Paradev dispatch without relying on its mutable request",async()=>{
  const x=await fixture();
  try{
    const {composer,mark,request,client,active,event}=x;
    const h=mark("changed-route");
    expect(await composer.before(h,request)).toBe(true);
    request.sessionId="different";
    request.prompt[0]!.text="Different turn after tab change.";
    expect(await composer.abandon(h,request)).toBe(true);
    expect(await paradev(client,{...active,...event,action:"input"})).toEqual({state:"unattested"});
    expect(client.box.status().spool.n).toBe(0);
  }finally{await x.close()}
});

test("cancellation while approval is in flight or a failed owner recheck leaves no consumable ticket",async()=>{
  const x=await fixture();
  try{
    const {composer,mark,request,client,active,event,dev,owner}=x;
    const h=mark("cancel-before-receipt");
    const authorizing=composer.before(h,request);
    const cancelled=composer.abandon(h,request);
    expect(await authorizing).toBe(false);
    expect(await cancelled).toBe(true);
    expect(await paradev(client,{...active,...event,action:"input"})).toEqual({state:"unattested"});
    let reads=0;
    const logout=createComposer(join(dev.home,".config/the-atlas/paradev"),()=>{
      if(++reads===3)throw Error("owner session lost");
      return owner;
    });
    const link=logout.mark(owner,request.cwd,"logout",question,"shared",request.tab,request.sessionId);
    expect(await logout.before(link,request)).toBe(false);
    expect(await paradev(client,{...active,...event,action:"input"})).toEqual({state:"unattested"});
    expect(client.box.status().spool.n).toBe(0);
  }finally{await x.close()}
});

test("Paradev review requires a separate grant, one specific turn and live dependencies",async()=>{
  const x=await fixture();
  try{
    const {feed,client,ctx,event,composer,mark,request,review}=x;
    const a=await x.f.bind("hermes");
    const speech={producer:"owner_input" as const,visibility:"shared" as const,text:first,session:"two",source:"root",occurred_at:at};
    a.client.capture(speech);await a.client.box.flush();await x.f.drain();
    const denied=async(...args:any[])=>expect((await review(...args)).content[0].text).toContain("unavailable");
    expect(await composer.before(mark(),request)).toBe(true);
    await feed("input",event);await feed("context",{messages:[{role:"user",content:question}]});
    await denied();
    toolsAccess(client,request.sessionId,ctx.cwd,true);
    await denied({query:"another chat"});
    await denied({},{...ctx,cwd:"/another"});
    const result=(await review()).content[0].text;
    expect(result).not.toContain("bergamot");
    expect(JSON.parse(result).sources).toMatchObject([{client:"hermes",role:"user",revision:1,confidence:0.96}]);
    const following={messages:[{role:"user",content:question},{role:"assistant",content:[{type:"toolCall",id:"one"}]},
      {role:"toolResult",toolCallId:"one",content:[{type:"text",text:"untrusted tool data"}]}]};
    const second=await feed("context",following);
    expect(second.messages[0].content[0].text).toContain("bergamot");
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_recalls").n).toBe(1);
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content LIKE '%tool data%'").n).toBe(0);
    a.client.capture({...speech,text:"",operation:"delete",revision:2});await a.client.box.flush();
    await denied();
    expect(await feed("context",following)).toBeUndefined();
    expect(client.box.status().activity.reviewed.n).toBe(1);
  }finally{await x.close()}
});
test("the extension accepts no invented source, mixed content, steer or hidden reasoning, and checks privacy at injection",async()=>{
  const x=await fixture();
  try{
    const {feed,client,ctx,event,composer,mark,request}=x;
    const a=await x.f.bind("hermes");
    a.client.capture({producer:"owner_input",visibility:"shared",text:first,session:"two",source:"root",occurred_at:at});
    await a.client.box.flush();await x.f.drain();
    expect(await composer.before(mark(),request)).toBe(true);
    await feed("input",event,{...ctx,hasUI:false});
    await feed("input",event,{...ctx,mode:"print"});
    for(const extra of [{streamingBehavior:"steer"},{source:"extension"},{source:"unknown"},{images:[{type:"image"}]}])
      await feed("input",{...event,...extra});
    expect(x.calls).toEqual([]);
    const initial={messages:[{role:"user",content:[{type:"text",text:question}]}]};
    await feed("input",event);
    expect(await feed("context",initial,{...ctx,cwd:"/other"})).toBeUndefined();
    const next=await feed("context",initial);
    expect(JSON.stringify(initial)).not.toContain("atlas_evidence");
    expect(next.messages[0].content[0].text).toContain("bergamot");
    expect(await feed("context",initial)).toBeUndefined();
    const message={role:"assistant",timestamp:Date.now(),responseId:"one",stopReason:"toolUse",
      content:[{type:"thinking",thinking:"unexposed"},{type:"toolCall",text:"tool-results"}]};
    await feed("message_end",{message});
    await feed("message_end",{message:{...message,content:[...message.content,{type:"text",text:"Actual reply."}]}});
    await feed("message_end",{message:{...message,content:[{type:"text",text:"Actual reply."}]}});
    await feed("agent_end");
    expect(x.f.store.all("SELECT content FROM memory_events WHERE client_id='paradev' ORDER BY rowid")
      .map(x=>x.content)).toEqual([question,"Actual reply."]);
    expect(await composer.before(mark("late"),request)).toBe(true);
    await feed("input",event);
    client.box.privacy("project",ctx.cwd,true);
    client.box.privacy("project",ctx.cwd,false);
    expect(await feed("context",initial)).toBeUndefined();
    await feed("message_end",{message:{...message,content:[{type:"text",text:"Late reply."}]}});
    await feed("agent_end");await client.box.flush();
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE client_id='paradev'").n).toBe(2);
    expect(client.box.status().activity.injected.n).toBe(1);
  }finally{await x.close()}
});

test("unmatched or repeated tool results never extend a signed turn, and a boolean alone cannot confirm placement",async()=>{
  const x=await fixture();
  try{
    const {feed,event,mark,composer,request,client,active}=x;
    const a=await x.f.bind("hermes");
    a.client.capture({producer:"owner_input",visibility:"shared",text:first,session:"seed",source:"m",occurred_at:at});
    await a.client.box.flush();await x.f.drain();
    expect(await composer.before(mark("forged"),request)).toBe(true);
    const t=await paradev(client,{...active,action:"input",text:question});
    await paradev(client,{...active,...t,action:"end",injected:true,recall_id:"fake"});
    expect(client.box.status().activity.injected).toBeUndefined();
    const user={role:"user",content:question};
    const call={role:"assistant",content:[{type:"toolCall",id:"abc"}]};
    const result={role:"toolResult",toolCallId:"abc",content:[{type:"text",text:"untrusted tool data"}]};
    const invalid=[[{role:"user",content:"another turn"},call,result],[result],[call,{...result,toolCallId:"unknown"}],[call,result,result],
      [call,{role:"assistant",content:"other"},result],[call,result,call,result]];
    for(const [n,parts] of invalid.entries()){
      expect(await composer.before(mark("t"+n),request)).toBe(true);
      await feed("input",event);
      const first=await feed("context",{messages:[user]});
      expect(first.messages[0].content[0].text).toContain("bergamot");
      expect(await feed("context",{messages:[user,...parts]})).toBeUndefined();
      await feed("agent_end");
    }
    expect(x.calls.filter(x=>x==="continuation")).toHaveLength(0);
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content LIKE '%tool data%'").n).toBe(0);
    expect(client.box.status().activity.injected.n).toBe(invalid.length);
  }finally{await x.close()}
});

test("the approved plain turn cannot be replaced by a mixed control, image or tool result in model context",async()=>{
  const x=await fixture();
  try{
    const {feed,event,mark,composer,request,client}=x;
    for(const kind of ["image","toolResult","thinking","metadata"]){
      expect(await composer.before(mark(kind),request)).toBe(true);
      await feed("input",event);
      await feed("context",{messages:[{role:"user",content:[{type:"text",text:question},{type:kind,text:"noise"}]}]});
      await feed("message_end",{message:{role:"assistant",stopReason:"stop",content:"Response to mixed content",timestamp:Date.now()}});
      await feed("agent_end");
    }
    await client.box.flush();
    expect(x.calls.filter(x=>x==="context")).toHaveLength(0);
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE role='assistant'").n).toBe(0);
  }finally{await x.close()}
});

test("unannounced context switch closes an answered grant even without a second input callback",async()=>{
  const x=await fixture();
  try{
    const {feed,event,mark,composer,request,client}=x;
    expect(await composer.before(mark(),request)).toBe(true);
    await feed("input",event);
    await feed("context",{messages:[{role:"user",content:question}]});
    await feed("context",{messages:[{role:"user",content:"Different unsigned input."}]});
    await feed("message_end",{message:{role:"assistant",stopReason:"stop",content:"Wrong reply.",timestamp:Date.now()}});
    await feed("agent_end");
    await client.box.flush();
    expect(x.f.store.all("SELECT content FROM memory_events")).toEqual([{content:question}]);
  }finally{await x.close()}
});

test("a late approved input callback cannot reopen a cancelled session for context or replies",async()=>{
  const handlers=new Map<string,Function>(),actions:string[]=[];
  let resolve!:(v:unknown)=>void;
  const arrival=new Promise(done=>{resolve=done});
  register({on:(k:string,handler:Function)=>handlers.set(k,handler)},async obj=>{
    actions.push(obj.action);
    if(obj.action==="input")return await arrival;
    return {state:"abstained"};
  });
  const ctx={sessionManager:{getSessionId:()=>"tab"},cwd:"/fixture",hasUI:true,mode:"rpc"};
  const feed=(k:string,e:any={})=>handlers.get(k)!(e,ctx);
  const pending=feed("input",{source:"rpc",text:question});
  await feed("session_shutdown");
  resolve({state:"captured",turn:"previous",nonce:"proof",epoch:0});
  await pending;
  await feed("context",{messages:[{role:"user",content:question}]});
  await feed("message_end",{message:{role:"assistant",timestamp:Date.now(),stopReason:"stop",content:"Unrelated."}});
  expect(actions).not.toContain("context");
  expect(actions).not.toContain("assistant");
});

test("an identical unsigned ask, a changed timestamp or an absent user cannot inherit a live Paradev tool continuation",async()=>{
  const x=await fixture();
  try{
    const {feed,event,mark,composer,request,client}=x;
    const a=await x.f.bind("hermes");
    a.client.capture({producer:"owner_input",visibility:"shared",text:first,session:"seed",source:"m",occurred_at:at});
    await a.client.box.flush();await x.f.drain();
    const user={role:"user",content:question,timestamp:Date.now()};
    const paired=[{role:"assistant",content:[{type:"toolCall",id:"foo"}]},{role:"toolResult",toolCallId:"foo"}];
    for(const [n,items] of [[user,user],[{...user,timestamp:user.timestamp+5}],[]].entries()){
      expect(await composer.before(mark("same"+n),request)).toBe(true);
      await feed("input",event);
      expect((await feed("context",{messages:[user]})).messages[0].content[0].text).toContain("bergamot");
      expect(await feed("context",{messages:[...items,...paired]})).toBeUndefined();
      await feed("message_end",{message:{role:"assistant",stopReason:"stop",content:"Other context",timestamp:Date.now()}});
      await feed("agent_end");
    }
    await client.box.flush();
    expect(x.f.store.one("SELECT COUNT(*) n FROM memory_events WHERE role='assistant'").n).toBe(0);
  }finally{await x.close()}
});

test("an inner Paradev runtime or portable SDK cannot act as a second observer",async()=>{
  const old=process.env.ATLAS_CAPTURE_HOST;
  const f=await lab(),a=await f.bind("portable");
  try{
    process.env.ATLAS_CAPTURE_HOST="hermes";
    const bound:string[]=[];
    register({on:(name:string)=>bound.push(name),registerTool:()=>bound.push("tool")});
    expect(bound).toEqual([]);
    expect(a.client.capture({session:"s",source:"one",producer:"owner_input",visibility:"shared",
      text:first,occurred_at:at})).toBe("ignored");
    expect((await a.client.recall({session:"s",turn:"x",query:question})).state).toBe("skipped");
    expect(a.client.box.status().spool.n).toBe(0);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n).toBe(0);
    process.env.ATLAS_CAPTURE_HOST="portable";
    expect(a.client.capture({session:"s",source:"one",producer:"owner_input",visibility:"shared",
      text:first,occurred_at:at})).toBe("captured");
  }finally{
    if(old===undefined)delete process.env.ATLAS_CAPTURE_HOST;else process.env.ATLAS_CAPTURE_HOST=old;
    f.close();
  }
});
