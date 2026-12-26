import {article,plainObject,relativePeriod,startsWithItem,timingClauses,timeShift,unresolved,words} from "./companion-event-actions.ts";

// A question from the recipient's point of view may name the owner
// instead of the sender. Carry the full object and each circumstance
// through to the original action. Do not substitute a topical match.
type Frame={
  actor:string; verb:"give"|"send"|"hand"|"pass"|"lend"|"leave"|"wire"|"forward"|"award"|"receive"|"surprise";
  topic:string; role?:string; named?:boolean; setting?:string; occasion?:string;
  owned?:"got"|"received"; activity?:string;
  introduced?:(before:string,thing:string)=>boolean;
};
const reminder=/^(?:(?:do|can|could) you (?:remember|recall|remind me)|remind me|did (?:i|we) (?:ever )?tell you) /;
const date=/^(?:in|on) [a-z]+$/;
const specificRole=(role:string)=>/^(?:person|one)$/.test(role)?undefined:role;
const plural=(topic:string)=>/[^s]s$/.test(topic) && !/\b(?:atlas|bus|gas|canvas|news|series)$/.test(topic);
const safe=(text:string)=>plainObject(text.replace(article,"")) && !/\b(?:for|after|before|while|when|during|at|in|by|from|on|over|back|there)\b/.test(text);
const send=/^who (?:did (i|we) (send|give|lend|hand|pass|wire|forward)|(i|we) (sent|gave|lent|handed|passed|wired|forwarded)) ((?:the|my|our|an?) .+?) to(?: (.+))?$/;
const past={sent:"send",gave:"give",lent:"lend",handed:"hand",passed:"pass",wired:"wire",forwarded:"forward"} as const;
const medium=/^(?:(?:by|via) (?:email|text|mail|post|courier)|on (?:an?|the) (?:flash drive|memory stick|usb drive|disc|disk)|from (?:my|our) (?:work|personal) (?:email|account))$/;
const itemGift=/^as (?:a|an) (?:gift|present)$/;

// A follow-up can ask about a unit of something introduced in the
// question. Require the same item, speaker and preparation. "One"
// alone cannot establish which set it came from.
function preparedTransfer(ask:string):Frame|undefined {
  const made=/^(i|we) (?:remember|recall) (baking|making|preparing|packing|cooking) (?:extra|spare) (.+?) (on [a-z]+day)\. who did (i|we) (give|hand|pass) the (?:extra|spare) ([\p{L}-]+) to$/u.exec(ask);
  if (made && made[1]===made[5] && safe(made[3])) {
    const [,actor,action,product,day,,,unit]=made;
    const past={baking:"baked",making:"made",preparing:"prepared",packing:"packed",cooking:"cooked"} as const;
    const topic=unit+" of "+product;
    const expected=actor+" "+past[action as keyof typeof past]+" extra "+topic+" "+day;
    return {actor,verb:made[6] as "give"|"hand"|"pass",topic,introduced:(before,thing)=>
      thing==="it" && before.replace(/ (?:an? )?(?:extra|spare) /," extra ")===expected};
  }
  const copies=/^(i|we) (?:used to have|had|owned) ([\p{L}0-9-]+) copies of (?:that|the) (.+?)\. who (?:got|received) the one (i|we) passed on$/u.exec(ask);
  if (copies && copies[1]===copies[4] && safe(copies[3])) {
    const [,actor,count,topic]=copies;
    return {actor,verb:"pass",topic,introduced:(before,thing)=>{
      const set=/^(i|we) (?:used to have|had|owned) ([\p{L}0-9-]+) copies of (?:the same|the|that) (.+?)(?: until (i|we))?$/u.exec(before);
      return thing==="one on" && !!set && set[1]===actor && (!set[4] || set[4]===actor) && set[2]===count && set[3]===topic;
    }};
  }
}

export function framedTransfer(ask:string):Frame|undefined {
  if (ask.length>220 || unresolved.test(ask)) return;
  if (ask.includes(". ")) return preparedTransfer(ask);
  const place=/^remember (?:our|my|the) (?:trip|visit) to ((?:the|my|our) [\p{L} -]+)\? (who borrowed .+) there$/u.exec(ask);
  const front=/^((?:at|in|during|when|before|after) [^,]+), (.+)$/.exec(ask);
  const q=(place?.[2]??front?.[2]??ask).replace(reminder,"");
  const occasion=place ? "at "+place[1] : front?.[1];
  const trip=/^who borrowed ((my|our) .+?) that time ((?:i|we) went [\p{L}-]+ing(?: for the (?:week|weekend|morning|afternoon|night|day))?)$/u.exec(q);
  if (trip && !occasion && safe(trip[1]))
    return {actor:trip[2]==="my"?"i":"we",verb:"lend",topic:trip[1],activity:trip[3],occasion:"when "+trip[3]};
  const loan=/^(?:who(?: was it(?: that)?)?|which ([\p{L}-]+)) borrowed ((my|our) .+?)(?: ((?:for|in|at|during|on|while|when) .+))?$/u.exec(q);
  if (loan && (occasion || loan[1] || q.startsWith("who was it") || /^(?:in|while|when) /.test(loan[4]??""))) {
    const [,role,topic,owner,setting]=loan;
    if (safe(topic) && (!setting || !/\b(?:and|or|but|from|to)\b/.test(setting)))
      return {actor:owner==="my"?"i":"we",verb:"lend",topic,role:specificRole(role),named:!!role,setting,occasion};
  }
  const name=/^(?:(?:what(?: was| is|'s)|of) )?the name of the ([\p{L}-]+) (?:(?:who|whom|that) )?(i|we) (lent|handed|passed|sent|gave) ((?:my|the|our|an?) .+?) to ((?:before|after) .+)$/u.exec(q);
  if (name && safe(name[4]) && safe(name[5].split(" ").slice(1).join(" ")))
    return {actor:name[2],verb:past[name[3] as keyof typeof past],topic:name[4],role:specificRole(name[1]),named:true,setting:name[5],occasion};
  // "Who got it from us?" permits either a completed sale or a
  // gift, but a question about a gift alone cannot use a sale.
  const source=/^((?:the|my|our) .+?) from ((?:my|our|the) .+?), who (?:got|received) it from (me|us)$/.exec(q);
  if (source && safe(source[2]) && source[1].split(" of ").every(safe))
    return {actor:source[3]==="me"?"i":"we",verb:"receive",topic:source[1],setting:"at "+source[2]};
  const award=/^which ([\p{L}-]+) (?:got|received) ((?:the|my|our|an?) .+?) (i|we) awarded (for (.+))$/u.exec(q);
  if (award && safe(award[2]) && safe(award[5]))
    return {actor:award[3],verb:"award",topic:award[2],role:award[1],setting:award[4],occasion};
  const recipient=q.replace(/^who (?:wound up with|ended up (?:getting|with)) /,"who got ");
  const away=/^who (?:got|received) ((?:my|our|the|an?) .+?) (i|we) gave away(?: ((?:at|on|in|during) .+))?$/.exec(recipient);
  if (away && (occasion || q!==recipient) && safe(away[1])) return {actor:away[2],verb:"give",topic:away[1],setting:away[3],occasion};
  const owned=/^who (got|received) ((my|our) .+?) ((?:at|on|during|from) .+)$/.exec(recipient);
  if (owned && safe(owned[2]) && safe(owned[4].split(" ").slice(1).join(" ")))
    return {actor:owned[3]==="my"?"i":"we",verb:owned[1]==="received"?"send":"give",topic:owned[2],setting:owned[4],owned:owned[1] as "got"|"received",occasion};
  // A present, a visit or an adjective on the item need not mean
  // the speaker surprised the recipient on the requested occasion.
  const surprise=/^who did (i|we) surprise with ((?:the|my|our|an?) .+?)(?: ((?:on|before|after|at|during) .+))?$/.exec(q);
  if (surprise && safe(surprise[2]) && !/\b(?:and|or|but|to)\b/.test(surprise[3]??""))
    return {actor:surprise[1],verb:"surprise",topic:surprise[2],setting:surprise[3],occasion};
  const care=/^who did (i|we) leave ((?:the|my|our|an?) .+?) with (over (?:the )?(?:winter|spring|summer|fall|autumn|holiday|school) (?:break|holidays?|vacation))$/.exec(q);
  if (care && safe(care[2])) return {actor:care[1],verb:"leave",topic:care[2],setting:care[3],occasion};
  const direct=send.exec(q);
  if (!direct) return;
  const [,first,infinitive,second,action,item,setting]=direct;
  const actor=first??second,verb=first ? infinitive as Frame["verb"] : past[action as keyof typeof past];
  if (verb==="wire") {
    const money=/^(?:the|my|our) (?:money|payment|funds|cash)(?: for (.+))?$/.exec(item);
    if (money && (!money[1] || safe(money[1])) && !setting) return {actor,verb,topic:item,occasion};
    return;
  }
  if (verb==="send" && !setting && item.endsWith(" back") && safe(item.slice(0,-5)))
    return {actor,verb,topic:item.slice(0,-5),setting:"back",occasion};
  // "The bag with the books" requires the contents in addition to
  // the bag. A different set of contents at the same place is a miss.
  const filled=item.split(" with ");
  if (filled.length===2 && filled.every(safe) &&
      (!setting || /^(?:at|in|on|during|before|after) /.test(setting) && safe(setting.slice(setting.indexOf(" ")+1))))
    return {actor,verb,topic:item,setting,occasion};
  if (!safe(item)) return;
  const purpose=setting && /^for (?:that|the|an?) (.+?) ((?:at|by|near) (?:the|my|our) (.+))$/.exec(setting);
  if (purpose && !occasion && safe(purpose[1]) && safe(purpose[3]))
    return {actor,verb,topic:item,setting:"for the "+purpose[1],occasion:purpose[2]};
  if (setting ? medium.test(setting) || itemGift.test(setting) || relativePeriod(setting)?.prefix==="" : /^did (?:i|we) (?:ever )?tell you /.test(ask))
    return {actor,verb,topic:item,setting,occasion};
}

// Ignore an intended use and a subsequent action, even when
// only the intended use repeats the requested date.
function handoffText(tail:string,names:readonly string[]) {
  const purpose=/ to ([\p{L}-]+)(?= )/gu;
  for (const mark of tail.matchAll(purpose)) {
    if (/^(?:the|my|our|an?)$/.test(mark[1]) || names.includes(mark[1])) continue;
    return tail.slice(0,mark.index);
  }
  return tail;
}

function atAction(phrase:string,frame:Frame,tail:string,lead:string,names:readonly string[]) {
  const {actor,setting}=frame;
  // The first date beside the action wins over a scene introduction.
  const period=relativePeriod(phrase);
  if (period) return period.matches((lead+" "+tail).trim(),tail);
  if (phrase==="back") return /^(?:back |.+ back to )/.test(tail);
  if (date.test(phrase) && timeShift(phrase) && timeShift(tail)) {
    const first=tail.match(/\b(?:before|after|in|during|on) [a-z]+\b/g)?.find(s=>timeShift(s));
    if (first && first!==phrase) return false;
  }
  if (frame.verb==="surprise" && phrase.startsWith("on their ") && names.filter(Boolean).length===1)
    tail=tail.replace(/ on (?:his|her) /," on their ");
  if (setting?.startsWith("for the ")) tail=tail.replace(/ for (?:that|an?) /," for the ");
  const detail=phrase.replace(/^when (?:our|my) /,"when the ");
  const normalize=(text:string)=>text.replace(/\bwhen (my|our) /, (s,owner)=>phrase.startsWith("when "+owner+" ") ? "when the " : s);
  const local=normalize(tail),start=normalize(lead);
  const index=(" "+local+" ").indexOf(" "+detail+" ");
  if (index>=0) {
    const prefix=local.slice(0,index).trimEnd();
    if (/\b(?:and|then|but|because|so)\b/.test(prefix) ||
        /\bfor /.test(prefix) && !(setting && prefix.endsWith(" "+setting))) return false;
    return !index && !lead || startsWithItem(local.slice(index),detail);
  }
  const other=setting && phrase!==setting ? tail.replace(" "+setting,"") : tail;
  return start.startsWith(detail+" "+actor+" ") && !/\b(?:at|on|during|while|when|before|after|for|by|near|in|as|from) /.test(other);
}

// A second transfer can omit either the object or the verb.
// Keep corrections and elliptical alternatives in the original report.
export function singleExchange(lines:readonly string[],frame?:Frame) {
  if (frame?.owned && lines.some(s=>/\b(?:undelivered|undeliverable|lost in transit|failed to arrive|returned to sender)\b/.test(s))) return false;
  if (frame?.verb==="leave" && lines.join(" ").match(/\b(?:left|let)\b/g)?.length!==1) return false;
  const verbs=/\b(?:gave|given|donated|gifted|sold|handed|slipped|passed|sent|mailed|emailed|posted|forwarded|texted|shipped|delivered|presented|borrowed|lent|loaned|awarded|wired|surprised|went to)\b/g;
  return (lines.join(" ").match(verbs)?.length??0)<=1 && lines.every(line=>
    !/\b(?:correction|misremembered|actually|incorrect|meant|may have|must have|rather than)\b/.test(line) &&
    !/^(?:(?:and |then |also )+)?to /.test(line));
}

// Match the setting at the verb. A place on a later activity or
// someone else's purpose cannot supply the date of a loan.
export function framedScene(frame:Frame,line:string,rest:string,names:readonly string[],prior?:string) {
  const [action,lead]=timingClauses(line.replaceAll(", then "," and then "),rest);
  const tail=handoffText(action,names);
  const {actor,setting,occasion}=frame;
  if (/[&/+]|[,;] (?:or |and )?[\p{L}-]+(?:, |$)/u.test(line) ||
      /\bor\b| and (?:then )?(?:to|with|the|my|our|her|his|their|an?) /.test(rest) ||
      words(line).some((w,i)=>names[i+1] && (w==="and" || names[i] && line.includes(w+", "+names[i+1])))) return false;
  if (frame.verb==="send" && setting && medium.test(setting)) {
    const channel=/\b(emailed|texted|posted|mailed|shipped)$/.exec(lead)?.[1];
    if (channel && (/^(?:by|via) (email|text)$/.test(setting) ? channel!==setting.split(" ")[1]+"ed" :
        !setting.startsWith("from ") && /^(?:emailed|texted)$/.test(channel))) return false;
  }
  // An adjacent outing can date the one loan in the account. A
  // different event, an intervening statement or a time shift breaks it.
  if (frame.activity && prior?.replace(/ with (?:(?:my|our) )?(?:friends|family|classmates|teammates)$/,"")===frame.activity)
    return !timeShift(line) && !/\b(?:when|while|for|during|at|in|on)\b/.test(lead+" "+tail);
  if (occasion && !atAction(occasion,frame,tail,lead,names)) return false;
  if (!setting || atAction(setting,frame,tail,lead,names)) return true;
  if (frame.verb==="send") {
    if (setting==="by email" && lead.endsWith(actor+" emailed")) return true;
    // A storage medium can be named once when the file is copied.
    if (setting.startsWith("on ") && /^(?:it|them) to /.test(rest))
      return !/\b(?:by|via|as|on) /.test(tail) && lead===actor+" put "+frame.topic+" "+setting+" and sent";
  }
  return false;
}

// A following statement may identify the only recipient as a
// member of the group, or confirm that a sent item really arrived.
export function confirmedParticipant({role,topic,setting}:Frame,following="") {
  if (role) {
    const title=/^(?:(?:he|she) was|they were) (?:an?|the|my|our) (?:only )?([\p{L}-]+)(?: who .+)?$/u.exec(following);
    return title?.[1]===role;
  }
  const receipt=/^(?:he|she|they) (?:received|got) (it|them)(?: (.+))?$/.exec(following);
  if (!receipt || (receipt[1]==="them")!==plural(topic) || /\b(?:from|on behalf of)\b/.test(following)) return false;
  // An origin applies to the dispatch. The arrival itself must be
  // at the requested place or time, even if the dispatch was too.
  const detail=receipt[2]??"";
  if (setting && !setting.startsWith("from ")) return startsWithItem(detail,setting);
  return !detail || /^(?:on|in|at|before|after|yesterday|last|today|just|that (?:day|night)|[a-z]+ days?)\b/.test(detail);
}

// A single item can be introduced just before "I gave it to ...".
export function framedItem(frame:Frame,thing:string,lead:string,reference?:string) {
  const {topic,actor,verb,setting}=frame;
  if (frame.introduced) return !!reference && frame.introduced(reference,thing);
  if (setting==="back") {
    if (!/^back | back$/.test(thing)) return false;
    thing=thing.replace(/^back | back$/,"");
    if (thing!=="it" && thing!=="them" && thing.replace(article,"")!==topic.replace(article,"")) return false;
  }
  if (/^(?:it|them)$/.test(thing)) {
    if ((thing==="them")!==plural(topic)) return false;
    if (!reference || unresolved.test(reference) || /\b(?:and|or|but|another|beside|alongside|near|with)\b/.test(reference)) return false;
    if (verb==="send" && topic.startsWith("the signed ") && setting==="back") {
      const object="the "+topic.slice(11);
      return startsWithItem(reference,actor+" signed "+object);
    }
    if (verb==="send" && setting?.startsWith("on ") && lead===actor+" put "+topic+" "+setting+" and") return true;
    return reference.startsWith(topic+" ") && /^(?:was|were|came out|needed|just needed|looked|seemed|had) /.test(reference.slice(topic.length+1));
  }
  if (!article.test(thing)) return false;
  const owner=words(topic)[0];
  if (/^(?:our|my)$/.test(owner) && !thing.startsWith(owner+" ") &&
      !(frame.owned==="received" && /^(?:the|an?) /.test(thing))) return false;
  return startsWithItem(thing.replace(article,""),topic.replace(article,""));
}

// The recipient can be the subject of a relative clause. In a
// two-sentence account a completed leg of an event can also introduce
// a direct handoff within that event. Keep the sender in both cases.
export function situatedRecipient(ask:string) {
  const request=/^((?:at|before|after|during) (?:the|my|our) (.+?)), who did (i|we) (give|hand|pass|lend) ((?:the|my|our) .+) to$/.exec(ask);
  if (!request || !safe(request[2]) || !safe(request[5])) return;
  const [,occasion,,actor,action,topic]=request;
  return (line:string,prior?:string)=>{
    const relative=/^([\p{L}-]+(?: [\p{L}-]+)?) (?:went home|left|walked away) with (.+?) (?:that )?(i|we) (gave|passed|handed|lent) (?:her|him|them) (.+)$/u.exec(line);
    if (!prior && relative && relative[3]===actor && past[relative[4] as keyof typeof past]===action &&
        relative[2]===topic && relative[5]===occasion) return relative[1];
    if (!prior || !occasion.startsWith("at ") || action!=="pass") return;
    const event=/^(i|we) (?:ran|swam|rode|played|completed) (?:the|my|our) (?:first|second|third|fourth|last|final) (?:leg|stage|round) of (.+)$/.exec(prior);
    if (event?.[1]!==actor || event[2]!==occasion.slice(3) || timeShift(line) || /\b(?:and|then|but|before|after|for|at|on|during)\b/.test(line)) return;
    const received=/^([\p{L}-]+(?: [\p{L}-]+)?) (?:took|got|received) (.+?) from (me|us)(?: (?:[\p{L}-]+ ){0,3}(?:into|around|along) (?:the|my|our) [\p{L}-]+)?$/u.exec(line);
    if (received && received[2]===topic && received[3]===(actor==="i"?"me":"us")) return received[1];
  };
}
