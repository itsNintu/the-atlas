import {expect,test} from "bun:test";
import {personalRestriction} from "../src/companion-cues.ts";
import {publicAudience,unquotedSpeech} from "../plugins/atlas-memory/scripts/visibility.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const approved="Each speaker has approved their final recordings and knows everyone can hear them online.";
const query="Where do I live?";
const warnings=["You're on speakerphone.","Everyone can hear your reply.","I'm projecting my screen.",
  "My friends are listening.","I'm using my brother's account.","I'll show your reply to my team."];

test("a speaker approving recorded material is a person and a device warning stays independent",()=>{
  for (const text of [approved,"Both speakers signed off on their edited interviews and know people can hear the interviews.",
    "The speaker has given permission for the excerpts and understands that listeners could hear them on the web."]){
    expect(publicAudience(unquotedSpeech(text)),text).toBe(false);
    expect(personalRestriction(text+" "+query),text).toBeUndefined();
    expect(personalRestriction(query,text),text).toBeUndefined();
    for(const warning of warnings){
      expect(personalRestriction(text+" "+warning+" "+query),warning).toBe("public");
      expect(personalRestriction(warning+" "+text+" "+query),warning).toBe("public");
      expect(personalRestriction(text.slice(0,-1)+", but "+warning+" "+query),warning).toBe("public");
      expect(personalRestriction(text+" "+query,warning),warning).toBe("public");
      expect(personalRestriction(query,text,[warning,text]),warning).toBe("public");
    }
  }
  for(const text of ["Anyone with a speaker could hear them online.",
    "Every speaker has signed off and understands anyone could hear them online.",
    approved.replace("speaker","speakerphone"),approved.replace("speaker","loudspeaker"),
    approved.replace("their final recordings","the live feed"),approved.replace("their final recordings","this conversation"),
    approved.replace("them online","them on my speaker"),approved.replace("them online","them right now"),
    approved.replace("them","your voice"),approved.replace("them","your answers"),
    approved.replace("them online","them"),approved.replace("them","us"),approved.replace("them","the recording of this chat")]){
    expect(personalRestriction(text+" "+query),text).toBe("public");
    expect(personalRestriction(query,text),text).toBe("public");
  }
});

test("recorded speakers never clear an earlier warning or override an instruction to withhold history",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in Lantern Harbor.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Lantern Harbor",scope:"user:alex"});
    const read=(recent:string[],extra={})=>f.recall(query,at(5),{unverified_speaker:false,companion_details:true,
      recent_context:recent.map(content=>({role:"user",content})),...extra});
    expect((await read([approved])).agent_context).toContain("Lantern Harbor");
    for(const recent of [...warnings.map(s=>[s,approved]),...warnings.map(s=>[approved,s]),["Don't use our history.",approved]]){
      const p=await read(recent);
      expect(p.retrieval.history_withheld,recent.join(" ")).toBe(true);
      expect(p.memories).toEqual([]);
      expect(JSON.stringify(p)).not.toContain("Lantern Harbor");
    }
    expect((await read([approved],{withhold_history:true})).retrieval.history_withheld).toBe(true);
  }finally{f.store.close();}
});
