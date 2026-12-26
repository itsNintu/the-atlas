import {queryTerms} from "./memory-index.ts";
import {verbRoot} from "./companion-bindings.ts";
import {past,pastAction} from "./companion-actions.ts";
export {pastAction,completedAction} from "./companion-actions.ts";

export const completed=(verb:string,word:string)=>Object.hasOwn(past,verb) ? word===past[verb] :
  word===verb+(verb.endsWith("e")?"d":"ed") || word.endsWith("ed") &&
    (verbRoot(verb)===verbRoot(word) || word===verb.replace(/([^aeiou])y$/,"$1i")+"ed" ||
      word===verb+verb.at(-1)+"ed" && /[aeiou][bdglmnprt]$/.test(verb));

const date=/\b(?:\d{4}|\d{1,2}(?::\d\d| ?[ap]m)|(?:mon|tues|wednes|thurs|fri|satur|sun|week|yester|birth|holi)day|weekend|morning|afternoon|evening|night|noon|midnight|midday|dawn|dusk|sunrise|sunset|today|yesterday|tonight|spring|summer|autumn|fall|winter|christmas|easter|new year|last (?:week|month|year)|january|february|march|april|may|june|july|august|september|october|november|december)\b/;
const purpose=/^ (?:because|so (?:that|i|we)|since (?:i|we|it|they)|in order to|in (?:the )?hopes? of|to [a-z]+ (?:the|my|our|an?|more|for)) /;
const familiarPlace=/^(?:home|school|college|university|work|church|town|sea|camp|hospital|court|market|downtown)$/;
const vague=/\b(?:i|we|it|that|she|he|him|her|they|them|there|this|one|someone|somebody|something|anyone|nobody|no|not|never)\b/;
const person=/\b(?:my|our|his|her|their|a|the) (?:\w+ )?(?:parent|friend|cousin|brother|sister|aunt|uncle|teacher|instructor|dad|mom|mum|father|mother|daughter|son|wife|husband|partner|family)\b/;
const determiner=/^(?:the|my|our|a|an|their|his|her) /;

// An omission has both a missing detail and something it was left
// out of. Storing an item, leaving the room or omitting a detail from
// another object cannot answer the question.
const omission=/^(?:what|which)(?: [\p{L}'-]+){0,3} did (i|we) (?:leave out of|omit from) (.+)$/u;
const omissionAction=/\b(i|we)(?:'d| (?:had|once|accidentally|completely|just)){0,2} (left out|left|omitted|forgot to (?:add|include)|ran out of time for) (.+)$/u;
const omittedNoun=(phrase:string)=>phrase.replace(determiner,"")
  .split(/,| (?:at|when|because|during|since|after|on|for|while|by|before|and|but|so|that|in|with|last|again) /,1)[0];
const explicitDetail=(s:string)=>!!s && !/\b(?:it|that|them|anything|something|one|thing|detail|ingredient|someone|this|what|some|which|forgot|unsure|maybe|perhaps|never|not)\b|n't\b/.test(s);
export function omissionEvidence(ask:string) {
  const q=omission.exec(ask);
  if (!q) return;
  const object=omittedNoun(q[2]);
  const details=queryTerms(q[2].slice(q[2].indexOf(object)+object.length)).filter(w=>w.length>=4);
  return (lines:readonly string[],paraphrase=false)=>lines.some((line,i)=>{
    const action=omissionAction.exec(line);
    if (!action || q[1]!==action[1] || /\b(?:if|guess|think|thought|would|unsure|whether|wonder|never|not|maybe|perhaps)\b|n't\b/.test(line.slice(0,action.index))) return false;
    const [,who,verb,rest]=action;
    if (action.index && !line.startsWith(who+" ")) return false;
    const described=()=>paraphrase && details.some(w=>lines.some(s=>queryTerms(s).includes(w)));
    if (verb==="ran out of time for") return described() && explicitDetail(omittedNoun(rest));
    const [item,part]=rest.split(/ (?:out of|from|in|to) /,2);
    if (!explicitDetail(omittedNoun(item)) || verb==="left" && !rest.startsWith(item+" out of ")) return false;
    if (!part) return [line,lines[i-1]??""].some(s=>(" "+s+" ").includes(" "+object+" "));
    const label=omittedNoun(part);
    if (label===object) return true;
    // A reader can recognize a different word in a fully described
    // scene. Never substitute another object with the same head noun.
    return described() && label.split(" ").at(-1)!==object.split(" ").at(-1) &&
      !/\b(?:sight|reach|range|earshot|view|place|order|time|town)\b/.test(label);
  });
}

// A follow-up can ask about help without repeating the person's name.
// A feeling alone cannot identify who helped or who received the help.
const assistance=/^(?:what did (he|she|they) do for (me|us)|how did (he|she|they) (?:help|support) (me|us))(?: (?:that (?:day|time|night|morning|evening)|then|again))?$/;
const pastEvent=(word:string)=>pastAction.test(word) ||
  /^(?:took|bent|threw|rode|chose|cut|drew|fed|held|put|set|read|lent|bought|got|ran|paid|sat|swept|drove|grew|built|sent|found|made|hung|laid|saw|went)$/.test(word);
function forSpeaker(clause:string,me:string) {
  const [verb,...tail]=clause.trim().replace(/^(?:had |also |even |just |then |finally ){0,2}/,"").split(" ");
  if (!pastEvent(verb) || /^(?:heard|watched|asked|noticed|saw|forgot|ignored|wanted|refused|tried|failed|promised|arrived|came|went)$/.test(verb)) return false;
  const rest=tail.join(" ");
  if (/\b(?:instead|never|nothing|not|no|nobody|for (?:him|her|them|herself|himself|themselves))\b/.test(rest)) return false;
  const mine=me==="me"?"my":"our";
  if ((" "+rest+" ").includes(" for "+me+" ")) return true;
  return tail[0]===me && /^(?:gave|brought|sent|helped|made|taught|lent|comforted|showed|carried|drove|walked|paid|handed|offered|found|bought)$/.test(verb) ||
    tail[0]===mine && /^(?:held|fed|washed|fixed|folded|mended|paid|drove|walked|repaired|cleaned|carried|picked|watered|made|tended|read|packed)$/.test(verb);
}
export function recalledHelp({ask,setup,mentioned}:{ask:string;setup:string;mentioned:Set<string>}) {
  const question=assistance.exec(ask);
  if (!question || !/^(?:i|we) (?:remember|recall)\b/.test(setup)) return;
  const opening=/\bwhen ([\p{L}-]+) ([\p{L}]+)\b/u.exec(setup);
  if (!opening || !mentioned.has(opening[1])) return;
  const [,name,verb]=opening;
  const actor=question[1]??question[3],me=question[2]??question[4];
  if (!pastEvent(verb) || mentioned.size!==1 || /\b(?:if|instead|not|never|or|but)\b/.test(setup)) return null;
  return (lines:readonly string[],passage:string)=>lines.some((line,i)=>{
    if (!(line+" ").startsWith(name+" "+verb+" ") || /\b(?:but|never|instead|without|not|or|who|said|asked|told)\b|n't\b/.test(line)) return false;
    const actions=line.split(/ (?:while|although) /,1)[0].split(/,? and (?:then )?/).slice(1);
    // A new explicit subject or a contrast ends the shared clause.
    for (const part of actions) {
      if (forSpeaker(part,me)) return true;
      if (!pastEvent(part.split(" ")[0])) return false;
    }
    // Another participant can take over between the name and pronoun.
    const next=lines[i+1]??"";
    const offset=passage.toLowerCase().indexOf(line);
    return offset>=0 && !/\b(?:with|while|another|my|our|a|an|someone|the)\b/.test(line) &&
      !/\p{Lu}/u.test(passage.slice(offset+name.length,offset+line.length)) &&
      next.startsWith(actor+" ") && forSpeaker(next.slice(actor.length+1),me);
  });
}

// A named point of sale can supply the place of a purchase. A person,
// a source of money or an item on a shopping list cannot. Only use this
// for buying. “I sold it from …” has a different meaning.
const vendor=/^(?:the|a|an|my|our) (?:[\p{L}'-]+ ){0,3}(?:shop|store|market|supermarket|bookshop|bookstore|pharmacy|bakery|fair|festival|auction|outlet|kiosk|stall|gallery|boutique)$/u;
function fromVenue(rest:string) {
  if (!rest.startsWith(" from ")) return false;
  const phrase=rest.slice(6);
  return vendor.test(phrase) && !vague.test(phrase) && !person.test(phrase) &&
    !/\b(?:of|and|or|but|from|with|by|for|in|on|to|at|near|about|under|over|into|outside|beside|selling|after|before|behind|who|maybe|probably|instead)\b/.test(phrase);
}

// Require a clue to the answer as well as the event. “I sold the car
// in March” gives a month, “in Paris” a place. Neither gives a reason.
export function answerDetail(ask:string,rest:string,named:(answer:string)=>boolean) {
  const lead=rest.split(/,| (?:and|but|while|when|or) /,1)[0];
  // "to Mo for his birthday" names a recipient, "to pay for my
  // classes" a purpose. Check capitalization in this very sentence.
  const recipient=/^ to ([\p{L}-]+) for /u.exec(lead)?.[1];
  if (recipient && named(recipient) && !vague.test(recipient)) return ask==="who";
  if (ask==="why") return purpose.test(rest);
  if (purpose.test(rest)) return false;
  if (ask==="when") {
    if (/^ (?:after|before|during) (?:the|my|our) /.test(lead)) return true;
    const time=date.exec(lead);
    if (!time || /^ (?:from|for|to|with|using) /.test(lead)) return false;
    if (seasonalPlace.test(lead.trim())) return false;
    // A month or season can be part of a person's or venue's name.
    const following=lead.slice(time.index+time[0].length+1);
    return !following || !named(following);
  }
  const part=/^ (next to|[a-z]+) (.+)$/.exec(lead);
  if (!part) return false;
  const [,prep,answer]=part;
  if (ask==="how") return prep==="by" ? /^(?:hand|\w+ing)\b/.test(answer)
    : (prep==="with" || prep==="using") && !named(answer) && !date.test(answer) && !person.test(answer);
  if (ask==="who") return !vague.test(answer) && (prep==="for" ? named(answer) || person.test(answer)
    : /^(?:to|from|with)$/.test(prep) && (determiner.test(answer) || named(answer)));
  return ask==="where" && spatialDetail(prep,answer,named);
}

const seasonalPlace=/^(?:at|beside|near|behind|inside|outside|in) (?:the|a|our) (?:summer|winter|spring|autumn|fall) (?:market|fair|festival|camp|grounds|cottage|house|palace|lodge|garden|gardens|resort)$/;

// "In the rain" and "at full speed" describe how something happened.
// Read the head of the phrase, so "in a rain shelter",
// "at a film festival" and "in the middle of the park" still qualify.
const temporal=/\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|moment|instant|blink|flash|time|occasion|past|future|solstice|equinox)$/;
const manner=/\b(?:panic|rush|hurry|daze|confusion|chaos|excitement|pressure|anger|accident|mistake|chance|luck|miracle|whim|impulse|dare|bet|speed|angle|purpose|effort|bid)$/;
const conditions=/\b(?:rain|fog|wind|dark|darkness|sunshine|daylight|storm|thunder|silence|haste)$/;
const account=/\b(?:story|tale|chapter|act|dream|daydream|nightmare|imagination|memory|film|movie|screenplay|novel|illustration|poem|drama|comedy|play|scene|example|script|game|joke|rehearsal|exercise|translation)$/;
function circumstance(prep:string,phrase:string) {
  if (/\b(?:beginning|middle|end)$/.test(phrase)) return true;
  const head=phrase.split(/ (?:of|to|for|because|with|last|yesterday|today|then)\b/,1)[0];
  if (temporal.test(head) || temporal.test(phrase)) return true;
  if (!/^(?:in|on|at|by|under|inside|into)$/.test(prep)) return false;
  if (manner.test(head) || manner.test(phrase) || /\b(?:fit|a state|stroke|advice|request|heat) of /.test(phrase)) return true;
  if (prep==="on" && /^(?:(?:my|our) own|the (?:way|run)|an? (?:trip|errand))\b/.test(phrase)) return true;
  if (prep==="by" && /^the (?:way|sound)$/.test(head)) return true;
  return /^(?:in|inside|into)$/.test(prep) &&
    (conditions.test(head) || account.test(head) || /\b(?:argument|misunderstanding)$/.test(head));
}

export function spatialDetail(prep:string,answer:string,named:(answer:string)=>boolean,placement=false) {
  if (!/^(?:in|at|on|by|near|under|into|beside|behind|inside|outside|beneath|above|next to)$/.test(prep) &&
      !(placement && /^(?:with|underneath|between|among|alongside|against|onto|below|over|to|across)$/.test(prep))) return false;
  let place=answer.split(/ (?:on|at|in|before|after|during) /,1)[0];
  if (placement) {
    if (/^(?:a|an|the|my|our|his|her|their) (?:last |great |good |bad |lot of )?(?:panic|hurry|rush|mood|daze|state|mind|thoughts?|pressure|list|care|end of the day|beginning of the day)\b/.test(place)) return false;
    if (/^(?:that|this|its|some|those|these|two|three|four|five|six|\d+) /.test(place))
      place=place.replace(/^\S+ /,"the ");
    if (prep==="in" && place==="storage") return true;
  }
  if (seasonalPlace.test(prep+" "+place)) return true;
  return (familiarPlace.test(place) || determiner.test(place) || named(answer)) &&
    !vague.test(place) && !date.test(place) && !(prep==="on" && /^the \w+(?:tion|ment) of\b/.test(place)) &&
    !circumstance(prep,place) &&
    !/\b(?:price|discount|loss|profit|cost|sale)\b/.test(place);
}

// A recipient can precede the object or follow it. Only move the
// entire object in a simple transfer with an explicit recipient.
// "I bought this from her" and "I sold this for her" are different.
function transfer(line:string) {
  const match=/^((?:(?:my|our|the) )?[\p{L}-]+ (?:(?:had|first|once|finally) )?)(gave|sent|sold|lent|brought|taught|handed|bought|made|showed|wrote) (it|them|(?:the|my|our|an?) (?:[\p{L}]+ ){0,3}[\p{L}]+) (to|for) (me|us)(.*)$/u.exec(line);
  if (!match) return line;
  const [,actor,verb,object,prep,who,tail]=match;
  if ((prep==="for")!==/^(?:made|bought)$/.test(verb) ||
      /\b(?:and|or|for|to|from|on|by|at|in|with)\b/.test(object) ||
      tail && !/^ (?:at|on|in|yesterday|during|before|after|last|this|today|when|because)\b/.test(tail)) return line;
  return actor+verb+" "+who+" "+object+tail;
}

// Each question needs its own past action, speaker and noun phrase.
// “Who gave me the violin?” makes the speaker the recipient.
function questionAction(text:string) {
  const received=/^who (gave|sent|sold|lent|brought|taught|handed|bought|made|showed|wrote) (me|us) (.+)$/.exec(transfer(text));
  if (received) {
    const [,verb,actor,tail]=received;
    return {ask:"who",actor,verb,tail,inbound:true};
  }
  const action=/^(what|where|who|how|when|why) did (i|we) (do with|[a-z]+) (.+)$/.exec(text);
  if (!action) return;
  const [,ask,actor,verb,tail]=action;
  return {ask,actor,verb,tail,inbound:false};
}

// A remembered possibility may be a genuine personal narrative.
// Avoid treating it as proof of a specific transfer or event.
const uncertainEnding=/(?:,| [—–-]) (?:(?:but|except) i did(?:n't| not)|if (?:i remember(?: correctly| right)?|that (?:memory|story) was real)|i (?:think|guess|suppose|believe)|apparently|presumably|allegedly|maybe|perhaps|or (?:so i (?:thought|believed)|maybe i (?:just )?(?:dreamed|imagined) it))$/;
const uncertain=/\b(?:perhaps|probably|maybe|unsure|never|not|instead|except|but|or|imagined|dreamt|dreamed|i was wrong|mistaken|i thought|elsewhere|somewhere)\b|n't\b/;
const unspecified=/\b(?:something|anything|nothing|everything|things?|somebody|anybody|one|ones|none|few|several|someone|some|that|those|these)$/;
// “I took a stroll down at the pier” names no object I took down.
const journey=/\b(?:walk|run|stroll|trip|ride|drive|hike|flight|taxi|cab|bus|tram|train|ferry|shortcut)$/;

// A day of the week or a phase of the same named occasion
// can distinguish two visits to exactly the same place.
const weekday=/^ on (?:mon|tues|wednes|thurs|fri|satur|sun)day$/;
function distinctTimes(a?:string,b?:string) {
  if (!a || !b || a===b) return false;
  if (weekday.test(a) && weekday.test(b)) return true;
  const phase=/^ (?:before|during|after) (.+)$/;
  const event=phase.exec(a)?.[1];
  return !!event && phase.exec(b)?.[1]===event;
}

type CategoryCheck=typeof import("./companion-event-purchase.ts").productCategory;
export type PersonalQuestion={
  query:string;terms:string[];time?:string;recipient?:boolean;
  category?:{name:string;distinct(other:string):boolean};
  denies?:(line:string)=>((claim:string)=>boolean)|undefined;
  supports(line:string,passage:string):boolean;
};

// Compare a fronted phrase in the same position as its counterpart
// in the question. Only move an exact qualifier, within one sentence.
function trailing(line:string,phrase:string) {
  return phrase && (line.startsWith(phrase+" ") || line.startsWith(phrase+", "))
    ? line.slice(phrase.length).replace(/^,? /,"")+" "+phrase : line;
}

// “What was under the seat when we boarded the train?” needs
// the finding, the complete location and the event in one sentence.
const place=/ (in|inside|on|under|behind|beside|near|beneath) (the|my|our|an?) ((?:[\p{L}]+ ){0,2}[\p{L}]+)$/u;
const caught=/ (?:stuck|jammed|caught|lodged|trapped|wedged)$/;
function discovery(part:string,text:string):PersonalQuestion|undefined {
  const time=/ when (?:i|we) (?:[a-z]{3,}ed|left|found|made|bought|saw|took|gave|lost) (?:the|my|our) (?:[\p{L}]+ ){0,2}[\p{L}]+(?: again)?$/u.exec(text)?.[0];
  const location=time && place.exec(text.slice(0,-time.length));
  if (!time || !location) return;
  const [,where,article,item]=location,terms=item.split(" ");
  const description=text.slice(0,location.index);
  if (queryTerms(item).length!==terms.length || vague.test(item) || description.replace(caught,"")!=="what was") return;
  const supports=(line:string)=>{
    const phrase=trailing(line,time.trim());
    if (!phrase.endsWith(time) || uncertain.test(line)) return false;
    const found=place.exec(phrase.slice(0,-time.length));
    if (!found || where!==found[1] || item!==found[3] ||
        /^(?:my|our)$/.test(article) && article!==found[2]) return false;
    const statement=phrase.slice(0,found.index);
    if (caught.test(description) && !caught.test(statement)) return false;
    const answer=/^(?:i|we) (?:found|discovered|saw|noticed|spotted) (?:the|my|our|an?) ((?:[\p{L}'-]+ ){0,3}[\p{L}'-]+)$/u.exec(statement.replace(caught,""))?.[1];
    return !!answer && !unspecified.test(answer) && !vague.test(answer) && !/\b(?:and|but|or|if|while|when|was|were)\b/.test(answer);
  };
  return {query:part+"?",terms,supports};
}

// "Where did Nia leave our parcel?" needs the custodian as well as
// the owner. The location has to complete that person's action in
// the same statement. A second account can describe a different item.
function custodian(part:string,text:string):PersonalQuestion|undefined {
  const match=/^where did ([\p{L}-]+) (put|leave|keep|hide|store|place|pack|stash|park|hang|tuck) ((?:my|our) (?:[\p{L}-]+ ){0,3}?[\p{L}-]+)( (?:during|before|after) (?:the|my|our) (?:[\p{L}-]+ ){0,2}[\p{L}-]+| on \w+day)?$/u.exec(text);
  if (!match) return;
  const [,name,verb,item,time=""]=match;
  const actor=part.split(" ")[2];
  if (!/^\p{Lu}[\p{Ll}\p{M}-]+$/u.test(actor) ||
      /^(?:he|she|we|you|they|who|anyone|someone|somebody|everyone|nobody|one|it|this|that)$/.test(name) ||
      vague.test(item+time) || /\b(?:and|but|or|for|at|to|of|by|with|from|on|in|when|during|before|after)\b/.test(item)) return;
  const terms=item.split(" ").slice(1);
  if (queryTerms(terms.join(" ")).length!==terms.length) return;
  const denies=(line:string)=>{
    const denial=/^([\p{L}-]+) (?:never|didn't|did not) (?:ever )?([a-z]+) (.+)$/u.exec(trailing(line,time.trim()));
    if (!denial || denial[1]!==name || denial[2]!==verb && !completed(verb,denial[2])) return;
    const target=denial[3];
    if (target===item || target===item+time) return ()=>true;
    if (!target.startsWith(item+" ")) return;
    // A particular hiding place can be denied without denying
    // another one. When a time is supplied, compare it as well.
    const matches=(tail:string)=>tail===target || time && tail===target+time;
    return (line:string)=>{
      const [who,action,...rest]=trailing(line,time.trim()).split(" ");
      return who===name && completed(verb,action) && !!matches(rest.join(" "));
    };
  };
  return {query:part+"?",terms,time,denies,supports(line,passage) {
    const dated=trailing(line,time.trim());
    if (time && !dated.endsWith(time) || uncertain.test(line) || uncertainEnding.test(line)) return false;
    const claim=time ? dated.slice(0,-time.length) : dated;
    if (!claim.startsWith(name+" ")) return false;
    const action=claim.split(" ")[1];
    const start=name+" "+action+" "+item;
    if (!completed(verb,action) || !claim.startsWith(start+" ")) return false;
    const offset=passage.toLowerCase().indexOf(line);
    if (offset<0 || !passage.startsWith(actor+" ",offset+line.indexOf(name+" "))) return false;
    const rest=claim.slice(start.length);
    if (!/^ (?:in|inside|at|on|under|beside|behind|near|beneath|above|outside|into) (?:his|her|their|my|our|the|an?) (?:[\p{L}-]+ ){0,4}[\p{L}-]+$/u.test(rest) ||
        /\b(?:and|but|or|after|before|during|when|maybe|somewhere|someplace|something|instead|if|unless)\b/.test(rest)) return false;
    // Only normalize the location determiner on a lookup copy.
    return answerDetail("where",rest.replace(/^( [a-z]+) (?:his|her|their) /,"$1 the "),()=>false);
  }};
}

function independentQuestion(part:string,categoryCheck:CategoryCheck):PersonalQuestion|undefined {
  const text=part.normalize("NFKC").toLowerCase();
  if (text.startsWith("what was ")) return discovery(part,text);
  if (/^where did (?!i |we )/.test(text)) return custodian(part,text);
  // A product category constrains the missing object at this venue.
  // Keep the original query for all speaker and evidence checks.
  const product=/^(?:what|which) ([a-z]+) (?=did (?:i|we) (?:buy|purchase|order|find) (?:in|at|on|during|from) )/.exec(text);
  const action=questionAction(product ? "what "+text.slice(product[0].length) : text);
  if (!action) return;
  const {ask,actor,verb,tail,inbound}=action;
  const particle=!inbound && /^(?:pick up|put up|put away|put out|take down|take out|set up|drop off|pack up|clean up|hang up|run into) /.test(verb+" "+tail)
    ? tail.split(" ")[0] : "";
  const phrase=particle ? tail.slice(particle.length+1) : tail;
  const gap=/^(at|in|on|to|from|near|during) /.exec(phrase)?.[0];
  if (gap && (inbound || ask!=="what" && ask!=="who")) return;
  const frame=/^(the|my|our|an?) ((?:[\p{L}]+ ){0,3}?[\p{L}]+)( to| (?:during|before|after) (?:the|our|my) (?:[\p{L}]+ ){0,2}[\p{L}]+| (?:before|after) [\p{L}]+ (?:started|began|ended|finished)| on \w+day)?$/u.exec(phrase.slice(gap?.length??0));
  if (!frame) return;
  const [,article,object,qualifier]=frame;
  const terms=object.split(" ");
  if (queryTerms(object).length!==terms.length || vague.test(object) || /\b(?:things?|again|else|instead|then|too|those)\b/.test(object)) return;
  if (qualifier===" to" && (ask!=="who" || inbound || gap)) return;
  const owned=article==="my" || article==="our";
  const timing=qualifier && qualifier!==" to" ? qualifier : "";
  if (vague.test(timing)) return;
  const location=gap ? gap+article+" "+object : "";
  if (product) {
    const check=categoryCheck(product[1],actor,verb,location,timing.trim());
    return check && {query:part+"?",terms,time:qualifier,...check};
  }
  const sameAction=(said:string)=>verbRoot(verb)===verbRoot(said) ||
    verb==="lend" && said==="lent" || verb==="eat" && said==="ate" || verb==="drink" && said==="drank";
  // An unqualified denial of this action invalidates older tellings.
  // Denying a different date, location or recipient does not.
  const denies=owned && !inbound && !gap && !particle && verb!=="do with" ? (line:string)=>{
    const no=/^(?:correction[: ,]+)?(i|we) (?:never|didn't|did not) (?:actually |ever )?([a-z]+) (.+)$/.exec(line);
    if (no && no[1]===actor && sameAction(no[2]) && no[3]===article+" "+object) return ()=>true;
  } : undefined;
  const supports=(line:string,passage:string)=>{
    // Use capitalization only when the unquoted sentence is intact.
    // A name in a second sentence cannot identify this recipient.
    const named=(answer:string)=>{
      const source=passage.toLowerCase(),offset=source.indexOf(line);
      return offset>=0 && source.lastIndexOf(line)===offset &&
        /^\p{Lu}/u.test(passage.slice(offset+line.lastIndexOf(answer)));
    };
    const dated=trailing(line,timing.trim());
    if (timing && !dated.endsWith(timing)) return false;
    const claim=trailing(timing ? dated.slice(0,-timing.length) : dated,location);
    const qualified=claim!==line || !!particle;
    if (qualified && uncertain.test(line) || uncertainEnding.test(line) || /\bi (?:might|may) be mistaken$/.test(line)) return false;
    const statement=inbound
      ? /^(?:my |our |the )?([\p{L}-]+) (?:(?:had|first|once|finally) )?([a-z]+) (me|us) (.+)$/u.exec(transfer(claim))
      : /^(i|we) (?:(?:had|first|once|finally) )?([a-z]+) (.+)$/.exec(claim);
    if (!statement || actor!==statement[inbound ? 3 : 1]) return false;
    if (inbound && (vague.test(statement[1]) ||
        /^(?:anybody|anyone|everyone|everybody|neither|either|both|none|you|others|someone|somebody)$/.test(statement[1]))) return false;
    const said=statement[2];
    if (!pastAction.test(said) && !/^(?:put|set|cut|hid|met|found|ate|drank|ran|drew|built|paid|read|hung|saw|heard|wore)$/.test(said)) return false;
    if (verb!=="do with" && !sameAction(said)) return false;
    // In “What did I buy at the station?” the answer must precede
    // the location. Do not bridge a second action or an unnamed object.
    let value=statement[inbound ? 4 : 3];
    // A separable particle may follow its object. Never drop it
    // or move it past a second action or another noun phrase.
    const separated=particle && !value.startsWith(particle+" ");
    if (particle && !separated) value=value.slice(particle.length+1);
    if (gap) {
      const at=value.indexOf(" "+gap);
      if (at<1 || separated && (particle==="into" || !value.slice(0,at).endsWith(" "+particle))) return false;
      const answer=value.slice(0,separated ? at-particle.length-1 : at);
      if (!answer || qualified && (unspecified.test(answer) ||
          !/^(?:[\p{L}'-]+ ){0,5}[\p{L}'-]+$/u.test(answer))) return false;
      if (separated && verb==="take" && journey.test(answer)) return false;
      if (ask==="who" && !named(answer)) {
        // “I picked up a suitcase” does not identify a passenger.
        if (qualified ? person.exec(answer)?.[0]!==answer : !determiner.test(answer)) return false;
      }
      if (vague.test(answer) || /\b(?:instead|and|but|to|for|by|on|at|in|from|near|during|before|after|while)\b/.test(answer)) return false;
      value=value.slice(at+1+gap.length);
    }
    const noun=/^(the|my|our|an?) (.+)$/.exec(value);
    if (!noun || owned && noun[1]!==article || !noun[2].startsWith(object)) return false;
    let rest=noun[2].slice(object.length);
    if (separated && !gap) {
      if (particle==="into" || !rest.startsWith(" "+particle+" ")) return false;
      rest=rest.slice(particle.length+1);
    }
    if (rest && !/^(?:,| (?:in|at|on|to|from|with|for|by|near|under|into|beside|behind|before|after|during|when|and|but|because|since|last|this|tonight|yesterday|today|inside|outside|beneath|above|next|using|so)\b)/.test(rest)) return false;
    if (qualifier===" to") {
      if (!rest.startsWith(" to ")) return false;
    } else if (qualifier) {
      if (/\b(?:and|but|while|when|or)\b/.test(rest)) return false;
      if (/\b(?:after|before|during)\b/.test(rest) && !weekday.test(qualifier)) return false;
    }
    return !!gap || inbound || verb==="do with" || ask==="where" && verb==="buy" && fromVenue(rest) ||
      answerDetail(ask,rest,named);
  };
  return {query:part+"?",terms,time:qualifier,recipient:inbound,denies,supports};
}

// Two different actions can involve the same item. Resolve "it" or
// "them" only when both questions supply their own person and verb
// and the first has a single, explicitly owned object. The resolved
// phrase is a local search key only. Neither event proves the other.
function sameItem(parts:readonly string[]) {
  const [a,b]=parts.map(part=>questionAction(part.toLowerCase()));
  if (!a || !b || a.verb==="do with" || b.verb==="do with" ||
      a.inbound===b.inbound && verbRoot(a.verb)===verbRoot(b.verb)) return;
  const owner=(who:string)=>who==="i" || who==="me" ? "my" : "our";
  if (owner(a.actor)!==owner(b.actor)) return;
  const object=a.tail.replace(/ to$/,"");
  const repeated=b.tail.replace(/ to$/,"");
  const noun=/^(my|our) ((?:[\p{L}]+ ){0,3}[\p{L}]+)$/u.exec(object);
  if (!noun || noun[1]!==owner(a.actor) || person.test(object) ||
      /\b(?:and|or|at|for|in|to|from|on|by|of|with|near|before|after|during|this|these|those)\b/.test(noun[2])) return;
  if (object===repeated) return parts[1];
  if (!/^(?:it|them)$/.test(repeated)) return;
  const plural=/s$/.test(noun[2]) && !/(?:ss|us|is|\b(?:thermos|atlas|canvas|lens|compass|gas|news))$/.test(noun[2]);
  if ((repeated==="them")!==plural) return;
  return parts[1].replace(/\b(?:it|them)(?=(?: to| (?:to|for) (?:me|us))?$)/i,object);
}

export function questionParts(query:string) {
  return query.replace(/\?$/,"").split(/\?\s*(?:and\s+)?|,?\s+and\s+(?=(?:what|which|where|who|how|when|why) )/i);
}

export function separateQuestions(query:string,spoken:string,categoryCheck:CategoryCheck,
    selector?:(query:string)=>"event"|"quantity"|undefined) {
  if (!query.endsWith("?") || /[\r\n]/.test(query)) return;
  // Speech masking applies to the whole message first.
  if (query.normalize("NFKC").toLowerCase().replaceAll("?","").replace(/\s+/g," ")!==spoken) return;
  const parts=questionParts(query);
  if (parts.length!==2) return;
  const shared=sameItem(parts);
  const first=independentQuestion(parts[0],categoryCheck),second=independentQuestion(shared??parts[1],categoryCheck);
  const regular=first && second && (shared || distinctTimes(first.time,second.time) ||
    second.category && first.category?.distinct(second.category.name) ||
    first.terms.some(w=>!second.terms.includes(w)) && second.terms.some(w=>!first.terms.includes(w)));
  // Participant, reason, method and quantity selectors need two
  // independent questions. Keep references to an earlier item on
  // the two-action path, which checks ownership and number.
  if (selector && !shared && (regular || !first || !second) &&
      parts[0].normalize("NFKC").toLowerCase()!==parts[1].normalize("NFKC").toLowerCase() &&
      !/\b(?:it|that|them|there|this|these|those|then|also|same|he|she|they|his|her|their|him)\b/.test(spoken)) {
    const read=(part:string,action?:PersonalQuestion)=>{
      const query=part+"?",kind=selector(query);
      return kind ? {query,kind} : action;
    };
    const a=read(parts[0],first),b=read(parts[1],second);
    if (a && b) return [a,b];
  }
  if (regular) return [first,second];
}
