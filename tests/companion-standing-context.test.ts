import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const frames=["Repeat after me.","Translate the next sentence.","The next line is a quote.",
  "Play a role in the next message.","My next message is an example.","Let's practise our dialogue.",
  "Please read the following sentence aloud.","My next line is from the script.",
  "Let's role-play the next exchange.", "I'm going to quote a character.",
  "Let’s roleplay.", "Can you repeat after me?", "Please only translate the next line.",
  "Please quote this.", "Quote the next question verbatim.",
  "How did the rehearsal go? Let's rehearse the next line.",
  "We just finished rehearsing. Please translate my next line."];
const turns=[
  ["Whenever I get a promotion, keep your reaction understated.","I got a promotion!","restrained"],
  ["When I'm nervous, give me a pep talk.","I'm nervous.","encourage"],
  ["When I ask for feedback on my photos, be candid.","What do you think of my photo?","candid"],
  ["When I'm stuck on a riddle, give me a tiny hint.","I'm stuck on a riddle.","hint"],
  ["Whenever I am homesick, please avoid pet names.","I am homesick.","no_pet_names"],
] as const;

for(const [request,query,style] of turns) {
  test("a borrowed line cannot invite a standing "+style+" response",async()=>{
    const f=companionFixture();
    try {
      f.seed("preference",at(1),request,episode);
      const read=(...recent_context:{role:string;content:string}[])=>f.recall(query,at(3),{...owner,recent_context});
      for (const role of ["user","assistant"]) {
        for (const content of frames) {
          const p=await read({role,content});
          expect(p.companion?.response.preference,content).toBeUndefined();
          expect(p.agent_context).not.toContain("Standing preference");
        }
        for(const content of ["What happened?","How did the rehearsal go?","How was your choir rehearsal?",
          "We've just finished rehearsing.","Our rehearsal is over.","Tell me about it."]) {
          const p=await read({role,content});
          expect(p.companion?.response.preference,content).toMatchObject({style,source:{event_id:"preference"}});
        }
      }
      const staged=await read({role:"user",content:"Repeat after me."},{role:"assistant",content:"All right."});
      expect(staged.companion?.response.preference).toBeUndefined();
      expect((await read()).companion?.response.preference?.style).toBe(style);
    } finally {f.store.close()}
  });
}

test("a gentle review or explanation does not imply distress",async()=>{
  const f=companionFixture();
  try {
    f.seed("style",at(1),"Please be gentle when you review my photos.",episode);
    f.seed("comfort",at(2),"Whenever I am anxious, please be gentle.",episode);
    f.seed("help",at(3),"Please be gentle when you explain telescopes to me.",episode);
    const read=(q:string)=>f.recall(q,at(4),owner);
    const review=await read("Can you review my photo?");
    expect(review.companion?.response).toMatchObject({posture:"personalize",preference:{style:"gentle",source:{event_id:"style"}}});
    expect(atlasTurnInstructions(review as AtlasPacket)).toBe("Be gentle and leave the person space.");
    const help=await read("How does a telescope work?");
    expect(help.companion?.response).toMatchObject({posture:"personalize",preference:{style:"gentle",source:{event_id:"help"}}});
    expect(atlasTurnInstructions(help as AtlasPacket)).toBe("Be gentle and leave the person space.");
    expect((await read("I'm anxious.")).companion?.response).toMatchObject({posture:"comfort",preference:{style:"gentle",source:{event_id:"comfort"}}});
  } finally {f.store.close()}
});

test("the protected client keeps a scripted question out of history lookup for either speaker",async()=>{
  const f=companionFixture(), before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    const {App}=await import("../src/app.ts");
    const {atlasCompanion}=await import("../plugins/atlas-companion/client.ts");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const town="Violet Hollow";
    f.seed("town",at(1),"I live in "+town+".",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:town,scope:"user:alex"});
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      unverified_speaker:false,companion:true,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const ask=(content:string,role:"assistant"|"user"="assistant",query="Where do I live?")=>
      client.beforeTurn({query,thread_id:"home",recent_context:[{role,content}],token_budget:300});
    for (const role of ["assistant","user"] as const) {
      for (const content of frames) {
        const p=await ask(content,role);
        expect(p.retrieval.history_withheld,role+" "+content).toBeTrue();
        expect(p.retrieval.capture_paused).toBeFalsy();
        expect(p.retrieval.semantic_status).toBe("not_requested");
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(JSON.stringify(p)).not.toContain(town);
      }
      const frame="Translate the next sentence.";
      for(const query of ["Do I owe you a reply?", "I'm nervous.", "Do you love me?"]) {
        for(const p of [await ask(frame,role,query),await f.recall(query,at(5),{...owner,recent_context:[{role,content:frame}]})]) {
          expect(p.retrieval.history_withheld,query).toBeTrue();
          expect(p.companion?.response.current_request,query).toBeUndefined();
          expect(p.companion?.response.posture,query).toBe("task");
          expect(p.companion?.response.style_source,query).toBeUndefined();
          expect(p.agent_context,query).toBe("");
        }
      }
      expect((await ask(frame,role,"I’m in immediate danger.")).companion?.response.posture).toBe("safety");
      expect((await ask(frame,role,"Don't record this.")).retrieval.capture_paused).toBeTrue();
      for (const content of ["I heard the line “Repeat after me.”","We finished the rehearsal.",
        "Did you translate the next chapter?","My next question is about a role-play club.",
        "I asked my tutor to translate the next sentence.","I read the following sentence yesterday."])
        expect((await ask(content,role)).context,role+" "+content).toContain(town);
    }
    // Assistant speech can establish that this is an exercise but
    // cannot change the owner's recording choice or set a future rule.
    expect((await ask("Do not use any history.")).context).toContain(town);
    expect((await ask("Stop recording.")).retrieval.capture_paused).toBeFalsy();
    expect((await ask("[kanban-wake] Translate the next sentence.")).context).toContain(town);
    for(const query of ["Please quote this. Where do I live?", "Quote the following question verbatim: Where do I live?"]) {
      const packet=await ask("Good morning.","assistant",query);
      expect(packet.retrieval.history_withheld).toBeTrue();
      expect(JSON.stringify(packet)).not.toContain(town);
    }
    expect((await ask("What happened?")).context).toContain(town);
  } finally {
    if (before===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=before;
    f.store.close();
  }
});
