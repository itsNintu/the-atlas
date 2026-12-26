import { inflection } from "./recall-specificity.ts";
import { queryTerms } from "./memory-index.ts";
import type { personalInquiry } from "./companion-inquiry.ts";
import type { Position } from "./companion-evidence.ts";

type Inquiry=NonNullable<ReturnType<typeof personalInquiry>>;
const weak=new Set(("also anyone anything already am another some away back too did do done does each exactly even everything everybody ever " +
  "again earlier else every felt feel feelings feeling first get gets got getting give gave going go gone had happen happened " +
  "happens here his her hers him mine ill itself last lately like little lot make makes made many matter mattered most myself " +
  "our ours alone other own remember remind recall really right said same say says see seem some something someone still take " +
  "talk talking tell tells told than then there thing things think thought thinking though through together took try trying " +
  "actual actually all such back before after from off over under into up out through that same some there any somewhere try trying why " +
  "if use used find found while during it these with which what like can seem make change so not as is in now themselves himself herself very " +
  "put set give picked way when here whose however finally most more least ever yet just now both any keep other changed tell somebody instead " +
  "too us usually want wanted way well went whole wanted need would yourself yours ve ll aren doesn don didn wasn").split(" "));
const ordinary=new Set(("after before bit both day night now moment place person people time work part problem only number story thing " +
  "name idea decision explanation minute reason week month year morning afternoon evening next old new different start small one two " +
  "dad mom mum sister brother mother father aunt uncle friend cousin family wife husband daughter son partner first last next second half first " +
  "good bad kind enough day whole yesterday today tomorrow alone indeed help idea works new extra again between").split(" "));
const irregular=new Map(Object.entries({
  caught:"catch",lit:"light",paid:"pay",swam:"swim",swum:"swim",lost:"lose",stood:"stand",stuck:"stick",fallen:"fall",fell:"fall",found:"find",
  hung:"hang",heard:"hear",taught:"teach",sat:"sit",built:"build",brought:"bring",kept:"keep",met:"meet",spent:"spend",took:"take",
  written:"write",wrote:"write",chosen:"choose",chose:"choose",saw:"see",sang:"sing",held:"hold",bought:"buy",sold:"sell",
  drove:"drive",driven:"drive",rode:"ride",ridden:"ride",ran:"run",flew:"fly",flown:"fly",
  drew:"draw",drawn:"draw",grew:"grow",grown:"grow",threw:"throw",thrown:"throw",
}));
export const rootWord=(w:string)=>(irregular.get(w)??inflection(w)).replace(/^([a-z]{3,}[^aeiou])e$/,"$1");
const roots=(s:string)=>new Set(queryTerms(s.replaceAll("_"," ")).filter(w=>!weak.has(w)).map(rootWord));
const common=new Set([...ordinary].map(rootWord));
// A direct question can identify a new object even when it starts
// with “and” or ends with “again”. Look for two distinct clues in the
// noun phrase. Leave unresolved references and timelines to the usual
// follow-up checks. “Where did I leave it?” still needs the earlier turn.
export function identifiesObject(ask:string,previous:string) {
  if (!/\b(?:i|we|my|our)\b/.test(ask) ||
      /\b(?:it|its|she|he|hers?|his|they|them|him|their|there|then|else|instead|same|ones?|before|after|between|each|both|other|another|first|second|third|last|next|previous|earlier|day|time|night|moment|happened|changed|happening)\b/.test(ask)) return false;
  const end=ask.replace(/(?: (?:again|with|for|on|in|to)){1,2}$/,"");
  const object=/\b(?:the|my|our|that|those|these) ((?:[\p{L}'-]+ ){1,4}[\p{L}'-]+)$/u.exec(end)?.[1];
  if (!object || /\b(?:that|this|these|those|whose|which|while|you|who|did|do|were|was|and|or|for|at|of|to|on|when|in|from|with|without|by|out|under|over|near|during|where|because|as)\b/.test(object)) return false;
  const clues=[...roots(object)].filter(w=>w.length>=3 && !common.has(w));
  // “The blue tool bag” still disambiguates a later “the tool bag”.
  return clues.length>=2 && !roots(previous).has(clues[clues.length-1]);
}

const intersection=(a:Set<string>,b:Set<string>)=>[...a].filter(w=>b.has(w));
const actionGroups=[
  "accident error mistake sorry apologize apologise regret correct repair amends apology",
  "help relief relieved grateful comfort support kind kindness",
  "hurt frustration frustrating angry furious annoyed anger upset ashamed",
  "afraid anxious anxiety scared frightened fear worried terrified",
  "lied lie fib pretending untrue ashamed embarrassed",
  "died death grief lose funeral loss memorial",
  "promise agreed commitment pledge",
  "favorite favourite prefer likes preference",
  "living job career profession work occupation",
  "applauded applause cheering ovation proud celebrate celebration",
  "change decision chose agreed decided settled",
].map(group=>roots(group));
export const relatedWeight=0.36;
const finance=roots("pay payment debt borrow loan repay repayment refund owe");

// Only the proof-checked set for this request contributes word counts.
// An expression found in a prior exchange can disambiguate a reference.
// The words themselves are never returned or used as evidence.
export function linkVocabulary<T>(inquiry:Inquiry, rows:T[], describe:(row:T)=>string) {
  const ask=roots(inquiry.ask), setup=roots(inquiry.setup), context=roots(inquiry.context);
  const current=new Set([...ask,...setup]);
  const related=actionGroups.filter(group=>intersection(group,current).length);
  if (initialPlan.test(inquiry.ask) && intersection(finance,current).length) related.push(finance);
  const vocabulary=rows.map(row=>roots(describe(row)));
  const counts=new Map<string,number>();
  for (const words of vocabulary) for (const word of words) counts.set(word,(counts.get(word)??0)+1);
  const frequency=(word:string)=>counts.get(word)??0;
  const weight=(word:string)=>Math.min(1,0.2+0.8/Math.sqrt(frequency(word)||1))*
    (common.has(word) ? 0.35 : word.length<=2 ? 0.5 : 1);
  const asked=new Set([...current,...context]);
  return rows.map((row,i)=>{
    const words=vocabulary[i];
    const found=intersection(asked,words);
    const direct=found.filter(w=>current.has(w));
    const precise=found.filter(w=>!common.has(w) && w.length>2);
    const joint=related.some(group=>intersection(group,words).some(w=>!current.has(w)));
    const score=found.reduce((n,w)=>n+weight(w)*(ask.has(w)?1:setup.has(w)?0.92:0.8),0)+(joint?relatedWeight:0);
    return {row,words,found,direct,precise,score,joint,frequency,asked};
  });
}

// A second detail can survive in a compound or a related word form.
// Use these fragments only to order already eligible alternatives, never
// as an anchor, a participant match, or a reason to return a passage.
const wordBase=(word:string)=>word.replace(/(?:er|or|ist|ian|ion|al|o)$/,"").replace(/([mnpt])\1$/,"$1");
export function relatedWording(inquiry:Inquiry) {
  const names=new Set([...inquiry.names].map(rootWord));
  const asked=roots(inquiry.ask);
  // Use whole words, so "air" in "open-air" cannot promote "stairs".
  const details=[...new Set(inquiry.ask.match(/[\p{L}-]+/gu)?.map(rootWord))]
    .filter(w=>w.length>=3 && asked.has(w) && !common.has(w) && !names.has(w))
    .map(word=>({word,base:wordBase(word)}));
  return (words:ReadonlySet<string>,found:readonly string[])=>{
    const missing=details.filter(d=>!found.includes(d.word));
    for (const word of words) {
      if (found.includes(word) || names.has(word)) continue;
      const base=wordBase(word);
      if (missing.some(d=>word.length>=d.word.length+3 && word.endsWith(d.word) ||
          base.length>=4 && d.base===base)) return true;
    }
    return false;
  };
}

type Item={source:{occurred_at:string};passage:string;similarity:number};
// A prior user account may illuminate a reason the assistant independently
// gave. Preserve attribution and chronology. The match cannot establish
// what caused a change of opinion, or what either person intended.
export function supportingAccount<T extends Item>(inquiry:Inquiry, rows:T[], describe:(r:T)=>string, views:Position[], compare=false) {
  if (views.length!==1 || views[0].disputed) return [];
  // Explicitly different reasons need not share words. Require the
  // same full proposal in a direct user preference and in the setup,
  // with the speaker's own explanation kept in its original passage.
  if (compare && /^what (?:is|was) your (?:reason|argument|thinking),? and how (?:(?:is|was) mine different|(?:does|did) mine differ)$/.test(inquiry.ask)) {
    const topic=views[0].topic.toLowerCase();
    const choice=/^i (?:want|wanted|prefer|preferred|like|liked|support|supported|oppose|opposed) (?:the idea of )?/;
    const setup=inquiry.setup.replace(/^i (?:know|remember) why /,"");
    if (!choice.test(setup) || setup.replace(choice,"")!==topic) return [];
    const matches=rows.filter(row=>{
      // Check the entire witness, including its sentence boundaries. A
      // topic mention cannot license an unrelated story in the same turn.
      const text=row.passage.toLowerCase().replace(/[’‘]/g,"'").trim();
      if (!choice.test(text) || text.startsWith("i oppose")!==setup.startsWith("i oppose") ||
          describe(row)!==text.replace(/[.!]/g,"")) return false;
      const content=text.replace(choice,"");
      if (!content.startsWith(topic)) return false;
      const rest=content.slice(topic.length);
      if (/\b(?:actually|unrelated|instead|but|except|private|secret|never|not|forget|said|told|you|and|if)\b|n't\b/.test(rest)) return false;
      return /^ (?:because|since|so that) [\p{L}' -]{4,120}[.!]?$/u.test(rest) ||
        /^\. i miss [a-z]+ing [\p{L}' -]{4,80}\. (?:it|that)(?:'s| is) [\p{L}' -]{2,60} i (?:want|wish i had) back[.!]?$/u.test(rest);
    });
    return matches.length===1 ? matches : [];
  }
  const rationale=/\b(?:what made you|where did you land|could you (?:quote|cite)|quotation marks|why were you|did (?:that|this|it) (?:actually |really )?change your|what (?:made|led) you (?:decide|change))\b/.test(inquiry.ask);
  // Asking solely for the assistant's reasons does not ask for a private
  // account. Look for a comparison of perspectives or a concrete catalyst.
  const comparison=compare && /\b(?:both of us|you and i|with me|we (?:both|agree)|my (?:side|idea|plan|proposal)|i (?:want|prefer|would like|oppose|favou?r)|i(?:'m| am) (?:all )?(?:for|against)|(?:changed?|shifted|altered) your mind|(?:tipped|swayed|convinced) you|made the difference for you)\b/.test(inquiry.full);
  const update=compare && /\b(?:i've|we've|i have|we have|i just|we just|what about|now that|still fit|changed?|instead|agree with me|you and i)\b/.test(inquiry.full);
  if (!rationale && !comparison && !update) return [];
  const view=views[0], premise=roots(view.reason), topic=roots(view.topic);
  const clues=roots(inquiry.full+" "+inquiry.context);
  const asksForAgreement=compare && /\b(?:my side|on board with me|take my side)\b/.test(inquiry.ask);
  const stated=asksForAgreement ? roots(inquiry.setup) : undefined;
  const supports=rows.flatMap(row=>{
    const days=(Date.parse(view.source.occurred_at)-Date.parse(row.source.occurred_at))/86_400_000;
    const words=roots(describe(row));
    const shared=intersection(words,premise).filter(w=>w.length>=3 && !common.has(w));
    const subjects=intersection(words,topic);
    const question=intersection(words,clues).filter(w=>!common.has(w));
    // With a direct invitation to compare, an independently identified
    // update may postdate the agent's argument. Keep it distinct from the
    // reason itself. Only an explicit assistant statement can revise a view.
    if (days<=0 || days>14) {
      // A new consideration raised alongside a request for agreement can
      // identify the speaker's revised position. The topic alone cannot.
      const current=stated && question.some(w=>stated.has(w) && !topic.has(w) && w.length>=4);
      if ((!update && !current) || days>=0 || question.length<2 || (!subjects.length && !shared.length)) return [];
      return [{row,score:question.length+shared.length*0.6+subjects.length*0.4,newer:true}];
    }
    if (!comparison && !rationale) return [];
    const literal=/\b(?:word for word|verbatim|exact words)\b/.test(describe(row)) &&
      /\b(?:quote|quotation|exact words|word for word)\b/.test(inquiry.ask);
    if (!literal && /\b(?:quotation marks|exact words|verbatim|word for word)\b/.test(inquiry.ask)) return [];
    // A request to back a speaker for a reason they just gave needs
    // evidence of that reason as well as a matching subject.
    if (stated && !/\b(?:or|both|either|difference|different)\b/.test(inquiry.ask) &&
        [...stated].some(w=>!topic.has(w) && !common.has(w) && w.length>=4) && !question.some(w=>stated.has(w) && !topic.has(w))) return [];
    if (!(shared.length>=2 || (shared.length && (subjects.length || question.length)) ||
          (days<=2 && (literal || subjects.length && shared.length)))) return [];
    return [{row,score:shared.length+subjects.length*0.8+question.length*0.6+(literal?2:0),newer:false}];
  }).sort((a,b)=>Number(b.newer)-Number(a.newer) || b.score-a.score);
  if (!supports[0] || (supports[1] && supports[1].newer===supports[0].newer && supports[1].score>=supports[0].score*0.9)) return [];
  return [supports[0].row];
}
const comparison=/\b(?:different|before|after|compared?|change\w*|between|both|each|two|earlier|what happened|why|what made|how (?:did|come)|what (?:actually|really)|story|together|when|instead|what got in the way|and (?:why|what|where|who|which|how))\b/;
export const timeline=/\b(?:what changed between|how (?:has|have|did) .{1,48} (?:change|go from)|(?:go|look) back .{0,45}to (?:understand|explain)|then and now)\b/;
// "At first" can date an intention. "My first concert" still identifies
// a particular occasion and must retain that ordinal on every candidate.
export const initialPlan=/\bat first\b.{0,90}\b(?:what actually|in the end|finally|eventually|after all|now)\b/;
export const initialOffer=/\bwhen ([\p{L}]+) first ([\p{L}]+ed|gave|sent|brought|lent) (me|us) (?:the|that|my|our) ([\p{L}]{4,}), .{1,96}\b(?:end up|after all|in the end|eventually)\b/u;
const traced=/\b(?:trace|track|follow|walk me through) the (first [\p{L}]{3,}) from .{1,96}\bto\b/u;
const genericPair=new Set(("come look started stop ask close open left called read write long hand head word rest going end turn side rather away little big long real last ago today yesterday together latest earlier").split(" ").map(rootWord));

// Match a specified activity in a single sentence. An unrelated use of
// the verb elsewhere in a story, or a date without the participant, must
// not supply the missing event.
export function datedActivity(inquiry:Inquiry) {
  if (inquiry.names.size!==1) return;
  const match=/\b(?:on|at|during) (?:the|our|that|my) (daytime|nighttime|morning|afternoon|evening|night|midnight|noon|dawn|dusk|weekend|spring|summer|autumn|winter|\d{4}) ([\p{L}]{4,})\b/u.exec(inquiry.primary);
  if (!match) return;
  const [,period,action]=match;
  const [participant]=inquiry.names;
  const tail=inquiry.primary.slice(match.index+match[0].length);
  const details=roots(/^ (?:about|at|in|for|with|by|on) ([^,]+)/.exec(tail)?.[1]??"");
  const event=rootWord(action);
  const time=period==="daytime" ? /\b(?:daylight|daytime|during the day|by day)\b/
    : period==="nighttime" ? /\b(?:night|nighttime|after dark)\b/ : new RegExp("\\b"+period+"\\b");
  return (sentence:string)=>{
    if (!time.test(sentence) || details.size && intersection(details,roots(sentence)).length!==details.size) return false;
    const parts=sentence.split(/[^\p{L}\p{N}]+/u);
    if (parts.includes(participant) && parts.some((word,i)=>word===period && parts[i+1]===action)) return true;
    return parts.some((word,i)=>rootWord(word)===event &&
      ((parts[i+1]===participant && /^(?:i|we)$/.test(parts[i-1]) && !/^(?:a|an|the|my|our)$/.test(parts[i+2])) ||
        (parts[i-1]===participant && /^(?:me|us)$/.test(parts[i+1])) ||
        (parts[i+1]==="with" && parts[i+2]===participant)));
  };
}

// A request for two instances names both the repeated action and a
// particular shared detail. Keep an unverified third match ambiguous.
export function repeatedActivity(inquiry:Inquiry) {
  const match=/\b(?:both|the two) ([\p{L}]{3,}s) (?:with|near|at|on|in) (?:the|our|that|my) ([\p{L}]{3,} [\p{L}]{3,})(?:$| (?:went|were|differed|ended|started)\b)/u.exec(inquiry.ask);
  if (!match || roots(match[2]).size!==2) return;
  const action=rootWord(match[1]);
  const detail=new RegExp("(?:^| )"+match[2]+"(?![\\p{L}\\p{N}])","u");
  return (lines:string[])=>lines.some(s=>detail.test(s)) &&
    lines.some(s=>[...s.matchAll(/\b(?:i|we|our|my) ([\p{L}]+)\b/gu)].some(m=>rootWord(m[1])===action));
}

// The action in these questions is directional. A narrator mentioning
// another person's property, or offering something to them, cannot
// substitute for an offer made to the narrator. Do not fall back to
// a loose word match if the requested exchange is absent.
export function exchanges<T extends Item>(inquiry:Inquiry,rows:T[],describe:(row:T)=>string) {
  const offer=initialOffer.exec(inquiry.ask);
  if (offer) {
    const [,actor,verb,recipient,object]=offer;
    if (!inquiry.names.has(actor)) return [];
    const start=new RegExp("\\b"+actor+" (?:first )?"+verb+" "+recipient+" (?:the|that|my|our) (?:[\\p{L}]+ ){0,3}([\\p{L}]{4,}) "+object+"\\b","u");
    const openings=rows.filter(row=>start.test(describe(row)));
    if (openings.length!==1) return [];
    const [lead]=openings;
    const descriptor=start.exec(describe(lead))![1];
    if (common.has(rootWord(descriptor)) || weak.has(descriptor)) return openings;
    const phrase=new RegExp("\\b"+actor+"'s "+descriptor+" "+object+"\\b","u");
    const later=rows.filter(row=>row.source.occurred_at>lead.source.occurred_at && phrase.test(describe(row)));
    return later.length===1 ? [lead,later[0]] : openings;
  }
  if (!/\b(?:switched|moved|changed) from\b.{0,48}\b(?:why|how) the new\b/.test(inquiry.ask)) return;
  // A comparison can ask for an old and new way of doing something.
  // Require an explicit owner and topic for the new account, then two
  // other shared details in an earlier account of that same owner.
  const setup=roots(inquiry.setup),asked=roots(inquiry.full+" "+inquiry.context);
  const accounts=rows.map(row=>{
    const text=describe(row);
    const owner=/\b([\p{L}]{3,})'s\b/u.exec(text)?.[1];
    return {row,owner,words:roots(text)};
  });
  const participants=new Set(inquiry.setup.match(/[\p{L}]+/gu));
  const current=accounts.filter(x=>x.owner && !weak.has(x.owner) && participants.has(x.owner) && intersection(x.words,setup).length>=2);
  if (current.length!==1) return [];
  const [lead]=current;
  const past=accounts.filter(x=>x.row.source.occurred_at<lead.row.source.occurred_at &&
    x.owner===lead.owner && intersection(x.words,lead.words).filter(w=>w.length>=4 && !asked.has(w) &&
      !common.has(w) && !genericPair.has(w)).length>=2);
  return past.length===1 ? [lead.row,past[0].row] : [lead.row];
}
// A two-part question often asks for details of a single event.
// Describing something as "different" need not invite another story.
const contrast=/\b(?:different from|between(?! [\p{L}]+ and (?:me|us), (?:who|which) )|used to|compared?|instead|now and then|other (?:day|time)|what actually happened|go back)\b/u;
const acrossTime=/\b(?:at the start|originally|used to|first|earlier)\b.{1,140}\b(?:today|these days|latest|now)\b/;

// If the speaker names someone and asks how things fit together, a
// distinctive detail can connect accounts in which the same name appears.
// Work only in the already verified pool, with exact words. No expansion
// by similarity, a shared name alone, or a name from an earlier prompt.
export function sharedDetails<T extends Item>(inquiry:Inquiry, rows:T[], describe:(row:T)=>string,
    lead:T, association:boolean) {
  if (!inquiry.mentioned.size || !(association || contrast.test(inquiry.full) || timeline.test(inquiry.full) ||
      /\b(?:do you think|does (?:this|that) mean|would it be|could it be|is it fair|am i)\b/.test(inquiry.ask))) return [];
  const asked=roots(inquiry.full+" "+inquiry.context);
  const group=rows.map(row=>{
    const text=describe(row);
    const words=new Set(text.match(/[\p{L}\p{N}]+/gu));
    const clues=new Set(queryTerms(text).filter(w=>w.length>=4 && !weak.has(w) &&
      !asked.has(rootWord(w)) && !common.has(rootWord(w)) && !genericPair.has(rootWord(w))));
    return {row,words,clues};
  });
  const start=group.find(x=>x.row===lead);
  if (!start) return [];
  const connected=new Set<T>();
  for (const name of inquiry.mentioned) {
    if (!start.words.has(name)) continue;
    const peers=group.filter(x=>x.words.has(name));
    const uniquePair=(a:Set<string>,b:Set<string>)=>intersection(a,b)
      .filter(w=>peers.filter(x=>x.clues.has(w)).length===2);
    const links=peers.filter(x=>{
      if (x===start) return false;
      const exact=uniquePair(start.clues,x.clues);
      // A family role can occur throughout the record. Require one
      // more clue before linking through a single shared expression.
      return exact.length>=2 || exact.some(w=>w.length>=6) && (!common.has(rootWord(name)) ||
        intersection(roots(describe(x.row)),asked).some(w=>!common.has(w)));
    });
    if (links.length>2) return [];
    for (const x of links) connected.add(x.row);
    if (links.length===1) {
      const pivot=links[0];
      const other=peers.filter(x=>x!==start && x!==pivot &&
        Math.abs(Date.parse(x.row.source.occurred_at)-Date.parse(pivot.row.source.occurred_at))<=14*86_400_000 &&
        uniquePair(pivot.clues,x.clues).filter(w=>!start.clues.has(w)).length>=2);
      if (other.length===1) connected.add(other[0].row);
    }
  }
  return connected.size<=2 ? [...connected] : [];
}

function unaskedPhrases(text:string,asked:Set<string>) {
  const parts=text.match(/[\p{L}\p{M}]+|[^\p{L}\p{M}\s]/gu)??[];
  const terms=new Set(queryTerms(text));
  const concrete=(w:string)=>w.length>=3 && terms.has(w) && !weak.has(w) &&
    !common.has(rootWord(w)) && !genericPair.has(rootWord(w));
  return parts.flatMap((w,i)=>{
    const next=parts[i+1];
    return next && w.length+next.length>=7 && concrete(w) && concrete(next) &&
      !asked.has(rootWord(w)) && !asked.has(rootWord(next)) ? [w+" "+next] : [];
  });
}

// A request to trace an event from one point to another can name an
// intermediate scene. The same unprompted detail must occur in exactly
// three accounts. Require a second shared clue in the earlier account and
// a distinct requested detail in the later one. Dates order the sources,
// without establishing when the narrated events themselves took place.
function traceActivity<T extends Item>(lead:T,rows:T[],describe:(r:T)=>string,asked:Set<string>) {
  const center=describe(lead),details=unaskedPhrases(center,asked),words=roots(center);
  const linked=rows.flatMap(row=>{
    const text=describe(row);
    const phrases=unaskedPhrases(text,asked).filter(pair=>details.includes(pair));
    return phrases.length ? [{row,phrases,terms:roots(text)}] : [];
  });
  if (linked.length!==2) return [];
  const [a,b]=linked.sort((x,y)=>x.row.source.occurred_at.localeCompare(y.row.source.occurred_at));
  if (!(a.row.source.occurred_at<lead.source.occurred_at && b.row.source.occurred_at>lead.source.occurred_at)) return [];
  const shared=a.phrases.filter(pair=>b.phrases.includes(pair));
  if (!shared.length || !intersection(asked,b.terms).some(w=>w.length>=3 && !words.has(w) && !common.has(w))) return [];
  const commonDetail=roots(shared.join(" "));
  return intersection(words,a.terms).some(w=>w.length>=5 && !commonDetail.has(w) &&
    !asked.has(w) && !common.has(w) && !genericPair.has(w)) ? [a.row,b.row] : [];
}

// In "How was it like what I found while visiting Ada?", the location of
// today's discovery need not be Ada's home. Only a separately identified
// activity with Ada can invite the older account. Require two additional
// concrete words in both accounts and allow a plural ending to differ.
export function comparedAction<T extends Item>(inquiry:Inquiry,rows:T[],describe:(row:T)=>string,lead:T) {
  const match=/\b(?:like|similar to|different from|compared? (?:to|with)) [^,]{0,46}\b(i|we) [^,]{0,28}\bwhile ([\p{L}]+ing) ([\p{L}]{3,})(?:,|$)/u.exec(inquiry.ask);
  if (!match) return;
  if (inquiry.names.size!==1 || !inquiry.names.has(match[3])) return [];
  const [,speaker,action,actor]=match;
  const role=new RegExp("\\b"+speaker+" ([\\p{L}]+) "+actor+"(?![\\p{L}'-])","u");
  const asked=roots(inquiry.full+" "+inquiry.context);
  const details=(s:string)=>new Set(queryTerms(s).filter(w=>w.length>=5 && !weak.has(w) &&
    !asked.has(rootWord(w)) && !common.has(rootWord(w)) && !genericPair.has(rootWord(w)))
    .map(w=>w.replace(/([^s])s$/,"$1")));
  const clues=details(describe(lead));
  const matches=rows.filter(row=>{
    if (row.source.occurred_at>=lead.source.occurred_at) return false;
    const text=describe(row);
    const verb=role.exec(text)?.[1];
    return verb && rootWord(verb)===rootWord(action) && intersection(clues,details(text)).length>=2;
  });
  return matches.length===1 ? matches : [];
}

// A personal reply can refer to the addressee from the preceding turn.
// Resolve one explicitly named person before ranking either account so
// a similar encounter with a different person cannot displace it.
export function replyContext(inquiry:Inquiry,recent:readonly string[]=[]) {
  const action=/\band what did (i|we) (agree|promise|pledge|send|give|tell|offer|bring|show|write)\b.{0,64}\b(?:her|him|them|his|their)\b/.exec(inquiry.ask);
  if (!action || inquiry.names.size || !inquiry.context) return;
  if (/\bor\b|…|\b(?:from|with|to) [\p{L}]+ and [\p{L}]+$/u.test(inquiry.context)) return null;
  const recipient=/\b(?:from|with|to) ([\p{L}]{3,30})$/u.exec(inquiry.context)?.[1];
  if (!recipient || weak.has(recipient)) return;
  const names=recent.slice(-2).flatMap(s=>s.length>600 ? [] :
    [...s.normalize("NFKC").matchAll(/\b(?:from|with|to) (\p{Lu}[\p{L}]{2,29})(?![\p{L}'’-])/gu)].map(m=>m[1].toLowerCase()));
  if (names.length>1) return null;
  if (names[0]!==recipient) return;
  const [,actor,verb]=action;
  const predicates:Record<string,string>={
    agree:"promised|pledged to|agreed with",promise:"promised",pledge:"pledged to",
    send:"sent",give:"gave",tell:"told",offer:"offered",bring:"brought",show:"showed",write:"wrote to",
  };
  const pattern=new RegExp("\\b"+actor+" (?:"+predicates[verb]+") "+recipient+"(?![\\p{L}'-])","u");
  return {pattern,mentions:(line:string)=>line.match(/[\p{L}]+/gu)?.includes(recipient)};
}

// An earlier encounter and the speaker's subsequent reply may be separate.
// Require the requested action in the right direction, and a shared detail
// neither prompt supplied.
export function laterResponse<T extends Item>(inquiry:Inquiry,rows:T[],describe:(row:T)=>string,lead:T,pattern:RegExp) {
  const asked=roots(inquiry.full+" "+inquiry.context);
  const details=new Set(unaskedPhrases(describe(lead),asked));
  if (!details.size) return [];
  const next=rows.filter(row=>{
    const days=(Date.parse(row.source.occurred_at)-Date.parse(lead.source.occurred_at))/86_400_000;
    if (days<=0 || days>14) return false;
    const text=describe(row);
    return pattern.test(text) && unaskedPhrases(text,asked).some(term=>details.has(term));
  });
  return next.length===1 ? next : [];
}

// Only a question asking for a connection warrants a second lookup. Use
// an adjacent, concrete detail from the narrator's own words to look back
// further than the recency window. Never index a new fact or recurse.
export function earlierDetail<T extends Item>(inquiry:Inquiry, known:T[], describe:(r:T)=>string,
    lookup:(words:string[])=>T[]) {
  if (!known.length || known.length>=3) return [];
  const trace=known.length===1 && traced.test(inquiry.ask);
  const origin=known.length===2 && /\bwhere did (?:the|that|this) [\p{L}]+ come from\b/u.test(inquiry.ask);
  if (!trace && !origin && (!comparison.test(inquiry.full) ||
      !/\b(?:explain|change\w*|go back|what was .{1,32} from|where .{1,35} came from|what made|connect\w*|why)\b/.test(inquiry.full))) return [];
  if (known.length>1 && !origin && !/\b(?:go back|before (?:those|both|either)|three (?:times|events|occasions|stories))\b/.test(inquiry.full)) return [];
  const asked=roots(inquiry.full+" "+inquiry.context);
  const pairs=(text:string)=>unaskedPhrases(text,asked);
  const phrases=known.map(r=>({terms:new Set(pairs(describe(r))),at:r.source.occurred_at}));
  const words=[...new Set(phrases.flatMap(r=>[...r.terms].flatMap(p=>p.split(" "))))].slice(0,16);
  if (!words.length) return [];
  const current=roots(inquiry.full);
  if (!trace && !origin && !/\b(?:came|comes?) from\b/.test(inquiry.ask) &&
      !known.some(r=>intersection(roots(describe(r)),current).some(w=>!common.has(w) && !broadAnchors.has(w)))) return [];
  const others=lookup(words).filter(row=>!known.some(k=>k.passage===row.passage));
  if (trace) return traceActivity(known[0],others,describe,asked);
  if (origin) {
    // When one account credits an object to someone, a question about
    // its origin can reach their earlier contribution. The author and
    // complete phrase must both survive. Only allow plural number to vary.
    const attributed=known.flatMap((r,i)=>[...describe(r).matchAll(/\b([\p{L}]{3,})'s ([\p{L}]{3,} [\p{L}]{3,})\b/gu)]
      .filter(m=>phrases[i].terms.has(m[2]) && !weak.has(m[1]))
      .map(m=>({owner:m[1],detail:m[2],at:phrases[i].at})));
    if (attributed.length!==1) return [];
    const {owner,detail,at}=attributed[0];
    const candidates=others.filter(r=>{
      const line=describe(r);
      return r.source.occurred_at<at && line.match(/[\p{L}]+/gu)?.includes(owner) &&
        pairs(line).some(p=>p===detail || p+"s"===detail || p===detail+"s");
    });
    return candidates.length===1 ? candidates : [];
  }
  const earlier=others.filter(row=>pairs(describe(row)).some(p=>phrases.some(f=>row.source.occurred_at<f.at && f.terms.has(p))));
  return earlier.length===1 ? earlier : [];
}
export const specificAnswer=/\b(?:how (?:many|much|often|long|fast|far)|cause of death|died? of|price of|total cost|phone number|address|date of birth)\b/;

// Words that describe the question or the telling of an event can help
// rank accounts. They cannot, by themselves, pick out the requested one.
const broadAnchors=new Set([...genericPair,"find",...roots("came come arrive move stay sit stand turn keep kept become enter leave pass inside outside anywhere place got found start finish later early already usually recently")]);
const count=/\b(?:ones|twos|threes|fours|fives|sixes|sevens|eights|nines|tens|hundreds|thousands)\b/g;
const detailRoots=(phrase:string)=>[...roots(phrase)].filter(w=>w.length>=3 && !common.has(w) && !broadAnchors.has(w));
const phrasePattern=/\b(the|that|my|our|his|her|their|which|these|those) ((?:[\p{L}'-]+ ){0,3}?[\p{L}'-]+)(?=$|,| (?:when|before|after|during|while|in|from|on|at|near|out|over|between|to|by|with|inside|under|of|about|for|that|i|we|he|she|they|did|such|had|has|was|were)\b)/gu;
const compound=(words:Set<string>,part:string)=>part.length>=4 && [...words].some(w=>w.length>=part.length+3 && w.endsWith(part));
const periods=[/\b(?:morning|dawn|sunrise)\b/,/\b(?:afternoon|noon)\b/,/\b(?:evening|sunset|dusk)\b/,/\b(?:night|midnight)\b/];

// A relative clause identifies the requested object, e.g. "the
// tiles I replaced". With a qualified object, the past action
// distinguishes events that share that same description.
export function relativeActivity(ask:string,names:Set<string>) {
  const task=/\b(?:the|that|my|our|these|those) ((?:[\p{L}]+ ){1,3})(?:i|we) ([\p{L}]+)\b/u.exec(ask);
  if (!task) return [];
  const topic=task[1].trim().split(" ");
  if (topic.some(w=>names.has(w)) || detailRoots(task[1]).length!==topic.length) return [];
  return topic.length>1 && /^[a-z]{3,}ed$/.test(task[2]) ? [task[2]] : [...topic,task[2]];
}

// A different qualifier on the same noun can indicate a different
// occurrence. With an explicit owner, require the owner or modifier
// to survive. Do not treat an inflected action as a competing label.
export function incidentQualifiers(ask:string, nounWords=1) {
  const period=periods.filter(p=>p.test(ask));
  const named=[...ask.matchAll(phrasePattern)].flatMap(match=>{
    const [,owner,phrase]=match;
    const [label,...object]=phrase.replace(/ [a-z]{3,}ed$/,"").split(" ");
    const head=object.at(-1);
    if (object.length>nounWords || !head || detailRoots(label+" "+head).length!==2 || /^[a-z]{3,}(?:ing|ed)$/.test(label) || irregular.has(label)) return [];
    const location=owner==="the" && object.length===1 && /\bat $/.test(ask.slice(0,match.index));
    return [{owner:/^(?:my|our|his|her|their)$/.test(owner) ? owner : "",label:rootWord(label),head:rootWord(head),location}];
  });
  if (!named.length && period.length!==1) return;
  return (line:string)=>{
    if (period.length===1 && !period[0].test(line) && periods.some(p=>p.test(line))) return false;
    const words:string[]=line.match(/[\p{L}]+|[,—…]/gu)??[];
    const stems=words.map(rootWord);
    return named.every(({label,head,owner,location})=>{
      if (!stems.includes(head) || owner && words.includes(owner) && stems.includes(label)) return true;
      // “At the park concert” can mean a concert at the park.
      // Keep the location adjacent to its event in either order.
      if (location && stems.some((w,i)=>w===head && words[i+1]==="at" &&
          /^(?:a|an|the)$/.test(words[i+2]) && stems[i+3]===label)) return true;
      const before=stems.flatMap((w,i)=>w===head ? [words.slice(Math.max(0,i-6),i)] : []);
      if (before.some(prefix=>{
        for (const word of prefix.toReversed()) {
          const stem=rootWord(word);
          if (word===owner || stem===label || stem.length>=label.length+3 && stem.endsWith(label)) return true;
          if (/^(?:[,—…]|the|a|an|of|with|at|in|to|on|and|for|by|from|or|his|her|my|our|their|we|i)$/.test(word)) break;
        }
        return false;
      })) return true;
      return !owner && !before.some(prefix=>detailRoots(prefix.at(-1)??"").length);
    });
  };
}

// An earlier topic gives a short follow-up its meaning, but cannot replace
// a fresh identifying detail. Look for both in the same direct account.
function incidentDetails(inquiry:Inquiry, roles:string[], current:string[],verifiedRole?:string) {
  const {ask,setup,context,names}=inquiry;
  const extended=/\band (?:why|what|where|who|which|how)\b/.test(ask);
  if (extended && !context) return;
  const fragment=/^(?:(?:in|on|at|by|from|with|under|near) )?(?:the|this|that|my|our) ([\p{L}]+(?: [\p{L}]+){0,4})$/u.exec(setup)?.[1];
  if (setup && !fragment) return;
  const phrases=[...ask.matchAll(phrasePattern)]
    // The checked handoff can identify the role by a person's action,
    // for example seeing the named runner running past a mile marker.
    .filter(m=>m.index || m[1]!=="which" || m[2]!==verifiedRole)
    // In "which ingredient did I leave out of the soup?" the first
    // noun asks for a field. A named ingredient can stand on its own.
    .filter(m=>m.index || m[1]!=="which" || !/^ did (?:i|we) (?:leave out of|omit from) /.test(ask.slice(m[0].length)))
    .filter(m=>!context || !m[0].startsWith("that "))
    // A final calendar phrase can match a specific day of the week.
    // The action still needs its own object. Keep literal compound names.
    .filter(m=>m.index+m[0].length!==ask.length || !/^the (?:weekend|weekday)$/.test(m[0]) || !/\b(?:at|over|during|on) $/.test(ask.slice(0,m.index)))
    .map(m=>detailRoots(m[2])).filter(terms=>terms.length);
  if (context || fragment) {
    // A self-contained question can change the subject. Require a link
    // back only for an explicit fragment or an unresolved reference.
    const depends=fragment || /\b(?:ones?|those|it|he|she|they|him|her|them|there)\b/.test(ask);
    const remembered=detailRoots(context);
    const prior=depends ? remembered : [];
    const followup=!fragment && remembered.length>=4 && current.length<=3;
    if (extended && !followup) return;
    const owner=/\bwe\b/.test(ask) && /\b(his|her|their) [\p{L}]+\b/u.exec(ask)?.[1];
    const pointed=/\bthat ([\p{L}]{3,})\b/u.exec(ask)?.[1];
    const ordinal=fragment && /\b(?:first|last|second|third|fourth|fifth) [\p{L}]+\b/u.exec(fragment)?.[0];
    const detail=detailRoots(fragment??"");
    const modified=fragment && /^[\p{L}]+ [\p{L}]+$/u.test(fragment) && detail.length===2;
    const clues=detail.length ? detail : phrases.flat();
    if (!ordinal && !clues.length && !followup) return;
    return (line:string)=>{
      const words=new Set((line.match(/[\p{L}\p{N}]+/gu)??[]).map(rootWord));
      if (ordinal && !(" "+line+" ").includes(" "+ordinal+" ")) return false;
      if (fragment && /^(?:in|on|at|by|under|near) the /.test(setup) && !detail.every(w=>words.has(w))) return false;
      if (modified && !words.has(detail[0]) && [...line.matchAll(/\b(?:the|an?|my|our) [\p{L}]+ ([\p{L}]+)\b/gu)]
          .some(m=>rootWord(m[1])===detail[1])) return false;
      if (prior.length && !prior.some(w=>words.has(w))) return false;
      if (followup) {
        const shared=remembered.filter(w=>words.has(w)).length;
        const active=current.filter(w=>words.has(w)).length;
        if (active<=1 && shared<remembered.length/2) return false;
        // A well specified scene can resolve a descriptive reference
        // when the same action, compound noun or owner survived.
        if (shared>=4 && clues.length===1 && !/\bones?\b/.test(ask)) {
          if (owner && /\bwe\b/.test(line) && [...line.matchAll(/\b(his|her|their) ([\p{L}]+)\b/gu)]
              .some(m=>m[1]===owner && remembered.includes(rootWord(m[2])))) return true;
          if (pointed && words.has(rootWord(pointed)) && remembered.includes(rootWord(pointed))) return true;
          if (compound(words,clues[0])) return true;
        }
      }
      return extended || !clues.length || clues.some(w=>words.has(w));
    };
  }
  const setting=/\b(?:at|on|in|during|by) the ((?:next|last|previous) [\p{L}]+|[\p{L}]+ (?:day|week|morning|afternoon|evening|night))\b/u.exec(ask)?.[1];
  const place=setting ? new Set(detailRoots(setting)) : undefined;
  if (place?.size) return (line:string)=>intersection(roots(line),place).length>0;
  // Naming an object and a setting gives two independent constraints.
  // Matching several words from just the setting cannot locate the object.
  if (names.size || /^what (?:is|was|were|are) (?:my|our)\b|\b(?:my|our) [\p{L}]+'s\b/u.test(ask) ||
      phrases.length<2 || !phrases.some(p=>p.length>=2)) return;
  // An explicit action or participant can supply the second constraint.
  // Keep independent evidence for the object or setting.
  const action=/\b(?:did|does|do|could) (?:i|we) ([\p{L}]+)\b/u.exec(ask)?.[1];
  const settingWord=/\b(?:at|during|near) ([\p{L}]{4,})(?:,|$)/u.exec(ask)?.[1];
  const other=detailRoots([/\bwhose\b/.test(ask) ? action : undefined,settingWord].join(" ")).concat(roles.map(rootWord))
    .filter(w=>!phrases.some(p=>p.includes(w)));
  const location=/\b(?:at|on|in|by|near|under|during) the ([\p{L}]+ [\p{L}]+)$/u.exec(ask)?.[1];
  const venue=detailRoots(location??"");
  return (line:string)=>{
    const words=new Set((line.match(/[\p{L}\p{N}]+/gu)??[]).map(rootWord));
    if (venue.length && !venue.some(w=>words.has(w))) return false;
    const supported=current.filter(w=>words.has(w)).length>=2;
    const groups=phrases.filter(terms=>terms.some(w=>words.has(w) || supported && compound(words,w)));
    return groups.length>=2 || groups.length===1 && other.some(w=>words.has(w));
  };
}

// An exchange in the opposite direction or explicit contrary ownership
// rules out a candidate even if no alternative account is present.
function participantMatch({ask,names}:Inquiry) {
  if (names.size!==1) return;
  const [person]=names;
  const source=/\b(?:we|i) (?:got|borrowed|received|accepted) from ([\p{L}]+)\b/u.exec(ask)?.[1];
  const recipient=/\b(?:we|i) (?:gave|lent|loaned|handed|brought|sent|sold|taught|showed|offered) ([\p{L}]+)\b/u.exec(ask);
  const reverse=source===person ? new RegExp("\\b(?:i|we) (?:gave|lent|loaned|handed|brought|sent|sold) (?:(?:my|our) [\\p{L}]+ )?"+person+"\\b","u")
    : recipient?.[1]===person ? new RegExp("\\b"+person+" (?:[\\p{L}]+ ){1,3}(?:me|us)\\b","u")
    : ask.includes(" "+person+" borrowing ") ? /\b(?:we|i) borrowed\b/ : undefined;
  const motion=/\b(?:my|our|his|her|their) [\p{L}]+ (up|down)\b/u.exec(ask)?.[1];
  const claimed=[...ask.matchAll(/\b(my|our|[\p{L}]+'s|(?:when|while) (?:i|we) had the) ([\p{L}]{3,})(?![\p{L}'-])/gu)]
    .filter(([,owner,noun])=>!common.has(rootWord(noun)) && !weak.has(noun) && (!owner.endsWith("'s") || owner===person+"'s"));
  const shared=(ask.includes(" "+person+" and i ") || (" "+ask+" ").includes(" with "+person+" ")) && new RegExp("\\b(?:we|both of us|with "+person+"|"+person+
    " and i|(?:the|an?|my|our) (?:[\\p{L}]+ ){1,3}for "+person+" to)\\b","u");
  const action=/\b(?:while|when|before|after) ([\p{L}]+) was ([\p{L}]+ing)\b|\bwhat had ([\p{L}]+) ([\p{L}]+) for (?:me|us)\b/u.exec(ask);
  const verb=action && (action[1]??action[3])===person && rootWord(action[2]??action[4]);
  const intended=ask.endsWith(" for "+person);
  if (!reverse && !claimed.length && !shared && !verb && !motion && !intended) return;
  return (line:string)=>{
    if (shared && !shared.test(line)) return false;
    if (reverse?.test(line) && !(recipient?.[1]===person && (" "+line+" ").includes(" "+recipient[0]+" "))) return false;
    if (intended && line.includes(person+"'s ") && !(" "+line+" ").includes(" for "+person+" ")) return false;
    if (verb && ![...line.matchAll(/\b(?=([\p{L}]+)(?:'d| had| was| were)? ([\p{L}]+)\b)/gu)]
        .some(m=>(m[1]===person || /^(?:he|she|they)$/.test(m[1])) && rootWord(m[2])===verb)) return false;
    if (motion && !line.match(/\b(?:up|down)\b/g)?.includes(motion)) return false;
    // Only compare a short owned expression with a clear ending. A
    // shared modifier in "my green coat" and "her green scarf" cannot
    // transfer ownership of either.
    const owners=[...line.matchAll(/\b(my|our|his|her|their|[\p{L}]+'s) ([\p{L}]{3,})(?=$|,| (?:on|at|by|in|for|from|to|with|after|before|when|while|up|down|and|or|i|we|he|she|they|you|it|that|this)\b)/gu)];
    return claimed.every(([,owner,noun])=>{
      const matching=owners.filter(([,other,word])=>noun===word && (other===person+"'s" || !other.endsWith("'s")));
      const ours=!owner.endsWith("'s");
      return !matching.length || matching.some(([,other])=>ours===/^(?:my|our)$/.test(other));
    });
  };
}

// A question about what happened on one occasion can include “when”,
// “why” or “after” without asking for a comparison. Keep names, counts
// and evidence of the action in the same account. Parse once per request.
export function singleIncident(inquiry:Inquiry, roles:string[],verifiedRole?:string) {
  const {ask,names}=inquiry;
  const concrete=detailRoots(ask);
  const detailsMatch=incidentDetails(inquiry,roles,concrete,verifiedRole);
  // One journey can mention both endpoints. Keep the stated direction
  // or means of travel instead of inferring a request for two stories.
  const journey=/\b(?:in|on|during) (?:the|my|our) ([\p{L}]+) (between|from) (?:the|my|our) ([\p{L}]+) (and|to) (?:the|my|our) ([\p{L}]+)\b/u.exec(ask);
  if (journey && !inquiry.setup && !inquiry.context) {
    const [,mode,connection,start,separator,end]=journey;
    if (connection==="between" && separator==="and" && detailRoots(mode).length)
      return (topical:string[])=>[mode,start,end].every(w=>topical.includes(rootWord(w)));
    if (connection==="from" && separator==="to" && !detailRoots(mode).length) {
      const route=/\bfrom (?:the|my|our) ([\p{L}]+) (?:[\p{L}]+ ){0,2}to (?:the|my|our) ([\p{L}]+)\b/gu;
      const singular=(word:string)=>rootWord(word.replace(/(s|sh|ch|x|z)es$/,"$1"));
      const same=(a:string,b:string)=>singular(a)===singular(b);
      return (_topic:string[],_precise:string[],line:string)=>[...line.matchAll(route)].some(m=>same(start,m[1]) && same(end,m[2]));
    }
  }
  const participant=participantMatch(inquiry);
  const recovered=/\b(?:get|got|getting) (?:the|that|my|our) (?:[\p{L}]{3,} ){0,2}([\p{L}]{3,}) back\b/u.exec(ask)?.[1];
  const purpose=/^what did (?:i|we) use to ([\p{L}]{3,})\b/u.exec(ask);
  const owned=/\b(?:my|our) ([\p{L}]+)\b/u.exec(ask)?.[1];
  // Asking for another person's view of a possession can name just
  // one object. Require further detail before treating it as an event.
  const firstPerson=concrete.length>=2 && /\b(?:i|we)\b/.test(ask);
  const described=concrete.length>=3 && owned && concrete.includes(rootWord(owned));
  const detail=/^why did (?:i|we) /.test(ask) || (firstPerson || described) && !/\band how (?:did|do|does)\b/.test(ask);
  if ((inquiry.full!==inquiry.primary || inquiry.context) && !detailsMatch ||
      !names.size && !roles.length && !detailsMatch && !purpose && !recovered && !detail &&
        !/\b(?:when|while|before|after|during|twice|thrice|both|each)\b/.test(ask) ||
      contrast.test(ask) || timeline.test(ask) || acrossTime.test(ask) ||
      /\b(?:from .{1,60} to|different|earlier|(?:came|comes?) from|(?:both|each) (?:time|day|occasion)s?)\b/.test(ask)) return;

  const qualifiers=!inquiry.setup && !inquiry.context && incidentQualifiers(ask);
  const weekday=/^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/;
  const insufficient=new Set([...names,...roles].filter(w=>!weekday.test(w)).map(rootWord));
  const quantity=/\b(?:the|my|our|these|those|his|her|their) ((?:two|three|four|five|six|seven|eight|nine|ten|dozen|\d+) [\p{L}]{3,}s)\b/u.exec(ask)?.[1];
  const repeats=/\b(?:twice|thrice)\b/.exec(ask)?.[0];
  if (repeats) insufficient.add(rootWord(repeats));
  const amount=quantity && new RegExp("\\b"+quantity+"\\b","u");
  const joint=/\b(we|they) both ([\p{L}]+)\b/u.exec(ask);
  const personal=/\b(?:my|our) own\b/.test(ask);
  const plural=/\b(?:both|many|several) ([\p{L}]{3,}s)\b/u.exec(ask)?.[1];
  const each=/\beach ([\p{L}]{3,})(?=,|$| to | at | in | on )/u.exec(ask)?.[1];
  const creation=/\b(?:the|that|my|our) ([\p{L}]{3,}ing) (?:i|we) (?:made|created)\b/u.exec(ask)?.[1];
  const contents=/\b(?:put|left|kept|[\p{L}]{2,}(?:ing|ed)) (?:the |an? )?([\p{L}]{3,}) (?:in|into|inside|under|onto) (?:my|our|his|her|their|the) ((?:[\p{L}]{3,} )?[\p{L}]{3,})(?=,|$| (?:at|with|before|after|when|while|on|for|during)\b)/u.exec(ask);

  // Short phrases in the question locate an event or identify its
  // object. Ignore broad words like “time” and “thing” in these positions.
  const details=[
    /^why (?:was|were) [\p{L}]+ ([^,]{3,60}) (?:at|on|during) (?:the|my|our|that) [\p{L}]+(?: [\p{L}]+){0,2}$/u,
    /\bdid (?:my|our) ((?:[\p{L}]{3,} ){0,2}[\p{L}]{3,}) (?:sound|look|feel|taste|smell|seem)\b/u,
    /\b(?:after|before|when|while) the ([^,]{3,90})(?:,|$)/u,
    /\b(?:did|does) (?:i|we|[\p{L}]{3,}) [\p{L}]+ (?:my|our|his|her|their|[\p{L}]+'s) ([\p{L}]{3,})(?=,|$| (?:at|on|in|before|after|during|when|while|by|with)\b)/u,
    /\b(?:when|after|before|while) [^,]{2,60}\b(?:my|our) ([\p{L}]{3,})(?=,|$| (?:on|at|by|in|for|from|to|with|near)\b)/u,
    /\b(?:on|in|at|of|under|over|inside|behind|beside) the ((?:[\p{L}]+ )?[\p{L}]+) (?=(?:when|while|after|before|he|she|they|i|we|did|do|at|during)\b)/u,
    /\b(?:at|during) (?!the |that |an? |my |our |his |her |their )(?:[\p{L}]{3,} ){0,2}?([\p{L}]{4,})(?=,|$| (?:for|before|after|during|with|while|when)\b)/u,
  ].map(pattern=>pattern.exec(ask)?.[1]).concat(contents?.slice(1)??[])
    .map(phrase=>[...roots(phrase??"")].filter(w=>!common.has(w) && !broadAnchors.has(w)))
    .filter(words=>words.length);
  // An owner or a companion on an outing is not necessarily the
  // person who acted. Keep joint and possessive readings when requested.
  const ongoing=/^why (?:was|were) ([\p{L}]+) ([\p{L}]{3,}ing)\b/u.exec(ask);
  const actor=/\bdid ([\p{L}]+) ([\p{L}]+)\b/u.exec(ask);
  const individual=actor && names.has(actor[1]) && !/\b(?:we|our|us|his|her|their)\b/.test(ask)
    && new RegExp("(?:^| )"+actor[1]+"(?![\\p{L}'-]| and i\\b)","u");
  // Getting something back needs both the object and evidence of return
  // or recovery. A different exchange involving it cannot stand in.
  const recovery=recovered && !common.has(rootWord(recovered)) && new RegExp(
    "\\b(?:recovered|retrieved|found|returned|rediscovered) (?:[\\p{L}'-]+ ){0,4}"+recovered+"\\b|"+
    "\\b(?:got|gave|brought|handed|sent|took|won) (?:[\\p{L}'-]+ ){0,4}"+recovered+" back\\b|"+
    "\\b"+recovered+" (?:was|were) (?:found|returned)\\b","u");
  const activity=/\b(?:before|after|when|while) (?:i|we) ([\p{L}]{3,}) (the|an?|it|him|her|them)\b/u.exec(ask);
  const actions=[activity,purpose].flatMap(m=>m && roots(m[1]).size && !common.has(rootWord(m[1]))
    ? [{verb:rootWord(m[1]),pronoun:m[2]==="it"}] : []);
  return (topical:string[],precise:string[],line:string)=>{
    if (detailsMatch && !detailsMatch(line)) return false;
    if (qualifiers && !qualifiers(line)) return false;
    if (detail && !inquiry.context && !names.size && !roles.length &&
        topical.length<2 && !/\b(?:before|after|twice|thrice)\b/.test(ask)) return false;
    if (topical.every(w=>insufficient.has(w))) return false;
    if (details.some(words=>!words.some(w=>precise.includes(w)))) {
      if (topical.length<2) return false;
      const nouns=new Set((line.match(/[\p{L}]+/gu)??[]).map(rootWord));
      if (details.some(words=>!words.some(w=>precise.includes(w) || compound(nouns,w)))) return false;
    }
    if (recovery && !recovery.test(line)) return false;
    if (participant && !participant(line)) return false;
    if (personal && !/\b(?:my|our|mine|ours)\b/.test(line)) return false;
    if (plural && !line.match(/[\p{L}]+/gu)?.includes(plural) &&
        !(" "+line+" ").includes(" each "+plural.slice(0,-1)+" ")) return false;
    if (each && !precise.includes(rootWord(each))) return false;
    if (individual && !individual.test(line) && (names.size!==1 ||
        ![...line.matchAll(/\b(?:she|he|they) ([\p{L}]+)\b/gu)]
          .some(m=>rootWord(m[1])===rootWord(actor[2]) || actor[2].endsWith("e") && m[1]===actor[2]+"d"))) return false;
    if (ongoing && names.has(ongoing[1]) && [...line.matchAll(/\b(?:i|we) (?:(?:was|were) )?([\p{L}]+)\b/gu)]
        .some(m=>rootWord(m[1])===rootWord(ongoing[2]))) return false;
    if (amount && !amount.test(line) || repeats && !line.match(/\b(?:twice|thrice)\b/g)?.includes(repeats)) return false;
    if (joint) {
      const group=joint[1]==="we" ? /\b(?:we|and i|both of us) (?:both )?([\p{L}]+)\b/gu
        : /\b(?:they|both of them) (?:both )?([\p{L}]+)\b/gu;
      if (![...line.matchAll(group)].some(m=>rootWord(m[1])===rootWord(joint[2]))) return false;
    }
    // A speaker's drawing and a drawing of the speaker are different.
    if (creation && [...line.matchAll(/\b([\p{L}]+) ([\p{L}]+) (?:me|us)\b/gu)]
        .some(m=>names.has(m[1]) && rootWord(m[2])===rootWord(creation))) return false;
    // When “it” stands in for an object, the speaker can describe the
    // act differently. A literal match must still belong to the narrator.
    if (actions.length) {
      const verbs=line.matchAll(/\b(?:i|we) (?:(?:had|once|just|first|also|finally|used (?:[\p{L}'-]+ ){1,4}to) )?([\p{L}]{3,})\b/gu);
      const spoken=new Set(Array.from(verbs,m=>rootWord(m[1])));
      if (actions.some(({verb,pronoun})=>(!pronoun || precise.includes(verb)) && !spoken.has(verb))) return false;
    }
    return true;
  };
}
type Incident=ReturnType<typeof singleIncident>;

export function accountAnchors(precise:string[],inquiry:Inquiry,line:string,incident?:Incident) {
  const topical=precise.filter(w=>!common.has(w) && !broadAnchors.has(w));
  if (!topical.length || incident && !incident(topical,precise,line)) return false;
  // A name and a generic verb do not identify a particular incident.
  if (topical.length===1 && [...inquiry.mentioned].some(name=>rootWord(name)===topical[0]) &&
      (precise.length>1 || !inquiry.setup && !inquiry.context && detailRoots(inquiry.ask).length>1)) return false;
  const testimony=/\b(?:did|does) (she|he|they) (?:say|think|tell|ask)\b/.exec(inquiry.ask);
  if (testimony && !(" "+line+" ").includes(" "+testimony[1]+" ") && !/\b(?:said|told|thought|asked|replied|wrote|answered)\b/.test(line)) return false;
  // If the first question asks who acted, two nouns from its
  // follow-up clause cannot establish that earlier action.
  const first=/^who ([\p{L}]+) (?:the|that|a|our|my) ([\p{L}]+)(?:,| and )/u.exec(inquiry.ask);
  if (first && !/^(?:was|is|had|did|were|should|would|can|could|has)$/.test(first[1]) &&
      ![first[1],first[2]].some(w=>precise.includes(rootWord(w)))) return false;
  const choice=/\bor (?:just|only|simply) (?:an? |the )?([\p{L}]+)\b/u.exec(inquiry.ask)?.[1];
  if (choice && topical.length===1 && topical[0]===rootWord(choice)) return false;
  const asked=inquiry.full+" "+inquiry.context;
  const words=new Set(line.match(/[\p{L}\p{N}]+/gu));
  // The short stem in "hate" and "hat" is shared but cannot stand
  // for the same action. A single other clue cannot resolve this.
  const literal:string[]=asked.match(/[\p{L}\p{N}]+/gu)??[];
  if (incident && topical.length===2 && topical.some(w=>w.length===3 && words.has(w) &&
      literal.includes(w+"e") && !words.has(w+"e") && !literal.includes(w))) return false;
  // Distinguish a reference to written digits from a count.
  if (asked.match(count)?.some(w=>topical.includes(rootWord(w)) && !words.has(w))) return false;
  // Require some exact wording when combining several clues. Two
  // unrelated stems can coincide even if both are locally rare.
  // Short names are omitted from the precise terms. When a short
  // name contributes to a match, still check the other stem. A sail
  // in Li's shop alone does not locate the time we went sailing.
  const participant=[...inquiry.names].some(w=>w.length<=2 && words.has(w));
  if ((topical.length>=2 || participant) &&
      !literal.some(w=>words.has(w) && topical.includes(rootWord(w)) &&
        (w.length>2 || !inquiry.names.has(w)))) return false;
  return true;
}

// Select at most one additional story through a distinctive shared detail.
// A single theme, an emotion or temporal adjacency cannot create this link.
export function linkedAccounts<T extends Item>(inquiry:Inquiry, rows:T[], describe:(r:T)=>string, semanticMin:number,incident?:Incident) {
  if (specificAnswer.test(inquiry.ask)) return [];
  const scene=traced.exec(inquiry.ask)?.[1];
  if (scene) {
    const requested=new RegExp("\\b"+scene+"\\b","u");
    const anchors=rows.filter(row=>requested.test(describe(row)));
    return anchors.length===1 ? anchors : [];
  }
  const sequence=timeline.test(inquiry.full);
  const people=new Set([...inquiry.mentioned].map(rootWord));
  const ordered=linkVocabulary(inquiry,rows,describe).map(item=>{
    const {row,precise,direct,joint,frequency}=item;
    // An embedding can reinforce a detail of the incident. Similarity
    // to a story about a familiar person cannot identify the incident.
    const semantic=row.similarity>0 && row.similarity>=semanticMin &&
      precise.some(w=>!people.has(w) && !broadAnchors.has(w));
    const distinctive=precise.some(w=>frequency(w)===1 && w.length>=4);
    // Only a matching model above the configured cutoff contributes.
    // Semantic similarity alone never identifies a personal event.
    const grounded=!!precise.length && (distinctive || precise.length>=2 || joint || semantic);
    const score=item.score + (semantic ? row.similarity : 0);
    const directlyNamed=precise.some(w=>direct.includes(w));
    const anchored=accountAnchors(precise,inquiry,describe(row),incident);
    const strong=grounded && score>=(directlyNamed?0.91:1.1);
    return {...item,score,strong,anchored};
  }).sort((a,b)=>b.score-a.score || b.row.source.occurred_at.localeCompare(a.row.source.occurred_at));
  // Two mentions can be the answer to a question about change, even when
  // neither by itself could identify a unique event. Never break a three-way
  // tie by recency or use a person's name alone as the bridge.
  if (initialPlan.test(inquiry.ask)) {
    // The object of a plan may also be mentioned for a different reason.
    // Only compare two accounts that discuss the same requested activity.
    const related=ordered.filter(x=>x.strong && x.joint && x.direct.some(w=>x.precise.includes(w)));
    const [a,b]=related;
    if (related.length===2 && a.row.source.occurred_at!==b.row.source.occurred_at &&
        a.precise.some(w=>w.length>=5 && !people.has(w) && a.direct.includes(w) && b.direct.includes(w)))
      return [a.row,b.row].sort((x,y)=>x.source.occurred_at.localeCompare(y.source.occurred_at));
  }
  if (sequence && !ordered.some(x=>x.strong)) {
    const [a,b,c]=ordered;
    if (b && a.score>=0.76 && b.score>=a.score*0.92 && (!c || c.score<b.score*0.93) &&
        a.precise.some(w=>w.length>=5 && !people.has(w) && a.frequency(w)===2 &&
          b.direct.includes(w) && a.direct.includes(w))) return [a.row,b.row];
  }
  // Only let incident constraints break a tie between accounts matching
  // the very same clues. Two partial matches to different parts of a
  // request remain ambiguous. Never use the weaker one by elimination.
  const best=ordered.find(x=>x.strong);
  if (!best) return [];
  const tied=(item:typeof best)=>item.score===best.score && item.precise.length===best.precise.length &&
    item.precise.every(w=>best.precise.includes(w));
  const lead=incident && !best.anchored ? ordered.find(x=>x.strong && x.anchored && tied(x)) : best;
  if (!lead?.anchored) return [];
  const other=ordered.filter(x=>x!==lead && (!incident || x.anchored || !tied(x)));
  const multiple=!incident && comparison.test(inquiry.full) &&
    !/\b(?:remember|tell you about|recall|remind me|what (?:did|could) (?:i|my)|where did i)\b/.test(inquiry.ask);
  const second=other.filter(x=>x.strong)[0];
  if (second && second.score>=lead.score*0.95 && !multiple) return [];
  if (!multiple) return [lead.row];
  const temporal=acrossTime.test(inquiry.full);
  const endpoints=/\bfrom .{1,58} to\b/.test(inquiry.full);
  // If only one end of the comparison is known, a second telling
  // of that same end cannot supply the missing transition.
  const spans=endpoints && ["from "," to "].every(delimiter=>{
    const phrase=inquiry.full.split(delimiter)[1]?.split(/\b(?:to|through)\b|,/)[0];
    return !!phrase && intersection(roots(phrase),lead.words).some(w=>!common.has(w) && !genericPair.has(w));
  });
  const links=other.flatMap(item=>{
    const shared=intersection(item.words,lead.words).filter(w=>w.length>=4 && !common.has(w));
    // Prior conversation can identify the lead. It does not, by itself,
    // ask us to bring up another incident involving the same people.
    const newTerms=item.precise.filter(w=>item.direct.includes(w) && !lead.found.includes(w) &&
      !genericPair.has(w) && !people.has(w));
    const peer=newTerms.length>=2 || newTerms.some(w=>item.frequency(w)===1);
    const days=Math.abs(Date.parse(lead.row.source.occurred_at)-Date.parse(item.row.source.occurred_at))/86_400_000;
    const bridge=shared.filter(w=>!lead.asked.has(w) && lead.frequency(w)<=3);
    const repeated=shared.some(w=>lead.asked.has(w) && lead.frequency(w)===2 &&
      !people.has(w) && !genericPair.has(w));
    // A repeated detail may be enough for an explicit then-and-now
    // question. A second scene outside that comparison needs more evidence.
    if (endpoints && !spans && repeated && !newTerms.length && !temporal) return [];
    const change=repeated && (temporal || peer && endpoints) && item.precise.some(w=>item.direct.includes(w));
    const adjacent=days<15 && item.direct.some(w=>!lead.found.includes(w) && !people.has(w)) &&
      bridge.some(w=>w.length>=6 && lead.frequency(w)===2);
    const independent=item.anchored && item.strong && peer && item.score>=0.7*lead.score;
    if (!independent && !change && !adjacent && !((peer || repeated) && bridge.length>=2)) return [];
    // Several coincidental overlaps must not beat the requested clue.
    return [{...item,score:item.score+Math.min(1,bridge.length*0.4)+(peer?1:0)+(days<5?0.3:0)}];
  }).sort((a,b)=>b.score-a.score);
  if (links[0] && (!links[1] || links[1].score<links[0].score*0.95)) return [lead.row,links[0].row];
  if (second && second.score>=lead.score*0.95) return [];
  return [lead.row];
}
