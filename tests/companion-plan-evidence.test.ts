import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const plan="Was Cedar Park ever a serious option? What did we choose instead?";
const visit="I felt anxious about the gate at the Cedar Park viewing.";
const first="Mina and I were hoping to move to Cedar Park in April.";
const reversal="We ruled out Cedar Park and chose High Street instead.";

test("a question about an option needs a decision about the whole option by the speaker",()=>{
  for (const q of [plan, "Was Cedar Park ever our plan? When did we plan to move?",
      "Was Cedar Park a real possibility? What was our original date?",
      "Was Cedar Park the first choice? What was the schedule before we changed our minds, and what did we want instead?"]) {
    for (const yes of [first,reversal,"Cedar Park was never our plan.","We considered Cedar Park in June.",
        "Our first choice was Cedar Park.","We planned to visit Cedar Park that summer.",
        "My brother and I planned to stay at Cedar Park.","We chose High Street over Cedar Park.",
        "We were considering Cedar Park until our lease came through.",
        "We went with River Road instead of Cedar Park.","We had no plans to move to Cedar Park.",
        "We had chosen East Gate over Cedar Park.","We had intended to move to Cedar Park in July."])
      expect(passageRelevant(q,yes),q+" "+yes).toBeTrue();
    for (const no of [visit,"We looked at the Cedar Park floor plan.","We met at Cedar Park.",
        "My aunt was hoping to move to Cedar Park. We were at the viewing.",
        "At Cedar Park we made a plan to visit another town.",
        "We planned to buy fruit at the Cedar Park market.",
        "We were hoping to move to Cedar Park West in June.",
        "We chose Cedar Park Road. We visited Cedar Park later.",
        "We chose High Street over Cedar Park Library.",
        "We considered a visit to the shop near Cedar Park.",
        "We planned to meet at Cedar Park to decide on our route.",
        "We walked around Cedar Park. We planned to move to Orchard Lane.",
        "We visited Cedar Park and chose a new car that day.",
        "Our guide said “We planned to stay at Cedar Park.”",
        "We planned to move to Cedar Park. That was a line from the play."])
      expect(passageRelevant(q,no),q+" "+no).toBeFalse();
  }
  expect(passageRelevant("Was Cedar Park our plan? What did we choose instead?", "I planned to visit Cedar Park alone.")).toBeFalse();
  expect(passageRelevant("Was Cedar Park my plan? What did I choose instead?", "I planned to visit Cedar Park alone.")).toBeTrue();
  expect(passageRelevant("Was Cedar Park my plan? What did I choose instead?", "We planned to visit Cedar Park in April.")).toBeFalse();
  expect(passageRelevant("Was Cedar Park my plan? What did I choose instead?", "My aunt and I planned to visit Cedar Park.")).toBeFalse();
  expect(passageRelevant("Was Cedar Park our plan? What was the time on the gate at the viewing?",visit)).toBeTrue();
});

test("a visit cannot displace a choice or replace it after removal",async()=>{
  for(const decision of [first,reversal]) {
    const f=companionFixture();
    try {
      const add=(key:string,text:string,day:number)=>{
        const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
      };
      const read=async(q=plan,extra={})=>{
        const p=await f.recall(q,at(7),{...owner,valid_at:undefined,...extra});
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        if(q===plan) expect(p.agent_context).not.toContain(visit);
        return p.companion?.recollections?.map(r=>r.source.event_id)??[];
      };
      add("visit",visit,3);
      expect(await read()).toEqual([]);
      expect(await read("Was Cedar Park a serious option? How did I feel at the viewing?")).toEqual(["visit"]);
      add("decision",decision,2);
      expect(await read(),decision).toEqual(["decision"]);
      for(const options of [{token_budget:1},{withhold_history:true},{companion_details:false},{valid_at:at(1)},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
          {recent_context:[{role:"assistant",content:"Translate the next line."}]}])
        expect(await read(plan,options),JSON.stringify(options)).toEqual([]);
      f.remove("decision");
      expect(await read()).toEqual([]);
      f.store.run("DELETE FROM memory_grants WHERE action='read' AND scope='agent:wren' AND principal_id=?",f.actor.id);
      await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
    } finally {f.store.close()}
  }
});

test("an alternative and an unrelated use of an item cannot answer for each other",async()=>{
  for (const [query,decision,use] of [
    ["Was the blue scarf ever a serious option? What did we choose instead?",
      "We picked the red dress over the blue scarf.","My friend gave me the blue scarf."],
    ["Was lemon pie an option for me? What was the timing?",
      "I decided against lemon pie and ordered a cookie.","I asked for a slice of lemon pie for my friend."],
  ]) {
    const f=companionFixture();
    try {
      const read=async()=>(await f.state(query,at(6),owner)).recollections?.map(r=>r.source.event_id)??[];
      for(const [i,message] of [decision,use].entries()) {
        const {decision:claim,e}=f.seed("item-"+i,at(i+1),message,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(claim,e),message).toBeTrue();
        expect(await read(),query).toEqual(["item-0"]);
      }
      f.remove("item-0");
      expect(await read(),query).toEqual([]);
    } finally {f.store.close()}
  }
});

test("an account of the visit does not fill in a missing plan or change of plans",async()=>{
  const query="Was Cedar Park ever a serious plan? What was the timing before we changed our minds, and what did we want instead?";
  for (const order of [["plan","change"],["change","plan"]]) {
    const f=companionFixture();
    try {
      const claim={kind:"assertion",subject:"Alex",predicate:"moving_plan"} as const;
      const planned=f.seed("plan",at(1),first,{...claim,object:"hopes to move to Cedar Park in April"});
      const viewing=f.seed("viewing",at(2),visit);
      expect(companionEpisodeAllowed(viewing.decision,viewing.e)).toBeTrue();
      const changed=f.seed("change",at(3),reversal,{...claim,object:"ruled out Cedar Park and chose High Street",
        change:{type:"state_change",target_ids:[planned.id]}});
      const remaining=new Map([["plan",planned.id],["change",changed.id]]);
      const read=async()=>{
        const p=await f.recall(query,at(7),{...owner,valid_at:undefined});
        expect(p.memories.map(m=>m.id).sort()).toEqual([...remaining.values()].sort());
        expect(p.companion?.recollections).toBeUndefined();
        expect(p.agent_context).not.toContain(visit);
        expect(p.agent_context?.includes("April")).toBe(remaining.has("plan"));
        expect(p.agent_context?.includes("High Street")).toBe(remaining.has("change"));
        if (remaining.size===2) expect(p.agent_context).toContain("HISTORICAL");
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      };
      await read();
      for (const key of order) {
        f.remove(key);
        remaining.delete(key);
        await read();
      }
    } finally {f.store.close()}
  }
});
