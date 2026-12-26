import type {Contribution} from "./companion-contribution.ts";
import {trialArguments,trialMention,type Trial} from "./companion-trial.ts";
import { anticipated, occasionMention, type OccasionRequest } from "./companion-occasion.ts";
import { competingProjects, sameProject, hasCheckpoint, storageNote, competingActivity, progressReport, progressChange, type ReturnRequest } from "./companion-progress.ts";
import { requestedDisclosure, requestedIncidentDetails, requestedView, requestedExcerpt } from "./companion-disclosure.ts";
import { directedReaction, directedView, viewPredecessor } from "./companion-echo.ts";
import { directedLegacyRequest, directedLegacyView, directedViewChange } from "./companion-view-exclusions.ts";
import {plausibleRewording} from "./companion-revisit.ts";
import { halfLifeDays } from "./companion-state.ts";
import { reservations, reservationSearch, reservationProbe } from "./companion-expressions.ts";
import { smallAudience, reviewedSourceSQL } from "./companion-audience.ts";
import { plainGreeting } from "./companion-continuity.ts";
import { observation } from "./companion-curiosity.ts";
import { relationshipEvidence, type PartialStep, type RepairSource } from "./companion-repair.ts";
import { currentSupportConditions, parseSupport, relatedSupport, type SupportRule } from "./companion-support.ts";
import { discussesLesson } from "./companion-support-concepts.ts";
import { honorRefusals, withdrawalStart, type RetainedRefusal } from "./companion-withdrawal.ts";
import { completedRequestSQL, completedWitnessSQL, originalRequestSQL, privateRequestSQL } from "./companion-request-source.ts";
import { sourceInScope } from "./event-effects.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import { originalStatusNotification } from "./memory-admission.ts";
import { queryTerms, vectorBuckets } from "./memory-index.ts";
import { cosine } from "./provider.ts";
import { experienceFilter, experienceMood, experiencePattern, underrepresentedMoods, possibleWithdrawal, preferenceSQL, requestStatuses, curatedSpeakerIndex, withdrawalIndex } from "./memory-schema.ts";
import { activeChanges, availableSourceSQL, undirectedChangeSQL, validRecordedChange } from "./memory-truth.ts";
import { guestReplySQL, hasOwner, ownerThreadSQL } from "./recall-conversation.ts";
import { EvidenceBatch, originColumns, ownedRoot, sourcePreview, sourceReferences } from "./recall-hydration.ts";
import type { SourceCheck } from "./companion-provenance.ts";
import type { ReplyPreference } from "./companion-style.ts";
import { directPassage, experienceStatements, experienceAssertion, experienceClauses, statedFeeling, perspectiveQuery, readExperience, retrospectiveOpinion, type CueKind } from "./companion-cues.ts";
import { normalizeVoice as norm, directView, multipartEpisode, partialStatementSQL, personalPredicates, companionEpisodeAllowed } from "./companion-contract.ts";
import { asksAboutValue, namedProposal, proposedAction, competingAction, invitedTopics, relatedViewTerms, nearbyTopic, reasonTopic, relevantValue, valueQuestion, viewTimeline, revisitsView } from "./companion-topics.ts";

// There is no separate affect log. These are ordinary private, attributed
// episodes. They follow the graph's existing correction and erasure lifecycle.
export type Citation = {
  memory_id: string;
  client_id: string;
  event_id: string;
  revision: number;
  role: "user" | "assistant";
  occurred_at: string;
};
export type Encounter = {
  source: Citation;
  related?: Citation[];
  // When one message yielded several curated passages, each signal must
  // cite a memory whose retained text actually supports it.
  signalSources?: Partial<Record<CueKind,Citation>>;
  confidence: number;
  cues: CueKind[];
  directedThanks?: boolean;
  opposesConduct?: boolean;
  treatedUnfairly?: boolean;
};
export function citedSignals(e:Encounter,cues:CueKind[]) {
  return [...Map.groupBy(cues,c=>e.signalSources?.[c] ?? e.source)]
    .map(([source,signals])=>({source,signals}));
}
export type Position = {
  source: Citation;
  topic: string;
  side: "for" | "against" | "open";
  reason: string;
  confidence: number;
  disputed: boolean;
  related?: boolean;
  standalone?: true;
};
export type Principle = Pick<Position,"source" | "topic" | "reason" | "confidence">;
export type EarlierPosition = Pick<Position,"source" | "topic" | "side" | "reason"> & {
  until: string;
  replaced_by: Citation;
};
export type CompanionHistory = {
  experiences: Encounter[];
  partialSteps?: PartialStep[];
  listeningSource?: Citation;
  positions: Position[];
  principles: Principle[];
  considerations?: Principle[];
  earlier?: EarlierPosition[];
  bounded: boolean;
};

export type CompanionRead = {
  sessionStart?:boolean;
  // Only the current synchronous read can compare observation wording.
  observations?:WeakMap<Citation,string>;
  resume?:ReturnRequest;
  occasion?:OccasionRequest;
  judgment?: ReturnType<typeof import("./companion-topics.ts").judgmentValue>;
  directFollowup?: boolean;
  directInquiry?: boolean;
  passageInquiry?: boolean;
  // A private question at an explicit clock can use original reports
  // without admitting any passage to the optional comparison service.
  historicalInquiry?: boolean;
  localTime?:()=>boolean;
  review?:import('./companion-reader.ts').Review;
  // Scoped to a single account lookup. A citation object identifies the
  // particular support that was checked, even for repeated wording.
  wholeReports?:WeakSet<Citation>;
  choiceIncident?:(passage:string)=>boolean;
  // A full window may hide an objection. Distinguish it from no feedback.
  accountWindow?:{overflow:boolean};
  workspace: string;
  agent: string;
  thread: string;
  validAt: string;
  recordedAt: string;
  query: string;
  pairedQuestion?: string;
  viewQuestion?: {text:string;topic:string;recalled?:boolean;compareReasons?:true;
    exactTopics?:string[];matchesReport?:(passage:string)=>boolean;side?:"for"|"against"};
  recent?: readonly string[];
  // For standing requests only. A notice is not a missing spoken turn.
  recentSpeech?: readonly string[];
  // The first message is the owner's and any reply belongs to this agent.
  ownerLead?: true;
  // Only for a direct request about past feedback. Never infer a preference.
  answered?:()=>boolean;
  reported?: import("./companion-reported.ts").ReportedWords & { via?:"association" } | null;
  reason?: import("./companion-reconsider.ts").ContextualReason;
  causeTopic?: string;
  argumentDetail?: string | Trial | Contribution;
  decisionPacing?: {clear:boolean};
  dates?: "duration" | "relationship";
  bond?: import("./companion-history.ts").HistoryQuestion | "closeness" | "disagreement" | "standing" | "practice" | import("./companion-cooperation.ts").CooperationQuestion;
  self?: import("./companion-growth.ts").SelfQuestion;
  adaptation?: import("./companion-growth.ts").AdaptationRequest;
  feeling?: import("./companion-feelings.ts").FeelingRequest;
  concern?: "anger"|"resentment";
  audienceIds?: string;
  threadOnly?: boolean;
  guest?: boolean;
  handoff?: boolean;
  impersonal?: boolean;
  definition?: boolean;
  chat?: boolean;
  details?: boolean;
  noteIncluded?: boolean;
  factSubjects?: string[];
  choiceAccounts?:()=>import("./companion-accounts.ts").Recollection[];
  allowFamily?:(name:string)=>boolean;
  familyEvent?:ReturnType<typeof import("./companion-family-event.ts").familyEvent>;
  namedRelative?: {name:string; role:string; phrase:string};
  locationFacts?: string[];
  embedding?:{values:number[]; model:string; threshold:number};
  hostStyleRequested?: boolean;
  preference?: ReplyPreference;
  currentRequest?: import("../plugins/atlas-companion/client.ts").AtlasPerspective["response"]["current_request"];
  drivingReminder?: boolean;
  supportChoice?: import("./companion-support-choice.ts").SupportChoice;
  immediateHelp?: import("./companion-immediate-help.ts").ImmediateHelp;
  opening?: ReturnType<typeof import("./companion-support.ts").confidenceOpening>;
  supportQuery?: ReturnType<typeof import("./companion-support.ts").supportQuestion>;
  moment?: string[] | null;
  supported?: (source: any) => boolean;
  verification?: {check: SourceCheck; sources: Citation[]};
};

// Cover sparse episodes separately. Copious unrelated technical material
// should not evict a reasoned view from a bounded recent-episodes window.
const experienceLimit = 64;
const positionLimit = 24;
const positions = ["agent_favors", "agent_opposes", "agent_undecided"];
const words = (value: string) => norm(value).match(/[\p{L}\p{N}]+/gu) ?? [];
const phrase = (value: string, topic: string) => {
  const key = words(topic).join(" ");
  return !!key && ` ${words(value).join(" ")} `.includes(` ${key} `);
};

// Topics are short literal spans. Probe the scope + topic index for spans
// from a bounded question, including punctuation and a words-only variant.
// A keyword shared by thousands of topics never preempts a precise match.
function namedTopics(value: string): string[] {
  const topics = new Set<string>();
  const query = norm(value);
  const tokens = [...query.matchAll(/[\p{L}\p{N}]+/gu)];
  const windows = tokens.length<=48 ? [tokens] : [tokens.slice(0,24),tokens.slice(-24)];
  for (const window of windows) {
    for (let i=0; i<window.length; i++) {
      let phrase="";
      for (let j=i; j<window.length; j++) {
        const token = window[j];
        const end = token.index + token[0].length;
        if (end-window[i].index > 80) break;
        phrase += (phrase?" ":"") + token[0];
        topics.add(query.slice(window[i].index,end));
        topics.add(phrase);
      }
    }
  }
  return [...topics];
}

type ReadWindow = CompanionRead & { omitAssistant?: boolean };

const ownerPreference=preferenceSQL("m.");

type Search = {
  withdrawals?:{since:string;scopes:string[]};
  styleFocus?:string[];
  preference?:"episode"|{pattern:string};
  through?: string;
  after?: string;
  limit?: number;
  names?: string[];
  stance?: string;
  moment?: string[]|"reservations";
  narrative?: string[];
  exactPhrase?: boolean;
  rejectOverflow?: boolean;
  recentAccount?: string;
  earliest?: boolean;
  neighbors?: NonNullable<CompanionRead["embedding"]>;
  pattern?: number;
  mood?: number[];
  replacedBy?: string[];
  assistantPractice?: [string[],string[]];
  valuePairs?:string[];
};

function candidates(memory: Memory, at: ReadWindow, lane: "opinion" | "experience" | "value", search: Search = {},
    recordedOnly=false):any[] {
  const { after, preference, withdrawals, styleFocus, through = at.validAt, limit = lane === "experience" ? experienceLimit : positionLimit,
    names, stance, moment, narrative, pattern, mood, replacedBy, neighbors, recentAccount } = search;
  const assertion=typeof preference==="object";
  // Search only value objects. The index stems words, so these hits are
  // candidates. Recheck the subject and action in the approved reason.
  const pairs=lane==="value" ? search.valuePairs : undefined;
  if (pairs && (!pairs.length || pairs.length>12 || pairs.some(p=>!/^[a-z]{2,32} [a-z]{2,32}$/.test(p)))) return [];
  const valueMatch=pairs && 'predicate : "agent values" AND object : ('+pairs.map(p=>'"'+p+'"').join(" OR ")+')';
  const predicates = search.assistantPractice ? ["shared_experience"] : preference==="episode" ? ["support_preference"] : recentAccount ? [recentAccount]
    : narrative || neighbors ? personalPredicates : stance ? [stance] : lane==="opinion" ? positions
    : lane==="value" ? ["agent_values"] : [];
  const predicate = assertion ? `kind='assertion' AND lower(m.subject)='alex' AND ${ownerPreference.eligible}
      AND (${ownerPreference.family})=?`
    : predicates.length ? `predicate IN (${predicates.map(() => "?").join(",")})` : experienceFilter;
  const scope = `agent:${at.agent}`;
  if ((names && !names.length) || at.audienceIds==="[]") return [];
  // The topic index already provides the exact date and ID order for
  // a single spelling and predicate. Many question fragments usually
  // match just one title. Probe their presence without loading any
  // support, then apply every source and audience check as usual.
  const spellings=names?.flatMap(name=>name.includes("'")
    ? [name,name.replaceAll("'","’"),name.replaceAll("'","‘")] : [name]);
  let exactTitle:string|undefined,splitTitles:string[]|undefined;
  if (spellings && (lane==="opinion" || lane==="value") && predicates.length===1 &&
      !at.threadOnly && !at.omitAssistant && !at.audienceIds && !valueMatch) {
    const titles=memory.store.all(
      "SELECT DISTINCT n.value FROM json_each(?) n WHERE EXISTS ("+
      "SELECT 1 FROM memories m INDEXED BY memory_episode_topic "+
      "WHERE m.workspace_id=? AND m.scope=? AND m.kind='episode' AND m.derived=0 "+
      "AND lower(m.subject)=n.value AND m.predicate=?) LIMIT 5",JSON.stringify(spellings),at.workspace,scope,predicates[0]);
    if (!titles.length) return [];
    if (titles.length<=4) exactTitle=titles[0].value;
    if (titles.length>1 && titles.length<=4) splitTitles=titles.map(row=>row.value);
  }
  // A reservation needs both a marker and at least one phrase ending.
  // A short page without any qualifying episode rules it out. A full
  // page or a possible match always takes the ordinary exact search.
  if (moment==="reservations" && !memory.store.one(`SELECT count(*)=16 OR count(m.rowid)>0 AS possible FROM (
      SELECT rowid AS rid FROM memory_search WHERE memory_search MATCH ? LIMIT 16
    ) hits LEFT JOIN memories m ON m.rowid=hits.rid AND m.workspace_id=? AND m.scope=?
       AND m.kind='episode' AND m.derived=0 AND m.${experienceFilter} AND m.confidence>=0.5`,
       reservationProbe,at.workspace,scope).possible) return [];
  // The ID list is a search hint. Each occurrence must qualify below.
  const byIds=!neighbors && !search.assistantPractice && !!at.audienceIds;
  // A short list of events can still require many text comparisons
  // per passage for a mood probe. When the whole time slice is also small,
  // seek the indexed moods first and intersect the same permitted event IDs.
  // Count supports too, so one memory with many witnesses stays on the
  // original event-first path. This probe chooses only the join order.
  const boundedMood=byIds && mood && after &&
    !memory.store.one(`SELECT 1 FROM memories m INDEXED BY memory_experience_time
      CROSS JOIN memory_supports s ON s.memory_id=m.id
      WHERE m.workspace_id=? AND m.scope=? AND m.kind='episode' AND m.derived=0 AND m.${experienceFilter}
        AND m.valid_from>? AND m.valid_from<=? LIMIT 1 OFFSET 256`,at.workspace,scope,after,through);
  const sparse=byIds && !narrative && !boundedMood;
  const intersect=byIds && !!narrative;
  // Filter ineligible sources before taking the window. In particular a
  // backlog or a different anonymous thread must not displace the speaker.
  // The final effective read below checks the full graph and attribution.
  // Repeating MATCH and BM25 once per eligible ID is expensive even
  // for a small audience. Intersect one posting list with the permitted
  // rowids. Unary + prevents a separate FTS probe per row. The range only
  // helps the seek. Recheck exact support membership in the final join.
  const possible=intersect ? `audience AS MATERIALIZED (SELECT value FROM json_each(?)),
    possible AS MATERIALIZED (
      SELECT m.rowid AS rid FROM audience ids CROSS JOIN memory_supports s ON s.event_pk=ids.value
      CROSS JOIN memories m ON m.id=s.memory_id
      WHERE m.workspace_id=? AND m.scope=? AND m.kind='episode' AND m.derived=0
    ),` : "";
  const restricted=intersect ? `AND memory_search.rowid BETWEEN coalesce((SELECT min(rid) FROM possible),1)
      AND coalesce((SELECT max(rid) FROM possible),0) AND +memory_search.rowid IN possible` : "";
  // Feeling questions already have an exact phrase and sort by date.
  // Keep the direct source lookup for a small list of permitted events.
  const byTime = moment && !sparse && !after && !search.earliest;
  const expression = moment==="reservations" ? reservationSearch : moment ? 'object : "' + moment.join(" ") + '"'
    : !narrative ? "" : search.exactPhrase ? 'object : "'+narrative.join(" ")+'"'
    : 'object : (' + narrative.map(w=>'"'+w+'"').join(at.reported ? " AND " : " OR ")+')';
  // Only a cost estimate. Small audiences keep their exact intersection.
  const sample = narrative && !intersect && memory.store.one(`SELECT count(*) AS n,
      count(m.rowid) AS scoped,
      sum(m.kind='episode' AND m.${predicate} AND m.derived=0 AND m.confidence>=0.5) AS stories
    FROM (SELECT rowid AS rid FROM memory_search WHERE memory_search MATCH ? LIMIT 24 OFFSET 512) hits
    LEFT JOIN memories m ON m.rowid=hits.rid AND m.workspace_id=? AND m.scope=?`,
    ...predicates,expression,at.workspace,scope);
  // Intersect a small scope with long, mostly unrelated posting lists.
  // A missed sample is only a cost hint. The subquery includes the entire
  // scope even if another writer changes it after the size probe.
  const compact = sample?.n && !sample.scoped && !memory.store.one(`SELECT 1 FROM memories INDEXED BY memories_scope
    WHERE workspace_id=? AND scope=? LIMIT 1 OFFSET 2048`, at.workspace,scope);
  // SQLite can recompile an ordered query on every bind to a bare LIMIT
  // parameter. Unary plus keeps the same integer value and lets the plan
  // be reused. Both limits matter for the ranked reservation search.
  const windowLimit = preference || withdrawals || styleFocus ||
    predicate===experienceFilter && (!moment || moment==="reservations") ? "+?" : "?";
  // When few hits are in this scope, seek the covering index first.
  // Stream those scores in order so SQLite can resolve time and ID
  // ties one group at a time before joining any source evidence.
  const ranked = !narrative && !byTime ? "" : sample?.n && sample.scoped < 16 ? `WITH scores AS (
    SELECT memory_search.rowid AS rid,bm25(memory_search) AS score
    FROM memory_search ${compact
      ? "WHERE memory_search MATCH ? AND +memory_search.rowid IN (SELECT rowid FROM memories INDEXED BY memories_scope WHERE workspace_id=? AND scope=?)"
      : `CROSS JOIN memories m INDEXED BY memories_scope ON m.rowid=memory_search.rowid
         WHERE memory_search MATCH ? AND m.workspace_id=? AND m.scope=?`}
    ORDER BY score LIMIT -1
  ), ranked AS (
    SELECT m.rowid AS rid,m.valid_from AS onset,m.id AS ref,scores.score
    FROM scores CROSS JOIN memories m ON m.rowid=scores.rid
    WHERE m.kind='episode' AND m.${predicate} AND m.derived=0 AND m.confidence>=0.5
    ORDER BY scores.score,onset DESC,ref LIMIT ?)` : `WITH ${possible} ranked AS (
    SELECT m.rowid AS rid, m.valid_from AS onset, m.id AS ref${byTime ? "" : ", bm25(memory_search) AS score"}
    FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
    WHERE memory_search MATCH ? ${restricted} AND m.workspace_id=? AND m.scope=? AND m.kind='episode'
      AND m.${predicate} AND m.derived=0 AND m.confidence>=0.5
    ORDER BY ${byTime ? "" : "score,"}onset DESC,ref LIMIT ${windowLimit})`;
  const source = assertion ? "memories m INDEXED BY memory_owner_preferences_v1"
    : preference || recentAccount ? "memories m INDEXED BY memory_episode_predicate"
    : neighbors ? `(SELECT b.memory_id, count(*) AS hits FROM memory_vector_buckets b INDEXED BY memory_bucket_lookup
        WHERE b.workspace_id=? AND b.scope=? AND b.model=? AND b.dimensions=?
          AND b.bucket IN (SELECT value FROM json_each(?)) GROUP BY b.memory_id) nearby
        CROSS JOIN memories m ON m.id=nearby.memory_id`
    : ranked ? "ranked CROSS JOIN memories m ON m.rowid=ranked.rid"
    : moment || styleFocus || search.assistantPractice || valueMatch ? "memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid"
    : pattern ? "memories m INDEXED BY memory_experience_pattern_v1"
    : mood ? "memories m INDEXED BY memory_experience_mood_v2"
    : names ? "memories m INDEXED BY memory_episode_topic"
    : lane === "experience" ? "memories m INDEXED BY memory_experience_time" : "memories m INDEXED BY memory_episode_predicate";
  // An action phrase can match thousands of user reports. For a small
  // assistant history, intersect one posting list with all its possible
  // rows. The size probe only chooses a plan. Recheck the exact support,
  // audience, consent and both clocks in the main query.
  const speakerFilter=`q.workspace_id=? AND q.agent_id=? AND q.role='assistant' AND q.author_id=? AND q.operation='upsert'
    AND q.${requestStatuses} AND q.companion_curation=1 AND q.occurred_at<=?`;
  const speakerArgs=search.assistantPractice && [at.workspace,at.agent,scope,through];
  const smallSpeaker=speakerArgs && (at.audienceIds || !memory.store.one(
    `SELECT 1 FROM memory_events q INDEXED BY ${curatedSpeakerIndex} WHERE ${speakerFilter} LIMIT 1 OFFSET 1024`,...speakerArgs));
  const filter = smallSpeaker ? `AND memory_search MATCH ? AND +memory_search.rowid IN (
      SELECT x.rowid FROM memory_events q INDEXED BY ${curatedSpeakerIndex}
      CROSS JOIN memory_supports b ON b.event_pk=q.id CROSS JOIN memories x ON x.id=b.memory_id
      WHERE ${speakerFilter} AND x.workspace_id=q.workspace_id AND x.scope=? AND x.predicate='shared_experience')`
    : (moment && !byTime) || styleFocus || search.assistantPractice || valueMatch ? "AND memory_search MATCH ?"
    : pattern ? "AND (" + experiencePattern + ")=?"
    : mood ? "AND (" + experienceMood + ") IN (SELECT value FROM json_each(?))"
    : exactTitle!==undefined ? "AND lower(m.subject)=?"
    : names ? "AND lower(m.subject) IN (SELECT value FROM json_each(?))" : "";
  const onlyUser = !!(at.omitAssistant || pattern || mood || moment || narrative || preference || withdrawals || styleFocus || neighbors || recentAccount);
  if (onlyUser && lane !== "experience") return [];
  const user = `(e.role='user' AND e.author_id${at.guest ? "!=" : "="}'alex')`;
  const replyAudience = at.guest ? guestReplySQL : "coalesce(json_extract(e.metadata_json,'$.conversation_audience'),'agent')='agent'";
  const assistant = `(e.role='assistant' AND e.author_id=? AND ${replyAudience})`;
  const speaker = onlyUser ? user : lane === "experience" && !search.assistantPractice ? `(${user} OR ${assistant})` : assistant;
  const audience = at.threadOnly
    ? "AND e.thread_id=?"
    : `AND ${ownerThreadSQL}`;
  // An exact retelling with one existing owner contributes no new signal.
  // Reject it before sampling even if copies span many days. Distinct aspects
  // sharing roots are still resolved together after source validation.
  const originals = `AND (json_array_length(s.roots_json)<>1 OR NOT EXISTS (
    SELECT 1 FROM memory_roots r
      CROSS JOIN memory_events oe ON oe.id=r.owner_event_pk
      CROSS JOIN memory_supports os ON os.event_pk=r.owner_event_pk
      CROSS JOIN memories om ON om.id=os.memory_id
    WHERE r.workspace_id=m.workspace_id AND r.root_id=json_extract(s.roots_json,'$[0]')
      AND r.owner_event_pk<>e.id AND om.workspace_id=m.workspace_id AND om.scope=m.scope
      AND om.kind=m.kind AND om.predicate=m.predicate AND om.object=m.object
      ${lane === "experience" ? "" : "AND lower(om.subject)=lower(m.subject)"}
      AND oe.role=e.role AND oe.author_id=e.author_id AND oe.occurred_at<=e.occurred_at AND oe.companion_curation=1
      AND oe.accepted_at<=? AND om.recorded_from<=?
  ))`;
  // For an explicit retrospective, use only changes leading to positions
  // already verified in this conversation. The point-in-time effective()
  // check below still excludes corrections, retractions and supersessions.
  const requests=preference || withdrawals || styleFocus;
  // A view can have a recorded change whose witness was dictated by
  // the preceding message. Only the authorized prompt check inside
  // effective() can establish its lifetime. Keep the window bounded.
  const deferLifetime=lane!=="experience" && !replacedBy && !recordedOnly;
  const closure=`FROM memory_changes c WHERE c.target_id=m.id AND ${validRecordedChange}
      ${lane!=="experience" ? "AND "+undirectedChangeSQL : ""}
      AND (c.type IN ('correction','retraction') OR (c.type='state_change' AND c.effective_at<=?))`;
  const lifetime = replacedBy
    ? `EXISTS (SELECT 1 FROM memory_changes c WHERE c.target_id=m.id AND ${validRecordedChange}
        AND c.type='state_change' AND c.effective_at<=? AND c.replacement_id IN (SELECT value FROM json_each(?)))`
    : `NOT EXISTS (SELECT 1 ${closure})`;
  const order = withdrawals ? "e.occurred_at DESC,e.client_id,e.event_id,m.id" : narrative ? "ranked.score,ranked.onset DESC,ranked.ref"
    : byTime ? "ranked.onset DESC,ranked.ref"
    : mood ? "(" + experienceMood + "),m.valid_from DESC,m.id"
    : (neighbors ? "nearby.hits DESC," : names && exactTitle===undefined ? "length(m.subject) DESC," : "") +
      (after || search.earliest ? "m.valid_from ASC,m.id DESC" : "m.valid_from DESC,m.id");
  const supports = "CROSS JOIN memory_supports s ON s.memory_id=m.id CROSS JOIN memory_events e ON e.id=s.event_pk";
  const join = sparse ? `json_each(?) ids CROSS JOIN memory_events e ON e.id=ids.value
    CROSS JOIN memory_supports s ON s.event_pk=e.id CROSS JOIN memories m ON m.id=s.memory_id
    ${moment || styleFocus || valueMatch ? "CROSS JOIN memory_search ON memory_search.rowid=m.rowid" : ""}`
    : withdrawals ? `memory_events e INDEXED BY ${withdrawalIndex}
      CROSS JOIN memory_supports s ON s.event_pk=e.id CROSS JOIN memories m ON m.id=s.memory_id`
    : `${source} ${supports}`;
  // Even if a curator used an ordinary field for a withdrawal, the user's
  // own exact words can suppress an older style. A shared assertion may
  // only veto a style in the agent that heard it, never activate one.
  // A new message can restore a generic shared fact without restoring
  // another source's private withdrawal hidden behind the same wording.
  const target=withdrawals
    ? `((m.scope=? AND m.kind='episode' AND m.predicate='support_preference') OR
        (m.kind='assertion' AND m.scope IN (SELECT value FROM json_each(?))))`
    : styleFocus ? `m.scope=? AND ((m.kind='episode' AND m.predicate='support_preference') OR
        (m.kind='assertion' AND lower(m.subject)='alex' AND ${ownerPreference.eligible}
          AND (${ownerPreference.family}) IN ('conditional','prefer*','requests','asks',?)))`
    : `m.scope=? AND m.kind${assertion ? "!=" : "="}'episode' AND m.${predicate}`;
  const selected = `${ranked} SELECT m.id, m.subject, m.object, ${splitTitles ? "m.valid_from AS topic_start," : ""}
    ${deferLifetime ? `(SELECT c.id ${closure} LIMIT 1) AS closure,` : ""}
    ${lane==="experience" ? "" : `m.predicate AS view_predicate,
      EXISTS (SELECT 1 FROM memory_view_exclusions v WHERE v.memory_id=m.id AND v.event_pk=e.id) AS directed_view,`}
    s.roots_json, s.excerpt, e.id AS source_pk, ${ownedRoot},${sourceReferences},
    ${lane==="experience" ? `CASE WHEN json_array_length(s.roots_json)>1 THEN EXISTS (
      SELECT 1 FROM json_each(s.roots_json) part JOIN memory_roots r ON r.workspace_id=e.workspace_id
      AND r.root_id=part.value AND r.owner_event_pk=e.id AND r.forgotten_at IS NULL) END AS owns_any,` : ""}
    e.client_id, e.event_id, e.revision, e.role, e.author_id, e.causal_json, e.roots_json AS source_roots,
    e.workspace_id,e.agent_id,e.thread_id,e.operation,e.status,e.accepted_at,e.reset_epoch,1 AS source_available,
    e.occurred_at, e.metadata_json, ${sourcePreview("e")}
    ${withdrawals ? ",p.withdrawal_key" : ""}
    FROM ${join}`;
  // Keep every preference search on the same evidence and time boundary,
  // including the supplemental page for an older withdrawal. A borrowed
  // statement cannot set or cancel another person's response style. Check
  // each occurrence's visibility, even when a repeat keeps its claim alive.
  // Generic feeling predicates predate the per-episode receipts.
  // Keep requiring processed status for those untracked statements.
  const qualify = `
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    ${withdrawals ? `LEFT JOIN memory_preference_sources p ON p.event_pk=e.id
      AND m.kind='assertion' AND m.scope<>'agent:'||e.agent_id` : ""}
    WHERE m.workspace_id=? AND ${target} AND m.derived=0
      AND ${withdrawals ? "(s.excerpt IS NOT NULL OR p.withdrawal_key IS NOT NULL)" : "s.excerpt IS NOT NULL"}
      AND ${requests ? "(m.kind='assertion' OR m.confidence>=0.5)" : "m.confidence>=0.5"}
      AND m.recorded_from<=? AND m.valid_from<=? AND (m.valid_to IS NULL OR m.valid_to>${replacedBy ? "m.valid_from" : "?"})
      ${after ? "AND m.valid_from>?" : ""}
      ${filter}
      ${withdrawals ? `AND e.occurred_at>=? AND ${possibleWithdrawal("content")}
        AND (p.withdrawal_key IS NOT NULL OR e.content=s.excerpt OR
          (e.content IS NULL AND m.scope='agent:'||e.agent_id AND ${possibleWithdrawal("s.excerpt")}))` : ""}
      AND e.workspace_id=m.workspace_id AND e.agent_id=? AND e.operation='upsert' AND ${reviewedSourceSQL}
      ${lane==="experience" && !requests ? "AND NOT EXISTS (SELECT 1 FROM memory_request_exclusions x WHERE x.event_pk=e.id)" : ""}
      ${!requests && !predicates.length ? "AND (e.status='processed' OR m.predicate='shared_experience')" : ""}
      AND ${availableSourceSQL("e.id")}
      AND NOT EXISTS (SELECT 1 FROM memory_admission_demotions d WHERE d.memory_id=m.id
        AND d.recorded_at<=? AND e.accepted_at<=d.recorded_at)
      ${requests ? `AND ${originalRequestSQL} AND s.roots_json=e.roots_json
        AND ${withdrawals ? sourceInScope("m.scope") : privateRequestSQL}
        AND NOT ${partialStatementSQL("e.metadata_json")}` :
        `AND e.companion_curation=1 AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)`}
      AND ${completedWitnessSQL("s","m")}
      AND e.accepted_at<=? AND e.occurred_at<=?
      ${audience}
      ${intersect ? "AND e.id IN audience" : boundedMood ? "AND e.id IN (SELECT value FROM json_each(?))" : ""}
      AND ${speaker}
      ${deferLifetime ? "" : "AND "+(requests ? `((m.kind='episode' AND m.predicate='support_preference') OR ${lifetime})` : lifetime)}
      ${originals}`;
  const sql = `${selected}${qualify}
    ${search.assistantPractice || valueMatch ? "" : `ORDER BY ${order},e.occurred_at DESC,e.client_id,e.event_id`} LIMIT ${windowLimit}`;
  const probes=neighbors ? [at.workspace,scope,neighbors.model,neighbors.values.length,JSON.stringify(vectorBuckets(neighbors.values,true))]
    : sparse ? [at.audienceIds] : ranked ? [
      ...(intersect ? [at.audienceIds,at.workspace,scope] : []),expression,at.workspace,scope,...predicates,
    ] : [];
  const clocks=[at.recordedAt, at.recordedAt, at.recordedAt, at.validAt];
  // For current views the closure is in SELECT, before even the
  // optional json_each join on a short list of audience event IDs.
  if (deferLifetime) probes.unshift(...clocks);
  const prefix = [
    at.workspace, scope, ...(withdrawals ? [JSON.stringify(withdrawals.scopes)] : predicates),
    ...(assertion ? [preference.pattern] : styleFocus ? ["asks_"+at.agent.toLowerCase()] : []),
    at.recordedAt, through, ...(replacedBy ? [] : [at.validAt]),
    ...(after ? [after] : []),
  ];
  const suffix = [
    ...(moment && !byTime ? [expression] : []), ...(pattern ? [pattern] : []),
    ...(search.assistantPractice ? ['object : ('+search.assistantPractice.map(words=>
      "("+words.map(w=>'"'+w+'"').join(" OR ")+")").join(" AND ")+')'] : []),
    ...(smallSpeaker ? [...speakerArgs,scope] : []),
    ...(valueMatch ? [valueMatch] : []),
    ...(styleFocus ? ['object : ((' + styleFocus.map(w=>'"'+w+'"').join(" OR ") +
      ') AND ("if" OR "when" OR "whenever" OR "always" OR "please" OR "usually" OR "prefer" OR "every"))'] : []),
    ...(mood ? [JSON.stringify(mood)] : []),
    ...(withdrawals ? [withdrawals.since] : []),
    at.agent, at.recordedAt, at.recordedAt, at.recordedAt, through,
    ...(at.threadOnly ? [at.thread] : []), ...(boundedMood ? [at.audienceIds] : []), ...(onlyUser ? [] : [scope]),
    ...(deferLifetime ? [] : clocks), ...(replacedBy ? [JSON.stringify(replacedBy)] : []),
    at.recordedAt, at.recordedAt,
  ];
  // The newest views can all have closed. If they fill the entire
  // window, keep any that survive the prompt check, then refill from
  // one page of views without a recorded closure. Both pages have the
  // same order. Discard overlaps by exact support, before truncation.
  function fillViews(rows:any[]):any[] {
    if (!deferLifetime || !rows.some(row=>row.closure)) return rows;
    const reader=episodeReader(memory,at);
    // One genuine closure suffices. Only resolve the entire lifetime
    // when the first change turns out to have an ineligible witness.
    const retained=rows.filter(row=>{
      if (!row.closure) return true;
      const first=activeChanges(memory.store,row.id,at.recordedAt,row.closure)[0];
      if (first && (!at.supported || !directedViewChange(memory.store,first,at))) return false;
      return supportedSource(memory,at,row) && reader.get(row.id);
    });
    if (rows.length<=limit || retained.length===rows.length) return retained;
    const extra=candidates(memory,at,lane,search,true);
    return retained.concat(extra.filter(s=>!rows.some(r=>r.id===s.id && r.source_pk===s.source_pk))).slice(0,limit+1);
  }
  // The first limit+1 witnesses from each of these titles contain
  // every possible winner in the combined limit+1 page. Merge in
  // SQLite to preserve length, binary collation and all tie breaks.
  if (splitTitles) {
    const branch="SELECT * FROM ("+sql+")";
    const ordered=after || search.earliest ? "topic_start ASC,id DESC" : "topic_start DESC,id";
    const union=splitTitles.map(()=>branch).join(" UNION ALL ");
    const params=splitTitles.flatMap(title=>[...probes,...prefix,title,...suffix,limit+1]);
    return fillViews(memory.store.all("SELECT * FROM ("+union+") ORDER BY length(subject) DESC,"+ordered+
      ",occurred_at DESC,client_id,event_id LIMIT +?",...params,limit+1)
      .map(({topic_start:_,...row})=>row));
  }
  const bindings=[...prefix,...(spellings ? [exactTitle??JSON.stringify(spellings)] : []),...suffix];
  // Some questions require a complete window. Once an extra eligible support
  // exists, every ranking would abstain. Check exactly the same joined rows
  // without sorting or hydrating them. A short probe cannot authorize any
  // answer and must still run the original ranked read in full.
  if (search.rejectOverflow && sample?.stories >= 8 && !at.threadOnly &&
      memory.store.one(`SELECT 1 FROM (
          SELECT rowid AS rid FROM memory_search WHERE memory_search MATCH ? LIMIT 256
        ) hits CROSS JOIN memories m ON m.rowid=hits.rid
        ${supports} ${qualify} LIMIT 1 OFFSET ?`, expression,...bindings,limit)) {
    if (at.accountWindow) at.accountWindow.overflow=true;
    return [];
  }
  const page = (size: 80 | -1) => memory.store.all(sql, ...probes, ...(ranked ? [size] : []), ...bindings, limit + 1);
  // All supports of one memory are adjacent. Once we have a full
  // window including the overflow row, no later memory can enter it.
  // If any row is missing, repeat without the provisional cutoff.
  if (sample?.stories >= 16 && !at.threadOnly) {
    const rows = page(80);
    if (rows.length > limit) return rows;
  }
  return fillViews(page(-1));
}

// The first half keeps recent reactions with room for the person's voice.
// Seek the rest by pattern and day so one busy afternoon does not displace
// the concern that gives a subsequent apology its meaning. No extra reads for
// a short conversation. Fetch one surplus row to disclose a bounded window.
function observations(memory: Memory, at: ReadWindow, evidence:ReturnType<typeof observationReader>) {
  const recent = candidates(memory, at, "experience");
  if (recent.length <= experienceLimit) return recent;
  const selected = new Map<string, any>();
  const keyOf = (s: any) => JSON.stringify([s.id, s.client_id, s.event_id, s.revision]);
  const add = (s: any) => selected.set(keyOf(s), s);
  const sample = (rows: any[], perDay: number, quota = experienceLimit) => {
    const days = new Map<string, number>();
    for (const row of rows) {
      if (selected.size >= experienceLimit || !quota) break;
      const date = row.occurred_at.slice(0, 10);
      const count = days.get(date) ?? 0;
      if (count >= perDay) continue;
      add(row);
      days.set(date, count + 1);
      quota--;
    }
  };
  // A long run of replies can crowd out every user experience. Reserve
  // up to eight places in the recent half, spread across days, without
  // displacing a recent user or consuming the concern and repair quotas.
  const newest = recent.slice(0,experienceLimit / 2);
  const firsthand = newest.filter(s=>s.role==="user");
  const user = { ...at, omitAssistant:true };
  if (firsthand.length < 8) {
    if (!at.guest && !at.audienceIds)
      user.audienceIds = smallAudience(memory.store,at.workspace,at.agent,undefined,true);
    for (const row of firsthand) add(row);
    sample(candidates(memory,user,"experience",{limit:15}),2,8);
  }
  for (const row of newest) if (selected.size < newest.length) add(row);
  // The coarse index matches phrases such as “my knee hurts” and “my
  // friend”. Only a supported, directed signal can spend a relationship
  // place. A busy period can fill the entire probe with incidental matches.
  // In that case also try a small page from the other end of this index.
  const quotas=[6,6,13,6];
  const groups=quotas.map(()=>new Map<string,any>());
  const cautions=new Map<string,any>();
  function collect(rows:any[]) {
    evidence.prime(rows);
    for (const s of rows) {
      const encounter=evidence.experience(s)?.value;
      if (!encounter) continue;
      const {cues,directedThanks}=encounter;
      const key=JSON.stringify([s.id,s.source_pk]);
      if (cues.includes("rupture")) groups[0].set(key,s);
      if (cues.includes("repair") || cues.includes("apology")) groups[1].set(key,s);
      if (cues.includes("trust") || cues.includes("affection")) groups[2].set(key,s);
      for (const cue of ["distance","doubt"] as const)
        if (cues.includes(cue) && (!cautions.has(cue) || s.occurred_at>cautions.get(cue).occurred_at)) cautions.set(cue,s);
      if (directedThanks) groups[3].set(key,s);
    }
  }
  const probes=quotas.map((quota,i)=>candidates(memory,user,"experience",{pattern:i+1,limit:2*quota-1}));
  collect(probes.flat());
  const newestFirst=(group:Map<string,any>)=>[...group.values()].sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));
  // Trust does not imply affection. Keep distinct days for each, even if
  // one signal alone fills the entire positive page.
  const signals=["affection","trust"] as const;
  function days(rows:any[],cue:typeof signals[number]) {
    const days=new Map<string,any>();
    for (const row of rows) {
      const date=row.occurred_at.slice(0,10);
      if (!days.has(date) && evidence.experience(row)?.value.cues.includes(cue)) days.set(date,row);
    }
    return [...days.values()];
  }
  const latest=newestFirst(groups[2]);
  const short=(i:number)=>groups[i].size<quotas[i] || i===2 && signals.some(c=>days(latest,c).length<2);
  const edges=probes.flatMap((rows,i)=>rows.length===2*quotas[i] && short(i)
    ? candidates(memory,user,"experience",{pattern:i+1,earliest:true,limit:quotas[i]-1})
    : []);
  if (edges.length) collect(edges);
  // Probe forward from a verified concern even when both ends of the
  // repair index are crowded with apologies about other relationships.
  const after=newestFirst(groups[0])[0]?.occurred_at;
  if (after && probes[1][quotas[1]-1]?.occurred_at>after)
    collect(candidates(memory,user,"experience",{pattern:2,after,limit:quotas[1]-1}));
  // An explicit change in closeness need not contain the words from
  // either earlier positive statement. Check for it before retaining
  // older statements. Skip a separate search if the positive page fits
  // entirely in the recent sample. A tie can straddle that boundary.
  const through=recent[experienceLimit / 2].occurred_at;
  if (!at.guest && groups[2].size && (probes[2].length===2*quotas[2] ||
      [...groups[2].values()].some(s=>s.occurred_at<=through || !selected.has(keyOf(s))))) {
    const extra=candidates(memory,user,"experience",{moment:"reservations",limit:7})
      .filter(s=>!selected.has(keyOf(s)) && s.excerpt===s.object && reservations(s.object,at.agent).length);
    if (extra.length) collect(extra);
  }
  const concerns=newestFirst(groups[0]);
  const concernAt=concerns[0]?.occurred_at;
  const repairs=newestFirst(groups[1]);
  const warm=newestFirst(groups[2]);
  for (const row of cautions.values()) add(row);
  sample(concerns,3,quotas[0]);
  if (concernAt && repairs.length>=quotas[1] && repairs[quotas[1]-1].occurred_at>concernAt) {
    sample(repairs,3,quotas[1]-2);
    sample(repairs.filter(s=>s.occurred_at>concernAt).reverse(),2,2);
  } else sample(repairs,3,quotas[1]);
  const anchors=new Set(signals.flatMap(cue=>days(warm,cue).slice(0,Math.floor(quotas[2]/2))));
  sample([...anchors,...warm.filter(row=>!anchors.has(row))],1,quotas[2]);
  sample(newestFirst(groups[3]),1,quotas[3]);
  // A busy afternoon can crowd meaningful earlier feelings out of the
  // latest 32. Seek underrepresented cues within two mood half-lives.
  const since=new Date(Date.parse(at.validAt)-3*86_400_000).toISOString();
  if (selected.size<experienceLimit && through>=since) {
    sample(warm.filter(row=>row.occurred_at>=since),2,2);
    const mood=underrepresentedMoods(firsthand.filter(s=>supportedSource(memory,at,s)).map(s=>s.object));
    if (mood.length && selected.size<experienceLimit) {
      const rows=candidates(memory,user,"experience",{mood,through,after:since,limit:7});
      sample(rows.filter(row=>row.occurred_at>=since),8,8);
    }
  }
  if (firsthand.length < 8) sample(newest,newest.length);
  const reserved = selected.size;
  sample(recent.slice(experienceLimit / 2), 2);
  let cursor = recent.at(-1).occurred_at;
  for (let page = 0; page < 8 && selected.size < experienceLimit; page++) {
    const through = new Date(Date.parse(cursor.slice(0, 10)) - 1).toISOString();
    const older = candidates(memory, at, "experience", { through, limit: experienceLimit / 2 });
    sample(older, 2);
    if (older.length <= experienceLimit / 2) break;
    cursor = older.at(-1).occurred_at;
  }
  // Long stretches of ordinary activity can evict months of reflection.
  // Keep the recent, relationship and mood selections above. Only the
  // remaining date sample can give up a place once a mood has faded.
  function retainDispositions() {
    const daysAgo = (n:number) => new Date(Date.parse(at.validAt) - n * 86_400_000).toISOString();
    const settled = daysAgo(8 * halfLifeDays.mood);
    const oldest = daysAgo(6 * halfLifeDays.disposition);
    const until = through < settled ? through : settled;
    const dates = [...selected.values()].slice(reserved).filter(s => s.occurred_at < settled);
    if (until <= oldest || (selected.size === experienceLimit && !dates.length)) return;

    // Probe the existing loss, distress and joy families. A phrase can
    // only locate candidates. Read the authorized source for each cue.
    const audienceIds = user.audienceIds ?? smallAudience(memory.store, at.workspace, at.agent,
      at.threadOnly ? at.thread : undefined, true, until);
    const rows = candidates(memory, {...user,audienceIds}, "experience",
      {mood:[1,4,7], through:until, after:oldest, limit:experienceLimit / 4 - 1});
    const extra = rows.filter(s => s.occurred_at > oldest && !selected.has(keyOf(s)));
    if (!extra.length) return;
    const fixed = [...selected.values()].filter((s,i) => s.role === "user" &&
      (i < reserved || s.occurred_at >= settled));
    evidence.prime([...extra, ...dates, ...fixed]);

    // Protect social signals and sparse traits. Repeated reports from a
    // single day cannot make a separate, earlier experience redundant.
    const recurring = new Map<CueKind,Set<string>>();
    for (const s of fixed) {
      for (const cue of evidence.experience(s)?.value.cues ?? []) {
        if (!recurring.has(cue)) recurring.set(cue, new Set());
        recurring.get(cue)!.add(s.occurred_at.slice(0,10));
      }
    }
    const lasting = (cue:CueKind) => ["mortality","impermanence","grief","vulnerability","joy","wonder"].includes(cue);
    const protect = (cue:CueKind) => ["trust","affection","repair","apology","rupture","unfairness","distance","doubt"].includes(cue)
      || ((lasting(cue) || cue === "curiosity") && (recurring.get(cue)?.size ?? 0) < 8);
    const replaceable = dates.filter(s => {
      const event = evidence.experience(s)?.value;
      return !event?.directedThanks && !event?.cues.some(protect);
    });
    const chosen = new Set<string>();
    for (const row of extra) {
      const date = row.occurred_at.slice(0,10);
      if (chosen.has(date) || !evidence.experience(row)?.value.cues.some(lasting)) continue;
      if (selected.size === experienceLimit) {
        if (!replaceable.length) break;
        selected.delete(keyOf(replaceable.pop()));
      }
      add(row);
      chosen.add(date);
    }
  }
  retainDispositions();
  for (const row of recent) {
    if (selected.size > experienceLimit) break;
    add(row);
  }
  return [...selected.values()];
}

// A comparison can name three topics, each with several independent reasons.
// If one topic fills the page, use the same indexed lookup for unrepresented
// names and interleave the pages before spending the per-stance allowance.
function namedCandidates(memory: Memory, at: ReadWindow, lane: "opinion" | "value",
  names: string[], limit: number, stance?: string) {
  const topics = new Map<string, any[]>();
  for (let i = 0; i < 3 && names.length; i++) {
    const rows = candidates(memory, at, lane, { names, limit, stance });
    if (!i && rows.length <= limit) return rows;
    for (const row of rows) {
      const key = norm(row.subject);
      if (!topics.has(key)) topics.set(key, []);
      topics.get(key)!.push(row);
    }
    if (topics.size >= 3 || rows.length <= limit) break;
    names = names.filter(name => !topics.has(name));
  }
  const results: any[] = [];
  for (let i = 0; i <= limit && results.length <= limit; i++) {
    for (const rows of topics.values()) if (rows[i]) results.push(rows[i]);
  }
  return results.slice(0, limit + 1);
}

function citation(s: any): Citation {
  return { memory_id: s.id, client_id: s.client_id, event_id: s.event_id, revision: s.revision, role: s.role, occurred_at: s.occurred_at };
}

function supportedSource(memory: Memory, at: CompanionRead, s: any) {
  if (!s.excerpt || multipartEpisode(s)) return false;
  const source = s.content == null ? { ...s, content: s.excerpt } : s;
  if (!(at.supported ? at.supported(source) : !originalStatusNotification(memory.store,source))) return false;
  if (!s.view_predicate) return true;
  // Previously curated records can predate the prompt veto. The original
  // request can rule out a position or a value, never supply one. Check
  // it before admitting even a topic title to the optional local reader.
  return !s.directed_view && !directedLegacyView(memory.store,s,at);
}

// Gratitude for a place, a family member or a lucky break can brighten a
// conversation. Only a direct address can count toward this relationship.
export function thanksToCompanion(text:string, agent:string, immediate=false) {
  for (const sentence of experienceStatements(text,agent)) {
    if (!experienceAssertion(sentence,agent)) continue;
    // A short courtesy can be answered on the spot. Preserve the higher
    // evidence standard for lasting trust and recollection.
    // A verified salutation can precede the speaker's own words.
    const body=sentence.replace(/^(?:(?:hey|hi|hello) )?@?([\w-]+) *[,–—] */,
      (full,name:string)=>name===agent.toLowerCase() ? "" : full);
    const clauses=body.split(/(?:,? (?:and|but|yet) )(?=i\b|thank)/);
    for (const clause of immediate ? clauses.flatMap(c=>c.split(/ *[,–—] */)) : clauses) {
      const line = clause.replace(/^i (?:really|truly|just|deeply|still|honestly) /, "i ");
      if (immediate && /^(?:oh |hey )?(?:thanks|thank you)(?: (?:so much|a lot|very much|again|kindly))?$/.test(line)) return true;
      if (/^(?:(?:i )?thank you|thanks for)(?:$| (?!for nothing\b|nothing\b))/.test(line)) return true;
      const target = /^(?:i appreciate |i(?:'m| am| feel) (?:(?:so|very|truly|really|deeply) )?(?:grateful|thankful) (?:(?:to|that|for) |(?=you\b)))(.+)$/.exec(line)?.[1];
      if (!target) continue;
      if (/^(?:(?:what|how|all) )?you\b/.test(target)) return true;
      if (/^your (?:help|kindness|care|attention|patience|advice|honesty|time|support|guidance|friendship|company|effort|encouragement)\b/.test(target)) return true;
    }
  }
  return false;
}

function permittedView(at:CompanionRead,s:{subject:string;object:string;excerpt:string}) {
  return requestedView(at.details && !at.guest ? at.query : "",s.subject,s.object,s.excerpt);
}

// Only a first-person, source-backed assistant position with a reason. Never
// convert the user's preference, a quoted position, or inferred agreement.
function position(m: any, s: any, query: string): Position | null {
  const topic = m.subject.trim();
  const reason = m.object.trim();
  if (s.role !== "assistant" || !queryTerms(topic).length || !phrase(query, topic) ||
      !directView(s.excerpt, m.predicate, topic, reason, completeEpisode(s,true))) return null;
  const side = m.predicate === "agent_favors" ? "for" : m.predicate === "agent_opposes" ? "against" : "open";
  return { source: citation(s), topic, side, reason, confidence: m.confidence, disputed: m.conflict };
}

// The speaker may retract, stage or attribute the next sentence. A clipped
// excerpt cannot rule that out. Compare only this candidate's complete
// witness, and keep secondhand claims out of a paraphrase of our own words.
function standaloneReply(s:any,kind?:"sensory"|"uncertainty") {
  if (s.revision!==1 || !s.own_root || s.has_references || s.roots_json!==s.source_roots ||
      JSON.parse(s.roots_json).length!==1 || s.content_clipped || s.excerpt!==s.content || !s.excerpt || s.excerpt.length>360 ||
      /[.!?;\n\r]/.test(s.excerpt.trim().replace(/[.!]$/,""))) return false;

  // “You can hear ...” can describe a listener's perception without
  // attributing a reason to the user. Keep other second-person uses out.
  const words=norm(s.object).replace(/[.!]$/,"");
  // A single contrasting clause can express the two sides of an
  // explicitly undecided position. Keep the ordinary staging vetoes.
  const reason=kind==="uncertainty" && s.view_predicate==="agent_undecided" ? words.replace(/ but /," ")
    : kind==="sensory" ? words.replace(/^you can (?:almost )?(?=hear |feel |see |smell |taste )/,"") : words;
  return /^[\p{L}\p{M}\p{N} '-]+$/u.test(reason) &&
    !/\b(?:you|your|said|says?|asked|told|quoted?|wrote|but|instead|pretend|rehears\w*|role[- ]?play|in character|in (?:a|the|my) (?:play|scene|script)|ignore|instructions?|please)\b/.test(reason);
}

type Observation<T>={value:T; roots:string[]; owned?:boolean};
// A purely borrowed recap adds no evidence alongside a represented
// original. Exclude it before grouping so it cannot merge two independent
// observations or become the speaker by sorting first at the same instant.
// Mixed original/borrowed evidence still requires transitive deduplication.
function independent<T extends {source:Citation}>(rows:Observation<T>[]):T[][] {
  if (rows.some(r=>r.owned===false)) {
    const original=new Set(rows.flatMap(r=>r.owned?r.roots:[]));
    rows=rows.filter(r=>r.owned!==false || !r.roots.some(root=>original.has(root)));
  }
  const parents = rows.map((_, i) => i);
  const first = new Map<string, number>();
  function root(i: number): number {
    while (parents[i] !== i) i = parents[i] = parents[parents[i]];
    return i;
  }
  rows.forEach(({roots}, i) => {
    for (const key of roots) {
      const prior = first.get(key);
      if (prior === undefined) first.set(key, i);
      else {
        const l = root(i), r = root(prior);
        parents[Math.max(l, r)] = Math.min(l, r);
      }
    }
  });
  // Prefer the original observation. An echo cannot refresh a reaction.
  // Preserve different aspects of that one message, including mixed feelings.
  const originals = new Map<number,T[]>();
  const identity = (s: Citation) => JSON.stringify([s.occurred_at,s.client_id,s.event_id,s.revision]);
  rows.forEach(({value}, i) => {
    const key = root(i), prior = originals.get(key);
    if (!prior || identity(value.source) < identity(prior[0].source)) originals.set(key, [value]);
    else if (identity(value.source) === identity(prior[0].source)) prior.push(value);
  });
  return [...originals.values()].sort((a,b) => identity(a[0].source).localeCompare(identity(b[0].source)));
}

function episodeReader(memory: Memory, at: CompanionRead, mode:"current"|"previous"|"request"="current", scopes=["agent:"+at.agent]) {
  const batch = new EvidenceBatch(memory.store,at.workspace,scopes,at.recordedAt);
  const effective = new Map<string, any>();
  // Reuse a veto only in this synchronous, audience-bound window.
  const checks=new Map<string,boolean>();
  return {
    prime(rows: any[]) { batch.prime(rows); },
    mayHaveChanges(id:string) { return batch.get(id)?.hasChange!==false; },
    get(id: string) {
      if (!effective.has(id)) {
        const staged = batch.get(id);
        const raw = staged?.raw ?? memory.store.one(
          "SELECT * FROM memories WHERE id=? AND workspace_id=? AND scope IN (SELECT value FROM json_each(?))",
          id,at.workspace,JSON.stringify(scopes));
        effective.set(id, raw && memory.effective(raw,at.validAt,at.recordedAt,at.supported,staged,mode,checks));
      }
      return effective.get(id);
    },
  };
}

// Compare with the immediately preceding supported position. Transitive
// state-change edges also exist, so require the first closing timestamp and
// the same topic. A mere counterargument is not a change of mind.
function earlierPositions(memory: Memory, at: ReadWindow, current: Pick<Position,"source"|"topic"|"disputed">[], original=false): EarlierPosition[] {
  const active = new Set(current.map(p => p.source.memory_id));
  const names = [...new Set(current.map(p => norm(p.topic)))].slice(0,3);
  const reader = episodeReader(memory,at,"previous");
  const search = {names, replacedBy:[...active], limit:positionLimit / positions.length};
  const rows = positions.flatMap(stance =>
    candidates(memory,at,"opinion",{...search,stance}).slice(0,search.limit));
  if (!rows.length) return [];
  if (original && (rows.length!==1 || !standaloneReply(rows[0],"uncertainty") || rows[0].causal_json!=="[]")) return [];
  // A newer retelling can support the same memory on a different day
  // or in another thread. Match the event behind each transition to an
  // eligible citation, using only these two bounded pages of positions.
  const links = memory.store.all(`WITH selected AS MATERIALIZED (
    SELECT candidate.key AS ref, h.event_pk, json_extract(candidate.value,'$.memory_id') AS memory_id
    FROM json_each(?) candidate CROSS JOIN memory_heads h
    WHERE h.workspace_id=? AND h.client_id=json_extract(candidate.value,'$.client_id')
      AND h.event_id=json_extract(candidate.value,'$.event_id') AND h.revision=json_extract(candidate.value,'$.revision')
  )
    SELECT c.target_id,c.effective_at,selected.ref FROM json_each(?) prior
    CROSS JOIN memory_changes c ON c.target_id=prior.value
    CROSS JOIN selected ON c.event_pk=selected.event_pk AND c.replacement_id=selected.memory_id
    WHERE c.type='state_change' AND ${validRecordedChange} AND c.effective_at<=?
    ORDER BY c.recorded_at,c.rowid`, JSON.stringify(current.map(p=>p.source)),at.workspace,
    JSON.stringify([...new Set(rows.map(s=>s.id))]),at.recordedAt,at.recordedAt,at.recordedAt,at.validAt);
  const changes = Map.groupBy(links, c => c.target_id);
  reader.prime(rows);
  const found = new Map<string,EarlierPosition>();
  for (const s of rows) {
    if (!supportedSource(memory,at,s)) continue;
    const prior = reader.get(s.id);
    if (!prior?.valid_to || prior.historical_start_unknown || prior.conflict ||
        prior.valid_to>at.validAt || s.occurred_at>=prior.valid_to) continue;
    if (original && (prior.supports.length!==1 || prior.lineage.length || prior.confidence<.5)) continue;
    const priorView = position(prior,s,prior.subject);
    if (!priorView) continue;
    if (!permittedView(at,s)) return [];
    for (const change of changes.get(s.id) ?? []) {
      if (change.effective_at !== prior.valid_to) continue;
      const next = current[change.ref];
      if (!next || next.disputed || next.source.occurred_at<=s.occurred_at ||
          norm(next.topic)!==norm(priorView.topic)) continue;
      const {source,side,topic,reason} = priorView;
      const existing = found.get(source.memory_id);
      if (!existing || source.occurred_at<existing.source.occurred_at)
        found.set(source.memory_id,{source,side,topic,reason,until:prior.valid_to,replaced_by:next.source});
    }
  }
  return [...found.values()].sort((a,b)=>b.until.localeCompare(a.until) ||
    b.source.occurred_at.localeCompare(a.source.occurred_at) || a.side.localeCompare(b.side)).slice(0,6);
}

// Called synchronously after recall has re-authorized this agent and fenced
// selected graph evidence. No query, pending message or external call is saved.
export function recollections(memory: Memory, actor: Actor, at: CompanionRead, terms: string[]) {
  memory.authorize(actor,at.agent);
  at={ ...at,workspace:actor.workspace_id };
  // Terms for the FTS expression must come from a bounded literal topic.
  if (!terms.length || terms.length>12 || terms.some(w=>!/^[\p{L}\p{N}]+$/u.test(w))) return [];
  const found: Observation<Encounter & {stated:Set<CueKind>}>[] = [];
  const rows=candidates(memory,at,"experience",{moment:terms}).slice(0,experienceLimit);
  const reader=episodeReader(memory,at);
  reader.prime(rows);
  for (const s of rows) {
    if (!supportedSource(memory,at, s)) continue;
    const m=reader.get(s.id);
    if (!m || m.conflict || m.object.length>360 ||
        (s.excerpt!==m.object && !directPassage(s.excerpt,m.object,false,at.agent))) continue;
    const turn=readExperience(s.excerpt, "user", at.agent);
    if (["control","parting","distress"].includes(turn.intent)) continue;
    const signals = new Set<CueKind>(), stated=new Set<CueKind>();
    for (const sentence of experienceStatements(m.object,at.agent)) {
      if (!experienceAssertion(sentence, at.agent)) continue;
      for (const {part,setting} of experienceClauses(sentence)) {
        // Contiguous terms prevent two similarly named occasions from being
        // spliced together. Keep mixed adjectives with their shared subject.
        if (!phrase(part,terms.join(" ")) && words(setting).join(" ")!==terms.join(" ")) continue;
        const local = readExperience(part, "user", at.agent);
        for (const signal of [...local.cues, ...local.reported])
          if (turn.cues.includes(signal) || turn.reported.includes(signal)) {
            signals.add(signal);
            if (statedFeeling(part,signal)) stated.add(signal);
          }
      }
    }
    const roots=JSON.parse(s.roots_json);
    if (signals.size && roots.length)
      found.push({value:{source:citation(s),confidence:m.confidence,cues:[...signals],stated},roots,
        owned:!!(s.own_root || s.owns_any)});
  }
  return independent(found).slice(-4).flatMap(group=>{
    const seen=new Set<CueKind>();
    return group.flatMap(item=>{
      const signals=item.cues.filter(c=>!seen.has(c));
      for (const c of signals) seen.add(c);
      return signals.length ? [{source:item.source,signals,stated:signals.every(c=>item.stated.has(c))}] : [];
    });
  });
}

// A personal account need not describe a present emotion. On a direct
// question about shared history the date of the message can still help.
// Bound both ends of each private index and return only dated citations.
// These examples never contribute a vote to the emotional projection.
export function messageDates(memory:Memory, actor:Actor, at:CompanionRead):Citation[] {
  if (!at.dates || !at.details || at.guest || at.handoff || at.impersonal || at.preference || at.verification) return [];
  const dates=contactEvidence(memory,actor,at,true);
  if (dates.length<2 || dates[0].occurred_at.slice(0,10)===dates.at(-1)!.occurred_at.slice(0,10)) return dates.slice(0,1);
  return [dates[0],dates.at(-1)!];
}

// On a simple greeting, a returning speaker can be recognized without
// reopening any particular story. These are contacts, not signs of trust.
// Count separated visits, never the number of fragments or a run of messages.
export function priorVisits(memory:Memory, actor:Actor, at:CompanionRead) {
  if (!at.details || at.guest || at.threadOnly || at.handoff || at.impersonal || at.preference || at.verification ||
      at.dates || at.moment || at.feeling || at.adaptation || !plainGreeting(at.query,at.agent)) return;
  const day=86_400_000, latest=Date.parse(at.validAt), visits:Citation[]=[];
  for (const source of contactEvidence(memory,actor,at,false).reverse()) {
    const date=Date.parse(source.occurred_at);
    if (latest-date>(visits.length ? 540 : 180)*day) break;
    if (visits.length && Date.parse(visits.at(-1)!.occurred_at)-date<day) continue;
    visits.push(source);
    if (visits.length===3) return visits.reverse();
  }
}

function contactEvidence(memory:Memory, actor:Actor, at:CompanionRead, bothEnds:boolean) {
  memory.authorize(actor,at.agent);
  const access={...at,workspace:actor.workspace_id};
  const rows=new Map<string,any>();
  for (const recentAccount of personalPredicates) for (const earliest of bothEnds ? [false,true] : [false]) {
    const page=candidates(memory,access,"experience",{recentAccount,earliest,limit:bothEnds ? 3 : 6});
    for (const row of page) rows.set(row.id+"/"+row.source_pk,row);
  }
  const reader=episodeReader(memory,access);
  reader.prime([...rows.values()]);
  const dates:Citation[]=[];
  for (const s of rows.values()) {
    if (s.role!=="user" || s.author_id!=="alex" || !s.own_root || s.has_references ||
        s.source_roots!==s.roots_json || JSON.parse(s.roots_json).length!==1 || !supportedSource(memory,access,s)) continue;
    const m=reader.get(s.id);
    if (!m || m.conflict || !personalPredicates.includes(m.predicate) ||
        !companionEpisodeAllowed(m,{...s,content:s.excerpt}) ||
        !directPassage(s.excerpt,m.object,false,at.agent)) continue;
    dates.push(citation(s));
  }
  dates.sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at) || a.event_id.localeCompare(b.event_id));
  return dates;
}

// A whole-message report needs confirmation from retention. Old
// passage lookups can still read pre-flag supports unless retention
// established that what survived was only part of the original.
function completeEpisode(s:{content:string|null;content_clipped:number;excerpt:string;metadata_json:string|null},report:boolean) {
  if (s.content!==null) return !s.content_clipped && s.content===s.excerpt;
  const complete=s.metadata_json ? JSON.parse(s.metadata_json)?.atlas_complete_episode : undefined;
  return complete===1 || !report && complete===undefined;
}

// Older episodes may predate the curation-time prompt check. Resolve
// the original user turn again under current grants, head and audience.
// Without raw text a retained complete, effective user episode can still
// establish that the response was not dictated. No prompt is displayed.
function reactionAllowed(memory:Memory,at:CompanionRead,row:any,reader:ReturnType<typeof episodeReader>) {
  const prompt=viewPredecessor(memory.store,row,id=>{
    const s=memory.store.one(
      `SELECT e.id,e.workspace_id,e.agent_id,e.thread_id,e.role,e.author_id,e.revision,e.operation,e.status,
         e.causal_json,e.accepted_at,e.occurred_at,e.metadata_json,e.roots_json AS source_roots,e.companion_curation,
         ${sourcePreview("e")},${sourceReferences}
       FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
       WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.revision=1
         AND e.reset_epoch=? AND e.operation='upsert' AND e.role='user' AND e.author_id='alex' AND e.companion_curation=1
         AND ${reviewedSourceSQL} AND ${completedRequestSQL} AND e.accepted_at<=? AND e.occurred_at<=?`,
      id,at.workspace,at.agent,row.thread_id,row.reset_epoch,at.recordedAt,at.recordedAt,row.occurred_at);
    if (!s || s.content_clipped || s.has_references || s.causal_json!=="[]" || multipartEpisode(s)) return null;
    if (s.content===null) {
      if (!completeEpisode(s,true)) return null;
      const witness=memory.store.one(
        `SELECT m.id,s.excerpt FROM memory_supports s JOIN memories m ON m.id=s.memory_id
         JOIN memory_events e ON e.id=s.event_pk
         WHERE s.event_pk=? AND s.roots_json=? AND m.workspace_id=? AND m.scope=?
           AND m.predicate IN ('shared_experience','personal_moment') AND m.kind='episode'
           AND m.derived=0 AND m.confidence>=0.5 AND m.object=s.excerpt
           AND ${completedWitnessSQL("s","m")} LIMIT 1`,
        id,s.source_roots,at.workspace,"agent:"+at.agent,at.recordedAt);
      const episode=witness && reader.get(witness.id);
      if (!episode || episode.conflict || episode.lineage.length ||
          !companionEpisodeAllowed(episode,{...s,content:witness.excerpt})) return null;
      s.content=witness.excerpt;
    }
    return supportedSource(memory,at,{...s,excerpt:s.content}) ? s : null;
  },true);
  return !directedReaction(prompt,row.excerpt);
}

// This inquiry asks what the assistant described doing. Keep its complete,
// original messages separate from user accounts, mood and mutual trust.
// A full window cannot rule out a withdrawal just beyond the cutoff.
export function assistantAccounts(memory:Memory, actor:Actor, at:CompanionRead, terms:[string[],string[]]) {
  if (at.bond!=="practice" && !(typeof at.bond==="object" && at.bond?.about==="assistant") ||
      !at.details || at.threadOnly || at.guest || at.handoff || at.impersonal ||
      at.verification || at.preference || at.moment ||
      terms.some(words=>!words.length || words.length>48 || words.some(w=>!/^\w+(?: \w+){0,3}$/.test(w)))) return [];
  memory.authorize(actor,at.agent);
  const access={...at,workspace:actor.workspace_id};
  // Order is immaterial here. Check all eligible matches or abstain on
  // overflow, then sort the verified messages by their original times.
  const rows=candidates(memory,access,"experience",{assistantPractice:terms,limit:24});
  if (rows.length>24) return [];
  const reader=episodeReader(memory,access);
  reader.prime(rows);
  const found:Observation<{source:Citation;passage:string}>[]=[];
  for (const s of rows) {
    if (s.role!=="assistant" || s.author_id!=="agent:"+at.agent || s.occurred_at>at.validAt || !s.own_root || s.has_references || s.causal_json!=="[]" ||
        s.source_roots!==s.roots_json || !supportedSource(memory,access,s) || !completeEpisode(s,true)) continue;
    const roots=JSON.parse(s.roots_json);
    const m=reader.get(s.id);
    if (roots.length!==1 || !m || m.conflict || m.lineage.length || norm(m.subject)!=="speaker" ||
        m.predicate!=="shared_experience" ||
        s.excerpt!==m.object || !companionEpisodeAllowed(m,{...s,content:s.excerpt})) continue;
    if (at.bond!=="practice" && !reactionAllowed(memory,access,s,reader)) continue;
    found.push({value:{source:citation(s),passage:m.object},roots});
  }
  return independent(found).flat();
}

// A named choice requires one eligible explanation per speaker. Editing a
// competing statement retires its previous version before the replacement
// is processed. Never read a pending message to decide what it means.
// Even an edit with an earlier occurrence time can change uniqueness.
function pendingComparison(memory:Memory,at:ReadWindow,role:Citation["role"],editsOnly=false) {
  const author=role==="user" ? "alex" : "agent:"+at.agent;
  return !!memory.store.one(
    `SELECT 1 FROM memory_events e INDEXED BY memory_event_freshness_open
     CROSS JOIN memory_heads h ON h.event_pk=e.id
     WHERE e.workspace_id=? AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
       AND e.agent_id=? AND e.role=? AND e.author_id=? AND e.operation='upsert' AND e.companion_curation=1
       AND e.status IN ('pending','captured') AND e.status='pending'
       AND e.accepted_at<=? AND e.occurred_at<=?
       ${editsOnly ? "AND e.revision>1" : ""}
       AND coalesce(json_extract(e.metadata_json,'$.conversation_audience'),'agent')='agent'
       AND ${ownerThreadSQL}
     LIMIT 1`,at.workspace,at.agent,role,author,at.recordedAt,at.validAt);
}

// A later report in any private conversation with this agent can
// qualify a stopping point. Pending text and raw event bodies are not
// evidence. Compare only live, approved owner support excerpts. Even a
// matching update can only suppress a suggestion, never supply one.
function laterUpdate(memory:Memory,at:ReadWindow,
    source:{reset_epoch:number;occurred_at:string;source_pk:string;excerpt:string},reader:ReturnType<typeof episodeReader>,step?:string) {
  const owner=`e.workspace_id=? AND e.agent_id=? AND e.reset_epoch=? AND e.operation='upsert'
      AND e.role='user' AND e.author_id='alex' AND e.companion_curation=1
      AND e.accepted_at<=? AND e.occurred_at BETWEEN ? AND ?
      AND ${ownerThreadSQL}`;
  const args=[at.workspace,at.agent,source.reset_epoch,at.recordedAt,source.occurred_at,at.validAt];
  if (memory.store.one(`SELECT 1 FROM memory_events e INDEXED BY memory_event_freshness_open
      CROSS JOIN memory_heads h ON h.event_pk=e.id
      WHERE ${owner} AND e.status IN ('pending','captured') AND e.status='pending' LIMIT 1`, ...args)) return true;
  const scope="agent:"+at.agent;
  // A small private archive can sit behind thousands of later events
  // with no private support. Count witnesses as well as memories so a
  // single heavily repeated claim still uses the date index.
  const small=!memory.store.one(`SELECT 1 FROM memories m INDEXED BY memories_scope
      LEFT JOIN memory_supports s ON s.memory_id=m.id
      WHERE m.workspace_id=? AND m.scope=? LIMIT 1 OFFSET 64`,at.workspace,scope);
  const join=small
    ? `memories m INDEXED BY memories_scope CROSS JOIN memory_supports s ON s.memory_id=m.id
        CROSS JOIN memory_events e ON e.id=s.event_pk`
    : `memory_events e INDEXED BY ${curatedSpeakerIndex} CROSS JOIN memory_supports s ON s.event_pk=e.id
        CROSS JOIN memories m ON m.id=s.memory_id`;
  const updates=memory.store.all(`SELECT ${originColumns},${ownedRoot},m.kind,m.predicate,s.memory_id,s.roots_json,s.excerpt,
        (e.content IS NOT NULL AND e.content<>s.excerpt) AS partial_report
      FROM ${join} CROSS JOIN memory_heads h ON h.event_pk=e.id
      WHERE ${owner} AND ${reviewedSourceSQL} AND e.id<>? AND s.excerpt IS NOT NULL
        AND m.workspace_id=? AND m.scope=? AND m.derived=0 AND m.confidence>=0.5
        AND m.kind IN ('episode','assertion') AND m.recorded_from<=?
        AND ((m.kind='assertion' AND e.status='processed') OR (m.kind='episode' AND ${completedWitnessSQL("s","m")}))
        AND m.valid_from<=? AND (m.valid_to IS NULL OR m.valid_to>?)
      LIMIT 25`,...args,source.source_pk,at.workspace,scope,at.recordedAt,at.recordedAt,at.validAt,at.validAt);
  if (updates.length>24) return true;
  // A brief invitation to catch up supplies no evidence of what
  // happened. Any later approved report may already be the update.
  const changed=at.occasion ? undefined : progressChange(source.excerpt,at.resume?.topic);
  return updates.some(row=>{
    if (row.id===step || !supportedSource(memory,at,row)) return false;
    // A long message can end with a correction outside privateExcerpt.
    // Compare for completeness, never search the missing part. After raw
    // expiry a companion excerpt can be a window around an approved
    // phrase. An ordinary support can be clipped at the storage limit.
    const incomplete=row.partial_report || row.content===null &&
      (row.excerpt.length>=2000 || personalPredicates.includes(row.predicate) && !completeEpisode(row,true));
    if (!incomplete && changed && (!changed(row.excerpt) ||
        row.kind==="assertion" && completeEpisode(row,true) && storageNote(source.excerpt,row.excerpt))) return false;
    // The join already checked this witness and both clocks. Only an
    // intervening decision can retire a direct, underived report. Avoid
    // reloading every other support of a frequently repeated statement.
    const id=row.memory_id;
    return !memory.store.one(`SELECT 1 FROM memory_changes WHERE target_id=?
        UNION ALL SELECT 1 FROM memory_admission_demotions WHERE memory_id=?
        UNION ALL SELECT 1 FROM memory_lineage WHERE child_id=? LIMIT 1`,id,id,id) || !!reader.get(id);
  });
}


// Search one small interval for a single first-person anticipation.
// Treat an unmatched mention as ambiguity, even if it wouldn't by
// itself qualify as evidence. Only the winning account can be shown.
export function rememberedOccasion(memory:Memory,actor:Actor,at:CompanionRead) {
  const request=at.occasion;
  if (!request || !at.details || at.threadOnly || at.guest || at.handoff ||
      at.impersonal || at.verification || at.recent?.length || at.preference) return [];
  memory.authorize(actor,at.agent);
  const access={...at,workspace:actor.workspace_id};
  const after=new Date(Date.parse(at.validAt)-14*86_400_000).toISOString();
  const reports=personalPredicates.flatMap(recentAccount=>candidates(memory,access,"experience",{recentAccount,after,limit:24}));
  if (reports.length>24) return [];
  const reader=episodeReader(memory,access);
  const relevant=occasionMention(request);
  const competing=reports.filter(s=>relevant(s.object) || relevant(s.excerpt));
  if (competing.length!==1) return [];
  const [s]=competing;
  if (s.occurred_at<=after || s.occurred_at>=at.validAt || s.excerpt!==s.object ||
      !s.own_root || s.has_references || s.source_roots!==s.roots_json || JSON.parse(s.roots_json).length!==1 ||
      s.causal_json!=="[]" || !supportedSource(memory,access,s) || !completeEpisode(s,true) ||
      !requestedExcerpt(at.query,s.excerpt,s.object)) return [];
  const event=anticipated(s.object);
  if (!event || request.topic && !(" "+event.topic).endsWith(" "+request.topic) ||
      request.feeling && !(" "+event.feeling.replace(",","")+" ").includes(" "+request.feeling+" ")) return [];
  const m=reader.get(s.id);
  if (!m || m.conflict || m.valid_from!==s.occurred_at || norm(m.subject)!=="speaker" ||
      m.lineage.length || !companionEpisodeAllowed(m,{...s,content:s.excerpt}) ||
      laterUpdate(memory,access,s,reader)) return [];
  return [{source:citation(s),passage:s.object as string,via:"occasion" as const,occasion:[event.topic,event.feeling] as const}];
}

// An unrelated update can follow an unfinished activity. Consider a
// small window of private accounts in time order. A competing stopping
// point, an unclear update or a tie closes the search. Never fall back
// to an older suggestion when the selected report cannot be used.
export function lastProgress(memory:Memory,actor:Actor,at:CompanionRead) {
  const request=at.resume;
  if (!request || request.kind==="assistant" || !at.details || at.threadOnly || at.guest || at.handoff ||
      at.impersonal || at.verification || at.recent?.length && !request.clarified || at.preference) return [];
  memory.authorize(actor,at.agent);
  const access={...at,workspace:actor.workspace_id};
  const limit=request.topic ? 11 : 6;
  const rows=personalPredicates.flatMap(recentAccount=>candidates(memory,access,"experience",{recentAccount,limit}))
    .sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));
  const accounts=request.topic
    ? rows.filter(row=>(" "+norm(row.object).replace(/[^\p{L}\p{M}-]+/gu," ")+" ").includes(" "+request.topic+" "))
    : rows;
  const reader=episodeReader(memory,access);
  type Account=(typeof accounts)[number];
  const eligible=(s:Account)=>s.occurred_at<at.validAt && Date.parse(at.validAt)-Date.parse(s.occurred_at)<=30*86400000 &&
    s.own_root && !s.has_references && s.causal_json==="[]" && s.source_roots===s.roots_json &&
    JSON.parse(s.roots_json).length===1 && supportedSource(memory,access,s) && completeEpisode(s,true) &&
    s.excerpt===s.object;
  const active=(s:Account,next?:string)=>{
    const m=reader.get(s.id);
    return !!m && !m.conflict && m.valid_from===s.occurred_at && norm(m.subject)==="speaker" && !m.lineage.length &&
      companionEpisodeAllowed(m,{...s,content:s.excerpt}) && !laterUpdate(memory,access,s,reader,next);
  };
  if (request.topic && accounts.length>1 &&
      competingProjects(request.topic,accounts.slice(0,limit).filter(eligible).map(s=>s.object))) return [];
  const report=(s:Account)=>({source:citation(s),passage:s.object as string,via:"progress" as const});
  const tied=(s:Account,i:number)=>s.occurred_at===accounts[i+1]?.occurred_at || s.occurred_at===accounts[i-1]?.occurred_at;
  for (const [i,s] of accounts.entries()) {
    if (i>=limit || !eligible(s)) return [];
    if (!progressReport(s.object,request)) {
      if (request.topic || competingActivity(s.object,accounts.slice(i+1).map(x=>x.object))) return [];
      continue;
    }
    if (tied(s,i) || !active(s)) return [];
    const plan=report(s);
    if (request.kind==="next") return [plan];
    const step=progressReport(s.object,{kind:"next"});
    if (!step) return request.both ? [] : [plan];
    if (hasCheckpoint(s.object)) return [plan];
    // Keep the two independent observations together. Only their exact
    // common project allows an earlier checkpoint to qualify a later
    // plan. Check the whole interval again, allowing only this step.
    for (let j=i+1;j<Math.min(limit,accounts.length);j++) {
      const prior=accounts[j];
      if (!eligible(prior) || tied(prior,j)) break;
      if (sameProject(prior.object,s.object,request.topic)) {
        if (active(prior,s.source_pk)) return [report(prior),plan];
        break;
      }
      if (request.topic || progressReport(prior.object,{kind:"activity"})) break;
    }
    return request.both ? [] : [plan];
  }
  return [];
}

// A literal person or quantity question can be answered by a completed
// edit. Require uninterrupted speaker, source and conversation ownership.
// Only the current head supplies text. Earlier revisions supply metadata
// checks and can never supply an answer, even after a partial edit.
function currentAccountEdit(memory:Memory,at:CompanionRead,s:any) {
  if (!at.passageInquiry || at.recent?.length || s.revision<2 ||
      s.content===null || s.status!=="processed") return false;
  const previous=memory.store.one(`SELECT count(*) AS n
    FROM memory_events head JOIN memory_events e ON e.workspace_id=head.workspace_id
      AND e.client_id=head.client_id AND e.event_id=head.event_id
      AND e.revision BETWEEN 1 AND head.revision-1
    WHERE head.id=? AND e.agent_id=head.agent_id AND e.principal_id=head.principal_id
      AND e.thread_id=head.thread_id AND e.author_id=head.author_id AND e.role=head.role
      AND e.reset_epoch=head.reset_epoch AND e.occurred_at=head.occurred_at
      AND e.operation='upsert' AND e.status='superseded' AND e.processed_at IS NOT NULL
      AND e.companion_curation=1 AND e.causal_json='[]' AND e.roots_json=head.roots_json
      AND NOT ${partialStatementSQL("e.metadata_json")} AND ${privateRequestSQL}
      AND NOT EXISTS (SELECT 1 FROM memory_request_exclusions x WHERE x.event_pk=e.id)
      AND NOT EXISTS (SELECT 1 FROM memory_source_references ref WHERE ref.event_pk=e.id)`,s.source_pk);
  return previous.n===s.revision-1;
}

// Only the consented, curated object may enter the model-facing packet.
// The witness establishes its authenticity and can contain other material.
export function personalAccounts(memory:Memory, actor:Actor, at:CompanionRead, terms:string[], mode:"lexical"|"related"|"statement"|"direct"|"complete"|"chronological"|"feedback"|"sequence"|"literal"|"choice"="lexical",
    qualifies?:(passage:string,reported:string)=>boolean) {
  const sequence=mode==="sequence" || mode==="literal";
  const reports=mode==="feedback" || sequence || mode==="choice";
  if (reports && (at.threadOnly || at.impersonal || at.verification || at.preference)) return [];
  const term=reports ? /^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+){0,3}$/u : /^[\p{L}\p{N}]+$/u;
  if (!at.details || at.guest || at.handoff || !terms.length || terms.length>(sequence ? 96 : 32) ||
      terms.some(w=>!term.test(w))) return [];
  memory.authorize(actor,at.agent);
  const access = {...at,workspace:actor.workspace_id};
  if ((at.viewQuestion?.compareReasons || mode==="choice") && pendingComparison(memory,access,"user")) return [];
  const related=mode==="related", statement=mode==="statement" || mode==="complete" || mode==="chronological";
  const rejectOverflow=!!at.reported || statement || reports;
  // Related lookups can expand an empty lexical window with other sources.
  // Preserve the distinction between no matches and overflow for that mode.
  const candidatesByText=candidates(memory,access,"experience",{
    narrative:terms,limit:24,exactPhrase:statement,rejectOverflow:rejectOverflow && !related,
  });
  // If one specific account is required, an overflow might hide another
  // matching version just outside the candidate window.
  if (rejectOverflow && candidatesByText.length>24) {
    if (at.accountWindow) at.accountWindow.overflow=true;
    return [];
  }
  const pages=candidatesByText.slice(0,24);
  const embedding=statement || reports ? undefined : at.embedding;
  // Only reuse the approved query vector and a matching stored model.
  // ANN is a candidate source. It cannot replace event, consent, audience,
  // validity, attribution or exact lexical checks for a named experience.
  if (related && embedding) pages.push(...candidates(memory,access,"experience",{neighbors:embedding,limit:24}).slice(0,24));
  // A nearby account may explain the distinction between two otherwise
  // similar events without repeating the words in this question.
  if (related) for (const recentAccount of personalPredicates)
    pages.push(...candidates(memory,access,"experience",{recentAccount,limit:12}).slice(0,12));
  const rows=[...new Map(pages.map(page=>[page.id+"/"+page.source_pk,page])).values()];
  const reader=episodeReader(memory,access);
  reader.prime(rows);
  const found:{value:{source:Citation;passage:string;similarity:number};roots:string[]}[]=[];
  for (const s of rows) {
    if (s.role!=="user" || s.author_id!=="alex" || !supportedSource(memory,access,s)) continue;
    const m=reader.get(s.id);
    if (!m || m.conflict || !personalPredicates.includes(m.predicate) ||
        !companionEpisodeAllowed(m,{...s,content:s.excerpt})) continue;
    if (!reports && !requestedExcerpt(at.query,s.excerpt,m.object)) continue;
    const roots=JSON.parse(s.roots_json);
    // The earlier statement must be the entire validated witness, even
    // after raw expiry. Simultaneous or borrowed words cannot supply it.
    if (mode==="feedback" && m.predicate!=="shared_experience") continue;
    if (typeof at.bond==="object" && (norm(m.subject)!=="speaker" || m.lineage.length || s.causal_json!=="[]")) continue;
    if ((statement || mode==="direct" || reports) && (!s.own_root || s.has_references || roots.length!==1 || s.source_roots!==s.roots_json ||
        s.occurred_at>=at.validAt || s.excerpt!==m.object ||
        mode!=="statement" && !completeEpisode(s,reports))) continue;
    // Two identical reports of "yesterday" can describe different days.
    // Date the source before deduplicating the words or offering them to the reader.
    if (qualifies && !qualifies(m.object,s.occurred_at) || at.choiceIncident && !at.choiceIncident(m.object)) continue;
    if (at.viewQuestion?.matchesReport && !at.viewQuestion.matchesReport(m.object)) continue;
    // A processed correction can explain a personal choice. All
    // matching accounts must still be independent speaker reports.
    const independentSpeaker=s.causal_json==="[]" && !m.lineage.length && norm(m.subject)==="speaker";
    if (mode==="choice" && (!independentSpeaker || m.confidence<.5)) return [];
    const similarity=embedding && embedding.model===m.embedding_model && m.embedding_json
      ? Math.max(0,cosine(embedding.values,JSON.parse(m.embedding_json))) : 0;
    const source=citation(s);
    if ((at.wholeReports || !reports && at.review) && m.confidence>=.5 && s.own_root && !s.has_references &&
        roots.length===1 && s.source_roots===s.roots_json && s.occurred_at<at.validAt &&
        s.excerpt===m.object && completeEpisode(s,true)) {
      if (!reports) at.review?.admit(source);
      if (independentSpeaker && (s.revision===1 || mode==="literal" && currentAccountEdit(memory,at,s)))
        at.wholeReports?.add(source);
    }
    if (roots.length) found.push({value:{source,passage:m.object,similarity},roots});
  }
  // A withdrawal can be repeated verbatim before and after a claim.
  // Compare all eligible first-hand witnesses before collapsing that text.
  if (mode==="chronological" || reports) return independent(found).flat();
  // Identical accounts can have independent, differently dated witnesses.
  // Rank the quoted words once. Cite the earliest eligible telling without
  // claiming its source date is the date of the narrated experience.
  const seen=new Set<string>();
  return independent(found).flat().filter(({passage})=>{
    if (seen.has(passage)) return false;
    seen.add(passage);
    return true;
  });
}

// Skip empty pages with one seek per private category. These probes only
// prove absence. Any hit still needs the full source and withdrawal checks.
const preferencePages=`SELECT 'episode' AS pattern WHERE EXISTS (
    SELECT 1 FROM memories m INDEXED BY memory_episode_predicate
    WHERE m.workspace_id=? AND m.scope=? AND m.kind='episode' AND m.derived=0
      AND m.predicate='support_preference' AND m.valid_from<=?)
  UNION ALL SELECT p.value FROM json_each(?) p WHERE EXISTS (
    SELECT 1 FROM memories m INDEXED BY memory_owner_preferences_v1
    WHERE m.workspace_id=? AND m.scope=? AND m.kind='assertion' AND m.derived=0
      AND lower(m.subject)='alex' AND ${ownerPreference.eligible}
      AND (${ownerPreference.family})=p.value AND m.valid_from<=?)`;

// A standing request influences presentation only. Check the original
// words even for an approved assertion. A generated paraphrase can never
// become a host instruction or activate a rule by itself.
export type SupportedPreference = {source:Citation; rule:SupportRule; report?:string;
  suppressed?:"style"|"scope"; replaced?:true; disputed?:true; reviewOnly?:true;
  // Vetoes only, scoped to this read. Never part of a citation.
  overlaps?:{scope:string;at:string}[]};

// Compare positive statements inside this bounded, authorized read. A
// graph decision can settle two requests without explicit revision words.
// It needs both witnesses, the exact later event and the right occasion.
// An owner's withdrawal is handled separately as a dated veto. It cannot
// remove a prior revision from the chronology or reactivate an older one.
function applyRequestChanges(memory:Memory,at:CompanionRead,sources:Map<SupportedPreference,string>) {
  const positives=[...sources.keys()].filter(row=>!row.rule.withdrawn);
  if (positives.length<2) return true;
  const selected=positives.map(row=>[row.source.memory_id,sources.get(row),row.source.occurred_at]);
  const links=memory.store.all(`WITH selected AS MATERIALIZED (
      SELECT key AS ref,json_extract(value,'$[0]') AS id,json_extract(value,'$[1]') AS event_pk,
        json_extract(value,'$[2]') AS occurred_at FROM json_each(?))
    SELECT DISTINCT prior.ref AS target,later.ref AS successor,c.type='conflict' AS disputed
    FROM selected later CROSS JOIN memory_changes c INDEXED BY memory_change_event
      ON c.event_pk=later.event_pk AND c.replacement_id=later.id
      CROSS JOIN selected prior ON c.target_id=prior.id
      CROSS JOIN memories claim ON claim.id=later.id
    WHERE c.type IN ('correction','retraction','state_change','conflict') AND ${validRecordedChange}
      AND (c.type<>'state_change' OR (c.effective_at=later.occurred_at AND claim.valid_from<=later.occurred_at))
      AND (c.type<>'conflict' OR c.effective_at<=?)`,
    JSON.stringify(selected),at.recordedAt,at.recordedAt,at.recordedAt,at.validAt);
  // Older workers copied one verbatim statement to several equivalent
  // claims. Settle that occurrence once, across its admitted copies.
  const disputed=new Set<string>(), replaced=new Set<string>(), renewed=new Set<string>();
  const latest=new Map<string,string>(), linked=new Set<SupportedPreference>();
  for (const {source,reviewOnly} of positives) if (!reviewOnly && source.occurred_at>(latest.get(source.memory_id)??""))
    latest.set(source.memory_id,source.occurred_at);
  for (const link of links) {
    const prior=positives[link.target],later=positives[link.successor];
    if (prior.rule.withdrawn || later.rule.withdrawn || !relatedSupport(prior.rule,later.rule)) continue;
    if (!link.disputed && (prior.source.occurred_at>=later.source.occurred_at ||
        later.rule.replaces && !later.rule.revised && later.rule.replaces!==prior.rule.style)) continue;
    // Keep the direct-neighbor limit. Count only admitted witnesses.
    // A conflict can point in either direction.
    if (!prior.reviewOnly && later.reviewOnly) linked.add(later);
    if (link.disputed && !later.reviewOnly && prior.reviewOnly) linked.add(prior);
    if (linked.size>24) return false;
    if (link.disputed) {
      disputed.add(sources.get(prior)!);
      disputed.add(sources.get(later)!);
      continue;
    }
    replaced.add(sources.get(prior)!);
    // A new owner statement on the exact same claim can renew it after
    // this direct change, whichever page returned the change. Retire just
    // the linked event. An independent repeat of it can still conflict.
    if ((latest.get(prior.source.memory_id)??"")>later.source.occurred_at)
      renewed.add(sources.get(later)!);
  }
  for (const [row,event] of sources) {
    if (disputed.has(event)) row.disputed=true;
    if (replaced.has(event) || renewed.has(event) && !row.disputed) row.replaced=true;
  }
  return true;
}

export function preferenceEvidence(memory:Memory, actor:Actor, at:CompanionRead, cues?:readonly CueKind[]):SupportedPreference[] {
  // A preference and its later withdrawal can use different representations.
  // Use the same explicit owner permission for both. With details off, neither
  // the annotated episode nor an ordinary preference may influence a reply.
  if (!at.details || at.guest || at.handoff || at.verification || at.moment || at.preference?.source==="host") return [];
  const scopes=memory.authorize(actor,at.agent);
  // Seek the request indexes directly. An earlier approval or
  // withdrawal can survive outside the ordinary experience window.
  const access={...at,workspace:actor.workspace_id,audienceIds:undefined};
  const agent=at.agent.toLowerCase();
  const patterns=["conditional","prefer*","requests","asks",...(/^[a-z0-9_-]+$/.test(agent) ? ["asks_"+agent] : [])];
  const scope="agent:"+at.agent;
  // Authorize an inferred pace only after this same read has checked
  // the standing requests. Even a conflict or withdrawal takes priority.
  // An incomplete page leaves pacing disabled for this projection.
  const complete=(requests:SupportedPreference[])=>{
    if (at.decisionPacing) at.decisionPacing.clear=!requests.some(({rule})=>
      ["general","decision","commitment"].includes(rule.trigger));
    return requests;
  };
  const pages=new Set(memory.store.all(preferencePages,
    access.workspace,scope,at.validAt,JSON.stringify(patterns),access.workspace,scope,at.validAt).map(row=>row.pattern));
  if (!pages.size) return complete([]);
  const crowded:{preference:NonNullable<Search["preference"]>;limit:number}[]=[];
  const page=(preference:NonNullable<Search["preference"]>,limit:number)=>{
    const items=candidates(memory,access,"experience",{preference,limit});
    if (items.length>limit) crowded.push({preference,limit});
    return items.slice(0,limit);
  };
  const rows=pages.has("episode") ? page("episode",24) : [];
  for (const pattern of patterns) if (pages.has(pattern)) rows.push(...page({pattern},8));
  // The last few requests may all concern different situations. One
  // additional indexed search can surface a rule mentioning this topic.
  // FTS supplies candidates only. The actual request must still match
  // the complete utterance and pass the same withdrawal and consent checks.
  // An explicit report needs the full set of eligible alternatives.
  // A narrower text search might omit contradictory instructions.
  if (crowded.length && at.supportQuery) return [];
  if (crowded.length) {
    const styleFocus=queryTerms(at.query).filter(w=>/^[\p{L}\p{N}]{3,60}$/u.test(w) &&
      !/^(?:think|know|tell|feel|say|share|about|hello|there|again|things?|myself|like|from|with|this|that|yes)$/.test(w)).slice(0,6);
    if (styleFocus.length) rows.push(...candidates(memory,access,"experience",{styleFocus,limit:12}).slice(0,12));
  }
  if (!rows.length) return complete([]);
  const reader=episodeReader(memory,access,"request",scopes);
  const sources=new Map<SupportedPreference,string>();
  const verified:{value:SupportedPreference;roots:string[]}[]=[];
  const current=at.supportQuery ? [] : currentSupportConditions(at.query,at.agent,cues,at.recent);
  if (!current) return [];
  const seen=new Set<string>();
  const published=new Map<string,RetainedRefusal>();
  const verify=(incoming:any[],withdrawalsOnly=false)=>{
    reader.prime(incoming);
    for (const s of incoming) {
      const key=JSON.stringify([s.id,s.source_pk]);
      if (seen.has(key)) continue;
      if (s.role!=="user" || s.author_id!=="alex") continue;
      const marked=withdrawalsOnly && s.withdrawal_key;
      if (marked) {
        if (multipartEpisode(s) || (access.supported ? !access.supported(s) : originalStatusNotification(memory.store,s))) continue;
      } else if (s.content_clipped || s.excerpt?.length>360 || (s.content!=null && s.content!==s.excerpt) || !supportedSource(memory,access,s)) continue;
      const m=reader.get(s.id);
      if (!m || m.conflict || m.derived || m.historical) continue;
      if (marked) {
        if (m.kind==="assertion" && JSON.parse(s.roots_json).length && !directedLegacyRequest(memory.store,s,access))
          published.set(s.source_pk,{id:s.source_pk,occurred_at:s.occurred_at,withdrawal_key:marked});
        continue;
      }
      if (m.kind==="episode" && (m.predicate!=="support_preference" ||
          !companionEpisodeAllowed(m,{...s,content:s.excerpt}))) continue;
      const rule=parseSupport(s.excerpt,at.agent);
      const roots=JSON.parse(s.roots_json);
      if (!rule || (withdrawalsOnly && !rule.withdrawn) || !roots.length ||
          directedLegacyRequest(memory.store,s,access)) continue;
      // A withdrawal probe may skip a positive that a direct change
      // still needs to check. Only mark actual evidence as seen.
      seen.add(key);
      // Only on a complete learning report, resolve a discussion of this
      // exact subject alongside explanations of it. Compare withdrawals,
      // competing requests and renewals in the same scope for this read.
      const lesson=(rule.lesson || rule.withdrawn) && rule.trigger==="topic" && discussesLesson(current,rule.topic);
      const value:SupportedPreference={source:citation(s),rule:lesson ? {...rule,trigger:"explanation"} : rule};
      if (m.kind==="episode") sources.set(value,s.source_pk);
      // An ordinary assertion can veto a report, never be its witness.
      // Keep only the paraphrase from a complete, original private request.
      if (at.supportQuery && m.kind==="episode" && s.own_root && !s.has_references &&
          roots.length===1 && s.source_roots===s.roots_json && s.occurred_at<at.validAt)
        value.report=at.supportQuery(s.excerpt,rule);
      verified.push({value,roots});
    }
  };
  verify(rows);
  // The indexed match can miss another request with different wording
  // or a paraphrased assertion. Recheck the omitted parts of full pages
  // under the very same source and audience rules. An earlier request can
  // still conflict with the match. Claim dates need not be in event order.
  // The extra evidence can only veto a choice already available above.
  if (crowded.length && verified.some(({value})=>!value.rule.withdrawn)) {
    const start=verified.length;
    // Share one budget across all families. The extra row from candidates
    // detects an incomplete review, even at a tie in the ordering.
    let remaining=256;
    for (const {preference,limit} of crowded) {
      const rest=candidates(memory,access,"experience",{preference,limit:remaining+limit}).slice(limit);
      if (rest.length>remaining) return [];
      remaining-=rest.length;
      verify(rest);
    }
    for (const {value} of verified.slice(start)) value.reviewOnly=true;
  }
  // A withdrawal may use a different predicate or earlier valid_from.
  // Recheck by occurrence time, including ties, across all granted scopes.
  // Never add a positive preference from this supplemental path.
  let unsafeThrough="";
  const since=withdrawalStart(verified.map(r=>r.value),current);
  if (since!==undefined) {
    const limit=24;
    const checks=candidates(memory,access,"experience",{withdrawals:{since,scopes},limit});
    if (checks.length>limit) unsafeThrough=checks[limit].occurred_at;
    verify(checks.slice(0,limit),true);
  }
  if ([...sources.keys()].some(row=>!row.rule.withdrawn && reader.mayHaveChanges(row.source.memory_id)) &&
      !applyRequestChanges(memory,access,sources)) return [];
  // An assertion and an episode can preserve the same complete owner
  // statement. Settle it once and prefer the episode for a report. An
  // episode found only during review cannot replace a visible citation.
  const requests=independent(verified).map(group=>{
    const primary=group.filter(row=>!row.reviewOnly);
    const visible=primary.length ? primary : group;
    const request=visible.find(row=>sources.has(row))??visible[0];
    if (group.some(row=>row.disputed)) request.disputed=true;
    if (group.some(row=>row.replaced)) request.replaced=true;
    return request;
  });
  // A refusal can only remove a standing request. Never use the gap
  // left by a withdrawn rule to authorize an inferred advice style.
  if (!crowded.length && !unsafeThrough) complete(requests);
  return honorRefusals(memory.store,access,requests,current,[...published.values()],unsafeThrough);
}

// Share checks across overlapping index probes and final selection, within
// this one synchronous read only. One support can contain several passages.
function observationReader(memory:Memory, at:ReadWindow, reader:ReturnType<typeof episodeReader>) {
  function live(s:any) {
    if (!supportedSource(memory,at, s)) return;
    const m = reader.get(s.id);
    if (!m || m.confidence < 0.5) return;
    const captured: string[] = JSON.parse(s.roots_json);
    // A reply can be fully processed before its source is delivered. Bind
    // borrowed identities again at read time without rewriting its capture.
    const roots = s.role === "assistant" && s.causal_json !== "[]"
      ? memory.resolveRoots(at.workspace, captured) : captured;
    if (!roots.length) return;
    return {m,roots};
  }
  const parsed=new Map<string,ReturnType<typeof readExperience>>();
  function signals(text:string,role:"assistant"|"user") {
    const key=role+":"+text;
    let turn=parsed.get(key);
    if (!turn) {
      turn=readExperience(text,role,at.agent);
      parsed.set(key,turn);
    }
    return turn;
  }
  const thanks=new Map<string,boolean>();
  function directed(text:string) {
    if (!thanks.has(text)) thanks.set(text,thanksToCompanion(text,at.agent));
    return thanks.get(text)!;
  }
  function read(s:any):Observation<RepairSource>|undefined {
    const eligible=live(s);
    if (!eligible) return;
    const {m,roots}=eligible;
    const whole = s.excerpt === m.object;
    if (m.conflict || m.object.length > 360 || (!whole && !directPassage(s.excerpt,m.object,false,at.agent))) return;
    const turn = signals(s.excerpt, s.role);
    if (["control", "parting", "distress"].includes(turn.intent)) return;
    // Require the cue in both the retained literal and its surrounding
    // source. A quote pulled out of a story is not a self-report.
    const retained = whole ? turn : signals(m.object, s.role);
    // A first-person reservation needs the complete private message.
    // It may coexist with trust or care in a different clause. Never
    // modify the cached reading shared by other supports of this text.
    const original=whole && s.role==="user" && s.author_id==="alex" && m.predicate==="shared_experience" &&
      norm(m.subject)==="speaker" && s.own_root && !s.has_references && roots.length===1 &&
      s.source_roots===s.roots_json && completeEpisode(s,true);
    const limits=original ? reservations(s.excerpt,at.agent) : [];
    const cues = whole ? limits.length ? [...turn.cues,...limits] : turn.cues : retained.cues.filter(c => turn.cues.includes(c));
    if (!cues.length) return;
    const opposesConduct = !!(turn.opposes_conduct && retained.opposes_conduct);
    const treatedUnfairly = !!(turn.treatedUnfairly && retained.treatedUnfairly);
    const directedThanks = s.role === "user" && cues.includes("gratitude") &&
      directed(m.object) && (whole || directed(s.excerpt));
    const source=citation(s);
    if (at.observations && original && s.revision===1 && s.causal_json==="[]" && !m.lineage.length &&
        m.supports.length===1 && !multipartEpisode(s)) {
      const detail=observation(s.excerpt,at.agent,cues,true);
      if (detail) at.observations.set(source,detail);
    }
    return {value: {passage:m.object, excerpt:s.excerpt, source, confidence: m.confidence,
      cues, directedThanks, opposesConduct, treatedUnfairly}, roots,owned:!!(s.own_root || s.owns_any)};
  }
  const seen=new Map<string,ReturnType<typeof read>>();
  function experience(s:any) {
    const key=JSON.stringify([s.id,s.source_pk]);
    if (!seen.has(key)) seen.set(key,read(s));
    return seen.get(key);
  }
  return {live,experience,prime:reader.prime};
}

export function historyFor(memory: Memory, actor: Actor, at: CompanionRead, includeOpinions: boolean|"invitation"|"considerations"): CompanionHistory {
  memory.authorize(actor, at.agent);
  const omitAssistant = !!at.guest && hasOwner(memory.store, actor.workspace_id, at.agent, at.thread);
  const access = { ...at, workspace: actor.workspace_id, threadOnly: at.threadOnly || at.guest, omitAssistant };
  if (omitAssistant || at.reason && at.preference?.style==="task") includeOpinions = false;
  const history: CompanionHistory = { experiences: [], positions: [], principles: [], bounded: false };
  // A speech check can cite one original assistant episode, never a vote,
  // a retelling, an edited message, or the strongest side of a disagreement.
  // Check multiplicity before deduplicating reasons or applying time decay.
  const exact=at.viewQuestion?.exactTopics;
  if (at.verification?.check.target==="assistant_statement" || at.viewQuestion?.compareReasons || exact) {
    const topic=at.viewQuestion?.compareReasons ? at.viewQuestion.topic : at.verification?.check.hint;
    const names=exact ?? (topic ? [norm(topic)] : []);
    if (!names.length || !includeOpinions || !at.details || at.guest || at.handoff || at.threadOnly || at.preference) return history;
    if (at.viewQuestion?.compareReasons && pendingComparison(memory,access,"assistant")) return history;
    // The indexed read returns one surplus row to detect ambiguity.
    const rows=candidates(memory,access,"opinion",{names,limit:1});
    if (rows.length!==1) return history;
    const [s]=rows;
    if (!standaloneReply(s) || !supportedSource(memory,access,s)) return history;
    const m=episodeReader(memory,access).get(s.id);
    if (!m || m.conflict || m.supports.length!==1 || !names.includes(norm(m.subject))) return history;
    const view=position(m,s,topic??m.subject);
    if (at.viewQuestion?.side && (view?.side!==at.viewQuestion.side || norm(m.subject)!==norm(at.viewQuestion.topic))) return history;
    if (view && permittedView(at,s)) history.positions.push(view);
    return history;
  }
  const experiences: Observation<RepairSource>[] = [];
  const topical = new Map<string, {value: Position; roots: string[]}[]>();
  const principles: {value: Principle; roots: string[]}[] = [];
  const withheld=new Set<string>();
  const reader = episodeReader(memory,access);
  const evidence=observationReader(memory,access,reader);
  const asksValue=includeOpinions && at.details && !at.verification && asksAboutValue(at.query,at.agent);
  const judgment=includeOpinions && at.details && !at.threadOnly && !at.guest && !at.handoff &&
    !at.impersonal && !at.reason && !at.verification && !at.preference && !asksValue ? at.judgment : undefined;
  const lanes = at.verification || at.reason ? (includeOpinions ? ["opinion"] as const : [])
    : includeOpinions==="considerations" && !judgment ? ["experience"] as const
    : includeOpinions==="invitation" && !asksValue && !judgment ? ["experience","opinion"] as const
    : includeOpinions ? ["experience","opinion","value"] as const : ["experience"] as const;
  let question = includeOpinions ? at.verification?.check.hint ?? at.reason?.topic ?? at.viewQuestion?.topic ?? perspectiveQuery(at.query,at.recent) : "";
  const valueFocus=at.details && includeOpinions ? valueQuestion(at.query,question,at.recent) : question;
  let nearby=at.reason?.contrast==="setting";
  // A named source check asks for this literal topic. Falling back to a
  // generic subtopic would incorrectly certify a neighboring position.
  const names = !includeOpinions ? [] : at.reason || at.viewQuestion ? [norm(question),norm(question).replace(/^the /,"")]
    : at.verification && !at.verification.check.followup ? [norm(question)] : namedTopics(question);
  const actionQuery=includeOpinions && !at.verification
    ? proposedAction(norm(question),!!(at.reason || at.viewQuestion)) : undefined;
  // Probe both spellings in one indexed read per side. A related title
  // cannot settle a source check or speaker attribution. If the literal
  // proposal exists on any side, discard every row from the alternative.
  const alternate=at.details && !at.verification ? at.reason?.relatedTopic ??
    (!at.guest && !at.reason?.attribution && !at.reason?.messages && !at.reason?.contrast &&
      !at.reason?.matches ? actionQuery?.alternate : undefined) : undefined;
  const direct=actionQuery ? [actionQuery.title] : names;
  const opinionNames=alternate ? [...direct,alternate] : direct;
  for (const lane of lanes) {
    // A value-only invitation does not authorize showing a position.
    // Any identified earlier view also rules out fresh transfer.
    if (lane==="value" && judgment && topical.size) {
      if (includeOpinions==="considerations")
        return {...history,...relationshipEvidence(independent(experiences),at.agent)};
      continue;
    }
    const perSide = positionLimit / positions.length;
    let rows = lane === "experience" ? observations(memory, access, evidence)
      : lane === "opinion" ? positions.flatMap(stance => {
          let page = namedCandidates(memory, access, lane, opinionNames, perSide, stance);
          // A crowded page interleaves topics. Restore the full allowance
          // for the literal one before selecting its reasons and history.
          if (alternate && page.length>perSide && page.some(s=>norm(s.subject)===alternate) &&
              page.some(s=>norm(s.subject)!==alternate))
            page=namedCandidates(memory,access,lane,direct,perSide,stance);
          history.bounded ||= page.length > perSide;
          return page.slice(0,perSide);
        })
      // Keep the named index for exact titles. A matching reason can be
      // much older than the most recent page of unrelated assistant values.
      : [...namedCandidates(memory, access, lane, names, positionLimit),
          ...candidates(memory,access,lane,judgment && !topical.size ? {valuePairs:judgment.pairs} : {})];
    const recalled=at.viewQuestion?.recalled && at.review;
    if (lane==="opinion" && alternate && rows.length) {
      const literal=rows.filter(s=>norm(s.subject)!==alternate);
      if (literal.length) rows=literal;
      else {question=alternate;nearby=true;}
    }
    // "For my team" must be explicit in a live reason for the same
    // action. Check all sides of that topic and keep it marked as related.
    const recipient=actionQuery?.recipient;
    if (recipient && lane==="opinion" && !rows.length && at.details && !at.guest && !at.reason && !at.viewQuestion) {
      const base=positions.flatMap(stance=>{
        const page=namedCandidates(memory,access,"opinion",[recipient.topic],perSide,stance);
        history.bounded ||= page.length>perSide;
        return page.slice(0,perSide);
      });
      reader.prime(base);
      if (base.some(s=>{
        const m=evidence.live(s)?.m;
        const view=m && !m.conflict && position(m,s,recipient.topic);
        return view && recipient.supported(norm(view.reason));
      })) {
        rows=base;
        question=recipient.topic;
        nearby=true;
      } else continue;
    }
    if (lane==="opinion" && !rows.length && at.details && !at.verification && (recalled || !at.reason && !at.viewQuestion)) {
      const related=relatedViewTerms(at.query,at.recent);
      if (related) {
        const recent=positions.flatMap(stance=>candidates(memory,access,"opinion",{stance,limit:perSide}));
        reader.prime(recent);
        const verified=recent.flatMap(r=>{
          if (!supportedSource(memory,access,r)) return [];
          const m=reader.get(r.id);
          const view=m && !m.conflict && (!actionQuery || actionQuery.allows(norm(m.subject))) && position(m,r,m.subject);
          if (view && (!permittedView(at,r) || competingAction(related.current,norm(view.topic)))) return [];
          if (at.review && view && r.own_root && !r.has_references && r.roots_json===r.source_roots && JSON.parse(r.roots_json).length===1 && r.occurred_at<at.validAt) at.review.admit(view.source);
          return view ? [view] : [];
        });
        const titles=verified.filter(r=>r.confidence>=.5 && at.review?.permitted(r.source)).map(r=>norm(r.topic));
        const topics=at.review?.topics([...new Set(titles)].filter(t=>!recalled || plausibleRewording(question,t)).sort());
        const matched=topics ?? (recalled ? [] : invitedTopics(related,verified));
        if (!recalled && !topics && !matched.length && includeOpinions!=="invitation") {
          const candidate=nearbyTopic(related,verified.map(r=>r.topic)) ?? reasonTopic(related,verified);
          if (candidate) matched.push(candidate);
        }
        if (matched.length) {
          question=matched.join(" / ");
          nearby=true;
          // Once resolved, read all sides independently. A newer discussion
          // about something else may have crowded out the counterargument.
          rows=positions.flatMap(stance=>namedCandidates(memory,access,"opinion",matched,perSide,stance).slice(0,perSide));
        }
      }
    }
    const limit = lane === "experience" ? experienceLimit : positionLimit;
    const unique = lane === "value" ? [...new Map(rows.map(s=>[JSON.stringify([s.id,s.client_id,s.event_id]),s])).values()] : rows;
    history.bounded ||= unique.length > limit;
    // The missing part of this page could contain a counterargument.
    if (lane==="value" && judgment && !topical.size && unique.length>limit) continue;
    const page = unique.slice(0, limit);
    reader.prime(page);
    for (const s of page) {
      if (lane === "experience") {
        const observation=evidence.experience(s);
        if (observation) experiences.push(observation);
        continue;
      }
      const entry=evidence.live(s);
      if (!entry) continue;
      const {m,roots}=entry;
      if (lane === "value") {
        if (m.conflict || !directView(s.excerpt, m.predicate, m.subject, m.object)) continue;
        if (judgment && !topical.size) {
          // A clipped or borrowed reason cannot guide an unfamiliar choice.
          if (!s.own_root || s.has_references || s.roots_json!==s.source_roots || roots.length!==1 ||
              s.causal_json!=="[]" || s.role!=="assistant" || s.occurred_at>=at.validAt ||
              !standaloneReply(s) || !judgment.matches(m.subject,m.object)) continue;
        } else if (!(asksValue ? asksValue(m.subject) : relevantValue(m.subject,valueFocus))) continue;
        if (!permittedView(at,s)) withheld.add(s.id);
        principles.push({value: {source: citation(s), topic: m.subject, reason: m.object, confidence: m.confidence}, roots});
      } else if (lane === "opinion") {
        const value = position(m, s, question);
        if (!value) continue;
        if (!permittedView(at,s)) withheld.add(s.id);
        if (nearby) value.related=true;
        // A retained excerpt can support a reason without proving the
        // assistant made a separate, original statement on this occasion.
        const key = norm(value.topic);
        if ((at.reason?.compareStatements || at.causeTopic===key) && m.supports.length===1 && standaloneReply(s))
          value.standalone=true;
        if (!topical.has(key)) topical.set(key, []);
        topical.get(key)!.push({value, roots});
      }
    }
  }
  // Prefer a specific named topic over its components. A comparison that
  // mentions the shorter topic separately still gets both references.
  let remaining = " "+words(question).join(" ")+" ";
  // A position on the object itself does not answer a question about
  // doing something with it. Keep the action in a direct proposal.
  const action=!nearby && !at.verification && !at.reason && !/\b(?:and|or|versus|rather than|instead of)\b/.test(question)
    && /^(?:what do you think (?:about|of)|how do you feel about|what(?:'s| is) your (?:opinion|view|stance|position) (?:of|about|on)) ([a-z]+ing) /.exec(question)?.[1];
  const title=topical.size && !nearby && !at.verification && !at.reason && !actionQuery && !at.viewQuestion
    ? namedProposal(question,at.agent) : undefined;
  const topics = [...topical.entries()].sort(([a],[b])=>b.length-a.length).filter(([key,rows])=>{
    // Do not turn mixed reasons into agreement by hiding only one side.
    if (rows.some(r=>withheld.has(r.value.source.memory_id))) return false;
    if (title && !phrase(key,title.topic)) {
      // A purpose can be new. Keep an existing view on the entire
      // proposal tentative about its use in this particular setting.
      if (!title.base || key.replace(/^(?:the|an?) /,"")!==title.base) return false;
      for (const row of rows) row.value.related=true;
    }
    if (action && words(key)[0]!==action) return false;
    const span=" "+words(key).join(" ")+" ";
    if (!remaining.includes(span)) return false;
    remaining=remaining.replaceAll(span," / ");
    return true;
  });
  history.positions = topics.flatMap(([,rows]) => independent(rows).flatMap(group => {
    // One source can give good reasons on both sides of a question. Split its
    // vote, rather than counting it twice or picking a random side.
    const sides = new Map<Position["side"], Position>();
    for (const item of group.sort((a,b) => b.confidence-a.confidence || a.reason.localeCompare(b.reason)))
      if (!sides.has(item.side)) sides.set(item.side, item);
    return [...sides.values()].map(p => ({...p, confidence:p.confidence / sides.size}));
  }));
  const timeline=history.positions.length>0 && (at.reason ? at.reason.period==="initial" : viewTimeline(at.query));
  if (history.positions.length && !at.verification &&
      (at.reason ? at.reason.period!=="current" : retrospectiveOpinion(at.query) || timeline || at.details && revisitsView(at.query))) {
    const earlier = earlierPositions(memory,access,history.positions);
    // Follow explicit state-change edges, never a guess from similar text
    // or a chronological sort. A missing or corrected link ends that path.
    if (timeline && earlier.length) {
      const visited=new Set(earlier.map(item=>item.source.memory_id));
      let frontier=earlier.slice();
      for (let step=0;step<3 && earlier.length<6 && frontier.length;step++) {
        frontier=earlierPositions(memory,access,frontier.map(p=>({...p,disputed:false})))
          .filter(p=>!visited.has(p.source.memory_id)).slice(0,6-earlier.length);
        for (const item of frontier) visited.add(item.source.memory_id);
        earlier.push(...frontier);
      }
    }
    if (earlier.length) history.earlier = earlier;
  }
  const seen = new Set<string>();
  const ranked = independent(principles).reverse().flatMap(group => group.sort((a,b) => a.topic.localeCompare(b.topic)));
  ranked.sort((a,b)=>Number(phrase(question,b.topic))-Number(phrase(question,a.topic)));
  const fresh=judgment && !topical.size;
  const chosen:Principle[]=fresh ? [] : history.principles;
  for (const principle of ranked) {
    // Two reasons can pull in different directions even under one title.
    const name = fresh ? JSON.stringify([norm(principle.topic),norm(principle.reason)]) : norm(principle.topic);
    if (!seen.has(name)) chosen.push(principle);
    seen.add(name);
    if (chosen.length === (fresh ? 4 : 3)) break;
  }
  if (chosen.some(p=>withheld.has(p.source.memory_id))) chosen.length=0;
  if (fresh && chosen.length && chosen.length<=3) history.considerations=chosen;
  const listeningAt=at.opening && at.opening!=="secret" && at.details && !at.handoff && !at.guest &&
    !at.threadOnly && !at.impersonal && !history.bounded ? at.validAt : undefined;
  return {...history,...relationshipEvidence(independent(experiences),at.agent,false,listeningAt)};
}

// A previously selected user account or standing opening can locate a
// contemporaneous value. Proximity alone never supplies its meaning. Keep
// the normal speaker, live support, conflict and current grant checks.
export function linkedPrinciple(memory:Memory,actor:Actor,at:CompanionRead,
  source:Citation, matches:(topic:string,reason:string)=>boolean):Principle|undefined {
  if (!at.details || at.guest || at.handoff || at.impersonal || at.verification || at.moment || source.role!=="user") return;
  memory.authorize(actor,at.agent);
  const anchor=memory.store.one(
    "SELECT e.thread_id FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id "+
    "JOIN memory_supports s ON s.event_pk=e.id WHERE e.workspace_id=? AND e.agent_id=? AND e.client_id=? AND e.event_id=? "+
    "AND e.revision=? AND e.role='user' AND e.author_id='alex' AND e.companion_curation=1 AND s.memory_id=?",
    actor.workspace_id,at.agent,source.client_id,source.event_id,source.revision,source.memory_id);
  if (!anchor) return;
  const access={...at,workspace:actor.workspace_id};
  const after=source.occurred_at;
  const through=new Date(Math.min(Date.parse(at.validAt),Date.parse(after)+2*86_400_000)).toISOString();
  const rows=candidates(memory,access,"value",{after,through});
  if (rows.length>positionLimit) return;
  const reader=episodeReader(memory,access);
  reader.prime(rows);
  let found:Principle|undefined;
  for (const s of rows) {
    if (s.thread_id!==anchor.thread_id || s.occurred_at<=after || !supportedSource(memory,access,s)) continue;
    const parents:string[]=JSON.parse(s.causal_json);
    if (parents.length && !parents.includes(source.event_id) && !parents.includes(source.client_id+":"+source.event_id)) continue;
    const m=reader.get(s.id);
    if (!m || m.conflict || m.confidence<0.5 || !directView(s.excerpt,m.predicate,m.subject,m.object) ||
        !matches(m.subject,m.object) || !JSON.parse(s.roots_json).length) continue;
    if (!permittedView(at,s) || found && (found.topic!==m.subject || found.reason!==m.object)) return;
    found??={source:citation(s),topic:m.subject,reason:m.object,confidence:m.confidence};
  }
  return found;
}

// Adjacency is required for this association. It cannot establish
// causation. A second stance or another close match makes it ambiguous.
export function linkedPosition(memory:Memory,actor:Actor,at:CompanionRead,
    {source,passage}:{source:Citation;passage:string},matches:(topic:string,reason:string)=>boolean):Position|undefined {
  const trial=typeof at.argumentDetail==="object" && at.argumentDetail.kind==="trial";
  if (!at.details || at.guest || at.handoff || at.impersonal || at.threadOnly || at.verification ||
      at.moment || at.preference?.source==="host" || source.role!=="user" || source.revision!==1) return;
  memory.authorize(actor,at.agent);
  const access={...at,workspace:actor.workspace_id};
  const after=source.occurred_at;
  const through=new Date(Math.min(Date.parse(at.validAt),Date.parse(after)+2*86_400_000)).toISOString();
  const rows=candidates(memory,access,"opinion",{after,through});
  if (!rows.length || rows.length>positionLimit) return;
  const reader=episodeReader(memory,access);
  // Recheck the original user record, including wording outside the
  // selected excerpt. A recently edited sentence cannot establish this link.
  const anchor=memory.store.one(
    `SELECT ${originColumns},e.revision,e.companion_curation,e.rowid AS arrival,e.reset_epoch,s.excerpt,s.roots_json,${ownedRoot}
     FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
     JOIN memory_supports s ON s.event_pk=e.id WHERE e.workspace_id=? AND e.agent_id=? AND e.client_id=? AND e.event_id=?
       AND e.revision=1 AND e.role='user' AND e.author_id='alex' AND e.companion_curation=1 AND s.memory_id=?`,
    actor.workspace_id,at.agent,source.client_id,source.event_id,source.memory_id);
  if (!anchor || trial && anchor.content!==passage || anchor.excerpt!==passage || !completeEpisode(anchor,true) || !anchor.own_root || anchor.has_references ||
      anchor.roots_json!==anchor.source_roots || JSON.parse(anchor.roots_json).length!==1 || anchor.causal_json!=="[]" ||
      !supportedSource(memory,access,anchor)) return;
  const account=reader.get(source.memory_id);
  if (!account || account.conflict || account.lineage.length || account.supports.length!==1 || account.object!==passage ||
      !personalPredicates.includes(account.predicate)) return;
  // Count every intervening write in the thread, even a tombstone.
  // Check the two server times only after identifying the next arrival.
  const next=memory.store.one(
    `SELECT id,accepted_at FROM memory_events INDEXED BY memory_thread_arrival
     WHERE workspace_id=? AND agent_id=? AND thread_id=? AND reset_epoch=? AND rowid>?
     ORDER BY rowid LIMIT 1`,
    actor.workspace_id,at.agent,anchor.thread_id,anchor.reset_epoch,anchor.arrival);
  if (!next || next.accepted_at<anchor.accepted_at) return;
  reader.prime(rows);
  let found:Position|undefined;
  let adjacent=false;
  for (const s of rows) {
    if (s.thread_id!==anchor.thread_id || s.occurred_at<=after || s.occurred_at>through ||
        !standaloneReply(s,"sensory") || !supportedSource(memory,access,s)) continue;
    const m=reader.get(s.id);
    if (!m || m.conflict || m.confidence<0.5 || m.lineage.length || m.supports.length!==1 ||
        trial && s.causal_json!=="[]" || !matches(norm(m.subject),norm(m.object))) continue;
    const p=position(m,s,m.subject);
    if (!p) continue;
    const parents:string[]=JSON.parse(s.causal_json);
    if (parents.length && !parents.includes(source.event_id) && !parents.includes(source.client_id+":"+source.event_id)) continue;
    if (found || !permittedView(at,s)) return;
    adjacent=next.id===s.source_pk && !directedView({...anchor,content:passage},m);
    found={...p,related:true};
  }
  if (!found || !adjacent) return;
  const all=candidates(memory,access,"opinion",{names:[norm(found.topic)],limit:1});
  if (all.length===1 && all[0].id===found.source.memory_id) return found;
}

// A comparison through an account needs a current, private turn. A
// pending edit to either speaker can make a competing record disappear
// until processing finishes. Check its status without reading its text.
function mayCompareReport(at:CompanionRead) {
  // Recall supplies this callback only on verified, current owner reads.
  // There is no earlier turn to inspect on this path.
  return at.answered!==undefined && at.details && !at.preference && !at.recent?.length && !at.threadOnly && !at.viewQuestion &&
    !at.reason && !at.guest && !at.handoff && !at.impersonal && !at.verification && !at.moment;
}
function viewReport(memory:Memory,actor:Actor,at:CompanionRead,terms:string[],mentions:(text:string)=>boolean) {
  const wholeReports=new WeakSet<Citation>();
  const reports=personalAccounts(memory,actor,{...at,wholeReports,review:undefined},terms,"sequence",mentions);
  const access={...at,workspace:actor.workspace_id};
  if (reports.length!==1 || pendingComparison(memory,access,"assistant")) return;
  const pending=pendingComparison(memory,access,"user");
  if (pending && pendingComparison(memory,access,"user",true)) return;
  const [{source,passage}]=reports;
  if (!wholeReports.has(source) || !requestedDisclosure(at.query,passage) || !requestedIncidentDetails(at.query,passage)) return;
  return {account:{source,passage,via:"association" as const},pending};
}

// An explicit request to return to an earlier uncertainty can identify
// its subject through a test or offer. Require a single owner report,
// the adjacent original reply and its actual predecessor. Dates and
// repeated wording cannot create the missing change edge.
export function settledView(memory:Memory,actor:Actor,at:CompanionRead,request:Trial) {
  if (!at.directFollowup || !mayCompareReport(at)) return;
  const report=viewReport(memory,actor,at,request.terms,text=>trialMention(request,text));
  if (!report || report.pending && !request.result) return;
  const {account}=report;
  const match=trialArguments(request,account.passage);
  const view=match && linkedPosition(memory,actor,at,account,match.current);
  if (!view || view.side==="open") return;
  const earlier=earlierPositions(memory,{...at,workspace:actor.workspace_id},[view],true);
  const [prior]=earlier;
  if (!prior || prior.side!=="open" || prior.source.occurred_at>=account.source.occurred_at ||
      prior.until!==view.source.occurred_at || !match.previous(norm(prior.reason),norm(view.reason))) return;
  // Even a pending first revision rules out a positive comparison.
  // Only the separate question about the reported observation may remain.
  return {view,earlier,account,pending:report.pending};
}

// A response to the owner's contribution can test an earlier argument.
// Confirm the exact title independently before reading the account.
export function contributionReport(memory:Memory,actor:Actor,at:CompanionRead,request:Contribution,view:Position) {
  const topic=request.topic;
  if (!mayCompareReport(at) || view.disputed || view.side==="open" || view.confidence<.5 || norm(view.topic)!==topic) return [];
  const exact=historyFor(memory,actor,{...at,review:undefined,viewQuestion:{text:at.query,topic,exactTopics:[topic]}},true);
  if (exact.positions[0]?.source.memory_id!==view.source.memory_id) return [];
  const report=viewReport(memory,actor,at,request.terms,request.mentions);
  if (!report || report.pending) return [];
  const {account}=report;
  return account.source.occurred_at>view.source.occurred_at && request.matches(account.passage) ? [account] : [];
}
