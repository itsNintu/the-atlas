import {possibleExerciseLine} from "../plugins/atlas-memory/scripts/discretion.ts";
import {multipartEpisode,viewpointPredicates} from "./companion-contract.ts";
import {parseSupport} from "./companion-support.ts";
import {directedView,threadDialogue,viewPredecessor,type ViewOrigin,type AffectedTurn} from "./companion-echo.ts";
import {assignedRequest,excludeRequest} from "./companion-request-exclusions.ts";
import {originalRequestSQL} from "./companion-request-source.ts";
import {effectScopes} from "./event-effects.ts";
import {automaticStatusNotification} from "./memory-admission.ts";
import {sourceConversation} from "./recall-conversation.ts";
import {originColumns,ownedRoot,sourceReferences} from "./recall-hydration.ts";
import {now,type Actor,type Store} from "./store.ts";

type View=ViewOrigin & {subject:string;view_predicate:string;object:string};
type Access={workspace:string;agent:string;recordedAt:string;supported?:(row:any)=>boolean};

// An unavailable question cannot veto a legacy reply on its own. Use the
// exact same negative test on a read and just before a source disappears.
// The latter also needs proof that the disappearing turn was actually used.
function legacyDialogue(store:Store,s:ViewOrigin,at:Access,affected?:AffectedTurn,mode:"view"|"request"|"intake"="view") {
  let touched=!affected;
  // At intake the instruction may still be waiting on its first job.
  // A legacy read continues to require a completed or captured turn.
  const statuses=mode==="intake" ? "('processed','captured','pending')" : "('processed','captured')";
  const read=(id:string)=>{
    // Check attribution, audience and dependencies before opening the
    // prompt. A complete communication check still needs its actual words.
    const row=store.one(
      `SELECT e.id,e.workspace_id,e.agent_id,e.thread_id,e.client_id,e.event_id,e.revision,
         e.role,e.author_id,e.operation,e.occurred_at,e.accepted_at,e.status,e.companion_curation,
         e.metadata_json,e.causal_json,e.roots_json AS source_roots,${sourceReferences}
         ${mode==="intake"?",e.roots_json,e.observed_at":""}
       FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
       WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=?
         AND e.operation='upsert' AND e.status IN ${statuses}
         AND e.companion_curation=1 AND length(e.content) BETWEEN 1 AND 16000
         AND e.accepted_at<=? AND e.occurred_at<=?`,
      id,at.workspace,at.agent,s.thread_id,s.reset_epoch,at.recordedAt,s.occurred_at);
    if (!row || multipartEpisode(row)) return null;
    if (mode!=="view" && (row.author_id!==(row.role==="user"?"alex":"agent:"+at.agent) ||
        store.one("SELECT 1 FROM memory_event_controls WHERE event_pk=? AND visibility<>'private'",id) ||
        effectScopes(store,id).some(scope=>scope!=="agent:"+at.agent))) return null;
    if (at.supported && !at.supported(row)) return null;
    row.content=store.one(`SELECT e.content AS original FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
      WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=?
        AND e.operation='upsert' AND e.companion_curation=1 AND e.status IN ${statuses}`,
      id,at.workspace,at.agent,s.thread_id,s.reset_epoch)?.original;
    if (!row.content || row.content.length>16000 || automaticStatusNotification(row)) return null;
    if (affected?.(row)) touched=true;
    return row;
  };
  return {read,used:()=>touched};
}

export function directedLegacyView(store:Store,s:View,at:Access,affected?:AffectedTurn) {
  const dialogue=legacyDialogue(store,s,at,affected);
  const prompt=viewPredecessor(store,s,dialogue.read,false,{recordedAt:at.recordedAt,affected});
  return dialogue.used() && !!prompt && directedView(prompt,
    {kind:"episode",subject:s.subject,predicate:s.view_predicate,object:s.object},"legacy");
}

// A performance cannot retire or dispute the assistant's own view.
// Check the exact source of the change. For the reciprocal half of a
// conflict the cited statement is on the target side. Another support
// for either memory cannot establish what this statement meant.
export function directedViewChange(store:Store,change:{type:string;target_id:string;replacement_id:string|null;event_pk:string},
    at:Access,checked?:Map<string,boolean>) {
  // One statement can close many earlier views. Only a state change
  // always cites the replacement, never the reciprocal side.
  const replacement=change.type==="state_change" && change.replacement_id;
  const key=checked && replacement && JSON.stringify([change.event_pk,replacement]);
  if (key && checked.has(key)) return checked.get(key)!;
  const witnesses=store.all(`SELECT e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,e.client_id,e.event_id,
      e.revision,e.occurred_at,e.accepted_at,m.subject,m.predicate AS view_predicate,m.object
    FROM memory_events e JOIN memory_supports s ON s.event_pk=e.id
    JOIN memories m ON m.id=s.memory_id AND m.workspace_id=e.workspace_id AND m.scope='agent:'||e.agent_id
    WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND s.memory_id IN (?,?)`,
    change.event_pk,at.workspace,at.agent,replacement || change.target_id,change.replacement_id);
  const veto=witnesses.some(s=>viewpointPredicates.includes(s.view_predicate) && directedLegacyView(store,s,at));
  if (key && checked.size<512) checked.set(key,veto);
  return veto;
}

// A private prompt can disqualify an existing source, including a
// withdrawal with no retained assertion. It can never create a rule.
export function directedLegacyRequest(store:Store,s:ViewOrigin,at:Access,affected?:AffectedTurn) {
  const dialogue=legacyDialogue(store,s,at,affected,"request");
  return assignedRequest(store,s,dialogue.read,undefined,affected) && dialogue.used();
}

// Use the eligible spoken turns even when inter-agent messages have
// filled the provider's recent context. Never expand the provider input.
export function assignedAtIntake(store:Store,s:ViewOrigin & {content:string},supported:(row:any)=>boolean,checked?:Set<any>) {
  if (!possibleExerciseLine(s.content)) return false;
  const at={workspace:s.workspace_id,agent:s.agent_id,recordedAt:s.accepted_at,supported};
  return assignedRequest(store,s,legacyDialogue(store,s,at,undefined,"intake").read,checked);
}

type Transition={operation:"forget"|"revision"|"reprocess";actor:Actor}
  | {operation:"retention";checked:Set<string>;cutoff:string};

// A stored request predating the intake check can have no memory ID
// at all. Check the event itself before an earlier instruction or an
// acknowledgment becomes unavailable. Keep unrelated evidence intact.
function preserveRequests(store:Store,at:Access,thread:string,epoch:number,first:number,
    limit:{seq:number;occurred:string}|null,actor:Actor|undefined,affected:AffectedTurn,reprocess:boolean) {
  const scope="agent:"+at.agent;
  let after=reprocess?first-1:first;
  while (true) {
    const page=store.all(`SELECT e.rowid AS seq,e.id,b.principal_id,p.withdrawal_key IS NOT NULL AS refusal,
        EXISTS (SELECT 1 FROM memory_event_controls c WHERE c.event_pk=e.id AND c.visibility='shared') AS published
      FROM memory_events e INDEXED BY memory_conversation_event
      CROSS JOIN memory_heads h ON h.event_pk=e.id
      CROSS JOIN credentials c ON c.id=coalesce(?,e.credential_id) AND c.principal_id=coalesce(?,e.principal_id) AND c.revoked_at IS NULL
      CROSS JOIN principals u ON u.id=c.principal_id AND u.workspace_id=e.workspace_id
      CROSS JOIN memory_bindings b ON b.principal_id=u.id AND b.workspace_id=e.workspace_id AND b.agent_id=e.agent_id
      CROSS JOIN memory_grants r ON r.principal_id=b.principal_id AND r.scope=? AND r.action='read'
      CROSS JOIN memory_grants w ON w.principal_id=b.principal_id AND w.scope=? AND w.action='write'
      LEFT JOIN memory_preference_sources p ON p.event_pk=e.id
      WHERE e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.reset_epoch=? AND e.rowid>?
        AND (e.revision<>1 OR e.rowid<=coalesce(?,e.rowid) OR e.occurred_at<?)
        AND e.status IN ('processed','pending','captured') AND ${originalRequestSQL}
        AND (p.withdrawal_key IS NOT NULL OR length(e.content) BETWEEN 1 AND 360 OR
          (e.content IS NULL AND EXISTS (SELECT 1 FROM memory_supports s WHERE s.event_pk=e.id)))
      ORDER BY e.rowid LIMIT 32`,actor?.credential_id??null,actor?.id??null,scope,scope,at.workspace,at.agent,thread,
      epoch,after,limit?.seq??null,limit?.occurred??null);
    for (const ref of page) {
      const grants=store.all("SELECT scope FROM memory_grants WHERE principal_id=? AND action='read'",ref.principal_id).map(g=>g.scope);
      const effects=effectScopes(store,ref.id);
      if (effects.some(s=>!grants.includes(s)) || ref.published && !effects.some(s=>s!==scope)) continue;
      const row=store.one(`SELECT ${originColumns},e.occurred_at,e.reset_epoch FROM memory_events e WHERE e.id=?`,ref.id);
      // A short line assigned for translation may only become grammatical
      // after a correction. Do not enlarge the scope of published markers.
      if (!row.source_available || multipartEpisode(row) || !ref.refusal && row.content!=null &&
          (row.content_clipped || row.content.length>360 ||
            (ref.published ? !parseSupport(row.content,at.agent) : !possibleExerciseLine(row.content)))) continue;
      const {supported}=sourceConversation(store,row,grants);
      if (supported(row) && directedLegacyRequest(store,row,{...at,supported},
          reprocess && affected(row)?undefined:affected)) excludeRequest(store,row.id);
    }
    if (page.length<32) return;
    after=page.at(-1).seq;
  }
}

// Called only inside the source writer's transaction. An instruction, a
// short acknowledgment or a go-ahead may go away before the assigned
// line does. A pending reprocess also hides its current input. Keep a
// veto on the surviving line or assistant support, never the earlier
// event ID, wording, speaker or hash.
export function preserveRoleExclusions(store:Store,ids:string[],change:Transition) {
  const actor=change.operation==="retention" ? undefined : change.actor;
  if (change.operation!=="retention" && (!actor?.id || !actor.credential_id || actor.browser_session_hash)) return;
  // Large dependency cascades must still fit a single SQLite binding.
  if (ids.length>512) {
    for (let i=0;i<ids.length;i+=512) preserveRoleExclusions(store,ids.slice(i,i+512),change);
    return;
  }
  const groups=store.all(`WITH closing AS (
    SELECT e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,min(e.rowid) AS first,
      max(e.rowid) AS last
    FROM json_each(?) keys CROSS JOIN memory_events e ON e.id=keys.value
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.operation='upsert' AND e.companion_curation=1 AND e.role IN ('user','assistant')
      AND e.status IN ('processed','captured') AND e.content IS NOT NULL
      AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
    GROUP BY e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch)
    SELECT * FROM closing g WHERE ? OR EXISTS (
      SELECT 1 FROM memory_events e INDEXED BY memory_conversation_event
      WHERE e.workspace_id=g.workspace_id AND e.agent_id=g.agent_id AND e.thread_id=g.thread_id
        AND e.reset_epoch=g.reset_epoch AND ((e.role='assistant' AND e.author_id='agent:'||g.agent_id)
          OR (e.role='user' AND e.author_id='alex')) AND e.rowid>g.first
    )`,JSON.stringify(ids),Number(change.operation==="reprocess"));
  if (!groups.length) return;
  const retiring=new Set(ids);
  const affected:AffectedTurn=change.operation==="retention"
    ? row=>row.status==="processed" && row.accepted_at<change.cutoff &&
      !store.one("SELECT 1 FROM memory_jobs WHERE event_pk=? AND status IN ('queued','running','retry','failed') LIMIT 1",row.id)
    : row=>retiring.has(row.id);
  const recordedAt=now();
  for (const {workspace_id:workspace,agent_id:agent,thread_id:thread,reset_epoch:epoch,first,last} of groups) {
    if (actor && actor.workspace_id!==workspace) continue;
    // Expiry visits events in arrival order. Inspect each affected thread
    // once, even when its expiring turns span many pages of raw content.
    if (change.operation==="retention") {
      const key=JSON.stringify([workspace,agent,thread,epoch]);
      if (change.checked.has(key)) continue;
      change.checked.add(key);
    }
    // Three later turns visible to an unedited reply put all retiring
    // turns outside its lookback. Keep backfills and edits that cannot
    // be ruled out this way. Expiry can touch further pages.
    const limit=change.operation==="retention" ? null : store.one(`SELECT max(seq) AS seq,max(occurred_at) AS occurred FROM (
      SELECT rowid AS seq,occurred_at ${threadDialogue} AND rowid>? ORDER BY rowid LIMIT 3
    ) HAVING count(*)=3`,workspace,agent,thread,epoch,last);
    preserveRequests(store,{workspace,agent,recordedAt},thread,epoch,first,limit,actor,affected,change.operation==="reprocess");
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
          AND (e.revision<>1 OR e.rowid<=coalesce(?,e.rowid) OR e.occurred_at<?)
          AND m.workspace_id=e.workspace_id AND m.scope=e.author_id AND m.kind='episode' AND m.derived=0
          AND m.predicate IN (SELECT value FROM json_each(?)) AND m.confidence>=0.5 AND s.excerpt IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM memory_view_exclusions v WHERE v.memory_id=m.id AND v.event_pk=e.id)
        ORDER BY e.rowid,s.memory_id LIMIT 32`,actor?.credential_id??null,actor?.id??null,workspace,agent,thread,epoch,"agent:"+agent,
        after,after,previous,limit?.seq??null,limit?.occurred??null,JSON.stringify(viewpointPredicates));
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
