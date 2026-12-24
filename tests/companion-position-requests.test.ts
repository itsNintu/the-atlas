import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

test("a shared subject can be an offer, a task, someone else's choice or an invitation",async()=>{
  const f=companionFixture();
  try {
    const topic="printing the safety instructions on both sides";
    const object="one sheet is easier to carry in the field";
    const prior=f.seed("format",at(1),"I favor "+topic+" because "+object+".",
      {subject:topic,predicate:"agent_favors",object},assistant);
    const opinions=async(query:string)=>(await f.state(query,at(7),{
      unverified_speaker:false,companion_details:true,
    })).opinions.flatMap(o=>o.basis.map(b=>b.source.memory_id));
    for (const line of [
      "Do you think you could send me the memo about X?",
      "Do you think you can confirm the rules for X?",
      "Would you mind first checking the cost of X?",
      "Do you want me to ask about X?",
      "Do you think the committee will vote for X?",
      "Do you think the supplier can handle X?",
      "Could you draft a letter asking what they make of X?",
      "Jay asked, “Are you on board with X?”",
    ]) expect(await opinions(line.replace("X",topic)),line).toEqual([]);
    const questions=[
      "Are you on board with X?", "What do you make of X?", "Would you recommend X?",
      "Would you mind telling me your own view on X?", "Do you think you could tell me what you think of X?",
      "Should we be X?", "How would you rate the idea of X?",
    ];
    for (const line of questions) expect(await opinions(line.replace("X",topic)),line).toEqual([prior.id]);
    f.remove("format");
    for (const line of questions) expect(await opinions(line.replace("X",topic)),line).toEqual([]);
  } finally { f.store.close(); }
});
