import type { Store } from "./store.ts";
import { guestReplySQL } from "./recall-conversation.ts";

type Audience = "owner" | "guest";

// A speaker's timestamp is itself private. Check the audience inside each
// count and latest-head seek. A different user in the same conversation
// affects replies even after an edit, erasure or historical clock seek.
function audienceFilter(audience: Audience, threadOnly: boolean) {
  const owner = audience === "owner";
  const key = threadOnly
    ? "u.workspace_id=? AND u.agent_id=? AND u.thread_id=?"
    : "u.workspace_id=e.workspace_id AND u.agent_id=e.agent_id AND u.thread_id=e.thread_id";
  return `AND ((e.role='user' AND e.author_id${owner ? "=" : "!="}'alex')
    OR (e.role IN ('assistant','inter_agent')
      AND ${owner ? "json_extract(e.metadata_json,'$.conversation_audience') IS NOT 'thread'" : guestReplySQL}
      AND NOT EXISTS (SELECT 1 FROM memory_events u INDEXED BY memory_conversation_${owner ? "guest" : "owner"}
        WHERE ${key} AND u.operation='upsert' AND u.role='user' AND u.author_id${owner ? "!=" : "="}'alex')))`;
}

// A long run of guest conversations can otherwise make the latest lookups
// read the same hidden messages twice. If the newest heads don't answer,
// skip whole guest threads before looking for earlier replies. The owner's
// own user messages have separate descending indexes and can still be seen
// even in a mixed conversation.
const olderReplies = `threads AS (
    SELECT DISTINCT e.thread_id FROM a CROSS JOIN memory_events e INDEXED BY memory_conversation_event
    WHERE e.workspace_id=a.workspace AND e.agent_id=a.agent AND e.reset_epoch=a.epoch AND a.own=1 LIMIT -1
  ),
  replies AS MATERIALIZED (
    SELECT MAX(e.accepted_at) AS accepted_at, MAX(e.processed_at) AS processed_at
    FROM a CROSS JOIN threads t CROSS JOIN memory_events e INDEXED BY memory_conversation_event
    CROSS JOIN memory_heads h INDEXED BY memory_head_event ON h.event_pk=e.id
    WHERE e.workspace_id=a.workspace AND e.agent_id=a.agent AND e.reset_epoch=a.epoch AND e.thread_id=t.thread_id
      AND NOT EXISTS (SELECT 1 FROM memory_events u INDEXED BY memory_conversation_guest
        WHERE u.workspace_id=a.workspace AND u.agent_id=a.agent AND u.thread_id=t.thread_id
          AND u.operation='upsert' AND u.role='user' AND u.author_id!='alex')
      AND e.role IN ('assistant','inter_agent') AND json_extract(e.metadata_json,'$.conversation_audience') IS NOT 'thread'
  ),`;

// The latest dates are intentionally independent of the two as-of bounds.
// An older revision may have the newest processed_at.
function latest(column: "accepted_at" | "processed_at", shared: boolean, filter: string) {
  const lane = shared ? "owner" : "latest";
  const index = `memory_${lane}_${column === "accepted_at" ? "accepted" : "processed"}`;
  const ownerAccess = filter ? "(a.shared=1 OR (a.own=1 AND e.agent_id=a.agent))" : "a.shared=1";
  const source = `FROM memory_events e INDEXED BY ${index}`;
  const where = `WHERE e.workspace_id=a.workspace AND e.reset_epoch=a.epoch
      AND ${shared ? ownerAccess + " AND e.role='user' AND e.author_id='alex'" : "a.own=1 AND e.agent_id=a.agent"}
      ${column === "processed_at" ? "AND e.processed_at IS NOT NULL" : ""}`;
  const lookup = `SELECT e.${column} ${source} CROSS JOIN memory_heads h INDEXED BY memory_head_event ON h.event_pk=e.id ${where}`;
  const first = `ORDER BY e.${column} DESC LIMIT 1`;
  if (!filter || shared) return `(${lookup} ${first})`;
  // Only visit a bounded run of recent events before switching to the
  // per-conversation search. A missing cutoff means the index was exhausted.
  const cutoff = (offset: number) => `(SELECT e.${column} ${source} ${where} ${first} OFFSET ${offset})`;
  const recent = (offset: number) => `(${lookup} AND e.${column}>COALESCE(${cutoff(offset)},'') ${filter} ${first})`;
  // A short seek handles normal activity. A second window avoids reading
  // the full owner history after a brief run of guest activity. Ties at a
  // cutoff go to the wider check so a large batch cannot defeat the bound.
  const wider = 2048;
  return `COALESCE(${recent(16)}, ${recent(wider)},
    CASE WHEN ${cutoff(wider)} IS NOT NULL THEN (SELECT ${column} FROM replies) END)`;
}

function maximum(column: "accepted_at" | "processed_at", filter: string) {
  return `NULLIF(MAX(COALESCE(${latest(column, false, filter)},''),COALESCE(${latest(column, true, filter)},'')),'')`;
}

// Only pending/captured upserts can contribute to the two counts. One OR
// counts the intersection of the agent and shared owner lanes exactly once.
// A single statement gives the seeks and counts the same SQLite snapshot.
const agentSQL = (filter: string) => `WITH a(recorded,valid,recorded_capture,valid_capture,workspace,agent,own,shared,epoch) AS
  (SELECT ?,?,?,?,?,?,?,?,epoch FROM derived_brain_reset_state WHERE singleton=1),
  ${filter ? olderReplies : ""}
  counts AS (
    SELECT COUNT(*) FILTER (WHERE e.status='pending' AND e.accepted_at<=a.recorded AND e.occurred_at<=a.valid) AS pending_count,
      COUNT(*) FILTER (WHERE e.status='captured' AND e.accepted_at<=a.recorded_capture AND e.occurred_at<=a.valid_capture) AS capture_only_count
    FROM a CROSS JOIN memory_events e INDEXED BY memory_event_freshness_open
    CROSS JOIN memory_heads h INDEXED BY memory_head_event ON h.event_pk=e.id
    WHERE e.workspace_id=a.workspace AND e.reset_epoch=a.epoch
      AND e.operation='upsert' AND e.status IN ('pending','captured')
      AND ((e.agent_id=a.agent AND a.own=1) OR (e.role='user' AND e.author_id='alex' AND a.shared=1))
      ${filter}
  )
  SELECT ${maximum("accepted_at", filter)} AS latest_accepted_at, ${maximum("processed_at", filter)} AS latest_processed_at,
    pending_count,capture_only_count FROM a CROSS JOIN counts`;

export const freshnessSQL = agentSQL("");
const ownerSQL = agentSQL(audienceFilter("owner", false));

export function recallFreshness(s: Store, workspace: string, agent: string, scopes: string[], valid_at: string,
  recorded_at: string, thread?: string, audience?: Audience) {
  const own = scopes.includes(`agent:${agent}`);
  if ((thread && !own) || (audience === "guest" && !thread))
    return { latest_accepted_at: null, latest_processed_at: null, pending_count: 0, capture_only_count: 0 };
  if (thread) return s.one(`SELECT MAX(e.accepted_at) AS latest_accepted_at, MAX(e.processed_at) AS latest_processed_at,
    COUNT(*) FILTER (WHERE e.operation='upsert' AND e.status='pending' AND e.accepted_at<=? AND e.occurred_at<=?) AS pending_count,
    COUNT(*) FILTER (WHERE e.operation='upsert' AND e.status='captured' AND e.accepted_at<=? AND e.occurred_at<=?) AS capture_only_count
    FROM memory_events e INDEXED BY memory_conversation_event CROSS JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.workspace_id=? AND e.agent_id=? AND e.thread_id=?
      AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
      ${audience ? audienceFilter(audience, true) : ""}`,
    recorded_at,valid_at,recorded_at,valid_at,workspace,agent,thread, ...(audience ? [workspace, agent, thread] : []));
  return s.one(audience === "owner" ? ownerSQL : freshnessSQL, recorded_at, valid_at, recorded_at, valid_at, workspace, agent,
    Number(own), Number(scopes.includes("user:alex")));
}
