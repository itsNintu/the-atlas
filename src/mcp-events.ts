// Only the authenticated host negotiation can narrow a speaker or enable
// curation. Keep the original attribution and consent through every edit.
import {canonical,hash,id,now,type Actor} from "./store.ts";
import {fail} from "./errors.ts";
import type {Memory} from "./memory.ts";
import {automaticStatusNotification} from "./memory-admission.ts";
import {captureParts,redact} from "../plugins/atlas-memory/scripts/redaction.ts";

const client="mcp";

function source(memory:Memory,actor:Actor,agent:string,thread:string,message:string,action:"write"|"delete",guest?:boolean){
  const s=memory.store;
  const readable=memory.authorize(actor,agent);
  memory.authorize(actor,agent,action);
  // Legacy names used ':' literally. Preserve an existing exact assignment.
  // New ambiguous tuples use a separate, length-safe namespace.
  const legacy=`mcp:${agent}:${thread}:${message}`;
  const ambiguous=thread.includes(":") || message.includes(":");
  const companion="mcp-v2:"+agent+":"+hash(canonical([thread,message]));
  const existing=(root:string)=>s.one(`SELECT 1 FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
    WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=? AND e.thread_id=? AND e.principal_id=?`,
      actor.workspace_id,client,root+":part:0",thread,actor.id);
  const base=!ambiguous || existing(legacy) ? legacy : existing(companion) ? companion :
    "mcp-v1:"+hash(canonical([agent,thread,message]));
  const prefix=base+":part:";
  // A case-insensitive LIKE or a prefix-only lookup also matches other
  // conversations and logical IDs containing the literal suffix ':part:'.
  const parts=s.all(`SELECT e.*,substr(h.event_id,length(?)+1) AS serial,
      json_extract(e.metadata_json,'$.conversation_audience') AS audience
    FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
    WHERE h.workspace_id=? AND h.client_id=? AND h.event_id>=? AND h.event_id<?
      AND e.agent_id=? AND e.principal_id=? AND e.thread_id=?
      AND (e.operation='upsert' OR h.event_id=?) AND substr(h.event_id,length(?)+1) NOT GLOB '*[^0-9]*'
    ORDER BY CAST(substr(h.event_id,length(?)+1) AS INTEGER) LIMIT 65`,
    prefix,actor.workspace_id,client,prefix+"0",prefix+":",agent,actor.id,thread,prefix+"0",prefix,prefix);
  if(parts.length>64 || parts.length && parts[0].serial!=="0" ||
     parts.some(p=>! /^(0|[1-9]\d{0,11})$/.test(p.serial) || p.roots_json!==JSON.stringify([base])))
    fail(409,"event_identity_conflict","Review the exact legacy source before continuing");
  // Headerless tools have no verified speaker, even on an owner-capable
  // credential. Only these tools may manage old replies without an audience.
  if(parts.some(p=>p.role==="user" ? p.author_id!==(guest===false?"alex":"mcp:user:unknown") :
      p.role!=="assistant" || p.author_id!=="agent:"+agent ||
      !(guest===undefined && p.audience===null) && p.audience!==(guest===false?"agent":"thread")))
    fail(403,"conversation_scope_required","This message is outside the current conversation");
  const owner=s.one("SELECT owner_event_pk FROM memory_roots WHERE workspace_id=? AND root_id=?",actor.workspace_id,base);
  if(owner?.owner_event_pk!==parts[0]?.id)
    fail(409,"event_identity_conflict","Review the original source before continuing");
  for(const p of parts){
    if(!memory.visibleEvent(p,agent,readable))fail(403,"memory_grant_required","Source read grant required");
    memory.eventAccess(actor,{...p,operation:action==="write"?"upsert":"delete"});
  }
  function commit(fields:any){
    const body={client_id:client,agent_id:agent,thread_id:thread,causal_parent_ids:[],evidence_root_ids:[base],
      observed_at:now(),...fields};
    const result=memory.recordEvent(actor,body,"atlas-mcp:"+hash(canonical(body)),id("req"),undefined,"mcp");
    if(result.status!=="accepted" || body.operation==="upsert"&&!result.job_id)
      fail(409,"event_identity_conflict","Message changed or was withdrawn");
  }
  function erase(p:any){
    if(p.operation==="delete")return;
    commit({event_id:p.event_id,revision:p.revision+1,operation:"delete",role:p.role,author_id:p.author_id,
      occurred_at:p.occurred_at,content:"",metadata:{source:client,message_id:message,...(p.audience?{conversation_audience:p.audience}:{})}});
  }
  return {prefix,parts,commit,erase};
}

export function forgetMessage(memory:Memory,actor:Actor,agent:string,thread:string,message_id:string,guest?:boolean){
  const {parts,erase}=source(memory,actor,agent,thread,message_id,"delete",guest);
  const live=parts.filter(p=>p.operation==="upsert");
  for(const p of live.reverse())erase(p);
  return {message_id,status:live.length?"deleted":"not_found"};
}

export function rememberMessage(memory:Memory,actor:Actor,agent:string,thread:string,
    message_id:string,role:string,text:string,occurred?:string,guest?:boolean,curate=false){
  // Redact the full message before splitting and veto a notice exposed at
  // either an original or a shifted boundary before replacing any part.
  const {pieces,original}=captureParts(text,piece=>
    automaticStatusNotification({role,content:piece,client_id:client}) ||
    automaticStatusNotification({role,content:redact(piece),client_id:client}));
  if(!pieces.length)return {message_id,status:"skipped",reason:"automatic_status_notification"};
  const shortened=(original?.length??0)>1 && pieces.length===1;
  const {prefix,parts,erase,commit}=source(memory,actor,agent,thread,message_id,"write",guest);
  const head=parts[0];
  if(parts.some(p=>p.role!==role || p.author_id!==head.author_id || p.audience!==head.audience))
    fail(409,"event_identity_conflict","A revision cannot change the speaker");
  if(head?.operation==="delete"||head?.status==="forgotten")return {message_id,status:"stale"};
  const owner=guest===false;
  const author_id=head?.author_id??(role==="assistant"?"agent:"+agent:owner?"alex":"mcp:user:unknown");
  const audience=role==="assistant" ? (head ? head.audience : owner?"agent":"thread") : undefined;
  const companion=head?head.companion_curation===1:curate;
  const occurred_at=head?.occurred_at??occurred??now();
  const same=(p:any,i:number)=>{
    if(!p || p.operation!=="upsert" || p.content!==pieces[i] || p.status==="forgotten")return false;
    const metadata=JSON.parse(p.metadata_json??"{}");
    return metadata.part_count===pieces.length && metadata.part_index===i &&
      !!metadata.atlas_partial_statement===shortened;
  };
  // An in-place edit to a tail leaves the original root and its other
  // siblings intact. Replacing part zero retires all its old siblings.
  const replace=!same(head,0);
  if(!replace && (parts.length!==pieces.length || parts.some((p,i)=>{
    const meta=JSON.parse(p.metadata_json??"{}");
    return meta.part_index!==i || meta.part_count!==pieces.length ||
      p.occurred_at!==occurred_at || p.companion_curation!==head.companion_curation;
  }))) fail(409,"event_identity_conflict","Review the original message parts before continuing");
  if(replace && parts.length>1){
    for(const p of parts.slice(1))memory.eventAccess(actor,{...p,operation:"delete"});
    for(const p of parts.slice(1))erase(p);
  }
  const revision=(head?.revision??0)+1;
  let unchanged=0;
  for(const [index,piece] of pieces.entries()){
    const prior=parts[index];
    if(!replace && same(prior,index)){unchanged++;continue}
    const serial=index===0?0:(revision-1)*64+index;
    commit({event_id:replace?prefix+serial:prior.event_id,revision:replace?revision:prior.revision+1,
      operation:"upsert",role,author_id,occurred_at,content:piece,
      ...(companion?{companion_curation:true}:{}),
      metadata:{source:client,message_id,part_index:index,part_count:pieces.length,
        ...(shortened?{atlas_partial_statement:1}:{}),...(audience?{conversation_audience:audience}:{})}});
  }
  return {message_id,status:unchanged===pieces.length?"unchanged":"accepted",parts:pieces.length,unchanged_parts:unchanged};
}
