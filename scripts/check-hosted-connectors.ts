// Run explicitly after a deployment. Never load stored cookies, authorize
// a user or send a conversation. Keep any new transaction values in memory.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const site = "https://atlas.creator.gg", resource = site + "/mcp";
const grokRedirects = ["https://www.cursor.com/agents/mcp/oauth/callback", "https://www.cursor.com/bot/mcp/oauth/callback"];
const checks: string[] = [];
const complete = process.argv.length === 3 && process.argv[2] === "--registration";
if (process.argv.length !== 2 && !complete) {
  console.error("Usage: bun run check:hosted [--registration]");
  process.exit(2);
}

let checking = "homepage";
function assert(value: unknown): asserts value {
  if (!value) throw new Error("Check failed");
}
async function get(path: string, status = 200, options: RequestInit = {}) {
  const request = new Request(site + path, {
    ...options, redirect:"manual", signal: AbortSignal.timeout(20_000),
  });
  assert(new URL(request.url).origin === site);
  const response = await fetch(request);
  assert(response.status === status);
  assert(response.headers.get("cache-control")?.includes("no-store"));
  return response;
}
const json = (r: Response) => r.json() as Promise<Record<string, any>>;
const post = (value: unknown) => ({
  method:"POST", headers:{"Content-Type":"application/json",Accept:"application/json, text/event-stream"},
  body:JSON.stringify(value),
});
function done(name: string) { checks.push(name); }

async function publicCheck() {
  const home = await get("/",302);
  assert(new URL(home.headers.get("location") ?? "",site).href === site + "/connect");
  done(checking);
  for (const asset of ["connect.html","connect.js","connect.css","brain.html","brain.js","brain.css"]) {
    checking = asset;
    const page = await get("/" + asset.replace(".html",""));
    assert(page.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));
    if (asset.endsWith(".html")) assert(page.headers.get("cache-control")?.includes("no-transform"));
    assert(await page.text() === readFileSync(new URL("../ui/" + asset, import.meta.url),"utf8"));
    done(checking);
  }
  checking = "public session";
  const session = await json(await get("/auth/connections"));
  assert(session.authenticated === false && Object.keys(session).length === 1);
  done(checking);
  checking = "MCP challenge";
  const challenge = await get("/mcp",401,post({jsonrpc:"2.0",id:1,method:"initialize",
    params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"atlas-deployment-check",version:"1"}}}));
  const path = "/.well-known/oauth-protected-resource/mcp";
  assert(challenge.headers.get("www-authenticate")?.includes('resource_metadata="'+site+path+'"'));
  done(checking);
  checking = "discovery";
  for (const suffix of [path,"/.well-known/oauth-protected-resource"]) {
    const metadata = await json(await get(suffix));
    assert(metadata.resource === resource && metadata.authorization_servers?.[0] === site);
    assert(metadata.scopes_supported.includes("atlas.read"));
  }
  const server = await json(await get("/.well-known/oauth-authorization-server"));
  assert(server.atlas_grok_bot?.client_name === "Grok Bot" &&
    JSON.stringify(server.atlas_grok_bot.redirect_uris) === JSON.stringify(grokRedirects));
  assert(server.issuer === site && server.authorization_response_iss_parameter_supported === true);
  for (const [name,suffix] of Object.entries({registration:"register",token:"token",authorization:"authorize",revocation:"revoke"}))
    assert(server[name+"_endpoint"] === site+"/oauth/"+suffix);
  assert(server.code_challenge_methods_supported.includes("S256") && server.token_endpoint_auth_methods_supported.includes("none"));
  done(checking);
}

async function registration(app: string, ...redirect_uris: string[]) {
  checking = app + " registration";
  const client = await json(await get("/oauth/register",201,post({redirect_uris,
    token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"],response_types:["code"]})));
  assert(client.client_name === app && !!client.client_id && !client.client_secret && JSON.stringify(client.redirect_uris) === JSON.stringify(redirect_uris));
  done(checking);
  for (const uri of redirect_uris) await authorization(app, client.client_id, uri);
}

async function authorization(app: string, client_id: string, redirect_uri: string) {
  checking = app + " authorization";
  const code_challenge = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url");
  const auth = await get("/oauth/authorize?" + new URLSearchParams({client_id,redirect_uri,
    scope:"atlas.read offline_access",response_type:"code",code_challenge,code_challenge_method:"S256",
    state:randomBytes(16).toString("hex"),resource}),303);
  assert(new URL(auth.headers.get("location") ?? "",site).href === site + "/oauth/consent");
  const cookie = auth.headers.getSetCookie().find(c=>c.startsWith("__Host-atlas_oauth="));
  assert(cookie && /; Secure/i.test(cookie) && /; HttpOnly/i.test(cookie));
  const headers = {Cookie:cookie.split(";")[0]};
  const response = await get("/oauth/consent",200,{headers:{...headers,Accept:"text/html"}});
  assert(response.headers.get("cache-control")?.includes("no-transform"));
  assert(response.headers.get("content-security-policy")?.split(";").some(rule => rule.trim() === "script-src-elem 'none'"));
  const screen = await response.text();
  // Cloudflare may add a nonce to script-src, including inside meta. Require
  // the separate, more specific script element directive to stay intact.
  assert(screen.includes(`<meta http-equiv="Content-Security-Policy" content="script-src-elem 'none'; script-src 'none'`));
  assert(screen.includes("Connect "+app) && screen.includes("/auth/login?target=oauth"));
  done(checking);
  checking = app + " Creator handoff";
  const login = await get("/auth/login?target=oauth",303,{headers});
  const to = new URL(login.headers.get("location")!);
  assert(to.origin === "https://agents.creator.gg" && to.pathname === "/atlas/sign-in");
  assert(to.searchParams.has("state") && to.searchParams.has("challenge"));
  // Stop at the redirect. Never send the sign-in challenge to the broker.
  done(checking);
}

try {
  await publicCheck();
  if (complete) {
    await registration("ChatGPT","https://chatgpt.com/connector_platform_oauth_redirect");
    await registration("Claude","https://claude.ai/api/mcp/auth_callback");
    await registration("Grok Bot", ...grokRedirects);
  }
  console.log(JSON.stringify({ok:true,resource,checks,signed_in:false,personal_data:false}));
} catch {
  // No failed URL, cookie, response, state or client identifier in the report.
  console.error(JSON.stringify({ok:false,checking,checks}));
  process.exitCode=1;
}
