import { expect, test } from "bun:test";
import { companionSeasons } from "../scripts/companion-agent-seasons.ts";
import { memoryTokens } from "../src/memory.ts";

test("sixteen months of changing plans, friendships and questions keep citations local to the answer",async()=>{
  const scenes=await companionSeasons("years");
  expect(scenes.length).toBe(60);
  let found=0, unexpected=0, complete=0, withheld=0;
  for(const row of scenes) {
    const keys=row.packed_sources, needed=row.expected_sources??[];
    expect(memoryTokens(row.agent_context)).toBe(row.tokens);
    expect(row.tokens).toBeLessThanOrEqual(220);
    expect(new Set(keys).size).toBe(keys.length);
    expect(row.agent_context).not.toContain(row.expected);
    expect(row.turn_instructions).not.toContain(row.expected);
    for (const id of keys) expect(row.source_messages).toContain(id);
    if (!needed.length) {
      expect(keys,row.label).toEqual([]);
      withheld++;
      continue;
    }
    const hits=needed.filter(id=>keys.includes(id)).length;
    found+=hits;
    unexpected+=keys.length-hits;
    if (hits===needed.length) complete++;
  }
  expect(withheld).toBe(16);
  expect(found).toBeGreaterThanOrEqual(34);
  expect(complete).toBeGreaterThanOrEqual(14);
  expect(unexpected).toBeLessThanOrEqual(1);
  const find=(scene:string)=>scenes.find(s=>s.label===scene)!.packed_sources;
  expect(find("A plan on paper").toSorted()).toEqual(["booklet","free","sister"]);
  expect(find("Choosing a spot").toSorted()).toEqual(["edge_lane","middle"]);
  expect(find("A fresh pair of eyes").toSorted()).toEqual(["caution","joint","margin"]);
},20_000);
