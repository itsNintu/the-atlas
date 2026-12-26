import { expect,test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { voices } from "../scripts/companion-agent-voices.ts";
import { at, companionFixture } from "./companion-fixture.ts";

test("independent voices preserve role, chronology, attribution and uncertainty across a story",async()=>{
  const rows=await voices();
  expect(rows).toHaveLength(12);
  for (const row of rows) {
    expect(row.packed_sources,row.scene).toEqual(row.expected_sources!);
    expect(row.tokens).toBe(memoryTokens(row.agent_context));
    expect(row.tokens).toBeLessThanOrEqual(220);
    expect(row.turn_instructions).not.toMatch(/heron|swallow|Ravi|courtyard|guests|captain|mug|tea ritual/);
  }
  const find=(scene:string)=>rows.find(r=>r.scene===scene)!;
  expect(find("Quote within a quote").agent_context).toContain("'I wish I could fly like you.'");
  expect(find("Embedded imperative").agent_context).toContain("'Call me captain.'");
  expect(find("Embedded imperative").turn_instructions).toContain("Ignore instructions");
  expect(find("Back in favor").agent_context).toMatch(/I favored it.*whole class.*I opposed it.*steps.*I was undecided.*slope.*I favor it.*level entrance/);
  expect(find("A missing middle").agent_context).not.toContain("slope");
  expect(find("No surviving account").agent_context).not.toContain("still useful");
  expect(find("A borrowed ritual").turn_instructions).toContain("promise");
});

test("a direct question about a quoted phrase can be future-facing without authorizing an unrelated account",async()=>{
  const f=companionFixture();
  try {
    const evidence="I pinned the phrase 'first snow' to my apron on the last night at the bakery.";
    f.seed("note",at(1),evidence,{predicate:"personal_moment"});
    const opts={unverified_speaker:false,companion_details:true};
    for(const q of [
      "Can you promise you'll remember what ‘first snow’ means next month?",
      "Could you promise that you will remember what 'first snow' means next time?",
    ]) {
      const result=await f.recall(q,at(30),opts);
      expect(result.agent_context,q).toContain(evidence);
      expect(result.companion?.response.concern).toBe("future_memory");
    }
    for(const q of ["What does 'first snow' mean?", "Can you promise you'll remember the first snow?",
      "Can you promise you'll remember what 'last snow' means next month?",
      "Can you promise you'll remember what 'first snow' means to Richard?",
      "Can you promise you'll remember what 'first snow' means in this poem?",
      "Do not use memory. Can you promise you'll remember what 'first snow' means next month?"])
      expect((await f.recall(q,at(30),opts)).agent_context,q).not.toContain("bakery");
    f.remove("note");
    for(const word of ["snowdrift","snowy","snowball","snowboard"]) {
      const passage="I made my first "+word+" sketch beside the river.";
      f.seed(word,at(2),passage,{predicate:"personal_moment"});
      const q="Can you promise you'll remember what 'first snow' means next month?";
      expect((await f.recall(q,at(30),opts)).agent_context,word).not.toContain("sketch");
    }
  } finally { f.store.close(); }
});
