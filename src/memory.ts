import { maskedPreview } from "../plugins/atlas-memory/scripts/redaction.ts";
import {Review,type Reader} from "./companion-reader.ts";
import { Store, id, now, hash, canonical, type Actor } from "./store.ts";
import { fail, text, timestamp, integer, object, ApiError } from "./errors.ts";
import {
  Inference,
  curatePrompt, memoryPromptHash,
  redact,
  validateDecisions,
  type MemoryInference,
  type Decision,
} from "./inference.ts";
import { setting, sleep } from "./config.ts";
import {QueryEmbeddingCache} from "./query-embedding.ts";
import {nativeMemory, opinionTarget, permitReader, sealRead} from "./recall-delivery.ts";
import { insertReceipt } from "./recall-receipts.ts";
import { RecallPacket } from "./recall-packing.ts";
import { aliasProof, canonicalIdentity, identityKey } from "./recall-identity.ts";
import { EvidenceBatch, originColumns, sourcePreview, supportRow, type Evidence } from "./recall-hydration.ts";
import { relativeEdge } from "./recall-kinship.ts";
import { originRelation, relationFocus } from "./recall-relations.ts";
import { specificRecallFocus } from "./recall-specificity.ts";
import { performedLine } from "./companion-comfort.ts";
import { readTurn, currentDifficulty, immediateExchange, choiceConcern, connectionQuestion, relationshipQuestion, framedQuestion, momentQuestion, namedReason, responseTurn, personalRestriction, addressedReply } from "./companion-cues.ts";
import { draftLimit } from "./companion-draft.ts";
import { historyReply, listenAtPause, pauseRequest, locationWithoutCommentary } from "./companion-discretion.ts";
import { confidenceOpening, presentSupport, supportQuestion } from "./companion-support.ts";
import { drivingFollowup } from "./companion-driving.ts";
import { supportChoice } from "./companion-support-choice.ts";
import { assistantStatement, checkStatement, ordinaryBeforeReply, ownerPresentation, sourceCheck, statementEvidence } from "./companion-provenance.ts";
import { validGuestRole, reservedRole, guestPrompt, guestSubject, isGuestSubject, companionEpisodeAllowed, companionPredicates, partialStatementSQL, episodeSpeaker, episodeVisible, isCompanionPredicate, privateExcerpt, relatedEpisode, viewpointPredicates } from "./companion-contract.ts";
import { occasionRequest } from "./companion-occasion.ts";
import { clarifiedProject, resuming } from "./companion-progress.ts";
import { needsSpace, projectCompanion } from "./companion.ts";
import { reservations, standaloneReservation } from "./companion-expressions.ts";
import { reviewQuestion } from "./companion-cooperation.ts";
import { asksForDates } from "./companion-reflection.ts";
import { adaptationQuestion, descriptionQuestion, stagedDescription } from "./companion-growth.ts";
import { apparentFeeling, feelingQuestion } from "./companion-feelings.ts";
import { narrowedTurn, replyPreference } from "./companion-style.ts";
import { localSuggestion, semanticSuggestion, styleEncoder } from "./companion-semantic.ts";
import { assistantLabel, assistantFields, labelFrame, labelNote, requestsIntroduction } from "./companion-label.ts";
import { currentLimit, limitInquiry, limitNote, privateLimit } from "./companion-limits.ts";
import { revisit } from "./companion-revisit.ts";
import { changeSubject, contrastReason, reconsider } from "./companion-reconsider.ts";
import { assignedView, companionFactQuery, factBesideReview, viewAndAccount, directOrigin, impersonalTurn, namedRecipient, standaloneQuestion } from "./companion-inquiry.ts";
import { argumentQuestion, judgmentValue, standaloneView, stanceField } from "./companion-topics.ts";
import { storageFilter } from "./companion-storage.ts";
import { familyEvent, familyGuard } from "./companion-family-event.ts";
import { datedIncident } from "./companion-incident-time.ts";
import { directStatements } from "./companion-cues.ts";
import { priorExchange } from "./companion-exchange.ts";
import { uncertainSpeaker } from "./companion-context.ts";
import { subjectQuestion, subjectFacts } from "./companion-subjects.ts";
import { fieldFilter, fieldRequest } from "./companion-fields.ts";
import { witnessed, factQuestion, personalChoice, personalFacts } from "./companion-facts.ts";
import { choiceAccounts } from "./companion-reasons.ts";
import { markPreferenceSource } from "./companion-withdrawal.ts";
import { assistantReactions } from "./companion-reaction-history.ts";
import { directedReaction, directedView, viewPredecessor } from "./companion-echo.ts";
import { preserveViewExclusions } from "./companion-view-exclusions.ts";
import { recallAccounts } from "./companion-accounts.ts";
import { reportedWords } from "./companion-reported.ts";
import { photoQuestion } from "./companion-photos.ts";
import { associatedPacket } from "./companion-packet.ts";
import type { CompanionRead } from "./companion-evidence.ts";
import { atlasTurnWithoutHistory, isAtlasReplyStyle } from "../plugins/atlas-companion/client.ts";
import {recallFreshness} from "./memory-freshness.ts";
import { guestQuestion, conversationRead, hasGuest, guestOrigin, sourceConversation, type SourceConversation } from "./recall-conversation.ts";
import { makeTokenCounter } from "./memory-tokenizer.ts";
const tokenEncoding =
  setting("TOKEN_ENCODING") === "cl100k_base" ? "cl100k_base" : "o200k_base";
// Defer the configured BPE table until first use, after Worker startup.
let tokenizer: ReturnType<typeof makeTokenCounter> | undefined;
export const memoryTokens = (s: string) => (tokenizer ??= makeTokenCounter(tokenEncoding))(s);
const compactFact = (value:unknown) => String(value ?? "").replace(/\bt_[0-9a-f]{6,}\b/gi,"").replace(/\d{17,}/g,"").replace(/\s{2,}/g," ").trim();
function modelFacingLine(m: any, timeOverride?: string, role?:string, correctionFirst=false) {
  const corrections=role ? m.corrections?.map((c:any)=>
    c.subject===m.subject && c.source.role==="user" && (role==="User (self-report)" ? c.source.author_id!=="alex" : c.source.author_id==="alex") ? {...c,subject:role} : c)
    : m.corrections;
  const author = String(m.supports?.[0]?.author_id ?? "");
  const owner = !author || author === "alex" || author.endsWith("/alex");
  const speaker = owner || role==="User (self-report)" ? "" : author === "mcp:user:unknown" ? "A user reported: " : `${author} noted: `;
  const day = (value: unknown) => String(value ?? "").slice(0, 10);
  const time = timeOverride ?? recallTemporalQualifier(m) ?? (m.historical
    ? `HISTORICAL ${m.historical_start_unknown ? "unknown start, " : ""}until ${m.valid_to ?? "closed"}`
    : m.conflict
      ? (m.historical_start_unknown ? "conflicts with another record" : `since ${day(m.valid_from)}, conflicts with another record`)
      : (m.historical_start_unknown || !m.valid_from ? "" : `since ${day(m.valid_from)}`));
  const fact=`${speaker}${role ?? compactFact(m.subject)} | ${m.predicate} | ${compactFact(m.object)}${time ? ` (${time})` : ""}`;
  const correction=modelFacingCorrections(corrections ?? []);
  if (correctionFirst && correction) return correction.trimStart()+"\nCorrected value | "+fact;
  return fact+correction;
}

// Only explicit effects of a proposal can help select an earlier value.
// Treating an arbitrary field as an outcome would include quotations,
// preferences and instructions. The whole assertion must already fit.
const effectPredicates=new Set(("affects affected allows allowed avoids avoided bans banned blocks blocked "+
  "enables enabled excludes excluded forbids forbade includes included limits limited permits permitted "+
  "prevents prevented prohibits prohibited protects protected provides provided raises raised reduces reduced "+
  "removes removed requires required restricts restricted reveals revealed saves saved").split(" "));
function statedEffect(m:any,agent:string,validAt:string,context:string) {
  const s=m.supports?.[0];
  if (m.kind!=="assertion" || m.scope!=="agent:"+agent || m.derived || m.association ||
      m.historical || m.conflict || m.historical_start_unknown || m.corrections?.length ||
      recallTemporalQualifier(m) || !(m.confidence>=.5) || m.supports?.length!==1 ||
      s.role!=="user" || s.author_id!=="alex" || s.evidence_root_ids?.length!==1 ||
      s.occurred_at!==m.valid_from || s.occurred_at>=validAt ||
      !effectPredicates.has(m.predicate.toLowerCase()) || typeof s.excerpt!=="string" ||
      typeof m.object!=="string" || !/^[\p{L}\p{N} -]{3,160}$/u.test(m.object) ||
      compactFact(m.object)!==m.object || !context.includes(modelFacingLine(m))) return [];
  const literal=(text:string)=>text.trim().toLowerCase().replace(/\.$/,"").replace(/^(?:the|an?) /,"");
  return literal(s.excerpt)===literal(m.subject+" "+m.predicate+" "+m.object)
    ? [{subject:m.subject as string,object:m.object as string,
        // Attribute the whole line only when this is the entire factual packet.
        report:context!==modelFacingLine(m) ? undefined
          : /^affect(?:s|ed)$/i.test(m.predicate) ? "unspecified" as const : "report" as const}] : [];
}

// A host can mistake a field name for a statement by the assistant,
// or the effective date for the date of the event. Label the participant
// and express the field in ordinary words. Keep the original representation
// for questions about dates and for evidence with temporal caveats.
function personalNote(m:any, owner:boolean) {
  const witness=m.supports?.[0];
  if (witness?.role!=="user" || witness.author_id!=="alex" || m.kind!=="assertion" ||
      m.derived || m.association || m.conflict || m.historical || m.historical_start_unknown || m.corrections?.length ||
      recallTemporalQualifier(m)) return;
  const subject=compactFact(m.subject);
  if (!subject || /[\p{Cc}<>]/u.test(subject)) return;
  // The canonical owner key is a storage identity. It supplies no
  // evidence of the display name a host should use in conversation.
  const person=owner ? "the user" : JSON.stringify(subject);
  const field=compactFact(m.predicate).replaceAll("_"," ");
  return "Current note about "+person+" | "+JSON.stringify(field+" — "+compactFact(m.object));
}
export { memoryPromptHash };
import { cosine } from "./provider.ts";
import { audienceFilter, indexedCandidates, queryTerms, type Audience } from "./memory-index.ts";
import { claimMemoryJob } from "./memory-scheduler.ts";
import { beginJevRequest, isJevPayment, isLunaCapacity, providerRequestSucceeded, recordProviderHold, releaseProviderProbe } from './provider-availability.ts';
import { admissionProof, auditorState, routeRecord, communicationRole, automaticStatusNotification } from "./memory-admission.ts";
import { extractPrompt, RECONCILE_PROMPT, validateReconciliations, normalizeReconciliation, mergeReconciliations, type Reconciliation } from './memory-reconciliation.ts';
import { IDENTITY_PROMPT, identityResponseContract, resolvedIdentity, candidateIdentities } from './memory-identity.ts';
import { canonicalOwnerDecision } from './memory-attribution.ts';
import { decisionAfterOperationalFilter, isPlaceholderOwnerRequirement, operationalStatusCategory } from './memory-operational.ts';
import { correctionReplacements } from "./memory-correction-lookup.ts";
import { correctionEvidence, modelFacingCorrections, withoutCompanionExcerpts } from "./memory-corrections.ts";
import { activeChanges, consistentReconciliation } from "./memory-truth.ts";
import { assertCurrentJobEpoch, currentResetEpoch } from "./reset-state.ts";
import { recallFocus, claimTerms, continuityOnly, asksAboutRecallProcess, isContextAvailabilityNote } from "./recall-query.ts";
import { LOCATION_PREDICATES, CURRENT_WORK_PREDICATES, continuityLocation, sourceTime, sessionPacketLine } from './session-packet.ts';
import { usesNamedRecallFocus, namedRecallFocus, matchesNamedRecallFocus, recallMentions, topicRecallFocus, personalRecallFocus, recallTemporalQualifier } from './recall-presentation.ts';
import { analyzeRecallQuery, recallQueryExpansion, memoryEntityInfo, directNameAnswer, matchesRequestedFacet, topicCompatible, diverseSelection, metaNarrative, historicalPredicate, continuityProfile, continuityProfileRank, continuityTopic, continuityTopicRank, topicLabel, ENTITY_TYPE_PREDICATES, normalizedPredicate, type MemoryEntityInfo } from "./entity-model.ts";

// Share a turn budget across recalls and workers. Promise/microtask yields alone
// do not let Bun service sockets or lease heartbeats during long packing loops.
let memoryTurnUntil = 0;
async function budgetTokens(s: string) {
  if (performance.now() >= memoryTurnUntil) {
    await sleep(1);
    memoryTurnUntil = performance.now() + 8;
  }
  return memoryTokens(s);
}

// Deployment names are data, not a source-code allowlist. Only an authenticated
// administrator can bind them; authorization still requires the exact binding.
const validAgent = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
const own = (agent: string) => `agent:${agent}`;
const positiveSetting = (name: string, fallback: number) => {
  const value = Number(setting(name) ?? fallback);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};
const normalize=identityKey;
const parse = (s: string | null, fallback: any = []) =>
  s ? JSON.parse(s) : fallback;
const terms = (s: string) => [
  ...new Set(s.toLocaleLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? []),
];
const relevance = (q: string, s: string) => {
  const ts = terms(q);
  const h = s.toLocaleLowerCase();
  return ts.length ? ts.filter((t) => h.includes(t)).length / ts.length : 0;
};

export class Memory {
  reader?:Reader;
  private queryEmbeddings=new QueryEmbeddingCache();
  constructor(
    public store: Store,
    public inference: MemoryInference = new Inference(),
  ) {}
  // Local privileged setup or authenticated administrator; never inferred from request.agent_id.
  bind(admin: Actor, principal_id: string, agent_id: string) {
    this.store.active(admin);
    this.store.admin(admin);
    if (!validAgent(agent_id))
      fail(400, "invalid_agent", "Agent must be a lowercase deployment slug of 1-64 characters");
    const p = this.store.one(
      "SELECT * FROM principals WHERE id=? AND workspace_id=?",
      principal_id,
      admin.workspace_id,
    );
    if (!p) fail(404, "not_found", "Principal not found");
    return this.store.transaction(() => {
      const old = this.store.one(
        "SELECT * FROM memory_bindings WHERE principal_id=?",
        principal_id,
      );
      if (old && old.agent_id !== agent_id)
        fail(
          409,
          "binding_conflict",
          "Principal already bound; use a dedicated principal for each agent",
        );
      this.store.run(
        "INSERT OR IGNORE INTO memory_bindings VALUES (?,?,?,?)",
        principal_id,
        admin.workspace_id,
        agent_id,
        now(),
      );
      for (const scope of [own(agent_id), "user:alex", "business:alex"])
        for (const action of ["read", "write", "delete"])
          this.store.run(
            "INSERT OR IGNORE INTO memory_grants VALUES (?,?,?)",
            principal_id,
            scope,
            action,
          );
      return {
        principal_id,
        agent_id,
        scopes: [own(agent_id), "user:alex", "business:alex"],
      };
    });
  }
  // The caller generates and privately retains the token. Only its SHA-256 hash
  // crosses this admin API; neither the receipt nor idempotency stores a secret.
  provision(admin: Actor, body: any) {
    this.store.active(admin);
    this.store.admin(admin);
    const b = object(body);
    if (Object.keys(b).some(key => !["agent_id", "name", "token_hash"].includes(key)))
      fail(400, "invalid_request", "Only agent_id, name and token_hash are accepted");
    if (!validAgent(b.agent_id))
      fail(400, "invalid_agent", "Agent must be a lowercase deployment slug of 1-64 characters");
    const name = text(b.name, "name");
    if (typeof b.token_hash !== "string" || !/^[0-9a-f]{64}$/.test(b.token_hash))
      fail(400, "invalid_request", "token_hash must be a lowercase SHA-256 hex digest");
    return this.store.transaction(() => {
      if (this.store.one("SELECT principal_id FROM memory_bindings WHERE workspace_id=? AND agent_id=?", admin.workspace_id, b.agent_id))
        fail(409, "binding_conflict", "Agent already has a principal; existing bindings are never replaced");
      if (this.store.one("SELECT id FROM credentials WHERE token_hash=?", b.token_hash))
        fail(409, "credential_conflict", "Credential hash already exists");
      const principal_id = id("prn"), credential_id = id("key"), at = now();
      this.store.run("INSERT INTO principals VALUES (?,?,?,?,0,?)", principal_id, admin.workspace_id, name, "agent", at);
      const binding = this.bind(admin, principal_id, b.agent_id);
      this.store.run("INSERT INTO credentials VALUES (?,?,?,?,NULL)", credential_id, principal_id, b.token_hash, at);
      return { ...binding, credential_id, workspace_id: admin.workspace_id };
    });
  }
  authorize(a: Actor, agent_id: unknown, action = "read") {
    this.store.active(a);
    const b = this.store.one(
      "SELECT * FROM memory_bindings WHERE principal_id=? AND workspace_id=?",
      a.id,
      a.workspace_id,
    );
    if (!b || b.agent_id !== agent_id)
      fail(
        403,
        "agent_binding_required",
        "Credential must be server-bound to the requested agent",
      );
    const allowed = [own(b.agent_id), "user:alex", "business:alex"];
    const scopes = this.store
      .all(
        "SELECT scope FROM memory_grants WHERE principal_id=? AND action=?",
        a.id,
        action,
      )
      .map((x) => x.scope)
      .filter((x) => allowed.includes(x));
    if (!scopes.includes(own(b.agent_id)))
      fail(403, "memory_grant_required", "Agent graph grant required");
    return scopes as string[];
  }
  event(a: Actor, body: any) {
    this.authorize(
      a,
      body.agent_id,
      body.operation === "delete" ? "delete" : "write",
    );
    const b = object(body),
      client_id = text(b.client_id, "client_id", 128),
      event_id = text(b.event_id, "event_id", 512),
      revision = integer(b.revision, "revision", 1, 2147483647);
    if (!["upsert", "delete"].includes(b.operation))
      fail(400, "invalid_event", "operation must be upsert or delete");
    if (b.companion_curation !== undefined && typeof b.companion_curation !== "boolean")
      fail(400, "invalid_event", "companion_curation must be boolean");
    const companionCuration = b.companion_curation===true && b.operation==="upsert" && ["user","assistant"].includes(b.role);
    if (!(communicationRole(b.role) || (b.operation === 'delete' && b.role === 'tool')))
      fail(400, "invalid_event", "Invalid event role; only user/assistant/inter_agent communication is admitted");
    const thread_id = text(b.thread_id, "thread_id", 512),
      author_id = text(b.author_id, "author_id", 128);
    const occurred_at = timestamp(b.occurred_at, "occurred_at"),
      observed_at = timestamp(b.observed_at, "observed_at");
    const content =
      b.operation === "delete"
        ? null
        : typeof b.content === "string" && b.content.length <= 100_000
          ? redact(b.content)
          : fail(
              400,
              "invalid_event",
              "content must be a string up to 100000 characters",
            );
    const ids = (xs: any, name: string) => {
      if (
        !Array.isArray(xs) ||
        xs.length > 64 ||
        xs.some((x) => typeof x !== "string" || !x || x.length > 512)
      )
        fail(
          400,
          "invalid_event",
          `${name} must contain at most 64 source identities`,
        );
      return [...new Set(xs)] as string[];
    };
    const causal = ids(b.causal_parent_ids ?? [], "causal_parent_ids"),
      roots = ids(b.evidence_root_ids ?? [], "evidence_root_ids");
    const metadata = redact(JSON.stringify(object(b.metadata ?? {})));
    if (metadata.length > 16_000)
      fail(400, "invalid_event", "metadata too large");
    if (b.operation === 'upsert' && automaticStatusNotification({ ...b, content }))
      fail(400, 'automatic_status_notification', 'Automatic status/delivery notification events are metadata, not durable communication');
    const body_hash = hash(canonical(b));
    return this.store.transaction(() => {
      const old = this.store.one(
        "SELECT e.* FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=?",
        a.workspace_id,
        client_id,
        event_id,
      );
      if (old && old.agent_id !== b.agent_id)
        fail(
          409,
          "event_identity_conflict",
          "Event belongs to a different agent",
        );
      const exact = this.store.one(
        "SELECT * FROM memory_events WHERE workspace_id=? AND client_id=? AND event_id=? AND revision=?",
        a.workspace_id,
        client_id,
        event_id,
        revision,
      );
      if (exact) {
        if (exact.body_hash !== body_hash)
          fail(
            409,
            "event_revision_conflict",
            "Same revision has different content",
          );
        return {
          event_id,
          revision,
          status: old.revision > revision ? "stale" : "duplicate",
          durable: true,
          job_id: exact.job_id,
        };
      }
      if (old && revision < old.revision)
        return {
          event_id,
          revision,
          status: "stale",
          durable: true,
          job_id: null,
        };
      const pk = id("event"),
        at = now(),
        epoch = currentResetEpoch(this.store);
      let job_id = b.operation === "upsert" ? id("mjob") : null;
      // A new message's own identity is not a lookup. Another client's bare
      // ID may happen to look exactly like it. Preserve original custom roots
      // on revisions when the sender does not supply replacements.
      const retainedCausal: string[] = !causal.length && !roots.length && old && old.role !== "user"
        ? parse(old.causal_json) : causal;
      const parentRefs = (b.role === "assistant" || b.role === "inter_agent") ? retainedCausal : [];
      const inputRoots = roots.length ? roots : parentRefs;
      // Explicit evidence can name a retelling, which has its own speaker
      // even if it borrowed every root. Preserve that exact intermediate
      // event outside the flattened evidence returned to callers.
      const sources = new Set<string>();
      let inheritSources = old && !inputRoots.length;
      const cited = (source: string) => {
        if (source===old?.id) inheritSources=true;
        else sources.add(source);
      };
      const resolvedRoots: string[] = inputRoots.length
        ? this.resolveRoots(a.workspace_id, inputRoots, roots.length && b.operation==="upsert" ? cited : undefined)
        : old ? parse(old.roots_json) : [`${client_id}:${event_id}`];
      if (inheritSources && b.operation==="upsert")
        for (const row of this.store.all("SELECT source_pk FROM memory_source_references WHERE event_pk=?",old.id))
          sources.add(row.source_pk);
      const borrowed = !roots.length && (parentRefs.length > 0 ||
        (old && old.role !== "user" && parse(old.causal_json).length > 0));
      if (old) {
        // A replacement invalidates ALL prior source-derived memory before new extraction.
        const previous = this.store.all(
          "SELECT id FROM memory_events WHERE workspace_id=? AND client_id=? AND event_id=?",
          a.workspace_id,
          client_id,
          event_id,
        );
        for (const p of previous)
          this.removeEvidence(p.id, b.operation === "delete", a);
        this.store.run(
          "UPDATE memory_jobs SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE event_pk IN (SELECT id FROM memory_events WHERE workspace_id=? AND client_id=? AND event_id=?) AND status<>'succeeded'",
          a.workspace_id,
          client_id,
          event_id,
        );
        this.store.run(
          "UPDATE memory_events SET status='superseded' WHERE workspace_id=? AND client_id=? AND event_id=?",
          a.workspace_id,
          client_id,
          event_id,
        );
        if (b.operation === "delete")
          this.store.run(
            "UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE workspace_id=? AND client_id=? AND event_id=?",
            a.workspace_id,
            client_id,
            event_id,
          );
      }
      this.store.run(
        "INSERT INTO memory_events (id,workspace_id,client_id,event_id,revision,operation,agent_id,thread_id,role,author_id,occurred_at,observed_at,accepted_at,content,metadata_json,causal_json,roots_json,body_hash,principal_id,credential_id,job_id,status,reset_epoch,companion_curation) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        pk,
        a.workspace_id,
        client_id,
        event_id,
        revision,
        b.operation,
        b.agent_id,
        thread_id,
        b.role,
        author_id,
        occurred_at,
        observed_at,
        at,
        content,
        metadata,
        JSON.stringify(retainedCausal),
        JSON.stringify(resolvedRoots),
        body_hash,
        a.id,
        a.credential_id,
        job_id,
        job_id ? "pending" : "deleted",
        epoch,
        Number(companionCuration),
      );
      this.store.run(
        "INSERT INTO memory_heads VALUES (?,?,?,?,?) ON CONFLICT(workspace_id,client_id,event_id) DO UPDATE SET event_pk=excluded.event_pk,revision=excluded.revision",
        a.workspace_id,
        client_id,
        event_id,
        pk,
        revision,
      );
      for (const source of sources)
        this.store.run("INSERT INTO memory_source_references VALUES (?,?)",pk,source);
      for (const root of resolvedRoots) {
        const previous = this.store.one(
          "SELECT r.*,e.client_id,e.event_id FROM memory_roots r LEFT JOIN memory_events e ON e.id=r.owner_event_pk WHERE r.workspace_id=? AND r.root_id=?",
          a.workspace_id,
          root,
        );
        // An out-of-order reply can cite an as yet unseen parent. It may
        // neither acquire that parent's identity nor tombstone it on delete.
        if (!previous && borrowed) continue;
        if (!previous)
          this.store.run(
            "INSERT INTO memory_roots VALUES (?,?,?,?)",
            a.workspace_id,
            root,
            pk,
            b.operation === "delete" ? at : null,
          );
        else if (
          previous.client_id === client_id &&
          previous.event_id === event_id
        )
          this.store.run(
            "UPDATE memory_roots SET owner_event_pk=?,forgotten_at=? WHERE workspace_id=? AND root_id=?",
            pk,
            b.operation === "delete" ? at : null,
            a.workspace_id,
            root,
          );
      }
      if (
        b.operation === "upsert" &&
        ((sources.size>0 && this.store.one(`SELECT 1 FROM memory_source_references r
          JOIN memory_events e ON e.id=r.source_pk WHERE r.event_pk=? AND e.status IN ('deleted','forgotten','superseded') LIMIT 1`,pk))
        || resolvedRoots.some(
          (root) =>
            this.store.one(
              "SELECT forgotten_at FROM memory_roots WHERE workspace_id=? AND root_id=?",
              a.workspace_id,
              root,
            )?.forgotten_at,
        ))
      ) {
        job_id = null;
        // A rejected echo cannot introduce new independent evidence roots.
        this.store.run("UPDATE memory_roots SET forgotten_at=? WHERE owner_event_pk=?", at, pk);
        this.store.run(
          "UPDATE memory_events SET content=NULL,metadata_json=NULL,status='forgotten',job_id=NULL WHERE id=?",
          pk,
        );
      }
      if (job_id)
        this.store.run(
          "INSERT INTO memory_jobs (id,event_pk,status,available_at,created_at,reset_epoch) VALUES (?,?,'queued',?,?,?)",
          job_id,
          pk,
          Date.now(),
          at,
          epoch,
        );
      return { event_id, revision, status: "accepted", durable: true, job_id };
    });
  }
  deleteMemory(memory_id: string, reason: string, seen = new Set<string>()) {
    if (seen.has(memory_id)) return;
    seen.add(memory_id);
    for (const c of this.store.all(
      "SELECT child_id FROM memory_lineage WHERE parent_id=?",
      memory_id,
    ))
      this.deleteMemory(c.child_id, "parent_" + reason, seen);
    // Retain only a non-content version tombstone, not a shadow copy of forgotten text.
    this.store.run(
      "UPDATE memory_versions SET snapshot_json=NULL,reason=? WHERE memory_id=?",
      reason,
      memory_id,
    );
    this.store.run("DELETE FROM memories WHERE id=?", memory_id);
  }
  invalidateChildren(memory_id: string, reason: string) {
    for (const c of this.store.all(
      "SELECT child_id FROM memory_lineage WHERE parent_id=?",
      memory_id,
    ))
      this.deleteMemory(c.child_id, reason);
  }
  resolveRoots(workspace: string, roots: string[], cited?: (event: string) => void) {
    return [
      ...new Set(
        roots.flatMap((root) => {
          // Separate seeks preserve both index constraints. Prefer a qualified
          // identity to an ambiguous bare ID from another client.
          const refs = this.store.all(`SELECT e.roots_json,e.id,1 AS qualified FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
              WHERE h.workspace_id=? AND h.client_id||':'||h.event_id=?
            UNION ALL SELECT e.roots_json,e.id,0 AS qualified FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
              WHERE h.workspace_id=? AND h.event_id=? LIMIT ?`, workspace, root, workspace, root,cited?2:1);
          const ref=refs[0];
          if (cited && ref) {
            if (refs[1]?.qualified===ref.qualified) fail(400,"ambiguous_evidence_reference","Use an unambiguous client and event identity");
            cited(ref.id);
          }
          return ref ? parse(ref.roots_json) : [root];
        }),
      ),
    ] as string[];
  }
  removeEvidence(event_pk: string, forget: boolean, actor: Actor) {
    const origin = this.store.one(
      "SELECT * FROM memory_events WHERE id=?",
      event_pk,
    );
    // Follow ownership in one direction. A dependent cannot erase a parent
    // or another independent owner just because it cites both of them.
    // Expand each event's roots before looking up its owners. Reordering
    // that join can compare every event with every root in the workspace.
    const tainted: string[] = this.store.all(`
      WITH RECURSIVE links AS MATERIALIZED (
        SELECT r.owner_event_pk AS owner,e.id AS child FROM memory_events e
        CROSS JOIN json_each(e.roots_json) item
        CROSS JOIN memory_roots r ON r.workspace_id=e.workspace_id AND r.root_id=item.value
        WHERE e.workspace_id=? AND r.owner_event_pk<>e.id
        UNION ALL
        SELECT COALESCE(
          (SELECT event_pk FROM memory_heads h WHERE h.workspace_id=e.workspace_id AND h.client_id||':'||h.event_id=parent.value LIMIT 1),
          (SELECT event_pk FROM memory_heads h WHERE h.workspace_id=e.workspace_id AND h.event_id=parent.value LIMIT 1)
        ),e.id FROM memory_events e CROSS JOIN json_each(e.causal_json) parent
        WHERE e.workspace_id=? AND e.role IN ('assistant','inter_agent') AND e.causal_json!='[]'
        UNION ALL
        SELECT r.source_pk,r.event_pk FROM memory_source_references r JOIN memory_events e ON e.id=r.event_pk
        WHERE e.workspace_id=?
      ), dependent(id) AS (
        VALUES(?) UNION SELECT child FROM links JOIN dependent ON links.owner=dependent.id
      ) SELECT id FROM dependent`,origin.workspace_id,origin.workspace_id,origin.workspace_id,event_pk).map(row=>row.id);
    preserveViewExclusions(this.store,tainted,{operation:forget ? "forget" : "revision",actor});
    const affected = new Set<string>();
    const forgottenAt = now();
    const feedback = new Set<string>();
    for (const source of tainted) {
      this.store.run("UPDATE memory_roots SET forgotten_at=? WHERE owner_event_pk=?",forgottenAt,source);
      this.store.run("DELETE FROM memory_chunk_progress WHERE event_pk=?",source);
      for (const c of this.store.all(
        "SELECT DISTINCT target_id FROM memory_changes WHERE event_pk=?",
        source,
      ))
        this.invalidateChildren(c.target_id, "change_repaired");
      this.store.run("DELETE FROM memory_changes WHERE event_pk=?", source);
      this.store.run('DELETE FROM memory_entity_equivalence_invalidations WHERE event_pk=? OR repair_event_pk=?',source,source);
      this.store.run('DELETE FROM memory_entity_equivalences WHERE event_pk=?',source);
      this.store.run('DELETE FROM memory_alias_sources WHERE event_pk=?',source);
      for (const x of this.store.all(
        "SELECT memory_id FROM memory_supports WHERE event_pk=?",
        source,
      ))
        affected.add(x.memory_id);
      this.store.run("DELETE FROM memory_preference_sources WHERE event_pk=?", source);
      this.store.run("DELETE FROM memory_supports WHERE event_pk=?", source);
      for (const row of this.store.all("SELECT used_ids_json FROM memory_feedback WHERE outcome_event_pk=?",source))
        for (const used of parse(row.used_ids_json)) feedback.add(used);
      this.store.run(
        "DELETE FROM memory_feedback WHERE outcome_event_pk=?",
        source,
      );
      if (source !== event_pk) {
        this.store.run(
          "UPDATE memory_events SET content=NULL,metadata_json=NULL,status='forgotten' WHERE id=?",
          source,
        );
        this.store.run(
          "UPDATE memory_jobs SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE event_pk=?",
          source,
        );
      }
    }
    for (const memory_id of affected) {
      this.invalidateChildren(
        memory_id,
        forget ? "forgotten_parent" : "revised_parent",
      );
      if (
        !this.store.one(
          "SELECT 1 FROM memory_supports WHERE memory_id=?",
          memory_id,
        )
      )
        this.deleteMemory(memory_id, forget ? "forgotten" : "revised");
    }
    this.store.run(
      "DELETE FROM memory_aliases WHERE workspace_id=? AND entity_id IN (SELECT id FROM memory_entities e WHERE e.workspace_id=? AND NOT EXISTS(SELECT 1 FROM memories m WHERE m.subject_id=e.id) AND NOT EXISTS(SELECT 1 FROM memory_entity_targets t WHERE t.entity_id=e.id))",
      origin.workspace_id, origin.workspace_id,
    );
    this.store.run(
      "DELETE FROM memory_entities WHERE workspace_id=? AND NOT EXISTS(SELECT 1 FROM memories m WHERE m.subject_id=memory_entities.id) AND NOT EXISTS(SELECT 1 FROM memory_entity_targets t WHERE t.entity_id=memory_entities.id)",
      origin.workspace_id,
    );
    this.store.run('DELETE FROM memory_scoped_aliases WHERE workspace_id=? AND NOT EXISTS(SELECT 1 FROM memory_alias_sources s WHERE s.workspace_id=memory_scoped_aliases.workspace_id AND s.scope=memory_scoped_aliases.scope AND s.alias=memory_scoped_aliases.alias AND s.entity_id=memory_scoped_aliases.entity_id)',origin.workspace_id);
    if (feedback.size) this.store.run(
      "UPDATE memories SET (use_count,last_used_at)=(SELECT COUNT(*),MAX(f.created_at) FROM memory_feedback f,json_each(f.used_ids_json) u WHERE u.value=memories.id) WHERE workspace_id=? AND id IN (SELECT value FROM json_each(?))",
      origin.workspace_id, JSON.stringify([...feedback]),
    );
    // No recalled-context cache exists. Recall receipts contain IDs only.
  }
  visibleEvent(e: any, agent: string, scopes: string[]) {
    return (
      (e.agent_id === agent && scopes.includes(own(agent))) ||
      (scopes.includes("user:alex") &&
        e.role === "user" &&
        e.author_id === "alex")
    );
  }
  safeEvent(e: any) {
    return {
      event_id: e.event_id,
      client_id: e.client_id,
      revision: e.revision,
      operation: e.operation,
      agent_id: e.agent_id,
      thread_id: e.thread_id,
      role: e.role,
      author_id: e.author_id,
      occurred_at: e.occurred_at,
      observed_at: e.observed_at,
      content: e.content,
      metadata: parse(e.metadata_json, {}),
      ...(e.companion_curation===1 ? {companion_curation:true} : {}),
      causal_parent_ids: parse(e.causal_json),
      evidence_root_ids: parse(e.roots_json),
    };
  }
  events(a: Actor, agent: string) {
    const scopes = this.authorize(a, agent);
    return this.store
      .all(
        "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.workspace_id=? ORDER BY e.accepted_at DESC",
        a.workspace_id,
      )
      .filter((e) => this.visibleEvent(e, agent, scopes));
  }
  eventCurrent(e: any) {
    const current = this.store.one(
      "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.id=?",
      e.id,
    );
    return current && canonical(this.safeEvent(current)) === canonical(this.safeEvent(e));
  }
  diagnostics(a: Actor, agent: string) {
    this.authorize(a, agent);
    return this.store.all(
      "SELECT j.id,j.status,j.attempts,j.max_attempts,j.available_at,j.lease_until,j.error_code,j.created_at,j.completed_at,e.event_id,e.revision,e.agent_id FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk WHERE e.workspace_id=? AND e.agent_id=? ORDER BY j.created_at DESC LIMIT 100",
      a.workspace_id,
      agent,
    );
  }
  retry(a: Actor, agent: string, job_id: string) {
    this.authorize(a, agent, "write");
    const j = this.store.one(
      "SELECT j.*,e.role,e.author_id,e.content,e.metadata_json FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk JOIN memory_heads h ON h.event_pk=e.id WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND e.operation='upsert' AND e.role IN ('user','assistant','inter_agent')",
      job_id,
      a.workspace_id,
      agent,
    );
    if (!j) fail(404, "not_found", "Current memory job not found");
    assertCurrentJobEpoch(this.store, j.reset_epoch);
    if (automaticStatusNotification(j)) fail(409, 'automatic_status_notification', 'Automatic status/delivery notification events cannot be retried');
    if (!["failed", "retry"].includes(j.status))
      fail(409, "job_not_retryable", "Only failed/retry jobs can be retried");
    this.store.run(
      "UPDATE memory_jobs SET status='queued',attempts=0,error_code=NULL,completed_at=NULL,available_at=?,lease_token=NULL,lease_until=NULL WHERE id=?",
      Date.now(),
      job_id,
    );
    return { job_id, status: "queued" };
  }
  reprocess(a: Actor, agent: string, previous_job_id: string, expected_revision: unknown, reason_code: unknown) {
    this.authorize(a, agent, "write");
    const revision = integer(expected_revision, "expected_revision", 1, Number.MAX_SAFE_INTEGER);
    const reason = text(reason_code, "reason_code", 80);
    if (!/^[a-z0-9_-]+$/.test(reason)) fail(400, "invalid_request", "reason_code must be a non-content diagnostic identifier");
    return this.store.transaction(() => {
      const e = this.store.one(`SELECT e.*,j.status AS job_status,j.reset_epoch AS job_reset_epoch FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id JOIN memory_jobs j ON j.id=e.job_id
        WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND e.operation='upsert'`, previous_job_id,a.workspace_id,agent);
      if (!e) fail(404, "not_found", "Current memory job not found");
      assertCurrentJobEpoch(this.store, e.reset_epoch, e.job_reset_epoch);
      if (!communicationRole(e.role)) fail(409, 'communication_only', 'Only communication events can be reprocessed');
      if (automaticStatusNotification(e)) fail(409, 'automatic_status_notification', 'Automatic status/delivery notification events cannot be reprocessed');
      if (e.revision !== revision) fail(409, "revision_conflict", "Memory event revision changed");
      const completed = e.job_status === "succeeded" && e.status === "processed";
      const reconsider = e.job_status === "skipped" && e.status === "captured";
      if (!completed && !reconsider) fail(409, "job_not_reprocessable", "Only a completed or capture-filtered current memory event can be reprocessed");
      if (!e.content || !this.eventCurrent(e)) fail(409, "source_unavailable", "Original memory content is no longer available");
      if (this.store.one(`SELECT 1 FROM memory_jobs j JOIN memory_events x ON x.id=j.event_pk WHERE x.workspace_id=? AND x.agent_id=? AND x.thread_id=? AND j.status='running'`,e.workspace_id,agent,e.thread_id))
        fail(409, "conversation_busy", "Conversation has active curation; retry after its current claim");
      const job_id = id("mjob"), at = now();
      this.store.run("INSERT INTO memory_jobs (id,event_pk,status,available_at,created_at,reset_epoch) VALUES (?,?,'queued',?,?,?)",job_id,e.id,Date.now(),at,currentResetEpoch(this.store));
      if (completed)
        this.store.run("INSERT INTO memory_reprocess_requests VALUES (?,?,?,?,?,?,?,?)",job_id,previous_job_id,e.id,a.id,reason,memoryPromptHash(!!this.inference.reconcile,e.companion_curation===1,e),e.processed_at,at);
      else
        this.store.run("INSERT INTO memory_reconsider_requests VALUES (?,?,?,?,?,?,?,?)",job_id,previous_job_id,e.id,a.id,reason,memoryPromptHash(!!this.inference.reconcile,e.companion_curation===1,e),e.accepted_at,at);
      // Keep source identity/content/roots, original accepted time, old job and
      // metrics, existing knowledge and recorded history. Only memory digestion
      // is queued; no original tool/action is executable through this route.
      preserveViewExclusions(this.store,[e.id],{operation:"reprocess",actor:a});
      this.store.run("UPDATE memory_events SET status='pending',job_id=? WHERE id=?",job_id,e.id);
      return {job_id,previous_job_id,event_id:e.event_id,revision:e.revision,status:"queued",memory_only:true,reconsidered:reconsider};
    });
  }
  reviewAdmission(a:Actor, agent:string, previous_job_id:string, memory_id:string, expected_revision:unknown, reason_code:unknown) {
    this.authorize(a,agent,'read'); this.authorize(a,agent,'write');
    const revision=integer(expected_revision,'expected_revision',1,Number.MAX_SAFE_INTEGER);
    const reason=text(reason_code,'reason_code',80);
    if(!/^[a-z0-9_-]+$/.test(reason))fail(400,'invalid_request','reason_code must be a non-content diagnostic identifier');
    if(!['session_local_owner_correction','execution_content_owner_exclusion','automatic_notification_owner_exclusion','operational_status_owner_exclusion','invalid_placeholder_owner_exclusion'].includes(reason))fail(400,'invalid_request','Unsupported owner-directed admission review reason');
    const executionExclusion=reason==='execution_content_owner_exclusion';
    const notificationExclusion=reason==='automatic_notification_owner_exclusion';
    const operationalExclusion=reason==='operational_status_owner_exclusion';
    const placeholderExclusion=reason==='invalid_placeholder_owner_exclusion';
    const contentExclusion=executionExclusion||notificationExclusion;
    const reviewScopes=(contentExclusion||operationalExclusion||placeholderExclusion)?['user:alex','business:alex',own(agent)]:['user:alex','business:alex'];
    const e=this.store.one(`SELECT e.*,j.status AS job_status,j.reset_epoch AS job_reset_epoch FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id JOIN memory_jobs j ON j.id=e.job_id AND j.event_pk=e.id WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND e.operation='upsert'`,previous_job_id,a.workspace_id,agent);
    if(!e)fail(404,'not_found','Current source job not found');
    assertCurrentJobEpoch(this.store,e.reset_epoch,e.job_reset_epoch);
    if(e.revision!==revision)fail(409,'revision_conflict','Memory event revision changed');
    const completed=e.job_status==='succeeded'&&e.status==='processed';
    const failedContentExclusion=(contentExclusion||operationalExclusion||placeholderExclusion)&&e.job_status==='failed'&&e.status==='pending';
    if(!completed&&!failedContentExclusion)fail(409,'job_not_reviewable','Only a completed source job or a failed/pending content exclusion can be admission-reviewed');
    if(!this.eventCurrent(e))fail(409,'source_unavailable','Original memory source revision is no longer current');
    if(notificationExclusion&&!automaticStatusNotification(e))fail(409,'not_automatic_notification','Source is not an automatic status/delivery notification');
    const m=this.store.one(`SELECT m.* FROM memories m JOIN memory_supports s ON s.memory_id=m.id AND s.event_pk=? WHERE m.id=? AND m.workspace_id=? AND m.scope IN (${reviewScopes.map(()=>'?').join(',')})`,e.id,memory_id,a.workspace_id,...reviewScopes);
    if(!m)fail(404,'not_found','Memory with direct source support was not found');
    if(notificationExclusion){
      const supports=this.store.all('SELECT e.* FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE s.memory_id=?',memory_id);
      if(!supports.length||supports.some(source=>!automaticStatusNotification(source)))fail(409,'notification_only_support_required','automatic_notification_owner_exclusion requires notification-only direct support');
    }
    if(operationalExclusion){
      const supports=this.store.all('SELECT e.* FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE s.memory_id=?',memory_id);
      if(!supports.length||supports.some(source=>!operationalStatusCategory(m,source)))fail(409,'operational_only_support_required','Operational-status exclusion requires operational-only direct support');
    }
    if(placeholderExclusion&&m.object.trim()&&!isPlaceholderOwnerRequirement(m))fail(409,'not_empty_placeholder','Placeholder exclusion requires an empty/whitespace object or a placeholder owner requirement');
    const readable=this.authorize(a,agent,'read'),writable=this.authorize(a,agent,'write');
    if(!readable.includes(m.scope)||!writable.includes(m.scope))fail(403,'memory_grant_required','Memory read/write grant required');
    const previous=this.auditPrevious(e,readable,5);
    const result={choice:'session_context',confidence:1,model:'owner_directive',elapsed_ms:0};
    const proof=admissionProof('admission_review',e.job_id?{id:e.job_id}:{id:previous_job_id},e,previous,result,{memory_id,reason});
    return this.store.transaction(()=>{
      if(!this.eventCurrent(e))fail(409,'curation_context_changed','Source changed during admission review',true);
      const currentReadable=this.authorize(a,agent,'read'),currentWritable=this.authorize(a,agent,'write');
      if(!currentReadable.includes(m.scope)||!currentWritable.includes(m.scope))fail(403,'memory_grant_required','Memory grant changed');
      const prior=this.store.one('SELECT r.id,d.reason_code,d.recorded_at FROM memory_admission_reviews r JOIN memory_admission_demotions d ON d.review_id=r.id WHERE r.memory_id=? AND r.proof_sha256=?',memory_id,proof);
      if(prior)return{review_id:prior.id,memory_id,decision:result.choice,model:result.model,confidence:result.confidence,demoted:true,proof_sha256:proof,recorded_at:prior.recorded_at};
      if(this.store.one('SELECT 1 FROM memory_admission_demotions WHERE memory_id=?',memory_id))fail(409,'admission_already_demoted','Memory already has a supported admission demotion');
      const review_id=id('admissionreview'),at=now();
      this.store.run('INSERT INTO memory_admission_reviews VALUES (?,?,?,?,?,?,?,?,?,?,?)',review_id,previous_job_id,e.id,memory_id,a.id,result.choice,result.model,result.confidence,proof,result.elapsed_ms,at);
      const demoted=['session_context','noise'].includes(result.choice);
      if(demoted)this.store.run('INSERT INTO memory_admission_demotions VALUES (?,?,?,?,?)',memory_id,review_id,reason,proof,at);
      return{review_id,memory_id,decision:result.choice,model:result.model,confidence:result.confidence,demoted,proof_sha256:proof,recorded_at:at};
    });
  }
  auditPrevious(e:any, readable:string[], limit=5) {
    const sources = sourceConversation(this.store,e,readable);
    return this.store.all(
      "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1) AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.accepted_at<=? AND e.rowid<(SELECT rowid FROM memory_events WHERE id=?) AND e.role IN ('user','assistant','inter_agent') AND e.content IS NOT NULL AND e.status NOT IN ('forgotten','deleted','superseded') ORDER BY e.accepted_at DESC,e.rowid DESC LIMIT ?",
      e.workspace_id,e.agent_id,e.thread_id,e.accepted_at,e.id,limit,
    ).filter(x=>sources.local(x)&&this.visibleEvent(x,e.agent_id,readable)).reverse();
  }
  canonicalEntity(workspace:string,scope:string,entity:string,recorded_at=now(),path:string[]=[],local?: (e:any)=>boolean):string {
    return canonicalIdentity(this.store,workspace,scope,entity,recorded_at,path,local);
  }
  literalEntity(workspace:string,label:string) {
    const existing=this.store.one("SELECT id FROM memory_entities WHERE workspace_id=? AND canonical=?",workspace,label);
    if (existing) return {id:existing.id,label};
    const key=id("entity");
    this.store.run("INSERT INTO memory_entities VALUES (?,?,?)",key,workspace,label);
    return {id:key,label};
  }
  entity(
    workspace: string,
    label: string,
    aliases: { canonical: string; aliases: string[] }[] = [],
    scopes: string[] = [],
    source?:string,
    conversation?: SourceConversation,
  ) {
    let canonicalName = label;
    const found = aliases.find(
      (x) =>
        normalize(x.canonical) === normalize(label) ||
        x.aliases.some((a) => normalize(a) === normalize(label)),
    );
    if (found) canonicalName = found.canonical;
    // Scope is an identity fence, not merely a visibility filter. Never consult
    // the old workspace-global alias registry (retained for custody only).
    if (scopes.length !== 1) fail(503,'entity_scope_required','Entity resolution needs exactly one target scope',true);
    const scope = scopes[0];
    // A scoped alias may originate in a different conversation with an
    // unverified speaker. Require a live source within this audience.
    const matches = this.store.all(`SELECT p.entity_id,n.canonical,x.workspace_id,x.agent_id,x.thread_id,x.author_id,x.role,x.operation,
        x.id,x.status,x.accepted_at,x.metadata_json,x.causal_json,x.roots_json,${sourcePreview("x")}
      FROM memory_alias_sources p JOIN memory_entities n ON n.id=p.entity_id
      JOIN memory_events x ON x.id=p.event_pk JOIN memory_heads h ON h.event_pk=x.id
      WHERE p.workspace_id=? AND p.scope=? AND p.alias=? AND x.status NOT IN ('forgotten','deleted','superseded')
      ORDER BY p.entity_id,p.event_pk LIMIT 32`,workspace,scope,normalize(canonicalName));
    const bindings = new Set<string>();
    const seen=new Set<string>();
    for (const row of matches) {
      if (seen.has(row.entity_id) || (conversation && !conversation.local(row))) continue;
      seen.add(row.entity_id);
      if (aliasProof(this.store,workspace,scope,row.entity_id,normalize(canonicalName),normalize(row.canonical),now(),conversation?.local))
        bindings.add(row.entity_id);
    }
    const entity_id = bindings.size===1 ? [...bindings][0] : this.literalEntity(workspace,canonicalName).id;
    for (const alias of [label, canonicalName, ...(found?.aliases ?? [])]) {
      this.store.run('INSERT OR IGNORE INTO memory_scoped_aliases VALUES (?,?,?,?)',workspace,scope,normalize(alias),entity_id);
      if(source)this.store.run('INSERT OR IGNORE INTO memory_alias_sources VALUES (?,?,?,?,?)',workspace,scope,normalize(alias),entity_id,source);
    }
    const resolved=this.canonicalEntity(workspace,scope,entity_id,now(),[],conversation?.local);
    const canonicalLabel=this.store.one('SELECT canonical FROM memory_entities WHERE id=?',resolved).canonical;
    // Even an old alias cannot make an ordinary person the conversation role.
    if (reservedRole(canonicalLabel))
      fail(503,"invalid_identity","A speaker role cannot name an entity",true);
    return {id:resolved,label:canonicalLabel};
  }
  support(m: any, recorded_at = now()) {
    return this.store
      .all(
        "SELECT s.roots_json,s.excerpt,e.event_id,j.id AS job_id,e.client_id,e.revision,e.agent_id,e.role,e.author_id,e.occurred_at,e.accepted_at FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk JOIN memory_jobs j ON j.event_pk=e.id WHERE s.memory_id=? AND e.accepted_at<=? ORDER BY s.event_pk,j.id",
        m.id,
        recorded_at,
      )
      .map(supportRow);
  }
  // An admission review applies to history, correction evidence and the
  // live projection alike. Earlier recorded snapshots remain inspectable.
  admitted(m: any, recorded_at: string, staged?: Evidence) {
    if (m.recorded_from > recorded_at) return false;
    const demoted = staged && !staged.hasDemotion ? null : this.store.one('SELECT d.recorded_at,d.reason_code FROM memory_admission_demotions d WHERE d.memory_id=? AND d.recorded_at<=?',m.id,recorded_at);
    if (demoted) {
      const contentExclusion = ['execution_content_owner_exclusion','automatic_notification_owner_exclusion'].includes(demoted.reason_code);
      const restorationRoles = contentExclusion && m.scope.startsWith('agent:') ? "('user','assistant','inter_agent')" : "('user')";
      const later = this.store.all(`SELECT e.role,e.author_id,e.content,e.metadata_json FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE s.memory_id=? AND e.role IN ${restorationRoles} AND e.accepted_at>? AND e.accepted_at<=?`,m.id,demoted.recorded_at,recorded_at);
      if (!later.some(source=>!automaticStatusNotification(source))) return false;
    }
    return true;
  }
  // Conflict edges are reciprocal. Resolve the two supported lifetimes
  // independently, without recursively expanding each other's conflicts.
  private liveEvidence(m: any, valid_at: string, recorded_at: string, staged?: Evidence,
      mode: "current" | "previous" | "rival" = "current") {
    if (!this.admitted(m, recorded_at, staged)) return null;
    const support = staged?.supports ?? this.support(m, recorded_at);
    if (!support.length) return null;
    const changes = staged && !staged.hasChange ? [] : activeChanges(this.store,m.id,recorded_at);
    let end = m.valid_to;
    for (const c of changes)
      if (
        c.type === "state_change" &&
        (!end || c.effective_at < end)
      )
        end = c.effective_at;
    if (mode === "previous") {
      // The predecessor must still be the supported representation just
      // before its exclusive end. An unknown start cannot prove a stage.
      if (!end || end > valid_at || end <= m.valid_from) return null;
      valid_at = new Date(Date.parse(end) - 1).toISOString();
    }
    if (m.valid_from > valid_at || (end && end <= valid_at)) return null;
    // Retiring a representation does not resolve its truth dispute.
    // A later private retelling cannot speak for an earlier witness.
    const representation=changes.filter(c=>['superseded','restored'].includes(c.type) &&
      (c.effective_at<=valid_at || !isCompanionPredicate(m.predicate)))
      .sort((a,b)=>a.recorded_at.localeCompare(b.recorded_at)||a.change_order-b.change_order).at(-1);
    if (changes.some((c) => ["correction", "retraction"].includes(c.type)) ||
        (mode !== "rival" && representation?.type==='superseded'))
      return null;
    const lineage = staged && !staged.hasLineage ? [] : this.store.all(
      "SELECT parent_id,parent_version FROM memory_lineage WHERE child_id=?",
      m.id,
    );
    // Derived material cannot outlive a changed/retracted parent or bypass its valid interval.
    for (const p of lineage) {
      const parent = this.store.one(
        "SELECT * FROM memories WHERE id=?",
        p.parent_id,
      );
      if (
        !parent ||
        parent.version !== p.parent_version ||
        !this.liveEvidence(parent, valid_at, recorded_at)
      )
        return null;
    }
    return { support, changes, end, lineage, valid_at };
  }
  effective(m: any, valid_at: string, recorded_at: string, local?: (e:any)=>boolean, staged?: Evidence,
      mode: "current" | "previous" = "current") {
    const live = this.liveEvidence(m, valid_at, recorded_at, staged, mode);
    if (!live) return null;
    const { support, end, lineage } = live;
    const episode = isCompanionPredicate(m.predicate);
    const contested = (c: any) => {
      if (c.effective_at > live.valid_at) return false;
      if (!c.replacement_id) return true;
      const rival = this.store.one("SELECT * FROM memories WHERE id=? AND workspace_id=? AND scope=?",
        c.replacement_id, m.workspace_id, m.scope);
      if (!rival || isCompanionPredicate(rival.predicate) !== episode ||
          !this.liveEvidence(rival, live.valid_at, recorded_at, undefined, "rival")) return false;
      if (!local) return true;
      const witnesses = this.store.all(`SELECT ${originColumns},s.roots_json,e.occurred_at,e.companion_curation
        FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk
        WHERE s.memory_id=? AND e.accepted_at<=?`, rival.id, recorded_at);
      if (episode) return witnesses.some(s =>
        s.occurred_at <= live.valid_at && s.status === "processed" && s.companion_curation === 1 && local(s));
      return witnesses.every(local);
    };
    // Full factual recall includes change IDs, so filter each conflict.
    // The private episode reader needs only the first live disagreement.
    const changes = episode ? live.changes : live.changes.filter(c => c.type !== "conflict" || contested(c));
    const subject_id = (staged && !staged.hasSubjectAlias) || episode || isGuestSubject(m.subject)
      ? m.subject_id : this.canonicalEntity(m.workspace_id, m.scope, m.subject_id, recorded_at,[],local);
    const subject = subject_id === m.subject_id ? m.subject : this.store.one('SELECT canonical FROM memory_entities WHERE id=?', subject_id)?.canonical ?? m.subject;
    const target = staged ? staged.target : this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?', m.id);
    const target_id = !target?.entity_id ? null : staged && !staged.hasTargetAlias ? target.entity_id
      : this.canonicalEntity(m.workspace_id, m.scope, target.entity_id, recorded_at,[],local);
    const object = target_id && target_id !== target.entity_id ? this.store.one('SELECT canonical FROM memory_entities WHERE id=?', target_id)?.canonical ?? m.object : m.object;
    return {
      ...m,
      subject_id,
      subject,
      object,
      valid_to: end,
      ...(changes.some(c=>c.type==='start_unknown')?{historical_start_unknown:true}:{}),
      changes: changes.map((c) => ({
        type: c.type,
        effective_at: c.effective_at,
        replacement_id: c.replacement_id,
      })),
      conflict: changes.some(c => c.type === "conflict" && (!episode || contested(c))),
      lineage,
      supports: support,
      evidence_roots: [...new Set(support.flatMap((s) => s.evidence_root_ids))],
    };
  }
  communicationSupport(m: any) {
    const supports = this.support(m).filter((support: any) => communicationRole(support.role));
    if (!supports.length) return [];
    const key = (s:any) => JSON.stringify([s.client_id,s.event_id,s.revision]);
    const genuine = new Map(this.store.all(
      'SELECT e.client_id,e.event_id,e.revision,e.thread_id,e.role,e.author_id,e.content,e.metadata_json FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE s.memory_id=?',
      m.id,
    ).filter(source=>!automaticStatusNotification(source)).map(source=>[key(source),source.thread_id]));
    const current = supports.filter(s=>genuine.has(key(s)));
    // Thread identities are internal reconciliation metadata only.
    return isCompanionPredicate(m.predicate) ? current.map(s=>({...s,thread_id:genuine.get(key(s))})) : current;
  }
  entityInfo(m:any, valid_at=now(), recorded_at=now(), typeCache?:Map<string,string[]>, targetCache?:Map<string,any>,visible?: (m:any)=>boolean):MemoryEntityInfo {
    if(targetCache&&!targetCache.has(m.id))targetCache.set(m.id,this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?',m.id));
    const target=targetCache?targetCache.get(m.id):this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?',m.id);
    const types=(entity:string|undefined)=>{
      if(!entity)return [];
      const key=canonical([m.workspace_id,m.scope,entity,valid_at,recorded_at]);
      if(typeCache?.has(key))return typeCache.get(key)!;
      const result=this.store.all("SELECT * FROM memories WHERE workspace_id=? AND scope=? AND subject_id=? AND predicate IN ('is_a','instance_of','entity_type','has_type','type') LIMIT 24",m.workspace_id,m.scope,entity).filter(row=>(!visible||visible(row))&&this.effective(row,valid_at,recorded_at)).map(row=>row.object);
      typeCache?.set(key,result);return result;
    };
    return memoryEntityInfo(m,types(m.subject_id),types(target?.entity_id),Boolean(target?.entity_id));
  }
  candidateEntityMetadata(m:any,context?:SourceConversation) {
    const target=this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?',m.id);
    const info=this.entityInfo(m,undefined,undefined,undefined,undefined,context?.visible);
    return {subject_entity_id:m.subject_id,object_entity:target?Boolean(target.entity_id):undefined,object_entity_id:target?.entity_id??null,
      subject_types:info.subjectTypes,object_types:info.objectTypes,relationship_topics:info.topics};
  }
  candidates(workspace: string, scopes: string[], query: string, count = Math.min(12, positiveSetting("CURATION_CANDIDATE_LIMIT", 8)), rank?: (row:any)=>number, context?: SourceConversation) {
    return indexedCandidates(this.store, workspace, scopes, query, undefined, undefined,
      Math.max(24,count*2),context?.companionCuration ? [] : companionPredicates, "", context?.audience)
      .filter(m=>(!context || context.visible(m)) && (!isCompanionPredicate(m.predicate) ||
        context?.companionCuration && companionPredicates.includes(m.predicate)))
      .sort((a,b) => (rank ? rank(b)-rank(a) : relevance(query, `${b.subject} ${b.predicate} ${b.object}`) - relevance(query, `${a.subject} ${a.predicate} ${a.object}`)) || b.recorded_from.localeCompare(a.recorded_from))
      .map(m => ({ id: m.id, scope: m.scope, kind: m.kind, subject: m.subject,
        predicate: m.predicate, object: m.object, version: m.version,
        valid_from: m.valid_from, valid_to: m.valid_to, derived: m.derived,
        ...this.candidateEntityMetadata(m,context),
        supports: this.communicationSupport(m),
        changes: activeChanges(this.store,m.id).map(({type,effective_at,replacement_id})=>({type,effective_at,replacement_id})),
        lineage: this.store.all("SELECT parent_id,parent_version FROM memory_lineage WHERE child_id=?", m.id),
      }))
      .filter(candidate => candidate.supports.length > 0)
      .slice(0, Math.min(24,count));
  }
  async recall(a: Actor, b: any) {
    const started = performance.now();
    let scopes = this.authorize(a, b.agent_id);
    const message = redact(typeof b.query === "string" && b.query.length <= 16_000
      ? b.query : fail(400, "invalid_request", "query must be text up to 16000 characters"));
    const thread_id = text(b.thread_id, "thread_id", 512);
    // Concise default; explicit larger budgets remain supported. Relevance,
    // not allocation size, determines the indexed candidate pool.
    const requested = integer(b.token_budget, "token_budget", 0, 100_000, 1200);
    const budget = requested;
    const valid_at = timestamp(b.valid_at ?? now(), "valid_at");
    const recorded_at = timestamp(b.recorded_at ?? now(), "recorded_at");
    if (!Array.isArray(b.recent_context ?? []) || (b.recent_context ?? []).length > 32)
      fail(400, "invalid_request", "recent_context must have at most 32 messages");
    if (b.session_start != null && typeof b.session_start !== "boolean")
      fail(400, "invalid_request", "session_start must be boolean");
    const sessionStart = b.session_start === true;
    if (b.companion !== undefined && typeof b.companion !== "boolean")
      fail(400, "invalid_request", "companion must be boolean");
    const withCompanion = b.companion === true;
    if (b.companion_details!==undefined && (typeof b.companion_details!=="boolean" || (b.companion_details && !withCompanion)))
      fail(400,"invalid_request","companion_details requires active companion cues and a boolean value");
    if (b.reply_style!==undefined && (!withCompanion || !isAtlasReplyStyle(b.reply_style)))
      fail(400,"invalid_request","reply_style requires active companion cues and a supported value");
    if (b.conversation_scope !== undefined && !["thread","agent"].includes(b.conversation_scope))
      fail(400, "invalid_request", "conversation_scope must be thread or agent");
    if (b.unverified_speaker !== undefined && typeof b.unverified_speaker !== "boolean")
      fail(400, "invalid_request", "unverified_speaker must be boolean");
    if (b.withhold_history !== undefined && typeof b.withhold_history !== "boolean")
      fail(400, "invalid_request", "withhold_history must be boolean");
    if (b.unverified_speaker && b.conversation_scope!=="thread")
      fail(400, "conversation_scope_changed", "Unverified speakers require thread-scoped companion recall");
    // Turning off the response cues on a protected client cannot expand
    // its audience. Existing ordinary requests omit both options.
    const scopedSpeaker = withCompanion || b.unverified_speaker!==undefined;
    const embeddingWait = b.embedding_wait_ms === undefined
      ? (withCompanion ? 75 : undefined)
      : integer(b.embedding_wait_ms, "embedding_wait_ms", 0, 3000);
    if(b.response_format!=null&&!["full","native-v1"].includes(b.response_format))
      fail(400,"invalid_request","response_format must be full or native-v1");
    // Only ambiguous followups use bounded caller context for query resolution;
    // this is not evidence and never pulls a pending transcript into recall.
    for (const x of b.recent_context ?? []) {
      text(x.role, "role", 32); text(x.content, "content", 16_000);
    }
    const immediate=(b.recent_context??[]).slice(-2);
    const speakers=scopedSpeaker ? immediate.filter((x:any)=>
      x.role==="user" && !automaticStatusNotification(x)) : [];
    const lastUser=speakers.findLast((x:any)=>x.content.length<=600);
    // The token budget limits packed text. Even a zero-token read can
    // return activity timestamps and counts, so still check restrictions.
    const locationOnly=scopedSpeaker && b.reply_style===undefined
      ? locationWithoutCommentary(message) : undefined;
    const priorLimit=(scopedSpeaker
      ? personalRestriction(locationOnly?.question??message,speakers.at(-1)?.content,speakers.map((x:any)=>x.content)) : undefined)
      ?? (b.withhold_history || scopedSpeaker && uncertainSpeaker(immediate,message,b.agent_id) ? "public" : undefined);
    // A possible assignment or change of speaker can only narrow history.
    // A direct support choice below already withholds it and needs no lookup.
    const preceding=scopedSpeaker && !priorLimit && b.unverified_speaker===false
      ? priorExchange(immediate,b.agent_id) : undefined;
    const restriction=priorLimit ?? (preceding?.active ? "public" : undefined);
    // The original message governs audience, safety and framing. Only a
    // separate plain question can still request ordinary facts on this turn.
    const framed=scopedSpeaker && !restriction && framedQuestion(message);
    const beside=scopedSpeaker && !restriction && !framed ? factBesideReview(message,b.agent_id) : undefined;
    const factOnly=!!beside && !needsSpace(readTurn(message));
    const query=factOnly ? beside : message;
    let stagedPrior:boolean|undefined,plainPrior:boolean|undefined;
    const stagedTurn=(x:any,description=x.content)=>["user","assistant"].includes(x.role) &&
      !automaticStatusNotification(x) &&
      (x.content.length>600 || stagedDescription(description) || impersonalTurn(x.content,true));
    const stagedContext=()=>stagedPrior??=immediate.some((x:any)=>stagedTurn(x));
    const ordinaryPrior=()=>plainPrior??=(!stagedContext() && immediate.every((x:any)=>["user","assistant"].includes(x.role) &&
      !automaticStatusNotification(x) && ordinaryBeforeReply(x.content,b.agent_id)));
    let completedPrior:ReturnType<NonNullable<typeof preceding>["completed"]>|undefined;
    const dialogue=()=>completedPrior??=(!!preceding && !preceding.active && !stagedContext() && preceding.completed());
    const answered=()=>dialogue()==="conversation";
    const canSeparate=withCompanion && budget && !factOnly && !restriction && !sessionStart && !b.reply_style &&
      b.unverified_speaker===false && b.companion_details===true;
    const exact=canSeparate ? viewAndAccount(query,b.agent_id) : undefined;
    const named=withCompanion && budget && !exact ? namedReason(query,b.agent_id) : undefined;
    // A plain request for a remembered opinion can include a separate
    // invitation to revisit the speaker's own story. Respect a refused
    // source check and any rehearsal in the preceding messages.
    const contrast=canSeparate && !exact && named!==null
      ? opinionTarget(b) ?? contrastReason(query,b.agent_id,b.conversation_scope==="thread" ? undefined : immediate) : undefined;
    const candidate=canSeparate && !exact && !contrast && named===undefined ? revisit(query,b.agent_id) : undefined;
    const visit=candidate && !stagedContext() ? candidate : undefined;
    const pair=exact ?? visit;
    const forward=contrast ?? (canSeparate && !pair && named===undefined
      ? assignedView(query,b.agent_id) ?? reconsider(query,b.agent_id,immediate) : undefined);
    // A final plural noun can name the very proposal under discussion.
    // Only a verified, complete, direct question can have supplied that
    // title. Keep checking the rest of the message and any other turn.
    const comparingRehearsals=contrast?.compareStatements && contrast.messages===1 &&
      /^(?:[\p{L}-]+ ){0,3}rehearsals$/u.test(contrast.topic) && immediate.at(-1)?.role==="user";
    const stagedReason=()=>comparingRehearsals
      ? immediate.some((x:any,i:number)=>stagedTurn(x,i===immediate.length-1
        ? x.content.replace(/\brehearsals(?=\s*\?\s*$)/i,"") : x.content))
      : stagedContext();
    const reasonRequest=pair ? pair.reason : forward===undefined ? named : stagedReason() ? null : forward;
    // A request to chat or hear a joke needs no personal lookup. Check
    // this before embedding or styling even on protected reads without cues.
    const listen=scopedSpeaker && listenAtPause(query,b.agent_id);
    const pause=scopedSpeaker ? pauseRequest(query,b.agent_id,immediate) : undefined;
    const exchange=scopedSpeaker && !sessionStart ? immediateExchange(query,b.agent_id) : undefined;
    const reading = withCompanion && budget && query.trim() ? responseTurn(query,!!reasonRequest,b.agent_id) : null;
    const immediateTurn=listen && reading?.intent==="parting" ? {...reading,intent:"listen" as const}
      : exchange && reading && !reading.cues.length && (reading.intent==="ordinary" || reading.intent==="connect")
      ? exchange : reading;
    const {observed,elsewhere}=immediateTurn ? addressedReply(query,b.agent_id,immediateTurn) : {observed:null,elsewhere:false};
    // "Ideas" can answer a support offer. Keep the exchange local to this
    // reply and leave stored facts, preferences and activity times private.
    // In "the second one, thanks" the ordinal can look like a name.
    // Let the full offer and answer resolve that ambiguity for this
    // history-free cue only. Keep the address check for every lookup.
    const courtesy=immediateTurn?.cues.length===1 && immediateTurn.cues[0]==="gratitude";
    const choice=scopedSpeaker && !priorLimit && !sessionStart && (!elsewhere || courtesy) && !reasonRequest && !b.reply_style
      ? supportChoice(query,observed,b.recent_context??[],b.agent_id) : undefined;
    // Keep a possible continuation out of search, including on a
    // protected lookup with cues disabled. Only a current, private owner
    // exchange can guide the reply. Check for a handoff before delivery.
    const drivingReminder=b.unverified_speaker===false && b.conversation_scope!=="thread" &&
      !restriction && !sessionStart && !b.reply_style && !b.valid_at && !b.recorded_at && !elsewhere &&
      !framed && !factOnly && !reasonRequest && (!observed || ["ordinary","connect"].includes(observed.intent)) &&
      drivingFollowup(message,b.recent_context??[]) && immediate.every((item:any)=>!automaticStatusNotification(item));
    // A request for personal approval is answered solely on its own terms.
    const approval=scopedSpeaker && !restriction && !elsewhere && choiceConcern(query,b.agent_id);
    const difficulty=observed ? observed.comfort==="harm" || observed.comfort==="friendship"
      : scopedSpeaker && currentDifficulty(query,b.agent_id);
    const opening=scopedSpeaker && !elsewhere && !framed && !factOnly && !reasonRequest
      ? confidenceOpening(query,b.agent_id) : undefined;
    // A question about how to respond calls for a prior request. If
    // ineligible, keep a related personal story from standing in for it.
    const asksSupport=scopedSpeaker && !restriction ? supportQuestion(query) : undefined;
    const supportQuery=asksSupport && canSeparate && observed?.intent==="ordinary" && !observed.direct &&
      !elsewhere && !framed && b.conversation_scope!=="thread" && (ordinaryPrior() || answered()) ? asksSupport : undefined;
    const support=observed && !sessionStart && !restriction && !elsewhere && !framed && !reasonRequest && !b.reply_style
      ? presentSupport(query,observed,b.agent_id) : undefined;
    const draft=scopedSpeaker && !framed && !factOnly && draftLimit(query,b.agent_id);
    let limitContext=restriction ?? (draft || listen || pause!==undefined || choice || drivingReminder || framed || exchange || approval || difficulty || opening==="secret" || support==="immediate" ||
      asksSupport && !supportQuery || scopedSpeaker && standaloneQuestion(message) ? "limited" : undefined);
    const description=observed && !elsewhere && !needsSpace(observed) ? descriptionQuestion(query,b.agent_id) : undefined;
    const portrait=description==="principles" ? undefined : description;
    const adaptation=observed && !needsSpace(observed) && !limitContext && !b.reply_style &&
      b.companion_details===true && b.unverified_speaker===false
      ? adaptationQuestion(query,b.agent_id) : undefined;
    // A personal review needs only the evidence for that question.
    // When the speaker, scope or style rules it out, do not substitute a
    // fact, mood or activity from an unrelated conversation.
    const reviewRequest=scopedSpeaker && !framed && !factOnly ? reviewQuestion(query,b.agent_id) : undefined;
    // A present-tense request for reassurance can stand on its own.
    // A private comparison is optional even when the user says "still".
    const presentConcern=typeof reviewRequest==="object" && reviewRequest?.about==="assistant" &&
      reviewRequest.request.ongoing && observed?.intent==="care";
    const work=presentConcern && !canSeparate ? undefined : reviewRequest;
    const uncertainWork=!!(work || factOnly) && !ordinaryPrior() && !(work && !factOnly && answered());
    // A question about an earlier reaction to how the person acted
    // can resemble a request for the rationale of a policy position.
    const conduct=typeof work==="object" && work?.about==="assistant" && work.request.subject &&
      ["words","actions","treatment"].includes(work.request.subject.scope) && named?.period==="previous" && named===reasonRequest;
    // "I wonder whether…" names curiosity as part of a complete
    // retrospective invitation. No other cue can authorize a lookup.
    const wondering=typeof work==="object" && work?.about==="assistant" && work.request.indirect &&
      observed?.intent==="connect" && observed.direct && observed.cues.length===1 && observed.cues[0]==="curiosity";
    const collaboration=canSeparate && !uncertainWork && observed && !limitContext && !adaptation && !elsewhere && (!reasonRequest || conduct) &&
      (!observed.cues.length || wondering) && !needsSpace(observed) && observed.intent!=="listen" && b.conversation_scope!=="thread"
      ? work ?? undefined : undefined;
    // This separate question could reach the embedding service before
    // the usual post-await audience check. Respect a known handoff now.
    const skipWork=work!==undefined && !collaboration || factOnly && (uncertainWork || b.reply_style==="listen" ||
      b.unverified_speaker===false && hasGuest(this.store,a.workspace_id,b.agent_id,thread_id));
    if (skipWork) limitContext??="limited";
    const bond=collaboration ?? (observed && !elsewhere && !reasonRequest && !observed.cues.length &&
      ["ordinary","connect","advice","opinion"].includes(observed.intent) ? relationshipQuestion(query,b.agent_id) : undefined);
    const dates=observed && !elsewhere && !limitContext && !adaptation && !b.reply_style &&
      b.companion_details===true && b.unverified_speaker===false && ["ordinary","connect"].includes(observed.intent)
      ? asksForDates(query,b.agent_id) : undefined;
    const latest=b.recent_context?.at(-1);
    const apparent=observed?.intent==="ordinary" && !observed.cues.length && !elsewhere && !limitContext
      ? apparentFeeling(query,b.agent_id,!sessionStart && !b.reply_style && latest && latest===lastUser
        ? redact(latest.content) : undefined) : undefined;
    const feeling=observed && !needsSpace(observed) && !b.reply_style && !limitContext && !adaptation
      ? apparent?.feeling ?? feelingQuestion(query,b.agent_id) : undefined;
    let preference = observed && !collaboration ? replyPreference(query,observed,b.reply_style) : undefined;
    let turn = observed && narrowedTurn(observed,preference);
    // Their present limits stand on their own. Do not answer a withdrawal
    // of affection by bringing up earlier declarations, even on a fresh read.
    let relationshipReport=false;
    if (scopedSpeaker && !elsewhere && !framed && !bond && !opening && !feeling && !reasonRequest &&
        (!turn || ["ordinary","connect"].includes(turn.intent) &&
          turn.cues.every(c=>c==="trust" || c==="affection"))) {
      const limits=reservations(query,b.agent_id);
      if (limits.length) {
        // A host veto, shared audience or other restriction always wins.
        relationshipReport=!limitContext && withCompanion && b.unverified_speaker===false &&
          !sessionStart && !b.reply_style && !immediate.length && !b.valid_at && !b.recorded_at &&
          query===b.query && limits.length===1 && standaloneReservation(query)===limits[0];
        limitContext??="limited";
        if (turn && !stagedContext() && preference?.style!=="task" && preference?.style!=="listen") {
          preference=undefined;
          turn={intent:"connect",direct:true,cues:[...turn.cues,...limits]};
        }
      }
    }
    if (adaptation || feeling || bond && !preference || dates || portrait && !preference && !limitContext) turn={intent:"connect",direct:true,cues:[]};
    if (apparent?.concern && !preference) turn={cues:[],intent:"care",direct:true};
    let currentRequest:CompanionRead["currentRequest"];
    if (draft==="task" && turn && restriction!=="boundary" && !b.reply_style && !elsewhere &&
        (turn.intent==="ordinary" || turn.intent==="connect")) {
      turn={intent:"ordinary",direct:true,cues:[]};
    } else if (draft==="draft" && turn && !b.reply_style && !elsewhere && !turn.caution && !turn.fresh_start && !stagedContext() &&
        ["ordinary","connect","control"].includes(turn.intent)) {
      turn={intent:"control",cues:["boundary"],direct:true};
      currentRequest="draft";
    } else if (turn && limitContext==="boundary" && turn.intent!=="distress") {
      const reply=historyReply(query,b.agent_id,immediate);
      preference=undefined;
      if (reply?.priority) turn=reply.priority;
      else if (!reply || turn.intent!=="parting") turn={intent:"control",cues:["boundary"],direct:true};
      if (turn.intent==="control" && reply?.request && !elsewhere && !b.reply_style)
        currentRequest=reply.request;
    }
    let quiet = turn !== null && needsSpace(turn);
    // An ending, a boundary or an urgent disclosure needs no previous
    // activity timestamps. Protect these even on a zero-budget read and
    // when this caller has disabled companion cues for the reply.
    if (quiet || !turn && scopedSpeaker && needsSpace(readTurn(query))) limitContext??="limited";
    const moment = turn && !quiet && !limitContext && !collaboration ? momentQuestion(query) : null;
    const checkable=turn && !quiet && !limitContext && !moment && turn.intent!=="listen";
    // "What evidence would change your view?" proposes a future test.
    // A full invitation to explain a judgment about our work asks
    // for the reported actions, even if it ends with “on what basis?”.
    const source = checkable && !collaboration && forward===undefined ? sourceCheck(query,
      latest?.role==="assistant" && latest.content.length<=600 && !automaticStatusNotification(latest)
        ? {role:latest.role,content:redact(latest.content)} : undefined) : undefined;
    // A prior reply is neither a user account nor a fact about the topic.
    const replyCheck=checkable && !source && turn?.intent!=="opinion" &&
      !(typeof collaboration==="object" && collaboration.about==="assistant") ? assistantStatement(query,b.agent_id) : undefined;
    if (replyCheck?.hint && (!canSeparate || b.valid_at || b.recorded_at || elsewhere || turn?.intent!=="ordinary" ||
        !ordinaryPrior() && !answered())) replyCheck.hint="";
    const check=source ?? replyCheck;
    const limit=scopedSpeaker && budget && !limitContext && !quiet && check===undefined && !moment ? limitInquiry(query) : undefined;
    // A bare question may be the next line of an exercise, or may
    // follow a shared-screen warning. Clipped turns cannot rule that out.
    const holdDates=dates && (b.recent_context??[]).slice(-2).some((x:any)=>
      x.role==="user" && !automaticStatusNotification(x) &&
      (x.content.length>600 || personalRestriction(x.content) || impersonalTurn(x.content,true)));
    const checkIn=turn?.intent==="connect" && connectionQuestion(query)==="check_in";
    // A general question about the relationship already permits the
    // ordinary emotional state. A host style can silence its reflection.
    // A narrower incident or closeness lookup also needs a free reply.
    const specificBond=!!bond && bond!=="standing";
    const staged=skipWork || framed || !!opening && !ordinaryPrior() || pause===null || bond===null || specificBond && !!b.reply_style || forward!==undefined && !reasonRequest && turn && !turn.cues.length &&
      ["ordinary","opinion","connect"].includes(turn.intent) ||
      (difficulty || currentRequest || pause) && immediate.some((x:any)=>["user","assistant"].includes(x.role) && !automaticStatusNotification(x) &&
        x.content.length<=600 && (stagedDescription(x.content) || performedLine(x.content,query))) ||
      (description || adaptation || feeling || apparent || checkIn || bond || pause) && stagedContext();
    if (staged) currentRequest=undefined;
    // Leave scripted lines to the host. A fallback greeting or a generic
    // mood report would also interfere with the exercise.
    if (staged && turn && !quiet && !moment && !check) {
      limitContext??="limited";
      // An independent disclosure can accompany a quoted question.
      if (!preference && (!framed || !turn.cues.length) &&
          (!skipWork || !turn.cues.length && turn.intent!=="listen")) turn={intent:"ordinary",direct:true,cues:[]};
    }
    // A complete "if I disagree" question can have no factual clauses.
    // Honor a narrower host request even when replyPreference skipped it.
    if (pause && !staged && !elsewhere && turn?.intent==="ordinary" && !preference &&
        (b.reply_style==="task" || b.reply_style==="listen")) preference={style:b.reply_style,source:"host"};
    // Preserve a request for safety, a task, a goodbye or a hard stop.
    if (pause && turn && !staged && !quiet && !elsewhere && turn.intent!=="listen" &&
        (!preference || !["listen","task"].includes(preference.style))) {
      preference=undefined;
      turn={intent:"control",cues:[],direct:true};
      currentRequest=pause;
      quiet=true;
    }
    // Recognize questions about forms of address even when history is withheld.
    // A missing label calls for neither a profile search nor personal advice.
    const label=scopedSpeaker && budget && !quiet && !moment && check===undefined && limit===undefined &&
      (!turn || !turn.cues.length && ["ordinary","connect","advice","opinion"].includes(turn.intent))
      ? assistantLabel(query,b.agent_id) : undefined;
    if (label!==undefined && turn && !preference) turn={intent:"ordinary",direct:true,cues:[]};
    const restrictedContext = !!(label!==undefined || description===null || apparent===null || staged || holdDates || replyCheck!==undefined || elsewhere || (reasonRequest===null && !check) || limit!==undefined || limitContext);
    const impersonal = restrictedContext || scopedSpeaker && !quiet && !moment && !check &&
      impersonalTurn(query,b.companion_details===true && b.unverified_speaker===false && !["listen","task"].includes(preference?.style??""));
    const origin = !restrictedContext && impersonal && directOrigin(query,b.recent_context) && originRelation(query);
    // Only this assistant's own attributed statement can answer a direct
    // question about its reason. Skip unrelated facts and query expansion.
    const independent=pair && turn && !check && !impersonal && !moment && !preference && !locationOnly &&
      !dates && !adaptation && !feeling && !portrait && !turn.comfort && !turn.practical_help &&
      (turn.intent==="opinion" || turn.intent==="ordinary") ? pair : undefined;
    if (independent && turn) turn={...turn,intent:"opinion"};
    const reason:CompanionRead["reason"]=turn?.intent==="opinion" && !check && !impersonal && reasonRequest ? reasonRequest : undefined;
    // Only the complete, immediately preceding user turn may resolve a
    // reported speaker. A filtered or oversized turn cannot expose an older one.
    const speech=turn?.intent==="ordinary" && !impersonal && !moment && !check
      ? reportedWords(query,b.agent_id,latest && latest===lastUser && b.recent_context.length===1 ? redact(latest.content) : undefined)
      : undefined;
    const reported=speech===undefined && canSeparate && !immediate.length && !impersonal &&
      !check && !moment && turn?.intent==="ordinary" && !turn.direct && !preference
      ? photoQuestion(query,b.agent_id)
      : speech && (b.reply_style || sessionStart && speech.followup) ? null : speech;
    const factual=turn && !bond && !check && !moment && !impersonal && !quiet && !feeling && !apparent && !portrait
      ? independent?.account ?? companionFactQuery(query,turn,b.agent_id) : undefined;
    const selfQuestion=factual==="";
    const compareTopic=reason?.attribution==="compare" ? reason.topic : undefined;
    // A personal opening can affect how to listen. It cannot request
    // a fact, authorize a story or supply evidence of trust or a breach.
    const listening=opening && !staged && !b.reply_style && !check && !moment && !preference &&
      turn?.intent==="ordinary" && !turn.cues.length ? opening : undefined;
    if (listening) turn={intent:"listen",direct:true,cues:[]};
    const resume=scopedSpeaker && !factOnly && !moment && !quiet && !check && !locationOnly && !restriction && !framed
      ? resuming(query,b.agent_id) ?? (canSeparate && !elsewhere && !impersonal && !preference &&
        immediate.length===2 && b.recent_context.length===2 && !stagedContext() &&
        immediate.every((x:any)=>!automaticStatusNotification(x)) &&
        turn?.intent==="ordinary" && !turn.cues.length
        ? clarifiedProject(query,b.agent_id,immediate) : undefined) : undefined;
    // A direct invitation to ask about a recent occasion has a narrow
    // evidence window. Never substitute a general story or a profile.
    const occasion=scopedSpeaker && !resume && !factOnly && !moment && !quiet && !check && !locationOnly &&
      !restriction && !framed && !independent && !reason && !bond && !supportQuery &&
      (!turn || turn.intent==="ordinary" || turn.intent==="connect") ? occasionRequest(query,b.agent_id) : undefined;
    if ((resume || occasion) && turn && !preference && (turn.intent==="connect" || turn.intent==="ordinary"))
      turn={intent:"ordinary",cues:[],direct:true};
    const focusedRequest=!!resume || !!occasion || !!opening || !!supportQuery || !!support || reason && !compareTopic && (!independent || !!visit) || portrait!==undefined || adaptation || feeling || apparent || bond || dates || turn?.comfort || selfQuestion || reported!==undefined;
    const focus = quiet || impersonal && !origin || moment || focusedRequest || check?.target==="agent_opinion" ? ""
      : origin ? query : recallFocus(check ? check.hint : locationOnly?.question??factual??query);
    const nearby = check || independent || compareTopic || focusedRequest || impersonal || quiet ||
      scopedSpeaker && immediate.length && namedRecipient(query) ? [] : (b.recent_context ?? []).filter((x:any) => ["user","assistant"].includes(x.role) && !automaticStatusNotification(x)).slice(-2);
    const recentCandidates = nearby
      .map((x:any) => recallFocus(maskedPreview(x.content,600,"tail")??""))
      .filter((s:string) => s && normalize(s) !== normalize(focus));
    // A direct report of danger and the reply can both contain sensitive
    // details. Replan without the pair only when a follow-up would use it
    // in search. A new question and prior privacy controls still stand.
    const planFor=(text:string,subject?:string)=>{
      const plan=analyzeRecallQuery(text,recentCandidates,subject);
      return scopedSpeaker && plan.context.length && nearby.some((x:any)=>x.role==="user" &&
        (x.omit_from_search===true || readTurn(x.content).intent==="distress"))
        ? analyzeRecallQuery(text,[],subject) : plan;
    };
    // A grant identifies a workspace owner, never the guest asking "where
    // do I live?". Guest self-reports use a private, thread-local role.
    const initialSelf = b.unverified_speaker ? guestSubject : scopes.find(scope => scope.startsWith('user:') || scope.startsWith('business:'))?.split(':')[1];
    const initialPlan = planFor(b.unverified_speaker ? guestQuestion(focus) : focus, initialSelf);
    const snippets = initialPlan.context;
    const searchQuery = [focus, ...snippets].join("\n");
    const processQuery = asksAboutRecallProcess(focus);
    let qvector: number[] | undefined, qmodel: string | undefined;
    let semantic_status = "not_requested", embedding_ms = 0, embedding_cache="not_requested";
    const thinSessionStart = sessionStart && !focusedRequest && continuityOnly(focus);
    const searchWithMeaning = focus && budget && !thinSessionStart && !origin;
    if (searchWithMeaning && embeddingWait === 0) semantic_status = "lexical_only";
    else if (searchWithMeaning) {
      const t = performance.now();
      try {
        const result = await this.queryEmbeddings.within(this.inference,[a.workspace_id,a.id,a.credential_id,b.agent_id,[...scopes].sort()],searchQuery,embeddingWait);
        embedding_cache=result.cache;
        qvector = result.vectors[0]; qmodel = result.model;
        semantic_status = qvector ? "available" : "disabled";
      } catch (e) { semantic_status = e instanceof ApiError ? e.code : "embedding_failed"; }
      embedding_ms = performance.now() - t;
    }
    // Style suggestions are ephemeral. Never fit on history, send another
    // request, classify an expanded query or override a direct cue.
    if (observed?.intent==="ordinary" && !observed.direct && !moment && !check && !impersonal &&
        !initialPlan.question && !initialPlan.relative && b.reply_style===undefined &&
        (!snippets.length ? query===(selfQuestion ? recallFocus(query) : searchQuery) :
          query===focus && dialogue())) {
      const vector=!snippets.length && !!qvector && qmodel===styleEncoder && setting("COMPANION_SEMANTIC_STYLE")==="true";
      const suggestion=vector ? semanticSuggestion(query,searchQuery,qmodel,qvector)
        : setting("COMPANION_LOCAL_STYLE")!=="false" ? localSuggestion(query) : undefined;
      if (suggestion && (!snippets.length ||
          ["mixed","celebrate","listen","care","comfort","reflect","steady"].includes(suggestion.style))) {
        preference=replyPreference(query,observed,suggestion.style,vector?"semantic":"local",suggestion.subject);
        turn=narrowedTurn(observed,preference);
        quiet=needsSpace(turn);
      }
    }
    scopes = this.authorize(a, b.agent_id);
    // Reusing a guest conversation cannot turn a verified owner into that
    // guest. Give the returning owner an empty history in the collided
    // conversation, even after deletion, with cues disabled or as of a past date.
    const visitor = () => b.unverified_speaker===true ? "guest"
      : scopedSpeaker && hasGuest(this.store,a.workspace_id,b.agent_id,thread_id)
        ? b.unverified_speaker===false ? "handoff" : "guest"
        : "owner";
    const speaker = visitor(), guest = speaker==="guest", handoff = speaker==="handoff";
    // An earlier impression may belong to the guest who just left.
    if (handoff && apparent?.followup) turn=observed;
    if (handoff && collaboration && turn?.intent==="connect") {
      limitContext??="limited";
      turn={intent:"ordinary",direct:true,cues:[]};
    }
    // The conversation can narrow to guest while awaiting an embedding.
    const self = guest ? guestSubject : initialSelf;
    const plan = self===initialSelf ? initialPlan : planFor(guestQuestion(focus),self);
    const expansionQuery = recallQueryExpansion(plan);
    const threadOnly = b.conversation_scope === "thread" || guest || handoff;
    const details=b.companion_details===true && b.unverified_speaker===false && !guest && !handoff && !limitContext && !selfQuestion && !factOnly;
    const recent=limitContext ? [] : (b.recent_context ?? []).slice(-2).map((x:any)=>
      ["user","assistant"].includes(x.role) && x.content.length<=600 && !automaticStatusNotification(x)
        ? redact(x.content) : "");
    // A recognized personal field already has an exact owner, value and
    // time selector. A looser association must not override its abstention.
    const inquiry=details && turn && !quiet && !impersonal && focus && !check && !plan.question && !plan.relative && !thinSessionStart &&
      turn.intent!=="listen" && !["listen","task"].includes(preference?.style??"")
      ? factQuestion(independent?.account??query,independent || compareTopic ? [] : recent,b.agent_id) : undefined;
    const introduction=details && !impersonal && !moment && !check && !preference && turn?.intent==="connect" &&
      portrait==="identity" && requestsIntroduction(query,b.agent_id);
    const field=limitContext ? undefined : introduction ? "name" : label;
    const request=details && turn?.intent==="ordinary" && budget && !sessionStart && !preference && !check &&
      !plan.relative && !plan.question && !plan.topics.length && !moment &&
      (!recent.length || recent.length===1 && latest===lastUser && latest.role==="user" && (!latest.author_id || latest.author_id==="alex")) &&
      !inquiry?.people && (inquiry?.meeting ? !!recent.length && !inquiry.meeting.pair && inquiry.meeting.field==="place" :
        !inquiry?.booking && !inquiry?.familiar && !inquiry?.introduction &&
        !inquiry?.routine && !inquiry?.preparation && !inquiry?.storage && inquiry?.schedule===undefined) &&
      !independent && !locationOnly && !impersonal && !b.reply_style && !field && !limit && !thinSessionStart &&
      !quiet && focus && !selfQuestion && !stagedContext() ? fieldRequest(query,recent[0]) : undefined;
    const subject=canSeparate && details && turn?.intent==="ordinary" && !threadOnly && !preference && !check &&
      !moment && !independent && !impersonal && !field && !limit && !quiet && !locationOnly && focus &&
      !plan.context.length && ordinaryPrior()
      ? subjectQuestion(query,b.agent_id) : undefined;
    const selectionStamp=field || limit || inquiry || plan.relative || request || subject ? this.store.readStamp() : undefined;
    const batch = new EvidenceBatch(this.store,a.workspace_id,scopes,recorded_at);
    const conversation = conversationRead(this.store,a.workspace_id,b.agent_id,thread_id,recorded_at,scopedSpeaker,threadOnly,guest,scopes.includes("user:alex"),batch);
    const audience: Audience | undefined = threadOnly ? { agent:b.agent_id, thread:thread_id, guest }
      : scopedSpeaker ? "owner" : undefined;
    const restricted = audienceFilter(this.store,a.workspace_id,audience);
    const properties = (scope: string, subjectId: string, limit: number) => this.store.all(
      `SELECT m.* FROM memories m INDEXED BY memory_subject_priority
       WHERE m.workspace_id=? AND m.scope=? AND m.subject_id=?${restricted.sql}
       ORDER BY m.importance DESC,m.id LIMIT ?`,a.workspace_id,scope,subjectId,...restricted.params,limit);
    const selectionStarted=performance.now();
    const candidateRows = new Map<string,any>();
    // Dedicated episodes inform the projection only. A keyword overlap must
    // not replay intimate passages or mistake a prior assistant view for fact.
    const targets = new Map<string,any>();
    const prime=(rows:any[])=>{
      const facts=rows.filter(row=>!isCompanionPredicate(row.predicate));
      batch.prime(facts,true);
      for(const row of facts) {
        const staged=batch.get(row.id);
        if(staged)targets.set(row.id,staged.target);
      }
      return facts;
    };
    const addCandidates=(rows:any[])=>{
      for(const row of prime(rows)) if(conversation.visible(row))candidateRows.set(row.id,row);
    };
    if (!handoff && !quiet && focus && budget && !thinSessionStart) {
      addCandidates(indexedCandidates(this.store, a.workspace_id, scopes, searchQuery, qvector, qmodel, 96, companionPredicates, expansionQuery, audience));
      // Broad self/domain questions intentionally materialize a bounded, varied
      // candidate set. Narrow questions never become broad because budget remains.
      if (['profile','domain'].includes(plan.mode)) {
        const selectedScopes = plan.mode !== "profile" ? scopes : scopes.filter(scope =>
          guest ? scope===own(b.agent_id) : !scope.startsWith("agent:"));
        const guestProfile = guest && plan.mode==="profile";
        for (const scope of selectedScopes) addCandidates(this.store.all(
          `SELECT m.* FROM memories m WHERE m.workspace_id=? AND m.scope=?${guestProfile ? " AND lower(m.subject)=?" : ""}${restricted.sql} ORDER BY m.importance DESC,m.recorded_from DESC,m.id LIMIT ?`,
          a.workspace_id,scope,...(guestProfile ? [guestSubject] : []),...restricted.params,plan.mode==='profile'?48:32,
        ));
      }
    }
    // Materialize bounded direct target properties for grounded entity slots.
    // All additions remain same-scope and pass effective/support checks below.
    // These caches live only in the synchronous read segment after embedding.
    // Key higher metadata by effective row identity, not just the memory ID.
    const infos=new Map<string,MemoryEntityInfo>(),types=new Map<string,string[]>();
    const info=(m:any)=>{const key=canonical([m.id,m.workspace_id,m.scope,m.subject_id,m.subject,m.predicate,m.object]);if(!infos.has(key))infos.set(key,this.entityInfo(m,valid_at,recorded_at,types,targets,conversation.visible));return infos.get(key)!;};
    const targetFor = (m: any) => {
      if (!targets.has(m.id)) targets.set(m.id, this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?', m.id));
      return targets.get(m.id);
    };
    const subjectKey = (m: any) => `${m.scope}\n${m.subject_id}`;
    const expandedTargets = new Set<string>();
    // A common field can fill the original top 96. A role found through
    // expansion still gets a chance to supply the requested property.
    const seeds = plan.relative?.identity || (!plan.relative && !plan.topics.length) ? [] : [...candidateRows.values()];
    for (const seed of plan.relative ? seeds : seeds.slice(0,96)) {
      if (expandedTargets.size >= 96) break;
      const binding = plan.relative && relativeEdge(plan.relative,seed);
      if (plan.relative ? !binding : !topicCompatible(plan,info(seed))) continue;
      const id = binding && binding !== "target" ? seed.subject_id : targetFor(seed)?.entity_id;
      if (!id) continue;
      const key = `${seed.scope}\n${id}`;
      if (expandedTargets.has(key)) continue;
      expandedTargets.add(key);
      addCandidates(properties(seed.scope,id,12));
    }
    const rows = [...candidateRows.values()];
    const focusedMatch=(m:any)=> {
      if(plan.relative)return false;
      if(plan.mode==='profile')return !metaNarrative(m) && (guest
        ? m.scope===own(b.agent_id) && isGuestSubject(m.subject) : !m.scope.startsWith("agent:"));
      if(plan.facets.includes('relationship'))return !metaNarrative(m)&&matchesRequestedFacet(m,plan,info(m));
      if(!plan.topics.length||metaNarrative(m))return false;
      const i=info(m);
      if(!topicCompatible(plan,i))return false;
      if(!plan.includeHistory&&plan.topics.includes('work')&&historicalPredicate(m.predicate))return false;
      if(plan.mode==='narrow')return matchesRequestedFacet(m,plan,i);
      return i.topics.some(t=>plan.topics.includes(t));
    };
    const contextAnchors=new Set<string>();
    // Resolve against the most recent mention first, using whole labels and
    // scope-qualified IDs. Literal objects cannot bind a conversational referent.
    for(const message of [...plan.context].reverse()) {
      const mentions=recallMentions(message);
      for(const row of rows) {
        const target=targetFor(row);
        for(const [entity,label] of [[row.subject_id,row.subject],[target?.entity_id,row.object]])
          if(entity&&label.length>=2&&mentions(label))contextAnchors.add(`${row.scope}\n${entity}`);
      }
      if(contextAnchors.size)break;
    }
    const contextGrounded=(m:any)=>contextAnchors.has(subjectKey(m))||contextAnchors.has(`${m.scope}\n${targetFor(m)?.entity_id}`);
    const proofEdges = new Map<string, { edge: any; binding: 'target' | 'legacy' | 'sibling' | 'inverse' }>();
    const canonicalTarget = (m: any) => {
      const id = targetFor(m)?.entity_id;
      return id && (threadOnly ? id : this.canonicalEntity(a.workspace_id, m.scope, id, recorded_at,[],scopedSpeaker?conversation.local:undefined));
    };
    const personal = personalRecallFocus(focus, plan, {
      info, self,
      contextSubject: m => contextAnchors.has(subjectKey(m)),
      target: canonicalTarget,
      dependsOn: (m, edge, binding = 'target') => proofEdges.set(m.id, { edge, binding }),
    });
    const relation = relationFocus(focus, m => contextAnchors.has(subjectKey(m)),
      (m, next) => proofEdges.set(m.id, { edge: next, binding: "sibling" }), plan.context,self);
    const semanticMin = Math.min(1, positiveSetting("RECALL_SEMANTIC_MIN_MILLI", 420) / 1000);
    const specific = specificRecallFocus(focus, plan, {
      self, semanticMin,
      contextSubject: m => contextAnchors.has(subjectKey(m)), target: canonicalTarget,
      dependsOn: (m, edge, binding: "target" | "sibling" | "inverse" = "target") => proofEdges.set(m.id, { edge, binding }),
    });
    const ts = queryTerms(searchQuery);
    // Named topics contribute ranking specificity only. They must not change
    // lexical/semantic admission or require literal code repetition by aliases.
    const dated = query.match(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?/i)?.[0];
    const queryTime = dated ? Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(dated) ? dated : dated + 'Z') : NaN;
    // ISO date fragments such as 07t07 are not topic identifiers.
    const withoutDates = query.replace(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)?/gi, ' ');
    // Only syntactically named topics receive a ranking hint, not every
    // incidental model/version code (e.g. 'For GPT4, explain the furnace').
    // Claim/support matches are optional bonuses, never eligibility fences.
    const anchors = [...withoutDates.matchAll(/\b(?:fictional|project|exercise|task|ticket|fixture)\s+([\p{L}_][\p{L}\p{N}_]*)/giu)]
      .map(x => x[1]!.normalize('NFKC').toLowerCase()).filter(t => /\p{N}/u.test(t));
    const anchored = (m:any) => {
      const words = new Set(`${m.subject} ${m.predicate} ${m.object}`.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
      // A supported alias/pronoun may omit the topic code in its concise claim.
      // Only already-authorized support excerpts can supply that anchor.
      return !anchors.length || anchors.some(t => words.has(t)) || (batch.get(m.id)?.supports ?? this.support(m, recorded_at)).some(s =>
        anchors.some(t => (s.excerpt ?? "").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}_]+/gu)?.includes(t)));
    };
    const wantsHistory = !!limit?.medium || relation.previous || plan.includeHistory || inquiry?.compare ||
      request && /\b(?:original(?:ly)?|former)\b/i.test(query) || /\b(before|previous(?:ly)?|formerly|history|historical|used? to|back then|ever)\b/i.test(query);
    const temporalState = (m:any) => {
      if (isCompanionPredicate(m.predicate)) return null;
      const local = scopedSpeaker || threadOnly ? conversation.local : undefined;
      const staged = batch.get(m.id);
      const current = this.effective(m, valid_at, recorded_at,local,staged);
      if (current || !wantsHistory && !(subject?.period && normalize(m.subject)===subject.subject) || m.valid_from > valid_at) return current;
      // Only closed states, not corrections/retractions. effective() still
      // applies recorded-time, lineage and current live-support fences.
      const prior = this.effective(m, valid_at, recorded_at,local,staged,"previous");
      if (prior?.valid_to && prior.valid_to <= valid_at) return {...prior,historical:true};
      // A later source can establish an earlier handover boundary than the
      // initial claim's observation-time default. Do not invent its start.
      const changes=activeChanges(this.store,m.id,recorded_at);
      const end=changes.filter(c=>c.type==='state_change').map(c=>c.effective_at).sort()[0];
      const representation=changes.filter(c=>['superseded','restored'].includes(c.type)).at(-1);
      if(!m.derived && end && end<=m.valid_from && end<=valid_at && this.admitted(m,recorded_at,staged) && representation?.type!=='superseded' && !changes.some(c=>['correction','retraction'].includes(c.type))){
        const supports=this.support(m,recorded_at);
        if(supports.length)return {...m,valid_to:end,historical:true,historical_start_unknown:true,supports,changes,lineage:[],conflict:false,evidence_roots:[...new Set(supports.flatMap(s=>s.evidence_root_ids))]};
      }
      return null;
    };
    const recallStateOnly = (m:any) => {
      if (scopedSpeaker && !limit && privateLimit(m)) return null;
      if (!conversation.visible(m)) return null;
      const state = temporalState(m);
      // Canonical renamings may have been established in another thread.
      if (state && threadOnly && (state.subject!==m.subject || state.object!==m.object)) return null;
      return state;
    };
    const corrections=(m:any)=>threadOnly || batch.get(m.id)?.hasCorrection===false ? [] : correctionEvidence(this,m,recorded_at,conversation.visible);
    const recallState=(m:any)=>{const state=recallStateOnly(m);return state?{...state,corrections:corrections(state)}:null;};
    // In "which pocket should I check for ...", the field and object
    // have already been identified. A health check uses named entities.
    const namedFocus=plan.mode==='profile'||relation.exactPlace||!usesNamedRecallFocus(focus)?[]:namedRecallFocus(focus,rows.flatMap(row=>{
      const state=recallStateOnly(row);
      return state?[{...state,objectEntity:info(state).objectEntity}]:[];
    }),plan.owner);
    const namedMatch=(m:any)=>matchesNamedRecallFocus(m,namedFocus);
    const words = new Map(rows.map(m => [m.id, claimTerms(m)]));
    // Ordinary partial keyword coverage remains an independent admission path,
    // including longer notes with weak, absent or incompatible embeddings.
    const matches = (hay:string[], t:string) => hay.some(h => h === t || (t.length > 3 && h.startsWith(t)));
    // Atomic relations answer individual clauses, not every word of a multi-
    // question paragraph. Preserve ordinary whole-query admission; a facet can
    // additionally admit only with independent subject/object grounding.
    const facetContext=focus.match(/^(.*?)(?=\b(?:who|whom|what|when|which|how)\b)/iu)?.[1]??'';
    const facets=focus.split(/[?!;]+|,\s*(?:and\s+)?(?=(?:who|whom|what|when|which|how)\b)|\s+and\s+(?=(?:who|whom|what|when|which|how|does|did|is|was|has|had)\b)/iu).map(s=>queryTerms(`${facetContext} ${s}`)).filter(t=>t.length);
    const ranked = rows.map(m => {
      const hay = words.get(m.id)!;
      const coverage = ts.length ? ts.filter(t => matches(hay,t)).length / ts.length : 0;
      const fields=queryTerms(`${m.subject} ${m.object}`);
      const facetCoverage=Math.max(0,...facets.map(ft=>ft.filter(t=>matches(fields,t)).length/ft.length>=0.34 ? ft.filter(t=>matches(hay,t)).length/ft.length : 0));
      const lexical = Math.max(coverage,facetCoverage);
      const semantic = qvector && m.embedding_model === qmodel && m.embedding_json
        ? Math.max(0, cosine(qvector, parse(m.embedding_json))) : 0;
      return { ...m, lexical, semantic, direct: Math.max(lexical, semantic) };
    }).filter(m => focus && (focusedMatch(m) || personal.candidate(m) || relation.candidate(m) || specific.candidate(m) || m.lexical >= 0.34 || m.semantic >= semanticMin))
      .flatMap(m => {
        const effective=recallState(m);
        const corrected=effective?[effective]:correctionReplacements(this,m,valid_at,recorded_at).map(recallState).filter(Boolean);
        return corrected.map(effective=>({...effective,lexical:m.lexical,semantic:m.semantic,direct:m.direct,association:0}));
      })
      .filter(m => namedMatch(m)&&(processQuery || !isContextAvailabilityNote(m)) && (!check || checkStatement(check,m)));
    // Multiple old representations may resolve to one positive correction.
    // Keep strongest independently admitted evidence, never repeat its packet.
    ranked.sort((a,b)=>b.direct-a.direct);
    for(let i=ranked.length-1;i>=0;i--)if(ranked.findIndex(m=>m.id===ranked[i].id)!==i)ranked.splice(i,1);
    // Prominence only breaks relevance ties; it cannot admit irrelevant truth.
    const halfLife = positiveSetting("SALIENCE_HALF_LIFE_DAYS", 30);
    const weight = (key:string,fallback:number) => { const n=Number(setting("WEIGHT_"+key)??fallback);return Number.isFinite(n)&&n>=0?n:fallback; };
    const weights={relevance:weight("RELEVANCE",1),semantic:weight("SEMANTIC",1),association:weight("ASSOCIATION",.25),recency:weight("RECENCY",.02),importance:weight("IMPORTANCE",.03),usefulness:weight("USEFULNESS",.01)};
    // Score every candidate at the same read instant. Walking a large list
    // must not penalize a later row, or move a historical query on replay.
    const sampledAt = Date.parse(recorded_at);
    for (const m of ranked) {
      const used = m.last_used_at && m.last_used_at <= recorded_at ? m.last_used_at : m.recorded_from;
      const age = Math.max(0, (sampledAt - Date.parse(used)) / 86400000);
      // An explicit dated-event question targets source observation time, not
      // processing/last-used time and not 'newest wins'. It only ranks already
      // relevant, authorized, temporally eligible evidence.
      const distance = Math.min(...m.supports.map((s:any) => Math.abs(Date.parse(s.occurred_at) - queryTime)));
      const proximity = Number.isFinite(distance) ? 0.15 / (1 + distance / 300_000) : 0;
      const predicateWords = m.predicate.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      const queryWords = ' ' + (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ') + ' ';
      const phrase = predicateWords.some((word:string,i:number) => i > 0 && queryWords.includes(` ${predicateWords[i-1]} ${word} `)) ? 0.1 : 0;
      const topic = anchors.length && anchored(m) ? 0.12 : 0;
      m.score = Math.max(weights.relevance * m.lexical, weights.semantic * m.semantic) + weights.importance * m.importance + weights.recency * Math.pow(0.5, age / halfLife) + weights.usefulness * Math.log1p(m.use_count) + proximity + phrase + topic;
    }
    const requestedPredicate=(m:any)=>{const ps=queryTerms(m.predicate.replaceAll('_',' '));return ps.length>0&&ps.every(p=>ts.some(t=>matches([p],t)));};
    // Pack requested atomic relationships before broad recap/narrative matches.
    // This is ranking after ordinary admission, not an author or name gate.
    ranked.sort((a, b) => Number(requestedPredicate(b))-Number(requestedPredicate(a)) || b.score - a.score || a.id.localeCompare(b.id));
    const strongest = Math.max(0, ...ranked.map(m=>m.direct));
    const leadingEntities = new Set(ranked.filter(m => m.direct >= strongest * 0.8).map(m => `${m.scope}\n${m.subject_id}`));
    // Query-relative relevance removes weaker same-project matches; importance
    // and spare tokens cannot rescue them. Do not let a strong match for one
    // requested facet erase an admitted relationship for another facet or the
    // same entity (e.g. maintains AND reports_to). This is not topic-code gating.
    const usefulFacet=(m:any)=>{
      const requested=queryTerms(m.predicate.replaceAll('_',' ')).some(p=>ts.some(t=>matches([p],t)));
      const fields=queryTerms(`${m.subject} ${m.object}`);
      const independentLexical=ts.length ? ts.filter(t=>matches(fields,t)).length/ts.length : 0;
      return requested&&(m.semantic>=semanticMin||independentLexical>=0.34);
    };
    for (let i = ranked.length - 1; i >= 0; i--)
      if (!focusedMatch(ranked[i]) && !personal.candidate(ranked[i]) && !relation.candidate(ranked[i]) && !specific.candidate(ranked[i]) && ranked[i].direct < strongest * 0.8 && ranked[i].lexical < 0.6 &&
          !leadingEntities.has(`${ranked[i].scope}\n${ranked[i].subject_id}`) &&
          !usefulFacet(ranked[i])) ranked.splice(i, 1);
    // One-hop useful relationships are a bounded indexed expansion from direct
    // seeds, never a workspace scan or an excuse to add every fact about Alex.
    const expanded: any[] = [];
    const seedIds = new Set(ranked.slice(0, 3).map(m => m.id));
    for (const seed of check || plan.relative ? [] : ranked.slice(0, 3)) {
      // Explicit literals must never become people because their spelling
      // coincides with a subject. Only legacy untyped edges use label lookup.
      const target = targetFor(seed);
      const linked = target?.entity_id
        ? properties(seed.scope,target.entity_id,4)
        : target ? [] : this.store.all(`SELECT m.* FROM memories m WHERE m.workspace_id=? AND m.scope=? AND m.subject=?${restricted.sql} ORDER BY m.importance DESC,m.id LIMIT 4`, a.workspace_id, seed.scope, seed.object,...restricted.params);
      // Another requested predicate on this grounded entity is a graph sibling,
      // not an unrelated semantic guess. Split predicate words so reports_to
      // can answer 'report to' even when its compact embedding misses lookup.
      const siblings = properties(seed.scope,seed.subject_id,4)
        .filter(row => queryTerms(row.predicate.replaceAll('_',' ')).some(p => ts.some(t => matches([p],t))));
      const linkCount = linked.length;
      linked.push(...siblings);
      prime(linked);
      for (const [index, row] of linked.entries()) {
        if (seedIds.has(row.id) || ranked.some(m => m.id === row.id) || expanded.some(m => m.id === row.id)) continue;
        // Exact authorized seed→entity edge establishes relationship relevance;
        // linked facts need not repeat the seed's topic identifier.
        const m = recallState(row);
        if (m && (processQuery || !isContextAvailabilityNote(m))) {
          proofEdges.set(m.id, { edge: seed, binding: index >= linkCount ? 'sibling' : target ? 'target' : 'legacy' });
          expanded.push({ ...m, lexical: 0, semantic: 0, direct: 0, association: 1, score: seed.score * 0.8 });
        }
      }
    }
    // Domain slots and topic shifts suppress unrelated generic subject matches;
    // ordinary non-slot questions keep their existing relevance contract.
    const focused=['profile','domain'].includes(plan.mode)||plan.topics.length>0||plan.facets.includes('relationship');
    const admitted = [...ranked, ...expanded];
    // A question about authorship or manufacture can use only its matching
    // authorized field. An unsupported request cannot fall back to a story,
    // profile or a related place where the object is kept.
    const direct = origin ? relation.select(admitted.filter(m=>m.kind==="assertion")) ?? []
      : plan.relative ? personal.select(admitted) : relation.select(admitted) ?? specific.select(admitted) ?? personal.select(admitted);
    let eligible = direct ?? (focused ? admitted.filter(focusedMatch) : admitted);
    if(!direct && contextAnchors.size && eligible.some(contextGrounded))eligible=eligible.filter(contextGrounded);
    // A pronoun follow-up can name a facet the graph does not store. Stay on the
    // established topic instead of returning nothing or the previous topic.
    if(!direct && plan.mode==='narrow'&&!eligible.length&&plan.context.length&&plan.topics.length){
      const topical=rows.flatMap(row=>{
        const i=info(row);
        if(!topicCompatible(plan,i)||metaNarrative(row)||!namedMatch(row))return [];
        if(plan.topics.includes('work')&&!plan.includeHistory&&historicalPredicate(row.predicate))return [];
        const state=recallState(row);
        return state?[{...state,lexical:0,semantic:0,direct:0,association:0,score:row.importance??0}]:[];
      });
      eligible=contextAnchors.size&&topical.some(contextGrounded)?topical.filter(contextGrounded):topical;
    }
    eligible=eligible.filter(namedMatch);
    const topic = !direct && !check && !inquiry?.people && plan.mode!=="profile" && plan.topics.length
      ? topicRecallFocus(focus,plan,self,{
          context:contextGrounded, target:canonicalTarget,
          dependsOn:(m,edge)=>proofEdges.set(m.id,{edge,binding:"target"}),
          legacyFollowup:!scopedSpeaker && !!self && plan.mode==="narrow" && !!plan.context.length && !contextAnchors.size && plan.owner===self,
          semanticMin:scopedSpeaker ? undefined : semanticMin,
        }) : undefined;
    if (topic) eligible=topic.select(eligible);
    const allocation=plan.facets.includes('relationship')?8:plan.mode==='narrow'?3:plan.mode==='domain'?8:plan.mode==='profile'?12:plan.topics.length?6:100;
    let packet = check ? ranked.slice(0,3) : direct ? eligible.slice(0, allocation) : focused ? diverseSelection(eligible,allocation,plan,info) : eligible;
    // Restriction reminders have no generic statement or story fallback.
    // Never treat a historical snapshot as the speaker's current limit.
    if (limit && details && turn?.intent==="ordinary" && !preference && !sessionStart && !b.valid_at && !b.recorded_at &&
        (!lastUser || personalRestriction(lastUser.content)!=="public"))
      packet=currentLimit(this.store,a.workspace_id,b.agent_id,limit,restricted,recallState);
    let relativeLink:{id:string; person:NonNullable<CompanionRead["namedRelative"]>; passage:string}|undefined;
    // A claim about the two speakers needs each one's own evidence.
    // Keep ordinary topic hits and earlier conversation out of this lookup.
    if (compareTopic) packet=[];
    const owned=subject ? subjectFacts(this.store,{
      workspace:a.workspace_id,agent:b.agent_id,scopes,recordedAt:recorded_at,validAt:valid_at,
      restricted,prime,effective:recallState,target:targetFor,
    },subject,rows) : undefined;
    if (owned) for (const m of owned) proofEdges.delete(m.id);
    const joined=owned ?? (request && !relation.exactPlace && !relation.exactAction && !topic && !namedFocus.length &&
      packet.every(m=>m.scope==="agent:"+b.agent_id && !m.conflict && m.kind==="assertion") ?
      request(rows,()=>witnessed(this.store,{workspace:a.workspace_id,agent:b.agent_id,thread:threadOnly?thread_id:undefined,
        recordedAt:recorded_at,validAt:valid_at,prime,effective:recallState},rows,{inventory:true}),
        {target:canonicalTarget,depends:(m,edge)=>proofEdges.set(m.id,{edge,binding:"target"})}) : undefined);
    if (joined) packet=joined.slice();
    else if (inquiry && !personal.exactAttribute && !topic?.summary && !relation.exactPlace && !relation.exactAction) packet=personalFacts(this.store,{
      workspace:a.workspace_id,agent:b.agent_id,thread:threadOnly?thread_id:undefined,
      recordedAt:recorded_at,validAt:valid_at,prime,effective:recallState,
      target:canonicalTarget,depends:(m,edge)=>proofEdges.set(m.id,{edge,binding:"target"}),
      connects:(id,person)=>{
        if (!turn || turn.intent!=="ordinary" || preference || sessionStart || moment) return false;
        const match=recallAccounts(this,a,{
          workspace:a.workspace_id,agent:b.agent_id,thread:thread_id,validAt:valid_at,recordedAt:recorded_at,
          query,recent,details,threadOnly,guest,handoff,supported:conversation.supported,namedRelative:person,
        },turn);
        if (match.length!==1) return false;
        relativeLink={id,person,passage:match[0].passage};
        return true;
      },
    },inquiry,rows,packet,compareTopic);
    // A proven literal already satisfies the entire requested field, even
    // when a shorthand such as "full name" uses a narrower label in storage.
    if (scopedSpeaker && packet.length && !check && !plan.question && !plan.relative && !owned) {
      const field=fieldFilter(query,packet,!!joined,!!plan.topics.length);
      if (field) packet=packet.filter(field);
    }
    if (scopedSpeaker && !check && !sessionStart && packet.length) {
      const date=datedIncident(query.toLowerCase(),valid_at);
      if (date) packet=packet.filter(m=>m.supports?.some((s:any)=>s.role==="user" && s.author_id==="alex" &&
        s.excerpt && date([...directStatements(s.excerpt,true,true)],s.occurred_at,s.excerpt)));
    }
    const storage=scopedSpeaker && !!packet.length && !check && !inquiry?.people && !inquiry?.meeting && !inquiry?.storage && !relation.exactPlace && storageFilter(query);
    if (storage) packet=packet.filter(m=>relation.candidate(m) || storage(m));
    if (!owned && relation.itemAllowed) packet=packet.filter(relation.itemAllowed);
    if (personal.eventFilter) packet=packet.filter(personal.eventFilter);
    // A detailed lookup can add recent facts absent from the first packet.
    // Keep the subject constraint unless a separate relationship proved it.
    if (topic && inquiry && !topic.summary && !relativeLink && !owned) packet=packet.filter(m=>
      topic.matches(m) || !info(m).topics.some(t=>plan.topics.includes(t)) || personalChoice(inquiry,m,b.agent_id));
    // When only the assistant's position is requested, omit personal
    // preferences, keeping ordinary facts such as a travel policy.
    if (packet.length && !check && !reason && !independent && !sessionStart &&
        (turn?.intent==="opinion" || details && turn?.intent==="ordinary" && !turn.direct) &&
        standaloneView(query,b.agent_id))
      packet=packet.filter(m=>m.scope.startsWith("business:") || !stanceField.test(normalizedPredicate(m.predicate)));
    // Keep room for the agent's own reasons. Dozens of tangential user
    // preferences about the same topic can otherwise fill the whole reply.
    // Never trim a direct factual answer, source check or explicit profile.
    if (turn?.intent==="opinion" && !check && !direct && !focused && !sessionStart)
      packet=packet.slice(0,3);
    const topicIds=new Set<string>(),continuityIds=new Set<string>(),locationIds=new Set<string>();
    const topicSource=(m:any)=>guest && isGuestSubject(m.subject) ? {...m,subject:m.object} : m;
    if(!handoff && !quiet && !impersonal && !check && sessionStart && budget && focus && (!scopedSpeaker || thinSessionStart)){
      // Old supported basics must not disappear just because newer project
      // memories filled the generic startup window. These remain bounded,
      // authorized candidates, not an exhaustive source search.
      // Scope authorizes a read. It does not establish who the fact describes.
      // Match the owner before limiting so other people's jobs or homes cannot
      // crowd out the actual user's older supported profile.
      const basicRows=scopes.filter(scope=>scope.startsWith('user:')).flatMap(scope=>
        [LOCATION_PREDICATES,CURRENT_WORK_PREDICATES].flatMap(predicates=>this.store.all(
          `SELECT m.* FROM memories m INDEXED BY memory_owner_basics
           WHERE workspace_id=? AND scope=? AND lower(subject)=? AND kind!='episode'
           AND lower(replace(predicate,' ','_')) IN (${predicates.map(()=>'?').join(',')})
           ${restricted.sql} ORDER BY recorded_from DESC,id LIMIT 16`,a.workspace_id,scope,scope.slice(5).toLowerCase(),...predicates,...restricted.params)));
      const recentByKind = (comparison: "=" | "!=") => scopes.flatMap(scope=>this.store.all(
        `SELECT m.* FROM memories m WHERE m.workspace_id=? AND m.scope=? AND m.kind${comparison}'episode'${restricted.sql}
        ORDER BY m.recorded_from DESC,m.id LIMIT 80`,a.workspace_id,scope,...restricted.params));
      const candidates=prime([...basicRows,...recentByKind("!="),...recentByKind("=")]);
      const candidateIds=new Set<string>();
      // Only the few selected continuity items need inbound correction details.
      const current=candidates.filter(row=>candidateIds.has(row.id)?false:(candidateIds.add(row.id),true)).flatMap(row=>{const state=recallStateOnly(row);return state&&!state.historical?[state]:[];});
      const ownerRows=current.filter(m=>m.scope.startsWith('user:')&&normalizedPredicate(m.subject)===normalizedPredicate(m.scope.slice(5)));
      // Older non-companion callers request a broad session packet and may
      // not have a named owner subject. Keep the explicitly labelled family
      // context for them. Never infer a guest's employer or location.
      const legacyProfile=new Set(!scopedSpeaker && !ownerRows.length ? current.filter(m=>
        m.scope.startsWith("user:") && continuityProfileRank(m,info(m))===80).map(m=>m.subject_id) : []);
      const profileRows=legacyProfile.size===1?current.filter(m=>
        m.scope.startsWith("user:") && legacyProfile.has(m.subject_id)) : ownerRows;
      const ranked=(pred:(m:any)=>boolean,limit:number)=>profileRows.filter(pred).sort((a,b)=>continuityProfileRank(b,info(b))-continuityProfileRank(a,info(a))||String(a.object??'').length-String(b.object??'').length||String(b.recorded_from).localeCompare(String(a.recorded_from))||a.id.localeCompare(b.id)).slice(0,limit);
      const locations=current.filter(continuityLocation).sort((a,b)=>sourceTime(b).localeCompare(sourceTime(a))||a.id.localeCompare(b.id)).slice(0,1);
      for(const m of locations)locationIds.add(m.id);
      const profile=[...ranked(m=>continuityProfile(m,info(m))&&continuityProfileRank(m,info(m))>=80,2),...locations,...ranked(m=>continuityProfile(m,info(m))&&continuityProfileRank(m,info(m))===70,2)];
      const seenLabel=new Set<string>();
      const topics=current.filter(m=>continuityTopic(m,info(m))&&!continuityLocation(m)).sort((a,b)=>continuityTopicRank(b,info(b))-continuityTopicRank(a,info(a))||sourceTime(b).localeCompare(sourceTime(a))||a.id.localeCompare(b.id)).filter(m=>{const label=topicLabel(topicSource(m)).toLowerCase();if(!label||seenLabel.has(label))return false;seenLabel.add(label);return true;}).slice(0,2);
      for(const m of topics)topicIds.add(m.id);
      const seen=new Set<string>();
      const continuity=[...profile,...topics].filter(m=>seen.has(m.id)?false:(seen.add(m.id),true));
      for(const m of continuity)continuityIds.add(m.id);
      // A substantive first question gets first use of the budget. Keep its
      // direct claims intact instead of reducing them to "recent" labels.
      const directIds = new Set(packet.map(m => m.id));
      for (const memoryId of directIds) topicIds.delete(memoryId);
      const extras = continuity.filter(m => !directIds.has(m.id)).map(m => {
        proofEdges.delete(m.id); // Independently selected for startup.
        return { ...m, corrections: corrections(m) };
      });
      packet = [...packet, ...extras];
    }
    if (field && details && !threadOnly && !b.reply_style && !preference && !elsewhere && !staged && !stagedContext() &&
        !recent.some((text:string)=>labelFrame(text,b.agent_id))) {
      packet=assistantFields(this.store,a.workspace_id,b.agent_id,field,{validAt:valid_at,recordedAt:recorded_at,
        shared:scopes.includes("user:alex")},restricted,recallState);
      if (packet.length===2 && memoryTokens(packet.map(labelNote).join("\n"))>budget) packet=[];
    }
    const selection_ms=performance.now()-selectionStarted,packingStarted=performance.now();
    const selected: any[] = [], snapshots = new Map<string, any>();
    let packed = new RecallPacket(budget, budgetTokens);
    const personalNotes=details && !!inquiry && !inquiry.people && !inquiry.meeting && !sessionStart && !impersonal && !check &&
      !packet.some(m=>m.historical || m.conflict) &&
      !b.valid_at && !b.recorded_at && !/\b(?:what (?:day|date|month|year)|on which|when (?:did|was|were|have)|how long ago|as of|since when|which (?:year|month)|dates?|timeline)\b/i.test(query);
    // An effective interval belongs to the record. When it coincides
    // with a telling, a host can mistake it for a date of the event,
    // purchase, or move. Keep actual dates in the field and all clocks
    // in the typed response. Preserve the status of every former value.
    const ordinaryNotes=details && turn?.intent==="ordinary" && !threadOnly && !preference && !sessionStart &&
      !impersonal && !check && !limit && !field && !moment && !b.valid_at && !b.recorded_at &&
      !/\b(?:since|timeline|as of|valid|effective|recorded|how long|how recently|history of|when (?:did|was|were) (?:i|we|you) (?:first )?(?:mention|tell|say|report|record|note|change|move))\b/i.test(query);
    // Keep a single field's state changes in chronological order for
    // a direct comparison. Other facts keep their retrieval order.
    const transition=ordinaryNotes && joined && packet.length>1 && packet.some(m=>m.historical) &&
      packet.every(m=>m.scope===packet[0].scope && m.subject_id===packet[0].subject_id &&
        m.predicate===packet[0].predicate && !m.historical_start_unknown && !m.conflict);
    if (transition) packet.sort((a,b)=>a.valid_from.localeCompare(b.valid_from));
    const present=b.unverified_speaker===false && speaker==="owner" && !inquiry?.people && !limit
      ? ownerPresentation(check?.hint ?? query,!!check || !!self && plan.owner===self || plan.mode==="profile")
      : undefined;
    let noteIncluded=false;
    // Keep both contacts, ends of a move or timetable entries together.
    const needsPair=inquiry && (inquiry.people || (inquiry.meeting ? packet.length>1 : inquiry.booking?.request==="move"));
    if (inquiry?.meeting?.pair && packet.length!==2) packet=[];
    if (needsPair && packet.length && memoryTokens(packet.map(m=>modelFacingLine(m)).join("\n"))>budget) packet=[];
    for (const m of packet) {
      if (locationOnly && (m.kind!=="assertion" || m.historical || m.conflict ||
          normalize(m.subject).replace(/^the /,"")!==normalize(locationOnly.subject) ||
          !/^(?:kept|keeps?|stored?|located|location|held)(?: (?:in|at|on|under))?$/.test(normalize(m.predicate).replaceAll("_"," ")))) continue;
      // Compact background fact. Provenance, IDs and supports stay in the typed
      // recall payload and receipts, not in this model-facing line.
      const role=guest && isGuestSubject(m.subject) ? "User (self-report)" : present?.(m);
      if (role===null || role && role!=="User (self-report)" && topicIds.has(m.id) && topicLabel(m)===m.subject) continue;
      const note=personalNotes && role!=="User profile" && !continuityIds.has(m.id) && (m.scope==="agent:"+b.agent_id || m.scope==="user:alex")
        ? personalNote(m,role==="User") : undefined;
      const timeless=!note && ordinaryNotes && !continuityIds.has(m.id) && m.kind==="assertion" &&
        m.scope==="agent:"+b.agent_id && !m.conflict && !m.derived && !m.association &&
        !m.historical_start_unknown && !recallTemporalQualifier(m) &&
        m.supports?.length && m.supports.every((s:any)=>s.role==="user" && s.author_id==="alex") &&
        m.supports.some((s:any)=>s.occurred_at===m.valid_from);
      const line = field ? labelNote(m) : limit ? limitNote(m) : note ?? (continuityIds.has(m.id) ? sessionPacketLine(
        topicIds.has(m.id) ? topicSource(m) : m,(item,time)=>modelFacingLine(item,time,role),topicIds.has(m.id),
      ) : timeless
        ? (m.historical ? "Earlier value (HISTORICAL) | " : transition ? "Current value | " : "")+modelFacingLine(m,"",role,true)
        : modelFacingLine(m,undefined,role));
      // The identity alone would answer a different question. Reserve room
      // for both parts, then re-read the account past the delivery fence.
      if (relativeLink && relativeLink.id===m.id &&
          await budgetTokens(associatedPacket(line,relativeLink.passage))>budget) continue;
      if (!await packed.append(line)) continue;
      if (note || timeless) noteIncluded=true;
      snapshots.set(m.id, m);
      const { embedding_json, embedding_model, fingerprint, ...safe } = m;
      selected.push(safe);
    }
    if (joined && selected.length!==joined.length) {
      selected.length=0;
      snapshots.clear();
      noteIncluded=false;
      packed=new RecallPacket(budget,budgetTokens);
    }
    let context = packed.text;
    const packing_ms=performance.now()-packingStarted,fenceStarted=performance.now();
    // Real event-loop yields above can admit forgetting/revocation. Fence exact
    // selected support identities, not merely memory versions or usage counters.
    const deliveryStamp = this.store.readStamp();
    const currentScopes = this.authorize(a, b.agent_id);
    // Never reuse pre-packing hydration across real event-loop yields.
    infos.clear();types.clear();targets.clear();batch.clear();
    const evidence = (m: any) => { if (!m) return null; const { use_count, last_used_at, lexical, semantic, direct, association, score, ...rest } = m; return rest; };
    const changed = () => fail(409, "memory_context_changed", "Memory changed during recall; request fresh context", true);
    // A role, alias or distinguishing fact can determine the answer without
    // fitting in the packet. A new version of that evidence (including a
    // deletion on another WAL connection) invalidates the interpretation.
    if (selectionStamp!==undefined && selectionStamp!==deliveryStamp && snapshots.size) changed();
    conversation.reset();
    if (visitor()!==speaker || (scopedSpeaker && scopes.includes("user:alex")!==currentScopes.includes("user:alex"))) changed();
    // Larger packets benefit from one fresh read of the selected supports.
    // No pre-yield rows or visibility decisions survive to this point.
    if (snapshots.size>=4) {
      const entries=[...snapshots.values()];
      if (!entries.every(m=>currentScopes.includes(m.scope))) changed();
      batch.prime(entries);
    }
    // Fence supporting edges even when their lines did not fit. Adding each
    // ID once to the iterated map also checks any transitive dependencies.
    for (const m of snapshots.values()) {
      if (!currentScopes.includes(m.scope)) changed();
      const row = batch.get(m.id)?.raw ?? this.store.one("SELECT * FROM memories WHERE id=?", m.id);
      if (!row || canonical(evidence(recallState(row))) !== canonical(evidence(m))) changed();
      const proof = proofEdges.get(m.id);
      if (!proof) continue;
      const { edge, binding } = proof;
      if (m.scope !== edge.scope || (binding === 'target' && canonicalTarget(edge) !== m.subject_id)
        || (binding === 'inverse' && canonicalTarget(m) !== edge.subject_id)
        || (binding === 'legacy' && targetFor(edge)) || (binding === 'sibling' && edge.subject_id !== m.subject_id)) changed();
      if (!snapshots.has(edge.id)) snapshots.set(edge.id, edge);
    }
    const final_fence_ms=performance.now()-fenceStarted;
    const companionStarted = performance.now();
    const reader=this.reader;
    const revisitTitle=!!(visit && independent===visit && reason);
    const directRead=!resume && !occasion && details && !threadOnly && !guest && !handoff && !impersonal && !check && !moment &&
      !b.reply_style && (revisitTitle || !reason && !factual) && !selfQuestion && !sessionStart && !b.valid_at && !b.recorded_at && !reported &&
      (turn?.intent==="ordinary" || turn?.intent==="opinion") && !selected.length &&
      query.length<=600 && budget>packed.tokens;
    const mayCompare=directRead && budget>=128;
    const directFollowup=mayCompare && !recent.length && /[.?!] [^.!?]+\?$/.test(query);
    const review=reader && mayCompare && reader.enabled(a.workspace_id,b.agent_id) && permitReader(b) && !stagedContext()
      ? new Review(query,reader,revisitTitle) : undefined;
    const family=inquiry && !inquiry.people && !threadOnly && !sessionStart && !packet.length &&
      !b.reply_style && familyEvent(query);
    const familiarLead=family && ordinaryPrior() && immediate.every((p:any)=>!normalize(p.content).includes(family.role));
    const ordinaryProposal=directRead && turn?.intent==="ordinary" && !turn.direct && !turn.cues.length && !preference;
    const judgment=details && !threadOnly && !sessionStart && !impersonal && !check && !moment &&
      !b.reply_style && !preference && !reason && !independent && !factual && !reported &&
      !b.valid_at && !b.recorded_at && !recent.length && !turn?.practical_help &&
      (turn?.intent==="opinion" || ordinaryProposal)
      ? judgmentValue(query,b.agent_id,selected.flatMap(m=>statedEffect(m,b.agent_id,valid_at,context))) : undefined;
    const ordinaryRead=directRead && turn?.intent==="ordinary" && ordinaryPrior();
    const plainInquiry=ordinaryRead && /^(?:what|which|how|when|where|who|did) /i.test(query);
    const causeTopic=canSeparate && details && !threadOnly && !immediate.length && !reason && !preference &&
      !impersonal && !check && !moment && turn?.intent==="opinion" ? changeSubject(query,b.agent_id) : undefined;
    const argumentDetail=canSeparate && details && !threadOnly && !reason && !impersonal && !check && !moment &&
      (turn?.intent==="ordinary" || turn?.intent==="opinion") && !stagedContext()
      ? argumentQuestion(query,b.agent_id) : undefined;
    const project=()=>turn ? projectCompanion(this, a, {
      resume, occasion, causeTopic, argumentDetail, decisionPacing:canSeparate ? {clear:false} : undefined,
      ...(judgment ? {judgment} : {}),
      ...(review ? {review} : {}),
      ...(directFollowup ? {directFollowup:true} : {}),
      ...(plainInquiry ? {directInquiry:true} : {}),
      ...(ordinaryRead && !recent.length ? {passageInquiry:true} : {}),
      ...(family ? {familyEvent:family,allowFamily:familiarLead ? familyGuard({
        store:this.store,workspace:a.workspace_id,scopes,recordedAt:recorded_at,restricted,prime,current:recallStateOnly,
      },family) : undefined} : {}),
      agent: b.agent_id, workspace: a.workspace_id, thread: thread_id,
      ...(details && supportQuery ? {supportQuery} : {}),
      ...(canSeparate && !threadOnly && !b.valid_at && !b.recorded_at ? {answered} : {}),
      query, recent, reason, reported, currentRequest, opening:listening, drivingReminder:drivingReminder && !handoff, supportChoice:handoff ? undefined : choice, chat:exchange?.intent==="connect",
      ...(details && factual ? {pairedQuestion:factual} : {}),
      ...(details && independent ? {viewQuestion:independent.view} : {}),
      ...(bond && (!collaboration || details && !threadOnly && !impersonal) && turn.intent==="connect" && !moment && !check ? {bond} : {}),
      ...(details && turn.intent==="connect" && !impersonal && !moment && !check && dates ? {dates} : {}),
      ...(turn.intent==="connect" && !impersonal && !handoff && !moment && !check && !preference && portrait ? {self:portrait} : {}),
      ...(details && turn.intent==="connect" && !impersonal && !moment && !check && adaptation ? {adaptation} : {}),
      ...(turn.intent==="connect" && !impersonal && !moment && !check && feeling ? {feeling} : {}),
      ...(turn.intent==="care" && !impersonal && apparent?.concern ? {concern:apparent.concern} : {}),
      threadOnly, guest, handoff, moment, preference, impersonal:impersonal || !!locationOnly || factOnly, supported: conversation.supported,
      details,noteIncluded,sessionStart,
      localTime:()=>!b.reply_style && !factOnly && !framed && setting("COMPANION_LOCAL_STYLE")!=="false" &&
        (!immediate.length ? !snippets.length : !limitContext && b.unverified_speaker===false && !!dialogue()),
      ...(inquiry && !inquiry.people && !sessionStart && !relativeLink && !locationOnly && selected.length===packet.length
        ? {choiceAccounts:()=>choiceAccounts(this.store,a.workspace_id,b.agent_id,inquiry.ask,selected)} : {}),
      ...(relativeLink && snapshots.has(relativeLink.id) ? {namedRelative:relativeLink.person} : {}),
      ...(details && selected.length ? {factSubjects:selected.map(m=>m.subject),
        locationFacts:selected.filter(m=>!m.historical && !m.conflict &&
          /\b(?:keeps?|kept|stores?|stored|location|located|holds?)\b/i.test(m.predicate.replaceAll("_"," ")))
          .map(m=>m.subject+" "+m.predicate.replaceAll("_"," ")+" "+m.object)} : {}),
      ...(b.companion_details && qvector && qmodel && !guest && !handoff
        ? {embedding:{model:qmodel,values:qvector,threshold:semanticMin}} : {}),
      ...(check ? {verification:{check,sources:statementEvidence(selected)}} : {}),
      validAt: valid_at, recordedAt: recorded_at,
    }, turn, context, context ? packed.tokens : 0, budget, memoryTokens) : null;
    let projection=project();
    // Preserve the existing AI self-description at small budgets. The
    // name is optional, and cannot displace the role or the modeled style.
    if (introduction && context && !projection?.companion.response.included) {
      context="";
      selected.length=0;
      projection=project();
    }
    let comparison:{reader_status:"scored"|"unavailable";reader_ms:number}|undefined;
    if (review?.request && !review.ambiguous) {
      const canSend=()=>{
        this.authorize(a,b.agent_id);
        return this.reader===reader && !!reader?.enabled(a.workspace_id,b.agent_id) &&
          permitReader(b) && visitor()===speaker && this.store.readStamp()===deliveryStamp;
      };
      if (!canSend()) changed();
      const start=performance.now();
      const again=await review.score(canSend);
      comparison={reader_status:review.decision===undefined?"unavailable":"scored",reader_ms:performance.now()-start};
      if (!canSend()) changed();
      if (again) {
        const revised=project();
        if (!review.ambiguous) projection=revised;
      }
    }
    const companion_ms = performance.now() - companionStarted;
    const freshnessStarted=performance.now();
    // No activity timestamps, capture counts or receipt IDs for earlier
    // turns accompany a response restricted to the current message.
    if (limitContext && (selected.length || !atlasTurnWithoutHistory(projection?.companion,
        projection?.agent_context ?? context,!!choice)))
      fail(409,"memory_context_changed","Unable to confirm a current-message-only response");
    const freshness=limitContext
      ? {latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0}
      : recallFreshness(this.store,a.workspace_id,b.agent_id,handoff ? [] : currentScopes,valid_at,recorded_at,
      threadOnly ? thread_id : undefined, scopedSpeaker ? guest ? "guest" : "owner" : undefined);
    const freshness_ms=performance.now()-freshnessStarted;
    const recall_id = id("recall");
    this.store.run(insertReceipt, recall_id, a.id, b.agent_id, thread_id, JSON.stringify(selected.map(m => m.id)), now());
    const memories = b.response_format==='native-v1'?selected.map(nativeMemory):withoutCompanionExcerpts(this,selected);
    sealRead(b,this.store,deliveryStamp);
    return {
      ...(b.response_format==='native-v1'?{response_format:'native-v1'}:{}),
      recall_id, context, memories, pending_events: [] as any[],
      ...(withCompanion ? { companion: projection?.companion ?? null, agent_context: projection?.agent_context ?? context } : {}),
      tokens_used: projection?.tokens_used ?? packed.tokens, token_budget: budget, requested_token_budget: requested,
      token_accounting: withCompanion ? `${tokenEncoding} complete agent_context including any companion lines`
        : `${tokenEncoding} compact model-facing lines; provenance stays in typed memories and receipts`,
      valid_at, recorded_at,
      freshness: { ...freshness, pending_count: freshness.pending_count as number, pending_included: 0, pending_omitted: freshness.pending_count as number,
        consistency: "Durable intake precedes asynchronous selective graph curation; pending transcripts are not recalled. Queue diagnostics are separate." },
      retrieval: { conversation_scope:threadOnly?"thread":"agent", ...(sessionStart?{session_start_location:selected.some(m=>locationIds.has(m.id))?'included_source_qualified':locationIds.size?'omitted_token_budget':'omitted_no_supported_location_in_bounded_selection'}:{}), focus: {mode:plan.mode,topics:plan.topics,facets:plan.facets,topic_shift:plan.topicShift,allocation,session_start:sessionStart}, semantic_status, embedding_model: qmodel ?? null,
        ...(limitContext ? {history_withheld:true as const} : {}),
        ...(relationshipReport && !threadOnly && !staged && !quiet && turn?.cues.length===1 &&
          projection?.companion.response.included && projection.companion.response.posture==="listen"
          ? {history_withheld_for:"relationship_report" as const} : {}),
        index: limitContext || quiet || replyCheck ? "none" : occasion ? !budget || !details || threadOnly || recent.length || preference || impersonal ? "none" : "recent-episodes" : resume ? !budget || !details || threadOnly || recent.length && !resume.clarified || preference || resume.kind==="assistant" ? "none" : "recent-episodes" : moment ? "fts5-experiences" : thinSessionStart?"fresh-continuity-only":"fts5+random-hyperplane-lsh-v1",
        path:quiet ? "companion_boundary" : limitContext ? "history_withheld" : replyCheck ? "companion_source_check" : moment ? "companion_reminiscence" : occasion ? "occasion" : resume ? "resume" : thinSessionStart?"thin_start_continuity":"query",
        candidates_examined: rows.length, candidate_limit_per_index: 96,
        ...(withCompanion ? { companion_ms, ...comparison } : {}),
        embedding_ms, embedding_cache, ...(embeddingWait !== undefined ? { embedding_wait_ms: embeddingWait } : {}),
        selection_ms, packing_ms, final_fence_ms, freshness_ms, timing_clock:"platform wall; hosted synchronous CPU may be undercounted", service_ms: performance.now() - started,
        context_messages_used: (choice || drivingReminder) && !handoff ? 2 : apparent?.followup && !limitContext && !handoff ? 1
          : reason?.messages && details ? reason.messages
          : check ? Number(check.followup && !!check.hint) : reported && details ? Number(reported.followup) : snippets.length,
        semantic_min: semanticMin, weights, fading: "salience only; dormant truth remains eligible",
        specificity: { topic_identifiers: anchors, admission: 'whole-query or independently grounded facet lexical; configured semantic threshold unchanged; topic hints rank only',
          source_time_focus: Number.isFinite(queryTime) ? new Date(queryTime).toISOString() : null,
          source_time_weight: 0.15, predicate_phrase_weight: 0.1, topic_match_weight: 0.12 },
      },
    };
  }
  feedback(a: Actor, b: any) {
    const write = this.authorize(a, b.agent_id, "write");
    const read = this.authorize(a, b.agent_id, "read");
    const recall_id = text(b.recall_id, "recall_id"),
      outcome = text(b.outcome_event_id, "outcome_event_id", 512);
    const r = this.store.one(
      "SELECT * FROM memory_recalls WHERE id=? AND principal_id=? AND agent_id=?",
      recall_id,
      a.id,
      b.agent_id,
    );
    if (!r) fail(404, "not_found", "Recall not found");
    const allowed = parse(r.memory_ids_json);
    if (
      !Array.isArray(b.used_memory_ids) ||
      b.used_memory_ids.length > 100 ||
      b.used_memory_ids.some((x: any) => !allowed.includes(x))
    )
      fail(
        400,
        "invalid_feedback",
        "Used IDs must belong to authorized recall",
      );
    const used = [...new Set<string>(b.used_memory_ids)];
    const live = this.store.all(
      "SELECT m.id,m.scope FROM json_each(?) ids CROSS JOIN memories m ON m.id=ids.value WHERE m.workspace_id=?",
      JSON.stringify(used), a.workspace_id,
    );
    if (live.length !== used.length || live.some(m=>!read.includes(m.scope) || !write.includes(m.scope)))
      fail(400, "invalid_feedback", "Used IDs must remain available for authorized feedback");
    const e = this.store.one(
      "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id JOIN memory_jobs j ON j.id=e.job_id WHERE e.workspace_id=? AND e.event_id=? AND e.agent_id=? AND e.principal_id=? AND e.thread_id=? AND e.operation='upsert' AND e.status NOT IN ('forgotten','deleted','superseded') AND j.status!='cancelled' AND e.role IN ('assistant','inter_agent') AND e.accepted_at>=? ORDER BY e.accepted_at DESC LIMIT 1",
      a.workspace_id,
      outcome,
      b.agent_id,
      a.id,
      r.thread_id,
      r.created_at,
    );
    if (!e)
      fail(
        400,
        "invalid_feedback",
        "Feedback needs an actual subsequent output/outcome event in the recalled thread",
      );
    if (
      this.store.one(
        "SELECT 1 FROM memory_feedback WHERE recall_id=?",
        recall_id,
      )
    )
      fail(409, "feedback_exists", "Recall already has utility feedback");
    this.store.run(
      "INSERT INTO memory_feedback VALUES (?,?,?,?)",
      recall_id,
      e.id,
      JSON.stringify(used),
      now(),
    );
    for (const memory_id of used)
      this.store.run(
        "UPDATE memories SET last_used_at=?,use_count=use_count+1 WHERE id=?",
        now(),
        memory_id,
      );
    return {
      recall_id,
      used_memory_ids: used,
      reinforced: used.length,
      evidence_added: false,
    };
  }
  retain() {
    const days = Number(setting("RAW_RETENTION_DAYS") ?? 30);
    if (!Number.isFinite(days) || days <= 0) return;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    // Keep only fixed exclusion, audience and completeness flags. Erasing
    // a machine envelope must not promote its legacy support to speech.
    const expire = `UPDATE memory_events SET content=NULL,metadata_json=CASE
        WHEN id IN (SELECT value FROM json_each(?)) THEN
          CASE WHEN role IN ('assistant','inter_agent') AND json_extract(metadata_json,'$.conversation_audience') IN ('agent','thread')
            THEN json_object('type','automatic_status','conversation_audience',json_extract(metadata_json,'$.conversation_audience'))
            ELSE '{"type":"automatic_status"}' END
        WHEN role='user' AND author_id='alex' AND companion_curation=1 AND (
          ${partialStatementSQL("metadata_json")}
          OR (content IS NOT NULL AND EXISTS (
            SELECT 1 FROM memory_supports s CROSS JOIN memories m ON m.id=s.memory_id
            WHERE s.event_pk=memory_events.id AND m.scope='agent:'||memory_events.agent_id
              AND m.kind='assertion' AND length(s.excerpt) BETWEEN 1 AND 360 AND s.excerpt<>memory_events.content)))
        THEN json_object('atlas_partial_statement',1)
        -- Expiry must not make a clipped episode look like the whole
        -- message. Only retention writes this bit, after comparing raw
        -- content. No client-supplied completeness claim is sufficient.
        WHEN companion_curation=1 AND ((role='user' AND author_id='alex')
          OR (role='assistant' AND author_id='agent:'||agent_id AND NOT ${partialStatementSQL("metadata_json")}
            AND coalesce(json_extract(metadata_json,'$.conversation_audience'),'agent')='agent')) THEN
          nullif(json_patch(
            CASE WHEN role='assistant' AND json_extract(metadata_json,'$.conversation_audience')='agent'
              THEN '{"conversation_audience":"agent"}' ELSE '{}' END,
            json_object('atlas_complete_episode',CASE WHEN content IS NULL THEN
              CASE WHEN json_extract(metadata_json,'$.atlas_complete_episode') IN (0,1)
                THEN json_extract(metadata_json,'$.atlas_complete_episode') END
            ELSE (
              SELECT min(s.excerpt=memory_events.content)
              FROM memory_supports s CROSS JOIN memories m ON m.id=s.memory_id
              WHERE s.event_pk=memory_events.id AND m.scope='agent:'||memory_events.agent_id
                AND m.kind='episode' AND length(s.excerpt) BETWEEN 1 AND 360
                AND ((m.predicate IN ('shared_experience','personal_moment') AND s.excerpt=m.object)
                  -- A two-sentence position needs a whole reply even though
                  -- the object contains only its verbatim reason.
                  OR (memory_events.role='assistant' AND m.predicate IN ('agent_favors','agent_opposes')
                    AND (instr(s.excerpt,'. ') OR instr(s.excerpt,'! '))))
            ) END)), '{}')
        WHEN role IN ('assistant','inter_agent') AND json_extract(metadata_json,'$.conversation_audience') IN ('agent','thread')
        THEN json_object('conversation_audience',json_extract(metadata_json,'$.conversation_audience')) END
        WHERE id IN (SELECT value FROM json_each(?))`;
    // Inspect the full original message with the intake classifier. Page
    // the raw data and keep source/job eligibility atomic with each update.
    this.store.transaction(() => {
      const checked=new Set<string>();
      let after = 0;
      while (true) {
        const batch = this.store.all(
          `SELECT rowid AS seq,id,operation,role,author_id,content,metadata_json,companion_curation FROM memory_events
           WHERE rowid>? AND reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1) AND accepted_at<?
             -- A worker checks expiry on every completed chunk. Skip only the
             -- exact flags already emitted above, never arbitrary metadata.
             AND (content IS NOT NULL OR (metadata_json IS NOT NULL AND (
               operation<>'upsert' OR role='tool' OR metadata_json NOT IN (
                 '{"atlas_partial_statement":1}', '{"atlas_complete_episode":0}', '{"atlas_complete_episode":1}',
                 '{"conversation_audience":"agent"}', '{"conversation_audience":"thread"}',
                 '{"conversation_audience":"agent","atlas_complete_episode":0}',
                 '{"conversation_audience":"agent","atlas_complete_episode":1}',
                 '{"type":"automatic_status"}', '{"type":"automatic_status","conversation_audience":"agent"}',
                 '{"type":"automatic_status","conversation_audience":"thread"}'
               ))))
             AND (status IN ('processed','superseded','deleted') OR (status='captured' AND role='tool'))
             AND NOT EXISTS(SELECT 1 FROM memory_jobs j WHERE j.event_pk=memory_events.id AND j.status IN ('queued','running','retry','failed'))
           ORDER BY rowid LIMIT 32`,
          after, cutoff,
        );
        if (!batch.length) break;
        const notices = batch.filter(e => e.operation === "upsert" && communicationRole(e.role) && automaticStatusNotification(e));
        const retiring=batch.map(e=>e.id);
        if (batch.some(e=>e.companion_curation===1 && e.content))
          preserveViewExclusions(this.store,retiring,{operation:"retention",cutoff,checked});
        this.store.run(expire, JSON.stringify(notices.map(e => e.id)), JSON.stringify(retiring));
        after = batch.at(-1).seq;
      }
    });
  }
}

export class MemoryWorker {
  memory: Memory;
  constructor(
    public store: Store,
    public inference: MemoryInference = new Inference(),
    public lease_ms = 120_000,
  ) {
    this.memory = new Memory(store, inference);
  }
  async callJev(j: any, request: () => Promise<any>) {
    const permit = beginJevRequest(this.store);
    if (!permit.allowed)
      throw new ApiError(503, 'jev_circuit_open', 'JEV provider hold is active', false);
    try {
      const result = await request();
      if (permit.probeToken) providerRequestSucceeded(this.store, 'jev', permit.probeToken);
      return result;
    } catch (error) {
      if (isJevPayment(error)) recordProviderHold(this.store, 'jev', error);
      if (permit.probeToken) releaseProviderProbe(this.store, 'jev', permit.probeToken);
      throw error;
    }
  }
  claim() {
    return claimMemoryJob(this.store, this.lease_ms);
  }
  live(j: any) {
    const e = this.store.one(
      "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id JOIN memory_jobs j ON j.event_pk=e.id JOIN credentials c ON c.id=e.credential_id AND c.revoked_at IS NULL WHERE j.id=? AND j.status='running' AND j.lease_token=? AND j.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1) AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1) AND e.operation='upsert' AND e.role IN ('user','assistant','inter_agent')",
      j.id,
      j.lease_token,
    );
    if (!e) return null;
    const a = this.store.one(
      "SELECT p.*,c.id AS credential_id FROM principals p JOIN credentials c ON c.principal_id=p.id WHERE c.id=? AND c.revoked_at IS NULL",
      e.credential_id,
    );
    if (!a) return null;
    try {
      const scopes = this.memory.authorize(a, e.agent_id, "write");
      return { e, a, scopes };
    } catch {
      return null;
    }
  }
  async runOnce() {
    const j = this.claim();
    if (!j) return false;
    const hb = setInterval(
      () =>
        this.store.run(
          "UPDATE memory_jobs SET lease_until=? WHERE id=? AND lease_token=? AND status='running'",
          Date.now() + this.lease_ms,
          j.id,
          j.lease_token,
        ),
      Math.max(10, this.lease_ms / 3),
    );
    try {
      const live = this.live(j);
      if (!live) {
        this.finish(j, "cancelled");
        return true;
      }
      const { e, a } = live;
      const reads = this.memory.authorize(a, e.agent_id, "read");
      const context = sourceConversation(this.store,e,reads);
      const allowed = (grants:string[]) => context.guest ? grants.filter(g=>g===own(e.agent_id)) : grants;
      const readable = allowed(reads), scopes = allowed(live.scopes);
      const auditPrevious = this.memory.auditPrevious(e, readable, 5);
      const curateCompanion = context.companionCuration;
      const auditState = { ...auditorState(e, auditPrevious), ...(curateCompanion ? {companion_curation:true} : {}) };
      if (automaticStatusNotification(e)) {
        const result = { choice:'noise', confidence:1, model:'automatic_status_boundary', elapsed_ms:0 };
        const proof = admissionProof('automatic_status_boundary',j,e,auditPrevious,result);
        this.store.transaction(() => {
          if (!this.live(j)) return;
          if (!this.store.one('SELECT 1 FROM memory_event_admissions WHERE job_id=?',j.id))
            this.store.run('INSERT INTO memory_event_admissions VALUES (?,?,?,?,?,?,?,?)',j.id,e.id,result.choice,result.model,result.confidence,proof,result.elapsed_ms,now());
          this.store.run("UPDATE memory_events SET status='captured',processed_at=NULL WHERE id=?",e.id);
          this.finish(j,'skipped');
        });
        return true;
      }
      let admission = this.store.one('SELECT * FROM memory_event_admissions WHERE job_id=?', j.id);
      if (!admission && this.inference.audit) {
        let result: any;
        try { result = await this.callJev(j, () => this.inference.audit!(auditState)); }
        catch (error) {
          if (error instanceof ApiError && error.code === 'jev_unconfigured') throw error;
          result = { choice:'unavailable', confidence:0, probabilities:{}, model:error instanceof ApiError?error.code:'jev_unavailable', elapsed_ms:0 };
        }
        if (result) {
          if (!['durable_candidate','session_episode','session_context','noise','uncertain','unavailable'].includes(result.choice))
            fail(503,'jev_invalid_decision','JEV admission decision is invalid',true);
          const proof = admissionProof('admission',j,e,auditPrevious,result);
          admission = { decision: result.choice, model: result.model, confidence: result.confidence, proof_sha256: proof, elapsed_ms: result.elapsed_ms };
          this.store.transaction(() => {
            if (!this.live(j)) return;
            this.store.run('INSERT INTO memory_event_admissions VALUES (?,?,?,?,?,?,?,?)',j.id,e.id,result.choice,result.model,result.confidence,proof,result.elapsed_ms,now());
            if (['session_context','noise'].includes(result.choice) && !auditState.latest.content_truncated) {
              this.store.run("UPDATE memory_events SET status='captured',processed_at=NULL WHERE id=?",e.id);
              this.finish(j,'skipped');
            }
          });
        }
      }
      if (admission && ['session_context','noise'].includes(admission.decision) && !auditState.latest.content_truncated) return true;
      if (!this.live(j)) return this.cancel(j);
      const started = performance.now();
      const offset = this.store.one("SELECT offset_chars FROM memory_chunk_progress WHERE event_pk=?", e.id)?.offset_chars ?? 0;
      const content: string = e.content ?? "";
      let end = Math.min(content.length, offset + 6000);
      // Prefer a coherent paragraph/sentence boundary; pathological single-line
      // events still advance. UTF-16 cursor is internal, never a source revision.
      if (end < content.length) {
        const region = content.slice(offset + 3000, end);
        const boundary = Math.max(region.lastIndexOf("\n"), region.lastIndexOf(". "));
        if (boundary >= 0) end = offset + 3000 + boundary + 1;
        if (/[\uD800-\uDBFF]/.test(content[end - 1] ?? "")) end--;
      }
      const recent = this.store.all(
        "SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1) AND e.workspace_id=? AND e.agent_id=? AND e.thread_id=? AND e.accepted_at<=? AND e.rowid<(SELECT rowid FROM memory_events WHERE id=?) AND e.role IN ('user','assistant','inter_agent') AND e.content IS NOT NULL AND e.status NOT IN ('forgotten','deleted','superseded') ORDER BY e.accepted_at DESC,e.rowid DESC LIMIT 2",
        e.workspace_id, e.agent_id, e.thread_id, e.accepted_at, e.id,
      ).filter(x => context.local(x) && this.memory.visibleEvent(x, e.agent_id, readable)).reverse();
      const candidates = this.memory.candidates(e.workspace_id, readable, content.slice(offset, end) + " " + recent.map(x => x.content.slice(-600)).join(" "), undefined, undefined, context)
        .filter(c => episodeVisible(c,e));
      const continuityIds = [e.id, ...recent.map(x => x.id)];
      const continuity = this.store.all(`SELECT DISTINCT m.* FROM memories m JOIN memory_supports s ON s.memory_id=m.id WHERE m.workspace_id=? AND m.scope IN (${readable.map(() => "?").join(",")}) AND s.event_pk IN (${continuityIds.map(() => "?").join(",")}) ORDER BY m.recorded_from DESC,m.id LIMIT 8`, e.workspace_id, ...readable, ...continuityIds);
      for (const m of continuity) {
        if ((!curateCompanion && isCompanionPredicate(m.predicate)) ||
            candidates.some(c => c.id === m.id) || !context.visible(m)) continue;
        const supports = this.memory.communicationSupport(m);
        if (!supports.length || !episodeVisible({predicate:m.predicate,supports},e)) continue;
        candidates.push({ id: m.id, scope: m.scope, kind: m.kind, subject: m.subject, predicate: m.predicate, object: m.object, version: m.version, valid_from: m.valid_from, valid_to: m.valid_to, derived: m.derived,
          ...this.memory.candidateEntityMetadata(m,context),
          supports, changes: activeChanges(this.store,m.id).map(({type,effective_at,replacement_id})=>({type,effective_at,replacement_id})),
          lineage: this.store.all("SELECT parent_id,parent_version FROM memory_lineage WHERE child_id=?", m.id) });
      }
      candidates.splice(12);
      let graphArea: string | null = null;
      const routedCandidateIds: string[] = [];
      if (this.inference.routeGraphArea && candidates.length) {
        const areas = candidates.slice(0,8).map((c,index)=>({id:`area_${index}`,label:`${c.scope}: ${c.subject} (${c.kind})`.slice(0,240),scope:c.scope,subject:c.subject}));
        let result: any;
        try { result = await this.callJev(j, () => this.inference.routeGraphArea!({state:auditState,areas:areas.map(({id,label})=>({id,label}))})); }
        catch (error) { result = { choice:'unavailable', confidence:0, probabilities:{}, model:error instanceof ApiError?error.code:'jev_unavailable', elapsed_ms:0 }; }
        if (result) {
          const valid = new Set([...areas.map(a=>a.id),'none','uncertain','unavailable']);
          if (!valid.has(result.choice)) fail(503,'jev_invalid_decision','JEV graph-area decision is invalid',true);
          graphArea = result.choice === 'unavailable' ? 'uncertain' : result.choice;
          const proof = admissionProof('graph_area',j,e,auditPrevious,result,areas.map(({id,label})=>({id,label})));
          this.store.transaction(() => {
            if (!this.live(j)) return;
            const route = routeRecord('graph_area',result.choice,result,proof);
            this.store.run('INSERT INTO memory_jev_routes VALUES (?,?,?,?,?,?,?,?,?,?,?)',id('jevroute'),j.id,e.id,route.kind,route.target_id,route.decision,route.model,route.confidence,route.proof_sha256,route.elapsed_ms,now());
          });
          if (result.choice !== 'uncertain' && result.choice !== 'none' && result.choice !== 'unavailable') {
            const selected = areas.find(a=>a.id===result.choice)!;
            candidates.sort((a,b)=>Number(b.scope===selected.scope&&b.subject===selected.subject)-Number(a.scope===selected.scope&&a.subject===selected.subject));
          }
        }
      }
      if (this.inference.auditRelationship && candidates.length) {
        const evaluated = candidates.slice(0,Math.min(6,candidates.length));
        const settled = await Promise.allSettled(evaluated.map(c=>this.callJev(j, () => this.inference.auditRelationship!({...auditState,candidate:{id:c.id,scope:c.scope,subject:c.subject,predicate:c.predicate,object:c.object,valid_from:c.valid_from,valid_to:c.valid_to}}))));
        const results = settled.map((result:any) => result.status === 'fulfilled' ? result.value : { choice:'unavailable', confidence:0, probabilities:{}, model:result.reason instanceof ApiError?result.reason.code:'jev_unavailable', elapsed_ms:0 });
        const rejected = new Set<string>();
        this.store.transaction(() => {
          if (!this.live(j)) return;
          for (let index=0;index<evaluated.length;index++) {
            const c=evaluated[index],result=results[index];
            if (!result) { routedCandidateIds.push(c.id); continue; }
            if (!['relevant','irrelevant','uncertain','unavailable'].includes(result.choice)) fail(503,'jev_invalid_decision','JEV relationship decision is invalid',true);
            const proof=admissionProof('relationship',j,e,auditPrevious,result,{id:c.id,scope:c.scope});
            const route=routeRecord('relationship',c.id,result,proof);
            this.store.run('INSERT INTO memory_jev_routes VALUES (?,?,?,?,?,?,?,?,?,?,?)',id('jevroute'),j.id,e.id,route.kind,route.target_id,route.decision,route.model,route.confidence,route.proof_sha256,route.elapsed_ms,now());
            if (result.choice==='irrelevant') rejected.add(c.id); else routedCandidateIds.push(c.id);
          }
        });
        if (rejected.size) for (let index=candidates.length-1;index>=0;index--) if (rejected.has(candidates[index].id)) candidates.splice(index,1);
      }
      if (!this.live(j)) return this.cancel(j);
      const knownRowid = this.store.one("SELECT COALESCE(MAX(rowid),0) AS n FROM memories").n;
      const cadence = positiveSetting("CONSOLIDATE_EVERY", 16);
      const processed = this.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE workspace_id=? AND status='processed' AND reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)", e.workspace_id).n;
      // Full roots, metadata and original content remain durable. The curator
      // sees only the focused fragment plus explicitly explanatory continuity.
      const input = {
        schema_version: 1, consolidation_due: candidates.length >= 3 && (processed + 1) % cadence === 0,
        jev: { admission: admission?.decision ?? 'not_evaluated', graph_area: graphArea, routed_candidate_ids: routedCandidateIds, source_excerpt_truncated: auditState.latest.content_truncated,
          session_contract: admission?.decision === 'session_episode' ? 'JEV suggests a session-scoped episode. Independently decide durable/session/history/correction/noise; do not globalize a session-local instruction unless the source explicitly supports a standing preference.' : null },
        system_prompt: guestPrompt(this.inference.reconcile ? extractPrompt(curateCompanion) : curatePrompt(curateCompanion),e),
        event: { event_id: e.event_id, agent_id: e.agent_id, role: e.role, author_id: e.author_id,
          occurred_at: e.occurred_at, observed_at: e.observed_at, content: content.slice(offset, end),
          metadata_excerpt: e.metadata_json?.slice(0,400) ?? null, metadata_truncated: (e.metadata_json?.length ?? 0)>400,
          chunk: { start: offset, end, total_chars: content.length, previous_context: content.slice(Math.max(0, offset - 500), offset) } },
        recent_events: recent.map(x => ({ event_id: x.event_id, client_id: x.client_id, role: x.role, author_id: x.author_id,
          occurred_at: x.occurred_at, content: x.content.slice(-800), context_truncated: x.content.length > 800 })),
        candidates: candidates.filter(c=>!this.inference.reconcile||c.supports.some(s=>s.occurred_at<=e.occurred_at)).map(({supports, ...c}) => ({ ...c,
          sources: supports.slice(0, 2).map(s => ({ event_id: s.event_id, role: s.role, author_id: s.author_id })) })),
        allowed_scopes: scopes,
      };
      const inputBudget = Math.min(4096, positiveSetting("CURATION_INPUT_TOKENS", 4096));
      // Leave room for each extracted atom plus its source in later phases.
      // This changes fragment size, never durable source custody/admission.
      const extractionBudget = this.inference.reconcile ? Math.min(inputBudget,Math.max(memoryTokens(input.system_prompt)+512,Math.floor(inputBudget/2))) : inputBudget;
      const reconciliationScopes = new Set<string>();
      const checkedPrompts=new Set<(typeof recent)[number]>();
      const contextCurrent = () => {
        const current = this.live(j);
        if (!current) return false;
        context.reset();
        const reads = this.memory.authorize(a, e.agent_id, "read");
        const includedRecent = recent.filter(x=>input.recent_events.some(
          sent=>sent.client_id===x.client_id && sent.event_id===x.event_id,
        ));
        for (const prompt of checkedPrompts) if (!includedRecent.includes(prompt)) includedRecent.push(prompt);
        if (
          guestOrigin(this.store,e)!==context.guest ||
          scopes.some((scope) => !current.scopes.includes(scope)) ||
          [...reconciliationScopes].some(scope=>!reads.includes(scope)) ||
          candidates.filter(c => input.candidates.some(sent => sent.id === c.id)).some((c) => !reads.includes(c.scope)) ||
          includedRecent.some((x) => !context.local(x) || !this.memory.visibleEvent(x, e.agent_id, reads))
        ) fail(409, "curation_context_changed", "Memory grants changed", true);
        for (const old of [e, ...includedRecent])
          if (!this.memory.eventCurrent(old))
            fail(409, "curation_context_changed", "Context revision changed", true);
        for (const old of candidates.filter(c => input.candidates.some(sent => sent.id === c.id))) {
          const c = this.store.one("SELECT * FROM memories WHERE id=?", old.id);
          const changes = activeChanges(this.store,old.id).map(({type,effective_at,replacement_id})=>({type,effective_at,replacement_id}));
          if (
            !c || !context.visible(c) || c.version !== old.version ||
            canonical(changes) !== canonical(old.changes) ||
            canonical(this.memory.communicationSupport(c)) !== canonical(old.supports)
          ) fail(409, "curation_context_changed", "Candidate changed during curation", true);
        }
        return true;
      };
      while (
        input.candidates.length &&
        (await budgetTokens(JSON.stringify(input))) > extractionBudget
      )
        input.candidates.pop();
      while (
        input.recent_events.length &&
        (await budgetTokens(JSON.stringify(input))) > extractionBudget
      )
        input.recent_events.shift();
      while ((await budgetTokens(JSON.stringify(input))) > extractionBudget && input.event.content.length > 64) {
        input.event.content = input.event.content.slice(0, Math.floor(input.event.content.length * 0.8));
        if (/[\uD800-\uDBFF]/.test(input.event.content.at(-1) ?? "")) input.event.content = input.event.content.slice(0, -1);
        end = offset + input.event.content.length;
        input.event.chunk.end = end;
      }
      const inputTokens = await budgetTokens(JSON.stringify(input));
      if (inputTokens > extractionBudget) fail(503, "curation_budget_too_small", "Configured window cannot fit curator framing", false);
      const included = candidates.filter(c => input.candidates.some(sent => sent.id === c.id));
      // No provider sees stale/forgotten input after a cooperative packing yield.
      if (!contextCurrent()) return this.cancel(j);
      const curated = await this.inference.curate(input);
      providerRequestSucceeded(this.store, 'luna', j.lease_token);
      const result = validateDecisions(curated);
      if (!contextCurrent()) return this.cancel(j);
      if (!this.live(j)) return this.cancel(j);
      const stillReadable = allowed(this.memory.authorize(a, e.agent_id, "read"));
      if (candidates.some((c) => !stillReadable.includes(c.scope)))
        fail(
          409,
          "curation_context_changed",
          "Read grants changed during inference",
          true,
        );
      const proposed = result.decisions
        .filter((d) => d.kind !== 'nothing')
        .filter((d) => !isCompanionPredicate(d.predicate!) || curateCompanion && companionPredicates.includes(d.predicate!))
        .map((d) => decisionAfterOperationalFilter(d, e))
        .filter((d): d is Decision => d !== null);
      this.validate(proposed, e, scopes, included);
      // An earlier chunk can establish that a passage is fictional, quoted
      // or withdrawn. The decision needs both local and whole-event support.
      const supported = proposed.filter(d => companionEpisodeAllowed(d, e) &&
        (content === input.event.content || companionEpisodeAllowed(d, input.event)));
      // A dictated reply may be grammatical first-person speech. Verify
      // even a context row trimmed from the model's input before using
      // it as a veto. Keep it under the same through-commit checks.
      let nonempty=supported;
      if (supported.some(d=>viewpointPredicates.includes(d.predicate!))) {
        const prior=stillReadable.includes(own(e.agent_id)) ? viewPredecessor(this.store,e,id=>{
          // The original request may precede a short acknowledgment and
          // permission to continue, or an intervening inter-agent turn.
          const row=recent.find(x=>x.id===id) ?? this.store.one(
            `SELECT x.* FROM memory_events x JOIN memory_heads h ON h.event_pk=x.id
             WHERE x.id=? AND x.workspace_id=? AND x.agent_id=? AND x.thread_id=? AND x.reset_epoch=?
               AND x.operation='upsert' AND x.companion_curation=1 AND x.content IS NOT NULL
               AND x.status NOT IN ('forgotten','deleted','superseded')`,
            id,e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch);
          if (!row || row.companion_curation!==1 || !context.local(row) ||
              !this.memory.visibleEvent(row,e.agent_id,stillReadable)) return null;
          checkedPrompts.add(row);
          return row;
        }) : null;
        if (prior && !contextCurrent()) return this.cancel(j);
        nonempty=supported.filter(d=>!viewpointPredicates.includes(d.predicate!) || !directedView(prior,d));
      }
      if (e.role==="assistant" && nonempty.some(d=>d.predicate==="shared_experience" && d.object===e.content) &&
          assistantReactions(e.content,e.agent_id).length) {
        const prior=stillReadable.includes(own(e.agent_id)) ? viewPredecessor(this.store,e,recent,true) : null;
        if (prior) checkedPrompts.add(prior);
        if (!contextCurrent()) return this.cancel(j);
        if (directedReaction(prior,e.content))
          nonempty=nonempty.filter(d=>d.predicate!=="shared_experience" || d.object!==e.content);
      }
      for(const d of nonempty)if(stillReadable.includes(d.scope!))reconciliationScopes.add(d.scope!);
      const reconciled = this.inference.reconcile && nonempty.length
        ? await this.reconcileFragment(e, nonempty, candidates, input.event, input.recent_events, inputBudget, contextCurrent,stillReadable)
        : null;
      const embedding = await this.inference.embed(
        nonempty.map((d) => `${d.subject} ${d.predicate} ${d.object}`),
      );
      this.store.transaction(() => {
        const current = this.live(j);
        if (!current) return;
        for (const d of nonempty) {
          const labels = [
            d.subject!,
            ...(d.object_entity ? [d.object!] : []),
            ...(d.entity_aliases ?? []).flatMap((x) => [
              x.canonical,
              ...x.aliases,
            ]),
          ].map(normalize);
          const added = this.store.one(
            `SELECT 1 FROM memories WHERE rowid>? AND workspace_id=? AND scope=? AND (lower(subject) IN (${labels.map(() => "?").join(",")}) OR lower(object) IN (${labels.map(() => "?").join(",")})) LIMIT 1`,
            knownRowid, e.workspace_id, d.scope, ...labels, ...labels,
          );
          if (added)
            fail(
              409,
              "curation_context_changed",
              "Concurrent related belief requires fresh reconciliation",
              true,
            );
        }
        if (!contextCurrent()) return;
        if (reconciled) this.reconciliationCurrent(reconciled.candidates,context);
        nonempty.forEach((d, i) => {
          const disposition = reconciled?.items[i];
          const changes=disposition?.changes??(disposition?.change?[disposition.change]:[]);
          const changed = changes.length ? {...d,change:changes[0]} : d;
          const memoryId = this.apply(
            { ...e, content: input.event.content },
            changed,
            embedding.vectors[i],
            embedding.model,
            this.memory.authorize(a, e.agent_id, "read"),
          );
          for(const change of changes.slice(1))this.apply({...e,content:input.event.content},{...d,change},embedding.vectors[i],embedding.model,this.memory.authorize(a,e.agent_id,'read'));
          if (disposition) this.applyReconciliation(j,e,memoryId,disposition,reconciled!.candidates);
        });
        this.store.run("INSERT INTO memory_curation_metrics VALUES (?,?,?,?,?,?,?,?,?,?,?)", j.id, e.id, offset, end, inputTokens, Buffer.byteLength(JSON.stringify(input)), input.candidates.length, input.recent_events.length, nonempty.length, performance.now() - started, now());
        if (end < content.length) {
          this.store.run("INSERT INTO memory_chunk_progress VALUES (?,?) ON CONFLICT(event_pk) DO UPDATE SET offset_chars=excluded.offset_chars", e.id, end);
          // Successful chunk is atomically checkpointed with its selected graph
          // facts. A crash/retry never restarts already committed fragments.
          this.store.run("UPDATE memory_jobs SET status='queued',attempts=0,available_at=?,created_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?", Date.now(), now(), j.id, j.lease_token);
        } else {
          this.store.run("DELETE FROM memory_chunk_progress WHERE event_pk=?", e.id);
          this.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?", now(), e.id);
          this.finish(j, "succeeded");
        }
      });
      if (
        !this.live(j) &&
        this.store.one("SELECT status FROM memory_jobs WHERE id=?", j.id)
          ?.status === "running"
      )
        this.finish(j, "cancelled");
      this.memory.retain();
    } catch (error) {
      if (isLunaCapacity(error)) {
        const holdUntil = recordProviderHold(this.store, 'luna', error);
        this.store.run(
          "UPDATE memory_jobs SET status='retry',attempts=MAX(0,attempts-1),error_code=?,available_at=?,completed_at=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",
          error.code, holdUntil, j.id, j.lease_token,
        );
        return true;
      }
      releaseProviderProbe(this.store, 'luna', j.lease_token);
      const retryable = error instanceof ApiError && error.retryable;
      const status =
        retryable && j.attempts < j.max_attempts ? "retry" : "failed";
      this.store.run(
        "UPDATE memory_jobs SET status=?,error_code=?,available_at=?,completed_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",
        status,
        error instanceof ApiError ? error.code : "curation_error",
        Date.now() + Math.min(30_000, 250 * 2 ** j.attempts),
        status === "failed" ? now() : null,
        j.id,
        j.lease_token,
      );
    } finally {
      clearInterval(hb);
    }
    return true;
  }
  reconciliationCurrent(candidates: any[],context?:SourceConversation) {
    context?.reset();
    for (const old of candidates) {
      const current = this.store.one('SELECT * FROM memories WHERE id=?',old.id);
      const changes = activeChanges(this.store,old.id).map(({type,effective_at,replacement_id})=>({type,effective_at,replacement_id}));
      if (!current || (context && !context.visible(current)) || current.version!==old.version || canonical(this.memory.communicationSupport(current))!==canonical(old.supports) || canonical(changes)!==canonical(old.changes))
        fail(409,'curation_context_changed','Reconciliation evidence changed',true);
    }
  }
  claimGroupTargets(targets:string[],candidates:any[]) {
    // Only explicit, live semantic-duplicate audit is equivalence proof.
    // Generic superseded (which can decompose a compound) is NOT equivalence.
    const byId=new Map(candidates.map(c=>[c.id,c])),links=new Map<string,Set<string>>();
    if(!byId.size)return targets;
    const rows=this.store.all(`SELECT r.memory_id,r.disposition_json,e.event_id,e.client_id,e.revision FROM memory_reconciliations r JOIN memory_events e ON e.id=r.event_pk JOIN memory_heads h ON h.event_pk=e.id WHERE r.memory_id IN (${[...byId].map(()=>'?').join(',')})`,...[...byId.keys()]);
    for(const row of rows){
      const c=byId.get(row.memory_id)!;
      if(!c.supports.some((s:any)=>s.event_id===row.event_id&&s.client_id===row.client_id&&s.revision===row.revision))continue;
      for(const other of parse(row.disposition_json,{}).duplicate_ids??[]){
        if(!byId.has(other)||byId.get(other)!.scope!==c.scope)continue;
        for(const [a,b] of [[c.id,other],[other,c.id]]){const edges=links.get(a)??new Set<string>();edges.add(b);links.set(a,edges);}
      }
    }
    const result=new Set(targets),queue=[...targets];
    for(const target of queue)for(const other of links.get(target)??[])if(!result.has(other)){result.add(other);queue.push(other);}
    return [...result];
  }
  async reconcileFragment(e: any, ds: Decision[], prior: any[], event: any, recent: any[], budget: number, live: ()=>boolean,readable:string[]) {
    const context = sourceConversation(this.store,e,readable);
    const items: Reconciliation[] = [], snapshots = new Map<string,any>();
    for (let index=0;index<ds.length;index++) {
      let d=ds[index];
      // Indexed relation lookup, not whole graph/pending transcript. Include
      // opposite/inverse wording via the current source and exact identities.
      const relationRank=(c:any)=>3*relevance(d.predicate!.replaceAll('_',' '),c.predicate.replaceAll('_',' '))+relevance(`${d.subject} ${d.object}`,`${c.subject} ${c.object}`);
      const pool = readable.includes(d.scope!) ? [...prior,...this.memory.candidates(e.workspace_id,[d.scope!],`${d.subject} ${d.predicate} ${d.object}`,24,relationRank,context),...this.memory.candidates(e.workspace_id,[d.scope!],event.content,24,relationRank,context)] : [];
      const unique=[...new Map(pool.filter(c=>c.scope===d.scope && relatedEpisode(d,c,e)).map(c=>[c.id,c])).values()];
      unique.sort((a,b)=>relationRank(b)-relationRank(a)||a.id.localeCompare(b.id));
      const remaining=unique.slice(),batches:Reconciliation[]=[];
      do {
      // Drain bounded indexed evidence windows. Packing can defer candidates,
      // never silently discard a retained original or normalized representation.
      const window=remaining.slice(0,4);
      const sources=new Map<string,any>();
      const input:any={schema_version:1,task_schema:'atlas-reconciliation-v2',phase:'reconcile',system_prompt:RECONCILE_PROMPT,event,recent_events:recent,
        response_contract:{decisions:[],item_indices:[0],assessments:'REQUIRED exactly one {id,disposition} per supplied candidate; disposition relative to incoming, not another candidate; effective_at only for later_*',dispositions:['duplicate','state_change','correction','retraction','conflict','superseded','later_state_change','later_correction','later_retraction','unaffected'],start_basis:'For historical candidates, assess explicit_source|event_default|unknown from original support; owned through a date supplies no historical start'},
        incoming:[d],source_relations:ds.filter(x=>x.scope===d.scope).map(x=>({subject:x.subject,predicate:x.predicate,object:x.object,valid_from:x.valid_from,valid_to:x.valid_to})),candidates:window.map(c=>({id:c.id,scope:c.scope,subject:c.subject,predicate:c.predicate,object:c.object,kind:c.kind,valid_from:c.valid_from,valid_to:c.valid_to,changes:c.changes,
          subject_entity_id:c.subject_entity_id,object_entity:c.object_entity,object_entity_id:c.object_entity_id,subject_types:c.subject_types,object_types:c.object_types,relationship_topics:c.relationship_topics,
          sources:c.supports.slice(0,2).map((s:any)=>{const key=`${s.client_id}:${s.event_id}@${s.revision}`;sources.set(key,{key,event_id:s.event_id,role:s.role,author_id:s.author_id,occurred_at:s.occurred_at,excerpt:s.excerpt?.slice(0,600)});return key;})})),sources:[...sources.values()]};
      const trimSources=()=>{const ids=new Set(input.candidates.map((c:any)=>c.id));const keys=new Set(input.candidates.flatMap((c:any)=>c.sources));input.sources=input.sources.filter((s:any)=>keys.has(s.key));if(input.candidate_identities)input.candidate_identities=input.candidate_identities.filter((b:any)=>ids.has(b.id));};
      const identityInput=()=>({...input,task_schema:'atlas-identity-v1',phase:'identity',system_prompt:guestPrompt(IDENTITY_PROMPT,e),response_contract:identityResponseContract(d)});
      // Pack the actual larger phase, not an assumption about prompt lengths.
      const phaseTokens=async()=>Math.max(await budgetTokens(JSON.stringify(input)),this.inference.resolveEntities?await budgetTokens(JSON.stringify(identityInput())):0);
      while (input.candidates.length && await phaseTokens()>budget) {input.candidates.pop();trimSources();}
      while(input.recent_events.length && await phaseTokens()>budget)input.recent_events=input.recent_events.slice(1);
      // Very dense fragments still reconcile one atomic relation at a time.
      // Without the complete siblings, no compound refinement is permitted.
      let completeRelations=true;
      if(await phaseTokens()>budget){input.source_relations=[{subject:d.subject,predicate:d.predicate,object:d.object,valid_from:d.valid_from,valid_to:d.valid_to}];completeRelations=false;}
      if(await phaseTokens()>budget)fail(503,'curation_budget_too_small','Reconciliation framing exceeds input window',false);
      let included=unique.filter(c=>input.candidates.some((s:any)=>s.id===c.id));
      if(!live())fail(409,'curation_context_changed','Source changed',true);
      this.reconciliationCurrent(included,context);
      if(this.inference.resolveEntities && !companionPredicates.includes(d.predicate!)){
        const identity=await this.inference.resolveEntities(identityInput());
        if(!live())fail(409,'curation_context_changed','Source changed',true);
        this.reconciliationCurrent(included,context);
        const identityDecision=resolvedIdentity(identity,d,included,{event,recent,sources:input.sources});
        if (!validGuestRole(identityDecision,e) || isGuestSubject(identityDecision.subject)!==isGuestSubject(d.subject))
          fail(503,"invalid_identity","A speaker role cannot be reassigned",true);
        d=identityDecision;
        ds[index]=d;
        input.incoming=[d];input.identity_aliases=d.entity_aliases;
        input.candidate_identities=candidateIdentities(identity,d,included,{event,recent,sources:input.sources});
        // Preserve a guest's literal subject across identity and reconciliation.
        // An unchanged binding is redundant and must not create an alias.
        input.candidate_identities=input.candidate_identities.filter((binding:any)=>{
          const prior=included.find(c=>c.id===binding.id);
          if (reservedRole(binding.object) || reservedRole(binding.subject) && !isGuestSubject(prior?.subject))
            fail(503,"invalid_identity","A speaker role cannot name an entity",true);
          if (!isGuestSubject(prior?.subject)) return true;
          if ((binding.subject && !isGuestSubject(binding.subject)) || binding.object)
            fail(503,"invalid_identity","A speaker role cannot be reassigned",true);
          return false;
        });
        input.candidates=input.candidates.map((c:any)=>{
          const binding=input.candidate_identities.find((b:any)=>b.id===c.id);
          return binding ? {...c,original_subject:c.subject,original_object:c.object,subject:binding.subject??c.subject,object:binding.object??c.object} : c;
        });
        for(const c of included)snapshots.set(c.id,c);
        while(input.candidates.length&&await budgetTokens(JSON.stringify(input))>budget){input.candidates.pop();trimSources();}
        if(await budgetTokens(JSON.stringify(input))>budget)fail(503,'curation_budget_too_small','Resolved relation exceeds input window',false);
        included=unique.filter(c=>input.candidates.some((s:any)=>s.id===c.id));
      }
      const result=normalizeReconciliation(validateReconciliations({items:await this.inference.reconcile!(input)},1)[0],d,input.candidates);
      if(!live())fail(409,'curation_context_changed','Source changed',true);
      this.reconciliationCurrent(included,context);
      const allowed=new Map(included.map(c=>[c.id,c]));
      for(const target of [...(result.unaffected_ids??[]),...result.duplicate_ids,...(result.superseded_ids??[]),...(result.change?.target_ids??[]),...(result.unknown_start_ids??[]),...(result.changes??[]).flatMap(c=>c.target_ids),...(result.later_replacements??[]).map(c=>c.id),...(result.superseded_by?[result.superseded_by.id]:[])])
        if(!allowed.has(target))fail(503,'curator_target_violation','Reconciliation target must be supplied same-scope evidence',true);
      // An opposing or undecided position can change or contest a view.
      // Equating it to that view would erase the very distinction it states.
      if(viewpointPredicates.includes(d.predicate!) && result.duplicate_ids.some(id=>allowed.get(id)!.predicate!==d.predicate))
        fail(503,'curator_target_violation','Different positions cannot be duplicate opinions',true);
      for(const target of result.unknown_start_ids??[])
        if(e.role!=='user'&&!allowed.get(target)!.supports.some((s:any)=>s.event_id===e.event_id&&s.client_id===e.client_id))fail(503,'curator_target_violation','Historical precision needs original source authority',true);
      for(const target of result.superseded_ids??[])
        if(!completeRelations||!allowed.get(target)!.supports.some((s:any)=>s.event_id===e.event_id&&s.client_id===e.client_id))fail(503,'curator_target_violation','Representation refinement needs complete original source coverage',true);
      for(const change of [...(result.change?[result.change]:[]),...(result.changes??[])])this.validate([{...d,change}],e,[d.scope!],included);
      for(const replacement of [...(result.superseded_by?[result.superseded_by]:[]),...(result.later_replacements??[])]){
        const t=allowed.get(replacement.id)!;
        // Later source authority cannot be manufactured from an assistant recap.
        if(t.derived || !t.supports.some((s:any)=>s.occurred_at>e.occurred_at))
          fail(503,'curator_time_violation','Later replacement needs supported later original evidence',true);
      }
      for(const c of included)snapshots.set(c.id,c);
      if(window.length&&!included.length)fail(503,'curation_budget_too_small','One retained candidate must fit reconciliation',false);
      batches.push({...result,index,identity_aliases:d.entity_aliases,candidate_identities:input.candidate_identities});
      for(const c of included)remaining.splice(remaining.findIndex(x=>x.id===c.id),1);
      } while(remaining.length);
      const sameScope=[...snapshots.values()].filter(c=>c.scope===d.scope && relatedEpisode(d,c,e));
      const merged=consistentReconciliation(mergeReconciliations(batches,index),ids=>this.claimGroupTargets(ids,sameScope));
      for(const change of merged.changes??[]){
        // Equivalence expands only supplied, source-fenced IDs. Original strict
        // correction/time/lineage validation still applies to every group member.
        this.validate([{...d,change}],e,[d.scope!],sameScope);
      }
      items.push(merged);
    }
    return {items,candidates:[...snapshots.values()]};
  }
  applyReconciliation(j:any,e:any,memoryId:string,r:Reconciliation,candidates:any[]) {
    const add=(event_pk:string,target:string,replacement:string|null,type:string,effective:string)=>{
      if(target===replacement)return;
      this.memory.invalidateChildren(target,'parent_changed');
      if(type==='restored'||!this.store.one('SELECT 1 FROM memory_changes WHERE event_pk=? AND target_id=? AND replacement_id IS ? AND type=? AND effective_at=?',event_pk,target,replacement,type,effective))
        this.store.run('INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)',id('change'),event_pk,target,replacement,type,effective,now());
    };
    const incoming=this.store.one('SELECT * FROM memories WHERE id=?',memoryId);
    for(const binding of r.candidate_identities??[]){
      const c=this.store.one('SELECT * FROM memories WHERE id=?',binding.id);
      const pairs:[string|undefined,string|undefined][]=[[c.subject_id,binding.subject],[this.store.one('SELECT entity_id FROM memory_entity_targets WHERE memory_id=?',c.id)?.entity_id,binding.object]];
      for(const [from,label] of pairs){
        if(!from||!label)continue;
        const to=this.memory.entity(e.workspace_id,label,[],[incoming.scope],e.id,sourceConversation(this.store,e,[incoming.scope])).id;
        if(from!==to&&this.memory.canonicalEntity(e.workspace_id,incoming.scope,to)!==from)
          this.store.run('INSERT OR IGNORE INTO memory_entity_equivalences VALUES (?,?,?,?,?,?)',e.workspace_id,incoming.scope,from,to,e.id,now());
      }
    }
    for(const duplicate of r.duplicate_ids){
      if(duplicate===memoryId)continue;
      // Equivalent representation, not a declaration that the old truth was
      // false. Preserve original supports/roots and all prior invalidations.
      // Semantic equivalence does not authenticate someone else's exact
      // words. Keep differently worded private passages on their own source
      // so forgetting the retelling also removes its text and restores the prior.
      if (!isCompanionPredicate(incoming.predicate) ||
          candidates.some(c=>c.id===duplicate && c.object===incoming.object))
        this.store.run('INSERT OR IGNORE INTO memory_supports SELECT ?,event_pk,roots_json,excerpt FROM memory_supports WHERE memory_id=?',memoryId,duplicate);
      for(const c of activeChanges(this.store,duplicate).filter(c=>!['superseded','restored'].includes(c.type)))
        add(c.event_pk,memoryId,c.replacement_id,c.type,c.effective_at);
      add(e.id,duplicate,memoryId,'superseded',e.occurred_at);
    }
    for(const target of r.superseded_ids??[])add(e.id,target,memoryId,'superseded',e.occurred_at);
    for(const target of r.unknown_start_ids??[])add(e.id,target,null,'start_unknown',e.occurred_at);
    for(const replacement of r.later_replacements??(r.superseded_by?[r.superseded_by]:[])){
      const later=candidates.find(c=>c.id===replacement.id);
      const source=this.store.one(`SELECT e.id FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE s.memory_id=? AND e.occurred_at>? ORDER BY e.occurred_at LIMIT 1`,later.id,e.occurred_at);
      // A later truth disposition applies to every model-selected equivalent
      // old representation, not only the freshly normalized fingerprint.
      for(const target of new Set([memoryId,...r.duplicate_ids]))
        add(source.id,target,later.id,replacement.type,replacement.effective_at);
    }
    // Re-selecting an exact fingerprint chooses this representation again.
    // Format supersession must not form cycles that hide every true prior state.
    // Restoring representation never overrides a correction/retraction/closure.
    const representation=this.store.one("SELECT type FROM memory_changes WHERE target_id=? AND type IN ('superseded','restored') ORDER BY recorded_at DESC,rowid DESC LIMIT 1",memoryId);
    if(representation?.type==='superseded')add(e.id,memoryId,null,'restored',e.occurred_at);
    this.store.run('INSERT INTO memory_reconciliations VALUES (?,?,?,?,?)',j.id,e.id,memoryId,JSON.stringify({...r,prompt_sha256:memoryPromptHash(true,e.companion_curation===1,e)}),now());
  }
  cancel(j: any) {
    this.finish(j, "cancelled");
    return true;
  }
  finish(j: any, status: string) {
    releaseProviderProbe(this.store, 'luna', j.lease_token);
    this.store.run(
      "UPDATE memory_jobs SET status=?,completed_at=?,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",
      status,
      now(),
      j.id,
      j.lease_token,
    );
  }
  validate(ds: Decision[], e: any, scopes: string[], candidates: any[]) {
    const byId = new Map(candidates.map((c) => [c.id, c]));
    let derived = 0;
    for (const d of ds) {
      if (!validGuestRole(d,e)) fail(503,"curator_attribution_violation","A guest self-report requires a literal value and a fixed guest role",true);
      if (isCompanionPredicate(d.predicate!) && !companionPredicates.includes(d.predicate!))
        fail(503,"curator_episode_violation","Unknown spelling of a reserved episode predicate",true);
      if (!scopes.includes(d.scope!))
        fail(
          503,
          "curator_scope_violation",
          "Curator requested an unauthorized graph",
          true,
        );
      if (
        d.evidence_event_ids?.length !== 1 ||
        d.evidence_event_ids[0] !== e.event_id
      )
        fail(
          503,
          "curator_lineage_violation",
          "Curator must cite current event exactly once",
          true,
        );
      if (
        e.role !== "user" &&
        d.kind === "assertion" &&
        d.scope === "user:alex"
      )
        fail(
          503,
          "curator_attribution_violation",
          "Agent/tool claims cannot become Alex preference assertions",
          true,
        );
      if (e.role !== "user" && d.kind === "hypothesis" && d.scope !== own(e.agent_id))
        fail(
          503,
          "curator_attribution_violation",
          "Agent hypotheses stay in the originating agent graph; genuine owner uncertainty may use authorized owner scopes",
          true,
        );
      if ((d.derived_from?.length ?? 0) > 0) {
        if (d.change)
          fail(
            503,
            "curator_lineage_violation",
            "Derived decisions cannot mutate parents",
            true,
          );
        for (const parent of d.derived_from!) {
          const p = byId.get(parent);
          if (!p || p.scope !== d.scope || !relatedEpisode(d,p,e))
            fail(
              503,
              "curator_lineage_violation",
              "Consolidation must cite visible same-scope parents",
              true,
            );
        }
      }
      for (const target of d.change?.target_ids ?? []) {
        const t = byId.get(target);
        if (!t || t.scope !== d.scope || !relatedEpisode(d,t,e))
          fail(
            503,
            "curator_target_violation",
            "Update target must be visible same-scope memory",
            true,
          );
        const sameClaim = normalize(d.subject!) === normalize(t.subject) && normalize(d.predicate!) === normalize(t.predicate) && normalize(d.object!) === normalize(t.object);
        if (d.change!.aspect === "interval" && (!sameClaim || (d.valid_from === t.valid_from && d.valid_to === t.valid_to)))
          fail(503, "curator_interval_correction_invalid", "Interval correction must preserve claim and change its bounds", true);
        if (["correction", "retraction"].includes(d.change!.type) && d.change!.aspect !== "interval" &&
          normalize(d.subject!) === normalize(t.subject) && normalize(d.predicate!) === normalize(t.predicate) && normalize(d.object!) === normalize(t.object))
          fail(503, "curator_correction_repeats_target", "Correction must express corrected or withdrawn truth, not reassert the invalidated claim", true);
        if (d.change!.type === "state_change" && d.valid_from! <= t.valid_from && !t.supports?.some((s:any)=>s.occurred_at<e.occurred_at))
          fail(
            503,
            "curator_time_violation",
            "State reversal must follow target start; use conflict/correction for overlapping evidence",
            true,
          );
      }
    }
  }
  apply(
    e: any,
    d: Decision,
    vector: number[] | undefined,
    model: string,
    readable: string[],
  ) {
    d = canonicalOwnerDecision(d, e);
    const conversation = sourceConversation(this.store,e,readable);
    // Speaker is an attribution marker and a view names its literal topic.
    // Neither accepts an ordinary alias nor supplies an identity binding.
    const episode = isCompanionPredicate(d.predicate!);
    const guestRole = conversation.guest && isGuestSubject(d.subject!);
    // Use a separate key for each conversation, even in the raw graph.
    // Keep the storage key out of the assertion and the reader's packet.
    const entity = guestRole
      ? {...this.memory.literalEntity(e.workspace_id,guestSubject+"@"+hash(canonical([e.agent_id,e.thread_id]))),label:guestSubject}
      : episode ? this.memory.literalEntity(e.workspace_id,d.subject!) : this.memory.entity(
      e.workspace_id,
      d.subject!,
      d.entity_aliases,
      [d.scope!],
      e.id,
      conversation,
    );
    const target = d.object_entity ? this.memory.entity(e.workspace_id,d.object!,d.entity_aliases,[d.scope!],e.id,conversation) : null;
    const fp = hash(
      canonical({
        subject: entity.id,
        predicate: normalize(d.predicate!),
        object: episode ? d.object! : normalize(target?.label ?? d.object!),
        ...(conversation.guest && d.scope===own(e.agent_id) ? {conversation:e.thread_id} : {}),
        ...(episode ? {speaker:episodeSpeaker(e)} : {}),
        ...(d.object_entity!==undefined ? {object_entity:d.object_entity} : {}),
        kind: d.kind === "update" ? "assertion" : d.kind,
        valid_from: d.valid_from,
        valid_to: d.valid_to,
        derived_from: (d.derived_from ?? []).sort(),
      }),
    );
    let m = this.store.one(
      "SELECT * FROM memories WHERE workspace_id=? AND scope=? AND fingerprint=?",
      e.workspace_id,
      d.scope,
      fp,
    );
    if (!m) {
      const memory_id = id("memory"),
        at = now(),
        derived = d.derived_from?.length ? 1 : 0;
      this.store.run(
        "INSERT INTO memories (id,workspace_id,scope,kind,subject_id,subject,predicate,object,valid_from,valid_to,recorded_from,importance,confidence,fingerprint,embedding_json,embedding_model,derived) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        memory_id,
        e.workspace_id,
        d.scope,
        d.kind === "update" ? "assertion" : d.kind,
        entity.id,
        entity.label,
        d.predicate,
        target?.label ?? d.object,
        d.valid_from,
        d.valid_to,
        at,
        d.importance,
        d.confidence,
        fp,
        vector ? JSON.stringify(vector) : null,
        vector ? model : null,
        derived,
      );
      const parents = (d.derived_from ?? []).map(
        (parent) =>
          this.store.one("SELECT version FROM memories WHERE id=?", parent)
            .version,
      );
      const version = parents.length ? Math.max(...parents) + 1 : 1;
      this.store.run(
        "UPDATE memories SET version=? WHERE id=?",
        version,
        memory_id,
      );
      m = this.store.one("SELECT * FROM memories WHERE id=?", memory_id);
      this.store.run(
        "INSERT INTO memory_versions VALUES (?,?,?,?,?,?)",
        memory_id,
        version,
        d.scope,
        at,
        derived ? "consolidation" : "created",
        JSON.stringify({
          kind: m.kind,
          subject: m.subject,
          predicate: m.predicate,
          object: m.object,
          valid_from: m.valid_from,
          valid_to: m.valid_to,
        }),
      );
      for (const parent_id of d.derived_from ?? []) {
        const parent = this.store.one(
          "SELECT version FROM memories WHERE id=?",
          parent_id,
        );
        this.store.run(
          "INSERT INTO memory_lineage VALUES (?,?,?)",
          memory_id,
          parent_id,
          parent.version,
        );
      }
    }
    if (d.object_entity!==undefined) this.store.run('INSERT OR REPLACE INTO memory_entity_targets VALUES (?,?)',m.id,target?.id ?? null);
    // A parent may have arrived since capture.
    let roots = this.memory.resolveRoots(e.workspace_id, parse(e.roots_json));
    // A consolidation inherits support, never manufactures independent roots from its synthesis event.
    if (d.derived_from?.length)
      roots = [
        ...new Set(
          d.derived_from.flatMap((parent) =>
            this.memory
              .support({ id: parent })
              .flatMap((s) => s.evidence_root_ids),
          ),
        ),
      ];
    this.store.run(
      "INSERT OR IGNORE INTO memory_supports VALUES (?,?,?,?)",
      m.id,
      e.id,
      JSON.stringify(roots),
      d.scope === own(e.agent_id)
        ? privateExcerpt(d, e)
        : e.content?.includes(d.object)
          ? d.object
          : null,
    );
    if (d.kind==="assertion" && d.scope!==own(e.agent_id) && !d.derived_from?.length)
      markPreferenceSource(this.store,e);
    for (const target_id of d.change?.target_ids ?? []) {
      if (target_id === m.id) continue;
      if (d.change!.type === "state_change") {
        const ancestors = this.store.all(
          "WITH RECURSIVE ancestors(id) AS (SELECT target_id FROM memory_changes c WHERE replacement_id=? AND type='state_change' AND NOT EXISTS (SELECT 1 FROM memory_change_invalidations i WHERE i.change_id=c.id) UNION SELECT c.target_id FROM memory_changes c JOIN ancestors a ON c.replacement_id=a.id WHERE c.type='state_change' AND NOT EXISTS (SELECT 1 FROM memory_change_invalidations i WHERE i.change_id=c.id)) SELECT DISTINCT id FROM ancestors",
          target_id,
        );
        for (const ancestor of ancestors)
          if (ancestor.id !== m.id)
            this.store.run(
              "INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)",
              id("change"),
              e.id,
              ancestor.id,
              m.id,
              "state_change",
              d.valid_from,
              now(),
            );
      }
      this.memory.invalidateChildren(target_id, "parent_changed");
      this.store.run(
        "INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)",
        id("change"),
        e.id,
        target_id,
        m.id,
        d.change!.type,
        d.valid_from,
        now(),
      );
      if (d.change!.type === "conflict")
        this.store.run(
          "INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)",
          id("change"),
          e.id,
          m.id,
          target_id,
          "conflict",
          d.valid_from,
          now(),
        );
    }
    // Delayed state evidence cannot reopen a known later state of the same relationship.
    if (d.change?.type === "state_change")
      for (const target_id of d.change.target_ids) {
        const next = activeChanges(this.store,target_id).filter(c=>c.type==='state_change'&&c.effective_at>d.valid_from!).sort((a,b)=>a.effective_at.localeCompare(b.effective_at))[0];
        if (next && next.replacement_id !== m.id)
          this.store.run(
            "INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)",
            id("change"),
            next.event_pk,
            m.id,
            next.replacement_id,
            "state_change",
            next.effective_at,
            now(),
          );
      }
    return m.id as string;
  }
}
