import {assignedExercise} from "../plugins/atlas-memory/scripts/discretion.ts";
import {multipartEpisode,partialStatementSQL} from "./companion-contract.ts";
import {threadDialogue,type AffectedTurn,type ViewOrigin} from "./companion-echo.ts";
import {privateRequestSQL,requestOriginSQL} from "./companion-request-source.ts";
import type {Store} from "./store.ts";

type Turn={id:string;role:string;content:string;companion_curation:number;author_id:string;metadata_json?:string};

// Match the host's last two spoken turns. Resolve their identities
// before looking at the authorized text. Deleting an intervening line
// cannot turn an older, completed exercise into a new assignment.
// A later edit or a backfill cannot supply the original framing.
export function assignedRequest<T extends Turn>(store:Store,e:ViewOrigin,visible:(id:string)=>T|null,
    checked?:Set<T>,affected?:AffectedTurn) {
  const first=store.one(`SELECT e.rowid AS seq,e.agent_id,e.thread_id,e.role,e.author_id,e.companion_curation,e.occurred_at,e.accepted_at,
      (e.id=h.event_pk OR (e.principal_id=head.principal_id AND e.roots_json=head.roots_json
        AND e.causal_json='[]' AND ${privateRequestSQL} AND NOT ${partialStatementSQL("e.metadata_json")}
        AND NOT EXISTS (SELECT 1 FROM memory_source_references r WHERE r.event_pk=e.id))) AS same_origin
    FROM memory_events e JOIN memory_heads h ON h.workspace_id=e.workspace_id AND h.client_id=e.client_id AND h.event_id=e.event_id
    JOIN memory_events head ON head.id=h.event_pk AND head.reset_epoch=e.reset_epoch
    WHERE e.workspace_id=? AND e.client_id=? AND e.event_id=? AND e.reset_epoch=?
    ORDER BY e.revision LIMIT 1`,e.workspace_id,e.client_id,e.event_id,e.reset_epoch);
  if (!first?.same_origin || first.occurred_at!==e.occurred_at || first.thread_id!==e.thread_id || first.agent_id!==e.agent_id || first.role!=="user" ||
      first.author_id!=="alex" || first.companion_curation!==1) return false;
  const prior=store.all(`SELECT id,status,occurred_at,accepted_at ${threadDialogue}
    AND rowid<? AND occurred_at<=? ORDER BY rowid DESC LIMIT 2`,
    e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,first.seq,first.occurred_at);
  if (affected && !prior.some(affected)) return false;
  const speech:T[]=[];
  for (const message of prior) {
    if (message.accepted_at>first.accepted_at || message.occurred_at>e.occurred_at) break;
    const row=visible(message.id);
    if (!row || row.companion_curation!==1 || row.content.length>16_000 || multipartEpisode(row) ||
        row.author_id!==(row.role==="user"?"alex":"agent:"+e.agent_id)) break;
    speech.unshift(row);
  }
  if (!assignedExercise(speech)) return false;
  for (const row of speech) checked?.add(row);
  return true;
}

// Verify both heads while each still owns its root. An existing veto
// can follow an edit without reading the instruction or either body.
export function privateRequestLine(store:Store,event:string,excluded=false) {
  return !!store.one(`SELECT 1 FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.id=? AND e.status IN ('pending','processed','captured')
      ${excluded?"AND EXISTS (SELECT 1 FROM memory_request_exclusions x WHERE x.event_pk=e.id)":""}
      AND ${requestOriginSQL} AND ${privateRequestSQL} AND NOT ${partialStatementSQL("e.metadata_json")}`,event);
}

// A veto belongs to the assigned line alone. Neither the prompt's
// words nor a reference to its author or event are retained here.
export function excludeRequest(store:Store,id:string) {
  store.run("INSERT OR IGNORE INTO memory_request_exclusions(event_pk) VALUES (?)",id);
}
