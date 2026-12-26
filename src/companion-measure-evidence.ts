import {unquotedSpeech} from "../plugins/atlas-memory/scripts/visibility.ts";
import {completedAction} from "./companion-actions.ts";
import {eventWord,eventWords,qualifiers} from "./companion-bindings.ts";
import {categoryItem} from "./companion-event-purchase.ts";
import {startsWithItem} from "./companion-event-actions.ts";
import {amount,finished} from "./companion-quantity.ts";
import {queryTerms} from "./memory-index.ts";

// A word match or a comparison score can identify the incident without
// finding the requested amount. This check can only veto a passage.
const units={
  duration:["second sec","minute min","hour hr h","day","night","week","fortnight","month","year","decade"],
  distance:["mile mi","yard yd","foot feet ft","inch inches","kilometer kilometre km","meter metre m",
    "centimeter centimetre cm","millimeter millimetre mm","block"],
  storage:["byte","kilobyte kb","megabyte mb","gigabyte gb","terabyte tb"],
  mass:["kilogram kilo kg","gram g","milligram mg","pound lb","ounce oz","stone","ton tonne"],
  volume:["litre liter l","millilitre milliliter ml","gallon gal","pint pt","quart qt","cup",
    "teaspoon tsp","tablespoon tbsp","spoonful","drop","pinch","scoop"],
};
const measures=new Map<string,{name:string,kind:string}>();
for (const [kind,groups] of Object.entries(units)) for (const group of groups) {
  const names=group.split(" ");
  for (const word of names) {
    measures.set(word,{name:names[0],kind});
    if (word.length>1 && !/^(?:feet|inches)$/.test(word)) measures.set(word+"s",{name:names[0],kind});
  }
}

const area=new RegExp("\\b"+amount+" (?:square|cubic|sq|cu) (?:feet|foot|ft|inches|yards?|(?:milli|centi)?met(?:er|re)s?|cm|m)\\b");
const number=new RegExp("(?<![\\w$€£¥₹])(?:"+amount+"|an?|half|quarter|dozen|both|no)(?=[ -]|(?<=\\d)[a-z%])","g");
const currency=/^(?:dollars?|euros?|pounds?|rupees?|bucks?|cents?|pence|yen|baht|quid|usd|eur|gbp|cad|aud)$/;
const price=/(?:[$€£¥₹]|\b(?:usd|eur|gbp|cad|aud)) ?\d|\b(?:for free|(?:was|were|got in) free|(?:paid|cost (?:me|us)) nothing|no charge)\b/;
const portion=/\b(?:half|quarter|a third|[a-z]+ (?:thirds|quarters|fourths|fifths|eighths)|all|none) of\b|\b(?:half|all) (?:the|my|our)\b|\d(?:%|[/⁄]\d)/;
const multiple=/[?!;]|\b(?:and|or) (?:what|where|which|why|who|when|how)\b/;
const nounEnd=/ (did|do|had|have|was|were|are|is|of|at|in|i|we|my|our|the) /;
const nounBreak=/[.,!?;:]| (?:and|or|but|at|in|on|for|of|from|with|to|by|during|after|before|when|while|as|into|out|over|that|then|because|which|i|we|he|she|they) /;
const phrase=(text:string)=>text.split(nounBreak,1)[0].split(" ").slice(0,4);
const like=(name:string,word:string)=>eventWord(name)===eventWord(word) || categoryItem(name,word,true);

function quantityWords(line:string) {
  return [...line.matchAll(number)].map(m=>{
    const rest=line.slice(m.index+m[0].length).replace(/^[ -]?(?:whole )?/,"");
    const unit=/^[a-z]+/.exec(rest)?.[0]??"";
    // “A second shift” is an ordinal. It gives no duration.
    const ordinal=unit==="second" && m[0]==="a" && phrase(rest).length>1;
    return {index:m.index,rest,unit,measure:ordinal?undefined:measures.get(unit),article:/^an?$/.test(m[0])};
  });
}

function countItem(q:string) {
  if (q.startsWith("how many ")) {
    const [phrase,next]=q.slice(9).split(nounEnd,2);
    const words=phrase.split(" ");
    if (/^(?:did|had|were|are|of|i|we)$/.test(next)) return words.at(-1);
    return words.find(w=>/s$|^(?:people|children|feet|men|women)$/.test(w))??words[0];
  }
  if (/^how big was (?:the|my|our) (?:crowd|audience|group|team|class)\b/.test(q)) return "people";
  return /^what was (?:my|our|the) (?:final |total )?([a-z]+) count\b/.exec(q)?.[1];
}

const subtypes=[
  [/^people$/, /^(?:person|guests?|visitors?|attendees?|spectators?)$/],
  [/^attempts$/, /^(?:try|tries)$/],
  [/^utensils$/, /^(?:forks?|spoons?|knife|knives|spatulas?|ladles?|chopsticks?)$/],
] as const;

// A reservation count alone says nothing about actual attendance.
// When the account gives both counts, check the turnout clause.
const registered=/\b(?:invit(?:ed|ations?)|sign(?:ed|ing)? up|regist(?:er(?:ed|ing)?|rations?)|enroll?(?:ed|ing)?|rsvp(?:ed)?|book(?:ed|ing)? (?:a |their )?(?:place|spot|seat)s?)\b/;
const attended=/\b(?:showed up|turned up|arrived|attended|came(?: (?:to|for))?|were present|took part|participated)\b/;
const turnout=new RegExp("\\b"+amount+" "+attended.source);

// A count belongs to the item next to it. A set explicitly enumerated
// after its name can supply its size without a numeral.
function counted(q:string,item:string,line:string,original:string) {
  if (attended.test(q) && registered.test(line)) {
    const arrival=line.split(/[,;.!?] | (?:and|but|while|then) /).filter(s=>attended.test(s) && !registered.test(s));
    if (arrival.some(s=>turnout.test(s)) && line.split(/[^a-z]+/).includes(item)) return true;
    if (!arrival.length) return false;
    line=arrival.join(". ");
  }
  const requested=measures.get(item);
  const contents=/^how many [a-z]+ of ([a-z]+)\b/.exec(q)?.[1];
  // A modifier belongs to the counted object, even when the requested
  // kind is also mentioned elsewhere.
  const qualifier=/^how many ([a-z-]+) [a-z-]+ (?:did|were|do|have)\b/.exec(q)?.[1];
  if (item==="times" && /\b(?:once|twice|thrice)\b/.test(line)) return true;
  if (!requested) {
    const list=/\b([a-z]+)(:| were| are| included) (?:[a-z-]+, ){0,8}[a-z-]+,? and [a-z-]+\b/g;
    for (const m of line.matchAll(list)) {
      const names=original.slice(m.index,m.index+m[0].length);
      if (like(item,m[1]) && (m[2]===":" || /\p{Lu}[\p{L}-]+,? and \p{Lu}/u.test(names))) return true;
    }
  }
  for (const {rest,unit,measure,article} of quantityWords(line)) {
    if (contents && (!rest.startsWith(unit+" of ") ||
        !phrase(rest.slice(unit.length+4)).some(w=>like(contents,w)))) continue;
    if (requested) {
      if (measure?.name===requested.name) return true;
      continue;
    }
    if (currency.test(item) && like(item,unit)) return true;
    if (measure || currency.test(unit)) continue;
    const words=phrase(rest);
    if (words.some((w,i)=>like(item,w) && (!article || w!==item) &&
        (!qualifier || !i || words.slice(0,i).some(x=>like(qualifier,x))))) return true;
    if (subtypes.some(([kind,noun])=>kind.test(item) && noun.test(unit))) return true;
    if (!article && words.includes("ones") && line.split(/[^a-z]+/).includes(item)) return true;
  }
  return false;
}

// “What did I pay for at the shop?” asks for the item. A price
// question names the purchase or asks about the charge itself.
function asksPrice(q:string) {
  if (q.startsWith("how much ")) return /^how much (?:(?:was|were) (?:my|our|the|an?) |money )/.test(q) ||
    /\b(?:pay(?:ing)?|paid|spend(?:ing)?|spent|charg(?:e[ds]?|ing)|tip(?:ped|ping)?|cost|earn|save|owe|sell|buy)\b/.test(q) ||
    /^how much (?:did )?(?:my|our) .+ (?:come|came|add|added) to$/.test(q);
  return /^what (?:price |(?:was|is) (?:the|my|our) (?:[a-z-]+ ){0,2}(?:cost|price|fee|fare|bill|charge|deposit|refund)\b)/.test(q) ||
    /^what did .+ cost(?: (?:me|us|at|in|on|for|to)\b|$)/.test(q) ||
    /^what (?:did )?.+ (?:charge|charged|bill|billed) (?:me|us) (?:for|to) /.test(q) ||
    /^what (?:did )?(?:i|we) (?:pay|paid) (?:to [a-z]+ |per [a-z-]+\b)/.test(q) ||
    /^what (?:did )?(?:i|we) (?:end up )?(?:(?:get charged|pay|paid|paying) for (?:the|my|our|an?|[a-z]+ing) |(?:spend|spent|spending) on .)/.test(q);
}

// A charge can describe a different purchase in the same sentence.
// Keep the named item with its price, before a second event such as
// “when I collected the bicycle” or “after the installation”.
function pricedItem(q:string) {
  const item=/^(?:what|how much) did (.+?) cost\b/.exec(q)?.[1] ??
    /\b(?:spend(?:ing)? on|spent on|(?:pay(?:ing)?|paid)(?: per [a-z-]+)? for) (.+)/.exec(q)?.[1] ??
    /\bdid (?:i|we) tip (.+)/.exec(q)?.[1] ??
    /^(?:what|how much) (?:was|is) (?:the|my|our) ((?:[a-z-]+ ){1,2})(?:fee|charge|cost|price)\b/.exec(q)?.[1];
  if (!item) return;
  const subject=item.split(/ (?:i|we|for|of|on|with|from|to|at|after|before|when|in|by|during|that) /,1)[0];
  return queryTerms(subject).filter(word=>!/^(?:up|down|out|off|back)$/.test(word)).at(-1);
}

// Don't borrow a price or a duration from a separate activity. A short
// answer like “It was 14 kg” can still describe the previous sentence.
function related(q:string,line:string) {
  const parts=line.replace(/,? (?:but|while|then|and) ([a-z]+) /g,(all,word:string)=>
    completedAction(word) || /^(?:i|we|my|our|he|she|they)$/.test(word) ? ". "+word+" " : all).split(/[.!?;] /);
  if (parts.length===1) return line;
  const topic=queryTerms(q).filter(t=>!/^(?:long|far|much|many|pay|cost|time|price|get|take|spend)$/.test(t)).map(eventWord);
  if (!topic.length) return parts[0];
  return parts.filter(part=>/^(?:it|that) (?:was|cost|took|lasted|weighed|came to) /.test(part) ||
    queryTerms(part).some(t=>topic.includes(eventWord(t)))).join(". ");
}

// Buying, preparing, consuming and spilling something are distinct
// events. Only an explicit competing action can veto the amount here.
const uses=[
  [/^(?:buy|order)$/, /\b(?:i|we) (?:bought|ordered|purchased|paid for)\b/],
  [/^(?:pour|stir|add|pack|cook|mix|bake|use)$/, /\b(?:i|we) (?:poured|stirred|added|packed|cooked|mixed|baked|used)\b/],
  [/^(?:eat|drink)$/, /\b(?:i|we) (?:ate|drank)\b/],
  [/^spill$/, /\b(?:i|we) (?:spilled|spilt)\b/],
] as const;

// A different visit or direction cannot establish the quantity even
// when the unit, route and activity coincide. Check only explicit
// contrasts. Unstated dates and paraphrases still use ordinary recall.
const distinctions=[
  /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g,
  /(?<=\b(?:in|during|last|this) )(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/g,
  /\b(?:morning|afternoon|evening)\b/g,
  /\b(?:uphill|downhill|upstream|downstream|upriver|downriver)\b/g,
];
const modifier=new RegExp("\\b(first|second|third|fourth|fifth|opening|last|final|"+qualifiers.source+") ([a-z-]+)\\b","g");
const descriptions=[modifier,/\b(morning|afternoon|evening|night) ([a-z-]+)\b/g,/\b(upstairs|downstairs) ([a-z-]+)\b/g];
const descriptor=(x:string)=>eventWord(x==="opening" ? "first" : x==="final" ? "last" : x);
const location=/\b(to|from|on|at|in|into|outside|by|for) (?:the|my|our|a|an) /g;
const opposite:Record<string,string[]>={
  before:["after"],after:["before"],to:["from"],from:["to","into"],
  up:["down"],down:["up"],onto:["off"],off:["onto"],
  on:["next to","beside","near","before","after"],in:["next to","beside","near"],
  at:["next to","beside","near"],during:["before","after"],
};
function incompatible(ask:string,q:string,line:string) {
  const terms=eventWords(line);
  for (const group of distinctions) {
    const wanted=ask.match(group);
    if (wanted && line.match(group) && !wanted.some(w=>terms.has(eventWord(w)))) return true;
  }
  for (const pattern of descriptions) for (const [,wanted,what] of ask.matchAll(pattern)) {
    if ([...line.matchAll(pattern)].some(([,other,noun])=>noun===what && descriptor(other)!==descriptor(wanted))) return true;
  }
  // A second person's measurement cannot stand in for mine.
  for (const [owner,word] of q.matchAll(/\b(?:my|our) ([a-z-]+)(?![a-z'-])/g)) {
    if (!line.includes(owner) && [...line.matchAll(/\b(?:[a-z-]+'s|his|her|their) ([a-z-]+)/g)].some(m=>m[1]===word)) return true;
  }
  // Compare short names when the candidate supplies another one in
  // the same position. A longer description may be a paraphrase.
  const main=line.split(/(?:[.!?]|,? (?:after|before|when|while|then)) (?:i|we|he|she|they|it) /,1)[0];
  const stated=[...main.matchAll(location)];
  for (const m of q.matchAll(location)) {
    const object=phrase(q.slice(m.index+m[0].length));
    if (object.length>2 || object.some(w=>w.length<=2)) continue;
    const alternatives=stated.filter(other=>other[1]===m[1]);
    const words=alternatives.flatMap(other=>phrase(main.slice(other.index+other[0].length))).map(eventWord);
    if (words.length && !object.some(w=>words.includes(eventWord(w)))) return true;
  }
  for (const m of ask.matchAll(/\b(before|after|to|from|on|at|in|during|up|down|onto|off) (the |my |our )?/g)) {
    const object=phrase(ask.slice(m.index+m[0].length)).join(" ");
    if (!object || line.includes(m[0]+object)) continue;
    if (opposite[m[1]].some(prep=>line.includes(prep+" "+(m[2]??"")+object))) return true;
  }
  const action=/\bdid (?:i|we) ([a-z]+)\b/.exec(q)?.[1];
  const requested=action && uses.find(([verb])=>verb.test(action));
  if (requested && !requested[1].test(line) && uses.some(([,other])=>other.test(line))) return true;
  // Watching someone else finish leaves the speaker's result unknown.
  return /\b(?:did (?:i|we)|(?:my|our) (?:time|share|distance|count))\b/.test(q) &&
    !/\b(?:see|watch|hear)\b/.test(q) && /^(?:i|we) (?:saw|watched|heard) [a-z-]+ /.test(line);
}

function differentPayment(q:string,line:string) {
  if (/\bdid (?:i|we) sell\b/.test(q) && /\b(?:i|we) (?:bought|purchased)\b/.test(line) && !/\bsold\b/.test(line)) return true;
  const separate=/\b(?:on top of|plus|besides|excluding) (?:the |my |our |a )?(deposit|tip|tax|fee|fare)\b/.exec(line)?.[1];
  if (separate && q.split(" ").includes(separate)) return true;
  const item=pricedItem(q);
  const purpose=/\b(?:pay|paid) to ([a-z]+) (?:an?|the|my|our) ([a-z-]+(?: [a-z-]+){0,3})$/.exec(q);
  const main=line.split(/ (?:when|after|before|while|as|beside|next to|near|because) /,1)[0];
  if (item) {
    const purchase=eventWords(main);
    if (!purchase.has(eventWord(item)) && !(item==="entry" && purchase.has(eventWord("admission")))) return true;
  }
  // One event may be mentioned only to locate the one that was paid
  // for. A price per unit also needs that unit on the charge itself.
  if (purpose) {
    const [,verb,goal]=purpose;
    if (line.includes(" "+goal) && !main.includes(" "+goal)) return true;
    const stated=new RegExp("\\bto "+verb+" (?:an?|the|my|our) (.+)").exec(main)?.[1];
    if (stated && phrase(stated).map(eventWord).join(" ")!==phrase(goal).map(eventWord).join(" ")) return true;
    const charge=/\b(?:paid|spent|charged|billed)\b.*? (?:for|on) (?:(?:an?|the|my|our) )?(.+)/.exec(main.split(/[.!?;] /,1)[0])?.[1];
    if (charge?.startsWith(goal+" ") && !startsWithItem(charge,goal)) return true;
    if (charge && !stated && !/\b(?:entry|admission|entrance|ticket|registration|membership)\b/.test(charge) &&
        new RegExp("\\b(?:at|during) (?:an?|the|my|our) "+goal+"\\b").test(charge)) return true;
  }
  const per=/\bper ([a-z]+)\b/.exec(q)?.[1];
  if (per && ![...main.matchAll(/\b(?:per|an?|each) ([a-z-]+)\b/g)].some(m=>{
    const before=main.slice(0,m.index).trimEnd().replace(/ for$/,"").split(" ");
    const value=before.at(-1)!;
    return like(per,m[1]) && (currency.test(value) || price.test(value) ||
      /^\d+(?:\.\d+)?$/.test(value) && price.test(before.slice(-2).join(" ")));
  })) return true;
  const place=/\bat (?:the|my|our) ((?:[a-z-]+ ){0,2}[a-z-]+)$/.exec(q.replace(/ cost(?: me| us)?$/,""))?.[1];
  const service=/\bcharged for [a-z]+ing (.+)$/.exec(q)?.[1] ??
    /\b(?:charge|charged|bill|billed) (?:me|us) to (.+)$/.exec(q)?.[1];
  const words=new Set(queryTerms(line).map(eventWord));
  return queryTerms(place??service??"").some(w=>!words.has(eventWord(w)) && !/^(?:back|away|out|off|down)$/.test(w));
}

// The count of rounds played or someone else's result cannot settle
// a personal score. Require the result on the speaker's own clause.
const scoring=new RegExp("\\b"+amount+" (?:points?|marks?|runs?|goals?)\\b|\\b"+amount+"(?:[-:/]| out of )"+amount+"\\b");
function personalScore(owner:string,line:string) {
  const actor=owner==="my"?"i":"we";
  const result=new RegExp("\\b(?:"+owner+" (?:final |total )?score(?: (?:in|on|for|at) [a-z -]{2,72})? (?:was|is|came to)|"+actor+" scored) "+amount+"\\b");
  return line.split(/[.!?;] /).some(part=>result.test(part) ||
    /^(?:i|we) (?:finished|ended|earned|won|got|received|scored) /.test(part) && part.startsWith(actor+" ") &&
    scoring.test(part) && !/\b(?:he|she|they|his|her|their|who|whose)\b/.test(part));
}

// Pounds can be the weight of the item or what it sold for.
const charged=/\b(?:for|paid|spent|charged|cost|owed|earned)(?: (?:me|us|him|her|them))? $|\b(?:sold|bought|purchased|offered|priced|listed) [^.!?;]+ at $/;
const materialActions="add use pour put buy pick need mix make eat drink take pack weigh carry order sell spend spill stir sprinkle fold bake cook collect apply".split(" ");
function requestedMaterial(q:string) {
  const match=/^how much ([a-z-]+(?: [a-z-]+){0,1}?) ((?:did |i |we |went into ).+)$/.exec(q);
  if (!match) return;
  const [,item,request]=match;
  if (/\b(?:did|was|were|of|money|extra|more|less|time|weight|space|storage|care|attention|effort|work|help|support|thought)\b/.test(item)) return;
  const action=/^(did )?(i|we) ([a-z]+)\b/.exec(request);
  const verb=action && materialActions.find(v=>action[1]?v===action[3]:finished(v,action[3]));
  if (action && verb) return {words:item.split(" "),actor:action[2],verb};
  if (/^(?:went into|did (?:my|our|the) (?:[a-z-]+ ){1,3}(?:need|take|use))\b/.test(request)) return {words:item.split(" ")};
}

export function missingMeasure(ask:string,passage:string) {
  if (ask.length>320 || multiple.test(ask)) return false;
  const q=ask.replace(/^.+[.,] (?=(?:about |roughly )?(?:how|what) )/,"")
    .replace(/^(?:(?:do|could|can) you )?(?:remember|recall|remind me|tell me) /,"")
    .replace(/^(?:about|roughly|approximately|exactly) /,"")
    .replace(/^for how long /,"how long ")
    .replace(/^the number of (?=[a-z-]+s )/,"how many ");
  if (!/\b(?:i|me|my|we|us|our)\b/.test(ask)) return false;
  const item=countItem(q);
  const distance=/^how far (?!along |back |behind )|^what (?:distance |was (?:my|our|the) (?:mileage|distance) )/.test(q);
  const duration=/^how (?:long|much time) |^what was (?:my|our) time (?:for|in|on) /.test(q);
  const weight=/^how much weight |^(?:how much|what) did .+ weigh\b/.test(q);
  const score=/^what (?:was|is) (my|our) (?:final|total) score(?: (?:for|in|on|at)\b|$)/.exec(q);
  const share=/^(?:how much|what fraction|what percentage|what proportion) of /.test(q);
  const storage=/^how much (?:storage|(?:disk )?space) .+ (?:take up|use|need)\b/.test(q);
  const material=requestedMaterial(q);
  if (!item && !distance && !duration && !weight && !score && !share && !storage && !material && !asksPrice(q)) return false;
  // “How far did I get?” can ask about progress on a task.
  if (distance && /\b(?:got|get)\b/.test(q)) return false;
  const spoken=unquotedSpeech(passage);
  if (incompatible(ask,q,spoken)) return true;
  if (item) return !counted(q,item,spoken,passage);
  const line=related(ask,spoken);
  const quantities=quantityWords(line);
  const has=(kind:string)=>quantities.some(n=>n.measure?.kind===kind);
  if (distance) {
    if (/\bon foot\b/.test(q) && !/\bon foot\b|\b(?:walked|hiked|ran|jogged)\b/.test(line) &&
        /\bby (?:car|bus|boat|rail|train|bike|bicycle|air|plane|taxi)\b/.test(line)) return true;
    return !has("distance") && !/\b(?:all the way|as far as) (?:to )?\w/.test(line);
  }
  if (duration) {
    if (/^how long (?:is|was) (?:the|my|our) /.test(q) && has("distance")) return false;
    const elapsed=/\b(?:my|our) time\b/.test(q) && /\b\d{1,2}:\d\d\b/.test(line);
    return !has("duration") && !elapsed;
  }
  if (weight) return !quantities.some(n=>n.measure?.kind==="mass" &&
    (!/^pounds?$/.test(n.unit) || !charged.test(line.slice(0,n.index))));
  if (score) return !personalScore(score[1],line);
  if (storage) return !has("storage") && !has("volume") && !has("distance") && !area.test(line) && !portion.test(line);
  if (share) return !portion.test(line) && !quantities.some(n=>n.unit==="percent" || q.startsWith("how much") && n.measure);
  // An explicitly named material takes precedence over a purchase verb.
  if (material) return !quantities.some(({measure,rest,unit,index})=>{
    if (!measure || measure.kind==="duration" || measure.kind==="storage") return false;
    const before=line.slice(0,index).split(/[.!?;] |,? (?:and|then|but|while) /).at(-1)!;
    if (material.verb) {
      if (/^(?:i|we) (?:watched|saw|heard) /.test(before)) return false;
      const performed=/\b[a-z-]+ ([a-z]+) $/.exec(before)?.[1];
      if (performed && finished(material.verb,performed) && !before.split(" ").includes(material.actor)) return false;
    }
    // Both “3 g of salt” and “3 g salt” name the ingredient.
    const after=rest.slice(unit.length).replace(/^ of /," ");
    if (/\b(?:had|have|has|was|were) $/.test(before) &&
        /^ (?:[a-z-]+ ){0,3}(?:left(?: over)?|remaining|to spare)\b/.test(after)) return false;
    if (!/^ [a-z]/.test(after) || nounBreak.exec(after)?.index===0) {
      const words=eventWords(line);
      return material.words.every(name=>words.has(eventWord(name)));
    }
    const words=phrase(after.slice(1));
    return material.words.every(name=>words.some(w=>like(name,w)));
  });
  return differentPayment(q,spoken) || !price.test(line) && !quantities.some(n=>currency.test(n.unit) && !/^pounds? of /.test(n.rest));
}
