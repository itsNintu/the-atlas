import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

test("a short account of a setback can accompany the previous speaker’s own disclosure",async()=>{
  const f=companionFixture();
  try {
    const choose=async(previous:string)=>{
      const p=await f.recall("The second, please.",at(2),{unverified_speaker:false,companion_details:true,
        recent_context:[{role:"user",content:previous},{role:"assistant",content:"Would you like company or suggestions?"}]});
      if (p.companion?.response.support_choice) {
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.retrieval.context_messages_used).toBe(2);
        expect(p.memories).toEqual([]);
        expect(p.agent_context).not.toContain(previous);
      }
      return p.companion?.response.support_choice;
    };
    for(const detail of ["The mugs arrived with the handles broken.","My ticket went missing.",
        "Our delivery came late.","The meeting starts in an hour and the folders are missing."]) {
      expect(await choose("I feel overwhelmed. "+detail),detail).toBe("suggestions");
      expect(await choose(detail),detail).toBeUndefined();
    }
    for(const detail of ["The mug is not broken.","My ticket was never lost.","My character is broken.",
        "The kettle was almost broken.","My statement was wrong.","The message said the ticket was missing.",
        "The previous sentence was wrong.","The line is missing.","The recipient asked whether the file was lost.",
        "The mugs arrived with the handles not broken.","The second one is broken.","My screen is shared."])
      expect(await choose("I feel overwhelmed. "+detail),detail).toBeUndefined();
  } finally {f.store.close();}
});
