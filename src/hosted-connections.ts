import { randomBytes } from "node:crypto";
import { boundedBody, browserViewContext, requireBrowserView, type BrowserAuth, type BrowserSession } from "./browser-auth.ts";
import type { ConnectorOAuth } from "./connector-oauth.ts";
import { ownerPresentation } from "./companion-provenance.ts";
import { isGuestSubject } from "./companion-contract.ts";
import { jobState } from "./connector.ts";
import { fail, integer, object, text } from "./errors.ts";
import { redact, serviceDigestion } from "./inference.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { ownerClaims } from "./memory-graph.ts";
import type { Memory } from "./memory.ts";
import { notebookAccess, personalSponsor } from "./notebook-schema.ts";
import { providerDiagnostics } from "./provider-availability.ts";
import { currentResetEpoch } from "./reset-state.ts";
import { hash, id, now, type Actor } from "./store.ts";

const origin = "https://atlas.creator.gg", path = "/auth/connections", client = "atlas-notebook";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const pageSize = 20;
const privateScope = (agent: string) => "agent:" + agent;
type Notebook = { actor: Actor; agent: string; sharing: "private" | "personal"; scopes: string[] };
function exact(b: Record<string, unknown>, ...fields: string[]) {
  if (Object.keys(b).length !== fields.length || fields.some(k => !Object.hasOwn(b, k)))
    fail(400, "invalid_request", "Unexpected or missing request field");
}
function messageId(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) fail(400, "invalid_request", "A message ID is required");
  return value;
}
function changed(): never {
  fail(409, "event_revision_conflict", "This message has changed or was withdrawn. Refresh before editing.");
}

export class HostedConnections {
  constructor(private memory: Memory, private auth: BrowserAuth, private oauth: ConnectorOAuth) {}
  private get store() { return this.memory.store; }

  async route(req: Request) {
    const url = new URL(req.url), action = url.pathname.slice(path.length), post = req.method === "POST";
    const site = req.headers.get("sec-fetch-site");
    if (url.origin !== origin || req.headers.has("authorization") ||
        ((post || req.headers.has("origin")) && req.headers.get("origin") !== origin) ||
        (site !== null && site !== "same-origin"))
      fail(403, "invalid_origin", "Use the Atlas site and a signed-in browser");
    if (post ? !["/enable","/save","/withdraw","/retry","/disconnect"].includes(action)
             : req.method !== "GET" || !["", "/source"].includes(action))
      fail(404, "not_found", "Route not found");
    const p = url.searchParams;
    let b: Record<string, any> = {};
    if (post) {
      if (url.search) fail(400, "invalid_request", "Unexpected query");
      if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? ""))
        fail(415, "unsupported_media_type", "Send JSON");
      const body = await boundedBody(req, 26_000);
      try { b = object(JSON.parse(body)); } catch { fail(400, "invalid_json", "Expected a JSON object"); }
    } else if (action === "/source") {
      if (p.size !== 2 || !p.has("agent") || !p.has("id")) fail(400,"invalid_request","Select one memory and agent");
    } else if (p.size && (p.size !== 1 || !p.has("before"))) fail(400, "invalid_request", "Unexpected query");
    const session = await this.auth.session(req);
    if (!session) {
      if (!post && !action) return Response.json({authenticated:false}, {headers});
      fail(401, "unauthorized", "Sign in to Atlas");
    }
    // Re-check after the body and the live Creator identity have resolved.
    // Another tab may have switched accounts since this draft was started.
    if (post || req.headers.has("x-atlas-view-context")) requireBrowserView(req, session.token_hash);
    if (post) {
      this.store.transaction(() => {
        this.auth.current(session);
        if (action === "/disconnect") {
          exact(b, "id");
          this.oauth.disconnect(session, text(b.id, "id", 128));
        } else if (action === "/enable") {
          exact(b, "sharing");
          this.enable(session, b.sharing);
        } else {
          exact(b, "id", "revision", ...(action === "/save" ? ["text"] : []));
          const book = this.notebook(session);
          if (!book) fail(403, "notebook_required", "Enable your notebook first");
          this.change(book, action, b);
        }
      });
      return Response.json({ok:true}, {headers});
    }
    // Resolve any per-session browser credential before taking the read stamp.
    const actor = action ? this.auth.actor(session, p.get("agent")) : undefined;
    const stamp = this.store.readStamp();
    const result = actor ? this.source(actor, p.get("agent")!, text(p.get("id"), "id", 128))
      : this.overview(session, p.has("before") ? messageId(p.get("before")) : undefined);
    const response = Response.json(result, {headers});
    this.auth.current(session);
    if (actor) this.store.active(actor);
    if (this.store.readStamp() !== stamp)
      fail(409, "memory_source_changed", "Access or evidence changed. Refresh the page.", true);
    return response;
  }

  private source(actor: Actor, agent: string, memoryId: string) {
    const scopes = this.memory.authorize(actor, agent);
    const claim = ownerClaims(this.memory, actor, agent, scopes, { id:memoryId }, 1)[0];
    if (!claim || isGuestSubject(claim.subject)) fail(404,"not_found","This memory is no longer available");
    const subject = ownerPresentation("",false)(claim) ?? claim.subject;
    return {
      id: claim.id, agent, subject: redact(subject), predicate: redact(claim.predicate), object: redact(claim.object),
      scope: claim.scope, recorded_at: claim.recorded_from, valid_from: claim.valid_from,
      sources: claim.supports.slice(0,20).map(({role,occurred_at}:any)=>({role,occurred_at})),
    };
  }

  private overview(session: BrowserSession, before?: string) {
    const agents = this.auth.agents(session).map(({agent_id, name, principal_id}) => ({
      agent_id, name, scopes: this.store.all("SELECT scope FROM memory_grants WHERE principal_id=? AND action='read' ORDER BY scope", principal_id)
        .map(g=>g.scope).filter(scope=>[privateScope(agent_id),"user:alex","business:alex"].includes(scope)),
    }));
    const book = this.notebook(session);
    const providers = providerDiagnostics(this.store);
    return {
      authenticated:true, view_context:browserViewContext(session.token_hash), workspace:JSON.parse(session.identity_json).workspace_name,
      agents, connections:this.oauth.connections(session),
      worker: serviceDigestion() !== "configured" ? "unavailable" :
        Object.values(providers).every(x=>x.state==="available") ? "ready" : "delayed",
      can_share: !!personalSponsor(this.store,session.identity_key,session.workspace_id),
      notebook: book ? { agent:book.agent, sharing:book.sharing, ...this.entries(book, before) } : null,
    };
  }

  // Called in the issuer's nonce-checked transaction, separately from approval.
  canStartPrivate(s: BrowserSession) {
    this.auth.current(s);
    return !!this.store.one(`SELECT 1 FROM browser_accounts a
      WHERE a.identity_key=? AND a.explicit_binding=0
      AND EXISTS (SELECT 1 FROM browser_agent_access WHERE identity_key=a.identity_key AND principal_id=a.principal_id)
      AND NOT EXISTS (SELECT 1 FROM memory_bindings WHERE principal_id=a.principal_id)
      AND NOT EXISTS (SELECT 1 FROM memory_grants WHERE principal_id=a.principal_id)
      AND NOT EXISTS (SELECT 1 FROM grants WHERE principal_id=a.principal_id)
      AND NOT EXISTS (SELECT 1 FROM hosted_notebooks WHERE identity_key=a.identity_key)
      AND NOT EXISTS (SELECT 1 FROM browser_agent_access WHERE identity_key=a.identity_key
        AND principal_id<>a.principal_id)`, s.identity_key);
  }

  startPrivate(s: BrowserSession) {
    if (!this.canStartPrivate(s)) fail(403,"binding_conflict","Refresh your available spaces");
    this.enable(s, "private", "POST /oauth/consent");
  }

  private enable(session: BrowserSession, sharing: unknown, route = "POST /auth/connections/enable") {
    if (sharing !== "private" && sharing !== "personal") fail(400,"invalid_request","Select a notebook audience");
    const db = this.store, {identity_key:key, workspace_id:workspace} = session;
    const existing = db.one("SELECT sharing FROM hosted_notebooks WHERE identity_key=?",key);
    if (existing) {
      if (this.notebook(session)?.sharing === sharing) return;
      fail(409,"binding_conflict","Notebook access has changed. Existing messages cannot be moved to another audience.");
    }
    const sponsor = sharing === "personal" ? personalSponsor(db,key,workspace) : null;
    if (sharing === "personal" && !sponsor)
      fail(403,"memory_grant_required","Personal sharing requires an agent with full personal access");
    // Neither an agent ID nor a credential can be supplied by the browser.
    // Discard the preimage. A logout must not strand already accepted jobs.
    const agent = "notebook-"+randomBytes(12).toString("hex");
    const principal = id("prn"), credential = id("notebook_key"), at = now();
    db.run("INSERT INTO principals VALUES (?,?,?,?,0,?)",principal,workspace,"My notebook","agent",at);
    db.run("INSERT INTO credentials VALUES (?,?,?,?,NULL)",credential,principal,hash(randomBytes(32).toString("hex")),at);
    db.run("INSERT INTO memory_bindings VALUES (?,?,?,?)",principal,workspace,agent,at);
    const scopes = [privateScope(agent)];
    if (sharing === "personal") scopes.push("user:alex");
    for (const scope of scopes) for (const action of ["read","write","delete"])
      db.run("INSERT INTO memory_grants VALUES (?,?,?)",principal,scope,action);
    db.run(`INSERT INTO hosted_notebooks
      (identity_key,workspace_id,principal_id,credential_id,sharing,created_at,sponsor_id)
      VALUES (?,?,?,?,?,?,?)`,key,workspace,principal,credential,sharing,at,sponsor);
    db.run("INSERT INTO browser_agent_access VALUES (?,?)",key,principal);
    db.audit(this.notebook(session)!.actor,id("req"),route,principal);
  }

  private notebook(s: BrowserSession): Notebook | null {
    this.auth.current(s);
    const row = this.store.one(`SELECT p.id,p.workspace_id,p.name,p.kind,p.is_admin,n.credential_id,n.sharing,b.agent_id
      FROM hosted_notebooks n JOIN principals p ON p.id=n.principal_id AND p.workspace_id=n.workspace_id
      JOIN memory_bindings b ON b.principal_id=p.id AND b.workspace_id=p.workspace_id
      WHERE n.identity_key=? AND n.workspace_id=? AND p.kind='agent' AND p.is_admin=0`,s.identity_key,s.workspace_id);
    if (!row || !notebookAccess(this.store,row.id)) return null;
    const {sharing, agent_id:agent, ...actor} = row;
    const scopes = this.memory.authorize(actor,agent);
    if (sharing === "personal" && !scopes.includes("user:alex")) fail(403,"memory_grant_required","Personal read access required");
    return {actor, agent, sharing, scopes};
  }

  private head(book: Notebook, key: string) {
    return this.store.one(`SELECT e.* FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
      WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=? AND e.principal_id=? AND e.agent_id=?
        AND e.role='user' AND e.author_id='alex'`,book.actor.workspace_id,client,book.agent+":"+key,book.actor.id,book.agent);
  }

  private entries(book: Notebook, before?: string) {
    const db = this.store, epoch = currentResetEpoch(db), {actor, agent} = book;
    const cursor = before ? this.head(book,before) : null;
    if (before && (!cursor || cursor.reset_epoch !== epoch || cursor.operation !== "upsert" ||
        !this.memory.visibleEvent(cursor,agent,book.scopes))) changed();
    const rows = db.all(`SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
      WHERE e.principal_id=? AND e.agent_id=? AND e.workspace_id=? AND e.client_id='atlas-notebook'
        AND e.role='user' AND e.author_id='alex' AND e.reset_epoch=? AND e.operation='upsert'
        AND e.status NOT IN ('superseded','deleted','forgotten')
        ${cursor ? "AND (e.accepted_at,e.event_id)<(?,?)" : ""}
      ORDER BY e.accepted_at DESC,e.event_id DESC LIMIT ?`,actor.id,agent,actor.workspace_id,epoch,
      ...(cursor ? [cursor.accepted_at,cursor.event_id] : []),pageSize+1);
    const entries = rows.slice(0,pageSize).map(e=>{
      if (!this.memory.visibleEvent(e,agent,book.scopes)) fail(403,"memory_grant_required","Message access has changed");
      const job = jobState(this.memory,actor,e.job_id);
      if (!job.current) changed();
      return {id:e.event_id.slice(agent.length+1),text:e.content ?? "",expired:e.content===null,
        revision:e.revision,created_at:e.occurred_at,updated_at:e.accepted_at,
        status:job.status === "cancelled" ? "failed" : job.status,learned:job.learned};
    });
    return {entries,next_cursor:rows.length>pageSize ? entries.at(-1)!.id : null};
  }

  private change(book: Notebook, action: string, b: Record<string,any>) {
    const {actor, agent, sharing, scopes} = book, key = messageId(b.id);
    const saving = action === "/save", withdrawing = action === "/withdraw";
    const revision = integer(b.revision,"revision",1,2147483646);
    const writable = this.memory.authorize(actor,agent,withdrawing ? "delete" : "write");
    if (sharing === "personal" && !writable.includes("user:alex")) fail(403,"memory_grant_required","Personal access required");
    const old = this.head(book,key);
    if (old && (old.reset_epoch !== currentResetEpoch(this.store) || old.status==="forgotten" ||
        !this.memory.visibleEvent(old,agent,scopes))) changed();
    if (withdrawing && old?.operation === "delete" && old.revision === revision+1) return;
    if (old?.operation === "delete") changed();
    const content = saving ? messageText(b.text) : "";
    if (saving && old?.revision === revision && old.content === content) return;
    if (saving ? revision !== (old?.revision ?? 0)+1 : revision !== old?.revision) changed();
    // Never rate-limit withdrawal. A retry is also provider-bound work.
    if (!withdrawing) {
      const time = Date.now();
      const {window_start,submissions} = this.store.one("SELECT window_start,submissions FROM hosted_notebooks WHERE principal_id=?",actor.id);
      const reset = time-window_start >= 60_000;
      if (!reset && submissions >= 30) fail(429,"rate_limited","Wait a minute and try again",true);
      this.store.run("UPDATE hosted_notebooks SET window_start=?,submissions=? WHERE principal_id=?",
        reset ? time : window_start,reset ? 1 : submissions+1,actor.id);
    }
    if (action === "/retry") {
      if (old.content === null) fail(409,"job_not_retryable","Replace the expired message to process it again");
      this.memory.retry(actor,agent,old.job_id);
      this.store.audit(actor,id("req"),"POST /auth/connections/retry",old.job_id);
      return;
    }
    const at = now();
    const event = {
      client_id:client,agent_id:agent,event_id:agent+":"+key,thread_id:"notebook:"+key,
      role:"user",author_id:"alex",revision:withdrawing ? revision+1 : revision,
      operation:withdrawing ? "delete" : "upsert",occurred_at:old?.occurred_at ?? at,observed_at:at,content,
      metadata:{source:client,visibility:sharing === "personal" ? "shared" : "private"},
    };
    const result = this.memory.recordEvent(actor,event,"note:"+key+":"+event.revision,id("req"),undefined,"notebook");
    if (result.status !== "accepted" || saving && !result.job_id) changed();
  }
}

// A pasted transcript is not one newly authored message. Examine structural
// message fields only. Prose discussing a tool or completed task stays valid.
function structuredMessage(data: unknown) {
  const queue = [data];
  while (queue.length) {
    const record = queue.pop();
    if (!record || typeof record !== "object") continue;
    if (Array.isArray(record)) { queue.push(...record); continue; }
    const value = record as Record<string,unknown>;
    if (typeof value.role === "string" && ("content" in value || "text" in value || "message" in value)) return true;
    if (automaticStatusNotification({role:"user",metadata:value}) ||
        automaticStatusNotification({role:"user",metadata:value.metadata,metadata_json:value.metadata_json})) return true;
    for (const field of ["messages","message","content","parts","output","event","events","payload","blocks"])
      if (typeof value[field] === "object") queue.push(value[field]);
  }
  return false;
}

function messageText(input: unknown) {
  const raw = text(input,"text",4000).trim();
  if (/[\0\ud800-\udfff]/u.test(raw)) fail(400,"invalid_request","Invalid message characters");
  const content = redact(raw).replace(/\b(?:caticket|cat)_[A-Za-z0-9_-]{32,}/g,"[REDACTED_CREDENTIAL]");
  for (const value of new Set([raw,content])) {
    let parsed: unknown = null;
    if (/^[\[{]/.test(value)) try { parsed = JSON.parse(value); }
    catch {
      const lines = value.split(/\r?\n/).filter(line=>line.trim());
      if (lines.length > 1) try { parsed = lines.map(line=>JSON.parse(line)); } catch { /* ordinary prose */ }
    }
    if (automaticStatusNotification({role:"user",content:value}) || structuredMessage(parsed))
      fail(400,"automatic_status_notification","Only personal messages can be added to your notebook");
  }
  return content;
}
