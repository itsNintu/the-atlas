import { equivalentSupport, guestPrompt, viewpointPredicates } from "./companion-contract.ts";
import { fail } from "./errors.ts";
import { ownerAttributedEvent as owner } from "./memory-attribution.ts";
import { IDENTITY_PROMPT, identityResponseContract } from "./memory-identity.ts";
import { RECONCILE_PROMPT } from "./memory-reconciliation.ts";
import type { Decision } from "./inference.ts";

export function laterSource(e:any,s:any){
  return s.occurred_at>e.occurred_at && owner(s);
}

type StatementSource={
  role:string;author_id:string;occurred_at:string;job_id:string;
  client_id:string;event_id:string;revision:number;
};

// Keep the nearest statements on either side of a new statement.
// IDs break ties only for selecting a witness, never for establishing time.
function statementOrder(a:StatementSource,b:StatementSource,preceding=false) {
  if (a.occurred_at!==b.occurred_at)
    return (a.occurred_at<b.occurred_at ? -1 : 1) * (preceding ? -1 : 1);
  if (a.client_id!==b.client_id) return a.client_id<b.client_id ? -1 : 1;
  if (a.event_id!==b.event_id) return a.event_id<b.event_id ? -1 : 1;
  return a.revision-b.revision;
}

function statementWindow(e:any,supports:StatementSource[],predicate?:string) {
  const rank=(s:any)=>s.client_id===e.client_id && s.event_id===e.event_id && s.revision===e.revision?3:
    laterSource(e,s)?2:owner(s)?1:0;
  const sourceOrder=(a:StatementSource,b:StatementSource)=>{
    const left=rank(a),right=rank(b);
    if (left!==right || predicate!=="support_preference") return right-left;
    return statementOrder(a,b,left===1);
  };
  return [...supports].sort(sourceOrder).slice(0,2);
}

// Select from exactly the sources the worker could compare. A third
// support sharing this memory ID cannot supply the audit authority.
export function laterOwnerSource(e:any,c:{supports:StatementSource[];predicate:string}) {
  const later=statementWindow(e,c.supports,c.predicate).filter(s=>laterSource(e,s));
  if (!later.length) fail(503,"curator_time_violation","A later change needs an original owner statement",true);
  return later.sort((a,b)=>statementOrder(a,b))[0];
}

export function candidateAuthority(e:any,c:any) {
  const same=c.supports.some((s:any)=>s.event_id===e.event_id && s.client_id===e.client_id && s.revision===e.revision);
  const mutable=owner(e)||!c.supports.some(owner);
  return {
    mutable,
    superseded:mutable&&same,
    unknown_start:mutable&&(owner(e)||same),
    later:!c.derived && c.supports.some((s:any)=>laterSource(e,s)),
  };
}

// Offer only choices supported by this candidate's witnesses. The worker
// independently checks each returned assessment against the original rows.
function choices(d: Decision, candidate: any, agent: string, authority: ReturnType<typeof candidateAuthority>) {
  const allowed = ["unaffected"];
  if (authority.mutable) {
    const samePosition = !viewpointPredicates.includes(d.predicate!) || d.predicate === candidate.predicate;
    const sameRequest = d.predicate !== "support_preference" || equivalentSupport(d.object!, candidate.object, agent);
    if (samePosition && sameRequest) allowed.push("duplicate");
    allowed.push("state_change", "correction", "retraction", "conflict");
    if (authority.superseded) allowed.push("superseded");
  }
  if (authority.later) allowed.push("later_state_change", "later_correction", "later_retraction");
  return allowed;
}

// Keep the exact candidate relation, current fragment, source identity and
// incoming assertion. Optional sibling coverage controls representation
// retirement. Omitting it can only narrow the valid set of dispositions.
export function relationWindow(e:any,event:any,recent:any[],d:Decision,ds:Decision[],window:any[],
    budget:number,count:(input:any,limit:number)=>Promise<number>) {
  const sources=new Map<string,any>();
  function reference(s:any) {
    const raw=JSON.stringify([s.client_id,s.event_id,s.revision]);
    if(!sources.has(raw))sources.set(raw,{key:"s"+sources.size,client_id:s.client_id,event_id:s.event_id,revision:s.revision,
      role:s.role,author_id:s.author_id,occurred_at:s.occurred_at,excerpt:s.excerpt?.slice(0,600)});
    return sources.get(raw).key;
  }
  const candidates=window.map(c=>{
    const authority=candidateAuthority(e,c);
    return {
      id:c.id,scope:c.scope,subject:c.subject,predicate:c.predicate,object:c.object,kind:c.kind,
      valid_from:c.valid_from,valid_to:c.valid_to,changes:c.changes,authority,
      allowed_dispositions:choices(d,c,e.agent_id,authority),
      subject_entity_id:c.subject_entity_id,object_entity:c.object_entity,object_entity_id:c.object_entity_id,
      subject_types:c.subject_types,object_types:c.object_types,relationship_topics:c.relationship_topics,
      sources:statementWindow(e,c.supports,d.predicate).map(reference),
    };
  });
  const input:any={schema_version:1,task_schema:"atlas-reconciliation-v2",phase:"reconcile",
    system_prompt:RECONCILE_PROMPT,event,recent_events:recent,
    response_contract:{decisions:[],item_indices:[0],assessments:"Exactly one {id,disposition} per candidate. Copy candidate.id and choose from its allowed_dispositions. Omit start_basis unless authority.unknown_start is true."},
    incoming:[d],source_relations_complete:true,
    source_relations:ds.filter(x=>x!==d && x.scope===d.scope).map(x=>({subject:x.subject,predicate:x.predicate,
      object:x.object,valid_from:x.valid_from,valid_to:x.valid_to})),
    candidates,sources:[...sources.values()]};
  const prune=()=>{
    const keys=new Set(input.candidates.flatMap((c:any)=>c.sources));
    input.sources=input.sources.filter((s:any)=>keys.has(s.key));
    if(input.candidate_identities)input.candidate_identities=input.candidate_identities.filter(
      (b:any)=>input.candidates.some((c:any)=>c.id===b.id));
  };
  let compact=false;
  const identityInput=()=>({...input,task_schema:"atlas-identity-v1",phase:"identity",system_prompt:guestPrompt(IDENTITY_PROMPT,e),
    candidates:input.candidates.map(({allowed_dispositions,...candidate}:typeof candidates[number])=>candidate),
    response_contract:identityResponseContract(d,compact)});
  function omitSiblings(){
    input.source_relations=[];
    input.source_relations_complete=false;
    for(const c of input.candidates){
      c.authority.superseded=false;
      c.allowed_dispositions=c.allowed_dispositions.filter((value:string)=>value!=="superseded");
    }
  }
  // Monotone packing in both phases. Defer a candidate to the next batch
  // only if another one remains. A provider never sees a false empty window.
  const reductions=[
    ()=>{if(input.recent_events.length){input.recent_events=[];return true}},
    ()=>{if(input.event.chunk?.previous_context){
      input.event={...event,chunk:{...event.chunk,previous_context:""}};return true}},
    ()=>{if(input.source_relations.length && !input.candidates.some((c:any)=>c.authority.superseded)){
      omitSiblings();return true}},
    ()=>{if(input.sources.some((s:any)=>s.excerpt?.length>140)){
      for(const s of input.sources)if(s.excerpt?.length>140){s.excerpt=s.excerpt.slice(0,140);s.truncated=true}
      return true}},
    ()=>{if(input.candidates.length>1){input.candidates.pop();prune();return true}},
    ()=>{if(input.source_relations.length){omitSiblings();return true}},
    ()=>{if(!compact && !d.object_entity){compact=true;return true}},
    ()=>{if(input.candidates.some((c:any)=>c.relationship_topics!==undefined)){
      for(const c of input.candidates){delete c.subject_types;delete c.object_types;delete c.relationship_topics}
      return true}},
    ()=>{if(input.sources.some((s:any)=>s.excerpt)){
      for(const s of input.sources){delete s.excerpt;s.truncated=true}return true}},
  ];
  async function pack(includeIdentity:boolean){
    for(;;){
      if(await count(input,budget)<=budget && (!includeIdentity || await count(identityInput(),budget)<=budget))return;
      if(!reductions.some(reduce=>reduce()))
        fail(503,"curation_budget_too_small","Cannot fit the supported relation and its evidence in this window",false);
    }
  }
  return {input,identityInput,pack,included:()=>window.slice(0,input.candidates.length)};
}
