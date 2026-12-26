// The reference client reserves <opaque source>:part:<serial>. Zero is
// always first. Retired serials never have to be reused after a shorter edit.
import {fail} from "./errors.ts";
import type {Memory} from "./memory.ts";
import type {Actor,Store} from "./store.ts";
import {withdrawSource} from "./delivery-lineage.ts";

// 64 serials per positive 31-bit native revision fit in 12 digits.
const part=/^([a-f0-9]{64}:part:)(0|[1-9][0-9]{0,11})$/;

export function validatePartId(eventId:string){
  if(/^[a-f0-9]{64}:part:/.test(eventId)&&!part.test(eventId))
    fail(400,"invalid_event","Malformed reserved split-message identity");
}

export function sourceParts(s:Store,workspace:string,client:string,id:string,principal:string){
  const prefix=part.exec(id)?.[1];
  if(!prefix)return [];
  return s.all(`SELECT e.id,e.client_id,e.event_id,e.revision,e.agent_id,e.role,e.job_id,e.status,c.visibility
    FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk JOIN memory_event_controls c ON c.event_pk=e.id
    WHERE h.workspace_id=? AND h.client_id=? AND h.event_id>=? AND h.event_id<?
      AND e.principal_id=? AND e.operation='upsert' AND e.status NOT IN ('forgotten','superseded')
      AND json_extract(e.roots_json,'$[0]') GLOB 'connect:*' LIMIT 65`,
    workspace,client,prefix+"0",prefix+":",principal).filter(x=>part.test(x.event_id));
}

// Part zero owns the lifetime of the whole source. A replacement removes
// support for its earlier siblings immediately. They may still have raw
// custody if the new observer did not know which serials to tombstone.
// A subsequent forget must purge these too, without walking an unbounded
// list in JS or treating them as live pieces of the current revision.
export function purgeRetiredParts(s:Store,origin:any){
  const match=part.exec(origin.event_id);
  if(match?.[2]!=="0"||!origin.roots_json.startsWith('["connect:'))return;
  const prefix=match[1]!;
  s.run(`UPDATE memory_events SET content=NULL,metadata_json=NULL,status='forgotten'
    WHERE workspace_id=? AND client_id=? AND principal_id=? AND event_id>=? AND event_id<?
      AND status='superseded' AND json_extract(roots_json,'$[0]') GLOB 'connect:*'`,
    origin.workspace_id,origin.client_id,origin.principal_id,prefix+"1",prefix+":");
}

// Never let an unobserved late fragment create a new source after erasure,
// substitution or a failed first part. The head is the authority on revision.
export function stalePart(s:Store,a:Actor,b:any){
  const match=part.exec(b.event_id);
  if(!match||match[2]==="0"||b.operation!=="upsert")return false;
  const head=s.one(`SELECT e.agent_id,h.revision,e.thread_id,e.author_id,e.role,e.occurred_at,e.operation,e.status,
      c.visibility,r.recall_id FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
    JOIN memory_event_controls c ON c.event_pk=e.id LEFT JOIN memory_reply_receipts r ON r.event_pk=e.id
    WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=? AND e.principal_id=?`,
    a.workspace_id,b.client_id,match[1]+"0",a.id);
  if(head && (head.operation==="delete"||head.status==="forgotten"||head.revision>b.revision))return true;
  if(!head || head.agent_id!==b.agent_id || head.revision!==b.revision || head.author_id!==b.author_id ||
      head.role!==b.role || head.thread_id!==b.thread_id || head.occurred_at!==new Date(b.occurred_at).toISOString() ||
      head.visibility!==b.metadata.visibility || head.recall_id!==(b.context_id??null))
    fail(409,"event_identity_conflict","A split message requires its matching first part and revision");
  const current=sourceParts(s,a.workspace_id,b.client_id,b.event_id,a.id);
  if(current.length>=64&&!current.some(row=>row.event_id===b.event_id))
    fail(409,"event_identity_conflict","Too many parts for an atomic source revision");
  return false;
}

export function retirePriorParts(memory:Memory,a:Actor,b:any){
  if(part.exec(b.event_id)?.[2]!=="0")return;
  const rows=sourceParts(memory.store,a.workspace_id,b.client_id,b.event_id,a.id);
  if(rows.length>64)fail(409,"event_identity_conflict","Too many parts for an atomic source revision");
  for(const row of rows){
    if(row.event_id===b.event_id)continue;
    memory.eventAccess(a,{...b,event_id:row.event_id,metadata:{visibility:row.visibility}});
    if(b.operation==="delete"){
      withdrawSource(memory,row.id,{...row,workspace_id:a.workspace_id});
    }else{
      memory.removeEvidence(row.id,false);
      memory.store.run("UPDATE memory_events SET status='superseded' WHERE id=?",row.id);
      memory.store.run("UPDATE memory_jobs SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE event_pk=? AND status<>'succeeded'",row.id);
    }
  }
}
