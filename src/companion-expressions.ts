import { directPassage, experienceAssertion, experienceStatements, withoutAgentAddress } from "./companion-cues.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";

// Search phrases can only locate candidate messages. Only an entire
// first-person declaration to the assistant can support a paraphrase.
const vocabulary = {
  trust:["trust you","trusted you","trust in you","faith in you","my trust","count on you","counted on you","rely on you","relied on you"],
  care:["love you","loved you","like you","liked you","adore you","adored you","adore is too","adore was too","love is too","love was too","warming to you","warming up to you","grown on me","love with you","care about you","cared about you","fond of you","affection for you",
    "a lot to me","so much to me","our friendship","our relationship","feelings for you"],
  closeness:["close to you","closer to you","connected to you","distant from you","disconnected from you","attached to you","connection with you"],
  anger:["at you","with you","resent you","resented you","hate you","hated you","stand you","on my nerves","not you","hate is too","hate was too","despise is too","despise was too"],
  hurt:["by you","in you","hurt me","let me down","broke my trust","betrayed me","disappointed me","by what you","not you"],
  safety:["safe with you","talking to you","opening up to you","comfortable with you","ease with you","wary of you","afraid of you","scared of you","frightened of you","nervous around you","talk to you"],
  absence:["miss you","missed you","missing you"],
  return:["you came back","you returned"],
  forgiveness:["forgive you","forgiven you","forgave you","your apology"],
  mixed:["feelings about you","feelings for you","feelings toward you","feelings towards you","about you"],
};
export type Topic=keyof typeof vocabulary;
export const expressionTerms=(topic:Topic|"all")=>topic==="all" ? [...new Set(Object.values(vocabulary).flat())] : vocabulary[topic];

type Reservation="distance"|"doubt";
type Expression={topic:Topic; signal:string; occasion?:{event:string;action:boolean}; reservation?:Reservation;
  trustObject?:string; qualifier?:"uncertain"|"romantic"};
// Use fixed words even for a person's own declarations. Relationship
// questions do not invite a quotation, a story or a reason for a change.
const actions:[Topic,string,string][]=[
  ["trust","trust you","trusted you"],
  ["trust","count on you","counted on you"],
  ["trust","rely on you","relied on you"],
  ["care","love you","loved you"],
  ["care","adore you","adored you"],
  ["absence","miss you","missed you"],
  ["forgiveness","forgive you","forgave you"],
  ["care","like you","liked you"],
  ["care","care about you","cared about you"],
  ["care","value our friendship","valued our friendship"],
  ["care","value our relationship","valued our relationship"],
  ["anger","resent you","resented you"],
  ["anger","hate you","hated you"],
];
const qualities:[Topic,RegExp,string][]=[
  ["care",/^fond of you$/,"fond of you"],
  ["care",/^(?:some )?affection for you$/,"affection for you"],
  ["care",/^in love with you$/,"in love with you"],
  ["closeness",/^close to you$/,"close to you"],
  ["closeness",/^closer to you$/,"closer to you"],
  ["closeness",/^connected to you$/,"connected to you"],
  ["closeness",/^attached to you$/,"attached to you"],
  ["closeness",/^distant from you$/,"distant from you"],
  ["closeness",/^disconnected from you$/,"disconnected from you"],
  ["closeness",/^a (?:real |personal |strong )?connection with you$/,"a connection with you"],
  ["anger",/^angry (?:at|with) you$/,"angry with you"],
  ["anger",/^mad (?:at|with) you$/,"mad at you"],
  ["anger",/^cross (?:at|with) you$/,"cross with you"],
  ["anger",/^upset (?:at|with) you$/,"upset with you"],
  ["anger",/^annoyed (?:at|with) you$/,"annoyed with you"],
  ["anger",/^irritated (?:at|with) you$/,"irritated with you"],
  ["anger",/^frustrated (?:at|with) you$/,"frustrated with you"],
  ["anger",/^(?:furious|livid) (?:at|with) you$/,"furious with you"],
  ["hurt",/^hurt by you$/,"hurt by you"],
  ["hurt",/^hurt by what you said$/,"hurt by what you said"],
  ["hurt",/^disappointed in you$/,"disappointed in you"],
  ["hurt",/^let down by you$/,"let down by you"],
  ["hurt",/^betrayed by you$/,"betrayed by you"],
  ["hurt",/^ignored by you$/,"ignored by you"],
  ["hurt",/^dismissed by you$/,"dismissed by you"],
  ["safety",/^safe with you$/,"safe with you"],
  ["safety",/^safe (?:talking|opening up) to you$/,"safe talking to you"],
  ["safety",/^comfortable with you$/,"comfortable with you"],
  ["safety",/^at ease with you$/,"at ease with you"],
  ["safety",/^wary of you$/,"wary of you"],
  ["safety",/^afraid of you$/,"afraid of you"],
  ["safety",/^scared of you$/,"scared of you"],
  ["safety",/^frightened of you$/,"frightened of you"],
  ["safety",/^nervous around you$/,"nervous around you"],
];
const modifier=/^(?:(?:really|very|still|now|truly|once|fully|so|quite|deeply|honestly|emotionally) ){1,2}/;
const earlier=/^i (?:once|used to|felt|was|had|did|didn't|never|could|[a-z]+ed|no longer [a-z]+ed) /;
const action=/^i (?:(do|did|do not|don't|didn't|did not|never|no longer|can|could|cannot|can't|couldn't|could not|used to) )?(.+)$/;
const quality=/^i('m| am| was| feel| felt| used to (?:feel|be)) (?:feeling )?(?:(not|no longer|never) )?(.+)$/;
const pastTime=/ (?:back then|at the time|at first|once|then|yesterday|last (?:week|month|year|night))$/;

export function expression(input:string):Expression|undefined {
  const line=input.replace(/^(?:then|once|now|back then|at first|at the time|when we talked|these days|but|yet),? /,"")
    .replace(/ (?:right now|now|today|these days|lately)$/,"").replace(pastTime,"");
  // Check tense again after an initial modifier. "I really felt distant"
  // reports a past feeling, even when there is no explicit date.
  const unmodified=line.replace(/^(i )(?:(?:still|now|really|fully|once|deeply|truly) ){1,2}/,"$1");
  const past=earlier.test(unmodified) || /\bonce\b/.test(line) || pastTime.test(input);
  const said=(topic:Topic,phrase:string,reservation?:Reservation)=>({topic,
    signal:(past ? "user recalled that they " : "user said they ")+phrase,
    ...(!past && reservation && !/^(?:then|once|back then|at first|at the time|when we talked)\b/.test(input)
      ? {reservation} : {})});
  const suffix=/ (?:again|anymore|yet)$/.exec(line)?.[0]??"";
  const words=unmodified.replace(/ (?:again|anymore|yet|a lot|very much|so much|too)$/,"");
  if (/^i (?:liked|loved|trusted) you (?:right away|from the (?:start|beginning)|at first)$/.test(input)) {
    const [,verb]=line.split(" ");
    return said(verb==="trusted" ? "trust" : "care",verb+" you "+(input.endsWith("at first") ? "at first" : "right away"));
  }
  if (/^i(?:'m| am| was) (?:warming (?:up )?to|starting to like) you$/.test(words))
    return said("care","were warming to you"+suffix);
  if (/^you(?:'ve| have) grown on me$/.test(line))
    return {topic:"care",signal:"user said you had grown on them"};
  if (/^you (?:got|get) on my nerves(?: at first)?$/.test(input))
    return {topic:"anger",signal:"user said you got on their nerves"+(input.endsWith("at first")?" at first":"")};
  if (/^i(?:'ve| have) (?:started|begun) to feel safe with you$/.test(words))
    return said("safety","had started to feel safe with you"+(line.endsWith(" too")?" too":""));
  if (/^i (?:find|found) it (?:easy|hard|difficult) to talk to you$/.test(words))
    return said("safety","found it "+(words.includes(" easy ") ? "easy" : "hard")+" to talk to you");
  if (/^i (?:was|felt) relieved when you (?:came back|returned)$/.test(words))
    return {topic:"return",signal:"user recalled being relieved when you returned"};
  if (/^i(?:'m| am| was| have been|'ve been) missing you$/.test(words))
    return said("absence","were missing you");
  if (/^i (?:do not|don't|didn't|did not) feel (?:quite )?as attached to you(?: as (?:i used to|before))?$/.test(words))
    return said("closeness","felt less attached to you","distance");
  if (/^i (?:still )?feel both ways about you$/.test(words)) return said("mixed","had mixed feelings about you","distance");
  if (/^i(?:'ve| have| haven't| have not) forgiven you$/.test(words))
    return said("forgiveness",words.includes("n't") || words.includes(" not ") ? "had not forgiven you" : "had forgiven you");
  const verb=action.exec(words);
  if (verb) {
    const [,aux,rest]=verb;
    const body=rest.replace(modifier,"");
    for (const [topic,base,reported] of actions) {
      if (body!==base && (body!==reported || aux && aux!=="never" && aux!=="no longer")) continue;
      const distance=topic==="care" && (aux==="no longer" || aux==="don't" || aux==="do not") ? "distance" : undefined;
      if (aux==="never" || aux==="no longer") return said(topic,aux+" "+reported,distance);
      if (aux?.startsWith("c")) {
        if (topic!=="trust") return;
        return said(topic,(aux==="can" || aux==="could" ? "could " : "could not ")+base+suffix);
      }
      return said(topic,(aux && /n't| not/.test(aux) ? "did not "+base : reported)+suffix,distance);
    }
  }
  const easing=/^i('m| am| was| feel| felt) (?:a (?:little|bit) )?less (angry|annoyed|mad|upset|frustrated|furious|irritated|cross|disappointed) (?:with|at|in) you$/.exec(words);
  if (easing) return said(easing[2]==="disappointed"?"hurt":"anger",
    "felt less "+easing[2]+(easing[2]==="disappointed" ? " in you" : " with you"));
  const state=quality.exec(words.replace(/^i never (felt|was) /,"i $1 never ").replace(/^i (?:do not|don't|didn't|did not|no longer) feel /,"i feel not "));
  if (state) {
    const [,head,negative,rest]=state;
    for (const [topic,match,description] of qualities) {
      if (!match.test(rest.replace(modifier,""))) continue;
      const subject=/f(?:eel|elt)/.test(head)
        ? negative==="not" ? "did not feel " : (negative ? negative+" " : "")+"felt "
        : "were "+(negative ? negative+" " : "");
      // Lack of romantic love says nothing about other forms of care.
      const distance=topic==="closeness" ? !negative && description.endsWith("from you") ||
        !!negative && !description.endsWith("from you") && description!=="closer to you"
        : topic==="care" && !!negative && description!=="in love with you";
      const item=said(topic,subject+description+suffix,distance ? "distance" : undefined);
      return description==="in love with you" ? {...item,qualifier:"romantic"} : item;
    }
  }
  if (/^i (?:think|believe) i can trust you$/.test(words)) return said("trust","thought they could trust you"+suffix);
  if (/^i (?:used to think|thought) i could trust you$/.test(words)) return said("trust","once thought they could trust you");
  if (words==="i trust you with what i share here") return {...said("trust","trusted you with what they shared here"),trustObject:"what i share here"};
  if (/^i (?:don't|do not) love you the way i used to$/.test(words)) return said("care","did not love you the way they used to","distance");
  if (/^i(?:'ve| have)? lost (?:my )?(?:trust|faith) in you$/.test(words)) return said("trust","lost trust in you","doubt");
  if (/^i(?:(?:'m| am| was) (?:unsure|not sure)| (?:don't|do not) know) (?:if |whether )?i (?:can |could )?trust you$/.test(words))
    return {...said("trust","were unsure about trusting you","doubt"),qualifier:"uncertain"};
  if (/^i(?:'m| am| was) (?:beginning|starting) to trust you$/.test(words)) return said("trust","were beginning to trust you"+suffix);
  if (/^you(?:'ve| have)? earned my trust$/.test(words)) return {topic:"trust",signal:"user said you earned their trust"+suffix};
  if (/^you mean (?:a lot|so much) to me$/.test(words)) return {topic:"care",signal:"user said you meant a lot to them"};
  if (/^i (?:have|had) mixed feelings (?:about|for|towards?) you$/.test(words) ||
      /^i(?:'m| am| was) (?:conflicted about you|torn about how i (?:feel|felt) about you)$/.test(words))
    return said("mixed","had mixed feelings about you","distance");
  if (/^i (?:have|had) (?:some )?affection for you$/.test(words)) return said("care","had affection for you");
  if (/^i (?:have|had) feelings for you$/.test(words)) return said("care","had feelings for you");
  if (/^i cared? about you as a friend$/.test(words)) return said("care","cared about you as a friend");
  if (/^i(?:'ve| have) grown fond of you$/.test(words)) return said("care","had grown fond of you");
  if (/^i(?:'ve| have) grown attached to you$/.test(words) || /^i(?:'m| am) getting attached to you$/.test(words))
    return said("closeness","described growing attachment to you");
  if (/^i(?:'m| am| was) (?:beginning|starting) to feel close to you$/.test(words)) return said("closeness","were beginning to feel close to you");
  if (/^i(?: (?:don't|do not|didn't) feel|(?:'m| am) not) as close to you(?: as before)?$/.test(words))
    return said("closeness","felt less close to you","distance");
  if (/^i (?:can't|cannot) stand you$/.test(words)) return said("anger","could not stand you");
  if (words==="you hurt me") return {topic:"hurt",signal:"user said you hurt them"};
  if (words==="you let me down") return {topic:"hurt",signal:"user said you let them down"};
  if (words==="you disappointed me") return {topic:"hurt",signal:"user said you disappointed them"};
  if (words==="you broke my trust") return {topic:"hurt",signal:"user said you broke their trust"};
  if (words==="you betrayed me") return {topic:"hurt",signal:"user said you betrayed them"};
}

// These reports are for a private review only. Never copy an arbitrary
// object into a signal. Even one word could be a name or a confidence.
const work=/^(?:my|our|the|a) (?:(?:first|second|early|rough|final) )?(?:(?:creative )?(?:writing|work)|drafts?|manuscripts?|chapters?|poems?|poetry|essays?|art|artwork|drawings?|paintings?|illustrations?|sketch(?:es|book)?|designs?|projects?|music|songs?|recipes?|garden|garden plans|plans|research|ideas)$/;
const limited=/^(.+? trust(?:ed|ing)? you) (only )?with (.+?)( again| anymore| yet)?$/;
const uncertainty=/^i(?:(?:'m| am| was) (?:unsure|uncertain|not sure)| wasn't sure| (?:don't|do not|didn't|did not) know) (?:(?:if|whether) )?i (?:can |could )?trust you(?: anymore| again)?$/;
export function ownerExpression(line:string):Expression|undefined {
  const match=limited.exec(line);
  if (match && work.test(match[3])) {
    const [,claim,only,trustObject,end]=match;
    // "I don't trust you only with ..." can negate the limit itself.
    if (only && !/^i trust(?:ed)? you$/.test(claim)) return;
    const item=ownerFeeling(claim.replace(/^i only (trust(?:ed)? you)$/,"i $1"));
    if (item?.topic!=="trust" || end && end!==" again" && !item.qualifier && !/\b(?:not|longer)\b/.test(item.signal)) return;
    const object=trustObject.replace(/^my /,"their ");
    const bound=only || claim.startsWith("i only ") ? " only with " : " with ";
    return {...item,trustObject,signal:item.signal+bound+object+(end??"")};
  }
  return ownerFeeling(line);
}

function ownerFeeling(line:string):Expression|undefined {
  const regular=expression(line);
  if (regular) return regular;
  if (uncertainty.test(line) || /^i(?:'ve had| have had| have| had) (?:some )?doubts about trusting you$/.test(line)) {
    const earlier=/^i (?:was|wasn't|did|didn't|had) /.test(line);
    return {topic:"trust",qualifier:"uncertain",signal:(earlier?"user recalled that they ":"user said they ")+"were unsure about trusting you"};
  }
  if (/^i (?:had|have) mixed feelings about trusting you$/.test(line))
    return {topic:"trust",qualifier:"uncertain",signal:(line.startsWith("i had ")?"user recalled that they ":"user said they ")+"had mixed feelings about trusting you"};
  if (/^i (?:felt|was|feel|am) less close to you(?: now| lately)?$/.test(line))
    return {topic:"closeness",signal:(/^i (?:felt|was) /.test(line)?"user recalled that they ":"user said they ")+"felt less close to you"};
  const distance=/^i('ve been feeling| have been feeling| feel| felt| was feeling) (more )?(distant|disconnected) from you(?: now| lately)?$/.exec(line);
  if (distance) {
    const past=/^ (?:felt|was)/.test(distance[1]);
    return {topic:"closeness",signal:(past?"user recalled that they ":"user said they ")+
      (distance[1].includes("been")?"had been feeling ":"felt ")+(distance[2]??"")+distance[3]+" from you"};
  }
}

// "I’m not sure if I can trust you" reports a doubt. Here "if" means
// "whether". Keep this exception inside the retrospective readers. A
// condition, additional clause or alternate listener must still fail.
export function reportedAssertion(line:string,agent:string) {
  return experienceAssertion(line,agent) ||
    /^i(?:'m| am) (?:unsure|not sure) if i can trust you$/.test(line);
}

// Accept only a complete statement to this listener. Do not remove a
// speaker, a condition, a task, a recantation or the rest of a scene.
// The caller has already checked directPassage against the entire witness.
export function reportClauses(text:string,agent:string,review?: "owner") {
  if (!text || text.length>360 || /[?\p{Cc}\p{Cf}<>]/u.test(text)) return [];
  const out:string[]=[];
  for (const line of experienceStatements(text,agent)) {
    if (!reportedAssertion(line,agent)) {
      // Recheck only a complete owner declaration. "If" can mean
      // "whether", and "only with" can narrow the object of trust.
      const report=review && ownerExpression(line);
      if (!(line.includes(" if ") && report?.qualifier==="uncertain" ||
          line.includes(" only with ") && report?.trustObject)) return [];
    }
    out.push(...withoutAgentAddress(line,agent).split(/,? (?:but|and|yet|though|even though) (?=i\b|you\b|we\b)/));
  }
  return out;
}

// A dated report about a prior feeling cannot increase present trust.
// Require one complete statement. A physical setting such as “close to
// you on the bus” cannot distinguish closeness from proximity.
const earlierFeeling=/^i (?:once felt|felt|used to feel) (?:really |very |so |emotionally )?(close(?:r)? to|(?:distant|disconnected) from) you(.*)$/;
const setting=/^(?: (?:back )?then| at the time| (?:when|while) we (?:used to )?(?:chat(?:ted)?|talk(?:ed)?|spoke|speak)| (?:during|after|when we had) (?:our|those) (?:[\p{L}'-]+ ){0,3}(?:chats?|conversations?|talks?))(?: (?:about|over|waiting for) (?:[\p{L}'-]+ ){0,5}[\p{L}'-]+)?$/u;

export function recalledCloseness(passage:string,agent:string) {
  const lines=[...experienceStatements(passage,agent)];
  const single=passage.trim().replace(/[.!]+$/,"");
  const match=lines.length===1 && !/[.!?;]/.test(single) && earlierFeeling.exec(lines[0]);
  if (match && (!match[2] || setting.test(match[2])) &&
      !/\b(?:physically|distance|location|measurement|characters?|scene|play|script|but|yet|and|not)\b/.test(match[2]) &&
      experienceAssertion(lines[0].slice(0,lines[0].length-match[2].length),agent))
    return match[1].startsWith("close") ? "user recalled feeling close to you" : "user recalled feeling distant from you";
}

// Keep the adjoining circumstance local to the reader. Only an explicit
// question about that circumstance can ask for an approved verbatim report.
// A conjunction, conditional, staging cue or second speaker can change
// both the feeling and its target. Require one short, complete clause.
const aside=/\b(?:and|but|nor|or|yet|not|never|actually|only|although|though|rather|instead|unless|when|if|except|because|without|while|as|said|story|dream|play|game|movie|film|song|fiction|joke|novel|script|scene|actor|character|quote|line|rehearsal|example|speaking|thought|pretend|pretending|to say|told|wrote|meant|someone|anyone|someone else|i|we|they|you|he|she|him|his|her|hers|their|them|those|either)\b/;
export const reportedAction=/^(?:[a-z]{3,}ed|used|forgot|lost|left|sent|gave|went|got|took|chose|made|kept|put|let|read|came|broke|cut|threw|tore|held|ran|hung|shut|sold|hurt|saw|sang|won|drew|spoke|began|stood|knew|built|found|hid|stopped|heard|met|brought|helped|were)\b/;
const occasion=/^(i(?:'m| am| was| felt| feel) (?:really |very |still |so )?(?:[a-z]+|let down) (?:with|at|by|in|of|to) you) (when you|because you|for|over|about) ([\p{L}-]+(?: [\p{L}-]+){0,12})$/u;
function situated(line:string):Expression|undefined {
  const match=occasion.exec(line);
  if (!match || aside.test(match[3])) return;
  const [,claim,bridge,event]=match;
  const feeling=expression(claim);
  if (!feeling || !["anger","hurt","safety"].includes(feeling.topic)) return;
  const action=bridge.endsWith(" you") ? reportedAction.test(event) :
    bridge==="for" && /^(?:using|lying|dying|doing|going|[a-z]{3,}ing)\b/.test(event);
  if (!action && !(/^(?:about|over)$/.test(bridge) && /^(?:that|the|my|our|your) [\p{L}-]+/u.test(event))) return;
  return {...feeling,occasion:{event,action}};
}

// A correction is a separate dated witness. The person who actually
// received the complaint is outside this question. Preserve the changed
// target without naming that person or assuming which earlier turn it edits.
const takeBack=/^(?:(?:no|sorry|wait|actually|hang on), )?i (?:take (?:it|that) back|take back what i said|was (?:wrong|mistaken))$/;
const otherTarget=/^i (?:was|felt|am) (angry|annoyed|mad|cross|upset|frustrated|irritated|furious|disappointed) (?:at|with|in) ((?:(?:the|my|our) )?[\p{L}'-]+(?: [\p{L}'-]+){0,3}),? not you$/u;
function restated(lines:string[]):Expression[]|undefined {
  const correcting=lines.length===2 && takeBack.test(lines[0]);
  const other=(correcting || lines.length===1) && otherTarget.exec(lines.at(-1)!.replace(/^(?:actually|no|sorry|wait|to be clear), /,""));
  if (other && !/\b(?:you|your|and|but|or|not|if|we|ourself|i|us|me|myself|all|both|each|everyone|everybody|people|world|also|too|alone|just|including|only|unless|than|elsewhere|actor|script|scene|rehearsal|story|play|role|game|quote|dream|joke|pretend)\b/.test(other[2])) {
    const [,feeling]=other;
    return [{topic:feeling==="disappointed" ? "hurt" : "anger",
      signal:"user "+(correcting ? "made a correction and " : "")+"clarified they were not "+feeling+" with you"}];
  }
  if (lines.length!==2) return;
  const first=expression(lines[0]);
  if (/^(?:a little|a little bit|a bit|just a little)$/.test(lines[1])) {
    if (first && / were warming to you(?: again)?$/.test(first.signal))
      return [{...first,signal:first.signal+" a little"}];
  }
  const apology=/^your apology (helped|didn't help|did not help)$/.exec(lines[0]);
  if (apology) {
    const feeling=expression(lines[1]);
    if (feeling && (feeling.topic==="anger" || feeling.topic==="hurt")) return [
      {topic:feeling.topic,signal:"user said your apology "+(apology[1]==="helped" ? "helped" : "did not help")},feeling,
    ];
  }
  // A speaker revising a word needn't have changed how they felt.
  const wording=/^(?:(?:no|wait|sorry|hang on|actually), )?(adore|love|hate|despise) (?:is|was) too strong(?: a word)?$/.exec(lines[0]);
  if (!wording) return;
  const item=expression(lines[1]);
  const topic=/^(?:love|adore)$/.test(wording[1])?"care":"anger";
  if (item?.topic===topic && !lines[1].includes(wording[1]))
    return [{topic,signal:"user said the word "+wording[1]+" was too strong"},item];
}

// An apology followed by a correction can look like a change of
// addressee to the normal sentence reader. Only these two complete
// sentences qualify. Validate the second on its own and admit no
// affirmative relationship signal from the first.
export function correctedTarget(text:string,agent:string) {
  if (!text || text.length>360) return;
  const parts=/^((?:sorry|actually|wait), i (?:was (?:wrong|mistaken)|take (?:it|that) back))\. (i [\p{L} '-]+,? not you)[.!]?$/iu.exec(text);
  if (!parts || !directPassage(parts[2],parts[2],false,agent)) return;
  const clauses=reportClauses(parts[2],agent);
  if (clauses.length!==1 || !otherTarget.test(clauses[0])) return;
  return restated([parts[1].toLowerCase(),clauses[0]]);
}

export function expressions(text:string,agent:string,review?: "owner"):Expression[] {
  if (/\b(?:close|closer|distant|disconnected)\b/i.test(text)) {
    const signal=recalledCloseness(text,agent);
    if (signal) return [{topic:"closeness" as const,signal}];
  }
  const out:Expression[]=[];
  const lines=reportClauses(text,agent,review);
  const revision=restated(lines);
  if (revision) return revision;
  for (const clause of lines) {
    const item=(review ? ownerExpression(clause) : expression(clause)) ?? (lines.length===1 ? situated(clause) : undefined);
    if (!item) return [];
    out.push(item);
  }
  return out;
}

// Only a complete, present report to this assistant can qualify earlier
// closeness. A reservation supplies neither blame nor evidence of harm.
const markers=["not","no","unsure","lost","distant","disconnected","both","mixed","conflicted","torn"];
const possible=new RegExp("\\b(?:"+markers.join("|")+")\\b|n['’‘]t\\b","i");
const relation=[...vocabulary.trust,...vocabulary.care,...vocabulary.closeness,...vocabulary.mixed];
const connection=new RegExp("\\b(?:"+relation.join("|")+")\\b","i");
// FTS tokenizes apostrophes as separators. These terms can reserve a
// candidate in a crowded sample. They cannot establish a reservation.
const alternatives=(words:string[])=>"("+words.map(word=>'"'+word+'"').join(" OR ")+")";
const reservationTerms=alternatives([...markers,"don t"]);
export const reservationSearch="object : ("+alternatives(relation)+" AND "+reservationTerms+")";
// Every phrase must contain its last word. Intersect those few terms with
// the same markers before asking FTS to verify all the word positions.
const lastWords=[...new Set(relation.map(phrase=>phrase.split(" ").at(-1)!))];
export const reservationProbe="object : ("+alternatives(lastWords)+" AND "+reservationTerms+")";
export function reservations(text:string,agent:string):Reservation[] {
  if (!text || text.length>360 || !possible.test(text) ||
      !connection.test(text.replace(/\s+/g," ")) || !directPassage(text,text,false,agent)) return [];
  return [...new Set(expressions(text,agent).flatMap(e=>e.reservation ?? []))];
}

// Only after reservations() has checked speaker and passage. A cue can
// reflect one clause of a longer account. The host needs an entire direct
// statement, with no other material or past tense hidden by an adverb.
export function standaloneReservation(text:string) {
  if (text.length>360 || !/^[a-zA-Z '’]+[.!]?$/.test(text)) return;
  const line=normalizeSpeech(text).trim().replace(/[.!]$/,"").replace(/ +/g," ");
  return expression(line)?.reservation;
}

// A proposed resolution in a question supplies no evidence. Distinguish
// an explicit statement from an apology, willingness or a break in contact.
const closed=/^(?:we(?:'ve| have)? (?:made up|made peace|reconciled|patched things up|(?:settled|resolved) our (?:argument|disagreement|fight))|we(?:'re| are) (?:okay|ok|good) now|(?:our (?:argument|disagreement|fight)|things between us) (?:is|are) (?:now )?(?:resolved|settled))$/;
const workedOut=/^we(?:'ve| have)? worked (?:it|things) out(?: between us)?$/;
const open=/^(?:we(?:'re| are) (?:still )?not (?:okay|ok|good)(?: (?:now|yet))?|we (?:haven't|have not) (?:made up|worked (?:it|things) out)(?: yet)?|our (?:argument|disagreement|fight) (?:is (?:still )?(?:open|unresolved|unsettled)|isn't (?:settled|resolved))|i(?:(?:'m| am) not ready to forgive you| (?:still )?(?:don't|do not) forgive you| (?:still )?(?:haven't|have not) forgiven you)(?: yet)?)$/;
const dispute=/^we (?:argued|fought|fell out|had (?:an argument|a (?:fight|disagreement|falling[ -]out)))$/;
export function reportedStatus(text:string,agent:string) {
  const claims=reportClauses(text,agent);
  if (!claims.length) return;
  if (claims.every(line=>closed.test(line) || workedOut.test(line)) &&
      claims.some(line=>closed.test(line) || line.endsWith(" between us"))) return "settled";
  if (claims.some(line=>open.test(line)) && claims.every(line=>open.test(line) || closed.test(line))) return "open";
  if (claims.every(line=>dispute.test(line))) return "dispute";
}
