import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn } from "../src/companion-cues.ts";
import type { Encounter } from "../src/companion-evidence.ts";
import { companionState } from "../src/companion-state.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const check = "How are you feeling right now?";
const owner = { unverified_speaker:false, companion_details:true, token_budget:180 };
const stamp = (minutes: number) => new Date(Date.parse(at(120, 0)) + minutes * 60_000).toISOString();

test("a crowded change in tone leaves a slower blend after the short reaction passes", async () => {
  for (const direction of [1, -1]) {
    const f = companionFixture();
    try {
      // Two half-hour conversations. Deliver the second one first. One
      // ends at midnight and contains reports from both speakers.
      const text = ["I am grieving.", "I feel happy."];
      if (direction < 0) text.reverse();
      f.store.transaction(() => {
        for (const phase of [1, 0]) for (let i = 0; i < 32; i++) {
          const id = "photo-" + phase + "-" + i;
          const entry = f.seed(id, stamp((phase - 1) * 360 - i), text[phase] + " Here is photograph " + i + ".",
            {}, phase && i % 2 ? assistant : {});
          expect(companionEpisodeAllowed(entry.decision, entry.e)).toBe(true);
        }
      });
      const fresh = await f.recall(check, stamp(0), owner);
      const start = fresh.companion!;
      expect(start.grounding.independent_experiences).toBe(64);
      expect(direction * start.mood.shift).toBeGreaterThan(0.24);
      expect(fresh.agent_context).toContain(direction > 0 ? "toward warmth" : "toward concern");
      for (const minutes of [90, 180, 360, 540]) {
        const packet = await f.recall(check, stamp(minutes), owner);
        const state = packet.companion!;
        expect(state.mood.shift).toBeCloseTo(start.mood.shift * 2 ** (-minutes / 90), 2);
        expect(state.mood.overlap).toBeGreaterThan(0.18);
        expect(packet.agent_context).toContain("warmth and concern");
        if (minutes >= 360) expect(packet.agent_context).not.toContain("recent shift");
        expect(packet.agent_context).not.toMatch(/photo|grieving/);
        expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      }
      expect((await f.state(check, stamp(0), { ...owner, withhold_history:true })).mood.shift).toBe(0);
      f.store.transaction(() => {
        for (let i = 0; i < 32; i++) f.remove("photo-0-" + i);
      });
      expect((await f.state(check, stamp(0), owner)).mood).toMatchObject({ overlap:0, shift:0 });
    } finally { f.store.close(); }
  }
});

test("a shift through silence has the same half-life across repeated and simultaneous mixed experiences", () => {
  const turn = readTurn(check);
  const cues: Encounter["cues"][] = [
    ["joy"], ["grief"], ["gratitude", "vulnerability"], ["wonder", "hope", "sadness"],
    ["anxiety", "pride"], ["affection"], ["relief"], ["anger"], ["trust"], ["curiosity"],
  ];
  let seed = 9417503;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let sample = 0; sample < 512; sample++) {
    const experiences: Encounter[] = Array.from({length:2 + Math.floor(63 * random())}, (_, i) => ({
      source:{
        role:random() < 0.5 ? "assistant" as const : "user" as const,
        occurred_at:stamp(-15 * Math.floor(random() ** 3 * 288)), revision:1,
        memory_id:"m" + i, event_id:"e" + i, client_id:"story",
      },
      confidence:0.5 + 0.5 * random(), cues:cues[Math.floor(random() * cues.length)],
    })).sort((a, b) => a.source.occurred_at.localeCompare(b.source.occurred_at));
    const project = (elapsed: number) => companionState(
      {experiences, positions:[], principles:[], bounded:false}, turn, stamp(elapsed)).mood.shift;
    const before = project(0);
    for (const minutes of [45, 90, 270, 540]) {
      // Both readings are rounded to 0.001. The change can be positive,
      // negative or absent even when both feelings are still present.
      const error = Math.abs(project(minutes) - before * 2 ** (-minutes / 90));
      expect(error, "sample " + sample + " at " + minutes).toBeLessThan(0.001);
    }
  }
});
