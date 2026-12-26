import { expect, test } from "bun:test";
import { historyFor } from "../src/companion-evidence.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const ask="Have I made you more curious?";
const details={unverified_speaker:false,companion_details:true};
const curiosity="I'm curious about the piano.";
const cheer="I'm happy today.";

test("an assistant's long run of replies cannot erase four firsthand visits at the 64-row boundary",async()=>{
  const f=companionFixture();
  try {
    f.store.transaction(()=>{
      for (const day of [1,3,5,7]) f.seed("visit-"+day,at(day),curiosity);
      for (let i=1;i<=144;i++) f.seed("reply-"+i,at(i+7),cheer,{},assistant);
    });
    for (const n of [60,61,63,64,65,144]) {
      const when=at(n+7,13);
      const state=await f.state(ask,when,details);
      expect(state.grounding.window_full).toBe(n>60);
      expect(state.grounding.independent_experiences).toBe(64);
      expect(state.relationship.days_with_evidence).toBe(4);
      expect(state.reflection).toMatchObject({focus:"adaptation",comparison:{trait:"curiosity",encounters:4}});
      expect(state.reflection?.observations.map(o=>o.source.event_id)).toEqual(["visit-1","visit-7"]);
      expect((await f.state("Hello",when,details)).character).toEqual(state.character);
      expect(state.grounding.sources.at(-1)?.event_id).toBe("reply-"+n);
    }
    f.remove("visit-1");
    expect((await f.state(ask,at(152),details)).reflection).toMatchObject({comparison:{encounters:3}});
    f.remove("visit-3");
    f.remove("visit-5");
    expect((await f.state(ask,at(152),details)).reflection).not.toHaveProperty("comparison");
  } finally {f.store.close();}
});

test("firsthand closeness, concern and repair survive repeated assistant joy and respect the speaker",async()=>{
  const f=companionFixture();
  const view=()=>f.state("How has our relationship changed?",at(42));
  try {
    f.store.transaction(()=>{
      for (const day of [1,3,5,7]) f.seed("visit-"+day,at(day),"I value our relationship.");
      f.seed("hurt",at(8),"I feel dismissed by you.");
      f.seed("different",at(9),"I forgive you.",{},{author_id:"guest",thread_id:"away"});
      f.seed("off",at(9),"I forgive you.",{},{companion_curation:false});
      for(let i=0;i<128;i++) f.seed("reply-"+i,at(10,6*i),cheer,{},assistant);
    });
    const unresolved=await view();
    expect(unresolved.relationship.repair).toBe("unresolved");
    expect(unresolved.relationship.days_with_evidence).toBe(5);
    expect(unresolved.emotions.love).toBeGreaterThan(0);
    expect(unresolved.reflection?.observations.map(o=>o.source.event_id)).toContain("hurt");
    f.seed("repair",at(9),"I forgive you.");
    expect((await view()).relationship.repair).toBe("healing");
    f.remove("repair");
    expect(await view()).toEqual(unresolved);
    f.remove("hurt");
    expect((await view()).relationship.repair).toBe("settled");
  } finally {f.store.close();}
});

test("a crowded relationship history keeps the latest reactions and leaves room for other personal experiences",()=>{
  const f=companionFixture();
  try {
    f.store.transaction(()=>{
      for(let i=1;i<=31;i++) f.seed("history-"+i,at(i),
        i<=6?"You hurt me.":i<=12?"I forgive you.":i<=25?"I trust you.":"Thank you.");
      for(let i=32;i<=35;i++) f.seed("curious-"+i,at(i),curiosity);
      for(let i=36;i<=135;i++) f.seed("cheer-"+i,at(i),cheer,{},assistant);
    });
    const h=historyFor(f.memory,f.actor,{
      workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:"Hello",validAt:at(136),recordedAt:at(1000),
    },false);
    const ids=h.experiences.map(s=>s.source.event_id);
    expect(h.bounded).toBe(true);
    expect(ids).toHaveLength(64);
    expect(ids).toEqual(expect.arrayContaining(["history-6","history-7","history-25","history-31",
      "curious-32","curious-33","curious-34","curious-35"]));
    expect(ids.slice(-24)).toEqual(Array.from({length:24},(_,i)=>"cheer-"+(112+i)));
  } finally {f.store.close();}
});
