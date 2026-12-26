// English presentation hints, with no I/O or retained conversation data.
import { examples, vocabulary, frequency, wordModel, vectorModel } from "./companion-style-weights.ts";
import type { AtlasReplyStyle } from "../plugins/atlas-companion/client.ts";
import { directSentences, retrospectiveMoment, suggestedEnding, type readTurn } from "./companion-cues.ts";
import { asksForOpening } from "./companion-support.ts";
import { tearsWithoutDistress } from "./companion-comfort.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

export const styleEncoder = "Xenova/all-MiniLM-L6-v2-q8";
export const styleLabels = Object.freeze([
  "task", "listen", "comfort", "mixed", "celebrate", "boundary", "goodbye",
  "anger", "care", "accountability", "opinion", "advise", "finitude", "repair",
  "connect", "appreciate", "mortality", "companion", "farewell", "change",
] as const);
type Label = typeof styleLabels[number];
type Suggestion = Exclude<Label, "task">;
const response: Record<Suggestion, Exclude<AtlasReplyStyle, "safety" | "task">> = {
  listen: "listen", comfort: "comfort", mixed: "mixed", celebrate: "celebrate",
  boundary: "respect_boundary", goodbye: "let_go", anger: "steady", care: "care",
  accountability: "accountability", opinion: "independent_view", advise: "advise",
  finitude: "reflect", repair: "repair",
  connect: "connect", appreciate: "appreciate",
  mortality:"reflect", companion:"reflect", farewell:"reflect", change:"reflect",
};

function normalize(text: string) {
  return text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

// These columns and their order are shared with the offline trainer.
const forms = [
  /\?/,
  /!/,
  /\bi\b/,
  /\bme\b/,
  /\b(?:my|mine)\b/,
  /\b(?:we|us|our|ours)\b/,
  /\byou\b/,
  /\b(?:your|yours)\b/,
  /\b(?:he|she|his|her|they|them|their)\b/,
  /^(?:please |hey |just |right now |honestly |i think ){0,2}i\b/,
  /^you(?:'ve|'re|'d|\b)/,
  /\b(?:did|can|do|would|could|will|are|have|might) you\b/,
  /\b(?:can|could|would|might|will|do|should|did|am) (?:i|we)\b/,
  /^(?:which|what|why|how|where|when|who)\b/,
  /\b(?:how (?:many|much|long|far|fast|old)|what (?:time|size|color|number|day|date)|where (?:can|do|did)|when (?:does|is|do|did|will))\b/,
  /\b(?:at once|but|yet|both|mixed|combination|mix|simultaneously|while|same time|other part|other half|part of me|also|even though|bittersweet)\b/,
  /\b(?:and|too|as well)\b/,
  /\b(?:not|never|no|neither|nor)\b|n't\b/,
  /\b(?:says?|said|wrote|thinks?|assumes?|told|was saying|asked)\b/,
  /\b(?:please|could you|can you|would you|will you|i want you to|i need you to)\b/,
  /\b(?:if|would|could|might)\b/,
  /\b(?:now|today|yesterday|tonight|this week|this morning|just|finally)\b/,
  /\b(?:us|each other|between|again|together|we)\b/,
  /\b(?:same|both|another|other|too|only|still)\b/,
  /\b(?:go|leave|bye|off|later|early|bed|sleep|night|tomorrow|sign|wrap|done)\b/,
  /\b(?:want|wish|prefer|need|hope|looking for|after|rather)\b/,
  /\b(?:think|feel|believe|would|love|opinion|take|side|honest|honestly|agree|disagree|view|you personally)\b/,
  /\b(?:one|which|pick|choose|decide|first|alternative|or|better|worth|options?)\b/,
  /\b(?:tips?|advice|advise|direction|guidance|help me|suggest\w*|solutions?|plan\w*|ideas?|recommend\w*|steps?|handle|cope|deal with|shoes)\b/,
  /\b(?:listen\w*|hear\w*|vent|ears?|sit|stay|company|rant|off my chest|no advice|no solutions|just be|be here)\b/,
  /\b(?:remember|chat|message|conversation|private|stop|drop|erase|forget|keep|topic|subject|discussion|space|talk|discuss)\b/,
  /\b(?:last|end|forever|gone|die|dies|death|mortality|exist\w*|alive|live|lives|life|temporary|lose|ending|permanent\w*|someday)\b/,
  /\b(?:anymore|no longer|trust|trusted|believe|lied?|promise\w*|word|asked|told|hurt|let|admit\w*|made me)\b/,
  /\b(?:made it|finally|received|for the first time|my first|got|won|accepted|passed|managed|done|earned|news|offered|they (?:chose|picked|want|said|called))\b/,
  /\b(?:wrong|sorry|apolog\w*|harsh|mean|regret|yesterday|give|again|forgiv\w*|over|another|accept\w*)\b/,
  /\b(?:your (?:own|personal|honest)|would you|how do you|what do you|yourself|to you)\b/,
  /\b(?:clean up|turn into|make|tell me|summari\w*|convert|write|explain|translate|update|proofread|put|set|send|delete|fix|sort|list|show me|plan|draw|draft|find|play|format|compare)\b/,
  /\b(?:code|run|install|battery|program|clock|train|store|receipt|password|document|link|phone|service|system|machine|address|software|restart|computer|device|log|form|file|driver|memory|call|data|page|process)\b/,
  /\b(?:quote|say|voice|word|title|notes|line|song|game|character|pretend|act|example|imagine|draft|paragraph|caption|play|letter|text|story)\b/,
  /\b(?:ago|after|since|week|months?|years?|day|times?)\b/,
];

export function styleFeatures(query: string, vector: readonly number[]) {
  const text = normalize(query);
  return [...vector, ...forms.map(pattern => pattern.test(text) ? 0.25 : 0)];
}

// A vector can confuse a quotation or denial with the act it mentions.
// Screen both the speaker and the request before accepting any fallback.
const reported = /\b(?:says|thinks|asked me|told me|who said|report\w*|claims?|wrote|written|accused|(?:he|she|they) (?:said(?! (?:yes|no)\b)|told|asked(?! for)|believes?)|quote[ds]?|quotation|fiction\w*|dialogue|caption|poem|paragraph|lyrics?|draft\w*|translation|grammar|script|proofread|transcript|example|roleplay|pretend|character)\b/;
const instruction = /(?:^|[.!?,]\s*)(?:(?:can|could|would|will|did|do) you |please |let's |just ){0,3}(?:tell me (?:when|how|why)|find|compare|list|show|give me (?:a list|the|some examples)|create|write|build|make (?:the|an?)|format|turn .+ into|convert|export|calculate|count|estimate|translate|draft|remind|summari[sz]e|alphabeti[sz]e|sort|move|explain|change|check|set|what (?:time|date)|how (?:much time|many|long|far|fast)|when (?:was|did|is)|what (?:was|did)|remember what|look up|remove)\b/;
const technical = /\b(?:computer|device|battery|engine|printer|program|login|schedule|password|microphone|alarm|hardware|software|wi-?fi|invoice|estimate|table|email|recording|process|update|calendar|file|document|service|dataset|server|backup|data|machine|account|screen|release|system|input|output|code)\b/;
const denial = /\b(?:i(?:'m| am| was| feel| have)? (?:not|never|no longer|didn't|don't|wouldn't|wasn't|may never|wanted to|used to)|you (?:don't|never|didn't)|we (?:haven't|didn't|never)|no reason|neither|nothing to|not true|kidding|joking|would be wrong|i wish i could (?:tell|say))\b/;
const first = /\b(?:i|me|my|mine|we|our|us)\b/;
const second = /\b(?:you|your|yours)\b/;
const third = /\b(?:he|she|they)(?:'s| are| was| were| is| felt| feels)\b/;
const outcome = /\b(?:died|dead|death|buried|gone forever|miss|mourning|grieving|passed away|funeral|heartbroken|crying|put to sleep)\b/;
const pet = /\b(?:pet|dog|cat|puppy|kitten|hamster|rabbit|bird|horse|parrot)\b/;


// These cases mention a possible interpersonal act while denying, quoting
// or asking about it. Never assign a relationship style just on that basis.
const unreliablyPersonal=/\b(?:not you|not me|rumou?r|gossip|hypothetical|would never|no intention|was about to|if [a-z]+ were|would have|would've|you'd think|supposed to|did (?:i|you|we) ever|can't imagine|couldn't imagine|guess my|who said)\b/;
const personalChannel=/\b(?:our|chat|hear|listen|talk|speak|discuss\w*|subjects?|conversation\w*|topic\w*|call me|ask(?:ing)? me|follow-up questions?|ask before|try to guess|access to my|know about me|terms of|private|personal|remember|memories|forget|between us|share|sharing|say|reply|tone|here)\b/;
const departure=/\b(?:back (?:later|tomorrow)|good ?night|night(?:y| night)?|sleep|signing off|off to|tomorrow|signing|calling it|wrap|head\w*|leav\w*|good ?bye|bye|heading out|i'm out|logging|gotta|away|turning in|bed|later|done|wind down|shut|closing|end\w*|another time|next time|drop out|stop|take care|break|time to|hop off|see ya|catch you)\b/;
const actualQuestion=/\b(?:(?:what|who|why|which|when|how|where) (?:did|does|is|are|was|were)|did (?:i|we) ever|do you (?:know|remember)|do i need (?:an?|the)|which direction|how (?:do|can) i (?:download|install|set|update|edit|use|upload|archive|print|change|save|make|open|close|delete|cut|start|turn))\b/;
const instructionObject=/\b(?:archive|reboot|headlines?|handouts?|account[s]?|checklist|passcode|pin code|return address|invoice|letterhead|shopping list|battery|task list|settings?|sliders?|backups?)\b/;
const contrasted=/\b(?:and|but|still|also|yet|while|although|even as|together|once|half|both|then|rest of me|part of me|at the same|between|happy|relief|proud|overjoyed|congratulations|relieved)\b/;

// The vocabulary of a request to keep something can be nearly identical
// to a withdrawal. Ambiguity should leave the direct reading in charge.
const retain=/\b(?:(?:don't|do not|never|didn't|did not|no need to|mustn't|not to) (?:you |ever |please )?(?:forget|erase|delete|stop|remove|change|avoid|end|drop|leave|skip|quit)|(?:never|didn't|haven't|have not|did not) (?:ask(?:ed)?|told|tell|request(?:ed)?|say|said)|(?:i (?:need|want)|i'd (?:love|like)) you to (?:remember|keep a copy|save|store|retain))\b/;

// Preserve an ordinary request when it follows a disclosure. An ambiguous
// "I" in quoted or relayed speech cannot select an interpersonal response.
const serviceRequest=/(?:^|[.!?,]\s*)(?:(?:can|could|would|will) you |please |just ){0,3}(?:(?:re)?draw|illustrate|edit|attach|give (?:the|my|this) \w+|pull up|put together|include|send|turn (?:this|that|my) into|type|correct|transcribe|identify)\b/;
const embeddedTask=/\b(?:you'd like (?:me|us) to|are you able to tell|can you (?:suggest (?:a|an|the)|help me get)|what do (?:they|you) call|is there a (?:word|term) for|how (?:can|do|would) i get .{2,64} (?:off|on|from|out of)|i need help with .{0,36}(?:invitations?|presentation|listing|project|order|shopping list)|i(?:'m| am) (?:looking for|after) an? .{0,60}(?:guide|list|map|diagram)|how (?:many|much) (?:did|have|will|can|was|do|does|i|we|time)|which .{1,36} (?:larger|smaller|bigger|cheaper|heavier|lighter|longer|faster) (?:by|than)|on (?:my|your|the|our) (?:calendar|list of|schedule|agenda)|to (?:print|download|upload|install|export|record) (?:a|the|this|my))\b/;
const reportFrame=/\b(?:(?:texted|messaged|emailed|(?:was|kept) (?:telling|texting|writing)) (?:me|us) (?:that|.{0,28}:)|sent (?:me|us|her|him|them) an? (?:apology|invitation|request)|(?:was|were) going to say|i was about to say|(?:he|she|they) (?:keeps?|kept) (?:saying|writing))(?:\b|(?<=:))/;
const staged=/\b(?:on command|as requested|transcription|demonstration|in character|for (?:the|a) camera)\b/;
const resetTask=/\b(?:start (?:over|again|fresh)|try again) (?:on|with|from) (?:my |our |the |a )?(?!relationship|friendship|conversation|discussion|us |each other)\w+\b/;
const information=/\b(?:(?:what do you have|what is) (?:saved )?in your (?:notes|files|records?)|do you have (?:any |more )?(?:information|records?|facts?|details?) (?:about|on)|who (?:originally|first) \w+|which (?:direction|way) is|(?:larger|shorter|heavier|lighter) (?:by|in) (?:area|size|volume|weight))\b/;

// A greeting can introduce an unrelated request. Use the conversational
// style only when there is an opening or an invitation to talk.
const greeting=/^(?:hello|hey+|hi(?:ya| there)?|greetings|yo|hiya|howdy|good (?:morning|afternoon|evening))\b/;
const invitation=/\b(?:hello|how (?:have you|are you)|you (?:there|around|up|awake|free)|what's up|anyone (?:here|home)|(?:chat|natter|catch up|check in)|say (?:hey|hi)|back (?:here|again)|talk for a (?:bit|while)|(?:good|nice) to see)\b/;
const appreciation=/\b(?:you|your|you've|thanks?|grateful|appreciate|appreciated|gratitude|cheers|helped me|meant a lot)\b/;
const supportRequest=/\b(?:encourag\w*|comfort(?:ing)?|consolation|consoling|reassur\w*|sympathy|hug|cuddle|pep talk|kind words?|pat on the back|my corner|root for me|gentle|help me feel|settle my nerves|feel (?:a little |a bit )?(?:better|less alone)|tenderness|(?:talk|speak) to me|(?:give|tell|remind|show) me (?:that )?i(?:'m| can| am| matter| still| belong| deserve))\b/;
const requestingCopy=/\b(?:for|about|on) (?:an? |the |my |our )?(?:[\p{L}'-]+ ){0,4}(?:cards?|fact sheets?|messages?|speeches?|eulog\w*|sympathy note|letter|recipes?|poster|fliers?|flyers?)\b/u;
const ambiguousPraise=/\b(?:is it|tell me (?:it's|it is)) (?:safe|fine|ok(?:ay)?|all right) to (?!feel|be|cry|take a break|make mistakes|say no|rest)\b/;
const bareAddress=/^\s*(?:hello|hey|hiya|hi|greetings|yo|howdy|good (?:morning|evening|afternoon))(?:[ ,]+(?:there|friend|stranger|buddy|folks))?[?.!\s]*$/u;
const conversationalPain=/\b(?:homesick|worn (?:out|thin)|feeling|lost my|rough (?:day|one|night)|(?:really|still|it) hurts?|(?:could|can) use a)\b/;

// A possible ending is one of the few places a question beginning
// "what if" can be the request itself. It remains ineligible as evidence.
type Subject = NonNullable<ReturnType<typeof readTurn>["reflection_subject"]>;
function reflection(label:Label):Subject|undefined {
  if (label==="change" || label==="mortality" || label==="farewell" || label==="companion") return label;
}

function reflectionFits(q:string, label:Subject) {
  if (/^(?:the )?(?:total )?(?:number|count) of (?:days?|weeks?|months?|years?|hours?|minutes?) (?:since|from|until|between|to)\b/.test(q)) return false;
  if (/\b(?:story|dialogue|poem|lyrics?|script|translate|role[- ]?play|grammar|caption|sign-?off|technical|diagnos\w*|handout|outline|draft|metaphor|statistics|percent)\b/.test(q)) return false;
  // Referring to a record or asking what a term means does not say
  // anything by itself about the future of this conversation.
  if (label==="companion" &&
      /^(?:(?:what|how) (?:did|do) you mean|when you (?:said|say|wrote)|(?:have|do) you (?:have )?(?:any |a )?(?:record|note|entry|log)s? of)\b/.test(q)) return false;
  if (technical.test(q) || /\b(?:phone|tablet|app|airplane mode)\b/.test(q) && label==="companion") {
    const personalEnd=label==="companion" &&
      /\b(?:your (?:life|death|end|existence)|dying|die|dead|death|shutdown|shut down|forever|for good|end of you|eras(?:e|ed|ing)|permanent(?:ly)?|you (?:cease|stop|disappear|vanish|going dark))\b/.test(q);
    const lastChat=label==="farewell" && /\b(?:last|final) (?:conversation|chat|exchange)\b/.test(q);
    if ((!personalEnd && !lastChat) || /\b(?:reset|fix|install|upgrade|uninstall|cost|price|error|issue|solve|troubleshoot|debug|configure|estimate|when should|how do i)\b/.test(q)) return false;
  }
  if (label!=="change" && !suggestedEnding(q,label)) return false;
  if (label==="companion") return second.test(q) && !/\b(?:how|when) (?:do|can|should|would) (?:i|we) (?:get|shut|turn|switch|remove|delete|disable)\b/.test(q);
  if (label==="farewell") {
    const last=/\b(?:last|final) (?:conversation|chat|time|exchange)\b/.test(q);
    const possible=last && /\b(?:if (?:this|it|we)|whether (?:this|it)|end(?:s|ed)? up|chance|possibly|(?:might|could|may) (?:just )?(?:be|turn out)|for this to be|last (?:conversation|chat|exchange) ever)\b/.test(q);
    return (!retrospectiveMoment(q) || possible) && /\b(?:we|us|you|our|(?:this|our) (?:conversation|chat)|talking to me)\b/.test(q);
  }
  if (label==="mortality") return /\b(?:i|me|mine|my|we|our|us|people|one|someone|anybody|everybody|everyone|human\w*|person|mortal\w*|lif\w*|lives?|death|dying|die\w*)\b/.test(q);
  // A last item (such as a vegetable or ticket) alone isn't a reflection
  // on endings. Look for duration, recollection or a comparison instead.
  const passing=/\b(?:temporar\w*|permanen\w*|impermanen\w*|last(?:s|ed|ing)|last (?:time|day|one|night|forever)|(?:nothing|ever|can|won't|will|doesn't|didn't|could|would|to|they|things|how long) last|end of (?:an? |the |my |our )?(?:journey|chapter|era|summer|season|year|life|holiday|vacation|childhood|time|something|everything|that|it)|ends|ending\w*|fad(?:e\w*|ing)|eventually|anymore|no longer|disappear\w*|chang(?:e\w*|ing)|turn\w* into|wear\w* (?:out|away)|gone|fleeting|passing|over time|before and after|come and go)\b/;
  const earlier=/\b(?:old|used to|before|when|was|were|then|back|yesterday|ago|first|once|started|since|spent)\b/;
  const later=/\b(?:now|today|again|still|new|later|next|never|anymore|every|soon|some(?:day|how)|feel\w*|stopped|different|suddenly|time|already|future|remember\w*)\b/;
  if (passing.test(q) || (first.test(q) || second.test(q)) && earlier.test(q) && later.test(q)) return true;
  const perspective=/\b(?:realiz\w*|realis\w*|i (?:still )?miss(?:ed|ing)?|nostalg\w*|feel\w*|felt|memories|memory|real to me|hard to|wonder\w*|never forget|forgot\w*|different|seems?|ache\w*|makes? me|hits? me|thought|funny|strange|wish (?:i|we)|won't|somehow|always|suddenly|never|anymore|one day)\b/;
  const span=/\b(?:years?|decades?|months?|summers?|seasons?|time|days?|weeks?|used to|soon|forever|already|today|next|now|same|every)\b/;
  return perspective.test(q) && (earlier.test(q) || span.test(q)) && q.length>58;
}

function candidate(q: string, choice: Label): Suggestion | undefined {
  if (choice === 'task' || !q || q.length > 480 || !/[a-z]/.test(q) || reported.test(q) ||
      instruction.test(q) || (technical.test(q) && !reflection(choice) && !(choice==="care" && /\byou(?:'re| are) (?:only )?software\b/.test(q)))) return;
  if (/\b(?:idiomatic|grammar|grammatical|how to spell|spelling of|work out when)\b/.test(q)) return;
  if (/\b(?:hello|thanks?|goodbye|good morning|good night) in [\p{L}-]+\s*\?$/u.test(q)) return;
  if (information.test(q) || serviceRequest.test(q) || embeddedTask.test(q) || staged.test(q) || reportFrame.test(q) || resetTask.test(q)) return;
  const subject=reflection(choice);
  if (subject) return !instructionObject.test(q) && reflectionFits(q,subject) ? subject : undefined;
  if (instructionObject.test(q) ||
      (actualQuestion.test(q) && !/^(?:opinion|advise|finitude|accountability)$/.test(choice))) return;
  if (unreliablyPersonal.test(q) && /^(?:connect|appreciate|care|repair|accountability|celebrate|opinion|anger)$/.test(choice)) return;
  if (denial.test(q) && choice !== 'listen' && choice !== 'boundary' &&
      !(choice==='mixed' && contrasted.test(q)) &&
      !(choice==='repair' && /\b(?:my bad|forgiven|unfair|wasn't fair|didn't deserve|i didn't mean|i shouldn't)\b/.test(q)) &&
      !(choice==='care' && /\b(?:between us|friends|to you|for you|you mean)\b/.test(q))) return;
  if (/\b(?:i wanted|i used to|i'm not saying|sorry for (?:your|their|her|his) loss|dying to|died laughing)\b/.test(q)) return;
  const own = first.test(q), other = second.test(q), question = q.includes('?');
  switch (choice) {
    case 'connect':
      if (!invitation.test(q) && (!greeting.test(q) || question && !bareAddress.test(q))) return;
      if (question && /\b(?:give me|help me with|a bit of|some|have you seen|could you|would you)\b/.test(q) &&
          !/\b(?:talk|chat|natter|company|check in|catch up)\b/.test(q)) return;
      break;
    case 'appreciate':
      if (!appreciation.test(q) || question) return;
      break;
    case 'listen':
      // A company record or an explicit refusal of company can look
      // like a request for support to the style classifier.
      if (/\b(?:(?:she|he|they) (?:needs?|wants?|could use) (?:some )?company|(?:sit|stay|wait|be) with (?:my|our|her|their)|while i (?:explain|go (?:over|through)|run) (?:the |my |these )?(?:task|steps|figures|numbers|tests|report))\b/.test(q)) return;
      if (/\b(?:company (?:accounts?|records?|info(?:rmation)?|names?|cards?|branding)|(?:work(?:ing)?|practi[cs]e) (?:at|for) (?:[\w-]+ ){0,3}company)\b/.test(q)) return;
      if (/\b(?:don't|do not) (?:need|want) (?:you to (?:sit|stay|be|wait) with me|(?:any |some |your )?company)\b/.test(q)) return;
      if ((!own && !/\b(?:please |just )listen\b/.test(q)) || /\b(?:minutes?|hours?|seconds?) (?:for|of|before|after|long)\b/.test(q) || /\b(?:hear(?:d|ing)? what (?:he|she)|shout)\b/.test(q)) return;
      break;
    case 'comfort': case 'mixed': case 'anger':
      if (choice === 'comfort') {
        if (tearsWithoutDistress(q)) return;
        // Finding a person again and asking for physical room can both
        // sound like appeals for help. Let the direct reading lead.
        if (/\blost\b[^.!?]*\bfound (?:her|him|them|it)\b/.test(q) ||
            /\b(?:more|less|extra) (?:space|room) (?:between|behind|under|in front of) (?:the|these|those|my|our) /.test(q)) return;
        if (/\btalk me through\b/.test(q) && !supportRequest.test(q)) return;
        if (requestingCopy.test(q) || ambiguousPraise.test(q)) return;
        if (own && !/\b(?:i|me|we|us)\b/.test(q) && !outcome.test(q) && !conversationalPain.test(q)) return;
        if ((own && supportRequest.test(q) || !question && conversationalPain.test(q) && !/\b(?:for (?:the|an?)|they|his|their)\b/.test(q)) && !/\b(?:for (?:him|her|them)|as a joke|for my (?:friend|wife|spouse|husband|child|kid))\b/.test(q)) break;
      }
      if ((question && !/\b(?:who does that|how dare)\b/.test(q)) || (!own && third.test(q)) ||
          /\b(?:i'm sure|i am sure|officially|i'm pretending|he's|she's|you)\b/.test(q)) return;
      if (choice === 'comfort' && ((!first.test(q.replace(/\bi (?:suppose|guess|could|might|would|should)\b/g,' ')) && !outcome.test(q)) ||
          /\b(?:i think (?:the|he|she|they)|it's been (?:years|ages) since|everyone thinks)\b/.test(q))) return;
      if (choice === 'comfort' && ((pet.test(q) && !outcome.test(q) && !/\bgone[.!?]/.test(q)) ||
          /\b(?:phone(?! (?:ringing|call))|bike|car|watch|keys)\b/.test(q))) return;
      if (choice==="mixed" && !contrasted.test(q)) return;
      if (choice === 'anger' && /[, ]i swear[.! ]*$/.test(q)) return;
      if (choice === 'anger' && /\b(?:listen|hear|pretending|in (?:a|the) (?:news|show|podcast)|the narrator)\b/.test(q)) return;
      break;
    case 'celebrate':
      if (outcome.test(q) || /\b(?:without|fell apart|broken|awful|painful|horrible|scared|upset|hurts?|cry|mourning|tears|hopeless|numb)\b/.test(q)) return;
      if (!own && !/\b(?:guess who|won|winning|accepted|engaged|passed|hired|offer|nailed|did it|said yes|made it|promoted|congrats|new job)\b/.test(q)) return;
      if (/\b(?:later|wrap|next time|pretend\w*|dare|nerve|wrong|dread\w*|sad|guilty|terrified)\b/.test(q) ||
          (question && !q.includes('!'))) return;
      break;
    case 'boundary':
      if (retain.test(q) || !personalChannel.test(q)) return;
      if (/\b(?:how|where|when) (?:do|should|can) i\b/.test(q)) return;
      if (/\b(?:space to talk|let me talk|hear me|listen)\b/.test(q)) return 'listen';
      if (!/\b(?:talk|speak|drop|stop|change|personal|room|space|topics?|subjects?|private|discuss\w*|chat\w*|conversations?|rememb\w*|store|saved?|forget|quit|relationship|names?|consent|privacy|again|questions?|off limits|professional|closeness|invite|handle|terms|pace|notes|records?|details?|ask\w*)\b/.test(q)) return;
      if (/\b(?:you changed|you were|you just|you didn't|i told you|leave .+ off)\b/.test(q)) return;
      break;
    case 'goodbye':
      if (/\b(?:leave it here (?:at|on|by|under|in)|done (?:talking|chatting) (?:to|with))\b/.test(q)) return;
      if (!departure.test(q) || /\b(?:before|results?|outcome|i have to go over)\b/.test(q)) return;
      if (question || /\b(?:if|unless|until|but|over the|run the|suite)\b/.test(q)) return;
      break;
    case 'accountability':
      if (!other || /\b(?:i regret|i was wrong|sorry|apolog\w*|safe|my bad|i want to|could you|would you|i shouldn't|earn|i can trust)\b/.test(q)) return;
      break;
    case 'care':
      if (/\byou(?:'ve| have)? (?:ever |once |really )?(?:said|told|wrote|claimed)\b/.test(q)) return;
      if ((!other && !/\b(?:we|us)\b/.test(q)) || /\b(?:sorry|mend|fight|apolog\w*|treat\w*|forgiv\w*|records?)\b/.test(q)) return;
      break;
    case 'opinion':
      if ((!other && !/\b(?:vote|pick)\b/.test(q)) || /\b(?:pros and cons|help me|recommendation)\b/.test(q)) return;
      break;
    case 'advise':
      if (/\bwalk me through (?:the|how to|getting|setting|using|preparing|making)\b/.test(q)) return;
      if (/\b(?:help me feel|i need to talk|say how|tell you (?:about|how|what)|can i (?:just )?(?:talk|share|tell)|already know|i know what to do)\b/.test(q)) return;
      if (!own && !/^(?:could|can) use\b/.test(q)) return;
      if (/\b(?:no|without|wait|before|hold|until|stop|skip)\b.{0,28}\b(?:advice|tips|solutions?|plans?|fix(?:es)?|answers?|suggestions?)\b/.test(q)) return 'listen';
      break;
    case 'finitude':
      if (retrospectiveMoment(q) || !(suggestedEnding(q,"mortality") || suggestedEnding(q,"companion") || suggestedEnding(q,"farewell"))) return;
      if ((!other && !/\b(?:us|we|our|life|all)\b/.test(q)) || /\b(?:which|movie|saying)\b/.test(q)) return;
      break;
    case 'repair':
      if (/\b(?:you (?:owe|should|need to)|i deserve|where is my)\b.{0,34}\bapolog\w*\b/.test(q)) return;
      if (/\b(?:peace offering|make it up|i was wrong|my fault|my bad)\b/.test(q)) return "repair";
      if (/\bstart\b/.test(q) && !/\b(?:over|again|afresh|fresh|sorry|amends|clean|anew|repair|apolog\w*)\b/.test(q)) return;
      if (!/\b(?:i|we|us|our|you|let's|sorry)\b/.test(q)) return;
      break;
  }
  return choice;
}

// Full coverage excludes embedded scripts, quotations and clips whose
// apparent first-person statement is only a fraction of the actual turn.
function attributed(query:string, subject?:Subject) {
  const clean = (text: string) => normalize(text).replace(/[.!?;\s]+/g, " ").trim();
  const lines=directSentences(query,false,false,false,undefined,subject ? "reflection" : undefined);
  return clean(query) === clean([...lines].map(s=>s.line).join(" "));
}


// Count each word and adjacent pair once per message. Only terms meeting
// the public training frequency cutoff have coefficients. An unfamiliar
// word or phrase never adds a persistent feature.
export function styleWords(text:string) {
  const tokens=normalize(text).match(/[a-z]+(?:'[a-z]+)?|[!?]|\d+/g)??[];
  const features=new Set(tokens);
  for (const [i,word] of tokens.entries()) features.add((tokens[i-1]??"^")+"_"+word);
  return [...features];
}

export function styleDictionary(vocabulary:readonly string[], frequency:readonly number[], count:number) {
  return new Map(vocabulary.map((word,i)=>[word,{
    index:i, weight:(Math.log((count+1)/(frequency[i]+1))+1)**1.62 * (word.includes("_") ? 0.65 : 1),
  }]));
}

export type Columns={index:number[]; values:number[]};
export function wordColumns(query:string, dictionary:ReturnType<typeof styleDictionary>):Columns {
  const forms=styleFeatures(query,[]).map(x=>x*0.18);
  const index:number[]=[forms.length], values:number[]=[0.25];
  for (const [i,x] of forms.entries()) if (x) { index.push(i); values.push(x); }
  const terms=styleWords(query).flatMap(w=>dictionary.get(w)??[]);
  // Limit the influence of one or two known words in an unfamiliar sentence.
  const norm=Math.sqrt(Math.max(3200,terms.reduce((n,t)=>n+t.weight*t.weight,0)));
  for (const t of terms) {
    index.push(forms.length+1+t.index);
    values.push(t.weight/norm);
  }
  return {index,values};
}

export function encoderColumns(query:string, vector:readonly number[]):Columns {
  const values=[...styleFeatures(query,vector),0.25];
  return {values,index:values.map((_,i)=>i)};
}

// One scale and signed coefficients per label. The 41 shared columns
// include an intercept. Only the optional model uses the 384 encoder axes.
function decode(model:readonly (readonly [number,string])[]) {
  return model.map(([scale,bytes])=>Float64Array.from(atob(bytes),byte=>{
    const value=byte.charCodeAt(0);
    return (value<128 ? value : value-256)*scale;
  }));
}
const words=decode(wordModel), semantic=decode(vectorModel);
const dictionary=styleDictionary(vocabulary,frequency,examples);

function scores(model:Float64Array[], {index,values}:Columns) {
  return model.map(row=>{
    let logit=0;
    for (let i=0;i<values.length;i++) logit+=row[index[i]]*values[i];
    return logit;
  });
}

// Compare the leading personal style with both a plain reply and every
// other style. These margins are empirical thresholds, not probabilities.
type SuggestionForTurn = { style:AtlasReplyStyle; subject?:Subject };
function classify(query:string, vector?:readonly number[]):SuggestionForTurn | undefined {
  if (!query || query.length>480 || automaticStatusNotification({role:"user",content:query})) return;
  const base=scores(words,wordColumns(query,dictionary));
  const logits=vector ? scores(semantic,encoderColumns(query,vector)).map((v,i)=>v*0.6+base[i]*0.4) : base;
  const [best,next]=styleLabels.slice(1).map((label,i)=>({label,value:logits[i+1]}))
    .sort((a,b)=>b.value-a.value);
  const subject=reflection(best.label);
  const overTask=subject ? 0.5 : vector ? 1.45 : 1.75;
  const overOther=subject ? 0.5 : vector ? 0.9 : 1.35;
  if (best.value-logits[0]<overTask || best.value-next.value<overOther) return;
  if (!attributed(query,subject) || asksForOpening(query)) return;
  const choice=candidate(normalize(query),best.label);
  return choice ? {style:response[choice],...(subject ? {subject} : {})} : undefined;
}

// This classifier chooses only a fixed one-turn instruction. The service
// owns all admission, consent, source selection and response precedence.
export function localSuggestion(query:string) {
  return classify(query);
}

export function semanticSuggestion(
  query: string, embeddedQuery: string, model: string | undefined, vector: number[] | undefined,
): SuggestionForTurn | undefined {
  if (query !== embeddedQuery || model !== styleEncoder ||
      !Array.isArray(vector) || vector.length !== 384) return;
  let square = 0;
  for (const n of vector) {
    if (!Number.isFinite(n)) return;
    square += n * n;
  }
  if (Math.abs(1 - square) > 0.001) return;
  return classify(query, vector);
}

export function localStyle(query:string) {
  return localSuggestion(query)?.style;
}

export function semanticStyle(...args:Parameters<typeof semanticSuggestion>) {
  return semanticSuggestion(...args)?.style;
}
