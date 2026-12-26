import {join} from "node:path";
import {createHmac} from "node:crypto";
import {Client} from "../atlas-memory/scripts/client.ts";
import {loadCredential,machineText,origin,privateJson,PROTOCOL,keyOf,sha256,stdin} from "../atlas-memory/scripts/wire.ts";
import {consumeTicket} from "../atlas-memory/scripts/authority.ts";

const allowed=new Set(["empty","control","notification","scaffold","noncommunication","scheduled_prompt","unattested",
  "sender_mismatch","mismatched_turn","malformed","unavailable","orphan","missing_content","stale_edit","foreign_edit","blocked_turn"]);
const sessionKey=(s:string,t:string)=>"active:hermes:"+keyOf(s,t);
const iso=(ms:number)=>new Date(ms).toISOString();
const relevant=(v:unknown)=>typeof v==="string" && v.length>0 && v.length<=512;
// A private chat pairing does not authorize a thread in that chat.
const direct=(b:any)=>b.thread==null||b.thread==="";
const contact=(b:any)=>keyOf(b.platform,b.chat,b.thread||"",b.message);
const alias=(key:string)=>"platform:"+key;
const admission=(b:any)=>"ticket:gateway:"+contact(b);
const pairing=(b:any)=>keyOf(b.platform,b.sender,b.chat);
// Recheck the current profile even on a callback in a second process.
// A host edit may carry no author. Bind it to the original authorized
// platform message and a still-permitted pairing, never to message text.
function pairings(cfg:any){
  const map=new Map<string,string>();
  if(!cfg||typeof cfg!=="object"||["owners","peers"].some(key=>cfg[key]!==undefined&&!Array.isArray(cfg[key])))return map;
  const add=(r:any,kind:string)=>{
    if(!r || Object.keys(r).length!==3 || !["discord","telegram"].includes(r.platform) ||
       ![r.sender_id,r.chat_id].every(x=>relevant(x)&&x.trim()===x))return;
    const key=keyOf(r.platform,r.sender_id,r.chat_id);
    map.set(key,map.has(key)&&map.get(key)!==kind?"ambiguous":kind);
  };
  for(const r of cfg.owners??[])add(r,"owner");
  for(const r of cfg.peers??[])add(r,"peer");
  if(Array.isArray(cfg.owner_native_ids)&&cfg.owner_native_ids.length===1 &&
      Array.isArray(cfg.owner_chats)&&cfg.owner_chats.length===1)
    add({platform:cfg.owner_platform,sender_id:cfg.owner_native_ids[0],chat_id:cfg.owner_chats[0]},"owner");
  return map;
}
function signedText(client:Client,b:any,text:string){
  return createHmac("sha256",client.cred.capture_key??client.cred.token)
    .update(keyOf(contact(b),b.sender,b.kind,text)).digest("hex");
}

export async function hermes(client:Client,b:any,cfg:any){
  const box=client.box;
  if(client.cred.client_id!=="hermes"||b?.protocol!==PROTOCOL)throw Error("bad_input");
  if(b.action==="status")return box.status();
  if(b.action==="doctor")return client.doctor();
  if(b.action==="flush"){
    const delivered=await box.flush(1100);
    if(b.recovered===true)box.tick("bridge_recovered");
    return {delivered,...box.status()};
  }
  if(b.action==="admit"){
    if(!direct(b)||!["discord","telegram"].includes(b.platform)||!["owner","peer"].includes(b.kind)||
      ![b.sender,b.chat,b.message].every(relevant)||typeof b.text!=="string"||!b.text.trim()||machineText(b.text))
      return {state:"ignored"};
    if(pairings(cfg).get(pairing(b))!==b.kind)return {state:"sender_mismatch"};
    return box.atomic(()=>{
      if(!client.enabled("")||box.get(alias(contact(b))))return {state:"withheld"};
      box.set(admission(b),{digest:signedText(client,b,b.text),length:b.text.length,
        epoch:box.get("privacy_epoch")||0,expires:Date.now()+5*60_000});
      return {state:"admitted"};
    });
  }
  if(b.action==="skip"){
    const reason=allowed.has(b.reason)?b.reason:"malformed";
    box.tick("skip_"+reason);
    if(reason==="malformed" && relevant(b.session) && relevant(b.turn))
      box.flag(b.session,b.turn,"malformed_native");
    return {state:reason};
  }
  if(b.action==="change"){
    if(![b.platform,b.chat,b.message].every(relevant)||!["message_edited","message_deleted"].includes(b.change))throw Error("bad_input");
    // Retain withdrawal of a previously observed thread without authorizing new speech.
    if(!direct(b)&&(b.change!=="message_deleted"||!relevant(b.thread)))return {state:"withheld"};
    return box.atomic(()=>{
      const key=alias(contact(b));
      const prior=box.get(key);
      const deleting=b.change==="message_deleted";
      if(!prior){
        // A delete that arrives before the fresh callback must fence it too.
        // Hold unknown edits for human review. Never store unbound content.
        box.set(key,{fenced:true,deleted:deleting});box.tick("skip_orphan");return {state:"orphan"};
      }
      if(prior.fenced||prior.deleted)return {state:"stale"};
      if(b.author && sha256(b.author)!==prior.author){box.tick("skip_foreign_edit");return {state:"foreign_edit"}}
      const editTime=Date.parse(b.edited_at);
      if(!deleting){
        if(!prior.binding||pairings(cfg).get(prior.binding)!==prior.kind){
          box.tick("skip_sender_mismatch");return {state:"sender_mismatch"};
        }
        if(!Number.isFinite(editTime)||editTime<prior.last){
          box.tick("skip_stale_edit");return {state:"stale_edit"};
        }
        if(typeof b.text!=="string" || machineText(b.text)){
          box.flag(prior.session,prior.source,"missing_content");
          return {state:"quarantined"};
        }
        // Both supported event envelopes cap edited text at 8192 code points.
        if(Array.from(b.text).length>=8192){
          box.flag(prior.session,prior.source,"possibly_truncated");return {state:"quarantined"};
        }
        if(editTime===prior.last && prior.edited){
          if(sha256(b.text)===prior.edited)return {state:"duplicate"};
          box.flag(prior.session,prior.source,"conflicting_edit");return {state:"quarantined"};
        }
      }
      const revision=prior.revision+1;
      const visibility=cfg.share_owner===true?prior.visibility:"private";
      const {session,source,producer,peer,occurred_at}=prior;
      const result=box.capture({session,source,producer,peer,occurred_at,revision,visibility,
        text:deleting?"":b.text,operation:deleting?"delete":"upsert"},prior.project);
      if(result==="captured"||result==="duplicate"){
        box.set(key,{...prior,revision,visibility,deleted:deleting,last:deleting?prior.last:editTime,edited:deleting?undefined:sha256(b.text)});
        box.resolve(prior.session,prior.source);
      }
      return {state:result};
    });
  }
  const {session,turn}=b;
  if(!relevant(session))throw Error("bad_input");
  if(b.action==="erase"){box.forgetSession(session);return {erased:true}}
  if(!relevant(turn))throw Error("bad_input");
  const active=sessionKey(session,turn);
  // A fresh process is created for each callback. Only the first request
  // carries the native project. Later callbacks use the original binding.
  const project=b.action==="begin"?b.project:box.get(active)?.project;
  if(project!==undefined){
    if(client.options.project!==undefined&&client.options.project!==project||
       b.project!==undefined&&b.project!==project)return {state:"withheld",ok:false};
    client.options.project=project;
  }
  if(b.action==="begin"){
    const t=box.atomic(()=>{
      if(!client.enabled(session))return {state:"withheld"};
      let binding:string|undefined;
      let state="ignored";
      if(b.kind==="report" && b.platform==="cron" && cfg.capture_reports===true)state="report";
      else{
        if(typeof b.text!=="string" || machineText(b.text))return {state:"ignored"};
        const ticket=b.kind==="ticket"?consumeTicket(client,b):undefined;
        const native=b.kind==="owner"||b.kind==="peer";
        if(!native&&!ticket)return {state:"unattested"};
        if(native){
          if(!direct(b))return {state:"unattested"};
          const proof=box.get(admission(b));
          if(proof)box.set(admission(b),undefined);
          binding=pairing(b);
          if(pairings(cfg).get(binding)!==b.kind){
            box.tick("skip_sender_mismatch");return {state:"sender_mismatch"};
          }
          // A reply pointer may precede the exact signed human text. It is
          // context from the gateway and is never itself intake or a query.
          const speech=proof?b.text.slice(-proof.length):"";
          if(!proof || proof.epoch!==(box.get("privacy_epoch")||0) || proof.expires<Date.now() ||
             !speech || signedText(client,b,speech)!==proof.digest ||
             (b.text!==speech&&(!b.text.startsWith("[Replying to")||!b.text.endsWith('"]\n\n'+speech)))){
            box.tick("skip_unattested");return {state:"unattested"};
          }
          b.text=speech;
        }
        const source=native?"platform:"+contact(b):"turn:"+keyOf(ticket!.turn);
        const prior=native?box.get(alias(contact(b))):undefined;
        if(prior)return {state:prior.fenced||prior.deleted?"stale":"duplicate"};
        const item={
          session,source,producer:b.kind==="peer"?"peer_message" as const:"owner_input" as const,
          peer:b.kind==="peer"?keyOf(b.platform,b.sender):undefined,
          occurred_at:ticket?.occurred_at||iso(b.at),revision:1,
          visibility:ticket?.visibility??(cfg.share_owner===true?"shared" as const:"private" as const),
        };
        state=client.capture({...item,text:b.text});
        if(state!=="captured")return {state};
        if(native)box.set(alias(contact(b)),{...item,binding,kind:b.kind,author:sha256(b.sender),last:b.at,project:b.project});
      }
      box.resolve(session,turn);
      box.set(active,{project:b.project,platform:b.platform,binding,kind:b.kind,epoch:box.get("privacy_epoch")||0,expires:Date.now()+6*3600000});
      return {state};
    });
    if(t.state!=="captured" || b.kind==="peer")return t;
    const d=await client.recall({session,turn,query:b.text});
    return box.atomic(()=>{
      const state=box.get(active);
      if(!state||!d.context||state.epoch!==(box.get("privacy_epoch")||0)||!client.transfer(session,d))return {...t,context:""};
      box.set(active,{...state,placement:d.recall_id});
      return {...t,context:d.context,recall_id:d.recall_id};
    });
  }
  if(b.action==="finish"){box.set(active,undefined);return {state:"closed"}}
  if(b.action==="placed"){
    const eligible=(t:any)=>t&&t.placement&&t.placement===b.recall_id&&t.platform===b.platform&&
      (!t.binding||pairings(cfg).get(t.binding)===t.kind)&&t.epoch===(box.get("privacy_epoch")||0)&&
      !box.disabled(session,t.project)&&!box.get("blocked");
    if(!eligible(box.get(active)))return {ok:false};
    const ok=await client.acceptOffer(session,turn,b.recall_id,()=>{
      const t=box.get(active);
      if(!eligible(t))return false;
      box.set(active,{...t,placement:undefined,placed:b.recall_id});
      box.tick("placed");
      return true;
    });
    return {ok};
  }
  const activeTurn=box.get(active);
  if(!activeTurn||activeTurn.expires<Date.now()||activeTurn.epoch!==(box.get("privacy_epoch")||0)||
    activeTurn.kind==="report"&&cfg.capture_reports!==true||
    activeTurn.binding&&pairings(cfg).get(activeTurn.binding)!==activeTurn.kind||
    box.disabled(session,activeTurn.project)||box.get("blocked"))return {state:"withheld"};
  if(b.action==="injected"){
    return {ok:activeTurn.placed===b.recall_id && activeTurn.platform===b.platform &&
      client.injected(session,turn,b.recall_id)};
  }
  if(b.action==="continuation"){
    if(!b.recall_id || activeTurn.placed!==b.recall_id || activeTurn.platform!==b.platform ||
       !await client.continuing(session,turn,activeTurn.epoch,b.recall_id)||
       box.get(active)?.placed!==b.recall_id)return {ok:false};
    box.tick("continuation");return {ok:true};
  }
  if(b.action==="reply"){
    if(!relevant(b.id)||b.platform!==activeTurn.platform)return {state:"withheld"};
    const state=box.capture({session,source:"assistant:"+keyOf(turn,b.id),producer:"assistant_reply",reply_to:turn,
      occurred_at:iso(b.at),visibility:"private",text:b.text,revision:1},activeTurn.project);
    return {state};
  }
  throw Error("bad_input");
}

if(import.meta.main)try{
  const dir=process.argv[2];
  const cfg=privateJson(join(dir,"..","config.json"));
  const cred=loadCredential(cfg.credential_file,"hermes","hermes");
  if(cred.agent_id!==cfg.profile || origin(cfg.url)!==cred.url)throw Error("binding_mismatch");
  const b=await stdin();
  const client=new Client(cred,join(dir,"state"),{project:b.project,token_budget:cfg.max_recall_tokens,
    retention_days:cfg.retention_days,timeout_ms:Math.min(1750,1000*(cfg.recall_timeout_seconds??1.5))});
  try{process.stdout.write(JSON.stringify(await hermes(client,b,cfg)))}finally{client.close()}
}catch{process.exitCode=1}
