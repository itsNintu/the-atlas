import {adjacentParticipant,indirectTransfer,introducedItem,outgoingMessage,transferSetting,type IndirectTransfer} from "./companion-indirect-transfer.ts";
import {singleHandoff,withoutPackaging} from "./companion-pass-recipient.ts";
import {confirmedParticipant,framedTransfer,framedScene,framedItem,singleExchange,situatedRecipient} from "./companion-transfer-frame.ts";
import {qualifiedExchange} from "./companion-transfer-qualifiers.ts";
import {completed,completedAction} from "./companion-questions.ts";
import {addressee,handoffBoundary,handoffClause,handoffPurpose,keySet,performedHandoff,portionOf,renovationWord,routeHandoff,travelHandoff} from "./companion-transfer-detail.ts";
import {eventWord,eventWords,qualifiers,relation} from "./companion-bindings.ts";
import {
  actions,article,type Check,disavowed,plainObject,scene,simultaneous,startsWithItem,time,timeShift,unresolved,unspecified,words,
} from "./companion-event-actions.ts";

// A transfer without a recipient can repeat the entire question.
// Keep the person and item on the same reported action. A match
// permits ordinary retrieval and never supplies an answer itself.
const sending={
  give:["give","donate","gift","hand","present"],hand:["hand","pass","give","turn","present"],pass:["pass","hand","slip"],
  lend:["lend","loan"],send:["send","mail","email","post","forward","text","ship"],
  // A specified delivery method or transaction is narrower than
  // "send" or "give". A sale needs a buyer, a payment a payee.
  mail:["mail","post"],email:["email"],text:["text"],forward:["forward"],ship:["ship"],
  sell:["sell"],pay:["pay"],wire:["wire"],transfer:["transfer"],donate:["donate"],toss:["toss"],
  share:["share"],leave:["leave"],drop:["drop"],award:["award"],surprise:["surprise"],receive:["give","sell","hand","gift"],
};
const itemEnd=/ (?:of|with|from|at|in|for|on|after|before|during|when|while|as|down|across|over|under|through|until|along|outside|inside|overnight|up|out|off|just|yesterday|today|by|every|right|back|away|about|to|we|i|(?:he|she|they)'d|which|who|that|wrapped|so|upon)\b/;
const collection=/^(?:an?|the|my|our) (?:[\p{L}-]+ )?(?:pair|set|copy|version) of /u;
const revision=/\b(?:updated|amended|revised|corrected|edited)\b/;
const originalVersion=/\b(?:original|unedited|unrevised|uncorrected|unamended)\b/;
const sceneMarker=/\b(?:at|on|in|after|before|during) /;
// Check the end of the recipient phrase. "The office manager" can
// identify someone. "The manager's office last week" gives a place.
const recipientTail=/ (?:in|on|near|outside|behind|beside|at|who|next(?!-)|last|this|later|today|yesterday|again|once|early|late|afterwards|by|as|to|from|with|via|during|when|after|before|while|so|because)\b/;
const destination=/\b(?:address|house|home|mailbox|office|apartment|workplace|hotel|station|cent(?:er|re)|destination|car|airport|terminal|depot|locker|warehouse|storage|cabin|garage|harbou?r|dock|porch|shop|workshop|store|cottage|lodge|barn|shed|library|mailroom|building|stranger|person|recipient)$/;
const uncertain=/\b(?:almost|nearly|supposedly|reportedly|allegedly|falsely|wrongly|pretended|denied|rumou?rs?|claimed|claims)\b/;
const wentTo=/^((?:the|my|our) .+?) went to (.+)$/;
const person=/^(?:wom[ae]n|m[ae]n|boy|girl|lady|child|kid|adult|visitor|student|teacher|worker|stranger|person|guest|mechanic|technician|doctor|nurse|manager|coach|driver|assistant|guard|usher|volunteer|attendant|customer|employee|clerk|passenger|player|runner|teammate|organizer|organiser|recipient)s?$/;

type Transfer={actor:string;verb:keyof typeof sending;object:string;followup?:boolean};
type Pair=(person:string,thing:string,lead?:string)=>boolean;
const transferNoun=(s:string)=>s.replace(collection,"").replace(article,"").split(itemEnd,1)[0];
const withRecipient=(verb:string)=>verb==="share" || verb==="leave" || verb==="drop";
const generalTransfer=(verb:string)=>/^(?:give|hand|pass|send|lend)$/.test(verb);

// A title can split an otherwise direct report at a full stop. Join
// only the verified original clauses. Never recover a quoted or masked
// sentence by segmenting the raw passage independently.
const normalized=(passage:string)=>passage.normalize("NFKC").replace(/[‘’]/g,"'").replace(/\s+/g," ");
const clauses=(text:string)=>text.split(/[.!?;]+/).map(s=>s.trim()).filter(Boolean);
function transferLines(lines:readonly string[],passage:string) {
  const plain=normalized(passage);
  const titled=plain.replace(/\b(Mr|Mrs|Ms|Dr|Prof)\. (?=\p{Lu}[\p{Ll}\p{M}-]+\b)/gu,"$1 ");
  if (plain===titled) return {lines,passage};
  const original=clauses(plain.toLowerCase());
  if (original.length!==lines.length || original.some((s,i)=>s!==lines[i])) return {lines,passage};
  return {lines:clauses(titled.toLowerCase()),passage:titled};
}

// Preserve positions in the corresponding direct statement. In “Will
// said he will wait”, only the first occurrence introduces a person.
function transferNames(lines:readonly string[],passage:string) {
  const original=clauses(normalized(passage));
  return lines.map((line,i)=>original[i]?.toLowerCase()===line ? words(original[i]).map(w=>
    /^\p{Lu}/u.test(w) && !/^(?:i|we|the|a|an|my|our|he|she|you|they|at|from|on|it|in)$/i.test(w) ? w.toLowerCase() : "") : []);
}

function namedRecipient(label:string,role:string|undefined,names:readonly string[]) {
  const recipient=label.split(recipientTail,1)[0];
  // “The office of the manager” names a destination. “The manager
  // of the office” names a person, even before a second action.
  const head=recipient.split(/ (?:of|and)\b/,1)[0];
  if (destination.test(head) || /^(?:mr|mrs|ms|dr|prof)$/.test(head) || unspecified.test(label) || /\bor\b/.test(label)) return false;
  if (/^(?:another|one of) /.test(label) && !words(label).some(w=>names.includes(w))) return false;
  const first=words(label)[0];
  if (!(names.includes(first) || relation.test(first) || /^(?:my|our|their|the|an?|his|her|another) .+/.test(label))) return false;
  // A bare “who” can ask about one joint gift to two people.
  if (!role) return true;
  // In “my uncle’s neighbor”, the uncle is not the recipient.
  // Look only at the participant, before a second action or venue.
  const [target,other]=recipient.split(" and ",2);
  if (relation.test(role)) {
    if (!eventWords(head.split("'s ").at(-1)!).has(eventWord(role))) return false;
    if (other && !/^(?:i|we|they|he|she|it) /.test(other) && !completedAction(words(other)[0])) return false;
  }
  // “My cousin” alone cannot answer “which cousin”. A name,
  // description or relative clause can distinguish one.
  return eventWord(target.replace(article,""))!==eventWord(role) ||
    /^ (?:from|who|by|near|beside) /.test(label.slice(target.length));
}

function explicitRecipient(label:string,names:readonly string[],nameOnly=false) {
  const target=label.split(/ (?:from|in|so|to|with|by|via|the (?:day|night|week|weekend) of) /,1)[0];
  if (!namedRecipient(target,undefined,names)) return false;
  const parts=words(target),last=parts.at(-1)?.replace(/'s$/,"");
  if (!last || parts.length>4 || nameOnly && !names.includes(last)) return false;
  if (parts.length===3 && /^(?:my|our)$/.test(parts[0]) && relation.test(parts[1]) && names.includes(last)) return true;
  if (relation.test(last) || person.test(last)) return parts.length===1 || article.test(target);
  return parts.length<=2 && parts.every(w=>names.includes(w));
}

const position=(w:string)=>relation.test(w) || person.test(w) ||
  /^(?:agent|instructor|tutor|librarian|courier|director|coordinator|editor|photographer|projectionist|walker|sitter|caretaker|treasurer|cashier|intern|landlord|landlady|receptionist|seller|buyer)$/.test(w);

// A nominal complement can be a feature or a destination ("with a
// label", "to my account"). Require a named participant or an actual
// relationship or occupation at the head of the recipient phrase.
function transactionParty(label:string,names:readonly string[],role?:string) {
  const head=label.split(recipientTail,1)[0].split(/ (?:through|over|along) /,1)[0];
  if (!head || /\b(?:or|and|either|stranger)\b/.test(head) ||
      /^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/.test(head)) return false;
  if (!namedRecipient(head,role,names)) return false;
  const parts=words(head),last=parts.at(-1)!;
  if (parts.length>5 || parts.some(w=>w.endsWith("'s"))) return false;
  if (names.includes(last) && explicitRecipient(head,names,true)) return true;
  if (parts.length===1) return relation.test(last);
  if (!article.test(head)) return parts.length===2 && position(parts[0]) && names.includes(last);
  return position(last) || parts.length>=3 && position(parts.at(-2)!) && names.includes(last);
}

// “To whom in Bath?” needs a person in Bath. Sending something
// directly to Bath or to a person's address is insufficient. Check
// the location before discarding any trailing scene information.
function locatedRecipient(question:string,actor:string) {
  const where=/ to ((?:at|in) (?!the |an? |my |our )([\p{L}-]+(?: [\p{L}-]+){0,3}))$/u.exec(question);
  if (!where || !plainObject(where[2]) || timeShift(where[1])) return;
  const location=where[1];
  return (label:string,item:string,lead:string,names:readonly string[],role?:string)=>{
    // A single coordinated dispatch can refer back to the addressee
    // of the item the speaker just prepared.
    if (/^(?:her|him|them)(?: |$)/.test(label) && /^(?:it|them)$/.test(item)) {
      const preparation=/^(i|we) (?:packed|wrapped|prepared|put together) (.+?) for (.+?) and(?:(?: then)? (i|we))?$/.exec(lead);
      if (!preparation || preparation[1]!==actor || preparation[4] && preparation[4]!==actor ||
          /\b(?:and|or|but|for|to)\b/.test(preparation[2]) ||
          !/^(?:her|him|them)(?: (?:on|by|via|yesterday|today)\b(?!.*\b(?:in|at|to|and)\b).*)?$/.test(label)) return;
      item=preparation[2];
      label=preparation[3];
    }
    const target=label.split(recipientTail,1)[0];
    if (!target || target===where[2] || !transactionParty(target,names,role)) return;
    const site=label.slice(target.length+1).replace(/ along with /," with ");
    if (startsWithItem(site,location) && !/\b(?:and|or|but)\b/.test(site)) return {item};
  };
}

// “The name of the coach” needs both the name and the title on the
// same person. A bare occupation, relation or day cannot answer it.
function recipientName(label:string,role:string|undefined,names:readonly string[]) {
  const parts=/^(?:(?:the|my|our|an?) ([\p{L}-]+) (?:(?:named|called) )?)?([\p{L}-]+(?: [\p{L}-]+)?)$/u.exec(label);
  if (!parts || role && parts[1]!==role) return false;
  const [,title,name]=parts;
  if (title && !relation.test(title) && !person.test(title) &&
      !/^(?:tailor|tutor|instructor|librarian|courier|director|photographer|editor)$/.test(title)) return false;
  return !relation.test(name) && !person.test(name) && !/^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/.test(name) &&
    explicitRecipient(name,names,true);
}

// An unspecified individual or a group cannot answer a request
// about the one person at the other end of a handoff.
function singleRecipient(label:string,names:readonly string[]) {
  if (/^an? /.test(label) || words(label).some(w=>/^(?:men|women|children)$/.test(w) ||
      w.endsWith("s") && (relation.test(w.slice(0,-1)) || person.test(w.slice(0,-1))))) return false;
  return explicitRecipient(label.replace(/ over (?:breakfast|brunch|lunch|dinner|supper)$/,""),names);
}

function recipientReference(reference:string|undefined,role:string|undefined,names:readonly string[],object:string) {
  if (!reference || /\b(?:and|or)\b/.test(reference) || unresolved.test(reference)) return false;
  // In a simultaneous handoff one can nearly collide with the recipient.
  // A near meeting by itself supplies no person for a later pronoun.
  const collision=/\b(?:i|we) (?:almost|nearly) (?:bumped|ran) into [\p{L}-]+ as (?:i|we)$/u.test(reference);
  if (uncertain.test(reference) && !collision) return false;
  // A prior “went to” can name the recipient of “I gave it to her”.
  // “I went to London” only gives a destination.
  const received=wentTo.exec(reference);
  if (received) return eventWords(received[1]).has(object) && namedRecipient(received[2],role,names);
  const called=/\b(?:i|we) called ([\p{L}-]+(?: [\p{L}-]+)?) (?:up )?to the (?:stage|mic|microphone|podium|front)$/u.exec(reference);
  if (called && !role) return explicitRecipient(called[1],names,true);
  const parts=words(reference);
  const [index,other]=parts.flatMap((w,i)=>names[i]===w && !relation.test(w)?[i]:[]);
  if (index===undefined || other!==undefined || /^(?:mon|tues|wednes|thurs|fri|satur|sun|to|yester)day$/.test(parts[index])) return false;
  const before=parts.slice(0,index).join(" ");
  let after=parts.slice(index+1).join(" ");
  // Separate a role introducing the one named participant from a
  // second person who might also be the recipient.
  const apposition=/^(?:our|my|the|an?) ([\p{L}-]+) (?=was |had |asked |said |needed )/u.exec(after);
  const title=apposition ?? /^was (?:one of )?(?:my|our|the|an?) ([\p{L}-]+)(?: |$)/u.exec(after);
  const occupation=title && (relation.test(title[1]) || person.test(title[1])) && title[1];
  if (occupation) after=after.slice(title[0].length);
  const earlier=parts.slice(0,Math.max(0,index-1));
  if (earlier.concat(words(after)).some(w=>relation.test(w) || person.test(w)) ||
      unspecified.test(reference) || /\b(?:with|to|for|beside|near|behind|by|towards?) (?:him|her|them|another)\b/.test(reference)) return false;
  if (role && occupation) return eventWord(role)===eventWord(occupation);
  if (role && index>0 && eventWord(parts[index-1])===eventWord(role)) return true;
  if (role && relation.test(role)) return false;
  if (collision || /\b(?:i|we) (?:saw|spotted|met|ran into|bumped into)$/.test(before) && /^(?:(?:as|when) (?:i|we))?$/.test(after)) return true;
  // A progressive verb alone can describe weather, a river or a date.
  if (before==="the" ||
      /^asked (?:him|her|them|(?:the|an?|my|our) .+? to)\b/.test(after)) return false;
  return !!occupation || /^(?:asked|wanted|needed|(?:still )?had|could|said|was (?:[a-z]+ )?(?:leaving|waiting|standing|working|visiting|walking|packing|calling|heading|looking|talking|shivering))\b/.test(after);
}

// In "the keys to the workshop", the first “to” belongs to the
// object. Keep that place in both object orders. The common shorter
// form "workshop keys" still needs every word of the requested place.
function destinationItem(topic:string) {
  const linked=/^(.+?) to (the|our|my|an?) (.+)$/.exec(topic.replace(article,""));
  if (!linked) return;
  const [,item,owner,place]=linked;
  if (!plainObject(item) || !plainObject(place)) return ()=>false;
  const keys=/\bkeys?$/.test(item);
  const compact=item.replace(/\bkeys?$/,key=>place+" "+key);
  const conflict=(asked:string,stated:string)=>/^(?:my|our)$/.test(asked) && /^(?:my|our)$/.test(stated) && asked!==stated;
  const asked=topic.split(" ")[0];
  return (thing:string)=>{
    const label=thing.replace(article,""),possessor=thing.split(" ")[0];
    if (conflict(asked,possessor) || /\b(?:and|or|from)\b/.test(label)) return false;
    if (keys && startsWithItem(label,compact)) return !conflict(owner,possessor);
    const stated=/^(.+?) (to|for) (the|our|my|an?) (.+)$/.exec(label);
    return !!stated && stated[1]===item && (keys || stated[2]==="to") &&
      !conflict(owner,stated[3]) && startsWithItem(stated[4],place);
  };
}

// Parse the requested item once. A modifier elsewhere in the story
// cannot describe this object. Always require explicit qualifiers.
function transferItem(topic:string,context:boolean) {
  const modifiers=words(transferNoun(topic));
  const head=modifiers.pop();
  if (!head) return;
  const object=eventWord(head),owner=!topic.includes("'s ") && /^(?:my|our) /.exec(topic)?.[0];
  const content=head==="collection" ? modifiers.at(-1) : topic.includes(" of ") ? words(topic).at(-1) : undefined;
  const referent=content && /^(?:first|last|rest)$/.test(head) ? eventWord(content) : object;
  const revised=revision.test(topic),original=originalVersion.test(topic);
  const portion=portionOf(topic);
  const writing=/\b(?:letter|message|note|card|email) of .+$/;
  const message=writing.exec(topic)?.[0];
  const terms=words(topic.replace(collection,"")).filter(w=>!/^(?:the|an?|my|our|of|from|with|to|down|on)$/.test(w));
  const required=(topic.match(qualifiers)??[]).map(eventWord);
  const inPassage=(lines:readonly string[])=>{
    const available=new Set(words(lines.join(" ")));
    const needed=terms.filter(w=>available.has(w)).map(eventWord).concat(required);
    return (thing:string,pronoun:boolean,lead:string,reference:string|undefined)=>{
      // The intended recipient modifies the item. It cannot fill the
      // actual recipient slot or contribute any missing item qualifiers.
      thing=thing.split(/ (?:intended|meant|destined) for /,1)[0];
      if (/^(?:it|them|whole thing|(?:[\p{L}-]+ )?copy)$/u.test(transferNoun(thing))) {
        // A second candidate would leave the item unresolved.
        if (!reference || /\b(?:and|or|but|another)\b/.test(reference)) return false;
        thing=reference.split(/ (?:in|inside|with|under) (?:my|our) /).at(-1)!;
        if (!words(thing).some((w,k,parts)=>eventWord(w)===referent &&
            (startsWithItem(parts.slice(k).join(" "),w) || itemEnd.test(" "+parts[k+1]) || completedAction(parts[k+1])))) return false;
      } else {
        const item=transferNoun(thing);
        if (owner && (item.includes("'s ") ||
            /^(?:my|our|his|her|their|your) /.test(thing) && !thing.startsWith(owner))) return false;
        const parts=words(item.replace(/^(?:this|that|those|these) /,""));
        const last=parts.at(-1);
        if (!last) return false;
        const mentions=eventWords(thing);
        if (eventWord(last)!==object &&
            (available.has(head) || !(last.length>=3 && head.startsWith(last) || content && mentions.has(eventWord(content))))) return false;
        // A shorter name can be enough in context. An explicit source
        // for the object must still identify the requested subtype.
        if (modifiers.length>1) {
          const subtype=eventWord(modifiers.at(-1)!);
          const origin=thing.split(" from ",2)[1]?.split(itemEnd,1)[0];
          if (parts.length>modifiers.length && !mentions.has(subtype) ||
              origin && !parts.some(w=>eventWord(w)===subtype) && !eventWords(origin).has(subtype)) return false;
        }
        if (modifiers.length && !revised && (parts.length>1 || !(pronoun || context)) &&
            !modifiers.some(w=>mentions.has(eventWord(w)))) return false;
      }
      if (portion && !portion(thing)) return false;
      if (message && !startsWithItem(writing.exec(thing)?.[0]??"",message)) return false;
      if (revised && (!revision.test(thing) && !/\bnew version\b/.test(thing) || originalVersion.test(thing)) ||
          original && revision.test(thing)) return false;
      const local=new Set(words(thing).map(eventWord));
      return needed.every(w=>local.has(w) || topic.includes(" of ") && !thing.includes(" of ") && eventWords(lead).has(w));
    };
  };
  return {object,inPassage};
}

// Check “Jo was the one I gave it to”, “gave it to Jo” and “gave Jo
// the lamp” against the same recipient and item rules.
function directTransfer({actor,verb,object,followup}:Transfer,line:string,names:readonly string[],pair:Pair,atScene:(tail:string)=>boolean,linked=false) {
  const newAction=(s:string)=>s.split(" and ").slice(1).some(part=>
    words(part).some(w=>!names.includes(w) && (completedAction(w) || completed(w,w))));
  return sending[verb].flatMap(v=>actions([line],actor,v).filter(({own,lead,rest})=>{
    if (!own) return false;
    // In “to Jo instead of Lee”, only Jo received it. Do not relax
    // uncertainty for “instead of giving it” or an alternative item.
    const contrast=/^(.+ to .+?) instead of (.+)$/.exec(rest);
    if (contrast && !unresolved.test(contrast[2]) && namedRecipient(contrast[2],undefined,names)) {
      const head=words(contrast[2]).at(-1)!;
      if (names.includes(head) || relation.test(head)) rest=contrast[1];
    }
    if (unresolved.test(rest) || v==="turn" && !/\bover\b/.test(rest) || !atScene(rest)) return false;
    if (followup && verb==="pass") rest=rest.replace(/^(?:along|on) /,"");
    const clause=rest.split(/ (?:then|but|because|when|before|after|while|during) /,1)[0].replace(/^(?:over|away|out|only) /,"");
    if (v==="present" || v==="surprise") {
      const [person,award]=clause.split(" with ",2);
      return !!award && (verb==="give" || verb==="surprise" || /^(?:medal|award|trophy|ribbon|bouquet|prize|certificate|plaque)$/.test(object)) &&
        !newAction(person) && pair(person,award,lead);
    }
    if (withRecipient(verb)) {
      const [item,person]=clause.split(" with ",2);
      if (!person || newAction(item) || verb==="drop" && !/^off | off$/.test(item)) return false;
      return pair(person,verb==="drop"?item.replace(/^off | off$/,""):item,lead);
    }
    const focus=/^(?:(.+?) was (?:the one|who)|it was (.+?)) (?:i|we)$/.exec(lead);
    if (focus && / to\b/.test(rest)) {
      if (linked) return clause.endsWith(" to") && pair(focus[1]??focus[2],clause.slice(0,-3),lead);
      return pair(focus[1]??focus[2],rest.split(/ to\b/,1)[0],lead);
    }
    if (linked) {
      const onward=/^(.+? to (?:the|my|our|an?) .+?) to (.+)$/.exec(clause);
      if (onward && !newAction(onward[1]) && pair(onward[2],onward[1],lead)) return true;
    }
    const [objects,label]=clause.replace(/^(it|them) (?:straight|directly) to /,"$1 to ").split(" to ",2);
    if (label && !/\bfor (?:that|his|her|their)\b/.test(objects) && !newAction(objects) &&
        objects.split(" and ").some(s=>pair(label,s,lead))) return true;
    return [...objects.matchAll(/ (?=(?:the|my|our|an?|all|that|this|those|these) )/g)].some(m=>{
      const person=objects.slice(0,m.index);
      return !newAction(person) && !/\b(?:of|for|and (?:i|we|they|he|she))\b/.test(person) &&
        !eventWords(person).has(object) && pair(person,clause.slice(m.index+1).split(" and ",1)[0],lead);
    });
  }));
}

// Gifts, deliveries and loans can also be reported from the recipient's perspective.
function otherTransfer({actor,verb}:Transfer,lines:readonly string[],index:number,pair:Pair,indirect?:IndirectTransfer) {
  let line=lines[index];
  // A borrower's later decision to get their own item can be open
  // while the loan itself is certain. Keep any uncertainty on the loan.
  if (verb==="lend") line=line.replace(/ while (?:she was|he was|they were) deciding whether to (?:buy|get|order) (?:one|their own|her own|his own)$/,"");
  if (unresolved.test(line) || uncertain.test(line) || /\b(?:without (?:(?:my|our) (?:knowledge|consent|permission)|(?:me|us) knowing|asking|permission)|against (?:my|our) (?:will|wishes))\b/.test(line)) return false;
  line=line.replace(/^(?:at|on|during|after|before) (?:the|our|my) (?:[\p{L}-]+ ){1,3}(?=(?:i|we) )/u,"");
  if (verb==="sell") {
    const bought=/^(.+?) bought (.+?) from (me|us)\b/.exec(line);
    return !!bought && bought[3]===(actor==="i"?"me":"us") &&
      !/\b(?:and|but|then|from|before|after|because|said|told|reported)\b/.test(bought[1]+" "+bought[2]) &&
      pair(bought[1],bought[2]);
  }
  // Receiving an item does not establish a payment or the specific
  // transaction or delivery channel the owner asked about.
  if (!generalTransfer(verb)) return false;
  if (indirect && verb==="hand" && line.startsWith(actor+" ")) {
    const hands=/^(?:i|we) (?:put|placed) (.+?) (?:into|in) (.+?'s) hands\b/.exec(line);
    if (hands) return pair(hands[2],hands[1]);
  }
  if (indirect?.supplier) {
    const supplier=actor+" had "+indirect.supplier+" ";
    if (line.startsWith(supplier)) {
      const order=/^(?:send|mail|deliver|ship) (.+)$/.exec(line.slice(supplier.length))?.[1];
      if (!order) return false;
      const [thing,label]=order.split(" to ",2);
      if (label) return pair(label,thing);
      const delivery=/^(.+?) ((?:the|an?|my|our) .+)$/.exec(order);
      return !!delivery && pair(delivery[1],delivery[2]);
    }
  }
  const gift=verb==="give" && /^(i|we) (?:presented|got to present) (.+?) with (.+)$/.exec(line);
  if (gift) return gift[1]===actor && pair(gift[2],gift[3]);
  const sent=verb==="send" && /^(i|we) had (.+?) (?:sent|mailed|delivered) to (.+)$/.exec(line);
  if (sent) return sent[1]===actor && pair(sent[3],sent[2]);
  const offered=indirect?.ownedLoan && /^(?:it|i|we) [a-z]+ed /.test(line)
    ? line.replace(/^[^,]+?,? so (?=(?:i|we) let )/,"") : line;
  const loan=verb==="lend" && /^(i|we) let (.+?) (?:use|borrow) (.+)$/.exec(offered);
  if (loan) return loan[1]===actor && pair(loan[2],loan[3]);
  const other=/^(.+?) (borrowed|received|got|took) (.+?)(?: from (me|us)\b.*)?$/.exec(line);
  if (other && (verb==="lend")===(other[2]==="borrowed") && !(other[2]==="took" && /^(?:give|send)$/.test(verb)) &&
      !/\b(?:said|told|asked|claimed|reported)\b/.test(other[1])) {
    // A later purchase or second loan can also end with “from us”.
    // Its lender cannot complete the first exchange.
    if (verb==="lend" && other[4] && /\b(?:from|and|then|while|before|after|but|because|when|so)\b/.test(other[3])) return false;
    const direction=other[4] ? other[4]===(actor==="i"?"me":"us") :
      verb==="lend" && other[3].startsWith(actor==="i"?"my ":"our ") && !other[3].includes(" from ");
    if (direction) return pair(other[1].replace(/^on \w+day,? /,""),other[3]);
  }
  if (verb!=="give" || /\b(?:by|took|stole)\b/.test(line) || /\b(?:gave|donated|handed)\b/.test(lines[index+1]??"")) return false;
  // Ownership or observing a distribution alone cannot identify the giver.
  const received=wentTo.exec(line);
  if (!received) return false;
  const from=/^(.+?) from (me|us)$/.exec(received[2]);
  if (from) return from[2]===(actor==="i"?"me":"us") && pair(from[1],received[1]);
  if (received[2].includes(" from ")) return false;
  const giver=/^(i|we) (?:distributed|gave out|handed out) (?:the|my|our) (?:gifts|presents|prizes|awards)$/.exec(lines[index-1]??"");
  return !!giver && giver[1]===actor && pair(received[2],received[1]);
}

// A fronted “to whom” and the recipient's account of a loan can
// name the same roles. Only invert an explicit “from me/us”.
function transferRequest(q:string) {
  q=q.replace(/ again$/,"");
  const front=/^to whom did (i|we) ([a-z]+) ((?:the|my|our|an?) .+)$/.exec(q);
  if (front) return {actor:front[1],action:front[2],item:front[3]};
  const reverse=/^who (borrowed|received|got|bought) ((?:the|my|our|an?) .+?) from (me|us)\b/.exec(q);
  if (reverse) return {actor:reverse[3]==="me"?"i":"we",action:reverse[1]==="borrowed"?"lend":reverse[1]==="bought"?"sell":"give",item:reverse[2]};
  const withPerson=/^who did (i|we) (share|leave|drop(?: off)?) ((?:the|my|our|an?) .+?) with(?: (?:at|in|on|before|after|during|over) .+)?$/.exec(q);
  if (withPerson) {
    const [,actor,action,item]=withPerson;
    if (action==="drop") return item.endsWith(" off") ? {actor,action,item:item.slice(0,-4)} : undefined;
    return {actor,action:action==="drop off"?"drop":action,item};
  }
  const direct=/^(who|(?:which|what) [\p{L}-]+) (did )?(i|we) ([a-z]+) ((?:the|my|our|an?) [^,]+?|it|them) to(?=$| (?:for|when|before|after|at|in|on|during|while|over|just|first|from) )/u.exec(
    q.replace(/^(?:can you remind me|remember|remind me,?) /,"").replace(/^which of (?:the|my|our) /,"which "));
  if (!direct) return;
  const [,field,did,actor,action,item]=direct;
  if (!withRecipient(action)) return {actor,action,item,past:!did,role:field.split(" ")[1]};
}

function directRequest(ask:string,q:string) {
  const request=transferRequest(q);
  if (!request) return;
  const {actor,action,item,past,role}=request;
  const verb=(Object.keys(sending) as (keyof typeof sending)[]).find(v=>past ? completed(v,action) : action===v);
  if (!verb || /^(?:wire|receive|award|surprise)$/.test(verb)) return;
  const introduced=/^(?:when|after) (?:i|we) [a-z]+ ((?:the|my|our|an?) .+?)(?: (?:at|on|in|near|by) .+?)?, /.exec(ask)?.[1];
  const topic=/^(?:it|them)$/.test(item) ? introduced : item.split(time,1)[0];
  if (!topic || /\b(?:and|or|but|if|that|which|who)\b/.test(topic)) return;
  return {actor,verb,topic,role};
}

// The person first told about an event can be the subject of the
// sentence. Require "first" on the telling, not on another call or date.
function firstListener(q:string) {
  const request=/^who did (i|we) (?:pass (?:on )?the news (?:about|of) (.+?)(?: on)? to|tell about (.+?)) first$/.exec(q);
  if (!request) return;
  const actor=request[1],subject=request[2]??request[3];
  if (!plainObject(subject.replace(article,""))) return;
  return (line:string)=>{
    const focus=/^(.+?) was the first (?:person|one) (i|we) told about (.+)$/.exec(line);
    if (focus && focus[2]===actor && focus[3]===subject) return focus[1];
    const front=/^the first (?:person|one) (i|we) told about (.+?) was (.+)$/.exec(line);
    if (front && front[1]===actor && front[2]===subject) return front[3];
    const told=/^(i|we) told (.+?) about (.+) first$/.exec(line);
    if (told && told[1]===actor && told[3]===subject) return told[2];
    const passed=/^(i|we) passed (?:on )?the news (?:about|of) (.+?)(?: on)? to (.+) first$/.exec(line);
    if (passed && passed[1]===actor && passed[2]===subject) return passed[3];
  };
}

// A monetary loan places its amount before or after the recipient.
// Preserve the entire amount and compare the purpose on the loan itself.
function moneyLoan(q:string) {
  const request=/^who did (i|we) (?:lend|loan) ((?:[a-z0-9-]+ ){1,4}(?:dollars?|bucks?|euros?|pounds?)) to(?: for (.+))?$/.exec(q);
  if (!request || request[3] && !plainObject(request[3].replace(article,""))) return;
  const money=(s:string)=>s.replace(/\bbuck(s?)\b/g,"dollar$1");
  const purpose=(s:string)=>s.replace(article,"").replace(/^replacement /,"new ");
  const amount=money(request[2]);
  return (line:string)=>{
    const action=/^(i|we) (?:lent|loaned|spotted) (.+)$/.exec(line);
    if (!action || action[1]!==request[1]) return;
    const [loan,reason]=money(action[2]).split(/ (?:and|but|when|because|after|before|so) /,1)[0].split(" for ",2);
    if (request[3] && (!reason || purpose(reason)!==purpose(request[3]))) return;
    if (loan.startsWith(amount+" to ")) return loan.slice(amount.length+4);
    if (loan.endsWith(" "+amount)) return loan.slice(0,-amount.length-1);
  };
}

// "At the beginning of the concert" needs more than "at the
// concert". Prefer a time attached to the handoff over a lead-in,
// and stop before a later activity can donate its own timing.
function transferPhase(occasion:string) {
  const request=/\bat the (start|beginning|opening|end|close|finish) of ((?:the|my|our) .+)$/.exec(occasion);
  if (!request || !plainObject(request[2].replace(article,""))) return;
  const opening=(s:string)=>/^(?:start|opening|beginning|began|started|opened|set off|got under ?way)$/.test(s);
  const matches=(text:string)=>{
    const stated=/\b(at|before|after) the (start|beginning|opening|end|close|finish) of (.+)$/.exec(text);
    if (stated) return stated[1]==="at" && opening(stated[2])===opening(request[1]) &&
      (startsWithItem(stated[3],request[2]) || stated[3].startsWith(request[2]+" i ") || stated[3].startsWith(request[2]+" we "));
    const change=/\b(when|as|before|after) ((?:the|my|our) .+?) (began|started|opened|set off|got under ?way|ended|closed|finished)\b/.exec(text);
    if (change) return /^(?:when|as)$/.test(change[1]) && change[2]===request[2] && opening(change[3])===opening(request[1]);
  };
  return (line:string,rest:string)=>{
    const tail=words(rest).join(" ").split(/ (?:and|then|but|because|so) /,1)[0];
    const lead=line===rest ? "" : words(line).join(" ").slice(0,-rest.length);
    return matches(tail) ?? matches(lead) ?? false;
  };
}

// An immediate correction can replace the name without repeating the
// item. Do not choose a recipient from the unrevised part of the source.
const correction=/^(?:no|wait|sorry|my mistake|correction|actually|in fact),? (?:(?:that|it) was\b|(?:i|we) (?:gave|sent|lent|handed|passed|loaned|told|meant|sold|paid|left|dropped|shared|emailed|mailed|texted|shipped|forwarded|transferred|donated|tossed|wired|awarded|surprised)\b|(?:i|we) kept (?:it|them)(?: instead)?$)/;
function retracted(line:string,following:string) {
  return disavowed.test(following) || correction.test(following) || correction.test(line.split(", ").slice(1).join(", ")) ||
    /^(?:it was (?:a joke|actually)|i got that wrong|(?:i|we) got (?:the|his|her|their) name wrong|(?:i|we) must have been mistaken)\b/.test(following) ||
    /\b(?:as a joke|was kidding|was joking)\b/.test(line);
}

// A second “then I gave it to …” need not repeat the object. Use that
// reference only to veto ambiguity. “He gave it to …” has a new sender.
function anotherHandoff({actor,verb}:Transfer,rest:string,following:string,sameScene:(text:string)=>boolean) {
  const repeated=(text:string,implicit=false)=>{
    const next=/^(?:(?:later|then|next|afterwards),? )?(?:(i|we) )?(?:(?:later|then|also) )?([a-z]+) (?:it|them)(?: over| on| along| back)? to\b/.exec(text);
    return !!next && (next[1]?next[1]===actor:implicit) && sending[verb].some(v=>completed(v,next[2])) && sameScene(text);
  };
  const next=rest.split(/ (?:and|but) /,2)[1];
  return repeated(following) || !!next && repeated(next,true);
}

export function recipient(ask:string,q?:string):Check|undefined {
  const exchange=q && q===ask && qualifiedExchange(q,position);
  if (exchange) {
    const check:Check=(source,original)=>{
      const {lines,passage}=transferLines(source,original);
      const names=transferNames(lines,passage);
      // A second transfer of “it” can leave the recipient uncertain.
      const verbs=/\b(?:gave|handed|lent|left|sold|brought|took|returned|sent|passed|borrowed|received)\b/g;
      if (lines.join(" ").match(verbs)?.length!==1) return false;
      return lines.some((line,i)=>{
        if (unresolved.test(line) || uncertain.test(line) || retracted(line,lines[i+1]??"") || performedHandoff(line)) return false;
        const label=exchange.recipient(line);
        if (!label) return false;
        const people=exchange.kind==="care" ? names[i].map(w=>w.replace(/'s$/,"")) : names[i];
        return exchange.kind==="role" ? explicitRecipient(label,people,true) : transactionParty(label,people);
      });
    };
    check.transaction=exchange.kind;
    return check;
  }
  const mail=q && addressee(q),route=q && routeHandoff(q);
  if ((mail || route) && q!==ask && ask.includes(",")) return ()=>false;
  const qualified=mail || route || q && q===ask && (firstListener(q) ?? moneyLoan(q));
  if (qualified) {
    const check:Check=(lines,passage)=>{
      const names=transferNames(lines,passage);
      return lines.filter((line,i)=>{
        if (unresolved.test(line) || uncertain.test(line) || retracted(line,lines[i+1]??"")) return false;
        const label=qualified(line);
        return !!label && explicitRecipient(label,names[i],!!(mail || route));
      }).length===1;
    };
    if (route) check.verifiedRole=/^which (\w+) did /.exec(ask)?.[1];
    return check;
  }
  const frame=framedTransfer(ask),situated=situatedRecipient(ask);
  const indirect=frame ? undefined : indirectTransfer(ask);
  if (indirect===null) return ()=>false;
  const request=frame ?? indirect ?? (q && directRequest(ask,q));
  if (!request) return;
  const {actor,verb,topic}=request;
  const role="role" in request ? request.role : undefined;
  const occasion=indirect || frame?"":ask.split(",",1)[0].replace(/ to$/,"");
  // A named occasion has the same meaning before and after the question.
  const event=occasion.replace(/^(?:.+? (?:to|from (?:me|us))|to whom .+?) (?=(?:before|during|after) )/,"");
  const together=simultaneous(event),setting=scene.exec(event),phase=transferPhase(event) ?? travelHandoff(event);
  const located=!indirect && locatedRecipient(event,actor);
  const purpose=!indirect && handoffPurpose(event,actor);
  const bounded=sceneMarker.test(event);
  const sameScene=(text:string)=>!bounded || !sceneMarker.test(text) || together([text],0);
  const place=setting && /^(?:at|in|on)$/.test(setting[1]) && plainObject(setting[2])
    ? eventWord(setting[2].split(" ").at(-1)!) : undefined;
  const destination=!indirect && !frame && destinationItem(topic),set=!indirect && !frame && keySet(topic);
  const requested=transferItem(topic,!!(setting || ask.includes(",") || role));
  if (!requested) return;
  // The opposite view of a sale has its own verb. A bare sale question
  // may rely on this check only with a complete, literal item.
  const sale=verb==="sell" && !role && q===ask && plainObject(topic.replace(article,"")) &&
    /^who (?:bought .+ from (?:me|us)|did (?:i|we) sell .+ to)(?: again)?$/.test(ask);
  const transfer={actor,verb,object:requested.object,followup:indirect?.followup};
  const namedDelivery=verb==="send" && indirect?.requires==="name";
  const check:Check=(source,original)=>{
    const {lines,passage}=transferLines(source,original);
    const report=(frame || situated) && clauses(normalized(passage).toLowerCase());
    const complete=report && report.length===lines.length && singleExchange(report,frame) &&
      report.every((s,i)=>s===lines[i] && !unresolved.test(s) && !uncertain.test(s));
    if (frame && !complete) return false;
    if (indirect?.ownedLoan && (lines.join(" ").match(/\b(?:lent|loaned|borrowed|let)\b/g)?.length!==1 ||
        /\b(?:wished|supposed|imagined|said|heard|thought|would|might|should)\b/.test(lines.join(" ")))) return false;
    // A separate purchase of another item does not change the buyer.
    // A second trade of this item, even as "it", is ambiguous.
    if (verb==="sell" && lines.some(line=>{
      const trades=line.split(/\b(?:sold|bought) /);
      return trades.length>2 || trades.length===2 && /^(?:it|them)\b/.test(trades[1]);
    })) return false;
    if (indirect?.followup && !singleHandoff(lines,passage,namedDelivery)) return false;
    const names=transferNames(lines,passage),matches=requested.inPassage(lines);
    let competing=false;
    const statement=(line:string,i:number)=>{
      if (retracted(line,lines[i+1]??"")) return false;
      const subject=situated && complete && lines.length<=2 && situated(line,lines[i-1]);
      if (subject && recipientName(subject,undefined,names[i])) return true;
      if (indirect?.requires || destination) {
        const reports=destination ? /\b(?:lent|loaned|borrowed|handed|passed|gave|sent|received)\b/g :
          verb==="lend" ? /\b(?:lent|loaned|borrowed)\b/g : /\b(?:handed|passed|gave)\b/g;
        if ((line.match(reports)?.length??0)>1) return false;
      }
      const atScene=(tail:string)=>{
        if (performedHandoff(tail)) return false;
        if (frame) return framedScene(frame,line,tail,names[i],lines[i-1]);
        if (indirect) return transferSetting(indirect,line,tail,lines[i-1]);
        if (phase) return phase(line,tail);
        if (purpose) return purpose(line,tail);
        if (!bounded) return together(lines,i,tail);
        const {lead,local,report}=handoffClause(line,tail,names[i]);
        if (setting && withRecipient(verb)) {
          const where=setting[0].trim();
          if (!report.startsWith(where+" "+actor+" ") &&
              !local.split(/ (?:before|after|while|when|during|until) /,1)[0].endsWith(" "+where)) return false;
        }
        if (place && !eventWords(report).has(place)) {
          // An adjacent encounter can introduce both pronouns.
          if (!/\b(?:it|them) to (?:her|him|them)\b/.test(report) || !i ||
              /\b(?:at|in|on) (?:the|our|my|an?) /.test(report) || !eventWords(lines[i-1]).has(place)) return false;
        }
        return together(lines.with(i,report),i,local) || handoffBoundary(event,actor,lead,local) ||
          !!renovationWord(event,actor,report);
      };
      const pair:Pair=(person,thing,lead="")=>{
        if (!thing || unresolved.test(person+" "+thing)) return false;
        if (located) {
          const delivery=located(person,thing,lead,names[i],role);
          return !!delivery && (destination ? destination(delivery.item) : set ? set(delivery.item) :
            matches(delivery.item,false,lead,undefined));
        }
        if (frame) {
          if (!lead && frame.verb==="lend") {
            for (const prefix of [frame.occasion,frame.setting])
              if (prefix && person.startsWith(prefix+", ")) person=person.slice(prefix.length+2);
          }
          const target=person.split(/ (?:and|then|by|via|over|as|so|the day) /,1)[0].split(time,1)[0];
          const prior=lead.replace(/ (?:so|and|then)(?: i| we)?$/,"");
          if (!framedItem(frame,thing.replace(/ (?:straight|directly)$/,""),lead,prior && prior!==actor ? prior : lines[i-1])) return false;
          // An explicit receipt or title can follow the one named
          // participant. Do not attach it to a bystander or competitor.
          const dispatch=frame.owned==="received" && !line.startsWith(target+" received ") && !line.startsWith(target+" got ");
          if (dispatch || frame.verb==="award" && role && !recipientName(target,role,names[i]))
            return (!role || position(role)) && names[i].filter(Boolean).join(" ")===target &&
              recipientName(target,undefined,names[i]) && confirmedParticipant(frame,lines[i+1]);
          return frame.named || role ? recipientName(target,role,names[i]) : singleRecipient(target,names[i]);
        }
        const label=person.split(time,1)[0].replace(/ (?:just|right)$/,"");
        if (!label) return false;
        if (sale && thing.split(time,1)[0].replace(article,"")!==topic.replace(article,"")) return false;
        if (destination) return !/\b(?:and|or)\b/.test(label) && destination(thing) &&
          explicitRecipient(label,names[i]) && (!role || namedRecipient(label,role,names[i]));
        const prior=lead.replace(/ (?:so|and|then)(?: i| we)?$/,"");
        const j=prior && prior!==actor ? i : i-1,reference=j===i ? prior : lines[j];
        const pronoun=/^(?:him|her|them)$/.test(label);
        if (indirect) {
          if (indirect.requires==="name") {
            // “Our coach Lee asked for the chart, so I sent it to
            // her.” Both references need the sole subject and object
            // of the request in the very same sentence.
            if (pronoun && /^(?:it|them)$/.test(thing)) {
              const asked=/^(.+?) asked for (.+) (?:and|so) (i|we)$/.exec(lead);
              if (!asked || asked[3]!==actor || asked[2].replace(article,"")!==topic.replace(article,"")) return false;
              return introducedItem(indirect,asked[2]) && recipientName(asked[1],role,names[i]);
            }
            // A borrower can confirm a loan. Merely receiving an item
            // cannot establish how the speaker sent it.
            if (!lead ? verb!=="lend" : !/^(?:i|we)(?: (?:had|just|once|finally))*$/.test(lead)) return false;
            return introducedItem(indirect,thing) && recipientName(namedDelivery ? withoutPackaging(label) : label,role,names[i]);
          }
          if (!introducedItem(indirect,thing)) return false;
          if (indirect.requires==="handoff") return explicitRecipient(label.split(" between ",1)[0],names[i]);
          if (indirect.verb==="lend" && /^the (?:boy|girl|person|man|woman|neighbor|neighbour|friend) who (?:walks|feeds|looks after|cares for|teaches|coaches|tutors) (?:my|our) (?:dog|cat|kids|children|son|daughter)$/.test(label)) return true;
          if (indirect.followup) return !pronoun && singleRecipient(label,names[i]);
          if (!pronoun) return explicitRecipient(label,names[i]);
          if (indirect.verb==="lend" && reference?.includes("'s ") && timeShift(line)) return false;
          const nearby=adjacentParticipant(indirect,reference);
          return !!nearby && explicitRecipient(nearby,names[j].map(w=>w.replace(/'s$/,"")));
        }
        const identified=pronoun ? !sale && recipientReference(reference,role,names[j],transfer.object) :
          generalTransfer(verb) ? namedRecipient(label,role,names[i]) : transactionParty(label,names[i],role);
        return identified && (set ? set(thing,reference) : matches(thing,pronoun,lead,reference));
      };
      if (indirect?.method) {
        const sent=outgoingMessage(indirect,line);
        if (!sent) return false;
        if (sent!==true) return pair(sent.label,sent.item);
      }
      if (frame?.owned) {
        // "Jia received my brochure" identifies the recipient
        // without claiming that the owner handed it over personally.
        const received=/^(.+?) (?:received|got) (.+)$/.exec(line);
        if (received && received[2]===topic+" "+frame.setting)
          return atScene(line) && recipientName(received[1],undefined,names[i]);
        const result=wentTo.exec(line);
        if (result) return result[1]===topic && atScene(line) && pair(result[2],result[1]);
      }
      const direct=directTransfer(transfer,line,names[i],pair,atScene,!!(destination || set));
      if (direct.length>1 || direct.some(({rest})=>anotherHandoff(transfer,rest,lines[i+1]??"",sameScene))) competing=true;
      return !!direct.length || atScene(line) && otherTransfer(transfer,lines,i,pair,indirect);
    };
    // A second matching report in the same source leaves the recipient
    // just as ambiguous as two independent qualifying sources.
    return lines.filter(statement).length===1 && !competing;
  };
  if (frame) {
    if (verb==="lend") check.transaction="loan";
    if (frame.owned || verb==="send" || verb==="forward" || verb==="receive") check.transaction="delivery";
    if (verb==="award") check.transaction="role";
    if (role) check.verifiedRole=role;
  }
  if (sale) check.transaction="sale";
  if (indirect?.ownedLoan) check.transaction="loan";
  return check;
}
