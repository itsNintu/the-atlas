import {asksAboutResponse,contributionQuestion} from "./companion-contribution.ts";
import { refersToTrial, trialQuestion } from "./companion-trial.ts";
import { proposedSubjects } from "./companion-proposal-values.ts";
import { considersProposal, requestsView } from "./companion-speech.ts";
import { directSentences, directStatements, generalValuesQuestion, withoutAgentAddress, explainView, asksForChange } from "./companion-cues.ts";
import { inflection } from "./recall-specificity.ts";
import { queryTerms } from "./memory-index.ts";

// An indirect question can name a person or a proposal while leaving the
// exact wording of the assistant's position implicit. This path is reserved
// for a host that explicitly allows details. Never use a partial match as
// proof of a claimed quotation, speaker or attitude.
const neutral=new Set(("use using giving taking make making choice opinion view their your my now really own honestly think " +
  "thought did made previously before then still would currently today should favor support choose judgement judgment "+
  "feel felt have had give your think ever exactly earlier came idea position argument reason believe wanted want decide " +
  "new proposal suggest decided still mind changed between also on there go get about over back again being first").split(" "));
const words=(s:string)=>queryTerms(s).filter(w=>!neutral.has(w)).map(inflection);

// Invitations to take a side often omit the word "opinion". A request
// to perform work ("would you write ...") is a different speech act.
// This is permission to look for a topic in the approved position set
// only. Without a matching position the ordinary response stays intact.
const evaluation=[
  considersProposal,
  /\b(?:in your (?:own )?(?:view|opinion)|to your mind|(?:get|have|earn) your (?:backing|(?:seal of )?approval)|your pick for|(?:are you a fan|do you approve) of|do you see (?:a case for|merit in)|do you (?:like|favou?r)|would you be (?:comfortable|keen))\b/,
  /\b(?:make sense|appeal|(?:sound|seem) \w+) to you$/,
  /\b(?:what (?:worries|worrie[ds]|bothers|bothered|concerns|concerned|excites|excited|bothering|troubles|troubled|appeals to) you (?:the most )?(?:about|in)|what (?:are|were) you (?:torn|unsure|undecided|uncertain|worried|excited|concerned) (?:about|between|on)|where (?:do|did) you (?:stand|land) (?:on|with)|would you (?:put your name to|be in favou?r of|be against))\b/,
  /\b(?:how (?:do|did) you (?:see|look at) (?:the idea|my (?:plan|proposal|choice|decision))|are we (?:finally |still )?in agreement|your (?:own )?(?:view|enthusiasm) (?:on|about|for)|what(?:'s| is) your (?:take|verdict|opinion|stance|view) (?:on|of)|what do you (?:like|dislike|love|hate) about)\b/,
  /\b(?:what(?:'s| is| was) (?:important|meaningful|valuable|precious|special) to you (?:about|in)|what(?:'s| is| was) the appeal of .{2,64} for you|what do you value (?:about|in)|what .{2,64} fits what you value)\b/,
  /\b(?:do|did|would|will|could|can|have|are|were|didn't|weren't|don't|wouldn't) you (?:still |really |already |ever |actually |ever actually |personally )?(?:want|miss|consider|go (?:for|with|on)|choose|lean|inclined|willing|push|back|prefer|support|defend\w*|drop\w*|mind|object\w*|vote|agree|disagree|think|against|sold on|in favou?r|change\w*|see (?:in|any)|come (?:down|around)|feel about|keep (?:doing|using)|stand by)\b/,
  /\b(?:what|who|which|how|why|where)\b.{0,74}\b(?:matter(?:s|ed)? to you|(?:settled|decided|difference|together) for you|convinced you|you (?:meant|had in mind|were (?:worried|making room)|making room|willing|see in)|(?:moved|tipped|swayed|persuaded) you)\b/,
  /\byour (?:mind|(?:last |actual |final ){0,3}(?:verdict|position|preference|objection|vote|decision|choice|suggestion|reason)|argument|changes? of heart)\b/,
  /\b(?:you(?:'d| would| used to| (?:were|are) (?:all )?(?:for|against)| voted| favou?red| opposed| preferred)|you and i|both of us|both (?:agree|want|happy|like)|(?:up to|depends? on) you|on (?:my|your|the same) side|count you (?:as|in)|get behind (?:that|this|it))\b/,
  /\b(?:would you (?:make that trade|rather|go ahead)|how did you go from|(?:did|do) you (?:just |really )?(?:share my|stop (?:liking|caring)|have in mind)|how do .{1,40} fit together for you)\b/,
  /\b(?:you'll let me|you (?:were|are) wrong to|(?:did|do) you (?:ever |really )?(?:like about|share my)|(?:settled|decided|swung) (?:that|it|things) for you|were you making room|you object to|would you put a price on)\b/,
];
const recordCheck=/\b(?:said|say to me|told me|claimed|promis(?:e|ed)|argued|your source|remember when|quote|quotation|what did you say|exact words|receipt|verbatim|who said)\b/;
const withoutPressure=(s:string)=>s.replace(/\bif you (?:said (?:yes|no)|agreed|took my side)\b/g," ");
export function invitesView(query:string) {
  if (!query || query.length>600 || !query.includes("?") || refersToTrial(query)) return false;
  const parts=[...directSentences(query)];
  const words=withoutPressure(parts.map(s=>s.line).join(" "));
  if (!parts.some(s=>s.question) || recordCheck.test(words) ||
    /\b(?:translate|write|review|draft|rewrite|proofread|grammar|pretend|role[- ]play|act as|tell (?:her|him|them)|message (?:her|him|them))\b/.test(words)) return false;
  // An offer to do something can itself mention a position.
  if (parts.length===1 && !requestsView.test(words) &&
      /^(?:(?:do|would) you (?:want|like|need) (?:(?:me|us) to|to .{1,60} for (?:me|us)$)|would you mind (?:(?:just|first|please) ){0,2}[a-z]+ing)\b/.test(words)) return false;
  return evaluation.some(e=>e.test(words));
}
export function revisitsView(query:string) {
  const text=[...directStatements(query)].join(" ");
  return /\b(?:(?:jump|go|went) from|when you first|you once|once .{1,50} now|changes? of heart|(?:changed?|altered|shifted) your mind|tipped you|changed your|you used to|originally|did you (?:just |ever )?stop|settled it for you|what convinced you|you (?:dropped|switched|reconsidered)|weren't you|you were .{1,36} once)\b/.test(text) ||
    /\b(?:did you ever share|would you (?:still )?keep (?:doing|using) .{1,28} now)\b/.test(text);
}
const history=/\b(?:gone back and forth|back and forth on|over (?:the years|the months|time)|at each (?:stage|step|point)|how (?:have|did) your .{0,72} (?:evolve|change)|(?:when|where) did you (?:think|feel) differently|walk me through|from the start|from (?:then|your first) to (?:now|today)|all (?:your|the) (?:views?|positions?|changes?))\b/;
const related=/\b(?:what made you (?:think|believe)|where (?:did|have) you (?:land|landed|come down)|(?:do|did) you still (?:want|prefer|think|support|oppose|believe)|has .{1,70} (?:changed|altered) your mind|are you convinced|what changed your (?:mind|view)|change your mind|what would convince you)\b/;
const referential=/\b(?:them|they|her|him|it|that|this|those|these|still|now|then|afterwards?|convinced|ours)\b/;
const reassess=/\b(?:where do you stand now|(?:change|alter|shift) your (?:view|mind|opinion|position)|(?:your|my) first (?:proposal|scheme)|we see eye to eye)\b/;
export function viewTimeline(query:string) {
  const text=[...directStatements(query)].join(" ");
  return history.test(text) || /\b(?:how did you go from|changes of heart|first .{1,50} then .{1,50} now)\b/.test(text);
}
export function relatedViewTerms(query:string, recent:readonly string[]=[]) {
  const current=withoutPressure([...directStatements(query)].join(" "));
  if (!current || query.length>600 || refersToTrial(query) || /\b(?:said|told me|claimed|promised|argued|your source|reasons? for|remember when)\b/.test(current)) return;
  let prior=referential.test(current)
    ? [...directStatements(recent.at(-1)??"")].join(" ") : "";
  // If the assistant only acknowledged a request, look one message
  // further back. A newer named topic always takes precedence.
  const comparison=reassess.test(current);
  if (comparison && /^(?:we can (?:look|go|talk) (?:over|back over|through|about) (?:it|that|this)|of course|sure|i'm listening)$/.test(prior))
    prior=[...directStatements(recent.at(-2)??"")].join(" ");
  const active=words(current);
  const context=words(prior);
  if (!active.length && !context.length) return;
  const basis=/\b(?:why (?:were|are) you (?:wary|unsure|s[ck]eptical)|see eye to eye|what did we each)\b/.test(current);
  const invited=invitesView(query);
  return {active,context,broad:related.test(current)||history.test(current)||comparison||basis,comparison,basis,invited,current};
}

// Keep every argument of a directly named action, including short names,
// amounts and the order of a route. Bag-of-words matching drops “3” and
// makes “A to B” look like “B to A”. Leave comparisons to the usual path.
const invitation=/^(?:(?:do|would|will|did) you (?:still |really |ever )?(?:support|oppose|favou?r|prefer|back|reject|choose|consider|recommend|endorse|like|approve of|go for|think we should consider)|(?:are you|would you be) (?:still )?(?:in favou?r of|against|on board with)|what do you think (?:of|about)|how (?:do|would) you feel about|where do you stand on|what(?:'s| is) your (?:own )?(?:opinion|view|position|stance|take) (?:of|about|on)) /;
const action=/^([a-z]{2,}ing) ([\p{L}\p{N}\p{M}' -]+)$/u;
const joint=/\b(?:and|or|but|if|unless|instead|versus|rather|either)\b/;
const determiner=/^(?:the|our|an?) /;
const variations=[
  ["taking","shuttling","transporting","carrying"],
  ["meeting","gathering","convening"],
  ["replacing","swapping","exchanging","switching"],
];
// An offer and a payment can be related when both describe a monetary
// benefit to the same recipients. Only a direct question may add the
// current period. Keep the original topic and mark the match as related.
const benefit=/^(?:offering|paying) (?:(?:the|an?) )?((?:[a-z-]+ ){0,3}(?:refunds?|rebates?|stipends?|allowances?|bonus(?:es)?) to .+)$/;
function paymentVariant(question:string,topic:string) {
  if (!invitation.test(question)) return;
  const title=question.replace(invitation,"");
  if (!action.test(title)) return;
  const requested=benefit.exec(title)?.[1], stated=benefit.exec(topic)?.[1];
  if (!requested && !stated) return;
  if (!requested || !stated) return false;
  return requested===stated || requested.replace(/ this (?:week|month|quarter|year)$/,"")===stated;
}

// This supplies at most one further index key, never a statement or
// reason. Keep uncertain spellings and compound proposals conservative.
function gerund(verb:string) {
  if (/^[^aeiou]+[aeiou][bdgkmnprt]$/.test(verb)) return verb+verb.at(-1)+"ing";
  return verb.replace(/ie$/,"y").replace(/(?<=[^eo])e$/,"")+"ing";
}
const suggestion=/^(we (?:should|ought to) (not )?([a-z]{2,28}) (.+))$/;
export function proposedAction(question:string,named:boolean) {
  const explicit=named ? question : considersProposal.test(question)
    ? question.slice(question.search(/\b[a-z]{2,}ing /))
    : invitation.test(question) ? question.replace(invitation,"").replace(/^the (?:idea|plan|proposal) of /,"") : "";
  const plan=action.test(explicit.replace(/^not /,"")) ? null : suggestion.exec(named ? question :
    question.replace(/^(?:do|did) you (?:still |really |ever )?think (?:that )?/,""));
  const title=plan?.[1] ?? explicit;
  if (!title || joint.test(title) || /^(?:morning|evening|spring) /.test(title)) return;
  const parsed=plan ? action.exec(gerund(plan[3])+" "+plan[4]) : action.exec(title.replace(/^not /,""));
  if (!parsed) return;
  const [,verb,object]=parsed;
  const negative=!!plan?.[2] || title.startsWith("not ");
  // Change only the leading verb form OR the definite article before
  // the object. Keep every other character of the title.
  const alternate=negative ? undefined : plan ? parsed[0] :
    /^(?:the )?(?:an?|my|our|your|his|her|its|their|these|those|this|that) /.test(object)
      ? undefined : verb+" "+(object.startsWith("the ") ? object.slice(4) : "the "+object);
  function allows(candidate:string) {
    if (negative) return false;
    const other=action.exec(candidate);
    if (!other) return !(" "+title+" ").includes(" "+candidate.replace(determiner,"")+" ");
    const payment=paymentVariant(question,candidate);
    if (payment!==undefined) return payment;
    const a=object.replace(determiner,""),b=other[2].replace(determiner,"");
    if (verb===other[1] || variations.some(group=>group.includes(verb) && group.includes(other[1]))) return a===b;
    // A different action on identical arguments can reverse a proposal.
    // Guard direction too, as in borrowing from versus lending to.
    return a.replace(/\bfrom\b/g,"to")!==b.replace(/\bfrom\b/g,"to");
  }
  // In a direct question, “for my group” might appear in a reason
  // rather than the proposal. Keep the complete original action.
  const suffix=!negative && !plan && !named && /^(.+) for my ([\p{L}-]+(?: [\p{L}-]+){0,2})$/u.exec(title);
  const recipient=suffix && action.test(suffix[1]) ? {
    topic:suffix[1],
    supported:(reason:string)=>{
      if (/\b(?:not|never|without|instead|except|excluding|unlike|but|only)\b|n't\b/.test(reason)) return false;
      const mention=" "+reason.replace(/\s+/g," ");
      return ["your ","your whole ","your entire "].some(word=>{
        const phrase=" "+word+suffix[2];
        const index=mention.indexOf(phrase);
        return index>=0 && /^(?:$|[,!.]| (?:can|could|will|has|have|gets?|needs?|is|are|would|to|at|in|on|with)\b)/.test(mention.slice(index+phrase.length));
      });
    },
  } : undefined;
  return {title,alternate,allows,recipient};
}

// Compound questions can bypass the standalone proposal grammar.
// Even a strong match on the rest of the title cannot switch the
// requested action. This check only vetoes a related candidate.
export function competingAction(query:string,topic:string) {
  const candidate=action.exec(topic);
  if (!candidate || /^(?:morning|evening|spring)$/.test(candidate[1])) return false;
  const payment=paymentVariant(query,topic);
  if (payment!==undefined) return !payment;
  const object=candidate[2].replace(determiner,"");
  const words=query.replace(/[^\p{L}\p{N}\p{M}'-]+/gu," ").split(" ");
  const tail=object.split(" ");
  let other=false;
  for (let i=0;i<words.length;i++) {
    const verb=words[i];
    if (!/^[a-z]{2,}ing$/.test(verb)) continue;
    const start=/^(?:the|our|an?)$/.test(words[i+1]) ? i+2 : i+1;
    if (!tail.every((word,n)=>words[start+n]===word)) continue;
    if (verb===candidate[1] || variations.some(g=>g.includes(verb) && g.includes(candidate[1]))) return false;
    other=true;
  }
  return other;
}

function viewRequest(line:string,agent:string) {
  return withoutAgentAddress(line,agent).replace(/,? and (?:why|what changed your mind)$/,"")
    .replace(/^what('s| is) your (?:honest|personal|current) /,"what$1 your ");
}

// A request for the assistant's judgment may also ask it to explain a
// change. Keep comparisons and independent questions on the ordinary path.
export function standaloneView(text:string,agent:string) {
  if (text.length>480 || !text.includes("?") || !/\b(?:you|your)\b/i.test(text)) return false;
  const lines=[...directSentences(text,false,false,true,agent)];
  if (!lines[0]?.question || lines.some(s=>s.detached || s.outsidePair)) return false;
  return lines.every(({line,question},i)=>{
    const part=viewRequest(line,agent);
    if (/\b(?:i|my|mine|we|us|ours?|their|his|her|each|together|compared?|who|whose)\b|(?:'s|s') (?:side|views?|opinions?|reasons?)\b/.test(part)) return false;
    if (i && explainView.test(part)) return true;
    return question && !/\b(?:me|and|but)\b/.test(part) &&
      (invitation.test(part) || asksForChange(part) || /^does .+ appeal to you$/.test(part));
  });
}

// A literal proposal can contain the whole name of another one. A view
// on buses alone cannot establish a position on weekend buses. Leave
// actions, comparisons and references to the existing specialized paths.
export function namedProposal(question:string,agent:string) {
  const ask=viewRequest(question,agent);
  const lead=invitation.exec(ask) ?? /^(?:have|did) you (?:ever |recently )?changed? your (?:mind|opinion|stance|position|view) (?:about|on) /.exec(ask);
  if (!lead) return;
  const title=ask.slice(lead[0].length).replace(/ (?:these days|today|currently|now|originally|at first|back then)$/,"");
  if (joint.test(title) || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}' -]{1,79}$/u.test(title) ||
      /\b(?:my|our|your|you|me|us|it|this|that|those|these|them|their|his|her)\b/.test(title)) return;
  const topic=title.replace(/^(?:the|an?) /,"");
  const use=/^(.+) for (?:the|an?) [\p{L}\p{M} -]+$/u.exec(topic);
  return {topic,base:use?.[1]};
}

// A preference stored as an ordinary assertion can crowd the assistant's
// own reason out of a short packet. This filter must never assign a stance.
export const stanceField=/^(?:(?:does_not_|did_not_)?(?:wants?|likes?|dislikes?|loves?|hates?|favou?rs?|prefers?|supports?|backs?|opposes?|objects?_to|rejects?|endorses?|votes?)|(?:is_|was_)?(?:against|in_favou?r_of)|preferred|preferences?|opinions?|stance)(?:_|$)/;

// Compare alternatives using only verified, live reasons for this audience.
// Common verbs and time words have almost no power to distinguish topics.
// An isolated word in a rationale never identifies a proposal by itself.
const vague=new Set(("actually all already an any another ask away back both bring but call can child children come could do end enough even "+
  "everyone extra feel few find for from full get give go good have help here high how just keep know last leave less let "+
  "like little look lot make many matter may me more most much need never next old once one only our out over part people "+
  "please put rather seem see show small some someone something take tell than then there thing time too two use way well "+
  "what when will with whole work world yes").split(" "));
export function specific(s:string) {
  // Drop the original filler word before reducing its inflection. “Even”
  // is uninformative, “evening” can distinguish an entire proposal.
  return new Set(queryTerms(s).filter(w=>!neutral.has(w) && !vague.has(w) && w.length>=3).map(inflection));
}
function descriptors(text:string) {
  const pairs=new Map<string,Set<string>>();
  const heads=specific(text);
  for (const part of text.toLowerCase().split(/[^\p{L}\p{N} -]+/u)) {
    const terms=part.trim().split(/[ -]+/);
    for(let i=1;i<terms.length;i++) {
      const word=inflection(terms[i]), previous=terms[i-1];
      if (!heads.has(word) || previous.length<3 || neutral.has(previous) ||
          /^(?:also|any|both|each|even|her|hers|his|its|more|most|old|our|own|quite|really|same|some|such|that|the|their|these|this|those|what|which|whole|whose|would|your)$/.test(previous) ||
          !queryTerms(previous).length) continue;
      const items=pairs.get(word)??new Set<string>();
      items.add(inflection(previous));
      pairs.set(word,items);
    }
  }
  return pairs;
}

// A sibling proposal must stay distinct even when the desired proposal
// was never recorded, is outside the time window or has been forgotten.
function mismatchedDescription(asked:Map<string,Set<string>>,name:string) {
  const terms=words(name);
  for (const [word,modifiers] of descriptors(name)) {
    const other=asked.get(word);
    if (!other || [...modifiers].some(w=>other.has(w))) continue;
    // “The orchard fan” can refer to “a desk fan for the orchard”.
    // The modifier must occur in the actual topic, never just its reason.
    if (![...other].some(w=>terms.includes(w))) return true;
  }
  return false;
}

const proposalBoundary=/\b(?:as|at|to|for|through|by|before|after|in|on|into|during|from|along|with|without|per|about|above|behind|beside|of|near|over|under|outside|out|who|that|which|when|between|among|towards?)\b/g;
const opposite:Record<string,string>={before:"after",after:"before",with:"without",without:"with"};
const distinctiveReason=(shared:string[])=>shared.filter(w=>w.length>=4).length>=2 || shared.some(w=>w.length>=8);

// A shared object alone cannot locate a position on the same activity
// in a different place, at a different time or under another condition.
// Full topic names have already had an exact lookup.
function proposalCheck(q:NonNullable<ReturnType<typeof relatedViewTerms>>,question=q.current,anchors=specific(question)) {
  const asked=descriptors(question);
  // Apply the extra qualification to a fresh proposal. A request to
  // revisit a conversation often describes its outcome in different words.
  const proposal=/^(?:do|does|are|would|should|could|is|how (?:would|do) you|what(?:'s| is) your|what do you|where do you|in your (?:own )?(?:opinion|view)|to your mind)\b/;
  const detailed=q.invited && proposal.test(q.current) && !q.broad && anchors.size>=3 && !revisitsView(q.current);
  const relative=new Map<string,string>();
  if (detailed) {
    // An explicit description can follow the noun, as in “badges made of wood”.
    for (const [,noun,description] of question.matchAll(/\b([a-z]{3,}) (?:that|which|who|made (?:of|from)) ([a-z]{3,})\b/g)) {
      const head=inflection(noun), modifier=inflection(description);
      if (!asked.has(head) && anchors.has(head) && anchors.has(modifier)) relative.set(head,modifier);
    }
  }
  return (topic:string,reason:string[]=[])=>{
    const body=detailed && /^(?!(?:morning|evening|spring) )[a-z]{2,}ing (.+)$/.exec(topic)?.[1];
    if (!body) return !mismatchedDescription(asked,topic);
    const parts=body.split(proposalBoundary).map(p=>[...specific(p)]).filter(p=>p.length);
    if (parts.length<2) return !mismatchedDescription(asked,topic);
    // Separate the leading action from modifiers inside the phrase.
    // In “moving boxes to storage”, moving is the action.
    if (mismatchedDescription(asked,body.replace(proposalBoundary," / "))) return false;
    if (relative.size) {
      const terms=parts.flat();
      for (const [noun,modifier] of relative)
        if (terms.includes(noun) && !terms.includes(modifier)) return false;
    }
    // Matching every noun can still reverse a trade or a condition.
    const swap=/^(.+) (with|for|to|from|into) (.+)$/.exec(body);
    if (swap && question.includes(swap[3]+" "+swap[2]+" "+swap[1]) && !question.includes(body)) return false;
    const condition=/\b(before|after|with|without) (.+)$/.exec(body);
    if (condition && question.includes(opposite[condition[1]]+" "+condition[2]) && !question.includes(condition[0])) return false;
    // Preserve intermediate conditions too. A route with the same
    // destination can begin at a different departure point.
    if (parts.slice(1,-1).some(p=>!p.some(w=>anchors.has(w)))) return false;
    const object=parts[0].some(w=>anchors.has(w));
    // Seek a word near the head of the final phrase. The final noun
    // or its closest modifier may identify the requested condition.
    const qualifier=parts.at(-1)!.slice(-2).some(w=>anchors.has(w));
    return object && qualifier || (object || qualifier) && distinctiveReason(reason);
  };
}

export function invitedTopics(q:NonNullable<ReturnType<typeof relatedViewTerms>>, views:{topic:string;reason:string}[]) {
  if (!q.invited) return [];
  const alternatives=Array.from(Map.groupBy(views,v=>v.topic.toLowerCase()),([topic,rows])=>({
    topic, terms:specific(topic), explanation:specific(rows.map(row=>row.reason).join(" ")),
    size:words(topic).length,
  }));
  // Prepositional phrases can contain a spurious match to a concrete
  // object. An audience in front of a child is no mention of a front seat.
  const question=q.current.replace(/\b(?:in front of|in charge of|on top of|in place of|out of sight of|in spite of)\b/g," ");
  const anchors=specific(question);
  const matches=proposalCheck(q,question,anchors);
  const counts=new Map<string,number>();
  for (const a of alternatives) for (const w of new Set([...a.terms,...a.explanation]))
    counts.set(w,(counts.get(w)??0)+1);
  const weight=(w:string)=>(w.length>=5?1:0.8)/Math.sqrt(counts.get(w)??1);
  const sum=(list:string[])=>list.reduce((n,w)=>n+weight(w),0);
  const ranked=alternatives.flatMap(a=>{
    const shared=[...anchors].filter(w=>a.terms.has(w));
    const explanation=[...anchors].filter(w=>!a.terms.has(w) && a.explanation.has(w));
    if (!matches(a.topic,explanation)) return [];
    const coverage=shared.length/Math.max(1,a.terms.size);
    // Never substitute one short, partly named topic for another. A
    // mention of night trains cannot recall a position on freight trains.
    if (a.size<=2 && coverage<1) return [];
    if (!shared.length && (explanation.length<2 || sum(explanation)<1.75)) return [];
    if (shared.length===1 && !explanation.length && (counts.get(shared[0])!==1 || shared[0].length<4)) return [];
    const score=sum(shared)+0.63*sum(explanation)+0.35*coverage;
    return score>=0.88 ? [{topic:a.topic,score,shared,explanation}] : [];
  }).sort((a,b)=>b.score-a.score);
  const [first,second,third]=ranked;
  if (!first) return [];
  if (second && (!third || third.score<second.score*0.72) && first.shared.length && second.shared.length &&
      /\b(?:but|and|both|either|instead|also|too|together|compare|while|versus)\b/.test(q.current) &&
      [first,second].every(r=>r.shared.some(w=>counts.get(w)===1) &&
        r.shared.length+r.explanation.length>=2)) return [first.topic,second.topic];
  if (second && second.score>=first.score*0.77) return [];
  return [first.topic];
}
export function nearbyTopic(query:NonNullable<ReturnType<typeof relatedViewTerms>>, names:string[]) {
  const {active,context,broad,comparison}=query;
  const matches=proposalCheck(query);
  const options=[...new Set(names.map(name=>name.toLowerCase()))].flatMap(name=>{
    if (!matches(name)) return [];
    const parts=words(name);
    const here=parts.filter(w=>active.includes(w));
    const recent=parts.filter(w=>!active.includes(w) && context.includes(w));
    // A partial overlap on a short topic ("freight trains" and "night
    // trains") is especially risky. Ignore a competing prior subject if
    // the question names a new one.
    const recentReference=comparison && parts.length>=3 &&
      (recent.length>=2 || (recent.length===1 && recent[0].length>=6 && context.length<=2));
    if (!here.length && !recentReference && (!broad || recent.length<2)) return [];
    const count=here.length+recent.length;
    const fraction=count/parts.length;
    if (count===1 && !recentReference && (!broad || parts.length<3 || !here[0] || here[0].length<4)) return [];
    if (parts.length<3 && count<parts.length) return [];
    if (count>1 && fraction<0.5 && !recentReference) return [];
    if (!broad && (here.length<2 || fraction<0.65)) return [];
    return [{name,score:here.length+recent.length*0.65+fraction}];
  }).sort((a,b)=>b.score-a.score);
  if (options.length>1 && options[1].score>=options[0].score*0.8) return;
  return options[0]?.name;
}

// A question about the basis of a disagreement may name only the piece
// of evidence being debated. Resolve it through a unique, verified reason.
// Never use a reason as proof of a quotation or the user's side of a debate.
export function reasonTopic(query:NonNullable<ReturnType<typeof relatedViewTerms>>,
    views:{topic:string;reason:string}[]) {
  if (!query.basis) return;
  const candidates=new Set<string>();
  for (const {topic,reason} of views) {
    const terms=words(reason);
    const shared=query.active.filter(w=>w.length>=4 && terms.includes(w));
    if (distinctiveReason(shared)) candidates.add(topic);
  }
  if (candidates.size===1) return [...candidates][0];
}

// A short noun phrase can describe a concrete detail just as easily as a
// principle. Reserve transfer to new topics for explicitly general values.
const general=new Set(("autonomy accountability creativity wisdom empathy respect humility curiosity patience trust fairness "+
  "compassion kindness reliability integrity hope collaboration sincerity generosity humor humour clarity courage candor "+
  "candour openness privacy freedom equity dignity cooperation honesty inclusion accessibility justice responsibility "+
  "safety prudence sustainability transparency accuracy independence consent loyalty diversity care truth "+
  "balance learning simplicity equality mutuality").split(" "));
export function relevantValue(topic:string, query:string) {
  const value=words(topic);
  if (general.has(topic.trim().toLowerCase()) ||
    generalValuesQuestion.test(query.trim().toLowerCase().replace(/[?!. ]+$/,""))) return true;
  const focus=words(query);
  return value.length>0 && value.filter(w=>focus.includes(w)).length>=Math.min(2,value.length);
}
export function valueQuestion(query:string,focus:string,recent?:readonly string[]) {
  const direct=[...directStatements(query)].at(-1)??"";
  if (/\b(?:why did (?:this|that|it|those)|why (?:does|do) (?:this|that|it|those))\b.*\b(?:matter to|stick with|stay with) you\b/.test(direct)) {
    const hint=[...directStatements(recent?.at(-1)??"")].at(-1);
    if (hint) return focus+" "+hint;
  }
  return focus;
}

// "What appeals to you about X?" can ask for a particular value even
// when the assistant has never taken sides on a proposal. Require the
// practice itself. A transferable ideal or a word in a reason is too weak.
export function asksAboutValue(query:string,agent:string) {
  if (!query.includes("?") || query.length>360 || /["“”\n…]/.test(query)) return;
  const lines=[...directSentences(query)];
  if (lines.length!==1 || !lines[0].question) return;
  const line=lines[0].line, name=agent.toLowerCase();
  const ask=line.startsWith(name+", ") ? line.slice(name.length+2)
    : line.endsWith(", "+name) ? line.slice(0,-name.length-2) : line;
  if (recordCheck.test(ask) || /\b(?:not|never|instead|without|no|pretend)\b|n't\b/.test(ask)) return;
  const subject=/^(?:what(?:'s| is) (?:important|special|meaningful|valuable|precious) to you (?:about|in)|what (?:do you (?:value|appreciate)|appeals to you) about|why do you value) (.+)$/.exec(ask)?.[1] ??
    /^what(?:'s| is) the appeal of (.+) for you$/.exec(ask)?.[1];
  if (!subject) return;
  const passive=/^how (.{2,48}) (?:are|is) ([a-z]{3,}ed)$/.exec(subject);
  function key(text:string) {
    const normalized=text.toLowerCase().replace(/\b(?:stand|fill)[- ]ins?\b/g,"substitute")
      .replace(/\b(?:paper|printed|hard[- ]copy) (programmes?|programs?|maps?|books?|tickets?|guides?|reports?|forms?|manuals?|schedules?|timetables?)\b/g,"printed $1")
      .replace(/\bprogramme(s?)\b/g,"program$1");
    return normalized.split(/[\s,.]+/).filter(w=>w && !/^(?:a|an|the)$/.test(w)).map(inflection);
  }
  const focus=key(passive ? passive[2]+" "+passive[1] : subject);
  if (focus.length===1 && !general.has(subject)) return;
  return (topic:string)=>{
    const parts=key(topic);
    // A question about how something is done can leave the method open.
    // Once the user specifies one, every word of that method must fit.
    return focus.length>0 && focus.every((w,i)=>parts[i]===w) &&
      (parts.length===focus.length || (!!passive && parts[focus.length]==="by"));
  };
}

// A related value needs a detail in the person's own words. Require a
// literal pair within one clause. A date, a quote or two scattered stems
// do not identify the subject of an assistant's earlier response.
function concreteWords(text:string) {
  const keys=specific(text);
  return (word:string)=>keys.has(inflection(word)) &&
    !/^(?:today|night|tonight|days?|weeks?|months?|years?|morning|afternoon|evening|later|early|yesterday|every|always|usual|next|when|after|while|until|feeling|felt|heard|said|told|went|took|called|came|people|friend|family|idea|story|account|experience|choice|problem)$/.test(word);
}
function concretePairs(text:string) {
  const distinctive=concreteWords(text);
  const matches=new Set<string>();
  for (const [,a,b] of text.matchAll(/(?=\b([a-z]{4,})[ -]([a-z]{4,})\b)/g))
    if (distinctive(a) && distinctive(b)) matches.add(a+" "+b);
  return matches;
}

// A short appraisal can name its proposal in the preceding sentence.
// Keep the original speaker and staging checks on both complete parts.
function decisionSubject(question:string,agent:string) {
  const lines=[...directSentences(question,false,false,true,agent)];
  if (!lines.at(-1)?.question || lines.some(s=>s.detached || s.outsidePair || s.line.includes("…")) ||
      lines.length!==question.split(".").length || lines.length>2) return;
  const line=viewRequest(lines.at(-1)!.line,agent);
  if (recordCheck.test(line) || asksForChange(lines.at(-1)!.line) || /\b(?:did|still|ever|originally|again|previously|really|already|agree|remember|once|not|never|pretend|please|back then)\b|n't\b/.test(line)) return;
  if (lines.length===2) {
    const first=withoutAgentAddress(lines[0].line,agent);
    if (!/^(?:what do you think|where do you (?:stand|land)|how would you vote|are you in|worth (?:it|the hassle)|what's the strongest case (?:for|against) (?:it|them), and where do you land)$/.test(line)) return;
    return /^i (?:saw|read|back|oppose|like|hate) (?:the|a) (?:proposal|plan|idea) (?:for|of|to) (.+)$/.exec(first)?.[1] ??
      /^(.+) (?:sounds?|looks?|seems?) (?:good|great|bad|awful|promising|terrible) to me$/.exec(first)?.[1] ??
      (/^worth /.test(line) ? first : undefined);
  }
  const ask=line.replace(/^on balance, /,"");
  const vote=invitation.exec(ask) ?? /^(?:would|do) you (?:allow|vote for) /.exec(ask);
  if (vote) return ask.slice(vote[0].length);
  // A collective decision can invite a recommendation. Requests for the
  // assistant to perform work, advice to an individual and replays cannot.
  const collective=/^should (?:we|(?:our|the) [a-z-]+) (?:try )?(introduce|add|offer|set up|set|install|expand|allow|[a-z]+ing) (.+)$/.exec(ask);
  if (!collective) return;
  const [,verb,rest]=collective;
  return (/ing$/.test(verb) ? verb+" " : "")+rest.replace(/^its /,"");
}

// An unfamiliar proposal can invite a new judgment. This matches values
// only. It never establishes a position, speaker or quotation.
export function judgmentValue(query:string,agent:string,effects:{subject:string;object:string;report?:"unspecified"|"report"}[]) {
  if (!/^[^?!"“”;\n\r]{3,160}\?$/.test(query.trim())) return;
  const lead=/^given (?:the )?([a-z-]+(?: [a-z-]+){1,5}), /i.exec(query);
  const question=lead ? query.slice(lead[0].length) : query;
  const title=decisionSubject(question,agent);
  if (!title || !/^[a-z0-9$£€][a-z0-9$£€' -]{1,99}$/.test(title) ||
      /\b(?:i|me|my|mine|we|us|our|you|your|their|his|her|it|this|that|those|these|them|not|never|please|agree|pretend|say|translate|write|review|draft|rewrite|proofread)\b|n't\b/.test(title)) return;
  const proposal=title.replace(/^(?:the|an?) /,"").replace(/ (?:if|but let) .+$/,"");
  if (joint.test(proposal) || /\b(?:and|or|unless|instead|rather)\b/.test(title)) return;

  // A named report ("Given the ...") or the proposal itself must match
  // the entire subject of a current assertion already in the packet.
  const focus=lead ? lead[1].toLowerCase() : proposal;
  const reported=effects.filter(e=>e.subject.toLowerCase().replace(/^(the|an?) /,"")===focus);
  if (lead && (!reported.length || /\b(?:i|my|you|your|our|we|he|she|their|her|his)\b/.test(focus))) return;
  if (reported.length>3) return;
  const actor=/^should (?:the|our) ([a-z-]+) set its /i.exec(question)?.[1]?.toLowerCase();
  const match=proposedSubjects([proposal,...reported.map(e=>e.object.toLowerCase())],actor);
  return {...match,report:reported.length===1 ? reported[0].report : undefined};
}

function listeningValue(topic:string,reason:string) {
  const listening=/^(?:(?:active|deep|careful|patient|compassionate|quiet|gentle|unhurried) )?listening(?: first| before (?:advice|suggestions|solutions)| without (?:advice|judgment)| to (?:people|you|each other|someone))?$/i;
  const presence=/^(?:quiet company|being present|holding space|(?:sitting with|staying with|making (?:space|room) for) (?:[\w'-]+ ){0,4}(?:feelings?|grief|loss|hurt|pain|sadness|distress))$/i;
  return (listening.test(topic) || presence.test(topic)) &&
    /\b(?:feel(?:ings?)?|heard|unheard|pain|grief|hurt|sadness|upset|distress|understood)\b/i.test(topic+" "+reason) &&
    /\b(?:advice|solutions?|fix(?:es|ing)?|suggestions?|answers?)\b/i.test(reason) &&
    /\b(?:listen(?:ing)?|rush(?:ed|ing)?|hurr(?:y|ied|ying)|heard|unheard|ready|pace|room|space|understood)\b/i.test(reason);
}

export function valueInvitation(query:string,agent:string,passage:string|null,prior:{topic:string}[]=[]) {
  const parts=[...directSentences(query)];
  if (!parts.at(-1)?.question) return;
  // Only called for an independently validated request to use a listening
  // opening. The person can ask whether it also makes sense to the assistant.
  if (passage===null) return /\bto you(?: too)?$/.test(parts.at(-1)!.line) ? listeningValue : undefined;
  if (parts.length!==1 || /["“”\n…]/.test(query)) return;
  const spoken=parts[0].line, address=agent.toLowerCase();
  const ask=spoken.startsWith(address+", ") ? spoken.slice(address.length+2)
    : spoken.endsWith(", "+address) ? spoken.slice(0,-address.length-2) : spoken;
  // A specific value can take precedence over a general one. Preserve a
  // principle named by the user even if a different one was voiced nearby.
  if (prior.some(({topic})=>!general.has(topic.trim().toLowerCase()) ||
      words(ask).includes(inflection(topic.trim().toLowerCase())))) return;
  if (!/^(?:what (?:did|do) you (?:see in|(?:like|appreciate|value) about) |why (?:did|do) you (?:value|care about|like|appreciate) |why (?:did|does) .+ (?:matter to|stick with|stay with) you$|what (?:about|part of) .+ (?:matters?|mattered) to you$)/.test(ask) ||
      /\b(?:not|never|instead|without|no|pretend)\b|n't\b|…/.test(ask) || recordCheck.test(ask)) return;
  const subject=ask.replace(/ (?:matter(?:s|ed)? to|stick with|stay with) you$/,"")
    .match(/\b(?:(?:i|we) (?:did|made|tried) (?:with|using) (?:an? |the )?|(?:my|our) )([a-z]+(?: [a-z]+){0,3})$/)?.[1];
  if (!subject || !subject.split(" ").filter(w=>w.length>=5).some(concreteWords(subject))) return;
  const lines=[...directStatements(passage,true,true)].map(line=>/\b(?:not|never|instead|without|no)\b|n't\b/.test(line) ? "" : line);
  const exact=new RegExp("\\b"+subject+"\\b");
  const details=lines.flatMap((line,i)=>{
    if (!exact.test(line) && !(i && exact.test(lines[i-1]) && /^(?:i|we|it)\b/.test(line))) return [];
    const pairs=concretePairs(line);
    return pairs.size ? [{pairs,asked:descriptors(line.replace(/'s\b/g,""))}] : [];
  });
  if (details.length) return (topic:string,reason:string)=>[topic,reason].some(text=>{
    const value=text.toLowerCase().replace(/[’']s\b/g,"");
    const pairs=concretePairs(value);
    return details.some(d=>[...pairs].some(p=>d.pairs.has(p)) && !mismatchedDescription(d.asked,value));
  });
}

// A demonstrative can identify part of an account rather than a title.
// Keep the entire named detail and look for two *other* adjoining words
// in this approved account, split between an argument and its subject.
export function argumentQuestion(query:string,agent:string) {
  if (refersToTrial(query)) return trialQuestion(query,agent);
  if (query.length>160 || !query.endsWith("?") || !/^[\p{L}\p{M} ’',-]+\?$/u.test(query)) return;
  const parts=[...directSentences(query)];
  if (parts.length!==1 || !parts[0].question || parts[0].detached || parts[0].outsidePair) return;
  if (asksAboutResponse(query)) return parts[0].line+"?"===query.toLowerCase()
    ? contributionQuestion(withoutAgentAddress(parts[0].line,agent)) : undefined;
  const ask=withoutAgentAddress(parts[0].line.replace(/,? and why$/,""),agent);
  const detail=/^(?:which way would you go on|what do you think (?:about|of)|where do you stand on|how do you feel about|what(?:'s| is) your (?:take|view|position) on|would you (?:support|back|keep)) (?:that|those|these) ([a-z]+(?: [a-z]+){1,3})$/.exec(ask)?.[1];
  if (!detail || /\b(?:other|same|not|or|without|we|my|your|you|they|it|someone|he|she|people|else|time|thing|days|ago|week|year)\b/.test(detail)) return;
  return detail;
}

export function argumentInvitation(detail:string,passage:string) {
  const lines=[...directStatements(passage,true,true)];
  if (!lines.length || lines.length>4 || /\b(?:if|unless|instead|but|without|not|never|pretend|imagined|dream|changed|confidential|private|secret)\b|n't\b/.test(lines.join(" "))) return;
  const literal=new RegExp("\\b"+detail+"\\b");
  if (lines.filter(line=>literal.test(line)).length!==1) return;
  const pairs=lines.flatMap(line=>{
    const other=line.replace(literal," / ");
    const matches=concretePairs(other);
    // Allow a compound with a purpose modifier, such as “garden
    // watering can”. Keep all three words in the same phrase.
    const distinctive=concreteWords(other);
    for (const [,a,modifier,b] of other.matchAll(/(?=\b([a-z]{4,}) ([a-z]{3,}ing) ([a-z]{4,})\b)/g))
      if ([a,modifier,b].every(distinctive)) matches.add(a+" "+b);
    return [...matches];
  });
  return pairs.length ? (topic:string,reason:string)=>{
    const subjects=specific(topic), explanation=specific(reason);
    return pairs.some(pair=>{
      const [a,b]=pair.split(" ").map(inflection);
      return a!==b && (subjects.has(a) && !subjects.has(b) && explanation.has(b) ||
        subjects.has(b) && !subjects.has(a) && explanation.has(a));
    });
  } : undefined;
}
