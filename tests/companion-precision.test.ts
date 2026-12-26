import { expect, test } from "bun:test";
import { precisionChallenge } from "../scripts/companion-precision.ts";

test("nearby accounts cannot substitute for missing or withdrawn evidence", async () => {
  const report=await precisionChallenge();
  expect(report.questions).toBe(472);
  for (const [kind,score] of Object.entries(report.grades)) {
    expect(score.unwanted,kind).toBe(0);
    expect(score.missed_facts,kind).toBe(0);
    if (kind==="useful") expect(score.exact).toBeGreaterThanOrEqual(89);
    else expect(score.exact,kind).toBe(score.count);
  }
  expect(report.withdrawal).toMatchObject({
    questions:96, with_neighbor:0, absent:0, deleted:0, historical:0, errors:[],
  });
  expect(report.withdrawal?.with_target).toBeGreaterThanOrEqual(85);
},30_000);
