import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import type { Recollection } from "./companion-accounts.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { directStatements } from "./companion-cues.ts";
import { witnessedAction } from "./companion-witness.ts";
import { routine } from "./companion-habits.ts";
import { quantity } from "./companion-quantity.ts";
import { measuredClause, eventMeasureQuestion, measuredEvent, standaloneMeasure } from "./companion-event-measure.ts";

const doubt=/\b(?:not|never|no longer|neither|unless|maybe|might|perhaps|would|could|should|think|suppose|dream|believe|imagine|wish|if|wonder|whether|used to|before|formerly|once|yesterday|tomorrow|today|earlier|except|until recently|sometimes|occasionally|only when|when i|when we|instead|rather than|wrong|plan|pretend|joking|kidding|hope|hoping|haven't|stopped|quit)\b|n't\b/;
const limitation=/\b(?:only|or|except|just this|now and then|occasionally|next(?! to )|starting|going to|beginning|hoping|at the (?:end|start|beginning) of|as (?:a|an) (?:joke|example|sample))\b/;
const revision=/\b(?:no longer|never|stopped|quit|changed|ended|given up|gave up|different|instead|not|switched|moved|don't|no more|no fixed|not anymore|anymore|any more|used to|correction|cancelled|canceled|since then|wrong|misremembered|unavailable)\b|n't\b/;
const spoken=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").trim().replace(/\s+/g," ");
const strip=(s:string)=>s.replace(/[.!?;]+/g," ").replace(/\s+/g," ").trim();

export function directQuestion(query:string,allowRoutine=true) {
  if (query.length>600 || !query.endsWith("?")) return;
  const ask=spoken(query).slice(0,-1);
  const measure=eventMeasureQuestion(ask);
  if (measure) return {kind:"measure" as const,ask,request:measure,named:false};
  const numeric=quantity(ask,query);
  if (numeric) return {kind:"quantity" as const,ask,request:numeric,named:!!numeric.named};
  const observation=witnessedAction(ask,query);
  if (observation) return {kind:"witness" as const,ask,request:observation,named:true};
  const request=allowRoutine && routine(ask);
  if (request) return {kind:"routine" as const,ask,request,named:false};
}

export function directReport(memory:Memory,actor:Actor,at:CompanionRead,allowRoutine:boolean) {
  if (at.preference || at.reported!==undefined || at.familyEvent || at.namedRelative || at.pairedQuestion) return;
  const question=directQuestion(at.query,allowRoutine);
  if (!question) return;
  const {ask,request,named}=question;
  const numeric=question.kind==="quantity";
  const observation=question.kind==="witness" ? question.request : undefined;
  if (observation?.actor===at.agent.toLowerCase()) return [];
  // A recognized request stays in this path even when no evidence is
  // eligible. A reader score cannot undo a speaker or context veto.
  // In a pair, the first word of the whole turn can be "why". A
  // literal amount clause has its own question word. Both kinds of
  // amount still require a current private read with no prior context
  // on the paired path. A witness or routine cannot use this exception.
  const direct=at.directInquiry || (question.kind==="measure" || numeric) && at.passageInquiry;
  if (!direct || !request.terms.length || personalInquiry(at.query,[],at.agent,named)?.ask!==ask) return [];
  if (question.kind==="measure") return measuredEvent(memory,actor,at,question.request);
  // Use the same bounded sequence of complete direct reports as
  // relationship reviews. Overflow, clipping, borrowed words and
  // unverified retention cannot supply a unique current report.
  const records=personalAccounts(memory,actor,at,request.terms,numeric ? "literal" : "sequence");
  const current=new Map<string,Recollection>();
  let withdrawn="",competing="",uncertain="";
  const first=/\b(?:i|we|my|our|me|us)\b/;
  for(const record of records){
    const {passage,source}=record;
    const statements=[...directStatements(passage,true,true)];
    const normalized=spoken(passage);
    if (!statements.length || strip(normalized)!==strip(statements.join(" "))) continue;
    // The speech mask splits at all periods. Preserve literal decimal
    // points only after verifying the entire report, including its order.
    const lines=numeric && /\d\.\d/.test(normalized)
      ? normalized.split(/(?<!\d)\.|\.(?!\d)|[?!;]/).map(s=>s.trim()).filter(Boolean)
      : statements;
    // A named measurer may need a preceding identification. Otherwise
    // the amount must stand alone or precede one verified aside. The
    // retained words in a shorter answer come from the source itself.
    let excerpt:string|undefined;
    if (numeric && question.request.allowDetail && lines.length===2) {
      const [lead,aside,...more]=passage.split(/(?<=[.!?])\s+/);
      if (aside && !more.length && standaloneMeasure(passage,lead,aside)) excerpt=lead;
    }
    const complete=numeric ? lines.length<=(named || excerpt ? 2 : 1) : !observation || lines.length===1;
    const verified=!numeric || at.wholeReports?.has(source);
    const affirmed=lines.flatMap((s,i)=>{
      const matches=(line:string)=>!doubt.test(line) && !limitation.test(line) && request.matches(line,lines[i-1]??"",passage);
      return matches(s) || numeric && question.request.allowDetail && complete &&
        measuredClause(ask,s,passage,matches) ? [i] : [];
    });
    const later=lines.slice((affirmed[0]??-1)+1);
    const position=!numeric || (excerpt ? affirmed[0]===0 : !later.length);
    if (complete && affirmed.length===1 && position && !later.some(s=>doubt.test(s) || limitation.test(s) || revision.test(s))) {
      if (verified) current.set(passage,{source,passage:excerpt??passage,via:excerpt?"excerpt":"event"});
      else uncertain=source.occurred_at;
    } else if (lines.some(line=>first.test(line) && revision.test(line) &&
        (!numeric || question.request.denies?.(line)!==false)) ||
        observation && /\b(?:mistaken|mistake|misremembered|confused|incorrect|wrong|correction|actually|never|not|different|instead|retract|ignore)\b|n't\b/.test(normalized)) {
      // A dependent statement can veto an older quantity. It cannot
      // supply a new one or retire one side of an unresolved conflict.
      if (verified) withdrawn=source.occurred_at;
      else uncertain=source.occurred_at;
    } else if (numeric && affirmed.length) uncertain=source.occurred_at;
    else if (observation && lines.some(observation.competes)) competing=source.occurred_at;
  }
  const entries=[...current.values()].filter(row=>row.source.occurred_at>withdrawn);
  if (entries.length!==1 || competing>withdrawn || entries[0].source.occurred_at<=uncertain) return [];
  return entries;
}
