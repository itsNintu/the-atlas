// A word match alone cannot resolve the direction of a personal event.
// Apply these tests to unquoted words in the speaker's own narrative.
import { requestedInteraction } from "./companion-incident-participants.ts";
import { rootWord } from "./companion-links.ts";
import { directStatements } from "./companion-cues.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
export const relation=/^(?:(?:step|half|grand|great)?(?:mother|father|dad|mom|mum|son|daughter|sister|brother|aunt|uncle)|wife|husband|cousin|partner|friend|parent|neighbou?r|colleague|coworker|nephew|niece|boss|grandma|grandpa)s?$/;

const exchange=[
  ["teach","teach(?:ing)?|taught|show(?:ed|ing)?(?= (?:me|you|my|her|him).{0,48} how)"],
  ["give","give|gave|giving|hand(?:ing|ed)?|brought|bring(?:ing)?|sent|sending|gifted"],
  ["loan","loaned|lent|lend(?:ing)?|loan(?:ing)?"],
  ["sell","sold|sell(?:ing)?"],
  ["owe","owes?|owed|owing"],
].map(([kind,action])=>({
  kind,
  owner:new RegExp("\\b(?:i|me|we|us|did i|did we) (?:(?:had|have|was|were|once|first|also|just|actually|really) )?(?:"+action+")\\b"),
  other:new RegExp("\\b(?:"+action+") (?:to )?(?:me|us)\\b"),
}));
function roles(text:string) {
  const set=new Set<string>();
  if (/\b(?:i|we) learn(?:ed|t) .{1,60} from\b/.test(text)) set.add("teach-in");
  for (const {kind,owner,other} of exchange) {
    if (owner.test(text)) set.add(kind+"-out");
    if (other.test(text)) set.add(kind+"-in");
  }
  return set;
}

// A role next to “say” or “likes” identifies the actor. Keep the
// complete description, including “my” versus “our”. Sharing an item
// like tea, or a surname, cannot transfer a preference between people.
export function attributedField(ask:string,names:Set<string>) {
  if (!/\b(?:say|tell|said|told|likes?|prefers?)\b/.test(ask) || /\b(?:and|or|but)\b/.test(ask)) return;
  const speech=/\bwhat (?:did )?((?:my|our|the) (?:[\p{L}-]+ ){0,3}[\p{L}-]+) (say|tell|said|told)(?: (?:me )?about (.+)| me)?$/u.exec(ask);
  let actor=speech?.[1],topic=speech?.[3]??"";
  if (!actor) {
    const taste=/\b(?:what|which) ((?:[\p{L}-]+ ){0,9}?[\p{L}-]+) (?:usually )?(?:likes?|prefers?)(?: (?:best|most|(?:in|on|with) (.+)))?$/u.exec(ask);
    if (!taste) return;
    const words=taste[1].split(" ");
    let start=words.findLastIndex(w=>/^(?:my|our|the)$/.test(w));
    if (start<0) {
      start=words.length;
      while (start && names.has(words[start-1])) start--;
    }
    if (start===words.length || words.length-start>5) return;
    actor=words.slice(start).join(" ");
    const item=words.slice(0,start).join(" ").replace(/(?:^| )(?:does|did i (?:say|tell you))$/,"");
    topic=item+" "+(taste[2]??"");
  }
  if (actor==="alex") return; // A legacy owner key is never a person's name.
  const details=topic.split(" ").filter(w=>w.length>1 && !/^(?:my|our|the|her|his|their|of|kind|type|sort|flavou?r)$/.test(w)).map(eventWord);
  const verb=!speech ? "(?:likes|liked|prefers|preferred)" :
    /^(?:tell|told)$/.test(speech[2]) ? "(?:told|tells|taught|showed)" : "(?:said|says|tells|told)";
  const active=new RegExp("(?:^| )"+actor+" (?:usually |really )?"+verb+"\\b","u");
  const field=speech ? /\b(?:said|says?|tells?|told)\b/ : /\b(?:prefers?|likes?|favou?rite)\b/;
  const matches=(line:string)=>{
    const terms=eventWords(line);
    return details.every(t=>terms.has(t));
  };
  return {
    fact:(subject:string,predicate:string,value:string)=>subject===actor && field.test(predicate) && matches(predicate+" "+value),
    account:(line:string,original:string)=>active.test(line) && [...directStatements(original,true,true)]
      .some(s=>s.split(/,? (?:and|but|while) /).some(part=>active.test(part) && matches(part))),
  };
}

// A named relative must be the speaker, giver or author in this exchange.
// Merely being there, receiving an object or sharing a first name is
// insufficient. Only allow a second sentence to describe what was inside
// the same delivery. Never splice excerpts from two accounts together.
export function fromRelative(lines:string[],name:string,anchors:string[]) {
  if (!/^[\p{L}][\p{L}\p{M}-]{2,32}$/u.test(name)) return false;
  const sent=new RegExp("(?:^| (?:when|before|after|until|because|then|while) )"+name+
    " (?:(?:had|has|also|just|finally|once) )?(?:left|gave|handed|sent|brought|lent|told|asked|wrote|offered|promised|showed|mailed|posted|shared|invited|delivered|called|phoned)\\b","u");
  const received=new RegExp("^i (?:(?:had|have|just|finally|also|once) )?(?:opened|received|got|took|accepted|unwrapped|found|read|borrowed|collected|picked up) .{1,80} from "+
    name+"(?:$| (?:on|while|at|in|for|after|before|about|when|to|with|during|outside|this|yesterday|today|last|that)\\b)","u");
  const clues=(line:string)=>{
    const terms=eventWords(line);
    return anchors.filter(w=>terms.has(eventWord(w))).length;
  };
  return lines.some((line,i)=>{
    const inbound=received.test(line);
    if (!inbound && !sent.test(line)) return false;
    if (clues(line)>=2) return true;
    if (!/\b(?:parcel|package|envelope|letter|card|box|bundle|bag|mail|note|message|email|postcard)\b/.test(line)) return false;
    const next=lines.slice(i+1,i+3);
    if (next.length===2 && !/^(?:she|he|they)(?:'d| had| also)? (?:sent|posted|mailed|put|packed|enclosed)\b/.test(next[0])) next.pop();
    return next.some(s=>/^(?:inside|in it|it (?:read|said|held)|the (?:note|letter|card|message) inside|(?:i found|there was) .{0,66}\binside)\b/.test(s) &&
      !/\b(?:someone else|another|instead|from)\b/.test(s) && clues(s)>=2);
  });
}

// These forms can help recognize the same account in different wording.
// They are never evidence that two people or two objects are identical.
const items=["bike bicycle", "coat overcoat", "sofa couch", "apartment flat", "airplane aeroplane", "film movie"];
// Search the contiguous words shared by all forms, then require the
// whole item. Only a listed head noun can vary, never its qualifiers.
export function itemPhrase(item:string) {
  const words=item.split(" "),head=words.pop()!;
  const pair=items.find(s=>s.split(" ").includes(head));
  if (!pair) return {prefix:item,matches:(other:string)=>other===item};
  const forms=pair.split(" ").map(w=>[...words,w].join(" "));
  return {prefix:words.join(" "),matches:(other:string)=>forms.includes(other)};
}
const equivalents=[
  "dad father", "mom mum mother", "grandmother grandma", "grandfather grandpa", "neighbor neighbour",
  ...items,
  "gray grey", "color colour", "autumn fall", "night overnight", "song tune", "fix mend repair",
  "outside outdoors", "inside indoors", "under beneath", "beside alongside", "bought purchased",
  "met meeting", "lend lent loaned", "gave give bringing brought handed", "taught teaching teach",
  "kept saved", "placed put", "spotted noticed", "find found discovered", "said spoke",
  "spare duplicate", "larger bigger", "hide hid hidden",
];

// A question about a missing object needs evidence of that object.
// Context about the venue or another object owned by the same person
// cannot supply its location. Keep descriptive terms for ranking.
export function soughtObject(ask:string) {
  const action=/\bwhere (?:(?:did|do|would|had) (?:i|we) (?:keep|put|leave|hide|store|stash|park|find|place|pack|lose|save|tuck|hang)|(?:can|should|could|would) (?:i|we) (?:find|look for)|(?:is|was|are|were)) (?:(?:the |that |my |our |a |an )?(?:other |return )?half of )?(?:the |that |my |our |a |an )?/.exec(ask);
  if (!action) return;
  const object=ask.slice(action.index+action[0].length).split(/[,—]| (?:i|we|you|when|that|for|in|on|of|at|this|from|with|how|which|as|did|before|after|now|today|yesterday|the (?:day|night|morning|afternoon|evening)|over(?= (?:the |a )?weekend$)|again|these|last|and|or|during|while|to)\b/,1)[0];
  const head=object.split(" ").at(-1);
  if (head && /^[\p{L}\p{M}]{3,}$/u.test(head) && !/^(?:who|what|that|there|here|these|those|them|they|him|her|now|this|something|anything|one|ones|thing|things|other|room|place|time|spot|supposed|going|working|born)$/.test(head)) return eventWord(head);
}

// An owner can ask directly for a role-holder's name. Compare the
// complete descriptor. "Coach" alone does not identify "rowing coach".
export function requestedRoleName(ask:string) {
  const label=ask.replace(/^(?:(?:can|would|could|will|do) you )?(?:please )?(?:remind me(?: of)?|remember|recall|tell me) /,"")
    .replace(/^what(?:'s| is) /,"").replace(/ (?:again|now|these days)$/,"")
    .replace(/^(?:who(?:'s| is)|the name of) my (.+)$/,"my $1's name");
  const phrase=/^my (?:current )?((?:[\p{L}-]+ ){0,3}[\p{L}-]+)(?:'s name| called)$/u.exec(label)?.[1];
  if (phrase && !/\b(?:and|or|of|before|former|previous|that|the|this|who|what)\b/.test(phrase)) return phrase;
}

// “At sailing class I tied a knot. My instructor Inez fixed it.”
// Keep the action and complete object together. In the next sentence,
// require the speaker's own role-holder, a name and an action on that
// same object. A short title requires the exact subject in the setting.
function introducedInEvent(ask:string) {
  const prompt=/^what was my ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)'s name when i ([\p{L}]{3,}) (?:that|the|my|those) ((?:[\p{L}-]+ ){0,2}[\p{L}-]{3,})$/u.exec(ask);
  if (!prompt || /\b(?:first|last|new|old|next|former|other|second|current|previous)\b/.test(prompt[1])) return;
  const [,role,verb,item]=prompt;
  const head=role.split(" ").at(-1)!,subject=role.slice(0,-head.length).trim();
  const event=new RegExp("^(?:(?:at|in|on|during) (?:(?:my|our|the) )?(?:(?:first|second|last) )?"+
    "((?:[\\p{L}-]+ ){0,2}[\\p{L}-]+),? )?i "+verb+" (?:an?|the|my|that|those) "+item+"$","u");
  const name=new RegExp("^(?:My|my) ("+role+"|"+head+") (\\p{Lu}[\\p{L}\\p{M}-]{1,31}) [\\p{Ll}]{3,} (?:it|them|the "+item+")\\b","u");
  return (original:string)=>{
    const [first,next,more]=directStatements(original,true,true);
    if (!first || !next || more || /\b(?:no|not|never|if|instead|except|another|other|different|but)\b/.test(first+" "+next)) return false;
    const incident=event.exec(first);
    const person=name.exec(original.split(/[.!]\s+/,2)[1]??"");
    if (!incident || !person || !next.startsWith(person[0].toLowerCase()) ||
        /^(?:is|was|has|had|just|then|also|once|can|did|only|even|still|always|finally|already|really)$/i.test(person[2])) return false;
    return person[1]===role || incident[1]?.split(" ").slice(0,-1).join(" ")===subject;
  };
}

// A name elsewhere in the same story is especially easy to confuse
// with the answer. Require the naming relation in the actual account.
function namesRole(ask:string) {
  const role=requestedRoleName(ask) ?? /\bwhat (?:was|is) (?:the |my |our )?((?:[\p{L}-]+ ){0,3}[\p{L}-]+)'s (?:full |first |last )?name\b/u.exec(ask)?.[1];
  if (role) return new RegExp("\\b"+role+"(?:'s (?:full |first |last )?name (?:is|was)|(?:,? (?:who )?(?:i )?(?:is |was )?(?:named|called|known as|goes by))) [\\p{L}-]+\\b","u");
}
const equivalentsByWord=new Map<string,string>();
for (const group of equivalents) {
  const [first,...rest]=group.split(" ");
  for (const word of [first,...rest]) equivalentsByWord.set(rootWord(word),rootWord(first));
}
export function eventWord(word:string) {
  const stem=rootWord(word);
  return equivalentsByWord.get(stem)??stem;
}
export function eventWords(line:string) {
  const terms=new Set((line.match(/[\p{L}\p{N}\p{M}]+/gu)??[]).map(eventWord));
  const include=(...words:string[])=>words.forEach(w=>terms.add(eventWord(w)));
  if (/\bafter dark\b/.test(line)) include("night");
  if (/\bdark blue\b/.test(line)) include("navy");
  if (/\bnavy\b/.test(line)) include("dark","blue");
  if (/\bnext door\b/.test(line)) include("neighbor");
  if (/\bdebut\b/.test(line)) include("first");
  if (/\b(?:alongside|beside|next to)\b/.test(line)) include("by");
  if (/\b(?:round|around|at|to) the back of\b/.test(line)) include("behind");
  if (/\bout (?:in )?front\b/.test(line)) include("outside");
  if (/\bin (?:the |an? |my |her |his |their )?(?:lining|pocket|interior|case|box|drawer|cabinet)\b/.test(line))
    include("inside");
  if (/\b(?:cinema|movie theatre|movie theater)\b/.test(line)) {
    if (/\b(?:show|screening|matinee)\b/.test(line)) include("film");
    if (/\bmatinee\b/.test(line)) include("afternoon");
    if (/\blate (?:show|screening)\b/.test(line)) include("evening");
  }
  if (/\b(?:bike|bicycle|cycling|horse|pony)\b/.test(line)) {
    if (/\bsaddle\b/.test(line)) include("seat");
    if (/\bseat\b/.test(line)) include("saddle");
  }
  if (/\b(?:entered|ran|finished|completed|running) (?:my |our |her |his |their |a |the |first )*(?:race|relay|marathon)\b/.test(line))
    include("run","race");
  if (/\b(?:cheered (?:for|on)|watch(?:ed|ing))\b/.test(line)) include("watch");
  if (/\b(?:showed .{1,48} how|learn(?:ed|t) .{1,60} from)\b/.test(line)) include("teach");
  if (/\bby the (?:shore|sea|river|lake|canal|beach)\b/.test(line)) include("water");
  return terms;
}

// The speaker who reported an event need not be its actor. When a
// follow-up asks how someone did something, look for that subject and
// action together in the account. A role mentioned as a bystander is
// insufficient. An earlier statement can locate a pronoun, never prove it.
export function followupActor({ask,setup,context,mentioned}:{ask:string;setup:string;context:string;mentioned:Set<string>},relation:RegExp) {
  const prior=setup||context;
  const clause=ask.replace(/^(?:(?:can|could|would|will|do) you )?(?:please )?(?:remind me|tell me|remember|recall) /,"");
  const action=/^(?:how|why|when|where|what) (?:did )?(he|she|they|i|we) (?:(?:do|did) to )?([\p{L}]+)\b/u.exec(clause);
  if (!prior || !action || /\b(?:and|or) (?:how|what|when|where|which|who|why)\b/.test(ask)) return;
  const [,actor,verb]=action;
  const speaker=/^(?:i|we)$/.test(actor);
  const [,owner,first,second,third]=/^(?:(my|our|the) )?([\p{L}-]+) ([\p{L}-]+)(?: ([\p{L}-]+))?\b/u.exec(prior)??[];
  const role=relation.test(first) ? first : owner && relation.test(second) ? second :
    !speaker && /^(?:my|our)$/.test(owner) ? first : undefined;
  const given=role===first ? second : role===second ? third : undefined;
  const name=given && mentioned.has(given) ? given :
    !owner && !role && first && !/^(?:i|we|you|she|he|they|it|a|an|this|that|there|these|those|when|after|before|in|at|on|just|finally)$/.test(first) ? first : undefined;
  const own=/\b(my|our) own ([\p{L}]+)\b/u.exec(ask);
  if (speaker ? !own && !(role && setup) : !role && !name) return;
  const possession=own && new RegExp("\\b"+own[1]+" (?:[\\p{L}-]+ )?"+own[2]+"\\b","u");
  // “She trained me for the race” does not say how she trained for
  // it herself. Keep the goal with the action it actually describes.
  const scene=clause===action[0]+" for it" && /\b(?:the|an?|her|his|their) ([\p{L}]+)$/u.exec(prior)?.[1];
  const possessive=scene && Object.keys(pronouns).find(key=>pronouns[key]===actor);
  const purpose=scene && new RegExp("\\bfor (?:the|an?|that|this|"+possessive+") (?:[\\p{L}-]+ ){0,2}"+scene+"\\b","u");
  const past=verb.endsWith("e") ? verb+"d" : verb.replace(/([^aeiou])y$/,"$1i")+"ed";
  const forms=new Set([verb,eventWord(verb),eventWord(past)]);
  if (/^practi[cs]ed?$/.test(verb)) for(const word of ["practice","practise","rehearse"]) forms.add(eventWord(word));
  const subject=(word:string)=>name ? word===name : !!role && eventWord(word)===eventWord(role);
  return (lines:string[])=>{
    let known=false;
    let match=false;
    let explicit=false;
    for (const line of lines) {
      const words:string[]=line.match(/[\p{L}\p{M}'-]+|[,—…]/gu)??[];
      for (const [i,word] of words.entries()) {
        if (possession && forms.has(eventWord(word))) explicit=true;
        const identified=subject(word) && !/^(?:his|her|their|your)$|'s$/.test(words[i-1]);
        if (identified) known=true;
        else if (relation.test(word) || /^(?:another|someone|somebody)$/.test(word)) known=false;
        const joint=actor==="we" && word==="i" && words[i-1]==="and";
        if (!(speaker ? word===actor || joint : identified || known && word===actor)) continue;
        let next=i+1;
        if (/^(?:had|has|was|were|did)$/.test(words[next])) next++;
        if (/^(?:once|first|also|just|actually|finally|really)$/.test(words[next])) next++;
        if (/^(?:never|not|didn't)$/.test(words[next]) && words[next+1] && forms.has(eventWord(words[next+1]))) return false;
        if (!words[next] || !forms.has(eventWord(words[next]))) continue;
        if (purpose) {
          const goal=words.slice(next+1).join(" ").split(/\b(?:while|when|and|but|before|after)\b|,/,1)[0];
          if (/^(?:me|us|you|him|her|them|my|our|his|their|your|the|an?) /.test(goal) || !purpose.test(goal)) continue;
        }
        match=true;
      }
    }
    return match || !!(speaker && !explicit && possession && lines.some(s=>possession.test(s)));
  };
}

// A debut and "for the first time" can identify the same event. Keep
// the owner, action and object in one clause. Never look for each token
// independently across a passage containing multiple numbered events.
const pronouns:Record<string,string>={my:"i",our:"we",her:"she",his:"he",their:"they"};
export function numberedMatch(sentence:string, request:{owner:string;phrase:string}) {
  const line=" "+sentence.replace(/[^\p{L}\p{N}'—,…]+/gu," ")+" ";
  if (line.includes(" "+request.phrase+" ")) return true;
  const actor=pronouns[request.owner];
  if (!actor) return false;
  const [,position,...subject]=request.phrase.split(" ");
  if (!subject.length || !subject.every(w=>/^[\p{L}\p{N}]+$/u.test(w))) return false;
  const event=subject.map(eventWord).join(" ");
  const equivalent=(value:string)=>value.split(" ").map(eventWord).join(" ")===event;
  if (position==="first") {
    const debut=new RegExp(` ${request.owner} debut (?:at|in|as) (?:an? |the )?([\\p{L}\\p{N}]+(?: [\\p{L}\\p{N}]+){${subject.length-1}}) `,"u").exec(line);
    if (debut && equivalent(debut[1])) return true;
  }
  const action="(?:entered|ran|played|saw|took|attended|rode|watched|wrote|bought|sold|won|made|visited|completed|finished|joined|competed in|took part in)";
  const phrase=`([\\p{L}\\p{N}]+(?: [\\p{L}\\p{N}]+){${subject.length-1}})`;
  const predicate=`${actor} ${action} (?:an? |the )?${phrase}`;
  const before=new RegExp(` ${position} time ${predicate} `,"u").exec(line);
  const after=new RegExp(` ${predicate} for the ${position} time `,"u").exec(line);
  return !!((before && equivalent(before[1])) || (after && equivalent(after[1])));
}

// A speaker can describe a trip in one sentence and identify the means
// of travel by its ticket in the next. A matching date, place or ticket
// alone is insufficient. Even together these clues support an association.
const journeys:Record<string,RegExp>={
  ferry:/^(?:sailed|crossed(?: over)?|went by (?:sea|boat))\b/,
  flight:/^(?:flew|took off|went by air)\b/,
  train:/^(?:travelled|traveled|rode|went by rail)\b/,
  bus:/^(?:rode|travelled|traveled|went by road)\b/,
};
export function numberedJourney(lines:string[], request:{owner:string;phrase:string}, names:Set<string>) {
  if (lines.length!==2 || !names.size || !/^(?:my|our)$/.test(request.owner)) return false;
  const [,order,...topic]=request.phrase.split(" ");
  const mode=topic.pop();
  if (!mode || !Object.hasOwn(journeys,mode)) return false;
  const [trip,receipt]=lines;
  const prefix="the "+order+" time "+pronouns[request.owner]+" ";
  const start=trip.indexOf(prefix);
  if (start<0 || !journeys[mode].test(trip.slice(start+prefix.length))) return false;
  const route=eventWords(trip.slice(start+prefix.length));
  if (![...names,...topic].every(w=>route.has(eventWord(w)))) return false;
  if (ordinal.test(trip.replace(prefix," ")) || ordinal.test(receipt) ||
      /\b(?:not|never|another|different|else|his|hers?|their|your|instead|but|except|later|earlier|next(?! to )|last)\b|'s\b/.test(receipt)) return false;
  return new RegExp(`\\b(?:the|${request.owner}) (?:[\\p{L}-]+ ){0,2}${mode} (?:ticket|pass|stub)\\b`,"u").test(receipt);
}

const atPlace=/\b(?:inside|outside|under|at|by|behind|beside|along|in|from|during) (?:my|our|the|that) (?:(?:old|new|big|little|small) )?([\p{L}]{4,})/gu;
const broad=new Set(("first last next time same moment middle start beginning morning evening afternoon whole other reason name matter event "+
  "business family back front head things world year place case mind words story conversation most right house end side entire background").split(" "));
export const qualifiers=/\b(?:red|orange|yellow|green|blue|navy|purple|black|white|brown|pink|gray|grey|gold|bronze|silver|indigo|violet|ivory|spring|summer|winter|autumn)\b/g;
const ordinal=/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th))\b/;
const questionAboutEvent=/\b(?:remember|recall|tell you about|remind me|what did i (?:use|find|tell|put|hear|see|do|say)|where did i|who (?:did i |taught|gave|brought|lent)|under the|when i (?:gave|taught|showed)|my (?:first|second|third))\b/;
// In a question about someone at a particular event, an account of
// the same person at a different event cannot serve as the answer.
// In a vague follow-up, only the head of the earlier topic narrows
// the read. A story in a comparison can supply either setting.
function scenes(anchor:string, mode:"named"|"prior"|"plain") {
  const topic=/\b(?:(?:thinking|talking) about|(?:i|we) (?:remember|recall) .{1,58} from) (?:my|our|the|that) /g;
  const origin=/\b(?:which|what) (?:lesson|example|story|detail|memory) from (?:the|my|our|that) /g;
  const location=/\b(?:what happened|(?:while|when) (?:i was|we were)) in the /g;
  // For a lesson from one setting applied in another, the former is
  // the source. A place mentioned only as a destination cannot supply it.
  let marker=/\b(?:at|before|after|during|in|on the day of) (?:my|our|the|his|her|their|that) /g;
  if (anchor.match(origin)) marker=origin;
  else if (mode==="plain") marker=location;
  else if (mode==="prior" && anchor.match(topic)) marker=topic;
  return [...anchor.matchAll(marker)].map(m=>{
    // In "at the station just before departure", the adverb
    // qualifies the timing link and sits outside the venue name.
    const rest=anchor.slice(m.index+m[0].length).replace(/ (?:just|right|shortly) (?=(?:before|after)\b)/g," ");
    const phrase=rest.split(/[,—]| (?:at|with|before|after|during|when|while|where|until|on|in|for|or|and|to|if|but|we|i|he|she|they|it|as|from|how|what|that|about|which|who|why|did|could|would|should|might|can)\b/,1)[0];
    if (!/^[\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(phrase) || ordinal.test(phrase)) return;
    const words=phrase.split(" "),head=words.at(-1)!;
    if (marker===location && words.length!==1) return;
    if (head.length<4 || broad.has(head)) return;
    return mode==="prior" ? [head] : words.filter(w=>w.length>=3 && !broad.has(w));
  }).filter((x):x is string[]=>!!x);
}

// A different owner of the same object is a reason to withhold the
// account. A pronoun cannot disambiguate two explicitly named people.
const possession=/\b(my|our|his|her|their|[\p{L}]+'s) /gu;
const possessionBoundary=/^(?:a|an|the|that|this|it|as|in|into|on|from|by|to|for|with|of|when|while|which|and|or|but|after|before|at|did|was|were|is|are|had|has|i|we|you|he|she|they|my|his|her|our|their)$/;
function possessions(line:string) {
  return [...line.matchAll(possession)].flatMap(m=>{
    const owner=m[1];
    if (/^(?:it|there|he|she|who|what|that)'s$/.test(owner)) return [];
    const words=[];
    for (const w of line.slice(m.index+m[0].length).split(" ",4)) {
      const token=/^[\p{L}-]+/u.exec(w)?.[0];
      if (!token || possessionBoundary.test(token)) break;
      words.push(eventWord(token));
      if (token!==w) break;
    }
    return words.length ? [{owner,words}] : [];
  });
}

// With “I brought my own tent to the fair”, a short “What happened
// to it?” still needs positive evidence of the person's tent there.
// A reply can keep that reference open but cannot introduce an owner.
const trips="brought|carried|took|left|dropped off|picked up|sent|returned|packed";
const carried=new RegExp("\\b(i|we) ("+trips+") (my|our) ");
const tripAction=new RegExp("^(?:"+trips+")$");
const handling=/^(?:showed|handed (?:in|over)|bought|sold|lost|used|mended|fixed|repaired|wore|tried to (?:mend|repair|fix)|(?:asked (?:about|for)|needed) (?:an?|the) (?:[\p{L}-]+ ){1,2}for)$/u;
const itemResult=/^(?:it |its |(?:i|we) (?:(?:came (?:home|back)|left|returned|ended up) with |[a-z]+(?: [a-z]+)? it\b))/;
const continued=/^(?:okay|yes|i see|go on|tell me more|(?:was|is|did|does|had|has) (?:it|that (?:the )?one) (?!an? |the )[\p{L} '-]+)$/u;
const establishment=/(?:^| )(?:shop|store|caf[eé]|restaurant|bakery|market|bookshop|bookstore|library|museum|gallery|theat(?:er|re)|studio|school|club|workshop|co-?op|community cent(?:er|re))$/;
const celebration=new RegExp("^(?:("+ordinal.source+") )?(?:birthday|anniversary)$");
function venueEvent(venue:string,event?:string) {
  if (!event) return "";
  // A shop can celebrate its birthday on its anniversary. Preserve
  // an explicit ordinal and keep personal event names literal.
  const marking=establishment.test(venue) && celebration.exec(event);
  if (!marking) return "'s "+event;
  const number=marking[1] ? marking[1]+" " : "(?:"+ordinal.source+" )?";
  return "'s "+number+"(?:birthday|anniversary)";
}
export function followupObject({ask,setup,context}:{ask:string;setup:string;context:string},ownerTurns?:readonly string[]) {
  if (setup || !context || !carried.test(context) ||
      !/^(?:what happened (?:to|with) it|(?:how|what|where|why|when) (?:did|was|had) it|where did (?:i|we) \w+ it)\b/.test(ask)) return;
  const [lead,reply]=ownerTurns?.map(t=>normalizeSpeech(t).trim().replace(/[.!?]$/,""))??[];
  const action=lead && carried.exec(lead);
  if (!action || action.index || context!==[lead,reply].filter(Boolean).join(" ") ||
      /\b(?:or|and|but|another|other|instead|his|her|their|mine|ours|yours|your)\b/.test(context) ||
      reply && (!continued.test(reply) || /\b(?:my|our|someone|somebody)\b|'s\b/.test(reply))) return null;
  const phrase=/^(own )?((?:[\p{L}-]+ ){0,2}?[\p{L}-]+) (to|at|from|in|into) (?:the )?((?:[\p{L}-]+ ){0,2}[\p{L}-]+)(?:'s ((?:[\p{L}\p{N}-]+ )?[\p{L}-]+))?$/u.exec(lead.slice(action[0].length));
  if (!phrase) return null;
  const [,own,object,direction,venue,event]=phrase;
  const [,actor,trip,owner]=action,head=object.split(" ").at(-1)!;
  // With explicit ownership on both sides a carrier can be named
  // without its use. A word ending in -ing alone (e.g. wedding dress)
  // cannot justify dropping a qualifier.
  const shorter=own && /^(?:(?:hiking|camping|climbing|trekking) (?:backpack|rucksack)|shopping (?:basket|bag|cart|trolley))$/.test(object);
  const name="(?:(?:own )?"+object+(shorter ? "|own "+head : "")+")";
  // Match the entire event and keep the speaker as the actor. Neither
  // a plan to bring the item nor someone else's action establishes it.
  const place="(?:the )?"+venue+venueEvent(venue,event);
  const front=new RegExp("^(?:at|in|during) "+place+",? ","u");
  const end=new RegExp(" (?:at|in|during|"+(direction==="from"?"from":"to|into")+") "+place+"$","u");
  const stated=new RegExp("^"+actor+" (.+) "+owner+" "+name+"$","u");
  return {terms:head.split("-"),trip,report(lines:readonly string[]) {
    const [scene,after,extra]=lines;
    if (!scene || extra || after && (!itemResult.test(after) ||
        /\b(?:another|other|instead of (?:my|our)|his|her|their|never|mistaken|joking)\b|'s\b/.test(after) ||
        eventWords(after).has(eventWord(head)))) return;
    const opening=front.exec(scene),closing=end.exec(scene);
    if (!!opening===!!closing) return;
    const verb=stated.exec(opening ? scene.slice(opening[0].length) : scene.slice(0,closing!.index))?.[1];
    if (!verb) return;
    const denied=/^(?:never|did not|didn't) (.+)$/.exec(verb);
    if (denied) return {denied:true,verb:denied[1]};
    // Repeating the trip alone cannot tell us what happened to the item.
    if (handling.test(verb) || after && tripAction.test(verb)) return {denied:false,verb};
  }};
}

export function askedOwner(ask:string,names:Set<string>) {
  const requested=possessions(ask).filter(p=>p.words.length<=3);
  const object=/^whose ([\p{L}]{3,}) did /u.exec(ask)?.[1];
  if (!requested.length && !object) return;
  // An explicitly owned detail can be stated as an action. Require the
  // same actor in that account. A different person's action cannot supply it.
  const detail=/\b(?:about|over|on|of|from|by) (my|our|his|her|their) ([\p{L}]{3,})(?= (?:at|on|in|before|after|during|near|when|by|with)\b)/u.exec(ask);
  const actors=new Set(detail ? [pronouns[detail[1]]] : []);
  if (detail && names.size===1 && !/^(?:my|our)$/.test(detail[1])) actors.add([...names][0]);
  const compatible=(owner:string,other:string)=>{
    if (owner===other) return true;
    const speaker=/^(?:my|our)$/;
    if (speaker.test(owner) || speaker.test(other)) return speaker.test(owner) && speaker.test(other);
    return owner.endsWith("'s") ? !other.endsWith("'s") && names.size<2
      : other.endsWith("'s") && (!names.size || names.has(other.slice(0,-2)));
  };
  return (line:string,terms:ReadonlySet<string>)=>{
    if (object && !terms.has(eventWord(object))) return false;
    const told=possessions(line);
    if (detail) {
      const word=eventWord(detail[2]);
      if (!told.some(p=>p.words.includes(word) && compatible(detail[1],p.owner))) {
        const actions=line.matchAll(/(?:^| )(?=([\p{L}]+) (?:(?:had|has|just) )?([\p{L}]+)\b)/gu);
        if (![...actions].some(m=>actors.has(m[1]) && rootWord(m[2])===rootWord(detail[2]))) return false;
      }
    }
    return requested.every(({owner,words})=>{
      const matching=told.filter(p=>p.words.includes(words.at(-1)!));
      return !matching.length || matching.some(p=>compatible(owner,p.owner));
    });
  };
}

// Only compare statements about the same verb. A question naming the
// actor cannot be answered just because they witnessed someone else act.
const pastVerb:Record<string,string>={woke:"wake",hid:"hide",hidden:"hide",left:"leave",broke:"break",sent:"send",hung:"hang",rang:"ring",
  made:"make",sold:"sell",brought:"bring",gave:"give",led:"lead",wore:"wear",tore:"tear",won:"win",lost:"lose",chose:"choose"};
export const verbRoot=(word:string)=>rootWord(Object.hasOwn(pastVerb,word)?pastVerb[word]:word).replace(/^([a-z]{3,}[^aeiou])e$/,"$1");
const relationship="(?:aunt|cousin|parents?|neighbou?r|wife|husband|roommate|partner|brother|sister|mother|father|dad|mum|mom|teacher|instructor|boss|manager|friend)";
const relationName=new RegExp("^"+relationship+"$");
const weekday=/^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/;
const personMarker=(prep:string,name:string)=>new RegExp("\\b"+prep+" (?:(?:my|our) (?:[\\p{L}-]+ )?|"+relationship+" )?"+name+"(?![\\p{L}\\p{M}'])","u");
function attributedAction(ask:string,names:Set<string>) {
  const verb=/\bdid (?:(my|our|the) (?:[\p{L}\p{M}]+ )?)?([\p{L}\p{M}]+) (?:(?:finally|just|first|last|really|actually|ever|once) )?([\p{L}\p{M}]+)(?: |$)/u.exec(ask);
  if (!verb || /^(?:and|or|not|do|have|say|ask|think|feel|know|manage|want|need|decide|find|get|go|use|end|plan|try|come)$/.test(verb[3])) return;
  const actor=verb[2],self=/^(?:i|we)$/.test(actor),action=verbRoot(verb[3]);
  if (!self && !names.has(actor)) return;
  const target=self && /\bdid (?:i|we) (?:teach|show|give|lend|loan|sell|hand|send|bring|owe) (?:to )?([\p{L}\p{M}]+)\b/u.exec(ask)?.[1];
  const receiver=target && names.has(target) ? target : undefined;
  const object=soughtObject(self ? ask : ask.replace(verb[0],"did i "+verb[3]+" "));
  const negative=/\b(?:(?:didn't|did not)(?: manage to| actually| ever| really)?|never(?: did| even| got (?:around|round) to)?|couldn't|could not|wouldn't|would not|instead of|failed to|tried to)$/;
  return (line:string,original:string)=>{
    const words=line.match(/[\p{L}\p{M}'-]+/gu)??[];
    const actions=words.flatMap((word,i)=>{
      if (i<1 || verbRoot(word)!==action) return [];
      const denied=negative.exec(words.slice(Math.max(0,i-6),i).join(" "));
      let j=i-1-(denied ? denied[0].split(" ").length : 0);
      if (/^(?:had|did|just|also|finally|once|first|really|actually)$/.test(words[j])) j--;
      return [{i,j,subject:words[j],denied:!!denied}];
    });
    if (!actions.length) return true;
    const actors=new Set(["i","we",...names,...[...original.matchAll(/(?:^| )(\p{Lu}[\p{L}\p{M}]+)(?![\p{L}\p{M}'])/gu)].map(m=>m[1].toLowerCase())]);
    const belongs=({j,subject}:typeof actions[number])=>{
      if (self) return /^(?:i|we|me|us)$/.test(subject) ||
        actor==="we" && /^(?:help(?:ed|ing)?|join(?:ed|ing)?|and|with|alongside)$/.test(words[j-1]);
      if (subject===actor || words[j-1]==="and" && words[j-2]===actor) return true;
      if (!/^(?:she|he|they|we)$/.test(subject)) return false;
      // An intervening name makes an otherwise useful pronoun ambiguous.
      const earlier=words.slice(0,j),last=Math.max(earlier.lastIndexOf(actor),earlier.lastIndexOf(actor+"'s"));
      if (last<0) return false;
      for (let k=last+1;k<j;k++) {
        const w=words[k];
        if (weekday.test(w) || words[k-1]==="for" && /^(?:intended|meant|destined)$/.test(words[k-2])) continue;
        if (relationName.test(w)) return false;
        if (!actors.has(w) || /^(?:i|we)$/.test(w)) continue;
        // A venue may have several capitalized words, including
        // places already named by the speaker in the question.
        let start=k;
        while (start>last+1 && actors.has(words[start-1])) start--;
        if (words[start-1]==="the") start--;
        if (!/^(?:in|at|inside|outside|behind|under|beneath|above)$/.test(words[start-1])) return false;
      }
      return true;
    };
    const attempts=actions.filter(m=>m.denied);
    const affirmed=actions.filter(m=>!m.denied && belongs(m));
    // An explicit passive agent wins over a bystander. Restrict this
    // test to people, since “by the wall” can just be the location.
    if (!affirmed.length && actions.some(m=>/^(?:was|were|been)$/.test(m.subject))) {
      const agents=words.filter((w,i)=>words[i-1]==="by" && (actors.has(w) || /^(?:me|us)$/.test(w)));
      if (agents.length && !agents.some(w=>self ? /^(?:me|us)$/.test(w) : w===actor)) return false;
    }
    if (receiver) {
      const assigned=affirmed.map(({i})=>words.slice(i+1,i+4));
      // Either a direct recipient or a named handoff can identify the
      // target. A different recipient and a bystander cannot.
      if (!assigned.some(([first,and,other])=>first===receiver || and==="and" && other===receiver) &&
          !(" "+line+" ").includes(" to "+receiver+" ") &&
          assigned.some(([first,second])=>actors.has(first) || /^(?:my|our)$/.test(first) && relationName.test(second))) return false;
    }
    if (attempts.length) {
      // A failure can precede a success or concern another person.
      // Require the successful action to refer to this same object.
      return !!object && affirmed.some(({i,j,subject})=>{
        if (/^(?:she|he|they)$/.test(subject)) return false;
        const start=i+1+(/^(?:the|a|an|my|our)$/.test(words[i+1]) ? 1 : 0);
        const explicit=nounWords(words.slice(start,start+4).join(" ")).includes(object);
        return attempts.every(m=>{
          if (m.i>i) return explicit && (actors.has(m.subject) && !belongs(m) || words[m.j-1]==="after");
          if (explicit) return true;
          if (!/^(?:it|them)$/.test(words[i+1])) return false;
          const reference=words.slice(m.i+1,j),head=reference.findIndex(w=>eventWord(w)===object);
          if (head<0) return false;
          const rest=reference.slice(head+1).join(" ");
          return /^(?:(?:in|on|at|by|under|inside) (?:the |my |our )?[\p{L}-]+ ?)?(?:later|but|then|afterwards)?$/u.test(rest);
        });
      });
    }
    if (affirmed.length) return true;
    return !actions.some(({subject,j})=>actors.has(subject) || /^(?:he|she|they)$/.test(subject) ||
      /^(?:my|our)$/.test(words[j-1]) && relationName.test(subject));
  };
}

function nounWords(s:string) {
  const words=[];
  for (const w of s.split(" ",4)) {
    if (possessionBoundary.test(w) || /^(?:where|during|near|around|behind|inside|above|below|under|beside|then|again|now|yesterday|last)$/.test(w) ||
        !/^[\p{L}-]+$/u.test(w)) break;
    words.push(eventWord(w));
  }
  return words;
}

// An endpoint can identify the wrong leg of a journey. Bind it to
// motion, so a letter from the museum is not a trip from the museum.
const trip=/\b(?:journey|way|ride|drive|drove|driving|train|bus|ferry|flight|walk(?:ed|ing)?|trip|travel(?:l?(?:ed|ing))?|go|going|went|come|came|coming|rode|head(?:ed|ing)?|crossing|run|ran|running|cycl(?:ed?|ing)|hik(?:ed?|ing)|climb(?:ing|ed)?)(?: (?:back|home|out))?$/;
const carrying=/\b(?:took|take|taking|bring|brought|bringing|carry|carried|carrying)(?: (?!and |but |to |from |of |on |in |with )[\p{L}'-]+){0,5}$/u;
const endpoint=/\b(?:(up|down) )?(from|out of|to|into|towards?|up|down) (?:(?:see|visit) )?(?:the |my |our |that |a |an )?/g;
const assembly=/\b(get|got|take|took|put|taking|putting|pull|pulled) (?:[\p{L}'-]+ ){0,5}?([\p{L}-]+) (?:back )?(apart|together)\b/gu;
function directions(s:string) {
  const out:{side:string;key:string}[]=[];
  let next=-1;
  for (const m of s.matchAll(endpoint)) {
    const before=s.slice(Math.max(0,m.index-90),m.index).trimEnd();
    if (m.index!==next && !m[1] && !trip.test(before) && !carrying.test(before)) continue;
    const start=m.index+m[0].length,place=s.slice(start);
    const owner=/^([\p{L}\p{M}-]+)'s\b/u.exec(place)?.[1];
    const words=owner ? [eventWord(owner)] : nounWords(place);
    const key=words.join(" ");
    if (!key || /^(?:you|me|us|him|her|them|here|there)\b/.test(key)) continue;
    // The destination may precede the origin ("to York from Leeds").
    next=start+place.split(" ",words.length).join(" ").length+1;
    const prep=m[2];
    if (m[1]) out.push({side:m[1],key});
    const side=prep==="up" || prep==="down" ? prep : prep==="from" || prep==="out of" ? "origin" : "destination";
    out.push({side,key});
  }
  // Bind assembly and disassembly to their object. For example, the
  // people carrying a table together may still be taking it apart.
  for (const [,verb,item,side] of s.matchAll(assembly)) {
    if (/^(?:take|took|taking|pull|pulled)$/.test(verb) && side!=="apart") continue;
    out.push({side,key:eventWord(item)});
  }
  for (const m of s.matchAll(/\b((?:disassembl|assembl|dismantl)(?:ed?|ing)|put(?:ting)? (?:back )?together|(?:take|took|taking) apart) (?:the|a|an|my|our) /g)) {
    const key=nounWords(s.slice(m.index+m[0].length)).at(-1);
    if (key) out.push({side:/^(?:assembl|put)/.test(m[1])?"together":"apart",key});
  }
  return out;
}

// Neither a return journey nor a misplaced object can answer a
// directional request. Resolve two endpoints as phrases, so two
// places sharing a word (the north gate, the north tower) stay distinct.
const positions=[
  ["origin","destination"],["up","down"],["apart","together"],
  ["before","after"],["into","out of"],["inside","outside"],["behind","in front of","under","on top of"],
];
function movement(ask:string) {
  const route=/\b(from|to) (?:my|our|the) ((?:[\p{L}\p{M}-]+ ){0,2}[\p{L}\p{M}-]+) (to|from) (?:my|our|the) /u.exec(ask);
  const legs=route && route[1]!==route[3] ? [route[1],route[3]].map((side,i)=>{
    const words=i ? nounWords(ask.slice(route.index+route[0].length)) : nounWords(route[2]);
    return {side,words};
  }) : [];
  const relative=/\b(into|out of|inside|outside|above|below|behind|in front of|underneath|under|beneath|on top of) (?:the |my |our |that )?([\p{L}\p{M}]+)(?![\p{L}\p{M}])/gu;
  const time=/\b(before|after) (?:(?:the|my|our|that|we|i|he|she|they) )?([\p{L}\p{N}]+)\b/gu;
  const locate=(s:string)=>[
    ...directions(s),
    ...[...s.matchAll(relative)].filter(m=>!/^(?:it|them|me|him|her|us|you|there|that|this|our|the)$/.test(m[2]))
      // A lockout reports lack of access. It supplies no direction
      // of travel and does not cancel a separate report of an exit.
      .filter(m=>m[1]!=="out of" || !/\bi (?:locked myself|was locked|got locked) $/.test(s.slice(0,m.index)))
      .map(m=>({side:/^(?:beneath|underneath|below)$/.test(m[1])?"under":m[1]==="above"?"on top of":m[1],key:m[2]})),
    ...[...s.matchAll(time)].map(m=>({side:m[1],key:verbRoot(m[2])})),
  ];
  const requested=locate(ask);
  if (!legs.length && !requested.length) return;
  return (line:string,terms:ReadonlySet<string>)=>{
    if (legs.length) {
      const stated=[...line.matchAll(/\b(from|to) (?:my|our|the) /g)].map(m=>({side:m[1],words:nounWords(line.slice(m.index+m[0].length))}));
      for(const {side,words} of legs) {
        if (!words.length) continue;
        const target=words[words.length-1],singular=target.replace(/(s|sh|ch|x|z)e$/,"$1");
        if (!terms.has(target) && !terms.has(singular)) return false;
        const exact=stated.filter(part=>words.every(w=>part.words.includes(w) || w===target && part.words.includes(singular)));
        if (exact.length && !exact.some(part=>part.side===side)) return false;
      }
    }
    if (!requested.length) return true;
    const stated=locate(line);
    for (const {side,key} of requested) {
      const group=positions.find(g=>g.includes(side));
      if (!group) continue;
      const matches=stated.filter(part=>part.key===key && group.includes(part.side));
      if (matches.length && !matches.some(part=>part.side===side)) return false;
    }
    return true;
  };
}

// Compare a descriptor with the same noun. “I left it in the right
// drawer” should not qualify as a memory of the left drawer.
const traits=/\b(?:a|an|the|our|my|his|her|their|this|that|[\p{L}]+'s) (left|right|upstairs|downstairs|front|back|smaller|larger|bigger|lower|upper|old|new|east|west|north|south) (?:of (?:my|our|the) (?:two |three )?)?/gu;
const opposites:Record<string,string>={left:"right",right:"left",upstairs:"downstairs",downstairs:"upstairs",
  front:"back",back:"front",smaller:"larger",larger:"smaller",lower:"upper",upper:"lower",
  old:"new",new:"old",east:"west",west:"east",north:"south",south:"north"};
function descriptions(s:string) {
  return [...s.matchAll(traits)].flatMap(m=>{
    const words=nounWords(s.slice(m.index+m[0].length));
    return words.length ? [{trait:m[1]==="bigger"?"larger":m[1],words}] : [];
  });
}

// The other person's possession can be a good textual match. Require
// that the requested owner or attribute can belong to this object.
function compatibleObject(ask:string,names:Set<string>) {
  const colors:string[]=ask.match(qualifiers)??[];
  const colored=[...ask.matchAll(/\b(?:the|my|our|his|her|their) (?:(?:dark|light|deep|bright|pale) )?([\p{L}]+) ([\p{L}]+)\b/gu)]
    .filter(m=>colors.includes(m[1]));
  // A second shade can describe the work itself. The color of the
  // item alone cannot identify the job done "in red".
  const finish=/\bin (?:(?:dark|light|deep|bright|pale) )?([\p{L}]+)$/u.exec(ask)?.[1];
  const shades=colors.filter(w=>!/^(?:spring|summer|winter|autumn)$/.test(w));
  const secondShade=finish && shades.includes(finish) &&
    colored.some(m=>shades.includes(m[1]) && eventWord(m[1])!==eventWord(finish));
  const requested=descriptions(ask);
  const display=/\b(?:made|makes) ((?:my|our) (?:[\p{L}-]+ ){0,2}[\p{L}-]+) (?:special|different|unusual|unique|unlike)\b/u.exec(ask)?.[1];
  const owner=(display || soughtObject(ask)) ? askedOwner(display??ask,names) : undefined;
  const gift=/\b(for|to|from) (?:(?:my|our) )?([\p{L}\p{M}]+)(?![\p{L}\p{M}'])/gu;
  const recipient=[...ask.matchAll(gift)].filter(m=>{
    if (names.has(m[2])) return true;
    // Keep the reverse account for requestedExchange to detect a
    // disputed direction, even when the intended and actual reader differ.
    if (/\b(?:meant|intended|destined|supposed to go) $/.test(ask.slice(0,m.index))) return false;
    return m[1]!=="from" && (m[0].includes(" my ") || m[0].includes(" our "));
  });
  if (!requested.length && !owner && !recipient.length && !colored.length) return;
  return (line:string,words:ReadonlySet<string>)=>{
    const has=(w:string)=>words.has(eventWord(w));
    if (requested.length) {
      const found=descriptions(line);
      for (const {trait,words} of requested) {
        const same=found.filter(p=>p.words.includes(words[words.length-1]) || p.words[0]==="one" || words[0]==="one");
        if (trait==="upper" && /\bup top\b/.test(line)) continue;
        if (!same.some(p=>p.trait===trait) && same.some(p=>p.trait===opposites[trait])) return false;
      }
    }
    if (owner && !owner(line,words)) return false;
    if (secondShade && !shades.every(has)) return false;
    for (const [,shade,item] of colored) {
      if (has(shade) && !has(item) && /\bwhere (?:on earth )?(?:is|was|were|are|have|had)\b/.test(ask) &&
          !/^(?:of|or|and|one|something|thing)$/.test(item)) return false;
      if (!has(shade) && has(item) && (line.match(qualifiers)??[]).some(w=>!colors.includes(w))) return false;
    }
    for (const [,prep,person] of recipient) {
      const marker=personMarker(prep,person);
      if (marker.test(line) || (" "+line+" ").includes(" "+person+"'s ")) continue;
      if (new RegExp("\\b"+prep+" (?:my|our|her|his|their) (?:[\\p{L}-]+ ){0,2}"+relationship+"\\b","u").test(line)) return false;
    }
    return true;
  };
}

// Check direct contradictions before ranking a personal account. A mention
// of a name in another clause need not make that person the actor or
// recipient. A journey in the opposite direction is a different event.
export function eventAgreement(ask:string,names:Set<string>,role=roles(ask)) {
  const field=attributedField(ask,names),naming=namesRole(ask);
  // Ms Roy and Dr Kim in the same account do not establish Ms Kim.
  const titled=[...ask.matchAll(/\b(mr|mrs|ms|mx|dr|prof) ([\p{L}\p{M}]+)(?![\p{L}\p{M}])/gu)]
    .filter(m=>names.has(m[1]) && names.has(m[2]))
    .map(m=>new RegExp("(?:^| )"+m[0]+"(?![\\p{L}\\p{M}-])","u"));
  const introduced=naming && introducedInEvent(ask);
  const action=titled.length ? ask.replace(/\bdid (?:mr|mrs|ms|mx|dr|prof) /,"did ") : ask;
  const acts=attributedAction(action,names),where=movement(ask),object=compatibleObject(ask,names);
  const interaction=requestedInteraction(ask,()=>names);
  const participants=[...ask.matchAll(/\b(for|with|to|from) ([\p{L}\p{M}]+)(?![\p{L}\p{M}'])/gu)].filter(m=>names.has(m[2]));
  const mode=/\b(?:on|in|during) (?:the|my|our) ([\p{L}-]+) between (?:my|our|the)\b/u.exec(ask)?.[1];
  const reference=mode && !/^(?:trip|journey|ride|way|run|walk|drive|flight|path|stretch|road)$/.test(mode) ? eventWord(mode) : "";
  const numbers=ask.match(/\b\d+(?:st|nd|rd|th)?\b/g)??[];
  return (line:string,terms:ReadonlySet<string>,original:string)=>{
    if (titled.some(name=>!name.test(line))) return false;
    if (interaction && !interaction(original)) return false;
    if (field && !field.account(line,original) || naming && !naming.test(line) && !introduced?.(original)) return false;
    if (acts && !acts(line,original) || where && !where(line,terms) || object && !object(line,terms)) return false;
    for (const [,prep,name] of participants) {
      if (personMarker(prep,name).test(line)) continue;
      const people=[...original.matchAll(/\b(for|with|to|from) (\p{Lu}[\p{L}\p{M}]+)(?![\p{L}\p{M}'])/gu)];
      if (people.some(m=>m[1]===prep && m[2].toLowerCase()!==name &&
          (" "+line+" ").includes(" "+prep+" "+m[2].toLowerCase()+" "))) return false;
    }
    if (numbers.some(n=>!terms.has(eventWord(n))) || reference && !terms.has(reference)) return false;
    if (role.size) {
      const evidence=roles(line);
      for (const direction of role) {
        const inverse=direction.endsWith("-out") ? direction.slice(0,-3)+"in" : direction.slice(0,-2)+"out";
        if (evidence.has(inverse) && !evidence.has(direction)) return false;
      }
    }
    return true;
  };
}

export function eventBinding(ask:string, names:Set<string>, relativeActor?:string, prior="") {
  const role=roles(ask);
  const object=soughtObject(ask);
  // "Did the station manager ever ...?" asks about a specific actor.
  // An account of the station or the outcome alone cannot establish
  // that involvement. Keep the complete role, including its qualifier.
  const actor=/^(?:did|does|has|had|was|will|could) (?:the|our|my) ((?:[\p{L}-]+ ){0,3}?[\p{L}-]+) (?:ever|actually|really|finally|eventually|already|still)\b/u.exec(ask)?.[1];
  const who=actor && actor!==relativeActor && !/\b(?:i|you|they|we|it|he|she|that|who|of|in|at)\b/.test(actor)
    ? new RegExp("(?:^|[^\\p{L}])"+actor+"(?![\\p{L}])","u") : undefined;
  // A mention of work or of someone's signature in the same place
  // cannot stand in for what the speaker did or called themselves.
  const needsName=/^(?:which|what) (?:name|alias|nickname|pseudonym) (?:did|was|were|have) (?:i|we)\b/.test(ask);
  const duty=/^what(?:'s| (?:is|was)) (?:my|our) (?:[\p{L}-]+ ){0,2}(?:job|role|task|duty|responsibility) (?:at|in|on|with)\b/u.test(ask);
  const returning=/\bdid (?:[\p{L}'-]+ ){1,4}(?:come|go) (?:straight )?back (?:in |out )?to\b/u.test(ask);
  const events=scenes(ask,names.size?"named":"plain");
  if (!events.length && prior) events.push(...scenes(prior,"prior"));
  const inside=/\b(?:inside|within) (?:[\p{L}-]+'s|the|my|our|that) ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u.exec(ask)?.[1]?.split(" ").at(-1);
  const specific=questionAboutEvent.test(ask) || role.size>0;
  const qualifiersAsked=specific ? (ask.match(qualifiers)??[]) : [];
  // A final calendar phrase is checked by incidentTime. A weekday can
  // establish a day of the week, never a place named in the question.
  const places=specific ? [...ask.matchAll(atPlace)]
    .filter(m=>!/^(?:at|during) the (?:weekend|weekday)$/.test(m[0]) || m.index+m[0].length!==ask.length)
    .map(m=>m[1]).filter(w=>!broad.has(w)) : [];
  const order=ordinal.exec(ask)?.[0];
  const fits=eventAgreement(ask,names,role);
  const move=/\b(?:moved?|moving) (out of|into)\b/.exec(ask)?.[1];
  const speakerOwns=/\b(?:my|our) (?!\w+'s )/.test(ask);
  return (line:string,original=line)=>{
    if (who && !who.test(line)) return false;
    const exact=new Set(line.match(/[\p{L}\p{N}\p{M}]+/gu));
    const terms=eventWords(line);
    if (!fits(line,terms,original)) return false;
    if (needsName && !/\b(?:(?:my|our) (?:[\p{L}-]+ ){0,2}(?:alias|name|nickname|pseudonym)|(?:i|we) (?:called|named|went by|used the name|(?:was|were) known as|signed (?:[\p{L}-]+ ){0,4}as))\b/u.test(line)) return false;
    if (duty && !/\b(?:(?:our|my) (?:[\p{L}-]+ ){0,2}(?:job|role|task|part|duty|duties|responsib\w*)|(?:i|we)(?:'m|'re| (?:were|was|am|are)) (?:responsible|in charge)|(?:i|we) work(?:ed)? as)\b/u.test(line)) return false;
    // In this position "meeting" is an event. Letting it reduce to
    // "met" would match every encounter with this person.
    if (events.length && !events.some(event=>event.every(w=>w.endsWith("ing")
        ? exact.has(w)||exact.has(w+"s") : terms.has(eventWord(w))))) return false;
    if (returning && !/\b(?:(?:came|went) (?:straight )?back|returned)\b/.test(line)) return false;
    if (object && !terms.has(object) || inside && !terms.has(eventWord(inside))) return false;
    if ([...names].some(name=>!exact.has(name) && !(/^(?:dad|mum|mom|grandma|grandpa)$/.test(name) && terms.has(eventWord(name)))) ||
        qualifiersAsked.some(w=>!terms.has(eventWord(w)))) return false;
    if (move && /\b(?:moved?|moving) (out of|into)\b/.exec(line)?.[1]!==move) return false;
    if (specific && order && !terms.has(eventWord(order))) return false;
    if (places.some(w=>!terms.has(eventWord(w)))) return false;
    // Don't transfer a property from the narrator to the other person in
    // the story. Preserve explicit ownership through a connected pronoun.
    const relative=!speakerOwns && /\bmy ([\p{L}]+)'s /u.exec(ask)?.[1];
    if (relative && !/\b(?:his|her|their) /.test(line) && !line.includes("my "+relative+"'s ") &&
        !new RegExp(`\\bborrowed [^,]{1,60} from my ${relative}\\b`,"u").test(line)) return false;
    return true;
  };
}

// Use only when a direct question specifies the direction of an exchange.
// Meeting the person and mentioning the object cannot resolve a reversal.
const classify=(requested:boolean,opposite:boolean)=>opposite ? "opposite" : requested ? "requested" : "unknown";
const itemBoundary=/\b(?:but|and|before|after|while|until|when|if|not|never|then|with|beside|from|about|near|for|to|into|onto|in|on|at)\b/;
const giftVerb="(?:made|bought|sent|gave|offered|brought|wrote|prepared|cooked|built)";
const giftQuestion=new RegExp("\\b([\\p{L}]+) (?:that )?(i|we|he|she|they) "+giftVerb+" (?:to |for )?(me|us|him|her|them)$","u");

function mentionsItem(lines:string[],pattern:RegExp,item:string,whole=false) {
  return lines.some(line=>{
    const phrase=pattern.exec(line)?.[1];
    if (!phrase || whole && itemBoundary.test(phrase)) return false;
    const words=phrase.split(itemBoundary,1)[0].trim().split(" ");
    // An item modifying another noun can name a different object.
    const head=words.findIndex(w=>eventWord(w)===item);
    if (head<0) return false;
    const tail=words.slice(head+1).join(" ");
    return !tail || /^(?:(?:i|we|they|she|he|it|that|which)(?:'d|'ve|'s)? |[\p{L}]+ed (?:like|by|as|using) )/u.test(tail);
  });
}

export function requestedExchange(ask:string,names:Set<string>,relations:string[]) {
  // The intended recipient can differ from the person who received it.
  if (relations.length>1 && /\b(?:meant|intended|destined|supposed to go)\b/.test(ask)) {
    const purpose=[...ask.matchAll(/\b(?:(?:meant|intended|destined) for|supposed to go to) (?:my|our) ([\p{L}]+)(?=$|,| (?:in|on|from|at|with|before|after)\b)/gu)].map(m=>m[1]).filter(w=>relations.includes(w));
    if (purpose.length===1) {
      const people=relations.map(eventWord), intended=eventWord(purpose[0]);
      const recipient=/\b(?:meant|intended|destined) for (?:(?:the|my|our) )?([\p{L}]+)\b(?!'s\b)/gu;
      return (lines:string[])=>{
        const recipients=lines.flatMap(line=>[...line.matchAll(recipient)].map(m=>eventWord(m[1])));
        return classify(recipients.includes(intended),recipients.some(w=>w!==intended && people.includes(w)));
      };
    }
  }
  const loan=/\b(?:the|that|these|those) (?:[\p{L}-]+ ){0,3}([\p{L}-]+) (?:that )?(?:i|we) borrowed\b/u.exec(ask)?.[1];
  if (loan) {
    const item=eventWord(loan);
    const owned=/\b(?:my|our) own ((?:[\p{L}'-]+ ){0,3}[\p{L}-]+)/u;
    const borrowed=/\b(?:(?:i|we) (?:had |once )?borrowed|(?:lent|loaned) (?:me|us)) ((?:[\p{L}'-]+ ){0,6}[\p{L}-]+)/u;
    return (lines:string[])=>classify(mentionsItem(lines,borrowed,item),mentionsItem(lines,owned,item));
  }
  if (names.size!==1) return;
  const [name]=names;
  // "I taught B how ... my instructor taught me" says nothing about
  // what B taught the speaker. Bind both ends of the lesson.
  if ((" "+ask+" ").includes(" did "+name+" teach me ")) {
    const taught=new RegExp("\\b"+name+" (?:(?:had|has|was) )?(?:(?:taught|teaching) me|(?:showed|showing) me how)\\b");
    const reverse=new RegExp("\\b(?:i|we) (?:(?:had|have|was|were) )?(?:(?:showed|showing) "+name+" how|(?:taught|teaching) "+name+")\\b");
    return (lines:string[])=>classify(lines.some(line=>taught.test(line)),lines.some(line=>reverse.test(line)));
  }
  const transfer=giftQuestion.exec(ask);
  if (!transfer) return;
  const [,item,actor,recipient]=transfer;
  const outward=/^(?:i|we)$/.test(actor);
  if (outward===/^(?:me|us)$/.test(recipient)) return;
  const object=eventWord(item);
  const gift=" (?:(?:had|have|just|also|once) )?(?:did|"+giftVerb+"|(?:tried|started|finished) making) ";
  // "I gave her a book" and "I bought a book for her" both identify
  // the recipient. Neither proves delivery or the other person's reaction.
  const given=(from:string,to:string)=>{
    const direct=new RegExp("\\b"+from+gift+to+" ((?:[\\p{L}'-]+ ){0,4}[\\p{L}-]+)","u");
    const indirect=new RegExp("\\b"+from+gift+"((?:[\\p{L}'-]+ ){1,7})(?:to|for) "+to+"(?![\\p{L}\\p{M}'-])","u");
    return (lines:string[])=>mentionsItem(lines,direct,object) || mentionsItem(lines,indirect,object,true);
  };
  const toThem=given("(?:i|we)","(?:(?:my|our) [\\p{L}]+ )?"+name);
  const toUs=given(name,"(?:me|us)");
  return (lines:string[])=>outward ? classify(toThem(lines),toUs(lines)) : classify(toUs(lines),toThem(lines));
}
