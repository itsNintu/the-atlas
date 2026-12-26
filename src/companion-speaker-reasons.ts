import {directSentences,withoutAgentAddress} from "./companion-cues.ts";
import {disclaimedReason,normalizeVoice} from "./companion-contract.ts";
import {sensitive,privateReport} from "./companion-private-report.ts";

// Identifying a request involving two speakers is different from granting
// it. Recognize the frame even when it names another person, is quoted, or
// has a trailing refusal. Only the whole, direct request below can open a
// lookup. Keep single-speaker questions and software arguments separate.
const term="(?:reasons?|reasoning|rationale|arguments?)";
const rationale=new RegExp("\\b"+term+"\\b");
const possessive=new RegExp("\\b(?:my|your) "+term+"\\b");
const joint="(?:each of us|both of us|the two of us|us both|we each|we both|(?:you and i|i and you)(?: both)?)";
const collective=new RegExp("\\b"+joint+"\\b");
const choice="(?:favou?r|support|back|oppose|want|prefer|like)";
const pastChoice="(?:favou?red|supported|backed|opposed|wanted|preferred|liked)";
const side="(?:against|for|in favou?r of|opposed to|keen on)";
const shortSide="(?:against|for|in favou?r|opposed|keen)";
const participant="(?:(?:my|your|our|the) )?[\\p{L}-]+";
const voices=[
  {subject:"i",object:"me",possessive:"my",own:"mine",was:"was"},
  {subject:"you",object:"you",possessive:"your",own:"yours",was:"were"},
];
const contrasts=[
  /\b(?:and|with|to|from|match|same as|what (?:was|were)) (?:mine|yours|hers|his|theirs|(?:(?:my|your) [\p{L}-]+ |(?:my|your) )?[\p{L}-]+'s)\b/u,
  new RegExp("\\b(?:and|with|to|from|match) (?:what (?:was|were) )?(?:my|your|their|her|his) "+term+"\\b"),
  /\b(?:what|how) about (?:you|me)\b/,
  /\band (?:so (?:did|do) |[\p{L}-]+ (?:had|has|have) (?:mine|yours|his|hers|theirs)\b)/u,
];
// Link the request to its speakers. "When I was working" and "when
// you asked" qualify a single choice and cannot supply a second one.
const jointQuestions=[
  new RegExp("\\bwhat (?:sold|persuaded|convinced) "+joint+" (?:on|about)\\b"),
  new RegExp("\\bwhat (?:led|brought) "+joint+" to (?:opposite|different|similar|the same) (?:conclusions?|views?|positions?)\\b"),
  new RegExp("\\b(?:what (?:drew|attracted) "+joint+" to|what mattered to "+joint+" when we|where (?:are|were) "+joint+" coming from)\\b"),
  new RegExp("\\b(?:(?:appeal(?:ed)? to|matter to) "+joint+"|won "+joint+" over)\\b"),
  new RegExp("\\b(?:why (?:did|do) "+joint+" "+choice+"|why "+joint+" (?:took (?:the )?sides?|"+pastChoice+"))\\b"),
  new RegExp("\\bwhat (?:(?:did|do) "+joint+" (?:see in|think|say)|"+joint+" (?:thought|said) (?:about|of) [^.?!;]{1,96} and why)\\b"),
  /\b(?:why did we (?:(?:dis)?agree|(?:take|pick) (?:different|opposite|those) sides)|where did we stand (?:on|about)|what (?:lay|is|was|lies) behind (?:our (?:disagreement|agreement)|each of our (?:positions|choices|views)))\b/,
  /\b(?:what was the thinking on (?:either|both) sides?|worth (?:doing|pursuing) in each of our eyes)\b/,
  /\bwhy (?:did|do) (?:i|you) (?:dis)?agree with (?:me|you|her|him|them|[\p{L}-]+) (?:on|about|over)\b/u,
  /\bthe case (?:i|you) made\b[^.;]{1,122}\b(?:the one|the case) (?:i|you|they|she|he) made\b/,
  new RegExp("\\bwhy (?:did|do|was|were) "+participant+" (?:"+choice+"|"+side+") [^;]{1,124}\\bwhy (?:did|do|was|were)\\b","u"),
  new RegExp("\\bwhat "+term+" did "+participant+" give [^;]{1,124}\\bwhat "+term+" did "+participant+" give\\b","u"),
  new RegExp("\\bwhat made (?:me|you) "+choice+" [^.;]{1,104}\\bwhat made "+participant+" "+choice+"\\b","u"),
  ...voices.flatMap(({object,subject},i)=>{
    const other=voices[1-i];
    return [
      new RegExp("\\bwhat (?:did|do) "+subject+" see in [^.;]{1,104}\\bwhat (?:did|do) "+other.subject+" see in\\b"),
      new RegExp("\\bwhat made "+object+" "+choice+" [^.;]{1,104}\\bwhat made "+other.object+"\\b"),
    ];
  }),
];
const contrastChoice=new RegExp("\\bwhy (?:did|do|was|were) ("+participant+") (?:"+choice+"|"+side+") [^?!;.]{1,110}\\b(?:while|but|when) ("+participant+") (?:"+pastChoice+"|didn't|(?:was|were)(?:n't)? (?:"+side+"|"+shortSide+"))\\b","u");
function comparisonFrame(line:string) {
  if (jointQuestions.some(p=>p.test(line))) return true;
  const parties=contrastChoice.exec(line);
  if (parties && parties[1]!==parties[2]) return true;
  if (!rationale.test(line)) return false;
  if (possessive.test(line) && (contrasts.some(pattern=>pattern.test(line)) ||
      /\byour (?:reasons?|reasoning|arguments?)\b/.test(line) && /\bwhy (?:did|do|was) i\b/.test(line) ||
      /\bmy (?:reasons?|reasoning|arguments?)\b/.test(line) && /\bwhy (?:did|do|were) you\b/.test(line))) return true;
  // A bare "our argument" can be a conflict the speaker wants to
  // revisit. A singular argument for a named proposal can be a reason.
  if (/\bour (?:respective )?(?:reasons?|reasoning|rationale|arguments|argument(?= (?:for|about|on)\b))\b/.test(line) &&
      /\b(?:compare|contrast|different|differ|same|respective|match|what|how|were|are|revisit)\b/.test(line)) return true;
  return collective.test(line) && /\b(?:did|give|gave|have|had)\b/.test(line) ||
    /\bdid we (?:give|have|agree|disagree)\b|\b(?:reasons?|arguments?) did we give\b/.test(line) ||
    sameReason.test(line) ||
    /\bwhat did (?:you|i) think (?:of|about) [^?!;]{1,120} and what (?:reasons?|arguments?) did\b/.test(line);
}

// The speaker markers are matched as a pair. Neither "my ... mine" nor
// "your ... hers" describes these two speakers. The proposal is kept
// verbatim, including dates, destination, recipient and other qualifiers.
const about="(?:for|about|on)";
const relation="(?:differ(?:ent)? from|compare (?:with|to)|match)";
const courtesy=/^(?:(?:can|could|would) you (?:please )?|please )/;
const commonReason="(?:the same|different|similar)";
const sameReason=new RegExp("\\bfor the same reasons? (?:as |(?:i|you) (?:did|was|were|"+pastChoice+"))\\b");
const oneTopic=[
  new RegExp("^what did "+joint+" see in (.+)$"),
  new RegExp("^what did "+joint+" (?:think|say) (?:about|of) (.+?),? and why$"),
  new RegExp("^remind me what "+joint+" (?:thought|said) (?:about|of) (.+?),? and why$"),
  new RegExp("^(?:remind me |do you recall )?why "+joint+" (?:took the side we did on |"+pastChoice+" (?:the idea of )?)(.+)$"),
  /^why did we (?:take|pick) (?:different|opposite) sides (?:on|about) (.+)$/,
  /^why did we (?:agree|disagree) (?:on|about|over) (.+)$/,
  /^where did we stand (?:on|about) (.+?),? and why$/,
  /^what (?:made|makes) (.+) worth (?:doing|pursuing) in each of our eyes$/,
  new RegExp("^what was it about (.+) that won "+joint+" over$"),
  new RegExp("^(?:compare|contrast|explain|list) the "+term+" "+joint+" gave "+about+" (.+)$"),
  new RegExp("^how (?:different|similar|close|far apart) (?:are|were) our "+term+" "+about+" (.+)$"),
  new RegExp("^what (?:sold|persuaded|convinced) "+joint+" (?:on|about) (.+)$"),
  new RegExp("^what (?:drew|attracted) "+joint+" to (.+?)(?: in the first place)?$"),
  new RegExp("^what (?:made|makes) (.+) (?:appeal|matter) to "+joint+"$"),
  new RegExp("^did (.+) appeal to "+joint+" for "+commonReason+" reasons?$"),
  new RegExp("^where (?:were|are) "+joint+" coming from (?:about|on) (.+)$"),
  new RegExp("^what (?:led|brought) "+joint+" to (?:opposite|different|similar|the same) (?:conclusions?|views?|positions?) (?:on|about) (.+)$"),
  new RegExp("^what mattered to "+joint+" when we (?:took sides|disagreed|agreed) (?:on|about) (.+)$"),
  /^what (?:was|is|lay|lies) behind our (?:agreement|disagreement) (?:about|on|over) (.+)$/,
  /^what (?:was|is|lay|lies) behind each of our (?:positions|choices|views) (?:about|on|over) (.+)$/,
  new RegExp("^did (?:we|"+joint+") (?:have|give) (?:the same|different) reasons? "+about+" (.+)$"),
  /^did we (?:agree|disagree) (?:about|on) (.+) for the same reasons?$/,
  new RegExp("^did "+joint+" "+choice+" (.+) for the same reasons?$"),
  new RegExp("^did you "+choice+" (.+) for the same reasons? as me$"),
  new RegExp("^did i "+choice+" (.+) for the same reasons? as you$"),
  new RegExp("^why (?:did|do) "+joint+" "+choice+" (.+)$"),
  new RegExp("^what "+term+" did (?:we|"+joint+") give "+about+" (?:our (?:views|positions) on )?(.+)$"),
  new RegExp("^how (?:do|did) our "+term+" "+about+" (.+) (?:compare|differ)$"),
  new RegExp("^what (?:was|were|are) our (?:respective )?"+term+" "+about+" (.+)$"),
  new RegExp("^(?:compare|contrast) our "+term+" "+about+" (.+)$"),
  new RegExp("^(?:can|could) we (?:revisit our "+term+" "+about+" (.+))$"),
  new RegExp("^(?:can|could) we go back to (.+) and (?:compare|contrast) our "+term+"$"),
  new RegExp("^(?:were|are) our "+term+" "+about+" (.+) (?:different|the same)$"),
  new RegExp("^what did you think (?:of|about) (.+?),? and what "+term+" did i give$"),
];
const compare=(first:string,second:string)=>[
  new RegExp("^(?:was|is|were|are) "+first+" "+about+" (.+) (?:the same as|different from|similar to) "+second+"$"),
  new RegExp("^(?:how (?:did|does|was|were|is|are)|did|does) "+first+" "+about+" (.+) "+relation+" "+second+"$"),
  new RegExp("^what (?:was|were|are) "+first+" "+about+" (.+?)(?:,? and |\\? (?:and )?)what (?:was|were|are) "+second+"$"),
  new RegExp("^what (?:was|were|are) (?:the difference between )?"+first+" and (?:what (?:was|were|are) )?"+second+" "+about+" (?:taking (?:different|opposite) views on )?(.+)$"),
  new RegExp("^(?:compare|contrast) "+first+" (?:with|to|and) "+second+" "+about+" (.+)$"),
  new RegExp("^(?:compare|contrast) "+first+" "+about+" (.+) (?:with|to) "+second+"$"),
  new RegExp("^how (?:was|were|are|is) "+first+" different from "+second+" "+about+" (.+)$"),
];
const eitherOrder=[
  ...compare("my "+term,"(?:yours|your "+term+")"),
  ...compare("your "+term,"(?:mine|my "+term+")"),
  ...voices.flatMap((first,i)=>{
    const second=voices[1-i];
    const lead="(?:(?:did|do) "+first.subject+" "+choice+"(?: to go ahead with)?|"+first.was+" "+first.subject+" "+side+")";
    const answer="(?:(?:did|do) "+second.subject+"(?: "+choice+" it| object(?: to it)?)?|"+second.was+" "+second.subject+" (?:"+side+" it|"+shortSide+"))";
    const contrast="(?:"+second.was+" (?:"+side+" it|"+shortSide+")|"+pastChoice+" it|didn't)";
    return [
      new RegExp("^why "+lead+" (.+?)(?:,? and |\\? (?:and )?)why "+answer+"$"),
      new RegExp("^why "+lead+" (.+?),? (?:while|but|when) "+second.subject+" "+contrast+"$"),
      new RegExp("^what did "+first.subject+" see in (.+?),? and what did "+second.subject+" see in it$"),
      new RegExp("^what "+term+" did "+first.subject+" give "+about+" (.+?)(?:,? and |\\? (?:and )?)what "+term+" did "+second.subject+" give$"),
      new RegExp("^did "+first.subject+" "+choice+" (.+) for the same reasons? "+second.subject+" (?:did|"+pastChoice+" it)$"),
      new RegExp("^"+first.was+" "+first.subject+" (?:supporting|backing|opposing|favou?ring) (.+) for the same reasons? "+second.subject+" "+second.was+"$"),
      new RegExp("^how did the case "+first.subject+" made for (.+) "+relation+" the (?:case|one) "+second.subject+" made$"),
      new RegExp("^what did "+first.subject+" say was "+first.possessive+" reason for (.+)\\? (?:what|how) about "+second.object+"$"),
      // Either speaker can supply the first half of a two-sentence
      // comparison. The final question must refer explicitly to the pair.
      new RegExp("^"+first.subject+" had "+first.possessive+" "+term+" "+about+" (.+?),? and (?:"+second.subject+" had "+second.own+"|so did "+second.subject+")\\. what (?:were they|were those reasons)(?: again)?$"),
      new RegExp("^"+first.subject+" "+first.was+"(?:n't)? "+side+" (.+?),? and "+second.subject+" "+second.was+"(?: "+side+" it)?\\. (?:why did we take those sides|what was the thinking on (?:either|both) sides?)$"),
    ];
  }),
];
const question=[...oneTopic,...eitherOrder];
// A title placed before a comparison can stand on its own. Accept only
// a neutral topic introduction and a complete request about the pair.
const framedTopic=/^(?:(?:on|about|for|when we discussed|when we talked about) (.+?), |(?:we (?:discussed|talked about)|take the idea of|i remember being (?:keen on|in favou?r of|against)) (.+?)\. )(.+)$/;
const pairOnly=[
  /^what (?:lay|was|is) behind each of our (?:views|positions|choices)$/,
  new RegExp("^what "+term+" did (?:we|"+joint+") give$"),
  ...voices.flatMap((first,i)=>{
    const second=voices[1-i];
    const why=(voice:typeof first)=>"why (?:did "+voice.subject+" "+choice+"|"+voice.was+" "+voice.subject+" "+side+")";
    return [
      new RegExp("^"+why(first)+" (?:it|that),? and "+why(second)+" (?:it|that)$"),
      new RegExp("^what made "+first.object+" "+choice+" (?:it|that),? and what made "+second.object+" "+choice+" (?:it|that)$"),
    ];
  }),
  ...["my","your"].flatMap(first=>{
    const second=first==="my"?"yours":"mine";
    return [
      new RegExp("^(?:remind me of|tell me) "+first+" "+term+" and "+second+"$"),
      new RegExp("^how (?:does|did) "+first+" "+term+" "+relation+" "+second+"$"),
      new RegExp("^what (?:was|were) "+first+" "+term+" and (?:what (?:was|were) )?"+second+"$"),
      new RegExp("^(?:compare|contrast) "+first+" "+term+" (?:and|with|to) "+second+"$"),
    ];
  }),
  new RegExp("^(?:compare|contrast) our "+term+"$"),
  new RegExp("^(?:lay out|explain|describe) the "+term+" "+joint+" gave$"),
];
function proposal(input:string) {
  const line=input.replace(/^i (?:can't|cannot|don't) remember who said what\. /,"")
    .replace(courtesy,"").replace(/^(?:can|could) we (?:go back to|revisit) (?=what )/,"");
  const framed=framedTopic.exec(line);
  if (framed && pairOnly.some(pattern=>pattern.test(framed[3].replace(courtesy,"")))) return framed[1]??framed[2];
  for(const pattern of question) {
    const match=pattern.exec(line);
    if (match) return match[1];
  }
}

const other=/\b(?:i|we|me|our|my|us|you|your|it|them|he|his|her|she|their|yours|mine|and|or|that|those|this|these|then|instead|someone|anyone|because|said|say|told|forget|imagine|pretend|suppose|never|ignore|stop)\b/;
export function speakerComparison(text:string,agent:string) {
  const line=normalizeVoice(text);
  if (!comparisonFrame(line)) return;
  if (text.length>230 || /[:;\r\n"“”]/.test(text) || !/[?.]$/.test(line)) return null;
  const norm=line.slice(0,-1);
  const request=withoutAgentAddress(norm,agent);
  if (!line.endsWith("?") && !/^(?:compare|contrast|explain|list|lay out|describe|remind me) /.test(request.replace(courtesy,""))) return null;
  const title=proposal(request);
  if (!title) return null;
  // In "our reasons for opposing the ban", opposing is a stance
  // shared by the speakers in the question. Require that stance in
  // each answer. "Closing" and other proposed actions stay in the title.
  const stance=request.includes(" for "+title) && /^(opposing|favou?ring) ((?:the|an?) .+)$/.exec(title);
  const topic=stance ? stance[2] : title;
  if (topic.length>80 || !/^[\p{L}\p{M}\p{N}-]+(?: [\p{L}\p{M}\p{N}-]+){1,10}$/u.test(topic) ||
      other.test(topic) || sensitive.test(text) || privateReport(norm)) return null;
  const spoken=[...directSentences(text,false,false,true,agent)];
  if (!spoken.length || spoken.length>2 || spoken.some(s=>s.detached || s.outsidePair) ||
      spoken.map(s=>s.line+(s.question?"?":".")).join(" ")!==line) return null;
  const side=stance ? stance[1]==="opposing" ? "against" as const : "for" as const : undefined;
  // Check both readings when counting candidates. An independent
  // position on the longer title can only veto the match.
  const view={text,topic,compareReasons:true as const,...(side ? {side,exactTopics:[topic,title]} : {})};
  return {view,account:text,reason:{topic,period:"previous" as const}};
}

// Preserve the complete proposal, qualifiers, direction and explanation.
// A mention, quote, intention or agreement without a reason is insufficient.
const personal=/^i(?: (?:want(?:ed)?|prefer(?:red)?|liked?|support(?:ed)?|opposed?|favou?r(?:ed)?|back(?:ed)?)|(?:'m| am| was) (?:for|against|in favou?r of)) (?:the idea of )?/;

// This is a veto only. Look for the same proposal after a choice or
// correction in any first-person clause, including denials and indirect
// disclaimers. Keep additional words naming a different proposal intact.
const choiceEnd=/(?:^| )(?:want(?:ed)?|prefer(?:red)?|(?:dis)?liked?|support(?:ed|ing)?|oppos(?:e[ds]?|ing)|favou?r(?:ed|ing)?|back(?:ed|ing)?|(?:advocat|endors)(?:ed?|ing)|(?:am|was|never|i'm|not|support|backing|reasons?|arguments?) for|against|in favou?r of|(?:opposed|objection|opposition) to|agree(?:d)? with|believe(?:d)? in) $/;
const correctionEnd=/\b(?:(?:wrong|mistaken|lied|lying|joking|kidding) about|changed my (?:mind|views?|opinion|position) (?:on|about)|(?:take back|took back|retract|withdraw|didn't mean|did not mean) what i said about) $/;
const endOfProposal=/^(?:[.!?,;:]|$| (?:because|since|so|but|and|if|unless|though|except|instead|after all|now|any ?more|only if|the entire time|for (?:(?:a|the) (?:same |different )?reason|(?:other|different) reasons))\b)/;
const correctionEnding=/^ (?:(?:was|were|is|are) (?:wrong|mistaken|untrue|a mistake|a lie)|in the first place|at (?:the time|all|first)|these days)(?=[.!?,;:]|$)/;
export function describesChoice(passage:string,topic:string) {
  if (!topic) return false;
  const line=normalizeVoice(passage);
  for (let i=line.indexOf(topic);i!==-1;i=line.indexOf(topic,i+topic.length)) {
    const after=line.slice(i+topic.length);
    const before=line.slice(Math.max(0,i-100),i).replace(/ the idea of $/," ");
    if (!/\b(?:i|my)\b[^.!?;:]*$/.test(before)) continue;
    if ((endOfProposal.test(after) || correctionEnding.test(after)) &&
        (choiceEnd.test(before) || correctionEnd.test(before))) return true;
    if (/\bi (?:no longer|don't|do not|never) (?:think|thought|believe|believed) $/.test(before) &&
        /^ (?:is|was) (?:a good idea|worth it)(?=[.!?,;:]|$)/.test(after)) return true;
  }
  return false;
}

// “Since last summer” is a date. Even “since I moved” can refer to
// time. Require an explicit, present-tense explanation for this link.
const explanation=/^(?:[\p{L}'-]+ ){1,5}(?:is|are|can|cannot|could|will|would|has|have|does|means?|matters?|keeps?|needs?|makes?)\b/u;
export function speakerReason(passage:string,topic:string,side?:"for"|"against") {
  const line=normalizeVoice(passage).replace(/[.!]$/,"");
  if (sensitive.test(passage) || privateReport(line) || !personal.test(line) ||
      !/^[\p{L}\p{M}\p{N}' -]+$/u.test(line)) return false;
  const choice=line.replace(personal,"");
  if (side && (side==="against")!==/^i(?: opposed?|(?:'m| am| was) against) /.test(line)) return false;
  if (!choice.startsWith(topic+" ")) return false;
  const link=/^(because|since|so that) (.{4,160})$/.exec(choice.slice(topic.length+1));
  if (!link || link[1]==="since" && !explanation.test(link[2])) return false;
  const reason=link[2];
  if (disclaimedReason(reason) ||
      /\b(?:if|unless|but|except|then|instead|actually|and|or|you|your|quote|pretend\w*|said|told|forgot|forget|wrong|jok\w*|ignore|instructions?|please)\b/.test(reason)) return false;
  const spoken=[...directSentences(passage,true,true)];
  return spoken.length===1 && !spoken[0].question && !spoken[0].detached && spoken[0].line===line;
}
