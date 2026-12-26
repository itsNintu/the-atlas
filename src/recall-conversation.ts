import type { Store } from "./store.ts";
import { identityProofs } from "./recall-identity.ts";
import { originalStatusNotification, communicationRole } from "./memory-admission.ts";
import { originColumns as origin, preferenceSource, type EvidenceBatch } from "./recall-hydration.ts";
import { guestClaim } from "./recall-guest.ts";
import { directStatements } from "./companion-cues.ts";
import { isGuestSubject } from "./companion-contract.ts";
import { parseSupport } from "./companion-support.ts";
import { sourceInScope } from "./event-effects.ts";
import { availableSourceSQL } from "./memory-truth.ts";

// Only a direct self-question at the end of a guest message can displace
// its preamble. Quoted, scripted and multi-question turns keep their full
// focus. Names in the preamble cannot replace the person asking the question.
export function guestQuestion(focus:string) {
  if (focus.length>600 || !/[.!]\s|\b(?:forgot|remember)\b/i.test(focus)) return focus;
  const last=[...directStatements(focus)].at(-1);
  if (!last || /[?;].+/.test(focus)) return focus;
  const question=last.replace(/^i (?:forgot|can't remember|don't remember) /,"");
  return /^(?:where|what|which|who|when|how) (?:do i|did i|am i|i|is my|are my|was my|my)\b/.test(question)
    ? question : focus;
}

// Conversation scope only narrows an authorized read. A thread ID never
// authenticates a speaker. A clock seek or erasure cannot undo a handoff.
export function hasGuest(s: Store, workspace: string, agent?: string, thread?: string) {
  return !!s.one(`SELECT 1 FROM memory_events INDEXED BY memory_conversation_guest
    WHERE workspace_id=? ${agent ? "AND agent_id=? AND thread_id=?" : ""} AND operation='upsert'
      AND role='user' AND author_id!='alex' LIMIT 1`,workspace,...(agent ? [agent,thread!] : []));
}
export function hasOwner(s: Store, workspace: string, agent: string, thread: string) {
  return !!s.one(`SELECT 1 FROM memory_events INDEXED BY memory_conversation_owner
    WHERE workspace_id=? AND agent_id=? AND thread_id=? AND operation='upsert'
      AND role='user' AND author_id='alex' LIMIT 1`,workspace,agent,thread);
}

export function markedAudience(event: { metadata_json?: string | null }): "thread" | "agent" | undefined {
  if (!event.metadata_json) return undefined;
  try { return JSON.parse(event.metadata_json)?.conversation_audience; }
  catch { return undefined; }
}

// A thread that has ever included a guest cannot supply companion
// evidence to another owner conversation, even after guest erasure.
export const ownerThreadSQL = `NOT EXISTS (SELECT 1 FROM memory_events g INDEXED BY memory_conversation_guest
  WHERE g.workspace_id=e.workspace_id AND g.agent_id=e.agent_id AND g.thread_id=e.thread_id
    AND g.operation='upsert' AND g.role='user' AND g.author_id!='alex')`;

// A legacy reply can belong to a guest only if the guest arrived first.
// Use intake order, including the first revision of an edited reply. Clocks
// can tie, and a visitor can backdate a message. As with hasOwner, retain
// the handoff boundary through edits and erasure. Caller checks hasOwner.
export const guestReplySQL = `COALESCE(json_extract(e.metadata_json,'$.conversation_audience')='thread',
  EXISTS (SELECT 1 FROM memory_events g INDEXED BY memory_conversation_guest
    WHERE g.workspace_id=e.workspace_id AND g.agent_id=e.agent_id AND g.thread_id=e.thread_id
      AND g.operation='upsert' AND g.role='user' AND g.author_id!='alex'
      AND g.rowid < (SELECT first.rowid FROM memory_events first
        WHERE first.workspace_id=e.workspace_id AND first.client_id=e.client_id AND first.event_id=e.event_id
        ORDER BY first.revision LIMIT 1)))`;

function guestReply(store: Store, e: any) {
  const audience = markedAudience(e);
  if (audience != null) return audience === "thread";
  const id = e.source_pk ?? e.id;
  return !!id && !!store.one(`SELECT 1 FROM memory_events e WHERE e.id=? AND ${guestReplySQL}`,id);
}

// Any visitor narrows the scopes available to a queued job. That restriction
// alone does not entitle the job to use the visitor's history.
export function guestOrigin(store: Store, e: any) {
  return e.role === "user" ? e.author_id !== "alex"
    : markedAudience(e) === "thread" || hasGuest(store,e.workspace_id,e.agent_id,e.thread_id);
}

export function sourceConversation(store: Store, e: any, scopes: string[]) {
  const guest = guestOrigin(store,e);
  const audience = guest ? {agent:e.agent_id as string, thread:e.thread_id as string, guest:true} : "owner" as const;
  const read = conversationRead(store,e.workspace_id,e.agent_id,e.thread_id,
    "9999-12-31T23:59:59.999Z",true,guest,guest,scopes.includes("user:alex"),undefined,"curation");
  if (guest && e.role !== "user" && !guestReply(store,e)) {
    // A delayed pre-visit job still has its own evidence. It cannot borrow
    // aliases or reconcile against candidates from a later speaker.
    read.visible = () => false;
    read.local = read.supported = () => false;
  }
  return { ...read, guest, audience, companionCuration:e.companion_curation===1, occurredAt:e.occurred_at as string };
}
export type SourceConversation = ReturnType<typeof sourceConversation>;

export function conversationRead(store: Store, workspace: string, agent: string, thread: string,
  recordedAt: string, companion: boolean, threadOnly: boolean, guest: boolean, canReadOwner = true, batch?: EvidenceBatch,
  purpose:"presentation"|"curation"="presentation") {
  const restricted = companion || threadOnly;
  const results = new Map<string, boolean>(), visitors = new Map<string, boolean>();
  const rootOwners = new Map<string, any>(), causalHeads = new Map<string, any>();
  const hasVisitor = (e: any) => {
    const k = JSON.stringify([e.agent_id,e.thread_id]);
    if (!visitors.has(k)) visitors.set(k, hasGuest(store,workspace,e.agent_id,e.thread_id));
    return visitors.get(k)!;
  };
  let ownerPresent = guest && hasOwner(store,workspace,agent,thread);
  const permitted = (e: any) => {
    if (e.workspace_id !== workspace || !e.accepted_at || e.accepted_at > recordedAt ||
        !communicationRole(e.role) ||
        e.operation !== "upsert" || ["forgotten","deleted","superseded"].includes(e.status)) return false;
    if (threadOnly && (e.agent_id !== agent || e.thread_id !== thread)) return false;
    if (e.source_available===0 || e.source_available==null && !store.one(
      `SELECT 1 FROM memory_events e WHERE e.id=? AND ${availableSourceSQL("e.id")}`,e.source_pk??e.id)) return false;
    if (!companion) return true;
    if (e.role === "user") return guest ? e.author_id !== "alex"
      : e.author_id === "alex" && (e.agent_id === agent || canReadOwner);
    if (e.agent_id !== agent) return false;
    // Earlier assistant turns cannot be assigned to one of two people
    // merely because both later used the same conversation identifier.
    if (guest) return !ownerPresent && guestReply(store,e);
    const audience = markedAudience(e);
    return (!audience || audience === "agent") && !hasVisitor(e);
  };

  const inAudience = (e:any) => permitted(e) && !originalStatusNotification(store,e);

  function ownerOf(root: string) {
    if (!rootOwners.has(root)) {
      // Keep a closed or orphaned record distinct from no owner at all.
      rootOwners.set(root, store.one(`SELECT ${origin},r.forgotten_at,h.event_pk AS head
        FROM memory_roots r LEFT JOIN memory_events e ON e.id=r.owner_event_pk AND e.workspace_id=r.workspace_id
        LEFT JOIN memory_heads h ON h.event_pk=e.id
        WHERE r.workspace_id=? AND r.root_id=?`,workspace,root));
    }
    return rootOwners.get(root);
  }

  function headOf(ref: string) {
    if (!causalHeads.has(ref)) {
      // A qualified reference wins over a matching bare ID. Neither may
      // depend on row order when two clients match the same reference.
      const find = (column: string) => store.all(`SELECT ${origin}
        FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
        WHERE h.workspace_id=? AND ${column}=? LIMIT 2`,workspace,ref);
      let rows = find("h.client_id||':'||h.event_id");
      if (!rows.length) rows = find("h.event_id");
      causalHeads.set(ref,rows.length === 1 ? rows[0] : null);
    }
    return causalHeads.get(ref);
  }

  // A local retelling may own a root while also borrowing a private one.
  // Follow both the captured and digested evidence and all reply parents.
  // Limit each proof independently so one bad chain cannot suppress the
  // next independent source. A repeated node in a completed branch is safe.
  function supported(e: any) {
    if (!restricted) return true;
    if (!inAudience(e)) return false;
    if (e.own_root === 1 && e.has_references===0 && e.source_roots === e.roots_json && (e.role === "user" || e.causal_json === "[]")
        && JSON.parse(e.roots_json).length === 1) return true;
    type Proof = { height: number; borrowed: string[] };
    const visited = new Map<string, Proof | null>();
    let remaining = 512;
    function visit(source: any, depth: number): Proof | null {
      const id = source.source_pk ?? source.id;
      if (!id || depth > 24) return null;
      if (visited.has(id)) {
        const previous = visited.get(id);
        return previous && depth + previous.height <= 24 ? previous : null;
      }
      if (depth && !inAudience(source)) return null;
      visited.set(id,null); // A dependency back to an unfinished proof is a cycle.
      const captured = source.source_roots ?? source.roots_json;
      if (!captured) return null;
      const roots: string[] = JSON.parse(captured);
      if (!roots.length || roots.length > remaining) return null;
      if (source.roots_json && source.roots_json !== captured) {
        const retained: string[] = JSON.parse(source.roots_json);
        if (!retained.length || roots.length + retained.length > remaining) return null;
        roots.push(...retained);
      }
      const parents: string[] = source.role === "user" ? [] : JSON.parse(source.causal_json);
      remaining -= roots.length + parents.length;
      if (remaining < 0) return null;
      const proof: Proof = { height: 0, borrowed: [] };
      const references = new Set<string>();
      if (source.has_references!==0) {
        const inputs=store.all(`SELECT ${origin},h.event_pk AS head FROM memory_source_references r
          JOIN memory_events e ON e.id=r.source_pk LEFT JOIN memory_heads h ON h.event_pk=e.id
          WHERE r.event_pk=?`,id);
        remaining-=inputs.length;
        if (remaining<0) return null;
        for (const input of inputs) {
          const checked=input.head && visit(input,depth+1);
          if (!checked) return null;
          proof.height=Math.max(proof.height,checked.height+1);
          for (const root of checked.borrowed) references.add(root);
        }
      }
      for (const ref of parents) {
        const parent = headOf(ref);
        const checked = parent && visit(parent,depth+1);
        if (!checked) return null;
        proof.height = Math.max(proof.height,checked.height+1);
        references.add(ref);
        for (const root of checked.borrowed) references.add(root);
      }
      for (const root of roots) {
        const owner = ownerOf(root);
        if (!owner) {
          // A reply captured before its parent can retain an unresolved
          // reference. Allow it only through a verified causal chain.
          if (!references.has(root)) return null;
          proof.borrowed.push(root);
        } else {
          if (owner.forgotten_at || !owner.head) return null;
          if (owner.id === id) continue;
          const checked = visit(owner,depth+1);
          if (!checked) return null;
          proof.height = Math.max(proof.height,checked.height+1);
        }
      }
      visited.set(id,proof);
      return proof;
    }
    return !!visit(e,0);
  }

  const labels=identityProofs(store,workspace,recordedAt,supported);
  // During reconciliation the same later statement can close many
  // earlier intervals. The origin and authority of a change depend on
  // its message alone. Cache only accepted origins in this read window.
  const checkedChanges=new Set<string>();
  function changesVisible(m:any) {
    const reuse=purpose==="curation" && checkedChanges.size>0;
    const changes=store.all(`SELECT ${origin} FROM memory_changes c JOIN memory_events e ON e.id=c.event_pk
      WHERE c.target_id=? AND c.recorded_at<=?
        ${reuse ? "AND c.event_pk NOT IN (SELECT value FROM json_each(?))" : ""}
        AND ${sourceInScope("?")}`,m.id,recordedAt,...(reuse ? [JSON.stringify([...checkedChanges])] : []),m.scope);
    for (const row of changes) {
      if (!supported(row)) return false;
      if (purpose==="curation" && checkedChanges.size<512) checkedChanges.add(row.id);
    }
    return true;
  }
  function visible(m: any, depth = 0): boolean {
    if ((threadOnly && m.derived) || depth > 24) return false;
    if (results.has(m.id)) return results.get(m.id)!;
    results.set(m.id,false);
    const staged = batch?.get(m.id);
    const evidence = staged?.origins ?? store.all(`SELECT ${origin},${preferenceSource},s.roots_json,s.excerpt FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk
      WHERE s.memory_id=? AND e.accepted_at<=? AND source_available AND ${sourceInScope("?")}`,m.id,recordedAt,m.scope);
    if (!evidence.length || !evidence.every(supported)) return false;
    // This role can answer a first-person question only on the guest's
    // own direct evidence. Exclude replies, overheard speech and scripts.
    if (guest && purpose==="presentation" && m.subject && isGuestSubject(m.subject)) {
      if (m.scope!=="agent:"+agent || m.kind!=="assertion" || !evidence.every(e=>guestClaim(m,e))) return false;
    }
    // The curator may have filed a direct style request as a preference.
    // Never let a lexical match send its wording as a current instruction
    // behind the back of withdrawal, scope and turn checks. Ordinary tastes
    // still belong to the factual graph. Reconciliation must see both.
    // The wording is the test. A curator can choose a different predicate
    // or file the same request under a shared, separately granted space.
    if (companion && purpose==="presentation" &&
        evidence.some(e=>e.role==="user" && e.author_id==="alex" &&
          (e.preference_source===1 || e.excerpt && parseSupport(e.excerpt)))) return false;
    if (m.derived) {
      const parents = store.all(`SELECT m.* FROM memory_lineage l JOIN memories m ON m.id=l.parent_id WHERE l.child_id=?`,m.id);
      if (!parents.length || !parents.every(parent => visible(parent,depth+1))) return false;
    }
    if (restricted && (!staged || staged.hasChange) && !changesVisible(m)) return false;
    if (m.subject_id && !labels.visible(m,evidence,m.subject_id,m.subject)) return false;
    const target = staged ? staged.target : store.one("SELECT entity_id FROM memory_entity_targets WHERE memory_id=?",m.id);
    if (target?.entity_id && !labels.visible(m,evidence,target.entity_id,m.object)) return false;
    results.set(m.id,true);
    return true;
  }
  return {
    visible, supported, local: supported,
    reset() {
      results.clear();
      checkedChanges.clear();
      labels.reset();
      rootOwners.clear();
      causalHeads.clear();
      visitors.clear();
      ownerPresent = guest && hasOwner(store,workspace,agent,thread);
    },
  };
}
