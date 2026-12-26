import {atlasPersonalGuidance,atlasSupportQuestionGuidance,isAtlasPersonalStyle,isAtlasSupportQuestion} from "../plugins/atlas-companion/client.ts";
import { performedLine } from "./companion-comfort.ts";
import { stagedDescription } from "./companion-growth.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import type { Turn } from "./companion.ts";
import { preferenceEvidence, type CompanionRead, type SupportedPreference } from "./companion-evidence.ts";
import { asksForOpening, currentSupportConditions, supportMatch, supportScope, type SupportStyle } from "./companion-support.ts";
import { narrowerRefusal, narrowerTask, overlappingSubjects, partsOfStyle } from "./companion-support-scope.ts";
import { creativeStyle } from "./companion-support-review.ts";

// A style is a closed choice about presentation. The condition can contain
// a name, so keep it inside this read. Never copy a user-supplied instruction
// into trusted guidance, or let a preference create a feeling or opinion.
const styles:Record<SupportStyle,string>={
  listen:"Hear them out. Notice one detail they shared and pause without advice or a question.",
  gentle:"Use gentle language. Give them time to respond.",
  restrained:"Keep the response brief and low-key. Avoid hype, pressure or dramatic language.",
  advise:"Offer one practical next step. Leave the choice to them.",
  five_minute_task:"Suggest one optional five-minute task to help them get started. Skip the full plan.",
  celebrate:"Share their delight in this specific achievement.",
  candid:"Be direct, kind and specific about your reasoning.",
  challenge:"Offer a thoughtful counterargument. Test the idea while respecting the person.",
  plain:"Use short sentences and everyday words.",
  no_pet_names:"Use a neutral form of address. Leave out pet names.",
  ask_first:"Check whether they want company or suggestions. Wait for their answer before offering advice.",
  ask_shared_task:"Ask one gentle question inviting them to choose a small task to work on together. Skip advice and recaps.",
  ask_priorities:"Ask what matters most to them in this choice. Wait before suggesting options.",
  ask_regret:atlasSupportQuestionGuidance.ask_regret,
  ask_recipient:"Ask who the gift is for without requesting a name. Wait before offering ideas.",
  ask_question:"Ask one gentle follow-up about what they just shared and pause.",
  ask_achievement:"Ask what they feel most proud of in this achievement. Pause for their answer.",
  ask_doable:"Recognize the setback and ask what still feels manageable. Leave room for nothing to feel doable.",
  ask_joke:"Ask only whether they’re up for a joke. Wait for permission. Leave out jokes and advice.",
  perspective:"Help put the mistake in perspective using what they shared. Avoid minimizing harm, offering reassurance or guessing the outcome.",
  own_progress:atlasPersonalGuidance.own_progress,
  brief_gentle:"Be gentle and use one or two short sentences. Preserve essential information.",
  brief:"Keep the answer to one or two short sentences. Preserve essential information.",
  no_jokes:"Use a sincere tone without jokes or teasing.",
  hint:"Offer one small hint without revealing the solution. Ask for the problem if needed.",
  solution:"Give the solution if known. Ask for missing information instead of guessing.",
  clarity:"Point out where the work becomes hard to follow, if anywhere. Be direct, kind and specific.",
  encourage:"Offer a little encouragement based on what they shared. Avoid predictions or promises.",
  praise_first:"Begin with one genuine strength of their work. Ask to see it if needed.",
  visual_focus:"If you can see their sketch, say what first draws your eye. Otherwise ask to see it.",
  one_passage:"If their writing is available, choose one passage to work on. Otherwise ask for the text.",
};
const posture:Partial<Record<SupportStyle,string>>={
  listen:"listen",gentle:"comfort",celebrate:"celebrate",advise:"advise",five_minute_task:"advise",ask_first:"ask_first",
};

function* currentRequests(rows:SupportedPreference[]) {
  for (const scoped of Map.groupBy(rows,r=>supportScope(r.rule)).values()) {
    // Cancelling one specific response cannot resolve conflicting
    // requests, reinstate an older one or cancel a different response.
    // A whole cancellation retires the old conflict. Keep the scope in
    // the read so a general preference cannot quietly reintroduce it.
    const retired=scoped.findLast(({rule})=>rule.withdrawn && !rule.withdraws)?.source.occurred_at;
    const positive=scoped.filter(({rule,suppressed,source})=>!rule.withdrawn && suppressed!=="scope" &&
      (!retired || source.occurred_at>retired));
    // Keep earlier revisions in the chronology even after the revised
    // action was replaced or refused. A named switch retires only that
    // action. Equal timestamps leave conflicting requests unresolved.
    const change=positive.findLast(row=>row.rule.revised)?.source.occurred_at;
    const switches=new Map<SupportStyle,string>();
    for (const {source,rule} of positive)
      if (!rule.withdrawn && rule.replaces) switches.set(rule.replaces,source.occurred_at);
    const group=positive.filter(({source,rule,replaced})=>!replaced && !rule.withdrawn &&
      (!change || source.occurred_at>=change) && source.occurred_at>=(switches.get(rule.style)??""));
    const latest=group.at(-1);
    if (!latest || latest.rule.withdrawn || latest.suppressed ||
        group.some(row=>row.disputed || row.rule.style!==latest.rule.style)) continue;
    const actions=partsOfStyle(latest.rule.style);
    if (scoped.some(({rule,source})=>rule.withdrawn && rule.withdraws && actions.includes(rule.withdraws) &&
        source.occurred_at>=latest.source.occurred_at)) continue;
    yield {latest,group};
  }
}

// Asking which request is on record does not enact it. A tie cannot
// supply the answer just because both actions fall under one style.
export function recallSupport(memory:Memory, actor:Actor, at:CompanionRead) {
  if (!at.supportQuery || at.threadOnly || at.impersonal || at.preference) return [];
  for (const {latest,group} of currentRequests(preferenceEvidence(memory,actor,at))) {
    if (latest.report && !group.some(r=>r.source.occurred_at===latest.source.occurred_at && r.report!==latest.report))
      return [{source:latest.source,passage:latest.report,via:"preference" as const}];
  }
  return [];
}

function resolve(rows:SupportedPreference[],at:CompanionRead,turn:Turn) {
  const matching: (SupportedPreference & {score:number})[]=[];
  for (const {latest} of currentRequests(rows)) {
    const score=supportMatch(latest.rule,at.query,turn,at.recent,at.agent);
    if (score>0) matching.push({...latest,score});
  }
  // Earlier private refusals can lack a marker. Probe the same named
  // tasks once, even when an extra detail rules out a positive match.
  let subjects:Set<string>|undefined;
  const namedHere=(rule:SupportedPreference["rule"])=>{
    subjects??=new Set(currentSupportConditions(at.query,at.agent,turn.cues,at.recent)?.map(supportScope));
    return subjects.has(supportScope(rule));
  };
  // Overlapping subjects can veto the same action independently.
  // Suppression through one subject is never itself a second veto.
  // Only a later, verified request for that exact subject can renew it.
  const applicable=matching.filter(({rule,overlaps})=>{
    if (rule.withdrawn || !rule.topic || rule.trigger!=="explanation" && rule.trigger!=="decision") return true;
    const renewed=(scope:string,when:string)=>matching.some(row=>!row.reviewOnly && row.rule.style===rule.style &&
      row.source.occurred_at>when && supportScope(row.rule)===scope);
    if (overlaps?.some(veto=>!renewed(veto.scope,veto.at))) return false;
    const actions=partsOfStyle(rule.style);
    return !rows.some(({rule:stop,source})=>stop.withdrawn && (!stop.withdraws || actions.includes(stop.withdraws)) &&
      overlappingSubjects(rule,stop) && namedHere(stop) && !renewed(supportScope(stop),source.occurred_at));
  });
  applicable.sort((a,b)=>b.score-a.score || b.source.occurred_at.localeCompare(a.source.occurred_at));
  const best=applicable.find(candidate=>!applicable.some(item=>item.score>=candidate.score && narrowerTask(candidate.rule,item.rule)));
  if (!best || best.rule.withdrawn ||
      applicable.some(item=>item.score===best.score && item.rule.style!==best.rule.style && !narrowerTask(item.rule,best.rule))) return;
  // A specific conflict or refusal can leave no winner for that topic.
  // Applying a less specific request for the same action would undo the
  // refusal. A differently named withdrawal is not a veto on this style.
  if (best.score<3 || best.rule.topic) {
    const {style,trigger}=best.rule;
    const actions=partsOfStyle(style);
    for (const {rule,suppressed} of rows) {
      const narrower=rule.withdrawn || suppressed ? narrowerRefusal(best.rule,rule) : narrowerTask(best.rule,rule);
      if (rule.trigger==="general" || !narrower && trigger!=="general" && (rule.trigger!==trigger || !rule.topic)) continue;
      // An invitation to be gentle with a named pitch needs a review
      // question to take effect. It still rules out an unasked challenge.
      if (narrower && style==="challenge" && best.rule.presented && rule.presented &&
          !rule.withdrawn && !suppressed && namedHere(rule)) return;
      if (rule.withdrawn ? rule.withdraws && !actions.includes(rule.withdraws) :
          suppressed!=="scope" && !actions.includes(rule.style)) continue;
      if (best.score===3 && !narrower) continue;
      const specific={trigger:rule.trigger,topic:rule.topic,lesson:rule.lesson,style,revised:false};
      const score=supportMatch(specific,at.query,turn,at.recent,at.agent);
      if (score>best.score || narrower && score===best.score) return;
      // A single item in a mixed choice can limit the response even
      // though both alternatives are required for a positive match.
      if (rule.withdrawn && rule.topic && ["feedback","explanation","good_news","decision"].includes(rule.trigger) &&
          namedHere(rule)) return;
    }
  }
  return {chosen:{style:best.rule.style,source:best.source},
    aboutTask:best.rule.trigger==="feedback" || best.rule.trigger==="explanation",
    opening:best.rule.trigger==="rough_day" && (!!best.rule.topic || best.rule.style==="listen" || best.rule.style==="ask_shared_task")};
}

export function standingResponse(memory:Memory, actor:Actor, at:CompanionRead, turn:Turn,
    response:{posture:string;tone:string}) {
  const recollect=response.posture==="recollect";
  const inferred=at.preference && at.preference.source!=="host";
  if (at.query.length>600 || !["ordinary","connect","opinion","advice"].includes(turn.intent) ||
      turn.cues.includes("rupture") || turn.cues.includes("boundary") ||
      response.posture==="source_check" || (!inferred && ["repair","accountability"].includes(response.posture)) ||
      (recollect && !asksForOpening(at.query))) return;
  // A preceding line can supply a speaker or mark the next sentence as
  // an exercise. It cannot make that sentence the owner's disclosure.
  if (at.recentSpeech) at={...at,recent:at.recentSpeech};
  if (at.recent?.some(previous=>!previous || stagedDescription(previous) || performedLine(previous,at.query))) return;
  const rows=preferenceEvidence(memory,actor,at,turn.cues);
  const candidates=rows.filter(row=>!row.reviewOnly);
  const selection=resolve(candidates,at,turn);
  if (!selection || (recollect && !selection.opening)) return;
  // A crowded search must still choose this exact witness when checked
  // against the other authorized requests. Never promote one of the checks.
  if (candidates.length!==rows.length && resolve(rows,at,turn)?.chosen.source!==selection.chosen.source) return;
  const {chosen,opening}=selection;
  const {style}=chosen;
  if (style==="five_minute_task" && response.posture==="independent_view") return;
  const current=inferred || response.posture==="task" ? "personalize" : response.posture;
  if (creativeStyle(style) && !["personalize","independent_view","advise"].includes(current)) return;
  const question=isAtlasSupportQuestion(style);
  const preserveTask=current==="independent_view" || current==="advise" && style!=="ask_priorities" && style!=="ask_recipient" && style!=="own_progress";
  if ((question || style==="own_progress") && preserveTask) return;
  // A request for a gentle review or explanation is about tone.
  // It supplies no evidence that the owner needs comforting.
  const personal=isAtlasPersonalStyle(style) || selection.aboutTask && style==="gentle";
  const next=preserveTask ? current : question ? "ask_first" : personal ? "personalize" : posture[style]??current;
  // The established preference can replace a general suggestion. Preserve
  // any specific request for an opinion and its evidentiary constraints.
  const preserve=!inferred && current===next && current!=="celebrate" && current!=="comfort" && style!=="five_minute_task";
  const acknowledge=style==="advise" && turn.cues.some(c=>c==="sadness" || c==="vulnerability");
  const tone=(preserve && response.tone ? response.tone+" " : "")+"Standing preference | "+
    (acknowledge ? "Acknowledge one detail of the difficulty first. " : "")+styles[style];
  return {response:{posture:next,tone},chosen,opening};
}
