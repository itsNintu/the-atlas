// bun scripts/companion-sampling-eval.ts [seed]
// Test information loss from a bounded window. Compare the same simulation
// over every authored observation, the earlier date-only window, and live
// SQLite selection. The reference is a calculation, not human ground truth.
import assert from "node:assert/strict";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn } from "../src/companion-cues.ts";
import { historyFor, type Encounter } from "../src/companion-evidence.ts";
import { companionState, type CompanionState } from "../src/companion-state.ts";
import { conversationRead } from "../src/recall-conversation.ts";
import { now } from "../src/store.ts";
import { assistant, companionFixture } from "../tests/companion-fixture.ts";

const seed = Number(process.argv[2] ?? 264228);
assert(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32, "Use an unsigned 32-bit seed");
let value = seed;
const random = () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const pick = (lines: string[]) => lines[Math.floor(random() * lines.length)];
const stamp = (day: number, minute = 0) => new Date(Date.UTC(2025, 0, day, 12, minute)).toISOString();
const question = "How has our relationship changed?";
const turn = readTurn(question);
const bond = "I trust you. I love you. I’m grateful.";
const hurt = "You broke my trust. I’m angry with you.";
const repair = "I forgive you. We’re okay now.";
const complaints = [
  "You broke my trust.", "You let me down.", "You hurt me.", "I can't trust you.", "I hate you.",
  "I am angry with you.", "You disclosed something I told you in confidence.", "I no longer trust you.",
  "I feel hurt by you.", "I cannot trust you.", "I do not trust you.", "You ignored my boundaries.", "You betrayed my trust.",
];
const repairs = [
  "I forgive you.", "We are okay now.", "I accept your apology.", "I am ready to forgive you.",
  "I can trust you again.", "I want to make things right.", "We are good now.",
];
const affection = [
  "I trust you.", "I appreciate you.", "I feel safe with you.", "I love you.", "I am grateful.",
  "I feel close to you.", "I care about you.", "I can count on you.", bond,
];
const ambient = [
  "I am relieved.", "I am anxious.", "I am sad today.", "I am grateful for the quiet.", "I am angry at the weather.",
  "I am excited.", "I am curious about origami.", "I am worried about you.", "I'm hopeful.", "I'm proud of myself.",
  "I'm overwhelmed.", "I am grieving.", "I am angry today.", "I feel lonely.", "I'm curious about you.",
  "I am frustrated with my printer.", "I am excited about my move.", "I wonder why clouds glow at sunset.",
  "I feel grateful for this beautiful landscape.",
];

// Reproduce the old sampler over the known chronological series. Each event
// in this workload has a unique timestamp, one support and an independent root.
function dateWindow(series: Encounter[]) {
  if (series.length <= 64) return series;
  const descending = series.toReversed();
  const kept = descending.slice(0, 32), skipped = descending.slice(32, 65);
  const date = (item: Encounter) => item.source.occurred_at.slice(0, 10);
  let cursor = date(kept.at(-1)!);
  for (let i = 0; i < 8 && kept.length < 64; i++) {
    const page = descending.filter(e => date(e) < cursor).slice(0, 33);
    const days = new Map<string, number>();
    for (const e of page) {
      const count = days.get(date(e)) ?? 0;
      if (count < 4 && kept.length < 64) kept.push(e);
      else skipped.push(e);
      days.set(date(e), count + 1);
    }
    if (page.length <= 32) break;
    cursor = date(page.at(-1)!);
  }
  return [...new Set([...kept, ...skipped])].slice(0, 64)
    .sort((a, b) => a.source.occurred_at.localeCompare(b.source.occurred_at));
}

function compare(full: CompanionState, partial: CompanionState) {
  return {
    wrong_repair: Number(full.relationship.repair !== partial.relationship.repair),
    false_settled: Number(full.relationship.repair !== "settled" && partial.relationship.repair === "settled"),
    trust: Math.abs(full.relationship.trust - partial.relationship.trust),
    tension: Math.abs(full.relationship.tension - partial.relationship.tension),
    familiarity: Math.abs(full.relationship.familiarity - partial.relationship.familiarity),
    love: Math.abs(full.emotions.love - partial.emotions.love),
    valence: Math.abs(full.mood.valence - partial.mood.valence),
  };
}
type Delta = ReturnType<typeof compare>;
const results = new Map<string, Delta[]>();
const elapsed: number[] = [];
let episodes = 0;

function story() {
  const f = companionFixture();
  const all: Encounter[] = [];
  const add = (when: string, text: string, fromAssistant = false) => {
    const id = "event-" + all.length;
    const row = f.seed(id, when, text, {}, fromAssistant ? assistant : {});
    assert(companionEpisodeAllowed(row.decision, row.e), "Ineligible synthetic evidence");
    const role = fromAssistant ? "assistant" : "user";
    all.push({
      source: { memory_id: row.id, client_id: "story", event_id: id, revision: 1, role, occurred_at: when },
      cues: readTurn(text, role).cues, confidence: 0.9,
      directedThanks: !fromAssistant && text === "I appreciate you.",
    });
    episodes++;
  };
  const check = (group: string, when: string) => {
    const series = all.filter(x => x.source.occurred_at <= when);
    const project = (experiences: Encounter[]) =>
      companionState({ experiences, positions: [], principles: [], bounded: false }, turn, when);
    const full = project(series);
    const recordedAt = now(), workspace = f.actor.workspace_id;
    const started = performance.now();
    const { supported } = conversationRead(f.store, workspace, "wren", "home", recordedAt, true, false, false);
    const selected = historyFor(f.memory, f.actor, {
      workspace, validAt: when, recordedAt, agent: "wren", thread: "home", query: question, supported,
    }, false);
    const sampled = companionState(selected, turn, when);
    elapsed.push(performance.now() - started);
    const live = new Set(series.map(item => item.source.event_id));
    assert(selected.experiences.length <= 64);
    assert(selected.experiences.every(item => live.has(item.source.event_id)), "Ineligible source survived");
    for (const [method, snapshot] of [["dates", project(dateWindow(series))], ["indexed", sampled]] as const) {
      const key = group + "/" + method;
      if (!results.has(key)) results.set(key, []);
      results.get(key)!.push(compare(full, snapshot));
    }
  };
  return { f, add, all, check };
}

for (const fromAssistant of [false, true]) for (const activity of ["curious", "relational", "mixed", "alternating"]) {
  const { f, add, all, check } = story();
  try {
    f.store.transaction(() => {
      for (let i = 0; i < 20; i++) add(stamp(1 + i * 7), bond);
      add(stamp(142), hurt);
      if (activity === "alternating") {
        add(stamp(142, 1), repair);
        add(stamp(142, 2), hurt);
        add(stamp(142, 3), repair);
      }
      for (let i = 0; i < 700; i++) add(stamp(142, 4 + i),
        activity === "relational" ? pick(affection) : activity === "mixed" ? pick(ambient)
          : "I am curious about exhibit " + i + ".", fromAssistant);
    });
    for (const n of [20, 40, 43, 44, 64, 96, 127, 129, 190, 255, 257, 321, 512, 700]) check("burst", stamp(142, 3 + n));
    const [removed] = all.splice(all.findLastIndex(x => x.cues.includes("rupture")), 1);
    f.remove(removed.source.event_id);
    for (const n of [63, 75, 130, 300, 610]) check("after_forget", stamp(142, 3 + n));
  } finally { f.store.close(); }
}

for (const [profile, density] of Object.entries({ steady: 1, active: 3, heavy: 8, sparse: 0, gaps: 2 })) {
  const { f, add, check } = story();
  try {
    f.store.transaction(() => {
      for (let day = 1; day <= 730; day++) {
        let count = density ? Math.floor(random() * density * 2) + 1 : Number(random() < 0.3);
        if (profile === "gaps" && day % 120 > 72) count = 0;
        let offset = 0;
        if (day % 73 === 3 || day % 73 === 17 || day % 89 === 1) add(stamp(day, offset++), pick(complaints));
        if (day % 73 === 13 || day % 109 === 4) add(stamp(day, offset++), pick(repairs));
        if (day % 97 === 14) add(stamp(day, offset++), "I’m sorry for what I did.");
        for (let i = 0; i < count; i++) add(stamp(day, offset++), pick(random() < 0.09 ? affection : ambient), random() < 0.35);
      }
    });
    for (let day = 52; day <= 730; day += 6) check("two_years", stamp(day, 40));
  } finally { f.store.close(); }
}

const round = (n: number) => +n.toFixed(4);
function summarize(rows: Delta[]) {
  const total = (field: keyof Delta) => rows.reduce((sum, row) => sum + row[field], 0);
  const fields = ["trust", "tension", "familiarity", "love", "valence"] as const;
  return { checkpoints: rows.length, wrong_repair: total("wrong_repair"), false_settled: total("false_settled"),
    mean_absolute_error: Object.fromEntries(fields.map(field => [field, round(total(field) / rows.length)])) };
}
elapsed.sort((a, b) => a - b);
const percentile = (n: number) => round(elapsed[Math.ceil(elapsed.length * n) - 1]);
console.log(JSON.stringify({
  seed, episodes, projection_ms: { n: elapsed.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) },
  samples: Object.fromEntries([...results].map(([key, rows]) => [key, summarize(rows)])),
}, null, 2));
