import {test,expect} from "bun:test";
import {join} from "node:path";
import {at,first,lab,question,script} from "./connect-lab.ts";
import {arm,disarm,messagesRelay,prepareMessages} from "../plugins/atlas-memory/scripts/transient.ts";
import {toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {codexHook} from "../plugins/codex/bridge.ts";
import {authorizeTurn} from "../plugins/atlas-memory/scripts/authority.ts";

const session="s1",instance="d".repeat(64);
const start={session,query:question,turn:"turn",prompt:"prompt"};
const ask={role:"user",content:[{type:"text",text:question}]};
const call={role:"assistant",content:[{type:"tool_use",id:"read",name:"Read",input:{}}]};
const answer={role:"user",content:[{type:"tool_result",tool_use_id:"read",content:"fake output"}]};

test("a gateway tied to a different working directory cannot spend a live offer",async()=>{
  const {f,client,c}=await prepare();
  const other=new Client(c.c,c.state,{project:"/other-worktree"});
  try{
    arm(client,start,instance);
    expect(await prepareMessages(other,session,instance,{messages:[structuredClone(ask)]})).toBe(false);
    expect(await prepareMessages(client,session,instance,{messages:[structuredClone(ask)]})).toBe(true);
  }finally{other.close();f.close()}
});

test("Codex requires a matching native turn, root thread and exact text, with a separate host placement receipt",async()=>{
  const {f}=await prepare();
  const c=await f.bind("codex");
  try{
    const {createCodexRequests}=await import("../plugins/codex/requests.ts");
    const gateway=createCodexRequests(c.home,c.home);
    const client=new Client(c.c,c.state,{project:c.home});
    try{
      const turn="native-1",body={input:[{type:"message",role:"user",content:[{type:"input_text",text:question}]}]};
      const meta={session_id:session,thread_id:session,request_kind:"turn",turn_id:turn,root_turn_id:turn};
      const request=(extra={},payload:any=body,headers={})=>gateway.prepare(new Headers({"session-id":session,
        "thread-id":session,"x-codex-turn-metadata":JSON.stringify({...meta,...extra}),...headers}),payload);
      expect(await request()).toBeUndefined();
      expect(authorizeTurn(client,{session,turn:"signed",project:c.home,text:question,occurred_at:new Date().toISOString(),
        visibility:"shared"})).toBe(true);
      await codexHook(client,{hook_event_name:"UserPromptSubmit",session_id:session,turn_id:turn,cwd:c.home,prompt:question},
        gateway.env.ATLAS_RELAY_INSTANCE);
      for(const change of [{turn_id:"other",root_turn_id:"other"},{thread_id:"other"},{root_turn_id:"parent"},
        {request_kind:"summary"},{session_id:"other"}])expect(await request(change)).toBeUndefined();
      for(const change of [{"session-id":"different"},{"thread-id":"other"},{"x-codex-turn-metadata":"["},
        {"origin":"https://example.invalid"}])expect(await request({},body,change)).toBeUndefined();
      expect(await request({},{input:[{role:"user",content:"wrong"}]})).toBeUndefined();
      expect(await request({},{input:[...body.input,{role:"user",content:question+"!"}]})).toBeUndefined();
      expect(f.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(0);
      const prepared=await request();
      expect(prepared?.body.input[0].content[0].text).toContain("bergamot");
      expect(JSON.stringify(body)).not.toContain("bergamot");
      expect(await request()).toBeUndefined();
      expect(client.box.status().activity.injected).toBeUndefined();
      expect(prepared?.placed()).toBe(true);
      expect(prepared?.placed()).toBe(false);
      const call={type:"function_call",call_id:"read_1",arguments:"{}"};
      const result={type:"function_call_output",call_id:"read_1",output:"Synthetic reading."};
      const next=(...items:any[])=>request({},{input:[...body.input,...items]});
      for(const chain of [[result],[call],[call,call,result],[call,{...result,call_id:"unpaired"}],
          [call,result,...body.input],[call,result,call,result]])expect(await next(...chain)).toBeUndefined();
      // A stale request from a previous native turn can arrive between the
      // primary call and its legitimate continuation. It cannot spend either.
      expect(await request({turn_id:"previous",root_turn_id:"previous"},
        {input:[...body.input,call,result]})).toBeUndefined();
      const second=await next(call,result);
      expect(second?.body.input[0].content[0].text).toContain("bergamot");
      expect(second?.placed()).toBe(true);
      expect(client.box.status().activity.injected.n).toBe(1);
      expect(client.box.status().activity.placed.n).toBe(2);
      client.box.privacy("project",c.home,true);
      expect(await next(call,result)).toBeUndefined();
    }finally{gateway.close();client.close()}
  }finally{f.close()}
});

async function prepare(){
  const f=await lab(),author=await f.bind("portable"),c=await f.bind("claude-code");
  author.client.capture({session:"other",source:"1",producer:"owner_input",occurred_at:at,text:first,visibility:"shared"});
  await author.client.box.flush();await f.drain();
  return {f,c,client:c.client};
}

test("Messages only inserts for exact approved input followed by complete paired results, with a fresh grant every time",async()=>{
  const {f,client}=await prepare();
  const packets=new Map(),tryIn=(rows:any[])=>prepareMessages(client,session,instance,{messages:structuredClone(rows)},packets);
  try{
    arm(client,start,instance);
    for(const extra of [{type:"text",text:"question"},{type:"tool_result",content:[]},{type:"image"}])
      expect(await tryIn([{role:"user",content:[extra,...ask.content]}])).toBe(false);
    expect(await prepareMessages(client,"other",instance,{messages:[ask]},packets)).toBe(false);
    expect(await prepareMessages(client,session,"e".repeat(64),{messages:[ask]},packets)).toBe(false);
    expect(await tryIn([{...ask,content:question+" "}])).toBe(false);
    expect(await tryIn([ask])).toBe(true);
    expect(await tryIn([ask])).toBe(false);
    expect(await prepareMessages(client,session,"e".repeat(64),
      {messages:[ask,call,answer]},packets)).toBe(false);
    disarm(client,session,"old");
    for(const rows of [[ask,answer],[ask,call,ask],[ask,call,answer,ask],[ask,call,answer,call,answer],
      [{...ask,content:"other"},call,answer],[ask,call,{role:"user",content:[...answer.content,...ask.content]}],
      [ask,call,{role:"user",content:[{type:"tool_result",tool_use_id:"other"}]}],[ask,ask,call,answer]])
      expect(await tryIn(rows)).toBe(false);
    expect(await tryIn([ask,call,answer])).toBe(true);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n).toBe(1);
    expect(JSON.stringify(client.box.db.query("SELECT * FROM local_state").all())).not.toContain("bergamot");
    f.setOnline(false);
    expect(await tryIn([ask,call,answer])).toBe(false);
    f.setOnline(true);
    disarm(client,session,"prompt");
    expect(await tryIn([ask,call,answer])).toBe(false);
    expect(packets.size).toBe(0);
  }finally{f.close()}
});

test("interrupt during confirmation cannot leak to the closing turn or disarm its replacement",async()=>{
  const {f,client}=await prepare();
  const original=f.app.fetch.bind(f.app);
  let count=0;
  f.app.fetch=async r=>{
    const v=await original(r);
    if(r.url.endsWith("/confirm")&&!count++){
      arm(client,{...start,turn:"turn2",prompt:"prompt2"},instance);
      disarm(client,session,"prompt");
    }
    return v;
  };
  try{
    arm(client,start,instance);
    const body={messages:[structuredClone(ask)]};
    expect(await prepareMessages(client,session,instance,body)).toBe(false);
    expect(body.messages).toEqual([ask]);
    expect(await prepareMessages(client,session,instance,body)).toBe(true);
    expect(JSON.stringify(body.messages)).toContain("bergamot");
    expect(client.box.status().activity.emitted.n).toBe(1);
  }finally{f.close()}
});

test("local relay checks key and Origin, strips local credentials, never follows redirects and leaves the upstream usable offline",async()=>{
  const {f,c,client}=await prepare();
  const observed:any[]=[];
  const sink=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r){
    const sent:Record<string,string>={};r.headers.forEach((value,key)=>sent[key]=value);
    observed.push([r.url,sent,await r.text()]);
    return r.url.endsWith("redirect")?Response.redirect(f.url+"/unexpected"):new Response("ok");
  }});
  const relay=messagesRelay(client,sink.url.origin);
  try{
    expect(()=>messagesRelay(client,f.url)).toThrow();
    expect(()=>messagesRelay(client,"http://example.invalid")).toThrow();
    const url=relay.env.ANTHROPIC_BASE_URL;
    const key=relay.env.ANTHROPIC_CUSTOM_HEADERS.split(": ")[1]!;
    const headers={"x-atlas-local-run":key,"x-claude-code-session-id":session,
      "content-type":"application/json","proxy-authorization":"local","authorization":"Bearer synthetic-upstream"};
    const opts={method:"POST",headers,body:JSON.stringify({messages:[ask]})};
    arm(client,start,relay.instance);
    for(const h of [{...headers,"x-atlas-local-run":"a".repeat(64)},{...headers,origin:"null"},{}])
      expect((await fetch(url+"/v1/messages",{...opts,headers:h})).status).toBe(403);
    expect((await fetch(url+"/v2/messages",opts)).status).toBe(403);
    expect(observed.length).toBe(0);
    expect((await fetch(url+"/v1/messages?beta=true",opts)).status).toBe(200);
    expect(observed[0][2]).toContain("bergamot");
    expect(observed[0][1].authorization).toBe("Bearer synthetic-upstream");
    expect(observed[0][1]["proxy-authorization"]).toBeUndefined();
    for(const secret of [key,c.c.token,c.c.capture_key!])expect(JSON.stringify(observed)).not.toContain(secret);
    expect((await fetch(url+"/v1/redirect",opts)).status).toBe(502);
    arm(client,{...start,turn:"next"},relay.instance);
    f.setOnline(false);
    expect((await fetch(url+"/v1/messages",opts)).status).toBe(200);
    expect(observed.at(-1)[2]).toBe(opts.body);
    expect((await fetch(url+"/v1/messages",{...opts,body:"[bad"})).status).toBe(200);
    expect(observed.at(-1)[2]).toBe("[bad");
    expect(observed).toHaveLength(4);
  }finally{relay.close();sink.stop(true);f.close()}
});

test("portable stdio tools are explicit and read-only and derive the thread from the approved local session",async()=>{
  const {f,c,client}=await prepare();
  const rpc=[["initialize",{}],["tools/list",{}],["tools/call",{name:"remember",arguments:{}}],
    ["tools/call",{name:"recall",arguments:{query:question,thread_id:"someone-else"}}]];
  const data=rpc.map(([method,params],id)=>JSON.stringify({jsonrpc:"2.0",id,method,params})).join("\n")+"\n";
  async function run(){
    const r=await c.run([process.execPath,join(script,"connect.ts"),"mcp",c.file,c.state],data,{ATLAS_MCP_SESSION:session});
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).not.toContain(c.c.token);
    expect(r.out).not.toContain(c.c.capture_key!);
    return r.out.trim().split("\n").map((x:string)=>JSON.parse(x));
  }
  try{
    const blocked=await run();
    expect(blocked[1].result.tools).toEqual([]);
    expect(blocked[3].error.code).toBe(-32602);
    toolsAccess(client,session,"wrong",true);
    expect((await run())[1].result.tools).toEqual([]);
    toolsAccess(client,session,c.home,true);
    const enabled=await run();
    expect(enabled[1].result.tools.map((t:any)=>t.name).sort()).toEqual(["graph","recall","status"]);
    expect(enabled[2].error.code).toBe(-32602);
    expect(enabled[3].result.structuredContent.context).toContain("bergamot");
    expect(enabled[3].result.structuredContent.context).toContain("atlas_evidence");
    expect(f.store.one("SELECT thread_id FROM memory_recalls").thread_id).toBe(client.box.thread(session));
    toolsAccess(client,session,c.home,false);
    expect((await run())[1].result.tools).toEqual([]);
  }finally{f.close()}
});
