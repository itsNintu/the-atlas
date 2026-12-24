import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";

const owner={unverified_speaker:false,companion_details:true};
const question="How did I ask you to respond when I feel overwhelmed?";

test("a report describes the explicit request and never turns it into a present wish",async()=>{
  for(const [action,description] of [
    ["just listen","You asked me to just listen."],
    ["give me advice","You asked me for advice."],
    ["offer practical advice","You asked me for practical advice."],
    ["suggest one next step","You asked me to suggest one next step."],
  ]) {
    const f=companionFixture();
    try {
      f.seed("request",at(1),"When I feel overwhelmed, please "+action+".",{predicate:"support_preference"});
      const ask=(q=question,extra={})=>f.recall(q,at(3),{...owner,...extra});
      const p=await ask();
      expect(p.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"request",role:"user"}}]);
      expect(p.companion?.response.posture).toBe("recollect");
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.agent_context).toContain(description);
      expect(p.agent_context).not.toContain("overwhelmed");
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      expect((await ask(question.replace("ask","want"))).agent_context).toBe(p.agent_context);
      for(const q of [question.replace("overwhelmed","panicky"),question.replace("respond","respond before offering advice")])
        expect((await ask(q)).companion?.recollections).toBeUndefined();
      for(const changes of [{token_budget:p.tokens_used-1},{companion_details:false},{withhold_history:true},
          {unverified_speaker:true,conversation_scope:"thread"},{recent_context:[{role:"user",content:"My screen is shared."}]}])
        expect((await ask(question,changes)).companion?.recollections).toBeUndefined();
      f.remove("request");
      expect((await ask()).companion?.recollections).toBeUndefined();
    } finally {f.store.close();}
  }
});
