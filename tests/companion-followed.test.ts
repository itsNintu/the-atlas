import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {companionFixture} from "./companion-fixture.ts";

test("an immediate report of pursuit takes priority over a goodbye or a personal question",async()=>{
  const f=companionFixture();
  try {
    for (const report of ["I'm being followed right now.", "Someone is following me home."]) {
      for (const query of [report+" Do you fear death?", "Goodbye. "+report]) {
        const reply=await f.recall(query);
        expect(reply.companion?.response.posture,query).toBe("safety");
        expect(reply.retrieval.history_withheld).toBe(true);
        expect(reply.companion?.finitude.fear_of_ending).toBe(0);
      }
      expect(responseTurn(report+" I can't call.").caution).toBe("quiet_contact");
    }
    for (const query of ["Someone is following me on social media.", "I'm being followed by my fans.",
      "I was being followed last year.", "Am I being followed right now?",
      "She said “I’m being followed right now.”", "I'm being followed right now. Translate this sentence.",
      "If someone is following me home, who could I contact?", "In my script. Someone is following me home."])
      expect(responseTurn(query).intent,query).not.toBe("distress");
  } finally { f.store.close(); }
});
