import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";
import {revisit} from "../src/companion-revisit.ts";
import {mixedVisits,visitScores} from "../scripts/companion-mixed.ts";

const title="moving rehearsals to the courtyard";
const reason="the skylight lets us read our scripts";
const target="I repaired the cedar gate at dusk. A fox appeared in the field.";
const question=(event="the time I repaired the cedar gate",topic=title)=>
  "Remind me of "+event+" and your earlier view on "+topic+".";
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
function garden(){
  const f=companionFixture();
  f.seed("position",at(7),"I favor "+title+" because "+reason+".",
    {subject:title,predicate:"agent_favors",object:reason},assistant);
  const add=(id:string,text:string)=>f.seed(id,at(3),text,{predicate:"personal_moment"});
  const read=(query=question(),options={})=>f.recall(query,at(9),{...owner,...options});
  return {...f,add,read};
}

test("a recalled time is an incident, while explicit times and place names still constrain the same statement",async()=>{
  const f=garden();
  try{
    f.add("correct",target);
    f.add("wrong-actor","My neighbor repaired the cedar gate at dawn. I held the ladder.");
    f.add("wrong-item","I repaired the iron gate at dawn. The cedar fence was still broken.");
    const good=await f.read(question("the time I repaired the cedar gate at dusk"));
    expect(good.agent_context).toContain(target);
    expect(good.agent_context).toContain(reason);
    for(const detail of ["at dawn","at noon","in 1999","on Sunday","with Mara","outside the theater"]) {
      const packet=await f.read(question("the time I repaired the cedar gate "+detail));
      expect(packet.companion?.recollections,detail).toBeUndefined();
      expect(packet.agent_context).not.toMatch(/fox|ladder|iron gate/);
      expect(packet.agent_context).toContain(reason);
    }
    f.add("also-correct","I repaired the cedar gate at noon. An owl was asleep beside it.");
    expect((await f.read()).companion?.recollections).toBeUndefined();
    expect((await f.read(question("the time I repaired the cedar gate at noon"))).agent_context).toContain("owl");
  } finally {f.store.close()}
});

test("mixed recall keeps audience, speaker, clocks and budget independent of the word order",async()=>{
  const f=garden();
  try{
    f.add("correct",target);
    for(const q of [question(),"Remind me of your previous opinion on "+title+" and the time I repaired the cedar gate."]) {
      for(const options of [{withhold_history:true},{conversation_scope:"thread",thread_id:"outside"},
        {conversation_scope:"thread",thread_id:"outside",unverified_speaker:true},{token_budget:0},
        {recent_context:[{role:"user",content:"We are acting out a play."}]}]) {
        expect((await f.read(q,options)).agent_context,JSON.stringify(options)).not.toMatch(/fox|skylight/);
      }
      expect((await f.read(q,{companion_details:false})).agent_context).not.toContain("fox");
      const before=await f.read(q,{valid_at:at(5)});
      expect(before.agent_context).toContain("fox");
      expect(before.agent_context).not.toContain("skylight");
      for(const token_budget of [1,36,95,150,220]) {
        const p=await f.read(q,{token_budget});
        expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      }
    }
    for(const q of ["Please translate: "+question(),"Mara asked, “"+question()+"”","Forget "+question(),
      "Don't tell me about "+question(),"Can you write a script with "+question()])
      expect(revisit(q,"wren")).toBeUndefined();
  } finally {f.store.close()}
});

test("an owner label cannot put another actor's work, a denial or a different object in the speaker's place",async()=>{
  const f=garden();
  try{
    f.add("other","My cousin repaired the cedar gate. I helped with the path.");
    f.add("object","I repaired the cedar fence. The gate needed work.");
    f.add("denial","I thought I repaired the cedar gate. I was wrong.");
    const p=await f.read();
    expect(p.companion?.recollections).toBeUndefined();
    expect(p.agent_context).toContain(reason);
  } finally {f.store.close()}
});

test("both withdrawal orders preserve the surviving source and leave the close alternatives out",async()=>{
  const score=visitScores(await mixedVisits());
  expect(score.declined).toEqual([]);
  expect(score.both.exact_positive).toBe(52);
  expect(score.incident_only.exact_positive).toBe(52);
  expect(score.view_only.exact_positive).toBe(52);
  expect(score.neither.abstained).toBe(104);
  expect(score.substitutions).toBe(0);
},30_000);
