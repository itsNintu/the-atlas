import {multipartEpisode,viewpointPredicates} from "./companion-contract.ts";
import {directedView,viewPredecessor,type ViewOrigin,type AffectedTurn} from "./companion-echo.ts";
import {automaticStatusNotification} from "./memory-admission.ts";
import {sourceConversation} from "./recall-conversation.ts";
import {originColumns,ownedRoot,sourceReferences} from "./recall-hydration.ts";
import {now,type Actor,type Store} from "./store.ts";

type View=ViewOrigin & {subject:string;view_predicate:string;object:string};
type Access={workspace:string;agent:string;recordedAt:string;supported?:(row:any)=>boolean};

// An unavailable question cannot veto a legacy reply on its own. Use the
// exact same negative test on a read and just before a source disappears.
// The latter also needs proof that the disappearing turn was actually used.
export function directedLegacyView(store:Store,s:View,at:Access,affected?:AffectedTurn) {
  let touched=!affected;
  const prompt=viewPredecessor(store,s,id=>{
    // Check attribution, audience and dependencies before opening the
    // prompt. A complete communication check still needs its actual words.
    const row=store.one(
      `SELECT e.id,e.workspace_id,e.agent_id,e.thread_id,e.client_id,e.event_id,e.revision,
         e.role,e.author_id,e.operation,e.occurred_at,e.accepted_at,e.status,e.companion_curation,
         e.metadata_json,e.causal_json,e.roots_json AS source_roots,${sourceReferences}
       FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
       WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=?
         AND e.operation='upsert' AND e.status IN ('processed','captured')
         AND e.companion_curation=1 AND length(e.content) BETWEEN 1 AND 16000
         AND e.accepted_at<=? AND e.occurred_at<=?`,
      id,at.workspace,at.agent,s.thread_id,s.reset_epoch,at.recordedAt,s.occurred_at);
    if (!row || multipartEpisode(row) || at.supported && !at.supported(row)) return null;
    row.content=store.one(`SELECT e.content AS original FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
      WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=?
        AND e.operation='upsert' AND e.companion_curation=1 AND e.status IN ('processed','captured')`,
      id,at.workspace,at.agent,s.thread_id,s.reset_epoch)?.original;
    if (!row.content || row.content.length>16000 || automaticStatusNotification(row)) return null;
    if (affected?.(row)) touched=true;
    return row;
  },false,affected);
  return touched && !!prompt && directedView(prompt,
    {kind:"episode",subject:s.subject,predicate:s.view_predicate,object:s.object},"legacy");
}

type Transition={operation:"forget"|"revision"|"reprocess";actor:Actor}
  | {operation:"retention";checked:Set<string>;cutoff:string};

// Called only inside the source writer's transaction. An instruction, a
// short acknowledgment or a go-ahead may go away before the assistant's
// literal support does. A pending reprocess also hides its current input.
// Keep only a veto on the exact surviving pair, never the earlier event ID,
// wording, speaker or hash. Forgetting the support cascades the veto away.
export function preserveViewExclusions(store:Store,ids:string[],change:Transition) {
  const actor=change.operation==="retention" ? undefined : change.actor;
  if (change.operation!=="retention" && (!actor?.id || !actor.credential_id || actor.browser_session_hash)) return;
  // Large dependency cascades must still fit a single SQLite binding.
  if (ids.length>512) {
    for (let i=0;i<ids.length;i+=512) preserveViewExclusions(store,ids.slice(i,i+512),change);
    return;
  }
  const groups=store.all(`WITH closing AS (
    SELECT e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,min(e.rowid) AS first,
      max(e.rowid) AS last,max(e.accepted_at) AS latest
    FROM json_each(?) keys CROSS JOIN memory_events e ON e.id=keys.value
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.operation='upsert' AND e.companion_curation=1 AND e.role IN ('user','assistant')
      AND e.status IN ('processed','captured') AND e.content IS NOT NULL
      AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
    GROUP BY e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch)
    SELECT * FROM closing g WHERE ? OR EXISTS (
      SELECT 1 FROM memory_events e INDEXED BY memory_conversation_event
      WHERE e.workspace_id=g.workspace_id AND e.agent_id=g.agent_id AND e.thread_id=g.thread_id
        AND e.reset_epoch=g.reset_epoch AND e.role='assistant' AND e.author_id='agent:'||g.agent_id AND e.rowid>g.first
    )`,JSON.stringify(ids),Number(change.operation==="reprocess"));
  if (!groups.length) return;
  const retiring=new Set(ids);
  const affected:AffectedTurn=change.operation==="retention"
    ? row=>row.status==="processed" && row.accepted_at<change.cutoff &&
      !store.one("SELECT 1 FROM memory_jobs WHERE event_pk=? AND status IN ('queued','running','retry','failed') LIMIT 1",row.id)
    : row=>retiring.has(row.id);
  const recordedAt=now();
  for (const {workspace_id:workspace,agent_id:agent,thread_id:thread,reset_epoch:epoch,first,last,latest} of groups) {
    if (actor && actor.workspace_id!==workspace) continue;
    // Expiry visits events in arrival order. Inspect each affected thread
    // once, even when its expiring turns span many pages of raw content.
    if (change.operation==="retention") {
      const key=JSON.stringify([workspace,agent,thread,epoch]);
      if (change.checked.has(key)) continue;
      change.checked.add(key);
    }
    // Three later turns visible to an unedited reply put all retiring
    // turns outside its lookback. Keep backfills, edits and clock ties
    // that cannot be ruled out this way. Expiry can touch further pages.
    const limit=change.operation==="retention" ? null : store.one(`SELECT max(seq) AS seq,
        max(accepted_at) AS accepted,max(occurred_at) AS occurred FROM (
      SELECT rowid AS seq,accepted_at,occurred_at FROM memory_events INDEXED BY memory_thread_lookup
      WHERE workspace_id=? AND agent_id=? AND thread_id=? AND reset_epoch=? AND operation='upsert'
        AND role IN ('user','assistant') AND rowid>? AND accepted_at>=?
      ORDER BY accepted_at,rowid LIMIT 3
    ) HAVING count(*)=3`,workspace,agent,thread,epoch,last,latest);
    // At expiry require the assistant source's live binding, credential
    // and private read/write grants. Other operations use the active actor.
    let after=first, previous="";
    while (true) {
      const page=store.all(`SELECT e.rowid AS seq,${originColumns},e.occurred_at,e.reset_epoch,e.companion_curation,
          s.memory_id,s.roots_json,s.excerpt,${ownedRoot},m.predicate AS view_predicate,m.subject,m.object,
          EXISTS (SELECT 1 FROM memory_grants g WHERE g.principal_id=b.principal_id AND g.action='read' AND g.scope='user:alex') AS shared
        FROM memory_events e INDEXED BY memory_conversation_event
        CROSS JOIN memory_heads h ON h.workspace_id=e.workspace_id AND h.client_id=e.client_id AND h.event_id=e.event_id
          AND h.event_pk=e.id AND h.revision=e.revision
        CROSS JOIN credentials c ON c.id=coalesce(?,e.credential_id) AND c.principal_id=coalesce(?,e.principal_id) AND c.revoked_at IS NULL
        CROSS JOIN principals p ON p.id=c.principal_id AND p.workspace_id=e.workspace_id
        CROSS JOIN memory_bindings b ON b.principal_id=p.id AND b.workspace_id=e.workspace_id AND b.agent_id=e.agent_id
        CROSS JOIN memory_grants r ON r.principal_id=p.id AND r.scope=e.author_id AND r.action='read'
        CROSS JOIN memory_grants w ON w.principal_id=p.id AND w.scope=e.author_id AND w.action='write'
        CROSS JOIN memory_supports s INDEXED BY memory_support_event ON s.event_pk=e.id
        CROSS JOIN memories m ON m.id=s.memory_id
        WHERE e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=?
          AND e.role='assistant' AND e.author_id=? AND e.operation='upsert' AND e.companion_curation=1 AND e.status='processed'
          AND e.rowid>=? AND (e.rowid,s.memory_id)>(?,?)
          AND (e.revision<>1 OR e.rowid<=coalesce(?,e.rowid) OR e.accepted_at<? OR e.occurred_at<?)
          AND m.workspace_id=e.workspace_id AND m.scope=e.author_id AND m.kind='episode' AND m.derived=0
          AND m.predicate IN (SELECT value FROM json_each(?)) AND m.confidence>=0.5 AND s.excerpt IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM memory_view_exclusions v WHERE v.memory_id=m.id AND v.event_pk=e.id)
        ORDER BY e.rowid,s.memory_id LIMIT 32`,actor?.credential_id??null,actor?.id??null,workspace,agent,thread,epoch,"agent:"+agent,
        after,after,previous,limit?.seq??null,limit?.accepted??null,limit?.occurred??null,JSON.stringify(viewpointPredicates));
      for (const s of page) {
        if (!s.excerpt || multipartEpisode(s)) continue;
        const {supported}=sourceConversation(store,s,s.shared ? [s.author_id,"user:alex"] : [s.author_id]);
        if (!supported(s.content==null ? {...s,content:s.excerpt} : s)) continue;
        const rechecking=change.operation==="reprocess" && retiring.has(s.id);
        if (directedLegacyView(store,s,{workspace,agent,recordedAt,supported},rechecking ? undefined : affected))
          store.run("INSERT INTO memory_view_exclusions VALUES (?,?,?,?)",s.memory_id,s.id,change.operation,recordedAt);
      }
      if (page.length<32) break;
      after=page.at(-1).seq;
      previous=page.at(-1).memory_id;
    }
  }
}
