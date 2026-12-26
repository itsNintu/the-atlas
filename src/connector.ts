import { timingSafeEqual } from "node:crypto";
import { fail, object, text } from "./errors.ts";
import { hash, now, type Actor, type Store } from "./store.ts";
import type { Memory } from "./memory.ts";
import { retireDeliveries } from "./delivery-lineage.ts";
import { providerDiagnostics } from "./provider-availability.ts";
import { serviceDigestion } from "./inference.ts";
import type { SignInStatus } from "./native-luna.ts";
import { currentResetEpoch } from "./reset-state.ts";
import { validatePartId } from "./connector-parts.ts";
import { permittedEffects } from "./event-effects.ts";

export const CONNECT_PROTOCOL = "atlas-connect-v1";

export function connectorPolicy(value: unknown, tokenHash: string) {
  const c = object(value);
  if (Object.keys(c).some(k => !["protocol","client_id","proof_hash","sharing"].includes(k)) ||
      c.protocol !== CONNECT_PROTOCOL || typeof c.client_id !== "string" ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(c.client_id) ||
      !["private","personal","personal_and_business"].includes(c.sharing) ||
      typeof c.proof_hash !== "string" || !/^[a-f0-9]{64}$/.test(c.proof_hash) || c.proof_hash === tokenHash)
    fail(400, "invalid_connector", "Invalid connector version, client, sharing policy or capture key digest");
  return { client_id: c.client_id, proof_hash: c.proof_hash, sharing: c.sharing };
}

function bound(memory: Memory, a: Actor) {
  const row = memory.store.one(`SELECT b.agent_id,c.client_id,c.sharing FROM memory_bindings b
    LEFT JOIN memory_connectors c ON c.principal_id=b.principal_id
    WHERE b.workspace_id=? AND b.principal_id=?`, a.workspace_id, a.id);
  if (!row) fail(403, "agent_binding_required", "Use an agent credential");
  const readable = memory.authorize(a, row.agent_id);
  return { ...row, readable };
}

// Metadata can disclose activity in a withdrawn scope. Constrain counts,
// individual jobs and write/replay authorization by the same policy.
export function permittedJobs(a:Actor,scopes:string[]){
  const effects=permittedEffects(scopes);
  const where=`e.principal_id=? AND (?=1 OR NOT EXISTS(SELECT 1 FROM memory_event_controls c
    WHERE c.event_pk=e.id AND c.visibility='shared'))
    AND (?=1 OR EXISTS(SELECT 1 FROM memory_event_controls c WHERE c.event_pk=e.id AND c.visibility='shared'))
    AND ${effects.where}`;
  return {where,params:[a.id,Number(scopes.includes("user:alex")),Number(scopes.some(x=>x.startsWith("agent:"))),...effects.params]};
}
export function authorizeJobWrite(memory:Memory,a:Actor,agent:string,job:string){
  const readable=memory.authorize(a,agent),writable=memory.authorize(a,agent,"write");
  const permitted=(scopes:string[])=>{
    const access=permittedJobs(a,scopes);
    return memory.store.one(`SELECT 1 FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk
      WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND ${access.where}`,job,a.workspace_id,agent,...access.params);
  };
  if(!permitted(readable))fail(404,"not_found","Current memory job not found");
  if(!readable.every(scope=>writable.includes(scope))&&!permitted(writable))
    fail(403,"memory_grant_required","Memory read/write grant required");
}

export function currentJobs(memory:Memory,a:Actor,agent_id:string,readable:string[]){
  const access=permittedJobs(a,readable);
  const rows=memory.store.all(`SELECT j.status,COUNT(*) AS n,MAX(e.accepted_at) AS last_at,MIN(j.created_at) AS oldest_at
    FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id JOIN memory_jobs j ON j.id=e.job_id
    WHERE e.workspace_id=? AND e.agent_id=? AND e.reset_epoch=? AND e.status NOT IN ('superseded','deleted','forgotten')
    AND ${access.where} GROUP BY j.status`,a.workspace_id,agent_id,currentResetEpoch(memory.store),...access.params);
  return rows;
}

export function discover(memory: Memory, a: Actor,proof?:string|null,signIn?:SignInStatus) {
  const { agent_id, client_id, sharing, readable } = bound(memory, a);
  if(proof!=null){
    const policy=memory.store.one("SELECT proof_hash FROM memory_connectors WHERE principal_id=?",a.id);
    if(!policy || !timingSafeEqual(Buffer.from(hash(proof)),Buffer.from(policy.proof_hash)))
      fail(403,"connector_denied","Invalid connector proof");
  }
  const grants: Record<string,string[]> = { read: readable, write: [], delete: [] };
  for (const action of ["write", "delete"]) {
    const scopes = memory.store.all("SELECT scope FROM memory_grants WHERE principal_id=? AND action=?",a.id,action)
      .map(row => row.scope).filter(scope => [`agent:${agent_id}`, "user:alex", "business:alex"].includes(scope));
    if (scopes.includes(`agent:${agent_id}`)) grants[action] = scopes;
  }
  const rows=currentJobs(memory,a,agent_id,readable);
  const current_jobs=Object.fromEntries(rows.map(row=>[row.status,row.n]));
  const active=["queued","running","retry"].reduce((n,k)=>n+(current_jobs[k]||0),0);
  const remote={current_jobs,active,last_accepted_at:rows.map(row=>row.last_at).sort().at(-1)??null};
  return { protocol: CONNECT_PROTOCOL, proof_verified:proof!=null, client_id, agent_id, workspace_id:a.workspace_id, principal_id:a.id,
    credential_id:a.credential_id, sharing, grants, token_budget:1200, max_content_utf16:100000,
    features:["events","jobs","recall","max_embedding_ms","native-v1","evidence-v1","graph","revision","inspect",...(client_id?["correct","forget","delivery-check"]:[])],
    capture:client_id ? "attested" : "legacy", capture_epoch:captureEpoch(memory.store,a.id),
    digestion:serviceDigestion(signIn),providers:providerDiagnostics(memory.store,Date.now(),signIn),remote };
}

export function captureEpoch(s:Store, principal:string):number {
  return s.one("SELECT epoch FROM memory_connector_epochs WHERE principal_id=?",principal)?.epoch ?? 0;
}

export function requireEpoch(s:Store,principal:string,epoch:unknown){
  if((epoch===undefined?0:epoch)!==captureEpoch(s,principal))
    fail(403,"capture_epoch_changed","Use a new request after reauthorization");
}

// An administrator can narrow or restore the enrolled policy. Changing a
// policy never confers knowledge access on the administrator.
export function replaceGrants(memory:Memory,a:Actor,b:any) {
  const s=memory.store;
  s.admin(a);
  if (Object.keys(b).some(k=>!["scope","principal_id","actions"].includes(k)) ||
      !Array.isArray(b.actions) || b.actions.length>3 || new Set(b.actions).size!==b.actions.length ||
      b.actions.some((x:any)=>!["read","write","delete"].includes(x)))
    fail(400,"invalid_request","Specify one enrolled scope and its complete action list");
  const principal=text(b.principal_id,"principal_id");
  const row=s.one(`SELECT c.sharing,b.agent_id FROM memory_bindings b JOIN memory_connectors c
    ON b.principal_id=c.principal_id WHERE b.principal_id=? AND b.workspace_id=?`,principal,a.workspace_id);
  if (!row) fail(404,"not_found","Connector not found");
  const allowed=["agent:"+row.agent_id];
  if(row.sharing!=="private")allowed.push("user:alex");
  if(row.sharing==="personal_and_business")allowed.push("business:alex");
  if(!allowed.includes(b.scope))fail(400,"invalid_request","Outside enrolled connector policy");
  const previous=s.all("SELECT action FROM memory_grants WHERE principal_id=? AND scope=?",principal,b.scope).map(x=>x.action);
  s.run("DELETE FROM memory_grants WHERE principal_id=? AND scope=?",principal,b.scope);
  for (const action of b.actions)
    s.run("INSERT INTO memory_grants VALUES(?,?,?)",principal,b.scope,action);
  if(previous.includes("read") && !b.actions.includes("read")) {
    // The agent grant is mandatory even for a shared-only recall. A quick
    // regrant must never revive a packet from before this interruption.
    retireDeliveries(memory,{principal,scope:b.scope===allowed[0]?undefined:b.scope});
  }
  // Restoring access is an explicit cutover. Stale requests, even ones from
  // offline machines with skewed clocks, cannot acquire the restored rights.
  if (b.actions.some((x:string)=>!previous.includes(x)))
    s.run(`INSERT INTO memory_connector_epochs VALUES(?,1)
      ON CONFLICT(principal_id) DO UPDATE SET epoch=epoch+1`,principal);
  if (["read","write"].some(x=>previous.includes(x)&&!b.actions.includes(x))) {
    s.run(`UPDATE memory_jobs SET status='cancelled',lease_token=NULL,lease_until=NULL,
      completed_at=?,error_code='memory_grant_required' WHERE status IN ('queued','running','retry')
      AND event_pk IN (SELECT e.id FROM memory_events e JOIN memory_event_controls c ON c.event_pk=e.id
        WHERE e.principal_id=? AND (?=1 OR c.visibility='shared'))`,now(),principal,Number(b.scope===allowed[0]));
    s.run(`UPDATE memory_events SET status='captured' WHERE principal_id=? AND status='pending'
      AND job_id IN (SELECT id FROM memory_jobs WHERE status='cancelled' AND error_code='memory_grant_required')`,principal);
  }
  return {principal_id:principal,scope:b.scope,actions:b.actions,capture_epoch:captureEpoch(s,principal)};
}

export function captureAuthority(store:Store,a:Actor,b:any,proof?:string|null) {
  const row=store.one("SELECT * FROM memory_connectors WHERE principal_id=?",a.id);
  if(!row || row.client_id !== b.client_id || !proof ||
      !timingSafeEqual(Buffer.from(hash(proof)), Buffer.from(row.proof_hash)))
    fail(403,"connector_denied","Capture requires the enrolled client and key");
  if (b.protocol!==CONNECT_PROTOCOL) fail(400,"invalid_connector","Unsupported capture protocol");
  requireEpoch(store,a.id,b.capture_epoch);
  return row;
}

// The bearer is sufficient for explicit reads. Only the enrolled host can attest
// a turn. Never accept a role, display label, sender name or raw metadata here.
export function connectorEvent(store: Store, a: Actor, b: any, proof?: string | null) {
  if (!store.one("SELECT 1 FROM memory_connectors WHERE principal_id=?",a.id)) {
    if (b.protocol !== undefined || proof) fail(403,"connector_required","Enroll this credential for host capture");
    return b;
  }
  const row=captureAuthority(store,a,b,proof);
  const fields = ["protocol","capture_epoch","context_id","agent_id","client_id","event_id","thread_id","producer","peer_id",
    "operation","content","occurred_at","observed_at","revision","visibility"];
  if (Object.keys(b).some(k => !fields.includes(k)) ||
      !["owner_input","assistant_reply","peer_message"].includes(b.producer) ||
      (b.context_id!==undefined && (b.producer!=="assistant_reply" || typeof b.context_id!=="string" ||
        !/^recall_[a-f0-9-]{36}$/.test(b.context_id))) ||
      (b.producer==="peer_message" ? typeof b.peer_id!=="string" || !/^[a-f0-9]{64}$/.test(b.peer_id) : b.peer_id!==undefined) ||
      (b.visibility!==undefined && !["private","shared"].includes(b.visibility)) ||
      (b.operation==="delete" && b.content!==undefined && b.content!==""))
    fail(400,"invalid_event","Expected one typed communication or a payload-free deletion");
  const role=b.producer==="owner_input"?"user":b.producer==="assistant_reply"?"assistant":"inter_agent";
  const author_id=role==="user"?"alex":role==="assistant"?"agent:"+b.agent_id:"peer:"+b.peer_id;
  const event_id=text(b.event_id,"event_id",256);
  validatePartId(event_id);
  if (![event_id,text(b.thread_id,"thread_id",256)].every(x=>/^[a-zA-Z0-9_.:-]+$/.test(x)))
    fail(400,"invalid_event","Use opaque event and thread identifiers");
  const root="connect:"+hash(JSON.stringify([a.id,b.client_id,event_id]));
  return { ...b, role, author_id, evidence_root_ids:[root], metadata:{
    source:CONNECT_PROTOCOL, producer:b.producer,
    visibility:role==="user" && row.sharing!=="private" && b.visibility==="shared" ? "shared" : "private",
  }};
}

export function jobState(memory:Memory, a:Actor, jobId:string) {
  const { agent_id,readable }=bound(memory,a);
  const access=permittedJobs(a,readable);
  const job=memory.store.one(`SELECT j.id AS job_id,j.status,j.error_code,j.attempts,j.completed_at,j.created_at,
    e.event_id,e.client_id,e.revision,e.id AS event_pk,e.job_id AS latest_job,h.event_pk AS head,e.status AS source_status
    FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk
    JOIN memory_heads h ON h.workspace_id=e.workspace_id AND h.client_id=e.client_id AND h.event_id=e.event_id
    WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND j.reset_epoch=? AND ${access.where}`,
    jobId,a.workspace_id,agent_id,currentResetEpoch(memory.store),...access.params);
  if (!job) fail(404,"not_found","Memory job not found");
  const {event_pk,latest_job,head,source_status,...safe}=job;
  const current=event_pk===head && latest_job===jobId && !["deleted","forgotten","superseded"].includes(source_status);
  const learned=current ? memory.store.all(`SELECT m.* FROM memory_supports s
    JOIN memories m ON m.id=s.memory_id WHERE s.event_pk=? AND m.workspace_id=?
    AND m.scope IN (${readable.map(()=>"?").join(",")})`,event_pk,a.workspace_id,...readable)
    .filter(m=>memory.support(m).some(s=>s.job_id===jobId)).length : 0;
  return {...safe,current,learned};
}
