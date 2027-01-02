import { boundedBody, oauthFlowCookie } from "./browser-auth.ts";
import { fail, object } from "./errors.ts";

export const issuer = "https://atlas.creator.gg";
export const resource = issuer + "/mcp";
const protectedPath = "/.well-known/oauth-protected-resource";
const metadataPath = "/.well-known/oauth-authorization-server";
const scopes = ["atlas.read", "offline_access"];
const grantTypes = ["authorization_code", "refresh_token"];
// Grok Bot's custom MCP setup lists these two web callbacks. Its shared
// client metadata also serves other products and local clients.
export const grokBot = {
  client_name: "Grok Bot",
  redirect_uris: [
    "https://www.cursor.com/agents/mcp/oauth/callback",
    "https://www.cursor.com/bot/mcp/oauth/callback",
  ],
};
export const challenge = `Bearer resource_metadata="${issuer + protectedPath}/mcp", scope="${scopes.join(" ")}"`;

const headers = {
  "Cache-Control": "no-store", Pragma: "no-cache", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
export function json(data: object, status = 200) {
  return Response.json(data, { status, headers });
}
export function discovery(path: string) {
  const meta = path === protectedPath || path === protectedPath + "/mcp" ? {
    resource, authorization_servers: [issuer], scopes_supported: scopes,
    bearer_methods_supported: ["header"], resource_name: "The Atlas",
    resource_documentation: issuer + "/connect",
  } : path === metadataPath ? {
    issuer, authorization_endpoint: issuer + "/oauth/authorize", token_endpoint: issuer + "/oauth/token",
    registration_endpoint: issuer + "/oauth/register", revocation_endpoint: issuer + "/oauth/revoke",
    token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
    response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: grantTypes,
    scopes_supported: scopes, service_documentation: issuer + "/connect", atlas_grok_bot: grokBot,
  } : undefined;
  if (!meta) return json({ error: "not_found" }, 404);
  return Response.json(meta, { headers: { ...headers, "Access-Control-Allow-Origin": "*" } });
}

export function redirect(location: string, cookie?: string) {
  const h = new Headers({ ...headers, Location: location });
  if (cookie) h.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers: h });
}

// Only a previously registered, byte-for-byte matched URI reaches this point.
// Never infer a product name from self-asserted DCR labels.
export function clientName(uri: string) {
  if (uri === "https://chatgpt.com/connector_platform_oauth_redirect" ||
      /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(uri)) return "ChatGPT";
  if (uri === "https://claude.ai/api/mcp/auth_callback") return "Claude";
  if (grokBot.redirect_uris.includes(uri)) return grokBot.client_name;
  return null;
}
export function authorizationResponse(uri: string, state: string | null, result: { code: string } | { error: string }, clear = false) {
  const url = new URL(uri);
  url.search = new URLSearchParams({ ...result, ...(state === null ? {} : { state }), iss: issuer }).toString();
  return redirect(url.href, clear ? oauthFlowCookie() : undefined);
}

export function invalid(error = "invalid_request", status = 400): never {
  fail(status, error, "Invalid OAuth request");
}
export function unique(params: URLSearchParams, multiple?: string) {
  const names = new Set<string>();
  for (const name of params.keys()) {
    if (name !== multiple && names.has(name)) invalid();
    names.add(name);
  }
  return params;
}
export async function form(request: Request, consent = false) {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get("content-type") ?? "")) invalid("invalid_request", 415);
  return unique(new URLSearchParams(await boundedBody(request, 8192)), consent ? "scope" : undefined);
}
export function requestedOffline(value: unknown, available: boolean) {
  if (typeof value !== "string") invalid("invalid_scope");
  const list = value.split(" ");
  if (!list.includes("atlas.read") || list.some(s => !scopes.includes(s)) || new Set(list).size !== list.length ||
      (!available && list.includes("offline_access"))) invalid("invalid_scope");
  return list.includes("offline_access");
}
export const oauthScope = (offline: boolean) => offline ? scopes.join(" ") : "atlas.read";

export async function registration(request: Request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) invalid("invalid_client_metadata", 415);
  const body = await boundedBody(request, 8192);
  let b: Record<string, unknown>;
  try { b = object(JSON.parse(body)); } catch { invalid("invalid_client_metadata"); }
  const redirects = b.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 8 ||
      redirects.some(r => typeof r !== "string" || !clientName(r) || clientName(r) !== clientName(redirects[0])) ||
      new Set(redirects).size !== redirects.length) invalid("invalid_redirect_uri");
  const grants = b.grant_types === undefined ? grantTypes : b.grant_types;
  const types = b.response_types === undefined ? ["code"] : b.response_types;
  if (!Array.isArray(grants) || !grants.includes("authorization_code") || grants.some(g => !grantTypes.includes(g)) ||
      new Set(grants).size !== grants.length || !Array.isArray(types) || types.length !== 1 || types[0] !== "code" ||
      b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== "none" ||
      "client_secret" in b || "client_id" in b) invalid("invalid_client_metadata");
  const refresh = grants.includes("refresh_token");
  const offline = b.scope === undefined ? refresh : requestedOffline(b.scope, refresh);
  return {
    client_name: clientName(redirects[0])!, redirect_uris: redirects as string[],
    token_endpoint_auth_method: "none", response_types: ["code"],
    grant_types: offline ? grantTypes : ["authorization_code"], scope: oauthScope(offline),
  };
}
