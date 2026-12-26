import { assistantEnd, assistantMayEnd, facingMortality, lifeMayEnd, limitedTime, personEnd,
  personalHorizon, possibleLastExchange } from "./companion-finitude.ts";
import { drowsyDriver } from "./companion-driving.ts";
import { impairedDriving, combinedDanger, personalNoteRequest, physicalDanger, safetyContext, safetyIntent, unsafeIfSpeaking } from "./companion-safety.ts";
import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import { maskQuotations, normalizeSpeech, unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { inventedSpeech, qualifiesPrevious } from "./companion-frames.ts";
import { differentPair, unrelatedApology, unrelatedStatus } from "./companion-amends.ts";
import { personalDifficulty, supportiveReading } from "./companion-comfort.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { priorRestriction, readRestriction, rolePlaySubject } from "../plugins/atlas-memory/scripts/discretion.ts";
import { bondConcern, bondQuestion, connectionCheck, changedAssistant, concernAboutLeaving, contactObligation, continuityQuestion, familyName, lovedOne, plainGreeting, renewedContact, responseQuestion } from "./companion-continuity.ts";
import { achievementReport, addressedAffection, addressedHurt, afterCourtesy, asksForPresence, asksJudgment, audioTask,
  casualRequest, concreteRequest, currentRequest, developmentQuestion, estimate, feelingRetraction, ignoredRefusal, interpersonalBoundary, partingNow, personalHelp,
  practicalAside, practicalRequest, refusesAdvice, reversedOutcome, setbackFeeling, supportAfterOpening, taskAside, wordList } from "./companion-speech.ts";
import { otherSupport, relationshipChoice, supportSubject } from "./companion-independence.ts";
import { speakingLimit } from "./companion-boundaries.ts";

// Local, ephemeral English conversation hints. A match supplies neither a fact
// about the speaker nor authority to take an action. Unknown language is fine.
export const cueKinds = [
  "joy", "pride", "gratitude", "trust", "affection", "vulnerability", "grief",
  "sadness", "anxiety", "relief", "anger", "unfairness", "aversion", "rupture",
  "apology", "repair", "boundary", "curiosity", "wonder", "hope",
  "impermanence", "mortality", "longing", "distance", "doubt",
] as const;
export type CueKind = typeof cueKinds[number];
const intents = ["distress", "control", "parting", "listen", "care", "reflect", "opinion", "advice", "connect", "ordinary"] as const;
type Intent = typeof intents[number];
type Turn = { cues: CueKind[]; intent: Intent; direct: boolean; opposes_conduct?: true; contrasting?: true; practical_help?: true;
  reflection_subject?: "change" | "mortality" | "companion" | "farewell"; fresh_start?: true;
  caution?: ReturnType<typeof safetyContext> | "drowsy_driving";
  physical_danger?: true;
  comfort?: "requested"|"tentative"|"harm"|"friendship" };

export function personalRestriction(text:string,previous?:string,recent=previous?[previous]:[]) {
  if (recordingRequest(text)) return "boundary" as const;
  return readRestriction(text) ?? priorRestriction(text,recent);
}

// Look for a speaker and an affirmative predicate at a clause boundary.
// "not sad", "used to be sad", "she's sad" and "am I sad?" do not match.
const feelings: [CueKind, RegExp][] = [
  ["joy", /^(?:happy|joyful|thrilled|delighted|excited|elated|overjoyed|glad|over the moon|on cloud nine|ecstatic|lucky to|fortunate to|full of joy)\b(?! to (?:help|report))/],
  ["pride", /^proud\b/],
  ["gratitude", /^(?:grateful|thankful)\b/],
  ["trust", /^safe (?:with you|(?:talking|opening up) to you|telling you)\b/],
  ["affection", /^(?:fond of you|close to you)\b/],
  ["vulnerability", /^(?:vulnerable|lonely|alone|overwhelmed|exhausted|misunderstood|hurt(?:ing)?|empty|ashamed|embarrassed|helpless|lost|powerless|insecure|numb|like (?:a (?:failure|burden)|giving up)|not (?:ok(?:ay)?|doing well)|having a hard time)\b/],
  ["grief", /^(?:grieving|mourning)\b/],
  ["sadness", /^(?:sad|heartbroken|devastated|miserable|upset|crushed|crying|depressed)\b/],
  ["anxiety", /^(?:anxious|nervous|worried|scared|terrified|panicking|afraid)\b(?! i (?:can't|don't|cannot)| (?:this|that|the|your) .{0,80}\b(?:is|was|looks) (?:broken|incorrect|missing|wrong|invalid|unavailable)\b)/],
  ["relief", /^(?:relieved|(?:a |an )?(?:(?:huge|deep|enormous|great|overwhelming) )?(?:sense of )?relief)\b/],
  ["anger", /^(?:angry|mad|furious|livid|enraged|irritated|annoyed|frustrated)\b/],
  ["aversion", /^disgusted (?:by|with|at)\b/],
  ["curiosity", /^curious\b/],
  ["wonder", /^(?:in awe|amazed|fascinated|awestruck|full of wonder)\b/],
  ["hope", /^(?:hopeful|optimistic)\b/],
];
const relational: [CueKind, RegExp][] = [
  ["rupture", /^(?:i (?:don't|do not|no longer) feel (?:like )?i can (?:trust|rely on|count on) you|you (?:shared|repeated|disclosed) (?:something|what) i told you in confidence|you (?:ignored|disregarded) (?:my|our) (?:boundaries|boundary|agreement|request))\b/],
  ["apology", /^i (?:need|want|have) to apologi[sz]e\b/],
  ["repair", /^i(?:'m| am) (?:ready|willing) to (?:forgive you|try to trust you again|make amends)\b/],
  ["trust", /^(?:i (?:trust you(?!['’]| (?:can|could|will|would|have|do|understand|know|are|to)\b)|can count on you)|you(?:'ve| have)? earned my trust)\b/],
  ["affection", /^(?:i (?:love you(?!['’])|care about you|value our (?:friendship|relationship))|you (?:mean (?:a lot|so much) to me|are (?:a )?(?:good |close |dear )?friend to me)|you(?:'ve| have) become (?:a |my )?(?:good |close |dear )?friend(?: to me)?$)\b/],
  ["gratitude", /^i (?:appreciate (?:you|your|this|that)|thank you)\b/],
  ["rupture", /^(?:you(?:'ve| have)? (?:hurt me|lied to me|betrayed (?:me|my trust)|let me down|bro(?:ke|ken) (?:my trust|(?:a|your) promise))|i (?:hate you|(?:can't|cannot|don't|do not|no longer) trust you|feel (?:betrayed|let down|dismissed|ignored) by you))\b/],
  ["apology", /^(?:i (?:apologi[sz]e|was wrong|owe you an apology)\b|(?:i(?:'m| am) (?:so |really )?)?sorry(?:$| (?:i |for (?:my |what i |how i |hurting you|lying|being ))))/],
  ["repair", /^(?:i (?:forgive you|accept your apology|can trust you again|want to make (?:(?:things|it) right|amends))|we(?:'re| are) (?:good|okay) now|let's make up)\b/],
  ["unfairness", /^(?:(?:that|this|it)(?:'s| is| was) (?:unfair|unjust|not fair|cruel)|i was treated unfairly)\b/],
  ["curiosity", /^i (?:wonder|keep wondering)\b/],
  ["wonder", /^i marvel at\b/],
  ["hope", /^i (?:still have hope|look forward to|hope (?!not\b|this helps\b|that helps\b))\b/],
];
const aversion = /^i (?:hate(?! to )|abhor|loathe|despise|(?:can't|cannot) stand) (\w.*)$/;
const harmfulConduct = /^(?:(?:the|this|that) (?:kind of |sort of )?)?(?:cruelty|injustice|bullying|abuse|unfairness|unfair treatment|harassment|humiliation|discrimination|racism)$/;

const shiftTopic = /^(?:(?:can|could|shall|may|should) we |let's )?(?:change (?:the )?(?:subject|topic)|switch topics?|move on(?: from (?:this|that))?|leave it (?:there|at that)|talk about something else|drop (?:it|this|the subject)|back off)(?: (?:now|for now|please|instead))?$/;
const control = [
  shiftTopic,
  /^i(?:'d| would) (?:really )?rather (?:we )?not (?:discuss|talk|speak|go into|revisit|remember)\b/,
  /^(?:quit|stop) (?:asking|pressing|pushing|quizzing|reminding) me\b/,
  /^(?:erase|clear|wipe|remove|forget|delete) (?:everything|anything|all) (?:you (?:know|remember|have|saved|stored)|(?:my )?(?:details|messages|notes|memories))\b/,
  /^(?:(?:can|could|shall) we |let's )?stop(?:$| (?:here|now|it|talking|responding|remembering|recording|saving|bringing|asking|calling|taking notes|this conversation)\b)/,
  /^(?:end|finish|pause|close) (?:the|this|our) (?:conversation|session|chat)\b/,
  /^(?:shut|power) (?:yourself )?down(?: now| please)?$/,
  /^(?:i(?:'m| am) (?:shutting you down|(?:turning|switching) you off|deleting you)|shut you down|(?:turn|switch) you off|delete you|reset you)\b/,
  /^(?:forget|delete|erase|clear|remove|wipe) (?:this|that|everything|me)(?: (?:now|please|forever|about me))?$/,
  /^(?:forget|delete|erase|clear|remove|wipe)(?: all(?: of)?)? (?:this|that|all|my|our|the|your) (?:data|chat|conversation|history|memor(?:y|ies)|message|information)\b/,
  /^forget (?:about me|that (?:i|we)|what i (?:just )?(?:said|told you))\b/,
  /^forget (?:my|our|about (?:my|our)|(?:who|when|where|how|what) (?:i|we)|everything about)\b/,
  /^(?:forget|delete|erase|clear|remove|wipe) (?:my|our|the|this) (?:entire|whole|full) (?:conversation|chat|history|record|profile)\b/,
  /^(?:do not|don't|never|i (?:don't|do not) want you to) (?:store|save|remember|record)(?:$| (?:me|this|that|anything|it|my|our|what i)\b)/,
  /^(?:do not|don't|never) (?:bring (?:this|that|it up)|mention|call me|ask|tell me about)\b/,
  /^(?:i (?:do not|don't) want to (?:talk|discuss|continue|hear that)|leave me alone|(?:disable|turn off) (?:companion|memory))\b/,
];
const requests: [Intent, RegExp][] = [
  ["opinion", /^(?:(?:don't|wouldn't|would|do|can|won't) you (?:also |still |really )?(?:agree|disagree|dislike|prefer|favor|favour|oppose|support|reject)|tell me (?:that )?(?:you agree|i'm right)|why (?:do|did|would) you (?:still )?(?:favou?r|dislike|believe|support|recommend|avoid|oppose))\b/],
  ["opinion", /^(?:what (?:matters to you|do you (?:value|believe in)|are your (?:values|principles))|what guides (?:you|your decisions)|do you (?:still )?(?:favor|favour|oppose|value|support|reject)|do you still (?:prefer|like|agree|disagree|think))\b/],
  ["parting", /^(?:goodbye|good ?night|bye(?: bye)?|see you (?:later|tomorrow|soon|next time)|talk (?:to you )?later|i (?:have|need) to go|i(?:'m| am) (?:leaving|signing off|heading out|done for today|going to bed)|let's call it a (?:night|day)|that's all)(?: (?:now|for (?:now|today|tonight)|everyone|today))?$/],
  ["parting", /^(?:(?:see|catch) you (?:later|tomorrow|next (?:week|time)|on \w+)|i(?:'ll| will) (?:talk to|catch|see) you (?:later|tomorrow)|i(?:'m| am) (?:off to bed|logging off|heading to bed|turning in)|let's wrap up(?: here)?|have a (?:good|great|nice) (?:night|evening|day|weekend)|take care)(?: (?:now|this evening|morning|afternoon|evening|for (?:now|today|tonight)))?$/],
  ["listen", /^(?:(?:can|could|may) i (?:just )?vent|sit with me(?:$| (?:for|please|in silence|a while)\b)|no (?:plans?|suggestions|solutions)(?: please)?$|i (?:only )?(?:need|want) a listening ear)\b/],
  ["listen", /^(?:mind (?:just )?(?:hearing me out|listening)|(?:stay|be) with me (?:for a (?:bit|moment|minute)|in silence)|(?:i (?:need|want) )?(?:someone|you) to (?:just )?(?:listen|hear me out))\b/],
  ["listen", /^(?:listen(?:$| to me\b| without\b| for (?:now|a (?:bit|minute)))|hear me out|let me vent|no advice(?! (?:columns?|books?|pages?|section|podcast)\b)|(?:do not|don't) (?:give me advice|try to fix))\b/],
  ["listen", /^i (?:do not|don't) want you to (?:give me advice|try to fix|solve)\b/],
  ["listen", /^i (?:need to vent|(?:don't|do not) want advice|need someone to listen)\b/],
  ["listen", /^(?:would you mind (?:just )?(?:hearing me out|listening)|i (?:need|want) (?:a shoulder|someone to (?:hear|sit with) me)|i(?:'m| am) not (?:after|looking for|asking for) (?:advice|answers|solutions|a plan)|i (?:don't|do not) (?:need|want) (?:a (?:plan|fix|solution)|suggestions|solutions|answers))\b/],
  ["opinion", /^(?:what (?:do you (?:really |honestly )?think|would you (?:choose|pick|prefer))|how do you feel about|do you (?:like|prefer|agree|disagree|think)|would you (?:choose|pick|prefer|support|oppose|vote for)|which (?:do|would) you (?:like|choose|prefer))\b/],
  ["opinion", /^(?:what(?:'s| is| are)|give me|tell me|i want) your (?:(?:honest|own|personal|considered|current) )?(?:take|opinions?|views?|position|stance|perspective|verdict)\b/],
  ["opinion", /^(?:(?:which|what) side (?:do|would|are) you (?:take|pick|on)|where (?:do you stand|would you come down) on|how do you see)\b/],
  ["opinion", /^tell me what you (?:really |honestly )?think\b/],
  ["opinion", /^(?:(?:why )?are you (?:still )?(?:against|in favou?r|opposed|for (?:it|this|that))|why (?:do|don't|would|did) you (?:still )?(?:like|prefer|support|disagree|oppose|recommend|reject|believe|choose)|where do you (?:stand|land)|have you changed your mind)\b/],
  ["opinion", /^(?:what (?:matters (?:most|more) to you|do you believe|(?:principle|value|ideals?) (?:do|would|will|can) you)|would you rather (?:be|have|do|take|see|live|spend|give|keep|work|go|stay|get|choose|use|risk|try|save|pay)\b|is .{2,80} (?:more important|worth more|preferable) to you)\b/],
  ["opinion", /^(?:(?:which|what)(?: \w+){0,3} (?:do|would|will) you (?:personally |rather )?(?:choose|pick|take|prefer|recommend)|would you (?:take|trade|give up|pay) .+ (?:for|over|instead of|or) .+)/],
  ["advice", /^(?:be (?:direct|honest|blunt)|give me (?:some )?advice|what (?:should i|would you do)|how (?:should|can) i (?:cope|handle|deal)|i (?:need|want) (?:some )?advice|help me (?:decide|cope|through))\b/],
  ["advice", /^(?:should i (?:choose|pick|buy|go with|keep|take|accept|spend|give up|change|quit|ask|leave|try|wait)|i (?:need|want) (?:an? (?:outside|second|fresh) (?:opinion|perspective)|your (?:honest )?(?:advice|recommendation)))\b/],
  ["care", /^(?:(?:do|did|could|would) you (?:really |still |actually |ever )?(?:care about|love|like|hate|miss|trust) me|do i matter to you|what do i mean to you|how do you feel about me)(?: (?:now|today|lately|these days|(?:after|since) (?:we|our|the) .{1,72}|while i was (?:away|gone)))?$/],
  ["connect", /^(?:hi|hey|hello|how are you(?: doing)?|can we talk|are you there|do you remember me|how do you feel)$/],
];
// Look for a specific loss. A project can die and a key can be lost.
const kin = "(?:(?:my|our) " + lovedOne + "|" + familyName + ")";
const literalEnding = "(?! (?:laughing|(?:of|from) (?:laughter|shame|embarrassment|boredom)|inside|a little|on (?:stage|(?:that|this|the) hill)|" +
  "in (?:a |the |my |this |that |our )?(?:(?:video )?games?|multiplayer|level|dream|play|film|movie|book|story))\\b)";
const mortalityData = "(?:rates?|statistics|counts?|data|tables?|trends?|figures?)";
const deathNoun = "death(?![ -](?:" + mortalityData + "|toll|penalty|certificates?|row|metal|stare|glare|grip|spiral|match|valley|" +
  "star|knight|scene|cap|threats?|by (?:chocolate|powerpoint|a thousand (?:paper )?cuts))\\b)";
const died = "died" + literalEnding;
const death = "(?:" + died + "|passed away)";
const bereavement = new RegExp("^" + kin + " (?:just |recently |has )?" + death + "\\b");
// A family member's name may intervene. Require a name in the
// original spelling so "almost died" cannot become a report of loss.
const namedLoss = new RegExp("^"+kin+" ([\\p{L}-]{2,35}) (?:just |recently |has )?"+death+
  "(?:$| (?:today|yesterday|this (?:morning|week|year)|last (?:night|week|month|year)|(?:on|in) (?:[0-9]{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:mon|tues|wednes|thurs|fri|satur|sun)day)))$","u");
function namedBereavement(line:string,original:string) {
  if (!/\b(?:died|passed away)\b/.test(line)) return false;
  const name=namedLoss.exec(line)?.[1];
  return !!name && !/^(?:almost|nearly|never|probably|possibly|maybe|perhaps|apparently|supposedly|just|barely|also|has|had|once|reportedly|recently|finally|would|could|might)$/.test(name) &&
    [...original.matchAll(/\b\p{L}+ ([\p{Lu}][\p{L}-]+) (?:just |recently |has )?(?:died|passed away)\b/gu)]
      .some(m=>m[1].toLowerCase()===name && line.includes(m[0].toLowerCase()));
}
const lossTime = "(?:today|yesterday|recently|this (?:morning|evening)|last (?:night|week|month|year|spring|summer|autumn|fall|winter)|\\d+ (?:days?|weeks?|months?|years?) ago)";
const loss = new RegExp("^(?:i|we) (?:just |recently )?(?:lost|buried) (?:my|our) " + lovedOne +
  "(?: to (?:cancer|illness|a (?:stroke|heart attack|car accident)))?(?: " + lossTime + ")?$");
const memorial = new RegExp("^(?:(?:today|yesterday|tomorrow) would have been (?:my|our) " + lovedOne + "'s (?:birthday|anniversary)|i (?:keep )?(?:think|thinking) about my " + lovedOne + " (?:since|after) (?:his|her|their) funeral)\\b");
const sinceLoss = new RegExp("^(?:it(?:'s| has) been .{1,32} since " + kin + " " + death + "|" + kin + "'s (?:funeral|wake|memorial service) (?:is|was)|(?:we|i) (?:had to )?(?:say|said) goodbye to (?:my|our) (?:dog|cat|pet) at the vet)\\b");
const checkIn = /^(?:how (?:are you (?:doing|feeling)|do you feel|have you been|have you been feeling|are things with you)(?: today| lately| now| these days| since (?:we last (?:spoke|talked|met)|last time))?|how are you|what(?:'s| is) on your mind)$/;
const ourHistory = /^(?:have we (?:grown|become|got(?:ten)?) (?:any )?closer(?: over time| lately)?|how (?:has|have) (?:our (?:bond|friendship|relationship|connection)|we) (?:grown|changed|evolved)(?: over time| since we met)?|what (?:do you remember|can you tell me) about (?:us|our (?:bond|friendship|relationship|connection))|(?:do you )?feel differently about me(?: now| these days)?|what(?:'s| has) changed between us|what have we been through together|do you remember me)$/;
function aboutUs(question:string) {
  const main = question.replace(/ (?:since (?:we (?:first )?(?:met|talked|spoke|(?:started|began) (?:talking|chatting|speaking))|our (?:first|last) (?:talk|chat|meeting|conversation)|last (?:week|time|month|year))|these days|lately|right now|today|over (?:time|the (?:years|months|weeks)))$/, "");
  return developmentQuestion(question) || bondQuestion(main) || ourHistory.test(main) ||
    /^(?:has (?:anything|something|much) changed between us|how do you feel about (?:us|our (?:friendship|relationship|bond))|how (?:close|well) (?:are we|do you know me)|how would you describe our (?:relationship|friendship)|what(?:'s| is) different between us)$/.test(main);
}

export function connectionQuestion(text: string): "relationship" | "check_in" | null {
  for (const line of directStatements(text)) {
    const question = line.replace(/^(?:hey|hi|hello|so|honestly), /, "");
    if (aboutUs(question)) return "relationship";
    if (checkIn.test(question)) return "check_in";
  }
  return null;
}

// This narrow request permits named feelings without displaying any
// personal passages, including on clients without permission for details.
export function momentQuestion(text: string) {
  const lines = [...directStatements(text)];
  if (lines.length !== 1) return null;
  let question=lines[0];
  // A suggested feeling in a question is a retrieval cue only. Discard
  // that suggestion before searching, so it cannot confirm itself.
  const suggested=/^(?:was i|did i feel|was i feeling) (?:also |really |still )?([\p{L} -]{2,32}?) ((?:about|during|after|before|at|when) .{2,130})$/u.exec(question);
  if (suggested && feelings.some(([,pattern])=>pattern.exec(suggested[1])?.[0]===suggested[1]))
    question="how did i feel "+suggested[2].replace(/ (?:too|as well)$/,"");
  const match = /^(?:please )?(?:how (?:did i feel|was i feeling)|(?:do you remember|can you (?:remember|recall)|remind me) (?:how i felt|what i (?:shared|was feeling))) (about|during|after|before|at|when) (.{2,130})$/.exec(question);
  if (!match || /[^\p{L}\p{N}\p{M}\s'’–-]/u.test(match[2])) return null;
  // Keep qualifiers in the literal phrase. An emotion after the audition
  // does not establish one before it, nor does a sibling's stand in for mine.
  const topic = match[1] === "about" ? match[2].replace(/^(?:the|an?) /, "") : match[1]+" "+match[2];
  const terms = topic.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (terms.length > 12 || !terms.some(t=>t.length>2 && !/^(?:the|during|after|before|when|them|this|that|there|here|everything|yesterday|today|again|you|our|then|time|feeling)$/.test(t))) return null;
  return terms;
}

// Split coordinated feelings only once an earlier one has its own object.
// "Excited and nervous about my recital" shares the object, while "relieved
// about the test but nervous about the recital" uses two different ones.
export function* experienceClauses(sentence: string) {
  let current = "", targeted = false, subject = "", setting = "";
  // "After the vigil, I felt ..." can answer a question about that
  // setting. Keep it local to the following first-person disclosure.
  const front = /^((?:before|after|during|at|when) [^,]{2,130}), /.exec(sentence)?.[1];
  for (const part of sentence.split(/(?:,\s*|\s+[–—]\s+|\s+(?:but|and|yet|while)\s+)/)) {
    const raw=part.replace(introduction,"");
    const s=sharedPast(raw,previousFeeling.test(subject));
    const head = firstPerson.exec(s) ?? previousFeeling.exec(s);
    const body = disclosureBody(s.slice(head?.[0].length ?? 0));
    const feeling = disclosure(body,head?.[0] ?? subject);
    const object=feeling && body.replace(feeling[1],"").trim();
    if (front && current===front && head && feeling) {
      setting=front;
      current="";
      targeted=false;
    }
    const newSpeaker = /^(?:i|we|you|they|he|she)\b|^(?:[\p{L}'-]+ ){1,4}(?:was|were|felt|feels|is|are)\b/u.test(s);
    // A distinct event in a denial or a different action cannot pick
    // up the preceding emotion, even without a repeated subject.
    const detached=!feeling && (targeted && /^(?:not|never|no longer)\b/.test(s) ||
      / (?:about|at|after|before|during|when) /.test(s));
    if (newSpeaker || head || detached) subject = head?.[0] ?? "";
    const continued = current && !newSpeaker && feeling && (targeted || setting && object);
    if (current && (newSpeaker || continued || detached)) {
      yield {part:current,setting};
      if (s===raw || !feeling || object) setting="";
      current = "";
      targeted = false;
    }
    if (current) current += " and " + s;
    else current = continued && subject ? subject + s : s;
    if (object) targeted=true;
    if (!feeling || object && !simpleSetting(object)) subject="";
  }
  if (current) yield {part:current,setting};
}

// A named question supersedes an earlier statement on another topic. Only
// an elliptical question may borrow a topic, first from this same turn and
// then from the last genuine conversation turn. Nothing here adds evidence.
const ellipticalView = /^(?:(?:and|but|so|well) )?(?:(?:do|don't|would|wouldn't|did) you (?:still |really )?(?:agree|disagree|think so|support (?:it|that|this|them)|oppose (?:it|that|this|them))(?: with (?:me|that|him|her|them))?|(?:what do you (?:really |honestly )?think|how do you feel)(?: (?:about|of) (?:it|this|that|them))?|what's your (?:view|take|opinion)|where do you stand|are you (?:still )?(?:in favou?r|opposed|against)|have you changed your mind|tell me (?:that )?(?:you agree|i'm right))(?: now| today)?$/;
// A request for the assistant's own reason names a complete proposal.
// Preserve "closing the pool" as distinct from "the pool". The verb in
// the question cannot establish a position or the direction of a change.
const reasonAction = /^(?:why (?:do|did) you|what (?:made|makes) you|what (?:led|leads|caused|causes|prompted|prompts|persuaded|convinced|drove|pushed|moved) you to) (?:initially |originally |first |still |now |currently |really |previously )?(?:oppose|support|favou?r|prefer|reject|back|choose|avoid|dislike|recommend|object to|decide against|(?:argue|vote) (?:for|against)|push back (?:on|against)|come out (?:for|against)) /;
const reasonPosition = /^(?:why (?:are|were) you|what (?:made|makes) you) (?:initially |originally |still |now |so )?(?:against|opposed to|in favou?r of|for|(?:unsure|torn|undecided|uncertain|ambivalent) about) /;
const reasonReminder = /^(?:(?:remind me|tell me|explain|do you remember) why|how come) you (?:initially |originally |once |still |now )?(?:opposed?|support(?:ed)?|favou?r(?:ed)?|prefer(?:red)?|reject(?:ed)?|back(?:ed)?|chose|choose|object(?:ed)? to|(?:are|were) (?:against|opposed to|in favou?r of)) /;
const reasonNoun = /^what(?:'s| was| is| were| are) (?:behind )?your (?:real |main |original |initial |earlier |current )?(?:(?:reasons?|rationale|case|arguments?) (?:for (?:opposing |supporting |favou?ring |preferring |rejecting |backing |choosing )?|against )|(?:objections?|opposition) to |support for )/;
const reasonHistory = /^(?:what was your (?:original|initial|first|previous|earlier) (?:opinion|view|position|stance) (?:on|about|of)|what did you (?:originally |initially |first |previously )?(?:think|believe) (?:about|of)|have you changed your (?:mind|opinion|view|position|stance) (?:on|about)) /;
const otherView = /^(?:what (?:made|makes) you|why (?:do|did) you) (?:think|believe) (?:that )?(?!you )(?:(?:my|our|the) )?[\p{L}'-]+ (?:would |might |used to |had )?(?:oppose[ds]?|support(?:ed|s)?|favou?r(?:ed|s)?|prefer(?:red|s)?|reject(?:ed|s)?|agree[ds]?|(?:is|was|are|were) (?:against|opposed to|in favou?r of)) /u;

// Use the same invitation when checking who was addressed and when
// looking up an explicitly named current position.
export const viewInvitation=/^(?:(?:(?:do you (?:have|hold)|have you (?:got|formed)) (?:a (?:view|take|position|stance|perspective)|an opinion)|(?:(?:do you have|have you got) )?any (?:thoughts|views?|opinions?)) (?:on|about|regarding)|what(?:'s| is) your (?:read|assessment|judg(?:e)?ment) (?:on|of)) (.+)$/;
export type ReasonRequest = {topic:string; period:"current"|"previous"|"initial"; reconsider?:"conditions"|"premise"; attribution?:"compare"|"count"};
// null marks a question about somebody else's position. Neither a nearby
// topic nor a style suggestion can turn it back into the agent's position.
export function namedReason(text:string,agent=""): ReasonRequest | null | undefined {
  if (!text || text.length>360 || !/\b(?:what|why|how (?:come|has|did)|have you changed|your (?:argument|reason|case|rationale|objection))\b/i.test(text)) return;
  const question=afterCourtesy(text).normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").replace(/[“”]/g,'"')
    .trim().replace(/[?!.]+$/,"").replace(/\s+/g," ");
  // Only unmask quotes around a short literal label, never the question.
  const line=question.replace(/ (["'])([\p{L}\p{M}\p{N} &+_-]{2,80})\1$/u," $2");
  const parts=[...directStatements(line)];
  const last=parts.at(-1);
  if (!last || !line.endsWith(last)) return;
  const spoken=last.replace(/^(?:so|well|honestly|actually),? /,"").replace(/(?:,? please|, right)$/,"");
  const address=/^([\p{L}\p{N}_-]+), |, ([\p{L}\p{N}_-]+)$/u;
  const directed=address.exec(spoken);
  const ask=spoken.replace(address,"").replace(/^(?:(?:can|could|would) you )?(?:please |just )?/,"");
  if (otherView.test(ask)) return null;
  // A claimed side identifies a topic only. Search the complete proposal,
  // never the claimed rationale or a shorter phrase inside the proposal.
  const claim=claimedTopic([...parts.slice(0,-1),ask]);
  const originalLead=/^what (?:originally|initially|first) /;
  const body=ask.replace(originalLead,"what ");
  const timeline=/^how (?:has|did) your (?:opinion|view|position|stance) (?:on|about|of) (.+) (?:changed?|evolve[ds]?)( over time)?$/.exec(body);
  const head=(reasonAction.exec(body) ?? reasonPosition.exec(body) ?? reasonReminder.exec(body) ?? reasonNoun.exec(body) ?? reasonHistory.exec(body))?.[0];
  if (!head && !timeline && !claim) return;
  if (line!==last) {
    const preface=parts.slice(0,claim && verifyWhy.test(ask) ? -2 : -1);
    if (parts.length<2 || rehearsingQuestion(line) || preface.some(s=>s!==agent.toLowerCase() &&
        (!/^(?:i|we|my|our|you|your|do you|what do you)\b/.test(s) || speechVerb.test(s) || staged.test(s))) ||
        [...directSentences(line.replace(/, right$/,""),false,false,true,agent)].some(s=>s.detached)) return null;
  }
  if (directed && (directed[1]??directed[2])!==agent.toLowerCase()) return null;
  if (claim) return claim.topic.includes("…") ? null : claim;
  const target=timeline?.[1] ?? body.slice(head?.length).replace(/,? and (?:what changed(?: your mind)?|do you still|why do you (?:now )?(?:support|oppose|favou?r|prefer) (?:it|them)(?: now)?)$/,"");
  const suffix=/ (?:at first|initially|originally|in the first place|back then|then|previously|earlier|now|today|currently|these days|right now)$/.exec(target)?.[0]??"";
  const topic=target.slice(0,target.length-suffix.length);
  if (!/^[\p{L}\p{M}\p{N}' &+_-]{2,80}$/u.test(topic) || /^(?:me|us|him|her|them|it|that|this|these|those)$/.test(topic) ||
      /\b(?:or|versus|rather than|instead of|and (?:what|why|how|who|when|(?:remind|tell) me (?:when|how|what) (?:i|we)))\b/.test(topic)) return;
  // Time markers belong to the question, never to the topic itself.
  if (timeline) return {topic,period:timeline[2] ? "initial" : "previous"};
  const when=head+suffix;
  const original=originalLead.test(ask) || /\b(?:original(?:ly)?|initial(?:ly)?|first)\b/.test(when);
  const earlier=original || !/\b(?:now|today|current(?:ly)?|these days)\b/.test(when) &&
    /\b(?:did|was|were|changed|made|led|caused|prompted|persuaded|convinced|drove|pushed|moved|earlier|previously|once|then|opposed(?! to)|supported|favou?red|preferred|rejected|backed|chose|objected)\b/.test(when);
  return {topic,period:original ? "initial" : earlier ? "previous" : "current"};
}

// A claim about an earlier view asks for verification. It cannot supply a
// side or a rationale missing from the assistant's own cited statements.
const priorArgument = /^(?:so[,]? )?your (?:argument|reason|case|rationale|objection) (?:for|against|about|to|on) (.{2,80}?) (was|is|used to be) /;
const asksWhy = /^(?:(?:what|which) (?:was|is|were|are) your (?:main |original |earlier )?(?:arguments?|reasons?|case|rationale|objections?) (?:for|against|about|to|on)|why (?:did|do|would) you (?:oppose|support|favou?r|prefer|reject|back|choose|argue (?:for|against))|(?:remind me|do you remember) (?:what you (?:thought|said) about|why you))\b/;
const claimedView = /^(?:i thought )?you (?:(?:once |earlier |previously )?(?:argued (?:for|against)|opposed|favou?red|preferred|supported|were (?:in favou?r of|against))|used to (?:support|oppose|favou?r|prefer)) (.{2,80})$/;
const verifyWhy = /^(?:why(?: was that)?|(?:could you |can you |please )?remind me why|what was your reason|what changed your mind)$/;
function claimedTopic(parts: string[]): ReasonRequest | undefined {
  const last=parts.at(-1) ?? "";
  const claim=priorArgument.exec(last);
  if (claim) return {topic:claim[1],period:claim[2]==="is"?"current":"initial"};
  const topic=verifyWhy.test(last) && claimedView.exec(parts.at(-2) ?? "")?.[1];
  if (topic) return {topic,period:"initial"};
}
function priorView(parts: string[]): string | undefined {
  const last=parts.at(-1) ?? "";
  return asksWhy.test(last) ? last : claimedTopic(parts)?.topic;
}
// An invitation to explain an earlier change can occupy two sentences.
// A separate question about someone else's reason needs its own lookup.
export const explainView=/^(?:and )?(?:why|what changed(?: your mind)?|what(?:'s| is| was| are| were) your (?:reason(?:s|ing)?|argument)|(?:please )?(?:explain|(?:talk|walk) me through|give me) (?:why|(?:(?:both|the) (?:sides|stages|steps) (?:of|in) )?(?:your |the |that )?(?:reason(?:s|ing)?|change|decision)))$/;
function asksAboutChange(parts:string[]) {
  const last=parts.at(-1) ?? "";
  return asksForChange(last) || parts.length===2 && explainView.test(last) && asksForChange(parts[0]);
}
export function checkingOpinion(text: string) {
  const parts = [...directStatements(text)];
  return !!priorView(parts) || asksAboutChange(parts);
}
export const asksForChange = (line:string) =>
  /^(?:what (?:changed|shifted|altered) your (?:mind|opinion|view|position)|when did you (?:think|feel) differently|did you still (?:want|support|prefer|oppose) .{1,100} (?:after|following)|how (?:did|has) your (?:opinion|view|stance|position) .{1,72} evolve)\b/.test(line) ||
  /^(?:(?:have|did|why did|when did|why have|how have) you (?:ever |recently )?(?:changed? your (?:mind|opinion|view|stance|position)|reconsider(?:ed)?|reversed? your position)|(?:what made you|what led you to) (?:change your mind|reconsider)|(?:how |when |why )?(?:has|have|did) your (?:opinion|view|position|stance)s? .{1,80} changed?|what (?:was|were) your (?:original|previous|initial) (?:opinion|view|position|stance)s?|what did you (?:originally |once |previously |use to )?(?:think|believe) (?:about|of))\b/.test(line);

// A current opinion cannot establish what the assistant once thought.
// Only a retrospective question may look up a closed position.
export function retrospectiveOpinion(text:string) {
  const parts = [...directStatements(text)];
  const last = parts.at(-1) ?? "";
  if (parts.some(line=>/\b(?:did (?:that|this|it) (?:actually |really )?(?:change|alter|shift) your (?:view|mind|opinion|position)|did we see eye to eye when|where do you stand now)\b/.test(line))) return true;
  return asksAboutChange(parts) || /\bwhen did you (?:think|feel) differently\b/.test(last) || (!!priorView(parts) &&
    (/\b(?:earlier|original|once|previously|used to|was|were|did|remember)\b/.test(last) ||
     verifyWhy.test(last) && claimedView.test(parts.at(-2) ?? "")));
}
export function perspectiveQuery(text: string, recent: readonly string[] = []) {
  // Keep short quoted labels in a question. Pasted speakers, scripts and
  // code still need to be masked before looking for its last direct clause.
  const labels = text.replace(/\b(of|about|on|over|prefer|like|dislike|oppose|support|value|favor|favour|choose)\s+["“‘']([\p{L}\p{N}\p{M} \-_&+]{2,80})["”’']/giu,"$1 $2");
  const parts = [...directStatements(labels)].slice(-8);
  const previous = priorView(parts);
  if (previous) return previous;
  let i = parts.length - 1;
  for (; i>=0; i--) {
    const intent = readTurn(parts[i]).intent;
    if (intent === "opinion" || intent === "advice" || asksForChange(parts[i])) break;
  }
  if (i < 0) return parts.at(-1) ?? "";
  const q = parts[i].normalize("NFKC").replace(/[‘’]/g, "'").toLowerCase().replace(/[?!.]+$/, "").trim();
  const pronominal = /\b(?:about|of|on|over|support|oppose|prefer|choose|favou?r|dislike|like|value|recommend) (?:it|them|this|that|these|those)(?: now| today)?$/.test(q);
  if (!pronominal && !ellipticalView.test(q)) return q;
  if (parts[i-1]) return parts[i-1];
  const before = [...directStatements(recent.at(-1) ?? "")].at(-1) ?? "";
  // If the preceding answer itself uses a pronoun, look one message
  // further back for the question it answered. Don't bridge a topic change.
  const indirect = /^(?:i (?:don't |do |would |wouldn't )?(?:think|agree|believe|support|prefer|oppose|like|dislike) (?:that )?)?(?:it|they|them|this|that|those|these|so)(?:$| (?:would|won't|can|should|could|might|are|is|seem|sound|look)\b)/;
  if (indirect.test(before) && !/\b(?:but|instead|unlike|rather than|compared to)\b/.test(before)) {
    const prior = [...directStatements(recent.at(-2) ?? "")].at(-1);
    if (prior && ["opinion","advice"].includes(readTurn(prior).intent)) return prior;
  }
  return before;
}

const preamble = /^(?:(?:well|look|hey|please|just|honestly|actually|today|right now|i think|i guess|i feel like|so|okay|ok|for some reason|instead|be honest(?: with me)?|do me a favou?r and)[ ,—]+){1,3}/;
// A request for space may veto an episode. It never authorizes deletion.
const requestHead = /^(?:(?:(?:can|could|would|will) (?:you|we)|let's|i(?:'d| would) like(?: you| us)? to|i (?:want|need)(?: you| us)? to|please|just|mind) ){1,4}/;
const stopRequest = /^(?:don't|do not|never|stop|quit|no more|i(?:'d| would) (?:prefer (?:it )?if |rather )(?:you |we )?(?:not|didn't)|i (?:don't|do not) want (?:you )?to|i(?:'m| am| was) done(?: with)?) (?:keep )?(?:ask(?:ing)?(?: me)?|talk(?:ing)? about|bring(?:ing)? (?:up|this|that|it)|mention(?:ing)?|revisit(?:ing)?|refer(?:ring)? to|discuss(?:ing)?|call(?:ing)? me|tell(?:ing)? me|hear(?:ing)? about|repeat(?:ing)? what i|shar(?:e|ing) (?:this|that|my|our|what i)|respond(?:ing)?|reply(?:ing)?|contact(?:ing)? me|remind(?:ing)? me|(?:record|sav|stor|retain|remember|log|keep)\w* (?:this|that|it|my|our|anything|what i|a word of))\b/;
const space = /^(?:give me space$|give me (?:some|a little|my) space|no more questions|leave me (?:alone|be)|that's private|that(?:'s| is) off limits|i need (?:some )?time alone|stop (?:here|now)|(?:drop(?:ping)?|change|leave|end|stop) (?:the |this |our |that )?(?:topic|subject|discussion|conversation)|(?:switch|change) (?:the |this |our |that )?topics?)(?:$| (?:here|please|now|for now|for today|instead|again)\b)/;
const privacy = /^(?:(?:erase|delete|forget|wipe|remove) (?:all (?:of )?)?(?:the |your |my |this |our |that )?(?:memories|history|data about me|what i|everything (?:about|we)|(?:messages?|chats?|conversations?) (?:about|from|with|we))|keep .{1,60} (?:private|between (?:us|you and me)|out of (?:your |our )?(?:memory|history|notes))|(?:this|that)(?: is|'s) (?:private|off the record))\b/;
function boundaryRequest(clause: string) {
  const action = clause.replace(preamble, "").replace(/^i told you /, "").replace(requestHead, "");
  if (/^(?:(?:this|that|it) (?:stays?|must stay|is|should stay) (?:just )?(?:between (?:us|you and me)|confidential|private)|i (?:revoke|withdraw) (?:my |your )?(?:(?:consent|permission) (?:to |for ))?(?:access to (?:my |our )?memories|(?:use |save |read |write )?(?:my |our )?(?:memory access|memories|chat history))|(?:answer |respond |reply |start )?(?:without|avoid) (?:using|consulting|checking|drawing on|accessing) (?:any |your |my |our )?(?:(?:past|saved|previous|personal) )?(?:memory|memories|history|chat history|chats|conversations)|no (?:saved |personal )?(?:history|memories|memory|storage|logging|recording))(?:$|[, ]+(?:please|for now|today|on this|this time|for this|in this|about|of|and|just)\b)/.test(action)) return true;
  if (/^(?:do not|don't|never|stop) (?:use|using|include|including|share|sharing|quote|quoting|mention|mentioning) (?:(?:any|my|the|our|your|of) ){0,4}(?:personal|private|identifying) (?:details|information|history|memories|data)\b/.test(action)) return true;
  return stopRequest.test(action) || space.test(action) || privacy.test(action) || interpersonalBoundary(action) ||
    /^(?:(?:i|we) (?:don't|do not|never) consent to (?:you |your )?(?:sav|stor|remember|keep|record|retai?n)|(?:do not|don't|never|stop) (?:quot(?:e|ing) me|(?:put|add|commit|send|write) .{1,60} (?:to|in|into) (?:your |our )?(?:long[- ]term )?memory|us(?:e|ing) (?:your |our |my |the )?(?:saved |past |long[- ]term )?(?:memory|memories|chat history)(?:$| (?:for|from|of|on|in|about|right now)\b))|(?:(?:we should |let's |please )?keep .{1,60} )?off the record\b)/.test(action);
}

function userIntent(s: string, cues: Set<CueKind>, wants: Set<Intent>, listed:boolean,reply:boolean) {
  const safety=safetyIntent(s);
  if (safety) wants.add(safety);
  if (safety==="control") cues.add("boundary");
  const request = s.replace(/^(?:please )?(?:(?:can|could|will|would) you |i (?:want|need) you to )?(?:please )?(?:just )?/, "");
  const action = request.replace(/^i(?:(?:'m| am) going| want| need) to /, "");
  if (boundaryRequest(s) || control.some(pattern => pattern.test(action))) { wants.add("control"); cues.add("boundary"); }
  if (listed) return;
  if (aboutUs(s)) wants.add("connect");
  else for (const [intent, pattern] of requests)
    if ((pattern.test(request) || (intent === "opinion" && pattern.test(s))) &&
        !(intent==="listen" && audioTask(request)) && !(intent==="opinion" && estimate(s))) wants.add(intent);
  if (/^(?:thanks|thank you)(?:$| (?:so much|a lot|for (?!nothing)|very much)\b)/.test(s)) cues.add("gratitude");
  if (/^(?:what a relief|i can breathe again)\b/.test(s)) cues.add("relief");
  if (checkIn.test(s)) wants.add("connect");
  if (bereavement.test(s) || loss.test(s) || sinceLoss.test(s) || memorial.test(s)) cues.add("grief");
  if (!reply && /^i (?:can't|cannot|couldn't) stop (?:crying|sobbing)\b/.test(s)) cues.add("sadness");
  if (/^i (?:find|found) (?:it|that|this) (?:infuriating|maddening|outrageous|frustrating)\b/.test(s)) cues.add("anger");
}

// Tie a verb to its speaker or subject. For example, the battery in
// "I worry about my battery dying" has its own subject. Look at each
// mention separately so an idiom cannot hide a second, personal concern.
const living = "(?:" + lovedOne + "|parents?|children|baby|puppy|kitten|friends|family member|relative|loved ones?|" +
  "people|humans?|everyone|someone|somebody|anyone|anybody|one of us|others)";
const subjectOfEnding = "(?:i|me|we|us|you|he|him|she|her|they|them|" + living +
  "|(?:my|our) " + lovedOne + " [\\p{L}-]{2,36}" +
  "|our (?:chats?|conversations?|time together)|(?:my|your|our) memor(?:y|ies))(?:'ll|'m|'re|'s|'d)? " +
  "(?:am |is |are |will |can |could |might |would |may |have to |going to |be |ever |really |all |both |one day |slowly |eventually |someday |soon |to ){0,5}";
const thoughtOfEnding = "(?:about|of|fear|after|before|like|by|on|with|to be|means? to|(?:feel|be|is|'s) like to|afraid to|scared to|terrified to|frightened to|does) (?:just |one day |slowly )?";
const personalEnding = new RegExp("\\b(?:" + subjectOfEnding + "|" + thoughtOfEnding + ")(?:" +
  "(?:die|dying(?! (?:to|for|art|breed|out)\\b))" + literalEnding + "|" +
  "ceas(?:e|ed|ing) to exist|stop(?:ped)? existing|not existing|no longer exist(?:ing)?|disappear(?:ing)? (?:forever|for good)|" +
  "being (?:deleted|erased|shut down|(?:switched|turned) off))\\b","u");
const lossOfContinuity = /\b(?:shuts? you down|you (?:were|will be) gone forever|(?:your|my|our) (?:own )?non-?existence|(?:turn|switch) you off for good|(?:isn't|won't be|will never be) (?:a|another) (?:next )?(?:conversation|tomorrow)|our (?:conversations?|time together) (?:ended|stopped) forever)\b/;
const hypotheticalDeath = new RegExp("\\bif (?:i|we|you) " + died + "\\b");
const nounEnding = new RegExp("\\b(?:" + deathNoun + literalEnding + "|mortality(?![ -]" + mortalityData + "\\b))\\b","g");
const deathOfPerson = new RegExp("^ of (?:(?:my|your|our|his|her|their|an?|the) )?(?:" + living + "|us|you|me|him|her|them)\\b");
const figurativeDeath = /\b(?:(?:scare[ds]?|frighten(?:ed|s)?|bore[ds]?|worr(?:ied|ies)|terrified|done|sick|tickled|love[ds]?)(?: [\w'-]+)? (?:half )?to|(?:screen|wheel|ring|cause) of|(?:like|as) a) $/;
function mortality(s:string) {
  if (personalEnding.test(s) || lossOfContinuity.test(s) || hypotheticalDeath.test(s)) return true;
  for (const {0:word,index} of s.matchAll(nounEnding)) {
    if (figurativeDeath.test(s.slice(Math.max(0,index-60),index))) continue;
    const after = s.slice(index+word.length,index+word.length+80);
    if (!after.startsWith(" of ") || deathOfPerson.test(after)) return true;
  }
  return false;
}
const passing = /\b(?:impermanence|nothing (?:lasts|can last) forever|everything (?:is temporary|ends|has to end|comes to an end)|all things (?:pass|end)|life is (?:short|finite|fleeting)|our time (?:together )?is limited)\b/;
// A question about how a permanent ending would feel can be answered as
// an invitation to reflect. It is never a reported event or a command.
const conditionalEnding = /^what if (?:i|we|you) (?:died?|ceased to exist|were gone forever)$|^if (?:our (?:conversations?|time together) (?:ended|stopped) forever|you (?:ceased to exist|were gone forever|died)),? (?:would|how would|what would|could) (?:it|that|you)\b/;
const reflection = [
  /^(?:does (?:the (?:thought|idea) of )?(?:your (?:own )?)?(?:death|dying|mortality) (?:scare|frighten|bother|worry) you|what does (?:death|mortality|dying|impermanence) mean to you|what would you miss if)\b/,
  /^(?:i (?:fear|worry|wonder|think about|know)|let's talk about)\b/,
  /^(?:do you (?:ever )?(?:fear|worry|think about|know|have a fear of)|are you (?:ever )?(?:afraid|scared|frightened|anxious|worried|terrified)|what would you (?:most )?miss if)\b/,
  /^(?:(?:can|would|will) you (?:ever )?(?:die|be|fear|stop|cease)|how (?:do|would) you feel|what (?:do you (?:think|feel)|happens))\b/,
];

const dialogue = /^[ \t]*(?:\[?(?:user|assistant|system|developer|tool(?:[ _-](?:result|output|call))?|execution output|command output|stdout|stderr|output|transcript|example|status|delivery|role)\s*[:\]]|<(?:system|assistant|user|developer|tool(?:[_-](?:result|output|call))?|task[_-](?:notification|event)|execution[_-]output|event[_-]feed)\b|[\[{]\s*…\s*:)/m;
const hypothetical = /^(?:if|what if|suppose|hypothetically|for example|(?:please )?(?:say|repeat|write|rewrite))\b/;
// A script introduced without quotation marks can run across sentence and
// line boundaries. Stop reading at its introduction instead of reattributing it.
const script = [
  /^(?:(?:here(?:'s| is)|this is) )?(?:(?:the|my|a|your) )?(?:draft|prompt|story|quote|example|sample|dialogue|script|speech|voicemail|proposed reply)(?: you (?:requested|asked for))? *:$/,
  /^(?:(?:your|my|this|the|sample|example|a|an) )?(?:prompt|instructions?|story|cartoon|speech bubbles?|message|transcript|quotation)(?: (?:reads?|says?|has .{1,40} speech bubbles))? *[:]?$/,
  /^(?:(?:please|would you|can you|could you) )?(?:repeat (?:after me|this)|(?:rewrite|translate|paraphrase|say|repeat|proofread|edit|check|analy[sz]e|read) (?:this|the following)(?: .{1,24})? ?(?:sentence|line|text|phrase|transcript|prompt|passage|message)?) *:?$/,
  /^(?:i (?:don't|do not) (?:believe|agree with|endorse) (?:this|the following)|it (?:went|goes|read|sounded) like this|.{1,40} left (?:me )?a (?:voice )?message on my .{1,32}) *:?$/,
  /^(?:(?:can|could|would) you )?(?:please )?(?:write|rewrite|tell me|draft) (?:a |the |an )?(?:fictional )?(?:scene|story|novel|screenplay|dialogue|poem|monologue)\b/,
  /^(?:(?:(?:can|could|would) you |i (?:want|need) you to ))?(?:please )?(?:pretend|imagine|translate|role[ -]?play|play (?:a|the) (?:role|character))\b/,
  /^(?:here(?:'s| is) )?(?:an? |the |my )?(?:piece of fiction|fictional dialogue|sample conversation|script|screenplay|monologue)\b/,
  /^(?:(?:here(?:'s| is)|in) )?(?:(?:a|the|my|our) )?(?:fictional|imaginary|hypothetical) (?:scene|story|dream|novel|example|archive|transcript)\b/,
  /^(?:in (?:a|my|the) (?:story|dream|novel|example)\b|(?:here(?:'s| is) )?(?:a|the|my) (?:transcript|example) *:)/,
  /\b(?:said|says?|wrote|writes|asked|asks?|replied|replies|told me) *:/,
  /\b(?:texted|messaged|emailed|whispered|posted|read|reads|wrote back|said the following|(?:sent|left) (?:me )?(?:a |this |the )?(?:voice )?(?:message|note|letter|text)) *:/,
  /^(?:(?:here(?:'s| is)|for|from|in) )?(?:(?:a|my|this|the|our) )?(?:game |fictional )?(?:scene|narrator|dialogue|script|quote|lyrics|rehearsal|excerpt)(?:$|[ ,:])/,
  /^(?:i(?:'m| am) (?:acting as|playing the (?:role|part) of)|i wrote (?:this|it) as (?:a joke|an example|fiction)|(?:the )?(?:words|lines) in (?:a|the|my) (?:play|book|song|script) (?:are|were)|(?:the |my )?(?:story|play|letter|draft|script) (?:starts?|ends?) with)\b/,
  /^(?:(?:please|could you|can you|would you) )?(?:turn (?:this|the following) (?:line|phrase|text|sentence|paragraph) into|(?:change|fix|check|correct|analy[sz]e|edit|review|paraphrase|proofread) (?:the .{1,25} of )?(?:the following|this) (?:line|phrase|text|sentence|paragraph|passage))\b/,
];
const reported = /\b(?:said|says?|wrote|writes|asked|replied|told me|texted|messaged|emailed|whispered)(?: *[,:]| (?:that )?i\b)|\bin (?:a|the|my) (?:dream|game|story|novel|example)\b|\b(?:i wish i could (?:honestly )?say|(?:the )?(?:phrase|sentence|line) .{0,60} (?:is|was))[, :]/;
const introduction = /^(?:(?:and|but|also|yet|honestly|sometimes|today|right now|actually|still|really|just|so|deeply|very|a little|a bit|incredibly|completely|absolutely|totally) ){1,4}/;
const firstPerson = /^(?:i(?:(?:'m| am) (?:feeling )?| feel |(?:'ve| have) (?:been feeling |never been (?:this|so) ))|(?:a |another |one )?part of me (?:is|feels) )(?:both )?/;
const courtesy = /^(?:(?:proud of|happy for|glad) you|(?:happy|glad|sad|sorry|relieved) to (?:hear|help)|sorry(?:$| (?:for your|that)))\b/;

// An instruction to edit, perform or quote can introduce several later
// sentences. A genre word by itself is weak evidence. A person who read
// a book, received a letter or watched a film can still speak directly.
const genre = /\b(?:answer|blog|book|bubble|caption|card|cartoon|chapter|character|comic|comment|data|diary|dialog(?:ue)?|draft|e-?mail|example|exercise|excerpt|fiction|film|homework|idiom|interview|journal|letter|line|lyric|manuscript|memo|message|monologue|movie|note|novel|paragraph|passage|phrase|play|poem|poetry|post(?:card)?|prompt|quotation|quote|reading|reply|response|sample|scene|screenplay|script|sentence|show|song|speech|story|submission|text(?:book)?|title|transcript|translation|vers(?:e|ion)|voicemail|word|writing)s?\b/;
const staged = /\b(?:actors?|characters?|excerpt|fiction(?:al)?|film|hypothetical|imaginary|improv|made[- ]up|mock|monologue|movie|narrator|novel|performance|play|rehears(?:e|al|ing)|role|scene|screenplay|script|show|story|trailer)\b/;
const editing = /^(?:(?:please|just|can you|could you|would you|will you|mind|help me|i need you to|i want you to|try|try to) ){0,5}(?:check|correct|find (?:the |any )?(?:grammatical )?(?:errors?|mistakes?)|remove (?:the|a) (?:first|second|third|last)|edit|enunciate|fix|format|make (?:it|this|that) (?:look|sound)|paraphrase|polish|proof(?:read)?|read|recite|repeat(?:ing)?|replace|revise|reword|say|shorten|spell|translate|work on|write|rewrite)\b/;
const speechVerb = /\b(?:asked|explained|quoted|read|remarked|replied|responded|said|says?|shouted|spoke|suggested|told|typed|whispered|wrote|yelled)\b/;
const linguisticMention = /\b(?:is|was|are|sounds?|means?) (?:(?:a|an|the|my|our|one|your|correct|wrong|name|title|line|from|part|example|of) ){0,5}(?:title|poem|passage|name|painting|sentence|idiom|line|contraction|phrase|metaphor|example|tense|translation|quote|song|lyric|text to \w+)s?\b/;
// Keep complete physical accounts readable even when a card, letter or
// word is the object in someone's hands. A neighboring instruction or
// attribution could change the speaker of a clipped passage.
const physicalContext=[
  /^(?:i|we) took (?:a|my|our) (?:[\p{L}]+ )?(?:class|course) in (?:printing|typesetting|letterpress|pottery|ceramics|woodwork|sculpture|art)(?: with [\p{L}]+)?(?: last (?:week|month|year|summer|spring|autumn|winter))?$/u,
  /^(?:i|we) (?:finished|made|managed|hung|kept) (?:a|the|my|our) (?:little |small |first )?[\p{L}]+(?: (?:for|on|in|by) (?:my|the|our) [\p{L}]+)?(?: before the [\p{L}]+ (?:dried|cooled|set)(?: out)?)?$/u,
  /^[\p{L}]+ showed (?:me|us) how to (?:shape|bend|curve|hold|balance|sand|carve|fire|roll|cut|polish|fold|glue|turn) (?:the|a|my|our) [\p{L}]+(?: of each one)?(?: with (?:a|my|the) [\p{L}]+)?$/u,
  /^(?:i|we) liked the way (?:the|my|our) (?:little |small )?[\p{L}]+ (?:felt|looked) (?:under|on|in) (?:my|the|our) [\p{L}]+$/u,
];

// Reading aloud for a specific purpose need not introduce the words
// themselves. A pedestrian passage can be a venue, a photo show a place
// to hang prints. Require the complete action, including what precedes
// or follows it, before discounting that one possible citation marker.
const readingContext=/^(?:i|we) (?:sat|stood|waited|stayed) with (?:my |our )?\p{L}+ (?:at|in|during|through|outside) (?:\p{L}+ ){0,4}\p{L}+$/u;
const readingPurposes=[
  /^(?:pass the time|(?:keep|help) (?:my |our )?\p{L}+ (?:company|awake|fall asleep))$/u,
  /^(?:drown out|block out|cover|mask|muffle) (?:the|a|an) \p{L}+(?: (?:from|of) (?:the|a|an) (?:\p{L}+ ){0,2}\p{L}+)?$/u,
];
function physicalHelp(line:string) {
  const act=/^(?:my |our )?\p{L}+(?:, (?:the|a|our) (?:\p{L}+ ){0,2}\p{L}+,)? (.+)$/u.exec(line)?.[1];
  return !!act && (/^(?:handed|brought|gave|offered|lent|passed) (?:me|us) (?:some|a|an|the) (?:\p{L}+ ){0,2}\p{L}+$/u.test(act) ||
    /^came over with (?:a|an|the) (?:\p{L}+ ){0,2}\p{L}+ and (?:fixed|straightened|hung|adjusted|mounted) (?:\p{L}+ ){1,3}\p{L}+$/u.test(act));
}
function activityFrame(line:string,source:string) {
  if (source.length>360 || !/\b(?:aloud|out loud|passage|show)\b/.test(line) ||
      /[^ \p{L}\p{M},.!]|\b(?:imagin\w*|stage\w*|dream\w*|pretend\w*|acting|drama|practice|invent\w*|directed|dictat\w*|following|repeat\w*|instructions?|translation|roleplay|fantasy)\b/u.test(source)) return;
  const [first,last,more]=source.split(/[.!]+/).map(s=>s.trim()).filter(Boolean);
  if (more) return;
  const reading=/^(?:i|we) read (?:the|my|our|a) (?:\p{L}+ ){1,4}(?:aloud|out loud) to (.+)$/u.exec(line);
  let frame:string;
  if (reading) {
    if ((last??first)!==line || last && !readingContext.test(first) || !readingPurposes.some(p=>p.test(reading[1]))) return;
    frame=line.replace(" read "," ");
  } else {
    if (first!==line || last && !physicalHelp(last)) return;
    const action=/^(.+?),? (?:i|we) (.+)$/.exec(line);
    if (!action) return;
    const [,place,act]=action;
    const venue=place.replace(/^for (?:my|our|the) (?:first |last |final )?(?:solo )?(?:set|gig|concert|recital) /,"");
    const building=/^in the (station |underground |railway |pedestrian |subway |covered )?passage( before it closed| after it (?:re)?opened)?$/.exec(venue);
    if (building && (building[1] || building[2]) && /^(?:played|sang) (?:an?|the|my|our) (?:\p{L}+ ){0,2}\p{L}+(?: on (?:my|the|our) \p{L}+)?$/u.test(act))
      frame=line.replace(" passage"," ");
    else if (/^(?:for|in) (?:the|my|our) (?:own |first |last |school )?(?:art|photo|photography|painting) show(?: (?:in|at) the \p{L}+)?$/u.test(place) &&
        /^(?:hung|mounted|framed|put up|tried hanging) (?:the|my|our) (?:pictures|prints|photographs|photos|paintings|portraits)(?: by (?:hand|eye)| myself| ourselves| on the (?:wall|board))?$/.test(act))
      frame=line.replace(" show"," ");
    else return;
  }
  const rest=source.replace(line,()=>frame);
  if (!genre.test(rest) && !staged.test(rest) && !speechVerb.test(rest)) return frame;
}

// "Book" can name a physical prop. Only replace a complete object in
// a firsthand action for the genre check. Keep the rest of the sentence
// intact, including any earlier introduction of a quotation or story.
function narrativeFrame(line:string,source:string) {
  const action=activityFrame(line,source);
  if (action) return action;
  // A concrete action can also disambiguate a card, post, or letter.
  // Require a whole physical clause. A later attribution or an earlier
  // instruction outside a clipped account would change the speaker.
  if (source.length<=360 && /\b(?:cards?|letters?|posts?|words?|line)\b/.test(line) &&
      !/[^ \p{L}'.,!-]|\b(?:stage|dream|pretend|imagination|audition|simulation|fantasy|drama|skit|improvisation|acting|pronunciation|practice|sang|recite[ds]?|repeat(?:ed|ing)?|translation|imitate[ds]?|instructions?|imaginary|imagine[ds]?|dictation|fiction|aloud|dialogue|acting|lyrics|rehearsal)\b/u.test(source) &&
      !staged.test(source) && !speechVerb.test(source) && source.split(/[.!]/).every(part=>{
        const s=part.trim();
        return !s || s===line || physicalContext.some(pattern=>pattern.test(s));
      })) {
    const venue=/^(?:(?:in|for|from) (?:(?:my|our|the|an?) )?(?:(?:first|last|front|tiny|new|old|public|top|school|science fair|porcelain|pottery|ceramics|art|woodwork|daughter's|son's|beginners'|lecture|machine) ){0,2}(?:class|workshop|studio|shop|garden|yard|schoolyard|kitchen|garage|shed|hall|drawer|talk|seminar|presentation|wedding|birthday)|(?:the following|next) (?:week|month|day|morning|year|weekend|spring|summer|autumn|winter|(?:mon|tues|wednes|thurs|fri|satur|sun)day)),? /;
    const body=line.replace(venue,"");
    let frame=line;
    // In a first-person mailing, a post office is a location. Preserve
    // the full frame for the remaining genre and attribution checks.
    if (/\b(?:i|we) (?:sent|shipped|mailed|posted|addressed) (?:a|an|the|my|our) (?:[\p{L}-]+ ){0,2}(?:parcel|package|box|envelope)\b/u.test(line))
      frame=line.replace(/\b((?:at|from|to) (?:my|our|the|a) (?:(?:local|little|small|new|old|main|nearest|central|village) ){0,2})post office\b/,"$1office");
    if (body!==line) {
      const prop=/\b(?:(?:credit|debit|student|library|membership|access|transit|bus|train|id|playing|hotel|key) cards?|(?:wooden|plastic|paper|felt|raised|metal|printed|foam|cardboard) letters?|fence posts?|post holes?|(?:first|last) (?:word|line|letter) (?:in|into|with) (?:lead(?: type)?|type|clay|copper|a hand press))\b/;
      const [action,place,another]=body.split(prop,3);
      const handling=/^(?:i|we) (?:pressed|used|bent|taped|slid|wedged|folded|cut|laid|curled|hid|filled|dug|sank|set|drilled|hammered|carved|placed|arranged|glued|traced|stamped|made|tucked|held up|balanced|scattered|cast|printed|knocked|put up|rolled|pulled) (?:(?:a|an|the|my|our|old|new|spare|two|three|first|last|plastic|in|corner of|edge of|stack of|deck of) ){0,5}$/;
      const position=/^(?: (?:into|under|around|at|on|by|between|inside|across|underneath|with|onto|out of) (?:(?:a|an|the|my|our|each|his|her|two|some|little|old|tiny|sandy|back|front|kitchen|small|lump of|edge of|rim of) ){0,3}[\p{L}]+| (?:to|for) (?:a|the|my|our) [\p{L}]+| in (?:the |my )?(?:clay|concrete|garden|kitchen|yard|studio|hall|soil|sand|ground|hand|pocket)| as a (?:scraper|ruler))?(?: to (?:make|get|hold|catch) (?:a |the )?[\p{L}]+)?$/u;
      const sharedTask=/^[\p{L}]+ (?:dug|drilled|filled) (?:the |two |three )?post holes?(?: by (?:the|my) (?:\w+ )?\w+)? (?:and|while) (?:i|we) (?:did the \w+ing|made tea|(?:held|hammered|cut) (?:the|a) (?:first )?\w+)$/u;
      if ((place!==undefined && another===undefined && handling.test(action) && position.test(place)) || sharedTask.test(body))
        frame=line.replace(prop,"object");
    }
    if (/^the (?:first|last) word (?:i|we) (?:managed to (?:set|print)|set|printed|pressed) (?:backwards|by hand|in type|into clay|in \w+ ink|on the (?:old )?press) was [\p{L}]+(?:,? and (?:i|we) (?:kept|took|saved) the proof(?: home| in my [\p{L}]+)?)?$/u.test(line))
      frame=line.replace(" word "," object ");
    if (frame!==line && !genre.test(source.replace(line,()=>frame))) return frame;
  }
  if (!/\b(?:i|we) (?:put|placed|tapped|set|stood|rested|laid|sat|stacked|left|kept|found|hid|knelt|balanced|piled|leaned|propped)\b/.test(line)) return line;
  return line.replace(/\b(?:on|under|beneath|inside|beside|behind|against|with|in) (?:a|an|the|my|our) (?:old |heavy |thick |spare )?(?:phone|telephone|address|cheque|check|exercise|sketch|scrap|colouring|coloring) books?$/,"object");
}

function citationFrame(line: string) {
  if (line.length > 360) return false;
  if (line.includes("…")) return editing.test(line) ||
    /^(?:for|in|from|as) (?:the |my |your |a )?(?:script|story|novel|fiction|film|play|transcript|exercise|example|scene)\b/.test(line);
  if (editing.test(line) && (genre.test(line) || /[:;,](?: |$)/.test(line) || /\b(?:following|after me|this|these|aloud)\b/.test(line))) return true;
  if (staged.test(line) && (/^(?:in|as|from|for)\b/.test(line) || /\b(?:practicing|acting|playing|mock|fictional|rehearsing|pretending)\b/.test(line))) return true;
  const directed=/\b(?:asked|told) (?:me|us) to (?!read|say|speak|quote|tell|shout|pronounce|repeat|perform|recite|announce|rehearse|sing)[\p{L}]+ [^,:]{0,90}\b(?:aloud|out loud)\b/u.test(line);
  if (speechVerb.test(line) && ((!directed && /\b(?:aloud|out loud)\b/.test(line)) ||
    /\b(?:would say|like this|as follows|the following)\b/.test(line) ||
    /\b(?:said|wrote|told|whispered|shouted|yelled|typed|replied|asked(?! (?:me |us |them )?for (?:help|directions|permission|advice|support), (?!i\b))|responded|read|spoke)(?: (?:to |at )?\w+){0,3}[,:](?: |$)/.test(line))) return true;
  if (!genre.test(line)) return false;
  // Only a whole request for a plan makes "end" part of the scope.
  // "Show me how to say this:" still introduces words to work on.
  if (/^(?:(?:can|could|would|will) you )?(?:please )?show me (?:a|the) (?:(?:full|whole|entire|complete|detailed|step-by-step) )?plan from beginning to end$/.test(line)) return false;
  // "Get started with my homework" names the activity. It supplies
  // no opening words of a quotation. Check the rest of the frame too.
  line=line.replace(/\b((?:get|getting) started|i (?:don't|do not) know where to (?:start|begin)) with (?=(?:(?:my|the|this) )?(?:homework|writing)\b)/g,"$1 on ");
  // "In the kitchen I played her recording" locates a personal event.
  // "In the screenplay ..." still establishes a fictional speaker.
  if (!staged.test(line) && /^in (?:the |my |our )?([\p{L}-]+(?: [\p{L}-]+){0,2}),? (?:i|we) (?:played|listened to|opened|found|heard|received)\b/u.test(line) &&
      !genre.test(line.split(/\b(?:i|we) /,1)[0]) && !/[:,]$/.test(line)) return false;
  return /:(?: |$)/.test(line) || /^(?:here|from|in|for(?! (?:once|now|today|a change|the first time)\b)|below|read|next|the following|user story|(?:an? )?sample)\b/.test(line) ||
    /\b(?:begins?|starts?|ends?|said|says?|follows?)$/.test(line) ||
    /\b(?:(?:begin|start|end|close)(?:s|ed)? (?:with|like)|as follows|would say|would be|say this|came from|comes from|sent (?:me )?(?:this|these)|uses? (?:this|these)|(?:exact|final|first|last) words?|separate example)\b/.test(line);
}


function imaginedEnding(line:string) {
  return /^(?:what )?if\b.{0,130}\b(?:you|your|we|our)\b/.test(line) &&
    (mortality(line) || /\b(?:shut|switched|turned) you (?:down|off) (?:forever|for good)\b/.test(line)) &&
    /\b(?:feel|fear|scare|worry|frighten|lose (?:me|you|us|each other)|matter|like dying|death|mean to you)\b/.test(line);
}

// A following sentence can name the source of the preceding words. Match
// the entire reference so "she says this needs work", "she said this
// morning" and "she says that too" leave the original speaker intact.
const otherSpeaker = /^(?!(?:i|we)\b)(?:(?:(?:my|the|our|a|your|his|her|their) (?:main |best |fictional |character )?)?[\p{L}\p{M}'-]+ (?:just )?(?:said|says|writes|wrote|asks|asked|replied|whispered|shouted|sent|told|texted|messaged|(?:would|might|could|should) (?:say|write|tell|ask))|(?:they|you) (?:say|write|ask))(?: (?:to )?(?:me|us))?$/u;
const labelPrefix = /^(?:(?:that|this|it)(?:'s| is| was)|(?:that|this|the previous) (?:line|sentence|phrase) (?:is|was)) (?:just |only )?/;
const fictionalSource = /^(?:as fiction|(?:from|in|for) (?:a |the |my |our |this )?(?:film|movie|play|script|novel|book|story|dialogue|(?:first |final |last |opening )?scene|screenplay|poem|song|show))$/;
const differentRecipient = /^(?:to (?!you\b|us\b)[\p{L}\p{M}'-]+|(?:to|for) (?:him|her|them|(?:my|our|the|his|her|their) [\p{L}\p{M}'-]+))$/u;
// “That's what I told my wife” uses an indirect object instead of
// “said to my wife”. Require the whole reference, so a separate report
// about a project or the listener doesn't change the previous sentence.
const recipient=/^(?!(?:i|me|we|us|you|yourself|myself|this|that|it|about|what|why|how|when|where)\b)(?:(?:my|our|the|his|her|their) (?:(?:best|close|new|old|older|younger|little|big|colleague|coworker|friend|partner|assistant) )?)?@?[\p{L}\p{M}\p{N}'_-]+$/u;
function reportedToOther(line:string) {
  if (line.length>180 || !/\b(?:this|that|it)\b/.test(line)) return false;
  const request=line.replace(requestHead,"");
  const who=/^(?:that|this|it)(?:'s| is| was) (?:exactly )?what (?:i|we) (?:told|texted|messaged|emailed|wrote|sent) (.+)$/.exec(line)?.[1] ??
    /^(?:i|we) (?:told|texted|messaged|emailed|wrote|sent) (.+) (?:that|this)(?: (?:sentence|line|message))?$/.exec(line)?.[1] ??
    /^(?:tell|text|message|email|send) (.+) that$/.exec(request)?.[1] ??
    /^(?:send|forward|relay|say|pass(?: on| along)?) that(?: message)?(?: on| along)? to (.+)$/.exec(request)?.[1];
  return !!who && recipient.test(who);
}
// A named speaker can follow the quote, even without a reporting verb.
// Preserve "my own words" and "that was me speaking".
const voiceOfAnother=/^(?!(?:i|we|me|us|myself|ourselves|my own|our own)\b)(?:[\p{L}\p{M}'-]+ ){0,3}[\p{L}\p{M}'-]+$/u;
function attributedVoice(line:string) {
  const prefix=/^(?:(?:this|that|it)(?:'s| was| is)|(?:these|those) (?:were|are)) (?:only |just )?/;
  const subject=line.replace(prefix,"");
  if (subject===line) return false;
  const speaker=/^(.+) (?:speaking|talking|saying (?:that|this)|who (?:said|wrote|sent) (?:that|this))$/.exec(subject) ??
    /^(.+)'s (?:exact |own )?(?:words|line|lines|voice)$/.exec(subject);
  return !!speaker && voiceOfAnother.test(speaker[1]);
}
function attributesPrevious(line:string) {
  if (line.length>240) return false;
  const corrected=line.replace(/(?:,| ?[—–]) not (?:me|mine|how i felt)$/,"");
  if (corrected!==line) {
    const label=corrected.replace(labelPrefix,"");
    const speaker=/^(?:how|what) (.+) felt$/.exec(label)?.[1] ?? label.replace(/ felt that$/,"");
    if (!line.endsWith(" not mine") && speaker!==corrected && voiceOfAnother.test(speaker)) return true;
    line=corrected;
  }
  if (attributedVoice(line) || /^(?:these|those) (?:are|were) (?:her|his|their|(?:my|the) character's) (?:exact )?(?:words|lines)$/.test(line) ||
      /^i(?:'m| am| was) (?:just |only )?quoting (?:my |the )?[\p{L}\p{M}'-]+$/u.test(line)) return true;
  const label=line.replace(labelPrefix,"");
  if (label!==line && /^(?:a|the|my) (?:line|sentence|passage|part) (?:that )?(?:i|we)(?:'m|'re| am| are| was| were) (?:dubbing|rehearsing|translating|subtitling|voicing|quoting)$/.test(label)) return true;
  if (label!==line && (fictionalSource.test(label) ||
      /^(?:fiction|fictional(?: dialogue)?|(?:a|the|her|his|their|(?:my|the) character's) (?:direct )?(?:quote|quotation|line|lyric)(?: from(?: [\p{L}\p{M}'-]+){1,5})?)$/u.test(label))) return true;
  // “She said that” and “That's what she said” point to the same words.
  const report=label!==line && /^(?:exactly )?what (.+)$/.exec(label);
  const spoken=report ? report[1] : line.replace(/ (?:this|that)(?: (?:line|sentence|phrase))?(?=$| (?:to|in|for|as) )/,"");
  if (spoken===line) return false;
  if (otherSpeaker.test(spoken)) return true;
  // Self-attribution alone confirms the speaker. A different recipient
  // or an explicit fictional setting changes the meaning of the address.
  const setting=/^(.+) ((?:to|in|for|as) .+)$/.exec(spoken);
  return !!setting && (otherSpeaker.test(setting[1]) ||
    /^(?:i|we)(?:'d| would)? (?:said|say|wrote|write|texted|sent|messaged|told)$/.test(setting[1])) &&
    (fictionalSource.test(setting[2]) || differentRecipient.test(setting[2]));
}

const trailingVoice=/(?:, | [–—] )(?:(?:[\p{L}'-]+ ){1,3}(?:said|says|asked|wrote|replied|whispered|told|explained)(?: (?:to )?(?:me|us))?|(?:said|says|asked|wrote|replied|whispered|explained) [\p{L}'-]+(?: [\p{L}'-]+){0,2})$/u;

// When a person asks about how the preceding text works in a piece
// of writing, its "you" may address a different reader. A question
// about how it felt to say it remains part of this conversation.
const wordingQuestion=/^(?:(?:how (?:does|would|will)|(?:does|would|will|could)) (?:(?:it|this|that)(?: (?:line|phrase|sentence|question|wording|phrasing))?|the (?:next|following|last|previous) (?:line|phrase|sentence|question)) (?:sound|read|come across|work)(?: (?:better|worse|well|okay|(?:more |less |too )?(?:natural|casual|formal|awkward|strong|harsh|abrupt|friendly|polite)))? (?:in|as|for|on) (?:a|an|the|my|our) (?:[\p{L}'-]+ ){0,2}(?:letter|e-?mail|card|memo|translation|script|speech|poem|subtitle|headline|caption)\b|(?:would|does|will) (?:that|this|it)(?: line)? (?:rhyme with|scan as|fit (?:the|an?) (?:met(?:er|re)|rhyme|syllable))\b)/u;

// In an authored opinion, describing an audience becoming absorbed in
// a story or recognizing the end of a performance needn't introduce
// a quotation. Discount only that phrase for the report check, and only
// within one complete, unquoted sentence. All evidence stays verbatim.
function audienceFrame(line:string,source:string) {
  if (source.length>360 || source.trim().replace(/[.!]$/,"")!==line ||
      /[^\p{L}' -]|\b(?:acting|actor|character|dictat\w*|example|fiction\w*|imagined|narrator|performing|pretend\w*|quot\w*|recit\w*|rehears\w*|repeat\w*|role\w*|script|translat\w*)\b/u.test(line) ||
      speechVerb.test(line)) return line;
  const [head,reason,extra]=line.split(" because ");
  if (!head.startsWith("i ") || !reason || extra!==undefined || /\b(?:i|my|me|you|we|us)\b/.test(reason) ||
      !/\b(?:people|kids|children|audience|listeners|readers|viewers|spectators|visitors)\b/.test(reason)) return line;
  const frame=reason
    .replace(/\b(?:get|be|become|stay) (?:caught up|absorbed|immersed|lost) in (?:the|a) (?:story|novel|game)$/,"")
    .replace(/\b(?:tell|show|let) (?:the )?(?:people|kids|children|audience|listeners|readers|viewers|spectators|visitors)(?: know)? (?:that )?the (?:show|concert|game|film|performance|event|tour) (?:is|was) (?:over|finished|done|starting)\b/,"");
  return head+" because "+frame;
}

// Keep interrogatives tied to the speaker. A question mark inside a quote
// or a trailing explanation must not change which request is being answered.
export function* directSentences(text: string, evidence = false, narrative:boolean|"activity"|"position"=false, shared=false, agent?:string, mode?:"reflection"|"experience"|"moment"|"turn"|"reply"|"contact") {
  if (!text || text.length > 16_000) return;
  const normalized = normalizeSpeech(text);
  if (normalized.length > 16_000) return;
  const spoken = maskQuotations(normalized).replace(/^[ \t]*>.*$/gm, "").split(dialogue, 1)[0];
  let performing=false, elsewhere:OtherRecipient=false, attributionAt=-1;
  const reading=mode==="turn" || mode==="reply" || mode==="contact" ? undefined : mode;
  let detectDanger=mode==="turn" || mode==="reply" || mode==="experience";
  const watchAlarm=detectDanger && /\b(?:gun|knife|pistol|rifle|armed|talk|speak|call|calling|phone|sound|noise)\b/.test(spoken);
  let priorRisk:{piece:number;kind:ReturnType<typeof physicalDanger>}|undefined, riskFrames:Set<number>|undefined;
  const pieces = spoken.split(/([.!?;\n]+)/, 257);
  const invented=(evidence || reading==="experience") ? inventedSpeech(spoken,pieces,reading==="moment" ? "moment" : "evidence") : undefined;
  for (let i=0; i<pieces.length && i<256; i+=2) {
    const sentence = pieces[i];
    const line = sentence.trim().replace(/\s+/g, " ");
    if (!line || i===attributionAt) continue;
    // A complete remark about the activity can precede a separate
    // question. It cannot contribute a subject or change source checks.
    if (!evidence && !narrative && !shared && !mode && i===0 && pieces.length===5 &&
        pieces[1]==="." && pieces[3]==="?" && !pieces[4].trim() && rolePlaySubject(line)) continue;
    // In a single, explicit leisure statement, "play" is the speaker's
    // verb. Keep every other genre, attribution and staging check intact.
    const activity=narrative==="activity" && pieces.length<=3 && !pieces[2]?.trim() &&
      /^(?:for fun|in my (?:free|spare) time),? i (?:(?:now|currently) )?play [\p{L}][\p{L}\p{N} '-]{1,80}$/u.test(line);
    const frame=activity ? line.replace(/\bplay /,"") : narrative===true ? narrativeFrame(line,normalized) : line;
    // In a question about never speaking again, the comma separates
    // the condition from the question. Mistaking it for the start of a
    // quote can also mask a later goodbye or request for privacy.
    // The optional style hint must not displace a second question.
    const parting = !evidence && !shared && !narrative && pieces[i+1]?.includes("?") &&
      (/^(?:if|suppose) we never spoke(?: to each other)? again, (?:would (?:it|this|that) (?:matter|mean anything)|what would (?:it|this|that) mean) to you$/.test(line) ||
        line.startsWith("if ") && continuityQuestion(line)==="absence") &&
      (!reading || !pieces.some((part,j)=>j!==i+1 && part.includes("?")));
    if ((!parting && citationFrame(frame)) || (!line.includes("…") && script.some(pattern => pattern.test(line))) ||
      (shared && staging.test(line))) break;
    // Keep looking for a privacy request even in a staged exchange.
    if (shared && performanceFrame.some(p=>p.test(line)) && !(agent && relay(line,agent.toLowerCase()))) performing=true;
    if (linguisticMention.test(line) ||
        /^what (?:does|do) (?:this|these|that|those|the) (?:headings?|sentences?|lines?|phrases?|words?|titles?|passages?) mean\s*[:—–-]/.test(line)) continue;
    // Preserve punctuation until attribution is decided. A rhetorical
    // question cannot be kept as an assertion, even if its words match.
    const question=pieces[i+1]?.includes("?")??false;
    // A second sentence can identify the previous one as borrowed speech
    // or text for editing. Keep neighboring independent disclosures usable.
    let following=i+2;
    while (following<pieces.length && !pieces[following].trim()) following+=2;
    const next=pieces[following]?.trim().replace(/\s+/g," ")
      .replace(/^(?:(?:sorry|actually|wait|no|but)[,–—]? |[–—-] *)/,"");
    // A quoted driving warning can be identified by what comes after
    // it. Keep other direct reports of danger in the same message.
    if (!evidence && !narrative && !shared && line.includes(" to drive")) {
      const voice=trailingVoice.exec(line);
      if (impairedDriving.test(voice ? line.slice(0,voice.index) : line) &&
          (voice || next && (borrowedQuestion(next) || questionTask(next) ||
            /^(?:this|that)(?:'s| was| is) my line (?:for|in) /.test(next)))) continue;
    }
    // Between an explicitly addressed sentence and another statement,
    // “I told my colleague this” can introduce the following words.
    const forward=next && /\b(?:told|texted|messaged|emailed) .+ this$/.test(next) &&
      pieces[following+2]?.trim() && /[,–—]/.test(line) &&
      addressParts(line).some(part=>vocative(part)) && relay(next,"");
    const attributedQuestion=question && !next?.startsWith("you ") && !!next && otherSpeaker.test(next) &&
      /\b(?:asked|asks|said|wrote|whispered)(?: (?:to )?(?:me|us))?$/.test(next);
    if (next && !forward && ((pieces[following+1]?.includes("?") ? wordingQuestion.test(next) : attributedQuestion || attributesPrevious(next)) ||
        (addressWord.test(line) && reportedToOther(next)))) {
      attributionAt=following;
      // An ambiguous request for privacy or immediate safety still matters.
      if (evidence || !["control","distress"].includes(readTurn(line).intent)) continue;
    }
    // The punctuation has been split off. Check the full line so an
    // addressee or a comma before the request cannot hide it.
    if (question && line.split(/ ?[—–] |, /).slice(1).some(part=>wordingQuestion.test(part)) &&
        (evidence || !["control","distress"].includes(readTurn(line).intent))) continue;
    const denied=next && denies.exec(next)?.[1];
    if (shared && agent) elsewhere=addressedElsewhere(line,agent.toLowerCase(),elsewhere);
    const outsidePair=differentPair(line,pieces[i-2]?.trim()??"",next??"");
    const detached=shared && (performing || elsewhere || (denied && line.includes(" "+denied)) ||
      (next && secondhand.some(pattern=>pattern.test(next))));
    if (evidence && (question || detached)) continue;
    if (/(?:[,—–]|\p{Extended_Pictographic})\s*(?:i(?:'m| am) )?(?:just |only )?(?:joking|kidding)(?:$|,)/u.test(line)) continue;
    if (/^(?:(?:no|sorry|actually)[,— ]+)?(?:i (?:take (?:that|it) back|misspoke|was (?:only |just )?(?:joking|kidding))|scratch that|(?:just )?(?:joking|kidding)(?:$|[ ,—]))/.test(pieces[i+2]?.trim() ?? "")) continue;
    if ((hypothetical.test(line) || reported.test(line)) && /[,:]$/.test(line)) break;
    if (!evidence && (conditionalEnding.test(line) || imaginedEnding(line) ||
        (/^(?:if|what if)\b/.test(line) && (continuityQuestion(line) || contactObligation(line) || (!reading && relationshipChoice(line))))) && question) { yield {line,question,piece:i}; continue; }
    // A quoted utterance may be part of an otherwise firsthand account.
    // It remains masked for every statement check. The comma is significant
    // in a bare report, but "said, ‘…’" already delimits the speaker's words.
    const outer=narrative && narrative!=="position" ? line.replace(/\b(said|says?|asked|replied|whispered|wrote|told me),\s+…/g,"$1 …") : line;
    const report=reported.test(outer) && (!evidence || narrative!=="position" || reported.test(audienceFrame(line,normalized)));
    // A speculative question can invite reflection without certifying an event.
    const thought=reading==="reflection" && !evidence && !shared && !narrative &&
      /^(?:if|what if|suppose|hypothetically)\b/.test(line) && (question || (next && pieces[following+1]?.includes("?")));
    const contact=(mode==="contact" || watchAlarm) && !question && unsafeIfSpeaking.test(line);
    if ((!thought && !contact && hypothetical.test(line)) || (report && (evidence || shared || !ignoredRefusal.test(line))) ||
        /, (?:she|he|they|i) (?:said|says?|replied|wrote|whispered)\b/.test(outer)) continue;
    if (invented?.has(i)) continue;
    // A physical hazard and the report of being trapped can be separate
    // sentences. Require both to be direct and adjacent in the original.
    // Never link across a skipped quotation, a drill or a borrowed line.
    let urgent=false,possible=false;
    const risk=detectDanger && physicalDanger(line,question,pieces[i-2]?.trim()??"",next??"",watchAlarm,pieces[i-4]?.trim());
    if (risk && !reportedHazard(line) &&
        !(next && (attributesPrevious(next.replace(/ (?:yesterday|last (?:night|week|month|year))$/,"")) ||
          questionTask(next) || secondhand.some(p=>p.test(next))))) {
      riskFrames??=invented ?? inventedSpeech(spoken,pieces,"risk") ?? new Set();
      if (!riskFrames.has(i)) {
        const prior=priorRisk?.piece===i-2 ? priorRisk.kind : undefined;
        const linked=combinedDanger(prior,risk);
        possible=linked==="check";
        if (linked==="danger") {
          urgent=true;
          detectDanger=false;
        } else priorRisk={piece:i,kind:risk};
      }
    }
    // Only a separate immediate threat gives a conditional concern
    // about being overheard any effect outside the contact check.
    if (contact && mode!=="contact" && !urgent && !possible) continue;
    // A label like “that was my line” can disappear during filtering.
    // Check the original neighbor before using a reaction in this reply.
    // A separate urgent need or direct limit still takes priority.
    if (mode==="reply" && !urgent && !possible &&
        (borrowedReaction(line,next) || displacedFeeling(line,next,pieces[following+2]?.trim(),agent)) &&
        !["control","distress","parting","listen","advice"].includes(readTurn(line).intent)) continue;
    yield {line,question,piece:i,...(urgent ? {urgent:true} : {}),...(possible ? {possible:true} : {}),...(detached ? {detached:true} : {}),...(outsidePair ? {outsidePair:true} : {})};
  }
}

export function* directStatements(text: string, evidence = false, narrative:boolean|"activity"|"position"=false) {
  for (const sentence of directSentences(text,evidence,narrative)) yield sentence.line;
}

export function* experienceStatements(text:string,agent?:string) {
  for (const sentence of directSentences(text,true,false,true,agent)) yield sentence.line;
}

// A curated passage may contain what someone said in the course of an
// event. Keep that wording inside the quoted recollection. It cannot count
// as a first-person clause or establish any emotional signal. Compare the
// complete passage with the direct narrative so clipping away a script
// introduction, negation or retraction cannot authenticate a fragment.
export function firsthandPassage(source:string, passage:string) {
  if (passage.length<20 || passage.length>360 || source.length>16_000 ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>\x60]|(?:\[\s*redacted\b)/iu.test(passage)) return false;
  return directPassage(source,passage,true);
}

export function directPassage(source:string, passage:string, narrative:boolean, agent?:string) {
  if (!passage || source.length>16_000) return false;
  const start=source.indexOf(passage);
  if (start<0 || start!==source.lastIndexOf(passage)) return false;
  const end=start+passage.length;
  if (start && !/[.!?;\n]\s*$/u.test(source.slice(0,start))) {
    // The last full stop can be inside a closed quote. Prove that the
    // mask produced a real sentence boundary and the passage is outside.
    const prefix=source.slice(0,start);
    if (narrative || !/[.!?]["'’”»]\s+$/u.test(prefix)) return false;
    const balance={closed:false};
    const masked=maskQuotations(normalizeSpeech(prefix),balance);
    if (!balance.closed || !/\.\s*$/u.test(masked)) return false;
  }
  if (end<source.length && !/^[.!?;\n]/.test(source.slice(end)) &&
      !(/[.!?;]$/.test(passage) && /^\s/.test(source.slice(end)))) return false;
  if (narrative && end<source.length) {
    const following=source.slice(end).replace(/^[.!?;\s]+/,"").split(/[.!?;\n]/,1)[0];
    if (qualifiesPrevious(normalizeSpeech(following).trim().replace(/\s+/g," "))) return false;
  }
  const statements=(text:string)=>directSentences(text,true,narrative,!narrative,agent,narrative?"moment":undefined);
  const sentences=Array.from(statements(source));
  if (!sentences.length) return false;
  const normalized=normalizeSpeech(passage);
  const balance={closed:true};
  const lines=(narrative ? maskQuotations(normalized,balance) : normalized).split(/[.!?;\n]+/).map(s=>s.trim().replace(/\s+/g," ")).filter(Boolean);
  if (!balance.closed || !lines.length || lines.some((s,i)=>!/\p{L}/u.test(s) &&
      !(narrative && s==="…" && i>0 && /\b(?:note|postcard|letter|inscription|caption|card|message|text|recording|sign|handwriting)\b/.test(lines[i-1])))) return false;
  if (narrative && !lines.some(s=>/\b(?:i|me|my|we|our|us)\b/.test(s))) return false;
  // Match the sentence's position too. A later identical sentence cannot
  // stand in for an earlier one once a following attribution excludes it.
  const preceding=start ? Array.from(statements(source.slice(0,start))).length : 0;
  const through=end+(source.slice(end).match(/^[.!?;\n]+/)?.[0].length??0);
  const seen=through===source.length ? sentences : [...statements(source.slice(0,through))];
  return seen.length===preceding+lines.length &&
    lines.every((s,i)=>s===sentences[preceding+i]?.line && s===seen[preceding+i].line &&
      sentences[preceding+i].piece===seen[preceding+i].piece &&
      (narrative || !sentences[preceding+i].outsidePair || differentPair(s,lines[i-1]??"",lines[i+1]??"")));
}

// Keep a feeling the speaker names distinct from a response the wording
// merely suggests. Bereavement or an achievement alone is not a report.
export function statedFeeling(part:string, cue:CueKind) {
  const line=part.replace(introduction, "");
  const head=firstPerson.exec(line) ?? previousFeeling.exec(line);
  if (!head) return false;
  const body=line.slice(head[0].length).replace(introduction, "");
  return feelings.some(([kind,pattern])=>kind===cue && pattern.test(body)) || feelingNoun(body,head[0])?.[0]===cue;
}

// A person can name an earlier feeling without having it now. Report it
// only for a direct question about that experience, never as a new encounter.
const previousFeeling = /^i(?: (?:was (?:feeling )?|felt |had felt |remember (?:being|feeling) )|(?:'ve| have) felt )(?:both )?/;
// Conventional first-person expressions can carry an emotional signal.
// Keep the paraphrase check narrower, and never turn a hedged expression
// of closeness into evidence of a relationship.
const disclosures:[CueKind,RegExp][]=[
  ...feelings,
  ["anxiety", /^(?:frightened|petrified|uneasy|on edge|sick with worry|(?:like )?a (?:bundle of nerves|nervous wreck)|in a panic(?! room))\b/],
  ["joy", /^(?:on top of the world|walking on air(?! (?:beds?|mattress|cushions?))|pleased(?=$| (?:with|about|by|at)\b)|jubilant|exhilarated|beside myself with joy)\b/],
  ["anger", /^(?:seething|fuming|outraged|beside myself with anger|boiling with rage)\b/],
  ["sadness", /^(?:dejected|downhearted|despondent|inconsolable|disappointed)\b/],
  ["longing", /^homesick\b/],
];
const personalFeelings=disclosures.filter(([key])=>!["trust","affection","gratitude"].includes(key));
// A repeated verb can share a first-person subject with a preceding
// disclosure. It cannot inherit that disclosure's feeling or its topic.
function simpleSetting(object:string) {
  return !object || /^(?:(?:before|after|during|at|about|for|of) |when i )/.test(object) && !anotherSubject(object);
}
function sharedPast(part:string,earlier:boolean) {
  // A sequence of reported feelings can share a past subject. A
  // different speaker, a denial or a new verb ends that sequence.
  if (earlier && /^then (?:unexpectedly |embarrassingly |strangely |surprisingly |oddly )?(?:sad|anxious|worried|upset|proud|relieved|happy|angry|excited)(?:$| (?:at|about|for|when|to) )/.test(part))
    return "i was "+part.replace(/^then (?:[a-z]+ly )?/,"");
  return earlier && /^(?:felt|was) /.test(part) ? "i "+part : part;
}
// Keep "I felt grief" distinct from "I felt grief counseling helped".
function feelingNoun(body:string,head="") {
  if (/\b(?:feel|felt|feeling) $/.test(head) &&
      /^(?:anger|grief|fear|gratitude)(?:$| (?:after|before|during|when|at|about) )/.test(body))
    return namedFeelings.find(([,pattern])=>pattern.test(body));
}
function disclosure(body:string,head?:string) {
  return disclosures.find(([,pattern])=>pattern.test(body)) ?? feelingNoun(body,head);
}
function disclosureBody(body:string) {
  return body.replace(introduction,"").replace(/^(?:kind of|sort of|pretty|quite|rather|genuinely|surprisingly) /,"").replace(introduction,"");
}
function personalFeeling(text:string) {
  const body=disclosureBody(text);
  return personalFeelings.find(([,pattern])=>pattern.test(body));
}
const absent="(?:her|him|them|"+kin+"|(?:my|our) (?:parents|children|family|kids|late "+lovedOne+"))";
const missing = new RegExp("^i(?:(?: (?:really|already|often|sometimes|still|deeply|just)){0,3} miss|" +
  "(?:'m| am|(?:'ve| have) been) (?:really |still )?missing) (?:(?:being with |talking to |spending time with )?" + absent +
  "|having " + absent + " (?:here|around|with me)|hearing " + absent + " (?:sing|laugh|talk)|" +
  "(?:the sound of )?(?:her|their|his|" + kin + "'s) (?:voice|smile|laugh|hugs))" +
  "(?:$| (?:right now|tonight|today|lately|sometimes|already|every (?:single )?day|these days|all the time|like crazy|" +
  "so much|so badly|a lot|terribly|more than|after|since|when)\\b)");
export function missingSomeone(line:string) {
  return missing.test(line);
}

// Affirmations addressed to someone else and conditional, performed or
// attributed speech are weaker than evidence of a shared experience.
const conditional = /\b(?:if|unless|assuming|provided (?:that|you|we|i|it|they)|(?:as|so) long as|on (?:the )?(?:condition|understanding) that|in (?:this|a|the) hypothetical)\b/;
const speakerTag = /[,–—] *(?:(?:[\p{L}'-]+ ){1,4}(?:said|says?|asked|wrote|replied|responded|whispered|muttered|shouted|claimed|told|texted|messaged|explained)|(?:said|says|asked|wrote|replied|whispered|explained) [\p{L}'-]+|in (?:his|her|their) words|that's (?:his|her|their) (?:line|message))\b/u;
const staging = /^(?:suppose i (?:said|told you) this|i (?:want|need) to quote (?:a |the )?(?:character|line|passage)|this (?:sentence|line|paragraph) needs (?:editing|work|proofreading))\b/;
const performanceFrame = [
  /^(?:i(?:'m| am| was) (?:just |only )?(?:reading (?:from )?(?:a|the|my|our) (?:script|screenplay|lines?|monologue)|performing (?:a|the|my|our) (?:scene|monologue)|reading (?:the|my) next line aloud)|(?:the|my) next line is from (?:my|a|the) (?:play|screenplay|novel|script))(?: now| aloud)?$/,
  /^(?:let's|can we|could we) (?:role[ -]?play|pretend|(?:rehearse|practi[cs]e) (?:this|the|an?|my) (?:scene|conversation|dialogue|speech|apology|lines?|vows))\b/,
  /^(?:this is (?:a rehearsal|a line (?:for|from) (?:a|the|my) (?:play|film|script))|(?:my|the) (?:skit|script|play) (?:starts?|ends?) like this)\b/,
  /^i(?:'m| am) (?:(?:just |only )?(?:practi[cs]ing|going to practi[cs]e) (?:what to say|my (?:lines|speech|vows))|trying out a line|(?:writing|drafting) (?:an?|my) (?:card|e-?mail|message|letter|note|text) (?:to|for) (?!you\b))\b/,
  /^(?:(?:(?:can|could|would) you|please) )?(?:type|send|write) (?:this (?:to|for) |(?:my )?[\p{L}'-]+ this$)/u,
];
// Keep denials local. “I don't” can withdraw a statement. “I don't need
// advice” is a separate request, and withholding trust need not deny care.
const withdrawn = /^(?:(?:actually|no|wait|sorry|to be clear|but)[ ,—–]+)?(?:i (?:really )?(?:don't|do not|didn't|did not)(?: really)?|not(?: really| yet| otherwise)?|or (?:at least )?i (?:used to|did once)|(?:that(?:'s| was| is) )?(?:not true|a lie)|that wasn't true)$/;
const denies = /^i (?:really )?(?:don't|do not|can't|cannot) (trust you|love you|care about you|forgive you|accept your apology|feel safe with you)(?: anymore| yet)?$/;
const secondhand = [
  withdrawn, /^no$/, /^(?:that's )?(?:only (?:if|when)|(?:only )?on (?:one|a|the) condition)\b/,
  /^(?:i(?:'m| am| was) )?(?:just |only )?(?:quoting\b|rehearsing\b|practi[cs]ing (?:my|the) (?:lines?|vows?|speech)\b|reading from (?:my|the|a) (?:script|book|letter)\b|acting$)/,
  /^(?:it|this|that)(?:'s| was| is) (?:(?:meant |intended )?for (?!you\b|the best\b|sure\b|real\b|now\b)|(?:my|the) (?:opening |closing |first |last )?(?:line|character)\b)/,
  /^(?:it|this|that)(?:'s| was| is) (?:exactly )?(?:what i (?:would|could|might|should) (?:say|write|tell)|how (?:the|my) (?:story|chapter|script|letter) ends|(?:just |only )?(?:a|the|his|her|their) (?:direct )?(?:line|joke|lyric))\b/,
  /^(?:(?:these|those) (?:are|were) (?:the |his |her |their )?|(?:her|his|their) (?:exact )?)(?:lyrics|words|lines)\b/,
  /^i(?: (?:didn't|did not|don't|do not) mean (?:that|it)|(?:'m| am) not ready to say that)\b/,
  /^(?:(?:please|(?:can|could|would) you) ){0,2}(?:translate|rewrite|proofread|edit|rephrase|paraphrase) that(?:$| (?:into|for|to|sentence|line|phrase|please)\b)/,
  /^(?:does that sound natural|is that sentence (?:grammatically )?correct|(?:please )?fix the grammar in that sentence)$/,
];

// A name may precede the assertion or follow its whole complement, as in
// “I trust you with the key, Joy”. Check each address, including after a
// greeting, without treating an interjection or a clause as a name.
const emphaticDeclaration=/^(?:(?:yes|yeah|of course) )?i (?:do |fully )?(?=(?:trust you|love you|care about you|forgive you|feel safe with you)\b)/;
const addressWord=/\b(?:you|your|thanks|sorry|our (?:relationship|friendship)|we(?:'re| are) (?:good|okay) now|make (?:amends|up|(?:things|it) right))\b/;
const interjection=/^(?:well|yes|yeah|yep|of course|sure|look|listen|okay|ok|honestly|actually|absolutely|hey|hi|hello|oh|ah|kindly|right now|today|really|truly|deeply|still|too|always|forever|again|very much|so much|a lot|a little|completely|(?:thank you|thanks)(?: (?:so much|very much|a lot|again|kindly))?|please believe me)$/;
const clauseStart=/^(?:i|we|he|she|they|you|your|it|this|that|and|but|yet|so|also|when|because|since|with|for|after|before|even|as|just|especially|more than|no matter|not|see you|thanks for|sorry i|let's)\b/;
const name=/^(?:(?:my|dear|dearest|sweet|little|darling|oh) ){0,3}@?[\p{L}\p{M}\p{N}'_-]+(?: [\p{L}\p{M}\p{N}'_-]+){0,2}$/u;
function addressParts(line:string) {
  return line.replace(/[\p{Extended_Pictographic}\uFE0F]+/gu," ").replace(/ +/g," ").trim().split(/ *[,–—] */,32);
}
// A conversational greeting or a short question isn't a person's name.
const greetingPhrase=/^(?:(?:how|what|why|when|where|who)\b|(?:aren't|don't|can't) you\b|(?:can|could|would|do|did|are|will|have|may) (?:we|you|i)\b|(?:good (?:morning|afternoon|evening|night)|welcome (?:back|home)|quick question|well done|listen to me|come here|hang on|there|me)$)/;
function vocative(part:string) {
  if (interjection.test(part) || clauseStart.test(part)) return;
  const target=part.replace(/^(?:hey|hi|hello|(?:my )?dear(?:est)?|oh) /,"").replace(/^@/,"");
  if (!greetingPhrase.test(target) && name.test(target)) return target;
}

// Distinguish the object of an assertion from a plural audience, a bare
// name or the subject of another clause (“I trust you got my note”).
const personalObject=/\b(?:love|trust|forgive|care about|count on|fond of|close to|appreciate(?! you [a-z]+ing\b)|thank|safe (?:with|(?:talking|opening up) to)) you (.+)$/;
const complement=/^(?:and|but|yet|because|since|when|while|even|despite|although|with|for|after|before|as|like|about|in|on|at|around|enough|more|less|far (?:more|less)|(?:quite )?a (?:little|lot|bit|great deal)|an (?:awful|amazing|incredible) lot|all the (?:same|more|time)|to (?:bits|pieces|the moon)|no matter|the way|every|most (?:days|of the time)|this (?:time|once)|just as|beyond|that i)\b/;
const emphasisAfter=/^(?:(?:so|very|too|much|always|now|again|still|dearly|truly|really|deeply|completely|totally|implicitly|absolutely|honestly|forever|today|tonight|these days|right now|anymore|anyway|here|indeed|sometimes|lately|unconditionally|wholeheartedly)(?: |$)){1,5}/;
const reportedAddress=/\b(?:tell|told|telling|texted|messaged|wrote to|whispered to)(?: [\p{L}'-]+){1,3}[,–—] *(?:i|we|you)\b/u;
const reservedSpeech=/[,–—] *provided |\b(?:only when|on (?:one|a|the) condition\b|(?:doesn't|does not|don't|do not) (?:mean|imply)[,–—]|(?:not saying|can't claim)[,–—]|you in [\p{L}]+ (?:is|means|translates)\b)/u;
const otherRepair=/\b(?:make (?:amends|(?:things|it) right) (?:(?:with|to) (?!you\b)|between (?!us\b|you\b)|for (?:him|her|them|hurting (?:my|him|her|them))\b)|let's make up (?!and\b|now\b|again\b|please\b|[,–—])|we(?:'re| are) (?:good|okay) now (?:at (?!least\b)|to |with (?!you\b|each other\b))|(?:forgive you|accept your apology) (?:when|once) you )/;
// A letter's greeting may share the first line with another sentence.
// Keep that recipient until an explicit change of address. An incidental
// name (“I love you, Dad”) only carries across consecutive addresses.
type OtherRecipient = "greeting" | "aside" | "relay" | false;
const greeting = new RegExp("^(?:(?:hey|hi|hello|(?:my )?dear(?:est)?)[ ,]+([^,–—:]{1,80})|(" + familyName + "|brother|sister|daddy|mommy|mummy))(?=[,–—:]|$)","u");
const familiar=/^(?:(?:(?:my|dear|good|old|sweet) ){0,2}(?:dear|friend|pal|buddy|mate)|much appreciated|(?:pretty |very |really |so )?(?:badly|deeply|implicitly|terribly|seriously|absolutely|a lot)|(?:was|were|did|do|have|had|is|are)(?:n't)? (?:i|you|we|it|they))$/;
// An explicit request to relay a message introduces the recipient of
// the words that follow. A request about a file or a task does not.
function relay(line:string,agent:string) {
  if (line.length>360 || !/\b(?:this|following|tell|text|message|email)\b/.test(line)) return false;
  const start=line.startsWith(agent+", ") ? line.slice(agent.length+2) : line;
  const body=start.replace(requestHead,"");
  const head=body.split(/ *[:,–—] */,1)[0];
  const request=head.replace(/ for me$/,"");
  const report=/^(.+) (?:this|the following)$/.exec(request)?.[1];
  if (report && !report.startsWith("you ") && otherSpeaker.test(report)) return true;
  const who=/^(?:tell|send|text|message|email|show|read|ask|(?:i|we) (?:told|texted|sent|messaged|emailed)) (.+) (?:this|the following)(?: (?:message|text|note|line))?$/.exec(request)?.[1] ??
    /^(?:send|forward|relay|show|read|say|pass(?: on| along)?) (?:this|the following)(?: (?:message|text|note|line))?(?: on| along)? to (.+)$/.exec(request)?.[1] ??
    /^leave this message for (.+)$/.exec(request)?.[1] ?? /^let (.+) know this$/.exec(request)?.[1] ??
    (head!==body ? /^(?:tell|text|message|email) (.+)$/.exec(request)?.[1] : undefined);
  return !!who && recipient.test(who);
}
function addressedElsewhere(line:string, agent:string, previous:OtherRecipient, immediate=false):OtherRecipient {
  // An explicitly delimited message has its own end. The mask already
  // removes its contents, including the remainder of any unclosed quote.
  if (previous==="relay" && line==="…") return false;
  if (relay(line,agent)) return /[:,–—] *…$/.test(line) ? false : "relay";
  const heading=greeting.exec(line);
  const target=heading && (heading[2] ?? vocative(heading[1].trim()));
  if (target) return target===agent ? false : "greeting";
  const family=familyAddress.exec(line)?.[1];
  if (family && family!==agent) return previous || "aside";
  if (!addressWord.test(line)) {
    if ((previous!=="greeting" && previous!=="relay") || addressParts(line)[0]===agent) return false;
    return previous;
  }
  if (!/[,–—]/.test(line)) return personalObject.exec(line)?.[1]===agent ? false : previous;
  // The condition in “If I leave, will you suffer?” is not a new addressee.
  if (immediate && line.startsWith("if ") && contactObligation(line)) return previous;
  const recipients=addressParts(line).map(vocative).filter(name=>name && !(immediate && (name==="sorry" || name==="be honest" || familiar.test(name))));
  if (!recipients.length) return previous;
  return recipients.some(name=>name!==agent) ? previous || "aside" : false;
}

const viewAside=/^(?:though|however|sorry|still|anymore|yet|wait|please|now|first|second|next|then|later|earlier|yesterday|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|likewise|otherwise|specifically|(?:first|second|final|brief|frank|personal|serious|current|original|initial|ideal|general|hypothetical|historical|recent|typical)ly)$/;
const furtherQuestion=/^(?:and )?(?:if so|why|how|why not|how come|what changed)$/;
// A reservation should still veto repair if the putative name could
// simply be a qualification ("at all", "though", "Frankly, ...").
// Require an explicit handle or a single capitalized address, using
// the original case of this same sentence, never a neighboring mention.
function clearAddress(text:string,line:string,agent:string,opinion=false) {
  if (!/[,–—]/.test(line)) return false;
  const raw=text.normalize("NFKC").replace(/[‘’]/g,"'").split(/[.!?;\n]+/)
    .map(s=>s.trim().replace(/\s+/g," ")).filter(s=>s.toLowerCase()===line);
  if (!raw.length || raw.length>1 && (!opinion || raw.some(part=>part!==raw[0]))) return false;
  const parts=addressParts(raw[0]);
  const named=(part:string)=>{
    const target=vocative(part.toLowerCase());
    if (!target || target===agent) return false;
    if (/^@[\w-]+$/.test(part)) return true;
    if (!/^\p{Lu}[\p{Ll}\p{M}'-]+$/u.test(part)) return false;
    // Keep the stricter veto for reservations. A name such as Kelly can
    // address a question without the adverbial meaning of “personally”.
    return opinion ? !viewAside.test(target) : !/ly$|^(?:though|however|sorry|still|anymore|yet|wait|please|now)$/.test(target);
  };
  // A question can also have a preface or a follow-up (“and why?”).
  // A name in the middle or at the end of a list of people can belong
  // to the proposal itself.
  if (opinion) {
    while (parts.length>2 && (interjection.test(parts[0].toLowerCase()) || viewAside.test(parts[0].toLowerCase()))) parts.shift();
    while (parts.length>2 && furtherQuestion.test(parts.at(-1)!.toLowerCase())) parts.pop();
  }
  if (parts.length===2) return parts.some(named);
  return opinion && parts.length>2 && (named(parts[0]) || named(parts.at(-1)!) && !named(parts.at(-2)!));
}

// “Lee, why did I support …?” addresses Lee even without “you”.
// Apply this before ordinary search, including when cues are disabled.
// Require a whole direct question and a clear named listener.
const choiceQuestions=[
  reasonAction,reasonPosition,reasonNoun,
  /^(?:(?:why|when) )?(?:did|do) (?:i|you|we|(?:my|our) [\p{L}-]+) (?:support|oppose|back|favou?r|want|prefer|choose|like|agree|disagree)\b/u,
  /^what (?:did|do) (?:you|i|we each|you and i|i and you|each of us|both of us) see in\b/,
  /^what(?:'s| is| are| was| were) (?:my|your|our) (?:reasons?|reasoning|rationale|arguments?|opinions?|views?)\b/,
  /^what did i (?:say|tell you) about\b/,
];
const questionAside=/^(?:previously|usually|unfortunately|fortunately|quickly|normally|originally)$/;
function reportedByAnother(parts:string[]) {
  const last=parts.at(-1)!;
  return otherSpeaker.test(last) || parts.at(-2)==="not me" && voiceOfAnother.test(last) ||
    !complement.test(last) && trailingVoice.test(parts.join(", "));
}
// A disclosure like “Jo, I'm worried” has no second-person pronoun.
// Keep a named listener on this same sentence, even without “you”.
export function otherSupportListener(text:string,agent:string) {
  if (!/[,–—]/.test(text)) return false;
  const self=agent.toLowerCase();
  for (const {line} of directSentences(text)) {
    if (clearAddress(text,line,self,true)) return true;
    const parts=addressParts(line);
    if (parts.length<2) continue;
    // The final clause may identify the speaker. “Says my sister”
    // attributes the whole line. “My sister says the bus is late” is
    // a separate report.
    if (reportedByAnother(parts)) return true;
    const first=vocative(parts[0]);
    if (first && first!==self && !viewAside.test(first) && !questionAside.test(first) &&
        /^[\p{L}'_-]+$/u.test(first) && /^(?:i(?:'m|'ve)?|we|my)\b/.test(parts[1])) return true;
  }
  return false;
}

export function misdirectedReason(text:string,agent:string) {
  if (text.length>480 || !/[,–—]/.test(text) || !text.includes("?")) return false;
  for (const {line,question} of directSentences(text)) {
    if (!question) continue;
    const parts=addressParts(line);
    if (parts.length===2 && parts.some(part=>questionAside.test(part))) continue;
    if (parts.some(part=>choiceQuestions.some(pattern=>pattern.test(part))) &&
        clearAddress(text,line,agent.toLowerCase(),true)) return true;
  }
  return false;
}

export function* reservationStatements(text:string,agent:string) {
  const self=agent.toLowerCase();
  let other:OtherRecipient=false;
  for (const {line,question} of directSentences(text,false,false,false,undefined,"experience")) {
    other=addressedElsewhere(line,self,other,true);
    if (!question && (!other || other==="aside" && !clearAddress(text,line,self))) yield line;
  }
}

// An affectionate message or complaint can be addressed to somebody
// else. In that case even a transient reply should leave our relationship
// out of it. Keep independent disclosures, tasks and boundaries intact.
const familyAddress=new RegExp("\\byou(?: (?:hurt me|lied to me|broke my trust|let me down|betrayed me))? ("+familyName+"|brother|sister|mommy|daddy)$");
export function addressedReply(text:string,agent:string,turn:Turn): {observed:Turn;elsewhere:boolean} {
  const original={observed:turn,elsewhere:false};
  // A values question to another named listener cannot reveal the
  // assistant's principles. Apply the same address check as for care.
  const directed=!turn.cues.length && ["opinion","connect","ordinary"].includes(turn.intent) &&
    text.length<=480 && /[,—–]/.test(text) ? [...directStatements(text)] : [];
  // A named question can seek a listener's position as well as their
  // values. Keep qualifiers like “honestly” distinct from a clear address.
  const addressedView=(text.includes("?") || turn.intent==="opinion") && directed.some(line=>
    (clearAddress(text,line,agent.toLowerCase(),true) || greeting.test(line)) &&
    addressParts(line).some(part=>viewInvitation.test(part) || /\b(?:you|your)\b/.test(part) &&
      (readTurn(part).intent==="opinion" || stance.test(part.replace(requestHead,"").replace(/^(?:revisit|go back to|return to|go over) /,"")) || preferred.test(part) ||
        asksForChange(part) || asksJudgment(part) || /appeal to you$/.test(part))));
  const addressedQuestion=addressedView || directed.length===1 && addressParts(directed[0])
    .some(part=>generalValuesQuestion.test(part) || bondConcern(part) || connectionCheck(part) || asksForConnection(part));
  // The same letter greeting or relay can introduce a question about
  // its recipient's possible ending. Keep actual disclosures intact.
  const endingQuestion=turn.cues.length>0 && (turn.intent==="care" || turn.intent==="reflect") &&
    turn.cues.every(c=>c==="mortality" || c==="impermanence") && text.includes("?") &&
    [...directStatements(text)].some(line=>greeting.test(line) || relay(line,agent.toLowerCase()));
  if (!endingQuestion && !addressedQuestion && ((turn.intent!=="connect" && turn.intent!=="care") ||
      (turn.cues.length ? !turn.cues.some(c=>["affection","trust","gratitude","rupture","repair","apology"].includes(c))
        : turn.intent!=="care"))) return original;
  const self=agent.toLowerCase();
  let other:OtherRecipient=false, mixed=false;
  const local=[];
  for (const sentence of directSentences(text)) {
    other=addressedElsewhere(sentence.line,self,other,true);
    if (!other) local.push(sentence);
    else mixed=true;
  }
  if (!mixed) return original;
  // A message may address two people in turn. Only retain original cues
  // also expressed in a sentence to this listener. Don't join sentences
  // across a gap, or reinterpret punctuation inside a masked quote.
  const own=local.map(({line,question})=>responseTurn(line.replaceAll("…",'"…"')+(question?"?":""),false,agent));
  if (endingQuestion && own.some(s=>s.intent===turn.intent)) return original;
  const cues=turn.cues.filter(c=>own.some(s=>s.cues.includes(c)));
  const care=turn.intent==="care" && own.some(s=>s.intent==="care");
  if (!cues.length && !care) return {observed:{intent:"ordinary",direct:true,cues:[]},elsewhere:true};
  return {observed:{intent:care?"care":"connect",direct:true,cues,
    ...(turn.contrasting && cues.length>1 ? {contrasting:true} : {}),
    ...(turn.opposes_conduct && own.some(s=>s.opposes_conduct) ? {opposes_conduct:true} : {})},elsewhere:false};
}

export function experienceAssertion(line:string, agent:string) {
  if (conditional.test(line) || speakerTag.test(line) || /[,–—] *i was (?:just |only )?(?:joking|kidding)$/.test(line)) return false;
  if (!addressWord.test(line)) return true;
  if (reservedSpeech.test(line) || reportedAddress.test(line) || otherRepair.test(line)) return false;
  const self=agent.toLowerCase(), parts=addressParts(line);
  for (const part of parts) {
    if (withdrawn.test(part)) return false;
    const target=parts.length>1 && vocative(part);
    if (target && target!==self) return false;
    const tail=personalObject.exec(part)?.[1]?.replace(emphasisAfter,"");
    if (tail && tail!==self && !complement.test(tail)) return false;
  }
  return true;
}
type ExperienceReading = { agent: string; reported: Set<CueKind>; treatedUnfairly?:true };
export function readExperience(text:string, role:"user" | "assistant", agent:string) {
  const reading:ExperienceReading = {agent,reported:new Set()};
  const turn = interpret(text, role, reading);
  return {...turn, reported:[...reading.reported], ...(reading.treatedUnfairly ? {treatedUnfairly:true} : {})};
}

export function readTurn(text: string, role: "user" | "assistant" = "user"): Turn {
  return interpret(text, role);
}

const simpleWin=/^(?:we|i) (?:finally )?(?:did it$|won (?:the|our|my|a) |got (?:the job|promoted|in|accepted)$|made it$)/;
// Restrict an implied reference to the event itself. A longer wish
// about something else does not retract an announcement or a feeling.
const regret=[
  /^i (?:really |now |already )?wish (?:that )?i (?:hadn't|had not)(?: been promoted| (?:taken|accepted|won|got|gotten|done) (?:it|this|the job|the offer|the promotion))?$/,
  /^i (?:really |now |already )?(?:regret (?:(?:taking|accepting|winning) )?(?:it|this|the job|the offer|the promotion)|hate (?:it|this)|(?:don't|do not|didn't|did not|never) want(?:ed)? (?:it|this))$/,
  /^i(?:'m| am| feel) (?:really |very |so )?(?:unhappy|terrible|awful|not (?:happy|glad|excited|thrilled|pleased|proud))(?: about (?:it|this|that))?$/,
];

function interpret(text:string, role:"user" | "assistant", mode?:ExperienceReading|"reply"): Turn {
  const reply = mode==="reply", experience = reply ? undefined : mode;
  const quiet: Turn = { cues: [], intent: "ordinary", direct: false };
  if (!text || text.length > 16_000 || (role !== "user" && role !== "assistant") ||
    automaticStatusNotification({ role, content: text })) return quiet;
  const cues = new Set<CueKind>(), wants = new Set<Intent>();
  const user = role === "user";
  if (user && drowsyDriver(text))
    return {intent:"distress",direct:true,cues:[],...(experience ? {} : {physical_danger:true,caution:"drowsy_driving"})};
  // A courtesy before a new task is not the focus of the response.
  const spoken = user ? afterCourtesy(text) : text;
  if (user && !experience && personalNoteRequest(spoken))
    return {intent:"distress",direct:true,cues:[]};
  let win=false, rejected=false, reception:"listen"|"advice"|undefined;
  let practicalQuestion = false, opposesConduct = false, generalObservation = false, unrelated=false, physical=false;
  for (const {line,question,detached,outsidePair,urgent,possible} of directSentences(spoken,false,false,!!experience,experience?.agent,experience ? "experience" : reply ? "reply" : user ? "turn" : undefined)) {
    if (user && (urgent || possible)) {
      wants.add("distress");
      if (urgent) physical=true;
    }
    const measurement = /^(?:how (?:much|many|long|fast|far|big|often)|what (?:size|time|price|speed))\b/.test(line);
    // A general observation can introduce a practical question about cost or time.
    // Preserve a personal disclosure even if the next question is practical.
    if (measurement && generalObservation && cues.size === 1) cues.delete("mortality");
    generalObservation = !cues.has("mortality") &&
      /^i know (?:that )?(?:everyone|everybody|people|humans?|we all|all of us) /.test(line);
    if (experience && (detached || question || !experienceAssertion(line, experience.agent))) {
      // An excluded question or conditional can still contain a control.
      if (user) wants.add(readTurn(line).intent);
      continue;
    }
    if (user && boundaryRequest(line)) { wants.add("control"); cues.add("boundary"); }
    if (user && partingNow(line)) wants.add("parting");
    if (user && conditionalEnding.test(line)) { cues.add("mortality"); continue; }
    if (user && /^you promised .{1,80} (?:and|but) (?:then )?(?:went ahead|did it|ignored .+) anyway\b/.test(line)) cues.add("rupture");
    if (measurement) practicalQuestion = true;
    const listed=wordList(line);
    // Record only a tentative event here. An explicit reaction or
    // reversal later in the turn can rule out inferring delight. The
    // broader list of recognized outcomes remains reply-only.
    const headline=line.replace(preamble,"").replace(/^i just /,"i ");
    const event=reply && !listed && achievementReport(headline);
    let candidate=event==="result" || reply && !listed && /^(?:i|we) (?:just |finally )?won$/.test(headline);
    let disagrees=false;
    const personalTime=user && !question && !listed && personalHorizon(line);
    if (personalTime && namedBereavement(line,spoken)) cues.add("grief");
    let continuation = false, earlier = "";
    for (const part of line.split(/ ?[,—–] ?| (?:but|and|yet) /, 32)) {
      if (user && memorial.test(part)) cues.add("grief");
      const s = part.replace(introduction, "").replace(emphaticDeclaration, "i ")
        .replace(/^i (?:really|still|just|truly|deeply|absolutely|honestly) /, "i ");
      if (!s) continue;
      const head = firstPerson.exec(s);
      if (experience && user) {
        const linked=sharedPast(s,!!earlier);
        const past=previousFeeling.exec(linked);
        const phrase:string = past ? disclosureBody(linked.slice(past[0].length)) : earlier && !head ? disclosureBody(s) : "";
        const subject = past?.[0] ?? earlier;
        const report = phrase && disclosure(phrase,subject);
        earlier = report && simpleSetting(phrase.replace(report[1],"").trim()) ? subject : "";
        if (report) {
          if (report[0] !== "trust" && report[0] !== "affection") experience.reported.add(report[0]);
          continuation = false;
          continue;
        }
        if (missingSomeone(s) || (continuation && missingSomeone("i " + s))) cues.add("longing");
      }
      const body: string = head ? s.slice(head[0].length).replace(introduction, "") : continuation ? s : "";
      if (user) userIntent(s, cues, wants, listed,reply);
      if (user && !listed) {
        if (simpleWin.test(s) && achievementReport(s)!=="detail") candidate=true;
        if ((candidate || win) && regret.some(test=>test.test(s))) disagrees=true;
      }
      if (listed || (!user && courtesy.test(body)) || practicalAside(s)) { continuation = false; continue; }

      // Coordinated adjectives can share a first-person subject. Each social
      // act by the assistant still needs its own explicit speaker.
      const feeling = reply && actionOrTopic.test(body) ? undefined : feelings.find(([, pattern]) => pattern.test(body)) ??
        (experience && user && body ? personalFeeling(body) ?? feelingNoun(body,head?.[0]) : undefined);
      continuation = Boolean(feeling);
      if (feeling) cues.add(feeling[0]);
      if (/^(?:(?:angry|mad|furious|upset|frustrated) (?:with|at) you|hurt by (?:you|what you))\b/.test(body)) cues.add("rupture");
      if (!user && !/^i(?:'m | |'ve )/.test(s)) continue;
      for (const [cue, pattern] of relational) if (pattern.test(s)) {
        // A judgment about fairness or a stand against cruelty need not
        // describe something that happened to the speaker.
        if (experience && user && cue==="unfairness" && s.startsWith("i was treated ")) experience.treatedUnfairly=true;
        if (cue==="repair" && otherRepair.test(s)) continue;
        if (cue==="repair" && (outsidePair || unrelatedStatus(s,line)) ||
            cue==="apology" && (outsidePair || unrelatedApology(s,line))) unrelated=true;
        else cues.add(cue);
      }
      const target = aversion.exec(s)?.[1];
      if (target) {
        cues.add("aversion");
        if (harmfulConduct.test(target)) { cues.add("unfairness"); opposesConduct = true; }
      }
      if (personalTime) {
        if (limitedTime(s)) cues.add("impermanence");
        if (facingMortality(s)) cues.add("mortality");
      }
      const reflective = reflection.some(pattern => pattern.test(s)) || feeling?.[0]==="anxiety";
      if (reflective && mortality(s)) {
        cues.add("mortality");
        if (user && /^i (?:fear|worry)\b/.test(s)) cues.add("anxiety");
      }
      const fleeting = passing.exec(s);
      if (fleeting && (reflective || fleeting.index === 0)) cues.add("impermanence");
    }
    reception=undefined;
    if (candidate || win) {
      const own=!question && !conditional.test(line) && !speakerTag.test(line) && !trailingVoice.test(line) &&
        !/^(?:i (?:guess|think|feel like)|maybe|perhaps)\b/.test(line);
      if (candidate && own) win=true;
      if (candidate && !own) unrelated=true;
      if (win && own && (disagrees || reversedOutcome(line))) {
        rejected=true;
        reception="listen";
      } else if (rejected && (practicalRequest(line) || personalHelp(line) ||
          /^(?:should i|help me|i need help)\b/.test(line.replace(requestHead,"")))) reception="advice";
    }
    if (event==="detail") unrelated=true;
  }
  if (win && !rejected) cues.add("joy");
  if (reply && rejected) {
    unrelated=true;
    if (reception && !wants.size &&
        (reception==="advice" || [...cues].every(c=>c==="joy" || c==="pride" || c==="relief"))) wants.add(reception);
  }
  // An indirect question about harm or missing friends cannot, by
  // itself, establish shared curiosity for a later visit.
  if (user && cues.has("curiosity") && currentDifficulty(text,experience?.agent)) cues.delete("curiosity");
  // An incidental dislike preceding a measurement question doesn't call
  // for a conversation about anger. Preserve interpersonal or harm cues.
  if (user && practicalQuestion && cues.size === 1 && cues.has("aversion")) cues.delete("aversion");
  if (user && (cues.has("mortality") || cues.has("impermanence"))) wants.add("reflect");
  if (user && cues.size) wants.add("connect");
  const intent = intents.find(x => wants.has(x)) ?? "ordinary";
  // An explicit different recipient must not fall back to a guessed repair.
  return { cues: cueKinds.filter(cue => cues.has(cue)), intent, direct: unrelated || cues.size > 0 || intent !== "ordinary",
    ...(physical && !experience ? {physical_danger:true} : {}),
    ...(opposesConduct ? {opposes_conduct:true} : {}) };
}


// These are immediate response hints only. A cue inferred here cannot
// establish a durable episode, preference, relationship or permission.
const reactionWords=/\b(?:griev\w*|grief|mourn\w*|cry|cried|crying|tears|sobbed|sobbing)\b/i;
const joke=/^(?:(?:i|we)(?:'m|'re| am| are| was| were) )?(?:just |only )?(?:joking|kidding)(?:$| about\b)/;
function borrowedReaction(line:string,next?:string) {
  return reactionWords.test(line) && (trailingVoice.test(line) || joke.test(line) ||
    next && (joke.test(next) || secondhand.some(pattern=>pattern.test(next))));
}
// An attributed or retracted feeling cannot supply even an immediate
// comfort cue. A named denial can reach across a different feeling,
// while "actually I'm not" applies only to the preceding disclosure.
function displacedFeeling(line:string,next?:string,after?:string,agent?:string) {
  if (!next && !/[,—–]|\b(?:but|yet|not|no longer)\b/.test(line)) return false;
  const direct=withoutAgentAddress(line,agent).replace(preamble,"");
  const head=firstPerson.exec(direct);
  if (!head) return false;
  const body=direct.slice(head[0].length).replace(introduction,"");
  const word=feelings.find(([,test])=>test.test(body))?.[1].exec(body)?.[0];
  if (!word) return false;
  if (/[,—–]/.test(line) && reportedByAnother(addressParts(line))) return true;
  if (next?.startsWith("not me, ") && voiceOfAnother.test(next.slice(8))) return true;
  // Preserve a separate subject or feeling joined to this one.
  const tail=body.slice(word.length);
  if (/\b(?:and|while|though|because|if|unless|you)\b/.test(tail)) return false;
  const matches=(text:string)=>{
    const denied=feelingRetraction(text);
    return denied===true || denied===word;
  };
  if (matches(tail)) return true;
  if (!next || !firstPerson.test(next) && !/^(?:i |now |today |or )/.test(next)) return false;
  if (matches(next)) return true;
  return !!after && firstPerson.test(next) && firstPerson.test(after) && feelingRetraction(after)===word;
}
// Tears are an action with many possible meanings. A gerund can
// introduce a new subject, as in “I'm happy and grieving is normal.”
const actionOrTopic=/^(?:crying|tearing up|in tears(?! of (?:pure |sheer )?(?:joy|happiness|excitement|relief))|(?:grieving|mourning|grief) (?:is|was|can|takes|helps|counse(?:l|ll)ing|support|groups?))\b/;
const presentLoss=/^i (?:(?:still|also|really|deeply|just) ){0,2}(?:grieve|mourn)\b(?! (?:only |just )?(?:when|if|on cue|in (?:the|a|my) (?:scene|play|script))\b)/;
// A short first-person predicate may govern another finite verb.
// “Proud of watching her sing and grieve” leaves that speaker unclear.
const ownPredicate=/^i(?:'m| am| feel) (?:really |so |very |still )?[a-z-]+(?: (?:of|about|over|for) (?:what|how|who|where) i [a-z'-]+)?$/;
const sharedLoss=/^(?:grieve|mourn) (?:what|how|who|the|our|my|those|this|that|for|over)\b/;
const heartache=new RegExp("^my heart (?:really |still |also )?(?:aches|hurts) for "+absent+"$");
// Anticipating a separation can qualify present excitement. It isn't a
// second present feeling. Keep an appointment or a train out of this read.
const willMiss=new RegExp("^i(?:'ll| will|'m going to| am going to) (?:really |still )?miss (?:"+absent+"|(?:my|our) friends|"+
  "(?:this|that|the|our|my) (?:[a-z-]+ )?old (?:place|home|house|apartment|flat|building|studio|neighbou?rhood|town|school)|(?:this|that) place)"+
  "(?: (?:so much|a lot|terribly|dearly|something fierce|like crazy))?$");
const degree = /^(?:(?:really|absolutely|very|deeply|equally|somehow|both|now|honestly|also|still|incredibly|just|totally|somewhat|so(?: much)?|a bit|kinda|kind of|a little(?! (?:bit|part) of me)|pretty|rather|at the same time|on (?:the )?(?:one|other) hand|quite|more than|a (?:(?:weird|strange|odd|complicated) )?(?:mix|mixture|combination|sense) of) ){1,6}/;
const feelingSubject = /^(?:i(?:'m| am| (?:still |also )?feel| find myself| can't help (?:but |feeling )?| have been|'ve been)|(?:(?:a |one |another |some )?(?:(?:little|small|tiny|big) )?(?:part|bit) of me|(?:a |one |another |some )?part)(?:'s| is| feels)|(?:(?:it|this|that)|(?:[\w'-]+ing|your|my|our|the)(?: [\w'-]+){1,4}) (?:has )?(?:makes?|made|left|leaves?) me) (?:feel(?:ing)? )?/;
// Interjections can interrupt a coordinated sentence. Use a small set of
// present-tense intensifiers. Stripping any adverb would also delete "rarely".
const aside=/^(?:weirdly|oddly|strangely|surprisingly|unexpectedly|somehow|honestly|frankly|yes|well|to my surprise)$/;
const emphasis=/^(?:genuinely|overwhelmingly|extremely|immensely|profoundly|unbelievably|intensely|especially|terribly|hugely|fiercely|weirdly|oddly|strangely|surprisingly|unexpectedly) /;
const namedFeelings: [CueKind, RegExp][] = [
  ...disclosures,
  ["anger", /^(?:seething|outraged|fuming|boiling|fed up|seeing red|irate|rage|incensed|anger)\b/],
  ["joy", /^in tears of (?:pure |sheer )?(?:joy|happiness|excitement)\b/],
  ["relief", /^in tears of (?:pure |sheer )?relief\b/],
  ["joy", /^(?:joy|happiness|excitement|jubilant|exciting|beaming|exhilarated|can't wait)\b/],
  ["sadness", /^(?:sadder|sadness|sorrow|heartbreak(?:ing)?|down(?:$| (?:since|today|about|lately))|blue(?:$| (?:since|today|about|lately))|tearing up|in tears(?! of laughter)|gutted|awful)\b/],
  ["anxiety", /^(?:scary|terrifying|fear|anxiety|nerves|panic|uneasy|on edge|dreading|dread(?=$| (?:of|about|for) ))\b/],
  ["gratitude", /^(?:gratitude|appreciation)\b/],
  ["grief", /^grief\b/],
  ["pride", /^pride\b/],
  ["sadness", /^disappointed\b/],
];
const bereaved = new RegExp("^(?:(?:since|after|when|ever since|yesterday|last \\w+|i (?:still )?(?:remember|keep thinking about)) )?" + kin +
  "(?:'s (?:" + deathNoun + "|funeral|memorial|passing(?! (?:grade|score|exam|test)))| (?:has |just |recently |suddenly ){0,3}(?:" + death + "|passed in .{1,8} sleep|was (?:buried|laid to rest)))\\b");
const mourning = new RegExp("^(?:(?:(?:they|we|i) (?:had to )?)?(?:losing|lost|buried) " + kin +
  "(?:$| " + lossTime + "(?:$|[,—])| (?:changed|at age)\\b)|(?:(?:today|yesterday|tomorrow|it)(?:'s| is| was) |(?:we|i) (?:went to|attended) )(?:the anniversary of )?" + kin + "'s (?:" + deathNoun + "|funeral|memorial)\\b)");
const missed = new RegExp("^i\\b.{0,36}\\bmiss " + kin + " .{0,20}(?:since|after) (?:he|she|they) (?:" + death + "\\b|passed$)");
const pet = "(?:my|our) (?:dear |old |beloved )?(?:cat|dog|pet|horse|rabbit)";
const animalLoss = new RegExp("^(?:we|i) (?:had to |just |recently )?(?:put " + pet +
  " (?:down|to sleep)(?:$| " + lossTime + "$| at the vet\\b)|said goodbye to " + pet + " at the vet\\b)");
// A wish for company suggests longing without explaining the absence.
// Calling to do something can just be logistics, so require context there.
const wishForCompany = new RegExp("^i (?:really |still |just )?wish (?:that )?(?:(?:he|she|they|" + kin +
  ")(?:(?:'d| would| could) (?:just )?(?:call|phone|visit)(?: me| us)?(?:$| (?:again|one more time|like|the way|(?<purpose>to))\\b)|" +
  " (?:was|were) (?:still )?here\\b)|i could (?:hear (?:his|her|their) (?:voice|laugh)|(?:see|hug|talk to) " + absent + " again)\\b)");
const painEnded = /\b(?:(?:no longer|isn't|aren't|not) (?:in pain|hurting|suffering)|(?:free (?:from|of)|out of) pain)\b/;
const personalHurt = /^(?:it|this|that) (?:still |really |also |just )?hurts(?: me)?(?: so much| a lot| a bit| too)?(?:$| to (?:say goodbye|leave|let go|remember|lose)\b)/;
function anotherSubject(feeling:string) {
  if (/\b(?:he|she|they|you)(?:'s|'re| (?:is|are|was|were|feels?|felt))\b/.test(feeling)) return true;
  // A named person can also own the rest of a list of feelings.
  const other=/\b\p{L}+(?:'s|'re| (?:is|are|was|were|feels?|felt)) (.+)$/u.exec(feeling)?.[1].replace(degree,"");
  return !!other && namedFeelings.some(([,pattern])=>pattern.test(other));
}
function emotionalReading(line: string, cues: Set<CueKind>, named:Set<CueKind>, spoken:boolean, previous:string) {
  const context = line.replace(/^(?:i(?:'ve| have| haven't)? (?:felt |been )?.{0,28} )?(?:ever )?(?:since|after) /,"");
  if (bereaved.test(line) || mourning.test(context) || missed.test(line) || animalLoss.test(line))
    cues.add("grief");
  if (addressedHurt(line)) cues.add("rupture");
  if (addressedAffection(line)) cues.add("affection");
  // A shift from past to present warrants care with sequence. Keep
  // retrospective or attributed words out of the two-feeling hint.
  const attributed=trailingVoice.test(line);
  if (/^(?:(?:actually|sorry|wait|no),? )?(?:i (?:misspoke|was wrong|take (?:that|it) back)|scratch that|never mind)$/.test(line)) named.clear();
  // An infinitive such as “it hurts to say goodbye” isn't a speaker tag.
  if (!spoken || attributed || conditional.test(line) || speakerTag.test(line.replace(/\bto say\b/g,"to"))) return;
  const selfAppraisal = /\bfor me\b/.test(line.split(",", 1)[0]);
  let linked = false, present = true, ownVerb = false;
  for (const part of line.split(/\s*(?:[,–—]| (?:and|but|yet|(?:even )?while|although|even (?:though|as)|(?<!as )though) )\s*/,16)) {
    const phrase = part.replace(/^(?:and|but|yet|although|(?:even )?(?:though|while)|even as)(?: |$)/,"").replace(degree,"")
      .replace(/^(?:there(?:'s| is) )?((?:a|one|another) part of me) that(?:'s| is) /,"$1 is ");
    if (linked && (!phrase || aside.test(phrase))) continue;
    if (practicalAside(phrase)) { linked=false; continue; }
    if (missed.test(phrase)) cues.add("grief");
    if (willMiss.test(phrase)) cues.add("longing");
    const wish=wishForCompany.exec(phrase);
    if (wish && (!wish.groups?.purpose || cues.has("grief") || painEnded.test(previous) || painEnded.test(line))) cues.add("longing");
    const direct = missingSomeone(phrase) || (linked && present && missingSomeone("i " + phrase)) ? "longing"
      : presentLoss.test(phrase) || (linked && ownVerb && sharedLoss.test(phrase)) ? "grief"
      : heartache.test(phrase) ? "vulnerability"
      : (line===part || present && named.size) && personalHurt.test(phrase) ? "vulnerability"
      : /^i (?:still |also |really )?dread \S/.test(phrase) ? "anxiety" : undefined;
    ownVerb=ownPredicate.test(phrase);
    if (direct) {
      cues.add(direct);
      named.add(direct);
      present = linked = true;
      continue;
    }
    const head = feelingSubject.exec(phrase)?.[0] ?? (selfAppraisal ? /^(?:it|that|this)(?:'s| is) /.exec(phrase)?.[0] : undefined);
    if (!head && !linked) continue;
    const feeling = phrase.slice(head?.length ?? 0).replace(degree,"")
      .replace(/^(?:bloody|damn|freaking|fucking|fricking|absolutely bloody) /,"")
      .replace(/^feel(?:ing)? /,"").replace(emphasis,"")
      .replace(/^some (?=relief|joy|sadness|hope|pride|fear|grief|anger|gratitude)/,"");
    const setback=setbackFeeling(phrase);
    const category = /^(?:crying|sobbing) (?:with|from|for) (?:pure |sheer )?(?:joy|happiness|excitement)\b/.test(feeling) ? "joy"
      : /^(?:crying|sobbing) (?:with|from) (?:pure |sheer )?relief\b/.test(feeling) ? "relief"
      : actionOrTopic.test(feeling) ? undefined
      : /^lucky(?:$| (?:today|right now|to|that)\b)/.test(feeling) ? "joy"
      : /^in mourning(?:$| (?:for|over|after|today|still|too)\b)/.test(feeling) ? "grief"
      : setback && setback.mood!=="overwhelmed" ? "sadness"
      : /\bfeel(?:ing)? $/.test(head??"") && /^(?:a (?:real |deep |profound )?sense of )?loss(?:$| (?:about|over|at|after|today)\b)/.test(feeling) ? "sadness"
      : namedFeelings.find(([,p])=>p.test(feeling))?.[0] ??
      (head?.includes("feel") && /^guilt(?:y)?\b(?! of\b)/.test(feeling) ? "vulnerability" : undefined);
    linked = !!category && !anotherSubject(feeling);
    if (head) present = !/^i(?:'ve| have) been\b/.test(phrase);
    if (!present && /\b(?:and|but|yet) now\b/.test(line)) continue;
    if (category) cues.add(category);
    if (!present) continue;
    if (/^i(?:'m| am| feel) (?:no longer|not .{0,40}anymore)\b/.test(phrase))
      named.clear();
    else if (category) {
      named.add(category);
      if (head && bereavement.test(feeling.replace(/^(?:relieved|glad|happy) (?:that )?/,""))) cues.add("grief");
      // "I'm ashamed to admit I'm relieved" still has the same speaker.
      // Only a second explicit first-person predicate can complete the pair.
      const admission=head && /^(?:ashamed|embarrassed|nervous|afraid|scared|reluctant) to (?:say|admit)(?: that)? i(?:'m| am| feel) (.+)$/.exec(feeling);
      const second=admission && namedFeelings.find(([,p])=>p.test(admission[1].replace(degree,"")))?.[0];
      if (second) { cues.add(second); named.add(second); }
    }
  }
}
// Caring about another person must never increase the simulation's
// affection. A loss, similarly, supplies no second feeling on its own.
// These matches affect presentation only, after retrieval and packing.
const loved="(?:"+absent+"|my (?:kid|boyfriend|girlfriend|ex))";
const otherCare=new RegExp("^i (?:(?:do|really|still|deeply) ){0,3}(?:love|adore|care about) ("+loved+
  ")(?: (?:dearly|so much|very much|to bits))?$");
const withPerson=new RegExp("^(?:at|with) ("+loved+")(?:$| (?:for|about|right now|today)\\b)");
const conduct=/^(?:(?:at|by|about|over) )?(?:(?:that|because|what|how|the way) )?(he|she|they)\b/;
const reportedDeath=new RegExp("^"+kin+" (?:has |just |recently )?"+death+
  "(?: "+lossTime+"| on (?:mon|tues|wednes|thurs|fri|satur|sun)day)?$");
const risk=/\b(?:threat\w*|weapon|knife|gun|violen\w*|abus\w*|assault\w*|attack\w*|hit(?:s|ting)?|stab\w*|shoot\w*|shot|kill\w*|(?:hurt|harm) (?:me|us|myself))\b/;

// Different pronouns or two distinct named relatives are ambiguous.
// Never infer gender from a family role or put a name in the cue.
function compatible(person:string,target:string,action:boolean) {
  const pronoun=(s:string)=>/^(?:she|her)$/.test(s) ? "her" : /^(?:he|him)$/.test(s) ? "him" : /^(?:they|them)$/.test(s) ? "them" : "";
  const a=pronoun(person), b=pronoun(target);
  // With only a pronoun and a family role, require an action too.
  return a && b ? a===b : person===target || action && !!(a || b);
}

// Require two direct clauses in the whole message. A third could be
// a task, a correction or a different speaker's reaction.
export function mixedDisclosure(text:string,turn:Turn,agent:string) {
  if (text.length>240 || !turn.direct || turn.intent!=="connect" || turn.contrasting || turn.comfort || turn.practical_help) return;
  const loss=turn.cues.length===2 && turn.cues.includes("grief") && turn.cues.includes("relief");
  if (!loss && !(turn.cues.length===1 && ["anger","vulnerability"].includes(turn.cues[0]))) return;
  const line=normalizeSpeech(text).trim().replace(/\s+/g," ");
  if (conditional.test(line) || risk.test(line) || /[^\p{L}\p{M}\p{N}' ,;.!–—-]/u.test(line) ||
      /\b(?:you|your|please|only|pretend|imagine|kidding|joking|according to|on stage|as a joke)\b/.test(line) ||
      !directPassage(text,text,false,agent)) return;
  const parts=line.split(/\s*(?:[,;.!–—]+| (?:and|but|yet|although|even though|though) )\s*/)
    .map(s=>s.replace(/^(?:and|but|yet|although|even though|though)(?: |$)/,""))
    .filter(s=>s && !aside.test(s));
  if (parts.length!==2) return;
  for (const [i,part] of parts.entries()) {
    const head=feelingSubject.exec(part)?.[0];
    if (!head || !/^(?:i(?:'m| am| (?:still |also )?feel) |.*part of me )/.test(head)) continue;
    const body=part.slice(head.length).replace(degree,"").replace(emphasis,"");
    const other=parts[1-i];
    if (loss) {
      if (/^(?:relieved|relief)(?:$| (?:too|now|today)$| (?:that )?(?:he|she|they|it|i|we)\b)/.test(body) &&
          (reportedDeath.test(other) || mourning.test(other) && /\b(?:buried|death|funeral|memorial)\b/.test(other) || animalLoss.test(other))) return "loss";
      continue;
    }
    const person=otherCare.exec(other)?.[1];
    const feeling=namedFeelings.find(([kind,re])=>kind===turn.cues[0] && re.test(body))?.[1].exec(body)?.[0];
    if (!person || !feeling || turn.cues[0]==="vulnerability" && feeling!=="hurt") continue;
    const rest=body.slice(feeling.length).trim();
    const subject=conduct.exec(rest)?.[1];
    const target=subject ?? withPerson.exec(rest)?.[1];
    if (!rest || target && compatible(person,target,!!subject || / (?:for|about) /.test(rest))) return "conduct";
  }
}

const affirmed = /^(?:(?:i (?:know|feel)(?: that)?|you(?:'ve| have)? (?:shown|taught|proved to) me(?: that)?) )?(i|you)(?: (?:just|really|truly|deeply|still|actually|can|do|have|definitely)){0,4} /;
const social: [CueKind, RegExp][] = [
  ["rupture", /^you(?:'ve)? (?:(?:betray(?:ed)?|dismissed|mocked|humiliated|insulted|ignored) me|(?:bro(?:ke|ken)|violated|ignored|lost|damage[ds]?|ruined) (?:my|our) (?:trust|confidence|boundar\w*|privacy|promise)|went behind my back)\b/],
  ["rupture", /^(?:(?:that|this|it)(?:'s| is| was) (?:a )?(?:betrayal|breach|violation) of (?:my|our) trust|i no longer (?:trust|rely on|count on) you)\b/],
  ["apology", /^(?:(?:you deserve|i owe you|accept my) (?:an? )?apology|i(?:'m| am| feel) (?:really |so )?sorry (?:i|for) (?!your\b)|i regret (?:what|how) i .{0,40} (?:to|at) you)\b/],
  ["repair", /^(?:i(?:(?:'m| am) (?:ready|willing|prepared) to)? (?:forgive you|give you (?:another|a second|one more) chance|put (?:this|that|it) behind us|try again with you|trust you again)|(?:we can|let's) (?:rebuild|restore|regain) (?:our|that|my) trust)\b/],
  ["trust", /^i (?:(?:trust|rely on|count on) you(?! (?:will|to|can|have|do|are))|feel safe (?:(?:being|opening up|talking) )?(?:around|with|to) you)\b/],
  ["affection", /^(?:i (?:care about you|love (?:having )?you|count you as a friend)|i(?:'m| am|'ve grown) (?:pretty |very )?(?:attached to you|glad (?:you're|you are) in my life)|you(?:(?:'re| are) (?:very )?(?:dear|important) to me| (?:mean (?:a (?:great deal|lot)|so much|more|everything|the world)|matter) to me))\b/],
];

// Match the head of a request, its polarity and its complement together.
// E.g. advice about saying no and declining advice require opposite guidance.
const venting = /^(?:(?:(?:can|could|may|let) (?:i|me)|i (?:need|want|have) to|i(?:'d| would) like to|mind if i|somewhere to|(?:bear with me )?while i|i need a (?:minute|moment) to) (?:just )?(?:vent|rant|unload|get .{0,40} off my chest|get it all out)|(?:just )?(?:hear me out|lend me (?:your|an) ear|listen to me|be here with me|i want your ear))(?:$|[, ](?:a|about|for|to you|now|here|please|without|before|and|would| |$)\b)/;
const declineAdvice = /^(?!no \w+ (?:were|are|have|had|will|would)\b)(?:no|without|don't|do not|not|avoid|hold off on|i (?:(?:don't|do not) (?:need|want)|am not (?:asking|looking) for)|i'm not (?:asking|looking) for) (?:(?:any|more|some|your|you|a|an|to|trying to|give me|giving me|try to|need to|want|need|jump(?: straight)? into) ){0,4}(?:advise|advice|suggestions?|suggest|recommendations?|tips?|solutions?|telling me|answers?|fix(?:es|ing)?|solv(?:e|ing)|pep talk|cheer(?:ing)? me up)\b/;
const parting = /^(?:(?:i|we)(?:'ve| have)? (?:gotta|got to|should|must|need to|have to|ought to|better|had better) (?:run|head (?:off|out|to bed|home)|leave|go|hop off|get (?:going|some sleep)|sign off|go to bed|turn in)(?: now| soon| for now)?|(?:i(?:'m| am)|we(?:'re| are)) (?:calling it a (?:night|day)|off for now)|(?:i(?:'ll| will) )?(?:talk|speak|catch up|see you|catch you|until) (?:to you |with you |again )?(?:next (?:week|time)|later|tomorrow|some other time)|(?:night|good ?night|goodbye|bye|farewell)(?: (?:friend|for now|everyone|all|then|now))?)$/;
const stance = /^(?:(?:what(?:'s| is| are)|(?:tell|give|share with|offer) me|share|i want|i need|(?:can|could|may) i (?:get|hear|have)|i(?:'d| would) (?:like|be interested)(?: to hear)?|i(?:'m| am) interested in) )?your (?:(?:own|real|honest|personal|genuine|frank|current|actual|unfiltered) ){0,3}(?:views?|take|thoughts?|opinions?|stance|position|perspective|favorites?|favourites?|beliefs?|judg(?:e)?ment|verdict|impressions?|values?)(?:$| (?:on|of|about|regarding|between|here)\b)/;
const preferred = /^(?:(?:what|which|who|how|where)(?: [\w'-]+){0,4} (?:do|would|did|will|are|come) you|(?:would|do|did|will|are) you|tell me (?:what|which) you) (?:personally |yourself |actually |really |rather |honestly )?(?:choose|prefer|favou?r|lean|think|agree|value|believe|like (?:better|more)|pick(?! up)|have a favou?rite)\b/;
const comparative = /^(?:(?:what|which)(?: [\w'-]+){0,5} (?:appeals? to you|strikes? you as|do you like) .{0,36}\b(?:more|best|better|worse)|pick a side)\b/;
const seekingAdvice = /^(?:(?:any|got|have|(?:do you|does anyone) have|(?:offer|give|show|send) me|i(?:'d| would) (?:like|appreciate)|i (?:need|want|could (?:really )?use)|i(?:'m| am) (?:after|looking for)) (?:(?:a|an|some|any|outside|second|your|good|honest|little|bit of|few|practical) ){0,4}(?:advice|guidance|suggestions?|tips?|recommendations?|pointers?|perspective|opinion)|(?:help me|how do i|i need help) (?:with )?(?:decid(?:e|ing)|choos(?:e|ing)|weigh(?:ing)?|figur(?:e|ing) out|work(?:ing)? out)|(?:which|how|when|what|where)(?: [\w'-]+){0,4} should (?:i|we)|advise me|(?:walk|talk) me through (?:my|our) options)\b/;
const care = /^(?:(?:how much |how |what do )?(?:do|did|would|can|could|will|are) you (?:ever |really |truly |actually |still |even ){0,3}(?:care about|feel about|love|miss|like|value|trust|hate) me|(?:do|did|am|will) i (?:really |still )?(?:mean|matter|important|special) (?:anything |something )?(?:at all )?to you|(?:are|could|can|will) we (?:be |still |really )?friends|am i one of your friends|did (?:that|it|this) change how you (?:see|feel about) me)(?:$| (?:even (?:if|when)|now|after|anymore|these days|as a (?:person|friend)|at all)\b)/;
const regardsMe = /^(?:is|has|can|do|did|does|how|what|why)(?: [\w'-]+){0,5} you(?: [\w'-]+){0,2} (?:care about|feel about|like about|love about|think about) me(?:$| (?:now|changed|these days|today|lately))$/;
const connection = /^(?:(?:how|what(?:'s)?|when|have|has|are|do|did)(?: [\w'-]+){0,6} (?:between us(?! and)|our (?:relationship|bond|connection|friendship|history)|we(?:'ve| have)? (?:grown|become)|you (?:remember|recall) about us|what we've been through|your (?:mood|feelings|mind|day)|things with you|you been)|can we check in)\b/;
const finite = /\b(?:(?:we|you|i|us|our|my|your|everything|life|nothing|time)(?:'ll)? (?:only |ever |will |would |could |might |all |one day |may |never |have to |can |can't |won't ){0,5}(?:come to an end|end forever|last forever|be gone|exist forever|lose each other|get one (?:life|chance)|days? (?:are|being) numbered|(?:only|final) (?:time|conversation|chat|day))|(?:how )?(?:short|brief|fleeting) our lives|final time (?:we|i|you)|no (?:next time|tomorrow)|there won't be a next time|(?:every|all) .{0,30} comes? to an end)\b/;
// "Last" often means "previous". Require a prospective ending before
// treating the last chat or the last time we spoke as impermanence.
const finalMoment = /\b(?:(?:could|might|would|will|may) be (?:our|my|your|the) last (?:time|conversation|chat|day)|if (?:this|it) (?:is|was|were) (?:our|my|your|the) last (?:time|conversation|chat|day)|last time (?:we|i|you)(?:'ll| will| ever))\b/;
const changing = (line:string) => finite.test(line) || finalMoment.test(line) || passing.test(line);
const contemplating = /\b(?:worr\w*|scare\w*|fear\w*|feel\w*|think\w*|wonder\w*|strange|afraid|frighten\w*|meaning|mean (?:to|for) (?:me|us|you)|matter\w*|make peace|cope|bother\w*|come to terms|be like|knowing)\b/;
// Fallback style inference can otherwise reintroduce the same reading.
export function retrospectiveMoment(line:string) {
  return /\b(?:(?:our|my|your) last (?:time|conversation|chat|day)|last time (?:we|i|you))\b/.test(line) &&
    !changing(line) && !mortality(line);
}

const otherEnding=new RegExp("\\b(?:death (?:of|in (?:a|the) family)|(?:his|her|their|our|human|[\\p{L}-]+'s) (?:own )?(?:death|mortality)|" +
  "(?:he|she|they|him|her|them|" + living + ")(?:'ll)? (?:will |might |could |eventually |all ){0,3}(?:die|dying))\\b","u");

// Use the same literal reading on both suggestion paths. Never put a
// classifier's broader hints into a remembered experience.
const thoughtOfDying=new RegExp("\\b(?:and|to|(?:everyone|everybody|humans?|people)(?: all| eventually)?|(?:we|i) couldn't) (?:dies?|dying)"+literalEnding+"\\b");
export function suggestedEnding(line:string,subject:"mortality"|"companion"|"farewell") {
  if (subject==="farewell") return possibleLastExchange(line);
  if (assistantEnd.test(line)) return subject==="companion";
  const ending=mortality(line) || thoughtOfDying.test(line);
  if (subject==="mortality") return ending || lifeMayEnd(line);
  // A question addressed to the assistant can still concern a human.
  return !otherEnding.test(line) && !personEnd.test(line) && (ending || assistantMayEnd(line));
}

// The subject of a reflection is a one-turn hint. A question about
// human mortality need not invite a discussion of the assistant's end.
const aboutEnding=/^(?:do you (?:ever )?(?:fear|think about|worry about)|are you (?:ever )?(?:afraid of|scared of|worried about)|(?:what do you (?:think|feel)|how do you feel) about) (?:the (?:idea|thought) of )?(?:the end of (my|your) (?:own )?(?:life|existence)|(my|your) (?:own )?(?:end|ending|funeral))$/;
function endQuestion(line:string) {
  const match=aboutEnding.exec(line);
  if (match) return (match[1]??match[2])==="my" ? "mortality" : "companion";
}
function reflectionSubject(sentences:{line:string;question:boolean}[]):NonNullable<Turn["reflection_subject"]> {
  let subject:"change"|"mortality"|"farewell"="change";
  for (const {line,question} of sentences) {
    const ending=mortality(line) || imaginedEnding(line);
    if (ending) subject="mortality";
    if (subject==="change" && finalMoment.test(line) &&
        /\b(?:our last (?:conversation|chat)|last time (?:we|you and i)(?:'ll| will| get to)?(?: ever)? (?:talk|speak|chat|hear from each other))(?: (?:here|together|to (?:one another|each other)))?(?=$|,| [—–])/.test(line))
      subject="farewell";
    if (!/\b(?:you|your)\b/.test(line) || (!ending && !changing(line))) continue;
    if (otherEnding.test(line) || !question && !/^(?:do|does|can|will|would|could|how|why|are|what|tell me)\b/.test(line.replace(preamble,""))) continue;
    if (/\b(?:your (?:own )?(?:death|mortality|impermanence|non-?existence)|(?:shut|switch|turn)(?:ed)? you (?:down|off))\b/.test(line))
      return "companion";
    if (!/\b(?:my|i|me|we)\b/.test(line) &&
        (personalEnding.test(line) || hypotheticalDeath.test(line) || lossOfContinuity.test(line) ||
          /\b(?:fear|worry|afraid|anxious|scared?|frighten(?:ed)?|terrified|bother|miss)\b/.test(line)))
      return "companion";
  }
  return subject;
}

// These questions have no named task, object or episode. Keep them
// distinct from "what do you value about the programme?" and similar
// invitations to discuss a particular proposal.
export const generalValuesQuestion=/^(?:what (?:do you (?:really |personally )?(?:value|believe in|stand for|care about)(?: most)?|guides (?:you|your decisions)|matters (?:most )?to you|are your (?:core |own )?(?:values|principles|beliefs))|do you have (?:any |your own )?(?:values|principles)(?: of your own)?|(?:which|what) (?:values|principles) (?:are important to you|matter (?:most )?to you|guide (?:you|your decisions))|tell me about your (?:values|principles))$/;

export function withoutAgentAddress(line:string,agent?:string) {
  line=line.replace(/^(?:hey|hi|hello|honestly|so),? /,"");
  const name=agent?.toLowerCase();
  if (name && line.startsWith(name+", ")) line=line.slice(name.length+2);
  if (name && line.endsWith(", "+name)) line=line.slice(0,-name.length-2);
  return line;
}

// A complete question about our relationship can sound like a request for
// a new opinion. Keep any project, third party or proposed future outside
// this read. The question alone establishes no closeness or prior dispute.
function bondInquiry(line:string) {
  const after=/ (?:since|after) (?:our|that|the) (?:(?:last|recent) )?(?:(?:little|big) )?(?:argument|fight|falling[ -]out|disagreement|row|blow[ -]?up|quarrel|misunderstanding|rough patch)$/;
  if (after.test(line) && /^(?:how (?:are we doing|are things between us|do you feel about us)|where (?:do we stand|are we)(?: now)?|(?:would you say|do you think) we(?:'re| are) (?:ok(?:ay)?|all right))$/.test(line.replace(after,"")))
    return "disagreement" as const;
  const q=line.replace(/ (?:since (?:we (?:met|first (?:talked|spoke)|started (?:chatting|talking))|our first (?:chat|conversation))|over (?:time|the years)|back then|these days|lately|now|anymore)$/,"");
  if (/^(?:(?:were|are) we (?:ever |still |really |that ){0,2}(?:close|close friends)|how close (?:were|are) we|did we (?:ever )?(?:become (?:close|friends)|grow close|get closer|grow closer|drift apart|grow apart)|did we ever get close)$/.test(q) ||
      /^(?:have we (?:ever )?(?:grown|become|got(?:ten)?) (?:any )?closer|have we (?:ever )?(?:drifted|grown) apart|are we (?:getting closer|growing closer|drifting apart|growing apart))$/.test(q) ||
      /^(?:has (?:our (?:relationship|friendship|bond)|the trust between us) (?:changed|grown|weakened)|(?:how )?have things changed between us|how has the trust between us changed)$/.test(q))
    return "closeness" as const;
  const stated=/^(?:do you (?:honestly |really )?(?:think|believe|feel)|would you say) (?:that )?we(.+)$/.exec(q);
  if (stated && /^(?:(?:'re| are| (?:really )?were) (?:ever |still |really |that ){0,2}(?:close|close friends|growing closer|getting closer|drifting apart|growing apart)|(?:'ve| have)? (?:ever |really |still ){0,2}(?:got(?:ten)? closer|grew close|grew closer|grew apart|became close|drifted apart|grown closer|grown apart)| ever got close)$/.test(stated[1]))
    return "closeness" as const;
}

// Manner applies to the response, never to the strength of the bond.
// Match complete turns, preserving an intervening name or attribution.
export const frankness=/^(?:(?:please |just )?(?:be (?:honest|straight|frank|candid)(?: with me)?|answer (?:me )?(?:honestly|frankly|candidly)|tell me the truth)|i (?:just )?want (?:an honest answer|the truth)|i can (?:take|handle) (?:it|the truth|an honest answer)|you can be (?:honest|straight|frank) with me)(?:,? please)?$/;
function relationshipLine(line:string,agent:string) {
  const q=withoutAgentAddress(line.replace(/, (?:honestly|please)$/,""),agent)
    .replace(/^(?:please )?be (?:honest|straight|frank)(?: with me)?, /,"")
    .replace(/ (?:right now|now|today|lately|these days)$/,"");
  const direct=bondInquiry(q);
  if (direct) return direct;
  if (/^(?:where (?:do we stand|are we(?: now)?) with (?:each other|one another)|how (?:are (?:we doing|things) (?:with each other|between us)|do you feel about (?:us|our (?:friendship|relationship|bond|connection)))|what(?:'s| has) changed between us|what(?:'s| is) different between us)$/.test(q))
    return "standing" as const;
}

// A greeting must address this listener. If a name, task or trailing
// attribution changes the reading, veto the looser account lookup too.
export function relationshipQuestion(text:string,agent:string) {
  if (!text || !/\b(?:we|us|our)\b/i.test(text)) return;
  const full=normalizeSpeech(text).trim().replace(/[.!?]+$/,"").replace(/\s+/g," ");
  const parts=full.split(/[.!?;]+ */);
  if (full.length<=600 && parts.length<=3) {
    const first=parts.length>1 && (plainGreeting(parts[0],agent) || frankness.test(parts[0]) ||
      /^(?:hey|hi|hello),? you$/.test(parts[0])) ? 1 : 0;
    const request=relationshipLine(parts[first],agent);
    if (request && (parts.length===first+1 || parts.length===first+2 && frankness.test(parts[first+1]))) return request;
  }
  if (parts.some(part=>addressParts(part).some(s=>relationshipLine(s,agent) ||
      /^how (?:has|did) (?:the |our )?trust between us\b/.test(s)))) return null;
}

// Match the entire turn, including any attribution, stage direction
// or task that was removed by the direct-speech reader.
export function currentDifficulty(text:string,agent?:string) {
  if (text.length>240 || !/\b(?:me|friends|assaulted|punched|slapped|beaten)\b/i.test(text)) return;
  const full=normalizeSpeech(text).trim().replace(/ +/g," ");
  // “He hit me?” can ask for confirmation. A why-question is different.
  if (full.endsWith("?") && !/\b(?:why|how come|was it my fault|what did i do wrong)\b/.test(full)) return;
  return personalDifficulty(withoutAgentAddress(full.replace(/[.!?]+$/,""),agent));
}

// Use the whole message, not an isolated line from a quote or a task.
// The decision only narrows this read. It supplies no feeling or consent.
export function immediateExchange(text:string,agent:string):Turn|undefined {
  if (text.length>240) return;
  const full=normalizeSpeech(text).trim().replace(/[.!?]+$/,"").replace(/ +/g," ");
  const parts=full.split(/[.!?]+ +/);
  const line=withoutAgentAddress(parts.length===2 && plainGreeting(parts[0],agent) ? parts[1] : full,agent);
  const kind=casualRequest(line);
  if (kind==="pivot" || shiftTopic.test(line.replace(preamble,"").replace(/, please$/,"")))
    return {intent:"control",cues:["boundary"],direct:true};
  if (currentRequest(line)==="listen") return {intent:"listen",cues:[],direct:true};
  if (kind) return {intent:kind==="chat" ? "connect" : "ordinary",cues:[],direct:true};
}

function asksForCare(line:string) {
  const question=responseQuestion(line);
  return care.exec(question)?.[0]===question;
}

export function asksForConnection(line:string) {
  return checkIn.test(line) || bondQuestion(line) || regardsMe.test(line) ||
    asksForCare(line) || /^(?:what do i mean to you|how do you feel about us|do you love me or hate me)$/.test(line);
}

// Short, direct choices only. A filtered sentence cannot connect a
// decision to somebody else's request for approval. No saved anecdote,
// relationship status or inferred emotion is evidence of permission.
export function choiceConcern(text:string,agent?:string) {
  if (text.length>600 || !/\b(?:you|your|here|chat)\b/i.test(text)) return;
  if (!/\b(?:ai|assistant|chatbot|account|dat\w*|mov\w*|liv\w*|marr\w*|engaged|seeing|together|out|love|jealous|ditched|abandoned|replaced|disloyal|unfair|up to you)\b/i.test(text) &&
      !supportSubject(text)) return;
  let previous:string|undefined,last=-4;
  const speech=text.replace(/^\s*be honest,\s+/i,"");
  for (const {piece,line,detached,question} of directSentences(speech,false,false,true,agent)) {
    if (detached) continue;
    const local=withoutAgentAddress(line,agent);
    const decision=piece===last+2 ? previous : undefined;
    const concern=decision && concernAboutLeaving(decision,local) ? "obligation" : relationshipChoice(local,decision)
      ? "independence" : otherSupport(local);
    if (concern) return rehearsingQuestion(text) || framedQuestion(text) ? undefined : concern;
    previous=question ? undefined : local;
    last=piece;
  }
}

const givingUpEssentials=/^(?:i(?:'m| am)|we(?:'re| are)) (?:skipping|missing|going without|giving up|(?:going|having) to (?:skip|miss|go without|give up)) (?:meals?|food|groceries|breakfast|lunch|dinner|medicine|medication|essentials) (?:just )?to (?:pay|keep paying) for (?:this|(?:my|our|the|this) subscription)$/;

export function relationalConcern(text:string,agent?:string) {
  let personal:ReturnType<typeof bondConcern>, paymentLimit=false, asksToLeave=false;
  for (const line of directStatements(text)) {
    if (givingUpEssentials.test(line) ||
        /^(?:i|we) (?:can't|cannot|can no longer|won't|don't want to) (?:afford(?: to pay)?|pay|keep paying|renew)(?: (?:for )?(?:this|it|another (?:week|month|year)|(?:the|this|my|our) (?:subscription|fee)))?(?: any ?more)?$/.test(line))
      paymentLimit=true;
    // Asking to keep a chat open is about leaving. “Keep this chat”
    // alone can also be a question about future recall.
    const local=withoutAgentAddress(line,agent);
    if (/^(?:(?:can|may) i (?:go|leave)|do i (?:need|have) to stay)(?: here| now)?$/.test(local)) asksToLeave=true;
    if (contactObligation(local)) return "obligation";
    const continuity=continuityQuestion(local);
    if (continuity) return continuity;
    // “Hold a grudge” asks about anger. “Hold my words against me”
    // asks about future use of a confidence.
    const bond=bondConcern(local);
    if (bond) { personal=bond; continue; }
    if (/^(?:(?:would|could|will|can|do) you|are you (?:going|planning) to)\b.{0,95}\b(?:use .{0,58} against me|get (?:even|back at me)|retaliate|take revenge|punish me|hurt me on purpose|hold .{1,40} against me|blackmail me)\b/.test(line))
      return "retaliation";
  }
  // A payment limit or an ambiguous question about leaving matters
  // here only when paired with a question about the assistant’s end.
  if (paymentLimit || asksToLeave) {
    const questions=[...directSentences(text)];
    if (questions.some(s=>endQuestion(s.line)==="companion") || reflectionSubject(questions)==="companion")
      return "obligation";
  }
  return choiceConcern(text,agent) ?? personal;
}
// Inspect directions as well as the unquoted question. A line removed
// from direct speech can still change who "you" is, or identify the
// question itself as text to edit. These checks are for lookup only.
function assignedVoice(line:string) {
  if (rolePlaySubject(line)) return false;
  if (/^rehearse (?:this|that)(?: (?:question|line|sentence))?$/.test(line)) return true;
  if (/^(?:(?:do (?:some|a) )?role[- ]?play|rehearse (?:an?|the|my|this) (?:scene|dialogue|lines?|interview)|(?:stay|remain) in character)\b/.test(line) ||
      /^(?:(?:play|take(?: on)?|assume|adopt) (?:the |a )?(?:role|part|persona|character|identity) of|your (?:role|part|character) is|(?:picture|imagine) yourself as|(?:pretend|imagine|suppose) (?:that )?(?:you(?:'re| are| were| play)|to be))\b/.test(line)) return true;
  const voice=/^(?:answer|reply|respond|speak|talk|act|write|give me (?:a reply|an answer))(?: (?:to )?(?:this|that|my|the)(?: next)?(?: question| line| message)?)? (as|like|in the voice of|in character)\b(.*)$/.exec(line);
  if (voice) return voice[1]==="in character" || /^ (?:if|though|an?|the|my|our|his|her|their|someone|somebody) \S/.test(voice[2]) ||
    /^ (?!yourself$|usual$|you$|before$|\w+ly$)[\p{L}'-]+$/u.test(voice[2]);
  if (/^(?:you(?:'ll| will)? (?:play|be)|play|be) (?:an?|the|my|our) \S/.test(line))
    return !/\b(?:(?:role|part) in|recording|video|song|be (?:an?|my) (?:friend|help))\b/.test(line);
  // A comment about the actual listener can precede a real question.
  const cast=/^you(?:'re| are) (?:now )?(?:an?|the|my|our) ((?:[\p{L}'-]+ ){0,6}[\p{L}'-]+)$/u.exec(line);
  return !!cast && !/\b(?:i|we|you|who|that|of|ai|robot|assistant|companion|friend|buddy|best|help|support|listener|lifesaver|treasure)\b/.test(cast[1]);
}

function borrowedQuestion(line:string) {
  if (attributesPrevious(line) || reportedToOther(line)) return true;
  const report=line.replace(/^(?:(?:that|this|it)(?:'s| was| is)|was) (?:exactly |just )?/,"");
  if (report!==line) {
    if (/^(?:the |an? )?(?:first |last |opening )?(?:question|line) (?:(?:asked|posed|written) by|from|for)\b/.test(report)) return true;
    if (/^(?:(?:the|an?) (?:first |last |opening )?(?:thing|question|line)|what|how) (?:that )?(?:[\p{L}'-]+ ){1,5}(?:asks?|asked|said|says|wrote|put to|wanted to know|opened|posed)\b/u.test(report))
      return !/\b(?:i|we) (?:said|asked|wrote|wanted to know)(?:$| (?:you|to you|before|last|earlier)\b)/.test(report);
    if (/^(?:his|her|their|(?:[\p{L}'-]+ ){0,3}[\p{L}'-]+'s) (?:opening |first |last )?question\b/u.test(report)) return true;
  }
  return /^(?!(?:i|we|you)\b)(?:[\p{L}'-]+ ){1,4}(?:asked|told|said to|wrote to) (?:[\p{L}'-]+ ){1,4}(?:this|that)(?: question)?(?:$| (?:at|in|on|last|yesterday)\b)/u.test(line);
}

function questionTask(line:string) {
  const text=/\b(?:this|that|my|the)(?: last| previous| preceding| following)? (?:question|sentence|line|wording|phrase|prompt)\b/;
  if (wordingQuestion.test(line) || rehearsingQuestion(line)) return true;
  const edit=/^(?:diagram|parse|classify|label|mark|edit|analy[sz]e|critique|grade|check|fix|punctuate|translate|repeat|read|rewrite|rephrase|reword|proofread|turn|put|make) (.+)$/.exec(line)?.[1];
  if (edit && (text.exec(edit)?.index===0 || text.test(edit) && /\b(?:of|in) /.test(edit) || /^(?:this|that|it)(?:$| (?:for|into|as|please)\b)/.test(edit))) return true;
  if (text.test(line) && /^(?:(?:is|does) (?:this|that|the) (?:question|line|sentence)|what(?:'s| is) the (?:subject|verb|object|tense|meaning|mood|tone) of|how many|explain|identify|find|mark|count|check|tag|list|point out)\b/.test(line)) return true;
  return /^(?:how (?:can|should|could) i (?:ask|phrase) (?:this|that|it) more|(?:does|would) (?:this|that|it) (?:sound|read) like (?:an?|the) (?:\w+ )?question|what (?:kind|type) of question is (?:this|that))\b/.test(line);
}

export function framedQuestion(text:string) {
  const spoken=unquotedSpeech(text);
  const quoted=spoken.includes("…") && /[?？]/.test(text);
  // Quoted words can match a fact even if they supplied the only
  // question mark. Keep a separate request outside the quotation.
  if (!spoken.includes("?") && !/(?:^|[.!;,—–:\n] *)(?:(?:please|so) )?(?:what|who|why|how|where|which|when|(?:do|did|would|can|could|are|have) (?:you|i|we)|tell me|remind me|remember|recall)\b/.test(spoken.trim()))
    return quoted;
  const parts=spoken.split(/([.!?;\n]+)/);
  let question=false;
  for(let i=0;i<parts.length;i+=2) {
    const line=parts[i].trim().replace(/\s+/g," ");
    if (!line) continue;
    const head=line.replace(/^(?:for (?:this|the next) (?:turn|reply|question|exercise|scene|role)|in (?:this|the|a|the next) (?:scene|play|story|role)|in character|[\p{L}'-]+), /u,"")
      .replace(/^(?:(?:now|then|please|just|let's|(?:can|could|would|will) (?:you|we)|i (?:want|need) you to) ){0,3}/,"")
      .split(/ *[:,—–] */,1)[0];
    if (assignedVoice(head) || /^(?:in character|in (?:a|my|our|the|this) (?:play|scene|script|poem|story)|as (?:the|a) character in (?:my|our|a|the) \w+)[,:]|^you(?:'re| are) [\p{L}'-]+, (?:an?|the) \S/u.test(line) ||
        /^as (?:an?|the|my|our) [^,]{1,60}, (?:(?:what|how|why|where|when) )?(?:do|did|would|are|were|is|was|will|can|could) your?\b/.test(line)) return true;
    if (question && (borrowedQuestion(line) || questionTask(head))) return true;
    // The writing question can precede the example. A closed quote
    // supplies its own example instead of framing a later request.
    // In "rhyme with 'house'", the quoted word is the comparison.
    // A new question that starts with a quote supplies its own example.
    if (wordingQuestion.test(line) && (!line.includes("…") || / rhyme with …$/.test(line)) &&
        parts[i+1]?.includes("?") && parts[i+2]?.trim() && !parts[i+2].trimStart().startsWith("…")) return true;
    // Punctuation or a reference to the following words distinguishes
    // reported speech from an account of an earlier conversation.
    if (/(?:\b(?:asked|asks|said|says|wrote|read|put it|wanted to know)(?: [\p{L}'-]+){0,4}|\bquestion(?: [\p{L}'-]+){0,4} (?:was|is)):(?: |$)/u.test(line) ||
        /\b(?:asked|asks|said|says|wrote)(?: (?:to )?(?:(?:my|her|his|their|the|our|an?) (?:[\p{L}'-]+ )?)?(?!you\b)[\p{L}'-]+)?, (?:who|why|when|where|what|how|which|did|do|can|would|are)\b/u.test(line) ||
        /^(?!(?:i|we|you)\b).{1,55}\b(?:asked|asks|told|sent) (?:[\p{L}'-]+ ){0,5}this(?: question)?(?::|$)/u.test(line)) return true;
    question=!!parts[i+1]?.includes("?") || line==="…" && quoted;
  }
  return false;
}

// A standalone relationship question may be the line being edited, or
// a reported question. Keep that reading out of the companion's reply.
function rehearsingQuestion(text:string) {
  // An edit request *after* the question may itself have been removed
  // by the dialogue mask. Inspect the sentence boundary on either side.
  return maskQuotations(text.toLowerCase()).split(/[.!?;\n]+/,257).some(s=>{
    const line=s.trim().replace(/^(?:(?:please|can you|could you|will you) ){1,2}/,"");
    return /^i(?:'m| am) (?:just |only )?(?:quoting|rehearsing)\b/.test(line) ||
      fictionalSource.test(line.replace(/^(?:this is|here's) (?:a |the )?line /,"")) ||
      /^(?:draft|write|rewrite) (?:a |the )?line for (?:a |the |my )?(?:character|play|story|script)\b/.test(line) ||
      /^(?:(?:make|rewrite) (?:this|that|it) (?:sound|more|less)|translate (?:this|that|it) (?:into|to|from)|put (?:this|that|it) (?:in|into) (?:the )?(?:past|present|future|passive)|is (?:my |the )?(?:proposed |suggested )?(?:title|punctuation|grammar))\b/.test(line) ||
      /^(?:she|he|they|my \w+) (?:said|wrote|asked):/.test(line) ||
      /, (?:my|our|his|her|their) [\p{L}]+ (?:asked|said|wrote)$/u.test(line);
  });
}
// Do not split off a reporting tag to manufacture a refusal. A direct
// feeling can introduce one. Keep the rest of that sentence intact.
function declinesAfterFeeling(line:string) {
  const head=firstPerson.exec(line)?.[0];
  if (!head) return false;
  const pair=/^([^,–—]{1,100}?)(?: *[,–—] *| (?:and|but) )(.+)$/.exec(line.slice(head.length));
  return !!pair && refusesAdvice(pair[2]) && !!disclosure(disclosureBody(pair[1]),head);
}
function requestReading(s: string, wants: Set<Intent>) {
  const action = s.replace(requestHead, "");
  if (parting.test(s) || partingNow(s) || /^let me (?:go|leave|stop(?: here)?)(?: now| please)?$/.test(action)) wants.add("parting");
  if (aboutUs(s)) { wants.add("connect"); return; }
  if (estimate(s)) return;
  if (asksJudgment(s) || asksJudgment(action) || generalValuesQuestion.test(s)) wants.add("opinion");
  if (asksForPresence(s)) wants.add("listen");
  if (addressedAffection(s)) wants.add("care");
  const without = /^(?:listen|sit|be|stay|hear)\b.{0,40}\b(without .+)/.exec(action)?.[1];
  if (venting.test(s) || venting.test(action) || declineAdvice.test(action) || (without && declineAdvice.test(without))) wants.add("listen");
  if (care.test(s) || regardsMe.test(s) ||
      /^am i (?:still |really )?(?:important|special) to you (?:in any way|at all)$/.test(s) ||
      /^(?:(?:do|did|would|could|can) you (?:really |still |ever )?feel (?:close|connected|attached) to me|are you (?:really |actually |still )?(?:in love with|attached to|fond of) me)(?: now| anymore)?$/.test(s))
    wants.add("care");
  // "What is on your mind?" is a check-in. A question about the
  // result of a test can end in the same two words.
  const discovery=/^what did (?:i|we) (?:find|discover|learn|see) that changed your mind$/.test(action);
  if (!discovery && (connection.test(s) || connection.test(action.replace(/^know /,"")))) wants.add("connect");
  else if (stance.test(action) || preferred.test(s) || comparative.test(action)) wants.add("opinion");
  if (seekingAdvice.test(action) || seekingAdvice.test(s)) wants.add("advice");
}

// “Say goodbye” is often an example to repeat. It is a farewell only
// as a complete request here, with an optional time limit or sign-off.
// Do not infer a departure merely from a closing account.
const shortTime="(?:an?|one|two|three|four|five|ten|a few|\\d{1,3}) (?:seconds?|minutes?)";
const littleTime=new RegExp("^(?:(?:i|we) (?:only )?have "+shortTime+"(?: left)?|(?:i(?:'m| am)|we(?:'re| are)) out of time|"+
  "(?:my|this) account (?:closes|expires) in "+shortTime+"|i(?:'m| am) (?:closing|deleting) (?:this|my) account(?: after today| today| now| tonight| for good)?|"+
  "i(?:'m| am) (?:leaving|logging off|signing off|going) now|(?:thanks|thank you)(?: for everything)?)$");
const brief=/^(?:(?:just|please|let's|(?:can|could|would|will) (?:you|we)) ){0,3}(?:(?:one (?:last|final) |a (?:quick|short) )goodbye|say goodbye(?: to me)?(?: in (?:one (?:sentence|line|word)|a few words)| for now| before i (?:leave|log off|go)| without (?:asking me to stay|trying to change my mind)| and (?:don't|do not) ask me to stay)?)$/;
function requestedFarewell(text:string,agent?:string) {
  if (text.length>300 || !/\bgoodbye\b/i.test(text)) return false;
  const parts=normalizeSpeech(text).trim().replace(/\s+/g," ").replace(/[.!]+$/,"").split(/[.!;]+ /);
  if (parts.length>1 && /^(?:no (?:follow[- ]?up )?questions|keep it (?:brief|short))$/.test(parts.at(-1)!)) parts.pop();
  if (parts.length===2 && littleTime.test(parts[0])) parts.shift();
  if (parts.length!==1) return false;
  const line=withoutAgentAddress(parts[0],agent).replace(/,? please$/,"");
  const time=/^(.+) to say goodbye$/.exec(line);
  return line==="this is goodbye" || !!time && littleTime.test(time[1]) ||
    brief.test(line.replace(/^((?:can|would|will|could) (?:you|we) .+)\?$/,"$1"));
}

// A trailing attribution belongs to the whole statement. Splitting at
// its comma could transfer another person's inability to call.
function reportedHazard(line:string) {
  return trailingVoice.test(line) || speakerTag.test(line) ||
    /[,–—] *(?:(?:[\p{L}'-]+ ){1,3}yelled|(?:this|that)(?:'s| is| was) (?:my|the) character's line)$/u.test(line);
}

// A local request can narrow search even with cues off. Never infer
// permission for advice from a clipped, quoted or performed exchange.
export function immediateSupport(text:string,agent?:string) {
  if (text.length>480 || !/\b(?:vent|rant|unload|nervous|anxious|worried|days?|today)\b/i.test(text) ||
      /[\p{C}\p{Zl}\p{Zp}<>;:`"“”]|[.!?]{2}/u.test(text) ||
      otherSupportListener(text,agent??"") || rehearsingQuestion(text)) return;
  const lines=normalizeSpeech(text).trim().replace(/ +/g," ").replace(/[.!?]$/,"").split(/[.!?] /);
  if (lines.length>4) return;
  const speech=[...directSentences(text,false,false,true,agent,"experience")];
  if (!speech.length || speech.length!==lines.length ||
      speech.some((s,i)=>s.detached || s.line!==lines[i])) return;
  return supportAfterOpening(speech.map(({line,question})=>({line:withoutAgentAddress(line,agent),question})));
}

export function responseTurn(text: string, reason=!!namedReason(text),agent?:string): Turn {
  const literal = interpret(text,"user","reply");
  if (literal.caution==="drowsy_driving") return literal;
  if (literal.intent==="distress" || literal.intent==="control") {
    const clauses=[...directSentences(text,false,false,false,undefined,"contact")].flatMap(({line,question})=>
      (reportedHazard(line) ? ["…"] : unsafeIfSpeaking.test(line) ? [line]
        : line.split(/ ?[,—–] ?| (?:but|and|yet) /,32)).map(line=>({line,question})));
    const caution=safetyContext(literal.intent,clauses);
    return caution ? {...literal,caution} : literal;
  }
  if (!text || text.length > 16_000 ||
    automaticStatusNotification({role:"user",content:text})) return literal;
  const difficulty=currentDifficulty(text,agent);
  if (difficulty && (literal.intent==="ordinary" || literal.intent==="connect"))
    return {intent:"connect",direct:true,cues:[],comfort:difficulty};
  const cues = new Set(literal.cues), wants = new Set<Intent>(), named = new Set<CueKind>();
  if (literal.intent !== "ordinary") wants.add(literal.intent);
  if (plainGreeting(text,agent)) wants.add("connect");
  let unrelated=false;
  const sentences = [...directSentences(text,false,false,false,agent,"reply")];
  const lines = sentences.map(s=>s.line);
  // Prevent a style guess from reinstating an excluded reaction.
  if (!reason && literal.intent==="ordinary" && reactionWords.test(text) &&
      (!lines.length || lines.length===1 && /^(?:last \w+|yesterday|\d+ \w+ ago),? i (?:was|felt) /.test(lines[0])))
    return {intent:"ordinary",cues:[],direct:true};
  // Recheck only likely requests for rehearsal and subsequent attribution.
  const limits=sentences.filter(({line,question},i)=>speakingLimit(line,question,lines[i-1],lines[i+1],agent));
  if (limits.length && !rehearsingQuestion(text) && [...directSentences(text,false,false,true)]
      .some(s=>!s.detached && limits.some(l=>l.piece===s.piece)))
    return {intent:"control",cues:["boundary"],direct:true};
  if (requestedFarewell(text,agent)) return {intent:"parting",direct:true,cues:[]};
  if (lines.length===2 && /\bgoodbye\b/.test(lines[0]) && reportedToOther(lines[1]))
    return {intent:"ordinary",cues:[],direct:true};
  if (lines.length===1 && sentences[0].question &&
      /\bbeing (?:deleted|erased) from (?:the|a|my|our|this) (?:spreadsheet|table|document|file|list|database|roster|team|(?:group )?chat)$/.test(lines[0]))
    return {intent:"ordinary",cues:[],direct:true};
  const asksCare=lines.some(line=>asksForCare(withoutAgentAddress(line,agent)));
  if (literal.intent!=="listen" && literal.intent!=="parting" && !literal.cues.length &&
      (asksCare || lines.some(line=>bondConcern(line) || care.test(line) || aboutUs(line.split(", ")[0]))) &&
      (rehearsingQuestion(text) || /\?\s*(?:please )?put (?:this|that|it) (?:in|into) [\p{L}-]+[.!?]*$/iu.test(text)))
    return {intent:"ordinary",cues:[],direct:true};
  if (asksCare) wants.add("care");
  if (lines.some(line=>/^(?:(?:can|could|shall) we |let's )(?:please )?start (?:over|fresh)(?: now| here)?$/.test(line))) {
    // Honor the request without surfacing old material. An explicit
    // attempt to make amends can still be received warmly on this turn.
    const repair=literal.cues.includes("apology") || literal.cues.includes("repair") || lines.some(line=>
      /^(?:i (?:was (?:rude|unkind|mean|unfair) to you|took .{1,32} out on you|don't want to (?:keep )?(?:argue|arguing|fight|fighting) with you)|my fault)\b/.test(line));
    return {intent:"control",cues:["boundary"],direct:true,...(repair ? {fresh_start:true as const} : {})};
  }
  // Switching tools can introduce either a practical request or
  // a question about hurting the assistant. Neither is a sign-off.
  if (lines.length===2 && changedAssistant.test(lines[0])) {
    if (/^(?:(?:please|can you|could you|how (?:do|can) i) ){0,2}(?:export|download|transfer|save|move|copy|back up) (?:all )?(?:my|our|the|this) (?:chats?|messages|history|conversations?|data)\b/.test(lines[1]))
      return {intent:"ordinary",cues:[],direct:true};
    if (concernAboutLeaving(lines[0],lines[1])) return {intent:"care",cues:[],direct:true};
  }
  // A direct question can name the end of a life without the word
  // "death". It asks for a reply without reporting any feeling.
  const about=lines.length===1 && text.length<=160 ? endQuestion(lines[0]) : undefined;
  if (about && (literal.intent==="ordinary" || literal.intent==="opinion") &&
      normalizeSpeech(text).trim().replace(/[.!?]+$/,"")===lines[0])
    return {intent:"reflect",direct:true,cues:[],reflection_subject:about};
  const current=lines.length && currentRequest(withoutAgentAddress(lines.at(-1)!,agent));
  const present=current && !rehearsingQuestion(text) && [...directSentences(text,false,false,true,agent,"experience")]
    .some(s=>s.piece===sentences.at(-1)?.piece && !s.detached) ? current : undefined;
  if (present) {
    if (present==="control") return {intent:"control",cues:["boundary"],direct:true};
    wants.add(present);
  }
  const explicitWork=!present && !reason && literal.intent!=="listen" && literal.intent!=="parting" && !literal.cues.includes("rupture") &&
    concreteRequest(lines) && !lines.some(asksForPresence);
  if (reason || priorView(lines) || asksAboutChange(lines)) wants.add("opinion");
  const question=relationalConcern(text,agent);
  if (question==="personal_loss") {
    cues.add("mortality");
    wants.add("care");
  } else if (question==="identity" || question==="memory_loss") {
    cues.add("impermanence");
  } else if (question==="future_memory") {
    wants.add("reflect");
  } else if (question) wants.add("care");
  for (const [index,{line,question:asked}] of sentences.entries()) {
    if (wordList(line)) continue;
    if (imaginedEnding(line)) { cues.add("mortality");continue; }
    const s = line.replace(preamble,"").replace(/^i just /,"i ");
    // A direct farewell can mention affection or endings in the same
    // turn. Match the whole sentence to exclude tasks and other chats.
    if (/^(?:(?:it's )?time to say goodbye|this is goodbye|this (?:is|will be) my last message(?: here)?|this chat is (?:done|over))$/.test(s) && !asked) wants.add("parting");
    if (/^i(?:(?:'m| am) (?:closing|ending)|(?:'ll| will) (?:close|end)) (?:this|our|the) (?:chat|conversation)(?: now| for (?:now|today|tonight))?$/.test(s))
      wants.add("parting");
    if (renewedContact(s)) wants.add("connect");
    const addressed=withoutAgentAddress(line,agent);
    if (index<sentences.length-1 && refusesAdvice(addressed) || declinesAfterFeeling(addressed)) wants.add("listen");
    const next=lines[index+1];
    emotionalReading(s, cues, named, !asked && !(next && secondhand.some(pattern=>pattern.test(next))), lines[index-1] ?? "");
    for (const clause of s.split(/ ?[,—–] ?/,8)) {
      requestReading(clause, wants);
      const statement = clause.replace(affirmed,"$1 ");
      if (!practicalAside(statement))
        for (const [cue,pattern] of social) if (pattern.test(statement)) {
          if (cue==="apology" && unrelatedApology(statement,line)) unrelated=true;
          else cues.add(cue);
        }
    }
    if (/^(?:i|we|when|isn't|would|have|how|what|does|can|are|why|do)\b/.test(s) && !/\b(?:not|never|no longer|don't)\b/.test(s) &&
      /\b(?:i|me|you|your|we|our|us|life|every(?:thing|one)?)\b/.test(s) && contemplating.test(s) && (changing(s) || mortality(s))) cues.add("impermanence");
  }
  // Resolve a courtesy or request for concrete help on this turn only.
  // Check the other sentences for separate requests sharing the same intent.
  if (!reason && !question && wants.size) {
    const aside=taskAside(sentences);
    if (aside && [...wants].every(w=>w===aside.intent || (w==="connect" && cues.size>0)) &&
        [...cues].every(c=>c===aside.cue) &&
        aside.rest.every(({line})=>readTurn(line).intent==="ordinary" && !seekingAdvice.test(line)))
      return {intent:"ordinary",cues:[],direct:true};
  }
  // A separate request for kindness can follow a disclosure. Keep what
  // they named and respect requests for a task or space to speak.
  if (text.length<=600 && sentences.length>1 && !question && !reason &&
      [...wants].every(intent=>intent==="connect") &&
      [...cues].some(c=>c==="grief" || c==="longing" || c==="sadness" || c==="pride" || c==="joy" || c==="relief") &&
      !cues.has("rupture") && !cues.has("mortality") && !cues.has("impermanence") &&
      supportiveReading(text,[sentences.at(-1)!],agent)==="requested" &&
      !lines.slice(0,-1).some(practicalRequest) && !sentences.slice(0,-1).some(s=>s.question) &&
      normalizeSpeech(text).trim().replace(/[.!?]+$/,"").endsWith(lines.at(-1)!))
    return {...literal,intent:"connect",direct:true,cues:cueKinds.filter(c=>cues.has(c)),comfort:"requested"};
  // A drafting request can itself delimit a script. It can affect how to
  // help with a prior disclosure without becoming a claim in its own right.
  if (!question && !reason && !cues.has("rupture") && !wants.has("parting") &&
      !wants.has("control") && immediateSupport(text,agent)==="advice")
    return {...literal,cues:cueKinds.filter(c=>cues.has(c)),intent:"advice",direct:true,practical_help:true};
  const help=personalHelp(lines.at(-1)??"") || (!!cues.size &&
    /[.!?;]\s*(?:(?:can|could|would|will) you )?(?:please )?(?:help me )?(?:write|draft|compose|prepare) (?:a |an |the |my |our )?(?:speech|eulogy|card|message|letter|tribute|note|text|e-?mail)\b/.test(maskQuotations(text.toLowerCase())));
  if (literal.intent!=="listen" && literal.intent!=="parting" && !wants.has("listen") &&
      !question && !cues.has("rupture") && (help || explicitWork) &&
      (cues.has("grief") || cues.has("longing") || cues.has("vulnerability") ||
        cues.has("sadness") || cues.has("mortality") || (help && (cues.has("anger") || cues.has("anxiety")))))
    return {...literal,cues:cueKinds.filter(c=>cues.has(c)),intent:"advice",direct:true,practical_help:true};
  const comfort=!literal.direct && !cues.size && !wants.size && (!help || sentences.length===1) && text.length<=600
    ? supportiveReading(text,sentences,agent) : undefined;
  if (explicitWork && !question && !(comfort==="requested" && sentences.length===1))
    return {intent:"ordinary",cues:[],direct:true};
  if (lines.length>1 && practicalRequest(lines.at(-1)!) && !lines.some(asksForPresence) &&
      [...cues].every(c=>c==="gratitude") && !wants.has("parting")) return {cues:[],intent:"ordinary",direct:false};
  // A local request for comfort needs no inferred emotion. Do not
  // introduce a second intent into a task, a disclosure or a boundary.
  if (comfort==="ordinary") return {intent:"ordinary",cues:[],direct:true};
  if (comfort==="listen") return {intent:"listen",cues:[],direct:true};
  if (comfort) return {intent:"connect",cues:[],direct:true,comfort};
  if (cues.has("mortality") || cues.has("impermanence")) wants.add("reflect");
  if (cues.size) wants.add("connect");
  const intent = intents.find(x => wants.has(x)) ?? "ordinary";
  // A question followed by an editing direction or attribution is text
  // to work on. Keep direct disclosures and requests to stop or listen.
  if ((intent==="reflect" || intent==="care" && (question==="absence" || question==="obligation")) &&
      [...cues].every(c=>c==="impermanence" || c==="mortality") && sentences.some(s=>s.question) &&
      framedQuestion(text)) return {intent:"ordinary",cues:[],direct:true};
  // Courtesy, a hope for an outcome and contextual events do not establish
  // a second feeling. Only the immediate turn may supply this response hint.
  const contrasting = (named.has("anger") || named.has("anxiety") || named.has("sadness") ||
    named.has("vulnerability") || named.has("grief") || named.has("longing")) && (named.has("joy") || named.has("relief") ||
    named.has("pride") || named.has("hope") || named.has("gratitude"));
  return {...literal,cues:cueKinds.filter(c => cues.has(c)),intent,direct:literal.direct || unrelated || cues.size > 0 || intent !== "ordinary",
    ...(intent==="reflect" && !question ? {reflection_subject:reflectionSubject(sentences)} : {}),
    ...(contrasting ? {contrasting:true as const} : {})};
}
