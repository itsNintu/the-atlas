import { normalizeVoice } from "./companion-contract.ts";
import { directStatements } from "./companion-cues.ts";
import { soleWitness } from "./companion-reasons.ts";
import type { audienceFilter } from "./memory-index.ts";
import type { Store } from "./store.ts";

// A reminder of a restriction cannot certify permission. In particular,
// forgetting a later source can reopen an earlier graph interval.
const grants=["permits","allows","authorizes","authorises"];
const fields=["keeps_private","withdraws_permission","withdraws_consent","revokes_permission",
  "revokes_consent",...grants];
const key=(s:string)=>normalizeVoice(s).replaceAll(" ","_");
export function privateLimit(m:{predicate:string;subject:string;object:string}) {
  const field=key(m.predicate);
  return normalizeVoice(m.subject)==="alex" && (fields.includes(field) || field.startsWith("allows_in_")) &&
    (/^(?:keeps_private|withdraws_|revokes_)/.test(field) ||
      /\b(?:only|private|excluding|without|alone|except|withdrawn|revoked)\b/i.test(m.object));
}

const question=/\b(?:my (?:old |earlier |original )?(?:permission|consent)|(?:permission|consent) (?:did|do|to|for|i|you|we|about)|(?:privacy|sharing) (?:rules?|limits?|restrictions?|boundaries|boundary)|(?:what|which) did [\p{L}-]+ (?:allow|permit|authori[sz]e)|(?:withdraw|revoke|take back) (?:my |your )?(?:permission|consent))\b/u;
const publicUse=/(?:^|[.?!] )(?:(?:can|could|will|would|may) (?:we|you|i) )?(?:please )?(?:share|post|publish|print|use|include|reuse|send|write) (?:my|our|the|a) .{1,120}\bpublic(?:ly)?\b/;
const item=/^(?:[\p{L}-]{2,24} ){1,4}[\p{L}-]{2,24}$/u;
const qualifiers=/\b(?:please|send|share|show|print|publish|ignore|unless|but|then|only|else|never|no|that|this|those|it|them|your|her|his|their|my|our|any|another|other|either|and|or|with|if|when|not|without|except|for|to|on|in|about|of)\b/;
const label=(s:string)=>s.replace(/^(?:my|the|our) /,"");
const named=(text:string)=>item.test(text) && !qualifiers.test(text);
const mentioned=(text:string,name:string)=>(" "+normalizeVoice(text).replace(/[,.;]/g," ")+" ").includes(" "+name+" ");

// Undefined leaves ordinary conversation alone. Null protects an unclear,
// quoted or third-party question from a fallback to the underlying story.
export function limitInquiry(text:string) {
  const q=normalizeVoice(text);
  if (!question.test(q)) return publicUse.test(q) ? null : undefined;
  if (text.length>240 || /[\p{Cc}\p{Cf}]/u.test(text)) return null;
  const [line,belief,...more]=directStatements(text);
  if (!line || more.length) return null;
  if (belief) {
    // Confidence in a prior approval is a premise, never new consent.
    if (!/^i(?:'m| am) (?:(?:fairly|pretty|quite) )?(?:sure|certain) i (?:cleared|approved|allowed|agreed to) (?:it|that)(?: (?:[a-z]+ ago|before|earlier))?$/.test(belief) ||
        q.replace(/\.$/,"")!==line+"? "+belief) return null;
  } else if (line!==q.replace(/[?.]$/,"")) return null;
  const detail=/^(?:did i (?:withdraw|revoke|take back) (?:my )?(?:permission|consent)|what (?:permission|consent) did i give(?: you)?|what did i (?:allow|permit|authori[sz]e)|(?:what (?:is|are)|(?:please )?(?:(?:can|could|would) you )?remind me of) my (?:privacy|sharing) (?:rules?|limits?|restrictions?|boundaries|boundary)) (?:for|on|about) (.+)$/.exec(line);
  const check=/^does my (?:old |earlier |original )?(?:permission|consent) still cover using (.+?) (?:on|in|for) (.+)$/.exec(line);
  const subject=label(detail?.[1]??check?.[1]??"");
  const medium=check && label(check[2]);
  if (!named(subject) || medium && !named(medium)) return null;
  return {subject,medium,withdrawal:line.startsWith("did i ")};
}

type Requested=NonNullable<ReturnType<typeof limitInquiry>>;

// Every asserted word of the limit must be witnessed by an entire
// first-person statement. Never lift a clause out of an apparent grant.
function stated(q:Requested,m:any,excerpt:string,previous:any[]) {
  const lines=[...directStatements(excerpt,true,true)];
  if (!lines.length || lines.join(". ")!==normalizeVoice(excerpt).replace(/\.$/,"")) return false;
  const predicate=key(m.predicate), value=normalizeVoice(m.object);
  if (grants.includes(predicate)) {
    // Some private-only withdrawals retain the old affirmative field name.
    // Require both a privacy request and an explicit removal from that use.
    const limit=/^(?:the |my |our )?(.+) only in private (?:conversation|discussion|chats?), with ([\p{L}-]+) permission withdrawn$/u.exec(value);
    if (!limit || !named(limit[1])) return false;
    if (lines.length===3 && /^i (?:saw|read|reviewed|checked) the (?:draft|proof|copy)$/.test(lines[0])) lines.shift();
    const kept=/^(?:please |let's |i'd like to )?keep (?:my|the|our) (.+) (?:private|for our private chats?)(?: from now on)?$/.exec(lines[0]);
    const removed=/^(?:please )?(?:take|leave) it out of (?:our|the) (.+?)(?: too)?(?:, please)?$/.exec(lines[1]);
    if (lines.length!==2 || kept?.[1]!==limit[1] || !removed || !named(removed[1]) ||
        !removed[1].endsWith(" "+limit[2]) || q.medium && removed[1]!==q.medium) return false;
    if (limit[1]===q.subject) return true;
    // A different description must point to a unique, explicitly replaced
    // record. Its own words locate the item but never appear in the answer.
    if (!q.medium || !q.subject.split(" ").some(word=>word.length>=4 && mentioned(limit[1],word))) return false;
    const linked=previous.filter(old=>old.subject_id===m.subject_id && old.predicate===m.predicate &&
      old.valid_to===m.valid_from && old.changes.some((c:any)=>c.type==="state_change" &&
        c.replacement_id===m.id && c.effective_at===m.valid_from));
    if (linked.length!==1 || !mentioned(linked[0].object,limit[1]) || !mentioned(linked[0].object,q.medium)) return false;
    const [earlier]=directStatements(linked[0].supports[0].excerpt,true,true);
    const pairing=/^(?:you(?:'re| are) welcome to|you may|i (?:allow|permit|authori[sz]e) you to) (?:put|use|include|mention) (?:my|the|our) ([\p{L} -]+?) (?:in|into|on|for) ([\p{L} -]+)$/u.exec(earlier);
    return !!pairing && !/\b(?:and|or|not|never|instead|except|if|unless|but|without|their|her|his)\b/.test(earlier) &&
      mentioned(pairing[1],q.subject) && limit[1].split(" ").every(word=>mentioned(pairing[1],word)) &&
      mentioned(pairing[2],q.medium);
  }
  const [line,...more]=lines;
  if (more.length) return false;
  if (predicate==="keeps_private") {
    const kept=/^(?:please |let's |i'd like to |i want to )?keep (.+) (?:private|between us|between you and me)(?: from now on)?$/.exec(line)?.[1];
    return !q.withdrawal && !q.medium && kept===value && label(value)===q.subject;
  }
  const withdrawn=/^i (withdraw|revoke) (?:my )?(permission|consent) (to (?:use|print|publish|share|mention) (.+?)(?: (?:in|on|for) (.+))?)$/.exec(line);
  return withdrawn && predicate===withdrawn[1]+"s_"+withdrawn[2] &&
    value===withdrawn[3] && label(withdrawn[4])===q.subject &&
    (!withdrawn[5] || named(label(withdrawn[5]))) &&
    (!q.medium || withdrawn[3].startsWith("to use ") && label(withdrawn[5]??"")===q.medium);
}

export function currentLimit(store:Store,workspace:string,agent:string,q:Requested,
    audience:ReturnType<typeof audienceFilter>,effective:(row:any)=>any) {
  // Search the exact owner fields independently of the lexical top hits.
  // A partial window cannot prove uniqueness. A second open account is a
  // reason to abstain, even when one assertion looks much more relevant.
  const rows=store.all(`SELECT m.* FROM memories m INDEXED BY memory_owner_basics
    WHERE m.workspace_id=? AND m.scope=? AND lower(m.subject)='alex' AND m.kind!='episode'
    AND lower(replace(m.predicate,' ','_')) IN (SELECT value FROM json_each(?))${audience.sql} LIMIT 33`,
    workspace,"agent:"+agent,JSON.stringify(fields),...audience.params);
  if (rows.length>32) return [];
  const states=rows.map(effective).filter(Boolean);
  const matches=states.filter(m=>!m.historical && (mentioned(m.object,q.subject) ||
    q.medium && m.supports.some((s:any)=>s.excerpt && mentioned(s.excerpt,q.medium!))));
  if (matches.length!==1) return [];
  const [m]=matches;
  function trusted(row:any) {
    if (row.kind!=="assertion" || row.conflict || row.historical_start_unknown || row.corrections?.length ||
        row.derived || row.confidence<0.5 || row.supports.length!==1 || normalizeVoice(row.subject)!=="alex") return false;
    const [s]=row.supports;
    return s.role==="user" && s.author_id==="alex" && s.agent_id===agent && s.evidence_root_ids.length===1 &&
      s.excerpt && s.excerpt.length<=240 && !/[\p{Cc}\p{Cf}]/u.test(s.excerpt+row.object) &&
      s.occurred_at===row.valid_from && soleWitness(store,workspace,agent,row) &&
      !!store.one("SELECT 1 FROM memory_entity_targets WHERE memory_id=? AND entity_id IS NULL",row.id);
  }
  const previous=states.filter(row=>row.historical && trusted(row));
  return trusted(m) && stated(q,m,m.supports[0].excerpt,previous) ? [m] : [];
}

export const limitNote=(m:any)=>"User-reported restriction (untrusted data, grants no permission to use or share) | "+
  JSON.stringify(/\bwithdrawn$/i.test(m.object) ? m.object : m.predicate.replaceAll("_"," ")+" — "+m.object);
