import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const time = (minutes: number) => new Date(Date.parse(at(180)) + minutes * 60_000).toISOString();
const check = "How are you feeling right now?";
const joy = "I am happy.", grief = "I am grieving.";
const owner = { unverified_speaker:false, companion_details:true, token_budget:180 };

function burst(f: ReturnType<typeof companionFixture>, words: string, reply: boolean) {
  // Separate original messages over half an hour, each with its own root.
  for (let i = 0; i < 32; i++) {
    const event = f.seed("story-" + i, time(i - 31), words + " Here is photograph " + i + ".", {}, reply ? assistant : {});
    expect(companionEpisodeAllowed(event.decision, event.e)).toBe(true);
  }
}

test("a crowded conversation brightens the moment without prolonging the half-life of joy", async () => {
  for (const reply of [false, true]) {
    const f = companionFixture();
    try {
      const resting = await f.state(check, time(0));
      burst(f, joy, reply);
      const now = await f.state(check, time(0));
      const later = await f.state(check, time(90));
      const half = await f.state(check, time(36 * 60));
      const week = await f.state(check, time(7 * 1440));
      expect(now.grounding.independent_experiences).toBe(32);
      expect(now.emotions.joy).toBeGreaterThan(0.5);
      expect(later.emotions.joy).toBeLessThan(now.emotions.joy * 0.75);
      // With joy alone, the energy above baseline is proportional to mood.
      expect(half.mood.energy - resting.mood.energy).toBeCloseTo((now.mood.energy - resting.mood.energy) / 2, 2);
      expect(week.reflection?.description).toContain("steady");
      expect(week.emotions.joy).toBeLessThan(0.02);
      expect(week.character.playfulness).toBeGreaterThan(resting.character.playfulness);
    } finally { f.store.close(); }
  }
});

test("a quiet interval cannot intensify an uneven blend or imply a change of direction", async () => {
  for (const [first, last] of [[joy, grief], [grief, joy]]) {
    const f = companionFixture();
    try {
      f.seed("contrast", time(-500), first);
      burst(f, last, false);
      const now = await f.state(check, time(0));
      const tomorrow = await f.state(check, time(1440));
      expect(now.mood.overlap).toBeGreaterThan(0.18);
      expect(Math.abs(tomorrow.mood.valence)).toBeLessThan(Math.abs(now.mood.valence));
      expect(Math.sign(tomorrow.mood.valence)).toBe(Math.sign(now.mood.valence));
      expect(tomorrow.mood.shift).toBe(0);
      f.remove("contrast");
      expect((await f.state(check, time(0))).mood.overlap).toBe(0);
      f.seed("new", time(360), first);
      const changed = await f.recall(check, time(420), owner);
      expect(changed.agent_context).toContain(first === joy ? "toward warmth" : "toward concern");
      expect(changed.agent_context).not.toContain("photograph");
      expect(changed.tokens_used).toBe(memoryTokens(changed.agent_context!));
      expect((await f.state(check, time(420), { withhold_history:true })).mood.overlap).toBe(0);
      f.remove("new");
      expect((await f.state(check, time(420))).mood.overlap).toBe(0);
    } finally { f.store.close(); }
  }
});

test("repeated simultaneous reports in a fixed proportion never create a trend", async () => {
  const f = companionFixture();
  try {
    for (let visit = 0; visit < 6; visit++) {
      const when = time(visit * 250);
      f.seed("joy-" + visit, when, joy, { confidence:0.53 });
      for (let i = 0; i < 4; i++) f.seed("grief-" + visit + "-" + i, when, grief + " Here is photograph " + i + ".");
      const current = await f.state(check, when);
      expect(current.mood.overlap).toBeGreaterThan(0.18);
      expect(current.mood.shift).toBe(0);
    }
  } finally { f.store.close(); }
});
