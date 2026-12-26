import type {DeliveryLinks} from "./recall-receipts.ts";
import type {Memory} from "./memory.ts";
import type {Actor,Store} from "./store.ts";
import {fail,text} from "./errors.ts";
import {CONNECT_PROTOCOL, requireEpoch} from "./connector.ts";

// ID-only delivery dependencies, separate from usefulness feedback. An offered
// packet does not prove the host injected it, or that a model used it.
export function* deliveryLinks(s:Store,a:Actor,recall:string,selected:any[],fixedValidTime=false):ReturnType<DeliveryLinks>{
  for(const m of selected){
    // Bound a reply's own delivery by the earliest expiry of a packet that
    // informed it. Independent supports remain valid on their own.
    const inherited=s.one(`SELECT MIN(d.valid_to) AS end FROM memory_supports x
      JOIN memory_reply_receipts r ON r.event_pk=x.event_pk
      JOIN memory_delivery_links d ON d.recall_id=r.recall_id WHERE x.memory_id=?`,m.id)?.end;
    // An explicitly dated answer says what applied at that instant.
    // Its closed interval is evidence, not a present-day expiry. The
    // grant, source, inherited dependencies and placement leases still apply.
    const end=[m.historical||fixedValidTime?null:m.valid_to,inherited].filter(Boolean).sort()[0]??null;
    for(const key of [m.id,...(m.corrections??[]).map((c:any)=>c.target_id)])
      yield [recall,key,a.id,m.scope,end];
  }
}

export function activeDelivery(memory:Memory,a:Actor,agent:string,thread:string,recall:string,maxAge?:number) {
  const scopes=memory.authorize(a,agent);
  const rows=memory.store.all(`SELECT d.scope,d.valid_to,r.created_at FROM memory_delivery_links d
    JOIN memory_recalls r ON r.id=d.recall_id WHERE d.recall_id=? AND d.principal_id=?
    AND r.principal_id=? AND r.agent_id=? AND r.thread_id=?`,recall,a.id,a.id,agent,thread);
  const now=Date.now();
  return rows.length>0 && rows.every(x=>{
    const age=now-Date.parse(x.created_at);
    return scopes.includes(x.scope) && (!x.valid_to || Date.parse(x.valid_to)>now) &&
      age>=0 && (maxAge===undefined || age<maxAge);
  });
}

export function confirmDelivery(memory:Memory,a:Actor,b:any){
  if(Object.keys(b).some(k=>!["protocol","agent_id","client_id","capture_epoch","thread_id","recall_id","review","continuation"].includes(k))||
     (b.review!==undefined&&typeof b.review!=="boolean")||(b.continuation!==undefined&&typeof b.continuation!=="boolean")||
     (b.review&&b.continuation))fail(400,"invalid_request","Invalid delivery check");
  if(b.protocol!==CONNECT_PROTOCOL ||
     !memory.store.one("SELECT 1 FROM memory_connectors WHERE principal_id=? AND client_id=?",a.id,text(b.client_id,"client_id")))
    fail(403,"connector_denied","Use a bound connector");
  requireEpoch(memory.store,a.id,b.capture_epoch);
  const recall_id=text(b.recall_id,"recall_id",128);
  const review=b.review===true;
  const current=activeDelivery(memory,a,b.agent_id,text(b.thread_id,"thread_id"),recall_id,
    review||b.continuation?3600000:10000);
  if(!current||!review)return {recall_id,current};
  // Review only the selected evidence, omitting corrections' internal links,
  // payloads, excerpts, sender IDs, other conversations and raw event IDs.
  const ids=memory.store.one("SELECT memory_ids_json FROM memory_recalls WHERE id=?",recall_id);
  const sources=JSON.parse(ids.memory_ids_json).slice(0,8).flatMap((id:string)=>{
    const m=memory.store.one("SELECT id,kind,confidence FROM memories WHERE id=? AND workspace_id=?",id,a.workspace_id);
    if(!m)return [];
    const linked=memory.support(m);
    const s=linked[0];
    if(!s)return [];
    return [{...m,client:/^[a-z][a-z0-9-]{0,63}$/.test(s.client_id)?s.client_id:"other",
      role:s.role,revision:s.revision,occurred_at:s.occurred_at,recorded_at:s.accepted_at,support_count:linked.length}];
  });
  return {recall_id,current,sources};
}

// A review changes what counts as evidence without destroying raw custody or
// the prior recorded-time graph. Invalidate affected deliveries transitively,
// including any derived claims and answers to earlier deliveries.
export function retireReviewed(s:Store, memoryId:string) {
  s.run(`WITH RECURSIVE affected(id) AS (
    VALUES(?) UNION SELECT l.child_id FROM affected a JOIN memory_lineage l ON l.parent_id=a.id
    UNION SELECT x.memory_id FROM affected a JOIN memory_delivery_links d ON d.memory_id=a.id
      JOIN memory_reply_receipts r ON r.recall_id=d.recall_id JOIN memory_supports x ON x.event_pk=r.event_pk
  ) DELETE FROM memory_delivery_links WHERE recall_id IN (
    SELECT d.recall_id FROM affected a JOIN memory_delivery_links d ON d.memory_id=a.id
  )`,memoryId);
}

// Use the same live-dependency fence for prior turns, candidates, historical
// support, worker re-entry, changes and aliases. No source text is needed.
export function currentReplySQL(pk:"e.id"|"x.id"|"c.event_pk"){
  return `NOT EXISTS(
    SELECT 1 FROM memory_reply_receipts rr WHERE rr.event_pk=${pk} AND
     (NOT EXISTS(SELECT 1 FROM memory_delivery_links dl WHERE dl.recall_id=rr.recall_id)
      OR EXISTS(SELECT 1 FROM memory_delivery_links dl WHERE dl.recall_id=rr.recall_id
        AND dl.valid_to<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))))`;
}

// Invalidate only the responses conditioned on a changed packet. A packet can
// lead to another one, so process dependent replies iteratively in the caller's
// transaction. No other graph's contents or counts are returned to the caller.
const drains=new WeakMap<Memory,Set<string>>();
export function retireDeliveries(memory:Memory,filter:{memory_id:string}|{principal:string;scope?:string}){
  const s=memory.store;
  const byClaim="memory_id" in filter;
  const condition=byClaim?"memory_id=?":filter.scope?"principal_id=? AND scope=?":"principal_id=?";
  const args=byClaim?[filter.memory_id]:filter.scope?[filter.principal,filter.scope]:[filter.principal];
  const receipts="SELECT recall_id FROM memory_delivery_links WHERE "+condition;
  const rows=s.all("SELECT event_pk FROM memory_reply_receipts WHERE recall_id IN ("+receipts+")",...args);
  s.run("DELETE FROM memory_delivery_links WHERE recall_id IN ("+receipts+")",...args);
  if(!rows.length)return;
  const pending=drains.get(memory),queue=pending??new Set<string>();
  for(const row of rows)queue.add(row.event_pk);
  if(pending)return;
  drains.set(memory,queue);
  try{
    for(const pk of queue){
      const e=s.one(`SELECT e.workspace_id,e.client_id,e.event_id FROM memory_events e
        JOIN memory_heads h ON h.event_pk=e.id WHERE e.id=? AND e.status NOT IN ('forgotten','deleted','superseded')`,pk);
      if(e)withdrawSource(memory,pk,e);
    }
  }finally{drains.delete(memory)}
}

export function withdrawSource(memory:Memory,pk:string,e:{workspace_id:string;client_id:string;event_id:string}) {
  memory.removeEvidence(pk,true);
  const args=[e.workspace_id,e.client_id,e.event_id];
  memory.store.run(`UPDATE memory_jobs SET status='cancelled',lease_token=NULL,lease_until=NULL,completed_at=?
    WHERE status IN ('queued','running','retry','failed') AND event_pk IN
    (SELECT id FROM memory_events WHERE workspace_id=? AND client_id=? AND event_id=?)`,new Date().toISOString(),...args);
  memory.store.run(`UPDATE memory_events SET content=NULL,metadata_json=NULL,status='forgotten'
    WHERE workspace_id=? AND client_id=? AND event_id=?`,...args);
}
