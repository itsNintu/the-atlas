import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ApiError } from "./errors.ts";
import { readJevKeyFile } from "./jev-key-file.ts";

type Environment = Record<string, string | undefined>;

// Keep existing deployments and protected provider credentials usable after the rename.
// An explicitly set current variable (even an empty string) wins over its legacy alias.
export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function setting(name: string, env: Environment = process.env) {
  return env[`THE_ATLAS_${name}`] ?? env[`THREADATLAS_${name}`];
}

// These switches can start provider requests by default. An unknown
// explicit value must not silently enable the worker or embeddings.
export function booleanSetting(name: "WORKER" | "EMBEDDING_DISABLED", env: Environment = process.env) {
  const value = setting(name, env);
  if (value === undefined) return name === "WORKER";
  switch (value.trim().toLowerCase()) {
    case "true": case "1": return true;
    case "false": case "0": return false;
  }
}

// Only an absent route enables the original API-first behavior. An empty
// or misspelled pin must never opt a process into API billing.
export function openAIRoute(env: Environment = process.env) {
  const route = setting("OPENAI_ROUTE", env);
  if (route === undefined) return "default";
  return route === "subscription" ? "subscription" : "invalid";
}

// A misspelled read-only setting must never grant permission to
// rotate an externally managed sign-in. Unset retains the default.
export function oauthMode(forceReadOnly = false) {
  const value = setting("OAUTH_READ_ONLY");
  if (value !== undefined && value !== "true" && value !== "false") return "invalid";
  return forceReadOnly || value === "true" ? "read_only" : "writable";
}

// Resolve precedence before checking a key or project ID. Each must
// fit one header token without being trimmed, split or substituted.
export function headerToken(value?: string) {
  return value && !/[^\x21-\x7e]/.test(value) ? value : undefined;
}

export function compatibleAPIKey(override?: string) {
  if (openAIRoute() !== "default") return;
  return headerToken(override ?? setting("PROVIDER_API_KEY") ?? process.env.OPENAI_API_KEY);
}

function selectedJevKey() {
  const file = setting("JEV_API_KEY_FILE");
  const direct = setting("JEV_API_KEY");
  // Selecting a file and a direct key is ambiguous, even across the rename.
  // A broken file must never cause a different credential to be sent.
  if (file !== undefined && direct !== undefined) return { status: "conflicting_sources" } as const;
  if (file === undefined && direct === undefined) return { status: "missing" } as const;
  if (file !== undefined && (typeof Bun === "undefined" || process.platform !== "linux"))
    return { status: "invalid_file" } as const;
  const key = file === undefined ? headerToken(direct) : readJevKeyFile(file);
  if (!key) return { status: file === undefined ? "invalid_environment" : "invalid_file" } as const;
  // Even an OpenAI credential masked by another setting or a subscription
  // must be kept out of JEV requests, regardless of how the key was supplied.
  if ([process.env.THE_ATLAS_PROVIDER_API_KEY, process.env.THREADATLAS_PROVIDER_API_KEY,
      process.env.OPENAI_API_KEY].includes(key)) return { status: "credential_reused" } as const;
  return { status: file === undefined ? "environment" : "file", key } as const;
}

export function jevAPIKey() {
  return selectedJevKey().key;
}

// Local operator diagnostics only. Never approve a replacement file on
// the strength of a different key checked against the sign-in.
export function jevKeyStatus(checked: string | undefined) {
  const current = selectedJevKey();
  return current.key === checked ? current.status : "changed";
}

// Reject blank or control-bearing request fields locally. Model names are
// chosen by the deployment. Never silently replace an explicit bad value.
function requestText(name: string, fallback: string) {
  const value = setting(name) ?? fallback;
  return value.trim() && !/[\x00-\x1f\x7f]/.test(value) ? value : "";
}
export const jevModel = () => requestText("JEV_MODEL", "jev-1.14.0");
export const embeddingModel = () => requestText("EMBEDDING_MODEL", "text-embedding-3-small");
export const extractionModel = (fallback = "gpt-6-luna") => requestText("EXTRACTION_MODEL", fallback);

export function nativeRequestSettings(api: boolean, projectId?: string) {
  const model = extractionModel(), effort = requestText("CODEX_REASONING_EFFORT", "low");
  const timeout = Number(setting("INFERENCE_TIMEOUT_MS") ?? 180_000);
  const project = api ? projectId ?? setting("OPENAI_PROJECT_ID") : undefined;
  const invalid = !model ? "THE_ATLAS_EXTRACTION_MODEL" : !effort ? "THE_ATLAS_CODEX_REASONING_EFFORT"
    : !Number.isSafeInteger(timeout) || timeout < 1 ? "THE_ATLAS_INFERENCE_TIMEOUT_MS"
    : project && !headerToken(project) ? "THE_ATLAS_OPENAI_PROJECT_ID" : undefined;
  return { model, effort, timeout, project, invalid } as const;
}

// An explicitly empty Atlas key masks an inherited key. Keep the existing
// transport selection in that case, but authorize neither API nor OAuth.
export function nativeAPISelected() {
  return openAIRoute() === "default" && !!(setting("PROVIDER_API_KEY") || process.env.OPENAI_API_KEY);
}

export const ATLAS_OPENAI_RESPONSES_URL = "https://api.openai.com/v1";
export const nativeBaseURL = () => setting("OPENAI_BASE_URL") ?? ATLAS_OPENAI_RESPONSES_URL;
export const compatibleBaseURL = (service = false) => setting("PROVIDER_BASE_URL") ??
  (service ? nativeBaseURL() : ATLAS_OPENAI_RESPONSES_URL);
export const TYPESAFE_JEV_URL = "https://api.typesafe.ai/v1/systemone";
export const jevURL = () => providerURL(setting("JEV_URL") ?? TYPESAFE_JEV_URL);

// The isolated provider trial and its strict startup check share this
// format. A custom JEV endpoint can use a different header token.
export function validJevTrialKey(key?: string): key is string {
  return !!key && /^[!-~]{16,2048}$/.test(key);
}

// Use the same parsed endpoint for preflight and dispatch. Never forward
// URL parse errors to clients, as their messages can include private input.
export function providerURL(raw: string, base = false) {
  // URL() also accepts incomplete forms such as "https:host". Require an
  // explicit authority, and leave room to append a path to an API base.
  if (!/^https?:\/\/[^/\\\s]/i.test(raw) || raw.includes("#") || (base && raw.includes("?"))) return;
  let url: URL;
  try { url = new URL(raw); } catch { return; }
  if (url.username || url.password) return;
  if (url.protocol === "https:" || (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) return url;
}

export function nativeConfiguration() {
  const api = nativeAPISelected();
  const hasCredential = openAIRoute() !== "invalid" && !!(api ? compatibleAPIKey() : setting("CODEX_HOME"));
  const validURL = !api || !!providerURL(nativeBaseURL(), true);
  const validMode = api || oauthMode() !== "invalid";
  const invalidSetting = nativeRequestSettings(api).invalid;
  return { api, hasCredential, validURL, validMode, invalidSetting,
    configured: hasCredential && validURL && validMode && !invalidSetting };
}

export function databasePath(env: Environment = process.env, cwd = process.cwd()) {
  const configured = setting("DB", env);
  if (configured !== undefined) return configured;
  const current = resolve(cwd, "data/the-atlas.sqlite");
  const legacy = resolve(cwd, "data/threadatlas.sqlite");
  if (existsSync(current) && existsSync(legacy)) {
    throw new ApiError(
      500,
      "database_path_conflict",
      "Both current and legacy databases exist; set THE_ATLAS_DB explicitly. No data was moved or merged.",
    );
  }
  // Do not rename an existing SQLite file: WAL/SHM companions and saved credentials stay intact.
  return existsSync(legacy) ? legacy : current;
}
