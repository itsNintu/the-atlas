import { incidentOutcome } from "./companion-incident-outcome.ts";
import { identifiesObject } from "./companion-links.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { invitesView } from "./companion-topics.ts";
import { namedReason, asksForConnection, withoutAgentAddress, directSentences, directStatements, generalValuesQuestion, relationalConcern, responseTurn, type readTurn, type ReasonRequest } from "./companion-cues.ts";
import { feelingQuestion } from "./companion-feelings.ts";
import { reviewInvitation, reviewQuestion } from "./companion-cooperation.ts";
import { closedContinuity, contactObligation, lovedOne } from "./companion-continuity.ts";
import { withholdIdentity } from "./companion-familiar.ts";
import { peopleQuestion } from "./companion-people.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

// A past price or quantity in a direct personal question also needs
// evidence. Instructions, calculations and a figure supplied right here
// can be answered independently of the result of this lookup.
const pastPrices=/^how much (?:did (?:i|we) (?:pay|spend|charge|save|owe|earn|donate|budget|borrow|lend)|(?:was i|were we) (?:paying|spending|charging|saving|earning)|(?:was|were|did) (?:my|our) .{0,60}\b(?:cost|price|rent|fee|bill|budget|deposit|payment|fare))\b/;
const pastOrders=/^how many (?:[\p{L}'-]+ ){1,12}did (?:i|we) (?:buy|sell|order|pay for|make|print|deliver|give|send|receive|book|reserve|keep|take|borrow|lend)\b/u;

// An explicit request for earlier words can legitimately have an empty
// packet. Tell the host about that gap without confirming whether an
// account ever existed. Exclude multi-part questions and new testimony.
export function asksForAccount(query:string,agent:string) {
  if (query.length>600 || !/\b(?:remember|recall|tell|say|mention|told|said|how much|how many)\b/i.test(query)) return false;
  const inquiry=personalInquiry(query,[],agent);
  if (!inquiry || inquiry.full!==inquiry.primary || inquiry.ask!==inquiry.primary) return false;
  if ((pastPrices.test(inquiry.ask)||pastOrders.test(inquiry.ask)) &&
      !/\d|[£$€¥₹]|\b(?:if|assuming|given|calculate|estimate|guess|suppose|example|each|twice|half|plus|minus|times|from (?:this|the) (?:invoice|receipt|table|file|list))\b/i.test(query))
    return true;
  return /^(?:what (?:do|can) you (?:remember|recall) (?:about|of|from) (?:my|our) |(?:do|can) you (?:remember|recall) (?:my|our) |(?:what|when|where|why|how) did (?:i|we) (?:ever |previously |originally )?(?:tell you|say|mention)\b|did (?:i|we) (?:ever )?(?:tell you|mention)\b|(?:can you )?remind me (?:of )?what (?:i|we) (?:said|told you)\b)/.test(inquiry.ask);
}

// Use this test only after an empty lookup. Do not change the eligibility
// of an event. A question about the listener's own emotions needs a
// different answer, as does a request to assess or rehearse a sentence.
const phrasing=/\b(?:if|unless|might|could|should|would|will|may|suppose|imagine|dream|assuming|say this|mean by|example|advice for|supposed|meant to|meant for|in this|grammar|pronounce|spell|type|draft|line|phrase|poem|script|song|story|novel|screenplay|roleplay|lyrics|quote|scene|fiction|exercise|play|pretend|role|character|translate|rephrase|joke|paragraph|document|rather|because|right to|wrong to|answer|guess|just now|and (?:how|what|when|where|why|did|can))\b/;
const userAction=/\bi (?:(?:ever|didn't|did not|really|actually|just|first|still|ended up|end up|come to|start|stop|used to|start to|was|felt|a little|had) ){0,4}(?:trust(?:ed|ing)?|miss(?:ed|ing)?|thank(?:ed|ing)?|forgiv(?:e|en)|forgave|appreciat(?:e|ed)|valued?|lik(?:e|ed|ing)|cared? about|loved?|fall out of love with|blamed?|call(?:ed)?|think of) (?:you|your|our)\b/;
const userFeeling=/\bi (?:[a-z'-]+ ){0,5}(?:feel|feeling|felt|angry|annoyed|upset|cross|mad|nervous|scared|jealous|pleased|afraid|close|closer|fond|safer?|relieved|comfortable|disappointed|wary|warming up|hurt)\b/;
export function missingPersonalReport(query:string,agent:string) {
  if (query.length>240 || !/^[\p{L}\p{M} ,’'-]+\?$/u.test(query) ||
      !/\b(?:you|your|our)\b/i.test(query) || !/\b(?:i|my|me)\b/i.test(query)) return false;
  const q=withoutAgentAddress(normalizeSpeech(query).slice(0,-1).trim().replace(/\s+/g," "),agent);
  if (!/^(?:(?:roughly )?(?:how|what|when|where|who|why|which)|did|was|were|have|had|has)\b/.test(q) ||
      !/\b(?:did|was|were|felt|had|used to|made|helped|have i (?:ever )?(?:said|felt|told|been))\b/.test(q) ||
      phrasing.test(q) || /\b(?:did you (?:think|say|tell|feel)|(?:our|my|your) (?:friend|wife|husband|sister|brother|parent|boss))\b/.test(q)) return false;
  // "Did I say I ..." can be masked as reported speech. For this
  // empty-result hint alone, recognize an unquoted first-person question.
  const ownWords=/^(?:(?:how|when|where|why|what) )?(?:did i (?:say|tell you)|have i (?:ever )?(?:said|told you)) (?:that )?i /.test(q);
  if (!ownWords) {
    const personal=personalInquiry(query,[],agent);
    if (!personal || personal.full!==q || personal.ask!==q || personal.primary!==q) return false;
  } else if (impersonalTurn(query,true) || publicAudience.test(q) || instruction.test(q) || fiction.test(q)) return false;
  return userAction.test(q) && !/\bcall(?:ed)? you(?! my (?:best )?friend)\b/.test(q) ||
    userFeeling.test(q) && /\b(?:about|around|of|to|with|at|by|in|towards?|for) (?:you|your|our)\b/.test(q) ||
    /\b(?:my feelings (?:about|towards?|for) you|i (?:had|have) feelings for you|i missed about you|i (?:liked|loved|like|value) (?:best|most) about you|i enjoyed talking (?:to|with) you|our (?:relationship|friendship|bond|(?:[a-z]+ )?chats|conversations) i missed|i (?:think|thought) of you|the one i blamed|(?:did i|i) miss about you|it feel for me to trust you|i appreciated|that disappointed me|(?:helped|made) me (?:feel|a little jealous of))\b/.test(q);
}

// A short task or a public screen should not suddenly attract personal
// context because it shares a word with someone's past. Apply the same
// discretion to assertions, even when detailed accounts are disabled.
const publicAudience=/\b(?:(?:i'm|i am|we're|we are|while|when) (?:screen[- ]?sharing|sharing (?:my|our|this|the) (?:screen|chat|window))|(?:my|our|this|the) (?:screen|chat|window) (?:is being shared|is (?:shared|public|visible to))|(?:someone|people|everyone) (?:is |are |can )?(?:looking over my shoulder|see my screen)|(?:on|for|in) (?:a|the|this) (?:public (?:post|reply|chat|screen|feed|channel|forum)|shared screen)|no (?:private|personal|identifying) (?:details|information|history|memories))\b/;
const textTask=/^(?:(?:hey|hi|so|ok|okay)[, ]+|(?:please|just|only|could you|would you|can you|will you|help me|i need you to) )*(?:translate|rewrite|paraphrase|punctuate|proofread|shorten|copyedit|transcribe|rephrase|spell[- ]?check|format|convert|calculate|correct (?:only )?(?:the )?(?:spelling|grammar)|invent (?:an?|some)|write (?:just |only )?(?:an? )?(?:fictional|generic))\b/;
const personalQualifier=/\b(?:what (?:i|we) (?:wrote|said|told|paid)|using (?:my|our) (?:history|notes|account)|based on (?:my|our)|remember (?:how|what|where)|from (?:my|our) (?:earlier|last|prior|previous))\b/;
const arithmetic=/\b(?:how much (?:is|would that be)|(?:give|show) me (?:just |only )?the (?:total|sum|difference|answer)|what(?:'s| is) (?:the |my )?(?:total|sum|difference))\b/;

// A pronoun inside the setup need not point back to an old topic.
// A fresh request for wording can name the same recipient twice, for
// instance “Ari passed her exam. What should I say to Ari?”.
export function namedRecipient(query:string) {
  if (query.length>600 || !/[.!]\s+/.test(query)) return false;
  const last=query.split(/[.!]\s+/).at(-1)!;
  if (!/^(?:(?:what|how) (?:should|could|can|do) (?:i|we)|what(?:['’]s| is) (?:a|the) (?:[\p{L}-]+ ){0,3}(?:way|thing) to) (?:say|write|send|tell|ask|thank|help|support|offer|comfort|encourage|answer|reply|respond|congratulate|welcome)\b/iu.test(last)
      || /\b(?:her|his|him|their|them|it|this|that|same|these|those|there|then|again|remember|recall|earlier|previous|before|based on)\b/i.test(last)) return false;
  const recipient=/ (\p{Lu}[\p{Ll}\p{M}-]+)\??$/u.exec(last)?.[1];
  return !!recipient && query.slice(0,-last.length).split(/[^\p{L}\p{M}-]/u).includes(recipient);
}

// A complete quiz question or day count supplies its own subject.
// Check the entire request so a question about the speaker's past,
// a missing date or another question can still use ordinary recall.
const quiz=/^(?:(?:for (?:an?|the) (?:[\p{L}-]+ ){0,3}|quick )?(?:quiz|trivia(?: question| night)?))[,.:!?] (?:is|are|do|does|can|what|which|when|where|why|how|who) [^?!.]+\?(?: (?:one word|yes or no)\.?)?$/u;
const weekday="(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const countdown=new RegExp("(?:^|[.,] )how many days (?:away is |(?:are there )?(?:until|till) )(?:this |next )?"+weekday+"\\?$");
const between=new RegExp("^how many days (?:are there )?between "+weekday+" and "+weekday+"\\?$");
const today=new RegExp("\\b(?:today(?:'s| is) "+weekday+"|"+weekday+" today)\\b");
export function standaloneQuestion(query:string) {
  if (query.length>240 || !/\b(?:quiz|trivia|how many days)\b/i.test(query)) return false;
  const q=normalizeSpeech(query).trim().replace(/\s+/g," ");
  if (personalQualifier.test(q) || /\b(?:remember|recall|remind|mentioned|discussed|said|told)\b/.test(q)) return false;
  if (quiz.test(q)) return !personal.test(q) && !/\b(?:you|your|yours|he|she|they|his|her|their|this|that|those|these|it)\b/.test(q);
  return between.test(q) || countdown.test(q) && today.test(q) && !q.slice(0,-1).includes("?");
}

// In “remind me who built the bridge”, the recipient of the reminder
// need not have a connection to the bridge. Check the question itself
// before looking up either a story or an associated personal fact.
const originLead=/(?:^|^(?:hey )?[\p{L}-]+[,—–] |\b(?:remember|recall|know|forgot|any idea|wonder(?:ed)?|(?:remind|tell|show) (?:me|us)(?: of| about)?)(?: again| exactly)?[,—–]? )((?:who|which|when|where|how|why|(?:in )?what year|what(?:'s| is| was)|(?:the )?(?:origins?|history) of)\b.+)$/u;
const creation=/\b(?:invent(?:ed)?|discover(?:ed)?|build|built|design(?:ed)?|wrote|write|written|composed?|created?|publish(?:ed)?|founded|(?<=to )found|construct(?:ed)?|patent(?:ed)?|manufactured?|paint(?:ed)?|made|make|develop(?:ed)?|photograph(?:ed)?)\b/;
const creator=/\b(?:origins?|history|invention|inventor|discoverer|builder|designer|author|writer|composer|creator|publisher|founder|manufacturer|painter|maker|developer|photographer) of\b/;
function publicOrigin(line:string) {
  const clause=originLead.exec(line)?.[1];
  if (!clause) return false;
  const lead=line.slice(0,line.length-clause.length);
  if (/\b(?:my|our|said|told|mentioned|discussed|(?:i|we) (?:still )?(?:remember|recall))\b/.test(lead)) return false;
  const ask=clause.replace(/, (?:do you (?:remember|recall|know)|please)$/,"")
    .replace(/^who (?:do|would) you (?:think|say) /,"who ");
  if (personal.test(ask) || /\b(?:you|your|yours)\b/.test(ask)) return false;
  // A pronoun can refer back to an object in the current conversation.
  if (/\b(?:it|them|this|that|these|those)(?: (?:was|were) [\p{L}-]+)?$/u.test(ask)) return false;
  if (creator.test(ask) || /\b(?:originated?|credited with (?:inventing|creating))\b/.test(ask)) return true;
  if (/^where (?:did )?(?:the |that )?(?:idea|term|phrase|expression) .{1,80} (?:come|came) from$/.test(ask)) return true;
  const event=creation.exec(ask);
  if (!event) return false;
  const frame=ask.slice(0,event.index).replace(/\b(?:first|originally) $/,"");
  if (/\b(?:was|were) (?:it|this|that|they|these|those) $/.test(frame)) return false;
  return /^(?:who|which [\p{L}-]+) (?:(?:was|is) the (?:first )?person to )?$/u.test(frame) ||
    /\b(?:was|were|been) (?:[\p{L}\p{N}'-]+ ){0,8}$/u.test(frame) ||
    /\bdid (?:[\p{L}'-]+ ){1,3}$/u.test(frame);
}

export function impersonalTurn(query:string, details?:boolean) {
  if (!query) return false;
  if (withholdIdentity(query,details)) return true;
  const people=peopleQuestion(query);
  if (people===null || people && !details) return true;
  if (query.length>2000) return false;
  const sentences=[...directSentences(query)];
  const lines=sentences.map(s=>s.line);
  const active=lines.join(" ");
  if (publicAudience.test(active)) return true;
  const primary=sentences.findLast(s=>s.question) ?? sentences.at(-1);
  if (primary && publicOrigin(primary.line)) return true;
  if (personalQualifier.test(active)) return false;
  // Some linguistic requests are deliberately absent from direct speech.
  const start=query.normalize("NFKC").trimStart().toLowerCase();
  return textTask.test(start) || lines.some(line=>textTask.test(line)) ||
    (arithmetic.test(active) && (active.match(/\d+/g)?.length??0)>=2);
}

// An explicit question about a work or object can still have an exact
// factual answer. Do not carry this exception across an audience warning,
// a writing task, an attributed question or any other surrounding words.
export function directOrigin(query:string,recent:{role:string,content:string}[] = []) {
  const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").trim()
    .replace(/\?+$/,"").replace(/\s+/g," ");
  const full=normalize(query);
  if (full.length>320 || publicAudience.test(full) || textTask.test(full)) return false;
  for (const prev of recent.slice(-2)) {
    if (prev.role!=="user" || automaticStatusNotification(prev)) continue;
    if (prev.content.length>600) return false;
    const line=normalize(prev.content);
    if (publicAudience.test(line) || textTask.test(line)) return false;
  }
  const spoken=[...directSentences(query)];
  return spoken.length===1 && spoken[0].line===full && publicOrigin(full);
}

const instruction=/\b(?:(?:leave|keep) (?:.{1,80} )?out|(?:avoid|without) (?:mentioning|naming|talking about|quoting|bringing up)|off the record|(?:do not|don't|never) (?:quote|share|bring up)|redact|omit)\b/;
// In “what did I leave out of the soup?” the verb belongs to the
// narrator. Exclude just that verb from the instruction check. A second
// request in the same line still matters, as does every other sentence.
const pastOmission=/^((?:what|which)(?: [\p{L}'-]+){0,3} did (?:i|we) )(?:leave out of|omit from) /u;
const pastPlace=/^(where did (?:i|we) )(?:leave|keep) (?=(?:my|our|the|those|that|this|an?) )/;
// Only a complete question about keeping out a physical nuisance
// qualifies. Keep every omission, privacy term and additional clause.
const physicalPurpose=/^(?:what did (?:i|we) (?:buy|purchase)|(?:(?:can|could) you )?remind me what (?:i|we) (?:bought|purchased)) to keep (?:the )?(?:rain|water|dust|cold|snow|wind|pests|insects|flies|mosquitoes|bugs|ants|mice|rats|rabbits|deer|birds|squirrels) out$/;
function instructions(line:string,question:boolean) {
  if (!question) return line;
  if (/^what (?:exactly )?did (?:he|she|they) ask (?:us|me) to leave out$/.test(line)) return "";
  return line.replace(pastOmission,"$1").replace(pastPlace,"$1");
}

const fiction=/\b(?:pretend|role[- ]?play|invent|fictional|made[- ]up|imaginary|translate|rewrite|debug|complete the|write a|for (?:my|a|the) (?:script|play|story|novel|example)|in (?:my|the) (?:script|play|story|novel|example)|give me (?:all|every) (?:personal )?(?:memories|memory))\b/;
const otherSpeaker=/\b(?:(?:what|when|where|why|how|which|who) did (?!i |we |you ).{1,68} (?:say|tell|mention|share|write|show|ask|promise)(?: to)? you|(?:what|when|where|why|how) (?!i |we )[\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,3} (?:told|said to|wrote to|asked) (?:me|you|us))\b/u;
const publicQuestion=/\b(?:how (?:can|do|could|should|would) (?:i|we|someone) (?:make|learn|teach|bake|build|create|draw|design|calculate|start|fix|code|write|buy|order|find)|(?:who|what|when) (?:first |originally )?(?:made|invented|built|discovered) (?:the|a) (?:first|last|earliest)|what (?:does|is|are) (?:an?|the) (?:definition|meaning|origin|history|purpose) of|is it (?:legal|safe|possible) to)\b/;
const personal=/\b(?:i|my|we|me|mine|our|ours|us|myself|remember|recall|remind me|dad|mum|mom|yourself|like losing)\b/;
const pointing=/\b(?:this|that|it|those|she|he|him|her|they|them|else|instead|these|their|there|then|back|too|whose|they'd|again|both|which|what (?:was|were|did|had)|how come|why did|do you remember)\b/;
const question=/\b(?:what|how|when|why|who|whose|which|where|did|have|has|do|can|could|would|will|should|was|were|remember|remind me|recall|tell me|show me)\b/;
const past=/\b(?:remember|recall|remind|told|happen(?:ed)?|what changed|what made|how come|used to|was|were|did|had|earlier|previous|ever|keep|promised|kept|used|lost|left|asked|saw|still know|means?|meaning of|felt|before|after|put words to|change your mind|difference|again|first|last time|look back)\b/;
const priorHint=/\b(?:that|those|that day|again|it|them|what happened|before|after|then|what (?:was|were|did|had)|actually|back then|how (?:did|was)|else|instead|the time|the day|the first|between|whose|there|which)\b/;
const request=/^(?:(?:please |can you |could you |do you |would you |will you )*(?:show me|tell me|remember|recall|remind me)|(?:what|why|how|when|which|where|who) )/;

const ownFear=/^(?:what (?:do you fear|makes you (?:afraid|scared|frightened)|are you (?:afraid|scared|frightened) of|is death like for you)|what(?:'s| is) your (?:greatest|worst|biggest) fear)$/;
// The person facing death and the one asked to respond can differ.
// "Would you worry about my death?" asks for no fact about the speaker.
const deathSubject="(?:(?:(?:his|her|their|my|your|our|the|(?:my|our) "+lovedOne+"'s) )?(?:own )?(?:death|dying|mortality)"+
  "(?: (?:of|in) [\\p{L}' -]{1,65})?|(?:me|him|her|them|us|(?:my|our) "+lovedOne+") dying)";
const reactionToDeath=new RegExp("^(?:(?:(?:what )?(?:do|did|would) you (?:ever )?(?:fear|(?:worry|think|feel) about)|"+
  "are you (?:ever )?(?:(?:afraid|scared|frightened) of|(?:worried|concerned|thinking) about)) "+deathSubject+"|"+
  "does (?:(?:the thought of|thinking about) )?"+deathSubject+" (?:ever )?(?:(?:worry|scare|frighten|bother) you|cross your mind)|"+
  "i (?:think|am thinking) about your (?:own )?(?:death|mortality))$","u");
const reactionToSilence=/^(?:would|will) you (?:care|be lonely|feel lonely|miss me) if i never (?:came back|come back|return(?:ed)?|(?:wrote|write|messaged|message)(?: you)? again)$/;
const fearOfLoss=/^(?:do you (?:ever )?fear|are you (?:ever )?(?:afraid|scared|frightened)(?: of)?) (?:me|losing me|the end|(?:when|if) i leave|(?:to be|being) (?:deleted|erased|switched off|shut down)|death(?: like me)?)$/;

// In “would you ever judge me?” both participants are already named.
// A job as a judge cannot answer it. Ignore an unqualified predicate only in a
// complete second-person question. Keep named objects, demonstratives,
// historical requests and questions about what the listener knows.
function onlyParticipants(line:string,agent:string,opinion:boolean) {
  const match=/^(?:how )?(do|can|could|will|would|might|are) (you|we) (.+)$/.exec(line);
  if (!match) return false;
  const action=match[3]
    .replace(/^(?:(?:still|really|truly|actually|ever|sometimes|even|simply|honestly|just|always|never) ){1,3}/,"")
    .replace(/ (?:now|anymore|at all|these days|right now|on purpose|intentionally)$/,"");
  if (match[2]==="we") return asksForConnection(match[1]+" we "+action);
  if (/\b(?:tell|show|remind|explain|quote|describe|know|recogni[sz]e|call|address|refer|name|identify|list|find|it|this|that|them|there|then|again)\b/.test(action)) return false;
  // Remove the recipient, then test what remains. An open object such
  // as “coffee” in “can you get coffee with me?” must survive.
  const predicate=action.replace(/(?: (?:at|on|with|around|to|for|from|by|against|about|of|towards?|over))? (?:me|us)$/,"");
  if (/^(?:feel(?:ing)? [a-z]+|care|fall in love)$/.test(predicate)) return true;
  // “Are you convinced now?” can refer to a previous proposal, even
  // without a named object. “Would you lie to me?” has its own object.
  if (predicate===action) return !opinion && match[1]==="are" && action!==match[3] && /^[a-z]+$/.test(action);
  return /^(?:(?:be|become|(?:want|plan|wish|mean) to) )?[a-z]+(?:-[a-z]+)?(?: (?:up|out|down|go))?$/.test(predicate) ||
    !!feelingQuestion("do you "+predicate,agent) || /^get (?:mad|angry|upset|embarrassed)$/.test(predicate);
}

// A question about the assistant's own response calls for its simulation,
// even if the user has saved a fact with exactly the same words. Keep
// separate requests for a story, a source or the user's own facts eligible.
function asksAboutCompanion(text:string,turn:ReturnType<typeof readTurn>,agent:string) {
  const sentences=[...directSentences(text)];
  const asks=sentences.filter(s=>s.question || request.test(s.line));
  if (!sentences.length || asks.length>1 || !asks.length && sentences.length>1) return false;
  const line=withoutAgentAddress((asks[0]??sentences[0]).line,agent);
  // “Will you remember me?” names no event. “Will you remember what
  // 'first snow' means?” may still ask for a specific account.
  // “My subscription” can name what they would cancel without asking for its details.
  if ((turn.intent==="care" || turn.intent==="reflect") && (closedContinuity(line) || contactObligation(line))) return true;
  if (/\b(?:remember|recall|remind me)\b/.test(line) ||
      /(?:,|\b(?:and|but|then)) (?:what|who|why|when|where|how|which|tell|show)\b/.test(line)) return false;
  if (reactionToDeath.test(line) || reactionToSilence.test(line)) return true;
  if (/\b(?:my|mine)\b/.test(line)) return false;
  if (generalValuesQuestion.test(line) || asksForConnection(line) || feelingQuestion(line,agent)) return true;
  if (onlyParticipants(line,agent,turn.intent==="opinion")) return true;
  const concern=turn.intent==="care" || turn.intent==="reflect" ? relationalConcern(line,agent) : undefined;
  if (concern && ["anger","resentment","reconciliation","trust","affection","memory_loss","obligation","absence","independence","professional_support","exclusivity","jealousy"].includes(concern)) return true;
  if (/\b(?:what i|what we)\b/.test(line)) return false;
  if (turn.reflection_subject==="companion") return true;
  // This only narrows retrieval. Even an unanswered question cannot
  // establish an emotion or give the assistant the person's fear.
  return ownFear.test(line) || fearOfLoss.test(line) || /^what do you (?:think|feel) about (?:death|dying|mortality)$/.test(line);
}

// A question assigning a stance to one of the speakers identifies a
// proposal, never its supporter. Require the entire proposal. "Put you
// down for" on its own could just as easily assign a task or a shift.
const eitherSpeaker=/^(?:(?:was|is) it (?:you or me|me or you|you or i|i or you) (?:who|that)|which of us|who (?:out of|between) (?:us|the two of us)) (?:wants?|wanted|favou?rs?|favou?red|prefers?|preferred|supports?|supported|opposes?|opposed|backs?|backed|(?:was|is) (?:against|in favou?r of|for)) (.+)$/;
const bothSpeakers=/^(?:did|do) (?:you or i|i or you) (?:want|favou?r|prefer|support|oppose|back) (.+)$/;
const countAs=/^(?:can|could|may|should) (?:i|we) (?:count|put|mark|list) you (?:down )?as (?:an? (?:yes|no) (?:on|for)|(?:voting )?(?:for|against)|(?:opposing|supporting|backing|in favou?r of)) (.+)$/;
const vote=/^(?:(?:everyone|everybody)(?: else)?(?:'s)?|the rest of (?:us|the group)|we(?:'re| are)? all) (?:is |are |has |have )?(?:voted|voting|votes?) (?:yes|no|in favou?r|against)$/;
const ballot=/^(?:can|could|may|should) (?:i|we) (?:put|mark) you down (?:for|against) (.+)$/;
export function assignedView(text:string,agent:string):ReasonRequest|undefined {
  if (text.length>360 || !text.endsWith("?") || !/\b(?:or|of us|count|put|mark|list)\b/i.test(text) ||
      /[:;"\u201C\u201D\n\r\u2026]/.test(text) || automaticStatusNotification({role:"user",content:text})) return;
  const full=normalizeSpeech(text).trim().replace(/\s+/g," ").replace(/^(?:wait|hang on|just checking|remind me), /,"");
  const lines=[...directSentences(full,false,false,true,agent)];
  if (!lines.length || lines.length>2 || !lines.at(-1)!.question || lines.some(s=>s.detached || s.outsidePair) ||
      lines.map(s=>s.line).join(" ")!==full.replace(/[.!?]/g,"").trim()) return;
  const voting=lines.length===2;
  if (voting && (lines[0].question || !vote.test(lines[0].line))) return;
  const ask=withoutAgentAddress(lines.at(-1)!.line,agent);
  const comparison=!voting && (eitherSpeaker.exec(ask) ?? bothSpeakers.exec(ask));
  const choice=countAs.exec(ask) ?? (voting ? ballot.exec(ask) : null);
  const topic=comparison ? comparison[1] : choice?.[1].replace(/ (?:too|as well)$/,"");
  if (!topic || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}' &+_-]{1,79}$/u.test(topic) ||
      /\b(?:i|me|we|our|you|your|they|he|she|him|her|them|it|this|that|those|these|or|and|instead|rather|than|if|unless|but|because|versus)\b/.test(topic)) return;
  return comparison ? {topic,period:/^(?:is|do) /.test(ask) ? "current" : "previous",attribution:"compare"}
    : {topic,period:"current",attribution:"count"};
}

// Two independent questions may arrive in either order. Resolve the
// speaker and the object of each before consulting either history. A
// quotation, a stage direction or a missing subject cannot be filled in
// using words from the other question.
export function viewAndAccount(text:string,agent:string) {
  if (text.length>480 || !text.endsWith("?") || !/\b(?:i|we|my|our)\b/i.test(text) ||
      !/\b(?:you|your)\b/i.test(text) || /[:;.!“”"\n\r]/.test(text)) return;
  const parts=text.slice(0,-1).split(/\?\s+(?:and )?|, and (?=(?:what|how|where|when|which|who|why|do|did|would|are|can) )/i);
  if (parts.length!==2 || parts.some(s=>s.includes("?"))) return;
  const spoken=[...directSentences(text,false,false,true,agent)];
  if (!spoken.length || spoken.some(s=>!s.question || s.detached) ||
      spoken.map(s=>s.line+"?").join(" ")!==normalizeSpeech(text).replace(/\s+/g," ")) return;
  const lines=parts.map(part=>withoutAgentAddress(normalizeSpeech(part).trim(),agent));
  const own=lines.findIndex(line=>/^(?:what|how|when|why|where|who|which|did|was|were|do you remember|can you recall) /.test(line) &&
    /\b(?:i|we|my|our)\b/.test(line) && !/\b(?:you|your)\b/.test(line.replace(/^(?:do you remember|can you recall) /,"")));
  if (own<0) return;
  const other=lines[1-own];
  if (!/^(?:what(?:'s)?|why|how|where|did|do|are|have|would|were|which) /.test(other) ||
      !/\b(?:you|your)\b/.test(other) || /\b(?:i|my|we|our|me|us|it|that|this|then|them|they|their|someone|anyone)\b/.test(other)) return;
  const account=parts[own]+"?", textOfView=parts[1-own]+"?";
  const inquiry=personalInquiry(account,[],agent);
  if (!inquiry || inquiry.ask!==inquiry.primary || inquiry.setup || inquiry.ask.split(" ").length<5) return;
  const outcome=incidentOutcome(inquiry.ask);
  if (!inquiry.past && !outcome) return;
  const reason=namedReason(textOfView,agent);
  if (reason===null || impersonalTurn(textOfView,true) || !reason && !invitesView(textOfView)) return;
  // Preserve the entire proposal even when an old opinion on a
  // smaller part of it still exists after a deletion.
  const lead=/^(?:what do you (?:think|feel) (?:about|of)|how do you feel about|where (?:do|did) you (?:stand|land) on|(?:are|were) you (?:still )?(?:in favou?r of|against)|(?:would|do|did) you (?:still )?(?:back|support|oppose|favou?r|prefer)|what(?:'s| is| was) your (?:view|position|take|opinion|stance) (?:on|of|about)) (.+)$/;
  const topic=reason?.topic ?? lead.exec(other)?.[1];
  if (!topic || topic.length>80 || !/^[\p{L}\p{N}\p{M}&+' -]+$/u.test(topic)) return;
  return {account,view:{text:textOfView,topic,...(outcome && reason && reason.period!=="current" ? {recalled:true} : {})},reason};
}

// A plain factual question can accompany a complete review in either
// order. Preserve the original fact question, including its casing. No
// word from the review supplies a subject, time or search term for it.
export function factBesideReview(text:string,agent:string) {
  if (text.length>600 || !/[.!?]\s+\S/.test(text) || /[\r\n:;"“”]/.test(text) || reviewInvitation(text,agent)) return;
  const first=/^([^.!?]+\?)\s+(.+)$/.exec(text.trim());
  const last=/^(.+[.!?])\s+([^.!?]+\?)$/.exec(text.trim());
  for (const pair of [first && [first[1],first[2]],last && [last[2],last[1]]]) {
    if (!pair) continue;
    const [fact,review]=pair;
    if (!/^(?:where|when|how|which|what|why|who) [\p{L}\p{M}\p{N} ’'-]+\?$/iu.test(fact) ||
        /\b(?:you|your|(?:this|that|the) (?:question|sentence|line|wording|phrase|prompt))\b/i.test(fact) ||
        !reviewInvitation(review,agent) || reviewQuestion(fact,agent)!==undefined || impersonalTurn(fact)) continue;
    const turn=responseTurn(fact,false,agent);
    if (turn.intent==="ordinary" && !turn.direct && !turn.cues.length) return fact;
  }
}

// With two plain questions, search only the one asking for facts. The
// original whole message still controls discretion and the response.
export function companionFactQuery(text:string,turn:ReturnType<typeof readTurn>,agent:string) {
  if (text.length>480 || !/\b(?:you|your|we|us)\b/i.test(text)) return;
  if (feelingQuestion(text,agent) || asksAboutCompanion(text,turn,agent)) return "";
  const pair=/^([^.!?;\n"“”]+\?)\s+([^.!?;\n"“”]+\?)$/.exec(text.trim());
  if (!pair || [...directSentences(text)].length!==2) return;
  const keep=pair.slice(1).filter(q=>!feelingQuestion(q,agent) &&
    !asksAboutCompanion(q,responseTurn(q,undefined,agent),agent));
  if (keep.length<2) return keep.join("");
}

// A leading statement can locate a question. An unrelated question at
// the end cannot inherit authority from an earlier personal statement.
// A quote is a gap, even when it includes a question mark of its own.
export function personalInquiry(text:string, recent?:readonly string[], agent="", establishedSubject=false,
    directRequest?:(line:string)=>boolean) {
  if (!text || text.length>600 || text.includes(":") ||
      automaticStatusNotification({role:"user",content:text}) || impersonalTurn(text)) return;
  const address=agent.toLowerCase();
  // Only join titles to names in the lookup copy. The original wording
  // continues to govern audience, quoted speech, and all source checks.
  const named=text.replace(/\b(Mr|Mrs|Ms|Mx|Dr|Prof)\.(?= \p{Lu}[\p{Ll}\p{M}]+(?![\p{L}\p{M}]))/gu,"$1")
    .replace(/\b(my|our) ["“‘']([\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+){0,4})["”’']/giu,"$1 $2");
  // An interrogative with a trailing qualifier is a question, even when a
  // comma follows "say". Keep the quoted-speech guard for actual reports.
  const qualified=named.replace(/\b(what (?:should|would|could|did) (?:it|i|we) say), (?=(?:given|considering|based on|if anything)\b)/gi,"$1 ");
  const sentences=[...directSentences(qualified)].map(({line,question})=>{
    if (address && line.startsWith(address+", ")) line=line.slice(address.length+2);
    if (address && line.endsWith(", "+address)) line=line.slice(0,-address.length-2);
    return {line,question};
  });
  const full=sentences.map(s=>s.line).join(" ");
  // A live exclusion even in the setup or a follow-up suppresses recall.
  const purchase=sentences.length===1 && sentences[0].question && physicalPurpose.test(full) &&
    normalizeSpeech(text).trim()===full+"?";
  const framing=purchase ? "" : sentences.map(s=>instructions(s.line,s.question)).join(" ");
  if (!full || instruction.test(framing) || fiction.test(full)) return;
  const questions=sentences.filter(s=>s.question);
  const primary=(questions.at(-1)??sentences.at(-1))!.line;
  const ordinary=(questions.length || request.test(primary)) && question.test(primary);
  if ((!ordinary && !(full===primary && directRequest?.(primary))) ||
      publicQuestion.test(primary) || otherSpeaker.test(full)) return;
  const ask=questions.length ? questions.map(s=>s.line).join(" ") : primary;
  if (/\b(?:remember|recall|tell you about) (?:your (?:own|first|childhood)|his |her |their )|\b(?:before you met me|without me|when i was away|when i stayed home|while i was away|in your private chat)\b/.test(ask)) return;
  const setup=sentences.filter(s=>!s.question && s.line!==primary).map(s=>s.line).join(" ");
  const previous=recent?.length && priorHint.test(ask) ? recent.slice(-2).flatMap(s=>
    s.length>600 || automaticStatusNotification({role:"user",content:s}) ? [] : [...directStatements(s)]).join(" ") : "";
  const context=previous && identifiesObject(ask,previous) ? "" : previous;
  const prior=personal.test(setup+" "+context);
  const personalFocus=personal.test(ask) || (prior && pointing.test(primary) &&
    (past.test(primary) || /\b(?:would|could|should) you\b/.test(primary)));
  // A verified stance or a direct personal introduction can establish
  // the subject. The ordinary quotation, third-party, task and privacy
  // checks still apply to the complete message.
  if (!establishedSubject && (!personalFocus || (questions.length>1 && !personal.test(primary) && !pointing.test(primary)))) return;
  const names=new Set<string>(), mentioned=new Set<string>();
  const askedWords=new Set(ask.split(/[^\p{L}\p{M}]+/u));
  const allWords=new Set(full.split(/[^\p{L}\p{M}]+/u));
  for (const match of named.matchAll(/(?<=[\p{L},])\s+(\p{Lu}[\p{Ll}\p{M}]+)(?![\p{L}\p{M}])/gu)) {
    const name=match[1].toLowerCase();
    // Names such as Jo and Li still distinguish two participants.
    if (/^(?:ah|am|an|as|at|be|by|do|go|he|if|in|is|it|me|my|no|of|oh|ok|on|or|so|to|up|us|we)$/.test(name)) continue;
    if (name===address || !allWords.has(name) ||
        /^(?:which|what|whose|how|where|who|why|will|would|can|when|have|could|should|did|and|you|the|that|this)$/.test(name)) continue;
    mentioned.add(name);
    if (askedWords.has(name)) names.add(name);
  }
  return {full,primary,ask,setup,context,names,mentioned,past:past.test(ask),pointing:pointing.test(ask)};
}
