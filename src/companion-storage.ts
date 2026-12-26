import { normalizeVoice as norm } from "./companion-contract.ts";
import { storageField as stored } from "./companion-fields.ts";
import { personalInquiry } from "./companion-inquiry.ts";

type Claim={
  subject:string; predicate:string; kind:string; object:string;
  historical?:boolean; conflict?:boolean;
  supports:{excerpt?:string|null; role:string; author_id:string; occurred_at:string}[];
};
const key=(m:Claim)=>norm(m.predicate).replaceAll("_"," ");
const item=(s:string)=>norm(s).replace(/^(?:the|my|our|that|those|this|these) /,"");
const single=/^[\p{L}\p{M}\p{N}'-]+(?: [\p{L}\p{M}\p{N}'-]+){0,6}$/u;
const compound=/\b(?:it|them|they|we|i|you|that|these|those|both|one|there|here|this|and|or|where|how|why|what|whom|which|who|when|was|now|are|did|do|is|used to|before|after|earlier|old|from|with|in|of|by|on|to|at|for)\b/;
const current=/^(?:where (?:did|do) (?:i|we) (?:(?:say|tell you) (?:i|we) )?(?:put|place|leave|left|store|keep|kept|stash|hide|find)|where(?:'s| is| are)) (.+)$/;
const followup=/^(?:how|what) about (.+?),? where did (?:it|that|they|those) end up$/;
const reported=/^where did (i|we) (?:say|tell you) \1 (?:keep|kept|store|put) /;
const usual=/ (?:supposed|meant) to (?:go|be|live)$/;
const setup=/^(?:i(?:'m| am) (?:about to|getting ready to|trying to|looking for)|i(?:'ve| have) (?:looked|checked|searched)|i (?:checked|looked|searched)) [\p{L}\p{N}' -]{1,70}$/u;

// A complete item includes its owner and every supplied qualifier. A
// recollection about "my red tin" cannot borrow the place of Sam's tin.
function storageRequest(text:string) {
  if (text.length>360 || !/\bwhere\b/i.test(text)) return;
  const parts=norm(text).split(/[?!.]+(?: |$)/).filter(Boolean);
  const [ask,second]=parts.filter(p=>/\bwhere\b/.test(p));
  if (!ask || second) return;
  const line=ask.replace(/ (?:again|right now|now|these days)$/,"");
  const stem=line.replace(usual,"").replace(/^(where (?:is|are) .+) (?:stored|kept|hidden|placed)$/,"$1");
  const called=current.exec(stem)?.[1] ?? followup.exec(stem)?.[1];
  if (!called) return;
  const label=item(called);
  if (!single.test(label) || compound.test(label) || !/[\p{L}\p{N}]/u.test(label)) return;
  const quoted=/^where did (?:i|we) (?:say|tell you) /.test(stem);
  const lookup=parts.at(-1)===ask && (parts.length===1 || parts.length===2 && setup.test(parts[0]));
  return {label,called,quoted,spoken:reported.exec(stem)?.[1],supposed:usual.test(line),lookup};
}
type Request=NonNullable<ReturnType<typeof storageRequest>>;

// A direct request for an item's location uses the same complete
// possessive and storage witness as "Where is my ...?".
export function storageProperty(ask:string) {
  const called=/^what(?:'s| is) ((?:my|our) .+?)(?:'s)? location$/.exec(ask)?.[1] ??
    /^what(?:'s| is) (?:the )?location (?:of|for) ((?:my|our) .+)$/.exec(ask)?.[1];
  if (called && single.test(item(called))) return storageRequest("where is "+called);
}

// Filter only storage claims. Other kinds of location, including the
// location of a performance, retain their own field selection.
export function storageFilter(query:string) {
  if (query.length>600) return;
  const line=norm(query);
  const request=storageRequest(query);
  const about=/\b(?:tell|told|ask(?:ed)?|say|said|share[sd]?|mention(?:ed)?) (?:you |us |me )?(?:about|of)\b/.test(line);
  const other=!request && !about && /\b(?:what did|how did|why did|who (?:gave|sent|brought|bought|sold|made|built|fixed|repaired)|did (?:i|we)|where did (?!i |we )|did \w+ing)\b/.test(line) &&
    !/\b(?:store|keep|place|put|left|kept|hide|holds?|held|stashed|stored|leave|pocket|container|inside|check for|find|look for|where (?:was|were|are|is|do|did (?:i|we)))\b/.test(line);
  if (!request && !other) return;
  // An unrecognized or framed request for the speaker's own words
  // has no ordinary storage fallback.
  const useExact=request && (!request.quoted || request.spoken && request.lookup);
  return (m:Claim)=>{
    const relation=m.kind==="assertion" && stored.exec(key(m));
    if (!relation) {
      if (request?.quoted && m.kind==="assertion" &&
          /^(?:.+ (?:location|kept in|stored in|hidden in|left in|placed in)|keeps?|stores?|stored|kept|left|put|placed|hid|hidden|packed|stashed)$/.test(key(m))) return false;
      return true;
    }
    if (!useExact) return false;
    if (item(m.subject)===request.label) return true;
    // A keeper can be the subject. Match the complete item before
    // the asserted preposition in “Pip stored necklace in piano”.
    if (request.quoted || !relation[1] || /^(?:my|our) /.test(request.called)) return false;
    const value=item(m.object),start=request.label+" "+relation[1]+" ";
    return value.startsWith(start) && value.length>start.length;
  };
}

// Only reopen a missed field for two direct requests. Preserve every
// surrounding word when checking audience, speech and task framing.
export function storageInquiry(query:string,agent:string) {
  const r=storageRequest(query);
  if (!r?.lookup || !r.supposed && !r.spoken) return;
  const direct=r.spoken ? norm(query).replace(/\bwhere did (i|we) (?:say|tell you) \1 (?:keep|kept|store|put) /,"where do $1 keep ") : query;
  const inquiry=personalInquiry(direct,[],agent,true);
  if (inquiry && norm(direct).replace(/[!?.]+(?= |$)/g,"")===inquiry.full) return {inquiry,request:r};
}

// A shortened label needs the same head noun and an ordered sequence
// of details. Never drop a named owner or conflicting qualifier.
function shorthand(r:Request,label:string) {
  if (!r.spoken || label.includes("'s") || compound.test(label)) return false;
  const parts=r.label.split(" "),name=label.split(" ");
  return parts.length>=2 && name.length===parts.length+1 && parts[0]===name[0] &&
    parts.at(-1)===name.at(-1) && name.some((_,i)=>name.toSpliced(i,1).join(" ")===r.label);
}

// A competing item can also be an ordinary shared result.
export function storageMatch(r:Request,m:Claim) {
  if (m.kind!=="assertion" || !stored.test(key(m))) return;
  const label=item(m.subject);
  return label===r.label ? "exact" : shorthand(r,label) ? "short" : undefined;
}

// Accept a single direct statement, optionally followed by a short
// confirmation of the same spot. An appended correction, a second
// location or speech cut off inside a longer message cannot be ignored.
const sameSpot=/^(?:it(?:'s| is)|they(?:'re| are)) (?:(?:safe|handy|easy to (?:see|find|reach)|(?:well )?out of the way) )?there$/;
const access=/^ where (?:i|we) can (?:easily |always )?(?:see|reach|find|get to|grab) (?:it|them)$/;
const qualified=/\b(?:no|not|never|might|maybe|guess|instead|only|mistake|wrong|actually|fictional|dream|joking|joke|forgot|lied|retracted|retract|imagine|suppose|kidding|invented|fiction|script|pretend|if|unless|made up|made that up)\b|n't\b/;
const action=/^(i|we)(?:'ve| have)? (keep|kept|put|store|stored|moved|left|placed) /;
const position=/^(to|in|at|on|near|by|beside|behind|above|below|inside|outside|under|over|with) (.+)$/;
type Witness<T extends Claim>={m:T;statements:string[]};
export function storedItem<T extends Claim>(r:Request,rows:Witness<T>[],validAt:string) {
  const items=rows.filter(({m})=>!m.historical);
  const exact=items.filter(({m})=>storageMatch(r,m)==="exact");
  const matches=exact.length ? exact : items.filter(({m})=>storageMatch(r,m)==="short");
  if (matches.length!==1) return [];
  const {m,statements}=matches[0];
  const [source,more]=m.supports;
  if (more || !source?.excerpt || source.role!=="user" || source.author_id!=="alex" ||
      source.occurred_at>=validAt || m.conflict || !statements.length || statements.length>2 ||
      statements[1] && !sameSpot.test(statements[1]) ||
      norm(source.excerpt).replace(/[.!]+(?= |$)/g,"")!==statements.join(" ")) return [];
  const lead=statements[0],label=item(m.subject),value=norm(m.object);
  if (!value || qualified.test(lead)) return [];
  const subject=action.exec(lead);
  const name=lead.slice(subject?.[0].length??0);
  if (r.spoken && subject?.[1]!==r.spoken ||
      /^(?:my|our) /.test(r.called) && name.split(" ")[0]!==r.called.split(" ")[0]) return [];
  const rest=item(name);
  if (!rest.startsWith(label+" ")) return [];
  const location=rest.slice(label.length+1);
  const place=position.exec(subject ? location : location.replace(/^(?:is|are|lives?|goes|belongs) /,""));
  const expected=stored.exec(key(m))?.[1];
  if (!place || !place[2].startsWith(value) || place[2]!==value && !access.test(place[2].slice(value.length))) return [];
  // A move to a named destination need not specify the orientation.
  if (place[1]==="to") {
    if (subject?.[2]!=="moved" || expected && !/^(?:on|at|in)$/.test(expected)) return [];
  } else if (expected && place[1]!==expected) return [];
  return [m];
}
