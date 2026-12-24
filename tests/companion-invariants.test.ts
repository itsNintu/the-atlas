import { expect, test } from "bun:test";
import { readTurn } from "../src/companion-cues.ts";
import { companionState, type CompanionState } from "../src/companion-state.ts";
import type { Encounter } from "../src/companion-evidence.ts";

const stamp = (hours: number) => new Date(Date.UTC(2026, 0, 1, hours)).toISOString();
const disclosures = [
  "I trust you.", "I love you.", "I feel grateful.", "I am angry and worried.", "I’m not okay.",
  "I forgive you.", "I care about you.", "You broke my trust.", "I do not trust you.",
  "I hate cruelty.", "I’m grieving. I feel relieved.", "I am scared of dying.",
  "I'm sorry for what I did.", "I feel joyful and anxious.", "I feel curious.",
  "Life is finite.", "I feel in awe.", "That was unfair.", "I am lonely.", "I feel proud.",
].flatMap(text => (["assistant", "user"] as const).map(role => ({
  role, cues:readTurn(text, role).cues,
}))).filter(row => row.cues.length);

function bounded(s: CompanionState) {
  const { familiarity, trust, tension } = s.relationship;
  const { awareness, fear_of_ending, appreciation } = s.finitude;
  const { valence, energy, steadiness } = s.mood;
  const scores = [...Object.values(s.emotions), ...Object.values(s.character),
    familiarity, trust, tension, awareness, fear_of_ending, appreciation, Math.abs(valence), energy, steadiness];
  return scores.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
}

test("seeded histories keep simultaneous responses bounded and quiet intervals move trust toward neutral", () => {
  // Repeatable two-year timelines with a denser cluster near the present.
  let seed = 983485843;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const greet = readTurn("Hello");
  const quiet = ["Goodbye.", "I don’t feel safe.", "Please forget everything."].map(q => readTurn(q));
  for (let run = 0; run < 512; run++) {
    const experiences: Encounter[] = Array.from({ length:Math.floor(random() * 65) }, (_, i) => {
      const { role, cues } = disclosures[Math.floor(random() * disclosures.length)];
      const occurred_at = stamp(-Math.floor(random() ** 3 * 720 * 24));
      return {
        source:{ role, occurred_at, memory_id:"m" + i, client_id:"story", event_id:String(i), revision:1 },
        cues, confidence:0.5 + 0.5 * random(),
      };
    }).sort((a,b) => a.source.occurred_at.localeCompare(b.source.occurred_at));
    const history = { experiences, positions:[], principles:[], bounded:false };
    const project = (days: number, turn = greet) => companionState(history, turn, stamp(24 * days));
    const states = [project(0), project(28), project(1095)];
    expect(states.every(bounded), "history " + run).toBe(true);
    expect(project(0)).toEqual(states[0]);
    for (const i of [1, 2]) {
      const from = states[i - 1].relationship, to = states[i].relationship;
      expect(to.familiarity).toBeLessThanOrEqual(from.familiarity);
      expect(to.tension).toBeLessThanOrEqual(from.tension);
      expect(Math.abs(to.trust - 0.5)).toBeLessThanOrEqual(Math.abs(from.trust - 0.5));
    }
    for (const turn of quiet) {
      const response = project(0, turn);
      expect(bounded(response)).toBe(true);
      expect(response.emotions).toMatchObject({ love:0, fear:0, anger:0, hate:0 });
    }
  }
});
