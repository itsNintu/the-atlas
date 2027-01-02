import { createHash, randomBytes } from "node:crypto";
import { BrowserAuth, oauthFlowCookie, oauthFlowHash, type BrowserSession } from "./browser-auth.ts";
import { ApiError, fail } from "./errors.ts";
import { hash, id, type Actor } from "./store.ts";
import {
  authorizationResponse, challenge, clientName, discovery, form, grokBot, invalid, issuer, json,
  oauthScope, redirect, registration, requestedOffline, resource, unique,
} from "./connector-oauth-protocol.ts";
import { HostedConnections } from "./hosted-connections.ts";
import type { Memory } from "./memory.ts";
import type { HostedAccess } from "./hosted-mcp-tools.ts";
import { consent, consentError, signIn } from "./connector-oauth-ui.ts";

const minute = 60_000, hour = 60 * minute, clientLifetime = 180 * 24 * hour;
// More than twice the hourly renewals possible in a 30-day Creator session.
// Cap retained replay proofs per grant, including the cost of cascade cleanup.
const maxRefreshes = 2048;
// Keep even standalone proofs inside the existing ta_ masking convention,
// including in already-installed clients. The tag separates them from keys.
const secret = (kind: "code" | "access" | "refresh") => "ta_oauth_" + kind + "_" + randomBytes(32).toString("hex");
const invalidGrant = () => invalid("invalid_grant");
const invalidToken = (): never => fail(401, "invalid_token", "Atlas connection expired or revoked");
type Proof = {
  id: string; client_id: string; redirect_uri: string; challenge: string; session_hash: string;
  identity_key: string; workspace_id: string; owner_id: string; principal_id: string; credential_id: string;
  scopes_json: string; agent: string; offline: number; expires_at: number;
  activated_at: number | null; last_used_at: number | null; used_at: number | null; refresh_count: number;
};
type Connection = {
  id: string; client: string; agent: string; scopes: string[];
  created_at: number; expires_at: number; last_used_at: number | null;
};

export class ConnectorOAuth {
  readonly challenge = challenge;
  constructor(private auth: BrowserAuth, private memory: Memory) {}
  private get store() { return this.auth.store; }

  async route(request: Request): Promise<Response> {
    const url = new URL(request.url), path = url.pathname;
    if (url.origin !== issuer) return json({ error: "invalid_request" }, 403);
    if (path.startsWith("/.well-known/") && request.method === "GET") return discovery(path);
    try {
      if (request.headers.has("authorization")) invalid("invalid_client");
      if (url.search && path !== "/oauth/authorize") invalid();
      if (path === "/oauth/authorize" && request.method === "GET") return this.authorize(url);
      if (path === "/oauth/consent" && ["GET","POST"].includes(request.method)) return await this.review(request);
      if (request.method === "POST") {
        if (path === "/oauth/register") return this.register(await registration(request));
        if (path === "/oauth/token") return await this.exchange(await form(request));
        if (path === "/oauth/revoke") return this.revoke(await form(request));
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      if (path === "/oauth/consent") return consentError(status);
      if (status === 503) return json({ error: "temporarily_unavailable" }, 503);
      if (path === "/oauth/token" && (status === 401 || status === 403)) return json({ error: "invalid_grant" }, 400);
      if (!(error instanceof ApiError) || status >= 500) return json({ error: "server_error" }, 500);
      return json({ error: error.code }, status);
    }
  }

  // Expiration is enforced at lookup, independently of this bounded cleanup.
  private sweep(now: number) {
    this.store.run("DELETE FROM connector_oauth_flows WHERE flow_hash IN (SELECT flow_hash FROM connector_oauth_flows WHERE expires_at<=? LIMIT 64)", now);
    this.store.run("DELETE FROM connector_oauth_grants WHERE id IN (SELECT id FROM connector_oauth_grants WHERE expires_at<=? LIMIT 8)", now);
    this.store.run(`DELETE FROM connector_oauth_clients WHERE id IN (
      SELECT id FROM connector_oauth_clients c WHERE expires_at<=?
      AND NOT EXISTS (SELECT 1 FROM connector_oauth_flows WHERE client_id=c.id)
      AND NOT EXISTS (SELECT 1 FROM connector_oauth_grants WHERE client_id=c.id) LIMIT 32)`, now);
  }

  private register(metadata: Awaited<ReturnType<typeof registration>>) {
    const client_id = id("atlas_client"), now = Date.now();
    this.sweep(now);
    this.store.run("INSERT INTO connector_oauth_clients VALUES(?,?,?,?)", client_id,
      JSON.stringify(metadata.redirect_uris), Number(metadata.grant_types.includes("refresh_token")), now + clientLifetime);
    return json({ client_id, client_id_issued_at: Math.floor(now / 1000), ...metadata }, 201);
  }

  private authorize(url: URL) {
    if (url.search.length > 8192) invalid();
    const p = url.searchParams, client = p.get("client_id"), uri = p.get("redirect_uri");
    if (!client || !uri || p.getAll("client_id").length !== 1 || p.getAll("redirect_uri").length !== 1 || !clientName(uri)) invalid();
    const now = Date.now();
    const record = this.store.one("SELECT * FROM connector_oauth_clients WHERE id=? AND expires_at>?", client, now);
    if (!record || !JSON.parse(record.redirects_json).includes(uri)) invalid("invalid_client");
    const state = p.get("state");
    if (p.getAll("state").length > 1 || state !== null && !/^[\x20-\x7e]{1,2048}$/.test(state))
      return authorizationResponse(uri, null, { error: "invalid_request" });
    let offline: boolean;
    const pkce = p.get("code_challenge");
    try {
      unique(p);
      if (p.get("response_type") !== "code") invalid("unsupported_response_type");
      if (p.has("response_mode") && p.get("response_mode") !== "query") invalid();
      if (!pkce || !/^[A-Za-z0-9_-]{43}$/.test(pkce) || p.get("code_challenge_method") !== "S256") invalid();
      // This issuer has a single audience. Older clients can omit the
      // resource indicator, but can never select a different audience.
      if (p.has("resource") && p.get("resource") !== resource) invalid("invalid_target");
      offline = requestedOffline(p.get("scope") ?? "atlas.read", !!record.offline);
    } catch (error) {
      if (error instanceof ApiError) return authorizationResponse(uri, state, { error: error.code });
      throw error;
    }
    const flow = randomBytes(32).toString("hex");
    this.sweep(now);
    this.store.transaction(() => {
      this.store.run("UPDATE connector_oauth_clients SET expires_at=? WHERE id=?", now + clientLifetime, client);
      this.store.run("INSERT INTO connector_oauth_flows VALUES(?,?,?,?,?,?,?,NULL,NULL)",
        hash(flow), client, uri, pkce, state, Number(offline), now + 10 * minute);
    });
    return redirect("/oauth/consent", oauthFlowCookie(flow));
  }

  private scopes(principal: string, agent: string, client: string): string[] {
    const grants = this.store.all("SELECT scope FROM memory_grants WHERE principal_id=? AND action='read'", principal);
    // Keep the same agent boundary as Memory.authorize, even if an unexpected
    // cross-agent row was added to the underlying principal's grants.
    const allowed = client === grokBot.client_name ? ["agent:" + agent] : ["agent:" + agent, "user:alex", "business:alex"];
    return allowed.filter(scope => grants.some(g => g.scope === scope));
  }

  private flow(digest: string) {
    const row = this.store.one("SELECT * FROM connector_oauth_flows WHERE flow_hash=? AND expires_at>?", digest, Date.now());
    if (!row || !clientName(row.redirect_uri)) invalid();
    return row;
  }

  private async review(request: Request) {
    const post = request.method === "POST";
    if (post && (request.headers.get("origin") !== issuer ||
      (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin")))
      invalid("invalid_origin", 403);
    const digest = oauthFlowHash(request);
    if (!digest) invalid();
    const pending = this.flow(digest);
    const client = clientName(pending.redirect_uri)!;
    const fields = post ? await form(request, true) : null;
    const setup = fields?.get("decision") === "create_private";
    const allowedFields = setup ? ["decision", "nonce", "setup"] : ["agent", "decision", "nonce", "scope"];
    if (fields && [...fields.keys()].some(k => !allowedFields.includes(k))) invalid();
    if (fields && (!pending.nonce_hash || pending.nonce_hash !== hash(fields.get("nonce") ?? ""))) invalid("invalid_request", 403);
    let session: BrowserSession | null;
    try { session = await this.auth.session(request); }
    catch (e) {
      if (!post && !pending.session_hash && e instanceof ApiError && [401,403].includes(e.status)) return signIn(client);
      throw e;
    }
    if (!session) {
      if (post || pending.session_hash) invalid("invalid_request", 403);
      return signIn(client);
    }
    return this.store.transaction(() => {
      const s = this.auth.current(session);
      const flow = this.flow(digest);
      if (flow.session_hash && flow.session_hash !== s.token_hash) invalid("invalid_request", 403);
      const hosted = new HostedConnections(this.memory, this.auth, this);
      const display = (missingScope?: string) => {
        // Names and agent IDs can look like a notebook. Label only the owner's
        // actual notebook, and only if it is already in the live agent list.
        const notebook = this.store.one("SELECT principal_id,sharing FROM hosted_notebooks WHERE identity_key=? AND workspace_id=?",
          s.identity_key, s.workspace_id);
        const nonce = randomBytes(32).toString("base64url"), selections = this.auth.agents(s).map(a => ({
          agent: a.agent_id, name: a.name, scopes: this.scopes(a.principal_id, a.agent_id, client),
          notebook: notebook?.principal_id === a.principal_id ? notebook.sharing : undefined,
        }));
        this.store.run("UPDATE connector_oauth_flows SET session_hash=?,nonce_hash=? WHERE flow_hash=?",
          s.token_hash, hash(nonce), digest);
        return consent({ client, workspace: JSON.parse(s.identity_json).workspace_name, nonce,
          canStartPrivate: client === grokBot.client_name && !selections.length && hosted.canStartPrivate(s),
          offline: !!flow.offline, selections, missingScope });
      };
      if (!fields) return display();
      if (!flow.session_hash || flow.nonce_hash !== hash(fields.get("nonce") ?? "")) invalid("invalid_request", 403);
      if (setup) {
        if (client !== grokBot.client_name) invalid("invalid_request", 403);
        if (fields.get("setup") !== "private") invalid();
        hosted.startPrivate(s);
        // A new screen and a separate affirmative action are required to grant access.
        this.store.run("UPDATE connector_oauth_flows SET nonce_hash=NULL WHERE flow_hash=?", digest);
        return redirect("/oauth/consent");
      }
      if (fields.get("decision") === "deny") {
        this.store.run("DELETE FROM connector_oauth_flows WHERE flow_hash=?", digest);
        return authorizationResponse(flow.redirect_uri, flow.state, { error: "access_denied" }, true);
      }
      const agent = fields.get("agent"), selected = fields.getAll("scope");
      if (fields.get("decision") !== "allow" || !agent) invalid();
      if (!selected.length) return display(agent);
      const actor = this.auth.actor(s, agent), available = this.scopes(actor.id, agent, client);
      if (new Set(selected).size !== selected.length || selected.some(scope => !available.includes(scope))) invalid("invalid_scope", 403);
      const now = Date.now(), grant = id("atlas_connection"), code = secret("code");
      const expires = Math.min(s.expires_at, now + 2 * minute);
      this.store.run(`INSERT INTO connector_oauth_grants
        (id,client_id,redirect_uri,resource,challenge,session_hash,identity_key,workspace_id,owner_id,
         principal_id,credential_id,agent,scopes_json,offline,created_at,expires_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        grant, flow.client_id, flow.redirect_uri, resource, flow.challenge, s.token_hash, s.identity_key,
        s.workspace_id, s.principal_id, actor.id, actor.credential_id, agent, JSON.stringify(selected), flow.offline, now, expires);
      this.store.run("INSERT INTO connector_oauth_tokens VALUES(?,?,'code',?,NULL)", hash(code), grant, expires);
      this.store.run("DELETE FROM connector_oauth_flows WHERE flow_hash=?", digest);
      return authorizationResponse(flow.redirect_uri, flow.state, { code }, true);
    });
  }

  private proof(digest: string, kind: "code" | "refresh" | "access"): Proof {
    const now = Date.now();
    const row = this.store.one(`SELECT g.*,t.used_at FROM connector_oauth_tokens t
      JOIN connector_oauth_grants g ON g.id=t.grant_id
      WHERE t.token_hash=? AND t.kind=? AND g.resource=? AND t.expires_at>? AND g.expires_at>?`,
      digest, kind, resource, now, now);
    if (!row) invalidGrant();
    return row;
  }

  private validate(s: BrowserSession, g: Proof, actor?: Actor) {
    const live = this.auth.current(s);
    if (g.session_hash !== live.token_hash || g.identity_key !== live.identity_key ||
        g.workspace_id !== live.workspace_id || g.owner_id !== live.principal_id) invalidGrant();
    const a = actor ?? this.auth.actor(s, g.agent);
    if (a.id !== g.principal_id || a.credential_id !== g.credential_id || a.browser_agent_id !== g.agent) invalidGrant();
    if (actor && !this.auth.agents(s).some(row => row.principal_id === g.principal_id && row.agent_id === g.agent)) invalidGrant();
    this.store.active(a);
    const scopes = JSON.parse(g.scopes_json) as string[];
    const client = clientName(g.redirect_uri);
    if (!client) return invalidGrant();
    const available = this.scopes(g.principal_id, g.agent, client);
    if (!scopes.length || new Set(scopes).size !== scopes.length || scopes.some(scope => !available.includes(scope))) invalidGrant();
    return { actor: a, scopes, expires: live.expires_at as number };
  }

  private client(fields: URLSearchParams) {
    const client = fields.get("client_id");
    if (!client || fields.has("client_secret") || fields.has("client_assertion") ||
        !this.store.one("SELECT 1 FROM connector_oauth_clients WHERE id=? AND expires_at>?", client, Date.now()))
      invalid("invalid_client");
    return client;
  }

  private async exchange(fields: URLSearchParams) {
    const client = this.client(fields);
    const grantType = fields.get("grant_type");
    if (grantType !== "authorization_code" && grantType !== "refresh_token") invalid("unsupported_grant_type");
    const kind = grantType === "authorization_code" ? "code" : "refresh";
    if (fields.has("resource") && fields.get("resource") !== resource) invalid("invalid_target");
    if (kind === "code" ? fields.has("refresh_token") : ["code", "code_verifier", "redirect_uri"].some(k => fields.has(k))) invalid();
    const digest = hash(fields.get(kind === "code" ? "code" : "refresh_token") ?? "");
    const check = () => {
      const g = this.proof(digest, kind);
      if (g.client_id !== client) invalidGrant();
      if (kind === "code") {
        const verifier = fields.get("code_verifier") ?? "";
        if (fields.get("redirect_uri") !== g.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
            createHash("sha256").update(verifier).digest("base64url") !== g.challenge) invalidGrant();
      } else if (!g.offline || !g.activated_at) invalidGrant();
      if (fields.has("scope") && requestedOffline(fields.get("scope"), !!g.offline) !== !!g.offline) invalid("invalid_scope");
      return g;
    };

    const pending = check();
    if (pending.used_at !== null) {
      // Reuse is already proved. Do not depend on broker availability to
      // revoke the family or send a used proof through live verification.
      this.store.run("DELETE FROM connector_oauth_grants WHERE id=?", pending.id);
      return invalidGrant();
    }
    const s = await this.auth.revalidate(pending.session_hash);
    if (!s) return invalidGrant();
    const tokens = this.store.transaction(() => {
      // The Creator membership check can yield to logout, disconnect, grant
      // changes or another exchange. Claim this proof only after rechecking.
      const g = check();
      if (g.used_at !== null || g.refresh_count >= maxRefreshes) {
        // Commit revocation before returning invalid_grant, including when
        // the two exchanges raced or the replay ledger reached its bound.
        this.store.run("DELETE FROM connector_oauth_grants WHERE id=?", g.id);
        return null;
      }
      const { expires } = this.validate(s, g);
      const now = Date.now();
      const limit = kind === "refresh" ? Math.min(g.expires_at, expires) : expires;
      const accessExpiry = Math.min(limit, now + hour);
      const expires_in = Math.floor((accessExpiry - now) / 1000);
      if (expires_in < 1) invalidGrant();
      const familyExpiry = g.offline ? limit : accessExpiry;
      const access_token = secret("access"), refresh_token = g.offline ? secret("refresh") : undefined;
      this.store.run("UPDATE connector_oauth_tokens SET used_at=? WHERE token_hash=?", now, digest);
      this.store.run("DELETE FROM connector_oauth_tokens WHERE grant_id=? AND kind='access'", g.id);
      this.store.run("INSERT INTO connector_oauth_tokens VALUES(?,?,'access',?,NULL)", hash(access_token), g.id, accessExpiry);
      if (refresh_token) {
        this.store.run("INSERT INTO connector_oauth_tokens VALUES(?,?,'refresh',?,NULL)", hash(refresh_token), g.id, familyExpiry);
      }
      this.store.run(`UPDATE connector_oauth_grants SET activated_at=COALESCE(activated_at,?),
        expires_at=?,refresh_count=refresh_count+? WHERE id=?`, now, familyExpiry, Number(kind === "refresh"), g.id);
      return { access_token, token_type: "Bearer", expires_in, refresh_token, scope: oauthScope(!!g.offline) };
    });
    if (!tokens) return invalidGrant();
    return json(tokens);
  }

  private revoke(fields: URLSearchParams) {
    const client = this.client(fields), token = fields.get("token");
    if (!token) invalid();
    this.store.run(`DELETE FROM connector_oauth_grants WHERE client_id=? AND id IN (
      SELECT grant_id FROM connector_oauth_tokens WHERE token_hash=? AND kind IN ('access','refresh'))`, client, hash(token));
    return json({});
  }

  isToken(request: Request): boolean {
    return /^Bearer +ta_oauth_access_/i.test(request.headers.get("authorization") ?? "");
  }

  authenticate(request: Request): Promise<HostedAccess> {
    return this.access(request).catch(error => this.accessError(error));
  }

  private accessError(error: unknown): never {
    if (error instanceof ApiError && error.status < 500) invalidToken();
    throw error;
  }

  private async access(request: Request): Promise<HostedAccess> {
    const bearer = /^Bearer +(ta_oauth_access_[a-f0-9]{64})$/i.exec(request.headers.get("authorization") ?? "");
    if (!bearer || request.url !== resource) return invalidToken();
    request.headers.forEach((_, name) => { if (name.toLowerCase().startsWith("x-atlas-")) invalidToken(); });
    const digest = hash(bearer[1]);
    const initial = this.proof(digest, "access");
    const session = await this.auth.revalidate(initial.session_hash);
    if (!session) return invalidToken();
    const g = this.proof(digest, "access");
    const { actor, scopes } = this.validate(session, g);
    const now = Date.now();
    // Coarse usage timestamps avoid invalidating unrelated simultaneous reads.
    if (g.last_used_at === null || g.last_used_at <= now - minute)
      this.store.run("UPDATE connector_oauth_grants SET last_used_at=? WHERE id=?", now, g.id);
    return {
      actor, agent: g.agent, scopes, grokBot: clientName(g.redirect_uri) === grokBot.client_name,
      confirm: () => {
        try {
          const live = this.proof(digest, "access");
          if (live.id !== g.id || live.client_id !== g.client_id || live.redirect_uri !== g.redirect_uri || live.scopes_json !== g.scopes_json) invalidToken();
          this.validate(session, live, actor);
        } catch (error) { this.accessError(error); }
      },
    };
  }

  connections(s: BrowserSession): Connection[] {
    this.auth.current(s);
    const now = Date.now();
    return this.store.all(`SELECT g.id,g.redirect_uri,g.agent,g.scopes_json,g.created_at,g.last_used_at,
      MIN(g.expires_at,b.expires_at) AS expires_at FROM connector_oauth_grants g
      JOIN browser_sessions b ON g.session_hash=b.token_hash AND g.identity_key=b.identity_key
      WHERE g.identity_key=? AND g.workspace_id=? AND g.owner_id=? AND g.activated_at IS NOT NULL
        AND b.revoked_at IS NULL AND b.grant_token IS NOT NULL AND b.expires_at>? AND g.expires_at>?
      ORDER BY g.created_at DESC,g.id`, s.identity_key, s.workspace_id, s.principal_id, now, now)
      .map(({ redirect_uri, scopes_json, ...g }) => ({ ...g, client: clientName(redirect_uri)!, scopes: JSON.parse(scopes_json) }));
  }

  disconnect(s: BrowserSession, connection: string): void {
    this.auth.current(s);
    this.store.run("DELETE FROM connector_oauth_grants WHERE id=? AND identity_key=? AND workspace_id=? AND owner_id=?",
      connection, s.identity_key, s.workspace_id, s.principal_id);
  }
}
