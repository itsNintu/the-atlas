import { expect, test } from "bun:test";
import { chmodSync, linkSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { jevAPIKey, jevKeyStatus } from "../src/config.ts";
import { JevClient } from "../src/jev.ts";
import { MemoryWorker } from "../src/memory.ts";
import { at, fixture } from "./helpers.ts";

const linux = test.skipIf(process.platform !== "linux");
const key = "synthetic-jev-file-key";
const assignment = "THE_ATLAS_JEV_API_KEY=" + key + "\n";

async function withFile(run: (home: string, file: string) => Promise<void>) {
  const home = mkdtempSync(resolve(tmpdir(), "atlas jev file "));
  const file = join(home, "jev.env");
  const env: Record<string, string | undefined> = {
    THE_ATLAS_NATIVE_WORKER: "true", THE_ATLAS_WORKER: "true", THE_ATLAS_OPENAI_ROUTE: "subscription",
    THE_ATLAS_CODEX_HOME: home, THE_ATLAS_OAUTH_READ_ONLY: "true", THE_ATLAS_EMBEDDING_DISABLED: "true",
    OPENAI_API_KEY: "ambient-openai-fixture", THE_ATLAS_PROVIDER_API_KEY: "dedicated-openai-fixture",
    THREADATLAS_PROVIDER_API_KEY: "legacy-openai-fixture",
    THE_ATLAS_JEV_API_KEY: undefined, THREADATLAS_JEV_API_KEY: undefined,
    THE_ATLAS_JEV_API_KEY_FILE: file, THREADATLAS_JEV_API_KEY_FILE: undefined,
    THE_ATLAS_JEV_URL: "http://127.0.0.1:1/jev",
  };
  const before = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  const update = (values: typeof env) => {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  update(env);
  try {
    await run(home, file);
  } finally {
    update(before);
    rmSync(home, { recursive: true, force: true });
  }
}

test("direct JEV settings reject OpenAI keys even when a subscription masks them", () => withFile(async () => {
  delete process.env.THE_ATLAS_JEV_API_KEY_FILE;
  const original = globalThis.fetch;
  let sends = 0;
  globalThis.fetch = (async () => { sends++; throw Error("unexpected dispatch"); }) as unknown as typeof fetch;
  try {
    const client = new JevClient();
    for (const name of ["THREADATLAS_JEV_API_KEY", "THE_ATLAS_JEV_API_KEY"]) {
      process.env[name] = key;
      expect(jevAPIKey()).toBe(key);
      for (const provider of ["OPENAI_API_KEY", "THE_ATLAS_PROVIDER_API_KEY", "THREADATLAS_PROVIDER_API_KEY"]) {
        process.env[name] = process.env[provider]!;
        expect(jevAPIKey()).toBeUndefined();
        await expect(client.auditAdmission({})).rejects.toMatchObject({ code: "jev_unconfigured" });
      }
      delete process.env[name];
    }
    expect(sends).toBe(0);
  } finally { globalThis.fetch = original; }
}));

linux("the Linux worker accepts only a bounded, private, single-assignment JEV file", () => withFile(async (home, file) => {
  expect(jevAPIKey()).toBeUndefined();
  writeFileSync(file, assignment, { mode: 0o600 });
  expect(jevAPIKey()).toBe(key);
  expect(process.env.THE_ATLAS_JEV_API_KEY).toBeUndefined();
  chmodSync(file, 0o644);
  expect(jevAPIKey()).toBeUndefined();
  chmodSync(file, 0o600);
  linkSync(file, file + ".alias");
  expect(jevAPIKey()).toBeUndefined();
  unlinkSync(file + ".alias");
  symlinkSync(file, file + ".link");
  for (const path of ["", "jev.env", home, file + ".link"]) {
    process.env.THE_ATLAS_JEV_API_KEY_FILE = path;
    expect(jevAPIKey()).toBeUndefined();
  }
  process.env.THE_ATLAS_JEV_API_KEY_FILE = file;
  for (const invalid of [assignment.repeat(2), assignment + "OTHER=value", assignment.padEnd(4097),
    "THE_ATLAS_JEV_API_KEY=x", "THE_ATLAS_JEV_API_KEY=$(echo " + key + ")", "THREADATLAS_JEV_API_KEY=" + key]) {
    writeFileSync(file, invalid);
    expect(jevAPIKey()).toBeUndefined();
  }
  for (const quote of ["'", '"']) {
    writeFileSync(file, "export THE_ATLAS_JEV_API_KEY=" + quote + key + quote + "\r\n");
    expect(jevAPIKey()).toBe(key);
  }
  for (const provider of ["OPENAI_API_KEY", "THE_ATLAS_PROVIDER_API_KEY", "THREADATLAS_PROVIDER_API_KEY"]) {
    writeFileSync(file, "THE_ATLAS_JEV_API_KEY=" + process.env[provider]);
    expect(jevAPIKey()).toBeUndefined();
  }
}));

linux("JEV key sources never fall back across the rename or between direct and file settings", () => withFile(async (_, file) => {
  writeFileSync(file, assignment, { mode: 0o600 });
  process.env.THREADATLAS_JEV_API_KEY_FILE = file;
  delete process.env.THE_ATLAS_JEV_API_KEY_FILE;
  expect(jevAPIKey()).toBe(key);
  process.env.THE_ATLAS_JEV_API_KEY_FILE = "";
  expect(jevAPIKey()).toBeUndefined();
  for (const direct of ["THREADATLAS_JEV_API_KEY", "THE_ATLAS_JEV_API_KEY"]) {
    for (const value of ["", key, "another-jev-fixture"]) {
      process.env[direct] = value;
      for (const path of [file, file + ".missing"]) {
        process.env.THE_ATLAS_JEV_API_KEY_FILE = path;
        expect(jevAPIKey()).toBeUndefined();
      }
      delete process.env.THE_ATLAS_JEV_API_KEY_FILE;
      expect(jevAPIKey()).toBeUndefined();
    }
    delete process.env[direct];
  }
  delete process.env.THREADATLAS_JEV_API_KEY_FILE;
  process.env.THREADATLAS_JEV_API_KEY = key;
  expect(jevAPIKey()).toBe(key);
  process.env.THE_ATLAS_JEV_API_KEY = "";
  expect(jevAPIKey()).toBeUndefined();
}));

linux("an offline JEV check cannot attest a different key after reading the subscription", () => withFile(async (_, file) => {
  writeFileSync(file, assignment, { mode: 0o600 });
  const original = jevAPIKey();
  expect(jevKeyStatus(original)).toBe("file");
  writeFileSync(file, assignment.replace(key, key + "-renewed"));
  expect(jevKeyStatus(original)).toBe("changed");
  expect(jevKeyStatus(jevAPIKey())).toBe("file");
  unlinkSync(file);
  expect(jevKeyStatus(original)).toBe("changed");
  expect(jevKeyStatus(jevAPIKey())).toBe("invalid_file");
}));

linux("a selected subscription sign-in blocks copied JEV credentials at startup, status and dispatch", () => withFile(async (home, file) => {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now()/1000) + 3600,
    "https://api.openai.com/auth": { chatgpt_account_id: "test-account" } })).toString("base64url");
  const tokens = { access_token: "local." + payload + ".fixture", refresh_token: "synthetic-refresh-token",
    id_token: "synthetic-identity-token" };
  const auth = { tokens, OPENAI_API_KEY: "synthetic-login-api-key" };
  const login = join(home, "auth.json");
  writeFileSync(login, JSON.stringify(auth), { mode: 0o600 });
  const { store, app, owner, call } = await fixture();
  const worker = new MemoryWorker(store, app.memory.inference);
  const client = new JevClient();
  const original = globalThis.fetch;
  let sends = 0;
  globalThis.fetch = (async () => { sends++; throw Error("offline"); }) as unknown as typeof fetch;
  try {
    const actor = store.authenticate(owner.token);
    app.memory.bind(actor, actor.id, "wren");
    app.memory.event(actor, {
      client_id: "synthetic", agent_id: "wren", role: "user", author_id: "alex", operation: "upsert",
      thread_id: "test", event_id: "message", revision: 1, observed_at: at, occurred_at: at,
      content: "I finished knitting the green scarf.", metadata: {},
    });
    const status = async (configured: boolean) => {
      const health = (await call("GET", "/v1/status")).body.memory_inference;
      const discovery = (await call("GET", "/v1/memory/connector")).body.data;
      const providers = { luna: { configured: true }, jev: { configured } };
      const digestion = configured ? "configured" : "jev_required";
      expect(health).toMatchObject({ digestion, availability: providers });
      expect(discovery).toMatchObject({ digestion, providers });
      const serialized = JSON.stringify([health, discovery]);
      for (const secret of [home, ...Object.values(tokens), auth.OPENAI_API_KEY, "jevConflict"])
        expect(serialized).not.toContain(secret);
    };
    for (const copied of [...Object.values(tokens), auth.OPENAI_API_KEY]) {
      writeFileSync(file, "THE_ATLAS_JEV_API_KEY=" + copied, { mode: 0o600 });
      await status(false);
      expect(await worker.runOnce()).toBe(false);
      await expect(client.auditAdmission({})).rejects.toMatchObject({ code: "jev_unconfigured" });
      delete process.env.THE_ATLAS_JEV_API_KEY_FILE;
      process.env.THE_ATLAS_JEV_API_KEY = copied;
      await status(false);
      await expect(worker.inference.audit!({})).rejects.toMatchObject({ code: "jev_unconfigured" });
      delete process.env.THE_ATLAS_JEV_API_KEY;
      process.env.THE_ATLAS_JEV_API_KEY_FILE = file;
    }
    expect(sends).toBe(0);
    expect(store.one("SELECT status,attempts FROM memory_jobs")).toEqual({ status: "queued", attempts: 0 });
    expect(store.one("SELECT 1 FROM memory_event_admissions")).toBeNull();
    writeFileSync(file, assignment);
    await status(true);
    // A key replacement after the sign-in check must not authorize the new key.
    await expect(client.auditAdmission({}, send => {
      writeFileSync(file, "THE_ATLAS_JEV_API_KEY=" + tokens.id_token);
      return send();
    })).rejects.toMatchObject({ code: "jev_unconfigured" });
    expect(sends).toBe(0);
    // API-first selection ignores an unrelated local sign-in.
    delete process.env.THE_ATLAS_OPENAI_ROUTE;
    unlinkSync(login);
    writeFileSync(file, assignment);
    await expect(client.auditAdmission({})).rejects.toMatchObject({ code: "jev_unavailable" });
    expect(sends).toBe(1);
  } finally {
    globalThis.fetch = original;
    store.close();
  }
}));

linux("the offline-checked file enables subscription readiness and withdrawal defers the same job", () => withFile(async (home, file) => {
  const raw = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600,
    "https://api.openai.com/auth": { chatgpt_account_id: "test-account" } })).toString("base64url");
  writeFileSync(join(home, "auth.json"), JSON.stringify({ tokens: {
    access_token: "local." + raw + ".fixture", refresh_token: "synthetic-refresh",
  } }), { mode: 0o600 });
  const { store, app, owner, call } = await fixture();
  const worker = new MemoryWorker(store, app.memory.inference);
  const original = globalThis.fetch;
  const requests: string[] = [];
  let correctKey = false;
  // Stop at the local send boundary. No provider decision is supplied.
  globalThis.fetch = (async (input: unknown, init: RequestInit): Promise<Response> => {
    requests.push(String(input));
    correctKey = new Headers(init.headers).get("authorization") === "Bearer " + key;
    unlinkSync(file);
    throw Error("offline");
  }) as typeof fetch;
  try {
    const actor = store.authenticate(owner.token);
    app.memory.bind(actor, actor.id, "wren");
    const { job_id } = app.memory.event(actor, {
      client_id: "synthetic", agent_id: "wren", role: "user", author_id: "alex", operation: "upsert",
      thread_id: "test", event_id: "message", revision: 1, observed_at: at, occurred_at: at,
      content: "I finished knitting the green scarf.", metadata: {},
    });
    const job = () => store.one("SELECT status,attempts,error_code FROM memory_jobs WHERE id=?", job_id);
    const check = async (configured: boolean) => {
      const { body } = await call("GET", "/v1/status");
      expect(body.memory_inference).toMatchObject({
        digestion: configured ? "configured" : "jev_required", openai_route: "subscription",
        curate: "atlas_native_oauth_http_sse", availability: { jev: { configured } },
      });
      for (const secret of [home, key, raw]) expect(JSON.stringify(body)).not.toContain(secret);
    };
    await check(false);
    expect(await worker.runOnce()).toBe(false);
    expect(job()).toMatchObject({ status: "queued", attempts: 0 });
    writeFileSync(file, assignment, { mode: 0o600 });
    const diagnostic = Bun.spawnSync([process.execPath, "--no-env-file", "--no-install",
      "scripts/test-companion-native.ts", "--subscription-check", home, file], {
      env: { HOME: home, PATH: process.env.PATH }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    expect(diagnostic.exitCode).toBe(0);
    expect(diagnostic.stderr.length).toBe(0);
    expect(JSON.parse(diagnostic.stdout.toString())).toMatchObject({
      state: "configured_offline", requests: { jev: 0, subscription: 0 },
    });
    await check(true);
    expect(await worker.runOnce()).toBe(true);
    expect(requests).toEqual(["http://127.0.0.1:1/jev"]);
    expect(correctKey).toBe(true);
    expect(job()).toEqual({ status: "retry", attempts: 0, error_code: "memory_configuration_changed" });
    await check(false);
    writeFileSync(file, assignment, { mode: 0o600 });
    await check(true);
    expect(process.env.THE_ATLAS_JEV_API_KEY).toBeUndefined();
  } finally {
    globalThis.fetch = original;
    store.close();
  }
}));
