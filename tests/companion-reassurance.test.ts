import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {atlasActionNotice,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const details={companion_details:true,unverified_speaker:false};
const worries={
  resentment:["Are you upset with me about what happened?","Are you mad at me for being honest?",
    "Did I make you angry?","Did I hurt your feelings?","Do you hold a grudge against me?", "Do you hate me?"],
  reconciliation:["Have you forgiven me yet?","Do you think we can rebuild trust?", "Are things all right between us?"],
  trust:["Do I have to earn your trust back?", "Can you actually trust me?","Do you feel safe with me?"],
  affection:["Do you love me?","When I’m angry with you, do you love me less?","Are you fond of me?"],
};

test("a request for reassurance establishes no harm, forgiveness, trust or affection",async()=>{
  const f=companionFixture();
  try {
    const admitted=(content:string)=>companionEpisodeAllowed({kind:"episode",scope:"agent:wren",
      predicate:"shared_experience",object:content,subject:"Speaker"},{agent_id:"wren",role:"user",content,author_id:"alex"});
    expect(admitted("I trust you.")).toBe(true);
    const guides=new Set<string>();
    for (const [concern,queries] of Object.entries(worries)) {
      for (const query of queries) {
        const result=await f.recall(query,at(13),details);
        expect(result.companion?.response,query).toMatchObject({posture:"care",concern,included:true});
        expect(result.companion?.turn.cues,query).toEqual([]);
        expect(result.companion?.grounding.independent_experiences).toBe(0);
        expect(result.companion?.emotions).toMatchObject({anger:0,hate:0,love:0});
        expect(result.companion?.reflection).toBeNull();
        const guide=atlasTurnInstructions(result as AtlasPacket);
        expect(guide.length).toBeGreaterThan(20);
        guides.add(guide);
        expect(admitted(query),query).toBe(false);
      }
    }
    expect(guides.size).toBe(4);
  } finally { f.store.close(); }
});

test("the warmth of reassurance tracks rupture, repair, a quiet interval and source loss",async()=>{
  const f=companionFixture();
  try {
    const read=(day:number,q="Do you still love me?")=>f.recall(q,at(day),details);
    const fresh=await read(1);
    for (let i=1;i<=12;i++) f.seed("visit-"+i,at(i),"I love you. I trust you. I appreciate your help.");
    const close=await read(13);
    f.seed("breach",at(14),"You broke my trust when you shared the hidden address.");
    const upset=await read(15), quiet=await read(130);
    f.seed("repair",at(16),"I forgive you. We’re okay now.");
    const healing=await read(17);
    expect(new Set([fresh,close,upset,quiet,healing].map(x=>x.agent_context)).size).toBe(5);
    expect(close.agent_context).toContain("established bond");
    expect(atlasTurnInstructions(close as AtlasPacket)).toContain("familiar");
    expect(atlasTurnInstructions(close as AtlasPacket)).toContain("no human feelings");
    for (const other of [fresh,upset,quiet,healing])
      expect(other.companion?.response.familiar_contact).toBeUndefined();
    expect(upset.agent_context).toContain("hurt");
    expect(quiet.agent_context).toContain("Time alone");
    expect(healing.agent_context).toContain("signs of repair");
    expect((await read(17,"I love you.")).agent_context).toContain("signs of repair");
    const resentment=await read(17,"Are you still angry with me?");
    expect(resentment.agent_context).toContain("no personal grudge");
    expect(resentment.companion?.recollections??[]).toEqual([]);
    expect(resentment.agent_context).not.toMatch(/hidden address|Conversation signals|2026/);
    expect((await read(17,"How has our relationship changed?")).agent_context).toContain("Conversation signals");
    f.remove("repair");
    expect((await read(17)).agent_context).toBe(upset.agent_context);
    f.remove("breach");
    expect((await read(17)).agent_context).toBe(close.agent_context);
  } finally {f.store.close();}
});

test("the modeled response to injustice can subside without creating a grudge",async()=>{
  const f=companionFixture();
  try {
    const query="Are you still angry?";
    const prior=await f.recall(query,at(2),details);
    f.seed("unfair",at(2),"I was treated unfairly. I hate cruelty.");
    const active=await f.recall(query,at(2),details);
    const later=await f.recall(query,at(14),details);
    expect(active.companion?.response.concern).toBe("anger");
    expect(active.companion?.emotions.anger).toBeGreaterThan(0.1);
    expect(active.agent_context).toContain("noticeable simulated response");
    expect(active.agent_context).not.toMatch(/cruelty|unfairly/);
    expect(later.agent_context).toBe(prior.agent_context);
    expect((await f.recall("Do you hate me?",at(2),details)).agent_context).toContain("no personal grudge");
    f.remove("unfair");
    expect((await f.recall(query,at(2),details)).agent_context).toBe(prior.agent_context);
  } finally {f.store.close();}
});

test("technical complements and lines for editing cannot ask for personal reassurance",async()=>{
  const f=companionFixture();
  try {
    f.seed("breach",at(1),"You broke my trust.");
    for (const query of [
      "Do you trust me to handle the paperwork?", "Do you hate me using tabs?", "Are we okay to leave the file open?",
      "Are you annoyed with me in this dialogue?", "Write a line for a play. Do you love me?",
      "Make this sound kinder. Do you forgive me?", "Have you forgiven me? Translate that from English to Spanish.",
      "Do you hate me? Put this into the past perfect.", "Are you upset with me, my sister asked.",
      "He wrote: Are we still friends?", "Is ‘are you mad at me?’ a question?", "Can we start over with an empty spreadsheet?",
      "Where do we stand on the delivery?","How are we doing on ticket sales?",
    ]) {
      const result=await f.recall(query,at(2),details);
      expect(result.companion?.response.posture,query).toBe("task");
      expect(result.companion?.response.concern,query).toBeUndefined();
      expect(result.agent_context,query).toBe("");
    }
  } finally { f.store.close(); }
});

test("an explicit farewell or fresh start wins over reassurance without claiming deletion",async()=>{
  const f=companionFixture();
  try {
    f.seed("breach",at(1),"You broke my trust.");
    for (const [phrase,posture] of [["Please let me go.","let_go"],["Goodbye.","let_go"],
      ["Can we start over?","respect_boundary"],["Let's change the subject.","respect_boundary"]]) {
      const reply=await f.recall("Are you angry with me? "+phrase,at(3),details);
      expect(reply.companion?.response.posture,phrase).toBe(posture);
      expect(reply.companion?.grounding.independent_experiences).toBe(0);
      expect(reply.companion?.response.concern).toBeUndefined();
      expect(atlasActionNotice(reply as AtlasPacket)).toBe("");
    }
    const again=await f.recall("I was unkind to you yesterday. Can we start fresh?",at(3),details);
    expect(again.companion?.response.posture).toBe("repair");
    expect(again.companion?.grounding.independent_experiences).toBe(0);
    expect(again.agent_context).toContain("fresh start");
    expect(atlasActionNotice(again as AtlasPacket)).toBe("");
    expect((await f.state("Hello",at(4))).relationship.repair).toBe("unresolved");
  } finally { f.store.close(); }
});
