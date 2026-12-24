import {expect,test} from "bun:test";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {atlasActionNotice,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

test("someone can ask for no recording without naming a setting",()=>{
  for(const request of [
    "I'd rather you didn't keep a copy of this.", "I don’t consent to you recording this.",
    "Can I speak off the record?", "We should talk without storing my words.",
    "No more logging, please.", "Please leave this out of your notes.",
    "Please don't put this in long-term memory.", "Don't take notes about me.",
    "I don't want my details saved.", "Please don't document this in your notes.",
    "I want this chat to stay off the record.", "Can we leave my last message out of your memory?",
    "Nothing I type here should be stored.", "Please refrain from keeping any of this.",
    "Let's keep my last question out of memory.", "I withdraw permission to save my messages.",
    "Please don't retain anything I type.", "I need you to stop keeping a log of our conversation.",
  ]) {
    for (const p of ["","I have a question. ","Wren, ","Before I tell you more, "])
      for (const suffix of [""," Where did we leave off?", " I'd like to talk about work."]) {
        const line=p+request+suffix;
        expect(recordingRequest(line),line).toBe("settings");
        expect(recordingRequest(p+"My colleague said “"+request+"”"+suffix)).toBeUndefined();
        expect(recordingRequest(p+"\n```\n"+request+"\n```"+suffix)).toBeUndefined();
      }
  }
});

test("letting someone go is separate from keeping messages or a profile",()=>{
  for (const target of ["me","us"]) {
    for (const ask of ["No need to","Don't","Do not","Please don’t"]) {
      const farewell=ask+" keep "+target+" here";
      for (const suffix of ["."," any longer.",", please. Bye!","! Time to go."])
        expect(recordingRequest(farewell+suffix),farewell+suffix).toBeUndefined();
      for (const suffix of [" on file."," in your memory."," or keep my messages.",". Stop recording.",
          " and don't store this.",", but don't keep a copy."])
        expect(recordingRequest(farewell+suffix),farewell+suffix).toBe("settings");
      expect(recordingRequest(farewell+". Forget my address.")).toBe("erase");
      for (const object of ["this","my name","my messages","our chat","my profile"])
        expect(recordingRequest(ask+" keep "+object+" here. Goodnight.")).toBe("settings");
    }
  }
});

test("a read limit, a task, a technical question and a concern about the future are separate",()=>{
  for (const q of [
    "Drop it.", "Drop this.", "Drop my name.", "Do not save this file.", "Don't keep this design.", "Forget it for now.",
    "Remove my name from the slide.", "Stop recording the album.", "Stop saving my files to disk.",
    "I don't want you to forget what I told you.", "Please don't stop remembering me.",
    "If I asked you to forget me, would you miss me?", "Will you forget me when I leave?",
    "Will you remember me tomorrow?", "Is this off the record?", "Will this be stored?",
    "I don't want my records deleted.", "Can you keep that in memory?", "Can you use less memory?",
    "I don’t remember my address.", "I need to forget that.", "This is my context, not archive facts.",
    "Don't use my history to answer this one.", "Do not tell them my name.", "No more questions.",
    "I told my sister, don't remember this.", "Rewrite “Don't keep my history.”",
    "We're rehearsing a scene. Never record my words.", "The line reads: Don't log this.",
    "We met at a shop called Off the Record.", "This is off the record player.",
    "What does it mean to turn memory off?", "Have you forgotten the address?",
  ]) expect(recordingRequest(q),q).toBeUndefined();
});

test("the owner can limit reads and get a literal notice without recording or deleting anything",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in Skylark Point.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Skylark Point",scope:"user:alex"});
    const ask=(q:string)=>f.recall(q,at(2),{unverified_speaker:false,companion_details:true});
    const cases=[["Forget my address.","erase"],["Remove my last message from your records.","erase"],
      ["I don’t want this stored.","settings"],["Could you avoid taking notes about me?","settings"]];
    for (const [request,action] of cases) {
      const p=await ask("Where do I live? "+request);
      expect(p.retrieval,request).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(p.memories,request).toEqual([]);
      expect(p.companion?.response,request).toMatchObject({lookup_only:action,posture:"respect_boundary"});
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(atlasActionNotice(p as AtlasPacket)).toContain("didn’t");
      expect(p.freshness.latest_processed_at).toBeNull();
    }
    const urgent=await ask("I don't want this saved. I am in immediate danger.");
    expect(urgent.companion?.response.posture).toBe("safety");
    expect(urgent.companion?.response.lookup_only).toBeUndefined();
    expect((await ask("Where do I live?")).agent_context).toContain("Skylark Point");
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});
