import { currentCommunication } from "./memory-truth.ts";
import type { Store } from "./store.ts";
import { originColumns } from "./recall-hydration.ts";
import { isCompanionPredicate, isGuestSubject } from "./companion-contract.ts";

type Permitted = (source:any)=>boolean;
export const identityKey=(label:string)=>label.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g," ");

// The worker records the spelling from each event, including a short
// name resolved against *earlier* evidence. A row attaching only “Pia”
// to the entity “Selendra” cannot itself justify that association. Require
// one event that registered both spellings, or a bounded chain of such
// events. An edited or erased witness drops out even on a historical read.
export function aliasProof(store:Store,workspace:string,scope:string,entity:string,
    alias:string,name:string,recordedAt:string,permitted?:Permitted) {
  if (alias===name) return true;
  // Keep each proof independent. Frequent uses of just the short name
  // must not displace the statement which actually explains the alias.
  const seen=new Set([alias]);
  let remaining=64;
  for (const spelling of seen) {
    if (seen.size>32 || !remaining) return false;
    const pairs=store.all(`SELECT b.alias, ${originColumns}
      FROM memory_alias_sources a
      JOIN memory_alias_sources b ON b.event_pk=a.event_pk AND b.workspace_id=a.workspace_id
        AND b.scope=a.scope AND b.entity_id=a.entity_id AND b.alias<>a.alias
      JOIN memory_events e ON e.id=a.event_pk AND e.workspace_id=a.workspace_id
      JOIN memory_heads h ON h.event_pk=e.id
      WHERE a.workspace_id=? AND a.scope=? AND a.entity_id=? AND a.alias=?
        AND e.accepted_at<=? AND e.operation='upsert' AND e.status NOT IN ('superseded','deleted','forgotten')
      ORDER BY (b.alias=?) DESC,e.accepted_at,a.event_pk,b.alias LIMIT ?`,
      workspace,scope,entity,spelling,recordedAt,name,remaining);
    remaining-=pairs.length;
    for (const pair of pairs) {
      if (seen.has(pair.alias) || !currentCommunication(store,pair.id,scope) || (permitted && !permitted(pair))) continue;
      if (pair.alias===name) return true;
      seen.add(pair.alias);
    }
  }
  return false;
}

export function canonicalIdentity(store:Store, workspace:string, scope:string, entity:string,
    recordedAt:string, path:string[]=[], permitted?:Permitted):string {
  if (path.includes(entity) || path.length>=16) return entity;
  const rows=store.all(`SELECT DISTINCT q.canonical_id,q.event_pk${permitted ? ", "+originColumns : ""}
    FROM memory_entity_equivalences q JOIN memory_events e ON e.id=q.event_pk JOIN memory_heads h ON h.event_pk=e.id
    WHERE q.workspace_id=? AND q.scope=? AND q.entity_id=? AND q.recorded_at<=?
      AND e.status NOT IN ('forgotten','deleted','superseded')
`,workspace,scope,entity,recordedAt);
  const visible=rows.filter(row=>{
    if(!currentCommunication(store,row.event_pk,scope) || permitted && !permitted(row))return false;
    const repairs=store.all(`SELECT repair_event_pk FROM memory_entity_equivalence_invalidations
      WHERE workspace_id=? AND scope=? AND entity_id=? AND canonical_id=? AND event_pk=? AND recorded_at<=?`,
      workspace,scope,entity,row.canonical_id,row.event_pk,recordedAt);
    return !repairs.some(r=>currentCommunication(store,r.repair_event_pk,scope));
  });
  const roots=[...new Set<string>(visible
    .map(r=>canonicalIdentity(store,workspace,scope,r.canonical_id,recordedAt,[...path,entity],permitted)))];
  return roots.length===1 && !path.includes(roots[0]) ? roots[0] : entity;
}

// Cache only for a single synchronous selection. The delivery fence
// checks the original spellings again after a real event-loop yield.
export function identityProofs(store:Store,workspace:string,recordedAt:string,permitted:Permitted) {
  const witnesses=new Map<string,boolean>();
  const sources=new Map<string,any[]>();
  function witnessed(scope:string,id:string,alias:string,name:string) {
    if (alias===name) return true;
    const key=JSON.stringify([scope,id,alias,name]);
    if (!witnesses.has(key))
      witnesses.set(key,aliasProof(store,workspace,scope,id,alias,name,recordedAt,permitted));
    return witnesses.get(key)!;
  }
  function visible(m:any,evidence:any[],id:string,label:string) {
    if (isCompanionPredicate(m.predicate) || isGuestSubject(label)) return true;
    const name=identityKey(label);
    return evidence.some(source=>{
      // Directly registered claims can share a large event. Require
      // a match on this exact spelling, never a sample of other labels.
      if (id===m.subject_id && source.direct_subject===1 && label.toLowerCase()===name) return true;
      if (store.one(`SELECT 1 FROM memory_alias_sources
        WHERE event_pk=? AND workspace_id=? AND scope=? AND entity_id=? AND alias=?`,
        source.id,workspace,m.scope,id,name)) return true;
      const key=JSON.stringify([source.id,m.scope]);
      if (!sources.has(key)) sources.set(key,store.all(`SELECT a.entity_id,a.alias,n.canonical
        FROM memory_alias_sources a JOIN memory_entities n ON a.entity_id=n.id AND a.workspace_id=n.workspace_id
        WHERE a.workspace_id=? AND a.scope=? AND a.event_pk=? LIMIT 65`,workspace,m.scope,source.id));
      const aliases=sources.get(key)!;
      // A legacy memory without alias records carries its literal label.
      if (!aliases.length) return true;
      if (aliases.length>64) return false;
      const own=aliases.filter(a=>a.entity_id===id);
      if (own.length) return own.some(a=>witnessed(m.scope,id,a.alias,name));
      // A reconciliation may already have expanded this stored label.
      // Resolve again from the source spelling through current, permitted
      // evidence. Another conversation's equivalence cannot authorize it.
      return aliases.some(a=>witnessed(m.scope,a.entity_id,a.alias,identityKey(a.canonical)) &&
        canonicalIdentity(store,workspace,m.scope,a.entity_id,recordedAt,[],permitted)===id);
    });
  }
  return {visible,reset(){sources.clear();witnesses.clear();}};
}
