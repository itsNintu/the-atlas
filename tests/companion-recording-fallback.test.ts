import {expect,test} from "bun:test";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {train} from "../scripts/companion-read-scope/retention.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const pause=[
  "Please don't make a permanent note of this conversation.",
  "Can we leave this exchange unrecorded?",
  "Please stop recording our chats while I tell you about my garden.",
  "Could you avoid storing information I mention about my parents?",
];
const erase=[
  "I would like our previous conversations about the flat deleted.",
  "Would you mind deleting our previous three chats?",
  "Please delete each memory you collected from my previous chats.",
  "Can you scrub my old nickname from your records?",
  "I want you to delete the spelling of my name you have on file.",
];

test("direct storage requests keep their direction and attribution",()=>{
  for (const [kind,examples] of [["settings",pause],["erase",erase]] as const) for (const s of examples) {
    expect(recordingRequest(s),s).toBe(kind);
    for (const cited of ["Eli said, "+s,"Here is a quote. "+s,"“"+s+"”","> "+s])
      expect(recordingRequest(cited),cited).toBeUndefined();
  }
  for (const s of [
    "Pull my current address from memory.", "Do not forget our previous three chats.",
    "I'd prefer you didn't switch your memory off.", "Can you write a quiz about deleting old messages?",
    "Could you wipe the counter down after recording?", "Without your notes would you forget my school?",
    "Never stop recording our conversations.", "I'd prefer that you didn't erase my stored memories.",
    "Please keep office chatter out of the weekend.", "Can you remove my details from a mock database?",
    "Can you clear my notes from the meeting minutes?", "Please don't log my messages to the debug file.",
    "Please do not mention my last message in that reply.", "How do I turn off recording?",
    "For the record I solved the puzzle on my own and no longer need a hint.",
    "Can you give me the pros and cons of saving my profile?",
  ]) expect(recordingRequest(s),s).toBeUndefined();
});

test("a recording cue withholds evidence and cannot alter the cited memory",async()=>{
  const f=companionFixture();
  try {
    const owner={unverified_speaker:false,companion_details:true};
    f.seed("fruit",at(1),"I keep the apples in a green bowl.",{
      kind:"assertion",scope:"user:alex",subject:"Apples",predicate:"kept_in",object:"a green bowl",
    });
    for (const [kind,s] of [["settings",pause[2]],["erase",erase[2]]] as const) {
      const packet=await f.recall(s,at(3),owner);
      expect(packet.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
      expect(packet.memories).toEqual([]);
      expect(packet.companion?.response.lookup_only).toBe(kind);
    }
    expect((await f.recall("Where are the apples?",at(3),owner)).context).toContain("green bowl");
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});

test("the offline recording model reproduces its shipped coefficients",async()=>{
  const weights=await Bun.file(import.meta.dir+"/../plugins/atlas-memory/scripts/retention-weights.ts").text();
  expect(await train()).toBe(weights);
});
