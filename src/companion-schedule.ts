import { normalizeVoice } from "./companion-contract.ts";
import { directStatements } from "./companion-cues.ts";
import type { personalInquiry } from "./companion-inquiry.ts";

type Inquiry=NonNullable<ReturnType<typeof personalInquiry>>;
type Fact={
  subject:string; subject_id:string; predicate:string; object:string;
  historical?:boolean; corrections?:unknown[];
  supports:{role:string; author_id:string; excerpt?:string|null}[];
};
type Row={m:Fact; statements:string[]};
type Question={subject:string; period:"current"|"previous"|"change"; meet?:string; venue:boolean; explicit:boolean};
const whatTime=/^(?:when|(?:what|which) (?:day(?: and (?:what )?time)?|time))(?='s | )/;
const noun=/^[\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,5}$/u;
const otherClause=/\b(?:who|what|why|when|where|how|he|she|they|his|her|their|your|our|my|you|we|i|if|and|or|but|not|never|before|after|last|next|first|today|tomorrow|yesterday)\b/;
const regular=/^(?:regular|usual|weekly|current) /;
const before=/ (?:before|previously|back then)$/;
const now=/ (?:now|these days|currently|again)$/;
const compare=/,? and (?:what (?:did (?:i|we) (?:switch|change|move) to|about now)|(?:when|what time) (?:is it|are they|do (?:i|we) go) now)$/;
const meeting=/,? and where do (?:i|we) meet( the [\p{L}-]+)?$/u;

// A setup in the same turn can supply the missing qualifier in
// "Which day is the class?" only when it actually names that class.
function setupSubject(setup:string,head:string) {
  const name=/^(?:i'm|i am|we're|we are) (?:setting|checking|updating|planning|preparing) (?:my |our |the )?[\p{L}-]+(?: [\p{L}-]+)? for (?:my|our) (.+)$/u.exec(setup)?.[1];
  if (!name) return;
  return name===head || name.endsWith(" "+head) ? name : null;
}

// A mismatched setup cannot lend the speaker's occasion to a different
// question. Null withholds that match, undefined leaves other reads alone.
export function scheduleQuestion(q:Inquiry):Question|null|undefined {
  // Direct meeting comparisons have their own evidence lookup. A story
  // sharing the old place must never fill in an absent activity.
  if (q.full===q.ask && meetingQuestion(q.ask)) return null;
  const move=/^did (?:my|our) (.+) (?:move|change|shift)$/.exec(q.ask);
  const times=/^(?:what|which) (?:were|are) the old and new (?:times|days) for (?:my|our) (.+)$/.exec(q.ask);
  const meet=meeting.exec(q.ask);
  let period:Question["period"]="current", subject:string|null|undefined, venue=false;
  const requested=times?.[1] ?? (move && /^(?:please )?(?:give|tell|show) me (?:the )?old (?:time|day) and (?:the )?new (?:one|time|day)(?: so (?:i|we) can [\p{L} -]+)?$/u.test(q.setup) ? move[1] : undefined);
  if (requested) {
    subject=requested;
    period="change";
  } else {
    if (!whatTime.test(q.ask)) return;
    const line=q.ask.replace(whatTime,"").replace(meeting,"").replace(compare,"").replace(now,"");
    if (compare.test(q.ask)) period="change";
    else if (before.test(line) || /\bused? to\b/.test(line)) period="previous";
    if (period==="current" && /^ (?:did|was|were) /.test(line)) return;
    const request=line.replace(before,"");
    const go=/^ (?:do|did) (?:i|we) (?:(?:usually|normally|regularly|use to) )?(go to|attend|have|take) (?:my |our |the )?(.+)$/.exec(request);
    const start=/^ (?:do|does|did) (?:my|our) (.+) (?:start|begin|meet)$/.exec(request);
    const name=/^(?:'s| is| are| was| were) (my|our|the) (.+)$/.exec(request);
    venue=go?.[1]==="go to";
    subject=go?.[2] ?? start?.[1] ?? (name?.[1]==="the" ? setupSubject(q.setup,name[2]) : name?.[2]);
  }
  if (subject===null) return null;
  if (!subject || !noun.test(subject) || otherClause.test(subject)) return;
  const explicit=period!=="current" || !!meet || venue || regular.test(subject) || /\b(?:time|start|begin)\b/.test(q.ask);
  return {subject:subject.replace(regular,""),period,venue,explicit,...(meet ? {meet:meet[1]??""} : {})};
}

const singular=(s:string)=>s.replace(/(ch|sh|ss|x|z)es$/,"$1").replace(/([^siu])s$/,"$1");
const normalizeTime=(s:string)=>s.replace(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|evening|afternoon|night|lunchtime)s\b/g,"$1");
const day=/^(?:every |each )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?: (?:morning|afternoon|evening|night|lunchtime))?(?: at (.+))?$/;
const clock=/^(?:noon|midnight|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:[01]?\d|2[0-3])(?::[0-5]\d)?)(?: ?[ap]m| in the (?:morning|afternoon|evening)| at night)?)$/;
export const scheduleClock=(s:string)=>clock.test(s);
const attendance=/^(?:i|we) (?:(?:usually|normally|regularly) )?(?:go to|take|have|attend) (?:my |our |the )?/;
const reschedule=/^(?:i|we)(?:'ve| have)? (?:switched|moved|changed|rescheduled) (?:my|our) /;
const qualification=/\b(?:if|unless|maybe|might|perhaps|possibly|not|never|cancell?ed|instead|only|no longer|except|or|but|tentative|tentatively|actually|meant|wrong|mistake)\b/;

function names(q:Question,topic:string) {
  return q.venue ? q.subject===topic : singular(q.subject)===singular(topic);
}
const fieldName=(m:Fact)=>normalizeVoice(m.predicate.replaceAll("_"," "));
function timeField(q:Question,{m}:Row) {
  const field=fieldName(m);
  const subject=normalizeVoice(m.subject);
  return /\b(?:time|day|slot|schedule|starts at|scheduled for|meets on)$/.test(field) &&
    names(q,subject==="alex" ? field.replace(regular,"").replace(/ (?:time|day|slot|schedule)$/,"") : subject);
}

// The field narrows the search. Only the user's own statement connecting
// this activity to the asserted time can supply the answer.
function affirmed({m,statements}:Row) {
  return m.supports.every(s=>s.role==="user" && s.author_id==="alex") && !statements.some(s=>qualification.test(s));
}
function timed(q:Question,row:Row) {
  const {m,statements}=row;
  if (meetingField(m) && witnessedMeeting(row)) return true;
  const value=normalizeTime(normalizeVoice(m.object));
  const weekday=day.exec(value);
  if (!affirmed(row) || !(weekday && !weekday[1] || clock.test(weekday?.[1]??value))) return false;
  function describes(phrase:string) {
    const activity=phrase.replace(regular,"");
    if (names(q,activity)) return true;
    const place=/^([\p{L}-]+) at (.+)$/u.exec(activity);
    return !!place && names(q,place[2]) && (place[1]==="slot" ||
      (fieldName(m)+" "+place[2]).split(" ").includes(place[1]));
  }
  return statements.some(s=>{
    const line=normalizeTime(s.split(/,? (?:so|because) /,1)[0].replace(now,""));
    const lead=value+" is my ";
    if (line.startsWith(lead)) return describes(line.slice(lead.length));
    if (!line.endsWith(" "+value)) return false;
    const topic=line.slice(0,-value.length-1).replace(/ (?:on|at)$/,"").replace(/ now$/,"");
    const claim=/^(?:my|our) (.+) (?:is|are|starts?|meets?)$/.exec(topic);
    if (claim) return describes(claim[1]);
    if (attendance.test(topic)) return describes(topic.replace(attendance,""));
    return reschedule.test(topic) && topic.endsWith(" to") && describes(topic.replace(reschedule,"").slice(0,-3));
  });
}

function meetingPlace(q:Question,row:Row) {
  if (!/^(?:meets? at|meeting place|meeting point|meeting location)$/.test(fieldName(row.m)) || !affirmed(row)) return false;
  // The meeting point may be given relative to the start of the activity.
  // Require both locations and the participant, even across two sentences.
  const value=normalizeVoice(row.m.object);
  const [point,site,extra]=value.split(/(?= (?:outside|inside|near) )/);
  return row.statements.some(line=>{
    const together=/^(?:our|my) (.+) (?:meets?|starts?) (?:at|by|in) (.+)$/.exec(line);
    if (!q.meet && together) return names(q,together[1]) && together[2]===value;
    const match=/^(?:i|we) meet( the [\p{L}-]+)? (?:at|by|in) (.+)$/u.exec(line);
    if (!match || (match[1]??"")!==q.meet) return false;
    const [place,activity]=match[2].split(/ for (?:my|our) /);
    if (activity) return names(q,activity) && place===value;
    return place===point && !!site && !extra && row.statements.length===2 && row.statements.some(s=>{
      const start=/^(?:my|our) (.+) starts?( .+)$/.exec(s.replace(now,""));
      return start && names(q,start[1]) && start[2]===site;
    });
  });
}

export function scheduleFacts<T extends Row>(q:Question,rows:T[],replacedBy:(rows:T[],current:Fact)=>T[]) {
  const times=rows.filter(row=>timeField(q,row) || !q.venue && meetingField(row.m) && names(q,activityName(row.m)));
  // "When is my …?" may concern an ordinary date such as a birthday.
  if (!times.length && !q.explicit) {
    const terms=new Set(q.subject.split(" "));
    if (!rows.some(({m})=>meetingField(m) && activityName(m).split(" ").some(word=>terms.has(word)))) return;
  }
  const current=times.filter(row=>!row.m.historical && timed(q,row));
  if (current.length!==1) return [];
  const {m}=current[0];
  if (q.period!=="current") {
    const earlier=replacedBy(times,m);
    if (earlier.length!==1 || !timed(q,earlier[0]) || earlier[0].m.corrections?.length || m.corrections?.length) return [];
    return q.period==="change" ? [earlier[0].m,m] : [earlier[0].m];
  }
  if (q.meet===undefined) return [m];
  const points=rows.filter(row=>!row.m.historical && row.m.subject_id===m.subject_id && meetingPlace(q,row));
  return points.length===1 ? [m,points[0].m] : [m];
}

// A single table entry can assert both time and place. Keep the
// complete activity label, even when a confirmation names an old day.
const determiner=/^(?:my|our|the) /;
const both=/^(?:when and where|where and when|(?:which|what) (?:(?:is|are) the )?(?:days?|times?) and (?:(?:which|what) )?(?:rooms?|venues?|places?|locations?)) /;
const pairs=/^(?:(?:what|which) (?:were|are)|(?:(?:could|can|would) you |please )?(?:give|show|tell) me) (?:our|my|the) old and new (.+?)(?:,? in order)?$/;
const pairedFields=/\b(?:times?|days?) and (?:rooms?|venues?|places?|locations?)\b/;
const checkDay=/^(?:is|are) (.+) still (?:right|correct|current) for (.+)$/;
const still=/^(?:is|are) (.+) still on (.+)$/;
const also=/^i (?:need|want) the (?:room|venue|place|location)(?: as well| too)?$/;
const mixed=/^(?:i(?:'ve| have)? (?:mixed up|confused)|i(?:'m| am) (?:mixing up|confusing)) (.+?)(?: again)?$/;
const grouped=/^(?:both|each|the two|each one)$/;
const whenWhere=/^(?:is|are|was|were|for) (.+)$|^(?:do|does|did) (.+) meet$/;
const onePlace=/^(?:where|when) (?:do|does|did) (.+) meet$|^(?:which|what) (?:room|place|venue) (?:do|does|did) (.+) meet in$|^(?:which|what) day (?:does|do|did) (.+) meet on$/;
const attend=/^(?:(?:where|when|(?:which|what) (?:day|time)) do (?:we|i) meet for|(?:which|what) room do (?:we|i) use for) (.+)$/;
const prompt=/^(?:i|we) (?:need|want) the (?:day|time) and (?:room|venue|place|location) for (.+)$/;
const banned=/\b(?:this|that|those|these|it|them|one|each|both|others?|different|instead|to|for|at|from|near|in|of|until|on|by|with)\b/;
const bareDay=/^(?:what|which) (?:day|time) (?:is|are|was|were) (the .+)$/;

function activity(phrase:string) {
  const label=phrase.replace(determiner,"").replace(regular,"");
  return noun.test(label) && !otherClause.test(label) && !banned.test(label) ? label : undefined;
}

type Meeting={
  ask:string; subjects:string[]; period:Question["period"];
  field:"time"|"place"|"both"; pair:boolean;
};
export function meetingQuestion(text:string,hasContext=false):Meeting|undefined {
  if (text.length>280 || !/\b(?:day|time|room|venue|when|where|meet|times|days|still)\b/i.test(text)) return;
  const lines=normalizeVoice(text).replace(/[.?!]$/,"").split(/[.?] /);
  if (lines.length>2 || !lines.every(Boolean)) return;
  const [first,second]=lines;
  const ask=lines.join(" ");
  const unknown:Meeting={ask,subjects:[],period:"current",pair:false,field:"both"};
  if (!hasContext && !second && (/^(?:what|which) (?:room|venue|place) (?:is it in|are they in)$/.test(first) ||
    both.test(first) && grouped.test(first.replace(both,"").replace(/^for /,""))))
    return unknown;
  let labels:string[]|undefined, period:Meeting["period"]="current", field:Meeting["field"]="both";
  const changed=pairs.exec(first)?.[1];
  const confirmation=checkDay.exec(first), outdated=still.exec(first);
  const setup=second && mixed.exec(first);
  if (changed && !second) {
    const match=pairedFields.exec(changed);
    if (!match) return;
    const tail=changed.slice(match.index+match[0].length);
    if (!match.index && tail.startsWith(" for ")) labels=[tail.slice(5)];
    else if (!tail && match.index && changed[match.index-1]===" ") labels=[changed.slice(0,match.index-1)];
    period="change";
  } else if (confirmation || outdated) {
    if (second && !also.test(second)) return;
    const stated=normalizeTime(confirmation?.[1]??outdated![2]);
    const match=day.exec(stated);
    if (!match || match[1] && !clock.test(match[1])) return;
    labels=[confirmation?.[2]??outdated![1]];
    if (!second) field="time";
  } else if (setup && both.test(second) && grouped.test(second.replace(both,"").replace(/^for /,""))) {
    labels=setup[1].split(" and ");
    if (labels.length!==2) return unknown;
  } else if (!second) {
    const line=first.replace(now,"").replace(before,"");
    if (before.test(first)) period="previous";
    else if (/\b(?:did|were|was)\b/.test(first)) return;
    if (both.test(line)) {
      const label=whenWhere.exec(line.replace(both,""))?.slice(1).find(Boolean);
      labels=label?.split(" and ");
    } else {
      const named=prompt.exec(line)?.[1];
      const point=onePlace.exec(line)?.slice(1).find(Boolean) ?? attend.exec(line)?.[1] ?? bareDay.exec(line)?.[1];
      if (!named && !point) return;
      labels=[named??point!];
      if (!named) field=/^(?:where|(?:which|what) (?:room|place|venue)) /.test(line) ? "place" : "time";
    }
  }
  if (!labels) return;
  if (labels.length>2 || (labels.length===2 && period!=="current")) return unknown;
  const subjects=labels.map(activity).filter((s):s is string=>!!s);
  if (subjects.length!==labels.length || new Set(subjects.map(singular)).size!==subjects.length) return unknown;
  // Decline clipped, quoted, staged and attributed questions. An
  // unrelated setup cannot supply either label in this comparison.
  if (ask!==[...directStatements(text)].join(" ")) return unknown;
  return {ask,subjects,period,field,pair:period==="change" || subjects.length===2};
}

const scheduleField=/^(?:meets?|meetings?|meets? (?:on|at|in)|meeting (?:schedule|time(?: and (?:place|venue|location))?)|held (?:on|at|in)|schedule|regular time)$/;
const place=/^(?:in|at|by|inside|outside|near) [\p{L}\p{N}\p{M}'-]+(?: [\p{L}\p{N}\p{M}'-]+){0,10}$/u;
const uncertain=/\b(?:guess\w*|thinks?|unsure|uncertain|doubt\w*|possibly|suppose|assum\w*|probably|not sure|no longer|can't confirm|cannot confirm)\b/;
const disowned=/\b(?:cancel\w*|untrue|tentative|incorrect|fake|fiction\w*|dream\w*|lie|lied|joke|joking|kidding|mistaken|made (?:it |that |this )?up|forget|scratch|disregard|ignore|misremember\w*|take (?:that|it) back|retract\w*|wrong|confused|pretend|rather than|neither|no|withdrawn|actually|misheard|supposed|private|confidential)\b/;
const secondClaim=/\b(?:mov(?:e|ed)|shift(?:ed)?|chang(?:e|ed)|switch(?:ed)?|reschedul(?:e|ed)|day|time|venue|room|meeting|meets?|schedule|agenda|date|place|plan|week|yesterday|tomorrow|[a-z]+days?)\b/;
const meetingField=(m:Fact)=>scheduleField.test(fieldName(m));
const activityName=(m:Fact)=>normalizeVoice(m.subject).replace(/^the /,"");

// Prefer the complete time in "Thursday at noon in the studio" to
// treating "at noon in the studio" as a location. Only weekday values
// with one location are supported here.
function components(value:string) {
  for (const p of [...value.matchAll(/ (?:in|at|by|inside|outside|near) /g)].reverse()) {
    const time=value.slice(0,p.index), location=value.slice(p.index+1);
    const d=day.exec(time);
    if (d && (!d[1] || clock.test(d[1])) && place.test(location) &&
        !clock.test(location.slice(location.indexOf(" ")+1)) &&
        !/\b(?:on|until|except|after|before|during|and|or|when|who|what|which|tomorrow|today|yesterday|[a-z]+day)\b/.test(location))
      return {time,location};
  }
}

// The full source must survive the speech filter. A quote, second
// schedule or qualification can make even an exact phrase unreliable.
function completeStatement({m,statements}:Row) {
  const [source,other]=m.supports;
  return !other && !!source?.excerpt && source.role==="user" && source.author_id==="alex" &&
    statements.length>0 && statements.length<=2 && affirmed({m,statements}) &&
    normalizeVoice(source.excerpt).replace(/[.!]+(?= |$)/g,"")===statements.join(" ") &&
    !statements.some(s=>disowned.test(s) || uncertain.test(s)) && (!statements[1] || !secondClaim.test(statements[1]));
}

function witnessedMeeting(row:Row) {
  if (row.m.object.length>360 || !completeStatement(row)) return false;
  const parts=components(normalizeTime(normalizeVoice(row.m.object)));
  if (!parts) return false;
  const {time,location}=parts;
  const line=normalizeTime(row.statements[0].replace(now,""));
  const moved=/^(?:i|we)(?:'ve| have)? (?:now )?(?:shifted|moved|switched|changed|rescheduled) (?:my|our|the) (.+?) to (.+)$/.exec(line);
  const present=/^(?:my|our|the) (.+?) (?:meets?|is held|are held|is|are) (?:now )?(.+)$/.exec(line);
  const claim=moved??present;
  return !!claim && claim[1]===activityName(row.m) && (claim[2]===time+" "+location ||
      !moved && (claim[2]==="on "+time+" "+location || claim[2]===location+" on "+time));
}

// If a current activity has a separate time and place, use only direct
// reports with the same subject. Never attach today's room to an old time.
function splitMeeting(q:Meeting,rows:Row[]) {
  const request:Question={subject:q.subjects[0],period:"current",venue:false,explicit:true,meet:""};
  const current=rows.filter(r=>!r.m.historical && completeStatement(r));
  const times=current.filter(r=>timeField(request,r) && timed(request,r));
  const places=current.filter(r=>meetingPlace(request,r));
  if (q.field==="time") return times.length===1 ? [times[0].m] : [];
  if (q.field==="place") return places.length===1 ? [places[0].m] : [];
  return times.length===1 && places.length===1 && times[0].m.subject_id===places[0].m.subject_id
    ? [times[0].m,places[0].m] : [];
}

export function meetingFacts<T extends Row>(q:Meeting,rows:T[],replacedBy:(rows:T[],current:Fact)=>T[]) {
  const answer:Fact[]=[];
  for (const subject of q.subjects) {
    const topic=rows.filter(({m})=>singular(activityName(m))===singular(subject));
    const matching=topic.filter(({m})=>meetingField(m));
    const active=matching.filter(row=>!row.m.historical && witnessedMeeting(row));
    if (!active.length && q.period==="current" && !q.pair) return splitMeeting(q,topic);
    if (active.length!==1) return [];
    const {m}=active[0];
    if (q.period!=="current") {
      const previous=replacedBy(matching,m);
      if (previous.length!==1 || m.corrections?.length || previous[0].m.corrections?.length || !witnessedMeeting(previous[0])) return [];
      answer.push(previous[0].m);
    }
    if (q.period!=="previous") answer.push(m);
  }
  return answer;
}

// A timetable does not establish the reason for attending or what
// happened on a particular visit, even when the activity is the same.
const motivation=/\b(?:why did (?:i|we) (?:join|start|go|sign up|enroll?|begin|take)|why (?:i|we) (?:started|joined)|what (?:got|made) (?:me|us) (?:started|join|begin)|(?:my|our) (?:reason|motivation) for)\b/;
const moment=/\b(?:what (?:should|did) (?:we|i) (?:wear|pack|bring) to|what held (?:me|us) up|(?:i|we) first (?:learned|learnt|began|started)|(?:i|we) (?:saved|lost|found|left)|did (?:i|we) (?:save|leave|lose|find|forget|carry|bring))\b/;
export function unrelatedSchedule(ask:string,field:string) {
  return (scheduleField.test(field) || /^(?:meeting (?:place|venue|location|point)|instructor)$/.test(field)) &&
      (motivation.test(ask) || moment.test(ask));
}
