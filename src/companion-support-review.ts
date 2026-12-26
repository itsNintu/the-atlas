import {directStatements} from "./companion-cues.ts";
import {taskObject} from "./companion-support-concepts.ts";
import {workTitle} from "./companion-support-wording.ts";
import type {Condition,SupportRule,SupportStyle} from "./companion-support-scope.ts";

// The medium and the requested action travel together. A request about
// writing does not establish how to review a message, poem or drawing.
function creativeTopic(name:string) {
  if (name==="sketch" || name==="sketches") return "sketch";
  if (name==="writing") return "writing";
}

export function creativeStyle(style:SupportStyle|undefined) {
  return style==="visual_focus" || style==="one_passage";
}

// The general topic normalizer drops "our" and "the". Neither
// establishes that this is the owner's own creative work. Asking for
// an action before review also differs from a feedback preference.
export function personalReview(text:string) {
  return !/\bbefore (?:i|you) |\b(?:our|the) (?:sketch(?:es)?|writing)\b/.test(text);
}

export function creativeAction(action:string,topic:string) {
  const work=creativeTopic(topic);
  if (work==="sketch" &&
      /^(?:tell me|say|point out|show me) (?:where your (?:eye goes|eyes go) first|what (?:first (?:draws|catches) your eye|(?:draws|catches) your eye first))$/.test(action))
    return "visual_focus";
  if (work==="writing" &&
      /^(?:pick|choose|select) (?:just |only )?(?:one|a single) passage (?:for us )?to work on$/.test(action))
    return "one_passage";
}

// A two-sentence change must name this listener, the owner's writing
// and a recurring replacement. A one-off editing instruction is local.
export function changedReview(lines:string[]):SupportRule|undefined {
  if (lines.length!==2 || !/^let's change how you (?:give me (?:writing feedback|feedback on my writing)|review my writing)$/.test(lines[0])) return;
  const change=/^(?:instead of|rather than) (?:fixing|editing|correcting) every (?:sentence|line), (?:please )?(.+) (?:each time|every time|going forward|from now on)$/.exec(lines[1]);
  const style=change && creativeAction(change[1],"writing");
  if (style) return {trigger:"feedback",topic:"writing",style,revised:true};
}

const reviewOf=/^(?:i ask (?:you )?(?:to (?:review|critique|comment on)|for (?:your )?feedback (?:on|about))|you (?:review|critique|comment on|give me feedback (?:on|about))) (.+)$/;
export const praiseOpening=/^(?:start|begin|lead) with (?:praise|a compliment|something positive|something you like|what works(?: well)?|one (?:thing (?:i did well|that works|you like)|strength))$/;

// A genre followed by “begin with …” can introduce words to perform.
// Check the equivalent ordering verb only on a complete recurring order
// for praise. A second sentence must independently explain that order.
export function directReviewOrder(text:string,rule:SupportRule,explains:(line:string,style:SupportStyle)=>boolean) {
  if (rule.trigger!=="feedback" || rule.style!=="praise_first" || !rule.topic) return false;
  const [line,reason,more]=text.replace(/[.!]$/,"").split(/[.!] /);
  if (more!==undefined || reason && !explains(reason,rule.style)) return false;
  const opening=/^(?:when(?:ever)?|(?:each|every|any) time) ([\p{L} -]+), (?:please )?((?:begin|start) with .+)$/u.exec(line);
  if (!opening || !reviewOf.test(opening[1]) || !praiseOpening.test(opening[2])) return false;
  const order=line.replace(/, (please )?(?:begin|start) with /,", $1lead with ");
  const [spoken,why,extra]=directStatements(order+text.slice(line.length));
  return !extra && spoken===order && why===reason;
}

// The subject of a critique and its intended use can both matter. Keep
// the whole qualifier. “A poster for my club” is different from a poster
// for another club or a general question about my club.
const work=/^((?:opening|closing|first|last) (?:line|sentence)|headline|slogan|tagline|caption|title|poster|pitch|proposal|idea|plan)(s|es)?( for (?:an?|the|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,2}))?$/u;
const other=/\b(?:i|we|you|they|he|she|me|it|them|your|their|his|her|us|our|my|who|whose|when|if|only|except|unless|before|after|and|or|not|but|about|instead|with|from|by|for|to|that|at|in|on|of|the|an?|please|never|which|every|all|any|no|said|say|asked|asks|wrote|without)\b/;
function workName(text:string) {
  const match=work.exec(text);
  if (!match || match[4] && other.test(match[4])) return;
  const [,kind,ending,qualifier="",target]=match;
  const plural=kind==="pitch"?"es":"s";
  if (ending && ending!==plural) return;
  const pitch=kind==="idea" && argumentName(text);
  return {kind,qualifier,target,forms:pitch ? pitch.forms : [kind+qualifier,kind+plural+qualifier]};
}

function textWork(topic:string) {
  const item=workName(topic);
  if (item && !/^(?:idea|plan|poster)$/.test(item.kind)) return item;
}

// A claim of certainty is a different invitation from showing a plan.
// Keep the target when one was named, even in a withdrawal.
const certain="certain:";
function certainPlan(text:string,recurring=false) {
  const claim=/^(?:(?:i (?:think|believe)|i(?:'m| am) (?:certain|sure|convinced)) (?:that )?)?(a|my) (plan(?: for .+)?) (?:(?:can't|cannot) (?:possibly )?fail|is (?:foolproof|guaranteed to (?:work|succeed)))$/.exec(text);
  if (!claim || !recurring && claim[1]!=="my") return;
  const item=workName(claim[2]);
  if (item) return certain+item.forms[0];
}

// Sharing a first draft and asking for a critique can name the same work.
// Keep its stage and medium together, including spellings used in earlier
// withdrawal keys. No later version can establish a first draft.
const firstDrafts=new Map<string,{medium:string;forms:string[];broader:string[]}>();
for (const medium of ["poem","letter","speech"]) {
  const plural=medium+(medium==="speech"?"es":"s");
  const forms=["a ","my ","the ",""].map(article=>"first draft of "+article+medium)
    .concat(["","my ","the "].map(article=>"first drafts of "+article+plural));
  for (const name of forms) firstDrafts.set(name,{medium,forms,broader:[medium,"first draft","draft"]});
}

// Keep the subject in "photo of a garden" and the purpose in "speech
// for the reunion". Neither a speaker nor an attribution can stand in
// for a subject. A more specific withdrawal can still veto a broad rule.
function authoredWork(name:string) {
  const draft=firstDrafts.get(name);
  if (draft) return draft;
  const label=/^((?:opening|ending|closing|introduction|conclusion) of my )?((?:[\p{L}-]+ ){0,2})(recipe|poem|speech|letter|sketch|photo(?:graph)?)(s|es)?( (of|for) ((?:an?|the) )?([\p{L}-]+(?: [\p{L}-]+){0,2}))?$/u.exec(name);
  if (!label) return;
  const [,part="",prefix,kind,ending,suffix="",relation,article,subject]=label;
  const medium=kind==="photograph" ? "photo" : kind;
  const plural=/^(?:speech|sketch)$/.test(medium) ? "es" : "s";
  if (ending && ending!==plural || part && (prefix || !/^(?:speech|letter|poem)$/.test(medium)) ||
      prefix && (medium==="sketch" || other.test(prefix) ||
        /\b(?:borrowed|copied|favou?rite|sample|example|stolen|assigned|translated|quoted|received|provided)\b/.test(prefix)) ||
      subject && (part || other.test(subject) || name.split(" ").length>6 ||
        /\b(?:him|hers|theirs|someone|somebody|anyone|anybody|everyone|everybody|others|else)\b/.test(subject) ||
        relation==="of" && !(medium==="photo" || medium==="sketch" && article) ||
        medium==="recipe" && /\b(?:disaster|trouble|success|failure|problems?)$/.test(subject) ||
        relation==="for" && !(medium==="recipe" || medium==="speech" && article))) return;
  const noun=part+prefix+medium;
  const forms=[noun+suffix,noun+plural+suffix];
  if (medium==="photo") forms.push(noun+"graph"+suffix,noun+"graphs"+suffix);
  // Older workers could retain the owner's attribution in the label.
  if (noun===medium && !suffix && /^(?:recipe|poem|speech|letter)$/.test(medium))
    forms.push(noun+" i've written",noun+" i have written");
  const words=noun.split(" ");
  const broader=part ? [medium] : words.slice(1).map((_,i)=>words.slice(i+1).join(" "));
  if (suffix) broader.push(noun,...broader.map(base=>base+suffix));
  return {medium,forms,broader};
}

// A destination or subject can qualify the current invitation. Keep
// the complete label for withdrawals. Do not expand what a saved rule
// may claim from the owner's original message.
function currentWork(name:string) {
  const known=authoredWork(name);
  if (known) return known;
  const match=/^(poem|letter|sketch) (about|to|for) (.+)$/.exec(name);
  if (!match || match[2]==="to" && match[1]!=="letter" || !taskObject(match[3])) return;
  return {medium:match[1],forms:[name],broader:[match[1]]};
}

// A stated explanation and a proposed course of action invite different
// challenges. Preserve a named kind of idea, including a "new" qualifier.
// Only a proposal for an explicitly new undertaking has the alternate
// word order. A proposal for my existing undertaking keeps its target.
const undertaking=/^(?:business|project|product|app|story|club|group|event|service)$/;
function argumentName(name:string) {
  if (/^theor(?:y|ies)$/.test(name)) return {kind:"theory",forms:["theory","theories"],broader:[]};
  const specific=/^ideas? for a new ([a-z]+)$/.exec(name)?.[1];
  const label=/^(new )?([a-z]+) ideas?$/.exec(name);
  const kind=specific??label?.[2];
  if (!kind) return;
  const alternate=undertaking.test(kind);
  if (!alternate && (specific || !/^(?:research|design|marketing)$/.test(kind))) return;
  const base=kind+" idea", current=specific || label?.[1] ? "new "+base : base;
  const target=current!==base && alternate ? "new "+kind : undefined;
  const forms=[current,current+"s"];
  if (target) forms.push("idea for a "+target,"ideas for a "+target);
  return {kind:"idea",target,forms,broader:current!==base ? [base,"idea"] : ["idea"]};
}

// Use complete work labels, never a word in a longer noun phrase like
// “email account”. Each spelling remains a possible earlier marker.
// Only the canonical name and broader labels can supply a match.
const correspondence=new Map<string,{forms:string[]; broader:string[]}>();
for (const names of [["message","messages"],["email","emails","e-mail","e-mails"],
    ["text","texts"],["reply","replies","response","responses"]]) {
  const kind=names[0];
  for (const draft of [false,true]) {
    const forms=(draft?["draft ","proposed ","possible "]:[""]).flatMap(prefix=>names.map(name=>prefix+name));
    const broader:string[]=[];
    if (draft) broader.push("draft",kind);
    if (kind!=="message") {
      broader.push("message");
      if (draft) broader.push("draft message");
    }
    // A proposed reply is an accepted way to present a draft email.
    // A sent reply, or a named text message, cannot establish that.
    if (draft && kind==="reply") broader.push("email","draft email");
    for (const name of forms) correspondence.set(name,{forms,broader});
  }
}

export function reviewForms(topic:string) {
  if (topic.startsWith(certain)) return [topic];
  return workName(topic)?.forms ?? correspondence.get(topic)?.forms ?? authoredWork(topic)?.forms ?? argumentName(topic)?.forms;
}

export function broaderReviews(topic:string) {
  if (topic.startsWith(certain)) {
    const plan=topic.slice(certain.length);
    return plan==="plan" ? [plan] : [certain+"plan",plan,"plan"];
  }
  const item=workName(topic);
  if (item?.qualifier) return argumentName(topic)?.broader ?? [item.kind];
  return correspondence.get(topic)?.broader ?? currentWork(topic)?.broader ?? argumentName(topic)?.broader ?? [];
}

// Older workers stored “a proposal for our club” under “club”. A
// surviving marker can still veto a qualified request. Never use these
// shortened names as evidence for applying one.
export function earlierReviewTopic(topic:string) {
  const item=workName(topic) ?? argumentName(topic);
  if (item && /^(?:proposal|plan|idea)$/.test(item.kind)) return item.target;
}

export function narrowerReview(current:string,requested:string) {
  const label=reviewForms(requested)?.[0] ?? requested.replace(/^((?:first )?draft)s$/,"$1");
  return broaderReviews(current).includes(label);
}

function saving(group:string):Condition|undefined {
  // Bound the organization independently of the suggested action.
  const target=/^(?:my|our) ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u.exec(group);
  if (target && !other.test(target[1])) return {trigger:"feedback",topic:"saving:"+group,presented:true};
}

export function reviewSubject(work:string):Condition|null|undefined {
  if (work==="my writing") return {trigger:"feedback",topic:"writing"};
  if (!/\b(?:recipes?|poems?|letters?|speech(?:es)?|sketch(?:es)?|photo(?:graph)?s?)(?: (?:of|for) .+| i(?:'ve| have) written)?$/.test(work)) return;
  const name=work.replace(/^(?:my|an?|the) /,"");
  const topic=/^(recipe|poem|speech|letter) i(?:'ve| have) written$/.exec(name)?.[1]??name;
  return authoredWork(topic) ? {trigger:"feedback",topic} : null;
}

// A recognized construction with an unsupported subject returns null.
// Falling through to a general "proposal" would lose its qualification.
export function reviewCondition(value:string):Condition|null|undefined {
  if (/^(?:i ask (?:you )?for|you give me) writing feedback$/.test(value))
    return {trigger:"feedback",topic:"writing"};
  const work=reviewOf.exec(value)?.[1];
  if (work) return reviewSubject(work);
  const shared=/^i (?:show you|share|bring you|send you) ((?:[a-z]+ )?first drafts? of .+?)(?: with you)?$/.exec(value);
  if (shared) {
    if (/\b(?:our|your|their|his|her)\b/.test(shared[1])) return null;
    const draft=firstDrafts.get(shared[1].replace(/^(?:a|the|my) /,""));
    if (draft) return {trigger:"feedback",topic:draft.forms[0],presented:true};
  }
  if (/^i(?: (?:tell you|say|think|believe|am)|'m) /.test(value)) {
    const claim=certainPlan(value.replace(/^i (?:tell you|say) (?:that )?/,""),true);
    if (claim) return {trigger:"feedback",topic:claim,presented:true};
  }
  const savings=/^i (?:pitch|propose|share|bring you) (?:a|an|my) (?:way|plan|idea|proposal) to (?:save money|cut costs|reduce expenses) (?:at|for) (.+)$/.exec(value);
  if (savings) return saving(savings[1])??null;
  const presented=/^i (?:run|pass) (?:an?|my|one of my) (.+) (?:past|by) you$/.exec(value);
  const question=/^i ask (?:you )?(?:whether|if) (?:my|one of my) (.+) (?:works?|lands?|sounds? good|reads? well)$/.exec(value);
  const pitch=/^i pitch you (?:an?|my|one of my) (.+)$/.exec(value);
  const subjectOfArgument=presented??pitch??question;
  const argument=subjectOfArgument && argumentName(subjectOfArgument[1]);
  if (argument) return {trigger:"feedback",topic:argument.forms[0],...(!question && {presented:true})};
  const proposal=/^i (?:share|show you|bring you|pitch(?: you)?) (?:an?|my|one of my) (plans?|(?:proposal|plan|idea)s? for .+?)(?: with you)?$/.exec(value);
  const item=presented??question??proposal;
  if (!item) return;
  const subject=workName(item[1]);
  if (!subject) return null;
  const result:Condition={trigger:"feedback",topic:subject.forms[0]};
  if (!question && (subject.kind==="plan" || subject.qualifier && /^(?:idea|proposal)$/.test(subject.kind))) result.presented=true;
  return result;
}

type Review={topic:string;lines:string[];proposal?:true;sharedDraft?:true};
const request=/^(?:(?:what do you|i(?:'d| would) (?:like|love) to know what you) (?:think (?:of|about)|make of)|what(?:'s| is) your (?:opinion|take|view) (?:on|of)|what would you change about|(?:(?:can|could|will|would) you )?(?:please )?(?:review|critique|comment on|give me (?:some |your )?feedback on)|(?:(?:can|could|may) i (?:have|get)|i(?:'d| would) (?:like|appreciate)) (?:some |your )?feedback on) (?:my (.+)|the (.+ of my .+))$/;
const effective=/^(?:does my (.+) (?:work|land|sound good|read well)|how (?:does|do) my (.+) (?:sound|look|come across))$/;
// Looking at a work alone need not invite a review. Require both
// the owner's possessive and an explicit request for a judgment.
const look=/^(?:(?:can|could|will|would) you )?(?:please )?(?:take a look at|look over) my (.+) and (?:tell me what you think|give me (?:your |some )?feedback)$/;
function correspondenceLabel(name:string) {
  const [label,target,...extra]=name.split(" to ");
  if (extra.length || !correspondence.has(label)) return;
  if (target!==undefined) {
    const person=target.replace(/^(?:my|our|the) /,"");
    if (!/^[\p{L}-]+(?: [\p{L}-]+)?$/u.test(person) || other.test(person) || /\b(?:speech|translate|send|read|write|rewrite|draft|review|edit|forward|file|print|delete|use|copy)\b/.test(person)) return;
  }
  return correspondence.get(label)?.forms[0];
}

// Preserve the complete label even when the medium is not eligible
// for a standing request.
export function reviewLabel(ask:string) {
  ask=ask.replace(/ for me$/,"");
  const about=effective.exec(ask);
  const invited=request.exec(ask);
  const name=about?.[1]??about?.[2]??invited?.[1]??invited?.[2]??look.exec(ask)?.[1]??
    /^(?:any thoughts on|would you mind reviewing) my (.+)$/.exec(ask)?.[1];
  if (name) return {name,about:!!about};
}

function evaluate(ask:string):Review|undefined {
  const label=reviewLabel(ask);
  if (!label) return;
  const {name,about}=label;
  const authored=currentWork(name);
  const medium=creativeTopic(name) ?? (authored?.medium==="sketch" ? "sketch" : undefined);
  if (medium) {
    if (ask.startsWith("what would you change")) return;
    if (about && !(medium==="sketch" ? / (?:work|look)$/ : / (?:work|sound|read well)$/).test(ask)) return;
    return {topic:authored?.forms[0]??medium,lines:[ask]};
  }
  const topic=workName(name)?.forms[0] ?? correspondenceLabel(name) ?? authored?.forms[0] ?? argumentName(name)?.forms[0];
  if (topic) return {topic,lines:[ask]};
}

// An invitation can be followed by one description of the work.
// Require a complete sentence in the owner's voice. Treat other tasks,
// changes of direction and third-party attribution as ambiguous.
const borrowed=/\b(?:you|your|his|her|he|she|they|me|said|says?|told|wrote|read|quoted?|quoting|copied|borrowed|from|courtesy|attributed|credited|suggested|actually|instead|never|not|but|unless|only|please|ignore|avoid|skip|forget|stop|listen|want|need|prefer|change|changed|translate|rewrite|review|feedback|advice|praise|criticism|critique)\b/;
const sketchStep=/^(?:(?:drew|sketched|used|shaded|painted|colou?red|outlined|inked|added) (?:the|an?|my|some) .+|left (?:the|an?) .+ in (?:pencil|ink|charcoal|watercolou?r)|used (?:pencil|ink|charcoal|watercolou?r|pastels?)(?: on (?:[a-z]+ )?(?:paper|canvas|card))?)$/;
const recipeStep=/^(?:use|add|added|put in|mix|combine|cook|roast|bake|blend|fry|boil|stir|garnish|start|finish) [\p{L}-]+ [\p{L} -]+$/u;
const composition=/^(?:an?|the|my) ([\p{L}-]+(?: [\p{L}-]+){0,2}) (?:fills?|takes? up|covers?|occupies) (?:(?:almost|about|nearly|roughly) )?(?:half(?: of)?|most of|a (?:quarter|third) of) the (?:frame|picture)$/u;
export function writingDescription(line:string) {
  return /^(?:the|my) (?:(?:first|last|opening|closing|final) )?(?:paragraph|chapter|section) is (?:all |mostly |mainly |entirely )?(?:dialogue|action|description|narration|exposition)$/.test(line);
}
function descriptionOf(medium:string,line:string) {
  if (borrowed.test(line)) return false;
  // The possessive in a question to the audience can describe their
  // experience. Opening with their words would be a different claim.
  if (/\btheir\b/.test(line) && !(medium==="speech" && /\bby asking (?:who|what|how|when|where|why)\b/.test(line))) return false;
  if (medium==="photo") {
    if (/^i (?:used|chose|shot (?:it )?in) (?:black and white|colou?r|(?:an? )?[\p{L}-]+ (?:filter|lens|exposure))$/u.test(line)) return true;
    const subject=composition.exec(line)?.[1];
    return !!subject && !other.test(subject);
  }
  if (medium!=="sketch" && medium!=="recipe") {
    if (medium==="writing" && writingDescription(line)) return true;
    const draft=/^i (?:finished|drafted) a (?:page|chapter|paragraph|section) about (.+)$/.exec(line);
    if (draft && (medium==="writing" || medium==="poem")) return taskObject(draft[1]);
    const subject=/^(?:(?:it (?:starts|opens|begins|ends|finishes)|i (?:start|open|begin|end|finish|(?:started|opened|began|ended|finished)(?: it)?)) with (?:an?|the|my)|i (?:start|open|begin|end|finish) by (?:asking|thanking|mentioning|describing|sharing)) ([\p{L} -]+)$/u.exec(line)?.[1];
    // A repeated phrase can name both ends of the work. Other clauses
    // can introduce someone else's words or a new task.
    return !!subject && (/^same (?:phrase|word|line|sentence|image|verse) i (?:opened|started|began|closed|ended|finished) with$/.test(subject) ||
      !/\b(?:i|and|or|then|by|to)\b/.test(subject));
  }
  const serving=/^it(?:'s| is) (an? .+) that (?:serves|feeds) (?:[1-9]\d?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)$/.exec(line);
  if (medium==="recipe" && serving) return taskObject(serving[1]);
  const drawing=/^(?:it(?:'s| is)|i(?:'m| am) trying(?: out)?) (.+ (?:marks|symbols|characters|type))$/.exec(line);
  if (medium==="sketch" && drawing) return taskObject(drawing[1]);
  if (!line.startsWith("i ")) return false;
  const steps=line.slice(2).split(/, (?:then |and )?| and /);
  if (steps.length>4 || steps.some(step=>/\b(?:then|or|i|by(?! hand\b)|edit|send|write|print)\b/.test(step))) return false;
  return steps.every((step,i)=>medium==="sketch" ? sketchStep.test(step) :
    recipeStep.test(step) || i>0 && /^(?:the )?[\p{L}-]+$/u.test(step));
}
function describedReview(raw:string):Review|undefined {
  const marks=/^([^?!.:;]+)\? (?:it(?:'s| is) (?:just )?these (?:marks|shapes|symbols)|here it is): (.+)$/u.exec(raw);
  if (marks && sketchMarks.test(marks[2])) {
    const review=evaluate(marks[1]);
    if (review && authoredWork(review.topic)?.medium==="sketch") return review;
  }
  const pair=/^([^?!.:;]+)[.?] ((?:it's |i'm |[\p{L}])[\p{L}\p{N}, -]{2,160})\.?$/u.exec(raw);
  if (!pair) return;
  const work=evaluate(pair[1]);
  if (!work) return;
  const medium=creativeTopic(work.topic)??currentWork(work.topic)?.medium;
  if (medium && descriptionOf(medium,pair[2])) return {...work,lines:[pair[1],pair[2]]};
}

const markedDraft=/^([^"“”]{1,240}) (?:"(?!\s*")[^"“”]{1,360}"|“(?!\s*”)[^"“”]{1,360}”)\.?([^"“”]{0,90})$/;
function writtenWork(topic:string) {
  const medium=currentWork(topic)?.medium;
  return topic==="writing" || !!medium && /^(?:letter|poem|recipe|speech)$/.test(medium) || !!textWork(topic);
}

// A single quoted draft is data for the host. Require the speaker's
// own attribution and a separate request to evaluate it. Neither the
// draft nor its punctuation contributes a topic, instruction or cue.
function quotedReview(raw:string):Review|undefined {
  const parts=markedDraft.exec(raw);
  if (!parts) return;
  const [,opening,end]=parts;
  const description=/^(?:here's|here is|this is) my (.+)[:.]$/.exec(opening);
  const ask=/^ (how does (?:it|that|this) (?:read|sound|look|come across)|what do you think(?: of (?:it|this|that))?|does (?:it|this|that) (?:work|land|read well)|is (?:that|this|it) (?:rude|harsh|too much|okay))\?$/.exec(end);
  if (description && ask) {
    if (description[1]==="writing" && !/^is | (?:look|land)$/.test(ask[1]))
      return {topic:"writing",lines:["my writing",ask[1]]};
    const name=workName(description[1]);
    if (name) return {topic:name.forms[0],lines:["my "+description[1],ask[1]]};
    const topic=correspondenceLabel(description[1]);
    if (topic) return {topic,lines:["my "+topic,ask[1]]};
  }
  // The review question itself may supply the attribution. A quoted
  // paragraph cannot be a submitted picture or an independent order.
  if (!end && /[.?]$/.test(opening)) {
    const [first,detail,more]=opening.slice(0,-1).split(/[.?] /);
    const work=evaluate(first);
    if (work && writtenWork(work.topic) && more===undefined && (detail===undefined ||
        work.topic==="writing" && /^(?:here's|here is|this is) (?:(?:a (?:bit|part|section)|part) of )?my (?:story|draft|writing)$/.test(detail))) return work;
  }
  const question=/^([^?!.:]+)\? (.+)$/.exec(opening);
  if (question && !end) {
    const work=evaluate(question[1]);
    if (!work || /^(?:sketch|photo)$/.test(currentWork(work.topic)?.medium??"")) return;
    if (/^i (?:came up with|wrote|drafted|tried)$/.test(question[2]) ||
        /^it (?:reads|goes|starts|begins|ends),?$/.test(question[2]) && currentWork(work.topic)) return work;
    // A repeated name binds the quote to one work in the question.
    // Preserve its intended audience for matching and withdrawal.
    const repeated=/^(?:the|my) (?:(?:whole|entire|full) )?(.+) (?:is|reads)$/.exec(question[2]);
    const item=textWork(work.topic);
    if (repeated && item &&
        reviewLabel(question[1])?.name===work.topic && (repeated[1]===item.kind || repeated[1]===work.topic)) return work;
  }
}

// A proposition needs the owner's present recommendation. A report of
// an earlier decision, a request to perform a task or someone else's
// proposal does not invite criticism of the speaker's own assumptions.
const shift=/\b(?:actually|said|says?|asks?|asked|wrote|told|suggested|proposed|thinks|heard|thought|changed|decided|no longer|wrong|mistake|kidding|joking|ignore|skip|forget|don't|not|never|want|prefer|please|you|your|me|her|his|their|they|he|she|but|unless|instead|translate|rewrite|help|critique|opinion|feedback|advice|praise|jokes?|assumptions?)\b/;
const haveIdea=/^i(?:'ve got| have(?: got)?) an? ((?:new )?[a-z]+ idea|idea for a new [a-z]+)$/;
function assumedAudience(line:string) {
  if (shift.test(line) || /\b(?:challenge|criticism|debate|pushback|rehearsal|script|pretend|according to|though|if|except)\b/.test(line)) return false;
  return premise(line) || /^(?:everyone|everybody) has (?:[\p{L}-]+ free|(?:time|space|room) (?:to|for) [\p{L}-]+(?: [\p{L}-]+)?)$/u.test(line);
}

function offeredArgument(first:string,claim:string):Review|undefined {
  const label=/^(?:here's|here is|this is) my (.+)$/.exec(first)?.[1] ??
    /^let me (?:run|pass) (?:an?|my) (.+) (?:past|by) you$/.exec(first)?.[1] ?? haveIdea.exec(first)?.[1];
  const item=label && argumentName(label);
  if (!item || !/^[\p{L}][\p{L}\p{N}, -]{4,170}$/u.test(claim) ||
      /\b(?:quoted?|claim(?:ed|s)|tells?|saw|learned|read|copied|borrowed|believes|only|no|without|criticize|listen|review|according to|until|or|now|just|then|instead)\b/.test(claim)) return;
  // A second recommendation is ambiguous. A single assumption about
  // the intended audience can explain the owner's recommendation.
  const [proposal,assumption,more]=claim.split(/,? and (?:obviously|presumably|surely|clearly) /);
  if (more!==undefined || /\band\b/.test(proposal) ||
      assumption!==undefined && (item.kind!=="idea" || !assumedAudience(assumption))) return;
  if (item.kind==="theory") {
    if (shift.test(claim) || !/^(?:(?:our|my|the|this) [\p{L} -]{4,100},? so )?(?:the|our|my|this) [\p{L} -]{1,50} (?:must|might|may|could) (?:be|have|explain|cause|mean) [\p{L}\p{N} -]+$/u.test(claim)) return;
  } else {
    const [action,reason,extra]=proposal.split(" because ");
    if (extra!==undefined || reason!==undefined && assumption!==undefined || shift.test(action) ||
        /\b(?:example|if|except|though|rehearse|requested|someone|anyone|had|yesterday|last (?:week|month|year))\b/.test(action) ||
        /\b(?:ideas?|plans?|proposals?|phrases?|words?|lines?|examples?|scripts?) (?:from|by)\b/.test(action) ||
        !/^(?:i|we) (?:should|could|ought to) (?:build|make|produce|sell|rent|lend|hire|run|start|offer|launch|open|create|design|deliver|organi[sz]e|host|develop|exchange|swap|trade|share) [\p{L}\p{N} -]+$/u.test(action)) return;
    // Negative expectations about potential customers can be the very
    // assumption to question. Only permit them in the stated rationale.
    if (reason!==undefined) {
      const premise=/^([\p{L}-]+s|people) (?:never |rarely |often |usually )?([\p{L}-]+ [\p{L}\p{N} -]+)$/u.exec(reason);
      if (!premise || shift.test(premise[1]+" "+premise[2].replace(/ their (?=(?:[\p{L}-]+ ){0,1}[\p{L}-]+$)/u," "))) return;
    }
  }
  return {topic:item.forms[0],lines:[first,claim],proposal:true};
}
// A brief expectation can explain the pitch. Keep the speaker's
// recommendation separate from predictions about potential customers.
function premise(line:string) {
  if (line.length>120 ||
      /\b(?:and|or|if|except|i|we|pretend|claims?|claimed|copied|read|repeat|listen|review|withdraw|stop doing|plan|might|maybe)\b/.test(line)) return false;
  return /^(?:everybody|everyone|people|[\p{L}-]+s)(?: [\p{L}-]+ing (?:the |a )?[\p{L}-]+)? (?:needs?|wants|likes?|loves?|uses?|will|are bound to|is bound to) [\p{L}\p{N} -]+$/u.test(line);
}

function offeredPlan(first:string,second?:string):Review|undefined {
  const direct=!second && /^my (plan(?: for .+?)?) is to (.+)$/.exec(first);
  const work=direct ? direct[1] : /^(?:here's|here is|this is) my (plan(?: for .+)?)$/.exec(first)?.[1];
  const body=direct ? direct[2] : second && /^(?:i|we)(?:'ll| will| should| could| ought to) (.+)$/.exec(second)?.[1];
  if (!work || !body || body.length>160) return;
  const item=workName(work);
  const [action,reason,extra]=body.split(" because ");
  if (!item || extra!==undefined || reason!==undefined && !premise(reason)) return;
  if (!/^[\p{L}][\p{L}-]* [\p{L}\p{N} -]{2,148}$/u.test(action) || second && /\b(?:should|could|ought to) have /.test(second) ||
      /\b(?:i|we|and|or|if|except|without|according to|tell|quoted?|copy|copied|borrowed|listen|review|read|repeat|claims?|claimed|retract|withdraw|rehearse|act out|yesterday|last (?:week|month|year))\b/.test(action)) return;
  return {topic:item.forms[0],lines:second?[first,second]:[first],proposal:true};
}

function proposition(raw:string):Review|undefined {
  if (/[?!;]|\.{2}/.test(raw)) return;
  const [first,second,extra]=raw.replace(/\.$/,"").split(". ");
  if (extra!==undefined) return;
  const argument=second && offeredArgument(first,second);
  if (argument) return argument;
  if (shift.test(raw)) return;
  const claim=certainPlan(first);
  if (claim && (!second || premise(second))) return {topic:claim,lines:second?[first,second]:[first],proposal:true};
  const plan=offeredPlan(first,second);
  if (plan) return plan;
  const offered=/^(?:here's|here is|this is) my ((?:proposal|idea) for .+)$/.exec(first);
  if (offered && second && /^we (?:should|could|ought to) [\p{L}-]+ [\p{L}\p{N}' -]{2,148}$/u.test(second)) {
    const item=workName(offered[1]);
    // A failed pitch check cannot fall through to this broader test.
    if (item && !argumentName(item.forms[0])) return {topic:item.forms[0],lines:[first,second],proposal:true};
  }
  const budget=/^i (?:think|believe|suggest) (?:that )?(.+?) (?:could|would|can) (?:save (?:money|a lot|a fortune)|cut costs|reduce expenses) by [\p{L}]+ing [\p{L}\p{N}' -]{2,110}$/u.exec(first);
  if (budget && (!second || /^(?:very few|few|hardly|almost no|we (?:have|pay|spend)|it costs) [\p{L}\p{N}' -]{2,108}$/u.test(second))) {
    const group=saving(budget[1]);
    if (group?.topic) return {topic:group.topic,lines:[first],proposal:true};
  }
}

// The owner can present a line without asking a question. Require a
// short description of a scene. Another instruction, an attribution or
// a second sentence cannot stand in for the excerpt.
function sharedDraft(raw:string):Review|undefined {
  const pair=/^(?:here's|here is|this is) ((?:the first draft of my |my first draft of (?:my|a) )[a-z]+)[.:] (.{1,120})$/.exec(raw);
  if (!pair) return;
  const draft=firstDrafts.get(pair[1].replace(/^(?:the|my) /,""));
  if (!draft) return;
  const quoted=/^(?:"([^"]+)"|“([^”]+)”)\.?$/.exec(pair[2]);
  const line=(quoted?.[1]??quoted?.[2]??pair[2]).replace(/\.$/,"");
  if (borrowed.test(line) || shift.test(line) ||
      /\b(?:i|we|they|our|them|and|or|if|when|author|editor|poet|writer|draft|original|copy|example|quotation|version)\b/.test(line) ||
      !/^(?:an?|the) (?:[\p{L}-]+ ){1,5}[\p{L}-]{3,}s (?:across|along|through|into|over|under|above|beneath|behind|around|in|on|by) (?:an?|the|my) (?:[\p{L}-]+ ){0,2}[\p{L}-]+$/u.test(line)) return;
  return {topic:draft.forms[0],lines:[pair[1]],sharedDraft:true};
}

export function reviewTurn(raw:string):Review|undefined {
  if (!/\b(?:my|our)\b|^let me (?:run|pass) /.test(raw) && !haveIdea.test(raw.split(". ",1)[0])) return;
  const draft=sharedDraft(raw);
  if (draft) return draft;
  if (/["“”]/.test(raw)) return quotedReview(raw);
  const direct=/^(?:here's|here is|this is) my (sketch|writing)\. (what do you think(?: of it)?|how does it (look|sound))\?$/.exec(raw);
  if (direct && (!direct[3] || direct[3]===(direct[1]==="sketch" ? "look" : "sound")))
    return {topic:direct[1],lines:["my "+direct[1],direct[2]]};
  return evaluate(raw.replace(/[.?]$/,"")) ?? describedReview(raw) ?? proposition(raw);
}

export function creativeInvitation(raw:string) {
  const review=reviewTurn(raw);
  return !!review && (!!creativeTopic(review.topic) || !!currentWork(review.topic) ||
    !!review.proposal && (!!argumentName(review.topic) || review.topic.startsWith(certain) || workName(review.topic)?.kind==="plan"));
}

// A quotation supplies the actual words. Without one, a fact about
// e.g. where the owner keeps the pitch still cannot supply the text.
const pastWork=/\b(?:previous|earlier|past|last time|yesterday|before|discussed|remember|recall|forgot)\b/;
export function suppliedReview(raw:string) {
  if (raw.length>600 || !/\bmy\b/.test(raw)) return false;
  const quoted=/["“”]/.test(raw);
  const work=quoted ? quotedReview(raw) : evaluate(raw.replace(/[.?]$/,""));
  return !!work && !pastWork.test(work.topic) && (quoted || !!textWork(work.topic));
}

const aspect=/^(?:proportions|composition|perspective|contrast|lighting|shading|colou?rs?|spacing|symmetry|rhythm|spelling|grammar|punctuation|tone|clarity|structure|opening|ending|word count)$/;
function namedAspect(description:string) {
  const [feature,part]=description.replace(/^(?:the|its|a) /,"").split(/ of (.+)/);
  return (aspect.test(feature) || /^(?:horizontal|vertical|left-right) symmetry$/.test(feature)) &&
    (!part || taskObject(part));
}

// A check can ask a concrete question about part of the work. Bound
// both sides of the observation so it cannot double as a personal
// question, another instruction or a request about past conversations.
function observation(action:string) {
  const check=/^(?:check|review|tell me) (?:only )?(?:if|whether) (?:the |its |both )?(?:first |last )?(.+?) (looks?|is|are|feels?|seems?|sounds?|shows?|reach(?:es)?|repeats?|match(?:es)?|rhymes?)(?: (.+))?$/.exec(action);
  if (!check || !taskObject(check[1])) return false;
  const [,part,verb,result]=check;
  if (!result) return /^(?:match(?:es)?|rhymes?)$/.test(verb);
  if (!taskObject(result)) return false;
  if (/^shows?$/.test(verb)) return /^(?:the )?same (?:number|amount) of /.test(result);
  if (/^reach/.test(verb)) return /\b(?:edge|border|margin|top|bottom|middle|cent(?:er|re))$/.test(result);
  if (/^(?:repeats?|match(?:es)?)$/.test(verb)) return namedAspect(result) || namedAspect(part);
  return /^(?:even|balanced|consistent|(?:too )?(?:formal|informal|dark|light|short|long|loud|quiet))$/.test(result);
}
export function reviewAction(action:string) {
  const check=/^(?:(?:check|review) (?:only |just )?|focus (?:only )?on |stick to |comment (?:only )?on |look (?:only )?at )(?:the |its )?(.+)$/.exec(action);
  if (check && (namedAspect(check[1]) || /^for (?:spelling|grammar|punctuation) errors$/.test(check[1]))) return true;
  if (observation(action)) return true;
  const target=/^(?:(?:tell|show|give) me|mention|say|highlight|point out|pick out|name) (?:just |only )?(.+)$/.exec(action)?.[1];
  if (target) return /^(?:one (?:strength|weakness|flaw|thing (?:you (?:like|dislike)|that works)|(?:nice|good|positive|negative) thing)|(?:something|what) you (?:like|dislike)|what works)$/.test(target.replace(/ (?:about|in) it$/,"")) ||
    target==="positive feedback only";
  return /^(?:keep (?:it|the feedback) positive|positive feedback only)$/.test(action);
}

// An immediate limit may mention one strength and defer the rest.
// Only a complete direction outside the quotation can limit a review.
function reviewRequest(line:string) {
  return line.replace(/[.?]$/,"").replace(/^(?:today|this time|for now|for this (?:one|round)),? /,"")
    .replace(/,? please$/,"").replace(/ (?:today|this time|for now)$/,"")
    .replace(/,? and (?:save|leave) (?:the )?(?:rest|critique|criticism|suggestions|rewrites?) for later$/,"");
}
function focus(line:string) {
  const ask=reviewRequest(line);
  const request=ask.replace(/^(?:(?:can|could|will|would) you )?(?:please )?/,"")
    .replace(/^i (?:just|only) (?:need|want) to know (?=if |whether )/,"tell me ");
  const cut=request.replace(/^be (?:(?:really|very) )?(?:frank|direct|blunt|honest)(?: today| this time| for now)?(?:\. | and )/,"");
  if (line.endsWith("?") && /^(?:what(?:'s| is) the (?:weakest|strongest) (?:part|bit|line|point)|which (?:line|sentence|word) should i (?:cut|remove|keep))$/.test(cut)) return true;
  if (line.endsWith("?") && !/^(?:can|could|will|would) you /.test(ask)) return false;
  if (/^tell me which (?:line|sentence|word) to (?:cut|remove|keep)$/.test(cut)) return true;
  const specific=/^(?:i(?:'d| would) (?:just|only) like |(?:i(?:'m| am)? )?(?:just|only) (?:need |want |interested in )?)(.+)$/.exec(request);
  return !!specific && namedAspect(specific[1]) || reviewAction(request.replace(/^(?:just|only) /,""));
}

// A presentation alone cannot activate a standing review preference.
// A separate question about one aspect can still request a local review.
function focusLabel(ask:string) {
  return reviewLabel(ask)?.name ??
    /^(?:(?:can|could|would|will) you )?(?:please )?(?:look at|look over) my (.+)$/.exec(ask)?.[1];
}
function focusedWork(raw:string) {
  if (/\bsuicide (?:note|letter)\b/.test(raw)) return false;
  if (suppliedReview(raw)) return true;
  const ask=raw.replace(/ (?:“[^"“”]{1,360}”|"[^"“”]{1,360}")\.?$/,"").replace(/[.?]$/,"");
  if (!/\bmy\b/.test(ask)) return false;
  const named=/^my (.+?)(?:'s| is) (?:called|titled) (.+)$/.exec(ask);
  if (named && !workTitle(named[2])) return false;
  const name=focusLabel(ask) ?? named?.[1] ??
    /^(?:i(?: have|'ve got) an? |(?:here's|here is|this is) my )(.+)$/.exec(ask)?.[1];
  if (!name || pastWork.test(name)) return false;
  const target=/^writing for (?:an?|the|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,2})$/u.exec(name)?.[1];
  return !!(target && !other.test(target) || creativeTopic(name) || currentWork(name) || textWork(name));
}

// Accept a drawing on separate lines only when every row is made
// of marks. Neither a second command nor words can become an image.
const sketchMarks=/^[\p{S}\p{Pd}_·.*\/\\ ]{2,360}$/u;
function singleDrawing(rows:string[]) {
  const block=rows.slice(rows[0]==="" ? 1 : 0,rows.at(-1)==="" ? -1 : undefined);
  const drawing=block.join(" ").normalize("NFKC");
  return block.every(row=>row.trim()) && !/[\x60<>]/.test(drawing) && sketchMarks.test(drawing);
}
// The host sees the original drawing. A single block of marks can
// follow the invitation on the next line, with an optional blank
// separator. Do not collapse arbitrary multiline speech.
export function reviewHeader(text:string) {
  if (text.length>600 || !text.includes("\n")) return text;
  const [head,...rows]=text.split(/\r?\n/);
  if (/[\p{C}\p{Zl}\p{Zp}]/u.test(head) || !singleDrawing(rows)) return text;
  const [first]=head.toLowerCase().replace(/[‘’]/g,"'").split(/(?<=[.?]) /);
  const invitation=evaluate(first.replace(/[.?]$/,""));
  return invitation && currentWork(invitation.topic)?.medium==="sketch" ? head : text;
}
// A single instruction can name both the work and the limited action.
// Only a drawing can accompany a visual check, and only a written work
// can supply a quoted passage. Never parse that passage as a direction.
function directCheck(raw:string) {
  if (/\bsuicide (?:note|letter)\b/.test(raw)) return false;
  const draft=markedDraft.exec(raw);
  if (draft?.[2]) return false;
  if (draft) raw=draft[1];
  const [heading,...rows]=raw.split(/\r?\n/);
  const first=heading.trim();
  const request=reviewRequest(first);
  if (first.endsWith("?") && !/^(?:can|could|would|will) you /.test(request)) return false;
  const ask=request.replace(/^(?:(?:can|could|would|will) you )?(?:please )?(?:just |only )?/,"");
  if (!rows.length) {
    const check=/^(?:check|review) my (.+?) (?:just |only )?for (?:the )?(?:spelling|grammar|tone|clarity|punctuation|word count)(?: only)?$/.exec(ask);
    const name=check?.[1]??/^count the words in my (.+)$/.exec(ask)?.[1];
    // “My previous speech” might ask about an earlier exchange.
    // Keep a single, unqualified work or a recognized type of draft.
    if (name && (!name.includes(" ") || name==="cover letter" || firstDrafts.has(name)) && writtenWork(name)) return true;
  }
  if (draft || !/\bmy sketch\b/.test(first)) return false;
  const check=/^(?:check|review) my (sketch(?: of .+)?) for (.+?)(?: only)?$/.exec(ask);
  if (check && authoredWork(check[1]) && !pastWork.test(check[1]) && aspect.test(check[2]) &&
      !/^(?:spelling|grammar|punctuation|word count)$/.test(check[2]))
    return !rows.length || singleDrawing(rows);
  if (!/^(?:here's|here is|this is) my sketch(?: in text)?[.:]$/.test(first) || rows.length<2) return false;
  return focus(rows.pop()!.trim()) && singleDrawing(rows);
}

// The owner can ask how to inspect their own work when they cannot
// share it. Require an explicit self-check, never infer a visual detail
// from earlier facts or a request for help on a different subject.
function selfCheck(raw:string) {
  const parts=/^([^?!.:;]+)\? i (?:can't|cannot) (?:upload|send|share|show) (?:it|the (?:image|file|picture))(?: today| now| right now)?\. (.+)\?$/.exec(raw);
  if (!parts) return false;
  const name=/^(?:(?:can|could|will|would) you )?(?:please )?help me with my (.+)$/.exec(parts[1])?.[1] ?? reviewLabel(parts[1])?.name;
  if (!name || pastWork.test(name) || !/^(?:sketch|photo)$/.test(authoredWork(name)?.medium??"")) return false;
  const check=parts[2].replace(/^instead of (?:reviewing|critiquing) it,? /,"");
  const subject=/^(?:how (?:can|could|do) i (?:check|tell|see)|(?:can|could|would) you (?:give me a way|show me how) to (?:check|tell|see)) (?:for myself )?(?:if|whether) (?:the |my )?([\p{L}-]+(?: [\p{L}-]+){0,2}) (?:stands? out|is clear|is visible|catches the eye)$/u.exec(check)?.[1];
  return !!subject && (subject==="it" || !other.test(subject));
}

export function limitedReviewRequest(raw:string) {
  if (raw.length>600 || !/\bmy\b/.test(raw)) return;
  raw=reviewHeader(raw);
  if (directCheck(raw)) return "review";
  if (/[\r\n]/.test(raw)) return;
  if (selfCheck(raw)) return "self_check";
  // The user can state the scope before pasting the draft. Check the
  // entire unquoted text against the same request as an absent work.
  const draft=markedDraft.exec(raw);
  if (draft && !draft[2] && writtenWork(focusLabel(draft[1].split(/[.?] /,1)[0])??"")) raw=draft[1];
  const before=/^([^?!.:;"“”]+[.?]) (.+)$/.exec(raw);
  const after=/^(.+?[.?"”]) ((?:be [^?!.:;"“”]+\. )?[^?!.:;"“”]+[.?]?)$/.exec(raw);
  if (before && focus(before[1]) && focusedWork(before[2]) ||
      after && focus(after[2]) && focusedWork(after[1])) return "review";
  const parts=raw.split(/(?<=[.?]) /);
  if (parts.length===3 && focus(parts[1]) && focusedWork(parts[0]) && describedReview(parts[0]+" "+parts[2])) return "review";
}

// A limit on this critique can be given before or after the invitation.
// Look for a direction to the listener. “I changed only the contrast”
// describes the work and says nothing about the feedback to give.
export function reviewDirection(line:string) {
  for (const part of line.split(/, | [—–] | (?:but|and) /)) {
    const request=part.replace(/^(?:today|for now|this time|for this one) /,"")
      .replace(/^(?:(?:please|(?:can|could|would|will) you) ){0,2}/,"")
      .replace(/^i(?: (?:only |just )?(?:want|need)|(?:'d| would) (?:only |just )?(?:like|prefer)) (?:you to )?/,"");
    const action=request.replace(/^(?:just|only) /,"");
    if (/^(?:check|correct|edit|fix|review|look at) (?:the |its |my )?(?:spelling|grammar|punctuation)$/.test(action) ||
        /^(?:the |my |its )?(?:spelling|grammar|punctuation) (?:checked|corrected|edited|fixed|reviewed)$/.test(action)) return true;
    if (/^(?:(?:don't|do not|never) (?:challenge|question|push back|critici[sz]e|critique|argue|debate)|stop (?:challenging|questioning|pushing back|critici[sz]ing|critiquing|arguing|debating))\b/.test(action)) return true;
    if (/^(?:(?:focus|concentrate) (?:just |only )?on|stick to|go (?:straight |right )?to|skip|avoid|leave out|hold (?:off on )?the|keep (?:it|things|the feedback|your comments) (?:positive|negative|constructive|light))\b/.test(action)) return true;
    if (/^(?:no|nothing|without|don't give me|do not give me) (?:any |more |blunt |harsh |gentle |honest |candid )?(?:negative|positive|critical|criticism|critiques?|comments?|suggestions?|advice|feedback|praise|compliments?|challenges?|pushback|debate|sugarcoating)\b/.test(action)) return true;
    const target=/^(?:(?:tell|show|give) me|mention|say|point out|highlight|name|list|pick out) (.+)$/.exec(action)?.[1];
    if (target && /^(?:just|only|something|one|what (?:works|you like)|where|(?:(?:a|the) )?(?:good|bad|positive|negative|weak|strong|best|worst|main|biggest|strength|weakness|flaw))\b/.test(target)) return true;
    if (/^(?:just|only) (?:the|my|your) [\p{L}-]+(?: [\p{L}-]+){0,2}$/u.test(request)) return true;
    if (/\b(?:only|just)\b/.test(part) &&
        /^(?:(?:positive|negative|critical|constructive) )?(?:comments?|criticism|feedback|suggestions?|thoughts?) (?:on|about|only)\b/.test(target??action)) return true;
  }
  return false;
}

// A draft or pitch can come from someone else's work. A preceding
// attribution to a different work does not change the current subject.
function borrowedWork(line:string,work:{medium?:string;forms:string[]}) {
  const author=/^(.+?) (wrote|drafted|composed|authored|drew|sketched|painted|copied|borrowed) (.+)$/.exec(line);
  const otherAuthor=author && (author[1]!=="i" || /^(?:copied|borrowed)$/.test(author[2]));
  // In "it was painted by Lee", "by Lee" names the author. It
  // cannot become the direct object of "painted".
  const object=/^(.+?) (?:was|is) (?:written|drafted|composed|authored|drawn|sketched|painted) by (?!me$).+$/.exec(line)?.[1] ??
    /^i (?:got|received|copied|borrowed) (.+?) from .+$/.exec(line)?.[1] ??
    /^(.+?) belongs to (?!me$).+$/.exec(line)?.[1] ??
    (!work.medium ? /^(.+?) came from (?!me$|my (?:own )?(?:imagination|experience)$).+$/.exec(line)?.[1] : undefined) ??
    (otherAuthor ? author[3] : undefined) ??
    /^(.+?)(?:(?:'s| is| was) (?:actually )?(?:not (?:mine|my (?:own )?work)|his|hers|theirs|(?:my )?[\p{L}-]+'s|a copy(?: of .+)?|a translation exercise)| (?:isn't|wasn't) mine)$/u.exec(line)?.[1] ??
    /^i (?:didn't|did not) (?:write|draft|compose|author|draw|sketch|paint) (.+)$/.exec(line)?.[1];
  if (!object) return false;
  const name=object.replace(/^(?:an?|my|the|this|that) /,"");
  if (/^(?:it|this|that)$/.test(name)) return true;
  if (work.medium && (/^(?:first )?draft$/.test(name) || name===work.medium || firstDrafts.get(name)?.medium===work.medium)) return true;
  const label=name.replace(/^(?:his|her|their|[\p{L}-]+'s) /u,"");
  return work.forms.includes(label) || reviewForms(label)?.[0]===work.forms[0] || narrowerReview(work.forms[0],label);
}

// The previous turn can limit a review or identify another speaker.
// It cannot establish ownership of a draft or invite a review itself.
export function limitedReview(prior:string,topic:string) {
  const argument=argumentName(topic);
  const subject=currentWork(topic) ?? (argument?.kind==="idea" ? argument : workName(topic));
  for (const part of prior.split(/[.!?;]+/)) {
    const line=part.trim();
    if (subject && borrowedWork(line,subject)) return true;
    if (reviewDirection(line) || /^(?:this|that|it)(?:'s| is) (?:just )?an exercise$/.test(line) ||
        /^(?:we(?:'re| are)|i(?:'m| am)) (?:just |only )?(?:rehearsing|acting|role[- ]?playing)$/.test(line)) return true;
    const work=/^(?:this|that|it)(?:'s| is) (?:my [\p{L}-]+'s|her|his|their) (.+)$/u.exec(line)?.[1] ??
      /^(?:this|that|the next|the) (.+) is (?:an? )?(?:quote|quotation|example|script)$/.exec(line)?.[1];
    if (work && (topic===work || topic===reviewForms(work)?.[0] || narrowerReview(topic,work))) return true;
  }
  return /\b(?:the|my|these|this) next (?:lines?|sentences?|questions?|messages?) (?:is|are) (?:an? )?(?:quote|quotation|example|script)\b/.test(prior) ||
    /\b(?:this|that|it)(?:'s| is) (?:my [\p{L}-]+'s|her|his|their) (?:assignment|sketch|writing|draft|work)\b/u.test(prior) ||
    /\b(?:only |just )(?:grammar|spelling|punctuation|colou?rs?|shading|line edits?)\b|\b(?:grammar|spelling|punctuation|colou?rs?|shading|line edits?)(?: fixes| corrections| tips)? only\b/.test(prior);
}

export function reviewMatch(rule:SupportRule,review:Review|undefined) {
  // A presentation without an explicit invitation can carry a gentle
  // tone requested for that event. It cannot invite a critique.
  if (review?.sharedDraft) return rule.trigger==="feedback" && rule.presented && rule.topic===review.topic &&
    (rule.style==="gentle" || rule.style==="brief_gentle") ? 3 : 0;
  // Presenting a proposal without a question can only activate a
  // request to challenge that particular kind of proposal.
  if (review?.proposal && (!rule.presented || rule.style!=="challenge")) return 0;
  // Merely predicting success doesn't tell us what the user proposes.
  if (review?.topic.startsWith(certain) && !rule.topic?.startsWith(certain)) return 0;
  // The specific creative actions require a complete, present invitation
  // to evaluate the owner's own work. Do not fall back to a topic match.
  if (creativeStyle(rule.style)) {
    if (rule.trigger!=="feedback" || !rule.topic || !review) return 0;
    const medium=creativeTopic(rule.topic);
    return medium===review.topic || medium==="sketch" && narrowerReview(review.topic,rule.topic) ? 3 : 0;
  }
  if (rule.trigger!=="feedback" || !rule.topic) return;
  const label=reviewForms(rule.topic)?.[0];
  // Other kinds of work use ordinary feedback matching. A recognized
  // label requires an attributed request for review of that work.
  if (!review) return label || creativeTopic(rule.topic) || rule.topic.startsWith("saving:") ? 0 : undefined;
  // A particular kind of work is already more specific than feedback
  // in general. The shared resolver handles a further qualifier.
  if (review.topic!==(label??creativeTopic(rule.topic)??rule.topic) && !narrowerReview(review.topic,rule.topic)) return 0;
  return review.proposal && label==="plan" ? 2 : 3;
}
