import {expect,test} from "bun:test";
import {dialogueChallenge} from "../scripts/companion-dialogue-challenge.ts";

// Exercise read, selection and packing, including turns with a history.
// These are development floors. See the CLI's per-goal results for misses.
test("local English reply guidance improves transfer without interrupting routine work",async()=>{
  const old=process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="true";
  try {
    const {history,new_speaker,paired,texting,ordinary,voices,requests,field,kindness,harbor}=await dialogueChallenge();
    expect(history.missed).toEqual([]);
    for (const [suite,minimum,tasks] of [
      [new_speaker,165,48], [paired,185,104], [texting,355,154], [ordinary,417,417],
      [voices,265,120], [requests,400,400], [field,138,16], [kindness,123,74], [harbor,182,110],
    ] as const) {
      expect(suite.total.passed).toBeGreaterThanOrEqual(minimum);
      expect(suite.byGoal.task.passed).toBeGreaterThanOrEqual(tasks);
      expect(suite.computed).toBe(0);
    }
    expect(texting.local).toBeGreaterThan(100);
    expect(voices.local).toBeGreaterThan(80);
    expect(ordinary.local).toBe(0);
    expect(requests.local).toBe(0);
    expect(field.byGoal.respect_boundary.passed).toBe(16);
    expect(field.byGoal.comfort.passed).toBe(16);
    expect(kindness.byGoal.comfort.passed).toBeGreaterThanOrEqual(49);
    expect(harbor.byGoal.appreciate.passed).toBeGreaterThanOrEqual(29);
    expect(harbor.byGoal.comfort.passed).toBeGreaterThanOrEqual(39);
  } finally {
    if(old===undefined) delete process.env.THE_ATLAS_COMPANION_LOCAL_STYLE;
    else process.env.THE_ATLAS_COMPANION_LOCAL_STYLE=old;
  }
},60_000);
