import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { App } from "../src/app.ts";
import { Store, hash } from "../src/store.ts";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";

async function fixture(run: (ctx: {
  app: App;
  host: string;
  check: (args?: string[], exit?: number) => Promise<any>;
  path: (file: string) => string;
  writeKey: (change: object) => void;
}) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-check-"));
  const path = (file: string) => join(dir, file);
  const store = new Store(":memory:");
  const app = new App(store);
  const admin = store.bootstrap("Synthetic garden");
  const agent_id = "garden";
  const secret = crypto.randomUUID();
  app.memory.provision(store.authenticate(admin.token), { agent_id, name: "Synthetic", token_hash: hash(secret) });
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
    for (const marker of [secret, admin.token, "private-marker", "I am grieving.", "iris-message"])
      expect(out.includes(marker)).toBe(false);
    return JSON.parse(out);
  };
  const settings = ["MCP_OWNER_AGENTS", "WORKER", "NATIVE_WORKER", "PROVIDER_API_KEY", "JEV_API_KEY", "CODEX_HOME"];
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

test("a successful guest read distinguishes a missing owner mapping and a disabled learning pipeline", async () => {
  await fixture(async ({ check, app, host, path }) => {
    process.env.THE_ATLAS_WORKER = "false";
    process.env.THE_ATLAS_NATIVE_WORKER = "true";
    const first = await check(["--expect-owner"], 1);
    expect(first).toMatchObject({
      guest_cue: "listen", server_speaker: "guest", audience_matches: false,
      worker_enabled: false, native_route: "oauth", native_route_configured: false,
      jev: "not_configured", recent_memory_jobs: { sampled: 0 },
    });
    expect(first.next.join(" ")).toContain("THE_ATLAS_MCP_OWNER_AGENTS");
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
    process.env.THE_ATLAS_JEV_API_KEY = "private-marker";
    expect(await check()).toMatchObject({
      native_route: "openai_responses", native_route_configured: true,
      jev: "no_hold_reported", worker_enabled: false, recent_memory_jobs: { queued: 1 },
    });
  });
}, 15_000);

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
          api_version: "v1", memory_inference: { curate: "private-marker" },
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
        worker_enabled: "unknown", native_route: "unknown", native_route_configured: "unknown",
        jev: "unknown", luna: "unknown", recent_memory_jobs: { sampled: 4, failed: 1, retry: 1, other: 2 },
      });
    } finally { await older.stop(true); }
  });
}, 15_000);
