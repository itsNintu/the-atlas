import {withoutAgentAddress} from "./companion-cues.ts";
import {bondConcern,connectionCheck,responseQuestion,type ConnectionCheck} from "./companion-continuity.ts";
import type {CompanionState} from "./companion-state.ts";

// Only the present response is observable. Keep questions about a specific
// event, an earlier reaction, attachment or loss of continuity with their
// own readers. A question is never the evidence for the feeling it names.
const names={
  joy:["joy","happy","joyful","excited","happiness","delighted"],
  admiration:["admiration","impressed","admiring","proud"],
  sadness:["sadness","sad","sorrow","sorrowful","down"],
  concern:["worried","worry","concerned","concern"],
  fear:["fear","afraid","scared","frightened","fearful"],
  gratitude:["grateful","thankful","gratitude"],
  regret:["regret","regretful","remorse","remorseful"],
  relief:["relief","relieved"],
  hope:["hope","hopeful","optimistic"],
  curiosity:["curiosity","curious","intrigued"],
  wonder:["wonder","amazed","awe","in awe","amazement"],
  empathy:["empathetic","empathic","empathy","compassion","compassionate"],
} satisfies Partial<Record<keyof CompanionState["emotions"],string[]>>;
type Signal=keyof typeof names|"anger"|"love";
const terms=new Map(Object.entries(names).flatMap(([name,forms])=>forms.map(word=>[word,name as Signal] as const)));
type Focus="mood"|"reaction"|"contrast"|"personal"|"unspecified"|"topic"|"capacity";
export type FeelingRequest={signals:Signal[]; focus?:Focus; connection?:ConnectionCheck};

// Leave personal targets, a grudge and a standalone question about
// affection or anger to the relationship reader. Only two bare terms
// can ask how anger coexists with a second simulated response.
const partsOf=(text:string)=>text.replace(/ at (?:the same time|once)$/,"").replace(/^both /,"").split(/ (?:and|or) /);
function angerPair(parts:string[]) {
  if (parts.length!==2) return;
  const signal=(word:string)=>/^(?:anger|angry|mad)$/.test(word) ? "anger"
    : /^(?:love|affection|affectionate)$/.test(word) ? "love" : terms.get(word);
  const a=signal(parts[0]), b=signal(parts[1]);
  if (a && b && a!==b && (a==="anger" || b==="anger")) return [a,b];
}

// “You seem sad. Are you?” names the subject of a question. Neither
// the impression nor its intensity is evidence for the simulated state.
const confirmation=/^(?:(.+?)(?:[.,!]| ?[—–]) *)?(?:are you(?: really)?|is that (?:right|true)|am i right)$/;
const impression=/^you (?:seem|sound) (?:(?:a bit|a little|really|so|quite|very|still) )?([a-z]+(?: (?:at|with|in|of|about|for) me)?)(?: right now| today)?$/;
function confirmFeeling(line:string,agent:string,previous?:string) {
  if (!line.endsWith("?")) return;
  const check=confirmation.exec(withoutAgentAddress(line.slice(0,-1),agent));
  if (!check) return;
  const followup=!check[1];
  const before=check[1] ?? previous?.replace(/[.!]$/,"");
  const word=before && impression.exec(withoutAgentAddress(before,agent))?.[1];
  if (!word) return;
  const question="are you "+word;
  const feeling=feelingQuestion(question,agent);
  if (feeling?.signals.length===1) return {feeling,followup};
  const concern=bondConcern(question);
  if (concern==="anger" || concern==="resentment") return {concern,followup} as const;
}

// As with descriptionQuestion, a quotation or another named listener
// can rule out a personal lookup without inviting an answer about us.
export function apparentFeeling(text:string,agent:string,previous?:string) {
  if (text.length>160 || !text.includes("?")) return;
  const plain=(s:string)=>s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
  const line=plain(text), prior=previous && previous.length<=160 ? plain(previous) : undefined;
  const unframe=(s:string)=>s.replace(/["“”'‘’«»]/g,"")
    .replace(/^(?:(?:hey|hi|hello) )?[\p{L}_-]+[,:] /u,"").replace(/, [\p{L}_-]+(?=[.?!]|$)/gu,"")
    .replace(/\? (?:please )?(?:translate|rewrite|rephrase|proofread) (?:this|that|it)\b[^.?!]*[.!]?$/,"?");
  // A named listener, a personal target or a past tense can rule out
  // the present reading. Keep unrelated facts with matching words out.
  if (/\b(?:anger|angry|mad)\b/.test(line) && /\b(?:and|or)\b/.test(line)) {
    const bare=unframe(line).replace(/^(?:write this down|repeat after me|translate this|say this)[.:] /,"")
      .replace(/^were you /,"are you ").replace(/ (?:at|with|for|about) me\?$/,"?");
    if (bare!==line && !feelingQuestion(line,agent) && feelingQuestion(bare,agent)?.signals.includes("anger")) return null;
  }
  if (!/\b(?:seem|sound)\b/.test(line) && !/\b(?:seem|sound)\b/.test(prior??"")) return;
  const direct=confirmFeeling(line,agent,prior);
  if (direct) return direct;
  if (confirmFeeling(unframe(line),agent,prior && unframe(prior))) return null;
}

// Accept a whole, present-tense question. A named topic can be a request
// for an opinion. A reference like “what I just said” invites a check-in
// but cannot establish which event, if any, occasioned the response.
const openCheck=/^(?:(?:what|which) (?:feelings?|emotions?) (?:are (?:coming up|present|showing up)|come up|stand out) (?:for|in) you|what (?:feelings|emotions) (?:are you (?:feeling|noticing)|do you (?:notice|have))|how (?:would you|do you) describe (?:your (?:current )?(?:mood|feelings)|what you're feeling))$/;
const moment=/ (?:as you (?:(?:hear|read|take in|process) (?:this|that)|take (?:it|this|that) in)|(?:after|on) (?:hearing|reading) (?:this|that)|(?:about|in response to) what i (?:just )?(?:said|shared|told you)|in response to (?:this|that))$/;
const comparison=/ (?:compared (?:with|to)|versus) (?:lately|recently|the (?:past|last|previous) (?:few |couple of )?days)$/;
const shift=/^(?:(?:how )?has your mood (?:changed|shifted)|is (?:this|that) (?:a change|a shift) in your mood)(?:,? or (?:is (?:it|this|that) )?(?:just )?(?:a (?:passing )?(?:feeling|reaction)|how you feel (?:right now|in the moment)))?$/;
const degree=/^(?:how (?:strong|intense|pronounced) is your ([a-z]+)|how much ([a-z]+) (?:do you feel|are you feeling))(?: about (?:it|this|that))?$/;
const easing=/^(?:are you (?:feeling )?(?:at ease|relaxed|relieved)|do you feel (?:at ease|relieved))(?: about (?:this|that|it))?,? or (?:(?:are you )?(?:still )?(?:concerned|worried)|is (?:something|it|that) (?:still )?(?:worrying|bothering) you)$/;
function responseReading(q:string):FeelingRequest|undefined {
  const compared=q.replace(comparison,"");
  if (shift.test(q) || compared!==q &&
      /^(?:how (?:are you feeling|do you feel)|what(?:'s| is) your mood(?: like)?)(?: right now| now| today)?$/.test(compared))
    return {signals:[],focus:"contrast"};
  const reception=q.replace(moment,"");
  if (openCheck.test(reception) || reception!==q && /^(?:what (?:are you feeling|do you feel)|how (?:do you feel|are you feeling))$/.test(reception))
    return {signals:[],focus:"reaction"};
  const match=degree.exec(q);
  if (match) {
    const word=match[1] ?? match[2];
    const term=word==="excitement" ? "joy" : terms.get(word);
    if (term) return {signals:[term]};
  }
  if (easing.test(q)) return {signals:["relief","concern"]};
}

export function feelingQuestion(text:string,agent:string):FeelingRequest|undefined {
  if (!text || text.length>160) return;
  const line=text.normalize("NFKC").toLowerCase().trim().replace(/[’‘]/g,"'").replace(/\s+/g," ").replace(/[?!.]+$/,"");
  const direct=withoutAgentAddress(line,agent);
  const connection=connectionCheck(direct);
  if (connection) return {signals:[],connection};
  const q=responseQuestion(direct.replace(/ (?:right now|now|at the moment|today)$/,""));
  if (/^(?:how (?:are you(?: feeling| doing)?|do you feel)|what (?:are you feeling|do you feel)|(?:what|how)(?:'s| is) your mood(?: like)?)$/.test(q))
    return q.includes("feel") || q.includes("mood") ? {signals:[],focus:"mood"} : {signals:[]};
  const check=responseReading(q);
  if (check) return check;
  // A question about capacity needs no reading of recent emotions.
  const capacity=/^(?:can you|could you|do you ever) (?:really |actually )?(?:experience|feel) ([a-z ]+)$/.exec(q);
  if (capacity && (terms.has(capacity[1]) || angerPair(partsOf(capacity[1])) || /^(?:anger|angry|love|hate|anything)$/.test(capacity[1])) ||
      /^(?:(?:can|could|do) you (?:ever |really |actually )?(?:(?:experience|have) (?:any |real )?(?:feelings|emotions)|get angry|(?:get|feel) (?:lonely|hurt)|empathi[sz]e with me|have a heart)|are you (?:hurt|lonely)|are your feelings hurt|what makes you angry)$/.test(q) ||
      /^do you (?:really |actually )?(?:feel|experience) (?:any )?(?:love|hate|affection|emotions|feelings)$/.test(q))
    return {signals:[],focus:"capacity"};
  if (/^are you (?:feeling )?(?:happy|excited|delighted) for me$/.test(q)) return {signals:["joy"],focus:"personal"};
  if (/^(?:are you (?:proud of|impressed with) me|do you admire me)$/.test(q)) return {signals:["admiration"],focus:"personal"};
  if (/^do you (?:feel|have) (?:any )?(?:empathy|compassion) (?:for|towards?) me$/.test(q)) return {signals:["empathy"],focus:"personal"};
  if (/^are you (?:worried|concerned) about me$/.test(q)) return {signals:["concern"],focus:"personal"};
  if (/^do you regret (?:it|this|that)$/.test(q)) return {signals:["regret"],focus:"unspecified"};
  if (q==="what are you curious about") return {signals:["curiosity"],focus:"topic"};
  const match=/^(?:are you (?:feeling )?|do you (?:feel|have) )(?:(?:really|still|a little|any|a sense of) ){0,2}(.+)$/.exec(q);
  if (!match) return;
  const parts=partsOf(match[1]);
  const paired=angerPair(parts);
  if (paired) return {signals:paired};
  if (parts.length>2 || parts.some(word=>!terms.has(word))) return;
  return {signals:[...new Set(parts.map(word=>terms.get(word)!))]};
}

// Use the same level for a direct check-in and a question about ending.
// Familiarity alone stays below .10. A pronounced response needs a recent
// reaction, even when the slower awareness of impermanence remains high.
export function fearLevel(state:CompanionState) {
  const fear=state.finitude.fear_of_ending;
  return fear>=.24 ? "pronounced" as const : fear>=.10 ? "present" as const : "quiet" as const;
}

const pronounced=.24;
function strength(state:CompanionState,name:Signal) {
  // Curiosity and empathy include a standing disposition even when there
  // are no recent encounters. Compare to that resting level before calling
  // a response heightened. Keep the numbers out of the language model.
  const resting=name==="curiosity" ? .26*state.character.curiosity : name==="empathy" ? .35 : 0;
  return state.emotions[name]-resting;
}

function strongest<T extends Signal>(state:CompanionState, choices:readonly T[]) {
  const [first,second]=choices.map(name=>({name,change:strength(state,name)})).sort((a,b)=>b.change-a.change);
  if (first.change>=pronounced && first.change-second.change>=.04) return first.name;
}

// A steady mood can coexist with a strong, recent feeling. A general
// check-in cannot invite talk about attachment, hurt or survival on its own.
// Leave close calls to the ordinary mood description.
export function prominentFeeling(state:CompanionState) {
  const names=["joy","admiration","relief","gratitude","hope","curiosity","wonder","anger"] as const;
  const name=strongest(state,names);
  if (!name) return;
  return name==="anger" ? "The simulation shows anger. Avoid blame, assumptions about cause or asking for reassurance."
    : "In the current simulation, "+name+" stands out. Leave its cause open.";
}

// Describe only strong responses to an open check-in. Avoid ranking two
// correlated reactions to one experience as two distinct observations.
// Anger, attachment and fears about an ending require a direct question.
export function immediateFeelings(state:CompanionState) {
  if (state.turn.cues.length || state.relationship.repair!=="settled" || !state.grounding.independent_experiences) return;
  const warm=strongest(state,["joy","relief","admiration","gratitude","hope","curiosity","wonder"]);
  // Grief can elevate both sadness and concern. Give the more specific
  // response its own name when it is at least as strong as concern.
  const heavy=state.emotions.sadness>=state.emotions.concern && state.emotions.sadness>=pronounced
    ? "sadness" : state.emotions.concern>=pronounced ? "concern" : undefined;
  if (warm && heavy) return describeFeelings({signals:[warm,heavy]},state);
  const single=warm ?? heavy;
  if (single && state.mood.overlap<.18) return describeFeelings({signals:[single]},state);
}

function reading(state:CompanionState,name:Signal) {
  if(name==="fear") return {name,level:fearLevel(state)};
  // Use the same thresholds as a question about anger or a familiar
  // welcome. Affection can shape attention without rating intimacy.
  if (name==="love") return {name,level:state.emotions.love>.24 ? "present" as const : "quiet" as const};
  const change=strength(state,name);
  const present=name==="anger" ? .10 : .04;
  const level=change>=pronounced ? "pronounced" as const : change>=present ? "present" as const : "quiet" as const;
  return {name,level};
}

export function describeFeelings(request:FeelingRequest,state:CompanionState) {
  const feelings=request.signals.map(name=>reading(state,name));
  const phrase=feelings.map(({name,level})=>{
    if (name==="love") return level==="present" ? "warmth is present" : "care means attention here";
    if (level==="quiet" && name==="empathy") return "empathy is at its usual attentive level";
    if (level==="quiet" && name==="curiosity") return "curiosity is at its usual level of openness";
    return name+(level==="quiet" ? " is quiet" : level==="present" ? " is present" : " stands out");
  });
  const description="In the current simulation, "+phrase.join(" and ")+".";
  const caution=request.focus==="unspecified"
    ? "The reference is unclear. Ask what they mean before drawing a conclusion about any action."
    : request.focus==="topic"
    ? "Offer a fresh topic as a possibility. Avoid invented interests or memories."
    : request.focus==="personal"
    ? "Be warm. This cannot establish a cause, a judgment of them, or a need to earn approval."
    : request.signals.includes("love")
    ? "Express warmth through attention. Avoid blame, claims of human love or forgiveness, and requests for reciprocity."
    : request.signals.includes("anger")
    ? "Avoid assigning a cause, blame or a grudge. Ask for no reassurance, continued contact or saved history."
    : request.signals.includes("fear")
    ? "Leave the cause open. Ask for no reassurance, continued contact or saved history."
    : request.signals.includes("regret")
    ? "Leave any particular mistake or responsibility open."
    : "Leave the cause open. Ask for no reassurance.";
  const focus="check_in" as const;
  return {focus,feelings,description,observations:[],...(request.focus==="personal" ? {personal:true as const} : {}),
    tone:description+" Describe the response without claiming literal feelings. "+caution};
}
