import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { brainFixture } from "../scripts/brain-fixture.ts";
import { BrowserAuth, browserIdentityKey } from "../src/browser-auth.ts";
import { ConnectorOAuth } from "../src/connector-oauth.ts";
import { HostedConnections } from "../src/hosted-connections.ts";
import { redact } from "../src/inference.ts";
import { scrub } from "../plugins/atlas-memory/scripts/wire.ts";
import type { Store } from "../src/store.ts";

const origin = "https://atlas.creator.gg", resource = origin + "/mcp";
const chat = "https://chatgpt.com/connector_platform_oauth_redirect";
const custom = "https://chatgpt.com/connector/oauth/fiction_123-AB";
const claude = "https://claude.ai/api/mcp/auth_callback";
const identity = { issuer: "https://platform.creator.gg", company_id: "fiction-company", workspace_id: "fiction-workspace",
  user_id: "fiction-user", location_id: "fiction-location" };
const verifier = "f".repeat(43), challenge = createHash("sha256").update(verifier).digest("base64url");
const stores: Store[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); });

function request(path: string, cookie = "", body?: URLSearchParams | string, headers: Record<string, string> = {}) {
  return new Request(origin + path, { headers: { ...(cookie ? { cookie } : {}), ...headers }, ...(body ? { method: "POST", body } : {}) });
}
function bearer(token: string, headers: Record<string,string> = {}) {
  return request("/mcp", "", undefined, { Authorization: "Bearer " + token, ...headers });
}
function cookie(r: Response, name: string) {
  return r.headers.getSetCookie().find(s => s.startsWith("__Host-atlas_" + name + "="))!.split(";")[0];
}
const location = (r: Response) => new URL(r.headers.get("location")!, origin);
const payload = (r: Response) => r.json() as Promise<Record<string,any>>;
const nonce = (html: string) => /name="nonce" value="([^"]+)"/.exec(html)![1];

function fixture() {
  const f = brainFixture(), { store, actor, builder } = f;
  stores.push(store);
  const broker = { expires: Date.now() + 86_400_000, status: 200, identity: { ...identity, workspace_name: "Example <studio>" },
    during: undefined as (() => void) | undefined, calls: 0 };
  const auth = new BrowserAuth(store, async (url, init) => {
    expect(url.startsWith("https://colorless-mongoose-693.convex.site/atlas/")).toBeTrue();
    expect(init.redirect).toBe("manual");
    if (url.endsWith("identity")) {
      broker.calls++;
      broker.during?.();
      if (broker.status !== 200) return new Response(null, { status: broker.status });
    }
    return Response.json({ identity: broker.identity, expires_at: broker.expires, grant_token: "cat_" + "f".repeat(43) });
  });
  const oauth = new ConnectorOAuth(auth, f.memory);
  const enable = async (browser: string, sharing: "private" | "personal") => {
    const hosted = new HostedConnections(f.memory, auth, oauth);
    const overview = () => hosted.route(request("/auth/connections", browser)).then(payload);
    const { view_context } = await overview();
    const result = await hosted.route(request("/auth/connections/enable", browser, JSON.stringify({ sharing }),
      { Origin: origin, "Content-Type": "application/json", "X-Atlas-View-Context": view_context }));
    expect(result.status).toBe(200);
    return (await overview()).notebook.agent as string;
  };
  const bind = (principal_ids = [actor.id], who = identity) => auth.bind({
    identity: who, principal_ids, expected_unbound: true, atlas_workspace_id: actor.workspace_id,
  });
  const begin = (target = "", cookies = "") => auth.route(request("/auth/login" + (target ? "?target=" + target : ""), cookies));
  const callback = (start: Response, cookies = "") => auth.route(request("/auth/callback",
    cookie(start, "login") + (cookies ? "; " + cookies : ""), new URLSearchParams({
      state: location(start).searchParams.get("state")!, ticket: "caticket_" + "x".repeat(43),
    }), { Origin: "https://agents.creator.gg" }));
  const login = async () => cookie(await callback(await begin()), "session");
  const session = async (cookies: string) => (await auth.session(request("/auth/session", cookies)))!;
  const register = (redirects = [chat], extra = {}) => oauth.route(request("/oauth/register", "",
    JSON.stringify({ redirect_uris: redirects, token_endpoint_auth_method: "none", ...extra }), { "Content-Type": "application/json" }));
  const client = async (uri = chat) => {
    const r = await register([uri]); expect(r.status).toBe(201); return (await payload(r)).client_id as string;
  };
  const authorize = (client_id: string, redirect_uri = chat, extra = {}, suffix = "") => {
    const params = new URLSearchParams({ client_id, redirect_uri, response_type: "code", scope: "atlas.read offline_access",
      resource, code_challenge: challenge, code_challenge_method: "S256", state: "fiction +/state", ...extra });
    return oauth.route(request("/oauth/authorize?" + params + suffix));
  };
  const review = (cookies: string) => oauth.route(request("/oauth/consent", cookies));
  const decide = (cookies: string, proof: string, extra = {}, headers = {}, suffix = "") => {
    const fields = new URLSearchParams({ nonce: proof, decision: "allow", agent: "default", scope: "user:alex", ...extra });
    return oauth.route(request("/oauth/consent", cookies, new URLSearchParams(fields + suffix), { Origin: origin, ...headers }));
  };
  const token = (fields: Record<string,string>) => oauth.route(request("/oauth/token", "", new URLSearchParams(fields)));
  const exchange = (client_id: string, code: string, extra = {}) =>
    token({ client_id, code, grant_type: "authorization_code", redirect_uri: chat, code_verifier: verifier, resource, ...extra });
  const refresh = (client_id: string, refresh_token: string, extra = {}) =>
    token({ client_id, refresh_token, grant_type: "refresh_token", resource, ...extra });
  const start = async (uri = chat, config = {}) => {
    const client_id = await client(uri), browser = await login();
    const a = await authorize(client_id, uri, config);
    const cookies = browser + "; " + cookie(a, "oauth");
    const html = await (await review(cookies)).text();
    return { client_id, browser, cookies, html, proof: nonce(html) };
  };
  const connect = async (uri = chat, config = {}) => {
    const flow = await start(uri, config);
    const result = await decide(flow.cookies, flow.proof);
    expect(result.status).toBe(303);
    const code = location(result).searchParams.get("code")!;
    const response = await exchange(flow.client_id, code, { redirect_uri: uri });
    expect(response.status).toBe(200);
    const tokens = await payload(response);
    return { ...flow, code, tokens };
  };
  return { store, actor, builder, auth, oauth, broker, bind, begin, callback, login, session, register, enable,
    client, authorize, review, decide, exchange, refresh, start, connect };
}

test("canonical discovery advertises the protected resource, public DCR, issuer responses and S256", async () => {
  const { oauth } = fixture();
  expect(oauth.challenge).toContain('resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp"');
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    const r = await oauth.route(request(path));
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(await payload(r)).toMatchObject({ resource, authorization_servers: [origin], bearer_methods_supported: ["header"] });
  }
  const metadata = await payload(await oauth.route(request("/.well-known/oauth-authorization-server")));
  expect(metadata).toMatchObject({ issuer: origin, authorization_response_iss_parameter_supported: true,
    registration_endpoint: origin + "/oauth/register", token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], response_types_supported: ["code"], scopes_supported: ["atlas.read", "offline_access"] });
  expect((await oauth.route(new Request("https://other.invalid/.well-known/oauth-authorization-server"))).status).toBe(403);
});

test("public registration uses exact web callbacks in one family and ignores self-asserted names", async () => {
  const f = fixture();
  for (const uris of [[chat, custom], [claude]]) {
    const r = await f.register(uris, { client_name: "<script>spoof</script>", logo_uri: "https://other.invalid" });
    expect(r.status).toBe(201);
    const b = await payload(r);
    expect(b.client_name).toBe(uris[0] === claude ? "Claude" : "ChatGPT");
    expect(b.redirect_uris).toEqual(uris);
    expect(b.client_secret).toBeUndefined();
  }
  for (const uris of [[], [chat, claude], [chat, chat], [chat + "?a=1"], [custom + "/x"], [chat + "#x"],
    [claude + "/"], ["https://claude.ai.evil.invalid/api/mcp/auth_callback"], ["https://chatgpt.com/connector/oauth/.."],
    ["https://chatgpt.com/connector/oauth/%2e"], ["http://localhost:9999/oauth/callback"]]) {
    expect((await f.register(uris)).status).toBe(400);
  }
  for (const extra of [{ token_endpoint_auth_method: "client_secret_basic" }, { response_types: ["token"] },
    { scope: "atlas.write" }, { grant_types: ["client_credentials"] }]) expect((await f.register([chat], extra)).status).toBe(400);
  expect(f.broker.calls).toBe(0);
});

const grokRedirects = ["https://www.cursor.com/agents/mcp/oauth/callback", "https://www.cursor.com/bot/mcp/oauth/callback"];

test("Grok Bot discovery and public registration agree on the two documented HTTPS callbacks", async () => {
  const f = fixture();
  const meta = await payload(await f.oauth.route(request("/.well-known/oauth-authorization-server")));
  expect(meta.atlas_grok_bot).toEqual({ client_name: "Grok Bot", redirect_uris: grokRedirects });
  const registered = await f.register(grokRedirects, { client_name: "Claude", grant_types: ["authorization_code", "refresh_token"] });
  expect(registered.status).toBe(201);
  const client = await payload(registered);
  expect(client).toMatchObject({ client_name: "Grok Bot", redirect_uris: grokRedirects,
    token_endpoint_auth_method: "none", response_types: ["code"], grant_types: ["authorization_code","refresh_token"] });
  expect(client.client_secret).toBeUndefined();
  for (const uri of grokRedirects) {
    expect((await f.authorize(client.client_id, uri)).headers.get("location")).toBe("/oauth/consent");
    for (const redirects of [[chat, uri], [uri, claude], [uri + "/"], [uri + "?extra"], [uri + "#extra"],
      [uri.replace("https:", "http:")], [uri.replace("cursor.com", "cursor.com.example.invalid")]]) {
      expect((await f.register(redirects)).status).toBe(400);
    }
  }
  const single = await f.client(grokRedirects[0]);
  const other = await f.authorize(single, grokRedirects[1]);
  expect(other.status).toBe(400);
  expect(other.headers.get("location")).toBeNull();
});

test("Grok Bot consent offers only an explicitly chosen agent's private space through renewal", async () => {
  const f = fixture();
  f.bind([f.actor.id, f.builder.id]);
  for (const uri of grokRedirects) {
    const a = await f.start(uri);
    const page = await f.review(a.cookies), html = await page.text();
    expect(page.headers.get("content-security-policy")).toContain(uri);
    expect(html).toContain("Connect Grok Bot?");
    expect(html).toContain("Private space");
    expect(html).not.toContain("checked");
    expect(html.match(/name="scope" value="[^"]+"/g)?.sort()).toEqual([
      'name="scope" value="agent:builder"', 'name="scope" value="agent:default"'
    ]);
    const proof = nonce(html);
    for (const scope of ["user:alex", "business:alex", "agent:builder"]) {
      expect((await f.decide(a.cookies, proof, { scope })).status).toBe(403);
    }
    expect((await f.decide(a.cookies, proof, { scope: "agent:default" }, {}, "&scope=user:alex")).status).toBe(403);
    const choice = await f.decide(a.cookies, proof, { scope: "agent:default" });
    expect(choice.status).toBe(303);
    const dest = location(choice);
    expect(dest.origin + dest.pathname).toBe(uri);
    const tokens = await payload(await f.exchange(a.client_id, dest.searchParams.get("code")!, { redirect_uri: uri }));
    const fresh = await payload(await f.refresh(a.client_id, tokens.refresh_token));
    const access = await f.oauth.authenticate(bearer(fresh.access_token));
    expect(access.scopes).toEqual(["agent:default"]);
    access.confirm();
    const active = f.oauth.connections(await f.session(a.browser));
    expect(active[0]).toMatchObject({ client: "Grok Bot", agent: "default", scopes: ["agent:default"] });
    f.store.run("UPDATE connector_oauth_grants SET scopes_json=? WHERE client_id=?", JSON.stringify(["user:alex"]), a.client_id);
    expect(() => access.confirm()).toThrow();
    await expect(f.oauth.authenticate(bearer(fresh.access_token))).rejects.toThrow();
    expect((await f.refresh(a.client_id, fresh.refresh_token)).status).toBe(400);
  }
});

test("Grok Bot empty account can return with a private notebook, never picks a space on its own", async () => {
  const f = fixture(), a = await f.start(grokRedirects[1]);
  expect(a.html).not.toContain("Allow read access");
  expect(a.html).toContain("/connect");
  expect(a.html).toContain("/oauth/consent");
  const agent = await f.enable(a.browser, "private");
  const html = await (await f.review(a.cookies)).text();
  expect(html).toContain("Private space");
  expect(html).toContain('name="scope" value="agent:' + agent + '"');
  expect(html).not.toContain("checked");
  expect(f.oauth.connections(await f.session(a.browser))).toHaveLength(0);
});

test("Grok Bot can offer a new private notebook without granting the app access", async () => {
  const f = fixture(), a = await f.start(grokRedirects[1]);
  const setup = (cookies: string, proof: string, fields = "", originHeader = origin) =>
    f.oauth.route(request("/oauth/consent", cookies, new URLSearchParams(
      "nonce=" + proof + "&decision=create_private" + fields), { Origin: originHeader }));
  expect(a.html).toContain('name="setup" value="private" required');
  expect(a.html).toContain("Create private space");
  expect(a.html).not.toContain("checked");
  expect(a.html).not.toContain("Allow read access");
  for (const extra of ["", "&setup=personal", "&setup=private&agent=default", "&setup=private&scope=user:alex",
      "&setup=private&setup=private"]) {
    expect((await setup(a.cookies, a.proof, extra)).status).toBe(400);
  }
  expect((await setup(a.cookies, a.proof, "&setup=private", "https://example.invalid")).status).toBe(403);
  expect((await setup(a.cookies, "wrong", "&setup=private")).status).toBe(403);
  expect(f.store.all("SELECT * FROM hosted_notebooks")).toHaveLength(0);
  const created = await setup(a.cookies, a.proof, "&setup=private");
  expect(created.status).toBe(303);
  expect(created.headers.get("location")).toBe("/oauth/consent");
  expect(f.store.all("SELECT sharing FROM hosted_notebooks")).toEqual([{ sharing: "private" }]);
  expect(f.store.all("SELECT * FROM connector_oauth_tokens")).toHaveLength(0);
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
  expect((await setup(a.cookies, a.proof, "&setup=private")).status).toBe(403);
  const html = await (await f.review(a.cookies)).text();
  expect(html).not.toContain("checked");
  expect(html).not.toContain("create_private");
  expect(html).toContain("Allow read access");
  const agent = f.auth.agents(await f.session(a.browser))[0].agent_id;
  expect(html).toContain('name="scope" value="agent:' + agent + '"');
  expect((await setup(a.cookies, nonce(html), "&setup=private")).status).toBe(403);
  expect((await f.decide(a.cookies, a.proof, { agent, scope: "agent:" + agent })).status).toBe(403);
  const allowed = await f.decide(a.cookies, nonce(html), { agent, scope: "agent:" + agent });
  expect(allowed.status).toBe(303);
  expect(location(allowed).searchParams.has("code")).toBeTrue();
});

test("private notebook setup requires an empty account and a Grok Bot flow", async () => {
  for (const existing of [false, true]) {
    const f = fixture();
    if (existing) f.bind();
    const a = await f.start(existing ? grokRedirects[0] : chat);
    expect(a.html).not.toContain("create_private");
    const response = await f.oauth.route(request("/oauth/consent", a.cookies, new URLSearchParams({
      nonce: a.proof, decision: "create_private", setup: "private",
    }), { Origin: origin }));
    expect(response.status).toBe(403);
    expect(f.store.all("SELECT * FROM hosted_notebooks")).toHaveLength(0);
  }
});

test("a binding change during Grok Bot setup preserves the account and stops creation", async () => {
  const f = fixture(), a = await f.start(grokRedirects[1]);
  const s = await f.session(a.browser);
  f.store.run("INSERT INTO memory_bindings VALUES(?,?,?,?)", s.principal_id, s.workspace_id, "attached", new Date().toISOString());
  const response = await f.oauth.route(request("/oauth/consent", a.cookies, new URLSearchParams({
    nonce: a.proof, decision: "create_private", setup: "private",
  }), { Origin: origin }));
  expect(response.status).toBe(403);
  expect(await (await f.review(a.cookies)).text()).not.toContain("create_private");
  expect(f.store.all("SELECT * FROM hosted_notebooks")).toHaveLength(0);
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
});

test("authorization never redirects to an unregistered URI and returns state and issuer on protocol errors", async () => {
  const f = fixture(), client = await f.client();
  for (const uri of [custom, claude, chat + "#fragment", "https://other.invalid/redirect"]) {
    const r = await f.authorize(client, uri);
    expect(r.status).toBe(400);
    expect(r.headers.get("location")).toBeNull();
  }
  for (const extra of [{ code_challenge_method: "plain" }, { code_challenge: "x" }, { scope: "atlas.write" },
      { resource: origin + "/" }, { response_type: "token" }]) {
    const r = await f.authorize(client, chat, extra);
    expect(r.status).toBe(303);
    const p = location(r).searchParams;
    expect(p.get("error")).toBeTruthy();
    expect(p.get("iss")).toBe(origin);
    expect(p.get("state")).toBe("fiction +/state");
    expect(r.headers.getSetCookie()).toHaveLength(0);
  }
  expect(location(await f.authorize(client, chat, {}, "&scope=atlas.read")).searchParams.get("error")).toBe("invalid_request");
  expect(f.store.all("SELECT * FROM connector_oauth_flows")).toHaveLength(0);
});

test("anonymous connection uses an opaque cookie, fixed SSO continuation and explicit denial", async () => {
  const f = fixture(); f.bind();
  const a = await f.authorize(await f.client(claude), claude);
  expect(a.headers.get("location")).toBe("/oauth/consent");
  expect(a.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600");
  const flow = cookie(a, "oauth");
  const html = await (await f.review(flow)).text();
  expect(html).toContain('href="/auth/login?target=oauth"');
  expect(html).not.toContain("fiction +/state");
  expect(html).not.toContain("user:alex");
  const login = await f.begin("oauth", flow);
  expect([...location(login).searchParams.keys()].sort()).toEqual(["challenge", "state"]);
  const arrived = await f.callback(login, flow);
  expect(arrived.headers.get("location")).toBe("/oauth/consent");
  const cookies = flow + "; " + cookie(arrived, "session");
  const page = await f.review(cookies);
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(page.headers.get("referrer-policy")).toBe("same-origin");
  const content = await page.text();
  expect(content).toContain("Connect Claude?");
  expect(content).toContain("Example &lt;studio&gt;");
  expect(content).not.toContain("checked");
  for (const value of [identity.user_id, f.actor.id, identity.company_id, "agent:builder", "cat_", "grant_token"])
    expect(content).not.toContain(value);
  const deny = await f.decide(cookies, nonce(content), { decision: "deny" });
  expect(location(deny).href.startsWith(claude + "?")).toBeTrue();
  expect(location(deny).searchParams.get("error")).toBe("access_denied");
  expect(location(deny).searchParams.get("iss")).toBe(origin);
  expect(location(deny).searchParams.get("state")).toBe("fiction +/state");
  expect((await f.decide(cookies, nonce(content))).status).toBe(400);
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
});

test("fixed connection sign-in excludes return URLs, switched flows and anonymous grant provisioning", async () => {
  const f = fixture();
  expect((await f.callback(await f.begin("connect"))).headers.get("location")).toBe("/connect");
  expect((await f.callback(await f.begin())).headers.get("location")).toBe("/brain");
  await expect(f.begin("https://other.invalid")).rejects.toThrow();
  await expect(f.begin("oauth")).rejects.toThrow();
  const client = await f.client(), a = cookie(await f.authorize(client), "oauth"), b = cookie(await f.authorize(client), "oauth");
  const result = await f.callback(await f.begin("oauth", a), b);
  expect(result.headers.get("location")).toBe("/connect");
  const body = await (await f.review(b + "; " + cookie(result, "session"))).text();
  expect(body).toContain('href="/connect"');
  expect(body).not.toContain("Allow read access");
  expect(f.store.all("SELECT * FROM connector_oauth_logins")).toHaveLength(0);
});

test("empty consent offers setup and refresh, then identifies a new private notebook without preselecting it", async () => {
  const f = fixture(), a = await f.start(chat, { scope: "atlas.read" });
  expect(a.html).toContain("Enable your notebook");
  expect(a.html).toContain('href="/connect" target="_blank" rel="noopener noreferrer"');
  expect(a.html).toContain('href="/oauth/consent"');
  expect(a.html).toContain("Deny access");
  expect(a.html).not.toContain("Allow read access");
  const agent = await f.enable(a.browser, "private");
  const page = await (await f.review(a.cookies)).text();
  expect(page).toContain("My notebook</bdi> · Notebook only");
  expect(page).toContain("Private space · Memories from this notebook");
  expect(page).toContain(`<code>${agent}</code>`);
  expect(page).toContain(`<code>agent:${agent}</code>`);
  expect(page.match(/name="scope"/g)).toHaveLength(1);
  expect(page).not.toContain("checked");
  expect(page).not.toContain("user:alex");
  expect(page).not.toContain("business:alex");
  expect(page).toContain("Access lasts up to one hour");
  expect((await f.decide(a.cookies, nonce(page), { agent, scope: "agent:" + agent })).status).toBe(303);
});

test("consent distinguishes a shared notebook from similarly named agents and retries the exact choice", async () => {
  const f = fixture(); f.bind([f.actor.id, f.builder.id]);
  f.store.run("UPDATE principals SET name=? WHERE id=?", "My notebook", f.actor.id);
  f.store.run("UPDATE principals SET name=? WHERE id=?", 'Arts & <Studio> "A"', f.builder.id);
  const a = await f.start(claude), agent = await f.enable(a.browser, "personal");
  const html = await (await f.review(a.cookies)).text();
  const cards = html.match(/<details[\s\S]+?<\/details>/g)!;
  expect(cards).toHaveLength(3);
  const [book, builder, other] = cards;
  expect(book).toContain('name="agent" open>');
  expect(book).toContain("My notebook</bdi> · Personal space");
  expect(book).toContain(`<code>${agent}</code>`);
  expect(book).toContain(`name="agent" value="${agent}"`);
  expect(book).toContain("Private space · Excludes shared notebook entries");
  expect(book).toContain("Personal space · Includes notebook memories and personal memories shared by other agents");
  expect(book).toContain("<code>user:alex</code>");
  expect(book).not.toContain("business:alex");
  expect(builder).toContain("Agent · <bdi>Arts &amp; &lt;Studio&gt; &quot;A&quot;</bdi>");
  expect(builder).toContain("Business space · Shared across agents");
  expect(builder).toContain("<code>agent:builder</code>");
  expect(other).toContain("Agent · <bdi>My notebook</bdi>");
  expect(other).toContain("<code>default</code>");
  expect(other).toContain("Private space · Memories specific to this agent");
  expect(other).not.toContain("Notebook only");
  expect(html).not.toContain("checked");
  const missing = await f.oauth.route(request("/oauth/consent", a.cookies,
    new URLSearchParams({ nonce: nonce(html), decision: "allow", agent: "builder" }), { Origin: origin }));
  expect(missing.status).toBe(400);
  const retry = await missing.text();
  expect(retry).toContain('role="alert"');
  expect(retry.match(/name="agent" open>/g)).toHaveLength(1);
  expect(retry.match(/<details[\s\S]+?<\/details>/)?.[0]).toContain("<code>builder</code>");
  expect(retry).not.toContain("checked");
  expect((await f.decide(a.cookies, nonce(retry), { agent, scope: "business:alex" })).status).toBe(403);
  const decision = await f.decide(a.cookies, nonce(retry), { agent, scope: "user:alex" });
  expect(location(decision).href.startsWith(claude + "?")).toBeTrue();
  expect(f.store.one("SELECT agent,scopes_json FROM connector_oauth_grants")).toEqual({ agent, scopes_json: '["user:alex"]' });
});

test("consent rechecks unavailable spaces and does not restore an agent lost during review", async () => {
  const f = fixture(); f.bind();
  const a = await f.start(), agent = await f.enable(a.browser, "personal");
  const { principal_id } = f.store.one("SELECT principal_id FROM hosted_notebooks");
  f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'", principal_id);
  const page = await (await f.review(a.cookies)).text();
  const book = page.match(/<details[\s\S]+?<\/details>/)![0];
  expect(book).toContain("Personal access is unavailable");
  expect(book).not.toContain("user:alex");
  expect((await f.decide(a.cookies, nonce(page), { agent, scope: "user:alex" })).status).toBe(403);
  f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'", principal_id);
  const missing = await f.oauth.route(request("/oauth/consent", a.cookies,
    new URLSearchParams({ nonce: nonce(page), decision: "allow", agent }), { Origin: origin }));
  const retry = await missing.text();
  expect(missing.status).toBe(400);
  expect(retry).toContain("That agent is no longer available");
  expect(retry).not.toContain(agent);
  expect(retry).toContain("<code>default</code>");
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
});

test("consent requires current agent, explicit scopes, session, origin and a single-use page nonce", async () => {
  const f = fixture(); f.bind();
  const a = await f.start();
  for (const headers of [{ Origin: "null" }, { Origin: "https://other.invalid" }, { "Sec-Fetch-Site": "cross-site" }])
    expect((await f.decide(a.cookies, a.proof, {}, headers)).status).toBe(403);
  expect((await f.decide(a.cookies, "x")).status).toBe(403);
  expect((await f.decide(a.cookies, a.proof, { agent: "builder" })).status).toBe(403);
  expect((await f.decide(a.cookies, a.proof, { scope: "agent:builder" })).status).toBe(403);
  expect((await f.decide(a.cookies, a.proof, {}, {}, "&scope=user:alex")).status).toBe(403);
  expect((await f.decide(a.cookies, a.proof, {}, {}, "&agent=builder")).status).toBe(400);
  expect((await f.decide(a.cookies, a.proof, {}, {}, "&workspace_id=untrusted")).status).toBe(400);
  const another = await f.login();
  expect((await f.decide(a.cookies.replace(a.browser, another), a.proof)).status).toBe(403);
  const noScope = await f.oauth.route(request("/oauth/consent", a.cookies, new URLSearchParams({
    decision: "allow", nonce: a.proof, agent: "default",
  }), { Origin: origin }));
  expect(noScope.status).toBe(400);
  expect(await noScope.text()).toContain("Choose at least one scope");
  expect((await f.decide(a.cookies, a.proof)).status).toBe(403);
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
  const current = nonce(await (await f.review(a.cookies)).text());
  const results = await Promise.all([f.decide(a.cookies, current), f.decide(a.cookies, current)]);
  expect(results.map(r => r.status).sort()).toEqual([303,400]);
  const redirect = location(results.find(r => r.status === 303)!);
  expect(redirect.searchParams.get("iss")).toBe(origin);
  expect(redirect.searchParams.get("state")).toBe("fiction +/state");
  expect(redirect.searchParams.get("code")).toBeTruthy();
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(1);
});

test("PKCE, client, audience and redirect must match, then a reused code invalidates its grant", async () => {
  const f = fixture(); f.bind();
  const a = await f.start(custom);
  const code = location(await f.decide(a.cookies, a.proof)).searchParams.get("code")!;
  const another = await f.client(custom);
  for (const extra of [{ code_verifier: verifier.slice(1) }, { code_verifier: "v".repeat(43) },
      { redirect_uri: chat }, { client_id: another }, { resource: origin }, { scope: "atlas.write" }]) {
    const bad = await f.exchange(a.client_id, code, { redirect_uri: custom, ...extra });
    expect(bad.status).toBe(400);
  }
  expect(f.oauth.connections(await f.session(a.browser))).toHaveLength(0);
  const r = await f.exchange(a.client_id, code, { redirect_uri: custom });
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  const b = await payload(r);
  expect(b.expires_in).toBeWithin(3598, 3601);
  expect(b.scope).toBe("atlas.read offline_access");
  expect(b.refresh_token).toBeTruthy();
  for (const proof of [code,b.access_token,b.refresh_token]) {
    expect(redact(proof)).toBe("[REDACTED_CREDENTIAL]");
    expect(scrub(proof)).toBe("[REDACTED_CREDENTIAL]");
    expect(()=>f.store.authenticate(proof)).toThrow();
  }
  expect((await f.exchange(a.client_id, code, { redirect_uri: custom })).status).toBe(400);
  await expect(f.oauth.authenticate(bearer(b.access_token))).rejects.toMatchObject({ status: 401 });
  expect((await f.refresh(a.client_id, b.refresh_token)).status).toBe(400);
});

test("delegation selects one explicitly mapped agent and only chosen scopes, separate from machine credentials", async () => {
  const f = fixture(); f.bind([f.actor.id, f.builder.id]);
  f.store.run("INSERT INTO memory_grants VALUES(?,?,'read')", f.builder.id, "agent:unrelated");
  const a = await f.start(claude);
  expect(a.html).toContain("agent:builder");
  expect(a.html).not.toContain("agent:unrelated");
  const redirect = location(await f.decide(a.cookies, a.proof, { agent: "builder", scope: "agent:builder" }, {}, "&scope=business:alex"));
  const code = redirect.searchParams.get("code")!;
  const b = await payload(await f.exchange(a.client_id, code, { redirect_uri: claude }));
  const records = ["grants", "tokens", "clients"].map(t => f.store.all("SELECT * FROM connector_oauth_" + t));
  for (const value of [b.access_token, b.refresh_token, code, verifier]) {
    expect(value).toBeTruthy();
    expect(JSON.stringify(records)).not.toContain(value);
    expect(() => f.store.authenticate(value)).toThrow();
  }
  expect(f.oauth.isToken(bearer(b.access_token))).toBeTrue();
  expect(f.oauth.isToken(bearer(b.refresh_token))).toBeFalse();
  const bound = await f.oauth.authenticate(bearer(b.access_token));
  expect(bound.agent).toBe("builder");
  expect(bound.scopes).toEqual(["agent:builder", "business:alex"]);
  expect(bound.actor.id).toBe(f.builder.id);
  expect(bound.actor.is_admin).toBe(0);
  expect(() => f.store.admin(bound.actor)).toThrow();
  const stamp = f.store.readStamp();
  bound.confirm();
  (await f.oauth.authenticate(bearer(b.access_token))).confirm();
  expect(f.store.readStamp()).toBe(stamp);
  await expect(f.oauth.authenticate(bearer(b.access_token, { "X-Atlas-Agent": "default" }))).rejects.toMatchObject({ status: 401 });
  await expect(f.oauth.authenticate(request("/v1/me", "", undefined, { Authorization: "Bearer " + b.access_token }))).rejects.toMatchObject({ status: 401 });
  const connections = f.oauth.connections(await f.session(a.browser));
  expect(connections).toHaveLength(1);
  expect(connections[0]).toMatchObject({ client: "Claude", agent: "builder", scopes: bound.scopes });
  expect(connections[0].last_used_at).toBeNumber();
  expect(Object.keys(connections[0]).sort()).toEqual(["agent","client","created_at","expires_at","id","last_used_at","scopes"]);
});

test("refresh rotates the pair, enforces the session bound and revokes the family on reuse", async () => {
  const f = fixture(); f.bind();
  const a = await f.connect();
  const before = await f.oauth.authenticate(bearer(a.tokens.access_token));
  expect((await f.refresh(a.client_id, a.tokens.refresh_token, { resource: origin + "/v1/me" })).status).toBe(400);
  const another = await f.client();
  expect((await f.refresh(another, a.tokens.refresh_token)).status).toBe(400);
  f.broker.expires = Date.now() + 50_000;
  const pair = await payload(await f.refresh(a.client_id, a.tokens.refresh_token));
  expect(pair.access_token).not.toBe(a.tokens.access_token);
  expect(pair.refresh_token).not.toBe(a.tokens.refresh_token);
  expect(pair.expires_in).toBeWithin(48, 51);
  expect(() => before.confirm()).toThrow();
  (await f.oauth.authenticate(bearer(pair.access_token))).confirm();
  expect((await f.refresh(a.client_id, a.tokens.refresh_token)).status).toBe(400);
  await expect(f.oauth.authenticate(bearer(pair.access_token))).rejects.toMatchObject({ status: 401 });
  expect((await f.refresh(a.client_id, pair.refresh_token)).status).toBe(400);
});

test("concurrent code and refresh exchanges never consume a proof twice", async () => {
  const f = fixture(); f.bind();
  const a = await f.start(), code = location(await f.decide(a.cookies, a.proof)).searchParams.get("code")!;
  const exchange = () => f.exchange(a.client_id, code);
  const first = await Promise.all([exchange(), exchange()]);
  expect(first.map(r => r.status).sort()).toEqual([200,400]);
  const b = await f.connect();
  const refresh = () => f.refresh(b.client_id, b.tokens.refresh_token);
  const second = await Promise.all([refresh(), refresh()]);
  expect(second.map(r => r.status).sort()).toEqual([200,400]);
  expect(f.store.all("SELECT * FROM connector_oauth_grants")).toHaveLength(0);
});

test("disconnect is owner-scoped and revocation is client-bound, immediate and idempotent", async () => {
  const f = fixture(); f.bind();
  const a = await f.connect(chat, { scope: "atlas.read" });
  expect(a.tokens.refresh_token).toBeUndefined();
  const bound = await f.oauth.authenticate(bearer(a.tokens.access_token));
  const owner = await f.session(a.browser);
  const connection = f.oauth.connections(owner)[0];
  f.broker.identity = { ...f.broker.identity, user_id: "fiction-second-user" };
  const other = await f.session(await f.login());
  expect(f.oauth.connections(other)).toHaveLength(0);
  f.oauth.disconnect(other, connection.id);
  bound.confirm();
  f.oauth.disconnect(owner, connection.id);
  expect(() => bound.confirm()).toThrow();
  expect(f.oauth.connections(owner)).toHaveLength(0);
  f.broker.identity = { ...f.broker.identity, ...identity };
  const b = await f.connect();
  const revoke = (client_id: string) => f.oauth.route(request("/oauth/revoke", "", new URLSearchParams({ client_id, token: b.tokens.refresh_token })));
  expect((await revoke(a.client_id)).status).toBe(200);
  (await f.oauth.authenticate(bearer(b.tokens.access_token))).confirm();
  expect((await revoke(b.client_id)).status).toBe(200);
  expect((await revoke(b.client_id)).status).toBe(200);
  await expect(f.oauth.authenticate(bearer(b.tokens.access_token))).rejects.toMatchObject({ status: 401 });
});

test("membership, account identity, selected scope and logout stay live through delivery", async () => {
  const f = fixture(); f.bind();
  const a = await f.connect();
  const access = () => f.oauth.authenticate(bearer(a.tokens.access_token));
  const first = await access();
  f.broker.status = 503;
  await expect(access()).rejects.toMatchObject({ status: 503 });
  expect((await f.refresh(a.client_id, a.tokens.refresh_token)).status).toBe(503);
  f.broker.status = 200;
  f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'", f.actor.id);
  expect(() => first.confirm()).toThrow();
  await expect(access()).rejects.toMatchObject({ status: 401 });
  expect((await f.refresh(a.client_id, a.tokens.refresh_token)).status).toBe(400);
  f.store.run("INSERT INTO memory_grants VALUES(?,'user:alex','read')", f.actor.id);
  const second = await access();
  f.broker.identity = { ...f.broker.identity, location_id: "different" };
  await expect(access()).rejects.toMatchObject({ status: 401 });
  expect(() => second.confirm()).toThrow();
  f.broker.identity = { ...f.broker.identity, ...identity };
  const b = await f.connect();
  const third = await f.oauth.authenticate(bearer(b.tokens.access_token));
  await f.auth.route(request("/auth/logout", b.browser, new URLSearchParams(), { Origin: origin }));
  expect(() => third.confirm()).toThrow();
  expect((await f.refresh(b.client_id, b.tokens.refresh_token)).status).toBe(400);
});

test("local changes during the Creator await cannot lengthen expiry or restore a disconnected grant", async () => {
  const f = fixture(); f.bind();
  const a = await f.connect();
  const session = await f.session(a.browser);
  const shorter = Date.now() + 120_000;
  f.broker.during = () => f.store.run("UPDATE browser_sessions SET expires_at=? WHERE token_hash=?", shorter, session.token_hash);
  const authorized = await f.oauth.authenticate(bearer(a.tokens.access_token));
  expect(f.auth.current(session).expires_at).toBe(shorter);
  const connection = f.oauth.connections(session)[0];
  expect(connection.expires_at).toBe(shorter);
  f.broker.during = () => f.oauth.disconnect(session, connection.id);
  expect((await f.refresh(a.client_id, a.tokens.refresh_token)).status).toBe(400);
  expect(() => authorized.confirm()).toThrow();
});

test("expired flow, code, access and session all fail closed before maintenance", async () => {
  const f = fixture(); f.bind();
  const a = await f.start();
  f.store.run("UPDATE connector_oauth_flows SET expires_at=0");
  expect((await f.decide(a.cookies, a.proof)).status).toBe(400);
  const b = await f.start();
  const code = location(await f.decide(b.cookies, b.proof)).searchParams.get("code")!;
  f.store.run("UPDATE connector_oauth_tokens SET expires_at=0 WHERE kind='code'");
  expect((await f.exchange(b.client_id, code)).status).toBe(400);
  const c = await f.connect();
  const bound = await f.oauth.authenticate(bearer(c.tokens.access_token));
  f.store.run("UPDATE connector_oauth_tokens SET expires_at=0 WHERE kind='access'");
  expect(() => bound.confirm()).toThrow();
  const renewed = await payload(await f.refresh(c.client_id, c.tokens.refresh_token));
  (await f.oauth.authenticate(bearer(renewed.access_token))).confirm();
  f.store.run("UPDATE browser_sessions SET expires_at=0");
  await expect(f.oauth.authenticate(bearer(renewed.access_token))).rejects.toMatchObject({ status: 401 });
  expect((await f.refresh(c.client_id, renewed.refresh_token)).status).toBe(400);
});

test("personal notebook ownership survives exact operation repeats and excludes cross-account binding", async () => {
  const f = fixture(); f.bind();
  const key = browserIdentityKey(identity);
  const credential = f.store.one("SELECT id FROM credentials WHERE principal_id=?", f.builder.id).id;
  f.store.run(`INSERT INTO hosted_notebooks(identity_key,workspace_id,principal_id,credential_id,sharing,created_at)
    VALUES(?,?,?,?,'private',?)`, key, f.actor.workspace_id, f.builder.id, credential, new Date().toISOString());
  f.store.run("INSERT INTO browser_agent_access VALUES(?,?)", key, f.builder.id);
  expect(f.bind()).toEqual({ bound: true, idempotent: true });
  expect(() => f.bind([f.builder.id], { ...identity, user_id: "other" })).toThrow();
  expect(() => f.bind([f.builder.id])).toThrow();
  f.store.run("UPDATE browser_accounts SET explicit_binding=0 WHERE identity_key=?", key);
  expect(() => f.bind()).toThrow();
});

test("proof replay revokes during Creator outages and bounded renewal cannot leave a usable family", async () => {
  const f = fixture(); f.bind();
  const a = await f.connect();
  const fresh = await payload(await f.refresh(a.client_id, a.tokens.refresh_token));
  f.broker.status = 503;
  const calls = f.broker.calls;
  expect((await f.refresh(a.client_id, a.tokens.refresh_token)).status).toBe(400);
  expect(f.broker.calls).toBe(calls);
  f.broker.status = 200;
  await expect(f.oauth.authenticate(bearer(fresh.access_token))).rejects.toMatchObject({ status: 401 });
  const b = await f.connect();
  f.store.run("UPDATE connector_oauth_grants SET refresh_count=2048");
  expect((await f.refresh(b.client_id, b.tokens.refresh_token)).status).toBe(400);
  expect(f.store.all("SELECT * FROM connector_oauth_tokens")).toHaveLength(0);
});

test("oversize, duplicate and ambiguous public token requests fail without consuming a code", async () => {
  const f = fixture(); f.bind();
  const a = await f.start();
  const code = location(await f.decide(a.cookies, a.proof)).searchParams.get("code")!;
  for (const extra of [{ client_secret: "unsafe" }, { refresh_token: "other" }, { grant_type: "password" }])
    expect((await f.exchange(a.client_id, code, extra)).status).toBe(400);
  const params = new URLSearchParams({ client_id: a.client_id, code, grant_type: "authorization_code",
    code_verifier: verifier, resource, redirect_uri: chat });
  params.append("code", code);
  expect((await f.oauth.route(request("/oauth/token", "", params))).status).toBe(400);
  expect((await f.oauth.route(request("/oauth/token", "", new URLSearchParams({ code: "x".repeat(8193) })))).status).toBe(413);
  expect((await f.oauth.route(request("/oauth/token", "", "not form encoded"))).status).toBe(415);
  expect((await f.exchange(a.client_id, code)).status).toBe(200);
});
