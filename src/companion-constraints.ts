import { plainObject, timeShift, words as speechWords, type Check } from "./companion-event-actions.ts";
import { contrastEvidence } from "./companion-incident-contrast.ts";
import { categoryItem } from "./companion-event-purchase.ts";
import { keySet, renovationWord } from "./companion-transfer-detail.ts";
import { eventDetailQuestion } from "./companion-event-detail.ts";
import { incompleteRepair } from "./companion-remedy.ts";
import { queryTerms } from "./memory-index.ts";
import { eventWord, eventWords, relation, verbRoot } from "./companion-bindings.ts";
import { incidentQualifiers, rootWord } from "./companion-links.ts";
import { completed, completedAction } from "./companion-questions.ts";

// "I bought wool before cotton" names two items in an order.
// Dropping the reverse order must not promote a story mentioning
// only one of the two, even when it shares the same setting.
function itemOrder(ask:string) {
  const stated=/\b(i|we) (?:had |just )?([\p{L}-]+) (?:(?:an?|the|my|our) )?([\p{L}-]{3,})(?: first)?,? (before|after|(?:and )?then) (?:(?:an?|the|my|our) )?([\p{L}-]{3,})\b/gu;
  const pair=[...ask.matchAll(stated)].find(m=>m.index+m[0].length===ask.length);
  if (!pair || !completedAction(pair[2])) return;
  // In "what I gave a friend after the concert" the direct object
  // is the missing answer. The friend and concert are not two items.
  if (/^(?:what|who|which [\p{L}-]+) $/u.test(ask.slice(0,pair.index))) return;
  const [,actor,verb,x,order,y]=pair;
  const first=eventWord(x),second=eventWord(y);
  if (first===second) return;
  return (line:string)=>[...line.matchAll(stated)].some(([,who,action,a,when,b])=>{
    if (who!==actor || eventWord(verb)!==eventWord(action)) return false;
    const same=(when==="after")===(order==="after");
    return eventWord(a)===(same?first:second) && eventWord(b)===(same?second:first);
  });
}

const cardinal="one two three four five six seven eight nine ten".split(" ");
const ordinal="first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
const numberOf=(value:string)=>/^(?:[1-9]|10)$/.test(value) ? Number(value)-1 : cardinal.indexOf(value);
// "Round three" can conflict with "the second round". Ignore a
// number on another object, including a count earlier in the sentence.
function numberedStage(ask:string) {
  const rank=/\b(?:on|in|during|at|from|before|after) (lap|round|game|set|heat|match|stage|leg|period|inning|day|week|chapter|act|episode|session|lesson) ([\p{L}\p{N}]+)\b/gu;
  const stage=[...ask.matchAll(rank)].find(m=>numberOf(m[2])>=0);
  if (!stage) return;
  const wanted=numberOf(stage[2]);
  return (line:string)=>{
    const words=line.match(/[\p{L}\p{N}-]+/gu)??[];
    const reported=words.flatMap((w,i)=>{
      if (w!==stage[1]) return [];
      const previous=words[i-1];
      const order=/^\d+(?:st|nd|rd|th)$/.test(previous) ? parseInt(previous,10)-1 : ordinal.indexOf(previous);
      // "I finished my first lap two minutes late" is lap one.
      return order>=0 ? [order] : [numberOf(words[i+1])];
    });
    if (reported.length) return reported.includes(wanted);
    // A repeated activity can be phrased as "the second time round".
    return words.some((w,i)=>w===ordinal[wanted] && /^(?:time|one|attempt|try|pass)$/.test(words[i+1]));
  };
}

// A question about the consequences of winning or losing needs
// the result for this actor and contest. Attendance alone cannot
// settle it. A direct question about how it happened may instead
// be answered by the deciding play.
function contestResult(ask:string) {
  const request=/\b(?:did|was|were) (i|we) .{1,80}\b(?:after|for|by) (winning|losing) ((?:the|my|our) .+)$/.exec(ask);
  const direct=!request && /\bdid (i|we) (win|lose) ((?:the|my|our) .+)$/.exec(ask);
  const result=request || direct;
  if (!result) return;
  const item=result[3].matchAll(nominal).next().value?.[2];
  if (!item) return;
  const head=item.split(" ").at(-1)!;
  // Losing a possession need not involve a contest.
  if (!/^(?:game|match|round|set|relay|race|heat|point|contest|competition|tournament|championship|quiz|tie-?break(?:er)?|(?:semi-?)?final|bet|raffle)$/.test(head)) return;
  const actor="\\b"+result[1]+" (?:(?:had|just|finally|[\\p{L}]+ the [\\p{L}]+ and) )?";
  const object=" (?:the|my|our) (?:"+item+"|"+head+")\\b";
  const win=result[2].startsWith("win");
  const contrary=new RegExp(actor+(win?"lost":"won")+object,"u");
  const required=request && new RegExp(actor+(win?"won":"lost")+object,"u");
  return (line:string)=>!contrary.test(line) && (!required || required.test(line));
}

// Neither lexical similarity nor a strong reader score can resolve
// these conflicts. The same evidence is required on both paths.
export function consistentIncident(ask:string) {
  // Only a request for a detail presupposes the event. A loss can
  // answer "Did I win?" and comparisons can use different accounts.
  const detail=/^(?:what|which|whose|who|where|how|when|why)\b/.test(ask) && !multipart.test(ask);
  const ordered=detail && itemOrder(ask),stage=detail && numberedStage(ask),result=detail && contestResult(ask);
  const alternative=detail && contrastEvidence(ask);
  const tool=/^(?:what|which \p{L}+) did (?:i|we) use to ([\p{L}]{3,})\b/u.exec(ask)?.[1];
  const recovery=/\b(?:get|got|getting) (?:the|that|my|our) (?:lost|missing|stolen) \p{L}+ back\b/u.test(ask);
  const home=/\b(?:(?:way|train|trip|journey|drive|ride|flight|bus|ferry|walk|coming|heading) (?:back|home)|returning) from (?:the|an?|my|our)\b/.test(ask);
  const amount=/\b(?:the|my|our|these|those|his|her|their) ((?:two|three|four|five|six|seven|eight|nine|ten|dozen|\d+) [\p{L}]{3,}s)\b/u.exec(ask)?.[1];
  const count=/\b(twice|thrice)\b/.exec(ask)?.[0];
  // An old name being used does not explain where it came from.
  const origin=/^(?:how did (?:i|we) (?:get|earn|come by) (?:my|our|that|the) (?:old )?(?:nick)?name\b|where did (?:my|our|that|the) (?:old )?(?:nick)?name come from\b)/.test(ask);
  // Being recognized and recognizing someone are distinct. A familiar
  // name without a clue about how the speaker knew is insufficient.
  const identification=/^how did (i|we) recogni[sz]e /.exec(ask);
  if (!tool && !recovery && !home && !amount && !count && !identification && !origin &&
      !ordered && !stage && !result && !alternative) return;
  const act=tool && eventWord(tool);
  return (line:string,words:ReadonlySet<string>)=>{
    if (result && !result(line) || stage && !stage(line) || ordered && !ordered(line)) return false;
    if (alternative && !alternative(line)) return false;
    if (identification && ![...line.matchAll(/\b(i|we) (?:finally |immediately |only )?(?:recogni[sz]ed|knew|could tell|identified) .{1,80} (?:from|by|because|when|thanks to) /g)]
        .some(m=>m[1]===identification[1])) return false;
    if (origin && !/\b(?:because|came from|earned|got (?:my|our|the|that)|first called|named (?:for|after)|(?:started|began) calling|stuck)\b/.test(line)) return false;
    if (count && !words.has(eventWord(count))) return false;
    if (amount && !amount.split(" ").every(word=>words.has(eventWord(word))) &&
        !(amount.startsWith("two ") && words.has("pair"))) return false;
    if (home && !/\b(?:returned|back|home|return(?:ing)?|homeward)\b/.test(line)) return false;
    if (recovery && !/\b(?:found|missing|lost|stolen|recovered|returned|retrieved|got|rediscovered)\b/.test(line)) return false;
    // Require that a literal purpose word belongs to the actor. Allow
    // a paraphrase when the account does not repeat that word at all.
    if (act && words.has(act) &&
        ![...line.matchAll(/\b(?:i|we) (?:(?:had|once|just|first|also|finally|used (?:[\p{L}'-]+ ){1,4}to) )?([\p{L}]{3,})\b/gu)].some(m=>eventWord(m[1])===act)) return false;
    return true;
  };
}

const nominal=/\b(the|an?|my|our|his|her|their|[\p{L}]+'s|which) ((?:[\p{L}-]+ )*?[\p{L}-]+)(?=$|,| (?:and|or|but|when|before|after|during|while|in|from|on|at|near|out|over|between|to|by|with|inside|under|of|about|for|that|who|what|which|whose|where|why|how|if|i|we|he|she|they|did|had|has|was|were|just|as|once|ahead)\b)/gu;
const qualified=/\b(the|my|our|his|her|their) ([\p{L}-]+) ([\p{L}-]+)\b/gu;
type Question={ask:string;names:ReadonlySet<string>};

// A question about the assistant's method of giving feedback does not
// request the speaker's story. Match a whole method and recipient so
// an explicit question about past advice can still name an incident.
const feedbackMethod=/^(?:(?:(?:how|when|why) )?(?:can|could|would|will|do|should) you (?:(?:wait|pause|listen|ask(?: first)?|check with me) before (?:you )?|approach )?|(?:how )?have you changed (?:your approach to|when it comes to|(?:the way|how) you) )/;
const personalFeedback=/^(?:(?:giv(?:e|ing)|offer(?:ing)?) me (?:feedback|advice|criticism|suggestions?|tips?)|mak(?:e|ing) suggestions? to me)(?: differently)?(?: now| today| these days)?$/;

// "Keep" and "before" often appear in new requests for advice. A
// personal introduction alone does not ask us to recall an experience.
export function newAdvice(ask:string) {
  if (feedbackMethod.test(ask) && personalFeedback.test(ask.replace(feedbackMethod,""))) return true;
  return /^(?:how (?:can|should) (?:i|we)|what(?:'s| is| are) (?:an? |the |some )?(?:[\p{L}-]+ ){0,2}ways? (?:to|of))\b/u.test(ask) &&
    !/\b(?:remember|recall|remind|told|said|based on|given|last time|used to|did|had|was|were)\b/.test(ask);
}

const multipart=/\b(?:and|or) (?:how|what|when|where|which|who|why)\b/;
const exactTime=/\b(?:exactly what|what (?:was the )?(?:exact|precise)) time\b/;
const hour="(?:0?[1-9]|1[0-2]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
const clockTime=new RegExp("\\b(?:(?:[01]?\\d|2[0-3]):[0-5]\\d(?: ?[ap]\\.?m)?|midnight|noon|midday|"+
  hour+" *(?:[ap]\\.?m|o['’]?clock)|(?:quarter|half) (?:past|to) "+hour+")\\b","i");

// A bare property question can acquire a misleadingly strong match
// from a later "it was shaped ..." about somebody else's object.
// Keep the owner's action, object and setting together. Bind the
// requested property to that object or a direct continuation of it.
function propertyOfItem(ask:string,setup:string) {
  const question=/^what ([\p{L}]+) (?:was|were) (it|they)$/u.exec(ask);
  if (!question) return;
  const action=/^(i|we) ([a-z]+) ((?:my|our) (?:[\p{L}-]+ ){0,3}?[\p{L}-]+)(?: ((?:at|near|in|on|by|from|inside|outside|under|behind) (?:the|an?) (?:[\p{L}-]+ ){0,2}[\p{L}-]+))?$/u.exec(setup);
  if (!action || /^(?:remember|recall|imagine|know|mean)$/.test(action[2])) return;
  const [,actor,verb,item,place]=action;
  const [,field,pronoun]=question;
  const marker=new RegExp("^"+actor+" (?:(?:had|once|finally) )?([a-z]+) "+item+"(?=$| |,)","u");
  const hue=/^colou?r$/.test(field);
  const subject=pronoun==="it" ? /^(?:it (?:was|is)|its (?:colou?r|shade|hue) (?:is|was)) / :
    /^(?:they (?:were|are)|their (?:colou?r|shade|hue) (?:is|was)) /;
  const describes=(s:string)=>{
    if (field==="shape") {
      const form=/^(?:(?:oddly |roughly )?shaped (?:like|as)|(?:in )?the shape of|shape (?:was|is)) (.+)$/.exec(s)?.[1];
      return !!form && !/\b(?:hard|impossible|unknown|unclear|unsure|not|never|uncertain)\b/.test(form);
    }
    if (!hue) return eventWords(s).has(eventWord(field));
    // A coloured landmark, part or accessory is not the item. Require
    // a shade in the predicate itself, before any change of subject.
    const value=s.replace(/^(?:a |an )?(?:(?:pale|light|deep|bright|vivid|rich|dark|dull|soft|navy|sky|sea|colou?red|shade of) ){0,3}/,"");
    return /^[a-z-]+$/.test(value) && !/^(?:shade|hue|colou?r(?:ed)?)$/.test(value) && colour.test(value);
  };
  const continuation=pronoun==="it" ? /^(?:it (?:was|is|had|has)|its) / : /^(?:they (?:were|are|had|have)|their) /;
  return (lines:readonly string[])=>lines.some((line,i)=>{
    const reported=marker.exec(line);
    if (!reported || verbRoot(reported[1])!==verbRoot(verb)) return false;
    const rest=line.slice(reported[0].length).trim();
    if (place && !(" "+line+" ").includes(" "+place+" ")) return false;
    if (/\b(?:and|while|with|beside|alongside|but|another|instead)\b/.test(rest)) return false;
    const next=lines[i+1]?.split(/ (?:and|but|while|before|after) /,1)[0];
    const attached=(place ? rest.slice(0,rest.indexOf(place)) : rest).trim().replace(/^(?:which|that) (?:was|is|were|are) /,"");
    if (describes(attached)) return true;
    if (!next) return false;
    if (!hue) return continuation.test(next) && describes(next.replace(continuation,""));
    return subject.test(next) && describes(next.replace(subject,""));
  });
}

// The introduction can complete a short follow-up, but a word shared
// by both sentences should survive in the source. An unresolved final
// pronoun cannot identify an account by a place or a person alone.
export function followupDetail(ask:string, setup:string, earlier:readonly string[], active:readonly string[]) {
  if (multipart.test(ask)) return;
  const opening=[...new Set(earlier.map(eventWord))];
  const current=active.map(eventWord);
  const repeated=opening.filter(w=>current.includes(w));
  const pointing=/\b(?:it|them|there|those|these|their)\b/.test(ask) || current.length<=2 && /\bthat\b/.test(ask);
  const vague=/\b(?:there|her|him|it|them|those|these|that|this)(?: again)?$/.test(ask);
  // “Those” can point to a modified compound noun in the introduction.
  const qualifiers=pointing && incidentQualifiers(setup,2);
  const material=/\bwhat (?:kind|type|sort) of ([\p{L}-]+)\b.+\b(?:from|out of)$/u.exec(ask)?.[1];
  const clock=exactTime.test(ask), property=propertyOfItem(ask,setup);
  return (line:string,words:ReadonlySet<string>,lines:readonly string[]=[line])=>{
    if (property && !property(lines)) return false;
    if (clock && !clockTime.test(line)) return false;
    if (material && !words.has(eventWord(material)) && !/\b(?:from|out of|using|used)\b/.test(line)) return false;
    if (repeated.length && !repeated.some(w=>words.has(w)) || qualifiers && !qualifiers(line)) return false;
    if (opening.length<2) return true;
    const anchors=opening.filter(w=>words.has(w));
    return current.some(w=>words.has(w)) ? !pointing || anchors.length>0 : !vague || anchors.length>=2;
  };
}

// A category in a question need not occur literally in the answer. A
// spaniel can identify the dog. If it does occur, a bare reference to
// "a dog" is insufficient to answer "what kind of dog ...?".
const category=/^(?:what|which) (?:sort|kind|type|breed|species|flavou?r) of ([\p{L}-]+) (?:did|had|was|were|do|does|is|are)\b/u;
const unmodified=/^(?:an?|the|this|that|some|any|one|more|another|my|our|of|with|to|for|from|and|or|on|in|at|by|over|into|was|is|are|were|have|had|got)$/;
// An action can precede an unmodified noun even when the question
// uses a different verb. Keep nominal modifiers in "a writing desk"
// and "I bought cooking oil", including the ones ending in -ing.
function actionBefore(terms:string[],i:number) {
  const prior=terms[i-1],before=terms[i-2];
  if (/^(?:i|we|they|she|he|can|could|should|would|will|must)$/.test(before) ||
      relation.test(before) && completedAction(prior)) return true;
  if (before==="to" && /^(?:me|us|him|her|them|you|had|asked|told|wanted|decided|agreed|went|offered|tried|managed|used|needed|going)$/.test(terms[i-3])) return true;
  return /ing$/.test(prior) && (!before || !completedAction(before) &&
    !/^(?:an?|the|my|our|his|her|their|some|of|with|for|into|from|on|in|to|eat|drink|buy|make|use|cut|try|get)$/.test(before));
}
const opinion=/^(?:delicious|beautiful|amazing|great|wonderful|perfect|fun|different|lovely|fantastic|excellent|nice|good|bad|awful|boring|tasty|fine|expensive|cheap|crowded|quiet|busy|noisy|loud|windy|raining)\b/i;
const company=/^(?:with|beside|near) (?:\p{Lu}|(?:my|our|his|her|their) |(?:an?|the) (?:[\p{L}-]+ ){1,3}(?:called|named) )/u;
function bareCategory(ask:string,passage:string,head:string,modifierOnly=false) {
  const tokens=[...passage.matchAll(/[\p{L}\p{N}'’-]+/gu)];
  const words=tokens.map(t=>t[0]);
  const terms=words.map(w=>w.toLowerCase());
  const noun=eventWord(head);
  const mentions=terms.flatMap((w,i)=>eventWord(w)===noun ? [i] : []);
  if (!mentions.length) return false;
  // A participant can do something to a different object in the
  // same scene. Keep an explicit competing action bound to its noun.
  const action=/\bdid (?:i|we) ([\p{L}]+)\b/u.exec(ask)?.[1];
  if (action) {
    const verb=rootWord(action);
    const other=mentions.every(i=>{
      for (let j=i-1;j>=Math.max(1,i-4);j--) {
        if (rootWord(terms[j])===verb) {
          const actor=terms[j-1];
          if (/^(?:i|we|me|us)$/.test(actor)) return false;
          return /^(?:she|he|they)$/.test(actor) || /^\p{Lu}/u.test(words[j-1]) ||
            /^(?:the|my|our|his|her|their)$/.test(terms[j-2]);
        }
        if (/^(?:and|but|as|before|after|on|with|for)$/.test(terms[j])) break;
      }
      return false;
    });
    if (other) return true;
  }
  const asked=new Set(ask.split(" ").map(eventWord));
  return mentions.every(i=>{
    const prior=terms[i-1];
    if (prior && !unmodified.test(prior) && !actionBefore(terms,i) &&
        (!asked.has(eventWord(prior)) || /^(?:his|her|their|its)$/.test(prior))) return false;
    if (modifierOnly) return true;
    // Only an attached description or the next direct continuation
    // can qualify the noun. A comment about an earlier scene cannot.
    const tail=passage.slice(tokens[i].index+words[i].length);
    if (/^\s*(?:[:—(“"]|(?:with|made|of|filled|containing|called|named) )/i.test(tail) &&
        !company.test(tail.trimStart())) return false;
    const next=/^[^.!?;]*[.!?;] ([^.!?;]+)/.exec(tail)?.[1];
    if (next && /^(?:i|we) (?:went for|chose|picked|decided on|settled on) (?!an? |the |my |our |up )/i.test(next)) return false;
    const value=/^ (?:was|were|is|are|had|contained) (.+)/i.exec(tail)?.[1] ??
      (next && /^(?:it|they|mine|ours|that|these|those) (?:was|were|is|are|had|contained) (.+)/i.exec(next)?.[1]);
    return !value || opinion.test(value);
  });
}

// In a direct request for a name or title, a person already mentioned
// in the question is a weak clue. Keep quoted titles, appositives and
// lower-case descriptions of a work without a formal title.
const named=/^(?:what (?:name|title|nickname|brand) (?:did|do|does|was|is)|what (?:was|is) (?!(?:i|we|he|they|she) )(?:[\p{L}'-]+ ){1,10}(?:called|named|titled)(?=$|,| (?:at|in|on|for|from|when|before|after|back|by|during|as)\b))\b/u;
const authored=/^(?:what|which) (?:[\p{L}-]+ )?(song|tune|album|movie|film|book|novel|poem|opera|series|podcast|play) (?:was|is|(?:did|do|does) [\p{L}-]+ (?:play|sing|watch|read|perform|hear|recite|listen))\b/u;
const naming=/\b(?:(?:was|is) )?(?:named|nicknamed|titled|known as|called|goes by) $/i;
const nameField=/(?:^|\b(?:its|his|her|their|the) )(?:nickname|name|title|brand) (?:is|was) $/i;
const namingPerson=/\b(?:named|nicknamed|called|titled) (?:me|us|him|her|them|it) (?:(?:my|our|his|her|their|the) )?$/i;
const namingItem=/\b(?:named|nicknamed|titled|called) (?:the|my|our) (?:[\p{L}-]+ ){1,3}$/iu;
const workVerb=/\b(?:played|sang|sung|read|watched|chose|picked|performed|heard|recited|saw|bought|listened to|listening to|reading|singing|watching|playing|it was) (?:(?:the|an?|my|our) )?$/iu;
const location=/\b(?:at|in|to|from|via|into|across|near|beside|visited|crossed|reached|climbed|boarded|left|it was|it is|map of) (?:the )?$/i;
function namedHead(ask:string) {
  const item=ask.replace(/^what (?:was|is) |^what (?:name|nickname|title|brand) .+? (?:give|gave|for|to) /,"")
    .replace(/ (?:called|named|titled)(?: .*)?$/,"");
  return item.matchAll(nominal).next().value?.[2].split(" ").at(-1);
}
function hasLabel(ask:string,passage:string,kind:"name"|"work"|"place",noun?:string) {
  const asked=new Set(ask.split(/[^\p{L}\p{N}]+/u).map(eventWord));
  const root=noun && eventWord(noun);
  for (const m of passage.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word=m[0];
    if (word==="I" || asked.has(eventWord(word.toLowerCase()))) continue;
    const before=passage.slice(0,m.index),prefix=before.replace(/(?<!\p{L})[“"‘']$/u,"");
    const proper=before!==prefix || /^[\p{Lu}\p{N}]/u.test(word) &&
      !/^(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December)$/.test(word);
    // Keep the label attached to the requested noun or a naming
    // action. "With a guide called ..." names the guide, not a venue.
    const base=prefix.replace(naming,"").replace(/\b(?:was|is|the (?:name|title|nickname)) $/i,"");
    const prior=/([\p{L}-]+),? $/u.exec(base)?.[1].toLowerCase();
    const target=prior && (root ? eventWord(prior)===root : asked.has(eventWord(prior)) && !unmodified.test(prior));
    if ((nameField.test(prefix) || namingPerson.test(prefix) || target && namingItem.test(prefix) ||
         (target || prior==="it") && naming.test(prefix)) &&
        !/^(?:at|on|in|from|for|to|with|about|before|after|while|and|when|back|later|again|twice|unknown|missing)$/i.test(word)) return true;
    if (target && proper) return true;
    const subject=proper && /^ (?:was|is) (?:the|our|my) ([\p{L}-]+(?: [\p{L}-]+){0,2})/iu.exec(passage.slice(m.index+word.length));
    if (subject && subject[1].toLowerCase().split(" ").some(w=>eventWord(w)===root)) return true;
    if (kind==="place" && proper && (!/^\d/.test(word) && location.test(prefix) ||
        noun==="route" && /^\d/.test(word) && /\b(?:the|number|line|bus|tram|train) $/i.test(prefix))) return true;
    if (kind==="work" && workVerb.test(prefix) &&
        !/^(?:an?|the|this|that|in|at|on|to|for|by|with|when|while|before|after|it|them|me|her|him|my|our|his|their|entire|whole|thing|same|out|again|twice|during|every|each|really|loudly|together|some|final|only|one|oldest|newest)$/i.test(word)) return true;
  }
  return false;
}

// Which place or work? The person may identify it with a title, a
// description or a landmark. A name elsewhere in the story is weak
// evidence, so use the sentence about the visit or work when possible.
const place=/^(?:which|what) (?:[a-z]+ )?(station|port|airport|city|town|village|country|mountain|hill|river|island|lake|beach|hotel|park|bridge|lighthouse|stadium|restaurant|museum|gallery|shop|market|store|theatre|theater|school|route|app|channel) (?:did|do|does|had|was|were|is|are)\b/;
const title=/^which (?:[a-z]+ )?(song|tune|album|movie|film|book|novel|poem|opera|series|podcast|play|piano piece|card game) (?:was|were|is|are|did|do|does|had)\b/;
const describes=/^(?:it|they|that|the one|its name|the name|the title) (?:was|were|is|are|had|went|stood)\b/i;
const descriptor=/^(?:about|by|beside|opposite|facing|near|next to|behind|overlooking|across from|under|with|where|from|up on|on|along|between|off|in front of) (?:the |an? )?([\p{L}-]+)/u;
function unidentified(ask:string,passage:string) {
  const work=title.exec(ask)??authored.exec(ask), venue=place.exec(ask);
  if (!work && !venue) return;
  const noun=(venue??work)![1].split(" ").at(-1)!;
  const root=eventWord(noun);
  // Do not infer that a film is named because the story mentions a cinema.
  const mentions=(s:string)=>/\bthe one\b/i.test(s) ||
    !!s.toLowerCase().match(/[\p{L}\p{N}'’-]+/gu)?.some(w=>eventWord(w)===root);
  const sentences=passage.split(/[.!?;]\s+/);
  const target=sentences.findIndex(mentions);
  const lines=target<0 ? sentences : sentences.filter((s,i)=>mentions(s) || i===target+1 && describes.test(s));
  const asked=new Set(ask.split(" ").map(eventWord));
  for (const line of lines) {
    const text=line.toLowerCase();
    if (hasLabel(ask,line,work?"work":"place",noun)) return false;
    for (const m of text.matchAll(/\b(?:the one|[\p{L}]+) /gu)) {
      const word=m[0].trimEnd();
      if (word!=="the one" && eventWord(word)!==root) continue;
      const rest=text.slice(m.index+m[0].length);
      if (work && !/^(?:by|about|with|from|where) /.test(rest)) continue;
      const detail=descriptor.exec(rest);
      if (detail && company.test(line.slice(m.index+m[0].length))) continue;
      if (detail && !asked.has(eventWord(detail[1]))) return false;
    }
    if (mentions(line) && !/\bthe one\b/.test(text) && !bareCategory(ask,line,noun,true) &&
        (!work || !/\b(?:same|final|first|last) [a-z]+\b/.test(text))) return false;
  }
  return true;
}

// “I left my scarf” and “my left wrist” do not show which way I
// turned. Keep the direction in the same clause as the motion.
const movement=/^(?:what direction|which (?:way|direction)) did (i|we) (turn|head|look|move|run|walk|dive|drive|face|sail|ride|cycle|fly|jump|swim)\b/;
const motion:Record<string,string>={
  run:"ran",dive:"(?:dove|dived)",drive:"drove",ride:"rode",fly:"flew",swim:"swam",
};
const bearing=/^(?:(?:straight|further|directly|quickly|slightly|a little|hard|sharp|sharply|all the way|off|back|to (?:the|my|our)) ){0,3}(?:right|left|(?:(?:north|south)(?:-?(?:east|west))?|east|west)(?:wards?|bound)?|forwards?|backwards?|around|ahead|straight|uphill|downhill|upstream|downstream|upwards?|downwards?|sideways|clockwise|(?:anti|counter)clockwise|home(?:wards?)?|towards?|away from|in the direction of|back to|(?:up|down|past|through|into|across|along|over|under|onto|to) (?:an?|the|my|our))\b/;
function lacksBearing(ask:string,passage:string) {
  const match=movement.exec(ask);
  if (!match) return false;
  const [,who,verb]=match;
  const past=motion[verb]??verb+(verb.endsWith("e")?"d":"ed");
  const action=new RegExp("\\b"+who+" (?:had |finally |then |[a-z]+ly ){0,2}"+past+" (.*)");
  const clauses=passage.toLowerCase().replace(/\b(?:straight|right) (?=before|after|then|as|when|while|there|back then)\b/g,"")
    .split(/[.!?;]|\b(?:but|while|then|and|because|before|after|when)\b/);
  return !clauses.some(s=>{
    const rest=action.exec(s)?.[1];
    return rest && (bearing.test(rest) || /\b(?:towards?|to (?:my|our|the) (?:left|right))\b/.test(rest));
  });
}

// Someone may tell us where they sat without identifying a person
// beside them. The same position can be reported in either order.
const neighbour=/^who (?:was (?:standing|sitting)|stood|sat) (?:next to|beside|alongside) ((?:(?:my|our) )?[\p{L}-]+)(?=$| (?:at|in|on|for|when|while|during|before|after|by|outside|near) )/u;
const nextTo=/^who did ((?:(?:my|our) )?[\p{L}-]+) (?:end up )?(?:sit|stand|sitting|standing) (?:next to|beside|alongside)(?=$| )/u;
const seating=/\b(?:sat|stood|sitting|standing|seated|was|were) (?:right |just |down |directly )?(?:beside|by|alongside|next to) /g;
const unidentifiedPerson=/\b(?:someone|somebody|anybody|anyone|no one|nobody|forgot who|no idea who|don't know who|couldn't tell who)\b/;
function missingNeighbour(ask:string,passage:string) {
  const anchor=neighbour.exec(ask)?.[1]??nextTo.exec(ask)?.[1];
  if (!anchor) return false;
  const person=anchor==="i" || anchor==="me" ? ["i","me"] : [anchor];
  return !passage.toLowerCase().split(/[.!?;]/).some(s=>{
    if (unidentifiedPerson.test(s)) return false;
    if (person.includes("me") && /\b(?:on|to) my (?:left|right)\b/.test(s) ||
        person.some(p=>(" "+s+" ").includes(" beside "+p+" was ") || (" "+s+" ").includes(" next to "+p+" was "))) return true;
    return [...s.matchAll(seating)].some(m=>{
      const subject=(" "+s.slice(0,m.index).trimEnd()).replace(/ (?:was|were|had|been|also|just)$/,"");
      const target=s.slice(m.index+m[0].length);
      if (person.some(p=>(" "+target+" ").startsWith(" "+p+" ")) && subject.trim()) return true;
      return person.some(p=>subject.endsWith(" "+p)) &&
        !/^(?:an? |the |my |our )?(?:door|window|wall|stage|aisle|entrance|gate|exit|curtain|ladder|piano|table|bench|screen|statue|tree|seat|fire|platform)\b/.test(target);
    });
  });
}

const colour=/\b(?:black|white|gr[ae]y|red|pink|orange|yellow|brown|green|blue|purple|violet|indigo|gold|silver|bronze|ivory|navy|teal|beige|tan|turquoise|crimson|charcoal|clear|transparent|colou?r(?:ed|less)?|shade|hue)\b|#[a-f0-9]{3,8}\b/i;
const colouredObject=/^(?:what|which) colou?r (?:was|is|were|are) (?:the|my|our) (?:[\p{L}-]+'s )?([\p{L}-]+)\b/u;
function missingDescription(ask:string,passage:string) {
  const kind=category.exec(ask);
  if (kind) return bareCategory(ask,passage,kind[1]);
  // An unfamiliar shade can still be a modifier or a later description.
  const object=colouredObject.exec(ask);
  if (object) return !colour.test(passage) && bareCategory(ask,passage,object[1]);
  return unidentified(ask,passage) ?? (named.test(ask) && !hasLabel(ask,passage,"name",namedHead(ask)));
}

// Only break a tie when a single account repeats the speaker's own
// clause with a description added. Words matching across different
// actions are insufficient. A competing account never supplies evidence.
function elaboration(before:string,after:string) {
  const plain=(line:string)=>line.replace(/\b(?:a|an|the) /g,"").split(" ");
  const a=plain(before), b=plain(after);
  if (!/^(?:i|we) /.test(before) || a.length<3 || b.length<a.length || b.length>a.length+3) return false;
  const first=a.findIndex((w,i)=>b[i]!==w);
  if (first<0) return a.length===b.length;
  if (first<2 || a.slice(first).some((w,i)=>w!==b[b.length-a.length+first+i])) return false;
  return !/\b(?:i|we|he|she|they|not|never|and|or|but|instead|rather|without|someone|else)\b|n't\b/
    .test(b.slice(first,first+b.length-a.length).join(" "));
}

// A later telling can explicitly disown the more detailed account.
const reversal=/\b(?:no|not|never|actually|instead|rather|wrong|incorrect|mistaken|misremembered|correction|unsure|uncertain|kidding|joking|perhaps|maybe|forget|retract|ignore)\b|n['’]t\b/i;
export function describedAccounts<T extends {i:number;passage:string;found:(word:string)=>boolean}>(
    ask:string,active:readonly string[],rows:T[],lines:readonly string[][]) {
  if (rows.length<2 || !/^(?:what|which) /.test(ask) || multipart.test(ask)) return rows;
  const incomplete=rows.filter(r=>missingDescription(ask,r.passage) || lacksBearing(ask,r.passage));
  if (!incomplete.length || incomplete.length!==rows.length-1) return rows;
  const candidate=rows.find(row=>!incomplete.includes(row))!;
  const same=(row:T)=>active.every(w=>!row.found(w)||candidate.found(w)) &&
    !reversal.test(row.passage) && !reversal.test(candidate.passage) &&
    !!lines[row.i][0] && !!lines[candidate.i][0] && elaboration(lines[row.i][0],lines[candidate.i][0]);
  return incomplete.every(same) ? [candidate] : rows;
}

// A matching event alone cannot establish an age, year or clock time.
// Check only the selected passage, including its reported words. A clue
// can prevent a veto, never identify a story or promote a weaker one.
const ageNumber=/\b(?:\p{N}{1,3}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)t(?:y|ies)|hundred)\b/giu;
const lifeStage=/\b(?:age|aged|newborn|baby|infant|toddler|preschool|kindergarten|grade|grader|child|kid|teens?|teenager|adolescent|adult|young|younger|older|elderly|born|\w+(?:st|nd|rd|th) birthday|years?[- ]old)\b/i;
const calendarYear=/\b\p{N}{4}s?\b|['’]\p{N}{2}s?\b|\b(?:thousand|century|decade|(?:nineteen|twenty) (?:hundred|oh|ten|eleven|twelve|[a-z]+teen|[a-z]+ty)|(?:twen|thir|for|fif|six|seven|eigh|nine)ties)\b/iu;
const relativeYear=/\b(?:(?:last|next|this|that|same|previous|following|freshman|sophomore|junior|senior) year|years? (?:earlier|later|ago|before|after|of|when|i|we|he|she|they|my|our))\b/i;
export function missingAnswerDetail(ask:string,passage:string) {
  if (multipart.test(ask)) return false;
  if (missingDescription(ask,passage) || lacksBearing(ask,passage) || missingNeighbour(ask,passage) || incompleteRepair(ask,passage)) return true;
  if (exactTime.test(ask)) return !clockTime.test(passage);
  const age=/^(?:how old (?:was|were)|(?:at )?what age (?:did|was|were))\b/.test(ask);
  if (!age && !/^(?:in )?(?:what|which) year (?:did|was|were|had)\b/.test(ask)) return false;
  if (!age) return !calendarYear.test(passage) && !relativeYear.test(passage);
  if (lifeStage.test(passage)) return false;
  // Keep "I was nine" and "nine months" without treating a count like
  // "two pictures" as evidence of someone's age.
  for (const number of passage.matchAll(ageNumber)) {
    if (/\b(?:was|were|turned|turning|at|only|about|almost|nearly|around|barely|just) $/i.test(passage.slice(0,number.index))) return false;
    const next=passage.slice(number.index+number[0].length);
    if (!/^\s+\p{L}/u.test(next) || /^ (?:and|or|then|when|years?|months?|weeks?|days?)\b/i.test(next)) return false;
  }
  return true;
}

function roleMismatch({ask,names}:Question,roots:ReadonlyMap<string,string>,line:string,has:(word:string)=>boolean) {
  const actor=/\bdid ([\p{L}]+) ([\p{L}]+) (?:me|us)\b/u.exec(ask);
  if (actor && names.has(actor[1])) {
    const transfers=[...line.matchAll(/\b([\p{L}]+) (?:(?:had|has|was) )?(?:[\p{L}]+ly )?([\p{L}]+) (?:me|us)\b/gu)]
      .filter(m=>eventWord(m[2])===eventWord(actor[2]));
    if (transfers.length && !transfers.some(m=>m[1]===actor[1] || /^(?:he|she|they)$/.test(m[1]))) return true;
  }
  // A person mentioned elsewhere in a message need not be the
  // intended recipient. Keep explicit purpose and beneficiary together.
  const purpose=/\bfor (?:(the|an?|my|our) ([\p{L}-]+(?: [\p{L}-]+)?)|([\p{L}-]+))(?=$| (?:at|in|on|when|about)\b)/u.exec(ask);
  if (!purpose) return false;
  const [first,second]=(purpose[2]??purpose[3]).split(" ");
  if (roots.has(first) && !has(first) && (!second || !has(second))) return true;
  const recipient=!second && (names.has(first) || /^(?:my|our)$/.test(purpose[1]));
  return recipient && /\bfor (?:my|our) /.test(line) &&
    ![...line.matchAll(/\bfor (?:(?:my|our|the) )?([\p{L}]+)\b/gu)].some(m=>eventWord(m[1])===eventWord(first));
}

// A weak clue may veto a word match. It cannot rank a passage above
// another or override an independently recognized paraphrase.
const families=[
  [/^(?:switch|change|swap|trade|exchange)$/, /\b(?:traded|changed|switched|swapped|exchanged)\b/],
  [/^(?:see|notice|find|spot|watch|discover)$/, /\b(?:saw|seen|noticed|spotted|watched|observed|discovered|found|caught|sighted|came across)\b/],
  [/^(?:fix|repair)$/, /\b(?:fixed|repaired|mended|patched|replaced|tightened|restored|sorted)\b/],
  [/^(?:use|try|wear)$/, /\b(?:wore|tried|tested|used|put on|dressed in|made|cooked|with|using)\b/],
] as const;
export function activityClue(ask:string) {
  const q=eventDetailQuestion(ask);
  if (!q) return;
  if (/^what did (?:i|we) remove from /.test(q))
    return (s:string)=>/\b(?:removed|detached|unscrewed|unfastened|pulled|cut|lifted|took|taking|extracted|popped|undid|unhooked|stripped|disconnected|cleared|pried|prised|emptied)\b/.test(s);
  if (/^where did (?:i|we) (?:buy|purchase) /.test(q))
    return (s:string)=>/\b(?:bought|purchased|sold|got|ordered|paid|spent|picked up|shopped|took home|came home with)\b/.test(s);
  const received=/^who (?:got|received) (?:the|my|our) (.+)$/.exec(q);
  if (received && !/\b(?:out|down|up|off|into|onto|back|home|working|started|going)\b/.test(received[1].split(/ (?:when|while|after|before) /,1)[0]))
    return (s:string)=>/\b(?:received|inherited|gave|handed|passed|got|sent|sold|accepted|won|delivered|donated|presented|lent|borrowed|offered|gifted|ended up with)\b/.test(s);
  // A vivid setting can dominate search even when neither the
  // activity nor its subject appears in the suggested account.
  const request=/^(?:(?:what|which|whose) ((?:[\p{L}-]+ ){1,3})|(?:why|how|what) )did (?:i|we) (?:(?:first|once|even|[a-z]+ly) )?(?:end up )?([a-z]+) (.+)$/u.exec(q);
  if (!request) return;
  const [,category,action,tail]=request;
  const scene=/\b(?:in|on|at|under|inside|during|after|before|through|with|from|while|when|over|near|behind|[a-z]+ing) (?:[^ ]+ ){2,}/.exec(tail);
  const family=families.find(([pattern])=>pattern.test(action))?.[1];
  if (!family || !scene || category && scene.index) return;
  let topic=category?.trim().split(" ").slice(-1);
  if (!topic) {
    const phrase=tail.slice(0,scene.index).trim();
    const item=/^(?:(?:the|my|our) ((?:[\p{L}-]+ ){1,2}[\p{L}-]+)|(?:for )?([a-z]{3,}s))$/u.exec(phrase);
    if (!item || /\b(?:and|or|to|out|up|about|of|from|for|down|over|off|as)\b/.test(item[1]??"")) return;
    topic=(item[2]??item[1]).split(" ");
  }
  if (topic.some(w=>/^(?:time|day|date|year|hour|long|many|much|kind|sort|type)$/.test(w))) return;
  const nouns=topic.map(eventWord),verb=verbRoot(action);
  return (line:string,terms:ReadonlySet<string>)=>{
    if (nouns.some(n=>terms.has(n)) || terms.has(eventWord(action))) return true;
    if (family.test(line)) return true;
    return line.split(/[^a-z]+/).some(w=>verb===verbRoot(w) || completed(action,w));
  };
}

// A familiar scene can match without the activity someone asks about.
// Seek a clue from the main clause in the selected account itself.
// Either a noun or an action can help. "I played jazz" can answer
// "What music did I play?" without using the word "music".
function missingActivity({ask,names}:Question,roots:ReadonlyMap<string,string>,has:(word:string)=>boolean,
    peers:readonly {other:ReadonlySet<string>}[],similarCount:number) {
  if (!peers.length || /\band (?:how|where|when|what|why|which|who)\b/.test(ask)) return false;
  // Short verbs like "bake" and "use" can have distinct past stems.
  const missing=(word:string)=>roots.has(word) && !has(word) && !(word.endsWith("e") && has(word+"d"));
  // A later mention of the place cannot supply both a person's role
  // and the action attributed to them.
  const role=/^(?:what|where|when|how|why) did (?:the|my|our) ((?:[\p{L}-]+ )?[\p{L}-]+) ([\p{L}-]+) (?:me|us)\b/u.exec(ask);
  if (role && role[1].split(" ").every(missing) && missing(role[2])) return true;
  if (!similarCount) return false;
  const request=/^(?:what|which) (?:((?:[\p{L}-]+ ){0,3}[\p{L}-]+) )?(did|had|was|were) (.+)$/u.exec(ask);
  if (!request) return false;
  const [,topic,auxiliary,clause]=request;
  const words=clause.split(" ");
  const [subject,next]=words;
  const person=/^(?:i|we|he|she|they)$/.test(subject) || names.has(subject);
  const disputed=(word:string)=>missing(word) && peers.some(p=>p.other.has(roots.get(word)!));

  // A single participle gives little evidence against a paraphrase.
  // Only check it when the setting recurs across several accounts.
  if (/^(?:was|were)$/.test(auxiliary)) {
    if (similarCount<2 || topic) return false;
    if (person) return /ing$/.test(next) && missing(next) && words.some(disputed);
    return /(?:ed|en)$/.test(subject) && /^(?:on|in|by|under|inside|at)$/.test(next) && missing(subject);
  }
  if (!person && !/^(?:the|my|our)$/.test(subject)) return false;
  // Allow a pronoun, a short name or a role with a determiner.
  const position=person && !names.has(next) ? 1 : 2;
  const action=words[position];
  if (!action || !missing(action)) return false;
  const rest=words.slice(position+1).join(" ");
  const object=rest.matchAll(nominal).next().value;
  // In an open question the object can follow the verb directly,
  // or identify what the speaker used something to accomplish.
  if (!topic && auxiliary==="did") {
    if (!object) return false;
    const head=object[2].split(" ").at(-1)!;
    if (object.index===0) return missing(head);
    const purpose=/^to ([\p{L}-]+) $/u.exec(rest.slice(0,object.index));
    return !!purpose && !has(purpose[1]) && disputed(head);
  }
  if (topic) {
    const details=topic.split(" ");
    if (!missing(details.at(-1)!)) return false;
    // The same verb in another account can be a coincidence. Require
    // another disputed clue unless the competing noun itself matches.
    if (details.some(disputed) || disputed(action) && words.slice(position+1).some(disputed)) return true;
  }
  // A stated purpose or object can supply another independent clue.
  if (rest.startsWith("to ")) return missing(words[position+2]);
  return !!object && /^(?:from|over|on|with|in|for) $/.test(rest.slice(0,object.index)) &&
    object[2].split(" ").every(missing);
}

type SelectedDetail={check:Check;lines:readonly string[];passage:string;transaction?:readonly string[]};

// A checked payment for a named subtype can state both parts of
// “what tool did I buy?” without using “buy” or “tool”. Require the
// original purchase test on the statement naming that product. A list
// of nearby tools or a payment by a different shopper cannot help.
function purchasedType(ask:string,source:SelectedDetail) {
  const request=/^(?:what|which) ([\p{L}-]+) did (i|we) (?:buy|purchase) (.+)$/u.exec(ask);
  if (!request) return false;
  const [,kind,actor,occasion]=request;
  const terms=queryTerms(occasion).filter(w=>w!=="before" && w!=="after").map(eventWord);
  const purpose=/^for (.+)$/.exec(occasion)?.[1];
  return source.lines.some((sentence,i)=>{
    // A second action can have a different item or purpose.
    const line=sentence.split(/ (?:and|but|then|because|so|while) /,1)[0];
    if (!line.split(/[^\p{L}-]+/u).some(w=>categoryItem(kind,w,true))) return false;
    const prior=source.lines[i-1];
    // A visit can introduce a vendor's sale in the next statement.
    // A new place or time on that sale ends the first scene.
    if (prior && occasion.startsWith("at ") && prior.endsWith(" "+occasion) &&
        prior.startsWith(actor+" ") && /^(?:i|we) (?:watched|waited|stood|stopped|arrived|queued|shopped)\b/.test(prior) &&
        !/\b(?:and|but|then|after|before|because|left|paid|sold|bought)\b/.test(prior) &&
        /^(?:the|an?) [\p{L}-]+ sold (?:me|us) /u.test(line) && !timeShift(line) &&
        !/\b(?:at|on|in|during|near|outside|inside|by|from|when) /.test(line))
      return source.check([prior,line],source.passage);
    if (!source.check([line],source.passage)) return false;
    // A single subject can be the referent of “for it”. Require
    // its entire name and no second object in the prior statement.
    if (purpose && !(" "+line+" ").includes(" for "+purpose+" ")) {
      if (!i || !/\bfor it\b/.test(line)) return false;
      return prior.startsWith(purpose+" ") &&
        /^(?:(?:finally |really )?(?:looks?|looked|seems?|seemed|is|was) (?:very |much )?[\p{L}-]+|(?:needs?|needed) (?:some |more )?colou?r)$/u.test(prior.slice(purpose.length+1));
    }
    const stated=eventWords(line);
    return terms.every(w=>stated.has(w));
  });
}

// Keep a paraphrase local to one independently checked handoff. Only
// that statement can account for the disputed word. Do not add search
// terms, rank a different document or infer a second missing detail.
function transferWord(ask:string,source:SelectedDetail) {
  const q=eventDetailQuestion(ask);
  const request=q && /^(?:who|which [\p{L}-]+) did (i|we) (?:give|send|lend|loan|hand|pass) (.+?)(?: on)? to(?: (.+))?$/u.exec(q);
  if (!request) return;
  const [,actor,item,occasion]=request;
  const original=source.passage.normalize("NFKC").replace(/[‘’]/g,"'").replace(/\s+/g," ").split(/[.!?;]+/).map(s=>s.trim()).filter(Boolean);
  if (original.length!==source.lines.length) return;
  const [line,other]=source.lines.filter((s,i)=>original[i].toLowerCase()===s && source.check([s],original[i]));
  if (!line || other) return;
  if (source.check.verifiedRole) return source.check.verifiedRole;
  // The recipient test verifies both the event and its phase, including
  // “as the race began” for “at the start of the race”.
  const phase=/^at the (start|beginning|opening|end|close|finish) of (?:my|the|our) ([^,]+), /.exec(ask);
  if (phase && plainObject(phase[2])) return phase[1];
  if (ask!==q || /\b(?:and|or|but|then|because|while|though|although|instead|another)\b/.test(line)) return;
  const spoken=speechWords(line).join(" ");
  // The item check requires plural keys, the full named place and
  // any requested spare status, even when “set” itself was omitted.
  if (keySet(item)) return "set";
  if (occasion) {
    const renovation=renovationWord(occasion,actor,spoken);
    if (renovation) return renovation;
    const eclipse=/^for the (solar|lunar) eclipse$/.exec(occasion);
    if (eclipse && spoken.endsWith(" for the eclipse of the "+(eclipse[1]==="lunar"?"moon":"sun"))) return eclipse[1];
    return;
  }
  const owned=actor==="i"?"my":"our";
  const resized=/^(my|our) ([\p{L}-]+)'s outgrown (.+)$/u.exec(item);
  const grew=/^(?:once|when|after) (my|our) ([\p{L}-]+) grew out of (?:his|her|their) (.+?) (i|we) (?:gave|passed|handed|lent|sent) (?:it|them)\b/u.exec(spoken);
  if (resized && grew && actor===grew[4] && relation.test(grew[2]) && resized[1]===grew[1] && resized[2]===grew[2] &&
      plainObject(grew[3]) && (grew[3]===resized[3] || grew[3].endsWith(" "+resized[3]))) return "outgrown";
  const spare=/^(?:the|my|our) (spare|extra) (.+)$/.exec(item);
  if (spare && plainObject(spare[2])) {
    const remaining=/^(i|we) had (?:one|a|an) (.+?) left over so (i|we) (?:gave|passed|handed|lent|sent) it\b/.exec(spoken);
    if (remaining && remaining[1]===actor && remaining[3]===actor && remaining[2]===spare[2]) return spare[1];
    const ticket=/^(\w+) (ticket|pass|voucher)$/.exec(spare[2]);
    if (ticket && spoken.endsWith(" "+(spare[1]==="spare"?"extra":"spare")+" "+ticket[2]+" for the "+ticket[1])) return spare[1];
  }
  if (/\bso\b/.test(spoken)) return;
  const updated=/^(?:the|my|our) revised (.+)$/.exec(item);
  if (updated && plainObject(updated[1]) &&
      ["new version of the","edited","updated","amended","corrected"].some(label=>spoken.includes(" "+label+" "+updated[1]+" to "))) return "revised";
  const set=/^(my|our) ([\p{L}-]+) collection$/u.exec(item);
  if (set && set[1]===owned && spoken.includes(" all the "+set[2]+"s "+actor+"'d collected")) return "collection";
}

// Check a single winner against the existing proof-checked direct accounts.
// A competing passage may explain an apparent match. It can never complete
// the requested story or take the winner's place.
export function unsupportedDetail(question:Question,active:readonly string[],selected:number,direct:readonly string[],terms:readonly ReadonlySet<string>[],source?:SelectedDetail) {
  const {ask}=question;
  const line=direct[selected], words=terms[selected];
  const roots=new Map(active.map(w=>[w,eventWord(w)]));
  const root=(w:string)=>roots.get(w)??eventWord(w);
  const equivalent=source && terms.length>1 ? transferWord(ask,source) : undefined;
  const stated=equivalent && ask.split(" ").filter(word=>word===equivalent).length===1 ? equivalent : undefined;
  const supported=(w:string)=>words.has(root(w)) || w===stated || !!source?.transaction?.includes(w);
  const has=(w:string)=>w.includes("-") ? w.split("-").every(supported) : supported(w);
  const anchors=[...new Set(roots.values())].filter(w=>words.has(w));
  const when=/\b(before|after) (.+)$/u.exec(ask);
  const order=when && eventWord(when[1]);
  const opposite=when ? eventWord(when[1]==="before"?"after":"before") : "";
  const peers=[];
  for (let index=0;index<terms.length;index++) {
    const other=terms[index];
    if (index===selected || order && words.has(order) && other.has(opposite) && !other.has(order)) continue;
    const shared=anchors.filter(w=>other.has(w));
    if (shared.length) peers.push({other,index,shared});
  }

  // A familiar setting cannot replace the action, or reverse the order of events.
  const action=/^what ([\p{L}]+) (?:me|us)\b/u.exec(ask) ??
    /\b(?:before|after) (?:i|we) ([\p{L}]+) (?:it|them)\b/u.exec(ask);
  if (action && roots.has(action[1]) && !has(action[1]) && peers.some(p=>p.other.has(root(action[1])))) return true;
  if (when && order && !words.has(order) && words.has(opposite)) {
    const scene=when[2].split(" ").map(root);
    if (peers.some(p=>p.other.has(order) && p.shared.some(w=>scene.includes(w)))) return true;
  }

  // Look for a whole disputed phrase or a shared subject plus the
  // missing detail. An unrelated occurrence of the word carries no weight.
  for (const m of ask.matchAll(nominal)) {
    const [,owner,phrase]=m;
    // A kitchen can establish which room without the literal word
    // "room". Its use on a different action cannot dispute that label.
    if (source?.check.completeEvent && owner==="which" && phrase==="room" &&
        /^(?:(?:in|inside) )?which room did /.test(eventDetailQuestion(ask)??"")) continue;
    const parts=phrase.split(/[ -]/).filter(w=>roots.has(w));
    // Avoid treating a verb between two owners as a modifier of the
    // first owner. "The names my friend gave my plants" has two objects.
    const giving=/\b(gave|told|sent|brought|showed|taught) (?:my|our|his|her|their) /.exec(phrase);
    const missing=parts.filter(w=>!has(w) && w!==giving?.[1]).map(root);
    if (!missing.length) continue;
    const present=parts.filter(has).map(root);
    const prefix=ask.slice(0,m.index);
    if (owner==="the" && /\b(?:than|like|instead of) $/.test(prefix)) continue;
    if (!present.length && parts.length===1 && /^(?:the|my|our)$/.test(owner) && !/\b(?:in|at|on) $/.test(prefix)) continue;
    if (present.length && peers.some(({index})=>(" "+direct[index]+" ").includes(" "+phrase+" "))) return true;
    // A modifier in a supporting phrase can be a paraphrase of a
    // location. One word shared with a different telling is thin
    // evidence against several independent details here.
    const setting=/\b(?:in|on|near|at) $/.test(prefix);
    if (peers.some(({other,shared})=>(!setting || anchors.length<4 || shared.length>1) && missing.some(w=>other.has(w)) && (!present.length || present.some(w=>other.has(w))) &&
        shared.some(w=>!present.includes(w)))) return true;
    // A related verb alone cannot identify a qualified possession.
    if (/^(?:my|our)$/.test(owner) && parts.some(w=>w.endsWith("ing") && has(w)) &&
        !parts.some(w=>(" "+line+" ").includes(" "+w+" "))) return true;
  }
  const similar=peers.filter(p=>p.shared.length>1);
  // An irregular past tense can already give the full verb ("chose"
  // becomes "choose"), while the regular stem drops its final e.
  if (missingActivity(question,roots,w=>words.has(w) || has(w),peers,similar.length) &&
      !(source && purchasedType(ask,source))) return true;
  // An explicit quantity describes the object itself. A setting can be
  // paraphrased, so require another shared detail before disputing it.
  const detail=/\b(?:(?:from|in|on|at|for) the |out of |(more|less) )([\p{L}-]+) ([\p{L}-]+)(?: again)?$/u.exec(ask);
  if (detail) {
    const [,quantity,modifier,noun]=detail;
    if (roots.has(modifier.split("-")[0]) && roots.has(noun) && !has(modifier) && !has(noun)) {
      if (quantity || similar.length) return true;
      const context=queryTerms(line).map(root).filter(w=>!anchors.includes(w));
      if (anchors.length<4 && peers.some(p=>context.some(w=>p.other.has(w)))) return true;
    }
  }

  // Require another shared clue before checking competing descriptions.
  if (!similar.length) return false;
  const position=/\b(above|below|behind|beside|under|inside|outside) ([\p{L}]+)\b/u.exec(ask);
  if (position && roots.has(position[1]) && roots.has(position[2]) && has(position[2]) && !has(position[1])) return true;
  const owned=/\b(?:[\p{L}]+'s|his|her|their) ([\p{L}]+) (?:before|after|once|while|ahead|as)\b/u.exec(ask);
  if (owned && roots.has(owned[1]) && !has(owned[1])) return true;
  if (roleMismatch(question,roots,line,has)) return true;
  for (const [,,modifier,noun] of ask.matchAll(qualified)) {
    if (!roots.has(noun) || !roots.has(modifier.split("-")[0]) || has(modifier) || !has(noun)) continue;
    const head=root(noun);
    const lead=[...line.matchAll(qualified)].find(m=>eventWord(m[3])===head);
    if (lead && similar.some(({other,index,shared})=>other.has(head) &&
        (shared.length>=anchors.length-1 || other.has(root(modifier))) && [...direct[index].matchAll(qualified)]
        .some(m=>m[1]===lead[1] && m[2]!==lead[2] && eventWord(m[3])===head))) return true;
  }
  return false;
}
