import { placementEvidence } from "./companion-placement.ts";
import { queryTerms } from "./memory-index.ts";
import { spatialDetail } from "./companion-questions.ts";
import { scheduleClock } from "./companion-schedule.ts";

// A note about what I do regularly is different from where I went once,
// where somebody else goes, or a plan. Only a complete first-person
// statement may back an answer. The dates order reports, not activities.
const question=/^(where|when|what day|what time|which day) do (i|we) (?:(?:usually|normally|typically|regularly|now|currently) )?([a-z]{2,24}(?: [\p{L}-]+){1,8})$/u;
const span=/^what are (my|our) (?:(?:usual|typical|normal|regular|current|weekly|daily) )?([a-z]{3,28}) hours$/;
const other=/\b(?:i|we|they|it|you|your|ours|theirs|he|she|him|them|his|her|their|what|where|who|which|myself|can|could|would|might|should|will|did|how|that|this|those|these|if|whether|when|why|before|while|and|but|or|after|instead|previous|next|last|tomorrow|today|earlier|first|not|no|again|never|often|more|else)\b/;
function interval(text:string) {
  const parts=text.replace(/^from /,"").split(/ (?:to|until|till) /);
  return parts.length===2 && parts.every(part=>scheduleClock(part));
}
const weekly=/^(?:on |every |each )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?|weekdays?)(?: (?:morning|afternoon|evening|night)s?)?$/;
const usual="(?:(?:these days|now|usually|always|regularly|typically|normally|currently),? )?";
const location=/^(next to|at|by|on|in|beside|near|under|outside|behind|inside|from) (.+)$/;

function answer(kind:string,slot:string,passage:string) {
  const value=slot.split(", ")[0].replace(/ (?:these days|now|regularly)$/,"");
  if (kind!=="where") return kind!=="what time" && weekly.test(value) ||
    (kind==="when" || kind==="what time") && value.startsWith("at ") && scheduleClock(value.slice(3));
  const part=location.exec(value);
  if (!part) return false;
  const named=(s:string)=>[...passage.matchAll(/(?:^| )(\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+)*)/gu)]
    .some(([_,name])=>s===name.toLowerCase());
  return spatialDetail(part[1]==="from" ? "at" : part[1],part[2],named);
}

type Routine={
  terms:string[];
  matches:(line:string,previous:string,passage:string)=>boolean;
};

export function routine(ask:string):Routine|undefined {
  const q=ask.replace(/ (?:now|these days|currently)$/,"");
  const schedule=span.exec(q);
  if (schedule) {
    const [,whose,activity]=schedule;
    if (other.test(activity)) return;
    const names=activity.endsWith("ing") && activity.length>=7 ? [activity,activity.slice(0,-3)] : [activity];
    const person=whose==="my" ? "i" : "we";
    const change="(?:"+person+"(?:'ve| have)? (?:shifted|moved|changed) )?";
    const period=new RegExp("^"+usual+change+whose+" (?:(?:usual|typical|normal|regular|current|new) )?(?:"+names.join("|")+")"+
      "(?: hours)? (?:are |is |to |run )?"+usual+"(.+)$");
    return {terms:names,matches:line=>{
      const match=period.exec(line);
      return !!match && interval(match[1]);
    }};
  }
  const match=question.exec(q);
  if (!match || other.test(match[3]) || placementEvidence(q)) return;
  const [,kind,person,action]=match;
  if (action.split(" ").includes(person==="i"?"our":"my")) return;
  const head=queryTerms(action).at(-1);
  if (!head || head.length<3 || !/^\p{L}+$/u.test(head)) return;
  const fixed=new RegExp("^"+usual+person+" "+usual+action+" (.+)$");
  // A two-sentence report can give the object just before a verb that
  // omits it, e.g. choosing a new service and giving its boarding place.
  const omitted=/^([a-z]+ (?:off|on|out of)) (?:the|my|our) ([\p{L}-]+(?: [\p{L}-]+){0,3})$/u.exec(action);
  const used=omitted && new RegExp("^"+usual+person+"(?:'ve| have)? "+usual+
    "(?:switched to|changed to|take|use|ride) (?:the|my|our) (?:[\\p{L}\\p{N}-]+ ){0,3}"+omitted[2]+"(?: (?:now|after work|these days))?$","u");
  const short=omitted && new RegExp("^"+usual+person+" "+usual+omitted[1]+" (.+)$");
  return {terms:[head],matches:(line,previous,passage)=>{
    const value=fixed.exec(line) ?? (short && used?.test(previous) && short.exec(line));
    return !!value && answer(kind,value[1],passage);
  }};
}
