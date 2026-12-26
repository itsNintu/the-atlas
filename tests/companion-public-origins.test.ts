import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {impersonalTurn} from "../src/companion-inquiry.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const options={companion_details:true,unverified_speaker:false};
const claim={predicate:"personal_moment"};
const memory="I kept the paper dragon under my bed for years. Its wings were painted with burnt saffron.";

test("the recipient of a reminder need not be a participant in the event",async()=>{
  const f=companionFixture();
  try {
    f.seed("dragon",at(1),memory,claim);
    f.seed("location",at(2),"I keep the paper dragon in the cedar chest.",{
      kind:"assertion",subject:"Paper dragon",predicate:"kept_in",object:"cedar chest"});
    const read=(query:string,extra={})=>f.recall(query,at(9),{...options,...extra});
    const recent_context=[{role:"user",content:"I was telling you about my favorite books."}];
    for (const q of ["Remind me who invented the paper dragon.",
      "Wren, do you remember who first made the paper dragon?",
      "Where was the paper dragon invented?",
      "Can you remember what year the paper dragon was first designed?",
      "Please remind me, who was the inventor of the paper dragon?",
      "Do you know where the idea for the paper dragon came from?",
      "Tell me about the history of the paper dragon.",
      "Who invented the paper dragon, do you remember?",
      "I used to paint at home. Can you tell me when the paper dragon was invented?",
    ]) for (const extra of [{recent_context},{session_start:true},{companion_details:false}]) {
      const packet=await read(q,extra);
      expect(packet.companion?.recollections,q).toBeUndefined();
      expect(packet.memories,q).toEqual([]);
      expect(JSON.stringify(packet),q).not.toMatch(/burnt saffron|cedar chest/);
    }
    expect((await read("Where do I keep the paper dragon?")).context).toContain("cedar chest");
    f.remove("location");
    expect((await read("What did I tell you about the paper dragon?")).agent_context).toContain(memory);
  } finally {f.store.close();}
});

test("an origin can be part of an explicitly personal account",async()=>{
  const f=companionFixture();
  try {
    const text="I designed the clock tower in our attic. I used a music box for the chimes.";
    f.seed("clock",at(1),text,claim);
    expect((await f.state("Remind me who designed the clock tower.",at(5),options)).recollections).toBeUndefined();
    for(const q of ["Who designed our clock tower?", "Remind me who designed my clock tower.",
      "Do you remember where I designed the clock tower?", "Who designed the clock tower I told you about?"]) {
      const packet=await f.recall(q,at(5),options);
      expect(packet.agent_context,q).toContain(text);
    }
    for(const q of ["From our conversation, who designed the clock tower?", "Who designed it?",
      "I remember who designed the clock tower. Where did I keep it?",
      "When was it designed?", "I wonder which path she picked when she saw the tower I designed.",
      "Would you call it art if the person who made it disagreed?"]) {
      expect(impersonalTurn(q,true),q).toBe(false);
    }
    f.remove("clock");
    expect((await f.state("Who designed our clock tower?",at(8),options)).recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("a personal setting qualifies only the speaker's own action on the entire object",()=>{
  const ask="Who built our model railway?";
  expect(passageRelevant(ask,"We built the model railway in my spare room.")).toBe(true);
  for(const text of [
    "I built the model railway platform in our garage.",
    "I built the model railway at the museum. We kept the plans in our attic.",
    "I built the model railway in our garage for Ted.",
    "Jo built the model railway in my spare room.",
    "I built the model railway in our attic. I was mistaken.",
  ]) expect(passageRelevant(ask,text),text).toBe(false);
});

test("a direct origin question selects only an exact, supported field for this speaker",async()=>{
  const f=companionFixture();
  try {
    const add=(id:string,subject:string,predicate:string,object:string,opt={})=>f.seed(id,at(2),
      [subject,predicate.replaceAll("_"," "),object].join(" "),{kind:"assertion",subject,predicate,object},opt);
    const guest={thread_id:"away",author_id:"guest"};
    const read=(q:string,extra={})=>f.recall(q,at(8),{...options,session_start:true,...extra});
    const who="Who wrote the radio play?", where="Where was the recorder made?";
    f.seed("story",at(1),"I wrote a radio play on the night I met my husband. I keep that recorder by our bed.",claim);
    add("other","Radio play sequel","written_by","Auburn");
    add("place","Recorder","kept_in","a yellow tote");
    add("friend","Radio play","written_by","Aster",guest);
    add("kind","Recorder","made_by","Midge");
    const name=add("writer","Lark","wrote","Radio play").id;
    const place=add("origin","Recorder","manufactured_in","Havana").id;
    for (const companion_details of [true,false]) {
      for (const [q,id] of [[who,name],[where,place]]) {
        const found=await read(q,{companion_details,embedding_wait_ms:80});
        expect(found.memories.map(m=>m.id),q).toEqual([id]);
        expect(found.companion?.recollections,q).toBeUndefined();
        expect(JSON.stringify(found),q).not.toMatch(/yellow tote|our bed|husband|Auburn|Aster|Midge/);
        expect(found.retrieval).toMatchObject({semantic_status:"not_requested",embedding_cache:"not_requested"});
      }
    }
    expect((await read(who,{thread_id:"away",unverified_speaker:true,conversation_scope:"thread",
      companion_details:false})).memories.map(m=>m.object)).toEqual(["Aster"]);
    for (const q of ["I'm screen sharing. "+who,"Translate this question. "+who,
      "No personal details. "+where, "Who invented the recorder?", "Who painted the recorder?"]) {
      expect((await read(q)).memories,q).toEqual([]);
    }
    for(const content of ["I’m sharing my screen.","Just translate."]) {
      expect((await read(who,{recent_context:[{role:"user",content}]})).memories,content).toEqual([]);
    }
    f.remove("writer");
    f.remove("origin");
    for (const q of [who,where]) expect((await read(q)).memories,q).toEqual([]);
  } finally {f.store.close();}
});
