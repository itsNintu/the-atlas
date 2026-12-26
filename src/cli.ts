#!/usr/bin/env bun
import { setting, databasePath } from "./config.ts";
import { version } from "../package.json";
import { Store, hash, id } from "./store.ts";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  openSync,
  writeFileSync,
  closeSync,
  unlinkSync,
  readFileSync,
  statSync,
  fsyncSync,
  existsSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { ApiError } from "./errors.ts";
import { resetDerivedBrain } from "./derived-reset.ts";
import { applyCanonicalGraphRepair, canonicalGraphRepairPlan } from "./memory-canonical-repair.ts";

const command = process.argv[2];
const companionCheckUsage = "companion-check --credential-file AGENT_FILE [--expect-owner] [--expect-capture] [--expect-subscription-worker] [--url ORIGIN]";
const workerCheckUsage = "worker-check [--expect-subscription]";
// These commands have their own strict arguments. The offline worker
// check accepts no database, agent credentials or server override.
const args = command === "companion-stdio" || command === "worker-check" ? [] : process.argv.slice(3);
function option(name: string, fallback?: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  if (!args[i + 1] || args[i + 1].startsWith("--"))
    throw Error(`--${name} needs a value`);
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
}
const db = option("db");
const defaultCredential = setting("CREDENTIAL_FILE") ?? "./data/admin.credentials.json";
const requestedFile = option("credential-file");
const credential_file = requestedFile ?? defaultCredential;
const urlOption = option("url");
const requestedUrl = urlOption ?? setting("URL");
// Keep the CLI and the portable clients on the same trusted origin. Older
// token-only files still work with the default local listener.
function serverOrigin(saved?: unknown) {
  const raw = requestedUrl ?? (saved === undefined ? "http://127.0.0.1:8787" : saved);
  const url = typeof raw === "string" && /^https?:\/\/[^@/\\?#\s]+\/?$/i.test(raw) ? URL.parse(raw) : null;
  if (!url || url.port === "0" ||
      (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    throw new ApiError(400, "invalid_url", "Use a plain HTTPS origin or local HTTP loopback origin.");
  return url.origin;
}
function output(x: unknown) {
  console.log(JSON.stringify(x, null, 2));
}
function readCredentials(file = credential_file) {
  if (process.platform !== "win32" && statSync(file).mode & 0o077)
    throw Error(
      "Credential file is group/world accessible; chmod 600 it first",
    );
  return JSON.parse(readFileSync(file, "utf8"));
}

// Local SQLite only. The URL goes in the new credential. No HTTP call or
// provider is needed, and the administrator credential never leaves this host.
async function prepareAgent(database: string, name?: string) {
  const agent_id = option("agent-id");
  const adminFile = option("admin-credential", defaultCredential)!;
  if (!agent_id || !requestedFile || args.length)
    throw new ApiError(400, "invalid_request", "Usage: provision-agent --agent-id ID --credential-file NEW_FILE [--name NAME] [--admin-credential FILE] [--db FILE] [--url ORIGIN]");
  if (!existsSync(database) || !existsSync(adminFile))
    throw new ApiError(400, "local_workspace_required", "Bootstrap a local workspace first or specify its --db and --admin-credential files.");
  if (existsSync(requestedFile))
    throw new ApiError(409, "credential_file_exists", "Use a new credential filename. Existing credentials are never overwritten.");
  const admin = readCredentials(adminFile);
  const url = serverOrigin(admin.url);
  const { Memory } = await import("./memory.ts");
  const file = { url, agent_id, name: name ?? agent_id };
  return {
    file,
    create(store: Store) {
      const actor = store.authenticate(admin.token);
      const token = "ta_" + randomBytes(32).toString("base64url");
      const receipt = new Memory(store).provision(actor, { agent_id, name: file.name, token_hash: hash(token) });
      store.audit(actor, id("req"), "cli provision-agent", receipt.principal_id);
      return { ...receipt, token };
    },
  };
}
async function body() {
  const file = option("file");
  const data = file ? readFileSync(file, "utf8") : await Bun.stdin.text();
  return data.trim() ? JSON.parse(data) : {};
}
async function api(method: string, path: string, value?: unknown) {
  const c = readCredentials(),
    origin = serverOrigin(c.url),
    url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password || !url.pathname.startsWith("/v1/"))
    throw Error("Only same-origin /v1 paths allowed");
  const response = await fetch(url, {
    // Inherited Bun curl tracing can print Authorization and private message bodies.
    verbose: false,
    method,
    redirect: "manual",
    headers: {
      Authorization: `Bearer ${c.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": option("idempotency-key", id("cli"))!,
    },
    body: method === "GET" ? undefined : JSON.stringify(value ?? {}),
    signal: AbortSignal.timeout(60_000),
  });
  const result = await response.json();
  if (!response.ok) {
    output(result);
    process.exit(1);
  }
  return result as any;
}
try {
  if (command === "bootstrap" || command === "issue-key" || command === "provision-agent") {
    const database = db ?? databasePath();
    const name = option("name");
    const agent = command === "provision-agent" ? await prepareAgent(database, name) : undefined;
    const principal = option("principal-id");
    const url = agent?.file.url ?? serverOrigin();
    mkdirSync(dirname(resolve(credential_file)), {
      recursive: true,
      mode: 0o700,
    });
    const fd = openSync(credential_file, "wx", 0o600); // Reserve file before changing the DB; never overwrite an existing key.
    let store: Store | undefined;
    let committed = false;
    try {
      store = new Store(database);
      const result = store.transaction(() => {
        const result = agent ? agent.create(store!) :
          command === "bootstrap"
            ? store!.bootstrap(name ?? "My workspace")
            : { principal_id: principal, ...store!.issueKey(principal ?? "") };
        const saved = agent ? { ...agent.file, token: result.token } : { ...result, url };
        writeFileSync(fd, JSON.stringify(saved) + "\n", {
          encoding: "utf8",
        });
        fsyncSync(fd);
        return result;
      });
      committed = true;
      const { token, ...safe } = result;
      output({
        ...safe,
        credential_file: resolve(credential_file),
        secret_printed: false,
      });
    } catch (e) {
      if (!committed) unlinkSync(credential_file);
      throw e;
    } finally {
      closeSync(fd);
      store?.close();
    }
  } else if (command === "companion-stdio") {
    const {stdioCommand}=await import("./companion-launch.ts");
    output(await stdioCommand(process.argv.slice(3)));
  } else if (command === "worker-check") {
    const options = process.argv.slice(3);
    if (options.length > 1 || options.length === 1 && options[0] !== "--expect-subscription")
      throw new ApiError(400, "invalid_request", "Usage: " + workerCheckUsage);
    const { workerCheck } = await import("./worker-check.ts");
    const report = await workerCheck(options.length === 1);
    output(report);
    if (!report.ok) process.exitCode = 1;
  } else if (command === "companion-check") {
    const expectOwner = args.includes("--expect-owner"), expectCapture = args.includes("--expect-capture");
    const expectSubscriptionWorker = args.includes("--expect-subscription-worker");
    if (!requestedFile || args.length !== [expectOwner, expectCapture, expectSubscriptionWorker].filter(Boolean).length)
      throw new ApiError(400, "invalid_request", "Usage: " + companionCheckUsage);
    let key;
    try { key = readCredentials(requestedFile); }
    catch { throw new ApiError(400, "agent_file_required", "Use a readable private agent credential file with mode 0600."); }
    const { companionCheck } = await import("./companion-check.ts");
    const report = await companionCheck(serverOrigin(key?.url), key, expectOwner, expectCapture, expectSubscriptionWorker);
    output(report);
    if (!report.audience_matches || !report.capture_matches ||
        (expectSubscriptionWorker && report.subscription_worker_matches !== true)) process.exitCode = 1;
  } else if (command === "reset-derived-brain") {
    const confirmation = option("confirm");
    if (!db || !existsSync(resolve(db)))
      throw Error("reset-derived-brain requires an existing explicit --db FILE; a missing path is never created");
    const store = new Store(resolve(db));
    try {
      const result = resetDerivedBrain(store, confirmation ?? "");
      const checkpoint = store.checkpoint();
      output({ ...result, checkpoint, raw_history_preserved: true, configuration_preserved: true });
    } finally {
      store.close();
    }
  } else if (command === "repair-canonical-graph") {
    const preview = args.includes("--preview"), proof = option("expected-proof");
    if (!db || !existsSync(resolve(db)))
      throw Error("repair-canonical-graph requires an existing explicit --db FILE; a missing path is never created");
    const store = new Store(resolve(db));
    try {
      if (preview) {
        output({ ...canonicalGraphRepairPlan(store), mode: "preview", stopped_custody_required_for_apply: true });
      } else {
        const result = applyCanonicalGraphRepair(store, proof ?? "");
        const checkpoint = store.checkpoint();
        output({ ...result, checkpoint, raw_history_preserved: true, configuration_preserved: true });
      }
    } finally {
      store.close();
    }
  } else if (command === "api") {
    const method = args.shift()?.toUpperCase(),
      path = args.shift();
    if (!method || !path)
      throw Error("Usage: api METHOD /v1/path [--file JSON] (otherwise stdin)");
    output(
      await api(method, path, method === "GET" ? undefined : await body()),
    );
  } else if (command === "ingest")
    output(await api("POST", "/v1/sources", await body()));
  else if (command === "graph")
    output(await api("POST", "/v1/graph", await body()));
  else if (command === "context")
    output(await api("POST", "/v1/context", await body()));
  else if (command === "correct")
    output(
      await api(
        "POST",
        `/v1/sources/${encodeURIComponent(args.shift() ?? "")}/revisions`,
        await body(),
      ),
    );
  else if (command === "forget")
    output(
      await api(
        "DELETE",
        `/v1/sources/${encodeURIComponent(args.shift() ?? "")}`,
        {},
      ),
    );
  else if (command === "inspect")
    output(
      await api("GET", `/v1/sources/${encodeURIComponent(args.shift() ?? "")}`),
    );
  else if (command === "jobs") output(await api("GET", "/v1/jobs"));
  else if (command === "spaces") output(await api("GET", "/v1/spaces"));
  else if (command === "doctor") output(await api("GET", "/v1/status"));
  else if (command === "wait") {
    const job = args.shift(),
      timeout = Number(option("timeout-ms", "30000")),
      start = Date.now();
    if (!job || !Number.isFinite(timeout) || timeout < 1 || timeout > 300_000)
      throw Error("wait JOB_ID [--timeout-ms 1..300000]");
    while (true) {
      const result = await api("GET", `/v1/jobs/${encodeURIComponent(job)}`);
      if (["succeeded", "failed", "cancelled"].includes(result.status)) {
        output(result);
        if (result.status !== "succeeded") process.exitCode = 1;
        break;
      }
      if (Date.now() - start > timeout) {
        output({
          error: {
            code: "wait_timeout",
            message: "Job remains durable; inspect/retry later",
            retryable: true,
            details: { job_id: job },
          },
        });
        process.exitCode = 1;
        break;
      }
      await Bun.sleep(100);
    }
  } else {
    output({
      product: "The Atlas",
      version,
      commands: [
        "bootstrap --name NAME --credential-file FILE [--db FILE]",
        "provision-agent --agent-id ID --credential-file NEW_FILE [--name NAME] [--admin-credential FILE] [--db FILE] [--url ORIGIN] (local SQLite only)",
        companionCheckUsage,
        workerCheckUsage + " (offline service configuration)",
        (await import("./companion-launch.ts")).stdioUsage,
        "issue-key --principal-id ID --credential-file NEW_FILE [--db FILE] (local OS operator)",
        "reset-derived-brain --db EXISTING_FILE --confirm RESET_DERIVED_BRAIN (offline; stopped full DB/config backup first)",
        "repair-canonical-graph --db EXISTING_FILE --preview | --expected-proof SHA256 (offline targeted repair; stopped backup first)",
        "api METHOD /v1/PATH [--file JSON]",
        "ingest|context|graph --file JSON",
        "inspect SOURCE_ID",
        "correct SOURCE_ID --file JSON",
        "forget SOURCE_ID",
        "wait JOB_ID",
        "doctor|jobs|spaces",
      ],
      options: ["--url URL", "--credential-file FILE", "--idempotency-key KEY"],
      note: "Writes accept JSON stdin when --file is absent. Never put bearer credentials on the command line. See docs/quickstart.md.",
    });
  }
} catch (e) {
  output({
    error: {
      code: e instanceof ApiError ? e.code : "cli_error",
      message:
        e instanceof ApiError
          ? e.message
          : "Command failed; check arguments, file permissions, database path and server availability. See --help and docs/quickstart.md.",
      retryable: false,
      details: {},
    },
  });
  process.exitCode = 1;
}
