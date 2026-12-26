import {dayScope, roughDay} from "./companion-day.ts";
export {dayScope, roughDay};
import { mealPlan, menuScopes } from "./companion-support-meals.ts";
import { broaderStarts, startingTopic, startLine } from "./companion-support-start.ts";
import { conceptLesson, conceptTopic, difficultConcept, learningConcept, lessonNouns, lessonSubject } from "./companion-support-concepts.ts";
import { countedOptions, everydayOptions, householdItem, indecision, recurringIndecision, regretOrder, socialEvent, tornBetween, tornSubject } from "./companion-support-indecision.ts";
import { giftForms } from "./companion-support-actions.ts";
import { narrowerReview, praiseOpening, reviewCondition, reviewForms, reviewSubject, broaderReviews } from "./companion-support-review.ts";
import { broaderOutcome, competitionRefusals, outcomeCondition, outcomeTopic, overlappingCompetition } from "./companion-support-outcomes.ts";
import { broaderComplaint, complaint, currentTopic, mistakeCondition, situationCondition } from "./companion-support-situations.ts";
import { setbackCondition, specificMatch } from "./companion-support-setbacks.ts";
import { feelingCondition, specificFeeling } from "./companion-support-feelings.ts";
import type { AtlasSupportStyle } from "../plugins/atlas-companion/client.ts";

// A standing request changes how we respond. It cannot supply facts about a
// person, authorize a tool, or turn an old preference into a current feeling.
export type SupportStyle = AtlasSupportStyle;
export type Trigger = "general" | "anger" | "grief" | "anxiety" | "sadness" | "hardship" | "rough_day" | "vent" | "falling_out"
  | "embarrassed" | "grumpy" | "left_out" | "giving_up" | "lonely" | "discouraged" | "tired" | "reassurance" | "help" | "break" | "availability" | "greeting" | "homesick" | "hesitation"
  | "good_news" | "milestone" | "commitment" | "mistake" | "stuck" | "assumption" | "decision" | "feedback" | "explanation" | "topic" | "setback" | "work_comparison";
// Some requests require an explicit invitation to critique or a direct
// report of a situation. Neither qualification changes a withdrawal key.
export type Condition = {trigger:Trigger; topic?:string; presented?:true; onReport?:true; lesson?:true};
export type SupportRule = Condition & {revised:boolean} & (
  {style:SupportStyle; withdrawn?:false; replaces?:"listen"|"advise"|"restrained"|"celebrate"; task?:"cleaning"|"packing"|"studying"} |
  {withdrawn:true; style?:never; withdraws?:SupportStyle}
);

// Compare only inside one authorized read. The topic can name a person.
// Neither the rule nor its scope belongs in a response or log.
export function supportScope(rule: Condition) {
  return JSON.stringify([rule.trigger, rule.topic ? topicForms(rule.trigger,rule.topic)[0] : ""]);
}

// A withdrawal naming an action may affect only that action. In particular,
// cancelling a cheer must not retire a request for a low-key response.
export function partsOfStyle(style:SupportStyle):readonly SupportStyle[] {
  if (style==="five_minute_task") return [style,"advise"];
  return style==="brief_gentle" ? [style,"brief","gentle"] : [style];
}

export function relatedSupport(a:SupportRule,b:SupportRule) {
  if (supportScope(a)!==supportScope(b)) return false;
  if (a.withdrawn && b.withdrawn) return !a.withdraws || !b.withdraws || a.withdraws===b.withdraws;
  if (a.withdrawn) return !a.withdraws || !!b.style && partsOfStyle(b.style).includes(a.withdraws);
  if (b.withdrawn) return !b.withdraws || partsOfStyle(a.style).includes(b.withdraws);
  return true;
}

// Recognize the trigger before interpreting the requested response. Never
// discard an unrecognized condition to promote a request into a global rule.
export const triggers: [Trigger, RegExp][] = [
  ["lonely", /^(?:lonely|lonesome|isolated)\b/],
  ["discouraged", /^(?:discouraged|disheartened|demoralized|demoralised)\b/],
  ["embarrassed", /^(?:embarrassed|self-conscious|mortified)\b/],
  ["tired", /^(?:tired|exhausted|worn out)\b/],
  ["anger", /^(?:angry|furious|mad|irritated|livid|fuming|frustrated|seething|fed up|anger)\b/],
  ["grief", /^(?:grieve|grieving|grief|mourning|bereaved|bereavement|lose someone(?: close to me)?|talk about (?:my )?(?:grief|loss))\b/],
  ["anxiety", /^(?:anxious|anxiety|panicking|panicky|panic(?: attacks?)?|scared|worried|nervous|afraid|stressed(?: out)?|overwhelmed|swamped|spiraling|spiralling)\b/],
  ["sadness", /^(?:sad|low|down|let down|disappointed|heartbroken)\b/],
  ["hardship", /^(?:upset|struggling|hurt|hurting|having a (?:rough|hard|bad|difficult) time|need (?:some )?(?:comfort|emotional support|support))\b/],
  ["vent", /^(?:(?:need|want) to )?(?:vent(?:ing)?|rant(?:ing)?|complain(?:ing)?|grumbl(?:e|ing)|blow off steam|let off steam)\b/],
  ["good_news", /^(?:(?:share|tell you|have|bring you|give you|sharing|celebrate|celebrating) )?(?:my |a |some |the )?(?:good news|wins?|small wins?|victories|accomplishments?|success(?:es)?|achievements?|milestones?|win|succeed|proud|excited|happy|celebrations?|celebrating)\b/],
  ["decision", /^(?:mak(?:e|ing) (?:a |big |important )*(?:choices?|decisions?)|decid(?:e|ing)(?: on something)?|(?:need|have) to decide|stuck on a decision|weigh(?:ing)? (?:my |the )?options|ask(?:ing)? (?:you )?(?:for )?(?:your )?advice|(?:my |big |hard |important )?(?:choices?|decisions?))\b/],
  ["feedback", /^(?:(?:ask(?:ing)? (?:you )?(?:for )?(?:your )?|(?:share|show you|bring you|pitch|run by you) (?:a |an |my |one of my )?)?(?:opinion|view|feedback|critique|ideas?|plans?|proposals?|recommendation)|ask what you think)\b/],
  ["explanation", /^(?:explain(?:ing)?(?: how something works| things| something| stuff)?(?: to me)?|explanations?|ask (?:how|what) .{1,36} (?:works?|means?))\b/],
];

const topicHead = /^(?:(?:bring up|mention|discuss|talk(?:ing)? about|speak(?:ing)? about|tell you about|think(?:ing)? (?:of|about)|write about|miss(?:ing)?|remember(?:ing)?) )(.+)$/;
export function topicKey(text:string) {
  const s=text.replace(/^(?:my |our |the |a |an )/,"").replace(/'s (?:death|passing|funeral)$/,"");
  if (!/^[\p{L}][\p{L}'-]*(?: [\p{L}][\p{L}'-]*){0,5}$/u.test(s) ||
      /\b(?:you|him|her|it|them|he|she|they|us|we|me|there|someone|something|anything|this|that|those|these|or|and|but|unless|except|not|don't|when|if|then|please|to)\b/.test(s)) return;
  return s.replace(/^(?:father|papa)$/,"dad").replace(/^(?:mother|mum|mama)$/,"mom");
}

export function concerning(trigger:Trigger, detail:string):Condition|undefined {
  const topic=topicKey(detail);
  if (topic) return {trigger,topic};
}

// Keep the full object, including any distinguishing qualifiers. A
// complaint and a difficulty can share an object without sharing a rule.
// Falling out with a named person does not imply a particular feeling.
const subjectClause=/\b(?:i|my|their|your|his|our|a|an|the|one|who|which|what|for|of|at|with|in|by|on|about|from|without|instead|after|before|while|only|again|now|today|tomorrow|later|every|each|another|other|first|sometimes|anyone|everyone|decisions?)\b/;
export function reportedConcern(line:string,standing=false):Condition|undefined {
  if (standing) line=line.replace(/^i tell you (?:that )?(?=i(?:'m|'ve| am| have) )/,"")
    .replace(/^i fall out with /,"i have fallen out with ");
  else line=currentTopic(line).replace(/^(i(?:'m| am| have|'ve)) (?:still|just|really) /,"$1 ");
  const person=/^i(?:'ve| have) fallen out with ([\p{L}-]{2,36})$/u.exec(line)?.[1];
  const vent=standing ? /^i come (?:here|to you) to (?:vent|rant|complain) about (.+)$/.exec(line)?.[1] : complaint(line);
  const issue=vent ?? /^i(?:'m| am) having (?:trouble|difficulty) with (.+)$/.exec(line)?.[1];
  const target=person ?? (issue && /^my ((?:[\p{L}-]+ ){0,3}[\p{L}-]+)$/u.exec(issue)?.[1]);
  if (!target || target.length>60 || subjectClause.test(target)) return;
  const topic=topicKey(target);
  if (topic) return {trigger:person ? "falling_out" : vent ? "vent" : "stuck",topic,onReport:true};
}

export function concernStyle(style?:SupportStyle) {
  return style==="advise" || style==="listen" || style==="ask_first";
}

// Resolve a singular "one" only in requests for help with a named
// class of exercises. A person's name cannot be the task to solve.
export function exerciseTopic(topic:string) {
  // The letters being rearranged can also name a narrower request or
  // refusal. Preserve that word exactly, including a final "s".
  const anagram=/^anagrams? of (.*)$/.exec(topic);
  if (anagram) {
    const letters=anagram[1];
    if (/^[\p{L}]{2,32}$/u.test(letters) && topicKey(letters)===letters &&
        !/^(?:my|our|your|his|their|mine|ours|yours|theirs|myself|herself|himself|yourself|themselves|the|an)$/.test(letters))
      return "anagram of "+letters;
    return;
  }
  return /^(?:anagrams?|(?:[\p{L}-]+ ){0,3}(?:puzzles?|riddles?|sudokus?|crosswords?|clues?|equations?|brainteasers?)|(?:maths?|algebra|geometry|arithmetic|logic|word|physics) (?:problems?|exercises?))$/u.test(topic)
    ? topic.replace(/s$/,"") : undefined;
}

// Inflect only a known exercise or work. In particular, no rule here
// strips an "s" from a name or drops a qualifier such as "watercolor".
export function topicForms(trigger:Trigger,topic:string):string[] {
  if (repairTopic(topic)) return [topic];
  if (trigger==="decision") {
    const torn=tornSubject.exec(topic);
    if (torn) return topicForms(trigger,torn[2]).map(name=>topic.slice(0,-torn[2].length)+name);
    const gift=giftForms(topic);
    if (gift) return gift;
    if (everydayOptions.test(topic)) return ["everyday options","everyday choices"];
    if (householdItem.test(topic) || socialEvent.test(topic)) {
      if (/part(?:y|ies)$/.test(topic)) {
        const stem=topic.replace(/(?:y|ies)$/,"");
        return [stem+"y",stem+"ies"];
      }
      const one=topic.replace(/s$/,"");
      return [one,one+"s"];
    }
  }
  if (trigger==="stuck" || trigger==="help") {
    const one=exerciseTopic(topic);
    if (one?.startsWith("anagram of ")) return [one,one.replace(/^anagram /,"anagrams ")];
    if (one) return [one,one+"s"];
  }
  // Keep all preceding qualifiers. The last word of a named course
  // or offer can be plural when the owner compares several of them.
  if (trigger==="decision" && /\b(?:class|bus|coach)(?:es)?$/.test(topic)) {
    const one=topic.replace(/es$/,"");
    return [one,one+"es"];
  }
  if (trigger==="decision" && /\bferr(?:y|ies)$/.test(topic) ||
      trigger==="explanation" && /\bgalax(?:y|ies)$/.test(topic)) {
    const stem=topic.replace(/(?:y|ies)$/,"");
    return [stem+"y",stem+"ies"];
  }
  if (trigger==="explanation" && /\bvolcano(?:es)?$/.test(topic)) {
    const one=topic.replace(/es$/,"");
    return [one,one+"es"];
  }
  if (trigger==="decision" && /\b(?:offer|job|role|position|course|workshop|lesson|school|program|apartment|house|flat|room|hotel|flight|train|tram|trip|ticket|book|gift|project|phone|laptop|car|bike|bicycle|plan|route)s?$/.test(topic) ||
      trigger==="explanation" && lessonNouns.some(test=>test.test(topic))) {
    const one=topic.replace(/s$/,"");
    return [one,one+"s"];
  }
  if (trigger==="feedback") {
    const named=reviewForms(topic);
    if (named) return named;
    if (/\b(?:sketch|speech)(?:es)?$/.test(topic)) {
      const one=topic.replace(/es$/,"");
      return [one,one+"es"];
    }
    if (/\bstor(?:y|ies)$/.test(topic)) {
      const stem=topic.replace(/(?:y|ies)$/,"");
      return [stem+"y",stem+"ies"];
    }
    if (/\b(?:painting|drawing|illustration|portrait|photograph|photo|draft|design|poem|report|essay|song|novel|watercolou?r|letter|article|presentation|proposal)s?$/.test(topic)) {
      const one=topic.replace(/s$/,"");
      return [one,one+"s"];
    }
  }
  return [topic];
}

// A field can be named in the introduction to a question. Its
// narrower lessons also need to take precedence on that same turn.
const fields:ReadonlyMap<string,RegExp>=new Map([
  ["astronomy",/\b(?:suns?|solar|moons?|lunar|stars?|planets?|orbits?|eclipses?|comets?|galax(?:y|ies)|constellations?)\b/],
  ["biology",/\b(?:cells?|organisms?|genes?|dna|rna|chromosomes?|evolution|photosynthesis|mitosis)\b/],
  ["chemistry",/\b(?:atoms?|molecules?|elements?|ions?|isotopes?|reactions?|chemical|acids?)\b/],
  ["geology",/\b(?:rocks?|minerals?|earthquakes?|volcano(?:es)?|continents?|tectonic|magma|lava)\b/],
  ["statistics",/\b(?:mean|median|variance|correlation|probability|distribution|standard deviation)\b/],
]);
export function fieldContains(field:string,phrase:string) {
  return !!fields.get(field)?.test(phrase);
}

// A shared leading noun alone cannot establish a subject. A premium
// belongs to insurance, whereas an insurance agent is a separate subject.
export function explanationPart(subject:string,part:string) {
  if (/^settings?$/.test(part)) return !/\bsettings?$/.test(subject);
  if (/(?:^| )insurance$/.test(subject)) return /^(?:deductible|premium|co-?pay)s?$/.test(part);
  return /(?:^| )(?:mortgage|loan)$/.test(subject) && /^(?:payment|rate)s?$/.test(part);
}

function narrowerLesson(name:string,full:string) {
  if (full.startsWith(name+" ") && /^(?:in|on|with|at|under) /.test(full.slice(name.length+1))) return true;
  if (fieldContains(name,full)) return true;
  if (/ settings?$/.test(name) && / settings?$/.test(full))
    return full.replace(/ settings?$/,"").startsWith(name.replace(/ settings?$/,"")+" ");
  // Both "insurance" and "home insurance" can match a question
  // about a home insurance premium. A refusal for premiums or for
  // insurance premiums must reach both, with every qualifier intact.
  const part=full.slice(full.lastIndexOf(" ")+1);
  if (!explanationPart(name,part)) return false;
  const subject=full.slice(0,-part.length-1);
  if (!subject) return !/^settings?$/.test(part);
  return (" "+subject).endsWith(" "+name) || name.endsWith(" "+subject);
}

// “Torn between two courses” specifies a count. “Choosing an art
// course” specifies a narrower activity. The same choice may satisfy
// both, without either request outranking the other.
function qualifiedChoice(occasion:string,activity:string) {
  const torn=tornSubject.exec(occasion);
  if (!torn || activity===indecision.topic) return false;
  const named=tornSubject.exec(activity);
  // If both require hesitation, only the first may specify a count.
  if (named && (!torn[1] || named[1])) return false;
  return countedOptions.test(occasion) ||
    narrowerTask({trigger:"decision",topic:torn[2]},{trigger:"decision",topic:named?.[2]??activity});
}

// A decision can establish both the count and the activity. An
// explanation can concern both a setting and its device. Check each
// refusal against the current turn and any renewal of that exact scope.
export function overlappingSubjects(a:Condition,b:Condition) {
  if (!a.topic || !b.topic || a.trigger!==b.trigger) return false;
  if (a.trigger==="decision") return qualifiedChoice(a.topic,b.topic) || qualifiedChoice(b.topic,a.topic);
  return a.trigger==="explanation" &&
    (conceptTopic(a.topic)!==conceptTopic(b.topic) || / settings?$/.test(a.topic) || / settings?$/.test(b.topic)) &&
    supportScope(a)!==supportScope(b) && !narrowerTask(a,b) && !narrowerTask(b,a);
}

// Some occasions overlap without settling which response to prefer.
// A refusal can still limit a broader action in that same situation.
// Keep this comparison out of the ranking of positive requests.
export function narrowerRefusal(base:Condition,other:Condition) {
  if (overlappingCompetition(base,other)) return true;
  // Location and noise can both describe the person in this complaint.
  // Either can limit a reply here. Neither outranks the other.
  if (base.trigger==="vent" && other.trigger==="vent" && base.topic && other.topic &&
      base.topic.startsWith("noisy ")!==other.topic.startsWith("noisy ")) {
    const person=broaderComplaint(base.topic);
    if (person && person===broaderComplaint(other.topic)) return true;
  }
  if ((base.trigger==="hardship" || base.trigger==="sadness") && other.trigger==="discouraged" ||
      base.trigger==="hardship" && ["anxiety","anger","sadness","grief","mistake","vent","rough_day"].includes(other.trigger) ||
      base.trigger==="vent" && other.trigger==="anger")
    return !base.topic || other.topic===base.topic || undatedFeelingTopic(other.trigger,other.topic)===base.topic;
  if (!base.topic && other.trigger==="topic" && other.topic)
    return ["hardship","anxiety","anger","sadness","grief","vent","good_news"].includes(base.trigger);
  // A question about a named exercise can satisfy both getting stuck
  // and asking for help. Keep an unrelated help request independent.
  if (base.trigger==="help" && other.trigger==="stuck" && other.topic && exerciseTopic(other.topic))
    return !base.topic || topicForms("help",base.topic).includes(other.topic) || exerciseInSubject(base.topic,other.topic);
  return narrowerTask(base,other);
}

// A question can satisfy both a general task and a more specific one.
// Compare only those subject relationships the task reader accepts.
// “Evening classes” can refine “classes”, never “morning classes”.
export function narrowerTask(base:Condition,other:Condition) {
  if (base.trigger==="hardship" && other.trigger==="rough_day" && other.topic)
    return !base.topic || other.topic===base.topic;
  if (!base.topic || !other.topic || base.trigger!==other.trigger) return false;
  const trigger=base.trigger;
  if (undatedFeelingTopic(trigger,other.topic)===base.topic) return true;
  if (trigger==="stuck" && startingTopic(base.topic)) return broaderStarts(other.topic).includes(base.topic);
  if (trigger==="stuck" && mealPlan.test(base.topic)) return [...menuScopes(other.topic)].includes(base.topic);
  if (trigger==="work_comparison") return broaderComparisons(other.topic).includes(base.topic);
  if (trigger==="vent") return broaderComplaint(other.topic)===base.topic;
  if (trigger==="commitment") return other.topic.endsWith(" "+base.topic);
  if (trigger==="good_news") return broaderOutcome(other.topic)?.topic===base.topic;
  if (trigger==="setback") return base.topic==="match" && specificMatch(other.topic);
  if (trigger==="feedback") {
    if (narrowerReview(other.topic,base.topic)) return true;
    // The ordinary reader can match both a medium and a qualified
    // work. Keep project names and unrecognized nouns out of this test.
    if (reviewForms(base.topic) || reviewForms(other.topic)) return false;
    const names=topicForms(trigger,base.topic),works=topicForms(trigger,other.topic);
    return names.length>1 && works.length>1 && names.some(name=>works.some(work=>
      work.endsWith(" "+name) || work.startsWith(name+" ")));
  }
  if (trigger==="help" || trigger==="stuck")
    return exerciseInSubject(base.topic,other.topic);
  if (trigger!=="decision" && trigger!=="explanation") return false;
  if (trigger==="decision") {
    const name=topicForms(trigger,base.topic)[0];
    for (const parent of broaderChoices(other.topic))
      if (topicForms(trigger,parent)[0]===name) return true;
    return false;
  }
  if (repairTopic(base.topic) || repairTopic(other.topic)) return false;
  if (trigger==="explanation" && conceptTopic(other.topic))
    return /^(?:idea|concept)s?$/.test(base.topic) || base.topic===difficultConcept.topic && other.topic===learningConcept.topic;
  const narrower=topicForms(trigger,other.topic);
  return topicForms(trigger,base.topic).some(name=>narrower.some(full=>
    full.endsWith(" "+name) || trigger==="explanation" && narrowerLesson(name,full)));
}

// The feedback reader also recognizes a named kind of work after a
// qualifier. These are possible vetoes only. The caller checks them
// against the actual turn.
export function* feedbackSubjects(topic:string) {
  if (reviewForms(topic) || topic.startsWith("saving:")) return;
  const words=topic.split(" ");
  for (let end=1;end<=words.length;end++) for (let start=0;start<end;start++) {
    const name=words.slice(start,end).join(" ");
    if (reviewForms(name)) continue;
    // The medium in “a watercolor painting” can itself have a
    // preference. Only recognize known works inside a longer name.
    if (topicForms("feedback",name).length>1) yield name;
    else if (end===words.length) {
      yield name;
      // The ordinary feedback reader can also recognize the singular
      // of a regular plural, such as “graphics” or “responses”.
      if (/(?:ch|sh|x|zz|ss)$/.test(name)) yield name+"es";
      else if (!/(?:s|[^aeiou]y)$/.test(name)) yield name+"s";
    }
  }
}

// A retained refusal names the occasion, not the whole current question.
// Look for a refusal at each supported level of this particular task.
// A topic is at most six words. Only the veto path uses these candidates.
export function* refusalSubjects(current:Condition):Generator<Condition> {
  const {trigger,topic}=current;
  yield current;
  if (!topic) return;
  if (trigger==="work_comparison") {
    for (const parent of broaderComparisons(topic)) yield {trigger,topic:parent};
    return;
  }
  if (trigger==="good_news") {
    const parent=broaderOutcome(topic);
    if (parent) yield parent;
    yield* competitionRefusals(current);
  }
  if (topic===learningConcept.topic) yield difficultConcept;
  if (trigger==="stuck") for (const start of broaderStarts(topic)) yield {trigger,topic:start};
  if (trigger==="stuck") for (const menu of menuScopes(topic)) yield {trigger,topic:menu};
  if (trigger==="setback" && specificMatch(topic)) yield {trigger,topic:"match"};
  if (trigger==="feedback") for (const kind of broaderReviews(topic)) yield {trigger,topic:kind};
  if (trigger==="decision") for (const parent of broaderChoices(topic)) yield {trigger,topic:parent};
  if (trigger==="explanation" || trigger==="stuck" || trigger==="help" || trigger==="commitment") {
    const words=topic.split(" ");
    for (let i=1;i<words.length;i++) {
      const rest={trigger,topic:words.slice(i).join(" ")};
      if (narrowerTask(rest,current)) yield rest;
      const head={trigger,topic:words.slice(0,i).join(" ")};
      if (narrowerTask(head,current)) yield head;
    }
  }
  yield {trigger};
}

export function exerciseInSubject(topic:string,subject:string) {
  // “Logic puzzle” can qualify both as logic and as a puzzle. A
  // puzzle book or a book of puzzles cannot supply that relationship.
  const kind=exerciseTopic(topic);
  if (kind==="anagram") return !!exerciseTopic(subject)?.startsWith("anagram of ");
  if (kind && !kind.includes(" ") && /^(?:maths?|algebra|geometry|arithmetic|logic|word|number|physics|chess) \w+$/.test(subject))
    return exerciseTopic(subject)?.endsWith(" "+kind)===true;
  return /^(?:maths?|algebra|geometry|arithmetic|logic|physics)$/.test(topic) &&
    subject.startsWith(topic+" ") && /^(?:problems?|exercises?|equations?|puzzles?)$/.test(subject.slice(topic.length+1));
}

function taskScope(trigger:"help"|"stuck",text:string):Condition|undefined {
  const topic=topicKey(text);
  if (topic && topic!=="one") return {trigger,topic:exerciseTopic(topic)??topic};
}

// A destination is a different choice from transport, dates or
// accommodation. Require the speaker's whole, unqualified decision.
export function destinationChoice(line:string):Condition|undefined {
  const place=/^i (?:can't|cannot) decide where to (go|stay|travel) (on (?:holiday|vacation)|for (?:breakfast|lunch|dinner))$/.exec(line);
  if (place) return {trigger:"decision",topic:"where to "+place[1]+" "+place[2]};
}

export function choiceScope(item:string):Condition|undefined {
  const detail=item.replace(/^(?:two|three|several|different|some) /,"");
  if (/^(?:(?:my|the) )?(?:choices|options|things|alternatives)$/.test(detail) || !item) return {trigger:"decision"};
  const place=/^(?:a )?(place to (?:stay|live))$/.exec(detail);
  if (place) return {trigger:"decision",topic:place[1]};
  // The item in "drivers on school trips" is a driver. Never infer the
  // thing being chosen from the end of a prepositional phrase.
  if (/\b(?:i|one|which|whose|what|whether|between|for|their|his|her|your|of|in|at|by|from|on|near|over|with|without|after|before|about)\b|'/.test(detail)) return;
  return concerning("decision",detail);
}

// Keep a difficulty distinct from ordinary choosing even for the same
// subject. The count can be explicit or come from two named alternatives.
export function tornScope(item:string):Condition|undefined {
  const options=/^(two|three) (?:options|choices|alternatives)$/.exec(item);
  if (options) return {trigger:"decision",topic:"torn:"+options[1]+":options"};
  const choice=choiceScope(item);
  if (!choice?.topic) return choice;
  const count=/^(two|three) /.exec(item)?.[1];
  return {trigger:"decision",topic:"torn:"+(count ? count+":" : "")+choice.topic};
}

export function choiceCondition(value:string) {
  const torn=tornBetween.exec(value);
  if (torn) return tornScope(torn[1]);
  // The owner can name an ongoing choice without requesting help in
  // the condition. Keep a concrete object and every modifier. "Picking
  // up a gift" and "choosing for someone" are different activities.
  const active=/^i(?:'m| am) (?:trying to (?:choose|pick(?: out)?)|choosing|picking(?: out)?) ((?:an?|the|my) .+)$/.exec(value);
  if (active) {
    const scope=choiceScope(active[1]);
    if (scope?.topic && topicForms("decision",scope.topic).length>1) return scope;
    return;
  }
  const choose=/^(?:i ask you to help me (?:choose|pick(?: out)?|decide)|i (?:need help|want help|ask (?:you )?for help|get stuck) (?:choosing|picking(?: out)?|deciding)|i(?:'m| am) (?:choosing|deciding) between)(?: (?:between |on )?(.+))?$/.exec(value);
  if (choose) return choiceScope(choose[1]??"");
}

// Use the same relationships for applying a preference, resolving a
// more specific one and looking up a surviving refusal. A place to
// live need not be the place someone would book for a night.
function* broaderChoices(topic:string) {
  if (topic.startsWith("where to ") || topic===indecision.topic) return;
  if (countedOptions.test(topic)) return;
  const torn=tornSubject.exec(topic);
  if (torn?.[1]) yield "torn:"+torn[1]+":options";
  const item=torn?.[2]??topic;
  const words=item.split(" ");
  const names=item.startsWith("place to ") ? [item] : words.map((_,i)=>words.slice(i).join(" "));
  if (/^(?:apartments?|flats?|houses?)$/.test(item)) names.push("place to live");
  if (householdItem.test(item)) names.push("everyday options");
  if (socialEvent.test(item)) names.push("plans");
  for (const name of names) {
    if (torn || name!==topic) yield name;
    if (torn && (name!==item || torn[1])) yield "torn:"+name;
    if (torn?.[1] && name!==item) yield "torn:"+torn[1]+":"+name;
  }
}

// A bare "with a puzzle, give me a hint" can be for this turn. Only
// accept an explicit habit about a class of exercises in this form.
export function recurringExercise(line:string) {
  const m=/^(?:with|for|on) ([\p{L} -]{1,50}?s)(?: i (?:bring|show|send) you)?, (.+)$/u.exec(line);
  if (!m || !/\b(?:always|every time|each time|usually|by default|from now on|all i ever want|i (?:like|prefer))\b/.test(m[2]) ||
      !/\b(?:hint|clue|nudge|answer|solution)s?\b/.test(m[2])) return;
  const topic=exerciseTopic(topicKey(m[1])??"");
  if (topic) return {trigger:"help" as const,topic,action:m[2]};
}

// A comparison with people includes a role and, in turn, a group.
// Check both levels for a specific refusal before using a broad rule.
function broaderComparisons(topic:string) {
  if (!topic.startsWith("peers:")) return [];
  const role=/^(peers:[a-z]+):[a-z]+$/.exec(topic)?.[1];
  return role ? [role,"peers"] : ["peers"];
}

// The speaker must compare themselves to peers or their own work
// to someone else's work of the same kind. Keep “my work” as its
// original distinct scope. It cannot stand in for a named medium.
export function workComparison(line:string,mode:"recurring"|"current"="recurring"):Condition|undefined {
  if (!line.includes("compar")) return;
  const target=/ (myself|my ([a-z-]+)) (?:to|with) (.+)$/.exec(line);
  if (!target) return;
  const subject=line.slice(0,target.index);
  const recurring=/^i(?: compare|(?:'m| am| start| keep| find myself| catch myself) comparing)$/;
  const current=/^i(?:(?:'m| am) (?:still |just )?| keep (?:finding myself |catching myself )?| (?:can't|cannot) stop |(?:'ve| have) been |(?:'ve| have)? just caught myself )comparing$/;
  if (!(mode==="recurring" ? recurring : current).test(subject)) return;
  const [,,work,other]=target;
  const trigger="work_comparison";
  if (!work) {
    if (/^(?:others|other people|(?:every|some|any)(?:one|body) else)$/.test(other)) return {trigger,topic:"peers"};
    // Keep the whole relationship, including qualifiers, out of role
    // scopes. Neither a relative's work nor a past self is a peer.
    if (/^my (?:(?:older|younger|best|close) )?(?:sibling|sister|brother|cousin|parent|mother|father|partner|friend|colleague|neighbou?r|classmate|teammate|roommate)s?$/.test(other))
      return {trigger,topic:"peers:"+other};
    // A peer role names the activity. An explicit group can narrow it.
    const role=/^(?:the )?other ([a-z]{2,24}(?:ers|ors|ists|ians))(?: (?:in|on) my (class|club|group|team))?$/.exec(other);
    if (role) return {trigger,topic:"peers:"+role[1]+(role[2]?":"+role[2]:"")};
    return;
  }
  const forms=topicForms("feedback",work);
  if (forms.length===1 && !/^(?:work|art|writing|music|poetry|photography)$/.test(work)) return;
  const theirs=/^(?:other people's|others'|(?:some|every)(?:one|body) else's)(?: ([a-z-]+))?$/.exec(other) ??
    /^(?:the ([a-z-]+) of )?others$/.exec(other);
  if (!theirs || theirs[1] && !forms.includes(theirs[1])) return;
  return work==="work" ? {trigger} : {trigger,topic:forms[0]};
}

// Being tired at work and being tired after work can call for
// different replies. Preserve the relation in both the request and veto.
export function fatigueTopic(rest:string) {
  const timing=/^ (at|before|after|from) (.+)$/.exec(rest);
  if (!timing) return;
  const event=topicKey(timing[2]);
  if (event) return timing[1]+" "+event;
}

// Preserve the literal day for existing requests and retained refusals.
// Only a current report can also match the unqualified occasion. Keep
// the whole subject and any fatigue relation, including "before" vs "after".
export function undatedFeelingTopic(trigger:Trigger,topic?:string) {
  if (!topic || !topic.includes("'s ") || !["anxiety","anger","sadness","hardship","tired"].includes(trigger)) return;
  const day=/^((?:at|before|after|from) )?(?:today|tomorrow|tonight|this (?:morning|afternoon|evening)|next week)'s ((?:[\p{L}-]+ ){0,4}[\p{L}-]+)$/u.exec(topic);
  if (!day || !!day[1] !== (trigger==="tired") || topic.slice(day[1]?.length??0).split(" ").length>6 || topicKey(day[2])!==day[2] ||
      /\b(?:my|our|your|his|her|their|its|another|an?|the|by|at|on|after|before|from|for|in|with)\b/.test(day[2])) return;
  return (day[1]??"")+day[2];
}

// A repair question is about the owner's named item. A component
// may identify it on this turn. Do not drop the owner's qualifier or
// use the same topic for buying the item or learning how it works.
export function repairTopic(topic?:string) {
  return !!topic?.startsWith("repair:");
}
function repairNoun(item:string) {
  return /^(?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u.test(item) && topicKey(item)===item &&
    !/\b(?:i|my|our|your|their|his|her|which|who|what|how|on|about|in|for|of|with|without|after|before|from|at|by|while|only|instead|next|again|now|today|tomorrow|later)\b/.test(item);
}
export function repairLesson(line:string,standing=false):Condition|undefined {
  if (!standing) line=currentTopic(line.replace(/,? please$/,""));
  const target=standing ? /^i ask (?:you )?how to (?:fix|repair) (my .+)$/.exec(line)?.[1] :
    /^(?:how (?:do|can|should) i|(?:tell me|explain|show me) how to) (?:fix|repair) (.+)$/.exec(line)?.[1];
  if (!target) return;
  const part=!standing && /^(?:an?|the) (.+?) (?:in|on|of) (my .+)$/.exec(target);
  if (part && !repairNoun(part[1])) return;
  const item=/^my (.+)$/.exec(part ? part[2] : target)?.[1];
  if (item && repairNoun(item)) return {trigger:"explanation",topic:"repair:"+item};
}

export const asksAbout=/\bi ask (?:you )?(?:(?:a question|questions) )?about /;
export function condition(value:string):Condition|undefined {
  const work=reviewCondition(value);
  if (work!==undefined) return work??undefined;
  const achievementScope=outcomeCondition(value);
  if (achievementScope) return achievementScope;
  const mistake=mistakeCondition(value);
  if (mistake!==undefined) return mistake??undefined;
  const situation=reportedConcern(value,true) ?? situationCondition(value) ?? setbackCondition(value) ?? feelingCondition(value);
  if (situation) return situation;
  if (recurringIndecision.test(value)) return indecision;
  const comparison=workComparison(value);
  if (comparison) return comparison;
  const start=startLine(value,true);
  if (start) return {trigger:"stuck",topic:start.topic};
  // A day at work has a narrower scope than any distress at work.
  // Keep unknown qualifiers out of the general hardship reader too.
  const discussion=/^i (?:talk about|mention|bring up|tell you about|discuss) ((?:a \w+ day|\w+ days) at .+)$/.exec(value);
  if (discussion) {
    const scope=dayScope(discussion[1]);
    if (scope) return {...scope,onReport:true};
    if (roughDay.test(discussion[1].split(" at ",1)[0])) return;
  }
  const day=/^(?:i tell you (?:that )?)?i(?:'m having| am having| have|(?:'ve| have) had) (a \w+ day\b.*)$/.exec(value);
  if (day) return dayScope(day[1]);
  if (/^my anxiety (?:spikes|takes over|gets bad)$/.test(value)) return {trigger:"anxiety"};
  if (/^something goes well(?: for me)?$/.test(value)) return {trigger:"good_news"};
  if (/^we (?:talk (?:about|through)|discuss|weigh|consider) (?:my |our |a |big |important )*(?:decisions?|choices?|options)$/.test(value))
    return {trigger:"decision"};
  const trip=destinationChoice(value);
  if (trip) return trip;
  const choice=choiceCondition(value);
  if (choice) return choice;
  const lessonScope=conceptLesson(value) ?? repairLesson(value,true);
  if (lessonScope) return lessonScope;
  const inquiry=asksAbout.exec(value);
  if (inquiry?.index===0) {
    const subject=value.slice(inquiry[0].length);
    // Keep the actual subject. A possessive, another audience or a
    // qualification must not become a request about the whole category.
    if (/\b(?:my|our|your|his|their|hers|theirs|mine|things|stuff|for|how|why|what|whether|which|who|where|after|before|tomorrow|later|only|instead)\b|'s\b/.test(subject)) return;
    return concerning("explanation",subject);
  }
  // Preserve the subject of “how X works” before the broad
  // explanation pattern can consume it as part of a generic cue.
  const lesson=/^(?:you explain|i ask you to explain|i ask (?:you )?for an explanation of) (.+?)(?: to me)?$/.exec(value)?.[1];
  const mechanics=/^(?:we (?:talk about|discuss)|i ask(?: you)?|you explain|i ask you to explain) how (.+?) works?(?: to me)?$/.exec(value)?.[1];
  const meaning=/^i ask(?: you)? what (.+?) means?$/.exec(value)?.[1];
  const subject=mechanics??meaning??lesson;
  if (subject) {
    if (/^(?:things|stuff|something)$/.test(subject)) return {trigger:"explanation"};
    if (/\b(?:for|their|his|your|how|why|what|whether|which|who)\b/.test(subject)) return;
    const target=concerning("explanation",subject);
    if (target && !meaning && lessonSubject(subject)) target.lesson=true;
    return target;
  }
  if (/^i (?:ask (?:you )?for|need|want|come (?:here|to you) for|seek) (?:some )?reassurance$/.test(value))
    return {trigger:"reassurance"};
  const help=/^i (?:ask (?:you )?for|need|want|come (?:here|to you) for) (?:some )?help(?: (?:with|on) (.+))?$/.exec(value);
  if (help) return help[1] ? taskScope("help",help[1]) : {trigger:"help"};
  if (/^i (?:need|want) (?:your )?feedback$/.test(value)) return {trigger:"feedback"};
  const review=/^(?:i ask (?:you )?(?:to (?:critique|review|comment on)|for (?:your )?(?:criticism|feedback|a critique) (?:on|of|about))|you (?:review|critique|comment on)) (.+)$/.exec(value);
  if (review) return concerning("feedback",review[1]);
  value=value.replace(/^i come (?:here|to you) (?:feeling )?(?=(?:upset|sad|nervous|angry|worried|frustrated|discouraged) (?:over|about|with|at) )/,"i am ");
  // Only the speaker's own report can use “little” as another word
  // for “small”. Keep the venue and any further qualifications.
  value=value.replace(/^(i (?:share|have) (?:a |my )?)little (?=wins?\b)/,"$1small ");
  const body=value.replace(/^(?:i(?:'m|'ve)? |we |you )/,"")
    .replace(/^tell you i(?:'m| am| feel|'ve| have) /,"")
    .replace(/^(?:(?:am|feel|feeling|get|getting|start|really|need to|want to|come to you for|come to you with) ){0,3}/,"");
  if (body==="stuck") return {trigger:"stuck"};
  if (/^(?:share|tell you)(?: about)? something (?:difficult|hard|painful|upsetting)$/.test(body))
    return {trigger:"hardship"};
  if (/^(?:done|tried|do|try) something (?:fun |new |exciting )?for the first time$/.test(body))
    return {trigger:"milestone"};
  if (/^(?:treat(?:ing)?|read(?:ing)?|take|taking) (?:silence|no (?:reply|answer|response)) as (?:proof|a sign|evidence) (?:that )?(?:someone|people|they)(?:'s| is| are|'re) (?:mad|angry|upset) (?:at|with) me$/.test(body))
    return {trigger:"assumption"};
  const activity=/^(?:take on|commit to|agree to|sign up for|buy(?:ing)?|volunteer for) (?:any more |more |another |new )?(.+)$/.exec(body);
  if (activity) return concerning("commitment",activity[1]);
  const challenge=/^(?:stuck|run into trouble|have trouble|struggling) (?:with|on|at) (.+)$/.exec(body);
  if (challenge && !/\bdecision\b/.test(challenge[1])) return taskScope("stuck",challenge[1]);
  const critique=/^(?:give me feedback (?:on|about)|share|show you|send you|bring you) (.+)$/.exec(body);
  if (critique && !/\b(?:news|wins?|victor(?:ies|y)|milestones?|success(?:es)?|accomplishments?|achievements?|ideas?|plans?|proposals?)\b/.test(critique[1]))
    return concerning("feedback",critique[1].replace(/ with you$/,""));
  const goal=/^(?:hit(?:ting)?|reach(?:ing)?|meet(?:ing)?|achiev(?:e|ing)) (.+?) (?:goal|milestone|target)$/.exec(body);
  if (goal) return concerning("good_news",goal[1]);
  const achievement=/^(?:do well|succeed|win|excel) (?:in front of|before|at|in) (.+)$/.exec(body);
  if (achievement) return concerning("good_news",achievement[1]);
  const signal=body.replace(/^tell you about /,"tell you ")
    .replace(/^sound (?=overwhelmed\b|anxious\b|sad\b|discouraged\b|tired\b|worried\b|frustrated\b)/,"")
    .replace(/^worr(?:y|ying)(?= about )/,"worried");
  for (const [trigger, test] of triggers) {
    const match=test.exec(signal);
    if (!match) continue;
    if (trigger==="vent" && !/^i\b/.test(value)) return;
    const rest=signal.slice(match[0].length);
    if (!rest) return {trigger};
    const fatigue=trigger==="tired" && fatigueTopic(rest);
    if (fatigue) return {trigger,topic:fatigue};
    const detail=/^ (?:with|about|at|over|for|on|of|after|from|by|because of|in|before) (.+)$/.exec(rest)?.[1];
    return detail ? concerning(trigger,detail) : undefined;
  }
  const named=topicHead.exec(body)?.[1];
  // A direct discussion can include an explanation. Keep the original
  // topic key for personal turns and never infer a lesson from missing X.
  if (named) {
    const target=concerning(/'s (?:death|passing|funeral)$/.test(named) ? "grief" : "topic",named);
    if (target && /^we (?:talk about|discuss) /.test(value) && lessonSubject(named)) target.lesson=true;
    return target;
  }
}

const scopeIntro=/(?:^|[ ,])(?:when(?:ever)?|(?:every|each|any) time|if|before) (?=(?:i\b|we\b|you (?:explain|give me (?:writing )?feedback|review|critique|comment on|greet me)\b|(?:a|my) friend cancels on me\b|my anxiety\b|something goes well\b))/g;
export function scoped(line:string) {
  const exercise=recurringExercise(line);
  if (exercise) return exercise;
  const day=/^(?:on|for all our (?:chats|talks|conversations) about) ((?:a \w+ day|\w+ days) at [\p{L} -]+)[,—–] (.+)$/u.exec(line) ??
    /^on ((?:a \w+ day|\w+ days)(?: at \w+)?)[,—–]? (.+)$/.exec(line);
  const trailingDay=/^(.+?) on ((?:a \w+ day|\w+ days)(?: at .+)?)$/.exec(line);
  const dayCondition=day ? dayScope(day[1]) : trailingDay && dayScope(trailingDay[2]);
  if (dayCondition) return {...dayCondition,action:day?.[2]??trailingDay![1]};
  line=line.replace(/\b(ask(?:ing)?(?: me)?|check(?:ing)?(?: with me)?) if i\b/,"$1 whether i");
  line=line.replace(/\b(?:if|whether) i'm looking for\b/,"whether i am looking for");
  line=line.replace(regretOrder,"$1");
  const scopes=[...line.matchAll(scopeIntro)];
  if (scopes.length>1) return;
  if (scopes.length) {
    const m=scopes[0];
    const clause=line.slice(m.index!+m[0].length);
    const trigger=clause.split(/[,—–]| (?=(?:please |just |i (?:(?:now )?prefer|need|want|like|would like)|i'd (?:like|prefer|rather)|(?:can|could|would) you ))/,1)[0].trim();
    const parsed=condition(trigger);
    if (!parsed || /\bbefore $/.test(m[0]) && (parsed.onReport || outcomeTopic(parsed.topic) || reviewCondition(trigger) || parsed.trigger==="stuck" && startingTopic(parsed.topic) ||
        parsed.trigger==="mistake" || parsed.trigger==="setback" || parsed.trigger==="availability" || parsed.trigger==="break" ||
        parsed.trigger==="stuck" && mealPlan.test(parsed.topic??"") ||
        conceptTopic(parsed.topic) || repairTopic(parsed.topic) || asksAbout.test(trigger) || parsed.topic===indecision.topic || tornSubject.test(parsed.topic??"") || parsed.trigger==="rough_day" || parsed.trigger==="work_comparison")) return;
    if (specificFeeling(parsed) && (/\bbefore $/.test(m[0]) || !feelingCondition(trigger))) return;
    const action=(line.slice(0,m.index!)+" "+clause.slice(trigger.length)).replace(/^[ ,—–]+|[ ,—–]+$/g,"").trim();
    // A request for the order of feedback can describe discussing the
    // speaker's work without repeating the word “feedback”.
    if (parsed.trigger==="topic" && /^we (?:discuss|talk about) my /.test(trigger) &&
        /\b(?:start(?:ing)?|lead|begin) with (?:praise|a compliment|something positive|what works)$/.test(action))
      parsed.trigger="feedback";
    return {...parsed,action:action.replace(/^though, /,"")};
  }

  const occasion=/^(.+?\b(?:response|reaction|acknowledg(?:e)?ment)) (?:to|for) (?:my )?(good news|wins|achievements)$/.exec(line);
  if (occasion) return {trigger:"good_news" as const,action:occasion[1]};
  // A single request for feedback can also prescribe an opening. Require
  // an explicit recurrence and keep the same work as a full condition.
  const order=/^i(?:'d| would) (?:like|prefer) your feedback on (my [\p{L} -]+?) to ((?:start|begin|lead) with .+?),? (?:every|each) time$/u.exec(line);
  if (order) {
    const target=reviewSubject(order[1]);
    return target && praiseOpening.test(order[2]) ? {...target,action:order[2]} : undefined;
  }
  const work=/^(.*?\b(?:be (?:direct|honest|blunt|gentle|candid)|feedback|opinion|critique)) (?:of|on|about) (my [\p{L} -]+)$/u.exec(line);
  if (work) {
    const parsed=concerning("feedback",work[2]);
    return parsed && {...parsed,action:work[1].replace(/ with your feedback$/,"")};
  }
  const success=/^(.+?\b(?:celebrate|make a (?:fuss|big deal) (?:of|about))) (my [\p{L} -]+)'s (?:wins?|success(?:es)?|achievements?)$/u.exec(line);
  if (success) {
    const parsed=concerning("good_news",success[2]);
    return parsed && {...parsed,action:success[1].replace(/ (?:of|about)$/,"")};
  }
  const prefix=/^(?:for|on|with|during|when it comes to|when discussing) (.{2,62}?)[,—–] (?:though, )?(.+)$/.exec(line);
  if (prefix) {
    // An unidentified person or qualifier cannot become a feedback topic.
    if (/\b(?:rough|hard|tough|bad|difficult) days?\b/.test(prefix[1])) return;
    const parsed=condition(prefix[1]) ?? (/^(?:with|on|when)\b/.test(line)
      ? concerning(/\b(?:explain|explanations?|words|language|jargon)\b/.test(prefix[2])?"explanation":"feedback",prefix[1]) : undefined);
    return parsed && {...parsed,action:prefix[2]};
  }
  return {trigger:"general" as const,action:line};
}
