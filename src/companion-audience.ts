import type { Store } from "./store.ts";

// When only a handful of events can qualify, start with their IDs. This is
// a query planning hint, never proof. Both plans check the same visibility,
// time, consent, speaker, revision and provenance before returning anything.
// An overflow switches to the ordinary memory indexes for the entire query.
export function smallAudience(store:Store, workspace:string, agent:string, thread?:string, userOnly=false, through?:string) {
  const bounds = through ? [workspace, agent, through] : [workspace, agent];
  const conditions=`WHERE workspace_id=? AND agent_id=? AND operation='upsert'
    AND status='processed' AND companion_curation=1${through ? " AND occurred_at<=?" : ""}`;
  const threadEvents=`SELECT id FROM memory_events INDEXED BY memory_conversation_event
    ${conditions} AND thread_id=?`;
  const speaker=`SELECT id FROM memory_events INDEXED BY memory_curated_speaker ${conditions}`;
  const owners=`${speaker} AND role='user' AND author_id='alex'`;
  const assistants=`${speaker} AND role='assistant' AND author_id=?`;
  const sql=thread!==undefined ? threadEvents : userOnly ? owners : owners+" UNION ALL "+assistants;
  const args=thread!==undefined ? [thread] : userOnly ? [] : [...bounds,"agent:"+agent];
  const rows=store.all(sql+" LIMIT 65",...bounds,...args);
  return rows.length>64 ? undefined : JSON.stringify(rows.map(s=>s.id));
}
