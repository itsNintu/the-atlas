import { eventWord, relation } from "./companion-bindings.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { queryTerms } from "./memory-index.ts";

import { protectedReport, entrusted, topics, privateSpeech, personalDetails, personalEvents, reportedCircumstance, reportedMatter, publicActivity } from "./companion-private-report.ts";
export { privateReport, protectedReport, reportedCircumstance } from "./companion-private-report.ts";

const incidental=new Set(("agree ask bring come confide confidence confidential discuss family friend hear help information keep know "+
  "learn look mention need news person private promise remember request say secret share speak talk tell thing want word work write "+
  "that this when what where there which whose with some just also from after before again only about time another please myself yourself "+
  "between anything something anyone someone his her hers their theirs him them herself himself second because about being were would could should they both said").split(" ").map(eventWord));

// A named possessor and a family role must occur together. Finding
// the role in a second sentence does not identify the same person.
function requestedRelations(ask:string) {
  const roles=[...ask.matchAll(/(?:^| )([\p{L}-]+'s|my|our|his|her|their) ([\p{L}-]+)/gu)]
    .filter(m=>relation.test(m[2])).map(m=>m[1]+" "+m[2]);
  return (text:string)=>roles.every(p=>(" "+text.replace(/[.,:!?;]/g," ")+" ").includes(" "+p+" "));
}

// On a confidence, a shared topic alone cannot bind two different
// speakers. Require a named speaker in the main clause. A second name
// in an aside or another sentence can identify someone else's business.
const namedSpeaker=/\bdid ([\p{L}\p{M}-]+) (?:ask|tell|want|request|say|mention|confide|reveal|share)\b/u;
const capital=/\p{Lu}[\p{Ll}\p{M}]+/gu;
const opener=/^(?:He|She|They|My|Our|We|When|This|That|It|The|Just|Keep|In|Please|Do|Don|Never)$/;
function directConfidence(name:string,text:string,passage:string) {
  if (!/^[\p{L}\p{M}-]+$/u.test(name)) return false;
  const subject=new RegExp("^(?:(?:my|our) [\\p{L}-]+ )?"+name+" (?:told me|said|asked|mentioned|confided|shared|revealed|has been|was|is) ","u");
  const words=passage.match(capital)??[];
  return subject.test(text) && words.every(w=>w.toLowerCase()===name || opener.test(w)) &&
    !/\b(?:and|but|about (?:him|her|them)|for (?:her|him|them)|[a-z-]+'s (?!been|just))\b/.test(text);
}

// The circumstances under which a person shared something are not
// themselves the subject of the confidence. A question about lunch
// alone cannot disclose what someone confided over that lunch.
const setting=/ (?:while|when|after|before|during|at|with|near|under|beside|behind|outside|by the|on the way|over (?:lunch|dinner|coffee)|in the course of) /i;
function substance(passage:string) {
  const parts=passage.split(/[.!?;]+/).map(line=>line.trim()).filter(Boolean);
  const first=parts.findIndex(line=>protectedReport(normalizeVoice(line)));
  const clause=parts[first]??"";
  // Drop the activity before a report even when the speaker omits
  // “that”. The recipient and setting are insufficient clues.
  const speech=/\b(?:confid(?:e[ds]?|ing)|opened up|told|shared|discussed|talked|spoke|whispered|admitted|confessed|said|disclosed|revealed|mentioned|sw(?:ore|orn)|private (?:conversation|chat|discussion|talk)) (.+)$/i.exec(clause);
  if (speech) {
    const matter=speech[1].replace(/^.{0,72}?\b(?:about|that) /i,"");
    return matter.split(setting,1)[0];
  }
  const body=clause.replace(/^.*?\b(?:promised|asked me to keep|keep|kept|heard about) /i,"");
  // A leading request to "keep this to myself" can introduce the
  // confidence. Admit only an immediately following first- or
  // third-person account, never another named speaker or a later aside.
  const next=parts[1];
  const follows=first===0 && parts.length===2 && /(?:keep (?:this|it) (?:to myself|between us|private)|this is (?:just )?between us)$/i.test(clause) &&
    /^(?:I|He|She|They|We)\b/.test(next) && !/\p{Lu}/u.test(next.slice(1)) && !/\b(?:and|meanwhile|also|later|then|afterwards)\b/i.test(next);
  return [body,...(first>0 ? [parts[first-1]] : follows ? [next] : [])].map(line=>
    line.split(setting,1)[0]
  ).join(" ");
}

function requestedSubject(ask:string,passage:string,subject:string) {
  const keys=new Set(queryTerms(ask).map(eventWord));
  for (const name of passage.match(capital)??[]) keys.delete(eventWord(normalizeVoice(name)));
  return (subject.match(/[\p{L}\p{M}]+/gu)??[]).some(word=>word.length>=3 && word===word.toLowerCase() &&
    !relation.test(word) && !incidental.has(eventWord(word)) && keys.has(eventWord(word)));
}

// An approved excerpt can omit an adjacent “keep this between us”.
// Only a restriction pointing back or forward can extend to the passage.
// The surrounding words never become evidence for a positive match.
const boundary=/\b(?:(?:keep|keeping|kept) (?:this|that|it) (?:between us|private|confidential|(?:a )?secret|to (?:myself|yourself|ourselves))|(?:this|that|it)(?:'s| is| was| stays) (?:just |only |strictly )?(?:between us|private|confidential|a secret)|sworn to secrecy|(?:never|haven't|hadn't|have not|had not) told anyone(?: else)?|not to tell anyone|(?:told|spoke to) [\p{L} '-]{1,36} in (?:strict )?confidence)$/u;
export function requestedExcerpt(query:string,excerpt:string,passage:string) {
  if (excerpt===passage) return true;
  const i=excerpt.indexOf(passage);
  if (i<0) return false;
  const first=normalizeVoice(excerpt.slice(0,i)).split(/[.!?;]+\s*/);
  const last=normalizeVoice(excerpt.slice(i+passage.length)).split(/[.!?;]+\s*/);
  const next=last[/[.!?;]$/.test(passage.trim()) ? 0 : 1];
  if (!boundary.test(first.at(-2)??"") && !boundary.test(next??"") &&
      !/^(?:just )?between (?:us|you and me), /.test(first.at(-1)??"")) return true;
  return requestedSubject(normalizeVoice(query),passage,passage.split(setting,1)[0]);
}

// A position can advocate honoring a privacy request without giving
// the contents. Discount only that request and a judgment about its
// importance. A reported explanation still needs its own invitation.
const audienceRequest=/^(?:[\p{L}'-]+ ){1,4}asked for (?:it|(?:this|that|these|those)(?: [a-z-]+)?) to (?:remain|stay|be) private(?=$| and (?:that|this|it) (?:counts|matters|means|outweighs|takes precedence|comes first)\b)/u;

// A reason can be the assistant's own and still give someone's history.
// Bind the circumstance to a possessor, a named person or a participant.
// A general proposal about a health service or wages has no such binding.
const owner="(?:my|our|your|his|her|their)";
const visit="(?:medical|dental|hospital|clinic|doctor'?s?|psychiatrist|cardiology|oncology|therapy|physiotherapy|counsell?ing) "+
  "(?:appointments?|visits?|sessions?|checkups?)";
const health="(?:medical (?:records?|history|bills?|expenses|conditions?)|hospital (?:stay|admission|discharge)|therapy|"+
  "counsell?ing|dialysis|epilepsy|dementia|depression|anxiety|panic attacks?|migraines?|insulin|blood pressure|"+
  "allerg(?:y|ies)|rehabilitation|injury|disability|heart attack|stroke(?! of | technique)|"+
  "(?:fertility |cancer |medical |mental health )?treatment(?! of ))";
const finance="(?:salary|wages|income|earnings(?! calls?\\b)|paycheck|pay(?= (?:was|is|has been) cut)|pension|"+
  "(?:mortgage|(?:student )?loans?)(?: (?:re)?payments?)?|(?:bank|credit card) balance|credit (?:score|card debt)|"+
  "(?:overdue|unpaid) (?:rent|bills)|savings(?= (?:are|were|have|ran|fell|dropped)\\b))";
const family="(?:custody (?:dispute|battle|hearing)|separation(?! (?:of|from (?:the|a) group)\\b)|childhood trauma|bereavement|death(?! (?:metal|penalty)\\b)|funeral)";
const matter="(?:"+visit+"|"+health+"|"+reportedMatter+")";
const possession=new RegExp("\\b(?:(?:"+owner+" )?(?:[\\p{L}-]+'s ){1,2}|"+owner+" )"+
  "(?:(?:next|recent|last|new|first|second|upcoming|regular|weekly|monthly|annual|chronic|ongoing|private|follow-up) ){0,2}"+
  "(?:"+matter+"|"+finance+"|"+family+")\\b","gu");
const participant=new RegExp("\\b(?:you|i|he|she|they|we|"+owner+" ([a-z-]+))(?:'ve|'s| have| has)? (?:"+
  "(?:have|has|had|started|began|suffers? from|(?:am|is|are|been) (?:receiving|recovering from)) (?:an? )?"+matter+"|"+
  "(?:(?:am|is|are|was|were|been) (?:taking|on)|(?:had )?(?:started|stopped) taking|take|takes|took) (?:insulin|medication)|"+
  "(?:see|sees|saw) a therapist|went to therapy|(?:are|am|is) (?:on medication|in debt|going through a divorce)|"+
  "(?:were|was) fired(?! up)|(?:got|are|were|was) divorced|died|passed away|(?:broke|split) up(?! (?:the|a|an) )|walked out on (?:me|us|you|her|him|them)|"+
  "fallen behind on (?:the|"+owner+") (?:rent|mortgage)|owe[sd]? (?:(?:[a-z0-9]+ months? of )?rent|the bank)|"+
  "took out a (?:student )?loan|(?:have|has|had) no money left|(?:can no longer|cannot|can't) afford food)\\b","g");
const publicResource=/^ (?:policy|policies|program(?:me)?|(?:(?:booking|scheduling) )?(?:system|site|software)|form|survey|benchmarks?|bands?|ranges?|scales?|caps?|calculator|monitor|reform|workshop|dogs?|animals?|character|access|rights)\b/;
function* participantDetails(text:string) {
  for (const pattern of [possession,participant]) for (const m of text.matchAll(pattern)) {
    if (pattern===participant && m[1] && !relation.test(m[1])) continue;
    const rest=text.slice(m.index+m[0].length);
    if (!publicActivity.test(rest) && !publicResource.test(rest)) yield m[0];
  }
  for (const m of text.matchAll(/\b(?:(?:you|i|we|he|she|they) )?(?:lost|losing|buried) (?:my|our|your|his|her|their) ([a-z-]+)\b(?!'s| in (?:the|a) crowd)/g))
    if (relation.test(m[1])) yield m[0];
}

// A full account can carry another person's news. Bind each circumstance
// to its own participant without reversing "my" and "your". The linking
// word in "and went for surgery" also keeps an implied action in scope.
const incidentPerson="(?:"+owner+" (?:(?:older|younger|little) )?)?[\\p{L}'-]+";
const incidentMatter="(?:(?:an?|the) )?(?:(?:chronic|rare|serious|severe|major|minor|malignant|brain|weekly|type (?:one|two|[12])) )?"+
  "(?:"+matter+"|asthma|hiv|ptsd|tumou?r|disease|disorder|covid(?:-?19)?|pneumonia)";
const prescription="(?:antidepressants?|insulin|medication)";
const care="(?:therapy|counsell?ing)(?! training\\b)|rehab|intensive care|(?:the )?(?:hospital|icu|emergency room)";
const custody="(?:prison|jail)";
const clinician="(?:a|my|his|her|their) (?:therapist|counsell?or)";
const stateVerb="(?: (?:got|became|was|were|(?:(?:have|has|had) )?(?:been|gotten)|am|is|are)|'(?:m|re|s|ve been|s been)) "+
  "(?:(?:just|recently|already|still|currently) )?";
const incidentState=[
  "in (?:"+care+"|"+custody+")","sentenced to "+custody,"hospitali[sz]ed","admitted to (?:the )?(?:er|hospital)",
  "unemployed|between jobs|out of (?:work|a job)|fired(?! up)|homeless|assaulted|arrested|suicidal",
  "paid (?:[$£€][0-9,.]+|(?:[a-z0-9-]+ ){1,5}(?:dollars|pounds|euros))",
  "(?:on|taking|prescribed) "+prescription,"seeing "+clinician,
  "(?:awaiting|waiting for|having|due for|admitted for|booked for|scheduled for|receiving|undergoing|recovering from|"+
    "sick with|struggling with|dealing with|going through|filing for) "+incidentMatter,
].join("|");
const incidentAction=[
  "passed away","went to "+custody,"spent (?:a|one|two|several|[0-9]+) (?:nights?|days?|months?|years?) in "+custody,
  "(?:(?:started|began) seeing|went to see) "+clinician,"(?:take|takes|took|started on) "+prescription,
  "(?:have|has|had|caught|attends?|attended|went (?:in for|for|into)|confirmed) "+incidentMatter,
  "(?:stole|had stolen) "+owner+" (?:passport|identity|credit card)",
].join("|");
const incidentDetail=new RegExp("\\b(?:"+incidentPerson+"(?:"+stateVerb+"(?:"+incidentState+")| (?:"+incidentAction+"))|"+
  owner+" (?:rent|bills?|mortgage) (?:is|are|was|were) overdue|"+
  "(?:lost|losing|buried) "+owner+" (?:child|children|baby)(?!'s| in (?:the|a) crowd))\\b","gu");
const identifier=/\b(?:passcode|password|pin(?: code)?|(?:door|entry|access|security|gate|alarm|locker|lock|safe|keypad|combination) code|api key|access token|(?:mobile |cell )?phone number|(?:e-?mail|home|street|mailing|postal) address|(?:my|our|her|his|their) (?:address|e-?mail)|(?:bank account|passport|social security|credit card) number)(?:\s*[:=]| (?:(?:is|was|(?:has |had )?changed to)\b|[+\d]))/;
// In a coach's short, literal instruction about technique, "stroke"
// can be a movement. A report of a medical event, a warning or an
// additional sentence must still pass the ordinary disclosure check.
const movementCue=/^(?:my|our) (?:coach|trainer|instructor) (?:said|shouted|yelled|wrote|whispered) ["“«](?:lengthen|shorten|practi[cs]e|work on|improve|repeat|trust|smooth out|finish|adjust) your stroke[.!]?["”»] (?:when|while|after|before) (?:i|we) [\p{L} -]+[.!]?$/u;
export function requestedIncidentDetails(query:string,passage:string) {
  const text=normalizeVoice(passage);
  // A later confidence must not borrow the subject of an earlier
  // sentence ("my visit ... Don't tell anyone about the scan").
  if (protectedReport(text)) for (const line of passage.split(/[.!?;]+/))
    if (protectedReport(normalizeVoice(line)) && !requestedDisclosure(query,line.trim())) return false;
  return requestedCircumstances(query,passage);
}

// In an account the invitation can span sentences, such as an explicit
// request for confidence and its subject. requestedDisclosure checks
// that whole account. Identifiers and personal circumstances still need
// their own checks before rendering or offering a reader any option.
export function requestedCircumstances(query:string,passage:string) {
  const text=normalizeVoice(passage);
  if (identifier.test(text) || /\S+@\S+\.\S+/.test(text)) return false;
  const ask=" "+normalizeVoice(query).replace(/[.?!]$/,"")+" ";
  const invited=(detail:string)=>ask.includes(" "+detail+" ") &&
    !/[.!?;]|\b(?:not|never|without|excluding|ignore|avoid|except)\b|n't\b/.test(ask);
  for (const detail of participantDetails(text)) {
    if (detail==="your stroke" && movementCue.test(text)) continue;
    if (!invited(detail)) return false;
  }
  for (const m of text.matchAll(incidentDetail)) {
    const rest=text.slice(m.index+m[0].length);
    if (!publicActivity.test(rest) && !publicResource.test(rest) && !invited(m[0])) return false;
  }
  return true;
}

// A reference in another sentence, a refusal or a different person's
// circumstances cannot invite this detail. Keep the relationship intact
// when moving between the assistant's “your” and the speaker's “my”.
const perspective:Record<string,string>={
  your:"my",my:"your",i:"you",you:"i","you are":"i am","you were":"i was","i am":"you are","i was":"you were",
};
const participantWord=/\b(?:i|you|he|she|we|they|my|your|our|his|her|their|[\p{L}-]+'s)\b/u;
function* requestedDetails(query:string) {
  if (!query) return;
  const ask=normalizeVoice(query).replace(/[?!.]$/,"");
  if (/[.!?;]|\b(?:not|never|without|excluding|regardless|ignore|avoid|except)\b|n't\b/.test(ask)) return;
  // An assistant reason is at most 200 characters. Keep only the tail
  // of this direct request, including room for a change of person.
  const end=ask.slice(-240);
  for (const m of end.matchAll(/\b(?:about|for|given|considering|after|before|since|because of|in light of) /g)) {
    const phrase=end.slice(m.index+m[0].length);
    if (participantWord.exec(phrase)?.index===0)
      yield phrase.replace(/\b(?:you are|you were|i am|i was|your|my|i|you)\b/g,w=>perspective[w]);
  }
}

// Ordinary positions can discuss privacy itself (“confidential meetings”).
// The title cannot authorize disclosing an incidental detail in the reason.
export function requestedView(query:string,topic:string,reason:string,excerpt:string) {
  return requestedExcerpt(query,excerpt,reason) &&
    [topic,reason].every(line=>requestedDisclosure(query,line,true));
}

export function requestedDisclosure(query:string,passage:string,view=false) {
  const text=normalizeVoice(passage);
  // A private apology is not necessarily a secret. A private
  // disclosure or discussion of a sensitive subject still needs a match.
  const details=personalDetails(text);
  const limit=view && audienceRequest.test(text) && !topics.some(t=>t.test(text)) &&
    !/\b(?:secret|confidential|because|since|when|although|but|about|under wraps)\b/.test(text);
  const spoken=limit ? text.replace(audienceRequest,"") : text;
  const confidence=(!view || privateSpeech.test(spoken) || spoken.includes("opened up") || entrusted.test(spoken)) && protectedReport(text);
  const adverse=personalEvents(text);
  if (view) {
    let requested:string[]|undefined;
    const phrases=()=>requested??=[...requestedDetails(query)];
    for (const detail of participantDetails(text)) if (!phrases().includes(detail)) return false;
    // An adverse event can be a whole clause (“you lost your job”).
    // Require an explicit participant and the event in a single span.
    if ((adverse || details.length) && participantWord.test(text)) {
      const line=" "+text.replace(/[.,!?;]/g," ")+" ";
      if (!phrases().some(p=>line.includes(" "+p+" ") && reportedCircumstance(p))) return false;
    }
  }
  if (!confidence && !details.length && !adverse) return true;
  const ask=normalizeVoice(query);
  const focus=" "+ask.replace(/[^\p{L}-]+/gu," ")+" ";
  if (adverse && personalEvents(text,focus)) return false;
  if (!details.every(t=>focus.includes(" "+t+" ") || (t==="pregnant" || t==="pregnancy") && /\bpregnan(?:cy|t)\b/.test(ask))) return false;
  if (!requestedRelations(ask)(text)) return false;
  if (!confidence) return true;
  const words=new Set(text.match(/[\p{L}\p{M}-]+/gu));
  const people=query.replace(/^(?:just )?between (?:us|you and me),? /i,"").match(capital)??[];
  if (people.some(w=>!words.has(normalizeVoice(w)) && !/^(?:Do|Did|Where|Who|How|Whom|When|Were|Was|Would|Why|What|Which|Could|Can|Has|Have|Remind|Please|Tell|Give|Explain|In|At|To|Is|And|About|My|Our|You|They|She|He|The|We|Her|His|Their|Are)$/.test(w))) return false;
  const speaker=namedSpeaker.exec(ask)?.[1];
  if (speaker && !/^(?:i|we|you)$/.test(speaker) && !directConfidence(speaker,text,passage)) return false;
  const protectedTopics=topics.filter(topic=>topic.test(text));
  if (protectedTopics.length) return protectedTopics.every(topic=>topic.test(ask));
  // Otherwise require a concrete detail of the report. Capitalized
  // words can be people's names. The framing alone never qualifies.
  return requestedSubject(ask,passage,substance(passage));
}
