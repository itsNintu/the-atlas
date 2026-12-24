import {retentionFeatures,scale} from "./retention-features.ts";
import {contrasts} from "./retention-weights.ts";
const rows=contrasts.map(([scale,encoded])=>Float64Array.from(atob(encoded),ch=>{
  const code=ch.charCodeAt(0);
  return scale*(code<128 ? code : code-256);
}));
export function retentionScores(line:string){
  let pause=rows[0][0],erase=rows[1][0],magnitude=7;
  for(const n of retentionFeatures(line)){
    const v=scale(n);
    pause+=rows[0][n+1]*v;
    erase+=rows[1][n+1]*v;
    magnitude+=v*v;
  }
  const norm=Math.sqrt(magnitude);
  return {pause:pause/norm,erase:erase/norm};
}
// A score can only reinforce a direct request. It cannot establish
// permission, grant an action or alter an earlier message.
const external=/\b(?:files?|folders?|photos?|pictures?|images?|videos?|programs?|scripts?|drafts?|reports?|albums?|databases?|books?|backups?|documents?|cards?|calendar|designs?|disk|recordings|record player|spreadsheets?|worksheets?|slides?|browser|software|computer|server|screenshots?|letters?|outputs?|apps?|emails?|device|cache|ram|technical|screens?|camera|microphone|passwords?|error|podcast|search history|tests?|assignments?|payloads?|tokens?|credentials?|bytes?|user input|frames?|audio|game state|field|queue|profile picture|sample|dataframe|telemetry|headsets?|parameters?|(?:chats?|messages?|memor(?:y|ies)|recording|history|profile) (?:button|panel|indicator|toolbar|flag|tab|icon|screen|widget|page|setting|menu)|templates?|footage|memory (?:leak|compression|limit|usage|allocation|buffer|capacity|management))\b/;
export const artifact=(s:string)=>external.test(s.replace(/on file\b/,""));
// An edit to another artifact is not directed at Atlas. The same verb
// and subject can refer to a new destination after a preposition.
// A spoken object can be the input to a task. Keep the destination
// attached, including a format or a document described by its purpose.
export const taskDestination=/\b(?:as|in|into|to|on|for|off|out of) (?:an? |the |my |our |this |that )?(?:[a-z-]+ ){0,3}(?:pdf|csv|json|article|paragraph|section|presentation|checklist|appendix|doc|diary|(?:meeting|release) notes|notes for (?:the |our )?meeting|debug log|database|repo|server|fixtures?)$/;
// A conversational object may be an input to work on a different
// document. Inspect the last destination separately from that input.
const archive=/^(?:(?:all|next|entire|first|last|earlier|prior|recent|previous|early|current|new|old|long[- ]term|saved|stored|personal|permanent|private|chat|conversation) ){0,4}(?:memor(?:y|ies)|profile|records?|notes?|chats?|messages?|history|conversations?|threads?|logs?|sessions?|discussions?|exchanges?|storage|archive|facts?)(?:$| (?:of|you|about|on me|with|we|i|bank|section|once|permanently|please|for (?:this|me)|till|into|out of|put on record)\b)/;
export function externalDestination(s:string) {
  if (taskDestination.test(s)) return true;
  const last=/^.*\b(?:from|out of|into|in|on|to|as|(?<!turn |switch )off) ((?:the|my|our|your|this|that|an?|any|his|her|their) )([\p{L}'-]+(?: [\p{L}'-]+){0,6})$/u.exec(s);
  if (!last) return /\b(?:to|into|from|in|on|as|out of) (?:[a-z-]+ ){0,3}(?:profiles?|logs?|output|git|version control|revision control|drive|cache|windows?|screens?)$/.test(s) &&
    !/\b(?:your|my|our|chat|saved|stored) (?:profile|logs?)$/.test(s);
  const [,article,tail]=last;
  if (/^(?:his|her|their) /.test(article)) return true;
  if (archive.test(tail) || /^(?:future|past|family|issue|subject|point|group)$/.test(tail) ||
      /\b(?:remember|you (?:keep|store|save))\b/.test(tail)) return false;
  return true;
}

// The score is only for a request with the right speaker, action,
// direction and object. A high score for a discussion of memory is inert.
const task=/\b(?:example|quote|says|asked|(?:write|draft|compose) (?:a|the)|opinions?|debate|argue|pros and cons|role[- ]?play|characters?|scene|pretend|rewrite|translate|rephrase|wording|quotation|lyrics?|sentence|how to|steps? to|show me how|whether|instruct\w*|teach me|explain|compare|difference\w*|if i|if we|if you (?!can|could|would)|what would|why|how can|offer to|warn\w*|afraid|worr\w*|wonder|help me|tell me (?:if|what|whether|how|when)|advice|(?:think of|give me|find) (?:any |an? |some )?(?:reason|way|example)s? (?:to|of)|decide|remind me|setting|said (?:i|we)|(?:she|he|they) said|the answer|trust you|i should|a clear|for this (?:response|reply|answer))\b/;
// "I'd" can expand to "I had" as well as "I would". Require
// a present request, an instruction or a requested outcome here.
const preface=/(?:^|, )(?:please|pls|now|just|hey|actually|let's|kindly|go|(?:can|would|could|may) (?:we|you|i)|do you mind|any chance|it would (?:be|help)|make|turn|switch|set|leave|keep|store|save|record|remember|take|write|give me|how about|put|treat|mind|let me)\b/;
const speaker=/^(?:(?:what |all )?i(?:'d| would)? (?:really |just )?(?:like|prefer|rather|appreciate|need|want|ask|request|withdraw|revoke|refuse)|i(?:'m| am) (?:(?:formally |explicitly )?(?:asking|requesting)|going to need|trying to ensure|not (?:comfortable|ok(?:ay)?|giving|consenting)|opting out|withdrawing|revoking)|i (?:do not|don'?t|won't|will not|no longer|can't|cannot) (?:agree|want|allow|authorize|consent|give|permit|grant)|we (?:should|need|want)|you (?:have no|may not|must|cannot|do not|don't))\b/;
const narration=/\b(?:(?:he|she|they|someone|someone else) (?:never|not|[a-z]+n't|will|would|should|could|can|may|might|must)|(?:to|didn't|wouldn't|don't|not) (?:joke|talk|discuss|say|tell|announce|pretend|claim|mention|confirm|deny|state|report|explain))\b/;
const outcome=/\b(?:mustn?'t|shouldn?'t|must|should|needs? to|is to|are to) (?:never |not )?(?:be|get)\b/;
const incidental=/^(?:not from|without asking|don'?t you remember|you can'?t remember|i(?:'d| would)? (?:like|prefer|rather|want) not to remember)\b|\b(?:want (?:you )?to know|want confirmation|find out|check who|must have|want to (?:save|record|keep|store|remember|log))\b/;
const refusal=/\b(?:no|not|nothing|none|never|[a-z]+n't|dont|cannot|without|off|out of|avoid|quit|stop|pause[ds]?|opt(?:ing)? out|suspend|disable\w*|decline|revok\w*|withdraw\w*|un(?:recorded|saved|logged)|skip|prevent|refrain|hold off|temporary|on hold|zero|bypass|break from|ban|refuse|unauthorized)\b/;
const denying=/\b(?:never|not|without|[a-z]+n't|dont|cannot|no need|avoid|stop|forbid|refrain|prevent|permission|consent|refuse|decline|object to|opposed|against|no longer)\b/;
const reverse=/\b(?:not (?:asking|telling)|(?:withdraw|cancel) my request|(?:not|don'?t|never) mind|no need (?:for you )?to stop|(?:want|need|like|trying|help me) to forget|forget (?:it|to|the subject|what you think)|back on|resume|enable)\b/;
const doubled=/\b(?:never|not|don'?t|[a-z]+n't|without|stop|avoid|prevent|refuse|decline)\b.{0,72}\b(?:not|never|off|stop|prevent|forbid|refrain|paus(?:e|ing)|disabl\w*|suspend\w*|quit|opt out|on hold|turn(?:ed|ing)?|switch(?:ed|ing)?|forgetting|leave out|avoid|skip|withdraw\w*|revok\w*)\b/;
const completed=/(?:ed|gone|forgotten)$/;
const nonImperative=/(?:ed|ing|ion|gone|forgotten|ure)$/;
const removing=/\b(?:forget(?:ting)?|forgotten|toss|eras(?:e|ed|ing|ure)|delet(?:e|ed|ing|ion)|wip(?:e|ed|ing)|purg\w*|clear(?:ed|ing)?(?! of| that| answers?| ideas?| instructions?)|remov(?:e|ed|ing)|discard(?:ing)?|get(?:ting)? rid|expung\w*|scrub\w*|strike|unlearn|unsave|strip|trash|destroy\w*|gone|undo|reset|(?:take|get|pull) .{1,80} (?:out of|off) (?!the record))\b/;
const writing=/\b(?:stor(?:e|ing|age|ed)|sav(?:e|ing|ed)|(?:retain|record|collect|track)(?:ing|ed)?|retention|captur(?:e|ing|ed)|log(?:s|ged|ging)?|memori[sz]\w*|remember\w*|un(?:recorded|logged|saved)|archiv\w+|transcript|on file|writ(?:ing|e) .{0,28}down|fil(?:ing|e) .{1,46}away|(?:take|taking|make|making|keep|keeping) (?:a |any )?(?:notes?|memor(?:y|ies)|record|log|copy))\b/;
// A reference to memory can also be a request to read it. Only
// consider these weaker targets with the higher score margin below.
const secondary=/\b(?:learn(?:ing)?|keep(?:ing)?|memories|new memory|saved memory|memory updates?|note[- ]taking|profile)\b/;
const transfer=/\b(?:add|put|mak|leav|keep|stay|enter|go|copy|end up|turn|creat)(?:s|e|ed|ing|ting)? .{0,80}\b(?:out of|into|to|in|as) (?:[a-z-]+ ){0,3}(?:memor(?:y|ies)|profile|notes|records|storage)\b/;
const consult=/\b(?:lookup|retrieval|summari[sz]\w*|peek\w*|look(?:ing)? (?:up|at|through)|mention\w*|search\w*|quot\w*|disclos\w*|consult\w*|bring(?:ing)? up|tell(?:ing)? (?:anyone|them|him|others)|print\w*|read(?:ing)?|shar(?:e|ing)|access\w*|us(?:e|ing)|show(?:ing)?|display(?:ing)?|refer(?:ring)? to|rel(?:y|ying) on|includ\w*)\b/;
const exchange=/\b(?:chats?|conversations?|transcripts?|prompts?|messages?|exchanges?|convos?|discussions?|(?:what|whatever|anything|everything) (?:i|we|you)|(?:i|we|you) (?:ever )?(?:told|said|typed|shared|talked|discussed|sent|mentioned|disclosed|tell|say|type|share|discuss|send)|about (?:me|us)|you(?:'ve| have)? (?:learned|saved|stored|kept|recorded|know)|(?:records?|notes?|facts?) you (?:have|had|made|kept))\b/;
const retained=/\b(?:(?:my|your|stored|saved|personal|permanent|long[- ]term) (?:memor(?:y|ies)|notes?|records?|profile|history|storage)|(?:this|that|these|those|new) memor(?:y|ies)|memor(?:y|ies) (?:of|about|i|we|you|that)|off[- ](?:the[- ])?record)\b/;
const personal=/\b(?:(?:sav|stor)ed|recollection|words?|facts?|details?|information|name|address|number|location|trace|preferences?|entries|identity|(?:forget(?: about)? (?:my|our|what|where|when|how)|(?:who|when|where) (?:i|we|you))|personal|private|unrecorded)\b/;
const near=/\b(?:anything|everything|whatever|nothing|none|(?:this|that|it)(?=$| (?:for|from|in|as|to|into|when|after|while|until|off|out of|on|right|please|next)\b))\b/;
const setting=/\b(?:(?:memory(?: feature| updates?)?|recording|logging|saving|retention|storage|notes?) (?:before|for|while|until|till|as|between|during|right|off|turned off|switched off|on hold|today|now|disabled|paused)|off (?:the )?record)\b/;
const permission=/\b(?:consent(?:ed)?|permission|may not|allow|authorize|opt(?:ing)? out|agree|revok\w*|withdraw\w*)\b/;
const direct=/\b(?:please|pls|you|your|we|i|me|us|my|our|let's|kindly|personal|private)\b/;

export function retentionFallback(s:string) {
  if (s.length<8 || s.length>320 || /[:…]|, not | (?:data|text|logs?) (?:in|from|into|to) memory\b/.test(s) ||
      task.test(s) || incidental.test(s) || reverse.test(s) || externalDestination(s) || artifact(s)) return;
  // A question about future ability is distinct from an instruction.
  if (/^(?:would|could|can) you (?:ever |really |actually )?(?:remember|forget) .+ (?:once|when|after|if|unless|tomorrow|next|in a year)\b/.test(s)) return;
  const remove=removing.exec(s), stop=refusal.exec(s);
  if (!remove && !stop) return;
  const imperative=remove ? remove.index===0 && !nonImperative.test(remove[0])
    : stop?.index===0;
  if (!imperative && !preface.test(s) && !speaker.test(s) && !outcome.test(s)) return;

  // Asking not to disclose something already saved is about disclosure.
  // The later participle cannot turn that action into a write.
  const primary=remove??writing.exec(s)??transfer.exec(s);
  const action=primary??secondary.exec(s);
  const read=consult.exec(s);
  if (read && (!action || read.index<action.index)) return;
  // The speaker may be describing a different person's plans or
  // asking about another statement. Check just the lead-in.
  if (narration.test(s.slice(0,action?.index))) return;
  // A past participle in the object of another request (“draw on
  // facts you saved”) does not make the earlier verb a recording action.
  // Keep passive wishes such as “I don't want my location stored”.
  if (!remove && action && /^(?:stored|saved|retained|recorded|collected|tracked|captured|logged|archived)$/.test(action[0])) {
    const before=s.slice(0,action.index), after=s.slice(action.index+action[0].length);
    if (/\b(?:you|i|we)(?:'ve| have| had)? $/.test(before) ||
        !/\b(?:(?:want|like|need|prefer|rather|have|consent to|permit|comfortable with) (?!you |to )|(?:be|being|is|are|get|gets|keeping|keep|nothing) )/.test(before) ||
        after && !/^ (?:to|in|into|on|by|from|as|for|with|again|ever|until|at|here|while|after|before|when|anywhere|please|anymore)\b/.test(after)) return;
  }
  const toggle=!remove && setting.test(s);
  if (remove) {
    const prefix=s.slice(0,remove.index);
    if (denying.test(s) || /\b(?:was|were|has|had|have|been|already|just now) $/.test(prefix)) return;
    // A completed action has its object *after* the past tense verb.
    // In an outcome request the object comes first.
    if (completed.test(remove[0]) && /\b(?:i|you|we|they|he|she) $/.test(prefix) &&
        !/\b(?:rather|prefer|appreciate|like|better|safer) (?:it )?(?:if )?you $/.test(prefix)) return;
    if (completed.test(remove[0]) && !/\b(?:rather|prefer) (?:it )?(?:if )?you\b/.test(s) &&
        !/^(?:$| (?:from|in|out|off|for|on|now|please|as|before|after|when|once|today|right|permanently|completely|about|of)\b)/.test(s.slice(remove.index+remove[0].length))) return;
    if (remove.index && !nonImperative.test(remove[0]) &&
        !/\b(?:please|pls|kindly|just|actually|permanently|now|and|you|we|could|should|would|can|mind|to|appreciate|prefer) $/.test(prefix)) return;
  } else {
    if (!stop || !action && !toggle || doubled.test(s) ||
        /\b(?:not|never|don'?t) (?:keep|leave) .+ (?:out of|off)\b/.test(s)) return;
    if (stop[0]==="off" && !/\b(?:turn(?:ed)?|switch(?:ed)?|hold|keep|leave|take|go|off the record)\b/.test(s)) return;
    if (action && action.index<stop.index && !/\b(?:off|disabled|nothing|none|unrecorded|unsaved|withdrawn|revoked|out of)\b/.test(s.slice(stop.index))) return;
  }
  const linked=exchange.test(s) || retained.test(s);
  const addressed=/\b(?:your|my|our|us|you|we|i|me|private|personal)\b/.test(s) &&
    /\b(?:profile|notes?|memor(?:y|ies)|retention|storing)\b/.test(s) &&
    !/\b(?:in|from|into|to) memory\b/.test(s);
  if (!addressed && !linked && !personal.test(s) && (/\b(?:in|from|into|to) memory\b/.test(s) ||
      !permission.test(s) && !near.test(s) && !toggle)) return;

  // A direct appeal with a storage, conversation or consent cue supplies
  // evidence alongside the score. The direction still has to agree.
  const scoped=(primary || toggle) && (linked || toggle || permission.test(s)) && direct.test(s);
  const {pause,erase}=retentionScores(s);
  if (scoped) {
    if (remove && erase>-3 && erase>pause) return "erase";
    if (!remove && pause>-3 && pause>erase) return "settings";
    return;
  }
  if (remove && erase>.9 && erase>pause+1.25) return "erase";
  if (!remove && pause>.75 && pause>erase+.95) return "settings";
}
