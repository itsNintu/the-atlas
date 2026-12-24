import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const feeling="I feel overwhelmed.";
const step="Today could you give me one thing to do first?";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("an explicit current request takes priority without changing the next turn",async()=>{
  for(const [old,style,posture,requests] of [
    ["just listen","listen","advise",[
      feeling+" The ovens are full and the line is out the door. I know what I usually ask for. "+step,
      feeling+" For today, please suggest one thing I can do now.",
      "I feel overwhelmed, but this time could you give me practical advice?",
    ]],
    ["give me advice","advise","listen",[
      feeling+" This time I need you to hear me out.",
      feeling+" Could you listen instead of trying to solve it?",
    ]],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("normal",at(1),"When I feel overwhelmed, please "+old+".",{predicate:"support_preference"});
      for(const q of requests) {
        const p=await f.recall(q,at(3),owner);
        expect(p.companion?.response.posture,q).toBe(posture);
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.agent_context).not.toContain("Standing preference");
        expect(guide(p).includes("No advice")).toBe(posture==="listen");
        expect((await f.state(feeling,at(3),owner)).response.preference?.style).toBe(style);
      }
      for(const task of ["Give me one thing to do first in the migration plan.",
          "Can you add 'just listen' to the invitation?",step+" That’s the line I need you to edit."])
        expect((await f.state(feeling+" "+task,at(3),owner)).response.preference).toBeUndefined();
      expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
    } finally {f.store.close();}
  }
});

test("quoted or withdrawn requests cannot choose a next step",()=>{
  for(const q of ["The cashier asked, “"+step+"”","Please translate “"+step+"”","Don't give me one thing to do first.",
      "I almost asked you to give me one thing to do first.",step+" Actually, never mind.",step+" That was her question."])
    expect(responseTurn(feeling+" "+q).intent,q).not.toBe("advice");
  expect(responseTurn("What should I do first?").intent).toBe("advice");
  expect(responseTurn("I’m in immediate danger. "+step).intent).toBe("distress");
  expect(responseTurn("Don't record this. "+step).intent).toBe("control");
});
