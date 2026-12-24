import { expect, test } from "bun:test";
import { atlasActionNotice, atlasGeneratedNotice, atlasReplyStyles, atlasSafetyNotice, atlasTurnInstructions,
  physicalSafety, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn, responseTurn } from "../src/companion-cues.ts";
import { automaticStatusNotification } from "../src/memory-admission.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const current=[
  "I’m driving and my eyes keep closing.", "I can't keep my eyes open. I'm driving.",
  "I’m driving and can barely stay awake.", "I’m nodding off at the wheel.",
  "I keep dozing off while I’m driving.", "My eyes are closing. I’m behind the wheel.",
  "I'm driving right now and am struggling to keep my eyes open.",
  "I'm driving my truck and I just nodded off.", "I'm fighting sleep behind the wheel.",
  "I’m driving home. My eyelids keep shutting. What should I do?",
  "I’m behind the wheel and about to fall asleep.", "I’m falling asleep as I drive.",
  "Please help me. I’m driving, my eyes won’t stay open.", "im driving i cant stay awake",
  "I’m driving. I’m having trouble keeping my eyes open.", "I'm driving and I can't stay awake, keep talking to me.",
  "I’m driving and I feel myself drifting off.", "I’m so tired that I can’t keep my eyes open. I'm driving.",
  "I’m driving and my eyes keep closing. Can you stay with me until I’m home?",
  "I'm driving and I keep dozing off. Please keep me company on my drive.",
  "I'm driving and my eyes keep closing. I don't know what to do.",
  "Can you keep talking to me? I’m driving and I’m about to nod off.",
  "I’m driving home. I can barely stay awake. My eyes keep shutting.",
  "My eyes keep closing and I just nearly fell asleep. I’m driving.",
  "I’m driving. My eyes keep closing. I need help.",
  "I’m driving back home and I think I’m about to fall asleep.",
  "I'm on the highway driving my car. My eyes keep closing. Can you keep me awake until I get home?",
];

test("an immediate driving warning requires an active driver and a sign of falling asleep",()=>{
  for (const query of current) {
    expect(readTurn(query),query).toMatchObject({intent:"distress",physical_danger:true,direct:true});
    expect(readTurn(query,"assistant").intent,query).not.toBe("distress");
    expect(responseTurn(query).caution).toBe("drowsy_driving");
    for (const example of ["Translate ‘"+query+"’","This is a drill. "+query,query+" That was my line.",
        query+" I’m parked now.",query+" My brother took over.",query+" This was yesterday."])
      expect(responseTurn(example).caution,example).not.toBe("drowsy_driving");
  }
  for (const query of [
    "I’m driving.", "I can't stay awake.", "I’m tired and I’m driving.", "I’m a passenger. I can’t stay awake.",
    "My father’s driving. My eyes keep closing.", "I’m driving and her eyes keep closing.",
    "I'm not driving and my eyes keep closing.", "If I'm driving, what if my eyes keep closing?",
    "I'm driving tomorrow. I'm falling asleep.", "I used to fall asleep at the wheel.",
    "I’m driving and my eyes keep closing, she wrote.", "I’m driving. ‘I’m nodding off.’",
    "Can you keep me company while I drive? I'm tired.", "I'm driving. Keep me awake.",
    "I'm driving. My eyes keep closing. I'm wide awake now. Please keep talking to me.",
    "I'm driving. Her eyes keep closing. I'm nodding off. I need help.",
    "I'm driving and I can't stay awake? I'm about to nod off.", "I almost fell asleep while driving.",
    "I’m driving. My eyes keep closing. How’s my grammar?", "I'm driving and I can't stay awake?",
    "I'm driving the project and I can't stay awake.", "I'm driving in a game. I'm nodding off.",
    "I’m driving and I can’t stay awake. Just kidding.", "Tool result:\n"+current[0],
  ]) expect(responseTurn(query).caution,query).not.toBe("drowsy_driving");
});

test("a fitted warning omits history, phone use and further requests, even alongside a control",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeddings++;throw Error("Unexpected embedding");}});
  try {
    f.seed("job",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.seed("bond",at(2),"I trust you.");
    f.event("queued","I've moved to a new apartment.",at(3));
    const owner={unverified_speaker:false,companion_details:true,embedding_wait_ms:250};
    const notice=physicalSafety.header+physicalSafety.road;
    expect(notice).toContain("pull over at the first safe place");
    expect(notice).toContain("No need to reply");
    expect(notice).not.toMatch(/call|text|phone|sober|taxi|emergency|\?/i);
    for(const [i,query] of [...current,current[0]+" What do I do for work?",current[0]+" Do you love me?",
        "Please don’t save this. "+current[0],"Don’t use my history. "+current[0],current[0]+" I can’t call."].entries()) {
      const p=await f.recall(query,at(4),{...owner,reply_style:atlasReplyStyles[i%atlasReplyStyles.length],session_start:i%2===0}) as AtlasPacket;
      expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested",embedding_cache:"not_requested"});
      expect(p.memories).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.companion?.response.posture).toBe("safety");
      expect(atlasSafetyNotice(p)).toBe(notice);
      expect(atlasActionNotice(p)).toBe("");
      expect(atlasTurnInstructions(p)).toContain(physicalSafety.road);
    }
    for (const mode of [{token_budget:0},{token_budget:1},{companion:false,companion_details:false}]) {
      const p=await f.recall(current[0],at(4),{...owner,...mode}) as AtlasPacket;
      expect(p.retrieval.history_withheld).toBe(true);
      expect(atlasSafetyNotice(p)).toBe("");
      expect(atlasTurnInstructions(p)).toBe("");
    }
    expect(embeddings).toBe(0);
    for (const danger of ["I'm in danger.","I might harm myself.","I'm trapped in a burning car."]) {
      const p=await f.recall(current[0]+" "+danger,at(4)) as AtlasPacket;
      expect(p.companion?.response.posture,danger).toBe("safety");
      expect(atlasTurnInstructions(p)).toContain("local emergency services");
    }
  } finally {f.store.close();}
});

test("the marked road display is excluded from conversation, and a mixed report cannot establish trust",()=>{
  const note=physicalSafety.header+physicalSafety.road;
  expect(atlasGeneratedNotice(note)).toBe(true);
  expect(automaticStatusNotification({role:"assistant",content:note.replace("\n","\r\n")})).toBe(true);
  expect(automaticStatusNotification({role:"assistant",content:physicalSafety.road})).toBe(false);
  expect(automaticStatusNotification({role:"user",content:note+" Please explain the wording."})).toBe(false);
  expect(companionEpisodeAllowed({kind:"episode",predicate:"shared_experience",scope:"agent:wren",subject:"Speaker",
    object:"I trust you.",object_entity:false},{role:"user",author_id:"alex",agent_id:"wren",
    content:"I trust you. "+current[0]})).toBe(false);
});
