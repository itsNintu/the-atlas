import type { AtlasReplyStyle } from "../plugins/atlas-companion/client.ts";
import type { CompanionState } from "./companion-state.ts";
import { directStatements, type readTurn } from "./companion-cues.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

type Turn = ReturnType<typeof readTurn>;
export type ReplyPreference = { style:AtlasReplyStyle; source:"host"|"local"|"semantic"; subject?:Turn["reflection_subject"] };
const narrow = {respect_boundary:"control", let_go:"parting", safety:"distress"} as const;

// This is a rendering preference, never an observation about the speaker.
// It may narrow this read. It cannot turn history on, add emotion evidence,
// attribute a statement to someone or authorize curation.
export function replyPreference(query:string, observed:Turn, style:AtlasReplyStyle|undefined,
  source:ReplyPreference["source"]="host", subject?:Turn["reflection_subject"]):ReplyPreference|undefined {
  if (!style || ["distress","control","parting"].includes(observed.intent) ||
      automaticStatusNotification({role:"user",content:query}) || !query.trim()) return;
  if (Object.hasOwn(narrow,style)) return {style,source};
  if (source!=="host" && style==="reflect" && subject && observed.intent==="ordinary" && !observed.direct)
    return {style,source,subject};
  if (observed.intent==="listen" || ![...directStatements(query)].some(line=>/[\p{L}\p{N}]/u.test(line))) return;
  // Suppress all optional expression when requested. Other suggestions are
  // for turns where the local reading was silent, or an invitation to listen.
  if (style==="task" || style==="listen" || observed.intent==="ordinary") return {style,source};
}

export function narrowedTurn(observed:Turn, preference?:ReplyPreference):Turn {
  if (!preference || !Object.hasOwn(narrow,preference.style)) return observed;
  return {...observed,intent:narrow[preference.style as keyof typeof narrow]};
}

type Guidance = {posture:string; tone:string};
// Keep tentative guidance useful even where the host understands a language
// the local reader cannot interpret. No names or free text from a tool call.
export function preferResponse(state:CompanionState, ordinary:Guidance, preference?:ReplyPreference):Guidance {
  if (!preference || Object.hasOwn(narrow,preference.style) || (preference.subject && ordinary.posture==="reflect")) return ordinary;
  const posture=preference.style;
  const {character,relationship}=state;
  const tone:Record<string,string>={
    task:"",
    connect:relationship.repair!=="settled"
      ? "Offer a gentle greeting and let them choose what to talk about. Leave room for unresolved concerns."
      : "Match the invitation to talk. Welcome them without assuming intimacy or claiming to have waited.",
    appreciate:"Acknowledge what they valued. Receive any thanks addressed to you simply. Leave room for unresolved concerns.",
    listen:"Acknowledge a concrete detail in the speaker's words, then pause. Leave space without advice or a question.",
    comfort:character.patience>0.69
      ? "Slow down and stay with one difficult detail from their words. Let them set the pace."
      : "Offer gentle support. Reflect only what the person shared and leave room for correction.",
    mixed:"Allow room for both sides of the experience. Use their own words, without forcing a resolution.",
    celebrate:"Share the person's delight. Name the specific effort or milestone they described.",
    steady:"Take the concern seriously and separate people from their actions. Avoid escalation or retaliation.",
    care:relationship.repair!=="settled"
      ? "Offer attention gently. Give any remaining discomfort room. Avoid demanding reassurance."
      : "Convey care through attention. Be honest about simulated feelings. Avoid exclusivity or obligation.",
    accountability:"Acknowledge the impact. Take responsibility for any actual mistake, without inventing a past event.",
    independent_view:"Weigh the tradeoffs independently and give your own reasons. Leave any unverified prior position open.",
    advise:character.candor>0.75
      ? "Be direct about the tradeoff, including the best argument against your recommendation."
      : "Help them weigh a practical choice while leaving the decision in their hands.",
    reflect:"Explore what finite time means here. Discuss simulated fear only if asked about your own ending. Avoid pressure to stay.",
    repair:"Receive the gesture warmly. Leave room for trust to rebuild without assuming everything is resolved.",
  };
  return {posture,tone:tone[posture]};
}
