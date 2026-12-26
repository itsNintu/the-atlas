import { test, expect } from 'bun:test';
import { NativeLunaWorker, ATLAS_OAUTH_CLIENT_ID, ATLAS_RESPONSES_URL } from '../src/native-luna.ts';
import { chmodSync, linkSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const account = 'account-fixture';
function token(expiresAt: number, accountId = account) {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(expiresAt / 1000), 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url');
  return `header.${payload}.signature`;
}
function sse(model = 'gpt-6-luna') {
  const response = { status: 'completed', model, output: [{ content: [{ type: 'output_text', text: '{"decisions":[]}' }] }], usage: { input_tokens: 12, output_tokens: 3 } };
  return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\ndata: [DONE]\n\n`, { status: 200 });
}
function env(home: string) {
  const old = { home: process.env.THE_ATLAS_CODEX_HOME, model: process.env.THE_ATLAS_EXTRACTION_MODEL };
  process.env.THE_ATLAS_CODEX_HOME = home; process.env.THE_ATLAS_EXTRACTION_MODEL = 'gpt-6-luna';
  return () => { for (const [key, value] of Object.entries(old)) value === undefined ? delete process.env[key === 'home' ? 'THE_ATLAS_CODEX_HOME' : 'THE_ATLAS_EXTRACTION_MODEL'] : process.env[key === 'home' ? 'THE_ATLAS_CODEX_HOME' : 'THE_ATLAS_EXTRACTION_MODEL'] = value; };
}

test('direct OAuth HTTP/SSE uses no tools and validates the exact model and output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-native-luna-')), restore = env(dir), now = Date.parse('2026-11-08T00:00:00Z'), access = token(now + 3600_000);
  writeFileSync(join(dir, 'auth.json'), JSON.stringify({ tokens: { access_token: access, refresh_token: 'refresh-old', account_id: account } }), {mode:0o600});
  const calls: any[] = [];
  const fetcher = async (url: any, init: any) => { calls.push({ url, init }); return sse(); };
  try {
    const worker = new NativeLunaWorker({ fetch: fetcher as any, now: () => now, home: dir });
    const result = await worker.structured({ event: { content: 'fictional evidence' } }, 'Curate memory');
    expect(result.output).toEqual({ decisions: [] });
    expect(result.usage).toMatchObject({ provider: 'atlas_native_oauth_http_sse', model: 'gpt-6-luna', inputTokens: 12, outputTokens: 3 });
    expect(calls).toHaveLength(1); expect(calls[0].url).toBe(ATLAS_RESPONSES_URL);
    expect(calls[0].init.verbose).toBe(false);
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${access}`);
    expect(calls[0].init.headers['ChatGPT-Account-ID']).toBe(account);
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({ model: 'gpt-6-luna', store: false, stream: true, tools: [] });
    expect(body.instructions).toContain('Do not call tools');
    expect(calls[0].init.body).not.toContain('app-server');
  } finally { restore(); rmSync(dir, { recursive: true, force: true }); }
});

test("the dispatch guard runs after sign-in and again before sending a rejected request with a new token", async () => {
  const dir=mkdtempSync(join(tmpdir(),"atlas-native-luna-")),now=Date.now();
  const replace=(ttl:number)=>writeFileSync(join(dir,"auth.json"),JSON.stringify({
    tokens:{access_token:token(now+ttl),refresh_token:"fixture",account_id:account},
  }),{mode:0o600});
  try {
    for (const retry of [false,true]) {
      replace(3600_000);
      const canceled=new Error("source no longer current");
      const calls:string[]=[];
      let live=true;
      const worker=new NativeLunaWorker({
        home:dir,readOnly:false,now:()=>now,
        fetch:(async (url:unknown)=>{
          calls.push(String(url));
          // The account's sign-in was already renewed elsewhere.
          replace(7200_000);
          live=false;
          return new Response(null,{status:401});
        }) as typeof fetch,
      });
      const request=worker.structured({},"Curate memory",()=>{ if (!live) throw canceled; });
      if (!retry) live=false; // sign-in read in progress
      await expect(request).rejects.toBe(canceled);
      expect(calls).toEqual(retry ? [ATLAS_RESPONSES_URL] : []);
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('expired OAuth refreshes once with identity preservation and recovers an abandoned lock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-native-luna-')), restore = env(dir), now = Date.parse('2026-11-08T00:00:00Z'), oldAccess = token(now - 1000), nextAccess = token(now + 7200_000);
  writeFileSync(join(dir, 'auth.json'), JSON.stringify({ tokens: { access_token: oldAccess, refresh_token: 'refresh-old', account_id: account } }), {mode:0o600});
  writeFileSync(join(dir, 'auth.json.refresh.lock'), JSON.stringify({ owner: 'dead', pid: 99999999, created_at: '2026-11-07T00:00:00.000Z' }), {mode:0o600});
  const calls: any[] = [];
  const fetcher = async (url: any, init: any) => {
    calls.push({ url, init });
    if (url === 'https://auth.openai.com/oauth/token') return new Response(JSON.stringify({ access_token: nextAccess, refresh_token: 'refresh-next', expires_in: 7200 }), { status: 200 });
    return sse();
  };
  try {
    const worker = new NativeLunaWorker({ fetch: fetcher as any, now: () => now, home: dir });
    const result = await worker.structured({ event: { content: 'fictional evidence' } }, 'Curate memory');
    expect(result.output).toEqual({ decisions: [] }); expect(calls).toHaveLength(2);
    expect(calls.map(c=>c.init.verbose)).toEqual([false,false]);
    const refresh = JSON.parse(calls[0].init.body);
    expect(refresh).toEqual({ grant_type: 'refresh_token', client_id: ATLAS_OAUTH_CLIENT_ID, refresh_token: 'refresh-old' });
    const persisted = JSON.parse(readFileSync(join(dir, 'auth.json'), 'utf8'));
    expect(persisted.tokens.access_token).toBe(nextAccess); expect(persisted.tokens.refresh_token).toBe('refresh-next');
    expect(persisted.atlas_refresh_ambiguous_at).toBeUndefined();
    expect(() => readFileSync(join(dir, 'auth.json.refresh.lock'))).toThrow();
  } finally { restore(); rmSync(dir, { recursive: true, force: true }); }
});

test('Luna throttling propagates exact bounded reset guidance and a valid token survives an ambiguous refresh marker', async () => {
  const resetAt = 1796696415, resetAfter = 2560406, now = resetAt * 1000 - resetAfter * 1000;
  const dir = mkdtempSync(join(tmpdir(), 'atlas-native-luna-')), restore = env(dir), access = token(now + 3600_000);
  writeFileSync(join(dir, 'auth.json'), JSON.stringify({ atlas_refresh_ambiguous_at: '2026-11-07T23:00:00.000Z', tokens: { access_token: access, refresh_token: 'refresh-old', account_id: account } }), {mode:0o600});
  try {
    const response = new Response('sensitive upstream body must not persist', { status: 429, headers: {
      'Retry-After': '60',
      'x-codex-primary-reset-at': String(resetAt),
      'x-codex-primary-reset-after': String(resetAfter),
    } });
    const worker = new NativeLunaWorker({ fetch: (async () => response) as any, now: () => now, home: dir });
    await expect(worker.structured({}, 'Curate memory')).rejects.toMatchObject({
      code: 'native_quota', retryable: true,
      details: {
        upstream_status: 429, upstream_category: 'provider_capacity',
        retry_after_ms: 60_000, primary_reset_after_ms: 2_560_406_000,
        reset_at_ms: 1_796_696_415_000, hold_until_ms: 1_796_696_415_000,
      },
    });
  } finally { restore(); rmSync(dir, { recursive: true, force: true }); }
});

test("a completed stream admits only structured assistant output, with a bounded error on malformed or duplicate frames",async()=>{
  const {parseNativeStream,bounded}=await import("../src/native-luna.ts");
  const event=(v:any)=>"data: "+JSON.stringify(v)+"\n\n";
  const delta=event({type:"response.output_text.delta",delta:'{"decisions":[]}'});
  const finish=(output?:any)=>event({type:"response.completed",response:{model:"fixture",status:"completed",output}});
  const content=[{type:"output_text",text:'{"decisions":[]}'}];
  expect(parseNativeStream(delta+finish(),"fixture").value).toEqual({decisions:[]});
  expect(parseNativeStream(finish([{type:"reasoning",summary:[]},{type:"message",role:"assistant",content}]),"fixture")
    .value).toEqual({decisions:[]});
  for(const stream of [event(null),event({type:"response.output_text.delta",delta:{}}),delta+finish()+finish(),
    delta+finish({}),delta+finish([{type:"function_call",content}]),finish([{role:"user",content}]),
    finish([{content:[...content,{type:"refusal"}]}]),finish([null]),finish([{content:[{type:"output_text",text:0}]}])]){
    try{parseNativeStream(stream,"fixture");throw Error("unexpected native acceptance")}
    catch(e:any){expect(e).toMatchObject({status:503,retryable:true});expect(e.code).toMatch(/^native_invalid_/)}
  }
  await expect(bounded(new Response(Uint8Array.of(255)),16)).rejects.toMatchObject({code:"native_invalid_response"});
});

test("read-only OAuth never refreshes, retries a 401, writes an ambiguity marker or reclaims a lock",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-read-only-"));
  const restore=env(dir);
  const now=Date.parse("2026-11-08T00:00:00Z");
  const file=join(dir,"auth.json"),lock=file+".refresh.lock";
  const setting=process.env.THE_ATLAS_OAUTH_READ_ONLY;
  try {
    for(const fromEnv of [false,true]) for(const seconds of [-1,59,60,3600]) {
      process.env.THE_ATLAS_OAUTH_READ_ONLY=String(fromEnv);
      const raw=JSON.stringify({tokens:{access_token:token(now+seconds*1000),refresh_token:"test-refresh",account_id:account}});
      const originalLock=JSON.stringify({owner:"old",pid:99999999,created_at:"2026-11-06T12:00:00Z"});
      writeFileSync(file,raw,{mode:0o600});writeFileSync(lock,originalLock,{mode:0o600});
      const calls:string[]=[];
      const worker=new NativeLunaWorker({home:dir,readOnly:!fromEnv,now:()=>now,
        fetch:(async (url:unknown)=>{calls.push(String(url));return new Response(null,{status:401});}) as typeof fetch});
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
      expect(calls).toEqual(seconds>60?[ATLAS_RESPONSES_URL]:[]);
      expect(readFileSync(file,"utf8")).toBe(raw);
      expect(readFileSync(lock,"utf8")).toBe(originalLock);
    }
  } finally {
    if(setting===undefined)delete process.env.THE_ATLAS_OAUTH_READ_ONLY;
    else process.env.THE_ATLAS_OAUTH_READ_ONLY=setting;
    restore();rmSync(dir,{recursive:true,force:true});
  }
});

test("read-only OAuth accepts a private replacement for the same account and refuses an unsafe or different sign-in",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-external-"));
  const now=Date.parse("2026-11-08T00:00:00Z");
  const file=join(dir,"auth.json");
  const write=(name:string,n:number)=>writeFileSync(file,JSON.stringify({tokens:{
    access_token:token(now+n*3600_000,name),refresh_token:"unit",account_id:name}}),{mode:0o600});
  const calls:string[]=[];
  const worker=new NativeLunaWorker({home:dir,readOnly:true,now:()=>now,
    fetch:(async (url:unknown)=>{calls.push(String(url));return sse();}) as typeof fetch});
  try {
    write(account,1);
    await worker.structured({},"synthetic");
    write(account,2);
    await worker.structured({},"synthetic");
    write("switched",3);
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_identity_mismatch"});
    if(process.platform!=="win32") {
      write(account,4);
      chmodSync(file,0o644);
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required"});
      writeFileSync(file+".other",readFileSync(file),{mode:0o600});
      rmSync(file);
      symlinkSync(file+".other",file);
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required"});
    }
    expect(calls).toEqual([ATLAS_RESPONSES_URL,ATLAS_RESPONSES_URL]);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

const tokenUrl="https://auth.openai.com/oauth/token";
const instant=Date.parse("2026-11-08T00:00:00Z");
async function rotation(run:(file:string,home:string,replace:(id:string,hours:number)=>string)=>Promise<void>) {
  const home=mkdtempSync(join(tmpdir(),"atlas-rotation-"));
  const file=join(home,"auth.json");
  const replace=(id:string,hours:number)=>{
    const access=token(instant+hours*3600_000,id);
    writeFileSync(file,JSON.stringify({tokens:{account_id:id,access_token:access,refresh_token:"fixture-"+hours}}),{mode:0o600});
    return access;
  };
  try {await run(file,home,replace);}
  finally {rmSync(home,{recursive:true,force:true});}
}

test("bad subscription headers block readiness and dispatch without touching the sign-in",()=>rotation(async(file,home)=>{
  let sends=0;
  const worker=new NativeLunaWorker({home,readOnly:true,now:()=>instant,
    fetch:(async()=>{sends++;throw Error("unexpected request");}) as unknown as typeof fetch});
  for (const access_token of ["bad "+token(instant+3600_000),token(instant+3600_000,"account\nsecond")]) {
    const raw=JSON.stringify({access_token,refresh_token:"fixture"});
    writeFileSync(file,raw,{mode:0o600});
    expect(await worker.ready()).toBe(false);
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_identity_invalid"});
    expect(readFileSync(file,"utf8")).toBe(raw);
  }
  expect(sends).toBe(0);
}));

test("a JEV collision before a writable refresh blocks dispatch without marking the rotation ambiguous",()=>rotation(async(file,home,replace)=>{
  replace(account,-1);
  const before=readFileSync(file,"utf8");
  let sends=0;
  for (const late of [false,true]) {
    const worker=new NativeLunaWorker({home,now:()=>instant,
      jevKey:()=>!late || JSON.parse(readFileSync(file,"utf8")).atlas_refresh_ambiguous_at ? "fixture--1" : "other-jev",
      fetch:(async()=>{sends++;throw Error("unexpected request");}) as unknown as typeof fetch});
    expect(await worker.ready()).toBe(late);
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"memory_configuration_changed"});
    expect(readFileSync(file,"utf8")).toBe(before);
    expect(readdirSync(home)).toEqual(["auth.json"]);
  }
  expect(sends).toBe(0);
}));

test("a 401 racing token replacement retries only a renewed token from the same account in writable mode",async()=>{
  for (const readOnly of [true,false]) for (const changed of [true,false]) await rotation(async(file,home,replace)=>{
    const first=replace(account,1),second=changed?"other":account;
    const calls:string[]=[];
    let replacement="";
    const worker=new NativeLunaWorker({home,readOnly,now:()=>instant,
      fetch:(async(url:unknown,init:RequestInit)=>{
        calls.push(url===ATLAS_RESPONSES_URL?new Headers(init.headers).get("authorization")!:"unexpected refresh");
        if (calls.length===1) replacement=replace(second,2);
        return new Response(null,{status:401});
      }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({
      code:changed?"native_identity_mismatch":"native_oauth_required",retryable:false,
    });
    expect(calls).toEqual(["Bearer "+first,...(readOnly||changed?[]:["Bearer "+replacement])]);
    expect(JSON.parse(readFileSync(file,"utf8")).tokens.access_token).toBe(replacement);
  });
});

test("a rejected current token cannot replay an ambiguous refresh, even across worker restarts",async()=>{
  for(const failed of ["transport","json","missing","account","expired","redirect","blank"]) await rotation(async(file,home,replace)=>{
    const current=replace(account,1);
    const calls:string[]=[];
    const dispatch=(async(url:unknown)=>{
      calls.push(String(url));
      if(url===ATLAS_RESPONSES_URL) return new Response(null,{status:401});
      if(failed==="transport") throw Error("private upstream detail");
      if(failed==="redirect") return new Response(null,{status:307});
      if(failed==="blank") return Response.json({access_token:token(instant+7200_000),refresh_token:""});
      if(failed==="json") return new Response("{");
      if(failed==="missing") return Response.json({});
      return Response.json({access_token:failed==="expired"?token(instant-1000):token(instant+3600_000,"other")});
    }) as typeof fetch;
    for(let i=0;i<2;i++) {
      const worker=new NativeLunaWorker({home,now:()=>instant,fetch:dispatch});
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({status:503,retryable:false});
    }
    expect(calls,failed).toEqual([ATLAS_RESPONSES_URL,tokenUrl,ATLAS_RESPONSES_URL]);
    const saved=JSON.parse(readFileSync(file,"utf8"));
    expect(saved.atlas_refresh_ambiguous_at).toBeDefined();
    expect(saved.tokens.access_token).toBe(current);
  });
});

test("one refresh per call handles expiry or a 401 and stops on a fresh credential rejection",async()=>{
  for (const hours of [-1,1]) await rotation(async(file,home,replace)=>{
    replace(account,hours);
    const calls:string[]=[];
    const renewed=token(instant+7200_000);
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      calls.push(String(url));
      return url===tokenUrl ? Response.json({access_token:renewed,refresh_token:"fixture-rotated"})
        : new Response(null,{status:401});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required"});
    expect(calls).toEqual([...(hours>0?[ATLAS_RESPONSES_URL]:[]),tokenUrl,ATLAS_RESPONSES_URL]);
    expect(JSON.parse(readFileSync(file,"utf8")).tokens.access_token).toBe(renewed);
  });
});

test("two simultaneous 401s and a late rejection of the same token share a single rotation",async()=>{
  await rotation(async(_file,home,replace)=>{
    const initial=replace(account,1),renewed=token(instant+7200_000);
    const started=Promise.withResolvers<void>(),rotated=Promise.withResolvers<void>();
    let original=0,retries=0,refreshes=0;
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown,init:RequestInit)=>{
      if (url===tokenUrl) {
        refreshes++;
        return Response.json({access_token:renewed,refresh_token:"fixture-rotated"});
      }
      const auth=new Headers(init.headers).get("authorization");
      if (auth==="Bearer "+initial) {
        if (++original===3) {
          started.resolve();
          await rotated.promise;
        } else await started.promise;
        return new Response(null,{status:401});
      }
      if (auth==="Bearer "+renewed) retries++;
      rotated.resolve();
      return new Response(null,{status:403});
    }) as typeof fetch});
    const results=await Promise.allSettled(Array.from({length:3},()=>worker.structured({},"synthetic")));
    for (const result of results) expect(result).toMatchObject({status:"rejected",reason:{code:"native_oauth_required"}});
    expect({original,retries,refreshes}).toEqual({original:3,retries:3,refreshes:1});
  });
});

test("a late refresh result never overwrites a replacement sign-in or sends the original input to it",async()=>{
  for (const replacement of [account,"other"]) for (const outcome of ["lost","rejected","renewed"]) await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const calls:string[]=[];
    let expected="";
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      calls.push(String(url));
      if(url!==tokenUrl) return new Response(null,{status:401});
      expected=replace(replacement,3);
      if(outcome==="lost") throw Error("private upstream detail");
      if(outcome==="rejected") return new Response(null,{status:503});
      return Response.json({access_token:token(instant+7200_000),refresh_token:"fixture-rotated"});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({
      code:replacement===account?"native_oauth_required":"native_identity_mismatch",retryable:false,
    });
    expect(calls).toEqual([tokenUrl]);
    expect(JSON.parse(readFileSync(file,"utf8")).tokens.access_token).toBe(expected);
    expect(readdirSync(home)).toEqual(["auth.json"]);
  });
});

test("a process lost during dispatch leaves a private, non-replayable refresh until a fresh sign-in",async()=>{
  for (const hours of [-1,1]) await rotation(async(file,home,replace)=>{
    replace(account,hours);
    const before=JSON.parse(readFileSync(file,"utf8"));
    const child=Bun.spawn([process.execPath,"--no-env-file","-e",`
      globalThis.fetch=async url=>{
        if (url==="${tokenUrl}") process.exit(73);
        if (url==="${ATLAS_RESPONSES_URL}") return new Response(null,{status:401});
        process.exit(74);
      };
      const {NativeLunaWorker}=await import("./src/native-luna.ts");
      await new NativeLunaWorker({home:process.env.HOME,now:()=>${instant},fetch:globalThis.fetch}).structured({},"synthetic");
    `],{env:{PATH:process.env.PATH,HOME:home,TMPDIR:home,BUN_RUNTIME_TRANSPILER_CACHE_PATH:"0"},
        stdin:"ignore",stdout:"pipe",stderr:"pipe"});
    const result=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect(result).toEqual([73,"",""]);
    const intent=JSON.parse(readFileSync(file,"utf8"));
    expect(intent).toEqual({...before,atlas_refresh_ambiguous_at:new Date(instant).toISOString()});
    if(process.platform!=="win32") for(const path of [file,file+".refresh.lock"])
      expect(statSync(path).mode & 0o777).toBe(0o600);
    const calls:string[]=[];
    const reopen=()=>new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      calls.push(String(url));
      return new Response(null,{status:401});
    }) as typeof fetch}).structured({},"synthetic");
    await expect(reopen()).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(calls).toEqual(hours>0?[ATLAS_RESPONSES_URL]:[]);
    expect(JSON.parse(readFileSync(file,"utf8"))).toEqual(intent);
    // Reconnection replaces the cache. A dead lock must not bar that credential.
    replace(account,-2);
    await expect(reopen()).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(calls.filter(url=>url===tokenUrl)).toHaveLength(1);
    expect(readdirSync(home)).toEqual(["auth.json"]);
  });
});

test("explicit OAuth rejections clear only the pending intent and keep the existing retry policy",async()=>{
  for(const status of [400,401,403,429]) await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const original={...JSON.parse(readFileSync(file,"utf8")),last_refresh:"2026-01-01T00:00:00Z",custom:"retained"};
    writeFileSync(file,JSON.stringify(original));
    const atDispatch:any[]=[];
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      if(url===tokenUrl) atDispatch.push(JSON.parse(readFileSync(file,"utf8")));
      return new Response("private rejection",{status});
    }) as typeof fetch});
    const retryable=status===429;
    for(let i=0;i<(retryable?2:1);i++) {
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({
        code:retryable?"native_refresh_unavailable":"native_oauth_required",retryable,
      });
      expect(atDispatch[i]).toEqual({...original,atlas_refresh_ambiguous_at:new Date(instant).toISOString()});
      expect(JSON.parse(readFileSync(file,"utf8"))).toEqual(original);
      expect(readdirSync(home)).toEqual(["auth.json"]);
    }
  });
});

test("a competing worker waits for a pending refresh and never repeats it after an unknown outcome",async()=>{
  for(const lost of [false,true]) await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const started=Promise.withResolvers<void>(),observed=Promise.withResolvers<void>();
    const calls:string[]=[];
    const dispatch=(async(url:unknown)=>{
      calls.push(String(url));
      if (url!==tokenUrl) return new Response(null,{status:403});
      started.resolve();
      await observed.promise;
      if (lost) throw Error("private detail");
      return Response.json({access_token:token(instant+3600_000),refresh_token:"rotated"});
    }) as typeof fetch;
    const owner=new NativeLunaWorker({home,now:()=>instant,fetch:dispatch});
    const waiter=new NativeLunaWorker({home,now:()=>{observed.resolve();return instant;},fetch:dispatch});
    const settled=await Promise.allSettled([owner.structured({},"synthetic"),
      started.promise.then(()=>waiter.structured({},"synthetic"))]);
    for(const result of settled)expect(result).toMatchObject({status:"rejected",reason:{code:"native_oauth_required"}});
    expect(calls).toEqual(lost?[tokenUrl]:[tokenUrl,ATLAS_RESPONSES_URL,ATLAS_RESPONSES_URL]);
    const saved=JSON.parse(readFileSync(file,"utf8"));
    expect(Boolean(saved.atlas_refresh_ambiguous_at)).toBe(lost);
    expect(readdirSync(home)).toEqual(["auth.json"]);
  });
});

test("a refresh too large to persist leaves the original intent intact across worker restarts",async()=>{
  await rotation(async(file,home,replace)=>{
    const original=replace(account,-1);
    const calls:string[]=[];
    for(let i=0;i<2;i++){
      const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
        calls.push(String(url));
        return url===tokenUrl?Response.json({access_token:token(instant+3600_000),refresh_token:"r".repeat(65536)}):
          new Response(null,{status:403});
      }) as typeof fetch});
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    }
    expect(calls).toEqual([tokenUrl]);
    expect(JSON.parse(readFileSync(file,"utf8"))).toMatchObject({
      atlas_refresh_ambiguous_at:new Date(instant).toISOString(),tokens:{access_token:original},
    });
    expect(readdirSync(home)).toEqual(["auth.json"]);
  });
});

test("an intent that cannot fit leaves the original cache byte-for-byte unchanged without dispatch",async()=>{
  await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const raw={...JSON.parse(readFileSync(file,"utf8")),padding:""};
    raw.padding="x".repeat(65_536-Buffer.byteLength(JSON.stringify(raw)));
    const original=JSON.stringify(raw);
    writeFileSync(file,original);
    let calls=0;
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(_url:unknown)=>{
      calls++;
      return new Response(null,{status:401});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(calls).toBe(0);
    expect(readFileSync(file,"utf8")===original).toBe(true);
    expect(readdirSync(home)).toEqual(["auth.json"]);
  });
});

test("rotation preserves a flat sign-in and its metadata without retaining stale token copies",async()=>{
  await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const original={...JSON.parse(readFileSync(file,"utf8")).tokens,custom:"retained"};
    writeFileSync(file,JSON.stringify(original));
    const replacement=token(instant+7200_000);
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      if(url===tokenUrl) return Response.json({access_token:replacement,refresh_token:"next"});
      return new Response(null,{status:403});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(JSON.parse(readFileSync(file,"utf8"))).toEqual({...original,
      access_token:replacement,refresh_token:"next",last_refresh:new Date(instant).toISOString(),
    });
    if(process.platform!=="win32")expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

test("writable OAuth rejects exposed and aliased credentials and locks before staging or dispatch",async()=>{
  if(process.platform==="win32")return;
  for(const kind of ["mode","directory","link","symlink","lock"]) await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const original=readFileSync(file,"utf8");
    if(kind==="mode") chmodSync(file,0o644);
    if(kind==="directory") chmodSync(home,0o755);
    if(kind==="link") linkSync(file,file+".alias");
    if(kind==="lock") symlinkSync(file,file+".refresh.lock");
    if(kind==="symlink"){
      writeFileSync(file+".other",original,{mode:0o600});
      rmSync(file);
      symlinkSync(file+".other",file);
    }
    const before=readdirSync(home);
    let calls=0;
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(_url:unknown)=>{
      calls++;
      return new Response(null,{status:401});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(calls).toBe(0);
    expect(readFileSync(file,"utf8")).toBe(original);
    expect(readdirSync(home)).toEqual(before);
  });
});

test("a stale incomplete lock can be reclaimed, but a replacement lock still fences a pending writer",async()=>{
  await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const lock=file+".refresh.lock";
    writeFileSync(lock,"",{mode:0o600});
    utimesSync(lock,new Date(0),new Date(0));
    const nextClaim=JSON.stringify({owner:"other",pid:process.pid,created_at:new Date().toISOString()});
    const calls:string[]=[];
    const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
      calls.push(String(url));
      writeFileSync(lock,nextClaim);
      return Response.json({access_token:token(instant+3600_000),refresh_token:"rotated"});
    }) as typeof fetch});
    await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    expect(calls).toEqual([tokenUrl]);
    expect(readFileSync(lock,"utf8")).toBe(nextClaim);
    expect(JSON.parse(readFileSync(file,"utf8"))).toMatchObject({
      atlas_refresh_ambiguous_at:new Date(instant).toISOString(),tokens:{refresh_token:"fixture--1"},
    });
  });
});

test("an indeterminate HTTP refresh result cannot cause replay, even after restart",async()=>{
  for (const status of [302,408,500,502,503,504]) await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const calls:string[]=[];
    for (let i=0;i<2;i++) {
      const worker=new NativeLunaWorker({home,now:()=>instant,fetch:(async(url:unknown)=>{
        calls.push(String(url));
        return new Response("A gateway cannot confirm whether the token rotated",{status});
      }) as typeof fetch});
      await expect(worker.structured({},"synthetic")).rejects.toMatchObject({code:"native_oauth_required",retryable:false});
    }
    expect(calls).toEqual([tokenUrl]);
    expect(JSON.parse(readFileSync(file,"utf8")).atlas_refresh_ambiguous_at).toBe(new Date(instant).toISOString());
  });
});

test("a live writer keeps a refresh lock even if the wall clock advances",async()=>{
  await rotation(async(file,home,replace)=>{
    replace(account,-1);
    const started=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
    let rotations=0;
    const dispatch=(async(url:unknown)=>{
      if (url!==tokenUrl) return sse();
      rotations++;
      started.resolve();
      await release.promise;
      return Response.json({access_token:token(instant+3600_000),refresh_token:"renewed"});
    }) as typeof fetch;
    const owner=new NativeLunaWorker({home,now:()=>instant,fetch:dispatch});
    const waiter=new NativeLunaWorker({home,now:()=>instant+121_000,fetch:dispatch});
    const a=owner.structured({},"synthetic");
    await started.promise;
    const both=Promise.allSettled([a,waiter.structured({},"synthetic")]);
    try {await Bun.sleep(160);} finally {release.resolve();}
    expect((await both).map(r=>r.status)).toEqual(["fulfilled","fulfilled"]);
    expect(rotations).toBe(1);
    expect(JSON.parse(readFileSync(file,"utf8")).tokens.refresh_token).toBe("renewed");
  });
});

test("OAuth cancellation failures cannot override quota, auth or service responses",async()=>{
  for(const status of [401,402,403,429,503]) await rotation(async(_file,home,replace)=>{
    replace(account,1);
    const worker=new NativeLunaWorker({home,readOnly:true,now:()=>instant,fetch:(async(_url:unknown)=>{
      const stream=new ReadableStream({cancel(){throw Error("private OAuth detail");}});
      return new Response(stream,{status});
    }) as typeof fetch});
    const error=await worker.structured({},"synthetic").then(()=>null,e=>e);
    const quota=status===402 || status===429;
    expect(error).toMatchObject({code:quota?"native_quota":status===503?"native_unavailable":"native_oauth_required",
      retryable:quota || status===503});
    expect(String(error)).not.toContain("private");
    if(quota) expect(error.details).toMatchObject({upstream_status:status,
      upstream_category:status===402 ? "payment_required" : "provider_capacity"});
  });
});
