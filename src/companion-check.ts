import { atlasCompanion, AtlasClientError, atlasTurnInstructions } from "../plugins/atlas-companion/client.ts";
import { PROTOCOL } from "../plugins/atlas-memory/scripts/wire.ts";
import { boundedBody } from "./browser-auth.ts";
import { fail } from "./errors.ts";
import { nativeRoute, providerSettingAdvice } from "./worker-check.ts";

// Use closed vocabularies, even for API errors and unrecognized job states.
// The job API also carries event IDs. Never forward its body to the console.
const states = ["queued", "running", "retry", "failed", "skipped", "succeeded", "cancelled"] as const;
const digestionStates = [
  "worker_disabled", "native_required", "native_auth_required", "jev_required", "embedding_required",
  "provider_url_invalid", "provider_setting_invalid", "configured",
] as const;
const providerURLs = ["THE_ATLAS_OPENAI_BASE_URL", "THE_ATLAS_JEV_URL", "THE_ATLAS_EMBED_URL", "THE_ATLAS_PROVIDER_BASE_URL"];
const providerSettings = [
  "THE_ATLAS_EXTRACTION_MODEL", "THE_ATLAS_JEV_MODEL", "THE_ATLAS_EMBEDDING_MODEL", "THE_ATLAS_CODEX_REASONING_EFFORT",
  "THE_ATLAS_OPENAI_PROJECT_ID", "THE_ATLAS_INFERENCE_TIMEOUT_MS", "THE_ATLAS_EMBEDDING_DISABLED",
];
function counts(rows: unknown, agent: string) {
  if (!Array.isArray(rows) || rows.length > 100 ||
      rows.some(row => row?.agent_id !== agent || typeof row.status !== "string"))
    fail(502, "invalid_job_report", "The server did not confirm this agent's memory jobs.");
  const result = { sampled: rows.length, queued: 0, running: 0, retry: 0, failed: 0, skipped: 0, succeeded: 0, cancelled: 0, other: 0 };
  for (const row of rows) {
    const state = states.find(key => key === row.status);
    result[state ?? "other"]++;
  }
  return result;
}

function availability(raw: unknown) {
  switch (raw) {
    case "available": return "no_hold_reported";
    case "not_configured": case "held": case "probing": return raw;
    default: return "unknown";
  }
}
function flag(raw: unknown) {
  return typeof raw === "boolean" ? raw : "unknown";
}

// Older status responses can support reads without confirming the worker.
// A due probe still has a hold until the designated request succeeds.
function confirmedAvailable(provider: any) {
  return provider?.configured === true && provider.state === "available" && provider.probe_due === false &&
    provider.next_probe_at === null && provider.reason === null &&
    provider.upstream_status === null && provider.upstream_category === null;
}

function confirmedNativeSettings(info: any) {
  // Current servers omit native_restart_required when no restart is needed.
  // A contradictory setting error still blocks a strict readiness check.
  const model = (name: unknown) =>
    typeof name === "string" && name.trim() !== "" && !/[\x00-\x1f\x7f]/.test(name);
  return (info.native_restart_required === undefined || info.native_restart_required === false) &&
    info.invalid_worker_setting === undefined && info.invalid_oauth_setting === undefined &&
    info.invalid_provider_setting === undefined && info.invalid_provider_url_setting === undefined &&
    info.admission === "jev_single_decision_pipeline" && model(info.model) &&
    (info.embedding === "disabled_explicitly" || (info.embedding === "http" && model(info.embedding_model))) &&
    confirmedAvailable(info.availability?.luna) && confirmedAvailable(info.availability?.jev);
}

// The curation echo confirms only the host option. Connect enrollment
// suppresses manual writes even for an agent with a write grant. A manual
// agent may see both tools but lack either grant.
const unknownAccess = { manual_capture: "unknown", manual_forget: "unknown" } as const;
async function manualAccess(agent: string, workspace: string, read: (path: string) => Promise<any>) {
  const { data } = await read("/v1/memory/connector");
  const own = "agent:" + agent;
  const grants = data?.grants;
  const scopes = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every(scope => typeof scope === "string");
  if (data?.protocol !== PROTOCOL || data.agent_id !== agent || data.workspace_id !== workspace ||
      !scopes(grants?.read) || !grants.read.includes(own)) return unknownAccess;
  if (data.capture === "attested" && typeof data.client_id === "string" && data.client_id)
    return { manual_capture: "enrolled", manual_forget: "enrolled" } as const;
  if (data.capture !== "legacy" || data.client_id !== null) return unknownAccess;

  const { result } = await read("/mcp");
  const tools = result?.tools;
  if (!Array.isArray(tools) || result.nextCursor !== undefined || result.isError ||
      tools.some(t => typeof t?.name !== "string") || new Set(tools.map(t => t.name)).size !== tools.length)
    return unknownAccess;
  const access = (name: "remember" | "forget", action: "write" | "delete") => {
    if (!scopes(grants[action])) return "unknown";
    if (!grants[action].includes(own)) return action === "write" ? "write_required" : "delete_required";
    const tool = tools.find(t => t.name === name);
    if (!tool) return "unavailable";
    const required = tool.inputSchema?.required;
    return tool.inputSchema?.type === "object" && tool.annotations?.readOnlyHint === false &&
      Array.isArray(required) && required.length === 2 && required.includes("thread_id") &&
      required.includes(action === "write" ? "messages" : "message_ids") ? "available" : "unknown";
  };
  return { manual_capture: access("remember", "write"), manual_forget: access("forget", "delete") };
}

export async function companionCheck(origin: string, key: any, expectOwner: boolean, expectCapture = false,
    expectSubscriptionWorker = false) {
  const { token, agent_id } = key ?? {};
  if (typeof agent_id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent_id) ||
      typeof token !== "string" || !/^[!-~]{1,4096}$/.test(token))
    fail(400, "agent_file_required", "Use the private credential file created by provision-agent.");

  async function read(path: string) {
    const listId = path === "/mcp" ? crypto.randomUUID() : undefined;
    const headers = { Authorization: "Bearer " + token };
    if (listId) Object.assign(headers, {
      "Content-Type": "application/json", "MCP-Protocol-Version": "2025-11-25", "X-Atlas-Result": "host-v1",
      "X-Atlas-Companion": "true", "X-Atlas-Companion-Curation": "true",
    });
    const r = await fetch(origin + path, {
      headers, redirect: "error",
      ...(listId ? { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: listId, method: "tools/list" }) } : {}),
      signal: AbortSignal.timeout(5000), verbose: false,
    });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("application/json")) {
      await r.body?.cancel();
      fail(502, "diagnostics_unavailable", "Check the agent credential, bound agent ID and read grants.");
    }
    const data = JSON.parse(await boundedBody(r, 1_000_000));
    const matched = listId ? data?.jsonrpc === "2.0" && data.id === listId : data?.api_version === "v1";
    if (!matched || "error" in data)
      fail(502, "diagnostics_unavailable", "Check the server version and agent origin.");
    return data;
  }

  // Ping without conversation content to inspect the server's speaker
  // mapping. Test actual presentation separately under forced guest scope.
  const options = { endpoint: origin + "/mcp", token, companion: true, embedding_wait_ms: 0,
    read_timeout_ms: 5000, write_timeout_ms: 5000 };
  const client = atlasCompanion({ ...options, companion_curation: true });
  const destination = await client.verifyDestination(agent_id).catch(e => {
    if (e instanceof AtlasClientError && (e.code === "binding" || e.status === 401 || e.status === 403))
      fail(403, "agent_binding_required", "Check the agent credential, binding and read grants.");
    fail(502, "handshake_failed", "Check the trusted origin and use a server with host-v1 support.");
  });
  const bound = await client.ready();
  // Older servers can still support guest recall without Connect discovery.
  // Never treat a missing, malformed or failed probe as capture permission.
  const access = await manualAccess(agent_id, destination.workspace_id, read).catch(() => unknownAccess);
  const jobs = counts((await read("/v1/memory/jobs?agent_id=" + agent_id)).data, agent_id);
  const info = (await read("/v1/status")).memory_inference;
  const guest = atlasCompanion({ ...options, unverified_speaker: true });
  const packet = await guest.beforeTurn({
    thread_id: crypto.randomUUID(), query: "I am grieving. Just listen.",
    withhold_history: true, token_budget: 300,
  }).catch(() => fail(502, "companion_unavailable", "Check server support for guest recall with history withheld."));
  if (packet.companion?.response.posture !== "listen" || !packet.tokens_used || !atlasTurnInstructions(packet))
    fail(502, "cue_unconfirmed", "The guest lookup did not confirm the expected companion cue.");

  const route = nativeRoute(info?.curate);
  const worker = flag(info?.worker_enabled), configured = flag(info?.native_route_configured);
  const digestion = digestionStates.find(state => state === info?.digestion) ?? "unknown";
  const policy = ["default","subscription","invalid"].find(value => value === info?.openai_route) ?? "unknown";
  const luna = availability(info?.availability?.luna?.state), jev = availability(info?.availability?.jev?.state);
  const invalidURL = digestion === "provider_url_invalid"
    ? providerURLs.find(name => name === info?.invalid_provider_url_setting) : undefined;
  const invalidConfig = digestion === "provider_url_invalid" || digestion === "provider_setting_invalid";
  const next: string[] = [];
  if (expectOwner && bound.guest)
    next.push("Verify the person first. Check the workspace/agent pair in THE_ATLAS_MCP_OWNER_AGENTS on Bun or THE_ATLAS_HOSTED_MCP_OWNERS on Cloudflare.");
  if (access.manual_capture === "enrolled")
    next.push("Connect owns capture for this agent. Use a separate agent credential for manual companion capture.");
  if (access.manual_capture === "write_required")
    next.push("Manual capture needs the agent's private write grant.");
  if (access.manual_forget === "delete_required")
    next.push("Forgetting a message needs the agent's private delete grant.");
  if (access.manual_capture === "unavailable" || access.manual_forget === "unavailable")
    next.push("Check which manual tools this MCP server offers for this credential.");
  if (access.manual_capture === "unknown" || access.manual_forget === "unknown")
    next.push("Check the server's connector discovery and MCP tool list before using manual capture or deletion.");
  const workerAdviceStart = next.length;
  if (worker === false || digestion === "worker_disabled")
    next.push(info?.invalid_worker_setting === "THE_ATLAS_WORKER"
      ? "The worker is off. Set THE_ATLAS_WORKER to true or false and restart the service."
      : "The memory worker is disabled. Check THE_ATLAS_WORKER and maintenance settings.");
  const restartRequired = info?.native_restart_required === true;
  const subscriptionMatches = policy === "subscription" && route === "oauth" &&
    worker === true && configured === true && digestion === "configured" && confirmedNativeSettings(info);
  if (restartRequired) {
    next.push("Memory jobs are waiting. Check THE_ATLAS_OPENAI_ROUTE, THE_ATLAS_CODEX_HOME and THE_ATLAS_OAUTH_READ_ONLY, then restart the worker.");
  } else if (expectSubscriptionWorker && (policy !== "subscription" || route === "openai_responses")) {
    next.push("Set THE_ATLAS_NATIVE_WORKER=true and THE_ATLAS_OPENAI_ROUTE=subscription, then restart with a local sign-in in THE_ATLAS_CODEX_HOME.");
  } else if (policy === "invalid") {
    next.push("Check THE_ATLAS_OPENAI_ROUTE on the worker. Set it to subscription for OAuth only or leave it unset for API-first selection.");
  } else {
    if (route === "not_selected" || digestion === "native_required")
      next.push("Select THE_ATLAS_NATIVE_WORKER=true for the companion learning pipeline.");
    if (route === "oauth" && info?.invalid_oauth_setting === "THE_ATLAS_OAUTH_READ_ONLY")
      next.push("Set THE_ATLAS_OAUTH_READ_ONLY to true for an externally managed sign-in or false for Atlas-managed renewal. Restart the worker.");
    else if (configured === true && route === "oauth" &&
        (digestion === "native_auth_required" || info?.availability?.luna?.configured === false))
      next.push("Memory jobs are waiting. Renew the same subscription sign-in in THE_ATLAS_CODEX_HOME on the worker.");
    else if (route === "openai_responses" && digestion === "native_auth_required")
      next.push("Check THE_ATLAS_PROVIDER_API_KEY on the worker. Use the original key without spaces or control characters. An empty value blocks use of an inherited API key.");
    else if (!invalidConfig && (configured === false || route === "not_selected" || digestion === "native_auth_required"))
      next.push(policy === "subscription"
        ? "Set THE_ATLAS_CODEX_HOME to a private subscription sign-in on the worker. API credentials are ignored."
        : "Configure one authorized native route with THE_ATLAS_PROVIDER_API_KEY or THE_ATLAS_CODEX_HOME.");
  }
  if (digestion === "provider_url_invalid")
    next.push(`Check ${invalidURL ?? "the selected provider URL"} on the worker. Use HTTPS or loopback HTTP without embedded credentials.`);
  if (digestion === "provider_setting_invalid") {
    const field = providerSettings.find(name => name === info?.invalid_provider_setting);
    next.push(`Check ${field ?? "the active provider settings"} on the worker. ${providerSettingAdvice(field)}`);
  }
  if (digestion === "jev_required" || (jev === "not_configured" && !invalidConfig))
    next.push("Choose one JEV source on the worker. Set THE_ATLAS_JEV_API_KEY privately or use THE_ATLAS_JEV_API_KEY_FILE for a private mode-0600 file on Linux.");
  if (digestion === "embedding_required")
    next.push("Memory jobs stay queued. Configure THE_ATLAS_EMBED_URL or set THE_ATLAS_EMBEDDING_DISABLED=true on the worker.");
  if (luna === "held" || luna === "probing" || jev === "held" || jev === "probing")
    next.push("Use doctor to inspect provider holds and scheduled probes.");
  const unknown = [route, worker, configured, digestion, policy, luna, jev].includes("unknown");
  if (expectSubscriptionWorker && !subscriptionMatches && !unknown && next.length === workerAdviceStart)
    next.push("Check /v1/status on a current server. The subscription worker and its provider configuration could not be confirmed.");
  if (jobs.failed || jobs.retry)
    next.push("Inspect the affected memory jobs before retrying. Do not replay the conversation.");
  if (unknown)
    next.push("Check unknown settings on the server. The API could not confirm them.");
  return {
    guest_cue: "listen", server_speaker: bound.guest ? "guest" : "owner",
    owner_required: expectOwner, audience_matches: !expectOwner || !bound.guest,
    ...access, capture_required: expectCapture, capture_matches: !expectCapture || access.manual_capture === "available",
    ...(expectSubscriptionWorker ? { subscription_worker_required: true, subscription_worker_matches: subscriptionMatches } : {}),
    curation_option_acknowledged: bound.curation,
    worker_enabled: worker, digestion, openai_route: policy, native_route: route, native_route_configured: configured,
    ...(restartRequired ? {native_restart_required:true} : {}),
    luna, jev, recent_memory_jobs: jobs, next,
    limits: "Atlas records a guest recall receipt with history withheld. This check inspects current grants and tools without recording or deleting messages or calling providers. It cannot verify future writes or successful learning.",
  };
}
