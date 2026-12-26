import {completed,completedAction} from "./companion-questions.ts";
import {eventWord,verbRoot} from "./companion-bindings.ts";

export type Check = ((lines:readonly string[],passage:string)=>boolean) & {
  singleRecipient?:true; completeEvent?:true; requiresOriginal?:true; describes?:string;
  verifiedRole?:string; transaction?:"sale"|"loan"|"delivery"|"return"|"care"|"role"|"exchange";
};
// A masked quotation or an omitted clause must not supply a link
// between the narrator and an action in a later sentence.
export function completeReport(lines:readonly string[],passage:string) {
  const spoken=passage.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
  return spoken.replace(/[.!]$/,"")===lines.join(". ");
}
export const time=/ (?:(?:(?:the )?(?:day|morning|night|week)|just|right) )?(?:after|before|when|while|during|at|on|for) /;
export const article=/^(?:the|my|our|an?) /;
export const unspecified=/\b(?:someone|somebody|anyone|somewhere|something|anything|whatever|unknown|unspecified|unidentified|unnamed|no one|nobody|someone else)\b/;
export const vagueObject=/^(?:it|that|them|something|anything|nothing|things?|a few things|some stuff|(?:an?|the) (?:object|item|thing|noise|sound|message|note|word|name))$/;
export const words=(line:string):string[]=>line.match(/[\p{L}\p{N}'-]+/gu)??[];
const adverb=/^(?:had|just|then|also|first|finally|once|even|[a-z]+ly)$/;
export const unresolved=/\b(?:not|never|maybe|perhaps|probably|possibly|apparently|guess|unsure|mistaken|wrong|lied|joking|pretending|imagined|hope|hoped|wish|would|might|instead|forgot|thought|think|wonder|wondered|whether|if|retract)\b|n't\b/;
export const disavowed=/\b(?:i (?:was (?:wrong|mistaken)|lied|was joking|made (?:it|that) up|made up the reason|retract that)|maybe it was someone else)\b|^(?:it|that) was (?:actually|really) (?:a|an) /;
// A particle inside a hyphenated noun such as “stand-in” is part of
// the object. As a separate word it can introduce a new phrase.
export const plainObject=(s:string)=>/^[\p{L}]+(?:[- ][\p{L}]+)*$/u.test(s) && s.split(" ").length<=4 &&
  !/(?:^| )(?:i|we|they|it|that|them|this|me|you|us|him|her|myself|up|if|and|or|of|to|with|from|because|about|in|as|then|there|again)(?: |$)/.test(s);

// "My camera strap" is a different object from "my camera".
// Permit an action modifier or a clause boundary after the entire noun.
export function startsWithItem(phrase:string,item:string) {
  return phrase.startsWith(item) && /^(?:$| (?:at|in|into|on|onto|through|under|beneath|behind|inside|outside|above|below|beside|next|near|by|off|over|from|out|for|to|with|during|when|after|before|while|as|last|this|then|again|the (?:night|day|week|morning)|yesterday|today|just|right|back|home|because|since|so|due|and|or|but|getting|using|stuck|was|were|is|are|[a-z]+ly)\b)/.test(phrase.slice(item.length));
}

function sameAction(verb:string,word:string) {
  return completed(verb,word) || verb==="go" && word==="went" || verb==="get" && word==="got" ||
    verb==="catch" && word==="caught" || verb==="stand" && word==="stood" ||
    (verb.endsWith("ing") || completedAction(verb)) && verb===word ||
    verb.endsWith("ing") && (completedAction(word) && verbRoot(word)===verbRoot(verb) ||
      completed(verb.slice(0,-3),word) || completed(verb.slice(0,-3)+"e",word));
}

// A past-tense verb can be inside a denial, a rumor or a near miss.
// Limit the adverb check to the action itself. “I nearly missed the
// train and bought a coffee” still reports a completed purchase.
export function unconfirmedAction(lead:string) {
  if (/\b(?:almost|nearly|supposedly|reportedly|allegedly|falsely|wrongly|hypothetically)(?: (?:had|have|just|then|[a-z]+ly))*$/.test(lead)) return true;
  const frame=lead.split(/ (?:then|so|but) (?=(?:i|we) )/).at(-1)!;
  if (/\b(?:denied|doubted|denies|doubts|pretended|claimed|claims|rumou?rs?|(?:almost|nearly|falsely|wrongly|mistakenly) (?:thought|believed|said|reported|told|insisted))\b/.test(frame)) return true;
  // Hearing the bell is compatible with a later action. Hearing that
  // the action happened cannot establish it. The owner can recount a
  // report they made themselves, including who they told.
  const report=/(?:^| )(?:(i|we) )?(said|says|reported|recalled|remembered|heard|told(?: \S+){0,3})(?: that)? (i|we)\b/.exec(frame);
  return !!report && (report[2]==="heard" || report[1]!==report[3]);
}

// Match the action at the speaker, including a coordinated action
// without a second "I". A bystander in the first clause cannot supply
// the actor for a different subject in the second.
export function actions(lines:readonly string[],actor:string,verb:string) {
  return lines.flatMap((line,i)=>{
    // “I browsed, then bought” has an implicit subject. “I browsed
    // and Jo then bought” has an explicit one.
    const parts=words(line.replaceAll(", then "," and then "));
    return parts.flatMap((w,j)=>{
      const perfect=verb==="give" && w==="given" && /^(?:had|have)$/.test(parts[j-1]);
      if (!perfect && !sameAction(verb,w) && !(verb==="use" && w==="using")) return [];
      let k=j-(perfect?2:1);
      while (k>=0 && adverb.test(parts[k])) k--;
      if (verb.endsWith("ing") && /^(?:was|were)$/.test(parts[k])) k--;
      if (w==="using" || parts[k]==="and" || parts[k]==="but") {
        const first=parts.lastIndexOf(actor,k);
        // A later past action can disambiguate an unchanged form
        // ("I cut the fruit and gave ..."). It cannot establish tense alone.
        // "I nearly missed the bus and bought ..." still has one
        // subject. Do not skip a near miss on the requested verb.
        let start=first+1+Number(/^(?:almost|nearly)$/.test(parts[first+1]) && parts[first+2]==="missed");
        if (/^(?:finally|just)$/.test(parts[start])) start++;
        const initial=parts[start];
        // In "turned left and passed", "left" is a direction. A
        // second subject or another completed action still breaks the link.
        const direction=parts[start+1]==="left" && /^(?:turned|veered|faked|swerved)$/.test(initial);
        if (first>=0 && (completedAction(initial) || initial==="felt" || initial==="got" ||
            completedAction(w) && completed(initial,initial)) &&
            !parts.slice(start+(direction?2:1),k).some(p=>/^(?:they|he|she|we|i|but|while|when|after|before)$/.test(p) || completedAction(p))) k=first;
      }
      const before=parts.slice(0,k).join(" ");
      const lead=parts.slice(0,j).join(" ");
      const own=parts[k]===actor && !unresolved.test(lead) && !unconfirmedAction(lead) &&
        !disavowed.test(lines[i+1]??"");
      return [{i,own,before,lead,rest:parts.slice(j+1).join(" ")}];
    });
  });
}

// A named occasion in another sentence cannot override a different
// one on the action itself. Check the preposition as well as the name.
export const scene=/(?:^| )(at|on|for|in|during|after|before) (?:the|my|our) (.+)$/;
const journey=/\bon (?:the|my|our) way (.+)$/;
const boundary=/ (?:and|but|then|because) /;
const eventDay=/\bon ((?:[\p{L}-]+ ){1,2}day|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/u;

// Keep the nearest time phrase on the action. A separate activity
// following "and" cannot date it, but a list of items still can.
export const nextAction=(w:string)=>completedAction(w) || /^(?:ate|drank|got|sat|ran|slept|swam|flew|saw|met)$/.test(w);
export function timingClauses(line:string,rest?:string) {
  const text=words(line).join(" "),tail=rest && words(rest).join(" ");
  const split=tail && text.endsWith(" "+tail) ? text.length-tail.length : 0;
  const lead=text.slice(0,split).trim().split(/ (?:but|whereas|then|because) /).at(-1)!;
  const parts=words(text.slice(split));
  const end=parts.findIndex((word,i)=>/^(?:but|whereas|then|because|so)$/.test(word) ||
    word==="and" && (/^(?:i|we|he|she|they|then)$/.test(parts[i+1]) || nextAction(parts[i+1]) ||
      completedAction(parts[i+2]) || /^(?:it|them)$/.test(parts[i+2])));
  return [parts.slice(0,end<0?undefined:end).join(" "),lead];
}

const direction=(word:string)=>word==="before" || word==="after" ? word : "during";

// A month or season alone supplies no day. Full dates and relative
// days are compared separately at the two utterances by incidentTime.
// Leave names such as "March Lane" and "the spring fair" intact.
const calendarMarker=/\b(in|during|on|last|this|before|after) (?:the )?(?:(early|late) )?(january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|fall|autumn|winter|\d{4})(?: (?:of )?(\d{4}))?\b(?=$| (?:\d|[\p{L}-]+ sold |(?:i|we|the|my|our|at|on|in|when|while|after|before|during|for|from|with|to|and)\b))/u;
function calendarPeriod(q:string) {
  const asked=calendarMarker.exec(q);
  if (!asked || asked.index+asked[0].length!==q.length) return;
  const [,prep,part,name,year]=asked;
  const matches=(clauses:string[],next?:string)=>{
    const clarification=/^(?:it|that) was (.+)$/.exec(next??"")?.[1];
    if (clarification && calendarMarker.exec(clarification)?.[0]===clarification) clauses.push(clarification);
    for (const clause of clauses) {
      const stated=calendarMarker.exec(clause.replace(/\bin the month of /g,"in ")
        .replace(/\bon (\d{1,2})(?:st|nd|rd|th)? /g,"on "));
      if (!stated) continue;
      const [,link,detail,label,y]=stated;
      return direction(link)===direction(prep) && (!part || part===detail) && (!year || year===y) &&
        (eventWord(label)===eventWord(name) || name===y) && (!/^(?:last|this)$/.test(prep) || prep===link);
    }
    return false;
  };
  return {phrase:asked[0],matches};
}

// A shared subject cannot substitute for a different state or change.
// Keep short particles ("went out", "came on") and the direction of
// the link. "When" and "while" can both describe concurrent events.
function eventState(s:string) {
  const state=s.replace(/\b(?:had|just|still|already|finally|suddenly) /g,"")
    .replace(/\b(?:was|were|went|gone|came back|turned|stayed|remained) (?=(?:on|off|out)\b)/g,"");
  return words(state).map(eventWord).join(" ")+" ";
}

// "At the station the day we moved" has both a place and a time.
// Keep the whole identifying event, including particles and any
// prepositions inside it. A different day in the same story is no help.
const dated=/\b(?:(on|in|during|before|after|for|by|until|since|from) )?the (day|morning|afternoon|evening|night|week|weekend|month|year) (?:(before|after|when|that|of) )?((?:the|my|our|his|her|their) [\p{L}'-]+(?: .+)?|(?:it|i|we|they|he|she) .+)$/u;
const shiftedDate=/\b(?:yesterday|today|tomorrow|tonight|(?:next|following|previous|other) (?:day|morning|afternoon|evening|night|week|weekend|month|year)|(?:days?|weeks?|months?|years?) (?:later|earlier))\b/;
const unrelated=/^(?:for|by|until|since|from)$/;
export function relativePeriod(q:string) {
  const asked=dated.exec(q);
  if (!asked || unrelated.test(asked[1])) return;
  const named=asked[3]==="of" || /^(?:before|after)$/.test(asked[3]) &&
    /^(?:the|my|our|his|her|their) /.test(asked[4]) && !words(asked[4]).slice(2).some(nextAction);
  const expected=eventState(asked[4]);
  const matches=(line:string,rest?:string)=>{
    for (const clause of timingClauses(line,rest)) {
      const stated=dated.exec(clause);
      if (!stated) {
        if (shiftedDate.test(clause)) return false;
        continue;
      }
      // A named occasion has no verb. “The day of the fair” is
      // distinct from “the day after the fair” or “the day of the
      // fair meeting”. Preserve the complete name and time relation.
      if (named || stated[3]==="of") {
        const tail=stated[4].slice(asked[4].length);
        if (stated[3]!==asked[3] || !stated[4].startsWith(asked[4]) || shiftedDate.test(clause) ||
            tail && !/^ (?:i|we) (?:(?:had|just|finally) )?[\p{L}-]+$/u.test(tail)) return false;
      }
      return !unrelated.test(stated[1]) &&
        direction(stated[1])===direction(asked[1]) && stated[2]===asked[2] &&
        direction(stated[3])===direction(asked[3]) && eventState(stated[4]).startsWith(expected);
    }
    return false;
  };
  return {prefix:q.slice(0,asked.index).trimEnd(),matches,named};
}

// A named occasion can introduce the purchase or follow the item.
// Being on the way to a lesson does not attest "after my lesson".
function namedOccasion(q:string) {
  const asked=/^(before|during|after) (?:(the|my|our) )?(.+)$/.exec(q);
  if (!asked || !plainObject(asked[3])) return;
  const [,when,owner,name]=asked;
  // "After lunch" and "during choir practice" also need a time
  // relation. Leave longer clauses and verbs to the event reader.
  const parts=words(name);
  if (!owner && (parts.length>2 || parts.length===2 && (completedAction(parts[1]) || parts[0].endsWith("ing")))) return;
  const same=(article?:string)=>!owner || owner===(article??"the");
  return (line:string,rest?:string)=>{
    for (const clause of timingClauses(line,rest)) {
      for (const link of clause.matchAll(/\b(before|during|after) (?:(the|my|our) )?/g)) {
        const detail=clause.slice(link.index+link[0].length);
        if (!(detail+" ").startsWith(name+" ")) continue;
        if (link[1]!==when || !same(link[2])) return false;
        // An intended use has its own time ("to eat after class").
        if (/\b(?:for|to (?:eat|drink|use|wear|save|take|bring|give|send|share|enjoy|open)|while .+) $/.test(clause.slice(0,link.index))) return false;
        // "After rehearsal started" can still be during rehearsal.
        const tail=detail.slice(name.length);
        return !tail || /^ (?:i|we|at|in|on|near|by|for|from|with|and)\b/.test(tail) ||
          when==="before" && /^ (?:started|began)\b/.test(tail) ||
          when==="after" && /^ (?:(?:had )?(?:ended|finished)|was over)\b/.test(tail);
      }
      if (shiftedDate.test(clause)) return false;
      // A completed event can lead straight into the transaction.
      const ended=/^(?:once|when) (?:(the|my|our) )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day )?(.+?) (?:was over|(?:had )?(?:ended|finished)) (?:i|we) (?:just |finally )?[\p{L}-]+$/u.exec(clause);
      if (ended && ended[2]===name) return when==="after" && same(ended[1]);
    }
    return false;
  };
}

// “When … I entered the shop. I left with …” binds the outcome of
// that visit. Check both the place and time against the same sentence.
const shift=/\b(?:earlier|later|afterwards|soon|eventually|next|last|previous|yesterday|tomorrow|today|tonight|morning|evening|night|noon|[a-z]*day|weekend|week|month|year|ago|before|after|until|during|since|once|finally)\b/;
export const timeShift=(s:string)=>shift.test(s) || calendarMarker.test(s);

// An unqualified transaction can complete the speaker's visit in the
// preceding sentence. A stop that nearly made them miss an event
// puts that stop before it, only for the same visitor and place.
export function visitTiming(actor:string,place:string,prior:string,current:string) {
  if (!current.startsWith(actor+" ") || timeShift(current) ||
      /\b(?:when|while|at|from|into|in|on) /.test(current) || unresolved.test(prior)) return;
  const text=words(prior).join(" ");
  const visit=/\b(i|we) (?:stopped (?:at|by)|went to|arrived at|walked into|entered|visited) (.+)$/.exec(text);
  if (!visit || visit[1]!==actor || !(visit[2]+" ").startsWith(place+" ")) return;
  const lead=text.slice(0,visit.index).trim();
  const delayed=/^(i|we) (?:almost|nearly) missed ((?:the|my|our) .+) because$/.exec(lead);
  if (delayed?.[1]===actor) return "before "+delayed[2];
  if (/^(?:before|after|during) /.test(lead) && !/\b(?:and|but|then|because)\b/.test(lead)) return lead;
}

function priorVisit(prior:string,current:string) {
  const leaving=/^(i|we) left with /.exec(current);
  if (!leaving) return;
  const visit=/^(?:when|while|as) (.+?) (i|we) (?:went (?:over )?to|stopped at|arrived at|walked into|entered) ((?:the|my|our|an?) (?:[\p{L}-]+ ){0,3}[\p{L}-]+)$/u.exec(words(prior).join(" "));
  if (visit && leaving[1]===visit[2] && !shift.test(visit[3]) && plainObject(visit[3].replace(article,"")))
    return {event:eventState(visit[1]),place:visit[3]};
}

// An immediately preceding ongoing state can set up a direct action.
// A new date, place or event on the action itself takes precedence.
function continuesEvent(expected:string,prior:string,current:string,lead:string) {
  const [main,aside,more]=current.split(" while ");
  if (timeShift(current) || unresolved.test(prior+" "+current) ||
      /\b(?:from|at|into|on|in) /.test(main.split(/ (?:but|so|because) /,1)[0]) ||
      /\b(?:when|as) /.test(current) || more || aside && !/^(?:i|we) (?!was |were )/.test(aside)) return false;
  const state=words(prior).join(" ").replace(/ again$/,"");
  if (/^(?:i|we) [a-z]+$/.test(lead) && current.startsWith(lead+" ") &&
      /\b(?:was|were) (?:still )?(?:late|delayed|closed|open|broken|out|off|on|down|[a-z]+ing)$/.test(state))
    return eventState(state)===expected;
  return !aside && !/\bto /.test(main) && priorVisit(prior,current)?.event===expected;
}

const change=/^(?:opened|closed|broke|cracked|tipped|overturned|capsized|spilled|tore|ripped|froze|melted)$/;
function timedEvent(q:string) {
  const request=/\b(when|while|as|before|after) ((?:(?:the|my|our|his|her|their) [\p{L}'-]+|it) .+)$/u.exec(q);
  if (!request) return;
  const parts=words(request[2]);
  const verb=parts.findIndex((w,i)=>i>0 && (completedAction(w) || change.test(w) || /^(?:was|were|had|began|rang|rose|set)$/.test(w)));
  if (verb<1) return;
  const subject=eventState(parts.slice(0,verb).join(" ")),expected=eventState(request[2]);
  // Only certain changes allow “I opened the door” to attest “the
  // door opened”. Keep every noun modifier and the complete object.
  const caused=parts[0]!=="it" && verb===parts.length-1 && change.test(parts[verb])
    ? parts[verb]+" "+parts.slice(0,verb).join(" ") : undefined;
  return (clauses:string[],line:string,prior?:string)=>{
    for (const clause of clauses) {
      for (const m of clause.matchAll(/\b(when|while|as|before|after) /g)) {
        const text=clause.slice(m.index+m[0].length);
        const event=eventState(text);
        if (event.startsWith(subject)) return direction(m[1])===direction(request[1]) && event.startsWith(expected);
        if (caused && /^(?:i|we) /.test(text) && !/\b(?:when|while|as|before|after) /.test(clause.slice(0,m.index))) {
          const active=clause===clauses[1] ? text.replace(/ (?:(?:so|and) )?(?:i|we) [a-z]+$/,"") : text;
          if (active.replace(/^(?:i|we) /,"")===caused) return direction(m[1])===direction(request[1]);
        }
        // The main event can also precede "while I ...".
        if (direction(m[1])==="during" && direction(request[1])==="during" &&
            /^(?:i|we) /.test(event) && eventState(clause.slice(0,m.index))===expected) return true;
      }
    }
    return !!prior && direction(request[1])==="during" && continuesEvent(expected,prior,line,clauses[1]);
  };
}

export function simultaneous(q:string) {
  const period=calendarPeriod(q),event=timedEvent(q);
  const named=!period && !event && namedOccasion(q);
  const occasion=/\b(?:when|while) (?:i|we) (.+)$/.exec(q)?.[1];
  const hints=words(occasion??"").filter(w=>w.length>3).map(eventWord);
  const sequence=occasion && /^(\S+)/.exec(occasion)?.[1];
  const setting=scene.exec(q);
  const route=journey.exec(q)?.[1],day=eventDay.exec(q)?.[1];
  return (lines:readonly string[],index:number,rest?:string)=>{
    const visit=index && q.startsWith("at ") && priorVisit(lines[index-1],lines[index]);
    if (visit && visit.place!==q.slice(3)) return false;
    if (named) return named(lines[index],rest);
    if (period || event) {
      const clauses=timingClauses(lines[index],rest);
      if (period && !period.matches(clauses,lines[index+1]) || event && !event(clauses,lines[index],lines[index-1])) return false;
      if (period && setting?.[0].trim()===period.phrase) return true;
    }
    if (sequence && lines[index].split(/ (?:before|after) (?:i|we) /).slice(1)
        .some(t=>t.split(" ")[0]===sequence)) return false;
    if (hints.some(hint=>!words(lines[index]).some(w=>eventWord(w)===hint) &&
        lines.some((s,j)=>j!==index && words(s).some(w=>eventWord(w)===hint)))) return false;
    // “On my way” can describe the same journey as “on the way”.
    // Its direction and any stated origin still have to match. A second
    // journey following the purchase verb takes priority over a lead-in.
    if (route) {
      const tail=rest?.split(boundary,1)[0];
      const trip=journey.exec(tail??"") ?? journey.exec(words(lines[index]).join(" ").split(boundary,1)[0]);
      return !!trip && (trip[1]+" ").startsWith(route+" ");
    }
    if (day) {
      const line=" "+words(lines[index]).join(" ")+" ";
      if (["before","after","for"].some(p=>line.includes(" "+p+" "+day+" "))) return false;
    }
    if (!setting || !plainObject(setting[2])) return true;
    const prep=setting[1],name=setting[2];
    // An explicit venue on the second action takes precedence over
    // the one on the first. Otherwise allow a shared scene.
    const tail=rest?.split(boundary,1)[0];
    const current=tail?.includes(" "+prep+" ") ? tail :
      visit ? timingClauses(lines[index])[0] : words(lines[index]).join(" ");
    const clause=" "+current.split(boundary,1)[0]+" ";
    if (clause.includes(" "+setting[0].trimStart()+" ")) return true;
    if (/^(?:before|after|during)$/.test(prep)) {
      if (clause.includes(" "+prep+" "+name+" ")) return true;
      if (["before","after","during"].some(p=>p!==prep &&
          ["","the ","my ","our "].some(prefix=>clause.includes(" "+p+" "+prefix+name+" ")))) return false;
    }
    // "On the kitchen table" can identify the requested table.
    if (/^(?:in|on|at)$/.test(prep)) {
      const local=clause.split(" "+prep+" ")[1];
      if (local && /^(?:the|our|my) [\p{L}-]+ /u.test(local) &&
          local.split(" ").slice(2).join(" ").startsWith(name+" ")) return true;
    }
    if (clause.includes(" "+prep+" ")) {
      // "Before our team finished the relay" can be a more specific
      // rendering of "before the relay" on the requested action.
      const actual=clause.split(" "+prep+" ")[1];
      return !!rest && (/^(?:before|after|during)$/.test(prep) && actual.includes(" "+name+" ") ||
        prep==="for" && actual.startsWith("the "+name.split(" ").at(-1)+" of "));
    }
    return !clause.includes(" "+name+" ") || !/\b(?:before|during|after|for|at|on|in) (?:the|my|our|an?) /.test(clause);
  };
}

// A complete report may retract its opening claim or locate the incident
// inside a performance. A real action before a play or at a workshop is
// still eligible. Check both two-part forms, even a short story title.
const reenacted=/\b(?:in|inside|from) (?:an?|the|my|our|this|that) (?:(?:imagined|made-up|fictional|pretend|short|improv|training) )?(?:daydream|dream|nightmare|fantasy|imagination|play|script|screenplay|scene|skit|novel|film|movie|tv show|(?:online |computer |video )?game|story|fairy tale|piece of fiction|training exercise)\b(?! (?:club|conference|workshop|festival|class|convention|theater|theatre|studio|school|arcade|area|room|museum|lab|set)\b)/;
const imaginary=/\b(?:in (?:my|our) head|(?:it|that|this) was (?:pure |just )?(?:fantasy|fiction)|and (?:then )?(?:(?:i|we) )?woke up)(?:[.!?]|$)/;
const travelStory=/\b(?:visit|journey|trip|walk|hike|ride|voyage|flight) (?:to|at|on|in) (?:the|a) (?:[a-z-]+ ){1,3}in (?:a|the|my|our) book(?:[.!?]|$)/;
const performed=/[.!?,;] (?:i was|we were) (?:only |just )?(?:acting|pretending|guessing(?: about [\p{L}' -]+)?)(?:[.!?]|$)/u;
// Omit clearly imagined scenes before counting possible answers. An
// actual correction or denial must still be able to block a selection.
export function imaginedIncident(text:string) {
  return reenacted.test(text) || imaginary.test(text) || travelStory.test(text) || performed.test(text);
}
