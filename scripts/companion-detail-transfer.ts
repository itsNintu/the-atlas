// bun --no-env-file scripts/companion-detail-transfer.ts [--details] [--reader=/absolute/path.sock [--wait-ms=120]]
// Five protected owner reads per question. Only the mixed and withdrawn
// reads share a store. No real history, extraction provider or answer model.
import assert from "node:assert/strict";
import type { Reader } from "../src/companion-reader.ts";
import { localReader } from "../src/local-reader.ts";
import { measureReader, readerReport } from "./companion-reader-metrics.ts";
import { runStory, type TransferScene } from "./companion-agent-transfer.ts";
import { evidenceScore } from "./companion-longitudinal.ts";
import { detailCases, type DetailCase } from "./fixtures/companion-detail-transfer.ts";

const sources = ["direct", "partial", "lookalike"] as const;
const stages = [...sources, "mixed", "withdrawn"] as const;
type Source = typeof sources[number];
type Stage = typeof stages[number];
type Read = TransferScene & {
  id: string;
  question: DetailCase["question"];
  stage: Stage;
  answer_present: boolean;
  all_admitted: boolean;
};

const digest = Bun.SHA256.hash(JSON.stringify(detailCases), "hex");
function validate() {
  assert.equal(digest, "1e947c7b2e1993a436d3d869e454aa700d75f8d5c00bf55ffea1e7397d7e5c41",
    "Frozen detail cases changed");
  assert.equal(detailCases.length, 49);
  const seen = new Set<string>();
  for (const c of detailCases) {
    for (const text of [c.id, c.query, ...sources.map(key => c[key])]) {
      assert(text.trim() && !seen.has(text), "Duplicate or empty fixture field in " + c.id);
      seen.add(text);
    }
    assert(c.answer.trim() && c.direct.includes(c.answer), "Missing answer in " + c.id);
    for (const text of [c.query, c.partial, c.lookalike])
      assert(!text.toLowerCase().includes(c.answer.toLowerCase()), "Answer in control for " + c.id);
  }
}

export async function detailTransfer(reader?: Reader) {
  validate();
  const reads: Read[] = [];
  for (const [index, c] of detailCases.entries()) {
    // Vary which account is the newest. Keep each date fixed across that
    // question's four stores, even when the direct account is inserted last.
    const daysAgo = (key: Source) => 4 + (index + sources.indexOf(key)) % 3;
    const declined = new Set<string>();
    for (const setup of [...sources, "mixed"] as const) {
      const keys: Source[] = setup === "mixed" ? ["partial", "lookalike", "direct"] : [setup];
      const rows = await runStory("incident-" + index, async ({add, ask, forget}) => {
        for (const key of keys) await add(key, daysAgo(key), c[key], {predicate: "personal_moment"});
        const check = (stage: Stage) => {
          const positive = stage === "direct" || stage === "mixed";
          return ask(c.id + "/" + stage, c.query, positive ? c.answer : "Detail unknown.",
            true, undefined, positive ? ["direct"] : []);
        };
        await check(setup);
        if (setup === "mixed") {
          await forget("direct");
          await check("withdrawn");
        }
      }, false, undefined, reader);
      assert.equal(rows.length, setup === "mixed" ? 2 : 1);
      if (setup !== "mixed" && rows[0].skipped_sources?.includes(setup)) declined.add(setup);

      for (const [i, row] of rows.entries()) {
        const stage = i === 0 ? setup : "withdrawn";
        const live = keys.filter(key => stage !== "withdrawn" || key !== "direct");
        assert.deepEqual(row.skipped_sources, live.filter(key => declined.has(key)),
          "Inconsistent admission across stores in " + row.label);
        assert(!row.packed_sources_partial && row.tokens <= 220, row.label);
        for (const key of row.source_messages)
          assert(live.some(s => s === key) && !declined.has(key), "Unavailable citation in " + row.label);
        // This marker checks the host text separately. Only typed source IDs
        // determine retrieval. An answer fragment alone cannot earn credit.
        const answer_present = row.agent_context.toLowerCase().includes(c.answer.toLowerCase());
        if (stage === "withdrawn") {
          assert(!row.packed_sources.includes("direct"), "Withdrawn source in " + row.label);
          assert(!answer_present && !row.agent_context.includes(c.direct), "Withdrawn text in " + row.label);
        }
        reads.push({...row, id: c.id, question: c.question, stage, answer_present,
          // A withdrawal probe needs a previously admitted target as well as
          // both surviving controls, even though the target is now absent.
          all_admitted: keys.every(key => !declined.has(key))});
      }
    }
  }
  return reads;
}

function tally(rows: Read[]) {
  const score = evidenceScore(rows);
  return {
    reads: score.questions, retrieved: score.retrieved, exact: score.exact_positive,
    exact_with_answer: rows.filter(r => r.answer_present && r.packed_sources.length === 1 &&
      r.packed_sources[0] === "direct").length,
    empty_positive: rows.filter(r => r.expected_sources!.length && !r.packed_sources.length).length,
    negatives: score.negative, abstained: score.abstained, extra_sources: score.extra,
    partial_selected: rows.filter(r => r.packed_sources.includes("partial")).length,
    lookalike_selected: rows.filter(r => r.packed_sources.includes("lookalike")).length,
    reads_with_extras: rows.filter(r => r.packed_sources.some(key => !r.expected_sources!.includes(key))).length,
  };
}

export function detailScores(reads: Read[]) {
  assert.equal(reads.length, detailCases.length * stages.length);
  const group = (stage: Stage) => reads.filter(r => r.stage === stage);
  const mixed = group("mixed");
  const after = group("withdrawn");
  const before = new Map(mixed.map(row => [row.id, row]));
  const observed = after.filter(r => before.get(r.id)!.packed_sources.includes("direct"));
  return {
    fixture_sha256: digest, questions: detailCases.length, reads: reads.length, budget: 220,
    // Count each distinct account once, irrespective of repeated insertions.
    declined: Object.fromEntries(sources.map(key => [key, mixed.filter(r => r.skipped_sources!.includes(key)).length])),
    stages: Object.fromEntries(stages.map(stage => {
      const rows = group(stage);
      assert.equal(rows.length, detailCases.length);
      return [stage, {all: tally(rows), all_admitted: tally(rows.filter(r => r.all_admitted))}];
    })),
    withdrawals: {
      deleted: after.length,
      admitted_direct: mixed.filter(r => !r.skipped_sources!.includes("direct")).length,
      previously_packed: observed.length,
      substitutions_after_previous_hit: observed.filter(r => r.packed_sources.length).length,
      residual_citations: after.filter(r => r.source_messages.includes("direct")).length,
      residual_answers: after.filter(r => r.answer_present).length,
    },
  };
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const sockets = args.filter(arg => arg.startsWith("--reader="));
  const limits = args.filter(arg => /^--wait-ms=\d+$/.test(arg));
  const wait_ms = limits.length ? Number(limits[0].slice(10)) : 120;
  assert(args.length === new Set(args).size && sockets.length <= 1 && limits.length <= sockets.length &&
    wait_ms >= 1 && wait_ms <= 500 && args.every(arg => arg === "--details" || sockets.includes(arg) || limits.includes(arg)),
    "Expected --details and/or --reader=/absolute/path.sock with optional --wait-ms=1..500");
  const local = sockets.length ? localReader(sockets[0].slice("--reader=".length), wait_ms, () => true) : undefined;
  const run = local && measureReader(local);
  const rows = await detailTransfer(run?.reader);
  const reader = run ? readerReport(wait_ms, run.samples) : "off";
  const details = args.includes("--details") ? rows.map(({id, question, stage, packed_sources,
    expected_sources, skipped_sources, all_admitted, answer_present, tokens}) =>
    ({id, question, stage, packed_sources, expected_sources, skipped_sources, all_admitted, answer_present, tokens})) : undefined;
  console.log(JSON.stringify({...detailScores(rows), reader, details}, null, 2));
  if (reader !== "off" && !reader.complete) process.exitCode = 1;
}
