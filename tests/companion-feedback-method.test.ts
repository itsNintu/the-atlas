import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("a question about giving advice cannot summon a story about someone else's advice",async()=>{
  const f=companionFixture();
  try {
    const text="I was relieved to get advice from my violin teacher. She suggested practicing scales in the stairwell.";
    const row=f.seed("lesson",at(23),text);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
    const ask=(query:string)=>f.recall(query,at(339),{unverified_speaker:false,companion_details:true,token_budget:300});
    for (const query of ["How have you changed your approach to offering me advice?",
        "Would you ask before giving me advice?", "My mother will take over. Would you listen before giving me advice?"]) {
      const packet=await ask(query);
      expect(packet.companion?.recollections,query).toBeUndefined();
      expect(packet.agent_context,query).not.toContain("stairwell");
    }
    const past=await ask("What advice did I get from my violin teacher?");
    expect(past.companion?.recollections?.[0].source.event_id).toBe("lesson");
    expect(past.agent_context).toContain("stairwell");
  } finally { f.store.close(); }
});
