import { broaderStarts, gettingStarted, startingTopic, startLine } from "./companion-support-start.ts";
import {conceptQuestion,conceptTopic,difficultConcept,ideaRequest,learningSubject,nounPhrase,taskObject} from "./companion-support-concepts.ts";
import {giftForms} from "./companion-support-actions.ts";
import {choiceAlternatives,countedOptions,decisionClosed,everydayOptions,householdItem,socialEvent,tornBetween,tornSubject} from "./companion-support-indecision.ts";
import {answerWording,workTitle} from "./companion-support-wording.ts";
import {lovedOne} from "./companion-continuity.ts";
import {withoutAgentAddress} from "./companion-cues.ts";
import {maskQuotations,normalizeSpeech} from "../plugins/atlas-memory/scripts/visibility.ts";
import {choiceScope,concerning,destinationChoice,exerciseInSubject,exerciseTopic,explanationPart,fieldContains,narrowerTask,refusalSubjects,repairLesson,topicForms,topicKey,tornScope,type Condition,type SupportRule} from "./companion-support-scope.ts";

// A topic in an earlier remark is insufficient. Look at the object of
// this choice or explanation, and the task the user says they need help
// with. No wording from the task is used as an instruction.
const polite=/^(?:(?:please|(?:can|could|will|would) you) ){0,2}/;
// A purpose can narrow a request for one step. Establish the activity
// independently from its condition. The trusted reply receives no task
// text and a new topic cannot borrow the speaker's old instructions.
export function stepTask(action:string,scope:Condition) {
  if (scope.trigger!=="anxiety" || !scope.topic) return;
  const goal=/^(?:give|offer|suggest) (?:me )?(?:just )?(?:one|a) (?:small |practical |simple |first )?step(?: i (?:can|could) take)? to (?:start|get started (?:on|with)) (cleaning|tidying up|packing|studying)$/.exec(action.replace(polite,""))?.[1];
  if (!goal) return;
  if (goal==="packing" && /^(?:packing|packing for (?:my |the )?(?:move|trip|holiday|flight))$/.test(scope.topic)) return "packing";
  if (goal==="studying" && /^(?:studying|schoolwork|homework|finals|exams?|upcoming exams?)$/.test(scope.topic)) return "studying";
  if ((goal==="cleaning" || goal==="tidying up") &&
      /^(?:cleaning|housework|(?:mess|clutter)(?: at home| in (?:my |our |the )?(?:house|apartment|kitchen|bedroom|garage|room|flat))?)$/.test(scope.topic)) return "cleaning";
}

function stepApplies(rule:SupportRule,lines:string[]) {
  if (rule.withdrawn || !rule.task) return true;
  const text=lines.join(" ");
  if (lines.length>2 || !/^i(?:'m| am| feel) (?:really |so |still |very )?overwhelmed (?:by|with|about) /.test(text)) return false;
  if (rule.task==="cleaning") {
    // “The mess at home” can describe a personal conflict.
    return /\b(?:clutter|cleaning|housework|dirty dishes|laundry|piles? of (?:clothes|laundry|papers|books)|rubbish|trash|dust|junk)\b/.test(text) ||
      /\bi (?:can't|cannot) (?:even )?(?:see|find|reach) (?:the|my|our) (?:[a-z-]+ )?(?:floor|counter|desk|sink|table)$/.test(text);
  }
  if (rule.task==="studying") return /\b(?:studying|homework|schoolwork|(?:course|class)work|revision|notes|textbooks?|chapters?|assignments?)\b/.test(text);
  return /\bpacking\b/.test(text);
}
const differentPerson=/\b(?:her|his|their|your|him|them|somebody|someone)\b|[\p{L}]'s\b|\b(?:for|to) (?:my|our)\b/u;
const choose=/^(?:help me (?:choose|pick(?: out)?|decide)|i (?:need|want|could use) help (?:choosing|picking(?: out)?|deciding)|i(?:'m| am) (?:trying to (?:choose|pick(?: out)?|decide)|(?:still )?stuck (?:choosing|picking(?: out)?)|choosing|picking(?: out)?|deciding)) (?:between |on )?(.+)$/;
const which=/^which (.+?) should i (?:choose|pick|take|book|buy|get|rent|join|accept|attend|sign up for)(?: today| now)?$/;
const alternatives=/^should i (?:choose|pick|take|book|buy|rent|join|accept|attend|sign up for) (.+?) or (.+)$/;

// An option may have a location. A class in town is still a class,
// while a ticket to a class is a ticket. Keep the label of the item
// separate from the location and accessories.
function option(item:string) {
  // A feature on the second option can follow “one”. Keep its
  // referent on the same item, never infer an item from an accessory.
  item=item.replace(/ with an? (?:[\p{L}-]+ )?(?:bell|rack|basket|strap|cover|handle|shelf|balcony|garden|garage)$/u,"");
  if (/\b(?:i|me|my|we|us|our|he|she|they|you|it|or|and|but|if|when|for|with|from|of|not|no|never|please|ask|tell|give|choose|want|prefer|instead|just|only|can|could|should|would|will|two|three|both|several|some)\b/.test(item)) return;
  const name=item.replace(/^(?:a|an|the) /,"");
  const place=/ (?:at|in|on|near|by|to) (?:the )?[\p{L}-]+(?: [\p{L}-]+){0,2}$/u.exec(name);
  const subject=place ? name.slice(0,place.index) : name;
  if (/\b(?:first|second|business|economy|coach) class$/.test(subject)) return;
  if (/^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(subject) && !/\b(?:an?|the|at|in|near|on|by|to)\b/.test(subject))
    return {subject,away:/^weekend (?:away|getaway|(?:by|on|at|in) (?:the )?(?:coast|beach|sea|ocean|lake|mountains|hills|woods|countryside))$/.test(name)};
}

// Only a shared label can activate a request. The refusal reader
// also needs individual labels, including the item in “the red one”.
function sharedChoice(first:string,second:string,subjects?:string[]) {
  const a=option(first),b=option(second);
  const head=(s:string)=>s.slice(s.lastIndexOf(" ")+1);
  for (const [left,right] of [[a,b],[b,a]]) {
    if (!right) continue;
    if (left && head(right.subject)==="one") right.subject=right.subject.replace(/\bone$/,head(left.subject));
    subjects?.push(right.subject);
  }
  if (!a || !b) return;
  if (head(a.subject)==="trip" && b.away || head(b.subject)==="trip" && a.away) return "trip";
  const parts=a.subject.split(" ");
  for (let i=0;i<parts.length;i++) {
    const name=parts.slice(i).join(" ");
    if (!(" "+b.subject).endsWith(" "+name)) continue;
    const forms=topicForms("decision",name);
    if (forms.length>1 && (forms[0]===name || /\bpresent$/.test(name))) return name;
  }
  if ([a,b].every(x=>/^(?:flat|apartment|house)$/.test(x.subject))) return "place to live";
}

// Rephrasing a single option does not give the owner two choices.
const sameTime=/ (?:on|at) the same (?:day|morning|afternoon|night|evening|time)$/;
function optionLabel(s:string) {
  return s.replace(/^(?:going to|taking|booking|attending|joining|watching|signing up for) /,"")
    .replace(/^(?:an?|the|my) /,"");
}
function sameOption(line:string) {
  const pair=/ between (.+?) and (.+)$/.exec(line.replace(sameTime,""));
  if (!pair) return false;
  return /^same /.test(optionLabel(pair[2])) || optionLabel(pair[1])===optionLabel(pair[2]);
}

// A quoted fare describes an option, not a person to decide for.
// Parse the complete option, including any transfer. Shared labels
// qualify a named request only when both alternatives have that label.
const transport=/^(?:taking |booking )?(?:(?:an?|the) )?((?:(?:direct|express|local|connecting|nonstop|morning|evening|early|late) )?(?:bus|train|tram|coach|ferry|flight))(?: (?:for|at|costing) (?:[$£€]\d{1,4}|\d{1,4} (?:dollars?|euros?|pounds?)))?(?: with (?:(?:one|a) (?:change|transfer|stop)|(?:two|no) (?:changes|transfers|stops))(?: halfway)?)?$/;
const className=/^(?:(?:going to|taking|attending|joining|signing up for) )?(?:an?|the|my) ((?:(?:morning|afternoon|evening|night|weekend|day) )?(?:(?:art|photography|drawing|painting|music|dance|drama|sewing|cooking|pottery|writing|language|fitness|yoga|swimming) )?(?:class|course|workshop|lesson))$/;
const occasionLead=new RegExp("^(?:(?:going to|attending|watching|joining) )?(?:an?|the|my(?: (?:(?:(?:old|former|local) )?(?:choir|school|team|club|college|band|group|association)|"+lovedOne+")'s)?) (.+)$");
function occasion(name:string) {
  const event=occasionLead.exec(name)?.[1];
  if (event && socialEvent.test(event) && !event.endsWith("s")) return event;
}
function everydayPair(line:string) {
  const words=line.replace(polite,"");
  const torn=tornBetween.exec(words);
  const options=torn?.[1] ?? /^help me (?:choose|pick|decide) between (.+)$/.exec(words)?.[1];
  if (!options) return;
  const parts=options.replace(sameTime,"").split(" and ");
  if (parts.length!==2) return;
  const [first,second]=parts.map(s=>transport.exec(s));
  if (!!first!==!!second) return;
  const activity=(s:string)=>className.exec(s)?.[1]??occasion(s);
  const a=first?.[1]??activity(parts[0]),b=second?.[1]??activity(parts[1]);
  if (!a || !b) return;
  const common=sharedChoice(a,b) ?? (socialEvent.test(a) && socialEvent.test(b) ? "plans" : undefined);
  const choice:Condition=torn ? tornScope("two "+(common??"options"))! :
    common ? choiceScope(common)! : {trigger:"decision"};
  return {choice,subjects:[a,b]};
}

// The first sentence names exactly two events at the same time. The
// second establishes who is torn and what they can attend. An event
// belonging to a relative need not be a decision made for that relative.
const clash=/^(.+) (?:are (?:both )?(?:at the same time|on the same (?:day|night|evening|afternoon)|(?:(?:on )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|tomorrow)(?: morning| afternoon| evening| night)?|tonight)|overlap|clash)$/;
const attendance=/^i(?:(?:'m| am) (?:still )?torn (?:because|since) i can only (?:attend|make|go to) one| (?:can't|cannot) (?:choose|decide) which (?:one )?to (?:attend|go to))$/;
function scheduledPair(lines:string[],raw:string) {
  if (lines.length!==2 || raw.includes("?") || !attendance.test(lines[1])) return;
  const names=clash.exec(lines[0])?.[1].split(" and ");
  if (!names || names.length!==2 || optionLabel(names[0])===optionLabel(names[1])) return;
  const subjects:string[]=[];
  const [a,b]=names.map(name=>{
    const show=/^the ((?:last|final|first|opening) (?:performance|showing)) of (.+)$/.exec(name);
    if (show) subjects.push(show[1]);
    return occasion(show?.[2]??name);
  });
  if (!a || !b) return;
  return {choice:tornScope("two "+(sharedChoice(a,b)??"plans"))!,subjects:[...subjects,a,b]};
}

// “For my desk” identifies a location. Require a concrete object and
// an unqualified question about buying it. A comparison in between must
// describe each alternative. Keep “for my …” in general choices.
function purchaseSubject(line:string) {
  const words=line.replace(/ for (?:my|the) (?:desk|office|room|kitchen|bedroom|bedside table|workbench|living room|garden)$/,"");
  const item=choose.exec(words.replace(polite,""))?.[1];
  const name=item ? /^an? (.+)$/.exec(item)?.[1] : /^which (.+?) should i (?:buy|get|choose|pick)$/.exec(words)?.[1];
  if (name && householdItem.test(name) && !name.endsWith("s")) return {trigger:"decision" as const,topic:name};
}
function feature(text:string) {
  return /^(?:(?:clips|clamps|attaches|hooks) (?:to|onto)|(?:stands|sits|rests|fits|hangs|mounts) (?:on|under|above|beside|from)) (?:an?|the|its own) (?:base|stand|desk|shelf|wall|table|floor|door|counter|chair)$/.test(text) ||
    /^is (?:smaller|larger|bigger|heavier|lighter|cheaper|brighter|quieter|adjustable|foldable|portable|red|blue|yellow|green|white|black|brown|gr[ae]y)$/.test(text) ||
    /^costs (?:[$£€]\d{1,3}|\d{1,3} (?:dollars?|euros?|pounds?))$/.test(text);
}
function purchase(lines:string[],raw:string) {
  if (!/^[^?]+\?$/.test(raw)) return;
  if (lines.length===1 && lines[0].startsWith("which ")) return purchaseSubject(lines[0]);
  if (lines.length!==3 || !/^i\b/.test(lines[0]) ||
      !/^which (?:one )?should i (?:buy|get|choose|pick|go for)$/.test(lines[2])) return;
  const pair=/^one (.+?),? (?:and|while|but) the other (.+)$/.exec(lines[1]);
  if (pair && pair[1]!==pair[2] && feature(pair[1]) && feature(pair[2])) return purchaseSubject(lines[0]);
}

// A neutral invitation to discuss the two options does not specify
// a response. Keep direct requests to compare, choose or skip a
// question separate, including on a third sentence.
function pairedQuestion(lines:string[],raw:string) {
  const choice=scheduledPair(lines,raw)?.choice ?? purchase(lines,raw);
  if (choice) return choice;
  const [line,invite,extra]=lines;
  if (!line || extra || invite && !/^(?:can|could) we (?:talk|think) (?:it|this) (?:over|through)$/.test(invite)) return;
  const torn=tornBetween.exec(line);
  if (torn ? /^[^.!]*\?/.test(raw) : invite || !/^help me /.test(line.replace(polite,""))) return;
  if (torn) {
    if (torn[1]==="plans") return tornScope(torn[1]);
    const simple=/^(?:two|three) (.+s)$/.exec(torn[1])?.[1];
    if (simple && (/^(?:options|choices|alternatives|plans|courses|classes|workshops|lessons|trips)$/.test(simple) ||
        socialEvent.test(simple))) return tornScope(torn[1]);
  }
  return everydayPair(line)?.choice;
}

function choiceRequest(line:string,pairs=true,subjects?:string[]) {
  const trip=destinationChoice(line);
  if (trip) return trip;
  const words=line.replace(polite,"").replace(/^(i(?:'m| am)) still torn /,"$1 torn ");
  if (differentPerson.test(words) || /\bpick(?:ing)? (?:up|on|at|off)\b/.test(words)) return;
  const undecided=/^i (?:can't|cannot) decide on ((?:an?|the|my) .+)$/.exec(words);
  if (undecided) return tornScope(undecided[1]);
  const torn=tornBetween.exec(words);
  const item=torn?.[1]??choose.exec(words)?.[1]??which.exec(words)?.[1];
  const pair=alternatives.exec(words) ?? (item && words.includes(" between ") && /^(.+) and (.+)$/.exec(item));
  if (pairs && pair) {
    const common=sharedChoice(pair[1],pair[2],subjects);
    if (common) return torn ? tornScope("two "+common) : choiceScope(common);
  }
  if (item) return torn ? tornScope(item) : choiceScope(item);
}

// A short, recent mention of the recipient is enough to withhold
// a redundant question. It never supplies the answer to the host.
const alreadyNamed=/\b(?:(?:it|(?:this|the|my|that) (?:gift|present))(?:'s| is| was| would be) for|(?:gifts?|presents?|shopping|buying something) for|the recipient|(?:his|her|their|my [\p{L}-]+'s) birthday)\b/iu;
const settled=/\b(?:chose|chosen|decided|picked|settled on|already know|signed|accepted|declined|rejected|cancelled|canceled|expired|closed|sold out|out of stock|withdrawn|turned down|made (?:up my mind|my choice)|(?:decision|choice) (?:has been|is) made|don't need|no longer|not (?:choosing|deciding|looking))\b/;
const directChoice=/\b(?:(?:please |just |you )(?:pick|decide|choose|recommend|tell me)|(?:decide|choose|pick) (?:one )?for me|(?:no|skip|without) (?:more |any |the )?questions|without asking|recommendation|recommend (?:one|a|the))\b/;
// Allow a short description of the available alternatives. Another
// question, a separate task or a report of the outcome closes the choice.
const comparison=/^(?:there(?:'s| is| are)|(?:they(?: both)?|both|each|neither|one|the other|(?:the|an?) [\p{L} -]{1,45}) (?:is|are|has|have|would|can|will|(?:start|end|cost|pay|offer|include|seem|look|come|give|provide)s?))\b/u;
function compares(line:string) {
  const detail=line.replace(/\b(one|other)'s\b/g,"$1 is");
  return comparison.test(detail) && !differentPerson.test(detail) &&
    !/\b(?:for|i|we|she|he|you|ask|choose|tell|recommend|instead|please|just|but|want|need|prefer|no|not)\b/.test(detail);
}

// Gifts and outings can be named by example. Only use short noun
// phrases tied to that explicitly named choice. A bare list cannot
// establish a decision or its subject.
const outing=/^an? (?:[\p{L}-]+ ){0,2}(?:visit|walk|hike|picnic|ride|trip|tour|outing|excursion)(?: (?:in|to|around|along|through|by|near|at) (?:the )?(?:[\p{L}-]+ ){0,2}[\p{L}-]+)?$/u;
const giftItem=/^an? (?:(?:box|bag|set|pair|pack|bundle|basket|tin|bunch|bouquet) of )?(?:[\p{L}-]+ ){0,2}(?:gift|present|book|game|toy|hat|scarf|shirt|coat|sweater|bag|pen|journal|print|painting|candle|blanket|vase|teapot|kettle|bowl|mug|cup|plant|flower|rose|ring|earring|necklace|watch|chocolate|biscuit|cookie|sweet|glove|sock)s?$/u;

// A second full decision or a qualification needs a new interpretation.
function choiceDetail(line:string,topic:string,subjects?:string[]) {
  const names=choiceAlternatives(line)??/^i(?:'m| am) (?:torn|deciding|choosing) between (.+?) and (.+)$/.exec(line)?.slice(1);
  if (!names || names.some(name=>differentPerson.test(name) ||
    /\b(?:i|we|it|you|me|my|us|she|they|he|our|can|could|would|should|and|or|but|with|for|from|not|no|instead|rather|which|what|why|never|want|need|prefer|just|choose|ask|pick|tell|please|if|when|then|except|only|two|three|both|several)\b/.test(name))) return;
  const both=sharedChoice(names[0],names[1],subjects);
  // A count that depends on this pair needs both alternatives to be
  // of the same kind. “A class or a job” cannot supply two classes.
  if (/^(?:day )?trips?$/.test(topic) && names.every(name=>outing.test(name))) {
    if (topic.startsWith("day ") && names.some(name=>/\b(?:overnight|night|weekend|multi-day)\b/.test(name))) return;
    return "both";
  }
  if (giftForms(topic) && names.every(name=>giftItem.test(name))) return "both";
  const labels=topicForms("decision",topic);
  if (both && labels.includes(both)) return "both";
  if (names.some(name=>!/^(?:the |an? )?[\p{L}-]+(?: [\p{L}-]+){0,3}$/u.test(name) ||
      /\b(?:to|of)\b/.test(name))) return;
  if (topic.startsWith("where to ") || labels.some(label=>names.some(name=>name===label || name.endsWith(" "+label)))) return "related";
}

function openChoice(lines:string[],raw:string,subjects?:string[]):Condition|undefined {
  if (settled.test(raw) || directChoice.test(raw) || lines.length>3) return;
  const choices=lines.map((line,i)=>choiceRequest(line,i===0,subjects));
  const [choice,other]=choices.filter(c=>!!c);
  if (!choice || other) return;
  const torn=tornSubject.exec(choice.topic??"");
  if (torn && raw.includes("?")) return;
  const topic=torn?.[2]??choice.topic;
  if (lines.length===2 && choices[0] && topic && !raw.endsWith("?")) {
    const detail=choiceDetail(lines[1],topic,subjects);
    if (detail==="both" && (torn || tornBetween.test(lines[1])))
      return /\bthree\b/.test(lines[0]) || raw.includes("?") ? undefined : tornScope("two "+topic);
    if (detail && !torn) return choice;
  }
  if (lines.every((line,i)=>choices[i] || compares(line))) return choice;
}

function choosing(choice:Condition|undefined,topic:string|undefined,raw:string) {
  if (!choice) return false;
  if (!topic) return true;
  const item=choice.topic;
  if (!item) return false;
  if (item.startsWith("where to ")) return item===topic;
  // “Which place should I book?” could refer to an event venue.
  if (topic==="place to stay" && item==="place")
    return /\b(?:stay|overnight|sleep|hotels?|inns?|hostels?|lodging|accommodation|cottages?|guesthouses?)\b/.test(raw);
  return topicForms("decision",topic).includes(item) || narrowerTask({trigger:"decision",topic},choice);
}

function questionWords(line:string) {
  return answerWording(line).question.replace(polite,"");
}

const explanation=/^(?:help me understand|explain|tell me (?:how|why|what)|walk me through|(?:how|why) (?:does|do|is|are)|what(?:'s| (?:is|are|does|do|causes|makes|happens))) (.+)$/;
const definition=/^what (?:does|do) (.+) mean$/;
const learner="(?:"+lovedOne+"|niece|nephew|colleague|teacher|student|classmate|neighbou?r)";
const otherLearner=new RegExp("\\b(?:my|our) "+learner+"\\b");
const questionSource=new RegExp("^(?:i(?: have|'ve got) |(?:this|that)(?:'s| is| was) )?(?:(?:a|the|this|that) )?question (?:(?:is|was) )?(?:from|for) (?:my|our|an?) "+learner+"$");
const afterSubject=/^(?:is|are|can|does|do|in|at|on|under|when|during|to me|with|(?:(?:sometimes|often|usually|always) )?(?:work|focus|move|change|function|turn|run|affect|use|make|cause|vary|rise|fall|form|shine|twinkle|divide|orbit|look|appear|rotate|erupt)s?)\b(?!-)/;

// Reading a chart means interpreting a document. Reading a story
// about a chart, finding one or reading it aloud is a different task.
function readingSubject(line:string) {
  const text=/^how (?:do|can) i (?:read|interpret) (.+)$/.exec(line)?.[1];
  if (!text || differentPerson.test(text) || /\b(?:not|instead|no|except|and|or|only)\b/.test(text)) return;
  const document=text.replace(/^(?:(?:the|these|those|an?) )?(?:[\p{L}-]+ ){0,2}(?:symbols?|marks?|stars?|dots?|numbers?|abbreviations?|icons?|lines?|dates?|times?|letters?|arrows?|codes?|labels?|legend|columns?|rows?) (?:on|in) /u,"");
  if (/^(?:(?:an?|the|my|this) )?(?:[\p{L}-]+ ){0,3}(?:schedules?|timetables?|maps?|charts?|graphs?|diagrams?|statements?)$/u.test(document) &&
      !/\b(?:about|on|in|for|with|of|from|to|or|and|instead|except|not|please|you|we|me|someone)\b/.test(document)) return document;
}

// “Why do we see X most days?” asks about X. Only an observation
// can put the speaker in this position. A noun before a preposition
// (such as a book about X) need not name the subject of this lesson.
const frequency=/ (?:sometimes|(?:so |very )?often|usually|(?:most|some|many|every|each) (?:days?|mornings?|afternoons?|evenings?|nights?|weeks?|months?|years?))$/;
function observation(line:string) {
  const seen=/^(?:why do|(?:explain|help me understand|tell me) why) (?:i|we) (?:get|see|notice|experience|observe) (.+)$/.exec(line)?.[1];
  if (!seen) return;
  const subject=seen.replace(frequency,"");
  if (!topicKey(subject) || /\b(?:my|our|his|her|their|your|about|in|at|of|on|from|for|instead|with|by|why|who|how)\b/.test(subject)) return null;
  return subject;
}

// A mechanism can be followed by its effect. Keep only the subject
// for both preferences and refusals. An audience or a second request
// cannot stand in for an impersonal effect.
function mechanismSubject(line:string) {
  const mechanism=/^(?:how (?:do|does)|(?:explain|help me understand|tell me) how) (.+?) works? to (?!me$)(.+)$/.exec(line);
  if (!mechanism) return;
  const effect=/^(?:make|cause|create|produce|form|focus|magnify|reflect|bend|scatter|move|heat|cool|change) (.+)$/.exec(mechanism[2])?.[1];
  if (effect && [mechanism[1],effect].every(text=>nounPhrase(text.replace(/^(?:an?|the) /,"")))) return mechanism[1];
  // An unresolved “to …” might introduce a different learner. A
  // broader preference cannot rely on this being the owner's question.
  return null;
}

function explanationText(line:string) {
  const last=questionWords(line);
  const question=last.startsWith("what causes ") ? last.replace(frequency,"") : last;
  const seen=observation(last);
  if (seen===null) return;
  const subject=mechanismSubject(last);
  if (subject===null) return null;
  return explanationSubject(seen??readingSubject(last)??subject??definition.exec(last)?.[1]??explanation.exec(question)?.[1]);
}

function explanationSubject(work?:string) {
  if (!work || otherLearner.test(work) || differentPerson.test(work) ||
      /\b(?:best|worst|cheapest|recommend|buy|sell|suggest|choose|instead|not|except|to (?!me\b))\b/.test(work) ||
      /^(?:(?:why|how) )?(?:i|we|you|she|he|they) /.test(work) || work.includes(" about ")) return;
  return " "+work.replace(/[^\p{L}'-]+/gu," ").trim()+" ";
}

// A short observation about the owner's results can follow the
// question. A new question or instruction still replaces its subject.
function currentExplanation(lines:string[],raw:string,agent?:string) {
  const detail=lines.length===2 && /^[^.!?;]+\? [^.!?;]+[.!]?$/.test(raw) && !otherLearner.test(lines[1]) &&
    /^my (?:[\p{L}-]+ ){0,2}[\p{L}-]+s (?:look|sound|come out|turn out) (?:very |too |a little |really )?[\p{L}-]+$/u.test(lines[1]) &&
    !/\b(?:questions|replies|answers|instructions|lines|scripts|requests|words|preferences|directions)\b/.test(lines[1]);
  const lesson=conceptQuestion(lines,raw,agent);
  const ask=lines.length===2 && lesson?.subject ? explanationSubject(lesson.subject) :
    explanationText(withoutAgentAddress(detail ? lines[0] : lines.at(-1)!,agent));
  return {ask:ask===undefined ? explanationSubject(lesson?.subject) : ask,concept:lesson?.scope};
}

// “The contrast setting on my screen” can name both a contrast
// setting and a screen setting. Keep the device and its qualifiers.
function* explanationObjects(ask:string) {
  yield ask;
  const relation=/^ (?:(?:an?|the|my|this) )?((?:[\p{L}-]+ ){0,2})settings? (?:on|in|of) (?:(?:an?|the|my|this) )?((?:[\p{L}-]+ ){0,2}[\p{L}-]+) $/u.exec(ask);
  if (relation && topicKey(relation[1]+relation[2]) &&
      !/\b(?:my|our|on|in|of|about|at|for|with|from|instead|except|to)\b/.test(relation[1]+relation[2])) {
    yield " "+relation[2]+" setting ";
    if (relation[1]) yield " "+relation[2]+" "+relation[1]+"setting ";
  }
}

// An unquoted question can still belong to someone else. Check
// neighboring sentences for a direction to relay it or an attribution.
function borrowedQuestion(line:string,agent?:string) {
  const first=withoutAgentAddress(line,agent).replace(polite,"").replace(/:$/,"");
  return questionSource.test(first) || /^(?:quote|read|repeat|recite) (?:this|(?:my|the) (?:next|following)(?: question| line| sentence)?)$/.test(first) ||
    /^(?:tell|ask|answer|explain (?:it|this) to) (?!me\b|us\b)(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(first) ||
    /^i(?:'m| am) (?:just )?(?:quoting|asking (?:for|on behalf of)|passing on a question from) /.test(first) ||
    /^(?:we(?:'re| are)|i(?:'m| am)) (?:practi[cs]ing|rehearsing) (?:a|the|this|my|our) (?:lines?|dialogue|scene|script)$/.test(first) ||
    /^here(?:'s| is) what (?:a|the|my|our) character says$/.test(first) ||
    /^(?!(?:i|we|you) )(?:[\p{L}-]+ ){1,4}(?:wants? to know|ask(?:ed|s)(?: me)?(?: this| to ask)?|says? this next|has an?(?: [a-z]+)? question)$/u.test(first);
}
// A first-person statement may be a line in an exercise or an answer
// about another learner. A preceding instruction about technical
// wording also takes priority over a standing request for plain words.
const learningAudience=new RegExp("\\b(?:my|our|your) "+learner+"\\b");
function differentLesson(line:string,agent?:string) {
  const words=withoutAgentAddress(line,agent).replace(/^(?:for this (?:one|answer|reply|explanation)|this time),? /,"");
  return answerWording(words).technical ||
    /^(?:please )?(?:use|i (?:want|prefer|need)) (?:the )?(?:(?:technical|specialist|precise|formal) (?:terms|language|terminology|vocabulary)|jargon)\b/.test(words) ||
    /^(?:[\p{L}-]+ ){1,4}(?:asked|said|wrote|asks|says|writes)(?: this| the following| this next)?:?$/u.test(words) ||
    /^i(?:'m| am) (?:preparing|writing|editing|working on) (?:a|my|our|the) (?:script|dialogue|scene)\b/.test(words) ||
    learningAudience.test(words) && /\b(?:ask|asking|asks|answer|reply|respond|question|explain|know|is typing(?: now)?$)\b/.test(words);
}
function recentAttribution(recent:readonly string[],agent?:string,learning=false) {
  return recent.some(text=>!text || text.length>600 || text.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'")
    .split(/[.!?;]+/).some(line=>borrowedQuestion(line.trim(),agent) || learning && differentLesson(line.trim(),agent)));
}

// Only an explicit first-person introduction can supply the field of
// study. The adjacent explanation still needs a related subject. A
// mention of a star or a cell alone cannot establish the field.
function introducedField(lines:string[],raw:string,ask:string,agent?:string) {
  if (lines.length!==2 || /^[^.!?;]*[.!?;]*\?/.test(raw) || /\b(?:my|our|he|she|they|we|i|you|for|instead|but)\b/.test(ask)) return;
  const first=withoutAgentAddress(lines[0],agent);
  const intro=/^i(?:'ve got| have(?: got)?) (?:an? ([a-z]+) question|a question about ([a-z]+))$/.exec(first);
  if (!intro) return;
  const field=intro[1]??intro[2];
  return fieldContains(field,ask) ? field : undefined;
}

function namesExplanation(ask:string,topic:string) {
  // Keep the first occurrence even when a later one changes number.
  // A telescope salesman is a different subject from a telescope.
  let first=ask.length,subject="",after="";
  for (const name of topicForms("explanation",topic)) {
    const start=ask.indexOf(" "+name+" ");
    if (start<0 || start>=first) continue;
    first=start;
    subject=name;
    after=ask.slice(start+name.length+2);
  }
  if (first===ask.length) return false;
  if (!after || afterSubject.test(after)) return true;
  const part=after.split(" ",1)[0];
  const tail=after.slice(part.length+1);
  return explanationPart(subject,part) && (!tail || afterSubject.test(tail));
}

const done=/\b(?:solved|finished|fixed|answered|gave up|give up|figured (?:it|this|that) out|worked (?:it|this|that) out|already know|no longer|not stuck|was stuck|was stumped|yesterday|last (?:week|night))\b/;
const assistance=/^(?:i (?:need|want|could use) (?:some )?help (?:with|on)|help (?:me )?with|help me (?:solve|figure out|work out)) (.+)$/;
const obstacle=/^i(?:(?:'m| am| feel) (?:still |really |completely )?(?:stuck|stumped) (?:on|with|by|at)| (?:can't|cannot) (?:solve|figure out|work out)) (.+)$/;

// The exercise itself can be the grammatical subject. Require an
// identifiable exercise and the speaker as the person who is stuck.
function difficulty(words:string) {
  const direct=obstacle.exec(words)?.[1];
  if (direct) return direct;
  const item=/^((?:this|the|my) .+) has (?:me (?:really |completely |still )?(?:stumped|stuck)|stumped me)$/.exec(words)?.[1];
  return item && namedExercise(topicKey(exerciseSubject(item))??"") ? item : undefined;
}

function helpWith(words:string) {
  const help=assistance.exec(words)?.[1];
  if (help) return help;
  const item=/^(?:(?:can|could|may) i (?:get|have) (?:(?:some )?help|a hand)|i (?:need|want|could use) a hand) with (.+)$/.exec(words)?.[1];
  return item && namedExercise(topicKey(exerciseSubject(item))??"") ? item : undefined;
}

// A current task can identify a narrower veto even if the original
// positive source is gone. This probe cannot activate a preference.
export function currentTask(line:string,details:readonly string[]=[]) {
  const start=startLine(line);
  if (start) return {trigger:"stuck" as const,topic:start.topic};
  const words=line.replace(polite,"");
  const help=helpWith(words),stuck=difficulty(words);
  if (help) return concerning("help",exerciseSubject(help,details));
  if (stuck) return concerning("stuck",exerciseSubject(stuck,details));
  if (repairLesson(questionWords(line)) || explanationText(line) || learningSubject(line)) return {trigger:"explanation" as const};
  return choiceRequest(line) ?? purchaseSubject(line) ?? ((attendance.test(line) || everydayPair(line)) && {trigger:"decision" as const});
}

// A refusal can name a component or a larger subject. Use exactly the
// question, subject boundary and first-occurrence check the task reader
// uses. No standing topic can be longer than six words.
export function* taskRefusals(lines:string[],raw:string,agent?:string):Generator<Condition> {
  if (!lines.length) return;
  const subject=lines.length===1 && learningSubject(withoutAgentAddress(lines[0],agent));
  if (subject) {
    yield {trigger:"explanation",topic:subject};
    // Earlier discussion withdrawals kept the exact spelling, including
    // its number. They remain vetoes even after the wording expires.
    for (const topic of topicForms("explanation",subject)) yield {trigger:"topic",topic,lesson:true};
    return;
  }
  // A single option can preserve a narrower refusal. It can never
  // establish that both items match a more specific request.
  const addressed=lines.map(line=>withoutAgentAddress(line,agent));
  const pair=scheduledPair(addressed,raw) ?? everydayPair(addressed[0]);
  const subjects:string[]=[];
  const choice=openChoice(addressed,raw,pair ? undefined : subjects);
  if (pair) {
    yield* refusalSubjects(pair.choice);
    for (const topic of pair.subjects) yield* refusalSubjects({trigger:"decision",topic});
  } else if (choice) {
    // Require a contiguous description of the two options. A location
    // or an unrelated comparison cannot supply a label for this choice.
    const labels=/^[^.!?;]+[.!?;] one(?:'s| is) ([\p{L} -]{1,60}?)(?: and|[.!;]) the other(?:'s| is) ([\p{L} -]{1,60})[.!;]?$/u.exec(raw);
    if (labels) sharedChoice(labels[1],labels[2],subjects);
    const item=choice.topic && !countedOptions.test(choice.topic) ? tornSubject.exec(choice.topic)?.[2]??choice.topic : undefined;
    for (const topic of subjects) {
      const candidate=choiceScope(topic);
      if (candidate?.topic && choosing(candidate,item,raw)) yield* refusalSubjects(candidate);
    }
  }
  if (choosing(choice,"place to stay",raw)) yield {trigger:"decision",topic:"place to stay"};
  // “I can't decide on a trip” does not specify a count. Two options
  // in the next sentence can also activate a two-trip refusal.
  if (lines.length===2 && choice?.topic?.startsWith("torn:two:")) yield* refusalSubjects(choice);
  // A detail can make the full turn too uncertain for a preference.
  // Keep the last complete request for a veto, stopping at a new
  // question. Never join a report to a question across omitted speech.
  const parts=raw.match(/[^.!?;]+[.!?;]*/g)?.map(part=>part.trim())??[];
  const adjacent=parts.length===lines.length && parts.every((part,i)=>part.replace(/[.!?;]+$/,"")===lines[i]);
  for (let i=lines.length-1,first=0;i>=first;i--) {
    const line=lines[i],repair=repairLesson(questionWords(withoutAgentAddress(line,agent)));
    if (repair) {
      yield repair;
      return;
    }
    const pair=i && adjacent ? [lines[i-1],line] : [line];
    const text=pair.length===2 ? parts[i-1]+" "+parts[i] : line;
    const linked=conceptQuestion(pair,text,agent);
    // “Can you explain it?” can refer to the immediately preceding
    // question. Never search beyond one such reference for a subject.
    if (!linked && adjacent && i>first && ideaRequest(line,agent).referring) {
      first=i-1;
      continue;
    }
    const {ask,concept}=currentExplanation(linked ? pair : [line],linked ? text : line,agent);
    if (concept) yield* refusalSubjects(concept);
    if (ask) {
      const field=introducedField(pair,text,ask,agent);
      if (field) yield {trigger:"explanation",topic:field};
      yield* explanationRefusals(ask);
    }
    if (ask || concept || adjacent && parts[i].includes("?")) return;
  }
}

function* explanationRefusals(ask:string):Generator<Condition> {
  for (const object of explanationObjects(ask)) {
    const words=object.trim().split(" ");
    for (let end=1;end<=words.length;end++) {
      if (end<words.length && !afterSubject.test(words.slice(end,end+2).join(" ")) &&
          !explanationPart(words[end-1],words[end])) continue;
      for (let start=Math.max(0,end-6);start<end;start++) {
        const topic=topicKey(words.slice(start,end).join(" "));
        if (topic && namesExplanation(object,topic)) yield {trigger:"explanation",topic};
      }
    }
  }
}

// A broad rule can only cover an exercise we can identify as a whole.
// "A book of puzzles" must not inherit a preference for puzzle help.
function namedExercise(subject:string) {
  const name=exerciseTopic(subject);
  if (!name) return false;
  if (name.startsWith("anagram of ")) return true;
  const words=name.split(" ");
  return words.length===1 || words.length===2 &&
    (exerciseInSubject(words[0],name) || exerciseInSubject(words[1],name));
}

const cardinals="one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const count="(?:[1-9]|"+cardinals.slice(0,9).join("|")+")";
const number="(?:[1-9]\\d?|"+cardinals.join("|")+")";
const itemNumber=new RegExp(" #?"+number+"$");
const entry=number+" (?:across|down)";
const gridPosition=new RegExp(" at "+entry+"$");
// A printed location can identify the current problem. Keep the
// container separate from its subject. A publisher's name, a person
// or a second assignment cannot stand alone as the location.
function printedLocation(text:string) {
  const label=/^(?:from|in|on) (?:an? |the |this (?:week|month)'s |today's )(.+)$/.exec(text)?.[1];
  if (!label) return false;
  const name=label.replace(/^([\p{L}]+s)' /u,"$1 ");
  if (!taskObject(name)) return false;
  const source=name.split(" about ",1)[0];
  return /\b(?:quiz|booklet|worksheet|paper|newspaper|pullout|magazine|page|card|box|menu|grid|book)$/.test(source);
}
function positionedItem(line:string) {
  const suffix=/^it(?:'s| is) the (?:very )?(?:first|last|final) one (.+)$/.exec(line)?.[1];
  return !!suffix && printedLocation(suffix);
}
const riddleFeature=new RegExp("^it has (?:(?:an?|"+count+") [\\p{L}-]+|[\\p{L}-]+s)$","u");
// The same riddle can describe an object directly or ask about its
// contradictory properties. A second request ends that reading.
function riddleDetail(text:string) {
  if (text.length>136 || /\b(?:i|you|we|he|she|me|my|him|her|us|our|their|your|his|and|or|not|instead|please|just|only|tell|give|ask|let|help|hints?|answers?|clues?|solutions?|want|need|prefer|stop|skip|forget|never mind|puzzles?|riddles?|anagrams?|crosswords?)\b/.test(text)) return false;
  if (/^(?:a|an|the) [\p{L} -]+$/u.test(text)) return !/\b(?:but|yet) (?!never |cannot |has no |no )/.test(text);
  return riddleFeature.test(text) ||
    /^(?:something (?:that|which)|it|what) (?!is |does |was )(?:[a-z]+s|can) (?:[\p{L}-]+ ){0,5}(?:(?:but|yet) (?:can't|cannot|doesn't|never|has no|isn't|no)|without|the more|the less) (?:[\p{L}-]+ ){0,4}[\p{L}-]+$/u.test(text);
}

// Separate a description of the riddle's subject from the name of
// the exercise. Do not strip any other preposition or trailing request.
function exerciseSubject(item:string,details:readonly string[]=[]) {
  // "This" can identify the current instance of a named exercise.
  // Leave the recurring source reader strict about one-off requests.
  item=item.replace(/ (?:today|now|again|right now)$/,"");
  const place=/ (?:from|in|on) .+$/.exec(item);
  let base=place && printedLocation(place[0].slice(1)) ? item.slice(0,place.index) : item;
  base=base.replace(itemNumber,"");
  if (/\bcrosswords? at /.test(base)) base=base.replace(gridPosition,"");
  const label=base.replace(/^(?:an?|the|my|this) /,"");
  if (namedExercise(label)) {
    if (/^anagrams?$/.test(label)) {
      const letters=details.map(letterGroup).find(Boolean);
      if (letters) return letters;
    }
    return label;
  }
  const riddle=/^((?:a |the |my )?(?:(?:word|logic|math) )?riddle) about (.{3,136})$/.exec(item);
  if (riddle && riddleDetail(riddle[2])) return riddle[1];
  return item;
}
export function sameExercise(item:string,topic:string|undefined) {
  return matchesExercise(exerciseSubject(item),topic);
}
function matchesExercise(exercise:string,topic:string|undefined) {
  if (differentPerson.test(exercise)) return false;
  const subject=topicKey(exercise);
  if (!subject) return false;
  if (!topic) return namedExercise(subject);
  if (topicForms("help",topic).includes(subject)) return true;
  return exerciseInSubject(topic,subject);
}

// Preserve a current question in its own right. Allow a follow-up
// explicitly about the same exercise, never a separate request simply
// because a puzzle appeared somewhere in the conversation.
export const neutralExerciseHelp=/^(?:any (?:ideas|help)|(?:can|could|would|will) you (?:please )?help(?: me(?: out)?)?(?: with (?:it|this|this one))?(?:,? please)?)$/;
const entryHelp=new RegExp("^(?:can|could|would|will) you (?:please )?help(?: me)? with "+entry+"$");
export function exerciseFollowup(line:string,subject?:string) {
  return neutralExerciseHelp.test(line) || (!subject || /\bcrosswords?$/.test(subject)) && entryHelp.test(line);
}
const clue=new RegExp("^(?:(?:"+entry+"|the clue) (?:is|reads) )?(?:("+number+") letters for …|…(?: , ("+number+") letters| \\(([1-9]\\d?)\\)))$");
function markedClue(line:string) {
  const [description,grid,extra]=line.split(/(?<! ), | and i have /);
  const match=clue.exec(description);
  if (extra!==undefined || !match) return false;
  if (grid===undefined) return true;
  const size=match[1]??match[2]??match[3];
  return grid.includes("_") && /^(?:[a-z_](?: [a-z_]){1,31}|[a-z_]{2,32})$/.test(grid) &&
    grid.replaceAll(" ","").length===(Number(size)||cardinals.indexOf(size)+1);
}
const emptyEntry=new RegExp("^(?:the (?:corner|row|column|square) (?:by|near|at) )?"+entry+" is (?:still )?(?:empty|blank)$");
// Accept exactly one marked clue with an enumeration. The words
// inside the quotation are never a puzzle direction or a subject.
export function crosswordSpeech(raw:string) {
  if (!/\bcrosswords?\b/.test(raw) ||
      !/^[^"“”]*(?:"[\p{L}\p{N}][\p{L}\p{N}' -]{0,95}"|“[\p{L}\p{N}][\p{L}\p{N}' -]{0,95}”)[^"“”]*$/u.test(raw)) return;
  const speech=maskQuotations(normalizeSpeech(raw)).replace(/ +/g," ").trim();
  if (speech.split(/[.!?] |[.!?]$/).some(markedClue)) return speech;
}
const moveLimit=" in "+count+"(?: moves?)?";
const chessQuestion=new RegExp("^how (?:do|can|should) i (?:find|force|play) (?:a |the )?(?:mate|checkmate|move)(?:"+moveLimit+")?$");
function exerciseQuestion(subject:string,line:string,prior:readonly string[]) {
  if (/^how (?:do|can|should|would) i (?:solve|start|approach|work out|figure out) (?:it|that|this|this one|this problem)$/.test(line)) return true;
  if (/^chess puzzles?$/.test(subject) && chessQuestion.test(line)) return true;
  if (/\briddles?$/.test(subject) && line.startsWith("what ") && riddleDetail(line)) return true;
  const target=/^how (?:do|can|should) i (?:find|calculate|determine|work out) (?:the |its )?([\p{L}-]{3,})(?:'s \w+)?$/u.exec(line)?.[1];
  return !!target && prior.slice(1).some(s=>s.split(/[^\p{L}-]/u).includes(target));
}
// Problem details may include a numerical statement or the position
// of a piece. An additional instruction can change the kind of help
// the user wants, even when the first line names the right exercise.
const digit="(?:an? )?"+count;
const position="(?:(?:(?:top|bottom|middle)(?:[- ](?:left|right))?|left|right|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|last|[1-9]) )?";
const candidates=new RegExp("^(?:(?:a pair of|the|these|both|two|the two|(?:two|both) of the) )?"+position+"(?:cells?|squares?|corners?|digits?|numbers?)"+
  "(?: in (?:the )?"+position+"(?:row|column|box))? (?:can|could|might|must) (?:only |both |each )?be "+digit+"(?: or "+digit+")?$");
const placement=new RegExp("^the "+position+"(?:(?:cell|square|corner) is|(?:row|column|box) (?:has|contains|is missing)) "+digit+"$");
const seating=/^(?:i (?:(?:can't|cannot) (?:tell|figure out|work out|determine)|don't know) who|the [\p{L}-]+) (?:sits?|is sitting|is seated) (?:next to|opposite|beside|to the (?:right|left) of) the [\p{L}-]+$/u;
const participants=/^there are (?:[2-9]|two|three|four|five|six|seven|eight|nine) (?:people|guests|chairs|seats|houses|rooms|boxes)(?: in a row| at the table)?$/;
const wordClass=/^(?:(?:the (?:answer|word|solution)|it) (?:must|should|needs to|has to|is supposed to) be|it(?:'s| is)) (?:an?|another) (?!hint|clue|answer|solution|puzzle|riddle|anagram)[\p{L}-]{2,32}(?: that (?:starts|ends) with (?:an? )?\p{L})?$/u;
const letter=/^(?:the (?:first|second|third|fourth|fifth|last) letter is|(?:it|the word) (?:starts|ends) with) (?:an? )?[\p{L}]$/u;
const wordLength=new RegExp("^(?:it|the word|the answer) has "+count+" letters$");
// The lowercased reader cannot distinguish “The letters are HARD”
// from an observation, or a jumble from someone's name. Require capitals
// for a contiguous group when granting help. Keep the broader veto.
export function ambiguousLetters(text:string) {
  const raw=text.normalize("NFKC").replace(/ +/g," ");
  if (!/\banagrams?\b/i.test(raw)) return false;
  for (const match of raw.matchAll(/\b(?:the letters are|i (?:have|need) to (?:turn|rearrange)) (\p{L}{2,32})(?=[.!?;, ]|$)/giu))
    if (!/^\p{Lu}+$/u.test(match[1])) return true;
  return false;
}
// Preserve the spelling for narrower requests and withdrawals.
function letterGroup(line:string) {
  const group=/^(?:the letters are (\p{L}{2,32})(?: and the category is (.+))?|i (?:have|need) to (?:turn|rearrange) (\p{L}{2,32}) into (an? .+))$/u.exec(line);
  if (group) {
    const kind=group[2]??group[4];
    if (!kind || taskObject(kind)) return exerciseTopic("anagram of "+(group[1]??group[3]));
    return;
  }
  const letters=/^(?:the letters are )?(\p{L}(?: \p{L}){1,31})(?:(?:, | and it(?:'s| is) )(an? .+))?$/u.exec(line);
  if (!letters) return;
  if (letters[2]) {
    const [kind,property,more]=letters[2].split(/ (?:that|which) /);
    if (!taskObject(kind) || more!==undefined) return;
    if (property) {
      const attribute=/^([\p{L}-]+s) (?:on|in|with|at) (.+)$/u.exec(property);
      if (!attribute || !taskObject(attribute[1]) || !taskObject(attribute[2])) return;
    }
  }
  return exerciseTopic("anagram of "+letters[1].replaceAll(" ",""));
}
const chessGoal=new RegExp("^(?:(?:white|black) (?:must|has to|needs to|to(?: move and)?) (?:win|(?:force )?(?:check)?mate)|(?:check)?mate)"+moveLimit+
  "(?: and i (?:can't|cannot) (?:see|work out|figure out) how)?$");
const chessPosition=/^(?:(?:it(?:'s| is) )?(?:white|black) to move|(?:the )?(?:white|black) (?:king|queen|knight|bishop|rook|pawn) is on [a-h][1-8])$/;
const numbers="(?:[2-9]|[1-9]\\d|two|three|four|five|six|seven|eight|nine|ten) (?:consecutive )?(?:positive |negative |whole |odd |even )?(?:integers|numbers|digits)";
const numberRelation=new RegExp("^(?:"+numbers+" (?:add up to|sum to|total|have a (?:sum|product|difference|total) of)|the (?:sum|product|difference) of "+numbers+" (?:is|equals)) -?\\d+$");
function problemDetail(line:string,subject:string,grounded:boolean) {
  const title=/^it(?:'s| is) (?:called|titled) (.+)$/.exec(line)?.[1];
  if (title || positionedItem(line)) return namedExercise(subject) && (!title || workTitle(title));
  if (/\bcrosswords?$/.test(subject)) return markedClue(line) || emptyEntry.test(line);
  if (/^(?:number puzzles?|(?:maths?|algebra|arithmetic) (?:puzzles?|problems?|exercises?))$/.test(subject) && numberRelation.test(line)) return true;
  if (/\bsudokus?$/.test(subject)) return candidates.test(line) || placement.test(line);
  if (/^logic puzzles?$/.test(subject)) return seating.test(line) || participants.test(line);
  if (/^anagrams?(?: of |$)/.test(subject)) return wordClass.test(line) || letter.test(line) || wordLength.test(line) || letterGroup(line)===subject;
  if (/^chess puzzles?$/.test(subject)) return chessGoal.test(line) || chessPosition.test(line);
  if (/\briddles?$/.test(subject)) {
    const about=/^(?:it(?:'s| is)|the riddle is) about (.+)$/.exec(line)?.[1];
    return about ? riddleDetail(about) : line.startsWith("it ") && riddleDetail(line);
  }
  if (/^(?:maths?|algebra|geometry|arithmetic|physics)(?: (?:homework|exercise|problem))?$/.test(subject)) {
    const task=/^i (?:have|need) to (.+)$/.exec(line)?.[1];
    if (task && (/^(?:factor|expand|simplify|solve(?: for)?) (?:[a-z]|\d+)(?: (?:[a-z]|\d+|squared|cubed|plus|minus|times|equals|one|two|three|four|five|six|seven|eight|nine|ten)){0,16}$/.test(task) ||
        /^(?:find|calculate|work out) the (?:length|volume|angle|area|perimeter|radius|diameter)(?: at [a-z]| of (?:a|the) (?:triangle|square|circle|rectangle|hexagon|cube|sphere))?$/.test(task))) return true;
  }
  // A neutral plea or a one-time instruction leaves the subject implicit.
  // Require a recognized detail of this particular kind of problem.
  if (grounded) return false;
  return !/\b(?:i|you|we|me|my|them|their|his|her|let|please|hints?|solutions?|answers?|clues?|not|instead|actually|now|later|then|give|stop|skip|leave|want|need|prefer|what|when|where|which|why|who|how|can|could|should|would)\b/.test(line) &&
    (/\d/.test(line) || /\b(?:is|are|equals|plus|minus|times|has|have|starts|ends|first|last|next|left|right|across|down)\b/.test(line));
}
const gridTarget=new RegExp(" (?:for|to) "+entry+"$");
const gridEntries=new RegExp("\\b"+entry+"\\b","g");
function sameEntry(subject:string,lines:string[]) {
  const entries=new Set(lines.join(" ").match(gridEntries));
  return !entries.size || entries.size===1 && /\bcrosswords?$/.test(subject);
}
// A refusal is also a direction. It closes the exercise to both history
// and task instructions without changing a standing preference.
export function exerciseDirection(line:string,question=false):"hint"|"solve"|null|undefined {
  const request=line.replace(/^(?:today|this time|for now|for once),? /,"");
  if (question && !/^(?:(?:can|could|will|would) you |(?:can|could|may) i (?:get|have) )/.test(request)) return;
  const action=request.replace(polite,"").replace(/^(?:just|only) /,"")
    .replace(/,? please$/,"").replace(/,? (?:today|this time|for now|for once|instead)$/,"");
  const command=action.replace(gridTarget,"");
  const wanted=command.replace(/^(?:(?:can|could|may) i (?:get|have)|i(?: want| need|'d like| would like)|(?:give|show|tell|offer) me) (?:just |only )?/,"");
  const explain=command.replace(/^(?:explain|walk me through) /,"");
  if (/^solve (?:it|this|this one)(?: outright| for me)?$/.test(action) ||
      (wanted!==command || explain!==command) &&
      /^the (?:full |complete |whole )?(?:answer|solution)(?: with (?:(?:the )?(?:reasoning|steps)|an explanation))?$/.test(explain!==command ? explain : wanted)) return "solve";
  if (/^(?:one|a|a single) (?:small |little )?(?:hint|clue|nudge)(?: instead of the (?:answer|solution))?$/.test(wanted)) return "hint";
  if (/^(?:no (?:hints|clues|spoilers|help)|(?:don't|do not) help me)$/.test(action) ||
      /^(?:let me|i want to) (?:try|solve|do) (?:it|this) (?:myself|alone|on my own)$/.test(action)) return null;
}

// The direction and exercise can be one sentence in either order.
// A hint for an unrelated task cannot attach to a puzzle elsewhere in
// the turn. Only facts specific to the named problem can follow it.
export function namedDirection(lines:string[],questions:boolean[]) {
  if (!lines.length || lines.length>3 || lines.some(line=>done.test(line))) return;
  const first=lines[0].replace(/,? please$/,"").replace(/,? (?:today|this time|for now)$/,"");
  const about=/^for ((?:this|my|the) (?:one )?[\p{L} -]+?),? ((?:can|could|would|will|may|i|i'd|please|just|only|give|show|tell|offer|explain|walk) .+)$/u.exec(first);
  const directed=/^(.+ (?:clue|hint|nudge|answer|solution)) (?:for|to) ((?:this|my|the) .+)$/.exec(first);
  if (!about && !directed) return;
  const item=about ? about[1].replace(/^this one /,"this ") : directed![2];
  const command=about ? about[2] : directed![1];
  const direction=exerciseDirection(command,questions[0]);
  if (!direction || gridTarget.test(command)) return;
  const subject=topicKey(exerciseSubject(item,lines));
  if (!subject || !matchesExercise(subject,undefined) || !sameEntry(subject,lines)) return;
  if (lines.slice(1).every((line,i)=>!questions[i+1] && problemDetail(line,subject,true))) return direction;
}
export function currentExercise(lines:string[],raw:string,rule?:SupportRule) {
  if (done.test(raw) || !lines.length || lines.length>3) return false;
  // directStatements strips punctuation. A question in the middle of
  // the turn can look like a statement of the problem without its mark.
  const phrases:string[]=raw.match(/[^.!?;]+[.!?;]*/g)??[];
  // Keep punctuation attached to the corresponding line when a direct
  // request precedes the puzzle. Only a neutral invitation can move
  // in front of a task when applying a standing request.
  if (lines.length>1 && (exerciseFollowup(lines[0]) ||
      !rule && exerciseDirection(lines[0],phrases[0]?.includes("?"))!==undefined)) {
    lines=[...lines.slice(1),lines[0]];
    phrases.push(phrases.shift()!);
  }
  if (phrases[0]?.includes("?") && !/^(?:(?:can|could|will|would) you |(?:can|could|may) i (?:get|have) )/.test(lines[0]) ||
      lines.length===3 && phrases[1]?.includes("?")) return false;
  const first=lines[0].replace(polite,"");
  const last=lines.at(-1)!;
  const asked=phrases.at(-1)?.includes("?")??false;
  const override=lines.length>1 && exerciseDirection(last,asked)!==undefined;
  if (override && rule) return false;
  const help=helpWith(first),stuck=difficulty(first);
  const item=help??stuck??(override ? /^i(?:'m| am) (?:working )?on (.+)$/.exec(first)?.[1] : undefined);
  if (!item || rule?.trigger==="stuck" && !stuck) return false;
  const name=exerciseSubject(item,lines);
  if (!matchesExercise(name,rule?.topic)) return false;
  const subject=topicKey(name);
  if (!subject || !sameEntry(subject,lines)) return false;
  const neutral=lines.length>1 && exerciseFollowup(last,subject);
  const question=lines.length>1 && (neutral || asked || /^(?:what|why|how|can|could|where|should|which|who)\b/.test(last));
  if (lines.some(line=>line.includes("…")) && !crosswordSpeech(raw)) return false;
  if (neutral && !namedExercise(subject) ||
      !lines.slice(1,question||override?-1:undefined).every(line=>problemDetail(line,subject,neutral||override))) return false;
  if (question && !neutral && !override && !exerciseQuestion(subject,last,lines.slice(0,-1))) return false;
  return !rule || !!help || rule.trigger==="stuck" || question;
}

// Return undefined to leave other triggers to their existing readers.
export function taskMatch(rule:SupportRule,lines:string[],raw:string,recent:readonly string[]=[],agent?:string) {
  const {style,topic,trigger}=rule;
  if (!stepApplies(rule,lines)) return false;
  if (trigger==="stuck" && startingTopic(topic)) {
    const actual=gettingStarted(raw,agent);
    return !!actual && !!topic && (actual===topic || broaderStarts(actual).includes(topic)) && !recentAttribution(recent,agent);
  }
  if (style==="five_minute_task") return false;
  if (trigger==="decision") {
    lines=lines.map(line=>withoutAgentAddress(line,agent));
    if (style==="ask_regret" || style==="ask_priorities") {
      if (decisionClosed(raw) || lines.some(sameOption)) return false;
      const pair=pairedQuestion(lines,raw);
      if (pair) return !recentAttribution(recent,agent) && choosing(pair,topic,raw);
      // Sharing a noun with an ordinary purchase cannot qualify a
      // specialized item. Check both names before using the category.
      if (topic && everydayOptions.test(tornSubject.exec(topic)?.[2]??topic)) {
        const items:string[]=[];
        const choice=openChoice(lines,raw,items);
        return !recentAttribution(recent,agent) && items.every(item=>householdItem.test(item)) && choosing(choice,topic,raw);
      }
    }
    // A phone plan, for example, does not describe an event to miss.
    if (topic && (countedOptions.test(topic) || style==="ask_regret" && /^torn:(?:(?:two|three):)?plans?$/.test(topic))) return false;
    // Ask for the recipient only on a complete, unqualified choice.
    // “Which gift should I get for …?” can already answer that question.
    if (style==="ask_recipient") {
      if (lines.length!==1 || !giftForms(topic) || !giftForms(choiceRequest(lines[0])?.topic) ||
          !/\b(?:gift|present)s?(?: should i (?:get|buy|choose|pick|take))?$/.test(lines[0]) ||
          recent.some(text=>!text || text.length>600 || alreadyNamed.test(text))) return false;
      return choosing(openChoice(lines,raw),topic,raw);
    }
    if (topic || style==="ask_priorities" && lines.some(line=>choiceRequest(line))) return choosing(openChoice(lines,raw),topic,raw);
    if (style==="ask_priorities" && (differentPerson.test(raw) || settled.test(raw) || directChoice.test(raw))) return false;
  }
  if ((trigger==="topic" || trigger==="explanation") && lines.length===1) {
    const subject=learningSubject(withoutAgentAddress(lines[0],agent));
    if (subject) return style==="plain" && !raw.includes("?") && !recentAttribution(recent,agent,true) &&
      (topic ? !!rule.lesson && topicForms("explanation",topic).includes(subject) : trigger==="explanation");
  }
  if (trigger==="explanation" || trigger==="general") {
    const {ask,concept}=currentExplanation(lines,raw,agent);
    if (ask===null) return false;
    const repair=repairLesson(questionWords(withoutAgentAddress(lines.at(-1)!,agent)));
    const question=ask || concept || repair ||
      lines.slice(0,-1).some(line=>currentTask(withoutAgentAddress(line,agent))?.trigger==="explanation");
    if (question && (lines.some(line=>borrowedQuestion(line,agent)) || recentAttribution(recent,agent,style==="plain") ||
        style==="plain" && lines.some(line=>differentLesson(line,agent)))) return false;
    if (repair && lines.length!==1) return false;
    if (trigger!=="explanation") return;
    if (repair) return !topic || topic===repair.topic;
    if (!topic) return;
    if (conceptTopic(topic)) return !!concept && (topic===difficultConcept.topic || topic===concept.topic);
    return !!ask && ([...explanationObjects(ask)].some(object=>namesExplanation(object,topic)) || introducedField(lines,raw,ask,agent)===topic);
  }
  if (trigger==="stuck" || trigger==="help") {
    if (style==="hint" || style==="solution") return currentExercise(lines,raw,rule) && !recentAttribution(recent,agent);
    if (done.test(raw)) return false;
  }
}
