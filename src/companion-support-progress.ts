import { withoutAgentAddress } from "./companion-cues.ts";
import { workComparison } from "./companion-support-scope.ts";

const amount=/^(\d{1,6}|zero|half an?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty)(?: ([a-z-]{1,24}))?$/;
const unit=/^(?:lap|length|mile|kilomet(?:er|re)|met(?:er|re)|yard|kilo(?:gram)?|pound|second|minute|hour|step|rep(?:etition)?|set|page|word|book|chapter|song|piece|point|goal|round|level)s?$|^(?:km|m|kg|lbs?)$/;
const performance=/^(?:he|she|they) (?:can |already )?(?:do|does|(?:run|walk|swim|lift|cycle|ride|read|write|play|score|complete|manage)s?) (.+?)(?: without (?:stopping|a break)| in a row| at a time)?$/;
const change=/^i(?:'ve gone| have gone| went|(?:'ve| have)? (?:moved|progressed|improved)) from (.+?) to (.+)$/;
const feeling=/^i (?:still )?feel (?:so |really )?(?:behind|discouraged|inadequate)$/;

// Keep each quantity attached to its speaker. Only the owner's two
// observations describe a change. Never infer its direction, or use a
// different person's starting point to complete the comparison.
function measurements(details:string[]) {
  if (details.length>2) return;
  const own=details.map(line=>change.exec(line)).find(Boolean);
  if (!own) return;
  const peer=details.map(line=>performance.exec(line)).find(Boolean);
  if (details.length===2 && !peer) return;
  // A bare number can share the other value's unit. An article needs
  // an explicit singular measure. “A lot” and “one more” give no total.
  const units=new Set<string>();
  for (const phrase of [own[1],own[2],...(peer ? [peer[1]] : [])]) {
    const value=amount.exec(phrase);
    if (!value) return;
    const [,count,label]=value;
    if (/^(?:half )?an?$/.test(count) && (!label || label.endsWith("s"))) return;
    if (label) {
      if (!unit.test(label)) return;
      units.add(label.replace(/s$/,""));
    }
  }
  if (units.size===1) return {paired:!!peer,unit:[...units][0]};
}

// Check all the words in the report, including any separate detail.
// Work and peer comparisons share the older brief descriptions. Only
// a comparison with a person can introduce two performance measures.
function comparison(raw:string,agent?:string) {
  if (!raw.includes("comparing") || raw.includes("?")) return;
  const [opening,...details]=raw.replace(/[.!]+$/,"").split(/[.!;]+ /);
  const line=withoutAgentAddress(opening,agent).replace(/ (?:again|today|(?:right )?now)$/,"");
  const scope=workComparison(line,"current");
  if (!scope) return;
  if (!details.length || details.length===1 &&
      (/^i(?:'m| am) (?:(?:a (?:whole |full )?|one |two |three |[1-9]\d? )[a-z-]+ )?(?:behind|ahead of) them$/.test(details[0]) ||
      /^their [a-z-]+ (?:all )?(?:look|seem|sound) (?:so |really |very |much )[a-z-]+$/.test(details[0]))) return {scope};
  if (!scope.topic?.startsWith("peers")) return;
  const statements=details.flatMap(detail=>detail.split(/,? (?:and|but) (?=i (?:still )?feel )/));
  if (feeling.test(statements.at(-1)!)) statements.pop();
  if (!statements.length) return {scope};
  const progress=measurements(statements);
  if (progress) return {scope,progress};
}

// A brief invitation for perspective can accompany a personal report.
// Never strip an open-ended question or a task from a disclosure.
const invitation=/[.!;] (?:any perspective|(?:can|could) you (?:give me (?:some )?perspective|(?:help me )?put (?:this|it|that) in perspective))\?$/;
export function comparisonReport(raw:string,agent?:string) {
  const report=raw.replace(invitation,"");
  const scope=comparison(report,agent)?.scope;
  if (report===raw || scope?.topic?.startsWith("peers")) return scope;
}

// A question about the present gap needs both current measurements
// in this very report. Neither the earlier measurement nor a saved
// preference can stand in for one of them. Leave arithmetic to the host.
export function comparisonTask(raw:string,agent?:string) {
  if (!raw.includes("comparing") || raw.length>600) return false;
  const final=/[.!] ([^.!?;]+)[.!?]?$/.exec(raw);
  if (!final) return false;
  const ask=final[1].replace(/^(?:(?:can|could|will|would) you )?(?:please )?/,"")
    .replace(/^(?:skip|leave out) (?:the |any )?(?:pep talk|encouragement)(?: today| this time)? and /,"");
  const gap=/^(?:(?:just |only )?(?:(?:tell|show|give) me|calculate|work out)|what(?:'s| is)) the (?:current )?(?:gap|difference)(?: between (?:us|our (?:current )?(?:distances|scores|totals|counts)))?(?: in ([a-z-]+))?(?: please)?$/.exec(ask);
  if (!gap) return false;
  const measured=comparison(raw.slice(0,final.index),agent)?.progress;
  return !!measured?.paired && (!gap[1] || gap[1].replace(/s$/,"")===measured.unit);
}
