import {withoutAgentAddress} from "./companion-cues.ts";

// These are circumstances for offering help. Starting an everyday task,
// postponing one and being stuck partway through it are different reports.
// Retain the complete object for both a positive request and a refusal.
const difficulty=/^i(?:(?:'m| am| feel| get) stuck (?:(?:on )?getting started|trying to get started)|(?:'m| am) (?:struggling to get started|having (?:trouble|a hard time) getting started)| (?:have trouble getting started|struggle to get started|(?:can't|cannot) get started))$/;
const task=/ (?:(?:my|the|this|an?) )?(assignment|essay|report|project|homework|schoolwork|paperwork|housework|writing|chores|laundry|cleaning|packing|task)(?: for (?:my|the|a) (move|trip))?$/;
const help=/^(?:(?:(?:can|could|would|will) you )?(?:please )?help me get started|how (?:do|can|should) i get started)$/;

export const starting="getting started";
export function broaderStarts(topic:string) {
  // The purpose can narrow packing but never turn a delay into
  // difficulty beginning, or vice versa.
  const packing=/^((?:start|postpone):packing):(?:move|trip)$/.exec(topic);
  const parents=packing ? [packing[1]] : [];
  if (topic.startsWith("start:")) parents.push(starting);
  return parents;
}
export function namedStart(topic?:string) {
  return !!topic?.startsWith("start:") || !!topic?.startsWith("postpone:");
}
export function startingTopic(topic?:string) {
  return topic===starting || namedStart(topic);
}

// An earlier worker could treat “stuck on getting started on ...”
// as a literal topic. Its marker still needs to block the same task.
export function* earlierStarts(topic:string) {
  if (!topic.startsWith("start:")) return;
  const item=topic.slice("start:".length);
  // Earlier literal topics had at most six words. The full purpose
  // exceeded that limit. Its unqualified packing key is checked above.
  if (item.includes(":")) return;
  for (const link of ["on","with"])
    for (const article of ["","my ","the ","a ","an "])
      yield starting+" "+link+" "+article+item;
}

export function startLine(line:string,recurring=false) {
  if (!/\b(?:start|started|begin|off)\b/.test(line)) return;
  const current=recurring ? line : line.replace(/ (?:today|tonight|again|(?:right )?now)$/,"")
    .replace(/^(i(?:'m| am| feel)?) (?:still|really|just|completely) /,"$1 ");
  const item=task.exec(current);
  let words=current,topic=starting;
  if (item) {
    if (recurring && item[0].startsWith(" this ") || item[2] && item[1]!=="packing") return;
    const name=item[2] ? item[1]+":"+item[2] : item[1];
    topic="start:"+name;
    const head=current.slice(0,item.index);
    if (/^i(?:(?:'m| am| keep) putting off| put off)$/.test(head) && (recurring || head!=="i put off"))
      return {topic:"postpone:"+name,request:false};
    if (!/ (?:on|with)$/.test(head)) return;
    words=head.replace(/ (?:on|with)$/,"");
  }
  if (difficulty.test(words) && (recurring || !words.startsWith("i get "))) return {topic,request:false};
  if (recurring) return;
  if (help.test(words)) return {topic,request:true};
  if (item && /^i (?:don't|do not) know where to (?:start|begin)$/.test(words) ||
      /^i (?:need|want|could use) (?:some )?help getting started$/.test(words) ||
      /^i (?:can't|cannot) (?:seem to |make myself |(?:bring|get) myself to )(?:start|get started)$/.test(words) ||
      /^i(?:'m| am) stuck and (?:i )?(?:can't|cannot) get started$/.test(words)) return {topic,request:false};
}

// A description of the work waiting for the owner can follow a named
// difficulty. A second request, new task or change of mind must not.
const material="(?:(?:wet|damp|dirty|clean|loose|unopened|unpacked) )?(?:laundry|clothes|towels|sheets|dishes|plates|boxes|bags|books|textbooks|notes|folders?|papers|receipts|forms|letters|files)";
const container="(?:(?:large|small|old|new|red|green|blue|yellow|white|black|brown|metal|plastic|wooden|cardboard|paper|biscuit|cookie|shoe|tea) )?(?:basket|bag|box|folder|drawer|tin|jar|envelope)";
const location="(?:everywhere|(?:on|in|by|under|beside|inside|all over) (?:my|the|a|an) (?:floor|sink|desk|table|counter|bed|shelf|room|cupboard|kitchen|hall|"+container+"))";
const pending=new RegExp("^(?:there (?:is|are) "+material+" |(?:my|the) "+material+" (?:is|are) (?:still )?)"+location+"(?: and "+material+" "+location+")?$");

export function gettingStarted(raw:string,agent?:string) {
  const lines=raw.split(/[.!?;]+/).map(s=>s.trim()).filter(Boolean);
  if (!lines.length || lines.length>2 || lines.length===2 && /^[^.!?;]*[.!?;]*\?/.test(raw)) return;
  const first=startLine(withoutAgentAddress(lines[0],agent));
  if (!first) return;
  if (lines.length===1) return first.request || !raw.includes("?") ? first.topic : undefined;
  if (first.request) return;
  const detail=lines[1];
  if (help.test(detail) || /^(?:how|where) (?:do|can|should) i (?:start|begin)$/.test(detail)) return first.topic;
  if (first.topic===starting || raw.includes("?") || !pending.test(detail)) return;
  // An extra mention of a chore need not describe the named task.
  if (first.topic.endsWith(":paperwork") && /\b(?:laundry|clothes|towels|sheets|dishes|plates)\b/.test(detail) ||
      first.topic.endsWith(":laundry") && /\b(?:dishes|plates|books|textbooks|notes|folders?|papers|receipts|forms|letters|files)\b/.test(detail)) return;
  return first.topic;
}
