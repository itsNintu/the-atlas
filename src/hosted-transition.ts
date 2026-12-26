// Temporary, permission-reducing transition of existing hosted machine keys.
// No administrator, operations token, browser credential or ambient fallback.
// Commit requires two independent approvals for this exact one-use request.
import { boundedBody } from "./browser-auth.ts";
import { connectorPolicy } from "./connector.ts";
import { authorizeUpgrade } from "./connector-upgrade.ts";
import { retireDeliveries } from "./delivery-lineage.ts";
import { ApiError, fail, object, text } from "./errors.ts";
import type { Memory } from "./memory.ts";
import { currentResetEpoch } from "./reset-state.ts";
import { canonical, hash, id, now } from "./store.ts";

const base = "https://atlas.creator.gg/v1/memory/connector/transition/";
const lifetime = 30 * 60_000;
const hex = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

function approved(raw: string | undefined, digest: string, expires: number) {
  if (!raw || typeof raw !== "string" || raw.length > 2048) return false;
  try {
    const a = object(JSON.parse(raw)), at = Date.now();
    return Object.keys(a).sort().join(",") === "digests,expires_at" &&
      Number.isSafeInteger(a.expires_at) && a.expires_at > at && a.expires_at <= expires && expires <= at + lifetime &&
      Array.isArray(a.digests) && a.digests.length <= 13 && a.digests.every(hex) &&
      new Set(a.digests).size === a.digests.length && a.digests.includes(digest);
  } catch { return false; }
}

function transition(memory: Memory, bearer: string, body: Record<string,any>, prepare: boolean,
  approval: string | undefined, key: string, requestId: string) {
  const s = memory.store;
  const actor = s.authenticate(bearer);
  const authorize = () => authorizeUpgrade(s, actor, body, true);
  authorize();
  const {id: principal, workspace_id, credential_id: previous_credential} = actor;
  if (Object.keys(body).sort().join(",") !== "agent_id,connector,credential_id,principal_id,token_hash" ||
      !hex(body.token_hash)) fail(400,"invalid_connector","Supply only the exact binding and new key digests");
  const client = connectorPolicy(body.connector,body.token_hash);
  if (!["hermes","claude-code"].includes(client.client_id) || !["private","personal"].includes(client.sharing))
    fail(400,"invalid_connector","Select an eligible host with narrower sharing");
  const agent_id = text(body.agent_id,"agent_id",64);
  const keys = s.all(`SELECT id FROM credentials c WHERE principal_id=? AND revoked_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM browser_credentials b WHERE b.credential_id=c.id) LIMIT 2`,principal);
  if (keys.length !== 1 || keys[0].id !== previous_credential ||
      !s.one("SELECT 1 FROM memory_bindings WHERE principal_id=? AND workspace_id=? AND agent_id=?",principal,workspace_id,agent_id) ||
      s.one("SELECT 1 FROM memory_connectors WHERE principal_id=?",principal) ||
      s.one("SELECT 1 FROM grants WHERE principal_id=?",principal))
    fail(409,"binding_conflict","Expected a unique legacy agent key and binding without space grants");
  const grants = s.all("SELECT scope,action FROM memory_grants WHERE principal_id=? ORDER BY scope,action",principal);
  const expected = ["agent:"+agent_id,"business:alex","user:alex"]
    .flatMap(scope=>["delete","read","write"].map(action=>({scope,action})));
  if (canonical(grants) !== canonical(expected))
    fail(409,"binding_conflict","Legacy grants changed or are ineligible");
  if (s.one("SELECT 1 FROM credentials WHERE token_hash IN (?,?)",body.token_hash,client.proof_hash) ||
      s.one("SELECT 1 FROM memory_connectors WHERE proof_hash IN (?,?)",body.token_hash,client.proof_hash))
    fail(409,"binding_conflict","Use fresh key digests");
  if (s.one(`SELECT 1 FROM memory_events e JOIN memory_jobs j ON j.event_pk=e.id
    WHERE e.principal_id=? AND j.status IN ('queued','running','retry') LIMIT 1`,principal))
    fail(409,"pending_work","Wait for this agent's jobs to finish");
  const removed = client.sharing === "private" ? ["business:alex","user:alex"] : ["business:alex"];
  // Retiring ordinary packets is safe. A linked reply would withdraw original
  // evidence, which is outside the authority of this transition.
  for (const scope of removed) if (s.one(`SELECT 1 FROM memory_delivery_links d JOIN memory_reply_receipts r USING(recall_id)
    WHERE d.principal_id=? AND d.scope=? LIMIT 1`,principal,scope))
    fail(409,"binding_conflict","An existing delivery has dependent replies");

  const digest = (expires_at: number) => hash(canonical({purpose:base,workspace_id,old_key:hash(bearer),
    body,grants,epoch:currentResetEpoch(s),expires_at}));
  const ticket = s.one("SELECT digest,expires_at FROM memory_connector_upgrades WHERE principal_id=? AND expires_at>?",principal,Date.now());
  const operation = "POST /v1/memory/connector/transition/" + (prepare ? "prepare" : "commit");
  if (prepare) {
    if (ticket && ticket.digest !== "hosted:"+digest(ticket.expires_at))
      fail(409,"binding_conflict","An unrelated approval is still pending");
    // Keep the approval digest out of long-lived idempotency and audit rows.
    const receipt = s.write(actor,key,operation,body,requestId,authorize,()=>{
      const expires_at = ticket?.expires_at ?? Date.now()+lifetime;
      s.run("INSERT OR REPLACE INTO memory_connector_upgrades VALUES(?,?,?)",principal,"hosted:"+digest(expires_at),expires_at);
      return {id:principal,expires_at};
    });
    if (receipt.idempotent_replay && (!ticket || ticket.expires_at !== receipt.expires_at))
      fail(409,"upgrade_unconfirmed","Prepare a fresh request");
    return {...receipt,digest:digest(receipt.expires_at)};
  }
  if (!ticket || ticket.digest !== "hosted:"+digest(ticket.expires_at))
    fail(409,"upgrade_unconfirmed","Matching machine approval required");
  if (!approved(approval,digest(ticket.expires_at),ticket.expires_at))
    fail(403,"connector_denied","Current deployment approval required");
  return s.write(actor,key,operation,body,requestId,authorize,()=>{
    for (const scope of removed) {
      s.run("DELETE FROM memory_grants WHERE principal_id=? AND scope=?",principal,scope);
      retireDeliveries(memory,{principal,scope});
    }
    const at = now(), credential_id = id("key");
    s.run("INSERT INTO credentials VALUES (?,?,?,?,NULL)",credential_id,principal,body.token_hash,at);
    s.run("INSERT INTO memory_connectors VALUES(?,?,?,?,?)",principal,client.client_id,client.proof_hash,client.sharing,at);
    s.run("UPDATE credentials SET revoked_at=? WHERE id=? AND principal_id=?",at,previous_credential,principal);
    s.run("DELETE FROM memory_connector_upgrades WHERE principal_id=?",principal);
    return {id:principal,principal_id:principal,workspace_id,credential_id,previous_credential,
      agent_id,client_id:client.client_id,sharing:client.sharing};
  });
}

export async function hostedTransition(memory: Memory, req: Request, approval: string | undefined): Promise<Response> {
  const request_id = id("req"), api_version = "v1";
  try {
    const prepare = req.url === base+"prepare";
    if (req.method !== "POST" || (!prepare && req.url !== base+"commit")) fail(404,"not_found","Route not found");
    const h = req.headers;
    const bearer = /^Bearer ([A-Za-z0-9._~+\/-]{16,256}={0,2})$/.exec(h.get("authorization") ?? "")?.[1];
    h.forEach((_,k)=>{
      if (k.startsWith("x-atlas-") || ["cookie","origin","proxy-authorization","x-api-key"].includes(k))
        fail(401,"unauthorized","Use only the original machine bearer");
    });
    if (!bearer) fail(401,"unauthorized","Use only the original machine bearer");
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get("content-type") ?? ""))
      fail(415,"unsupported_media_type","Send JSON");
    const key = text(h.get("idempotency-key"),"Idempotency-Key",200);
    const raw = await boundedBody(req,4096);
    let body;
    try { body = object(JSON.parse(raw)); }
    catch { fail(400,"invalid_json","Expected a JSON object"); }
    const data = memory.store.transaction(()=>transition(memory,bearer,body,prepare,approval,key,request_id));
    return Response.json({api_version,request_id,data},{headers});
  } catch (e) {
    const error = e instanceof ApiError ? e : new ApiError(500,"internal_error","Transition failed");
    const {code,message,retryable,details,status} = error;
    return Response.json({api_version,request_id,error:{code,message,retryable,details}},{status,headers});
  }
}
