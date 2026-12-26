import { directStatements } from "./companion-cues.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { personalAccounts, type CompanionRead } from "./companion-evidence.ts";
import type { Memory } from "./memory.ts";
import type { Actor, Store } from "./store.ts";

// A family introduction can help locate an event involving someone with
// that name. It cannot create a relationship edge or answer an identity
// question. A supported assertion about the role takes precedence.
const past=new Map(Object.entries({
  bring:"brought",buy:"bought",give:"gave",hand:"handed",leave:"left",lend:"lent",mail:"mailed",
  make:"made",offer:"offered",send:"sent",show:"showed",sing:"sang",teach:"taught",write:"wrote",
}));
const request=/^what did my (sister|brother|cousin|aunt|uncle|niece|nephew|daughter|son) ([a-z]{3,}) (me|us) (.+)\?$/;
const vague=/\b(?:this|that|these|those|my|our|me|her|his|their|your|him|you|when|which|i|who|how|and|or|ever|first|last|second|place|event|time|spot|day|thing|same|next|old one)\b/;
const place=/^(?:at|near|during|after|before|by|inside|outside|in) (?:the|a|an) [\p{L}-]+(?: [\p{L}-]+){0,3}$/u;
const day=/^the day we (?:had|took|made) (?:a|an|the) (.+)$/;
export function familyEvent(query:string) {
  if (query.length>200) return;
  const match=request.exec(normalizeVoice(query));
  if (!match) return;
  const [,role,action,recipient,setting]=match;
  const verb=past.get(action);
  if (!verb) return;
  if (place.test(setting) && !vague.test(setting)) return {role,verb,recipient,place:setting};
  const outing=day.exec(setting)?.[1];
  if (outing && /^[\p{L}-]+(?: [\p{L}-]+){1,6}$/u.test(outing) && !vague.test(outing) &&
      / (?:near|at|on|in|by|inside|outside) (?:the|a|an) /.test(outing))
    return {role,verb,recipient,outing};
}
type Event=NonNullable<ReturnType<typeof familyEvent>>;
type Account=ReturnType<typeof personalAccounts>[number];

function direct(account:Account) {
  const lines=[...directStatements(account.passage,true,true)];
  return normalizeVoice(account.passage).replace(/[.!]+(?= |$)/g,"")===lines.join(" ") ? lines : [];
}
const ungrounded=/\b(?:joke|kidding|joking|pretend|dream\w*|imagine\w*|fiction\w*|mistaken|wrong|line|lines|dialogue|screenplay|character|story|rehears\w+|script|testing your memory|using a pseudonym|made (?:that|it|this) up|disregard|quot\w+|i meant|i lied|a lie|scratch that|none of this|i made a mistake|a different|another person|made up|reading from|(?:passage|part) (?:from|of) (?:a|an|the|my|our) (?:novel|book|movie|film|play)|retract\w*|correction|forget (?:this|that)|was (?:in|from) (?:a|the) (?:book|movie|film|novel|play))\b/;
const doubt=/\b(?:if|unless|perhaps|probably|maybe|never|not|no|instead|but|except|or|rather than|actually|somebody|someone)\b|n't\b/;
function introduction(accounts:Account[],role:string) {
  const lead=new RegExp("^(?:[Ii] (?:met|called|joined|visited|saw|spoke to|went with|was with) my |[Mm]y )"+role+
    " (\\p{Lu}[\\p{Ll}\\p{M}]{1,30})(?=(?:['’]s (?:been|gone)| (?:[a-z]{3,}ed|[a-z]{2,}ing|was|is|had|has|came|went|took|gave|left|made|brought|sent|told|at|on|in|before|after|for|with|to)\\b))","u");
  const title=new RegExp("\\b"+role[0].toUpperCase()+role.slice(1)+" (\\p{Lu}[\\p{Ll}\\p{M}]{1,30})(?=$|[.,!] | [a-z])","u");
  const names=new Set<string>();
  let clue;
  for (const account of accounts) {
    const lines=direct(account);
    if (!lines.length || lines.some(line=>doubt.test(line))) return;
    const match=lead.exec(account.passage);
    if (ungrounded.test(lines.join(" "))) return;
    const reference=match ?? title.exec(account.passage);
    if (!reference || lines.join(" ").split(role).length!==2) return;
    names.add(reference[1]);
    if (names.size>1 || match && !lines[0].startsWith(normalizeVoice(match[0]))) return;
    if (match) clue={name:match[1],source:account.source};
  }
  return clue;
}

// A complete directed action and a concrete detail must share a
// sentence. An adjacent sentence can locate the same day's outing.
function describes(event:Event,name:string,account:Account) {
  const lines=direct(account);
  if (!lines.length || ungrounded.test(lines.join(" "))) return false;
  // A second giver, a correction or an explicit refusal makes this report ambiguous.
  if (lines.join(" ").split(" "+event.verb+" "+event.recipient+" ").length!==2 ||
      lines.some(s=>/\b(?:never|not|no (?:such|gift|one)|nothing|nobody|neither)\b|n't\b/.test(s))) return false;
  const lead=name+" "+event.verb+" "+event.recipient+" ";
  if (!account.passage.split(/[.!]+ /).some(s=>s.startsWith(lead))) return false;
  const actions=lines.filter(line=>line.startsWith(normalizeVoice(lead)+" "));
  if (actions.length!==1 || doubt.test(actions[0])) return false;
  const tail=actions[0].slice(normalizeVoice(lead).length+1);
  const where=event.place;
  if (where && !tail.endsWith(" "+where)) return false;
  const object=where ? tail.slice(0,-where.length-1) : tail;
  if (!/^(?:a|an|the|some|my|our|his|her|their) [\p{L}-]+(?: [\p{L}-]+){0,8}$/u.test(object) ||
      /\b(?:someone|something|anything|item|thing|one|it|things|but|and|when|while|before|after|during|from|with|in|at|on|again|tomorrow|tonight|today|yesterday|then|earlier|next|last|ago|later|another|\w+day|week|month|year|i|we|you)\b/.test(object)) return false;
  if (where) return true;
  if (lines.some(line=>/\b(?:different|separate|apart|another|next|last|previous|following|later|earlier|ahead|ago|before|after|tomorrow)\b/.test(line))) return false;
  const i=lines.indexOf(actions[0]);
  const outing=/^we (?:had|made|took|stopped for) (?:a|an|the) (.+)$/;
  const samePlace=(s:string)=>s.replace(/ (?:by|beside|next to) /," by ");
  return !!event.outing && lines.some((line,j)=>Math.abs(i-j)===1 &&
    samePlace(outing.exec(line)?.[1]??"")===samePlace(event.outing!));
}

// An explicitly different person with that name leaves a first-name
// match ambiguous. A longer surname in its own right is a different label.
function anotherName(account:Account,name:string,role:string) {
  const line=normalizeVoice(account.passage);
  if (/\b(?:someone else|somebody else|a different|another|same name|namesake|(?:two|both) (?:people|friends|women|men))\b/.test(line)) return true;
  if (line.includes(" called "+name) || line.includes(" named "+name)) return true;
  const before=new RegExp("\\b(?:my|our|her|his|their) (?:[\\p{L}-]+ ){1,3}"+name+"(?![\\p{L}\\p{M}-])","gu");
  for (const match of line.replaceAll(", "," ").matchAll(before))
    if (match[0]!=="my "+role+" "+name) return true;
  return line.includes(name+" is my ") || line.includes(name+"'s my ");
}

// A current assertion can veto a first-name association. Even a match
// here cannot establish a positive link. FTS handles non-ASCII case
// folding, then the normal visibility and temporal checks decide.
type VetoRead={
  store:Store; workspace:string; scopes:string[]; recordedAt:string;
  restricted:{sql:string; params:string[]};
  prime:(rows:any[])=>unknown; current:(row:any)=>any;
};
export function familyGuard(at:VetoRead,event:Event) {
  return (name:string)=>{
    // Both terms come from closed role names or a single letter-only
    // proper name. Keep the match expression literal.
    if (!/^[\p{L}\p{M}]+$/u.test(name)) return false;
    const query='"'+event.role+'" OR subject:"'+name+'" OR object:"'+name+'"';
    const rows=at.store.all(`SELECT m.* FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid
      WHERE memory_search MATCH ? AND m.workspace_id=? AND m.scope IN (SELECT value FROM json_each(?))
        AND m.kind='assertion' AND m.recorded_from<=? ${at.restricted.sql} LIMIT 17`,
      query,at.workspace,JSON.stringify(at.scopes),at.recordedAt,...at.restricted.params);
    if (rows.length>16) return false;
    at.prime(rows);
    return !rows.some(m=>{
      const claim=at.current(m);
      if (!claim || claim.historical) return false;
      const predicate=normalizeVoice(claim.predicate).replace(/[_-]/g," ");
      return normalizeVoice(claim.subject+" "+predicate+" "+claim.object).split(/[ _-]/).includes(event.role) ||
        /^(?:is|relationship|relation|role|friend|has .+)$/.test(predicate);
    });
  };
}

// Both lookups are bounded and fail closed on overflow. Only the event
// goes into the prompt. The introduction remains a typed citation so a
// host can trace why that particular passage was suggested.
export function familyAccount(memory:Memory,actor:Actor,at:CompanionRead,event:Event) {
  if (!at.allowFamily) return;
  const read=(term:string)=>personalAccounts(memory,actor,at,[term],"complete");
  const direct=read(event.role);
  const role="My "+event.role;
  const self=direct.filter(row=>describes(event,role,row));
  if (self.length===1) return {source:self[0].source,passage:self[0].passage,via:"event" as const};
  const clue=introduction(direct,event.role);
  if (!clue || ["alex",normalizeVoice(at.agent)].includes(normalizeVoice(clue.name))) return;
  if (at.recent?.some(line=>normalizeVoice(line).includes(normalizeVoice(clue.name))) || !at.allowFamily(clue.name)) return;
  const named=read(clue.name);
  if (!named.some(row=>row.source.memory_id===clue.source.memory_id) ||
      named.some(row=>anotherName(row,normalizeVoice(clue.name),event.role))) return;
  const found=named.filter(row=>row.source.memory_id!==clue.source.memory_id && describes(event,clue.name,row));
  if (found.length!==1) return;
  const {source,passage}=found[0];
  return {source,passage,via:"association" as const,matched_by:clue.source};
}
