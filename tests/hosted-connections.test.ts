import { afterEach, expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { brainFixture } from "../scripts/brain-fixture.ts";
import { App } from "../src/app.ts";
import { BrowserAuth } from "../src/browser-auth.ts";
import { resetDerivedBrain, DERIVED_RESET_CONFIRMATION } from "../src/derived-reset.ts";
import { MemoryWorker } from "../src/memory.ts";
import { type Store } from "../src/store.ts";

const origin="https://atlas.creator.gg", endpoint="/auth/connections", resource=origin+"/mcp";
const identity={issuer:"https://platform.creator.gg",company_id:"fiction",workspace_id:"fixture",user_id:"owner",location_id:"fictional"};
const chat="https://chatgpt.com/connector_platform_oauth_redirect", claude="https://claude.ai/api/mcp/auth_callback";
const dbs:Store[]=[];
afterEach(()=>{ for (const db of dbs.splice(0)) db.close(); });
const json = (r:Response) => r.json() as Promise<any>;
const firstCookie = (r:Response)=>r.headers.getSetCookie()[0].split(";")[0];
const location = (r:Response)=>new URL(r.headers.get("location")!,origin);
const initial = "The Lantern studio moved to Porto.";
const edit = "The Lantern studio moved to Lisbon.";

// Only the identity broker and the explicit synthetic language decisions
// below are test doubles. Requests traverse the real login, issuer, graph,
// MCP handler, memory worker, evidence lifecycle and session revocation.
function fixture(bound=false) {
  const {store,builder,memory}=brainFixture(); dbs.push(store);
  const app=new App(store); app.memory=memory;
  const broker={identity, status:200};
  const tickets=new Map<string,typeof identity>();
  app.browserAuth=new BrowserAuth(store,async(url,init)=>{
    if(url.endsWith("/logout"))return Response.json({ok:true});
    let key=new Headers(init.headers).get("authorization")?.slice(7);
    if(url.endsWith("/exchange")){
      key="cat_"+String(tickets.size+1).padStart(43,"0");
      tickets.set(key,broker.identity);
    }
    return Response.json({grant_token:key,identity:{...tickets.get(key!),workspace_name:"Fictional studio"},
      expires_at:Date.now()+86_400_000},{status:broker.status});
  });
  const bind=()=>app.browserAuth.bind({identity,principal_ids:[builder.id],expected_unbound:true,atlas_workspace_id:builder.workspace_id});
  if (bound) bind();
  const call=(path:string,headers:Record<string,string>={},body?:unknown)=>{
    const form=body instanceof URLSearchParams;
    return app.fetch(new Request(origin+path,{headers:{...(body!==undefined&&!form?{"Content-Type":"application/json"}:{}),...headers},
      ...(body!==undefined?{method:"POST",body:form?body:JSON.stringify(body)}:{})}));
  };
  async function login(who=identity) {
    broker.identity=who;
    const start=await call("/auth/login?target=connect");
    expect(start.status).toBe(303);
    const callback=await call("/auth/callback",{Origin:"https://agents.creator.gg",Cookie:firstCookie(start)},
      new URLSearchParams({ticket:"caticket_"+"t".repeat(43),state:location(start).searchParams.get("state")!}));
    expect(callback.status).toBe(303);
    expect(location(callback).pathname).toBe("/connect");
    const cookie=firstCookie(callback);
    const {view_context}=await json(await call(endpoint,{Cookie:cookie}));
    expect(view_context).toMatch(/^[a-f0-9]{64}$/);
    const req=(suffix="",body?:unknown,headers={})=>call(endpoint+suffix,
      {Origin:origin,Cookie:cookie,"X-Atlas-View-Context":view_context,...headers},body);
    const view=async (suffix="")=>{
      const response=await req(suffix);expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      return json(response);
    };
    const post=async (suffix:string,body:unknown,status=200)=>{
      const r=await req("/"+suffix,body);
      expect(r.status).toBe(status);
      const b=await json(r);
      if(status===200)expect(b).toEqual({ok:true});
      else expect(b.error.code).toBeTruthy();
    };
    return {cookie,view_context,req,view,post};
  }
  async function connect(cookie:string,agent:string,scope:string,redirect_uri=chat){
    const registration=await call("/oauth/register",{},{redirect_uris:[redirect_uri],token_endpoint_auth_method:"none"});
    expect(registration.status).toBe(201);
    const {client_id}=await json(registration),code_verifier="z".repeat(64);
    const authorize=await call("/oauth/authorize?"+new URLSearchParams({response_type:"code",client_id,
      redirect_uri,scope:"atlas.read offline_access",state:"isolated",resource,code_challenge_method:"S256",
      code_challenge:createHash("sha256").update(code_verifier).digest("base64url")}));
    expect(authorize.status).toBe(303);
    const Cookie=cookie+"; "+firstCookie(authorize);
    const review=await call(location(authorize).pathname,{Cookie});
    const html=await review.text();
    expect(html).toContain(agent);
    const nonce=/name="nonce" value="([^"]+)"/.exec(html)![1];
    const decision=await call("/oauth/consent",{Cookie,Origin:origin},new URLSearchParams({nonce,decision:"allow",agent,scope}));
    expect(decision.status).toBe(303);
    const returned=location(decision);
    expect(returned.searchParams.get("iss")).toBe(origin);
    expect(returned.origin+returned.pathname).toBe(redirect_uri);
    const access=await call("/oauth/token",{},new URLSearchParams({client_id,code:returned.searchParams.get("code")!,
      code_verifier,redirect_uri,resource,grant_type:"authorization_code"}));
    expect(access.status).toBe(200);
    const {access_token}=await json(access);
    const rpc=(name:string,args:any)=>call("/mcp",{Authorization:"Bearer "+access_token},
      {jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}});
    const tool=async(name:string,args:any)=>{
      const r=await rpc(name,args);expect(r.status).toBe(200);
      return (await json(r)).result;
    };
    return {rpc,tool};
  }
  const worker=new MemoryWorker(store,{
    async curate(i){
      const city=i.event.content===initial?"Porto":i.event.content===edit?"Lisbon":null;
      const scope=store.one("SELECT sharing FROM hosted_notebooks WHERE principal_id=(SELECT principal_id FROM memory_events WHERE event_id=? LIMIT 1)",i.event.event_id);
      if (!city) return {decisions:[{kind:"nothing"}]};
      return {decisions:[{kind:"assertion",subject:"Lantern studio",predicate:"based_in",object:city,
        scope:scope.sharing==="private"?"agent:"+i.event.agent_id:"user:alex",valid_from:i.event.occurred_at,
        valid_to:null,importance:0.8,confidence:0.95,evidence_event_ids:[i.event.event_id]}]};
    }, async embed(){return {model:"disabled",vectors:[]}}
  });
  return {store,app,call,bind,broker,builder,login,connect,worker};
}

test("one hosted notebook, two read-only apps, current citations, correction, withdrawal and disconnection",async()=>{
  const f=fixture(), alex=await f.login();
  expect(await alex.view()).toMatchObject({authenticated:true,workspace:"Fictional studio",agents:[],connections:[],can_share:false,notebook:null});
  await alex.post("enable",{sharing:"personal"},403);
  await alex.post("enable",{sharing:"private"});
  await alex.post("enable",{sharing:"private"});
  await alex.post("enable",{sharing:"personal"},409);
  const {notebook,agents}=await alex.view();
  const agent=notebook.agent, scope="agent:"+agent;
  expect(agents).toEqual([{name:"My notebook",agent_id:agent,scopes:[scope]}]);
  expect(()=>f.bind()).toThrow();
  const account=f.store.one("SELECT * FROM hosted_notebooks");
  expect(f.store.one("SELECT kind,is_admin FROM principals WHERE id=?",account.principal_id)).toEqual({kind:"agent",is_admin:0});
  const id=randomUUID();
  await alex.post("save",{id,revision:1,text:initial});
  await alex.post("save",{id,revision:1,text:initial});
  expect((await alex.view()).notebook.entries).toMatchObject([{text:initial,id,revision:1,status:"queued",learned:0}]);
  const gpt=await f.connect(alex.cookie,agent,scope);
  const claudeClient=await f.connect(alex.cookie,agent,scope,claude);
  const q={query:"Where is Lantern based?"};
  expect((await gpt.tool("search",q)).structuredContent.results).toEqual([]);
  expect(await f.worker.runOnce()).toBe(true);
  const data=await alex.view();
  expect(data.connections).toHaveLength(2);
  expect(data.notebook.entries).toMatchObject([{text:initial,status:"succeeded",learned:1}]);
  const matches=(await gpt.tool("search",q)).structuredContent.results;
  expect(matches).toHaveLength(1);
  const ref=matches[0].id;
  expect((await claudeClient.tool("fetch",{id:ref})).structuredContent.text).toContain("Porto");
  const citation="/source?agent="+agent+"&id="+ref;
  expect(await alex.view(citation)).toMatchObject({id:ref,agent,scope,object:"Porto",sources:[{role:"user"}]});
  expect((await f.call("/v1/memory/graph",{Cookie:alex.cookie,Origin:origin},{agent_id:agent})).status).toBe(200);
  expect((await f.call("/v1/events",{Cookie:alex.cookie,Origin:origin},{agent_id:agent})).status).toBe(403);
  const other=await f.login({...identity,user_id:"different"});
  expect((await other.req(citation)).status).toBe(403);
  await other.post("withdraw",{id,revision:1},403);
  await other.post("disconnect",{id:data.connections[0].id});
  expect((await alex.view()).connections).toHaveLength(2);
  await alex.post("save",{id,revision:1,text:edit},409);
  await alex.post("save",{id,revision:3,text:edit},409);
  await alex.post("save",{id,revision:2,text:edit});
  expect((await gpt.tool("fetch",{id:ref})).isError).toBe(true);
  expect((await alex.req(citation)).status).toBe(404);
  expect(await f.worker.runOnce()).toBe(true);
  const latest=(await claudeClient.tool("recall",q)).structuredContent.results;
  expect(latest).toHaveLength(1);
  expect(latest[0].text).toContain("Lisbon");
  await alex.post("withdraw",{id,revision:1},409);
  await alex.post("withdraw",{id,revision:2});
  await alex.post("withdraw",{id,revision:2});
  await alex.post("save",{id,revision:4,text:edit},409);
  expect((await alex.view()).notebook.entries).toEqual([]);
  expect((await gpt.tool("search",q)).structuredContent.results).toEqual([]);
  expect(f.store.one("SELECT count(*) AS n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
  const gptGrant=data.connections.find((c:any)=>c.client==="ChatGPT");
  await alex.post("disconnect",{id:gptGrant.id});
  expect((await gpt.rpc("search",q)).status).toBe(401);
  expect((await claudeClient.rpc("search",q)).status).toBe(200);
  await f.call("/auth/logout",{Cookie:alex.cookie,Origin:origin},{});
  expect((await claudeClient.rpc("search",q)).status).toBe(401);
  expect(await alex.view()).toEqual({authenticated:false});
});

test("shared notebook is limited to the existing authorized personal scope",async()=>{
  const f=fixture(true),a=await f.login();
  expect((await a.view()).can_share).toBe(true);
  await a.post("enable",{sharing:"personal"});
  expect(f.bind().idempotent).toBe(true);
  const {notebook:{agent}}=await a.view();
  const c=await f.connect(a.cookie,agent,"user:alex");
  await a.post("save",{id:randomUUID(),revision:1,text:initial});
  const row=f.store.one("SELECT * FROM memory_events");
  expect(f.app.memory.visibility(row.id)).toBe("shared");
  expect(f.store.one("SELECT count(*) AS n FROM memory_grants WHERE principal_id=? AND scope='business:alex'",row.principal_id).n).toBe(0);
  expect(await f.worker.runOnce()).toBe(true);
  const results=(await c.tool("search",{query:"Lantern"})).structuredContent.results;
  expect(results).toHaveLength(1);
  expect(await a.view("/source?id="+results[0].id+"&agent=builder")).toMatchObject({scope:"user:alex",object:"Porto"});
  f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",f.builder.id);
  expect((await a.view()).notebook).toBeNull();
  expect((await c.rpc("search",{query:"Lantern"})).status).toBe(401);
  await a.post("save",{id:randomUUID(),revision:1,text:edit},403);
});

test("canonical public page, discovery and protected JSON have independent audiences",async()=>{
  const f=fixture();
  expect(location(await f.call("/")).pathname).toBe("/connect");
  for (const route of ["/connect","/connect.js","/connect.css","/brain","/inspector"]) {
    const r=await f.call(route);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  }
  expect((await json(await f.call("/.well-known/oauth-protected-resource/mcp"))).resource).toBe(resource);
  expect((await f.call("/mcp",{},{jsonrpc:"2.0",id:1,method:"tools/list"})).headers.get("www-authenticate")).toContain("resource_metadata=");
  const a=await f.login();
  expect((await f.call("/mcp",{Cookie:a.cookie},{jsonrpc:"2.0",id:1,method:"tools/list"})).status).toBe(401);
  expect((await f.app.fetch(new Request("https://fixture.invalid"+endpoint,{headers:{Cookie:a.cookie}}))).status).toBe(403);
  expect((await a.req("",undefined,{Authorization:"Bearer ignored"})).status).toBe(403);
  expect((await a.req("",undefined,{"Sec-Fetch-Site":"cross-site"})).status).toBe(403);
  expect((await a.req("/enable",{sharing:"private"},{Origin:"https://other.invalid"})).status).toBe(403);
  expect((await f.call(endpoint+"/enable",{Cookie:a.cookie},{sharing:"private"})).status).toBe(403);
  expect((await a.req("/enable",{sharing:"private"},{"Content-Type":"text/plain"})).status).toBe(415);
  expect((await a.req("/enable",{text:"!".repeat(26001)})).status).toBe(413);
  await a.post("enable",{sharing:"private",principal_id:f.builder.id},400);
  await a.post("enable",{sharing:"personal_and_business"},400);
  expect(f.store.one("SELECT count(*) AS n FROM hosted_notebooks").n).toBe(0);
});

test("notebook admits personal statements only, redacts credentials, and cannot replay old generations",async()=>{
  const f=fixture(),a=await f.login();
  await a.post("enable",{sharing:"private"});
  const id=randomUUID(), revision=1;
  for (const text of [" ", "\ud800","a".repeat(4001),"<task-notification>generated delivery</task-notification>",
      "Tool result:\noutput", '{"kind":"command_output","text":"log"}','[{"type":"function_call_output"}]',
      '{"metadata":{"generated_notification":true}}',
      '{"metadata_json":"{\\"type\\":\\"task_event\\"}"}',
      '{"messages":[{"role":"user","content":"hello"},{"role":"assistant","content":"hi"}]}',
      '{"content":[{"type":"tool_result","text":"log"}]}',
      '{"role":"user","content":"hi"}\n{"role":"assistant","content":"hello"}']) {
    await a.post("save",{id,revision,text},400);
  }
  for (const extra of [{role:"assistant"},{workspace_id:f.builder.workspace_id},{metadata:{}},{visibility:"shared"},{agent_id:"builder"}])
    await a.post("save",{id,revision,text:initial,...extra},400);
  expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
  const text="I like seeing a task completed before lunch. password=fictional-secret";
  await a.post("save",{id,revision,text});
  const [{text:entry}]=(await a.view()).notebook.entries;
  expect(entry).toContain("a task completed");
  expect(entry).not.toContain("fictional-secret");
  const row=f.store.one("SELECT * FROM memory_events");
  expect(row.content).toBe(entry);
  expect(f.app.memory.visibility(row.id)).toBe("private");
  expect(()=>f.app.memory.event(f.builder,{...f.app.memory.safeEvent(row),agent_id:"builder"})).toThrow();
  resetDerivedBrain(f.store,DERIVED_RESET_CONFIRMATION);
  expect((await a.view()).notebook.entries).toHaveLength(0);
  await a.post("save",{id,revision:2,text:edit},409);
  await a.post("withdraw",{id,revision},409);
  expect(await f.worker.runOnce()).toBe(false);
});

test("the author can retry a failed current job or replace expired text, and logout preserves queued work",async()=>{
  const f=fixture(),a=await f.login(), id=randomUUID();
  await a.post("enable",{sharing:"private"});
  await a.post("save",{id,revision:1,text:initial});
  await a.post("retry",{id,revision:1},409);
  f.store.run("UPDATE memory_jobs SET status='failed',error_code='fixture'");
  await a.post("retry",{id,revision:1});
  expect((await a.view()).notebook.entries[0].status).toBe("queued");
  await f.call("/auth/logout",{Cookie:a.cookie,Origin:origin},{});
  expect(await f.worker.runOnce()).toBe(true);
  const b=await f.login();
  expect((await b.view()).notebook.entries[0].learned).toBe(1);
  f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL");
  expect((await b.view()).notebook.entries[0]).toMatchObject({text:"",expired:true,learned:1});
  await b.post("retry",{id,revision:1},409);
  await b.post("save",{id,revision:2,text:edit});
  expect((await b.view()).notebook.entries[0]).toMatchObject({text:edit,expired:false,revision:2});
  await b.post("withdraw",{id,revision:2});
  expect(await f.worker.runOnce()).toBe(false);
});

test("bounded notebook pages keep every message reachable and withdrawal remains available at the rate limit",async()=>{
  const f=fixture(),a=await f.login();
  await a.post("enable",{sharing:"private"});
  const ids=Array.from({length:30},()=>randomUUID());
  for (const [n,id] of ids.entries()) await a.post("save",{id,revision:1,text:"My fictional studio is called Lantern "+n+"."});
  const top=(await a.view()).notebook;
  expect(top.entries.length).toBe(20);
  const rest=(await a.view("?before="+top.next_cursor)).notebook;
  expect(rest.entries.length).toBe(10);
  expect(rest.next_cursor).toBeNull();
  expect(new Set([...top.entries,...rest.entries].map(e=>e.id))).toEqual(new Set(ids));
  expect((await a.req("?before="+randomUUID())).status).toBe(409);
  await a.post("save",{id:randomUUID(),revision:1,text:edit},429);
  await a.post("withdraw",{id:top.next_cursor,revision:1});
  expect((await a.req("?before="+top.next_cursor)).status).toBe(409);
});

test("dashboard actions use the Creator session that displayed the notebook audience",async()=>{
  const f=fixture(), earlier=await f.login();
  const {view_context}=await earlier.view();
  expect(view_context).toBe(earlier.view_context);
  expect(view_context).not.toBe(earlier.cookie.split("=")[1]);
  expect(view_context).not.toBe(f.store.one("SELECT token_hash FROM browser_sessions").token_hash);
  expect((await f.call(endpoint+"/enable",{Cookie:earlier.cookie,Origin:origin},{sharing:"private"})).status).toBe(403);
  const current=await f.login({...identity,user_id:"other-writer"});
  expect(current.view_context).not.toBe(view_context);
  const stale={"X-Atlas-View-Context":view_context};
  const changed=async(r:Response)=>{
    expect(r.status).toBe(403);
    expect((await json(r)).error.code).toBe("browser_view_changed");
  };
  await changed(await current.req("/enable",{sharing:"private"},stale));
  expect((await current.view()).notebook).toBeNull();
  await current.post("enable",{sharing:"private"});
  const id=randomUUID(), draft={id,revision:1,text:initial};
  await changed(await current.req("/save",draft,stale));
  expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
  await current.post("save",draft);
  for (const action of ["withdraw","retry","disconnect"]) await changed(await current.req("/"+action,{id},stale));
  await changed(await current.req("",undefined,stale));
  await changed(await current.req("/source?id=missing&agent=default",undefined,stale));
  await changed(await f.call("/auth/logout",{Cookie:current.cookie,Origin:origin,...stale},{}));
  expect((await current.view()).notebook.entries).toMatchObject([{id,text:initial}]);
  const fresh=await f.login({...identity,user_id:"other-writer"});
  expect(fresh.view_context).not.toBe(current.view_context);
  await changed(await fresh.req("/save",{id,revision:2,text:edit},{"X-Atlas-View-Context":current.view_context}));
  expect((await fresh.view()).notebook.entries).toMatchObject([{id,text:initial}]);
});
