import { currentReplySQL } from "./delivery-lineage.ts";
import { sourceInScope } from "./event-effects.ts";
import { ordinaryPosting, postingExclusions } from "./memory-schema.ts";
import type { Store } from "./store.ts";
import { guestReplySQL, hasOwner } from "./recall-conversation.ts";

// Deterministic random-hyperplane LSH. This is approximate candidate generation,
// not an exact nearest-neighbour claim. Cosine/relevance gating follows lookup.
const BANDS = 24, BITS = 8;
const planes = new Map<number, Float32Array>();
function projections(dim: number) {
  let p = planes.get(dim);
  if (!p) {
    p = new Float32Array(BANDS * BITS * dim);
    let state = 0x6d2b79f5;
    for (let i = 0; i < p.length; i++) {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      p[i] = (state >>> 0) / 0xffffffff - 0.5;
    }
    planes.set(dim, p);
  }
  return p;
}
export function vectorBuckets(vector: number[], probe = false) {
  if (!vector.length || vector.length > 8192 || vector.some(x => !Number.isFinite(x))) return [];
  const p = projections(vector.length), keys: number[] = [];
  for (let band = 0; band < BANDS; band++) {
    let code = 0;
    for (let bit = 0; bit < BITS; bit++) {
      let dot = 0, offset = (band * BITS + bit) * vector.length;
      for (let d = 0; d < vector.length; d++) dot += vector[d]! * p[offset + d]!;
      if (dot >= 0) code |= 1 << bit;
    }
    keys.push(band * 256 + code);
    if (probe) for (let bit = 0; bit < BITS; bit++) keys.push(band * 256 + (code ^ (1 << bit)));
  }
  return keys;
}
const STOP = new Set("a an the is are was were be been do does did what which who how when where why can could would should will please tell me about for of to in on at with and or it its this that my your i we you have has had she he they them their those these preference preferences".split(" "));
const ES_QUESTION = new Set("qué cuál cuáles quién quiénes cómo cuándo dónde por para en el la los las un una unos unas del de mi mis su sus se es son tengo que con".split(" "));
export function queryTerms(query: string) {
  const terms=new Set(query.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}_]+/gu)??[]);
  // Apply question stopwords only with a language signal. Short words may
  // themselves be names or identifiers in another language.
  const spanish=query.includes("¿")||[...terms].some(t=>ES_QUESTION.has(t)&&/[áéíóú]/.test(t));
  return [...terms].filter(t=>t.length>1&&!STOP.has(t)&&!(spanish&&ES_QUESTION.has(t))).slice(0,32);
}
export function syncMemoryVectorBuckets(s: Store, memoryId: string) {
  s.run("DELETE FROM memory_vector_buckets WHERE memory_id=?", memoryId);
  const memory = s.one(
    "SELECT id,workspace_id,scope,embedding_json,embedding_model FROM memories WHERE id=?",
    memoryId,
  );
  if (!memory?.embedding_json || !memory.embedding_model) return;
  let vector: number[];
  try { vector = JSON.parse(memory.embedding_json); } catch { return; }
  for (const bucket of vectorBuckets(vector))
    s.run(
      "INSERT OR IGNORE INTO memory_vector_buckets VALUES(?,?,?,?,?,?)",
      memory.id,
      memory.workspace_id,
      memory.scope,
      memory.embedding_model,
      vector.length,
      bucket,
    );
}

export function installMemoryIndex(s: Store) {
  const nativeBuckets = typeof s.db.function === "function";
  if (nativeBuckets)
    s.db.function!("atlas_memory_buckets", { deterministic: true }, (raw: any) => {
      try { return JSON.stringify(vectorBuckets(JSON.parse(raw))); } catch { return "[]"; }
    });
  // Triggers persist across opens. The SQL function exists only on the
  // connection that registers it. A Bun version change can leave either
  // an uncallable trigger or no vector writer at all. Store opens this
  // path in a transaction, so both writers switch together without a rebuild.
  if (s.storage_kind === "sqlite_wal_single_node" && s.one(`
    SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name='memories'
      AND name IN ('memory_search_insert','memory_search_update')
      AND (instr(sql,'atlas_memory_buckets(')>0)<>? LIMIT 1`, Number(nativeBuckets))) {
    s.db.exec("DROP TRIGGER IF EXISTS memory_search_insert; DROP TRIGGER IF EXISTS memory_search_update;");
  }
  const vectorInsert = nativeBuckets
    ? `INSERT INTO memory_vector_buckets SELECT new.id,new.workspace_id,new.scope,new.embedding_model,json_array_length(new.embedding_json),value FROM json_each(atlas_memory_buckets(new.embedding_json));`
    : "";
  s.db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS memory_search USING fts5(subject,predicate,object,content='memories',content_rowid='rowid',tokenize='porter unicode61');
    CREATE TABLE IF NOT EXISTS memory_vector_buckets(memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,workspace_id TEXT NOT NULL,scope TEXT NOT NULL,model TEXT NOT NULL,dimensions INTEGER NOT NULL,bucket INTEGER NOT NULL,PRIMARY KEY(memory_id,bucket));
    CREATE INDEX IF NOT EXISTS memory_bucket_lookup ON memory_vector_buckets(workspace_id,scope,model,dimensions,bucket,memory_id);
    CREATE TABLE IF NOT EXISTS memory_index_meta(version INTEGER PRIMARY KEY);
    CREATE TRIGGER IF NOT EXISTS memory_search_insert AFTER INSERT ON memories BEGIN
      INSERT INTO memory_search(rowid,subject,predicate,object) VALUES(new.rowid,new.subject,new.predicate,new.object);
      ${vectorInsert}
    END;
    CREATE TRIGGER IF NOT EXISTS memory_search_delete AFTER DELETE ON memories BEGIN
      INSERT INTO memory_search(memory_search,rowid,subject,predicate,object) VALUES('delete',old.rowid,old.subject,old.predicate,old.object);
      DELETE FROM memory_vector_buckets WHERE memory_id=old.id;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_search_update AFTER UPDATE OF subject,predicate,object,embedding_json,embedding_model,scope ON memories BEGIN
      INSERT INTO memory_search(memory_search,rowid,subject,predicate,object) VALUES('delete',old.rowid,old.subject,old.predicate,old.object);
      INSERT INTO memory_search(rowid,subject,predicate,object) VALUES(new.rowid,new.subject,new.predicate,new.object);
      DELETE FROM memory_vector_buckets WHERE memory_id=old.id;
      ${vectorInsert}
    END;
    CREATE INDEX IF NOT EXISTS memory_subject_lookup ON memories(workspace_id,scope,subject_id,recorded_from);
    CREATE INDEX IF NOT EXISTS memory_label_lookup ON memories(workspace_id,scope,subject,importance);
    CREATE INDEX IF NOT EXISTS memory_lower_subject ON memories(workspace_id,scope,lower(subject));
    CREATE INDEX IF NOT EXISTS memory_change_lookup ON memory_changes(target_id,recorded_at);
    CREATE INDEX IF NOT EXISTS memory_thread_lookup ON memory_events(workspace_id,agent_id,thread_id,accepted_at);
    CREATE TABLE IF NOT EXISTS memory_schedule_clock(singleton INTEGER PRIMARY KEY CHECK(singleton=1),sequence INTEGER NOT NULL);
    INSERT OR IGNORE INTO memory_schedule_clock VALUES(1,0);
    CREATE TABLE IF NOT EXISTS memory_thread_schedule(workspace_id TEXT NOT NULL,agent_id TEXT NOT NULL,thread_id TEXT NOT NULL,last_claim INTEGER NOT NULL,PRIMARY KEY(workspace_id,agent_id,thread_id));
    CREATE TABLE IF NOT EXISTS memory_provider_holds(provider TEXT PRIMARY KEY CHECK(provider IN ('luna','jev')),reason TEXT NOT NULL,upstream_status INTEGER NOT NULL,upstream_category TEXT NOT NULL,hold_until INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,probe_token TEXT,probe_until INTEGER);
    CREATE TABLE IF NOT EXISTS memory_chunk_progress(event_pk TEXT PRIMARY KEY REFERENCES memory_events(id),offset_chars INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_curation_metrics(job_id TEXT NOT NULL,event_pk TEXT NOT NULL,chunk_start INTEGER NOT NULL,chunk_end INTEGER NOT NULL,input_tokens INTEGER NOT NULL,input_bytes INTEGER NOT NULL,candidate_count INTEGER NOT NULL,recent_count INTEGER NOT NULL,decision_count INTEGER NOT NULL,elapsed_ms REAL NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_reprocess_requests(job_id TEXT PRIMARY KEY REFERENCES memory_jobs(id),previous_job_id TEXT NOT NULL REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),principal_id TEXT NOT NULL,reason_code TEXT NOT NULL,prompt_sha256 TEXT NOT NULL,previous_processed_at TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_event_admissions(job_id TEXT PRIMARY KEY REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),decision TEXT NOT NULL,model TEXT NOT NULL,confidence REAL NOT NULL,proof_sha256 TEXT NOT NULL,elapsed_ms REAL NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_jev_routes(id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),kind TEXT NOT NULL,target_id TEXT NOT NULL,decision TEXT NOT NULL,model TEXT NOT NULL,confidence REAL NOT NULL,proof_sha256 TEXT NOT NULL,elapsed_ms REAL NOT NULL,created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS memory_jev_route_job ON memory_jev_routes(job_id,kind,target_id);
    CREATE TABLE IF NOT EXISTS memory_admission_reviews(id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,principal_id TEXT NOT NULL,decision TEXT NOT NULL,model TEXT NOT NULL,confidence REAL NOT NULL,proof_sha256 TEXT NOT NULL,elapsed_ms REAL NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_admission_demotions(memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,review_id TEXT NOT NULL REFERENCES memory_admission_reviews(id),reason_code TEXT NOT NULL,proof_sha256 TEXT NOT NULL,recorded_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_reconsider_requests(job_id TEXT PRIMARY KEY REFERENCES memory_jobs(id),previous_job_id TEXT NOT NULL REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),principal_id TEXT NOT NULL,reason_code TEXT NOT NULL,prompt_sha256 TEXT NOT NULL,previous_captured_at TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_conversation_focus(singleton INTEGER PRIMARY KEY CHECK(singleton=1),workspace_id TEXT NOT NULL,agent_id TEXT NOT NULL,thread_id TEXT NOT NULL,remaining INTEGER NOT NULL);
    INSERT OR IGNORE INTO memory_conversation_focus VALUES(1,'','','',0);
    CREATE TABLE IF NOT EXISTS derived_brain_reset_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch INTEGER NOT NULL,reset_id TEXT,reset_at TEXT);
    INSERT OR IGNORE INTO derived_brain_reset_state VALUES(1,0,NULL,NULL);
    CREATE TABLE IF NOT EXISTS derived_brain_reset_receipts(epoch INTEGER PRIMARY KEY,reset_id TEXT NOT NULL UNIQUE,reset_at TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL);
  `);
  if (!s.one("SELECT 1 FROM memory_index_meta WHERE version=1")) {
    s.db.exec("INSERT INTO memory_search(memory_search) VALUES('rebuild');");
    if (nativeBuckets)
      s.db.exec(`INSERT OR IGNORE INTO memory_vector_buckets SELECT m.id,m.workspace_id,m.scope,m.embedding_model,json_array_length(m.embedding_json),b.value FROM memories m,json_each(atlas_memory_buckets(m.embedding_json)) b;`);
    else
      for (const row of s.all("SELECT id FROM memories")) syncMemoryVectorBuckets(s, row.id);
    s.run("INSERT INTO memory_index_meta VALUES(1)");
  }
}
type LexicalHit = { id: string; score: number };
function matchTerms(terms: string[]) {
  // queryTerms emits only letters, digits and underscores. A quoted term
  // can represent a phrase under the index's tokenizer (e.g. "works_at").
  return terms.map(t => `"${t}"`).join(" OR ");
}

// FTS5 adds each matching phrase's contribution. Adding search terms can
// change a row's score only when it matches one of those terms. The original
// top k therefore covers every unchanged score that could still win. Score
// the intersection in the same phrase order, and the new matches separately.
// Each group only needs its top k. SQLite breaks ties in binary UTF-8 order.
function expandLexical(base: LexicalHit[], original: string, extra: string, limit: number,
  ranked: (match: string) => LexicalHit[]) {
  const both = ranked(`(${original}) AND (${extra})`);
  const added = ranked(`(${extra}) NOT (${original})`);
  const changed = new Set(both.map(row => row.id));
  return [...base.filter(row => !changed.has(row.id)), ...both, ...added]
    .sort((a,b) => a.score - b.score || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
    .slice(0, limit);
}

export type Audience = { agent: string; thread: string; guest: boolean } | "owner";
const smallAudience = 256;

// Exclude foreign evidence before the LIMIT so it cannot crowd out eligible
// hits. A single qualifying support suffices here. The final read must still
// verify every support, lineage, time and grant at the point of delivery.
export function audienceFilter(s: Store, workspace: string, audience?: Audience):
  { sql: string; params: string[]; threadIds?: string; widerThreadIds?: string; ownerIds?: string } {
  // Scope and speaker must match on the same current source. This applies
  // even without a speaker restriction (ordinary recall and curation).
  const evidence = `e.workspace_id=m.workspace_id AND e.operation='upsert'
    AND e.role IN ('user','assistant','inter_agent') AND e.status NOT IN ('forgotten','deleted','superseded')
    AND EXISTS (SELECT 1 FROM memory_heads h WHERE h.event_pk=e.id)
    AND ${currentReplySQL("e.id")} AND ${sourceInScope("m.scope")}`;
  const supported = `SELECT 1 FROM memory_supports p CROSS JOIN memory_events e ON e.id=p.event_pk
    WHERE p.memory_id=m.id AND ${evidence}`;
  const scoped = { sql: ` AND EXISTS (${supported})`, params: [] };
  if (!audience) return scoped;
  const marker = "json_extract(e.metadata_json,'$.conversation_audience')";
  if (audience === "owner") {
    // A bounded probe identifies visitor-heavy workspaces where searching
    // from owner events can be cheaper than scanning all matching memories.
    const visits = `SELECT e.id FROM (
        SELECT DISTINCT agent_id,thread_id FROM memory_events INDEXED BY memory_conversation_guest
        WHERE workspace_id=? AND operation='upsert' AND role='user' AND author_id!='alex'
      ) g CROSS JOIN memory_events e INDEXED BY memory_conversation_event
        ON e.workspace_id=? AND e.agent_id=g.agent_id AND e.thread_id=g.thread_id
      UNION ALL SELECT id FROM memory_events e INDEXED BY memory_conversation_visitor
        WHERE workspace_id=? AND operation='upsert' AND role='assistant' AND ${marker}='thread'`;
    const params = [workspace,workspace,workspace];
    const count = s.one(`SELECT count(*) AS n FROM (${visits} LIMIT ${smallAudience+1})`,...params).n;
    if (!count) return scoped;
    const household = `((e.role='user' AND e.author_id='alex') OR
      (e.role!='user' AND COALESCE(${marker},'agent')='agent'
        AND NOT EXISTS (SELECT 1 FROM memory_events g INDEXED BY memory_conversation_guest
          WHERE g.workspace_id=e.workspace_id AND g.agent_id=e.agent_id AND g.thread_id=e.thread_id
            AND g.operation='upsert' AND g.role='user' AND g.author_id!='alex')))`;
    const owner = { params: [], sql: ` AND EXISTS (${supported} AND ${household})` };
    if (count > smallAudience) {
      // Seed a short list from the event indexes. Recheck the full owner
      // condition, including scope, on matching memories before the limit.
      const ownerIds = `SELECT p.memory_id FROM (
          SELECT rowid FROM memory_events INDEXED BY memory_conversation_owner
          WHERE workspace_id=? AND operation='upsert' AND role='user' AND author_id='alex'
          UNION ALL
          SELECT rowid FROM memory_events INDEXED BY memory_conversation_event
          WHERE workspace_id=? AND role IN ('assistant','inter_agent') LIMIT -1
        ) src CROSS JOIN memory_events e ON e.rowid=src.rowid
        CROSS JOIN memory_supports p INDEXED BY memory_support_event ON p.event_pk=e.id
        WHERE e.operation='upsert' AND ${household}`;
      return { ...owner, ownerIds };
    }
    return owner;
  }
  const { agent, thread, guest } = audience;
  const speaker = !guest ? "" : hasOwner(s,workspace,agent,thread)
    ? " AND e.role='user' AND e.author_id!='alex'"
    : ` AND ((e.role='user' AND e.author_id!='alex') OR
        (e.role!='user' AND ${guestReplySQL}))`;
  const fromThread = `SELECT p.memory_id FROM memory_events e INDEXED BY memory_conversation_event
    CROSS JOIN memory_supports p INDEXED BY memory_support_event ON p.event_pk=e.id`;
  const member = `e.workspace_id=? AND e.agent_id=? AND e.thread_id=?${speaker}`;
  // A small conversation is often much more selective than the query.
  // Bound the probe. Longer histories use a support seek per matching row
  // instead of enumerating the whole conversation for a rare word.
  if (s.one(`SELECT 1 FROM memory_events INDEXED BY memory_conversation_event
      WHERE workspace_id=? AND agent_id=? AND thread_id=? LIMIT 1 OFFSET ${smallAudience}`,workspace,agent,thread)) {
    const widerThreadIds = `${fromThread} WHERE ${member}`;
    return { widerThreadIds, params: [agent,thread], sql: ` AND EXISTS (${supported}
      AND e.agent_id=? AND e.thread_id=?${speaker})` };
  }
  const threadIds = `${fromThread} CROSS JOIN memories m ON m.id=p.memory_id
    WHERE ${member} AND ${evidence}`;
  return { params: [workspace,agent,thread], sql: ` AND m.id IN (${threadIds})`, threadIds };
}

// A common term can have thousands of tied BM25 scores. Estimate the
// density of a tie using only scope and predicate in a bounded sample.
// Skip a cluster too narrow to fill the window. The estimate never
// admits an ID. The actual prefix must also pass the source checks.
function tiedPrefix(s: Store, match: string, filter: string, args: string[], limit: number,
  audience: ReturnType<typeof audienceFilter>): LexicalHit[] | undefined {
  const hint = s.one(`WITH eligible AS NOT MATERIALIZED (
        SELECT m.rowid AS rid FROM memories m WHERE ${filter}
      )
      SELECT sample.score,count(*) AS n,max(sample.rid)-min(sample.rid)+1 AS width
      FROM (
        SELECT rowid AS rid,bm25(memory_search) AS score FROM memory_search
        WHERE memory_search MATCH ? LIMIT 160 OFFSET 2048
      ) sample CROSS JOIN eligible m ON m.rid=sample.rid
      GROUP BY sample.score
      HAVING count(*)>=24 AND width>=? AND EXISTS (
        SELECT 1 FROM (SELECT rowid AS rid FROM memories ORDER BY id LIMIT 32) front
        CROSS JOIN eligible m ON m.rid=front.rid
      )
      ORDER BY sample.score LIMIT 1`, ...args, match, limit);
  if (!hint) return;
  // Try twice the estimated number of IDs needed to fill the window.
  // LIMIT -1 keeps the score scan separate. The prefix is an index-only
  // read. No ID or score estimate permits us to skip the actual filters.
  const size = Math.min(2048, Math.max(192, Math.ceil(2 * limit * hint.width / hint.n)));
  const rows = s.all(`WITH hits AS (
        SELECT rowid AS rid,bm25(memory_search) AS score FROM memory_search
        WHERE memory_search MATCH ? LIMIT -1
      )
      SELECT m.id,h.score FROM hits h CROSS JOIN memories m ON m.rowid=h.rid
      WHERE (h.score<? OR h.score=? AND +h.rid IN (
        SELECT rowid FROM memories ORDER BY id LIMIT +?
      )) AND ${filter}${audience.sql}
      ORDER BY h.score,m.id LIMIT +?`, match, hint.score, hint.score, size, ...args, ...audience.params, limit);
  // Every better score was considered, even after the sample. All omitted
  // ties sort later by binary ID. A short result proves nothing, so fall
  // through to the complete search regardless of the estimate.
  return rows.length === limit ? rows : undefined;
}

export function indexedCandidates(s: Store, workspace: string, scopes: string[], query: string, vector?: number[], model?: string, limit = 96, exclude: readonly string[] = [], expansion = "", audience?: Audience) {
  if (!scopes.length || limit === 0) return [];
  const slots = scopes.map(() => "?").join(","), ids = new Set<string>(), ts = queryTerms(query);
  const allowed = exclude.length ? `AND m.predicate NOT IN (${exclude.map(() => "?").join(",")})` : "";
  const restricted = audienceFilter(s, workspace, audience);
  const { sql, params, threadIds, widerThreadIds, ownerIds } = restricted;
  const filter = `m.workspace_id=? AND m.scope IN (${slots}) ${allowed}`;
  const search = `FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
    WHERE memory_search MATCH ? AND ${filter}${sql}`;
  const skipEpisodes = postingExclusions.every(name => exclude.includes(name));
  let smallScope: boolean | undefined, smallOwner: boolean | undefined, smallOrdinary: boolean | undefined;
  const isSmallScope = () => smallScope ??= !s.one(`SELECT 1 FROM memories INDEXED BY memories_scope WHERE workspace_id=?
    AND scope IN (${slots}) LIMIT 1 OFFSET 256`, workspace, ...scopes);
  // A small thread list already checks the complete witness. Otherwise
  // try an ordered prefix for broad searches. If it fills the authorized
  // window, no later key can win. On a shortfall, repeat without a cutoff
  // before the source checks. Both orders include the unique memory ID.
  const checked = (select: string, args: (string | number)[], order: string, broad: boolean) => {
    if (threadIds) return s.all(`${select} ORDER BY ${order} LIMIT ?`,...args,limit);
    if (broad && limit > 0 && limit <= 96) {
      const rows = s.all(`WITH ranked AS (${select} ORDER BY ${order} LIMIT 192)
        SELECT m.id,m.score FROM ranked m WHERE 1${sql} ORDER BY ${order} LIMIT ?`,
        ...args,...params,limit);
      if (rows.length === limit) return rows;
    }
    return s.all(`${select}${sql} ORDER BY ${order} LIMIT ?`,...args,...params,limit);
  };
  const ranked = (match: string): LexicalHit[] => {
    // A broad posting list is cheaper to intersect with an eligible thread
    // than to issue a source lookup for every hit. Stay with per-hit seeks on
    // large threads for rare terms. Only counts leave the sample.
    const sample = !threadIds && s.one(`
      SELECT count(*) AS n,count(m.rowid) AS eligible FROM (
        SELECT rowid AS rid FROM memory_search WHERE memory_search MATCH ? LIMIT 24 OFFSET 512
      ) hits LEFT JOIN memories m ON m.rowid=hits.rid AND ${filter}`,
      match, workspace, ...scopes, ...exclude);
    const dense = (widerThreadIds || ownerIds) && sample?.n;
    let local = threadIds, localParams = params;
    if (dense && widerThreadIds && !s.one(`SELECT 1 FROM memory_events INDEXED BY memory_conversation_event
        WHERE workspace_id=? AND agent_id=? AND thread_id=? LIMIT 1 OFFSET 4096`, workspace, ...params)) {
      local = widerThreadIds;
      localParams = [workspace,...params];
    }
    // A small workspace can still be interleaved with a broad global posting
    // list. Intersect only the ordinary rowids instead of finding every source
    // in the workspace or issuing one text-key seek per unrelated posting.
    // Neither probe limits the result. Recheck all actual grants and speakers.
    if (skipEpisodes && sample?.n && !sample.eligible && !widerThreadIds) {
      smallOrdinary ??= !s.one(`SELECT 1 FROM memories INDEXED BY memory_ordinary_posting_v1
        WHERE workspace_id=? AND ${ordinaryPosting} LIMIT 1 OFFSET 2048`, workspace);
      if (smallOrdinary && s.one("SELECT 1 FROM memory_search WHERE memory_search MATCH ? LIMIT 1 OFFSET 2048", match)) {
        return s.all(`WITH eligible AS MATERIALIZED (
            SELECT rowid AS rid FROM memories INDEXED BY memory_ordinary_posting_v1
            WHERE workspace_id=? AND ${ordinaryPosting}
          )
          SELECT m.id,bm25(memory_search) AS score
          FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
          WHERE memory_search MATCH ?
            AND memory_search.rowid BETWEEN coalesce((SELECT min(rid) FROM eligible),1)
                                        AND coalesce((SELECT max(rid) FROM eligible),0)
            AND +memory_search.rowid IN eligible AND ${filter}${sql}
          ORDER BY score,m.id LIMIT ?`,
          workspace, match, workspace, ...scopes, ...exclude, ...params, limit);
      }
    }
    if (dense && ownerIds) {
      if (smallOwner === undefined) {
        const many = s.one(`SELECT 1 FROM memory_events INDEXED BY memory_conversation_owner
          WHERE workspace_id=? AND operation='upsert' AND role='user' AND author_id='alex' LIMIT 1 OFFSET 2048`, workspace);
        // The covering metadata probe is bounded. Never truncate eligible
        // results when a probe reaches its limit. Keep per-hit checks instead.
        const probe = !many && s.one(`SELECT count(*) AS n,sum(role IN ('assistant','inter_agent')) AS replies
          FROM (SELECT role FROM memory_events INDEXED BY memory_conversation_event WHERE workspace_id=? LIMIT 65537)`, workspace);
        smallOwner = !!probe && probe.n<=65536 && probe.replies<=2048;
      }
      if (smallOwner) {
        local = ownerIds;
        localParams = [workspace,workspace];
      }
    }
    if (local) {
      // Match rowids before touching full memory rows. The unary + prevents
      // a nested FTS search for every eligible ID. The range is only a seek
      // hint, never a substitute for exact membership, grants or exclusion.
      const select = `WITH eligible AS MATERIALIZED (
          SELECT z.rowid AS rid FROM (${local}) ids CROSS JOIN memories z ON z.id=ids.memory_id
        )
        SELECT m.id,m.workspace_id,m.scope,bm25(memory_search) AS score
        FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
        WHERE memory_search MATCH ?
          AND memory_search.rowid BETWEEN coalesce((SELECT min(rid) FROM eligible),1)
                                      AND coalesce((SELECT max(rid) FROM eligible),0)
          AND +memory_search.rowid IN eligible AND ${filter}`;
      const args = [...localParams,match,workspace,...scopes,...exclude];
      return checked(select,args,"score,m.id",true);
    }
    // Many postings can belong to another workspace or an excluded
    // episode. A (workspace_id,rowid) seek can reject both without
    // reading the full memory. Keep the original filters on every path.
    const lookup = skipEpisodes && sample?.n && sample.eligible * 2 <= sample.n
      ? `memories m INDEXED BY memory_ordinary_posting_v1 ON m.rowid=memory_search.rowid AND m.${ordinaryPosting}`
      : "memories m ON m.rowid=memory_search.rowid";
    if (!isSmallScope() && !widerThreadIds && !ownerIds && limit >= 1 && limit <= 96) {
      const rows = tiedPrefix(s, match, filter, [workspace,...scopes,...exclude], limit, restricted);
      if (rows) return rows;
    }
    // Seek directly to the earliest and latest possible authorized hits.
    // Each bound takes one forward or reverse seek per scope. The original
    // exact filters remain in force even when workspaces interleave.
    const bounds = !isSmallScope() && !dense ? "" : `memory_search.rowid BETWEEN
      coalesce((SELECT min((SELECT rowid FROM memories INDEXED BY memories_scope WHERE workspace_id=?
        AND scope=lane.value ORDER BY rowid LIMIT 1)) FROM json_each(?) lane),1)
      AND coalesce((SELECT max((SELECT rowid FROM memories INDEXED BY memories_scope WHERE workspace_id=?
        AND scope=lane.value ORDER BY rowid DESC LIMIT 1)) FROM json_each(?) lane),0) AND `;
    const lanes = JSON.stringify(scopes);
    const args = [match, ...(bounds ? [workspace,lanes,workspace,lanes] : []),
      workspace, ...scopes, ...exclude];
    const select = `SELECT m.id,m.workspace_id,m.scope,bm25(memory_search) AS score
      FROM memory_search CROSS JOIN ${lookup}
      WHERE memory_search MATCH ? AND ${bounds}${filter}`;
    return checked(select,args,"score,m.id",!isSmallScope() && sample?.eligible >= 10);
  };
  const original = matchTerms(ts);
  const base = original ? ranked(original) : [];
  for (const row of base) ids.add(row.id);
  if (vector?.length && model) {
    // Aggregate *all* probes before taking the top k. A single JSON binding
    // avoids workerd's variable limit and avoids transferring every bucket
    // collision to JS. Each memory joins its importance only once.
    const buckets = vectorBuckets(vector, true);
    // With a short list of local IDs, scan just their 24 buckets apiece.
    // SQLite unary + keeps the workspace and bucket checks but disqualifies
    // the broad bucket index and the ID × 216-probe nested loop.
    const lookup = threadIds ? "" : "INDEXED BY memory_bucket_lookup";
    const check = threadIds ? "+" : "";
    const select = `WITH hits AS (
      SELECT b.memory_id, COUNT(*) AS n FROM memory_vector_buckets b ${lookup}
      WHERE ${check}b.workspace_id=? AND b.scope IN (${slots}) AND b.model=? AND b.dimensions=?
        AND ${check}b.bucket IN (SELECT value FROM json_each(?))
        ${threadIds ? `AND b.memory_id IN (${threadIds})` : ""} GROUP BY b.memory_id
      )
      SELECT m.id,m.workspace_id,m.scope,m.importance,hits.n AS score
      FROM hits CROSS JOIN memories m ON m.id=hits.memory_id ${allowed}`;
    const args = [workspace, ...scopes, model, vector.length, JSON.stringify(buckets),
      ...(threadIds ? params : []), ...exclude];
    const semantic = checked(select,args,"score DESC,m.importance DESC,m.id",!threadIds && !isSmallScope());
    for (const row of semantic) ids.add(row.id);
  }
  // Keep direct lexical hits ahead of semantic hits and expansions last.
  // Derive extras after the combined query's deduplication and cap.
  const extra = expansion ? matchTerms(queryTerms(query + " " + expansion).slice(ts.length)) : "";
  if (extra) {
    // A dense expansion is cheaper to rank in one pass. Probe only a bounded
    // number of authorized matches, without computing BM25 or hydrating text.
    const hits: number | undefined = base.length === limit
      ? s.one(`SELECT count(*) AS n FROM (SELECT 1 ${search} LIMIT ?)`,
          extra, workspace, ...scopes, ...exclude, ...params, limit + 1).n
      : undefined;
    if (hits !== 0) {
      // If no allowed row matches the original query, those phrases add
      // zero to every eligible BM25 score. Avoid re-reading their postings.
      const expanded = hits !== undefined && hits <= limit ? expandLexical(base, original, extra, limit, ranked)
        : ranked(base.length ? original + " OR " + extra : extra);
      for (const row of expanded) ids.add(row.id);
    }
  }
  if (!ids.size) return [];
  // Seek each selected ID directly, keeping the rank order and the hosted
  // parameter count small. Never scan a whole scope to hydrate a short list.
  return s.all(`SELECT m.* FROM json_each(?) selected CROSS JOIN memories m ON m.id=selected.value
    WHERE m.workspace_id=? AND m.scope IN (${slots})`, JSON.stringify([...ids]),workspace,...scopes);
}
