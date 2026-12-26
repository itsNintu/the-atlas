import { normalizeVoice } from "./companion-contract.ts";
import { withoutAgentAddress } from "./companion-cues.ts";

export type ReturnRequest = { kind:"activity"|"next"|"assistant"; topic?:string; clarified?:true; both?:true };

// Keep the whole request. Trimming arbitrary clauses could discard the
// actual task, a privacy request or a speaker change.
const opening=/^(?:ok(?:ay)?|right(?: then)?|so|hang on|hey|hello|hi|well|i(?:'m| am) (?:finally )?back(?: now| again)?|i(?:'m| am) here again|back(?: again| to it)?|i lost (?:my (?:place|train of thought)|track)|i(?:'m| am) ready to (?:carry on|resume|continue|start again)|let's get back to it)[.,!–— -]+/;
const recall=/^(?:(?:(?:can|could|would) you (?:please )?)?(?:remind me(?: again)?|tell me|bring me up to speed on|(?:refresh|jog) my memory(?: on)?|remember)|do you (?:remember|recall)|i (?:forgot|forget|can(?:not|'t) remember)|please)[?,:]? /;
const carry=/^(?:(?:(?:can|could|shall|should) we|(?:can|could) (?:i|you)|let's|i(?:'d like| want) to) )?(?:(?:pick (?:this |it |things )?(?:back )?up|continue|carry on|resume|start again) (?:from )?|(?:go back|return|get back) to )/;
const previous=/,? (?:last time(?: we (?:spoke|talked|chatted))?|before (?:the break|(?:i|we) (?:left|paused|stopped))|when (?:we (?:last )?(?:stopped|paused|spoke|talked|chatted)|i (?:stopped|paused|left))|before|before (?:i|we) (?:went offline|stopped working on it)|again|please)$/;
const noun=/^(?:my |our |the |that )?([\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,4})$/u;

// A question about the assistant's work cannot be answered with the
// person's own plans. “Where was I?” can ask about a location. Questions
// about doing something next need to be about an earlier intention.
function purpose(q:string,topic=false):ReturnRequest["kind"]|undefined {
  // "What's next?" invites advice. Look instead for a previous step,
  // explicit progress or something the speaker has already said.
  if (topic && (/^how (?:far (?:along )?(?:am i|are we)|far (?:have (?:i|we)|(?:i|we)(?:'ve| have)) (?:got|gotten|come)|much (?:progress )?(?:have|had|did) (?:i|we) (?:made|make|done|finished|completed))$/.test(q) ||
      /^(?:what|which) (?:stage|part|step|point) (?:(?:am i|are we|was i|were we) (?:at|on|up to)|(?:did|have) (?:we|i) (?:reach|reached|hit|get to))$/.test(q) ||
      /^what (?:is|was) (?:the|my|our) (?:current |last |latest )?(?:progress|status|checkpoint|stopping point)(?: so far)?$/.test(q) ||
      /^(?:any |what(?:'s| is| was) the (?:last |latest )?)updates?$/.test(q))) return "activity";
  if (/^(?:where (?:did (?:we|i) (?:last |finally )?(?:leave off|pause|stop)|(?:we|i) (?:last )?(?:paused|stopped)|(?:i was|we were) up to)|(?:what|which) (?:was|is) the last (?:task|project|activity|thing) (?:we were|i was) (?:working on|doing)|what (?:were we|was i) working on (?:earlier|most recently)|did (?:we|i) (?:leave (?:a|any) (?:project|task|work|job) (?:hanging|unfinished|open)|have a (?:project|task|plan) (?:we|i|that got) paused))$/.test(q)) return "activity";
  if (/^(?:what (?:is|was) (?:still )?(?:pending|left over|to be done|to finish|left for (?:next time|later))|(?:what|which) (?:steps?|parts?|tasks?) (?:were|was|are|is) (?:still )?(?:unfinished|pending|remaining|left)(?: to do)?|what (?:still )?(?:remains?|needs?|needed) to be (?:done|finished|completed)|what (?:was|were) (?:the|my|our) (?:remaining|unfinished|outstanding) (?:tasks?|steps?|parts?|work)|what was (?:the|my|our) next (?:goal|move|action|task|step|thing)(?: after that| (?:i|we) had in mind))$/.test(q)) return "next";
  if (/^where (?:(?:did you leave|you left) off|you stopped)$/.test(q)) return "assistant";
  if (/^where (?:did (?:i|we) (?:leave (?:off|things)|get (?:up )?to)|(?:i|we) (?:left (?:off|things)|got (?:up )?to)|(?:had (?:we|i)|(?:we|i)(?:'d| had)) (?:got(?:ten)? to|left off|stopped)|(?:was i|were we) up to)$/.test(q) ||
      /^where (?:were we|did (?:i|we) (?:stop|pause)|(?:i|we) (?:stopped|paused))$/.test(q) ||
      topic && /^where (?:was i|were we|am i|are we)(?: at| up to)?$/.test(q) ||
      /^how far (?:along (?:was i|were we)|(?:had i|did i|i(?:'d| had)?|had we|we(?:'d| had)?|did we) (?:get|got|gotten))$/.test(q) ||
      /^(?:what|which) (?:(?:was (?:it|the last thing)|step|task|part) )?(?:was i|were we|i was|we were) (?:(?:last |still |just )?working on|in the middle of|busy with)$/.test(q) ||
      /^(?:what|which) (?:part|step|stage) (?:(?:was i|were we) (?:at|on)|did (?:i|we) (?:reach|get to))$/.test(q)) return "activity";

  if (/^what (?:project|work|activity|job|task|thing) (?:did (?:we|i) (?:start|pause|stop on|leave (?:unfinished|half[- ]done))|(?:were we|was i) (?:doing|in the middle of|working on))$/.test(q) ||
      /^what (?:did (?:we|i) (?:work on|start|pick up) last|did (?:we|i) last work on|was the last (?:unfinished )?(?:project|thing|task) (?:we|i) (?:started|paused|worked on|left unfinished|(?:was|were) doing))$/.test(q) ||
      /^(?:did (?:we|i) (?:start (?:something|anything) (?:we|i) (?:didn't|did not) finish|leave (?:anything|something) (?:open|unfinished|half done))|was there (?:anything|something|a (?:task|project)) (?:i|we) (?:left open|left unfinished|paused|left off on))$/.test(q) ||
      topic && /^what (?:was (?:the|my|our) (?:last update|progress|status|last step|stopping point)|progress (?:have|had|did) (?:i|we) (?:made|make))$/.test(q)) return "activity";
  if (/^(?:was there (?:anything|something) (?:we were|i was) (?:supposed|going|planning) to do next|what (?:was|is) the next step (?:i was|we were) (?:supposed|going|planning) to take)$/.test(q)) return "next";
  const next=q.replace(/^what did (?:i|we) (?:say|tell you) (?:that )?/,"what ")
    .replace(/^(what|which) (?:part|task|step) /,"what ")
    .replace(/^(?:what|which) (?:was|is) the next (?:step|thing|task) ((?:i|we) (?:was|were|had|needed) .+)$/,"what $1 next");
  if (/^what (?:next (?:step|move) did (?:i|we) have in mind|(?:did (?:i|we)|(?:i|we)) leave for (?:later|another day|tomorrow)|(?:still |else )?(?:needed to be done|had to be done|was left to finish))$/.test(next) ||
      /^what (?:was|were) (?:(?:our|my|the) next (?:steps?|task|thing|move)|(?:coming )?next(?: for (?:me|us))?|my unfinished task|the plan for next time|our plan for next time|my plan for next time|my next job|my plan for finishing)$/.test(next) ||
      /^what (?:(?:was|is) (?:still )?(?:left|remaining|outstanding|unfinished)|remained)(?: (?:to do|to finish|to be done|unfinished))?$/.test(next) ||
      /^what (?:still needed doing|was (?:my|our) plan for finishing|was still to do|was still on my plate)$/.test(next) ||
      /^what (?:was i|were we|i was|we were) (?:going|planning|supposed|meant|about|hoping) to (?:do|work on|tackle|try) next$/.test(next) ||
      /^what (?:else )?(?:did |do (?=(?:i|we) still ))?(?:i|we) (?:still )?(?:needed|need|have|had)(?: left)? to (?:do|finish|complete)(?: next)?$/.test(next) ||
      /^what (?:(?:had|did) (?:i|we)|(?:i|we)) (?:leave (?:unfinished|for next time)|(?:not |never )finished(?: yet)?|(?:still )?got to do)$/.test(next) ||
      /^what (?:(?:(?:had|did) )?(?:i|we) (?:plan(?:ned)?|want(?:ed)?|mean|meant|intend(?:ed)?|decide(?:d)?|aim(?:ed)?) to|(?:i|we)(?:'d| would)) (?:do|try|tackle|work on) next(?: time)?$/.test(next) ||
      /^what (?:is|was) the (?:next|last) (?:step|thing|job|task) i (?:mentioned|said i(?:'d| would) (?:take|do)|(?:needed|planned) to do)$/.test(next) ||
      /^(?:did (?:i|we) have|was there|is there) (?:any|some)thing (?:left to (?:do|finish)|i still (?:had|needed) to (?:do|finish))$/.test(next)) return "next";
}

function named(q:string,phrase:string):ReturnRequest|undefined {
  const topic=noun.exec(phrase.replace(/ (?:project|build)$/,""))?.[1];
  if (!topic || topic.length<3) return;
  // A model can be a project. Getting off a train or a bus is a place question.
  if (/\b(?:bus|train|plane)$/.test(topic) && !/^(?:toy|model|paper|wooden) (?:train|bus|plane)$/.test(topic)) return;
  if (/\b(?:him|he|she|her|his|their|you|your|my|our|me|this|them|it|and|or|to|for|the|a|at|when|yesterday|today|tomorrow|last|date|schedule|calendar|yours|us|journeys?|trip|vacation|honeymoon|dinner|appointment|holidays?)\b/.test(topic)) return;
  const kind=purpose(q,true);
  if (kind) return {kind,topic};
}

// A combined question needs both a checkpoint and an intended step.
// Resolve names independently so “finish the roof and paint the door”
// cannot splice two separate projects into one answer.
function twoParts(q:string):ReturnRequest|undefined {
  const pair=q.split(/,? and /);
  if (pair.length!==2) return;
  const first=pair[0].replace(/^what (?:did (?:i|we) (?:get done|finish|complete|do last)|(?:had (?:i|we)|(?:i|we) had) (?:done|finished|completed))(?: so far)?\b/,"where did we leave off");
  const a=resuming(first,""),b=resuming(pair[1].replace(/^what's /,"what is "),"");
  if (a?.kind!=="activity" || b?.kind!=="next" || a.topic && b.topic && a.topic!==b.topic) return;
  return {kind:"activity",topic:a.topic??b.topic,both:true};
}

export function resuming(text:string,agent:string):ReturnRequest|undefined {
  if (text.length>196) return;
  const line=withoutAgentAddress(normalizeVoice(text).replace(/[.?!]+$/,""),agent).replace(opening,"").replace(opening,"");
  const reminder=line.replace(/^(?:(?:(?:can|could|would) you |please )?(?:give me (?:a |another )(?:quick )?(?:recap|reminder) of|refresh me on|catch me up on|bring me back to)|i(?:'m| am) trying to (?:recall|remember)|i need a (?:quick )?reminder of) /,"").replace(recall,"");
  const request=reminder.replace(carry,"");
  const prior=previous.test(request);
  const q=request.replace(previous,"").replace(previous,"").replace(/^of the last thing (we were|i was) doing$/,"what was the last thing $1 doing").replace(/^where'd /,"where did ").replace(/^what's /,"what is ")
    .replace(/ (?:on|from) (?:my|our) (?:to-do )?list$/,"")
    .replace(/ (?:on|with|for) (?:my|our|this|the) (?:(?:previous|last|paused|unfinished) )?(?:task|project|work in progress|thing (?:we were|i was) working on)$/,"")
    .replace(/^what did (i|we) (?:tell you|say) (?:that )?((?:was|is) .+)$/,"what $2")
    .replace(/^what (?:had|have) (i|we) (?:planned|intended) to do next$/,"what did $1 plan to do next")
    .replace(/^(what|where|which|how far) exactly /,"$1 ");
  if (request!==reminder && /^(?:again|last time|where (?:we|i) left off (?:without starting (?:over|fresh)|earlier)|(?:my|our|the) (?:(?:last|unfinished|paused) )?(?:stopping point|project|work in progress|task))$/.test(request) ||
      reminder!==line && /^(?:of )?(?:my|our) (?:last )?stopping point$/.test(q) ||
      (prior || request!==reminder || reminder!==line) && /^what (?:i was|we were|was i|were we) doing$/.test(q))
    return {kind:"activity"};
  if (reminder!==line && /^of (?:my|our) next step$/.test(q)) return {kind:"next"};
  const unspecific=q.replace(/(?: from)? earlier$/,"");
  if (/^(?:did (?:i|we) (?:start|begin) (?:something|anything|a (?:task|project)) (?:earlier )?that (?:wasn't|was not) finished|was there (?:anything|something|a (?:task|project)) (?:i|we) (?:left (?:open|unfinished|off on)|paused|stopped midway through))$/.test(unspecific) ||
      /^what was the last (?:thing|task|project) (?:we|i) (?:began|started) but (?:didn't|did not) finish$/.test(q) ||
      request!==reminder && /^the (?:one|thing|project|task) (?:we|i) (?:(?:were|was) halfway through|started but (?:didn't|did not) finish)$/.test(q)) return {kind:"activity"};
  if (q.includes(" and ")) return twoParts(q);
  const kind=purpose(q);
  if (kind) return {kind};
  const amount=/^how much (?:of|work on) (.+) (?:had|did|have) (?:i|we) (?:already |actually |last )?(?:done|get done|finished|completed|made|built|got through|finish|complete|get through)$/.exec(q);
  if (amount) return named("where did we leave off",amount[1]);
  const part=/^(?:what|which) (?:part|step|bit) of (.+?) (?:was(?:n't| not) (?:done|finished|complete)|(?:did|do) (?:i|we) (?:still )?(?:need|have) to (?:do|finish|complete)(?: next)?)$/.exec(q);
  if (part) return named("what was left",part[1]);
  const resumeWork=request!==reminder && /^(?:work(?:ing)? on|the work on) (.+)$/.exec(q);
  if (resumeWork) return named("where did i leave off",resumeWork[1]);
  const progress=/^(?:what was (?:the |my |our )?(.+?) (?:status|progress)|how far along was (?!i\b)(.+))$/.exec(q);
  if (progress) return named("where did i leave off",progress[1]??progress[2]);
  const finishing=/^(?:how (?:was i|were we) going to finish|what was (?:my|our) plan for finishing|what was (?:my|the) next (?:step|job|part) (?:i'd|i had) planned for) (.+)$/.exec(q);
  if (finishing) return named("what was next",finishing[1]);
  const lead=/^(?:on|for|with|about|as for|back to|returning to|i'm back to) (.+?)(?:, | [–—] |[.?!] )(.+)$/.exec(q);
  if (lead) return named(lead[2],lead[1]);
  // Try the final noun phrase as the subject of the work.
  const end=/^(.+) (with|for|on|to|of|in|about) (.+)$/.exec(q);
  if (!end) return;
  // "Where did we stop for lunch?" is a place question. In this
  // form require the object of ongoing work to follow “with”.
  const where=/^where (?:was i|were we|am i|are we|did (?:i|we) (?:stop|pause)|(?:we|i) (?:stopped|paused))(?: at)?$/;
  if (end[2]==="with" || !where.test(end[1])) return named(end[1],end[3]);
}

// A short answer may identify the work after a neutral request to
// clarify. Both earlier turns must be present, in order and complete.
// The project name comes from the current speaker. None of the supplied
// dialogue can act as evidence or add terms to general search.
const follow=/^(?:i(?:'m| am) not sure (?:which (?:one|project) you mean|where (?:we|you) (?:stopped|left off))\. )?(?:which|what) (?:one|project|activity|task)(?: (?:did you mean|do you mean|were you working on|did you have in mind|would you like to (?:resume|continue)|are you referring to))?\?$/;
export function clarifiedProject(text:string,agent:string,previous:readonly {role:string;content:string}[]) {
  if (previous.length!==2 || text.length>96 || previous[0].role!=="user" ||
      previous[1].role!=="assistant" || previous[1].content.length>140 ||
      !follow.test(normalizeVoice(previous[1].content))) return;
  const request=resuming(previous[0].content,agent);
  if (!request || request.topic || request.kind==="assistant") return;
  const reply=withoutAgentAddress(normalizeVoice(text).replace(/[.!]$/,""),agent)
    .replace(/^i (?:meant|mean) /,"").replace(/,? please$/,"");
  const result=named("where did we leave off",reply);
  if (result && !/\b(?:i|we|is|am|are|will|did|do|they|no|yes|ok|erase|project|task|stop|stopped|done|never|nothing|none|finished|pause|actually|was|were|not|forget|forgot|already|either|both)\b/.test(result.topic!))
    return {...request,topic:result.topic,clarified:true as const};
}
