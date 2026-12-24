import { normalizeVoice } from "./companion-contract.ts";
import { accountSignals, accountRepair, accountIntroductions, cooperationGaps, type CooperationPlan } from "../plugins/atlas-companion/client.ts";
import { historyQuestion } from "./companion-history.ts";
import { practiceQuestion } from "./companion-practice.ts";
import { incidents, conductTerms, type Incident, type Action } from "./companion-conduct.ts";
import { frankness, withoutAgentAddress } from "./companion-cues.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";

// A direct invitation to assess our work can include an invitation to
// explain the answer. Bare reassurance, a task, a role, or a question
// about a third party cannot license a private account of the past.
export type CooperationQuestion = "confidence" | "progress" | "change" | "conduct";
const time=/ (?:again|these days|at this point|by now|now|today|yet|after (?:that|this|all (?:of )?(?:that|this)|what i did|what happened|our (?:row|fight|disagreement)))$/;
const explain=/^(?:why(?: or why not)?|what (?:are you (?:going on|basing (?:it|that) on)|makes you (?:think|say) (?:so|that)|would you base (?:that|it) on|does that (?:depend|turn) on)|i(?:'m| am) not (?:asking for|after) (?:forgiveness|absolution))$/;
const confidence=/^(?:(?:how (?:much|far) )?(?:do|would|can|could) you|do you (?:think|feel|reckon) (?:that )?you can) (?:still |really |actually )?(?:trust|rely on|count on) me$/;
const working=/ (?:to (?:work|collaborate) with you|as (?:a |your )?(?:collaborator|partner|colleague))(?: again)?(?: (?:next (?:time|season|year|month|harvest)|(?:on|for) (?:a|another|our next|the next) (?:project|show|piece|production|collaboration|decision|draft|proposal)))?$/;
const grounds=/^(?:(?:do you have|have i given you) (?:a |any |good )?(?:reason|grounds) to trust me|do i seem (?:more|less) trustworthy to you|has your trust in me (?:changed|grown|increased|fallen|weakened)(?: since (?:our|the|that) (?:disagreement|argument|row|fight))?)$/;
const partial=/,? or (?:have i|did i|is there) (?:only |just )?(?:deal(?:t)? with half of it|more to do|something left to fix)$/;
const steps=/^(?:(?:did i|have i) (?:really |actually |finally )?(?:make|made|put) (?:amends (?:with|to) you|(?:it right|things right|up) (?:with|to) you|things right between us)|(?:did i square|have i squared) things (?:with you|between us)|have i (?:earned|won) (?:back your trust|your trust back)|have i done enough to (?:fix|repair|settle) things between us|(?:what (?:do i|did i) (?:still )?need to (?:fix|put right|make right)|what (?:have|haven't) i (?:put right|fixed|repaired)) (?:between us|with you))$/;
const conduct=/^(?:is it me you (?:can't stand|resent|hate|blame|dislike|don't like|are (?:upset|angry|mad|cross) (?:at|with)),? or (?:is it |was it )?(?:the way i (?:acted|behaved|treated you)|(?:what|something) i (?:did|said))|(?:what|which part) (?:about|of) (?:what i did|my (?:conduct|behaviou?r)) (?:would you object to|bothered you|upset you|went too far)|do you (?:object to|resent|dislike) (?:what i did|how i (?:acted|behaved|treated you)),? or (?:is it )?me)$/;
const change=/^(?:have you (?:actually |ever )?(?:seen|noticed) me (?:do (?:anything|things) differently|change (?:how i act|my ways))|(?:how have i changed|have i (?:acted|behaved) (?:any )?differently|what (?:have|did) i (?:done|do) differently)) (?:since|after) (?:that|the|our) (?:row|fight|disagreement|falling out|argument)$/;
const difference=/^(?:what (?:do i do|have i done|am i doing) differently|how (?:have i changed|has my (?:approach|behaviou?r) changed)|do i (?:act|behave|respond) (?:any )?differently)$/;
const comparison=/ (?:than (?:i (?:did|used to)|when we (?:first )?(?:met|started))|since we (?:first )?(?:met|started)|over time|these days|now)$/;

const reviewLimit=320;
export function cooperationQuestion(query:string,agent:string):CooperationQuestion|undefined {
  if (!query || query.length>reviewLimit || !/\b(?:i|me|my|since\s+our)\b/i.test(query)) return;
  const parts=normalizeVoice(query).replace(/[?!.]+$/,"").split(/[.!?]+ */);
  const aside=(s:string)=>frankness.test(s) || explain.test(s);
  if (parts.length>1 && aside(parts[0])) parts.shift();
  if (parts.length>1 && aside(parts.at(-1)!)) parts.pop();
  if (parts.length>2 || !parts[0]) return;
  const [first,last]=parts;
  const q=withoutAgentAddress(last??first,agent);
  if (last) {
    const opening=withoutAgentAddress(first,agent);
    if (/^i(?:'d| would) be (?:pretty |quite |really )?(?:angry|mad|cross|upset|hacked off) in your (?:place|shoes)$/.test(opening) &&
        /^are you (?:mad|cross|angry|upset) (?:at|with) me(?: in any (?:sense|way))?$/.test(q)) return "conduct";
    if (/^it(?:'s(?: been)?| has been) (?:one|two|three|four|five|six|seven|eight|nine|ten|several|\d{1,3}) (?:days?|weeks?|months?|years?) since (?:our|the|that) (?:blow[ -]?up|argument|row|fight|disagreement)$/.test(opening) &&
        /^is that (?:long |time )?enough (?:for things to be settled|to (?:put things right|make things right|move on))$/.test(q)) return "progress";
    return;
  }
  const dated=q.replace(time,"");
  const ask=dated.replace(working,"");
  if (grounds.test(dated) || confidence.test(ask) && (ask!==q || ask.includes("you can"))) return "confidence";
  if (steps.test(q.replace(partial,"").replace(time,"")) || /^are we back (?:at|to) square one (?:after|since) what i did$/.test(q)) return "progress";
  if (conduct.test(q.replace("you're ","you are "))) return "conduct";
  if (change.test(q)) return "change";
  const situation="when we (?:disagree|argue|work together|have a disagreement|differ)";
  const main=q.replace(new RegExp("^"+situation+"(?: now)?,? "),"").replace(comparison,"");
  const action=main.replace(new RegExp(" "+situation+"$"),"");
  if ((main!==action || q.startsWith("when we ")) && difference.test(action)) return "change";
}

export function reviewInvitation(query:string,agent:string) {
  return cooperationQuestion(query,agent) ?? (practiceQuestion(query,agent) ? "practice" as const : historyQuestion(query,agent));
}

// Check the entire invitation first. A complete question inside a label,
// exercise, quotation or qualification can veto ordinary matching. It
// cannot authorize a review. Keep separately requested facts eligible.
const openingQuestion=/\b(?:what|how|why|which|when we|did|have|has|can|could|would|do|is|was|are|were|when|where|shall|will|may|let's|remind|tell|walk|i(?:'d| would)?|we|it(?:'s| has been)) /g;
export function reviewQuestion(query:string,agent:string) {
  const direct=reviewInvitation(query,agent);
  if (direct) return direct;
  const line=normalizeVoice(query);
  if (!/\b(?:me|my|i|you|your|since|our|we|us)\b/.test(line)) return;
  // Even a long attribution can veto a request. Never use the embedded
  // question to authorize a review.
  const tagged=/^[^:.!?;]{1,160}: *(.+)$/.exec(line);
  if (tagged && reviewInvitation(tagged[1],agent)) return null;
  // A question may contain a comma or a second sentence. Keep that
  // punctuation intact as we try a small number of possible boundaries.
  const held=(s:string)=>{
    let starts=0;
    for (const {index} of s.matchAll(openingQuestion)) {
      if (++starts>8) break;
      const rest=s.slice(index,index+reviewLimit+1);
      let ends=0;
      for (const stop of rest.matchAll(/[.,?!:;—–|“”"]+|$/g)) {
        if (++ends>5) break;
        if (reviewInvitation(rest.slice(0,stop.index),agent)) return true;
      }
    }
    return false;
  };
  if (held(line.slice(0,600)) || line.length>600 && held(line.slice(-600))) return null;
}

// Matching only the predicate would count a correction to another
// recipient or another proposal. A shortened collective name can match
// only when the proposal itself matches and there is one candidate.
function sameAudience(prior?:string,now?:string) {
  if (prior===now || !prior) return true;
  if (!now || !/^the [a-z-]+$/.test(now)) return false;
  return prior.startsWith("the ") && prior.endsWith(now.slice(3));
}

const issueFor:Partial<Record<Action,Action>>=accountRepair;
const positive:Action[]=["checked","welcomed","listening","heard","represented"];
const concerns:Action[]=["insult","dismissed","interrupted","misquoted"];
const key=(item:Incident)=>[item.act,item.topic,item.audience].join("/");

// Simultaneous steps cannot undo one another. “I haven't corrected it”
// can qualify an apology. Silence never establishes a repair. A repeated
// copy of the same story cannot undo a correction or establish change.
function companionRecord(input:Incident[],inquiry:CooperationQuestion) {
  const open=new Map<string,Incident>();
  const closed=new Map<string,{start:Incident;end:Incident}>();
  const examples=new Map<Action,Incident[]>();
  const denied=input.filter(item=>item.denied);
  const eligible=input.filter(item=>!item.denied && !denied.some(d=>d.act===item.act && d.topic===item.topic &&
    (!d.audience || sameAudience(item.audience,d.audience)) && d.source.occurred_at>=item.source.occurred_at));
  let outstanding:Incident|undefined;
  for (const rows of Map.groupBy(eligible,x=>x.source.occurred_at).values()) {
    for (const item of rows) {
      const issue=issueFor[item.act];
      if (issue) {
        const matches=[...open].filter(([,prior])=>prior.act===issue && prior.topic===item.topic &&
          sameAudience(prior.audience,item.audience));
        if (matches.length===1) {
          const [name,start]=matches[0];
          // The correction may simply repeat an earlier one. A shortened
          // name must identify one recipient across both open and closed
          // matters, including those settled earlier at this timestamp.
          const ambiguous=[...closed].some(([id,{start:prior}])=>id!==name && prior.act===issue &&
            prior.topic===item.topic && sameAudience(prior.audience,item.audience));
          if (!ambiguous) {
            closed.set(name,{start,end:item});
            open.delete(name);
          }
        }
      }
      if (item.act==="owed" && [...open.values()].some(p=>p.act==="misquoted")) outstanding=item;
      if (positive.includes(item.act)) {
        const prior=examples.get(item.act);
        examples.set(item.act,prior ? [prior[0],item] : [item]);
      }
    }
    for (const item of rows) if (concerns.includes(item.act)) open.set(key(item),item);
  }
  const progress=[...closed.values()].flatMap(({start,end})=>[start,end]);
  const acts=[...examples.values()].flat();
  const chosen=[...progress,...open.values(),...acts,...outstanding ? [outstanding] : []];
  if (chosen.length>16) return;
  chosen.sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at) || a.act.localeCompare(b.act));
  const observations=[...Map.groupBy(chosen,item=>item.source)].map(([source,items])=>({
    source,signals:[...new Set(items.map(x=>accountSignals[x.act]))],
  }));
  const recurrence=[...open.values()].some(item=>[...closed.values()].some(({start,end})=>
    start.act===item.act && end.source.occurred_at<item.source.occurred_at));
  const status=open.size ? recurrence ? "setback" : closed.size ? "partial" : "concerns"
    : closed.size ? "repair" : acts.length ? "examples" : "unknown";
  const cooperation=status==="unknown" ? undefined : outline(inquiry,status,chosen,[...open.values()]);
  return {observations,status,cooperation} as const;
}
const descriptionsByStatus = {
  examples:"Notice the concrete signs of cooperation. Keep confidence specific to working together.",
  concerns:"Acknowledge the conduct without passing judgment on the person. Time alone cannot show that anything was put right.",
  partial:"Distinguish the issue the user addressed from the one with no correction in this record.",
  repair:"Give credit for the specific steps the user described. They support cautious confidence, without any need to seek forgiveness.",
  setback:"A concern arose again after a correction. Distinguish this report from earlier progress on other issues.",
};
type Status=keyof typeof descriptionsByStatus;
const introductions:Record<CooperationQuestion,Partial<Record<Status,CooperationPlan["lead"]>>>=accountIntroductions;

// The timeline remains the evidence. Pick a small number of supported
// verbs for hosts using the optional speaking guide. If an ordering is
// uncertain, use a single list instead of implying a before and after.
function outline(inquiry:CooperationQuestion,status:Status,items:Incident[],remaining:Incident[]):CooperationPlan|undefined {
  const order=(act:Action)=>items.findLast(x=>x.act===act)?.source.occurred_at;
  const have=(act:Action)=>!!order(act);
  const lead=introductions[inquiry][status];
  const issues:CooperationPlan["open"]=["misquoted","interrupted","dismissed","insult"];
  const unresolved=issues.filter(k=>remaining.some(r=>r.act===k));
  const concerns=issues.filter(have);
  const positive:Action[]=["checked","heard","listening","represented","welcomed"];
  const steps:Action[]=["retracted","interruption","apology","acknowledged"];
  // The short vocabulary does not identify recipients. A correction
  // after another unresolved report of the same kind would be ambiguous.
  if (unresolved.some(k=>steps.some(s=>issueFor[s]===k && have(s) && order(s)!>=order(k)!))) return;
  const start=items.find(x=>concerns.some(c=>x.act===c))?.source.occurred_at;
  const earlier=positive.filter(k=>have(k) && start && order(k)!<start);
  const later=positive.filter(k=>have(k) && start && order(k)!>start);
  const render=(first:Action[],later:Action[]=[],open:CooperationPlan["open"]=[])=>{
    if (!first.length) return;
    const sorted=(group:Action[])=>group.sort((a,b)=>order(a)!.localeCompare(order(b)!));
    if (later.some(k=>first.some(previous=>order(previous)!>=order(k)!))) {
      first=[...new Set([...first,...later])];
      later=[];
    }
    return {lead,first:sorted(first),later:sorted(later),open};
  };
  if (!start) return render(positive.filter(have).slice(0,2));
  if (status==="setback") {
    const repeated=unresolved.find(k=>steps.some(s=>issueFor[s]===k && have(s) && order(s)!<order(k)!));
    const fixed=steps.find(s=>have(s) && issueFor[s]===repeated);
    return fixed && repeated && render([fixed],[repeated],unresolved.filter(k=>k!==repeated));
  }
  const addressed=steps.filter(have);
  if (inquiry==="conduct") return render(concerns.slice(0,2),addressed.slice(0,2));
  if (!addressed.length) return inquiry==="change" && earlier.length
    ? render(earlier.slice(0,1),concerns) : render(concerns);
  const changes=[...addressed,...later];
  if (unresolved.includes("misquoted") && have("owed")) changes.unshift("owed");
  const actions=changes.slice(0,4);
  return inquiry==="change" && earlier.length ? render(earlier.slice(0,1),actions,unresolved)
    : render(actions,[],unresolved);
}

export function reviewCooperation(memory:Memory,actor:Actor,at:CompanionRead,inquiry:CooperationQuestion) {
  const records=personalAccounts(memory,actor,at,conductTerms,"sequence");
  const seen=new Set<string>();
  const review=companionRecord(records.flatMap(({source,passage})=>{
    const key=normalizeVoice(passage).replace(/[.!]+$/,"");
    const actions=incidents(source,passage,at.agent);
    if (seen.has(key)) return actions.filter(item=>item.denied);
    seen.add(key);
    return actions;
  }),inquiry);
  const {status,observations}=review??{status:"unknown",observations:[]};
  if (status==="unknown") {
    const description=cooperationGaps[inquiry];
    return {focus:"relationship" as const,inquiry,observations:[],description,tone:description};
  }
  const description=descriptionsByStatus[status];
  return {focus:"relationship" as const,inquiry,observations,description,
    ...(review?.cooperation ? {cooperation:review.cooperation} : {}),
    tone:description+" Speak from their reports. No personal grudge or claim of injury."};
}
