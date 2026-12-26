import { rootWord } from "./companion-links.ts";
import { queryTerms } from "./memory-index.ts";

type Fact = { subject:string; predicate:string; object:string; kind:string; historical?:boolean; conflict?:boolean };
const normalized=(text:string)=>text.normalize("NFKC").toLowerCase().replaceAll("’","'").replaceAll("_"," ").trim();
const label=(text:string)=>normalized(text).replace(/^(?:the|our|my) /,"");
const terms=(text:string)=>queryTerms(normalized(text)).map(rootWord);
const group=(text:string)=>new Set(terms(text));
const properties=[
  ["fee fees dues", /\b(?:fees?|dues)\b/],
  ["price cost charge", /\b(?:price|costs?|charge)\b/],
  ["supplier provider vendor", /\b(?:supplier|supplied by|provider|provided by|vendor)\b/],
  ["owner ownership", /\b(?:owner|ownership|owned by|belongs to)\b/],
  ["maker manufacturer", /\b(?:maker|manufacturer|(?:made|built|manufactured|produced) by)\b/],
  ["address location", /\b(?:address|location|located)\b/],
  ["schedule timetable", /\b(?:schedule|scheduled|timetable)\b/],
  ["buyer purchaser", /\b(?:buyer|purchaser|(?:bought|purchased) by)\b/],
  ["borrower", /\b(?:borrower|borrowed by|(?:on loan|lent|loaned) to)\b/],
] as const;
const alternativeFor=(property:string)=>properties.find(([labels])=>labels.split(" ").includes(property))?.[1];
const literalProperty=/(?:^| )(?:number|id|identifier|code|brand|model|size|material|colou?r|(?:expiration|expiry|issue) date)$/;
const namedProperty=(name:string)=>literalProperty.test(name) || !!alternativeFor(name.split(" ").at(-1)!);
const compoundProperty=/\b(?:and|or|who|what|when|where|which|how|is|are|of|for|in|on|to|favou?rite)\b/;
const locationField=/^(?:location|address|(?:is |are )?(?:kept|stored|located|held|placed|lives?|rests?|sits?|stands?) (?:at|in|on|by|under|over|inside|behind|beside|below|above|near|outside))$/;
export const storageField=/^(?:is )?(?:kept|stored|hidden|left|placed|stowed|stashed|packed)(?: (in|on|behind|near|at|under|over|by|below|above|inside|outside|beside|with))?$|^storage location$/;

// A plain label ("Transit permit") can reach generic ranking even on
// an owner read. A subject hit alone does not answer a property question.
// Only narrow the already authorized packet, never look up another row.
export function propertyFilter(query:string,packet:Fact[]) {
  if (query.length>200) return;
  const source=normalized(query).replace(/^i\b[^.!?;]+[.!]\s+/,"");
  if (/^(?:my|our) /.test(source) && !source.endsWith("?")) return;
  const ask=source.replace(/[?.]$/,"")
    .replace(/^(?:(?:can|could|would|do) you )?(?:please )?(?:remind me(?: of)?|tell me|remember|recall) /,"")
    .replace(/^what ((?:my|our) .+) is$/,"what is $1")
    .replace(/ (?:again|now|currently)$/,"");
  // Conversely, an identifier gives no place to look for an item.
  // Keep dedicated storage predicates and room numbers on their own path.
  const where=/^where(?:'s| is) (?:my|our) ([\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,6})$/u.exec(ask);
  if (where && !compoundProperty.test(where[1])) return (m:Fact)=>{
    const field=normalized(m.predicate);
    return m.kind!=="assertion" || /\b(?:room number|address|location)$/.test(field) ||
      !(namedProperty(field) || /^number of /.test(field) || field==="value" && namedProperty(label(m.subject)));
  };
  const front=/^(?:what|which) (.+?) is ((?:my|our) .+)$/.exec(ask) ??
    /^(?:what(?:'s| is) )?(?:the )?(.+?) (?:of|for) ((?:my|our) .+)$/.exec(ask);
  const phrase=front ? front[2]+" "+front[1] : ask.replace(/^what(?:'s| is) /,"");
  const parts=/^(my|our) ([\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){1,7})$/u.exec(phrase);
  if (!parts || compoundProperty.test(parts[2])) return;
  const [,owner,description]=parts;
  if (!namedProperty(description)) return;
  const matches=packet.filter(m=>{
    if (m.kind!=="assertion" || m.historical) return false;
    const subject=normalized(m.subject),field=normalized(m.predicate);
    if (subject==="alex") return owner==="my" && field===description.replace(/'s\b/,"");
    if (/^(?:my|our) /.test(subject) && !subject.startsWith(owner+" ")) return false;
    const item=label(subject);
    if (item===description) return field==="value";
    const requested=description.startsWith(item+"'s ") ? description.slice(item.length+3) :
      description.startsWith(item+" ") ? description.slice(item.length+1) : "";
    if (!requested || front && front[1]!==requested) return false;
    // "Number of handles", "phone number" and "serial number"
    // are different fields. The field can repeat the item's head noun.
    if ((" "+field).endsWith(" "+requested) && (" "+item+" "+requested).endsWith(" "+field)) return true;
    if (requested==="location") return locationField.test(field) || storageField.test(field);
    if (/^colou?r$/.test(requested)) return /^colou?r$/.test(field);
    return alternativeFor(requested)?.exec(field)?.[0]===field;
  });
  return (m:Fact)=>matches.length===1 && matches[0]===m && !m.conflict;
}

// A list can ask for two independent properties. When both have
// live evidence on a common subject, drop unrelated properties of
// that subject and of the people it links to.
function requestedPair(q:string,packet:Fact[]) {
  const pair=/^(?:name|list|give me|identify|show me) (.+?) and (.+)$/.exec(q);
  if (!pair || packet.length<2 || /\b(?:and|or)\b/.test(pair[2])) return;
  const matches=pair.slice(1).map(part=>{
    const field=group(part.split(/ (?:in|of|from|for) (?:my|the|our) /)[0]);
    if (field.has("first")) {field.add("open");field.add("start")}
    if (field.has("last")) {field.add("clos");field.add("end")}
    return packet.filter(m=>m.kind==="assertion" && useful(m.predicate).some(w=>field.has(w)) &&
      overlaps(useful(m.subject),group(q)).length);
  });
  const [a,b]=matches;
  if (a.length===1 && b.length===1 && a[0]!==b[0] && a[0].subject===b[0].subject)
    return (m:Fact)=>m===a[0]||m===b[0];
}

// A new date supplies neither the earlier date nor a reason for moving
// it. Use only the effective claims in this packet. The time Atlas learned
// or last saw a plan cannot supply either missing detail.
const slot=/\b(?:date|day|time|slot|schedule|(?:re)?scheduled (?:for|to)|booked for|planned for|starts at|meets on)$/;
const shift=/\b(?:mov(?:ed?|ing)|chang(?:ed?|ing)|reschedul(?:ed?|ing)|postpon(?:ed?|ing)|(?:shift|delay|switch)(?:ed|ing)?|different (?:day|date|time))\b/;
const priorSlot=/\b(?:previous(?:ly)?|original(?:ly)?|prior|(?:old|earlier) (?:day|date|time))\b/;
const framing=group("our us date time slot schedule plan book remind remember set got get now before previous previously "+
  "original originally prior different come prompted made reason cause because");
function activity(text:string) {
  const item=text.replace(/\b(?:what|which|different|earlier|prior|old|previous|original) day\b| day$/,"")
    .replace(/\b(?:old|earlier) (?=date|time)/,"");
  return queryTerms(item)
    .filter(w=>!shift.test(w)).map(rootWord).filter(w=>!framing.has(w)).join(" ");
}
function planFilter(q:string,packet:Fact[]) {
  if (q.length>300) return;
  const why=/\b(?:why|how come|what (?:prompted|made|caused)|reason)\b/.test(q) && shift.test(q);
  const prior=/\b(?:date|day|time|when|slot)\b/.test(q) &&
    (priorSlot.test(q) || /\bbefore\b/.test(q) && shift.test(q));
  if (!prior && !why) return;
  // Preserve comparisons and separate questions about the new time.
  if (/\b(?:and|or|also|both|compare|versus)\b/.test(q.replace(/\b(?:day|date) and (?:what )?time\b/,"date")) &&
      !(prior && why && !/\b(?:new|now|current)\b/.test(q))) return;
  const calendar=(m:Fact)=>{
    const field=normalized(m.predicate);
    return m.kind==="assertion" && (slot.test(field) ||
      !!dateValue(m.object.split(/ at /i)[0]) ||
      (/\bplan$/.test(field) || shift.test(field)) && /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|noon|midnight|\d\d?:\d\d)\b/i.test(m.object));
  };
  if (!packet.some(calendar) && !(prior && packet.some(m=>reason.test(normalized(m.predicate))))) return;
  // A plan can be a named subject or a field of the speaker. Preserve
  // its qualifiers so two activities sharing a noun cannot swap dates.
  const name=activity(q);
  return (m:Fact)=>{
    const field=normalized(m.predicate),value=normalized(m.object);
    const subject=label(m.subject);
    if (!name || name!==activity(subject==="alex" ? field : subject)) return false;
    return why && (reason.test(field) || reason.test(value) || /\b(?:so that|owing to)\b/.test(value)) ||
      prior && calendar(m) && (m.historical || priorSlot.test(field) || /^(?:previously|originally) /.test(value));
  };
}

const componentQuestion=/^what (?:colou?r|shade|hue) is (?:the )?([\p{L}-]+(?: [\p{L}-]+){0,2}) (?:of|on) (.+)$/u;
function componentMatch(part:RegExpExecArray) {
  const parts=useful(part[1]);
  return (m:Fact)=>label(m.subject)===label(part[2]) && !!parts.length && matchesDetail([...parts,rootWord("color")],m);
}
export function fieldFilter(query:string,packet:Fact[],joined=false,topic=false) {
  const q=plain(query);
  // Topic ranking (e.g. “travel” in “travel bag”) cannot substitute
  // a different item or component for the one explicitly requested.
  const component=componentQuestion.exec(q);
  if (component) return componentMatch(component);
  // These narrow questions need evidence across fields or versions.
  // If the detailed read was skipped, the generic packet cannot stand
  // in for it. This only removes material from a protected response.
  if (!joined && (
      /^(?:who|which|what|when) /.test(q) && arrival.test(q) && rank.test(q) ||
      countQuestion.test(q) && /\b(?:stored|kept|located) (?:by|at|in|near|beside|under|behind)\b/.test(q) ||
      /^why (?:did|was) (?:the|our|my) .+? (?:in|of|at) (?:our|the|my) .+? (?:miss|skip|absent) /.test(q) ||
      /^was it .+? who (?:gave|gifted|donated) /.test(q) ||
      /^did (?:i|we) (?:lend|loan) .+? to /.test(q) ||
      /^(?:where |did (?:we|i) ever |why did (?:i|we) (?:move|relocate) )/.test(q) &&
        (earlier.test(q) || /\b(?:ever|for (?:the|my|our))\b/.test(q)) &&
        packet.some(m=>{
          const item=holding.exec(normalized(m.predicate))?.[1];
          return item && phrase(q,item);
        })
  )) return ()=>false;
  const plan=/[?;.!]\s*\p{L}/u.test(query) ? undefined : planFilter(q,packet);
  if (plan) return plan;
  if (topic) return joined ? undefined : propertyFilter(query,packet);
  // On a protected turn without an eligible join, a role in a matching
  // group cannot grant the rest of the packet (e.g. a member's contacts).
  if (!joined && /^(?:why|what|which|how|where|when|who|was|is) /.test(q) && packet.some(m=>{
    const role=intro.exec(normalized(m.predicate))?.[1];
    return role && phrase(q,role) && overlaps(terms(label(m.subject)),group(q)).length;
  })) return ()=>false;
  if (!joined && positions(q).length>1 && packet.some(m=>order(normalized(m.predicate)).length===1)) return ()=>false;
  const propertyMatch=!joined && propertyFilter(query,packet);
  if (propertyMatch) return propertyMatch;
  if (query.length>160) return;
  const pair=requestedPair(q,packet);
  if (pair) return pair;
  if (!query.trim().endsWith("?")) return;
  const ask=normalized(query).slice(0,-1);
  const named=/^(?:did|does|has|is|was|will) (?:the|my|our) [\p{L}-]+ (?:called|titled|named) ([\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4}?) (?:have|has|had|ever|need|cost|come|arrive)\b/u.exec(ask)?.[1];
  const request=/^who (?:sent|made) (?:me |us )?(?:a |the )?request to ([\p{L}-]+) ([\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,3})$/u.exec(ask);
  if (request) return (m:Fact)=>label(m.subject)===label(request[2]) && /\b(?:requested|asked|request)\b/.test(normalized(m.predicate)) &&
    group(m.predicate).has(rootWord(request[1]));
  if (named) return (m:Fact)=>label(m.subject)===named;
  if (!/^(?:my|our) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){1,6}$/u.test(ask) ||
      /\b(?:who|what|which|when|how|and|or|about|with|from|for|on|at|in|is|was|are|were)\b/.test(ask)) return;
  // A short possessive can name a whole subject or a particular field.
  // Keep the longest complete subject, then check its requested property.
  const subject=label(ask).replace(/'s\b/g,"");
  const exact=packet.map(m=>label(m.subject)).filter(name=>subject===name || subject.startsWith(name+" "))
    .sort((a,b)=>b.length-a.length)[0];
  const property=exact ? subject.slice(exact.length).trim() : subject.split(" ").at(-1)!;
  const alternative=alternativeFor(property);
  if (!exact) return alternative ? ()=>false : undefined;
  if (!property) return (m:Fact)=>label(m.subject)===exact;
  const keys=useful(property);
  return (m:Fact)=>{
    if (label(m.subject)!==exact || !keys.length) return false;
    if (alternative) return alternative.test(normalized(m.predicate));
    const fields=group(m.predicate);
    return keys.every(k=>fields.has(k));
  };
}

type Assertion=Fact & {
  id:string; subject_id:string; scope:string; historical?:boolean; valid_to?:string;
  changes?:{type:string;replacement_id?:string;effective_at:string}[];
};
type RecordOf<T extends Assertion>={m:T; support:string};
type Lookup<T extends Assertion>={target:(m:T)=>string|undefined;depends:(child:T,parent:T)=>void};
const phrase=(line:string,name:string)=>name.length>1 && (" "+line+" ").includes(" "+name+" ");
const subjectTitle=(s:string)=>label(s).replace(/['’]s\b/g,"");
const plain=(s:string)=>normalized(s).replace(/[^\p{L}\p{M}\p{N}'-]+/gu," ").trim();
const intro=/^(?:has (?:a |an |the )?)?([\p{L}-]+(?: [\p{L}-]+){0,2}) (?:named|called)$/u;
const passive=group("our each both person people man woman someone say tell get take wear miss skipped");
const paints=new Set("red yellow green blue orange brown grey gray black white purple pink violet gold silver indigo jade turquoise beige plum amber rose teal navy ivory maroon yellow crimson scarlet tan magenta lavender cream lilac peach fuchsia charcoal olive sand hazel burgundy ochre aqua coral mauve".split(" ").map(rootWord));
const shade=group("color colour hue shade");
const overlaps=(a:string[],b:Set<string>)=>a.filter(w=>b.has(w));

function matchesDetail(detail:string[],m:Fact) {
  const field=normalized(m.predicate);
  const itself=group(field);
  for (const digit of field.match(/\b\d\b/g)??[]) itself.add(digit);
  if (!detail.some(w=>itself.has(w))) return false;
  return detail.every(w=>itself.has(w) || shade.has(w) &&
    (overlaps([...shade],itself).length || field.endsWith(" in") && terms(m.object).some(t=>paints.has(t))));
}

// A former holder or location needs a continuous history of the same
// assertion. A neighboring date alone does not prove a state change.
// The effective read has already removed corrections and retractions.
export function chain<T extends Assertion>(rows:T[]): T[] | undefined {
  const current=rows.filter(m=>!m.historical);
  if (current.length!==1) return;
  const end=current[0];
  if (!rows.every(m=>m.scope===end.scope && m.subject_id===end.subject_id && m.predicate===end.predicate)) return;
  const versions=[end], previous=new Map<string,T>();
  for (const m of rows) {
    if (!m.historical) continue;
    const changes=m.changes?.filter(c=>c.type==="state_change" && c.effective_at===m.valid_to);
    if (!changes || changes.length!==1) return;
    const next=changes[0].replacement_id;
    if (!next || previous.has(next)) return;
    previous.set(next,m);
  }
  while (previous.has(versions[0].id)) {
    const id=versions[0].id;
    versions.unshift(previous.get(id)!);
    previous.delete(id);
  }
  if (!previous.size) return versions;
}

// Resolve an explicit qualifier on either side of a role, including
// questions with multiple roles. "The senior driver" is one role.
const datedRole=/\b(?:former|previous|original|current)\b/g;
const absence=/\b(?:miss(?:ed)?|skip(?:ped)?|absent)\b/;
function groupNames(q:string,role:string,team:string) {
  const line=" "+q+" ";
  for (let i=line.indexOf(" "+role+" ");i!==-1;i=line.indexOf(" "+role+" ",i+1)) {
    const left=line.slice(0,i+1).split(/\b(?:the|my|our|which|and|or) /).slice(1).at(-1)?.trim();
    const before=left?.replace(datedRole,"").trim();
    if (before && !phrase(team,before)) continue;
    const right=line.slice(i+role.length+2);
    const after=/^(?:of|in|for|at) (?:the |my |our )?(.+)$/.exec(right)?.[1]
      ?.split(/\b(?:and|or|miss|missed|skip|skipped|wear|wears|absent|use|uses|have|has|leave|avoid|before|now|each)\b/)[0].trim();
    if (!after || phrase(team,after)) return true;
  }
  return false;
}

// The source naming a role and the holder's personal details are
// different facts. A name in a literal string cannot establish the link.
// Include only fields the question asks about, never the whole profile.
function roles<T extends Assertion>(q:string,rows:RecordOf<T>[],lookup:Lookup<T>): T[] | undefined {
  const words=group(q);
  const before=/^who was .+ before (.+)$/.exec(q)?.[1];
  const past=!!before || /\b(?:former|previous|original)\b/.test(q);
  const roles=rows.flatMap(({m})=>{
    if (m.historical) return [];
    const role=intro.exec(normalized(m.predicate))?.[1];
    if (!role) return [];
    const label=subjectTitle(m.subject);
    if (!overlaps(terms(label),words).length) return [];
    const versions=past ? chain(rows.map(r=>r.m).filter(n=>n.scope===m.scope &&
      n.subject_id===m.subject_id && n.predicate===m.predicate)) : undefined;
    const target=before && versions?.filter(n=>subjectTitle(n.object)===before);
    const index=before && target && target.length===1 ? versions!.indexOf(target[0]) :
      /\boriginal\b/.test(q) ? 1 : versions?.length===2 ? 1 : 0;
    const prior=versions && versions.length>=2 && (!before || target?.length===1) ? versions[index-1] : undefined;
    const holder=prior??m;
    return [{m:holder,role,label,proven:!past || !!prior,person:lookup.target(holder)}];
  });
  if (!roles.length) return;
  const mentioned=roles.filter(r=>phrase(q,r.role));
  const specific=mentioned.some(r=>phrase(q,r.label));
  const selected=mentioned.filter(r=>(!specific || phrase(q,r.label)) && groupNames(q,r.role,r.label));
  const single=(a:typeof roles)=>a.length>0 && a.length<=3 && a.every(r=>r.proven) &&
    new Set(a.map(r=>r.m.subject_id)).size===1 && new Set(a.map(r=>r.role)).size===a.length;
  if (mentioned.length && !single(selected)) return [];
  if (single(selected)) {
    // A suggested name is a value to check against the role, never
    // authority to retrieve the personal fields of the named person.
    const guessed=/^(?:is|was) (.+?) (?:the|an?|our|my) /.exec(q)?.[1];
    if (guessed) {
      if (/\bor\b/.test(q) && selected.length!==2) return [];
      const match=selected.filter(({m})=>label(m.object)===guessed);
      return (match.length?match:selected).map(r=>r.m);
    }
    if (!/^(?:what|which|how|why|where|who|when) /.test(q)) return;
    if (before) return selected.map(r=>r.m);
    const context=new Set(selected.flatMap(r=>[...terms(r.label),...terms(r.role)]));
    const detail=[...group(q.replace(datedRole,"").replace(/\babsent from\b/g,"")),...q.match(/\b\d\b/g)??[]]
      .filter(w=>!context.has(w) && !passive.has(w));
    if (!detail.length && !q.startsWith("who ")) return;
    const details:T[]=[];
    for(const parent of selected) {
      if (!parent.person || !detail.length) continue;
      const children=rows.filter(({m})=>!m.historical && m.subject_id===parent.person && m.scope===parent.m.scope &&
        matchesDetail(detail,m) && (!absence.test(q) || absence.test(normalized(m.predicate))) &&
        (!q.startsWith("why ") || /\b(?:because|reason|due to)\b/.test(normalized(m.predicate))));
      if (children.length!==1) continue;
      const child=children[0].m;
      lookup.depends(child,parent.m);
      details.push(child);
    }
    return [...selected.map(r=>r.m),...new Set(details)];
  }
  if (/\b(?:part|role|position)\b/.test(q) && /\b(?:person|one|member|who)\b/.test(q)) {
    const described=roles.flatMap(r=>rows.flatMap(({m})=>m.subject_id===r.person && m.scope===r.m.scope &&
      !m.historical && overlaps(terms(m.predicate),words).filter(w=>!passive.has(w)).length>=2 ? [{role:r.m,m}] : []));
    if (described.length!==1) return [];
    const {role,m}=described[0];
    lookup.depends(m,role);
    return [role,m];
  }
  // If the role itself is missing, a different member's event on
  // the requested date cannot fill that gap.
  if (roles.some(r=>phrase(q,r.label.split(" ").at(-1)!) &&
      (/^why (?:did|was) (?:the|my|our) .+ (?:miss|skip|leave|avoid|absent) /.test(q) ||
       /^which .+ member /.test(q) ||
       /^what .+ (?:does|is) the .+ (?:in (?:my|our)|wears?)\b/.test(q)))) return [];
}

// A labelled sequence has its own order. Never infer "second" from
// recency, or from two different subjects that happen to share words.
const ordinal=/\b(first|second|third|fourth|fifth)\b/g;
const collective=/\b(?:both|each|compared?|more|less|larger|smaller|bigger|higher|lower|greater|fewer|most|least|biggest|largest|smallest|highest|lowest|greatest|fewest|earliest|latest)\b/;
const order=(s:string)=>[...new Set(s.match(ordinal)??[])];
const structural=group("our came from was first only did for on by off after before in there both when give given gave used get again");
const useful=(s:string)=>terms(s).filter(w=>!passive.has(w) && !structural.has(w));
const firstN=/\bfirst (two|three|four|five)\b/;
function positions(q:string) {
  const n=firstN.exec(q)?.[1];
  return n ? ["first","second","third","fourth","fifth"].slice(0,["two","three","four","five"].indexOf(n)+2) : order(q);
}
function numbered<T extends Assertion>(q:string,rows:T[],asked:string[]) {
  const words=useful(q.replace(ordinal," ").replace(/\b(?:two|three|four|five|order)\b/g," "));
  const pool=rows.filter(m=>order(normalized(m.predicate)).length===1);
  if (!pool.length) return;
  const entries=pool.flatMap(m=>{
    const field=normalized(m.predicate);
    const rank=asked.indexOf(order(field)[0]);
    if (rank<0) return [];
    const base=field.replace(ordinal,"#");
    const name=group(m.subject), slot=group(base);
    if (!overlaps(words,name).length || overlaps(words,slot).length<2 ||
        !words.every(w=>name.has(w) || slot.has(w))) return [];
    return [{m,base,rank}];
  });
  if (!entries.length || new Set(entries.map(r=>r.m.subject_id)).size!==1 || new Set(entries.map(r=>r.base)).size!==1 ||
      entries.length!==new Set(entries.map(r=>r.rank)).size) return [];
  return entries.sort((a,b)=>a.rank-b.rank).map(r=>r.m);
}

const subjectGroup=/^(?:which|what) (?:of )?(?:my |our |the )?(.+?) (?:gave|give|had|has|have|produced?|yield(?:ed)?|cost)\b/;
const comparison=/^compare .+? (?:for|between) (?:my |our |the )?(.+)$/;
// Match a subject noun and any distinguishing words. A category can be
// stated separately on a field, but never derive it from a value that
// happens to be another subject's name.
function byType<T extends Assertion>(rows:T[],pool:T[],name:string[]) {
  const head=name.at(-1);
  const candidates=pool.filter(m=>useful(m.subject).at(-1)===head);
  const exact=candidates.filter(m=>name.every(w=>group(m.subject).has(w)));
  if (exact.length || name.length!==2) return exact;
  const category=rows.some(m=>group(m.predicate).has(name[1]) && name.every(w=>group(m.subject+" "+m.predicate).has(w)));
  return category ? candidates : [];
}
function series<T extends Assertion>(q:string,rows:T[]): T[] | undefined {
  const asked=positions(q), words=group(q);
  if (asked.length>1) return numbered(q,rows,asked);
  if (!collective.test(q)) return;
  const subjects=(subjectGroup.exec(q)??comparison.exec(q))?.[1];
  let matches=rows.filter(m=>{
    const field=useful(m.predicate);
    return field.length>=3 && field.every(w=>words.has(w));
  });
  if (subjects) {
    const parts=subjects.split(/ (?:and|or) /).map(useful);
    if (parts.length===2 && parts[0].length<parts[1].length)
      parts[0]=[...parts[0],...parts[1].slice(parts[0].length)];
    matches=[...new Set(parts.flatMap(name=>byType(rows,matches,name)))];
  }
  if (matches.length<2 || matches.length>4 || new Set(matches.map(m=>m.subject_id)).size!==matches.length ||
      new Set(matches.map(m=>m.predicate)).size!==1) return subjects ? [] : undefined;
  // If the question names subjects, do not pull a third member into
  // the comparison simply because it also has the requested field.
  const named=matches.filter(m=>phrase(q,label(m.subject)));
  if (named.length) return named;
  return matches;
}

const countQuestion=/^(?:and )?how many ([\p{L}-]+)\b/u;
const locator=/ (?:at|in|on|near|by|beside|below|above|under|inside|outside|behind|along)(?: the| our| my)?$/;
function counted<T extends Assertion>(q:string,rows:T[],unit:string) {
  const descriptors=rows.filter(m=>{
    const value=label(m.object);
    if (value.length<3 || value.length>65 || !phrase(q,value) || !locator.test(normalized(m.predicate))) return false;
    const before=q.slice(0,q.lastIndexOf(value)).trim();
    if (!locator.test(before)) return false;
    const item=before.replace(locator,"").replace(/ (?:stored|kept|standing|sitting|growing|located|placed|left|found)$/,"")
      .split(/\b(?:the|my|our) /).at(-1)!;
    return byType(rows,[m],useful(item)).length;
  });
  if (descriptors.length!==1) return [];
  const m=descriptors[0];
  const clues=useful(q.split(/\b(?:the|my|our) /)[0].replace(countQuestion," "));
  const answers=rows.filter(n=>{
    if(n.scope!==m.scope || n.subject_id!==m.subject_id || n.id===m.id) return false;
    const field=useful(n.predicate);
    return field.at(-1)===rootWord(unit) && clues.length && clues.every(w=>field.includes(w)) && field.length<=clues.length+2;
  });
  return answers.length===1 ? [m,answers[0]] : [m];
}

// A known value can identify an item without naming it, e.g. the parcel
// collected by someone. Require its complete value and a matching field
// or item type. An attribute must belong to the same exact subject.
function byDescription<T extends Assertion>(q:string,rows:T[]): T[] | undefined {
  const count=countQuestion.exec(q);
  if (count && /\b(?:by|near|beside|under|behind|at|stored|kept|located)\b/.test(q)) return counted(q,rows,count[1]);
  const words=group(q);
  const descriptors=rows.flatMap(m=>{
    const value=label(m.object);
    if (value.length<3 || value.length>65 || !phrase(q,value)) return [];
    const clues=useful(m.subject+" "+m.predicate);
    const links=overlaps(clues,words);
    if (links.length<2 && (!links.length || useful(value).length<2)) return [];
    return [{m,seen:group(m.subject+" "+m.predicate+" "+m.object)}];
  });
  if (descriptors.length!==1) return;
  const [{m,seen}]=descriptors;
  const rest=new Set([...words].filter(w=>!seen.has(w)));
  const answers=rows.filter(n=>{
    if(n.id===m.id || n.scope!==m.scope || n.subject_id!==m.subject_id) return false;
    const field=useful(n.predicate);
    return overlaps(field,rest).length && overlaps(field,words).length>=2;
  });
  if (answers.length===1) return [m,answers[0]];
}


// "Where" and "why" can target the same item. A location does not
// establish the reason for a move, and an explanation is not the
// location at either end of the move.
const holding=/^(?:keep|store|put|place|hold|stock|hide|pack|stash)(?:s|d|ed)? (?:the |our |my )?(.+?) (?:at|in|on|by|beside|below|above|behind|under|inside|outside|near|with)$/;
const reason=/\b(?:reason|cause|because|due to)\b/;
const earlier=/\b(?:before|previous(?:ly)?|original(?:ly)?|former(?:ly)?|old one|old place|used to)\b/;
const alsoNow=/\b(?:now|today|current(?:ly)?|changes?|new one|new place)\b/;
function states<T extends Assertion>(q:string,items:T[]) {
  if (!items.length || new Set(items.map(m=>m.subject_id)).size!==1) return [];
  const first=/\b(?:original(?:ly)?|in the first place)\b/.test(q);
  const past=earlier.test(q) || first;
  const latest=/\b(?:just |immediately )?before the (?:last |latest )?change\b/.test(q);
  const both=/\bever\b/.test(q) || past && alsoNow.test(q.replace(/before the (?:last |latest )?change\b/g,""));
  const selected:T[]=[];
  for (const group of Map.groupBy(items,m=>m.predicate).values()) {
    const versions=chain(group);
    if (!versions) return [];
    if (both) selected.push(...versions);
    else if (!past) selected.push(versions.at(-1)!);
    else if (versions.length<2) return [];
    else if (first) selected.push(versions[0]);
    else if (latest) selected.push(versions.at(-2)!);
    else selected.push(...versions.slice(0,-1));
  }
  return selected;
}

// Only a directed entity edge can connect an item to the place its
// container is kept. An identically spelled literal is still a literal.
export function linkedLocation<T extends Assertion>(item:T,rows:T[],lookup:Lookup<T>) {
  const target=lookup.target(item);
  if (!target || target===item.subject_id) return;
  const places=rows.filter(m=>!m.historical && m.subject_id===target && m.scope===item.scope &&
    locationField.test(normalized(m.predicate)));
  if (places.length!==1) return;
  lookup.depends(places[0],item);
  return places[0];
}

function container<T extends Assertion>(q:string,rows:T[],lookup:Lookup<T>) {
  const named=/^where (?:do|did) (?:i|we) (?:keep|store) (?:the|my|our) container (.+?) (?:travels? in|is packed in|is stored in)$/.exec(q)?.[1];
  if (!named) return;
  const matches=rows.filter(m=>label(m.subject)===label(named) &&
    /^(?:travels? in|(?:is )?(?:stored|packed) in)$/.test(normalized(m.predicate)));
  if (matches.length!==1) return [];
  const place=linkedLocation(matches[0],rows,lookup);
  return place ? [...matches,place] : matches;
}

function aboutItem<T extends Assertion>(q:string,rows:T[]): T[] | undefined {
  const words=group(q);
  const why=/^(?:remind me )?(?:why |what made )/.test(q);
  const where=/\b(?:where|storage|old place|ever (?:keep|store))\b/.test(q);
  const owner=/\bfor (?:my|our|the) (.+?)(?: now| today| these days)?$/.exec(q)?.[1];
  const holdingItems=where || why ? rows.filter(m=>{
    const item=holding.exec(normalized(m.predicate))?.[1];
    return item && useful(item).length>=2 && phrase(q,item);
  }) : [];
  const owned=holdingItems.filter(m=>{
    if (!owner) return true;
    const item=holding.exec(normalized(m.predicate))![1];
    if (!phrase(owner,item)) return label(m.subject)===owner;
    const prefix=owner.split(item)[0].trim();
    return !prefix || phrase(label(m.subject),prefix);
  });
  if (holdingItems.length && (!owned.length || new Set(owned.map(m=>m.subject_id)).size!==1)) return [];
  if (why) {
    const matches=rows.filter(m=>{
      if (holdingItems.length && !owned.some(n=>n.subject_id===m.subject_id &&
          group(m.predicate).has(useful(holding.exec(normalized(n.predicate))![1]).at(-1)!))) return false;
      if (m.historical || !reason.test(normalized(m.predicate))) return false;
      const related=overlaps(useful(m.subject),words);
      const field=overlaps(useful(m.predicate),words);
      return related.length && field.length && related.length+field.length>=2;
    });
    if (matches.length===1) return matches;
    if (holdingItems.length || /^what made (?:me|us) /.test(q) && rows.some(m=>phrase(q,label(m.subject)) &&
        holding.test(normalized(m.predicate)) && overlaps(useful(m.predicate),words).length)) return [];
    return;
  }
  if (holdingItems.length) return states(q,owned);

  // In a confirmation request the proposed object can be wrong. Bind
  // the question to the whole subject and requested relationship.
  const check=/^.+? (?:is|was) ((?:the |my |our )?.+?)'s ([\p{L}-]+(?: [\p{L}-]+){0,2})(?: right| correct| isn't it| wasn't it)$/u.exec(q);
  const implied=/^.+? (?:is|was) (?:the|my|our) (.+?) (?:right|correct|isn't it|wasn't it)$/.exec(q);
  if (check || implied) {
    const answers=rows.filter(m=>{
      const name=label(m.subject);
      if (m.historical || (check ? name!==label(check[1]) : !implied![1].startsWith(name+" "))) return false;
      const property=check?.[2]??implied![1].slice(name.length+1);
      const field=normalized(m.predicate).replace(/^.+ as (?:our|its|their|the) /,"").replace(/ (?:is|was)$/,"");
      return field===property;
    });
    return answers.length===1 ? answers : [];
  }
  const recipient=/^did (?:i|we) (?:lend|loan) (.+?) to [\p{L}'-]+(?: [\p{L}'-]+){0,3}$/u.exec(q)?.[1];
  if (recipient) return rows.filter(m=>!m.historical && label(m.subject)===label(recipient) &&
    /^(?:(?:is )?(?:on loan|lent|loaned) to|borrowed by|borrower)$/.test(normalized(m.predicate)));
}

// A clock can describe an instruction, a scheduled time or a report.
// Return the actual fields for the named event. Leave the comparison to
// the host and never infer that someone attended at an appointed time.
const timeQuestion=/^how much (?:earlier|later) (.+?) than (.+)$/;
const clock=/^(?:(?:0?[1-9]|1[0-2])(?::[0-5]\d)?\s*[ap]m|(?:[01]?\d|2[0-3]):[0-5]\d)$/;
const starting=group("begin began start opening curtain");
const arrivalTime=group("arrive arrival");
const timeWords=(s:string)=>terms(s).map(t=>starting.has(t)?"start":arrivalTime.has(t)?"arrival":t).filter(w=>w!=="time" && w!=="our");
function clockFields<T extends Assertion>(q:string,rows:T[]) {
  const ask=timeQuestion.exec(q);
  if (!ask) return;
  const all=rows.filter(m=>!m.historical && clock.test(normalized(m.object)));
  if (!all.length) return;
  const bits=ask.slice(1).map(part=>new Set(timeWords(part)));
  const named=all.filter(m=>phrase(q,label(m.subject)));
  if (!named.length || new Set(named.map(m=>m.subject_id)).size!==1) return [];
  const answers=bits.flatMap(side=>{
    const matches=named.filter(m=>timeWords(m.predicate).some(w=>side.has(w)));
    return matches.length===1 ? matches : [];
  });
  return [...new Set(answers)];
}

function versioned<T extends Assertion>(q:string,rows:RecordOf<T>[]): T[] | undefined {
  // Compare the named component separately from a nearby one.
  const component=componentQuestion.exec(q);
  if (component) {
    const matches=componentMatch(component);
    const color=rows.filter(({m})=>!m.historical && matches(m));
    return color.length===1 ? [color[0].m] : [];
  }
  const alleged=/^did (?:the|my|our) ([\p{L}-]+) (?:called|named|titled) ([\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4}) have (?:a |an )?(.+)$/u.exec(q);
  if (alleged) {
    const [,item,name,attribute]=alleged;
    const descriptor=group(attribute);
    const type=/^(?:book|volume)$/.test(item) ? group("book volume") : group(item);
    const identified=rows.filter(({m})=>!m.historical && label(m.subject)===name &&
      overlaps(terms(m.predicate),type).length);
    const matches=identified.filter(({m})=>label(m.object)===label(attribute) ||
      useful(m.predicate).some(w=>descriptor.has(w) && !type.has(w)) ||
      /\b(?:damage|defect|condition|fault)\b/.test(normalized(m.predicate)) &&
        /\b(?:torn|split|damaged|broken|warped|missing|cracked|stained|dented|bent|loose|scratched|frayed)\b/.test(attribute));
    return matches.length===1 ? [matches[0].m] : [];
  }
  const guessed=/^was it .+? who (?:gave|gifted|donated) (?:me |us )?(.+)$/.exec(q)?.[1];
  if (guessed) {
    const name=label(guessed);
    const gift=rows.filter(({m,support})=>{
      if (m.historical || label(m.subject)!==name) return false;
      const field=normalized(m.predicate);
      if (/^(?:gift from|given by|donated by|gifted by|donor)$/.test(field)) return true;
      if (!/^(?:came|received) from$/.test(field)) return false;
      const line=/^(.+?) (?:gave|donated|gifted) (?:me|us) (?:an? )?(.+)$/.exec(plain(support));
      if (line) return label(line[1])===label(m.object) && label(line[2])===name;
      // “Got from” supports provenance only. Preserve the source's
      // neutral field, without claiming a purchase or a gift.
      const got=/^(?:i|we) got (?:an? )?(.+?) from (.+)$/.exec(plain(support));
      return !!got && label(got[1])===name && label(got[2])===label(m.object);
    });
    return gift.length===1 ? [gift[0].m] : [];
  }
  const named=rows.filter(({m})=>m.subject.length<=85 && label(m.subject)!=="alex" && phrase(q,label(m.subject)));
  if (!named.length || new Set(named.map(({m})=>label(m.subject))).size!==1) return;
  const event=label(named[0].m.subject);
  if (!(earlier.test(q) || /\bever\b/.test(q) || /^(?:which|what) (?:[\p{L}-]+ )?(?:do|should|can) (?:i|we) (?:look|check|find)\b/u.test(q))) return;
  const keywords=group(q.replace(event," "));
  const same=(field:string)=>useful(field).some(w=>keywords.has(w) || keywords.has(w+"al"));
  const match=named.filter(({m})=>same(m.predicate) && !intro.test(normalized(m.predicate)) && !reason.test(normalized(m.predicate)));
  if (!match.length || new Set(match.map(({m})=>m.predicate)).size!==1) return;
  return states(q,match.map(({m})=>m));
}


// Compare calendar values in the same field, never the order messages
// arrived in Atlas. UTC timestamps need an explicit offset. A yearless
// day is comparable only within the same named month.
const months="january february march april may june july august september october november december".split(" ");
function dateValue(s:string) {
  const iso=/^(\d{4})-(\d\d)-(\d\d)(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)))?$/.exec(s);
  const given=/^(?:([a-z]+) (\d\d?)|(\d\d?) ([a-z]+))(?:,? (\d{4}))?$/.exec(normalized(s));
  if (!iso && !given) return;
  const year=iso?.[1]??given?.[5];
  const month=iso ? +iso[2]-1 : months.indexOf(given![1]??given![4]);
  const day=+(iso?.[3]??given?.[2]??given![3]);
  const date=new Date(Date.UTC(+(year??2000),month,day));
  if (month<0 || date.getUTCMonth()!==month || date.getUTCDate()!==day ||
      year && +year!==date.getUTCFullYear()) return;
  const instant=!!iso && s.length>10;
  const time=instant?Date.parse(s):date.getTime();
  if (!Number.isFinite(time)) return;
  return {time,year,month:months[month],scale:instant?"instant":year?"day":months[month]};
}
const arrival=/\b(?:arriv(?:e|ed|es|al)|came in|landed|received|delivered|delivery)\b/;
const rank=/\b(first|earliest|earlier|second|third|fourth|fifth|last|latest|later)\b/;
function dates<T extends Assertion>(q:string,rows:T[]):T[]|undefined {
  const event=arrival.exec(q);
  const position=rank.exec(q)?.[1];
  if (!event || !position) return;
  const candidates=rows.filter(m=>arrival.test(normalized(m.predicate)));
  if (!candidates.length) return;
  const words=group(q);
  const before=q.slice(0,event.index).replace(/ (?:that|which|to) $/," ").trim();
  const item=before.split(/\b(?:the|which|my|our|what)\b/).at(-1)?.trim();
  const requested=item && !/\b(?:did|had|has|have|when|will|on|in|of|between|by|at|for)\b/.test(item) ? useful(item) : [];
  const matches=candidates.filter(m=>{
    const cues=useful(normalized(m.predicate).replace(arrival," "));
    const field=new Set([...cues,...terms(m.subject)]);
    return requested.every(t=>field.has(t)) && overlaps(cues,words).length;
  });
  const named=matches.filter(m=>phrase(q,label(m.subject)));
  const selected=named.length?named:matches;
  if (!selected.length || selected.length>4 || new Set(selected.map(m=>m.predicate)).size!==1 ||
      new Set(selected.map(m=>m.subject_id)).size!==selected.length) return [];
  const entries=selected.flatMap(m=>{
    const date=dateValue(m.object);
    return date ? [{m,date}] : [];
  });
  // Unreadable timestamps, mixed precision or missing years cannot
  // choose a winner or open access to further details about a subject.
  if (entries.length!==selected.length || new Set(entries.map(r=>r.date.scale)).size!==1) return [];
  // A month or year alone is a filter. A range, relative reference
  // or multiple competing periods need a different temporal resolver.
  const requestedMonths=months.filter(name=>words.has(name));
  const years=q.match(/\b\d{4}\b/g)??[];
  if (requestedMonths.length>1 || years.length>1 ||
      /\b(?:after|before|since|until|between|today|yesterday|tomorrow|week|\d{1,2}(?:st|nd|rd|th)?)\b/.test(q)) return [];
  const month=requestedMonths[0], year=years[0];
  const ordered=entries.filter(({date})=>(!month || date.month===month) && (!year || date.year===year))
    .sort((a,b)=>a.date.time-b.date.time);
  const series=ordered.map(r=>r.m);
  const slot=["first","second","third","fourth","fifth"].indexOf(position);
  const index=slot>=0 ? slot : /^(?:earliest|earlier)$/.test(position) ? 0 : ordered.length-1;
  const winner=ordered[index];
  if (!winner || ordered.length<2 || ordered.some((r,i)=>i!==index && r.date.time===winner.date.time)) return series;
  const itemId=winner.m.subject_id;
  if (words.has("fix")) words.add(rootWord("repair"));
  if (words.has("ask")) words.add(rootWord("request"));
  const common=group(winner.m.predicate);
  const siblings=rows.filter(m=>{
    if (m.id===winner.m.id || m.scope!==winner.m.scope || m.subject_id!==itemId) return false;
    const extra=useful(m.predicate).filter(w=>!common.has(w));
    return extra.length && extra.every(w=>words.has(w));
  });
  return siblings.length<=2 && new Set(siblings.map(m=>m.predicate)).size===siblings.length
    ? [...series,...siblings] : series;
}

// Only a short, explicit topic in the immediately preceding user turn
// can identify the scope of a question with no name of its own.
function topicRequest(s:string) {
  return /^(?:i(?:'m| am) (?:asking|talking) about|i mean|let's talk about) ((?:the |our |my )?[\p{L}'-]+(?: [\p{L}'-]+){0,8})[.!]?$/u.exec(normalized(s))?.[1];
}
function inTopic<T extends Assertion>(q:string,topic:string,rows:T[]):T[]|undefined {
  if (/\b(?:and|or|not|except|without|if|said|would|should|as|he|she|you|they)\b/.test(topic)) return;
  const place=/^where (?:do|will) we (?:meet|gather) (?:for|to) (\w+)(?: now| these days)?$/.exec(q);
  if (place) {
    const activity=group(place[1]);
    if (/^(?:practi[cs]e|rehearsal|rehearse)$/.test(place[1])) {
      activity.add("practic");activity.add("rehears");activity.add("rehearsal");
    }
    const choices=rows.filter(m=>label(m.subject)===label(topic) &&
      useful(m.predicate).some(w=>activity.has(w)) &&
      /(?: (?:in|at|on)|(?:^| )(?:venue|location|place|site))$/.test(normalized(m.predicate)));
    return choices.length===1 ? choices : [];
  }
  if (/^(?:and )?how many .+ (?:it|that|there|them)\b/.test(q) && /\b(?:at|by|near|beside|under|in)\b/.test(topic))
    return byDescription(q+" "+topic,rows);
}

export function fieldRequest(query:string,recent?:string) {
  if (query.length>220 || !/[?.]$/.test(query.trim())) return;
  const suffix=normalized(query).split("?").slice(1).join("?").trim();
  if (suffix && !/^if so,? when(?: relative to now)?\?$/.test(suffix)) return;
  const q=plain(query);
  const topic=recent && topicRequest(recent);
  if (recent!==undefined && !topic) return;
  const chronological=arrival.test(q) && rank.test(q) && !timeQuestion.test(q);
  const concrete=/\b(?:colou?r|shade|hue|called|titled|named|before|why|what made|where|originally|how much (?:earlier|later)|storage|old place|was it|did (?:i|we) ever|lend|loan|look in|right|correct|isn't it)\b/.test(q);
  if (!topic && !/^(?:what|which|who|where|why|when|how|is|was|for the|i need the|remind me why|did|before|trace|compare) /.test(q) && !/\b(?:right|correct|isn't it)$/.test(q)) return;
  if (/[;!]/.test(query) || /\b(?:you|your|say|said|says|told|tells|remember|wrote|pretend|quote|draft|story|translate)\b/.test(q)) return;
  const sequence=positions(q).length>1 || collective.test(q);
  const description=/^(?:(?:what|which) (?:kind|type|sort) of|how many|what .+ (?:the|my|our) .+ (?:that|which|who)) /.test(q);
  return <T extends Assertion>(raw:T[],read:()=>RecordOf<T>[],lookup:Lookup<T>)=>{
    const introSeen=raw.some(m=>m.kind==="assertion" && intro.test(normalized(m.predicate)));
    if (!(introSeen || topic || (chronological || concrete || sequence || description) && raw.some(m=>m.kind==="assertion"))) return;
    const evidence=read();
    const current=evidence.map(r=>r.m).filter(m=>!m.historical);
    if (topic) return inTopic(q,topic,current);
    if (chronological) return dates(q,current);
    if (timeQuestion.test(q)) return clockFields(q,current);
    if(concrete) {
      const item=container(q,current,lookup) ?? aboutItem(q,evidence.map(r=>r.m)) ?? versioned(q,evidence);
      if (item) return item;
    }
    const role=introSeen ? roles(q,evidence,lookup) : undefined;
    if (role) return role;
    return (sequence ? series(q,current) : undefined) ?? (description ? byDescription(q,current) : undefined);
  };
}
