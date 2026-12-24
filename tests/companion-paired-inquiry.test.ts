import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {viewAndAccount} from "../src/companion-inquiry.ts";

const subject="teaching classes at the orchard";
const reason="the shade keeps everyone cool";
const story="I painted the orange gate near the orchard at dusk. A fox came to watch.";
const view="What do you think of "+subject+"?";
const event="What happened when I painted the orange gate?";
const details={unverified_speaker:false,companion_details:true,token_budget:300};

function visit() {
  const f=companionFixture();
  f.seed("similar",at(1),"I painted the green gate near the orchard. A puppy ran under the tree.",{predicate:"personal_moment"});
  f.seed("gate",at(2),story,{predicate:"personal_moment"});
  f.seed("classes",at(3),"I favor "+subject+" because "+reason+".",{subject,predicate:"agent_favors",object:reason},assistant);
  const object="the orchard", preference="the paths are wide";
  f.seed("fruit",at(4),"I favor "+object+" because "+preference+".",
    {subject:object,object:preference,predicate:"agent_favors"},assistant);
  return f;
}

test("the person's account and the assistant's position each need their own source",async()=>{
  const prompts=[view,"Wren, do you support "+subject+"?","Where do you stand on "+subject+"?",
    "Why do you favor "+subject+"?"].flatMap(v=>[v+" "+event,event+" "+v]);
  prompts.push(view.slice(0,-1)+", and "+event.toLowerCase());
  for (const order of [["gate","classes"],["classes","gate"]]) {
    const f=visit();
    try {
      const live=new Set(order);
      for (const removed of [undefined,...order]) {
        if (removed) { f.remove(removed); live.delete(removed); }
        for (const q of prompts) {
          const p=await f.recall(q,at(5),details);
          expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],q).toEqual(live.has("gate")?["gate"]:[]);
          expect(p.companion?.opinions.flatMap(v=>v.basis.map(b=>b.source.event_id)),q).toEqual(live.has("classes")?["classes"]:[]);
          expect(p.agent_context?.includes("A fox"),q).toBe(live.has("gate"));
          expect(p.agent_context?.includes(reason),q).toBe(live.has("classes"));
          expect(p.agent_context).not.toMatch(/green gate|puppy|paths are wide/);
        }
      }
    } finally { f.store.close(); }
  }
});

test("the whole turn sets boundaries and neither half can supply a missing speaker or object",async()=>{
  const q=event+" "+view;
  for (const indirect of ["Proofread this. "+q,"Lee, "+q,"He asked “"+q+"”",event+" What do you think of that?",
    "What happened to her? "+view,"What happened when I painted the gate? What did Emma say about the orchard?"])
    expect(viewAndAccount(indirect,"wren"),indirect).toBeUndefined();
  const f=visit();
  try {
    for (const extra of [{withhold_history:true},{recent_context:[{role:"user",content:"Proofread my next message."}]},
      {conversation_scope:"thread",thread_id:"elsewhere"},{conversation_scope:"thread",unverified_speaker:true}]) {
      const p=await f.recall(q,at(8),{...details,...extra});
      expect(p.agent_context).not.toMatch(/gate|orchard|shade|fox/);
      expect(p.companion?.grounding.sources).toEqual([]);
    }
    for (const extra of [{token_budget:25},{companion_details:false},{unverified_speaker:undefined}]) {
      const p=await f.recall(q,at(8),{...details,...extra});
      expect(p.agent_context).not.toMatch(/gate|fox/);
      expect(p.companion?.recollections??[]).toEqual([]);
    }
    expect((await f.recall(view,at(8),details)).agent_context).not.toContain("gate");
    expect((await f.recall(event,at(8),details)).agent_context).not.toContain(reason);
  } finally { f.store.close(); }
});
