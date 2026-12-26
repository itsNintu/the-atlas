import { mealPlan, mealPlanning, mealReport, menuScopes } from "./companion-support-meals.ts";
import { completedAction } from "./companion-actions.ts";
import { directSentences, withoutAgentAddress } from "./companion-cues.ts";
import { earlierEvent } from "./companion-support-setbacks.ts";
import type {Condition, SupportRule} from "./companion-support-scope.ts";

// These conditions refer to the owner's current circumstances. An old
// mention, a similar word in another task or someone else's situation
// cannot supply them. The client receives only the chosen style.
const reported=/^i tell you (?:that )?(?=i(?:'m|'ve| am| feel| have) )/;
const onBreak=/^i(?:'m| am) on (?:my |a )?((?:(?:lunch|coffee|tea|dinner|work) )?break)$/;
const homesick=/^i(?:'m| am| feel| get| start feeling) (?:feeling )?homesick$/;

// These requests concern the length or wording of an answer. Only a
// first-person report can put the owner under time pressure or in a venue.
// A trip there, a job there or a location from history is insufficient.
const hurry=/^i(?:'m| am) (?:in (?:a |a bit of a )(?:hurry|rush)|pressed for time|short on time)$/;
const venue=/^i(?:'m| am) (?:at|in) the ((?:[\p{L}-]+ ){0,2}(?:library|office|station|airport|market|shop|store|supermarket|museum|café|cafe|gym|clinic|hospital|bank|theat(?:er|re)))$/u;
function availability(line:string):Condition|undefined {
  if (hurry.test(line)) return {trigger:"availability",topic:"hurry"};
  const name=venue.exec(line)?.[1];
  if (name && name.length<=48 && !/\b(?:my|your|our|their|her|his|an?|the|other|old|same|next|last|not|no|if|at|by|on|in|near|for|and|or|to|from|before|after|with|outside|behind|of)\b/.test(name))
    return {trigger:"availability",topic:name};
}

// "While I'm at the shop" could govern this visit alone. A second
// direct request can explicitly apply the same length to every visit.
export function recurringVisit(lines:string[]) {
  if (lines.length!==2) return;
  const limit=/^while (i(?:'m| am) .+?), ((?:one or two|two) (?:short )?sentences(?: from you)? (?:is|are) (?:plenty|enough|all i (?:need|want)))$/.exec(lines[0]);
  const visits=/^(?:please )?keep (?:it|your (?:answers|replies|responses)) that short (?:on (?:every|each) (shopping trip|visit|trip) there|(?:each|every) time i(?:'m| am) there)$/.exec(lines[1]);
  if (!limit || !visits) return;
  const site=availability(limit[1])?.topic;
  if (!site || site==="hurry" || visits[1]==="shopping trip" && !/(?:market|store|shop)$/.test(site)) return;
  return ["whenever "+limit[1]+", "+limit[2]];
}

function currentAvailability(line:string) {
  // "I'm at the station tonight" can be a plan for later.
  const present=line.replace(/ (?:right now|now|again)$/,"").replace(/^(i(?:'m| am)) still /,"$1 ");
  const [location,detail,extra]=present.split(/ (?:trying to |looking for )/);
  const scope=availability(location);
  if (!scope || detail===undefined) return scope;
  if (scope.topic==="hurry" || extra!==undefined || !/^(?:[\p{L}-]+ ){0,11}[\p{L}-]+$/u.test(detail) ||
      /\b(?:i|you|we|they|not|no|but|instead|actually|if|when|please|reply|replies|answer|answers|advice|suggest|said|say|leave|left|tomorrow|tonight|later)\b/.test(detail)) return;
  return scope;
}

function timeDetail(line:string) {
  return /^(?:my|the) (?:[\p{L}-]+ ){1,3}(?:leaves|departs|starts|arrives|begins|ends|closes) in (?:a few|[a-z-]+|[1-9]\d?) (?:minutes?|seconds?)(?: and (?:i still (?:need|have) to|my [\p{L}-]+(?:'s| is) still) (?:[\p{L}-]+ ){0,4}[\p{L}-]+)?$/u.test(line) &&
    !/\b(?:no|zero|not|you|reply|ask|tell|say|want|prefer|advice|answers?)\b/.test(line);
}

// A fear about performing an activity is narrower than the subject.
// Teaching and attending the same class call for separate responses.
const falter=/^i(?:'m| am) (?:really |just )?(?:getting cold feet|losing my nerve)$/;
const namedEvent=/^(?:race|interview|meeting|recital|exam|test|audition|rehearsal|performance|concert|match|game|presentation|speech|competition|tournament)$/;
const performance=/^(teaching|taking|leading|giving|running|attending|playing in|competing in) (?:a|an|my|the) (class|course|lesson|workshop|meeting|talk|speech|presentation|race|match|competition|tournament)$/;
function hesitation(value:string,current=false):Condition|undefined {
  const feeling=/^(.+?) (about|before) (.+)$/.exec(value);
  if (!feeling || !falter.test(feeling[1])) return;
  const [, ,link,task]=feeling;
  const subject=task.replace(/^(?:the|an?|my) /,"");
  if (link==="before" && namedEvent.test(subject)) return {trigger:"hesitation",topic:"before "+subject};
  if (link!=="about") return;
  const work=performance.exec(task);
  if (work) return {trigger:"hesitation",topic:work[1]+" "+work[2]};
  if (!current) return;
  const qualified=/^([a-z ]{3,14}) (?:my|the|a|an) ((?:[a-z-]+ ){1,3})([a-z]+)$/.exec(task);
  if (qualified && !/\b(?:not|or|before|after|for|during|of|at|and|in|from|their|his|her|your|instead|other|with|on|about|like|another)\b/.test(qualified[2])) {
    const match=performance.exec(qualified[1]+" a "+qualified[3]);
    if (match) return {trigger:"hesitation",topic:match[1]+" "+match[2]};
  }
}

// A short worry question can accompany an actual admission of nerves.
// Check the rest of the message as direct speech. Other hypotheticals
// and requests for a plan must still go through the ordinary reader.
export function withoutWorryQuestion(raw:string,rule:SupportRule) {
  if (rule.trigger!=="hesitation" || rule.style!=="encourage") return raw;
  return raw.replace(/([.!]) what if i (?:freeze|panic|mess up|fail|forget (?:something|everything|my lines|my words)|make a mistake|lose my place|go blank|let (?:them|everyone) down)\?$/,"$1");
}

export function situationCondition(value:string):Condition|undefined {
  const words=value.replace(reported,"");
  const pause=onBreak.exec(words)?.[1];
  if (pause) return {trigger:"break",topic:pause};
  if (homesick.test(words)) return {trigger:"homesick"};
  const greeting=/^you greet me (?:at|during) (?:our|my|the) (morning|afternoon|evening) check[- ]?ins?$/.exec(value);
  if (greeting) return {trigger:"greeting",topic:greeting[1]};
  return availability(words) ?? hesitation(words) ?? mealPlanning(words,true);
}

// A single word before a comma could be a listener's name. Require
// the full greeting and the check-in in the same opening.
const hello=/^good (morning|afternoon|evening),? (?:i(?:'m| am) here for (?:my|our|the) (?:usual |regular )?check[- ]?in|time for (?:our|the) (?:usual |regular )?check[- ]?in)$/;
const ownComplaint=/^(?:here i (?:go|am) |i(?:'m| am) (?:just |still )?)(?:venting|ranting|complaining|grumbling) about (.+?)(?: again)?$/;

// The mistake and the occasion belong to one clause. A venue in a
// later sentence cannot change where it happened.
function mistakeScope(where?:string):Condition|undefined {
  if (!where) return {trigger:"mistake"};
  const place=/^at (work|school|home)$/.exec(where)?.[1];
  const event=/^(?:at|during|in) (?:(?:an?|the|my) )?([a-z]+)$/.exec(where)?.[1];
  if (place) return {trigger:"mistake",topic:place};
  if (event && namedEvent.test(event)) return {trigger:"mistake",topic:event};
}

// Keep the owner explicit. An unknown account must not fall through
// to an unqualified discussion topic or a request about any mistake.
const account=/^i (?:tell you about|mention|talk about|bring up|discuss) (?:a|the) mistake\b/;
export function mistakeCondition(value:string):Condition|null|undefined {
  if (account.test(value)) {
    const owner=/^ i(?:'ve| have)? made(?: (.+))?$/.exec(value.replace(account,""));
    return owner ? mistakeScope(owner[1]) ?? null : null;
  }
  if (/^i fail(?:ed)?$/.test(value)) return {trigger:"mistake"};
  const request=/^i(?: tell you (?:that )?i)?(?:(?:'ve| have)? (?:made a mistake|messed up|got something wrong)| (?:make a mistake|mess up|get something wrong))(?: (.+))?$/.exec(value);
  if (request) return mistakeScope(request[1]) ?? null;
}

// Earlier workers retained the literal subject of a reported mistake
// after dropping its article. Only subjects up to six words could fit.
export function* earlierMistakeTopics(topic?:string) {
  for (const owner of ["mistake i made","mistake i've made","mistake i have made"]) {
    if (!topic) yield owner;
    else if (!namedEvent.test(topic)) yield owner+" at "+topic;
    else for (const link of [" at "," during "," in "]) for (const article of ["","a ","an ","the ","my "]) {
      if (!article || !owner.includes(" have ")) yield owner+link+article+topic;
    }
  }
}

const personalError=/^i(?:'ve| have)? (?:just |really )?(?:made a mistake|messed up|got something wrong)(?: ((?:at|during) (?:(?:an?|the|my) )?[a-z]+))?(?: (and|by|when|with|on|in) (.+))?$/;
const implicitError=/^i(?:'ve| have)? (?:just |really )?(?:(?:forgot to|mixed up|(?:put|used|wrote|sent|entered|gave|gave them|took|chose) (?:a |the )?wrong) [\p{L}\p{N} -]{1,64}|got [\p{L}\p{N} -]{1,32} wrong)$/u;
// Require the person's action or reaction. An unrestricted clause here
// could change the occasion, time, speaker or request.
function mistakeDetail(line:string,link?:string) {
  if (link==="and" && !line.startsWith("i ")) line="i "+line;
  if (/^i(?:'m| am| feel) (?:so |pretty |really )?(?:embarrassed|awful|ashamed|terrible|upset|sorry|stupid)$/.test(line)) return true;
  if (/\b(?:asked|said|told|wanted|realized|realised|meant|assumed|thought|claimed|imagined|declined|denied|quoted|rehearsed|pretended|corrected|if|when|then|and|but|or|not|never|advice|please|you|your|earlier|later|once|last|old)\b/.test(line)) return false;
  if (resolvedProblem(line) || /\b(?:acted out|practi[cs]ed|recited|repeated) (?:the|a|this|that|my) (?:line|scene|part|role)\b/.test(line)) return false;
  if (link==="by") return /^[a-z]{2,16}ing [\p{L}\p{N} -]{2,100}$/u.test(line);
  if (link==="in")
    return /^(?:the|my|a) (?:[a-z-]+ )?(?:class|lab|meeting|order|schedule|report|project|paperwork|assignment|homework|kitchen|garage|garden)$/.test(line);
  if (link==="with" || link==="on")
    return /^(?:the|my|an?) (?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(line) &&
      !/\b(?:i|is|was|they|she|he|who|that|at|during|with|for|from|of|on|in|to|before|after)\b/.test(line);
  const verb=/^i ([a-z]{2,18}) [\p{L}\p{N} -]{2,100}$/u.exec(line)?.[1];
  return !!verb && verb!=="needed" && (completedAction(verb) || /^(?:put|got|forgot)$/.test(verb));
}
// Use the same topic for a current report and for the veto that can
// outlive its original preference. Keep all dates outside this small set.
export function currentTopic(line:string) {
  // "All over again" describes recurrence. Consume it before splitting
  // a subject at "over", including when a time follows the phrase.
  return line.replace(/ (?:today|tonight|(?:right )?now|this (?:morning|afternoon|evening))$/,"")
    .replace(/ (?:all over |once )?again$/,"");
}
const correction=/\b(?:actually|it was (?:only|just) (?:an example|a joke)|my mistake|i was wrong|i meant|didn't happen|wasn't (?:me|a mistake|my (?:mistake|fault))|was a misunderstanding)\b/;
export function resolvedProblem(line:string) {
  return /\b(?:(?:i|we)(?:'ve| have)? (?:now |already |just |finally )?(?:finished|fixed|resolved|completed|sorted|solved)|i(?:'m| am| feel) (?:all |much )?(?:fine|better|okay|ok) now|(?:it|that)(?:'s| is) (?:over|done|resolved|fine|fixed|solved)(?: now)?)\b/.test(line);
}
function mistakeReport(value:string,raw=value):Condition|undefined {
  // The same setting can follow an action ("I used the wrong card at
  // work") or a direct admission. A narrower refusal must cover both.
  const end=/ ((?:at|during|in) (?:(?:an?|the|my) )?[a-z]+)$/.exec(value);
  const setting=end && mistakeScope(end[1]);
  const line=setting ? value.slice(0,end!.index) : value;
  const error=personalError.exec(line);
  if (!error && (!implicitError.test(line) ||
      /\b(?:if|when|then|but|and|or|not|never|you|your|please|earlier|later|once|last|old|as|before|after|at|during|in)\b/.test(line))) return;
  if (earlierEvent.test(raw) || correction.test(raw) || resolvedProblem(raw) ||
      error && (error[1] && setting || error[2] && !mistakeDetail(error[3],error[2]))) return;
  return setting ?? mistakeScope(error?.[1]);
}
export function currentMistake(lines:string[],raw:string,agent?:string) {
  if (!lines.length || lines.length>2 || raw.includes("?")) return;
  const report=mistakeReport(currentTopic(withoutAgentAddress(lines[0],agent)),raw);
  if (!report || lines.length===1) return report;
  // The owner can add a short consequence or retract the whole account.
  const speech=[...directSentences(raw,false,false,true,agent,"experience")];
  if (speech.length===2 && !speech.some(s=>s.detached) && mistakeDetail(lines[1])) return report;
}
export function currentSituation(line:string):Condition|undefined {
  const time=hello.exec(line)?.[1];
  if (time) return {trigger:"greeting",topic:time};
  const now=currentTopic(line).replace(/^(i(?:'m| am| feel)) (?:still|really|so|very|a little|quite) /,"$1 ");
  const error=mistakeReport(now,line);
  if (error) return error;
  if (homesick.test(now) && !/^i (?:get|start) /.test(now)) return {trigger:"homesick"};
  const pause=onBreak.exec(now)?.[1];
  if (pause) return {trigger:"break",topic:pause};
  const present=currentAvailability(line);
  if (present) return present;
  const meal=mealPlanning(now);
  if (meal) return meal;
  const nerves=hesitation(now.replace(/ (?:tomorrow|this (?:morning|afternoon|evening)|next week)$/,""),true);
  if (nerves) return nerves;
  const countdown=/^(?:the|my) ([a-z]+) (?:starts|begins|is) in (?:a few|[a-z-]+|[1-9]\d?) (?:minutes?|hours?) and (.+)$/.exec(now);
  if (countdown && namedEvent.test(countdown[1]) && falter.test(countdown[2]))
    return {trigger:"hesitation",topic:"before "+countdown[1]};
}

// A direct report can precede a new question. Keep a time limit
// separate from a request concerning the subject of that question.
export function situationMatch(rule:SupportRule,lines:string[],raw:string,agent?:string,definition=false) {
  const {trigger,topic}=rule;
  if (trigger==="availability") {
    if (lines.length>2 || /^[^.!;]*\?/.test(raw) || correction.test(raw) ||
        /\b(?:take your time|no rush|plenty of time|in detail|tell me everything|long (?:answer|reply|version))\b/.test(raw)) return false;
    const first=currentAvailability(withoutAgentAddress(lines[0],agent));
    if (!first || first.topic!==topic) return false;
    return lines.length===1 || definition || topic==="hurry" && !raw.includes("?") && timeDetail(lines[1]);
  }
  if (trigger==="stuck" && topic && mealPlan.test(topic)) {
    if (lines.length>2 || raw.includes("?")) return false;
    const current=mealReport(currentTopic(withoutAgentAddress(lines[0],agent)),lines[1]);
    return !!current && (current===topic || [...menuScopes(current)].includes(topic));
  }
  if (trigger!=="break" && trigger!=="homesick" && trigger!=="greeting" && trigger!=="hesitation") return;
  if (/^[^.!?;]*\?|\b(?:no longer|actually|was joking|just kidding|only joking|scratch that|never mind|wasn't me|just an example|was a joke)\b/.test(raw)) return false;
  const current=currentSituation(lines[0]);
  if (!current || current.trigger!==trigger || current.topic!==topic) return false;
  if (trigger==="greeting" || trigger==="hesitation") return lines.length===1;
  if (trigger==="break" && /\b(?:(?:break|it)(?: is|'s| has)? (?:over|ended|finished)|back to work|off (?:my )?break|plenty of time|no rush|take your time|in detail|long version|tell me everything)\b/.test(raw)) return false;
  if (trigger==="homesick" && /\b(?:fine now|feel better|back home|not (?:really )?homesick|homesick for)\b/.test(raw)) return false;
  return !correction.test(raw);
}

// A recurring problem plus a direct negative reaction can be a
// complaint. Repetition alone could just as easily describe success.
const fault=/^(?:ugh, )?my ([\p{L}-]+(?: [\p{L}-]+){0,3}) keeps (?:slipping|breaking|failing|freezing|leaking|jamming|burning|falling (?:apart|off)|(?:going|landing|getting stuck) (?:in|on|under|behind|over) the [\p{L}-]+(?: [\p{L}-]+)?)$/u;
const reaction=/^(?:it|this|that)(?:'s| is) (?:really |so |very |pretty )?(?:annoying|frustrating|irritating|maddening)$/;
export function repeatedComplaint(raw:string) {
  if (!raw.includes(" keeps ") || raw.includes("?")) return;
  const parts=raw.replace(/[.!]+$/,"").split(/[.!]+ /);
  if (parts.length!==2 || !reaction.test(parts[1])) return;
  const topic=fault.exec(parts[0])?.[1];
  if (topic && !/\b(?:and|but|i|they|his|her|their|your|when|or|while|not|please|never)\b/.test(topic)) return topic;
}

export function complaint(line:string) {
  return ownComplaint.exec(line)?.[1];
}

// An exclamation or a reference to noise alone cannot identify what
// the owner is complaining about. Require both the subject and a
// matching difficulty, without a second speaker, correction or task.
const commute=/^ugh, (?:this|my) (commute|journey home|trip home)$/;
const delay=/^(?:all (?:this|that) time waiting|i(?:'ve| have)? (?:waited|been waiting) (?:ages|forever|hours|an hour|half an hour|[1-9]\d? minutes)) for (?:a|the|my) (?:bus|train|tram|ferry)(?: and (?:then )?(?:two|three|four) (?:come|came|arrive|arrived)(?: along)? (?:at once|together))?$/;
const fedUp=/^i(?:'m| am) (?:really |so |still )?(?:fed up|annoyed|angry|frustrated) with (.+)$/;
const resident=/^(neighbou?r|roommate|housemate|flatmate)(?: upstairs| downstairs| next door)?$/;
const noise=/^(?:(?:their|his|her|that) (?:loud )?(?:music|noise|stereo|tv|bass|drumming|shouting) (?:is keeping me (?:up|awake)|(?:is|keeps) (?:waking me up|(?:shaking|rattling) (?:my|the) (?:windows|walls|floor|ceiling|cups|glasses|dishes)(?: on my (?:shelf|table|desk))?))|(?:they keep|(?:he|she) keeps) (?:playing (?:loud music|music (?:so |too )?loudly)|shouting|stomping around))(?: again)?$/;
export function detailedComplaint(raw:string) {
  if (!/^(?:ugh, |i(?:'m| am) |here i )/.test(raw) || raw.includes("?")) return;
  const [subject,detail,extra]=raw.replace(/[.!]+$/,"").split(/[.!]+ /);
  if (!detail || extra!==undefined) return;
  const trip=commute.exec(subject)?.[1];
  if (trip && delay.test(detail)) return trip;
  const target=complaint(subject) ?? fedUp.exec(subject)?.[1];
  if (!target || !/^(?:the|my) /.test(target)) return;
  const person=resident.exec(target.slice(target.indexOf(" ")+1))?.[1];
  if (person && noise.test(detail)) return "noisy "+person;
}

export function broaderComplaint(topic:string) {
  const subject=resident.exec(topic.replace(/^noisy /,""))?.[1];
  if (subject && (topic==="noisy "+subject || topic.startsWith(subject+" "))) return subject;
}

// Only a short account of the problem may follow the direct report.
// Require an observed fault, a reaction, or something the other person
// did. A new instruction, a resolution or reported speech ends the match.
const faultDetail=/^(it|they|(?:the|my|its|their) (?:[\p{L}-]+ ){0,3}[\p{L}-]+) keeps? (?:slipping|leaking|breaking|jamming|freezing|crashing|wilting|drooping|dying|falling (?:apart|off)|coming (?:off|loose|undone)|getting stuck|(?:turning|going) (?:yellow|brown|black|white|red|grey|gray|blue|green))$/u;
const parts:[RegExp,RegExp][]=[
  [/\b(?:garden|gardening|plants?|houseplants?|trees?|flowers?|seed(?:ling)?s?|herbs?|vegetables?|roses?|ferns?)$/,/^(?:leaves|leaf|stems?|roots?|buds?|branches)$/],
  [/\b(?:knitting|crochet|sewing|embroidery|quilting)$/,/^(?:thread|stitches|yarn|seams?|needles?)$/],
  [/\b(?:bike|bicycle|scooter|motorcycle)$/,/^(?:chain|pedals?|brakes?|wheels?|tyres?|tires?|handlebars?)$/],
];
function describesFault(detail:string,topic:string) {
  const subject=faultDetail.exec(detail)?.[1];
  if (!subject) return false;
  if (subject==="it" || subject==="they") return true;
  const name=subject.slice(subject.indexOf(" ")+1);
  return name===topic || !subject.startsWith("my ") && parts.some(([item,part])=>item.test(topic) && part.test(name));
}
const incident=/^((?:that(?:'s| is)|this is) (?:another|two|three|four|five|several|[2-9]) [\p{L}-]+ )?(?:he|she|they)(?:'s|'ve| has| have)? (?:just |already )?(?:missed|broke|changed|lost|forgot|left|took|kept|cancelled|canceled|signed|booked|sent|gave|moved|put|promised|borrowed|shared|sold)(?: ([\p{L}\p{N}' -]{2,100}))?$/u;
export function concernDetail(scope:Condition,raw:string,lines:string[]) {
  if (!lines.length || lines.length>2 || raw.includes("?") || earlierEvent.test(raw) ||
      correction.test(raw) || resolvedProblem(raw)) return false;
  if (lines.length===1) return true;
  const detail=lines[1];
  if (reaction.test(detail) || /^i(?:'m| am| feel) (?:really |so |pretty )?(?:upset|hurt|angry|frustrated|annoyed|disappointed)$/.test(detail)) return true;
  if (scope.trigger==="stuck") return !!scope.topic && describesFault(detail,scope.topic);
  if (scope.trigger==="vent" && (delay.test(detail) || noise.test(detail) ||
      /^i spent (?:all (?:day|morning|night)|hours|ages) (?:putting things right|fixing (?:it|things)|sorting (?:it|things) out|waiting)$/.test(detail))) return true;
  if (/\b(?:you|your|please|instead|or|and|but|when|if|not|never|actually|ignore|listen|help|ask|want|need|advice|suggestions|said|told|asked|quoted|example|story|line|words|task|apology|refund|peace|agreement)\b/.test(detail)) return false;
  const action=incident.exec(detail);
  return !!(action?.[1] || action?.[2]) && (scope.trigger==="vent" || /\b(?:me|my|us|our)\b/.test(detail));
}

export function disputeExplanation(rule:SupportRule,line:string) {
  return rule.trigger==="falling_out" && rule.style==="listen" &&
    /^we (?:usually|often|always) (?:sort|work|talk) (?:it|things) (?:out|through)(?: (?:ourselves|between us|over (?:a coffee|coffee|tea|lunch|dinner)))?$/.test(line);
}

// “A fight with my sister” can be reported as a joint action. Keep
// both parties, the kind of conflict and the direct feeling separate.
const familyDispute=/^(?:fight|argument|disagreement|row) with my (?:older |younger |little |big )?(?:sister|brother|mother|mom|mum|father|dad|son|daughter|wife|husband|partner|cousin|aunt|uncle)$/;
export function conflictTopic(line:string) {
  const joint=/^(my [a-z ]{2,28}) and i (?:just )?had (?:a|an|another) (fight|argument|disagreement|row)(?: (?:about|over) .+)?$/.exec(line);
  const alone=/^i (?:just )?had (?:a|an|another) (fight|argument|disagreement|row) with (my [a-z ]{2,28}?)(?: (?:about|over) .+)?$/.exec(line);
  const topic=joint ? joint[2]+" with "+joint[1] : alone && alone[1]+" with "+alone[2];
  if (topic && familyDispute.test(topic)) return topic;
}

export function familyConflict(topic:string,lines:string[]) {
  if (familyDispute.test(topic)) return lines.some(line=>conflictTopic(line)===topic);
}

export function namedDifficulty(topic:string,lines:string[]) {
  if (!/^(?:stutter|stammer|lisp|tremor|limp|speech impediment|hearing loss)$/.test(topic)) return false;
  return lines.some(line=>{
    const difficulty=/^my ([a-z ]{2,20}?) (?:has been|is|was|got|became) (?:really |much |more |less |very )?(?:noticeable|obvious|pronounced|worse|better|bad|hard to manage)(?: than usual)?(?: (?:when|while|at|during|today|again|lately)\b.*)?$/.exec(line);
    return difficulty?.[1]===topic;
  });
}
