import { beforeEach, afterEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Inference, inferenceStatus } from "../src/inference.ts";
import { MemoryWorker } from "../src/memory.ts";
import { ATLAS_RESPONSES_URL, NativeLunaWorker } from "../src/native-luna.ts";
import { NativeOpenAIWorker } from "../src/native-openai.ts";
import { providerStatus } from "../src/provider.ts";
import { fixture, at } from "./helpers.ts";

// Synthetic credentials and an offline transport. Record the selected endpoint
// and credential kind without ever forwarding a request to a live provider.
let home: string;
let restore: () => void;
let requests: { url: string, authorization: string | null, project: string | null }[];
let status: number;
function signIn(seconds: number) {
  const payload = Buffer.from(JSON.stringify({
    exp: Math.floor(Date.now()/1000) + seconds,
    "https://api.openai.com/auth": { chatgpt_account_id: "fixture" },
  })).toString("base64url");
  const access_token = "header." + payload + ".signature";
  writeFileSync(join(home, "auth.json"), JSON.stringify({
    tokens: { access_token, refresh_token: "synthetic-refresh", account_id: "fixture" },
  }), { mode: 0o600 });
  return access_token;
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "atlas-route-"));
  const env: Record<string, string | undefined> = {
    OPENAI_API_KEY: "ambient", THREADATLAS_PROVIDER_API_KEY: "legacy", THREADATLAS_OPENAI_ROUTE: undefined,
    THE_ATLAS_OPENAI_ROUTE: "subscription", THE_ATLAS_PROVIDER_API_KEY: "dedicated",
    THE_ATLAS_OPENAI_BASE_URL: "http://127.0.0.1:1/native", THE_ATLAS_OPENAI_PROJECT_ID: "project",
    THE_ATLAS_PROVIDER_BASE_URL: "http://127.0.0.1:1/compatible", THE_ATLAS_WORKER: "true",
    THE_ATLAS_NATIVE_WORKER: "true", THE_ATLAS_CODEX_HOME: home, THE_ATLAS_OAUTH_READ_ONLY: "true", THREADATLAS_OAUTH_READ_ONLY: undefined,
    THE_ATLAS_JEV_API_KEY: "jev-fixture", THE_ATLAS_JEV_URL: "http://127.0.0.1:1/jev",
    THE_ATLAS_EMBEDDING_DISABLED: "true",
    THE_ATLAS_EMBED_URL: "", THE_ATLAS_EMBED_COMMAND: "", THE_ATLAS_INFERENCE_COMMAND: "",
    THE_ATLAS_EXTRACTION_MODEL: "fixture",
  };
  const update = (values: typeof env) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  const original = globalThis.fetch;
  restore = () => { globalThis.fetch = original; update(old); rmSync(home, { recursive: true, force: true }); };
  update(env);
  requests = [];
  status = 200;
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    const headers = new Headers(init.headers);
    requests.push({url: String(url), authorization: headers.get("authorization"), project: headers.get("openai-project")});
    if (status !== 200) return new Response(null, { status });
    const input = JSON.parse(String(init.body));
    if (String(url) === process.env.THE_ATLAS_JEV_URL) {
      const probabilities = Object.fromEntries(Object.keys(input.questions.decision.criteria)
        .map(choice => [choice, Number(choice === "durable_candidate")]));
      return Response.json({ model: input.model, usage: {input_tokens: 1, output_tokens: 1},
        answers: { decision: { type: "choice", confidence: 1, choice: "durable_candidate", probabilities } } });
    }
    if (input.operation === "embed") return Response.json({
      protocol: input.protocol, request_id: input.request_id, output: { model: input.input.model, vectors: [[1, 0]] },
    });
    const response = { model: input.model, status: "completed", output: [
      { content: [{ type: "output_text", text: '{"decisions":[]}' }] },
    ] };
    return url === ATLAS_RESPONSES_URL
      ? new Response("data: " + JSON.stringify({type: "response.completed", response}) + "\n\n")
      : Response.json(response);
  }) as typeof fetch;
});
afterEach(() => restore());

test("subscription pin takes precedence over all API keys and never falls back after OAuth errors", async () => {
  const worker = new Inference("service");
  const access = signIn(3600);
  expect(inferenceStatus("service")).toMatchObject({
    openai_route: "subscription", native_route_configured: true, curate: "atlas_native_oauth_http_sse",
    digestion: "configured", embedding: "disabled_explicitly",
  });
  expect(await worker.curate({})).toEqual({decisions: []});
  expect(worker.last_usage.curate).toMatchObject({ provider: "atlas_native_oauth_http_sse" });
  status = 401;
  await expect(worker.resolveEntities({})).rejects.toMatchObject({ code: "native_oauth_required" });
  status = 429;
  await expect(worker.structured({}, "synthetic")).rejects.toMatchObject({ code: "native_oauth_required" });
  expect(requests).toHaveLength(2);
  const renewed = signIn(7200);
  await expect(worker.structured({}, "synthetic")).rejects.toMatchObject({ code: "native_quota" });
  signIn(-1);
  await expect(worker.curate({})).rejects.toMatchObject({ code: "native_oauth_required" });
  expect(requests).toEqual([access,access,renewed].map(key =>
    ({ url: ATLAS_RESPONSES_URL, authorization: "Bearer " + key, project: null })));
});

test("missing or invalid pinned settings leave memory jobs queued without any provider attempts", async () => {
  const { app, store, owner, call } = await fixture();
  try {
    const actor = store.authenticate(owner.token);
    app.memory.bind(actor, actor.id, "default");
    app.memory.event(actor, {
      client_id: "trial", event_id: "tea", revision: 1, operation: "upsert", agent_id: "default", thread_id: "t",
      role: "user", author_id: "alex", occurred_at: at, observed_at: at, content: "I prefer tea.", metadata: {},
    });
    const worker = new MemoryWorker(store);
    const held = async (digestion: string, route: string) => {
      expect(await worker.runOnce()).toBe(false);
      expect(store.one("SELECT attempts,status FROM memory_jobs")).toEqual({ attempts: 0, status: "queued" });
      const {body} = await call("GET", "/v1/status");
      expect(body.memory_inference).toMatchObject({ digestion, openai_route: route });
      expect(body.provider.configured).toBe(false);
      expect(JSON.stringify(body)).not.toContain("private-marker");
      if (digestion !== "embedding_required") {
        expect(body.memory_inference.native_route_configured).toBe(false);
        expect(body.memory_inference.availability.luna.state).toBe("not_configured");
      }
      expect(body.memory_inference.availability.jev.configured).toBe(true);
      expect(requests).toEqual([]);
    };
    process.env.THREADATLAS_OPENAI_ROUTE = "subscription";
    for (const setting of ["", "private-marker", "Subscription", "subscription "]) {
      process.env.THE_ATLAS_OPENAI_ROUTE = setting;
      await held("native_required", "invalid");
      await expect(new Inference("service").curate({})).rejects.toMatchObject({code: "provider_configuration"});
    }
    process.env.THE_ATLAS_OPENAI_ROUTE = "subscription";
    process.env.THE_ATLAS_CODEX_HOME = "";
    await held("native_auth_required", "subscription");
    process.env.THE_ATLAS_CODEX_HOME = home;
    process.env.THE_ATLAS_EMBEDDING_DISABLED = "false";
    await held("embedding_required", "subscription");
    process.env.THE_ATLAS_EMBEDDING_DISABLED = "true";
    const access = signIn(3600);
    expect(await worker.runOnce()).toBe(true);
    expect(store.one("SELECT attempts,status FROM memory_jobs")).toEqual({ attempts: 1, status: "succeeded" });
    expect(store.one("SELECT decision FROM memory_event_admissions").decision).toBe("durable_candidate");
    expect(requests).toEqual([
      {url: "http://127.0.0.1:1/jev", authorization: "Bearer jev-fixture", project: null},
      {url: ATLAS_RESPONSES_URL, authorization: "Bearer " + access, project: null},
    ]);
  } finally { store.close(); }
});

test("pinned service and standalone paths require explicit embedding selection and block direct API dispatch", async () => {
  process.env.THE_ATLAS_EMBEDDING_DISABLED = "false";
  for (const mode of ["standalone", "service"] as const) {
    const inference = new Inference(mode);
    process.env.THE_ATLAS_EMBED_URL = "";
    expect(inferenceStatus(mode).embedding).toBe("unconfigured");
    await expect(inference.embed(["tea"])).rejects.toMatchObject({ code: "embedding_required" });
    await expect(inference.call("/embeddings", {})).rejects.toMatchObject({ code: "provider_unavailable" });
    process.env.THE_ATLAS_EMBED_URL = "http://127.0.0.1:1/selected";
    expect((await inference.embed(["tea"])).vectors).toEqual([[1, 0]]);
  }
  await expect(new NativeOpenAIWorker({apiKey: "injected"}).structured({}, "synthetic"))
    .rejects.toMatchObject({ code: "native_auth_required" });
  expect(requests).toEqual(Array(2).fill({ url: "http://127.0.0.1:1/selected", authorization: null, project: null }));
});

test("legacy fact extraction and hybrid recall cannot use API credentials while pinned, assertions still work", async () => {
  const f = await fixture();
  try {
    expect(providerStatus()).toMatchObject({ configured: false });
    expect(providerStatus().action).toContain("subscription");
    const {body} = await f.ingest("Lisbon", { mode: "natural_language", assertions: undefined });
    expect(await f.worker.runOnce()).toBe(true);
    expect((await f.call("GET", "/v1/jobs/" + body.job_id)).body).toMatchObject({
      status: "failed", error_code: "provider_unavailable",
    });
    expect((await f.context({strategy:"hybrid"})).body.error.code).toBe("provider_unavailable");
    await f.ingest();
    expect(await f.worker.runOnce()).toBe(true);
    expect((await f.context()).body.facts).toHaveLength(1);
    expect(requests).toEqual([]);
  } finally { f.store.close(); }
});

test("unset routes preserve API priority while a subsequent pin invalidates cached API workers and query identities", async () => {
  delete process.env.THE_ATLAS_OPENAI_ROUTE;
  signIn(3600);
  const worker = new Inference("service");
  expect(inferenceStatus("service")).toMatchObject({ openai_route: "default", curate: "atlas_native_openai_responses" });
  for (const key of ["dedicated", "legacy", "ambient"]) {
    await worker.curate({});
    expect(requests.at(-1)).toEqual({
      url: "http://127.0.0.1:1/native/responses", authorization: "Bearer " + key, project: "project",
    });
    if (key === "dedicated") delete process.env.THE_ATLAS_PROVIDER_API_KEY;
    if (key === "legacy") delete process.env.THREADATLAS_PROVIDER_API_KEY;
  }
  const prior = worker.embeddingIdentity();
  process.env.THREADATLAS_OPENAI_ROUTE = "subscription";
  const pinned = worker.embeddingIdentity();
  expect(pinned).not.toBe(prior);
  process.env.OPENAI_API_KEY = "other-ambient";
  process.env.THE_ATLAS_PROVIDER_API_KEY = "other-dedicated";
  expect(worker.embeddingIdentity()).toBe(pinned);
  expect(worker.ready()).toBe(false);
  await expect(worker.curate({})).rejects.toMatchObject({ code: "native_route_changed" });
  expect(requests).toHaveLength(3);
});

test("a pin cannot delegate extraction or embeddings to a legacy command that inherits API keys", async () => {
  process.env.THE_ATLAS_NATIVE_WORKER = "false";
  process.env.THE_ATLAS_INFERENCE_COMMAND = '["missing-fixture"]';
  process.env.THE_ATLAS_EMBEDDING_DISABLED = "false";
  const worker = new Inference();
  expect(worker.ready()).toBe(false);
  expect(inferenceStatus()).toMatchObject({ curate: "unconfigured", embedding: "unconfigured" });
  await expect(worker.curate({})).rejects.toMatchObject({ code: "provider_configuration" });
  await expect(worker.structured({}, "synthetic")).rejects.toMatchObject({ code: "provider_configuration" });
  await expect(worker.embed(["tea"])).rejects.toMatchObject({ code: "embedding_required" });
  expect(requests).toEqual([]);
});

async function subscriptionQueue() {
  const {app,store,owner,call}=await fixture();
  const actor=store.authenticate(owner.token);
  app.memory.bind(actor,actor.id,"wren");
  const event=(id:string)=>app.memory.event(actor,{
    client_id:"synthetic",agent_id:"wren",role:"user",author_id:"alex",operation:"upsert",
    thread_id:id,event_id:id,revision:1,observed_at:at,occurred_at:at,
    content:"I prefer tea when it rains.",metadata:{},
  });
  const worker=new MemoryWorker(store,app.memory.inference);
  const status=async()=>(await call("GET","/v1/status")).body.memory_inference;
  const discovery=async()=>(await call("GET","/v1/memory/connector")).body.data;
  const digestion=async()=>(await status()).digestion;
  return {store,worker,event,digestion,status,discovery};
}

test("writable OAuth checks existing files without rotating or sending any queued dialogue",async()=>{
  delete process.env.THE_ATLAS_OAUTH_READ_ONLY;
  const {store,worker,event,digestion}=await subscriptionQueue();
  const file=join(home,"auth.json");
  const check=async(renewable=false)=>{
    expect(await digestion()).toBe(renewable?"configured":"native_auth_required");
    if (!renewable) expect(await worker.runOnce()).toBe(false);
    expect(store.one("SELECT status,attempts FROM memory_jobs")).toEqual({status:"queued",attempts:0});
    expect(requests).toEqual([]);
  };
  try {
    event("first");
    await check();
    process.env.THE_ATLAS_OAUTH_READ_ONLY="false";
    writeFileSync(file,"{",{mode:0o600});
    await check();
    const expired=signIn(-1);
    writeFileSync(file,JSON.stringify({access_token:expired,refresh_token:"   "}));
    await check();
    writeFileSync(file,JSON.stringify({access_token:expired,refresh_token:"fixture",atlas_refresh_ambiguous_at:"pending"}));
    await check();
    signIn(-1);
    if (process.platform!=="win32") {
      chmodSync(file,0o644);
      await check();
      chmodSync(file,0o600);
      chmodSync(home,0o755);
      try { await check(); } finally { chmodSync(home,0o700); }
    }
    const before=readFileSync(file,"utf8");
    await check(true);
    expect(readFileSync(file,"utf8")).toBe(before);
    expect(readdirSync(home)).toEqual(["auth.json"]);
    // A still-current token works even if a previous refresh was interrupted.
    const current=signIn(3600);
    writeFileSync(file,JSON.stringify({access_token:current,refresh_token:"fixture",atlas_refresh_ambiguous_at:"pending"}));
    await check(true);
  } finally {store.close();}
});

test("an invalid or changed OAuth mode cannot authorize a refresh on a new or cached worker",async()=>{
  const file=join(home,"auth.json");
  signIn(-1);
  const before=readFileSync(file,"utf8");
  process.env.THE_ATLAS_OAUTH_READ_ONLY="false";
  const {store,worker,event,digestion}=await subscriptionQueue();
  const cached=new NativeLunaWorker({home});
  try {
    event("first");
    expect(await digestion()).toBe("configured");
    for(const mode of ["","TRUE","true ","private-marker","true"]) {
      process.env.THE_ATLAS_OAUTH_READ_ONLY=mode;
      expect(await digestion()).toBe("native_auth_required");
      expect(await worker.runOnce()).toBe(false);
      expect(await cached.ready()).toBe(false);
      await expect(cached.structured({},"synthetic")).rejects.toMatchObject({code:"native_configuration"});
      if (mode!=="true") {
        const direct=new NativeLunaWorker({home});
        expect(await direct.ready()).toBe(false);
        await expect(direct.structured({},"synthetic")).rejects.toMatchObject({code:"native_configuration"});
      }
    }
    process.env.THREADATLAS_OAUTH_READ_ONLY="private-marker";
    delete process.env.THE_ATLAS_OAUTH_READ_ONLY;
    expect(await digestion()).toBe("native_auth_required");
    expect(await worker.runOnce()).toBe(false);
    expect(store.one("SELECT status,attempts FROM memory_jobs")).toEqual({status:"queued",attempts:0});
    expect(requests).toEqual([]);
    expect(readFileSync(file,"utf8")).toBe(before);
    expect(readdirSync(home)).toEqual(["auth.json"]);
    // An API worker has no subscription file to manage.
    delete process.env.THE_ATLAS_OPENAI_ROUTE;
    const api=new Inference("service");
    expect(api.signIn).toBeUndefined();
    expect(api.ready()).toBe(true);
    expect(inferenceStatus("service")).toMatchObject({curate:"atlas_native_openai_responses",digestion:"configured"});
  } finally {store.close();}
});

test("failed startup checks leave the service free to use a corrected sign-in",async()=>{
  const {store,status,worker}=await subscriptionQueue();
  try {
    process.env.THE_ATLAS_CODEX_HOME=join(home,"missing");
    expect(await status()).toMatchObject({digestion:"native_auth_required"});
    process.env.THE_ATLAS_OAUTH_READ_ONLY="false";
    process.env.THE_ATLAS_CODEX_HOME=home;
    signIn(3600);
    expect(await status()).toMatchObject({digestion:"configured",native_route_configured:true});
    expect(worker.inference.nativeRestartRequired).toBe(false);
    expect(requests).toEqual([]);
  } finally {store.close();}
});

// Reject every dispatch. Only the original admission may be attempted.
for (const mode of ["true","false"]) for (const change of
    ["api_to_fresh","api_to_expired","api_to_missing","oauth_to_api","mode","home","invalid","disabled"]) {
  test(`first admission holds the job on a route change (${change}, read-only ${mode})`,async()=>{
    process.env.THE_ATLAS_OAUTH_READ_ONLY=mode;
    if (change.startsWith("api_")) delete process.env.THE_ATLAS_OPENAI_ROUTE;
    if (change!=="api_to_missing") signIn(change==="api_to_expired"?-1:3600);
    const files=()=>readdirSync(home).map(name=>[name,readFileSync(join(home,name),"utf8")]);
    const before=files();
    const {store,worker,event,status,discovery}=await subscriptionQueue();
    const attempts:string[]=[];
    globalThis.fetch=(async(url:unknown):Promise<Response>=>{
      attempts.push(String(url));
      if (url?.toString()===process.env.THE_ATLAS_JEV_URL) {
        if (change==="oauth_to_api") delete process.env.THE_ATLAS_OPENAI_ROUTE;
        else if (change==="mode") process.env.THE_ATLAS_OAUTH_READ_ONLY=mode==="true"?"false":"true";
        else if (change==="home") process.env.THE_ATLAS_CODEX_HOME=join(home,"private-marker");
        else if (change==="invalid") process.env.THE_ATLAS_OPENAI_ROUTE="private-marker";
        else if (change==="disabled") process.env.THE_ATLAS_NATIVE_WORKER="false";
        else process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
      }
      throw Error("offline");
    }) as typeof fetch;
    try {
      const {job_id}=event("first");
      expect(await worker.runOnce()).toBe(true);
      expect(store.one("SELECT id,status,attempts,error_code FROM memory_jobs")).toEqual({
        id:job_id,status:"retry",attempts:0,error_code:"native_route_changed",
      });
      expect(store.one("SELECT decision FROM memory_event_admissions WHERE job_id=?",job_id)).toEqual({decision:"unavailable"});
      const digestion=["invalid","disabled"].includes(change)?"native_required":"native_auth_required";
      const luna={configured:false,state:"not_configured"};
      const info=await status(),connector=await discovery();
      expect(info).toMatchObject({digestion,native_route_configured:false,native_restart_required:true,availability:{luna}});
      expect(connector).toMatchObject({digestion,providers:{luna}});
      for (const secret of ["private-marker",home,"synthetic-refresh","dedicated","jev-fixture"])
        expect(JSON.stringify([info,connector])).not.toContain(secret);
      store.run("UPDATE memory_jobs SET available_at=0");
      expect(await worker.runOnce()).toBe(false);
      await expect(worker.inference.curate({})).rejects.toMatchObject({code:"native_route_changed"});
      await expect(worker.inference.embed(["tea"])).rejects.toMatchObject({code:"native_route_changed"});
      expect(attempts).toEqual([process.env.THE_ATLAS_JEV_URL!]);
      expect(files()).toEqual(before);
    } finally {store.close();}
  });
}

test("concurrent first admissions keep their transport and reuse their decisions after a restart",async()=>{
  delete process.env.THE_ATLAS_OPENAI_ROUTE;
  signIn(3600);
  const {store,worker,event}=await subscriptionQueue();
  const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  const attempts:string[]=[];
  globalThis.fetch=(async(url:unknown):Promise<Response>=>{
    attempts.push(String(url));
    if (attempts.length===2) entered.resolve();
    await release.promise;
    throw Error("offline");
  }) as typeof fetch;
  try {
    event("first");
    event("second");
    const pending=Promise.all([worker.runOnce(),worker.runOnce()]);
    await entered.promise;
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    release.resolve();
    expect(await pending).toEqual([true,true]);
    const admission=process.env.THE_ATLAS_JEV_URL!;
    expect(attempts).toEqual([admission,admission]);
    expect(store.all("SELECT status,attempts,error_code FROM memory_jobs")).toEqual(
      Array(2).fill({status:"retry",attempts:0,error_code:"native_route_changed"}));
    store.run("UPDATE memory_jobs SET available_at=0");
    expect(await worker.runOnce()).toBe(false);
    const replacement=new MemoryWorker(store);
    expect(await replacement.runOnce()).toBe(true);
    expect(attempts).toEqual([admission,admission,ATLAS_RESPONSES_URL]);
    await replacement.inference.close?.();
  } finally {release.resolve();store.close();}
});

test("a delayed rejection cannot unblock a more recent rejected sign-in on a concurrent thread",async()=>{
  const {store,worker,event,digestion}=await subscriptionQueue();
  const first=Promise.withResolvers<Response>(),sent=Promise.withResolvers<void>();
  const calls:string[]=[];
  const original=signIn(3600);
  globalThis.fetch=(async(url,init)=>{
    if (url!==ATLAS_RESPONSES_URL) { calls.push("jev"); throw Error("offline"); }
    if (new Headers(init!.headers).get("Authorization")==="Bearer "+original) {
      calls.push("first");
      sent.resolve();
      return first.promise;
    }
    calls.push("renewal");
    return new Response(null,{status:403});
  }) as typeof fetch;
  try {
    event("one");
    const slow=worker.runOnce();
    try {
      await sent.promise;
      signIn(7200);
      event("two");
      await worker.runOnce();
      expect(await digestion()).toBe("native_auth_required");
    } finally {
      first.resolve(new Response(null,{status:403}));
      await slow;
    }
    event("three");
    expect(await digestion()).toBe("native_auth_required");
    expect(await worker.runOnce()).toBe(false);
    expect(calls).toEqual(["jev","first","jev","renewal"]);
    signIn(10800);
    expect(await digestion()).toBe("configured");
  } finally {store.close();}
});

test("an expired final lease settles during a read-only sign-in outage",async()=>{
  const {store,worker,event}=await subscriptionQueue();
  try {
    const {job_id}=event("interrupted");
    store.run("UPDATE memory_jobs SET status='running',attempts=max_attempts,lease_until=1,lease_token='fixture' WHERE id=?",job_id);
    event("pending");
    expect(await worker.runOnce()).toBe(false);
    expect(store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job_id))
      .toEqual({status:"failed",error_code:"lease_exhausted"});
    expect(store.one("SELECT status,attempts FROM memory_jobs WHERE id<>?",job_id)).toEqual({status:"queued",attempts:0});
    expect(requests).toEqual([]);
  } finally {store.close();}
});

test("shutdown during the sign-in check leaves unclaimed jobs untouched",async()=>{
  const {store,worker,event}=await subscriptionQueue();
  try {
    signIn(3600);
    event("tea");
    const shutdown=new AbortController();
    const work=worker.runOnce(shutdown.signal);
    shutdown.abort();
    expect(await work).toBe(false);
    expect(requests).toEqual([]);
    expect(store.one("SELECT status,attempts FROM memory_jobs")).toEqual({status:"queued",attempts:0});
    expect(await worker.runOnce()).toBe(true);
    expect(requests).toHaveLength(2);
  } finally {store.close();}
});
