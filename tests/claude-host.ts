import {join,dirname} from "node:path";
import {copyFileSync,writeFileSync} from "node:fs";
import {messagesRelay} from "../plugins/atlas-memory/scripts/transient.ts";
import {install} from "../scripts/install-client.ts";
import {lab,syntheticFile} from "./connect-lab.ts";
import {authorizeTurn} from "../plugins/atlas-memory/scripts/authority.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";

export async function claudeHost(binary:string,c:Awaited<ReturnType<Awaited<ReturnType<typeof lab>>["bind"]>>,installed=false){
  if(!binary?.startsWith("/"))throw Error("Supply an absolute Claude Code executable");
  const stage=await install({home:c.home,host:"claude-code",action:"stage"});
  const root=join(c.home,".config/the-atlas/claude-code/current");
  if(installed){
    const file=join(root,"../client.json"),state=join(root,"../state");
    copyFileSync(c.file,file);
    c={...c,file,state};
  }
  const plugin=join(root,"plugin");
  const requests:any[]=[];
  let readOnce=false;
  const recall="mcp__atlas__recall";
  let manualQuery:string|undefined;
  const localFile=join(c.home,"example.txt");
  writeFileSync(localFile,"Synthetic excluded tool output.",{mode:0o600});
  const sink=Bun.serve({port:0,hostname:"127.0.0.1",async fetch(req){
    const body=await req.json() as any;
    requests.push(body);
    const manual=manualQuery&&body.tools?.some((t:any)=>t.name===recall);
    const read=manual||readOnce&&body.tools?.some((t:any)=>t.name==="Read");
    readOnce=false;
    const content=manual?{type:"tool_use",id:"toolu_synthetic_recall",name:recall,input:{query:manualQuery}}:
      read?{type:"tool_use",id:"toolu_synthetic_read",name:"Read",input:{file_path:localFile}}:
      {type:"text",text:"Synthetic test reply."};
    manualQuery=undefined;
    const msg={type:"message",id:"msg_fixture_"+requests.length,role:"assistant",model:body.model,
      content:[content],stop_reason:read?"tool_use":"end_turn",stop_sequence:null,
      usage:{input_tokens:32,output_tokens:5}};
    if(!body.stream)return Response.json(msg);
    const parts=[{type:"message_start",message:{...msg,content:[],stop_reason:null}},
      {type:"content_block_start",index:0,content_block:read?{...content,input:{}}:{type:"text",text:""}},
      {type:"content_block_delta",index:0,delta:read?{type:"input_json_delta",partial_json:JSON.stringify(content.input)}:
        {type:"text_delta",text:"Synthetic test reply."}},
      {type:"content_block_stop",index:0},{type:"message_delta",delta:{stop_reason:msg.stop_reason,stop_sequence:null},usage:{output_tokens:5}},
      {type:"message_stop"}];
    return new Response(parts.map(x=>"event: "+x.type+"\ndata: "+JSON.stringify(x)+"\n\n").join(""),
      {headers:{"Content-Type":"text/event-stream"}});
  }});
  const connection=new Client(c.c,c.state,{project:c.home});
  const relay=messagesRelay(connection,sink.url.origin);
  const session=crypto.randomUUID();
  const env={...c.env,PATH:dirname(process.execPath)+":/usr/bin:/bin",CLAUDE_CONFIG_DIR:join(c.home,".claude"),
    ANTHROPIC_API_KEY:"synthetic-local-only",...relay.env,DISABLE_AUTOUPDATER:"1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",ATLAS_STATE_DIR:c.state,ATLAS_CREDENTIAL_FILE:c.file};
  async function explicit(text:string,nativeId:string,resume=false){
    const file=join(c.home,"tools-"+nativeId+".json");
    syntheticFile(file,{mcpServers:{atlas:{type:"stdio",command:join(root,"../bun"),
      args:["--no-env-file",join(root,"connect.js"),"mcp",c.file,c.state],env:{ATLAS_MCP_SESSION:nativeId}}}});
    const from=requests.length;
    manualQuery=text;
    const proc=Bun.spawn([binary,"-p",resume?"--resume":"--session-id",nativeId,"--system-prompt","Synthetic isolated test.",
      "--setting-sources","user","--strict-mcp-config","--mcp-config",file,"--tools","","--allowedTools",recall,
      "--model","claude-sonnet-4-6"],{cwd:c.home,stdin:Buffer.from(text),stdout:"ignore",stderr:"pipe",
      env:{...env,ENABLE_TOOL_SEARCH:"false",MCP_TIMEOUT:"4000"}});
    const timer=setTimeout(()=>proc.kill(),20000);
    try{
      const [code]=await Promise.all([proc.exited,new Response(proc.stderr).text()]);
      if(code!==0)throw Error("Isolated explicit tool run failed");
      return requests.slice(from);
    }finally{manualQuery=undefined;clearTimeout(timer)}
  }
  async function prompt(text:string,authorize:boolean,resume=false,useTool=false){
    readOnce=useTool;
    if(authorize && !authorizeTurn(c.client,{turn:crypto.randomUUID(),session,text,project:c.home,occurred_at:new Date().toISOString(),
      visibility:"shared"}))throw Error("Consent failed");
    const proc=Bun.spawn([binary,"-p","--plugin-dir",plugin,resume?"--resume":"--session-id",session,
      "--system-prompt","Synthetic isolated test.","--setting-sources","user","--strict-mcp-config","--tools",useTool?"Read":"","--model","claude-sonnet-4-6"],
      {cwd:c.home,stdin:Buffer.from(text),stdout:"ignore",stderr:"pipe",env});
    const timer=setTimeout(()=>proc.kill(),20000);
    try{
      const [status]=await Promise.all([proc.exited,new Response(proc.stderr).text()]);
      if(status!==0)throw Error("Isolated Claude hook run failed");
      return requests.at(-1);
    }finally{clearTimeout(timer)}
  }
  async function launch(text:string,policy:"normal"|"unconfigured"|"nested"="normal"){
    const file=join(c.home,"launch.json");
    syntheticFile(file,{host:"claude-code",executable:binary,credential_file:policy==="unconfigured"?join(c.home,"absent.json"):c.file,plugin_dir:plugin,
      state:c.state,upstream:sink.url.origin,share_owner:true});
    const proc=Bun.spawn([process.execPath,join(root,"launch.js"),file,"submit"],{
      env:{...c.env,PATH:env.PATH,CLAUDE_CONFIG_DIR:env.CLAUDE_CONFIG_DIR,ANTHROPIC_BASE_URL:sink.url.origin,
        ANTHROPIC_API_KEY:"synthetic-local-only",DISABLE_AUTOUPDATER:"1",CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1",
        ANTHROPIC_MODEL:"claude-sonnet-4-6",...(policy==="nested"?{ATLAS_CAPTURE_HOST:"paradev"}:{})},
      cwd:c.home,stdin:Buffer.from(text),stdout:"pipe",stderr:"pipe"});
    const timer=setTimeout(()=>proc.kill(),20000);
    try{
      const [status,out]=await Promise.all([proc.exited,new Response(proc.stdout).text(),new Response(proc.stderr).text()]);
      if(status!==0||!out.includes("Synthetic test reply."))throw Error("Isolated launcher failed");
      return requests.at(-1);
    }finally{clearTimeout(timer)}
  }
  return {stage,requests,prompt,launch,explicit,session,plugin,env,connection,close(){relay.close();connection.close();sink.stop(true)}};
}
