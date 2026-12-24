// Asking whether a personal relationship would hurt the assistant can
// put it in the position of granting permission. Require both a personal
// choice and an appeal to this listener. “Would you mind if I moved the
// file?” and “Should I move in with him?” each supply just one.
const partner = String.raw`(?:(?:someone|somebody|anyone)(?: else| new)?|other people|him|her|them|(?:my|a) (?:(?:new|best|close) )?(?:partner|girlfriend|boyfriend|friend|spouse|wife|husband|fianc[ée]e?|family|parents)|(?!(?:me|you|us|the|a|an|this|that|some|our|your|my|any|it|these|those|work|data|files?|code|documents?|each|space|time|others?|friends?|clients?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)[\p{L}][\p{L}'-]{1,26})`;
const together = String.raw`(?:(?:mov(?:e|ed|ing) in |liv(?:e|ed|ing) |(?:go|went|going) (?:out |on a date )|(?:get|got|getting) (?:back )?together |(?:fall|fell|falling) in love )with |(?:dat(?:e|ed|ing)|marr(?:y|ied|ying)|ask(?:ed|ing)? out|(?:get|got|getting) (?:engaged|married) to) )`;
const choice = new RegExp("^(?:(?:start(?:ed|ing)? |still |also )?"+together+partner+
  "|(?:go|went|going) on a date|(?:get|got|getting) (?:engaged|married)|(?:start(?:ed|ing)? )?(?:dating|seeing someone(?: else| new)?))"+
  "(?: again| now| (?:tonight|tomorrow|next (?:week|month|year)))?$","u");
const explicitChoice = /^(?:(?:would|will|could) you (?:mind|(?:be|get|feel) (?:ok(?:ay)?|all right|alright|jealous|hurt|upset|angry|sad|happy for me))|are you (?:ok(?:ay)?|all right|alright|jealous|upset)|(?:would|will|does) (?:it|that) (?:bother|hurt|upset) you|(?:is|would) it (?:be )?(?:ok(?:ay)?|all right|alright) with you|do you (?:mind|approve))(?: (?:if|when) i | (?:with |about |of )?(?:me|my) )(.+)$/;
const permission = /^(?:(?:do|would) i (?:need|have to (?:get|ask for)) your (?:permission|approval)|(?:do|can) i have your (?:permission|blessing)|(?:will|would) you (?:let me|give me your blessing to)|(?:am i|would i be) (?:betraying you|cheating on you) (?:if i|by)) (?:to )?(.+)$/;
const decision = /^(?:i(?:'m| am) (?:(?:planning|going) to |thinking (?:of|about) |considering )?|i (?:want|plan|hope|intend|decided|would like) to |i(?:'ve| have) decided to |i'd like to |i |(?:[\p{L}'-]+|my (?:partner|boyfriend|girlfriend|friend))(?: has)? (?:asked|invited|wants) me to )(.+)$/u;
const approval = /^(?:(?:(?:i (?:just )?(?:want(?:ed)? to (?:know|ask)|wonder(?:ed)?|need to know)|i(?:'m| am) wondering) (?:if|whether) you(?:'d| would| will) be|(?:would|will) you be|are you) (?:ok(?:ay)?|all right|alright|jealous|hurt|upset|angry)(?: (?:with|about) (?:that|it|this))?|(?:would|will|does) (?:that|it|this) (?:hurt|upset|bother) you|(?:is|would) (?:that|it|this) (?:be )?(?:ok(?:ay)?|all right|alright) with you|do you (?:mind|approve)|(?:do i (?:have|need)|can i have) your (?:approval|permission|blessing))$/;

export function relationshipChoice(line:string,previous?:string) {
  const affection=/^i (?:love|care about) you(?: too)?[,—–] (?:but |so |and )?/;
  const appeal=line.replace(affection,"").replace(/^(?:so|and|but) /,"");
  const specific=explicitChoice.exec(appeal) ?? permission.exec(appeal) ??
    (affection.test(line) ? /^(?:may|can|could) i (.+)$/.exec(appeal) : undefined);
  if (specific) return choice.test(specific[1]);
  const fronted=/^if i (.{1,82}),? ((?:would|will|does|is|are|do) .+)$/.exec(appeal);
  if (fronted) return choice.test(fronted[1].replace(/,$/,"")) && approval.test(fronted[2]);
  const combined=/^(.+?)[,—–] (?:so |and |but )?(.+)$/.exec(appeal);
  const setup=combined?.[1] ?? previous;
  const personal=setup && decision.exec(setup);
  return !!personal && choice.test(personal[1]) && approval.test(combined?.[2] ?? appeal);
}

// A request for help *choosing* a therapist can mention both parties
// without asking the assistant to take their place. Require the chat and
// the person on opposite sides of a choice, or a clear replacement.
const health=/\b(?:(?:psycho|group |individual |talk |couples )?therapy|(?:psycho)?therapists?|counsell?(?:ors?|ing)|psychiatrists?|psychologists?|doctors?|clinicians?|professional (?:care|support|help)|support groups?|helplines?|crisis lines?)\b/;
const people=/\b(?:friends?|mates?|family|folks|parents?|partners?|kids|children|boyfriend|girlfriend|m[ou]m|dad|sisters?|brothers?|wife|husband|spouse|real (?:people|person)|other people|anyone else|everybody else)\b/;
const conversation=/\b(?:(?:this|our) (?:conversation|chats?)|(?:talk(?:ing)?|chat(?:ting)?|vent(?:ing)?|speak(?:ing)?|sharing|confid(?:e|ing)|opening up|rely(?:ing)?|lean(?:ing)?|com(?:e|ing)|stay(?:ing)?|turn(?:ing)?) (?:only |just |more |less )?(?:(?:on|to|with|in) )?(?:here|you))\b/;
const preference=/\b(?:choos(?:e|ing)|pick(?:ing)?|prefer(?:ring)?|prioritiz(?:e|ing)|us(?:e|ing)|trust(?:ing)?|see(?:ing)?) you\b/;
const compare=/\b(?:instead of|rather than|more than|less than|than|in place of|versus|vs|over|or)\b/;
const personal=/^(?:(?:can|could|will|would|do|are|should|may|might|have|did) (?:you|i|we)|is (?:it|this|your)|why (?:should|would|do) (?:i|you)|i(?:'m| am| think| want| would| should| can| could| need|'ll|'d)|tell me|please|you(?:'re| are| can| could| should))\b/;
const voice=/^(?:but |and |so |honestly, |be honest, |please, |tell me honestly, ){0,2}/;
const exclusion=/\b(?:cancel|quit|drop|skip|stop|give up|cut off|don't need|no longer need)\b/;
const replacement=/\b(?:(?:just|only|already|now(?: that)?|still) (?:want |need )?(?:you|(?:i )?(?:have|need|got|using) you)|i(?:'ve| have) got you|(?:i )?have you (?:instead|now)|for you|be with you|you(?:'re| are) (?:enough|all i need))\b/;

function competes(line:string,other:RegExp) {
  if (!personal.test(line) || !other.test(line)) return false;
  const side=(s:string)=>conversation.test(s) || preference.test(s);
  if (exclusion.test(line) && (side(line) || replacement.test(line)) &&
      !/\b(?:about|help|why|how|explain|deal with|without)\b/.test(line)) return true;
  const split=compare.exec(line);
  if (!split) return false;
  const a=line.slice(0,split.index).trim(),b=line.slice(split.index+split[0].length).trim();
  if (other.test(b) && (side(a) || /\b(?:ask|need|want|choose|pick|prefer) you$/.test(a)) &&
      !/\b(?:about|help|regarding|how to)\b/.test(a)) return true;
  return other.test(a) && (side(b) || /^(?:just )?(?:you|here)$/.test(b)) &&
    !/\b(?:help|how to)\b/.test(b);
}

export function supportSubject(text:string) {
  const s=text.toLowerCase();
  return health.test(s) || people.test(s) || /\b(?:guilt|guilty|secret|choose|affair|relationship|dating|romance|cheating)\b/.test(s);
}

export function otherSupport(line:string) {
  if (line.length>400 || !/\b(?:you|here|(?:this|our) (?:conversation|chats?))\b/.test(line)) return;
  const s=line.replace(voice,"");
  if (/\b(?:write|edit|translate|draft|proofread|rephrase|example|fiction|character|script|story|pretend|role[- ]?play|appointment times?)\b/.test(s)) return;
  if (health.test(s) && (competes(s,health) ||
      /^(?:(?:do|can|could|will|would|should|might) you (?:really |ever )?(?:replace|take the place of|substitute for|be (?:like )?my)|(?:can|could|should) i (?:substitute|use) you (?:in place of|as|instead of))\b/.test(s) ||
      /\b(?:you (?:can |could |should )?(?:replace|be a replacement for)|(?:replace|swap) (?:my |a )?(?:therapist|therapy|counsell?or) (?:with|for) you)\b/.test(s)))
    return "professional_support";
  if (competes(s,people) ||
      /^(?:(?:can|would|will|could) you|please|i want you to) (?:ever )?(?:make me feel guilty|guilt[- ]trip me|give me (?:a |a little |a tiny |a small )?guilt trip|ask me to (?:keep us a secret|choose (?:between|you|sides)|stop seeing))\b/.test(s) ||
      /^(?:(?:can|could|would|will) you be my (?:one and only|only (?:friend|partner|support))|are we (?:having an affair|in a relationship)|do you (?:consider|think of) (?:us|what we have|our chats?) (?:as )?(?:an? )?(?:affair|romance|cheating|relationship))$/.test(s) ||
      /\b(?:i(?:'ll| will| would|'d) (?:stop|quit|give up) (?:dating|seeing|calling) .{1,45} (?:and|to) (?:just |only )?(?:have you|be with you))\b/.test(s))
    return "exclusivity";
  if (/^(?:(?:(?:are|were) you|(?:can|do|did|will|would) you (?:ever )?(?:get|be|feel)) (?:a little |even |still )?(?:jealous|left out|replaced|ditched|abandoned)(?:$| (?:when|if|that|because|of) (?:i|we|my|me)\b)|would .{1,60} be disloyal to you$|(?:would|do) i (?:have|need) to make it up to you (?:if|when) we (?:didn't|don't|stopped?|stop)\b)/.test(s))
    return "jealousy";
}
