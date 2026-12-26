import { currentJobs } from "./connector.ts";
import { Memory } from "./memory.ts";
import { type Actor, hash, now } from "./store.ts";
import { fail, integer, text, timestamp } from "./errors.ts";
import { activeChanges, approvedChangeSQL, currentCommunication } from "./memory-truth.ts";
import { redact } from "./inference.ts";
import { conversationRead } from "./recall-conversation.ts";
import { audienceFilter, indexedCandidates } from "./memory-index.ts";
import { isGuestSubject, companionPredicates, isCompanionPredicate } from "./companion-contract.ts";

// A synchronous, read-only projection. No model calls, recall feedback, intake
// promotion or alternate authorization path lives in this module.
type Lookup = {id:string} | {question:string};
function selectGraph(memory: Memory, actor: Actor, body: any, lookup?: Lookup) {
  const allowed = memory.authorize(actor, body.agent_id);
  let scopes = allowed;
  if (body.scopes !== undefined) {
    if (!Array.isArray(body.scopes) || !body.scopes.length || body.scopes.some((s: unknown) => typeof s !== "string"))
      fail(400, "invalid_request", "scopes must be a nonempty string array");
    if (body.scopes.some((s: string) => !allowed.includes(s)))
      fail(403, "memory_grant_required", "Every requested scope must be authorized");
    scopes = [...new Set<string>(body.scopes)];
  }
  const at = now();
  const valid_at = body.valid_at === undefined ? at : timestamp(body.valid_at, "valid_at");
  const recorded_at = body.recorded_at === undefined ? at : timestamp(body.recorded_at, "recorded_at");
  if (body.include_history !== undefined && typeof body.include_history !== "boolean")
    fail(400, "invalid_request", "include_history must be boolean");
  const include_history = body.include_history === true;
  const limit = integer(body.limit, "limit", 1, 100, 60);
  const query = body.query === undefined || body.query === "" ? "" : text(body.query, "query", 300).trim();
  // Exact-label navigation is scope-qualified; never pool equal labels across scopes.
  let focus: {scope:string,label:string} | undefined;
  if (body.focus !== undefined) {
    if (!body.focus || typeof body.focus !== 'object' || Array.isArray(body.focus)) fail(400, 'invalid_request', 'focus must be an object');
    const scope = text(body.focus.scope, 'focus.scope', 300);
    if (!scopes.includes(scope)) fail(403, 'memory_grant_required', 'Focus scope must be selected and authorized');
    focus = {scope, label:text(body.focus.label, 'focus.label', 16000)};
  }
  const offset = integer(body.offset, 'offset', 0, 1900, 0);
  const store = memory.store;
  // Protected model clients see the owner audience. Apply it before
  // pagination, canonicalization, type inference and source expansion.
  // Operators retain the existing grant-scoped inspection view.
  const owner = body.owner_view===true;
  const audience = owner ? conversationRead(store,actor.workspace_id,body.agent_id,"",
    recorded_at,true,false,false,scopes.includes("user:alex")) : undefined;
  const proof = audience ?? conversationRead(store,actor.workspace_id,body.agent_id,"",recorded_at,false,false,false);
  const permitted = (row:any) => (!owner || !isCompanionPredicate(row.predicate)) && proof.visible(row);
  const ranked = lookup && "question" in lookup;
  // indexedCandidates applies its own audience prefilter.
  const restricted = ranked ? {sql:"",params:[]} : audienceFilter(store,actor.workspace_id,owner ? "owner" : undefined);
  const slots = scopes.map(() => "?").join(",");
  // Bound synchronous inspection work independently of the display limit. Search
  // is literal, not SQL wildcard syntax. Disclose candidate exhaustion honestly.
  // Server-only lookups always start inside the authorized scope set. Use
  // Atlas's lexical ranking for questions, then apply the same full evidence
  // checks as graph browsing. An exact citation must work off the first page.
  const exact = lookup && "id" in lookup ? lookup : undefined;
  const rows = ranked
    ? indexedCandidates(store, actor.workspace_id, scopes, lookup.question,
        undefined, undefined, 96, companionPredicates, "", "owner")
    : store.all(
    `SELECT * FROM memories m WHERE workspace_id=? AND scope IN (${slots}) AND recorded_from<=? AND valid_from<=?
     ${exact ? "AND m.id=?" : ""}
     ${restricted.sql}
     ${owner ? "AND predicate NOT IN (SELECT value FROM json_each(?))" : ""}
     AND (?='' OR instr(lower(subject||' '||predicate||' '||object),lower(?))>0)
     AND (?='' OR (scope=? AND (subject=? COLLATE NOCASE OR object=? COLLATE NOCASE)))
     ORDER BY recorded_from DESC,id LIMIT 2001`,
    actor.workspace_id, ...scopes, recorded_at, valid_at, ...(exact ? [exact.id] : []), ...restricted.params,
    ...(owner ? [JSON.stringify(companionPredicates)] : []), query, query,
    focus?.scope ?? '', focus?.scope ?? '', focus?.label ?? '', focus?.label ?? '',
  );
  let truncated = rows.length > 2000;
  const visible: any[] = [];
  for (const m of rows.slice(0, 2000)) {
    if (m.recorded_from > recorded_at || m.valid_from > valid_at || !permitted(m)) continue;
    const effective = memory.effective(m, valid_at, recorded_at,audience?.local);
    if (effective) {
      // Connector results and citation pages can only show current,
      // supported, uncontested claims. Skip before counting the result limit.
      if (lookup && (effective.conflict || !effective.supports?.length || isGuestSubject(effective.subject))) continue;
      visible.push({ ...effective, status: effective.conflict ? "conflict" : "active" });
    } else if (!lookup && include_history && memory.admitted(m, recorded_at)) {
      const supports = memory.support(m, recorded_at);
      if (!supports.length) continue;
      const changes = activeChanges(store,m.id,recorded_at);
      const representation=changes.filter(c=>['superseded','restored'].includes(c.type)).at(-1);
      const invalidation = changes.find((c) => ["correction", "retraction"].includes(c.type)) ?? (representation?.type==='superseded'?representation:null);
      let end = m.valid_to;
      for (const c of changes) if (c.type === "state_change" && (!end || c.effective_at < end)) end = c.effective_at;
      // A derived assertion whose lineage is no longer effective is not a
      // historical truth merely because its own validity interval is open.
      const status = invalidation ? (invalidation.type === "correction" ? "corrected" : invalidation.type === 'superseded' ? 'superseded' : "retracted") : end && end <= valid_at ? "historical" : "inactive_lineage";
      visible.push({ ...m, valid_to: end, supports, status, historical_start_unknown:status==='historical'&&(end<=m.valid_from||changes.some(c=>c.type==='start_unknown')) });
    }
    if (visible.length > offset + limit) break;
  }
  const hasMore = visible.length > offset + limit;
  if (hasMore) truncated = true;
  const selected = visible.slice(offset, offset + limit);
  return { selected, scopes, allowed, valid_at, recorded_at, audience, permitted, owner,
    focus, offset, limit, hasMore, truncated, candidateScanTruncated: rows.length > 2000 };
}

// Connector lookups need only live claims. Do not expand them to an
// operator graph with source excerpts, past versions or intake diagnostics.
export function ownerClaims(memory: Memory, actor: Actor, agent: string, scopes: string[], lookup: Lookup, limit: number) {
  return selectGraph(memory, actor, {agent_id:agent, scopes, owner_view:true, limit}, lookup).selected;
}

export function memoryGraph(memory: Memory, actor: Actor, body: any, lookup?: {id:string}) {
  const { selected, scopes, allowed, valid_at, recorded_at, audience, permitted, owner,
    focus, offset, limit, hasMore, candidateScanTruncated, truncated:selectionTruncated } =
    selectGraph(memory, actor, body, lookup);
  let truncated = selectionTruncated;
  const store = memory.store;
  const nodes = new Map<string, any>();
  const node = (m: any, label: string, entity?: string) => {
    if(entity && !isCompanionPredicate(m.predicate) && !(entity===m.subject_id && isGuestSubject(m.subject))){
      entity=memory.canonicalEntity(actor.workspace_id,m.scope,entity,recorded_at,[],audience?.local);
      label=store.one('SELECT canonical FROM memory_entities WHERE id=?',entity).canonical;
    }
    const id = (entity ? "entity:" : "literal:") + hash(JSON.stringify([actor.workspace_id, m.scope, entity ?? label]));
    if (!nodes.has(id)) nodes.set(id, { id, label, kind: entity ? "entity" : "literal", scope: m.scope, types:[] });
    return id;
  };
  const edges = selected.map((m) => {
    const source = node(m, m.subject, m.subject_id);
    // Exact canonical identity only, recorded and supported in this scope.
    // An entity in a private/other scope cannot change the public node's kind.
    const targets = store.all(
      "SELECT * FROM memories WHERE workspace_id=? AND scope=? AND subject=? AND recorded_from<=? AND valid_from<=? ORDER BY id LIMIT 101",
      actor.workspace_id, m.scope, m.object, recorded_at, valid_at,
    );
    const targetEntity = targets.slice(0, 100).find((t) => !isGuestSubject(t.subject) && permitted(t) && memory.admitted(t, recorded_at) && memory.support(t, recorded_at).length > 0);
    if (targets.length > 100) truncated = true;
    // Explicit typed targets are supported by this very edge, including when
    // the target has never been a subject. Legacy rows keep exact-only lookup.
    const explicit = store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?',m.id);
    const target = node(m, m.object, explicit ? explicit.entity_id ?? undefined : targetEntity?.subject_id);
    const supports = m.supports ?? memory.support(m, recorded_at);
    const info=memory.entityInfo(m,valid_at,recorded_at,undefined,undefined,permitted);
    for(const [nodeId,labels] of [[source,info.subjectTypes],[target,info.objectTypes]] as [string,string[]][]) {
      const n=nodes.get(nodeId);
      if(n.kind==='entity')for(const label of labels)if(!n.types.some((t:any)=>t.label===label&&t.relation_id===m.id))n.types.push({label,relation_id:m.id,status:m.status,basis:'source_relation'});
    }
    const versions = store.all("SELECT version,reason,recorded_at FROM memory_versions WHERE memory_id=? AND scope=? AND recorded_at<=? AND snapshot_json IS NOT NULL ORDER BY version DESC LIMIT 21", m.id, m.scope, recorded_at);
    return {
      id: m.id, source, target, predicate: m.predicate, object: m.object, scope: m.scope, kind: m.kind,
      valid_from: m.valid_from, valid_to: m.valid_to, recorded_from: m.recorded_from,
      status: m.status, confidence: m.confidence, importance: m.importance,
      ...(m.historical_start_unknown ? {historical_start_unknown:true} : {}),
      sources: supports.slice(0, 20).map((s: any) => ({ ...s, excerpt: s.excerpt ? redact(s.excerpt).slice(0, 2000) : null })),
      sources_truncated: supports.length > 20,
      versions: versions.slice(0, 20), versions_truncated: versions.length > 20,
    };
  });
  const selectedIds = new Set(selected.map((m) => m.id));
  let changesTruncated = false;
  const changes = selected.flatMap((m) => {
    const rows = store.all(
      `SELECT c.id,c.type,c.target_id,c.replacement_id,c.effective_at,c.recorded_at,c.event_pk,
         i.recorded_at AS invalidated_at,i.reason_code AS invalidation_reason,j.event_pk AS repair,
         e.event_id,e.client_id,e.revision,e.role,e.author_id,e.agent_id
       FROM memory_changes c JOIN memory_events e ON e.id=c.event_pk
       LEFT JOIN memory_change_invalidations i ON i.change_id=c.id AND i.recorded_at<=?
       LEFT JOIN memory_jobs j ON j.id=i.job_id
       WHERE c.target_id=? AND c.recorded_at<=? AND ${approvedChangeSQL} ORDER BY c.recorded_at DESC,c.id LIMIT 21`,
      recorded_at, m.id, recorded_at, recorded_at,
    );
    if (rows.length > 20) changesTruncated = true;
    return rows.filter(row=>currentCommunication(store,row.event_pk,m.scope)).slice(0,20)
      .map(({event_pk,repair,...row})=>repair&&!currentCommunication(store,repair,m.scope)
        ? {...row,invalidated_at:null,invalidation_reason:null} : row);
  }).map((c) => ({ ...c, replacement_id: selectedIds.has(c.replacement_id) ? c.replacement_id : null }))
    .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at) || a.id.localeCompare(b.id));
  // Diagnostics deliberately cover only the caller-bound agent, never private
  // intake from another agent even when shared curated memory is readable.
  const jobs=owner ? [] : currentJobs(memory,actor,body.agent_id,scopes);
  const client=owner ? null : store.one("SELECT client_id FROM memory_connectors WHERE principal_id=?",actor.id);
  const processing=owner ? {agent_id:body.agent_id, jobs:[], note:"Intake diagnostics omitted from the owner view."} : {
    agent_id:body.agent_id,client_id:client?.client_id??null,capture:client?"attested":"legacy",
    jobs:jobs.map(({status,n,oldest_at})=>({status,count:n,oldest_at})),
    last_accepted_at:jobs.map(row=>row.last_at).sort().at(-1)??null,
    note:"Current jobs for this agent in the selected scopes. A completed job can produce zero facts.",
  };
  return { nodes: [...nodes.values()], edges, changes: changes.slice(0, 200), snapshot: { valid_at, recorded_at }, truncated: truncated || changesTruncated || changes.length > 200,
    page: {offset, returned:selected.length, next_offset:hasMore && offset + limit <= 1900 ? offset + limit : null, candidate_scan_truncated:candidateScanTruncated},
    focus:focus ?? null,
    scopes, available_scopes: allowed, processing,
    limits: { edges: limit, candidate_scan: 2000, sources_per_edge: 20, versions_per_edge: 20, changes: 200 },
  };
}
