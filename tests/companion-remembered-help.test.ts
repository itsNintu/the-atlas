import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {memoryTokens} from "../src/memory.ts";

type Fixture=ReturnType<typeof companionFixture>;
const owner={unverified_speaker:false,companion_details:true,valid_at:undefined};
function tell(f:Fixture,id:string,text:string,day=3) {
  const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
}
async function check(f:Fixture,query:string,id?:string) {
  for (const reader of [undefined,{enabled:()=>true,score:async(req:ReadRequest)=>req.texts.map(()=>20)}]) {
    f.memory.reader=reader;
    const p=await f.recall(query,at(10),owner);
    expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],query).toEqual(id?[id]:[]);
    expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
  }
}

test("a recollection followed by a pronoun keeps the helper separate from a bystander or beneficiary",async()=>{
  const query="I remember feeling looked after when Darcy arrived. What did she do for me that day?";
  const f=companionFixture();
  try {
    for (const [i,s] of [
      "I felt looked after when Yara arrived and made me an omelet.",
      "Darcy stayed home. Yara arrived early and fed my cat for me. I felt looked after.",
      "Darcy arrived. Yara folded my clean laundry and made me a cup of tea. I felt looked after.",
      "Darcy arrived and I washed her coat for her. I felt looked after by my mother.",
      "Darcy arrived after Yara. She folded my laundry for me. I felt looked after.",
      "Darcy arrived but didn't help. I stayed home with the cat.",
      "Darcy arrived with my sister. She brought me a spare key.",
      "Darcy arrived. She watched me mend a blanket.",
      "Darcy arrived and told me she had looked after my cat.",
    ].entries()) tell(f,"other"+i,s);
    await check(f,query);
    tell(f,"helper", "Darcy arrived just before midnight and made me hot chocolate.",5);
    await check(f,query,"helper");
    for (const extra of [
      {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
      {valid_at:at(4)},{withhold_history:true},{token_budget:0},{companion_details:false},
    ]) {
      const p=await f.recall(query,at(12),{...owner,...extra});
      expect(p.agent_context).not.toContain("chocolate");
      expect(p.companion?.recollections).toBeUndefined();
    }
    tell(f,"later","Darcy arrived early. She washed the towels for me.",7);
    await check(f,query); // two undated accounts fit equally well
    f.remove("helper");
    await check(f,query,"later");
    f.remove("later");
    await check(f,query);
  } finally { f.store.close(); }
});

test("a group can recall help without reversing the person who received it",async()=>{
  const f=companionFixture();
  try {
    const query="We recall the late shift when Malik returned. How did he support us that evening?";
    tell(f,"one","Malik returned from town and brought me a tin of soup after the late shift.");
    tell(f,"inverse","Malik returned before midnight and we packed his bags for him.");
    await check(f,query);
    tell(f,"group","Malik returned and drove us to the night bus after our shift.");
    await check(f,query,"group");
    f.remove("group");
    await check(f,query);
  } finally { f.store.close(); }
});
