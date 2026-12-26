import {eligibleEpisodeReplacementSQL, requestChangeSQL} from "./companion-request-source.ts";
import {sourceInScope} from "./event-effects.ts";
import {currentReplySQL} from "./delivery-lineage.ts";
import { automaticStatusNotification, communicationRole } from "./memory-admission.ts";
import type { Reconciliation } from './memory-reconciliation.ts';
import type { Store } from './store.ts';

// A second witness can keep a claim alive. It must never reauthorize a
// particular message as a citation, a parent, or input to a provider.
export function availableSourceSQL(pk:"e.id"|"x.id"|"c.event_pk") {
  return `NOT EXISTS (
    SELECT 1 FROM memory_event_controls ctl WHERE ctl.event_pk=${pk} AND ctl.visibility='excluded')
    AND ${currentReplySQL(pk)}`;
}

// Old sources can predate intake checks. Validate a whole record at a time,
// so an embedded packet cannot straddle an excerpt boundary and a large
// support set never loads every original body at once. This guard also
// applies to changes and entity resolution with no surviving positive claim.
export function currentCommunication(store:Store,event:string,scope:string) {
  const source=store.one(`SELECT e.role,e.client_id,e.author_id,e.content,e.metadata_json
    FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.id=? AND e.operation='upsert' AND e.status NOT IN ('forgotten','deleted','superseded')
      AND ${sourceInScope("?")} AND ${currentReplySQL("e.id")}`,event,scope);
  return !!source && communicationRole(source.role) && !automaticStatusNotification(source);
}

// A review changes what can support a claim from that recording time on.
// Restoration needs fresh independent support and cannot re-credit the
// demoted source as proof of the restored claim.
function directSupport(store:Store,m:any,recordedAt:string) {
  const demotion=store.one(`SELECT d.reason_code,d.recorded_at,m.scope FROM memory_admission_demotions d
    JOIN memories m ON m.id=d.memory_id WHERE d.memory_id=? AND d.recorded_at<=?`,m.id,recordedAt);
  const privateCommunication=demotion && demotion.scope.startsWith("agent:") &&
    ["execution_content_owner_exclusion","automatic_notification_owner_exclusion"].includes(demotion.reason_code);
  return store.all(`SELECT m.scope,s.roots_json,s.excerpt,e.event_id,j.id AS job_id,e.client_id,e.revision,e.agent_id,e.role,e.author_id,
         e.occurred_at,e.observed_at,e.accepted_at,e.id AS event_pk
      FROM memory_supports s JOIN memories m ON m.id=s.memory_id JOIN memory_events e ON e.id=s.event_pk
      JOIN memory_jobs j INDEXED BY memory_job_event ON j.event_pk=e.id AND j.id=e.job_id
      WHERE s.memory_id=? AND e.accepted_at<=? ORDER BY s.event_pk,j.id`,m.id,recordedAt)
    .filter(e=>(!demotion || (e.accepted_at>demotion.recorded_at && (privateCommunication || e.role==="user"))) &&
      currentCommunication(store,e.event_pk,e.scope))
    .map(({scope,event_pk,roots_json,...source})=>({...source,evidence_root_ids:JSON.parse(roots_json) as string[]}));
}

type Grounded = {
  supports:ReturnType<typeof directSupport>;
  lineage:any[];
  changes:any[];
  valid_to:string|null;
};

// History and curation need closed claims, including the target of a
// correction. They still require current conversational custody throughout
// the parent chain. A valid-time lookup also intersects all the intervals.
export function groundedClaim(store:Store,m:any,recordedAt:string,validAt?:string,
  checked=new Map<string,Grounded|null>()):Grounded|null {
  if(checked.has(m.id))return checked.get(m.id)!;
  checked.set(m.id,null); // reject cycles and share work on converging branches
  let supports=directSupport(store,m,recordedAt);
  if(!supports.length)return null;
  if(m.derived===undefined)m=store.one("SELECT * FROM memories WHERE id=?",m.id);
  if(!m || m.recorded_from>recordedAt)return null;
  const changes=validAt?activeChanges(store,m.id,recordedAt):[];
  const representation=changes.filter(c=>c.type==="superseded" || c.type==="restored").at(-1);
  if(representation?.type==="superseded" || changes.some(c=>c.type==="correction" || c.type==="retraction"))return null;
  let end=m.valid_to;
  for(const c of changes)if(c.type==="state_change" && (!end || c.effective_at<end))end=c.effective_at;
  if(validAt && (m.valid_from>validAt || (end && end<=validAt)))return null;
  const lineage=store.all("SELECT parent_id,parent_version FROM memory_lineage WHERE child_id=?",m.id);
  if(m.derived && !lineage.length)return null;
  const inherited=new Set<string>();
  for(const p of lineage){
    const parent=store.one("SELECT * FROM memories WHERE id=? AND workspace_id=? AND scope=? AND version=?",
      p.parent_id,m.workspace_id,m.scope,p.parent_version);
    if(!parent)return null;
    const evidence=groundedClaim(store,parent,recordedAt,validAt,checked);
    if(!evidence)return null;
    if(evidence.valid_to && (!end || evidence.valid_to<end))end=evidence.valid_to;
    const roots=new Set<string>(evidence.supports.flatMap(s=>s.evidence_root_ids));
    for(const root of roots)inherited.add(root);
    supports=supports.filter(s=>s.evidence_root_ids.some((r:string)=>roots.has(r)));
  }
  if(lineage.length)supports=supports.filter(s=>s.evidence_root_ids.every((r:string)=>inherited.has(r)));
  if(!supports.length)return null;
  const result={supports,lineage,changes,valid_to:end};
  checked.set(m.id,result);
  return result;
}

// A checkpoint records the source and the decision together. Only the
// worker that decided this change can complete it. The cited source
// can belong to another job, e.g. when closing a delayed observation.
// Unlinked changes retain their existing recorded time.
export const approvedChangeSQL = `NOT EXISTS (
  SELECT 1 FROM memory_episode_change_jobs link LEFT JOIN memory_jobs job ON job.id=link.job_id
  WHERE link.change_id=c.id AND (job.status IS NOT 'succeeded' OR job.completed_at IS NULL OR job.completed_at>?))`;

export const undirectedChangeSQL = `NOT EXISTS (SELECT 1 FROM memory_view_exclusions v
  WHERE v.event_pk=c.event_pk AND v.memory_id IN (c.target_id,c.replacement_id))`;

// Audited processing invalidation is recorded-time repair. Keep original
// rows for inspection and pre-repair snapshots.
export const validRecordedChange = `c.recorded_at<=? AND ${approvedChangeSQL} AND ${eligibleEpisodeReplacementSQL} AND ${availableSourceSQL("c.event_pk")} AND NOT EXISTS
    (SELECT 1 FROM memory_change_invalidations i JOIN memory_jobs j ON j.id=i.job_id JOIN memory_events x ON x.id=j.event_pk JOIN memory_heads h ON h.event_pk=x.id WHERE i.change_id=c.id AND i.recorded_at<=? AND x.status NOT IN ('forgotten','deleted','superseded') AND ${availableSourceSQL("x.id")})`;
export function activeChanges(store:Store,target:string,at='9999-12-31T23:59:59.999Z',changeId?:string) {
  return store.all(`SELECT c.*,m.scope,c.rowid AS change_order,j.event_pk AS repair FROM memory_changes c
    JOIN memories m ON m.id=c.target_id
    LEFT JOIN memory_change_invalidations i ON i.change_id=c.id AND i.recorded_at<=?
    LEFT JOIN memory_jobs j ON j.id=i.job_id
    WHERE c.target_id=? AND c.recorded_at<=? AND ${approvedChangeSQL} AND ${eligibleEpisodeReplacementSQL} AND ${requestChangeSQL}
      AND ${undirectedChangeSQL}
      ${changeId===undefined ? "" : "AND c.id=?"}
    ORDER BY c.recorded_at,c.rowid`,at,target,at,at,at,at,...(changeId===undefined ? [] : [changeId]))
    .filter(c=>currentCommunication(store,c.event_pk,c.scope) && !(c.repair&&currentCommunication(store,c.repair,c.scope)))
    .map(({scope,repair,...c})=>c);
}
export function consistentReconciliation(r:Reconciliation,expand:(ids:string[])=>string[]=ids=>ids):Reconciliation {
  const blocked:any[]=[...(r.blocked_dispositions??[])],changes:NonNullable<Reconciliation['changes']>=[];
  for(const change of [...(r.change?[r.change]:[]),...(r.changes??[])]) {
    for(const target of change.target_ids) {
      const group=expand([target]);
      const unaffected=group.filter(id=>r.unaffected_ids?.includes(id));
      if(unaffected.length) {
        blocked.push({type:change.type,target_ids:group,reason:'incompatible_unaffected',unaffected_ids:unaffected});
      } else changes.push({...change,target_ids:group});
    }
  }
  // A conflicting group cannot be changed by another proposal in this batch.
  const veto=new Set(blocked.flatMap(b=>b.target_ids));
  return {...r,change:undefined,changes:changes.map(c=>({...c,target_ids:c.target_ids.filter(id=>!veto.has(id))})).filter(c=>c.target_ids.length),...(blocked.length?{blocked_dispositions:blocked}:{})};
}
