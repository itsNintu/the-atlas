import { hash, type Store } from "./store.ts";
import { multipartEpisode, partialStatementSQL } from "./companion-contract.ts";
import { parseSupport, supportScope, type SupportRule } from "./companion-support.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

// This key is sensitive derived data. Binding it to the event prevents
// cross-event joins. It is never returned as evidence or used as a grant.
export function withdrawalKey(eventPk:string,rule:SupportRule) {
  return hash(JSON.stringify([eventPk,supportScope(rule)]));
}

// A shared assertion can paraphrase a standing instruction. Keep the
// private wording out of the shared excerpt. Remember only to suppress a
// literal rendering, and which already authorized rule it can withdraw.
export function markPreferenceSource(store:Store,e:any) {
  if (e.role!=="user" || e.author_id!=="alex" || e.companion_curation!==1 || !e.content ||
      e.content.length>360 || multipartEpisode(e) || automaticStatusNotification(e)) return;
  const rule=parseSupport(e.content);
  if (!rule) return;
  // The worker can supply a chunk. Compare against the whole current
  // event rather than trusting that chunk or caller-provided metadata.
  store.run(`INSERT OR IGNORE INTO memory_preference_sources(event_pk,withdrawal_key)
    SELECT e.id,? FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.id=? AND e.content=? AND e.companion_curation=1 AND e.role='user' AND e.author_id='alex'
      AND e.operation='upsert' AND NOT ${partialStatementSQL("e.metadata_json")}
      AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)`,
    rule.withdrawn ? withdrawalKey(e.id,rule) : null,e.id,e.content);
}
