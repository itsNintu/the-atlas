import { test, expect } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  const path = (name: string) => join(dir, name);
  const read = (name: string) => JSON.parse(readFileSync(path(name), "utf8"));
  const cli = (...args: string[]) => {
    const proc = Bun.spawnSync([process.execPath, "--no-env-file", join(import.meta.dir, "../src/cli.ts"), ...args], {
      cwd: dir, env: {}, timeout: 5000, stdout: "pipe", stderr: "pipe",
    });
    // Never dump subprocess output into a test failure.
    expect(proc.stderr.length).toBe(0);
    expect(/ta_[A-Za-z0-9_-]{43}|"token(_hash)?"/.test(proc.stdout.toString())).toBe(false);
    const receipt = JSON.parse(proc.stdout.toString());
    expect(proc.exitCode).toBe(receipt.error ? 1 : 0);
    return receipt;
  };
  const create = (agent: string, file: string, ...extra: string[]) =>
    cli("provision-agent", "--agent-id", agent, "--credential-file", file, ...extra);
  return { cli, create, path, read, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test("local CLI creates a private non-admin credential usable by a companion host", async () => {
  const w = workspace();
  const file = "data/wren.credentials.json";
  let store: Store | undefined;
  try {
    const admin = w.cli("bootstrap", "--name", "Synthetic studio", "--url", "http://127.0.0.1:9001/");
    const receipt = w.create("wren", file, "--name", "Wren");
    expect(receipt.secret_printed).toBe(false);
    expect(receipt.workspace_id).toBe(admin.workspace_id);
    expect(receipt.scopes).toEqual(["agent:wren", "user:alex", "business:alex"]);
    if (process.platform !== "win32") expect(statSync(w.path(file)).mode & 0o777).toBe(0o600);
    const key = w.read(file);
    expect(Object.keys(key).sort()).toEqual(["agent_id", "name", "token", "url"]);
    expect([key.agent_id, key.name, key.url]).toEqual(["wren", "Wren", "http://127.0.0.1:9001"]);
    expect(key.token === w.read("data/admin.credentials.json").token).toBe(false);
    store = new Store(w.path("data/the-atlas.sqlite"));
    const actor = store.authenticate(key.token);
    expect([actor.is_admin, actor.kind, actor.id]).toEqual([0, "agent", receipt.principal_id]);
    const app = new App(store);
    for (const action of ["read", "write", "delete"])
      expect(app.memory.authorize(actor, key.agent_id, action).sort()).toEqual([...receipt.scopes].sort());
    expect(() => app.memory.authorize(actor, "other")).toThrow("server-bound");
    const client = atlasCompanion({
      endpoint: key.url + "/mcp", token: key.token, unverified_speaker: true,
      embedding_wait_ms: 0, fetch: request => app.fetch(request),
    });
    const thread_id = "synthetic-garden";
    const packet = await client.beforeTurn({ thread_id, query: "", token_budget: 0 });
    expect(packet.retrieval.conversation_scope).toBe("thread");
    expect(packet.agent_context).toBe("");
    const capture = await client.remember({ thread_id, messages: [
      { role: "user", message_id: "u1", content: "I’ve been planting tulips." },
    ] });
    expect(capture.accepted).toBe(1);
    expect((await client.forget({ thread_id, message_ids: ["u1"] })).deleted).toBe(1);
  } finally {
    store?.close();
    w.close();
  }
});

test("local agent provisioning refuses duplicates, invalid settings and unprivileged credentials without partial writes", () => {
  const w = workspace();
  const file = "agent.json", failed = "failed.json", admin = "admin.json", db = "studio.sqlite";
  const flags = ["--db", db, "--admin-credential", admin];
  try {
    expect(w.create("wren", file, ...flags).error.code).toBe("local_workspace_required");
    expect(existsSync(w.path(db))).toBe(false);
    w.cli("bootstrap", "--db", db, "--credential-file", admin);
    const old = w.read(admin).token;
    expect(w.create("wren", file, ...flags).secret_printed).toBe(false);
    const key = w.read(file).token;
    expect(w.create("other", file, ...flags).error.code).toBe("credential_file_exists");
    expect(w.create("wren", failed, ...flags).error.code).toBe("binding_conflict");
    expect(w.create("Bad ID", failed, ...flags).error.code).toBe("invalid_agent");
    expect(w.create("other", failed, "--db", db, "--admin-credential", file).error.code).toBe("forbidden");
    for (const url of ["http://example.invalid", "https://example.invalid/mcp", "https://user@example.invalid"])
      expect(w.create("other", failed, ...flags, "--url", url).error.code).toBe("invalid_url");
    if (process.platform !== "win32") {
      chmodSync(w.path(admin), 0o644);
      expect(!!w.create("other", failed, ...flags).error).toBe(true);
      chmodSync(w.path(admin), 0o600);
    }
    expect(existsSync(w.path(failed))).toBe(false);
    expect(w.read(file).token === key && w.read(admin).token === old).toBe(true);
    const store = new Store(w.path(db));
    try {
      expect(store.one("SELECT count(*) AS n FROM principals").n).toBe(2);
      expect(store.one("SELECT count(*) AS n FROM credentials").n).toBe(2);
      expect(store.one("SELECT count(*) AS n FROM memory_bindings").n).toBe(1);
      expect(store.one("SELECT count(*) AS n FROM memory_grants").n).toBe(9);
      expect(store.one("SELECT count(*) AS n FROM audit WHERE operation='cli provision-agent'").n).toBe(1);
    } finally { store.close(); }
  } finally { w.close(); }
});

test("CLI diagnostics follow the saved origin unless overridden and never print bearer traces", async () => {
  const w = workspace();
  const marker = "synthetic-trace-marker";
  const calls: string[] = [];
  const listener = (site: string) => Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      calls.push(site);
      return Response.json({ site, path: new URL(request.url).pathname,
        authorized: request.headers.get("authorization") === "Bearer " + marker });
    },
  });
  const saved = listener("saved"), other = listener("override");
  function credential(url: unknown) {
    const file = crypto.randomUUID() + ".json";
    writeFileSync(w.path(file), JSON.stringify({ url, token: marker }), { flag: "wx", mode: 0o600 });
    return file;
  }
  async function run(args: string[], env: Record<string, string> = {}) {
    const proc = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "../src/cli.ts"), ...args], {
      cwd: w.path("."), env: { BUN_CONFIG_VERBOSE_FETCH: "curl", ...env },
      timeout: 5000, stdout: "pipe", stderr: "pipe",
    });
    const [code, out, err] = await Promise.all([
      proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
    ]);
    expect(err.length).toBe(0);
    expect(out.includes(marker)).toBe(false);
    const receipt = JSON.parse(out);
    expect(code).toBe(receipt.error ? 1 : 0);
    return receipt;
  }
  try {
    const file = credential(saved.url.origin);
    const doctor = ["doctor", "--credential-file", file];
    const override = { THE_ATLAS_URL: other.url.origin };
    expect(await run(doctor)).toEqual({ site: "saved", path: "/v1/status", authorized: true });
    expect((await run(doctor, override)).site).toBe("override");
    expect((await run([...doctor, "--url", saved.url.origin], override)).site).toBe("saved");
    for (const url of [saved.url.origin + "/mcp", saved.url.origin + "?q=private", "invalid", null])
      expect((await run(["doctor", "--credential-file", credential(url)])).error.code).toBe("invalid_url");
    const crossOrigin = ["api", "GET", other.url.origin + "/v1/status", "--credential-file", file];
    expect((await run(crossOrigin)).error.code).toBe("cli_error");
    expect(calls).toEqual(["saved", "override", "saved"]);
  } finally {
    await Promise.all([saved.stop(true), other.stop(true)]);
    w.close();
  }
});
