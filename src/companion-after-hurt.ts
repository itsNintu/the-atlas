import {normalizeVoice} from "./companion-contract.ts";
import {directPassage,readExperience} from "./companion-cues.ts";
import {reportClauses} from "./companion-expressions.ts";
import type {Citation} from "./companion-evidence.ts";

export const hurtReport=/^i (?:told you|said|let you know) (?:that )?i(?:'d been| had been| was| felt| was feeling) (?:really |very )?hurt(?: by you)?$/;
export const hurtTerms=["hurt","trust you","my trust","your apology","forgive you","forgiven you","your mistake",
  "take back","take that back","take it back","was mistaken","i retract","i was wrong","not you","lied to me","betrayed me","let me down"];

// A question about the other speaker or a different incident must
// not fall back to a story with some of the same words.
export function trustAfter(question:string) {
  const match=/^how (?:did (my trust in you|your trust in me|trust between us) (?:change|evolve|shift)|has (my trust in you|your trust in me|trust between us) (?:changed|evolved|shifted)) (?:since|after) (.+)$/.exec(question);
  if (!match) return;
  const subject=match[3];
  if ((match[1]??match[2])==="your trust in me" || subject.length>100) return null;
  if (hurtReport.test(subject)) return "";
  if (/^(?:the|you) [\p{L} -]+$/u.test(subject)) return subject;
  return null;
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

// Match only a single original disclosure. A different complaint closes
// this interval. Later acceptance and forgiveness remain separate claims.
// Trust can follow an accepted step only on its own explicit evidence.
export function afterHurt(records:Report[],agent:string,subject?:string) {
  const rows=records.map(({source,passage})=>{
    const text=normalizeVoice(passage);
    const lines=directPassage(passage,passage,false,agent) ? reportClauses(passage,agent) : [];
    return {source,text,lines,anchor:opening(lines),rupture:readExperience(passage,"user",agent).cues.includes("rupture")};
  });
  const found=rows.filter(({anchor})=>anchor && (!subject || anchor.conduct===subject || anchor.topics?.includes(subject)));
  if (found.length!==1) return [];
  const [first]=found;
  const {source,anchor}=first;
  if (!anchor || subject!==undefined && !anchor.signals.some(s=>s.includes("trust you"))) return [];
  const observations=[{source,signals:anchor.signals}];
  if (source.revision!==1 || rows.some(row=>row!==first && row.source.occurred_at>=source.occurred_at &&
      (amendment.test(row.text) || row.rupture && row.source.occurred_at===source.occurred_at))) return [];
  if (!anchor.topics) return observations;
  const rest=rows.filter(r=>r.source.occurred_at>source.occurred_at);
  for (const group of Map.groupBy(rest,r=>r.source.occurred_at).values()) {
    if (group.length!==1 || group[0].source.revision!==1 || group[0].rupture) break;
    const [{source,lines}]=group;
    const reply=step.exec(lines[0]);
    if (reply && anchor.topics.includes(reply[2])) {
      const attempt=willing.exec(lines[1]);
      if (lines.length>1 && (!attempt || lines.length!==2)) break;
      const signals=[reply[1]==="forgive you" ? "user said they forgave you" : "user accepted your apology"];
      if (attempt) signals.push("user wanted to try again"+(attempt[1] ? " slowly" : ""));
      observations.push({source,signals});
    } else if (observations.length>1 && lines[0]==="i trust you again") {
      if (lines.length===1 || lines.length===2 && additional.test(lines[1]) && !reservation.test(lines[1]))
        observations.push({source,signals:["user said they trusted you again"]});
      break;
    }
  }
  return observations;
}
