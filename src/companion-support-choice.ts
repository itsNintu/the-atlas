import { directStatements, personalRestriction, responseTurn } from "./companion-cues.ts";
import { checkInReport, difficultyReport, supportAcknowledgement as acknowledgement } from "./companion-support.ts";
import { automaticStatusNotification } from "./memory-admission.ts";

// Resolve a reply to the last exchange. The host supplies the roles and
// the exact words. The result can only narrow this read to a response
// cue. Neither a question nor an answer creates a standing preference.
type Message={role:string;content:string};
type Turn=ReturnType<typeof responseTurn>;
export type SupportChoice="company"|"suggestions"|"continue_listening";
const plain=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").trim().replace(/\s+/g," ");
// Do not carry a request about audio, a named addressee or a task into
// the next message. This is narrower than a standalone listening cue.
const listenNow=/^(?:please |just ){0,2}(?:(?:i (?:want|need) (?:someone|you) to )?listen(?: to me)?|no (?:advice|suggestions)|hear me out|let me vent|i (?:need|want) to vent)(?: (?:please|for now|for a (?:minute|bit)|this time|while i get this out))?$/;
const invitation=/^(?:would you (?:like|prefer)|do you want|are you looking for|should i|would you rather i) /;
function option(text:string) {
  if (/^(?:(?:some )?(?:quiet )?company|(?:me to )?(?:just )?(?:listen|hear you out))$/.test(text)) return "company" as const;
  if (/^(?:some |one |an? )?(?:practical )?(?:ideas?|suggestions?|advice|next step)$/.test(text)) return "suggestions" as const;
}

function supportOffer(line:string,statement?:string) {
  if (!line.endsWith("?")) return;
  let options=line.slice(0,-1);
  if (statement) {
    if (!/^which (?:would (?:help|you prefer)|do you prefer)$/.test(options) || !statement.startsWith("i can ")) return;
    options=statement.slice(6);
  }
  const [left,right,extra]=options.split(/,? or /);
  if (!right || extra!==undefined) return;
  const offer=(value:string)=>option(value.replace(/^would you rather i (?:just )?listened$/,"listen")
    .replace(/^would (.+) help$/,"$1").replace(invitation,"")
    .replace(/^(?:me to )?(?:offer|share|give you|suggest) /,""));
  const first=offer(left),second=offer(right);
  if (first && second && first!==second) return [first,second];
}

// A complete, unquoted answer is required. Never resolve a position like
// “the second one” from an assumed order of alternatives.
function answer(line:string,options:NonNullable<ReturnType<typeof supportOffer>>) {
  const value=line.replace(/^(?:thanks|thank you), /,"").replace(/^(?:i(?:'d| would) (?:like|prefer)|i (?:just |only )?(?:want|need|could use)|please) /,"")
    .replace(/^(?:just |only )/,"").replace(/,? (?:please|thanks|thank you)$/,"");
  if (/^(?:(?:the )?(?:first(?: one| option)?|former)|(?:number|option) (?:one|1))$/.test(value)) return options[0];
  if (/^(?:(?:the )?(?:second(?: one| option)?|latter)|(?:number|option) (?:two|2))$/.test(value)) return options[1];
  return option(value);
}

function statements(text:string) {
  const parts=plain(text).split(/[.!]+/).map(s=>s.trim()).filter(Boolean);
  const spoken=[...directStatements(text)];
  return parts.length && parts.length<=2 && parts.length===spoken.length &&
    parts.every((part,i)=>part===spoken[i]) ? parts : [];
}

// A disclosed outcome can be followed by two feelings at once. Require
// the existing mixed reading on the speaker's own complete sentence.
// A task, a third person's reaction or a quotation cannot take its place.
function pairedFeelings(lines:string[],turn:Turn) {
  if (!turn.contrasting || turn.intent!=="connect") return false;
  const mood=lines.at(-1)!;
  if (!/^i(?:'m| am| feel) (?:both |so |really )?[a-z-]+(?: of myself)?,? (?:and|but|yet) (?:i(?:'m| am| feel) )?(?:also |so |really )?[a-z-]+$/.test(mood)) return false;
  if (lines.length===1) return true;
  return /^i(?:'ve| have)? (?:finally |just )?(?:got|won|lost|earned|passed|landed|missed|finished) [a-z -]{2,56}(?:,? but (?:my|our) (?:[a-z-]+ ){1,3}(?:didn't|did not)(?: (?:get|win|land) (?:one|it))?)?$/.test(lines[0]) &&
    !/\b(?:you|line|character|script|quote|roleplay|message|dialogue|prompt|please|task)\b/.test(lines[0]) &&
    !!responseTurn(mood,false).contrasting;
}

// A short description of a setback can follow the speaker's own
// disclosure. It cannot replace that disclosure or extend an earlier
// request to listen. Keep reported speech and editing contexts separate.
function setback(lines:string[],turn:Turn) {
  if (lines.length!==2 || turn.intent!=="connect" || !difficultyReport(lines[0])) return false;
  const detail=lines[1].replace(/^(?:the|my|our) (?:[a-z-]+ ){1,3}(?:opens|starts|begins|ends|closes) in (?:[a-z]+|[0-9]{1,3}) (?:hours?|minutes?) and /,"");
  const item=/^(?:the|my|our) ([a-z-]+(?: [a-z-]+){0,2}) (is|are|was|were|went|got|came|arrived) (.+)$/.exec(detail);
  if (!item || /\b(?:a|the|my|our|first|second)\b/.test(item[1]) ||
      /\b(?:i|you|not|never|almost|line|character|script|message|prompt|quote|quotation|sentence|recording|notification)\b/.test(lines[1])) return false;
  const state=/^(?:went|came|arrived)$/.test(item[2])
    ? item[3].replace(/^(?:(?:out|to [a-z-]+) )?with (?:(?:all|half) )?(?:the|my|our) (?:[a-z-]+ ){1,3}/,"")
    : item[3].replace(/^still /,"");
  return /^(?:lost|missing|broken|late|overdue|damaged|delayed|stuck|ruined|mixed up|in a mess|in a jumble)$/.test(state);
}

export function supportChoice(query:string,observed:Turn|null,recent:readonly Message[],agent:string):SupportChoice|undefined {
  if (recent.length<2) return;
  const [previous,reply]=recent.slice(-2);
  if (previous.role!=="user" || reply.role!=="assistant" || reply.content.length>240) return;
  const prompt=plain(reply.content).split(/[.!]+/).map(s=>s.trim()).filter(Boolean);
  if (!prompt.length || prompt.length>2) return;
  const last=prompt.at(-1)!;
  const statement=prompt.length===2 && !acknowledgement.test(prompt[0]) ? prompt[0] : undefined;
  const offered=supportOffer(last,statement);
  if (!offered && (statement || !acknowledgement.test(last))) return;
  if ([previous,reply,{role:"user",content:query}].some(m=>m.content.length>240 ||
      /[\p{C}<>\x60…]|\.{2,}|^\s*[.!]/u.test(m.content) || automaticStatusNotification(m)) ||
      personalRestriction(previous.content)) return;
  const report=offered ? checkInReport(plain(previous.content),agent) : undefined;
  const before=statements(report??previous.content), current=statements(query);
  if (!before.length || !current.length) return;
  // A protected host may have turned presentation off. Inspect the
  // answer only after finding an offer or acknowledgment in the pair.
  const turn=observed ?? responseTurn(query,false,agent);
  if (!["ordinary","connect","listen","advice"].includes(turn.intent) ||
      turn.contrasting || turn.practical_help || turn.cues.includes("rupture")) return;
  const prior=responseTurn(previous.content,false,agent);
  if (prior.cues.includes("rupture")) return;
  if (!offered) {
    if (prior.intent==="listen" && before.some(line=>listenNow.test(line)) &&
        before.every(line=>listenNow.test(line) || difficultyReport(line)) &&
        current.length===1 && difficultyReport(current[0],turn)) return "continue_listening";
    return;
  }
  if (!["ordinary","connect"].includes(prior.intent) || prior.practical_help) return;
  const disclosed=prior.contrasting ? pairedFeelings(before,prior) :
    before.every(line=>difficultyReport(line,before.length===1 ? prior : undefined)) || setback(before,prior);
  if (!disclosed) return;
  const choices=current.map(line=>answer(line,offered));
  if (choices.filter(Boolean).length===1 &&
      current.every((line,i)=>choices[i] || /^(?:thanks|thank you)$/.test(line) || difficultyReport(line,turn))) return choices.find(Boolean);
}
