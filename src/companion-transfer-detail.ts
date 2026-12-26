import {relation} from "./companion-bindings.ts";
import {article,plainObject,startsWithItem,timeShift,timingClauses,unresolved,words} from "./companion-event-actions.ts";

// "The last of my coffee" can be a last bag of that coffee. The
// position belongs to the requested contents, never just a container.
export function portionOf(topic:string) {
  const portion=/^the (first|last|rest|remainder) of ((?:my|our|the) .+)$/.exec(topic);
  if (!portion || !plainObject(portion[2].replace(article,""))) return;
  return (thing:string)=>{
    const stated=/^the (?:very )?(first|last|rest|remainder) (?:[\p{L}-]+ )?of (.+)$/u.exec(thing);
    if (!stated || stated[1]!==portion[1]) return false;
    const contents=stated[2].split(/ (?:and|so|went|while|when) /,1)[0];
    return startsWithItem(contents,portion[2]);
  };
}

// “My spare set of studio keys” and “the spare keys to my studio”
// can identify the same objects. Preserve the whole place, plurality,
// any explicit owner, and whether an extra set was requested.
export function keySet(topic:string) {
  const request=/^(the|my|our|an?) (?:(spare|extra) )?set of (?:(spare|extra) )?(.+) keys$/.exec(topic);
  if (!request || !plainObject(request[4])) return;
  const place=request[4],spare=request[2] || request[3];
  const conflict=(owner:string)=>/^(?:my|our)$/.test(request[1]) &&
    /^(?:my|our|his|her|their|your)$/.test(owner) && owner!==request[1];
  return (thing:string,reference?:string)=>{
    if (/^(?:it|them)$/.test(thing)) {
      if (!reference || unresolved.test(reference) || /\b(?:and|or|but|another)\b/.test(reference)) return false;
      const prior=/\b(?:the|my|our|an?|these|those|this|that|his|her|their|your) .+$/.exec(reference)?.[0];
      if (!prior || thing==="it" && !prior.includes(" set of ")) return false;
      thing=prior;
    }
    const item=/^(the|my|our|an?|these|those|this|that|his|her|their|your) (?:(spare|extra) )?(?:set of )?(?:(spare|extra) )?(.+)$/.exec(thing);
    if (!item || conflict(item[1]) || spare && !(item[2] || item[3])) return false;
    const linked=/^keys (?:to|for) (the|my|our|an?|his|her|their|your) (.+)$/.exec(item[4]);
    if (linked) return !conflict(linked[1]) && startsWithItem(linked[2],place);
    const compact=place+" keys";
    return startsWithItem(item[4],compact) && !/^ to (?:the|my|our|his|her|their|your) /.test(item[4].slice(compact.length));
  };
}

// The same narrow paraphrase must explain both a timing match and
// a missing term when two accounts compete.
export function renovationWord(occasion:string,actor:string,spoken:string) {
  const work=/^(before|after) the (.+?) (remodel|renovation)$/.exec(occasion);
  const stated=/ (before|after) (i|we) (?:redid|renovated|remodelled|remodeled) the (.+)$/.exec(spoken);
  if (work && stated && plainObject(work[2]) && work[1]===stated[1] && work[2]===stated[3] && actor===stated[2])
    return work[3];
}

// A stage direction qualifies only its own action. An actor's role
// can instead identify the recipient of a real gift.
const performance=/ (?:in|as part of) (?:a|the|my|our) (?:rehearsal of (?:a|the|my|our) )?(?:play|script|film|movie|novel|screenplay)$/;
export function performedHandoff(rest:string) {
  const source=performance.exec(rest);
  if (!source || /\b(?:actor|actress|director|producer|performer|who .+)$/.test(rest.slice(0,source.index))) return false;
  return performance.test(timingClauses(rest)[0]);
}

// A recipient can use the object somewhere else, or months later.
// Stop at that purpose without mistaking “to Alice” for “to use”.
export function handoffClause(line:string,rest:string,names:readonly string[]) {
  const text=line.replaceAll(", then "," and then ");
  const [action,lead]=timingClauses(text,rest);
  const parts=words(action);
  const end=parts.findIndex((word,i)=>{
    if (word==="for") return !parts.includes("to",i+1);
    if (word!=="to") return false;
    const next=parts[i+1];
    // “Got to present” is the handoff itself. In “the person I
    // gave it to before dinner” the time follows the final “to”.
    if (parts[i-1]==="got" && next==="present" || /^(?:before|after|during|at|in|on|when)$/.test(next)) return false;
    return next && !names.includes(next) && !relation.test(next) &&
      !/^(?:the|an?|my|our|their|your|his|her|him|them|another)$/.test(next);
  });
  const local=end<0 ? action : parts.slice(0,end).join(" ");
  // "Then" normally separates the scenes. A named task concluded
  // just before "then" can also date a transfer by the same actor.
  const before=/^[a-z]+$/.test(lead) && text.includes(" and then ")
    ? words(text).join(" ").slice(0,-rest.length).trim() : lead;
  return {lead:before,local,report:(lead+" "+local).trim()};
}

// “For the concert” describes this handoff. A reason attached to a
// second action (even one in the same sentence) cannot supply it.
export function handoffPurpose(question:string,actor:string) {
  const purpose=/ to for (.+)$/.exec(question)?.[1];
  if (!purpose || !plainObject(purpose.replace(article,""))) return;
  const phrase="for "+purpose;
  const equivalent=purpose==="the solar eclipse" ? "for the eclipse of the sun" :
    purpose==="the lunar eclipse" ? "for the eclipse of the moon" : undefined;
  return (line:string,rest:string)=>{
    const [action,lead]=timingClauses(line,rest);
    const reason=action.indexOf(" for ");
    if (reason>=0) {
      const transfer=action.slice(0,reason);
      if (/\bto (?:give|pass|take|keep|wear|use|bring|hand|share|send|sell|leave)\b/.test(transfer)) return false;
      const detail=action.slice(reason+1);
      return startsWithItem(detail,phrase) || !!equivalent && startsWithItem(detail,equivalent);
    }
    const front=phrase+" "+actor+" ";
    if (lead.startsWith(front) && /^(?:(?:just|had|finally|then) )*[a-z]+$/.test(lead.slice(front.length))) return true;
    if (!lead && action.startsWith(front) && !/\b(?:and|but|then)\b/.test(action)) return true;
    // “Jo had an interview and I lent her ...” can identify a
    // purpose when the named participant is the only antecedent.
    const need=/ had (?:an?|the) ([\p{L}-]+) (?:and|so) (i|we) [a-z]+$/u.exec(lead);
    return !!need && actor===need[2] && purpose==="the "+need[1] &&
      /^(?:him|her|them) /.test(action);
  };
}

// The event can end immediately before the transfer. Read only the
// lead of the same action, and defer to any explicit time on the item.
export function handoffBoundary(occasion:string,actor:string,lead:string,local:string) {
  const asked=/^(before|after) (.+)$/.exec(occasion);
  if (!asked || !lead || timeShift(local)) return false;
  const [,when,event]=asked;
  const before=lead.replace(/(?: (?:had|just|finally))* [a-z]+$/,"");
  const preface=before.endsWith(" "+actor) ? before.slice(0,-actor.length-1) : "";
  if (when==="before") {
    const leaving=/^(?:just |right )?before (i|we) (?:left|departed|set off) for (.+)$/.exec(preface);
    return !!leaving && leaving[1]===actor && leaving[2]===event;
  }
  const home=/^(?:after|once|when) (i|we) (?:returned|(?:came|got) (?:home|back)) from (.+)$/.exec(preface);
  if (home) return home[1]===actor && home[2]===event;
  const end=/^(.+?) (?:was over|(?:had )?(?:ended|finished)) (?:(?:by|at) (?:dawn|sunrise|noon|midday|dusk|sunset|midnight|(?:1[0-2]|[1-9]) ?[ap]m) )?(?:and|so)$/.exec(preface);
  if (end) return end[1]===event;
  const last=/^after the (?:last|final) (?:game|round|session|match|set) of (.+)$/.exec(preface);
  if (last) return last[1]===event;
  // “My speech at the banquet” can be called “my banquet speech”.
  const completed=/^(i|we) (?:finished|completed|got through|wrapped up) (.+?)(?: without [a-z]+ing| by [a-z]+ing (?:the|my|our) [\p{L}-]+)? and(?: then)?$/u.exec(preface || before);
  if (!completed || completed[1]!==actor) return false;
  const place=/^(the|our|my) (.+?) at the (.+)$/.exec(event);
  return completed[2]===event || !!place && plainObject(place[2]) && plainObject(place[3]) &&
    completed[2]===place[1]+" "+place[3]+" "+place[2];
}

// Arriving and leaving can involve the same place, people and object.
// Keep the event with the handoff itself and preserve its subject.
export function travelHandoff(ask:string) {
  const travel=/\b(?:when|as) ((?:i|we) (?:left|departed from|arrived (?:at|on|in)|reached|returned to|got to) (?:the|our|my) (.+))$/.exec(ask);
  if (!travel || !plainObject(travel[2])) return;
  const when=["when ","as ","on the day ","the day "].map(prefix=>prefix+travel[1]);
  return (line:string,rest:string)=>{
    const text=words(line).join(" ");
    const tail=words(rest).join(" ").split(/ (?:and|but|so|because|then|while) /,1)[0];
    const phrase=when.find(phrase=>tail.endsWith(" "+phrase));
    // A plan to use the item on departure has its own time.
    const action=phrase ? tail.slice(0,-phrase.length).trim() : tail;
    if (/\b(?:after|before|until|since|when|while|during|as|later|instead|day|for|to (?:use|wear|give|pass|open|take|keep|read|send))\b/.test(action)) return false;
    if (phrase) return true;
    return when.some(prefix=>text.startsWith(prefix+" ") &&
      /^(?:i|we) (?:gave|handed|passed|sent|posted|mailed|lent|loaned|donated|gifted) /.test(text.slice(prefix.length+1)));
  };
}

// A name on a package is stronger evidence than an intended destination.
// Require the addressing and dispatch of the same item by the same person.
// Return the name for the caller's attribution check, never for display.
export function addressee(ask:string) {
  const request=/^whose name was on (?:the (?:address )?label (?:on|of) )?((?:the|my|our) .+?) (i|we) (sent|mailed|shipped|posted)( (?:in|on) .+)?$/.exec(ask);
  if (!request) return;
  const [,item,actor,verb,when=""]=request;
  const subject=item.replace(article,""),[container,contents,other]=subject.split(" of ");
  if (!/\b(?:parcel|package|box|packet|envelope|card|postcard|letter|invitation)$/.test(container)) return;
  if (!plainObject(container) || other!==undefined || contents!==undefined && !plainObject(contents)) return ()=>undefined;
  const period=when.trim();
  return (line:string)=>{
    let statement=words(line).join(" ");
    if (period) {
      if (statement.startsWith(period+" ")) statement=statement.slice(period.length+1);
      else if (statement.endsWith(when)) statement=statement.slice(0,-when.length);
      else return;
    }
    if (!statement.startsWith(actor+" ")) return;
    statement=statement.slice(actor.length+1);
    const linked=/^addressed (.+?) to (.+?) and (sent|mailed|shipped|posted) it(?: off)?(?: from (?:the|a|our|my) ((?:[\p{L}-]+ ){0,2}post office|depot|shop)(?: (?:by|near) (?:work|home))?)?$/u.exec(statement);
    const mailed=/^(sent|mailed|shipped|posted) (.+?) addressed to (.+)$/.exec(statement);
    if (!linked && !mailed) return;
    const sent=linked ? linked[3] : mailed![1];
    if (verb!=="sent" && sent!==verb) return;
    const thing=linked ? linked[1] : mailed![2];
    const name=linked ? linked[2] : mailed![3];
    if (thing.replace(article,"")!==subject || /\b(?:but|or|then|instead|after|before|later|next)\b/.test(statement) ||
        /\b(?:and|to|for|from|by|at|on|in|via|with)\b/.test(name)) return;
    return name;
  };
}

// A numbered point on a route must belong to this handoff. Mentioning
// the distance of the race, or seeing the same runner earlier, cannot
// put a different handoff at this marker.
function marker(label:string) {
  const direct=/^(?:the )?(mile|kilomet(?:er|re)|km)(?: marker)? ([\da-z]+)$/.exec(label);
  const reversed=/^(?:the )?([\da-z]+)[- ](mile|kilomet(?:er|re)|km) (?:mark|marker)$/.exec(label);
  if (!direct && !reversed) return;
  const unit=direct ? direct[1] : reversed![2],number=direct ? direct[2] : reversed![1];
  if (/^(?:\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/.test(number))
    return (unit==="mile" ? "mile" : "km")+" "+number;
}

export function routeHandoff(ask:string) {
  const request=/^(who|which (?:runner|cyclist|rider|walker)) did (i|we) (pass|hand|give) ((?:the|my|our|an?) .+?) to at (.+)$/.exec(ask);
  if (!request) return;
  const [,field,actor,action,topic,place]=request;
  const wanted=marker(place);
  if (!wanted) return;
  const role=field.split(" ")[1],item=topic.replace(article,"");
  if (!plainObject(item)) return ()=>undefined;
  const verb=action==="give" ? "gave" : action==="hand" ? "handed" : "passed";
  return (line:string)=>{
    const text=words(line).join(" ");
    const observed=/^(i|we) (?:saw|spotted|watched) (?:(?:my|our) (?:friend|teammate) )?([\p{L}-]+) (running|cycling|riding|walking) (?:past|by|at) (.+?) and (handed|passed|gave) (?:her|him|them) (.+)$/u.exec(text);
    if (observed) {
      const [,giver,name,motion,point,gave,object]=observed;
      const activity=motion==="running"?"runner":motion==="cycling"?"cyclist":motion==="walking"?"walker":"rider";
      if (giver!==actor || gave!==verb || role && activity!==role || marker(point)!==wanted) return;
      if (object.replace(article,"").replace(/ (?:over|across|through) (?:the|a) (?:fence|rail|barrier|rope|gate)$/,"")===item) return name;
      return;
    }
    const first=/^at (.+?) (i|we) (.+)$/.exec(text);
    const last=/^(i|we) (.+) at (.+)$/.exec(text);
    if (first ? marker(first[1])!==wanted || first[2]!==actor : !last || marker(last[3])!==wanted || last[1]!==actor) return;
    const handoff=first ? first[3] : last![2];
    if (!handoff.startsWith(verb+" ")) return;
    const tail=handoff.slice(verb.length+1);
    const pair=/^(.+?) to (.+)$/.exec(tail);
    const reverse=/^(.+?) ((?:the|my|our|an?) .+)$/.exec(tail);
    if (!pair && !reverse || (pair ? pair[1] : reverse![2]).replace(article,"")!==item) return;
    const label=pair ? pair[2] : reverse![1];
    const named=/^(?:(?:the|a|our|my) )?(runner|cyclist|rider|walker) (?:(?:called|named) )?([\p{L}-]+)$/u.exec(label);
    if (named) return !role || role===named[1] ? named[2] : undefined;
    if (!role && /^[\p{L}-]+$/u.test(label)) return label;
  };
}
