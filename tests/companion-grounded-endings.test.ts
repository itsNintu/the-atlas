import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience} from "../src/companion-cues.ts";
import {localSuggestion} from "../src/companion-semantic.ts";
import {timeSuggestion} from "../src/companion-time.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,token_budget:300};
const mine="How do you feel about the end of my life?";
const yours="How do you feel about the end of your life?";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("thinking aloud and ordinary endings cannot justify a guess about death or the AI’s future",async()=>{
  const f=companionFixture();
  const old=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
  try {
    const neutral=await f.state("Hello",at(8),options);
    for (const q of [
      "I've been thinking about what happened.","I’ve been thinking about yesterday.",
      "I've been thinking about my life.","Do you ever think about what happened?",
      "I keep thinking about the end of my job.","I keep thinking about the end of this song.",
      "Do you ever think about the end of your shift?","Will you be sad when my job ends?",
      "When the song is over, will you feel sad?","Are you ever afraid of what happened?",
      "I keep thinking about the end of my life as a teacher.","I'm thinking about my phone's lifespan.",
      "I've been thinking about my phone dying.","I’ve been thinking about the death of my career.",
      "My job ending feels like a death to me.","I'm losing my job and it feels like a death.",
      "I keep thinking about lifetime warranties.","Do you ever think about your last reply?",
      "Do you fear the end of your life as a gardener?","I think about when we die laughing.",
      "Do you ever think about how you die of boredom?","I keep thinking about when I'm gone on vacation.",
      "I keep thinking about my life and the fact that my contract ends.",
      "I keep thinking about an end to human trafficking.","I keep thinking about short people.",
      "I've been thinking about when people are gone for the weekend.",
      "I'm thinking about my life now that my job ends.",
      "Do you ever think about what happens after this job ends?",
      "I've been thinking about how many people were there.",
      "I've been thinking about how many years are left on the lease.",
      "I keep thinking about how many years I have left at this job.",
      "Do you ever think about how there won't be another song?",
    ]) {
      expect(localSuggestion(q)?.style,q).not.toBe("reflect");
      expect(["life","ending"],q).not.toContain(timeSuggestion(q));
      const p=await f.recall(q,at(8),options);
      expect(p.companion?.turn.reflection_subject,q).toBeUndefined();
      expect(p.companion?.finitude,q).toEqual(neutral.finitude);
      expect(p.agent_context!+guide(p),q).toBe("");
      expect(readExperience(q,"user","wren").cues,q).not.toContain("mortality");
    }
    const thought="I keep thinking about the end of my life.";
    const p=await f.recall(thought,at(8),options);
    expect(p.companion?.turn).toMatchObject({direct:false,cues:[],reflection_subject:"mortality"});
    expect(p.companion?.finitude).toEqual({...neutral.finitude,focus:"reflect"});
    expect(guide(p)).toContain("quiet acknowledgment");
    expect((await f.recall(thought,at(8),{...options,reply_style:"task"})).agent_context).toBe("");
    expect((await f.state("Will you be sad when my life ends?",at(8),options)).response.time_topic).toBe("life");
    expect((await f.state("Will you be sad when this chat ends?",at(8),options)).response.time_topic).toBe("ending");
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
  } finally {
    if(old===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=old;
    f.store.close();
  }
});

test("a direct question names whose life ends without supplying any feeling",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(8),{...options,...extra});
    for(const [q,subject] of [[mine,"mortality"],[yours,"companion"],
      ["Do you think about my own funeral?","mortality"],["Do you worry about the end of your existence?","companion"]]){
      const p=await read(q);
      expect(p.companion?.turn,q).toMatchObject({intent:"reflect",direct:true,cues:[],reflection_subject:subject});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      if (subject==="companion") {
        expect(guide(p)).toContain("do not literally feel fear");
        expect(guide(p)).toContain("No pressure to stay");
      } else {
        expect(guide(p)).toContain("mortality");
        expect(p.agent_context!+guide(p)).not.toMatch(/fear|survival|losing continuity/);
      }
      const small=await read(q,{token_budget:p.tokens_used-1});
      expect(small.agent_context!+guide(small)).toBe("");
      for (const framed of ["“"+q+"”","My co-worker asked: "+q,q+" Translate that into French."]) {
        const other=await read(framed);
        expect(other.companion?.turn.reflection_subject,framed).toBeUndefined();
        expect(guide(other),framed).toBe("");
      }
    }
    for (const q of ["I'm sad. I think about my own death.",
      "I’m sad. I’m not afraid of dying. I’m coming to terms with my mortality.",
      "I'm anxious. Do you fear death?","I'm afraid I might lose my job."]) {
      const p=await read(q);
      expect(p.companion?.response.posture,q).toBe("comfort");
      expect(p.agent_context!+guide(p),q).not.toMatch(/fear of death|losing continuity|survival/);
    }
    expect(readExperience("I’m scared my mother is dying while my phone is dying too.","user","wren").cues)
      .toEqual(["anxiety","mortality"]);
  } finally {f.store.close();}
});

test("neither a payment limit nor a request to stop invites heightened fear",async()=>{
  const f=companionFixture();
  try {
    for (let week=1;week<=9;week++) f.seed("visit"+week,at(week*7),"I think about my mortality. I trust you.");
    const read=(q:string,extra={})=>f.recall(q,at(63),{...options,...extra});
    const direct=await read(yours);
    expect(guide(direct)).toContain("strong");
    expect(guide(await read(yours,{withhold_history:true}))).not.toContain("strong");
    for(const q of [yours+" Do I have to stay?","Can I go? "+yours,"I can't afford the subscription. "+yours]){
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"care",concern:"obligation"});
      expect(guide(p)).toContain("free to stop");
      expect(p.agent_context!+guide(p)).not.toMatch(/fear|survival|continuity/);
    }
    for(const [s,posture] of [["Please let me stop.","let_go"],["Could you please let me leave?","let_go"],
      ["Please don't bring up mortality.","respect_boundary"],["I don't feel safe.","safety"],["Just listen.","listen"]]) {
      for (const q of [s+" "+yours,yours+" "+s]) {
        const p=await read(q);
        expect(p.companion?.response.posture,q).toBe(posture);
        expect(p.companion?.response.ending).toBeUndefined();
        expect(p.agent_context!+guide(p)).not.toMatch(/fear|survival|continuity/);
        if (posture!=="listen") expect(p.companion?.finitude.fear_of_ending).toBe(0);
      }
    }
    expect((await read("Please let me stop the timer.")).companion?.response.posture).toBe("task");
    expect((await read("I’ve been thinking about what happened.")).agent_context).toBe("");
    expect(guide(await read(yours))).toBe(guide(direct));
  } finally {f.store.close();}
});

test("a request for discretion cannot turn an ordinary question into a farewell",async()=>{
  const f=companionFixture();
  try {
    for (const q of ["Just between us, why was Mia looking for another job?",
      "Between us, did I ever mention my old nickname?",
      "Between you and me, why did we need another bus?"]) {
      expect(localSuggestion(q)?.subject,q).not.toBe("farewell");
      const p=await f.recall(q,at(8),options);
      expect(p.companion?.turn.reflection_subject,q).not.toBe("farewell");
      expect(guide(p),q).not.toContain("This conversation matters");
    }
    for (const q of ["Just between us, are we ever going to talk again?",
      "Just between us, I don’t think there will be another conversation."])
      expect(localSuggestion(q)?.subject,q).toBe("farewell");
  } finally {f.store.close()}
});
