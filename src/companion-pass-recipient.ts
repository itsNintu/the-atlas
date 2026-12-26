import {article,plainObject,startsWithItem,unresolved} from "./companion-event-actions.ts";
import {normalizeVoice} from "./companion-contract.ts";
import type {IndirectTransfer} from "./companion-indirect-transfer.ts";

const actions={gave:"give",sent:"send",handed:"hand",passed:"pass"} as const;
const location=/\b(?:at|in|on|for|during|under|over|near|after|before) /;
const meal=/^(?:at|over|during) (breakfast|brunch|lunch|dinner|supper)$/;

// An item can precede the speaker in "the envelope I sent" or the
// transfer can introduce a short question. A mismatched "from us/me"
// cannot supply a direction. Keep the setting attached to the verb.
export function handoffQuestion(ask:string):IndirectTransfer|null|undefined {
  ask=ask.replace(/^(?:(?:do|can|could) you (?:remember|recall)|(?:can you )?remind me) (?=who )/,"");
  const paired=/^([^.!?;:"]+)[,.?] who (?:(?:got|received) (?:it|them)(?: from (me|us))?|(?:was it|were they) to|did (?:it|they) go to)$/.exec(ask);
  const front=/^who was it (?:that )?(.+)$/.exec(ask);
  const text=paired ? paired[1].replace(/^(?:(?:do|can) you )?(?:remember|recall) /,"") :
    front?.[1] ?? /^who (?:got|received) (.+)$/.exec(ask)?.[1];
  const transfer=text && /^(?:(.+?) )?(i|we) (gave(?: away)?|sent(?: out)?|handed(?: over)?|passed(?: along| on)?)(?: (.+))?$/.exec(text);
  if (!transfer) return;
  const [,subject,actor,action,tail=""]=transfer;
  let object=subject,setting=tail;
  if (front || paired && subject==="when") {
    if (front && subject) return;
    const item=front ? /^(.+?) to(?: (.+))?$/.exec(tail) :
      /^(.+?)(?: ((?:at|in|on|for|during|under|over|near|after|before) .+))?$/.exec(tail);
    if (!item) return;
    object=item[1];
    setting=item[2]??"";
  }
  if (!object) return;
  const verb=actions[action.split(" ")[0] as keyof typeof actions];
  const topic=object.replace(/^(?:that|those) /,"the ").replace(/ (along|away|out|on|over)$/,(word,particle)=>
    verb==="pass" && /^(?:along|on)$/.test(particle) || verb==="give" && particle==="away" ||
      verb==="hand" && particle==="over" || verb==="send" && particle==="out" ? "" : word);
  if (!article.test(topic)) return;
  const parts=topic.replace(article,"").split(" of ");
  if (parts.length>2 || !parts.every(plainObject) || unresolved.test(text)) return;
  if (setting && (setting.search(location)!==0 || !plainObject(setting.replace(/^\w+ /,"").replace(article,"")))) return;
  if (paired?.[2] && paired[2]!==(actor==="i"?"me":"us")) return null;
  return {actor,verb,topic,setting,followup:true};
}

const arrival=/^it (?:got there|arrived)(?: safely| (?:just )?(?:on|in) time(?: for (?:his|her|their|the|my|our) [\p{L}-]+)?)?$/u;
const packaging=/ in (?:an?|the) (?:(?:padded|sealed|cardboard|paper|plain) )?(?:envelope|mailer|parcel|package|packet|tube|box)$/;
export const withoutPackaging=(text:string)=>text.replace(packaging,"");

// Require the whole report. Two handoffs or a list of recipients can
// leave the question ambiguous even if both happened on the same day.
export function singleHandoff(lines:readonly string[],passage:string,namedDelivery=false) {
  const all=normalizeVoice(passage).split(/[.!]+/).map(s=>s.trim()).filter(Boolean);
  if (all.length>2 || all.length!==lines.length || all.some((s,i)=>s!==lines[i] || unresolved.test(s) ||
      /\b(?:correction|misremembered|actually|incorrect|no|meant|may have|must have|made it up)\b/.test(s))) return false;
  // “It got there” reports arrival. Only disregard that exact
  // follow-up after checking all the original words for corrections.
  if (namedDelivery && all.length===2 && arrival.test(all[1])) all.pop();
  const transfer=/\b(?:gave|given|donated|gifted|handed|turned|slipped|passed|sent|mailed|emailed|posted|forwarded|texted|delivered|presented|got|received|took|borrowed|lent|loaned|returned)\b/g;
  const [report,other]=all.flatMap(s=>[...s.matchAll(transfer)].map(m=>s.slice(m.index)));
  if (!report || other || /[,;:/&+]|\b(?:or|and|but|instead|rather than|back)\b/.test(report)) return false;
  // A separate sentence may describe the outcome. An elliptical
  // second recipient ("Then to Jan.") is not such an outcome.
  return all.every(s=>s.endsWith(report) || /^(?:i|we|he|she|they|(?:the|our|my) [\p{L}-]+) [\p{L}-]+ /u.test(s));
}

// A booking link for a room can be described as a link for the
// room booking. Keep the purpose and its subject on the same item.
function delivery({topic,setting,verb}:IndirectTransfer) {
  if (verb!=="send") return;
  const purpose=/^(for (?:the|my|our) .+?) (booking|reservation|registration|payment|application)$/.exec(setting);
  const item=topic.replace(article,"");
  if (purpose && /^(?:link|code|form|receipt|confirmation|details)$/.test(item))
    return purpose[2]+" "+item+" "+purpose[1];
}

export function handoffSetting(request:IndirectTransfer,tail:string,lead:string) {
  const {setting}=request;
  // "I passed her a note asking her to join us at lunch" does
  // not establish that the exchange itself occurred at lunch.
  const local=tail.replace(/^(?:along|over|on) /,"").split(/ (?:when|so|because|while|asking|telling|intending|planning) /,1)[0];
  const aligns=(phrase:string)=>{
    const index=(" "+local).indexOf(" "+phrase);
    if (index<0) return !location.test(local) && (" "+lead).endsWith(" "+phrase);
    return !location.test(local.slice(0,index)) && startsWithItem(local.slice(index),phrase);
  };
  const food=meal.exec(setting);
  if (food) return ["at ","over ","during "].some(prep=>aligns(prep+food[1]));
  const sent=delivery(request);
  return aligns(setting) || !!sent && aligns(sent);
}

export function handoffItem(request:IndirectTransfer,thing:string) {
  const {topic,verb}=request;
  if (/^(?:my|our) /.test(topic) && !thing.startsWith(topic.split(" ")[0]+" ")) return false;
  const item=thing.replace(article,"");
  const wanted=topic.replace(article,"");
  const sent=delivery(request);
  if (sent && startsWithItem(item,sent)) return true;
  if (request.requires==="name" && verb==="send") {
    // “The robin I carved” can be a carved robin. Keep the maker,
    // verb and entire object together, in the same delivery.
    const made=/^(.+?) (i|we)(?:'d| had)? (carved|crocheted|embroidered|engraved|folded|knitted|painted|printed|stitched)$/.exec(withoutPackaging(item));
    if (made && made[2]===request.actor && [made[1],made[1].replace(/^(?:small|little) /,"")]
        .some(object=>made[3]+" "+object===wanted)) return true;
  }
  // "A sealed envelope" can still be the requested envelope, unlike
  // "an envelope holder" or "a picture of the envelope".
  const qualified=item.replace(/^(?:folded|sealed|handwritten|printed|wrapped|signed|open|closed) /,"");
  return [item,qualified].some(form=>startsWithItem(form,wanted) ||
    verb==="pass" && startsWithItem(form,wanted+" along") || verb==="give" && startsWithItem(form,wanted+" away"));
}
