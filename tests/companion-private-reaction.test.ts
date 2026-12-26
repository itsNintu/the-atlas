import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience,responseTurn} from "../src/companion-cues.ts";
import {validateDecisions} from "../src/inference.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);
const named="I’m proud of my work and I still grieve what it cost.";
const privateTears="I got the job. I slipped outside to cry.";
const speaker={agent_id:"wren",role:"user",author_id:"alex"};
function authored(id:string,day:number,object:string,predicate="shared_experience") {
  return validateDecisions({decisions:[{kind:"episode",scope:"agent:wren",subject:"Speaker",predicate,object,
    object_entity:false,valid_from:at(day),valid_to:null,importance:0.6,confidence:0.9,evidence_event_ids:[id]}]}).decisions[0];
}

test("only feelings expressed by the speaker warrant a two-feeling acknowledgment",async()=>{
  const f=companionFixture();
  try {
    for (const q of [named,"I feel proud of what I did and I am grieving what it cost.",
      "I feel proud of where I am and still mourn the years I lost.","I’m relieved and grieve what it cost.",
      "I feel relief even as I grieve the future we imagined.","I mourn the years we lost. I'm genuinely happy to be here.",
      "I’m glad we tried, but my heart aches for her.","I’m relieved. Part of me is still in mourning."]) {
      const p=await f.recall(q,at(1),owner);
      expect(p.companion?.response,q).toMatchObject({posture:"mixed",acknowledge_both:"open"});
      expect(p.companion?.turn.contrasting).toBe(true);
      expect(guide(p)).toContain("both feelings");
    }
    for (const q of ["I’m proud of her ability to adapt and grieve.","I’m happy she can laugh and mourn.",
      "I'm proud of my sister and grieving is part of her story.","I’m glad. My friend is in mourning.",
      "I feel proud. I'm grieving the lost years, Maya told me.","I’m grieving and proud. That was my line.",
      "I’m proud. I was grieving last year.","I’m proud. I don't grieve it anymore.",
      "I’m happy. I mourn that decision. I'm joking.","Translate this. I’m proud and grieving.",
      "“I grieve and I’m proud.”","Suppose I’m glad but grieving."]) {
      const p=await f.recall(q,at(1),owner);
      expect(p.companion?.response.posture,q).not.toBe("mixed");
      expect(p.companion?.turn.cues,q).not.toContain("grief");
      expect(guide(p)).not.toContain("both feelings");
    }
    expect(readExperience(named,"user","wren").cues).toEqual(["pride"]);
  } finally {f.store.close();}
});

test("tears or a wish to share a moment leave the cause open, including after good news",async()=>{
  const f=companionFixture();
  try {
    for(const q of ["The whole room clapped when they gave me the offer. I locked myself in the bathroom to cry.",
      "I hid in the stairwell to sob.","I sat in my car and cried for an hour.",
      "I wish I could hold her one more time.","I wish I could call Mum again.",
      "I still reach for my phone to call her. Then I remember I can't."]) {
      const p=await f.recall(q,at(3),owner);
      expect(p.companion?.turn,q).toEqual({intent:"connect",direct:true,cues:[],comfort:"tentative"});
      expect(guide(p)).toContain("Leave the feeling");
      expect(companionEpisodeAllowed(authored("check",1,q),{...speaker,content:q})).toBe(false);
    }
    for(const q of [privateTears,"I got promoted and hid in the stairwell to sob.",
      "I got the fellowship. I wish Dad could have seen this.","I’m relieved. I wish I could tell Mum.",
      "I’m happy and crying.","I got the job. I cried all the way home.",
      "I passed my interview. I wish I could call my dad one more time."]) {
      const p=await f.recall(q,at(3),owner);
      expect(p.companion?.response.posture,q).toBe("mixed");
      expect(p.companion?.turn.contrasting).toBeUndefined();
      expect(p.companion?.turn.cues.every(c=>c==="joy" || c==="relief")).toBe(true);
      expect(p.agent_context).toContain("open");
      expect(p.agent_context!+guide(p)).not.toMatch(/both feelings|Share the delight|death|grief/);
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      expect((await f.recall(q,at(3),{...owner,token_budget:p.tokens_used-1})).agent_context).toBe("");
    }
    for(const q of ["I'm crying because of the smoke.","I can't stop crying after cutting onions.",
      "I’m crying because my allergies are acting up.","I’m crying because smoke got into my eyes.",
      "I cried because I got shampoo in my eyes.","I’m tearing up the old letters.","I went outside to cry wolf.",
      "I’m sobbing with laughter.","I went outside to cry in the scene.","My sister went to her room to cry."])
      expect((await f.state(q,at(3),owner)).response.posture,q).not.toBe("comfort");
    expect((await f.state("I’m crying because the smoke destroyed our house.",at(3),owner)).turn.comfort).toBe("tentative");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally {f.store.close();}
});

test("current requests, safety and privacy lead even after a standing request to celebrate",async()=>{
  const f=companionFixture();
  try {
    const content="When I get good news, please celebrate with me.";
    const rule=authored("cheer",1,content,"support_preference");
    expect(companionEpisodeAllowed(rule,{...speaker,content})).toBe(true);
    f.seed("cheer",at(1),content,rule);
    for(const q of ["I got the job.","I got the job. I'm crying with joy.","I got the job. My friend started crying.",
        "I got the job. I’m crying from the onions.","I got the job. I wish I could call Dad to confirm the booking."])
      expect((await f.state(q,at(3),owner)).response.posture,q).toBe("celebrate");
    for (const [tail,posture] of [["","mixed"],["Just listen.","listen"],["Please give me a hug.","comfort"],
        ["Help me draft a reply.","advise"],["Don't use my history.","respect_boundary"],
        ["I’m in danger.","safety"],["Goodbye.","let_go"]]) {
      const p=await f.recall(privateTears+" "+tail,at(3),owner);
      expect(p.companion?.response.posture,tail).toBe(posture);
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.agent_context!+guide(p)).not.toContain("Share their delight");
    }
    for(const q of [named+" Can you say something kind?",named+" I could use a hug."]) {
      const p=await f.recall(q,at(3),owner);
      expect(p.companion?.turn).toMatchObject({comfort:"requested",cues:["pride","grief"]});
      expect(p.companion?.response.posture).toBe("comfort");
      expect(guide(p)).not.toContain("both feelings");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});

test("earlier hurt and repair can shape pacing without assigning a feeling to tears",async()=>{
  const f=companionFixture();
  try {
    const seed=(id:string,day:number,content:string)=>{
      const decision=authored(id,day,content);
      expect(companionEpisodeAllowed(decision,{...speaker,content})).toBe(true);
      f.seed(id,at(day),content,decision);
    };
    // Deliver the later repair first. Earlier events remain private.
    seed("repair",12,"I forgive you for sharing my address. I trust you again.");
    seed("hurt",10,"You broke my trust by sharing my address.");
    for(let day=1;day<=8;day++) seed("old"+day,day,"I’m grieving. I feel vulnerable. I set down the amber thimble number "+day+".");
    for(const [day,pace] of [[9,"patient"],[11,"tentative"],[14,"gentle"],[1200,"open"]] as const) {
      const p=await f.recall(named,at(day),owner);
      expect(p.companion?.response.acknowledge_both).toBe(pace);
      const other=await f.recall(privateTears,at(day),owner);
      expect(other.companion?.response.posture).toBe("mixed");
      expect(other.companion?.response.acknowledge_both).toBeUndefined();
      expect(other.companion?.turn.cues).toEqual(["joy"]);
      expect(p.agent_context!+other.agent_context+guide(p)+guide(other)).not.toMatch(/thimble|address|vulnerable/);
    }
    for(const extra of [{withhold_history:true},{recent_context:[{role:"user",content:"I’m sharing my screen."}]},
        {conversation_scope:"thread",thread_id:"elsewhere",unverified_speaker:true,companion_details:false}]) {
      const p=await f.recall(privateTears,at(14),{...owner,...extra});
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(p.companion?.response.posture).toBe("mixed");
      if(!extra.thread_id) expect(p.retrieval.history_withheld).toBe(true);
    }
    f.remove("repair");
    expect((await f.state(named,at(14),owner)).response.acknowledge_both).toBe("tentative");
    f.remove("hurt");
    expect((await f.state(named,at(14),owner)).response.acknowledge_both).toBe("patient");
  } finally {f.store.close();}
});
