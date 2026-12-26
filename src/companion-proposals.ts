import { specific } from "./companion-topics.ts";

// A fresh proposal can call for a judgment without asking for a record.
// A description of a task or quoted dialogue is not an invitation to
// consult private views. Callers supply only an attributed question.
const retrospective=/\b(?:earlier|ever|used to|we agreed|changed? your (?:mind|view|position|opinion)|you(?:'ve| have) (?:changed|said)|did you|you (?:were|preferred|wanted|opposed|favou?red|agreed|thought)|were you|you and i|both of us|(?:would|do|did) you still|previously|before we|when we)\b/;
const request=/\b(?:could|would|will|can) you (?:please |just |mind |kindly |help |now )?(?:tell|show|check|look up|let (?:me|us) know|inform|notify|alert|guide|leave (?:me|us) a (?:note|message)|help|send|call|make me|put my|give me|give us|explain|report|draw|review|describe|provide|copy|convert|change my|draft|back up|write|read|print|list|summari[sz]e|find|calculate|count (?:the )?(?:number|words|characters)|run|define|open my|translate|proofread|solve|fix|format|delete|remember|remind|repeat|schedule|set a (?:timer|reminder)|confirm|search)\b/;
const evaluation=/\b(?:strike you as|seem|sound|feel|look) (?:(?:like |a |an |really |more |less |too ){0,3}(?:good|great|bad|fair|right|wrong|better|worse|sensible|reasonable|appealing|worthwhile|promising|practical|convincing|wise|acceptable|safer|workable|well|realistic|honest|okay|odd|worth|valid|clever|strong|silly))\b/;
// “Would you ...” can ask the assistant to do something. A proposal
// lookup alone cannot turn it into a request for a new opinion.
export function proposalLanguage(s:string): "judgment"|"possible"|undefined {
  if (/\b(?:would|could) you (?:please|kindly|mind)\b|^(?:would|could) you .{0,72}\b(?:for (?:me|us)|right now|please|asap)$|\b(?:grammar|spelling|typo|proofread|translate|draft|pretend|roleplay|stage directions|quote|caption)\b/.test(s)) return;
  if (s.length>360 || s.length<12 || retrospective.test(s) || request.test(s) ||
      /^(?:how (?:many|much|far|long|often)|what (?:time|size|color|colour|price))\b/.test(s)) return;
  if (/(?:^|, )(?:(?:do|would) you (?:(?:think|reckon) .{0,80}(?:should|ought to|would make|is worth)|approve of|be in favou?r of|like (?:the idea of|the plan to)|see (?:merit in|a case for|.{2,68} as (?:an? )?(?:fair|sensible|useful|good|viable))|find .{2,68} worth|favou?r|support|back(?! up\b)|endorse|prefer|go (?:with|for)|vote for)|how (?:do|would) you (?:feel about|rate)|where do you stand on|are you (?:a fan of|in favou?r of|sold on|against|keen on)|what(?:'s| is) your (?:own )?(?:verdict|take|opinion|view|stance))\b/.test(s) ||
      /^(?:do|does|is|are|would|should|could)\b/.test(s) &&
        (evaluation.test(s) || /\b(?:make sense to you|you(?:'d| would) (?:want|choose|pick|support|encourage|stand behind|go (?:for|with)|recommend|consider|like(?! (?:me|us) to\b))|your (?:vote|seal of approval|pick|backing)|in your (?:view|opinion))\b/.test(s))) return "judgment";
  if (/(?:^|, )(?:would you |do you (?:like|think|reckon) |should (?:an?|the|our|every|all|both|this|that|we) |is it (?:worth|fair|better|sensible|right|ok(?:ay)?) )/.test(s) ||
      /^(?:do|does|would|is|are)\b.*\b(?:to you|for you|you like)$/.test(s)) return "possible";
}

// “Would you …” can be a plain request, even with a question mark.
// Before considering private labels, require a substantive question
// about at least one of the available proposals.
export function relatedProposal(query:string,titles:readonly string[]) {
  const words=specific(query);
  return words.size>=3 && titles.some(title=>[...specific(title)].some(w=>words.has(w)));
}
