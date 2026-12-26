import { personalRestriction } from "./companion-cues.ts";
import { stagedDescription } from "./companion-growth.ts";
import { impersonalTurn } from "./companion-inquiry.ts";
import { deliveredProposal, opinionFollowup } from "./companion-reconsider.ts";
import { currentReplySQL } from "./delivery-lineage.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { hasGuest } from "./recall-conversation.ts";
import type { Memory } from "./memory.ts";
import { hash, type Actor } from "./store.ts";

// The adapter verifies the protected owner settings before either use.
// A digest of random source IDs names one exact write, even when another
// conversation uses identical message IDs. It confers no access on its own.
export function opinionPair(memory:Memory, actor:Actor, agent:string, thread:string,
    requested:string | readonly any[], query?:string) {
  // Most writes contain no opinion. Only inspect the store for a
  // candidate pair or a reference to one.
  const candidate=typeof requested==="string" ? undefined : deliveredProposal(requested,agent);
  if (typeof requested!=="string" && !candidate) return;
  const {store}=memory, since=Date.now(), stamp=store.readStamp();
  // Check both current grants inside the delivery fence.
  memory.authorize(actor,agent,"read");
  memory.authorize(actor,agent,"write");
  // Take the last two writes in insertion order, including edits and
  // tombstones. A server clock rollback must never revive an older pair.
  const ids=store.all(`SELECT id,rowid,accepted_at,occurred_at FROM memory_events INDEXED BY memory_thread_arrival
    WHERE workspace_id=? AND agent_id=? AND thread_id=?
    ORDER BY rowid DESC LIMIT 2`,actor.workspace_id,agent,thread);
  if (ids.length!==2 || ids[0].rowid!==ids[1].rowid+1 || ids[0].accepted_at<ids[1].accepted_at) return;
  const receipt=hash(JSON.stringify(["atlas/opinion-v1",ids[1].id,ids[0].id]));
  if (typeof requested==="string" && requested!==receipt ||
      hasGuest(store,actor.workspace_id,agent,thread)) return;
  const times=ids.flatMap(p=>[Date.parse(p.accepted_at),Date.parse(p.occurred_at)]);
  const until=Math.min(...times)+300_000;
  if (!(since<=until && Math.max(...times)<=since)) return;
  const pair=store.all(`SELECT e.role,e.author_id,e.content,e.occurred_at,e.metadata_json,
      json_extract(e.metadata_json,'$.message_id') AS message_id
    FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id AND h.revision=1
    JOIN memory_event_controls c ON c.event_pk=e.id AND c.visibility='private'
    JOIN memory_roots r ON r.workspace_id=e.workspace_id AND r.root_id=json_extract(e.roots_json,'$[0]')
      AND r.owner_event_pk=e.id AND r.forgotten_at IS NULL
    WHERE e.id IN (?,?) AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=?
      AND e.principal_id=? AND e.credential_id=? AND e.client_id='mcp'
      AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
      AND e.operation='upsert' AND e.revision=1 AND e.companion_curation=1 AND ${currentReplySQL("e.id")}
      AND e.status IN ('pending','processed','captured') AND length(e.content) BETWEEN 1 AND 600
      AND e.causal_json='[]' AND json_array_length(e.roots_json)=1
      AND json_extract(e.metadata_json,'$.source')='mcp'
      AND json_extract(e.metadata_json,'$.part_index')=0 AND json_extract(e.metadata_json,'$.part_count')=1
      AND json_extract(e.metadata_json,'$.atlas_partial_statement') IS NULL
      AND (e.role='user' AND e.author_id='alex' OR e.role='assistant' AND e.author_id='agent:'||e.agent_id
        AND json_extract(e.metadata_json,'$.conversation_audience')='agent')
    ORDER BY e.rowid`,ids[1].id,ids[0].id,actor.workspace_id,agent,thread,actor.id,actor.credential_id);
  if (pair.length!==2) return;
  // Missing times default to the time of capture. Compare the two
  // original message times only if the sender supplied both.
  if (typeof requested!=="string" && (pair.some((p,i)=>p.message_id!==requested[i].message_id ||
      p.role!==requested[i].role || p.content!==requested[i].content) ||
      requested.every(m=>m.occurred_at!==undefined) && pair[0].occurred_at>pair[1].occurred_at)) return;
  const topic=candidate ?? deliveredProposal(pair,agent);
  if (!topic || pair.some(p=>automaticStatusNotification(p) || stagedDescription(p.content) || impersonalTurn(p.content,true)) ||
      personalRestriction(pair[0].content)) return;
  if (query===undefined) return {receipt};
  if (personalRestriction(query,pair[0].content)) return;
  const reason=opinionFollowup(query,agent,pair,topic);
  if (reason) return {receipt,opinion:{reason,stamp,since,until}};
}
