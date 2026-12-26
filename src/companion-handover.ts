import { episodeSpeaker, relatedEpisode } from "./companion-contract.ts";
import { independentStatementSQL } from "./companion-request-source.ts";
import { fixedRootSQL } from "./event-effects.ts";
import type { Memory } from "./memory.ts";
import { activeChanges,approvedChangeSQL } from "./memory-truth.ts";
import { sourceConversation } from "./recall-conversation.ts";
import { originColumns } from "./recall-hydration.ts";

type Handover={id:string;target_id:string;replacement_id:string;event_pk:string;effective_at:string};

// An inherited change can outlive the job and statement through which
// it was learned. Apply the same proof to a duplicate or a longer chain.
// A custom root can become a reference when a late parent arrives. Such
// reports can still support direct changes while their evidence survives.
export function episodeChangeProof(memory:Memory,e:any,recorded:string) {
  const {store}=memory,scope="agent:"+e.agent_id;
  const audience=sourceConversation(store,e,[scope]);
  const claims=new Map<string,any>();
  function claim(id:string) {
    if (!claims.has(id)) {
      const m=store.one(`SELECT * FROM memories WHERE id=? AND workspace_id=? AND scope=? AND kind='episode'
        AND derived=0 AND predicate<>'support_preference'`,id,e.workspace_id,scope);
      if (m && memory.admitted(m,recorded) && audience.visible(m))
        m.supports=memory.communicationSupport(m,audience);
      claims.set(id,m?.supports?.length ? m : null);
    }
    return claims.get(id);
  }
  // A delayed report can cite a later statement made by the owner.
  // Both must stand on their own. If the report depends on a parent,
  // erasing that parent also cancels the deciding job. A different
  // worker finishing last cannot make that decision permanent.
  const origins=new Map<string,boolean>();
  function independentDecision(change:string,source:string) {
    const input=store.one(`SELECT j.event_pk FROM memory_episode_change_jobs link
      JOIN memory_jobs j ON j.id=link.job_id WHERE link.change_id=?`,change)?.event_pk;
    // A legacy edge can retain its own recorded time without proving
    // the authority of another, newly inferred edge.
    if (!input) return false;
    if (input===source) return true;
    if (!origins.has(input)) {
      const row=store.one(`SELECT ${originColumns} FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id
        WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.reset_epoch=? AND ${independentStatementSQL} AND ${fixedRootSQL("e")}`,
        input,e.workspace_id,e.agent_id,e.reset_epoch);
      origins.set(input,!!row && episodeSpeaker(row)===episodeSpeaker(e) && audience.supported(row));
    }
    return origins.get(input);
  }
  const checked=new Map<string,boolean>();
  function eligible(c:Handover & {type?:string}) {
    if (!c.replacement_id) return false;
    if (!checked.has(c.id)) {
      const before=claim(c.target_id), after=claim(c.replacement_id);
      // A direct change can depend on another message. It cannot
      // confer an independent lifetime on a link that will outlive
      // that dependency. Check the exact witness, even on a repeat.
      const witnessed=(claim:any)=> {
        if (!claim) return false;
        const witness=store.one(`SELECT e.client_id,e.event_id,e.revision FROM memory_events e
        JOIN memory_supports s ON s.event_pk=e.id AND s.memory_id=? AND s.roots_json=e.roots_json
        WHERE e.id=? AND e.workspace_id=? AND e.agent_id=? AND e.reset_epoch=? AND ${independentStatementSQL} AND ${fixedRootSQL("e")}`,
          claim.id,c.event_pk,e.workspace_id,e.agent_id,e.reset_epoch);
        return witness && claim.supports.some((s:any)=>s.client_id===witness.client_id &&
          s.event_id===witness.event_id && s.revision===witness.revision);
      };
      // Conflict rows are reciprocal. Both cite the statement that
      // introduced the dispute, even when it is the target of the row.
      checked.set(c.id,!!(before && after &&
        (c.type && c.type!=="state_change" || before.valid_from<c.effective_at) &&
        relatedEpisode(after,before,e) && relatedEpisode(before,after,e) && independentDecision(c.id,c.event_pk) &&
        (witnessed(after) || c.type==="conflict" && witnessed(before))));
    }
    return checked.get(c.id);
  }
  return eligible;
}

// An approved change can join two chains whose jobs did not finish in
// occurrence order. Close each earlier state on the later statement,
// even if the intervening message is subsequently removed. This happens
// in the completion transaction. Nothing pending can bridge the two.
export function completeEpisodeHandovers(memory:Memory,e:any,recorded:string,
    record:(source:string,target:string,replacement:string,effective:string)=>string) {
  const {store}=memory, scope="agent:"+e.agent_id;
  // One named switch can replace just one form of support. A neighbor
  // on either side cannot show that another action was replaced.
  const queue:Handover[]=store.all(`SELECT c.* FROM memory_episode_change_jobs link
    JOIN memory_changes c ON c.id=link.change_id JOIN memories m ON m.id=c.target_id
    WHERE link.job_id=? AND c.type='state_change' AND c.replacement_id IS NOT NULL
      AND m.workspace_id=? AND m.scope=? AND m.predicate<>'support_preference'`,e.job_id,e.workspace_id,scope);
  if (!queue.length) return;
  const eligible=episodeChangeProof(memory,e,recorded);
  const live=new Map<string,Handover[]>();
  function changes(id:string) {
    if (!live.has(id)) {
      const current=activeChanges(store,id,recorded).filter(c=>c.type==="state_change" && c.replacement_id);
      live.set(id,current);
    }
    return live.get(id)!;
  }
  // Many paths can reach the same successor. Only fetch a predecessor's
  // exact change once. Loading its full history here makes long chains
  // repeatedly revalidate every intervening communication.
  const linked=new Map<string,Set<string>>();
  function targets(last:Handover) {
    const key=JSON.stringify([last.event_pk,last.replacement_id,last.effective_at]);
    if (!linked.has(key)) linked.set(key,new Set());
    return linked.get(key)!;
  }
  function join(first:Handover,last:Handover) {
    const {target_id}=first;
    const {replacement_id,event_pk,effective_at}=last;
    if (first.replacement_id!==last.target_id || first.effective_at>=effective_at ||
        target_id===replacement_id || targets(last).has(target_id) ||
        store.all(`SELECT c.* FROM memory_changes c WHERE c.target_id=? AND c.replacement_id=?
          AND c.event_pk=? AND c.effective_at=? AND c.type='state_change' AND ${approvedChangeSQL}`,
          target_id,replacement_id,event_pk,effective_at,recorded).some(eligible) ||
        !eligible(first) || !eligible(last)) return;
    const id=record(event_pk,target_id,replacement_id,effective_at);
    const link={id,target_id,replacement_id,event_pk,effective_at};
    targets(last).add(target_id);
    live.get(target_id)?.push(link);
    queue.push(link);
  }
  const initial=queue.length;
  for (const [index,link] of queue.entries()) {
    // Two independent statements can each replace the same view. A
    // later date alone cannot turn them into a chain. A delayed report
    // can still cite a later replacement through its own assessment.
    if (index<initial && !activeChanges(store,link.target_id,recorded,link.id).length) continue;
    const done=targets(link);
    for (const prev of store.all(`SELECT target_id,id FROM memory_changes
      WHERE replacement_id=? AND type='state_change' AND effective_at<?`,link.target_id,link.effective_at)) {
      if (done.has(prev.target_id)) continue;
      const first=activeChanges(store,prev.target_id,recorded,prev.id)[0];
      if (first) join(first,link);
    }
    for (const last of changes(link.replacement_id)) join(link,last);
  }
}
