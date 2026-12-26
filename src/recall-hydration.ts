import { sourceInScope } from "./event-effects.ts";
import { availableSourceSQL } from "./memory-truth.ts";
import { originalStatusNotification, communicationRole } from "./memory-admission.ts";
import type { Store } from "./store.ts";

// Internal columns for speaker and dependency checks. Never serialize this
// shape or use an event's raw content in a model-facing support.
export const sourceReferences = "EXISTS (SELECT 1 FROM memory_source_references ref WHERE ref.event_pk=e.id) AS has_references";
export const preferenceSource = "EXISTS (SELECT 1 FROM memory_preference_sources p WHERE p.event_pk=e.id) AS preference_source";
// Keep the raw prefix bounded. SQLite substr() can also stop early at
// an embedded NUL, so compare with the original instead of counting chars.
export const sourcePreview = (alias: "e" | "x") =>
  `substr(${alias}.content,1,512) AS content,${alias}.content IS NOT substr(${alias}.content,1,512) AS content_clipped`;
export const originColumns = `e.id,e.workspace_id,e.agent_id,e.thread_id,e.role,e.author_id,e.client_id,e.event_id,${sourceReferences},
  (${availableSourceSQL("e.id")}) AS source_available,
  e.operation,e.accepted_at,e.status,${sourcePreview("e")},e.metadata_json,e.causal_json,e.roots_json AS source_roots`;

export const ownedRoot = `EXISTS (SELECT 1 FROM memory_roots r
  WHERE r.workspace_id=e.workspace_id AND r.root_id=json_extract(s.roots_json,'$[0]')
  AND r.owner_event_pk=e.id AND r.forgotten_at IS NULL) AS own_root`;

export function supportRow(s: any) {
  return {
    excerpt: s.excerpt, event_id: s.event_id, job_id: s.job_id, client_id: s.client_id,
    revision: s.revision, agent_id: s.agent_id, role: s.role, author_id: s.author_id,
    occurred_at: s.occurred_at, observed_at: s.observed_at, accepted_at: s.accepted_at, evidence_root_ids: JSON.parse(s.roots_json),
  };
}

export type Evidence = {
  raw: any;
  target: {entity_id: string | null} | null;
  hasChange: boolean;
  hasCorrection: boolean;
  hasDemotion: boolean;
  hasLineage: boolean;
  hasSubjectAlias: boolean;
  hasTargetAlias: boolean;
  origins: any[];
  supports: ReturnType<typeof supportRow>[];
};

// Stage a bounded group of scoped candidates for ONE synchronous read. No
// admission decision is cached. If an edge exists, the ordinary bitemporal
// and audience rules still decide whether that edge is effective. Drop the
// entire batch before the final authorization and evidence rechecks.
export class EvidenceBatch {
  private rows = new Map<string, Evidence>();
  constructor(private store: Store, private workspace: string, private scopes: string[], private at: string) {}
  get(id: string) { return this.rows.get(id); }
  clear() { this.rows.clear(); }

  prime(rows: {id: string}[], alreadyLoaded=false) {
    const ids = [...new Set(rows.map(r => r.id))].filter(id => !this.rows.has(id));
    if (ids.length < 4) return;
    const eligible: string[] = [];
    const flags = this.store.all(`SELECT ${alreadyLoaded ? "m.id" : "m.*"},t.memory_id AS has_target,t.entity_id AS target_id,
      EXISTS (SELECT 1 FROM memory_changes c WHERE c.target_id=m.id) AS has_change,
      EXISTS (SELECT 1 FROM memory_changes c WHERE c.replacement_id=m.id) AS has_correction,
      EXISTS (SELECT 1 FROM memory_admission_demotions d WHERE d.memory_id=m.id) AS has_demotion,
      EXISTS (SELECT 1 FROM memory_lineage l WHERE l.child_id=m.id) AS has_lineage,
      EXISTS (SELECT 1 FROM memory_entity_equivalences q WHERE q.scope=m.scope AND q.entity_id=m.subject_id) AS subject_alias,
      EXISTS (SELECT 1 FROM memory_entity_equivalences q WHERE q.scope=m.scope AND q.entity_id=t.entity_id) AS target_alias
      FROM json_each(?) keys CROSS JOIN memories m ON m.id=keys.value
      LEFT JOIN memory_entity_targets t ON t.memory_id=m.id
      WHERE m.workspace_id=? AND m.scope IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids), this.workspace, JSON.stringify(this.scopes));
    for (const {has_target,target_id,has_change,has_correction,has_demotion,has_lineage,subject_alias,target_alias,...raw} of flags) {
      this.rows.set(raw.id, {
        raw: alreadyLoaded ? undefined : raw, target: has_target ? {entity_id:target_id} : null,
        hasChange: !!has_change, hasCorrection: !!has_correction, hasDemotion: !!has_demotion, hasLineage: !!has_lineage,
        hasSubjectAlias: !!subject_alias, hasTargetAlias: !!target_alias, origins: [], supports: [],
      });
      eligible.push(raw.id);
    }
    if (!eligible.length) return;
    const sources = this.store.all(`SELECT s.memory_id,s.roots_json,s.excerpt,${originColumns},e.revision,e.occurred_at,e.observed_at,
      j.id AS job_id,${ownedRoot},${preferenceSource},
      EXISTS (SELECT 1 FROM memory_alias_sources a WHERE a.event_pk=e.id AND a.workspace_id=e.workspace_id
        AND a.scope=m.scope AND a.entity_id=m.subject_id AND a.alias=lower(m.subject)) AS direct_subject
      FROM json_each(?) keys CROSS JOIN memory_supports s ON s.memory_id=keys.value
      CROSS JOIN memories m ON m.id=s.memory_id
      CROSS JOIN memory_events e ON e.id=s.event_pk
      CROSS JOIN memory_heads h INDEXED BY memory_head_event ON h.event_pk=e.id
      CROSS JOIN memory_jobs j ON j.id=e.job_id AND j.event_pk=e.id
      WHERE e.accepted_at<=? AND e.operation='upsert' AND e.status NOT IN ('forgotten','deleted','superseded')
        AND source_available AND ${sourceInScope("m.scope")} ORDER BY keys.key,s.event_pk,j.id`, JSON.stringify(eligible),this.at);
    for (const row of sources) {
      const batch = this.rows.get(row.memory_id)!;
      if (!communicationRole(row.role) || originalStatusNotification(this.store,row)) continue;
      batch.origins.push(row);
      batch.supports.push(supportRow(row));
    }
  }
}
