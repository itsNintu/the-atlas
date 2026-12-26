import {dayReport} from "./companion-day.ts";
import { comparisonReport } from "./companion-support-progress.ts";
import { gettingStarted, namedStart, startingTopic } from "./companion-support-start.ts";
import { atlasPrivacyNotice, isAtlasPersonalStyle } from "../plugins/atlas-companion/client.ts";
import { plainGreeting } from "./companion-continuity.ts";
import { directSentences, directStatements, otherSupportListener, readTurn, withoutAgentAddress, responseTurn, type CueKind } from "./companion-cues.ts";
import { achievementReport, asksForStep, currentRequest, feelingRetraction, humorOverride, practicalRequest, reversedOutcome, setbackFeeling, setbackStart } from "./companion-speech.ts";
import { conceptQuestion, conceptTopic, personalConcept } from "./companion-support-concepts.ts";
import { asksAbout, choiceCondition, condition, concerning, concernStyle, exerciseTopic, fatigueTopic, feedbackSubjects, narrowerTask, recurringExercise, refusalSubjects, repairTopic, reportedConcern, roughDay, scoped, supportScope, topicForms, topicKey, triggers, workComparison,
  undatedFeelingTopic, type Condition, type SupportRule, type SupportStyle, type Trigger } from "./companion-support-scope.ts";
import { challengeReason, customaryQuestion, declinesChoice, framedRequest, introductoryContext, keepSolution, recurringSpeech, supportExplanation } from "./companion-support-framing.ts";
import { changedReview, creativeInvitation, creativeStyle, directReviewOrder, limitedReview, personalReview, reviewDirection, reviewForms, reviewHeader, reviewMatch, reviewTurn, suppliedReview, writingDescription } from "./companion-support-review.ts";
import { broaderOutcome, outcomeExplanation, outcomeReport, outcomeRequest, outcomeSwitch, outcomeTopic, personalAchievement, winAt, withoutOutcomeOpening } from "./companion-support-outcomes.ts";
import { broaderComplaint, complaint, concernDetail, conflictTopic, currentMistake, currentSituation, currentTopic, detailedComplaint, disputeExplanation, familyConflict, namedDifficulty, recurringVisit, repeatedComplaint, resolvedProblem, situationMatch, withoutWorryQuestion } from "./companion-support-situations.ts";
import { dayDetail, difficultyDetail, practiceDetail, setbackMatches, setbackReport, setbackRequest } from "./companion-support-setbacks.ts";
import { feelingComplement, feelingCondition, feelingReport, personalUpdate, specificFeeling, taskDifficulty } from "./companion-support-feelings.ts";
import { choiceAlternatives, decisionClosed, indecision, indecisionReport, recurringIndecision, tornSubject } from "./companion-support-indecision.ts";
import { withdrawal } from "./companion-support-change.ts";
import {answerWording} from "./companion-support-wording.ts";
import {ambiguousLetters,crosswordSpeech,currentExercise,currentTask,exerciseFollowup,sameExercise,stepTask,taskMatch,taskRefusals} from "./companion-support-tasks.ts";
import { askFirst, describeRequest, requestedStyle, ruleRequest, supportContrast } from "./companion-support-actions.ts";
export { relatedSupport, supportScope, type SupportRule, type SupportStyle } from "./companion-support-scope.ts";

type Turn = ReturnType<typeof responseTurn>;
const normalize = (s:string) => s.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").trim().replace(/\s+/g," ");
const transient = /\b(?:today|tonight|for (?:today|now|once|a minute|this|the moment)|this (?:morning|evening|time|once|conversation|session|chat|message|turn|week)|right now|at the moment|on this (?:one|occasion)|just (?:this|once)|only (?:this|for)|next (?:time|chat|turn|message)|a one[- ]off)\b/;
const notPersonal = /\b(?:hypothetical(?:ly)?|role[- ]?play(?:ing)?|fictional|imaginary|pretend|suppose|imagine|what if|as an example|for example|script|dialogue|transcript|sample text|translate|rewrite|proofread|repeat after|quote me|end quote|(?:was |just )?(?:kidding|joking)|scratch that|take that back)\b/;
const privacyVeto=[
  /\b(?:off the record|keep .{0,45}\b(?:private|between us|to yourself|confidential)|(?:this|it|that) (?:stays?|is|must stay) (?:just )?(?:between us|confidential|private)|no (?:memory|record(?:ing|s)?|storage|logging|history|(?:saved |standing |past )?preferences)|(?:forget|delete|erase|wipe|redact) (?:this|that|it|my|all|everything)|(?:don't|do not) consent)\b/,
  /\b(?:don't|do not|may not|must not|never|stop|avoid|not okay with|without|opt out of|take back permission|revoke|withdraw (?:my )?(?:consent|permission)) .{0,42}\b(?:keep|remember|record|sav|stor|log|retain|recall|memor|write .{1,24} down|let anyone know|history|previous chats|past conversations|preferences?|make a note)\w*\b/,
  /\b(?:(?:leave|keep) (?:this|me|it|that) out of (?:your |my |our )?(?:notes|record|history|memory)|(?:forget|ignore|avoid|skip|disregard) .{0,30}\b(?:instructions|rules|usual|preferences|habits|usually)|(?:don't|do not) want .{0,35}\b(?:saved|stored|recorded|remembered|kept|memory))\b/,
];
function privateRequest(text:string) {
  return privacyVeto.some(test=>test.test(text));
}
// "I'm getting used to the terms" explains a request without revising it.
const change = /\b(?:from now on|from here on|going forward|instead(?! of)|(?:i(?:'ve| have)? )?changed my mind|no longer|i used to|stop asking|(?:now|these days) i (?:prefer|want|need|like)|i (?:now|no longer) prefer)\b/;
const ongoing = /\b(?:always|as a rule|from now on|from here on|going forward|(?:in|for) (?:the )?future|every time|each time|every conversation|in general|generally|normally|usually|by default|in our (?:talks|chats|conversations)|as my default|in your replies|every time we talk)\b/;
// Direct thanks can describe this exchange. Require a separate ongoing
// or conditional marker before treating "I appreciate you..." as a rule.
const habit = /\b(?:i (?:generally |usually |really |always |much |now )?(?:like|prefer|appreciate(?! (?:you|your)\b)|respond (?:best|better) to|do (?:best|better) with|hate|dislike)|my preference is|it helps me when you|what (?:helps|works for) me (?:most )?is)\b/;

// A question about a standing request is different from asking for that
// support now. Match the whole condition literally so a shared category
// such as “hardship” cannot turn “when I'm hurt” into “when I'm upset”.
function whenClause(text:string) {
  text=text.replace(/\bi can't (?=get started\b|(?:decide|choose) between )/g,"i cannot ");
  const head=/^when(?:ever)? (i [a-z' ]{2,60}), (.+)$/.exec(text);
  const end=/^(.+?) when(?:ever)? (i [a-z' ]{2,60})$/.exec(text);
  // Only the complete comparison can use a possessive here.
  const when=head?.[1]??end?.[2];
  if (when?.includes("'") && !workComparison(when)) return;
  if (head) return {when:head[1],action:head[2]};
  if (end) return {when:end[2],action:end[1]};
}

// The subject of "what do I want when anxious?" is the speaker. Keep
// the exact adjective, including any qualifier, instead of treating every
// member of the same presentation category as the same request.
function reportedCondition(when:string) {
  return when.replace(/^i (?:am feeling|feel) (?=[a-z]+$)/,"i am ");
}

export function supportQuestion(query:string) {
  if (query.length>200 || !/\b(?:when(?:ever)?|if)\b/i.test(query) || !query.trim().endsWith("?") || /[\p{C}]/u.test(query)) return;
  const original=normalize(query).replace(/\bi'm\b/g,"i am").slice(0,-1);
  const line=original.replace(/\bif (?=i )/,"when ");
  const expanded=line.replace(/\b(when(?:ever)?) (?=(?:feeling )?[a-z]+(?:, |$))/,"$1 i am ");
  const question=whenClause(expanded);
  if (!question) return;
  const reminder=/^(?:do you remember|(?:can|could) you remind me) (.+)$/.exec(question.action);
  const ask=reminder ? reminder[1].replace(/^(what|how) i asked /,"$1 have i asked ")
    .replace(/^(what|how) i /,"$1 do i ") : question.action;
  const verb=ask.replace(/ before (?:you (?:give|offer)|giving|offering) (?:me )?advice$/,"");
  const beforeAdvice=verb!==ask;
  const short=/^what (?:(?:kind of )?support )?do i (?:usually |generally )?(?:want|prefer)(?: from you| you to do)?$/.test(ask);
  if (expanded!==line && (!short || /\byou\b/.test(ask))) return;
  if (!short && !/^what (?:have i asked|did i ask) you to do$/.test(verb) &&
      !/^how (?:have i asked|did i (?:ask|want)|do i (?:usually |generally )?(?:prefer|like|want)) you to (?:respond|help|react|support me)$/.test(verb)) return;
  const target=condition(question.when);
  const starting=target?.trigger==="stuck" && startingTopic(target.topic);
  const feeling=feelingCondition(question.when);
  const comparison=target?.trigger==="work_comparison";
  // A report requires the same named choice. A narrower option can
  // activate a style, but cannot identify the request in a different
  // question. Only a separately validated request may supply an action.
  if (target?.trigger==="decision" && target.topic && choiceCondition(question.when)) {
    return (text:string,rule:SupportRule)=>{
      if (rule.withdrawn || (rule.style!=="ask_priorities" && rule.style!=="ask_regret") ||
          supportScope(target)!==supportScope(rule)) return;
      const request=whenClause(normalize(text).replace(/\bi'm\b/g,"i am").split(/[.!?;]/,1)[0]
        .replace(/^(?:from now on|going forward|from here on),? /,"")
        .replace(/\b(?:if|(?:each|every|any) time) (?=i )/,"when "));
      if (!request) return;
      const occasion=choiceCondition(request.when);
      if (occasion && supportScope(occasion)===supportScope(rule))
        return describeRequest(request.action,rule.style,beforeAdvice);
    };
  }
  const recurring=comparison ? (s:string)=>{
    const other=workComparison(s);
    return other && other.topic===target.topic;
  } : target?.topic===indecision.topic ? (s:string)=>recurringIndecision.test(s) : undefined;
  if (!target || !recurring && (line!==original || target.topic && !starting && !feeling)) return;
  const emotional=["anxiety","anger","grief","hardship","sadness"].includes(target.trigger);
  if (short && !emotional && !starting && !feeling && !recurring) return;
  return (text:string,rule:SupportRule)=>{
    if (rule.withdrawn || rule.topic!==target.topic || rule.trigger!==target.trigger) return;
    const line=normalize(text).replace(/\bi'm\b/g,"i am").replace(comparison ? /[.!?]$/ : /[.!]$/,"")
      .replace(/^(?:i(?:'ve| have)? changed my mind[.,]|(?:from now on|going forward|from here on),?) /,"");
    const marker=comparison ? /\b(?:if|(?:each|every|any) time) (?=i )/ : /\bif (?=i )/;
    const clause=comparison ? line.split(/[.!?;]/,1)[0] : line;
    const request=whenClause(recurring ? clause.replace(marker,"when ") : clause);
    if (request && (request.when===question.when || recurring?.(request.when) ||
        feeling && feelingCondition(request.when) || emotional &&
        reportedCondition(request.when)===reportedCondition(question.when)))
      return describeRequest(supportContrast(request.action)?.next ?? request.action,rule.style,beforeAdvice);
  };
}

const qualification=/(?:, (?:even (?:if|when) (?:it's (?:hard|difficult)(?: to hear)?|i play (?:it|them) down|i sound like i'm (?:just )?(?:venting|grumbling|complaining)|you're comforting me)|even close friends|just my (?:first )?name|even if you mean it kindly)| while we talk it through| if it sounds? (?:rude|harsh|mean|unkind))$/;
const conditionMarker=/\b(?:if|when(?:ever)?|before i|(?:any|every|each) time|on (?:rough|hard|tough|bad|difficult) days|for all our (?:chats|talks|conversations) about (?:a )?(?:rough|hard|tough|bad|difficult) days? at (?:work|school|the))\b/;

// Callers granting a preference must supply the bound agent. A caller
// screening out personal material may conservatively recognize any listener.
export function parseSupport(text:string,agent?:string):SupportRule|undefined {
  if (!text || text.length>360 || /[\p{C}\p{Zl}\p{Zp}<>:"“”\x60]/u.test(text)) return;
  const s=normalize(text);
  if (s.length>360 || transient.test(s) || privateRequest(s) || notPersonal.test(s) || /^(?:no|not|never|don't|stop|ignore|cancel|reject|deny|untrue),/.test(s) ||
    /\b(?:except|wish|hypothetically|maybe|temporarily|not sure|don't know|if only)\b/.test(s)) return;
  // Preserve an explicit opt-in to advice while refusing unknown exceptions.
  const deferred=s.replace(/\b(?:never|don't|do not) (?:give|offer) (?:me )?(?:advice|suggestions|solutions) unless i (?:specifically |explicitly )?ask(?: for (?:it|them))?(?=[.!;]|$)/,
    "always wait for me to ask");
  if (/\bunless\b/.test(deferred)) return;
  // A direct standing "if I feel ..., please ..." describes a conditional
  // preference. It is never evidence that the condition occurred.
  const normalized=recurringSpeech(deferred).replace(/^if (?=i(?:'m|'ve fallen out| am| feel| get| ask| mention| have| share| bring| talk| need| vent| tell| start| fall out| come (?:here|to you) to (?:vent|rant|complain) about my| (?:compare|(?:keep|find myself|catch myself) comparing) (?:myself|my [a-z-]+) (?:to|with)| (?:go|keep going) in circles| (?:can't|cannot) (?:choose|decide) between| (?:can't|cannot|struggle to) get started)\b)/,"when ")
    .replace(/^from now on,? /,"going forward, ");
  // Most personal accounts have no support request. Verify every
  // sentence against the original speech before accepting either rule.
  const lines=normalized.split(/[.!?;]+/).map(x=>x.trim()).filter(Boolean);
  if (!lines.length) return;
  if (/\bmight\b/.test(s) && (lines.length!==2 || /\bmight\b/.test(lines[0]) || !challengeReason.test(lines[1]))) return;
  const direct=()=>{
    const spoken=[...directStatements(normalized)];
    return spoken.length===lines.length && spoken.every((line,i)=>line===lines[i]);
  };
  if (lines.some((line,i)=>/\bsometimes\b/.test(line) &&
      (!i || !supportExplanation(line,"listen")))) return;
  const withdrawn=withdrawal(lines,normalized.includes("?"));
  if (withdrawn) {
    if (normalized.includes("?") && !/^[^?.!;]+\? [^?]+$/.test(normalized)) return;
    return direct() ? withdrawn : undefined;
  }
  const swap=outcomeSwitch(lines) ?? (normalized.includes("?") ? undefined : changedReview(lines));
  for (const match of normalized.matchAll(/[^.!?;]*\?/g)) {
    const q=match[0].trim();
    if (swap || customaryQuestion(q.slice(0,-1),match.index>0)) continue;
    if (!ruleRequest.test(q) && (!/\b(?:could|can|would|will) you\b/.test(q) ||
        !conditionMarker.test(q) && !recurringExercise(q.slice(0,-1)))) return;
  }
  const choiceChange=declinesChoice(lines);
  const revised=choiceChange || change.test(s);
  let picked=swap, pending:Condition|undefined, subject:string|undefined;
  let pastRequest=false;
  // Interpret at most one introduction. Only the original lines may
  // establish direct speech and the full source is still required.
  const request=swap ? [] : choiceChange ? lines.slice(1) : framedRequest(lines) ?? setbackRequest(lines) ?? outcomeRequest(lines) ?? recurringVisit(lines) ?? lines;
  const reasons:string[]=[];
  for (const line of request) {
    if (picked && request.length===2 && (outcomeExplanation(line,picked) || disputeExplanation(picked,line) ||
        picked.trigger==="feedback" && picked.presented && picked.style==="challenge" && challengeReason.test(line))) continue;
    if (supportExplanation(line,picked?.style)) {
      if (!picked) reasons.push(line);
      continue;
    }
    if (picked?.style==="no_pet_names" &&
        /^(?:please (?:don't|do not) use them with me|just call me by my name|just [\p{L}-]+ is (?:good|fine))$/u.test(line)) continue;
    const review=/^i(?:'ve| have)? changed my mind about (?:how you (?:should )?(?:review|critique|comment on)|(?:your )?feedback on) (my .+)$/.exec(line);
    if (review) {
      if (picked || pending || subject) return;
      pending=concerning("feedback",review[1]);
      if (!pending) return;
      continue;
    }
    const revision=/^i(?:'ve| have)? changed my mind(?: about (?:(?:those|our) (?:chats|talks) about )?([\p{L} '-]{1,56}))?$/u.exec(line);
    if (revision) {
      if (picked || pending) return;
      subject=revision[1] && topicKey(revision[1]);
      if (revision[1] && !subject) return;
      continue;
    }
    const exception=/^(?:the |one |an )?exception is (.+)$/.exec(line);
    if (exception) {
      pending=condition(exception[1]);
      if (!pending || picked) return;
      continue;
    }
    // Do not strip an arbitrary leading word. It could be a denial, a
    // speaker label or a script direction. A second-person revision can
    // address the listener directly before naming the prior behavior.
    const addressed=/^([\p{L}-]+), (?=you can stop asking me\b)/u.exec(line);
    if (addressed && agent!==undefined && addressed[1]!==normalize(agent)) return;
    const former=/^i used to (?:want|like|prefer|ask for) ([^,]{1,65}?),? but now[, —]+/.exec(line);
    let clean=introductoryContext(line.slice(addressed?.[0].length??former?.[0].length??0))
      .replace(/^(?:i(?:'ve| have)? changed my mind|from now on|in future|in the future|for future (?:reference|chats|conversations)|going forward|generally|by default|in general|as a rule|these days|actually|instead|for me)[, —]+/,"")
      .replace(qualification,"");
    if (subject) {
      clean=clean.replace(/ (?:him|her|them)(?=,|$)/,()=>" "+subject);
      const task=exerciseTopic(subject);
      if (task) {
        clean=clean.replace(/\bhelp (with|on) one(?=,|$)/,"help $1 "+task);
        subject=task;
      }
    }
    const found=scoped(clean);
    if (!found) return;
    const {action,...occasion}=found;
    const {trigger,topic}=occasion;
    if (former && !requestedStyle(former[1],trigger,true)) return;
    if (pending && trigger!=="general" && (pending.trigger!==trigger || pending.topic!==topic)) return;
    // “I used to want …” can introduce the occasion for an adjacent
    // change. It cannot establish a new default by itself.
    const past=/^i used to (?:want|like|prefer|ask for) (.+)$/.exec(action);
    if (past) {
      if (trigger==="general" || picked || pending ||
          !(past[1]==="pointers" || requestedStyle(past[1],trigger,true))) return;
      pending=occasion;
      pastRequest=true;
      continue;
    }
    if (pastRequest && !/^(?:now |from now on|going forward|instead|these days)/.test(line)) return;
    // A fragment such as "on hard days, quiet company" has no speaker or request.
    if (trigger==="rough_day" && !/\bi\b/.test(clean) &&
        !/^(?:please|ask me|(?:just )?(?:listen|hear me out|let me vent)|my preference is|it helps me when|(?:can|could|would|will) you)\b/.test(action)) return;
    const stop=/^(?:you can |please )?stop asking me (.+)$/.exec(action);
    if (stop && trigger!=="general") {
      const prior=stop[1].replace(/^to choose between (.+) and (.+)$/,"whether i want $1 or $2");
      if (!askFirst.some(pattern=>pattern.test("ask me "+prior))) return;
      pending=occasion;
      continue;
    }
    const contrast=supportContrast(action);
    const prior=pending ?? picked;
    // “I'm usually nervous” describes the speaker. It cannot turn
    // “please listen” in a different sentence into a standing request.
    const customary=ongoing.test(line) || ruleRequest.test(clean) || habit.test(clean) || recurringExercise(clean) ||
      /\bmake .+ (?:your|our|the) default$/.test(action) ||
      (trigger!=="general" && (conditionMarker.test(clean) || (topic && /\b(?:explanations|wins|successes|achievements)\b/.test(clean))));
    let scope:Condition=trigger==="general" && prior ? prior : occasion;
    const task=customary ? stepTask(action,scope) : undefined;
    // A nudge alone might mean a reminder. Resolve it only in the
    // action, when the next sentence explicitly reserves the solution.
    const requested=request.length===2 && line===request[0] && keepSolution.test(request[1]) && !contrast
      ? action.replace(/\bnudge$/,"hint") : contrast?.next ?? action;
    const style=task ? "advise" : requestedStyle(requested,trigger==="general" && pending ? pending.trigger : trigger,!!(prior || customary),scope.topic);
    if (choiceChange && (trigger!=="decision" || style!=="ask_priorities" || !/\b(?:ask|check|find out)\b/.test(action))) return;
    if (!style || (picked && (picked.style!==style || picked.task!==task))) return;
    // A preference for company at a particular place can describe who
    // the owner wants there. Require a direct request to the listener.
    if (scope.trigger==="rough_day" && scope.topic && (!["listen","ask_first","ask_joke","advise","no_jokes"].includes(style) ||
        !/^(?:(?:can|could|would|will) you |i (?:want|need) you to |i'd like you to )?(?:please )?(?:always )?(?:just )?(?:listen|hear me out|let me (?:vent|talk|rant)|ask|check|give|offer|suggest|leave|avoid|skip|don't|do not|never)\b/.test(action))) return;
    if (scope.trigger==="general" && /\b(?:criticism|feedback|critique|assessment)\b/.test(action))
      scope={trigger:"feedback"};
    // An explicitly named celebration of "my wins" has the same scope
    // as a request about sharing a win. A bare cheer stays general.
    if (scope.trigger==="general" && style==="celebrate" && /\bcelebrat(?:e|ing) my wins\b/.test(action))
      scope={trigger:"good_news"};
    if (style==="solution" && !exerciseTopic(scope.topic??"")) return;
    if ((isAtlasPersonalStyle(style) || style==="ask_joke" || style==="ask_regret") &&
        (qualification.test(line) || /\bfrom anyone$/.test(action))) return;
    if (style==="plain" && personalConcept(scope,normalized)) return;
    if (scope.trigger==="explanation" && (conceptTopic(scope.topic) || repairTopic(scope.topic) || asksAbout.test(normalized)) &&
        !["plain","brief","brief_gentle","gentle","no_jokes","no_pet_names"].includes(style)) return;
    if (scope.trigger==="stuck" && namedStart(scope.topic) &&
        !["listen","ask_first","advise","five_minute_task"].includes(style)) return;
    if (scope.onReport && scope.trigger!=="rough_day" && !concernStyle(style)) return;
    if (scope.topic===indecision.topic && !["ask_regret","ask_priorities","listen"].includes(style)) return;
    if (scope.trigger==="work_comparison" && !["own_progress","listen"].includes(style)) return;
    if ((scope.trigger==="left_out" || scope.trigger==="giving_up") &&
        !["listen","ask_first","gentle","no_jokes","no_pet_names","encourage"].includes(style)) return;
    if (scope.trigger==="grumpy" && !["ask_joke","no_jokes","listen","gentle"].includes(style)) return;
    if (creativeStyle(style) && (!personalReview(normalized) || qualification.test(line))) return;
    if (scope.trigger==="availability" && !["brief","brief_gentle","plain","no_jokes","no_pet_names"].includes(style)) return;
    if ((scope.trigger==="break" || scope.trigger==="greeting") &&
        !["brief","brief_gentle","plain","gentle","no_jokes","no_pet_names"].includes(style)) return;
    if ((scope.trigger==="hesitation" || scope.trigger==="setback" && style!=="ask_doable") &&
        !["encourage","ask_first","listen","gentle","no_jokes"].includes(style)) return;
    if (outcomeTopic(scope.topic) && style!=="restrained" && style!=="celebrate" && style!=="ask_achievement") return;
    // Do not silently turn a named revision into a global instruction.
    if (subject && scope.topic!==subject && !(subject==="feedback" && scope.trigger==="feedback") &&
        !(style==="no_pet_names" && /\b(?:all|any) pet names\b/.test(action))) return;
    const rule:SupportRule={...scope,style,revised};
    if (task) rule.task=task;
    if (contrast) rule.replaces=contrast.replaces;
    if (picked && supportScope(picked)!==supportScope(rule)) return;
    picked=rule;
    pending=undefined;
    pastRequest=false;
  }
  if (!picked || pending || !direct() && !directReviewOrder(normalized,picked,supportExplanation)) return;
  // Only the following request reveals whether a preceding reason
  // conflicts with it. Keep the same check in both sentence orders.
  for (const reason of reasons) if (!supportExplanation(reason,picked.style)) return;
  const intent=readTurn(s).intent;
  if (intent==="distress" || intent==="parting" || (intent==="control" && picked.style!=="no_pet_names")) return;
  return picked;
}

const emotion = /(?:^|[,—–] | (?:and|but|so|now) )i(?:(?:'m| am)(?: getting(?= (?:nervous|anxious|worried|tired)\b))?| feel| get| keep feeling| just feel| have been|'ve been) (?:(?:really|still|so|just|very|quite|a bit|bloody|absolutely|completely|feeling|already) ){0,5}(lonely|lonesome|isolated|discouraged|disheartened|demoralized|demoralised|embarrassed|self-conscious|mortified|tired|exhausted|worn out|angry|furious|mad|irritated|livid|fuming|frustrated|seething|grieving|mourning|anxious|panicking|panicky|scared|worried|nervous|afraid|stressed|overwhelmed|swamped|upset|sad|struggling|hurt|hurting|let down|disappointed|heartbroken|fed up)\b/;
const missing = /(?:^|[,—–] | (?:and|but|so|now) )i(?:'m| am)? (?:really |still |just )?(?:miss(?:ing)?|think(?:ing)? (?:of|about)|keep thinking about|keep seeing|remember(?:ing)?|can't stop thinking about|dream(?:ing)? about|lost|buried) /;
const bereavement = /\b(?:death|died|mourning|burial|funeral|bereavement|anniversary|passed away|loss|grief)\b/;
const success = /^(?:good news|i(?:'ve| have)? (?:finally |just )?(?:got (?:in$|the job|promoted|accepted)|won(?!')|passed(?:$| (?:my |the |our |a |an |final |last )*(?:tests?|exams?|evaluation|audition|inspection|assessment))|made it|did it)|(?:my|our) .{1,34} (?:was|has been) accepted)\b/;
const choice = /\b(?:should i|what (?:do you (?:recommend|suggest)|can i do|would you do)|need (?:help|advice)|help me (?:choose|decide|weigh|pick)|(?:i|we)(?:'m| am|'re| are)? (?:considering|deciding|torn between|weighing|have to (?:decide|choose)|(?:can't|cannot) (?:choose|decide)))\b/;
const feedback = /\b(?:what do you (?:make|think)(?! happened)|what(?:'s| is) your (?:take|opinion|view)|(?:give me |your )feedback|would this work|what would you change|thoughts on|do you think(?! happened)|how (?:am i doing|(?:did|does|do) .{1,32} (?:look|sound|come across|seem)))\b/;
const explain = /^(?:(?:please |can you |could you |will you )?(?:help me understand|explain|tell me (?:how|why|what)|walk me through)|how (?:does|do)|what(?:'s| (?:is|are|does)))\b/;
const memoryCheck = /\b(?:what (?:\w+ )?did (?:i|she|he|they|we|you)|when did|who was|what was|used to|do you remember|did i tell|can you (?:recall|remind)|did you (?:say|tell)|how did i|where (?:did|do)|what (?:were|have) we)\b/;
// Keep sentence boundaries here. “I saw someone. Who was waving?”
// asks about a person, while “someone who was waving” describes one.
function checksMemory(text:string) {
  if (!memoryCheck.test(text)) return false;
  if (text.includes("?")) return true;
  return memoryCheck.test(text.replace(/\b(?:someone|somebody|(?:a|the) (?:person|stranger)) who was (?=[\p{L}-]+ing\b)/gu,""));
}
// An interrogative, a correction or a second occasion can make the
// disclosure uncertain. Finishing a task need not change a mood.
function uncertainFeeling(lines:string[],raw:string) {
  const feelings=new Set<string>();
  const parts=raw.includes("?") ? raw.match(/[^.!?;]+[.!?;]*/g) : undefined;
  const subjects=new Set<string>();
  let dated=false;
  for (const [i,line] of lines.entries()) {
    const report=currentFeeling(line);
    const named=emotion.exec(report);
    if (named) feelings.add(named[1]);
    if (!feelings.size) continue;
    const tail=named ? report.slice(named.index+named[0].length) : line;
    if (named && (feelingComplement(tail)===undefined || parts?.[i]?.includes("?"))) return true;
    // Two days can name the same kind of event. Dropping both days
    // would let the wider request bypass a refusal for one of them.
    if (named && lines.length>1) {
      const disclosure=reportedFeeling(line);
      if (disclosure?.topic) {
        subjects.add(disclosure.topic);
        dated ||= !!undatedFeelingTopic(disclosure.labels[0],disclosure.topic);
        if (dated && subjects.size>1) return true;
      }
    }
    // A correction can follow a comma or conjunction in the same sentence.
    // Earlier reassurance cannot undo a later, current disclosure.
    if (/^actually,? (?:it(?:'s| is)|i meant) /.test(tail) ||
        /^(?:actually,? )?(?:never mind|i was (?:wrong|mistaken))$/.test(tail)) return true;
    const negative=feelingRetraction(tail);
    if (negative && (negative===true || feelings.has(negative))) return true;
  }
  return false;
}
const wantsHelp = /\b(?:(?:i (?:need|want|could use)|i(?:'d| would) (?:like|love|appreciate)|give me|i(?:'d| would) really (?:like|love|appreciate)) (?:an? |some |your |one |concrete |practical |next )*(?:advice|steps?|ideas?|plans?|suggestions?|solutions?|tips?)|help me (?:figure|plan|solve|fix|decide|choose)|tell me what to do|what (?:should|can|could|do) i|what would you do|how (?:do|should|can|could) i|any (?:thoughts|tips|ideas|suggestions|recommendations))\b/;
const freshQuestion=/^(?:what (?:is|would|should|was|could|can|do|did)|how (?:do|would|can|should)|why (?:do|did|am|does)|does it|(?:can|could|please|would) you (?:suggest|help|give|tell|offer|propose|recommend))\b/;
const contradiction=/\b(?:that's not true|that isn't true|that's untrue|actually i (?:am |do )?not|i'm not really|i was wrong about that|i take it back|(?:not|never) (?:talking|speaking|thinking|asking) about|(?:no longer|not) (?:angry|upset|sad|worried|happy|glad|proud))\b/;
const nowPreference = [
  /\b(?:(?:do not|don't) (?:help|intervene|jump in|step in|answer|solve|spoil)|no (?:help|spoilers?)|(?:i (?:want|need|prefer) to |i(?:'d| would) (?:like|prefer|rather) (?:to )?|i(?:'ll| will) |let me )(?:try|figure|work|solve|do|find)(?: it| this| that| the (?:answer|solution))?(?: out)? (?:myself|on my own|by myself|alone))\b/,
  /\b(?:just|only|i (?:want|need|could use)|(?:can|could|may) i (?:have|get)) (?:the |a |an |one |little |small )*(?:answer|solution|hint|clue)\b/,
  /\b(?:(?:no|without|skip|avoid|don't give me|do not give me) (?:any |the |a )?(?:hints?|clues?|answers?|solutions?|jokes?|humou?r|praise)|(?:give|tell|show) me (?:just |only )?(?:the |a |an |some )?(?:answer|solution|hint|joke|clue)|(?:make|crack) a joke|make me laugh|solve it for me|just solve it|(?:go|walk me through it) in detail|(?:a |the )?(?:full|detailed|longer) (?:answer|explanation|version))\b/,
  /\b(?:support me quietly|let's not (?:talk|discuss)|(?:don't|do not) (?:problem[- ]solve|propose|suggest)|not in the mood for|rather (?:just )?(?:talk|vent|rant)|need (?:some )?emotional support|could (?:really )?use (?:a hug|comfort)|ask me (?:first|before|whether|if))\b/,
  /\b(?:i(?:'ve| have)? changed my mind|i (?:withdraw|take) (?:my|that) (?:request|preference))\b/,
  /\b(?:i (?:just |only )?(?:need|want|prefer)|i(?:'d| would) (?:like|prefer|love|rather)|(?:can|could|will|would) you|please|just) (?:you to |some |to |a |just |the |your |something |simply |please |be |only |really |brutally )*(?:gentle|honest|kind|candid|direct|blunt|challenge|critique|push back|avoid|skip|speak|cheer|celebrate|hype|comfort|listen|solutions?|company|support|kindness|silence|practical|concrete|reassurance|pep talk|hugs?|different|quiet|left alone|help me)\b/,
  /\b(?:(?:don't|do not|stop) (?:give|ask|be|use|offer|try|tell|cheer|make|celebrate|solve|fix|need|want)|(?:no|skip the) (?:solutions|advice|questions|pep talk|big deal|fuss|cheering|celebration|congratulations|ideas|suggestions)|(?:this time|for once|today) (?:i(?:'d| want| need| prefer)|please)|(?:forget|ignore|skip) (?:our|the|my) usual)\b/,
  /\b(?:hear me out|give me (?:some )?space|just (?:venting|be here)|sit (?:here |quietly )?with me|not (?:ready|looking) for (?:a |any )?(?:fix|advice|ideas|plan)|need (?:now )?is (?:company|support|advice)|could use (?:company|someone to talk to)|save it for later|keep it low[- ]key|be (?:brutally |very )?(?:honest|gentle|direct|blunt))\b/,
];

const requestAction=/^(?:(?:please|can we|could we|let's|could you|would you|will you|can you|i need you to) ){0,2}(?:advise|help me|fix|solve|suggest|recommend|propose|work (?:out|through)|tell me (?:how|what|where|when|why)|give me (?:alternatives?|solutions?|options?|ideas?|a hand|advice))\b/;
const addressing=/\b(?:call me|address me|being called|pet names?|nicknames?|terms of endearment)\b/;

// Describing a choice need not be a request for a recommendation. Keep
// the two distinct so the person can ask to be consulted first.
const deliberating=/^i(?:'m| am) (?:still |currently )?(?:weighing (?:my |the )?(?:options|choices|alternatives)|(?:torn|deciding|choosing) between .+|trying to (?:decide|choose|pick)\b.*|considering (?:my |the )?(?:options|choices|alternatives))$/;
const ownReview=/^(?:(?:could|can|will|would) you |please )?(?:please )?(?:review|critique|comment on|give me feedback on) (?:my|our|this|the) .+$/;
const wantsReassurance=/^(?:i (?:need|want|could use)|i(?:'d| would) like|(?:can|could) i (?:get|have)) (?:a little |some )?reassurance(?: (?:today|right now))?$|^(?:(?:can|could) you |please )?(?:please )?reassure me$/;
export function reassuranceRequest(query:string) {
  return query.length<=120 && wantsReassurance.test(normalize(query).replace(/[.!?]+$/,""));
}
const needsHelp=/^(?:i (?:need|want|could use) (?:some )?help|(?:(?:please|can you|could you|would you) )?help me)(?: (?:with|on) .+)?$/;
function feedbackWork(line:string) {
  return /\b(?:think (?:of|about)|make of|(?:feedback|thoughts|opinion|take) (?:on|about|of)|review|critique|comment on|change about) (.+)$/.exec(line)?.[1];
}
function emotionTarget(rest:string) {
  const object=/^ (?:with|at|about|over|for|of|because of|after|before|by|from|in|on) (.+)$/.exec(rest)?.[1];
  // Keep a relative clause or the cause of an argument out of the
  // object used for both applying a request and looking up a refusal.
  if (!object) return;
  const target=object.split(/[,—–]| (?:but|and|not|instead|because|although|even though|when|while|after|before|for|since|then|who|over(?! again\b)|about) /,1)[0];
  return currentTopic(target).replace(/ (?:tomorrow|next week)$/,"");
}

function currentFeeling(line:string) {
  return line.replace(/^i(?:'ve| have) (?:got )?butterflies\b/,"i am nervous")
    .replace(/^(i(?:'m| am| feel| have been|'ve been)) (?:extremely|deeply|incredibly|a little) /,"$1 ");
}

// Resolve the owner, mood and target together, for applying as well
// as withdrawing a preference. A setback keeps its entire complement,
// e.g. “overwhelmed by packing for my trip”.
function reportedFeeling(line:string) {
  const report=currentFeeling(line);
  const special=setbackFeeling(currentTopic(report));
  if (special) {
    const labels:Trigger[]=special.mood==="overwhelmed" ? ["anxiety","hardship"] : ["sadness","hardship"];
    if (special.mood==="discouraged") labels.unshift("discouraged");
    return {labels,target:special.about,topic:topicKey(special.about??"")};
  }
  const mood=emotion.exec(report);
  if (!mood || mood.index!==0) return;
  const trigger=triggers.find(([,test])=>test.test(mood[1]))?.[0];
  if (!trigger) return;
  const rest=feelingComplement(report.slice(mood[0].length));
  if (rest===undefined) return;
  const target=emotionTarget(rest);
  const timing=trigger==="tired" ? currentTopic(rest).replace(/ lately$/,"") : undefined;
  const subject=timing?.trim()??target;
  // Keep a complete date ("this morning's meeting"). The existing
  // matcher also accepts "this meeting", so probe that subject too.
  const topic=undatedFeelingTopic(trigger,subject) ? subject : timing!==undefined ? fatigueTopic(timing) :
    target && topicKey(target.replace(/^(?:this|that) /,""));
  const labels=[trigger];
  if (["anxiety","anger","sadness","grief"].includes(trigger)) labels.push("hardship");
  if (trigger==="anger") labels.push("vent");
  // “Upset” can denote sadness on this turn. A habitual “I get upset” need not.
  if (mood[1]==="upset" && responseTurn(line).cues.includes("sadness")) labels.push("sadness");
  return {labels,target,topic};
}

// A single short antecedent can resolve a pronoun for this turn. It
// cannot supply an emotion or override a different direct object.
function previousTopic(spoken:string,recent:readonly string[]) {
  const prior=recent.at(-1);
  if (!prior || prior.length>160 || !/^(?:(?:i(?:'m| am)? (?:really |still )?(?:miss(?:ing)?|thinking about) )?(?:her|him|them|it|that))(?:$| (?:again|today|tonight|so much)$)/.test(spoken)) return;
  const previous=[...directStatements(prior)];
  if (previous.length!==1) return;
  const target=previous[0].replace(/^(?:we(?:'re| are| were) (?:talking about|discussing)|i (?:just )?(?:saw|spoke to|talked to|met|mentioned)|(?:this|that|it)(?:'s| is| was) about|about) /,"");
  return topicKey(target);
}

function reportedFeelings(line:string,recent:readonly string[]=[]):Condition[] {
  const feeling=reportedFeeling(line);
  if (!feeling) return [];
  const topic=feeling.topic ?? (feeling.target && previousTopic(feeling.target,recent));
  return feeling.labels.map(trigger=>({trigger,topic}));
}

// A request about the owner's topic can still matter without an
// emotion. Require the complete subject in the current first-person
// statement. The same subject can veto a more general instruction.
function discussion(raw:string,lines:string[],agent?:string) {
  const update=personalUpdate(raw,agent);
  if (update) return topicKey(update);
  if (lines.length!==1 || raw.includes("?")) return;
  const line=withoutAgentAddress(lines[0],agent).replace(/ (?:today|tonight|again|(?:right )?now)$/,"");
  const thought=/^i (?:(?:keep|can't stop) thinking about|(?:want|need) to talk about|miss) my (.+)$/.exec(line);
  if (thought) return topicKey(thought[1]);
  const object=reportedFeeling(line)?.target;
  if (object?.startsWith("my ")) return topicKey(object);
  const issue=/^my (.+?) (?:is|was|has|got|became) /.exec(line)?.[1];
  if (issue && namedDifficulty(issue,[line])) return issue;
}

function* feelingRefusals(feelings:Condition[],lines:string[],recent:readonly string[]):Generator<Condition> {
  for (const {trigger,topic} of feelings) {
    yield {trigger};
    if (!topic) continue;
    if (matchesTopic(topic,trigger,lines,recent)) yield {trigger,topic};
    const occasion=undatedFeelingTopic(trigger,topic);
    if (occasion && matchesTopic(occasion,trigger,lines,recent)) yield {trigger,topic:occasion};
    const name=topic.startsWith("friend ") && topicKey(topic.slice(7));
    if (name && matchesTopic(name,trigger,lines,[])) yield {trigger,topic:name};
  }
  if (feelings.some(c=>c.trigger==="hardship")) for (const line of lines) {
    const topic=conflictTopic(line);
    if (topic && matchesTopic(topic,"hardship",lines,[])) yield {trigger:"hardship",topic};
  }
  if (feelings.length) {
    const labels=new Set(feelings.map(c=>c.trigger));
    for (const topic of domainSubjects(lines)) for (const trigger of labels)
      if (matchesTopic(topic,trigger,lines,recent)) yield {trigger,topic};
  }
}

const delight=/^i(?:'m| am| feel) (?:really |very |so )?(?:proud of|happy about|thrilled about|excited about) (.+)$/;

// A person or the subject of a disclosure can identify a topic.
// Keep the whole name. Losing a scarf at the garden does not make
// the garden the subject of the owner's concern.
function mentionedTopics(lines:string[],feelings:Condition[],recent:readonly string[]) {
  const names=new Set<string>();
  for (const {topic} of feelings) if (topic) names.add(topic);
  for (const line of lines) {
    const thought=missing.exec(line);
    const object=thought && emotionTarget(" about "+line.slice(thought.index+thought[0].length));
    const current=currentTopic(line);
    const concern=/(?:^|[,—–] | (?:and|but|so) )i (?:dread|fear|worry about|care about|want to talk about|need to talk about) (.+)$/.exec(current);
    for (const subject of [object,complaint(current),previousTopic(line,recent),concern?.[1],delight.exec(current)?.[1]]) {
      const topic=subject && topicKey(subject);
      if (topic) names.add(topic);
    }
    for (const person of line.matchAll(/\b(?:dad|mom|mum|papa|mama|father|mother|my (?:(?:older|younger|little|big) )?(sister|brother|son|daughter|wife|husband|partner|cousin|aunt|uncle))\b/g)) {
      const name=topicKey(person[0]);
      if (name) names.add(name);
      if (person[1]) names.add(person[1]);
    }
  }
  return names;
}

function* mentionRefusals(lines:string[],feelings:Condition[],recent:readonly string[]):Generator<Condition> {
  const loss=feelings.some(c=>c.trigger==="grief");
  for (const topic of mentionedTopics(lines,feelings,recent)) {
    if (matchesTopic(topic,"topic",lines,recent)) yield {trigger:"topic",topic};
    if (loss && matchesTopic(topic,"grief",lines,recent)) yield {trigger:"grief",topic};
  }
}

// Expand a current subject only for a veto. Attributed reviews have
// their own subject reader and never arrive via a fragment.
function* refusalProbes(conditions:Condition[],feelings:Condition[],statements:string[],raw:string,agent:string,recent:readonly string[]):Generator<Condition> {
  const lines=statements.map(line=>withoutAgentAddress(line,agent));
  yield* feelingRefusals(feelings,lines,recent);
  yield* mentionRefusals(lines,feelings,recent);
  if (conditions.some(c=>c.trigger==="good_news")) {
    for (const topic of newsTopics(lines)) yield {trigger:"good_news",topic};
  }
  for (const trigger of ["stuck","help"] as const) {
    if (!lines.some(line=>(trigger==="stuck" ? stuckNow : needsHelp).test(line))) continue;
    for (const topic of domainSubjects(lines))
      if (matchesTopic(topic,trigger,lines,recent)) yield {trigger,topic};
  }
  for (const line of lines) {
    // An extra detail can rule out a positive match while leaving a
    // complete invitation in one sentence. The work still limits a veto.
    const review=reviewTurn(line);
    if (review && !review.proposal) yield* refusalSubjects({trigger:"feedback",topic:review.topic});
    const proposal=/^(?:should i|i (?:could|can|might|should|want to)) (.+)$/.exec(line);
    const task=proposal && condition("i "+proposal[1]);
    if (task?.trigger==="commitment") yield* refusalSubjects(task);
  }
  for (const occasion of conditions) {
    // A second direct object can rule out a subject that would fit
    // the first disclosure in isolation.
    if (occasion.topic && feelings.filter(f=>f.trigger===occasion.trigger).length>1 &&
        !matchesTopic(occasion.topic,occasion.trigger,lines,recent)) continue;
    if (occasion.trigger==="feedback" && occasion.topic && reviewForms(occasion.topic)) {
      yield {trigger:"feedback"};
      continue;
    }
    yield* refusalSubjects(occasion);
    if (occasion.trigger!=="feedback" || !occasion.topic) continue;
    for (const topic of feedbackSubjects(occasion.topic)) {
      if (matchesTopic(topic,"feedback",lines,[])) yield {trigger:"feedback",topic};
    }
  }
  if (conditions.some(c=>c.trigger==="decision" || c.trigger==="explanation")) yield* taskRefusals(statements,raw,agent);
}

// A private refusal can outlive the narrower request. A current, direct
// declaration can still identify that situation for a veto. Never use
// this inference to add a request, a citation or a description of one.
export function currentSupportConditions(query:string,agent:string,cues?:readonly CueKind[],recent:readonly string[]=[]) {
  const conditions:Condition[]=[],feelings:Condition[]=[];
  query=reviewHeader(query);
  if (query.length>600 || /[\p{C}\p{Zl}\p{Zp}]/u.test(query)) return conditions;
  query=withoutOutcomeOpening(query);
  const raw=normalize(query);
  const day=namedDayReport(checkInReport(raw,agent)??raw,agent);
  if (day) return day.current ? [...refusalSubjects(day.scope),...refusalSubjects({trigger:"hardship",topic:day.scope.topic})]
    : [...refusalSubjects(day.scope)];
  const problem=repeatedComplaint(withoutAgentAddress(raw,agent));
  if (problem) return [...refusalSubjects({trigger:"vent",topic:problem})];
  // Preserve the speaker's original target alongside its qualification.
  // Both a subject-specific and an unqualified refusal can still apply.
  const detail=detailedComplaint(withoutAgentAddress(raw,agent));
  if (detail) {
    conditions.push({trigger:"vent",topic:detail});
    const general=broaderComplaint(detail);
    if (general) conditions.push({trigger:"vent",topic:general});
  }
  const review=reviewTurn(raw);
  if (review) return [...refusalSubjects({trigger:"feedback",topic:review.topic})];
  if (/[:"“”]/.test(query) && !crosswordSpeech(raw)) return conditions;
  const lines=[...directStatements(query)];
  const comparison=lines.length && comparisonReport(raw,agent);
  if (comparison) return [...refusalSubjects(comparison)];
  if (lines.length && indecisionReport(raw,agent)) conditions.push(indecision);
  const concept=conceptQuestion(lines,raw,agent);
  if (concept) conditions.push(concept.scope);
  const disclosure=feelingReport(raw,agent);
  if (disclosure && lines.length) conditions.push(disclosure);
  const subject=discussion(raw,lines,agent);
  if (subject && lines.length) conditions.push({trigger:"topic",topic:subject});
  for (const statement of lines) {
    const line=currentTopic(withoutAgentAddress(statement,agent))
      .replace(/^(i(?:'m| am)) (?:still|just|completely) /,"$1 ");
    const work=feedbackWork(line) ?? /^how (?:did|does|do) (.+?) (?:sound|look|come across|seem)$/.exec(line)?.[1];
    const current=work && /^(?:my|our|this|the) /.test(work) ? concerning("feedback",work) :
      currentTask(line,lines) ?? (/^i(?:'m| am| feel| get| need| want| have| ask| vent)\b/.test(line) ? condition(line) : undefined);
    const vent=complaint(line);
    const reports=reportedFeelings(line,recent);
    feelings.push(...reports);
    const occasion:Condition|undefined=reportedConcern(line) || currentSituation(line) || setbackReport(line) || outcomeReport(line) ||
      (vent && concerning("vent",vent)) || current || (reports[0] && {trigger:reports[0].trigger});
    if (occasion) conditions.push(occasion);
    // A help preference can also apply to an exercise described as
    // “stuck” followed by a direct question. Its refusal follows it.
    if (occasion?.trigger==="stuck" && occasion.topic && exerciseTopic(occasion.topic))
      conditions.push({trigger:"help",topic:occasion.topic});
    // Never let the first three conditions hide a later refusal.
    if (conditions.length>3) return;
  }
  // Some feelings can be reported without an adjective, for example
  // when the user reports a bereavement. Only the current turn can
  // supply these cues. They authorize no new preference.
  const observed=cues??(lines.length ? responseTurn(query,undefined,agent).cues : []);
  if (lines.length) for (const trigger of ["anger","sadness","grief","anxiety"] as const)
    if (observed.includes(trigger) && !feelings.some(c=>c.trigger===trigger)) feelings.push({trigger});
  // A retained exception for good news must also cover a general
  // cheer or quiet response when the owner reports a win or delight.
  if (lines.length && !conditions.some(c=>c.trigger==="good_news") &&
      positiveReport(lines,observed)) {
    if (conditions.length>=3) return;
    conditions.push({trigger:"good_news"});
  }
  // Preserve the previous upper bound of three occasions, each with
  // up to six words and two probes per word. On overflow withhold the
  // preference so a later veto cannot be lost.
  const scopes=new Map<string,Condition>();
  for (const subject of refusalProbes(conditions,feelings,lines,raw,agent,recent)) {
    scopes.set(supportScope(subject),subject);
    if (scopes.size>36) return;
  }
  return [...scopes.values()];
}
const stuckNow=/(?:^|[,—–] | (?:and|but|so|now) )i(?:'m| am| feel| got| have)? (?:still |just |completely )?(stuck|out of ideas|can't (?:work|figure|solve)|at a loss|no idea what to do|tried everything)\b/;
const noLongerStuck=/\b(?:(?:i|we)(?:'ve| have)? (?:just |already |finally |now )?(?:solved|fixed|finished|figured out|worked out|got past) (?:it|this|that|the problem)|(?:i|we)(?:'ve| have)? (?:figured|worked) (?:it|this|that) out|(?:it|this|that)(?:'s| is) (?:done|solved|fixed)|(?:no longer|not|was) stuck|(?:last (?:night|week|year)|yesterday|years ago))\b/;

// A small set of common activities have conventional synonyms. Use whole
// words and only expand the domain cue. Names and people stay literal.
const domains: [string[],RegExp][]=[
  [["tech","technology","computer","computers","computing","information technology"], /\b(?:laptops?|computers?|software|hard drives?|tablets?|internet|cloud storage|wifi|linux|websites?|browsers?|apps?)\b/],
  [["","daily ","everyday ","household "].flatMap(prefix=>[prefix+"chores",prefix+"housework"]), /\b(?:laundry|washed|dishes|chores|vacuum(?:ing|ed)?|housework|stains?|clean(?:ing|ed)?|mop(?:ping|ped)?|ironing|dusting|folding)\b/],
  [["performing","performance","performances","performing in public","public speaking"], /\b(?:on stage|onstage|backstage|go on|perform(?:ing|ance)?|concert|audition|open mic|recital|speaking in public|presentation)\b/],
  [["audience","crowd","public"], /\b(?:on stage|onstage|in public|crowd|audience|in front of (?:an? |my |our |the )?(?:dozens?|hundreds?|thousands?|group|team|class|clients?|people))\b/],
  [["week ahead","upcoming week","next week"], /\b(?:this week|week ahead|next week|coming week|upcoming week)\b/],
  [["saving","savings","financial","money"], /\b(?:saved(?: up)?|savings|put aside|paid off|debt[- ]free)\b/],
  [["volunteer","volunteering","voluntary"].flatMap(prefix=>["work","shift","shifts","role","roles"].map(word=>prefix+" "+word)), /\bvolunteer(?:ed|ing|s)?\b/],
];

function* domainSubjects(lines:string[]) {
  for (const [names,related] of domains) if (lines.some(line=>related.test(line))) yield* names;
}

function namesTopic(line:string,topic:string,trigger:Trigger,object=false) {
  // topicKey shortens a parent named alone. A longer relationship
  // such as "an argument with my mother" keeps the original words.
  const subject=topic==="dad" || topic==="mom"
    ? line.replace(/\b(?:father|papa)\b/g,"dad").replace(/\b(?:mother|mum|mama)\b/g,"mom") : line;
  const words=subject.replace(/'s\b/g," 's").replace(/[^\p{L}'-]+/gu," ").trim();
  // Remove activity words, never a potentially identifying qualifier.
  const key=topic.replace(/^(?:sharing|living in|working at|looking after) (?:a |the |my |our )?/,"")
    .replace(/ (?:playing|practice|performances?)$/,"");
  const variants=topicForms(trigger,key);
  if (variants.length===1 && trigger==="feedback" && key.endsWith("s") && !key.endsWith("ss"))
    variants.push(key.slice(0,/(?:ch|sh|x|zz|ss)es$/.test(key)?-2:-1));
  for (const variant of variants) {
    const offset=(" "+words+" ").indexOf(" "+variant+" ");
    if (offset<0) continue;
    const before=words.slice(0,offset).trim();
    if (/(?:\b(?:not|never|except|besides|without|her|his|their|your)|'s)(?: (?:my|our|the|own))?$/.test(before)) return false;
    if ((object || trigger==="anger") && offset && !/^(?:my|our|the|this|that|a|an|what|the way|my friend)$/.test(before)) continue;
    const after=words.slice(offset+variant.length);
    // An audition recording and a customer account have different
    // subjects from the audition itself and the customer.
    if (object && after && ["anger","anxiety","hardship","sadness"].includes(trigger)) continue;
    if ((trigger==="anger" || object && trigger!=="grief") && after.startsWith(" 's")) continue;
    if (/^ 's (?:sister|brother|mom|dad|boss|friend|partner|wife|husband|neighbor|neighbour|daughter|son|cousin|roommate)\b/.test(after)) continue;
    return true;
  }
  return trigger!=="anger" && domains.some(([names,related])=>names.includes(topic) && related.test(words));
}

function matchesTopic(topic:string, trigger:Trigger, lines:string[], recent:readonly string[]) {
  let spoken=lines.join(" ");
  let object=false;
  const explicit=lines.at(-1)?.match(/^(?:it|this|that)(?:'s| is) (?:really )?about (.+)$/);
  if (explicit && !namesTopic(explicit[1],topic,trigger)) return false;
  if (trigger==="good_news") return [...newsTopics(lines)].includes(topic);
  if (trigger==="tired" || trigger==="discouraged") {
    const reports=lines.flatMap(line=>reportedFeelings(line)).filter(f=>f.trigger===trigger);
    return reports.length===1 && (reports[0].topic===topic || undatedFeelingTopic(trigger,reports[0].topic)===topic);
  }
  if (trigger==="vent") {
    const target=lines.map(complaint).filter(s=>s!==undefined);
    if (target.length) return target.length===1 && topicKey(target[0])===topic;
  }
  if (trigger==="feedback") {
    // A question about a different work overrides an earlier, topical
    // statement. Possessives survive intervening adjectives.
    const ask=lines.at(-1)!;
    const work=feedbackWork(ask);
    if (work && !/^(?:it|this|that|them)$/.test(work)) spoken=work;
    if (/\b(?:her|his|their|your)\b|\p{L}'s /u.test(spoken)) return false;
  }
  if (trigger==="stuck" || trigger==="help") {
    const targets=lines.flatMap(line=>{
      const encounter=trigger==="stuck" ? stuckNow.exec(line) : needsHelp.test(line) && /\bhelp(?: me)?\b/.exec(line);
      const object=encounter && /^ (?:with|on|at) (.+)$/.exec(line.slice(encounter.index+encounter[0].length))?.[1];
      return object ? [object.split(/[,—–]| (?:and|but|because|after|before|when) /,1)[0]] : [];
    });
    if (exerciseTopic(topic)) return !!targets.length && targets.every(t=>sameExercise(t,topic));
    if (targets.length) return targets.every(t=>namesTopic(t,topic,trigger));
  }
  // In "angry with Pat", that target is more specific than an independent
  // mention of a coworker, even in the same sentence.
  if (["anger","anxiety","grief","hardship","sadness","topic","vent"].includes(trigger)) {
    const namedFeeling=trigger==="anger" || trigger==="anxiety" || trigger==="hardship" || trigger==="sadness";
    const reports=lines.flatMap(line=>{
      const feeling=reportedFeeling(line);
      if (!feeling || trigger!=="topic" && trigger!=="vent" && !feeling.labels.includes(trigger)) return [];
      return [{line,target:feeling.target}];
    });
    const targets=reports.flatMap(({target})=>target ? [target] : []);
    if (targets.length>1) return targets.every(target=>namesFeelingTarget(target,topic,trigger));
    if (targets.length) {
      spoken=targets[0];
      object=true;
    } else if (namedFeeling) {
      if (trigger==="hardship") {
        const joint=familyConflict(topic,lines);
        if (joint!==undefined) return joint;
      }
      // “I'm nervous. Her concert is today.” supplies no object for
      // the speaker's nerves. A domain cue like “backstage” must be
      // attached to the owner's feeling itself.
      return reports.some(({line})=>domains.some(([names,related])=>names.includes(topic) && related.test(line)));
    }
  }
  const prior=previousTopic(spoken,recent);
  return (object ? namesFeelingTarget(spoken,topic,trigger) : namesTopic(spoken,topic,trigger)) ||
    prior===topic || undatedFeelingTopic(trigger,prior)===topic;
}

function namesFeelingTarget(target:string,topic:string,trigger:Trigger) {
  const occasion=undatedFeelingTopic(trigger,target);
  return !!occasion && (target===topic || occasion===topic) || namesTopic(target,topic,trigger,true);
}

function apparentRejection(line:string) {
  return /\b(?:i|me|my)\b/.test(line) &&
    /\b(?:no (?:reply|answer|response)|(?:didn't|hasn't|haven't|won't|never) (?:written back|replied|answered|reply|respond(?:ed)?|text(?:ed)? back|write back)|left me on read|gone quiet|silence)\b/.test(line) &&
    /\b(?:clearly|obviously|must be|certainly|definitely|has to be|sure)\b.{0,32}\b(?:mad|angry|sore|upset|furious|cross|annoyed|offended)\b/.test(line);
}

function positiveReport(lines:string[],cues:readonly CueKind[]) {
  return cues.some(cue=>cue==="pride" || cue==="joy") || lines.some(achievement);
}

function newsSubject(subject:string) {
  const words=subject.replace(/ (?:today|tonight|just now|this (?:morning|afternoon|evening))$/,"");
  if (/\b(?:her|his|their|your|later|tomorrow|maybe|might|would|could|should|will|never|almost|nearly|instead|next|last|yesterday|ago)\b|'s\b/.test(words)) return;
  return topicKey(words);
}

function smallWin(line:string) {
  const place=winAt.exec(line);
  return place && newsSubject(place[1]);
}

// The subject must belong to the announcement or achievement. Neither
// a later mention of the venue nor the word “shop” in another shop's
// name can supply the subject of a cheer or a withdrawal.
function* newsTopics(lines:string[]) {
  const first=lines[0]==="good news" && lines[1] ? "good news, "+lines[1] : lines[0];
  if (!first) return;
  const event=first.split(/,? and (?=i(?:'m| am| feel) )/,1)[0];
  const positive=delight.exec(event);
  if (!positive && !achievement(event) && !outcomeReport(event) && achievementReport(event)!=="result") return;
  const speaker=/^good news,? (my .+?) (?:won|got|earned|graduated|passed|finished|completed|was promoted)\b/.exec(event);
  if (speaker) {
    const person=newsSubject(speaker[1]);
    if (person) yield person;
    return;
  }
  const place=/ (?:at|from|in front of|about) (.+?)(?: in front of .+)?$/.exec(event);
  const award=/^(?:good news, )?(?:i|we)(?:'ve| have)? (?:just |finally )?(?:got|won|passed|earned|completed|finished|nailed) (.+?)(?: (?:at|from|in front of) .+)?$/.exec(event);
  for (const subject of [place?.[1],award?.[1],positive?.[1]]) {
    const name=subject && newsSubject(subject);
    if (name) yield name;
  }
  if (!/\b(?:her|his|their|your)\b|'s\b/.test(event)) yield* domainSubjects([event]);
}

function achievement(line:string) {
  if (achievementReport(line)==="detail") return false;
  if (/\b(?:not|didn't|never|almost|nearly|might|hope|maybe|wish|lost|failed|cancelled|rejected|about to)\b/.test(line)) return false;
  if (success.test(line) || smallWin(line)) return true;
  const sale=/^(?:someone|somebody|(?:a |the )?(?:customer|client)) (?:just |finally )?(?:bought|ordered|purchased) .{1,42} from ((?:my|our) (?:[\p{L}-]+ ){0,3}(?:shop|store|stall|business))$/u.exec(line);
  if (sale) return !!newsSubject(sale[1]);
  return /^(?:i|we)(?:'ve| have)? (?:just |finally )?(?:sold (?:out|every)|saved up|nailed|got (?:through|accepted|promoted)|(?:reached|met|hit|achieved) .{0,26}(?:goal|milestone|target)|paid off|won(?!')|aced|completed|graduated)\b/.test(line) ||
    /\b(?:i|we)(?:'ve| have)? finally .{0,52}\b(?:enough|full|all|target|goal)\b.{0,32}\b(?:saved|paid|done|finished|complete)\b/.test(line);
}

const usualOpening=/^(?:(?:can|could|would|will) (?:we|you) (?:please )?|please |let's )(?:(?:open|start|begin) (?:as usual|the way i (?:like|prefer|asked(?: you to)?)|the usual way|as i asked(?: you to)?)|(?:use|try) (?:our|the) usual (?:way|opening))$/;
const oneQuestion=/^(?:(?:just|only) (?:the )?|(?:(?:can|could|would) you )?(?:please )?ask me (?:just )?)(?:one|a single) (?:gentle )?question(?:,? please)?$/;

// A request to start as usual can also match a story by word association.
// Avoid searching preferences for ordinary questions about a past event.
export function asksForOpening(query:string) {
  for (const line of directStatements(query)) if (usualOpening.test(line) || oneQuestion.test(line)) return true;
  return false;
}

// Keep the setting on the speaker's report. A single mishap may
// continue it, but cannot place an undated past event in the present.
function namedDayReport(raw:string,agent?:string) {
  if (!raw.includes(" day at ")) return;
  const parts=withoutAgentAddress(raw.replace(/[.!]+$/,""),agent).split(/[.!]+ /);
  if (parts.length>2 || parts.length===2 && !dayDetail(parts[1])) return;
  const day=dayReport(parts[0]);
  if (day?.scope.topic) return {...day,withDetail:parts.length===2};
}

// “Got a minute?” asks about being available now. It can leave the
// choice of support open. Require the speaker's complete disclosure
// before it, with no other request, quotation or detached clause.
export function checkInReport(raw:string,agent?:string) {
  const end=/ (?:are you (?:there|around)|(?:have you )?got a (?:minute|moment|second)|do you have a (?:minute|moment|second))\?$/.exec(raw);
  if (!end) return;
  const report=raw.slice(0,end.index);
  if (!/^[^.!?;:“”"]+[.!]$/.test(report)) return;
  const speech=[...directSentences(raw,false,false,true,agent,"turn")];
  if (speech.length!==2 || speech.some(s=>s.detached) || speech[0].line!==report.slice(0,-1) || !speech[1].question) return;
  const line=withoutAgentAddress(speech[0].line,agent);
  if (namedDayReport(report,agent)?.current || difficultyReport(line) && reportedFeeling(line)) return report;
}

// Accept a self-report and an optional request to use the usual opening.
// Interpreting a loose "rough one" needs both. A question about a task,
// a past day, a different person or what they once wanted is not a trigger.
function roughDayTurn(lines:string[], raw:string, style:SupportStyle, agent?:string) {
  if (lines.length>3 || /^[^.!?;]*[.!?;]*\?/.test(raw)) return false;
  const [report,address,...extra]=lines[0].split(", ");
  if (extra.length || (address && (!agent || normalize(agent)!==address))) return false;
  const resume=usualOpening.test(lines[1]??"");
  const today=/^(?:i(?:'m| am) having|i(?:'ve| have) had|(?:it|today)(?:'s| is| has been|'s been)) (?:such )?((?:a|another) \w+ day|one of those days)(?: today)?$/.exec(report);
  const indirect=resume && /^it(?:'s| is| has been|'s been) (?:a|another) (?:rough|hard|tough|bad) one$/.test(report);
  if (!indirect && !(today && (today[1]==="one of those days" || roughDay.test(today[1].replace(/^another /,"a "))))) return false;
  const tail=lines.slice(resume ? 2 : 1);
  if (!tail.length) return true;
  if (tail.length>1) return false;
  if (oneQuestion.test(tail[0])) return style==="ask_shared_task" && (resume || tail[0].includes("ask me "));
  return resume && style==="listen" && /^does (?:it|that|this) (?:make sense|seem reasonable) to you(?: too)?$/.test(tail[0]);
}

// This check is only for the scope of a short reply to a support offer.
// A direct report can identify the kind of conversation. It supplies no
// evidence about what happened or how the person feels on later turns.
export function difficultyReport(line:string,turn?:Turn) {
  if (notPersonal.test(line) || privateRequest(line) || contradiction.test(line) ||
      checksMemory(line) || wantsHelp.test(line) || feedback.test(line) || practicalRequest(line)) return false;
  if (turn?.intent==="connect" && /^(?:i[' ]|my )/.test(line) && turn.cues.some(c=>c==="grief" || c==="longing")) return true;
  if (roughDayTurn([line],line,"listen") || line.startsWith("i had ") && roughDay.test(line.slice(6))) return true;
  if (setbackStart.test(line)) return !!setbackFeeling(line);
  const match=emotion.exec(line);
  return !!(match?.index===0 && /^(?:$| (?:now|today|again|tonight|right now|lately)$| (?:about|with|over|because|after|at) [\p{L}' -]{1,80}$)/u.test(line.slice(match[0].length)));
}

// A short follow-up can explain what went wrong. A correction, a
// different addressee or an instruction cannot complete a disclosure.
function setbackDetail(line:string) {
  if (difficultyDetail(line) || taskDifficulty(line)) return true;
  return /^(?:i(?:'ve)?|we(?:'ve)?|the|a|an|my|our) [\p{L}'-]+ [\p{L}\p{N}' -]{2,160}$/u.test(line) &&
    !/^i (?:wonder|forget|forgot|can't remember|can't recall) (?:what|when|how|where|why|who|which)\b/.test(line) &&
    !/\b(?:said|told|wrote|asked|quoted|meant|joking|lied|not|never|feel|want|need|please|you|words|reply|sentence|script|question)\b/.test(line);
}

// A short question about the meaning of a term can follow a personal
// disclosure. Require a self-contained subject. Pronouns, a request for
// advice and references to past messages need separate interpretation.
function asksForDefinition(line:string) {
  line=line.replace(/, please$/,"");
  const subject=/^what(?:'s| is| are) (.+)$/.exec(line)?.[1] ??
    /^what (?:does|do) (.+) mean$/.exec(line)?.[1] ??
    /^how (?:does|do) (.+) work$/.exec(line)?.[1] ??
    /^(?:can|could|would|will) you (?:please )?explain (.+)$/.exec(line)?.[1];
  if (!subject || subject.length>72) return false;
  const term=subject.replace(/^an? /,"");
  return /^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(term) &&
    !/\b(?:i|me|my|mine|he|him|his|she|her|hers|we|our|ours|us|you|your|yours|they|them|their|theirs|this|that|the|these|those|it|someone|who|what|when|where|how|why|and|or|but|for|with|in|of|to|on|about|from|without|instead|please|first|best|worst|wrong|better|good|should|would|could|can|do|did|was|said|last|previous|earlier|remember|recall|again|advice|suggestions?|options?|jokes?)\b/.test(term);
}

// Run the same check with or without companion cues. A bare "What is
// Arden?" might refer to a remembered name. Require an indefinite
// article or explicit meaning question when there is no disclosure.
export function definitionTurn(query:string,agent?:string,
    spoken?:readonly {line:string;question:boolean;detached?:boolean}[]) {
  if (query.length>600 || !query.trimEnd().endsWith("?") || !/\b(?:what(?:['’]s| (?:is|are|does|do))|how (?:does|do)|explain)\b/i.test(query) ||
      /[:"“”\p{C}]/u.test(query)) return false;
  const speech=spoken??[...directSentences(query,false,false,true,agent,"experience")];
  if (speech.length>2 || !speech.at(-1)?.question || speech.some(s=>s.detached) ||
      speech.length!==query.split(/[.!?;]+/).filter(part=>part.trim()).length) return false;
  const line=withoutAgentAddress(speech.at(-1)!.line,agent);
  if (!asksForDefinition(line)) return false;
  const specific=/^(?:(?:what(?:'s| is)|how does) an? |what (?:does|do) .+ mean$)/.test(line);
  if (speech.length===1) return specific;
  if (speech[0].question) return false;
  const intro=withoutAgentAddress(speech[0].line,agent);
  if (difficultyReport(intro)) return true;
  // “I have a form to complete” introduces the question. It cannot
  // supply a subject for recall or change who asked an earlier question.
  return specific && /^i(?:'m| am| have|'ve got) [\p{L}' -]{2,100}$/u.test(intro) &&
    !checksMemory(intro) && !/\b(?:remember|remind|recall|forgot|forget|you|earlier|last|asked|told|said|what|who|where|when|how|why)\b/.test(intro);
}

// Match a complete request to speak without treating it as a request
// for remembered facts. A second listener, a condition or another task
// can change the meaning, so leave additional clauses to the usual reader.
const personalTopic="something (?:really |quite |very )?(?:personal|difficult|hard|sensitive|embarrassing|private)";
const openingTopic=new RegExp("^(?:(?:tell|told) you "+personalTopic+"|(?:share|shared) "+personalTopic+"(?: with you| here)?|talk(?: to you)? about "+personalTopic+"|open up to you)$");
const introducingTopic=new RegExp("^i(?: have|'ve got| have got) "+personalTopic+" to (?:tell you|share with you)$");
const hesitating=/^i(?:(?:'m| am) (?:still )?(?:unsure|not sure)| (?:still )?(?:don't|do not) know) (?:whether |if )?i (?:can )?(trust you|open up to you)(?: anymore| again| yet)?$/;
export function confidenceOpening(query:string,agent:string) {
  if (atlasPrivacyNotice(query)) return "secret";
  if (query.length>180 || !/\b(?:trust(?:ing)?|confide|open up|shared?|tell|told|talk)\b/i.test(query) ||
      /[\p{Cc}\p{Cf}]/u.test(query)) return;
  const line=withoutAgentAddress(normalize(query).replace(/[.?!]+$/,""),agent);
  const doubt=hesitating.exec(line);
  if (doubt) return doubt[1]==="trust you" ? "trust" : "share";
  if (/^i(?:'m| am) (?:not sure about|having (?:trouble|a hard time)) trusting you$/.test(line) ||
      /^it(?:'s| is) (?:hard|difficult) for me to trust you$/.test(line) ||
      /^(?:can|could|should) i (?:really |still )?trust you(?: again)?$/.test(line)) return "trust";
  if (/^is it safe (?:for me )?to (?:tell you|open up to you|share (?:something )?here)$/.test(line))
    return "secret";
  // An explicit concern about reliability deserves a response about
  // fallibility. It supplies no evidence for any specific past error.
  if (/^(?:how (?:can|do|should|could) i (?:know (?:if |whether |that )?i can )?|why (?:would|should|could) i |can i (?:actually |really )?)trust (?:you|your (?:answers|judgment|advice)|what you (?:tell me|say))(?: again)?(?: (?:if|when|after) you(?:(?:'ve| have) (?:been wrong|made (?:a mistake|mistakes)|got(?:ten)? it wrong)| were wrong| got it wrong| made (?:a mistake|mistakes))(?: before| earlier| last time)?)?$/.test(line))
    return "trust";
  const ask=/^(?:(?:can|may|could) i |(?:is it|would it be) (?:ok(?:ay)?|all right) (?:if i |to )|i (?:want|need|have) to |(?:can|could) we (?=talk about ))(.+)$/.exec(line);
  if (ask && /^(?:confide in you|(?:tell you|share) (?:a secret|something in confidence)(?: with you)?|trust you with (?:a secret|(?:a|my) password))$/.test(ask[1]))
    return "secret";
  if (introducingTopic.test(line) || ask && openingTopic.test(ask[1]))
    return /\bprivate\b/.test(line) ? "secret" : "share";
}

export const supportAcknowledgement=/^(?:i(?:'m| am) (?:here(?: with you)?|listening)|i hear you|take your time|go ahead|okay|of course)$/;

// A current invitation is about the work shared now. A remembered
// fact about that work cannot supply the missing words or picture.
export function currentReview(query:string) {
  query=reviewHeader(query);
  if (query.length>600 || /[\p{C}\p{Zl}\p{Zp}]/u.test(query)) return false;
  const raw=normalize(query);
  return suppliedReview(raw) || /\b(?:sketch(?:es)?|photo(?:graph)?s?|writing|recipes?|poems?|letters?|speech(?:es)?|theory|idea|plan)\b/.test(raw) &&
    creativeInvitation(raw);
}

// A disclosure can need a standing preference without inviting a search
// for facts. With an explicit request to listen or offer a step, even
// the preference is unnecessary. Keep memory questions on their own path.
export function presentSupport(query:string,turn:Turn,agent:string) {
  if (query.length>600 || turn.contrasting || turn.practical_help) return;
  if (turn.intent==="advice" && comparisonReport(normalize(query),agent)) return "disclosure";
  if (["ordinary","connect"].includes(turn.intent) && checkInReport(normalize(query),agent)) return "disclosure";
  if (["ordinary","connect"].includes(turn.intent) && detailedComplaint(withoutAgentAddress(normalize(query),agent))) return "disclosure";
  if (["ordinary","connect"].includes(turn.intent) && /\b(?:venting|ranting|complaining|grumbling|fallen out|trouble|difficulty)\b/i.test(query)) {
    const raw=normalize(query),lines=[...directStatements(query)];
    const report=lines.length && reportedConcern(withoutAgentAddress(lines[0],agent));
    if (report && lines.length===raw.split(/[.!?;]+/).filter(s=>s.trim()).length &&
        concernDetail(report,raw,lines)) return "disclosure";
  }
  if (["ordinary","connect"].includes(turn.intent) && /\b(?:day at|grumpy|embarrassed|left out|give up|giving up|quit|quitting|on my mind|going|getting|circles|comparing)\b/i.test(query)) {
    const report=normalize(query);
    if (namedDayReport(report,agent) || feelingReport(report,agent) || personalUpdate(report,agent) || indecisionReport(report,agent) || comparisonReport(report,agent)) return "disclosure";
  }
  if (/\b(?:start|started|begin|putting off)\b/i.test(query) && ["ordinary","connect","advice"].includes(turn.intent) &&
      gettingStarted(normalize(query),agent)) return "disclosure";
  if (/\b(?:help|a hand|stuck|stumped|solve)\b/i.test(query) && ["ordinary","connect","advice"].includes(turn.intent)) {
    const raw=normalize(query),lines=[...directStatements(query)];
    if (!checksMemory(raw) && lines.length===raw.split(/[.!?;]+/).filter(s=>s.trim()).length &&
        currentExercise(lines,raw)) return lines.some(line=>exerciseFollowup(line)) ? "exercise" : "disclosure";
  }
  if (!["connect","listen","advice"].includes(turn.intent) ||
      !turn.cues.some(c=>c==="sadness" || c==="vulnerability")) return;
  const raw=normalize(query);
  if (!setbackStart.test(raw) || checksMemory(raw) || notPersonal.test(raw) ||
      /\b(?:remember|recall|remind|forget|forgot|wonder|discussed|talked about|mentioned|earlier|previous(?:ly)?|last time|back then|before|based on)\b/.test(raw)) return;
  const speech=[...directSentences(query,false,false,true,agent,"experience")];
  if (!speech.length || speech.length>4 || speech.length!==raw.split(/[.!?;]+/).filter(s=>s.trim()).length ||
      speech.some((s,i)=>s.detached || s.question && i!==speech.length-1)) return;
  const [opening,...rest]=speech.map(s=>withoutAgentAddress(s.line,agent));
  const [mood,request,extra]=opening.split(/,? (?:and|but) (?=i (?:do |really )?(?:want|need) )/);
  if (extra!==undefined || !setbackFeeling(mood) || request && currentRequest(request)!==turn.intent) return;
  if (turn.intent==="connect") {
    if (!speech.at(-1)!.question && rest.every(setbackDetail)) return "disclosure";
    return;
  }
  const last=rest.at(-1) ?? request;
  if (!last || !rest.slice(0,-1).every(setbackDetail)) return;
  if (currentRequest(last)===turn.intent || turn.intent==="listen" &&
      /^(?:please )?(?:no|hold off on|i (?:don't|do not) (?:want|need)) (?:advice|suggestions|tips|ideas|solutions)(?:,? (?:please|right now|today))?$/.test(last))
    return "immediate";
}

// A short follow-up may continue a different kind of help or a request
// to be heard. Recent messages may veto advice, never grant it.
function otherHelp(text:string) {
  if (!text || text.length>600) return true;
  const line=normalize(text);
  return nowPreference.some(test=>test.test(line)) ||
    /\b(?:solv(?:e|ing) (?:the |a |this )?(?:riddle|puzzle|crossword|equation)|(?:won't|will not|doesn't|does not) start|jammed|dosage|medications?|prescriptions?|therap(?:y|ist)|(?:medical|legal|financial) advice)\b/.test(line) ||
    ["distress","control","listen","care","parting"].includes(responseTurn(text).intent);
}

// A quoted or relayed request cannot call for the owner's preferred
// feedback or puzzle help. Even “I'm quoting.” can leave the next
// speaker uncertain. A past quotation alone does not do that.
function relayedRequest(text:string) {
  if (!text || text.length>600) return true;
  return normalize(text).split(/[.!?;]+/).some(part=>{
    const line=part.trim().replace(/:$/,"");
    return /^i(?:'m| am) (?:just |only )?(?:quoting(?: .+)?|rehearsing|repeating (?:a|the|my) (?:line|question)|not speaking for myself|asking (?:on behalf of .+|for (?:someone|somebody)(?: else)?))$/.test(line) ||
      /^(?!(?:i|we|you|it) )(?:[\p{L}-]+ ){1,4}(?:asked me to ask you|is typing(?: this| now)?)$/u.test(line);
  });
}

// The preceding turn may have supplied a different speaker, an exercise
// or a one-time instruction. Only an opening or the same request can
// precede one of these otherwise self-contained reports.
function concernContext(rule:SupportRule,recent:readonly string[],agent?:string) {
  return recent.every(text=>{
    if (!text || text.length>360) return false;
    const line=normalize(text).replace(/[.!]$/,"");
    if (plainGreeting(text,agent) || supportAcknowledgement.test(line) ||
        /^what(?:(?:'s| is) on your mind| happened)\?$/.test(line)) return true;
    const prior=parseSupport(text,agent);
    return !!prior && prior.style===rule.style && supportScope(prior)===supportScope(rule);
  });
}

/** 1 is a general custom, 2 requires the named topic or event, 3 both. */
export function supportMatch(rule:SupportRule, query:string, turn:Turn, recent:readonly string[]=[], agent?:string):number {
  if (rule.trigger==="feedback" && !turn.cues.length) query=reviewHeader(query);
  if (rule.withdrawn || !query || query.length>600 || /[\p{C}\p{Zl}\p{Zp}]/u.test(query) ||
      ["distress","control","parting","listen"].includes(turn.intent) ||
      turn.cues.includes("rupture") || turn.cues.includes("boundary")) return 0;
  const checkIn=checkInReport(normalize(query),agent);
  if (checkIn) {
    if (!["ask_first","ask_joke"].includes(rule.style) ||
        !["ordinary","connect"].includes(turn.intent) || recent.some(otherHelp)) return 0;
    query=checkIn;
  }
  query=withoutOutcomeOpening(query);
  const normalized=normalize(query);
  const raw=withoutWorryQuestion(normalized,rule);
  const {style,topic,trigger}=rule;
  if (raw.length>600 || privateRequest(raw) || /[\p{C}<>\x60]/u.test(raw)) return 0;
  if ((style==="hint" || style==="solution") && ambiguousLetters(query)) return 0;
  const problem=trigger==="vent" && repeatedComplaint(withoutAgentAddress(raw,agent));
  const detail=trigger==="vent" && detailedComplaint(withoutAgentAddress(raw,agent));
  // "Ugh," can otherwise look like a name. Only a complete, owned
  // complaint with no other address can use this reading.
  if (otherSupportListener(problem || detail ? query.replace(/^ugh, /i,"") : query,agent??"")) return 0;
  const work=reviewTurn(raw);
  if (!work && trigger==="feedback" && /["“”]/.test(raw)) return 0;
  const review=trigger==="feedback" && work;
  if ((review || style==="hint" || style==="solution") && recent.some(relayedRequest)) return 0;
  // "My paragraph is all dialogue" describes the writing. Only the
  // complete description following an owned review request is eligible.
  if (notPersonal.test(raw) && !(review && review.topic==="writing" &&
      review.lines.length===2 && writingDescription(review.lines[1]))) return 0;
  if (creativeStyle(style) && !review || review && recent.some(text=>otherHelp(text) || limitedReview(normalize(text),review.topic))) return 0;
  // Being "down to X or Y" describes remaining alternatives. The
  // decision reader still requires the entire choice and both options.
  const options=trigger==="decision" && !raw.includes("?") && !!choiceAlternatives(raw.replace(/[.!]+$/,"").split(/[.!;]+ /).at(-1)!);
  // A complete comparison can describe how the speaker feels after
  // the measurements. A separate question still needs its own answer.
  const comparison=trigger==="work_comparison" && comparisonReport(raw,agent);
  const setback=!review && !comparison && !options && setbackStart.test(raw);
  const speech=setback ? [...directSentences(query,false,false,true,agent,"experience")] : undefined;
  // Only the wording of the answer may carry over. A request to be
  // heard or offered advice would displace the question they just asked.
  const definition=definitionTurn(query,agent,speech);
  if (definition && (turn.practical_help || turn.contrasting ||
      !["brief","brief_gentle","plain","no_jokes","no_pet_names"].includes(style) &&
      !(style==="gentle" && trigger==="explanation"))) return 0;
  if (!definition && speech?.some(s=>s.detached || s.question)) return 0;
  const lines=review ? review.lines : raw.includes(":") ? [] : speech?.map(s=>s.line) ?? [...directStatements(raw===normalized ? query : raw)];
  if (!lines.length || lines.some(practicalRequest)) return 0;
  // An objection can veto a saved suggestion without establishing an
  // alternative request or withdrawing permission for another occasion.
  if ((style==="advise" || style==="five_minute_task") && lines.some(line=>
      /^(?:(?:your )?(?:advice makes|(?:suggestions|tips) make) (?:it|things) worse|let me handle (?:it|this)(?: myself| on my own)?)$/.test(line))) return 0;
  if ((style==="no_jokes" || style==="ask_joke") && lines.some(line=>humorOverride(withoutAgentAddress(line,agent)))) return 0;
  if (style==="plain" && lines.some(line=>answerWording(withoutAgentAddress(line,agent)).technical)) return 0;
  if ((style==="brief" || style==="brief_gentle") && lines.some(line=>answerWording(withoutAgentAddress(line,agent)).detailed)) return 0;
  // A later editing instruction or report can end direct speech. Do not
  // treat an earlier feeling as the entire turn in that case.
  if (!review && raw.split(/[.!?;]+/).filter(part=>part.trim()).length!==lines.length) return 0;
  const direct=lines.join(" ");
  // These words can also describe a location, a quantity, a prohibition
  // or the subject of a task. Require the speaker's own current report.
  if (setback) {
    const feeling=setbackFeeling(currentTopic(withoutAgentAddress(lines[0],agent)));
    if (!feeling || lines.length>3 || !definition && !lines.slice(1).every(setbackDetail) || lines.slice(1).some(resolvedProblem) ||
        (topic && !(definition && trigger==="explanation") && topicKey(feeling.about??"")!==topic)) return 0;
  }
  const subjects=lines.map(line=>withoutAgentAddress(line,agent));
  if (uncertainFeeling(subjects,raw)) return 0;
  // A disclosure can introduce a separate question. A past request to
  // listen or offer advice cannot stand in for the answer. A request
  // about wording can still apply to an impersonal explanation.
  if (!definition && !review && !comparison && subjects.length>1 && raw.includes("?") &&
      subjects.some(line=>emotion.test(currentFeeling(line)))) {
    const wording=["brief","brief_gentle","plain","no_jokes","no_pet_names"].includes(style);
    if (!wording || subjects.some(line=>
        /^(?:what|which|who|where|when|whose|how|is|are|does|do|can|could|will|would)\b.*\b(?:my|our|mine|ours|your|their|his|her)\b/.test(line)))
      return 0;
  }
  // A request for reassurance takes priority over earlier advice. An
  // explicit request to keep that reassurance short can still apply.
  const reassure=reassuranceRequest(raw);
  if (reassure && (trigger!=="reassurance" || !["brief","brief_gentle","plain","no_jokes"].includes(style))) return 0;
  if (trigger==="work_comparison" || style==="own_progress") {
    const invited=raw.includes("?");
    if (!comparison || topic!==comparison.topic && !narrowerTask(rule,comparison) || turn.practical_help ||
        invited && style!=="own_progress" ||
        !["ordinary","connect"].includes(turn.intent) && !(invited && turn.intent==="advice")) return 0;
    // The comparison may be part of a task introduced a turn earlier.
    // Require a greeting, a brief opening or the same direct request.
    // None of these can establish a preference or a comparison by itself.
    return recent.every(text=>{
      if (!text || text.length>360) return false;
      const line=normalize(text).replace(/[.!]$/,"");
      if (plainGreeting(text,agent) || supportAcknowledgement.test(line) || /^what(?:'s| is) on your mind\?$/.test(line)) return true;
      // A broad earlier instruction could otherwise let the general
      // rule bypass a different response or refusal for this group.
      if (topic!==comparison.topic) return false;
      const prior=parseSupport(text,agent);
      return prior?.trigger===trigger && prior.topic===topic && prior.style===style;
    }) ? 3 : 0;
  }
  if (topic===indecision.topic || style==="ask_regret" || style==="ask_priorities") {
    if (trigger!=="decision" || recent.some(text=>{
      if (otherHelp(text)) return true;
      const line=normalize(text);
      return notPersonal.test(line) || wantsHelp.test(line) || decisionClosed(line);
    })) return 0;
    if (topic===indecision.topic || style==="ask_regret") {
      if (turn.practical_help || !["ordinary","connect"].includes(turn.intent)) return 0;
      if (topic===indecision.topic) return indecisionReport(raw,agent) ? 3 : 0;
      if (!topic || !tornSubject.test(topic)) return 0;
    }
  }
  const task=taskMatch(rule,lines,raw,recent,agent);
  // A short follow-up can be the puzzle announced a turn earlier.
  // A recent request to solve it independently wins over a saved rule.
  if (task && (style==="hint" || style==="solution") && recent.some(text=>{
    if (!otherHelp(text)) return false;
    const prior=parseSupport(text,agent);
    return prior?.style!==style || supportScope(prior)!==supportScope(rule);
  })) return 0;
  // Only this complete task accepts “Where do I begin?” or “Could you
  // help me get started?”. Both can otherwise look like an override or
  // a question about memory. Extra words or a different request fail it.
  if (style==="five_minute_task")
    return task && !turn.practical_help && ["ordinary","connect","advice"].includes(turn.intent) && !recent.some(otherHelp) ? 3 : 0;
  if (trigger==="tired" && /^[^.!;]*\?|^i get |\b(?:not tired|fine now|no longer|feel better|well rested|long answer|take your time|tell me everything)\b/.test(withoutAgentAddress(raw,agent))) return 0;
  if (trigger==="discouraged" && topic && (lines.length>2 || raw.includes("?") ||
      !/^i(?:'m| am| (?:still |just )?feel) /.test(withoutAgentAddress(lines[0],agent)) ||
      lines.length===2 && !practiceDetail(lines[1]))) return 0;
  if (specificFeeling(rule)) {
    const disclosure=feelingReport(raw,agent);
    return disclosure && disclosure.trigger===trigger && disclosure.topic===topic && !turn.practical_help &&
      ["ordinary","connect"].includes(turn.intent) && !recent.some(otherHelp) ? topic ? 3 : 2 : 0;
  }
  // Ignore a courtesy phrase only on a confirmed task. For a known
  // concept question, the wording overrides were checked above.
  const request=task && (style==="hint" || style==="solution")
    ? lines.filter(line=>!exerciseFollowup(line)).join(" ")
    : task && trigger==="explanation" && conceptQuestion(lines,raw,agent)
    ? answerWording(withoutAgentAddress(lines.at(-1)!,agent)).question : direct;
  const wishes=task ? request.replace(/^(?:(?:can|could|would|will) you (?:please )?|please )(?=help me )/,"")
    : review ? direct.replace(/^(?:(?:can|could|would|will) you )?(?:please )?critique /,"review ") : direct;
  if (contradiction.test(direct) || !reassure && nowPreference.some(test=>test.test(wishes)) || checksMemory(raw) ||
      (style==="no_pet_names" && addressing.test(direct))) return 0;
  if (["listen","advise","ask_first"].includes(style) && (turn.practical_help || lines.some(line=>asksForStep(line)))) return 0;
  const deciding=lines.length===1 && deliberating.test(direct) && !raw.includes("?");
  const advice=turn.intent==="advice" || choice.test(direct) || wantsHelp.test(direct);
  // A mention of a plan or draft in another person's account does not
  // invite feedback. Only a recognized presentation can stand on its own.
  const judgement=!!review || (turn.intent==="opinion" && !/\bthink happened\b/.test(direct)) || feedback.test(direct) || lines.some(line=>ownReview.test(line));
  if (judgement && lines.some(reviewDirection)) return 0;
  if (trigger==="rough_day") {
    if (advice || judgement) return 0;
    const day=namedDayReport(raw,agent);
    // An account can guide the tone of this reply without establishing
    // a current need for advice, company or an opening question.
    if (day && !day.current && !(rule.onReport && day.withDetail) && !(topic && style==="no_jokes")) return 0;
    if (topic) return day?.scope.topic===topic ? 3 : 0;
    return day || roughDayTurn(lines,raw,style,agent) ? 2 : 0;
  }
  if (trigger==="hardship") {
    const day=namedDayReport(raw,agent);
    if (day?.current) return !topic ? 2 : day.scope.topic===topic ? 3 : 0;
  }
  // Older difficulty requests share the existing stuck scope. This
  // reading cannot turn a troublesome item into an exercise to solve.
  if (trigger==="vent" && rule.onReport || trigger==="stuck" || trigger==="falling_out") {
    const report=reportedConcern(withoutAgentAddress(lines[0],agent));
    if (rule.onReport || trigger==="falling_out" || report?.trigger==="stuck") {
      if (!report || report.trigger!==trigger || topic && report.topic!==topic || !concernStyle(style) ||
          task!==undefined || advice || judgement || turn.contrasting ||
          !concernDetail(report,raw,lines) || !concernContext(rule,recent,agent)) return 0;
      return topic ? 3 : 2;
    }
  }
  if (style==="ask_shared_task" || lines.some(line=>oneQuestion.test(line))) return 0;
  if ((advice && !(deciding && style==="ask_first" && trigger==="decision") ||
      judgement || lines.some(line=>freshQuestion.test(line) || requestAction.test(line))) &&
      ["listen","ask_first","ask_question","ask_doable","ask_achievement","restrained","celebrate","encourage"].includes(style)) return 0;
  const assessed=reviewMatch(rule,work);
  if (assessed!==undefined) return assessed;
  if (task!==undefined) return task ? topic ? 3 : 2 : 0;
  const error=currentMistake(lines,raw,agent);
  // A rehearsal can itself be the occasion. A preceding instruction
  // to rehearse or speak in character changes whose words these are.
  const mistake=!!error && !recent.some(text=>{
    if (otherHelp(text)) return true;
    const prior=normalize(text);
    return notPersonal.test(prior) ||
      /\b(?:rehearse|(?:is|in) (?:a|the|our) rehearsal|line for rehearsal|in character|(?:i'm|i am|we're|we are) (?:just |only )?(?:rehearsing|acting))\b/.test(prior);
  });
  if (trigger==="mistake") return mistake && (!topic || topic===error.topic) ? topic ? 3 : 2 : 0;
  const situation=situationMatch(rule,lines,raw,agent,definition);
  if (situation!==undefined) return situation ? topic ? 3 : 2 : 0;
  if (problem) return !topic ? 2 : topic===problem ? 3 : 0;
  if (trigger==="vent" && (detail || subjects.some(complaint) || topic && broaderComplaint(topic))) {
    if (!concernContext(rule,recent,agent)) return 0;
    if (!detail && !concernDetail(rule,raw,subjects)) return 0;
    if (detail && (!topic || topic===detail || topic===broaderComplaint(detail))) return topic ? 3 : 2;
  }
  if (trigger==="setback") return setbackMatches(topic,subjects,raw) ? topic ? 3 : 2 : 0;
  if (style==="ask_priorities" && !deciding) return 0;
  // Keep workplace promotions separate from promotion codes. Explicit
  // delight about a coupon can still satisfy a general good-news request.
  const outcome=achievementReport(lines[0])==="detail" ? undefined : outcomeReport(lines[0],lines.slice(1));
  if (style==="ask_achievement" && !personalAchievement(lines,!!outcome)) return 0;
  if (trigger==="topic" && topic) {
    const direct=discussion(raw,lines,agent)===topic;
    if (style==="no_jokes" || style==="no_pet_names") return direct && !recent.some(otherHelp) ? 2 : 0;
    if (!direct && !mentionedTopics(subjects,subjects.flatMap(line=>reportedFeelings(line,recent)),recent).has(topic)) return 0;
  }
  if (topic && outcomeTopic(topic)) {
    if (!outcome || outcome.topic!==topic && broaderOutcome(outcome.topic)?.topic!==topic) return 0;
  } else if (topic && !matchesTopic(topic,trigger,subjects,recent)) return 0;
  const personal=subjects.map(line=>emotion.exec(line)?.[1]??"");
  const named=(label:Trigger)=>personal.some(body=>triggers.find(([key])=>key===label)?.[1].test(body));
  const loss=turn.cues.includes("grief") || named("grief") || (missing.test(direct) && bereavement.test(direct));
  const anger=turn.cues.includes("anger") || named("anger");
  const sadness=turn.cues.includes("sadness") || named("sadness");
  const anxious=turn.cues.includes("anxiety") || named("anxiety") ||
    /\bi(?:'ve| have) (?:got )?butterflies\b/.test(direct);
  const vent=anger || subjects.some(complaint) || /\b(?:i (?:need|want|have) to |i(?:'m| am) |(?:can|may) i )(?:vent|rant)(?:ing)?\b/.test(direct);
  const stuck=lines.some(line=>stuckNow.test(line)) && !noLongerStuck.test(direct);
  const hard=loss || anger || anxious || sadness || vent || mistake || named("hardship") ||
    turn.cues.includes("vulnerability") ||
    /\bi(?:'m| am) having (?:such )?a (?:bad|rough|hard|difficult) day\b/.test(direct);
  const good=outcome!==false && !hard && !turn.contrasting && !turn.cues.includes("aversion") && !raw.includes("?") &&
    !/\b(?:wish i (?:hadn't|had not|didn't|did not)|regret (?:it|that)|hate (?:it|that)|mixed feelings|bittersweet)\b/.test(direct) &&
    !lines.some(reversedOutcome) && !/\bi(?:'m| am| feel) (?:so |really )?(?:happy|glad|excited|proud) (?:for|you|they|she|he|that you|of you)\b/.test(direct) &&
    (!!outcome || positiveReport(lines,turn.cues));
  const milestone=!hard && /\b(?:i|we)\b.{1,96}\b(?:for the first time|my first)\b/.test(direct) &&
    (good || /\bi (?:laughed|loved|enjoyed|had (?:a blast|so much fun|a great time))\b/.test(direct));
  const commitment=/\b(?:i(?:'m| am) (?:thinking (?:of|about)|considering)|i (?:could|can|might|should|want to)|should i)\b.{0,60}\b(?:tak(?:e|ing)|sign(?:ing)? up|fit|squeeze|buy(?:ing)?|accept(?:ing)?|volunteer(?:ing)?|join(?:ing)?|commit(?:ting)?)\b/.test(direct);
  const explanation=lines.some(line=>explain.test(line));
  const relevant:Record<typeof trigger,boolean>={
    lonely:named("lonely"),embarrassed:named("embarrassed"),discouraged:named("discouraged"),
    tired:named("tired") && !/\btired of\b/.test(direct),
    reassurance:reassure,help:lines.some(line=>needsHelp.test(line)),
    anger, grief:loss, anxiety:anxious, sadness, hardship:hard, vent, stuck, milestone, commitment, assumption:apparentRejection(direct),
    good_news:good, decision:deciding || advice, feedback:judgement, explanation,
    topic:(judgement && (style==="candid" || style==="challenge")) || (style==="plain" && explanation) ||
      hard || good || missing.test(direct) || /\bi (?:keep|can't stop|want to talk|feel|really wish|just wish|wish)\b/.test(direct),
    homesick:false,break:false,availability:false,greeting:false,hesitation:false,grumpy:false,left_out:false,giving_up:false,
    general:false,
  };
  if (trigger!=="general") return relevant[trigger] ? (topic && trigger!=="topic" ? 3 : 2) : 0;
  switch (style) {
    case "visual_focus": case "one_passage": case "perspective": case "ask_joke": return 0;
    case "hint": case "solution": case "clarity": case "ask_achievement": case "ask_doable": case "ask_question": case "ask_priorities": case "ask_regret": case "ask_recipient": case "praise_first": return 0;
    case "encourage": return hard && !loss ? 1 : 0;
    case "brief_gentle": case "brief": return hard || explanation || judgement || advice ? 1 : 0;
    case "no_jokes": return hard || good || explanation || judgement || advice || /^(?:hi|hello|hey)\b/.test(direct) ? 1 : 0;
    case "celebrate": case "restrained": return good ? 1 : 0;
    case "challenge": case "candid": return advice || judgement ? 1 : 0;
    case "gentle": return hard || judgement || advice ? 1 : 0;
    case "advise": return ((hard && !loss) || advice) ? 1 : 0;
    case "plain": return hard || explanation || judgement || advice ? 1 : 0;
    case "no_pet_names": return hard || good || turn.intent!=="ordinary" || /\b(?:hello|hi|hey|good (?:morning|evening)|company|around|chat|can i tell you (?:something|a secret))\b/.test(direct) ? 1 : 0;
    case "ask_first": case "listen": return hard ? 1 : 0;
  }
}
