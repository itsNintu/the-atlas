import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const linux = test.skipIf(process.platform !== "linux");
const marker = "private-marker";
const jev = marker + "-jev";
const pin = ["--expect-subscription"];
type Env = Record<string, string | undefined>;

// Never inherit the developer's service settings. An attempted request
// (including a token refresh), command or listener fails the subprocess.
function isolated(run: (check: (env?: Env, exit?: number, args?: string[]) => any, home: string, file: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-worker-"));
  const home = join(dir, marker);
  const file = join(dir, "jev.env");
  const guard = join(dir, "offline.ts");
  try {
    mkdirSync(home, { mode: 0o700 });
    writeFileSync(guard, "globalThis.fetch = Bun.serve = Bun.spawn = Bun.spawnSync = () => process.exit(83);");
    writeFileSync(join(dir, ".env"), "THE_ATLAS_WORKER=false\nTHE_ATLAS_JEV_API_KEY=ambient\n");
    writeFileSync(file, "THE_ATLAS_JEV_API_KEY=" + jev + "\n", { mode: 0o600 });
    signIn(home);
    const before = readdirSync(dir);
    run((env = {}, exit = 0, args = pin) => {
      const login = join(home, "auth.json");
      const initial = readFileSync(login, "utf8"), changed = statSync(login).mtimeMs;
      const p = Bun.spawnSync([process.execPath, "--no-env-file", "--no-install", "--preload", guard,
        join(import.meta.dir, "../src/cli.ts"), "worker-check", ...args], {
        cwd: dir, stdout: "pipe", stderr: "pipe", stdin: "ignore", timeout: 5000,
        env: {
          HOME: dir, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", BUN_CONFIG_VERBOSE_FETCH: "curl", THE_ATLAS_DB: join(dir, "unused.sqlite"),
          THE_ATLAS_NATIVE_WORKER: "true", THE_ATLAS_OPENAI_ROUTE: "subscription", THE_ATLAS_CODEX_HOME: home,
          THE_ATLAS_OAUTH_READ_ONLY: "true", THE_ATLAS_JEV_API_KEY_FILE: file, THE_ATLAS_EMBEDDING_DISABLED: "true",
          THE_ATLAS_EXTRACTION_MODEL: marker + "-model", THE_ATLAS_JEV_MODEL: marker + "-jev-model",
          OPENAI_API_KEY: marker + "-ambient", ...env,
        },
      });
      expect(p.stderr.length).toBe(0);
      expect(p.exitCode).toBe(exit);
      const out = p.stdout.toString();
      for (const value of [dir, marker, JSON.parse(initial).tokens.access_token]) expect(out.includes(value)).toBeFalse();
      expect(readdirSync(dir)).toEqual(before);
      expect(readdirSync(home)).toEqual(["auth.json"]);
      expect(readFileSync(login, "utf8")).toBe(initial);
      expect(statSync(login).mtimeMs).toBe(changed);
      return JSON.parse(out);
    }, home, file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function signIn(home: string, expires = 3600, interrupted = false) {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expires,
    "https://api.openai.com/auth": { chatgpt_account_id: marker + "-account" } })).toString("base64url");
  const tokens = { access_token: "local." + payload + ".fixture", refresh_token: marker + "-refresh" };
  writeFileSync(join(home, "auth.json"), JSON.stringify({ tokens, atlas_refresh_ambiguous_at: interrupted || undefined }),
    { mode: 0o600 });
}

linux("offline worker settings require a deliberate subscription pin even when OAuth wins the default", () => isolated(check => {
  expect(check({ THE_ATLAS_OPENAI_PROJECT_ID: marker + " ignored", THE_ATLAS_OPENAI_BASE_URL: marker })).toMatchObject({
    ok: true, worker_enabled: true, digestion: "configured", openai_route: "subscription", native_route: "oauth",
    sign_in: "eligible", oauth_mode: "read_only", jev_key: "file", embedding: "disabled_explicitly", next: [],
  });
  const unpinned = { THE_ATLAS_OPENAI_ROUTE: undefined, THE_ATLAS_EMBEDDING_DISABLED: undefined };
  const api = check(unpinned, 1);
  expect(api).toMatchObject({ ok: false, openai_route: "default", native_route: "openai_responses",
    digestion: "configured", sign_in: "not_selected", embedding: "openai_compatible" });
  expect(api.next.join(" ")).toContain("THE_ATLAS_OPENAI_ROUTE=subscription");
  expect(check(unpinned, 0, [])).toMatchObject({ ok: true, native_route: "openai_responses" });
  const masked = check({ ...unpinned, THE_ATLAS_PROVIDER_API_KEY: "" }, 1, []);
  expect(masked).toMatchObject({
    ok: false, native_route: "openai_responses", digestion: "native_auth_required", sign_in: "not_selected",
  });
  expect(masked.next.join(" ")).toContain("THE_ATLAS_PROVIDER_API_KEY");
  for (const key of ["THE_ATLAS_OPENAI_BASE_URL", "THE_ATLAS_PROVIDER_BASE_URL", "THE_ATLAS_OPENAI_PROJECT_ID"]) {
    const invalid = check({ ...unpinned, [key]: marker + " invalid" }, 1, []);
    expect(invalid.next.join(" ")).toContain(key);
    expect(invalid.next.join(" ")).not.toContain("THE_ATLAS_PROVIDER_API_KEY");
  }
  expect(check({ THE_ATLAS_OPENAI_ROUTE: undefined, OPENAI_API_KEY: undefined }, 1)).toMatchObject({
    ok: false, openai_route: "default", native_route: "oauth", sign_in: "eligible", digestion: "configured",
  });
  expect(check({ THE_ATLAS_OPENAI_ROUTE: "", THREADATLAS_OPENAI_ROUTE: "subscription" }, 1)).toMatchObject({
    ok: false, openai_route: "invalid", native_route: "not_selected", sign_in: "not_selected", digestion: "native_required",
  });
}), 15_000);

linux("local JEV diagnosis distinguishes ambiguous settings, invalid files and credential reuse", () => isolated((check, _, file) => {
  const direct = { THE_ATLAS_JEV_API_KEY_FILE: undefined, THE_ATLAS_JEV_API_KEY: jev };
  expect(check(direct)).toMatchObject({ ok: true, jev_key: "environment" });
  expect(check({ THE_ATLAS_JEV_API_KEY_FILE: undefined, THREADATLAS_JEV_API_KEY_FILE: file })).toMatchObject({
    ok: true, jev_key: "file",
  });
  const blocked = (env: Env, jev_key: string) => {
    const diagnosis = check(env, 1);
    expect(diagnosis).toMatchObject({ ok: false, digestion: "jev_required", jev_key });
    expect(diagnosis.next.join(" ")).toContain("JEV");
  };
  blocked({ THE_ATLAS_JEV_API_KEY: jev }, "conflicting_sources");
  blocked({ THREADATLAS_JEV_API_KEY: "" }, "conflicting_sources");
  blocked({ ...direct, THE_ATLAS_JEV_API_KEY: marker + " key" }, "invalid_environment");
  blocked({ ...direct, THREADATLAS_PROVIDER_API_KEY: jev }, "credential_reused");
  blocked({ ...direct, THE_ATLAS_JEV_API_KEY: marker + "-refresh" }, "credential_reused");
  blocked({ OPENAI_API_KEY: jev }, "credential_reused");
  chmodSync(file, 0o644);
  blocked({}, "invalid_file");
  blocked({ THE_ATLAS_JEV_API_KEY_FILE: "relative" }, "invalid_file");
}), 15_000);

linux("strict TypeSafe readiness uses the isolated trial's direct JEV credential bounds", () => isolated(check => {
  const direct = { THE_ATLAS_JEV_API_KEY_FILE: undefined };
  const env = (size: number) => ({ ...direct, THE_ATLAS_JEV_API_KEY: marker.padEnd(size, "!") });
  for (const size of [16, 2048]) expect(check(env(size))).toMatchObject({
    ok: true, digestion: "configured", jev_key: "environment", next: [],
  });
  for (const size of [15, 2049]) {
    const settings = env(size);
    const blocked = check(settings, 1);
    expect(blocked).toMatchObject({ ok: false, digestion: "configured", jev_key: "environment" });
    expect(blocked.next.join(" ")).toContain("THE_ATLAS_JEV_API_KEY");
    expect(blocked.next.join(" ")).toContain("16");
    expect(blocked.next.join(" ")).toContain("2048");
    // Normal startup and custom JEV endpoints retain their existing header rules.
    expect(check(settings, 0, []).ok).toBeTrue();
    for (const url of ["http://127.0.0.1:8000/v1/systemone", "https://other.invalid/v1/systemone"])
      expect(check({ ...settings, THE_ATLAS_JEV_URL: url }).ok).toBeTrue();
  }
  expect(check({ ...direct, THREADATLAS_JEV_API_KEY: marker,
    THREADATLAS_JEV_URL: "https://API.TYPESAFE.AI:443/v1/systemone" }, 1).ok).toBeFalse();
}), 15_000);

linux("strict subscription readiness flags a relative sign-in directory before a cloud trial", () => isolated(check => {
  // The same folder is accessible from the current working directory.
  // The isolated trial and a supervised service need a stable path.
  const relative = { THE_ATLAS_CODEX_HOME: marker };
  expect(check(relative, 0, []).ok).toBeTrue();
  const report = check(relative, 1);
  expect(report).toMatchObject({ ok: false, digestion: "configured" });
  expect(report.next.join(" ")).toContain("THE_ATLAS_CODEX_HOME");
  expect(report.next.join(" ")).toContain("absolute");
}), 15_000);

linux("sign-in inspection follows worker renewal rules without changing the file or contacting a provider", () => isolated((check, home) => {
  signIn(home, -60);
  expect(check({}, 1)).toMatchObject({ ok: false, sign_in: "unusable", digestion: "native_auth_required" });
  const writable = { THE_ATLAS_OAUTH_READ_ONLY: "false" };
  expect(check(writable)).toMatchObject({ ok: true, sign_in: "eligible", oauth_mode: "writable" });
  signIn(home, -60, true);
  expect(check(writable, 1)).toMatchObject({ ok: false, sign_in: "unusable" });
  signIn(home);
  chmodSync(home, 0o755);
  expect(check(writable, 1)).toMatchObject({ ok: false, sign_in: "unusable" });
  chmodSync(home, 0o700);
  chmodSync(join(home, "auth.json"), 0o644);
  expect(check({}, 1)).toMatchObject({ ok: false, sign_in: "unusable" });
  const invalid = check({ THE_ATLAS_OAUTH_READ_ONLY: marker }, 1);
  expect(invalid).toMatchObject({ ok: false, oauth_mode: "invalid", digestion: "native_auth_required" });
  expect(invalid.next.join(" ")).toContain("THE_ATLAS_OAUTH_READ_ONLY");
}), 15_000);

linux("the startup check reports missing choices together and rejects invalid active settings", () => isolated(check => {
  const unset = { THE_ATLAS_EMBEDDING_DISABLED: undefined };
  const missing = check({ ...unset, THE_ATLAS_CODEX_HOME: undefined, THE_ATLAS_JEV_API_KEY_FILE: undefined }, 1);
  expect(missing).toMatchObject({ ok: false, sign_in: "missing", jev_key: "missing", embedding: "unconfigured" });
  for (const key of ["THE_ATLAS_CODEX_HOME", "THE_ATLAS_JEV_API_KEY", "THE_ATLAS_EMBEDDING_DISABLED"])
    expect(missing.next.join(" ")).toContain(key);
  expect(check({ ...unset, THE_ATLAS_EMBED_COMMAND: marker }, 1)).toMatchObject({ digestion: "embedding_required" });
  expect(check({ ...unset, THE_ATLAS_EMBED_URL: "http://127.0.0.1:1/" + marker })).toMatchObject({
    ok: true, embedding: "http",
  });
  for (const [key, value, digestion] of [
    ["THE_ATLAS_WORKER", "false", "worker_disabled"], ["THE_ATLAS_WORKER", marker, "worker_disabled"],
    ["THE_ATLAS_NATIVE_WORKER", "1", "native_required"], ["THE_ATLAS_EMBEDDING_DISABLED", marker, "provider_setting_invalid"],
    ["THE_ATLAS_JEV_URL", "https://" + marker + "@example.invalid", "provider_url_invalid"],
    ["THE_ATLAS_EMBED_URL", "http://example.invalid/" + marker, "provider_url_invalid"],
    ["THE_ATLAS_JEV_MODEL", " ", "provider_setting_invalid"], ["THE_ATLAS_INFERENCE_TIMEOUT_MS", "0", "provider_setting_invalid"],
  ]) {
    const result = check({ ...(key === "THE_ATLAS_EMBED_URL" && unset), [key]: value }, 1);
    expect(result).toMatchObject({ ok: false, digestion });
    expect(result.next.join(" ")).toContain(key);
  }
  for (const args of [["--db"], ["--credential-file", marker], ["--url", marker], [...pin, ...pin], ["--expect-subscription=true"]])
    expect(check({}, 1, args).error.code).toBe("invalid_request");
}), 15_000);
