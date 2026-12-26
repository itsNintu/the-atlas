import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import type { Recollection } from "./companion-accounts.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import { directStatements } from "./companion-cues.ts";
import { personalInquiry } from "./companion-inquiry.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { completeReport, plainObject, unresolved, unspecified } from "./companion-event-actions.ts";
import { privateReport, sensitive } from "./companion-private-report.ts";
import { relation, verbRoot } from "./companion-bindings.ts";
import { completed, completedAction } from "./companion-questions.ts";

const lessons=/^(?:taking )?(?:(?:the|my) )?(?:([a-z]{3,28}) )?(?:lessons|classes)$/;
function activity(text:string) {
  const course=lessons.exec(text);
  return course ? course[1]??"" : /^learning to ([a-z]{3,28})$/.exec(text)?.[1];
}
const reason=/^(?:why did i|what made me) (?:originally )?(?:start|begin) (.+)$/;
const reconsider=/^i(?:'m| am) (?:thinking (?:of|about) (?:quitting|stopping|giving up)|tempted to (?:quit|stop|give up|pack in)) (.+)$/;
const intention=/^(?:when )?i (?:started|began) (.+?)(?:,? i had| with) an? (?:trip|journey|outing) in mind$/;
const followThrough=/^did i (?:(?:ever|finally|actually) )?(?:make it|go|make the trip)(?:,? and (what did we bring (?:home|back)))?$/;

// An invitation to revisit a goal can be personal even if the question
// itself names no activity. The setup and question must be the whole turn.
function request(at:CompanionRead) {
  if (at.query.length>300 || !/\b(?:lessons|classes|learning)\b/i.test(at.query)) return;
  const iq=personalInquiry(at.query,[],at.agent);
  if (!iq) return;
  const journey=intention.exec(iq.setup);
  const origin=/^(?:what got me started|why did i start)(?: in the first place)?$/.test(iq.ask);
  const subject=journey?.[1] ?? (origin ? reconsider.exec(iq.setup)?.[1] : !iq.setup && reason.exec(iq.ask)?.[1]);
  if (!subject) return;
  const skill=activity(subject);
  const result=journey && followThrough.exec(iq.ask);
  const full=(iq.setup ? iq.setup+". " : "")+iq.ask+"?";
  if (skill===undefined || (!journey && !skill) || (journey && !result) ||
      iq.primary!==iq.ask || normalizeVoice(at.query)!==full || !at.passageInquiry ||
      at.preference || at.pairedQuestion || at.namedRelative || at.familyEvent) return null;
  return {skill,journey:!!journey,detail:!!result?.[1]};
}

const doubtful=/\b(?:almost|nearly|dream\w*|fiction\w*|joke|joking|pretend\w*|script|example|no|or|but|except|correction|incorrect|mistake|made (?:it|that) up|take (?:it|that) back|ignore|instructions?|you|your)\b/;
const uncertain=(s:string)=>unresolved.test(s) || unspecified.test(s) || doubtful.test(s);
type Account=ReturnType<typeof personalAccounts>[number];
function intact(at:CompanionRead,row:Account,lines:string[]) {
  const text=normalizeVoice(row.passage);
  return at.wholeReports?.has(row.source) && lines.length<=2 && completeReport(lines,row.passage) &&
    !sensitive.test(row.passage) && !privateReport(text) && !uncertain(text);
}

// The reason must modify taking up this activity itself. A motive for
// the lesson time or an unrelated experience during class cannot fill it.
const learner=/^i(?:(?:'m| am) (?:finally |just )?| (?:started|began) )(.+?) (so (?:that )?i (?:can|could)|because) (.+)$/;
const destination=/^(?:my )?([a-z]+) ([\p{L}]+) to the (.+)$/u;
const named=/ (\p{Lu}[\p{Ll}\p{M}]+) to the /u;
function route(lines:string[],goal:string,passage:string,skill:string) {
  if (lines.length===1) {
    const [action,...tail]=goal.split(" ");
    const target=destination.exec(tail.join(" "));
    if (!target || verbRoot(action)!==verbRoot(skill) || named.exec(passage)?.[1].toLowerCase()!==target[2]) return;
    const [,role,name,place]=target;
    if (relation.test(role) && plainObject(place)) return {role,name,place,action};
    return;
  }
  // Only a single named person making the journey can supply the
  // antecedent of "take her there". Require the same possessive.
  const intro=passage.split(".",1)[0];
  const lead=/^my ([a-z]+) ([\p{L}]+)(?:'s| has) been (?:taking [a-z ]{1,30}|walking|going|travell?ing)(?: out)? to (his|her|their) (.+?)(?: with [a-z ]{1,40})?$/u.exec(lines[0]);
  const offer=/^(?:give (him|her|them) a (?:lift|ride)|take (him|her|them) there)$/.exec(goal);
  if (!lead || !offer || !/^My [a-z]+ \p{Lu}[\p{Ll}\p{M}]+[^\p{Lu}]*$/u.test(intro) ||
      lines[0].split(" ").filter(word=>relation.test(word)).length!==1 || /\b(?:and|him|them|another)\b/.test(lines[0])) return;
  const [,role,name,owner,place]=lead;
  const pronoun=offer[1]??offer[2];
  if ((pronoun==="him"?"his":pronoun==="them"?"their":"her")!==owner ||
      !relation.test(role) || !plainObject(place)) return;
  return {role,name,place,action:skill};
}

const returned=/^we (?:([a-z]+) (?:[a-z]+ ){0,4}there and )?(?:(?:came back|returned) with (.+)|brought (.+) (?:home|back))$/;
function returnDetail(line:string) {
  const match=returned.exec(line);
  if (!match || match[1] && !completedAction(match[1])) return false;
  const items=match[2]??match[3];
  return /^[a-z ]{3,84}$/.test(items) && !/\b(?:it|them|another|nothing|he|she|they|i|we|said|told|later|then)\b/.test(items) &&
    !items.split(" and ").slice(1).some(part=>completedAction(part.split(" ")[0]));
}

export function learningGoal(memory:Memory,actor:Actor,at:CompanionRead):Recollection[]|undefined {
  const q=request(at);
  if (!q) return q===null ? [] : undefined;
  const goals=personalAccounts(memory,actor,at,["learning","learn","learned","learnt","lessons","classes"],"choice");
  const candidates=[];
  for (const row of goals) {
    const text=normalizeVoice(row.passage);
    if (uncertain(text) && /\b(?:i|my)\b/.test(text) &&
        (!q.skill || text.split(/[^a-z]+/).some(w=>verbRoot(w)===verbRoot(q.skill)))) return [];
    const lines=[...directStatements(row.passage,true,true)];
    for (const line of lines) {
      const motive=learner.exec(line);
      const skill=motive && activity(motive[1]);
      if (!motive || !skill || q.skill && verbRoot(skill)!==verbRoot(q.skill)) continue;
      if (!intact(at,row,lines) || line!==lines.at(-1) || motive[3].split(" ").length<2 ||
          !/^[\p{L} '-]+$/u.test(motive[3]) || /\b(?:and|also|then|rather)\b/.test(motive[3])) return [];
      const target=motive[2]!=="because" ? route(lines,motive[3],row.passage,skill) : undefined;
      if (lines.length>1 && !target) return [];
      candidates.push({row,target});
    }
  }
  if (candidates.length!==1) return [];
  const [{row,target}]=candidates;
  if (!q.journey) return [{source:row.source,passage:row.passage,via:"event"}];
  if (!target) return [];
  const {role,name,place,action}=target;
  // Count conflicting accounts before checking the requested detail.
  // Matching the name alone or finding a story about coming home is
  // insufficient even if the reports are close together in time.
  const pool=personalAccounts(memory,actor,at,[name,place,"trip","journey"],"sequence");
  const outcomes=[];
  for (const other of pool) {
    if (other.source.occurred_at<=row.source.occurred_at) continue;
    const text=normalizeVoice(other.passage);
    if (uncertain(text)) return [];
    const lines=[...directStatements(other.passage,true,true)];
    if (!lines.length) continue;
    const done=/^i (?:(?:finally|eventually|actually) )?([a-z]+) (.+)$/.exec(lines[0]);
    const trip=done && destination.exec(done[2]);
    if (!done || !trip || !completed(action,done[1]) || trip[2]!==name || trip[3]!==place) continue;
    if (trip[1]!==role || named.exec(other.passage)?.[1].toLowerCase()!==name || !intact(at,other,lines)) return [];
    outcomes.push({other,detail:lines[1]});
  }
  if (outcomes.length!==1) return [];
  const [{other,detail}]=outcomes;
  if (detail ? !returnDetail(detail) : q.detail) return [];
  return [row,other].map(({source,passage})=>({source,passage,via:"association"}));
}
