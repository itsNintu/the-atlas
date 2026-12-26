import {expect,test} from "bun:test";
import {atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {examplePacket} from "../scripts/companion-python-guidance.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const direct={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const cases=[
  ["Can you make a habit of asking what I'm proudest of when I share good news?",
   "ask_achievement","I withdraw my request for asking me what I'm proudest of when I share good news.",/which part of the achievement/,
   ["I won the contest!","I got promoted!","I passed my final exam.","I got the job!","I beat my personal best in swimming."],
   ["Good news, my brother got the job!", "My son just won. I'm so proud of him!", "I'm really happy!",
    "I got a promotion code.","I won the race last year.", "I got the assignment.", "I got the job description.",
    "I hope I get the job.","I got promoted. They took it back.", "I didn't win the tournament.", "They promoted me. I'm sad about it."]],
  ["Whenever I tell you about a setback, ask me what still feels doable.",
   "ask_doable","I withdraw my request for asking me what still feels doable when I tell you about a setback.",/what still feels doable/,
   ["I hit a setback.", "I had another setback today.", "I didn't make the team.", "I didn't get the job. I'm upset."],
   ["My brother had a setback.","The project had a setback.","I am sad.","I had a setback last year.",
    "Did I have a setback?","I almost had a setback.","I got the job.", "I didn't get the job. What should I do?"]],
] as const;

for(const [source,style,withdrawal,instruction,turns,foils] of cases) {
  test("ask one requested question after the owner's own report — "+style,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const {decision,e}=f.seed("ask",at(1),source,direct);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(isAtlasReplyStyle(style)).toBe(false);
      const read=async(q:string,extra={})=>f.recall(q,at(8),{...owner,...extra});
      for(const q of turns) {
        const packet=await read(q);
        expect(packet.companion?.response,q).toMatchObject({preference:{style,source:{event_id:"ask",role:"user"}},posture:"ask_first"});
        expect(atlasTurnInstructions(packet as AtlasPacket),q).toMatch(instruction);
        expect(packet.agent_context).not.toContain(source);
      }
      for(const q of [...foils,turns[0]+" Please just listen.",turns[0]+" No questions today.",
          "She wrote “"+turns[0]+"”","Imagine I said "+turns[0],"I'm in immediate danger. "+turns[0]]) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(atlasTurnInstructions(p as AtlasPacket),q).not.toMatch(instruction);
      }
      for(const o of [{companion_details:false},{withhold_history:true},{reply_style:"task"},{token_budget:1}])
        expect((await read(turns[0],o)).companion?.response.preference).toBeUndefined();
      expect(parseSupport(withdrawal)).toMatchObject({withdrawn:true,withdraws:style});
      f.event("cancel",withdrawal,at(2));
      expect(await f.worker.runOnce()).toBe(true);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect((await read(turns[0])).companion?.response.preference).toBeUndefined();
      f.remove("cancel");
      expect((await read(turns[0])).companion?.response.preference?.style).toBe(style);
      f.remove("ask");
      expect((await read(turns[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
  test("a remembered question cannot change a different task or speak for somebody else — "+style,()=>{
    for(const posture of ["listen","independent_view","advise","respect_boundary","safety","let_go"]) {
      const p=examplePacket(posture,{preference:{style,source:{role:"user"}}});
      expect(atlasTurnInstructions(p)).not.toMatch(instruction);
    }
    for(const text of [source+" Just this time.",source+" I take that back.","“"+source+"”","My friend said "+source,
        "Rewrite this. "+source,source+" Don't save it."])
      expect(parseSupport(text),text).toBeUndefined();
  });
}

test("a specific setback takes priority and cannot expose a withdrawn question",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    f.seed("all",at(1),cases[1][0],direct);
    const specific="Whenever I don't make the team, listen first.";
    expect(parseSupport(specific)).toMatchObject({style:"listen",topic:"the team"});
    expect(parseSupport("If I don't make the team, listen first.")).toBeUndefined();
    f.seed("team",at(2),specific,direct);
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    expect(await read("I didn't make the team.")).toBe("team");
    expect(await read("I didn't get the part.")).toBe("all");
    f.event("cancel","I withdraw my request for when I don't make the team.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read("I didn't make the team.")).toBeUndefined();
    expect(await read("I didn't get the part.")).toBe("all");
  } finally {f.store.close()}
});
