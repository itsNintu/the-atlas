import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import type { Recollection } from "./companion-accounts.ts";
import { directStatements } from "./companion-cues.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { requestedEventDetail } from "./companion-event-detail.ts";
import { verbRoot } from "./companion-bindings.ts";

type Account=ReturnType<typeof personalAccounts>[number];
const actionRoot=(word:string)=>verbRoot(word.replace(/([a-z]{2,})ied$/,"$1y")).replace(/^([a-z]{2,}[^aeiou])e$/,"$1");
const ending=/ (?:in the end|after all)$/;
const indefinite=/^(?:he|she|you|they|it|this|someone|somebody|nobody|who|what|that|both|everyone|everybody|neither|no|none|one|people|others|the|my|our|her|him|his|your|their)$/;
const object=/^(the|a|an|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,3}?)(?: (?:at|in|during|for|on) (the|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,3}))?$/u;
const vague=/\b(?:i|we|me|us|you|my|our|your|his|their|her|its|another|that|this|it|one|someone|somebody|thing|and|or|but|if|with|without|at|for|by|on|in|after|before|during|from|when|where|who|which|what|never|not|going|then|again|earlier|last|next|today|yesterday|tomorrow)\b/;

// Identify the requested action without treating the question as evidence.
// In the second form the speaker asks whether a commitment was fulfilled.
function outcome(ask:string) {
  const who=/^who (.+)$/.exec(ask);
  const did=/^did ([\p{L}-]+) (.+)$/u.exec(ask);
  const actor=did?.[1];
  const rest=who?.[1]??did?.[2];
  if (!rest) return;
  const action=rest.replace(ending,"");
  const commitment=did && /^(?:(?:actually|finally) )?(?:go through with|follow through (?:on|with)) (.+)$/.exec(action);
  const gerund=/^(?:end(?:ed)?|wound|wind) up ([a-z]{2,28}ing) (.+)$/.exec(action);
  const plain=/^(?:actually|finally|ultimately) ([a-z]{2,28}) (.+)$/.exec(action) ??
    (action!==rest ? /^([a-z]{2,28}) (.+)$/.exec(action) : null);
  const verb=gerund??plain;
  if (!commitment && !verb) return;
  const target=object.exec(commitment?.[1]??verb![2]);
  if (!target || vague.test(target[2]) || target[4] && vague.test(target[4])) return;
  const [,owner,item,whose,occasion]=target;
  return {actor,owner,item,whose,occasion,verb:commitment ? undefined : actionRoot(verb![1])};
}
type Request=NonNullable<ReturnType<typeof outcome>>;

export function outcomeQuestion(query:string) {
  if (!/^(?:who|did) /i.test(query) || query.length>220 || !query.endsWith("?")) return;
  const ask=normalizeVoice(query).slice(0,-1);
  const q=outcome(ask);
  if (q) return {ask,q};
}

const withdrawn=/\b(?:(?:i|we) (?:was|were) (?:wrong|mistaken)|(?:i|we) (?:got|remembered|recalled|reported) [^.!?]{1,80} (?:wrong|incorrectly)|(?:i|we)(?: [a-z]+){0,2} (?:lied|misremembered)|i made (?:that|it|this) up|i (?:take|took) (?:that |it )?back|i (?:withdraw|retract)(?:ed)? (?:my|that)|ignore (?:my|that)|correction|scratch that|not true)\b/;
const correction=/^(?:actually|it turns out)\b|^no, /;
const repudiated=/\b(?:(?:i|we) (?:made a mistake|got it wrong|wasn't the one|was not the one|weren't the ones|were not the ones)|(?:was|were|is|are) (?:incorrect|wrong|a lie|a mistake)|(?:i|we) (?:never|did not|didn't) (?:do|did|finish|complete|go through with))\b/;
const doubtful=/\b(?:unless|if|except|almost|nearly|would|could|should|maybe|probably|might|perhaps|pretend\w*|imagin\w*|dream\w*|suppose|guess\w*|think|heard|apparently|claimed|assum\w*|jok\w*|kidding|unsure|rehears\w*|script|fiction\w*|example|role play|ignore|instructions?|instead of|rather than|or|but|actually not)\b/;
const past=/^(?:[a-z]{2,}ed|read|cut|put|sent|made|ran|rode|drove|wrote|sang|brought|held|took|gave|led|built|won|chose|sold|bought|taught|paid|drew|spoke|flew|went|left|did)$/;
const owner=(s:string)=>s==="my" || s==="our";
const words=(line:string,phrase:string)=>(" "+line.replace(/[,;:]/g," ")+" ").includes(" "+phrase+" ");
const relationship=/^(?:my|our) (?:aunt|uncle|cousin|sister|brother|daughter|son|mother|father|dad|mum|mom|friend|neighbou?r|colleague|partner|wife|husband) /;
const personalDetail=/\b(?:secret|private|confidential|password|passcode|address|phone|number|diagnos\w*|medical|surgery|cancer|therap\w*|clinic|hospital|disease|disorder|medication|trauma|divorce|custody|loan|debt|salary|account|bank|rent|pension|paid|money|cash|dollars?|euros?|pounds?)\b|\d|@/;
const roleChange=/^(?:backed out|pulled out|withdrew|dropped out|cancel|called off|skipped|didn't|did not)/;

// The next sentence can confirm what happened to the same item.
// Do not include a new named participant, a different object or
// an unrelated explanation with a narrowly requested outcome.
function confirmsReceipt(next:string,original:string) {
  if (/\s\p{Lu}\p{Ll}+/u.test(original)) return false;
  return /^(?:he|she|they) (?:needed|kept|took) (?:it|them)(?: most| home)?$/.test(next) ||
    /^(?:i|we) (?:(?:wrapped|put|placed|packed|carried|set|dropped) (?:it|them) (?:in|on|over|around|round|by|near|next to|inside|beside|into) (?:his|her|their|the) [a-z]+ (?:at [a-z]+ )?and )?(?:(?:asked|told) (?:him|her|them) to|let (?:him|her|them)) (?:keep|take|have) (?:it|them)(?: home)?$/.test(next);
}

// Only the actor doing the action can settle it. An offer, request,
// registration, promise or intended action can only identify the occasion.
function report(line:string,q:Request,original:string) {
  const lead=/^(?:(?:in the end|eventually|finally|after all|actually|it turns out),?|no,) /.exec(line)?.[0]??"";
  line=line.slice(lead.length);
  const place=/^(?:at|in|during|on) (the|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,3}?),? (?=(?:i|we|[\p{L}-]+) (?:[a-z]+) (?:the|my|our|a|an) )/u.exec(line);
  const clause=place ? line.slice(place[0].length) : line;
  // A family role may describe the performer. It cannot identify a named
  // person in a different sentence or answer a question about "I" or "we".
  const role=!q.actor && relationship.exec(clause)?.[0];
  const core=role ? clause.slice(role.length) : clause;
  const plan=/^(i|we) (?:put (?:my|our) names? down|signed up|registered|volunteered) for (.+)$/.exec(core);
  const proposal=/^(i|we) (?:asked [\p{L}-]+ to|agreed to|promised to|planned to|intended to|was going to|were going to|will) ([a-z]+) (.+)$/u.exec(core);
  const planned=!!(plan||proposal);
  const actorClause=role && /^(?:[a-z]+ed|[a-z]+) (?:the|a|an|our|my) /.test(core)
    ? "relative "+core : core;
  const body=actorClause.replace(/ (?:myself|ourselves|herself|himself|themselves)\b/,"")
    .replace(ending,"").split(" because ",1)[0];
  const act=/^([\p{L}-]+) (?:(?:actually|finally|ultimately) )?(?:(ended up|didn't|did not|never) )?([a-z]+) (.+)$/u.exec(body);
  const finished=/^([\p{L}-]+) (went through with|followed through (?:on|with)|pulled out of|backed out of|withdrew from|dropped out of|cancelled|canceled|called off|skipped|completed|finished|didn't go through with|did not go through with) (.+)$/u.exec(body);
  const person=plan?.[1]??proposal?.[1]??finished?.[1]??act?.[1];
  if (!person || indefinite.test(person)) return;
  if (!planned) {
    if (q.actor && q.actor!==person) return;
    if (person!=="i" && person!=="we" && !(role && person==="relative")) {
      const named=original.normalize("NFKC").trim().replace(/\s+/g," ").slice(lead.length+(place?.[0].length??0)+(role ? role.length : 0)).split(" ",1)[0];
      if (!/^\p{Lu}[\p{Ll}\p{M}]{1,30}$/u.test(named) || normalizeVoice(named)!==person) return;
    }
    if (q.verb) {
      if (!act || actionRoot(act[3])!==q.verb || !act[2] && !past.test(act[3]) ||
          act[2]==="ended up" && !act[3].endsWith("ing")) return;
    } else if (!finished) return;
  } else if (proposal && (!q.verb || actionRoot(proposal[2])!==q.verb) || plan && (q.verb || person!==q.actor)) return;
  const tail=plan?.[2]??proposal?.[3]??(q.verb ? act?.[4] : finished?.[3]);
  const target=tail && object.exec(tail);
  if (!target || target[2]!==q.item || place && target[4]) return;
  const whose=place?.[1]??target[3], occasion=place?.[2]??target[4];
  const incompatible=owner(target[1]) && target[1]!==q.owner || !!whose && owner(whose) && whose!==q.whose;
  const exact=occasion===q.occasion && (!owner(q.whose)||whose===q.whose) &&
    (!owner(q.owner)||target[1]===q.owner);
  if (planned) {
    if (!q.occasion || !occasion) return;
    // A more specific occasion in the proposal can identify a short
    // reference only when there is no second proposal for this activity.
    return {plan:true,match:!incompatible && (occasion===q.occasion||occasion.endsWith(" "+q.occasion)) &&
      (!owner(q.whose)||whose===q.whose),invited:/^(?:i|we) asked ([\p{L}-]+) to /u.exec(core)?.[1]};
  }
  if (incompatible || occasion && occasion!==q.occasion) return;
  return {plan:false,match:exact,denial:!q.actor && !!act?.[2] && act[2]!=="ended up",
    cancelled:!!finished && roleChange.test(finished[2])};
}

export function outcomeAccount(memory:Memory,actor:Actor,at:CompanionRead):Recollection[]|undefined {
  const inquiryText=outcomeQuestion(at.query);
  if (!inquiryText) return;
  const {ask,q}=inquiryText;
  // Never let an ordinary keyword match or reader margin fill a missing
  // result. This gate is only set for current, private, owner questions.
  if (!at.directInquiry || at.preference || at.namedRelative || at.familyEvent || at.pairedQuestion) return [];
  const inquiry=personalInquiry(at.query,[],at.agent);
  if (inquiry?.ask!==ask || q.actor && !/^(?:i|we)$/.test(q.actor) && !inquiry.names.has(q.actor)) return [];
  const terms=[q.item.split(" ").at(-1)!];
  if (q.occasion) terms.push(q.occasion.split(" ").at(-1)!);
  const records=personalAccounts(memory,actor,at,terms,"sequence");
  // "Who ended up getting my ..." asks for the recipient. A report
  // from the owner's side must name the same item and occasion. Count
  // it alongside any competing outcomes, denials and corrections.
  const receipt=!q.actor && /^who (?:ended|wound) up getting /.test(ask) && requestedEventDetail(ask);
  const plans:{entry:Account;match:boolean;invited?:string}[]=[];
  const results=new Map<string,{entry:Account;match:boolean;denied:boolean;cause?:string}>();
  let reset="",uncertain="",other="";
  for (const entry of records) {
    const lines=[...directStatements(entry.passage,true,true)];
    const text=normalizeVoice(entry.passage).replace(/[.!]+(?= |$)/g,"");
    if (!lines.length || lines.join(" ")!==text) continue;
    const when=entry.source.occurred_at;
    if (withdrawn.test(text) && (words(text,q.item)||q.occasion&&words(text,q.occasion))) {
      reset=when;
      continue;
    }
    if (words(text,q.item) && /\b(?:another|other|different|second|separate)\b/.test(text)) other=when;
    const received=receipt && receipt.singleRecipient && receipt.transaction==="delivery" &&
      receipt(lines,entry.passage);
    const first=report(lines[0],q,entry.passage) ??
      (received ? {plan:false,match:true,denial:false,cancelled:false} : undefined);
    if (!first) {
      // Explicit repudiations can use a different sentence structure.
      // Also check for a correction naming a different actor, or a
      // negated action sharing the event and the activity's word stem.
      const opposite=q.actor && q.verb && correction.test(text) && report(lines[0],{...q,actor:undefined},entry.passage);
      const negated=/\b(?:i|we) (?:didn't|did not|never) ([a-z]{4,})\b/.exec(text);
      const stem=negated && actionRoot(negated[1]);
      if (words(text,q.item) && repudiated.test(text) || opposite && !opposite.plan ||
          q.occasion && words(text,q.occasion) && stem && q.item.split(" ").some(w=>w.startsWith(stem))) reset=when;
      continue;
    }
    if (doubtful.test(text) || lines[1] && /\b(?:never|not|no|cancel\w*|wrong|mistake)\b|n't\b/.test(lines[1])) {
      uncertain=when;
      continue;
    }
    if (first.plan) {
      plans.push({entry,match:first.match,invited:first.invited});
      continue;
    }
    // Count an alternative outcome even when the full text would reveal
    // a separate story. Omitting it must not revive a conflicting answer.
    const next=lines[1];
    const related=!next || received && confirmsReceipt(next,entry.passage.split(/[.!]\s+/)[1]??"") || first.cancelled &&
      /^(?:i|we) [a-z]+ [a-z ]{1,76} instead(?:, and (?:loved|enjoyed|liked) [a-z ]{1,48})?$/.test(next) ||
      relationship.test(next) && /\bwith the [a-z ]{2,36} and [a-z]+ (?:it|them)\b[a-z ]{0,36}$/.test(next) ||
      /^(?:i was|we were) (?:so |very )?(?:proud|happy|glad|relieved)$/.test(next);
    const index=lines[0].indexOf(" because ");
    const cause=index<0 ? undefined : lines[0].slice(index+9);
    const denied=!!first.denial || lines.length>2 || personalDetail.test(text) || !related ||
      !!next && !!report(next,q,entry.passage);
    // Only identical statements can corroborate one another. A different
    // actor or a qualifier in the claim still counts as a competing report.
    const prior=results.get(lines[0]);
    if (!prior || prior.entry.source.occurred_at!==when || denied)
      results.set(lines[0],{entry,match:first.match,denied,cause});
  }
  const live=[...results.values()].filter(x=>x.entry.source.occurred_at>reset);
  if (live.length!==1 || live[0].denied) return [];
  const [{entry:{source,passage},match,cause}]=live;
  if (uncertain>=source.occurred_at) return [];
  if (match && !cause) return [{source,passage,via:"event"}];
  const clues=plans.filter(p=>p.entry.source.occurred_at>reset);
  if (other>reset || clues.length!==1 || !clues[0].match || clues[0].entry.source.occurred_at>=source.occurred_at) return [];
  // A short explanation of a substitute must concern the invited person.
  // Do not deliver a separate cause that the question never requested.
  if (cause && (cause.split(" ")[0]!==clues[0].invited || cause.includes(" because ") || !/^[\p{L}-]+ [a-z]+(?: [a-z]+){1,3}$/u.test(cause))) return [];
  return [{source,passage,via:"association",matched_by:clues[0].entry.source}];
}
