import { test,expect } from "bun:test";
import { companionTransfer } from "../scripts/companion-agent-transfer.ts";

test("community radio review preserves synthetic episode, speaker and withdrawal boundaries",async()=>{
  const scenes=await companionTransfer();
  const byName=new Map(scenes.map(s=>[s.label,s]));
  expect(byName.size).toBe(29);
  for (const row of scenes) {
    expect(row.scene).toBe(row.label);
    expect(row.query.trim()).toBeTruthy();
    expect(row.expected.trim()).toBeTruthy();
    expect(row.tokens).toBeLessThanOrEqual(220);
    expect(row.source_messages).not.toContain("private-office");
    expect(row.agent_context).not.toMatch(/lilac cabinet|short staffed|private-office/i);
  }
  expect(byName.get("Another place")!.agent_context).toContain("gray locker");
  expect(byName.get("No cues")!.agent_context).toContain("gray locker");
  expect(byName.get("No cues")!.packed_sources).toEqual(["recorder-new"]);
  expect(byName.get("No cues")!.agent_context).not.toMatch(/companion|simulation/i);
  const reading=byName.get("One of two events")!;
  const removed=byName.get("A feeling withdrawn")!;
  expect(reading.query).toBe(removed.query);
  expect(reading.agent_context).toContain("relief");
  expect(reading.agent_context).not.toMatch(/sadness|anxiety/);
  expect(removed.agent_context).not.toContain("relief");
  expect(removed.source_messages).not.toContain("reading");
  const mixed=byName.get("An inverse tradeoff")!;
  const revised=byName.get("After an objection is withdrawn")!;
  expect(mixed.query).toBe(revised.query);
  expect(mixed.agent_context).toContain("last-minute changes");
  expect(mixed.agent_context).toContain("tablet batteries die");
  expect(revised.agent_context).toContain("tablet batteries die");
  expect(revised.agent_context).not.toContain("last-minute changes");
  expect(revised.source_messages).not.toContain("paper-risk");
});
