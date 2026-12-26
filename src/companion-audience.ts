import type { Store } from "./store.ts";
import { curatedSpeakerIndex, requestStatuses } from "./memory-schema.ts";

// A queued or skipped review changes the current job without retiring
// a completed decision on the same source. Require the review receipt
// and independently check the approving job with completedWitnessSQL.
// Reconsidering a first skip cannot supply that missing approval.
export const reviewedSourceSQL=`e.${requestStatuses} AND (e.status='processed' OR EXISTS (
  SELECT 1 FROM memory_reprocess_requests r JOIN memory_jobs j ON j.id=r.previous_job_id
  WHERE r.job_id=e.job_id AND r.event_pk=e.id AND (e.status='captured' OR r.previous_processed_at=e.processed_at)
    AND j.event_pk=e.id AND j.reset_epoch=e.reset_epoch AND j.status='succeeded'
  UNION ALL
  SELECT 1 FROM memory_reconsider_requests r JOIN memory_jobs j ON j.id=r.previous_job_id
  WHERE r.job_id=e.job_id AND r.event_pk=e.id AND r.previous_captured_at=e.accepted_at
    AND j.event_pk=e.id AND j.reset_epoch=e.reset_epoch AND j.status='skipped'
))`;

// When only a handful of events can qualify, start with their IDs. This is
// a query planning hint, never proof. Both plans check the same visibility,
// time, consent, speaker, revision and provenance before returning anything.
// An overflow switches to the ordinary memory indexes for the entire query.
export function smallAudience(store:Store, workspace:string, agent:string, thread?:string, userOnly=false, through?:string) {
  const bounds = through ? [workspace, agent, through] : [workspace, agent];
  const conditions=`WHERE workspace_id=? AND agent_id=? AND operation='upsert'
    AND ${requestStatuses} AND companion_curation=1${through ? " AND occurred_at<=?" : ""}`;
  const threadEvents=`SELECT id FROM memory_events INDEXED BY memory_conversation_event
    ${conditions} AND thread_id=?`;
  const speaker=`SELECT id FROM memory_events INDEXED BY ${curatedSpeakerIndex} ${conditions}`;
  const owners=`${speaker} AND role='user' AND author_id='alex'`;
  const assistants=`${speaker} AND role='assistant' AND author_id=?`;
  const sql=thread!==undefined ? threadEvents : userOnly ? owners : owners+" UNION ALL "+assistants;
  const args=thread!==undefined ? [thread] : userOnly ? [] : [...bounds,"agent:"+agent];
  const rows=store.all(sql+" LIMIT 65",...bounds,...args);
  return rows.length>64 ? undefined : JSON.stringify(rows.map(s=>s.id));
}
