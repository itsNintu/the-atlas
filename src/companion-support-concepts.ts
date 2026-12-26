import {withoutAgentAddress} from "./companion-cues.ts";
import {answerWording,workTitle} from "./companion-support-wording.ts";
import type {Condition} from "./companion-support-scope.ts";

// Keep a difficult explanation distinct from a request about a named
// subject. No literal subject or opinion about an idea supplies this key.
export const difficultConcept={trigger:"explanation",topic:"difficulty:concept"} as const;
// A current difficulty understanding a new idea is more specific than
// an invitation to explain something generally considered difficult.
export const learningConcept={trigger:"explanation",topic:"difficulty:learning"} as const;
export function conceptTopic(topic:string|undefined) {
  return topic===difficultConcept.topic || topic===learningConcept.topic;
}
// A transformation can name the process that translates an input to
// an output. A setting or a place where it happens cannot supply one.
const processNoun=/\b(?:election|auction|transaction|calculation|conversion|simulation|reaction|generator|converter|transformer)s?$/;
export const lessonNouns=[
  processNoun,
  /\b(?:camera|telescope|microscope|engine|machine|motor|computer|bicycle|robot|circuit|sensor|clock|planet|tide|current|cloud|wave|laser|loan|concept|idea)s?$/,
  /\b(?:schedule|timetable|map|chart|graph|diagram|statement|setting|mortgage|deductible|premium|co-?pay|payment|rate)s?$/,
  /\b(?:sun|moon|star|orbit|eclipse|comet|constellation|cell|organism|gene|chromosome|atom|molecule|element|ion|isotope|acid|rock|mineral|earthquake|continent)s?$/,
];

const learning=/^i(?:(?:'m| am) (?:still )?(?:having (?:trouble|difficulty|a hard time) understanding|struggling to understand)| (?:have (?:trouble|difficulty|a hard time) understanding|struggle to understand)) (.+)$/;
const adjectives=["hard","difficult","tricky","complicated","complex","challenging"];
const occasions=new Set(adjectives.flatMap(word=>["a "+word+" idea","a "+word+" concept",word+" ideas",word+" concepts"]));
const difficulty=(words:string)=>adjectives.includes(words.replace(/^(?:really|very|quite|so) /,""));
const lesson=/^(?:we (?:talk (?:about|through)|work through|discuss) (.+?)(?: together)?|(?:you explain|i ask you to explain|i ask (?:you )?for an explanation of) (.+?)(?: to me)?|i (?:(?:need|want|ask (?:you )?for) help understanding|ask you to (?:help me understand|walk me through)) (.+))$/;
export function conceptLesson(value:string) {
  const subject=learning.exec(value)?.[1];
  if (subject && /^(?:(?:a new|an unfamiliar) (?:idea|concept)|(?:new|unfamiliar) (?:ideas|concepts))$/.test(subject)) return learningConcept;
  const match=lesson.exec(value);
  if (match && occasions.has(match[1]??match[2]??match[3])) return difficultConcept;
}

// topicKey removes “my” and “our”. Such an idea belongs to a particular
// person and cannot become a lesson about any idea with this adjective.
export function personalConcept(scope:Condition,text:string) {
  const {topic,trigger}=scope;
  return (trigger==="topic" || trigger==="explanation") && !!topic && (occasions.has(topic) || occasions.has("a "+topic)) &&
    /\b(?:my|our) ([a-z]+ (?:idea|concept)s?)\b/.exec(text)?.[1]===topic;
}

// Earlier workers stored the literal subject of “you explain …” or
// “we discuss …”. Only the bounded veto reader needs these spellings.
export function* earlierConcepts():Generator<Condition> {
  for (const subject of occasions) {
    const topic=subject.replace(/^a /,"");
    yield {trigger:"explanation",topic};
    yield {trigger:"topic",topic};
    yield {trigger:"topic",topic:topic+" together"};
  }
}

// A named subject can follow “the difficult concept of …”. Never infer
// difficulty from the subject alone or let the qualifier introduce a
// person, a separate instruction or an explicit response style.
function conceptName(name:string) {
  return /^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(name) &&
    !/\b(?:i|me|my|mine|myself|he|his|him|himself|she|hers?|herself|you|yours?|yoursel(?:f|ves)|they|theirs?|them|themselves|we|ours?|ourselves|us|someone|somebody|and|or|but|not|never|instead|except|unless|if|when|who|which|how|in|with|without|for|to|please|using|use|give|again|now|before|last|today|yesterday)\b/.test(name);
}

// Restrict the additional reading to a complete impersonal subject.
// Preserve its qualifiers and never strip a possessive or a location.
export function nounPhrase(name:string) {
  return conceptName(name) && !/\b(?:an?|the|this|that|these|those|it|its|some|something|anything|there|no|only|about|of|by|at|on|from|after|while|where|what|why|whether|then|tomorrow|later|instead|is|are|was|were|can|will|would|could|should|ask|say|tell|as|also)\b/.test(name);
}

// A short label may name one part of a larger object, e.g. a page
// of a book. Never absorb another request, author or task into it.
export function taskObject(value:string) {
  const parts=value.split(/ (?:of|about|with|at|after) /);
  return parts.length<=2 && parts.every((part,index)=>{
    const name=part.replace(index ? /^(?:an?|the|our) / : /^(?:an?|the) /,"");
    return nounPhrase(name) && workTitle(name) &&
      !/\b(?:earlier|previous|example|script|exercise|assignment|pretend|rehearsal|quote|quoted|copy|copied|borrowed|said|wrote|asked|review|edit|send|write|fix|check|remember|recall|history)\b/.test(name);
  });
}
export function lessonSubject(text:string) {
  const name=text.replace(/^(?:an?|the) /,"");
  if (nounPhrase(name) && lessonNouns.some(test=>test.test(name))) return name;
}

export function discussesLesson(current:readonly Condition[],topic:string|undefined) {
  return !!topic && current.some(c=>c.lesson && c.trigger==="topic" && c.topic===topic);
}

// A first-person report of not understanding a mechanism names its
// own subject. Neither a secondary cause nor a bare mention can supply
// it. Keep complete clauses so another audience or instruction closes it.
const learningReport=/^i (?:still )?(?:don't|do not|can't|cannot) (?:understand|make sense of) (.+)$/;
const difference=/^why (.+?) (?:is|are|gets?|becomes?) (?:(?:so much|so|much|a little|a lot) )?(?:higher|lower|faster|slower|larger|smaller|bigger|warmer|cooler|hotter|colder|brighter|darker|longer|shorter|stronger|weaker)(?: when there(?:'s| is| are) (.+))?$/;
const conversion=/^how (.+?) (?:(?:turn|change|transform)s?|(?:is|are) (?:transformed|converted|changed)) into (.+?) in (.+)$/;
export function learningSubject(line:string) {
  const report=learningReport.exec(line)?.[1];
  if (!report) return;
  const mechanism=/^how (.+) works?$/.exec(report);
  if (mechanism) return lessonSubject(mechanism[1]);
  const change=difference.exec(report);
  if (change && (!change[2] || nounPhrase(change[2].replace(/^(?:an?|the) /,""))))
    return lessonSubject(change[1]);
  const process=conversion.exec(report);
  if (process && processNoun.test(process[3]) && nounPhrase(process[1]) && nounPhrase(process[2]))
    return lessonSubject(process[3]);
}

type Lesson={scope:typeof difficultConcept|typeof learningConcept;subject?:string};
function difficultObject(text:string):Lesson|undefined {
  const object=/^(?:a|this|that|the) ([a-z ]{1,22}) (?:idea|concept)(?: (?:of|behind|about) (.+))?$/.exec(text);
  if (object && difficulty(object[1]) && (!object[2] || conceptName(object[2])))
    return {scope:difficultConcept,subject:object[2]};
}

// Require the owner's stated difficulty learning a particular idea.
// Neither a difficult-sounding name nor a request to critique it suffices.
function learningDifficulty(line:string):Lesson|undefined {
  const subject=learning.exec(line)?.[1];
  if (!subject) return;
  const object=/^(?:a|an|this|that|the) (?:(new|unfamiliar) )?(?:concept|idea)(?: of (.+))?$/.exec(subject);
  if (object && (object[2] ? conceptName(object[2]) : !!object[1]))
    return {scope:learningConcept,subject:object[2]};
}

function statedDifficulty(line:string):Lesson|undefined {
  const report=/^(?:(?:this|that|the) (?:idea|concept) is|i find (?:this|that|the) (?:idea|concept)) (.+?)(?: (?:for me )?to (?:grasp|understand|follow))?$/.exec(line);
  if (report && difficulty(report[1])) return {scope:difficultConcept};
  const subject=/^(?:this|that|it)(?:'s| is) (.+)$/.exec(line)?.[1];
  if (subject) return difficultObject(subject);
  if (/^i(?:(?:'m| am) (?:still )?(?:having (?:trouble|difficulty|a hard time) understanding|struggling (?:with|to understand)|confused (?:by|about))| (?:can't|cannot) (?:understand|grasp|follow)) (?:this|that|the) (?:concept|idea)$/.test(line))
    return {scope:difficultConcept};
}

export function ideaRequest(line:string,agent?:string) {
  const ask=answerWording(withoutAgentAddress(line,agent)).question.replace(/^(?:(?:can|could|will|would) you )?(?:please )?/,"");
  const object=/^(?:help me understand|explain|unpack|walk me through|talk me through|break down) (.+?)(?: (?:to|for) me)?$/.exec(ask)?.[1] ??
    /^break (.+?) down(?: for me)?$/.exec(ask)?.[1];
  const referring=/^(?:it|this|that)$/.test(object??"") ||
    /^(?:what does (?:it|this|that) mean|how does (?:it|that|this) work)$/.test(ask);
  return {object,referring};
}

// A second sentence has to ask about the same idea. A new subject,
// criticism, a previous struggle or another speaker cannot supply it.
export function conceptQuestion(lines:string[],raw:string,agent?:string) {
  if (!lines.length || lines.length>2 || !/\b(?:idea|concept)\b/.test(raw) || /["“”]/.test(raw)) return;
  const {object,referring}=ideaRequest(lines.at(-1)!,agent);
  if (lines.length===1) return object ? difficultObject(object) : undefined;
  if (/^[^.!?;]*[.!?;]*\?/.test(raw)) return;
  if (!referring) return;
  const report=withoutAgentAddress(lines[0],agent);
  return learningDifficulty(report) ?? statedDifficulty(report);
}
