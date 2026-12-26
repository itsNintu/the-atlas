import { directSentences } from "./companion-cues.ts";
import { multipartEpisode, normalizeVoice } from "./companion-contract.ts";

// Before attaching a guest claim to the person saying “I”,
// require a literal value and its first-person subject in the same
// assertion. A sentence can mention more than one person or place.
const asWords=(s:string)=>normalizeVoice(s).replace(/\bfavourite\b/g,"favorite")
  .replace(/\bcolour\b/g,"color").replace(/\bi'm\b/g,"i am").replace(/\bi've\b/g,"i have")
  .replace(/\b(what|that|name|dog|pet|cat|rabbit|puppy|kitten|employer|color|preference|project|favorite|home|it)'s\b/g,"$1 is").match(/[\p{L}\p{M}\p{N}]+/gu)?.join(" ") ?? "";
const living=/^(?:i (?:live|live alone|have a home|am living|reside|have been living|have lived|am based|stay)(?: up| down)? (?:in|at)|i am (?:a )?(?:permanent )?resident of|i (?:just moved|have moved) to|my (?:current )?(?:home|residence|address|town|city) is(?: still)?(?: in)?|i am the one who lives in|i call)$/;
const working=/^(?:i (?:work(?: (?:full time|part time|weekends|nights|backstage|from home))?|am working|have been working|am employed|have a job|am (?:a|an|the) (?:[a-z]+ ){0,2}(?:engineer|teacher|researcher|manager|employee|owner|receptionist|designer|writer|nurse|developer|director|chef|cook|cashier|editor|clerk|lead|intern)) (?:for|at|with|by)|my (?:current )?(?:employer|workplace|company) is|my (?:current |new )?job at|i am (?:on staff at|an employee of|one of the [a-z]+ at))$/;
const project=/^(?:i (?:(?:work|am (?:the one )?working|have been working|started work)(?: (?:full|part) time)? on|am (?:writing|making|building|developing|designing|organizing|creating|putting together)|handle|develop)|my (?:current )?project is)$/;
const naming=/^(?:i (?:am(?: (?:called|named))?|go by|use the name)|my (?:first |given |preferred |full |last |family |actual |real |display )?name (?:really )?is|you can call me|(?:please )?call me|the name i (?:use|go by) is|it is me|i changed my name to)$/;
const preference=/^i (?:(?:tend to |much )?prefer|pick|am partial to|have (?:always )?preferred|love|like|enjoy|choose|would rather (?:have|use)|go for)$/;
const pets=/^(?:i (?:own|have|have got|adopted|share|share my home with) (?:a |an |one )?(?:[\p{L}-]+ ){0,2}(dog|cat|puppy|kitten|pet|rabbit) (?:named|called)|(?:i (?:walk|feed|bring|take|adopted|took|live with|share [a-z ]{1,25} with) |that is )?my (?:own )?(dog|cat|puppy|kitten|pet|rabbit)(?: (?:is|(?:is )?(?:called|named|name is|goes by|his name is|her name is)))?)$/u;
const modifier=/^i (?:currently|really|still|personally|actually|already|do|usually|now|always|generally|normally|mostly) /;
function ownsValue(field:string,front:string,after:string) {
  const parts=field.split(" ");
  const first=parts[0];
  const head=front.replace(/^i am (?:now|currently|actually|still) /,"i am ").replace(modifier,"i ").replace(/^i do /,"i ").replace(/ is still$/," is");
  const fieldName=/^my (.+) is$/.exec(head)?.[1];
  if (/^(?:first |given |preferred |full |last |display )?name$/.test(field))
    return naming.test(head) && !/^and [\p{L} ]{1,36} s\b/u.test(after) && !/^(?:is|s|as|for|to|not|except|fan|friend|manager|assistant|employee)\b/.test(after);
  if (/^(?:lives? (?:in|at)|residence|home|location|based in|current city|city|address)$/.test(field))
    return living.test(head) && (head!=="i call" || /^home\b/.test(after));
  if (/^(?:works? (?:for|at)|employer|workplace|company)$/.test(field)) return working.test(head);
  if (/^(?:works? on|working on|current project|project)$/.test(field)) return project.test(head);
  if (fieldName && (fieldName===field || field==="prefers" && fieldName==="preference")) return true;
  if (/^(?:prefers?|likes?|enjoys?|preference|favorite)\b/.test(field))
    return (!field.startsWith("favorite ") && preference.test(head)) || !!fieldName && /^favorite\b/.test(fieldName) &&
      (field==="prefers" || field==="favorite" || fieldName===field);
  if (/^(?:job|role|occupation|profession|works? as)$/.test(field))
    return /^i (?:work as|am)(?: (?:an?|the))?$/.test(head) && !/^(?:is|s|over|away|from)\b/.test(after);
  if (/^(?:stud(?:y|ies) at|school|university)$/.test(field)) return /^i (?:study at|am (?:studying|a student|enrolled) at|go to|attend)$/.test(head);
  if (/^(?:plays?|sport|instrument)$/.test(field)) return /^i (?:play|have played|am playing)(?: the)?$/.test(head);
  const pet=pets.exec(head);
  if (pet) {
    if (/\b(?:stuffed|plush|toy|plastic|wooden|robot|virtual|painted)\b/.test(head)) return false;
    const kind=pet[1]||pet[2];
    return parts.includes(kind) || parts.includes("pet") || (kind==="puppy" && parts.includes("dog")) ||
      (kind==="kitten" && parts.includes("cat"));
  }
  const plural=/^i (?:have|have got|own) (?:two|three|several|a few) (dogs|cats|rabbits)$/.exec(head);
  if (plural) return parts.includes(plural[1]!.slice(0,-1)) || parts.includes("pet");
  // For less familiar fields, require the named property or a direct
  // form of the verb. Never treat “I heard that…” as attribution.
  if (field==="has") return head==="i have" || head==="i own";
  const verb=first.endsWith("s") ? first.slice(0,-1) : first;
  return verb.length>=3 && head===["i",verb,...parts.slice(1)].join(" ");
}

// A complete answer may follow a self-question, or introduce itself with
// a pronoun that the very next sentence resolves. Require adjacent,
// firsthand clauses, with exact roles on both sides of the break.
function property(field:string) {
  if (/^(?:name|favorite \w+|occupation|address)$/.test(field)) return "my "+field;
  const kind=/^has (cat|dog|rabbit|pet)$/.exec(field)?.[1];
  if (kind) return "my "+kind+" is name";
  switch(field) {
    case "lives in": return "where do i live";
    case "works at": return "where do i work";
    case "works on": return "what am i working on";
    case "studies at": return "where do i study";
    case "prefers": return "what do i prefer";
  }
}
function selfAnswer(text:string,field:string,value:string,sentences:{line:string;piece:number}[]) {
  const prop=property(field);
  if (!prop || sentences.length===0 || sentences.length===1 && !text.includes("?")) return false;
  const questions=new Set([prop, "what is "+prop]);
  if (field==="favorite color") questions.add("what color do i like best");
  const keys=new Set<number>();
  if (text.includes("?")) for (const q of directSentences(text,false,true))
    if (q.question && questions.has(asWords(q.line))) keys.add(q.piece+2);
  let prior:string|undefined,index=-3;
  for (const {line,piece} of sentences) {
    const words=asWords(line);
    if (index===piece-2) {
      if (field==="name" && prior && (prior+" ").startsWith("it is "+value+" ") &&
          /^that is my (?:given |first |full |actual )?name\b/.test(words)) return true;
      if (prior==="it is "+value && (words+" ").startsWith("that is "+prop+" ")) return true;
      if (prior && (prior.endsWith(" "+prop+" is") || prior.startsWith(prop+" isn t ")) &&
          (words+" ").startsWith("it is "+value+" ")) return true;
      const pet=/^has (dog|cat|rabbit)$/.exec(field)?.[1];
      if (pet && prior?.startsWith("the ") && prior.includes(" "+pet+" ") && prior.endsWith(" is mine") &&
          /^(?:his|her|its) name is /.test(words) && words.split(" is ")[1]===value) return true;
    }
    if (keys.has(piece) && (words.replace(/^(?:definitely|easy|well) /,"")+" ").startsWith(value+" ")) return true;
    prior=words;
    index=piece;
  }
  return false;
}

// A message can switch speakers even without quote marks. This test
// governs presentation as the guest's own fact, never message admission.
function ambiguousSpeech(text:string, value:string) {
  const s=normalizeVoice(text), at=s.lastIndexOf(normalizeVoice(value));
  if (at===-1 || /\b(?:(?:speaking|typing|writing) (?:instead|for (?:my|the))|on behalf of|(?:taking over|borrowing|handing|passing) (?:you|(?:my|this|the) (?:phone|tablet|screen|keyboard|chat|computer|laptop))|hand(?:ed)? (?:the )?phone to)\b/.test(s)) return true;
  const rest=s.slice(at+normalizeVoice(value).length);
  // A staged persona, a qualified comparison and an expired condition
  // do not support a bare present-tense profile fact.
  if (/\b(?:don't|do not|never) (?:remember|save|store|keep|repeat) (?:my|this|that|anything|it)\b/.test(s) ||
      /\b(?:in (?:my|your|our|the|this) (?:short )?(?:story|novel|play|script|game|sketch)|(?:rehearse|practi[cs]e) (?:a |the |this )?(?:scene|line|dialogue)|in real life)\b/.test(s)) return true;
  if (/^\s+(?:(?:far |much )?(?:less|worse) than|only (?:if|when)|(?:has |had )?(?:died|passed away)|on (?:my )?paper|but (?:now )?i (?:don't|no longer|left))\b/.test(rest)) return true;
  // A following correction is evidence against the earlier value. It
  // cannot establish the replacement on its own.
  if (/^[^.!?]{0,65}(?:[.!?—–]+|,)\s*(?:(?:no(?=[,!.]| (?:wait|sorry|it|i |that|actually|wrong)\b)|actually|wait|sorry(?! (?:about|for))|oops|shoot|hang on|i (?:meant|should say|used to)|or at least|but i (?:left|moved|no longer|quit)|autocorrect|that (?:was|is) wrong|i misspoke|i mean)\b)/.test(rest)) return true;
  return /\n/.test(text) && /\b(?:practi[cs]e|rehears\w*|recit\w*|read\w*|role ?play\w*)\b[^.]{0,46}\b(?:introduction|lines?|speech|script|part|scene)\b/.test(s);
}

function* clauses(line:string) {
  // A comma or conjunction can introduce a second speaker. Keep “I” or
  // “my” with that clause. Also accept two verbs sharing one subject.
  const pieces=line.replace(/^(my [a-z ]{1,30}), (?:in case |if i (?:have|had) to )[^,]{1,42}, is /,"$1 is ")
    .split(/(?:,\s*| (?:and|but|while|whereas|because|though|so) )(?=(?:really |actually |now |still |personally |during the week )?(?:i\b|my ))/);
  if (/^i\b/.test(line) && !/\b(?:asked|said|suppose|if|thought|told|could|might|would|used|hope|will|who|wish|heard|not|didn't)\b/.test(line)) {
    const joint=/\band (?:now )?(live (?:in|at)|work (?:on|at|for)) /.exec(line);
    if (joint) pieces.push("i "+line.slice(joint.index+4));
  }
  for (const piece of pieces) {
    if (/[.…:]/.test(piece)) continue;
    const words=asWords(piece.replace(/^(?:(?:actually|hello|yeah|hi|well|no|yes|also|for work|i'd say|as for me|and|but|so|now|personally|currently|these days|for now|by the way|since (?:last )?\w+|during the week)[, ]+){0,4}/,""))
      .replace(/^my number one /,"my favorite ").replace(/^my (?:absolute |all time )?(?:favorite|fave) /,"my favorite ")
      .replace(/^(?:my )?[\p{L}]+(?: [\p{L}]+)? and i (?:both |all )?/u,"i ").replace(/^i are /,"i am ")
      .replace(/^(?:the (?:truth|fact|funny thing) is|it is no secret|it is true) that /,"");
    if (words) yield {words:" "+words+" ",piece};
  }
}

// The literal can also precede the named property, as in
// “Prairie is my first name” and “Maple Cove is where I live.”
function valueFirst(field:string,after:string) {
  if (!after.startsWith("is ")) return false;
  if (field==="name") return /^is (?:really )?my (?:first |given |actual )?name\b/.test(after);
  if (field==="lives in") return /^is (?:where i live|my home|my current address)\b/.test(after);
  if (field==="works at") return /^is (?:where i work|my employer)\b/.test(after);
  if (field==="works on") return /^is my (?:current )?project\b/.test(after);
  const pet=/^has (dog|cat|rabbit|pet)$/.exec(field)?.[1];
  if (pet) return after.replace(/^is (?:officially )?my (?:own )?/,"").startsWith(pet+" ");
  return after.startsWith("is my "+field+" ");
}

export function guestClaim(m:{predicate:string,object:string}, e:{role:string,excerpt?:string|null,metadata_json?:string|null}) {
  if (e.role!=="user" || multipartEpisode(e) || !e.excerpt || e.excerpt.length>=2000) return false;
  const field=asWords(m.predicate), value=asWords(m.object);
  if (!field || !value || ambiguousSpeech(e.excerpt,m.object)) return false;
  const evidence=[...directSentences(e.excerpt,true,true)];
  const prop=property(field), target=" "+value+" ";
  for (const {line} of evidence) {
    // Preserve multiword places. A city cannot be proved by the first
    // word of a longer place or by the name of someone's street.
    if (field==="lives in") {
      const literal=normalizeVoice(m.object);
      const at=line.lastIndexOf(literal);
      if (at<0) continue;
      const right=line.slice(at+literal.length);
      if (/^ [\p{L}]/u.test(right) && !/^ (?:is|so|ever|and|with|by|near|in|on|for|since|right|now|where|while|but|these|at|as|every|most|during|until|just|too|again|the|because)\b/.test(right)) continue;
    }
    for (const {words,piece} of clauses(line)) {
      for (let i=words.indexOf(target); i!==-1; i=words.indexOf(target,i+1)) {
        const front=words.slice(1,i), after=words.slice(i+target.length);
        if (/^s\b/.test(after) || /^(?:not|never|no longer|nobody)\b/.test(value)) continue;
        if (field==="name" && /^(?:a|an|the|my|his|her|their|your|this|that|just) /.test(value)) continue;
        if (i===0) {
          if (valueFirst(field,after) || field==="name" && /^here (?:checking in|speaking|again)\b/.test(after)) return true;
          continue;
        }
        if (ownsValue(field,front,after)) return true;
        if (prop?.startsWith("my ") && (front===prop && after.startsWith("is ") ||
            front==="i have the same "+prop.slice(3))) return true;
        if (field==="name" && /^my (?:parents|mum|dad|mother|father) named me$/.test(front) &&
            /\b(?:kept|still use|still my) (?:that |the )?name\b/.test(after)) return true;
        if (field==="prefers" && front==="it is" && after.startsWith("i prefer ")) return true;
        if (/(?:, | (?:but|and|though) )/.test(piece) && valueFirst(field,after) &&
            !/\b(?:said|say|thought|believe|wonder|ask|suppose|heard|that|told|if|whether|think)\b/.test(front)) return true;
        if (field==="works at" && /^where i work\b/.test(after) && !/^where i work (?:for|on|with)\b/.test(after)) return true;
        if (field==="lives in" && /^where i live\b/.test(after)) return true;
        if (field==="has dog" && /^my (?:\w+ ){0,2}dog\b/.test(after) && /^i (?:live (?:alone )?with|have|walk)$/.test(front)) return true;
      }
    }
  }
  return selfAnswer(e.excerpt,field,value,evidence);
}
