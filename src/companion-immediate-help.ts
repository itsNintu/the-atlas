import {directSentences,otherSupportListener,withoutAgentAddress} from "./companion-cues.ts";
import {indecisionReport,tornSubject} from "./companion-support-indecision.ts";
import {comparisonTask} from "./companion-support-progress.ts";
import {creativeInvitation,limitedReviewRequest,reviewAction,reviewLabel} from "./companion-support-review.ts";
import {topicForms} from "./companion-support-scope.ts";
import {namedStart,startLine} from "./companion-support-start.ts";
import {ambiguousLetters,crosswordSpeech,currentExercise,currentTask,exerciseDirection,namedDirection} from "./companion-support-tasks.ts";
import type {taskGuidance} from "../plugins/atlas-companion/client.ts";

export type ImmediateHelp=keyof typeof taskGuidance;

const overview=/^(?:(?:today|this time|for now),? )?i(?: (?:want|need)|(?:'d| would) like) (?:to see )?(?:the (?:big|whole) picture|an overview)$/;
const plan=/^(?:(?:give|show|make|write) me|lay out|draw up|map out|outline|put together) (?:an?|the) (?:(full|whole|entire|detailed|complete|step-by-step) )?plan(?: from (.+))?$/;
const comparison=/^(?:list|compare|give me|show me|weigh|weigh up) (?:the )?pros and cons$/;
const pick=/^(?:choose|pick|recommend) (?:one|an option)(?: for me)?$/;

const taskQuestion=/^(?:(?:can|could|will|would) you |which |should i |how (?:do|can|should) i get started )/;
function taskAction(request:string,question:boolean) {
  const ask=request.replace(/^(?:today|this time|for now),? /,"").replace(/ please$/,"")
    .replace(/ (?:today|this time|for now|instead)$/,"");
  if (question && !/^(?:can|could|will|would) you /.test(ask)) return;
  return ask.replace(/^(?:(?:can|could|will|would) you )?(?:please )?(?:(?:just|only) )?/,"");
}

// The owner can state the desired scope separately or name both ends
// of the plan. An endpoint specific to a move or trip must agree with
// the purpose already supplied by the task.
function fullPlan(task:string,action:string,scope?:string) {
  const ask=plan.exec(action);
  if (!ask || scope!==undefined && !overview.test(scope)) return false;
  const topic=startLine(task)?.topic;
  if (!topic || !namedStart(topic)) return false;
  const [,extent,span]=ask;
  if (!span) return !!(extent || scope);
  if (/^(?:start to finish|beginning to end|the first step (?:to|through) the last(?: step)?)$/.test(span)) return true;
  return topic.endsWith(":packing:move") && /^(?:packing )?the first box (?:to|through) moving day$/.test(span) ||
    topic.endsWith(":packing:trip") && /^(?:packing )?the first (?:bag|suitcase) (?:to|through) departure day$/.test(span);
}

// Matching a standing preference needs the shared noun, but that alone
// cannot justify recommending one alternative. Check the full labels
// here too. A treatment plan and a phone plan can both end in “plan”.
const ordinaryOption=/^(?:(?:new|small|large|short|long|local|online|red|blue|green|black|white) )?(?:job(?: offer)?|course|workshop|lesson|school|class|(?:day )?trip|apartment|house|flat|room|hotel|flight|train|ticket|book|gift|present|phone|laptop|car|bike|bicycle|project|one)$/;
function everydayChoice(line:string) {
  const choice=currentTask(line);
  if (choice?.trigger!=="decision" || !choice.topic) return;
  const topic=tornSubject.exec(choice.topic)?.[2]??choice.topic;
  const [singular,plural]=topicForms("decision",topic);
  if (!plural || !ordinaryOption.test(singular)) return false;
  if (!/\b(?:and|or)\b/.test(line)) return true;
  const pair=/^(?:.+? between|should i (?:\w+|sign up for)) (.+?) (?:and|or) (.+)$/.exec(line);
  return !!pair && pair.slice(1).every(item=>ordinaryOption.test(item.replace(/^(?:an?|the) /,"")));
}

// A comma after “check the lighting” could introduce text to edit.
// When followed solely by a courtesy or a time limit, keep every word
// and check the same two sentences without that comma. Use the same
// check when the host has selected a style for this task.
export function taskPunctuation(text:string) {
  return text.replace(/, (please|today|this time|for now|instead)(?=[.!?]|$)/gi," $1");
}

// A request to appraise the owner's note does not establish that
// they are writing it now. Keep history and critique suggestions out
// without turning a prevention letter or a fictional work into a risk.
function personalNoteReview(line:string) {
  const label=reviewLabel(line.replace(/ please$/,""));
  return !!label && /^(?:own )?suicide (?:letter|note)$/.test(label.name);
}

// One part must establish the whole task on its own. The other
// selects the kind of help on this occasion. The work itself may exist
// only in the host. Neither a fact about it nor a saved preference is
// a substitute for seeing it. Do not join fragments across omitted speech.
// A null result keeps the task out of search without suggesting a reply.
export function immediateHelp(text:string,agent:string):ImmediateHelp|null|undefined {
  if (text.length>600 || !/[.!?] |\bsuicide +(?:letter|note)\b|\bmy +sketch\b|\b(?:check|review|count|hint|clue|nudge|answer|solution)\b/i.test(text) ||
      /[\p{C}\p{Zl}\p{Zp}<>`]/u.test(text.replace(/\r?\n/g,"")) ||
      otherSupportListener(text,agent)) return;
  const spoken=taskPunctuation(text);
  const normalized=spoken.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").replace(/ +/g," ").trim();
  // Only a direction outside the quotation can limit a review.
  // A self-check of an absent image must not ask for another upload.
  const limit=limitedReviewRequest(normalized);
  if (limit) return limit==="review" ? "review" : null;
  if (text.length>360 || /[;\r\n]|[.!?]{2}/u.test(text)) return;
  const direct=/["“”]/.test(normalized) ? crosswordSpeech(normalized) : normalized;
  if (!direct) return;
  const lines=direct.replace(/[.!?]$/,"").split(/[.!?] /);
  if (lines.length>3 && !normalized.includes("comparing")) return;
  const speech=[...directSentences(spoken,false,false,true,agent,"turn")];
  if (speech.length!==lines.length || speech.some((s,i)=>s.detached || s.line!==lines[i])) return;
  if (comparisonTask(normalized,agent)) return "gap";
  if (ambiguousLetters(spoken)) return;
  const task=lines.map(line=>withoutAgentAddress(line,agent));
  const named=namedDirection(task,speech.map(s=>s.question));
  if (named) return named;
  // A refusal (null) is also a direction. Let the exercise reader
  // check the adjacent detail before committing to either order.
  if (lines.length===2 || lines.length===3) {
    const first=exerciseDirection(task[0],speech[0].question);
    const direction=first===undefined ? exerciseDirection(task.at(-1)!,speech.at(-1)!.question) : first;
    if (direction!==undefined && currentExercise(task,normalized)) return direction;
  }
  // Keep the middle statement attached to its task. A detail of an
  // exercise and a request for an overview cannot stand in for each other.
  if (lines.length===3) {
    const task=withoutAgentAddress(lines[0],agent),ask=withoutAgentAddress(lines[2],agent);
    if (speech[1].question || speech[0].question && !taskQuestion.test(task)) return;
    const action=taskAction(ask,speech[2].question);
    if (action && fullPlan(task,action,withoutAgentAddress(lines[1],agent))) return "plan";
  }
  if (lines.length>2) return;
  if (lines.some(line=>personalNoteReview(withoutAgentAddress(line,agent)))) return null;
  if (lines.length===1) return;
  for (const i of [0,1]) {
    const task=withoutAgentAddress(lines[i],agent);
    const request=withoutAgentAddress(lines[1-i],agent);
    const action=taskAction(request,speech[1-i].question);
    if (!action) continue;
    if (reviewAction(action)) {
      if (creativeInvitation(task+(speech[i].question?"?":""))) return "review";
      continue;
    }
    if (speech[i].question && !taskQuestion.test(task)) continue;
    if (fullPlan(task,action)) return "plan";
    if (comparison.test(action) && indecisionReport(task)) return "compare";
    if (comparison.test(action) || pick.test(action)) {
      const choice=everydayChoice(task);
      if (choice!==undefined) return !choice ? null : pick.test(action) ? "pick" : "compare";
    }
  }
}
