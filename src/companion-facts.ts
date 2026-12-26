import { reasonForSearch } from "./companion-event-detail.ts";
import { linkedLocation, propertyFilter } from "./companion-fields.ts";
import { storedItem, storageInquiry, storageMatch, storageProperty } from "./companion-storage.ts";
import { attributedField, requestedRoleName } from "./companion-bindings.ts";
import { directStatements, readTurn } from "./companion-cues.ts";
import { isCompanionPredicate, multipartEpisode, partialStatementSQL } from "./companion-contract.ts";
import { linkVocabulary, rootWord, specificAnswer } from "./companion-links.ts";
import { peopleQuestion, peopleFacts } from "./companion-people.ts";
import { familiarQuestion, familiarFacts } from "./companion-familiar.ts";
import { bookingQuestion, bookingReminder, bookingFacts } from "./companion-booking.ts";
import { scheduleFacts, scheduleQuestion, meetingFacts, meetingQuestion, unrelatedSchedule } from "./companion-schedule.ts";
import { stanceField } from "./companion-topics.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { smallAudience } from "./companion-audience.ts";
import { queryTerms } from "./memory-index.ts";
import type { Store } from "./store.ts";
import { relativeEdge, relativeQuestion } from "./recall-kinship.ts";
import type { CompanionRead } from "./companion-evidence.ts";

type Inquiry=NonNullable<ReturnType<typeof personalInquiry>>;
type Options={
  workspace:string; agent:string; recordedAt:string; validAt:string;
  thread?:string; prime:(rows:any[])=>unknown; effective:(row:any)=>any;
  connects?:(id:string,person:NonNullable<CompanionRead["namedRelative"]>)=>boolean;
  target?:(fact:any)=>string|undefined;
  depends?:(child:any,parent:any)=>void;
};
// "Check for change" and "my parking change" refer to money. They
// don't by themselves request every place the money was ever kept.
const timeLanguage=(text:string)=>text.replace(/\b(?:check for|look (?:in )?for|out of|(?:keep|find|put|store) (?:my|our|the)(?: [\p{L}-]+){0,3}|loose|spare|exact) change\b/gu,"coins");
const chronology=/\b(?:was different|change\w*|then and now|what got in the way|how (?:did|have) (?:we|i) (?:get|go|move)|used to|compared?|the old|original\w*|prior|earlier|before|back then|over time|instead|which did i|did i (?:use|want)|first plan)\b/;
const standing=/^(?:prefers?_when_|asks(?:_|$)|requests?$)/;
const desire=/\b(?:want|wanted|keep|idea|decide\w*|plan|chosen?|settle\w*|ended up|suggest\w*|position|prepared to|agree\w*|(?:a|the|my) limit)\b/;
const tastes=/\b(?:prefer\w*|favou?rite|usual\w*|like (?:it|best|most)|like to|enjoy|taste)\b/;
const locations=/\b(?:where|place|upstairs|downstairs|above|below|building|which (?:room|floor)|entrance|directions)\b/;
const timetable=/\b(?:when|days?|time|morning|evening|regular|usual\w*|each|every|often|how long|date|before|after|now)\b/;
const decision=/\b(?:plan|decide\w*|chose|settle\w*|want\w*|choice|promise\w*)\b/;
const family=/\b(?:our|my) (?:(?:younger|older|youngest|big|eldest|little|great|step|half|best) )?(sister|brother|mother|father|friend|cousin|daughter|son|grandmother|grandfather|wife|husband|partner|uncle|aunt)\b/;
const quantifier=/\b(?:\d+(?:\.\d+)?|once|twice|daily|monthly|weekly|hourly|every|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|thousand|a few|several|none)\b/;
const payment=/[£€$¥₹]|\b(?:costs?|pays?|paid|pounds?|dollars?|euros?|cents?|rent|fee|price|rate|salary|charge)\b/;
const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").replaceAll("_"," ");
const describe=(m:any)=>normalize(m.subject+" "+m.predicate+" "+m.object);

// "Where does that route take me?" cannot identify "takes coffee
// black". Inflections of the same weak verbs are still weak clues.
const incidental=new Set("keep take once give bring put make say".split(" ").map(rootWord));
const contentWord=(word:string)=>!incidental.has(word);
const aliasField=/\b(?:nickname|alias|pseudonym|moniker)$/;
const naming=/\b(?:name|named|called|nickname|alias|pseudonym|title|moniker)\b|\bwhat (?:do|did) (?:we|i) (?:\w+ )?call\b/;
const labelPredicate=/^(?:calls?|named?|titled?)$|\b(?:name|nickname|alias|title|pseudonym|moniker)$/;
const dwelling=/^(?:home(?: base| town)?|residence|(?:lives?|resides?)(?: in| at| near)?|moved? to|based in|living arrangement)$/;
type Row={m:any; text:string; support:string; statements:string[]};

// A person can ask for a brief introduction without using any of the
// specific terms in their job or pastime. Recognize only a direct pair
// of self-questions, so a mention in somebody else's story is inert.
const introduction=/^(?:please )?(?:(?:do|can|could|would|will) you )?(?:remember|recall|tell me|show me|remind me|describe|summari[sz]e|sum up|give me)(?: (?:a|one|two) (?:(?:brief|short|quick) )?(?:summary|lines?|sentences?)(?: each)?)?(?: (?:of|on|about|for))? /;
function profileRole(part:string):keyof typeof roleEvidence|undefined {
  const phrase=part.replace(/^what(?:'s| is| are) /,"");
  if (/^(?:my (?:day job|job|work|occupation|career|profession)|what (?:do )?i do for (?:work|a living))$/.test(phrase)) return "work";
  if (/^my (?:hobby|pastime)$/.test(phrase)) return "hobby";
  const activity=/^what (?:do )?i (play|do) (?:for fun|as a hobby|in my (?:spare|free) time|outside (?:of )?work)$/.exec(phrase);
  if (activity) return activity[1]==="play" ? "play" : "hobby";
}

// Match the asserted value at the place the speaker names the role.
// Sharing a pastime with a coworker is insufficient evidence of a job.
const roleEvidence={
  work:{fields:["works_as","employed_as","job","job_title","occupation","profession","current_role"],
    lead:/^(?:i (?:(?:now|currently) )?work(?: as)?|my (?:day )?(?:job|profession|occupation) is|i(?:'m| am)(?: now| currently)?) /},
  play:{fields:["plays","plays_in_*","plays_on_*","plays_for_*"],
    lead:/^(?:(?:in my (?:free|spare) time|for fun),? )?i (?:(?:now|currently) )?play /},
  hobby:{fields:["hobby","pastime","hobbies"],
    lead:/^(?:my (?:current )?(?:hobby|pastime) is|in my (?:free|spare) time,? i) /},
};

// A familiar place or job can locate a story without answering the
// question. A static profile value cannot supply an action at the place,
// an emotional reaction, or a reason for wanting different work.
// Run this exclusion even when the caller has disabled companion cues.
const occupations=new Set([...roleEvidence.work.fields,"works_at","works_for","employer","employed_by"]);
export function incidentProfileFilter(query:string) {
  if (query.length>400) return;
  const ask=normalize(query).trim().replace(/[?!.]+$/,"").replace(/\s+/g," ");
  if (/[.!?;]/.test(ask)) return;
  if (reasonForSearch(ask)?.item==="job")
    return (m:{predicate:string})=>!occupations.has(normalize(m.predicate).replaceAll(" ","_"));
  const action=/\b(?:what|which)(?: [\p{L}-]+){0,3} did (?:i|we) (?:do|make|leave|give|receive|trade|exchange|bring|carry|take|send|find|see|hear)\b/u.test(ask);
  const reaction=/\b(?:what (?:won (?:me|us) over|made (?:me|us) (?:so |really )?(?:feel|happy|glad|nervous|anxious|uneasy|excited|sad|angry|worried|proud|upset|embarrassed))|how did (?:i|we) feel)\b/.test(ask);
  if (!action && !reaction) return;
  // Leave full questions about a residence, plans or directions to the
  // existing field readers, including a second question on the same line.
  if (/\b(?:where|address|residence|postcode|zip code|(?:which|what) (?:house|flat|apartment|place|town|street)|(?:move|moving|relocation) plans?|(?:and|also) (?:when|where|what(?:'s| (?:was|is))|which (?:day|date)))\b/.test(ask)) return;
  return (m:{predicate:string})=>{
    const key=normalize(m.predicate);
    return !dwelling.test(key) && !/^(?:moving|relocation|housing) plans?$/.test(key);
  };
}

function introductionRequest(line:string) {
  if (!line.includes(" and ")) return;
  const parts=line.replace(introduction,"").split(/,? and /);
  if (parts.length!==2) return;
  // "My job and hobby" shares the determiner across both nouns.
  if (/\bmy [a-z ]+$/.test(parts[0]) && /^[a-z ]+$/.test(parts[1]) && !/^(?:what|my) /.test(parts[1]))
    parts[1]="my "+parts[1];
  const [left,right]=parts.map(profileRole);
  if (!left || !right || left===right || (left!=="work" && right!=="work")) return;
  const roles=[left,right];
  const fields=roles.flatMap(role=>roleEvidence[role].fields);
  return {roles,fields,activity:roles.includes("play"),selected:new Set<object>()};
}

type Introduction=NonNullable<ReturnType<typeof introductionRequest>>;

// Generic hits can crowd older roles out of both bounded windows.
// Take four candidates per indexed field, including qualified team roles,
// inside the existing candidate budget. Only fixed field templates use
// wildcards. A role in a question has only letters, spaces or hyphens.
// The same witness, audience and effective-state checks still apply.
function roleCandidates(store:Store,at:Options,fields:string[]) {
  return fields.flatMap(field=>store.all(`SELECT * FROM memories INDEXED BY memory_owner_basics
    WHERE workspace_id=? AND scope=? AND lower(subject)='alex' AND kind!='episode'
      AND lower(replace(predicate,' ','_')) GLOB ? AND recorded_from<=?
    ORDER BY lower(replace(predicate,' ','_')),recorded_from DESC,id LIMIT 4`,
    at.workspace,"agent:"+at.agent,field,at.recordedAt));
}

function introductionFacts(request:Introduction, pool:Row[]) {
  request.selected.clear();
  for (const role of request.roles) {
    const {fields,lead}=roleEvidence[role];
    const matches=pool.filter(({m,support})=>{
      if (normalize(m.subject)!=="alex" || !lead.test(support)) return false;
      const field=normalize(m.predicate).replaceAll(" ","_");
      if (!fields.some(p=>p.endsWith("*") ? field.startsWith(p.slice(0,-1)) : field===p)) return false;
      if (field==="current_role" && !/\b(?:work|job|profession|occupation)\b/.test(support)) return false;
      if (/\b(?:not|never|no longer|used to|pretend|if|fictional|in (?:my|the) (?:story|play|novel|script))\b/.test(support) ||
          role==="play" && /\b(?:profession(?:ally)?|for a living|for (?:money|pay)|paid|work|job|career)\b/.test(support)) return false;
      const value=normalize(m.object).replace(/^(?:an?|the) /,"");
      const account=support.replace(lead,"").replace(/^(?:an?|the) /,"");
      return value.length>=2 && account.startsWith(value) && /^(?:$|[ ,])/.test(account.slice(value.length));
    });
    if (matches.length===1) request.selected.add(matches[0].m);
  }
  return [...request.selected];
}

// A direct introduction can answer a question about a name. It cannot
// supply evidence of a different action involving that person or topic.
function introductionRole(m:any,statements?:string[]) {
  const owner=normalize(m.subject)==="alex",key=normalize(m.predicate);
  const label=owner ? m.object : m.subject;
  if (!/^\p{Lu}[\p{L}\p{M}'-]*(?: \p{Lu}[\p{L}\p{M}'-]*){0,3}$/u.test(label)) return;
  const person=normalize(label);
  const role=owner ? key.replace(/^has /,"")
    : /^(?:is|relation|relationship)$/.test(key) && normalize(m.object).startsWith("my ") ? normalize(m.object).slice(3) : "";
  if (!/^[\p{L}-]+(?: [\p{L}-]+){0,3}$/u.test(role)) return;
  const lines:string[]=statements??m.supports.flatMap((s:any)=>
    s.role==="user" && s.excerpt && s.excerpt.length<=360 ? [...directStatements(s.excerpt,true,true)] : []);
  if (lines.some(s=>{
    const line=s.replace(/ now$/,"");
    return line===person+" is my "+role || line===person+"'s my "+role || line==="my "+role+" is "+person;
  })) return role;
}

function relevantFact(q:Inquiry) {
  const bound=attributedField(q.ask,q.names);
  const proposal=q.ask===q.full && q.primary===q.ask
    ? /^(?:(?:did|do) i (?:support|oppose|back|favou?r|prefer|want)|(?:was|am) i (?:in favou?r of|against)|what (?:was|is) my argument (?:for|against)) ([\p{L}\p{M}\p{N}' -]{2,80})$/u.exec(q.ask)?.[1]
    : undefined;
  const person=/^who(?:'s| is| was) ([\p{L}-]+) to me$/u.exec(q.ask)?.[1];
  const askWords=queryTerms(q.full).map(rootWord);
  const identity=/^(?:who (?:gave|taught|served|took)|which (?:one|of))\b|\b(?:related to|relationship)\b/.test(q.ask);
  return (m:any,statements?:string[])=>{
    const key=normalize(m.predicate),subject=normalize(m.subject),value=normalize(m.object);
    if (unrelatedSchedule(q.ask,key)) return false;
    if (bound) return bound.fact(subject,key,value);
    if (m.kind!=="assertion") return true;
    // “I want a bike because the buses are crowded” says nothing about
    // supporting the buses. A friend's vote cannot supply the user's side.
    if (proposal && stanceField.test(key.replaceAll(" ","_"))) {
      if (subject!=="alex") return false;
      const [choice,reason]=value.split(/,? (?:because|since|so that) /,2);
      const names=(s:string)=>(" "+s.replace(/[,.;!?]/g," ")+" ").includes(" "+proposal+" ");
      if (reason && names(reason) && !names(choice)) return false;
    }
    if (/\bstatus$/.test(key) && /^where did (?:i|we) /.test(q.ask)) return false;
    const relation=/^(?:is|relationship|relation)$/.test(key) && /^(?:my|our|alex's) /.test(value);
    if (relation) return person ? person===subject : !!identity || askWords.includes(rootWord(value.split(" ").at(-1)!));
    if (subject!=="alex") {
      if (person) return false;
      // The person's name alone cannot identify a preference or job.
      if (/\b(?:prefers?|likes?|favou?rite|enjoys?|works?|job|employer|occupation|profession)\b/.test(key) &&
          !tastes.test(q.full) && !/\b(?:job|work|living|role)\b/.test(q.ask)) {
        return queryTerms(key+" "+value).some(w=>contentWord(rootWord(w)) && askWords.includes(rootWord(w)));
      }
      return true;
    }
    const role=/^has /.test(key) && family.test("my "+key.slice(4)) ? key.slice(4) : introductionRole(m,statements);
    if (person) return !!role && value===person;
    return !role || identity || askWords.includes(rootWord(role.split(" ").at(-1)!));
  };
}

// A specific question supplies a field as well as an entity. Select a
// unique eligible record matching the requested subject and field.
function requestedField(q:Inquiry):((row:Row)=>boolean)|undefined {
  const who=/^where(?:'s| (?:is|has|does)) (?:my )?([\p{L}-]+) (?:settled|based|living|moved to|live)(?: now| these days)?(?:$|, and )/u.exec(q.ask)?.[1];
  if (who && !/^(?:i|we|he|she|they|you)$/.test(who))
    return ({m})=>normalize(m.subject)===who && dwelling.test(normalize(m.predicate));
  const part=/^(?:which|what) ([\p{L}-]+) (?:part|role)\b/u.exec(q.ask)?.[1];
  if (part) {
    const player=/\b(?:do|does|did) (?:my )?([\p{L}-]+) (?:play|perform)\b/u.exec(q.ask)?.[1];
    const speaker=/\b(?:on my [\p{L}-]+(?: now| these days)?$|i (?:play|perform|have)|mine)\b/u.test(q.ask);
    if (speaker || player) return ({m})=>normalize(m.subject)===(speaker?"alex":player) &&
      /\b(?:play(?:s|ed)?|role|part|perform(?:s|ed)?)\b/.test(normalize(m.predicate)) &&
      queryTerms(normalize(m.predicate+" "+m.object)).includes(part);
  }
  const role=requestedRoleName(q.ask);
  if (role) return ({m,statements})=>!m.corrections?.length && (introductionRole(m,statements)===role ||
    normalize(m.subject)==="my "+role && normalize(m.predicate)==="name");
  if (!naming.test(q.ask) || /\b(?:job title|your name|name you|call you|and (?:what|who|when|where))\b/.test(q.ask)) return;
  // A label for one object can't supply an absent label for another.
  // Compare the object words separately from the occurrence of "name".
  const after=q.ask.split(/\b(?:named|call|called|give|gave|for|on|of|to go with)\b/);
  const before=/\b(?:my|our|the) ([\p{L}-]+(?: [\p{L}-]+)?) (?:title|nickname|alias|name|pseudonym|moniker)$/u.exec(q.ask);
  const phrase=after.length>1 ? after.at(-1)! : before?.[1]??"";
  const terms=queryTerms(phrase.replace(/\b(?:his|her|their|our|with|that|this|again|now|these days|anywhere|exact|working)\b/g,""))
    .filter(w=>w.length>=3).map(rootWord);
  const bare=/^what(?:'s| is| was) my (nickname|name|alias|title|pseudonym|moniker)$/.exec(q.ask)?.[1];
  if (!terms.length && !bare) return;
  const qualifier=terms.length>=3 && (/\b(?:put|write|print|sign) on\b/.test(q.ask) ||
    /\bat [\p{L}-]+$/u.test(phrase));
  const personal=/\b(?:(?:did|do|was|have) i|my (?:title|nickname|alias|name|pseudonym|moniker)|i (?:called|named|gave|used))\b/.test(q.ask);
  const actor=/\b(?:title|name|alias|nickname|pseudonym|moniker) (?:did )?(?:my )?([\p{L}-]+) (?:give|gave|use|put|write|choose|chose)\b/u.exec(q.ask)?.[1] ??
    /\b(?:what|which)(?: is| was)? (?:my )?([\p{L}-]+)'s (?:.{1,32} )?(?:title|nickname|alias|name|pseudonym|moniker)\b/u.exec(q.ask)?.[1];
  return ({m,text,support})=>{
    const key=normalize(m.predicate);
    if (bare) return normalize(m.subject)==="alex" && key===bare;
    if (!labelPredicate.test(key) || (actor && actor!=="i" && actor!=="we" && normalize(m.subject)!==actor)) return false;
    if (/\btitle\b/.test(q.ask) && !/\btitle(?:d)?\b/.test(key)) return false;
    if (personal && normalize(m.subject)!=="alex" && !/\bi (?:call(?:ed)?|named)\b/.test(support)) return false;
    const keys=new Set(queryTerms(text).flatMap(w=>{
      const root=rootWord(w);
      return /^[a-z]{3}(?:ing|ed)$/.test(w) ? [root,root+"e"] : [root];
    }));
    return terms.every((word,i)=>keys.has(word) || (qualifier && i===terms.length-1));
  };
}

// In a question connecting an old event to a current routine, the
// adjective "old" applies to that event. It doesn't by itself request
// the retired version of the routine.
function requestsEarlier(q:Inquiry,text:string) {
  if (chronology.test(timeLanguage(q.full).replace(/\bthe old\b/g," "))) return true;
  const phrase=/\bthe old ([^,]+)/.exec(q.full)?.[1];
  if (!phrase) return false;
  const head=phrase.split(/ (?:and|or|but|was|is|for|with|when|on|before|after|that)\b/)[0].split(" ").at(-1)!;
  return /^(?:way|arrangement|plan|preference|one)$/.test(head) ||
    (head.length>=3 && queryTerms(text).map(rootWord).includes(rootWord(head)));
}

// Follow the closure that actually ended the earlier state. A shared
// predicate and consecutive dates do not establish a replacement.
function replacedBy(available:Row[],current:any) {
  return available.filter(({m})=>m.historical && m.subject_id===current.subject_id &&
    m.predicate===current.predicate && m.changes.some((c:any)=>c.type==="state_change" &&
      c.replacement_id===current.id && c.effective_at===m.valid_to));
}

const routineField=/^(?:prefers?|likes?|favou?rite|preferred) | (?:routine|habit|preference|choice)$/;
function routineTopic(m:any) {
  return queryTerms(normalize(m.predicate).replace(routineField,"")).map(rootWord);
}
const preferenceVoice=/^(?:(?:now|these days|currently|(?:at|on|before|after|for|in|from|during) [\p{L}-]+(?: [\p{L}-]+){0,3}),? )?(?:i (?:now |usually |currently )?(?:prefer|like|choose|chose)|my (?:favou?rite|preferred|usual|regular) [\p{L}-]+(?: [\p{L}-]+){0,6} is|my [\p{L}-]+(?: [\p{L}-]+){0,3} (?:routine|choice|preference|habit) is) /u;
function voicedChoice({m,statements}:Row) {
  const value=" "+normalize(m.object)+" ";
  return !m.corrections?.length && statements.some(line=>{
    const speech=preferenceVoice.exec(line);
    if (!speech) return false;
    const description=" "+line.slice(speech[0].length)+" ";
    const position=description.indexOf(value);
    if (position<0 || position>48) return false;
    return !/[,;:]|\b(?:not|never|and|but|or|if|she|he|they|says?|prefers?|likes?)\b/.test(description.slice(0,position));
  });
}

// A speaker may identify a change by its field, or by the choice they
// no longer make. Neither requires repeating the current value.
function routineChange(q:Inquiry) {
  const field=/\bmy ([\p{L}-]+(?: [\p{L}-]+){0,3}) (?:habits?|routines?|preferences?|choices?)\b/u.exec(q.full);
  const named=field && (/\b(?:changed|shifted|altered|did i change) (?:about )?$/.test(q.full.slice(0,field.index)) ||
    /^(?: (?:have|has|had|ever|recently|actually)){0,3} (?:change[ds]?|shift(?:ed)?|evolve[ds]?)\b/.test(q.full.slice(field.index+field[0].length)));
  const former=/\b(?:that|my|the) ([\p{L}-]+(?: [\p{L}-]+){0,3}) used to be\b/u.exec(q.full)?.[1];
  const previous=former && /\b(?:i|i've|i'm)\b.{0,48}\b(?:some(?:thing|where) else|instead)\b/.test(q.ask);
  if (!named && !previous) return;
  const requested=queryTerms(named ? field![1] : former!).map(rootWord);
  if (!requested.length || requested.some(word=>word.length<3 || !contentWord(word))) return;
  return (rows:Row[])=>{
    const owned=rows.filter(({m})=>normalize(m.subject)==="alex" && routineField.test(normalize(m.predicate)) &&
      !standing.test(normalize(m.predicate).replaceAll(" ","_")));
    const current=owned.filter(({m})=>!m.historical);
    const matches=named ? current.filter(({m})=>{
      const topic=routineTopic(m);
      return requested.length===1 ? topic.at(-1)===requested[0] : topic.join(" ")===requested.join(" ");
    }) : linkVocabulary(q,owned.filter(r=>r.m.historical),r=>normalize(r.m.object))
      .filter(item=>item.precise.length>=2 && requested.every(w=>item.precise.includes(w))).map(item=>item.row);
    if (matches.length!==1) return [];
    const key=matches[0].m;
    const now=current.filter(({m})=>m.subject_id===key.subject_id && m.predicate===key.predicate);
    if (now.length!==1) return [];
    const prior=replacedBy(owned,now[0].m);
    if (prior.length!==1 || (!named && prior[0].m.id!==key.id)) return [];
    const pair=[prior[0],now[0]];
    if (!pair.every(voicedChoice)) return [];
    if (!named && requested.length===1) {
      // One noun and a recalled detail need an independent clue linking
      // both statements to the same topic in this exchange.
      const [before,after]=linkVocabulary(q,pair,r=>r.support);
      const topic=routineTopic(key);
      const common=before.precise.filter(w=>w.length>=4 && !requested.includes(w) && after.precise.includes(w));
      if (!common.some(w=>!topic.includes(w)) && !(topic.length>=2 && topic.every(w=>common.includes(w)))) return [];
    }
    return pair.map(row=>row.m);
  };
}

// In "How do I like mine?" the item may only appear in the preceding
// turn. Resolve the complete noun phrase against a current owner field.
// Only the independent assertion supplies a preference.
function requestedPreparation(q:Inquiry,recent:string[]) {
  if (!/^(?:and )?how do i (?:(?:usually|normally) )?(?:like|prefer|take) mine(?: now| again| these days)?$/.test(q.ask)) return;
  const message=q.setup || recent.at(-1) || "";
  if (message.length>360) return;
  const lines=[...directStatements(message)];
  if (lines.length!==1 || !/^(?:i|we)(?: |'m |'ve |'re )/.test(lines[0]) ||
      /\b(?:and|or|not|no|without|instead|either|your|his|her|their)\b|…/.test(lines[0])) return;
  const noun=lines[0].replace(/\b(first|last|second) (.+) of the day$/,"$1 $2")
    .replace(/ (?:this (?:morning|evening)|today|now)$/,"").split(/\b(?:of|a|an|some|my|our|the) /);
  const item=noun.at(-1)!;
  if (noun.length===1 || !/^[\p{L}-]{3,}(?: [\p{L}-]{3,}){0,2}$/u.test(item)) return;
  return ({m,statements}:Row)=>{
    if (normalize(m.subject)!=="alex" || m.corrections?.length) return false;
    const field=/^(?:takes?|likes?|prefers?) (.+)$/.exec(normalize(m.predicate));
    if (field?.[1]!==item) return false;
    const value=normalize(m.object);
    return statements.some(line=>{
      const detail=/^i (?:now |usually )?(?:take|like|prefer) (?:my )?(.+)$/.exec(line)?.[1];
      return detail===item+" "+value || detail===value && (" "+value+" ").includes(" "+item+" ");
    });
  };
}

export function factQuestion(query:string,recent:string[],agent:string) {
  const people=peopleQuestion(query);
  if (people) return {people,compare:false};
  const meeting=meetingQuestion(query,!!recent.length);
  if (meeting) return {meeting,compare:meeting.period!=="current",full:meeting.ask,ask:meeting.ask};
  // An imperative such as "give me a summary" needs the complete pair
  // of owner fields before it can substitute for an interrogative.
  const directQuery=bookingReminder(query);
  let inquiry=personalInquiry(directQuery,recent,agent,false,line=>
    /^(?:please )?give me\b.*\bsummary\b/.test(line) && !!introductionRequest(line));
  // Keep exceptions for exact place, role or workplace questions local.
  // The full turn still goes through the ordinary speech and privacy checks.
  const direct=!inquiry && query.length<=280 && /\b(?:name|is|does|job|occupation|role)\b/i.test(query)
    ? personalInquiry(query.replace(/^what (?:is|was) the name of /i,"what's the name of "),[],agent,true,line=>/^is .+ my /.test(line)) : undefined;
  const storage=storageInquiry(query,agent);
  inquiry??=storage?.inquiry;
  const tentative=inquiry ?? direct;
  const familiar=tentative && familiarQuestion(query,tentative);
  if (familiar) inquiry??=direct;
  // An unqualified "Which day is the class?" needs its complete
  // first-person setup in this turn. Prior dialogue cannot supply it.
  const setup=!inquiry && /\b(?:day|time) (?:is|are) the /i.test(query);
  if (setup) inquiry=personalInquiry(query,[],agent,true);
  if (!inquiry) return;
  const booking=bookingQuestion(directQuery,inquiry);
  const schedule=scheduleQuestion(inquiry);
  if (setup && (schedule===undefined || normalize(query).trim().replace(/[.?]+(?= |$)/g,"")!==inquiry.full)) return;
  const introduction=inquiry.full===inquiry.ask && inquiry.ask===inquiry.primary && !inquiry.names.size
    ? introductionRequest(inquiry.ask) : undefined;
  const routine=introduction ? undefined : routineChange(inquiry);
  const compare=familiar ? familiar.past : schedule ? schedule.period!=="current" : !!routine || chronology.test(timeLanguage(inquiry.full));
  return {...inquiry,storage:storage?.request,compare:booking ? booking.request==="first" || booking.request==="move" : compare,booking,familiar,schedule,introduction,routine,preparation:requestedPreparation(inquiry,recent)};
}

// Keep the individual records selected for a verified owner introduction
// through the generic topic filter. Shared predicates alone are insufficient.
// A relative's occupation cannot stand in for the speaker's own decision.
export function personalChoice(q:ReturnType<typeof factQuestion>,m:any,agent:string) {
  if (!q || q.people || q.meeting || m.scope!=="agent:"+agent || m.kind!=="assertion" || m.conflict || m.derived) return false;
  if (q.familiar) return q.familiar.selected.has(m);
  if (normalize(m.subject)!=="alex") return false;
  if (q.introduction?.selected.has(m)) return true;
  if (!/^(?:decided|chose|choice|decision|selected)$/.test(normalize(m.predicate))) return false;
  const explicit=/\b(?:what i (?:decided|chose|picked|settled on)|my (?:choice|decision)|(?:did|have) i (?:actually |finally |ever )?(?:decide|choose|pick|settle on))\b/;
  if (!explicit.test(q.full)) return false;
  const words=new Set(queryTerms(normalize(m.object)).map(rootWord));
  return queryTerms(q.ask).some(w=>w.length>=3 && !/^(?:what|decide\w*|choose|want|pick|actually|settle|did|the|for|and|that)$/.test(w) &&
    words.has(rootWord(w)));
}

// A time or location does not establish a price. Keep evidence for the
// requested attribute separate from the surrounding description.
function numericAnswer(inquiry:Inquiry,m:any) {
  const text=normalize(m.predicate+" "+m.object);
  if (/\bhow much\b.*\b(?:pay|paying|paid|rent|charge\w*|spend|spent|cost)\b/.test(inquiry.ask))
    return payment.test(text) && (quantifier.test(text) || /\bfree\b/.test(text));
  if (/\b(?:cause of death|died? of)\b/.test(inquiry.ask))
    return /\b(?:cause of death|died? of|died? from|death caused by)\b/.test(text);
  return quantifier.test(text);
}

// Seek only a small recent tail in addition to the ordinary indexed hits.
// Eligibility still goes through the same audience, graph, effective-time
// and final delivery checks as a direct hit. The excerpt provides wording
// for matching, never an additional fact or a line sent to the model.
export function witnessed(store:Store,at:Options,candidates:any[],lookup?:{fields?:string[];activity?:boolean;item?:string;inventory?:boolean}) {
  const scope="agent:"+at.agent;
  const ids=smallAudience(store,at.workspace,at.agent,at.thread,true);
  if (ids==="[]") return [];
  // Seek each event by its actual primary key. Applying affinity to the
  // workspace parameter instead can trigger a whole-workspace scan per row.
  const eligible=`+e.workspace_id=? AND e.agent_id=? AND e.companion_curation=1
    AND e.role='user' AND e.author_id='alex' AND e.operation='upsert' AND e.status='processed'
    AND e.accepted_at<=? AND e.occurred_at<=?
    ${at.thread!==undefined ? "AND e.thread_id=?" : ""}
    AND e.reset_epoch=(SELECT epoch FROM derived_brain_reset_state WHERE singleton=1)
    AND length(s.excerpt) BETWEEN 1 AND 360 AND (e.content IS NULL OR e.content=s.excerpt)
    AND NOT ${partialStatementSQL("e.metadata_json")}
    AND NOT EXISTS (SELECT 1 FROM memory_events g INDEXED BY memory_conversation_guest
      WHERE g.workspace_id=e.workspace_id AND g.agent_id=e.agent_id AND g.thread_id=e.thread_id
        AND g.operation='upsert' AND g.role='user' AND g.author_id!='alex')`;
  const args=[at.workspace,at.agent,at.recordedAt,at.validAt,...(at.thread!==undefined ? [at.thread] : [])];
  // Apply the speaker and consent checks before limiting. Guest history and
  // rows from before opt-in should never occupy all the owner's slots.
  const recentFilter=`m.workspace_id=? AND m.scope=? AND m.kind!='episode' AND m.kind='assertion'
    AND m.recorded_from<=? AND m.derived=0 AND m.confidence>=0.5`;
  const recentArgs=[at.workspace,scope,at.recordedAt,...args];
  // A shortened name must be checked against every eligible storage
  // alternative. A full page cannot establish that there is only one.
  const item=lookup?.item;
  const stored=item && store.all(`SELECT m.* FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
    WHERE memory_search MATCH ? AND ${recentFilter}
      AND m.valid_from<=? AND (m.valid_to IS NULL OR m.valid_to>?)
      AND EXISTS (SELECT 1 FROM memory_supports s
        CROSS JOIN memory_events e ON e.id=s.event_pk CROSS JOIN memory_heads h ON h.event_pk=e.id
        WHERE s.memory_id=m.id AND ${eligible}) LIMIT 25`,
    'subject : ('+item.split(" ").map(s=>'"'+s.replaceAll('"','""')+'"').join(" AND ")+')',
    at.workspace,scope,at.recordedAt,at.validAt,at.validAt,...args);
  if (stored && stored.length>24) return [];
  const recent=stored || (ids ? store.all(`SELECT m.* FROM json_each(?) ids CROSS JOIN memory_events e ON e.id=ids.value
      CROSS JOIN memory_heads h ON h.event_pk=e.id CROSS JOIN memory_supports s ON s.event_pk=e.id
      CROSS JOIN memories m ON m.id=s.memory_id
      WHERE ${recentFilter} AND ${eligible}
      GROUP BY m.id ORDER BY m.recorded_from DESC,m.id LIMIT 32`,ids,...recentArgs)
    : store.all(`SELECT m.* FROM memories m INDEXED BY memory_scope_recent
      WHERE ${recentFilter} AND EXISTS (SELECT 1 FROM memory_supports s
        CROSS JOIN memory_events e ON e.id=s.event_pk CROSS JOIN memory_heads h ON h.event_pk=e.id
        WHERE s.memory_id=m.id AND ${eligible})
      ORDER BY m.recorded_from DESC,m.id LIMIT 32`,...recentArgs));
  const indexed=item ? [] : lookup?.fields?.length ? [...roleCandidates(store,at,lookup.fields),...candidates.slice(0,48)] : candidates;
  const rows=new Map([...recent,...indexed.slice(0,48)].filter(m=>m.scope===scope && m.kind==="assertion" &&
    !m.derived && m.confidence>=0.5 && !isCompanionPredicate(m.predicate)).map(m=>[m.id,m]));
  if (!rows.size) return [];
  const sources=store.all(`
    SELECT m.id AS memory_id, s.excerpt, e.thread_id, e.metadata_json, e.occurred_at
    FROM json_each(?) k CROSS JOIN memories m ON m.id=k.value
    CROSS JOIN memory_supports s ON s.memory_id=m.id
    CROSS JOIN memory_events e ON e.id=s.event_pk
    CROSS JOIN memory_heads h ON h.event_pk=e.id
    WHERE ${eligible}
    ORDER BY k.key,e.occurred_at DESC,e.id LIMIT 96`,JSON.stringify([...rows.keys()]),...args);
  if (item && sources.length>=96) return [];
  const grouped=Map.groupBy(sources,s=>s.memory_id);
  const material=[...rows.values()].filter(m=>grouped.has(m.id));
  at.prime(material);
  return material.flatMap(row=>{
    const m=at.effective(row);
    if (!m || m.conflict && !item || m.historical_start_unknown || m.derived) return [];
    const witness=grouped.get(row.id)!.find(s=>(!at.thread || s.thread_id===at.thread) &&
      !multipartEpisode(s) && !["distress","control","parting"].includes(readTurn(s.excerpt).intent));
    if (!witness) return [];
    const statements=[...directStatements(witness.excerpt,true,lookup?.activity?"activity":true)];
    // A leading "from" can introduce a quotation. In a complete physical
    // storage statement "from today" is a date, even for a film or book.
    if (lookup?.inventory && !statements.length &&
        /^from today (?:i|we) (?:keep|store|put|place) (?:my|our|the)(?: [\p{L}-]+){1,4} (?:in|under|on|by|at|inside) (?:the|a|an|my|our)(?: [\p{L}-]+){1,4}\.?$/iu.test(witness.excerpt) &&
        [...directStatements(witness.excerpt.slice(5),true,true)].length===1)
      statements.push(normalize(witness.excerpt).replace(/\.$/,""));
    const support=statements.join(" ");
    return support ? [{m,text:describe(m)+" "+support,support,statements}] : [];
  });
}

// A comparison with the assistant needs the owner's own current
// statement on this proposal. A mention in a reason, a friend's view
// or a fact about a related object cannot identify the other speaker.
const favor=/^i (?:want(?:ed)?|favou?r(?:ed)?|prefer(?:red)?|support(?:ed)?|back(?:ed)?|(?:would )?like|am in favou?r of) /;
const oppose=/^i (?:opposed?|object(?:ed)? to|am against|(?:don't|do not|didn't|did not) want) /;
function speakerChoice(pool:Row[],topic:string) {
  const matches=pool.filter(({m,statements})=>{
    if (m.historical || m.corrections?.length || normalize(m.subject)!=="alex" || statements.length!==1 ||
        m.supports.length!==1 || m.supports[0].role!=="user" || m.supports[0].author_id!=="alex") return false;
    const line=statements[0].replace(/^i'd /,"i would ").replace(/^i'm /,"i am ");
    const field=normalize(m.predicate), object=normalize(m.object);
    const lead=/^(?:wants?|likes?|favou?rs?|prefers?|supports?|backs?)\b/.test(field) ? favor
      : /^(?:opposes?|objects?|against|dislikes?|rejects?)\b/.test(field) ? oppose : undefined;
    if (!lead?.test(line)) return false;
    const statement=line.replace(lead,"");
    // Preserve any stated qualification. A shorter object can omit a
    // reason, but cannot omit a condition on the stated choice.
    if (object===topic) return statement===object || statement.startsWith(topic+" ") &&
      /^(?:because|since|so) /.test(statement.slice(topic.length+1));
    return statement===object && object.startsWith(topic+" ") &&
      (/^(?:because|since|so) /.test(object.slice(topic.length+1)) ||
       /^(?:at|in|on|for) /.test(object.slice(topic.length+1)) &&
       field.split(" ")[1]===object.slice(topic.length+1).split(" ")[0]);
  });
  return matches.length===1 ? [matches[0].m] : [];
}

export function personalFacts(store:Store,at:Options,q:ReturnType<typeof factQuestion>,candidates:any[],packet:any[],compareTopic?:string) {
  if (compareTopic) return speakerChoice(witnessed(store,at,candidates),compareTopic);
  if (!q) return packet;
  if (q.people) return peopleFacts(q.people,witnessed(store,at,candidates));
  if (q.meeting) return q.meeting.subjects.length ? meetingFacts(q.meeting,witnessed(store,at,candidates),replacedBy) : [];
  if (q.familiar) return q.familiar.blocked ? [] : familiarFacts(q.familiar,witnessed(store,at,candidates,q.familiar));
  if (q.booking) return bookingFacts(q.booking,witnessed(store,at,candidates),replacedBy);
  if (q.storage) {
    const request=q.storage;
    const competing=packet.filter(m=>m.scope!=="agent:"+at.agent && storageMatch(request,m));
    // A shared assertion has a literal value as its excerpt, not the
    // original statement. It may answer an exact location question,
    // but cannot establish what this speaker said or resolve shorthand.
    if (competing.length) {
      if (request.spoken || competing.length>1 || competing[0].conflict || competing[0].historical ||
          packet.some(m=>m.scope==="agent:"+at.agent && storageMatch(request,m))) return [];
      return competing;
    }
    return storedItem(request,witnessed(store,at,[],{item:request.label}),at.validAt);
  }
  if (q.schedule===null) return [];
  if (specificAnswer.test(q.ask)) return packet.filter(m=>numericAnswer(q,m));
  const scope="agent:"+at.agent;
  const mentionsRequest=/\b(?:how (?:did i|do i) (?:ask|want)|what did i ask|my (?:request|preferences?)|you to (?:do|respond))\b/.test(q.ask);
  const seekLabel=naming.test(q.ask);
  const relevant=relevantFact(q);
  const output=packet.filter(m=>relevant(m) && (m.scope!==scope || (
    (!standing.test(normalize(m.predicate).replaceAll(" ","_")) || mentionsRequest) &&
    (seekLabel || !aliasField.test(normalize(m.predicate)) || q.full.includes(normalize(m.object))))));
  const judgment=/\b(?:where do you stand|your (?:view|mind|opinion|stance|feelings)|what did you think|were you (?:wary|sure)|you believe|eye to eye)\b/.test(q.ask);
  const event=/\b(?:how i felt|i (?:feel|felt)|my first|my last|i (?:thought|saw|heard|did) (?:then|after|instead)|what (?:actually|really) happened|what happened to|what did i make up|remember what .{1,40} means|what (?:was|made) .{1,25} different|who (?:else )?was there|i was (?:afraid|angry|frightened))\b/.test(q.ask);
  if (judgment || (event && !desire.test(q.ask)) || /\b(?:whose idea|what did (?:we|i) use instead)\b/.test(q.ask)) return output;
  let available:Row[]|undefined;
  if ((q.schedule || q.routine) && output.every(m=>m.scope===scope && !m.conflict && !m.association)) {
    available=witnessed(store,at,candidates);
    if (q.routine) return q.routine(available);
    const answer=q.schedule && scheduleFacts(q.schedule,available,replacedBy);
    if (answer) return answer;
  }
  // Keep a complete, explicit graph answer. Avoid bringing in a second
  // subject just because another user fact happens to use the same verb.
  if (output.some(m=>m.scope!==scope || (!q.introduction && (m.historical || m.conflict || m.association)))) return output;
  available??=witnessed(store,at,candidates,q.introduction);
  const pool=available.filter(({m})=>!standing.test(normalize(m.predicate).replaceAll(" ","_")) && !m.historical);
  // A generic graph match on "play" can be reported speech such as
  // "Maya says I play chess". Require a direct witness for both fields.
  if (q.introduction) return introductionFacts(q.introduction,pool);
  if (!pool.length) return output;
  const witnessedIds=new Set(available.map(r=>r.m.id));
  // A repeated item name can rank its number above "stored in". Resolve
  // the requested property within this already witnessed pool. Keep the
  // direct storage proof and reject competing locations on the same item.
  const storage=q.ask===q.full && q.ask===q.primary && !q.context && storageProperty(q.ask);
  if (storage && output.every(m=>witnessedIds.has(m.id)) &&
      pool.some(({m})=>storageMatch(storage,m)==="exact")) {
    const location=propertyFilter(q.ask,pool.map(r=>r.m));
    if (location) return storedItem(storage,pool,at.validAt).filter(location);
  }
  const field=q.preparation || !chronology.test(timeLanguage(q.full).replace(/\bdid i use\b/g,"")) && requestedField(q);
  if (field && output.every(m=>witnessedIds.has(m.id))) {
    const matches=pool.filter(field);
    return matches.length===1 ? [matches[0].m] : [];
  }
  // A person named in an event might be the relative in this question.
  // Require the owner's own direct introduction as well as the corresponding
  // assertion. Never guess which of multiple people a role stands for.
  const actor=/^(?:(?:what|why|how|when|where) )?did my ((?:(?:older|younger|eldest|youngest|little|big) )?(sister|brother|daughter|son|aunt|uncle|cousin|mother|father|husband|wife|partner|friend)) /.exec(q.ask);
  if (actor && at.connects && !output.length && q.full===q.ask && !q.names.size) {
    const request=relativeQuestion("who is my "+actor[1],"alex");
    const family=request && pool.filter(({m})=>relativeEdge(request,m,true));
    if (family?.length===1) {
      const {m,support}=family[0];
      const name=normalize(m.object),role=normalize(m.predicate).replace(/^has /,"");
      if (normalize(m.subject)==="alex" && /^[\p{L}][\p{L}\p{M}-]{2,32}$/u.test(name) &&
          (support===name+" is my "+role || support==="my "+role+" is "+name) &&
          at.connects(m.id,{name,role:actor[2],phrase:actor[1]})) return [m];
    }
  }
  const role=family.exec(q.full)?.[1];
  const relations=role ? pool.filter(({m})=>/^(?:is|relationship|relation)$/.test(normalize(m.predicate)) &&
    normalize(m.object).split(/\W+/).includes(role)) : [];
  const alias=relations.length===1 ? normalize(relations[0].m.subject) : "";
  const roleTerms=alias ? queryTerms(alias).map(rootWord) : [];
  const question=q.ask+" "+q.setup;
  const choice=tastes.test(question) || /\bwhich (?:one )?i want now\b/.test(q.ask), schedule=timetable.test(q.ask);
  const namedAssistant=seekLabel && /\b(?:i (?:named|call(?:ed)?) you|i (?:chose|picked|gave you) your name|did i (?:call|name) you)\b/.test(question);
  const profession=/\b(?:for a living|where (?:do|did) i work|my (?:work|job|career)|what (?:do|did) i (?:actually )?do)\b/.test(question);
  const livelihood=profession && /\b(?:i|do i|did i) [^,.]{0,54} for a living\b/.test(question) &&
    !/\b(?:my|our|she|he|they|you|his|her|their) [^,.]{0,34} for a living\b/.test(question);
  const physical=locations.test(q.ask);
  const specificYear=/\b(?:which|what|for a) year\b/.test(q.full);
  const targets=linkVocabulary(q,pool,row=>row.text).flatMap(item=>{
    const {m,text}=item.row;
    if (relations.some(r=>r.m.id===m.id) || !relevant(m,item.row.statements)) return [];
    const predicate=normalize(m.predicate);
    const preference=/\b(?:prefers?|likes?|favou?rite|enjoys?)\b/.test(predicate);
    const action=decision.test(predicate) && desire.test(question);
    const appointment=/\b(?:meets?|schedule|arrangement|appointment)\b/.test(predicate) && schedule;
    const occupation=profession && /^(?:works?|does|role|job|occupation|position|employed|manages?|responsible)\b/.test(predicate);
    const title=seekLabel && labelPredicate.test(predicate);
    const place=physical && /\b(?:where|above|below|under|building|upstairs|downstairs|group|meet\w*|in|venue|place)\b/.test(text);
    const quoted=normalize(m.subject);
    const byRole=!!alias && quoted===alias;
    const name=roleTerms.some(w=>item.words.has(w));
    const anchors=item.precise.filter(contentWord);
    const definite=anchors.some(w=>item.frequency(w)===1);
    const shared=anchors.length>=2;
    const owned=normalize(m.subject)==="alex";
    // A premise about earning a living can be false. Require a source
    // actually describing this speaker's work. A hobby is insufficient.
    const personalJob=livelihood && owned && occupation &&
      /\b(?:my (?:day |regular |main |full time )?(?:work|job|career|occupation|profession)|i work (?:at|for|as|in)|for a living)\b/.test(text);
    const called=namedAssistant && title && owned &&
      /\b(?:the assistant|the agent|i (?:call(?:ed)?|named) you)\b/.test(text);
    if (namedAssistant && !called || livelihood && !personalJob) return [];
    if (personalJob || called) return [{m,score:2.2,purpose:true,byRole,name,named:false,owned,text,matched:item.precise}];
    const named=quoted!=="alex" && (" "+question+" ").includes(" "+quoted+" ");
    const support=item.direct.some(w=>anchors.includes(w));
    const purpose=(choice && preference) || appointment || action || occupation || title || place;
    if (specificYear && !/\b(?:1\d{3}|20\d{2})\b/.test(text)) return [];
    if (seekLabel && !title && !occupation && (!named || owned || !shared)) return [];
    if (!seekLabel && aliasField.test(predicate) && !q.full.includes(normalize(m.object))) return [];
    // A name shared with one incidental verb in a supporting message
    // does not make the message's *different* assertion relevant.
    if (named && !title && !shared && !queryTerms(describe(m)).map(rootWord).some(w=>anchors.includes(w))) return [];
    if (choice && !preference && !shared) return [];
    if (!shared && !purpose && !name && !named) return [];
    if (!anchors.length && !((name || byRole) && purpose)) return [];
    if (!support && !purpose && !shared && !named) return [];
    const score=item.score + (occupation || title?0.9:appointment || (choice && preference)?0.65:action?0.45:0)
      + (byRole?0.8:name?0.35:named?0.25:0);
    const revisiting=q.compare && action && owned && item.precise.some(w=>w.length>=5);
    if (score<1.08 && !revisiting && !(definite && purpose) && !(support && definite && /\b(?:who|where|what)\b/.test(q.ask))) return [];
    return [{m,score,purpose,byRole,name,named,owned,text,matched:item.precise}];
  }).sort((a,b)=>b.score-a.score || a.m.id.localeCompare(b.m.id));
  const best=targets[0];
  const existing=output.filter(m=>{
    if (!witnessedIds.has(m.id) || m.semantic>=0.65) return true;
    if (targets.some(d=>d.m.id===m.id)) return true;
    // Drop a weak match on conversational scaffolding alone.
    const words=new Set(queryTerms(describe(m)).map(rootWord));
    const same=queryTerms(q.ask+" "+q.context).map(rootWord).filter(w=>words.has(w));
    return same.some(w=>w.length>=(same.length>1?3:4) && contentWord(w));
  });
  if (existing.length || !best || (targets[1] && targets[1].score>=best.score*0.95)) return existing;
  const answer=[best.m];
  if (best.byRole) answer.unshift(relations[0].m);
  if (best.byRole && /\b(?:each|two|both|and what|and how|while)\b/.test(question)) {
    const topic=queryTerms(best.m.object).map(rootWord);
    const peers=pool.filter(({m})=>m.subject!==best.m.subject && m.predicate===best.m.predicate &&
      queryTerms(m.object).map(rootWord).some(w=>topic.includes(w) && w.length>=4));
    if (peers.length===1) answer.push(peers[0].m);
  }
  if (locations.test(question) && at.target && at.depends) {
    const place=linkedLocation(best.m,pool.map(r=>r.m),{target:at.target,depends:at.depends});
    if (place) answer.push(place);
  }
  if (q.compare) {
    const earlier=replacedBy(available,best.m);
    if (earlier.length===1 && requestsEarlier(q,earlier[0].text)) answer.unshift(earlier[0].m);
  }
  return answer.slice(0,3);
}
