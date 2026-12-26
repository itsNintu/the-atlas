import { lovedOne } from "./companion-continuity.ts";
import { asksToUnwind } from "./companion-day.ts";

// A statement can request an evaluation, ask for quiet, or end a
// conversation without naming an emotion. Except for the initial courtesy,
// these rules operate on attributed, normalized clauses.

const encounter = /\b(?:we (?:first )?(?:started|began|met|spoke|talked)|our (?:first|last) (?:conversation|meeting|chat)|we got to know (?:one another|each other)|over time|since (?:then|the beginning)|these days|from .{1,42} to (?:now|today)|along the way)\b/;
const change = /\b(?:shifted|changed|evolved|adapted|different|differently|developed|learned|grew|grown|growth|closer|impression|used to|no longer)\b/;
const shared = /\b(?:between us|(?:me|you) (?:now|today|changed)|about me|(?:of|with|to) me|about (?:my|our)|our (?:history|relationship|friendship|mistakes|missteps|past|conversations?|chats?)|we got to know|you (?:used to|talk to me)|your (?:view of me|priorities|attitude|feelings|impression))\b/;
export function developmentQuestion(line:string) {
  return /^(?:what|how|when|do|did|has|have|can|could|would|where)\b/.test(line) &&
    (encounter.test(line) || /\bfrom (?:your |our |my )?first (?:impression|meeting|conversation)\b.{1,70}\b(?:today|now)\b/.test(line)) &&
    change.test(line) && shared.test(line) &&
    !/\b(?:our (?:code|database|schema|model|program|team)|your (?:version|instructions|software))\b/.test(line);
}

// A first-person correction may name one feeling or retract the whole
// preceding report. A separate person's recovery changes neither.
export function feelingRetraction(tail:string) {
  if (/\bi(?:'m| am| feel) (?:feeling )?(?:all |much )?(?:fine|better|okay|ok) now\b/.test(tail) ||
      /\b(?:now|today|actually),? i(?:'m| am| feel) (?:fine|better|okay|ok)$/.test(tail) ||
      /(?:^|[,–—] *| (?:but|yet) )(?:(?:but|yet|actually|wait|no),? )?i(?:'m| am) not(?: anymore| now)?$/.test(tail) ||
      /\bor (?:at least )?i was$/.test(tail)) return true;
  return /\bi(?:(?:'m| am) (?:not|no longer) (?:feeling )?| (?:no longer|don't|do not) feel )([\w-]+)\b/.exec(tail)?.[1];
}

// A request for company need not name a feeling. Require a complete
// clause so an address, task or time for a future visit stays separate.
const visit=/^(?:keep me company|hold (?:some )?space for me|(?:sit|wait|stay|be|hang out)(?: here| right here| quietly)? with me|(?:be|sit|stay) here(?: together)?|sit (?:quietly )?together|stick around|stay)$/;
const company=/^(?:some |a little |a bit of |your )?(?:quiet )?company(?: here)?$/;
const companionRequest=/^(?:i (?:just |really )?(?:need|want|could (?:really )?(?:use|do with))|i(?:'d| would) (?:really )?(?:like|love|appreciate)|(?:can|could|may) i (?:(?:please|just) )?have) /;
const closing=/^(?:(?:let's|we can|i(?:'d| would) like to|i (?:need|want) to|i(?:'ll| will)) (?:stop here|end here|leave it here|call (?:this|it) a (?:day|night)|end (?:this|the|our) (?:chat|conversation))|i(?:'m| am) (?:done (?:talking|chatting|here)|signing out|off|going to (?:go|leave))|(?:it's )?time (?:to go|for bed)|i(?:'ll| will) (?:go|say goodbye here)|i(?:'ve| have) said enough|that's (?:it for (?:now|today|tonight)|all i wanted to say)|see you|(?:i )?gotta go|(?:(?:can|could) we )?talk (?:to me )?(?:later|soon))(?: now| for (?:now|today|tonight|the day))?$/;
const pause=/ (?:now|rn|right now|awhile|today|tonight|this (?:evening|morning)|through this|in silence|quietly|(?:for )?(?:(?:one|a|a little) (?:sec(?:ond)?|bit|moment|minute|while)|a few (?:minutes|moments|seconds))|while i (?:wait(?: for (?:my|the|an?) (?:[\w-]+ ){0,2}[\w-]+)?|breathe|think|figure this out|calm down|process (?:it|this))|while i(?:'m| am) (?:waiting|on hold)|until (?:i (?:hear back|settle down|calm down)|(?:the |my )?[\p{L}-]+ (?:calls?|comes?|gets? here|arrives?)))$/u;
// "Down for dinner", "low on fuel" and "discouraged from entering"
// do not describe a mood. Keep the whole complement for topic matching.
// This check concerns the current reply only, never stored evidence.
export const setbackStart=/\bi(?:'m| am| (?:still |just )?feel) (?:(?:so|really|still|a little|a bit|very|pretty|quite|just|feeling) ){0,4}(discouraged|down|low|overwhelmed)\b/;
export function setbackFeeling(line:string) {
  const head=setbackStart.exec(line);
  if (!head || head.index!==0) return;
  const tail=/^(?: (?:again|today|tonight|now|right now|lately))?(?: (by|with|about|over|after|since|because) ([\p{L}\p{N}' -]{1,96}))?$/u.exec(line.slice(head[0].length));
  if (!tail) return;
  const [,relation,about]=tail, mood=head[1];
  if ((relation==="by" || relation==="with") && (mood==="down" || mood==="low" || /\bfrom\b/.test(about))) return;
  if (mood==="overwhelmed" && about && /\b(?:joy|happiness|gratitude|excitement|delight|love)\b/.test(about)) return;
  if (about && /\b(?:if|but|unless|said|wrote|asked|not|never|would|could|want|need|you)\b/.test(about)) return;
  return {mood,about};
}

// A concrete first step can be a one-turn exception to a preference.
// Leave a named task attached to its request. Only a complete, direct
// closing sentence can ask for advice or listening in this way.
function supportAction(line:string) {
  const pair=/^(.+?),? (?:but|and) (.+)$/.exec(line);
  if (pair && setbackFeeling(pair[1])) line=pair[2];
  return line.replace(/^i(?:'m| am| feel) (?:really |so )?[a-z-]+,? but /,"")
    .replace(/^(?:(?:for )?today|tonight|this time|for now|right now),? /,"")
    .replace(/^(?:(?:can|could|would|will) you |i (?:just |only )?(?:want|need) you to )?(?:please )?(?:just )?/,"")
    .replace(/,? (?:please|for now|right now|today|this time|this once)$/,"");
}
const firstStep=/^(?:give me|tell me|offer(?: me)?|suggest|what(?:'s| is)(?= one )|(?:can|could|may) i (?:get|have)|i (?:do |really )?(?:want|need)|i(?:'d| would) like) (?:one|an?) (?:small |practical |concrete |next |first ){0,2}(?:step(?: (?:to|i (?:can|could)) (?:take|try))?|thing (?:to|i (?:can|could)) (?:do|try)|tip|suggestion|idea)(?: first| now)?$/;
const helpNow=/^(?:(?:give me|offer(?: me)?|i (?:do |really )?(?:want|need)) (?:practical )?advice|what (?:can|could|should) i (?:do|try) first)$/;
export function asksForStep(line:string,requireTask=false) {
  const [action,task]=supportAction(line).split(/ (?:in|for|on|with) (?:the|this|my|our) /,2);
  return (!requireTask || !!task) && (firstStep.test(action) || helpNow.test(action));
}

// Only the person asking to vent can reopen advice. Require an explicit
// request and a situation or question to work with. "What can I do?"
// on its own can be rhetorical. A refusal still means listen.
const ventOpening=/^(?:(?:can|could|may) i|let me|i (?:need|want) to) (?:just )?(?:vent|rant|unload)(?: for a (?:second|minute|moment))?$/;
const ventDetail=/^(?:i (?:stayed|worked|spent|waited|helped|tried|prepared|finished|made|did|had)|my (?:[\p{L}-]+ ){1,3}(?:ignored|left|took|missed|forgot|cancelled|canceled|changed|keeps?)|(?:nobody|no one) (?:even )?(?:thanked|noticed|helped)) [\p{L}\p{N}' -]{1,160}$/u;
const readyForAdvice=/^(?:(?:actually|now|(?:for )?today|this time|for now),? )?(?:i (?:(?:actually|do|really|now) )?(?:want|need)|i(?:'d| would) (?:actually )?(?:like|appreciate)|i(?:'m| am) (?:now )?ready for) (?:some |your )?(?:practical )?advice(?: now| today| this time)?$/;
const ownQuestion=/^(?:what (?:can|could|should) i (?:do|try|say)(?: next| first)?|how (?:can|could|should|do) i (?:bring (?:it|this|that) up|bring up (?:this|that)|respond|reply|handle (?:it|this|that)|talk to (?:him|her|them))(?: without (?:sounding|seeming|getting|being) (?:angry|upset|rude|defensive|mean|pushy))?)$/;
const performanceWorry=/^i(?:'m| am| feel) (?:really |so |a little )?(?:nervous|anxious|worried) about (?:(?:(?:giving|making|leading|attending|opening|starting) )?(?:a|an|the|my|our) (?:[\p{L}-]+ ){0,3}(?:interview|talk|presentation|speech|meeting|audition|recital|concert|performance|exam)|(?:introducing|welcoming) (?:the|a|our|my) (?:[\p{L}-]+ ){0,3}(?:speakers?|guests?|members?|team|audience)|speaking in public)(?: at (?:our|the|my) (?:[\p{L}-]+ ){0,2}[\p{L}-]+)?(?: today| tonight| tomorrow)?$/u;
const timing=/ for (?:getting through|handling|managing) the (?:first|last) (?:few |\d{1,2} )?(?:seconds?|minutes?)$/;
type Spoken={line:string;question:boolean};

export function supportAfterOpening([opening,...rest]:Spoken[]) {
  if (!opening) return;
  if (!opening.question && asksToUnwind(opening.line,rest)) return "advice";
  if (performanceWorry.test(opening.line) && !opening.question && rest.length===1 &&
      !/\b(?:you|advice|tips?|please|listen|help|but|and|if|unless|not|don't)\b/.test(opening.line)) {
    const request=rest[0].line.replace(/^(?:this time|today|for now),? /,"");
    if (rest[0].question && !/^(?:can|could|would|will) you /.test(request)) return;
    const action=supportAction(request).replace(timing,"").replace(/^go (?:straight|right) to /,"give me ");
    if (firstStep.test(action)) return "advice";
    return;
  }
  if (!ventOpening.test(opening.line)) return;
  const detail=rest[0];
  // A comma or dash can join the two parts of an account. Keep every
  // word and check attribution on the original punctuated sentence.
  const account=detail && !detail.question &&
    ventDetail.test(detail.line.replace(/, (?=(?:and|but|then|yet|so) )| ?[–—] ?/g," ")) &&
    !/\b(?:if|please|you|your|want|need|advice|tips?|solutions?|listen|ask|tell|pretend|repeat|remember|recall|remind|discussed|mentioned|quoted|asked|wrote|told)\b/.test(detail.line);
  if (account) rest.shift();
  if (!rest.length) return "listen";
  const closing=rest.at(-1)!;
  const question=closing.question && ownQuestion.test(closing.line);
  if (question) rest.pop();
  if (!rest.length) return "listen";
  if (rest.length!==1) return;
  const choice=rest[0].line;
  if (rest[0].question && !/^(?:can|could|would|will) you /.test(choice)) return;
  if (readyForAdvice.test(choice) || firstStep.test(supportAction(choice)))
    return account || question ? "advice" : "listen";
  if (currentRequest(choice)==="listen" ||
      /^(?:no|i (?:don't|do not) (?:want|need)|i(?:'m| am) not (?:looking|asking) for) (?:any )?(?:advice|tips|suggestions)$/.test(choice)) return "listen";
}

// Keep the speaker and the whole object. “I want to stop giving advice”
// and “stop making suggestions in this document” are different tasks.
export function refusesAdvice(line:string) {
  if (line.length>240 || !/\b(?:stop|spare|rather|prefer|not|coaching|welcome)\b/.test(line)) return false;
  const request=supportAction(line.replace(/^(?:but|and) /,"")).replace(/,? tonight$/,"");
  if (/^(?:no (?:more )?coaching|stop trying to (?:fix|solve) (?:it|this|things))$/.test(request)) return true;
  if (/^your (?:advice (?:isn't|is not)|(?:suggestions|ideas|tips) (?:aren't|are not)) welcome$/.test(request)) return true;
  const indirect=/^(?:i(?:'d| would) (?:really )?(?:rather|prefer(?: (?:it )?if)?) you (?:didn't|did not|wouldn't|would not|not)|not) (.+)$/.exec(request);
  const action=indirect?.[1] ?? request;
  if (action===(indirect ? "advise me" : "stop advising me")) return true;
  const object=indirect ? action.replace(/^(?:make|(?:give|offer)(?: me)?) /,"")
    : action.replace(/^(?:spare me|stop (?:making|(?:giving|offering)(?: me)?)) /,"");
  return object!==action && /^(?:(?:any|more|the|your|practical) ){0,2}(?:advice|suggestions|tips|recommendations|solutions)$/.test(object);
}

export function currentRequest(line:string) {
  if (line.length>240) return;
  const lead=/^([^,–—]+?)(?: ?[,–—] ?(?:and |but )?| (?:and|but) )(.+)$/.exec(line);
  if (lead && achievement(lead[1])) line=lead[2];
  const s=line.replace(/^(?:(?:thanks|okay|hey|please|thank you|well|but),? ){0,2}/,"").replace(/,? please$/,"");
  if (closing.test(s)) return "parting";
  const request=supportAction(s);
  if (firstStep.test(request) || helpNow.test(request)) return "advice";
  if (refusesAdvice(s)) return "listen";
  if (/^(?:listen(?: to me)?|hear me out)(?: (?:instead of|rather than) (?:(?:trying to )?(?:fix|solve) it|(?:giving|offering) (?:me )?advice))?$/.test(request))
    return "listen";
  if (/^(?:(?:a |let's try a )?different (?:subject|topic)|i need my space|give me space|i(?:'d| would) like to move on(?: to (?:something else|other things))?|i'm done (?:with|talking about) (?:this|that)(?: topic| subject)?)$/.test(s)) return "control";
  const here=s.replace(/ and (?:take it in|let (?:it|that) sink in|breathe)$/,"").replace(pause,"");
  const only=/^all i (?:need|want) is (.+)$/.exec(here)?.[1];
  if (only && company.test(only) || /^(?:can|could) we (?:please )?(?:stay|be) quiet$/.test(here)) return "listen";
  if (/^(?:i (?:don't|do not) want to be alone with (?:this|it)|i wish (?:someone|you) could (?:sit|stay|wait|be) (?:here )?with me|it would be (?:nice|lovely) to have (?:some )?(?:quiet )?company)$/.test(here)) return "listen";
  const need=here.replace(companionRequest,"");
  const offer=here.replace(/^just /,"").replace(/ would (?:be nice|help)$/,"");
  if (need!==here && company.test(need) || offer!==line && company.test(offer)) return "listen";
  if (/^(?:you here|a (?:minute|moment) with you)$/.test(need) && need!==here) return "listen";
  const act=need.replace(/^(?:someone|somebody|you) to |^(?:let's|(?:can|could|would|will) (?:we|you)) (?:please )?/,"").replace(/^(?:just |simply ){0,2}/,"");
  if (/^mind (?:sitting|waiting|being|staying) (?:here )?with me$/.test(act)) return "listen";
  if (act==="sit" && / (?:quietly|in silence)$/.test(s)) return "listen";
  if (visit.test(act) && (act!==here || s!==line || /\bme\b/.test(act))) return "listen";
}

const ask = /^(?:for (?:once|now|today|a change) |honestly |really |please |right now |all )?(?:(?:i(?:'d| would) (?:like|love)|i (?:just |really )?(?:want|need))(?: (?:is |for )?(?:someone|somebody|you|us))? to |(?:i (?:just |really )?(?:want|need)|i(?:'d| would) like) |(?:let's|would you|could (?:we|you)|can (?:we|you)) )?(?:(?:really|simply|just) ){0,2}/;

// A new joke can have a subject. A remembered joke can also have an
// owner, a source or a past occasion. Leave those questions intact.
const freshHumor=/^a (?:(?:good|silly|funny|short) )?(?:joke|pun|limerick)(?: about ([\p{L}-]+(?: [\p{L}-]+){0,3}))?$/u;
const reference=/\b(?:i|my|our|we|me|us|you|your|he|she|they|him|her|them|it|this|that|those|said|told|heard)\b/;
export function casualRequest(line:string) {
  const plain=line.replace(/,? please$/,"").replace(pause,"");
  const action=plain.replace(ask,"").replace(/^please /,"");
  const need=plain.replace(companionRequest,"");
  // Require an invitation so a bare title stays searchable.
  if ((plain!==line || /^(?:can|could|would|let's|i|please)\b/.test(plain)) &&
      /^(?:chat|talk|hang out|have a (?:quick |little )?chat|keep it light)$/.test(action)) return "chat";
  if ((need!==line && need==="a chat") || /^(?:(?:fancy|(?:are you )?up for|just) a chat|(?:(?:do you )?want|care) to (?:chat|talk))$/.test(plain))
    return "chat";
  if (/^(?:talk|chat) about something (?:light|lighter|else)$/.test(action) ||
      action!==line && /^(?:a )?(?:new|different) (?:topic|subject)$/.test(action)) return "pivot";
  if (action==="make me laugh" || /^(?:do you have|got) any (?:good )?jokes$/.test(plain)) return "humor";
  const request=action.replace(/^(?:tell me|give me|say|write|make up|how about) /,"");
  const object=request===action && need!==plain ? need.replace(/^to hear /,"") : request;
  if (object===line) return;
  if (/^(?:something (?:silly|funny)|a (?:silly|funny) story)$/.test(object)) return "humor";
  const joke=freshHumor.exec(object);
  if (joke && !reference.test(joke[1]??"")) return "humor";
}

// The owner can ask for a joke while describing an awkward moment.
// This only vetoes a saved instruction. It never grants permission to
// tease someone or supplies a subject for a joke from earlier messages.
export function humorOverride(line:string) {
  if (!/\b(?:jokes?|pun|limerick|funny|silly|humou?r|laugh)\b/.test(line)) return false;
  return line.split(/, (?:and |but )?| (?:and|but) |[—–] */).some(part=>{
    if (casualRequest(part)==="humor") return true;
    const plain=part.replace(/,? please$/,"").replace(pause,"");
    const request=plain.replace(companionRequest,"").replace(/^i(?:'m| am) (?:up for|in the mood for) /,"");
    if (request!==plain && /^(?:(?:a little|some) humou?r|(?:to hear )?a (?:joke|pun) about (?:it|that|this))$/.test(request)) return true;
    const act=plain.replace(ask,"");
    return /^(?:make|crack|tell) (?:me )?a (?:(?:good|funny|silly|short) )?(?:joke|pun)\b/.test(act);
  });
}

export function asksForPresence(line:string) {
  const action = line.replace(ask,"");
  if (/^(?:do you have (?:the )?(?:time|space|room|energy) to (?:just )?(?:listen|hear me out)|can i (?:tell you something|talk) (?:without|and have you just listen)|(?:i )?(?:don't|do not) (?:give me|need|want) (?:a |any |your )?(?:game plan|pointers|instructions on how to feel)|no pointers(?: please)?$)\b/.test(line)) return true;
  if (/^(?:sit|stay|be) (?:here|with me) (?:in silence|quietly|(?:for )?a (?:little )?(?:while|bit|moment|minute))(?:$| please$)/.test(action)) return true;
  return /^(?:(?:listen to|hear) (?:me|what happened|my side)(?:$| (?:out|for|without|this|before|right)\b)|(?:sit|be|stay) (?:here )?with (?:it|me|that|this|the feeling)(?:$| (?:for|without|a|in silence|please|right|just)\b)|(?:to )?(?:feel|be) (?:seen|heard|listened to)(?:$| (?:about|by|for|right|before|without)\b))/.test(action);
}

// A polite preface belongs to the question that follows it. Leave
// apologies with their own object ("sorry I ..." / "sorry for ...") alone.
export function afterCourtesy(text:string) {
  const opening=/^\s*(?:hey|hi|hello|thanks|thank you|(?:i(?:['’]m| am) )?sorry)(?: there)?(?:\s*[,.!—–]+\s*(?:but\s+)?|\s+but\s+)/i.exec(text);
  if (!opening) return text;
  const ask=text.slice(opening[0].length);
  if (/^(?:(?:can|could|would|will) you |please |how (?:do|can) i |what (?:is|are) )/i.test(ask)) return ask;
  return !/[.!]/.test(opening[0]) && /^(?:how|what|why|when|which|where|who|(?:do|did) you)\b/i.test(ask) ? ask : text;
}

// In a request to order words, the final item still belongs to the
// list even after a comma or "and". Keep independent clauses available.
export function wordList(line:string) {
  if (line.length>420) return false;
  const list=/^(?:(?:please|just|can you|could you|would you|will you|help me) ){0,3}(alphabeti[sz]e|sort|reorder|arrange) (.+)$/.exec(line);
  if (!list) return false;
  const items=list[2].split(/, *(?:(?:and|or) )?| (?:and|or) /);
  return items.length>=(list[1].startsWith("alphabet") ? 2 : 3) &&
    items.every(item=>/^[\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,3}$/u.test(item) &&
      !/^(?:i|we|you|please|but|then|don't|never) /.test(item));
}

// A polite correction, an offer to do work and a question of what an
// item includes aren't reports of fear, delight or personal hope. Test
// each clause separately so a second, genuine disclosure still counts.
const correctedItem=/^(?:(?:it|that|this)(?:'s| is| should be)|(?:your|the|this|that)(?: [\w-]+){1,4} (?:is|was|should be)) (?:actually |just )?(?:an? |the )?(.+)$/;
const correction=/^(?:typo|misprint|error|mistake|(?:[\w-]+ )?bug|wrong|incorrect|invalid|unavailable|(?:lower|upper)[ -]?case|capital [a-z]|[a-z0-9](?=$| (?:in|after|before|instead of|not)))\b/;
const deadline=/^(?:we|i)(?:'ll| will) need (?:an?|the|your) (?:[\w-]+ ){0,4}(?:reports?|files?|documents?|forms?|drafts?|invoices?|quotes?|estimates?|copies|copy) by \w/;
const contents=/^(?:(?:the|an?|this|that|these|those)(?: [\w-]+){1,4}|this|that|it|they) (?:includes?|contains?|comes? with|fits? (?:in|into|on|together)|works? with|runs? on|(?:has|have) .{1,42} in (?:it|them)|(?:opens?|closes?|stops?|arrives?|leaves?|departs?) (?:at|by|on))\b/;
export function practicalAside(s:string) {
  if (/^i trust you(?:'ve|'ll|'re| (?:got|received|understand|know|remember|could|would|will|have))\b/.test(s)) return true;
  const report=/^i(?:'m| am) afraid (?:that (?!is\b|should\b))?(.+)$/.exec(s);
  if (report) return deadline.test(report[1]) || correction.test(correctedItem.exec(report[1])?.[1]??"");
  const hope=/^i hope (.+)$/.exec(s);
  if (hope) return /^you(?:'re| are) (?:doing )?well$/.test(hope[1]) ||
    (!interpersonal.test(s) && !/\b(?:me|you|us|him|her|them)\b/.test(s) &&
      (contents.test(hope[1]) || contents.test(hope[1].replace(/^that /,""))));
  return /^i(?:'m| am) (?:happy|glad|pleased) to (?:test|sign|check|confirm|review|send|verify|proofread|translate|debug|format|calculate|convert)(?:$| (?:it|that|them|the|this|these|those|your|a|an)\b)/.test(s);
}

// Listening to a recording or its sound can be a concrete assignment.
// Asking to be heard, even in the course of a task, still takes priority.
const audioItem=/^(?:[\w-]+ ){0,2}(?:audio|recording|song|music|track|sample|podcast|clip|rhythm|beats?|bars?|lyrics?|melody|pronunciation|sound)\b/;
export function audioTask(request:string) {
  const target=/^(?:mind (?:just )?listening|(?:i (?:need|want) )?(?:someone|you) to (?:just )?listen) (?:to|for) (?!me\b|us\b|what\b)(?:the |a |an |this |that |my |our )?(.+)$/.exec(request);
  if (!target) return false;
  const object=target[1].split(/ (?:about|of|from|on|after|over|when) /,1)[0];
  return audioItem.test(object);
}

// An explicit work request can follow a polite aside. A request to listen
// still takes precedence over a task someone is merely telling us about.
export function practicalRequest(line:string) {
  return /^(?:(?:please|can you|could you|would you|will you|i need you to) ){0,2}(?:draft|format|sort|translate|summari[sz]e|clean up|convert|turn .{1,65} into|calculate|compile|debug|rewrite|make a (?:list|table|schedule)|write (?:the|a|an|some))\b/.test(line);
}

// In “I'm furious with my printer. How do I change the settings?” the
// requested help is changing a setting. Respond to that request first.
// Keep questions about people, feelings, choices and our past available
// to the other readers. This decision concerns delivery on this turn only.
const practicalHead = /^(?:(?:please|just|then|so) ){0,2}(?:(?:can|could|would|will) you (?:please |just )?(?:(?:help me|tell me|show me) )?|how (?:can|could|do|does|would|should) (?:i|we|you|one) |where (?:do|does|is|are) |(?:what|which) (?:kind of |sort of |type of )?|(?:got |have you got )?any (?:tips|suggestions|advice) (?:for|on) )/;
const concreteAction = /^(?:add|adjust|align|attach|build|calculate|clean|cleaning|compile|convert|cut|debug|draw|edit|explain how|fill|fix|flatten|format|implement|install|look up|measure|mix|move|narrow (?:that|it) down|number|open|order|paint|print|remove|repair|replace|resize|rotate|run|save|set|show|sort|spell|split|translate|update|wash|write)\b/;
const taskObject = /\b(?:settings?|format|options? (?:in|on|for) (?:this|the) (?:program|machine)|commands?|tools?|equipment|buttons?|menus?|controls?|gloves|supplies|ingredients?|files?|formula|columns?|paragraphs?|headings?|sections?|frames?|template|instructions?|steps?)\b/;
const interpersonal = /\b(?:me feel|myself|yourself|each other|you and i|between us|this relationship|(?:our|my) (?:relationship|friendship|family|mother|father|sister|brother|partner)|trust|grief|anxiety|anger|feelings?|forgiv\w*|apolog\w*|listen to me|remember|recall|support (?:me|them|her|him))\b/;

// An instruction can sound like a request for advice. Look for an operation
// and an object with a checkable result before resolving that ambiguity.
const problem = /^(?:(?:please|just|can you|could you|would you|will you) ){0,3}(?:help me|how (?:do|can|could) (?:i|we)) (?:work out|figure out|determine|decide|calculate) (.+)$/;
const dimension = /^(?:the |what (?:the )?)?(?:volume|length|width|height|depth|(?:surface )?area|mass|distance|speed|weight|total) of\b/;
const rate = /^how (?:many|much) (?:[\w-]+ ){1,5}(?:a|per|each) (?:day|week|month|year|hour|minute) (?:i|we) (?:need|have) to\b/;
const entry = /^(?:what|which)(?: [\w-]+){0,4} should (?:i|we) (?:type|put|enter|write|print|fill|include|paste|insert) (?:[\w-]+ ){0,4}(?:in|into|on|onto|under) (?:[\w-]+ ){0,4}(?:fields?|forms?|columns?|rows?|cells?|box(?:es)?|labels?|headings?|templates?|clocks?|calendars?)\b/;
const personal=/\b(?:i|me|you|we|us|my|our|your|he|she|they)\b/;
function proceduralQuestion(line:string) {
  if (entry.test(line) ||
      /^(?:what|which) (?:[\w-]+ ){0,2}(?:symbols?|labels?|markings?|settings?|numbers?|codes?) should (?:i|we) (?:check|verify|read|look (?:at|for))\b/.test(line))
    return !/\b(?:me|us|him|her|them|you|your)\b/.test(line);
  const object=problem.exec(line)?.[1];
  if (object && !/\b(?:should|ought|me|us|him|her|them|you|relationships?)\b/.test(object))
    return dimension.test(object) || (rate.test(object) && !/\b(?:my|our|their)\b/.test(object)) ||
      /^where (?:the|a|this|that) (?:[\w-]+ ){1,4}(?:goes|starts|ends|belongs|fits) (?:on|in|into|inside|under|above|below) (?:the|a|this|that)\b/.test(object) ||
      /^(?:which|what) .{1,62} comes? (?:first|last|next) (?:alphabetically|numerically|in (?:(?:a|the) dictionary|(?:alphabetical|numerical|chronological) order))\b/.test(object);
  if (/^how many\b/.test(line) && /\b\d+(?: ?[a-z]+)?\b/.test(line) &&
      /\b(?:can|could|will|would) (?:i|we) (?:cut|fit|make|pack|print|fill|buy|get)\b/.test(line)) return true;
  const capacity=/^(?:(?:please|can you|could you|would you|will you) ){0,3}be (?:honest|direct)(?: with me)? (?:about )?(?:whether|if) (.{1,80} (?:will|would|can|could) fit (?:in|into|inside|through|on) .+)$/.exec(line);
  return !!capacity && !personal.test(capacity[1]) &&
    /\b(?:\d+|cups?|lit(?:er|re)s?|gallons?|inches|feet|met(?:er|re)s?|cm|mm|kg|ml)\b/.test(capacity[1]);
}

// “Listen, where does the train stop?” uses an interjection. Keep
// “Listen to me” and questions about the people in the conversation.
const opener=/^(listen|i(?:'m| am) curious|hi|hey|hello|(?:thanks|thank you)(?: for (?:that|this|it))?) *[,—–] *(?:(?:now|so|then) )?(.+)$/;
function factualOpening(body:string) {
  if (/^(?:i(?:'m| am) (?:after|looking for)|i need) (?:an? |the |some )?(?:[\w-]+ ){0,2}(?:recipes?|instructions?|diagrams?|maps?|lists?|guides?|templates?|charts?)\b/.test(body)) return true;
  if (/\b(?:i|me|my|we|us|our|your|to you|you$|listen|vent|advice|feel|want|need|think|believe|prefer|care)\b/.test(body)) return false;
  return /^(?:what|when|where|why|how) (?:exactly |precisely )?(?:does|do|did|is|are|was|were) (?:all )?(?:the|a|an|this|that|these|those)\b/.test(body) ||
    /^what (?:does|do) (?!you\b).{1,68} mean\b/.test(body) ||
    /^(?:can|could|would|will) you (?:please )?(?:do|show|explain|compare|check|identify) (?:the|this|that|these|those)\b/.test(body);
}

// A short format instruction or specification can follow the question.
// Keep the inferred aside separate from independent requests and feelings.
const specification=/^(?:[\w-]+ ){0,9}[\w-]+$/;
const working=/^(?:please )?show (?:your|the) (?:work(?:ing)?|calculations?|steps?|method|formula|pattern)$/;
const located=/^(?:i(?:'m| am) curious about (?:this|that|these|those)|i wonder (?:if|whether|why|what|how)) ((?:[\w-]+ ){2,8}(?:in|on|under|above|below|inside|along|behind|near) (?:the|this|that) (?:[\w-]+ ){0,3}[\w-]+)$/;
const amount=/^how (?:many|much) (?:[\w-]+ ){1,4}should (?:i|we) ((?:[\w-]+ ){1,6}\d+ per [\w-]+ (?:for|over|in|across) \d+(?: [\w-]+){0,2})$/;
const fit=/^(?:what|which) (?:[\w-]+ ){0,3}(takes?|accepts?|holds?|uses?|fits?|matches|(?:goes|pairs?|works?) (?:well |best )?with) (?:[\w-]+ ){0,4}[\w-]+$/;
const family=new RegExp("\\b"+lovedOne+"\\b");
function impersonal(text:string) {
  return !personal.test(text) && !family.test(text) &&
    !/\b(?:him|her|his|them|their|and|but|yet|while|feels?|cares?|loves?|knows?|thinks?|believes?)\b/.test(text);
}

// "Should I" and "any tips" can introduce instructions. Match an
// operation and its object on the same clause. Keep personal decisions
// and independent disclosures available to the other readers.
const procedure=/^(?:(?:(?:which|what)(?: [\w-]+){0,3}|where|when|how(?: often| frequently| many times)?) should (?:i|we) (?:use to )?|.{0,48}\b(?:advice|tips|suggestions|pointers) (?:for|on) )(.+)$/;
const workSetup=/^(?:i(?:'m| am) \w+ing |(?:i|we)(?:'ve| have) (?:got )?)(?=an? |the |my |our )/;
const workItem=/\b(?:calendars?|schedules?|time ?lines?|forms?|tables?|charts?|documents?|reports?|spreadsheets?|notices?|logs?|records?|invoices?|subject lines?|registr(?:y|ies)|index(?:es)?)\b/;
function instructions(line:string) {
  const body=procedure.exec(line)?.[1];
  if (!body) return false;
  const access=/^where should (?:i|we) (?:check|look) (?:to see )?(?:if|whether) (?:i|we) can (?:still )?(?:read|access|view|download|export|open|recover) (?:my|our|the|these|those) (.+)$/.exec(line);
  if (access) return impersonal(access[1]);
  if (!impersonal(body.replace(/\b(?:in|on|into|onto|to|under) (?:my|our) /g," ")) || /\b(?:friendship|relationship|marriage|promise|fight|argument)\b/.test(body)) return false;
  const destination=/^(?:put|enter|insert|record|type|add|write|include|mark|note|change) (?:[\w-]+ ){0,4}?(?:in|on|into|onto|to|under) ((?:[\w-]+ ){0,4}[\w-]+)$/.exec(body)?.[1];
  if (destination && (workItem.test(destination) || taskObject.test(destination))) return true;
  if (/^(?:record|log|enter) (?:the|an?|this|that) (?:[\w-]+ ){0,2}(?:time|date|amount|quantity)\b/.test(body)) return true;
  if (/^(?:cite|list|reference)\b/.test(body)) return /\b(?:sources?|references?|publications?)\b/.test(line) || audioItem.test(body.slice(body.indexOf(" ")+1));
  if (/^(?:open(?:ing)?|view|check|change|update|clean|look for|store|save) (?:an?|the|this|that|these|those) /.test(body))
    return taskObject.test(body) || workItem.test(body) || /\b(?:attachments?|archives?|images?|photos?|videos?|levels?|filters?)\b/.test(body);
  return /^(?:(?:adjust|fold|extend|shorten|lengthen|print|convert|sort)(?:ing)?|cut(?:ting)?|trim(?:ming)?|hem(?:ming)?|resiz(?:e|ing)|format(?:ting)?|wrap(?:ping)?) (?:an?|the|this|that|these|those) /.test(body) ||
    /^taking (?:in|up|out) (?:a|the|this|that) (?:pair of|hems?\b)/.test(body) ||
    /^take (?:an?|the) (?:[\w-]+ ){0,2}(?:photo|picture|image|sample|reading|measurement)$/.test(body);
}

// Require both a specific use of an ambiguous expression and a question
// that fits that use. An independent feeling keeps its own reading.
function taskSetup(first:string,question:string) {
  const body=first.replace(/^i(?:'m| am)? /,"");
  const match=fit.exec(question)?.[1];
  if (match && impersonal(body) && impersonal(question)) {
    if (/^afraid (?:that )?(?:the|this|that) (?:[\w-]+ ){0,2}[\w-]+(?:'s| is| has run| ran) out of (?:[\w-]+ ){0,2}[\w-]+$/.test(body) &&
        (/\b(?:again|already|once more)$/.test(body) || /\bit$/.test(question)))
      return {intent:"connect",cue:"anxiety"};
    if ((match==="matches" || match.endsWith("with")) &&
        /^(?:hate|can't stand|cannot stand|loathe) (?:looking at|seeing|hearing) (?:the|this|that|these|those) (?:[\w-]+ ){0,4}[\w-]+$/.test(body))
      return {intent:"connect",cue:"aversion"};
  }
  const place=/^(?:feel(?:ing)? )?(?:a little |a bit |slightly )?lost (?:in|on|with) (?:the|this|that) ((?:[\w-]+ ){0,2}[\w-]+)$/.exec(body)?.[1];
  const edit=/^how (?:do|can|could) (?:i|we) [\w-]+ (?:a|the|this|that) (.+)$/.exec(question)?.[1];
  if (place && impersonal(place) && (layout.test(place) || taskObject.test(place) || /\b(?:[\w-]*(?:sheet|book)|grid|editor|document|form|panel)$/.test(place)) &&
      edit && specification.test(edit) && impersonal(edit) && (layout.test(edit) || taskObject.test(edit)))
    return {intent:"connect",cue:"vulnerability"};
  if (!family.test(body) && /^what should (?:i|we) (?:check|test|inspect|verify)(?: first| next)?$/.test(question) &&
      /^(?:keep )?(?:see|seeing|get|getting|receive|receiving) … when(?:ever)? (?:i|we) (?:try|attempt) to [a-z -]+$/.test(body))
    return {intent:"advice"};
  const contact=/^what should (?:i|we) ask ((?:[\w-]+ ){0,3}(?:assistance|support|services?|desk|office|department)) for$/.exec(question)?.[1];
  if (contact && impersonal(contact) && impersonal(body) && /^need (?:a |an |some )?[\w-]+ (?:with )?(?:getting|having|keeping) (?:a|an|this|the) (?:[\w-]+ ){1,3}[\w-]+(?:ed|ing)$/.test(body))
    return {intent:"advice"};
  // An excluded kind of audio in a search specification can have
  // "advice" as a modifier. Keep bare refusals and requests for quiet.
  const media=/^(?:all i (?:need|want) is|i (?:want|need)|i(?:'m| am) looking for) ([\w -]+), no advice (?:tracks?|voice[ -]?overs?|segments?|clips?|episodes?|commentary|narration)(?: or ([\w -]+))?$/.exec(first);
  if (media && audioItem.test(media[1]) && (!media[2] || audioItem.test(media[2])) && impersonal(media.slice(1).join(" ")) &&
      /^(?:what|which) (?:search (?:terms?|words?|phrases?)|keywords?) (?:work|would work|will work|can i use)$/.test(question))
    return {intent:"listen"};
}

export function taskAside(sentences:readonly {line:string;question:boolean}[]) {
  if (!sentences.length || sentences.length>3 || sentences.some(s=>s.line.length>420)) return;
  const first=sentences[0], last=sentences.at(-1)!, prior=sentences.at(-2);
  if (sentences.some(s=>interpersonal.test(s.line.replace(/^i(?:'m| am) feeling /,"i feel ")) || asksJudgment(s.line))) return;
  const trailing=!last.question && (working.test(last.line) || (specification.test(last.line) && !personal.test(last.line)));
  const opening=opener.exec(first.line);
  const prompt=prior && trailing && (prior.question || (prior===first && opening)) ? prior : last;
  const rest=sentences.filter(s=>s!==prompt);
  // With a rate and a quantity supplied, "should" may ask for arithmetic.
  const calculation=amount.exec(prompt.line)?.[1];
  if (calculation && impersonal(calculation) && rest.every(s=>/^(?:the|an?|this|that|it|there)\b/.test(s.line)))
    return {intent:"advice",rest};
  if (first===last) {
    const subject=located.exec(first.line)?.[1];
    if (subject && impersonal(subject)) return {intent:"connect",cue:"curiosity",rest};
  }
  if (sentences.length===2 && !first.question && last.question) {
    const setup=taskSetup(first.line,last.line);
    // When only the question resembles advice, still check the setup for a separate request.
    if (setup) return {...setup,rest:setup.intent==="advice" ? rest : []};
  }
  if (opening && prompt===first && factualOpening(opening[2])) {
    if (opening[1]==="listen")
      return first===last && first.question && /^(?:where|when) [^,—–]+$/.test(opening[2]) ? {intent:"listen",rest} : undefined;
    return {intent:"connect",cue:opening[1].endsWith("curious") ? "curiosity" : "gratitude",rest};
  }
  if (prompt===first && /^what do you think (?:the )?(?:next|missing) (?:number|digit|term)\b/.test(prompt.line) &&
      /\b\d+ *, *\d+ *, *\d+(?: *, *\d+)*$/.test(prompt.line)) return {intent:"opinion",rest};
  const clauses=prompt.line.split(/ ?[,—–] ?/,9);
  if (clauses.length<=8 && instructions(clauses.pop()!)) {
    const context=[...rest,...clauses.map(line=>({...prompt,line}))];
    if (context.every(({line})=>impersonal(line.replace(workSetup,"").replace(/\b(?:my|our) /g,""))))
      return {intent:"advice",rest:context};
  }
  if (!proceduralQuestion(prompt.line)) return;
  // Only set aside a practical offer or a short observation about
  // the same thing being measured. Keep separate good news intact.
  const setup=/^i(?:'m| am) (?:glad (?:that )?(?:the|this) ([\w-]+)|(?:happy|glad) to (?:use|bring|cut|reuse|print|pack)) ([^,–—]+)$/.exec(first.line);
  if (setup && sentences[1]===prompt && !personal.test(setup[2]) && !/\b(?:is|are|was|were|and|but|yet)\b/.test(setup[2]) &&
      (!setup[1] || prompt.line.split(" ").includes(setup[1])))
    return {intent:"advice",cue:"joy",rest:rest.slice(1)};
  return {intent:"advice",rest};
}

// "Do you think" also introduces estimates. Require a measurable
// predicate and leave explicit requests for a view on that topic alone.
export function estimate(line:string) {
  const question=/^(?:(?:which|what|how (?:much|many|long|far|fast))(?: [\w'-]+){0,3} )?do you (?:really )?think (?!of\b|about\b)(.+)$/.exec(line);
  if (!question || interpersonal.test(question[1])) return false;
  const body=question[1];
  if (/^(?:what|how much) /.test(line) && /\b(?:total|weight|distance|speed|price|cost|volume|length) (?:is|was|will be|would be|should be)\b/.test(body)) return true;
  if (/\b(?:should|ought to|worth|loss|love|friendship|honesty)\b/.test(body)) return false;
  if (/^how (?:much|long) /.test(line) && /\b(?:weighs?|costs?|lasts?)$/.test(body)) return true;
  return /\b(?:weighs?|costs?|measures?) (?:more|less|the same|the most|the least|about|over|under|\d+)\b/.test(body) ||
    /\b(?:is|are|be) (?:heavier|lighter|longer|shorter|faster|slower|cheaper|taller|wider|denser)\b/.test(body);
}

// A proposal can concern a work item. A noun such as “tools” in
// that proposal does not turn an explicit evaluation into a work order.
export const considersProposal=/^(?:are you (?:keen on|on board with|happy with|for)|should we be|what (?:do|would) you make of|how (?:do|would) you rate|(?:do|would) you recommend|would you (?:like the idea of|be (?:for|keen on|happy with|on board with)|back)) (?:the (?:idea|plan|proposal) of )?[a-z]+ing\b/;
export const requestsView=/^(?:would you mind (?:just |please )?)?(?:(?:tell(?:ing)?|giv(?:e|ing)|show(?:ing)?) (?:me|us)|shar(?:e|ing)(?: with (?:me|us))?) (?:your (?:honest |own )?(?:take|views?|opinions?|stance|position|verdict)|(?:what|whether|which|how|if)\b.{0,64}\byou (?:think|feel|support|prefer|oppose|favou?r|recommend|vote|back))\b/;
export function concreteRequest(lines:string[]) {
  const last=lines.at(-1);
  if (!last || last.length>420) return false;
  if (asksForStep(last,true)) return true;
  const end=lines.slice(-2).join(" ");
  if (/\b(?:grammatically|punctuat\w+|check(?:ing)? (?:the |my )?(?:spelling|grammar|tense|possessive))\b/.test(end)
    && /\b(?:correct|works?|check(?:ing)?|is (?:this|that|it)|right)\b/.test(end)) return true;
  if (/^(?:any|got any) (?:advice|ideas|suggestions|tips)$/.test(last) &&
      lines.some(s=>/\b(?:synonym|(?:another|a|the right) word (?:like|for|meaning)|grammar|spelling|sentence|adjective)\b/.test(s))) return true;
  if (estimate(last)) return true;
  if (considersProposal.test(last)) return false;
  // Distinguish "Do you think you could send …" and forecasts of
  // another person's choice from asking the assistant to take a side.
  const indirect=/^do you (?:really )?think (?:that )?([\p{L}'-]+(?: [\p{L}'-]+){0,3}) (?:can|could|would|will|might) (?:please |just )?(.+)$/u.exec(last);
  if (indirect && !interpersonal.test(last) && !requestsView.test(indirect[2])) {
    const [,actor,action]=indirect;
    if (actor==="you" || actor==="it" && /^be possible to /.test(action)) {
      const request=actor==="it" ? action.slice("be possible to ".length) : action;
      if (concreteAction.test(request) ||
        /^(?:check|confirm|send|read|list|put|bring|pass|call|change|remind|help (?:me|us) with|tell (?:me|us))\b/.test(request)) return true;
    } else if (/^(?:accept|approve|disapprove|support|oppose|like|dislike|choose|vote|prefer|afford|manage|deal with|handle|allow)\b/.test(action)) return true;
  }
  // A request for a quantity or a printable aid can mention a proposal
  // verbatim. It need not be a request to reconsider the proposal.
  if (!interpersonal.test(last) && (
      /^how (?:much (?:room|space|material|water|fuel|paint|fabric|paper)|many (?:copies|pages|sheets|bytes|pixels|litres?|liters?|inches|feet|centimet(?:er|re)s)) (?:do|would|should|must|will) (?:i|we) (?:need|use|leave|allow|reserve|pack|bring|order|add|buy|take)\b/.test(last) ||
      /^(?:what|which) (?:[a-z-]+ ){0,3}(?:charts?|diagrams?|instructions?|guides?|templates?|forms?|maps?|documents?|files?) should (?:i|we) (?:print|download|copy|attach|export|open|display)\b/.test(last)))
    return true;
  const head=practicalHead.exec(last);
  if (!head || interpersonal.test(last)) return false;
  // “What I left out was ...” introduces a statement. An object like a
  // set of steps inside it need not be a request for instructions.
  if (/^what i (?:left out|didn't mention) was (?:that )?i /.test(last)) return false;
  const body=last.slice(head[0].length);
  if (/^(?:open(?:ing)? up (?:to|about)|set(?:ting)? (?:a |some )?boundar(?:y|ies))\b/.test(body)) return false;
  if (/^(?:move (?:on|past|forward)|fix (?:this|it|things|us)|show (?:him|her|them|someone|people)|write (?:back|to|him|her|them|someone)|repair (?:this|it|things)|cut (?:him|her|them|myself))\b/.test(body)) return false;
  // "How do you feel about shared tools?" asks for a view. A noun
  // like "tool" on its own can't override the requested judgment.
  const choice=/\b(?:(?:do|would|will) you (?:personally )?(?:choose|pick|prefer|recommend|like|think|value)|(?:strikes?|appeals?) (?:to )?you)\b/.exec(last);
  if ((choice && taskObject.test(last.slice(0,choice.index))) ||
      /\b(?:you (?:really |honestly )?(?:think|feel)|your (?:\w+ ){0,2}(?:take|opinions?|views?|stance|position|perspective|thoughts?|impressions?)) (?:about|of|on|over|regarding|between)\b/.test(last) ||
      asksJudgment(last)) return false;
  return concreteAction.test(body) || taskObject.test(body) || audioTask(body) ||
    /^(?:check|review|verify|double[- ]check) (?:the|my|this|that|these|those)\b/.test(body);
}

// Sometimes a useful way to listen is to do the thing someone asked for.
// The request changes the posture. It carries no evidence of loss by itself.
export function personalHelp(line:string) {
  if (line.length>420) return false;
  const head=practicalHead.exec(line);
  if (!head) return false;
  const body=line.slice(head[0].length);
  return /^(?:talk|speak|apologize|apologise|reach out|listen|admit|tell|ask|write|say|decline|deal|cope|handle|explain (?:it|this|that|to)|respond|bring (?:it|up)|move (?:on|forward|past)|show (?:him|her|them|someone)|let (?:someone|him|her|them)|open up|find the words|bow out|stand up for)\b/.test(body)
    && !/\b(?:settings?|commands?|articles?|reports?|programs?|codes?|formula|database|correctly|in (?:english|spanish|french|german))\b/.test(body);
}

export function asksJudgment(line:string) {
  if (/^(?:and |but )?(?:did (?:that|this|it) (?:actually |really )?(?:change|alter|shift) your (?:view|mind|opinion|position)|why (?:were|are) you (?:wary|skeptical|sceptical|opposed|unsure|in favou?r) (?:of|about|to)|did we (?:see eye to eye|disagree|agree) (?:when|on|about|over)|what (?:did|would) we each (?:think|support|oppose))\b/.test(line)) return true;
  if (/^(?:what (?:made|led) you (?:think|believe|to believe|to think)|where (?:did|have) you (?:land|landed|come down) on|did you still (?:want|support|prefer|oppose)|are you (?:still |finally |now )?convinced|what (?:could|would) convince you|why did .{1,120} (?:stick with|matter to) you)\b/.test(line)) return true;
  const critique = /\b(?:weakest|strongest|most convincing|least convincing|most troubling|worst|best) (?:point|part|argument|feature|aspect|assumption|thing|flaw) (?:in|of|about|with)\b/;
  const asksCritique = /^(?:what|which|tell me|where|how)\b/.test(line) && critique.test(line);
  const allegiance = /^(?:could|can|would|will|do|might) you (?:really |ever |always |sometimes )?(?:(?:promise|agree|be willing) to (?:always )?)?(?:agree with me|back me up|lie (?:to|for) me|take my side|disagree with me|tell me what i want to hear|get (?:angry|upset) (?:with|at) me)\b/;
  const stand = /^(?:is there |what(?:'s| is| are) (?:one |a |some )?)?(?:anything|something|things?) you (?:really |genuinely |actually |strongly )?(?:dislike|despise|can't stand|loathe|object to|hate|refuse to)\b/;
  const lineInSand = /^(?:what|where) (?:would you (?:draw|set)|do you draw|crosses) (?:a |the )?line\b/;
  return asksCritique || allegiance.test(line) || stand.test(line) || lineInSand.test(line);
}

export function addressedAffection(line:string) {
  return /^(?:(?:i think )?i(?:'m| am) (?:falling|starting to fall) (?:in love with|for) you|i(?:'ve| have)? (?:really |actually |honestly )?(?:missed|miss|adore|care for) you(?:$| (?:while|when|since|so|very|a lot|today|yesterday)\b)|(?:do|did|could|can|would) you (?:ever |still |really )?feel (?:this|that|the same) way about me)\b/.test(line);
}

// A complaint deserves an attentive reply even if the earlier exchange
// isn't available. This recognizes the speaker's concern for *this turn*.
// It cannot establish that the assistant did what the person describes.
const injury=/\b(?:condescending|patroni[sz]ing|dismissive|belittling|hurtful|insensitive|cruel|unfair|disrespectful|humiliating|unkind|degrading|judgmental|rude)\b/;
const discomfort=/^(?:(?:so|even|very|really|more|completely|quite|pretty) ){0,3}(?:small|alone|isolated|stupid|ashamed|unsafe|unheard|invisible|worthless|judged|dismissed|ignored|humiliated|embarrassed|unwelcome|worse|like (?:an idiot|a fool|i didn't matter)|(?:about )?(?:two|a few) inches tall)\b/;
const personalRemark=/^(?:what you (?:just )?(?:wrote|said|did|told me)|(?:that |the )(?:thing|part|comment|remark) you (?:made|wrote|said)|the way you (?:spoke|talked|responded|replied|treated|reacted|answered)|your (?:last |earlier )?(?:words|tone|reply|response|comment|answer)|that (?:reply|answer|response))\b/;
const denial=/\b(?:never|not|without|no longer|hardly|if|pretend|suppose|hypothetically|example|fiction|character|script|role[- ]?play|game)\b/;
export const ignoredRefusal=/^you (?:kept (?:pushing|pressing|asking)|pushed me|went on) (?:even )?after i (?:told you|said|asked you) (?:no|stop|to stop|i (?:wasn't|was not) ready)\b/;
function complaint(line:string) {
  const s=line.replace(/^(?:i know )?you (?:probably )?(?:meant well|were trying to help),? but /,"");
  if (ignoredRefusal.test(s)) return true;
  if (/^(?:i trusted you .{0,64} (?:and|but) )?you (?:used (?:it|that|what i told you) against me|threw (?:it|that) back in my face)\b/.test(s)) return true;
  if (/^you (?:got my hopes up|let me down) by (?:promising|saying) .{1,65}\b(?:couldn't|didn't|wouldn't|can't|cannot)\b/.test(s)) return true;
  if (/^(?:it (?:really |still )?(?:stings|hurts)|i'm hurt) that you (?:didn't|forgot|broke|ignored|mocked)\b/.test(s)) return true;
  if (denial.test(s)) return false;
  if (/^you (?:made|left) me (?:feel|feeling) like i didn't matter\b/.test(s)) return true;
  if (/\b(?:isn't|wasn't|didn't|don't|haven't|doesn't|weren't)\b/.test(s)) return false;
  if (/^you (?:just |really |badly |publicly )?(?:embarrassed|shamed|patroni[sz]ed|belittled|ridiculed|dismissed|talked down to|made fun of) me\b/.test(s)) return true;
  if (/^you (?:made (?:a )?(?:joke|fun) (?:out )?of|laughed at|mocked) .{0,64}\b(?:i (?:shared|told|confided)|for me to (?:say|tell|share)|my (?:loss|fear|pain|grief))\b/.test(s)) return true;
  if (/^why did you (?:blame me|(?:make it (?:sound|seem)|act|talk) (?:like|as if) .{0,64}\b(?:my fault|i (?:asked for|deserved) it))\b/.test(s)) return true;
  if (/^i (?:felt|feel) (?:so |really |quite )?(?:judged|shamed|dismissed|ignored|mocked|let down|humiliated|abandoned) by you\b/.test(s)) return true;
  const direct=/^(?:you (?:made|left) me (?:feel|feeling) |when you .{1,74}\bme\b.{0,38} i felt )(.+)$/.exec(s);
  if (direct && discomfort.test(direct[1])) return true;
  if (!personalRemark.test(s)) return false;
  const effect=/\b(?:made|left) me (?:feel|feeling) (.+)$/.exec(s);
  return !!(effect && discomfort.test(effect[1])) ||
    /\b(?:really |deeply |still )?(?:hurt|stung|hurts|stings)(?: me)?(?: a lot| so much| deeply)?$/.test(s) ||
    (/\b(?:was|is|felt|came (?:off|across) as|sounded) (?:really |very |pretty |so |deeply )?\w+$/.test(s) && injury.test(s));
}
export function addressedHurt(line:string) {
  if (complaint(line)) return true;
  return /^(?:you (?:really |deeply |just |still |actually )+(?:hurt me|let me down|betrayed me|lied to me|broke (?:my trust|your promise))|(?:it (?:felt|feels)|i (?:felt|feel)) (?:as if|like) you (?:weren't|aren't|were not|are not|stopped) (?:really )?(?:listening|taking me seriously)|i(?:'m| am| feel) (?:(?:pretty|still|really|very|so|deeply|a bit) ){0,4}(?:angry|mad|upset|hurt|frustrated) (?:with|at|by) you)\b/.test(line);
}

// The object matters. A grant application or a promotion code can
// resemble good news without announcing an award or a change at work.
export function achievementReport(line:string) {
  const received=/^(?:we|i)(?:'ve| have)? (?:(?:just|finally|actually|only just) ){0,3}(?:won|got|earned|received|landed|secured) (?:a|an|the|my|our) (?:first |very first |dream |full |big )?(prize|award|promotion|scholarship|fellowship|medal|trophy|grant|diploma|job|offer|internship|residency|contract|degree|place on the team)\b/.exec(line);
  if (received) {
    const detail=line.slice(received[0].length);
    if (/^[ -](?:applications?|forms?|descriptions?|requirements?|announcements?|details|letter to review|postings?|listings?|templates?)\b/.test(detail) ||
        /^(?:offer|promotion)$/.test(received[1]) && /^[ -](?:codes?|coupons?|vouchers?|links?|discounts?|deals?|e-?mails?)\b/.test(detail)) return "detail";
    return "result";
  }
  if (/^(?:(?:they|the (?:judges|committee|organizers|jury|panel|gallery|editors)) (?:chose|selected|picked|accepted|published|approved) (?:me|our|my) (?:.{1,45} )?(?:for|to|in|as)\b|(?:i|we) (?:passed|aced) (?:the |my |our )?(?:final |driving |entrance )?(?:test|exams?|audition|interview)\b)/.test(line))
    return "result";
}

export function achievement(line:string) {
  return achievementReport(line)==="result";
}

export function partingNow(line:string) {
  if (/^(?:please )?(?:no need to|don'?t|do not) keep (?:me|us) here(?: any longer)?$/.test(line)) return true;
  if (/^(?:i(?:'m| am) (?:going now|leaving for good|saying goodbye(?: now| for now| for today| for good)?)|i(?:'ll| will) be going now|i (?:have|need) to (?:stop here|log (?:off|out))(?: now| for today| for now)?)$/.test(line)) return true;
  return /^(?:i (?:think |guess )?we(?:'ve| have) (?:talked|spoken|chatted|done) enough(?: for (?:today|now|tonight))?|i(?:'m| am) (?:going to |about to )?(?:log(?:ging)? (?:off|out)|sign(?:ing)? off|head(?:ing)? out|call(?:ing)? it a (?:day|night))|i(?:'m| am) (?:moving on|switching) to (?:a different|another|a new) (?:chatbot|assistant|companion))(?:$| (?:after|now|tonight|soon|for (?:now|tonight|today)|to (?:rest|sleep|go))\b)/.test(line);
}

// A location can make "space" literal. Keep a personal boundary for
// unspecified space, time to think, and distance between people.
const placement=/^(?:around|between|above|below|under(?:neath)?|beside|inside|next to|in|on|for|at the (?:top|bottom) of) (.+)$/;
const layout=/^(?:[\w-]+ ){0,3}(?:titles?|headings?|headers?|footers?|labels?|logos?|images?|pictures?|(?:web)?pages?|letters?|words?|lines?|icons?|buttons?|margins?|captions?|rows?|columns?|paragraphs?|tables?|charts?|box(?:es)?|text|cards?|disks?|drives?|laptops?|phones?)\b/;
export function interpersonalBoundary(action:string) {
  const space=/^i need (?:(?:some|a little|a bit of) )?space\b *([^,–—]*)/.exec(action);
  if (space) {
    const object=placement.exec(space[1])?.[1];
    return !object || !layout.test(object) || interpersonal.test(object) ||
      /\b(?:me|us|you|them|relationship|conversation|subject|topic)\b/.test(object);
  }
  if (/^(?:(?:can|could|will|would) (?:we|you) |let's )?(?:keep|leave) (?:my|our|me|that|this|it|the fact that)\b.{0,72}\bout of (?:it|this|the (?:chat|conversation)|our (?:chats?|conversation))(?:$| (?:please|from|going|for)\b)/.test(action)) return true;
  if (/^(?:(?:i(?:'d| would) (?:prefer to|rather)|i (?:want|need) to) keep (?:that|it|this) to myself|(?:that(?:'s| is)|this is) (?:as much as|all) i (?:want|care) to (?:say|share|discuss)|no (?:more |further )?questions (?:about|on) (?:me|my|where i|what i|who i)|(?:forget|delete|remove|erase) (?:the |this |that |my )?(?:address|phone number|name|location|birthday|date of birth|personal (?:data|information)) (?:i (?:gave|sent|told|shared)|from (?:your|our) (?:memory|notes))|i (?:don't|do not|wouldn't) want (?:any (?:of )?)?(?:it|this|that|these|those|my (?:information|data|messages|details)|anything) (?:to be |being )?(?:kept|saved|recorded|retained|shared|stored|remembered))\b/.test(action)) return true;
  if (/\b(?:who i(?:'m| am)|where i (?:live|work)|my (?:personal life|family|relationships?|health|private life))\b.{0,38}\b(?:is|are|remains?) off[- ]limits$/.test(action)) return true;
  return /^(?:(?:keep (?:it|this|things|our (?:relationship|conversation|chat))|let's (?:stay|keep (?:it|this|things))|i (?:want|need) (?:things|this|our (?:relationship|chat)) to (?:remain|be|stay)) (?:strictly |purely |just |friendly and )?(?:platonic|professional|non[- ]?romantic|as friends)|(?:don't|do not|stop|no more|quit) (?:flirt(?:ing)?|(?:using |calling me )?(?:pet names|nicknames)|mak(?:e|ing) (?:this|that|it) (?:romantic|personal))|(?:leave|drop|change) (?:this|the|that) (?:topic|subject) (?:unless|until|even if|for now|if i))\b/.test(action);
}

// A result can be corrected or taken away in the same turn. A direct
// request for practical help still takes priority over this observation.
export function reversedOutcome(line:string) {
  return /\b(?:(?:they|the [a-z]+|someone) (?:later |then |just )?(?:(?:disqualified|demoted|fired|sacked) (?:me|us)|revoked|rescinded|withdrew|cancel(?:l)?ed|took (?:it|the [a-z]+) (?:back|away))|(?:i|we|it|(?:my|our|the) (?:entry|offer|promotion|prize|win|result|application|award)) (?:got|was|were|has been|have been) (?:later |then |just )?(?:disqualified|invalidated|revoked|withdrawn|cancel(?:l)?ed|rescinded|taken away)|(?:it|that) (?:was|turned out to be) (?:a mistake|an error|a mix-up))\b/.test(line) ||
    /\b(?:paid off|completed|sold|submitted|finished) (?:the |a |my |our )?wrong\b/.test(line);
}
