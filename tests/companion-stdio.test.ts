import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { App } from "../src/app.ts";
import { hash } from "../src/store.ts";
import { companionFixture, at } from "./companion-fixture.ts";

const entry = join(import.meta.dir,"../plugins/atlas-companion/stdio.ts");
const rpc = (method:string, id?:unknown, params?:unknown) => JSON.stringify({jsonrpc:"2.0",method,id,params})+"\n";
const initialize = (version="2025-11-25") => rpc("initialize",0,{
  clientInfo:{name:"studio",version:"1.0"},capabilities:{},protocolVersion:version,
});
const ready = rpc("notifications/initialized");
const query = "Where is the brass key?";
const call = (id:unknown, args:unknown={query}, name="recall") => rpc("tools/call",id,{name,arguments:args});
const lexical = {endpoint:"http://127.0.0.1:1/mcp",thread_id:"attic",token:"synthetic-only"};

function launch(file:string, verbose="") {
  return Bun.spawn([process.execPath,"--no-env-file",entry], {
    env:{THE_ATLAS_COMPANION_CONFIG:file,BUN_CONFIG_VERBOSE_FETCH:verbose},
    stdin:"pipe",stdout:"pipe",stderr:"pipe",timeout:6000,
  });
}

async function finish(proc:ReturnType<typeof launch>, data:string|Uint8Array) {
  const output = new Response(proc.stdout).text();
  const errors = new Response(proc.stderr).text();
  proc.stdin.write(data);
  await proc.stdin.end();
  const [stdout,stderr,code] = await Promise.all([output,errors,proc.exited]);
  return {stdout,stderr,code};
}

async function exchange(settings:object, data:string|Uint8Array) {
  const dir=mkdtempSync(join(tmpdir(),"atlas-bridge-"));
  try {
    const file=join(dir,"host.json");
    writeFileSync(file,JSON.stringify(settings),{mode:0o600});
    const {code,stdout,stderr}=await finish(launch(file),data);
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(stdout.endsWith("\n")).toBe(true);
    const lines=stdout.trimEnd().split("\n").map(s=>JSON.parse(s));
    expect(lines.every(r=>r.jsonrpc==="2.0" && (!!r.error!==!!r.result) &&
      ((r.error && r.id===undefined) || typeof r.id==="string" || Number.isSafeInteger(r.id)))).toBe(true);
    return {stdout,lines,get:(id:unknown)=>lines.find(r=>r.id===id)};
  } finally { rmSync(dir,{recursive:true}); }
}

const posix = test.skipIf(process.platform==="win32");

// A real host reads results between turns and may have multiple lookups
// outstanding on the same conversation.
async function conversation(settings:object,run:(send:(data:string)=>Promise<void>,read:(id:number)=>Promise<any>)=>Promise<void>) {
  const dir=mkdtempSync(join(tmpdir(),"atlas-stdio-"));
  try {
    const file=join(dir,"host.json");
    writeFileSync(file,JSON.stringify(settings),{mode:0o600});
    const proc=launch(file);
    const stderr=new Response(proc.stderr).text();
    const lines=(async function*(){
      let buffer="";
      const utf8=new TextDecoder(), reader=proc.stdout.getReader();
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        const parts=(buffer+utf8.decode(value,{stream:true})).split("\n");
        buffer=parts.pop()!;
        for(const line of parts) yield JSON.parse(line);
      }
    })();
    const send=async(data:string)=>{proc.stdin.write(data);await proc.stdin.flush();};
    const read=async(id:number)=>{
      const line=await lines.next();
      expect(line.value?.id).toBe(id);
      expect(line.value.error).toBeUndefined();
      return line.value.result;
    };
    try {
      await send(initialize()+ready);
      await read(0);
      await run(send,read);
    } finally { await proc.stdin.end(); }
    expect((await lines.next()).done).toBe(true);
    expect(await proc.exited).toBe(0);
    expect(await stderr).toBe("");
  } finally {rmSync(dir,{recursive:true});}
}

posix("a stdio recording veto survives later calls and errors without changing storage or one-off reads",async()=>{
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  const calls:boolean[]=[];
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r) {
    const args=(await r.clone().json() as any).params.arguments;
    calls.push(args.withhold_history===true);
    if (args.query==="Connection lost") return new Response("private error",{status:503});
    const data=await app.fetch(r);
    if (args.query!=="Missing confirmation") return data;
    const body=await data.json() as any;
    delete body.result.structuredContent.retrieval.history_withheld;
    return Response.json(body);
  }});
  try {
    f.seed("guest",at(1),"The brass key is in the green mug.",
      {kind:"assertion",subject:"Brass key",predicate:"kept_in",object:"green mug"},
      {author_id:"visitor",thread_id:"attic"});
    const settings={endpoint:new URL("/mcp",server.url).href,token:f.owner.token,thread_id:"attic"};
    for (const companion of [true,false]) for (const locked of [true,false]) {
      await conversation({...settings,companion,withhold_history:locked},async(send,read)=>{
        let id=0;
        const ask=async(args:object)=>{
          await send(call(++id,args));
          const result=await read(id);
          expect(result.isError).toBeUndefined();
          return result.content[0].text;
        };
        const one={query,withhold_history:false};
        expect(await ask({query,withhold_history:true})).toBe("");
        await ask({query:"Please don't save this file."});
        expect((await ask(one)).includes("green mug")).toBe(!locked);
        expect(await ask({query:"Please forget me.",token_budget:0,disable_cues:true})).toBe("");
        await ask({query:"You may turn memory back on."});
        for (const q of ["Connection lost","Missing confirmation"]) {
          await send(call(++id,{query:q}));
          const result=await read(id);
          expect(result.isError).toBe(true);
          expect(JSON.stringify(result)).not.toMatch(/green mug|private error/);
        }
        expect(await ask(one)).toBe("");
        expect((await ask({query:"I am grieving. Please just listen."})).includes("Companion simulation")).toBe(companion);
        expect(calls.splice(0)).toEqual([true,locked,locked,locked,true,true,true,true,true]);
      });
    }
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
  } finally {await server.stop(true);f.store.close();}
});

posix("a slow opt-out gates history in either order and allows current-only replies and cancellation",async()=>{
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  try {
    f.seed("guest",at(1),"The brass key is in the green mug.",
      {kind:"assertion",subject:"Brass key",predicate:"kept_in",object:"green mug"},
      {author_id:"visitor",thread_id:"attic"});
    for (const first of ["veto","key","cancel"]) {
      const gate=Promise.withResolvers<void>(), readyKey=Promise.withResolvers<void>();
      const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r) {
        const q=(await r.clone().json() as any).params.arguments.query;
        const data=await app.fetch(r);
        if (q===query) readyKey.resolve();
        if (first==="veto" ? q==="Stop recording." : q===query) await gate.promise;
        return data;
      }});
      const settings={endpoint:new URL("/mcp",server.url).href,token:f.owner.token,thread_id:"attic",companion:true};
      try {
        await conversation(settings,async(send,read)=>{
          const veto=call(1,{query:"Stop recording.",token_budget:0});
          await send(first==="veto" ? veto+call(2) : call(2)+veto);
          await readyKey.promise;
          if (first==="veto") {
            await send(call(3,{query:"I am grieving. Please just listen.",withhold_history:true}));
            expect((await read(3)).content[0].text).toContain("Companion simulation");
            gate.resolve();
          }
          expect((await read(1)).content[0].text).toBe("");
          if (first==="cancel") {
            await send(rpc("notifications/cancelled",undefined,{requestId:2})+rpc("ping",4));
            expect(await read(4)).toEqual({});
          }
          gate.resolve();
          if (first!=="cancel") {
            const stale=await read(2);
            expect(stale.isError).toBe(true);
            expect(JSON.stringify(stale)).not.toContain("green mug");
          }
          await send(call(5,{query,withhold_history:false}));
          expect((await read(5)).content[0].text).toBe("");
        });
      } finally {gate.resolve();await server.stop(true);}
    }
  } finally {f.store.close();}
},10000);

posix("stdio reads live authorized Atlas packets with a fixed guest conversation, explicit owner mapping and opt-out",async()=>{
  const f=companionFixture();
  const app=new App(f.store);
  app.memory=f.memory;
  const requests:any[]=[];
  const original=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r) {
    const body=await r.clone().json() as any;
    requests.push({path:new URL(r.url).pathname,method:body.method,name:body.params?.name,
      args:body.params?.arguments,guest:r.headers.has("x-atlas-unverified-speaker")});
    return app.fetch(r);
  }});
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const settings={endpoint:new URL("/mcp",server.url).href,token:f.owner.token,thread_id:"attic"};
    const fact={kind:"assertion" as const,subject:"Brass key",predicate:"kept_in"};
    f.seed("owner",at(1),"The brass key is in the cedar box.",{...fact,object:"cedar box"});
    f.seed("guest",at(1),"The brass key is in the green mug.",{...fact,object:"green mug"},
      {author_id:"visitor",thread_id:"attic"});
    f.seed("other",at(1),"The brass key is in the blue jar.",{...fact,object:"blue jar"},
      {author_id:"visitor",thread_id:"porch"});
    const listen={query:"I’m grieving. Please just listen."};
    const commands=initialize()+ready+rpc("tools/list",1)+call(2)+call(3,listen)+
      call(4,{...listen,disable_cues:true})+call(5,{query,token_budget:0});
    for (const companion of [false,true]) {
      const {get,stdout,lines}=await exchange(companion?{...settings,companion}:settings,commands);
      expect(lines).toHaveLength(6);
      expect(get(1).result.tools.map((tool:any)=>tool.name)).toEqual(["recall"]);
      expect(get(1).result.tools[0].annotations.readOnlyHint).toBe(true);
      expect(!!get(1).result.tools[0].inputSchema.properties.reply_style).toBe(companion);
      expect(get(2).result.content[0].text).toContain("green mug");
      expect(get(3).result.content[0].text.includes("Companion simulation")).toBe(companion);
      for (const id of [4,5]) expect(get(id).result).toEqual({content:[{type:"text",text:""}]});
      const separate=await exchange({...settings,companion},initialize()+ready+
        call(6,{query,withhold_history:true})+call(7,{query,withhold_history:1}));
      expect(separate.get(6).result).toEqual({content:[{type:"text",text:""}]});
      expect(separate.get(7).result.isError).toBe(true);
      expect(stdout.includes(f.owner.token)).toBe(false);
      expect(stdout).not.toMatch(/cedar box|blue jar|attic|structuredContent|recall_id|grounding|memory_id|companion-v1/);
    }
    expect(requests).toHaveLength(10);
    expect(requests.every(r=>r.path==="/mcp" && r.method==="tools/call" && r.name==="recall" && r.guest &&
      r.args.thread_id==="attic" && r.args.embedding_wait_ms===0)).toBe(true);
    const styled={query:"Quiero que me escuches.",reply_style:"listen"};
    const calls=initialize()+ready+call(1,styled)+call(2,{...styled,disable_cues:true})+call(3,{...styled,reply_style:"admin"});
    const controlled=await exchange({...settings,companion:true},calls);
    expect(controlled.get(1).result.content[0].text).toContain("Companion simulation");
    for (const id of [2,3]) expect(controlled.get(id).result.isError).toBe(true);
    expect((await exchange(settings,calls)).get(1).result.isError).toBe(true);
    expect(requests).toHaveLength(11);
    const owner={...settings,unverified_speaker:false};
    await conversation({...owner,thread_id:"desk"},async(send,read)=>{
      await send(call(1)+call(2));
      for (const id of [1,2]) expect((await read(id)).content[0].text).toContain("cedar box");
      expect(requests.slice(11).map(r=>r.method)).toEqual(["ping","tools/call","tools/call"]);
      delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      await send(call(3));
      expect((await read(3)).isError).toBe(true);
    });
    // A fresh owner launch with an accidentally reused guest thread
    // must reject a missing mapping before sending the question.
    const before=requests.length;
    const missing=await exchange(owner,initialize()+ready+call(1)+call(2));
    for (const id of [1,2]) expect(missing.get(id).result.isError).toBe(true);
    expect(missing.stdout).not.toMatch(/cedar box|green mug|blue jar/);
    expect(requests.slice(before).map(r=>r.method)).toEqual(["ping"]);
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(3);
    f.remove("guest");
    expect((await exchange(settings,initialize()+ready+call(1))).get(1).result.content[0].text).toBe("");
  } finally {
    if (original===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=original;
    await server.stop(true);
    f.store.close();
  }
},10000);

posix("stdio reuses a provisioned private agent file and checks the destination before conversation",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-host-"));
  const credential_file=join(dir,"finch.credentials.json");
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const requests:string[]=[], guestReads:boolean[]=[];
  let leaked=false;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r){
    const body=await r.clone().json() as any;
    const name=body.params?.name ?? body.method;
    requests.push(name);
    if (name==="recall") guestReads.push(r.headers.get("x-atlas-unverified-speaker")==="true");
    if (name!=="recall" && /private-room|grieving|brass key/.test(JSON.stringify(body))) leaked=true;
    return app.fetch(r);
  }});
  const key={url:server.url.origin,agent_id:"finch",name:"Synthetic",token:crypto.randomUUID()};
  const config={credential_file,thread_id:"private-room",companion:true};
  const listen={query:"I’m grieving. Please just listen."};
  const connect=(options:object={},commands=call(1,listen))=>
    exchange({...config,...options},initialize()+ready+commands);
  try {
    f.memory.provision(f.actor,{agent_id:key.agent_id,name:key.name,token_hash:hash(key.token)});
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/finch";
    writeFileSync(credential_file,JSON.stringify(key),{mode:0o600});
    const local=await connect({},rpc("tools/list",1)+call(2,{query,credential_file}));
    expect(local.get(1).result.tools.map((tool:any)=>tool.name)).toEqual(["recall"]);
    expect(local.get(2).result.isError).toBe(true);
    expect(requests).toHaveLength(0);
    const guest=await connect({},call(1,listen)+call(2,listen)+call(3)+
      rpc("notifications/cancelled",undefined,{requestId:3}));
    expect(guest.stdout.includes(key.token) || guest.stdout.includes(dir)).toBe(false);
    expect(guest.get(1).result.content[0].text).toContain("Companion simulation");
    expect(guest.get(2).result.content[0].text).toContain("Companion simulation");
    expect(guest.get(3)).toBeUndefined();
    expect(requests.splice(0)).toEqual(["ping","status","recall","recall"]);
    const owner={unverified_speaker:false,agent_id:"finch",workspace_id:f.actor.workspace_id};
    expect((await connect(owner)).get(1).result.content[0].text).toContain("Companion simulation");
    expect(requests.splice(0)).toEqual(["ping","status","recall"]);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    const mismatch=async (options:object)=>{
      const failure=await connect(options);
      expect(failure.get(1).result.isError).toBe(true);
      expect(failure.stdout.includes(key.token) || failure.stdout.includes(dir)).toBe(false);
      expect(requests.splice(0)).toEqual(["ping","status"]);
    };
    await mismatch(owner);
    await mismatch({workspace_id:"elsewhere"});
    writeFileSync(credential_file,JSON.stringify({...key,agent_id:"different"}));
    await mismatch({});
    expect(leaked).toBe(false);
    expect(guestReads).toEqual([true,true,false]);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    await server.stop(true);
    f.store.close();
    rmSync(dir,{recursive:true});
  }
});

posix("stdio negotiates versions, ignores notifications, rejects model overrides and never forwards non-recall tools",async()=>{
  let calls=0;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(){calls++;return new Response("unavailable",{status:503});}});
  try {
    const settings={...lexical,endpoint:new URL("/mcp",server.url).href};
    const bad=[{thread_id:"hidden"},{unverified_speaker:false},{companion:true},{agent_id:"wren"},
      {endpoint:"https://example.invalid/mcp"},{token:"test"},{recent_context:[]},{embedding_wait_ms:1},
      {query:""},{query:1},{query:"x".repeat(16001)},{token_budget:0.5},{token_budget:4001},
      {token_budget:null},{token_budget:-1},{disable_cues:"true"}];
    const methods=["remember","forget","graph","status","RECALL"];
    const {lines,get,stdout}=await exchange(settings,
      rpc("tools/list","before")+rpc("initialize","bad",{})+initialize("unknown")+rpc("tools/list","waiting")+ready+
      ready+rpc("initialize","again",{})+call(undefined)+rpc("notifications/cancelled",undefined,{requestId:0})+
      rpc("ping","ping")+rpc("unrecognized",10)+call(null)+rpc("tools/call",11,{name:"recall",arguments:{query},task:{}})+
      bad.map((args,i)=>call(20+i,{query,...args})).join("")+methods.map((name,i)=>call(50+i,{},name)).join(""));
    expect(calls).toBe(0);
    expect(lines).toHaveLength(9+bad.length+methods.length);
    expect(get(0).result.protocolVersion).toBe("2025-11-25");
    for (const id of ["before","waiting"]) expect(get(id).error.code).toBe(-32002);
    expect(get("bad").error.code).toBe(-32602);
    expect(get("again").error.code).toBe(-32600);
    expect(get(undefined).error.code).toBe(-32600);
    expect(get(10).error.code).toBe(-32601);
    expect(get(11).error.code).toBe(-32602);
    expect(get("ping").result).toEqual({});
    for (const i of bad.keys()) expect(get(i+20).result.isError).toBe(true);
    for (const i of methods.keys()) expect(get(i+50).error.code).toBe(-32602);
    expect(stdout).not.toContain("hidden");
    expect((await exchange(settings,initialize("2025-06-18"))).get(0).result.protocolVersion).toBe("2025-06-18");
  } finally {await server.stop(true);}
});

posix("stdio resynchronizes after a long or invalid frame and does not echo upstream errors",async()=>{
  let received="";
  const server=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(r){
    received=(await r.json() as any).params.arguments.query;
    return new Response("sensitive server detail",{status:403});
  }});
  try {
    const secret="private words "+("🌺".repeat(7900))+"\nทดสอบ";
    const data=Buffer.concat([Buffer.from(initialize()+ready+"not-json\n"), Buffer.from([0xff,10]),
      Buffer.from("x".repeat(280_000)+rpc("ping","oversize")),Buffer.from(rpc("ping","ok")+call(1,{query:secret}))]);
    const {lines,get,stdout}=await exchange({...lexical,endpoint:new URL("/mcp",server.url).href},data);
    expect(lines.filter(r=>r.error).map(r=>r.error.code)).toEqual([-32700,-32700,-32600]);
    expect(get("ok").result).toEqual({});
    expect(received===secret).toBe(true);
    expect(get(1).result.isError).toBe(true);
    expect(stdout).not.toMatch(/private words|sensitive server detail|synthetic-only|oversize|🌺/);
  } finally {await server.stop(true);}
});

posix("stdio caps parallel lookups, suppresses cancelled replies and bounds stalled requests",async()=>{
  let started=0;
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(){
    started++;
    return new Promise<Response>(()=>{});
  }});
  try {
    const {get,lines}=await exchange({...lexical,endpoint:new URL("/mcp",server.url).href,read_timeout_ms:200},
      initialize()+ready+call(1)+call(2)+call(3)+call(4)+call(5)+
      rpc("notifications/cancelled",undefined,{requestId:1})+rpc("ping",6));
    expect(started).toBeGreaterThanOrEqual(3);
    expect(started).toBeLessThanOrEqual(4);
    expect(get(1)).toBeUndefined();
    expect(get(5).result.content[0].text).toContain("busy");
    expect(get(6).result).toEqual({});
    expect(lines.indexOf(get(6))).toBeLessThan(lines.indexOf(get(2)));
    for(const id of [2,3,4]) expect(get(id).result.isError).toBe(true);
  } finally {await server.stop(true);}
});

posix("a verbose host cannot log the credential or query and redirects do not reach a second endpoint",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-redirect-"));
  let requests=0,redirected=0;
  const target=Bun.serve({hostname:"127.0.0.1",port:0,fetch(){redirected++;return new Response("denied",{status:403});}});
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(){
    requests++;
    return new Response("redirect",{status:307,headers:{location:new URL("/mcp",target.url).href}});
  }});
  try {
    const file=join(dir,"host.json");
    writeFileSync(file,JSON.stringify({...lexical,endpoint:new URL("/mcp",server.url).href}),{mode:0o600});
    for (const verbose of ["true","1","curl"]) {
      const {code,stderr,stdout}=await finish(launch(file,verbose),initialize()+ready+call(1));
      expect(code).toBe(0);
      expect(stderr.length).toBe(0);
      expect(stdout).not.toContain(query);
      expect(stdout).not.toContain(lexical.token);
      expect(JSON.parse(stdout.trimEnd().split("\n").at(-1)!).result.isError).toBe(true);
    }
    expect(requests).toBe(3);
    expect(redirected).toBe(0);
  } finally {
    await server.stop(true);
    await target.stop(true);
    rmSync(dir,{recursive:true});
  }
});

posix("stdio fails closed before serving for unsafe settings, malformed files, oversized credentials and symlinks",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-config-"));
  try {
    const file=join(dir,"private.json"),alias=join(dir,"link");
    const refused=async(path:string)=>{
      const {code,stdout,stderr}=await finish(launch(path),initialize());
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).not.toContain(dir);
      expect(stderr).not.toContain(lexical.token);
    };
    await refused(file);
    await refused(dir);
    await refused("./private.json");
    writeFileSync(file,JSON.stringify(lexical),{mode:0o600});
    symlinkSync(file,alias);
    await refused(alias);
    chmodSync(file,0o644);
    await refused(file);
    chmodSync(file,0o600);
    for (const value of [lexical.token,"x".repeat(16_385), ...[
      {thread_id:" "},{endpoint:"http://example.invalid/mcp"},{token:""},{companion:"yes"},
      {companion_curation:true},{unverified_speaker:0},{read_timeout_ms:0},{embedding_wait_ms:3001},{fetch:{}},
      {withhold_history:"false"},{withhold_history:null},
    ].map(extra=>JSON.stringify({...lexical,...extra}))]) {
      writeFileSync(file,value);
      await refused(file);
    }
    const credential_file=join(dir,"agent.json"), link=join(dir,"agent-link");
    const settings={credential_file,thread_id:"attic"};
    const key={url:"http://127.0.0.1:1",token:lexical.token,agent_id:"wren"};
    writeFileSync(credential_file,JSON.stringify(key),{mode:0o600});
    symlinkSync(credential_file,link);
    for (const extra of [{credential_file:link},{credential_file:"agent.json"},{credential_file:dir},
      {credential_file:join(dir,"missing")},{endpoint:lexical.endpoint},{token:lexical.token},
      {agent_id:"wrong"},{workspace_id:""},{workspace_id:false}]) {
      writeFileSync(file,JSON.stringify({...settings,...extra}));
      await refused(file);
    }
    writeFileSync(file,JSON.stringify(settings));
    chmodSync(credential_file,0o644);
    await refused(file);
    chmodSync(credential_file,0o600);
    for (const extra of [{url:"https://example.invalid/path"},{url:"http://example.invalid"},
      {url:"http://name@127.0.0.1"},{url:key.url+"?q"},{url:key.url+"#x"},{url:"http://127.0.0.1:0"},
      {url:null},{agent_id:undefined},{agent_id:"../wren"},{token:""},{name:"x".repeat(16_385)},
      {unverified_speaker:false}]) {
      writeFileSync(credential_file,JSON.stringify({...key,...extra}));
      await refused(file);
    }
  } finally {rmSync(dir,{recursive:true});}
});
