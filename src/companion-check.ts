import { atlasCompanion, AtlasClientError, atlasTurnInstructions } from "../plugins/atlas-companion/client.ts";
import { boundedBody } from "./browser-auth.ts";
import { fail } from "./errors.ts";

// Use closed vocabularies, even for API errors and unrecognized job states.
// The job API also carries event IDs. Never forward its body to the console.
const states = ["queued", "running", "retry", "failed", "skipped", "succeeded", "cancelled"] as const;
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

export async function companionCheck(origin: string, key: any, expectOwner: boolean) {
  const { token, agent_id } = key ?? {};
  if (typeof agent_id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent_id) ||
      typeof token !== "string" || !/^[!-~]{1,4096}$/.test(token))
    fail(400, "agent_file_required", "Use the private credential file created by provision-agent.");

  async function get(path: string) {
    const r = await fetch(origin + path, {
      headers: { Authorization: "Bearer " + token }, redirect: "error",
      signal: AbortSignal.timeout(5000), verbose: false,
    });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("application/json")) {
      await r.body?.cancel();
      fail(502, "diagnostics_unavailable", "Check the agent credential, bound agent ID and read grants.");
    }
    const data = JSON.parse(await boundedBody(r, 1_000_000));
    if (data?.api_version !== "v1")
      fail(502, "diagnostics_unavailable", "Check the server version and agent origin.");
    return data;
  }

  // Ping without conversation content to inspect the server's speaker
  // mapping. Test actual presentation separately under forced guest scope.
  const options = { endpoint: origin + "/mcp", token, companion: true, embedding_wait_ms: 0,
    read_timeout_ms: 5000, write_timeout_ms: 5000 };
  const bound = await atlasCompanion({ ...options, companion_curation: true }).verifyAgent(agent_id).catch(e => {
    if (e instanceof AtlasClientError && (e.code === "binding" || e.status === 401 || e.status === 403))
      fail(403, "agent_binding_required", "Check the agent credential, binding and read grants.");
    fail(502, "handshake_failed", "Check the trusted origin and use a server with host-v1 support.");
  });
  const jobs = counts((await get("/v1/memory/jobs?agent_id=" + agent_id)).data, agent_id);
  const info = (await get("/v1/status")).memory_inference;
  const guest = atlasCompanion({ ...options, unverified_speaker: true });
  const packet = await guest.beforeTurn({
    thread_id: crypto.randomUUID(), query: "I am grieving. Just listen.",
    withhold_history: true, token_budget: 300,
  }).catch(() => fail(502, "companion_unavailable", "Check server support for guest recall with history withheld."));
  if (packet.companion?.response.posture !== "listen" || !packet.tokens_used || !atlasTurnInstructions(packet))
    fail(502, "cue_unconfirmed", "The guest lookup did not confirm the expected companion cue.");

  const mode = info?.curate;
  const route = mode === "atlas_native_openai_responses" ? "openai_responses" :
    mode === "atlas_native_oauth_http_sse" ? "oauth" :
    ["unconfigured", "command", "openai_compatible"].includes(mode) ? "not_selected" : "unknown";
  const worker = flag(info?.worker_enabled), configured = flag(info?.native_route_configured);
  const luna = availability(info?.availability?.luna?.state), jev = availability(info?.availability?.jev?.state);
  const next: string[] = [];
  if (expectOwner && bound.guest) next.push("Check THE_ATLAS_MCP_OWNER_AGENTS on the server before using owner mode.");
  if (worker === false) next.push("The memory worker is disabled. Check THE_ATLAS_WORKER and maintenance settings.");
  if (route === "not_selected") next.push("Select THE_ATLAS_NATIVE_WORKER=true for the companion learning pipeline.");
  if (configured === false || route === "not_selected")
    next.push("Configure one authorized native route with THE_ATLAS_PROVIDER_API_KEY or THE_ATLAS_CODEX_HOME.");
  if (jev === "not_configured") next.push("Configure THE_ATLAS_JEV_API_KEY on the native worker.");
  if (luna === "held" || luna === "probing" || jev === "held" || jev === "probing")
    next.push("Use doctor to inspect provider holds and scheduled probes.");
  if (jobs.failed || jobs.retry)
    next.push("Inspect the affected memory jobs before retrying. Do not replay the conversation.");
  if ([route, worker, configured, luna, jev].includes("unknown"))
    next.push("Check unknown settings on the server. The API could not confirm them.");
  return {
    guest_cue: "listen", server_speaker: bound.guest ? "guest" : "owner",
    owner_required: expectOwner, audience_matches: !expectOwner || !bound.guest,
    curation_option_acknowledged: bound.curation,
    worker_enabled: worker, native_route: route, native_route_configured: configured,
    luna, jev, recent_memory_jobs: jobs, next,
    limits: "Atlas records a guest recall receipt with history withheld. This check skips capture, write permissions and provider calls. Configuration cannot verify real learning.",
  };
}
