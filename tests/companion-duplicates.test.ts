import { expect,test } from "bun:test";
import { at,assistant,companionFixture } from "./companion-fixture.ts";
import { companionEpisodeAllowed,relatedEpisode } from "../src/companion-contract.ts";
import { validateDecisions } from "../src/inference.ts";
import { memoryGraph } from "../src/memory-graph.ts";
import { validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { sourceConversation } from "../src/recall-conversation.ts";
import { now } from "../src/store.ts";

// Explicitly authored decisions and equivalent statements. No extraction.
const owner={unverified_speaker:false,companion_details:true};
const ferry="I took the first ferry to the island and folded my ticket into an origami crane.";
const other="I folded my ticket into an origami crane on the first ferry to the island.";
const query="What did I tell you about the first ferry to the island?";
const train="I prefer night trains because quiet carriages help me focus.";
type Fixture=ReturnType<typeof companionFixture>;

function tell(f:Fixture,predicate:string,text:string,duplicate?:string) {
  const voice=predicate==="agent_favors";
  const id=duplicate?"second":"first";
  const receipt=f.event(id,text,at(duplicate?3:2),voice?assistant:{});
  const j=f.worker.claim();
  expect(j?.id).toBe(receipt.job_id);
  const {e,scopes}=f.worker.live(j)!;
  const [d]=validateDecisions({decisions:[{
    kind:"episode",scope:"agent:wren",object_entity:false,valid_from:at(2),valid_to:null,
    subject:voice?"night trains":"speaker",predicate,object:voice?text.split(" because ")[1].slice(0,-1):text,
    importance:0.7,confidence:0.9,evidence_event_ids:[id],
  }]}).decisions;
  const readable=f.memory.authorize(f.actor,"wren");
  const context=sourceConversation(f.store,e,readable);
  const lookup=()=>f.memory.candidates(e.workspace_id,[d.scope!],text,24,undefined,context);
  const candidates=lookup().filter(c=>relatedEpisode(d,c,e));
  expect(candidates.map(c=>c.id)).toEqual(duplicate?[duplicate]:[]);
  f.worker.validate([d],e,scopes,candidates);
  expect(companionEpisodeAllowed(d,e)).toBe(true);
  const [assessment]=validateCandidateAssessments({
    assessments:candidates.map(c=>({id:c.id,disposition:"duplicate"})),
  },candidates.map(c=>c.id));
  return f.store.transaction(()=>{
    const memory=f.worker.apply(e,d,undefined,"disabled",readable);
    f.worker.applyReconciliation(j,e,memory,assessment,candidates);
    f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
    f.worker.finish(j,"succeeded");
    return {memory,lookup,object:d.object!};
  });
}

for (const [predicate,a,b,question] of [
  ["agent_favors",train,"I prefer night trains because I can focus in quiet carriages.","What do you think about night trains?"],
  ["agent_favors",train,train.replace("quiet","QUIET"),"What do you think about night trains?"],
  ["personal_moment",ferry,other,query],
  ["shared_experience","I am grieving the loss of my mother.","I'm grieving the loss of my mother.","How are you feeling today?"],
  ["support_preference","Please be honest whenever I share my illustrations with you.",
    "Whenever I share my illustrations with you, please be honest.","What do you think of my illustrations?"],
]) test("a duplicate preserves independent wording for "+b,async()=>{
  for(const remove of ["first","second"]) {
    const f=companionFixture();
    try {
      const first=tell(f,predicate,a);
      const second=tell(f,predicate,b,first.memory);
      expect(first.memory).not.toBe(second.memory);
      const valid=async(day:number)=>{
        const state=await f.state(question,at(day),owner);
        return state.opinions.length+state.grounding.independent_experiences+
          (state.recollections?.length??0)+Number(state.response.preference?.style==="candid");
      };
      expect(await valid(1)).toBe(0);
      expect(await valid(2)).toBe(1);
      expect(await valid(3)).toBe(1);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      f.remove(remove);
      const deleted=remove==="first"?first:second;
      const graph=memoryGraph(f.memory,f.actor,{agent_id:"wren",include_history:true,valid_at:at(4)});
      expect(JSON.stringify([graph,deleted.lookup()])).not.toContain(deleted.object);
      expect(graph.edges.map(m=>m.id)).toEqual([remove==="first"?second.memory:first.memory]);
      expect(await valid(4)).toBe(1);
    } finally { f.store.close(); }
  }
});

test("identical stories can be recalled once without inventing an event date",async()=>{
  for (const same of [true,false]) {
    const f=companionFixture();
    try {
      const first=tell(f,"personal_moment",ferry);
      if (same) expect(tell(f,"personal_moment",ferry,first.memory).memory).toBe(first.memory);
      else f.seed("second",at(3),ferry,{predicate:"personal_moment"});
      for(const id of ["first","second"]) {
        for (const question of [query,"When did I take the first ferry to the island?"]) {
          const packet=await f.recall(question,at(4),owner);
          expect(packet.companion?.recollections?.map(m=>m.source.event_id)).toEqual([id]);
          expect(packet.agent_context?.split(ferry)).toHaveLength(2);
          expect(packet.agent_context).not.toContain("2026-01");
        }
        f.remove(id);
      }
      expect((await f.state(query,at(4),owner)).recollections).toBeUndefined();
    } finally { f.store.close(); }
  }
});
