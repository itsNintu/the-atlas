// Additive schema-2 tables. Alpha tables/credentials retain their bytes and identities.
// Run on existing hosted stores too, without replaying serving-index backfills.
// Keep this literal identical in the query so SQLite can use the partial index.
export const experienceFilter = "predicate IN ('shared_experience','expresses_feeling','feels','felt','expressed_gratitude','apologized','repaired_trust')";
// Coarse literal lookups for changes in trust, repair, closeness and thanks.
// An index hit only reserves a candidate slot. The speaker, context and
// meaning still need verification. Version the index if its expression changes.
const experiencePatterns = [
  ["hurt", "broke", "betray", "ignore", "disregard", "lied", "let me down", "hate you", " at you",
    "angry with you", "mad with you", "furious with you", "upset with you", "frustrated with you",
    "in confidence", "t trust", "longer trust", "t feel like i can", "t feel i can", "no longer feel", "rely on you"],
  ["forgiv", "apolog", "amends", "make up", "make it right", "make things", "good now", "okay now", "trust you again", "sorry"],
  ["trust", "safe", "love you", "care about you", "close to you", "friend", "you mean", "count on you", "fond of you"],
  ["thank", "grateful", "appreciate"],
];
function literals(words:string[],prefix=false) {
  return words.map(w => "instr(lower(object),'" + w.replaceAll("'", "''") + "')" + (prefix ? "=1" : "")).join(" OR ");
}
function experienceCases(groups:string[][]) {
  return groups.map((words,i)=>"WHEN " + literals(words) + " THEN " + (i+1)).join(" ");
}
export const experiencePattern = "CASE " + experienceCases(experiencePatterns) + " ELSE 0 END";
const lossAndHarm = [
  [" miss ", " missing ", "homesick", "died", "passed away", "funeral", "death", "dying", "lost my", "lost our",
    "impermanence", "life is short", "life is finite", "nothing lasts", "nothing can last"],
  ["bullying", "cruelty", "injustice", "harassment", "abuse", "humiliation", "discrimination", "racism"],
];
const concern = [
  ["angry", "with anger", "furious", "frustrat", "annoyed", "irritated", "unfair", "hate", "abhor", "loathe", "despise", "disgusted",
    "seething", "fuming", "outraged", "boiling with rage", "livid", "enraged", "infuriating", "not fair"],
  ["griev", "mourn", "sad", "upset", "lonely", "alone", "ashamed", "embarrass", "vulnerab", "devastat", "overwhelm",
    "miserable", "heartbroken", "dejected", "downhearted", "despondent", "inconsolable", "disappointed",
    "exhausted", "misunderstood", "helpless", "powerless", "insecure", "crying", "depressed", "crushed"],
  ["afraid", "scared", "anxious", "terrified", "panic", "nervous", "worri", "frightened", "petrified", "uneasy",
    "on edge", "sick with worry", "bundle of nerves"],
];
const warmth = [
  ["relie", "proud", "breathe again"],
  ["joy", "thrilled", "excited", "ecstatic", "happy", "hopeful", "optimistic", "glad", "delight",
    "over the moon", "cloud nine", "in awe", "elated", "on top of the world", "walking on air", " pleased", "jubilant", "exhilarated"],
];
const moodWords=[...lossAndHarm,...concern,...warmth];
const earlier = ["i was ", "i felt ", "i remember feeling ", "i remember being ", "i had felt ", "i've felt ", "i’ve felt ", "i have felt "];
const anotherSubject = [" i ", " i'm ", " i’m ", " i've ", " i’ve "];
// Prefer a range of recent experiences to many more of the same kind.
// Retrospective reports remain searchable by topic. No indexed family
// supplies a signal without the ordinary read and attribution checks.
export const experienceMood = "CASE WHEN (" + literals(earlier,true) + ") AND NOT (" + literals(anotherSubject) +
  ") THEN NULL " + experienceCases(moodWords) + " END";
export function underrepresentedMoods(passages:string[]) {
  const count=moodWords.map(()=>0);
  for (const text of passages) {
    const lower=text.toLowerCase();
    if (earlier.some(p=>lower.startsWith(p)) && !anotherSubject.some(p=>lower.includes(p))) continue;
    const family=moodWords.findIndex(words=>words.some(w=>lower.includes(w)));
    if (family>=0) count[family]++;
  }
  // When both sides are already represented, adding more of either can
  // distort their balance. Still leave room for a distinct loss or harm.
  const enough=(xs:number[])=>xs.reduce((sum,n)=>sum+n,0)>=2;
  const mixed=enough(count.slice(0,-warmth.length)) && enough(count.slice(-warmth.length));
  return count.flatMap((n,i)=>n<2 && (!mixed || i<lossAndHarm.length) ? [i+1] : []);
}
// Equality on one normalized family lets SQLite read the newest candidates
// without sorting every preference or using the subject lookup for all facts.
export function preferenceSQL(prefix:""|"m.") {
  const label=`lower(replace(${prefix}predicate,' ','_'))`;
  return {
    eligible:`(${label} GLOB 'prefer*' OR ${label} GLOB 'asks*' OR ${label}='requests')`,
    family:`CASE WHEN ${label} GLOB 'prefers_when_*' OR ${label} GLOB 'prefer_when_*' THEN 'conditional'
      WHEN ${label} GLOB 'prefer*' THEN 'prefer*' ELSE ${label} END`,
  };
}
// Keep this sparse index a superset of withdrawal() in companion-support-change.
// Only the original complete statement can determine a withdrawal. No
// topic, action or interpretation is stored in this index. Include NFKC
// variants conservatively and recheck pruned events against their excerpts.
export const withdrawalIndex="memory_preference_withdrawal_v6";
// A reprocess can change the current status of a previously approved
// statement. The index only supplies candidates. The read must still
// require a successful job for that statement by the recorded cutoff.
export const requestStatuses="status IN ('processed','pending','captured')";
// Include sources that could have an approved episode from an earlier
// job. The per-statement read checks the actual approval and cutoff.
export const curatedSpeakerIndex="memory_curated_speaker_v2";
export function possibleWithdrawal(field:"content"|"s.excerpt") {
  const start=`ltrim(${field},' .!?;')`;
  const text=`lower(${field})`;
  const head=`lower(${start})`;
  const verb=`ltrim(substr(${head},2))`;
  const after=`ltrim(substr(${head},instr(${head},' ')))`;
  const unicode=`length(CAST(${field} AS BLOB))<>length(${field})`;
  const begins=(value:string,words:string[])=>words.map(word=>`${value} GLOB '${word}*'`).join(" OR ");
  const any=(terms:string[])=>terms.map(term=>`instr(${text},'${term}')`).join(" OR ");
  // A description followed by "Please stop doing that" can omit the
  // words "request" and "rule". Require a separate second statement.
  const paired=`((${text} GLOB '*asked *you *[.!;]*[a-z]*' OR ${text} GLOB '*told *you *[.!;]*[a-z]*'
    OR ${text} GLOB '*used *to *ask *[.!;]*[a-z]*')
    AND (${any(["stop ","do ","want ","drop ","retire ","cancel ","scrap ","end "])}))`;
  return `(${field} IS NULL OR (length(${field})<=360 AND (
    unicode(${start})>127
    OR (${head} GLOB '[acdemoprst]*' AND (${unicode}
        OR ${begins(head,["actually","please ","cancel ","drop ","end ","retire ","scrap ","scratch "])}
        OR ((${begins(head,["my ","our ","the ","that "])}) AND (${begins(after,["old ","standing ","request ","preference ","rule "])}))))
    OR (${head} GLOB 'i*' AND (${verb} GLOB '[adnortuw]*'
      OR ${verb} GLOB '''*' OR unicode(${verb})>127))
  ) AND (
    ${unicode}
    OR ((${any(["withdraw","retract","rescind","retire","drop","cancel","scrap","scratch"])}
         OR (' '||${text}) GLOB '*[^a-z]end *'
         OR (instr(${text},'tak') AND instr(${text},'back')))
      AND (${any(["request","preference","rule","said"])}))
    OR ${paired}
    OR (instr(${text},'want') AND (${any(["longer","more"])})
         AND (${any(["no ","do ","don''t "])}))
  )))`;
}
// This partial index pairs the workspace with the implicit FTS rowid.
// Version it if this list changes. Callers must exclude every name,
// and their full exclusion list remains a separate query condition.
export const postingExclusions = ["shared_experience","personal_moment","agent_favors",
  "agent_opposes","agent_undecided","agent_values","support_preference"] as const;
export const ordinaryPosting = "predicate NOT IN ('" + postingExclusions.join("','") + "')";
export const recallLookupIndexes = `
CREATE TABLE IF NOT EXISTS memory_view_exclusions (
  memory_id TEXT NOT NULL,
  event_pk TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('forget','revision','retention','reprocess')),
  recorded_at TEXT NOT NULL,
  PRIMARY KEY(memory_id,event_pk),
  FOREIGN KEY(memory_id,event_pk) REFERENCES memory_supports(memory_id,event_pk) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS memory_request_witnesses (
  memory_id TEXT NOT NULL,
  event_pk TEXT NOT NULL,
  approval_job_id TEXT REFERENCES memory_jobs(id),
  PRIMARY KEY(memory_id,event_pk),
  FOREIGN KEY(memory_id,event_pk) REFERENCES memory_supports(memory_id,event_pk) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS memory_episode_change_jobs (
  change_id TEXT PRIMARY KEY REFERENCES memory_changes(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES memory_jobs(id)
);
CREATE INDEX IF NOT EXISTS memory_episode_changes_by_job ON memory_episode_change_jobs(job_id,change_id);
CREATE TABLE IF NOT EXISTS memory_preference_sources (
  event_pk TEXT PRIMARY KEY REFERENCES memory_events(id) ON DELETE CASCADE,
  withdrawal_key TEXT
);
CREATE TABLE IF NOT EXISTS memory_request_exclusions (
  event_pk TEXT PRIMARY KEY REFERENCES memory_events(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS memory_source_references (
  event_pk TEXT NOT NULL REFERENCES memory_events(id) ON DELETE CASCADE,
  source_pk TEXT NOT NULL REFERENCES memory_events(id) ON DELETE CASCADE,
  PRIMARY KEY(event_pk,source_pk));
CREATE INDEX IF NOT EXISTS memory_source_dependents ON memory_source_references(source_pk,event_pk);
CREATE INDEX IF NOT EXISTS memory_job_event ON memory_jobs(event_pk,id);
CREATE INDEX IF NOT EXISTS memory_head_event ON memory_heads(event_pk);
CREATE INDEX IF NOT EXISTS memory_head_bare ON memory_heads(workspace_id,event_id);
CREATE INDEX IF NOT EXISTS memory_head_qualified ON memory_heads(workspace_id,client_id||':'||event_id);
CREATE INDEX IF NOT EXISTS memory_root_owner ON memory_roots(owner_event_pk,workspace_id);
CREATE INDEX IF NOT EXISTS memory_feedback_outcome ON memory_feedback(outcome_event_pk);
CREATE INDEX IF NOT EXISTS memory_conversation_event ON memory_events(workspace_id,agent_id,thread_id,reset_epoch,role,author_id);
CREATE INDEX IF NOT EXISTS memory_thread_arrival ON memory_events(workspace_id,agent_id,thread_id);
CREATE INDEX IF NOT EXISTS ${curatedSpeakerIndex} ON memory_events(workspace_id,agent_id,role,author_id,occurred_at DESC,id)
  WHERE operation='upsert' AND ${requestStatuses} AND companion_curation=1;
DROP INDEX IF EXISTS memory_curated_speaker;
CREATE INDEX IF NOT EXISTS ${withdrawalIndex} ON memory_events(workspace_id,agent_id,occurred_at DESC,client_id,event_id)
  WHERE role='user' AND author_id='alex' AND operation='upsert'
    AND ${requestStatuses} AND companion_curation=1 AND ${possibleWithdrawal("content")};
DROP INDEX IF EXISTS memory_preference_withdrawal_v4;
DROP INDEX IF EXISTS memory_preference_withdrawal_v5;
DROP INDEX IF EXISTS memory_pending_reprocess;
CREATE INDEX IF NOT EXISTS memory_conversation_guest ON memory_events(workspace_id,agent_id,thread_id)
  WHERE operation='upsert' AND role='user' AND author_id!='alex';
CREATE INDEX IF NOT EXISTS memory_conversation_owner ON memory_events(workspace_id,agent_id,thread_id)
  WHERE operation='upsert' AND role='user' AND author_id='alex';
CREATE INDEX IF NOT EXISTS memory_conversation_visitor ON memory_events(workspace_id,agent_id,thread_id)
  WHERE operation='upsert' AND role='assistant' AND json_extract(metadata_json,'$.conversation_audience')='thread';
CREATE INDEX IF NOT EXISTS memory_alias_event_source ON memory_alias_sources(event_pk,workspace_id,scope,entity_id,alias);
CREATE INDEX IF NOT EXISTS memory_alias_entity_source ON memory_alias_sources(workspace_id,scope,entity_id,alias,event_pk);
CREATE INDEX IF NOT EXISTS memory_event_freshness ON memory_events(workspace_id,reset_epoch,agent_id,role,author_id,status,operation,accepted_at,occurred_at,processed_at,id);
CREATE INDEX IF NOT EXISTS memory_change_replacement ON memory_changes(replacement_id,recorded_at) WHERE replacement_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS memory_support_event ON memory_supports(event_pk,memory_id);
CREATE INDEX IF NOT EXISTS memory_event_freshness_open ON memory_events(workspace_id,reset_epoch,agent_id,role,author_id,status,operation,accepted_at,occurred_at,id)
  WHERE operation='upsert' AND status IN ('pending','captured');
CREATE INDEX IF NOT EXISTS memory_latest_accepted ON memory_events(workspace_id,reset_epoch,agent_id,accepted_at DESC,id);
CREATE INDEX IF NOT EXISTS memory_latest_processed ON memory_events(workspace_id,reset_epoch,agent_id,processed_at DESC,id)
  WHERE processed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS memory_owner_accepted ON memory_events(workspace_id,reset_epoch,accepted_at DESC,id)
  WHERE role='user' AND author_id='alex';
CREATE INDEX IF NOT EXISTS memory_owner_processed ON memory_events(workspace_id,reset_epoch,processed_at DESC,id)
  WHERE role='user' AND author_id='alex' AND processed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS memory_ordinary_posting_v1 ON memories(workspace_id)
  WHERE ${ordinaryPosting};
CREATE INDEX IF NOT EXISTS memory_scope_recent ON memories(workspace_id,scope,recorded_from DESC,id) WHERE kind!='episode';
CREATE INDEX IF NOT EXISTS memory_scope_episodes ON memories(workspace_id,scope,recorded_from DESC,id) WHERE kind='episode';
CREATE INDEX IF NOT EXISTS memory_episode_predicate ON memories(workspace_id,scope,predicate,valid_from DESC,id)
  WHERE kind='episode' AND derived=0;
CREATE INDEX IF NOT EXISTS memory_episode_topic ON memories(workspace_id,scope,lower(subject),predicate,valid_from DESC,id)
  WHERE kind='episode' AND derived=0;
CREATE INDEX IF NOT EXISTS memory_experience_time ON memories(workspace_id,scope,valid_from DESC,id)
  WHERE kind='episode' AND derived=0 AND ${experienceFilter};
CREATE INDEX IF NOT EXISTS memory_experience_pattern_v1 ON memories(workspace_id,scope,(${experiencePattern}),valid_from DESC,id)
  WHERE kind='episode' AND derived=0 AND ${experienceFilter};
CREATE INDEX IF NOT EXISTS memory_experience_mood_v2 ON memories(workspace_id,scope,(${experienceMood}),valid_from DESC,id)
  WHERE kind='episode' AND derived=0 AND ${experienceFilter} AND (${experienceMood}) IS NOT NULL;
CREATE INDEX IF NOT EXISTS memory_owner_basics ON memories(workspace_id,scope,lower(subject),lower(replace(predicate,' ','_')),recorded_from DESC,id) WHERE kind!='episode';
CREATE INDEX IF NOT EXISTS memory_owner_preferences_v1 ON memories(workspace_id,scope,(${preferenceSQL("").family}),valid_from DESC,id)
  WHERE kind='assertion' AND derived=0 AND lower(subject)='alex' AND ${preferenceSQL("").eligible};
CREATE INDEX IF NOT EXISTS memory_scope_priority ON memories(workspace_id,scope,importance DESC,recorded_from DESC,id);
CREATE INDEX IF NOT EXISTS memory_subject_priority ON memories(workspace_id,scope,subject_id,importance DESC,id);
CREATE INDEX IF NOT EXISTS memory_subject_reference ON memories(subject_id);
CREATE INDEX IF NOT EXISTS memory_target_reference ON memory_entity_targets(entity_id) WHERE entity_id IS NOT NULL;
`;
export const connectorSchema = `
CREATE TABLE IF NOT EXISTS memory_connectors (
  principal_id TEXT PRIMARY KEY REFERENCES principals(id),
  client_id TEXT NOT NULL, proof_hash TEXT NOT NULL UNIQUE, sharing TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memory_connector_upgrades (
  principal_id TEXT PRIMARY KEY REFERENCES principals(id), digest TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS memory_connector_epochs (
  principal_id TEXT PRIMARY KEY REFERENCES memory_connectors(principal_id),
  epoch INTEGER NOT NULL CHECK(epoch>0)
);
CREATE INDEX IF NOT EXISTS memory_change_reverse ON memory_changes(replacement_id,recorded_at);
CREATE INDEX IF NOT EXISTS memory_change_event ON memory_changes(event_pk,target_id);
CREATE INDEX IF NOT EXISTS memory_alias_event ON memory_alias_sources(event_pk,scope);
CREATE INDEX IF NOT EXISTS memory_equivalence_event ON memory_entity_equivalences(event_pk,scope);
CREATE INDEX IF NOT EXISTS memory_invalidation_event ON memory_entity_equivalence_invalidations(event_pk,scope);
CREATE INDEX IF NOT EXISTS memory_invalidation_repair ON memory_entity_equivalence_invalidations(repair_event_pk,scope);
CREATE INDEX IF NOT EXISTS memory_alias_scope ON memory_alias_sources(workspace_id,scope,event_pk);
CREATE INDEX IF NOT EXISTS memory_equivalence_scope ON memory_entity_equivalences(workspace_id,scope,event_pk);
CREATE INDEX IF NOT EXISTS memory_invalidation_scope ON memory_entity_equivalence_invalidations(workspace_id,scope,event_pk,repair_event_pk);
CREATE INDEX IF NOT EXISTS memory_event_principal ON memory_events(principal_id,reset_epoch,accepted_at DESC);
CREATE INDEX IF NOT EXISTS memory_raw_expiry ON memory_events(reset_epoch,accepted_at)
  WHERE (content IS NOT NULL OR metadata_json IS NOT NULL)
    AND (status IN ('processed','superseded','deleted') OR (status='captured' AND role='tool'));
CREATE INDEX IF NOT EXISTS memory_thread_recalls ON memory_recalls(principal_id,agent_id,thread_id,created_at);
CREATE TABLE IF NOT EXISTS memory_delivery_links (
  recall_id TEXT NOT NULL REFERENCES memory_recalls(id) ON DELETE CASCADE,
  memory_id TEXT NOT NULL,principal_id TEXT NOT NULL,scope TEXT NOT NULL,valid_to TEXT,
  PRIMARY KEY(recall_id,memory_id)
);
CREATE INDEX IF NOT EXISTS memory_delivery_claim ON memory_delivery_links(memory_id,recall_id);
CREATE INDEX IF NOT EXISTS memory_delivery_owner ON memory_delivery_links(principal_id,scope,recall_id);
CREATE TABLE IF NOT EXISTS memory_reply_receipts (
  event_pk TEXT PRIMARY KEY REFERENCES memory_events(id),
  recall_id TEXT NOT NULL REFERENCES memory_recalls(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS memory_reply_recall ON memory_reply_receipts(recall_id);
CREATE TABLE IF NOT EXISTS memory_event_controls (
  event_pk TEXT PRIMARY KEY REFERENCES memory_events(id),
  visibility TEXT NOT NULL CHECK(visibility IN ('private','shared','excluded'))
);
`;
export const memorySchema = `
CREATE TABLE IF NOT EXISTS memory_bindings (principal_id TEXT PRIMARY KEY REFERENCES principals(id),workspace_id TEXT NOT NULL REFERENCES workspaces(id),agent_id TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory_grants (principal_id TEXT NOT NULL REFERENCES principals(id),scope TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('read','write','delete')),PRIMARY KEY(principal_id,scope,action));
CREATE TABLE IF NOT EXISTS memory_events (id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL,client_id TEXT NOT NULL,event_id TEXT NOT NULL,revision INTEGER NOT NULL,operation TEXT NOT NULL,agent_id TEXT NOT NULL,thread_id TEXT NOT NULL,role TEXT NOT NULL,author_id TEXT NOT NULL,occurred_at TEXT NOT NULL,observed_at TEXT NOT NULL,accepted_at TEXT NOT NULL,content TEXT,metadata_json TEXT,causal_json TEXT NOT NULL,roots_json TEXT NOT NULL,body_hash TEXT NOT NULL,principal_id TEXT NOT NULL,credential_id TEXT NOT NULL,job_id TEXT,status TEXT NOT NULL,processed_at TEXT,reset_epoch INTEGER NOT NULL DEFAULT 0,UNIQUE(workspace_id,client_id,event_id,revision));
CREATE TABLE IF NOT EXISTS memory_roots (workspace_id TEXT NOT NULL,root_id TEXT NOT NULL,owner_event_pk TEXT NOT NULL,forgotten_at TEXT,PRIMARY KEY(workspace_id,root_id));
CREATE TABLE IF NOT EXISTS memory_heads (workspace_id TEXT NOT NULL,client_id TEXT NOT NULL,event_id TEXT NOT NULL,event_pk TEXT NOT NULL REFERENCES memory_events(id),revision INTEGER NOT NULL,PRIMARY KEY(workspace_id,client_id,event_id));
CREATE INDEX IF NOT EXISTS memory_event_tail ON memory_events(workspace_id,accepted_at);
CREATE TABLE IF NOT EXISTS memory_jobs (id TEXT PRIMARY KEY,event_pk TEXT NOT NULL REFERENCES memory_events(id),status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,max_attempts INTEGER NOT NULL DEFAULT 5,available_at INTEGER NOT NULL,lease_until INTEGER,lease_token TEXT,error_code TEXT,created_at TEXT NOT NULL,completed_at TEXT,reset_epoch INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS memory_job_ready ON memory_jobs(status,available_at);
CREATE TABLE IF NOT EXISTS memory_entities (id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL,canonical TEXT NOT NULL,UNIQUE(workspace_id,canonical));
CREATE TABLE IF NOT EXISTS memory_aliases (workspace_id TEXT NOT NULL,alias TEXT NOT NULL,entity_id TEXT NOT NULL REFERENCES memory_entities(id),PRIMARY KEY(workspace_id,alias));
CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL,scope TEXT NOT NULL,kind TEXT NOT NULL,subject_id TEXT NOT NULL REFERENCES memory_entities(id),subject TEXT NOT NULL,predicate TEXT NOT NULL,object TEXT NOT NULL,valid_from TEXT NOT NULL,valid_to TEXT,recorded_from TEXT NOT NULL,importance REAL NOT NULL,confidence REAL NOT NULL,fingerprint TEXT NOT NULL,embedding_json TEXT,embedding_model TEXT,derived INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,last_used_at TEXT,use_count INTEGER NOT NULL DEFAULT 0,UNIQUE(workspace_id,scope,fingerprint));
CREATE INDEX IF NOT EXISTS memories_scope ON memories(workspace_id,scope);
CREATE TABLE IF NOT EXISTS memory_supports (memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,event_pk TEXT NOT NULL REFERENCES memory_events(id),roots_json TEXT NOT NULL,excerpt TEXT,PRIMARY KEY(memory_id,event_pk));
CREATE TABLE IF NOT EXISTS memory_lineage (child_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,parent_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,parent_version INTEGER NOT NULL,PRIMARY KEY(child_id,parent_id));
CREATE TABLE IF NOT EXISTS memory_change_invalidations (
 change_id TEXT PRIMARY KEY REFERENCES memory_changes(id) ON DELETE CASCADE,
 job_id TEXT NOT NULL REFERENCES memory_jobs(id), principal_id TEXT NOT NULL,
 reason_code TEXT NOT NULL, proof_sha256 TEXT NOT NULL, recorded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory_changes (id TEXT PRIMARY KEY,event_pk TEXT NOT NULL REFERENCES memory_events(id),target_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,replacement_id TEXT REFERENCES memories(id) ON DELETE CASCADE,type TEXT NOT NULL,effective_at TEXT NOT NULL,recorded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory_versions (memory_id TEXT NOT NULL,version INTEGER NOT NULL,scope TEXT NOT NULL,recorded_at TEXT NOT NULL,reason TEXT NOT NULL,snapshot_json TEXT,PRIMARY KEY(memory_id,version));
CREATE TABLE IF NOT EXISTS memory_recalls (id TEXT PRIMARY KEY,principal_id TEXT NOT NULL,agent_id TEXT NOT NULL,thread_id TEXT NOT NULL,memory_ids_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory_feedback (recall_id TEXT PRIMARY KEY REFERENCES memory_recalls(id),outcome_event_pk TEXT NOT NULL REFERENCES memory_events(id),used_ids_json TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory_scoped_aliases (workspace_id TEXT NOT NULL,scope TEXT NOT NULL,alias TEXT NOT NULL,entity_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,PRIMARY KEY(workspace_id,scope,alias));
CREATE TABLE IF NOT EXISTS memory_alias_sources (workspace_id TEXT NOT NULL,scope TEXT NOT NULL,alias TEXT NOT NULL,entity_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,event_pk TEXT NOT NULL REFERENCES memory_events(id),PRIMARY KEY(scope,alias,entity_id,event_pk));
CREATE TABLE IF NOT EXISTS memory_entity_targets (memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,entity_id TEXT REFERENCES memory_entities(id));
CREATE TABLE IF NOT EXISTS memory_entity_equivalences (workspace_id TEXT NOT NULL,scope TEXT NOT NULL,entity_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,canonical_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,event_pk TEXT NOT NULL REFERENCES memory_events(id),recorded_at TEXT NOT NULL,PRIMARY KEY(scope,entity_id,canonical_id,event_pk));
CREATE TABLE IF NOT EXISTS memory_entity_equivalence_invalidations (
 workspace_id TEXT NOT NULL,scope TEXT NOT NULL,
 entity_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,
 canonical_id TEXT NOT NULL REFERENCES memory_entities(id) ON DELETE CASCADE,
 event_pk TEXT NOT NULL REFERENCES memory_events(id),repair_event_pk TEXT NOT NULL REFERENCES memory_events(id),
 reason_code TEXT NOT NULL,proof_sha256 TEXT NOT NULL,recorded_at TEXT NOT NULL,
 PRIMARY KEY(scope,entity_id,canonical_id,event_pk,repair_event_pk)
);
CREATE TABLE IF NOT EXISTS memory_reconciliations (job_id TEXT NOT NULL REFERENCES memory_jobs(id),event_pk TEXT NOT NULL REFERENCES memory_events(id),memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,disposition_json TEXT NOT NULL,created_at TEXT NOT NULL);
INSERT OR IGNORE INTO memory_scoped_aliases SELECT a.workspace_id,m.scope,a.alias,a.entity_id FROM memory_aliases a JOIN memories m ON m.subject_id=a.entity_id WHERE EXISTS(SELECT 1 FROM memory_supports s WHERE s.memory_id=m.id);
INSERT OR IGNORE INTO memory_alias_sources SELECT a.workspace_id,m.scope,a.alias,a.entity_id,s.event_pk FROM memory_aliases a JOIN memories m ON m.subject_id=a.entity_id JOIN memory_supports s ON s.memory_id=m.id;
`;
