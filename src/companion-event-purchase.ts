import {eventWord,qualifiers,relation} from "./companion-bindings.ts";
import {hueName} from "./companion-colours.ts";
import {completedAction} from "./companion-questions.ts";
import {
  actions,article,type Check,completeReport,disavowed,plainObject,relativePeriod,simultaneous,startsWithItem,time,timeShift,timingClauses,
  unconfirmedAction,unresolved,unspecified,vagueObject,visitTiming,words,
} from "./companion-event-actions.ts";

const duration=/\b(?:time|seconds?|hours?|minutes?|days?|weeks?|months?|years?|mornings?|afternoons?|evenings?|nights?)\b/;
const price=/\b(?:\d+|less than|more than|euros?|dollars?|cents?|pounds?|bucks?|pence|price)\b/;
const cash=/\b(?:cash|money|savings|allowance|paycheck|salary|euros?|dollars?|cents?|pounds?|bucks?|pence|quid|fivers?|tenners?)$/;
const namedFunds=/\b(?:coins?|tokens?|(?:arcade|prize) tickets?|[a-z\d]+-(?:dollar|pound|euro) bill|voucher|gift card|store credit|credit(?= from returning )|money|savings|allowance|paycheck|salary|winnings|grant)(?: from [\p{L}-]+(?: [\p{L}-]+){0,4})?$/u;
const grant=/\bgrant for (?:our|my|the) (?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u;
const unpaid=/(?:^|,? (?:and|but|though|except|before|when|then) )(?:(?:my|our|the) (?:card(?: transaction)?|payment|charge|transaction) (?:was |got )?(?:declined|refused|rejected|failed)|(?:i|we) (?:never paid|didn't pay|did not pay|still owe) for (?:it|them)|(?:(?:it|that) was|they were) (?:(?:only|still) )?(?:free|unpaid|a plan))\b/;
export const purchaseCorrection=/^(?:correction|my mistake|i meant|(?:actually|sorry|no|wait),? (?:that|it|i|we)|i got that wrong)\b/;
// Keep a decimal amount in a single word through the action tokenizer.
// Compare digits as strings so neither rounding nor a partial price can match.
const currency=(s:string)=>s.replace(/\b\d{1,3}(?:,\d{3})+\b/g,n=>n.replaceAll(",",""))
  .replace(/([$£€])\s*(\d+(?:\.\d+)?)\b/g,(_,symbol,value)=>
    value+(symbol==="$"?" dollars":symbol==="£"?" pounds":" euros"))
  .replace(/\bbucks?\b/g,"dollars")
  .replace(/\b(\d+) (dollars?|euros?|pounds?) (?:and )?(\d{1,2}) (cents?|pence)\b/g,
    (sum,units,name,cents,minor)=>name.startsWith("pound")===(minor==="pence")
      ? units+"."+cents.padStart(2,"0")+" "+name : sum)
  .replace(/\b(\d+)\.(\d+)\b/g,(_,units,fraction)=>{
    const digits=fraction.replace(/0+$/,"");
    return digits ? units+"point"+digits : units;
  });

// The ordinary speech parser treats a period as a sentence boundary.
// Only a single price in the requested verb's amount slot can protect
// that period. A malformed amount cannot fall back to a topic match.
const decimal=/(?:[$£€] ?\d+\.\d{1,2}|\b\d+\.\d{1,2} (?:dollars?|bucks?|euros?|pounds?))(?=$|[ ,]|[.!?;](?: |$))/gi;
export function decimalInquiry(text:string) {
  if (!/\b(?:pay|paid|paying|spend|spent|spending) (?:exactly )?(?:[$£€]\s*)?\d+(?:(?:[.\- ]+|point)\d|,\d{1,2}\b)/i.test(text)) return;
  const ask=text.trim().replace(/\?$/,"");
  const token=ask.match(decimal)?.[0];
  if (!token || !/^[\p{L}\p{M} -]+$/u.test(ask.replace(token,"").replace(/^remind me, /i,""))) return null;
  const request=requestedPurchase(ask.toLowerCase(),"");
  if (request?.amount!==currency(token.toLowerCase())) return null;
  return {text:text.replace("."," "),amountOnly:!request.category && !request.occasion && !request.period};
}

// A decimal point can have split a direct statement in two. Rejoin
// only when every part of the original is already in the direct voice.
function priceLines(lines:readonly string[],passage:string) {
  if (/\b\d+point\d+\b/i.test(passage)) return [];
  if (!/\d\.\d/.test(passage)) return lines;
  const text=passage.normalize("NFKC").replace(/[‘’]/g,"'").toLowerCase().replace(/\s+/g," ");
  const split=(s:string)=>s.split(/[.!?;]+/).map(part=>part.trim()).filter(Boolean);
  const original=split(text);
  if (original.length!==lines.length || !original.every((line,i)=>line===lines[i])) return [];
  const priced=text.replace(decimal,currency);
  return /\d\.\d/.test(priced) ? [] : split(priced);
}

// Direct purchases often name a subtype ("a hammer" for "what tool").
// Check the head of the product or the contents of a package. Mentioning
// the subject of a book, pattern or picture does not identify the product.
const quantity=/^(?:(?:just|only|the|an?|some|my|our|single|several|few|one|two|three|four|five|six|seven|eight|nine|ten|\d+) )+/;
const contents=/^(?:(?:small|large|little|big|whole|fresh|new|old|sealed) )?(?:bags?|box(?:es)?|packs?|packets?|cartons?|crates?|jars?|tins?|cans?|bottles?|cups?|mugs?|glass(?:es)?|bowls?|plates?|trays?|flats?|baskets?|bunch(?:es)?|dozen|pairs?|sets?|yards?|met(?:er|re)s?|pounds?|kilos?|slices?|pieces?|wedges?|rolls?) of /;
const subtypes:readonly [RegExp,RegExp][]=[
  [/^prints?$/, /^(?:linocuts?|woodcuts?|engravings?|lithographs?|etchings?|screenprints?|portraits?|landscapes?|scenes?|watercolou?rs?)$/],
  [/^books?$/, /^(?:novels?|memoirs?|guides?|biograph(?:y|ies)|\w+books?)$/],
  [/^instruments?$/, /^(?:pianos?|keyboards?|guitars?|basses|banjos?|mandolins?|ukuleles?|violins?|violas?|cellos?|fiddles?|harps?|flutes?|piccolos?|clarinets?|oboes?|saxophones?|trumpets?|trombones?|tubas?|drums?|accordions?|harmonicas?)$/],
  [/^(?:spices?|seasonings?)$/, /^(?:allspice|anise|cardamom|cinnamon|cloves?|coriander|cumin|ginger|mace|nutmeg|paprika|pepper|peppercorns?|saffron|sumac|turmeric)$/],
  [/^tools?$/, /^(?:hammers?|mallets?|wrench(?:es)?|spanners?|screwdrivers?|pliers|saws?|chisels?|drills?|levels?|vises?|extractors?|sanders?|planes?|clamps?|trowels?|axes?|shovels?|rakes?)$/],
  [/^appliances?$/, /^(?:ovens?|microwaves?|fridges?|refrigerators?|freezers?|stoves?|dishwashers?|washers?|dryers?|kettles?|toasters?|mixers?|blenders?|vacuums?)$/],
  [/^(?:shoes?|footwear)$/, /^(?:boots?|sandals?|slippers?|sneakers?|trainers?|loafers?|heels?|cleats?|flats?|high-tops?|brogues?|clogs?|pumps?)$/],
  [/^(?:fabrics?|cloth)$/, /^(?:cotton|wool|silk|linen|velvet|denim|polyester|corduroy|canvas|fleece|satin|tweed|flannel|muslin|nylon|leather)$/],
  [/^plants?$/, /^(?:trees?|shrubs?|herbs?|ferns?|palms?|cacti|cactus|vines?|succulents?|seedlings?|ivy|bamboo|aloe|basil|mint|rosemary)$/],
  [/^(?:flowers?|plants?)$/, /^(?:roses?|tulips?|dais(?:y|ies)|daffodils?|lil(?:y|ies)|freesias?|carnations?|sunflowers?|orchids?|popp(?:y|ies)|irises|iris|peon(?:y|ies)|lavender)$/],
  [/^(?:drinks?|beverages?)$/, /^(?:waters?|teas?|coffees?|lattes?|juice|smoothies?|milk|sodas?|colas?|lemonade|cider|beer|wine|cocktails?|milkshakes?)$/],
  [/^(?:snacks?|food|fruits?)$/, /^(?:apples?|apricots?|nectarines?|oranges?|pears?|bananas?|peach(?:es)?|plums?|grapes?|melons?|mango(?:es)?|cherr(?:y|ies)|(?:\w+)?berr(?:y|ies))$/],
  [/^(?:snacks?|food)$/, /^(?:nuts?|peanuts?|almonds?|popcorn|crisps?|chips?|crackers?|pretzels?|biscuits?|sandwich(?:es)?|rolls?|bagels?|bars?|muffins?|candy|chocolate)$/],
  [/^(?:snacks?|desserts?|food)$/, /^cookies?$/],
  [/^(?:desserts?|food)$/, /^(?:cakes?|cupcakes?|pies?|tarts?|puddings?|mousse|sundaes?|sorbet|gelato|cobblers?|brownies?|doughnuts?|donuts?|pastr(?:y|ies))$/],
  [/^(?:pastr(?:y|ies)|desserts?|food)$/, /^(?:croissants?|danish(?:es)?|turnovers?|strudels?|eclairs?|éclairs?|tartlets?|profiteroles?)$/],
  [/^(?:soups?|food)$/, /^(?:soups?|broth|chowder|bisque|gazpacho|minestrone|ramen)$/],
  [/^(?:fish|food)$/, /^(?:salmon|trout|tuna|bass|cod|haddock|sardines?|halibut|mackerel|snapper|carp|tilapia|sole|perch|flounder)$/],
  [/^food$/, /^(?:bread|rice|noodles|pasta|pizza|burgers?|tacos?|eggs?|salads?|fish|meat|chicken|beef|pork|cheese|yogurt|vegetables?|potatoes|carrots?|tomatoes)$/],
];
// A role such as "souvenir" can describe many objects, but cannot
// identify the antecedent of a subsequent purchase of "it".
const role=/^(?:items?|objects?|things?|purchases?|orders?|products?|souvenirs?|mementos?|keepsakes?|gifts?|presents?)$/;
const productSubject=(product:string)=>product.split(/ (?:of|about|for|to|from|with|by|in|on|at|named|called|titled|using|enough|that|which) | [\p{L}-]+ (?:liked|loved|chose|wanted|wore)\b/u,1)[0];
// Strip an indirect recipient before checking the product. A generic
// gift, even with a destination or a reason, still leaves it unnamed.
function purchaseItem(text:string,recipient?:string,lead="") {
  const indirect=/^((?:my|our|the|his|her|their) (?:[\p{L}-]+ ){0,2}?([\p{L}-]+)) ((?:an?|the|some|one|two) .+)$/u.exec(text);
  if (indirect && relation.test(indirect[2])) {
    if (recipient && indirect[1]!==recipient) return "";
    text=indirect[3];
  } else if (recipient) {
    if (text.startsWith(recipient+" ")) text=text.slice(recipient.length+1);
    else if (!startsWithItem(text.split(" for ")[1]??"",recipient) &&
        (lead!=="for "+recipient || /^(?:her|him|them|myself|ourselves)\b/.test(text))) return "";
  }
  if (/^(?:what|everything|all|whatever|the (?:(?:one|only|single) )?thing) (?:that )?(?:i|we|they|she|he|my|our)\b/.test(text)) return "";
  const subject=productSubject(text.split(/ (?:because|so|yesterday|today|then)(?= |$)/,1)[0]);
  return role.test(words(subject).at(-1)??"") || /^(?:the|that|a|an) (?:new |only )?ones?$/.test(subject) ? "" : text;
}
export function categoryItem(category:string,item:string,reference=false) {
  const product=item.replace(quantity,"").replace(contents,"");
  const subject=productSubject(product);
  const head=words(subject).at(-1);
  if (!head || /\b(?:either|or)\b/.test(subject)) return false;
  if (/^board games?$/.test(category))
    return /^(?:chess|draughts|checkers|backgammon|go)(?: set| board game)?$/.test(subject);
  if (eventWord(head)===eventWord(category))
    return subject.replace(quantity,"").replace(/^(?:(?:favo[u]?rite|different|new|large|small|particular|other) )+/,"")!==head;
  if (subtypes.some(([kind,noun])=>kind.test(category) && noun.test(head))) return true;
  if (/^(?:pattern|style|design)$/.test(category)) return !!subject.match(qualifiers);
  if (/^(?:books?|novels?)$/.test(category)) return /\b(?:copy|edition|volume) of .+/.test(item);
  if (/^(?:desserts?|food)$/.test(category) && /\bice cream$/.test(subject)) return true;
  return !reference && role.test(category);
}

// Locate the scene before testing a product or a withdrawal. A weekday
// can precede the speaker, follow the item, or come after the venue.
const productDay=/\bon (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/;
const noProduct=/^(?:0+|zero|no) /;
const excludedProduct=/\b(?:0+|zero|minus|negative|no|none|nothing|but|except|without|excluding|other than|rather than|labelled|labeled|marked)\b/;
function withoutQualifier(text:string,phrase:string) {
  if (phrase && text.endsWith(" "+phrase)) return text.slice(0,-phrase.length-1);
  if (phrase && (text.startsWith(phrase+" ") || text.startsWith(phrase+", ")))
    return text.slice(phrase.length).replace(/^,? /,"");
  return text;
}
function productScene(line:string,actor:string,verb:string,location:string,timing:string) {
  const day=timing || productDay.exec(line)?.[0] || "";
  const dated=withoutQualifier(line,day);
  const at=withoutQualifier(dated,location);
  if (at===dated) return;
  const text=dated===line ? withoutQualifier(at,day) : at;
  const when=dated!==line || text!==at ? day : "";
  const denied=/^(i|we)(?:(?:'ve| have) (?:never|not)| haven't| (?:actually |definitely )?(?:never|didn't|did not)) (?:actually |ever |yet )?([a-z]+) (.+)$/.exec(text);
  const report=denied ?? /^(i|we) (?:(?:had|first|once|finally|also|recently) )?([a-z]+) (.+)$/.exec(text);
  if (!report || report[1]!==actor || eventWord(report[2])!==eventWord(verb) ||
      !denied && !completedAction(report[2])) return;
  // The item is the last capture in the clause after removing its
  // qualifiers. Its spelling can recur in the venue itself.
  const offset=line.indexOf(text)+text.length-report[3].length;
  return {when,negative:!!denied,item:report[3],offset};
}

// A named subtype may have a quantity or packaging. A denial of
// "green pears" leaves other pears alone. A denial of "any fruit"
// also applies to a box of pears.
const productName=(s:string)=>s.replace(quantity,"").replace(contents,"");
// Use noun plurals here. Verb stemming would turn “saw” into “see”.
const pluralOf=(one:string,many:string)=>many===one+"s" ||
  /(?:ch|sh|[osxz])$/.test(one) && many===one+"es" ||
  /[^aeiou]y$/.test(one) && many===one.slice(0,-1)+"ies";
function deniedProduct(description:string) {
  const item=description.replace(/^(?:any|some|an?|the|that|those) /,"").replace(/^single /,"");
  const kinds=subtypes.filter(([kind])=>kind.test(item));
  const length=item.split(" ").length;
  return (answer:string)=>{
    const tail=answer.split(" ").slice(-length).join(" ");
    return item==="anything" || item==="nothing" || item===tail || pluralOf(item,tail) || pluralOf(tail,item) ||
      kinds.some(([,noun])=>noun.test(words(productName(answer)).at(-1)??""));
  };
}

// A paired lookup needs one whole personal report. It cannot use a
// second scene or an object that merely mentions the requested product.
export function productCategory(name:string,actor:string,verb:string,location:string,timing:string) {
  const kinds=subtypes.filter(([kind])=>kind.test(name));
  if (!kinds.length) return;
  const edible=kinds.some(([kind])=>kind.test("food") || kind.test("drink"));
  const scene=(line:string)=>productScene(line,actor,verb,location,timing);
  const supports=(line:string,passage:string)=>{
    const report=scene(line);
    if (!report || report.negative || timing && report.when!==timing || !completeReport([line],passage)) return false;
    const answer=report.item,item=productName(answer);
    if (edible && /\b(?:wooden|porcelain|ceramic|cardboard)\b/.test(item) ||
        /\b(?:computer|laptop|desktop) keyboards?$/.test(item)) return false;
    const head=words(item).at(-1);
    const original=passage.normalize("NFKC").replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
    const start=original.slice(report.offset);
    return !!head && kinds.some(([,noun])=>noun.test(head)) &&
      start.toLowerCase().startsWith(answer) && !/^\p{Lu}/u.test(start) && !excludedProduct.test(answer) &&
      plainObject(item) && item===productSubject(item) && !unresolved.test(item) && !unspecified.test(item) &&
      !/\b(?:an?|my|our|the|like|shaped|some|his|her|their|model|toy|fake|artificial|imitation|plastic|replica)\b/.test(item) &&
      !/\b(?:she|he|one|near|during|before|after|while|elsewhere|somewhere|dreamt|around)\b/.test(item) &&
      !words(item).some(w=>relation.test(w));
  };
  const denies=(line:string)=>{
    // Only a direct denial can discard an earlier statement. A
    // corrected contrast can name the retracted item at the end.
    const text=line.replace(/^(?:correction|actually|sorry|no|wait)[: ,]+/,"");
    const contrast=/(?:, not| instead of| rather than) ([\p{L}-]+(?: [\p{L}-]+){0,4})$/u.exec(text);
    const base=contrast ? text.slice(0,contrast.index) : text.replace(/,? after all$/,"");
    const report=scene(base) ?? scene(base.replace(/(?:, |,? but )(?:i|we) .+$/,""));
    if (!report) return;
    const {item,when,negative}=report;
    // Require one clear negative. A double negative is ambiguous.
    const excluded=!!contrast || item==="nothing" || noProduct.test(item);
    if (negative===excluded) return;
    const rejects=deniedProduct(contrast?.[1]??item.replace(noProduct,""));
    return (claim:string)=>{
      const prior=scene(claim);
      return !!prior && (!when || prior.when===when) && rejects(prior.item);
    };
  };
  // A pear may be both fruit and a snack. Such categories cannot
  // distinguish two events at the same location by themselves.
  const distinct=(other:string)=>kinds.every(([kind])=>!kind.test(other));
  return {category:{name,distinct},supports,denies};
}

// A shade can modify the product itself. For a quantity sold by
// shade alone, require a paint measure and the buyer's swatches.
const hue=new RegExp("(?:^|[ -])"+hueName+"$");
function colouredItem(category:string,item:string,swatches:boolean) {
  const base=item.replace(quantity,"");
  const measure=/^(?:gallons?|quarts?|pints?|lit(?:er|re)s?|tins?|cans?|pots?|buckets?) of (.+)$/.exec(base);
  const product=measure?.[1]??base.replace(contents,"");
  if (/\b(?:or|either|between)\b/.test(product)) return false;
  if (product.startsWith(category+" in ")) return hue.test(product.slice(category.length+4));
  if (categoryItem(category,product,true)) return words(productSubject(product)).slice(0,-1).some(w=>hue.test(w));
  return category==="paint" && swatches && !!measure && plainObject(product) && hue.test(product);
}

// The speaker can sample a group, choose one named product, and
// then pay for a portion of it. A second option, seller, buyer or
// named product on the payment breaks that connection.
function sampledChoice(category:string,actor:string,occasion:string,lines:readonly string[]) {
  if (lines.length!==2) return;
  const place=/^(?:from|at) ((?:the|our|my) .+)$/.exec(occasion)?.[1];
  const selection=/^(i|we) (?:tried|tasted|sampled) (?:(?:all|most|some|half|several|two|three|four|five|six|\d+)(?: of)? )?(?:the )?([\p{L}-]+) (?:at|from) (.+?) and (?:chose|picked|selected|settled on|went for) (.+)$/u.exec(lines[0]);
  const payment=/^(i|we) paid (?:by weight )?for (?:a|one) (?:(?:thin|thick|large|small|single) )?(?:slice|piece|portion|serving|scoop|wedge|pound|kilo)(?: of it)?$/.exec(lines[1]);
  if (!place || !selection || selection[1]!==actor || selection[3]!==place ||
      eventWord(selection[2])!==eventWord(category) || payment?.[1]!==actor ||
      lines.some(s=>unresolved.test(s) || unspecified.test(s))) return;
  const item=selection[4].replace(article,"");
  const head=words(item).at(-1)!;
  if (!/^[\p{L}'-]+(?: [\p{L}'-]+){0,5}$/u.test(item) || /\b(?:and|or|but|another|different|one|other|it|that|for|from)\b/.test(item) ||
      !categoryItem(category,item,true) && subtypes.some(([kind,noun])=>kind.test(category) || kind.test(head) || noun.test(head))) return;
  return selection[4];
}

// A purchase by a landmark may complete a stop on the preceding
// drive or ride. Keep the direction and destination in one phrase.
function landmark(occasion:string,actor:string) {
  const place=/^by ((?:the|my|our) (?:[\p{L}-]+ ){0,3}?[\p{L}-]+)(?: on (?:the|my|our) ((?:drive|ride|trip|walk|journey) .+))?$/u.exec(occasion);
  if (!place) return;
  const route=/\bon (?:the|my|our) (?:drive|ride|trip|walk|journey) /;
  const same=(s:string)=>(" "+s.replace(/\bon (?:my|our) /g,"on the ")+" ").includes(" on the "+place[2]+" ");
  return (lines:readonly string[],i:number,rest?:string)=>{
    const line=words(lines[i]).join(" ");
    const split=rest && line.endsWith(" "+rest) ? line.length-rest.length : 0;
    const boundary=/ (?:and|but|then|because) /;
    const current=line.slice(0,split).split(boundary).at(-1)!+line.slice(split).split(boundary,1)[0];
    if (!(" "+current+" ").includes(" by "+place[1]+" ")) return false;
    if (!place[2] || same(current)) return true;
    if (timeShift(current) || route.test(current)) return false;
    const prior=words(lines[i-1]??"").join(" ");
    const stop=/^(i|we) (?:.+ and )?(?:stopped|pulled over|took a break)\b/.exec(prior);
    return stop?.[1]===actor && !unresolved.test(prior) && !timeShift(prior) && same(prior);
  };
}

// A remembered method can disambiguate otherwise identical visits.
// Require the payment, product and venue together, including after
// any permitted omission of an unrelated personal circumstance.
export function paymentReminder(ask:string) {
  const pair=/^i (?:remember|recall) paying ((?:in|with) (?:cash|coins)|by (?:credit |debit )?card)\. (what did i (?:buy|purchase|pay for) (at (?:the|my|our) .+))$/.exec(ask);
  if (!pair || !plainObject(pair[3].slice(3).replace(article,""))) return;
  const [,method,question,venue]=pair;
  const check=purchase(question);
  if (!check) return;
  const methods=method.startsWith("by ") ? [method] : ["with ","in "].map(prep=>prep+method.split(" ")[1]);
  const matches:Check=(lines,passage)=>{
    if (lines.length!==1 || unresolved.test(lines[0]) || unpaid.test(lines[0]) || !check(lines,passage)) return false;
    const action=lines[0].split(/,? (?:(?:just|right) )?(?:after|before|when|while) /,1)[0];
    return methods.some(paid=>{
      let item:string|undefined;
      const prefix="i paid "+paid+" for ";
      if (action.startsWith(prefix) && action.endsWith(" "+venue)) {
        item=action.slice(prefix.length,-venue.length-1);
      } else {
        const sale=/^i (?:bought|purchased|paid for) (.+)$/.exec(action)?.[1];
        const suffix=[" "+paid+" "+venue," "+venue+" "+paid].find(s=>sale?.endsWith(s));
        if (sale && suffix) item=sale.slice(0,-suffix.length);
      }
      if (!item || unspecified.test(item) || vagueObject.test(item)) return false;
      const parts=item.replace(article,"").split(" of ");
      return parts.length<=2 && parts.every(plainObject) && !/\b(?:after|before|when|while|for|at|by|on)\b/.test(item);
    });
  };
  return {question,matches};
}

// A short lead-in can locate a purchase, but "get" alone may refer to
// a gift, a diagnosis or a result. Require a personal payment in that
// same question, never a mention of money in an earlier conversation.
export function contextualPurchase(ask:string):Check|undefined {
  const pair=/^([^.!?;:"]{1,220})\. ([^.!?;:"]{1,220})$/.exec(ask);
  if (pair) return paymentReminder(ask)?.matches ?? purchase(pair[2],pair[1]);
}

function requestedPurchase(ask:string,setup:string) {
  if (ask.length>220 || /\b\d+point\d+\b/.test(ask)) return;
  const normalized=currency(ask);
  if (/[?!;:."]|\b(?:and|or) (?:what|where|how|when|why|who|whose|which)\b/.test(normalized)) return;
  const q=normalized.replace(/^(?:remind me|(?:(?:do|can) you|any chance you) (?:remember|recall)),? /,"")
    .replace(/^(?:can|could) you remind me,? (?=what (?:i|we) (?:paid|spent) )/,"")
    .replace(/^(?:what|which) (?:kind|type|sort) of ([\p{L}-]+) did /u,"what $1 did ")
    .replace(/^can you jog my memory about /,"what was ")
    .replace(/^what was it (?:that )?/,"what ")
    .replace(/^what was (?:the|that) (?:one |only )?([\p{L}-]+) (?:that )?/u,"what $1 ")
    .replace(/^which of (?:the|those) /,"which ")
    .replace(/^what was (my|our) purchase\b/,(_,owner)=>"what "+(owner==="my"?"i":"we")+" bought");
  const colour=/^(?:what|which) (?:colou?r|shade) (?:of )?([\p{L}-]+) did /u;
  const request=/^(?:what|which)(?: ((?!did\b)[\p{L}-]+))? (?:did )?(i|we) (?:actually |finally )?(.+)$/u.exec(q.replace(colour,"what $1 did "));
  if (!request) return;
  const [,category,actor,action]=request;
  if (category && /^(?:day|date|time|year|month|price|amount|store|shop|place|way|currency)$/.test(category)) return;
  const buying=/^(?:buy|bought|purchase|purchased|end up (?:buying|purchasing))\b/.exec(action);
  const paying=/^(?:pay for|paid for|order and pay for|ordered and paid for|pick(?:ed)? up for cash|splurg(?:e|ed) on|shell(?:ed)? out for|end up (?:paying for|shelling out for|splurging on))\b/.exec(action);
  const spending=paying ? undefined : /^(?:spend|spent|end up spending) ((?:[\p{L}\d'-]+ ){0,4}[\p{L}-]+) on\b/u.exec(action) ??
    /^(?:paid|pay|end up paying) ((?:[\p{L}\d'-]+ ){0,4}[\p{L}-]+) for\b/u.exec(action);
  // “What did I pay the florist for?” names a payee. Keep it out
  // of both the price slot and the funding phrase.
  const payee=spending && /^(?:paid|pay) the /.test(action) &&
    /^the (?:baker|florist|farmer|potter|artist|dealer|seller|vendor|trader|shopkeeper|carpenter|mechanic|tailor)$/.test(spending[1])
    ? spending[1] : undefined;
  if (spending && !payee && (!cash.test(spending[1]) && !namedFunds.test(spending[1]) || duration.test(spending[1]))) return;
  const amount=spending && price.test(spending[1]) ? spending[1].replace(/^(?:my|our|the|that|exactly) /,"") : undefined;
  const verb=buying??paying??spending;
  let occasion=verb ? action.slice(verb[0].length).trim() : "";
  let instrument="",store="";
  if (!verb) {
    if (!setup || unresolved.test(setup)) return;
    const card=/^(i|we) (?:had|got|received) (?:that|a|the) (gift card from (?:our|my|the) (?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u.exec(setup);
    const credit=/^(?:i (?:know|remember) )?(i|we) (?:spent|used|redeemed) (?:that|the|my|our) ((?:[\p{L}-]+ ){0,2}(?:voucher|gift card|store credit))( at .+)?$/u.exec(setup);
    const charge=/^i(?:'m trying to place| remember| noticed) (?:a|that|the|my) charge (?:from|at) (.+)$/.exec(setup);
    if (card?.[1]===actor && /^use it to (?:buy|purchase|pay for)$/.test(action)) {
      instrument=card[2];
    } else if (credit && credit[1]===actor && action==="get with it") {
      instrument=credit[2];
      occasion=credit[3]?.trim()??"";
    } else if (charge && actor==="i" && action.startsWith("get for ")) {
      store=charge[1].split(time,1)[0].replace(article,"");
      occasion=action.slice(4);
    } else return;
  }
  const period=relativePeriod(occasion);
  if (period) occasion=period.prefix;
  const stop=landmark(occasion,actor);
  if (occasion && !stop && !/^(?:there$|online(?: |$)|(?:at|from|off|for|on|during|before|after|when|while|in|with|using|out of|last|this) .+)/.test(occasion)) return;
  // "From" after a source of funds identifies that money, not a seller.
  const source=/\b(?:with|using|out of) (.+)$/.exec(occasion)?.[1];
  const detail=source?.split(/ (?:at|in|on|before|after|when|while|during) /,1)[0];
  const method=detail ? grant.test(detail) ? detail : detail.split(" for ",1)[0] : spending?.[1];
  if (method && method!=="money" && (namedFunds.test(method) || grant.test(method))) instrument=method.replace(/^(?:the|an?) /,"");
  if (!instrument && /^(?:using|out of) /.test(occasion)) return;
  return {category,payee,colour:colour.test(q),actor,occasion,period,stop,amount,store,instrument,
    simple:!!buying || paying?.[0]==="pay for" || paying?.[0]==="paid for",
    ordered:!!paying?.[0].startsWith("order"),byCash:!!paying?.[0].endsWith("for cash") || spending?.[1]==="cash",needsPayment:!buying};
}

// The item and buyer must survive the transition from choosing to
// paying. Only a single, named option at the requested place can
// supply “it”. This is also checked by the ordinary passage filter.
export function purchasedChoice(ask:string,lines:readonly string[],setup="") {
  const request=/^(?:what|which) ([\p{L}-]+) did (i|we) (?:pay for|buy|purchase)(?: at (.+))?$/u.exec(ask);
  if (!request || lines.length!==2 || lines.some(s=>unresolved.test(s) || unspecified.test(s))) return;
  const [,category,actor,location]=request;
  const place=location??/\bat ((?:the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,3})$/u.exec(setup)?.[1];
  const prior=/^(i|we) (?:chose|picked|selected|settled on|went (?:straight )?for) (.+?) at (.+)$/.exec(lines[0]);
  const result=/^(i|we) (?:bought|purchased|paid for) it(?: to [^,]+)?$/.exec(lines[1]);
  if (!place || !prior || prior[1]!==actor || prior[3]!==place || result?.[1]!==actor ||
      /\b(?:or|but|another|instead|different|put back)\b/.test(lines.join(" "))) return;
  const item=prior[2].replace(article,"");
  const shades=item.match(qualifiers)??[];
  const pair=shades.length===2 && item.startsWith(shades.join(" and ")+" ");
  if (item.includes(",") || item.split(" and ").length>(pair?2:1) || vagueObject.test(item) || item===category) return;
  if (categoryItem(category,item,true) && (!/^(?:pattern|design|style)$/.test(category) ||
      pair || item.endsWith(" "+category))) return prior[2];
}

const anotherSale=/\b(?:bought|purchased|paid|ordered|spent|sold)\b/;

// A description can name the one purchase. A price, appraisal,
// quantity or second sale does not tell us what was bought.
function onlyPurchase(lines:readonly string[],actor:string,venue:string) {
  if (!lines.length || lines.length>2 || lines.some(s=>unresolved.test(s) || unpaid.test(s) || disavowed.test(s)) ||
      anotherSale.test(lines[1]??"") || !plainObject(venue.slice(3).replace(article,""))) return;
  const named=/^(i|we) made (?:just |only )?one purchase (.+), ((?:an?|the) .+)$/.exec(lines[0]);
  if (named?.[1]!==actor || named[2]!==venue) return;
  const parts=named[3].split(/ (?:of|in) /);
  if (parts.length>3 || !parts.every(part=>plainObject(part.replace(article,""))) ||
      /\b(?:one|price|discount|dollars?|pounds?|euros?|money|at|from|was|were|not|or|when|while|for|by)\b/.test(named[3]) ||
      /\b(?:mistake|bargain|deal|disappointment|steal|surprise|experience|success|find|treat|reflection|lot|purchase)$/.test(parts[0])) return;
  return named[3];
}

// Only a return or redemption by the same buyer, immediately before
// “used it/them”, can identify the funding for a completed purchase.
function priorFunds(lead:string,actor:string,funds:string,instrument:string,matches:(s:string)=>boolean) {
  const redeem=/^(i|we) (?:finally )?(?:cashed in|redeemed) (.+) and$/.exec(lead);
  if (redeem?.[1]===actor && matches(redeem[2]))
    return funds===(/\b(?:tickets|tokens|coins)\b/.test(instrument) ? "them" : "it");
  const returned=/^(i|we) (?:finally )?returned (.+) for (?:store )?credit and$/.exec(lead);
  return funds==="it" && returned?.[1]===actor && plainObject(returned[2].replace(/^(?:that|this|those|these) /,"")) &&
    instrument.replace(/^store /,"")==="credit from returning "+returned[2];
}

// A named place can sit inside a relative clause or the buyer's visit.
// Require a single completed sale and no second destination in the item.
function visitItem(place:string,actor:string,category:string|undefined,before:string,rest:string) {
  const label=/^the (?:(?:one|only) )?([\p{L}-]+)(?: that)?$/u.exec(before)?.[1];
  const description=place+" was ";
  if (label && rest.startsWith(description)) {
    const item=rest.slice(description.length);
    // "A bargain" evaluates the purchase. "A cheap vase" names it.
    if ((category ? label!==category : !role.test(label)) || !/^(?:an?|the|some) /.test(item) ||
        /^the same as\b/.test(item) ||
        /^(?:(?:real|little|great|big|good|bad|huge) )*(?:bargain|mistake|deal|disappointment|expensive|cheap)$/.test(item.replace(article,""))) return "";
    return item;
  }
  if (!place.startsWith("at ")) return;
  const arrival=/^(i|we) (?:came|went|got) home from (.+?) with ((?:an?|the|some) .+?)(?: that)?$/.exec(before);
  if (arrival) return arrival[1]===actor && arrival[2]===place.slice(3) && plainObject(arrival[3].replace(article,"")) &&
    (!rest || /^for (?:\d+|[a-z-]+) (?:dollars?|euros?|pounds?|bucks?)$/.test(rest)) ? arrival[3] : "";
  const browse=/^(i|we) (?:spent (?:ages|hours|minutes|an hour|a while) looking at|looked at|browsed|compared|tried on) (.+?) (?:in|at) (.+?) but (?:all|the only thing)$/.exec(before);
  if (browse) return browse[1]===actor && plainObject(browse[2]) && browse[3]===place.slice(3) &&
    /^was (?:an?|the|some) /.test(rest) && !/\b(?:and|but|or|at|in|from|during|after|before|elsewhere|online)\b/.test(rest)
    ? rest.slice(4) : "";
}

// An agreed price alone is not a purchase. The same buyer must go on
// to buy the single item they negotiated over at the requested venue.
function negotiatedItem(venue:string,rest:string) {
  const offer=/^(?:an?|the) (?:dealer|seller|vendor|trader|shopkeeper) at (.+?) down to (?:\d+|[a-z-]+) (?:dollars?|euros?|pounds?|bucks?) for ((?:an?|the) .+) and (?:then )?(?:bought|purchased|paid for) it(?: on the spot| right there)?$/.exec(rest);
  if (offer && offer[1]===venue.slice(3) && plainObject(offer[2].replace(article,""))) return offer[2];
}

// A countdown can locate the sighting that supplied "it". Require
// the same traveler, the complete destination and a single item in
// the named place. When the countdown omits the mode of transport,
// the speaker must explicitly continue the account aboard it.
function beforeBoarding(occasion:string,actor:string) {
  const trip=/^(?:at|in) the ((?:[\p{L}-]+ ){0,2}?[\p{L}-]+) (?:(?:just|right|shortly) )?before boarding (?:the|my|our) ([\p{L}-]+) (?:for|to) (.+)$/u.exec(occasion);
  if (!trip || !plainObject(trip[1]) || !plainObject(trip[3])) return;
  const [,place,mode,destination]=trip;
  const vehicle=(s:string)=>s==="flight" || /^(?:air|aero)?plane$/.test(s) ? "plane" : s;
  return (lines:readonly string[])=>{
    const [first,next]=lines;
    const line=words(first).join(" ");
    const countdown=/^(i|we) had (?:(?:just|only) )?(?:[1-9]\d?|[a-z-]+|a few) minutes? (?:left )?(?:until|till|before) (boarding .+?) when ((?:i|we) .+)$/.exec(line);
    if (countdown && countdown[1]!==actor) return;
    const lead=/^(?:(?:just|right|shortly) )?before (boarding .+?) ((?:i|we) .+)$/.exec(line);
    const end=/^((?:i|we) .+?) (?:(?:just|right|shortly) )?before (boarding .+)$/.exec(line);
    const departure=countdown?.[2]??lead?.[1]??end?.[2];
    const action=countdown?.[3]??lead?.[2]??end?.[1];
    const route=departure && /^boarding (?:(?:the|my|our) ([\p{L}-]+) )?(?:for|to) (.+)$/u.exec(departure);
    const report=action && /^(i|we) (bought|purchased|paid for|spotted|noticed|saw|found|selected|chose) ((?:an?|the|some) .+?) (?:at|in|from) (?:the|an?) (.+)$/.exec(action);
    if (!route || route[2]!==destination || route[1] && vehicle(route[1])!==vehicle(mode) ||
        !report || report[1]!==actor || !plainObject(report[3].replace(article,""))) return;
    const [,,verb,item,site]=report;
    if (site!==place && !(site.startsWith(place+" ") &&
        /^(?:shop|bookshop|kiosk|stall|newsstand|store)$/.test(site.slice(place.length+1)))) return;
    if (anotherSale.test(verb)) return route[1] && !anotherSale.test(next??"") ? item : undefined;
    const sale=/^(i|we) (?:bought|purchased|paid for) it(?: and (.+) on (?:the|my|our) ([\p{L}-]+))?$/u.exec(next??"");
    if (!sale || sale[1]!==actor || (sale[3] ? vehicle(sale[3])!==vehicle(mode) : !route[1])) return;
    if (sale[2] && (!completedAction(words(sale[2])[0]) || timeShift(sale[2]) ||
        /\b(?:then|another|but|or|i|we|they|he|she)\b/.test(sale[2]))) return;
    return item;
  };
}

// "When Jo's tent tore, I looked for a replacement. I bought her ...".
// Link the beneficiary to the owner only across a single shopping
// action. A pronoun without a named owner cannot make this connection.
function giftForOwner(occasion:string,actor:string) {
  const gift=/^for ((?:(?:my|our|the) )?[\p{L}-]+) (when|after|before|while) (her|his|their) ((?:[\p{L}-]+ ){0,5}[\p{L}-]+)$/u.exec(occasion);
  if (!gift || !plainObject(gift[1]) || unspecified.test(gift[1])) return;
  const [,person,link,owner,event]=gift;
  const named=link+" "+person+"'s "+event,pronoun=link+" "+owner+" "+event;
  const recipient=owner==="her"?"her":owner==="his"?"him":"them";
  return (lines:readonly string[])=>{
    const first=words(lines[0]).join(" ");
    const stated=[named,pronoun].find(s=>first.startsWith(s+" ") || first.endsWith(" "+s));
    if (!stated) return;
    const main=first.startsWith(stated+" ") ? first.slice(stated.length+1) : first.slice(0,-stated.length-1);
    const search=/^(i|we) (?:(?:went|started|began|spent (?:an?|the) [\p{L}-]+) (?:shopping|looking|searching)|shopped|looked|searched) for (.+)$/u.exec(main);
    if (search) {
      if (search[1]!==actor || !/^(?:an?|the|something|one)\b/.test(search[2]) || timeShift(search[2]) ||
          words(search[2]).some(w=>relation.test(w)) || /\b(?:and|or|but|with|for|her|his|their|another|someone|somebody)\b|'s\b/.test(search[2])) return;
    } else if (anotherSale.test(lines[1]??"")) return;
    const sale=/^(i|we) (?:bought|purchased|paid for) (.+)$/.exec(search ? lines[1]??"" : main);
    if (!sale || sale[1]!==actor) return;
    for (const who of stated===named?[person,recipient]:[person]) {
      const item=sale[2].startsWith(who+" ") ? sale[2].slice(who.length+1) :
        sale[2].endsWith(" for "+who) ? sale[2].slice(0,-who.length-5) : "";
      if (/^(?:an?|the|some) /.test(item) && !timeShift(item) &&
          !/\b(?:following|when|while|for|but|and|or|other|another)\b/.test(item)) return item;
    }
  };
}

// "I got lost at the market" and "I paid to get in" can match every
// place word. Require some indication of what the speaker bought.
// Keep coordinated visits and purchases, and the seller's perspective.
export function purchase(q:string,setup=""):Check|undefined {
  const request=requestedPurchase(q,setup);
  if (!request) return;
  const {category,colour,actor,occasion,period,stop,amount,store,instrument,ordered,byCash,needsPayment}=request;
  const reference=request.simple && !period && !instrument && !setup &&
    (beforeBoarding(occasion,actor) ?? giftForOwner(occasion,actor));
  // "From the artist at the fair" and "at the fair from the artist"
  // constrain the same sale, independent of the order of the phrases.
  // Keep "while Mom was in class" intact. "In class" names her
  // activity. It does not locate the buyer in a place called Class.
  const concurrent=/\b(?:while|when) (?:(?:my|our|the) )?[\p{L}-]+ (?:was|were) in [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.exec(occasion);
  // The purpose of a grant and the origin of a credit belong to
  // the payment source. They cannot qualify a different purchase.
  const parts=occasion.slice(0,concurrent?.index).trim().split(/ (?=(?:while|when|during|after|before|with|using|out of|for|from|at|in|on|over|last|this) )/);
  // A point of departure qualifies the journey itself.
  const way=parts.findIndex(p=>/^on (?:the|my|our) way\b/.test(p));
  if (way>=0 && parts[way+1]?.startsWith("from ")) parts.splice(way,2,parts[way]+" "+parts[way+1]);
  const venue=parts.find(p=>p.startsWith("at "));
  const singleItem=category==="thing" && venue===occasion && !period && !instrument && !setup && request.simple;
  const online=/^online\b/.test(occasion);
  const target=venue ?? parts[0];
  const together=simultaneous(target);
  const ride=/^(on (?:the|my|our) (?:bus|train|ferry|tram|boat|coach|taxi|plane)) (?:ride|trip|journey) (home|back|out)$/.exec(target);
  const also=parts.filter(p=>p!==target && /^(?:while|when|during|after|before|on|in|last|this) /.test(p)).map(p=>{
    const together=simultaneous(p);
    // A second, enclosing venue can take either "at" or "in".
    if (!venue || !/^in (?:the|my|our) /.test(p)) return together;
    return (lines:readonly string[],i:number,rest?:string)=>together(lines,i,rest) ||
      !rest?.includes(" in ") && (" "+words(lines[i]).join(" ")+" ").includes(" at "+p.slice(3)+" ");
  });
  const requestedFor=parts.find(p=>p.startsWith("for ") && !instrument.endsWith(" "+p))?.slice(4);
  const purpose=requestedFor && /^(?:the|my|our) /.test(requestedFor) ? requestedFor.replace(article,"") : undefined;
  const recipient=!reference && purpose && relation.test(words(purpose).at(-1)!) ? requestedFor : undefined;
  const location=parts.find(p=>/^in [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(p) &&
    !article.test(p.slice(3)) && !timeShift(p));
  const stay=location && /^(?:on|during) (?:my|our|the) (?:first|last|second|third) (?:day|evening|morning|night) in [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(occasion);
  // "On the way home from work" gives an origin, not a supplier.
  const seller=parts.find((p,i)=>/^(?:from|off) /.test(p) && parts.slice(0,i).every(part=>/^(?:at|for) /.test(part)))
    ?.replace(/^(?:from|off) /,"").replace(article,"");
  const vendor=(s:string)=>!seller || startsWithItem(s.replace(article,""),seller);
  const storefront=!!seller && !venue && /\b(?:shop|store|bookshop|bookstore|kiosk|stall|newsstand)$/.test(seller);
  const winnings=/^(?:(my|our) )?([\p{L}-]+(?: [\p{L}-]+){0,2}) winnings$/u.exec(instrument);
  const funding=[instrument];
  if (winnings && (!winnings[1] || winnings[1]===(actor==="i"?"my":"our")))
    funding.push("money "+actor+" won in the "+winnings[2]);
  const matchingFunds=(s:string)=>{
    const card=/^(?:the |a )?gift card (i|we) (?:got|received) (?:at|for) (.+)$/.exec(s);
    if (card) return card[1]===actor && instrument==="gift card from "+card[2];
    const cost=s.replace(/ at (?:an?|the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,3}$/u,"")
      .replace(/^the (?:whole|entire) (?=.+(?:voucher|gift card|store credit)$)/,"the ");
    return funding.includes(cost) || funding.includes(cost.replace(article,""));
  };
  // Only the price slot can supply an amount. "Paid the baker $5"
  // has a payee, but "spent less than $5" has a qualified cost.
  const samePrice=(s:string,payee=false)=>{
    if (!amount) return true;
    const cost=currency(s).trim().split(/ (?:at|from|during|before|after|when|while|on|last|this|using|in cash|by card|with (?:my|our|the) card)\b/,1)[0];
    if (cost.replace(/^exactly /,"")===amount) return true;
    if (!payee || !cost.endsWith(" "+amount)) return false;
    const who=cost.slice(0,-amount.length-1);
    return !price.test(who) && !/\b(?:about|around|roughly|nearly|almost|approximately|over|under|at least|at most)\b/.test(who) &&
      (seller ? vendor(who) : /^(?:the|my|our) (?:[\p{L}-]+ ){0,2}[\p{L}-]+$/u.test(who));
  };
  const known=new Set(words(setup).map(eventWord));
  const generic=/^(?:(?:some|one|new|different|other) )+/;
  const merchandise=(s:string,usedAs?:string,lead?:string)=>{
    if (period) s=relativePeriod(s)?.prefix??s;
    if (stop) s=s.split(" by ",1)[0];
    if (ride && (s===target.slice(3) || s===ride[1].slice(3)+" "+ride[2])) return false;
    if (instrument || request.payee) {
      if (instrument) s=s.split(/ (?:with|using|out of) /,1)[0];
      if (/\b(?:or|either)\b/.test(s) || /\b(?:prize|reward|one)s?$/.test(productSubject(s))) return false;
    }
    s=purchaseItem(s,recipient,lead);
    const intended=/\bfor (?:the|my|our|her|his|their) (.+)$/.exec(s)?.[1];
    if (purpose && (intended ? !startsWithItem(intended,purpose) : colour)) return false;
    const item=s.split(time,1)[0].split(/ (?:from|off) /,1)[0];
    if (/^(?:(?:the|that|a|one|only|single|new|different|other) )*(?:one|ones|things?|items?|objects?|purchases?)$/.test(item)) return false;
    if (!item || item.replace(article,"")===purpose || vagueObject.test(item) || unspecified.test(item) ||
        /^(?:access|entry|admission)\b/.test(item.replace(article,"")) ||
        /^(?:one|some|stuff|more|things?|a bunch|a pair)$|^(?:it|them|at|from|in|on|for|to|as|by|when|where|during|before|after|the (?:one|only) thing)\b/.test(item)) return false;
    // "I bought the tickets" repeats the category. "Tickets for
    // the evening ferry" can identify them.
    if (!category) return true;
    if (colour) return colouredItem(category,item,usedAs==="paint");
    const [name,link,...detail]=s.replace(article,"").replace(generic,"").split(" ");
    if (known.size && words(item.replace(article,"").replace(generic,"").split(/ to (?:take|bring|use|keep|give) /,1)[0])
        .every(w=>known.has(eventWord(w)))) return false;
    if (eventWord(name)!==eventWord(category)) return !!usedAs && eventWord(usedAs)===eventWord(category) || categoryItem(category,item);
    if (link==="for" && requestedFor && startsWithItem(detail.join(" ").replace(article,""),requestedFor.replace(article,""))) return false;
    if (link==="to" && /^(?:take|bring|use|keep|give)$/.test(detail[0])) return false;
    return detail.length>0 && (/^(?:of|about|to|called|by|with|named)$/.test(link) ||
      link==="for" && !price.test(detail.join(" ").split(time,1)[0]));
  };
  return (direct,passage)=>{
    if (direct.some(s=>purchaseCorrection.test(s) || s.split(", ").slice(1).some(t=>purchaseCorrection.test(t)))) return false;
    if ((instrument || request.payee || period?.named) && direct.some(s=>disavowed.test(s) ||
        /\b(?:i|we) (?:later )?(?:realized|found out) (?:it was|they were) (?:free|unpaid|a gift)\b/.test(s))) return false;
    if (reference) {
      if (!direct.length || direct.length>2 || direct.some(s=>unresolved.test(s) || disavowed.test(s) || unpaid.test(s))) return false;
      const item=reference(direct);
      return !!item && merchandise(item);
    }
    const lines=amount ? priceLines(direct,passage) : direct;
    const swatches=colour && category==="paint" && lines.length===2 && lines[0].startsWith(actor+" ") &&
      /\b(?:swatches|colou?r chips|paint samples)\b/.test(lines[0]) && !unresolved.test(lines[0]) &&
      !anotherSale.test(lines[0]) && !timeShift(lines[1]);
    const here=venue ? lines.map(s=>(" "+words(s).join(" ")+" ").includes(" "+venue.slice(3)+" ")) : [];
    if ((amount || period) && venue && !here.some(Boolean)) return false;
    // "Went to the market and bought ..." can supply a shared scene.
    // An explicit "at ..." on the purchase still takes precedence.
    const sameScene=(i:number,rest?:string)=>{
      // A visit can set up a purchase in the next sentence. An
      // independent payment, departure or someone else's visit cannot.
      let intro=swatches && i===1 ? lines[0] : undefined;
      // A later activity may have its own venue. Never take that
      // location for an earlier purchase in the same sentence.
      if (venue && rest && (" "+rest+" ").includes(" "+venue+" ")) {
        const [tail]=timingClauses(lines[i],rest);
        if (!(" "+tail+" ").includes(" "+venue+" ")) return false;
      }
      if (venue && !here[i] && here.some(Boolean) && !purchasedChoice(q,lines,setup)) {
        const prior=lines[i-1]??"";
        if (!here[i-1] || /\b(?:ordered|paid|spent|purchased|bought|sold|charged|left|leaving|departed|exited)\b/.test(prior) ||
            !words(prior).includes(actor) && /\b(?:he|she|they|i|we|went|visited|met|stopped)\b/.test(prior)) return false;
        if (also.length) intro??=visitTiming(actor,venue.slice(3),prior,lines[i]);
      }
      if (venue && rest && !(" "+rest+" ").includes(" "+venue+" ")) {
        // A destination is not the place where a ticket was bought.
        // A later purchase on the return journey has its own setting.
        if ((" "+rest+" ").includes(" to "+venue.slice(3)+" ") ||
            /\bon (?:the|my|our) (?:way|journey|trip|\w+ home)\b/.test(rest)) return false;
      }
      if ((needsPayment || instrument) && (unpaid.test(lines[i]) || unpaid.test(lines[i+1]??""))) return false;
      if (concurrent) {
        const [tail,lead]=timingClauses(lines[i],rest);
        if (!lead.startsWith(concurrent[0]+" "+actor+" ") && !tail.endsWith(" "+concurrent[0])) return false;
      }
      if (stay) {
        const [tail,lead]=timingClauses(lines[i],rest);
        if (lead.startsWith(occasion+" "+actor+" ") || tail.endsWith(" "+occasion)) return true;
        // A change of date or city ends the visit. Only an immediate
        // purchase by the same visitor can inherit the introduction.
        const prior=lines[i-1];
        return !!prior && prior.startsWith(actor+" ") && (" "+prior+" ").includes(" "+occasion+" ") &&
          !unresolved.test(prior) && !anotherSale.test(prior) && !/\b(?:left|departed|to|before|after|then|later)\b/.test(prior) &&
          lines[i].startsWith(actor+" ") && !timeShift(lines[i]) && !/\b(?:in|on|from|to|next|following|another|back|returned)\b/.test(lines[i]);
      }
      if (location) {
        const [tail,lead]=timingClauses(lines[i],rest);
        const place=/^(.+?) in (.+)$/.exec(tail);
        if (place) {
          if (!startsWithItem(place[2],location.slice(3)) || /\b(?:and|to|before|after|when|while)\b/.test(place[1])) return false;
        } else if (![lead,tail].some(c=>c.startsWith(location+" "+actor+" "))) return false;
      }
      if (store && !words(lines[i]).join(" ").split(/\b(?:at|from|into|paid) /).slice(1).some(s=>startsWithItem(s.replace(article,""),store)) ||
          period && !period.matches(lines[i],rest) || stop && !stop(lines,i,rest) ||
          !also.every(test=>test(lines,i,rest) || intro && test([intro],0))) return false;
      if (ride) {
        const [tail,lead]=timingClauses(lines[i],rest);
        return [target,ride[1]+" "+ride[2]].some(trip=>tail.includes(" on ") ?
          tail.endsWith(" "+trip) && !/\b(?:to|and|but|after|before|for|while|when)\b/.test(tail) :
          lead.startsWith(trip+" "+actor+" ") && !/\b(?:before|after|elsewhere)\b/.test(tail));
      }
      if (target.startsWith("for ") || together(lines,i,rest) || !venue && intro && together([intro],0)) return true;
      return !!rest && !!venue && !rest.includes(" at ") && lines[i].includes("to "+venue.slice(3));
    };
    if (singleItem) {
      const item=onlyPurchase(lines,actor,occasion);
      if (item) return merchandise(item);
    }
    // A single allocation can supply "it" only when the buyer explicitly
    // completes that purchase in the very next statement.
    if (instrument && request.simple && !period && !setup && occasion.startsWith("with ") &&
        matchingFunds(occasion.slice(5)) && !venue && !seller && !also.length && lines.length===2 &&
        !lines.some(s=>unresolved.test(s) || disavowed.test(s) || unpaid.test(s))) {
      const allocation=/^(.+?) went (?:straight )?towards? ((?:an?|the) .+)$/.exec(lines[0]);
      const receipt=/^(i|we) (?:bought|purchased|paid for) it(?: from ((?:an?|the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,2}(?: who .+)?))?$/u.exec(lines[1]);
      if (allocation && receipt?.[1]===actor && allocation[1].replace(/^(?:the|an?) /,"")===instrument &&
          plainObject(allocation[2].replace(article,"")) && !anotherSale.test(receipt[2]??"") &&
          merchandise(allocation[2])) return true;
    }
    // Money put into a machine and an item dispensed in return.
    // A separate visit or somebody else's winnings do not qualify.
    if (instrument && /\b(?:coins?|tokens?)$/.test(instrument) && !seller && lines.some((line,i)=>{
      const machine=/^(i|we) (?:fed|put|dropped) (.+?) (?:in|into) ([^,]+?) and got (.+)$/.exec(line);
      return !!machine && machine[1]===actor && machine[2].replace(/^(?:the|an?) /,"")===instrument &&
        !/\b(?:and|but|then|while)\b/.test(machine[3]) && !unresolved.test(line) && !disavowed.test(lines[i+1]??"") &&
        sameScene(i,machine[4]) && merchandise(machine[4]);
    })) return true;
    const paid=(i:number,clause:string,from?:string)=>{
      const payment=/\bfor (.+)$/.exec(clause);
      if (!payment || clause.startsWith("to ") || !merchandise(payment[1]) || !samePrice(clause.slice(0,payment.index),true)) return false;
      if (request.payee) return clause.slice(0,payment.index).trim()===request.payee;
      if (!seller) return true;
      const payee=clause.slice(0,payment.index).trim();
      if (payee && !price.test(payee)) return vendor(payee);
      if (from) return true;
      // A choice at a named stall can explain a later payment for
      // that item. Do not carry its seller to a different purchase.
      const prior=lines[i-1];
      const choice=prior && /^(i|we) (?:chose|picked|selected|settled on) (.+?) at (.+)$/.exec(prior);
      return !!choice && choice[1]===actor && !unresolved.test(prior) && !/\b(?:at|from) /.test(lines[i]) && vendor(choice[3]) &&
        startsWithItem(payment[1].replace(article,""),choice[2].replace(article,""));
    };
    // Keep the subject, item and modifiers together when reading
    // compound purchase verbs. Plans and attempts do not qualify.
    const reports=lines.map(line=>currency(line)
      .replace(/\b(?:(?:still )?managed to (?:buy|purchase)|(?:ended up|remember(?:ed)?) (?:buying|purchasing))\b/g,"bought")
      .replace(/\b(splurged on|shelled out for) /g,"paid for ")
      .replace(/\bblew (?=.+? (?:savings|money|allowance|paycheck|salary) on )/g,"spent ")
      .replace(/\b((?:tried|sampled|tested|compared|inspected|rolled out) [^,]+?) before (?:buying|purchasing) /g,"$1 and bought "));
    // An order need not have been paid. Accept a direct payment in
    // the same clause or a separate receipt with the same payer.
    const settled=(i:number,item:string)=>{
      const object=item.replace(/^up /,"").split(time,1)[0].split(" from ",1)[0].replace(article,"");
      return actions(lines.slice(i,i+2),actor,"pay").some(({own,rest,before,lead,i:offset})=>{
        // A newly introduced action or place can change the transaction.
        // Only a direct continuation can leave the object implicit.
        if (!own || unresolved.test(rest) || offset && (before || !/^(?:i|we)(?: (?:had|then|just|also|finally))*$/.test(lead))) return false;
        const place=/(?:^| )(at|from) (.+)$/.exec(rest);
        if (place) {
          if (venue?.slice(3)!==place[2] && seller!==place[2].replace(article,"") &&
              !(" "+item+" ").includes(" "+place[1]+" "+place[2]+" ")) return false;
          rest=rest.slice(0,place.index);
        }
        const method=/(?:^| )(?:(?:in|with|by) (?:my |our |the )?)?(cash|(?:credit |debit )?card)(?= |$)/.exec(rest);
        if (byCash && method?.[1]!=="cash") return false;
        if (method) {
          rest=rest.replace(method[0],"").trim();
          // Details about where the money came from or the change
          // returned can elaborate the payment without naming an item.
          if (!/\b(?:for|to|paid|bought|spent|ordered)\b/.test(rest) &&
              /^(?:(?:that |which )?(?:i|we)(?:'d| had) [\p{L}-]+(?: |$)|and (?:got|received|kept) .*\bchange$)/u.test(rest)) return true;
        }
        return !rest || /^for (?:it|them)$/.test(rest) || !!object && rest==="for the "+object;
      });
    };
    const simple=request.simple && !period && !instrument && !setup;
    if (simple && venue && !seller && !purpose && !online && actions(reports,actor,"talk").some(({own,i,rest})=>{
      const agreed=own && negotiatedItem(venue,rest);
      return !!agreed && !unresolved.test(rest) && sameScene(i,rest) && merchandise(agreed);
    })) return true;
    const verbs=request.payee ? ["pay"] : ordered ? ["order"] : ["buy","purchase","order","pay","pick","spend","get","win","like","love","treat","put"];
    if (instrument && !request.payee) verbs.push("cash","use","redeem");
    if (verbs.some(verb=>actions(reports,actor,verb).some(({own,i,rest,before,lead})=>{
      if (!own || unresolved.test(rest)) return false;
      if (simple && (verb==="buy" || verb==="purchase") && (venue || location) && target===occasion) {
        const item=visitItem(target,actor,category,before,rest);
        if (item!==undefined) return !!item && !unpaid.test(lines[i]) && !unpaid.test(lines[i+1]??"") &&
          !anotherSale.test(item) && merchandise(item);
      }
      if (!sameScene(i,rest)) return false;
      const prepaid=verb==="order" && rest.startsWith("and paid for ");
      const clause=(prepaid ? rest.slice("and paid for ".length) : rest).split(/ (?:and|then|while|but|because) /,1)[0];
      if (online && !/\bonline\b/.test(clause)) return false;
      // The payment itself has to locate the transaction. A place
      // mentioned after "while" can belong to a different customer.
      if (venue && (request.payee || instrument || period?.named)) {
        const there=/\bat .+$/.exec(clause.split(/ (?:after|before|when|while|during|so) /,1)[0])?.[0];
        const place=there && period ? relativePeriod(there)?.prefix??there : there;
        if (place ? !startsWithItem(place,venue) : before!==venue) return false;
      }
      // A purpose on an independent earlier action does not identify
      // the purchase. A fronted "for the garden, I bought ..." can.
      if (purpose && !clause.includes(purpose) && /\b(?:i|we) .+ for (?:my|our|the) .+ (?:and|but|then)\b/.test(lead) &&
          (" "+lead+" ").includes(" "+purpose+" ")) return false;
      // A purchase "at the bookshop" can name the seller. A separate
      // vendor, a destination or a place near the shop cannot.
      const counter=storefront && /^(?:buy|purchase|pay)$/.test(verb) &&
        /^(.+?) (?:at|in) (?:the )?(.+)$/.exec(clause);
      const shop=counter && counter[2]===seller &&
        !/\b(?:to|for|from|off|near|outside|before|after|while|when)\b| (?:made|sold)$/.test(counter[1].replace(/^for /,""));
      const from=/(?:^| )(?:from|off) (.+)$/.exec(clause)?.[1] ?? (shop?seller:undefined);
      if (from && !vendor(from)) {
        // "My aunt was leaving, so I bought it off her." Require the
        // named subject of the same sentence, with no competing actor.
        const other=before.replace(article,"");
        if (!seller || !/^(?:her|him|them)$/.test(from) || !other.startsWith(seller+" ") ||
            !/^(?:was|were|had) [\p{L}-]+(?: [\p{L}-]+)? so$/u.test(other.slice(seller.length+1))) return false;
      }
      if (seller && from && (/\b(?:on (?:the|my|our) (?:way|trip|journey)|after|before|while|when|returning|coming|travell?ing|away)\b/.test(clause.split(" from ",1)[0]) ||
          /\bfrom .+ to (?:the|my|our|an?) /.test(clause))) return false;
      if (byCash && (/\b(?:by|with) (?:my |our |the )?(?:credit |debit )?card\b/.test(clause) ||
          !/\b(?:in|for|with) cash\b|^cash for\b/.test(clause) && !settled(i,clause))) return false;
      if (amount && verb!=="pay" && verb!=="spend" && !samePrice(clause.split(" for ")[1]??"")) return false;
      if (instrument) {
        if (seller && !from && verb!=="pay") return false;
        // An incidental “using” or unpaid order is not a receipt.
        if (verb==="use" && words(reports[i]).at(-words(rest).length-1)!=="used" ||
            verb==="order" && !prepaid && !settled(i,clause)) return false;
        if (verb==="spend") {
          const [cost,item]=clause.split(" on ",2);
          return !!item && matchingFunds(cost) && merchandise(item);
        }
        if (/^(?:cash|use|redeem)$/.test(verb)) {
          const item=/\bto (?:buy|purchase|order|pay for) (.+)$/.exec(clause) ?? /\bfor (.+)$/.exec(clause);
          if (!item || !merchandise(item[1]) || needsPayment && item[0].startsWith("to order ")) return false;
          const funds=clause.slice(0,item.index).trim().replace(/^in /,"");
          if (matchingFunds(funds)) return true;
          return verb==="use" && /^to (?:buy|purchase|pay for) /.test(item[0]) &&
            priorFunds(lead,actor,funds,instrument,matchingFunds);
        }
        const method=/^(.+?) (?:with|using|out of) (.+)$/.exec(clause);
        if (!method || /\b(?:after|before|when|while)\b/.test(method[1]) || !matchingFunds(method[2])) return false;
      }
      if (i===1 && /^(?:for )?it\b/.test(clause)) {
        const choice=purchasedChoice(q,lines,setup);
        return !!choice && merchandise(choice);
      }
      if (verb==="pay") {
        const sampled=i===1 && category && request.simple && !setup && sampledChoice(category,actor,occasion,lines);
        return sampled ? merchandise(sampled,category) : paid(i,clause,from);
      }
      if (seller && !from) return false;
      if (verb==="win") return (!needsPayment || settled(i,clause)) && merchandise(/^the bidding on (.+)$/.exec(clause)?.[1]??"");
      if (verb==="like" || verb==="love") {
        const item=/^(.+) enough to (?:buy|purchase) (?:it|them)(?: at .+)?$/.exec(clause)?.[1];
        if (!item) return false;
        // A title can name many kinds of work. Require the same buyer
        // to go on playing it, not merely to have tried it in the shop.
        const game=/^ and (?:then )?played (?:it\b|(?:another|[\w-]+ more) rounds?\b)/.test(rest.slice(clause.length)) &&
          [...passage.matchAll(/\b(?:liked|loved) (\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+){0,4}) enough to /gu)]
            .some(m=>m[1].toLowerCase()===item);
        return merchandise(item,game ? "game" : undefined);
      }
      if (verb==="put") {
        const item=/^(.+) on (?:my|our) (?:credit |debit )?card\b/.exec(clause)?.[1];
        return !!item && merchandise(item);
      }
      if (verb==="treat") {
        const treat=/^(myself|ourselves) to (.+)$/.exec(clause);
        const expense=/^(i|we) spent (.+) on it\b/.exec(lines[i+1]??"");
        return !!treat && treat[1]===(actor==="i"?"myself":"ourselves") && merchandise(treat[2]) &&
          !!expense && expense[1]===actor && cash.test(expense[2]) && !unresolved.test(expense[0]);
      }
      // “Spent” can measure time and “got” can describe a condition.
      if (verb==="spend") {
        const [cost,item]=clause.split(" on ",2);
        return !!item && samePrice(cost) && !duration.test(cost) && (cash.test(cost) || price.test(cost)) && merchandise(item);
      }
      if (needsPayment && !byCash && !prepaid && (verb==="order" || verb==="pick") && !settled(i,clause)) return false;
      if (verb==="get" && !price.test(clause.split(" for ")[1]??"") &&
          !/\b(?:on sale|half (?:off|price)|at a discount)\b/.test(clause)) return false;
      if (verb==="order" && /\bto [a-z]+ /.test(clause)) return false;
      if (verb==="pick" && (!/\bup\b/.test(clause) || words(clause.split(time,1)[0]).some(w=>relation.test(w)) ||
          /\b(?:dropped|lost|left|forgot|found)\b/.test(clause))) return false;
      if ((verb==="pick" || verb==="get") && (/\bfree\b/.test(clause) || duration.test(clause.split(" for ")[1]??""))) return false;
      const object=clause.replace(/^up(?: |$)/,"").replace(/^was (?=an? |the )/,"");
      if (object && !/^(?:at|from|for|during|on|before|after)\b/.test(object)) {
        // A named blend can be described by its ingredients. Link the
        // package to a direct account of brewing it in the next line.
        const brewed=/^(i|we) (?:brewed|steeped) it\b/.exec(lines[i+1]??"");
        const packageName=object.replace(quantity,"");
        const blend=brewed?.[1]===actor && (known.has("tea") || known.has("coffee")) &&
          contents.test(packageName) && !/^(?:tea|coffee|blend)\b/.test(packageName.replace(contents,"")) && !unresolved.test(lines[i+1]);
        return merchandise(object,blend ? "blend" : swatches && i===1 ? "paint" : undefined,before);
      }
      // In "the vase I bought at the fair" the object precedes the buyer.
      const noun=/\b(?:an?|the|some) (?:[\p{L}-]+ ){0,4}[\p{L}-]+$/u.exec(before.replace(/ (?:that|which)$/,""))?.[0];
      return !!noun && !/\b(?:what|who|where|when|why|how)\b/.test(noun) && !q.includes(noun) && merchandise(noun);
    }))) return true;
    if (ordered || instrument || byCash || online || request.payee) return false;
    const me=actor==="i"?"me":"us";
    return lines.some((line,i)=>{
      const sale=/\bsold (me|us) (.+)/.exec(line);
      if (disavowed.test(lines[i+1]??"") || !sameScene(i,sale?.[2])) return false;
      if (sale && sale[1]===me && samePrice(sale[2].split(" for ")[1]??"") && !unresolved.test(line)) {
        const subject=words(line.slice(0,sale.index)).join(" ");
        return !unconfirmedAction(subject) && !/\b(?:asked|what|who|how|why|said|thought|heard|believed)\b/.test(subject) &&
          !/^(?:short|out|down the river|on|up)(?: |$)/.test(sale[2]) &&
          vendor(venue && subject.startsWith(venue+" ") ? subject.slice(venue.length+1) : subject) &&
          merchandise(sale[2].split(/ (?:and|then|while|but|because) /,1)[0]);
      }
      if (!vendor(/\bfrom (.+)$/.exec(line)?.[1]??"")) return false;
      const cost=/^(.+?)(?: that)? (?:cost|set(?= (?:me|us) back )) (me|us) (?:back )?(.+)$/.exec(line);
      if (cost && cost[2]===me) {
        const paid=cost[3].split(time,1)[0];
        return samePrice(paid) && price.test(paid) && !duration.test(paid) &&
          !unresolved.test(line.replace(/( than .+) would have(?: cost)?$/,"$1")) && merchandise(cost[1]);
      }
      if (amount || unresolved.test(line) || /\bfree\b/.test(line)) return false;
      const item=/\b(i|we) (?:came home with|took home|went home with|brought home) (.+)/.exec(line);
      if (!needsPayment && item && item[1]===actor && !/\b(?:gift|present|sample|prize) from\b/.test(item[2]))
        return merchandise(item[2]);
      const named=/\b(my|our) (?:(?:only|big|biggest) )?purchase\b.*\bwas (.+)$/.exec(line);
      return !!named && named[1]===(actor==="i"?"my":"our") && article.test(named[2]) && merchandise(named[2]);
    });
  };
}
