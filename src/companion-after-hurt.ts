import {normalizeVoice} from "./companion-contract.ts";
import {directPassage,readExperience} from "./companion-cues.ts";
import {expressionTerms,ownerExpression,reportClauses} from "./companion-expressions.ts";
import type {Citation} from "./companion-evidence.ts";

export const hurtReport=/^i (?:told you|said|let you know) (?:that )?i(?:'d been| had been| was| felt| was feeling) (?:really |very )?hurt(?: by you)?$/;
const withdrawals=["take back","take that back","take it back","was mistaken","i retract","i was wrong","not you"];
export const hurtTerms=["hurt","trust you","trusted you","trust in you","trusting you","my trust","your apology","forgive you","forgiven you","your mistake",
  "lied to me","betrayed me","let me down",...withdrawals];
export const closenessTerms=[...expressionTerms("closeness"),"hurt",...withdrawals];

// A question about the other speaker or a different incident must
// not fall back to a story with some of the same words. Time phrases
// can frame an incident, never supply one or assert a resolution.
const trustChange=/^how (?:did (?:my trust in you|trust between us) (?:change|evolve|shift)|has (?:my trust in you|trust between us) (?:changed|evolved|shifted))$/;
const trustReport=/^what (?:(?:signs|signals|indications) (?:did i give you|have i given you)|did i (?:tell you|say)|have i (?:told you|said)) (?:about|regarding) (?:(?:my )?trust(?: in you)?|trusting you|how much i trusted you)$/;
const trustSubject=/^(?:how (?:did|has) .+ trust (?:in .+|between us) (?:changed?|evolved?|shift(?:ed)?)|what (?:(?:signs|signals|indications) )?(?:did|have|has) .+ (?:about|regarding) (?:\w+ )?(?:trust(?: (?:in|with|between) .+)?|trusting .+))$/;
const incidentName=/^the (?:(?:joke|comment|remark|crack) about my [\p{L}-]+(?: [\p{L}-]+){0,3}|[\p{L}-]+(?: [\p{L}-]+){0,3} (?:joke|comment|remark|crack))$/u;
export function trustAfter(question:string) {
  const text=question.replace(/^over (?:time|(?:all )?(?:this time|these (?:days|weeks|months|years))), /,"")
    .replace(/, from (?:then|the (?:start|beginning|fallout|disagreement|argument)) (?:to|until) (?:now|today|where we (?:are|landed|ended up))$/,"");
  const first=/^(?:after|since) ([^,]+), (.+)$/.exec(text);
  const last=/^(.+?) (?:since|after) (.+)$/.exec(text);
  const ask=first?.[2]??last?.[1];
  const subject=first?.[1]??last?.[2];
  if (!ask || !subject) return;
  if (!trustChange.test(ask) && !trustReport.test(ask)) return trustSubject.test(ask) ? null : undefined;
  if (hurtReport.test(subject)) return "";
  if (subject.length<=100 && (issue(subject) || incidentName.test(subject) && !separate.test(subject))) return subject;
  return null;
}

const connection="(?:my (?:sense of )?(?:closeness (?:to|with)|connection with) you|the (?:closeness|connection) i (?:told you|said|mentioned) (?:that )?i felt with you)";
const connectionChange=new RegExp("^(?:what happened to "+connection+"|how (?:did "+connection+" (?:change|evolve|shift)|has "+connection+" (?:changed|evolved|shifted)))$");
const following=/^(?:what (?:has )?changed(?: between us)?|how (?:did (?:things between us|my feelings about you) change|have (?:things between us|my feelings about you) changed)) (?:after|since) (.+)$/;
export function closenessChange(question:string) {
  if (connectionChange.test(question)) return true;
  const report=following.exec(question)?.[1];
  if (report && /^i (?:said|told you|mentioned) (?:that )?i (?:felt|feel) (?:close|connected) to you$/.test(report)) return true;
  if (report && /\b(?:close|connected) to\b/.test(report) ||
      /^(?:what happened to|how (?:did|has)) (?:the|my|your) (?:sense of )?(?:closeness|connection) .+\b(?:felt|with you|to you)\b/.test(question))
    return false;
}

// A report about how things changed can have several sentences. Only
// use the actual conduct and its object as a private join key. Keep the
// speaker's name, the incident and any details out of the paraphrase.
type Report={source:Citation;passage:string};
const conduct=/^you (?:made (?:a|an) (joke|comment|remark|crack) (?:about|on)|(mocked|criticized|criticised|ridiculed|laughed at|made fun of|shared|posted|repeated|ignored|dismissed|forgot|lost)) (my [\p{L}-]+(?: [\p{L}-]+){0,3}?)(?: after i (?:asked|told) you to stop)?$/u;
const action:Record<string,string>={
  mocked:"mocking",criticized:"criticizing",criticised:"criticising",ridiculed:"ridiculing","laughed at":"laughing at",
  "made fun of":"making fun of",shared:"sharing",posted:"posting",repeated:"repeating",ignored:"ignoring",
  dismissed:"dismissing",forgot:"forgetting",lost:"losing",
};
const separate=/\b(?:or|and|after|when|that|if|but|only|i|you|he|she|we|they|not|than|then|because|in|before|unless|instead|script|scene|rehearsal|role|fiction|story|dream)\b/;
function issue(line:string) {
  const part=conduct.exec(line);
  if (!part || separate.test(part[3])) return;
  const [,noun,verb,object]=part;
  if (!noun) return [action[verb]+" "+object];
  return ["the "+noun+" about "+object,"the "+object.slice(3)+" "+noun,"making a "+noun+" about "+object];
}
const feeling=/^i(?: feel| felt| am|'m| was) (?:really |very )?hurt( by you)?$/;
const loss=/^i (don't|do not|didn't|did not|can't|cannot|couldn't|could not) trust you( with that)?(?: anymore| any more)?$/;
const step=/^i (accept your apology|forgive you) (?:for|about|over) (.+)$/;
const willing=/^i want to try again(,? slowly)?$/;
const disavowal=/^i never (?:trusted you|felt (?:close|connected) to you|felt a connection with you)$/;
const amendment=/\b(?:i (?:retract|take (?:it |that )?back|was mistaken|was wrong)|not you|you (?:did not|didn't|never) hurt me|i (?:wasn't|was not|never felt) hurt)\b/;
const additional=/^(?:thank you for (?:listening|giving me (?:time|room|space)|respecting my (?:wishes|boundaries))|i appreciate (?:how|the way) you(?:'ve| have)? (?:taken my [\p{L} -]+ seriously|respected my (?:wishes|boundaries)|given me (?:more )?(?:room|time|space)(?: to [\p{L} '-]{1,80})?))$/u;
const reservation=/\b(?:lie|pretend|pretending|lying|fake|faking|only|except|although|unless|but|just|not|never|while|if|still|instead|yet|despite|until|without|actually|though|other|less|rather|perhaps|maybe)\b|n't\b/;

function opening(lines:string[]) {
  const topics=issue(lines[0]);
  const start=topics ? 1 : 0;
  const felt=feeling.exec(lines[start]);
  if (!felt || !topics && !felt[1] || lines.length>start+2) return;
  const signals=["user said they felt hurt"];
  if (lines.length===start+2) {
    const trust=loss.exec(lines[start+1]);
    if (!trust) return;
    signals.push("user said they "+(trust[1].startsWith("c") ? "could" : "did")+" not trust you"+(trust[2]??""));
  }
  return {topics,conduct:topics && lines[0].replace(/ after i (?:asked|told) you to stop$/,""),signals};
}

function reviewRows(records:Report[],agent:string) {
  return records.map(({source,passage})=>{
    const text=normalizeVoice(passage);
    const lines=directPassage(passage,passage,false,agent) ? reportClauses(passage,agent) : [];
    return {source,lines,anchor:opening(lines),withdrawn:amendment.test(text) || lines.some(line=>disavowal.test(line)),
      rupture:readExperience(passage,"user",agent).cues.includes("rupture")};
  });
}

// Thanks for listening can accompany a declaration, never replace it.
// Keep the circumstances private and require the entire second clause.
const listening=/^(?:thank you|i(?:'m| am) grateful to you) for listening(?: without ((?:rushing|judging|interrupting|pressuring|correcting|dismissing)(?: me)?|telling me what to do|trying to [a-z]+(?: [\p{L}'-]+){0,12}))?$/u;
function closeness(lines:string[]) {
  if (lines.length===2) {
    const thanks=listening.exec(lines[0]);
    if (!thanks || thanks[1] && (reservation.test(thanks[1]) ||
        /\b(?:i|you|we|he|she|they|and|or|when|because|scene|role|script|acting|rehearsal|play|fiction|pretence|pretense)\b/.test(thanks[1]))) return;
  } else if (lines.length!==1) return;
  const line=lines.at(-1)!;
  const item=ownerExpression(line);
  if (item?.topic!=="closeness") return;
  const start=/^i (?:feel|felt) (?:really |very |so |emotionally )?(?:(?:close|connected) to you|a (?:real |personal |strong )?connection with you)$/.test(line);
  return {start,signals:[item.signal]};
}

// A question about a past feeling cannot supply that feeling. Require
// one independent declaration, then report only later statements, never
// a cause, a loss of closeness inferred from hurt, or a reconciliation.
export function afterCloseness(records:Report[],agent:string) {
  const rows=reviewRows(records,agent).map(row=>({...row,feeling:closeness(row.lines)}));
  const starts=rows.filter(r=>r.feeling?.start);
  if (starts.length!==1) return [];
  const [{source,feeling}]=starts;
  if (!feeling || source.revision!==1 || rows.some(r=>r.source.occurred_at>=source.occurred_at &&
      (r.withdrawn || r!==starts[0] && r.source.occurred_at===source.occurred_at && (r.feeling || r.anchor)))) return [];
  const observations=[{source,signals:feeling.signals}];
  const rest=rows.filter(r=>r.source.occurred_at>source.occurred_at);
  for (const group of Map.groupBy(rest,r=>r.source.occurred_at).values()) {
    if (group.length!==1 || group[0].source.revision!==1) break;
    const [{source,feeling,anchor,rupture}]=group;
    const report=feeling??anchor;
    if (report) observations.push({source,signals:report.signals});
    else if (rupture) break;
  }
  return observations;
}

// Match only a single original disclosure. A different complaint closes
// this interval. Later acceptance and forgiveness remain separate claims.
// Trust can follow an accepted step only on its own explicit evidence.
export function afterHurt(records:Report[],agent:string,subject?:string) {
  const rows=reviewRows(records,agent);
  const found=rows.filter(({anchor,lines})=>anchor && (!subject || anchor.conduct===subject ||
    anchor.topics && (lines[0]===subject || anchor.topics.includes(subject))));
  if (found.length!==1) return [];
  const [first]=found;
  const {source,anchor}=first;
  if (!anchor || subject!==undefined && !anchor.signals.some(s=>s.includes("trust you"))) return [];
  const observations=[{source,signals:anchor.signals}];
  if (source.revision!==1 || rows.some(row=>row!==first && row.source.occurred_at>=source.occurred_at &&
      (row.withdrawn || (row.rupture || row.anchor) && row.source.occurred_at===source.occurred_at))) return [];
  if (!anchor.topics) return observations;
  let renewed=false;
  const rest=rows.filter(r=>r.source.occurred_at>source.occurred_at);
  for (const group of Map.groupBy(rest,r=>r.source.occurred_at).values()) {
    if (group.length!==1 || group[0].source.revision!==1 || group[0].anchor) break;
    const [{source,lines,rupture}]=group;
    // A later direct doubt qualifies even an explicit report of renewed
    // trust. Keep the speaker's words dated and stop at a new concern.
    const report=lines.length===1 ? ownerExpression(lines[0]) : undefined;
    if (observations.length>1 && report?.topic==="trust" && !report.trustObject &&
        (report.reservation==="doubt" || report.qualifier==="uncertain" ||
          loss.test(lines[0]) || lines[0]==="i no longer trust you")) {
      observations.push({source,signals:[report.signal]});
      break;
    }
    const reply=step.exec(lines[0]);
    if (rupture || renewed && (reply || report?.topic==="trust")) break;
    if (renewed) continue;
    if (reply && anchor.topics.includes(reply[2])) {
      const attempt=willing.exec(lines[1]);
      if (lines.length>1 && (!attempt || lines.length!==2)) break;
      const signals=[reply[1]==="forgive you" ? "user said they forgave you" : "user accepted your apology"];
      if (attempt) signals.push("user wanted to try again"+(attempt[1] ? " slowly" : ""));
      observations.push({source,signals});
    } else if (observations.length>1 && lines[0]==="i trust you again") {
      if (lines.length!==1 && !(lines.length===2 && additional.test(lines[1]) && !reservation.test(lines[1]))) break;
      observations.push({source,signals:["user said they trusted you again"]});
      renewed=true;
    }
  }
  return observations;
}
