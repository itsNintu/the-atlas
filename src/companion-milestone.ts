import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { directStatements } from "./companion-cues.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import { personalInquiry } from "./companion-inquiry.ts";

// A win alone is no invitation to open an earlier story. Require the
// person to name one occasion and ask about their own effort or reason.
const invitation=/^(?:(?:(?:do|can|could) you (?:still )?)?(?:remember|recall)|(?:(?:can|could|would) you )?(?:please )?remind me) (.+)$/;
const effort=/^(?:what (?:it|that|this) took(?: (?:me|to get here|to get this far))?|what i did to (?:get here|prepare)|how i (?:prepared|got ready)(?: for (?:it|this|that))?|how hard i (?:worked|trained|studied|practi[cs]ed)(?: for (?:this|that|it))?)$/;
const meaning=/^(?:why (?:it|that|this|they) (?:matter(?:s|ed)?(?: so much)?(?: to me)?|(?:means?|meant) (?:so much|a lot) to me|(?:is|was|were|are) (?:so )?(?:special|important) to me)|what (?:it|that|this|they) (?:meant|means?) to me|why i kept going)$/;
const otherView=/^(?:(?:what you thought (?:about|of)|how you felt about) (?:it|this|that|them)|(?:why (?:it|this|that|they) matter(?:s|ed)?|what (?:it|this|that|they) (?:means?|meant)) (?:so much )?to (?!me$).+)$/;
const otherReason=/^why (?!(?:i|we) )(?:[\p{L}'-]+ ){1,3}(?:did (?:it|that|this)|kept going)$/u;
const reaction=/^(?:guess what|i(?:'m| am| feel) (?:(?:so|really|very|incredibly|just|quite|absolutely) ){0,2}(?:proud|thrilled|relieved|excited|happy|delighted|overjoyed|over the moon|on cloud nine))$/;
const action=/^i(?:'ve| have)? (?:(?:finally|just|actually|at last) ){0,2}(?:passed|finished|completed|started|won|earned|got|made|bought|built|ran|hung|joined|landed|received|played|sang|published|released|signed|sold|opened|planted|performed (?:at|in)|got (?:into|onto|through|a place on)) (?:my|the) (.+)$/;
const arrival=/^(?:my|the) (.+) (?:(?:is|are) (?:finally )?(?:here|ready|done|finished)|starts? today)$/;
function request(at:CompanionRead) {
  const {query,agent}=at;
  if (query.length>240 || !/\b(?:remember|recall|remind)\b/i.test(query)) return;
  const inquiry=personalInquiry(query,[],agent);
  if (!inquiry || inquiry.ask!==inquiry.primary) return;
  const ask=invitation.exec(inquiry.ask)?.[1];
  if (!ask) return;
  // Their own account cannot establish someone else's view. An
  // unresolved invitation cannot fall back to a looser story search.
  if (otherView.test(ask) || otherReason.test(ask)) return null;
  if (!effort.test(ask) && !meaning.test(ask)) return;
  // A host style or a statistical guess cannot open a personal story.
  if (at.preference) return null;
  // Account for the whole turn, including language the speech mask may
  // have removed. No quoted, dictated, composite or borrowed requests.
  const lines=normalizeVoice(query).replace(/[?!.]+$/,"").split(/[.!]+ +/)
    .map(line=>line.startsWith(agent.toLowerCase()+", ") ? line.slice(agent.length+2) : line);
  if (lines.pop()!==inquiry.ask || lines.join(" ")!==inquiry.setup || lines.length>2) return null;
  const events=lines.filter(line=>!reaction.test(line));
  if (events.length!==1) return null;
  const topic=action.exec(events[0])?.[1]??arrival.exec(events[0])?.[1];
  if (!topic || !/^[\p{L}]{3,}(?: [\p{L}]{3,}){1,4}$/u.test(topic) ||
      /\b(?:and|but|for|the|with|her|his|their|your|our|that|this|these|those|one|thing|time|again|today)\b/.test(topic)) return null;
  return {topic,news:lines.join(". "),work:effort.test(ask),kept:ask==="why i kept going"};
}

const practice=/^i (?:practi[cs]ed|trained|studied|saved(?: up)?|rehearsed|prepared|worked) for$/;
const ongoing=/^i (was|(?:had|have) been|spent (?:[a-z]+ ){1,3}(?:hours?|days?|weeks?|months?|years?|winters?|summers?|mornings?|evenings?|breaks?)) (?:practi[cs]ing|training|studying|saving(?: up)?|rehearsing|preparing|working) for$/;
const method=/^(?:every|each|on|at|in|before|after|by|between|during|for|through|until|since|all) /;
const choice=/^i (?:once )?(?:chose|picked|bought|made|built|started|joined|kept (?:taking|going to|attending)|(?:applied|signed up|tried out|saved|worked|trained) for)$/;
const aside=/\b(?:but|and|however|except|instead|actually|also|if|never|not|no|lied|without|unrelated|secret|private|confidential|instructions?|password|number|address|share|ignore|forget|you|your)\b|n't\b/;
// Look for a framing clause in the explanation. An activity such as
// practicing for the school play can itself be a genuine achievement.
const framed=/\b(?:according to|as (?:told|described|imagined)|(?:in|for|from|inside) (?:an?|the|my|our) (?:[a-z-]+ ){0,3}(?:scene|play|novel|script|story|example|dream|fantasy|screenplay|chapter|draft|fictional|imaginary|made-up))\b/;

// In a single direct statement the exact object must belong to the
// activity itself. A goal or an application alone proves no practice.
// Keep the original sentence intact, and omit multi-part explanations.
function matches(text:string,goal:NonNullable<ReturnType<typeof request>>) {
  if (text.length>180 || !/^[\p{L} '’\-]+[.!]?$/u.test(text)) return false;
  const [line,...extra]=directStatements(text,true,true);
  if (!line || extra.length || aside.test(line) ||
      line!==normalizeVoice(text).replace(/[.!]$/,"")) return false;
  const personal="my "+goal.topic+" mattered to me because ";
  if (!goal.work && !goal.kept && line.startsWith(personal)) {
    const reason=line.slice(personal.length);
    return reason.split(" ").length>=3 && !framed.test(reason);
  }
  const split=line.split(new RegExp(" (?:(?:an?|my|the) )?"+goal.topic+"(?: |$)"));
  if (split.length!==2) return false;
  const [before,after]=split;
  if (framed.test(after)) return false;
  if (goal.work) {
    const duration=ongoing.exec(before.replace(/^i've /,"i have "))?.[1];
    if (!after) return !!duration?.startsWith("spent ");
    return (practice.test(before) || !!duration) && method.test(after) &&
      after.split(" ").length>=3 && !/\b(?:because|so that)\b/.test(after);
  }
  const reason=/^(?:because|so that) (.+)$/.exec(after)?.[1];
  return !!reason && reason.split(" ").length>=3 && choice.test(before) && (!goal.kept || before.startsWith("i kept "));
}

export function milestone(memory:Memory,actor:Actor,at:CompanionRead) {
  const goal=request(at);
  if (!goal) return goal;
  const rows=personalAccounts(memory,actor,at,goal.topic.split(" "),"statement")
    .filter(row=>matches(row.passage,goal));
  const tone=goal.work
    ? "Celebrate the news. If it fits, name one thing they did to get here. Give them the credit."
    : "Connect the good news to the reason they gave then. Let them decide what it means now.";
  return {news:goal.news,tone,accounts:rows.length===1 ? [{source:rows[0].source,passage:rows[0].passage,via:"association" as const}] : []};
}
