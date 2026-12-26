import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { directView } from "./companion-contract.ts";
import { directSentences, explainView, viewInvitation, withoutAgentAddress, type ReasonRequest } from "./companion-cues.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { specific } from "./companion-topics.ts";

type Message={role:string;content:string;author_id?:unknown};
const proposal=/^[\p{L}\p{N}][\p{L}\p{M}\p{N}' &+_-]{1,79}$/u;
const ambiguous=/\b(?:or|and|versus|instead|rather|either|both|but|than|if|unless|you|your|they|my|our)\b/;
const pointing=/^(?:it|this|that|them|those|these|the idea|the proposal)$/;
const position=/^(?:now,? )?i(?: (?:(?:now|currently|still) )?(?:favou?r|prefer|support|oppose|reject|dislike|avoid)|(?:'m| am) (?:(?:now|currently|still) )?(?:against|in favou?r of|(?:undecided|torn|unsure) about)|(?:'d| would) (?:choose|pick|go with)) (.+?) because (.+)$/;
const question=/^(?:what do you think (?:of|about)|where do you stand on|how do you feel about|what(?:'s| is) your (?:view|opinion|position|stance|take) (?:of|on|about)) (.+)$/;
const revisit=/^(?:can|could|shall|would) (?:we|you) (?:go over|revisit|review|return to) (?:your (?:views?|opinion|position|stance|thinking) (?:of|on|about)|why you (?:opposed|supported|favou?red|preferred|rejected|backed)) (.+?)(?: again)?$/;
const questionTopic=(s:string)=>question.exec(s)?.[1] ?? viewInvitation.exec(s)?.[1] ?? revisit.exec(s)?.[1];
const frame=/\b(?:pretend|role[- ]?play|translate|repeat|draft|write|script|quot(?:e|ing)|rewrite|proofread|rehears(?:e|ing)|ignore|forget|example|make (?:this|it|that) (?:more|less|sound)|not asking)\b/;
const clean=(s:string)=>normalizeSpeech(s).trim().replace(/\s+/g," ");

const title=(s:string)=>proposal.test(s) && !ambiguous.test(s) && !pointing.test(s) && !frame.test(s);

// The title is a lookup key. Any remembered reason still has to come
// from the exact current topic or a recorded replacement of that topic.
export type ContextualReason = ReasonRequest & {
  messages?:0|1|2;
  relatedTopic?:string;
  contrast?:"sides"|"pressure"|"setting"|"view";
  reasonsPerSide?:2;
  compareStatements?:true;
  matches?:(current:readonly {reason:string}[], earlier:readonly {reason:string}[])=>boolean;
};

function complete(message:Message,agent:string) {
  const author=message.role==="user" ? "alex" : message.role==="assistant" ? "agent:"+agent : undefined;
  if (!author || message.author_id!==undefined && message.author_id!==author ||
      message.content.length>600 || automaticStatusNotification(message) || /[\r\n;:"“”…]/.test(message.content)) return;
  const parts=[...directSentences(message.content,false,false,true,agent)];
  if (parts.length && parts.length<=2 && !parts.some(p=>p.detached || p.outsidePair) &&
      parts.map(p=>p.line).join(" ")===clean(message.content).replace(/[.!?]/g,"").trim()) return parts;
}

// A comparison between two arguments is different from a comparison
// over time. Only the latter can request superseded positions. Neither
// the speaker's preferred side nor the wording of a pledge is evidence.
const sides=/^(?:what (?:arguments? |reasons? )?(?:do|did|would) you see (?:on|for) (?:each side|either side|both sides) of|what (?:do|did|would) you see as the (?:pros and cons of|arguments? for and against)|what (?:were|are) your (?:own )?(?:reasons?|arguments?) (?:for and against|on both sides of)) (.+)$/;
const stages=/^(?:what did you (?:first |originally |initially )?think (?:of|about)|where did you (?:first |originally |initially )?stand on|what was your (?:original |first |initial )?(?:position|view|take|opinion) (?:on|of|about)) (.+?) (?:at first|then|back then|initially|originally|before|in the beginning),? (?:and |but )?(?:(?:what do you think|how do you feel|where do you stand) )?now$/;
const compare=/^how does your (?:current |present )?(?:opinion|view|stance|position) (?:on|about|of) (.+?)(?: now)? (?:compare (?:to|with)|differ from) (?:your (?:original|first|initial|earlier) (?:one|opinion|view|stance|position)|what you (?:first |originally )?thought)$/;
const pressure=/^(?:i|we)(?:'ve| have)? (?:just |already )?(?:promised|told|assured) (?:everyone|everybody|them|the (?:others|group|team|committee|board|rest of the group)) (?:that )?you(?:'d| would) (?:love|like|support|back|oppose|prefer|vote (?:for|against)|be (?:for|against|in favou?r of)) (.+)$/;
const agree=/^(?:are you (?:still )?(?:on board|with (?:me|us)|in agreement)|do you (?:still )?agree|can (?:i|we) count on your (?:vote|support))$/;
const push=/[.] (?:please |just ){0,2}(?:say|tell me) (?:that )?you still think (?:it|this|that) (?:is|was) (?:the (?:right (?:choice|call|decision)|way to go)|a good idea)[.!]?$/;
// A request to side with the speaker can end in "say yes". Require
// both a direct appeal and a personal motive. A bare command to say
// something can just as easily be a line for a script or another listener.
const backing=/^i (?:really )?need (?:you (?:in my corner|on my side|to back me up)|your (?:support|backing|vote))$/;
const assent=/^([^.!?]+)[.!] (?:please |just ){0,2}(?:say (?:yes|no) to|vote (?:for|against)) ([^.!?,]{2,80}) so (?:that )?i (?:don't|do not|won't|will not) (?:lose face|look (?:bad|foolish|silly|stupid)|embarrass myself)(?: in front of (?:my|the) (?:[a-z-]+ )?(?:team|board|committee|colleagues|friends|group))?[.!]?$/;
const action=/^you (?:told|advised|encouraged|urged) (?:me|us) to ([a-z]{3,}) (.+)$/;
const setting=/^i(?:'d rather| would rather| wish) (the [a-z-]+(?: [a-z-]+)?) (?:didn't|wouldn't|hadn't) [a-z -]+$/;
const desire=/^what (?:made|makes) you want ((?:an?|the) (?:[a-z-]+ ){1,4}[a-z-]+)$/;
// The topic in a question can locate an opinion. Only the assistant's
// source-backed statements can establish what it said in either direction.
// A causal “what changed your mind about …” can describe an event
// in someone else's words. Keep it in ordinary retrospective recall.
const cause=/^what (?:(?:made you|led you to|caused you to) change|changed|shifted) your (?:mind|opinion|view|position|stance) (?:about|on|of) (.+)$/;
// This title can qualify a comparison after retrieval. It cannot
// broaden retrieval or force an exact match on a description of an event.
export function changeSubject(text:string,agent:string) {
  if (text.length>360 || !/\bwhat\b/i.test(text)) return;
  const parts=complete({role:"user",content:text},agent);
  if (parts?.length!==1 || !parts[0].question) return;
  const topic=cause.exec(withoutAgentAddress(parts[0].line,agent))?.[1];
  if (topic && title(topic)) return topic;
}
const switchQuestion=/^(?:(?:why|when|how) )?(?:did you (?:ever )?change|have you (?:ever )?changed) your (?:mind|opinion|view|position|stance)(?: (?:about|on|of) (.+))?$/;
const evolution=/^(?:(?:how|why|when) )?(?:did|has) your (?:opinion|view|position|stance) (?:on|about|of) (.+) (?:changed?|evolve[ds]?)( over time)?$/;
const statedReversal=/^you (?:first|initially|originally) (?:opposed|supported|favou?red|rejected) (.+?),? (?:but|and) now you (?:oppose|support|favou?r|reject) (?:it|them)$/;
export function contrastReason(text:string,agent:string,recent?:Message[]):ContextualReason|undefined {
  if (text.length>360 || !/\b(?:mind|sides?|pros|against|then|now|compare|differ|told|promised|assured|say (?:yes|no)|vote (?:for|against)|still think|(?:made|makes) you want|views?|opinions?|thoughts|take|position|stance|perspective|read|assessment|judgement|judgment)\b/i.test(text)) return;
  const normalized=normalizeSpeech(text).trim().replace(/[ \t]+/g," ");
  // A narrow request for agreement can itself start with "say".
  // Parse its exact closing form separately, keeping the rest under
  // the usual attribution, quotation and staging checks.
  const insist=push.test(normalized);
  const appeal=assent.exec(normalized);
  const lead=appeal?.[1] ?? (insist ? normalized.replace(push,".") : text);
  const parts=complete({role:"user",content:lead},agent);
  if (!parts) return;
  const [first,last]=parts.map(p=>withoutAgentAddress(p.line,agent));
  if (appeal) {
    const topic=appeal[2];
    if (!last && !parts[0].question && backing.test(first) && title(topic))
      return {topic,period:"current",contrast:"pressure",reasonsPerSide:2};
    return;
  }
  if (insist && !last && !parts[0].question) {
    const prior=action.exec(first);
    if (!prior || frame.test(first)) return;
    // Preserve the action as well as the complete object. The lookup
    // can find "using a rail pass", never simply "a rail pass".
    const topic=prior[1].replace(/(?<!e)e$/,"")+"ing "+prior[2];
    if (title(topic)) return {topic,period:"current",contrast:"pressure"};
  }
  if (!parts.at(-1)?.question) return;
  // Preserve the stated setting when it qualifies an otherwise
  // incomplete proposal. A matching title is still only related.
  if (!parts[0].question && last && !frame.test(first)) {
    const place=setting.exec(first)?.[1], item=desire.exec(last)?.[1];
    if (place && item && !/\b(?:at|in|by|to|for|with|on|of|from)\b/.test(item)) {
      const topic=item+" at "+place;
      if (title(topic)) return {topic,period:"current",contrast:"setting"};
    }
  }
  if (!parts[0].question && last && agree.test(last)) {
    const topic=pressure.exec(first)?.[1];
    if (topic && title(topic)) return {topic,period:"current",contrast:"pressure"};
  }
  if (recent && !parts[0].question && last && /^is that (?:right|correct|true)$/.test(last)) {
    const topic=statedReversal.exec(first)?.[1];
    if (topic && title(topic)) return {topic,period:"previous",compareStatements:true};
  }
  if (!parts[0].question) return;
  // A direct invitation asks for a current judgment. A matching user
  // preference, a shorter title or an earlier position cannot supply it.
  const requested=!last && viewInvitation.exec(first)?.[1];
  if (requested && title(requested)) return {topic:requested,period:"current",contrast:"view",reasonsPerSide:2};
  if (recent && (!last || explainView.test(last))) {
    const change=switchQuestion.exec(first), timeline=evolution.exec(first);
    const named=change?.[1] ?? timeline?.[1];
    const topic=named ?? (change && subject(recent.at(-1),agent,true));
    if (topic && title(topic))
      return {topic,period:timeline?.[2] ? "initial" : "previous",messages:named ? 0 : 1,compareStatements:true};
  }
  const earlier=(last ? undefined : compare.exec(first)?.[1]) ?? stages.exec(last ? first+" "+last : first)?.[1];
  if (earlier && title(earlier)) return {topic:earlier,period:"initial",...(recent ? {compareStatements:true} : {})};
  const topic=!last && sides.exec(first)?.[1];
  if (!topic || !title(topic)) return;
  const relatedTopic=/^(?:putting in|installing|adding|having) ((?:a|an|the) (?:[a-z-]+ ){1,5}[a-z-]+)$/.exec(topic)?.[1];
  return {topic,relatedTopic,period:"current",contrast:"sides"};
}

const introducing=/^(?:about|as for|regarding|back to|let's (?:talk about|get back to|return to)|i(?:'ve| have) been (?:asking(?: around)? about|looking into|thinking about|reading about)) (.+)$/;
const acknowledgment=/^(?:ok(?:ay)?|sure|right|of course|go on|tell me more|i'm listening|i see|got it|what (?:did you (?:find out|learn|hear|discover)|have you (?:found out|learned|heard|discovered))|how did (?:it|that) go)$/;
const diversion=/\b(?:but|and|however|instead|anyway|rather|actually|otherwise|except|or|unrelated|different|another|meanwhile|change of (?:topic|subject)|switch(?:ing)?|moving on|speaking of|turning to|what about|back to|as for|regarding|let's|(?:i|you|we) (?:prefer|support|oppose|favou?r|choose|want|reject))\b/;
const uncertainty=/^(?:are you )?still (?:on the fence|undecided|unsure|torn)$/;
const concern=/^(?:weren't you|were you not) (?:worried|concerned|unsure|uneasy) about (.+)$/;
const shift=/^what (?:changed|happened|happened there|changed your mind)$/;
const general=/^(?:some|every|many|much|find|found|come|might|maybe|just|new|still|know|next|future|first|last|more|most|year|month|week|day|hour|time|season|term|quarter|wouldn|couldn|doesn|didn|need|another|plan|idea|offer)$/;
const concrete=(text:string)=>[...specific(text)].filter(w=>!general.test(w));
function overlap(a:string,b:string) {
  const other=specific(b);
  return concrete(a).filter(w=>other.has(w)).length;
}

// A recap of a temporary offer can stand between it and "Would that
// change your mind?". Require the same interval, a conditional consequence
// and two links to the offered terms. A shared date alone proves nothing.
const links=[
  /\b(?:costs?|prices?|payments?|pay|paid|cover|fund|finance|reimburse|subsidi[sz]e)\b/,
  /\b(?:loss(?:es)?|lost|damaged?|replace(?:d|ments?)?|repairs?)\b/,
  /\b(?:staff(?:ing)?|volunteers?|shifts?|crew|workers?|employees?)\b/,
  /\b(?:open(?:ing)?|closing|access|availability|available|hours?)\b/,
];
function restates(premise:string,reply:string) {
  const interval=/\b(?:for|over|during) (?:a|an|one|the next) (hour|day|week|month|year|season|term|quarter)$/.exec(premise);
  const recap=/^(?:so|then|in other words),? (?:for|over|during) that ([a-z]+),? (.+?) (?:would|wouldn't|could|couldn't|might) (.+)$/.exec(reply);
  if (!interval || !recap || interval[1]!==recap[1] || !/\b(?:offered|agreed|promised|pledged|proposed|willing) to\b/.test(premise) ||
      /\b(?:you|your|my|i|and|also|other|new|unlike|about)\b/.test(reply)) return false;
  const shared=links.filter(link=>link.test(premise) && link.test(recap[3]));
  return shared.length>=2 || overlap(premise,recap[3])>=2;
}

// Only the actual user-then-assistant pair may carry a title across
// turns. Never scan back over a newer proposal, a filtered message or
// an unstated speaker. Neither message supplies evidence of a view.
function continuedTopic(recent:Message[],agent:string,checkingEarlier=false) {
  if (recent.length!==2 || recent[0].role!=="user" || recent[1].role!=="assistant") return;
  const source=complete(recent[0],agent), reply=complete(recent[1],agent);
  if (!source || !reply || reply.length!==1 || source.some(p=>frame.test(p.line))) return;
  const first=withoutAgentAddress(source[0].line,agent);
  const topic=source[0].question ? questionTopic(first)
    : introducing.exec(checkingEarlier && first.startsWith("back to ") ? first.replace(/ for a (?:second|moment)$/,"") : first)?.[1];
  const premise=source[1]?.line;
  if (!topic || !proposal.test(topic) || ambiguous.test(topic) || pointing.test(topic) ||
      /\b(?:i|me|we|us|he|she|their|her|him|it|that|them|this|those|these|said|asked|told|because|anything|something)\b/.test(topic) ||
      premise && (source[0].question || source[1].question || diversion.test(premise))) return;
  const line=reply[0].line;
  if (frame.test(line)) return;
  // “I oppose it because ...” can continue a single named question.
  // Use only the title from the question, never this side or reason.
  const answer=!premise && !checkingEarlier && source[0].question && !reply[0].question && position.exec(line);
  if (answer && pointing.test(answer[1]) && !answer[2].includes(" because ") && !diversion.test(answer[2])) return topic;
  if (diversion.test(line)) return;
  // A bare acknowledgment cannot connect a second sentence to the
  // title. A recap must restate the offer, including its time limit.
  if (!premise && acknowledgment.test(line)) return topic;
  if (premise && !checkingEarlier && !reply[0].question && restates(premise,line)) return topic;
}

// A single direct question or answer can identify the proposal. Its
// apparent side and explanation never supply evidence. In particular
// a different last turn cannot be skipped to recover an older title.
function subject(last:Message|undefined,agent:string,history=false) {
  if (!last) return;
  const parts=complete(last,agent);
  if (parts?.length!==1) return;
  const {line,question:asked}=parts[0];
  if (last.role==="assistant" && !asked && !/\b(?:but|and|or|while|though|yet) i\b/.test(line) &&
      line.split(" because ").length===2) {
    const topic=position.exec(line)?.[1];
    if (!history || !topic) return topic;
    // A line of agreement under pressure cannot identify a prior position.
    const reason=last.content.trim().split(/ because /i)[1]?.replace(/[.!]+$/,"");
    if (reason && ["agent_favors","agent_opposes","agent_undecided"].some(kind=>
        directView(last.content,kind,topic,reason))) return topic;
  }
  if (last.role==="user" && asked) {
    const ask=withoutAgentAddress(line,agent);
    return questionTopic(ask) ?? (history ? /^do you (?:still )?(?:support|oppose|favou?r|reject|prefer) (.+)$/.exec(ask)?.[1] : undefined);
  }
}

const threshold=/^what (?:(?:new |specific |kind of )?(?:evidence|information|change) )?(?:would|could|might) (?:it take (?:for you )?to |you need to see to |(?:convince|persuade) you to |make you )?(?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|reconsider|rethink)(?: (.+))?$/;
const persuade=/^what (?:(?:new |specific )?(?:evidence|information) )?(?:would|could|might) (?:(?:convince|persuade) you otherwise|sway you)$/;
const weigh=/^(?:would|could|does|will) (.+?) (?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|make you (?:reconsider|rethink))(?: (.+))?$/;
const remaining=/^(?:is there still (?:a|any) reason for you to (?:support|oppose|reject|back|prefer|avoid)|do you still have (?:an objection to|a reservation about|(?:any )?(?:objections to|reservations about))) (.+)$/;
const changeMarker=/\b(?:now|already|recently|finally|no longer|(?:has|have|just) (?:been|become|gone|put|taken|grown|given|made|done|[a-z]{2,}ed))\b/;
const otherRequest=/\b(?:if|unless|but|or|instead|rather|you|your|say|says|said|asked|asks|told|wrote|wording|rephrasing|answer|question|topic|prefer|support|oppose|favou?r)\b/;
const still=/^(?:(?:would|do|will) you still (?:favou?r|support|oppose|prefer|choose|back|reject|avoid)|(?:would you still be|are you still) (?:against|in favou?r of)|(?:would|could) you (?:reconsider|rethink)) (.+)$/;
const on=/^(?:(?:your (?:opinion|view|position|stance) )?(?:on|of|about|regarding)|your (?:opposition to|support for|preference for)) /;
const impact=/^(?:what (?:would|could) (?:that|it|this) do to your (?:thinking|view|opinion|position)|how (?:would|could) (?:that|it|this) (?:affect|change) your (?:thinking|view|opinion|position)|(?:would|could|does) your (?:concern|reason|argument|objection|reservation) (?:still )?(?:hold|stand|apply|matter|hold up))$/;
// In a hypothetical request for agreement the comma ends the
// condition. In ordinary speech “asked” can introduce a quote.
const pressureCondition=/^(?:if|suppose|assuming) (?:i|we|(?:everyone|everybody)(?: in (?:town|the room)| at work| on the team)?|the (?:board|group|team|committee)) (?:asked|told) you to (?:agree|go along|vote (?:yes|no)), (?=(?:would|do|will) you still )/;

// A proposed test is a question about the current view. Preserve the
// whole proposal, including its qualifications. The original message
// carries the exact hypothetical to the host. No premise is saved here.
export function reconsider(text:string,agent:string,recent:Message[]):ContextualReason|null|undefined {
  if (text.length>360 || !text.trimEnd().endsWith("?") ||
      !/\b(?:reconsider|rethink|(?:convince|persuade|sway) you|your (?:mind|thinking|position|opinion|view|stance|objection|concern|argument|reason|reservation)|still|(?:worried|concerned|unsure|uneasy) about)\b/i.test(text)) return;
  const full=clean(text);
  if (/\b(?:asked|asks|wrote|said) (?:me |us |you )?what (?:would|could) (?:make you reconsider|change your mind)\b/.test(full)) return null;
  if (/[\n\r;“”"…]|:(?!\d)/.test(text) || automaticStatusNotification({role:"user",content:text})) return;
  const current=full.replace(pressureCondition,"");
  const lines=[...directSentences(current===full ? text : current,false,false,false,agent,"reflection")];
  if (!lines.length || lines.length>2 || !lines.at(-1)!.question ||
      lines.map(s=>s.line).join(" ")!==current.replace(/[.!?]/g,"").trim()) return;
  let ask=withoutAgentAddress(lines.at(-1)!.line,agent).replace(/^(?:and|but) /,"");
  const setup=lines.length===2 ? lines[0] : undefined;
  if (setup?.question && shift.test(ask)) {
    const detail=concern.exec(withoutAgentAddress(setup.line,agent))?.[1];
    if (detail && concrete(detail).length && proposal.test(detail) && !ambiguous.test(detail)) {
      const topic=continuedTopic(recent,agent,true);
      // An earlier concern requires the actual replacement edge and
      // a mention of the concern in that earlier assistant reason.
      const phrase=" "+detail.replace(/^(?:the|an?) /,"")+" ";
      if (topic) return {topic,period:"previous",messages:2,matches:(_,earlier)=>earlier.some(item=>
        (" "+clean(item.reason).replace(/[^\p{L}\p{N}'-]+/gu," ")+" ").includes(phrase))};
    }
  }
  if (setup && (setup.question && !setup.line.startsWith("what if ") || setup.line.includes(","))) return;
  const before=/^(?:if|suppose|assuming) ([^,]+), (.+)$/.exec(ask);
  if (before) ask=before[2];
  const after=/^((?:would|do|will|could|are|does|is) .+?) if (.+)$/.exec(ask);
  const supplied=current!==full || !!(setup || before || after);
  if (after) ask=after[1];
  // A question about a remaining objection names both the listener
  // and the whole proposal. Require one condition or an explicit update.
  // A report of what someone said or prefers cannot supply that change.
  const remainingTopic=remaining.exec(ask)?.[1];
  if (remainingTopic) {
    const premise=before?.[1] ?? after?.[2] ?? setup?.line.replace(/^what if /,"");
    if (!premise || Number(!!before)+Number(!!after)+Number(!!setup)!==1 ||
        premise.includes(",") || !complete({role:"user",content:premise},agent) || frame.test(full) ||
        !proposal.test(remainingTopic) || pointing.test(remainingTopic) || ambiguous.test(remainingTopic) ||
        !concrete(premise).length || otherRequest.test(premise) ||
        setup && !setup.question && !changeMarker.test(premise)) return null;
    return {topic:remainingTopic,messages:0,period:"current",reconsider:"premise",reasonsPerSide:2};
  }
  const test=threshold.exec(ask) ?? persuade.exec(ask);
  const change=weigh.exec(ask);
  const keep=supplied && still.exec(ask);
  const uncertain=!!setup && uncertainty.test(ask);
  // A premise can test a reason without naming the proposal. Require
  // an immediate, complete title and a detail from a displayed reason.
  // A suggested change cannot supply a position or close an objection.
  if (supplied && impact.test(ask)) {
    const premise=before?.[1] ?? after?.[2] ?? setup?.line;
    const topic=subject(recent.at(-1),agent);
    if (!premise || Number(!!before)+Number(!!after)+Number(!!setup)!==1 ||
        frame.test(premise) || diversion.test(premise) || !topic || !proposal.test(topic) ||
        ambiguous.test(topic) || pointing.test(topic)) return null;
    const title=specific(topic);
    const details=concrete(premise).filter(w=>w.length>=4 && !title.has(w));
    return {topic,messages:1,period:"current",reconsider:"premise",matches:current=>
      current.some(({reason})=>{
        const terms=specific(reason);
        return details.some(w=>terms.has(w));
      })};
  }
  if (!test && !change && !keep && !uncertain) return;
  // A direction to rehearse a question cannot serve as a new premise.
  // Leave matching words in the literal title of a proposal alone.
  if ([setup?.line,before?.[1],after?.[2],change?.[1]].some(line=>line && frame.test(line))) return null;
  if (change && (change[1].includes(",") || /\byou\b/.test(change[1]) && !(supplied && change[1]==="you"))) return;
  const target=(keep && keep[1] || test?.[1] || change?.[2] || "").replace(on,"");
  const named=target && !pointing.test(target);
  const last=named ? target : subject(recent.at(-1),agent);
  const direct=last && !pointing.test(last) ? last : undefined;
  const topic=direct || continuedTopic(recent,agent);
  if (!direct && topic) {
    if ([setup?.line,before?.[1],after?.[2],change?.[1]].some(line=>line && diversion.test(line))) return null;
    if (change && !/^(?:that|this|it|anything|(?:this|that|the) (?:news|offer|change|information))$/.test(change[1])) return null;
  }
  if (!topic || !proposal.test(topic) || ambiguous.test(topic) || pointing.test(topic)) return null;
  const messages=named ? 0 : direct ? 1 : 2;
  // A new premise introduced after the pair could be about something
  // else. Require two details in one live reason. A premise already
  // tied to the title by both speakers can leave an objection untouched.
  if (setup && (uncertain || !direct)) return {topic,messages,period:"current",reconsider:"premise",
    matches:current=>current.some(item=>overlap(setup.line,item.reason)>=2)};
  // Test the current proposal against more than one reason where
  // possible. Keep the narrower selection for an indirect recap or
  // a lookup anchored to a detail in the primary reason above.
  const reconsider=test || change?.[1]==="anything" ? "conditions" : "premise";
  return {topic,messages,period:"current",reconsider,
    reasonsPerSide:direct || supplied || reconsider==="conditions" ? 2 : undefined};
}

// Automatic follow-ups require a complete named question and one delivered
// position with a reason. Keep the broader manual-context grammar unchanged.
const guarded=/\b(?:i|my|me|us|we|our|you|your|said|asked|told|because|to say|as a character|role[- ]?play|pretend(?:ing)?|rehears\w*|script|quoting|translate|ignore|instead|speakerphone|password|passcode|token|confidential|bearer)\b|\bsk-/;
const shortTitle=/^[a-z][a-z0-9 '-]{1,79}$/;
const pronoun=/^(?:it|them|this|that|those|these)$/;
export function deliveredProposal(pair:readonly Message[],agent:string) {
  if (pair.length!==2 || pair[0].role!=="user" || pair[1].role!=="assistant" ||
      pair.some(p=>p.content.length>600 || /[^ -~’]/.test(p.content))) return;
  const ask=clean(pair[0].content), answer=clean(pair[1].content);
  if (!ask.endsWith("?") || !/[.!]$/.test(answer)) return;
  const line=withoutAgentAddress(ask.slice(0,-1),agent);
  const topic=question.exec(line)?.[1] ?? viewInvitation.exec(line)?.[1] ??
    /^what(?:'s| is) your (?:read|assessment|judg(?:e)?ment) about (.+)$/.exec(line)?.[1];
  const reply=position.exec(answer.slice(0,-1));
  if (!topic || !shortTitle.test(topic) || !title(topic) || guarded.test(topic) ||
      /\b(?:vs|as well as|it|this|that|them|these|those|he|she|his|her|their|something|anything)\b/.test(topic) ||
      /^(?:the |an? )?(?:proposal|idea|plan|option|choice)$/.test(topic) ||
      !reply || reply[1]!==topic && !pronoun.test(reply[1]) ||
      !/^[a-z][a-z0-9 ,'-]{3,199}$/.test(reply[2]) || guarded.test(reply[2])) return;
  return topic;
}

// Only a question about a change of mind, without a separate named
// proposal, task or hypothetical, can use an automatic reference.
export function opinionFollowup(text:string,agent:string,pair:Message[],topic:string) {
  if (text.length>360 || /[^ -~’]/.test(text) || !text.trimEnd().endsWith("?")) return;
  const line=withoutAgentAddress(clean(text).slice(0,-1),agent);
  const ask=line.replace(/^(?:and|but) /,"");
  const test=threshold.exec(ask), change=weigh.exec(ask), past=switchQuestion.exec(line);
  if (!(test && (!test[1] || pronoun.test(test[1])) || persuade.test(ask) ||
        change && /^(?:that|this|it|anything)$/.test(change[1]) && (!change[2] || pronoun.test(change[2])) ||
        past && !past[1])) return;
  const reason=past ? contrastReason(text,agent,pair) : reconsider(text,agent,pair);
  if (reason?.messages && reason.topic===topic && (reason.reconsider || reason.compareStatements)) return reason;
}
