import { difficultConcept, discussesLesson, earlierConcepts } from "./companion-support-concepts.ts";
import { completedRequestSQL, originalRequestSQL } from "./companion-request-source.ts";
import { hash, type Store } from "./store.ts";
import { multipartEpisode, partialStatementSQL } from "./companion-contract.ts";
import { parseSupport, supportScope, type SupportRule } from "./companion-support.ts";
import { earlierRecordScopes } from "./companion-support-outcomes.ts";
import { earlierMenuTopics } from "./companion-support-meals.ts";
import { earlierMistakeTopics } from "./companion-support-situations.ts";
import { earlierLossTopics } from "./companion-support-setbacks.ts";
import { earlierStarts } from "./companion-support-start.ts";
import { countedOptions, tornSubject } from "./companion-support-indecision.ts";
import { earlierReviewTopic } from "./companion-support-review.ts";
import { narrowerRefusal, overlappingSubjects, partsOfStyle, topicForms, type Condition, type SupportStyle } from "./companion-support-scope.ts";
import { automaticStatusNotification, originalStatusNotification } from "./memory-admission.ts";
import { ownerThreadSQL } from "./recall-conversation.ts";
import { originColumns } from "./recall-hydration.ts";
import { directedLegacyRequest } from "./companion-view-exclusions.ts";
import type { CompanionRead, SupportedPreference } from "./companion-evidence.ts";

// This key is sensitive derived data. Binding it to the event prevents
// cross-event joins. It is never returned as evidence or used as a grant.
type Withdrawal=SupportRule & {withdrawn:true};
function withdrawalKey(eventPk:string,rule:Withdrawal,privateSource=false) {
  // Preserve the earlier representation for a whole-situation withdrawal.
  const parts=privateSource ? ["private",eventPk] : [eventPk];
  parts.push(JSON.stringify([rule.trigger,rule.topic??""]));
  if (rule.withdraws) parts.push(rule.withdraws);
  return hash(JSON.stringify(parts));
}

// Earlier workers kept the words of “we discuss how an engine works”
// as a topic, but stored “I ask how an engine works” without its subject.
// The latter marker can veto an explanation, never identify its subject.
// Look up only the bounded forms of an already eligible request.
function* previousScopes(scope:Withdrawal,current:Condition[]):Generator<Withdrawal> {
  const {trigger,topic}=scope;
  if (trigger==="mistake") {
    yield scope;
    for (const old of earlierMistakeTopics(topic)) yield {...scope,trigger:"topic",topic:old};
    return;
  }
  if (!topic) { yield scope; return; }
  const forms=topicForms(trigger,topic);
  for (const label of forms) yield {...scope,topic:label};
  // Earlier workers treated being torn between named options as an
  // ordinary choice. A counted refusal without a subject also lost
  // the count, leaving only the older unqualified decision marker.
  const torn=trigger==="decision" && tornSubject.exec(topic);
  if (trigger==="decision" && countedOptions.test(topic)) yield {...scope,topic:undefined};
  else if (torn) for (const label of topicForms(trigger,torn[2])) yield {...scope,topic:label};
  if (trigger==="stuck") for (const earlier of earlierStarts(topic)) yield {...scope,topic:earlier};
  if (trigger==="stuck") for (const earlier of earlierMenuTopics(topic)) yield {...scope,topic:earlier};
  // Older workers recorded "a bad day at work" as hardship at work.
  // The ambiguous marker can still veto this narrower response.
  if (trigger==="rough_day") {
    yield {...scope,trigger:"hardship"};
    // "When I talk about a bad day at work" had a literal topic.
    for (const adjective of ["bad","rough","difficult","hard","tough"])
      for (const day of ["day","days"])
        yield {...scope,trigger:"topic",topic:adjective+" "+day+" at "+topic};
  }
  // A report of losing a match used to retain its article and the
  // word "losing". A surviving marker can still veto that response.
  if (trigger==="setback") for (const old of earlierLossTopics(topic))
    yield {...scope,trigger:"topic",topic:old};
  if (trigger==="good_news") for (const earlier of earlierRecordScopes(topic)) yield {...scope,...earlier};
  // Earlier fatigue markers did not retain "at", "before" or "after".
  // A surviving marker with just the subject still vetoes that response.
  if (trigger==="tired" && /^(?:at|before|after|from) /.test(topic))
    yield {...scope,topic:topic.slice(topic.indexOf(" ")+1)};
  const prior=trigger==="feedback" && earlierReviewTopic(topic);
  if (prior) yield {...scope,topic:prior};
  // Earlier generic plan pitches shared the unqualified feedback key.
  if (trigger==="feedback" && topic==="plan") yield {...scope,topic:undefined};
  if (trigger!=="explanation") return;
  // A learning report can also match an instruction for discussing
  // this exact subject. Preserve its earlier singular and plural keys.
  if (discussesLesson(current,topic))
    for (const label of forms) yield {...scope,trigger:"topic",topic:label};
  yield {...scope,topic:undefined};
  if (topic===difficultConcept.topic) {
    for (const earlier of earlierConcepts()) yield {...scope,...earlier};
    return;
  }
  // Earlier topics had room for at most six words. Spellings such as
  // "a university" and "an hourglass" cannot be inferred from initials,
  // and an ending in s need not be a plural.
  for (const label of forms) {
    const length=label.split(" ").length;
    if (length>4) continue;
    for (const article of length===4 ? [""] : ["","the ","my ","our ","a ","an "])
      for (const verb of ["works","work"])
        yield {...scope,trigger:"topic",topic:"how "+article+label+" "+verb};
  }
}

// An owner can renew an action for the same situation. Repeating a
// more general request does not settle an exception to that request.
function exceptionFor(request:Condition,local:Condition) {
  return request.trigger==="general" ? local.trigger!=="general" :
    !!local.topic && !request.topic && request.trigger===local.trigger ||
    narrowerRefusal(request,local) || overlappingSubjects(request,local);
}

export function withdrawalStart(rows:SupportedPreference[],current:Condition[]) {
  let since:string|undefined;
  for (const {source,rule} of rows) {
    if (rule.withdrawn) continue;
    if (current.some(subject=>exceptionFor(rule,subject))) return "";
    if (!since || since>source.occurred_at) since=source.occurred_at;
  }
  return since;
}

// Compare each scope and response at most once per marker, even when
// several sources repeat the request or share an action. Neither the
// candidate subjects nor a match may survive this authorized read.
function withdrawalMatcher(current:Condition[],privateSource:boolean) {
  type Probe={scope:Withdrawal; forms:Withdrawal[]};
  const probes=new Map<string,Probe>();
  const plans=new Map<string,Probe[]>();
  const plan=(request:SupportRule)=>{
    const id=supportScope(request);
    const known=plans.get(id);
    if (known) return known;
    const exceptions=current.filter(local=>exceptionFor(request,local));
    // Keep the request first. Among decision exceptions, check an
    // explicit “course” before the same key as a legacy spelling of
    // “torn between two courses”. Only the former can be renewed by
    // a later request about choosing a course.
    if (request.trigger==="decision")
      exceptions.sort((a,b)=>Number(tornSubject.test(a.topic??""))-Number(tornSubject.test(b.topic??"")));
    const candidates=[request,...exceptions];
    const selected=new Set<Probe>();
    for (const {trigger,topic} of candidates) {
      const scope:Withdrawal={trigger,topic,withdrawn:true,revised:true};
      const name=supportScope(scope);
      let probe=probes.get(name);
      if (!probe) {
        probe={scope,forms:[...previousScopes(scope,current)]};
        probes.set(name,probe);
      }
      selected.add(probe);
    }
    const result=[...selected];
    plans.set(id,result);
    return result;
  };
  return (event:string,key:string)=>{
    const tried=new Map<Probe,Map<SupportStyle|undefined,boolean>>();
    function matches(probe:Probe,withdraws?:SupportStyle) {
      let known=tried.get(probe);
      if (!known) tried.set(probe,known=new Map());
      if (!known.has(withdraws)) known.set(withdraws,probe.forms.some(form=>
        key===withdrawalKey(event,withdraws ? {...form,withdraws} : form,privateSource)));
      return known.get(withdraws);
    }
    return (request:SupportRule)=>{
      if (request.withdrawn) return;
      for (const probe of plan(request)) {
        if (matches(probe)) return probe.scope;
        for (const withdraws of partsOfStyle(request.style))
          if (matches(probe,withdraws)) return {...probe.scope,withdraws};
      }
    };
  };
}

const original=`${originalRequestSQL}
  AND EXISTS (SELECT 1 FROM memory_event_controls c WHERE c.event_pk=e.id AND c.visibility='private')`;

// A model can omit a direct withdrawal, return a different episode or
// supply unreliable dates. The original private refusal can still narrow
// an authorized read. Only write it in the transaction completing a job.
export function markPrivateRefusal(store:Store,e:any) {
  if (e.role!=="user" || e.author_id!=="alex" || e.companion_curation!==1 || !e.content ||
      e.content.length>360 || multipartEpisode(e) || automaticStatusNotification(e)) return;
  const rule=parseSupport(e.content,e.agent_id);
  if (!rule?.withdrawn) return;
  store.run(`INSERT OR IGNORE INTO memory_preference_sources(event_pk,withdrawal_key)
    SELECT e.id,? FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.id=? AND e.content=? AND NOT ${partialStatementSQL("e.metadata_json")} AND ${original}`,
    withdrawalKey(e.id,rule,true),e.id,e.content);
}

function recentPrivateRefusals(store:Store,at:CompanionRead,since:string) {
  // Probe the sparse markers before joining the event archive. A later
  // reprocessing job can add a support or leave the event capture-only.
  // Neither changes the time when this original refusal first took effect.
  const recent=store.all(`SELECT ${originColumns},e.occurred_at,e.reset_epoch,p.withdrawal_key
    FROM memory_preference_sources p CROSS JOIN memory_events e ON e.id=p.event_pk
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    WHERE e.workspace_id=? AND e.agent_id=? AND e.occurred_at BETWEEN ? AND ? AND e.accepted_at<=?
      ${at.threadOnly?"AND e.thread_id=?":"AND "+ownerThreadSQL}
      AND p.withdrawal_key IS NOT NULL AND ${original}
      AND e.status IN ('processed','pending','captured')
      AND NOT EXISTS (SELECT 1 FROM memory_supports s JOIN memory_admission_demotions d ON d.memory_id=s.memory_id
        WHERE s.event_pk=e.id AND d.recorded_at<=? AND e.accepted_at<=d.recorded_at)
      AND ${completedRequestSQL}
    ORDER BY e.occurred_at DESC,e.id LIMIT 25`,
    at.workspace,at.agent,since,at.validAt,at.recordedAt,...(at.threadOnly?[at.thread]:[]),at.recordedAt,at.recordedAt);
  const eligible=recent.slice(0,24).filter(s=>s.source_available && !multipartEpisode(s) &&
    (at.supported ? at.supported(s) : !originalStatusNotification(store,s)) && !directedLegacyRequest(store,s,at));
  // Never use a full window to clear an older request for presentation.
  const through=recent[24]?.occurred_at??"";
  return {eligible,through};
}

// An inferred approach to advice is optional. Do not infer one after a
// direct withdrawal, even when the owner later removes the old request.
export function decisionRefused(store:Store,at:CompanionRead) {
  const {eligible,through}=recentPrivateRefusals(store,at,"");
  return !!through || eligible.some(s=>[undefined,"advise" as const,"listen" as const].some(withdraws=>
    withdrawalKey(s.id,{trigger:"decision",withdrawn:true,revised:true,withdraws},true)===s.withdrawal_key));
}

// A published paraphrase needs the full claim and source checks in
// preferenceEvidence. Its event-specific marker has exactly the same
// limited power as a private one. Neither is a reportable witness.
export type RetainedRefusal={id:string;occurred_at:string;withdrawal_key:string};
export function honorRefusals(store:Store,at:CompanionRead,rows:SupportedPreference[],current:Condition[],
    published:RetainedRefusal[],unsafeThrough:string) {
  const since=withdrawalStart(rows,current);
  if (since===undefined) return rows;
  const {eligible,through}=recentPrivateRefusals(store,at,since);
  const cutoff=through>unsafeThrough ? through : unsafeThrough;
  // An approved episode can predate the marker. Apply "when you
  // explain things" to each lesson just as previousScopes does, but
  // never discard a subject we can still read from the withdrawal.
  const lessons=new Map<SupportStyle|undefined,string>();
  for (const {rule,source} of rows)
    if (rule.withdrawn && rule.trigger==="explanation" && !rule.topic &&
        source.occurred_at>(lessons.get(rule.withdraws)??"")) lessons.set(rule.withdraws,source.occurred_at);
  if (!cutoff && !eligible.length && !published.length && !lessons.size) return rows;
  function markers(sources:RetainedRefusal[],privateSource:boolean) {
    const matchEvent=withdrawalMatcher(current,privateSource);
    return sources.map(s=>({at:s.occurred_at,match:matchEvent(s.id,s.withdrawal_key)}));
  }
  // More than one authorized scope may fit an old, less precise marker.
  // Check it against every eligible request before resolving conflicts.
  const checks=[...markers(eligible,true),...markers(published,false)];
  // Keep a blocked revision in chronological order. Removing just that
  // row could bring back a different response the owner already replaced.
  return rows.flatMap((row):SupportedPreference[]=>{
    if (row.rule.withdrawn) return [row];
    // An incomplete window cannot establish the absence of an older
    // exception. A later request for this exact situation still stands.
    if (cutoff && (row.source.occurred_at<=cutoff || current.some(local=>exceptionFor(row.rule,local)))) return [];
    let suppressed:SupportedPreference["suppressed"],overlaps:SupportedPreference["overlaps"];
    if (lessons.size && row.rule.trigger==="explanation" && row.rule.topic) {
      if ((lessons.get(undefined)??"")>=row.source.occurred_at) return [{...row,suppressed:"scope"}];
      if (partsOfStyle(row.rule.style).some(style=>(lessons.get(style)??"")>=row.source.occurred_at)) suppressed="style";
    }
    for (const check of checks) {
      const match=check.match(row.rule);
      if (!match) continue;
      const same=supportScope(match)===supportScope(row.rule);
      if (same && check.at<row.source.occurred_at) continue;
      // An overlapping subject can have its own later renewal. Defer
      // just these exceptions until verified requests are resolved.
      if (!same && overlappingSubjects(row.rule,match)) {
        (overlaps??=[]).push({scope:supportScope(match),at:check.at});
        continue;
      }
      if (!match.withdraws && same) {
        suppressed="scope";
        break;
      }
      suppressed="style";
    }
    return [suppressed ? {...row,suppressed} : overlaps ? {...row,overlaps} : row];
  });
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
