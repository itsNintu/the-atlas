import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { historyFor } from "../src/companion-evidence.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const question="How has our relationship changed?";
const details={unverified_speaker:false,companion_details:true};
const breach="You broke my trust by revealing my address.";
const repair="I forgive you for sharing my address.";
const connection=[
  "I trust you with my work.","I love you.","I feel safe with you.","I care about you.",
  "I love you. I trust you.","I'm fond of you.","I love you.","I trust you.","I care about you.",
  "I trust you. I love you.",
];

function story() {
  const f=companionFixture();
  function add(id:string,when:string,content:string) {
    const {e,decision}=f.seed(id,when,content);
    expect(companionEpisodeAllowed(decision,e),content).toBe(true);
  }
  return {...f,add};
}

test("a sixth incidental match at the 65th episode cannot restore closeness after a breach",async()=>{
  const f=story();
  const distractors=[
    "I'm proud that I broke my own record.", "I feel sad that my knee hurts.",
    "I am relieved that my ankle no longer hurts.", "I'm sad that my phone broke.",
    "I'm glad my tooth stopped hurting.", "I'm excited that the rain broke the drought.",
  ];
  try {
    f.store.transaction(()=>{
      for(const [i,text] of connection.entries()) f.add("visit-"+i,at(i+1),text);
      f.add("breach",at(11),breach);
      for(let i=0;i<53;i++) f.add("later-"+i,at(12+Math.floor(i/2),i%2?18:9),
        i%9===8 ? distractors[Math.floor(i/9)] : "I'm proud of finishing chapter "+i+".");
    });
    const before=await f.state("Hello",at(39),details);
    expect(before.grounding.window_full).toBe(false);
    expect(before.relationship.repair).toBe("unresolved");
    f.add("later-53",at(38,18),distractors[5]);
    const after=await f.state("Hello",at(39),details);
    expect(after.grounding.window_full).toBe(true);
    expect(after.grounding.independent_experiences).toBe(64);
    expect(after.relationship.trust).toBe(before.relationship.trust);
    expect(after.emotions.love).toBe(before.emotions.love);
    expect(after.relationship.repair).toBe("unresolved");
    expect(after.response.tone).toBe(before.response.tone);
    expect(after.response.tone).not.toMatch(/affectionate|playful/);
    const history=await f.recall(question,at(39),details);
    expect(history.companion?.reflection?.observations.map(o=>o.source.event_id)).toContain("breach");
    expect(JSON.stringify(history)).not.toMatch(/address|drought|tooth/);
  } finally { f.store.close(); }
});

test("crowded indexes preserve directed care, thanks, concerns and repairs under the same access and erasure rules",async()=>{
  const f=story();
  const read=()=>historyFor(f.memory,f.actor,{
    workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:question,
    validAt:at(44),recordedAt:at(1000),
  },false);
  try {
    f.store.transaction(()=>{
      for(const [i,text] of connection.entries()) f.add("visit-"+i,at(i+1),text);
      f.add("thanks",at(11),"I'm grateful for your help.");
      f.add("breach",at(12),breach);
      f.add("repair",at(13),repair);
      f.seed("visitor",at(13,14),repair,{},{author_id:"guest",thread_id:"away"});
      f.seed("opted-out",at(13,15),repair,{},{companion_curation:false});
      for(let i=0;i<240;i++) f.add("ambient-"+i,at(14+Math.floor(i/8),i%8),
        ["I'm proud that I broke record ", "I'm glad my friend apologized for mistake ",
          "I'm happy my friend finished chapter ", "I'm thankful for lesson "][i%4]+i+".");
    });
    const h=read();
    expect(h.bounded).toBe(true);
    expect(h.experiences.length).toBeLessThanOrEqual(64);
    const ids=h.experiences.map(e=>e.source.event_id);
    expect(ids).toEqual(expect.arrayContaining(["breach","repair","visit-0","visit-9"]));
    expect(ids).not.toContain("visitor");
    expect(ids).not.toContain("opted-out");
    expect(h.experiences.filter(e=>e.directedThanks).map(e=>e.source.event_id)).toEqual(["thanks"]);
    const state=()=>f.state(question,at(44),details);
    expect((await state()).relationship.repair).toBe("healing");
    f.remove("repair");
    expect((await state()).relationship.repair).toBe("unresolved");
    f.remove("breach");
    const settled=await state();
    expect(settled.relationship.repair).toBe("settled");
    expect(settled.emotions.love).toBeGreaterThan(.24);
    f.remove("thanks");
    expect(read().experiences.some(e=>e.directedThanks)).toBe(false);
  } finally { f.store.close(); }
});

test("many later expressions of trust neither manufacture nor displace earlier affection",async()=>{
  const f=story();
  try {
    f.store.transaction(()=>{
      for(let i=1;i<=10;i++) f.add("care-"+i,at(i),"I care about you.");
      for(let i=11;i<=75;i++) f.add("work-"+i,at(i),"I trust you with chapter "+i+".");
    });
    const greet=()=>f.state("Hello",at(76),details);
    const before=await greet();
    expect(before.grounding.window_full).toBe(true);
    expect(before.grounding.independent_experiences).toBeLessThanOrEqual(64);
    expect(before.emotions.love).toBeGreaterThan(.24);
    expect(before.response.tone).toContain("affectionate");
    for(let i=1;i<=10;i++) f.remove("care-"+i);
    const after=await greet();
    expect(after.relationship.trust).toBeGreaterThan(.8);
    expect(after.emotions.love).toBe(0);
    expect(after.response.tone).not.toContain("affectionate");
  } finally {f.store.close()}
});

test("a real repair can sit between unrelated apologies at both ends of the index",async()=>{
  const f=story();
  const ambient=(i:number)=>"I'm glad my sister apologized for mistake "+i+".";
  try {
    f.store.transaction(()=>{
      for(let i=0;i<8;i++) f.add("before-"+i,at(i+1),ambient(i));
      f.add("breach",at(9),breach);
      f.add("repair",at(10),repair);
      for(let i=0;i<120;i++) f.add("later-"+i,at(11+Math.floor(i/8),i%8),ambient(8+i));
    });
    const state=()=>f.state(question,at(26),details);
    const changed=await state();
    expect(changed.grounding.window_full).toBe(true);
    expect(changed.relationship.repair).toBe("healing");
    expect(changed.reflection?.observations.map(o=>o.source.event_id)).toEqual(["breach","repair"]);
    f.remove("repair");
    expect((await state()).relationship.repair).toBe("unresolved");
  } finally { f.store.close(); }
});
