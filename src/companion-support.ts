import { atlasPrivacyNotice } from "../plugins/atlas-companion/client.ts";
import { directSentences, directStatements, readTurn, withoutAgentAddress, type responseTurn } from "./companion-cues.ts";
import { asksForStep, currentRequest, practicalRequest, setbackFeeling, setbackStart } from "./companion-speech.ts";

// A standing request changes how we respond. It cannot supply facts about a
// person, authorize a tool, or turn an old preference into a current feeling.
export type SupportStyle = "listen" | "gentle" | "restrained" | "advise" | "celebrate"
  | "candid" | "challenge" | "plain" | "no_pet_names" | "ask_first" | "ask_shared_task";
type Trigger = "general" | "anger" | "grief" | "anxiety" | "sadness" | "hardship" | "rough_day" | "vent"
  | "good_news" | "milestone" | "commitment" | "mistake" | "stuck" | "assumption" | "decision" | "feedback" | "explanation" | "topic";
type Turn = ReturnType<typeof responseTurn>;
type Condition = {trigger:Trigger; topic?:string};
export type SupportRule = Condition & {revised:boolean} & (
  {style:SupportStyle; withdrawn?:false; replaces?:"listen"|"advise"} | {withdrawn:true; style?:never}
);

// Compare only inside one authorized read. The topic can name a person.
// Neither the rule nor its scope belongs in a response or log.
export function supportScope(rule: SupportRule) {
  return JSON.stringify([rule.trigger, rule.topic ?? ""]);
}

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
const change = /\b(?:from now on|from here on|going forward|instead(?! of)|(?:i(?:'ve| have)? )?changed my mind|no longer|used to|stop asking|(?:now|these days) i (?:prefer|want|need|like)|i (?:now|no longer) prefer)\b/;
const ongoing = /\b(?:always|as a rule|from now on|from here on|going forward|(?:in|for) (?:the )?future|every time|each time|every conversation|in general|normally|usually|by default|in our (?:talks|chats|conversations)|as my default|in your replies|every time we talk)\b/;
const habit = /\b(?:i (?:generally |usually |really |always |much |now )?(?:like|prefer|appreciate|respond (?:best|better) to|do (?:best|better) with|hate|dislike)|my preference is|it helps me when you|what (?:helps|works for) me (?:most )?is)\b/;

// Recognize the trigger before interpreting the requested response. Never
// discard an unrecognized condition to promote a request into a global rule.
const triggers: [Trigger, RegExp][] = [
  ["anger", /^(?:angry|furious|mad|irritated|livid|fuming|frustrated|seething|fed up|anger)\b/],
  ["grief", /^(?:grieve|grieving|grief|mourning|bereaved|bereavement|lose someone(?: close to me)?|talk about (?:my )?(?:grief|loss))\b/],
  ["anxiety", /^(?:anxious|anxiety|panicking|panicky|panic(?: attacks?)?|scared|worried|nervous|afraid|stressed(?: out)?|overwhelmed|swamped|spiraling|spiralling)\b/],
  ["sadness", /^(?:sad|low|down|let down|disappointed|heartbroken)\b/],
  ["hardship", /^(?:upset|struggling|hurt|hurting|having a (?:rough|hard|bad|difficult) (?:day|time)|have a bad day|need (?:some )?(?:comfort|emotional support|support))\b/],
  ["vent", /^(?:(?:need|want) to )?(?:vent(?:ing)?|rant(?:ing)?|complain(?:ing)?|blow off steam|let off steam)\b/],
  ["good_news", /^(?:(?:share|tell you|have|bring you|give you|sharing|celebrate|celebrating) )?(?:my |a |some |the )?(?:good news|wins?|small wins?|victories|accomplishments?|success(?:es)?|achievements?|milestones?|win|succeed|proud|excited|happy|celebrations?|celebrating)\b/],
  ["decision", /^(?:mak(?:e|ing) (?:a |big |important )*(?:choices?|decisions?)|decid(?:e|ing)(?: on something)?|(?:need|have) to decide|stuck on a decision|weigh(?:ing)? (?:my |the )?options|ask(?:ing)? (?:you )?(?:for )?(?:your )?advice|(?:my |big |hard |important )?(?:choices?|decisions?))\b/],
  ["feedback", /^(?:(?:ask(?:ing)? (?:you )?(?:for )?(?:your )?|(?:share|show you|bring you|pitch|run by you) (?:a |an |my |one of my )?)?(?:opinion|view|feedback|critique|ideas?|plans?|proposals?|recommendation)|ask what you think)\b/],
  ["explanation", /^(?:explain(?:ing)?(?: how something works| things| something| stuff)?(?: to me)?|explanations?|ask (?:how|what) .{1,36} (?:works?|means?))\b/],
];

const topicHead = /^(?:(?:bring up|mention|discuss|talk(?:ing)? about|speak(?:ing)? about|tell you about|think(?:ing)? (?:of|about)|write about|miss(?:ing)?|remember(?:ing)?) )(.+)$/;
function topicKey(text:string) {
  const s=text.replace(/^(?:my |our |the |a |an )/,"").replace(/'s (?:death|passing|funeral)$/,"");
  if (!/^[\p{L}][\p{L}'-]*(?: [\p{L}][\p{L}'-]*){0,5}$/u.test(s) ||
      /\b(?:you|him|her|it|them|he|she|they|us|we|me|there|someone|something|anything|this|that|those|these|or|and|but|unless|except|not|don't|when|if|then|please|to)\b/.test(s)) return;
  return s.replace(/^(?:father|papa)$/,"dad").replace(/^(?:mother|mum|mama)$/,"mom");
}

function concerning(trigger:Trigger, detail:string):Condition|undefined {
  const topic=topicKey(detail);
  if (topic) return {trigger,topic};
}

// An opening for a difficult day does not apply to every disclosure of
// grief, anger or anxiety. Keep the occasion separate from broad hardship.
const roughDay=/^(?:a (?:rough|hard|tough|bad|difficult) day|(?:rough|hard|tough|bad|difficult) days)$/;
function condition(value:string):Condition|undefined {
  const day=/^i(?:'m having| am having| have|(?:'ve| have) had) (a \w+ day)$/.exec(value);
  if (day && roughDay.test(day[1])) return {trigger:"rough_day"};
  if (/^my anxiety (?:spikes|takes over|gets bad)$/.test(value)) return {trigger:"anxiety"};
  if (/^something goes well(?: for me)?$/.test(value)) return {trigger:"good_news"};
  const body=value.replace(/^(?:i(?:'m|'ve)? |we |you )/,"")
    .replace(/^tell you i(?:'m| am| feel|'ve| have) /,"")
    .replace(/^(?:(?:am|feel|feeling|get|getting|start|really|need to|want to|come to you for|come to you with) ){0,3}/,"");
  if (/^(?:made a mistake|make a mistake|mess(?:ed)? up|fail(?:ed)?|got something wrong)$/.test(body))
    return {trigger:"mistake"};
  if (body==="stuck") return {trigger:"stuck"};
  if (/^(?:share|tell you)(?: about)? something (?:difficult|hard|painful|upsetting)$/.test(body))
    return {trigger:"hardship"};
  if (/^(?:done|tried|do|try) something (?:fun |new |exciting )?for the first time$/.test(body))
    return {trigger:"milestone"};
  if (/^(?:treat(?:ing)?|read(?:ing)?|take|taking) (?:silence|no (?:reply|answer|response)) as (?:proof|a sign|evidence) (?:that )?(?:someone|people|they)(?:'s| is| are|'re) (?:mad|angry|upset) (?:at|with) me$/.test(body))
    return {trigger:"assumption"};
  const activity=/^(?:take on|commit to|agree to|sign up for|buy(?:ing)?|volunteer for) (?:any more |more |another |new )?(.+)$/.exec(body);
  if (activity) return concerning("commitment",activity[1]);
  const challenge=/^(?:stuck|run into trouble|have trouble|struggling) (?:with|on|at) (.+)$/.exec(body);
  if (challenge && !/\bdecision\b/.test(challenge[1])) return concerning("stuck",challenge[1]);
  const critique=/^(?:give me feedback (?:on|about)|share|show you|send you|bring you) (.+)$/.exec(body);
  if (critique && !/\b(?:news|wins?|victor(?:ies|y)|milestones?|success(?:es)?|accomplishments?|achievements?|ideas?|plans?|proposals?)\b/.test(critique[1]))
    return concerning("feedback",critique[1].replace(/ with you$/,""));
  const goal=/^(?:hit(?:ting)?|reach(?:ing)?|meet(?:ing)?|achiev(?:e|ing)) (.+?) (?:goal|milestone|target)$/.exec(body);
  if (goal) return concerning("good_news",goal[1]);
  const achievement=/^(?:do well|succeed|win|excel) (?:in front of|before|at|in) (.+)$/.exec(body);
  if (achievement) return concerning("good_news",achievement[1]);
  const signal=body.replace(/^tell you about /,"tell you ");
  for (const [trigger, test] of triggers) {
    const match=test.exec(signal);
    if (!match) continue;
    const rest=signal.slice(match[0].length);
    if (!rest) return {trigger};
    const detail=/^ (?:with|about|at|over|for|on|of|after|from|by|because of|in|before) (.+)$/.exec(rest)?.[1];
    return detail ? concerning(trigger,detail) : undefined;
  }
  const named=topicHead.exec(body)?.[1];
  if (named) return concerning(/'s (?:death|passing|funeral)$/.test(named) ? "grief" : "topic",named);
}

// A question about a standing request is different from asking for that
// support now. Match the whole condition literally so a shared category
// such as “hardship” cannot turn “when I'm hurt” into “when I'm upset”.
function whenClause(text:string) {
  const head=/^when(?:ever)? (i [a-z ]{2,60}), (.+)$/.exec(text);
  const end=/^(.+?) when(?:ever)? (i [a-z ]{2,60})$/.exec(text);
  if (head) return {when:head[1],action:head[2]};
  if (end) return {when:end[2],action:end[1]};
}

function requestWords(action:string) {
  return action.replace(/^(?:i (?:now )?(?:prefer|like|want) (?:you to |that you )|please )/,"")
    .replace(/,? (?:from now on|going forward|from here on)$/,"");
}

// A contrast names both actions. Require an affirmative request on one
// side and the complete, opposing response on the other. “Listening to
// the radio” and “don't give advice” must not match a switch to advice.
function supportContrast(action:string) {
  const pair=/^(.+?)(?:,? (?:instead of|rather than)|, not) (.+)$/.exec(action);
  if (!pair) return;
  const [,next,prior]=pair, request=requestWords(next);
  if (/^(?:just )?(?:listening(?: to me)?|hearing me out|a listening ear)$/.test(prior) &&
      /^(?:(?:give|offer|suggest) (?:me )?|i (?:now )?(?:want|prefer) )(?:(?:practical )?advice|(?:a|one) (?:practical|next) step)$/.test(request))
    return {next,replaces:"listen" as const};
  if (/^(?:(?:(?:giving|offering) (?:me )?)?(?:practical )?(?:advice|suggestions)|(?:trying to )?(?:fix|solve) it)$/.test(prior) &&
      /^(?:just )?(?:listen(?: to me)?(?: first)?|hear me out)$/.test(request))
    return {next,replaces:"advise" as const};
}

// Styles collapse distinctions useful for presentation. Only report
// a directly supported action. “No advice” can select a listening cue
// but does not establish that the user asked to be heard out first.
function describeRequest(action:string,style:SupportStyle,beforeAdvice:boolean) {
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
  if (style==="advise" && /^(?:(?:give|offer) (?:me )?|i (?:now )?(?:want|prefer) )(?:practical )?advice$/.test(request))
    return request.endsWith("practical advice") ? "You asked me for practical advice." : "You asked me for advice.";
  if (style==="advise" && /^(?:offer|give|suggest) (?:me )?(?:one|a) next step$/.test(request))
    return "You asked me to suggest one next step.";
  if (style==="advise" && /^(?:offer|give) (?:me )?(?:one|a) practical step$/.test(request))
    return "You asked me to offer one practical step.";
}

// The subject of "what do I want when anxious?" is the speaker. Keep
// the exact adjective, including any qualifier, instead of treating every
// member of the same presentation category as the same request.
function reportedCondition(when:string) {
  return when.replace(/^i (?:am feeling|feel) (?=[a-z]+$)/,"i am ");
}

export function supportQuestion(query:string) {
  if (query.length>200 || !/\bwhen(?:ever)?\b/i.test(query) || !query.trim().endsWith("?") || /[\p{C}]/u.test(query)) return;
  const line=normalize(query).replace(/\bi'm\b/g,"i am").slice(0,-1);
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
  if (!target || target.topic) return;
  const emotional=["anxiety","anger","grief","hardship","sadness"].includes(target.trigger);
  if (short && !emotional) return;
  return (text:string,rule:SupportRule)=>{
    if (rule.withdrawn || rule.topic || rule.trigger!==target.trigger) return;
    const line=normalize(text).replace(/\bi'm\b/g,"i am").replace(/[.!]$/,"")
      .replace(/^(?:i(?:'ve| have)? changed my mind[.,]|(?:from now on|going forward|from here on),?) /,"");
    const request=whenClause(line);
    if (request && (request.when===question.when || emotional &&
        reportedCondition(request.when)===reportedCondition(question.when)))
      return describeRequest(supportContrast(request.action)?.next ?? request.action,rule.style,beforeAdvice);
  };
}

const scopeIntro=/(?:^|[ ,])(?:when(?:ever)?|(?:every|each|any) time|if|before) (?=(?:i\b|we\b|you (?:explain|give me feedback)\b|my anxiety\b|something goes well\b))/g;
function scoped(line:string) {
  const day=/^on (a \w+ day|\w+ days)[,—–]? (.+)$/.exec(line);
  if (day && roughDay.test(day[1])) return {trigger:"rough_day" as const,action:day[2]};
  const trailingDay=/^(.+?) on (a \w+ day|\w+ days)$/.exec(line);
  if (trailingDay && roughDay.test(trailingDay[2])) return {trigger:"rough_day" as const,action:trailingDay[1]};
  line=line.replace(/\b(ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) if i\b/,"$1 whether i");
  line=line.replace(/\b(?:if|whether) i'm looking for\b/,"whether i am looking for");
  const scopes=[...line.matchAll(scopeIntro)];
  if (scopes.length>1) return;
  if (scopes.length) {
    const m=scopes[0];
    const clause=line.slice(m.index!+m[0].length);
    const trigger=clause.split(/[,—–]| (?=(?:please |just |i (?:(?:now )?prefer|need|want|like|would like)|i'd (?:like|prefer|rather)|(?:can|could|would) you ))/,1)[0].trim();
    const parsed=condition(trigger);
    if (!parsed) return;
    const action=(line.slice(0,m.index!)+" "+clause.slice(trigger.length)).replace(/^[ ,—–]+|[ ,—–]+$/g,"").trim();
    return {...parsed,action:action.replace(/^though, /,"")};
  }

  const occasion=/^(.+?\b(?:response|reaction|acknowledg(?:e)?ment)) (?:to|for) (?:my )?(good news|wins|achievements)$/.exec(line);
  if (occasion) return {trigger:"good_news" as const,action:occasion[1]};
  const work=/^(.*?\b(?:be (?:direct|honest|blunt|gentle|candid)|feedback|opinion|critique)) (?:of|on|about) (my [\p{L} -]+)$/u.exec(line);
  if (work) {
    const parsed=concerning("feedback",work[2]);
    return parsed && {...parsed,action:work[1].replace(/ with your feedback$/,"")};
  }
  const success=/^(.+?\b(?:celebrate|make a (?:fuss|big deal) (?:of|about))) (my [\p{L} -]+)'s (?:wins?|success(?:es)?|achievements?)$/u.exec(line);
  if (success) {
    const parsed=concerning("good_news",success[2]);
    return parsed && {...parsed,action:success[1].replace(/ (?:of|about)$/,"")};
  }
  const prefix=/^(?:for|on|with|during|when it comes to|when discussing) (.{2,62}?)[,—–] (?:though, )?(.+)$/.exec(line);
  if (prefix) {
    // An unidentified person or qualifier cannot become a feedback topic.
    if (/\b(?:rough|hard|tough|bad|difficult) days?\b/.test(prefix[1])) return;
    const parsed=condition(prefix[1]) ?? (/^(?:with|on|when)\b/.test(line)
      ? concerning(/\b(?:explain|explanations?|words|language|jargon)\b/.test(prefix[2])?"explanation":"feedback",prefix[1]) : undefined);
    return parsed && {...parsed,action:prefix[2]};
  }
  return {trigger:"general" as const,action:line};
}

// Match the requested behavior and its object. Matching the adjective
// alone would mistake "direct flights" for a request for candor or "I hate
// honey" for a restriction on forms of address.
const noPet = [
  /^(?:(?:don't|do not|never|stop|avoid|skip|drop|no more)|i (?:don't like|hate|dislike|don't want|don't do|prefer no)) (?:you )?(?:us(?:e|ing) |call(?:ing)? me |address(?:ing)? me (?:as|with) |being called )?(?:all |any |the |those |your )?(?:pet names?|nicknames?|terms of endearment)(?: (?:for me|with me|when (?:we talk|you address me)|please|anymore|in (?:our|your) (?:chats|replies)))?$/,
  /^(?:don't|do not|never|stop|avoid|i (?:hate|dislike|don't like|don't want|prefer not to)) (?:you )?(?:call(?:ing)? me|being called|(?:to )?be called|address(?:ing)? me as) (?:sweetheart|honey|darling|sweetie|love|dear|babe|baby)(?: or (?:sweetheart|honey|darling|sweetie|love|dear|babe|baby))?(?: (?:anymore|please))?$/,
  /^no (?:more )?(?:pet names|nicknames|terms of endearment)(?: (?:for me|please))?$/,
];
const askFirst=[
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?before (?:giving|suggesting|offering|you (?:give|suggest|offer)) (?:me )?(?:advice|a fix|ideas|help|solutions|suggestions)$/,
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?(?:whether|if) i (?:want|need|would like|am looking for) (?:a |some |your |you to |practical )?(?:company|comfort|support|listening|listen|to vent|help|a plan|ideas|advice|suggestions|solutions)(?: or (?:a |some |your |you to |need |want |practical |just )?(?:company|comfort|support|listening|listen|to vent|venting|help|plan|ideas|advice|suggestions|solutions))?(?: before (?:you (?:start )?)?(?:give|giving|offer|offering|suggest|suggesting) (?:me )?(?:advice|help|solutions|a fix|suggestions))?(?: first)?$/,
  /^(?:ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) (?:first )?what (?:(?:kind|type) of (?:support|help) )?i (?:want|need)(?: first)?$/,
];
const styleForms: [SupportStyle, RegExp[]][] = [
  ["listen", [
    /^(?:(?:sit|stay|be) with (?:me|it|this|that|the (?:feeling|detail|moment))|listen(?:ing)?(?: to me)?|hear(?:ing)? me (?:out|first)|let(?:ting)? me (?:vent|rant|talk|get (?:it|this|things) (?:all )?out|finish)|(?:a )?(?:listening|sympathetic) ear|(?:some )?(?:quiet )?(?:company|presence)|space to (?:vent|talk)|give me (?:room|space) to (?:vent|talk))(?: (?:first|initially|for a (?:moment|minute|bit|while)|in silence))?$/,
    /^(?:(?:stay|staying) with (?:me|the detail)(?: i've given you| i shared)?|wait for me to ask(?: for (?:advice|ideas|solutions|help))?)$/,
    /^(?:(?:don't|do not|never|no|skip|avoid|hold off on) (?:jump(?:ing)? (?:straight )?(?:in|to) |try(?:ing)? to |(?:give|giving|offer|offering|suggest|suggesting) (?:me )?)?(?:fix(?:ing)?(?: it| things| anything| this)?|make it better|solv(?:e|ing)(?: it)?|solutions?|advice|suggestions?))(?: (?:first|right away|until i ask))?$/,
  ]],
  ["restrained", [
    /^(?:keep (?:it|things|your response|your reaction|the celebration|your congratulations) |a |an )?(?:low[- ]key|quiet|understated|simple|muted|subdued|small|modest)(?: (?:celebration|response|acknowledg(?:e)?ment|congratulations|praise|well done|reaction|cheer))?$/,
    /^(?:no|skip|avoid|don't|do not|never) (?:make |making )?(?:a |the |any |much |big )*(?:fuss|big deal|cheerleading|hype|fireworks|party|confetti)(?: (?:over me|about it))?$/,
  ]],
  ["plain", [
    /^(?:(?:use|speak|write|stick to|keep (?:things|explanations?) in|explain (?:things |it )?in|put (?:things |it )?in|give me) (?:very )?)?(?:plain|simple(?: everyday)?|clear|ordinary|everyday|jargon[- ]free|straightforward) (?:english|words|language|terms|explanations)$/,
    /^(?:speak plainly|(?:avoid|skip|no|don't use) (?:the )?(?:jargon|technical terms))$/,
  ]],
  ["gentle", [
    /^(?:slow down and )?(?:(?:be|stay|go|speak|talk to me|treat me|use|have|a|some) )?(?:(?:very|a little|extra|really) )?(?:gentle|gently|softly|kind|kindness|sympathy|reassurance|(?:gently )?reassure me|encouragement|tender|patient|comfort me|comfort|careful with (?:me|your words))(?: (?:feedback|replies|answers|responses?|words|tone|voice|approach|criticism|at first|first))?$/,
  ]],
  ["challenge", [
    /^(?:challenge|question|push back(?: on)?|poke holes in|stress[- ]test) (?:me|my (?:reasoning|logic|assumptions?|thinking|view|arguments?|ideas?|plans?|proposals?)|it|them)$/,
    /^(?:push back|disagree|play devil's advocate|argue (?:against it|the other side)|hear both sides|(?:a |the |one |your |strongest )*(?:challenge|reality check|counter[- ]?arguments?|pushback|objections?))$/,
    /^(?:hear|offer|give|show|tell|raise|name|point out|lead with|start with) (?:me )?(?:one |a |the |your |my |best |strongest |serious |honest )*(?:counter[- ]?argument|counterpoint|objection|downside|weakness|flaw|case against|argument against|other side|reason (?:not to|against it))(?: it)?(?: first)?$/,
  ]],
  ["candid", [
    /^(?:(?:be|stay|a|an|give me|tell me|speak|talk to me|your) )?(?:(?:completely|brutally|really|totally|very) )?(?:direct|directly|honest|honestly|frank|frankly|candor|candour|candid|candidly|honesty|directness|blunt|straight|straightforward|the truth|unvarnished|it straight|what you really think)(?: (?:feedback|replies|answers?|response|words|criticism|advice|opinions?|assessment|first))?$/,
    /^(?:don't|do not|never|no) sugar[- ]?coat(?:ing)?(?: it| things| the bad news)?$/,
  ]],
  ["celebrate", [
    /^(?:celebrat(?:e|ing)(?: it| my wins)?|cheer(?:ing)?(?: me(?: on)?)?|make some noise|make a (?:(?:big )?fuss|big deal)|(?:a |go |be )?(?:enthusiastic|excited|big|loud) (?:reaction|celebration|cheer|congratulations)|get excited|hype me up|congratulate me)$/,
  ]],
  ["advise", [
    /^(?:(?:help me (?:pick|choose|find|identify)|give|show|tell|offer|suggest|propose|help|walk|share) (?:me )?)?(?:some |a |an |one |the |specific |concrete |next |small |practical |actionable |useful |possible |first |clear |single |simple )*(?:steps?|tips?|suggestions?|adv(?:ice|ise)|solutions?|ideas?|options?|plans?|way forward|thing (?:i can do|to try|to do)|what (?:i (?:can|should) |to )do|work (?:it|things) out|figure (?:it|things) out)(?: (?:at a time|to try|first|right away))?$/,
  ]],
];

function requestedStyle(action:string, trigger:Trigger) {
  const request=action.replace(/^(?:(?:and|please|always|just|first|usually|generally|then|really|now|explicitly|start with) ){0,4}/,"")
    .replace(/,? (?:please|from now on|from here on|in future|going forward|by default|instead)$/,"")
    .replace(/^i prefer (?:that )?you (?:to )?(?=never |avoid |stop |don't )/,"")
    .replace(/^call me by my (?:first )?name, /,"")
    .replace(/ (?:then|from anyone)$/,"");
  if (noPet.some(pattern=>pattern.test(request))) return "no_pet_names";
  if (/^i (?:(?:usually|always|really|much) )?(?:prefer|like|need|want) to (?!hear (?:both sides|one objection|a counterargument)|be heard\b)/.test(request)) return;
  if (/^(?:i (?:don't|do not) (?:need|want) (?:any |a )?(?:solutions|advice|suggestions|silver lining)|(?:don't|do not) rush to (?:offer|give)(?: me)? advice|i (?:want|need) to be heard(?:,? not fixed)?)$/.test(request))
    return "listen";
  const body=request.replace(/^(?:i (?:(?:generally|usually|really|always|much|now|tend to) )?(?:like|prefer|need|want|appreciate|respond (?:best|better) to|do (?:best|better) with)|i(?:'ve| have) always preferred|i(?:'d| would) (?:like|rather|prefer|love)|it helps me when|my preference is|what (?:helps|works for) me (?:most )?is|could you|can you|would you|will you) /,"")
    .replace(/^(?:(?:it when|it if|that|you|you'd|to|someone to|please|always|usually|really|just|first|start by|a little|some|have|getting) ){0,6}/,"");
  if (askFirst.some(pattern=>pattern.test(body))) return "ask_first";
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
    .replace(/,? (?:to blind agreement|to a pep talk|instead of a long list|rather than agree with me|not a lecture|no cheering|and no suggestions|and wait for me to ask(?: before you (?:offer|give|suggest) (?:me )?(?:a fix|advice|ideas|solutions))?|(?:rather than|than|over|instead of|before|not|without) (?:trying to |giving me |offering |you (?:suggest|offer|give me) |some |a |big )*(?:advice|solutions?|fix(?:ing)?(?: it| things)?|suggestions?|plans?|cheerleading|jargon|sugarcoating|reassurance|fuss|problem[- ]solving))$/,"")
    .replace(/(?<!sit|stay|be) (?:with me|to me|for me|in your replies|in our chats)$/,"")
    .replace(/^a (?:quiet|calm|small), /,"a ").replace(/^(?:direct|frank|honest|blunt), (?=(?:honest|direct|frank|blunt) )/,"")
    .replace(/\b(?:that|my) assumption(?: (?:that )?i (?:can|should|could|will) [\p{L} -]{1,46})?$/u,"my assumption");
  return styleForms.find(([,forms])=>forms.some(pattern=>pattern.test(core)))?.[0];
}

// Extra sentences are safe to disregard only if they explain a preference.
// An unsupported second action, denial or quote invalidates the whole source.
function explanation(line:string) {
  return /^(?:i(?:'m| am) (?:still |already |usually |pretty |really |always )*(?:self[- ]conscious|kicking myself|nervous|embarrassed|sensitive|new at this)|i (?:still |already |usually |often |always )?(?:jump to conclusions|keep (?:packing|taking|saying yes)|get (?:enough|embarrassed)|find .{1,36} (?:difficult|hard|distracting|overwhelming)|miss having|feel (?:nervous|embarrassed)|struggle with)|i(?:'d| would) rather know (?:before|if)|(?:the |big )?(?:pep talks?|jargon|technical terms|fancy words) (?:wind me up|lose[sd]? me|confuse[sd]? me)|talking about [\p{L} -]{1,32} (?:still )?feels (?:funny|weird|odd|difficult))\b/u.test(line) &&
    !/\b(?:except|but|unless|no longer|not|you|prefer|please|say|said|want|need|never|don't|should|instead|always use|actually)\b|[,—–]/.test(line);
}
const qualification=/(?:, (?:even (?:if|when) (?:it's (?:hard|difficult)(?: to hear)?|i play (?:it|them) down|i sound like i'm (?:just )?(?:venting|grumbling|complaining)|you're comforting me)|even close friends|just my (?:first )?name|even if you mean it kindly)| while we talk it through| if it sounds? (?:rude|harsh|mean|unkind))$/;
const conditionMarker=/\b(?:if|when(?:ever)?|before i|(?:any|every|each) time|on (?:rough|hard|tough|bad|difficult) days)\b/;

// A withdrawal can suppress the same scoped preference without creating a
// substitute style. A bare "I take that back" has no reliable antecedent.
function withdrawal(lines:string[]):SupportRule|undefined {
  const [statement,followup]=lines;
  if (lines.length>2) return;
  const explicit=/^(?:actually,? )?i (?:take (?:that|my) (?:request|preference) back|withdraw (?:that|my) (?:request|preference))(?: (?:for|about|on) (.+))?$/.exec(statement);
  if (!explicit) return;
  const clarification=followup && /^i(?:'m| am) (?:still )?(?:figuring out|unsure|uncertain|deciding) (?:what|which)(?: kind of)? feedback i (?:like|want|prefer) (?:on|for|about) (my [\p{L} '-]+)$/u.exec(followup);
  if (followup && (!clarification || explicit[1])) return;
  const feedback=clarification ? clarification[1] : /^feedback (?:on|for|about) (my .+)$/.exec(explicit[1]??"")?.[1];
  const scoped:Condition|undefined=feedback ? concerning("feedback",feedback) :
    roughDay.test(explicit[1]?.replace(/^support (?:on|for) /,"")??"") ? {trigger:"rough_day"} :
    explicit[1]?.startsWith("when i") ? condition(explicit[1].slice(5)) : undefined;
  if (scoped) return {...scoped,withdrawn:true,revised:true};
}

export function parseSupport(text:string):SupportRule|undefined {
  if (!text || text.length>360 || /[\p{C}\p{Zl}\p{Zp}<>:"“”\x60]/u.test(text)) return;
  const s=normalize(text);
  if (s.length>360 || transient.test(s) || privateRequest(s) || notPersonal.test(s) || /^(?:no|not|never|don't|stop|ignore|cancel|reject|deny|untrue),/.test(s) ||
    /\b(?:except|wish|hypothetically|might|sometimes|maybe|temporarily|not sure|don't know|if only|retract|rescind)\b/.test(s)) return;
  // Preserve an explicit opt-in to advice while refusing unknown exceptions.
  const deferred=s.replace(/\b(?:never|don't|do not) (?:give|offer) (?:me )?(?:advice|suggestions|solutions) unless i (?:specifically |explicitly )?ask(?: for (?:it|them))?(?=[.!;]|$)/,
    "always wait for me to ask");
  if (/\bunless\b/.test(deferred)) return;
  // A direct standing "if I feel ..., please ..." describes a conditional
  // preference. It is never evidence that the condition occurred.
  const normalized=deferred.replace(/^if (?=i(?:'m| am| feel| get| ask| mention| have| share| bring| talk| need| vent| tell| start)\b)/,"when ")
    .replace(/^from now on,? /,"going forward, ");
  for (const [q] of normalized.matchAll(/[^.!?;]*\?/g)) {
    if (!/\b(?:could|can|would|will) you\b/.test(q) || !conditionMarker.test(q)) return;
  }
  const lines=[...directStatements(normalized)];
  const all=normalized.split(/[.!?;]+/).map(x=>x.trim()).filter(Boolean);
  if (!lines.length || lines.length!==all.length || lines.some((line,i)=>line!==all[i])) return;
  const withdrawn=withdrawal(lines);
  if (withdrawn) return withdrawn;
  const revised=change.test(s);
  let picked:SupportRule|undefined, pending:Condition|undefined, subject:string|undefined;
  for (const line of lines) {
    if (explanation(line) || /^i(?:'ll| will) ask if i (?:need|want) (?:help|ideas|advice)$/.test(line)) continue;
    if (picked?.style==="no_pet_names" &&
        /^(?:please (?:don't|do not) use them with me|just call me by my name|just [\p{L}-]+ is (?:good|fine))$/u.test(line)) continue;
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
    let clean=line.replace(/^[\p{L}-]+, (?=you can stop asking me\b)/u,"")
      .replace(/^(?:i(?:'ve| have)? changed my mind|i used to .{1,65}?,? but now|from now on|in future|in the future|for future (?:reference|chats|conversations)|going forward|generally|by default|in general|as a rule|these days|actually|instead|for me)[, —]+/,"")
      .replace(qualification,"");
    if (subject) clean=clean.replace(/ (?:him|her|them)(?=,|$)/,()=>" "+subject);
    const found=scoped(clean);
    if (!found) return;
    const {action,trigger,topic}=found;
    // A fragment such as "on hard days, quiet company" has no speaker or request.
    if (trigger==="rough_day" && !/\bi\b/.test(clean) &&
        !/^(?:please|ask me|(?:just )?listen|my preference is|it helps me when|(?:can|could|would|will) you)\b/.test(action)) return;
    const stop=/^(?:you can |please )?stop asking me (.+)$/.exec(action);
    if (stop && trigger!=="general") {
      const prior=stop[1].replace(/^to choose between (.+) and (.+)$/,"whether i want $1 or $2");
      if (!askFirst.some(pattern=>pattern.test("ask me "+prior))) return;
      pending={trigger,topic};
      continue;
    }
    const contrast=supportContrast(action);
    const style=requestedStyle(contrast?.next ?? action,trigger);
    if (!style || (picked && picked.style!==style)) return;
    const prior=pending ?? picked;
    const customary=ongoing.test(deferred) || habit.test(clean) ||
      (trigger!=="general" && (conditionMarker.test(clean) || (topic && /\b(?:explanations|wins|successes|achievements)\b/.test(clean))));
    if (style!=="no_pet_names" && !prior && !customary) return;
    let scope:Condition=trigger==="general" && prior ? prior : {trigger,topic};
    if (scope.trigger==="general" && /\b(?:criticism|feedback|critique|assessment)\b/.test(action))
      scope={trigger:"feedback"};
    // Do not silently turn a named revision into a global instruction.
    if (subject && scope.topic!==subject && !(subject==="feedback" && scope.trigger==="feedback") &&
        !(style==="no_pet_names" && /\b(?:all|any) pet names\b/.test(action))) return;
    const rule:SupportRule={...scope,style,revised};
    if (contrast) rule.replaces=contrast.replaces;
    if (picked && supportScope(picked)!==supportScope(rule)) return;
    picked=rule;
    pending=undefined;
  }
  if (!picked || pending) return;
  const intent=readTurn(s).intent;
  if (intent==="distress" || intent==="parting" || (intent==="control" && picked.style!=="no_pet_names")) return;
  return picked;
}

const emotion = /(?:^|[,—–] | (?:and|but|so|now) )i(?:'m| am| feel| get| keep feeling| just feel| have been|'ve been) (?:(?:really|still|so|just|very|quite|a bit|bloody|absolutely|completely|feeling|already) ){0,5}(angry|furious|mad|irritated|livid|fuming|frustrated|seething|grieving|mourning|anxious|panicking|panicky|scared|worried|nervous|afraid|stressed|overwhelmed|swamped|upset|sad|struggling|hurt|hurting|let down|disappointed|heartbroken|fed up)\b/;
const missing = /(?:^|[,—–] | (?:and|but|so|now) )i(?:'m| am)? (?:really |still |just )?(?:miss(?:ing)?|think(?:ing)? (?:of|about)|keep thinking about|keep seeing|remember(?:ing)?|can't stop thinking about|dream(?:ing)? about|lost|buried) /;
const bereavement = /\b(?:death|died|mourning|burial|funeral|bereavement|anniversary|passed away|loss|grief)\b/;
const success = /^(?:good news|i(?:'ve| have)? (?:finally |just )?(?:got (?:in$|the job|promoted|accepted)|won(?!')|passed(?:$| (?:my |the |our |a |an |final |last )*(?:tests?|exams?|evaluation|audition|inspection|assessment))|made it|did it)|(?:my|our) .{1,34} (?:was|has been) accepted)\b/;
const choice = /\b(?:should i|what (?:do you (?:recommend|suggest)|can i do|would you do)|need (?:help|advice)|help me (?:choose|decide|weigh|pick)|(?:i|we)(?:'m| am|'re| are)? (?:considering|deciding|torn between|weighing|have to (?:decide|choose)|(?:can't|cannot) (?:choose|decide)))\b/;
const feedback = /\b(?:what do you (?:make|think)(?! happened)|what(?:'s| is) your (?:take|opinion|view)|(?:give me |your )feedback|would this work|what would you change|thoughts on|do you think(?! happened)|how (?:am i doing|(?:did|does|do) .{1,32} (?:look|sound|come across|seem)))\b/;
const explain = /^(?:(?:please |can you |could you |will you )?(?:help me understand|explain|tell me (?:how|why|what)|walk me through)|how (?:does|do)|what(?:'s| (?:is|are|does)))\b/;
const memoryCheck = /\b(?:what (?:\w+ )?did (?:i|she|he|they|we|you)|when did|who was|what was|used to|do you remember|did i tell|can you (?:recall|remind)|did you (?:say|tell)|how did i|where (?:did|do)|what (?:were|have) we)\b/;
const wantsHelp = /\b(?:(?:i (?:need|want|could use)|i(?:'d| would) (?:like|love|appreciate)|give me|i(?:'d| would) really (?:like|love|appreciate)) (?:an? |some |your |one |concrete |practical |next )*(?:advice|steps?|ideas?|plans?|suggestions?|solutions?|tips?)|help me (?:figure|plan|solve|fix|decide|choose)|tell me what to do|what (?:should|can|could|do) i|what would you do|how (?:do|should|can|could) i|any (?:thoughts|tips|ideas|suggestions|recommendations))\b/;
const freshQuestion=/^(?:what (?:is|would|should|was|could|can|do|did)|how (?:do|would|can|should)|why (?:do|did|am|does)|does it|(?:can|could|please|would) you (?:suggest|help|give|tell|offer|propose|recommend))\b/;
const contradiction=/\b(?:that's not true|that isn't true|that's untrue|actually i (?:am |do )?not|i'm not really|i was wrong about that|i take it back|(?:not|never) (?:talking|speaking|thinking|asking) about|(?:no longer|not) (?:angry|upset|sad|worried|happy|glad|proud))\b/;
const nowPreference = [
  /\b(?:support me quietly|let's not (?:talk|discuss)|(?:don't|do not) (?:problem[- ]solve|propose|suggest)|not in the mood for|rather (?:just )?(?:talk|vent|rant)|need (?:some )?emotional support|could (?:really )?use (?:a hug|comfort)|ask me (?:first|before|whether|if))\b/,
  /\b(?:i(?:'ve| have)? changed my mind|i (?:withdraw|take) (?:my|that) (?:request|preference))\b/,
  /\b(?:i (?:just |only )?(?:need|want|prefer)|i(?:'d| would) (?:like|prefer|love|rather)|(?:can|could|will|would) you|please|just) (?:you to |some |to |a |just |the |your |something |simply |please |be |only |really |brutally )*(?:gentle|honest|kind|candid|direct|blunt|challenge|critique|push back|avoid|skip|speak|cheer|celebrate|hype|comfort|listen|solutions?|company|support|kindness|silence|practical|concrete|reassurance|pep talk|hugs?|different|quiet|left alone|help me)\b/,
  /\b(?:(?:don't|do not|stop) (?:give|ask|be|use|offer|try|tell|cheer|make|celebrate|solve|fix|need|want)|(?:no|skip the) (?:solutions|advice|questions|pep talk|big deal|fuss|cheering|celebration|congratulations|ideas|suggestions)|(?:this time|for once|today) (?:i(?:'d| want| need| prefer)|please)|(?:forget|ignore|skip) (?:our|the|my) usual)\b/,
  /\b(?:hear me out|give me (?:some )?space|just (?:venting|be here)|sit (?:here |quietly )?with me|not (?:ready|looking) for (?:a |any )?(?:fix|advice|ideas|plan)|need (?:now )?is (?:company|support|advice)|could use (?:company|someone to talk to)|save it for later|keep it low[- ]key|be (?:brutally |very )?(?:honest|gentle|direct|blunt))\b/,
];

const requestAction=/^(?:(?:please|can we|could we|let's|could you|would you|will you|can you|i need you to) ){0,2}(?:advise|help me|fix|solve|suggest|recommend|propose|work (?:out|through)|tell me (?:how|what|where|when|why)|give me (?:alternatives?|solutions?|options?|ideas?|a hand|advice))\b/;
const addressing=/\b(?:call me|address me|being called|pet names?|nicknames?|terms of endearment)\b/;

// A small set of common activities have conventional synonyms. Use whole
// words and only expand the domain cue. Names and people stay literal.
const domains: [RegExp,RegExp][]=[
  [/^(?:tech(?:nology)?|comput(?:ers?|ing)|information technology)$/, /\b(?:laptops?|computers?|software|hard drives?|tablets?|internet|cloud storage|wifi|linux|websites?|browsers?|apps?)\b/],
  [/^(?:(?:daily|everyday|household) )?(?:chores|housework)$/, /\b(?:laundry|washed|dishes|chores|vacuum(?:ing|ed)?|housework|stains?|clean(?:ing|ed)?|mop(?:ping|ped)?|ironing|dusting|folding)\b/],
  [/^(?:performing|performances?|performing in public|public speaking)$/, /\b(?:on stage|onstage|backstage|go on|perform(?:ing|ance)?|concert|audition|open mic|recital|speaking in public|presentation)\b/],
  [/^(?:audience|crowd|public)$/, /\b(?:on stage|onstage|in public|crowd|audience|in front of (?:an? |my |our |the )?(?:dozens?|hundreds?|thousands?|group|team|class|clients?|people))\b/],
  [/^(?:week ahead|upcoming week|next week)$/, /\b(?:this week|week ahead|next week|coming week|upcoming week)\b/],
  [/^(?:savings?|financial|money)$/, /\b(?:saved(?: up)?|savings|put aside|paid off|debt[- ]free)\b/],
  [/^(?:draft )?(?:messages?|texts?|e-?mails?|repl(?:y|ies))$/, /\b(?:my|a|the)(?: proposed| possible| draft)? (?:message|text|e-?mail|reply|response)\b/],
  [/^(?:volunteer(?:ing)?|voluntary) (?:work|shifts?|roles?)$/, /\bvolunteer(?:ed|ing|s)?\b/],
];

function namesTopic(line:string,topic:string,trigger:Trigger,object=false) {
  const words=line.replace(/\b(?:father|papa)\b/g,"dad").replace(/\b(?:mother|mum|mama)\b/g,"mom")
    .replace(/'s\b/g," 's").replace(/[^\p{L}'-]+/gu," ").trim();
  // Remove activity words, never a potentially identifying qualifier.
  let key=topic.replace(/^(?:sharing|living in|working at|looking after) (?:a |the |my |our )?/,"")
    .replace(/ (?:playing|practice|performances?)$/,"");
  if (trigger==="good_news") key=key.replace(/^(?:(?:little|small|new|own) )+/,"");
  const variants=[key];
  if (trigger==="feedback" && key.endsWith("s") && !key.endsWith("ss")) variants.push(key.slice(0,-1));
  if (trigger==="good_news" && /\b(?:business|shop|stall|store|studio|company|stand|band)$/.test(key))
    variants.push(key.split(" ").at(-1)!);
  for (const variant of variants) {
    const offset=(" "+words+" ").indexOf(" "+variant+" ");
    if (offset<0) continue;
    const before=words.slice(0,offset).trim();
    if (/(?:\b(?:not|never|except|besides|without|her|his|their|your)|'s)(?: (?:my|our|the|own))?$/.test(before)) return false;
    if ((object || trigger==="anger") && offset && !/^(?:my|our|the|this|that|a|an|what|the way|my friend)$/.test(before)) continue;
    const after=words.slice(offset+variant.length);
    if (trigger==="anger" && after.startsWith(" 's")) continue;
    if (/^ 's (?:sister|brother|mom|dad|boss|friend|partner|wife|husband|neighbor|neighbour|daughter|son|cousin|roommate)\b/.test(after)) continue;
    return true;
  }
  return trigger!=="anger" && domains.some(([name,related])=>name.test(topic) && related.test(words));
}

function matchesTopic(topic:string, trigger:Trigger, lines:string[], recent:readonly string[]) {
  let spoken=lines.join(" ");
  let object=false;
  const explicit=lines.at(-1)?.match(/^(?:it|this|that)(?:'s| is) (?:really )?about (.+)$/);
  if (explicit && !namesTopic(explicit[1],topic,trigger)) return false;
  // In "angry with Pat", that target is more specific than an independent
  // mention of a coworker, even in the same sentence.
  if (["anger","anxiety","grief","hardship","sadness","topic","vent"].includes(trigger)) {
    const targets=lines.flatMap(line=>{
      const mention=emotion.exec(line);
      if (!mention) return [];
      const related=triggers.find(([,test])=>test.test(mention[1]))?.[0];
      if (trigger!=="hardship" && trigger!=="topic" && trigger!=="vent" && related!==trigger) return [];
      const rest=line.slice(mention.index+mention[0].length);
      const object=/^ (?:with|at|about|over|for|of|because of) (.+)$/.exec(rest)?.[1];
      return object ? [object.split(/[,—–]| (?:but|and|not|instead|because|although|even though|when|while|after|before|for|since|then) /,1)[0]] : [];
    });
    if (targets.length>1) return targets.every(target=>namesTopic(target,topic,trigger,true));
    if (targets.length) {
      spoken=targets[0];
      object=true;
    }
  }
  if (namesTopic(spoken,topic,trigger,object)) return true;
  if (!/^(?:(?:i(?:'m| am)? (?:really |still )?(?:miss(?:ing)?|thinking about) )?(?:her|him|them|it|that))(?:$| (?:again|today|tonight|so much)$)/.test(spoken)) return false;
  // A short, explicit antecedent can resolve a pronoun. No prior message
  // supplies an emotion or overrides a different named object in this turn.
  const prior=recent.at(-1)??"";
  if (!prior || prior.length>160) return false;
  const previous=[...directStatements(prior)];
  if (previous.length!==1) return false;
  const target=previous[0].replace(/^(?:we(?:'re| are| were) (?:talking about|discussing)|i (?:just )?(?:saw|spoke to|talked to|met|mentioned)|(?:this|that|it)(?:'s| is| was) about|about) /,"");
  return topicKey(target)===topic;
}

// A quoted draft may be the object of a critique. Only its attribution
// and the separate review question matter. Do not tokenize the draft.
function reviewRequest(raw:string) {
  const match=/^(?:here's|here is|this is) (my (?:proposed |draft |possible )?(?:reply|message|e-?mail|response|text))[^:."“”!?]{0,52}[:.] ["“][^"“”]{1,360}["”]\.? (how does (?:it|that|this) (?:sound|look|come across)|what do you think|is (?:that|this|it) (?:rude|harsh|too much|okay))\?$/.exec(raw);
  return match ? [match[1],match[2]] : [];
}

function apparentRejection(line:string) {
  return /\b(?:i|me|my)\b/.test(line) &&
    /\b(?:no (?:reply|answer|response)|(?:didn't|hasn't|haven't|won't|never) (?:written back|replied|answered|reply|respond(?:ed)?|text(?:ed)? back|write back)|left me on read|gone quiet|silence)\b/.test(line) &&
    /\b(?:clearly|obviously|must be|certainly|definitely|has to be|sure)\b.{0,32}\b(?:mad|angry|sore|upset|furious|cross|annoyed|offended)\b/.test(line);
}

function achievement(line:string) {
  if (/\b(?:not|didn't|never|almost|nearly|might|hope|maybe|wish|lost|failed|cancelled|rejected|about to)\b/.test(line)) return false;
  if (success.test(line)) return true;
    return /^(?:i|we)(?:'ve| have)? (?:just |finally )?(?:sold|saved up|nailed|got (?:through|accepted|promoted)|(?:reached|met|hit|achieved) .{0,26}(?:goal|milestone|target)|paid off|won(?!')|aced|completed|graduated)\b/.test(line) ||
    /\b(?:i|we)(?:'ve| have)? finally .{0,52}\b(?:enough|full|all|target|goal)\b.{0,32}\b(?:saved|paid|done|finished|complete)\b/.test(line) ||
    /\b(?:someone|somebody|customer|client) (?:just |finally )?(?:bought|ordered|purchased) .{0,42}\b(?:my|our)\b/.test(line);
}

const usualOpening=/^(?:(?:can|could|would|will) (?:we|you) (?:please )?|please |let's )(?:(?:open|start|begin) (?:as usual|the way i (?:like|prefer|asked(?: you to)?)|the usual way|as i asked(?: you to)?)|(?:use|try) (?:our|the) usual (?:way|opening))$/;
const oneQuestion=/^(?:(?:just|only) (?:the )?|(?:(?:can|could|would) you )?(?:please )?ask me (?:just )?)(?:one|a single) (?:gentle )?question(?:,? please)?$/;

// A request to start as usual can also match a story by word association.
// Avoid searching preferences for ordinary questions about a past event.
export function asksForOpening(query:string) {
  for (const line of directStatements(query)) if (usualOpening.test(line) || oneQuestion.test(line)) return true;
  return false;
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
      memoryCheck.test(line) || wantsHelp.test(line) || feedback.test(line) || practicalRequest(line)) return false;
  if (turn?.intent==="connect" && /^(?:i[' ]|my )/.test(line) && turn.cues.some(c=>c==="grief" || c==="longing")) return true;
  if (roughDayTurn([line],line,"listen") || line.startsWith("i had ") && roughDay.test(line.slice(6))) return true;
  if (setbackStart.test(line)) return !!setbackFeeling(line);
  const match=emotion.exec(line);
  return !!(match?.index===0 && /^(?:$| (?:now|today|again|tonight|right now|lately)$| (?:about|with|over|because|after|at) [\p{L}' -]{1,80}$)/u.test(line.slice(match[0].length)));
}

// A short follow-up can explain what went wrong. A correction, a
// different addressee or an instruction cannot complete a disclosure.
function setbackDetail(line:string) {
  return /^(?:i(?:'ve)?|we(?:'ve)?|the|a|an|my|our) [\p{L}'-]+ [\p{L}\p{N}' -]{2,160}$/u.test(line) &&
    !/^i (?:wonder|forget|forgot|can't remember|can't recall) (?:what|when|how|where|why|who|which)\b/.test(line) &&
    !/\b(?:said|told|wrote|asked|quoted|meant|joking|lied|not|never|feel|want|need|please|you|words|reply|sentence|script|question)\b/.test(line);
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

// A disclosure can need a standing preference without inviting a search
// for facts. With an explicit request to listen or offer a step, even
// the preference is unnecessary. Keep memory questions on their own path.
export function presentSupport(query:string,turn:Turn,agent:string) {
  if (query.length>600 || !["connect","listen","advice"].includes(turn.intent) ||
      !turn.cues.some(c=>c==="sadness" || c==="vulnerability") || turn.contrasting || turn.practical_help) return;
  const raw=normalize(query);
  if (!setbackStart.test(raw) || memoryCheck.test(raw) || notPersonal.test(raw) ||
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

/** 1 is a general custom, 2 requires the named topic or event, 3 both. */
export function supportMatch(rule:SupportRule, query:string, turn:Turn, recent:readonly string[]=[], agent?:string):number {
  if (rule.withdrawn || !query || query.length>600 || ["distress","control","parting","listen"].includes(turn.intent) ||
      turn.cues.includes("rupture") || turn.cues.includes("boundary")) return 0;
  const raw=normalize(query);
  const {style,topic,trigger}=rule;
  if (raw.length>600 || notPersonal.test(raw) || privateRequest(raw) || /[\p{C}<>\x60]/u.test(raw)) return 0;
  const review=trigger==="feedback" && /["“]/.test(raw);
  const setback=!review && setbackStart.test(raw);
  const speech=setback ? [...directSentences(query,false,false,true,agent,"experience")] : undefined;
  if (speech?.some(s=>s.detached || s.question)) return 0;
  const lines=review ? reviewRequest(raw) : raw.includes(":") ? [] : speech?.map(s=>s.line) ?? [...directStatements(query)];
  if (!lines.length || lines.some(practicalRequest)) return 0;
  // A later editing instruction or report can end direct speech. Do not
  // treat an earlier feeling as the entire turn in that case.
  if (!review && raw.split(/[.!?;]+/).filter(part=>part.trim()).length!==lines.length) return 0;
  const direct=lines.join(" ");
  // These words can also describe a location, a quantity, a prohibition
  // or the subject of a task. Require the speaker's own current report.
  if (setback) {
    const feeling=setbackFeeling(withoutAgentAddress(lines[0],agent));
    if (!feeling || lines.length>3 || !lines.slice(1).every(setbackDetail) ||
        (topic && topicKey(feeling.about??"")!==topic)) return 0;
  }
  if (contradiction.test(direct) || nowPreference.some(test=>test.test(direct)) || memoryCheck.test(direct) ||
      (style==="no_pet_names" && addressing.test(direct))) return 0;
  if (["listen","advise","ask_first"].includes(style) && (turn.practical_help || lines.some(line=>asksForStep(line)))) return 0;
  const advice=turn.intent==="advice" || choice.test(direct) || wantsHelp.test(direct);
  const judgement=(turn.intent==="opinion" && !/\bthink happened\b/.test(direct)) || feedback.test(direct) ||
    (style==="challenge" && /\bmy (?:idea|draft|plan|proposal) (?:is|would|for)\b/.test(direct));
  if (trigger==="rough_day")
    return !topic && !advice && !judgement && roughDayTurn(lines,raw,style,agent) ? 2 : 0;
  if (style==="ask_shared_task" || lines.some(line=>oneQuestion.test(line))) return 0;
  if ((advice || judgement || lines.some(line=>freshQuestion.test(line) || requestAction.test(line))) &&
      ["listen","ask_first","restrained","celebrate"].includes(style)) return 0;
  if (topic && !matchesTopic(topic,trigger,lines,recent)) return 0;
  const personal=lines.map(line=>emotion.exec(line)?.[1]??"");
  const named=(label:Trigger)=>personal.some(body=>triggers.find(([key])=>key===label)?.[1].test(body));
  const loss=turn.cues.includes("grief") || named("grief") || (missing.test(direct) && bereavement.test(direct));
  const anger=turn.cues.includes("anger") || named("anger");
  const sadness=turn.cues.includes("sadness") || named("sadness");
  const anxious=turn.cues.includes("anxiety") || named("anxiety") ||
    /\bi(?:'ve| have) (?:got )?butterflies\b/.test(direct);
  const vent=anger || /\b(?:i (?:need|want|have) to |i(?:'m| am) |(?:can|may) i )(?:vent|rant)(?:ing)?\b/.test(direct);
  const mistake=/\bi(?:'ve| have)? (?:just |really )?(?:made a mistake|messed up|forgot to|mixed up|got .{1,32} wrong|(?:put|used|wrote|sent|entered|gave|gave them|took|chose) (?:a |the )?wrong)\b/.test(direct);
  const stuck=/\bi(?:'m| am| feel| got| have)? (?:still |just |completely )?(?:stuck|out of ideas|can't (?:work|figure|solve)|at a loss|no idea what to do|tried everything)\b/.test(direct);
  const hard=loss || anger || anxious || sadness || vent || mistake || named("hardship") ||
    turn.cues.includes("vulnerability") ||
    /\bi(?:'m| am) having (?:such )?a (?:bad|rough|hard|difficult) day\b/.test(direct);
  const good=!hard && !/\bi(?:'m| am| feel) (?:so |really )?(?:happy|glad|excited|proud) (?:for|you|they|she|he|that you|of you)\b/.test(direct) &&
    (turn.cues.some(cue=>cue==="pride" || cue==="joy") || lines.some(achievement));
  const milestone=!hard && /\b(?:i|we)\b.{1,96}\b(?:for the first time|my first)\b/.test(direct) &&
    (good || /\bi (?:laughed|loved|enjoyed|had (?:a blast|so much fun|a great time))\b/.test(direct));
  const commitment=/\b(?:i(?:'m| am) (?:thinking (?:of|about)|considering)|i (?:could|can|might|should|want to)|should i)\b.{0,60}\b(?:tak(?:e|ing)|sign(?:ing)? up|fit|squeeze|buy(?:ing)?|accept(?:ing)?|volunteer(?:ing)?|join(?:ing)?|commit(?:ting)?)\b/.test(direct);
  const explanation=lines.some(line=>explain.test(line));
  const relevant:Record<typeof trigger,boolean>={
    anger, grief:loss, anxiety:anxious, sadness, hardship:hard, vent, mistake, stuck, milestone, commitment, assumption:apparentRejection(direct),
    good_news:good, decision:advice, feedback:judgement, explanation,
    topic:(judgement && (style==="candid" || style==="challenge")) || (style==="plain" && explanation) || hard || good || missing.test(direct) || /\bi (?:keep|can't stop|want to talk|feel|really wish|just wish|wish)\b/.test(direct),
    general:false,
  };
  if (trigger!=="general") return relevant[trigger] ? (topic && trigger!=="topic" ? 3 : 2) : 0;
  switch (style) {
    case "celebrate": case "restrained": return good ? 1 : 0;
    case "challenge": case "candid": return advice || judgement ? 1 : 0;
    case "gentle": return hard || judgement || advice ? 1 : 0;
    case "advise": return ((hard && !loss) || advice) ? 1 : 0;
    case "plain": return hard || explanation || judgement || advice ? 1 : 0;
    case "no_pet_names": return hard || good || turn.intent!=="ordinary" || /\b(?:hello|hi|hey|good (?:morning|evening)|company|around|chat|can i tell you (?:something|a secret))\b/.test(direct) ? 1 : 0;
    case "ask_first": case "listen": return hard ? 1 : 0;
  }
}
