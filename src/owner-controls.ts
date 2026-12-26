// Attended, compare-and-swap controls. The preview and mutation are computed
// against the same scoped graph. Raw event text never crosses a graph boundary.
import { withdrawSource } from "./delivery-lineage.ts";
import { captureAuthority } from "./connector.ts";
import { sourceParts } from "./connector-parts.ts";
import { effectScopes } from "./event-effects.ts";
import { fail, text, timestamp } from "./errors.ts";
import { redact, type Decision } from "./inference.ts";
import { MemoryWorker, type Memory } from "./memory.ts";
import { activeChanges } from "./memory-truth.ts";
import { canonical, hash, id, now, type Actor, type Store } from "./store.ts";

const controls=["agent_id","memory_id","scope","expected_sha256","client_id","protocol","capture_epoch"];
const known=(b:any,fields:string[])=>{
  if(Object.keys(b).some(k=>!fields.includes(k)))fail(400,"invalid_request","Unknown control field");
};
const claim=(m:any)=>({memory_id:m.id,scope:m.scope,subject:m.subject,predicate:m.predicate,object:m.object,
  kind:m.kind,version:m.version,confidence:m.confidence,valid_from:m.valid_from,valid_to:m.valid_to,recorded_from:m.recorded_from});

// Before Connect, both maintained producers used <native ID>:part:N with
// one common root. Pair only the original principal's exact message, even
// after retention has removed its metadata. A shared root alone is not
// evidence that two independently authored messages are the same source.
function legacyFamily(s:Store,a:Actor,e:any,root:string) {
  if(e.principal_id!==a.id || e.visibility==="excluded" || root.startsWith("connect:"))return;
  const prefix=root+":part:";
  if(!e.event_id.startsWith(prefix))return [e];
  const rows=s.all(`SELECT e.id,e.principal_id,e.agent_id,e.client_id,e.event_id,e.revision,e.role,e.job_id,e.status,
    e.occurred_at,e.author_id,e.thread_id,e.roots_json,c.visibility FROM memory_heads h
    JOIN memory_events e ON e.id=h.event_pk LEFT JOIN memory_event_controls c ON c.event_pk=e.id
    WHERE h.workspace_id=? AND h.client_id=? AND h.event_id>=? AND h.event_id<?
      AND e.operation='upsert' AND e.status<>'forgotten' LIMIT 65`,a.workspace_id,e.client_id,prefix+"0",prefix+":");
  if(!rows.length || rows.length>64 || !rows.some(x=>x.id===e.id) ||
     rows.some(x=>! /^(0|[1-9]\d{0,9})$/.test(x.event_id.slice(prefix.length)) ||
       ["principal_id","agent_id","role","author_id","thread_id","occurred_at","roots_json","visibility"].some(k=>x[k]!==e[k])))return;
  return rows;
}

function legacyIsolated(s:Store,a:Actor,legacy:Map<string,string>){
  if(!legacy.size)return true;
  const ids=JSON.stringify([...legacy.keys()]),roots=JSON.stringify([...new Set(legacy.values())]);
  // removeEvidence follows the owned roots, including superseded history.
  // Refuse any dependent logical source outside the exact review.
  if(s.one(`SELECT 1 FROM json_each(?) r LEFT JOIN memory_roots o
    ON o.workspace_id=? AND o.root_id=r.value WHERE o.forgotten_at IS NOT NULL OR o.owner_event_pk IS NULL
    OR o.owner_event_pk NOT IN (SELECT value FROM json_each(?)) LIMIT 1`,roots,a.workspace_id,ids))return false;
  return !s.one(`SELECT 1 FROM memory_events e WHERE e.workspace_id=? AND e.status NOT IN ('deleted','forgotten')
    AND EXISTS(SELECT 1 FROM json_each(e.roots_json) WHERE value IN (SELECT value FROM json_each(?)))
    AND NOT EXISTS(SELECT 1 FROM memory_heads h WHERE h.workspace_id=e.workspace_id AND h.client_id=e.client_id
      AND h.event_id=e.event_id AND h.event_pk IN (SELECT value FROM json_each(?))) LIMIT 1`,a.workspace_id,roots,ids);
}

// Withdrawing only the newest correction could resurrect a previous value.
// Walk the replacement chain in both directions. Bound the review and refuse
// sources with unreviewed effects or effects outside this single scope.
function withdrawal(memory:Memory,a:Actor,m:any) {
  const s=memory.store;
  const claims=new Set<string>([m.id]),sources=new Map<string,any>(),siblings=new Set<string>(),children=new Set<string>();
  const edges=new Map<string,any>();
  const legacy=new Map<string,string>();
  for(const key of claims) {
    if(claims.size>64)return null;
    const links=s.all(`SELECT id,target_id,replacement_id,type FROM memory_changes
      WHERE (target_id=? OR replacement_id=?) AND type IN ('correction','retraction','state_change','superseded','restored') LIMIT 257`,key,key);
    if(links.length>256)return null;
    for(const edge of links) {
      edges.set(edge.id,edge);
      claims.add(edge.target_id);
      if(edge.replacement_id)claims.add(edge.replacement_id);
    }
    const events=s.all(`SELECT e.id,e.client_id,e.event_id,e.revision,e.agent_id,e.role,e.job_id,e.status,c.visibility,e.principal_id,
      e.author_id,e.occurred_at,e.thread_id,e.roots_json
      FROM memory_supports x JOIN memory_events e ON e.id=x.event_pk
      JOIN memory_heads h ON h.event_pk=e.id LEFT JOIN memory_event_controls c ON c.event_pk=e.id
      WHERE x.memory_id=? AND e.workspace_id=? ORDER BY e.id LIMIT 65`,key,m.workspace_id);
    if(!events.length||events.length>64)return null;
    for(const e of events){
      if(sources.has(e.id))continue;
      const roots=JSON.parse(e.roots_json);
      if(!Array.isArray(roots)||roots.length!==1||typeof roots[0]!=="string")return null;
      const modern=roots[0]==="connect:"+hash(JSON.stringify([e.principal_id,e.client_id,e.event_id]));
      const family=modern?[e,...sourceParts(s,m.workspace_id,e.client_id,e.event_id,e.principal_id)]:legacyFamily(s,a,e,roots[0]);
      if(!family)return null;
      for(const source of family){
        if((modern||source.visibility!=null)&&source.visibility!==(m.scope.startsWith("agent:")?"private":"shared") ||
            (m.scope.startsWith("agent:") && m.scope!=="agent:"+source.agent_id) ||
            !["processed","captured","superseded"].includes(source.status))return null;
        if(!modern)legacy.set(source.id,roots[0]);
        sources.set(source.id,source);
        if(sources.size>64)return null;
      }
    }
  }
  if(!legacyIsolated(s,a,legacy))return null;
  for(const e of sources.values()){
    if(effectScopes(s,e.id).some(scope=>scope!==m.scope))return null;
    const rows=s.all(`SELECT memory_id AS id FROM memory_supports WHERE event_pk=?
      UNION SELECT target_id FROM memory_changes WHERE event_pk=? LIMIT 65`,e.id,e.id);
    if(rows.length>64)return null;
    for(const row of rows)if(!claims.has(row.id))siblings.add(row.id);
  }
  const affected=new Set([...claims,...siblings]),summary=[];
  for(const key of affected){
    if(affected.size>64)return null;
    const row=s.one("SELECT * FROM memories WHERE workspace_id=? AND scope=? AND id=?",m.workspace_id,m.scope,key);
    if(!row || !memory.support(row).length || s.one("SELECT 1 FROM memory_admission_demotions WHERE memory_id=?",key))return null;
    const deps=s.all("SELECT child_id FROM memory_lineage WHERE parent_id=? LIMIT 65",key);
    for(const dep of deps){children.add(dep.child_id);affected.add(dep.child_id)}
    summary.push({...claim(row),relation:claims.has(key)?"history":children.has(key)?"derived":"same_source"});
  }
  const sorted=[...sources.values()].sort((a,b)=>a.id.localeCompare(b.id));
  return {events:sorted,edges:[...edges.keys()].sort(),
    review:{sources:sorted.length,legacy_sources:legacy.size,claims:summary.sort((a,b)=>a.memory_id.localeCompare(b.memory_id))}};
}

function preview(memory:Memory,a:Actor,b:any){
  const scopes=memory.authorize(a,b.agent_id);
  const s=memory.store;
  const m=s.one("SELECT * FROM memories WHERE id=? AND workspace_id=?",text(b.memory_id,"memory_id",128),a.workspace_id);
  if(!m||!scopes.includes(m.scope))
    fail(404,"not_found","No visible memory");
  const at=now();
  const supports=memory.support(m,at);
  if(!supports.length)fail(404,"not_found","No visible memory");
  const effective=memory.effective(m,at,at);
  const changes=activeChanges(s,m.id,at).map(({type,recorded_at,effective_at,replacement_id})=>
    ({type,recorded_at,effective_at,replacement_id}));
  const parents=s.all("SELECT parent_id,parent_version FROM memory_lineage WHERE child_id=?",m.id);
  const plan=withdrawal(memory,a,m);
  const data={...claim(effective??m),effective:!!effective,changes,parents,
    supports:supports.slice(0,64).map(({job_id,...source})=>({...source,
      method:source.event_id.startsWith("owner-edit:")?"owner_assertion":"curation"})),
    support_count:supports.length,withdrawal:plan?.review??null};
  return {m,effective,plan,data:{...data,proof_sha256:hash(canonical({data,plan,workspace:a.workspace_id}))}};
}

export function inspectMemory(memory:Memory,a:Actor,b:any) {
  known(b,["agent_id","memory_id"]);
  return preview(memory,a,b).data;
}

export function authorizeControl(memory:Memory,a:Actor,b:any,proof:string|null,action:"write"|"delete") {
  captureAuthority(memory.store,a,b,proof);
  for(const verb of ["read",action])if(!memory.authorize(a,b.agent_id,verb).includes(b.scope))
    fail(403,"memory_grant_required","Missing grant for the requested memory");
}

function compare(memory:Memory,a:Actor,b:any){
  const p=preview(memory,a,b);
  if(p.m.scope!==b.scope || p.data.proof_sha256!==text(b.expected_sha256,"expected_sha256",64))
    fail(409,"memory_context_changed","Review the current memory and sources before continuing");
  return p;
}

export function forgetMemory(memory:Memory,a:Actor,b:any){
  known(b,controls);
  const {plan}=compare(memory,a,b);
  if(!plan)fail(409,"withdrawal_unavailable","Source history requires a narrower producer review");
  for(const e of plan.events)withdrawSource(memory,e.id,{...e,workspace_id:a.workspace_id});
  return {id:b.memory_id,forgotten:plan.events.length,affected:plan.review.claims.length};
}

// The owner declares the new literal and supplies the actual supporting
// sentence. This narrow operation never pretends a model extracted the claim.
export function correctMemory(memory:Memory,a:Actor,b:any,proof:string|null){
  known(b,[...controls,"change","statement","object","effective_at"]);
  const {m,effective}=compare(memory,a,b);
  if(!effective || m.derived || effective.conflict)
    fail(409,"invalid_correction_target","Choose an active, unambiguous, directly supported memory");
  const statement=text(b.statement,"statement",4096),value=text(b.object,"object",2048);
  const norm=(x:string)=>x.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  if(!["correction","state_change"].includes(b.change) || !statement.includes(value) ||
      norm(value)===norm(effective.object) || redact(statement)!==statement || redact(value)!==value ||
      (b.change==="correction" && b.effective_at!==undefined))
    fail(400,"invalid_request","Declare a changed value in the original statement and choose correction or state_change");
  const at=now(),start=b.change==="correction"?m.valid_from:timestamp(b.effective_at??at,"effective_at");
  if(b.change==="state_change" && (start<=m.valid_from || start>at))
    fail(400,"invalid_request","A state change must follow the prior start and have already happened");
  const event_id="owner-edit:"+id("assertion");
  const r=memory.event(a,{protocol:b.protocol,client_id:b.client_id,capture_epoch:b.capture_epoch,agent_id:b.agent_id,
    thread_id:event_id,event_id,operation:"upsert",revision:1,producer:"owner_input",occurred_at:at,observed_at:at,
    content:statement,visibility:m.scope.startsWith("agent:")?"private":"shared"},proof,"declared");
  const s=memory.store;
  const e=s.one("SELECT * FROM memory_events WHERE job_id=?",r.job_id);
  const entity=s.one("SELECT entity_id FROM memory_entity_targets WHERE memory_id=?",m.id);
  const decision:Decision={scope:m.scope,subject:effective.subject,predicate:m.predicate,object:value,
    object_entity:!!entity?.entity_id,kind:"update",change:{type:b.change,target_ids:[m.id]},
    valid_from:start,valid_to:effective.valid_to,importance:m.importance,confidence:1,evidence_event_ids:[event_id]};
  const worker=new MemoryWorker(s,memory.inference);
  worker.validate([decision],e,[m.scope],[effective]);
  const memory_id=worker.apply(e,decision,undefined,"declared", [m.scope]);
  const next=s.one("SELECT * FROM memories WHERE id=?",memory_id);
  if(!next || next.id===m.id || next.object!==value || !memory.effective(next,now(),now()))
    fail(409,"invalid_correction_target","The new value conflicts with an existing identity or change");
  s.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
  s.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?",now(),e.job_id);
  return {id:m.id,memory_id,job_id:e.job_id,event_id,method:"owner_assertion",change:b.change};
}
