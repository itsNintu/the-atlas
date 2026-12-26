import {withoutAgentAddress} from "./companion-cues.ts";

// Keep going in circles about a decision distinct from ordinary choosing
// and from a named subject. A literal topic cannot contain a colon.
export const indecision={trigger:"decision",topic:"decision:circles"} as const;
export const recurringIndecision=/^i(?: go|(?: start| keep|'m| am) going) in circles (?:over|about|on) (?:a|my) (?:decision|choice)$/;

// Ordinary choosing does not imply hesitation. Preserve a named
// difficulty and any specified number separately from going in circles.
export const tornBetween=/^i(?:(?:'m| am) torn| (?:can't|cannot) (?:choose|decide)) between (.+)$/;
export const countedOptions=/^torn:(two|three):options$/;
export const tornSubject=/^torn:(?:(two|three):)?(.+)$/;

// Keep the object of a personal purchase separate from a location or
// an accessory. Only known everyday objects can supply this category.
export const everydayOptions=/^everyday (?:choices|options)$/;
export const householdItem=/^(?:(?:desk|table|floor|reading|bedside|office|kitchen|dining|garden|travel|wall|work) )?(?:lamp|fan|chair|stool|table|rug|basket|kettle|mug|bag|backpack|bottle|notebook|clock|mirror|umbrella|vase|cushion)s?$/;
export const socialEvent=/^(?:(?:school|college|family|class|evening|morning|community|local|birthday) )?(?:(?:concert|play|show|rehearsal|recital|reunion|picnic|festival|(?:(?:first|last|final|opening) )?(?:performance|showing))s?|part(?:y|ies))$/;

// “Before we weigh the pros and cons” orders the question within
// this response. It is not a second circumstance for the preference.
export const regretOrder=/( regret (?:missing|turning down|passing up)(?: more| most)?) before (?:we (?:get into|go over|discuss|weigh|compare|look at)|weighing|discussing|comparing) (?:the )?pros and cons(?=$| when(?:ever)? i\b)/;

// An owner can first name the decision and then the remaining options.
// “Down to” describes the shortlist only when there are two candidates.
// The task reader still needs the subject, speaker and full alternatives.
export function choiceAlternatives(line:string) {
  const pair=/^i(?:'m| am) down to ([\p{L} -]{1,60}?) (?:and|or) ([\p{L} -]{1,60})$/u.exec(line) ??
    /^it(?:'s| is) either ([\p{L} -]{1,60}?) or ([\p{L} -]{1,60})$/u.exec(line);
  if (pair && !pair.slice(1).some(name=>/\b(?:and|or)\b/.test(name))) return pair.slice(1);
}

export function asksRegret(topic:string|undefined,action:string) {
  if (!topic) return false;
  if (topic===indecision.topic) return /^ask(?: me)? which (?:option|choice) i(?:'d| would) regret missing$/.test(action);
  const subject=tornSubject.exec(topic)?.[2];
  if (!subject || !countedOptions.test(topic) && !/^plans?$/.test(subject) && !/\b(?:offers?|jobs?|roles?|positions?|trips?|classes|courses?|workshops?|lessons?|programs?)$/.test(subject)) return false;
  const question=/^ask(?: me)? which (?:option|choice|one) i(?:'d| would) regret (missing|turning down|passing up)(?: more| most)?$/.exec(action);
  return !!question && (question[1]!=="turning down" || /\b(?:offers?|jobs?|roles?|positions?)$/.test(subject));
}

const circles=/^i(?:(?:'m| am) (?:still |just )?(?:going|starting to go)| (?:just )?keep going|(?:'ve| have) (?:just )?started going) in circles(?: again)?\b/;
const alternatives=/ between (?:two|three) (?:options|choices|jobs|job offers|apartments|classes|courses)$/;
const choice=/^i(?: (?:have|need) to (?:choose|decide)| have a (?:choice|decision) to make| (?:can't|cannot) (?:decide|choose|make up my mind)|(?:'m| am) (?:still )?trying to (?:choose|decide))$/;

// Require both parts in the current disclosure. A decision mentioned
// earlier cannot supply the subject of “I'm going in circles”.
export function indecisionReport(raw:string,agent?:string) {
  if (!raw.includes("in circles") || raw.includes("?")) return false;
  const line=withoutAgentAddress(raw.replace(/[.!]+$/,""),agent)
    .replace(/ (?:again|today|tonight|(?:right )?now)$/,"");
  const parts=line.split(/[.!;]+ |,? and /);
  if (parts.length>2) return false;
  const first=circles.test(parts[0]);
  const statement=first ? parts[0] : parts[1];
  if (!statement) return false;
  const match=circles.exec(statement);
  if (!match) return false;
  const detail=statement.slice(match[0].length);
  if (parts.length===2) return !detail && choice.test((first ? parts[1] : parts[0]).replace(alternatives,""));
  return /^ (?:over|about|on) (?:this|my|a|the) (?:choice|decision)$/.test(detail) ||
    alternatives.exec(detail)?.index===0 ||
    /^ trying to (?:decide|choose)$/.test(detail.replace(alternatives,""));
}

// A preference about an everyday choice cannot supply the appropriate
// first question for a medical, legal or financial decision.
const specialistTopic=/\b(?:medical|medicines?|medications?|prescriptions?|drugs?|dosages?|treatments?|doctors?|therap(?:y|ies|ists?)|surgical|surgery|surgeries|self[- ]harm|suicide|legal (?:plans?|proceedings|settlements?|contracts?|options?)|lawyers?|attorneys?|financial (?:plans?|options?|products?)|mortgages?|investments?|loans?|debts?)\b/;

// Recent remarks can close this choice, request a different response,
// or show the question has already been asked. Never use them to open it.
export function decisionClosed(line:string) {
  return specialistTopic.test(line) && /\b(?:choos(?:e|ing)|pick(?:ing)?|decid(?:e|ing)|decision|between|should i|options?|choices?)\b/.test(line) ||
    /\b(?:i (?:care most|only care) about|the only thing that matters|(?:the|my) (?:top |main |only )?priority (?:for me )?is|my (?:choice|decision) is made)\b/.test(line) ||
    /^(?:what do you (?:care about|value) most|which (?:option |choice |one )?would you most regret|(?:can|could|would|will) you (?:please |just )?(?:pick|choose|recommend) (?:one|for me))\b/.test(line) ||
    /\b(?:(?:compare|list|give me|what are) (?:the )?pros and cons|(?:choose|pick|decide) (?:one )?for me|i(?:'ve| have)? (?:already )?(?:chose|chosen|decided|picked|settled on|made up my mind|made my choice))\b/.test(line) ||
    /^(?:what matters most to you|what are your priorities|my (?:top )?priorit(?:y is|ies are)|what matters most to me is)\b/.test(line) ||
    /\b(?:(?:please|just) (?:choose|pick|recommend) one|skip the (?:priorit(?:y|ies)|regret) question)\b/.test(line) ||
    /\bwhich (?:option|choice|one|event|plan)(?:, if any,)? would you regret (?:missing|turning down|passing up)\b/.test(line) ||
    /^i(?:'d| would) (?:most )?regret (?:missing|turning down|passing up) \S/.test(line);
}
