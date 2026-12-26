import {earlierEvent,specificMatch} from "./companion-support-setbacks.ts";
import {requestedStyle} from "./companion-support-actions.ts";
import type {Condition,SupportRule} from "./companion-support-scope.ts";

// The punctuation is outside the literal topic alphabet. These keys are
// private to rule comparison and cancellation, never text for the listener.
function outcome(kind:string) {
  return {trigger:"good_news",topic:"outcome:"+kind} as const satisfies Condition;
}
export const outcomeTopic=(topic?:string)=>topic?.startsWith("outcome:");

// A distance alone cannot distinguish running, rowing or swimming.
// A general request about personal records can apply to a named sport,
// but an explicitly named sport still takes precedence.
const activities=[
  {past:"swam",names:["swimming","the pool","swim"]},
  {past:"ran",names:["running","run"]},
  {past:"cycled",names:["cycling","bike ride"]},
  {past:"rowed",names:["rowing","row"]},
];
const distance=/^(?:the )?[1-9]\d{0,4} ?(?:m|k|km|metres?|meters?|miles?)$/;
function personalRecord(activity?:string,current=false) {
  if (activity===undefined || current && distance.test(activity)) return outcome("record");
  const group=activities.find(({names})=>names.includes(activity));
  if (group) return outcome("record:"+group.names[0]);
}
function matchWin(name:string) {
  if (name==="match") return outcome("match");
  if (specificMatch(name)) return outcome("match:"+name.replace(/ match$/,""));
}
export function broaderOutcome(topic:string) {
  if (topic==="outcome:tournament" || topic==="outcome:contest") return outcome("competition");
  if (topic.startsWith("outcome:match:")) return outcome("match");
  if (topic.startsWith("outcome:record:")) return outcome("record");
}

// Before the dedicated outcome check, “share a personal best” was filed
// as feedback and “tell you about a personal best” as a topic. Older
// markers can still veto a matching response after text retention.
export function* earlierRecordScopes(topic:string):Generator<Condition> {
  if (!topic.startsWith("outcome:record")) return;
  const group=activities.find(({names})=>topic==="outcome:record:"+names[0]);
  if (!group && topic!=="outcome:record") return;
  const endings=group ? group.names.flatMap(name=>[" in "+name," for "+name]) : [""];
  for (const prefix of ["personal best","personal record","new personal best","new personal record"])
    for (const ending of endings) {
      const label=prefix+ending;
      yield {trigger:"feedback",topic:label};
      yield {trigger:"topic",topic:label};
    }
}

function publication(work:string) {
  const label=/^(?:a|an|my) (story|poem|article|paper)$/.exec(work)?.[1] ??
    /^one of my (stories|poems|articles|papers)$/.exec(work)?.[1];
  if (label) return outcome("publication:"+label.replace(/^stories$/,"story").replace(/s$/,""));
}

function sale(work:string) {
  if (/^(?:print|painting|drawing|illustration|sculpture|photograph|poster|portrait|watercolou?r)s?$/.test(work))
    return outcome("sale:"+work.replace(/s$/,"").replace("colour","color"));
  if (/^sketch(?:es)?$/.test(work)) return outcome("sale:sketch");
}

const textile=/^(?:blanket|quilt|scarf|shawl|jumper|sweater|cardigan|dress|skirt)$/;
const award=/^(?:prize|award|medal|trophy)$/;
const competition=/^(?:competition|tournament|contest)$/;

function competitionKind(topic:string) {
  const kind=topic.slice("outcome:".length);
  if (outcomeTopic(topic) && competition.test(kind)) return kind;
}

// The literal topic keeps every qualifier. Only a confirmed win can
// supply the activity for an additional refusal. Keep "table tennis"
// together and never infer an activity from the venue.
type CompetitionReport=Condition & {competitionField?:string};
export function* competitionRefusals({topic,competitionField}:CompetitionReport):Generator<Condition> {
  const kind=topic && competitionKind(topic);
  if (!kind) return;
  if (competitionField) yield {trigger:"good_news",topic:competitionField+" "+kind};
  yield {trigger:"good_news",topic:kind};
  if (kind!=="competition") yield {trigger:"good_news",topic:"competition"};
}

// News about a tournament and winning one can both name the same
// occasion. Check a refusal in either direction only when this turn
// establishes both scopes. Neither request outranks the other.
export function overlappingCompetition(a:Condition,b:Condition) {
  if (a.trigger!=="good_news" || b.trigger!=="good_news" || !a.topic || !b.topic) return false;
  const [result,subject]=outcomeTopic(a.topic) ? [a.topic,b.topic] : [b.topic,a.topic];
  const kind=competitionKind(result);
  if (!kind || outcomeTopic(subject)) return false;
  const label=subject.slice(subject.lastIndexOf(" ")+1);
  return competition.test(label) && (kind==="competition" || kind===label || subject==="competition");
}

// Sharing a training record can invite feedback on a log. Only setting
// or beating that record establishes an achievement in this form.
function record(action:string) {
  return /^(\w+) (?:my|a) (?:new )?personal (?:best|record)(?: (?:in|for) (.+))?$/.exec(action) ??
    /^(set|beat|beaten|break|broke|broken) my (?:own )?(\w+) record$/.exec(action);
}
const interview=/^(?:a |the |my )?(second|third|final|follow[- ]up) (?:job )?interview$/;
function invitation(stage:string) {
  const round=interview.exec(stage)?.[1];
  if (round) return outcome("interview:"+round.replace(" ","-"));
}

// Only resolve "one" across adjacent sentences with a single, explicitly
// valued record. The caller checks the entire original source for direct
// speech. Neither a statement about work nor a record is itself a request.
export function outcomeRequest(lines:string[]) {
  const [intro,request]=lines;
  const best=/^(a personal (?:best|record) in (.+?)) (?:means a lot to me|is (?:really important|a (?:big|huge) deal) to me)$/.exec(intro);
  if (lines.length===2 && best && personalRecord(best[2]) &&
      /^(?:when(?:ever)?|(?:every|each) time) i (?:tell you (?:that )?i(?:'ve| have)? )?(?:set|hit|achieve) one[,—–] /.test(request))
    return [request.replace(" one", " "+best[1])];
  const work=/^i(?:'m| am) (?:glad|happy) to (?:tell you about|talk to you about) (?:my promotions(?: at work)?|promotions at work), (?:but|and) (.+ (?:every|each) time)$/.exec(intro);
  if (work) return ["when i get promoted, "+work[1],...lines.slice(1)];
}

const duration=/^(?:half a|a|one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d*) (?:second|minute)s?$/;
// An explicit inclusion can confirm the scope of a celebration. It
// cannot introduce an action, a new occasion or a different recipient.
export function outcomeExplanation(line:string,rule:SupportRule) {
  if (rule.trigger!=="good_news" || rule.withdrawn) return false;
  const repeat=/^(.+?) is how i(?:'d like| would like| prefer| want) you to (?:respond|react) (?:each|every) time$/.exec(line);
  if (repeat) return celebration(repeat[1])===rule.style;
  if (rule.style==="restrained")
    return /^i(?:'d like| would like| prefer| want) to keep (?:those|these) (?:moments|wins|occasions) (?:low[- ]key|quiet|understated)$/.test(line);
  if (rule.style!=="celebrate") return false;
  if (rule.topic?.startsWith("outcome:record")) {
    const margin=/^even (?:if|when) i (?:only |just )?(?:beat|break|improve on) it by (.+)$/.exec(line)?.[1];
    return !!margin && duration.test(margin);
  }
  return !!rule.topic?.startsWith("outcome:match") &&
    /^i(?:'d like| would like| want) us to celebrate even (?:the )?(?:friendly|practice) (?:ones|matches)$/.test(line);
}

// A switch names the earlier and new responses. Require two opposing
// celebrations and a recurring personal outcome. Replacing one action
// cannot resolve a separate preference to ask a question.
function celebration(label:string) {
  if (!/^(?:an? )?[a-z-]+ (?:cheer|congratulations|celebration|reaction|response|acknowledg(?:e)?ment)$/.test(label)) return;
  const style=requestedStyle(label,"good_news",true);
  if (style==="restrained" || style==="celebrate") return style;
}
export function outcomeSwitch(lines:string[]):SupportRule|undefined {
  if (lines.length!==1) return;
  const swap=/^(?:(?:can|could) (?:we|you) (?:please )?|please |let's )switch from (.+?) to (.+?) (?:whenever|(?:every|each) time) (i .+)$/.exec(lines[0]);
  if (!swap) return;
  const scope=outcomeCondition(swap[3]);
  const replaces=celebration(swap[1]),style=celebration(swap[2]);
  if (scope && style && replaces && style!==replaces) return {...scope,style,replaces,revised:false};
}

export function outcomeCondition(value:string) {
  // A report may describe a particular title, artwork or date. In a
  // standing condition those details restrict the rule, so match only
  // the bare recurring event even after "I tell you I've ...".
  const told=/^i tell you (?:that )?i(?:'ve| have)? (.+)$/.exec(value)?.[1];
  const subject=told
    ? told.replace(/^(?:got|(?:was|been)(?= (?:promoted|invited|called|asked))) /,"get ")
        .replace(/^(?:finished|completed) /,"finish ").replace(/^wrapped up /,"wrap up ")
        .replace(/^passed /,"pass ").replace(/^had /,"have ").replace(/^published /,"publish ")
        .replace(/^sold /,"sell ").replace(/^(?:broke|broken|beaten|achieved) /,"set ")
    : /^i (.+)$/.exec(value)?.[1];
  if (!subject) return;
  if (/^(?:finish|complete|wrap up) (?:a project|one of my projects)$/.test(subject)) return outcome("project");
  if (/^(?:finish|complete) a race$/.test(subject)) return outcome("race");
  const work=/^(?:finish|complete) a (\w+)$/.exec(subject)?.[1];
  if (work && textile.test(work)) return outcome("finish:"+work);
  const won=(told ? /^won (.+)$/ : /^win (.+)$/).exec(subject)?.[1];
  const prize=won && /^an? (\w+)$/.exec(won)?.[1];
  if (prize && award.test(prize)) return outcome("win:"+prize);
  if (prize && competition.test(prize)) return outcome(prize);
  const match=won && (/^a (.+)$/.exec(won)?.[1] ?? /^(.*match)es$/.exec(won)?.[1]);
  if (match) return matchWin(match);
  if (subject==="pass an exam") return outcome("exam");
  const published=/^(?:get|have) (.+) published$/.exec(subject)?.[1] ??
    /^publish ((?:my|one of my) .+)$/.exec(subject)?.[1];
  if (published) return publication(published);
  if (/^(?:get promoted|get a promotion)(?: at work)?$/.test(subject)) return outcome("promotion");
  const invite=/^(?:get (?:invited|called|asked) back for |get )(.+)$/.exec(subject);
  if (invite) return invitation(invite[1]);
  const product=/^sell (?:one of )?my (\w+)$/.exec(subject);
  if (product) return sale(product[1]);
  const best=record(subject.replace(/^tell you about /,"share ").replace(/^(share .+) with you$/,"$1"));
  if (best && /^(?:set|beat|break|hit|achieve|share)$/.test(best[1])) return personalRecord(best[2]);
}

// Only actual publication counts. Acceptance, submission or arranging
// publication for someone else cannot establish the owner's achievement.
const venue=/ in (?:(?:the )?(?:spring|summer|fall|autumn|winter|latest|current) issue of )?(?:an?|the|our) (?:(?:little|small|tiny|local|national|regional|literary|school|college|university|academic|scientific|online|weekly|monthly) ){0,2}(?:anthology|magazine|journal|newspaper|paper|collection|newsletter)$/;
function publishedWork(line:string) {
  const report=line.replace(venue,"");
  const own=report.replace(/^i(?:'ve| have)? (?:just |finally )?/,"");
  const work=own!==report ?
    /^(?:got|gotten|had) (.+?) published$/.exec(own)?.[1] ?? /^published ((?:my|one of my) .+)$/.exec(own)?.[1] :
    /^(my [a-z ]+?) (?:was|has been) (?:just |finally )?published$/.exec(report)?.[1];
  if (work) return publication(work.replace(/^(?:another|my first|my new|my latest|a new) /,"a ").replace(/ short story$/," story"));
}

// Finishing a race is a result. Finishing an exam alone cannot
// establish a passing grade. Keep materials and assignments separate.
const exam=/^(?:an?|my|the) (?:(?:first|final|entrance|qualifying|licensing|certification|driving|board|bar) )?(?:(?:accounting|maths?|mathematics|algebra|geometry|calculus|statistics|english|language|spanish|french|history|geography|economics|physics|chemistry|biology|science|computer science|law|music|literature) )?exam$/;
const race=/^(?:a|the|my|another) (?:(?:first|second|third|final) )?(?:(?:trail|road|track|cross[- ]country|relay|swimming|cycling|rowing|bike|running|foot|obstacle|[1-9]\d{0,3} ?(?:m|k|km|metre|meter|mile)) race|race|(?:half[- ])?marathon)$/;
const workplace=/ at (?:work|(?:the|my|our) (?:office|shop|store|bakery|factory|restaurant|cafe|hotel|company|bank|library|hospital|clinic|school|university|lab|studio|firm))$/;
const responsibility=/^i(?:'ll| will) be (?:running|leading|managing|supervising) (?:the|our) (?:(?:morning|evening|night|day|weekend|early|late) )?(?:shift|team|crew|department)$/;

// A time improvement alone cannot establish a record unless the
// owner names their previous best or reports a record alongside it.
function timeImprovement(action:string) {
  const change=/^(?:shaved|took|taken|knocked|cut) (.+?) off my (?:previous )?(.+)$/.exec(action);
  if (change && duration.test(change[1])) return change[2];
}

// A faster time than last week is not necessarily a personal best. A
// distance or a venue alone cannot identify the sport of a timed result.
const laps=/^(?:a|one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?) (?:miles?|kilomet(?:er|re)s?|laps?|lengths?)$/;
function timedRecord(action:string) {
  const best=/^(?:beat|beaten|broke|broken) my (?:previous )?best time(?: by (.+))?$/.exec(action);
  if (best) return (!best[1] || duration.test(best[1].replace(/^a whole /,"a "))) && outcome("record");
  const faster=/^(\w+) (.+?) ((?:half a|\w+) (?:seconds?|minutes?)) faster than ever(?: before)?$/.exec(action);
  if (!faster || !duration.test(faster[3]) || !distance.test(faster[2]) && !laps.test(faster[2])) return;
  const sport=activities.find(({past})=>past===faster[1]);
  if (sport) return personalRecord(sport.names[0]);
}

// Require the finished object itself. Completing a pattern, a row or a
// repair for someone else cannot stand in for the speaker's own work.
function finishedTextile(work:string) {
  const name=/^(?:my|a|the|another) (?:first |latest |new )?(?:knitted |crocheted |patchwork |woven |handmade )?(\w+)$/.exec(work)?.[1];
  if (name && textile.test(name)) return outcome("finish:"+name);
}

function textilePart(work:string) {
  const part=/^(.+?)(?:'s)?(?: (?:first|last|final))? (?:rows?|squares?|panels?|parts?|sections?|pieces?|sleeves?|pattern|design|repair|binding|lining|hem|top)\b(.*)$/.exec(work);
  if (!part) return false;
  const target=/^ (?:of|for|on|in) (.+)$/.exec(part[2])?.[1];
  return !!(finishedTextile(part[1]) || target && finishedTextile(target));
}

// “For my ...” may name the entry or the intended recipient. Accept only
// a recognizable piece of work, and keep the venue separate from it.
const fair=/ at (?:the|a) (?:annual |local |county |school |regional |state )?(?:fair|contest|show|competition|festival|tournament|meet|ceremony)$/;
function wonAward(action:string) {
  const win=/^won (?:an?|the|my|another) (?:first |very first )?(\w+)\b(.*)$/.exec(action);
  if (!win || !award.test(win[1])) return;
  const tail=win[2].replace(fair.test(win[2]) ? fair : workplace,"");
  if (tail) {
    const entry=/^ for my (\w+)$/.exec(tail)?.[1];
    if (!entry || !(sale(entry) || publication("my "+entry) || textile.test(entry) ||
        /^(?:jam|marmalade|bread|cake|pie|cookies|biscuits|pickles|preserves)$/.test(entry))) return false;
  }
  return outcome("win:"+win[1]);
}

// The whole competition must be the object of "won". A medal or a
// match at a tournament cannot establish the outcome of the event.
function wonCompetition(action:string) {
  const result=action.replace(fair.test(action) ? fair : workplace,"");
  const event=/^won (?:my|the|a|another) (?:first |very first )?(?:(?:local|school|regional|state|national|annual) )?(?:([a-z]+(?: [a-z]+)?) )?(competition|tournament|contest)\b(.*)$/.exec(result);
  if (!event) return;
  const [,field,kind,tail]=event;
  if (tail || field && !specificMatch(field+" match") &&
      !/^(?:art|painting|photography|writing|spelling|baking|cooking|singing|dancing|music|debate|talent|bowling)$/.test(field)) return false;
  return field ? {...outcome(kind),competitionField:field} satisfies CompetitionReport : outcome(kind);
}

// Use the sport in the result, never one inferred from a club name.
const matchVenue=/^ at (?:a|my|our|the) (?:[\p{L}-]+ ){0,3}(?:club|gym|park|court|grounds|stadium|arena|school|tournament)$/u;
function wonMatch(action:string) {
  const result=/^won (?:my|the|a|another) (?:first |final |friendly |practice )?((?:[a-z]+ ){0,2}match)\b(.*)$/.exec(action);
  if (!result) return;
  const win=matchWin(result[1]);
  if (!win) return;
  const tail=result[2];
  if (tail && (!matchVenue.test(tail) || /\b(?:not|never|her|his|their|your|last|before|after|but|and|wrong)\b/.test(tail))) return false;
  return win;
}

// Match the full, affirmative report. A buyer's interest is not a sale,
// a callback is not an offer, and being seconds off a record is a near
// miss unless the speaker explicitly improved on their own fastest time.
function reportedAchievement(statement:string) {
  const line=statement.replace(/^good news, /,"").replace(/ (?:today|tonight|this (?:morning|afternoon|evening)|just now)$/,"");
  const bestForMe=/^(?:(?:that(?:'s| is) )?a )?(?:new )?personal (?:best|record) for me(?: in (.+))?$/.exec(line);
  if (bestForMe) return personalRecord(bestForMe[1],true)??false;
  // Only the owner can report finishing the whole project. A plan,
  // assignment or earlier completion cannot stand in for that result.
  const completion=/^i(?:'ve| have)? (?:(?:just|finally) ){0,2}(finished|completed|wrapped up) (.+)$/.exec(line);
  if (completion) {
    const [,verb,work]=completion;
    // Unknown completions can fall through to a more general cheer.
    // A past result or one completed part still has to withhold it.
    if (earlierEvent.test(work) || textilePart(work)) return false;
    const item=verb!=="wrapped up" && finishedTextile(work);
    if (item) return item;
    if (verb!=="wrapped up" && race.test(work.replace(/ in [1-9]\d{0,2} (?:seconds?|minutes?|hours?)$/,"")))
      return outcome("race");
    if (/^(?:one of my projects|(?:my|a|the|that|another) (?:first |final |work |school |side |personal )?project)(?: at (?:school|work)| i(?:'ve| have) been working on)?$/.test(work))
      return outcome("project");
    if (/\b(?:projects?|races?|marathons?|exams?|assignments?|homework|paperwork|(?:application|registration|entry) forms?)\b/.test(work)) return false;
  }
  if (line.includes("published")) {
    const work=publishedWork(line);
    if (work) return work;
  }
  const own=line.replace(/^i(?:'ve| have)? (?:just |finally )?/,"");
  if (own!==line) {
    const pass=/^(?:passed|aced) (.+)$/.exec(own);
    if (pass && /\bexams?\b/.test(pass[1])) {
      const subject=pass[1].replace(/ with (?:flying colou?rs|honou?rs|distinction)$/,"").replace(/exams$/,"exam");
      return exam.test(subject) ? outcome("exam") : false;
    }
    const stitch=/^put the (?:last|final) stitch (?:in|into|on) (my .+)$/.exec(own);
    if (stitch) return finishedTextile(stitch[1]);
    const best=record(own);
    if (best && /^(?:set|beat|beaten|broke|broken|hit|achieved)$/.test(best[1])) return personalRecord(best[2],true)??false;
    const timed=timedRecord(own);
    if (timed!==undefined) return timed;
    const faster=/^fastest (?:ever )?(swim|run|bike ride|row)(?: (?:in|over|for) (?:the )?\d+ ?(?:m|km|metres?|meters?|miles?))?$/.exec(timeImprovement(own)??"");
    if (faster) return personalRecord(faster[1]);
    if (own.startsWith("won ")) return wonAward(own)??wonMatch(own)??wonCompetition(own);
  }
  const promotion=/^(?:i(?:'ve| have)? (?:just |finally )?(?:(?:got|earned|received|landed) (?:a|the) promotion|(?:got|was|been) (?:just |finally )?promoted)|they (?:just |finally )?promoted me)\b(.*)$/.exec(line);
  if (promotion) {
    const title=promotion[1].replace(workplace,"");
    if (title && (!/^ to (?:manager|director|partner|supervisor|(?:head|senior|staff|team|shift|lead|chief|principal|assistant|associate) [\p{L}-]+(?: [\p{L}-]+)?)$/u.test(title) ||
        /\b(?:last|yesterday|ago|in|but|if|once|until|not|then|before|after)\b/.test(title))) return false;
    return outcome("promotion");
  }
  const invite=/^(?:i(?:'ve| have)? (?:just |finally )?(?:(?:got|was|been) (?:asked|invited|called) back for|got|landed|secured)|(?:they|the (?:recruiter|company|interviewer|panel)) (?:just )?(?:want|asked|invited|called) me back for) (.+?)(?: (?:tomorrow|next week|(?:on|next) (?:mon|tues|wednes|thurs|fri|satur|sun)day))?$/.exec(line);
  if (invite) return invitation(invite[1]);
  const product=/^(?:i(?:'ve| have)? (?:just |finally )?sold|(?:someone|somebody|(?:a |the )?(?:customer|client|collector)) (?:just |finally )?(?:bought|purchased)) (?:one of )?my (?:first )?(\w+)(?: of (?:[\p{L}-]+ ){0,5}[\p{L}-]+)?$/u.exec(line);
  if (product && !/\b(?:but|and|if|unless|instead|after|before|not|never|then|until|while|without|to|last|yesterday|ago)\b/.test(line)) return sale(product[1]);
}

// "Guess what?" can introduce a result without asking about it.
// Only a whole, affirmative first-person report may follow. Keep the
// actual wording for the same attribution and withdrawal checks.
export function withoutOutcomeOpening(text:string) {
  const open=/^guess what[?,!] +(i[ '’][a-z'’ -]+[.!]?)$/i.exec(text);
  if (!open) return text;
  const statement=open[1].toLowerCase().replaceAll("’","'").replace(/[.!]$/,"");
  return reportedAchievement(statement) ? open[1] : text;
}

// A second sentence can express delight or describe this one result.
// Withhold general cheers too when a qualification leaves it in doubt.
const pleased=/^i(?:(?:'m| am| feel) (?:really |so |very )?(?:happy|excited|delighted|thrilled|over the moon|proud(?: of myself)?)| couldn't be happier)$/;
function outcomeDetail(topic:string,detail:string) {
  if (pleased.test(detail)) return true;
  if (topic.startsWith("outcome:finish:")) return /^it(?:'s| is) (?:finally )?(?:done|finished|complete)$/.test(detail);
  if (topic==="outcome:promotion") return responsibility.test(detail);
  if (topic.startsWith("outcome:match"))
    return /^(?:it|the match) (?:went to|lasted) (?:two|three|four|five|six|seven|[2-7]) (?:sets|games|rounds)$/.test(detail);
  if (topic.startsWith("outcome:record")) {
    const action=/^i(?:'ve| have)? (?:just |finally )?(.+)$/.exec(detail)?.[1];
    return !!action && timeImprovement(action)==="time";
  }
  return false;
}

// A venue announcement may stand alone. If it introduces a separate
// result, retain that outcome too so a more specific refusal can apply.
// Return false for a conflicting detail and leave a compatible detail
// without its own outcome to the usual venue reader.
export const winAt=/^(?:a (?:little |small )?|(?:little|small) )win (?:at|from) (.+)$/;
function winDetail(line:string) {
  // A second location might be the actual venue of the result.
  if (/\b(?:at|from) /.test(line)) return false;
  const report=reportedAchievement(line);
  if (report!==undefined) return report;
  if (pleased.test(line) || /^i\b/.test(line) && personalAchievement([line],false)) return;
  const action=/^i(?:'ve| have)? (?:(?:just|finally) ){0,2}(.+)$/.exec(line)?.[1];
  if (!action || /\b(?:not|never|nearly|almost|last|yesterday|ago|but|and|her|his|their|your|she|he|they|you|if|unless|before|after|no|wrong|lost|failed|only)\b/.test(action)) return false;
  if (/^(?:made it (?:past|up|over|through|across|to)|completed|nailed|reached) (?:my|the|an?) (?:[\p{L}-]+ ){0,5}[\p{L}-]+$/u.test(action)) return;
  if (/^(?:held|kept|maintained) (?:my|the|a) (?:pace|speed|position|pose|plank)(?: for [\w-]+ (?:seconds?|minutes?|hours?))?$/.test(action)) return;
  if (/^got the (?:[\p{L}-]+ ){1,3}i (?:wanted|asked for|hoped for)(?: in (?:the|my|our) (?:[\p{L}-]+ ){0,2}[\p{L}-]+)?$/u.test(action)) return;
  return false;
}
export function outcomeReport(statement:string,rest:readonly string[]=[]) {
  // An opening left in the turn can introduce a qualification or a
  // new request. A broad celebration cannot rescue that uncertain win.
  const announced=statement==="guess what" ? rest[0] : /^guess what, (.+)$/.exec(statement)?.[1];
  if (announced && reportedAchievement(announced)!==undefined) return false;
  if (statement==="good news" && rest.length) {
    statement=rest[0];
    rest=rest.slice(1);
  }
  // Without a speaker in the headline, require a direct result that
  // independently establishes the same record and activity.
  const headline=/^(?:a )?new personal (?:best|record) in (.+)$/.exec(statement);
  if (headline) {
    const report=rest.length===1 && reportedAchievement(rest[0]);
    return report && report.topic===personalRecord(headline[1])?.topic ? report : false;
  }
  const [event,...tail]=statement.split(/,? and /);
  const detail=tail[0]??rest[0];
  if (detail && (winAt.test(event) || /^good news (?:from|at) /.test(event))) {
    if (tail.length+rest.length!==1 || tail.length && !pleased.test(detail)) return false;
    return winDetail(detail);
  }
  const report=reportedAchievement(event);
  if (!report) return report;
  if (tail.length+rest.length>1 || detail!==undefined && !outcomeDetail(report.topic,detail)) return false;
  return report;
}

// A request to ask about pride needs a personal achievement. Good
// news about a friend, present delight or a recalled win is insufficient.
export function personalAchievement(lines:string[],recognized:boolean) {
  if (recognized) return true;
  const [first,...rest]=lines;
  if (!first || rest.length>1 || !rest.every(s=>pleased.test(s))) return false;
  const event=first.replace(/^good news,? /,"").replace(/ (?:today|just now|this (?:morning|afternoon|evening))$/,"");
  const action=event.replace(/^(?:i|we)(?:'ve| have)? (?:(?:just|finally) ){0,2}/,"");
  if (action===event) return false;
  if (/^(?:graduated|won|passed|made the team|got in)$/.test(action)) return true;
  if (/^(?:won|earned|got|received|landed|secured) (?:a|an|the|my|our) (?:first |dream )?(?:job|award|prize|scholarship|grant|offer|diploma|medal|degree|internship|fellowship)$/.test(action)) return true;
  if (/^won (?:a|the|my|our) (?:first |final )?(?:contest|competition|match|game|race|tournament|marathon)$/.test(action)) return true;
  if (/^(?:passed|aced) (?:a|an|the|my|our) (?:first |final |driving |entrance )?(?:exam|test|audition|interview)$/.test(action)) return true;
  return /^(?:finished|completed) (?:a|an|the|my|our) (?:first |final )?(?:course|marathon)$/.test(action);
}
