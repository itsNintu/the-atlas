import type {Store} from "./store.ts";
import {declaredLinks,declaredParent} from "./event-effects.ts";
import {companionPredicates} from "./companion-predicates.ts";
import {partialStatementSQL} from "./companion-contract.ts";

// The same minimum governs companion episodes at curation and read.
// An explicit refusal can still suppress a style via the private marker.
export const episodeConfidence=0.5;

// A legacy job may have accepted a weak episode as a replacement.
// Keep the audit row, but it cannot close, correct or dispute another
// claim. Standing requests have separate occurrence and refusal rules.
export const eligibleEpisodeReplacementSQL=`NOT EXISTS (
  SELECT 1 FROM memories replacement WHERE replacement.id=c.replacement_id
    AND replacement.kind='episode' AND replacement.confidence<${episodeConfidence}
    AND replacement.predicate IN (${companionPredicates.filter(p=>p!=="support_preference").map(p=>"'"+p+"'").join(",")}))`;

// A retained statement can still be a retelling. Check its current
// dependencies, including a custom root that now resolves to a parent.
export const independentStatementSQL=`e.companion_curation=1 AND e.operation='upsert'
  AND e.causal_json='[]' AND json_array_length(e.roots_json)=1
  AND EXISTS (SELECT 1 FROM memory_roots r WHERE r.workspace_id=e.workspace_id
    AND r.root_id=json_extract(e.roots_json,'$[0]') AND r.owner_event_pk=e.id AND r.forgotten_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM memory_source_references x WHERE x.event_pk=e.id)
  AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
  AND (e.roots_json=json_array(e.client_id||':'||e.event_id) OR NOT EXISTS (
    SELECT 1 FROM memory_events b ${declaredLinks}
    WHERE b.id=e.id AND ${declaredParent} IS NOT b.id))`;

// The same first-hand source must qualify whether a job produced a
// private episode, a shared paraphrase or just the private refusal.
export const requestOriginSQL=`e.role='user' AND e.author_id='alex' AND ${independentStatementSQL}`;

export const originalRequestSQL=`${requestOriginSQL}
  AND NOT EXISTS (SELECT 1 FROM memory_request_exclusions x WHERE x.event_pk=e.id)`;

// Deduplicated claims can have a much earlier recorded_from. Each event
// needs its own successful completion at or before the recorded cutoff.
export const completedRequestSQL=`EXISTS (SELECT 1 FROM memory_jobs j INDEXED BY memory_job_event
  WHERE j.event_pk=e.id AND j.reset_epoch=e.reset_epoch AND j.status='succeeded' AND j.completed_at<=?)`;

// A previous job can succeed without approving this claim. Use the
// job that first approved the exact (memory, event) pair. Older stores
// have only the claim's confidence and the event's completion history.
// Refusals with no claim still use completedRequestSQL independently.
export function completedWitnessSQL(proof:"s"|"proof",claim?:"m"|"claim") {
  return `EXISTS (SELECT 1 FROM memory_jobs j INDEXED BY memory_job_event
    LEFT JOIN memory_request_witnesses w ON w.event_pk=j.event_pk AND w.memory_id=${proof}.memory_id
    WHERE j.event_pk=e.id AND j.reset_epoch=e.reset_epoch AND j.status='succeeded' AND j.completed_at<=?
      AND (w.approval_job_id=j.id OR w.memory_id IS NULL${claim ? " AND "+claim+".confidence>="+episodeConfidence : ""}))`;
}

type CompanionClaim={id:string;kind:string;subject:string;predicate:string;scope:string;confidence:number;derived:number};

function privatePassage(claim:CompanionClaim) {
  return claim.kind==="episode" && !claim.derived && claim.scope.startsWith("agent:") &&
    claim.predicate!=="support_preference" && companionPredicates.includes(claim.predicate);
}

// Cover the private assertion families from preferenceSQL before any
// language check. Reinterpreting the wording later must still honor
// the original approval. Ordinary facts retain their existing graph IDs.
function privateRequest(claim:CompanionClaim) {
  if (claim.derived || !claim.scope.startsWith("agent:")) return false;
  if (claim.predicate==="support_preference") return true;
  if (claim.kind!=="assertion" || claim.subject.toLowerCase()!=="alex") return false;
  const predicate=claim.predicate.toLowerCase().replaceAll(" ","_");
  return predicate.startsWith("prefer") || predicate==="requests" || predicate==="asks" ||
    predicate==="asks_"+claim.scope.slice("agent:".length).toLowerCase();
}

export function recordCompanionWitness(store:Store,claim:CompanionClaim,event:{id:string;job_id:string;role:string;
    author_id:string;companion_curation:number;content?:string},confidence:number,inserted:boolean) {
  if (event.companion_curation!==1) return;
  // The same job receipt covers private experiences and positions. A
  // valid verbatim passage can be shorter than the whole statement.
  // The confidence floor separates weak and strong episode IDs, so a
  // later approval creates a new pair. Leave older unlinked pairs alone.
  if (privatePassage(claim)) {
    if (inserted) store.run("INSERT INTO memory_request_witnesses VALUES (?,?,?)",
      claim.id,event.id,confidence>=episodeConfidence ? event.job_id : null);
    return;
  }
  if (!privateRequest(claim) || event.role!=="user" || event.author_id!=="alex") return;
  // A complete source is required even after raw retention. The worker
  // can supply an extract from a longer statement while processing it.
  const approved=confidence>=episodeConfidence && !!event.content && event.content.length<=360 &&
    store.one(`SELECT 1 FROM memory_events e JOIN memory_supports s ON s.event_pk=e.id
      WHERE e.id=? AND e.content=? AND e.job_id=? AND s.memory_id=? AND s.excerpt=e.content`,
      event.id,event.content,event.job_id,claim.id);
  if (inserted || claim.confidence<episodeConfidence)
    store.run("INSERT OR IGNORE INTO memory_request_witnesses VALUES (?,?,?)",claim.id,event.id,approved?event.job_id:null);
  // Keep the first successful approval when reprocessing an existing
  // pair. Do not move the historical cutoff of an older approved row.
  if (!inserted && approved) store.run(`UPDATE memory_request_witnesses SET approval_job_id=?
    WHERE memory_id=? AND event_pk=? AND approval_job_id IS NULL`,event.job_id,claim.id,event.id);
}

// Only ordinary claims can pool supports. Private episodes keep their
// own event, time interval, approval and exclusions, even for the same
// words. Repeated identical fingerprints already share a memory ID.
export function copyClaimSupports(store:Store,claim:CompanionClaim,from:string) {
  if (claim.kind==="episode" && companionPredicates.includes(claim.predicate)) return;
  // The support insert and this check share the writer transaction.
  // Keep large duplicate sets in SQLite and leave existing rows alone.
  const before=privateRequest(claim) ? store.one("SELECT coalesce(max(rowid),0) n FROM memory_supports").n : undefined;
  store.run(`INSERT OR IGNORE INTO memory_supports (memory_id,event_pk,roots_json,excerpt)
    SELECT ?,event_pk,roots_json,excerpt FROM memory_supports WHERE memory_id=?`,claim.id,from);
  if (before===undefined) return;
  // A copied assertion cannot establish an independent response request.
  store.run(`INSERT INTO memory_request_witnesses
    SELECT memory_id,event_pk,NULL FROM memory_supports NOT INDEXED WHERE rowid>? AND memory_id=?`,before,claim.id);
}

// Older companion sources can predate the control table. An explicit
// transfer cannot borrow private visibility from another occurrence.
export const privateRequestSQL=`NOT EXISTS (SELECT 1 FROM memory_event_controls ctl
  WHERE ctl.event_pk=e.id AND ctl.visibility<>'private')`;

// A later parent can revoke the authority of a previously independent
// source. Check that event, including its own job and retained words,
// before a graph change can remove another private request from a read.
// Bind the recorded cutoff twice, for completion and admission review.
export const requestChangeSQL=`(m.predicate<>'support_preference' OR EXISTS (
  SELECT 1 FROM memory_events e
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    CROSS JOIN memory_supports proof ON proof.event_pk=e.id
    CROSS JOIN memories claim ON claim.id=proof.memory_id
  WHERE e.id=c.event_pk AND e.workspace_id=m.workspace_id AND m.scope='agent:'||e.agent_id
    AND ${originalRequestSQL} AND NOT ${partialStatementSQL("e.metadata_json")}
    AND ${completedWitnessSQL("proof","claim")}
    AND ${privateRequestSQL}
    AND claim.workspace_id=m.workspace_id AND claim.scope=m.scope AND claim.kind='episode'
    AND claim.predicate='support_preference' AND claim.derived=0 AND claim.confidence>=${episodeConfidence}
    AND (c.type<>'state_change' OR (c.effective_at=e.occurred_at AND claim.valid_from<=e.occurred_at
      AND (claim.valid_to IS NULL OR e.occurred_at<claim.valid_to)))
    AND proof.roots_json=e.roots_json AND proof.excerpt=claim.object
    AND (e.content IS NULL OR e.content=proof.excerpt)
    AND NOT EXISTS (SELECT 1 FROM memory_admission_demotions d WHERE d.memory_id=claim.id
      AND d.recorded_at<=? AND e.accepted_at<=d.recorded_at)
))`;
