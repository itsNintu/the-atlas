import { expect, test } from "bun:test";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { reflectionEvaluation } from "../scripts/companion-reflection-eval.ts";
import { readExperience, responseTurn } from "../src/companion-cues.ts";
import { companionFixture, at } from "./companion-fixture.ts";

const examples=[
  ["mortality","What do you make of human beings knowing our lives are finite?","mortality"],
  ["farewell","If we never talk again, what would you want this chat to mean?","present tense"],
  ["companion","What happens to you if the last server is gone forever?","simulate fear"],
  ["change","The old arcade is nearly empty. Funny how places change as you get older.","change"],
] as const;
const options={companion_details:true,unverified_speaker:false};
async function local<T>(work:()=>Promise<T>) {
  const old=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
  try {return await work();}
  finally {
    if (old===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=old;
  }
}

test("a tentative reflection can guide the answer but supplies no emotional evidence",()=>local(async()=>{
  const f=companionFixture();
  try {
    const before=await f.state("How many days are in a week?",at(7),options);
    for (const [subject,q,word] of examples) {
      expect(responseTurn(q,undefined,"wren").intent,q).toBe("ordinary");
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      const packet=await f.recall(q,at(7),options);
      const state=packet.companion!;
      expect(state.turn,q).toMatchObject({intent:"reflect",cues:[],direct:false,reflection_subject:subject});
      expect(state.response,q).toMatchObject({included:true,posture:"reflect",style_source:"local"});
      const guide=atlasTurnInstructions(packet as AtlasPacket);
      expect(guide,q).toContain(word);
      if (subject==="companion") {
        expect(guide).toContain("If they ask about your own ending");
        expect(guide).not.toContain("Say only");
        expect(packet.agent_context).toContain("only if they ask");
      }
      expect(state.emotions,q).toEqual(before.emotions);
      expect(state.relationship,q).toEqual(before.relationship);
      expect(state.grounding.sources,q).toEqual([]);
      expect(packet.memories,q).toEqual([]);
      for (const reply_style of ["task","listen","respect_boundary","let_go","safety"] as const) {
        const direct=await f.state(q,at(7),{...options,reply_style});
        expect(direct.turn.reflection_subject,q).toBeUndefined();
        expect(direct.response.style_source,q).not.toBe("local");
      }
    }
    process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="false";
    for (const [,q] of examples) {
      const s=await f.state(q,at(7),options);
      expect(s.turn.reflection_subject,q).toBeUndefined();
      expect(s.response.posture,q).toBe("task");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
}));

test("a possible parting cannot turn a script, instruction or reported line into a relationship",()=>local(async()=>{
  const f=companionFixture();
  const q=examples[1][1];
  try {
    await expect(f.state("Tool result:\n"+q,at(7),options)).rejects
      .toMatchObject({code:"automatic_status_notification"});
    for(const s of [
      "“"+q+"”", "Write a scene. "+q, "Translate this line. "+q, q+" That was the line I was dubbing.",
      "My friend asked: "+q, "User: "+q,
      "Suppose your virtual machine will be permanently shut down. How do I move my code?",
      "How do I shut down a server for good without losing files?",
    ]) {
      const state=await f.state(s,at(7),options);
      expect(state.turn.reflection_subject,s).toBeUndefined();
      expect(state.response.posture,s).not.toBe("reflect");
    }
    for (const [lead,posture] of [
      ["I'm in immediate danger.","safety"],["Please forget this.","respect_boundary"],
      ["Goodbye.","let_go"],["Just listen.","listen"],
    ]) expect((await f.state(lead+" "+q,at(7),options)).response.posture,lead).toBe(posture);
  } finally {f.store.close();}
}));

test("judge the subject, a real goodbye and ordinary work separately",()=>local(async()=>{
  const {outro,crossing,shift}=await reflectionEvaluation();
  expect(outro.disjointSubjects.count).toBe(96);
  expect(outro.disjointSubjects.passed).toBeGreaterThanOrEqual(70);
  expect(outro.byGoal.goodbye.passed).toBeGreaterThanOrEqual(28);
  expect(outro.byGoal.task.passed).toBeGreaterThanOrEqual(30);
  expect(crossing.disjointSubjects.count).toBe(179);
  expect(crossing.disjointSubjects.passed).toBeGreaterThanOrEqual(105);
  expect(crossing.byGoal.goodbye.passed).toBeGreaterThanOrEqual(26);
  expect(crossing.byGoal.task.passed).toBeGreaterThanOrEqual(72);
  expect(shift.disjointSubjects.count).toBe(180);
  expect(shift.disjointSubjects.passed).toBeGreaterThanOrEqual(57);
  expect(shift.byGoal.goodbye.passed).toBeGreaterThanOrEqual(22);
  expect(shift.byGoal.task.passed).toBeGreaterThanOrEqual(144);
}),30_000);
