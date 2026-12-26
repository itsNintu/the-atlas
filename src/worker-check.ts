import { isAbsolute } from "node:path";
import { booleanSetting, compatibleAPIKey, jevAPIKey, jevKeyStatus, jevURL, oauthMode, setting, TYPESAFE_JEV_URL, validJevTrialKey } from "./config.ts";

// Keep the same route names for the live and offline checks. An older or
// unfamiliar service response must not confirm either native transport.
export function nativeRoute(mode: unknown) {
  switch (mode) {
    case "atlas_native_openai_responses": return "openai_responses";
    case "atlas_native_oauth_http_sse": return "oauth";
    case "unconfigured": case "command": case "openai_compatible": return "not_selected";
    default: return "unknown";
  }
}

export function providerSettingAdvice(field?: string) {
  switch (field) {
    case "THE_ATLAS_INFERENCE_TIMEOUT_MS": return "Use a positive whole number of milliseconds.";
    case "THE_ATLAS_EMBEDDING_DISABLED": return "Use true or false.";
    case "THE_ATLAS_OPENAI_PROJECT_ID": return "Use a single project ID without spaces or control characters.";
    default: return "Use a nonempty value without control characters.";
  }
}

// Inspect a fresh service process, before a store, listener or scheduler
// exists. The sign-in check never attempts renewal, even in writable mode.
export async function workerCheck(expectSubscription: boolean) {
  const { Inference, inferenceStatus } = await import("./inference.ts");
  const inference = new Inference("service");
  const checkedKey = jevAPIKey();
  const checked = await inference.signIn?.inspect(() => checkedKey);
  const info = inferenceStatus("service", checked);
  const jev = checked?.jevConflict ? "credential_reused" : jevKeyStatus(checkedKey);
  const worker = booleanSetting("WORKER");
  const route = nativeRoute(info.curate);
  const mode = route === "oauth" ? oauthMode() : undefined;
  const home = setting("CODEX_HOME");
  const signIn = route !== "oauth" ? "not_selected" : mode === "invalid" ? "invalid_mode" :
    !home ? "missing" : checked?.ready ? "eligible" : "unusable";
  const subscription = info.openai_route === "subscription" && route === "oauth";
  // Leave the worker's effective settings visible. The strict check
  // additionally requires an absolute sign-in path and a key usable
  // by the pinned TypeSafe trial when that endpoint is selected.
  const relativeHome = expectSubscription && route === "oauth" && !!home && !isAbsolute(home);
  const invalidTrialKey = expectSubscription && jev === "environment" &&
    jevURL()?.href === TYPESAFE_JEV_URL && !validJevTrialKey(checkedKey);
  const next: string[] = [];
  if (!worker) next.push("Check THE_ATLAS_WORKER. Set it to true when the service should process queued work.");
  if (setting("NATIVE_WORKER") !== "true") next.push("Set THE_ATLAS_NATIVE_WORKER=true to enable native digestion.");
  if (expectSubscription && info.openai_route !== "subscription")
    next.push("Set THE_ATLAS_OPENAI_ROUTE=subscription to ignore inherited API keys. Use a local sign-in in THE_ATLAS_CODEX_HOME.");
  else if (info.openai_route === "invalid")
    next.push("Set THE_ATLAS_OPENAI_ROUTE=subscription for OAuth only or leave it unset for API-first selection.");
  if (!expectSubscription && route === "openai_responses" && !compatibleAPIKey())
    next.push("Check THE_ATLAS_PROVIDER_API_KEY. An empty value masks OPENAI_API_KEY and cannot authorize an API request.");
  if (relativeHome)
    next.push("Use an absolute path in THE_ATLAS_CODEX_HOME for the subscription sign-in on this machine.");
  if (signIn === "invalid_mode")
    next.push("Set THE_ATLAS_OAUTH_READ_ONLY to true for external renewal or false for Atlas-managed renewal.");
  if (signIn === "missing" || signIn === "unusable")
    next.push("Check the supported local sign-in in THE_ATLAS_CODEX_HOME and its permissions. A read-only token needs more than 60 seconds left.");
  switch (jev) {
    case "environment":
      if (invalidTrialKey)
        next.push("Check THE_ATLAS_JEV_API_KEY. The TypeSafe trial requires 16 to 2048 printable ASCII characters without spaces.");
      break;
    case "conflicting_sources":
      next.push("Choose one JEV source. Unset either THE_ATLAS_JEV_API_KEY or THE_ATLAS_JEV_API_KEY_FILE, including empty values and THREADATLAS_ aliases.");
      break;
    case "credential_reused":
      next.push("Supply a dedicated JEV key separate from OpenAI credentials, including masked environment keys.");
      break;
    case "missing":
      next.push("Set THE_ATLAS_JEV_API_KEY privately or use THE_ATLAS_JEV_API_KEY_FILE on Linux.");
      break;
    case "invalid_file":
      next.push("Check THE_ATLAS_JEV_API_KEY_FILE. Use an absolute path to a private, caller-owned Linux file with mode 0600 and one THE_ATLAS_JEV_API_KEY assignment.");
      break;
    case "invalid_environment":
      next.push("Check THE_ATLAS_JEV_API_KEY for an empty value, spaces or control characters.");
      break;
    case "changed":
      next.push("The JEV key changed during inspection. Check the service environment and rerun the check.");
  }
  if (info.invalid_provider_url_setting)
    next.push(`Check ${info.invalid_provider_url_setting}. Use HTTPS or loopback HTTP without embedded credentials or a fragment. Omit query parameters on API bases.`);
  if (info.invalid_provider_setting)
    next.push(`Check ${info.invalid_provider_setting}. ${providerSettingAdvice(info.invalid_provider_setting)}`);
  if (info.embedding === "unconfigured" && info.invalid_provider_setting !== "THE_ATLAS_EMBEDDING_DISABLED")
    next.push("Configure THE_ATLAS_EMBED_URL or set THE_ATLAS_EMBEDDING_DISABLED=true for word search.");
  const ok = info.digestion === "configured" && worker === true && info.native_route_configured &&
    !relativeHome && !invalidTrialKey &&
    (route === "openai_responses" || signIn === "eligible") && (jev === "environment" || jev === "file") &&
    (!expectSubscription || subscription && (info.embedding === "http" || info.embedding === "disabled_explicitly"));
  // Never spread inferenceStatus. Even model names and URLs can contain
  // private settings. Only the fixed labels above belong on stdout.
  return {
    ok, worker_enabled: worker === true, digestion: info.digestion,
    openai_route: info.openai_route, native_route: route, native_route_configured: info.native_route_configured,
    subscription_required: expectSubscription, sign_in: signIn, oauth_mode: mode, jev_key: jev, embedding: info.embedding,
    next, limits: "This checks local startup settings only. No requests, sign-in changes or database access. Provider access, holds and any running service remain unverified.",
  };
}
