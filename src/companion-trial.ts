import {directSentences,directStatements,withoutAgentAddress} from "./companion-cues.ts";
import {normalizeVoice} from "./companion-contract.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";
import {inflection} from "./recall-specificity.ts";

// The speaker names a test or a proposal, then asks whether it answered
// this assistant's earlier concern. Neither sentence on its own licenses
// using the other speaker's history to resolve an unnamed position.
const trialLead=/^you (?:had (?:a question|a concern|doubts|reservations|concerns|questions)|were (?:unsure|undecided|on the fence)) before (i|we) (tried|tested|piloted) (the|an?|our|my) ([a-z]+(?: [a-z]+){0,3})$/;
const outcome=/^what did (i|we) (?:find|discover|learn|see) that (?:settled (?:it|things|that) for you|changed your mind|convinced you|resolved your (?:doubts|concerns))$/;
const offer=/^did (?:the|that) (offer|proposal|pledge|commitment) from (?:our|the) ([a-z]+(?: [a-z]+){1,3}) (?:settle (?:it|anything|things|that) for you|change your mind|convince you|resolve your (?:doubts|concerns))$/;
const doubts=/^what (?:was (?:the sticking point|your (?:concern|reservation|question))|were (?:your (?:concerns|reservations|doubts)|you (?:uncertain|unsure|worried) about)) (?:before|previously|at first)$/;
const unsuitable=/\b(?:you|your|me|i|my|mine|we|our|they|their|she|he|his|her|us|them|that|something|it|these|those|this|then|here|there|not|never|and|or|but|instead|if|when|who|why|what|which|after|before|in|at|to|by|for|with|from|on|off|over|of|about|during|without|quote|say|pretend|script|exercise|line|rehearsal|question|dialogue)\b/;

// A reference to an unnamed decision cannot locate a proposal through
// broad matching of the trial's words. This recognition only vetoes
// ordinary matching, even if the full two-sentence request is ineligible.
export function refersToTrial(query:string) {
  return /\bbefore (?:i|we|he|she|they) (?:tried|tested|piloted)\b/i.test(query) &&
    /\bwhat did (?:i|we|they) (?:find|discover|learn|see) that\b/i.test(query) ||
    /\bdid (?:the|that) (?:offer|proposal|pledge|commitment) from\b/i.test(query) &&
    /\bwhat (?:were|was) (?:your|the|you)\b/i.test(query);
}

export function trialQuestion(text:string,agent:string) {
  if (text.length>230 || !/^[a-z ,’'-]+[.?] [a-z ,’'-]+\?$/i.test(text)) return;
  const [first,last,extra]=directSentences(text,false,false,true,agent);
  if (!first || !last?.question || extra || first.detached || last.detached || first.outsidePair || last.outsidePair ||
      first.line+(first.question?"? ":". ")+last.line+"?"!==normalizeVoice(text)) return;
  const lead=withoutAgentAddress(first.line,agent), ask=withoutAgentAddress(last.line,agent);
  const trial=!first.question && trialLead.exec(lead);
  const received=first.question && doubts.test(ask) && offer.exec(lead);
  if (trial && outcome.exec(ask)?.[1]===trial[1]) {
    const [,who,verb,article,item]=trial;
    if (unsuitable.test(item)) return;
    const subject=who==="i" ? "i" : "(?:we|[a-z]+ and i)";
    const owner=/^(?:my|our)$/.test(article) ? article : "(?:the|an?|our|my)";
    const end="(?:$|[.!]| (?:at|on|during|after|before|in|when|with) )";
    const tried=new RegExp("^"+subject+" "+verb+" "+owner+" "+item+end);
    // A second service can be described as working between two
    // services. Preserve both the count and the complete noun phrase.
    const another=article==="a" && /^second ([a-z]+(?: [a-z]+)?)$/.exec(item)?.[1];
    const both=another && new RegExp("^"+subject+" "+verb+" (?:[a-z]+ing )?between two "+another+"s"+end);
    const focus=another || item;
    return {kind:"trial" as const,result:true,terms:[verb,focus],focus,mentions:(s:string)=>tried.test(s) || !!both && both.test(s)};
  }
  if (!received) return;
  const [,what,group]=received;
  if (unsuitable.test(group)) return;
  const sent=new RegExp("^(?:i|we) (?:got|received|had) (?:the|an?) "+what+" from "+(lead.includes("from our ") ? "our " : "(?:our|the) "));
  const title=group.split(" "),head=title.pop()!;
  const focus=title.join(" ");
  const collective=new RegExp("^(?:[a-z]+ )?"+focus+" (?:class|team|club|group|society|committee)$");
  return {kind:"trial" as const,result:false,terms:[what,focus],focus,mentions:(s:string)=>{
    if (!sent.test(s)) return false;
    const from=s.replace(sent,"").split(/[.!]/,1)[0];
    if (from===group) return true;
    // The group's own activity can qualify the sender. Require both
    // the literal name and an explicit possessive in the same account.
    return /^(?:class|team|club|group|society|committee)$/.test(head) &&
      collective.test(from) && s.includes(" their "+head+" ");
  }};
}

export type Trial=NonNullable<ReturnType<typeof trialQuestion>>;

// Compare a whole first-person account with both independent arguments.
// A distinctive phrase and a separate detail must recur in the reply.
// A topic, one quantity or the date of the exchange alone cannot link it.
const details=(s:string)=>s.split(/[ ,-]+/).filter(w=>/^[a-z]{4,}$/.test(w) &&
  !/^(?:could|would|should|will|they|their|with|from|about|into|when|what|were|been|this|that|then|there|tried|tested|still|same|people|some|someone|because|other|before|after|more|very|time|just|only|first|last|every|again|during|over|have|make|made|said|them|also)$/.test(w)).map(inflection);

// A correction can be worded as “we never tested ...” and fail the
// positive action match. Keep it in the ambiguity check only.
export function trialMention(request:Trial,text:string) {
  const line=normalizeVoice(text);
  if (request.mentions(line)) return true;
  return /\b(?:not|never|mistake|wrong|correction|actually|instead|misremembered|imagined|forget|retract|lied|made (?:it )?up)\b|n't\b/.test(line) &&
    line.includes(" "+request.focus);
}

export function trialArguments(request:Trial,passage:string) {
  if (!request.mentions(normalizeVoice(passage)) || sensitive.test(passage) || privateReport(normalizeVoice(passage))) return;
  const lines=[...directStatements(passage,true,true)];
  const text=lines.join(" ");
  if (!lines.length || lines.length>4 || text!==normalizeVoice(passage).replace(/[.!]/g,"") ||
      /\b(?:you|your|never|not|without|rather|instead|ignore|actually|pretend|suppose|dream|imagined|correct|correction|mistake|wrong|misremembered|retract|lied|made (?:it )?up|private|secret|forget|unrelated|if)\b|n't\b/.test(text)) return;
  const terms=new Set(details(text));
  const shared=(reason:string)=>new Set(details(reason).filter(w=>terms.has(w)));
  const adjacent=new Set<string>();
  for(const line of lines) {
    const parts=line.split(/[ ,-]+/).map(inflection);
    for(let i=1;i<parts.length;i++)
      if(terms.has(parts[i-1]) && terms.has(parts[i])) adjacent.add(parts[i-1]+" "+parts[i]);
  }
  const current=(topic:string,reason:string)=>{
    if (sensitive.test(topic) || privateReport(topic) || sensitive.test(reason) || privateReport(reason) ||
        shared(reason).size<3) return false;
    const parts=reason.split(/[ ,-]+/).map(inflection);
    return parts.some((w,i)=>i && adjacent.has(parts[i-1]+" "+w));
  };
  const previous=(reason:string,update:string)=>{
    const prior=shared(reason);
    const discussed=new Set([...prior,...shared(update)]);
    const focus=details(request.focus);
    return !sensitive.test(reason) && !privateReport(reason) && prior.size>=2 &&
      focus.length>0 && focus.every(w=>discussed.has(w)) &&
      lines.slice(1).every(line=>details(line).some(w=>discussed.has(w))) &&
      [...shared(update)].filter(w=>!prior.has(w)).length>=2;
  };
  return {current,previous};
}
