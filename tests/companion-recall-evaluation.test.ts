import { expect, test } from "bun:test";
import { evaluateCompanion } from "../scripts/companion-recall-bench.ts";

test("ranked companion recall preserves source, speaker, lifecycle and abstention across repeated conversations", async () => {
  const { results } = await evaluateCompanion(640, 1);
  const { score, groups, latency_ms, setup } = results;
  expect(setup.memories).toBeGreaterThan(640);
  expect(setup.threads).toBeGreaterThan(50);
  expect(setup.distinct_queries).toBeGreaterThanOrEqual(90);
  expect(setup.recalls).toBe(2 * score.cases);
  expect(score.cases).toBe(groups.facts.cases + groups.opinions.cases);
  expect(score.answerable + score.unanswerable).toBe(score.cases);
  expect(score.changed_rankings).toBe(0);
  expect(score.changed_packets).toBe(0);
  for (const timing of [latency_ms.first_pass, latency_ms.warm, latency_ms.warm_projection]) {
    expect(timing.n).toBe(score.cases);
    expect(timing.p99).toBeGreaterThanOrEqual(timing.p95);
    expect(timing.p95).toBeGreaterThanOrEqual(timing.p50);
  }
  // Judge each scenario including all required labels, rejected facts,
  // historical qualifications and the assistant's model-visible position.
  for (const group of [groups.baseline, groups.variations, groups.constrained, groups.perspectives]) {
    expect(group.exact, JSON.stringify(results.misses)).toBe(group.cases);
  }
  expect(groups.transfer.cases).toBe(16);
  expect(groups.transfer.exact, JSON.stringify(results.misses)).toBe(groups.transfer.cases);
}, 60_000);

test("a typed stance without budget for its reasons does not count as model-visible retrieval", async () => {
  const { results, rows } = await evaluateCompanion(0, 1, 32);
  expect(rows.every(row => row.tokens <= 32)).toBe(true);
  expect(rows.find(row => row.id === "counterargument")).toMatchObject({
    order: [], view: "absent", omitted_views: 1, qualified: false, exact: false,
    missing: ["concert-for", "concert-against"],
  });
  expect(rows.find(row => row.id === "disagreement")).toMatchObject({
    view: "absent", omitted_views: 1, missing: ["train-for"], exact: false,
  });
  expect(results.groups.opinions.retrieved).toBeLessThan(results.groups.opinions.required);
  expect(results.misses.some(m => m.id === "counterargument")).toBe(true);
}, 60_000);
