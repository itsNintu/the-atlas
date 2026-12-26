import {mkdirSync,writeFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {syntheticFile} from "./connect-lab.ts";

// Real ACP transport to an explicitly supplied pdev binary, clean home,
// synthetic-only loopback request sink. No provider keys or real accounts.
export async function pdevHost(binary:string,home:string,replyText="Synthetic test reply."){
  const requests:any[]=[];
  let render:(request:any)=>string=()=>replyText;
  let inspect=false;
  let barrier:((r:Request)=>Promise<void>)|undefined;
  function hold(){
    const arrived=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
    barrier=async r=>{
      barrier=undefined;
      arrived.resolve();
      r.signal.addEventListener("abort",()=>release.resolve(),{once:true});
      const timer=setTimeout(()=>release.resolve(),6000);
      try{await release.promise}finally{clearTimeout(timer)}
    };
    return {started:arrived.promise,release:()=>release.resolve()};
  }
  const sink=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
    const value=await req.json() as any;
    requests.push(value);
    await barrier?.(req);
    const prefix={id:"fixture",object:"chat.completion.chunk",created:1700000000,model:"fixture"};
    const review=inspect&&value.tools?.some((v:any)=>v.function?.name==="atlas_review");
    inspect=false;
    const answer=review?{role:"assistant",tool_calls:[{index:0,id:"call_atlas",type:"function",
      function:{name:"atlas_review",arguments:"{}"}}]}:{role:"assistant",content:render(value)};
    const lines=[{index:0,delta:answer,finish_reason:null},
      {index:0,delta:{},finish_reason:review?"tool_calls":"stop"}].map(c=>"data: "+JSON.stringify({...prefix,choices:[c]})+"\n\n").join("");
    return new Response(lines+"data: [DONE]\n\n",{headers:{"Content-Type":"text/event-stream"}});
  }});
  const dir=join(home,".paradev/agent"),cwd=join(home,"fixture-project");
  mkdirSync(dir,{recursive:true,mode:0o700});mkdirSync(cwd,{recursive:true,mode:0o700});
  syntheticFile(join(dir,"models.json"),{providers:{"test-sink":{baseUrl:sink.url.origin+"/v1",api:"openai-completions",
    apiKey:"synthetic-local-only",models:[{id:"fixture",name:"Local Request Sink",reasoning:false,input:["text"],
      cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:16000,maxTokens:256}]}}});
  syntheticFile(join(dir,"settings.json"),{defaultProvider:"test-sink",defaultModel:"fixture",retry:{enabled:false}});
  const env={PATH:dirname(process.execPath)+":/usr/bin:/bin",HOME:home,PI_OFFLINE:"1",TMPDIR:home,
    XDG_CONFIG_HOME:join(home,".config")};
  function start(){
    const child=Bun.spawn([binary,"acp"],{cwd,env,stdin:"pipe",stdout:"pipe",stderr:"pipe"});
    const updates:any[]=[];
    let explicitReview:string|undefined;
    const input=child.stdout.getReader();
    const decoder=new TextDecoder();
    let buffer="",index=0;
    void new Response(child.stderr).text();
    async function poll(){
      const until=Date.now()+12000;
      while(!buffer.includes("\n")){
        let timeout:any;
        try{
          const next=await Promise.race([input.read(),new Promise<never>((_,reject)=>{
            timeout=setTimeout(()=>reject(Error("ACP timeout")),Math.max(5,until-Date.now()));
          })]);
          if(next.done)throw Error("ACP closed");
          buffer+=decoder.decode(next.value,{stream:true});
        }finally{clearTimeout(timeout)}
      }
      const line=buffer.slice(0,buffer.indexOf("\n"));buffer=buffer.slice(line.length+1);
      const msg=JSON.parse(line);
      if(msg.method==="session/update")updates.push(msg.params);
      // Fail closed for permission requests, including any unforeseen tool calls.
      if(msg.method && msg.id!==undefined){
        const p=msg.params;
        // ACP v2 reports all menu items as "allow_once", even "Always
        // allow" and "Deny". Match the exact, expiring synthetic selection.
        const item=msg.method==="session/request_permission" && explicitReview &&
          p.sessionId===explicitReview && p.title==="Allow atlas_review?" &&
          p.subject?.type==="tool_call" && p.subject.toolCall.rawInput?.title===p.title &&
          p.options?.find((v:any)=>v.kind==="allow_once" && v.name==="Allow once");
        updates.push({request:msg.method,granted:!!item});
        explicitReview=undefined;
        if(item){
          child.stdin.write(JSON.stringify({jsonrpc:"2.0",id:msg.id,
            result:{outcome:{outcome:"selected",optionId:item.optionId}}})+"\n");
          return msg;
        }
        child.stdin.write(JSON.stringify({jsonrpc:"2.0",id:msg.id,error:{code:-32601,message:"Disabled in fixture"}})+"\n");
      }
      return msg;
    }
    async function rpc(method:string,params:any){
      const id=++index;
      child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method,params})+"\n");await child.stdin.flush();
      for(let i=0;i<256;i++){
        const r=await poll();if(r.id!==id)continue;
        if(r.error)throw Error("ACP "+method+" failed "+r.error.code+" "+String(r.error.message).slice(0,160));
        return r.result;
      }
      throw Error("ACP limit");
    }
    async function cancel(sessionId:string){
      child.stdin.write(JSON.stringify({jsonrpc:"2.0",method:"session/cancel",params:{sessionId}})+"\n");
      await child.stdin.flush();
    }
    const open=async (method="new",sessionId?:string,project=cwd)=>rpc("session/"+method,{cwd:project,mcpServers:[],sessionId,
      ...(method==="resume"?{replayFrom:{type:"start"}}:{})});
    async function prompt(sessionId:string,text:string){
      const start=updates.length;
      const result=await rpc("session/prompt",{sessionId,prompt:[{type:"text",text}]});
      for(let i=0;i<128;i++){
        const arriving=updates.slice(start).filter(x=>x.sessionId===sessionId).map(x=>x.update);
        if(arriving.some(x=>x.sessionUpdate==="state_update"&&x.state==="idle"))return {result,arriving};
        await poll();
      }
      throw Error("ACP never idle");
    }
    const initialize=()=>rpc("initialize",{protocolVersion:2,capabilities:{},info:{name:"atlas-local",version:"1"}});
    async function close(){
      child.stdin.end();
      const timer=setTimeout(()=>child.kill(),1500);
      try{await child.exited}finally{clearTimeout(timer)}
    }
    return {rpc,initialize,open,prompt,cancel,close,updates,allowReviewOnce:(session:string)=>{explicitReview=session}};
  }
  return {start,sink,requests,cwd,env,hold,review:()=>{inspect=true},render:(fn:typeof render)=>{render=fn}};
}

// The authenticated composer holds an unforgeable reference in the host.
// Only the synthetic UI callback can supply it in this disposable driver.
export async function pairedPdev(binary:string,device:Awaited<ReturnType<Awaited<ReturnType<typeof import("./connect-lab.ts").lab>>["bind"]>>){
  const {install}=await import("../scripts/install-client.ts");
  const {Client}=await import("../plugins/atlas-memory/scripts/client.ts");
  const {copyFileSync}=await import("node:fs");
  const {home}=device,dir=join(home,".config/the-atlas/paradev");
  const stage=await install({home,host:"paradev",action:"stage"});
  copyFileSync(device.file,join(dir,"client.json"));
  await install({home,host:"paradev",action:"link"});
  const installed=new Client(device.c,join(dir,"state"));
  const host=await pdevHost(binary,home);
  const {createComposer}:typeof import("../plugins/paradev/composer.ts")=await import(join(dir,"current/composer.ts"));
  const actor={},ui=createComposer(dir,()=>actor),tabs=new Map<string,object>();
  const attest=async(sessionId:string,text:string,turn:string,visibility:"private"|"shared"="shared",project=host.cwd)=>{
    if(!tabs.has(sessionId))tabs.set(sessionId,{});
    const tab=tabs.get(sessionId)!;
    return ui.before(ui.mark(actor,project,turn,text,visibility,tab,sessionId),{tab,sessionId,cwd:project,adapter:"pdev-acp",
      kind:"turn",observer:"extension",prompt:[{type:"text",text}]});
  };
  return {host,installed,attest,stage,async close(){
    host.sink.stop(true);installed.close();
    await install({home,host:"paradev",action:"unlink"});
  }};
}
