// Exercise Wrangler's deployment artifact with synthetic identities and the
// programmed HTTP provider responses. No test-only routes exist in the Worker.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {syntheticProviders} from "./native-provider-fixture.ts";

type Host = {url:string; stop():Promise<string>};
const atlas="https://atlas.creator.gg",agents="https://agents.creator.gg",resource=atlas+"/mcp";
const chat="https://chatgpt.com/connector_platform_oauth_redirect",claude="https://claude.ai/api/mcp/auth_callback";
const sha=(s:string)=>createHash("sha256").update(s);
const json=(r:Response)=>r.json() as Promise<any>;
const location=(r:Response)=>new URL(r.headers.get("location")!,atlas);

async function documentBody(response: Response, scripts: "self" | "none") {
  assert.ok(response.headers.get("content-type")?.startsWith("text/html"));
  assert.equal(response.headers.get("cache-control"),"no-store, no-transform");
  assert.ok(response.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));
  assert.ok(response.headers.get("content-security-policy")?.includes(`script-src-elem '${scripts}'`));
  const html = await response.text();
  const policy = `<meta http-equiv="Content-Security-Policy" content="script-src-elem '${scripts}'; script-src '${scripts}'"`;
  assert.ok(html.split(/<script\b|<\/head>/i)[0].includes(policy));
  if (scripts === "none") assert.doesNotMatch(html, /<script\b/i);
  return html;
}

function cookie(r:Response,kind:string) {
  const value=r.headers.getSetCookie().find(v=>v.startsWith("__Host-atlas_"+kind+"="));
  assert.ok(value&&value.includes("HttpOnly")&&value.includes("Secure")&&value.includes("SameSite=Lax")&&value.includes("Path=/"));
  return value.split(";")[0]!;
}

export async function workerHosted(start:(port:number)=>Promise<Host>) {
  const ticket="caticket_"+"x".repeat(43),grant="cat_"+"y".repeat(43);
  const identity={issuer:"https://platform.creator.gg",company_id:"fixture",workspace_id:"workspace",
    location_id:"studio",user_id:"writer",workspace_name:"Fictional studio"};
  const expiry=Date.now()+86400000;
  let state="",challenge="",exchanged=false,loggedOut=false,checks=0;
  const providers=syntheticProviders(false,async req=>{
    const url=new URL(req.url);
    const denied=()=>new Response(null,{status:403});
    if(url.hostname!=="colorless-mongoose-693.convex.site"||loggedOut)return denied();
    if(url.pathname==="/atlas/exchange"&&req.method==="POST"&&!exchanged){
      const b=await req.json() as any;
      if(!state||b.state!==state||b.ticket!==ticket||sha(b.verifier).digest("hex")!==challenge)return denied();
      exchanged=true;
      return Response.json({grant_token:grant,identity,expires_at:expiry});
    }
    if(!exchanged||req.headers.get("authorization")!=="Bearer "+grant)return denied();
    if(url.pathname==="/atlas/identity"&&req.method==="GET"){
      checks++;
      return Response.json({identity,expires_at:expiry});
    }
    if(url.pathname==="/atlas/logout"&&req.method==="POST"){
      loggedOut=true;
      return Response.json({ok:true});
    }
    return denied();
  });
  let host:Host|undefined;
  // The test-only workerd socket models TLS termination. Fetch only the
  // loopback socket, including on redirects, and preserve the fixed audience.
  async function request(path:string,status=200,headers:Record<string,string>={},body?:unknown) {
    assert.ok(host&&/^http:\/\/127\.0\.0\.1:\d+$/.test(host.url)&&path.startsWith("/"));
    const form=body instanceof URLSearchParams;
    // Do not reuse a stale connection after shutting down the first runtime.
    const r=await fetch(host.url+path,{redirect:"manual",keepalive:false,signal:AbortSignal.timeout(5000),headers:{
      Host:"atlas.creator.gg","X-Forwarded-Proto":"https",...headers,
      ...(body!==undefined&&!form?{"Content-Type":"application/json"}:{})},
      ...(body!==undefined?{method:"POST",body:form?body:JSON.stringify(body)}:{})});
    assert.equal(r.status,status,"Hosted "+path.split("?")[0]+" returned "+r.status);
    return r;
  }
  const browser:Record<string,string>={Cookie:"",Origin:atlas,"Sec-Fetch-Site":"same-origin"};
  const overview=async()=>json(await request("/auth/connections",200,browser));
  const change=async(action:string,body:unknown)=>assert.deepEqual(
    await json(await request("/auth/connections/"+action,200,browser,body)),{ok:true});
  async function learned(id:string,revision:number){
    const until=performance.now()+14000;
    let current;
    do {
      current=(await overview()).notebook.entries[0];
      if(!["queued","running"].includes(current.status))break;
      await Bun.sleep(75);
    }while(performance.now()<until);
    assert.equal(current.id,id);
    assert.equal(current.revision,revision);
    assert.equal(current.status,"succeeded");
    assert.equal(current.learned,1);
  }

  async function connect(redirect_uri:string) {
    const {client_id}=await json(await request("/oauth/register",201,{},
      {redirect_uris:[redirect_uri],token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"]}));
    const code_verifier="s".repeat(64);
    const begin=await request("/oauth/authorize?"+new URLSearchParams({response_type:"code",client_id,redirect_uri,
      scope:"atlas.read offline_access",resource,state:"workerd",code_challenge_method:"S256",
      code_challenge:sha(code_verifier).digest("base64url")}),303);
    assert.equal(location(begin).href,atlas+"/oauth/consent");
    const flow=cookie(begin,"oauth");
    if(!browser.Cookie) {
      const intro=await request("/oauth/consent",200,{Cookie:flow});
      assert.ok((await documentBody(intro,"none")).includes("/auth/login?target=oauth"));
      const login=await request("/auth/login?target=oauth",303,{Cookie:flow});
      const redirect=location(login);
      assert.equal(redirect.origin+redirect.pathname,agents+"/atlas/sign-in");
      state=redirect.searchParams.get("state")!;
      challenge=redirect.searchParams.get("challenge")!;
      const callback=await request("/auth/callback",303,{Origin:agents,"Sec-Fetch-Site":"same-site",
        Cookie:flow+"; "+cookie(login,"login")},new URLSearchParams({ticket,state}));
      assert.equal(location(callback).href,atlas+"/oauth/consent");
      browser.Cookie=cookie(callback,"session");
      const empty=await request("/oauth/consent",200,{Cookie:browser.Cookie+"; "+flow});
      const setup=await documentBody(empty,"none");
      assert.ok(setup.includes('href="/connect"')&&setup.includes('value="create_private"'));
      assert.ok(!setup.includes("Allow read access"));
      const user=await overview();
      assert.deepEqual(user.agents,[]);
      assert.equal(user.notebook,null);
      assert.match(user.view_context,/^[a-f0-9]{64}$/);
      await request("/auth/connections/enable",403,browser,{sharing:"private"});
      browser["X-Atlas-View-Context"]=user.view_context;
      const nonce=/name="nonce" value="([^"]+)"/.exec(setup)![1];
      const created=await request("/oauth/consent",303,{...browser,Cookie:browser.Cookie+"; "+flow},
        new URLSearchParams({nonce,decision:"create_private",setup:"private"}));
      assert.equal(location(created).href,atlas+"/oauth/consent");
      const ready=await overview();
      assert.equal(ready.notebook.sharing,"private");
      assert.deepEqual(ready.connections,[]);
      await change("enable",{sharing:"private"});
    }
    const {notebook:{agent}}=await overview();
    const Cookie=browser.Cookie+"; "+flow;
    const consent=await request("/oauth/consent",200,{Cookie});
    const review=await documentBody(consent,"none");
    assert.ok(review.includes('name="agent" value="'+agent+'"'));
    assert.ok(review.includes('name="scope" value="agent:'+agent+'"'));
    const nonce=/name="nonce" value="([^"]+)"/.exec(review)![1];
    const decision=await request("/oauth/consent",303,{...browser,Cookie},
      new URLSearchParams({nonce,decision:"allow",agent,scope:"agent:"+agent}));
    const callback=location(decision);
    assert.equal(callback.origin+callback.pathname,redirect_uri);
    assert.equal(callback.searchParams.get("iss"),atlas);
    assert.equal(callback.searchParams.get("state"),"workerd");
    const token=async(fields:Record<string,string>)=>json(await request("/oauth/token",200,{},
      new URLSearchParams({client_id,resource,...fields})));
    const pair=await token({grant_type:"authorization_code",code_verifier,redirect_uri,code:callback.searchParams.get("code")!});
    assert.ok(pair.access_token&&pair.refresh_token);
    const rpc=async(method:string,params:object,code=200,access=pair.access_token)=>
      json(await request("/mcp",code,{Authorization:"Bearer "+access},{jsonrpc:"2.0",id:1,method,params}));
    const tool=async(name:string,args:object)=>(await rpc("tools/call",{name,arguments:args})).result;
    const refresh=async()=>{
      const next=await token({grant_type:"refresh_token",refresh_token:pair.refresh_token});
      assert.ok(next.access_token&&next.refresh_token&&next.refresh_token!==pair.refresh_token);
      await rpc("tools/list",{},401);
      Object.assign(pair,next);
    };
    return {rpc,tool,refresh,agent};
  }

  try {
    host=await start(providers.sink.port!);
    assert.equal(location(await request("/",302)).href,atlas+"/connect");
    for(const [path,type] of [["/connect","text/html"],["/connect.js","text/javascript"],["/connect.css","text/css"],
        ["/brain","text/html"],["/inspector","text/html"],["/brand/SpaceGrotesk-variable.ttf","font/ttf"]]){
      const r=await request(path);
      if (type==="text/html") await documentBody(r,"self");
      else assert.ok(r.headers.get("content-type")?.startsWith(type)&& (await r.arrayBuffer()).byteLength>100);
    }
    await documentBody(await request("/auth/callback",400,{Origin:agents},new URLSearchParams()),"none");
    await request("/auth/connections",403,{"X-Forwarded-Proto":"http"});
    assert.equal((await request("/mcp",405)).headers.get("allow"),"POST");
    const unauth=await request("/mcp",401,{},{jsonrpc:"2.0",method:"tools/list",params:{},id:1});
    const metadata="/.well-known/oauth-protected-resource/mcp";
    assert.ok(unauth.headers.get("www-authenticate")?.includes(atlas+metadata));
    assert.equal((await json(await request(metadata))).resource,resource);
    const issuer=await json(await request("/.well-known/oauth-authorization-server"));
    assert.equal(issuer.issuer,atlas);
    assert.equal(issuer.registration_endpoint,atlas+"/oauth/register");
    const grok=await connect("https://www.cursor.com/bot/mcp/oauth/callback");
    const gpt=await connect(chat);
    const tools=(await gpt.rpc("tools/list",{})).result.tools;
    assert.deepEqual(tools.map((tool:any)=>tool.name).sort(),["fetch","recall","search"]);
    assert.ok(tools.every((t:any)=>t.annotations.readOnlyHint));
    const id=crypto.randomUUID();
    const query={query:"What palette does Willow use?"};
    assert.deepEqual((await gpt.tool("search",query)).structuredContent.results,[]);
    await request("/auth/connections/save",400,browser,
      {id,revision:1,text:"<task-notification>test-forbidden-machine-content</task-notification>"});
    assert.equal(providers.calls.length,0);
    await request("/auth/connections/save",403,{...browser,"X-Atlas-View-Context":"old-tab"},
      {id,revision:1,text:"An unsent draft for an earlier session."});
    assert.deepEqual((await overview()).notebook.entries,[]);
    await change("save",{id,revision:1,text:"The Willow project uses the juniper palette."});
    await learned(id,1);
    assert.ok(["durable_candidate","extract","embedding"].every(phase=>providers.phases.includes(phase)));
    const results=(await gpt.tool("search",query)).structuredContent.results;
    assert.equal(results.length,1);
    const ref=results[0].id;
    assert.equal(results[0].url,atlas+"/connect?"+new URLSearchParams({source:ref,agent:gpt.agent}));
    // Reopen the same Durable Object with no in-process state or keys.
    await host.stop();
    host=await start(providers.sink.port!);
    assert.equal((await overview()).view_context,browser["X-Atlas-View-Context"]);
    await gpt.refresh();
    const other=await connect(claude);
    assert.equal(other.agent,gpt.agent);
    const before=checks;
    assert.ok((await other.tool("fetch",{id:ref})).structuredContent.text.includes("juniper palette"));
    assert.equal(checks,before+1);
    const cite="/auth/connections/source?"+new URLSearchParams({id:ref,agent:gpt.agent});
    assert.equal((await json(await request(cite,200,browser))).object,"juniper palette");
    await request(cite,401);
    assert.equal(grok.agent,gpt.agent);
    await grok.refresh();
    const recalled=(await grok.tool("recall",query)).structuredContent.results;
    assert.equal(recalled.length,1);
    assert.equal(recalled[0].id,ref);
    assert.equal(recalled[0].url,results[0].url);
    const {connections}=await overview();
    assert.equal(connections.length,3);
    const connected=connections.find((c:any)=>c.client==="Grok Bot");
    assert.deepEqual(connected.scopes,["agent:"+grok.agent]);
    await change("disconnect",{id:connected.id});
    await grok.rpc("tools/list",{},401);
    await change("save",{id,revision:2,text:"I chose marigold glazing for my private Pomelo project."});
    assert.ok((await gpt.tool("fetch",{id:ref})).isError);
    await request(cite,404,browser);
    await learned(id,2);
    const revised={query:"Pomelo"};
    const [replacement]=(await other.tool("recall",revised)).structuredContent.results;
    assert.ok(replacement.text.includes("marigold glazing"));
    await request("/auth/connections/withdraw",409,browser,{id,revision:1});
    await change("withdraw",{id,revision:2});
    assert.deepEqual((await overview()).notebook.entries,[]);
    assert.ok((await gpt.tool("fetch",{id:replacement.id})).isError);
    assert.deepEqual((await other.tool("recall",revised)).structuredContent.results,[]);
    await change("disconnect",{id:connections.find((c:any)=>c.client==="ChatGPT").id});
    await gpt.rpc("tools/list",{},401);
    await other.rpc("tools/list",{});
    await request("/auth/logout",200,browser,{});
    assert.ok(loggedOut);
    await other.rpc("tools/list",{},401);
    assert.ok(!providers.phases.includes("rejected"));
    return {reopens:1,apps:3,private_setup_before_consent:true,grok_private_recall:true,credential_rotation:true,alarm:true,learned:2,citation:true,correction:true,
      withdrawal:true,disconnect:true,logout:true};
  } finally {
    await host?.stop();
    await providers.sink.stop(true);
  }
}
