import type { Memory } from "./memory.ts";
import { createHash, timingSafeEqual } from "node:crypto";
import { canonical, hash, now, type Store } from "./store.ts";
import { ApiError, fail } from "./errors.ts";

// Ordinary row tables only. FTS5 shadow tables are rebuilt, and vector buckets
// are deterministically recreated by Store.run while memories are imported.
// Short-lived memory_connector_upgrades approvals do not transfer to a new authority.
export const MIGRATION_TABLES = [
  "workspaces", "principals", "credentials", "projects", "spaces", "grants",
  "sources", "revisions", "jobs", "facts", "supports", "idempotency", "audit",
  "memory_bindings", "memory_connectors", "memory_connector_epochs", "memory_grants", "memory_events", "memory_roots", "memory_heads",
  "memory_event_controls", "memory_jobs", "memory_entities", "memory_aliases", "memories", "memory_supports", "memory_view_exclusions",
  "memory_source_references", "memory_preference_sources", "memory_request_witnesses", "memory_request_exclusions",
  "memory_lineage", "memory_changes", "memory_change_invalidations", "memory_episode_change_jobs", "memory_versions",
  "memory_recalls", "memory_delivery_links", "memory_reply_receipts", "memory_feedback", "memory_scoped_aliases", "memory_alias_sources",
  "memory_entity_targets", "memory_entity_equivalences",
  "memory_entity_equivalence_invalidations", "memory_reconciliations",
  "memory_admission_reviews", "memory_admission_demotions", "memory_reprocess_requests",
  "memory_reconsider_requests", "memory_event_admissions", "memory_jev_routes",
  "memory_chunk_progress", "memory_curation_metrics", "memory_conversation_focus",
  "memory_schedule_clock", "memory_thread_schedule", "memory_provider_holds",
  "derived_brain_reset_state", "derived_brain_reset_receipts", "memory_index_meta",
] as const;

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;
const PREEXISTING = new Set([
  "memory_conversation_focus", "memory_schedule_clock",
  "derived_brain_reset_state", "memory_index_meta",
]);
const SINGLETON_UPSERT = new Set([
  "memory_conversation_focus", "memory_schedule_clock", "derived_brain_reset_state",
]);

export function migrationAuthorized(request: Request, token: string | undefined) {
  if (!token) fail(404, "not_found", "Route not found");
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const a = createHash("sha256").update(supplied).digest();
  const b = createHash("sha256").update(token).digest();
  if (a.length !== b.length || !timingSafeEqual(a, b))
    fail(401, "unauthorized", "Valid migration credential required");
}

export function migrationManifest(store: Store) {
  const tables: Record<string, unknown> = {};
  for (const table of MIGRATION_TABLES) {
    const info = store.all(`PRAGMA table_info(${quote(table)})`);
    const keys = info.filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk).map((column) => column.name);
    let identity_sha256: string | null = null;
    if (keys.length) {
      const digest = createHash("sha256");
      const selected = keys.map(quote).join(",");
      for (const row of store.all(
        `SELECT ${selected} FROM ${quote(table)} ORDER BY ${keys.map((key) => quote(key)).join(",")}`,
      )) digest.update(canonical(row)).update("\n");
      identity_sha256 = digest.digest("hex");
    } else {
      const digest = createHash("sha256");
      for (const row of store.all(`SELECT * FROM ${quote(table)} ORDER BY rowid`))
        digest.update(canonical(row)).update("\n");
      identity_sha256 = digest.digest("hex");
    }
    tables[table] = {
      count: store.one(`SELECT COUNT(*) AS n FROM ${quote(table)}`).n,
      identity_sha256,
    };
  }
  return {
    format: "atlas-migration-manifest-v1",
    tables,
    derived: {
      memory_search: store.one("SELECT COUNT(*) AS n FROM memory_search").n,
    },
    reset: store.one("SELECT epoch,reset_id,reset_at FROM derived_brain_reset_state WHERE singleton=1"),
    nonterminal_current: store.one(`SELECT COUNT(*) AS n FROM memory_jobs j
      WHERE j.status IN ('queued','running','retry')
      AND j.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)`).n,
    affected_session_events: store.one(
      "SELECT COUNT(*) AS n FROM memory_events WHERE thread_id=?",
      "20261110_114330_3ae9e980",
    ).n,
  };
}

export function ensureMigrationTables(store: Store) {
  store.db.exec(`CREATE TABLE IF NOT EXISTS atlas_migration_batches(
    table_name TEXT NOT NULL,batch_id TEXT NOT NULL,batch_sha256 TEXT NOT NULL,
    row_count INTEGER NOT NULL,applied_at TEXT NOT NULL,
    PRIMARY KEY(table_name,batch_id));`);
}

export function importMigrationBatch(store: Store, body: any) {
  const table = String(body.table ?? "");
  const batchId = String(body.batch_id ?? "");
  if (!(MIGRATION_TABLES as readonly string[]).includes(table))
    fail(400, "invalid_migration_table", "Unknown migration table");
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(batchId))
    fail(400, "invalid_migration_batch", "Invalid migration batch identity");
  const columns = body.columns, rows = body.rows;
  if (!Array.isArray(columns) || !columns.length || columns.some((c: any) => typeof c !== "string") ||
      !Array.isArray(rows) || rows.length > 500)
    fail(400, "invalid_migration_batch", "Invalid columns or row batch");
  const actualColumns = store.all(`PRAGMA table_info(${quote(table)})`).map((c) => c.name);
  if (canonical(columns) !== canonical(actualColumns))
    fail(400, "migration_schema_mismatch", "Source and destination columns differ");
  if (rows.some((row: any) => !Array.isArray(row) || row.length !== columns.length))
    fail(400, "invalid_migration_row", "Migration row shape mismatch");
  const batchSha256 = hash(canonical({ table, columns, rows }));
  if (body.batch_sha256 !== batchSha256)
    fail(400, "migration_batch_hash", "Migration batch digest mismatch");
  ensureMigrationTables(store);
  return store.transaction(() => {
    const previous = store.one(
      "SELECT * FROM atlas_migration_batches WHERE table_name=? AND batch_id=?",
      table, batchId,
    );
    if (previous) {
      if (previous.batch_sha256 !== batchSha256 || previous.row_count !== rows.length)
        fail(409, "migration_batch_conflict", "Migration batch identity was reused");
      // Replayed singleton batches still repair destination initialization
      // defaults; ordinary row batches remain pure idempotent replays.
      if (!SINGLETON_UPSERT.has(table))
        return { table, batch_id: batchId, rows: rows.length, idempotent_replay: true };
    }
    if (rows.length) {
      const conflict = SINGLETON_UPSERT.has(table)
        ? ` ON CONFLICT DO UPDATE SET ${columns.map((column) => `${quote(column)}=excluded.${quote(column)}`).join(",")}`
        : PREEXISTING.has(table) ? " ON CONFLICT DO NOTHING" : "";
      const sql = `INSERT INTO ${quote(table)} (${columns.map(quote).join(",")}) VALUES (${columns.map(() => "?").join(",")})${conflict}`;
      for (const row of rows) store.run(sql, ...row);
    }
    if (!previous)
      store.run(
        "INSERT INTO atlas_migration_batches VALUES(?,?,?,?,?)",
        table, batchId, batchSha256, rows.length, now(),
      );
    return { table, batch_id: batchId, rows: rows.length, idempotent_replay: !!previous };
  });
}

export function finalizeMigration(store: Store, expected: any) {
  store.db.exec("INSERT INTO memory_search(memory_search) VALUES('rebuild')");
  const violations = store.all("PRAGMA foreign_key_check");
  if (violations.length) fail(500, "migration_foreign_key_violation", "Migrated foreign keys are invalid");
  const quickCheck = store.one("PRAGMA quick_check");
  if (Object.values(quickCheck)[0] !== "ok")
    fail(500, "migration_integrity_failed", "Migrated SQLite quick check failed");
  const actual = migrationManifest(store);
  if (expected?.tables && canonical(expected.tables) !== canonical(actual.tables))
    throw new ApiError(409, "migration_reconciliation_mismatch", "Counts or key digests differ from the stopped source", false, {
      expected: expected.tables, actual: actual.tables,
    });
  for (const field of ["reset", "nonterminal_current", "affected_session_events"] as const)
    if (expected?.[field] !== undefined && canonical(expected[field]) !== canonical(actual[field]))
      throw new ApiError(409, "migration_reconciliation_mismatch", `${field} differs from the stopped source`, false, {
        expected: expected[field], actual: actual[field],
      });
  store.run("DROP TABLE IF EXISTS atlas_migration_batches");
  return { ...actual, quick_check: "ok", foreign_key_violations: 0 };
}

// The migration token authorizes the import, never an exemption from
// communication admission or scope grants. Keyset pages advance even when
// every row in a page is ineligible. Keep raw and historical rows untouched.
function embeddingCandidate(memory:Memory,row:any) {
  if(!row)return;
  const at=now(),active=memory.effective(row,at,at);
  if(!active)return;
  const accessible=active.supports.filter((support:any)=>{
    const actor=memory.store.one(`SELECT p.*,e.credential_id FROM memory_jobs j
      JOIN memory_events e ON e.id=j.event_pk JOIN memory_heads h ON h.event_pk=e.id
      JOIN principals p ON p.id=e.principal_id AND p.workspace_id=e.workspace_id
      JOIN credentials c ON c.id=e.credential_id AND c.principal_id=p.id AND c.revoked_at IS NULL
      WHERE j.id=? AND e.workspace_id=? AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)`,
      support.job_id,row.workspace_id);
    if(!actor)return false;
    try{
      return ["read","write"].every(action=>memory.authorize(actor,support.agent_id,action).includes(row.scope));
    }catch(e){
      if(e instanceof ApiError && [401,403].includes(e.status))return false;
      throw e;
    }
  });
  if(!accessible.length)return;
  const input=active.subject+" "+active.predicate+" "+active.object;
  const proof=hash(canonical([row.id,active.version,active.scope,input,active.valid_to,accessible]));
  return {id:row.id,input,proof};
}

export async function reembedMemories(memory:Memory) {
  const model=process.env.THE_ATLAS_EMBEDDING_MODEL??"text-embedding-3-small";
  const s=memory.store;
  let updated=0,scanned=0,cursor="";
  while(true) {
    const page=s.all(`SELECT * FROM memories WHERE id>? AND
      (embedding_model IS NULL OR embedding_model<>? OR embedding_json IS NULL) ORDER BY id LIMIT 24`,cursor,model);
    if(!page.length)break;
    cursor=page.at(-1)!.id;
    scanned+=page.length;
    const rows=page.map(row=>embeddingCandidate(memory,row)).filter(row=>row!==undefined);
    if(!rows.length)continue;
    const embedded=await memory.inference.embed(rows.map(row=>row.input));
    if(embedded.model!==model || embedded.vectors.length!==rows.length)
      throw new ApiError(503,"invalid_embedding","Hosted embedding model/count mismatch",true);
    s.transaction(()=>{
      rows.forEach((row,index)=>{
        const current=embeddingCandidate(memory,s.one("SELECT * FROM memories WHERE id=?",row.id));
        if(!current || current.proof!==row.proof)return;
        s.run("UPDATE memories SET embedding_json=?,embedding_model=? WHERE id=?",
          JSON.stringify(embedded.vectors[index]),embedded.model,row.id);
        updated++;
      });
    });
  }
  return {updated,skipped:scanned-updated,model};
}
