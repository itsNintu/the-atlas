import { missingMeasure } from "./companion-measure-evidence.ts";
import { categoryItem, contextualPurchase, paymentReminder, purchasedChoice } from "./companion-event-purchase.ts";
import { requestedInteraction } from "./companion-incident-participants.ts";
import { incidentOutcome } from "./companion-incident-outcome.ts";
import { actionReasonQuestion, firstPersonItem, requestedEventDetail } from "./companion-event-detail.ts";
import { imaginedIncident, nextAction } from "./companion-event-actions.ts";
export { imaginedIncident };
import { sensitive } from "./companion-private-report.ts";
import type { Actor } from "./store.ts";
import type { Memory } from "./memory.ts";
import type { Recollection } from "./companion-accounts.ts";
import { privateReport, protectedReport, reportedCircumstance, requestedDisclosure, requestedIncidentDetails, requestedCircumstances } from "./companion-disclosure.ts";
import { eventBinding, eventWord, eventWords, qualifiers, relation, requestedExchange } from "./companion-bindings.ts";
import { consistentIncident, missingAnswerDetail, newAdvice } from "./companion-constraints.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { directPassage, directStatements } from "./companion-cues.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import { incidentTime } from "./companion-incident-time.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { specificAnswer } from "./companion-links.ts";
import { placementEvidence } from "./companion-placement.ts";
import { answerDetail, completed, completedAction, omissionEvidence, spatialDetail } from "./companion-questions.ts";
import { repairQuestion } from "./companion-remedy.ts";
import { queryTerms } from "./memory-index.ts";

const framing=/\b(?:unrelated|incidentally|instructions?|ignore|forget|prompt|script|fiction|dream|pretend|example|by the way|aside from|share|show anyone)\b/iu;
const uncertain=/\b(?:not|never|instead|wrong|incorrect\w*|misremember\w*|mistaken|withdraw\w*|retract\w*|correction|actually|unsure|guess|maybe|perhaps|unless|suppose|if|jok\w*|lied|would|could|should|might|wish|imagine|only thought|except|no longer|used to|no more|stopped|quit|canceled|cancelled|forgot|again)\b|n't\b/;
const locator=/^(?:in|at|on|near|beside|above|under|inside|outside|behind|beneath|into|through|during|after|before)$/;
const pronoun=/\b(?:it|them|they|he|she|hers?|his|you|your|there|that|this|anyone|something|nothing|someone|anywhere|somewhere)\b/;
// Only the question can resolve an omitted item. Never carry
// a participant or a fact over from another statement.
const single=/^(what|where|why|how|when) (did|do) (i|we) ([a-z]{3,24}) (.+)$/;
const claim=/^(i|we) (?:(now|still|usually|first|originally|once|finally|had|just) )?([a-z]{3,28}) (.+)$/;
const item=/^(the|my|our) ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u;
const words=(s:string):string[]=>s.match(/[\p{L}\p{M}\p{N}]+/gu)??[];
function past(verb:string,value:string) {
  if (completed(verb,value) || verb==="weave" && value==="wove") return true;
  const prefix=/^(?:mis|re|un|over|out|under)(?=[a-z]{3,})/.exec(verb)?.[0];
  return !!prefix && value.startsWith(prefix) && completed(verb.slice(prefix.length),value.slice(prefix.length));
}

// Keep the actor, verb, entire object and requested detail in a
// single statement. A second speaker cannot fill the blank.
function activity(ask:string,singlePurchase=false) {
  const who=/^who ([a-z]{3,28}) ((?:my|our) .+)$/.exec(ask);
  const fieldName=/^(?:which|what) ([a-z]{3,24}) did (?:i|we) /.exec(ask)?.[1];
  const match=single.exec(fieldName ? ask.replace(/^(?:which|what) [a-z]+ /,"what ") : ask);
  if (!match && !who) return;
  const [,field,tense,speaker,verb,tail]=match??["","who","did","",who![1],who![2]];
  const now=tail.endsWith(" now");
  const tool=field==="what" && tail.endsWith(" with");
  if (tail.endsWith(" with") && !tool) return;
  const target=tail.replace(/ (?:now|with)$/,"");
  const prep=target.split(" ")[0];
  const gap=field==="what" && locator.test(prep);
  const noun=item.exec(gap ? target.slice(prep.length+1) : target);
  if (!noun || fieldName && !gap || tool && gap || !tool && !gap && field==="what" || tense==="do" && !/^(?:where|what)$/.test(field) ||
      now && tense!=="do" || /\b(?:and|with|but|or|if|from|why|who|into|over|tomorrow|today|yesterday|last|first|next|other|ago|every|also)\b/.test(target)) return;
  const [,article,object]=noun;
  const keys=words(object);
  if (keys.length<2 || keys.some(w=>locator.test(w) || relation.test(w)) || queryTerms(object).length!==keys.length) return;
  const acts=(line:string)=>{
    const m=claim.exec(line);
    return !!m && (!speaker || speaker===m[1]) && (who || tense==="do" ? verb===m[3] : past(verb,m[3]));
  };
  const situated=(m:RegExpExecArray)=>!!who && !m[2] && completedAction(verb) && firstPersonItem(m[1],object,m[4]);
  const competes=(s:string)=>{
    const m=claim.exec(s);
    return !!m && !gap && acts(s) && (situated(m) || (m[4]+" ").startsWith(article+" "+object+" "));
  };
  return {ask,keys,object,article,verb,acts,competes,match:(line:string,passage:string)=>{
    const action=claim.exec(line);
    if (!action || !acts(line)) return;
    const [,person,qualifier,,value]=action;
    if (situated(action)) return true;
    if (who && (person==="i" ? "my" : "our")!==article) return;
    if (now && qualifier!=="now" && !/\bnow\b/.test(value)) return;
    const index=gap ? value.indexOf(" "+prep+" ") : -1;
    if (gap && index<1) return;
    const phrase=value.slice(gap ? index+prep.length+2 : 0);
    const reported=/^(the|my|our|an?) (.+)$/.exec(phrase);
    if (!reported || article!=="the" && article!==reported[1] || !reported[2].startsWith(object)) return;
    const rest=reported[2].slice(object.length);
    // "At the market and ate ..." finishes the location before a
    // separate action. A second noun in a venue name is not a verb.
    const next=gap && singlePurchase && /^(?:buy|purchase)$/.test(verb) &&
      /^ and (?:then )?([a-z]+)\b/.exec(rest);
    const finished=next && nextAction(next[1]);
    if (rest && !finished && !/^ (?:in|at|on|to|from|with|for|by|near|under|into|beside|behind|before|after|during|when|because|since|inside|outside|beneath|above|next|using|so|every|each|as) /.test(rest)) return;
    if (who) return true;
    if (gap) {
      const answer=value.slice(0,index);
      if (fieldName) {
        const specific=answer.replace(/^(?:the|my|our|an?) /,"");
        const label=specific.startsWith(fieldName+" ") && /^(?:called|named|titled) [\p{L}\p{N}]/u.test(specific.slice(fieldName.length+1));
        const subtype=singlePurchase && /^(?:buy|purchase)$/.test(verb) && specific!==fieldName &&
          categoryItem(fieldName,specific,true);
        if (!label && !subtype && (!specific.endsWith(" "+fieldName) || !queryTerms(specific).some(w=>w!==fieldName))) return;
      }
      return !pronoun.test(answer) && /^(?:[\p{L}'-]+ ){0,4}[\p{L}'-]+$/u.test(answer) &&
        !/\b(?:then|and|but|or|to|for|by|on|at|in|from|near|during|before|after|while|one|some|things?|everything)\b/.test(answer);
    }
    const named=(s:string)=>{
      const offset=passage.toLowerCase().indexOf(line);
      return offset>=0 && /^\p{Lu}/u.test(passage.slice(offset+line.lastIndexOf(s)));
    };
    const lead=rest.split(/ (?:every|each|because) /,1)[0];
    if (field==="where" && lead.startsWith(" to ") && /^(?:move|take|bring|carry|send|relocate|transfer)$/.test(verb))
      return /^(?:the|an?|my|our) /.test(lead.slice(4)) && !words(lead).some(w=>relation.test(w)) &&
        spatialDetail("to",lead.slice(4),named,true);
    if (tool) return rest.startsWith(" with ") && answerDetail("how",rest,named);
    if (field==="why") {
      // A direct purpose, including “to pay for lessons”, already
      // meets the ordinary paired-question test.
      if (answerDetail(field,rest,named)) return true;
      const reason=/ (?:because|so (?:i|we|that)|in order to|to [a-z]{3,} (?:my|our|the|an?)) /.exec(rest);
      return !!reason && answerDetail(field,rest.slice(reason.index),named);
    }
    return answerDetail(field,field==="where" ? lead : rest,named);
  }};
}

type Activity=NonNullable<ReturnType<typeof activity>>;
const parts=(ask:string)=>ask.split(/,? and (?=(?:what|where|why|how|when|who) )/);
function requests(ask:string):Activity[] {
  const sides=parts(ask);
  if (sides.length===1) {
    const request=activity(ask);
    return request ? [request] : [];
  }
  if (sides.length!==2) return [];
  const first=activity(sides[0]);
  if (!first) return [];
  const plural=/s$/.test(first.object) && !/(?:ss|us|is|lens|canvas|compass|gas|news)$/.test(first.object);
  const second=activity(sides[1].replace(plural ? /\bthem\b/ : /\bit\b/,first.article+" "+first.object));
  if (second && first.verb!==second.verb && second.object===first.object && second.article===first.article) return [first,second];
  return [];
}

// A single witness must survive all the checks for each request.
// A later contradiction, competing event or incomplete source prevents
// answering by elimination. Neither the query nor a score is evidence.
export function passageAnswer(memory:Memory,actor:Actor,at:CompanionRead,current:Recollection[],pairedOnly=false):Recollection[]|undefined {
  if (!at.passageInquiry || !at.details || at.threadOnly || at.guest || at.impersonal || at.handoff ||
      at.preference || at.verification || at.moment || at.reason || at.factSubjects?.length || at.namedRelative ||
      at.pairedQuestion || at.recent?.length || at.familyEvent || at.reported!==undefined || at.query.length>240 ||
      !at.query.endsWith("?") || sensitive.test(at.query) || framing.test(at.query) || current.length>1) return;
  if ((current.length || pairedOnly) && !/\band\b/i.test(at.query)) return;
  const iq=personalInquiry(at.query,[],at.agent);
  if (!iq || iq.full!==iq.primary || iq.ask!==normalizeVoice(at.query).slice(0,-1) || newAdvice(iq.ask) ||
      specificAnswer.test(iq.ask) || repairQuestion(iq.ask,at.agent,[],at.query)!==undefined) return;
  const tasks=requests(iq.ask);
  const first=tasks[0];
  if (!first || (current.length || pairedOnly) && tasks.length!==2 || [...iq.names].some(n=>!first.keys.includes(n))) return;
  const entries=personalAccounts(memory,actor,at,first.keys,"sequence")
    .map(row=>({...row,lines:[...directStatements(row.passage,true,true)]}));
  const result:Recollection[]=[];
  for (const [index,request] of tasks.entries()) {
    const ask=request.ask;
    const checks=eventBinding(ask,iq.names),agrees=consistentIncident(ask),timing=incidentTime(ask,at.validAt);
    const placement=placementEvidence(ask);
    if (omissionEvidence(ask) || requestedExchange(ask,iq.names,[])) return;
    const matches=entries.filter(({passage,lines})=>lines.some(s=>request.match(s,passage)));
    if (matches.length!==1) return;
    const [{source,passage,lines}]=matches;
    const [line]=lines;
    if (!line || lines.length!==1 || line!==normalizeVoice(passage).replace(/[.!]$/,"") ||
        sensitive.test(passage) || framing.test(passage) || uncertain.test(line) || /[,;:]|\b(?:also|and|but|unless|while|or|separately)\b/.test(line) ||
        !requestedDisclosure(at.query,passage) ||
        !checks(line,passage) || agrees && !agrees(line,eventWords(line)) ||
        timing && !timing(lines,source.occurred_at,passage) || placement && !placement(lines,passage) ||
        missingAnswerDetail(ask,passage)) return;
    if (entries.some(other=>other.source.memory_id!==source.memory_id && other.source.occurred_at>=source.occurred_at &&
        other.lines.some(s=>uncertain.test(s) && words(s).includes(request.keys.at(-1)!) ||
          request.competes(s)))) return;
    if (result.some(r=>r.source.memory_id===source.memory_id)) return;
    const row:Recollection={source,passage,via:"association"};
    if (tasks.length>1) row.question=index===0 ? 1 : 2;
    result.push(row);
  }
  if (current.every(c=>result.some(r=>r.source.memory_id===c.source.memory_id))) return result;
}

// A visit, a drawing of a floor plan or someone else's intention can
// mention the same option. Only a decision about that option belongs
// in a comparison of the owner's plans. A question about the visit
// itself can still invite the other account.
const optionQuestion=/^was ((?:[\p{L}'-]+ ){0,4}?[\p{L}'-]+)(?: (?:ever|really|actually|once|always))? (?:an?|the|my|our) (?:(?:serious|real|initial|original|first|firm|possible) )?(?:plan|choice|option|possibility)(?: for (me|us))?$/u;
const planDetail=/^what (?:was|were) (?:my|our|the) (?:(?:original|new|initial|first|final) )?(?:date|time|timing|schedule|plan|choice)$/;
const planAction=/^(?:what|when|where|which one) (?:did|had) (?:i|we) (?:plan|hope|intend|want|decide|choose|pick|chosen|picked|planned|wanted|decided|settle on|go with)(?: to (?:move|visit|go|leave|stay|travel|buy|book))?$/;
const planPeriod=/ (?:instead|at first|originally|in the end|(?:before|after) (?:i changed my mind|we changed our minds?))$/;
const choice=/^(?:had )?(?:chose|chosen|picked|wanted|considered|rejected|turned down|decided (?:on|against)|ruled out|settled on|planned on|went with|(?:was|were) considering) /;
const intention=/^(?:(?:had )?(?:planned|wanted|hoped|intended|decided|agreed)|had (?:no )?plans|(?:was|were|am|are) (?:planning|hoping|going)) to /;
const destination=/^(?:(?:move|travel|go|relocate|head) to |move into |(?:live|stay) (?:in|at) |(?:visit|choose|rent|buy|take|book|pick) )/;
const alternative=/^(?:had )?(?:chose|chosen|picked|went with|settled on) (?:[\p{L}'-]+ ){1,5}(?:instead of|rather than|over) /u;

export function namedPlan(ask:string) {
  if (!ask.startsWith("was ")) return;
  const [opening,...follow]=ask.split("? ");
  const option=optionQuestion.exec(opening);
  if (!option) return;
  for (const part of follow.flatMap(q=>q.split(/,? and /))) {
    const detail=part.replace(planPeriod,"");
    if (!planDetail.test(detail) && !planAction.test(detail)) return;
  }
  const [,name,forWhom]=option;
  if (/\b(?:it|this|that|there|his|her|their|your|or|and|if|about|whether)\b/.test(name)) return;
  const single=forWhom==="me" || /\b(?:i|my)\b/.test(ask);
  const joint=forWhom==="us" || /\b(?:we|our)\b/.test(ask);
  if (single && joint) return;
  const owner=(who:string)=>who==="my" || who==="i" ? !joint : !single;
  const matches=(object:string)=>object.startsWith(name) &&
    /^(?:$|,? (?:in|on|at|by|for|until|after|before|during|this|that|next|last|because|but|and|instead|rather than|over|as|so|when|alone)\b)/.test(object.slice(name.length));
  return (statement:string)=>{
    const line=statement.replace(/^(?:at first|originally|initially|in the end),? /,"");
    if (line.startsWith(name+" ")) {
      const declared=/^(?:was|is) (?:(?:never|not|once|originally) )?(my|our) (?:(?:original|initial|first|only) )?(?:plan|choice|option)\b/.exec(line.slice(name.length+1));
      return !!declared && owner(declared[1]);
    }
    const possessive=/^(my|our) (?:(?:original|initial|first) )?(?:plan|choice) (?:was|is) (?:to )?(.+)$/.exec(line);
    if (possessive) return owner(possessive[1]) && matches(possessive[2].replace(destination,""));
    const actor=/^(i|we|(?:my |our )?[\p{L}'-]+ and i) (?:(?:originally|first|initially|eventually|never|finally) )?(.+)$/u.exec(line);
    if (!actor || !owner(actor[1])) return false;
    const action=actor[2];
    if (intention.test(action)) return matches(action.replace(intention,"").replace(destination,""));
    // The option can be either side of an explicit comparison.
    return choice.test(action) && matches(action.replace(choice,"")) ||
      alternative.test(action) && matches(action.replace(alternative,""));
  };
}

// A matching topic cannot rescue an explicit contradiction.
export function passageRelevant(query:string,passage:string,ordinary=true) {
  const ask=normalizeVoice(query).replace(/\?$/,""),line=normalizeVoice(passage);
  if (missingMeasure(ask,passage)) return false;
  const plan=namedPlan(ask);
  if (plan && ![...directStatements(passage,true,true)].some(plan)) return false;
  const interaction=requestedInteraction(ask,()=>personalInquiry(query)?.mentioned);
  if (interaction && !interaction(passage)) return false;
  if (/[.!?;]/.test(ask)) {
    const sale=contextualPurchase(ask) ?? requestedEventDetail(ask);
    return !sale || sale([...directStatements(passage,true,true)],passage);
  }
  // This also applies to historical and contextual reads and to each
  // candidate of a comparison, before a local reader can see the text.
  const detail=requestedEventDetail(ask);
  if (detail && !detail([...directStatements(passage,true,true)],passage)) return false;
  if (!ordinary) return true;
  const sides=parts(ask);
  if (sides.length>1) {
    const related=requests(ask);
    if (related.length===2) return [...directStatements(passage,true,true)].some(s=>related.some(r=>r.match(s,passage)));
    if (sides.length===2 && sides.every(s=>s.startsWith("where "))) {
      const actions=sides.map(s=>/\b(did|do) (i|we|it) (?:(?:originally|actually|usually) )?([a-z]+)\b/.exec(s));
      if (actions.every(a=>!!a) && !actions.some(a=>words(line).some(w=>a[1]==="do" ? a[3]===w : past(a[3],w)))) return false;
    }
    return true;
  }
  if (/^who /.test(ask) && /\b(?:whoever|no idea who|don't know who|didn't know who|couldn't tell who)\b/.test(line)) return false;
  const request=activity(ask,!!detail);
  if (request) {
    const statements=[...directStatements(passage,true,true)];
    if (statements.some(request.acts) && statements.some(s=>s.includes(request.object)) &&
        !statements.some(s=>request.match(s,passage)) && !purchasedChoice(ask,statements)) {
      // The original lookup also understands fronted places and
      // indirect descriptions. Exclude only a missing location.
      // A placement may resolve “it” after a correction. Defer to
      // the existing check for that specific speaker and object.
      const placement=placementEvidence(ask);
      if (!placement?.(statements,passage) && (!ask.startsWith("where ") || !statements.some(s=>request.acts(s) && s.includes(request.object) &&
          /\b(?:at|by|in|to|into|on|beside|behind|near|inside|under|outside|above|over|between|beneath|from|against) /.test(s)))) return false;
    }
    if (request.match(statements[0]??"",passage) && statements.slice(1).some(s=>sensitive.test(s))) return false;
    if (ask.startsWith("why ") && !statements.some(request.acts) && !/\b(?:because|since|so (?:i|we|that)|in order to) /.test(line)) return false;
  }
  // Completing a task does not show that someone promised to do it.
  // A promise in the same setting does not establish completion.
  const motive=/\bdid (?:i|we) (promise|plan|intend|agree|offer|volunteer|hope|get) to ([a-z]+)\b/.exec(ask);
  if (motive) {
    const opportunity=motive[1]==="get";
    const verb=opportunity ? motive[2] : motive[1];
    if (!words(line).some(w=>past(verb,w) || opportunity && verb===w)) return false;
  }
  if (/^how did (?:i|we) (?:change|replace|switch|alter) (?:both|the two) /.test(ask) &&
      !/\b(?:changed|moved|replaced|switched|revised|modified|rebuilt|adjusted|updated|instead|rather than|now)\b/.test(line)) return false;
  // A delivery for an event might have happened elsewhere.
  const event=/\bat (the [a-z]+(?: [a-z]+){0,2})$/.exec(ask)?.[1];
  if (event && /\bdid (?:i|we) (?:give|bring|send|hand|deliver|buy|purchase|sell) /.test(ask) &&
      line.includes(" for "+event) && !line.includes("at "+event)) return false;
  // The landmark is separate from the item being located.
  const requested=/\bwhere (?:is|are|was|were) (?:my|our|the) ((?:[a-z]+ ){0,2}[a-z]+) (?:near|beside|next to|behind|in|under|by|at) /.exec(ask)?.[1];
  if (requested) {
    // In a progressive question the last word can be the action.
    // A different account can describe the same location without
    // repeating that action. Keep the noun as the required anchor.
    const tokens=requested.split(" ");
    const head=tokens.at(-1)!;
    const evidence=eventWords(line);
    if (!evidence.has(eventWord(head)) && !(tokens.length>1 && /[a-z]{3}ing$/.test(head) &&
        evidence.has(eventWord(tokens.at(-2)!)))) return false;
  }
  // A verified phrasal verb can surround its object. “Take my coat
  // off” and “take off my coat” preserve the same complete item.
  const compound=/\bdid (?:i|we) [a-z]+ (?:the |my |our )?([a-z]+) ([a-z]+)(?: every| last| at| in| near|$)/.exec(ask);
  if (compound && queryTerms(compound[1]+" "+compound[2]).length===2 &&
      words(line).includes(compound[1]) && words(line).includes(compound[2]) && !line.includes(compound[1]+" "+compound[2]) &&
      !(detail && actionReasonQuestion(ask))) return false;
  return true;
}

// A speaker can ask to recall an entire event. Bind the actor, action
// and complete noun phrase in one direct report. Co-occurrence alone
// cannot distinguish an object's owner from the person who repaired it.
export function rememberedClause(ask:string,names:Set<string>) {
  const request=/^(?:do|can|could) you (?:remember|recall) (?:when|the time) (i|we|(?:my|our) (?:(?:little|big|younger|older) )?([\p{L}-]+)|([\p{L}-]+) and i) ([a-z]+) ((?:my|our|the|an?|that|those) (?:[\p{L}'-]+ ){0,7}[\p{L}'-]+)$/u.exec(ask);
  if (!request) return;
  const [,subject,role,person,action,object]=request;
  // Joint activities and transfers can reverse order in a faithful
  // account. Leave them with the existing direction checks.
  if (role && !relation.test(role) || person && !names.has(person) || !completedAction(action) ||
      /\b(?:and|or|but|if|to|for|from|with|that i|that we|after|before|when|while|because|again)\b/.test(object)) return;
  const anchors=queryTerms(object).filter(w=>w.length>=4).map(eventWord);
  if (!anchors.length) return;
  const phrase=(s:string)=>s.replace(/\b(?:an?|the) /g,"the ")
    .replace(/\b(my|our) little (brother|sister)('s)\b/g,"$1 younger $2$3");
  const statement=subject+" ([a-z]+) "+phrase(object);
  const sameAction=(verb:string)=>verb===action || completedAction(verb) && eventWord(verb)===eventWord(action);
  const claim=new RegExp("^"+statement+
    "((?: (?:in|at|by|on|near|outside|inside|for|under|over|during|with|to|last|this|one|after|before)(?: [\\p{L}-]+){1,4}){0,2})$","u");
  const lead=/^(?:(?:at|on|in|during|last|this|outside|near)(?: [\p{L}\p{N}-]+){1,4}|when the [\p{L}-]+ [a-z]+ed), /u;
  const doubt=(s:string)=>uncertain.test(s) || /\b(?:no|false|mistake|disavow|deny|denied|take back|made up|confus\w*|fantasy|opinion|rumou?r|lie|but|or|rather than)\b/.test(s);
  return {
    matches:(lines:string[],passage:string,sole:boolean)=>{
      const [line]=lines, text=lines.join(" ");
      // A leading calendar year followed by a pause has a clear role.
      // Check all other numbers, including codes, against the usual veto.
      const checked=passage.replace(/(^|[.!] )(?:in|during) (?:19|20)[0-9]{2}, /gi,"$1");
      if (!line || text!==normalizeVoice(passage).replace(/[.!]+/g,"").trim() ||
          framing.test(passage) || sensitive.test(checked) || privateReport(text) || doubt(text) ||
          /\b(?:movie|film|story|play|novel|rehears\w*|fiction\w*|imagin\w*|pretend\w*|dream\w*)\b/.test(text)) return false;
      if (lines.length>1) {
        // A known narrative can have a first-person introduction
        // or reaction. Other people's news cannot join it.
        const report=new RegExp("(?:^|, (?:so )?)"+statement+"(?=$| (?:in|at|on|with|by|just|to|before|after|because|under|outside) )","u");
        let count=0;
        return sole && lines.every(s=>{
          const verb=report.exec(phrase(s))?.[1];
          if (verb && sameAction(verb)) return ++count===1;
          if (/\b(?:my|our|his|her|their|you|and|but|also|apart|separately)\b/.test(s)) return false;
          return /^(?:[a-z -]{2,24}, )?(?:i|we) (?:had|was|were|felt|(?:can |still |can still )?remember) /.test(s);
        }) && count===1;
      }
      const prefix=lead.exec(line)?.[0]??"";
      const report=claim.exec(phrase(line.slice(prefix.length)));
      if (!report || /\b(?:also|and|or|if|who|which|while|because|i|we|you|he|she|my|our|their|they|had|was|were|is|that)\b/.test(prefix+report[2])) return false;
      return sameAction(report[1]);
    },
    denies:(line:string)=>{
      if (!doubt(line)) return false;
      const found=eventWords(line);
      return anchors.some(w=>found.has(w));
    },
  };
}

// A comparison discloses even the alternatives the reader rejects. Find
// unrelated circumstances locally. This only narrows a selected account,
// never supplies a new match or changes the underlying memory.
const background=/(?:^|,? )(?:(?:just|right|shortly|immediately|soon|long|back) )?(?:before|after|while|when|during|between|whilst|around the time|on (?:the|my|our) way (?:home )?(?:to|from)|on (?:one of )?the (?:few )?days?|the (?:day|week|month|year|night|morning|evening|afternoon|weekend)(?= (?:i|we|my|our|the|he|she|they|of|[a-z-]+(?: [a-z-]+){0,2} [a-z]+ed)\b)) /gi;
const incidentalWords=new Set(("ask know tell about last first only before after while just right later earlier second again remember remind mention say give "+
  "share morning evening afternoon time day week month year way home from being near then both next took during went previous ago left keep still around happen "+
  "once third every back there else start").split(" ").map(eventWord));
const concrete=(s:string)=>queryTerms(s).filter(w=>w.length>2 && !relation.test(w))
  .map(eventWord).filter(w=>!incidentalWords.has(w));
// Personal circumstances in a separate clause. This screen applies to
// excerpts only. It cannot veto the ingestion of a message or authorize
// disclosing an entrusted report.
const personal=/\b(?:health|hiv|chemotherapy|dialysis|insulin|caregiver|hospice|rehab|sobriety|medication|dementia|miscarriage|mastectomy|transplant|fertility|addiction|(?:homeless|emergency|living in a) shelter|hostels?|bereavement|grieving|death|died|layoff|foreclos\w*|bankruptcy|reposses\w*|payday|garnish\w*|food stamps|support group|asylum|parole|assault|abuse|custody|stalking|harassment|came out as|moved out|falling apart|trauma|panic attacks?|mental health|depression|bipolar|debt|arrears|rent dispute|rehabilitation)\b/;
const publicFunction=/^(?:(?:my|our|the|an?) )?(?:[a-z-]+ ){0,3}(?:seminar|exhibition|lecture|fundraiser|charity walk|presentation|conference|debate|class|rotation|workshop|tournament|festival|parade|concert)$/;
const personalSetting=(s:string)=>!publicFunction.test(s) && (personal.test(s) || reportedCircumstance(s));
const routine=/\b(?:i|we) (?:was|were|turned) (?:[0-9]{1,3}|[a-z]+(?:teen|ty)|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: years? old)?$/;
type Segments=[string]|[string,string];
type Partition={kept:Segments;omitted:string};
const backgroundLead=/^(?:with |(?:a|one|two|three|several) (?:days?|weeks?|months?|years?) (?:into|after|before) |on the anniversary of )/i;
const interrupt=/^(?:after|as|when|while|whilst|before|just as|during|in|next to|on|where|around|with|the (?:week|day|night|year|month)) /i;
const active=(line:string)=>{
  const verb=claim.exec(line)?.[3];
  return !!verb && (completedAction(verb) || /^(?:grew|read|cut|put|set|ran|hid|swam|drew|flew|hung|ate|saw|sat|got)$/.test(verb));
};
function* partitions(passage:string):Generator<Partition> {
  const lines=passage.split(/(?<=[.!?]) +/);
  if (lines.length>1) {
    if (lines.length===2) for (const i of [0,1]) {
      const kept=lines[i], omitted=normalizeVoice(lines[1-i]);
      if (active(normalizeVoice(kept)) && personalSetting(omitted)) yield {kept:[kept],omitted};
    }
    return;
  }
  const text=passage.replace(/[.!]$/,"");
  const gap=/^([^,()—]+?)(?:, ([^,()—]+),| \(([^()]+)\)| — ([^—]+) —) (.+)$/u.exec(text);
  if (gap) {
    const [,first,comma,bracket,dash,last]=gap;
    const omitted=normalizeVoice(comma??bracket??dash);
    if ((!comma || interrupt.test(comma)) && personalSetting(omitted)) {
      // A second time phrase following the aside can be omitted too.
      const stop=/^(?:before|after|while|during) /.test(last);
      yield {kept:stop ? [first] : [first,last],omitted};
    }
  }
  const boundary=text.search(/, (?:I|We|we) /);
  if (boundary>=0 && backgroundLead.test(text)) {
    const omitted=normalizeVoice(text.slice(0,boundary));
    if (personalSetting(omitted)) yield {kept:[passage.slice(boundary+2)],omitted};
  }
  for (const m of text.matchAll(background)) {
    const leading=m.index===0;
    const start=m.index+m[0].length;
    const end=leading ? boundary : text.length;
    if (end<start+2) continue;
    const main=leading ? passage.slice(end+2) : text.slice(0,m.index);
    const aside=normalizeVoice(text.slice(start,end));
    if (!active(normalizeVoice(main)) || /\bbecause\b|\bexactly$/i.test(main) || routine.test(aside)) continue;
    // A routine time or destination alone doesn't introduce a separate
    // personal circumstance. Check for a second participant or action.
    const secondary=/\b(?:my|our|his|her|their|me|us)\b/.test(aside);
    if (personalSetting(aside) || secondary && !publicFunction.test(aside))
      yield {kept:[main],omitted:aside};
  }
}
const includeSetting=/^(?:please |(?:will|could|can) you (?:please )?)?(?:include|give me|share|mention|use) (?:the |my )?(?:personal )?(?:background|circumstances|context)(?: i (?:shared|mentioned|gave you))?(?: about (?:this|that|it))?(?: too| as well)?[.!?] /i;
function asksAbout(ask:string,omitted:string) {
  if (/\b(?:asylum|deport\w*|visa|immigration)\b/.test(omitted) && /\b(?:immigration|asylum)\b/.test(ask)) return true;
  // A person mentioned elsewhere in a query cannot authorize their
  // unrelated news. Require an explicit request for their activity
  // and an independently matching subject and tense.
  const subject=/^what (had|has|was) ((?:my|our) [a-z-]+) (?:been )?doing (?:before|after|when|while|in|during) /.exec(ask);
  if (subject && omitted.startsWith(subject[2]+" "+subject[1]+" ")) return true;
  return false;
}

// "After the hearing" can identify a journey without asking whose
// hearing it was. Keep the action and its explanation verbatim, without
// the introductory setting. Both the journey and occasion must match.
function occasionExcerpt(query:string,passage:string):Segments|null {
  const lead=/^((?:on|in|at) the (?:[\p{L}-]+ ){0,2}[\p{L}-]+) (after|(?:home|back) from) (?:(?:my|our) )?([\p{L}-]+)['’]s ((?:[\p{L}-]+ ){0,2}[\p{L}-]+),? (?=I )/iu.exec(passage);
  if (!lead) return null;
  const question=normalizeVoice(query).replace(/\?$/,"");
  const ask=question.replace(/,? and why(?: did (?:it|that) (?:matter|mean so much)(?: to me)?)?$/,"");
  const [place,time,person,event]=lead.slice(1).map(normalizeVoice);
  const matches=(when:string)=>ask==="what did i do "+place+" "+when+" the "+event;
  if (!matches(time) && !matches("after")) return null;
  const kept=passage.slice(lead[0].length),statement=normalizeVoice(kept);
  // The omitted person can reappear in the body. Only a single action
  // and, when requested, its effect on the speaker belong in this excerpt.
  const [action,effect,extra]=statement.replace(/[.!]$/,"").split(/[.!] +/);
  if (extra!==undefined || !active(action) || !/^i [a-z]+ (?:an?|my|the) [a-z -]+$/.test(action) ||
      effect && (ask===question || !/^(?:it|this|that) (?:helped me |made me |let me |gave me |was .+ (?:made|helped) (?:me|my) )[a-z' -]+$/.test(effect)) ||
      /\p{Lu}/u.test(kept.replace(/\b(?:I|It|That|This)\b/g,"")) ||
      statement.split(/[^\p{L}-]+/u).some(w=>w===person || relation.test(w)) ||
      /\b(?:you|your|he|she|we|they|his|her|him|them|their|us|our|and|but|or|when|while|after|before|because|guess\w*|imagin\w*|mistake|false|made up|fiction|lie|without|no)\b/.test(statement) ||
      correction.test(statement) || disavowal.test(statement) || framing.test(passage) || protectedReport(normalizeVoice(passage)) ||
      uncertain.test(statement) || sensitive.test(kept) || personalSetting(statement) ||
      !requestedDisclosure(query,kept) || !requestedCircumstances(query,kept) ||
      !directPassage(passage,passage,true) || !directPassage(kept,kept,true)) return null;
  return [kept];
}

// Only the unchanged report is eligible for model comparison. An
// excerpt must consist of literal ranges of one complete original.
// Check meaning on the whole report before considering any omission.
export function accountExcerpt(query:string,passage:string):string|Segments|null {
  // The reader may see only an unchanged, authorized report. A direct
  // excerpt can instead pass disclosure on its own retained text.
  const invited=requestedDisclosure(query,passage);
  const whole=invited && requestedCircumstances(query,passage) ? passage : null;
  if (passage.length>360 || includeSetting.test(query)) return whole;
  if (invited && !whole) {
    const excerpt=occasionExcerpt(query,passage);
    if (excerpt) return excerpt;
  }
  for (const {kept,omitted} of partitions(passage)) {
    const text=normalizeVoice(passage);
    const statement=normalizeVoice(kept.join(" ")).replace(/[.!]$/,"");
    const full=normalizeVoice(query),payment=paymentReminder(full.replace(/\?$/,""));
    if (payment && (!payment.matches([...directStatements(passage,true,true)],passage) ||
        !payment.matches([statement],statement))) return null;
    const ask=payment?.question??full;
    const activity=concrete(statement), asked=new Set(concrete(ask));
    if (asksAbout(ask,omitted) || concrete(omitted).some(w=>asked.has(w) && !activity.includes(w))) continue;
    if (protectedReport(text) || !activity.some(w=>asked.has(w)) ||
        !/^(?:what|which|where|who|when|how|do you|can you|could you|please|remind|tell) /.test(ask) ||
        /\b(?:why|quote|exact|verbatim|whole|everything|entire|wording|date|previous|original|ago|previously|yesterday|today|tomorrow)\b|[.!;]|\?.+\?/u.test(ask) ||
        /^(?:when|(?:which|what) (?:day|date|time)) /.test(ask) && !answerDetail("when",statement,()=>false) ||
        framing.test(passage) || uncertain.test(text) ||
        /\b(?:or|but|yet|except|rumou?r|lying|mistake|false|take back|made up|cancel\w*|fiction\w*|pretend\w*|dream\w*|lie|without|no)\b/.test(text) ||
        !/^[\p{L}\p{M}\d ,().!—’'-]+$/u.test(passage) ||
        !active(statement) && !(kept.length===2 && /^the [a-z]+ i [a-z]+ed .+ was /.test(statement)) ||
        /[,;:]|\b(?:that|until|only|claimed|reported|said|promised|heard|planned|tried to|wished|hoped|intended)\b/.test(statement) ||
        / (?:at|the|to|only|with|just|in|for|from|on|right|of|it|after|before)$/.test(statement) ||
        personalSetting(statement) || /[0-9]{4}|\b(?:passcode|pin|password|secret|address|e-?mail|phone number)\b/.test(statement) ||
        !requestedDisclosure(query,statement) || !requestedCircumstances(query,statement) ||
        !directPassage(passage,passage,true) || !directPassage(statement,statement,true)) return null;
    return kept;
  }
  return whole;
}

const correction=/(?:^|[.!?,;] )(?:i (?:mean|meant|take that back)|(?:it|that|this) (?:is|was) (?:(?:someone|somebody) else|a (?:lie|mistake|joke))|(?:someone|somebody) else did)\b/;
const disavowal=new RegExp("(?:[.!?,;] | and )(?:"+[
  "(?:i|we) (?:was|were) (?:just |only )?guessing",
  "(?:i|we) (?:had )?made (?:it|that|this|the (?:whole )?(?:story|thing)) up",
  "(?:i|we) (?:only |just )?wished (?:it|that|this) (?:had )?happened",
  "(?:my|our) [\\p{L}-]+ did (?:it|that)",
  "(?:it|that|this) was a different [\\p{L}-]+",
].join("|")+")(?:[.!?]|$)","u");
export function pairedReport(query:string,passage:string,comparison=false) {
  // Two separate questions can reach this check through ordinary event
  // selection. Require the same actor and action as in a single request.
  // "When we discussed ..." can frame a comparison of reasons.
  // Only an actual request for a story needs the incident matcher.
  const incident=!comparison && pairedIncident(normalizeVoice(query).replace(/[.?]$/,""));
  return (!incident || incident.matches([...directStatements(passage,true,true)],passage)) &&
    pairedDetailReport(query,passage);
}

// Participant and event selectors already bind the incident. A fronted
// setting such as “When I arrived, who ...?” is part of that question,
// not a request to retell a story. Still check the complete report.
export function pairedDetailReport(query:string,passage:string) {
  const text=normalizeVoice(passage);
  const replacement=/[.!?,;] (?:it|that|this) (?:is|was) (?:really|actually) (?:the|my|our|an?) ([\p{L} -]+)/u.exec(text);
  if (replacement && concrete(replacement[1]).some(w=>concrete(text.slice(0,replacement.index)).includes(w))) return false;
  return !imaginedIncident(text) && !correction.test(text) && !disavowal.test(text) && requestedIncidentDetails(query,passage);
}

// A second predicate can give the outcome of the incident in the
// same sentence. A second noun alone could extend the requested object.
function continuedAction(rest:string) {
  const clause=/^,? and (?:then )?(.+)$/.exec(rest)?.[1];
  if (!clause || /\b(?:and|but|while|instead|unless|apparently|probably|imagined|claimed|confessed|admitted|lie|untrue|false|made (?:it|that|this) up)\b/.test(clause)) return false;
  const words=clause.split(" ");
  const action=(word:string)=>completedAction(word) || /^(?:got|became|began|stood|rang|sank)$/.test(word);
  if (action(words[0])) return true;
  if (/^(?:i|we|it|they)$/.test(words[0])) return !!words[1] && action(words[1]);
  return /^(?:an?|the|my|our)$/.test(words[0]) && words.slice(2,5).some(action);
}

const sameArticle=(s:string)=>s.replace(/\b(?:an?|the) /g,"the ");
// An object may have a short physical description before the requested
// setting. Keep the entire actor, action, object and setting in order.
function describedObject(wanted:string,claim:string) {
  const detail=/^((?:i|we) [a-z]+ (?:my|our|the|an?) (?:[a-z-]+ ){0,2}[a-z-]+) with an? ([a-z-]+) ([a-z-]+)( (?:in|on|at|near|under|by|beside) the (?:[a-z-]+ ){0,2}[a-z-]+)$/.exec(claim);
  if (!detail || sameArticle(detail[1]+detail[4])!==wanted) return false;
  const [, ,quality,noun]=detail;
  return !!(quality.match(qualifiers) || /^(?:large|small|tiny|big|short|long|round|square|oval|wooden|metal|leather)$/.test(quality)) &&
    !relation.test(noun) && !locator.test(noun) && !completedAction(noun);
}

// "How my match at the club ended" needs a result from the player.
const contestQuestion=/^how (?:did )?((my|our) ((?:[a-z-]+ ){0,2}(?:game|match|race|contest|competition|tournament|final|round) (?:at|in|on|near|by) the (?:[a-z-]+ ){0,2}[a-z-]+)) (?:end(?:ed)?|turn(?:ed)? out)$/;
function contestResult(question:RegExpExecArray,line:string) {
  const [, ,owner,requested]=question;
  const player=owner==="my"?"i":"we";
  const report=/^(i|we) (?:won|lost|drew|tied) (my|our) (.+)$/.exec(line);
  if (!report || report[1]!==player || report[2]!==owner) return false;
  const event=report[3].split(/ (?:with|after|thanks to|because|by a|by an) /,1)[0];
  return event===requested || /^(?!first |last |other |next |second |another )[a-z-]+ /.test(event) &&
    event.slice(event.indexOf(" ")+1)===requested;
}

// Keep a question's verb bound to its subject even when the report
// uses an irregular past tense. The object alone cannot establish how.
function methodReported(method:Activity,line:string,passage:string) {
  const statement=claim.exec(line);
  if (!statement || statement[2]) return false;
  if (method.match(line,passage)) return true;
  // For damage by contact, a described obstacle can supply the
  // mechanism. "On Friday" and "on a trip" give no such explanation.
  if (!/^(?:tear|rip|snag|cut|nick|scratch|scrape|dent|puncture)$/.test(method.verb) ||
      !method.competes(line)) return false;
  const rest=statement[4].slice((method.article+" "+method.object).length);
  return /^ on (?:an?|the) (?:sharp|rough|loose|bent|exposed|broken|jagged|rusty|pointed|protruding) [a-z-]+$/.test(rest) &&
    !answerDetail("when",rest,()=>false) && !words(rest).some(w=>relation.test(w));
}

// In “remind me of the time I ...”, the lead introduces an incident.
// It supplies no date or time. Keep the actor, action and all remaining
// qualifiers together. A bystander or a second sentence with the right
// object cannot complete the narrator's account.
export function pairedIncident(ask:string) {
  const request=ask.replace(/^(?:also,? )?(?:(?:(?:can|could|would|do) you|i(?:'d| would) (?:also )?like to|i (?:also )?want to) )?(?:please )?(?:remind me|tell me|bring back|take me back|remember|recall|revisit|recap)(?: again)? (?:of |about |to )?(?:both )?/,"");
  const leadIn=request.replace(/^(?:the |my )?story (?:of|about) /,"").replace(/^what happened /,"");
  const outcome=contestQuestion.exec(leadIn);
  const detail=incidentOutcome(leadIn);
  const method=/^how did (?:i|we) /.test(leadIn) ? activity(leadIn) : undefined;
  const description=method ? leadIn : outcome?.[1] ?? detail?.description ??
    /^(?:(?:the|that) (?:time|day|occasion|moment) (?:when )?|when |how )((?:i|we) [\p{L}'-]+ .+)$/u.exec(leadIn)?.[1];
  if (!description) return;
  const wanted=sameArticle(description);
  // A speaker may call an object "our" when asking about making it
  // together. Only the same joint act of creation and the complete
  // description qualify. This says nothing about who owns the result.
  const made=/^we (?:built|made|created|designed|crafted|assembled|folded|carved|sewed|knitted) our [\p{L}-]+(?: [\p{L}-]+){1,3}$/u.test(description)
    ? description.replace(" our "," the ")+" together" : undefined;
  const otherOwner=/\b(?:mine|their|theirs|his|her|hers|yours|belong\w*|own(?:s|ed|er)?|borrowed|gave|sold|donated|gifted|(?:is|was|were|meant) for)\b|'s\b/;
  const lead=/^(?:(?:at|on|in|during|last|this|outside|near)(?: [\p{L}\p{N}-]+){1,4}|yesterday|today), /u;
  return {
    description,
    methodVerb:method?.verb,
    matches(lines:string[],passage:string) {
      const text=lines.join(" ");
      if (text!==normalizeVoice(passage).replace(/[.!]+/g,"").trim() || framing.test(passage) ||
          uncertain.test(text) || /\b(?:but|or|rather than|mistake|made up|misremembered|fiction|dream|only thought)\b/.test(text)) return false;
      return lines.some(line=>{
        const claim=line.replace(lead,"").replace(/^(i|we) (?:had |once |finally |just ){1,2}/,"$1 ");
        if (outcome) return contestResult(outcome,claim);
        if (method) return methodReported(method,claim,passage);
        const spoken=sameArticle(claim);
        if (detail) return lines.length===1 && detail.matches(spoken,wanted);
        if (made && /^we [a-z]+ an? /.test(claim) && spoken.startsWith(made) &&
            !/\b(?:for|with|without|and)\b/.test(claim) && !otherOwner.test(text) &&
            /^(?: (?:at|on|in|near|during|last|this|outside|yesterday|today)(?: [\p{L}\p{N}-]+){0,4})?$/u.test(spoken.slice(made.length))) return true;
        if (!spoken.startsWith(wanted)) return describedObject(wanted,claim);
        const rest=spoken.slice(wanted.length);
        return !rest || /^ (?:at|in|on|by|under|over|outside|inside|near|beside|with|during|before|after|from|for|because|using|this|last|yesterday|today|together)\b/.test(rest) ||
          continuedAction(rest);
      });
    },
  };
}
