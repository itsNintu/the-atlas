import {withoutAgentAddress} from "./companion-cues.ts";
import type {Condition} from "./companion-support-scope.ts";
import {earlierEvent,practiceDetail} from "./companion-support-setbacks.ts";

// A second, independent clause can follow the occasion. Keep a compound
// object intact ("after school and work") and abstain on an ambiguous
// continuation. The complete utterance still goes through the turn checks.
export function feelingComplement(rest:string) {
  if (!/^ (?:after|before|from|at|about|with|over|by) /.test(rest)) return rest;
  const detail=/(?:,? (?:and|but|yet|so) |[,—–] *)(.+)$/.exec(rest);
  if (!detail) return rest;
  const extra=detail[1];
  if (extra.length>140 || !/^(?:i(?:'ve| (?:still |already |even |just )?(?:have|haven't|had|can't|cannot|didn't|don't|forgot|lost|missed))|there(?:'s| is| are)) .+/.test(extra) ||
      /\b(?:but|and|or|when|if|unless|now|rather|instead|actually|you|your|please|ask|tell|said|want|need|prefer|mean|meant|changed|advice|suggestions?|answers?|repl(?:y|ies)|responses?|listen|tired|nervous|worried|anxious)\b/.test(extra)) return;
  return rest.slice(0,detail.index);
}

// A task that feels unmanageable can explain an existing disclosure.
// It cannot establish that feeling, supply a topic or ask for help.
export function taskDifficulty(line:string) {
  if (line.length>120 || earlierEvent.test(line)) return false;
  const task=/^(?:even |just )?(.+) feels (?:like too much|impossible|overwhelming)$/.exec(line)?.[1];
  if (!task || /\b(?:i|me|you|your|he|she|they|him|her|them|his|their|if|or|and|not|never|but|unless|please|instead|actually|without|previous|ignore|forget|stop|say|said|tell|ask|want|need|prefer|advice|help|listen|jokes?|suggestions?|answers?|questions?|script|lines?|quote|message|sentence|reply|now|tomorrow|later)\b/.test(task)) return false;
  const choice=/^(?:choosing|deciding|figuring out) (?:where|how|what|when) to (.+)$/.exec(task)?.[1];
  if (choice) return /^(?:begin|start|do|go|wear|cook|eat|pack)$/.test(choice) ||
    /^(?:put|store|pack|sort|start|make|find|take|keep|move|organize|organise) (?:[\p{L}-]+ ){0,4}[\p{L}-]+$/u.test(choice);
  return /^(?:deciding on|choosing|finding|getting|making|organi[sz]ing|packing|sorting|starting|planning) (?:[\p{L}-]+ ){0,4}[\p{L}-]+$/u.test(task);
}

// Keep giving up on learning something distinct from wanting to stop
// playing a particular instrument. A person or an unnamed activity
// cannot select a response to giving up.
const instrument=/^(?:(?:(?:acoustic|electric|classical|bass) )?guitar|piano|keyboard|violin|viola|cello|double bass|flute|clarinet|oboe|saxophone|trumpet|trombone|harp|banjo|mandolin|ukulele|drums)$/;
const givingUp=/^i (?:am (?:(?:about|almost) )?ready to (?:give up on|quit)|(?:feel|am feeling) like (?:giving up on|quitting)) (.+)$/;
const learning=/^i (?:feel|am feeling) like giving up on learning ([\p{L}-]+(?: [\p{L}-]+){0,2})$/u;
const clause=/\b(?:in|at|on|from|for|with|without|of|before|after|when|if|or|and|unless|but|about|not|now|really|only|first|instead|yet|again|the|an?|i|she|he|they|it|me|you|our|we|to|my|your|someone|something|him|her|them|their|his|this|that|who|please|then|never|ever)\b/;
function specificDisclosure(value:string):Condition|undefined {
  const words=value.replace(/^i'm /,"i am ");
  if (/^i (?:feel|am feeling) left out$/.test(words)) return {trigger:"left_out"};
  const activity=givingUp.exec(words)?.[1];
  if (!activity) return;
  const playing=/^(?:playing )?the (.+)$/.exec(activity)?.[1];
  if (playing && instrument.test(playing)) return {trigger:"giving_up",topic:"playing the "+playing};
  const lesson=/^learning (?:to play )?(?:the )?(.+)$/.exec(activity)?.[1];
  if (lesson && instrument.test(lesson)) return {trigger:"giving_up",topic:"learning "+lesson};
  const subject=learning.exec(words)?.[1];
  if (subject && subject.length<=60 && !clause.test(subject)) return {trigger:"giving_up",topic:"learning "+subject};
}

// A second short report can add context. Questions, instructions,
// corrections and changes of mind need their own interpretation.
function updateDetail(line:string) {
  if (line.length>150 || /\b(?:please|you|your|instead|but|not|never|anymore|forgot|remember|recall|advice|help me|tell me|jokes?|listen|words?|line|quote|story|script|message|pretend)\b/.test(line)) return false;
  return /^(?:i(?:'ve| have)? (?:just |still |already )?(?:cannot|can't|couldn't|haven't|got|lost|tried|took|spent|studied|applied|visited|practi[cs]ed|worked)|(?:my|our|the) (?:[\p{L}-]+ ){1,6}(?:went|left|got|had|met|took|invited)) [\p{L}\d' -]+$/u.test(line);
}

function update(raw:string,agent?:string) {
  if (raw.includes("?")) return;
  const lines=withoutAgentAddress(raw.replace(/[.!]+$/,""),agent).split(/[.!;]+ */);
  if (lines.length>2) return;
  return {line:lines[0].replace(/ (?:today|tonight|again|(?:right )?now)$/,""),follow:lines[1]};
}

// A topic alone implies neither distress nor success. These statements
// name the owner's subject directly and can guide forms of address or
// humor without assigning a feeling to the owner.
export function personalUpdate(raw:string,agent?:string) {
  if (!raw.includes("on my mind") && !raw.includes("going ") && !raw.includes("getting ")) return;
  const current=update(raw,agent);
  if (!current || current.follow!==undefined && !updateDetail(current.follow)) return;
  const status=/^my ([\p{L}-]+(?: [\p{L}-]+){0,5}) (?:is|has been) (?:still )?(.+)$/u.exec(current.line);
  if (!status || clause.test(status[1].replace(/ of /g," "))) return;
  const description=status[2];
  if (/^getting (?:worse|better)$/.test(description) ||
      /^going (?:really |very |quite )?(?:slowly|well|badly|great|smoothly|poorly)$/.test(description) ||
      /^on my mind(?: again)?(?: with (?:the|my|our) (?:[\p{L}-]+ ){1,4}(?:coming up|approaching))?$/u.test(description))
    return status[1];
}

// These disclosures can select a response, never supply a remembered
// event or prove that the speaker would welcome a joke.
export function feelingCondition(value:string):Condition|undefined {
  const report=specificDisclosure(value.replace(/^i tell you (?:that )?(?=i(?:'m| am| feel) .+ (?:up on|quit|quitting) )/,""));
  if (report) return report;
  if (/^i(?:(?:'m| am| get) (?:feeling )?| feel | come (?:here|to you) feeling )grumpy$/.test(value))
    return {trigger:"grumpy"};
  if (/^i(?:'m| am| feel| get) (?:feeling )?embarrassed (?:about|over) (?:a|my) mistake$/.test(value))
    return {trigger:"embarrassed",topic:"mistake"};
}

export function specificFeeling(scope:Condition) {
  return scope.trigger==="left_out" || scope.trigger==="giving_up" ||
    scope.trigger==="grumpy" || scope.trigger==="embarrassed" && scope.topic==="mistake";
}

const mood=/^i(?:'m| am| feel) (?:(?:still|really|very|so|quite|pretty|a little|a bit|feeling) ){0,3}(embarrassed|grumpy)\b/;
const mistake=/^i(?:'ve| have)? (?:just )?made a mistake(?: at (?:work|school|home)| in (?:a|the) meeting)?$/;
const ownMistake=/^(?:about|over) (?:(?:a|my) mistake|(?:a|the) mistake i(?:'ve| have)? (?:just )?made)(?: at (?:work|school|home))?$/;

// "I'm ready to quit piano" alone could refer to a job or a class.
// Only an adjacent difficulty playing music can resolve that shorthand
// on this turn. It cannot establish a standing rule by itself.
const musicDifficulty=/^i (?:still |just )?(?:can't|cannot) (?:even )?(?:play|finish|get through|manage|master|read) (?:an?|one|the) (?:(?:full|whole|entire|single|short|basic|simple|easy) )?(?:song|piece|tune|melody|scale|chord|bar|note)$/;

function feelingDetail(report:Condition,line:string) {
  const name=report.topic?.replace(/^(?:learning|playing the) /,"");
  if (!name || !instrument.test(name)) return updateDetail(line);
  const other=/\bplay (?:the |my )?(.+)$/.exec(line)?.[1];
  if (other && other!==name && instrument.test(other)) return false;
  return musicDifficulty.test(line) || practiceDetail(line) ||
    /^i(?:'ve| have)? (?:just |already )?practi[cs]ed for (?:[a-z-]+|\d+) (?:minutes?|hours?|days?|weeks?)$/.test(line);
}

// Require the speaker's present feeling and its object together. The
// two adjacent statements can come in either order. An extra request,
// correction, quoted line or different object prevents the match.
export function feelingReport(raw:string,agent?:string):Condition|undefined {
  if (raw.includes("?")) return;
  if (/\b(?:left out|give up|giving up|quit|quitting)\b/.test(raw)) {
    const current=update(raw,agent);
    if (current) {
      if (current.follow && musicDifficulty.test(current.follow) && /\b(?:quit|quitting) /.test(current.line)) {
        const activity=givingUp.exec(current.line.replace(/^i'm /,"i am "))?.[1];
        if (activity && instrument.test(activity)) return {trigger:"giving_up",topic:"learning "+activity};
      }
      const report=specificDisclosure(current.line.replace(/^i (?:really|just|still) feel /,"i feel ")
        .replace(/^(i(?:'m feeling| am feeling| feel)) (?:really|a little|a bit|still|very|so) /,"$1 "));
      if (report && (current.follow===undefined || feelingDetail(report,current.follow))) return report;
    }
  }
  if (!/\b(?:grumpy|embarrassed)\b/.test(raw)) return;
  const line=withoutAgentAddress(raw.replace(/[.!]+$/,""),agent)
    .replace(/ (?:again|today|tonight|(?:right )?now)$/,"")
    .replace(/^i(?:(?:'ve| have) come here feeling |(?:'m| am) here (?:feeling |and i(?:'m| am) ))/,"i am ");
  const parts=line.split(/[.!;]+ |,? and (?:now )?/);
  if (parts.length>2) return;
  const first=mistake.test(parts[0]);
  const disclosure=first ? parts[1] : parts[0];
  if (!disclosure) return;
  const feeling=mood.exec(disclosure);
  if (!feeling) return;
  const detail=disclosure.slice(feeling[0].length).trim();
  if (feeling[1]==="grumpy")
    return parts.length===1 && !detail ? {trigger:"grumpy"} : undefined;
  if (parts.length===2) {
    if (!first && !mistake.test(parts[1]) || detail && !(first && detail==="about it")) return;
  } else if (!ownMistake.test(detail) && !mistake.test(detail.replace(/^(?:because|that) /,""))) return;
  return {trigger:"embarrassed",topic:"mistake"};
}
