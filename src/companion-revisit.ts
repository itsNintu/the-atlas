import {inflection} from "./recall-specificity.ts";
import {directSentences,namedReason,withoutAgentAddress} from "./companion-cues.ts";
import {normalizeSpeech} from "../plugins/atlas-memory/scripts/visibility.ts";

// Locate a question about this assistant's prior judgment before
// reading any of the speaker's accounts or the assistant's positions.
const judgment=/\b(?:views?|opinion|stance|position|judgment|judgement|verdict|argument|case|take|assessment|conclusion|stand|side|reasons?|reasoning|rationale|thinking|decision|reaction|preference|thoughts|vote|feeling|response|objections?|reservations?)\b/;
const decision=[
  "ma(?:ke|de) up your mind","think","land(?:ed)?","stand","stood","lean(?:ed|ing)?","argue",
  "approve","choose","oppose","support","agree with(?! (?:me|us)\\b)","favou?r","judge",
  "believe","back","decide","assess","feel","evaluate","conclude","weigh(?: up| in)?",
  "come (?:down|out)","make of","answer the question of","end up","see a problem with",
  "see the idea of","reckon","like","rate","regard","view","respond","react","consider",
  "want","prefer","a fan of","in favou?r of","for or against","sold on","against",
  "enthusiastic","keen on","on board with","a supporter of","get behind","go for",
].join("|");
const questionVerb=new RegExp("\\b(?:(?:did|had|were) you|you (?:had|were)) "+
  "(?:ever |first |actually |originally |already |previously |been |once )?(?:"+decision+")\\b");
const recalledVerb=/\byou (?:once |originally |previously )?(?:stood|thought|made up your mind|viewed|opposed|favou?red|supported|weighed in|landed|leaned|judged|felt|approved|believed|backed|concluded|decided|came down|liked|made of|saw|reacted|preferred|wanted|considered|went)\b/;
const past=/\b(?:did|had|were|was|earlier|previous|prior|once|originally|before|previously|remembered|again|last time|we (?:discussed|spoke|talked)|you (?:shared|took|thought|felt|made|gave|landed|explained|held|expressed)|remember|recall|revisit|remind|bring back|restate|recover|retrieve|recap|reconstruct|pair|your (?:old|original))\b/;
// Outside the proposition and the judgment itself, only question
// framing is expected. This prevents another actor, direction to
// perform a task or a separate subject from taking over the question.
const framing=new Set((
  "i i'd i'm after you your we prior what what's why how where which when on at in by for of over and " +
  "it that was is been have had did do were a an the this to me possible all both or one first " +
  "can could would please give show tell ask like want need get know hear only own " +
  "back as best from time again earlier old last past remembered very considered previous before " +
  "initial original originally previously ever whether there actual particular just now then end two final strong behind point come " +
  "about into up together through side way took taken went position stand should reason reasons " +
  "reasoning thinking decided case expressed take decision thought argument " +
  "remember recall remind recover add pair recap explain reconstruct forget reminder restate " +
  "bring state revisit put include repeat retrieve talk discussed spoke out set walk make justify heard looking").split(" "));
function plainRequest(text:string) {
  const prefix=text.trim().replace(/[,?]/g,"");
  return !prefix || prefix.split(" ").every(s=>framing.has(s));
}
const task=/\b(?:write|draft|script|sentence|example|role ?play|pretend|act as|perform|rehearse|imagine|translate|proofread|how many (?:words?|letters?)|rephrase|diagram|in character|repeat that|read it|say it|rewrite|quote|verbatim|spell|edit|review this|words you used|source|check whether|did i get|am i right|fact check|you said|i'm told|i heard|asked (?:me|you) to|tell (?:them|her|him)|if|suppose|unless|someone)\b/;
const request=/^(?:what|why|how|who|where|which|can|could|did|do|would|were|was|had|are|on|(?:back )?when|please|i (?:want|need|remember|told|only|just)|i'm|i'd|remind|tell|explain|give|take|include|recover|revisit|restate|recall|bring|state|retrieve|walk|recount|set out|you once|earlier|as best)\b/;
const join=/[?.] |,? (?:and|then|plus|alongside|next to|along with|together with|with(?= the (?:story|incident|account|memory)\b)) (?=(?:what|how|when|where|who|which|why|my|our|your|the (?:story|view|position|incident|account|reason|tale|thing|details|thinking|[a-z -]{1,40} i (?:told|mentioned|described))|i|tell|recall|remind|can|give|explain|bring back|add|we)\b)/gi;
const subject=/^(?:on|(?:back )?when (?:we (?:discussed|spoke about|talked about)|i brought up|it came to)) ([^,]+), (.+)$/;
const actor=/\b(?:my|me|i|us|we|you|your|it|this|them|that|our|mine|her|him|she|he|or|someone)\b/;
const around=/^(?:(?:how|what) )?(?:did|had|was|were) (?:the idea of )?(.{3,80}?) (?:appeal to you|make sense to you|(?:get|earn|win) your (?:vote|approval|support)|sit with you|win you over|(?:strike|sound|seem|look|feel)\b.*\byou\b.*|(?:something|an? \w+) you (?:thought|favou?red|supported|got behind|liked|backed)\b.*)$/;
// Strip only the question's closing words. A cost, time, restriction
// or beneficiary at the end belongs to the proposal.
const then=/(?:,? (?:and |with )?(?:why|back then|at the time|earlier|last time|in your own words|when we (?:first |last )?(?:spoke|talked|discussed it)|then|the reason|the grounds|as well|too|when i asked|and on what grounds|again|in the end)|,? or (?:against it|have reservations|skeptical)|[?,.]+)$/;
const judgmentEnd=/ (?:as a policy|made sense|(?:is|was|would be) (?:sensible|wise|worthwhile|a good (?:idea|move|use of space|policy)|the way to go|worth doing))$/;

function clean(phrase:string) {
  const topic=phrase.trim()
    .replace(/ (?:in our (?:earlier|previous|last) conversation|as a rule)$/,"").replace(then,"")
    .replace(judgmentEnd,"")
    .replace(/^the (?:idea|sound|proposal|suggestion|prospect|question) of /,"");
  if (topic.length>110 || topic.split(" ").length<2 || !/^[\p{L}\p{N}\p{M}' &+-]+$/u.test(topic) ||
      actor.test(topic.replace(/^(?:we (?:could|should|ought to) )|(?<=\S )\b(?:our|that|we)\b/g,"")) ||
      /^(?:it|that|the idea|those|this|a topic|something|a position|a stand|a number|in the queue) /.test(topic)) return;
  return topic;
}
const connector=/^(?: (?:did |had |have |were )?you)?(?: (?:was|express|hold|lay out|argue for|argue|take|reach|have|make|share|form(?:ed)?|shared|gave|made|took|taken|held|expressed|reached|argued|explained|and reasoning|from (?:last time|before)|for or against|the way you did|come to|one way or the other|either way|when we discussed|at the time|then|back then|earlier|before|last (?:time|week|month)|when it came to|in (?:our|the) (?:talk|conversation|discussion)|me))?(?: me)?(?: (?:for|on (?:regarding|the idea of)|on|of|over|about|regarding|with|by|to))? /;
const aboutThis=/^(?:(?:back )?when we [^,]{3,64}|remind me|as best you can recall|earlier|last time), (?=(?:what|how|where|which|were|did)\b)/;
const whenWe=/ when we (?:(?:first|last) )?(?:discussed|talked|spoke|went over|looked at|planned|sketched|tested|were|set up)\b[^?,]*$/;
function proposal(line:string) {
  if (!/\b(?:your|you)\b/.test(line) || /^why did you want /.test(line)) return;
  line=line.replace(whenWe,"");
  if (!subject.test(line)) line=line.replace(aboutThis,"");
  const object=around.exec(line);
  if (object) return clean(object[1]);
  const [front,topic,after]=subject.exec(line) ?? [];
  const question=front ? after : line;
  const action=questionVerb.exec(question) ?? recalledVerb.exec(question) ?? /^how (?:did|had) you see\b/.exec(question);
  const label=judgment.exec(question);
  const anchor=action ?? label;
  if (!anchor) return;
  const head=question.slice(0,anchor.index);
  const rest=question.slice(anchor.index+anchor[0].length);
  if (!plainRequest(head)) return;
  if (!action && !/\byour (?:\w+ ){0,3}$/.test(head) && !/^(?: did| had| have| were)? you\b/.test(rest) &&
      !/\b(?:did|had|were) you (?:ever )?(?:have|take|hold|taken|express|form) (?:[\w'-]+ ){0,2}$/.test(head)) return;
  if (topic) return plainRequest(rest) || /^ it (?:would|could) work(?: well)?$/.test(rest) ? clean(topic) : undefined;
  if (!rest.startsWith(" ")) return;
  return clean(rest.replace(connector,""));
}
const personal=/\b(?:i|we|me|my|our|us)\b/;
const own=/\b(?:what|how|where|when|who|the time|story|stories|thing|account|anecdote|incident|event|episode|experience|memory|recall|recount|remember|i (?:told|said|described|reported|mentioned)|can you|take me|bring back|tell me|walk me|remind me|recap)\b/;
// Only explain a second part as the reason for the judgment or
// as the separately identified personal question. A judgment quoted
// for another purpose or followed by a task is not permission.
const detail=/^(?:(?:and )?why|what|which|how|give me|explain|tell me (?:how|why)|take me)\b|\b(?:reason(?:s|ing)?|case|position|thinking|view|argument|persuaded|judgment|grounds|led you|based on)\b/;
const unasked=/\b(?:i'm not asking|not asking|no need to|ignore (?:this|it|that)|please don'?t|forget it|never ?mind|stop|disregard|i know what|i already know|i remember your)\b/;
export function revisit(text:string,agent:string) {
  if (text.length>480 || !/\b(?:you|your)\b/i.test(text) || /[:;"“”!\n\r]/.test(text)) return;
  const norm=normalizeSpeech(text).trim().replace(/\s+/g," ");
  if (!past.test(norm) || task.test(norm) || unasked.test(norm) || !request.test(withoutAgentAddress(norm,agent))) return;
  const spoken=[...directSentences(text,false,false,true,agent)];
  if (!spoken.length || spoken.length>3 || spoken.some(s=>s.detached) ||
      spoken.map(s=>s.line).join(" ")!==norm.replace(/[?.]+/g,"").trim()) return;
  const parts=text.replace(/[?.]+$/,"").split(join);
  if (parts.length>4) return;
  const lines=parts.map(s=>withoutAgentAddress(normalizeSpeech(s).trim(),agent));
  const views=lines.map(proposal);
  const i=views.findIndex(Boolean);
  if (i<0 || views.filter(Boolean).length>1) return;
  const topic=views[i]!;
  if (parts.length===1 && !/[?]$/.test(text) &&
      !/\b(?:remind|give|tell|want|need|bring|recover|retrieve|recap|explain|restate|include|recount|recall|revisit|i'd like)\b/.test(norm)) return;
  const reason=namedReason(parts[i],agent);
  if (reason===null) return;
  const stories=lines.flatMap((line,n)=>n!==i && personal.test(line) && (own.test(line) || /^(?:my|our) /.test(line)) &&
    !/\byou\b/.test(line.replace(/^(?:can|could|would) you /,"").replace(/\bi (?:gave|told|asked) you\b/,"")) && line.split(" ").length>=5 ? [parts[n]] : []);
  if (stories.length>1) return;
  const account=stories[0]?.trim();
  if (!account && !past.test(lines[i].replace(topic,""))) return;
  if (lines.some((line,n)=>n!==i && parts[n].trim()!==account && !detail.test(line))) return;
  const first=/\b(?:initial(?:ly)?|original(?:ly)?|first)\b/.test(lines[i].replace(topic,""));
  return {view:{text:parts[i],topic,recalled:true},account,reason:reason??{topic,period:first?"initial" as const:"previous" as const}};
}

// A paraphrase can reword an action. It cannot substitute a different
// condition for the same named action, or swap its two participants.
const fold=(s:string)=>(s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[])
  .filter(w=>!/^(?:a|an|the)$/.test(w)).map(inflection);
const role=/^(?:for|to|by|from|over|under|behind|into|on|before|after|at|about|away|and|than|or|in|with|of|off|as|once|out|up|down)$/;
const contains=(long:string,short:string)=>(" "+long+" ").includes(" "+short+" ");
const act=/^[a-z]{2,}ing /;
export function plausibleRewording(topic:string,title:string) {
  const asked=fold(topic);
  const candidate=fold(title);
  if (!asked.length || !candidate.length) return false;
  const a=asked.join(" "), b=candidate.join(" ");
  if (a===b) return true;
  if (contains(a,b) || contains(b,a)) return false;
  const substantive=(words:string[])=>words.filter(w=>!role.test(w));
  const left=substantive(asked), right=substantive(candidate);
  if (act.test(topic) && act.test(title)) {
    // Same phrase, different action or explicit detail.
    const sameObject=left.slice(1).every(w=>right.includes(w)) || right.slice(1).every(w=>left.includes(w));
    if (sameObject) return false;
    if (asked[0]===candidate[0]) return false;
  }
  const together=left.filter(w=>right.includes(w));
  if (together.length>=2 && together.length===right.length &&
      right.join(" ")!==together.join(" ")) return false;

  return true;
}
