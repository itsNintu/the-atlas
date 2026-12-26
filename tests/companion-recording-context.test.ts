import {expect,test} from "bun:test";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const pause=[
  "Don't keep anything from this chat once I log off.",
  "Let's skip the memory update this time.",
  "No new memories unless I ask.",
  "I'd prefer you didn't learn new facts about me from our discussion.",
  "Stop learning about us from our conversations.",
  "Don't save my contact information.",
  "Don't remember my bank account number.",
  "I have never consented to saving my messages.",
  "I'd feel much safer if you didn't store this conversation.",
  "I would prefer you not to save my messages.",
  "It would help if you didn't retain these details.",
  "I don't agree to my last answer being archived.",
  "I need my vacation plans to stay out of your records.",
  "Could you please stop saving while I explain?",
  "Do you mind not storing the personal details I gave you?",
  "Make sure my travel plans stay out of your notes.",
  "Let’s stop keeping a permanent record of this exchange.",
];
const erase=[
  "Drop my birthday from the profile you keep for me.",
  "Please forget my pronouns.",
  "Forget my passcode.",
  "Delete the password I just shared from your memory.",
  "Can I have you wipe my earlier answers?",
  "I would like my childhood nickname removed from your records.",
  "Could I get my first conversation with you deleted?",
  "I need my previous messages scrubbed.",
  "I'd be grateful if you erased the information I gave you.",
  "I would appreciate it if you deleted our last exchange.",
  "Could we have my address removed?",
  "Please get what I told you out of your saved notes.",
  "Would you mind purging our previous conversation?",
];

test("a direct request keeps its direction through tense and attribution",()=>{
  for (const [kind,requests] of [["settings",pause],["erase",erase]] as const) {
    for (const s of requests) {
      expect(recordingRequest(s),s).toBe(kind);
      for (const example of ["“"+s+"”","Translate this passage. "+s,
        "Here is some dialogue. "+s,"Quoting a guest, "+s])
        expect(recordingRequest(example),example).toBeUndefined();
    }
  }
  for (const s of [
    "Don't write my password to the console.",
    "Don't draw on details stored in your memory.",
    "Don't make guesses from records of our last conversation.",
    "I don't want you to give away details stored in your memory.",
    "Can you think of a reason to forget my name?",
    "Put the memory you deleted on Friday back.",
    "Delete my passcode from the vault.",
    "Delete my credit card from the billing page.",
    "Stop learning about me from this textbook.",
    "Drop my birthday from the profile on my website.",
    "Do not leave my messages out of your memory.",
    "I don't want recording switched off.",
    "Please don't prevent recording my conversations.",
    "I don't want memory off.",
    "Can you avoid not recording our chat?",
    "I don't consent to turning off saving of my messages.",
    "Never stop saving my messages.",
    "I would prefer this conversation wasn't deleted.",
    "I will not record our conversation.",
    "We don't keep our own messages.",
    "Don't you remember what we discussed?",
    "Can you forget my name when I close the window?",
    "Please don't disclose the facts you saved about me.",
    "Pull my current name from memory.",
    "I don't want anything from your notes.",
    "My address isn't in your memory.",
    "I felt safer when you didn't store my messages.",
    "I'd rather she didn't archive my messages.",
    "I would like to discuss what you deleted from this conversation.",
    "I'd prefer you didn't say you will keep my messages.",
    "I'd like it if you deleted my name from the press release.",
    "I want you to know I didn't save our chat.",
    "I worry that you'll delete my history.",
    "Can you write a quiz about deleting old messages?",
    "Forget my name, she said quietly.",
    "Remove my name from a professional profile.",
    "Never save what I told you to the newsletter.",
    "Please remove your notes from our last conversation from the slide deck.",
    "Stop recording my messages in the integration tests.",
  ]) expect(recordingRequest(s),s).toBeUndefined();
  expect(recordingRequest("Translate this passage. "+erase[0]+" "+pause[1])).toBe("settings");
});

test("reports of earlier actions cannot supply the imperative for a new request",()=>{
  for(const object of ["our first conversation","my saved profile","the notes you had on me"]) {
    for(const action of ["deleted","erased","wiped"]) {
      for (const s of [
        "I'd drafted a reply and then "+action+" "+object+".",
        "Our previous assistant "+action+" "+object+".",
        "I'd already checked "+object+" before it was "+action+".",
        "Please confirm that "+object+" was "+action+".",
        "I want to know who "+action+" "+object+".",
      ]) expect(recordingRequest(s),s).toBeUndefined();
      const request="I'd like "+object+" "+action+".";
      expect(recordingRequest(request),request).toBe("erase");
      const past="I'd already "+action+" "+object+". ";
      expect(recordingRequest(past+"Please don't save this.")).toBe("settings");
      expect(recordingRequest(past+"Please erase my personal details.")).toBe("erase");
    }
    for (const s of ["My phone won't save "+object+".","I'm not recording "+object+".",
      "My colleague is about to delete "+object+"."]) expect(recordingRequest(s),s).toBeUndefined();
  }
});

test("a protected lookup withholds history without changing the original evidence",async()=>{
  const f=companionFixture();
  try {
    const owner={unverified_speaker:false,companion_details:true};
    f.seed("lamp",at(1),"The lamp is under the window.",{
      kind:"assertion",scope:"user:alex",subject:"Lamp",predicate:"located",object:"under the window",
    });
    for (const [kind,s] of [["settings",pause[0]],["erase",erase[1]]] as const) {
      const result=await f.recall(s,at(2),owner);
      expect(result.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(result.memories).toEqual([]);
      expect(result.companion?.response.lookup_only).toBe(kind);
    }
    expect((await f.recall("Where is the lamp?",at(3),owner)).context).toContain("under the window");
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});
