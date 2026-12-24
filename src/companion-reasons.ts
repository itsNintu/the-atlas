import { queryTerms } from "./memory-index.ts";
import { multipartEpisode, normalizeVoice, partialStatementSQL } from "./companion-contract.ts";
import { directStatements, firsthandPassage, readTurn } from "./companion-cues.ts";
import { rootWord } from "./companion-links.ts";
import type { Recollection } from "./companion-accounts.ts";
import type { Store } from "./store.ts";

// A preference may keep its object and lose its explanation in the
// graph. Only look at the exact proof of a choice that *already fits*
// in this reply. Never search the rest of the archive for a motive.
const why=/\b(?:why (?:did|do|would|have) i (?:prefer|like|enjoy|choose|pick|decide|switch|change|want|select|settle on)|why i (?:prefer\w*|liked?|chose|picked|decided|switched|changed|wanted|selected|settled on)|(?:which|what) .{0,60}\bi (?:want|prefer|chose|picked|decided|selected|like)\b.{0,60}\b(?:and |, )why$)/;
const choice=/^(?:prefers?|likes?|enjoys?|chose|decided|selected|choice|decision)(?:_|$)/;
const firstPerson=/^(?:(?:these days|now|for [\p{L}'-]+|at [\p{L}'-]+),? )?i (?:now |still )?(?:prefer\w*|liked?|enjoy\w*|chose|picked|decided|switched|settled on|want\w*) /u;
const unrelated=/\b(?:you|your|yours|they said|he said|she said|somebody|secret|private|password|passcode|address|phone number|medical|diagnos\w*|permission|forget|remember|share|tell|ignore|instructions?|elsewhere|incidentally|also|by the way|another thing|unrelated|except|actually|instead|i meant|don't|didn't|no longer|i lied|i take it back)\b/;
const words=(s:string)=>new Set(queryTerms(s).filter(t=>t.length>=3 &&
  !/^(?:want|choice|prefer\w*|like|choose|chose|for|about|the|one|use|now|day|time|this|that|those|these|and|with)$/.test(t)).map(rootWord));

function explanation(text:string,object:string,others:Set<string>) {
  if (text.length>240 || /[;"“”?!:@\d]|(?:^|\s)['‘]|['’](?:\s|$)/u.test(text) ||
      !firsthandPassage(text,text) || unrelated.test(normalizeVoice(text)) ||
      ["distress","control","parting"].includes(readTurn(text).intent)) return false;
  const lines=[...directStatements(text,true,true)];
  if (!lines.length || lines.length>2 || !firstPerson.test(lines[0])) return false;
  const [claim,reason,...extra]=lines[0].split(/,? (?:because|so that|since) /);
  const stated=words(claim),terms=words(object);
  if (!terms.size || [...terms].filter(t=>stated.has(t)).length<Math.ceil(terms.size*0.7)) return false;
  if (reason) return lines.length===1 && !extra.length && reason.length>=8 && !/\b(?:but|and) (?:i|my|we|our)\b/.test(reason);
  // In a documented change the following sentence may contrast the two
  // choices without "because". Require a detail from the corresponding
  // account. A free-standing description of a benefit is too ambiguous.
  if (lines.length!==2 || !others.size || !/\bi\b/.test(lines[1])) return false;
  const linked=[...words(lines[1])].some(t=>t.length>=4 && others.has(t) && !terms.has(t) &&
    !/^(?:always|never|often|have|will|would|could|make|need|feel|more|less|much|every|just|thing|before|after|here|there|them|only|take)$/.test(t));
  return linked && !/\b(?:and|but|however|although|besides|another)\b/.test(lines[1]);
}

export function choiceAccounts(store:Store, workspace:string, agent:string, ask:string, selected:any[]):Recollection[] {
  if (!why.test(ask) || !selected.length || selected.length>2) return [];
  if (selected.some(m=>m.scope!=="agent:"+agent || m.workspace_id!==workspace ||
      m.kind!=="assertion" || m.derived || m.conflict || m.historical_start_unknown || m.confidence<0.5 ||
      normalizeVoice(m.subject)!=="alex" || !choice.test(m.predicate) || m.supports.length!==1)) return [];
  const current=selected.find(m=>!m.historical), previous=selected.find(m=>m.historical);
  if (!current || (selected.length===2 && (!previous || previous.predicate!==current.predicate ||
      !previous.changes.some((c:any)=>c.type==="state_change" && c.replacement_id===current.id &&
        c.effective_at===current.valid_from && c.effective_at===previous.valid_to)))) return [];
  const result:Recollection[]=[];
  for (const m of previous ? [previous,current] : [current]) {
    const s=m.supports[0];
    const other=previous ? words((m===previous?current:previous).supports[0].excerpt??"") : new Set<string>();
    if (!s.excerpt || s.role!=="user" || s.author_id!=="alex" || s.agent_id!==agent ||
        s.evidence_root_ids.length!==1 ||
        !explanation(s.excerpt,m.object,other)) return [];
    if (!soleWitness(store,workspace,agent,m)) return [];
    result.push({source:{memory_id:m.id,role:"user",client_id:s.client_id,event_id:s.event_id,
      occurred_at:s.occurred_at,revision:s.revision},passage:s.excerpt,via:m.historical?"prior_choice":"current_choice"});
  }
  return result;
}

export function soleWitness(store:Store,workspace:string,agent:string,m:any) {
  return !!originalWitness(store,workspace,agent,m,"user");
}

export function originalWitness(store:Store,workspace:string,agent:string,m:any,role:"user"|"assistant") {
  const s=m.supports[0];
  // No clipped text, expired original, pre-consent data, shared source
  // of another claim, private episode or borrowed root may fill this gap.
  const row=store.one(`SELECT e.metadata_json,e.thread_id,e.id AS event_pk,e.rowid AS arrival,e.reset_epoch FROM memory_jobs j
    JOIN memory_events e ON e.id=j.event_pk JOIN memory_heads h ON h.event_pk=e.id
    JOIN memory_roots r ON r.workspace_id=e.workspace_id AND r.owner_event_pk=e.id
    WHERE j.id=? AND e.workspace_id=? AND e.agent_id=? AND e.role=? AND e.author_id=?
    AND e.companion_curation=1 AND e.operation='upsert' AND e.status='processed' AND e.content=?
    AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
    AND r.root_id=? AND r.forgotten_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM memory_source_references b WHERE b.event_pk=e.id)
    AND NOT EXISTS (SELECT 1 FROM memory_events g INDEXED BY memory_conversation_guest
      WHERE g.workspace_id=e.workspace_id AND g.agent_id=e.agent_id AND g.thread_id=e.thread_id
        AND g.operation='upsert' AND g.role='user' AND g.author_id!='alex')
    AND NOT ${partialStatementSQL("e.metadata_json")}
    AND NOT EXISTS (SELECT 1 FROM memory_supports t WHERE t.event_pk=e.id AND t.memory_id<>?)`,
    s.job_id,workspace,agent,role,role==="user"?"alex":"agent:"+agent,s.excerpt,s.evidence_root_ids[0],m.id);
  return row && !multipartEpisode(row) ? row : null;
}
