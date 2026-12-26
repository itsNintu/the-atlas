import {ownerAttributedEvent} from "./memory-attribution.ts";
import {normalizedPredicate} from "./entity-model.ts";
import {activeChanges,currentCommunication} from "./memory-truth.ts";
import type {Memory} from "./memory.ts";
import type {Actor} from "./store.ts";
import {queryTerms} from "./memory-index.ts";

const ownerBacked=(m:any)=>m.supports.some(ownerAttributedEvent);
const field=(m:any)=>JSON.stringify([m.subject_id,normalizedPredicate(m.predicate)]);
const words=(v:string)=>v.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");

// "The agent's hypothesis" names the source of the prediction. Its
// subject can still be the owner. Require both the role and the topic.
export function agentHypotheses(rows:any[],query:string,agent:string) {
  const ask=/^what (?:is|was|were|are) the (?:agent|assistant)['’]s (?:hypothes[ie]s|guess(?:es)?|predictions?) (?:on|about) ([^?;!]+)[?.!]*$/.exec(words(query));
  if(!ask)return null;
  const topic=queryTerms(ask[1]);
  if(!topic.length)return [];
  return rows.filter(m=>{
    if(m.kind!=="hypothesis" || m.scope!=="agent:"+agent ||
       !m.supports.some((s:any)=>s.role==="assistant" && s.author_id==="agent:"+agent))return false;
    const terms=queryTerms([m.subject,m.predicate,m.object].join(" ").replaceAll("_"," "));
    return topic.every(term=>terms.includes(term));
  });
}

// Relevance and scope checks happen first. Never convert an agent's prediction
// into confirmation, or arbitrate a real conflict by counting repetitions.
export function distinctiveEvidence(rows:any[],query:string){
  const inspectGuesses=/\b(?:guess(?:es|ed)?|hypotheses|hypothesis|speculat\w+|tentative|predictions?|suspect\w*)\b/i.test(query);
  const known=new Set(rows.filter(m=>ownerBacked(m) && m.kind==="assertion" && !m.historical && !m.conflict)
    .map(m=>JSON.stringify([m.scope,field(m)])));
  const personal=new Set(rows.filter(m=>ownerBacked(m) && m.scope==="user:alex" && m.kind==="assertion" &&
    !m.historical && !m.conflict).map(field));
  const seen=new Set<string>();
  return rows.filter(m=>{
    if(m.conflict||m.historical)return true;
    if(!inspectGuesses && m.kind==="hypothesis" && !ownerBacked(m) &&
       (known.has(JSON.stringify([m.scope,field(m)])) || personal.has(field(m))))return false;
    const signature=JSON.stringify([m.scope,field(m),words(m.object),m.kind,m.valid_to,ownerBacked(m)]);
    if(seen.has(signature))return false;
    seen.add(signature);
    return true;
  });
}

export function authorityWeight(m:any) {
  return .06*m.confidence + (ownerBacked(m) ? .08 : 0) - (m.kind==="hypothesis" ? .05 : 0);
}

export function followupKind(query:string) {
  const q=query.normalize("NFKC").toLowerCase().trim().replaceAll("’","'").replace(/[?.!]+$/,"").trim();
  if(/^(?:what(?:'s| has)? changed|what changed since then|how (?:did|has) (?:that|it) change(?:d)?)$/.test(q))return "changes";
  if(/^(?:what(?:'s| is) (?:current|true now|the current (?:one|state|answer))|what about now)$/.test(q))return "current";
  if(/^(?:what was (?:true|it)(?: back)? (?:then|before|previously)|what about (?:then|before))$/.test(q))return "former";
  if(/^(?:how (?:do|did) you know(?: that| this)?|what(?:'s| is) (?:the|your) source(?: for (?:that|this))?|where did (?:that|this) come from)$/.test(q))return "sources";
}

// Resolve a bare follow-up against the most recent receipt in this
// exact thread. Never search other sessions for a topic. Receipt IDs are only
// anchors: re-read current grants, support, effective time and recorded time.
export function threadEvidence(memory:Memory,a:Actor,agent:string,thread:string,scopes:string[],recordedAt:string,
    mode:NonNullable<ReturnType<typeof followupKind>>){
  const s=memory.store;
  const recent=s.one(`SELECT memory_ids_json FROM memory_recalls WHERE principal_id=? AND agent_id=?
    AND thread_id=? AND created_at<=? ORDER BY created_at DESC,rowid DESC LIMIT 1`,a.id,agent,thread,recordedAt);
  const rows=new Map<string,any>();
  if(!recent)return rows;
  const find=(id:string)=>{
    const m=s.one(`SELECT * FROM memories WHERE workspace_id=? AND id=? AND recorded_from<=?
      AND scope IN (${scopes.map(()=>"?").join(",")})`,a.workspace_id,id,recordedAt,...scopes);
    return m&&memory.support(m,recordedAt).length?m:null;
  };
  const visited=new Set<string>();
  const queue:string[]=JSON.parse(recent.memory_ids_json).slice(0,8);
  for(const id of queue){
    if(visited.has(id)||visited.size>=16)continue;
    visited.add(id);
    const m=find(id);if(!m)continue;
    if(mode!=="changes")rows.set(id,m);
    if(mode==="sources")continue;
    const inbound=s.all("SELECT target_id FROM memory_changes WHERE replacement_id=? AND recorded_at<=? LIMIT 8",id,recordedAt);
    const edges=[...activeChanges(s,id,recordedAt),...inbound.flatMap(r=>
      activeChanges(s,r.target_id,recordedAt).filter(c=>c.replacement_id===id))];
    for(const edge of edges){
      if(!["state_change","correction","retraction"].includes(edge.type)||!edge.replacement_id)continue;
      const other=find(id===edge.target_id?edge.replacement_id:edge.target_id);
      if(!other || other.scope!==m.scope)continue;
      rows.set(id,m);rows.set(other.id,other);
      if(queue.length<24)queue.push(other.id);
      if(rows.size>=16)return rows;
    }
  }
  return rows;
}

// Direct questions can identify a person or a named item even when the
// overlap is otherwise entirely a generic verb. A speaker can describe
// someone else's preferences. Speaker identity alone cannot answer for "I".
// Leave compound, coded-topic and open-ended paraphrases to ordinary recall.
export function questionSubject(query:string){
  const q=query.normalize("NFKC").trim().replaceAll("’","'").replace(/\s+/g," ");
  if(/[?!;].*\w|\b(?:and|or)\b/i.test(q))return;
  const preference=/\b(?:prefer(?:red|s|ence)?|likes?|favo[u]?rite)\b/i.test(q);
  if(preference&&/^(?:what|which)\b(?:.*?\b(?:do i|did i)\b|(?:'s| (?:is|was)) my\b)/i.test(q))
    return {label:"alex",self:true,preference};
  if(/\d/.test(q))return;
  const prefix=/^(?:(?:what|which)(?: [\p{L}-]+)?|where|how much|who) (?:is|was|are|were|do|does|did) (?:the )?|^who (?:has |had )?[\p{L}-]+ (?:the )?/iu.exec(q);
  if(!prefix)return;
  const label=/^\p{Lu}[\p{L}\p{M}-]+(?: \p{Lu}[\p{L}\p{M}-]+){0,3}(?![\p{L}\p{N}_])/u.exec(q.slice(prefix[0].length))?.[0];
  if(label&&!/^(?:my|his|her|their|she|he|they|you|we|the|that|this|it|our)$/i.test(label))
    return {label:words(label),self:false,preference};
}

// A real alias can ground a named question, including when the compact
// claim only contains the canonical label. Consult only the current scope.
export function aboutSubject(memory:Memory,subject:NonNullable<ReturnType<typeof questionSubject>>,
    recordedAt:string) {
  const matches=new Map<string,boolean>();
  const part=(v:string)=>" "+words(v).replace(/[^\p{L}\p{M}\p{N}-]+/gu," ")+" ";
  const key=part(subject.label);
  return (m:any)=>{
    if(words(m.subject)===subject.label)return true;
    if(subject.self)return false;
    if(part(m.subject).includes(key)||!subject.preference&&part(m.object).includes(key))return true;
    const ref=JSON.stringify([m.scope,m.subject_id]);
    if(!matches.has(ref)){
      const sources=memory.store.all(`SELECT x.event_pk FROM memory_alias_sources x
        JOIN memory_scoped_aliases a USING(workspace_id,scope,alias,entity_id)
        JOIN memory_events e ON e.id=x.event_pk
        WHERE x.workspace_id=? AND x.scope=? AND x.entity_id=? AND x.alias=? AND e.accepted_at<=? LIMIT 16`,
        m.workspace_id,m.scope,m.subject_id,subject.label,recordedAt);
      matches.set(ref,sources.some(x=>currentCommunication(memory.store,x.event_pk,m.scope)));
    }
    return matches.get(ref)!;
  };
}

// A single question may name a subject very precisely while asking about a
// different property. Require a plausible answer to an explicit slot before
// promoting a lexical match on the subject. This is deliberately narrower
// than general question parsing. Leave broad, compound and semantic queries
// to the existing candidate and facet ranking.
const detailTerms=[
  /\b(?:costs?|costing|prices?|priced|pricing|charges?|expense|budget|fees?|rates?|amount|paid|payment|pay|spend|spent|currency|usd|eur|gbp|thb)\b|[$£€฿]/,
  /\b(?:time|hour|clock|starts?|ends?|opens?|closes?|scheduled|noon|midnight|morning|afternoon|evening|night)\b|\b\d{1,2}(?::\d{2}|\s*[ap]m)\b/,
  /\b(?:days?|dates?|schedule|weekdays?|weekends?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{4}-\d{2}-\d{2}\b/,
  /\b(?:own|owns|owned|owner|ownership|proprietor|belongs|possesses|holder|responsible)\b/,
  /\b(?:buy|buys|bought|purchase|purchased|seller|vendor|retailer|store|supplier|shop|ordered)\b/,
  /\b(?:live|lives|lived|resides?|residence|resident|home|hometown|based|address|location|located|moved)\b/,
  /\b(?:founded|founder|cofounder|established|created|creator|started|formed)\b/,
  /\b(?:led|leads?|leader|head|headed|director|runs?|manager|manages?|managed)\b/,
  /\b(?:fonts?|typefaces?|typography)\b/,
  /\b(?:colou?rs?|shade|palette|hue|tint)\b/,
  /\b(?:applications?|apps?|software|tools?|editors?|programs?)\b/,
  /\b(?:writes?|written|wrote|authors?|authored|writer)\b/,
  /\b(?:contents?|contains?|includes?|holds?|comprises?|consists?|stores?)\b/,
];
export function requestedDetail(query:string){
  const q=query.normalize("NFKC").toLowerCase().trim();
  if(/[?!;].*\w|\b(?:and|or)\b/.test(q))return;
  let term:string|undefined;
  if(/^how much\b/.test(q)&&detailTerms[0]!.test(q))term="price";
  else if(/^where\b/.test(q)){
    if(detailTerms[4]!.test(q))term="purchase";
    else if(detailTerms[5]!.test(q))term="residence";
  }else{
    const attribute=/^(?:what|which) ([\p{L}]+) (?:does|did|do|is|are|was|were)\b/u.exec(q)?.[1];
    // "Used to" is a past-tense marker, not the requested relation.
    const verb=/^who (?!used to )(?:has |had )?([\p{L}]+)\b/u.exec(q)?.[1];
    if(attribute&&!/^(?:things?|ones?|kinds?|types?|people|context|evidence|details?|facts?|information|memories|changes?|projects?|roles?)$/.test(attribute))
      term=attribute;
    else if(verb&&!/^(?:is|are|was|were|do|does|did|will|would|can|could|may|might|has|have|had|should|else|actually|currently)$/.test(verb))
      term=verb;
    else if(/^what (?:does|did|do)\b/.test(q)){
      const action=q.match(/ ([\p{L}]+)[?!.]*$/u)?.[1];
      if(action&&detailTerms.some(pattern=>pattern.test(action)))term=action;
    }
  }
  if(!term)return;
  const group=detailTerms.find(pattern=>pattern.test(term!));
  const stem=(word:string)=>word.length>=5?word.replace(/(?:ied|ing|ed|es|s)$/,""):word;
  if(!group&&term.length<4)return;
  return (m:any,semantic:boolean)=>{
    const fields=(m.subject+" "+m.predicate+" "+m.object).normalize("NFKC").toLowerCase().replaceAll("_"," ");
    if(group)return group.test(fields);
    if(semantic)return true;
    const root=stem(term!);
    return (fields.match(/[\p{L}]+/gu)??[]).some(w=>w===term||stem(w)===root||root.length>=4&&w.startsWith(root));
  };
}
