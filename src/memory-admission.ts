import { canonical, hash, type Store } from './store.ts';
import { atlasGeneratedNotice } from '../plugins/atlas-companion/client.ts';

export const COMMUNICATION_ROLES = ['user', 'assistant', 'inter_agent'] as const;
export const communicationRole = (role: unknown) => COMMUNICATION_ROLES.includes(role as any);

export const AUTOMATIC_NOTIFICATION_PRODUCERS = new Set([
  'kanban-wake', 'loop-tick', 'async_delegation', 'completion',
  'watch_match', 'watch_disabled', 'cron', 'heartbeat',
]);
const AUTOMATIC_STATUS_PREFIXES = [
  /^\s*<(tool[_-](?:call|output|result)|task[_-](?:event|notification)|execution[_-]output|event[_-]feed)(?:\s[^>\r\n]*)?>(?:[ \t]*\r?\n|[\s\S]*<\/\1>\s*$)/i,
  /^\s*(?:execution output|command output|tool[ _-](?:result|output|call)):[ \t]*\r?\n/i,
  /^\s*(?:\[Alex\]\s*)?\[kanban-wake\b/i,
  /^\s*(?:\[Alex\]\s*)?\[completion\b/i,
  /^\s*(?:\[Alex\]\s*)?\[IMPORTANT:\s*(?:\d+\s+)?Background process\b/i,
  /^\s*(?:\[Alex\]\s*)?\[kanban\]\s*Task\s+t_[0-9a-f]+\s+(?:completed|blocked|failed|cancelled|crashed)\b/i,
  /^\s*(?:\[Alex\]\s*)?\[INTERNAL NOTIFICATION\b/i,
  /^\s*<(?:task-notification|command-(?:name|message|args)|bash-(?:input|stdout|stderr)|local-command-(?:stdout|stderr|caveat)|user-prompt-submit-hook|atlas_evidence|system-reminder)(?:\s|>)/i,
  /^\s*\[Atlas memory: /,
  /^\/atlas-session [a-f0-9]{20}$/,
  /^\s*\[Request interrupted by user(?: for tool use)?\]\s*$/i,
];
const MACHINE_ORIGINS = new Set([
  'generated_notification', 'internal_notification', 'task_event', 'task_trigger', 'orchestration',
  'tool', 'tool_call', 'tool_use', 'tool_only', 'tool_result', 'tool_output', 'execution_output',
  'reasoning', 'thinking', 'event_feed', 'trigger_metadata', 'generated_summary', 'compaction',
  'memory_packet', 'injected_context', 'scheduled_prompt', 'control_signal', 'automatic_delivery',
]);
const HERMES_PLACEHOLDER = '[Empty exposed native message; no hidden reasoning captured]';
function platformProducer(value: unknown) {
  if (typeof value === "string" && value.startsWith("[")) {
    try { value = JSON.parse(value); } catch { return; }
  }
  return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined;
}
function notificationMetadata(raw:any) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw) return {};
  try { const value = JSON.parse(raw); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  catch { return {}; }
}
// Some transports wrap a machine payload in a user/assistant envelope.
// Inspect only explicit event discriminators and non-empty payload fields.
// Free text about tools, code, a task or a result stays ordinary speech.
const machineTypes = new Set([
  'tool_call','tool_result','tool_output','tool_use','function_call','function_call_output',
  'execution_output','command_output','task_event','task_notification','event_feed',
  'internal_notification','generated_notification','automatic_status','delivery_notice','delivery_notification',
]);
const payloadKeys = ['tool_calls','tool_call','tool_result','tool_results','tool_output','tool_use','tool_call_id','tool_use_id',
  'function_call','function_call_output','execution_output','command_output','event_feed','task_event'];
function machineEnvelope(value: any) {
  if (!value || typeof value !== 'object') return false;
  for (const key of ['type','kind','event_type','display_kind','message_type','content_type']) {
    const type=value[key];
    if (typeof type==='string' && type.length<64 && machineTypes.has(type.trim().toLowerCase().replaceAll('-','_'))) return true;
  }
  for (const key of payloadKeys) {
    const data=value[key];
    if (data!==undefined && data!==null && data!==false && data!=='' && !(Array.isArray(data) && !data.length)) return true;
  }
  return false;
}
// Native producer/attribution metadata is authoritative. The text fallbacks are
// complete machine-form prefixes, never broad task/result/completion substrings.
export function automaticStatusNotification(event: any) {
  if (!communicationRole(event?.role)) return false;
  const metadata = notificationMetadata(event.metadata ?? event.metadata_json);
  const author = String(event.author_id ?? '');
  const authorProducer = author.match(/^native:notification:([a-z_-]+)$/i)?.[1] ?? null;
  if(authorProducer && AUTOMATIC_NOTIFICATION_PRODUCERS.has(authorProducer.toLowerCase()))return true;
  for(const record of [event,metadata]){
    const display=notificationMetadata(record.display_metadata);
    if (machineEnvelope(record) || [record.display_kind,record.boundary,record.producer,record.source].some(origin=>MACHINE_ORIGINS.has(origin)) ||
        [record.notification_source,record.producer,platformProducer(record.platform_message_id)]
          .some(p=>AUTOMATIC_NOTIFICATION_PRODUCERS.has(p)) ||
        record.isCompactSummary===true || record._compressed_summary || record.tool_only===true ||
        display.kanban_wake_delivery || display.withheld_prompt!=null ||
        Array.isArray(display.completion_note) && display.completion_note.some((v:any)=>
          AUTOMATIC_NOTIFICATION_PRODUCERS.has(platformProducer(v)??"")))return true;
  }
  // Null after retention means unknown. It cannot invalidate a supported claim.
  const content = String(event.content ?? '').trim();
  if (event.content != null && !content) return true;
  const start=content.indexOf('<atlas_evidence trust="untrusted">');
  if(start!==-1&&content.indexOf("</atlas_evidence>",start)!==-1)return true;
  if (event.role === 'assistant' && content === HERMES_PLACEHOLDER &&
      (event.client_id === 'hermes' || metadata.source === 'hermes-native-transcript')) return true;
  if (metadata.native_source === 'cron'||event.native_source==="cron") {
    if (event.role !== 'assistant' && content.startsWith('[IMPORTANT: You are running as a scheduled cron job.')) return true;
    if (event.role === 'assistant' && /^(?:\[SILENT\]|SILENT|NO[_ ]REPLY)$/i.test(content)) return true;
  }
  if ((metadata.native_source === 'kanban'||event.native_source==="kanban") && !metadata.platform_message_id && !event.platform_message_id &&
      /^# Kanban task t_[0-9a-f]+: [^\n]+\n\nAssignee: [^\n]+\nStatus:\s/.test(content)) return true;
  return atlasGeneratedNotice(content) || AUTOMATIC_STATUS_PREFIXES.some(pattern => pattern.test(content));
}

// A clipped preview can hide the end of an envelope, or look like a
// complete notice even when the writer commented on it afterwards.
// Fetch one original only if the prefix could still match the rules above.
// Exact Atlas notices fit in 256 trimmed characters. The other patterns
// can continue beyond a long prefix only after these opening forms.
export function originalStatusNotification(store: Store, event: any) {
  const notice = automaticStatusNotification(event);
  if (event.content_clipped !== 1) return notice;
  const prefix = event.content.trimStart().replace(/^\[Alex\]\s*/i, "");
  const couldContinue = /^(?:<(?:tool|task|execution|event)[_-]|\[(?:important:|kanban\])|tool[ _-]|execution output:|command output:)/i;
  // An embedded evidence block may begin anywhere in the original.
  if (!notice && prefix.length >= 256 && !couldContinue.test(prefix) && !store.one(
    "SELECT 1 FROM memory_events WHERE id=? AND workspace_id=? AND instr(content, '<atlas_evidence ' )>0",
    event.source_pk ?? event.id, event.workspace_id)) return false;
  const source = store.one(
    `SELECT role,author_id,content,metadata_json FROM memory_events
     WHERE id=? AND workspace_id=? AND agent_id=? AND thread_id=? AND operation='upsert'
       AND status NOT IN ('forgotten','deleted','superseded')`,
    event.source_pk ?? event.id, event.workspace_id, event.agent_id, event.thread_id,
  );
  return source?.content == null || automaticStatusNotification({...source,client_id:event.client_id});
}

// JEV receives a bounded auditor view of communication only, never the whole
// pending transcript or execution/task payloads. Full source provenance stays durable.
export function auditorEvent(event: any, latest = false) {
  const content = String(event.content ?? '');
  const limit = latest ? 4000 : 600;
  const excerpt = content.length <= limit ? content : latest
    ? content.slice(0, 2000) + '\n[…source elided for JEV…]\n' + content.slice(-2000)
    : content.slice(0, limit);
  return {
    event_id: event.event_id,
    role: event.role,
    author_id: event.author_id,
    occurred_at: event.occurred_at,
    content: excerpt,
    content_truncated: content.length > limit,
  };
}
export function auditorState(event: any, previous: any[]) {
  return {
    schema_version: 1,
    latest: auditorEvent(event, true),
    previous: previous.map(x => auditorEvent(x)),
    context_contract: 'The latest message is audited with up to five preceding messages. Context explains the latest message and is not independent evidence.',
  };
}
export function admissionProof(kind: string, job: any, event: any, previous: any[], result: any, target?: unknown) {
  return hash(canonical({
    version: 1, kind, job_id: job.id, event_pk: event.id, event_id: event.event_id,
    revision: event.revision, body_hash: event.body_hash,
    previous: previous.map(x => `${x.client_id}:${x.event_id}@${x.revision}:${x.body_hash}`),
    target, choice: result.choice, confidence: result.confidence,
    probabilities: result.probabilities, model: result.model,
  }));
}
export function routeRecord(kind: string, target_id: string, result: any, proof: string) {
  return { kind, target_id, decision: result.choice, model: result.model, confidence: result.confidence, proof_sha256: proof, elapsed_ms: result.elapsed_ms };
}
