import assert from "node:assert/strict";
import type { Store } from "../src/store.ts";
import { validateVectors, type MemoryInference } from "../src/inference.ts";

// Benchmarks are lexical unless an explicit inference adapter is supplied.
// Index exactly the text used by MemoryWorker. This helper only receives a
// freshly created synthetic benchmark store, never the configured Atlas DB.
export async function indexFixture(store: Store, inference?: MemoryInference) {
  if (!inference) return;
  const records = store.all("SELECT id,subject,predicate,object FROM memories ORDER BY rowid");
  let model = "", dimensions = 0;
  for (let i=0; i<records.length; i+=16) {
    const batch=records.slice(i,i+16);
    const inputs=batch.map(row => [row.subject,row.predicate,row.object].join(" "));
    const result=validateVectors(await inference.embed(inputs),inputs.length);
    if (!model) { model = result.model; dimensions = result.vectors[0].length; }
    assert(result.model===model && result.vectors.every((v:number[])=>v.length===dimensions),"Embedding configuration changed");
    store.transaction(()=>{
      for (const [index,row] of batch.entries()) store.run(
        "UPDATE memories SET embedding_json=?,embedding_model=? WHERE id=?",
        JSON.stringify(result.vectors[index]),model,row.id);
    });
  }
  assert.equal(store.one("SELECT COUNT(DISTINCT memory_id) AS n FROM memory_vector_buckets").n,records.length);
  return { model, dimensions, memories:records.length };
}

export function checkEmbedding(retrieval:{semantic_status:string; embedding_model:string|null; embedding_ms:number}, model?: string) {
  if (!model) {
    assert.equal(retrieval.embedding_ms,0);
    return;
  }
  if (retrieval.semantic_status==="not_requested") return;
  assert.equal(retrieval.semantic_status,"available","Hybrid benchmark requires a timely embedding for every semantic request");
  assert.equal(retrieval.embedding_model,model);
}
