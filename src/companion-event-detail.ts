import {directStatements} from "./companion-cues.ts";
import {completed,completedAction,spatialDetail} from "./companion-questions.ts";
import {itemPhrase,qualifiers,relation,verbRoot} from "./companion-bindings.ts";
import {
  actions,article,type Check,completeReport,disavowed,plainObject,scene,simultaneous,startsWithItem,time,unresolved,unspecified,
  vagueObject,words,
} from "./companion-event-actions.ts";
import {decimalInquiry,purchase} from "./companion-event-purchase.ts";
import {recipient} from "./companion-event-transfer.ts";
import {homeExchange} from "./companion-event-exchange.ts";
import {qualifiedEvent} from "./companion-event-qualifier.ts";
import {eventAnswer} from "./companion-event-answer.ts";
import {personQuestion} from "./companion-event-person.ts";
import {methodQuestion} from "./companion-event-method.ts";
import {feelingQuestion} from "./companion-event-feeling.ts";
import {roomEvidence} from "./companion-event-room.ts";
import {acquisition,describedSale} from "./companion-event-acquisition.ts";

const because=/\b(?:because |since (?=i |we |it |he |she |they )|so (?=that |i |we |(?:the|my|our) \w+ (?:would|could|can|had|did))|due to |(?:when|once|after) (?:i|we) (?:realized|realised|learned|noticed|found out) |in order to |to (?!(?:the|an?|my|our|his|her|their|its) )(?=[a-z]{3,} (?:a|an|the|my|our|some|it|them|me|us)\b))(.+)$/;
const correction=/^(?:actually|but|sorry|correction),? /;
function retracted(line:string) {
  const claim=line.replace(correction,"");
  return /^(?:just kidding|(?:i|we) (?:never (?:actually )?did (?:it|that)|(?:was|were) (?:(?:only|just|actually) )?(?:joking|kidding|guessing|acting|pretending|making (?:it|that) up)))$/.test(claim) ||
    /^(?:i|we) (?:made (?:it|that|(?:that|the|my|our) reason) up|made up (?:that|the|my|our) reason|(?:was|were) (?:wrong|mistaken) about (?:that|why))$/.test(claim) ||
    /^(?:it|that) was (?:(?:my|our) )?[\p{L}-]+ who did (?:it|that)$/u.test(claim) ||
    /^(?:it|that|this) (?:wasn't|isn't|was not|is not) (?:why|the (?:real )?reason|because)\b|^(?:my|our|the) reason (?:wasn't|was not) /.test(claim);
}
const noReason=/^(?:unknown|forgotten|unclear|never clear|a mystery|(?:i|we) (?:(?:don't|do not|can't|cannot) (?:know|remember|recall)(?: why(?: (?:i|we) did (?:it|that))?)?|forgot why|think))$/;
const speculation=/^(?:(?:i|we) (?:guess|suppose)|maybe|perhaps|(?:it|i|we) (?:(?:might|may) have been|(?:was|were) (?:probably|possibly))|(?:i|we) think (?:it|i|we|they) (?:was|were|had|forgot|[a-z]+ed))\b|\b(?:i|we) (?:guess|suppose|think)$|\bor (?:maybe|perhaps|because)\b/;
function reason(before:string,rest:string,following:string|undefined,asked:string) {
  // A second action can have its own reason, including when it
  // shares the speaker. Keep negation *inside* a reason intact.
  if (following && /\b(?:wrong|mistaken|unsure|lied|joking|retract|don't know|can't remember)\b.*\b(?:why|reason|that)\b/.test(following)) return false;
  if (following && retracted(following)) return false;
  // "For my collection" can explain why the item was kept.
  // Repeating a purpose already given in the question cannot.
  const match=because.exec(rest) ?? /\bfor ((?:my|our) [\p{L}-]+)$/u.exec(rest);
  const link=rest.slice(0,match?.index);
  if (/\b(?:and|then|but|although|while|where|which)\b/.test(link) || unresolved.test(link)) return false;
  if (match && asked.includes(match[0])) return false;
  const leading=before.match(/^because (.+)$/)?.[1] ?? before.match(/^(.+) so$/)?.[1];
  const cause=match?.[1] ?? leading ?? following?.match(/^(?:(?:it|that|this) was because|the (?:reason|problem|issue) was|because) (.+)$/)?.[1];
  // “I think the tram is safer” can be the speaker's stated motive.
  // Keep it distinct from guesses about a past event. Likewise
  // “unknown charges” names a reason even though “unknown” alone does not.
  if (!cause || noReason.test(cause) || speculation.test(cause)) return false;
  return !/^(?:of )?(?:it|something|some reason|that|whatever|a reason|reasons?)(?: i (?:forgot|can't remember))?$|^(?:i thought )?the reason (?:was|is) (?:obvious|unclear|unknown)$/.test(cause.trim());
}

// Some actions name a whole activity ("stopped watering the roses"),
// a particle ("took down the sign"), a direction or a bare plural.
// Preserve the complete phrase and its setting while checking the cause.
const particle=/^(?:up|down|off|on|away|back|out|in|over)$/;
const timeOrPlace=/^(?:after|before|when|while|during|at|on|in)$/;
const setting=/^((?:when|after|before|during|at|on|in) [^,]+), /;
// The owner's next line can be part of an introduced dream or script.
// A creative project mentioned after the action cannot frame it this way.
const dream=/^(?:i|we) (?:had (?:a|another) (?:[a-z]+ ){0,2}(?:dream|nightmare)|dreamed|dreamt)(?: last night| about .+)?$/;
const rehearsal=/^(?:i|we) (?:wrote|drafted|rehearsed|made up|(?:was|were) (?:writing|rehearsing)) (?:a|the|my|our|this|these) (?:[a-z]+ ){0,2}(?:lines?|scenes?|dialogue|passage)(?: (?:for|from) (?:the|my|our|an?) (?:script|play|novel|film|movie|manuscript|screenplay))?$/;
const directAction=/^(why|where|what) (?:did )?(i|we) ([a-z]+) (.+)$/;
export function actionReasonQuestion(ask:string,q=eventDetailQuestion(ask)) {
  const action=q && directAction.exec(q);
  if (!action || action[1]!=="why") return;
  const [,,actor,verb,tail]=action;
  if (/\b(?:if|or|and|but|because|so|instead|then|again|each|both|every)\b/.test(ask)) return;
  const tokens=tail.split(" ");
  const first=particle.test(tokens[0]) ? tokens.shift() : "";
  const boundary=tokens.findIndex((w,i)=>i>0 && timeOrPlace.test(w) && tokens[i+1] && !timeOrPlace.test(tokens[i+1]));
  const occasion=boundary<0 ? "" : tokens.splice(boundary).join(" ");
  const main=tokens.join(" ");
  const part=first || (particle.test(tokens.at(-1)??"") ? tokens.pop() : "");
  const item=tokens.join(" ");
  const activity=/^[a-z]{3,}ing (?=(?:the|my|our|an?) )/.exec(item)?.[0];
  const move=/^(.+?) (?:up|down|back) (?:to|into|onto|from) ((?:the|my|our|an?) .+)$/.exec(item);
  // A proposal like “support building the hall” is not a report of
  // doing the work. Leave its direction and rationale to choice recall.
  const asks=(base:string)=>verb===base || completed(base,verb);
  if (activity && !part && !["start","stop","finish","keep","continue","pause","resume","quit","cease"].some(asks)) return;
  const bare=/^[\p{L}-]{3,}s$/u.test(item) && ["change","switch","replace","swap","rotate","exchange","trade"].some(asks);
  const object=activity ? item.slice(activity.length) : move?.[1]??item;
  if (!part && !activity && !move && !bare || !bare && !article.test(object) ||
      !plainObject(object.replace(article,"")) || move && !plainObject(move[2].replace(article,""))) return;

  // "Took down the sign" and "took the sign down" both retain the
  // particle. Do not move it across a second verb or a destination.
  const forms=part && !activity && !move ? [part+" "+item,item+" "+part] : [first ? first+" "+main : main];
  const context=[occasion,setting.exec(ask)?.[1]??""].filter(Boolean);
  // Repeated actions can span several settings or be described using
  // a count. Only resolve a single simple time or place here.
  const repeated=asks("keep") && activity?.trim();
  if (repeated && (context.length>1 || context.length &&
      !/^[a-z]+ (?:(?:the|my|our) )?[\p{L}-]+$/u.test(context[0]))) return;
  // Bind the same item and every requested setting on either side of
  // a denial. A report about a nearby venue cannot retract this one.
  const target=(before:string,rest:string)=>{
    const front=context.indexOf(before);
    const lead=front<0 ? before : "";
    if (lead && (!/^because | so$/.test(lead) || /\b(?:and|but|then)\b/.test(lead))) return;
    const later=context.filter((_,j)=>j!==front);
    for (const form of forms) {
      const event=[form,...later].join(" ");
      if ((rest+" ").startsWith(event+" ")) return {lead,detail:rest.slice(event.length).trim()};
    }
  };
  // A count can stand for “kept doing”. Preserve it until the denial
  // check. Denying a third move cannot retract a report of two moves.
  const counted=(rest:string)=>{
    if (!repeated || !(rest+" ").startsWith(object+" ")) return;
    const tail=rest.slice(object.length).trim();
    const span=/^(?:twice|([2-9]|[1-9]\d+|two|three|four|five|six|several|many) times)(?: |$)/.exec(tail);
    const amount=span?.[1]??"2";
    const number=["two","three","four","five","six"].indexOf(amount);
    const count=span ? (number<0 ? amount : String(number+2)) : undefined;
    return {rest:(item+" "+tail.slice(span?.[0].length??0)).trim(),count};
  };
  type Report={claim:"answer"|"denied"|"alternative";count?:string};
  const denial=(line:string):Report|undefined=>{
    const text=words(line.replace(correction,"")).join(" ");
    for (const front of ["",...context]) {
      const speaker=(front ? front+" " : "")+actor+" ";
      if (!text.startsWith(speaker)) continue;
      const claim=/^(?:actually )?(never|didn't|did not) (?:actually )?([a-z]+) (.+)$/.exec(text.slice(speaker.length));
      if (!claim) continue;
      const [,negative,said,rest]=claim;
      const same=(v:string)=>negative==="never" ? completed(v,said) || v===said && completedAction(v) :
        v===said || completed(said,v);
      const stem=repeated && repeated.slice(0,-3);
      const countedAction=stem && [stem,stem+"e",stem.replace(/(.)\1$/,"$1")].some(same) ? counted(rest) : undefined;
      if (!same(verb) && !countedAction) continue;
      const event=target(front,countedAction?.rest??rest);
      if (event && (!event.detail || event.detail.startsWith("because "))) return {claim:"denied",count:countedAction?.count};
    }
  };
  const report=(lines:readonly string[],passage:string):Report|undefined=>{
    if (!completeReport(lines,passage) || lines.slice(0,-1).some(s=>dream.test(s) || rehearsal.test(s))) return;
    const withdrawn=lines.map(denial).find(Boolean);
    if (withdrawn) return withdrawn;
    // A retracted action cannot supply a positive reason but it can
    // still veto a matching earlier report. Check that next line here.
    const reports=(v:string)=>lines.flatMap((line,i)=>actions([line.replace(correction,"")],actor,v).map(a=>({...a,i})));
    const events:(ReturnType<typeof actions>[number]&{count?:string})[]=reports(verb);
    if (repeated) for (const action of reports(repeated)) {
      if (!action.own || / (?:was|were)$/.test(action.lead)) continue;
      const described=counted(action.rest);
      if (described?.count) events.push({...action,...described});
    }
    let result:Report|undefined;
    for (const {own,before,rest,i,count} of events) {
      if (!own) continue;
      const event=target(before,rest);
      if (!event) continue;
      const {lead,detail}=event;
      const following=lines[i+1]??"";
      if (/^(?:but )?not because /.test(detail) || lines[i].split(/,? (?:but|and) /).some(retracted) ||
          lines.slice(i+1).some(retracted) || disavowed.test(following) ||
          following.replace(correction,"")===actor+" didn't") return {claim:"denied",count};
      const purpose=/^to (?:go|start|stop|avoid|finish|keep|continue) [a-z]{3,}ing$/.test(detail);
      if (purpose || (!detail || because.exec(detail)?.index===0) && reason(lead,detail,following,ask)) {
        if (result) return {claim:"alternative",count};
        result={claim:"answer",count};
      } else {
        // An additional time or a pronoun continuation can leave a
        // competing explanation unresolved. A second action has its own
        // cause, even when the same person performed both actions.
        if (/^(?:to|for|since|because|in order to) /.test(detail) ||
            /^(?:on|at|during|after|before) (?:[\p{L}-]+ ){1,4}(?:because|to|since) /u.test(detail) ||
            !detail && /^(?:my|our|the) reason was /.test(following)) return {claim:"alternative",count};
        if (!detail && part && actions([following],actor,verb).some(a=>a.own &&
            ["it","them"].some(w=>a.rest.startsWith(w+" "+part+" because ")))) return {claim:"alternative",count};
      }
    }
    return result;
  };
  const matches:Check=(lines,passage)=>report(lines,passage)?.claim==="answer";
  return {
    matches,terms:object.match(/[\p{L}\p{N}]+/gu)!,
    // Inspect complete dated accounts before merging identical reports.
    // A correction at the same instant wins over a reason. A later
    // independent report can restore it. Never select a reason merely
    // because a competing explanation used less familiar wording.
    select<T extends {source:{occurred_at:string};passage:string}>(rows:T[]) {
      const candidates=rows.flatMap(row=>{
        const claim=report([...directStatements(row.passage,true,true)],row.passage);
        return claim ? [{row,...claim}] : [];
      });
      const current=candidates.filter(({row,claim,count})=>claim!=="denied" && !candidates.some(d=>
        d.claim==="denied" && d.row.source.occurred_at>=row.source.occurred_at && (!d.count || d.count===count)));
      const first=current[0]?.row;
      return first && current.every(({row,claim})=>claim==="answer" && row.passage===first.passage) ? [first] : [];
    },
  };
}

// “Why was Jo looking for another flat?” needs more than Jo's
// address or the reason somebody else wanted to move. Keep both the
// subject and the object of the search attached to its explanation.
const seeking=/^(?:why (?:was|were|is|are|did)|what was the reason) ((?:(?:my|our) [\p{L}-]+ )?[\p{L}-]+) (?:(say|tell me) (?:that )?(he|she|they) )?(?:(?:was|were|is|are) )?((?:look(?:ing|ed)?|search(?:ing|ed)?|apply(?:ing)?|applied) for|need(?:ed)?|want(?:ed)?) (another|a (?:new|second|different)|an extra) ([\p{L}-]+)(?: ((?:in|at|near) (?:the )?[\p{L}-]+(?: [\p{L}-]+){0,2}))?$/u;
const uncertainReason=/\b(?:don't know|cannot remember|can't remember|forgot (?:why|the reason)|unsure|unclear|unknown|a mystery|just kidding|only joking|(?:that|it) was a lie|that's what i thought)\b/;
function introducedSeeker(who:string,first:string) {
  if (first.startsWith(who+" "))
    return /^asked me to keep (?:this|it) (?:private|between us|to myself)$/.test(first.slice(who.length+1));
  const meeting=first.replace(/^i (?:saw|met|talked to|spoke to) /,"");
  if (meeting===first || !meeting.startsWith(who)) return false;
  const place=meeting.slice(who.length);
  return !place || /^ (?:at|in|near) the [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(place) && !/\b(?:and|with|or|who)\b/.test(place);
}
export function reasonForSearch(ask:string) {
  if (ask.length>220) return;
  const match=seeking.exec(ask.replace(/^(?:just |strictly )?between (?:us|you and me), /,""));
  if (!match || /^(?:she|he|they|someone|you|anyone)$/.test(match[1])) return;
  const [,who,report,pronoun,action,which,item,where]=match;
  if (!action.endsWith(" for") && !/^(?:job|position|role|home|house|flat|apartment)$/.test(item)) return;
  const actor=/^(?:i|we)$/.test(who);
  const verb=/^(?:look|search)/.test(action) ? /^(?:(?:was|were|is|are|am|have been|has been|'s|'re|'m) (?:looking|searching)|looked|searched) for / :
    /^appl/.test(action) ? /^(?:(?:was|were|is|are|am|'s|'re|'m) applying|applied) for / :
    action.startsWith("need") ? /^need(?:ed|s)? / : /^want(?:ed|s)? /;
  const object=which==="another" ? /^(?:another|a (?:new|different|second)|an extra) / : which==="a second" || which==="an extra"
    ? /^(?:a second|an extra) / : /^a (?:new|different) /;
  const matches:Check=(lines,passage)=>{
    if (lines.length>3 || lines.some(s=>disavowed.test(s) || uncertainReason.test(s)) ||
        !completeReport(lines,passage)) return false;
    return lines.some((line,i)=>{
      const cause=/^(because [^,]+,|[^,]+, so) /.exec(line);
      const before=(cause?.[1]??"").replace(",","");
      const start=line.slice(cause?.[0].length??0).replace(/^(i|we|he|she|they|[\p{L}-]+)('s|'m|'re) /u,"$1 $2 ");
      let rest:string;
      if (start.startsWith(who+" ")) {
        rest=start.slice(who.length+1);
        const said=/^(told me|said|explained) (?:that )?(he|she|they) /.exec(rest);
        if (report && !said || said && (actor || pronoun && said[2]!==pronoun)) return false;
        if (said) rest=rest.slice(said[0].length);
      } else {
        if (actor || report || cause || i!==1 || !/^(?:she|he|they) /.test(start) || !introducedSeeker(who,lines[0])) return false;
        rest=start.slice(start.indexOf(" ")+1);
      }
      const sought=rest.replace(verb,"");
      const subject=sought.replace(object,"");
      if (sought===rest || subject===sought || !startsWithItem(subject,item)) return false;
      const detail=subject.slice(item.length).trim();
      if (where && !(" "+detail+" ").startsWith(" "+where+" ")) return false;
      // A search on somebody else's behalf can name the same goal.
      // A nearby problem without an explicit link need not explain it.
      if (/^(?:for|on behalf of|and|but|with) /.test(detail)) return false;
      const next=lines[i+1]?.replace(/^(?:she|he|they) said (?:that )?/,"").replace(/^that's because /,"that was because ");
      return reason(before,detail,next && !/^the (?:problem|issue) was /.test(next) ? next : undefined,ask);
    });
  };
  matches.completeEvent=true;
  return {item,matches};
}

// A pronoun by itself does not identify the participant. A nearby
// relationship can name them, as can a short introduction by the owner.
function participant(prefix:string,previous?:string) {
  const subject=words(prefix.replace(/^.*\bit (?:was|is) (.+) who$/,"$1").replace(/(?: (?:had|has|just|once|also|then|first|[a-z]+ly))+$/,""));
  const last=subject.at(-1);
  if (!last || unresolved.test(prefix) || unspecified.test(subject.slice(-3).join(" ")) || last==="stranger") return false;
  if (!/^(?:he|she|they|him|her|them|it|you|who|that|there|somebody)$/.test(last)) return true;
  if (!/^(?:he|she|they)$/.test(last)) return false;
  return subject.filter(w=>relation.test(w)).length===1 || !!previous &&
    /^i (?:met|saw|called|visited|asked) [\p{L}-]+(?: outside| inside| there)?$/u.test(previous) &&
    !unspecified.test(previous) && !/\b(?:him|her|them|you|it)\b/.test(previous);
}

// The subject of the second action can be a vehicle or an object.
// For a pronoun link, require a name, relationship or recognizable role.
const publicRole=/^(?:classmate|teammate|flatmate|roommate|student|teacher|coach|volunteer|guide|guard|driver|conductor|passenger|inspector|lifeguard|officer|medic|nurse|doctor|porter|clerk|cashier|courier|librarian|mechanic)$/;
function explicitParticipant(original:string) {
  const actor=original.toLowerCase();
  if (!participant(actor)) return false;
  if (article.test(actor)) {
    const label=words(actor).slice(1),role=label.at(-1)!;
    return plainObject(actor) && (relation.test(role) || publicRole.test(role)) &&
      !label.some(w=>completedAction(w) || /^(?:said|says|told|was|were|but|no|another|who|which)$/.test(w));
  }
  return /^\p{Lu}[\p{Ll}\p{M}-]+(?: \p{Lu}[\p{Ll}\p{M}-]+)?$/u.test(original) &&
    !/^(?:we|us|me|everyone|everybody|anybody|nothing|whoever|then|later)$/.test(actor);
}

// “Who handed my bag back when I dropped it at the station?”
// Require both actions. The speaker's complete first clause supplies
// exactly one antecedent, including the place where that action happened.
// A particle belongs to the second verb even when it follows the item.
function continuedAction(q:string):Check|undefined {
  const question=/^who ([a-z]+) (?:(back|up) )?((?:my|our) .+?)(?: (back|up))? ((?:when|after) .+)$/.exec(q);
  if (!question) return;
  const [,verb,leading,noun,trailing,occasion]=question;
  const event=/^(when|after) (i|we) ([a-z]+) (it|them)( (?:at|in|on|near|by|under|during) (?:the|my|our|an?) [\p{L}-]+(?: [\p{L}-]+){0,2})?$/u.exec(occasion);
  if (!event || !completedAction(verb) || !completedAction(event[3]) || !plainObject(noun) || leading && trailing) return;
  const [,link,speaker,action,pronoun,place=""]=event;
  const setup=speaker+" "+action+" "+noun+place;
  const particle=leading || trailing;
  const suffix=particle ? " "+particle : "";
  const items=[noun+suffix];
  if (particle) items.push(particle+" "+noun);
  return (lines,passage)=>{
    // Never join across a masked voice, a retraction or another event.
    const original=passage.normalize("NFKC").replace(/\s+/g," ").trim().replace(/[.!]$/,"");
    const source=original.toLowerCase();
    if (!lines.length || lines.length>2 || source!==lines.join(". ") || unresolved.test(source)) return false;
    const [first,second]=lines;
    const before=link+" "+setup+", ";
    const reversed=first.endsWith(" "+occasion);
    let reply:string|undefined;
    if (second && first===setup) reply=second;
    else if (!second && first.startsWith(before)) reply=first.slice(before.length);
    else if (!second && first.startsWith(setup)) reply=/^,? and (?:then )?(.+)$/.exec(first.slice(setup.length))?.[1];
    else if (!second && reversed) reply=first.slice(0,-occasion.length-1);
    if (!reply) return false;
    const split=reply.indexOf(" "+verb+" "),start=source.indexOf(reply);
    if (split<1 || start<0 || !explicitParticipant(original.slice(start,start+split))) return false;
    const object=reply.slice(split+verb.length+2).replace(/ (?:home|to (?:me|us|(?:my|our|the) [\p{L}-]+(?: [\p{L}-]+)?))$/u,"");
    return items.includes(object) || !reversed && object===pronoun+suffix;
  };
}

function passiveAgent(prefix:string,rest:string,noun:string,passage:string) {
  if (!(" "+prefix.replace(/ (?:was|were|had been|got)$/,"")).endsWith(" "+noun) || unresolved.test(prefix) || !rest.startsWith("by ")) return false;
  const label=rest.slice(3).split(time,1)[0];
  const name=passage.toLowerCase().indexOf(" by "+label);
  return (article.test(label) && words(label).some(w=>relation.test(w)) || name>=0 && /^\p{Lu}/u.test(passage.slice(name+4))) &&
    !/\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|noon|then|now|the time|myself|hand|mistake|accident)\b/.test(label) &&
    plainObject(label) && participant(label);
}

const possessive=(s:string)=>!unspecified.test(s) && /(?:'s|s'|^(?:my|our|your))$/.test(s);
function identifiesOwner(rest:string,item:string) {
  const object=rest.split(time,1)[0].split(/ (?:with|and|to|back|home|from|in|into|but) /,1)[0];
  const index=(object+" ").indexOf(" "+item+" ");
  if (index<1 || !startsWithItem(rest.slice(index+1),item)) return false;
  return possessive(object.slice(0,index));
}

// Keep an explicit ownership statement with the item it describes.
// Fronted items ("the bag I borrowed") and an immediate continuation
// can supply the same information as a possessive before the noun.
function namedOwner(statement:string) {
  const label=/^(?:belongs? to|belonged to|(?:is|was|were|are) (?:owned by|on loan from|the property of)) (.+)$/.exec(statement)?.[1];
  if (label) return !unspecified.test(label) && !/^(?:him|her|them|that|it|me|us)$/.test(label);
  const name=/^(?:is|was|are|were) (.+)$/.exec(statement)?.[1];
  return !!name && possessive(name);
}
function ownership(item:string,before:string,rest:string,next:string|undefined,passage:string) {
  const label=" "+item+" ";
  const text=" "+rest+" ";
  const index=text.indexOf(label);
  if (index>=0 && startsWithItem(rest.slice(index),item) && !/\b(?:and|but|while|with)\b/.test(text.slice(0,index)) &&
      !/\b(?:a|an|the|my|our|your) [\p{L}-]+ (?:and|with) /u.test(rest)) {
    const link=next?.startsWith("the "+item+" ") ? next.slice(item.length+5) : next?.match(/^(?:it|they) (.+)$/)?.[1];
    if (link && namedOwner(link)) return true;
    if (link && /^(?:is|was|were|are) (?:hers|his|theirs)$/.test(link) &&
        /\bfrom [\p{Lu}][\p{L}-]+\b/u.test(passage) && /^ from \S+(?: (?:for|at|on|during) |$)/.test(rest.slice(index+item.length))) return true;
    // In a mix-up, "ours" can introduce the two owners and the
    // possessive pronoun can identify whose item the speaker took.
    const pair=next && /^([\p{L}-]+) and i .+\bours\b.+\bi [a-z]+ (?:his|hers|theirs)\b/u.exec(next);
    if (pair && !unspecified.test(pair[1]) && !unresolved.test(next) &&
        passage.match(/\p{Lu}[\p{Ll}-]+ and I /gu)?.length===1) return true;
  }
  if (!before.endsWith(" "+item)) return false;
  if (/^.+ (?:owns?|owned) (?:the |a |an )?/.test(before) && !unspecified.test(before)) return true;
  const verb=/\b(?:was|is|were|are) .+$/.exec(rest);
  return !!verb && namedOwner(verb[0]);
}

function ownedParaphrase(lines:readonly string[],item:string,verb:string) {
  // A different action cannot borrow the verb from a separate
  // statement or a denial. A gerund inside a noun phrase (such as a
  // running start) does not report that the speaker took that action.
  if (lines.some(s=>words(s).some((w,j,parts)=>verbRoot(w)===verbRoot(verb) &&
    !(w.endsWith("ing") && /^(?:the|an?|my|our)$/.test(parts[j-1]) && parts[j+1])))) return false;
  return lines.some(line=>{
    const index=(" "+line+" ").indexOf(" "+item+" ");
    if (index<1) return false;
    const owner=words(line.slice(0,index)).at(-1)??"";
    const noun=words(line.slice(index)).join(" ");
    // "Mira's camera strap" identifies the owner of the strap.
    // "I gave Mira's poem a standing ovation" has a second object.
    const rest=noun.slice(item.length+1);
    return possessive(owner) && (startsWithItem(noun,item) ||
      /^(?:instead of|myself|ourselves|himself|herself|themselves)\b/.test(rest) ||
      /\bgave /.test(line.slice(0,index)) && article.test(rest));
  });
}

function objectGap(actor:string,verb:string,tail:string):Check|undefined {
  // Omission questions have an independent reader-aware object check.
  if (verb==="leave" && tail.startsWith("out of ") || verb==="omit") return;
  // "At" and "in" often describe an entire venue rather than the
  // path of the action. The account may name a spot inside that venue.
  const anchor=/^(out of|from|into|through|onto|under|inside|on) (?:the|my|our) (.+)$/.exec(tail);
  if (!anchor) return;
  const object=anchor[2].split(time,1)[0];
  if (!plainObject(object)) return;
  const marker=" "+anchor[1]+" ";
  const timing=tail.slice(anchor[0].indexOf(object)+object.length);
  const together=simultaneous(timing);
  // "The engine started rattling. I pulled ... out of the casing."
  // Keep both parts of the name, the immediately preceding change
  // and the complete source path. A later event is a different time.
  const onset=/^ (?:when|while) it ((?:started|began|kept|stopped) [a-z]+ing)$/.exec(timing)?.[1];
  const [whole,part,more]=object.split(" ");
  const component=onset && part && !more;
  const check:Check=(lines,passage)=>{
    if (component && (!completeReport(lines,passage) || lines.some(s=>unresolved.test(s) || disavowed.test(s)))) return false;
    const events=actions(lines,actor,verb);
    if (!events.length) return !component;
    return events.some(({own,i,rest,before})=>{
      if (!own) return false;
      if (!together(lines,i)) {
        if (!component || i!==1 || before || !article.test(lines[0])) return false;
        const prior=lines[0].replace(article,"");
        const state=whole+" "+onset;
        if (!(prior===state || prior.startsWith(state+" ") && /^(?:halfway through|during|at|on|in) (?:the|my|our) [a-z-]+$/.test(prior.slice(state.length+1))) ||
            !rest.endsWith(marker+"the "+part)) return false;
      }
      if (/\b(?:which|that)$/.test(before) && before.split(" ").length>=3 &&
          (lines[i-1]+" ").includes(" "+object+" ")) return true;
      if (/\b(?:what|thing|item)$/.test(before) && rest.startsWith(anchor[1]+" ") &&
          rest.slice(marker.length-1).replace(article,"").startsWith(object+" ") &&
          /\b(?:was|were|is|are) (?:the|a|an|my|our) .+/.test(rest)) return true;
      const [answer,where]=rest.split(marker,2);
      if (!where && before.startsWith(marker.trimStart()) && startsWithItem(before.slice(marker.length-1).replace(article,""),object)) {
        return !!answer && !vagueObject.test(answer) && !unspecified.test(answer);
      }
      const place=where?.replace(article,"");
      const parts=object.split(" ");
      const matches=place && (startsWithItem(place,object) ||
        object==="board" && /^(?:black|white|chalk|notice|pin)board\b/.test(place) ||
        parts.length===2 && startsWithItem(place,parts[1]) && i>0 && words(lines[i-1]).includes(parts[0]));
      if (!matches) return false;
      if (!vagueObject.test(answer) && !unspecified.test(answer)) return true;
      const name=/^(?:it|they) (?:turned out to be|was|were) ((?:an?|the|my|our) .+)$/.exec(lines[i+1]??"")?.[1];
      return !!name && !unspecified.test(name) && !vagueObject.test(name);
    });
  };
  if (component) check.requiresOriginal=true;
  return check;
}

function location(before:string,detail:string,asked:string,passage:string) {
  const known=scene.exec(asked)?.[0].trim();
  return [detail.trim(),before].some(it=>{
    const phrase=known && it.startsWith(known+" ") ? it.slice(known.length+1) : it;
    const place=/^(?:stuck |caught |wedged )?(next to|[a-z]+) (.+)$/.exec(phrase);
    if (!place || known && phrase===known) return false;
    return spatialDetail(place[1],place[2].split(time,1)[0],name=>{
      const offset=(" "+passage.toLowerCase()).indexOf(" "+place[1]+" "+name);
      return offset>=0 && /^\p{Lu}/u.test(passage.slice(offset+place[1].length+1));
    });
  });
}

// “The scarf Dad wore to the concert” identifies a wearer independently
// of the scarf's owner. Keep the occasion on that action, even when
// several people and items appear in consecutive sentences.
function wearer(q:string):Check|undefined {
  if (!q.includes(" wore ") || !/^(?:what|who|where|when|how|why|which) /.test(q)) return;
  const clause=/\b(?:the|that) ((?:[\p{L}-]+ ){0,2}?[\p{L}-]+) (?:that )?((?:(?:my|our) )?[\p{L}-]+) wore (?:to|at|during|for) (.+)$/u.exec(q);
  if (!clause) return;
  const [,item,who,tail]=clause;
  const owner="(?:the|an?|my|our|his|her|their|(?:(?:my|our|his|her|their) )?[\\p{L}-]+'s)";
  const named=new RegExp("^("+owner+") (?:own )?((?:[\\p{L}-]+ ){0,2}?[\\p{L}-]+)(?: for)?$","u").exec(tail);
  if (!named || !plainObject(item) || /^(?:you|he|she|they|it|someone)$/.test(who)) return;
  const [,whose,occasion]=named;
  if (!plainObject(occasion)) return;
  const garment=itemPhrase(item),size=words(item).length;
  const outerwear=/^(?:coat|overcoat|jacket)$/;
  const event=(whose==="the"?owner:whose)+" (?:own )?"+occasion;
  const end="(?:$|,| (?:and|but|when|while|after|before|because|so|at|in|on) )";
  const person=relation.test(who) ? "(?:my )?"+who : who;
  const object="(?:"+owner+" )?((?:[\\p{L}-]+ ){0,3}?[\\p{L}-]+)";
  const subject=person+" (?:had |just |finally )?(wore|was wearing|were wearing|put on|borrowed|packed|chose|picked out|got|took) "+object;
  const direct=new RegExp("^"+subject+" (?:to|at|during|for) "+event+end,"u");
  const fronted=new RegExp("^(?:at|during|for) "+event+",? "+subject+"( out of [\\p{L}-]+)?"+end,"u");
  return (lines,passage)=>{
    if (!completeReport(lines,passage) || lines.some(s=>unresolved.test(s) || disavowed.test(s) ||
        /^(?:no,|actually,|correction,)|\b(?:i doubt|was (?:just )?a joke|in (?:a|my) dream)\b/.test(s))) return false;
    const worn=lines.some(s=>/\b(?:wore|wear|wearing|worn|put on)\b/.test(s));
    return lines.some(line=>{
      const found=direct.exec(line) ?? fronted.exec(line);
      if (!found) return false;
      const [,verb,label,out]=found;
      if (!plainObject(label) || /\b(?:but|no|without|for|at|on|rather|than|over|under|except|other|another)\b/.test(label)) return false;
      // A loan or preparation for the same occasion can be a related
      // episode. It cannot prove the item was worn or override a
      // different report of who actually wore it.
      if (worn!==/^(?:wore|was wearing|were wearing|put on)$/.test(verb) ||
          !!out!==/^(?:got|took)$/.test(verb)) return false;
      const parts=words(label);
      if (garment.matches(parts.slice(-size).join(" "))) return true;
      // A loose description of outerwear can keep an association
      // only if the report mentions a single garment of that kind.
      return !worn && outerwear.test(item) && outerwear.test(parts.at(-1)!) &&
        words(lines.join(" ")).filter(w=>outerwear.test(w)).length===1;
    });
  };
}

export function eventDetailQuestion(ask:string) {
  if (ask.length>220 || /[?!;:."]|\b(?:and|or) (?:what|where|how|when|why|who|whose|which)\b/.test(ask)) return;
  return ask.replace(setting,"")
    .replace(/^(?:(?:do|can) you (?:remember|recall)|remind me) /,"");
}

// An explicit lapse of memory supplies no person, object or time.
// Preserve every other lead-in, including a denial or a correction.
export function transferReminder(ask:string) {
  const question=/^i(?:'m| am) drawing a blank\. (who did (?:i|we) [a-z]+ (?:my|our|the|an?) [^.!?;:"]+)$/u.exec(ask)?.[1];
  if (question && recipient(question,eventDetailQuestion(question))) return question;
}

// “I designed the tower in our attic” can answer who designed our
// tower. Keep the first-person actor and personal setting attached to
// the complete object. A separate sentence cannot establish this link.
export function firstPersonItem(actor:string,item:string,rest:string) {
  const prefix="the "+item+" ";
  return /^(?:i|we)$/.test(actor) && rest.startsWith(prefix) &&
    /^(?:in|inside|at) (?:my|our) [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(rest.slice(prefix.length)) &&
    !/\b(?:and|but|for|or|not)\b/.test(rest);
}

// A mention of the scene can rank above an answer, particularly if
// the question itself repeats most of the scene. For a narrow set of
// direct requests, check the missing part of the action before ranking.
// These checks can only remove options. They never supply answer text.
export function requestedEventDetail(ask:string):Check|undefined {
  ask=transferReminder(ask)??ask;
  const person=personQuestion(ask);
  if (person) return person.matches;
  const exchange=homeExchange(ask);
  if (exchange) return exchange;
  const search=reasonForSearch(ask);
  if (search) return search.matches;
  const price=decimalInquiry(ask);
  if (price!==undefined) return price ? purchase(ask) : ()=>false;
  const q=eventDetailQuestion(ask);
  const transfer=recipient(ask,q);
  if (transfer) return Object.assign(transfer,{singleRecipient:true as const});
  // "Remind me what we got ..." can end in a period.
  const sale=describedSale(ask)?.matches ?? (q ? purchase(q) : undefined) ?? acquisition(ask);
  if (sale || !q) return sale;
  const answer=methodQuestion(ask)?.matches ?? feelingQuestion(ask)?.matches ?? roomEvidence(ask,q) ?? eventAnswer(q) ?? wearer(q) ?? qualifiedEvent(ask,q);
  if (answer) return answer;
  const owner=/^whose (.+?) (?:did|was|were) (i|we) (?:[a-z]+ly )?([a-z]+)\b/.exec(q);
  if (owner && plainObject(owner[1])) {
    const [,item,actor,verb]=owner;
    if (article.test(q.slice(owner[0].length+1))) return;
    const together=simultaneous(q);
    return (lines,passage)=>{
      // Allow an independent paraphrase when the named object or
      // action is absent. A literal but incompatible action cannot
      // borrow the owner from another clause or a later event.
      const events=actions(lines,actor,verb);
      if (!lines.some(s=>(" "+s+" ").includes(" "+item+" "))) {
        // A lender can be introduced with a different name for the
        // item. A possessive on a different object alone cannot supply it.
        if (lines.some(s=>/\b(?:i|we) (?:borrowed|got|received) .+ from .+/.test(s))) return true;
        return !lines.some(s=>words(s).some(w=>possessive(w) && !/^(?:my|our|your|it's|that's)$/.test(w)));
      }
      if (verb==="borrow" && lines.some((line,i)=>{
        const loan=/^([\p{L}-]+) lent (me|us) (?:his|her|their) (.+)$/u.exec(line);
        return !!loan && loan[2]===(actor==="i"?"me":"us") && !unspecified.test(loan[1]) &&
          !/^(?:he|she|they)$/.test(loan[1]) && startsWithItem(loan[3],item) && together(lines,i) && !disavowed.test(lines[i+1]??"");
      })) return true;
      if (!events.length) return ownedParaphrase(lines,item,verb);
      return events.some(({i,own,before,rest})=>own && together(lines,i) &&
        (identifiesOwner(rest,item) || ownership(item,before,rest,lines[i+1],passage)));
    };
  }
  const continuation=continuedAction(q);
  if (continuation) return continuation;
  const agent=/^who ([a-z]+) ((?:my|our) .+)$/.exec(q);
  if (agent && completedAction(agent[1])) {
    const noun=agent[2].split(time,1)[0];
    if (!plainObject(noun)) return;
    const together=simultaneous(q);
    return (lines,passage)=>{
      if (!lines.some(s=>words(s).includes(agent[1]))) return true;
      return lines.some((s,i)=>{
        const [actor,rest]=words(s).join(" ").split(" "+agent[1]+" ",2);
        const prior=lines[i-1];
        const color=noun.match(qualifiers)?.at(-1);
        const label=color && noun.endsWith(" "+color) && prior?.includes(color) ? noun.slice(0,-color.length-1) : noun;
        const referent=prior && /^(?:it|them)\b/.test(rest) && (" "+prior+" ").includes(" "+label+" ");
        return !!rest && together(lines,i) && !disavowed.test(lines[i+1]??"") &&
          ((startsWithItem(rest,noun) || referent || firstPersonItem(actor,noun.replace(article,""),rest)) && participant(actor,prior) ||
          passiveAgent(actor,rest,noun,passage));
      });
    };
  }
  const action=directAction.exec(q);
  if (!action) return;
  const [,field,actor,verb,tail]=action;
  if (field==="what") return objectGap(actor,verb,tail);
  const item=tail.split(time,1)[0].replace(article,"");
  const extended=field==="why" && actionReasonQuestion(ask,q);
  if (extended) return extended.matches;
  if (!plainObject(item) || !article.test(tail) || item.length<4) return;
  if (field==="where" && !/^(?:find|discover|locate|meet|spot|see|catch|notice|recover)$/.test(verb)) return;
  const clock=/\b(after|before) (dawn|dark|sunrise|sunset|noon|midnight|midday|nightfall)\b/;
  const requested=clock.exec(tail);
  const together=simultaneous(tail);
  return (lines,passage)=>{
    const events=actions(lines,actor,verb).filter(event=>!(verb==="make" && /^(?:me|us) /.test(event.rest)));
    if (!events.length) return true;
    return events.some(({own,i,rest,before})=>{
      const object=rest.replace(article,"");
      if (!own || !together(lines,i)) return false;
      // An implicit cause can precede the action. When an object
      // introduced in the preceding sentence is picked up with "it",
      // leave that contextual reading to the existing evidence checks.
      if (field==="why" && /^(?:it|them)\b/.test(rest) && i>0 &&
          (" "+words(lines[i-1]).join(" ")+" ").includes(" "+item+" ")) return true;
      if (!startsWithItem(object,item)) return false;
      const detail=object.slice(item.length);
      const actual=requested && clock.exec(detail);
      if (requested && actual && requested[0]!==actual[0]) return false;
      return field==="why" ? reason(before,detail,lines[i+1],q) : location(before,detail,tail,passage);
    });
  };
}
