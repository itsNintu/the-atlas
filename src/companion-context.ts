import { automaticStatusNotification } from "./memory-admission.ts";
import { misdirectedReason } from "./companion-cues.ts";
import { reviewQuestion } from "./companion-cooperation.ts";
import { outcomeQuestion } from "./companion-outcome.ts";
import { directQuestion } from "./companion-direct.ts";
import { participantInquiry } from "./companion-event-person.ts";
import { subjectQuestion } from "./companion-subjects.ts";
import { reportedSpeaker } from "../plugins/atlas-memory/scripts/visibility.ts";

type Previous = {role:string; content:string; author_id?:unknown};

// An earlier speaker label can narrow a protected read, never authorize
// one. Check before MCP filters out machine notices or strips metadata.
// REST uses the same rule on its two most recent context messages.
export function uncertainSpeaker(previous:readonly Previous[],query:string,agent:string) {
  if (misdirectedReason(query,agent)) return true;
  let incomplete=false;
  for(const item of previous) {
    if (automaticStatusNotification(item)) incomplete=true;
    else if (item.role==="assistant" && reportedSpeaker(item.content)) return true;
    else if (item.author_id!==undefined && (item.role==="assistant" && item.author_id!=="agent:"+agent ||
        item.role==="user" && item.author_id!=="alex")) return true;
  }
  // Do not turn a filtered exchange into an invitation that requires an
  // intact prelude. Ordinary independent queries can ignore notices.
  return incomplete && (reviewQuestion(query,agent)!==undefined || !!directQuestion(query) ||
    !!participantInquiry(query) || !!outcomeQuestion(query) || !!subjectQuestion(query,agent));
}
