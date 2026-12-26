#!/usr/bin/env bun
/**
 * Atlas memory for Claude Code: the Hermes atlas-memory plugin's lifecycle on Claude Code hooks.
 *
 * - Capture: Claude Code's own session transcript is the journal. Only genuine communication is
 *   admitted (typed human prompts and assistant reply text); tool calls/results, thinking, injected
 *   reminders, command wrappers/output and notifications never enter the outbox.
 * - Durable local outbox (SQLite in the plugin data dir): identity+revision and body are committed
 *   before any delivery attempt; delivery replays the identical body and idempotency key.
 * - Recall: one bounded attempt per prompt, failure-silent; the packet goes to additionalContext.
 * - Network delivery belongs to Stop/SessionEnd, never the latency-sensitive prompt path.
 * Every failure exits 0: memory must never break a turn.
 */
import { recordingRequest } from "./recording.ts";
import { captureParts, maskedPreview, messagePartSize as PART, redact } from "./redaction.ts";
import { Database } from "bun:sqlite";
import { publicAudience, reportedSpeaker, unquotedSpeech } from "./visibility.ts";
import { assignedExercise, priorRestriction } from "./discretion.ts";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const VERSION = "1.1.0";
export const CLIENT_ID = "claude-code";
const HISTORY_BYTES = 512 * 1024;
const DEFAULT_MCP_BASE = "https://atlas.creator.gg"; // Also in .mcp.json
const USER_AGENT = `Atlas-Claude-Code/${VERSION}`;

type Credential = { url: string; agent_id: string; token: string; name?: string };
type Settings = {
  owner_author_id?: string | null;
  capture_paused?: boolean;
  max_recall_tokens?: number;
  recall_timeout_seconds?: number;
  retention_days?: number;
  companion?: boolean;
  companion_curation?: boolean;
  companion_details?: boolean;
  embedding_wait_ms?: number;
};
export type Message = { key: string; role: "user" | "assistant"; content: string; occurred_at: string };

const configDir = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "the-atlas");
export const credentialPath = () => process.env.ATLAS_CREDENTIAL_FILE || join(configDir(), "claude-code.json");
const settingsPath = () => process.env.ATLAS_SETTINGS_FILE || join(configDir(), "claude-code.settings.json");

class PluginError extends Error {}
function endpoint(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new PluginError("atlas_url_invalid");
  return url.href.replace(/\/+$/, "");
}

export function credential(): Credential {
  const value = JSON.parse(readFileSync(credentialPath(), "utf8"));
  if (value?.protocol !== undefined || value?.capture_key !== undefined ||
      typeof value?.url !== "string" || typeof value.agent_id !== "string" || typeof value.token !== "string" || !value.token)
    throw new PluginError("atlas_credential_invalid");
  return { ...value, url: endpoint(value.url) };
}
function settings(): Settings {
  // Missing optional defaults are fine. A broken configuration must never
  // silently turn a restricted read into an agent-wide one.
  let value: any;
  try { value = JSON.parse(readFileSync(settingsPath(), "utf8")); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" && !process.env.ATLAS_SETTINGS_FILE) return {};
    throw new PluginError("atlas_settings_invalid");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (value.owner_author_id != null && (typeof value.owner_author_id !== "string"
      || !value.owner_author_id.trim() || value.owner_author_id.length > 128))
    || ["capture_paused", "companion", "companion_curation", "companion_details"].some(key => value[key] !== undefined && typeof value[key] !== "boolean")
    || ["embedding_wait_ms", "max_recall_tokens"].some(key => value[key] !== undefined && !Number.isInteger(value[key]))
    || ["recall_timeout_seconds", "retention_days"].some(key => value[key] !== undefined && !Number.isFinite(value[key])))
    throw new PluginError("atlas_settings_invalid");
  return value;
}

function requestedScope(s: Settings) {
  if (s.companion !== true && s.companion_curation !== true) return undefined;
  return s.owner_author_id === "alex" ? "agent" : "thread";
}
const validSession = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 512 && value.trim().length > 0;

export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const deliveryScope = (cred: Credential) => sha256(canonical(["atlas-outbox-v1", cred.url, cred.agent_id, cred.token]));
const iso = (value?: string) => {
  const date = value ? new Date(value) : new Date();
  return (Number.isNaN(date.getTime()) ? new Date() : date).toISOString();
};

// Complete machine-form prefixes only, never broad task words a person might type.
const MACHINE_TAGS = [
  /^<(tool[_-](?:call|output|result|use)|function[_-]call(?:[_-]output)?|task[_-](?:event|notification)|(?:command|execution)[_-]output|event[_-]feed)(?:\s[^>\r\n]*)?>(?:[ \t]*\r?\n|[\s\S]*<\/\1>\s*$)/i,
  /^<command-(?:name|message|args)>/, /^<local-command-(?:stdout|stderr|caveat)>/,
  /^<bash-(?:input|stdout|stderr)>/, /^<task-notification>/, /^<user-prompt-submit-hook>/,
];
const MACHINE_NOTICES = [
  /^\[Request interrupted by user/,
  /^(?:\[Alex\]\s*)?\[(?:kanban-wake|completion|INTERNAL NOTIFICATION)\b/i,
  /^(?:\[Alex\]\s*)?\[IMPORTANT:\s*(?:\d+\s+)?Background process\b/i,
  /^(?:\[Alex\]\s*)?\[kanban\]\s*Task\s+t_[0-9a-f]+\s+(?:completed|blocked|failed|cancelled|crashed)\b/i,
];
function machineText(text: string) {
  const start = text.trimStart();
  if (start[0] === "<") return MACHINE_TAGS.some(p => p.test(start));
  if (start[0] === "[") return MACHINE_NOTICES.some(p => p.test(start));
  return start.startsWith("Caveat: The messages below were generated by the user while running local commands") ||
    /^(?:execution output|command output|tool[ _-](?:result|output|call)):[ \t]*\r?\n/i.test(start);
}

// The plugin installs independently of the server. Match the explicit
// discriminators in memory-admission.ts before projecting a row to text.
// These fields can veto a message, never set its author or permissions.
const MACHINE_TYPES = new Set([
  "tool", "tool_call", "tool_result", "tool_output", "tool_use", "function_call", "function_call_output",
  "execution_output", "command_output", "task_event", "task_notification", "event_feed",
  "internal_notification", "generated_notification", "automatic_status", "delivery_notice", "delivery_notification",
]);
const TYPE_FIELDS = new Set(["type", "kind", "event_type", "display_kind", "message_type", "content_type", "boundary"]);
const PAYLOAD_FIELDS = new Set([
  "tool_calls", "tool_call", "tool_result", "tool_results", "tool_output", "tool_use", "tool_call_id", "tool_use_id",
  "function_call", "function_call_output", "execution_output", "command_output", "event_feed", "task_event",
  "toolUseResult", "toolUseID", "toolUseId",
]);
function generated(value: any, role: Message["role"]): boolean {
  if (value == null) return false;
  if (typeof value !== "object" || Array.isArray(value)) return true;
  if ((value.role !== undefined && value.role !== role) || value.model === "<synthetic>" ||
      value.isMeta || value.isSynthetic || value.isApiErrorMessage || value.isCompactSummary || value.isSidechain ||
      (typeof value.author_id === "string" && /^native:notification:/i.test(value.author_id))) return true;
  for (const key of Object.keys(value)) {
    const data = value[key];
    if (TYPE_FIELDS.has(key) && typeof data === "string" && MACHINE_TYPES.has(data.trim().toLowerCase().replaceAll("-", "_"))) return true;
    if (PAYLOAD_FIELDS.has(key) && data != null && data !== false && data !== "" && !(Array.isArray(data) && !data.length)) return true;
  }
  return false;
}
function speakerFields(value: any, role: Message["role"]) {
  if (!value || generated(value, role) || generated(value.origin, role)) return false;
  const kind = value.origin?.kind;
  return value.origin == null || kind === "human" || (role === "assistant" && ["assistant", "agent", "model"].includes(kind));
}
function fromSpeaker(value: any, role: Message["role"]) {
  if (!speakerFields(value, role)) return false;
  for (const raw of [value.metadata, value.metadata_json, value.origin?.metadata, value.origin?.metadata_json]) {
    if (raw == null) continue;
    try { if (!speakerFields(typeof raw === "string" ? JSON.parse(raw) : raw, role)) return false; }
    catch { return false; }
  }
  return true;
}

function textBlocks(row: any, role: Message["role"]): string[] | null {
  if (!fromSpeaker(row, role) || !fromSpeaker(row.message, role)) return null;
  const content = row.message.content;
  if (role === "user" && typeof content === "string") return [content];
  if (!Array.isArray(content)) return null;
  const blocks: string[] = [];
  for (const block of content) {
    // A reply may have separate thinking and tool blocks. Only the
    // assistant's own text blocks are eligible for the reply.
    if (block?.type !== "text") {
      if (role === "user" && generated(block, role)) return null;
      continue;
    }
    if (!fromSpeaker(block, role) || typeof block.text !== "string") return null;
    if (block.text.trim()) blocks.push(block.text);
  }
  return blocks;
}

function speech(blocks: string[]) {
  if (blocks.length === 1 && !blocks[0].includes("<")) return machineText(blocks[0]) ? "" : blocks[0];
  // A reminder can cross stream entries, or contain another reminder.
  // Reject an incomplete message rather than capturing a partial quote.
  const kept: string[] = [];
  let depth = 0;
  for (const [index, text] of blocks.entries()) {
    let start = 0;
    const spans: string[] = [];
    for (const tag of text.matchAll(/<(\/?)system-reminder>/gi)) {
      if (!depth) spans.push(text.slice(start, tag.index));
      start = tag.index + tag[0].length;
      if (tag[1]) {
        if (!depth) return "";
        // Inspect only the last character. Re-scanning a growing prefix
        // for every tag would make many short reminders quadratic.
        if (--depth === 0 && /\S/.test(spans.at(-1)?.at(-1) ?? "") && /\S/.test(text[start] ?? "")) spans.push(" ");
      } else depth++;
    }
    if (!depth) spans.push(text.slice(start));
    const visible = spans.join("");
    // A command-output heading may occupy its own text block. Its line
    // break is the separator added when the message is assembled.
    if (machineText(index + 1 < blocks.length ? visible + "\n" : visible)) return "";
    if (visible.trim()) kept.push(visible);
  }
  if (depth) return "";
  const combined = kept.join("\n\n");
  return kept.length > 1 && machineText(combined) ? "" : combined;
}

const messageParts = (content: string) => captureParts(content, machineText).pieces;

/** Genuine user/assistant communication from a Claude Code transcript, in order. */
export function transcriptMessages(path: string): Message[] {
  try { return parseTranscript(readFileSync(path, "utf8")).messages; } catch { return []; }
}

/** The prompt needs just two prior messages, never a full outbox reconciliation.
 * Discard a partial line at the left edge, and treat a truncated window with
 * no prior text as unknown history rather than a guaranteed first turn. */
export function promptHistory(path: string, prompt?: string) {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - HISTORY_BYTES);
    const bytes = Buffer.allocUnsafe(size - start);
    const read = readSync(fd, bytes, 0, bytes.length, start);
    const data = bytes.subarray(0, read);
    const newline = start ? data.indexOf(10) : -1;
    const raw = start && newline < 0 ? "" : data.toString("utf8", newline + 1);
    const found = parseTranscript(raw, typeof prompt === "string" ? speech([prompt]).trim() : "");
    return { messages: found.messages.slice(-3), truncated: start > 0, suppressed: found.suppressed };
  } catch { return { messages: [] as Message[], truncated: false, suppressed: false }; }
  finally { if (fd !== undefined) closeSync(fd); }
}

// UserPromptSubmit may lack origin information recorded in the transcript.
// An exact match to the latest refused input vetoes the lookup. Never use
// that content as a query, prior message, or evidence of speaker identity.
function repeatsRejectedPrompt(content: unknown, prompt: string) {
  if (!prompt) return false;
  const blocks = typeof content === "string" ? [content] : Array.isArray(content)
    ? content.filter(b => typeof b?.text === "string").map(b => b.text as string) : [];
  return blocks.some(block => block.trim() === prompt) || speech(blocks).trim() === prompt;
}

function continuation(row: any) {
  const content = row.message?.content;
  if (row.isMeta && !row.origin && typeof content === "string" && /^\s*<system-reminder>[\s\S]*<\/system-reminder>\s*$/i.test(content)) return true;
  return (!row.origin || ["tool", "tool_result"].includes(row.origin.kind)) && Array.isArray(content) && content.length &&
    content.every((block: any) => block?.type === "tool_result" && block.text == null);
}

function parseTranscript(raw: string, prompt = "") {
  const out: Message[] = [];
  const assistant = new Map<string, string[] | null>();
  let humanTurn = false, suppressed = false;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let d: any;
    // A concurrently written final row is harmless. A malformed interior
    // row breaks attribution until another human prompt is seen.
    try { d = JSON.parse(line); } catch { humanTurn = false; continue; }
    if (!d || d.isSidechain || d.isCompactSummary) continue;
    // A conflicting inner role can veto attribution. It never upgrades an
    // attachment, system event or other container into a speaking turn.
    if (d.type === "user" || d.message?.role === "user") {
      // A pure tool result continues the current turn. A mixed or scripted
      // input cannot lend the previous human's identity to a new reply.
      const content = d.message?.content ?? d.content;
      if (d.type === "user" && continuation(d)) continue;
      const typed = d.type === "user" && d.origin?.kind === "human" && typeof d.uuid === "string";
      const blocks = typed ? textBlocks(d, "user") : null;
      const text = speech(blocks ?? []).trim();
      humanTurn = !!text && (text.length <= PART || messageParts(text).length > 0);
      suppressed = !humanTurn && repeatsRejectedPrompt(content, prompt);
      if (!humanTurn) continue;
      out.push({ key: "u:" + d.uuid, role: "user", content: text, occurred_at: iso(d.timestamp) });
    } else if (humanTurn && d.message && (d.type === "assistant" || d.message.role === "assistant")) {
      const id = typeof d.message.id === "string" ? d.message.id : d.uuid;
      if (typeof id !== "string") continue;
      const key = "a:" + id;
      // One API reply may span several entries. A generated fragment
      // invalidates that whole reply, including any unmarked continuation.
      const blocks = d.type === "assistant" ? textBlocks(d, "assistant") : null;
      if (!blocks) { assistant.set(key, null); continue; }
      if (!blocks.length) continue;
      const existing = assistant.get(key);
      if (existing === null) continue;
      if (existing) { for (const block of blocks) existing.push(block); }
      else {
        assistant.set(key, blocks);
        out.push({ key, role: "assistant", content: "", occurred_at: iso(d.timestamp) });
      }
    }
  }
  const messages = out.filter(m => {
    if (m.role === "user") return true;
    m.content = speech(assistant.get(m.key) ?? []).trim();
    return !!m.content && (m.content.length <= PART || messageParts(m.content).length > 0);
  });
  return { messages, suppressed };
}

type Pending = { id: string; revision: number; body: string };
const pendingSQL = "SELECT o.id,o.revision,o.body FROM outbox o JOIN delivery_targets t ON t.id=o.id " +
  "WHERE o.acked=0 AND o.superseded=0 AND t.scope=?";
const pendingOrder = " ORDER BY o.created,o.id,o.revision";

// An older installation may have already queued a machine notification.
// Inspect only the saved envelope. Never rewrite a body under its existing
// idempotency key, acknowledge a withheld delivery, or replay its source.
function queuedEvent(row: Pending, agent: string) {
  let e: any;
  try { e = JSON.parse(row.body); } catch { return; }
  if (e?.client_id !== CLIENT_ID || e.agent_id !== agent || e.event_id !== row.id || e.revision !== row.revision ||
      !["user", "assistant"].includes(e.role) || !fromSpeaker(e, e.role)) return;
  if (e.operation === "delete" && e.content === "") return e;
  if (e.operation === "upsert" && typeof e.content === "string" &&
      speech([e.content]) === e.content && redact(e.content) === e.content) return e;
}

function stableDigest(body: any) {
  const { observed_at, revision, ...stable } = body;
  return sha256(canonical(stable));
}

export class Outbox {
  db: Database;
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new Database(join(dir, "outbox.sqlite"), { create: true });
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS identities (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, digest TEXT NOT NULL, envelope TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (id TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, acked INTEGER NOT NULL DEFAULT 0,
        superseded INTEGER NOT NULL DEFAULT 0, receipt TEXT, error TEXT, created REAL NOT NULL, PRIMARY KEY(id, revision));
      CREATE TABLE IF NOT EXISTS delivery_targets (id TEXT PRIMARY KEY, scope TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS paused_sessions (thread_id TEXT PRIMARY KEY);
      CREATE INDEX IF NOT EXISTS transcript_identity ON identities(
        json_extract(envelope,'$.thread_id'),json_extract(envelope,'$.metadata.message_key'));
      CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(created,id,revision) WHERE acked=0 AND superseded=0;
      CREATE INDEX IF NOT EXISTS outbox_retention ON outbox(created) WHERE acked<>0 AND body<>'{}';
      CREATE TABLE IF NOT EXISTS receipts (sequence INTEGER PRIMARY KEY, kind TEXT NOT NULL, session TEXT, details TEXT NOT NULL, created REAL NOT NULL);`);
  }
  close() { this.db.close(); }
  // A full transcript can reappear after a restart, credential rotation or
  // speaker switch. Never lift this local veto or expire it with receipts.
  pauseCapture(session: unknown) {
    if (!validSession(session)) throw new PluginError("atlas_session_invalid");
    this.db.query("INSERT OR IGNORE INTO paused_sessions VALUES (?)").run(session);
  }
  pausedCount() {
    return (this.db.query("SELECT COUNT(*) AS n FROM paused_sessions").get() as { n: number }).n;
  }
  capturePaused(session: unknown) {
    // Once a session is withheld, an anonymous hook cannot prove its
    // transcript belongs to a different session.
    if (!validSession(session)) return !!this.db.query("SELECT 1 FROM paused_sessions LIMIT 1").get();
    return !!this.db.query("SELECT 1 FROM paused_sessions WHERE thread_id=?").get(session);
  }
  audit(kind: string, session: string, details: unknown) {
    this.db.query("INSERT INTO receipts(kind,session,details,created) VALUES (?,?,?,?)").run(kind, session, canonical(details), Date.now() / 1000);
  }
  private eventBase(agent: string, session: string, key: string) {
    const original = `${CLIENT_ID}:${agent}:${session}:${key}`;
    if (!session.includes(":") && !key.slice(2).includes(":")) return original;
    // Reuse prior local identities across upgrades. New compound IDs must
    // never be mistaken for another message's part or evidence root.
    const row = this.db.query("SELECT envelope FROM identities WHERE id=?").get(original + ":part:0") as any;
    const old = row && JSON.parse(row.envelope);
    return old?.thread_id === session && old.metadata?.message_key === key
      ? original : `${CLIENT_ID}-v2:${agent}:${sha256(canonical([session, key]))}`;
  }
  canUseContext(cred: Credential, session: string, key: string, owner?: string | null) {
    if (this.capturePaused(session) || this.hasForeignIdentity(session, key, deliveryScope(cred))) return false;
    if (owner === undefined) return true;
    // On a protected lookup, old transcript text can be forwarded only if
    // this outbox captured it for the same speaker or assistant audience.
    const first = this.db.query("SELECT envelope FROM identities WHERE id=?")
      .get(this.eventBase(cred.agent_id, session, key) + ":part:0") as { envelope: string } | null;
    if (!first) return false;
    const event = JSON.parse(first.envelope);
    if (event.role === "user") return event.author_id === (owner ?? `${CLIENT_ID}:user:unknown`);
    return event.metadata?.conversation_audience === (owner === "alex" ? "agent" : "thread");
  }
  private hasForeignIdentity(session: string, key: string, scope: string) {
    // Transcript identity predates the choice of agent. Check all known parts,
    // including old, already delivered entries with no credential binding.
    return this.db.query(`SELECT 1 FROM identities i
      LEFT JOIN delivery_targets t ON t.id=i.id
      WHERE json_extract(i.envelope,'$.thread_id')=?
        AND json_extract(i.envelope,'$.metadata.message_key')=?
        AND t.scope IS NOT ? LIMIT 1`).get(session, key, scope);
  }
  /** Commit identity+revision+body before delivery. Unchanged content is a no-op. */
  enqueue(cred: Credential, session: string, m: Message, owner: string | null, companionCuration = false) {
    if (!["user", "assistant"].includes(m.role) || !fromSpeaker(m, m.role)) return;
    const { pieces, original } = captureParts(m.content, machineText);
    if (!pieces.length) return;
    const scope = deliveryScope(cred);
    const tx = this.db.transaction(() => {
      if (this.capturePaused(session) || this.hasForeignIdentity(session, m.key, scope)) return;
      const base = this.eventBase(cred.agent_id, session, m.key);
      let rootChanged = false;
      const prefix = base + ":part:";
      // A binary PK range treats case and %/_ literally.
      const old = this.db.query(`SELECT i.id,i.revision,i.digest,i.envelope,t.scope
        FROM identities i LEFT JOIN delivery_targets t ON t.id=i.id
        WHERE i.id>=? AND i.id<?`).all(prefix, base + ":part;") as any[];
      const previous = new Map<string, any>();
      for (const row of old) {
        if (!/^(?:0|[1-9]\d*)$/.test(row.id.slice(prefix.length))) continue;
        if (row.scope !== scope) return;
        previous.set(row.id, { ...row, envelope: JSON.parse(row.envelope) });
      }
      // Stop and SessionEnd rescan the transcript. Preserve the first capture's
      // speaker, audience and curation choice across edits and added parts.
      const first = previous.get(prefix + "0")?.envelope;
      // Older installs hashed the unmasked content. An upgrade alone
      // cannot authorize a new revision, even after retention expiry.
      if (original && !first?.masked_parts && first?.metadata?.part_count === original.length && original.every((piece, i) => {
        const old = previous.get(prefix + i);
        return old?.envelope.operation === "upsert" && stableDigest({ ...old.envelope, content: piece }) === old.digest;
      })) return;
      const shortened = (original?.length ?? 0) > 1 && pieces.length === 1;
      const curate = first ? first.companion_curation === true : companionCuration === true;
      const author_id = first ? first.author_id
        : m.role === "assistant" ? `agent:${cred.agent_id}` : owner || `${CLIENT_ID}:user:unknown`;
      const audience = first ? first.metadata?.conversation_audience
        : m.role === "assistant" ? (owner === "alex" ? "agent" : "thread") : undefined;
      for (const [index, piece] of pieces.entries()) {
        const changed = this.write(cred, {
          event_id: prefix + index, operation: "upsert", thread_id: session, role: m.role, author_id,
          occurred_at: first?.occurred_at ?? m.occurred_at, content: piece, evidence_root_ids: [base],
          ...(curate ? { companion_curation: true } : {}),
          metadata: { source: "claude-code-transcript", message_key: m.key, part_index: index, part_count: pieces.length,
            ...(shortened ? { atlas_partial_statement: 1 } : {}),
            ...(audience ? { conversation_audience: audience } : {}) },
        }, scope, previous.get(prefix + index), rootChanged);
        // Revising the root-owning part withdraws all its dependent evidence,
        // including unchanged tails. Queue those tails in the same transaction.
        if (index === 0) rootChanged = changed;
      }
      for (const row of previous.values()) {
        if (Number(row.id.slice(prefix.length)) < pieces.length) continue;
        const { envelope } = row;
        if (envelope.thread_id === session && envelope.metadata?.message_key === m.key && envelope.operation === "upsert")
          this.write(cred, { ...envelope, operation: "delete", content: "" }, scope, row);
      }
    });
    tx.immediate();
  }
  private write(cred: Credential, e: any, scope: string, prior: any, rootChanged = false) {
    const occurred_at = prior ? prior.envelope.occurred_at : e.occurred_at;
    const body: any = {
      client_id: CLIENT_ID, event_id: e.event_id, revision: 1, operation: e.operation, agent_id: cred.agent_id,
      thread_id: e.thread_id, role: e.role, author_id: e.author_id, occurred_at, observed_at: iso(),
      content: e.operation === "upsert" ? e.content : "", causal_parent_ids: [], evidence_root_ids: e.evidence_root_ids, metadata: e.metadata,
      // Absence is part of the stable digest of every pre-opt-in capture.
      ...(e.operation === "upsert" && e.companion_curation === true ? { companion_curation: true } : {}),
    };
    const digest = stableDigest(body);
    if (!rootChanged && prior && prior.digest === digest) return false;
    body.revision = prior ? prior.revision + 1 : 1;
    const { content, ...envelope } = body;
    // This version checked the complete source before splitting. This flag
    // is local only, outside the wire body and its stable digest.
    if (e.operation === "upsert") envelope.masked_parts = 1;
    this.db.query("INSERT INTO identities VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, digest=excluded.digest, envelope=excluded.envelope")
      .run(e.event_id, body.revision, digest, canonical(envelope));
    this.db.query("INSERT OR IGNORE INTO delivery_targets VALUES (?,?)").run(e.event_id, scope);
    this.db.query("INSERT INTO outbox(id,revision,body,created) VALUES (?,?,?,?)").run(e.event_id, body.revision, canonical(body), Date.now() / 1000);
    // A revision also supersedes obsolete unsent bodies.
    this.db.query("UPDATE outbox SET superseded=1, body='{}', error='source_revised_before_receipt' WHERE id=? AND revision<? AND acked=0")
      .run(e.event_id, body.revision);
    return true;
  }
  pending(cred: Credential, limit = 50) {
    return this.db.query<Pending, [string, number]>(pendingSQL + pendingOrder + " LIMIT ?").all(deliveryScope(cred), limit);
  }
  /** A held row remains pending and cannot consume the next 50 delivery
   * slots. Finish the read and close both cursors before any HTTP request. */
  readyForDelivery(cred: Credential, deadline: number) {
    const scope = deliveryScope(cred), rows: (Pending & { session: string })[] = [];
    // Skip held identities before loading potentially large bodies.
    const exclude = this.pausedCount() ? ` AND NOT EXISTS (SELECT 1 FROM identities i
      JOIN paused_sessions p ON p.thread_id=json_extract(i.envelope,'$.thread_id') WHERE i.id=o.id)` : "";
    const scan = this.db.prepare<Pending, [string]>(pendingSQL + exclude + pendingOrder);
    const parts = this.db.prepare<Pending & { acked: number; masked: number | null }, [string, string, string]>(
      `SELECT o.id,o.revision,o.body,o.acked,json_extract(i.envelope,'$.masked_parts') AS masked
      FROM identities i INDEXED BY transcript_identity
      CROSS JOIN outbox o ON o.id=i.id AND o.revision=i.revision
      CROSS JOIN delivery_targets t ON t.id=i.id
      WHERE json_extract(i.envelope,'$.thread_id')=? AND json_extract(i.envelope,'$.metadata.message_key')=?
        AND json_extract(i.envelope,'$.operation')='upsert' AND o.superseded=0 AND t.scope=?
      ORDER BY json_extract(i.envelope,'$.metadata.part_index')`);
    const checked = new Map<string, boolean>();
    try {
      for (const row of scan.iterate(scope)) {
        if (Date.now() >= deadline) break;
        const event = queuedEvent(row, cred.agent_id);
        if (!event || !validSession(event.thread_id) || this.capturePaused(event.thread_id)) continue;
        if (event.operation === "upsert" && (event.metadata?.part_count > 1 || event.metadata?.part_index > 0)) {
          const { thread_id, metadata: { message_key } } = event;
          if (typeof thread_id !== "string" || typeof message_key !== "string") continue;
          const key = canonical([thread_id, message_key]);
          if (!checked.has(key)) {
            // A credential in an older queue can cross a boundary.
            // Check every pending part. Legacy pending parts also need
            // the original delivered siblings, even after retention.
            const pieces: string[] = [];
            let valid = true, legacy = false;
            for (const part of parts.iterate(thread_id, message_key, scope)) {
              if (Date.now() >= deadline) { valid = false; break; }
              if (part.acked && part.body === "{}") continue;
              const sibling = queuedEvent(part, cred.agent_id);
              if (!sibling) { valid = false; break; }
              if (!part.acked && part.masked !== 1) legacy = true;
              pieces.push(sibling.content);
            }
            const complete = pieces.length === event.metadata.part_count;
            const full = complete ? pieces.join("") : "";
            checked.set(key, valid && (complete ? redact(full) === full : !legacy));
          }
          if (!checked.get(key)) continue;
        }
        rows.push({ ...row, session: event.thread_id });
        if (rows.length === 50) break;
      }
      return rows;
    } finally { scan.finalize(); parts.finalize(); }
  }
  /** V1.0 retained no credential identity. Explicit adoption binds unassigned
   * identities, even after local retention has removed the delivered body. */
  adopt(cred: Credential) {
    return this.db.query(`INSERT OR IGNORE INTO delivery_targets(id,scope)
      SELECT id,? FROM identities WHERE json_extract(envelope,'$.agent_id')=?`)
      .run(deliveryScope(cred), cred.agent_id).changes;
  }
  held(cred: Credential) {
    const held = this.db.query<Record<string, number>, [string]>(`SELECT
        (SELECT COUNT(*) FROM identities i LEFT JOIN delivery_targets d ON d.id=i.id WHERE d.scope IS NULL) AS legacy_identities,
        COUNT(*) FILTER (WHERE t.scope IS NULL) AS legacy_pending,
        COUNT(*) FILTER (WHERE t.scope<>?) AS other_credential_pending
      FROM outbox o LEFT JOIN delivery_targets t ON t.id=o.id WHERE o.acked=0 AND o.superseded=0`)
      .get(deliveryScope(cred));
    if (!this.pausedCount()) return held;
    const paused = this.db.query<{ paused_pending: number }, []>(`SELECT COUNT(*) AS paused_pending FROM paused_sessions p
      JOIN identities i ON json_extract(i.envelope,'$.thread_id')=p.thread_id
      JOIN outbox o ON o.id=i.id WHERE o.acked=0 AND o.superseded=0`).get();
    return { ...held, ...paused };
  }
  ack(id: string, revision: number, receipt: unknown, state = 1) {
    this.db.query("UPDATE outbox SET acked=?, receipt=?, error=NULL WHERE id=? AND revision=?").run(state, canonical(receipt), id, revision);
  }
  fail(id: string, revision: number, error: string) {
    this.db.query("UPDATE outbox SET error=? WHERE id=? AND revision=?").run(error, id, revision);
  }
  retain(days: number) {
    if (days > 0) {
      const cutoff = Date.now() / 1000 - 86400 * days;
      this.db.query("UPDATE outbox SET body='{}' WHERE acked<>0 AND body<>'{}' AND created<?").run(cutoff);
      this.db.query("DELETE FROM receipts WHERE created<?").run(cutoff);
    }
  }
  status() {
    const counts = this.db.query("SELECT acked, COUNT(*) AS n FROM outbox WHERE superseded=0 GROUP BY acked").all() as any[];
    return Object.fromEntries(counts.map((c) => [c.acked === 0 ? "pending" : c.acked === 1 ? "delivered" : "rejected", c.n]));
  }
}

async function post(cred: Credential, path: string, body: unknown, key: string, timeoutMs: number) {
  const response = await fetch(cred.url + path, {
    verbose:false,
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(Math.max(100, timeoutMs)),
    headers: { Authorization: `Bearer ${cred.token}`, "Content-Type": "application/json", "Idempotency-Key": key, "User-Agent": USER_AGENT },
    body: typeof body === "string" ? body : canonical(body),
  });
  let value: any = null;
  try { value = await response.json(); } catch { /* Non-JSON (e.g. an edge block page) is just a status. */ }
  return { status: response.status, value };
}

/** Deliver in FIFO order within a deadline. No retry inside a run; the next hook resumes. */
export async function flush(cred: Credential, box: Outbox, deadlineMs: number) {
  const until = Date.now() + deadlineMs;
  let delivered = 0;
  for (const row of box.readyForDelivery(cred, until - 100)) {
    const left = until - Date.now();
    if (left <= 100) break;
    // A different hook can commit a pause during the previous request.
    if (box.capturePaused(row.session)) continue;
    const key = "atlas-claude-code:" + sha256(`${row.id}:${row.revision}`);
    let result;
    try { result = await post(cred, "/v1/events", row.body, key, Math.min(5000, left)); }
    catch (e) { box.fail(row.id, row.revision, e instanceof Error ? e.name : "network_error"); break; }
    const data = result.value?.data, code = result.value?.error?.code;
    if (result.status === 200 && data?.durable === true && ["accepted", "duplicate", "stale"].includes(data.status)) {
      box.ack(row.id, row.revision, data); delivered++; continue;
    }
    // The service's deterministic notification refusal is a handled capture skip.
    if (result.status === 400 && code === "automatic_status_notification") {
      box.ack(row.id, row.revision, { durable: false, status: "skipped", reason_code: code }, 1); continue;
    }
    // Other permanent request errors must not block the FIFO forever; keep them inspectable.
    if ([400, 409, 413, 415, 422].includes(result.status)) {
      box.ack(row.id, row.revision, { durable: false, status: "rejected", http_status: result.status, reason_code: code ?? null }, 2); continue;
    }
    box.fail(row.id, row.revision, `http_${result.status}${code ? ":" + code : ""}`);
    break; // Auth, rate limit, outage: stop and resume on the next hook.
  }
  return delivered;
}

/** One recall attempt per prompt. Failures are audited locally and never retried in the turn. */
export async function recall(cred: Credential, box: Outbox, input: any, history: Message[], s: Settings, truncated = false) {
  const session = validSession(input.session_id) ? input.session_id : "";
  if (s.capture_paused) { box.pauseCapture(session); return ""; }
  if (box.capturePaused(session)) return "";
  const companion = s.companion === true;
  const scope = requestedScope(s);
  const threadOnly = scope === "thread";
  if (threadOnly && !session) return "";
  if ((input.hook_event_name !== undefined && input.hook_event_name !== "UserPromptSubmit") ||
      typeof input.prompt !== "string" || !fromSpeaker(input, "user") ||
      (input.message != null && !fromSpeaker(input.message, "user"))) return "";
  const prompt = speech([input.prompt]);
  // The prompt may precede its transcript row. Act locally before clipping
  // or sending anything, including when a prior prompt hook was missed.
  if (recordingRequest(prompt) || history.some(m => m.role === "user" &&
      fromSpeaker(m, "user") && recordingRequest(m.content))) {
    if (session) box.pauseCapture(session);
    return "";
  }
  const query = maskedPreview(prompt, 16_000, "head");
  if (!query?.trim() || query !== prompt && (machineText(prompt.slice(0, 16_000)) || machineText(query))) return "";
  // The current prompt may or may not be in the transcript yet; never use it as its own context.
  const prior = history.length && history.at(-1)!.role === "user" && history.at(-1)!.content === prompt.trim() ? history.slice(0, -1) : history;
  const recent = prior.slice(-2);
  const localSpeech = recent.filter(m => ["user", "assistant"].includes(m.role) && fromSpeaker(m, m.role));
  // A prompt can arrive before Stop records the previous exchange. A
  // genuine local warning or assignment can still veto this lookup.
  // Check the full turn before clipping, without forwarding its words.
  if (scope && (publicAudience(unquotedSpeech(prompt)) || assignedExercise(localSpeech,prompt) ||
      localSpeech.some(m=>m.role==="assistant" && reportedSpeaker(m.content)) ||
      priorRestriction(prompt,localSpeech.filter(m=>m.role==="user").map(m=>m.content)))) return "";
  // Do not forward an old workspace's queued messages through a follow-up query.
  const speaker = scope ? s.owner_author_id ?? null : undefined;
  const safeHistory = localSpeech.length===recent.length &&
    localSpeech.every(m => box.canUseContext(cred, session, m.key, speaker)) ? localSpeech : [];
  // Preserve the overflow signal for attribution checks at the server.
  // If clipping removed a machine example's framing, omit the exchange.
  const width = companion ? 601 : 600;
  const clipped = safeHistory.map(m => ({ role: m.role, content: maskedPreview(m.content, width, "tail") }));
  if (clipped.some((item, i) => !item.content || companion &&
      safeHistory[i].content.length > 600 && item.content.length <= 600)) return "";
  const recent_context = clipped.some((m, i) => machineText(m.content!) ||
    machineText(safeHistory[i].content.slice(-width))) ? [] : clipped;
  const started = performance.now();
  const budget = Number.isInteger(s.max_recall_tokens) ? Math.max(0, Math.min(4000, s.max_recall_tokens!)) : 1200;
  const timeout = Number.isFinite(s.recall_timeout_seconds) ? Math.max(100, Math.min(15_000, Math.round(1000 * s.recall_timeout_seconds!))) : 10_000;
  const wait = s.embedding_wait_ms;
  try {
    const result = await post(cred, "/v1/recall", {
      agent_id: cred.agent_id, thread_id: session || "claude-code", query, recent_context,
      session_start: !truncated && prior.length === 0, token_budget: budget, response_format: "native-v1",
      ...(companion ? { companion: true } : {}),
      ...(companion && s.companion_details && !threadOnly && prompt.length<=16_000 ? {companion_details:true} : {}),
      ...(threadOnly ? { conversation_scope: "thread", unverified_speaker: true }
        : scope ? { unverified_speaker: false } : {}),
      ...(wait !== undefined && Number.isInteger(wait) && wait >= 0 && wait <= 3000 ? { embedding_wait_ms: wait } : {}),
    }, "atlas-claude-code-recall:" + crypto.randomUUID(), timeout);
    if (box.capturePaused(session)) return "";
    const ms = Math.round(performance.now() - started);
    if (result.status !== 200) {
      box.audit("recall_failure", session, { http_status: result.status, service_code: result.value?.error?.code ?? null, request_ms: ms, retry_policy: "next_prompt" });
      return "";
    }
    const data = result.value.data;
    // Earlier servers can silently ignore an unfamiliar request field.
    const confirmed = data?.retrieval?.conversation_scope;
    if (scope && confirmed !== "thread" && confirmed !== scope) {
      box.audit("recall_failure", session, { type: "conversation_scope_unconfirmed", request_ms: ms, retry_policy: "next_prompt" });
      return "";
    }
    box.audit("recall", session, { recall_id: data.recall_id, request_ms: ms, budget, memory_ids: (data.memories ?? []).map((m: any) => m.id) });
    return String((companion ? data.agent_context ?? data.context : data.context) ?? "").trim();
  } catch (e) {
    box.audit("recall_failure", session, { type: e instanceof Error ? e.name : "error", request_ms: Math.round(performance.now() - started), retry_policy: "next_prompt" });
    return "";
  }
}

function capture(cred: Credential, box: Outbox, input: any, s: Settings) {
  const session = input.session_id;
  if (!validSession(session) || typeof input.transcript_path !== "string") return;
  const messages = transcriptMessages(input.transcript_path);
  // Check the entire genuine exchange before creating a single new
  // identity. Stop and SessionEnd can arrive without a prompt hook.
  if (messages.some(m => m.role === "user" && recordingRequest(m.content))) {
    box.pauseCapture(session);
    return;
  }
  for (const m of messages)
    box.enqueue(cred, session, m, s.owner_author_id ?? null, s.companion_curation);
}

async function readStdin() {
  try { return JSON.parse(await Bun.stdin.text() || "{}"); } catch { return {}; }
}

export async function main(argv = process.argv.slice(2)) {
  const [mode, dataArg] = argv;
  if (mode === "headers") {
    const s = settings();
    if (s.capture_paused) { process.stdout.write("{}"); return; }
    // MCP headersHelper: the token comes from the private file, never from config or env.
    const cred = credential();
    // The MCP client separately resolves the URL from .mcp.json. Never release
    // a self-hosted bearer to the hosted default or another configured origin.
    if (endpoint(process.env.ATLAS_URL || DEFAULT_MCP_BASE) !== cred.url)
      throw new PluginError("atlas_mcp_url_mismatch");
    process.stdout.write(JSON.stringify({
      Authorization: `Bearer ${cred.token}`, "X-Atlas-Capture": "automatic",
      ...(s.companion === true ? { "X-Atlas-Companion": "true" } : {}),
      ...(s.companion_curation === true ? { "X-Atlas-Companion-Curation": "true" } : {}),
      ...(s.companion && s.companion_details && s.owner_author_id==="alex" ? { "X-Atlas-Companion-Details": "true" } : {}),
      ...(requestedScope(s) === "thread" ? { "X-Atlas-Unverified-Speaker": "true" } : {}),
    }));
    return;
  }
  const dir = dataArg && !dataArg.includes("${") ? dataArg : process.env.CLAUDE_PLUGIN_DATA || join(homedir(), ".claude", "plugins", "data", "atlas-memory");
  if (mode === "status" || mode === "adopt-outbox") {
    const cred = existsSync(credentialPath()) ? credential() : undefined;
    if (mode === "adopt-outbox" && !cred) throw new PluginError("atlas_credential_required");
    const box = new Outbox(dir);
    try {
      const adopted = mode === "adopt-outbox" ? box.adopt(cred!) : undefined;
      console.log(JSON.stringify({
        version: VERSION, credential_file: credentialPath(), credential_present: !!cred,
        outbox: box.status(), held: cred ? box.held(cred) : undefined, adopted, paused_sessions: box.pausedCount() || undefined,
      }, null, 2));
    } finally { box.close(); }
    return;
  }
  if (!["prompt", "stop", "end"].includes(mode)) { console.error("usage: atlas.ts prompt|stop|end|headers|status|adopt-outbox [data-dir]"); return; }
  const input = await readStdin();
  const configured = existsSync(credentialPath());
  let s: Settings;
  try { s = settings(); } catch (e) { if (!configured) return; throw e; }
  if (!s.capture_paused && !configured) return;
  const box = new Outbox(dir);
  try {
    // Mark before reading a transcript or credential. A later Stop can
    // arrive after settings were restored or credentials were installed.
    if (s.capture_paused) { box.pauseCapture(input.session_id); return; }
    if (box.capturePaused(input.session_id)) return;
    const cred = credential();
    if (mode === "prompt") {
      const history = input.session_id && typeof input.transcript_path === "string"
        ? promptHistory(input.transcript_path, input.prompt) : { messages: [], truncated: false, suppressed: false };
      if (history.suppressed) return;
      const packet = await recall(cred, box, input, history.messages, s, history.truncated);
      if (packet) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: packet } }));
    } else {
      capture(cred, box, input, s);
      if (box.capturePaused(input.session_id)) return;
      await flush(cred, box, mode === "stop" ? 8000 : 6000);
      box.retain(Number(s.retention_days ?? 30));
    }
  } finally { box.close(); }
}

if (import.meta.main) {
  try { await main(); }
  catch (e) {
    // JSON parser errors can include credential fragments.
    console.error(`atlas-memory: ${e instanceof PluginError ? e.message : "hook_failed"}`);
    if (process.argv[2] === "adopt-outbox") process.exit(1);
  }
  process.exit(0);
}
