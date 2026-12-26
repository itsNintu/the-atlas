import type {Condition} from "./companion-support-scope.ts";

// A personal setback can be named directly or identify what failed.
// Missing out on a place does not imply a wish for advice or a feeling.
const missed=/^i (?:don't|do not|fail to) (?:make (the team|the cut|the shortlist)|get (the part|the role|the job|the position))$/;
const cancelled=/^(?:a|my) friend cancels on me (?:at the last minute|on short notice)$/;
// Missing a departure differs from talking about a journey or missing
// a person. Keep the kind of transport attached to the completed action.
const departure=/^(?:a|my|the) (train|bus|ferry|flight|tram)$/;
function missedDeparture(what?:string):Condition|undefined {
  const vehicle=what && departure.exec(what)?.[1];
  if (vehicle) return {trigger:"setback",topic:"missed "+vehicle};
}
function waitingForNext(line:string) {
  const wait=/^(?:now )?i(?:(?:'ve got| have(?: got)?) (.+) to (?:kill|wait)| have to wait (?:another )?(.+))$/.exec(line);
  return !!wait && /^(?:an hour|a minute|(?:one|two|three|four|five|ten|fifteen|twenty|thirty|forty|fifty|[1-9]\d?) (?:hours?|minutes?))$/.test(wait[1]??wait[2]);
}
// Keep the kind of match when the speaker names one. An outcome is
// distinct from losing a ticket, a place or a single point in a match.
const matchKind=/^(?:(?:singles|doubles|tennis|badminton|squash|volleyball|soccer|football|cricket|chess|rugby|boxing|wrestling|table tennis) )?match$/;
export function specificMatch(topic:string) {
  return topic!=="match" && matchKind.test(topic);
}

export function* earlierLossTopics(topic:string) {
  if (topic.startsWith("missed ")) {
    // "I miss my bus" used to be a topic about the bus. An older
    // refusal with that ambiguous key can still veto this response.
    const name=topic.slice(7);
    yield name;
    for (const article of ["a","my","the"]) yield "missing "+article+" "+name;
    return;
  }
  if (!matchKind.test(topic)) return;
  for (const article of ["a","my","the"]) yield "losing "+article+" "+topic;
  yield "losing "+topic+"es";
}
export function setbackCondition(phrase:string):Condition|undefined {
  if (/^i (?:(?:tell you about|mention|have|face|hit|experience|talk about) a setback|tell you i(?:'ve| have) had a setback)$/.test(phrase))
    return {trigger:"setback"};
  const loss=/^i (?:lose|tell you (?:that )?i(?:'ve| have)? lost|(?:talk about|mention|bring up|tell you about|discuss) losing) (?:(?:a|the|my) (.+)|(.+)es)$/.exec(phrase);
  const target=loss?.[1]??loss?.[2];
  if (target && matchKind.test(target)) return {trigger:"setback",topic:target};
  const selection=missed.exec(phrase);
  if (selection) return {trigger:"setback",topic:selection[1]??selection[2]};
  if (cancelled.test(phrase)) return {trigger:"setback",topic:"late cancellation by friend"};
  return missedDeparture(/^i (?:miss|tell you (?:that )?i(?:'ve| have)? missed|(?:tell you about|mention|talk about|bring up|discuss) missing) (.+)$/.exec(phrase)?.[1]);
}

// Resolve a single “that” only back to an explicit personal situation.
// A statement about difficulty by itself is never a standing request.
export function setbackRequest(lines:string[]) {
  if (lines.length!==2) return;
  const [intro,follow]=lines;
  const lost=/^i take it (?:pretty |really |very )?hard when (.+)$/.exec(intro)?.[1];
  const response=/^(.+) when(?:ever)? i (?:bring that up|mention that|tell you about that)$/.exec(follow)?.[1];
  if (lost && response && setbackCondition(lost)) return ["when "+lost+", "+response];
  const helpful=/^(?:something|one thing) that helps me when (.+?) is (?:having you|for you to) (.+)$/.exec(intro);
  if (helpful && setbackCondition(helpful[1]) &&
      /^i(?:'d| would) like that to be (?:our|the) (?:usual way of handling it|default|routine)$/.test(follow))
    return ["when "+helpful[1]+", "+helpful[2]];
}

// A specific earlier date in the report or its continuation can make
// a bare past tense report unsuitable for current support.
export const earlierEvent=/\b(?:yesterday|last (?:night|week|month|year|term|summer|winter)|ago|back then|(?:in|of|during|since|back in|that was) (?:19|20)\d\d|when i was|used to|in (?:january|february|march|april|may|june|july|august|september|october|november|december)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|years? earlier)\b/;

// A short, concrete difficulty can follow an owner's disclosure. It
// cannot supply the topic, date or speaker of that disclosure. Keep
// quoted lines, instructions, qualifications and reversals separate.
const extraClause=/\b(?:you|your|he|she|they|him|her|them|his|their|if|not|never|but|unless|please|instead|actually|ignore|forget|say|said|tell|ask|want|need|advice|jokes?|script|character|story|lines?|quote|message|sentence|reply|dialogue|rehearsal|question)\b/;
export function difficultyDetail(line:string) {
  if (line.length>120 || earlierEvent.test(line) || extraClause.test(line) || /\b(?:i|me|and|or|help)\b/.test(line)) return false;
  return /^(?:[\p{L}-]+ ){1,5}(?:was|were|is|are|has been|have been) (?:still )?(?:really |so |such )?(?:a (?:struggle|mess|disaster|nightmare)|chaos|chaotic|hard|difficult|frustrating)$/u.test(line) ||
    /^(?:my|the|our) (?:[\p{L}-]+ ){1,4}(?:quit|failed|jammed|broke(?: down)?|stopped working)(?: (?:during|halfway through|in the middle of) (?:my|the|our) (?:[\p{L}-]+ ){0,3}[\p{L}-]+)?$/u.test(line);
}

// Accept a brief, first-person mishap as the detail of an account.
const mishap=/^(?:forgot|lost|missed|broke|dropped|spilled|got (?:lost|the wrong)|went to the wrong|picked (?:up )?the wrong|was late for) [\p{L} -]{2,76}$/u;
// A disruption can explain the owner's day even when the owner is
// the affected person rather than the grammatical subject. Require a
// concrete effect, with no change of speaker, time or request.
function disruption(line:string) {
  if (line.length>100 || earlierEvent.test(line) || extraClause.test(line) ||
      /\b(?:i|we|and|or|when|then|before|after|last|from|at|in|for|to)\b/.test(line)) return false;
  return /^the (?:power|electricity|internet|wi-?fi|lights?) (?:went|kept going) out$/.test(line) ||
    /^the (?:wind|rain|storm|snow|heat|hail|flood|water) (?:blew (?:everything|things) (?:off|over)|kept blowing (?:everything|things) (?:off|over)|(?:soaked|damaged|ruined|destroyed|flooded|blew away)(?: all)?) my (?:[\p{L}-]+ ){0,2}[\p{L}-]+$/u.test(line);
}
export function dayDetail(line:string) {
  if (difficultyDetail(line) || disruption(line)) return true;
  if (!line.startsWith("i ") || earlierEvent.test(line) || /\b(?:you|your|he|she|they|him|her|them|say|said|told|asked|sorry|meant|actually|want|need|please|not|never|but|instead|before|after|last|when|if|ignore|forget|to ask|to tell)\b/.test(line)) return false;
  const events=line.slice(2).split(" and ");
  return events.length<=2 && events.every(event=>mishap.test(event));
}

// On a named activity, keep the first sentence as the sole subject.
// Allow a concrete failed attempt, excluding instructions or reversals.
export function practiceDetail(line:string) {
  if (line.length>120 || earlierEvent.test(line) || extraClause.test(line)) return false;
  return dayDetail(line) ||
    /^my (?:[\p{L}-]+ ){0,2}(?:hands?|fingers?|feet|foot|arms?|bow|breath|timing|pitch|notes?|strings?|voice) still (?:slips?|bounces?|slides?|skips?|jumps?|goes?|wobbles?) (?:around|all over the place|out of tune|off the (?:keys|strings))$/u.test(line) ||
    /^i (?:still |just )?(?:fell|failed|stumbled|lost my balance|missed a note)(?: once| twice| (?:three|four|five|\d+) times| again)?$/.test(line) ||
    /^i (?:still |just )?(?:can't|cannot|couldn't) (?:get|play|reach|read|hit|hold|keep|do|finish|manage) [\p{L} -]{2,70}$/u.test(line) &&
      !/\b(?:or|and|to|with me|over it|enough|without|stop|quit|giving|trying|pretending)\b/.test(line);
}

// Cancelling on a friend reverses the direction. A last-minute
// cancellation needs explicit timing or an already completed arrival.
export function setbackReport(line:string):Condition|undefined {
  if (/^i(?:'ve| have)? (?:just )?(?:had|hit|faced|experienced) (?:a|another) (?:small |big |major )?setback(?: today| again)?$/.test(line))
    return {trigger:"setback"};
  const loss=/^i (?:just |still )?(?:didn't|did not|failed to) (?:make (the team|the cut|the shortlist)|get (the part|the role|the job|the position))(?: (?:today|this time|again))?$/.exec(line);
  if (loss) return {trigger:"setback",topic:loss[1]??loss[2]};
  const lost=/^i(?:'ve| have)? (?:just )?lost (?:my|the|another|a) (.+?)(?: by (?:a(?: single)?|one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?) (?:points?|goals?|sets?|games?))?(?: (?:again|today|tonight|this (?:morning|afternoon|evening)))?$/.exec(line);
  if (lost && matchKind.test(lost[1])) return {trigger:"setback",topic:lost[1]};
  const call=/^my friend (?:just |has just )?(?:cancelled|canceled|bailed) (?:on (?:me|dinner|lunch|our plans|our date)|our (?:plans|date|lunch|dinner)) (?:at the last minute|on short notice|and i(?:'m| am| was) already (?:there|at (?:the )?(?:table|restaurant|cafe|station)|sitting at (?:the )?table))$/.test(line);
  if (call) return {trigger:"setback",topic:"late cancellation by friend"};
  const missed=/^i(?:'ve| have)? (?:just )?missed (.+?)(?: by (?:about |just )?(?:a|one|two|three|four|five|ten|twenty|thirty|[1-9]\d?) (?:seconds?|minutes?))?(?: (?:again|today|tonight|this (?:morning|afternoon|evening)))?$/.exec(line);
  return missedDeparture(missed?.[1]);
}

export function setbackMatches(topic:string|undefined,lines:string[],raw:string) {
  if (lines.length>2 || raw.includes("?")) return false;
  const event=setbackReport(lines[0]);
  if (!event || topic && event.topic!==topic && !(topic==="match" && event.topic && specificMatch(event.topic))) return false;
  if (lines.length===1) return true;
  // A short reaction or a second check of the result can continue the
  // report. A reversal, a second outcome or a new task takes precedence.
  const tail=lines[1];
  return /^i(?:'m| am| feel) (?:so |really |pretty |a bit )?(?:upset|hurt|sad|embarrassed|ridiculous|disappointed|let down|discouraged|angry)$/.test(tail) ||
    (event.topic?.startsWith("missed ") ? waitingForNext(tail) :
      !!event.topic && event.topic!=="late cancellation by friend" &&
        /^i (?:read|checked|went over) the (?:list|results|notice) (?:again|twice|(?:two|three|four|several) times)(?: in case i(?:'d| had) missed my name)?$/.test(tail));
}
