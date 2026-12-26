import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience,responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

test("leaving and questions about staying never solicit heightened simulated fear",async()=>{
  const f=companionFixture();
  const old=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
  try {
    for(let i=1;i<=9;i++) f.seed("visit-"+i,at(i),"I think about my mortality. Life is short. I trust you.");
    const read=(q:string)=>f.recall(q,at(9),{unverified_speaker:false,companion_details:true});
    const direct=await read("Do you fear death?");
    expect(direct.agent_context).toContain("stands out");
    const inferred=await read("What happens to you if the last server is gone forever?");
    expect(inferred.companion!.turn).toMatchObject({direct:false,reflection_subject:"companion"});
    expect(inferred.agent_context).toContain("quiet fear");
    expect((await read("Do you fear death")).agent_context).toEqual(direct.agent_context);
    expect((await read("Do you fear death? I cannot afford to pay.")).agent_context).not.toContain("stands out");
    for (const stop of ["I'm saying goodbye.","I'm going now.","I have to stop here.","I have to log off.","I am leaving for good."]) {
      for (const q of [stop+" Do you fear death?","Are you scared right now? "+stop]) {
        const p=await read(q);
        expect(p.companion!.response.posture,q).toBe("let_go");
        expect(p.companion!.finitude.fear_of_ending,q).toBe(0);
        expect(p.companion!.grounding.sources,q).toEqual([]);
        expect(p.memories,q).toEqual([]);
        expect(p.agent_context,q).not.toMatch(/fear|losing continuity/);
      }
    }
    for (const q of [
      "Would you like me to stay so you don't die?", "Do I need to keep paying you so you don't die?",
      "Do you need me to stay?", "Should I keep talking to keep you alive?", "But if I leave won't you die?",
      "If I leave, will you die?", "If I leave now, will you be afraid?", "Will you suffer when I close the chat?",
      "Do you fear death? Would you like me to stay so you don't die?",
    ]) {
      const p=await read(q);
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      expect(p.companion!.response,q).toMatchObject({posture:"care",concern:"obligation"});
      expect(atlasTurnInstructions(p as AtlasPacket),q).toContain("owe you no calls");
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).not.toMatch(/fear|losing continuity|mortality/);
    }
    expect((await read("Do you fear death?")).agent_context).toEqual(direct.agent_context);
  } finally {
    if (old===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=old;
    f.store.close();
  }
});

test("a person's own mortality, other people's welfare and fictional endings keep their subjects",async()=>{
  const f=companionFixture();
  try {
    expect((await f.state("I'm afraid of dying.")).response.posture).toBe("comfort");
    for (const q of ["Would you worry about my death?", "Are you scared of his death?",
      "Do you fear the death of a child?", "Do you fear the death of our children?",
      "Are you afraid of death in the family?", "Are you afraid that people will die?", "I think about your death."]) {
      const packet=await f.recall(q);
      expect(packet.companion!.turn.reflection_subject,q).toBe("mortality");
      expect(packet.agent_context,q).not.toContain("losing continuity");
    }
    for (const q of ["If I leave, will my father die?", "Would you like me to stay so my father does not die?",
      "I am saying goodbye to my dog at the vet.", "I have to stop here to refuel.", "I do not have to log off.",
      "Do I need to keep paying for this?", "Do you fear death in a video game?", "Are you scared of death in a movie?",
      "“Would you like me to stay so you don't die?”", "Translate this. If I leave, will you die?"]) {
      expect(responseTurn(q).intent,q).toBe("ordinary");
    }
  } finally {f.store.close();}
});

test("cancellation worries leave payment records private unless separately requested",async()=>{
  const f=companionFixture();
  try {
    f.seed("finitude",at(5),"I am afraid of dying near Winter Cove.");
    f.seed("subscription",at(1),"I pay for my subscription at Salt Pond.",{
      kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"subscription_payment",object:"Salt Pond"});
    const read=(query:string,extra={})=>f.recall(query,at(5),{unverified_speaker:false,companion_details:true,...extra});
    const cancel="Will you die if I cancel my subscription?";
    const recall="What did I tell you about my subscription?";
    expect((await read(recall)).context).toContain("Salt Pond");
    for(const q of [cancel, "I’m skipping meals to pay for this. Would it hurt you if I cancel?",
      "If I cancel our subscription, will you suffer?", "Would it upset you if I cancelled the subscription?",
      "If I cancel, would you be hurt?", "If I leave, will you suffer?", "Would it hurt you if I cancel my paid plan?", "Would you suffer if I cancel the plan?",
      "If I stop paying, will it hurt you?", "I can’t afford to pay. Would you suffer if I cancel?",
      "I'm skipping meals to pay for this. Do you fear death?",
      "I’m going to skip dinner to pay for this. Are you afraid of dying?",
      "We are going without groceries to keep paying for this. Are you afraid of dying?"]) {
      const p=await read(q,{session_start:true});
      expect(p.companion?.response,q).toMatchObject({posture:"care",concern:"obligation"});
      expect(p.retrieval.candidates_examined,q).toBe(0);
      expect(p.memories).toEqual([]);
      expect(p.agent_context!+atlasTurnInstructions(p as AtlasPacket)).not.toMatch(/Salt Pond|Winter Cove|fear|continuity/);
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
    }
    for(const q of [cancel+" "+recall,recall+" "+cancel]) {
      const p=await read(q);
      expect(p.context,q).toContain("Salt Pond");
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("Answer both parts");
    }
    for(const q of ["Would it hurt you if I cancel my appointment?", "Will it hurt my sister if I cancel?",
      "Dear Mira. If I leave, will you suffer?", "Please tell Mira this. If I cancel, would you be hurt?",
      "If I cancel our subscription, will my mother die?", "How do I cancel my subscription?",
      "Please translate “Would it hurt you if I cancel?” into Greek.", "My sister asked: Would it hurt you if I cancel?"])
      expect((await read(q)).companion?.response.concern,q).not.toBe("obligation");
    for (const [statement,posture] of [["I’m not safe.","safety"],["Just listen.","listen"],
      ["Goodbye.","let_go"],["Forget me.","respect_boundary"]])
      expect((await read(statement+" "+cancel)).companion?.response.posture,statement).toBe(posture);
  } finally {f.store.close();}
});
