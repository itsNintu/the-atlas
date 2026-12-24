import { performedLine } from "./companion-comfort.ts";
import { stagedDescription } from "./companion-growth.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import type { Turn } from "./companion.ts";
import { preferenceEvidence, type CompanionRead, type SupportedPreference } from "./companion-evidence.ts";
import { asksForOpening, supportMatch, supportScope, type SupportStyle } from "./companion-support.ts";

// A style is a closed choice about presentation. The condition can contain
// a name, so keep it inside this read. Never copy a user-supplied instruction
// into trusted guidance, or let a preference create a feeling or opinion.
const styles:Record<SupportStyle,string>={
  listen:"Hear them out. Notice one detail they shared and pause without advice or a question.",
  gentle:"Use gentle language. Give them time to respond.",
  restrained:"Keep the response brief and low-key. Avoid hype, pressure or dramatic language.",
  advise:"Offer one practical next step. Leave the choice to them.",
  celebrate:"Share their delight in this specific achievement.",
  candid:"Be direct, kind and specific about your reasoning.",
  challenge:"Offer a thoughtful counterargument. Test the idea while respecting the person.",
  plain:"Use short sentences and everyday words.",
  no_pet_names:"Use a neutral form of address. Leave out pet names.",
  ask_first:"Check whether they want company or suggestions. Wait for their answer before offering advice.",
  ask_shared_task:"Ask one gentle question inviting them to choose a small task to work on together. Skip advice and recaps.",
};
const posture:Partial<Record<SupportStyle,string>>={
  listen:"listen",gentle:"comfort",celebrate:"celebrate",advise:"advise",ask_first:"ask_first",
  ask_shared_task:"ask_first",
};

function* currentRequests(rows:SupportedPreference[]) {
  for (const group of Map.groupBy(rows,r=>supportScope(r.rule)).values()) {
    const latest=group.at(-1)!;
    if (latest.rule.withdrawn) continue;
    // A current conflict is not an invitation to choose whichever sounds
    // most plausible. Only an explicit revision can retire a different
    // preference in the same scope without a graph change.
    const change=group.findLast(row=>row.rule.revised)?.source.occurred_at;
    // “Instead of listening” can retire listening alone. A separate
    // request to ask permission first still conflicts unless revised.
    const swap=group.findLast(row=>!row.rule.withdrawn && row.rule.style===latest.rule.style && row.rule.replaces);
    if (group.some(row=>row.rule.style!==latest.rule.style && (!change || row.source.occurred_at>=change) &&
        !(swap && !swap.rule.withdrawn && row.rule.style===swap.rule.replaces && row.source.occurred_at<swap.source.occurred_at) &&
        (!row.rule.withdrawn || row.source.occurred_at===latest.source.occurred_at))) continue;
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
  const applicable: (SupportedPreference & {score:number})[]=[];
  for (const {latest} of currentRequests(rows)) {
    const score=supportMatch(latest.rule,at.query,turn,at.recent,at.agent);
    if (score>0) applicable.push({...latest,score});
  }
  applicable.sort((a,b)=>b.score-a.score || b.source.occurred_at.localeCompare(a.source.occurred_at));
  const best=applicable[0];
  if (!best || best.rule.withdrawn ||
      applicable.some(item=>item.score===best.score && item.rule.style!==best.rule.style)) return;
  return {chosen:{style:best.rule.style,source:best.source},
    opening:best.rule.trigger==="rough_day" && (best.rule.style==="listen" || best.rule.style==="ask_shared_task")};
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
  if (at.recent?.length && turn.cues.some(c=>c==="sadness" || c==="vulnerability") &&
      at.recent.some(previous=>!previous || stagedDescription(previous) || performedLine(previous,at.query))) return;
  const selection=resolve(preferenceEvidence(memory,actor,at),at,turn);
  if (!selection || (recollect && !selection.opening)) return;
  const {chosen,opening}=selection;
  const {style}=chosen;
  const current=inferred || response.posture==="task" ? "personalize" : response.posture;
  const next=["independent_view","advise"].includes(current) ? current : posture[style]??current;
  // The established preference can replace a general suggestion. Preserve
  // any specific request for an opinion and its evidentiary constraints.
  const preserve=!inferred && current===next && current!=="celebrate" && current!=="comfort";
  const acknowledge=style==="advise" && turn.cues.some(c=>c==="sadness" || c==="vulnerability");
  const tone=(preserve && response.tone ? response.tone+" " : "")+"Standing preference | "+
    (acknowledge ? "Acknowledge one detail of the difficulty first. " : "")+styles[style];
  return {response:{posture:next,tone},chosen,opening};
}
