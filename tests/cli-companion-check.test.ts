import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { App } from "../src/app.ts";
import { companionCheck } from "../src/companion-check.ts";
import { Store, hash } from "../src/store.ts";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";

async function fixture(run: (ctx: {
  app: App;
  host: string;
  check: (args?: string[], exit?: number) => Promise<any>;
  path: (file: string) => string;
  writeKey: (change: object) => void;
}) => Promise<void>, { enrolled = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  const path = (file: string) => join(dir, file);
  const store = new Store(":memory:");
  const app = new App(store);
  const admin = store.bootstrap("Synthetic garden");
  const agent_id = "garden";
  const secret = crypto.randomUUID();
  const receipt = app.memory.provision(store.authenticate(admin.token), { agent_id, name: "Synthetic", token_hash: hash(secret),
    ...(enrolled ? { connector: { protocol: "atlas-connect-v1", client_id: "private-marker",
      proof_hash: hash(crypto.randomUUID()), sharing: "private" } } : {}),
  });
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: r => app.fetch(r) });
  const host = server.url.origin;
  const writeKey = (change: object) => writeFileSync(path("agent.json"), JSON.stringify({
    token: secret, url: host, agent_id, ...change,
  }), { mode: 0o600 });
  writeKey({});
  const check = async (args: string[] = [], exit = 0) => {
    const proc = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "../src/cli.ts"),
      "companion-check", "--credential-file", "agent.json", ...args], {
      cwd: dir, env: { BUN_CONFIG_VERBOSE_FETCH: "curl" }, stdout: "pipe", stderr: "pipe", timeout: 8000,
    });
    const [code, out, err] = await Promise.all([
      proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
    ]);
    expect(code).toBe(exit);
    expect(err.length).toBe(0);
    for (const marker of [secret, admin.token, receipt.workspace_id, receipt.principal_id, receipt.credential_id,
      agent_id, "private-marker", "I am grieving.", "iris-message"])
      expect(out.includes(marker)).toBe(false);
    return JSON.parse(out);
  };
  const settings = ["MCP_OWNER_AGENTS", "WORKER", "NATIVE_WORKER", "PROVIDER_API_KEY", "JEV_API_KEY", "JEV_API_KEY_FILE", "CODEX_HOME",
    "EMBED_URL", "EMBEDDING_DISABLED", "OPENAI_ROUTE", "OAUTH_READ_ONLY", "OPENAI_BASE_URL", "PROVIDER_BASE_URL", "JEV_URL",
    "EMBEDDING_MODEL", "EXTRACTION_MODEL", "JEV_MODEL", "INFERENCE_TIMEOUT_MS", "CODEX_REASONING_EFFORT", "OPENAI_PROJECT_ID",
    "INFERENCE_COMMAND", "EMBED_COMMAND"];
  const env = ["OPENAI_API_KEY", ...settings.flatMap(key => ["THE_ATLAS_" + key, "THREADATLAS_" + key])];
  const before = env.map(key => [key, process.env[key]] as const);
  try {
    for (const key of env) delete process.env[key];
    await run({ app, check, host, path, writeKey });
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await server.stop(true);
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("manual capture needs the private grant even when MCP lists the tools", async () => {
  await fixture(async ({ app, check }) => {
    process.env.THE_ATLAS_WORKER = "false";
    const both = ["--expect-owner", "--expect-capture"];
    expect((await check([...both, "--expect-capture"], 1)).error.code).toBe("invalid_request");
    expect((await check(["--expect-capture=yes"], 1)).error.code).toBe("invalid_request");
    expect(await check(both, 1)).toMatchObject({
      server_speaker: "guest", audience_matches: false, capture_required: true, capture_matches: true,
      manual_capture: "available", manual_forget: "available", worker_enabled: false,
    });
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "garden";
    const { principal_id } = app.store.one("SELECT principal_id FROM memory_bindings WHERE agent_id='garden'");
    app.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='delete' AND scope='agent:garden'", principal_id);
    const capture = await check(both);
    expect(capture).toMatchObject({ audience_matches: true, capture_matches: true,
      manual_capture: "available", manual_forget: "delete_required" });
    expect(capture.next.join(" ")).toContain("delete");
    app.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='write' AND scope='agent:garden'", principal_id);
    const read = await check();
    expect(read).toMatchObject({ manual_capture: "write_required", capture_required: false, guest_cue: "listen" });
    const denied = await check(["--expect-capture", "--expect-owner"], 1);
    expect(denied).toMatchObject({ manual_capture: "write_required", capture_matches: false, audience_matches: true });
    expect(denied.next.join(" ")).toContain("write");
    app.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:garden'", principal_id);
    expect((await check(both, 1)).error.code).toBe("agent_binding_required");
    expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(app.store.one("SELECT count(*) n FROM memory_jobs").n).toBe(0);
    expect(app.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(4);
  });
}, 15_000);

test("a Connect agent can read but cannot pass a manual capture check", async () => {
  await fixture(async ({ app, check }) => {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "garden";
    const read = await check(["--expect-owner"]);
    expect(read).toMatchObject({ audience_matches: true, curation_option_acknowledged: true,
      manual_capture: "enrolled", manual_forget: "enrolled", capture_required: false });
    const capture = await check(["--expect-capture"], 1);
    expect(capture).toMatchObject({ capture_required: true, capture_matches: false, manual_capture: "enrolled" });
    expect(capture.next.join(" ")).toContain("Connect");
    expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(app.store.one("SELECT count(*) n FROM memory_jobs").n).toBe(0);
  }, { enrolled: true });
}, 15_000);

test("a successful read cannot substitute for matching discovery and manual MCP tools", async () => {
  await fixture(async ({ app, check, writeKey }) => {
    let change = "";
    const calls: string[] = [];
    const proxy = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/v1/memory/connector") {
          if (change === "missing") return new Response("private-marker", { status: 404 });
          const body = await (await app.fetch(request)).json() as any;
          if (change === "no-write") body.data.grants.write = "agent:garden";
          if (change === "no-read") body.data.grants.read = ["user:alex"];
          if (change === "unknown-mode") body.data.capture = "private-marker";
          if (change === "wrong-workspace") body.data.workspace_id = "private-marker";
          if (change === "wrong-agent") body.data.agent_id = "private-marker";
          return Response.json(body);
        }
        if (path === "/mcp") {
          const rpc = await request.clone().json() as any;
          calls.push(rpc.method === "tools/call" ? rpc.params.name : rpc.method);
          if (rpc.method === "tools/list") {
            const body = await (await app.fetch(request)).json() as any;
            if (change === "missing-tool") body.result.tools = body.result.tools.filter((t: any) => t.name !== "remember");
            if (change === "other-input") body.result.tools.find((t: any) => t.name === "remember")
              .inputSchema.required = ["thread_id", "private-marker"];
            if (change === "read-only") body.result.tools.find((t: any) => t.name === "remember").annotations.readOnlyHint = true;
            if (change === "wrong-id") body.id = "private-marker";
            if (change === "partial") body.result.nextCursor = "private-marker";
            return Response.json(body);
          }
        }
        return app.fetch(request);
      },
    });
    try {
      writeKey({ url: proxy.url.origin });
      change = "missing";
      expect(await check()).toMatchObject({ guest_cue: "listen", manual_capture: "unknown" });
      for (change of ["missing", "no-write", "no-read", "unknown-mode", "wrong-workspace", "wrong-agent",
        "other-input", "read-only", "wrong-id", "partial"]) {
        const result = await check(["--expect-capture"], 1);
        expect(result).toMatchObject({ capture_matches: false, manual_capture: "unknown" });
      }
      change = "missing-tool";
      expect(await check(["--expect-capture"], 1)).toMatchObject({
        manual_capture: "unavailable", manual_forget: "available", capture_matches: false,
      });
      expect([...new Set(calls)].sort()).toEqual(["ping", "recall", "status", "tools/list"]);
      expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    } finally { await proxy.stop(true); }
  });
}, 15_000);

test("a successful guest read distinguishes a missing owner mapping and a disabled learning pipeline", async () => {
  await fixture(async ({ check, app, host, path }) => {
    process.env.THE_ATLAS_WORKER = "false";
    process.env.THE_ATLAS_NATIVE_WORKER = "true";
    const first = await check(["--expect-owner"], 1);
    expect(first).toMatchObject({
      guest_cue: "listen", server_speaker: "guest", audience_matches: false,
      worker_enabled: false, digestion: "worker_disabled", native_route: "oauth", native_route_configured: false,
      jev: "not_configured", recent_memory_jobs: { sampled: 0 },
    });
    expect(first.next.join(" ")).toContain("THE_ATLAS_MCP_OWNER_AGENTS");
    expect(first.next.join(" ")).toContain("THE_ATLAS_HOSTED_MCP_OWNERS");
    expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);

    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "garden";
    const { token } = JSON.parse(readFileSync(path("agent.json"), "utf8"));
    const atlas = atlasCompanion({ endpoint: host + "/mcp", token, companion_curation: true });
    const turn = await atlas.remember({ thread_id: "iris", messages: [
      { message_id: "iris-message", role: "user", content: "I planted iris seeds in a private-marker pot." },
    ] });
    expect(turn.accepted).toBe(1);
    const second = await check(["--expect-owner"]);
    expect(second).toMatchObject({
      guest_cue: "listen", server_speaker: "owner", audience_matches: true,
      curation_option_acknowledged: true, recent_memory_jobs: { sampled: 1, queued: 1, failed: 0 },
    });
    expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
    expect(app.store.one("SELECT count(*) n FROM memory_jobs").n).toBe(1);
    expect(app.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(2);
    // Configuration presence alone has no bearing on credential validity.
    process.env.THE_ATLAS_PROVIDER_API_KEY = "private-marker";
    process.env.THE_ATLAS_JEV_API_KEY = "private-marker-jev-key";
    expect(await check()).toMatchObject({
      native_route: "openai_responses", native_route_configured: true,
      jev: "no_hold_reported", worker_enabled: false, recent_memory_jobs: { queued: 1 },
    });
  });
}, 15_000);

const expectSubscription = "--expect-subscription-worker";
function writeSignIn(path: (file: string) => string) {
  mkdirSync(path("private-marker"), { mode: 0o700 });
  const payload = { exp: Math.floor(Date.now() / 1000) + 3600, "https://api.openai.com/auth": { chatgpt_account_id: "fixture" } };
  const access_token = "local." + Buffer.from(JSON.stringify(payload)).toString("base64url") + ".fixture";
  writeFileSync(path("private-marker/auth.json"), JSON.stringify({ tokens: { access_token, refresh_token: "fixture" } }), { mode: 0o600 });
}
function configureSubscription(path: (file: string) => string) {
  Object.assign(process.env, {
    THE_ATLAS_NATIVE_WORKER: "true", THE_ATLAS_OPENAI_ROUTE: "subscription",
    THE_ATLAS_CODEX_HOME: path("private-marker"), THE_ATLAS_OAUTH_READ_ONLY: "true",
    THE_ATLAS_EMBEDDING_DISABLED: "true", THE_ATLAS_JEV_API_KEY: "private-marker-jev-key",
  });
  writeSignIn(path);
}

test("a subscription worker must be explicitly pinned, independently of owner and capture access", async () => {
  await fixture(async ({ check, app, path }) => {
    const flag = [expectSubscription];
    expect((await check([...flag, ...flag], 1)).error.code).toBe("invalid_request");
    expect((await check([expectSubscription + "=true"], 1)).error.code).toBe("invalid_request");
    const ordinary = await check();
    expect(ordinary).not.toHaveProperty("subscription_worker_required");
    expect(ordinary).not.toHaveProperty("subscription_worker_matches");
    expect(await check(flag, 1)).toMatchObject({ subscription_worker_required: true, subscription_worker_matches: false });
    configureSubscription(path);
    delete process.env.THE_ATLAS_OPENAI_ROUTE;
    process.env.OPENAI_API_KEY = "private-marker";
    const api = await check(flag, 1);
    expect(api).toMatchObject({ native_route: "openai_responses", digestion: "configured", subscription_worker_matches: false });
    expect(api.next.join(" ")).toContain("THE_ATLAS_OPENAI_ROUTE=subscription");
    expect(api.next.join(" ")).not.toContain("PROVIDER_API_KEY");
    delete process.env.OPENAI_API_KEY;
    expect(await check(flag, 1)).toMatchObject({ native_route: "oauth", openai_route: "default",
      digestion: "configured", subscription_worker_matches: false });
    process.env.THE_ATLAS_OPENAI_ROUTE = "subscription";
    process.env.OPENAI_API_KEY = "private-marker-jev-key";
    expect(await check(flag, 1)).toMatchObject({ digestion: "jev_required", jev: "not_configured",
      native_route: "oauth", openai_route: "subscription", subscription_worker_matches: false });
    process.env.OPENAI_API_KEY = "private-marker";
    expect(await check(flag)).toMatchObject({ server_speaker: "guest", native_route: "oauth", openai_route: "subscription",
      digestion: "configured", subscription_worker_required: true, subscription_worker_matches: true, next: [] });
    expect(await check(["--expect-owner", ...flag], 1)).toMatchObject({ audience_matches: false, subscription_worker_matches: true });
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "garden";
    const all = ["--expect-owner", ...flag, "--expect-capture"];
    delete process.env.THE_ATLAS_EMBEDDING_DISABLED;
    expect(await check(all, 1)).toMatchObject({ audience_matches: true, capture_matches: true,
      digestion: "embedding_required", subscription_worker_matches: false });
    process.env.THE_ATLAS_EMBED_URL = "http://127.0.0.1:1/private-marker";
    expect(await check(all)).toMatchObject({ audience_matches: true, capture_matches: true, subscription_worker_matches: true });
    app.store.run("DELETE FROM memory_grants WHERE action='write' AND scope='agent:garden'");
    expect(await check(all, 1)).toMatchObject({ capture_matches: false, subscription_worker_matches: true });
    expect(await check(flag)).toMatchObject({ manual_capture: "write_required", subscription_worker_matches: true });
    expect(app.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(app.store.one("SELECT count(*) n FROM memory_jobs").n).toBe(0);
  });
}, 20_000);

test.skipIf(process.platform !== "linux")("the strict check recognizes a private JEV file and fails if either credential disappears", async () => {
  await fixture(async ({ check, path }) => {
    configureSubscription(path);
    process.env.THE_ATLAS_JEV_API_KEY_FILE = path("private-marker.env");
    writeFileSync(path("private-marker.env"), "THE_ATLAS_JEV_API_KEY=private-marker-jev-key\n", { mode: 0o600 });
    const flag = [expectSubscription];
    const conflict = await check(flag, 1);
    expect(conflict).toMatchObject({ digestion: "jev_required", subscription_worker_matches: false });
    expect(conflict.next.join(" ")).toContain("THE_ATLAS_JEV_API_KEY_FILE");
    delete process.env.THE_ATLAS_JEV_API_KEY;
    expect(await check(flag)).toMatchObject({ subscription_worker_matches: true, next: [] });
    unlinkSync(path("private-marker/auth.json"));
    expect(await check(flag, 1)).toMatchObject({ digestion: "native_auth_required", subscription_worker_matches: false });
    unlinkSync(path("private-marker.env"));
    expect(await check(flag, 1)).toMatchObject({ digestion: "jev_required", subscription_worker_matches: false });
    expect(await check()).not.toHaveProperty("subscription_worker_matches");
  });
}, 15_000);

test("the subscription check rejects incomplete, contradictory, held or probing server status", async () => {
  await fixture(async ({ check, app, path, writeKey }) => {
    configureSubscription(path);
    let change: (info: any) => void = () => {};
    const proxy = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(request) {
        const response = await app.fetch(request);
        if (new URL(request.url).pathname !== "/v1/status") return response;
        const body = await response.json() as any;
        change(body.memory_inference);
        return Response.json(body);
      },
    });
    try {
      writeKey({ url: proxy.url.origin });
      expect(await check([expectSubscription])).toMatchObject({ subscription_worker_matches: true });
      change = i => delete i.availability;
      expect(await check([expectSubscription], 1)).toMatchObject({ subscription_worker_matches: false });
      const credential = JSON.parse(readFileSync(path("agent.json"), "utf8"));
      const mutations: ((info: any) => void)[] = [
        i => delete i.openai_route, i => delete i.curate, i => delete i.worker_enabled,
        i => i.native_route_configured = "true", i => i.native_restart_required = true,
        i => i.native_restart_required = "private-marker", i => delete i.digestion,
        i => i.invalid_worker_setting = "THE_ATLAS_WORKER", i => i.invalid_oauth_setting = "THE_ATLAS_OAUTH_READ_ONLY",
        i => i.invalid_provider_setting = "private-marker", i => i.invalid_provider_url_setting = "THE_ATLAS_JEV_URL",
        i => delete i.admission, i => delete i.model, i => i.model = "private-marker\nmodel",
        i => i.embedding = "unconfigured",
        i => { i.embedding = "http"; delete i.embedding_model; },
        i => { i.embedding = "http"; i.embedding_model = "private-marker\tmodel"; },
      ];
      for (const name of ["luna", "jev"]) {
        mutations.push(
          i => delete i.availability[name].configured, i => i.availability[name].configured = false,
          i => i.availability[name].state = "probing", i => i.availability[name].state = "held",
          i => i.availability[name].state = "private-marker", i => i.availability[name].probe_due = true,
          i => i.availability[name].next_probe_at = "private-marker", i => delete i.availability[name].reason,
        );
      }
      for (change of mutations) {
        const result = await companionCheck(proxy.url.origin, credential, false, false, true);
        expect(result.subscription_worker_matches).toBe(false);
        expect(JSON.stringify(result)).not.toContain("private-marker");
        expect(result.next.length).toBeGreaterThan(0);
      }
    } finally { await proxy.stop(true); }
  });
}, 25_000);

test("the subscription check explains why a worker with both provider settings can still leave jobs queued", async () => {
  await fixture(async ({ check, path }) => {
    // Status can check the file without running the worker or calling a provider.
    expect((await check()).digestion).toBe("native_required");
    process.env.THE_ATLAS_NATIVE_WORKER = "true";
    expect((await check()).digestion).toBe("native_auth_required");
    process.env.THE_ATLAS_CODEX_HOME = path("private-marker");
    expect((await check()).digestion).toBe("jev_required");
    process.env.THE_ATLAS_JEV_API_KEY = "private-marker-jev-key";
    const blocked = await check();
    expect(blocked).toMatchObject({
      worker_enabled: true, native_route: "oauth", native_route_configured: true, digestion: "embedding_required",
    });
    expect(blocked.next.join(" ")).toContain("THE_ATLAS_EMBED_URL");
    expect(blocked.next.join(" ")).toContain("THE_ATLAS_EMBEDDING_DISABLED=true");
    process.env.THE_ATLAS_EMBEDDING_DISABLED = "true";
    expect(await check()).toMatchObject({ digestion: "native_auth_required", luna: "not_configured" });
    writeSignIn(path);
    expect(await check()).toMatchObject({ digestion: "configured", next: [] });
    delete process.env.THE_ATLAS_EMBEDDING_DISABLED;
    process.env.THE_ATLAS_EMBED_URL = "http://127.0.0.1:1/private-marker";
    expect(await check()).toMatchObject({ digestion: "configured", next: [] });
    process.env.THE_ATLAS_OPENAI_ROUTE = "subscription";
    process.env.OPENAI_API_KEY = "private-marker";
    expect(await check()).toMatchObject({openai_route:"subscription", native_route:"oauth", digestion:"configured", next:[]});
    for (const change of ["route","mode"]) {
      if (change==="route") delete process.env.THE_ATLAS_OPENAI_ROUTE;
      else {
        process.env.THE_ATLAS_OPENAI_ROUTE = "subscription";
        process.env.THE_ATLAS_OAUTH_READ_ONLY = "true";
      }
      const held=await check();
      expect(held).toMatchObject({native_restart_required:true,native_route_configured:false,
        digestion:"native_auth_required",luna:"not_configured"});
      expect(held.next).toHaveLength(1);
      expect(held.next[0]).toContain("restart the worker");
      expect(held.next[0]).not.toContain("API_KEY");
    }
  });
}, 15_000);

test("subscription-only checks never advise using an API key or echo an invalid route", async () => {
  await fixture(async ({check, path})=>{
    process.env.THE_ATLAS_NATIVE_WORKER = "true";
    process.env.OPENAI_API_KEY = "private-marker";
    process.env.THE_ATLAS_JEV_API_KEY = "private-marker-jev-key";
    process.env.THE_ATLAS_EMBEDDING_DISABLED = "true";
    expect(await check()).toMatchObject({openai_route:"default", native_route:"openai_responses"});
    process.env.THE_ATLAS_OPENAI_ROUTE = "subscription";
    const pinned = await check();
    expect(pinned).toMatchObject({openai_route:"subscription", native_route:"oauth", native_route_configured:false,
      luna:"not_configured", digestion:"native_auth_required"});
    expect(pinned.next.join(" ")).toContain("THE_ATLAS_CODEX_HOME");
    expect(pinned.next.join(" ")).not.toContain("API_KEY");
    process.env.THE_ATLAS_CODEX_HOME = path("private-marker");
    process.env.THE_ATLAS_OAUTH_READ_ONLY = "private-marker";
    const invalid = await check();
    expect(invalid).toMatchObject({native_route:"oauth", native_route_configured:false,
      luna:"not_configured", digestion:"native_auth_required"});
    expect(invalid.next).toHaveLength(1);
    expect(invalid.next[0]).toContain("THE_ATLAS_OAUTH_READ_ONLY");
    process.env.THE_ATLAS_OAUTH_READ_ONLY = "true";
    const missing=await check();
    expect(missing).toMatchObject({native_route_configured:true,luna:"not_configured",digestion:"native_auth_required"});
    expect(missing.next).toHaveLength(1);
    expect(missing.next[0]).toContain("Renew the same subscription");
    process.env.THE_ATLAS_OPENAI_ROUTE = "private-marker";
    const broken = await check();
    expect(broken).toMatchObject({openai_route:"invalid", native_route_configured:false});
    expect(broken.next).toHaveLength(1);
    expect(broken.next[0]).toContain("THE_ATLAS_OPENAI_ROUTE");
  });
}, 15_000);

test("check identifies invalid active endpoints without printing settings or requesting extra credentials",async()=>{
  await fixture(async ({check, path})=>{
    process.env.THE_ATLAS_NATIVE_WORKER="true";
    process.env.THE_ATLAS_JEV_API_KEY="private-marker-jev-key";
    process.env.THE_ATLAS_CODEX_HOME=path("private-marker");
    process.env.OPENAI_API_KEY="private-marker";
    for(const key of ["THE_ATLAS_OPENAI_BASE_URL","THE_ATLAS_JEV_URL","THE_ATLAS_EMBED_URL","THE_ATLAS_PROVIDER_BASE_URL"]){
      process.env[key]="http://private-marker.invalid";
      const result=await check();
      expect(result.digestion).toBe("provider_url_invalid");
      expect(result.next).toHaveLength(1);
      expect(result.next[0]).toContain(key);
      expect(result.next[0]).not.toContain("API_KEY");
      delete process.env[key];
    }
    process.env.THE_ATLAS_PROVIDER_API_KEY="";
    const masked=await check();
    expect(masked).toMatchObject({native_route:"openai_responses",native_route_configured:false,
      luna:"not_configured",digestion:"native_auth_required"});
    expect(masked.next).toHaveLength(1);
    expect(masked.next[0]).toContain("THE_ATLAS_PROVIDER_API_KEY");
    expect(masked.next[0]).toContain("empty");
  });
},15_000);

test("a read-only sign-in issue remains visible alongside missing JEV or embedding settings",async()=>{
  await fixture(async ({check,path})=>{
    process.env.THE_ATLAS_NATIVE_WORKER="true";
    process.env.THE_ATLAS_OPENAI_ROUTE="subscription";
    process.env.THE_ATLAS_CODEX_HOME=path("private-marker");
    process.env.THE_ATLAS_OAUTH_READ_ONLY="true";
    for(const [digestion,setting] of [["jev_required","THE_ATLAS_JEV_API_KEY"],["embedding_required","THE_ATLAS_EMBED_URL"]]){
      const result=await check();
      expect(result).toMatchObject({digestion,luna:"not_configured",native_route_configured:true});
      expect(result.next).toHaveLength(2);
      expect(result.next.join(" ")).toContain(setting);
      expect(result.next.join(" ")).toContain("Renew the same subscription");
      process.env.THE_ATLAS_JEV_API_KEY="private-marker-jev-key";
    }
  });
},15_000);

test("the check identifies malformed active settings without suggesting new credentials",async()=>{
  await fixture(async ({check})=>{
    process.env.THE_ATLAS_NATIVE_WORKER="true";
    process.env.THE_ATLAS_PROVIDER_API_KEY="private-marker";
    process.env.THE_ATLAS_JEV_API_KEY="private-marker-jev-key";
    process.env.THE_ATLAS_WORKER="private-marker";
    const held=await check();
    expect(held).toMatchObject({worker_enabled:false,digestion:"worker_disabled"});
    expect(held.next).toHaveLength(1);
    expect(held.next[0]).toContain("THE_ATLAS_WORKER");
    expect(held.next[0]).toContain("true");
    delete process.env.THE_ATLAS_WORKER;
    for(const key of ["EXTRACTION_MODEL","JEV_MODEL","EMBEDDING_MODEL","CODEX_REASONING_EFFORT",
      "INFERENCE_TIMEOUT_MS","OPENAI_PROJECT_ID","EMBEDDING_DISABLED"]){
      const name="THE_ATLAS_"+key;
      process.env[name]="private-marker\nsecond";
      const report=await check();
      expect(report.digestion).toBe("provider_setting_invalid");
      expect(report.next).toHaveLength(1);
      expect(report.next[0]).toContain(name);
      expect(report.next[0]).not.toContain("API_KEY");
      delete process.env[name];
    }
    expect(await check()).toMatchObject({worker_enabled:true,digestion:"configured",next:[]});
  });
},15_000);

test("missing, invalid and mismatched credentials fail without echoing bodies", async () => {
  await fixture(async ({ check, path, writeKey }) => {
    unlinkSync(path("agent.json"));
    expect((await check([], 1)).error.code).toBe("agent_file_required");
    writeKey({ token: null });
    expect((await check([], 1)).error.code).toBe("agent_file_required");
    writeKey({ token: "private-marker" });
    expect((await check([], 1)).error.code).toBe("agent_binding_required");
    writeKey({ agent_id: "different" });
    expect((await check([], 1)).error.code).toBe("agent_binding_required");
  });
}, 15_000);

test("unknown status fields and failed job details do not become output", async () => {
  await fixture(async ({ app, check, writeKey }) => {
    const older = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/v1/status") return Response.json({
          api_version: "v1", memory_inference: { curate: "private-marker", digestion: "private-marker", openai_route: "private-marker" },
        });
        if (path === "/v1/memory/jobs") return Response.json({
          api_version: "v1", data: ["failed", "retry", "private-marker", "__proto__"].map(
            status => ({ agent_id: "garden", status, error_code: "private-marker", event_id: "private-marker" })),
        });
        return app.fetch(request);
      },
    });
    try {
      writeKey({ url: older.url.origin });
      const report = await check();
      expect(report).toMatchObject({
        worker_enabled: "unknown", digestion: "unknown", openai_route:"unknown", native_route: "unknown", native_route_configured: "unknown",
        jev: "unknown", luna: "unknown", recent_memory_jobs: { sampled: 4, failed: 1, retry: 1, other: 2 },
      });
    } finally { await older.stop(true); }
  });
}, 15_000);
