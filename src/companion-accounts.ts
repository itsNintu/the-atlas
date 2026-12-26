import { comparedEvents } from "./companion-event-comparison.ts";
import { contextualPurchase, decimalInquiry, productCategory, purchase } from "./companion-event-purchase.ts";
import { ordinalPurchase, verifiedTransaction } from "./companion-event-acquisition.ts";
import { sceneQuestion } from "./companion-narrative.ts";
import { accountExcerpt, imaginedIncident, namedPlan, passageAnswer, passageRelevant, rememberedClause, pairedIncident, pairedDetailReport, pairedReport } from "./companion-passages.ts";
import { createdFor } from "./companion-incident-participants.ts";
import { describesChoice, speakerReason } from "./companion-speaker-reasons.ts";
import { personalReasonQuestion } from "./companion-reasons.ts";
import { outcomeAccount } from "./companion-outcome.ts";
import { learningGoal } from "./companion-learning.ts";
import { actionReasonQuestion, requestedEventDetail, transferReminder } from "./companion-event-detail.ts";
import { completeReport, disavowed } from "./companion-event-actions.ts";
import { participantInquiry } from "./companion-event-person.ts";
import { spokenAt } from "./companion-reported.ts";
import { methodQuestion } from "./companion-event-method.ts";
import { sensoryQuestion } from "./companion-event-qualifier.ts";
import { feelingQuestion } from "./companion-event-feeling.ts";
import { indirectTransfer } from "./companion-indirect-transfer.ts";
import { framedTransfer } from "./companion-transfer-frame.ts";
import { directQuestion as directDetail, directReport } from "./companion-direct.ts";
import { repairQuestion } from "./companion-remedy.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { passageFollowup } from "./companion-followup.ts";
import { familyAccount } from "./companion-family-event.ts";
import { placementEvidence } from "./companion-placement.ts";
import { completed, pastAction, omissionEvidence, recalledHelp, separateQuestions, questionParts, type PersonalQuestion } from "./companion-questions.ts";
import { activityClue, consistentIncident, describedAccounts, followupDetail, missingAnswerDetail, newAdvice, unsupportedDetail } from "./companion-constraints.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import type { Turn } from "./companion.ts";
import { personalAccounts, type Citation, type CompanionRead, type Position } from "./companion-evidence.ts";
import { directSentences, directStatements, withoutAgentAddress } from "./companion-cues.ts";
import { scheduleQuestion } from "./companion-schedule.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { milestone } from "./companion-milestone.ts";
import { relation, eventAgreement, qualifiers, askedOwner, requestedExchange, eventBinding, eventWord, eventWords, followupActor, followupObject, fromRelative, numberedMatch, numberedJourney, soughtObject } from "./companion-bindings.ts";
import { linkVocabulary, relatedWording, relatedWeight, accountAnchors, singleIncident, rootWord, comparedAction, datedActivity, earlierDetail, exchanges, initialOffer, initialPlan, laterResponse, linkedAccounts, repeatedActivity,
  relativeActivity, replyContext, sharedDetails, specificAnswer, supportingAccount, timeline } from "./companion-links.ts";
import { queryTerms } from "./memory-index.ts";
import { invitesView } from "./companion-topics.ts";
import { datedCompanion, datedIncident, incidentSubject, incidentTime } from "./companion-incident-time.ts";

export type Recollection={source:Citation; matched_by?:Citation; occasion?:readonly [event:string, feeling:string]; passage:string; continuation?:string; question?:1|2; via:"event"|"association"|"prior_choice"|"current_choice"|"preference"|"personal_report"|"progress"|"occasion"|"excerpt"};

// Recognition of a past event is separate from attribution of a feeling.
// Even a close match supplies only the person's own words. A likely link
// across two accounts is a possibility that the speaker can correct.
const filler=new Set(("am im been being then here there back before after when again too that thing things this those ever each right now " +
  "get got gets going ago tell told says say said happen happened happens happening really did actually even felt feel feeling feelings " +
  "think thought know remember recall remind just during time day night little most into like much other also instead last still about "+
  "something someone somebody anyone anything everywhere doing done go want wanted us our give need ask could went made part "+
  "same another whole myself him her his hers theirs yours one some many through always new old tonight between "+
  "all over up off under see from into some if make out such more try tried finally thinking from put keep keeps bit ve ll don didn won hadn aren else").split(" "));
const sequence=/^(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th)?)$/;
const keys=(text:string)=>queryTerms(text.replaceAll("_"," ")).filter(t=>!filler.has(t));
const repair=/\b(?:put (?:it|that|things) right|make (?:it|things|that) right|make (?:it up to|amends)|apolog(?:y|ise|ize))\b/;
const mending=["sorry","apology","apologised","apologized","amends","correction","corrected","repaired"];
const connective=/\b(?:which|what) (?:part|piece|bit|aspect|detail) of (?:that|it|this)\b/;
const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'");
const asksForPast=/\b(?:remember|remind|recall|earlier|used to|back then|happened|(?:what|why|how|who|where|which|when) (?:\w+ ){0,6}(?:did|was|were|made|got|happened|had|said|changed|mattered|told)|did (?:i|we|you)|i (?:told|mentioned|said)|how i felt|ever tell)\b/;

// A direct instruction can contain an unpunctuated question about the
// speaker's own action. A following purpose explains the request, but
// cannot supply another participant, clue, or source. Keep both lines
// inside the speech mask and require an intact request.
const actionPrompt=/^(?:(?:please|just|at least|(?:can|could|will|would) you) ){0,3}(?:tell|show|remind) me (how|where|when|why) (.+)$/;
const purposeSentence=/^(?:i|we)(?:'d like| (?:want|wanted|need|plan|hope|would like)) to (?:try|repeat|do|use|make|test|practise|practice) (?:it|them|that|this)(?: again)?(?: with [\p{L}-]+| today| tomorrow)?$/u;
function actionReminder(text:string,agent:string) {
  if (!/\b(?:tell|show|remind)\s+me\s+(?:how|where|when|why)\b/i.test(text)) return;
  const spoken=[...directSentences(text,false,false,true,agent)];
  const [first,second]=spoken;
  if (!first) return;
  if (first.detached) return null;
  const address=/^([\p{L}'-]+)[,–—] */u.exec(first.line);
  const line=address ? first.line.slice(address[0].length) : first.line;
  const ask=actionPrompt.exec(line);
  if (!ask) return;
  if (address && address[1]!==agent.toLowerCase()) return null;
  // "Remind me" itself establishes neither a personal subject nor a past
  // event. Keep general explanations and prospective instructions out.
  const topic=ask[2];
  if (ask[1]==="how" && /^(?:to |(?:i|we) (?:can|may|might|will|should|could|would) )/.test(topic)) return null;
  if (!/\b(?:i|we|me|us|my|our|you|your|dad|mom|mum)\b/.test(topic) &&
      (/^(?:he|she|they|an?) /.test(topic) ||
       !/\b(?:was|were|did|had|before|after|again|last|earlier)\b/.test(topic) &&
       !topic.split(" ").some(w=>pastAction.test(w)))) return null;
  const event=/^(i|we) ([a-z]+) (the|that|those|my|our) ((?:[\p{L}]{2,} ){1,4}[\p{L}]{2,})$/u.exec(topic);
  if (!event || !pastAction.test(event[2]) && !/^(?:built|hid|found)$/.test(event[2])) return;
  const [,actor,verb,owner,object]=event;
  if (first.outsidePair || spoken.length>2 ||
      second && (second.question || !purposeSentence.test(second.line))) return null;
  const pieces=normalize(text).trim().replace(/\s+/g," ").split(/[?!.]+ */).filter(Boolean);
  if (pieces.length!==spoken.length || pieces.some((line,i)=>spoken[i].line!==line)) return null;
  const prompt=text.split(/[?!.]/,1)[0];
  const inquiry=personalInquiry(prompt,[],agent,false,request=>request===line);
  const parts=object.split(" "),terms=new Set(keys(object));
  if (!inquiry || inquiry.ask!==line || terms.size<2 || parts.some(w=>!terms.has(w))) return null;

  // Bind the requested verb and complete object to the same speaker.
  // "I saw someone make..." cannot establish "I made...".
  const possessive=actor==="i"?"my":"our";
  const article=owner==="my" || owner==="our" ? owner : "(?:a|an|the|that|those|"+possessive+")";
  const direct=new RegExp("^"+actor+" (?:had |once |finally )?"+verb+" "+article+" "+object+"(?:$|[, ]+)");
  // A description of a mechanism can connect an owned object to the
  // effect it produces when that same person acts on it.
  const outcome=ask[1]==="how" && verb==="made" && parts.length>=3 &&
    (owner===possessive || !/^(?:my|our)$/.test(owner));
  const owned=outcome && new RegExp("^"+possessive+" (?:[\\p{L}]+ )?"+parts.slice(0,-1).join(" ")+"\\b","u");
  const effect=outcome && new RegExp(" "+parts.at(-1)+" (?:when|whenever) "+actor+" ");
  const denied=/\b(?:never|no|not|without)\b|n't\b/;
  return {inquiry,terms:keys(topic),matches:(lines:string[])=>lines.some((s,i)=>direct.test(s) ||
    !!owned && !!effect && owned.test(s) && !denied.test(s) &&
      (effect.test(s) || effect.test(lines[i+1]??"") && !denied.test(lines[i+1])))};
}

function actionQuestion(ask:string,implicit:boolean) {
  const match=/^(who|what) ([a-z]+)\b/.exec(ask);
  if (!match || !pastAction.test(match[2]) || !/\b(?:i|we|me|us|my|our|mine|ours|when|during)\b/.test(ask)) {
    // A group that received something need not have acted on it.
    const subject=/\bdid the ([\p{L}]+) do\b/u.exec(ask)?.[1];
    if (!subject) return;
    const acting=new RegExp("\\b(?:"+subject+"|he|she|they) (?!my |our |the |and |with |for |from |that )[\\p{L}]{3,}\\b","u");
    return (passage:string)=>eventWords(passage).has(eventWord(subject)) && acting.test(passage);
  }
  const recipient=/^who [a-z]+ (me|us)\b/.exec(ask)?.[1];
  // On an already supported question only check the transfer. A second
  // clause can ask about a sound or a place in its own words.
  if (!implicit) return recipient
    ? (passage:string)=>(" "+passage+" ").includes(" "+match[2]+" "+recipient+" ")
    : undefined;
  const time=/\b(?:when|while|the day|that night|the night|the time) \w+(?: and (?:i|we))? ([a-z]+)\b/.exec(ask)?.[1];
  const location=/\b(?:at|in|during) (?:the|my|our) ([a-z]+ [a-z]+)$/.exec(ask)?.[1];
  const part=/\b(?:when|while|during|before|after|the day) (.+)$/.exec(ask)?.[1];
  const later=part ? keys(part).filter(w=>w.length>=4) : [];
  const details=keys(ask).filter(w=>w.length>=4 && w!==match[2] && w!==time);
  if (!details.length) return;
  // An indirect clue to an outcome needs independent corroboration.
  const outcome=match[1]==="what" || /^who (?:went|came|wound) (?:up|in|on|under|over|out)\b/.test(ask);
  return (passage:string)=>{
    const words=eventWords(passage),line=" "+passage+" ";
    if (location && !line.includes(" "+location+" ")) return false;
    if (recipient && !line.includes(" "+match[2]+" "+recipient+" ")) return false;
    if (later.length && !later.some(w=>words.has(eventWord(w)))) return false;
    if (time && pastAction.test(time) && !words.has(eventWord(time))) return false;
    const support=new Set(details.map(eventWord).filter(w=>words.has(w)));
    return support.size>0 && (line.includes(" "+match[2]+" ") || outcome && support.size>=2);
  };
}
const link=/\b(?:why (?:do you think|does|would|could|might)|what (?:could|might|would) (?:explain|be behind)|remind(?:s|ed)? me of|connection (?:to|with|between)|like losing)\b/;
const reference=/\b(?:this|that|it|those|she|he|him|her|they|them|else|instead|these|their|there|then|back|too|whose)\b/;
const quote=/["“‘']([\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+){0,5})["”’']/gu;
// A brief reminder points back to a single account, never to a person by
// name alone. Require both halves to be present in the narrator's own
// words, even if the prior turn came from the assistant.
function priorExchange(ask:string, recent:readonly string[]=[]) {
  if (!recent.length || !/\b(?:him|her|them|you)\b/.test(ask)) return;
  const context=recent.slice(-2).map(s=>s.length>600 ? [] : [...directStatements(s)]);
  if (context.some(lines=>!lines.length)) return;
  const before=context.flat().filter(s=>!/^(?:i'm listening|i see|go on|tell me more|okay|yes)$/.test(s));
  if (before.length!==1 || /\bor\b|…/.test(before[0])) return;
  const recalled=/^(?:do you |i )?remember when ((?:i|we)(?: [\p{L}\p{N}]+){4,10})$/u.exec(before[0])?.[1];
  const response=/\bwhat (?:(?:could|did) )?(i|we) ([\p{L}]+) (him|her|them)\b/u.exec(ask);
  if (recalled && response && recalled.split(" ").includes(response[2])) {
    const [,actor,action,person]=response;
    const details=keys(ask.slice(response.index+response[0].length)).map(eventWord);
    const phrase=(s:string)=>(" "+s+" ").replaceAll(" our "," the ");
    const role=new RegExp("\\b"+actor+" (?:(?:could|can|did) )?"+action+" "+person+"\\b","u");
    return {terms:keys(recalled),matches:(lines:string[])=>lines.some(s=>phrase(s).includes(phrase(recalled))) &&
      lines.some(s=>{
        if (!role.test(s)) return false;
        const terms=eventWords(s);
        return details.every(w=>terms.has(w));
      })};
  }
  const topic=/\bi (?:was telling|told) you about ([\p{L}\p{N}]+(?: [\p{L}\p{N}]+){0,4})$/u.exec(before[0])?.[1];
  if (topic && keys(topic).length && /\b(?:what you did|what did you do|how (?:did you respond|you responded))(?: that(?: [\p{L}]+){1,5})?$/u.test(ask)) {
    const telling=new RegExp("\\bi (?:was telling|told) you about "+topic+"(?![\\p{L}\\p{N}'-])","u");
    const reply=/\byou (?:\w+ed|gave|sent|brought|wrote|told|read|made) me\b/;
    return {terms:keys(topic),matches:(lines:string[])=>lines.some((line,i)=>{
      const start=line.search(telling);
      return start>=0 && (reply.test(line.slice(start)) || reply.test(lines[i+1]??""));
    })};
  }
}
// A contrast between two short expressions can identify a story whose
// reported speech was masked in the search terms. Keep both expressions
// inside that one story, with the narrator's surrounding words.
function quotedContrast(text:string, masked:string) {
  if (!/\b(?:between … and …|from … to …)/.test(masked)) return;
  const pair=[...text.matchAll(quote)].map(m=>normalize(m[1]));
  if (pair.length!==2 || pair[0]===pair[1] || pair.some(s=>!/^[\p{L}\p{N} -]{2,50}$/u.test(s))) return;
  const markers=pair.map(s=>new RegExp("(?:^|[^\\p{L}\\p{N}])"+s+"(?![\\p{L}\\p{N}])","u"));
  return {terms:pair.flatMap(s=>s.split(/[ -]/)), matches:(passage:string)=>{
    const spans=[...normalize(passage).matchAll(/(?:^|[^\p{L}\p{N}])['"“](.+?)['"”](?![\p{L}\p{N}])/gu)].map(m=>m[1]);
    return spans.some((s,i)=>markers[0].test(s) && spans.some((t,j)=>i!==j && markers[1].test(t)));
  }};
}

// An ordinal binds to one person's particular event. Scattered words in
// adjacent sentences ("my first trip ... her second concert") cannot be
// recombined into an account of "my first concert".
function numberedEvent(question:string) {
  // "Once" can be part of a title. Only split off a complete
  // preceding event on a direct request for the method.
  if (question.includes(" once ")) question=methodQuestion(question)?.object??question;
  const parts=question.match(/[\p{L}\p{N}]+(?:'s)?|[,—…]/gu)??[];
  const rank=parts.findIndex((term,i)=>i>0 && sequence.test(term) &&
    /^(?:my|our|their|your|his|her|its|[\p{L}\p{N}]+'s)$/u.test(parts[i-1]));
  if (rank<1) return;
  let end=rank+1;
  while (end<parts.length && !/^(?:[,—…]|at|for|after|when|before|in|from|to|on|about|with|and|of|or|but|was|is|has|had|did|do|tell|say|by|that|because|during|while|then|again|if|which|who|meant|mean|feel|felt|seem|like|matter|went|go)$/.test(parts[end])) end++;
  return {owner:parts[rank-1],phrase:parts.slice(rank-1,end).join(" ")};
}

// Only use a short prior exchange to help resolve a reference. It never
// supplies an account, name for attribution, answer or new historical fact.
export function accountQuery(at:CompanionRead, turn:Turn, stanceContext=false,clause?:PersonalQuestion) {
  const text=at.query;
  if (!at.details || at.guest || at.handoff || at.verification || text.length>600 ||
      ["control","parting","distress","listen"].includes(turn.intent) ||
      ["task","listen"].includes(at.preference?.style ?? "")) return;
  const reminder=at.moment || stanceContext || at.namedRelative ? undefined : actionReminder(text,at.agent);
  const decimal=decimalInquiry(text);
  if (decimal===null || decimal && !text.endsWith("?")) return;
  // “Was the name” can introduce a linguistic example. In a single
  // personal transfer question the requested name is the recipient's.
  // Use the same reading as "what's the name" only for this lookup.
  const whole=at.passageInquiry && !stanceContext && !clause && text.endsWith("?") ? normalizeVoice(text).slice(0,-1) : "";
  const frame=whole ? framedTransfer(whole) : undefined;
  const name=whole && /^what (?:is|was) the name of /i.test(text) &&
    (frame?.named || indirectTransfer(whole)?.requires==="name");
  const prompt=decimal?.text ?? (name ? text.replace(/^what (?:is|was) /i,"What's ") : undefined);
  let original=reminder?.inquiry ?? personalInquiry(prompt??text,at.recent,at.agent,stanceContext);
  if (!original) return;
  if (prompt) {
    // Require the whole, direct question to survive the ordinary
    // speaker and privacy checks. Restore the exact wording before lookup.
    if (original.ask!==normalizeVoice(prompt).slice(0,-1) || original.ask!==original.full ||
        original.primary!==original.ask || original.setup) return;
    const ask=normalizeVoice(text).slice(0,-1);
    original={...original,ask,primary:ask,full:ask};
  }
  if (!clause && !stanceContext && !reminder && !original.context && original.setup &&
      original.primary===original.ask && original.ask===transferReminder(normalizeVoice(text).replace(/\?$/,"")))
    original={...original,full:original.primary,setup:""};
  const remedy=repairQuestion(original.ask,at.agent,at.recent,text);
  const subject=!reminder && !stanceContext && !clause && !at.moment && !at.namedRelative && remedy===undefined &&
    original.ask===original.full && original.full===original.primary && !original.context && incidentSubject(original.ask,at.validAt);
  const words=subject && new Set(subject.split(/[^\p{L}\p{M}]+/u));
  const inquiry=subject && words && keys(subject).length
    ? {...original,full:subject,primary:subject,ask:subject,names:new Set([...original.names].filter(w=>words.has(w)))}
    : original;
  if (reminder===null && !remedy) return;
  // A direct request for old and new times needs a witnessed transition.
  // An anecdote sharing the activity cannot fill a missing side.
  const schedule=scheduleQuestion(inquiry);
  if (schedule===null || schedule && (schedule.period!=="current" || at.factSubjects?.length)) return;
  const direct=/^can we (?:switch|go back|return) to /.test(inquiry.ask) ? inquiry.primary : inquiry.ask;
  if (!stanceContext && !at.moment && newAdvice(direct)) return;
  const sought=soughtObject(direct);
  if (sought && /^where (?:do|can|should) (?:i|we)\b/.test(direct) &&
      !/\b(?:and|or|why|before|after|used to|earlier|previously)\b/.test(direct) &&
      at.locationFacts?.some(line=>eventWords(normalize(line)).has(sought))) return;
  const target=/\b(?:tell you|remember|recall|say) about (?:a |an |the )?(.+)$/.exec(direct)?.[1];
  if (target && at.factSubjects?.some(name=>normalize(name).replace(/^(?:a|an|the) /,"")===target)) return;
  if (specificAnswer.test(direct)) return;
  const association=link.test(direct) || connective.test(direct);
  const meaning=/\b(?:what .{1,84} means?|meaning of|still (?:know|remember))\b/.test(direct);
  const interprets=/\b(?:what could i (?:hear|see|smell|taste|feel) when|why (?:can't|couldn't|do) i (?:keep|seem to|still))\b/.test(direct) ||
    inquiry.pointing && /\b(?:why|accurate|overselling|believe|how come|remind|the time|the way|the part|what got in the way)\b/.test(direct);
  // A simple past “who borrowed it from me?” has no auxiliary verb.
  // Require a complete object in this turn before opening the lookup.
  const borrower=/^(?:(?:do|can|could) you (?:remember|recall) )?who(?:'d| had)? borrowed (.+) from (?:me|us)$/.exec(direct);
  const loan=borrower && !clause && !inquiry.context && inquiry.primary===direct &&
    (inquiry.setup ? inquiry.full===inquiry.setup+" "+direct && indirectTransfer(normalizeVoice(text).replace(/\?$/,""))?.verb==="lend" :
      inquiry.full===direct && !!requestedEventDetail(direct));
  if (!loan && borrower && /^(?:it|them)$/.test(borrower[1])) return;
  // A handoff can be reported from either participant's point of
  // view. Require a complete question and the full transfer check.
  const transfer=!clause && !inquiry.context && inquiry.full===direct && inquiry.primary===direct
    ? indirectTransfer(direct) : undefined;
  const transaction=!clause && !inquiry.context && inquiry.full===direct && inquiry.primary===direct &&
    /^who (?:bought|received) /.test(direct) && requestedEventDetail(direct)?.transaction;
  // A question about a borrower need not contain "did". The same
  // check must cover every word of the direct question, including a
  // place introduced by a separate reminder in this turn.
  const handoff=frame && !inquiry.context && !reminder && !at.moment && !at.namedRelative &&
    inquiry.full===whole.replace(/[.?] /g," ") && requestedEventDetail(whole);
  const recipient=handoff && handoff.singleRecipient ? handoff : undefined;
  const request=recipient || transaction || transfer?.requires || direct.startsWith("who received ") && transfer?.followup;
  const implicit=!at.moment && !association && !loan && !request && !sensoryQuestion.test(direct) && !asksForPast.test(direct) && !meaning && !inquiry.past && !interprets && !sought && !stanceContext;
  // A paired transfer checks the whole verb, object and recipient in
  // one sentence. The ordinary short action check assumes "gave me"
  // order and would hide a competing "gave my parcel to me" account.
  const action=clause?.recipient || recipient || transaction==="delivery" ? undefined : actionQuestion(direct,implicit);
  if (implicit && !clause?.recipient && !action && !reminder && remedy===undefined &&
      !(direct.startsWith("can you jog my memory about ") && purchase(direct))) return;
  // A short named quotation can be the object of a request to recall its
  // meaning. A quoted question by itself is never a request.
  const contrast=quotedContrast(text,inquiry.full);
  const coined=/\b(i|we) coined …/.exec(direct)?.[1];
  const labels=!contrast && (coined || /\b(?:means?|word|name|phrase|title|called|named)\b/.test(direct))
    ? [...text.matchAll(quote)].map(m=>m[1]).join(" ") : "";
  // A common phrase does not identify a participant in another person's
  // story. Require a complete phrase and a personal or temporal framing.
  if (labels && /\b(?:what … means?|meaning of …) (?:(?:to|for) (?!(?:me|us)\b)|in (?!\d+ (?:days?|months?|weeks?|years?)\b)|according to |as used )/.test(direct)) return;
  if (labels && !/^[\p{L}\p{M}\p{N} -]+$/u.test(normalize(labels))) return;
  const exactLabel=labels ? new RegExp("(?:^|[^\\p{L}\\p{M}\\p{N}])"+normalize(labels)+"(?![\\p{L}\\p{M}\\p{N}])","u") : undefined;
  const active=reminder?.terms ?? keys(direct+" "+labels);
  const amends=repair.test(direct);
  const location=/\b(?:in|at|on|inside|outside) (?:the |my |our )?([\p{L}\p{N}]+)(?:$| (?:during|when|where|while|that|before|after)\b)/u.exec(direct)?.[1];
  const bridge=!active.length || association || /\b(?:exactly|else|instead|back then|that night|that day|whose|of ours)\b/.test(direct);
  const previous=!at.moment && bridge && reference.test(direct)
    ? keys((at.recent??[]).flatMap(t=>t.length>600 ? [] : [...directStatements(t)]).join(" ")) : [];
  const exchange=!stanceContext && !at.moment && !labels && !contrast
    ? priorExchange(direct,at.recent) : undefined;
  const all=[...new Set([...(contrast?.terms??[]),...active,...previous,...(amends ? mending : []),
    ...keys(inquiry.setup),...keys(inquiry.context),...(exchange?.terms??[])])].slice(0,32);
  if (!all.some(s=>!sequence.test(s))) return;
  if (!active.length && /\bor (?:maybe )?\b/.test(inquiry.context)) return;
  // The first thing I bought in a city can identify my first purchase
  // there. Require the complete transaction check for that question.
  const sale=!clause && !stanceContext && !inquiry.context && inquiry.full===direct && inquiry.primary===direct &&
    ordinalPurchase(direct);
  const numbered=sale ? undefined : numberedEvent(direct)??(/\b(?:it|that|there|we|me)\b/.test(direct)?numberedEvent(inquiry.setup):undefined);
  const witness=/\b(?:i (?:watched|saw)|did i watch|about watching|remember (?:me )?watching)\b/.test(direct);
  // "I fixed ... on Ali's second car" describes my own action. A
  // first-person repair still has to match the entire numbered item.
  if (numbered && !/^(?:my|our)$/.test(numbered.owner) && !witness && !remedy?.firstPerson) return;
  // “Remember who borrowed …” asks for the other party to the
  // loan. The owner may have described it using “lent” throughout.
  const named=loan || request ? undefined : /\b(?:remember|recall|tell you|mention|shared|(?:do|did|done) (?:with|about)|(?:said|say|told you) about) (?:about |from )?(?:(?:the |that )?story of )?((?:[\p{L}\p{N}'-]+ ){0,30}[\p{L}\p{N}]+)$/u.exec(direct)?.[1]?.split(/\band (?:where|how|what|why|who)\b/)[0];
  if (named && /^(?:her|his|their|your|yours|its)\b/.test(named)) return;
  const possessive=/\b(?:my|our) ((?:[\p{L}\p{N}]+ ){0,6}[\p{L}\p{N}]+)\b/u.exec(direct)?.[1]
    ?.split(/ (?:at|for|after|when|before|in|from|to|on|about|with|and|or|but|was|is|has|had|did|do|tell|say) /,1)[0];
  const descriptive=named && /^(?:what |who |where |which |(?:the )?(?:sound|thought|feeling) .{1,68} when )/.test(named);
  const strict=!!(reminder || at.moment || numbered || labels || contrast || (named && keys(named).length));
  if (!numbered && /\b(?:first|second|third|last) (?:person|man|woman|time|day)\b/.test(direct) && !descriptive) return;
  const followup=!strict && (connective.test(direct) || /\bwhat did [\p{L}'-]+ do(?:$| that| and| in that story)\b/u.test(direct) ||
    inquiry.pointing && /\b(?:i|we) (?:remember|recall)\b/.test(inquiry.setup));
  // A location question about a person doing something can accompany
  // a question about the episode. "Where were we walking" does not ask
  // for a missing object called "walking". Bind the second part separately
  // only when the participant is independently identified.
  const compound=/^where (?:was|were) ([\p{L}]+) (?:still )?[\p{L}]+ing(?: when (?:i|we) (?:was|were) [\p{L}]+ing)?, and ((?:what|how|who|which)\b.+)$/u.exec(direct);
  const participant=compound && (exchange && /^(?:i|we)$/.test(compound[1]) ||
    inquiry.names.has(compound[1]) && at.factSubjects?.some(s=>normalize(s)===compound[1]));
  // Bind the amount as a complete price in the purchase check, never
  // as two independent counts. Retain the other event constraints.
  const binding=decimal ? direct.replace(/\d+\.\d+/,"") : compound && participant ? compound[2] : direct;
  return {inquiry,original,remedy,reminder,decimal,action,recipient,strict,association,all,active,previous,labels,contrast,exactLabel,amends,location,named,possessive,numbered,descriptive,exchange,coined,
    matches:eventBinding(binding,inquiry.names,at.namedRelative?.phrase,followup ? inquiry.setup || inquiry.context : "")};
}

const weight=(term:string)=>sequence.test(term) ? 0.35 : term.length>=5 ? 1.2 : 1;

// These spelling variants can only reinforce another literal clue.
// For a short verb, consult the existing equivalents of its past
// tense. Never use the bare stem to equate e.g. "care" and "car".
function variant(word:string) {
  const stem=rootWord(word);
  if (/^[a-z]{3}e$/.test(word) && eventWord(word+"d")!==rootWord(word+"d")) return eventWord(word+"d");
  if (/^[a-z]{3,}(?:en|ti)[cs]$/.test(stem)) return stem.slice(0,-1)+(stem.endsWith("s")?"c":"s");
  if (/^[a-z]{4,}i[sz]$/.test(stem)) return stem.slice(0,-1)+(stem.endsWith("s")?"z":"s");
}

// Resolve explicit actions before ranking. Handing something out is
// different from handing it back, even if all of the names agree.
function incidentAction(ask:string,names:Set<string>) {
  const back=/\b(?:(?:i|we) (?:gave|handed|sent|brought|took)|(?:before|after|when|while) (?:giving|handing|sending|bringing|taking)) (?:[\p{L}'-]+ ){0,3}back\b/u.test(ask);
  const order=/\b(before|after) ([\p{L}]{3,}ing)$/u.exec(ask);
  const object=/^whose ([\p{L}]+ing) did\b/u.exec(ask)?.[1];
  const relative=relativeActivity(ask,names).map(eventWord);
  // “Picked up for cash” can be reported as “bought” followed by
  // the cash payment. The purchase check still requires both.
  if (relative.includes(eventWord("picked")) && /\b(?:i|we) picked up for cash\b/.test(ask) && purchase(ask))
    relative.push(eventWord("bought"));
  if (!back && !order && !object && !relative.length) return;
  return (line:string,terms:Set<string>)=>{
    if (back && !/\b(?:i|we) (?:(?:had|also|just|finally) )?(?:returned\b|(?:gave|handed|sent|brought|took) (?:[\p{L}'-]+ ){0,4}back\b)/u.test(line)) return false;
    if (order && ![...line.matchAll(/\b(before|after) (?:(?:i|we) )?([\p{L}]+)\b/gu)]
        .some(m=>m[1]===order[1] && eventWord(m[2])===eventWord(order[2]))) return false;
    if (object && !line.match(/[\p{L}]+/gu)?.includes(object)) return false;
    return !relative.length || relative.some(word=>terms.has(word));
  };
}

function reviewFollowup(memory:Memory,actor:Actor,at:CompanionRead,turn:Turn,planned=false):Recollection[] {
  if (!at.directFollowup || at.review?.proposal || at.review && at.review.query!==at.query || at.recent?.length ||
      at.preference || at.factSubjects?.length || at.moment || at.namedRelative || at.familyEvent ||
      at.reported!==undefined || turn.intent!=="ordinary" || turn.direct) return [];
  const plan=passageFollowup(at.query,at.agent,at.validAt,keys,relation);
  // A recognized direct question may already have an explicit veto
  // from the ordinary path. Only resolve a missing personal reference.
  if (!plan || !planned && personalInquiry(at.query,[],at.agent) ||
      repairQuestion(plan.inquiry.ask,at.agent,at.recent,at.query)!==undefined) return [];
  const candidates=personalAccounts(memory,actor,at,plan.anchor.split(" "),"complete");
  const matches=candidates.flatMap(row=>{
    const lines=[...directStatements(row.passage,true,true)];
    return (!plan.timing || plan.timing(lines,row.source.occurred_at,row.passage)) && plan.matches(lines,row.passage) ? [{row,lines}] : [];
  });
  if (matches.length!==1) return [];
  const [{row,lines}]=matches;
  const {source,passage}=row;
  const direct=[lines.join(" ")];
  if (/^[\p{L}\p{M}\p{N} .,!-]+$/u.test(passage) && normalize(passage).replace(/[.!]+/g,"")===direct[0] &&
      plan.literal(lines)) return [{source,passage,via:"association"}];
  if (!at.review) return [];
  return reviewAccount(at.review,[],plan.inquiry,[row],direct,()=>false,true,plan.timing);
}

function focusedQuestion(at:CompanionRead,turn:Turn) {
  if (!at.review || at.review.proposal || at.preference || at.factSubjects?.length || at.moment || at.namedRelative ||
      at.reported!==undefined || turn.intent!=="ordinary" || turn.direct || !at.query.endsWith("?")) return;
  const iq=personalInquiry(at.query,at.recent,at.agent);
  if (!iq || iq.setup || iq.context || iq.ask!==iq.primary || newAdvice(iq.ask)) return;
  if (!/\b(?:i|we|my|our|me|us|dad|mom|mum|mine|ours)\b/.test(iq.ask) ||
      !/\b(?:who|how|when|why|what|where|whose|which)\b/.test(iq.ask) ||
      /\b(?:should|could you|you|now|will|today|tomorrow|future|want to|imagine|suppose|if|phone number|cause of death|address|birth|price of)\b/.test(iq.ask)) return;
  const search=keys(iq.ask);
  if (search.length<2) return;
  // In “what could I see ...” could can describe a past perception.
  // Keep open-ended requests for ideas or instructions out of the lookup.
  if (!iq.past && !/\b(?:didn't|hadn't|couldn't|wasn't|weren't)\b/.test(iq.ask) && !/\bcould (?:i|we) (?:still |even )?(?:see|hear|tell|make out|feel|smell|taste)\b/.test(iq.ask) &&
      !iq.ask.split(/[^\p{L}]+/u).some(w=>pastAction.test(w) || /^(?:drew|got|began|slept|saw|swam|found|won|tore|cut|hit|ate|wore|threw|chose|rode|stuck|bent|lent|flew|swept|paid|wove|drove|grew)$/.test(w))) return;
  return {iq,search};
}

export function recallAccounts(memory:Memory, actor:Actor, at:CompanionRead, turn:Turn, views:Position[]=[]):Recollection[] {
  const wholeReports=at.wholeReports ?? new WeakSet<Citation>();
  const accounts=selectAccounts(memory,actor,{...at,wholeReports},turn,views);
  // Do not assemble an outcome for a named item from separate
  // reports that each mention just one of its attributes.
  if (at.viewQuestion && at.query===at.pairedQuestion && accounts.length) {
    if (accounts.some(r=>!pairedReport(at.query,r.passage,at.viewQuestion?.compareReasons))) return [];
    const question=normalize(at.query).replace(/\?$/,"");
    const item=/^how did (?:my|our|the) (.+) turn out$/.exec(question)?.[1] ??
      /^what happened (?:with|to) (?:my|our|the) (.+)$/.exec(question)?.[1];
    if (item && /^(?:[\p{L}-]+ ){1,3}[\p{L}-]+$/u.test(item) &&
        accounts.some(r=>![...directStatements(r.passage,true,true)].some(s=>
          (" "+s.replace(/[^\p{L}\p{M}-]+/gu," ")+" ").includes(" "+item+" ")))) return [];
  }
  const timing=accounts.length && !accounts.every(r=>r.question) && at.query.split("?").filter(s=>s.trim()).length<=1
    ? datedIncident(normalize(at.query).trim(),at.validAt) : undefined;
  for (const row of accounts) {
    const dated=(text:string)=>!timing || timing([...directStatements(text,true,true)],row.source.occurred_at,text);
    if (!dated(row.passage)) return [];
    if (!passageRelevant(at.query,row.passage,!!at.passageInquiry)) return [];
    const excerpt=accountExcerpt(at.query,row.passage);
    if (excerpt===null) return [];
    if (Array.isArray(excerpt)) {
      const statement=excerpt.join(" ");
      if (!wholeReports.has(row.source) || accounts.length!==1 || row.question || row.matched_by ||
          !["event","association"].includes(row.via) || at.recent?.length || at.pairedQuestion || at.viewQuestion ||
          turn.intent!=="ordinary" || turn.direct || views.length || !passageRelevant(at.query,statement)) return [];
      if (!dated(statement)) return [];
      return [{source:row.source,passage:excerpt[0],continuation:excerpt[1],via:"excerpt"}];
    }
  }
  return accounts;
}

// A denial can occur between identical reports. Resolve it first,
// then require a single description of the item at this occasion.
function itemAccounts(memory:Memory,actor:Actor,at:CompanionRead,item:NonNullable<ReturnType<typeof followupObject>>) {
  const rows=personalAccounts(memory,actor,at,item.terms,"sequence");
  const reports=rows.flatMap(row=>{
    if (!at.wholeReports?.has(row.source)) return [];
    const lines=[...directStatements(row.passage,true,true)];
    if (!lines.length || !completeReport(lines,row.passage)) return [];
    const last=lines.at(-1)!;
    const retract=disavowed.test(last) || /^(?:that never happened|i take that back)$/.test(last);
    const report=item.report(retract ? lines.slice(0,-1) : lines);
    if (!report || retract && report.denied) return [];
    return [{row,verb:report.verb,denied:report.denied || retract,at:row.source.occurred_at}];
  });
  // Denying the trip also removes its outcome. Denying an unrelated
  // action, such as selling an item that was repaired, does not.
  const same=(a:string,b:string)=>{
    const [base,...left]=a.split(" "),[past,...right]=b.split(" ");
    return a===b || left.join(" ")===right.join(" ") && completed(base,past);
  };
  const matches=reports.filter(r=>!r.denied && !reports.some(d=>d.denied && d.at>=r.at &&
    (same(d.verb,item.trip) || same(d.verb,r.verb))));
  if (!matches.length || matches.some(r=>r.row.passage!==matches[0].row.passage)) return [];
  return [matches[0].row];
}

function clauseAccounts(memory:Memory,actor:Actor,at:CompanionRead,clause:PersonalQuestion) {
  const denies=clause.denies;
  if (!denies) return personalAccounts(memory,actor,at,clause.terms,"statement");
  // Repeated denials and repeated reports must survive until the
  // chronology check. An identical statement made later can restore
  // the answer. A tie cannot establish which statement came last.
  const rows=personalAccounts(memory,actor,at,clause.terms,"chronological");
  const reports=rows.map(row=>({row,lines:[...directStatements(row.passage,true,true)]}));
  const withdrawals=reports.flatMap(({row,lines})=>lines.flatMap(line=>{
    const rejects=denies(line);
    return rejects ? [{at:row.source.occurred_at,rejects,independent:at.wholeReports?.has(row.source)}] : [];
  }));
  // A dependent denial can block disclosure, never settle a dispute
  // by removing one of the accounts that would answer this clause.
  if (reports.some(({row,lines})=>lines.some(line=>clause.supports(line,row.passage)) &&
      withdrawals.some(w=>!w.independent && row.source.occurred_at<=w.at && lines.some(w.rejects)) &&
      !withdrawals.some(w=>w.independent && row.source.occurred_at<=w.at && lines.some(w.rejects)))) return [];
  const seen=new Set<string>();
  return reports.flatMap(({row,lines})=>{
    if (seen.has(row.passage) || withdrawals.some(w=>row.source.occurred_at<=w.at && lines.some(w.rejects))) return [];
    seen.add(row.passage);
    return [row];
  });
}

function sceneReview(memory:Memory,actor:Actor,at:CompanionRead,turn:Turn,current:Recollection[],pages?:ReturnType<typeof personalAccounts>,scene=sceneQuestion(at)) {
  if (!at.review || current.length>1 || turn.intent!=="ordinary" || turn.direct) return current;
  if (!scene) return current;
  const {inquiry,search,eligible}=scene;
  if (scheduleQuestion(inquiry)!==undefined || actionReminder(at.query,at.agent)===null || repairQuestion(inquiry.full,at.agent,[],at.query)!==undefined) return current;
  const pool=pages??personalAccounts(memory,actor,at,search,"related");
  const available=pool.filter(row=>eligible(row.passage,row.source.occurred_at));
  if (!available.length || current.some(c=>!available.some(r=>r.source.memory_id===c.source.memory_id))) return current;
  const direct=available.map(row=>[...directStatements(row.passage,true,true)].join(" "));
  return reviewAccount(at.review,current,inquiry,available,direct,()=>false,true,incidentTime(inquiry.ask,at.validAt),true);
}

// Only select a question that can prove the requested detail. A
// related account or a local comparison cannot fill an unsupported slot.
function eventSelector(query:string) {
  const ask=normalizeVoice(query).slice(0,-1);
  if (participantInquiry(query) || spokenAt(query) || methodQuestion(ask) || feelingQuestion(ask) || actionReasonQuestion(ask)) return "event";
  const detail=directDetail(query,false);
  if (detail?.kind==="measure" || detail?.kind==="quantity") return "quantity";
}

// Both sentences must survive the whole message's speech and privacy
// checks. Quantity questions bypass ordinary event search. Allow only
// the recognized amount phrase through that specific exclusion.
const amount=/\bhow (?:many|much|long|far) /i;
function pairedAccounts(memory:Memory,actor:Actor,at:CompanionRead,turn:Turn,plan:ReturnType<typeof accountQuery>):Recollection[]|undefined {
  const standalone=(at.passageInquiry || at.historicalInquiry) && !turn.direct && !at.pairedQuestion &&
    !at.familyEvent && !at.recent?.length;
  const inquiry=plan?.inquiry ?? (standalone && at.passageInquiry && amount.test(at.query) && personalInquiry(at.query,[],at.agent));
  if (!inquiry || inquiry.setup || inquiry.context) return;
  const parts=separateQuestions(at.query.trim(),inquiry.full,productCategory,standalone ? eventSelector : undefined);
  if (!parts) return;
  const specialized=parts.some(p=>"kind" in p);
  // When both questions explicitly ask for an amount, each numeric
  // selector can independently prove a complete measured sentence.
  // Its incidental second sentence stays out of both answer slots.
  const amounts=parts.every(p=>"kind" in p && p.kind==="quantity");
  if (!specialized && plan?.numbered) return;
  if (!plan && !parts.some(p=>"kind" in p && p.kind==="quantity")) return;
  if (specialized && parts.some(p=>{
    const ask=normalizeVoice(p.query);
    return specificAnswer.test("kind" in p && p.kind==="quantity" ? ask.replace(amount,"") : ask);
  })) return [];
  const originals=new Map<string,string>();
  const matches=parts.flatMap((p,i):Recollection[]=>{
    const scoped={...at,query:p.query,recent:[],embedding:undefined,review:undefined,directFollowup:false};
    const hits="kind" in p && p.kind==="quantity" ? directReport(memory,actor,scoped,false)
      : selectAccounts(memory,actor,scoped,turn,[],"kind" in p ? "event" : p,originals);
    if (hits?.length!==1) return [];
    const [hit]=hits;
    // Check disclosure for this question alone. A word in the other
    // question cannot be permission to include a private aside.
    const excerpt=hit.via==="excerpt" && !hit.continuation && (amounts || participantInquiry(p.query));
    if (specialized && (hit.via!=="event" && !excerpt ||
        !at.wholeReports?.has(hit.source) ||
        !passageRelevant(p.query,hit.passage,!!at.passageInquiry) || !pairedDetailReport(p.query,hit.passage) ||
        accountExcerpt(p.query,hit.passage)!==hit.passage)) return [];
    return [{...hit,question:i===0 ? 1 : 2}];
  });
  if (!specialized && matches.length<2 && !plan?.strict && !turn.direct) {
    const expanded=passageAnswer(memory,actor,at,matches,true);
    if (expanded) return expanded;
  }
  if (matches.length<2 || matches[0].source.memory_id!==matches[1].source.memory_id) return matches;
  const {source,passage}=matches[0];
  if (matches.some(r=>r.via==="excerpt")) {
    // Both questions independently proved one participant. Show the
    // whole source once only when they cover exactly its two sentences.
    const original=originals.get(source.memory_id);
    const lines=original?.split(/(?<=[.!])\s+/);
    if (!original || lines?.length!==2 || lines[0]===lines[1] ||
        !lines.every(s=>matches.some(r=>r.via==="excerpt" && r.passage===s))) return [];
    return [{source,passage:original,via:"event"}];
  }
  return [{source,passage,via:"event" as const}];
}

function selectAccounts(memory:Memory,actor:Actor,at:CompanionRead,turn:Turn,
    views:Position[],part?:PersonalQuestion|"event",originals?:Map<string,string>):Recollection[] {
  const clause=part==="event" ? undefined : part;
  const paired=at.viewQuestion?.compareReasons && at.pairedQuestion===at.query ? at.viewQuestion : undefined;
  const personal=at.viewQuestion || at.pairedQuestion || part || at.reported!==undefined
    ? undefined : personalReasonQuestion(at.query,at.agent);
  if (personal!==undefined && (!personal || !at.passageInquiry ||
      views.length || turn.intent!=="ordinary" || turn.direct || turn.cues.length)) return [];
  const topic=paired?.topic ?? personal?.topic;
  if (topic) {
    // Missing motives cannot be filled by a nearby story or a reader.
    // Count denials and competing statements before checking direction.
    const reasons=personalAccounts(memory,actor,at,keys(topic),personal ? "choice" : "sequence",
      passage=>describesChoice(passage,topic));
    if (reasons.length!==1 || !speakerReason(reasons[0].passage,topic,paired?.side)) return [];
    const [{source,passage}]=reasons;
    if (paired && !at.wholeReports?.has(source)) return [];
    if (personal?.matches && !personal.matches(passage,source.revision)) return [];
    return [{source,passage,via:"event"}];
  }
  if (personal?.scene) at={...at,choiceIncident:personal.scene};
  // The same incident can be a separate question or one half of a
  // retrospective invitation. Both need a unique, whole account.
  if (at.viewQuestion && at.pairedQuestion===at.query &&
      (at.viewQuestion.recalled || pairedIncident(normalizeVoice(at.query).replace(/[.?]$/,""))))
    return recalledAccount(memory,actor,at);
  const report=at.reported;
  if (report!==undefined) {
    if (!report || views.length || at.preference || turn.intent!=="ordinary") return [];
    const rows=personalAccounts(memory,actor,at,report.terms,report.via ? "direct" : "lexical")
      .filter(row=>report.matches(row.passage));
    if (rows.length!==1) return [];
    return [{source:rows[0].source,passage:rows[0].passage,via:report.via??"event"}];
  }
  const stanceContext=views.length===1 && !views[0].disputed && turn.intent==="opinion" &&
    !at.moment && !!at.details && invitesView(at.query);
  const saying=!clause && !at.pairedQuestion && spokenAt(at.query);
  if (saying) {
    if (!at.passageInquiry || at.recent?.length || views.length || turn.direct || turn.intent!=="ordinary" ||
        at.factSubjects?.length || at.preference || at.familyEvent || at.namedRelative || at.moment) return [];
    const inquiry=personalInquiry(at.query,[],at.agent);
    if (!inquiry || inquiry.full!==normalizeVoice(at.query).slice(0,-1) || inquiry.full!==inquiry.ask) return [];
    const row=saying.select(personalAccounts(memory,actor,at,saying.terms,"sequence"),r=>!!at.wholeReports?.has(r.source));
    return row && at.wholeReports?.has(row.source) ? [{source:row.source,passage:row.passage,via:"event"}] : [];
  }
  // An invitation to identify somebody must survive as a complete
  // personal question. A missing name or competing statement cannot
  // be resolved by a reader score, a second speaker or a partial cue.
  const person=!clause && !at.pairedQuestion && participantInquiry(at.query);
  if (person) {
    if (!(at.passageInquiry || at.directInquiry || at.historicalInquiry) || views.length || turn.direct || turn.intent!=="ordinary" ||
        at.factSubjects?.length || at.preference || at.familyEvent || at.namedRelative || at.moment) return [];
    const inquiry=personalInquiry(at.query,at.recent,at.agent);
    if (!inquiry || inquiry.context || inquiry.full!==person.ask || inquiry.primary!==person.ask || inquiry.ask!==person.ask) return [];
    const row=person.select(personalAccounts(memory,actor,at,person.terms,"literal"),r=>!!at.wholeReports?.has(r.source));
    if (!row || !at.wholeReports?.has(row.source)) return [];
    const excerpt=person.excerpt(row.passage);
    if (excerpt) originals?.set(row.source.memory_id,row.passage);
    return [{source:row.source,passage:excerpt??row.passage,via:excerpt?"excerpt":"event"}];
  }
  const plan=accountQuery(at,turn,stanceContext,clause);
  if (plan && at.familyEvent && !part && !views.length && turn.intent==="ordinary" &&
      !turn.direct && !at.preference && !at.moment && !at.namedRelative && !at.factSubjects?.length) {
    const account=familyAccount(memory,actor,at,at.familyEvent);
    return account ? [account] : [];
  }
  if (!views.length && !part && turn.intent==="ordinary" && !turn.direct) {
    const report=learningGoal(memory,actor,at) ?? outcomeAccount(memory,actor,at) ?? directReport(memory,actor,at,!plan);
    if (report) return report;
  }
  if (!part && !views.length && !at.moment && !at.preference && !at.namedRelative &&
      turn.intent==="ordinary" && !at.factSubjects?.length && plan?.remedy===undefined) {
    const questions=(!turn.direct ? comparedEvents(memory,actor,at) : undefined) ?? pairedAccounts(memory,actor,at,turn,plan);
    if (questions) return questions;
  }
  // Failure to establish two independent questions (e.g. an unresolved
  // pronoun, thread-only scope or a speech boundary) is not permission
  // to retrieve an unrestricted story or offer it to the reader.
  if (!part) {
    const pieces=questionParts(at.query.trim());
    if (pieces.length>1 && pieces.some(s=>participantInquiry(s+"?") || spokenAt(s+"?"))) return [];
  }
  if (!plan) {
    if (part) return [];
    const match=!views.length && turn.intent==="ordinary" && !turn.direct && passageAnswer(memory,actor,at,[]);
    if (match) return match;
    const wide=at.review && !views.length && focusedQuestion(at,turn);
    if (!wide || !at.review) {
      if (views.length) return [];
      if (at.directFollowup && passageFollowup(at.query,at.agent,at.validAt,keys,relation)) return reviewFollowup(memory,actor,at,turn);
      return sceneReview(memory,actor,at,turn,[]);
    }
    // The broader reader cannot override a withheld repair question.
    if (repairQuestion(wide.iq.ask,at.agent,at.recent,at.query)!==undefined) return [];
    const pages=personalAccounts(memory,actor,at,wide.search,"related");
    const direct=pages.map(row=>[...directStatements(row.passage,true,true)].join(" "));
    return reviewAccount(at.review,[],wide.iq,pages,direct,()=>false,true,incidentTime(wide.iq.ask,at.validAt),at.passageInquiry);
  }
  // The question may propose a wrong remedy. Use only a unique,
  // intact statement of the matching repair and how it succeeded.
  const {remedy}=plan;
  if (remedy===null) return [];
  if (remedy) {
    if (part || views.length || at.preference || at.moment || at.namedRelative ||
        turn.intent!=="ordinary" || turn.direct || plan.inquiry.full!==plan.inquiry.primary ||
        withoutAgentAddress(normalizeVoice(at.query).replace(/[?!.]+$/,""),at.agent)!==plan.inquiry.ask) return [];
    const row=remedy.select(personalAccounts(memory,actor,at,remedy.terms,"chronological"));
    return row ? [{source:row.source,passage:row.passage,via:"event"}] : [];
  }
  // A direct memory question can come without any expression of joy.
  // Keep the ordinary recollection posture while checking whose work it was.
  if (!part && !views.length && !at.preference && !at.moment && !turn.direct &&
      turn.intent==="ordinary" && plan.inquiry.setup) {
    const occasion=milestone(memory,actor,at);
    // Null is an explicit refusal. Relaxing the match here can treat
    // the user's reason as a view held by the assistant or a relative.
    if (occasion!==undefined) return occasion?.accounts ?? [];
  }
  // Only split two explicit personal questions after the entire turn
  // passes the privacy check. Evaluate each on its own, with no borrowing
  // of speakers, ownership, names, dates, or clues from the other.
  if (!part && !views.length && !at.moment && /\b(?:both|two|separately|each)\b/.test(plan.inquiry.ask) &&
      !/[“”"‘`]/.test(at.query)) {
    const parts=at.query.split("?").map(s=>s.trim()).filter(Boolean);
    if (parts.length===3 && /\b(?:both|two)\b/i.test(parts[0]) &&
        parts.slice(1).every(s=>/^(?:what|where|when|who|why|which|how|did|can you)\b/i.test(s))) {
      const matches=parts.slice(1).map(part=>recallAccounts(memory,actor,{...at,review:undefined,query:part+"?",recent:[],embedding:undefined},turn));
      return matches.every(a=>a.length===1) && matches[0][0].source.memory_id!==matches[1][0].source.memory_id
        ? matches.map(a=>({...a[0],via:"event"})) : [];
    }
  }
  const together=plan.inquiry!==plan.original && datedCompanion(plan.original.ask,at.validAt);
  const calendar=!together && datedIncident(plan.original.ask,at.validAt);
  const within=calendar ? (passage:string,reported:string)=>calendar([...directStatements(passage,true,true)],reported,passage) : undefined;
  const termsForSearch=stanceContext ? [...new Set([...plan.all,...keys(views[0].topic),...keys(views[0].reason)])].slice(0,32)
    : at.namedRelative ? [at.namedRelative.name,...plan.all].slice(0,32) : plan.all;
  // Each clause needs an original report with its complete noun
  // phrase. The statement lookup abstains on candidate overflow.
  const recalled=at.passageInquiry && at.query.endsWith("?") && !views.length && !clause && !at.preference && !at.namedRelative &&
    !at.moment && !at.familyEvent && !plan.reminder && !plan.association && !plan.amends &&
    !at.factSubjects?.length && !together && !calendar && plan.strict && plan.named && plan.active.length>=2 &&
    plan.inquiry.ask===normalizeVoice(at.query).replace(/\?$/,"") && rememberedClause(plan.inquiry.ask,plan.inquiry.names);
  const directQuestion=!clause && !views.length && !at.moment && !at.namedRelative && !plan.association && !plan.amends &&
    !plan.inquiry.context && plan.inquiry.primary===plan.inquiry.ask;
  const whole=directQuestion && plan.inquiry.full===plan.inquiry.ask && plan.inquiry.ask===normalizeVoice(at.query).replace(/\?$/,"");
  const method=whole && methodQuestion(plan.inquiry.ask);
  const feeling=whole ? feelingQuestion(plan.inquiry.ask) : undefined;
  // The recognized question can follow a name or a lapse of memory.
  // Keep corrections effective through these changes of address.
  const explanation=directQuestion && !feeling && (!plan.inquiry.setup ||
    /^i (?:forget|forgot|can't remember)$|^i(?:'m| am) drawing a blank$/.test(plan.inquiry.setup))
    ? actionReasonQuestion(plan.inquiry.ask) : undefined;
  if (part==="event" && !(whole && (method || feeling || explanation))) return [];
  const item=!clause && !views.length && !at.namedRelative ? followupObject(plan.inquiry,at.ownerLead ? at.recent : undefined) : undefined;
  if (item===null) return [];
  // A feeling can be reported under more than one description of
  // the same place. Read the complete accounts together so a denial
  // can still reach an earlier report that used a different phrase.
  const pages=clause ? clauseAccounts(memory,actor,at,clause)
    : method ? method.select(personalAccounts(memory,actor,at,method.terms,"chronological"))
    : feeling ? feeling.select(personalAccounts(memory,actor,at,feeling.terms,"sequence"))
    : explanation ? explanation.select(personalAccounts(memory,actor,at,explanation.terms,"chronological",within))
    : item ? itemAccounts(memory,actor,at,item)
    : recalled ? personalAccounts(memory,actor,at,termsForSearch,"sequence")
    : together && together.terms.length ? personalAccounts(memory,actor,at,together.terms,"chronological")
    : personalAccounts(memory,actor,at.namedRelative ? {...at,embedding:undefined} : at,
      termsForSearch,!plan.strict || plan.descriptive ? "related" : "lexical",within);
  if (!pages.length) return [];
  // Only the narrator's direct framing supplies search anchors. Reported
  // speech can answer a request for a short literal quotation, but cannot
  // establish that a quoted first-person experience was the narrator's own.
  const lines=pages.map(row=>[...directStatements(row.passage,true,true)]);
  const direct=lines.map(parts=>parts.join(" "));
  // Preserve an existing, unambiguous narrative only if the original
  // lookup also returned this witness alone. Never promote it from a tie.
  const original=recalled && pages.length===1 && lines[0].length>1
    ? personalAccounts(memory,actor,{...at,review:undefined},termsForSearch) : [];
  const sole=original.length===1 && original[0].source.memory_id===pages[0].source.memory_id;
  let denied="";
  if (recalled) for (const [i,page] of pages.entries()) {
    if (page.source.occurred_at>denied && lines[i].some(recalled.denies)) denied=page.source.occurred_at;
  }
  if (views.length) {
    if (plan.strict) return [];
    const items=supportingAccount(plan.inquiry,pages.map((row,i)=>({...row,line:direct[i]})),row=>row.line,views,stanceContext);
    if (items.length) return items.map(({source,passage})=>({source,passage,via:"association"}));
    // A second request for the person's own story can stand on its
    // own. Retry without the assistant's words as search terms and
    // without using a prior position as authority to open a story.
    if (!stanceContext || !/\b(?:what (?:lesson|example|detail|story|memory) from (?:my|our|the|that)|what (?:went|happened|changed)\b.{0,64}\bwhen (?:we|i)|what did (?:we|i) (?:see|find|notice|hear|learn|do|try|say))\b/.test(plan.inquiry.ask)) return [];
    const personal=recallAccounts(memory,actor,at,{...turn,intent:"ordinary"});
    return personal.map(row=>({...row,via:"association"}));
  }
  const terms=direct.map(line=>eventWords(line));
  if (at.namedRelative) {
    // Require two details from the direct question as well as the person.
    // The role is already independently grounded in the fact packet.
    const {name,role}=at.namedRelative;
    const anchors=plan.active.filter(w=>w!==role && w!==name && w.length>=4 && !relation.test(w));
    const matches=pages.filter((_,i)=>plan.matches(direct[i]) && fromRelative(lines[i],name,anchors));
    return matches.length===1 ? [{source:matches[0].source,passage:matches[0].passage,via:"association"}] : [];
  }
  const opening=!plan.strict && (initialPlan.test(plan.inquiry.ask)||initialOffer.test(plan.inquiry.ask));
  // The only digits allowed in a decimal inquiry form one exact
  // amount. Its cents, including "00", are not an event number.
  const ordered=plan.active.filter(word=>sequence.test(word) && !(opening && word==="first") &&
    !(plan.decimal && /^\d+$/.test(word)));
  const significant=(words:string[])=>words.filter(w=>!sequence.test(w));
  const occurrences=(word:string)=>terms.filter(set=>set.has(eventWord(word))).length;
  const specificity=(word:string)=>weight(word)/Math.sqrt(Math.max(1,occurrences(word)));
  const total=(words:string[])=>words.reduce((sum,w)=>sum+weight(w),0);
  const reply=plan.strict ? undefined : replyContext(plan.inquiry,at.recent);
  if (reply===null) return [];
  const participant=followupActor(plan.inquiry,relation);
  const {setup,ask,primary,context}=plan.inquiry;
  const description=setup && !context && !plan.association && !plan.amends && ask===primary &&
    plan.inquiry.full===setup+" "+ask && asksForPast.test(ask)
    ? followupDetail(ask,setup,keys(setup),plan.active) : undefined;
  const creation=description && createdFor(setup,()=>plan.inquiry.mentioned,ask);
  const single=!plan.association && !plan.amends && !plan.inquiry.context && plan.inquiry.full===plan.inquiry.primary;
  const repeated=!plan.strict && repeatedActivity(plan.inquiry);
  // A count of occasions can be satisfied by several independent reports.
  // A count of objects on one occasion needs support in the same report.
  const help=recalledHelp(plan.inquiry);
  if (help===null) return [];
  const placement=placementEvidence(ask), omitted=omissionEvidence(ask);
  const consistent=single && !repeated && consistentIncident(ask);
  // A reminder can be a question in its own right. Retain its boundary
  // when the second question refers back to the introduced handoff.
  const joined=!setup && ask!==primary && plan.inquiry.full===ask && /^(?:who|what) /.test(primary);
  const introduced=!context && !plan.association && !plan.amends &&
    (joined || setup && ask===primary && plan.inquiry.full===setup+" "+ask) &&
    normalizeVoice(at.query).replace(/\?$/,"");
  const detail=method ? method.matches : feeling?.matches || explanation?.matches || plan.recipient || !together && !repeated && !clause && (single || plan.decimal ? requestedEventDetail(ask) :
    introduced && (contextualPurchase(introduced) ?? requestedEventDetail(introduced)));
  if (plan.decimal && !detail) return [];
  const timing=single && !repeated ? incidentTime(plan.original.ask,at.validAt) : datedIncident(plan.original.ask,at.validAt);
  // A dated delivery has a stricter action check than a generic
  // “who received” inquiry. “Took the cake over to” can establish it.
  const activity=single && !repeated && !plan.strict && !clause && !plan.exchange && !plan.reminder &&
    !plan.recipient && !(detail && detail.transaction==="delivery") && activityClue(ask);
  const option=namedPlan(normalizeVoice(at.query).replace(/\?$/,""));
  const eligible=pages.flatMap((page,i)=>{
    const {passage}=page;
    if (option && !lines[i].some(option)) return [];
    if (clause && lines[i].filter(line=>clause.supports(line,passage)).length!==1) return [];
    if (recalled && (denied && page.source.occurred_at<=denied || !recalled.matches(lines[i],passage,sole))) return [];
    if (timing && !timing(lines[i],page.source.occurred_at,passage)) return [];
    if (consistent && !consistent(direct[i],terms[i])) return [];
    if (detail && (detail.requiresOriginal && !at.wholeReports?.has(page.source) || !detail(lines[i],passage))) return [];
    if (omitted && !omitted(lines[i])) return [];
    if (help && !help(lines[i],passage) || placement && !placement(lines[i],passage)) return [];
    if (participant && !participant(lines[i])) return [];
    if (description && !description(direct[i],terms[i],lines[i])) return [];
    if (creation && !creation(passage)) return [];
    if (plan.reminder && !plan.reminder.matches(lines[i])) return [];
    if (plan.action && !plan.action(direct[i]) || !plan.matches(direct[i],passage) || reply && !reply.mentions(direct[i])) return [];
    const found=(w:string)=>terms[i].has(eventWord(w)) || (!!plan.labels && keys(plan.labels).includes(w));
    const inferred=!!plan.numbered && !lines[i].some(s=>numberedMatch(s,plan.numbered!));
    if (inferred && !numberedJourney(lines[i],plan.numbered!,plan.inquiry.names)) return [];
    if (plan.possessive) {
      const requested=plan.possessive;
      if (!(direct[i].includes("my "+requested) || direct[i].includes("our "+requested)) &&
          ["her ","his ","their ","your ","'s "].some(prefix=>direct[i].includes(prefix+requested))) return [];
    }
    if (ordered.some(x=>!found(x)) || plan.active.some(x=>relation.test(x) && !found(x) &&
        !plan.inquiry.ask.includes("a "+x+" "))) return [];
    if (plan.named) {
      const required=keys(plan.named);
      const matching=required.filter(found);
      if (matching.length<required.length && (!plan.descriptive || matching.length<2 ||
          !matching.some(w=>relation.test(w)||plan.inquiry.names.has(w)) && matching.length<3)) return [];
    }
    if (plan.exactLabel && !plan.exactLabel.test(normalize(passage))) return [];
    if (plan.coined && !lines[i].some(s=>{
      const report=/\b(i|we) (?:coined|named (?:it|that)|called (?:it|that)) (.+)$/.exec(s);
      return report?.[1]===plan.coined && report?.[2]===normalize(plan.labels);
    })) return [];
    return [{...page,i,found,inferred}];
  });
  // Two surviving accounts can name different recipients for the
  // same item. Similar wording cannot identify which one was meant.
  if (detail && detail.singleRecipient && eligible.length>1) return [];
  // A literal match cannot win over another purchase already
  // identified by its buyer, product and circumstances.
  const receiptFor=(row:(typeof eligible)[number])=>single && !repeated && !plan.strict && detail
    ? verifiedTransaction(ask,plan.inquiry.names,detail,lines[row.i],row.passage) : undefined;
  if (eligible.length>1 && eligible.some(receiptFor)) return [];
  if (together) {
    const names=eligible.map(row=>together.participant(lines[row.i][0],row.passage));
    const name=names[0];
    if (!name || !names.every(n=>n===name)) return [];
    const latest=eligible.reduce((a,b)=>a.source.occurred_at>b.source.occurred_at ? a : b);
    if (pages.some(({source},i)=>source.occurred_at>=latest.source.occurred_at &&
        !eligible.some(row=>row.i===i) && lines[i].some(s=>together.contradicts(s,source.occurred_at,name)))) return [];
    return [{source:latest.source,passage:latest.passage,via:"event"}];
  }
  if (help) return eligible.length===1
    ? [{source:eligible[0].source,passage:eligible[0].passage,via:"association"}] : [];
  if (part && (!single || repeated || eligible.length!==1)) return [];
  if (!plan.strict && !part) {
    const pair=exchanges(plan.inquiry,eligible,row=>lines[row.i].join(" . "));
    if (pair) return pair.map(({source,passage})=>({source,passage,via:"association"}));
    const dated=datedActivity(plan.inquiry);
    if (plan.exchange || dated || repeated) {
      const rows=eligible.filter(row=>(!plan.exchange || plan.exchange.matches(lines[row.i])) &&
        (!dated || lines[row.i].some(dated)) && (!repeated || repeated(lines[row.i])));
      if (rows.length>(repeated ? 2 : 1)) return [];
      return rows.map(({source,passage})=>({source,passage,via:"association"}));
    }
  }
  if ((recalled || plan.reminder || plan.coined) && eligible.length!==1) return [];
  if (plan.contrast) {
    const pair=eligible.filter(row=>plan.contrast!.matches(row.passage));
    if (pair.length!==1) return [];
    return [{source:pair[0].source,passage:pair[0].passage,via:"association"}];
  }
  const roles=plan.active.filter(w=>relation.test(w));
  const incident=!plan.strict && !plan.amends && !plan.association
    ? singleIncident(plan.inquiry,roles,detail ? detail.verifiedRole : undefined) : undefined;
  // A contrast can ask whose object was involved. Keep that object
  // mandatory even when the question includes an alternative.
  const owner=(incident || /^whose\b/.test(plan.inquiry.ask)) && askedOwner(plan.inquiry.ask,plan.inquiry.names);
  const action=incident && incidentAction(plan.inquiry.ask,plan.inquiry.names);
  const aligned=eligible.filter(({i})=>(!owner || owner(direct[i],terms[i])) && (!action || action(direct[i],terms[i])));
  const exchange=!at.moment && single ? requestedExchange(plan.inquiry.ask,plan.inquiry.names,roles) : undefined;
  const directions=exchange && aligned.map(row=>exchange(lines[row.i]));
  // Require positive evidence of the requested exchange, even after
  // withdrawal leaves only a lookalike object or the reverse transfer.
  const disputed=directions?.includes("opposite");
  const bound=directions ? aligned.filter((_,i)=>directions[i]==="requested") : aligned;
  // A bare mention can tie a described object on every query word.
  // Keep direction, participants and all the original search anchors
  // when resolving a tie. A different scene must not inherit the match.
  const focused=single && bound.length>1 && !repeated && !plan.exchange
    ? describedAccounts(ask,plan.active,bound,lines) : bound;
  // A confirmed item and its seller or venue can identify a unique
  // transaction even when the only shared word is a name. Keep the
  // normal checks on the whole account before using such evidence.
  const unique=(single || plan.recipient) && !repeated && !plan.strict && detail && eligible.length===1 && focused.length===1
    ? focused[0] : undefined;
  const transaction=unique && receiptFor(unique);
  const inconsistent=(i:number)=>single &&
    (activity && !activity(direct[i],terms[i]) || missingAnswerDetail(plan.inquiry.ask,pages[i].passage) ||
      !plan.strict && !!(incident || plan.action) && unsupportedDetail(plan.inquiry,plan.active,i,direct,terms,
        detail ? {check:detail,lines:lines[i],passage:pages[i].passage,transaction:unique?.i===i?transaction:undefined} : undefined));
  // A fully bound report answers the whole question. Do not append
  // another account on the strength of a shared name or setting.
  if (detail && detail.completeEvent && single && !plan.strict) {
    if (!unique || inconsistent(unique.i)) return [];
    // A trade can suggest who brought the goods home, or a lockout
    // why the speaker felt bad about getting back inside. Neither
    // establishes that they made the trip.
    const via=detail.transaction==="exchange" || feeling?.related(lines[unique.i]) ? "association" : "event";
    return [{source:unique.source,passage:unique.passage,via}];
  }
  // The paired question already requires a matching actor, action
  // and object in one statement. A further association could attach
  // a detail to the wrong question.
  if (part) {
    const row=focused[0];
    return row && !inconsistent(row.i) ? [{source:row.source,passage:row.passage,via:"event"}] : [];
  }
  // A plain request for a short, literal item ("my key") can lack
  // a long search term. Require a unique placement of that item in
  // this account, with the same speaker and no inferred words.
  const simple=single && placement && !plan.strict && !repeated &&
    /^where (?:did|do|had) (?:i|we) \w+ (?:the|my|our) ([\p{L}]{3,4})$/u.exec(ask);
  const placed=simple && focused.length===1 && !inconsistent(focused[0].i) &&
    direct[focused[0].i].split(/[^\p{L}]+/u).includes(simple[1]) ? focused[0] : undefined;
  // A bare price can leave no lexical anchor besides "pay". The
  // exact transaction check already requires a buyer, amount and
  // item in the direct report. Two qualifying purchases are ambiguous.
  const priceOnly=single && !repeated && !plan.strict && plan.decimal?.amountOnly && detail;
  if (priceOnly && (focused.length!==1 || inconsistent(focused[0].i))) return [];
  // Keep the ordinary selection intact unless a subsequent comparison
  // agrees on the evidence and can resolve a single incident.
  const ordinary=():Recollection[]=>{
    const variants=incident ? plan.active.flatMap(word=>{
      const form=variant(word);
      return form && !plan.inquiry.names.has(word) ? [{word,form}] : [];
    }) : [];
    const ranking=focused.flatMap(({passage,source,i,found,inferred})=>{
      const active=plan.active.filter(found);
      if (variants.length) {
        const literal=new Set(direct[i].match(/[\p{L}\p{N}]+/gu));
        if (active.some(w=>w.length>=4 && !plan.inquiry.names.has(w) && literal.has(w))) {
          for (const {word,form} of variants) if (!found(word) && terms[i].has(form)) {
            active.push(word);
            inferred=true;
          }
        }
      }
      const past=plan.previous.filter(found);
      const amends=plan.amends && mending.some(found);
      const hits=significant([...new Set([...active,...past])]);
      if (!hits.length || !plan.strict && !amends && !accountAnchors(hits.map(rootWord),plan.inquiry,direct[i],incident)) return [];
      // A single short token or a common name cannot choose between events.
      // A precise literal anchor may retrieve a lone authored account.
      const anchor=hits.length===1 && hits[0].length>=5 && occurrences(hits[0])===1;
      if (hits.length===1 && !anchor && !plan.labels && !amends && !plan.association) return [];
      const coverage=Math.max(total(active)/Math.max(1,total(plan.active)),
        total(past)/Math.max(1,total(plan.previous)));
      const indirect=!plan.labels && !amends && coverage<(hits.length===1 ? 0.48 : 0.28);
      if (indirect && !plan.association) return [];
      if (at.moment && coverage<0.65) return [];
      const score=hits.reduce((sum,w)=>sum+specificity(w)*(active.includes(w)?1:0.78),0)+coverage+
        (plan.location && found(plan.location)?0.5:0) + (amends?1.5:0);
      return [{passage,source,score,indirect,hits,i,inferred}];
    }).sort((a,b)=>b.score-a.score || b.source.occurred_at.localeCompare(a.source.occurred_at));
    // Two parts of a recent description can evoke separate memories that
    // share a person or detail. Require that bridge in the actual accounts.
    // A single common word in an unrelated story is insufficient.
    // A strong account identified by a recent exchange should not drag
    // in every much weaker recollection sharing a word with that exchange.
    const related=ranking.filter(item=>!plan.previous.length || plan.strict || item.score>=ranking[0].score*0.6)
      .filter(item=>!item.indirect || (item.hits.some(x=>x.length>=3 && occurrences(x)===1) &&
        ranking.some(other=>other.i!==item.i && other.hits.some(x=>!item.hits.includes(x)) &&
          keys(item.passage).some(w=>!plan.all.includes(w) && (relation.test(w) || w.length>=5) &&
            terms[other.i].has(eventWord(w))))));
    // Allow multiple memories only where the request is relational. Outside
    // that case an ambiguous tie is a reason to leave the answer open.
    const multiple=plan.association||!!plan.labels;
    if (!plan.strict && !plan.amends &&
        !(plan.association && related.length>=2)) {
      const extra=linkedAccounts(plan.inquiry,focused,row=>direct[row.i],at.embedding?.threshold??1,incident);
      if (extra.length===1 && inconsistent(extra[0].i)) return [];
      if (disputed && extra.length) return extra.length===1
        ? [{source:extra[0].source,passage:extra[0].passage,via:"association"}] : [];
      if (extra.length || timeline.test(plan.inquiry.full) || !(related[0]?.inferred || related[0]?.hits.some(x=>x.length>=5))) {
        const spoken=(row:{passage:string})=>[...directStatements(row.passage,true,true)].join(" . ");
        const one=extra.length===1 && !at.factSubjects?.length;
        const line=(row:(typeof focused)[number])=>direct[row.i];
        if (reply) {
          const response=one ? laterResponse(plan.inquiry,focused,row=>lines[row.i].join(" . "),extra[0],reply.pattern) : [];
          return [...extra,...response].map(({source,passage})=>({source,passage,via:"association"}));
        }
        const comparison=one && !plan.possessive && !ordered.length
          ? comparedAction(plan.inquiry,pages,spoken,extra[0]) : undefined;
        if (comparison) return [...extra,...comparison].map(({source,passage})=>({source,passage,via:"association"}));
        let linked=incident ? [] : earlierDetail<(typeof pages)[number]>(plan.inquiry,extra,spoken,
          words=>personalAccounts(memory,actor,at,words).filter(row=>plan.matches(spoken(row))));
        if (one && !linked.length) linked=sharedDetails(plan.inquiry,focused,line,extra[0],plan.association);
        return [...extra,...linked].map(({source,passage})=>({source,passage,via:"association"}));
      }
    }
    if (!multiple && related.length>1 && related[1].score>=related[0].score*0.96) return [];
    if (!multiple && related[0] && inconsistent(related[0].i)) return [];
    return related.slice(0,multiple?2:1).map(({source,passage,inferred})=>
      ({source,passage,via:disputed || inferred || plan.association || plan.reminder ? "association" : "event"}));
  };
  // “Sold” and “bought from us”, or “lent” and “let her borrow”,
  // need not share a verb. Require an independent check of the item
  // and both parties and reject a second possible recipient.
  const receipt=unique && detail && (detail.transaction || transaction) && !inconsistent(unique.i);
  const precise=priceOnly || receipt ? focused[0] : placed;
  let result:Recollection[]=precise ? [{source:precise.source,passage:precise.passage,via:"event"}] : ordinary();
  if (!clause && !views.length && turn.intent==="ordinary" && !turn.direct && !plan.strict &&
      !plan.association && !plan.amends && !reply && !disputed && !exchange) {
    const matched=passageAnswer(memory,actor,at,result);
    if (matched) return matched;
  }
  const plain=!clause && !views.length && !plan.amends && !plan.labels && !reply && !disputed && !exchange &&
    !plan.association && !plan.reminder && !plan.contrast && !plan.coined && !plan.exchange && !plan.numbered &&
    turn.intent==="ordinary" && !turn.direct;
  const scene=plain && sceneQuestion(at);
  if (scene) result=result.filter(row=>!scene.restrict(row.passage,row.source.occurred_at));
  if (at.directFollowup && !result.length && (plan.inquiry.setup || plan.inquiry.ask!==plan.inquiry.primary) &&
      (!at.review || passageFollowup(at.query,at.agent,at.validAt,keys,relation)))
    return reviewFollowup(memory,actor,at,turn,true);
  const wide=at.review && focusedQuestion(at,turn);
  if (at.review && scene && (plan.inquiry.setup || plan.inquiry.ask!==plan.inquiry.primary || !wide && (plan.strict || !incident))) {
    return sceneReview(memory,actor,at,turn,result,pages,scene);
  }
  if (!at.review || turn.intent!=="ordinary" || turn.direct || !incident && !wide ||
      plan.inquiry.context || plan.inquiry.setup || plan.previous.length || reply || plan.strict && !wide ||
      plan.association || plan.labels || plan.amends || at.factSubjects?.length || at.preference || at.moment ||
      plan.inquiry.full!==plan.inquiry.primary || result.length>1) return result;
  return reviewAccount(at.review,result,plan.inquiry,pages,direct,
    i=>focused.some(t=>t.i===i) && !inconsistent(i),!!wide,timing,at.passageInquiry,scene||undefined);
}

// A strong negative score may withhold an existing single match. A new
// match has a higher bar and cannot bypass attribution, direction, date,
// quotation or detail checks. Neither route creates or changes a fact.
function reviewAccount(review:NonNullable<CompanionRead["review"]>,result:Recollection[],
  inquiry:NonNullable<ReturnType<typeof personalInquiry>>,pages:ReturnType<typeof personalAccounts>,
  direct:string[],eligible:(i:number)=>boolean,wide=false,timing?:ReturnType<typeof incidentTime>,
  ordinary=false,scene?:ReturnType<typeof sceneQuestion>):Recollection[] {
  const directOnly=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/[^\p{L}\p{N}']+/gu," ").trim();
  const complete=(i:number)=>directOnly(pages[i].passage)===directOnly(direct[i]) && !!direct[i];
  const ahead=result[0];
  if (ahead) {
    // A comparison discloses its options even if the reader abstains.
    // Leave a shorter, independently selected report to the local check.
    if (accountExcerpt(review.query,ahead.passage)!==ahead.passage) return result;
    if (!passageRelevant(review.query,ahead.passage,ordinary)) return [];
    const i=pages.findIndex(x=>x.source.memory_id===ahead.source.memory_id);
    if (i<0 || !complete(i) || !review.permitted(ahead.source)) return result;
  }
  const question=inquiry.ask;
  if (/^(?:did|has|was|have|had|is|are|could|does|do|were|will)\b/.test(question))
    return ahead && review.account([ahead.passage],true)===-1 ? [] : result;
  const location=/^(?:where|what (?:place|spot))\b/.test(question);
  const arrival=location && /\b(?:land|end up|come to rest|get to)\b/.test(question);
  const created=/^who (made|built|created|drew|wrote|left|started|painted|invented|claimed)\b/.exec(question)?.[1];
  const solves=(line:string)=>{
    if (arrival && !/\b(?:landed|came to rest|ended up|arrived|got to|turned up|found)\b/.test(line)) return false;
    if (created && !eventWords(line).has(eventWord(created))) return false;
    return true;
  };
  // In an independently identified episode, the model can recognize
  // a paraphrase. It cannot authorize a different participant, handoff,
  // date, direction, or contradictory account of the event.
  const placement=placementEvidence(question), omitted=omissionEvidence(question);
  const agreement=eventAgreement(question,inquiry.names);
  const roles=keys(question).filter(w=>relation.test(w));
  const exchange=requestedExchange(question,inquiry.names,roles);
  const fits=consistentIncident(question);
  const order=numberedEvent(question)?.phrase.split(" ")[1];
  const required=[...roles,...(order?[order]:[]),...(question.match(qualifiers)??[])].map(eventWord);
  const owner=askedOwner(question,inquiry.names);
  const extra=(i:number,terms:ReadonlySet<string>)=>{
    const line=direct[i],original=pages[i].passage;
    if (timing && !timing([...directStatements(original,true,true)],pages[i].source.occurred_at,original)) return false;
    if (omitted && !omitted([...directStatements(original,true,true)],true)) return false;
    if (placement && !placement([...directStatements(original,true,true)],original,true)) return false;
    if (!agreement(line,terms,original) || required.some(w=>!terms.has(w)) ||
        missingAnswerDetail(question,original)) return false;
    if (owner && !owner(line,terms) && /\b(?:my|our) [\p{L}-]+(?=$| (?:at|with))/u.test(question)) return false;
    const names=new Set(line.split(/[^\p{L}\p{M}]+/u));
    return [...inquiry.names].every(w=>names.has(w));
  };
  // Take the three best *eligible* choices. Applying the limit before
  // checking speaker, completeness and direction can starve the reader.
  const top=linkVocabulary(inquiry,pages.map((p,i)=>({...p,i})),item=>direct[item.i])
    .flatMap(({row,score,precise,asked,found,joint,words})=>{
      if (!precise.length || score<.4 || !review.permitted(row.source) || !solves(direct[row.i]) || !complete(row.i) || !review.comparable(row.passage)) return [];
      if (accountExcerpt(review.query,row.passage)!==row.passage || !passageRelevant(review.query,row.passage,ordinary)) return [];
      if (scene?.restrict(row.passage,row.source.occurred_at)) return [];
      const normal=eligible(row.i);
      const signals=eventWords(direct[row.i]);
      if (!normal && !(wide && extra(row.i,signals))) return [];
      if (fits && !fits(direct[row.i],signals) ||
          exchange && exchange([...directStatements(row.passage,true,true)])!=="requested") return [];
      if (precise.length===1 && inquiry.names.has(precise[0]) &&
          ![...asked].some(w=>!found.includes(w) && signals.has(eventWord(w)))) return [];
      // Optional, model-matched similarity affects order alone. A single
      // concrete word still needs the higher evidence margin below.
      const boost=6*Math.max(0,row.similarity-.25);
      return [{row,rank:score+boost,weak:!normal && (precise.length<2 || !!inquiry.setup),found,joint,words,signals}];
    }).sort((a,b)=>b.rank-a.rank||b.row.source.occurred_at.localeCompare(a.row.source.occurred_at));
  if (exchange && top.length>1 && !ahead) return result;
  // Preserve the ordinary choice in slot zero. If comparison fails or
  // there is no clear winner, its original attribution stays intact.
  const alternatives=ahead ? top.filter(r=>r.row.passage!==ahead.passage) : top;
  const limit=ahead ? 2 : 3;
  const selected=alternatives.slice(0,limit);
  if (alternatives.length>limit && !/\b(?:and|or) (?:how|why|when|what|who|where|which)\b/.test(question)) {
    // Preserve the first two choices. At the edge of the shortlist the
    // same allowance used for an action group can break a near tie.
    // Count it only once, even with several related words in a passage.
    const last=limit-1;
    const related=relatedWording(inquiry);
    const literal=new Set(question.match(/[\p{L}\p{N}\p{M}]+/gu)?.map(eventWord));
    const implied=[...eventWords(question)].filter(w=>!literal.has(w));
    const closer=alternatives.slice(last).find(r=>r.rank+relatedWeight>selected[last].rank && !r.joint &&
      (implied.some(w=>r.signals.has(w)) || related(r.words,r.found)));
    if (closer) selected[last]=closer;
  }
  const choices=ahead ? [{row:ahead,weak:false},...selected] : selected;
  const i=review.account(choices.map(r=>r.row.passage),!!ahead,choices.map(c=>c.weak));
  if (i==null || i===0 && ahead) return result;
  if (i<0) return [];
  const {source,passage}=choices[i].row;
  return [{source,passage,via:"association"}];
}

// A paired invitation may use a short phrase such as "my story about
// the park". Read just that clause. All discriminating words must occur
// together in one direct account from the speaker.
const frameWords=new Set(("incident story account anecdote recollection describe report " +
  "episode experience memory include bring retrieve recap fill remind tell walk thing bit part " +
  "retell version recall explain mention").split(" ").map(rootWord));

function recalledAccount(memory:Memory,actor:Actor,at:CompanionRead):Recollection[] {
  const inquiry=personalInquiry(at.query,[],at.agent,false,()=>true);
  if (!inquiry || inquiry.setup || newAdvice(inquiry.ask) || specificAnswer.test(inquiry.ask)) return [];
  const {ask,names}=inquiry;
  const incident=pairedIncident(ask);
  const focus=incident ? {...inquiry,ask:incident.description} : inquiry;
  const method=incident?.methodVerb && rootWord(incident.methodVerb);
  const terms=keys(focus.ask);
  const pages=personalAccounts(memory,actor,at,terms,"sequence")
    .filter(row=>!imaginedIncident(normalizeVoice(row.passage)));
  const lines=pages.map(p=>[...directStatements(p.passage,true,true)]);
  const direct=lines.map(parts=>parts.join(" "));
  const timing=incidentTime(focus.ask,at.validAt);
  const agrees=eventBinding(focus.ask,names);
  const exchange=requestedExchange(ask,names,terms.filter(t=>relation.test(t)));
  const order=ask.split(" ").filter(w=>sequence.test(w) || w==="last");
  const matches=linkVocabulary(focus,pages.map((row,i)=>({...row,i})),row=>direct[row.i])
    .filter(({row,precise,asked,words})=>{
      if (incident && !incident.matches(lines[row.i],row.passage) ||
          timing && !timing(lines[row.i],row.source.occurred_at,row.passage) ||
          accountExcerpt(at.query,row.passage)!==row.passage) return false;
      // The method check above has already matched the speaker's
      // completed verb. Count that match once even for an irregular
      // past tense that generic word stemming cannot recognize.
      const clues=new Set(precise.filter(w=>!frameWords.has(w)));
      if (method && asked.has(method) && !frameWords.has(method)) clues.add(method);
      if (clues.size<2 || [...asked].some(w=>!words.has(w) && !frameWords.has(w) && w!==method)) return false;
      const line=direct[row.i];
      if (!agrees(line,row.passage) || missingAnswerDetail(ask,row.passage) ||
          exchange && exchange([line])!=="requested") return false;
      const exact=new Set(line.split(/[^\p{L}\p{M}\p{N}]+/u));
      return order.every(w=>exact.has(w));
    });
  if (matches.length!==1) return [];
  const {source,passage}=matches[0].row;
  return [{source,passage,via:"association"}];
}
