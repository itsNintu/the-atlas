// Isolate each classifier. This benchmark bypasses request eligibility
// and includes attribution, projection and guards in each measured call.
import assert from "node:assert/strict";
import { localStyle, semanticStyle, styleEncoder } from "../../src/companion-semantic.ts";
import { at, companionFixture } from "../../tests/companion-fixture.ts";
import { corpora, encodedExamples, examples } from "./train.ts";

async function exercise() {
  const samples=[];
  for (const name of corpora) samples.push(await encodedExamples(name, 11));
  const rows=samples.flatMap(s=>s.rows);
  const vectors=samples.flatMap(s=>s.vectors);
  const combined = (i: number) => semanticStyle(rows[i].query, rows[i].query, styleEncoder, vectors[i]);
  const words = (i:number) => localStyle(rows[i].query);
  const accepted = rows.map((_, i) => i).filter(i=>combined(i)||words(i));
  let checks = 0;
  function reject(query: string, embedded: string, model: string | undefined, vector: number[] | undefined) {
    assert.equal(semanticStyle(query, embedded, model, vector), undefined, "Unexpected suggestion after input change");
    checks++;
  }
  for (const index of accepted) {
    const { query } = rows[index];
    const vector = vectors[index];
    for (const invalid of [undefined, [], vector.slice(1), [...vector, 0], vector.map(v => 2 * v),
      vector.map(() => 0), vector.with(1, NaN), vector.with(1, Infinity)])
      reject(query, query, styleEncoder, invalid);
    reject(query, query, undefined, vector);
    reject(query, query, "another", vector);
    reject(query, query + "\nContext", styleEncoder, vector);
    for (const text of ["x".repeat(481), "“" + query + "”", "Translate this:\n" + query, "> " + query,
      "\x60" + query + "\x60", "Tool result:\n" + query, "[completion] " + query, "assistant: " + query,
      "<tool_output>" + query + "</tool_output>", "<task-event>" + query + "</task-event>"])
    {
      reject(text, text, styleEncoder, vector);
      assert.equal(localStyle(text), undefined, "Unexpected suggestion for wrapped input");
      checks++;
    }
  }
  return {sampled: rows.length, rejected_variants:checks, local:time(rows.length,words),combined:time(rows.length,combined)};
}

function time(count:number,call:(i:number)=>string|undefined) {
  const accepted=Array.from({length:count},(_,i)=>i).filter(call).length;
  assert(accepted>0,"No positive controls");
  for (let round = 0; round < 12; round++) for (let i=0;i<count;i++) call(i);
  const samples: number[] = [];
  let hits = 0;
  for (let round = 0; round < 100; round++) {
    for (let i = 0; i < count; i++) {
      const start = performance.now();
      if (call(i)) hits++;
      samples.push((performance.now() - start) * 1000);
    }
  }
  assert.equal(hits, accepted * 100);
  samples.sort((a, b) => a - b);
  const quantile = (p: number) => Number(samples[Math.floor(p * samples.length)].toFixed(2));
  return {
    accepted,
    warm_microseconds: { calls: samples.length, p50: quantile(0.5), p95: quantile(0.95), p99: quantile(0.99) },
  };
}

async function quietControls() {
  const normalize = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const training = new Set((await Promise.all(corpora.map(examples))).flat().map(row => normalize(row.query)));
  const { rows, vectors } = await encodedExamples("quiet-controls.tsv");
  const overlap = rows.filter(row => training.has(normalize(row.query))).length;
  const fixture = companionFixture();
  let ordinary = 0, combined = 0, local=0;
  try {
    for (const [i, { label, query }] of rows.entries()) {
      assert.equal(label, "task");
      const state = await fixture.state(query, at(18), { token_budget: 300 });
      if (state.response.posture !== "task") continue;
      ordinary++;
      if (semanticStyle(query, query, styleEncoder, vectors[i])) combined++;
      if (localStyle(query)) local++;
    }
  } finally {
    fixture.store.close();
  }
  return { turns:rows.length,overlap,quiet_before:ordinary,extra_suggestions:{local,combined} };
}

if (import.meta.main) {
  assert.equal(Bun.argv.length, 2, "Usage: bun measure.ts");
  process.env.THE_ATLAS_COMPANION_LOCAL_STYLE="false";
  console.log(JSON.stringify({ projection: await exercise(), controls: await quietControls() }, null, 2));
}
