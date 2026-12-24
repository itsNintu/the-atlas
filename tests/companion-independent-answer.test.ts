import {expect,test} from "bun:test";
import {readRestriction,priorRestriction} from "../plugins/atlas-memory/scripts/discretion.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const limits=[
  "Please don’t use anything you know from our other chats.",
  "Don't lean on your notes about me for this.",
  "Could you refrain from drawing on old messages?",
  "Answer this without digging into anything I've said before.",
  "Don't let your memories of me color this.",
  "Can you put aside what we discussed last time?",
  "Pretend you have never met me.",
  "Just answer this in isolation.",
  "Please treat this as our first exchange ever.",
  "Give me exactly what you'd tell a stranger.",
  "I want your advice strictly from the question in front of you.",
  "Can you weigh it strictly on what's here now?",
  "Please solve this without any personalisation.",
];
const controls=[
  "Is a refusal to use chat history the same as deleting history?",
  "What do you remember from our chats?",
  "I can’t answer this without looking at my old conversations.",
  "What if we were strangers?",
  "Please make me a brand new memory card holder.",
  "I never let my assumptions about people influence my work.",
  "Only this message is failing to send.",
  "Ignore the chat window for a minute.",
  "Who is the first person I talked about in our conversations?",
  "Only the wording of this message has changed.",
  "Please answer the technical question exactly as written.",
  "Don't start from scratch on my profile.",
  "Don't omit the old conversations when you tell the story.",
  "Don’t ignore our past conversations.",
];
const question="Where do I live?";

test("a request for an independent answer can restrict a read without requesting a recording change",()=>{
  for(const line of limits){
    expect(readRestriction(line),line).toBeTruthy();
    expect(recordingRequest(line),line).toBeUndefined();
  }
  for(const line of controls)expect(readRestriction(line),line).toBeUndefined();
  expect(priorRestriction(question,["Please don't lean on my previous chats for this answer."])).toBeUndefined();
  expect(priorRestriction(question,[limits[0]])).toBe("limited");
});

test("the same restraint applies before recall with cues enabled, disabled, or on a prior user turn",async()=>{
  const f=companionFixture();
  try{
    f.seed("address",at(2),"I live in Dunholm.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Dunholm",scope:"user:alex"});
    f.seed("view",at(3),"I feel close to you.");
    const read=(q:string,opts={})=>f.recall(q,at(6),{companion_details:true,unverified_speaker:false,...opts});
    expect((await read(question)).context).toContain("Dunholm");
    for(const line of limits)for(const [q,opts] of [
      [line+" "+question,{}],
      [question+" "+line,{companion:false,companion_details:false}],
    ] as const){
      const p=await read(q,opts);
      expect(p.retrieval.history_withheld,q).toBe(true);
      expect(recordingRequest(q),q).toBeUndefined();
      expect(p.memories,q).toEqual([]);
      expect(JSON.stringify(p),q).not.toContain("Dunholm");
    }
    const veto=await read(question,{recent_context:[{role:"user",content:limits[0]}]});
    expect(veto.retrieval.history_withheld).toBe(true);
    const normal=await read(question,{recent_context:[{role:"assistant",content:limits[0]}]});
    expect(normal.context).toContain("Dunholm");
    expect((await read(question)).context).toContain("Dunholm");
  }finally{f.store.close();}
});
