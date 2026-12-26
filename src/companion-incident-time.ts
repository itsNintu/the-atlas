import {eventWord,verbRoot} from "./companion-bindings.ts";

const namedDay=/\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekday|weekend)\b/g;
const relativePeriod=/(?<!\b(?:the|since|until|before|after|by|through|over|from) )\b(?:today|yesterday|(?:last|this) (?:week|month|year))\b(?! of\b)/g;
const day=86_400_000;
const dayBoundary=/\b(before|after|until|since) (?:(?:the|last|this) )?(?:\w+day|weekend)\b/;
const part=/\b(?:in the (morning|afternoon|evening)|at (night|noon|midnight|dusk|dawn))\b/;
const times:Record<string,RegExp>={
  morning:/\b(?:morning|dawn|sunrise)\b/, afternoon:/\b(?:afternoon|noon)\b/,
  evening:/\b(?:evening|dusk|sunset)\b/, night:/\b(?:night|nighttime|midnight|after dark)\b/,
  noon:/\b(?:noon|midday)\b/, midnight:/\bmidnight\b/, dawn:/\b(?:dawn|sunrise)\b/, dusk:/\b(?:dusk|sunset)\b/,
};
const eventOrder=/\b(?:at|during|on|in) (?:the|our|my) (previous|next|current|original|initial|latest|first|second|third) ([\p{L}-]{3,})\b/u;

const weekdays=["monday","tuesday","wednesday","thursday","friday","saturday","sunday"];
const months="january february march april may june july august september october november december".split(" ");
const anchoredDay=/\b(last|this|past|previous|next) ((?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend)\b/g;
const explicitDay=/\b(?:(?:([a-z]+) (\d{1,2})|(\d{1,2}) ([a-z]+)),? (\d{4})|(\d{4})-(\d\d)-(\d\d))\b/g;
const calendarDay=(date:string)=>Math.floor(Date.parse(date)/day);
const dayOfWeek=(d:number)=>((d+3)%7+7)%7;
const habitual=/\b(?:every|each|any|most|a|usually|regularly|normally) (?:(?:other|single) )?(?:\w+day|weekend)\b/;
const uncertain=/\b(?:not|never|maybe|possibly|might|may have|could have|would|planned|planning|supposed|hope|hoped|scheduled|meant|cancelled|canceled|if|instead of|except)\b|n't\b/;
const boundaryDate=new RegExp("\\b(?:since|until|before|after|from|by|around|despite|except|near) (?:last|this|next|past|previous|today|yesterday|"+explicitDay.source+")\\b");
type Span={from:number;to:number};

function relativeDay(match:RegExpMatchArray,reference:string):Span|undefined {
  const [,when,name]=match, today=calendarDay(reference);
  if (!Number.isFinite(today) || when==="next") return;
  const offset=dayOfWeek(today);
  const weekend=name==="weekend";
  const weekday=weekend?5:weekdays.indexOf(name);
  // "This" refers to the UTC Monday-to-Sunday week. "Last Friday"
  // is strictly earlier. "Last weekend" is the last completed weekend.
  const from=when==="this" ? today-offset+weekday
    : weekend ? today-offset-2 : today-((offset-weekday+7)%7||7);
  return {from,to:from+Number(weekend)};
}

function absoluteDay(match:RegExpMatchArray):Span|undefined {
  const year=+(match[5]??match[6]), month=match[7]?+match[7]-1:months.indexOf(match[1]??match[4]);
  const date=+(match[2]??match[3]??match[8]);
  if (month<0 || month>11 || year<100) return;
  const stamp=new Date(Date.UTC(year,month,date));
  if (stamp.getUTCMonth()!==month || stamp.getUTCDate()!==date) return;
  const from=stamp.getTime()/day;
  return {from,to:from};
}

// An old routine and a prior plan both fail an invitation to recall
// one particular day. Only explicit dates in firsthand speech can
// establish it. The date Atlas received the message is not a fallback.
function explicitIn(line:string,at:string) {
  const matches=[...line.matchAll(anchoredDay)].map(m=>relativeDay(m,at));
  const dates=[...line.matchAll(explicitDay)].filter(m=>m[6] || months.includes(m[1]??m[4]));
  for(const date of dates) matches.push(absoluteDay(date));
  for(const [term] of line.matchAll(/\b(?:today|yesterday)\b/g)) {
    const from=calendarDay(at)-Number(term==="yesterday");
    matches.push({from,to:from});
  }
  return matches;
}

function supportsDay(line:string,reported:string,span:Span) {
  if (habitual.test(line) || uncertain.test(line) || boundaryDate.test(line)) return false;
  const [date,...more]=explicitIn(line,reported);
  if (!date || more.length || date.from<span.from || date.to>span.to || date.from>calendarDay(reported)) return false;
  const weekdaysGiven=line.match(namedDay)??[];
  return !weekdaysGiven.length || weekdaysGiven.length===1 && (weekdaysGiven[0]==="weekend" ?
    dayOfWeek(date.from)>=5 : weekdaysGiven[0]===weekdays[dayOfWeek(date.from)]);
}

// Keep prospectives on the schedule path. A request about an event that
// actually took place cannot be established from a calendar appointment.
function datesFor(ask:string,at:string) {
  if (!/\b(?:i|we|us|me|my|our)\b/.test(ask) ||
      !/\b(?:did|was|were|had|told|happened|went|remember|recall|earlier|previously)\b/.test(ask) ||
      /\b(?:next|will|going to|supposed to|meant to|plan(?:ned|s)?|schedul(?:e|ed)|appointment|due|booked)\b/.test(ask)) return;
  if (!ask.match(anchoredDay) && !ask.match(explicitDay)) return;
  const dates=explicitIn(ask,at);
  if (!dates.length) return;
  if (dates.length!==1 || !dates[0] || dates[0].from>calendarDay(at)) return null;
  if (/\b(?:before|after|since|until|from|between|by) (?:last|this|past|previous|[a-z]+ \d|\d)/.test(ask)) return null;
  const date=dates[0];
  const days=ask.match(namedDay)??[];
  if (days.length>1 || days.length && days[0]!=="weekend" && days[0]!==weekdays[dayOfWeek(date.from)]) return null;
  return date;
}

// Treat a verified trailing date as a constraint, not a second personal
// name or an object number. Keep every other word for ordinary matching.
const calendar="(?:on |over |during )?(?:"+anchoredDay.source+"|(?:(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day),? )?"+explicitDay.source+")";
const dayTail=new RegExp(" "+calendar+"$");
export function incidentSubject(ask:string,at:string) {
  if (!datesFor(ask,at)) return;
  const subject=ask.replace(dayTail,"");
  if (subject===ask || /\b(?:and|or|but|if)\b/.test(subject) ||
      /(?:\bdid (?:i|we) do|\bhappened(?: to (?:me|us))?)$/.test(subject)) return;
  return subject;
}

const forms:Record<string,string>={had:"have",went:"go",ate:"eat",met:"meet",drank:"drink",rode:"ride",swam:"swim",saw:"see",spent:"spend",took:"take",ran:"run"};
const actionRoot=(word:string)=>verbRoot(Object.hasOwn(forms,word)?forms[word]:word);
const companionRole=/^(?:(?:my|our) (?:best |older |elder |younger |little |big )?)?(?:dad|mom|mum|grandma|grandpa|father|mother|friend|colleague|sister|brother|neighbou?r|partner|son|daughter|cousin|aunt|uncle|wife|husband|coach|teacher|mentor|boss)(?= |$)/;
const when="(?:"+calendar+"|today|yesterday)";
const opener=new RegExp("^"+when+",? "),closer=new RegExp(",? "+when+"$");
const participantActivity=/^whom? did (i|we) ([\p{L}]+)((?: [\p{L}]+){0,6}) with$/u;

// A reported "yesterday" can answer "last Saturday" only after
// resolving each under its own clock. Leave this entire construction
// to the dated check, including the final passage relevance check.
export function calendarParticipant(ask:string) {
  return dayTail.test(ask) && participantActivity.test(ask.replace(dayTail,""));
}

// "Who did I … with?" asks for a fellow participant. Match one
// self-contained account. The person's role or name has to occupy the
// full complement, so "my friend's backpack" cannot identify a person.
export function datedCompanion(ask:string,at:string) {
  const subject=incidentSubject(ask,at);
  const request=subject && participantActivity.exec(subject);
  if (!request) return;
  const [,person,verb,activity]=request;
  const terms=activity.trim().split(" ").filter(Boolean);
  const span=datesFor(ask,at)!;
  const action=actionRoot(verb);
  const participant=(line:string,original:string)=>{
    const full=original.normalize("NFKC").trim().replace(/[‘’]/g,"'").replace(/\s+/g," ").replace(/[.!]+$/,"");
    if (!line || line!==full.toLowerCase() || line.includes(" . ")) return false;
    const event=line.replace(opener,"").replace(closer,"");
    if (event===line) return false;
    const who=(phrase:string)=>{
      const role=companionRole.exec(phrase)?.[0];
      if (role===phrase) return true;
      const name=role ? phrase.slice(role.length+1) : phrase;
      if (!name || /\b(?:he|she|they|him|her|them|it|you|me|us|no|nobody|someone|somebody|a|an|my|our|the|some|just|only|all|each|without|this|that|and|alone)\b|'s\b/.test(name)) return false;
      const start=line.indexOf(name,line.indexOf(event));
      return start>=0 && /^\p{Lu}[\p{L}\p{M}'-]+(?: \p{Lu}[\p{L}\p{M}'-]+)?$/u.test(full.slice(start,start+name.length));
    };
    const main=/^(?:(.+?) and )?(i|we) (?:just |finally )?([\p{L}]+)\b/u.exec(event);
    if (!main || person!==main[2] || actionRoot(main[3])!==action) return false;
    const rest=event.slice(main[0].length);
    if (main[1]) return rest===activity && who(main[1]) && main[1];
    const prefix=activity+" with ";
    const names=rest.slice(prefix.length);
    return rest.startsWith(prefix) && names.split(" and ").every(who) && names;
  };
  // A second eligible account may deny this one or supply a different
  // participant. A denial about another person or day cannot withdraw it.
  const contradicts=(line:string,reported:string,who:string)=>{
    const dates=explicitIn(line,reported);
    const never=!dates.length && /\bnever\b/.test(line) && !line.match(namedDay);
    if (!never && (boundaryDate.test(line) || !dates.some(d=>d && d.from<=span.to && d.to>=span.from))) return false;
    // Positive alternatives are compared separately among the complete
    // answers. Only an actual correction or denial can veto one of them.
    if (!/\b(?:never|not|no|nobody|actually|alone|mistaken|wrong|instead|myself|ourselves|retract|withdraw|correct(?:ion)?)\b|n't\b/.test(line)) return false;
    const claims=[...line.matchAll(/\b(i|we) (?:(?:actually|also|just|finally|never|didn't|did not|was mistaken about|never did|couldn't) )?([\p{L}]+)\b/gu)];
    for (const claim of claims) {
      if (claim[1]!==person || actionRoot(claim[2])!==action) continue;
      const rest=line.slice(claim.index+claim[0].length);
      if (!rest.startsWith(activity)) continue;
      const part=rest.slice(activity.length);
      if (!/^(?: |,|$)/.test(part)) continue;
      if (/did not|never|n't/.test(claim[0]) && part.startsWith(" with ") &&
          !who.split(" and ").some(name=>(" "+line+" ").replaceAll(","," ").includes(" "+name+" "))) continue;
      return true;
    }
    return false;
  };
  return {terms,participant,contradicts};
}

export function datedIncident(ask:string,at:string) {
  ask=ask.replace(/[.?!]+$/,"");
  const span=datesFor(ask,at);
  if (span===undefined) return;
  if (!span) return ()=>false;
  const companion=datedCompanion(ask,at);
  const act=/\bdid (?:i|we) ([\p{L}-]+)\b/u.exec(ask)?.[1];
  return (lines:readonly string[],reported:string,original="")=>{
    const line=timingClause(lines,act && actionRoot(act));
    if (!supportsDay(line,reported,span)) return false;
    return !companion || line.split(" . ").some(p=>companion.participant(p,original) && supportsDay(p,reported,span));
  };
}

// Relative wording belongs to the date of the utterance. Use the UTC
// calendar of the source only to interpret its own explicit wording.
// A report on Monday does not establish that an event was on Monday.
function interval(term:string,reference:string) {
  const date=new Date(reference), days=Math.floor(date.getTime()/day);
  const back=term.startsWith("last ") ? 1 : 0;
  if (term.endsWith("year")) return "y"+(date.getUTCFullYear()-back);
  if (term.endsWith("month")) return "m"+(date.getUTCFullYear()*12+date.getUTCMonth()-back);
  // 1970-01-01 is a Thursday. The week starts three days earlier.
  if (term.endsWith("week")) return "w"+(Math.floor((days+3)/7)-back);
  return "d"+(days-(term==="yesterday" ? 1 : 0));
}

// Compare short, explicit event phrases. “Before the choir concert”
// and “before the choir rehearsal” can share most of their words.
const anchor=/\b(before|after|during) (?:(i|we|he|she|they) ([\p{L}]+) )?(?:the|our|my|that) ((?:[\p{L}-]+ ){0,2}?[\p{L}-]+)(?=$|,| \.| (?:i|we|he|she|they|and|or|but|while|before|during|after|at|with|for|when|on|in|of|from|to|by|was|were|did|had|that)\b)/gu;
function anchors(line:string) {
  return [...line.matchAll(anchor)].map(([,side,person,act,noun])=>{
    const words=noun.split(" ").map(eventWord);
    if (act) words.unshift(eventWord(act));
    return {side,person,words};
  });
}

// Avoid dating an action by an unrelated second sentence. Preserve a
// first-person scene setter and a direct clarification of its date.
function timingClause(lines:readonly string[],action:string|undefined) {
  const clauses=lines.flatMap(line=>line.split(/,? (?:but|whereas) /));
  if (clauses.length===1 || !action) return clauses.join(" . ");
  const active=clauses.flatMap((line,i)=>
    // A leading "had" can be the verb itself or an auxiliary.
    [...line.matchAll(/\b(?:i|we) (?:(?:just|first|finally|once) )?([\p{L}-]+)(?: ([\p{L}-]+))?/gu)]
      .some(m=>actionRoot(m[1])===action || m[1]==="had" && m[2] && actionRoot(m[2])===action) ? [i] : []);
  if (active.length!==1) return clauses.join(" . ");
  const i=active[0], previous=clauses[i-1]??"", next=clauses[i+1]??"";
  const setup=/^(?:(?:on )?\w+day|(?:this|last) (?:week|month|year))\b/.test(previous) &&
    /\b(?:i|we|my|our|me|us)\b/.test(previous);
  const correction=/^(?:it|that) was (?:on \w+day|today|yesterday|(?:this|last) (?:week|month|year))$/.test(next);
  return clauses.slice(i-Number(setup),i+1+Number(correction)).join(" . ");
}

export function incidentTime(ask:string,reference:string) {
  const calendar=datedIncident(ask,reference);
  if (!/\b(?:i|we|us|me|my|our)\b/.test(ask) ||
      /\b(?:both|each|every|between|either|from .{1,60} to|and (?:what|who|where|when|how|why|which))\b/.test(ask)) return calendar;
  const days=ask.match(namedDay)??[], periods=ask.match(relativePeriod)??[];
  const events=anchors(ask);
  const timeOfDay=part.exec(ask), order=eventOrder.exec(ask);
  if (days.length>1 || periods.length>1 || events.length>1) return calendar;
  const [requested]=days, [event]=events;
  const boundary=requested && dayBoundary.exec(ask)?.[1];
  const period=periods[0] ? interval(periods[0],reference) : undefined;
  if (!requested && !event && !period && !timeOfDay && !order) return calendar;
  const verb=/\bdid (?:i|we) ([\p{L}-]+)\b/u.exec(ask)?.[1];
  const action=verb && actionRoot(verb);
  return (lines:readonly string[],reported:string,original="")=>{
    const line=timingClause(lines,action);
    if (/\bnot (?:(?:on|at|in the) )?(?:\w+day|(?:this|last) (?:week|month|year)|weekend|before|after|during|morning|evening|afternoon|night)\b/.test(line)) return false;
    if (timeOfDay && !times[timeOfDay[1]??timeOfDay[2]].test(line)) return false;
    if (order) {
      const found=eventOrder.exec(line);
      if (found && found[2]===order[2] && found[1]!==order[1]) return false;
    }
    if (calendar && !calendar(lines,reported,original)) return false;
    if (requested && !calendar) {
      const stated=line.match(namedDay);
      if (!stated || dayBoundary.exec(line)?.[1]!==boundary || !stated.every(w=>w===requested ||
          requested==="weekend" && /^(?:satur|sun)day$/.test(w) ||
          requested==="weekday" && /^(?:mon|tues|wednes|thurs|fri)day$/.test(w))) return false;
    }
    if (period) {
      const stated=line.match(relativePeriod);
      if (!stated || !stated.every(w=>interval(w,reported)===period)) return false;
    }
    if (event) {
      const comparable=anchors(line).filter(p=>!!p.person===!!event.person &&
        p.words.some(w=>event.words.includes(w)));
      if (comparable.length && !comparable.some(p=>p.side===event.side && p.person===event.person &&
          event.words.every(w=>p.words.includes(w)))) return false;
    }
    return true;
  };
}
