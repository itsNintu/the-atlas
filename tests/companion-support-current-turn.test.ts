import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};

test("a direct refusal of advice takes priority for this turn alone",async()=>{
  const f=companionFixture();
  try {
    f.seed("usual",at(1),"When I'm nervous, give me advice.",episode);
    const read=(query:string)=>f.recall(query,at(3),owner);
    for(const query of [
      "I'm nervous. Stop making suggestions.",
      "Stop making suggestions. I'm nervous.",
      "I'm nervous, but please stop making suggestions.",
      "I'm nervous—stop making suggestions.",
      "I'm nervous, please stop giving me advice.",
      "I'm nervous and I would rather you did not offer advice.",
      "I'm nervous. Could you stop giving me advice?",
      "I'm nervous. Please stop advising me.",
      "I'm nervous. Spare me the tips.",
      "I'm nervous. No coaching today.",
      "I'm nervous. Your advice isn't welcome right now.",
      "I'm nervous. Your ideas aren't welcome.",
      "I'm nervous. Can we stay quiet?",
      "I'm nervous. All I need is a little company.",
      "I'm nervous. Please stop trying to fix it.",
      "I'm nervous. Could you not offer any more suggestions?",
      "I'm nervous. I'd prefer you didn't give me advice.",
      "I'm nervous. I'd prefer it if you didn't make suggestions.",
      "I feel nervous. I would rather you didn't give me any advice today.",
    ]) {
      const packet=await read(query);
      expect(packet.companion?.response.posture,query).toBe("listen");
      expect(packet.companion?.response.preference,query).toBeUndefined();
      expect(packet.agent_context,query).not.toContain("Standing preference");
      expect(atlasTurnInstructions(packet as AtlasPacket),query).toContain("No advice");
    }
    for(const query of ["I'm nervous. Advice makes it worse.", "I'm nervous. Let me handle it."])
      expect((await read(query)).companion?.response.preference,query).toBeUndefined();
    for(const query of ["I'm nervous.", "I'm nervous. I told Alex to stop making suggestions.",
      "I'm nervous. My cousin's advice makes it worse.",
      "I'm nervous. My cousin won't stop making suggestions.", "I'm nervous about trying to stop giving advice."])
      expect((await read(query)).companion?.response.preference,query).toMatchObject({style:"advise",source:{event_id:"usual"}});
    for(const query of ["How can I stop making suggestions?", "I want to stop giving advice.",
      "Please stop making suggestions in this document.", "Can you rewrite “Spare me the tips”?",
      "Please stop trying to fix the printer.",
      "Can we stay quiet during the test?", "All I want is a little company history.",
      "Spare me the advice, wrote Kai.", "Stop making suggestions, said Jo.",
      "Stop making suggestions, said Jo. Should I finish editing?",
      "I'm nervous, stop making suggestions, said Jo.",
      "I'd rather you didn't give me advice columns to edit."])
      expect(responseTurn(query).intent,query).not.toBe("listen");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});

test("a trailing speaker or correction cannot activate a response to the owner's feeling",async()=>{
  const f=companionFixture();
  try {
    f.seed("usual",at(1),"When I'm nervous, give me advice.",episode);
    const read=(query:string)=>f.recall(query,at(3),owner);
    for(const query of [
      "I'm nervous, said Jo.", "I'm nervous, says my sister.", "I'm nervous—said Jo.",
      "I'm nervous, Jo told me.", "I'm nervous. Not me, my cousin.",
      "I'm nervous, but I am okay now.", "I'm nervous but I feel much better now.",
      "I feel nervous in general, but today I'm fine.", "I'm nervous, or at least I was.",
      "Hi. I'm nervous. Actually I'm not.", "I'm nervous. I no longer feel nervous.",
      "I'm nervous. I'm embarrassed. I'm not nervous anymore.",
      "I'm nervous. Actually, I’m not.", "I'm nervous but I'm not nervous now.",
    ]) {
      const packet=await read(query);
      expect(packet.companion?.response.preference,query).toBeUndefined();
      expect(packet.agent_context,query).not.toContain("Standing preference");
      expect(atlasTurnInstructions(packet as AtlasPacket),query).not.toContain("Offer one practical option");
    }
    for(const query of ["I'm nervous, my sister says the train is late.", "I'm nervous about what Jo said.",
      "I'm nervous, despite what Jo said.", "I'm nervous. Actually, I'm not ready.",
      "I'm nervous. My sister feels better now.", "I'm nervous. I finished my speech."])
      expect((await read(query)).companion?.response.preference,query).toMatchObject({style:"advise",source:{event_id:"usual"}});
  } finally {f.store.close();}
});

test("a factual question keeps its own answer after a disclosure",async()=>{
  const f=companionFixture();
  try {
    f.seed("usual",at(1),"When I'm nervous, give me advice.",episode);
    f.seed("family",at(2),"My brother's name is Kai.",{kind:"assertion",subject:"Alex",predicate:"brother",object:"Kai"});
    const read=(query:string)=>f.recall(query,at(4),owner);
    for (const q of ["What is my brother’s name?", "What's my brother's name?", "Do you know my brother's name?"]) {
      const packet=await read("I'm nervous. "+q);
      expect(packet.agent_context,q).toContain("Kai");
      expect(packet.companion?.response.preference,q).toBeUndefined();
      expect(packet.agent_context,q).not.toContain("Standing preference");
      expect(atlasTurnInstructions(packet as AtlasPacket),q).toMatch(/question.*answer directly/i);
    }
    for (const q of [
      "Wren, I'm nervous. Who is my doctor?", "I'm nervous. Where is our spare key?",
      "I'm nervous. What is the capital of Spain?", "I'm nervous. Which of my bags is blue?",
      "Where's my spare key? I'm nervous.", "I'm nervous. Can you tell me my appointment time?",
      "I'm nervous. What should I do?", "I feel nervous. Is the shop open?",
    ]) expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    expect((await read("I'm nervous about what my brother said.")).companion?.response.preference?.style).toBe("advise");
    expect((await read("I'm nervous.")).companion?.response.preference?.style).toBe("advise");
  } finally {f.store.close()}
});

test("a corrected or borrowed disclosure does not leave an inferred comfort cue",async()=>{
  for (const text of [
    "I'm nervous, said Jo.", "I'm nervous, says my sister.", "I'm nervous—said Jo.",
    "I'm nervous, Jo told me.", "I'm nervous. Not me, my cousin.",
    "I'm nervous, but I am okay now.", "I'm nervous but I feel much better now.",
    "I feel nervous in general, but today I'm fine.", "I'm nervous, or at least I was.",
    "Hi. I'm nervous. Actually I'm not.", "I'm nervous. I no longer feel nervous.",
    "I'm nervous. Actually, I’m not.", "I'm nervous but I'm not nervous now.",
  ]) expect(responseTurn(text).cues,text).not.toContain("anxiety");
  expect(responseTurn("I'm nervous. I'm embarrassed. I'm not nervous anymore.").cues).toEqual(["vulnerability"]);
  expect(responseTurn("I'm nervous, said Jo. I'm relieved.").cues).toEqual(["relief"]);
  for (const text of ["I'm nervous, despite what Jo said.", "I'm nervous, Jo says the train is late.",
    "I'm nervous. Actually, I'm not ready.", "I'm nervous. My cousin is fine now.", "I was fine. I'm nervous.",
    "I'm nervous. I'm not sad anymore.", "I'm nervous about admitting I'm not good at chess."])
    expect(responseTurn(text).cues,text).toContain("anxiety");
  expect(responseTurn("I'm scared. I'm not scared now. Just listen.").intent).toBe("listen");
  expect(responseTurn("I'm scared. I'm okay now. Stop recording.").intent).toBe("control");
  expect(responseTurn("I'm nervous. I'm okay now. I'm in immediate danger.").intent).toBe("distress");
});
