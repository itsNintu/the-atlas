import { normalizeVoice } from "./companion-contract.ts";
import type { personalInquiry } from "./companion-inquiry.ts";

type Inquiry=NonNullable<ReturnType<typeof personalInquiry>>;
type Question={subject:string; request:"place"|"status"|"first"|"move"};
type Fact={
  subject:string; predicate:string; object:string;
  historical?:boolean; corrections?:unknown[];
  supports:{role:string; author_id:string; excerpt?:string|null}[];
};
type Row={m:Fact; statements:string[]};
const activity=/^[\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,5}$/u;
const other=/\b(?:who|what|where|when|how|him|her|them|his|their|your|my|our|you|we|i|if|and|or|but|not|never|first|previous|last|next|today|tomorrow|yesterday|at|in|for|by|with)\b/;
const transfer=/,? and (?:where|which place|what place) did (?:i|we) (?:move|switch|reschedule) it(?: to)?$/;

// In a direct reminder question "based on what I told you" points to
// a previous account. Requiring this exact ending leaves stories, reported
// questions and quoted answers behind their ordinary speech filters.
export function bookingReminder(query:string) {
  return query.length<=300 && /^i (?:still )?have a reminder to book (?:my|our|the|an?) [\p{L}\p{M} -]+\. /iu.test(query)
    ? query.replace(/\. (?:based on (?:what i (?:last )?told you|my last update), )(?=do (?:i|we) still need (?:it|to|that reminder)\?$)/i,". ") : query;
}

// The appointment itself identifies the subject. A reminder to book
// something identifies the same subject, but cannot establish its status.
export function bookingQuestion(query:string,q:Inquiry):Question|undefined {
  if (!/\bbook(?:ed|ing)?\b/.test(q.full) || query.length>300 ||
      normalizeVoice(query).replace(/[.?]+(?= |$)/g,"")!==q.full) return;
  const ask=q.ask.replace(/ (?:at the moment|now|currently)$/,"");
  let subject:string|undefined, request:Question["request"]="place";
  if (q.setup) {
    if (!/^do (?:i|we) still need (?:it|to|that reminder)$/.test(ask)) return;
    subject=/^(?:i (?:still )?have|i've (?:still )?got) a reminder to book (?:my|our|the|an?) (.+)$/.exec(q.setup)?.[1];
    request="status";
  } else {
    const original=/^where did (?:i|we) (?:first|originally) book (?:my|our|the) (.+)$/.exec(ask.replace(transfer,""));
    const status=/^do (?:i|we) (?:still )?(?:have (?:my|our|the|an?) (.+) booked|need to book (?:my|our|the|an?) (.+))$/.exec(ask);
    if (original) {
      request=transfer.test(ask)?"move":"first";
      subject=original[1];
    } else if (status) {
      request="status";
      subject=status[1]??status[2];
    } else {
      subject=/^where (?:(?:did (?:i|we) (?:book|end up booking)|have (?:i|we) booked) (?:my|our|the) (.+)|is (?:my|our) (.+) booked)$/
        .exec(ask)?.slice(1).find(Boolean);
    }
  }
  if (subject && activity.test(subject) && !other.test(subject)) return {subject,request};
}

const caveat=/\b(?:not|never|no longer|wrong|mistake|unsure|doubt|error|lied|cancell?ed|called off|supposed|withdrawn|actually|incorrect|unsuccessful|wish|if|unless|maybe|perhaps|might|tentative|fictional|pretend|instead|or|but|joking|kidding|private|confidential)\b/;
const place=/^(?:the |The )?\p{Lu}[\p{L}\p{M}'’-]*(?: (?:of |the |& )?\p{Lu}[\p{L}\p{M}'’-]*){0,5}$/u;
const booked=/^(?:i|we)(?:'ve| have)? (?:now )?booked (?:my|our|the) /;
const moved=/^(?:i|we)(?:'ve| have)? (?:now )?(?:moved|switched|rescheduled) (?:my|our|the) /;
const completed=/^(?:my|our|the) (.+) is (?:done|finished|complete) (?:and )?(?:i've got|i have|we have) (?:nothing else booked|no further bookings?)$/;
const bookedFirst=/^(?:it's|it is|that was|this is) (?:my|our) first booking(?:$| and )/;

function evidence(q:Question,{m,statements}:Row) {
  const [source,another]=m.supports;
  if (normalizeVoice(m.subject)!==q.subject || another || source?.role!=="user" || source.author_id!=="alex" ||
      !source.excerpt || statements.length>2 || statements.some(s=>caveat.test(s)) ||
      normalizeVoice(source.excerpt).replace(/[.!]+(?= |$)/g,"")!==statements.join(" ")) return;
  const field=normalizeVoice(m.predicate.replaceAll("_"," "));
  const value=normalizeVoice(m.object);
  if (field==="booking status") {
    const account=statements.join(" ");
    if (/^(?:completed|done|finished) with no (?:further|more) bookings?$/.test(value) &&
        (completed.exec(account)?.[1]===q.subject || statements.length===2 && /^i (?:have|got) my [\p{L} -]+ now$/u.test(statements[0]) &&
          completed.exec(statements[1])?.[1]===q.subject))
      return "status";
    if (value==="waiting list with no booking" &&
        /^(?:i'm|i am|we are) (?:back )?on the waiting list for (?:my|our|the) (.+?)(?: and)? (?:i|we) have no booking(?: at the moment)?$/.exec(account)?.[1]===q.subject)
      return "status";
    if (value==="no booking" && /^(?:i|we) have no booking for (?:my|our|the) (.+)$/.exec(account)?.[1]===q.subject)
      return "status";
    return;
  }
  if (!/^(?:booked at|booking location|booking venue)$/.test(field) || !place.test(m.object) ||
      /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|noon|midnight)$/.test(value)) return;
  for (const line of statements) {
    // A second sentence must not silently reverse the first booking.
    if (statements.some(s=>s!==line && !bookedFirst.test(s) &&
        /\b(?:book\w*|reserv\w*|reschedul\w*|switch\w*|move\w*|chang\w*|call\w* off|fell through|dream\w*|made up|misremembered|mistaken|forget it)\b/.test(s))) continue;
    if (moved.test(line) && line.replace(moved,"").split(/ (?:when|because) /,1)[0]===q.subject+" to "+value) return "move";
    if (booked.test(line) && line.replace(booked,"")===q.subject+" at "+value ||
        /^(?:my|our) /.test(line) && line.replace(/^(?:my|our) /,"")===q.subject+" is booked at "+value)
      return statements.some(s=>bookedFirst.test(s))?"first":"place";
  }
}

// A cancellation can close both locations. The move remains a real
// change of venue only if its predecessor ended at that exact transition.
// An adjacent date, a correction or two independent reservations cannot
// fill a missing link in the history.
export function bookingFacts<T extends Row>(q:Question,rows:T[],replacedBy:(rows:T[],current:Fact)=>T[]) {
  const candidates=rows.map(row=>({row,kind:evidence(q,row)})).filter(c=>c.kind);
  if (q.request==="place" || q.request==="status") {
    const live=candidates.filter(c=>!c.row.m.historical);
    return live.length===1 && (q.request==="status" || live[0].kind!=="status") ? [live[0].row.m] : [];
  }
  const first=candidates.filter(c=>c.kind==="first" && !c.row.m.corrections?.length);
  if (first.length!==1) return [];
  const earlier=first[0].row;
  if (q.request==="first") return [earlier.m];
  const next=candidates.filter(({row,kind})=>{
    if (kind!=="move" || row.m.corrections?.length) return false;
    const before=replacedBy(rows,row.m);
    return before.length===1 && before[0]===earlier;
  });
  return next.length===1 ? [earlier.m,next[0].row.m] : [];
}
