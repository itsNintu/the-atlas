import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

test("only a separate, explicit story request can accompany a question about affection",async()=>{
  const f=companionFixture();
  try {
    const ask=(query:string,options={})=>f.recall(query,at(3),{unverified_speaker:false,companion_details:true,...options});
    const passage="I kept my first festival ticket in a wooden box with a sprig of clover.";
    f.seed("ticket",at(1),passage,{predicate:"personal_moment"});
    const bond="Wren, do you love me?", story="What do you remember about my first festival ticket?";
    expect((await ask(bond)).companion?.recollections).toBeUndefined();
    for(const question of [bond+" "+story,story+" "+bond]){
      const answer=await ask(question);
      expect(answer.companion?.response.concern).toBe("affection");
      expect(answer.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["ticket"]);
      expect(answer.agent_context).toContain(passage);
      for(const options of [{companion_details:false},{reply_style:"listen"},{reply_style:"task"},
        {withhold_history:true},{conversation_scope:"thread",thread_id:"other"},{token_budget:10}]) {
        const quiet=await ask(question,options);
        expect(quiet.companion?.recollections).toBeUndefined();
        expect(quiet.agent_context).not.toContain("clover");
      }
    }
    for(const q of [bond+" Where is the festival ticket office?",bond+" Can you print a festival ticket?",
      "I'm sharing my screen. "+bond+" "+story,"Could you translate this? “"+story+"”"])
      expect((await ask(q)).agent_context,q).not.toContain("clover");
    f.remove("ticket");
    expect((await ask(bond+" "+story)).companion?.recollections).toBeUndefined();
  }finally{f.store.close();}
});
