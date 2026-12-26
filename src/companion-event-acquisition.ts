import {relation} from "./companion-bindings.ts";
import {familyName} from "./companion-continuity.ts";
import {normalizeVoice} from "./companion-contract.ts";
import {actions,article,type Check,disavowed,plainObject,relativePeriod,unresolved,unspecified,vagueObject,words} from "./companion-event-actions.ts";
import {categoryItem,purchaseCorrection} from "./companion-event-purchase.ts";

// "Get" can describe a prize, an illness or a result. Only open this
// check at a named outlet or with a recipient and a gift occasion.
const outlet=/(?:^| )(?:shop|store|market|supermarket|bakery|deli|florist|pharmacy|bookshop|bookstore|stall|stand|auction|swap|sale|kiosk|vending machine|cafe|café|restaurant|nursery|gas station|petrol station)$/;
const occasion=/^(?:((?:(?:my|our) )?[\p{L}-]+) )?(?:for|as) (?:an? )?(?:((?:(?:the|our|my) )?[\p{L}-]+(?:'s|s')|his|her|their|my|our) )?(birthday|retirement|graduation|wedding|anniversary|promotion|christmas)(?: (?:gift|present))?$/u;
function requestedGift(actor:string,tail:string) {
  const match=occasion.exec(tail);
  if (!match || unspecified.test(tail)) return;
  const [,person,owner,event]=match;
  if (person && /^(?:myself|ourselves)$/.test(person) && person!==(actor==="i"?"myself":"ourselves")) return;
  if (!person && !owner?.includes("'")) return;
  const target=person??owner.replace(/'s?$/,"");
  const label=owner ? owner+" "+event : event;
  return (item:string,details:string[])=>{
    const indirect=item.startsWith(target+" ");
    if (person && !indirect && !details.includes("for "+target)) return;
    const occasion=details.find(s=>s==="for "+label || s==="as a "+label+" gift" || s==="as a "+label+" present");
    if (!occasion || details.some(s=>s.startsWith("for ") && s!==occasion && s!=="for "+target)) return;
    return indirect ? item.slice(target.length+1) : item;
  };
}

// Picking up people, an illness, or a message does not establish
// an acquired product. Check the head so “a child seat” still fits.
const nonProduct=/\b(?:child|children|people|staff|crew|(?:kid|visitor|driver|teacher|guest|hitchhiker|passenger|boy|girl|customer|hug|ride|cold|call|message|text|email)s?|flu|news|directions|advice)$/;
const generic=/\b(?:gifts?|presents?|purchases?|orders?|items?|things?|objects?|products?|stuff|everything|food|groceries|change|refunds?|parking|ones?|usual|same|meals?|breakfast|brunch|lunch|dinner|supper|it|them|there|nothing|some)$/;
function nounPhrase(item:string,category?:string) {
  return article.test(item) || /^(?:some|one|two|three|four|five|six|seven|eight|nine|ten|\d+) /.test(item) ||
    item.endsWith("s") || categoryItem(category??"food",item,true) || categoryItem("drinks",item,true);
}
function namedItem(item:string,category?:string,ambiguous=false) {
  if (!item || unspecified.test(item) || vagueObject.test(item) || generic.test(item) || nonProduct.test(item) ||
      /\b(?:no|or|but|and|else|instead|only|to|back|when|from|at|online|i|we|they|who|how|what|where)\b/.test(item) ||
      words(item).some(w=>relation.test(w))) return false;
  const noun=item.replace(article,"");
  // A second recipient or action cannot become part of the product.
  if (!noun || /(?:^| )(?:an?|the|my|our|him|her|them|me|us|myself|ourselves|for|on|as|in|up)(?: |$)/.test(noun)) return false;
  // "Got fired" and "picked up Lee" are not reports of merchandise.
  // Require a noun phrase, quantity, or a recognizable kind of product.
  if (ambiguous && !nounPhrase(item,category)) return false;
  return !category || categoryItem(category,item);
}

// Keep just the qualifiers of the action. Delivery dates, a later
// payment, or another person's visit do not date or locate the order.
const split=/ (?=(?:at|from|for|as|on|online|by|after|before|during|using|that (?:spring|summer|autumn|fall|winter)|to (?:share|split))\b)/;
const boundary=/ (?:and|then|but|because|while|before|after|when|so|to|with|during|by|in|using) /;
const actionEnd=/ (?:and|then|but|because|while|when|so|to|with|in) /;
const field=/^(?:at|from|for|on|after|before|during|by|using|that (?:spring|summer|autumn|fall|winter)\b|to (?:share|split)\b)(?: |$)/;
function matchesScene(request:string[],details:string[],retail:boolean) {
  return request.every(wanted=>{
    if (details.includes(wanted)) return true;
    if (!retail || !wanted.startsWith("at ")) return false;
    const place=wanted.slice(3);
    if (details.includes("from "+place)) return true;
    // A shop inside a venue can also be named with the venue first.
    const shop=/^the ([\p{L}-]+) ([\p{L}-]+)$/u.exec(place);
    return !!shop && outlet.test(shop[2]) && details.includes("at the "+shop[1]) &&
      (details.includes("from the "+shop[2]) || details.includes("at the "+shop[2]));
  });
}

// Only a single item noticed by this buyer can supply "it" or "them".
// Retain the original location and require an immediate purchase, with
// no second buyer, object, channel or venue.
function noticed(lines:readonly string[],passage:string,actor:string,place:string,category?:string) {
  if (lines.length!==2 || lines.some(s=>unresolved.test(s)) ||
      normalizeVoice(passage).replace(/[.!]$/,"")!==lines.join(". ")) return false;
  const prior=/^((?:an?|the|some) .+) caught (my|our) eye (at .+)$/.exec(lines[0]);
  const sale=/^(i|we) (?:bought|purchased|paid for) (it|them)(?: for (.+))?$/.exec(lines[1]);
  if (!prior || prior[2]!==(actor==="i"?"my":"our") || prior[3]!==place || sale?.[1]!==actor) return false;
  const cost=sale[3];
  if (cost && !/^(?:(?:half|twice) (?:price|what (?:it|they)(?:'d| used to)? cost(?: new)?)|[$£€]?\d+(?: (?:dollars?|pounds?|euros?))?)$/.test(cost)) return false;
  const item=prior[1];
  return /^[\p{L}-]+(?: [\p{L}-]+){1,6}$/u.test(item) && namedItem(item,category) &&
    sale[2]===(item.endsWith("s")?"them":"it");
}

const uncertain=/\b(?:dreamed|dreamt|fantasized|guessed|believed|pretty sure|not sure|only dreaming|just dreaming|actually,? no)\b|\bin (?:the|my|our|a) (?:school )?(?:play|script|dream|film|movie)$/;

const prompt=/^(?:(?:do|can|could) you (?:remember|recall|remind me)|remind me),? /;
function saleQuestion(ask:string) {
  const question=ask.replace(/\.$/,"")
    .replace(/^what was it (?:that )?((?:i|we) (?:got|picked up|ordered) )/,"what $1")
    .replace(/^what (?:kind|type|sort) of ([\p{L}-]+) did /u,"what $1 did ");
  if (!prompt.test(question)) return question;
  return question.replace(prompt,"")
    .replace(/^what ((?:my|our) [a-z]+ purchase .+) was$/,"what was $1")
    .replace(/^what (i|we) won with /,"what did $1 win with ");
}

// A lot number, quantity, or opinion of the deal leaves the product unnamed.
function product(text:string,description=false) {
  const item=text.replace(/ for (?:two|three|four|\d+)$/,"");
  return /^[\p{L}-]+(?: [\p{L}-]+){0,7}$/u.test(item) && namedItem(item) && (!description || nounPhrase(item)) &&
    !/\b(?:(?:waste|lot) of (?:time|money|effort|work)|headache|letdown|bad idea|great buy|good buy)$/.test(item) &&
    !/\b(?:it|them|this|that|these|those|which|with|while|when|before|after|by|around|about|is|was|were|during|then|had|gave|meant|again|yesterday|today|lots?|number)\b/.test(item) &&
    !/\b(?:replacements?|solutions?|prizes?|bargains?|surprises?|deals?|mistakes?|souvenirs?|disappointments?|success|steal|expensive|cheap|pairs?|sets?|dollars?|euros?|bucks?|pounds?)$/.test(item);
}

// The place or purpose can introduce the sale or follow the item.
// A competing qualifier inside the statement stays attached to it.
function fronted(line:string,phrase:string) {
  if (line.startsWith(phrase+", ")) return line.slice(phrase.length+2);
  if (line.startsWith(phrase+" ")) return line.slice(phrase.length+1);
}
function qualifiedSale(line:string,phrase:string) {
  return fronted(line,phrase) ?? (line.endsWith(" "+phrase) ? line.slice(0,-phrase.length-1) : "");
}

// Only a literal order at a named place counts, never the earliest
// report we happen to have. The speaker must name what was bought.
export function ordinalPurchase(ask:string) {
  if (ask.length>220) return;
  const request=/^what was (my|our) (first|second|third|last) (online )?purchase ((?:in|at|before|after|during) [\p{L}-]+(?: [\p{L}-]+){0,6})$/u.exec(saleQuestion(ask));
  if (!request) return;
  const [,owner,order,channel="",place]=request;
  if (/^(?:in|at) /.test(place) ? !plainObject(place.split(" ").slice(1).join(" ")) :
      !/^(?:before|after|during) (?:i|we|my|our|the) /.test(place) || /\b(?:or|and|but|if|not|never)\b/.test(place)) return;
  const buyer=owner==="my"?"i":"we";
  const labels=[owner+" "+order+" "+channel+"purchase",
    ...["bought","purchased"].map(v=>"the "+order+" thing "+buyer+" "+v+(channel?" online":""))];
  return {terms:["purchase"],matches:(report:string)=>{
    const [main,aside,extra]=report.split(", before ");
    if (extra || aside && (!aside.startsWith(buyer+" ") && !aside.startsWith(buyer+"'d ") || transaction.test(aside))) return false;
    const line=main.replace(/\bvery first\b/,"first").replace(/\bthing that /,"thing ");
    const introduced=fronted(line,place);
    const clause=introduced??line;
    return labels.some(label=>{
      const event=introduced ? label : label+" "+place;
      if (clause.startsWith(event+" was ")) return product(clause.slice(event.length+5),true);
      return clause.endsWith(" was "+event) && product(clause.slice(0,-event.length-5),true);
    });
  }};
}

function winningBid(question:string) {
  const request=/^(?:(at the (?:[\p{L}-]+ ){0,3}auction), )?what did (i|we) win with (my|our) bid(?: (at the (?:[\p{L}-]+ ){0,3}auction))?$/u.exec(question);
  if (!request || !!request[1]===!!request[4]) return;
  const [,before,bidder,owner,after]=request;
  if (owner!==(bidder==="i"?"my":"our")) return;
  return {terms:["win","bid"],matches:(line:string)=>{
    // A direct payment for the item can follow the winning bid.
    const paid=/ and paid for it(?: before (i|we) left)?$/.exec(line);
    if (paid?.[1] && paid[1]!==bidder) return false;
    const claim=qualifiedSale(line.slice(0,paid?.index),before??after);
    const award=/^(i|we) (?:(?:had|made|placed) the winning bid (?:on|for)|won the bidding on) (.+)$/.exec(claim);
    if (award) return award[1]===bidder && product(award[2]);
    const win=/^(i|we) won (.+) with (my|our) bid$/.exec(claim);
    return !!win && win[1]===bidder && win[3]===owner && product(win[2]);
  }};
}

const price=/^(?:[$£€][1-9]\d*|(?:[1-9]\d*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty) (?:dollars?|bucks?|pounds?|euros?))$/;
function purchasePurpose(question:string) {
  const request=/^what (?:did )?(i|we) (buy|purchase|bought|purchased) ((?:to [a-z]+|for) .+)$/.exec(question);
  if (!request) return;
  const [,buyer,verb,purpose]=request;
  const goal=purpose.replace(/^(?:to [a-z]+|for) /,"");
  if (!plainObject(goal.replace(article,"")) || unspecified.test(goal) ||
      /\b(?:and|or|but|at|after|before|while|when|for)\b/.test(goal)) return;
  // For-phrases can also name people, dates and prices. Leave those
  // to the ordinary purchase check and its beneficiary rules.
  if (purpose.startsWith("for ") && (!/^(?:the|our|my) /.test(goal) || words(goal).some(w=>relation.test(w)))) return;
  return {terms:[verb],matches:(line:string)=>{
    if (purpose.startsWith("to replace ") && line.startsWith(buyer+" replaced "+goal+" with ")) {
      const replacement=line.slice((buyer+" replaced "+goal+" with ").length);
      const item=/^(.+?)(?: that)? (i|we) (?:bought|purchased)(?: online)?$/.exec(replacement);
      return !!item && item[2]===buyer && product(item[1]);
    }
    // “To protect the deck, I bought ...” and “I paid for ... to
    // protect the deck” describe the same purpose on the sale.
    if (purpose.startsWith("to keep ") && purpose.endsWith(" out"))
      line=line.replace(/ out of (?:the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,2}$/u," out");
    const sale=qualifiedSale(line,purpose);
    const purchase=/^(i|we) (?:bought|purchased|splurged on|shelled out for|paid(?: (\S+(?: \S+)?))? for) (.+)$/.exec(sale);
    return !!purchase && purchase[1]===buyer && (!purchase[2] || price.test(purchase[2])) && product(purchase[3]);
  }};
}

function identifiedSale(ask:string) {
  const question=saleQuestion(ask);
  return ordinalPurchase(ask) ?? winningBid(question) ?? purchasePurpose(question);
}

const transaction=/\b(?:bought|purchased|sold|ordered|paid|spent|won|winning bid|splurged|shelled out)\b/;
// One direct account can include a short follow-up. A correction or
// a second sale cannot help identify a single product unambiguously.
function completeSale(lines:readonly string[],passage:string,matches:(line:string)=>boolean) {
  if (!lines.length || lines.length>2 || normalizeVoice(passage).replace(/[.!]$/,"")!==lines.join(". ") ||
      lines.some(s=>unresolved.test(s) || uncertain.test(s) || disavowed.test(s) || purchaseCorrection.test(s) ||
        /\b(?:or|actually|correction|cancelled|canceled|rejected|declined|failed|disqualified|refunded|unpaid|mistake|denied|lying|only a plan|nearly|almost)\b/.test(s))) return false;
  return !transaction.test(lines[1]??"") && matches(lines[0]);
}

// Some descriptions qualify the purchase itself. A large item, or
// the only report still available, cannot establish a large or unique
// purchase. Require the owner to describe the same transaction.
function notableSale(question:string) {
  const request=/^what was (my|our) (big|biggest|only) purchase(?: ((?:at|in|from|on|during|before|after|last|this) [\p{L}-]+(?: [\p{L}-]+){0,10}))?$/u.exec(question);
  if (!request) return;
  const [,owner,attribute,setting=""]=request;
  const buyer=owner==="my"?"i":"we";
  const attributes=attribute==="big"?["big","biggest"]:[attribute];
  const labels=attributes.map(rank=>owner+" "+rank+" purchase");
  const confirm=(text:string)=>labels.some(label=>{
    const start="it was "+label;
    return text===start || text.startsWith(start+" ") &&
      /^(?:in (?:years|months|decades)|(?:that|this|last) (?:week|month|year|spring|summer|autumn|fall|winter)|of the (?:day|week|month|year)|so far|ever)$/.test(text.slice(start.length+1));
  });
  return {terms:[attribute,"purchase"],matches:(lines:readonly string[],passage:string)=>completeSale(lines,passage,line=>{
    if (/\b(?:or|and|but|not|never|if|that was|then|would|could|another)\b/.test(line)) return false;
    if (attribute==="only" && /\b(?:one of (?:several|many|two|three)|another|several others|other purchases?)\b/.test(lines[1]??"")) return false;
    const start=setting && fronted(line,setting);
    const event=start||line;
    if (labels.some(label=>{
      const intro=label+(start || !setting?"":" "+setting)+" was ";
      return event.startsWith(intro) && product(event.slice(intro.length),true);
    })) return true;
    // “That year we bought ... at the fair” puts the date first.
    const place=relativePeriod(setting)?.prefix;
    const dated=place && fronted(line,setting.slice(place.length+1));
    const act=start || !setting ? event : place && dated ? qualifiedSale(dated,place) : qualifiedSale(line,setting);
    const spent=/^(i|we) (?:spent|blew) (?:most|all) of (my|our) savings on (.+)$/.exec(act);
    if (spent) return attribute==="big" && spent[1]===buyer && spent[2]===owner && product(spent[3],true);
    const bought=/^(i|we) (?:bought|purchased|paid for) (.+)$/.exec(act);
    return !!bought && bought[1]===buyer && product(bought[2],true) && confirm(lines[1]??"");
  })};
}

// "For the interview at the museum" describes one occasion. A venue
// alone cannot establish the purpose, and a different person's
// occasion must not explain the speaker's item. Leave gifts for a
// person and materials for an object to their own evidence checks.
const activity=/\b(?:audition|job|interview|repair|renovation|workshop|class|lesson|practice|rehearsal|recital|show|trip|hike|race|competition|tournament|concert|ceremony|party|reception|wedding|graduation|meeting|conference|exhibition|presentation|performance|picnic|dinner|lunch|event)$/;
function purchaseForEvent(question:string) {
  const request=/^(?:what|which) ([\p{L}-]+) did (i|we) (buy|purchase) for (the|my|our) (.+?) (at (?:the|my|our) .+)$/u.exec(question);
  if (!request) return;
  const [,category,actor,verb,owner,occasion,place]=request;
  if (!activity.test(occasion) || !plainObject(occasion) || !plainObject(place.split(" ").slice(2).join(" ")) ||
      /^(?:gifts?|presents?|things?|souvenirs?|keepsakes?|mementos?|items?)$/.test(category) ||
      words(occasion).some(w=>relation.test(w)) || /\b(?:time|day|price|amount|store|shop|place|colou?r)\b/.test(category)) return;
  const holders=owner==="the"?[owner,actor==="i"?"my":"our"]:[owner];
  return {terms:[category,verb],matches:(lines:readonly string[],passage:string)=>completeSale(lines,passage,line=>{
    const at=qualifiedSale(line,place);
    const purchase=/^(i|we) (?:bought|purchased|paid for) (.+?) for (the|my|our) (.+)$/.exec(at);
    if (!purchase || purchase[1]!==actor || !holders.includes(purchase[3]) || purchase[4]!==occasion) return false;
    const item=purchase[2].replace(/^(?:a|the) (?:pair|set) of /,"");
    return product(item) && categoryItem(category,item,true) && !/\bof\b/.test(item);
  })};
}

export function describedSale(ask:string) {
  if (ask.length>220 || !/\b(?:purchase|buy)\b/.test(ask)) return;
  const q=saleQuestion(ask);
  return notableSale(q) ?? purchaseForEvent(q);
}

// A person may be the indirect object (“got my sister a scarf”) or
// follow the item. Retain the full relationship in either word order.
function beneficiary(part:string) {
  return /^for (?:my|our|the) [\p{L}-]+$/u.test(part) && relation.test(part.split(" ")[2]);
}

function orderItem(action:string,rest:string,details:string[]) {
  if (action==="use") {
    const paid=/^((?:the last of )?(?:my|our|the) (?:[\p{L}-]+ ){0,2}points) to order (.+)$/u.exec(rest);
    if (!paid) return;
    details.push("using "+paid[1]);
    rest=paid[2];
  } else if (action==="mail") {
    const form=/^in (?:an?|the|my|our) (catalog(?:ue)?) order for (.+)$/.exec(rest);
    if (!form) return;
    details.push("from the "+form[1]);
    rest=form[2];
  } else if (action==="place" || action==="put") {
    const placed=/^(in )?an (online )?order for (.+)$/.exec(rest);
    if (!placed || !!placed[1]!==(action==="put")) return;
    if (placed[2]) details.push("online");
    rest=placed[3];
  } else rest=rest.replace(/^and paid for /,"");
  // Ordering a person to act cannot establish a purchase. An explicit
  // purpose on the food itself can accompany an order at a restaurant.
  const first=rest.split(/ (?:and|then|but|so) /,1)[0];
  if (first.includes(" to ")) {
    const purpose=/ (to (?:share|split))(?= |$)/.exec(first);
    if (!purpose || first.indexOf(" to ")!==purpose.index || first.lastIndexOf(" to ")!==purpose.index) return;
    const item=first.slice(0,purpose.index).split(split,1)[0];
    if (!categoryItem("food",item,true) && !categoryItem("drinks",item,true) &&
        !/^(?:an?|the|one) (?:[\p{L}-]+ )?(?:plate|bowl|tray|basket|platter|pot) of /u.test(item)) return;
    details.push(purpose[1]);
    return first.replace(purpose[0],"");
  }
  return rest;
}

// “There” can refer to a shop and its landmark in this question. Both
// must describe the sale itself. A second visit cannot supply the item.
function shopReminder(ask:string):Check|undefined {
  const name=/^(?:remember the |that )((?:[\p{L}-]+ ){0,2}[\p{L}-]+) (next to|near|by|at) the ([\p{L}-]+(?: [\p{L}-]+)?)[?,] what did (i|we) (pick up|buy|purchase) there ((?:before|after|for) (?:the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,2})$/u.exec(ask);
  if (!name || !outlet.test(name[1])) return;
  const [,shop,prep,landmark,actor,verb,qualifier]=name;
  const places=["the "+shop+" "+prep+" the "+landmark];
  if (prep==="at") places.push("the "+shop.replace(/[\p{L}-]+$/u,word=>landmark+" "+word));
  const locations=places.flatMap(place=>["at "+place,"from "+place]);
  const journey=/^before (the (?:early|late|morning|midday|evening|night|last) (?:train|bus|flight|ferry))$/.exec(qualifier);
  return (lines,passage)=>completeSale(lines,passage,line=>{
    const [sale,other]=actions([line],actor,verb==="pick up"?"pick":verb);
    if (!sale?.own || other || verb==="pick up" && !sale.rest.startsWith("up ")) return false;
    const rest=verb==="pick up"?sale.rest.slice(3):sale.rest;
    const boarding=journey && sale.before.startsWith(journey[1]+" ") &&
      /^(?:was (?:running late|delayed|early)|had been delayed) so$/.test(sale.before.slice(journey[1].length+1));
    const occasion=boarding?"before boarding":qualifier;
    return locations.some(place=>{
      const suffixes=[place+" "+occasion,occasion+" "+place];
      if (sale.before===place) suffixes.push(occasion);
      if (sale.before===occasion) suffixes.push(place);
      return suffixes.some(end=>rest.endsWith(" "+end) && product(rest.slice(0,-end.length-1),verb==="pick up"));
    });
  });
}

// Getting someone a ride or a reservation need not involve a product.
// Keep the qualifier on real items such as a car seat or a coffee table.
function receivedItem(item:string,verb:string) {
  if (!product(item,true) || /\b(?:treats?|snacks?|drinks?|samples?|few|couple)$/.test(item)) return false;
  if (verb!=="got") return true;
  const noun=item.replace(article,"");
  return !/\b(?:jobs?|appointments?|reservations?|lifts?|rides?|taxis?|cabs?)(?: home)?$/.test(noun) &&
    !/^(?:seats?|tables?)(?: for (?:two|three|four|\d+))?$/.test(noun) &&
    // A bare adjective ending in "s" can look like a plural item.
    !/^[a-z]+(?:ous|less)$/.test(item);
}

// "Lee got me a book" and "Lee bought a book for me" identify the
// same roles. A visit or a purchase by the narrator cannot fill either
// slot. Keep the whole time clause, including any place within it.
const familyBuyer=new RegExp("^(?:my )?("+familyName+")$");
function namedAcquisition(question:string):Check|undefined {
  const request=/^what (did )?((?:(?:my|our) )?[\p{L}-]+(?: [\p{L}-]+)?) (get|got|buy|bought|purchase|purchased) (?:for )?(me|us) (?:at|from) (.+)$/u.exec(question);
  if (!request) return;
  const [,did,buyer,verb,recipient,scene]=request;
  if (!!did!==/^(?:get|buy|purchase)$/.test(verb) || !plainObject(buyer) ||
      /\b(?:he|she|did|everyone|everybody)\b/.test(buyer) || unspecified.test(question)) return;
  const when=/ ((?:before|after|during|when|while|on) [\p{L}\d'-]+(?: [\p{L}\d'-]+){0,14})$/u.exec(scene);
  const shop=scene.slice(0,when?.index);
  if (!outlet.test(shop) || !/^[\p{L}'-]+(?: [\p{L}'-]+){0,5}$/u.test(shop)) return;
  const places=["at "+shop,"from "+shop];
  const forWhom=" for "+recipient;
  const get=verb==="get" || verb==="got";
  const relative=familyBuyer.exec(buyer)?.[1];
  return (lines,passage)=>completeSale(lines,passage,line=>{
    if (/\b(?:got|picked up) (?:me|us)\b/.test(lines[1]??"")) return false;
    const timed=when ? qualifiedSale(line,when[1]) : line;
    // In "after I arrived at the shop, ..." the outlet may belong
    // only to the arrival. Require an independent location on the sale.
    if (when && line.startsWith(when[1]+" ") && /^(?:at|from) /.test(timed)) return false;
    // The recipient can also follow the outlet, as in "a book at
    // the shop for me". Remove it only once, in its actual position.
    const trailing=timed.endsWith(forWhom);
    const located=trailing ? timed.slice(0,-forWhom.length) : timed;
    return places.some(place=>{
      const purchase=/^(.+?) (bought|purchased|got|picked up) (.+)$/.exec(qualifiedSale(located,place));
      if (!purchase) return false;
      const [,actor,action,rest]=purchase;
      if (actor!==buyer && (!relative || familyBuyer.exec(actor)?.[1]!==relative)) return false;
      if (!get && action!=="bought" && action!=="purchased") return false;
      const item=trailing ? rest : rest.startsWith(recipient+" ") ? rest.slice(recipient.length+1) :
        rest.endsWith(forWhom) ? rest.slice(0,-forWhom.length) : "";
      return receivedItem(item,action);
    });
  });
}

export function acquisition(ask:string):Check|undefined {
  if (ask.length>220 || /\b(?:and|or) (?:what|where|how|when|why|who|whose|which)\b/.test(ask)) return;
  const reminder=shopReminder(ask);
  if (reminder) return reminder;
  const sale=identifiedSale(ask);
  if (sale) return (lines,passage)=>completeSale(lines,passage,sale.matches);
  const question=saleQuestion(ask);
  const named=namedAcquisition(question);
  if (named) return named;
  const request=/^(?:what|which)(?: ((?!did\b)(?:board games?|[\p{L}-]+)))? (?:did )?(i|we) (order(?:ed)?|have delivered|g[eo]t|pick(?:ed)? up) (.+)$/u.exec(question);
  if (!request) return;
  const [,category,actor,verb,tail]=request;
  if (category && /^(?:time|day|date|price|amount|year|month|currency|place|store|shop)$/.test(category)) return;
  const delivery=verb==="have delivered",order=delivery || verb.startsWith("order");
  const gift=verb.startsWith("g") && requestedGift(actor,tail);
  const scene=tail.split(split);
  const retail=scene.some(part=>/^(?:at|from) /.test(part) && outlet.test(part));
  const pickup=verb.startsWith("pick") && scene[0].startsWith("for ") && scene.includes("at the airport");
  const person=scene.find(beneficiary)?.slice(4);
  const route=scene.find(part=>/^on (?:my|our|the) way (?:to|from) /.test(part));
  if (delivery && !retail) return;
  if (!gift && (!order && !retail && !pickup || scene.some(part=>part!=="online" &&
      (!field.test(part) || !/^(?:[\p{L}'-]+ ){1,6}[\p{L}'-]+$/u.test(part))))) return;
  const verbs=order ? ["order","place","put","mail","use"] : ["get","pick","buy","purchase","pay","treat"];
  return (lines,passage)=>{
    if (!order && retail && scene.length===1 && noticed(lines,passage,actor,tail,category)) return true;
    return verbs.some(action=>actions(lines,actor,action).some(({own,before,lead,rest,i})=>{
      if (!own || unresolved.test(rest) || /\b(?:or|rather than|instead of|actually meant)\b/.test(rest)) return false;
      if (uncertain.test(lines[i]) || /^actually,? no$/.test(lines[i+1]??"") || purchaseCorrection.test(lines[i+1]??"") || lines[i].split(", ").slice(1).some(s=>purchaseCorrection.test(s))) return false;
      const ambiguous=action==="get" || action==="pick";
      const details:string[]=[];
      if (route) {
        if (before===route) before="";
        else if (rest.endsWith(" "+route)) rest=rest.slice(0,-route.length-1);
        else return false;
        details.push(route);
      }
      if (order) {
        if (delivery) {
          const sent=/^([^,]+?) and had (?:it|them) delivered(?: to (?:my|our|her|his|their|the) [\p{L}-]+)?(?: that (?:morning|day|afternoon|evening))?$/u.exec(rest);
          if (!sent || /\b(?:and|but|then|after|before|when|while|instead)\b/.test(sent[1])) return false;
          rest=sent[1];
        }
        const item=orderItem(action,rest,details);
        if (!item) return false;
        rest=item;
      }
      if (person && !gift && rest.startsWith(person+" ")) {
        rest=rest.slice(person.length+1);
        if (!nounPhrase(rest.split(split,1)[0],category)) return false;
        details.push("for "+person);
      }
      if (action==="pick" || action==="pay") {
        const prefix=action==="pick"?"up ":"for ";
        if (!rest.startsWith(prefix)) return false;
        rest=rest.slice(prefix.length);
      }
      if (action==="treat") {
        if (!gift || !/^(myself|ourselves) to /.test(rest)) return false;
        rest=rest.replace(" to "," ");
      }
      const [object,...tail]=rest.split(actionEnd,1)[0].split(split);
      for (const part of tail) {
        if (/^for (?:delivery|pickup|collection|pick-up|use)\b|^on (?:my|our|the) (?:way|journey|trip)\b/.test(part)) break;
        // The second “from” in “from a stall across from the inn”
        // belongs to the landmark, never to the seller. A dependent
        // clause can describe a different action altogether.
        if (/^(?:at|from) /.test(part) && details.some(s=>s.startsWith(part.split(" ")[0]+" ")) ||
            /^(?:after|before|during) (?:i|we|he|she|they|you)\b/.test(part)) break;
        details.push(part);
      }
      if (field.test(before) && !actionEnd.test(before)) {
        for (const part of before.split(split)) {
          if (!details.some(s=>s.startsWith(part.split(" ")[0]+" "))) details.push(part);
        }
      }
      if (gift) {
        const item=gift(object,details);
        return !!item && namedItem(item,category,ambiguous);
      }
      if (!namedItem(object,category,ambiguous)) return false;
      if (person && details.some(part=>beneficiary(part) && part!=="for "+person)) return false;
      for (const detail of details) {
        const when=/^(before|after) (.+)$/.exec(detail);
        if (when && details.includes((when[1]==="before"?"after ":"before ")+when[2])) return false;
      }
      const visit=/^(i|we) (?:stopped at|went to|visited) (.+) and$/.exec(lead.slice(before ? before.length+1 : 0));
      if ((retail || order) && visit?.[1]===actor && !/\b(?:at|from|online|in|near|outside|inside|on|after|before|when|later)\b/.test(rest))
        details.push("at "+visit[2]);
      return matchesScene(scene,details,retail);
    }));
  };
}

// A purchase can be fully described without repeating "buy", "get",
// or the product class. Only trust a single self-contained transaction
// that independently passes the item check. These words can explain
// the match within this passage. They are never added to a search.
export function verifiedTransaction(ask:string,names:ReadonlySet<string>,check:Check,
    lines:readonly string[],passage:string):readonly string[]|undefined {
  // The exchange check requires both items, the participant and the
  // occasion in one report. A more literal "came home" describing
  // another person's arrival cannot displace that transaction.
  if (check.transaction==="exchange" && check(lines,passage))
    return ask.includes("came home") ? ["came","home"] : ["return"];
  const described=describedSale(ask);
  if (described && described.matches(lines,passage)) return described.terms;
  const sale=identifiedSale(ask);
  if (sale && completeSale(lines,passage,sale.matches) && check([lines[0]],lines[0])) return sale.terms;
  const request=/^(?:what|which)(?: (?:(?:kind|type|sort) of )?(board games?|[\p{L}-]+))? did (i|we) (get|pick up|buy|purchase|spend|order) (.+)$/u.exec(ask);
  if (!request || lines.length<1 || lines.length>2 || normalizeVoice(passage).replace(/[.!]$/,"")!==lines.join(". ") ||
      lines.some(s=>unresolved.test(s) || purchaseCorrection.test(s) || uncertain.test(s))) return;
  const [,category,actor,verb,target]=request;
  const trade=/\b(?:bought|purchased|sold|ordered|spent|treated|paid (?!extra\b)|used .+? to (?:buy|purchase)\b)/g;
  const [line,other]=lines.filter(s=>check([s],s));
  if (!line || other) return;
  if (verb==="pick up" && category && !lines.some(s=>s.match(trade)) &&
      lines.join(" ").split(" picked up ").length===2 && acquisition(ask)?.([line],line))
    return category.split(" ");
  if ((line.match(trade)?.length??0)!==1 ||
      lines.some(s=>s!==line && s.match(trade) && !/^(?:i|we) paid (?:him|her|them) in /.test(s))) return;
  const fields=category?.split(" ")??[];
  // “Ordered linen” can answer “which fabric”. A different source
  // repeating just the category is still incomplete.
  if (verb==="order") return category && acquisition(ask)?.([line],line) ? fields : undefined;
  if (verb==="get" || verb==="pick up") {
    if (!acquisition(ask) || !/\b(?:bought|purchased|paid for|treated (?:myself|ourselves) to) /.test(line)) return;
    const gift=requestedGift(actor,target);
    if (gift) return [verb,...fields,"gift","present"];
    if (/^(?:at|from) /.test(target) && outlet.test(target)) return [verb,...fields];
    return;
  }
  if (verb==="spend") {
    const award=/^(my|our) ([\p{L}-]+(?: [\p{L}-]+){0,2}) winnings on$/u.exec(target);
    if (award?.[1]===(actor==="i"?"my":"our") &&
        line.startsWith(actor+" used the money "+actor+" won in the "+award[2]+" to buy ")) return [verb,"winnings"];
    return;
  }
  if (!category && target.startsWith("from ")) {
    const seller=target.slice(5),buyer=actor==="i"?"me":"us",prefix=seller+" sold "+buyer+" ";
    if (names.has(seller) && line.startsWith(prefix)) {
      const item=line.slice(prefix.length).split(boundary,1)[0].replace(/^(?:his|her|their) /,"");
      if (namedItem(item) && !/\b(?:when|who|what|cheap|short|out|down|on|over|up)\b/.test(item)) return [verb];
    }
    return;
  }
  const trip=/^(on (?:the|my|our) (?:bus|train|ferry|tram|boat|coach|taxi|plane)) (ride|trip|journey) (home|back|out)$/.exec(target);
  if (!category && trip && (" "+line+" ").includes(" "+trip[1]+" "+trip[3]+" ")) return [trip[2]];
  if (!category || !/^(?:at (?:the|my|our) |in )[\p{L}-]+(?: [\p{L}-]+){0,3}$/u.test(target)) return;
  // A direct subtype needs the entire requested venue on this
  // statement. A receipt from a sale may say "came home from".
  const place=target.replace(/^at /,"from ");
  if (!(" "+line+" ").includes(" "+target+" ") && !line.startsWith(actor+" came home "+place+" with ")) return;
  if (!words(line).some(w=>categoryItem(category,w,true))) return;
  return [verb,category];
}
