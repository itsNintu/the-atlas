import { directSentences, directStatements } from "./companion-cues.ts";
import { absentCompany, personalTears } from "./companion-comfort.ts";
import { familyName, lovedOne } from "./companion-continuity.ts";
import type { Encounter } from "./companion-evidence.ts";
import { achievement, practicalRequest, reversedOutcome } from "./companion-speech.ts";
import { spansDay, welcomeSignals, type CompanionState } from "./companion-state.ts";
import { unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";

// A win can suggest delight. The person may immediately decline
// congratulations, respond differently, or ask for help instead.
// These are limits on one reply. They supply no emotion or permission.
const request=/^(?:(?:please|now|just|so|but|let's|(?:can|could|would|will) (?:you|we)|i (?:need|want) you to|i'd like you to) ){0,3}/;
const restraint=[
  /^(?:no|skip|avoid|spare me|save|hold (?:off on|the)|(?:there's |there is )?no need for|i (?:can't handle|(?:don't|do not) (?:want|need))|i'd rather not have|(?:don't|do not) (?:say|offer)) (?:(?:a|the|your|any|big|extra|all|kind of|you) ){0,3}(?:fuss|cheer(?:ing|s)?|celebrat(?:ions?|ing)|congratulations|congrats|reaction|hype|big deal|fireworks|confetti|party|fanfare|applause|excitement|speeches|victory (?:dance|lap))(?: (?:needed|for (?:now|later|another day)|this time|right now|today|just yet|yet))?(?: please)?$/,
  /^(?:do not|don't|dont|not|no need to|you (?:don't|do not) (?:need|have) to|i'd rather (?:not|(?:we|you) didn't)|i prefer not to|i (?:don't|do not) want (?:you )?to|(?:i'm |i am )?not ready to|too (?:early|soon) to) (?:cheer(?: me on)?|celebrate(?: it| this| on my behalf)?|congratulate me|react|make (?:a |any )?(?:big )?(?:thing|deal|fuss)(?: (?:out of|of|over|about) (?:it|me|this))?|make (?:it|this) (?:into )?a (?:big )?thing|go (?:overboard|wild)|get (?:too )?excited(?: for me)?|hype (?:it|me) up)(?:$| (?:now|just yet|yet|please|today|too soon|this time)$)/,
  /^(?:(?:i(?:'d| would) (?:like|prefer) |i want )?(?:(?:(?:to )?keep|i'm keeping) (?:it|this(?: one)?|things|your (?:reply|reaction|response)) |be |an? )?(?:really |very |super )?(?:simple|low[- ]key|brief|short|quiet|understated|small)(?: (?:response|reaction|reply|nod|acknowledgment))?|a nod|(?:i'm|i am) not in a celebratory mood|(?:i (?:don't|do not) feel like|i(?:'m| am) not(?: up for)?) (?:celebrating|cheering)|acknowledge (?:it|this)|i (?:just )?need a moment)(?:$| (?:okay|please|right now|today|yet|this time|would do|is (?:plenty|fine))$)/,
];
// A personal request can follow a win even when the speaker opens
// with the agent's name. Keep cheers and gestures of delight separate.
const concrete=/^(?:(?:(?:give|tell|send|show) (?:me|us)|explain|compare|add|estimate|talk (?:me )?through) (?:the|my|our|these|those|this|that) \w+|send me (?:a|an)|what does (?:it|that|this) mean for|who (?:are|is) (?:my|our)|get back to|i need \d+|work out (?:expenses|costs|figures|hours))\b/;
const reaction=/\b(?:high[ -]five|(?:good|happy|exciting) news|cheer\w*|celebrat\w*|congrat\w*|victory (?:dance|lap)|fanfare|applause|hugs?)\b/;
const work=[
  /^(?:help me (?!celebrate\b|cheer\b|feel proud\b)|i need help (?:with|to)|plan (?:my|our|the) next|outline what to do|explain the next|give me (?:\w+ ){0,2}(?:steps?|ideas?|tips?|ways?|checklist)|should i|how (?:do|can|should) i|what should i|what(?:'s| is) next|what are (?:the|my|our) next steps|do i (?:have|need) to|tell me how|find a way to)\b/,
  /^(?:i (?:want|need) to )?(?:prepare|write|make|compose|work (?:on|out)|outline|draft) (?:me )?(?:a |an |the |my |our )?(?:[\w-]+ ){0,2}(?:checklist|list|plan|note|letter|e-?mail|reply|response|message|draft)\b/,
  /^(?:(?:go )?back to|switch to|figure out|(?:check|proofread|review|compute|find|run(?: through)?|split|plan|look at|list|work (?:through|out)) (?:my|the|our|this|whether|if)|write back)\b/,
  /^(?:(?:what|when|where)(?:'s| is) (?:the|my|our|an?|[\w-]+'s|\d+)|(?:what|which|when|where)(?: [\w-]+){0,2} (?:are|do|can|should|will)|what (?:about|now|time is)|how (?:much|many|long|far|often)|can i (?:afford|manage|(?:have|see) the)|is the)\b/,
];
const unsure=[
  /^(?:i(?:'m| am) (?:going to (?:say no|decline|turn it down)|turning it down|not (?:taking|accepting))|i(?: (?:still )?have|'ve got) (?:my )?(?:doubts|reservations)|i didn't want (?:it|this)|(?:that|this|it)(?:'s| is| was) (?:(?:actually )?bad news|not (?:a reason to celebrate|all good|exactly a win)))\b/,
  /^(?:(?:(?:it|that|this|the whole thing)(?:'s| is| feels)|things are|i(?:'m| am| feel)) )?(?:(?:still|just|really|a bit|a little|kind of|pretty) ){0,2}(?:complicated|messy|conflicted|torn|on the fence|ambivalent|unsure|not (?:so )?sure|numb|processing|overwhelmed)(?:$| (?:how|what|whether|if|about|i|that|for|right|yet|the news)\b)/,
  /^(?:i (?:can't tell|don't know) (?:how|whether|if)|there(?:'s| is) (?:a|one) (?:catch|problem|downside|complication)(?!-)|(?:it(?:'s| is) )?not (?:good news|a win)|i (?:still )?(?:need (?:a minute|time) to|feel nothing))\b/,
  /^i(?:'m| am) (?:actually |really |still )?not (?:that |even |very |exactly )?(?:glad|happy|excited|thrilled|pleased|proud|sure how to feel)\b/,
  /^i (?:(?:don't|do not) (?:even |really )?(?:(?:want|like) (?:it|this|the job)|feel (?:glad|happy|excited)|know (?:how|whether|what) to feel)|never wanted (?:it|this))\b/,
  /^(?:i wish .{1,42} (?:could|were here to) (?:see|share) (?:this|it)|i (?:was hoping for (?:something else|a different)|hate how|(?:can't|cannot) celebrate)|i (?:still )?feel (?:very )?(?:unsure|uncertain|conflicted|torn)|(?:it|this) (?:(?:doesn't|does not) feel like (?:a win|good news)|(?:is|was) not good news|feels like a loss)|(?:don't|do not) assume i(?:'m| am) happy)\b/,
];
// A limited reply can name the requested result instead of the verb.
// Read the scope of "just" or "only" before stripping polite requests.
function limited(s:string) {
  if (/\b(?:cheer\w*|celebrat\w*|congrat\w*|high five|fuss|reaction|quiet|simple|brief|nod|acknowledgment)\b/.test(s) ||
      /\b(?:the|my|our|an?) .+ (?:i|you|we|they|it|that|who|which|ago|after|before)\b/.test(s)) return false;
  return /^(?:please |i )?(?:only|just) (?:need |want |give me )?(?:the|my|our|an?) (?:[\w-]+ ){0,4}[\w-]+$/.test(s) ||
    /^(?:[\w-]+ ){1,5}only$|^(?:the|my|our|an?) (?:[\w-]+ ){0,4}[\w-]+ please$/.test(s);
}
const silent={posture:"task",tone:""};
const exact=/^(?:no (?:reply|response)|(?:only )?(?:say|reply|answer|respond) (?:with )?(?:just |only )?(?:okay|ok|yes|no|…|nothing else|a number|a (?:single )?word)|no (?:extra )?commentary|only yes or no|nothing (?:else|more)|skip (?:the )?small talk)$/;
const arithmetic=/^(?:what(?:'s| is) )?\d+ *(?:[-+*×x÷/]|times|plus|minus) *\d+/;
function practical(s:string) {
  return !/^sort of\b/.test(s) && (practicalRequest(s) || work.some(rule=>rule.test(s)) ||
    concrete.test(s) && !reaction.test(s));
}
// A birthday that would have happened can matter alongside good news.
// Require a separate first-person ache and a complete age or birthday,
// without deciding what happened to the person or animal they mention.
const close="(?:"+familyName+"|(?:my|our) (?:"+lovedOne+"|(?:old )?(?:horse|rabbit)))";
const unit="(?:one|two|three|four|five|six|seven|eight|nine)";
const age="(?:[1-9]\\d?|1[012]\\d|"+unit+"|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|"+
  "(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ]"+unit+")?)";
const birthday=new RegExp("^(?:(?:(?:it|today)(?:'s| is) the day |today )?"+close+" would(?:'ve| have) (?:turned|been) "+age+
  "(?: years? old)?|(?:it|today) would(?:'ve| have) been "+close+"'s birthday)(?: today| yesterday| tomorrow)?$");
const ache=/^(?:(?:and|but|yet) )?(?:i (?:still |also |really )?ache|my heart (?:still |also |really )?aches)$/;
export function receiveNews(query:string,requestsOnly=false) {
  if (query.length>600) return;
  const sentences=[...directSentences(query,false,false,false,undefined,"reply")];
  const lines=sentences.map(s=>s.line);
  const clauses=lines.flatMap(line=>line.replace(/, please$/," please").split(/[,–—]\s*| (?:but|and|yet) /)).map(s=>s.trim());
  const parts=clauses.map(s=>s.replace(request,"").replace(/ please$/,""));
  // A writing request can itself delimit a script. The words following
  // such a request must stay out of the interpretation of the news.
  const script=unquotedSpeech(query).split(/[.!?;\n]+/).map(s=>s.trim()).filter(Boolean);
  const last=script.at(-1)?.replace(request,"");
  if (clauses.some(limited) || parts.some(s=>exact.test(s) || arithmetic.test(s)) ||
      last && script.length>1 && exact.test(last)) return silent;
  if (parts.some(practical) || last && script.length>1 && practical(last))
    return {posture:"advise",tone:"Help with the specific thing they asked for. Follow their lead on whether to acknowledge the news."};
  if (requestsOnly) return;
  if (lines.some(reversedOutcome))
    return {posture:"listen",tone:"Acknowledge what changed and how they describe it. Leave out congratulations."};
  const birthdayAche=clauses.some(s=>ache.test(s)) && clauses.some(s=>birthday.test(s)) &&
    !sentences.some(s=>s.question || /\b(?:if|unless|imagine|suppose|said|wrote|joking|kidding|scene|novel|script)\b/.test(s.line));
  if (parts.some(s=>restraint.some(rule=>rule.test(s))))
    return {posture:"listen",tone:birthdayAche
      ? "Briefly acknowledge the good news alongside the birthday and the ache, using their words. No cheering, advice or questions."
      : "Keep the acknowledgment brief and understated. Leave out congratulations and questions."};
  if (parts.some(s=>/^(?:(?:quietly celebrate|celebrate quietly|congratulate me quietly)(?: with me)?|(?:have )?a quiet (?:celebration|cheer|congratulations))$/.test(s)))
    return {posture:"celebrate",tone:"Share the pleasure of this moment quietly and briefly. Leave out any fanfare."};
  if (/^(?:help me )?(?:celebrate|congratulate me|cheer for me)\b/.test(parts.at(-1)??"")) return;
  // A speaker may hedge or question a win without naming a feeling.
  if (parts.some(s=>/^(?:(?:sort|kind) of|i (?:guess|think)|maybe|or did (?:i|we)|(?:that|it) was a joke)$/.test(s)) ||
      lines.length>1 && /\?\s*$/.test(query) && /^[\p{L}'-]+$/u.test(lines.at(-1)!)) return silent;
  // An achievement and a private reaction can coexist. Neither requires
  // naming joy or sadness for them. Explicit requests above still lead.
  if (birthdayAche)
    return {posture:"mixed",tone:"Acknowledge the news alongside the birthday and the ache they describe. Leave what it means to them open."};
  if (personalTears(sentences))
    return {posture:"mixed",tone:"Acknowledge the news and what they said about crying. Use their words. Leave the feeling and its cause open."};
  if (absentCompany(sentences,true))
    return {posture:"mixed",tone:"Acknowledge the news alongside the detail about the person they mention. Leave what it means to them open."};
  if (parts.some(s=>unsure.some(rule=>rule.test(s))))
    return {posture:"listen",tone:"Stay with their reaction to the news. Leave room for what it means to them."};
  if (parts.some(s=>/^(?:(?:(?:it|that|this)(?:'s| is| feels) )?(?:a little |so |really |pretty )?bittersweet(?: for me)?|(?:(?:i have|i've got) )?mixed (?:feelings|emotions)(?: about (?:it|this|that))?|i don't know whether to laugh or cry)$/.test(s)))
    return {posture:"mixed",tone:"Let both sides of this moment stand. Leave the meaning to them."};
  if (script.length===1 && (/\?\s*$/.test(query) && /^(?:i|we)\b[^,–—]*$/.test(script[0]) ||
      /^(?:i (?:just )?got (?:a|the) job (?:application|description|posting|form|requirements)|i wish|what if|suppose|imagine|pretend|.{1,40} (?:asked if|thought i|would .+ if))\b/.test(script[0])))
    return silent;
}

// Match the person's energy on a simple, direct win. The manner can
// change with the relationship. The words of other stories stay private.
const ownWin=/^(?:i|we)(?:'ve| have)? (?:(?:just|finally|actually) ){0,2}(?:won (?:a|an|the|my|our) (?:[\p{L}-]+ ){0,3}(?:race|match|relay|game|contest|competition|tournament|final|cup)|made it|did it|got (?:in|promoted|accepted))$/u;
const ownFeeling=/^i(?:'m| am| feel) (?:(?:really|so|very|incredibly) ){0,2}(?:proud|thrilled|delighted|overjoyed|excited|happy)(?: that)? (.+)$/;
export function celebration(query:string,state:CompanionState,history:Encounter[],unresolved:boolean,allowPlay:(usual:boolean)=>boolean) {
  const {turn,relationship}=state;
  if (query.length>180 || !turn.direct || turn.intent!=="connect" ||
      !turn.cues.length || turn.cues.some(c=>c!=="joy" && c!=="pride")) return;
  const text=query.normalize("NFKC").toLowerCase().replace(/’/g,"'").trim().replace(/[!.]+$/,"");
  if (!/^(?:i|we)\b/u.test(text) || !/^[\p{L}\p{N}' -]+$/u.test(text) ||
      !achievement(text) && !ownWin.test(text) && !achievement(ownFeeling.exec(text)?.[1]??"") ||
      /\b(?:if|but|and|not|never|yet|without|though|except|you|she|he|they|wish|would|might|could|pretend|in (?:my|the|a) (?:play|dream|novel|script|story|game))\b|n't\b/.test(text) ||
      [...directStatements(query,true)].at(0)!==text) return;
  const welcome=welcomeSignals(history,state.as_of);
  if (unresolved || relationship.repair!=="settled" || welcome.gentle)
    return {manner:"gentle" as const,tone:"A small, warm acknowledgment of their good news. Let them set the pace."};
  if (state.emotions.love>.24 && relationship.trust>.55 && spansDay(history,e=>e.cues.includes("affection")))
    return {manner:"familiar" as const,tone:"Share their delight with familiar warmth. Leave all the credit with them."};
  if (turn.cues.includes("joy") && /!\s*$/.test(query)) {
    const usual=welcome.playful && relationship.familiarity>.35 && state.character.playfulness>.5;
    if (allowPlay(usual))
      return {manner:"playful" as const,tone:"Match their energy with a light, playful cheer drawn from one detail they gave, if any."};
    if (usual) return {manner:"gentle" as const,tone:"Congratulate them briefly and warmly, without teasing."};
  }
}
