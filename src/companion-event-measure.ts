import type {Memory} from "./memory.ts";
import type {Actor} from "./store.ts";
import type {Recollection} from "./companion-accounts.ts";
import {directPassage} from "./companion-cues.ts";
import {personalAccounts,type CompanionRead} from "./companion-evidence.ts";
import {normalizeVoice,disclaimedReason} from "./companion-contract.ts";
import {completedAction} from "./companion-questions.ts";
import {relation} from "./companion-bindings.ts";
import {amount,distance,finished,irregular,materialQuantity,measuredAction,measuredAmount,ownDestination,quantity} from "./companion-quantity.ts";
import {unresolved,unspecified} from "./companion-event-actions.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";
import {queryTerms} from "./memory-index.ts";

const request=/^(?:((?:at|by|on|in|for|during|before|after|when) [a-z -]{2,72}), )?how (long|far|much|(?:many|much) ([a-z-]+(?: [a-z-]+){0,5})) did (i|we) ([a-z]{2,22})((?: [a-z-]+){0,16})$/;
const travel=/^(?:walk|run|hike|cycle|paddle|swim|ride|row|drive|sail|jog|ski)$/;
const timed=/^(?:wait|stay|rest|pause|queue|work|practise|practice|sleep|sit|stand|spend)$/;
const timedObject=/^(?:leave|hold|keep|cook|bake|boil|soak|heat|chill)$/;
const duration=measuredAmount+" (?:seconds?|minutes?|hours?|days?|nights?|weeks?)(?: and a half)?";
const timeUnits=/^(?:seconds|minutes|hours|days|nights|weeks)$/;
const lengths=/^(?:metres|meters|kilometres|kilometers|miles|yards|blocks)$/;
const extra=/\b(?:other|it|that|there|then|this|those|they|them|he|she|you|your|any|each|every|per|total|times?|plus|minus|between|or|and|but|when|while|since|until|before|after|during|would|could|should|will|last|next|today|yesterday|tomorrow|again|instead|script|play|story|example|game|dream|fiction|pretend|guess|estimate|average)\b/;
const location=/^ (?:at|by|outside|inside|near|beside|in|on) /;

// A specified unit belongs to the action. Never convert units or treat
// the duration of a journey as the distance travelled.
function activity(kind:string,item:string,verb:string,rest:string,occasion:string) {
  const length=kind==="far" || lengths.test(item);
  if (!travel.test(verb) && (length || !timed.test(verb) && !timedObject.test(verb))) return;
  if (timedObject.test(verb) ? !/^ (?:the|my|our|an?) .+/.test(rest) :
      rest && !location.test(rest) && !(timed.test(verb) ? rest.startsWith(" for ") || verb==="spend" && /^ [a-z]+ing\b/.test(rest) :
        /^ (?:to|from|along|across|around|through) .+|^ (?:upstream|downstream|uphill|downhill|upriver|downriver)(?: |$)/.test(rest))) return;
  const measure=item ? measuredAmount+" "+item.slice(0,-1)+"s?" : length ? distance : duration;
  const unit=new RegExp("^"+(occasion.startsWith("after ")?"(?:another )?":"")+measure+"$");
  const wait=verb==="wait" && /^( for .+?)( (?:outside|inside|near|beside|at) .+)$/.exec(rest);
  const settings=wait ? [rest,wait[2]+wait[1]] : [rest];
  if (travel.test(verb) && rest.startsWith(" to ")) settings.push(" to get"+rest);
  const matches=(line:string)=>{
    const claim=measuredAction.exec(line);
    if (!claim) return false;
    if (verb==="stay" && claim[2]==="spent" && /^ (?:at|in|inside|outside|near|beside) /.test(rest) && claim[3].endsWith(rest))
      return unit.test(claim[3].slice(0,-rest.length));
    if (!finished(verb,claim[2]) && !(verb==="spend" && claim[2]==="stayed" && location.test(rest))) return false;
    // “Waited for the train for an hour” and “waited an hour for
    // the train” identify the same wait. Keep a direct object in place.
    return settings.some(setting=>{
      const body=claim[3],prefix=setting.trim()+" for ";
      if (setting && body.startsWith(prefix) && unit.test(body.slice(prefix.length))) return true;
      return !timedObject.test(verb) && body.endsWith(setting) &&
        unit.test(body.slice(0,body.length-setting.length).replace(/^for /,""));
    });
  };
  return {matches,terms:queryTerms(rest).slice(-1)};
}

function fronted(line:string,setting:string) {
  if (line.startsWith(setting+" ") || line.startsWith(setting+", ")) return line.slice(setting.length).replace(/^,? /,"");
}

// An event can have one short incidental detail. Keep this separate
// from the match so no word in the detail can supply the requested
// item, setting, action or amount. Preserve the original sentence.
const endpoint=/ (?:before|after) (?:breakfast|lunch|dinner|work|school|sunrise|sunset|dark|(?:the )?[a-z]+ (?:started|ended|opened|closed))$/;
const circumstance=/ (?=(?:in|on|at|with|under|beside|by|from|to|into|through|near) (?:the|my|our|an?) (?:[a-z-]+ ){0,6}[a-z-]+$)/g;
const adjustment=new RegExp("\\b(?:"+amount+"|half|double|twice|another|again|extra|more|less|rest|amount|mistake|error|instead|except|only|each|per|total|plus|minus|if|until|play|rehearsal|novel|game|exercise|draft|book|film)\\b");
function incidental(tail:string) {
  return !adjustment.test(tail) && !unresolved.test(tail) && !qualification.test(tail) && !correction.test(tail) &&
    !/\b(?:video|poem|movie|sample|scene|storyboard|drawing|picture|photo|practice|test|role|simulation|hypothetical|dream|plan)\b/.test(tail) &&
    !/\b(?:than|first|second|last|next|part|additional|budget|price|discount|fee|tax|includ\w+|combin\w+|bundle)\b/.test(tail);
}

// An explicit second action can follow the whole answer. Check the
// action as well as its object. A past tense alone would also admit
// “I invented the story” or “I corrected the price”.
const sequence=/(?:,? and (?:then )?|, then )(?:i |we )?([a-z -]{3,76})$/;
const accompanying=/, ((?:carrying|wearing|holding|bringing) [a-z -]{3,64})$/;
const handling=/^(?:washed|cleaned|opened|closed|left|let|kept|kneaded|mixed|stirred|baked|served|covered|cooled|chilled|wrapped|stored|put|packed|took|held|wore|carried|brought|handed|passed|gave|carrying|wearing|holding|bringing) (?:it|them|the|my|our|an?) (?:[a-z-]+ ){0,9}[a-z-]+$/;
const movement=/^(?:went|came|walked|rode|ran|fell asleep) (?:to|for|with|in|at|by|from|on) (?:[a-z-]+ ){0,4}[a-z-]+$/;
const modifies=/\b(?:and|or|but|if|which|when|who|where|that|this|then|i|we|you|is|are|was|were|without|out|up|each|every|some|both|other|remaining|remainder|quarter|dozen|counts?|numbers?|times?|figures?|amounts?|words?|lines?|speech|fake|false)\b/;
function followOn(first:string,action:string) {
  return (handling.test(action) || movement.test(action)) && !modifies.test(action) && incidental(action) &&
    !(" "+first+" ").includes(" "+action.split(" ")[0]+" ");
}

function mainEvent(line:string,matches:(clause:string)=>boolean) {
  const detail=endpoint.exec(line);
  if (detail && incidental(detail[0]) && matches(line.slice(0,detail.index))) return true;
  const other=sequence.exec(line)??accompanying.exec(line);
  if (other) {
    const first=line.slice(0,other.index);
    if (matches(first) && followOn(first,other[1])) return true;
  }
  // The payer remains the person who spent the stated amount, even
  // when a purchase is for more than one person. Do not divide it.
  const shared=/ for (?:me|us) and (?:my|our) ([a-z]+)$/.exec(line);
  if (shared && relation.test(shared[1]) && /^(?:i|we) (?:spent|paid) /.test(line) && matches(line.slice(0,shared.index))) return true;
  // Test only a bounded final prepositional phrase. The complete
  // measurement has to be present before that phrase starts.
  for (const m of line.matchAll(circumstance)) {
    const tail=line.slice(m.index);
    if (tail.length<=84 && !/\b(?:and|or|that|which|who|where|when|was|were|i|we|they|you|it)\b/.test(tail) &&
        incidental(tail) && matches(line.slice(0,m.index))) return true;
  }
  return false;
}

export function measuredClause(ask:string,line:string,passage:string,matches:(clause:string)=>boolean) {
  return !sensitive.test(ask) && !privateReport(ask) && standaloneMeasure(passage,passage) && mainEvent(line,matches);
}

export function eventMeasureQuestion(ask:string) {
  const spoken=ask.replace(/^how much time did (i|we) spend /,"how long did $1 spend ");
  const q=request.exec(spoken);
  if (!q || sensitive.test(ask) || privateReport(ask)) return;
  const [,lead,kind,item="",actor,verb,tail]=q;
  const end=(kind==="much" ? / (?:before|after|during|at) .+$/ : / (?:before|after) .+$/).exec(tail);
  const occasion=lead??end?.[0].trim()??"";
  const physical=kind==="long" || kind==="far" || kind.startsWith("many ") && (timeUnits.test(item) || lengths.test(item));
  const body=end ? tail.slice(0,end.index) : tail;
  const rest=physical ? body.replace(/ for$/,"") : body;
  const anchor=occasion.slice(occasion.indexOf(" ")+1);
  const detail=item+rest+" "+anchor;
  if (occasion.startsWith("when ") && !(anchor.startsWith(actor+" ") && completedAction(anchor.split(" ")[1]))) return;
  if (lead && end || extra.test(detail) || unresolved.test(detail) || unspecified.test(detail) ||
      /\b(?:i|we)\b/.test(item+rest) || occasion && !queryTerms(anchor).length) return;
  // Counts and payments without a separate occasion stay with the ordinary
  // quantity reader, which also checks the entire item.
  const base="how "+kind+" did "+actor+" "+verb+rest;
  const material=kind.startsWith("much ") ? item : "";
  const check=physical ? activity(kind,item,verb,rest,occasion) :
    material ? materialQuantity(actor,verb,material,rest) : occasion && quantity(base,base+"?");
  if (!check) return;
  const terms=check.terms.length ? check.terms : queryTerms(anchor).slice(-1);
  if (!terms.length) terms.push(verb,...(Object.hasOwn(irregular,verb)?[irregular[verb]]:[]));
  const trigger=occasion.startsWith("after "+actor+" ") && completedAction(anchor.split(" ")[1]) ? anchor+" and " : "";
  const event=(line:string)=>{
    if (!occasion) {
      const local=location.test(rest) && fronted(line,rest.trim());
      return local ? local+rest : line;
    }
    if (line.endsWith(" "+occasion)) return line.slice(0,-occasion.length-1);
    // Sharing a subject doesn't generally establish order. Require
    // “then” unless the speaker left or kept something in a state.
    if (trigger && line.startsWith(trigger)) {
      const later=line.slice(trigger.length);
      if (later.startsWith("then ") || timedObject.test(verb) && /^(?:left|kept) /.test(later))
        return actor+" "+later.replace(/^then /,"");
    }
    return fronted(line,occasion);
  };
  const exact=(line:string)=>{
    const main=event(line);
    return main?.startsWith(actor+" ") && check.matches(main,"",main);
  };
  const matches=(line:string)=>!!exact(line) || mainEvent(line,l=>!!exact(l));
  // A denial of a sale need not repeat the price or the trailing
  // "for" in a question asking what the speaker sold it for.
  const target=((physical?"":item)+(verb==="sell" ? rest.replace(/ for$/,"") : rest)).trim();
  const own=material && rest && material+" "+ownDestination(rest.trim(),actor);
  return {terms,actor,verb,target,event,matches,material,own};
}

type Question=NonNullable<ReturnType<typeof eventMeasureQuestion>>;
const correction=/\b(?:wrong|mistak\w*|incorrect|lied|misremember\w*|retract\w*|withdraw\w*|correction|take that back|made (?:(?:it|that) )?up)\b/;
const denial=/^(i|we) (didn't|did not|never) ([a-z]+)\b/;
const qualification=/\b(?:or|but|no|estimated?|roughly|nearly|almost|guess\w*|doubt\w*|confused|uncertain|hazy|jok\w*|kidding|pretend\w*|imag\w*|dream\w*|script|story|example|fiction|believe|wish|instead|actually|fewer|more|less)\b/;
const modifier="(?:about|around|only|approximately|roughly|almost|nearly)";
const approximate=new RegExp("\\b"+modifier+" (?:"+amount+"\\b|an? |[€$£¥₹])");
const measuredTail=new RegExp(" for (?:"+modifier+" )?(?:"+duration+"|"+distance+"|that long|that far)$");
const observation=/^(?:(?:it|they) came (?:with|out)|(?:i|we) got an?|(?:i was|we were) ready to) [a-z -]{2,65}[.!]?$/;
const reaction=/^(?:it was|i was|we were|(?:i|we) felt) (?:very |really |so )?(?:sunny|warm|cold|nice|fun|beautiful|tired|exhausted|relieved|happy|proud)(?: by then)?[.!]?$/;

// A physical condition of a possession or custody of a document can
// follow the measurement. A payment by a relative, a second amount
// or a qualification of what a document says can change the answer.
const condition=/^(?:my|our) (?:[a-z-]+ ){1,3}(?:was|were) (?:still |really |very )?(?:wet|dry|soaked|damp|muddy|dirty|clean|warm|cold|hot|frozen|dusty|heavy|light|torn|stained|scratched)[.!]?$/;
const custody=/^(?:my|our) ([a-z-]+) (?:still )?(?:has|had|kept|held|saved|filed|stored|carried) (?:the|my|our) (?:receipt|invoice|ticket|slip|voucher|confirmation|certificate|paperwork|documents?)[.!]?$/;
function incidentalState(line:string) {
  if (!incidental(line) || modifies.test(line.split(/ (?:was|were) /,1)[0])) return false;
  const holder=custody.exec(line);
  return condition.test(line) || !!holder && relation.test(holder[1]);
}

// Check the complete original, including a possible qualification after
// the answer. Only an incidental observation may follow it. In that case
// disclose just the exact first sentence and label it as an excerpt.
export function standaloneMeasure(passage:string,first:string,next?:string) {
  if (sensitive.test(passage) || privateReport(normalizeVoice(passage)) || !directPassage(passage,first,true)) return false;
  if (!next) return true;
  const line=normalizeVoice(next);
  const other=/^(?:i|we) ([a-z -]{3,76})[.!]?$/.exec(line);
  if (other && followOn(normalizeVoice(first),other[1])) return true;
  return incidentalState(line) || reaction.test(line) || observation.test(line) && !unresolved.test(line) && !qualification.test(line) &&
    !correction.test(line) && !disclaimedReason(line) &&
    !/\b(?:and|another|double|half|twice|lying|acting|seconds?|minutes?|hours?|miles?|dollars?|amount|figure|number|count)\b/.test(line);
}

// A denial can omit the amount or apply to every occasion. It must
// still name the action and the complete item, not just its last word.
function objection(q:Question,line:string) {
  // A second action, qualifier or correction can invalidate the
  // standalone answer. None of these shortened lines can supply one.
  const competing=line.replace(/^(?:actually|in fact|correction)[,:]? /,"")
    .split(/,? (?:and|but|then|because|the next day)\b/,1)[0];
  if (q.matches(line) || q.matches(competing)) return "competing";
  const main=q.event(line);
  if (!main && /\b(?:before|after|during|at)\b/.test(line)) return;
  let body=main??line;
  if (q.own && body.endsWith(" "+q.own)) body=body.slice(0,-q.own.length)+q.target;
  if (!(q.actor==="i" ? /\b(?:i|my)\b/ : /\b(?:we|our)\b/).test(body)) return;
  const claim=body.replace(measuredTail,"");
  const deny=denial.exec(body);
  const substance=q.material && claim.endsWith(" "+q.material);
  if (deny && (main || deny[2]==="never") && deny[1]===q.actor &&
      (deny[3]===q.verb || finished(q.verb,deny[3])) && (!q.target || claim.endsWith(" "+q.target) || substance)) return "withdrawn";
  const subject=q.target.replace(/^(?:(?:for|on|in|at|along|by) )?(?:the|my|our) /,"");
  const named=claim.replace(/ (?:wait|story|amount|count|distance|time)$/,"");
  const names=!subject || substance || named.endsWith(" "+subject) || body.includes(" "+subject+" "+q.actor+" ") ||
    body.includes(" "+subject+" wrong");
  if (names) {
    if (correction.test(body)) return "withdrawn";
    if (!deny && (unresolved.test(body) || qualification.test(body) || approximate.test(body))) return "uncertain";
  }
}

export function measuredEvent(memory:Memory,actor:Actor,at:CompanionRead,q:Question):Recollection[] {
  const records=personalAccounts(memory,actor,at,q.terms,"sequence");
  const answers=new Map<string,Recollection>();
  let withdrawn="",uncertain="",competing="";
  for(const {source,passage} of records) {
    const [first,next,...more]=passage.split(/(?<=[.!?])\s+/);
    const line=normalizeVoice(first).replace(/[.!]$/,"");
    const when=source.occurred_at,verified=at.wholeReports?.has(source);
    if (verified && q.matches(line) && !more.length && standaloneMeasure(passage,first,next)) {
      answers.set(line,{source,passage:first,via:next?"excerpt":"event"});
      continue;
    }
    for (const sentence of [first,next,...more]) {
      if (!sentence) continue;
      const veto=objection(q,normalizeVoice(sentence).replace(/[.!]$/,""));
      // A weak or dependent correction cannot resolve an existing
      // conflict. It can withhold an older answer pending a fresh one.
      if (verified && veto==="withdrawn") withdrawn=when;
      else if (verified && veto==="competing") competing=when;
      else if (veto) uncertain=when;
    }
  }
  const live=[...answers.values()].filter(a=>a.source.occurred_at>withdrawn);
  return live.length===1 && competing<=withdrawn && live[0].source.occurred_at>uncertain ? live : [];
}
