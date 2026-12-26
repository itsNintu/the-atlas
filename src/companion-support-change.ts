import { startingTopic } from "./companion-support-start.ts";
import { isAtlasPersonalStyle } from "../plugins/atlas-companion/client.ts";
import { condition, concerning, concernStyle, dayScope, exerciseTopic, scoped, type Condition, type SupportRule } from "./companion-support-scope.ts";
import { actionFromGerund, requestedStyle } from "./companion-support-actions.ts";
import { stepTask } from "./companion-support-tasks.ts";
import { creativeStyle, personalReview, reviewCondition } from "./companion-support-review.ts";

// Match the thing the speaker is retiring, including its object. A
// statement about "listening to records" cannot withdraw a listening cue.
// Never use an absence of recognition to cancel the entire situation.
function namedAction(action:string,scope:Condition,explicit:boolean) {
  let request=action.replace(/^(?:that you |you to |for you to )/,"").replace(/^always /,"")
    .replace(/^cheering me up$/,"cheer me up")
    .replace(/^avoiding /,"avoid ")
    .replace(/^keeping /,"keep ").replace(/^giving (?:me )?/,"give me ")
    .replace(/^offering (?:me )?/,"offer me ").replace(/^starting /,"start ");
  if (scope.trigger==="stuck" && startingTopic(scope.topic)) {
    request=request.replace(/^suggesting /,"suggest ")
      .replace(/^((?:five|5)[- ]minute (?:task|job|(?:first )?step))s$/,"a $1");
    if (/^(?:a|one) (?:five|5)[- ]minute /.test(request)) request="suggest "+request;
  }
  if (scope.trigger==="feedback" && scope.topic)
    request=request.replace(/^(?:you )?challenging /,"challenge ").replace(/^(?:you )?questioning /,"question ")
      .replace(/^(?:you )?pushing back\b/,"push back");
  // A named refusal can use just the object of "give me". Preserve
  // the distinction between encouragement and a request to be gentle.
  if ((scope.trigger==="giving_up" || scope.trigger==="discouraged") &&
      /^(?:(?:a little |some )?encouragement from you|a few words of encouragement(?: from you)?)$/.test(request))
    return "encourage";
  if (scope.trigger==="embarrassed" && scope.topic==="mistake")
    request=request.replace(/^(?:helping me put|help putting) /,"help me put ");
  if (scope.trigger==="work_comparison")
    request=request.replace(/^(bring|help|remind)ing me /,"$1 me ").replace(/^(bring|draw|turn)ing my attention /,"$1 my attention ");
  if (scope.trigger==="decision")
    request=request.replace(/^asking /,"ask ").replace(/^to be asked (?=which (?:option|choice|one) |what matters most|about my priorities)/,"ask me ");
  if (scope.trigger==="grumpy")
    request=request.replace(/^asking /,"ask ").replace(/^checking /,"check ");
  if (scope.topic && (scope.trigger==="stuck" || scope.trigger==="vent"))
    request=request.replace(/^(.*\b(?:advice|suggestions|tips|ideas)) from you$/,"$1");
  if (/^a (?:little )?cheer$/.test(request))
    return scope.trigger==="good_news" ? "celebrate" : undefined;
  // "Withdraw my request for no jokes" retires a restriction. "I no
  // longer want jokes" does not withdraw the no-jokes preference.
  if (/^(?:i |to |not |stop |without |someone |her |him |them )/.test(request)) return;
  // Preserve direct noun readings such as "listening ear". An explicit
  // cancellation can also name the same action as "make a habit of ...".
  let style=stepTask(request,scope) ? "advise" : requestedStyle(request,scope.trigger,true,scope.topic);
  if (!style && explicit) {
    const verb=actionFromGerund(request);
    if (verb!==request) style=requestedStyle(verb,scope.trigger,true,scope.topic);
  }
  if (style==="no_jokes") return explicit || /^you to /.test(action) ? style : undefined;
  if (/^(?:no |never |don't |do not |avoid |skip )/.test(request)) return;
  if (style==="celebrate" && scope.trigger!=="good_news") return;
  return style;
}

const earlier=/^i ((?:once )?(?:asked you (?:for|to)|told you to)|used to ask (?:you (?:for|to)|for)) (.+)$/;
const ownWins=/^(?:always )?(?:celebrate|make a (?:(?:big )?fuss (?:over|about|of)|big deal (?:of|about))) my (?:little |small )?(?:wins|victories|achievements|successes|accomplishments)$/;
const requestForm=/^i (?:take (?:that|my) (?:request|preference) back|(?:withdraw|retract|rescind|take back) (?:that|my) (?:request|preference))(?: (?:for|about|on|that you|to) (.+))?$/;
const refuse=/^(?:(?:please )?stop doing that|(?:i (?:don't|do not) want (?:you to do )?that|(?:please )?(?:don't|do not) do that) any ?more|i no longer want (?:you to do )?that|that(?:'s| is) no longer what i want)$/;
const retirement=/^(?:please )?(?:drop|retire|cancel|end|scrap) (?:it|that|that rule)(?: for good)?$/;
const clarification=/^i(?:'m| am) (?:still )?(?:figuring out|unsure|uncertain|deciding) (?:what|which)(?: kind of)? feedback i (?:like|want|prefer) (?:on|for|about) (my [\p{L} '-]+)$/u;
const completed=/^i (?:don't|do not|no longer) want (?:that|it) (?:to be|as) (?:a|our|the|my) (?:routine|rule|default)(?: any ?more)?$/;

// Resolve the verb of the condition only. A single "when I was nervous"
// can describe one incident, while "whenever I was nervous" names a habit.
const habitualVerbs:Record<string,string>={was:"am",felt:"feel",got:"get",vented:"vent",asked:"ask",shared:"share",mentioned:"mention",needed:"need"};
function earlierCondition(item:string,habitual:boolean) {
  return item.replace(/\b(when(?:ever)?|(?:each|every|any) time|if) i ([a-z]+)\b/,
    (all,when,verb)=>((habitual || when!=="when" && when!=="if") && Object.hasOwn(habitualVerbs,verb))
      ? when+" i "+habitualVerbs[verb] : all);
}

function presentTense(line:string) {
  return line.replace(/^actually,? /,"").replace(/^i(?:'m| am) (taking|withdrawing|retracting|rescinding) /,
    (_,verb)=>"i "+(verb==="taking" ? "take" : verb.slice(0,-3))+" ");
}

// A bare "I take that back" has no reliable antecedent. A question
// identifying an old rule needs a separate, direct instruction to end it.
export function withdrawal(lines:string[],question:boolean):SupportRule|undefined {
  if (!lines.length || lines.length>2) return;
  const [statement,followup]=lines;
  const present=presentTense(statement);
  // The first sentence supplies one action and its condition. Only the
  // adjacent, present cancellation can give that older request an effect.
  const description=followup && !question && earlier.exec(present);
  if (description) {
    const now=presentTense(followup);
    const revoke=requestForm.exec(now);
    if (!(revoke && !revoke[1] || retirement.test(now) || completed.test(now) || refuse.test(now))) return;
    const [,intro,item]=description;
    const addressed=intro.endsWith(" to") && !intro.startsWith("once ") ? item : undefined;
    const habitual=intro.startsWith("used to ") || /\b(?:rule|routine|default)\b/.test(now);
    return namedWithdrawal(earlierCondition(item,habitual),true,addressed);
  }
  const request=requestForm.exec(present);
  const rule=/^(?:please )?(?:drop|retire|cancel|scrap|end) (?:my|that|our|the) (?:old |standing )?(?:rule|request|preference) (?:for|about|on|that you) (.+)$/.exec(present);
  const old=/^(?:that|our|the|my) (?:old |standing )?(?:rule|request|preference) (?:about|for|that you) (.+)$/.exec(present);
  const prior=/^(?:(?:please )?scratch|i take back) what i said about (.+)$/.exec(present);
  const changed=/^i (?:no longer want|don't want|do not want) (.+?)(?: anymore| any more)$/.exec(present) ??
    /^i no longer want (.+)$/.exec(present);
  if (!request && !rule && !old && !prior && !changed) return;
  if (question && !old) return;
  let item=request?.[1] ?? rule?.[1] ?? old?.[1] ?? prior?.[1] ?? changed?.[1];
  if (old) {
    if (!followup || !retirement.test(followup)) return;
  } else if (followup && !(prior && completed.test(followup))) {
    const detail=request && !item && clarification.exec(followup);
    if (!detail) return;
    item="feedback on "+detail[1];
  }
  if (!item) return;
  // “My request to ...” must name the listener's action in this scope.
  // Don't extend the older avoid/listen forms to arbitrary infinitives.
  if (request && present.endsWith(" to "+item) && !/^(?:avoid|listen)\b/.test(item)) {
    const named=namedWithdrawal(item,true);
    if (named?.withdrawn && named.withdraws==="hint" && named.topic && exerciseTopic(named.topic) &&
        /^(?:give|offer|show) me /.test(item)) return named;
    // "Check whether I'd like advice" identifies who is being
    // offered help. A report of checking on someone else cannot.
    if (named?.withdrawn && named.withdraws==="ask_first" &&
        /^(?:ask me|check(?: with me)?) (?:if|whether) i(?:'d| )/.test(item)) return named;
    if (named?.withdrawn && named.onReport && named.trigger!=="rough_day" && concernStyle(named.withdraws)) return named;
    if (named?.withdrawn && named.trigger==="topic" && named.lesson && named.withdraws==="plain") return named;
    // "My request to keep your replies short when ..." identifies
    // both the listener's action and a specific occasion.
    if (named?.withdrawn && named.topic && (named.trigger==="explanation" ||
        named.trigger==="availability" && /\byour (?:replies|answers|responses)\b/.test(item)) &&
        (named.withdraws==="plain" || named.withdraws==="brief" || named.withdraws==="brief_gentle")) return named;
    if (named?.withdrawn && named.topic &&
        (named.trigger==="feedback" && named.withdraws==="challenge" ||
         named.trigger==="rough_day" && named.withdraws==="no_jokes" ||
         (named.trigger==="giving_up" || named.trigger==="discouraged") && named.withdraws==="encourage")) return named;
    return named?.withdrawn && (creativeStyle(named.withdraws) || isAtlasPersonalStyle(named.withdraws) ||
      named.withdraws==="ask_joke" || named.withdraws==="ask_regret" || named.withdraws==="ask_priorities") ? named : undefined;
  }
  if (request || rule || old) {
    const work=/^feedback (?:on|for|about) (my .+)$/.exec(item)?.[1];
    if (work) {
      const target=concerning("feedback",work);
      return target && {...target,withdrawn:true,revised:true};
    }
    const day=dayScope(item.replace(/^support (?:on|for) /,""));
    if (day) return {...day,withdrawn:true,revised:true};
    const only=/^(?:when(?:ever)?|(?:each|every|any) time) ((?:i(?:'m|'ve)?|we (?:talk (?:about|through)|work through|discuss)|you (?:review|explain|critique|comment on|greet me)|(?:a|my) friend cancels on me) .+|you give me (?:writing feedback|feedback (?:on|about) my .+))$/.exec(item);
    if (only) {
      const target=only[1].startsWith("you give me feedback ") ? reviewCondition(only[1])??undefined : condition(only[1]);
      return target && {...target,withdrawn:true,revised:true};
    }
  }
  const addressed=present.endsWith(" that you "+item) ? item :
    changed || present.endsWith(" for "+item) ? /^you to (.+)$/.exec(item)?.[1] : undefined;
  return namedWithdrawal(item,!changed,addressed);
}

function namedWithdrawal(item:string,explicit:boolean,addressed?:string):SupportRule|undefined {
  // "My small wins" can name the recurring occasion directly. Require
  // the listener's action and the speaker's own unqualified plural.
  if (addressed && ownWins.test(addressed))
    return {trigger:"good_news",withdraws:"celebrate",withdrawn:true,revised:true};
  if (!/\b(?:when(?:ever)?|(?:each|every|any) time|if) (?:i|we|you|(?:a|my) friend cancels on me)\b/.test(item) &&
      !/ on \w+ days at [\p{L} -]+$/u.test(item)) return;
  // The "if" belongs to the question they no longer want, leaving
  // the following "when" to identify the affected situation.
  if (!explicit) item=item.replace(/^to be asked (?:if|whether) (?=i(?:'m| am) (?:up for|in the mood for) a joke )/,"ask me whether ");
  const target=scoped(item);
  if (!target || target.trigger==="general" || !target.action) return;
  const {action,...scope}=target;
  const withdraws=namedAction(action,scope,explicit);
  if (creativeStyle(withdraws) && !personalReview(item)) return;
  if (withdraws) return {...scope,withdraws,withdrawn:true,revised:true};
}
