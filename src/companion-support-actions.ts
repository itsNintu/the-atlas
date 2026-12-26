import { startingTopic } from "./companion-support-start.ts";
import type { SupportStyle, Trigger } from "./companion-support-scope.ts";
import { asksRegret, tornSubject } from "./companion-support-indecision.ts";
import { creativeAction, praiseOpening } from "./companion-support-review.ts";

function requestWords(action:string) {
  return requestBody(action).replace(/^(?:i (?:now )?(?:prefer|like|want) (?:you to |that you )|please )/,"")
    .replace(/,? (?:from now on|going forward|from here on)$/,"");
}

// A contrast names both actions. Require an affirmative request on one
// side and the complete, opposing response on the other. “Listening to
// the radio” and “don't give advice” must not match a switch to advice.
export function supportContrast(action:string) {
  const pair=/^(.+?)(?:,? (?:instead of|rather than)|, not) (.+)$/.exec(action);
  if (!pair) return;
  const [,next,prior]=pair, request=requestWords(next);
  if (/^(?:just )?(?:listening(?: to me)?|hearing me out|a listening ear)$/.test(prior) &&
      /^(?:(?:give|offer|suggest) (?:me )?|i (?:now )?(?:want|prefer) )(?:(?:practical )?advice|(?:a|one) (?:practical (?:step|tip)|next step))$/.test(request))
    return {next,replaces:"listen" as const};
  if (/^(?:(?:(?:giving|offering) (?:me )?)?(?:practical )?(?:advice|suggestions)|(?:trying to )?(?:fix|solve) it)$/.test(prior) &&
      /^(?:just )?(?:listen(?: to me)?(?: first)?|hear me out)$/.test(request))
    return {next,replaces:"advise" as const};
}

// Styles collapse distinctions useful for presentation. Only report
// a directly supported action. “No advice” can select a listening cue
// but does not establish that the user asked to be heard out first.
export function describeRequest(action:string,style:SupportStyle,beforeAdvice:boolean) {
  const request=requestWords(action);
  if (style==="ask_first" && /^(?:ask(?: me)?|check with me) (?:first )?before (?:giving|offering|you (?:give|offer)) (?:me )?advice$/.test(request))
    return "You asked me to check with you before offering advice.";
  if (beforeAdvice) return;
  if (style==="listen" && /^listen(?: to me)?(?: first)?$/.test(request))
    return request.endsWith(" first") ? "You asked me to listen first." : "You asked me to listen.";
  if (style==="listen" && /^just listen(?: to me)?$/.test(request))
    return "You asked me to just listen.";
  if (style==="listen" && request==="hear me out") return "You asked me to hear you out.";
  if (style==="gentle" && request==="be gentle") return "You asked me to be gentle.";
  if (style==="candid" && request==="be direct") return "You asked me to be direct.";
  if (style==="challenge" && request==="challenge my assumptions") return "You asked me to challenge your assumptions.";
  if (style==="hint") return "You asked me for a hint.";
  if (style==="clarity") return "You asked me to say where your work becomes hard to follow.";
  if (style==="brief") return "You asked me to keep my reply short.";
  if (style==="no_jokes") return "You asked me to avoid jokes.";
  if (style==="ask_regret") return "You asked me to ask which option you would regret missing.";
  if (style==="ask_priorities") return "You asked me to check what matters most to you.";
  if (style==="encourage") return "You asked me for encouragement.";
  if (style==="praise_first") return "You asked me to start with something positive.";
  if (style==="ask_achievement") return "You asked me to ask what you feel most proud of.";
  if (style==="ask_doable") return "You asked me to ask what still feels manageable.";
  if (style==="ask_joke") return "You asked me to check whether you’re up for a joke.";
  if (style==="perspective") return "You asked me to help you put the mistake in perspective.";
  if (style==="own_progress") return "You asked me to bring the focus back to your own progress.";
  if (style==="five_minute_task") return "You asked me to suggest one five-minute first step.";
  if (style==="ask_question") return "You asked me to ask a follow-up question.";
  if (style==="advise" && /^(?:(?:give|offer) (?:me )?|i (?:now )?(?:want|prefer) )(?:practical )?advice$/.test(request))
    return request.endsWith("practical advice") ? "You asked me for practical advice." : "You asked me for advice.";
  if (style==="advise" && /^(?:offer|give|suggest) (?:me )?(?:one|a) next step$/.test(request))
    return "You asked me to suggest one next step.";
  if (style==="advise" && /^(?:offer|give) (?:me )?(?:one|a) practical step$/.test(request))
    return "You asked me to offer one practical step.";
  if (style==="advise" && /^(?:offer|give|suggest) (?:me )?(?:one|a) practical tip$/.test(request))
    return "You asked me to offer one practical tip.";
}

// Match the requested behavior and its object. Matching the adjective
// alone would mistake "direct flights" for a request for candor or "I hate
// honey" for a restriction on forms of address.
const noPet = [
  /^(?:(?:don't|do not|never|stop|avoid|skip|drop|no more)|i (?:don't like|hate|dislike|don't want|don't do|prefer no)) (?:you )?(?:us(?:e|ing) |call(?:ing)? me (?:by )?|address(?:ing)? me (?:as|with) |being called )?(?:all |any |the |those |your )?(?:pet names?|nicknames?|terms of endearment)(?: (?:for me|with me|when (?:we talk|you address me)|please|anymore|in (?:our|your) (?:chats|replies)))?$/,
  /^(?:don't|do not|never|stop|avoid|i (?:hate|dislike|don't like|don't want|prefer not to)) (?:you )?(?:call(?:ing)? me|being called|(?:to )?be called|address(?:ing)? me as) (?:sweetheart|honey|darling|sweetie|love|dear|babe|baby)(?: or (?:sweetheart|honey|darling|sweetie|love|dear|babe|baby))?(?: (?:anymore|please))?$/,
  /^no (?:more )?(?:pet names|nicknames|terms of endearment)(?: (?:for me|please))?$/,
];
export const askFirst=[
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?(?:whether|if) (?:i(?:'m| am) (?:open to|up for|ready for|in the mood for)|i (?:want|need|would like)|i'd like) (?:any |some |your |practical )?(?:advice|suggestions|ideas|help)(?: first| before (?:(?:you (?:give|offer|suggest)|giving|offering|suggesting) (?:me )?any|(?:you tell|telling) me what to (?:do|try|change)))?$/,
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?before (?:giving|suggesting|offering|you (?:give|suggest|offer)) (?:me )?(?:advice|a fix|ideas|help|solutions|suggestions)$/,
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?(?:whether|if) i(?: (?:want|need|would like|am looking for)|'d like) (?:a |some |your |you to |practical )?(?:company|comfort|support|listening|listen|to vent|help|a plan|ideas|advice|suggestions|solutions)(?: or (?:a |some |your |you to |need |want |practical |just )?(?:company|comfort|support|listening|listen|to vent|venting|help|plan|ideas|advice|suggestions|solutions))?(?: before (?:you (?:start )?)?(?:give|giving|offer|offering|suggest|suggesting) (?:me )?(?:advice|help|solutions|a fix|suggestions))?(?: first)?$/,
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?what (?:(?:kind|type) of (?:support|help) )?i (?:want|need)(?: first)?$/,
];

// Only the noun “present” in a choice of gifts has this meaning.
// Keep the occasion, including for a later withdrawal.
export function giftForms(topic?:string) {
  if (topic) topic=tornSubject.exec(topic)?.[2]??topic;
  const gift=topic && /^((?:birthday|wedding|holiday|anniversary|graduation|christmas|thank-you) )?(?:gift|present)s?$/.exec(topic);
  if (gift) return ["gift","gifts","present","presents"].map(name=>(gift[1]??"")+name);
}

// The ordering phrase belongs to the same request to elicit priorities.
// Do not discard an unknown ending that might specify a second action.
function asksPriorities(body:string) {
  const first=/^before ([^,]+), (.+)$/.exec(body);
  const ordered=first ? first[2]+" before "+first[1] : body;
  const request=ordered.replace(/ before (?:(?:you (?:recommend|suggest|propose)|recommending|suggesting|proposing) (?:one|anything|an option|a choice)|you (?:weigh in|steer me either way|(?:pick|choose) a favou?rite))$/,"");
  if (first && request===ordered) return false;
  const ask=first ? requestedAction(request) : request;
  return !!ask && /^(?:ask(?:ing)?(?: me)?|find out|check(?: with me)?) (?:first )?(?:(?:what matters|(?:what|which) (?:things|factors) matter) most(?: to me)?|what i (?:care about|value) most|what(?:'s| is) most important to me|what (?:my )?priorities are|about my priorities|which of my (?:goals|priorities) comes first)(?: first)?$/.test(ask);
}

// A nudge by itself can concern any action. Require an explicit
// contrast with revealing a solution, or the word "hint" or "clue".
const listenThrough=/^listen(?: to me)? and let me (?:vent|rant|talk it (?:through|out)|finish|get (?:this|it|things) (?:all )?out)$/;
function asksHint(body:string) {
  // Keep a reservation of the answer attached to one addressed hint.
  // A different task, solver or additional instruction can't qualify.
  const reserved=/^(.+?) so (?:that )?i (?:can|get to) (?:(?:finish|solve) it|(?:figure|work) it out) (?:myself|on my own)$/.exec(body);
  if (reserved) return /^(?:give|show|offer) me (?:just |only )?(?:a|one) (?:small |tiny |little |gentle |subtle |single )?(?:hint|clue)$/.test(reserved[1]);
  const inclusive=body.replace(/, even if the (?:answer|solution|winning move) (?:looks|seems|is) obvious(?: to you)?$/,"");
  const action=inclusive.replace(/ without (?:giving (?:me |away )?|revealing |telling me |showing me )?the (?:answer|solution|winning move)$/,"");
  if (action!==inclusive && /^nudge me in the right direction$/.test(action)) return true;
  return /^(?:(?:give|offer|show) (?:me )?|stick to )?(?:just |only )?(?:a |one )?(?:small |tiny |little |gentle |subtle |single )?(?:hints?|clues?)(?: (?:first|from you|at a time|and stop there|and leave the (?:answer|solution|rest) (?:to me|for me to (?:figure|work) out)|(?:instead of|rather than) (?:the |a )?(?:answer|solution)|(?:from you )?is all i (?:ever )?(?:need|want)(?: from you)?))?$/.test(action);
}
const styleForms: [SupportStyle, RegExp[]][] = [
  ["solution", [
    /^(?:(?:give|show|tell) me )?the (?:full |complete )?(?:answer|solution)(?: (?:instead of|rather than) (?:a hint|hints|clues))?$/,
  ]],
  ["clarity", [
    /^(?:tell me|say|point out) (?:straight |directly |honestly )?(?:where (?:i lose you|you get lost|it gets confusing|it becomes hard to follow)|what(?:'s| is) (?:confusing|hard to follow))$/,
  ]],
  ["brief_gentle", [
    /^(?:(?:keep|make) (?:it|things|(?:your|the) (?:answer|reply|response|feedback|answers|replies|responses))|be) (?:(?:short|brief|concise) and gentle|gentle and (?:short|brief|concise))$/,
  ]],
  ["brief", [
    /^(?:(?:keep|make) (?:it|things|(?:your|the) (?:answer|reply|response|feedback|answers|replies|responses)) (?:very )?(?:brief|short|concise)|(?:a )?(?:brief|short|concise) (?:answer|reply|response|feedback|answers|replies|responses)(?: from you)?|be (?:brief|concise))$/,
    /^(?:(?:keep|limit) (?:it|(?:your|the) (?:answer|reply|response|answers|replies|responses)) to|(?:answer|reply|respond) in) (?:just )?(?:a sentence or two|(?:a couple of|one or two|two) (?:short )?sentences)$/,
    /^(?:a sentence or two|(?:a couple of|one or two|two) (?:short )?sentences)(?: from you)? (?:will do|(?:is|are) (?:enough|plenty|all i (?:need|want)))$/,
  ]],
  ["no_jokes", [
    /^leave (?:the |any )?(?:jokes|humou?r|teasing) out(?: of your (?:answer|reply|response))?$/,
    /^(?:(?:skip|avoid|no|leave out|hold|drop) (?:the |any )?(?:jokes|humou?r|teasing)|(?:don't|do not|never) (?:joke|make jokes|crack jokes|tease me|use humou?r))$/,
  ]],
  ["encourage", [
    /^(?:a few words of )?encouragement from you$/,
    /^(?:(?:give me|offer me) (?:a (?:little )?pep talk|(?:a little |some )?encouragement|a few words of encouragement)|(?:a )?(?:little )?pep talk(?: from you)?|encourage me|cheer me up)$/,
    /^i could (?:always |really )?use (?:a (?:little )?pep talk|(?:a little |some |a few words of )?encouragement)(?: from you)?$/,
  ]],
  ["ask_question", [
    /^ask(?:ing)? me (?:(?:one|a) (?:gentle )?(?:follow[- ]up )?question|(?:follow[- ]up )?questions)$/,
  ]],
  ["praise_first", [
    /^(?:tell me|name|point out) one (?:thing (?:that works|you like)|strength) first$/,
    /^(?:start|begin|lead) by (?:telling me|naming|pointing out) one (?:thing (?:that works|you like)|strength)$/,
    /^(?:say|tell me|point out) (?:what works(?: well)?|what you like|what(?:'s| is) good about it) (?:first|before (?:discussing|mentioning|pointing out|getting (?:in)?to) (?:the |any )?(?:flaws|problems|weaknesses|mistakes))$/,
  ]],
  ["listen", [
    /^(?:(?:sit|stay|be) with (?:me|it|this|that|the (?:feeling|detail|moment))|listen(?:ing)?(?: to me)?|hear(?:ing)? me (?:out|first)|let(?:ting)? me (?:vent|rant|talk(?: it (?:out|through))?|get (?:it|this|things) (?:all )?out|finish)|(?:a )?(?:listening|sympathetic) ear|(?:some )?(?:quiet )?(?:company|presence)|space to (?:vent|talk)|give me (?:room|space) to (?:vent|talk))(?: (?:first|initially|for a (?:moment|minute|bit|while)|in silence))?$/,
    /^(?:(?:stay|staying) with (?:me|the detail)(?: i've given you| i shared)?|wait for me to ask(?: for (?:advice|ideas|solutions|help))?)$/,
    /^(?:(?:don't|do not|never|no|skip|avoid|hold off on) (?:jump(?:ing)? (?:straight )?(?:in|to) |try(?:ing)? to |(?:give|giving|offer|offering|suggest|suggesting) (?:me )?)?(?:fix(?:ing)?(?: it| things| anything| this)?|make it better|solv(?:e|ing)(?: it)?|solutions?|advice|suggestions?))(?: (?:first|right away|until i ask))?$/,
  ]],
  ["restrained", [
    /^(?:can|could) we keep (?:it|things) (?:low[- ]key|understated)$/,
    /^(?:keep (?:it|things|your response|your reaction|the celebration|your congratulations) |a |an )?(?:low[- ]key|quiet|understated|simple|muted|subdued|small|modest)(?: (?:celebration|response|acknowledg(?:e)?ment|congratulations|praise|well done|reaction|cheer))?$/,
    /^(?:no|skip|avoid|don't|do not|never) (?:make |making )?(?:a |the |any |much |big )*(?:fuss|big deal|cheerleading|hype|fireworks|party|confetti)(?: (?:over me|(?:of|about) it))?$/,
  ]],
  ["plain", [
    /^(?:(?:use|speak|write|stick to|keep (?:things|explanations?) in|explain (?:things |it )?in|put (?:things |it )?in|give me) (?:very )?)?(?:(?:plain|simple)(?: everyday)?|clear|ordinary|everyday|jargon[- ]free|straightforward) (?:english|words|language|terms|explanations)$/,
    /^(?:speak plainly|(?:avoid|skip|no|don't use) (?:the )?(?:jargon|technical terms))$/,
  ]],
  ["gentle", [
    /^(?:go easy on me|take it easy on me|be kind to me)$/,
    /^(?:slow down and )?(?:(?:be|stay|go|speak|talk to me|treat me|use|have|a|some) )?(?:(?:very|a little|extra|really) )?(?:gentle|gently|softly|kind|kindness|sympathy|reassurance|(?:gently )?reassure me|encouragement|tender|patient|comfort me|comfort|careful with (?:me|your words))(?: (?:feedback|replies|answers|responses?|words|tone|voice|approach|criticism|at first|first))?$/,
  ]],
  ["challenge", [
    /^play devil's advocate and (?:tell me|show me|point out) (?:what|where) (?:it )?could go wrong$/,
    /^(?:challenge|question|push back(?: on)?|poke holes in|stress[- ]test) (?:me|my (?:reasoning|logic|assumptions?|thinking|view|arguments?|ideas?|plans?|proposals?)|it|them)$/,
    /^(?:push back|disagree|play devil's advocate|argue (?:against it|the other side)|hear both sides|(?:a |the |one |your |strongest )*(?:challenge|reality check|counter[- ]?arguments?|pushback|objections?))$/,
    /^(?:hear|offer|give|show|tell|raise|name|point out|lead with|start with) (?:me )?(?:one |a |the |your |my |best |strongest |serious |honest )*(?:counter[- ]?argument|counterpoint|objection|downside|weakness|flaw|case against|argument against|other side|reason (?:not to|against it))(?: it)?(?: first)?$/,
  ]],
  ["candid", [
    /^(?:give it to me straight|give me your (?:honest|candid|frank|unvarnished) (?:view|opinion|take|assessment|feedback))(?:,? even if it (?:stings|hurts))?$/,
    /^(?:(?:be|stay|a|an|give me|tell me|speak|talk to me|your) )?(?:(?:completely|brutally|really|totally|very) )?(?:direct|directly|honest|honestly|frank|frankly|candor|candour|candid|candidly|honesty|directness|blunt|straight|straightforward|the truth|unvarnished|it straight|what you really think)(?: (?:feedback|replies|answers?|response|words|criticism|advice|opinions?|assessment|first))?$/,
    /^(?:don't|do not|never|no) sugar[- ]?coat(?:ing)?(?: it| things| the bad news)?$/,
  ]],
  ["celebrate", [
    /^(?:a proper cheer|make a (?:big )?fuss (?:over|about) (?:me|it|my good news))$/,
    /^(?:celebrat(?:e|ing)(?: it| my wins)?|cheer(?:ing)?(?: me(?: on)?)?|make some noise|make a (?:(?:big )?fuss|big deal)|(?:a |go |be )?(?:enthusiastic|excited|big|loud) (?:reaction|celebration|cheer|congratulations)|get excited|hype me up|congratulate me)$/,
  ]],
  ["advise", [
    /^make (?:a (?:practical |concrete )?suggestion|(?:some )?(?:practical |concrete )?suggestions)$/,
    /^(?:give|offer|suggest|show) (?:me )?(?:just |only )?(?:one|a) (?:small |simple |practical |concrete )?(?:thing (?:i (?:can|could) (?:do|try)|to try)|step i (?:can|could) take)(?: (?:first|next|to get started))?$/,
    /^(?:(?:help me (?:pick|choose|find|identify)|give|show|tell|offer|suggest|propose|help|walk|share) (?:me )?)?(?:some |a |an |one |the |specific |concrete |next |small |practical |actionable |useful |possible |first |clear |single |simple )*(?:steps?|tips?|suggestions?|adv(?:ice|ise)|solutions?|ideas?|options?|plans?|way forward|thing (?:i can do|to try|to do)|what (?:i (?:can|should) |to )do|work (?:it|things) out|figure (?:it|things) out)(?: (?:at a time|to try|first|right away))?$/,
  ]],
];

export const ruleRequest=/^(?:(?:can|could|would|will) you (?:please )?make a habit of (?=asking (?:me |what |which ))|(?:can|could) we (?:please )?make (?:it|this) (?:a |our )?rule that you |let's make it a rule that you |(?:please )?make it a habit to (?=(?:offer|give|ask|tell) me ))/;

// Unwrap an addressed action only. Recurrence is checked separately.
// Restore just the verb and keep its object, recipient and qualifications.
const responseVerbs=new Map(Object.entries({
  asking:"ask",checking:"check",listening:"listen",hearing:"hear",encouraging:"encourage",
  cheering:"cheer",keeping:"keep",giving:"give",offering:"offer",using:"use",avoiding:"avoid",
  telling:"tell",being:"be",leaving:"leave",celebrating:"celebrate",suggesting:"suggest",
  making:"make",challenging:"challenge",questioning:"question",sticking:"stick",
}));
// A withdrawal can name the same action. Keep the entire object and
// every later clause for the caller's complete request check.
export function actionFromGerund(action:string) {
  return action.replace(/^[a-z]+ing(?= |$)/,verb=>responseVerbs.get(verb)??verb);
}

function habitualAction(action:string) {
  const gerund=action.replace(/^(?:(?:can|could|would|will) you )?(?:please )?make a (?:point|habit) of /,"");
  if (gerund===action) return action;
  const request=actionFromGerund(gerund);
  return request===gerund ? action : request;
}

function requestBody(action:string) {
  const request=habitualAction(action);
  return request===action ? action.replace(ruleRequest,"") : request;
}

// A preference can name the desired result directly ("I prefer a hint")
// or address the listener ("I'd prefer you to give me a hint"). Keep
// any other subject or infinitive intact so a personal plan cannot turn
// into a direction to the listener.
function requestedAction(request:string) {
  const phrase=request.replace(/^(?:i (?:(?:generally|usually|really|always|much|now|tend to) )?(?:like|prefer|need|want|appreciate|respond (?:best|better) to|do (?:best|better) with)|i(?:'ve| have) always preferred|i(?:'d| would) (?:always )?(?:like|rather|prefer|love)|it helps me when|my preference is|what (?:helps|works for) me (?:most )?is) /,"");
  let action=phrase;
  if (phrase!==request) {
    action=phrase.replace(/^(?:(?:it when|it if|that) )?you(?:'d)? (?:to )?/,"");
    if (action!==phrase) action=habitualAction(action);
    else {
      if (/^i(?:'d| would) (?:always )?rather /.test(request) ||
          /^(?:(?:just|really|always) ){0,2}(?:listening|cheering|celebrating|asking|checking)\b/.test(action)) return;
      action=action.replace(/^to (?=hear (?:both sides|one objection|a counterargument)\b)/,"");
    }
  } else {
    action=phrase.replace(/^(?:(?:that|this)(?:'s| is) (?:always )?your cue to|could you|can you|would you|will you) /,"");
  }
  return action.replace(/^(?:(?:please|always|usually|really|just|first|start by(?! (?:telling me|naming|pointing out) one\b)|a little|some|have|getting) ){0,4}/,"");
}

export function requestedStyle(action:string, trigger:Trigger,standing:boolean,topic?:string) {
  // Removing an intervening condition can leave a space before a comma.
  const request=requestBody(action).replace(/ +,/g,",")
    .replace(/^(?:(?:and|please|always|just|first|usually|generally|then|really|now|explicitly|start with(?! (?:praise|a compliment|something positive|something you like|what works|one (?:thing (?:i did well|that works|you like)|strength))\b)) ){0,4}/,"")
    .replace(/,? (?:please|(?:from now on|from here on|in future|going forward|by default|instead|every time|each time)(?:,? please)?)$/,"")
    .replace(/^make (listening(?: to me)?|hearing me out|asking (?:me )?before (?:giving|offering) advice) (?:your|our|the) default$/,"$1")
    .replace(/^i prefer (?:that )?you (?:to )?(?=never |avoid |stop |don't )/,"")
    .replace(/^call me by my (?:first )?name, /,"")
    .replace(/ (?:then|from anyone)$/,"");
  if (noPet.some(pattern=>pattern.test(request))) return "no_pet_names";
  if (!standing) return;
  if (/^(?:i (?:don't|do not) (?:need|want) (?:any |a )?(?:solutions|advice|suggestions|silver lining)|(?:don't|do not) rush to (?:offer|give)(?: me)? advice|i (?:want|need) to be heard(?:,? not fixed)?)$/.test(request))
    return "listen";
  if (trigger==="good_news" &&
      /^a (?:quiet|understated|low[- ]key) (?:acknowledg(?:e)?ment|reaction|response) from you (?:is|would be) (?:plenty|enough|all i (?:need|want))$/.test(request))
    return "restrained";
  if ((trigger==="discouraged" || trigger==="giving_up") &&
      /^(?:a little |some |a few words of )?encouragement from you would (?:really )?help(?: me)?$/.test(request))
    return "encourage";
  const body=requestedAction(request);
  if (!body) return;
  if (["anxiety","discouraged","giving_up","hesitation","setback"].includes(trigger) && /^cheer(?:ing)? me on$/.test(body))
    return "encourage";
  if (trigger==="good_news" && /^give me a (?:big|loud|proper) cheer$/.test(body)) return "celebrate";
  if ((trigger==="stuck" || trigger==="vent") && topic &&
      /^(?:practical |concrete )?(?:advice|suggestions|tips) (?:on|about) what to (?:do|try) (?:next|about it)$/.test(body)) return "advise";
  if ((trigger==="stuck" || trigger==="vent") && topic && /^i(?:'d| would)? (?:prefer|like|want|need) /.test(request) &&
      /^(?:practical |concrete )?(?:advice|tips|suggestions|ideas) from you$/.test(body)) return "advise";
  if (trigger==="embarrassed" && topic==="mistake" &&
      /^help me put (?:it|the mistake|my mistake) in perspective$/.test(body)) return "perspective";
  if (trigger==="work_comparison" && (!/^i\b/.test(request) || /\byou\b/.test(request)) &&
      (/^(?:bring me back to|(?:turn|draw|bring) my attention back to|(?:help me|remind me to) (?:(?:re)?focus on|look at)) my own progress$/.test(body) ||
       /^remind me how far i(?:'ve| have) come(?: since i (?:started|began))?$/.test(body))) return "own_progress";
  if (trigger==="decision" && (!/^i\b/.test(request) || /\byou\b/.test(request)) && asksRegret(topic,body))
    return "ask_regret";
  if ((trigger==="grumpy" && !topic || trigger==="rough_day" && topic) &&
      /^(?:ask(?: me)?|check(?: with me)?) (?:whether|if) i(?:'m| am) (?:up for|in the mood for) a joke(?: first)?$/.test(body))
    return "ask_joke";
  if (trigger==="feedback" && topic) {
    if (/^(?:don't|do not|never) sugar[- ]?coat (?:the|your) feedback$/.test(body)) return "candid";
    const style=creativeAction(body,topic);
    if (style) return style;
  }
  // A duration is part of the request. Neither a different interval
  // nor a different occasion may select this fixed suggestion.
  if (trigger==="stuck" && startingTopic(topic) &&
      /^(?:suggest|offer|give) (?:me )?(?:just |only )?(?:a|one) (?:(?:five|5)[- ]minute (?:task|job|(?:first )?step)|(?:task|job|thing|first step) i (?:can|could) do in (?:five|5) minutes)$/.test(body))
    return "five_minute_task";
  if (/^leave (?:out (?:any |the )?(?:pet names?|nicknames?|terms of endearment)|(?:any |the )?(?:pet names?|nicknames?|terms of endearment) out)(?: (?:for me|with me))?$/.test(body)) return "no_pet_names";
  if (askFirst.some(pattern=>pattern.test(body))) return "ask_first";
  if (listenThrough.test(body)) return "listen";
  // "Listen before giving advice" specifies an order. Require an
  // addressed action and keep the existing topic and one-turn checks.
  if (/^(?:listen(?: to me)?|hear me out|let me (?:vent|talk|rant))(?: (?:for )?a (?:bit|while|moment))? before (?:giving|offering|you (?:give|offer)) (?:me )?(?:practical )?(?:advice|suggestions)$/.test(body))
    return "listen";
  if (trigger==="rough_day" && !/\b(?:like|prefer|want|need) (?:someone )?to\b/.test(request)) {
    // Both the order and the object of the question have to be explicit.
    // A generic request to ask something never selects a subject for it.
    const opening=body.replace(/ before (?:(?:any )?(?:advice|suggestions)|(?:(?:anyone|someone) (?:offers|suggests|gives)|you (?:offer|suggest|give)|offering|giving|suggesting) (?:me )?(?:a fix|a solution|(?:any )?(?:advice|suggestions)))$/,"");
    if (opening!==body) {
      if (/^quiet (?:company|presence)(?: for a (?:while|moment|bit))?$/.test(opening)) return "listen";
      if (/^(?:ask me )?(?:one|a single|a) gentle question about (?:one|a) (?:small|little) (?:shared (?:job|task)|(?:job|task|thing) we (?:can|could) (?:do|tackle) together)$/.test(opening))
        return "ask_shared_task";
    }
  }

  // A polite comparison may qualify the requested action. It cannot add
  // another one or change its recipient.
  const core=body.replace(/(?: helps? me(?: more than problem[- ]solving)?| works (?:best |better )?for me(?: than advice)?)$/,"")
    .replace(/,? (?:to blind agreement|to a pep talk|instead of a long list|rather than agree with me|not a lecture|no cheering|and no suggestions|and wait for me to ask(?: before you (?:offer|give|suggest) (?:me )?(?:a fix|advice|ideas|solutions))?|(?:rather than|than|over|instead of|before|not|without) (?:trying to |giving me |offering |you (?:suggest|offer|give me) |some |a |big )*(?:advice|solutions?|fixes|fix(?:ing)?(?: it| things)?|suggestions?|plans?|cheerleading|jargon|sugarcoating|reassurance|fuss|problem[- ]solving))$/,"")
    .replace(/(?<!sit|stay|be|answer|solution|rest) (?:with me|to me|for me|in your replies|in our chats)$/,"")
    .replace(/^a (?:quiet|calm|small), /,"a ").replace(/^(?:direct|frank|honest|blunt), (?=(?:honest|direct|frank|blunt) )/,"")
    .replace(/\b(?:that|my) assumption(?: (?:that )?i (?:can|should|could|will) [\p{L} -]{1,46})?$/u,"my assumption");
  // Keep the exact subject of a follow-up. A question about pride
  // or remaining capacity is neither a cheer nor a proposed action.
  if (trigger==="good_news" && /^ask(?:ing)?(?: me)? (?:what|(?:what|which) part) i(?:'m| am| feel) (?:the )?(?:proudest|most proud) of(?: first)?$/.test(core))
    return "ask_achievement";
  if (trigger==="setback" && /^ask(?:ing)?(?: me)? what (?:still )?(?:feels|seems) (?:doable|manageable|possible)(?: now| first)?$/.test(core))
    return "ask_doable";
  if (trigger==="decision" && asksPriorities(core)) return "ask_priorities";
  if (trigger==="decision" && giftForms(topic) &&
      /^ask(?:ing)?(?: me)? (?:first )?(?:about the (?:person|recipient)|who (?:it(?:'s| is)|the (?:gift|present) is) for)(?: first)?$/.test(core))
    return "ask_recipient";
  if ((trigger==="help" || trigger==="stuck") && asksHint(core)) return "hint";
  // The review reader also uses direct speech. Read its pattern when
  // processing the request, after both modules have initialized.
  if (trigger==="feedback" && praiseOpening.test(core)) return "praise_first";
  const style=styleForms.find(([,forms])=>forms.some(pattern=>pattern.test(core)))?.[0];
  if (style==="solution" && trigger!=="help" && trigger!=="stuck" ||
      style==="clarity" && trigger!=="feedback" ||
      style==="ask_question" && trigger!=="topic" ||
      style==="praise_first" && trigger!=="feedback") return;
  return style;
}
