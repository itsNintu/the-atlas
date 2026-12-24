import type { Store } from "./store.ts";
import type { ContextualReason } from "./companion-reconsider.ts";
import { ApiError } from "./errors.ts";

// The in-process MCP adapter awaits the REST body after the last synchronous
// evidence read. Tie a check to the actual request, never to a wire field or
// client-supplied ID. The stamp includes changes to evidence outside the
// bounded citation sample, even when only a single cue fits the budget.
export type OpinionTarget = {reason:ContextualReason; stamp:string; since:number; until:number};
type ReadTicket = { stamp?: string; permitReader?:()=>boolean; opinion?:OpinionTarget };
const reads = new WeakMap<object,ReadTicket>();
function unchanged(store:Store, stamp:string | undefined) {
  if (stamp===undefined || store.readStamp()!==stamp)
    throw new ApiError(409,"memory_source_changed","Memory changed before delivery. Retry the lookup.",true);
}
export function permitReader(body:object) {
  const check=reads.get(body)?.permitReader;
  return !check || check();
}
// Only the in-process MCP adapter can supply a parsed question target.
// Neither a REST field nor a model tool argument can select a source.
export function opinionTarget(body:object) {
  return reads.get(body)?.opinion?.reason;
}
export function watchRead(request: Request, permitReader?:()=>boolean, opinion?:OpinionTarget) {
  const ticket: ReadTicket = {permitReader,opinion};
  reads.set(request,ticket);
  return (store: Store) => {
    // Cover the gap between resolving the two sources and starting REST.
    if (opinion && (ticket.stamp!==opinion.stamp || Date.now()<opinion.since || Date.now()>opinion.until))
      throw new ApiError(409,"memory_source_changed","Conversation changed before delivery",true);
    unchanged(store,ticket.stamp);
  };
}
export function bindRead(request: Request, body: object) {
  const enclosing=reads.get(request);
  const ticket: ReadTicket=enclosing ?? {permitReader:()=>!request.signal.aborted};
  reads.set(body,ticket);
  // The internal MCP caller rechecks attribution and grants first. It owns
  // the outermost delivery and checks this same ticket at serialization.
  return enclosing ? undefined : (store:Store) => unchanged(store,ticket.stamp);
}
export function sealRead(body: object, store: Store, stamp: string) {
  // Another WAL connection can commit between any two synchronous SQL
  // statements. Compare with the start of the final set of evidence reads.
  unchanged(store,stamp);
  const ticket=reads.get(body);
  if (ticket) ticket.stamp=stamp;
}

// Opt-in wire projection only: selection, source checks and the post-await fence
// always operate on full evidence. Keep feedback IDs and source/time custody;
// excerpts/triples remain available through the ordinary authenticated full API.
export function nativeMemory(m:any):any {
  const {id,scope,version,valid_from,valid_to,recorded_from,historical,historical_start_unknown,conflict,evidence_roots}=m;
  return {id,scope,version,valid_from,valid_to,recorded_from,
    ...(historical!==undefined?{historical}:{}),...(historical_start_unknown!==undefined?{historical_start_unknown}:{}),conflict,evidence_roots,
    supports:(m.supports??[]).map(({client_id,event_id,revision,role,author_id,occurred_at}:any)=>({client_id,event_id,revision,role,author_id,occurred_at})),
    corrections:(m.corrections??[]).map(({change_id,target_id,type,meaning,effective_at,recorded_at,source}:any)=>({change_id,target_id,type,meaning,effective_at,recorded_at,source})),
  };
}
