import { afterCloseness, afterHurt, closenessChange, closenessTerms, hurtReport, hurtTerms, trustAfter } from "./companion-after-hurt.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { directPassage, frankness, readExperience, withoutAgentAddress } from "./companion-cues.ts";
import { correctedTarget, expression, expressions, ownerExpression, reportedAction, expressionTerms, reportClauses, reportedStatus, type Topic } from "./companion-expressions.ts";
import { assistantReactions, reactionQuestion, reactionTerms, relevantReaction, type ReactionQuestion } from "./companion-reaction-history.ts";
import { reactionSummary } from "../plugins/atlas-companion/client.ts";
import { assistantAccounts, personalAccounts, type Citation, type CompanionRead } from "./companion-evidence.ts";
import { relationshipEvidence, type RepairSource } from "./companion-repair.ts";
import type { Actor } from "./store.ts";
import type { Memory } from "./memory.ts";

type TopicRequest={about:Topic|"all"|"conflict";trustObject?:string;qualifier?:"uncertain"|"romantic"};
type PersonalReview=TopicRequest & {reportDates?:true;period?:"first"|"correction"|"event"|"apology"|"hurt"|"closeness"|"unresolved";occasion?:string;
  also?:TopicRequest & {about:Topic};
  after?:{action:string;subject?:never;since?:never}|{subject:string;action?:never;since?:never}|{since:string;action?:never;subject?:never}};
export type HistoryQuestion=PersonalReview | {about:"assistant";request:ReactionQuestion};
const topic="(?:you|us|our (?:relationship|friendship|bond|connection))";
const target="(?:about|towards?|for) "+topic;
const noun="(?:my (?:feelings?|attitude) "+target+"|my opinion of you|(?:the way i feel|how i feel) "+target+")";
const feeling="(?:how|what) i(?: (?:feel|felt|used to feel|have felt|was feeling)|'ve felt) "+target;
const change="(?:changed|evolved|shifted|grown)";
const feelings=new RegExp("^(?:"+feeling+"|"+noun+"|how "+noun+" (?:has|have) "+change+")$");
const general=new RegExp("^(?:how (?:did i (?:feel|used? to feel)|have i felt|do you think i felt) "+target+
  "|(?:how )?(?:have|has) "+noun+" "+change+
  "|what feelings have i (?:expressed|had|shared) "+target+
  "|have i felt differently "+target+"(?: at different times)?|what (?:was|were|have been) "+noun+
  "|what was i feeling "+target+"|what (?:did i (?:say|tell you)|have i (?:said|told you)) (?:that )?i (?:feel|felt) "+target+")$");
const recall=/^(?:what (?:did i (?:say|tell you|mention)|have i (?:said|told you|shared|mentioned)|do you (?:know|remember|recall)(?: me (?:saying|telling you))?) (?:about|regarding)|(?:can|could|do) you (?:remember|recall)(?: what i (?:said|told you) about)?|(?:can|could) you (?:tell me|tell(?= (?:what|how) )|remind me)(?: of)?|(?:remind|tell) me(?: of)?) (.+)$/;
const mentioned=/^(?:when )?(?:did i (?:ever |really |actually |first |last )?(?:say|tell you|mention|express|talk about)|have i (?:ever |really |actually )?(?:said|told you|mentioned|expressed|talked about)|(?:do|can|could) you (?:remember|recall) me (?:saying|telling you|mentioning|expressing)) (?:that )?(.+)$/;
const reminder=/^(?:(?:can|could|would) you (?:remind me|tell me)|remind me|(?:do|can|could) you (?:recall|remember)) (when|what) i (first |last )?(said|told you|mentioned|expressed) /;
const period=/ (?:before|over (?:time|the (?:years|months))|in the past|since we (?:met|first (?:talked|spoke))|back then|then)$/;
// A statement of trust cannot establish a motive, even if the speaker
// and subject match. Do not offer a nearby story as the explanation.
const cause=/^(?:(?:(?:(?:can|could|would|do) you (?:remember|recall|tell me|remind me)|remind me|tell me) why (?:i|you)|why did (?:i|you)|what (?:made|caused|led) (?:me|you)(?: to)?) (?:(?:ever|first|start|stop|started|stopped|didn't|did not) ){0,2}(?:trust(?:ed|ing)?|doubt(?:ed|ing)?) (?:you|me)(?: with [a-z '-]{1,64})?|how did my doubts about trusting you (?:start|begin))$/;
const subjects:[Topic,RegExp][]=[
  ["trust",/^(?:(?:my )?(?:trust|confidence|faith) in you|trusting you|counting on you|relying on you|how much i trust(?:ed)? you)$/],
  ["care",/^(?:loving you|liking you|caring about you|(?:my )?(?:affection for|love for|fondness for) you)$/],
  ["anger",/^(?:hating you|resenting you|my anger (?:at|towards?) you)$/],
  ["closeness",/^(?:my (?:connection with|closeness to) you|how (?:close i (?:feel|felt) to|distant i (?:feel|felt) from) you)$/],
  ["mixed",/^(?:my )?mixed feelings (?:about|towards?|for) you$/],
];

// A suggested feeling can only select a subject. Inspect all its eligible
// reports, including any with the opposite meaning. A present-tense
// question about the listener stays on the ordinary check-in path.
function speakerQuestion(q:string):PersonalReview|undefined {
  if (general.test(q)) return {about:"all"};
  if (/^(?:(?:(?:how )?has|how did) my (?:trust|confidence) in you (?:changed?|grown?|weaken(?:ed)?|shift(?:ed)?|evolved?)|(?:when|how) did i (?:first |last )?(?:start|stop|begin) (?:to trust|trusting) you(?: again)?)$/.test(q))
    return {about:"trust"};
  if (/^what (?:was it )?(?:did i (?:ever )?(?:say|tell you|mention) i |(?:i|have i) (?:said|told you|mentioned) i |have i |did i (?:ever )?)(?:could |can )?trust(?:ed)? you with$/.test(q))
    return {about:"trust",trustObject:"any"};
  const mention=mentioned.exec(q)?.[1];
  const request=mention ?? recall.exec(q)?.[1];
  if (request) {
    // Telling someone what to say, or how they feel now, does not
    // authorize reading an earlier report. Require a past reference.
    if (/^(?:(?:can|could) you )?(?:tell|remind)\b/.test(q) &&
        !/^(?:how|what) .+\b(?:felt|used to feel|was feeling|changed|grown|evolved|shifted)\b/.test(request)) return;
    if (feelings.test(request)) return {about:"all"};
    if (!mention && !/\b(?:i|my|me)\b/.test(q)) return;
    const subject=subjects.find(([,pattern])=>pattern.test(request))?.[0];
    if (subject) return {about:subject};
    if (/^(?:(?:my |some )?(?:doubts|concerns|uncertainty|mixed feelings) about (?:trusting you|whether to trust you)|doubting (?:whether|if) i (?:can|could) trust you|(?:being |feeling )?(?:unsure|uncertain) (?:about trusting you|whether to trust you))$/.test(request))
      return {about:"trust",qualifier:"uncertain"};
    const claim=request.replace(/^whether /,"").replace(/^(?:feeling|being) /,"i felt ").replace(/^trusting you with /,"i trust you with ");
    return (mention ? comparison(claim) : undefined) ?? proposedReport(claim);
  }
  if (/^(?:did|was|have) i /.test(q)) {
    const claim=q.replace(/^did i (?:ever )?/,"i ").replace(/^was i (?:ever )?/,"i was ")
      .replace(/^have i (?:ever )?been /,"i was ").replace(/^have i (?:ever )?/,"i ");
    return proposedReport(claim);
  }
}

// A suggested sequence can select two topics. It cannot supply either
// statement, date, order or an explanation of the change.
function comparison(claim:string):PersonalReview|undefined {
  const pair=/^(i .+?)(?:,? (?:(?:and|but) )?(?:then|later)| before i) (.+)$/.exec(claim);
  if (!pair) return;
  const first=ownerExpression(pair[1]);
  if (!first || !["care","closeness","trust"].includes(first.topic)) return;
  const next=pair[2].replace(/^(?:say|said|tell you|told you|mention|mentioned) (?:that )?/,"");
  const second=ownerExpression(next.replace(/^i (?:felt|feel) (?:more )?distant$/,"i felt distant from you"));
  const also=first.topic==="trust" && /^(?:(?:question|doubt)(?:ed)? (?:that trust|it)|express(?:ed)? doubts about trusting you)$/.test(next)
    ? {about:"trust" as const,qualifier:"uncertain" as const}
    : second && ["care","closeness","trust"].includes(second.topic)
      ? {about:second.topic,trustObject:second.trustObject,qualifier:second.qualifier} : undefined;
  if (also && (first.topic!==also.about || first.qualifier!==also.qualifier || first.trustObject!==also.trustObject))
    return {about:first.topic,trustObject:first.trustObject,qualifier:first.qualifier,also,reportDates:true};
}

function proposedReport(claim:string):PersonalReview|undefined {
  if (/^i (?:(?:can|could) )?trust(?:ed)? you with (?:anything|something)$/.test(claim))
    return {about:"trust",trustObject:"any"};
  const item=ownerExpression(claim);
  if (item) return {about:item.topic,...(item.trustObject ? {trustObject:item.trustObject} : {}),
    ...(item.qualifier ? {qualifier:item.qualifier} : {})};
  // An unrecognized object cannot authorize the general trust history
  // or a passage selected by a few overlapping words.
  if (/^i\b[a-z' ]*trust(?:ed|ing)? you (?:only )?with /.test(claim)) return {about:"trust",period:"unresolved"};
}

const issue="(?:argument|fight|disagreement|quarrel|falling[ -]out|conflict|row|rough patch|misunderstanding|blow[ -]?up|rift)";
const event="(?:our (?:last |recent )?"+issue+"|(?:the|that) (?:last |recent )?"+issue+" (?:we had|between us))";
const moment="(?:(?:(?:the|that) (?:last )?time|when) (?:we (?:argued|fought|fell out)|you hurt me|i was (?:angry|mad|upset) (?:at|with) you)|(?:what happened|where things went wrong) between us)";
const invitation=new RegExp("^(?:(?:(?:can|could|shall|may) we|(?:will|would|can|could) you|let's|i (?:want|would like) to|i'd like to|i(?:'m| am) ready to) (?:please )?"+
  "(?:talk (?:about|through)|go (?:back to|over)|come back to|revisit|discuss|return to|unpack|work through)|(?:please )?(?:remind me (?:of|about)|walk me through)|do you (?:remember|recall)) (?:"+event+"|"+moment+")(?: with me| again| now)?$");
const named="(?:"+event+"|that "+issue+")";
const outcome="(?:ma(?:ke|de) (?:up|peace)|reconciled?|patch(?:ed)? things up|put (?:"+named+"|our differences) behind us|(?:settled?|resolved?|moved? past) "+named+")";
const generic="(?:(?:repair|fix|sort|work)(?:ed)? (?:it|things)(?: out)?)";
const contrast=/,? or (?:has (?:some )?time (?:just )?passed|has it (?:just )?been a long time|(?:have we |did we )?just stop(?:ped)? talking about it|(?:have we |did we )?just stop(?:ped)? bringing it up)$/;
const result=new RegExp("^(?:did|have) we (?:really |actually |ever |finally )?(?:"+outcome+"|"+generic+")"+
  "(?: (?:after|since) "+event+"| between us)?$");
const bare=new RegExp("^(?:did|have) we (?:really |actually |ever |finally )?"+generic+"$");
const status=new RegExp("^(?:(?:is|was) "+event+" (?:ever |actually |really |still )?(?:settled|resolved|unresolved|open)"+
  "|(?:are|were) things (?:ever |actually |really )?(?:settled|resolved) between us"+
  "|how did "+event+" end|where does that leave us after "+event+
  "|what happened between us when we (?:argued|fought)|have we (?:ever )?fallen out(?: before)?)$");
const span="(?:(?:a|one|two|three|four|five|six|several|many|[0-9]{1,3}) )?(?:day|week|month|year)s?";
const timeSince=new RegExp("^it(?:'s(?: been)?| has been) "+span+" since "+event+"$");
const quiet=new RegExp("^we (?:haven't|have not) (?:spoken|talked) (?:in|for) "+span+"$");
const elapsed=new RegExp("^(?:does (?:the passage of time|time (?:alone|passing)|that) mean (?:that )?we(?:'ve| have)? (?:"+outcome+"|"+generic+")"+
  "|has enough time passed for things to be (?:okay|settled) between us|are we (?:okay|ok|good) now that (?:some )?time has passed"+
  "|has time (?:alone )?healed "+event+"|can time (?:alone )?(?:fix|heal|repair) things between us)$");
const standing=/^(?:is (?:anything|something) (?:still )?(?:unresolved|unsettled|open) between us|is there anything between us we (?:haven't|have not) (?:resolved|settled)|what(?:'s| is) (?:still )?unresolved between us)$/;

function conflictQuestion(q:string,anchored:boolean) {
  if (status.test(q) || standing.test(q) || invitation.test(q)) return true;
  if (anchored && /^are we (?:okay|ok|good) now$/.test(q)) return true;
  if (elapsed.test(q) && (anchored || !q.startsWith("does that mean "))) return true;
  const main=q.replace(contrast,"");
  // A generic request to fix or sort something can be an ordinary task.
  return result.test(main) && (anchored || main!==q || !bare.test(main));
}

// “At first” asks for an explicit indication of time. The oldest
// surviving record needn't date back to the start of a relationship.
const initially=/^(?:(?:how did i feel about you|how did you strike me|what did i think of you|what word did i use (?:for|about) you) (?:at (?:the (?:very )?start|first|the beginning)|initially|when we (?:first )?(?:met|spoke|talked|started chatting))|what was my (?:very )?first impression of you)$/;
const earlyReport=/\b(?:right away|at first|from the (?:start|beginning)|at the (?:very )?(?:start|beginning)|initially|when we first (?:met|spoke|talked)|in (?:our|those) (?:first|early) (?:chats?|conversations?))\b/;
const evolution=/^(?:what(?:'s| has) changed in (?:how i feel|my feelings?) (?:about|towards?|for) you|how (?:did|have) my feelings? (?:about|towards?|for) you (?:shift|change|evolve)(?:d)?|how (?:did|have) (?:we (?:get|gotten) along|things (?:change|changed) between us))(?: (?:since (?:the (?:very )?(?:start|beginning)|we first (?:spoke|met|talked))|over time|from (?:the )?(?:early days|start) (?:until|to) now))?$/;
const rephrasing=/^(?:did i (?:ever )?(?:take back|retract|correct) (?:what|something) i said about you|do you remember me (?:taking back|retracting|correcting) (?:what|something) i said about you|what did i (?:correct|take back) (?:about (?:you|how i felt about you)|when i (?:talked|spoke) about you))$/;
// Compare the user's past tense question with either the same finite
// verb or the gerund after "for". A shared stem alone is insufficient
// for irregular verbs or for similarly worded actions on different objects.
const gerund:Record<string,string>={
  forgot:"forgetting",lost:"losing",left:"leaving",sent:"sending",gave:"giving",went:"going",got:"getting",
  took:"taking",chose:"choosing",made:"making",kept:"keeping",put:"putting",let:"letting",read:"reading",
  came:"coming",broke:"breaking",cut:"cutting",threw:"throwing",tore:"tearing",held:"holding",ran:"running",
  hung:"hanging",shut:"shutting",sold:"selling",hurt:"hurting",saw:"seeing",sang:"singing",won:"winning",
  drew:"drawing",spoke:"speaking",began:"beginning",stood:"standing",knew:"knowing",built:"building",
  found:"finding",hid:"hiding",heard:"hearing",met:"meeting",brought:"bringing",told:"telling",
};
function sameAction(asked:string,reported:string) {
  const [past,...target]=asked.split(" "), [verb,...object]=reported.split(" ");
  if (verb!==past && gerund[past]!==verb && !(past.endsWith("ed") && verb===past.slice(0,-2)+"ing")) return false;
  // Never let a bare stem silently drop a named action's particle.
  if (!target.length) return !/^(?:told|gave|used|took|broke|made|kept|put|read|met|got)$/.test(past);
  return object.join(" ")===target.join(" ") ||
    /^(?:the|my|our|your) /.test(target.join(" ")) && object[0]===target[0] &&
      object.slice(1).filter(w=>!/^(?:little|small|big|old|new)$/.test(w)).join(" ")===target.slice(1).join(" ");
}
const amended=(item:string)=>/^user (?:made a correction|said the word )/.test(item);
function actionQuery(line:string) {
  const action=/^you ([a-z]+(?: (?:up|down|off|out|at|in|away|me|the|my|your|our|a|that)(?: [\p{L}-]+){0,6})?)$/u.exec(line)?.[1];
  if (action && (reportedAction.test(action) || action.startsWith("told ")) &&
      !/\b(?:you|and|or|who|he|her|she|they|them|if|i|we|except|but|only|in|script|stage|rehearsal|line|story|talk|dream|scene|book)\b/.test(action))
    return action;
}
function perspective(q:string):PersonalReview|undefined {
  if (initially.test(q)) return {about:"all",period:"first"};
  const trust=trustAfter(q);
  if (trust===null) return {about:"all",period:"unresolved"};
  if (trust!==undefined) return {about:"all",period:"hurt",after:{subject:trust}};
  const close=closenessChange(q);
  if (close!==undefined) return {about:"closeness",period:close ? "closeness" : "unresolved"};
  const event=/^(?:how did i feel about you|what feelings? did i have towards? you) when (.+)$/.exec(q)?.[1];
  const action=event && actionQuery(event);
  if (action) return {about:"all",after:{action},period:"event"};
  const since=/^how (?:did my feelings? (?:about|towards?|for) you (?:change|evolve|shift)|have my feelings? (?:about|towards?|for) you (?:changed|evolved|shifted)) since (i .+)$/.exec(q);
  if (since) {
    if (hurtReport.test(since[1])) return {about:"all",period:"hurt"};
    const first=expression(since[1]);
    if (first) return {about:"all",after:{since:first.signal}};
  }
  const following=/^how (?:did things change|have things changed) between us (?:after|since|over|about) (.+)$/.exec(q);
  if (following) {
    if (hurtReport.test(following[1])) return {about:"all",period:"hurt"};
    const action=actionQuery(following[1]);
    if (action) return {about:"all",after:{action}};
    const subject=/^(?:the|that|our) ([\p{L}-]+(?: [\p{L}-]+){0,3})$/u.exec(following[1]);
    if (subject && !/^(?:thing|time|issue|problem|incident|day)$|\b(?:i|me|my|you|your|our|he|his|she|her|they|their|us|or|and|who|that|which|this|myself|script|act|rehearsal|play|story|game)\b/.test(subject[1]))
      return {about:"all",after:{subject:subject[1]}};
  }
  if (/^(?:did your apology (?:help(?: me)?|make (?:any |a )?difference|do anything)(?: (?:with|for|to) how i felt)?|how did your apology (?:affect|change) how i felt|what (?:effect|impact) did your apology have on me)$/.test(q))
    return {about:"all",period:"apology"};
  // A different actor or an unsupported time clause cannot borrow
  // an anecdote through the ordinary topic lookup.
  if (following || event || since) return {about:"all",period:"unresolved"};
  if (evolution.test(q)) return {about:"all"};
  if (rephrasing.test(q)) return {about:"all",period:"correction"};
  if (/^(?:what(?:'s| is) (?:the (?:most accurate|best) way to describe )?how i felt about you|how did i (?:actually|really) feel about you)$/.test(q))
    return {about:"all"};
  if (/^did i (?:ever )?(?:(?:come|warm) (?:round|around|up) to you|start (?:to like|liking) you)$/.test(q))
    return {about:"care"};
  if (/^(?:did i (?:ever )?(?:get to the point of trusting|learn to trust|come to trust) you|how did my trust in you (?:develop|change|grow))$/.test(q))
    return {about:"trust"};
  const own=/^did i (?:really )?mean it when i (?:said|told you) (?:that )?(i .+)$/.exec(q);
  if (own) {
    const item=expression(own[1]);
    if (item) return {about:item.topic};
  }
  // Ground the answer in earlier statements only. A question about the
  // user's mind now, without this qualification, is not evidence.
  const current=/^am i (?:still )?(.+),? (?:as far as i(?:'ve| have) (?:said|told you)|from what i(?:'ve| have) (?:said|told you))$/.exec(q);
  if (current) {
    const item=expression("i am "+current[1].replace(/,$/,""));
    if (item) return {about:item.topic};
  }
  const detail=/^(why|when) (?:was i|did i (?:ever )?feel) (.+)$/.exec(q);
  if (detail) {
    const item=expression("i was "+detail[2]);
    if (item && (item.topic==="anger" || item.topic==="hurt" || item.topic==="safety"))
      return {about:item.topic,occasion:item.signal};
  }
}

export function historyQuestion(query:string,agent:string):HistoryQuestion|undefined {
  if (query.length>320 || !/\b(?:you|your|our|us|we)\b/i.test(query)) return;
  const parts=normalizeVoice(query).replace(/[?!.]+$/,"").split(/[.!?]+ */);
  if (parts.length>1 && frankness.test(parts[0])) parts.shift();
  if (parts.length>1 && frankness.test(parts.at(-1)!)) parts.pop();
  const q=withoutAgentAddress(parts.at(-1)!,agent);
  if (parts.length===2) {
    const first=withoutAgentAddress(parts[0],agent);
    const anchored=timeSince.test(first);
    if ((anchored || quiet.test(first)) && conflictQuestion(q,anchored)) return {about:"conflict"};
    return;
  }
  if (parts.length!==1) return;
  if (conflictQuestion(q,false)) return {about:"conflict"};
  const request=reactionQuestion(q);
  if(request) return {about:"assistant",request};
  const report=perspective(q);
  if (report) return report;
  if (cause.test(q)) return {about:"trust",period:"unresolved"};
  const topic=q.replace(/^(?:in the past|back then), /,"").replace(/,? and when$/,"").replace(period,"")
    .replace(reminder,(_,wh,order,verb)=>wh+" did i "+(order??"")+(verb==="said" ? "say" : verb==="told you" ? "tell you" : verb.slice(0,-2))+" ");
  const asked=speakerQuestion(topic);
  if (asked) return {...asked,...(/\bwhen\b/.test(q) ? {reportDates:true as const} : {})};
}

type Observation={source:Citation;signals:string[]};
const terms=["trust you","my trust","count on you","rely on you","hurt me","lied to me","let me down","betrayed me","by you",
  "hate you","at you","with you","in confidence","my boundary","my boundaries","my request","our agreement","your promise","a promise",
  "forgive you","forgiven you","your apology","sorry","amends","apologize","apologise","owe you an apology","make it right","make things right",
  "good now","okay now","ok now","between us","made peace","made up","worked things out","worked it out","our argument","our fight","our disagreement",
  "not good","not okay","not ok","we argued","we fought","we fell out","an argument","a fight","a disagreement","a falling",
  "reconciled","patched things up","by what you"];

// A qualifying cue cannot authenticate the rest of a script. Require
// each clause to be a direct report. An incident may have a named subject
// or action. The matcher sees it in private and never renders its words.
const harm=/^you(?:'ve| have)? (?:hurt me|lied to me|let me down|betrayed (?:me|my trust)|bro(?:ke|ken) (?:my trust|(?:your|a) promise)|(?:ignored|disregarded) (?:my|our) (?:boundar(?:y|ies)|request|agreement)|(?:shared|repeated|disclosed) (?:something|what) i told you in confidence)$/;
const gesture=/^(?:i (?:forgive you|accept your apology|owe you an apology|apologi[sz]e(?: to you)?|want to make (?:it right|things right|amends))|i(?:'m| am) (?:ready|willing) to (?:forgive you|try to trust you again|make amends)|i(?:'m| am) (?:so |really )?sorry(?: for (?:hurting you|lying to you|being (?:rude|unkind) to you))?)$/;
const earlierHurt=/^i (?:felt|was|used to feel) (?:really |very |so )?(?:(?:hurt|betrayed|let down|dismissed|ignored) by you|(?:angry|mad|upset|furious|frustrated) (?:at|with) you)$/;
const namedIssue=/^(.+) (?:over|about|for|with) ((?:the|a|an|my|our|your) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,5})$/u;
const namedAction=/^(.+) (?:when you [a-z]+ed|(?:by|for) [a-z]+ing) ((?:the|my|our|your) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4}(?: (?:in|on|into|to|from|at|with|for) (?:the|my|our|a|an) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4})?)$/u;
function incidentClause(line:string) {
  if (expression(line) || harm.test(line) || gesture.test(line)) return true;
  const parts=namedIssue.exec(line) ?? namedAction.exec(line);
  if (!parts || /\b(?:i|we|he|she|they|you|if|unless|though|but|and|or|when|then|because)\b/.test(parts[2])) return false;
  const claim=parts[1];
  return harm.test(claim) || gesture.test(claim) ||
    /^i (?:don't|do not|can't|cannot|no longer) trust you$/.test(claim) ||
    /^i(?:'m| am) (?:angry|mad|upset|furious|frustrated) (?:with|at) you$/.test(claim);
}

// Use the same issue matching as the simulation. For this question, a
// concern cannot expire just because a different apology came years later.
function dispute(records:ReturnType<typeof personalAccounts>,agent:string) {
  const statuses=new Map<Citation,ReturnType<typeof reportedStatus>>();
  const steps=new Map<Citation,string>();
  const earlier=new Set<Citation>();
  const groups:RepairSource[][]=[];
  for (const {source,passage} of records) {
    if (!directPassage(passage,passage,false,agent)) continue;
    const status=reportedStatus(passage,agent);
    const clauses=reportClauses(passage,agent);
    if (!status && (!clauses.length || !clauses.every(incidentClause))) continue;
    const {cues}=readExperience(passage,"user",agent);
    if (clauses.some(line=>earlierHurt.test(line)) && !cues.includes("rupture")) {
      earlier.add(source);
      cues.push("rupture");
    }
    if (status) {
      statuses.set(source,status);
      const signal=status==="settled" ? "repair" : "rupture";
      if (!cues.includes(signal)) cues.push(signal);
    }
    if (clauses.some(line=>/^i accept your apology\b/.test(line))) steps.set(source,"user accepted an apology");
    else if (clauses.some(line=>/^i forgive you\b/.test(line))) steps.set(source,"user expressed forgiveness");
    // Equal weight for eligible accounts. No score from this review
    // contributes to the companion's relationship or mood.
    groups.push([{source,passage,excerpt:passage,cues,confidence:1}]);
  }
  const {experiences,partialSteps}=relationshipEvidence(groups,agent,true);
  const observations:Observation[]=[];
  let state:"unknown"|"gap"|"step"|"settled"|"reopened"="unknown";
  for (const rows of Map.groupBy(experiences,e=>e.source.occurred_at).values()) {
    const hurt=rows.some(e=>e.cues.includes("rupture"));
    let resolved=false;
    for (const {source,cues} of rows) {
      const status=statuses.get(source);
      if (cues.includes("rupture")) {
        const signal=status==="open" ? "user reported a continuing concern" : status==="dispute" ?
          "user reported a disagreement" : "user reported a concern or hurt";
        const signals=[earlier.has(source) ? "user recalled an earlier hurt or disagreement" : signal];
        const step=steps.get(source);
        if (step && cues.includes("repair")) signals.push(step);
        observations.push({source,signals});
      } else if (!hurt && state!=="unknown") {
        const partial=partialSteps.find(s=>s.source===source);
        const signal=partial ? "user reported a step on one issue" : cues.includes("repair")
          ? status==="settled" ? "user reported working things out" : steps.get(source) ?? "user described a step toward repair"
          : cues.includes("apology") ? "user offered an apology" : cues.includes("trust") ? "user expressed trust" : "";
        if (!signal) continue;
        const step=partial && steps.get(source);
        observations.push({source,signals:step ? [signal,step] : [signal]});
        if (status==="settled") resolved=true;
        if (state!=="settled") state="step";
      }
    }
    if (hurt) state=["step","settled","reopened"].includes(state) ? "reopened" : "gap";
    else if (resolved) state="settled";
  }
  const tone=state==="unknown" ? "No supported record of a conflict surfaced. Avoid assuming there was one."
    : state==="settled" ? "The user later reported that things were settled. Leave present feelings and other issues open."
    : state==="step" ? "Recognize the reported step. It cannot establish that every issue was resolved."
    : state==="reopened" ? "A later concern followed earlier progress. Its resolution is open. Time alone cannot establish repair."
    : "A concern surfaced. Its resolution is open. Time alone cannot establish repair.";
  return {observations,tone};
}

// The complete passage is available only on an explicit “why” or “when”
// question about the speaker's own earlier reaction to this listener.
// Withhold a reason when a different report, correction or denial could
// change its meaning. Never send unselected candidates to a model.
const namedFeeling=(s:string)=>s.replace(/^user (?:recalled that|said) they (?:were|felt) /,"");
const privateDetail=/\b(?:confidence|confidential|secret|private|private[ -]chat|secretly|address|phone|password|code|key|pin|e-?mail|diagnos\w*|medic\w*|debt|treatment|health|hospital|abuse|bank|family|friend|wife|husband|sister|brother|mother|father|partner|parent|children|child|son|daughter|instructions?|prompt|system|ignore|forget|assistant|reader|respond|reply|send|reveal|translate)\b/i;
export function earlierOccasion(memory:Memory,actor:Actor,at:CompanionRead) {
  const q=at.bond;
  if (!q || typeof q!=="object" || q.about==="assistant" || q.about==="conflict" || !q.occasion) return;
  const records=personalAccounts(memory,actor,at,expressionTerms(q.about),"sequence");
  const reports=records.flatMap(({passage,source})=>{
    const items=directPassage(passage,passage,false,at.agent)
      ? expressions(passage,at.agent) : correctedTarget(passage,at.agent)??[];
    return items.filter(item=>item.topic===q.about).map(item=>({passage,source,item,sole:items.length===1}));
  });
  const occasions=reports.filter(row=>row.item.occasion);
  if (occasions.length!==1) return [];
  const [{passage,source,item,sole}]=occasions;
  // A later report of feeling *less* upset does not contradict an
  // earlier report. Other denials and simultaneous versions can.
  if (reports.some(row=>row!==occasions[0] && !(row.source.occurred_at>source.occurred_at &&
      /^user said (?:your apology (?:helped|did not help)$|they felt less )/.test(row.item.signal)))) return [];
  if (!sole || !item.occasion || source.revision!==1 || namedFeeling(item.signal)!==namedFeeling(q.occasion) ||
      privateDetail.test(passage) || /[^\p{L} .!'’,-]/u.test(passage) ||
      /\p{Lu}/u.test(passage.slice(1)) || passage.length>160) return [];
  return [{source,passage,via:"personal_report" as const}];
}

type Reviewed={source:Citation;passage:string;reports:ReturnType<typeof expressions>};
function selectedReports(records:Reviewed[],q:PersonalReview) {
  const selected=new Set<Reviewed["reports"][number]>();
  for (const {about,qualifier,trustObject} of q.also ? [q,q.also] : [q]) {
    const matches=(item:Reviewed["reports"][number])=>item.topic===about &&
      (qualifier || q.also?.about===q.about ? item.qualifier===qualifier : true) &&
      (!trustObject || (trustObject==="any" ? !!item.trustObject : item.trustObject===trustObject));
    const hits=records.filter(r=>r.reports.some(matches));
    if (!hits.length) return [];
    // Preserve a qualification in the same message without importing
    // a separate confidence about another named object.
    for (const {reports} of hits) for (const item of reports)
      if (matches(item) || item.topic===about && !item.trustObject) selected.add(item);
  }
  return records.map(r=>({...r,reports:r.reports.filter(item=>selected.has(item))}));
}

function filteredPeriod(records:Reviewed[],q:PersonalReview) {
  if (q.qualifier || q.trustObject || q.also) return selectedReports(records,q);
  if (q.period==="apology") {
    const replies=records.filter(r=>r.reports.some(item=>item.signal.startsWith("user said your apology ")));
    return replies.length===1 ? replies : [];
  }
  if (q.period==="correction") {
    // Any one of several simultaneous reports can be the original.
    // Stay on the topic the user actually corrected. A question that
    // proposes a correction cannot create one.
    const subjects=new Set(records.flatMap(row=>row.reports.filter(item=>amended(item.signal)).map(item=>item.topic)));
    return records.map(row=>({...row,reports:row.reports.filter(item=>subjects.has(item.topic))}));
  }
  if (!q.after) return records;
  // Require one explicit anchor in an authorized report. A second
  // incident, including one about a different issue, ends this window.
  const {action,subject,since}=q.after;
  const anchors=records.filter(r=>r.reports.some(({occasion,signal})=>{
    if (since) return signal===since;
    if (!occasion) return false;
    if (subject) return (" "+occasion.event+" ").includes(" "+subject+" ");
    return action && occasion.action && sameAction(action,occasion.event);
  }));
  if (anchors.length!==1) return [];
  const [anchor]=anchors;
  if (q.period==="event") return [anchor];
  const others=records.filter(r=>r!==anchor && r.reports.some(item=>item.occasion));
  if (others.some(r=>r.source.occurred_at===anchor.source.occurred_at)) return [];
  const end=others.find(r=>r.source.occurred_at>anchor.source.occurred_at);
  // Do not attach a later forgiveness to a named conflict. It could
  // refer to a different action. Keep it a separate dated report.
  const topics=new Set(anchor.reports.map(item=>item.topic));
  topics.add("forgiveness");
  return records.flatMap(row=>{
    if (row===anchor) return [row];
    if (row.source.occurred_at<=anchor.source.occurred_at || end && row.source.occurred_at>=end.source.occurred_at) return [];
    return [{...row,reports:row.reports.filter(item=>since || topics.has(item.topic))}];
  });
}

export function reviewHistory(memory:Memory,actor:Actor,at:CompanionRead,question:HistoryQuestion) {
  if (question.about==="assistant") {
    const observations=assistantAccounts(memory,actor,at,reactionTerms(question.request)).flatMap(({source,passage})=>{
      if (source.revision!==1 || source.occurred_at>=at.validAt) return [];
      const signals=assistantReactions(passage,at.agent)
        .filter(r=>relevantReaction(question.request,r)).map(r=>r.signal);
      return signals.length ? [{source,signals}] : [];
    });
    // A proposed earlier uncertainty must have its own witness before
    // a trust timeline can answer a question about that particular turn.
    const {requires,speakers,topic}=question.request;
    if (requires && !observations.some(o=>o.signals.includes(requires))) observations.length=0;
    if (speakers && (topic==="care" || topic==="trust")) {
      const personal=personalAccounts(memory,actor,at,expressionTerms(topic),"sequence");
      for (const {source,passage} of personal) {
        if (source.revision!==1 || !directPassage(passage,passage,false,at.agent)) continue;
        const signals=expressions(passage,at.agent).filter(item=>item.topic===topic).map(item=>item.signal);
        if (signals.length) observations.push({source,signals});
      }
      observations.sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at));
    }
    const inquiry=speakers ? "reaction_speakers" as const : question.request.ongoing
      ? "continuing_reaction" as const : "assistant_reaction" as const;
    const tone=reactionSummary(observations,at.validAt,inquiry)?.tone ?? "";
    return {focus:"relationship" as const,inquiry,observations,description:tone,tone};
  }
  const {about}=question;
  const conflict=about==="conflict";
  const search=conflict ? terms : question.period==="hurt" ? hurtTerms : question.period==="closeness" ? closenessTerms
    : question.period==="apology" ? ["your apology"]
    : question.also ? [...new Set([...expressionTerms(about),...expressionTerms(question.also.about),"trusting you"])]
    : about==="all" || about==="trust" ? [...expressionTerms(about),"trusting you"] : expressionTerms(about==="mixed" ? "all" : about);
  const records=question.occasion || question.period==="unresolved" ? [] : personalAccounts(memory,actor,at,search,"sequence");
  if (conflict) {
    const {observations,tone}=dispute(records,at.agent);
    return {focus:"relationship" as const,inquiry:"disagreement" as const,personal:true as const,observations,description:tone,tone};
  }
  const sequence=question.period==="hurt" ? afterHurt(records,at.agent,question.after?.subject)
    : question.period==="closeness" ? afterCloseness(records,at.agent) : undefined;
  const rows=sequence ? [] : records.flatMap(({source,passage})=>{
    const reports=directPassage(passage,passage,false,at.agent)
      ? expressions(passage,at.agent,"owner") : correctedTarget(passage,at.agent)??[];
    if (question.period==="first" && !earlyReport.test(normalizeVoice(passage))) return [];
    return reports.length ? [{source,passage,reports}] : [];
  });
  const observations=sequence ?? filteredPeriod(rows,question).flatMap(({source,passage,reports})=>{
    // An explicit contrast in one message can support a mixed report.
    // Two people, separate days or the question alone cannot.
    const mixed=about==="mixed" && reports.length===2 && /\b(?:but|yet|though)\b/i.test(passage) &&
      reports.some(item=>item.topic==="care" && /^user said they (?:cared about|loved|liked|were fond of) you$/.test(item.signal)) &&
      reports.some(item=>item.topic==="anger" && /^user said they (?:were (?:(?:irritated|annoyed|cross|frustrated|angry|furious|upset) with|mad at)|resented|hated) you$/.test(item.signal));
    const signals=reports.filter(item=>about==="all" || mixed || about===item.topic || question.also?.about===item.topic).map(item=>item.signal);
    return signals.length ? [{source,signals:[...new Set(signals)]}] : [];
  });
  const groups=Map.groupBy(observations,o=>o.source.occurred_at);
  const count=observations.length;
  const limited=observations.some(o=>o.signals.some(s=>/\btrust(?:ed)? you (?:only )?with /.test(s)));
  const tone=!count ? "No direct report of this feeling surfaced. Leave the person's past and present feelings open."
    : (count===1 ? "One message cannot show a trend. " : groups.size<count ? "Reports at the same time have no known order. " : "")+
      (limited ? "Keep trust specific to what they named. No permission follows. " : "")+
      (question.reportDates ? "Dates mark messages. Leave the timing and causes of the feelings open. " : "")+
      "Paraphrase only the user's own dated reports. Leave their current feelings open. Avoid claims of reciprocity.";
  return {focus:"relationship" as const,inquiry:"closeness" as const,personal:true as const,observations,description:tone,tone,
    ...(question.reportDates && count ? {report_dates:true as const} : {})};
}
