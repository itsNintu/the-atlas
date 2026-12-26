// One-shot owner assertions, written by the trusted composer BEFORE dispatch.
// No prompt bodies in the ticket database. Never derive identity from message text.
import { createHmac } from "node:crypto";
import { type Client } from "./client.ts";
import { keyOf, machineText, sha256 } from "./wire.ts";

export type Input={session:string; text:string; project:string};
export type Attestation=Input & {turn:string; occurred_at:string; visibility:"private"|"shared"};
export type Ticket=Pick<Attestation,"turn"|"occurred_at"|"visibility"> & {epoch:number;expires:number};

function ticketDigest(client:Client,session:string,project:string,digest:string){
  if(![session,project].every(x=>typeof x==="string"&&!!x.trim())||session.length>512||project.length>4096||
    typeof digest!=="string"||!/^[a-f0-9]{64}$/.test(digest))
    throw Error("bad_input");
  const c=client.cred;
  return createHmac("sha256",c.capture_key??c.token)
    .update(keyOf(c.client_id,c.agent_id,session,project,digest)).digest("hex");
}
function fingerprint(client:Client,input:Input){
  if(typeof input?.text!=="string"||input.text.length>2_000_000||machineText(input.text))throw Error("bad_input");
  return ticketDigest(client,input.session,input.project,sha256(input.text));
}
export function authorizeTurn(client:Client,input:Attestation) {
  const digest=fingerprint(client,input),box=client.box;
  if(!input.turn||typeof input.turn!=="string"||input.turn.length>256||
      !["private","shared"].includes(input.visibility)||
      !Number.isFinite(Date.parse(input.occurred_at)) || Math.abs(Date.parse(input.occurred_at)-Date.now())>120000)
    throw Error("bad_input");
  return box.atomic(()=>{
    if(!client.enabled(input.session,input.project))return false;
    const ticket:Ticket={turn:input.turn,occurred_at:new Date(input.occurred_at).toISOString(),visibility:input.visibility,
      epoch:box.get("privacy_epoch")||0,expires:Date.now()+120000};
    const previous=box.get("ticket:"+digest);
    if(previous?.expires>Date.now()&&previous.epoch===ticket.epoch&&previous.turn!==input.turn)return false;
    if(!box.reserve(input.session,"attest:"+input.turn))return false;
    box.set("ticket:"+digest,ticket);
    box.tick("authorized_turn");
    return true;
  });
}
export function consumeTicket(client:Client,input:Input):Ticket|undefined{
  if(!client.observes()||!input?.text||machineText(input.text)||
     client.options.project!==undefined&&client.options.project!==input.project)return;
  const key="ticket:"+fingerprint(client,input),box=client.box;
  return box.atomic(()=>{
    const t=box.get(key) as Ticket|undefined;
    if(t)box.set(key,undefined);
    if(t && t.expires>=Date.now() && t.epoch===(box.get("privacy_epoch")||0) &&
        client.enabled(input.session,input.project))return t;
  });
}

// A composer dispatch can be cancelled after admission but before the host
// observes it. Only withdraw this exact ticket, never a later identical turn.
export function withdrawTicket(client:Client,input:(Input|{session:string;project:string;text_sha256:string}) & {turn:string}){
  if(client.options.project!==undefined&&client.options.project!==input.project)return false;
  if("text_sha256" in input && "text" in input)throw Error("bad_input");
  const key="ticket:"+("text_sha256" in input?
    ticketDigest(client,input.session,input.project,input.text_sha256):fingerprint(client,input)),box=client.box;
  return box.atomic(()=>{
    const current=box.get(key);
    if(!current||current.turn!==input.turn)return false;
    box.set(key,undefined);
    box.tick("dispatch_cancelled");
    return true;
  });
}
