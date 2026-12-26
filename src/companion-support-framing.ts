import { condition, exerciseTopic, topicKey, type SupportStyle } from "./companion-support-scope.ts";
import { requestedStyle, ruleRequest } from "./companion-support-actions.ts";
import { mealPlan } from "./companion-support-meals.ts";
import { lessonSubject } from "./companion-support-concepts.ts";
import { sameExercise } from "./companion-support-tasks.ts";

// A separate sentence may explain the requested approach. It cannot
// change the action, narrow a condition or give the host extra directions.
const norm=/^(?:can|could) we make (?:that|this) (?:our |the )?(?:norm|routine|default|usual approach|usual way|habit|rule)$/;
const usual=/^(?:please )?make (?:this|that) your (?:default|usual (?:response|reply|approach))$/;
const ventReason=/^sometimes i(?:(?: only| just)? need to (?:talk|vent|let it out|get it (?:all )?out|get it off my chest)|(?:'ve| have) (?:already (?:got )?a (?:plan|solution)|(?:got )?a (?:plan|solution) already))$/;
const workAlone=/^(?:let me|i (?:want|prefer|like) to|i'd like to) (?:solve|find|figure out|work out|get|finish|complete|fill in) (?:it|this|the (?:rest|(?:last |remaining |last few |actual |final )?(?:answers?|solutions?|squares?|letters?|numbers?|blanks?|words?))) (?:myself|on my own|by myself)$/;
export const keepSolution=/^leave the (?:solution|answer) (?:to me|for me to (?:figure|work) out)$/;
const timeLimit=/^i (?:usually )?(?:only (?:get|have)|have only) (?:[a-z]+|\d+) (?:minutes?|seconds?)$/;
const readingLimit=/^i(?:(?:'m| am) (?:usually|often) reading| (?:tend to (?:be reading|read)|(?:usually|often) read))(?: (?:your|the) (?:repl(?:y|ies)|answers?))? (?:in a hurry|on my phone|with my hands full|with (?:only |just )?one (?:([\p{L}-]+) )?hand(?: free)?)$/u;
const unwantedAdvice=/^i(?:'ve| have) (?:already )?had enough (?:people tell(?:ing)? me|advice)(?: to (.+))?$/;
const learning=/^i(?:'m| am) (?:still |just )?(?:learning|finding my feet|a beginner)(?: (?:at|with|in|to) (.+))?$/;

// A reason may contain a short subject ("long technical words") or
// reported advice ("take an earlier train"). Keep clause boundaries
// intact so a condition, revision or second action cannot be skipped.
const clause=/\b(?:i|we|you|he|she|they|and|or|so|then|yet|though|although|because|while|when|if|whenever|also|therefore|hence|plus|which|who|where|why|how|since|until|before|after|except|but|unless|only|now|no|not|never|always|instead|actually)\b/;
const revision=/\b(?:prefer|please|say|said|want|need|should|ask|tell|repeat|give|offer|stop|skip|drop|forget|change|cancel|withdraw|ignore|rescind|retract|take (?:it|that) back|request|rule|preference)\b/;
function reasonPhrase(text:string) {
  return text.length<=52 && /^\p{L}+(?:[- ]\p{L}+){0,5}$/u.test(text) && !clause.test(text) && !revision.test(text);
}

const feeling=/^i(?:'m| am) (?:(?:still|already|usually|pretty|really|always) ){0,2}(?:(?:self[- ]conscious|nervous|embarrassed|sensitive)(?: about (?:it|this|that))?|kicking myself(?: over (?:it|this|that))?|new at this)$/;
const habit=/^i (?:still |already |usually |often |always )?(?:jump to conclusions|keep (?:packing too much|taking on too much|saying yes(?: to things)?)|get embarrassed(?: easily)?|feel (?:nervous|embarrassed))$/;
const difficulty=/^i (?:still |already |usually |often |always )?(?:find (.+) (?:difficult|hard|distracting|overwhelming)|(struggle with|get enough|miss having|find it (?:hard|difficult) to) (.+))$/;
const discomfort=/^talking about (.+?) (?:still )?feels (?:funny|weird|odd|difficult)$/;
const critique=/^i(?:'d| would) rather know (?:before i (?:frame|submit|send|print|share|post|publish|show) (?:this|these|it|them)|if (?:it|this) (?:works|makes sense|sounds right|is clear|is confusing))$/;
const effort=/^(?:even )?(.+) takes? (?:a lot of (?:work|practice|effort)|real effort|hard work)$/;

// An objection can rule out the very response being requested. It may
// explain another response, but cannot create that request by itself.
type ResponseGroup = {name:RegExp; matches:SupportStyle[]; explains:SupportStyle[]};
const responses:ResponseGroup[]=[
  {name:/^(?:(?:practical|unsolicited) )?(?:advice|suggestions?|tips?|ideas?|pointers?)$/,matches:["advise"],explains:["listen","ask_first"]},
  {name:/^(?:(?:big|little) )?(?:pep talks?|encouragement|boosts?)$/,matches:["encourage"],explains:["listen","ask_first"]},
  {name:/^(?:(?:big|loud|huge) )?(?:cheers?|cheering|celebrations?|celebrating|congratulations|reactions?|parties)$/,matches:["celebrate"],explains:["restrained"]},
  {name:/^(?:little|small|quiet|understated|low[- ]key) (?:cheers?|celebrations?|congratulations|reactions?|repl(?:y|ies)|responses?)$/,matches:["celebrate","restrained"],explains:[]},
  {name:/^(?:(?:little|small|tiny|subtle) )?(?:hints?|clues?)$/,matches:["hint"],explains:[]},
  {name:/^(?:(?:brief|short|concise) (?:repl(?:y|ies)|answers?|responses?|messages?|explanations?|feedback)|brevity)$/,matches:["brief","brief_gentle"],explains:[]},
  {name:/^(?:long|lengthy|detailed) (?:repl(?:y|ies)|answers?|responses?|messages?|explanations?)$/,matches:[],explains:["brief","brief_gentle"]},
  {name:/^(?:gentle (?:feedback|words|repl(?:y|ies)|answers?|responses?|criticism|advice|tone|voice)|gentleness)$/,matches:["gentle","brief_gentle"],explains:[]},
  {name:/^(?:(?:direct|frank|blunt|candid|honest) (?:feedback|words|repl(?:y|ies)|answers?|responses?|criticism|advice|opinions?)|candou?r|bluntness|directness)$/,matches:["candid"],explains:[]},
  {name:/^(?:(?:complete|full|whole|final) )?(?:answers?|solutions?)$/,matches:["solution"],explains:[]},
  {name:/^(?:praise|compliments?)$/,matches:["praise_first"],explains:[]},
  {name:/^(?:simple|plain|everyday) (?:language|english|words|terms|explanations?)$/,matches:["plain"],explains:[]},
  {name:/^(?:jargon|(?:(?:technical|unfamiliar|new|big|fancy) )?(?:words|terms|language|vocabulary|terminology))$/,matches:[],explains:["plain"]},
  {name:/^(?:well[- ]meant )?(?:sweetheart|honey|darling|pet names?|nicknames?|terms? of endearment)$/,matches:[],explains:["no_pet_names"]},
  {name:/^(?:jokes?|teasing|humou?r)$/,matches:[],explains:["no_jokes"]},
];

// Only strip words marking receipt from a named response.
function responseTo(topic:string) {
  const response=topic.replace(/^(?:even )?(?:something like )?(?:(?:getting|receiving) )?(?:an? |the |your |these |those )?(?:very |really )?/,"");
  return responses.find(r=>r.name.test(response));
}

// "Giving advice" can be a task. Otherwise, additional modifiers like
// "repeated" can veto a response, never introduce or justify one. This
// takes only the short noun phrase checked by reasonPhrase.
function objectsTo(detail:string,style:SupportStyle) {
  const subject=detail.split(/ (?:at|on|in|from|during|already)\b/,1)[0];
  if (/^(?:giving|offering|providing|writing) /.test(subject)) return false;
  if (style==="solution" && /^(?:find(?:ing)?|(?:work(?:ing)?|figur(?:e|ing)) out) /.test(subject)) return false;
  const words=subject.split(" ");
  return words.some((_,i)=>responseTo(words.slice(i).join(" "))?.matches.includes(style));
}

const adverse=/^(.+?) (?:(?:always|often|usually|can|really|still) ){0,2}(?:winds? me up|lose[sd]? me|confuse[sd]? me|trips? me up|throws? me(?: off)?|bothers? me|embarrass(?:es)? me|rubs? me the wrong way|lands? badly|makes? me squirm|(?:makes? me (?:feel )?|leaves? me |feels? )(?:(?:a bit|a little|really|very) )?(?:uneasy|awkward|uncomfortable|nervous|self[- ]conscious)|(?:is|are) (?:hard|difficult) (?:for me )?to (?:follow|read|take in))(?: then)?$/;
const terms=/^(?:the )?(?:names|terms|terminology|words|labels|symbols|abbreviations) (?:on|in) (?:my|the) (.+)$/;
function vocabulary(subject:string) {
  const detail=terms.exec(subject)?.[1];
  return detail && reasonPhrase(detail) && !/\b(?:your|his|her|their|me)\b/.test(detail);
}
function adverseEffect(line:string,style?:SupportStyle) {
  const subject=adverse.exec(line)?.[1];
  if (!subject) return;
  if (vocabulary(subject)) return !style || style==="plain";
  const reaction=responseTo(subject);
  return !!reaction?.explains.length && (!style || reaction.explains.includes(style));
}

// "That" can refer back to the request only after we have its action.
// Check the entire benefit to avoid silently swallowing a second task.
function benefit(line:string,style:SupportStyle) {
  const effect=/^(?:it|that|this) (?:(?:usually|often|really) )?(?:helps me(?: to)?|lets me|makes it easier for me to) (.+)$/.exec(line)?.[1]
    ?? /^(?:that|this)(?:'s| is) how i (.+)$/.exec(line)?.[1]
    ?? /^i can (.+) (?:more easily|better) (?:after that|that way|then)$/.exec(line)?.[1];
  if (effect) {
    if (/^get (?:going|started|moving)$/.test(effect)) return style==="advise" || style==="five_minute_task";
    if (/^(?:take in|hear|handle|accept) (?:the )?(?:feedback|criticism|critique|edits|suggestions)$/.test(effect)) return style==="praise_first";
    if (/^(?:see|understand|recognize) what (?:matters(?: most)?(?: to me)?|i(?:'m| am) drawn to|i really want)$/.test(effect))
      return style==="ask_priorities" || style==="ask_regret";
    if (/^(?:follow along|understand it|get my bearings)$/.test(effect)) return style==="plain";
  }
  if (/^(?:that|this)(?:'s| is) (?:usually |often )?enough to get me (?:going|started|moving)$/.test(line))
    return style==="advise" || style==="five_minute_task";
  return false;
}

function usefulResponse(line:string,style?:SupportStyle) {
  const named=/^i (?:do better|find it easier to (?:focus|continue|keep going)) (?:when|once) i (?:have|get|receive) (.+)$/.exec(line)?.[1];
  const reference=style && /^((?:those|these) .+?) (?:really |usually |always )?help(?: me)?$/.exec(line)?.[1];
  const subject=named??reference;
  if (!subject) return false;
  if (named==="something to try") return !style || style==="advise";
  const target=responseTo(subject);
  return !!target && target.matches.length===1 && (!style || target.matches[0]===style);
}

// Beginning a task can make continuing easier. A duration, a condition
// on the listener or a direction to do the task is a different request.
function gettingStarted(line:string) {
  const start=/^(?:it(?:'s| is| gets) (?:much |a little )?easier|i (?:can|find it easier to) (?:keep going|carry on|continue)) (?:once|after) i(.+)$/.exec(line)?.[1];
  if (!start) return false;
  return /^ (?:start|begin|get started|take the first step)$/.test(start) ||
    /^(?:'ve| have) (?:started|begun|taken the first step|opened (?:the|my) (?:file|folder|book|workbook|notebook|document|box|bag|laptop))$/.test(start);
}

function knownExercise(name:string) {
  return topicKey(name)===name && exerciseTopic(name)===name && sameExercise(name,undefined);
}

function repeatedCondition(text:string) {
  // Move the whole exercise into its original clause. A reference to
  // another speaker or a description of a book of puzzles cannot do this.
  const exercise=/^for (?:any|each|every) ([\p{L}-]+(?: [\p{L}-]+)?) i (?:tell you|say) (?:that )?i(?:'m| am) (stuck on|struggling with), (.+)$/u.exec(text);
  if (exercise && knownExercise(exercise[1]))
    return "whenever i tell you i'm "+exercise[2]+" "+exercise[1]+", "+exercise[3];
  // “If I ever…” may refer to a single hypothetical situation. Require
  // a separate instruction making the response habitual and a complete
  // personal condition. Only named tasks with a matching reader qualify.
  const ever=/^if i ever ((?:get|feel|ask|need|have) [^,.!?;]{1,60}), (.+)$/.exec(text);
  if (!ever) return text;
  const [action,next]=ever[2].split(/[.!?;]+ */);
  if (!/\b(?:always|each time|every time|by default|make a habit of)\b/.test(action) && !ruleRequest.test(action) && !usual.test(next??"")) return text;
  const scope=condition("i "+ever[1]);
  if (scope && (!scope.topic || (scope.trigger==="stuck" || scope.trigger==="help") &&
      (mealPlan.test(scope.topic) || knownExercise(scope.topic))))
    return "whenever i "+ever[1]+", "+ever[2];
  return text;
}

// Keep the speech check local to an explicit conditional request.
// “Say I'm …” by itself can be a writing task. “A sentence or two is
// enough” specifies a length, but “the sentence X is …” can quote X.
export function recurringSpeech(text:string) {
  // Keep the complete named mechanism for both an instruction about
  // wording and a later cancellation of that same occasion.
  if (/\b(?:(?:plain|simple|everyday) (?:words|terms|language|english)|(?:request|preference|rule) for (?:when(?:ever)?|(?:each|every|any) time))\b/.test(text))
    text=text.replace(/\b(when(?:ever)?|(?:each|every|any) time) the subject is how ([\p{L} -]{1,56}?) (works?)(?=[,.!?;]|$)/u,
      (all,when,name,verb)=>lessonSubject(name) ? when+" we discuss how "+name+" "+verb : all);
  // In these complete explanations "answers" is a noun and "say it
  // out loud" describes why the owner wants to talk. Neither introduces
  // a quotation. Limit that reading to a final, separate sentence.
  return repeatedCondition(text).replace(/([.!?;] long )answers(?= are (?:hard|difficult) for me to (?:follow|read|take in)(?: then)?[.!]?$)/,"$1replies")
    .replace(/([.!?;] sometimes i (?:only |just )?need to )say it out loud(?=[.!]?$)/,"$1talk")
    .replace(/\banytime (?=(?:you (?:give me (?:writing )?feedback|review|critique|comment on)|i ask (?:you )?(?:for (?:your )?feedback|to (?:review|critique|comment on)))\b)/g,"any time ")
    // An instruction on how much assistance to offer can accompany a
    // recurring exercise. "Start with" here is not a script direction.
    .replace(/, (?:please )?(?:start|begin) with (?:one|a) (?:small |tiny |little )?(?:hint|clue)(?=[.!]?$)/,", give me a hint")
    .replace(/^(?:if|when(?:ever)?|on days when|(?:each|every) time) i say (?:that )?(?=i(?:'m| am| feel| have|'ve) [^,;.!?]{1,55}, )/,"when i tell you ")
    .replace(/\b(when(?:ever)?|(?:each|every|any) time) i say (?:that )?(?=i (?:think|believe) (?:that )?(?:a|my) plan )/,"$1 i tell you ")
    // A trailing condition can also name the occasion being withdrawn.
    .replace(/\b(when(?:ever)?|(?:each|every|any) time) i say (?:that )?(?=i(?:'m| am) ready to give up on [\p{L} -]{1,54}[.!]?$)/u,"$1 i tell you ")
    .replace(/\ba sentence or two(?=(?: from you)? is (?:plenty|enough|all i (?:need|want))(?:[.!;]|$))/,"two sentences");
}

// The first sentence must reject the listener deciding for the speaker.
// The second must name the speaker's own recurring choice. The caller
// still checks the full condition, the replacement action and both sentences.
const noChoosing=/^(?:no more|please stop) (?:(?:picking|choosing)(?: (?:one|a favou?rite|an option))?|deciding|making (?:the (?:decision|choice)|decisions|choices)) for me$/;
const dontChoose=/^(?:(?:please )?(?:don't|do not)|i (?:don't|do not|no longer) want you to) (?:(?:pick|choose)(?: (?:one|a favou?rite|an option))?|decide|make (?:the (?:decision|choice)|decisions|choices)) for me(?: any ?more)?$/;
export function declinesChoice(lines:string[]) {
  if (lines.length!==2 || !noChoosing.test(lines[0]) && !dontChoose.test(lines[0])) return false;
  const occasion=/\b(?:when(?:ever)?|if|(?:every|each|any) time) i\b([^,—–]+)/.exec(lines[1]);
  // The decision scope also includes asking for advice and can take a
  // topic after “for”. Neither proves the speaker is the one choosing.
  return !!occasion && !/\b(?:advice|only|for(?! help\b))\b/.test(occasion[1]);
}

// Resolve “one” only after an introduction about the speaker's own
// recurring choices. Keep the subject in the condition. A preamble
// about habits alone never makes the next instruction permanent.
export function framedRequest(lines:string[]) {
  if (lines.length!==2) return;
  const [intro,request]=lines;
  // A conditional introduction can explicitly assign the next sentence
  // to the listener. Keep its entire condition and require a direct action.
  const instruction=/^((?:when(?:ever)?|(?:each|every|any) time) i\b[^,]+), there(?:'s| is) one thing i(?:'d like| would like| want| need) you to do (?:each|every) time$/.exec(intro);
  if (instruction && /^(?:please )?(?:ask|check|listen|hear me|give me|offer me|tell me|keep|use|be|encourage me)\b/.test(request))
    return [instruction[1]+", "+request];
  // "Whenever that happens" can reuse one explicit personal condition.
  // Retain the reaction itself for the later check against the action.
  const again=/^(.+?) (?:whenever|(?:each|every) time) that happens$/.exec(request);
  if (again) {
    const prior=/^(.+) when (i(?:'m| am| feel| get) [a-z-]+)$/.exec(intro);
    if (prior && adverseEffect(prior[1])) {
      const feeling=condition(prior[2]);
      if (feeling && ["lonely","discouraged","embarrassed","grumpy","tired","anger","grief","anxiety","sadness","hardship"].includes(feeling.trigger))
        return [prior[1],"when "+prior[2]+", "+again[1]];
    }
  }
  // The introduction names the speaker's own recurring choice. The
  // replacement still needs a complete condition and an addressed action.
  const help=/^let's change how you help (when(?:ever)? i get stuck (?:choosing|picking(?: out)?) .+)$/.exec(intro);
  if (help && /^ask(?: me)? .+ (?:from now on|going forward)(?:,? instead of (?:listing|suggesting) (?:ideas|options)(?: right away)?)?$/.test(request))
    return [help[1]+", "+request.replace(/,? instead of (?:listing|suggesting) (?:ideas|options)(?: right away)?$/,"")];
  if (/^(?:it|this|that)(?:'s| is) (?:a|one) (?:habit|routine) i(?:'d| would) like us to (?:get into|start|adopt)$/.test(intro) &&
      /^(?:whenever|(?:each|every|any) time) i\b/.test(request)) return [request];
  const checkIn=/^(?:one thing|a request|a change) for our (morning|afternoon|evening) check[- ]?ins (?:from now on|going forward)$/.exec(intro);
  if (checkIn && / when(?:ever)? you greet me(?:, (?:please|(?:would|could|will|can) you))?$/.test(request))
    return [request.replace("you greet me","you greet me during our "+checkIn[1]+" check-in").replace(/, please$/,"")];
  const choice=/^((?:[\p{L}-]+ ){0,2}(?:offers|jobs|classes|courses|workshops|schools|flats|apartments|houses|flights|tickets)) are (?:a (?:funny|tricky|tough|difficult) one|(?:always )?(?:hard|tricky|tough|difficult)) for me$/u.exec(intro);
  const reply=/^before you (?:weigh in on|suggest|recommend) which one i should (?:choose|take|pick|accept|book|buy), (.+)$/.exec(request);
  if (choice && reply && !/\b(?:your|my|our|her|his|their|other|those|these|not|no|only|except|some|any|if)\b/.test(choice[1]) &&
      /\b(?:always|usually|each time|every time|i (?:like|prefer))\b/.test(reply[1]))
    return ["when i ask you to help me choose "+choice[1]+", "+reply[1]];
}

// An owner can be certain about the request while expressing uncertainty
// about their own reasoning. The request itself must stand on its own.
export const challengeReason=/^(?:even (?:if|when) it (?:sounds|looks|seems) (?:good|promising|easy|simple|fun|exciting|convincing)(?: at first)?, )?i(?:'d like| would like| want) to (?:know|hear|see) where my (?:reasoning|logic|argument) (?:might|could) (?:break down|fall apart|go wrong|fail|be flawed)$/;
export function supportExplanation(line:string,style?:SupportStyle) {
  if (norm.test(line)) return !!style;
  if (style && usual.test(line)) return true;
  // A restatement of the same response may confirm it. A new action,
  // recipient or condition must still disqualify the pair.
  const restated=style && /^(.+) is how i(?:'d like| would like| want) you to (?:respond|reply) (?:each|every) time$/.exec(line)?.[1];
  if (restated) return !!responseTo(restated) && requestedStyle(restated,"general",true)===style;
  if (style && benefit(line,style)) return true;
  if (style==="own_progress") {
    const subject=/^their (.+?) (?:can )?(?:really )?(?:get to me|discourage me)$/.exec(line)?.[1] ??
      /^my (?:first|old|earlier|original) (.+?) puts? things in perspective$/.exec(line)?.[1];
    if (subject && reasonPhrase(subject)) return true;
  }
  if (gettingStarted(line) || /^(?:a|the) (?:full|whole|detailed|entire) (?:game )?plan (?:is|feels) too much(?: for me)?$/.test(line))
    return !style || style==="five_minute_task";
  if (style==="five_minute_task") return false;
  if (usefulResponse(line,style)) return true;
  const objection=adverseEffect(line,style);
  if (objection!==undefined) return objection;
  // A claim about the effort of celebrating could oppose the action.
  // Only a separate short subject can explain why a win matters.
  const work=effort.exec(line)?.[1];
  if (work) return (!style || style==="celebrate") && reasonPhrase(work) &&
    !/\b(?:cheer\w*|celebrat\w*|congratul\w*|parties|party|reaction\w*|fuss|reply|replies|responses?|your|instead)\b/.test(work);
  if ((style==="challenge" || style==="candid") && /^(?:(?:that|this)(?:'s| is) when )?i (?:most |really )?(?:need|could use) (?:a second|another|a fresh) pair of eyes$/.test(line)) return true;
  if (ventReason.test(line)) return style==="ask_first" || style==="listen";
  if (workAlone.test(line)) return !style && line.startsWith("i") || style==="hint";
  if (/^(?:(?:figuring|working) (?:it|them) out|solving (?:it|them))(?: (?:myself|on my own|by myself))? is (?:half|part of) the fun(?: for me)?$/.test(line))
    return !style || style==="hint";
  if (keepSolution.test(line)) return style==="hint";
  if (style==="challenge" && /^it(?:'s| is) easy for me to (?:see|notice|consider) only (?:the )?(?:evidence|facts) that (?:fits?|supports? (?:it|my (?:theory|view|argument)))$/.test(line)) return true;
  if (style==="challenge") {
    const expected=/^i (?:tend to |usually |often )(?:count on|bank on|expect|assume) ((?:an?|the) .+)$/.exec(line)?.[1];
    if (expected && reasonPhrase(expected) && !/\b(?:your|their|my|his|her|me|feedback|advice|challenge|reply|response|agreement)\b/.test(expected)) return true;
  }
  if (style==="ask_priorities") {
    const distraction=/^(?:i (?:tend to |often |usually )?|it(?:'s| is) (?:so |very )?easy (?:for me )?to )get (?:distracted|sidetracked) by (?:the )?(.+)$/.exec(line)?.[1];
    if (distraction && reasonPhrase(distraction)) return true;
  }
  if (style==="listen" && /^i (?:usually |often )?know what i(?:'ll| will) do (?:once|after) i(?:'ve| have) (?:talked it through|talked it out|vented)$/.test(line)) return true;
  if (style==="no_jokes" && /^i take (?:losses|setbacks|it|that) (?:pretty |very |really )?hard$/.test(line)) return true;
  if ((style==="gentle" || style==="praise_first") && /^i(?:'m| am) (?:still )?finding my voice$/.test(line)) return true;
  if (critique.test(line)) return true;
  if (/^it(?:'s| is) (?:hard|difficult) (?:for me )?to (?:share|let (?:others|anyone|people) (?:see|read)) (?:my|a) (?:rough |first )?draft$/.test(line))
    return !style || style==="gentle" || style==="praise_first";
  if (/^i(?:'d| would) (?:sooner|rather) (?:know|find out) before i (?:(?:serve|submit|send|share|publish|print) (?:it|them)|invite (?:people|friends|guests) (?:over|round|around))$/.test(line))
    return !style || style==="candid";
  if (style==="no_pet_names" && /^they (?:feel|sound|seem) (?:out of place|odd|awkward|uncomfortable)(?: to me)?(?: in (?:a chat|our chats))?$/.test(line)) return true;
  if (timeLimit.test(line)) return style==="brief" || style==="brief_gentle";
  const reading=readingLimit.exec(line);
  if (reading && (!reading[1] || reasonPhrase(reading[1]))) return !style || style==="brief" || style==="brief_gentle";
  if (style==="celebrate" && /^i(?:'m| am) (?:usually |often |always )?(?:alone|by myself|on my own)(?: (?:then|when (?:it happens|the (?:orders|results|calls|offers) come in|i (?:get|hear) the news)))?$/.test(line)) return true;
  if (/^(?:it takes me (?:a while|some time) to|i need (?:a while|some time|a bit of time) before i can) (?:see the (?:funny|lighter) side(?: of (?:it|things))?|laugh about (?:it|things))$/.test(line))
    return !style || style==="no_jokes";
  if (/^i(?:'ll| will) ask if i (?:need|want) (?:help|ideas|advice)$/.test(line)) return style!=="advise";
  const advice=unwantedAdvice.exec(line);
  if (advice) return (style==="listen" || style==="ask_first") && (!advice[1] || reasonPhrase(advice[1]));
  const practice=learning.exec(line);
  if (practice) return !practice[1] || reasonPhrase(practice[1]);
  const unfamiliar=/^i(?:'m| am) (?:still |just )?getting (?:used to|the hang of) (.+)$/.exec(line)?.[1];
  if (unfamiliar) return (!style || style==="plain") && !!(vocabulary(unfamiliar) || responseTo(unfamiliar)?.explains.includes("plain"));
  if (/^i (?:sometimes |often )?get (?:too far |way )?ahead of myself(?: otherwise)?$/.test(line))
    return style==="restrained" || style==="ask_first";
  if (/^i get (?:lost|confused) (?:in|with|by) (?:all )?(?:the )?(?:jargon|technical terms|technical language|big words)$/.test(line))
    return style==="plain";
  const problem=difficulty.exec(line);
  if (problem) {
    const [,object,phrase,rest]=problem;
    const detail=object??rest;
    if (phrase?.startsWith("find it ") && /^(?:give|offer) /.test(detail))
      return !!responseTo(detail.slice(detail.indexOf(" ")+1));
    if (!reasonPhrase(detail)) return false;
    return phrase==="miss having" || !style || !objectsTo(detail,style);
  }
  const topic=discomfort.exec(line)?.[1];
  if (topic) return reasonPhrase(topic);
  return feeling.test(line) || habit.test(line);
}

export function customaryQuestion(question:string,hasPrior:boolean) {
  if (hasPrior && norm.test(question)) return true;
  if (hasPrior && / when(?:ever)? you greet me, (?:would|could|will|can) you$/.test(question)) return true;
  return /^(?:can|could) we keep (?:it|things) (?:low[- ]key|understated) (?:when(?:ever)?|(?:each|every|any) time) i\b/.test(question);
}

// This introductory phrase is optional, never a standalone request.
// Do not discard a different addressee or the speaker of a quotation.
export function introductoryContext(line:string) {
  return line.replace(/^i (?:can take it|know we (?:kid around|joke|laugh) (?:a lot|sometimes)), (?:but|so) (?=please |when(?:ever)? |each time |every time )/,"")
    .replace(/, (?:would|could|will|can) you$/,"")
    .replace(/^on days when i /,"when i ")
    .replace(/^i (?:used to (?:ask for|want|prefer|like) .{1,50} when i) was /,match=>match.replace(/ was $/," am "));
}
