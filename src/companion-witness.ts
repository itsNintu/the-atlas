import {completed,spatialDetail} from "./companion-questions.ts";
import {queryTerms} from "./memory-index.ts";

// A family role belongs to the existing relationship lookup.
// A name in a personal account can indicate a bystander, a recipient,
// someone giving instructions, or the performer. For a bare question
// about a named action require the speaker's own observation, an explicit
// past verb and an answer separate from the setting named in the query.
const observed=/^(?:while|as) (?:i|we) (?:watched|looked on|stood by)$/;
const prefix=/^(?:i|we) (?:watched|saw) /;
const named=/^(where|how) did ([\p{L}-]{2,26}) ([a-z]{2,23}) ((?:the|a|an) (?:[\p{L}-]+ ){0,4}?[\p{L}-]+)(?: ((?:at|in|on|during|near|by|through|into|to) (?:the )?[\p{L}-]+(?: [\p{L}-]+){0,4}))?$/u;
const edge=/\b(?:i|we|you|your|me|us|our|my|his|her|its|he|she|they|their|it|this|that|there|those|and|or|if|when|still|now|but|except|while|after|before|says?|do|did|does|will|can|would|could|shall|which|who|why|with|instead|without|from|on|in|during|by|near|at|for|to|next|last|first|earlier|later|then|again|ever)\b/;
const person=/^(?:\p{Lu}[\p{Ll}\p{M}-]+)$/u;
const notPerson=/^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|dad|mom|mum|father|mother|grandad|granddad|grandpa|grandma|gran|granny|today|tomorrow|yesterday|someone|anyone|nobody|everybody|everyone|somebody|some|the|an|which|what|nothing|itself|something|anything|no|then|here|that|them|yourself|whoever|others|both)$/;
const plainPlace=/^(next to|[a-z]+) (.+)$/;
const transport=/^(?:carry|haul|transport|move|bring|take|deliver|send|lift|lower|shift|raise|transfer|convey)$/;
const carrier=/^(?:on|in|inside) (?:a |an |the )?(?:[a-z-]+ ){0,3}(?:tray|basket|plate|platter|trolley|cart|wagon|wheelbarrow|bike|bicycle|motorbike|motorcycle|van|truck|lorry|car|bus|boat|box|bucket|bag|sling|stretcher|crate|case|sled|board|bowl|rack|pallet)$/;
const instrument=/^(?:with|using|by) (?:a |an |the )?[\p{L}-]+(?: [\p{L}-]+){0,4}$/u;
const accompaniment=/\b(?:assistant|help|friend|team|neighbou?r|family|brother|sister|uncle|aunt|children|cousin|mother|father|partner|group|crowd|man|woman|permission|exception|someone|everyone)\b/;
const qualifier=/\b(?:as|like|because|due|into|of|since|until|unless|whether|through|while|where|even|was|were|via|so|had|has|just|despite|except|following|regarding|including|about|ignoring|amid|then|excepting|without|featuring|holding|suffering|having|revealing|although|however|either|also|yet|than|plus|under|over|within|above|below|nearby|across|among|against|using|behind|beside|besides|inside|outside|out|here|previous)\b/;
const sensitive=/\b(?:secret|private|confidential|passcode|password|address|personal|health|medical|debt|email|salary|payment|tax|illness|hospital|doctor|diagnos\w*|gambling|money|danger|mortgage|bank)\b/;

export function witnessedAction(ask:string,original:string) {
  const parts=named.exec(ask);
  if (!parts) return;
  const [,kind,actor,verb,object,where]=parts;
  const name=original.trim().split(/\s+/)[2];
  const location=where ? where.slice(where.indexOf(" ")+1) : "";
  const head=queryTerms(object).at(-1);
  if (!head || head.length<3 || !person.test(name) || name.toLowerCase()!==actor || notPerson.test(actor) ||
      edge.test([actor,verb,object,location].join(" ")) || qualifier.test(object+" "+location) || sensitive.test(ask)) return;
  const scope=where?" "+where:"";
  const word=object+" ";
  // A second description can make the requested event ambiguous even
  // when it is not a safe source in its own right.
  const competes=(s:string)=>(" "+s).includes(" "+actor+" ") && s.includes(" "+word) &&
    (!scope || s.includes(scope)) && s.split(" ").some(w=>w===verb || completed(verb,w));
  return {actor,competes,terms:[head,actor],matches:(line:string,prior:string,passage:string)=>{
    if (prior || !passage.normalize("NFKC").split(/[^\p{L}-]+/u).includes(name)) return false;
    const watching=prefix.test(line);
    let statement=watching ? line.replace(prefix,"") : line;
    if (!watching) {
      const witness=statement.match(/ (?:while|as) (?:i|we) .+$/)?.[0];
      if (!witness || !observed.test(witness.trim())) return false;
      statement=statement.slice(0,-witness.length);
    }
    if (!statement.endsWith(scope)) return false;
    const report=statement.slice(0,statement.length-scope.length);
    const [subject,act,...rest]=report.split(" ");
    const phrase=rest.join(" ");
    if (subject!==actor || !act || !(watching ? verb===act : completed(verb,act)) || !phrase.startsWith(word)) return false;
    const detail=phrase.slice(word.length);
    const detailParts=plainPlace.exec(detail);
    if (!detailParts || !/^[\p{L} -]+$/u.test(detail)) return false;
    const [,prep,noun]=detailParts;
    if (edge.test(noun) || qualifier.test(noun) || sensitive.test(noun) || /\bPIN\b/.test(passage)) return false;
    if (kind==="how") {
      if (transport.test(verb) && carrier.test(detail)) return true;
      if (!instrument.test(detail) || accompaniment.test(noun)) return false;
      // "With Casey" can identify someone else present, "by the
      // river" a location. Neither describes an instrument or method.
      if (prep==="by" && !/^(?:[a-z]+ing |(?:the )?(?:markings|sound|scent|smell|colour|color|shape|pattern|tracks|taste|hand)$)/.test(noun)) return false;
      return !passage.split(/[^\p{L}-]+/u).some(w=>person.test(w) && w!==name && w!=="We" && noun.split(" ").includes(w.toLowerCase()));
    }
    return prep!=="with" && spatialDetail(prep,noun,()=>false,true);
  }};
}
