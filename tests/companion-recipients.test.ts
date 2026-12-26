import { expect, test } from "bun:test";
import { companionEpisodeAllowed, privateExcerpt } from "../src/companion-contract.ts";
import { readExperience } from "../src/companion-cues.ts";
import { thanksToCompanion } from "../src/companion-evidence.ts";
import type { Decision, MemoryInference } from "../src/inference.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const user={role:"user",author_id:"alex",agent_id:"wren"};
const owner={companion_details:true,unverified_speaker:false};
const question="How has our relationship changed?";
const breach="You broke my trust.";
const forgiveness="I forgive you.";
const gratitude="Wren, I appreciate your help.";
const experience=(object:string): Decision=>({
  kind:"episode",subject:"Speaker",predicate:"shared_experience",object,scope:"agent:wren",object_entity:false,
});
const allowed=(content:string,object=content)=>companionEpisodeAllowed(experience(object),{...user,content});

test("a relayed message keeps its recipient even if a decision drops the introduction",async()=>{
  const f=companionFixture();
  try {
    f.seed("breach",at(1),breach);
    const baseline=await f.state(question,at(12),owner);
    for(const [i,content] of [
      "Please tell my wife this. I forgive you.",
      "Could you tell my colleague this? I forgive you.",
      "Please pass this along to my husband. I forgive you.",
      "Wren, please forward this message to Suri. I forgive you.",
      "Can you send this to my brother? I forgive you.",
      "Please leave this message for my colleague. I forgive you.",
      "Will you let my spouse know this? I forgive you.",
      "I told my colleague Leila this. I forgive you.",
      "My husband told me this. I forgive you.",
      "I forgive you. That's what I told my husband.",
      "I forgive you. I texted my wife that.",
      "I forgive you. Could you pass that on to my colleague?",
    ].entries()) {
      expect(allowed(content),content).toBe(false);
      expect(allowed(content,forgiveness),content).toBe(false);
      expect(privateExcerpt(experience(forgiveness),{...user,content}),content).toBeNull();
      expect(readExperience(content,"user","wren").cues,content).toEqual([]);
      expect((await f.state(content,at(12),owner)).response.posture,content).toBe("task");
      // An older witness may predate the write check.
      const {id}=f.seed("past"+i,at(2+i),content,{object:forgiveness});
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",content,id);
    }
    const after=await f.state(question,at(12),owner);
    expect(after.relationship).toEqual(baseline.relationship);
    expect(after.grounding).toEqual(baseline.grounding);
    expect(after.reflection).toEqual(baseline.reflection);
  } finally {f.store.close();}
});

test("a separate task, direct disclosure or completed quotation leaves the speaker's own words available",()=>{
  for(const intro of [
    "Please tell me this.", "Could you tell my wife about the meeting?", "Please forward this file to Dad.",
    "I told my colleague the task was complete.", "My husband said “I’m worried.”", "I told her, “You hurt me!”",
    "I told my spouse this: “You hurt me.”", "Please send this to my colleague. “You did it!”",
    "Mom told Dad, «I trust you.»", 'I asked my brother, "Are you all right?"',
  ]) {
    const content=intro+" "+gratitude;
    expect(allowed(content,gratitude),content).toBe(true);
    expect(readExperience(content,"user","wren").cues,content).toEqual(["gratitude"]);
    expect(thanksToCompanion(content,"wren"),content).toBe(true);
  }
  for(const tail of [
    "That's what I told you.", "I told you that.", "I told my wife that the task was done.",
    "Please tell my colleague that we met.", "I told my husband that too.", "That's what I told my wife about you.",
  ]) expect(allowed(forgiveness+" "+tail,forgiveness),tail).toBe(true);
  for(const intro of ["Could you tell my wife this?", "Could you send this to Mum?", "Please relay this to Kai."]) {
    const content=intro+" "+forgiveness+" "+gratitude;
    expect(allowed(content,forgiveness),content).toBe(false);
    expect(allowed(content,gratitude),content).toBe(true);
    expect(allowed(content+" Please forget this.",gratitude),content).toBe(false);
  }
  for(const intro of ['She said “Look here.” and then', 'She said “Look here.','In my novel, “Aha!”',
    'He read “A letter”', 'She said “I trust you.” That was a quote from my novel. My script starts here:'])
    expect(allowed(intro+" "+gratitude,gratitude),intro).toBe(false);
});

test("the reply follows the addressed listener, including a change of addressee within one turn",async()=>{
  const f=companionFixture();
  try {
    f.seed("known",at(1),"I love you.");
    for(const complaint of ["Robin, you hurt me.","I'm angry at you, Robin.","You hurt me Dad.","Robin, I forgive you."]) {
      const aside=await f.recall(complaint,at(3),owner);
      expect(aside.agent_context,complaint).toBe("");
      expect(aside.companion?.grounding.sources,complaint).toEqual([]);
      for(const text of [complaint+" "+gratitude,gratitude+" "+complaint]) {
        const packet=await f.recall(text,at(3),owner);
        expect(packet.companion?.turn.cues,text).toEqual(["gratitude"]);
        expect(packet.companion?.response.posture,text).toBe("appreciate");
        expect(packet.agent_context,text).toContain("Receive the thanks");
        expect(allowed(text,gratitude),text).toBe(true);
        expect(allowed(text,complaint),text).toBe(false);
        expect(thanksToCompanion(text,"wren"),text).toBe(true);
        expect(thanksToCompanion(text,"robin"),text).toBe(false);
      }
    }
    const other="Robin, I appreciate your help. Wren, you hurt me.";
    const hurt=await f.state(other,at(3),owner);
    expect(hurt.turn.cues).toEqual(["rupture"]);
    expect(hurt.response.posture).toBe("accountability");
    expect(thanksToCompanion(other,"wren")).toBe(false);
    expect((await f.state(other+" Please forget this.")).response.posture).toBe("respect_boundary");
    expect((await f.state(other+" I'm in immediate danger.")).response.posture).toBe("safety");
    expect((await f.state("I’m angry with Robin.")).response.posture).toBe("steady");
    for(const who of ["Mom","Dad"]) {
      const ending="I love you, "+who+". The call ended.";
      const sadness="I love you, "+who+". I’m sad today.";
      expect((await f.state(ending)).turn.cues,ending).toEqual([]);
      expect((await f.state(sadness)).turn.cues,sadness).toEqual(["sadness"]);
    }
    for (const relay of ["I told my colleague this.", "My wife told me this."]) {
      const text=gratitude+" "+relay+" You hurt me.";
      expect(allowed(text,gratitude),text).toBe(true);
      expect(allowed(text,"You hurt me."),text).toBe(false);
      expect((await f.state(text)).turn.cues,text).toEqual(["gratitude"]);
    }
  } finally {f.store.close();}
});

test("a different recipient's reservation cannot overrule direct forgiveness, but the user's own reservation still can",async()=>{
  const f=companionFixture();
  try {
    f.seed("breach",at(1),breach);
    const gesture="Wren, I forgive you.";
    for(const [i,reservation] of [
      "Robin, I still don't trust you.", "I don't trust you yet, Robin.",
      "I still don't trust you.", "I don't trust you, though.", "Frankly, I don't trust you yet.",
      "I don't trust you, at all.", "I still don't trust you, one bit.", "Personally, I don't trust you yet.",
      "I'm not ready to trust you, Wren.", "The issue is still unresolved.",
    ].entries()) {
      const event="reply"+i;
      const {e,decision}=f.seed(event,at(2),gesture+" "+reservation,{object:gesture});
      expect(companionEpisodeAllowed(decision,e),reservation).toBe(true);
      const state=await f.state(question,at(3),owner);
      expect(state.relationship.repair,reservation).toBe(reservation.includes("Robin") ? "healing" : "unresolved");
      f.remove(event);
    }
  } finally {f.store.close();}
});

test("changing the recipient revises actual worker support, survives raw expiry and respects removal",async()=>{
  // Explicit synthetic decisions propose the same complete sentence on
  // every revision. Only its surrounding user-authored context changes.
  const fixture: MemoryInference={
    async curate({event}) {
      return {decisions:[{...experience(event.event_id==="issue" ? breach : forgiveness),
        evidence_event_ids:[event.event_id],valid_from:event.occurred_at,valid_to:null,importance:0.7,confidence:0.9}]};
    },
    async embed(){return {vectors:[],model:"disabled"};},
  };
  const f=companionFixture(":memory:",fixture);
  try {
    const write=async(event_id:string,content:string,revision=1)=>{
      const job=f.event(event_id,content,at(event_id==="issue"?1:2),{revision});
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job.job_id).status).toBe("succeeded");
    };
    const read=()=>f.state(question,at(4),owner);
    await write("issue",breach);
    const before=await read();
    await write("answer","Could you tell my wife this? "+forgiveness);
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(1);
    expect((await read()).relationship).toEqual(before.relationship);
    await write("answer","My wife said “I'm glad.” "+forgiveness,2);
    const changed=await read();
    expect(changed.relationship.repair).toBe("healing");
    expect(changed.grounding.sources.at(-1)).toMatchObject({event_id:"answer",revision:2});
    expect(JSON.stringify(changed)).not.toContain("wife");
    const guest=await f.state(question,at(4),{thread_id:"other",conversation_scope:"thread",unverified_speaker:true});
    expect(guest.grounding.sources).toEqual([]);
    await write("answer",forgiveness+" That's what I told my wife.",3);
    expect((await read()).relationship).toEqual(before.relationship);
    await write("answer",forgiveness,4);
    expect((await read()).relationship.repair).toBe("healing");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect((await read()).relationship.repair).toBe("healing");
    f.remove("answer",5);
    expect((await read()).relationship).toEqual(before.relationship);
  } finally {f.store.close();}
});
