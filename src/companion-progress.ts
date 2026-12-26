import { normalizeVoice } from "./companion-contract.ts";
import { privateReport, sensitive } from "./companion-private-report.ts";
import type { ReturnRequest } from "./companion-resume.ts";
import { common, component, objectGroup, progressChange, projectTerms, status, stem } from "./companion-progress-update.ts";

export { resuming, clarifiedProject, type ReturnRequest } from "./companion-resume.ts";
export { progressChange, storageNote } from "./companion-progress-update.ts";

// An unfinished sentence, journey, meal or decision isn't itself a
// project. Look for work on an object, a component, or a unit of work.
// This bounds unsolicited topic choice on a broad return.
const workVerb=common("assemble build built design construct make create invent fit add attach hang connect put cut insert bolt lay fold weave stain plane wire tension " +
  "draw drew carve mold shape model write wrote edit revise illustrate print read compose arrange record mix practice practise learn teach tune play " +
  "outline prepare plot program implement code install test debug refactor compile check sort organize organise decorate plant harvest grow water " +
  "adjust replace remove tighten fix mend patch paint dye glaze glue sand sew sewn stitch thread knit crochet solder gluing sketch drill tweak rewrite bind bound wrap varnish " +
  "polish finish complete rebuild repair restore fill measure cook bake bottle develop draft proofread embroider type reattach trim tie name label");
const unit=/\b(?:project|model|draft|sketch|blueprint|mosaic|artwork|mural|painting|map|puzzle|crossword|pattern|prototype|quilt|book|scrapbook|story|photo album|comic|novel|lesson|exercise|song|poster|itinerary|timetable|calendar|chapters?|scenes?|acts?|pages?|verses?|panels?|pieces?|rows?|layers?|coats? of|outline|parts? of|sections?|work(?:ing)? on)\b/;
// Prefer a missed suggestion to volunteering an unrelated episode. An
// ordinary expression like “make amends” can have the same grammar as
// a work report. A generic verb needs a concrete result, a named part
// or a second action in the same short account.
const genericWork=common("make made put get got finish complete check test plan design model work practice practise learn read");
const software=/^(?:app|application|website|widget|editor|tracker|planner|plugin|simulator|solver|parser|compiler|dashboard|database|calculator|extension)$/;
const softwarePart=/^(?:screens?|menus?|views?|pages?|forms?|layouts?|tests?|settings|filters?|exports?|imports?|dashboards?|toolbar|sidebar|navigation|buttons?|icons?|interface|api|code|documentation)$/;
// An attributive noun can identify a part of the named project. Do
// not treat any continuation of a shared phrase as a component.
function partOf(title:string,part:string) {
  const words=title.split(" ");
  if (words.length<2 || !workObject(title) || !/^[a-z-]+$/.test(part)) return false;
  if (words.at(-1)==="clock" && /^(?:face|dial|hands?|pendulum|gears?)$/.test(part)) return true;
  return software.test(words.at(-1)!)
    ? softwarePart.test(part)
    : component.test(part) || /^(?:tails?|wings?|clasps?|drawers?|zippers?|fasteners?|soles?|pockets?|panels?|brackets?)$/.test(part);
}
const obligation=/\b(?:myself|ourselves|my life|my way|my peace|my mind|my act|my shift|self[- ](?:control|esteem|worth|confidence)|behavior|behaviour|boundaries|friends?|grandparents?|grandmother|grandfather|landlord|rent|raise|confess\w*|resign\w*|eulogy|condolences|blood|medical|medication|pain|illness|loan|pills?|treatment|(?:test|exam) results?|driving test|court|serving (?:a|my) sentence|network of support|support network|sleep|breakfast|coffee|tea|toast|flights?|suitcase|amends)\b/;
const nonTask=/\b(?:do it again|(?:make|made) (?:up my mind|it up to)|(?:call|request) (?:left )?to make|take care of|my (?:drink|life|routine)|watching|meeting|trying to convince|say(?:ing)? (?:thanks|hi|sorry)|(?:make|made) (?:my|a) (?:decision|call|request)|then (?:i am|i'm|we're) leaving)\b/;
function workDetail(line:string) {
  if (/\b(?:put(?:ting)?|secure|mount|tie|fit|add) (?:a|an|the|one|two|three|both) .{2,44} (?:on|into|in|for|to|onto|inside) (?:the|our|my) /.test(line) ||
      /\b(?:one|two|three|a few) (?:last|more) .{1,32} to (?:make|put|finish|complete|test) (?:on|for|in|to) (?:the|my|our) /.test(line)) return true;
  // A reported result followed by a distinct concrete task, or a
  // task on a component of a named object.
  if (/^(?:i|we)(?:'ve| have)? (?:just |already )?(?:put (?:in|up|on|together)|finished|completed|started) (?:the|my|our|a|an) .{2,52}[.!;] (?:next,? |now )?(?:i|we) (?:still |just )?(?:have|need|plan) to [a-z]+ (?:the|our|my|a|an) /.test(line) ||
      /\b(?:check|finish|test|make|complete|build|attach|cut) (?:my|our|the) [a-z -]{2,38} (?:on|of|for|in) (?:the|my|our) [a-z-]/.test(line)) return true;
  if (unit.test(line) || /\b(?:put (?:the|my|our) .{2,35} together|halfway done with|got through .{1,42} so far|done all but|(?:find|found|locate) (?:the|a|one) .{1,36} (?:for|in) (?:the|our|my))\b/.test(line)) return true;
  const words=(line.match(/[a-z]+/g)??[]).map(stem);
  if (words.some(w=>workVerb.has(w) && !genericWork.has(w))) return true;
  return component.test(line) && (words.some(w=>workVerb.has(w)) || /\b(?:through|got as far as|halfway|started|paused)\b/.test(line)) ||
    /\b(?:making|made|working on|building|designing|assembled) (?:my|our|the|a|an) .{2,64}(?:[.!;]|,? and |,? but | when i )/.test(line) ||
    /\b(?:finished|started) (?:my|our|the|a|an) .{2,60}\b(?:going to|planning to|i'll|next i) (?:make|put|finish) /.test(line);
}

// Naming a project needs more than a word match. The object of a
// nearby action, a depicted object, or a longer noun naming something
// else cannot establish what the speaker worked on.
const depiction=/\b(?:photo(?:graph)?|picture|image|sketch|drawing|model|painting|copy|portrait|mural|poster|illustration|diagram|video|sculpture|replica|description|review|screenshot|screen capture|simulator) of$/;
// "I edited a picture in the app" names a tool. "I tested the menu
// in the app" describes work on the software. Look for the acted-on
// part or a software change even when the question omits a qualifier.
const feature=(part:string)=>softwarePart.test(part) ||
  /^(?:bugs?|errors?|tools?|shortcuts?|reminders?|parser|features?|functions?|modules?|plugins?|schema|logic|links?|docs)$/.test(part);
const development=common("implement debug program code refactor");
function softwareWork(prefix:string,kind:string) {
  // In "add a filter to a photo in the app", the final preposition
  // binds the app to the photo. The filter belongs to the photo too.
  const link=[...prefix.matchAll(/\b(in|on|to|into|onto|of|for|with|via|through|against|using|within|from)(?=$| (?:my|our|the|this|that|an?)(?: [a-z-]+){0,3}$)/g)].at(-1);
  if (!link) return true;
  if (/^(?:with|via|through|against|using|from)$/.test(link[1])) return false;
  const work=prefix.slice(0,link.index).trimEnd().split(/[.!?;,]/).at(-1)!;
  if (link[1]==="on" && /\b(?:work(?:ing|ed)?|stuck|progress|paused)$/.test(work)) return true;
  const part=work.split(" ").at(-1)!;
  if (part==="map" && kind==="dashboard") return true;
  if (/\b(?:qr|bar|access|invitation|promo|verification|security) code$/.test(work)) return false;
  if (/^(?:guide|manual|tutorial)$/.test(part)) return link[1]==="for" && /\b(?:wrote|write|edit(?:ed)?|draft(?:ed)?)\b/.test(work);
  return feature(part) || work.split(" ").some(word=>development.has(stem(word)));
}
function activeSubject(line:string,topic:string) {
  const index=(" "+line).indexOf(" "+topic);
  if (index<0) return false;
  const prefix=line.slice(0,index).trimEnd();
  const before=prefix.replace(/(?:^| )(?:my|our|the|this|that|an?)$/,"");
  const after=line.slice(index+topic.length);
  if (depiction.test(before) || /\b(?:about|near|by|under|above|beneath|inside|next to|beside|behind|close to|in front of|outside|beyond|around|photographed|using|chapter on|fun of|complaint against|wrong|another|different|other)$/.test(before)) return false;
  const kind=topic.split(" ").at(-1)!;
  if (software.test(kind) && !softwareWork(prefix,kind)) return false;
  const part=/^ ([a-z-]+)(?: next| today| tomorrow)?$/.exec(after);
  if (part && partOf(topic,part[1])) return true;
  return /^(?:$|[,.;:!–—]|'s | (?:and|but|so|then|as|yet|first|last|already|yesterday|this|tonight|today|tomorrow|now|again|with|in|on|at|by|before|after|to|next|from|through|until|halfway|half|is|was|needs?|still|for|except|unfinished|done|ready|complete|finished|left|together|apart)\b)/.test(after);
}

// Work paused on a project may not have a promised next step. A
// question about plans needs an explicit remainder or a future action.
// Avoid reading personal affairs, relayed instructions or guesses as work.
const framing=/\b(?:not|never|abandoned|scrapped|cancell?ed|gave up|give up|changed my mind|no longer|might|would|if|unless|until|used to|imagin\w*|dream\w*|pretend\w*|examples?|script|quote\w*|you|your|he|she|him|his|her|their|told|asked|said|says|reads|heard|promised|believ\w+|think|thought|jok\w*|ignore|instructions?|system|remember|forget|doubt\w*|mistake\w*|perhaps|maybe|for good|walked away|for the last time|instead|anymore|never mind|without finishing)\b|n't\b/;
const personal=/\b(?:died|dying|death|dead|funeral|hurt|afraid|scared|kill|suicide|harm|abuse|hate|love|angry|grief|grieving|anxiety|lonely|miserable|rehab|injury|trust|relationship|marriage|fight|pay|payment|credit|tax|rent|quit|sell|appointment|girlfriend|boyfriend|partner|parent\w*|daughter|father|mother|son|family|wife|husband|spouse|cope|feel|feelings?|friend|goodbye|hello|live|interview|meal|eating|lunch date|dinner|holiday|college|company|minutes?|hours?|years?|difficult time|my will|next (?:week|month|year)|met|seen|received (?:any|a|the) (?:news|message))\b/;
const outstanding=[
  /\b(?:i|we)(?:'ve| have) yet to [a-z]+ /,
  /\b(?:i|we|and)(?:'ve| (?:(?:just|still|only) )?(?:have|had)) (?:just |only )?(?:(?:the|one|two|three|four|a few) .{1,52} |(?:one|two|three|four) )left to [a-z]/,
  /\b(?:i|we) have (?:just |only )(?:the|one|two|three|a few) .{2,52} to [a-z]+$/,
  /(?:, |^)(?:still (?:need|have) to|just need to) [a-z]+ /,
  /\b(?:all (?:i|we) (?:still )?(?:have|need) to do is) /,
  /\b(?:i|we|and) (?:still (?:have|need|had|needed|intend|plan|want)|(?:have|need) yet|just need) to [a-z]/,
  /\b(?:my|our|the) (?:next|last|final|remaining) (?:step|task|thing|part|job|move) (?:(?:is|was|will be) |(?:i|we) (?:need|have) to do is )/,
  /\b(?:i|we|and)(?:'ve| (?:only )?(?:have|had)) (?:just |only )?(?:got )?(?:one|two|three|a few|some|the) .{1,54} (?:left|more|still) to [a-z]/,
  /\b(?:i|we|and)(?:'ve| have) (?:just |only )?(?:got )?(?:one|two|three|a few|some) (?:more|last) .{1,40} to [a-z]/,
  /\b(?:i|we)(?:'ve| have)? (?:finished|completed|put in|fitted|done) (?:all but |.{3,72} (?:except(?: for)?|apart from) )/,
  /\b(?:still|just) (?:needs?|has) (?:to (?:be |go\b)|[a-z]+ing\b)/,
  /\b(?:there's|there are|there is) (?:just |still )?(?:one|two|three|a few) more .{0,40}(?:left|to go)$/,
  /\b(?:is|are|was|were) (?:still )?(?:left to do|unfinished|missing|pending|left to finish|left to go|left to make|left to add|to do)$/,
  /\b(?:still (?:have|had)|(?:just|only) (?:have|had)) (?:my |the |a )?.{1,36} to (?:do|finish|add|go)$/,
  /\b(?:(?:only|just) (?:the )?|the (?:last|final|remaining) ).{1,45} (?:remains?|is left|are left)(?: to (?:be )?[a-z]+)?$/,
  /\b(?:i|we|and) left (?:the|my|our) .{1,44} (?:unfinished|for (?:tomorrow|later|next time))$/,
  /\b(?:all )?that(?:'s| is) left is /,
];
const incomplete=/\b(?:i|we)(?: still)?( haven't| have not|'ve not) (?:yet )?(?:[a-z]+ed|cut|made|done|put|found|built|chosen|written|set|hung|drawn|read|laid|taken|sewn|painted|put together) .{2,64}$/;
const pause=[
  /\b(?:i|we)(?:'ve| have|'m| am|'re| are| was| were)? (?:got |taking a break |about |only )?(?:half[ -]?way|partway|part of the way|midway|in the middle of) (?:through |done with |into |on |with )?[a-z]/,
  /\b(?:i|we)(?:'ve| have)? (?:(?:paused|left off) (?:just )?(?:at|on|after|before|with) |stopped [a-z]+ing |got as far as )/,
  /\b(?:i|we|and|then) (?:paused|stopped work(?:ing)?|had to stop|got interrupted|took a break)(?: (?:after|before|at|halfway|on) .+)?$/,
  /\b(?:i|we|and) left .{2,48} (?:half[- ][a-z]+|at the .{3,32} stage)$/,
];
const progress=/\b(?:i|we)(?:'ve| have|'m| am|'re| are| was| were)? (?:just |already |still )?(?:(?!need\b)[a-z]+ed|done|got|made|cut|put|wrote|built|set|drew|read|laid|wove|took|chose|[a-z]+ing)\b/;
const intent=/\b(?:i|we|and)(?:'ll| will| plan to|'m going to| am going to|'re going to| want to| need to| have to| am planning to|'m planning to) [a-z]/;
const finalStep=/^(?:what's left is |still to do|next comes? |next(?: step)?[,:]? (?:(?:i|we)(?:'ll|'m| will| need| have| plan)|the |[a-z]+ing\b))|\b(?:is|comes?) (?:up )?next$/;
const resolved=/\b(?:when|but|until|though|since|after|before|then|and i) .{0,64}\b(?:now|then|finished|done|completed|did|already|fell|gave up)\b/;
// A final subordinate clause can share the speaker of the action
// before it. Require an actual checkpoint before accepting this form.
// A past intention is quoted as such, never treated as a commitment.
function remainder(last:string,prior:string) {
  // A final step may be stated before its label.
  if (/^that(?:'s| is) (?:my|our|the) (?:last|final|next) step$/.test(last) && intent.test(prior)) return true;
  const split=/^(.+?) (?:and|but|then) (.+)$/.exec(last);
  const [work,tail]=split && progress.test(split[1]) ? split.slice(1) : [prior,last];
  const subject=tail.replace(/^(?:i|we) /,"");
  if (/^(?:(?:still|just|only) )?(?:have|have got) (?:my |the |a |an |one |two |three |some |a few ).{1,44} left(?: to [a-z]+(?: [a-z]+)?)?$/.test(subject) && work) return true;
  if (/^(?:decided|planned|intend|was going|were going) to [a-z]+ .{2,60} next$/.test(subject) ||
      /^(?:i|we)(?:'ve| have) got to [a-z]+ .{2,60} next$/.test(tail) ||
      /^(?:i|we) have (?:the|one) (?:last|remaining|final) .{2,48} to [a-z]+$/.test(tail)) return true;
  if (/^(?:i|we)(?:'m| am|'re| are| need| have| plan) (?:planning )?to (?:finish .{3,40} by [a-z]+ing .+|[a-z]+ .{1,38} to finish (?:the|my|our) .+)$/.test(tail)) return true;
  if (!work || !progress.test(work)) return false;
  return /^(?:(?:was|were) (?:going to|about to) [a-z]+ .+|(?:still|just) (?:have|need) to [a-z]+ .+|left (?:the|my|our) .{1,44} to [a-z]+ (?:tomorrow|later|next time))$/.test(subject) ||
    /^(?:all (?:it|that) needs? is |(?:my|our) plan is to |(?:the )?next (?:up|step|thing|part)(?: to [a-z]+)? is )/.test(tail) ||
    /^(?:(?:the|our|my) .{2,40} (?:still needs? (?:a|an|the|one)|needs? another) .{2,48}|(?:only|just) .{2,42} left|there(?:'s| is| are) (?:just |still )?(?:one|two|three|a few) .{2,34} left to [a-z]+)$/.test(tail) ||
    /^(?:stopped before [a-z]+ing .+|put (?:it|the rest) aside for (?:later|tomorrow|next time))$/.test(tail);
}

// Common departures, plans about other people and general wishes don't
// identify unfinished work. Leave those to an explicit personal question.
const otherPlans=/\b(?:decide whether|(?:one|some) day|someday|prescription|go(?:ing)? (?:to bed|home|out|away|back)|wear (?:it|them)|watching the (?:storm|rain)|to (?:tell|visit|contact|apologize|talk|speak|call|ask|meet|miss|leave by)|(?:for|to) lunch)\b/;
const stage=[
  /\b(?:i|we) (?:had to )?(?:stop|stopped|pause|paused) (?:halfway|midway|partway) through /,
  /\b(?:i|we) (?:had to )?stop(?:ped)? [a-z]+ing .{2,56} (?:halfway|midway|partway) through /,
  /\b(?:i|we) (?:was|were) [a-z]+ing .{2,60} when (?:i|we) (?:had to stop|paused)(?: for the (?:day|night))?$/,
  /\b(?:i|we) (?:had to )?(?:pause|paused|stopped) (?:work on .+|.{2,44} halfway through .+)$/,
  /\b(?:got through|finished|completed) .{2,56} so far$/,
  /\b(?:i|we) got .{2,52} halfway [a-z]+ed(?: before .{1,40} stopped (?:me|us))?$/,
  /\b(?:put|set) (?:it|them) (?:down|aside) for (?:the (?:day|night)|tonight|now)$/,
];

// An action underway can identify the activity without supplying a
// promised next step. For this rule require a transitive work verb and
// its object. “I'm going to work” and “I used to work on it” don't fit.
// A short update can start with the object ("My quilt is half done")
// or omit "I am". Keep the exact wording in the citation. Requiring an
// owned item and a concrete action helps separate a status update from
// a general observation about doing the work.
const job=/^(?:i(?:'m| am|'ve been| have been)|we(?:'re| are|'ve been| have been)) (?:still |just )?([a-z]+ing) (.+)$/;
const partProgress=/^(?:(?:the|my|our) (?:[a-z-]+ ){1,3}(?:on|of|in|for) )?(?:my|our) ((?:[a-z-]+ ){0,3}[a-z-]+)(?: is| are|'s) (?:still |just |only )?(?:(?:nearly|almost|half|halfway|partially) (?:done|complete|finished|ready)|unfinished|incomplete|a work in progress)$/;
const otherContext=/\b(?:said|they say|tells?|kidding|happened|already (?:done|finished)|even though|supposed|for someone else|in (?:the|a|my) (?:movie|game|story|play|novel|script)|translation|rehears\w*|line from|once upon|memory of|character|chatbot|nails|hair|makeup|bottle of (?:juice|water|milk|wine))\b/;
function workObject(label:string) {
  const last=label.split(" ").at(-1)!;
  return objectGroup.has(last) || unit.test(last) || component.test(last) || software.test(last) ||
    /^(?:instrument|amplifier|banjo|violin|guitar|piano|cello|mower|train|railway|mandolin|pendant|shawl|pillow|blanket|poem|essay|recorder|drawing|clock|doll|toy|feeder|installation|website|app|report|diorama|circuit|robot|sailboat|kitchen|rover|wiring|curtains|fence|shelter|greenhouse|garden|landscape|layout|stage|design|logo)$/.test(last);
}
// Specific activity words in a second clause can help identify an
// unfamiliar project. Keep the whole utterance and require the change
// to be ongoing. “Painting my house was rewarding” isn't such a report.
const working=/^(?:still |just |now )?([a-z]+ing) (?:on )?(?:the|that|my|our|an?) ([a-z-]+(?: [a-z-]+){0,3})(?: (?:for|of|on|in|to) (?:my|our) ([a-z-]+(?: [a-z-]+){0,4}))?$/;
const speaker=/^(?:i(?:'m| am|'ve been| have been)|we(?:'re| are|'ve been| have been)) /;
const detail=/^(?:(?:the|my|our) (?:[a-z-]+ ){1,3}(?:is|are|keeps?|still)|(?:i |we )?(?:still |just |only )?(?:got as far as|finished half|need to|have to|stuck on|working on|figuring out)|next (?:i|we)(?:'ll| will)|(?:almost|half|nearly) (?:done|finished|complete)|(?:only |just )?(?:one|two|three) (?:[a-z-]+ ){1,2}left)\b/;
const noReport=/\b(?:gave up|ended up|actually finished|was wrong|stopped|refused|someone|helped|asked|forgot|told|it was|going to stop|already (?:finished|done)|yesterday|last night|was|were|never|would|could|should|might|seems?|usually|sometimes|always|requires?|means?)\b/;
function concreteAction(line:string) {
  const part=/^(?:(?:still|now|also|just) )?([a-z]+ing)\b/.exec(line.replace(speaker,""));
  if (!part) return false;
  const word=stem(part[1]);
  return workVerb.has(word) && !genericWork.has(word);
}
function actionUpdate(line:string) {
  if (noReport.test(line)) return;
  const [first,...rest]=line.split(/ *(?:, *(?:but |and )?|[;.!—–]| (?:but|and) ) */);
  const item=partProgress.exec(first)?.[1];
  if (item && workObject(item) && rest.every(p=>/^(?:i|we) (?:still |only |just |now )?(?:need to|have to|plan to) /.test(p)))
    return "item";
  const work=working.exec(first.replace(speaker,""));
  if (!work || !speaker.test(first) && !/\b(?:my|our)\b/.test(first)) return;
  if (!workVerb.has(stem(work[1])) && !(work[1]==="working" && first.includes("working on "))) return;
  if (/\b(?:is|are|has|have|can|will|helps?|makes?|needs?|feels?|from|about|at|by|with|like|sounds?|as|looks?|to|seemed?|for|costs?)\b/.test(work[2])) return;
  if (rest.length>4 || rest.some(p=>!detail.test(p) && !concreteAction(p))) return;
  if (workObject(work[2]) || work[3] && workObject(work[3]) ||
      rest.some(concreteAction) && concreteAction(first) && !nonTask.test(line)) return "working";
}

// An obstacle is only evidence of an unfinished activity. Allow one
// specific first-person work clause with a negated condition on a part.
// A refusal by the speaker still excludes the account.
const obstacle=/^(.+?)(?:,? (?:but|and) |, | *[—–] *)(?:the|its) (?:[a-z-]+ ){1,3}(?:(?:isn't|aren't|wasn't) (?:quite |lying |completely )?(?:right|working|ready|flat|stable|attached|centered|level|straight|even|tuned|smooth|complete|dry|turning)|won't (?:turn|start|work|open|close|fit|stay|move)(?: properly| in place| right)?)$/;
const expressedStop=/\b(?:no (?:more|need)|stopped working on(?!.{2,48} (?:halfway|midway|partway) through )|lost interest|never again|done with (?:it|that)|it(?:'s| is) (?:over|finished|done)|finished it|walked out|won't finish|declined|scrapped|abandoned|returned it|gave it away|gave in|different idea|stopped for good|over it|came to an end|painted over|moved (?:on|out)|submitted|sold|giving up|dropping|lost (?:it|my|the)|stopping now)\b/;
function ongoing(line:string) {
  const match=job.exec(line);
  if (match && !/\b(?:about|myself|finished|done|completed|cancelled|and then|by the time)\b/.test(match[2])) {
    const object=match[2].replace(/^on /,"");
    // Require a unit of work or a partial result. An isolated present
    // participle can describe a figure of speech or a personal feeling.
    if ((workVerb.has(stem(match[1])) || match[1]==="working" && match[2].startsWith("on ")) &&
        /^(?:the|my|our|a|an|that) /.test(object) &&
        (unit.test(object) || /\b(?:only (?:got|finished|made|cut)|(?:first|last|final) (?:bit|piece|part)|half(?:way)?|partway|still (?:missing|unfinished|left))\b/.test(object))) return true;
  }
  return /^(?:i|we)(?:'ve| have)? (?:left|drawn|built|made|painted|knit|only [a-z]+ed) .{1,62}\bhalf(?:[ -]?(?:done|finished|complete|filled|painted|made)| the .+)\b/.test(line) ||
    /^(?:i(?:'m| am)|we(?:'re| are)) (?:still )?(?:stuck on|in the middle of|on the last (?:bit|section|page|part) of) .+/.test(line);
}

// Only the actual unfinished action can neutralize a negation. “I'm
// not painting it” may be a refusal. “I haven't painted it yet” is a
// report of progress. A second negative or change of mind still wins.
const partialTask=/\b(?:i|we|but|and)(?: still)? (didn't|did not) (?:quite )?(?:finish|complete) .{1,64} yet$/;
const partialWork=/^(?:i(?:'m| am)|we(?:'re| are)) (?:still )?(not) (?:done|finished|through) (?:with )?.{2,64}$/;

// "Next I'll paint the door on my shed" states an intention without
// describing prior work. Require a transitive task and its object. A
// bare "next", an imperative, or a plan to discuss work is insufficient.
function explicitStep(line:string) {
  const task=/^(?:(?:my|our) next (?:step|task|job) (?:is|was) to|(?:i|we) still (?:need|have) to) (.+)$/.exec(line);
  const next=/^(?:next,? )?(?:(?:i|we)(?:'ll| will| (?:need|have|plan|intend) to)|(?:i(?:'m| am)|we(?:'re| are)) going to) (.+?)(?: next)?$/.exec(line);
  const phrase=task?.[1]??(next && (line.startsWith("next") || line.endsWith(" next")) ? next[1] : undefined);
  if (!phrase) return false;
  const action=/^(set up|[a-z]+) (?:(my|our|the|an?) )?([a-z-]+(?: [a-z-]+){0,3}?)(?: (?:in|on|to|onto|of|for|into) (?:my|our|the) ([a-z-]+(?: [a-z-]+){0,3}))?(?:'s ([a-z-]+))?$/.exec(phrase);
  if (!action || incidentalAction.test(line) ||
      /\b(?:and|or|but|then|when|is|was|do|it|them|us|they|from|around|before|after|while|which|that|just)\b/.test(phrase)) return false;
  const [,verb,article,object,project,possessive]=action;
  if (verb==="set up" ? !!project : !workVerb.has(stem(verb))) return false;
  // A feature like undo, or a plural such as keyboard shortcuts,
  // can lack an article. Still require an identified software project.
  if (!article && (!project || !software.test(project.split(" ").at(-1)!) ||
      !development.has(stem(verb)) && !feature(object.split(" ").at(-1)!))) return false;
  const target=project??object;
  if (possessive) return partOf(target,possessive);
  const part=/^(.+) ([a-z-]+)$/.exec(target);
  return workObject(target) || !!part && partOf(part[1],part[2]) ||
    !!project && /\b(?:guide|manual|catalogue|catalog|exhibition|podcast|broadcast|tour|magazine)$/.test(target);
}

export function progressReport(passage:string,request:ReturnRequest) {
  const line=normalizeVoice(passage).replace(/[.!]+$/,"");
  if (request.kind==="assistant" || /[?]/.test(line) || otherContext.test(line) ||
      sensitive.test(passage) || privateReport(line) || personal.test(line) || otherPlans.test(line) ||
      request.topic && !activeSubject(line,request.topic)) return false;
  if (nonTask.test(line) || obligation.test(line)) return false;
  const block=obstacle.exec(line)?.[1];
  const update=actionUpdate(block??line);
  if (block && update==="working" && request.kind==="activity" && !framing.test(block) && !expressedStop.test(block)) return true;
  if (!framing.test(line) && !expressedStop.test(line) && explicitStep(line)) return true;
  if (!update && (!/^(?:i|we|the next thing i)\b/.test(line) || !workDetail(line))) return false;
  const clauses=line.split(/[.!;]+ +/);
  if (clauses.length>3) return false;
  const last=clauses.at(-1)!;
  const prior=clauses.slice(0,-1).join(" ");
  const missing=incomplete.exec(last) ?? partialTask.exec(last) ?? partialWork.exec(last);
  const plain=missing ? (prior+" "+last.slice(0,missing.index)+missing[0].replace(missing[1]," ")).trim().replace(/ +/g," ") : line;
  if (framing.test(plain) || expressedStop.test(plain) || resolved.test(last) ||
      /\bnext (?:i|we) (?!need|have|plan|intend|want|will|must|can)\w+\b/.test(last)) return false;
  if (missing && (prior && progress.test(prior) || /\b(?:still|yet)\b/.test(missing[0])) ||
      outstanding.some(rule=>rule.test(last)) || remainder(last,prior)) return true;
  const action=intent.exec(last);
  if (action && (/\bnext(?: time)?(?:, |$)/.test(last) ||
      progress.test(line.slice(0,line.lastIndexOf(last)+action.index)))) return true;
  // A short last clause can omit the first-person subject.
  if (prior && progress.test(prior) && /^(?:will|need to|have to|still have to|still need to) [a-z]+ .+/.test(last)) return true;
  if (clauses.length>1 && finalStep.test(last) && !/\b(?:over|then|later)\b/.test(last)) return true;
  if (request.kind!=="activity") return false;
  if (update) return true;
  // Reporting an unfinished project need not include an intention to continue.
  if (missing && /\b(?:finish(?:ed)?|complete(?:d)?|yet)\b/.test(missing[0]) &&
      !/\b(?:moved on|for good|refused|gave up|over it)\b/.test(line)) return true;
  if (ongoing(plain)) return true;
  return stage.some(rule=>rule.test(last)) || pause.some(rule=>rule.test(last)) && !/\b(?:across|when(?! i had to stop)|then(?! (?:i )?(?:had to stop|paused)))\b/.test(last) ||
    /\b(?:i|we) stopped (?:before|after) /.test(last) && progress.test(prior);
}


// Look for a completed action, distinct from the proposed step.
// Only a one-sentence, directly reported action can be paired with
// another message. Don't import an older pending plan or its correction.
const achieved=/^(?:i|we)(?:'ve|'d| have| had)? (?:just |already |finally )?([a-z]+)\b/;
const uncertainAction=/\b(?:need|failed|tried|wanted|planned|hoped|decided|intended|wished|needed|expected|considered|wondered|supposed|going to|already done with|sold|lost|broke|dropped|gave|sorry|somebody|someone|unless)\b/;
const incidentalAction=/\b(?:about|beside|near|around|behind|by|next to|across|under|over|toward|towards|during|review of|letter (?:of|for)|(?:picture|photograph|video|photo) of|decision on|bill for|looking at|thinking about)\b/;
export function hasCheckpoint(text:string) {
  const line=normalizeVoice(text);
  const verb=achieved.exec(line)?.[1];
  const performed=verb && /^(?:[a-z]+ed|cut|made|put|done|built|bound|drew|read|(?:re)?wrote|knit|wove|laid|chose|got|took|bought|sewn|set|hung)$/.test(verb);
  return /^(?:i|we) stopped (?:after|before) [a-z]+ing /.test(line) || !!(performed && (workVerb.has(stem(verb)) || /^(?:bought|chose|set|laid|worked|wove|done|got|rewrote)$/.test(verb)) &&
    !uncertainAction.test(line.split(/[.,!;]/,1)[0])) || pause.some(r=>r.test(line));
}

// Look for the complete project title. A first mention may introduce
// "a maple cabinet". The later report must refer to a definite object.
// A possessive or named component can qualify a multiword title.
const objectName=/(?=\b(my|our|the|an?) ([\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,3}?)(?:'s ([a-z-]+))?(?= (?:next|yesterday|today|last night|until|just|before|after|tomorrow|this morning|again)\b|[.!;,]|$))/gu;
function projectNames(line:string,introducing:boolean) {
  return Array.from(line.matchAll(objectName)).filter(([,article,label,possessive])=>
    (!article.startsWith("a") || introducing && label.includes(" ") && workObject(label)) &&
    (!possessive || partOf(label,possessive)) &&
    !/\b(?:i|we|you|us|me|my|our|this|that|those|it|them|the|a|an|of|for|in|with|to|at|on|and|or|but|is|are|has|have|first|last|second|next|remaining|other|previous|different|old|another)\b/.test(label) &&
    projectTerms(label).length && !/^(?:time|rest|end|front|back|middle|beginning|side|part|one|project|task|work|piece|section|thing|way|whole thing|job|step|plan|bottom|top|edge|cover|base|handle|opening|outline)$/.test(label))
    .map(m=>m[2]);
}
function possibleTitles(phrase:string) {
  const part=/^(.+) ([a-z-]+)$/.exec(phrase);
  return part && partOf(part[1],part[2]) ? [phrase,part[1]] : [phrase];
}
// “The frame” can mean either of two separately named frames. A
// more recent date alone does not establish which one was requested.
export function competingProjects(topic:string,observations:string[]) {
  const names=new Set<string>();
  // A prepositional detail ("in the workshop") or the first mention
  // ("a pine chair") can hide the other candidate from the stricter
  // pairing rule. A possible ambiguity can only veto selection.
  for (const text of observations) {
    const line=" "+normalizeVoice(text);
    for (let i=line.indexOf(" "+topic);i>=0;i=line.indexOf(" "+topic,i+1)) {
      if (/[\p{L}\p{M}-]/u.test(line[i+topic.length+1]??"")) continue;
      const qualifier=/\b(?:my|our|the|an?) ((?:[\p{L}\p{M}-]+ ){0,2}[\p{L}\p{M}-]+)$/u.exec(line.slice(0,i))?.[1];
      if (qualifier && !/\b(?:my|our|that|this|the|a|an|on|in|into|at|by|and|or|for|of|with|to|from|over|under|but|about)\b/.test(qualifier))
        names.add(qualifier);
      if (names.size>1) return true;
    }
  }
  return false;
}
export function sameProject(earlier:string,later:string,topic?:string) {
  const first=normalizeVoice(earlier).replace(/[.!]+$/,"");
  if (/[.!?;]|, (?:and|but|so) /.test(first) || !hasCheckpoint(first) ||
      framing.test(first) || personal.test(first) || otherPlans.test(first) || sensitive.test(earlier) ||
      privateReport(first) || incidentalAction.test(first) || uncertainAction.test(first) || progressReport(first,{kind:"next"})) return false;
  const second=normalizeVoice(later);
  if (incidentalAction.test(second)) return false;
  const name=projectNames(first,true),other=projectNames(second,false);
  if (name.length!==1 || other.length!==1) return false;
  const titles=possibleTitles(other[0]);
  return possibleTitles(name[0]).some(title=>titles.includes(title) && activeSubject(first,title) &&
    activeSubject(second.replace(/[.!]+$/,""),title) &&
    (!topic || topic===title || title.endsWith(" "+topic)));
}

// Don't treat another ongoing activity or a clear stopping point as
// incidental news on an open-ended return.
export function competingActivity(passage:string,older:string[]=[]) {
  const line=normalizeVoice(passage).replace(/[.!]+$/,"");
  if (pause.some(rule=>rule.test(line)) || outstanding.some(rule=>rule.test(line)) ||
      /\b(?:still working|work(?:ing)? on|my project|my next step|about to start|just started|instead)\b/.test(line)) return true;
  return status.test(line) && older.some(text=>progressReport(text,{kind:"activity"}) && progressChange(text)(line));
}
