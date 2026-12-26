import type {Store} from "./store.ts";

// A generated identity is never a reference, even if another client
// happens to use that string for a bare event ID. Explicit legacy roots
// are resolved again at digestion. A matching source may have arrived
// since capture. Follow the same edges for audience and withdrawal.
const generated=(alias:"e"|"prior"|"b")=>
  `${alias}.roots_json=json_array(${alias}.client_id||':'||${alias}.event_id)`;
export const fixedRootSQL=(alias:"e"|"b")=>
  `(${generated(alias)} OR ${alias}.client_id='mcp' OR json_extract(${alias}.roots_json,'$[0]') GLOB 'connect:*')`;
export const declaredLinks = `
  CROSS JOIN json_each(json_array(
    CASE WHEN ${fixedRootSQL("b")}
      THEN '[]' ELSE b.roots_json END,
    CASE WHEN b.role IN ('assistant','inter_agent') THEN b.causal_json ELSE '[]' END
  )) field
  CROSS JOIN json_each(field.value) edge`;

// Qualified IDs take precedence. Never break ties by row order. A
// custom root without a matching event is a valid independent identity.
// An unresolved causal parent or an ambiguous ID cannot authorize sharing.
export const declaredParent = `(
  SELECT CASE
    WHEN count(*)=0 AND field.key=0 THEN b.id
    WHEN count(*)=1 THEN min(event_pk)
    WHEN sum(qualified)=1 THEN max(event_pk) FILTER (WHERE qualified=1)
  END FROM (
    SELECT event_pk,1 AS qualified FROM memory_heads h
      WHERE h.workspace_id=b.workspace_id AND h.client_id||':'||h.event_id=edge.value
    UNION ALL SELECT event_pk,0 FROM memory_heads h
      WHERE h.workspace_id=b.workspace_id AND h.event_id=edge.value
    ORDER BY qualified DESC LIMIT 2
  )
)`;

// A direct REST message can reuse a root, or name a message which in
// turn borrowed all its roots. A historical edit may also predate the
// audience marker and turn curation off. Follow the previous revision
// using its retained identity, even after the original body expired.
// UNION deduplicates repeated paths and cycles. A missing row or an
// oversized proof cannot authorize sharing. Most messages use the fast
// path with one generated root and no previous revision.
export const privateCapture = (row:"e"|"prior") => `CASE
  WHEN ${row}.client_id='mcp' OR ${row}.companion_curation=1 THEN 1
  WHEN ${row}.revision>1 OR NOT (${generated(row)})
    OR EXISTS(SELECT 1 FROM memory_source_references r WHERE r.event_pk=${row}.id)
    OR (${row}.role IN ('assistant','inter_agent') AND ${row}.causal_json<>'[]')
    OR NOT EXISTS(SELECT 1 FROM memory_roots r WHERE r.owner_event_pk=${row}.id
      AND r.workspace_id=${row}.workspace_id)
  THEN (WITH RECURSIVE origins(id) AS (
    VALUES(${row}.id)
    UNION SELECT r.source_pk FROM origins a CROSS JOIN memory_source_references r ON r.event_pk=a.id
    UNION SELECT r.owner_event_pk FROM origins a CROSS JOIN memory_events b ON b.id=a.id
      CROSS JOIN json_each(b.roots_json) edge
      CROSS JOIN memory_roots r ON r.workspace_id=b.workspace_id AND r.root_id=edge.value
      WHERE r.owner_event_pk<>b.id
    UNION SELECT ${declaredParent} FROM origins a CROSS JOIN memory_events b ON b.id=a.id
      ${declaredLinks}
    UNION SELECT v.id FROM origins a CROSS JOIN memory_events b ON b.id=a.id
      CROSS JOIN memory_events v ON v.id=(
        SELECT old.id FROM memory_events old WHERE old.workspace_id=b.workspace_id AND old.client_id=b.client_id
          AND old.event_id=b.event_id AND old.revision<b.revision ORDER BY old.revision DESC LIMIT 1
      ) WHERE b.revision>1
    LIMIT 513
  ) SELECT count(*)>512 OR max(COALESCE(c.visibility!='shared',p.client_id='mcp' OR p.companion_curation=1,1))
    FROM origins a LEFT JOIN memory_events p ON p.id=a.id AND p.workspace_id=${row}.workspace_id
      AND p.principal_id=${row}.principal_id
    LEFT JOIN memory_event_controls c ON c.event_pk=p.id)
  ELSE 0 END`;

// Older manual captures and companion messages can lack a control row.
// Their assertions, aliases and corrections have the same audience as the
// source. An explicit control wins, including on an enrolled connector
// whose client happens to be named "mcp".
export const eventVisibility = `COALESCE(
  (SELECT ctl.visibility FROM memory_event_controls ctl WHERE ctl.event_pk=e.id),
  CASE WHEN ${privateCapture('e')} THEN 'private' END)`;

// No control on an ordinary direct capture leaves the original grants in
// charge. Scope must be checked per witness, including after raw expiry.
export const sourceInScope = (scope:"m.scope"|"?") =>
  `COALESCE(${eventVisibility}=CASE ${scope}
    WHEN 'agent:'||e.agent_id THEN 'private'
    WHEN 'user:alex' THEN 'shared' WHEN 'business:alex' THEN 'shared'
    ELSE 'unauthorized' END,1)`;

// Revisions, withdrawal and diagnostics must account for every scope in
// which the source has effects, even after a direct support is repaired.
const effects = [
  ["memory_supports x JOIN memories m ON m.id=x.memory_id", "x.event_pk", "m"],
  ["memory_changes x JOIN memories m ON m.id=x.target_id", "x.event_pk", "m"],
  ["memory_alias_sources x", "x.event_pk", "x"],
  ["memory_entity_equivalences x", "x.event_pk", "x"],
  ["memory_entity_equivalence_invalidations x", "x.event_pk", "x"],
  ["memory_entity_equivalence_invalidations x", "x.repair_event_pk", "x"],
] as const;

// workerd rejects compound SELECTs with six terms. Keep fact and identity
// lookups in subqueries under that limit even when both invalidation IDs apply.
function combine(terms: string[], operator: " UNION " | " UNION ALL ") {
  return [terms.slice(0,2),terms.slice(2)].map(group =>
    `SELECT * FROM (${group.join(operator)})`
  ).join(operator);
}

const scopeQuery = combine(effects.map(([from, event, row]) =>
  `SELECT ${row}.scope FROM ${from} WHERE ${event}=?`
)," UNION ");

export function effectScopes(s: Store, event: string): string[] {
  return s.all(scopeQuery, ...effects.map(() => event)).map(row => row.scope);
}

// Jobs and individual events can use the indexed event ID.
export function permittedEffects(scopes: string[]) {
  if (!scopes.length) return {where:"0", params:[]};
  const keys = scopes.map(() => "?").join(",");
  const where = effects.map(([from, event, row]) =>
    `NOT EXISTS(SELECT 1 FROM ${from} WHERE ${event}=e.id AND ${row}.scope NOT IN (${keys}))`
  ).join(" AND ");
  return {where, params:effects.flatMap(() => scopes)};
}

export function privateEffects() {
  return effects.map(([from, event, row]) =>
    `EXISTS(SELECT 1 FROM ${from} WHERE ${event}=e.id AND ${row}.scope GLOB 'agent:*')`
  ).join(" OR ");
}

// Freshness counts every head. Read the affected IDs once per denied
// scope using the workspace indexes. All six event columns are NOT NULL.
export function excludeSharedEffects(personal:boolean,business:boolean,workspaceParameter:number) {
  if(personal && business) return "";
  const denied = [personal ? "" : "'user:alex'", business ? "" : "'business:alex'"].filter(Boolean).join(",");
  const ids = combine(effects.map(([from,event,row]) =>
    `SELECT ${event} FROM ${from} WHERE ${row}.workspace_id=?${workspaceParameter} AND ${row}.scope IN (${denied})`
  )," UNION ALL ");
  return `AND e.id NOT IN (${ids})`;
}
