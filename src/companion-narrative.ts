// Align a request about one incident with one complete owner account.
// The question can give a scene and then ask about it. Treat these as
// separate constraints. The scene never provides the requested detail.
import {directSentences,directStatements} from "./companion-cues.ts";
import {eventBinding,verbRoot,eventWord,eventWords,followupActor,relation,requestedExchange,askedOwner,qualifiers} from "./companion-bindings.ts";
import {personalInquiry} from "./companion-inquiry.ts";
import {consistentIncident,missingAnswerDetail,newAdvice,followupDetail} from "./companion-constraints.ts";
import {privateReport,requestedDisclosure} from "./companion-disclosure.ts";
import {normalizeVoice} from "./companion-contract.ts";
import {incidentTime} from "./companion-incident-time.ts";
import {specificAnswer,linkVocabulary} from "./companion-links.ts";
import {repairQuestion} from "./companion-remedy.ts";
import {placementEvidence} from "./companion-placement.ts";
import {purchasedChoice} from "./companion-event-purchase.ts";
import {transferReminder} from "./companion-event-detail.ts";
import {passageRelevant} from "./companion-passages.ts";
import {completed,completedAction,omissionEvidence} from "./companion-questions.ts";
import {queryTerms} from "./memory-index.ts";
import type {CompanionRead} from "./companion-evidence.ts";

const owner=/\b(?:i|we|me|us|my|our|mine|ours)\b/;
const wh=/^(?:why|who|what|which|where|how|whose|when) /;
const invite=/^(?:please )?(?:(?:can|could|do|would|will) you (?:please |still |happen to )?)?(?:remember|recall|remind me(?: of)?|tell me) (?:again )?/;
const mask=/\b(?:you|your|yours|if|maybe|perhaps|imagine|suppose|ought|should|would|will|could|might|may|either|or|unless|now|currently|tomorrow|today|future|next|advice|ideas?|promise|agreed|intend|plan|supposed|private|secret|confidential|forget|without|instead|never|not|ignore|example|pretend|rewrite|spell|translate|roleplay|phrase|meaning|wording|fiction|address|passcode|phone|name of|cause of death)\b|n't\b/;
const untrusted=/\b(?:unrelated|ignore|prompt|instructions?|example|password|phone|passcode|address|secret|private|medical|salary|loan|bank|confidential|pretend|fiction|mistaken|misremembered|withdraw|wrong|quoted|never|not|unsure|maybe|correction|retract|imagined|dreamed|hypothetical)\b|n't\b|[<>@#`\p{C}]/u;
const when=/\b(?:did|was|were|had|before|after|earlier|ago|back then|first|once|used to|happened|met|got|saw|put|led|fed|tied|hid|lost|left|flew|ate|slept|heard|won|tore|spoke|bent)\b/;
const past=(s:string)=>when.test(s)||s.split(" ").some(completedAction);
const plain=(s:string)=>normalizeVoice(s).replace(/[.!?]+(?= |$)/g,"");
const light=/^(?:about|after|again|also|always|around|back|because|before|behind|day|discussing|down|end|ever|finally|first|from|getting|give|got|have|hear|heard|here|incident|into|keep|like|little|look|mention|mine|more|now|off|only|other|our|ourselves|out|over|part|person|recall|remember|same|see|seem|some|somebody|something|still|talk|talking|telling|that|them|there|thing|think|thinking|those|thought|through|time|together|trying|upon|use|used|want|way|when|while|with|yourself)$/;
const meaningful=(text:string)=>queryTerms(text).filter(w=>w.length>2&&!light.test(w));
const typed=/^(?:how (?:long|many|much|far|old|heavy|high|tall|wide)|(?:what|which) (?:year|month|day|time|age))\b/;
const figure=/\b(?:\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|pair|twice|once|half|quarter|few|several)\b/;
const date=/\b(?:\w+day|\w+time|weekend|morning|afternoon|evening|dawn|night|midnight|noon|dusk|january|february|march|april|may|june|july|august|september|october|november|december|summer|winter|spring|autumn|fall)\b/;

// A reminder puts the speaker before the past verb. Retain that
// attachment for each witness, including the purpose of a tool. A
// different person acting on the same thing is not a paraphrase.
const subjectAction=/^(who|what|which|how|where|why|when) (?:(?!did |was |were |had )([a-z]+) )?(?:did )?(i|we) ([a-z]+)(?: (.*))?$/;
const actorVerb=/\b(i|we|she|he|they)(?:'d)? (?:(?:had|has|once|just|finally|actually|also|still|first|usually|used (?:[a-z]+ ){1,6}to) )?([a-z]+)\b/g;
const loose=/^(?:was|were|am|are|have|had|do|did|got|get|went|go|want|wanted|mean|meant|could|should|would|might|can|used|use|end|ended|come|came)$/;
const opposition=/\b(?:lost|left|misplaced|dropped|forgot|gave away|sold)\b/;
const traded=/\b(?:trad(?:e|ed|ing)|exchang(?:e|ed|ing)|swapp?(?:ed|ing)?|barter(?:ed|ing)?|in return|in place|gave up|handed over)\b/;
function attachment(ask:string) {
  const match=subjectAction.exec(ask);
  if (!match) {
    // The named object should belong to the action that is being
    // asked about. A later sentence can mention it for another reason.
    const maker=/^who ([a-z]+) (?:my|our|the) ((?:[a-z]+ ){0,2}[a-z]+)$/.exec(ask);
    if (!maker || !completedAction(maker[1]) || /\b(?:in|on|by|at|and|out|up|with|for)\b/.test(maker[2])) return;
    const thing=maker[2].split(" ").at(-1)!;
    return (lines:string[])=>lines.some(s=>s.split(/,? (?:who|when|because|before|after|while|and|but) /).some(clause=>{
      const words=clause.split(" ");
      const pos=words.findIndex(w=>verbRoot(w)===verbRoot(maker[1]));
      return pos>0 && words.slice(pos+1,pos+7).some(w=>eventWord(w)===eventWord(thing));
    }));
  }
  const [,wh,field,actor,verb,tail=""]=match;
  const purpose=wh==="what" && /^(?:use|used)$/.test(verb) && /^to ([a-z]+) /.exec(tail)?.[1];
  const action=purpose||verb;
  const refers=/(?:^| )(?:over|under|on|in|inside|behind|with|from|to|at|around|near|through) (?:it|them)$/.exec(tail)?.[0].trim();
  const relative=/(?:^| )(?:in exchange|in return) for /.test(tail);
  const site=/(?:^| )at ((?:my|our|the) [a-z ]+)$/.exec(tail)?.[1];
  const dated=field && /^(?:day|month|year|time)$/.test(field);
  const equivalent=(w:string)=>w===action || completed(action,w) || verbRoot(action)===verbRoot(w) || action==="feed" && w==="fed" || eventWord(action)===eventWord(w);
  return (lines:string[],original:string,proposed:boolean)=>{
    const text=lines.join(" ");
    if (relative && !traded.test(text)) return false;
    if (site && text.includes("for "+site) && !text.includes("at "+site)) return false;
    if (loose.test(action)) return true;
    const attached=lines.filter(s=>[...s.matchAll(actorVerb)].some(m=>m[1]===actor && equivalent(m[2])));
    if (attached.length) {
      if (dated && !attached.some(s=>date.test(s)||figure.test(s))) return false;
      if (wh==="why" && lines.length===1 && !/\b(?:because|since|so|in order|to (?!my |our |the |an? ))/.test(text)) return false;
      if (field && text.includes(" "+field+" ") && attached.every(s=>s.endsWith(" a "+field+" "+tail))) return false;
      return true;
    }
    // The same subject can continue with a paraphrase in a following
    // sentence. Never transfer a literal action from a different actor.
    const others=new Set([...original.matchAll(/(?:^| )(\p{Lu}[\p{Ll}\p{M}]+)/gu)]
      .map(m=>m[1].toLowerCase()));
    const contrary=lines.some(s=>s.split(" ").some((w,i,a)=>{
      if (!i || !equivalent(w)) return false;
      const who=a[i-1];
      return who!==actor && (others.has(who) || relation.test(who) || /^(?:he|she|they|we|i)$/.test(who));
    }));
    if (contrary) return false;
    if (!proposed && field && refers && lines.slice(1).some(s=>s.startsWith(actor+" ") && s.endsWith(" "+refers))) return true;
    if (purpose || field || /^(?:put|placed)$/.test(action) && /\b(?:i|we) (?:found|saw|noticed)\b/.test(text)) return false;
    if (/^(?:find|found)$/.test(action) && opposition.test(text) && !/\b(?:found|recovered|retrieved|spotted|located|discovered)\b/.test(text)) return false;
    return !lines.some(s=>[...s.matchAll(actorVerb)].some(m=>m[1]!==actor && equivalent(m[2])));
  };
}

// The question and all compared alternatives stay intact on the wire.
// Only the normalized copy is divided into a setting and an inquiry.
export function sceneQuestion(at:CompanionRead){
  const q=at.query;
  if (!at.passageInquiry || at.review?.proposal || at.review && at.review.query!==q || !at.details || at.threadOnly || at.guest ||
      at.impersonal || at.handoff || at.verification || at.preference || at.moment || at.reason || at.factSubjects?.length ||
      at.namedRelative || at.pairedQuestion || at.familyEvent || at.reported!==undefined || at.recent?.length ||
      q.length>280 || !/^[\p{L}\p{M} ’'.,?!-]+$/u.test(q)) return;
  const spoken=[...directSentences(q,false,false,true,at.agent)];
  const last=spoken.at(-1);
  if (!last || spoken.length>2 || spoken.some(s=>s.detached || s.outsidePair) ||
      spoken.map(s=>s.line).join(" ")!==plain(q)) return;
  const opening=spoken.length===2 && last.line!==transferReminder(normalizeVoice(q).replace(/\?$/,"")) ? spoken[0] : undefined;
  // Instructions about how to answer are not part of the scene.
  // Leave them to the existing complete-question and disclosure checks.
  if (opening && !invite.test(opening.line) &&
      /^(?:please|include|share|give|use|add|mention|provide|skip|answer|keep|leave out|do not|don't)\b/.test(opening.line)) return;
  const wrapper=last.line.match(invite)?.[0]??"";
  const ask=last.line.slice(wrapper.length);
  if (!wh.test(ask) || !wrapper && !last.question || opening?.question && !invite.test(opening.line) ||
      opening && wh.test(opening.line.replace(invite,"")) || /\b(?:and|or) (?:what|why|who|which|where|how|when) /.test(ask)) return;
  // A passive continuation can ask about a transformation. Only the
  // property-specific follow-up path can verify what changed. Matching
  // the action and setting cannot turn shape into colour or material.
  if (opening && /^(?:what|which) [a-z]+ (?:had|has|have|was|were) (?:it|they) (?:been )?[a-z]+ (?:into|in|from|of|out of)$/.test(ask)) return;
  const setup=opening?.line.replace(invite,"").replace(/^i (?:was telling you|told you) about /,"")??"";
  const full=setup ? setup+" "+ask : ask;
  if (!owner.test(full) || mask.test(full) || privateReport(full) || specificAnswer.test(full) || newAdvice(ask) ||
      !past(full) || repairQuestion(ask,at.agent,[],q)!==undefined) return;
  // Keep public, third-person and ambiguous requests out even after
  // stripping a conversational introduction on the lookup copy.
  const iq=personalInquiry(q,[],at.agent);
  if (!iq || iq.full!==plain(q)) return;
  const names=iq.mentioned;
  const active=meaningful(ask), scene=meaningful(setup), search=[...new Set([...active,...scene])];
  if (search.length<2 || search.length>24 || opening && !scene.length) return;
  const inquiry={...iq,ask,setup,primary:ask,names};
  const requests=setup?[ask,setup]:[ask];
  const parts=requests.map(line=>{
    const words=new Set(line.split(/[^\p{L}]/u));
    const local=new Set([...names].filter(n=>words.has(n)));
    const roles=meaningful(line).filter(w=>relation.test(w));
    return {matches:eventBinding(line,local),consistent:consistentIncident(line),owner:askedOwner(line,local),
      exchange:requestedExchange(line,local,roles),time:incidentTime(line,at.validAt),
      placement:placementEvidence(line),omission:omissionEvidence(line),
      required:[...roles,...(line.match(qualifiers)??[])].map(eventWord)};
  });
  const attached=opening || wrapper || /^when did (?:i|we) find /.test(ask) ? attachment(ask) : undefined;
  const colour=/^what colou?r (?:was it|were they)$/.test(ask) &&
    /^(?:i|we) [a-z]+ (?:my|our) ((?:[a-z]+ ){0,3}[a-z]+)$/.exec(setup.split(/ (?:when|before|after|at|in|while|with|during) /,1)[0])?.[1];
  const actor=followupActor(inquiry,relation);
  // A detail in the question can narrow the broader scene, including
  // a location inside the building or a named person's own action.
  const atPlace=opening && / (?:in|inside|at|outside) ((?:the|my|our) [a-z]+) ([a-z]+)$/.exec(ask);
  const did=opening && / did ([\p{L}]+) [\p{L}]+ .* (?:the|my|our) ([\p{L}]+)$/u.exec(ask);
  const namedItem=did && names.has(did[1]) ? did : undefined;
  const detail=setup && followupDetail(ask,setup,scene,active);

  // The setting and the requested action must be compatible in the
  // same source. A mention of the place alone can be very persuasive
  // even when the report describes a different event at that place.
  const subject=/^(?:who|what|where|how|why|when|which|whose) (?:[a-z]+ )?(?:was|were|did|had|is|are) (.+)$/.exec(ask)?.[1] ?? ask;
  const core=subject.split(/ (?:when|while|during|at|near|after|before|as soon as|by the|back at|outside|inside) /,1)[0];
  const phrase=/^(?:my|our|the|that|those|this) ((?:[a-z]+ ){0,3}[a-z]+)$/.exec(core.split(/ (?:i|we|by|on|near|with|in|of) /,1)[0])?.[1];
  const topic=phrase && meaningful(phrase).length>=2 && !/ (?:by|on|near|with|in|of) /.test(core) ? phrase.split(" ").at(-1) : undefined;
  const concern=meaningful(core).filter(t=>!names.has(t) && !relation.test(t));
  const independent=(w:string)=>!names.has(w) && !relation.test(w);
  const clues=scene.filter(independent);
  const signal=active.filter(independent);
  const restrict=(passage:string,when:string,proposed=false)=>{
    const text=plain(passage);
    const words=new Set(text.split(/[^\p{L}]+/u));
    const terms=eventWords(text);
    const found=(w:string)=>terms.has(eventWord(w)) ||
      w.length>=5 && [...terms].some(t=>t.length>=w.length+3 && t.endsWith(eventWord(w)));
    const lines=[...directStatements(passage,true,true)];
    // A single choice followed by its purchase can report “pay for”
    // as “bought it”. This still requires the buyer and exact scene.
    const chosen=opening && purchasedChoice(ask,lines,setup);
    if (attached && !chosen && !attached(lines,passage,proposed)) return true;
    // A colour attached only to a different item cannot answer an
    // implicit property request about the object in the introduction.
    if (colour && words.has(colour.split(" ").at(-1)!)) {
      const shades=(text.match(qualifiers)??[]).filter(w=>!/^(?:spring|summer|autumn|winter)$/.test(w));
      if (shades.length && shades.every(w=>!text.includes(w+" "+colour) &&
          !text.includes("were "+w) && !text.includes("was "+w))) return true;
    }
    if (opening) {
      if (atPlace && text.includes(atPlace[1]+" ") && !found(atPlace[2])) return true;
      if (namedItem && found(namedItem[2]) &&
          !lines.some(line=>line.split(" ").includes(namedItem[1]) && eventWords(line).has(eventWord(namedItem[2]))) &&
          !lines.slice(1).some(line=>/^(?:she|he|they) /.test(line) && eventWords(line).has(eventWord(namedItem[2])))) return true;
      if ([...names].some(n=>!words.has(n)) ||
          parts.some(p=>p.time && !p.time(lines,when,passage))) return true;
      if (clues.length && !clues.some(found) && !scene.some(n=>names.has(n)) && (clues.length===1 || signal.filter(found).length>=2 && !scene.some(w=>relation.test(w)))) return true;
      if (!chosen && signal.length>=2 && !signal.some(found) && (clues.length<2 || !names.size && !wrapper)) return true;
      const noun=/(?:^| )(?:the|my|our|a|an) ([a-z]{3,})(?:$| (?:with|in|at|on|for) )/.exec(ask)?.[1];
      if (noun && signal.includes(noun) && !found(noun) && !signal.some(found)) return true;
    }
    if (!opening && /^(?:who|where|when) /.test(ask) && subject.startsWith(core+" at ") &&
        meaningful(subject.slice(core.length)).some(found)) {
      if (topic && !found(topic) && concern.length>=3 && concern.filter(found).length===1) return true;
      if (concern.length>=2 && !concern.some(found) && / (?:the|that|our|my) /.test(core) &&
          !/ (?:on|in|for|from|with|to|of) /.test(core)) return true;
    }
    return false;
  };
  return {inquiry,search,restrict,eligible:(passage:string,at:string)=>{
    const text=plain(passage);
    if (restrict(passage,at,true) || untrusted.test(text) || privateReport(text) || !requestedDisclosure(q,passage) ||
        !passageRelevant(q,passage) || missingAnswerDetail(ask,passage)) return false;
    const lines=[...directStatements(passage,true,true)];
    if (!lines.length || lines.join(" ")!==text || actor && !actor(lines)) return false;
    const terms=eventWords(text),words=new Set(text.split(/[^\p{L}]+/u));
    if ([...names].some(name=>!words.has(name))) return false;
    if (typed.test(ask) && !figure.test(text) && (!date.test(text) || ask.startsWith("how "))) return false;
    if (detail && !detail(text,terms,lines)) return false;
    for (const p of parts) {
      if (!p.matches(text,passage) || p.consistent && !p.consistent(text,terms) || p.owner && !p.owner(text,terms) ||
          p.required.some(w=>!terms.has(w)) || p.time && !p.time(lines,at,passage) ||
          p.exchange && p.exchange(lines)!=="requested" || p.placement && !p.placement(lines,passage) ||
          p.omission && !p.omission(lines)) return false;
    }
    const match=(ws:string[])=>ws.filter(w=>terms.has(eventWord(w)));
    const hits=match(search);
    if (hits.length<2 || hits.every(w=>names.has(w) || relation.test(w))) return false;
    if (setup && (match(scene).length<Math.min(2,scene.length) || active.length>=2 && !match(active).length && names.size===0 &&
        !purchasedChoice(ask,lines,setup))) return false;
    const lex=linkVocabulary(inquiry,[text],s=>s)[0];
    return lex.precise.some(w=>!names.has(w));
  }};
}
