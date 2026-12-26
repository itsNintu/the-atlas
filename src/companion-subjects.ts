import { directSentences, directStatements } from "./companion-cues.ts";
import { normalizeVoice as norm, partialStatementSQL } from "./companion-contract.ts";
import { chain } from "./companion-fields.ts";
import { originalWitness } from "./companion-reasons.ts";
import { markedAudience } from "./recall-conversation.ts";
import type { audienceFilter } from "./memory-index.ts";
import type { Store } from "./store.ts";

type Question = {
  subject?:string; field:string; person?:string; period?:"original"|"previous"; indirect?:string;
};
const key=(s:string)=>norm(s).replaceAll("_"," ");
const names=["name","full name"];
const dwelling=["new flat","new apartment"];
const destination=[...dwelling,"moved to","moved into","relocated to"];
const weekday=["day","day of week","weekday"];
const equivalents=new Map<string,string[]>([
  ["name",names],["full name",names],["called",[...names,"title"]],
  ["role",names],["label",[...names,"title"]],["destination",destination],["destination with unit",destination],
  ["new flat",dwelling],["new apartment",dwelling],
  ["day",[...weekday,"date"]],["when",[...weekday,"date","time"]],
  ["location",["location","located at","located in","based in"]],
  ["residence",["lives in","resides in","residence"]],
  ["color",["color","colour"]],["colour",["color","colour"]],
]);
const exactField=/^(?:full name|name|nickname|alias|pseudonym|title|subtitle|job title|publication date|date|day|time|number|location|office|venue|room|room number|city|floor|colou?r|brand|model|manufacturer|size|material|year)$/;
const noun=/^[\p{L}][\p{L}\p{M}-]*(?: [\p{L}\p{N}][\p{L}\p{M}\p{N}-]*){0,6}$/u;
const personName=/^[\p{L}][\p{L}\p{M}'-]*(?: [\p{L}][\p{L}\p{M}'-]*){0,3}$/u;
const excluded=/\b(?:my|our|you|your|her|his|their|we|and|or|not|now|is|was|if|did|which|whose|where|who|with|for|in|of|at|on|to|before|after|said|previous|former|original|current)\b/;
const sensitive=/\b(?:phone|mobile|birth|bank|card|passport|licen[cs]e|account|tax id|address|password|passcode|pin|social security|insurance|patient|secret|private)\b/;
const personRole=/\b(?:partner|spouse|wife|husband|parent|child|sibling|friend|(?:step)?(?:mother|mom|mum|father|dad)|grandmother|grandma|granny|grandfather|grandpa|granddad|aunt|uncle|niece|nephew|sister|brother|daughter|son|cousin|colleague|co-?worker|manager|boss|supervisor|mentor|teacher|instructor|coach|tutor|doctor|dentist|neighbou?r|roommate|flatmate|housemate|landlord|landlady|representative|agent|guide|director|conductor|captain|organizer|lead|leader|editor|coordinator|advisor|adviser|assistant|trainer|accountant|lawyer)$/;
const lead=/^(?:(?:can|could|would|do) you )?(?:please )?(?:remind me(?: of)?|tell me|remember|recall) /;
const prior=/^(?:former|previous|original) /;

// Alternate descriptions of the *whole* role are candidate keys. Never
// combine edges, discard a qualifier or infer that two holders are one.
const family=new Map<string,string[]>();
function spellings(...variants:string[]) {
  for (const phrase of variants) family.set(phrase,variants);
}
const mothers=["mother","mum","mom"],fathers=["father","dad"];
for (const parents of [mothers,fathers]) {
  spellings(...parents);
  spellings(...parents.map(p=>"step"+p));
  const side=parents===mothers?"maternal":"paternal";
  for (const elders of [mothers,fathers]) {
    const kin=elders===mothers ? ["grandmother","grandma","granny"] : ["grandfather","grandpa","granddad"];
    spellings(...kin);
    spellings(...kin.map(k=>side+" "+k), ...parents.flatMap(p=>elders.map(e=>p+"'s "+e)));
    for (const p of parents) for (const k of kin)
      family.set(k+" on my "+p+"'s side",family.get(side+" "+kin[0])!);
  }
}
for (const relative of ["sister","brother"]) {
  spellings("older "+relative,"elder "+relative,"big "+relative);
  spellings("younger "+relative,"little "+relative);
}
const duties=new Map<string,string>();
for (const forms of [
  "leader leads led leading","manager manages managed managing","coach coaches coached coaching",
  "captain captains captained captaining","director directs directed directing","editor edits edited editing",
  "coordinator coordinates coordinated coordinating","supervisor supervises supervised supervising",
  "conductor conducts conducted conducting","instructor instructs instructed instructing",
  "trainer trains trained training","teacher teaches taught teaching","organizer organizes organized organizing",
]) {
  const words=forms.split(" ");
  for (const word of words) duties.set(word,words[0]);
}

function officeOf(item:string) {
  const at=item.lastIndexOf(" "),role=item.slice(at+1);
  if (at<1 || duties.get(role)!==role) return;
  const group=item.slice(0,at).replace(/'s$/,"");
  if (noun.test(group) && !personRole.test(group)) return {group,role};
}

// Parse the complete possessive. A modifier belongs to the subject,
// except for an explicit time qualifier or a named property at its edge.
export function subjectQuestion(query:string,agent:string):Question|undefined {
  if (query.length>200 || /[\p{Cc}\p{Cf}]/u.test(query) ||
      !/\b(?:my|to me|our|your|his|her|their|mom|mum|dad|mother|father|grandma|grandpa|granddad|granny|teaches me|taught me)\b|^who .+['’]s /i.test(query)) return;
  // "Is the title" in isolation can discuss language. Keep this exception
  // local to a complete property question about the speaker's own subject.
  let direct=query.trim().replace(/^what (?:is|was) the (name|title) (?=(?:of|i gave|i (?:used|chose) for) my )/i,"what's the $1 ");
  if (/^(?:who|where|what|when|which|how)\b/i.test(direct) && !/[.!?]$/.test(direct)) direct+="?";
  // A hypothetical can only narrow selection. In particular a current
  // holder cannot prove who would take a role in a proposed situation.
  const hypothetical=norm(direct);
  if (/^(?:if my [^.!?,]+, )?who (?:might|may|would|should|could|will) [a-z]+ (?:it|them|my [^.!?]+)\?$/.test(hypothetical))
    return {field:"indirect",indirect:hypothetical.slice(0,-1)};
  const [sentence,more]=directSentences(direct,false,false,true,agent);
  if (!sentence?.question || more || sentence.detached || sentence.outsidePair ||
      sentence.line+"?"!==norm(direct)) return;
  const q=sentence.line.replace(lead,"").replace(/(?:, i forget| (?:again|now|currently|these days))$/,"")
    // Kin used as a proper name may omit "my" in the subject slot.
    .replace(/^((?:(?:what|who|where)(?:'s| is| was| did| has)? )?(?:the (?:full name|name) of )?)(?=(?:dad|mum|mom|mother|father|grandma|grandpa|granddad|granny)\b)/,"$1my ")
    .replace(/^what my (.+) (?:is|was)( (?:named|called|titled))?$/,"what's my $1$2");
  const reverse=/^(?:who(?:'s| is) (.+)|how is (.+) related) to me$/.exec(q) ??
    /^what(?:'s| is) my relationship to (.+)$/.exec(q);
  if (reverse) {
    const person=reverse[1]??reverse[2];
    if (personName.test(person) && !excluded.test(person)) return {field:"name",person};
    return;
  }
  function request(description:string,field:string,person?:string):Question|undefined {
    // A possessive within a role asks for a second relationship.
    const nested=!family.has(description) && field==="name" && /^(.+?)'s (.+)$/.exec(description);
    if (nested && personRole.test(nested[2])) {
      const words=nested[1].split(" "),end=words.findLastIndex(word=>personRole.test(word));
      if (end>=0) return request(words.slice(0,end+1).join(" "),"related");
    }
    const period=prior.test(description) ? description.startsWith("original ") ? "original" : "previous" : undefined;
    const phrase=description.replace(prior,"").replace(/^current /,"");
    const office=phrase.includes("'s ") && officeOf(phrase);
    const item=office ? office.group+" "+office.role : noun.test(phrase) ? phrase : family.get(phrase)?.[0]??phrase;
    if (!noun.test(item) || excluded.test(item) || sensitive.test(item) ||
        person && (!personName.test(person) || excluded.test(person))) return;
    return {subject:"my "+item,field,period,person};
  }
  const indirect={field:"indirect",indirect:q};
  function role(team:string,job:string,period="") {
    // A former team needn't have employed the current team's former leader.
    if (personRole.test(team) || prior.test(team)) return indirect;
    return request(period+team+" "+job,"role")??indirect;
  }
  // A role verb takes the entire group, including every modifier. In
  // “who was the person leading …”, “was” alone supplies no earlier holder.
  const office=/^(?:who(?:'s| is| was)|what(?:'s| is| was) the name of) the ((?:previous |former |original |current )?)((?:[a-z]+ ){0,2})([a-z]+) of my (.+)$/.exec(q);
  if (office && duties.get(office[3])===office[3]) return role(office[4],office[2]+office[3],office[1]);
  const teaching=/^who (?:teaches|taught) me (.+)$/.exec(q);
  if (teaching) return role(teaching[1],"teacher");
  const duty=/^(?:who(?:'s| is| was)?|what(?:'s| is| was) the name of)(?: the (?:person|one)(?: who)?)? ([a-z]+) (.+)$/.exec(q);
  const job=duty && duties.get(duty[1]);
  if (duty && job && job!==duty[1]) return duty[2].startsWith("my ") ? role(duty[2].slice(3),job) : indirect;
  const action=/^what (?:(?:did|do) i (call|name|nickname|title|subtitle)|(?:have )?i (called|named|nicknamed|titled|subtitled)) my (.+)$/.exec(q);
  if (action) {
    const verb=action[1]??action[2];
    const field=/^(?:call(?:ed)?|named?)$/.test(verb)?"label":verb.replace(/d$/,"");
    return request(action[3],field)??indirect;
  }
  const assign=/^(?:what|which) (title|subtitle|name|nickname|alias|pseudonym) (?:(?:do|did) i (?:give|(?:choose|use) for)|i (?:gave|chose for|used for)) my (.+)$/.exec(
    q.replace(/^what(?:'s| is| was) the /,"what "));
  if (assign) return request(assign[2],assign[1])??indirect;
  const alias=/^what(?:'s| is| was) my (nickname|alias|pseudonym) for my (.+)$/.exec(q);
  if (alias) return request(alias[2],alias[1])??indirect;
  const move=/^where (?:did my (.+?) (?:move|relocate)|has my (.+?) (?:moved|relocated))(?: to)?(?:,? including (?:the )?(?:flat|apartment|unit) (number))?$/.exec(q);
  if (move) return request(move[1]??move[2],move[3]?"destination with unit":"destination")??indirect;
  const home=/^(?:what|where)(?:'s| is) my (.+)'s (new (?:flat|apartment))$/.exec(q);
  if (home) return request(home[1],home[2]);
  // A label can't answer a question about somebody else's wording,
  // reversed roles, a telephone call or an indirect report.
  if (/^(?:what|when|who) (?:did|do|could|would|should) .+ (?:call|name|title|nickname) (?:about )?(?:my |your |our |his |her |their |me$)/.test(q) ||
      /^where did .+ (?:say|think|hear) .+ (?:moved|relocated) to$/.test(q) ||
      /^(?:did|has) my .+ (?:(?:move|moved|relocate|relocated) from |[a-z]+ (?:a|an|the) (?:flat|apartment)$)/.test(q) ||
      /^(?:what|which)(?:'s| is| was) my (?:nickname|alias|pseudonym) (?:in|at|on) my /.test(q) ||
      /^(?:what|which) .+ did i give my .+ to$/.test(q) ||
      /^(?:what|which) (?:name|title|alias|nickname) (?:was|am) i (?:going|planning) to .+ my /.test(q) ||
      /^(?:who|which one)(?:'s| is| was) the .+ of (?:your|our|his|her|their) /.test(q) ||
      /^who(?:'s| is| was)? (?:runs|running|ran|oversees|oversaw|overseeing) my /.test(q) ||
      /^who(?:'s| is| was) my .+ (?:called|named) by$/.test(q) ||
      /^who(?:'s| is| was) the .+'s [a-z]+$/.test(q) && personRole.test(q) ||
      /^who(?:'s| is| was) (?:your|our|his|her|their) .+$/.test(q) && personRole.test(q) ||
      /^who (?:does|did) my .+ [a-z]+$/.test(q) && personRole.test(q.slice(0,q.lastIndexOf(" ")))) return indirect;
  const who=/^who(?:'s| is| was| used to be) my (.+)$/.exec(q.replace(/^(who was my .+) before$/,"$1")) ?? /^who my (.+) is$/.exec(q);
  if (who) return request((!prior.test(who[1]) && /^who (?:was|used to be) /.test(q) ? "previous " : "")+who[1],"name");
  const guess=/^is (.+) my (.+)$/.exec(q);
  if (guess) return request(guess[2],"name",guess[1]);
  const place=/^where(?:'s| is) my (.+?)(?: located| based)?$/.exec(q);
  const live=/^where does my (.+) live$/.exec(q);
  const check=/^is my (.+)$/.exec(q);
  if (place || live || check) {
    const item=(place??live??check)![1];
    const field=check?"name":live || item.endsWith("'s home")?"residence":"location";
    // Only an exact, separately proved name can qualify the role.
    const pieces=item.replace(/'s home$/,"").split(" ");
    const split=pieces.findLastIndex(word=>personRole.test(word));
    if (split>=0 && split<pieces.length-1) {
      const suffix=pieces.slice(split+1).join(" ");
      const named=suffix.replace(/^(?:named|called) /,"");
      if (named!==suffix || named.includes(" ") || query.match(/\p{Lu}[\p{L}\p{M}'’-]*/gu)?.some(s=>norm(s)===pieces[split+1]))
        return request(pieces.slice(0,split+1).join(" "),field,named);
    }
    if (!check) return request(pieces.join(" "),field);
    return;
  }
  const label=/^what(?:'s| is| was) my (.+) (called|named|titled)$/.exec(q);
  if (label) return request(label[1],label[2]==="titled"?"title":label[2]==="named"?"name":"called");
  const when=/^when(?:'s| is) my (.+?)(?: scheduled for)?$/.exec(q);
  if (when) return request(when[1],"when");
  const occurrence=/^(?:(?:when|(?:on )?(?:which|what) (?:day|date)) )?(?:did|has) my (.+?) (?:already )?(?:happen(?:ed)?|occur(?:red)?|take place|taken place)$/.exec(q) ??
    /^(?:(?:on )?(?:what|which) (?:date|day|time) was|when was|(?:when )?(?:did i attend|have i attended)) my (.+)$/.exec(q);
  if (occurrence) return request(occurrence[1],"occurrence");
  const question=/^(?:on )?(?:which|what) (.+?) is my (.+)$/.exec(q);
  if (question) {
    const field=question[1].replace(/^exact /,"").replace(/^(?:day of the week|weekday)$/,"day");
    if (!exactField.test(field)) return;
    const item=question[2].replace(/ (?:on|in|at|scheduled(?: for)?|set for)$/,"");
    return request(item,field);
  }
  const nounPhrase=q.replace(/^what(?:'s| is| was) /,"");
  const of=/^(?:the )?(.+?) (?:of|for) my (.+)$/.exec(nounPhrase);
  const own=/^my (.+?)(?:'s|(?<=s)')? ((?:(?:exact|original|former|previous|current) )?(?:full name|job title|room number|publication date|[a-z]+))$/.exec(nounPhrase);
  if (!of && !own) return;
  const property=of?.[1]??own![2];
  const field=property.replace(prior,"").replace(/^(?:exact|current) /,"");
  if (exactField.test(field)) return request((property.match(prior)?.[0]??"")+(of?.[2]??own![1]),field);
}

type Lookup={
  workspace:string; agent:string; scopes:string[]; recordedAt:string; validAt:string;
  restricted:ReturnType<typeof audienceFilter>; prime:(rows:any[])=>any[];
  effective:(m:any)=>any; target:(m:any)=>{entity_id:string|null}|null;
};

// A shared support can prove the published value only. Never read a
// different agent's raw message to fill in a qualification or a quote.
// A private label needs a complete, direct owner statement as well.
function supported(store:Store,at:Lookup,m:any) {
  const subject=norm(m.subject),value=norm(m.object),field=key(m.predicate);
  if (m.kind!=="assertion" || m.conflict || m.derived || m.confidence<.5 || m.historical_start_unknown ||
      at.target(m)?.entity_id!==null || !m.supports.length || m.object.length>120 ||
      /[\p{Cc}\p{Cf}|<>;@\[\]]|[!?] |[.]\s+(?:my|we|i|they|you)\b|\d{9,}/iu.test(m.object) ||
      m.corrections?.some((c:any)=>c.subject!==m.subject || c.predicate!==m.predicate || c.source.author_id!=="alex") ||
      !m.supports.every((s:any)=>s.role==="user" && s.author_id==="alex" && s.occurred_at<=at.validAt)) return false;
  if (names.includes(field) && personRole.test(subject) && (!personName.test(value) || excluded.test(value) ||
      /\b(?:no|never|might|maybe|perhaps|either|probably|possibly|unknown|unsure)\b/.test(value))) return false;
  if (m.scope==="user:alex") {
    if (!m.supports.every((s:any)=>s.excerpt===m.object)) return false;
    return !store.one(`SELECT 1 FROM memory_supports s CROSS JOIN memory_events e ON e.id=s.event_pk
      LEFT JOIN memory_heads h ON h.event_pk=e.id WHERE s.memory_id=? AND e.accepted_at<=?
      AND (h.event_pk IS NULL OR e.status!='processed' OR json_extract(e.metadata_json,'$.conversation_audience')='thread'
        OR ${partialStatementSQL("e.metadata_json")}) LIMIT 1`,
      m.id,at.recordedAt);
  }
  const [s,other]=m.supports;
  if (other || !s.excerpt || s.excerpt.length>360 || s.evidence_root_ids.length!==1) return false;
  const origin=originalWitness(store,at.workspace,at.agent,m,"user");
  if (!origin || markedAudience(origin)==="thread") return false;
  const [line,more]=directStatements(s.excerpt,true,true);
  if (!line || more || line!==norm(s.excerpt).replace(/[.!]$/,"")) return false;
  if (line===subject+"'s "+field+" is "+value || line===subject+" "+field+" is "+value ||
      line==="the "+field+" of "+subject+" is "+value) return true;
  if ((names.includes(field) || field==="title") && !personRole.test(subject)) {
    const verb=field==="title"?"titled":"named";
    if (line==="i called "+subject+" "+value || line==="i call "+subject+" "+value ||
        line==="i "+verb+" "+subject+" "+value || line==="i gave "+subject+" the "+field+" "+value) return true;
  }
  if (field==="new flat" || field==="new apartment")
    return line===subject+" moved into "+value || line===subject+" moved to "+value;
  if (/^(?:nickname|alias|pseudonym)$/.test(field))
    return line==="my "+field+" for "+subject+" is "+value || field==="nickname" && line==="i nicknamed "+subject+" "+value;
  if (names.includes(field)) return line===value+" is "+subject || line===subject+" is "+value ||
    line===subject+" is called "+value || line===subject+" is named "+value;
  if (field==="title") return line===subject+" is titled "+value || line===subject+" is called "+value;
  if (field==="day" || field==="date") return line===subject+" is on "+value;
  if (field==="location") return line===subject+" is in "+value || line===subject+" is at "+value;
  if (field==="number" || field==="room number") return line===subject+" is "+field+" "+value;
  if (field==="color" || field==="colour") return line===subject+" is "+value;
  return line===subject+" "+field+" "+value;
}

// Use the subject index independently of the ordinary relevance window.
// Nearby labels may crowd a rare subject out of its first 96 candidates.
// A full page cannot prove uniqueness.
export function subjectFacts(store:Store,at:Lookup,q:Question,rows:any[]) {
  const scopes=at.scopes.filter(scope=>scope==="user:alex" || scope==="agent:"+at.agent);
  if (q.indirect) {
    // An incidental property of this item cannot answer a question about
    // another actor. Keep independent action evidence on its original path.
    const text=" "+q.indirect.replaceAll("'s "," ")+" ";
    const matched=rows.filter(m=>{
      const label=norm(m.subject);
      if (!label.startsWith("my ") || !scopes.includes(m.scope) || m.kind!=="assertion") return false;
      const item=label.slice(3),job=item.split(" ").at(-1)!;
      if (text.includes(" "+item+" ")) return true;
      return names.includes(key(m.predicate)) && duties.get(job)===job && item.includes(" ") &&
        text.includes(" "+item.slice(0,-job.length));
    });
    if (matched.every(m=>exactField.test(key(m.predicate)) || destination.includes(key(m.predicate))) &&
        matched.some(m=>at.target(m)?.entity_id===null && at.effective(m))) return [];
    return;
  }
  const {workspace,validAt,recordedAt,restricted}=at;
  const where=`m.workspace_id=? AND m.scope IN (SELECT value FROM json_each(?))
    AND m.kind!='episode' AND m.recorded_from<=? AND m.valid_from<=?${restricted.sql}`;
  const params=[workspace,JSON.stringify(scopes),recordedAt,validAt,...restricted.params];
  const indexed=(match:string)=>store.all(
    "SELECT m.* FROM memory_search CROSS JOIN memories m ON m.rowid=memory_search.rowid "+
    "WHERE memory_search MATCH ? AND "+where+" LIMIT 25",match,...params);
  const properties=equivalents.get(q.field)??[q.field];
  let subject=q.subject;
  if (!subject && q.person) {
    const candidates=indexed('object : "'+q.person+'" AND predicate : name AND subject : my');
    if (!candidates.length) return;
    if (candidates.length>24) return [];
    const matches=at.prime(candidates).filter(m=>names.includes(key(m.predicate)) && norm(m.object)===q.person)
      .map(at.effective).filter(m=>m && !m.historical);
    if (matches.length!==1 || !personRole.test(norm(matches[0].subject))) return [];
    subject=norm(matches[0].subject);
  }
  if (!subject?.startsWith("my ")) return;
  if (sensitive.test(subject) || !noun.test(subject.slice(3)) || excluded.test(subject.slice(3))) return [];
  const item=subject.slice(3),office=officeOf(item);
  const phrases=family.get(item)??(office ? [item,office.group+"'s "+office.role] : [item]);
  const subjects=phrases.map(p=>"my "+p);
  const alternatives=subjects.flatMap(s=>s.includes("'")?[s,s.replace("'","’")]:[s]);
  const group=office && "my "+office.group;
  const officeEdge=(m:any)=>office && (norm(m.subject)===group && key(m.predicate).replace(/^has /,"")===office.role ||
    norm(m.object)===group && duties.get(key(m.predicate))===office.role);
  const active=(m:any)=>scopes.includes(m.scope) && m.kind==="assertion" &&
    at.target(m)?.entity_id===null && !!at.effective(m);
  if (q.field==="related") {
    if (rows.some(m=>subjects.includes(norm(m.subject)) && names.includes(key(m.predicate)) && active(m))) return [];
    return;
  }
  const nearby=(name:string)=>name.startsWith("my ") &&
    (name.endsWith(subject.slice(2)) || subject.endsWith(name.slice(2)) ||
      personRole.test(name) && personRole.test(subject) && subject.split(" ").length>2 &&
      name.replace(personRole,"")===subject.replace(personRole,""));
  if (q.field==="occurrence") {
    // A scheduled date and related details never prove an event took place.
    // Leave separate occurrence evidence on the existing incident path.
    const dates=rows.filter(m=>nearby(norm(m.subject)) && active(m));
    if (dates.some(m=>/\b(?:happened|occurred|attended|completed|took place|cancelled|canceled)\b/.test(key(m.predicate)))) return;
    if (dates.some(m=>/\b(?:day|date|time|weekday|scheduled|planned)\b/.test(key(m.predicate)))) return [];
    return;
  }
  // Different spellings with competing holders cannot qualify a property.
  // A matching name is still required on the very same ID for named reads.
  const qualify=!!q.person || subjects.length>1 && !properties.includes("name");
  const fields=qualify ? [...new Set([...properties,...names])] : properties;
  const candidates=store.all(`SELECT m.* FROM memories m INDEXED BY memory_owner_basics
    WHERE lower(m.subject) IN (SELECT value FROM json_each(?)) AND lower(replace(m.predicate,' ','_')) IN (SELECT value FROM json_each(?))
      AND ${where} LIMIT 25`,JSON.stringify(alternatives),JSON.stringify(fields.map(f=>f.replaceAll(" ","_"))),...params);
  if (candidates.length>24) return [];
  if (!candidates.length) {
    // Keep a directly stated graph relationship or owner predicate
    // (“Alex | journal title”) on its original path with its own checks.
    if (q.field==="role") {
      if (rows.some(m=>scopes.includes(m.scope) && m.kind==="assertion" && at.target(m)?.entity_id &&
          officeEdge(m) && at.effective(m))) return;
      return [];
    }
    if (/^(?:label|nickname|alias|pseudonym|subtitle)$/.test(q.field)) {
      const labels=q.field==="label"?["name","title","nickname","alias"]:[q.field];
      if (rows.some(m=>m.scope==="agent:"+at.agent && norm(m.subject)==="alex" &&
          (q.field==="label" && key(m.predicate)==="calls" && norm(m.object).startsWith(subject+" ") ||
           labels.some(f=>key(m.predicate)===item+" "+f)) && at.effective(m))) return;
      return [];
    }
    if (q.field.startsWith("destination") || dwelling.includes(q.field)) return [];
    if (q.person && q.field!=="name") {
      // Existing direct reports can identify the person and role together
      // ("my neighbor Sam lives in ..."). Preserve their own source checks.
      const named=subject+" "+q.person+" ";
      const direct=rows.some(m=>m.scope==="agent:"+at.agent && norm(m.subject)===q.person &&
        properties.includes(key(m.predicate)) && at.effective(m)?.supports.some((s:any)=>s.role==="user" &&
          s.author_id==="alex" && s.excerpt && norm(s.excerpt).startsWith(named)));
      if (!direct) return [];
    }
    // Do not displace a witnessed storage statement just because the item
    // also carries a name or color.
    if (q.field==="location" && rows.some(m=>norm(m.subject)===subject &&
        /^(?:is )?(?:stored|kept|hidden|left|placed|stowed|stashed|packed|storage location)\b/.test(key(m.predicate)) &&
        at.effective(m))) return;
    // An absent field cannot borrow another value on that same subject.
    if (rows.some(m=>{
      const name=norm(m.subject),field=key(m.predicate);
      const near=properties.includes(field) && nearby(name);
      return (name===subject && (exactField.test(field) || /^(?:planned|proposed) date$/.test(field) ||
          field.endsWith(" number") && sensitive.test(field)) || near) && active(m);
    })) return [];
    return;
  }
  const eligible=at.prime(candidates).map(at.effective).filter(m=>m && subjects.includes(norm(m.subject)) &&
    (!m.historical || q.period));
  if (eligible.length && eligible.every(m=>at.target(m)?.entity_id)) return;
  if (!eligible.length || !eligible.every(m=>supported(store,at,m))) return [];
  if (qualify && eligible.filter(m=>names.includes(key(m.predicate)) && !m.historical).length>1) return [];
  let asserted=eligible.filter(m=>properties.includes(key(m.predicate)));
  if (q.field==="label" && personRole.test(subject)) return [];
  if (q.field==="called" && (personRole.test(subject) || asserted.some(m=>names.includes(key(m.predicate)))))
    asserted=asserted.filter(m=>names.includes(key(m.predicate)));
  if (q.field==="day" && asserted.some(m=>weekday.includes(key(m.predicate))))
    asserted=asserted.filter(m=>weekday.includes(key(m.predicate)));
  const versions=chain(asserted);
  if (!versions?.length || q.period && versions.length<2) return [];
  const m=q.period==="original" ? versions[0] : versions.at(q.period?-2:-1)!;
  if (q.field==="full name" && key(m.predicate)==="name" &&
      (!norm(m.object).includes(" ") || !personName.test(norm(m.object)))) return [];
  if (q.field==="destination with unit" && !/(?:^(?:[a-z]-?\d+|\d+-?[a-z])\b|\b(?:flat|apartment|unit|apt\.?) [a-z]?\d+[a-z]?\b)/i.test(m.object)) return [];
  if (q.field.endsWith("number") && !/^[a-z0-9-]{1,8}$/i.test(m.object)) return [];
  if (properties.includes("name") || q.person) {
    // A direct introduction can disagree with the subject spelling even
    // when unrelated matches have filled the ordinary candidate window.
    const relation=" AND predicate : (is OR relationship OR relation)";
    const terms=(values:string[])=>'("'+values.join('" OR "')+'")';
    const forms=office && [...duties].filter(([,role])=>role===office.role).map(([form])=>form);
    const others=indexed('(subject : alex AND predicate : '+terms(phrases)+') OR (object : '+terms(subjects)+relation+')'+
      (forms ? ' OR ((subject : "'+group+'" OR object : "'+group+'") AND predicate : '+terms(forms)+')' : "")+
      (!q.subject ? ' OR (subject : "'+q.person+'"'+relation+')' : ""));
    if (others.length>24) return [];
    const rival=at.prime(others).some(r=>{
      const s=norm(r.subject),p=key(r.predicate),value=norm(r.object);
      const stated=officeEdge(r) || s==="alex" && phrases.includes(p.replace(/^has /,"")) ||
        /^(?:is|relationship|relation)$/.test(p) && (subjects.includes(value) || !q.subject && s===q.person);
      return stated && !!at.effective(r);
    });
    if (rival) return [];
  }
  if (q.person) {
    const match=eligible.filter(n=>names.includes(key(n.predicate)));
    if (match.length!==1 || norm(match[0].object)!==q.person || match[0].scope!==m.scope ||
        match[0].subject_id!==m.subject_id || match[0].valid_from>m.valid_from) return [];
    if (m!==match[0]) return [match[0],m];
  }
  return [m];
}
