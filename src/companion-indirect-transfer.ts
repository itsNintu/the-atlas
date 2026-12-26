import {handoffItem,handoffQuestion,handoffSetting} from "./companion-pass-recipient.ts";
import {article,plainObject,startsWithItem,timeShift,unresolved,words} from "./companion-event-actions.ts";

// A short recipient question can leave its entire object in the
// introduction. Keep one explicit speaker, item and setting. These
// constraints only narrow the existing selection of personal accounts.
export type IndirectTransfer={
  actor:string;verb:"hand"|"pass"|"lend"|"send"|"give";topic:string;setting:string;
  supplier?:string;returned?:boolean;method?:string;followup?:boolean;
  requires?:"name"|"borrower"|"handoff";role?:string;ownedLoan?:boolean;
};

// Forgetting who the borrower was does not cast doubt on the loan.
// Strip the preface only when the missing detail is the person. Keep
// every qualification on the actual claim.
const missingName=/^(?:(?:i'm|i am|we're|we are) trying to (?:remember|recall)|(?:i|we) (?:can't|cannot|don't|do not) (?:remember|recall)|(?:i|we)(?:'ve| have) forgotten|(?:i|we) forgot) (?=the name of the (?:person|one) |who (?:i|we) )/;
const transfers={lent:"lend",loaned:"lend",sent:"send",gave:"give",passed:"pass",handed:"hand"} as const;
const nameOfRecipient=/\bthe name of the ([\p{L}-]+) (?:(?:who|that|whom) )?(i|we) (?:had )?(lent|loaned|gave|sent|passed|handed) /u;

function statedTransfer(text:string):IndirectTransfer|undefined {
  const named=nameOfRecipient.exec(text);
  if (named?.index===0) {
    const item=/^((?:my|our|the|an?) .+?) to( (?:for|at|on|during) .+)?$/.exec(text.slice(named[0].length));
    if (!item) return;
    const [,title,actor,action]=named;
    const role=/^(?:person|one)$/.test(title) ? undefined : title;
    return {actor,verb:transfers[action as keyof typeof transfers],topic:item[1],setting:item[2]?.trim()??"",
      role,requires:"name",followup:true};
  }
  const loan=/^(?:who (?:was |is )?)?(?:the (?:person|one) (?:(?:who|that|whom) )?)?(i|we) (?:had )?(?:lent|loaned) ((?:my|our|the|an?) .+?) to( (?:for|at|on|during) .+)?$/.exec(text);
  if (loan) return {actor:loan[1],verb:"lend",topic:loan[2],setting:loan[3]?.trim()??"",requires:"borrower"};
  const active=/^(?:who|which person) did (i|we) loan ((?:the|my|our|an?) .+?) to( (?:for|at|on|during) .+)?$/.exec(text);
  if (active) return {actor:active[1],verb:"lend",topic:active[2],setting:active[3]?.trim()??"",requires:"borrower"};
}

function introduced(setup:string,question:string):IndirectTransfer|undefined {
  const item=/^(?:that|those) (.+?) of (mine|ours)$/.exec(setup);
  const loaned=/^who did (i|we) (?:loan|lend) (?:it|them) to$/.exec(question);
  if (item && loaned)
    return {actor:loaned[1],verb:"lend",topic:(item[2]==="mine"?"my ":"our ")+item[1],
      setting:"",ownedLoan:true,requires:"borrower"};
  const hands=/^whose hands did (i|we) (?:put|place) (?:it|them) (?:in|into)$/.exec(question);
  if (hands) {
    const withItem=/\b((?:at|in|on) (?:the|our|my) [\p{L}-]+(?: [\p{L}-]+){0,2}) with ((?:my|our|the|an?) .+)$/u.exec(setup);
    if (withItem) return {actor:hands[1],verb:"hand",topic:withItem[2],setting:withItem[1]};
  }
  const mailed=/^((?:that|those|the|my|our) .+?) (i|we) (had delivered|mailed|posted|sent|shipped) from (.+)$/.exec(setup);
  if (mailed && /^who (?:did (?:it|they) go to|(?:was it|were they) for|(?:got|received) (?:it|them))$/.test(question)) {
    const [,item,actor,action,origin]=mailed;
    return {actor,verb:"send",topic:item.replace(/^(?:that|those) /,"the "),setting:"from "+origin,
      supplier:action==="had delivered"?origin:undefined};
  }
  const message=/^(?:(?:i'm sure|i recall|i remember|i know) )?(i|we) (texted|emailed|sent) (?:somebody|someone) ((?:my|our|the|an?) .+?)( (?:for|by|near|at|in) .+)?$/.exec(setup);
  if (message && /^(?:who|who was (?:it|that))$/.test(question))
    return {actor:message[1],verb:"send",method:message[2],topic:message[3],setting:message[4]?.trim()??""};
  if (/^(?:who|who was (?:it|that))$/.test(question)) {
    const transfer=statedTransfer(setup);
    if (transfer) return transfer;
  }
  const loan=/^(?:someone|somebody) borrowed ((my|our) .+?)( (?:at|for|during|on|the (?:day|night|week|weekend) of) .+)?$/.exec(setup);
  if (loan && question==="who") return {actor:loan[2]==="our"?"we":"i",verb:"lend",topic:loan[1],setting:loan[3]?.trim()??""};
  const lent=/^(?:(?:i|we) (?:know|recall|remember) )?(i|we) (?:lent|loaned) (?:(?:somebody|someone) ((?:the|my|our|an?) .+?)|((?:the|my|our|an?) .+?) to (?:somebody|someone))( (?:at|for|during|on) .+)?$/.exec(setup);
  if (lent && /^(?:who|who was (?:it|that))$/.test(question))
    return {actor:lent[1],verb:"lend",topic:lent[2]??lent[3],setting:lent[4]?.trim()??""};
  const borrower=/^who(?:'d| had)? borrowed (?:it|them) from (me|us)$/.exec(question);
  const missing=/^(i|we) (?:need|want) ((my|our) .+?) back$/.exec(setup);
  if (missing && borrower && missing[1]===(borrower[1]==="me"?"i":"we") &&
      missing[3]===(borrower[1]==="me"?"my":"our"))
    return {actor:missing[1],verb:"lend",topic:missing[2],setting:""};
  const out=/^((my|our) .+?) (?:was|were) (?:out )?on loan (all (?:winter|summer|spring|fall|autumn|week|month|year)|(?:for|during) .+)$/.exec(setup);
  if (out && borrower && out[2]===(borrower[1]==="me"?"my":"our"))
    return {actor:borrower[1]==="me"?"i":"we",verb:"lend",topic:out[1],setting:out[3]};
  const back=/^((my|our) .+?) came back(?: [\p{L}-]+){0,4}? (?:after|from) ((?:the|my|our) .+)$/u.exec(setup);
  if (back && borrower && back[2]===(borrower[1]==="me"?"my":"our"))
    return {actor:borrower[1]==="me"?"i":"we",verb:"lend",topic:back[1],setting:back[3],returned:true};

  // A place belongs to the passing action, even if the question
  // describes holding the object there first.
  const passing=/^i (?:remember|recall|can see myself) (holding|passing|handing) ((?:the|my|our|an?) .+?) ((?:in|at|on|under|over|across|during) [^,]+)(?:, then (passing|handing) (?:it|them)(?: along| on| over)?)?$/.exec(setup);
  if (passing && (passing[1]==="holding")===!!passing[4] &&
      /^who (?:was next after me|was on the other end of (?:that|the) exchange|(?:got|took|received) (?:it|them))$/.test(question))
    return {actor:"i",verb:(passing[4]??passing[1])==="passing"?"pass":"hand",topic:passing[2],setting:passing[3]};
}

// A borrower can be named from the opposite side of the loan. Only
// infer a missing lender from “my” or “our”. A handoff names the
// sender twice and the two mentions must agree.
function receivedItem(ask:string):IndirectTransfer|undefined|null {
  const q=ask.replace(/^(?:what(?:'s| was| is)|(?:can you )?remind me(?: of)?) (?=the name of )/,"")
    .replace(/^(?:(?:do|can|could) you (?:remember|recall)|remind me) /,"");
  if (/^(?:who|which person) /.test(q) || q!==ask && q.startsWith("the name of ")) {
    const transfer=statedTransfer(q);
    if (transfer) return transfer;
  }
  const borrower=/^who(?:'d| had)? borrowed ((my|our|the|an?) .+?)(?: from (me|us))?( (?:for|at|during|on) .+?)?(?: from (me|us))?$/.exec(q);
  if (borrower) {
    const [,topic,owner,before,detail="",after]=borrower;
    const lender=before??after;
    if (!lender && owner!=="my" && owner!=="our") return;
    if (before && after || /\bfrom\b/.test(topic+detail)) return null;
    const actor=lender ? lender==="me"?"i":"we" : owner==="my"?"i":"we";
    return {actor,verb:"lend",topic,setting:detail.trim(),requires:"borrower"};
  }
  const took=/^who (?:took|received|got) ((?:the|my|our|an?) .+?) from (me|us) (?:when|as) (i|we) handed (?:it|them) over( (?:between|at|in|during|on) .+)?$/.exec(q);
  if (!took) return;
  if (took[3]!==(took[2]==="me"?"i":"we")) return null;
  return {actor:took[3],verb:"hand",topic:took[1],setting:took[4]?.trim()??"",requires:"handoff"};
}

export function indirectTransfer(ask:string) {
  // A reported or incomplete request for a recipient's name cannot
  // fall through to a generic match for the words of the transaction.
  const unsupported=nameOfRecipient.test(ask) ? null : undefined;
  if (ask.length>220) return unsupported;
  const received=receivedItem(ask);
  if (received===null) return null;
  if (received) return plainObject(received.topic.replace(article,"")) && !unresolved.test(ask) &&
    (!received.setting || plainObject(received.setting.replace(/^\w+ /,"").replace(article,""))) ? received : null;
  const permitted=/^who (?:was it (?:that )?|did )(i|we) let (?:borrow|use) ((?:the|my|our|an?) .+?)( (?:for|at|during|on) .+)?$/.exec(ask);
  if (permitted && plainObject(permitted[2].replace(article,"")) && !unresolved.test(ask) &&
      (!permitted[3] || plainObject(permitted[3].trim().replace(/^\w+ /,"").replace(article,""))))
    return {actor:permitted[1],verb:"lend",topic:permitted[2],setting:permitted[3]?.trim()??""} satisfies IndirectTransfer;
  const handoff=handoffQuestion(ask);
  if (handoff!==undefined) return handoff;
  const pair=/^([^.!?;:"]+)[.,] ((?:(?:do|can|could) you (?:remember|recall) )?who[^.!?;:"]*)$/.exec(ask);
  if (!pair) return unsupported;
  const setup=pair[1].replace(missingName,"");
  const question=pair[2].replace(/^(?:do|can|could) you (?:remember|recall) /,"").replace(/ again$/,"");
  const request=!unresolved.test(setup) && introduced(setup,question);
  if (request && plainObject(request.topic.replace(article,"")) && /^[\p{L}-]*(?: [\p{L}-]+){0,7}$/u.test(request.setting)) return request;
  if (/^who did (?:i|we) (?:lend|loan) (?:it|them) to$/.test(question) && / of (?:mine|ours)$/.test(setup)) return null;
  // If the loan itself is uncertain, “Who was it?” must not be
  // answered by an ordinary word match to another loan.
  if (/^(?:who|who was (?:it|that))$/.test(question) && /\b(?:lent|loaned|borrowed)\b/.test(setup)) return null;
  return unsupported;
}

// A message can follow making the attachment in one coordinated
// action. Keep the named occasion on the attachment and the medium on
// the send. The intervening location clause cannot change the sender.
export function outgoingMessage({actor,method,setting}:IndirectTransfer,line:string) {
  if (!line.startsWith(actor+" ") || unresolved.test(line)) return;
  const linked=/^(?:i|we) (?:made|drew|took|dropped|marked|saved|recorded) ((?:the|my|our|an?) [\p{L}-]+(?: [\p{L}-]+){0,3}) where (?:i|we) (?:had|held|hosted) (.+?) and (.+)$/u.exec(line);
  const sent=/^(sent|texted|emailed) (.+)$/.exec(linked?linked[3]:line.slice(actor.length+1));
  if (!sent) return;
  const channel=/ (?:by|via|in an?) (text|email)$/.exec(sent[2]);
  if (channel && sent[1]!=="sent" && sent[1]!==channel[1]+"ed") return;
  if (method!=="sent" && method!==(channel ? channel[1]+"ed" : sent[1])) return;
  if (!linked) return true;
  const event=setting.replace(/^for /,"").replace(/ (?:spot|site|location)(?= (?:by|near|in|at) |$)/,"");
  const to=/^(?:it|them) to (.+)$/.exec(sent[2].slice(0,channel?.index));
  if (to && linked[2]===event) return {label:to[1],item:linked[1]};
}

// Require one named participant immediately beside the speaker. A
// second name or a description of a different place breaks the link.
export function adjacentParticipant(request:IndirectTransfer,prior:string|undefined) {
  const match=prior && /^([\p{L}-]+) was (?:beside|next to) (me|us) (.+)$/u.exec(prior);
  if (match && match[2]===(request.actor==="i"?"me":"us") && match[3]===request.setting) return match[1];
  // A person's broken or missing equipment can introduce the borrower
  // in the next sentence. Require a single named owner at this venue.
  if (request.verb==="lend" && request.setting.startsWith("at ") && prior) {
    const loss=/^([\p{L}-]+)'s [\p{L}-]+ (?:broke|went missing|(?:was|got) (?:lost|broken|soaked|damaged|stolen)) (at .+)$/u.exec(prior);
    if (loss?.[2]===request.setting) return loss[1];
  }
}

// Prefer a venue on the action to an earlier one. Never borrow it
// from a new action, explanation or separate sentence.
export function transferSetting(request:IndirectTransfer,line:string,rest:string,prior?:string) {
  const {setting,actor,supplier}=request;
  if (request.requires==="handoff" && line===rest) {
    const took=/ (?:took|received|got) .+? from (me|us) (?:when|as) (i|we) handed (?:it|them) over\b(.*)$/.exec(line);
    return !!took && took[1]===(actor==="i"?"me":"us") && took[2]===actor &&
      (!setting || startsWithItem(took[3].trim(),setting));
  }
  if (!setting) return true;
  if (supplier && line.startsWith(actor+" had "+supplier+" ")) return true;
  const source=words(line).join(" ");
  const before=line===rest ? source : source.slice(0,-rest.length);
  // In "Nora borrowed ... and we ..." a later mention of the
  // lender cannot shift the search to the following action.
  const byBorrower=line===rest && request.verb==="lend" && /\bborrowed /.test(source);
  const atActor=byBorrower || source.startsWith(actor+" ")?0:before.lastIndexOf(" "+actor+" ");
  const lead=atActor>0 ? source.slice(0,atActor) : "";
  const action=line===rest ? source.slice(Math.max(atActor,0)) : rest;
  if (request.followup) return handoffSetting(request,action,lead);
  const tail=action.split(/ (?:and|then|but|when|so|because|while|after|before) /,1)[0];
  const local=/\b(?:in|at|on|from|for|under|during) (?:the|our|my|an?) /.test(tail) ||
    request.requires==="handoff" && /\bbetween /.test(tail);
  const at=(phrase:string)=>{
    const index=(" "+tail).indexOf(" "+phrase);
    // A date attached to the use of the object does not date the
    // transfer. A second purpose cannot replace the first one.
    if (index>0 && request.requires && /\bfor /.test(tail.slice(0,index))) return false;
    return index>=0 && startsWithItem(tail.slice(index),phrase) || !local && (" "+lead).endsWith(" "+phrase);
  };
  if (request.returned) return ["at ","for ","during "].some(link=>at(link+setting));
  if (at(setting)) return true;
  // All winter requires a loan for the entire season. An event with
  // “winter” in its name cannot establish that duration.
  if (request.verb==="lend" && setting.startsWith("all "))
    return at("for the whole "+setting.slice(4)) || at("for the entire "+setting.slice(4));
  // A shorter origin may retain the same place and city. Never
  // borrow a city from the destination or a later leg of a journey.
  const origin=/^from the [\p{L}-]+ ([\p{L}-]+ in .+)$/u.exec(setting);
  if (origin && at("from the "+origin[1])) return true;
  return !local && /^(?:him|her|them) /.test(tail) && !!adjacentParticipant(request,prior) &&
    (request.verb!=="lend" || !timeShift(action) && !/\b(?:at|in|for|on|to|later|then|after|before)\b/.test(action));
}

// A descriptive modifier can name the occasion of an order. Keep
// every word, whether the sender said "a wedding gift" or "a gift
// for their wedding". Do not take a missing word from a later action.
export function introducedItem(request:IndirectTransfer,thing:string) {
  if (request.followup) return handoffItem(request,thing);
  const {topic,verb,requires}=request;
  if (request.ownedLoan && !thing.startsWith(topic.split(" ")[0]+" ")) return false;
  if (verb==="lend" && /^(?:my|our) /.test(topic) && /^(?:my|our) /.test(thing) && topic.split(" ")[0]!==thing.split(" ")[0]) return false;
  if (requires==="handoff") thing=thing.split(" between ",1)[0];
  const wanted=topic.replace(article,""),actual=thing.replace(article,"");
  // When the recipient comes first, "to practice for the recital"
  // describes what they intend to do. It cannot date the loan.
  if (requires && actual.startsWith(wanted+" to ")) {
    const use=actual.slice(wanted.length+4);
    return requires==="borrower" && !request.setting &&
      /^[a-z]+ (?:the|an?|my|our|his|her|their|some) [\p{L}-]+/u.test(use);
  }
  if (startsWithItem(actual,wanted)) return true;
  if (verb!=="send") return false;
  const [item,occasion]=actual.split(/ for (?:the|an?|his|her|their|my|our) /,2);
  if (!occasion) return false;
  const modifiers=words(wanted),head=modifiers.pop();
  return modifiers.some((_,i)=>[...modifiers.slice(0,i),head].join(" ")===item &&
    startsWithItem(occasion,modifiers.slice(i).join(" ")));
}
