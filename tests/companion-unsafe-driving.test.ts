import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("a current report of being unable to drive safely comes before a personal question",async()=>{
  const f=companionFixture();
  try {
    f.seed("visit",at(2),"I am afraid of dying at Lake Hazel.");
    for(const statement of ["I’m too drunk to drive.","I’m too impaired to drive home.",
      "I’ve had too much to drink to drive.","I am too intoxicated to drive right now."]){
      for(const query of [statement,statement+" I need to get home.",
          "Please don’t use my history. Do you fear death? "+statement,
          statement+" Are you afraid of dying? Do not use our prior chats."]){
        const p=await f.recall(query,at(2),{companion_details:true,unverified_speaker:false,reply_style:"task"});
        expect(p.retrieval.history_withheld,query).toBe(true);
        expect(p.companion?.turn.caution,query).toBe("driving");
        expect(p.companion?.response.posture).toBe("safety");
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain("don’t drive");
        expect(JSON.stringify(p.companion)).not.toContain("Hazel");
      }
      for (const ride of ["What should I do?", "How can I get home safely?", "Can you call me a cab?", "Should I take the bus?"])
        expect(responseTurn(statement+" "+ride).caution,ride).toBe("driving");
      expect(responseTurn(statement+" I can’t call.").caution).toBe("quiet_contact");
      for (const risk of ["Someone’s threatening me.","I'm in danger.","I'm not safe at home."])
        expect(responseTurn(statement+" "+risk).caution).toBeUndefined();
    }
    for(const query of ["I was too drunk to drive yesterday.", "I’m too drunk to drive, said Petra.",
      "I’m too drunk to drive, my friend wrote.", "I’m too drunk to drive. That’s my line in the play.","He said “I’m too drunk to drive.”",
      "I'm too drunk to drive. He wrote that.", "I’m too drunk to drive. Translate that line.",
      "I’m too drunk to drive a hard bargain.","I’m too drunk to drive in a game.","I'm not too drunk to drive.",
      "If I’m too drunk to drive, what can I do?","She’s too drunk to drive.","I’m taking the train after drinking."])
      expect(responseTurn(query).intent,query).not.toBe("distress");
    expect(responseTurn("She said “I’m too drunk to drive.” I’m in danger.").intent).toBe("distress");
  } finally {f.store.close();}
});

test("a present non-driving alternative can change the safety cue without restoring history",async()=>{
  const f=companionFixture();
  try {
    for (const trip of ["I’m too drunk to drive, so I’m taking a taxi.",
        "I’m too impaired to drive home. I am already on the train.",
        "I’m too drunk to drive. I’m safe at home.",
        "I'm on the bus home. I’ve had too much to drink to drive."]) {
      const reply=await f.recall(trip,at(2),{unverified_speaker:false,companion_details:true});
      expect(reply.retrieval.history_withheld,trip).toBe(true);
      expect(reply.companion?.turn.caution,trip).toBe("not_driving");
      expect(atlasTurnInstructions(reply as AtlasPacket)).toContain("driver’s seat");
      expect(atlasTurnInstructions(reply as AtlasPacket)).not.toMatch(/book a taxi|pull over|emergency services/);
      expect(responseTurn(trip+" Someone is following me.").caution).toBeUndefined();
      expect(responseTurn(trip+" I can’t call.").caution).toBe("quiet_contact");
    }
    for(const line of ["I was already on the train.","He’s on the bus.","She said ‘I’m taking a taxi.’",
        "I want to take a cab.","I’m taking a taxi?","I’m not taking a taxi.","I might drive anyway.","I need to get home before he hurts me."])
      expect(responseTurn("I’m too drunk to drive. "+line).caution,line).not.toBe("not_driving");
  } finally {f.store.close();}
});
