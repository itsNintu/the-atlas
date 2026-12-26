import assert from "node:assert/strict";
import type { Store } from "../src/store.ts";
import { Inference, validateVectors, type MemoryInference } from "../src/inference.ts";
import { booleanSetting, setting } from "../src/config.ts";
import { offline } from "../tests/companion-fixture.ts";

// Query availability alone cannot show whether the vector is compatible
// with the index. Pin one model and dimension across all calls in a run,
// including later stores and withdrawal probes.
export type EmbeddingProfile = { model?:string; dimensions?:number };

export function checkedEncoder(inference:MemoryInference, profile:EmbeddingProfile={}, beforeEmbed?:()=>void):MemoryInference {
  return {
    ...offline,
    async embed(texts,signal) {
      beforeEmbed?.();
      const result=await inference.embed(texts,signal);
      profile.model??=result.model;
      profile.dimensions??=result.vectors[0]?.length;
      assert(result.model===profile.model,"Embedding model changed");
      assert(profile.dimensions && result.vectors.length===texts.length &&
        result.vectors.every(v=>v.length===profile.dimensions),"Missing or incompatible embedding dimensions");
      return result;
    },
    embeddingIdentity:inference.embeddingIdentity?.bind(inference),
    close:inference.close?.bind(inference),
  };
}

// Only an explicitly configured endpoint may receive the synthetic text.
// Keep the requested model even if all responses share another model.
export function storyEncoder(profile:EmbeddingProfile={}):MemoryInference {
  const url=setting("EMBED_URL"), model=setting("EMBEDDING_MODEL");
  assert(url && model && booleanSetting("EMBEDDING_DISABLED")===false,
    "Set THE_ATLAS_EMBED_URL and THE_ATLAS_EMBEDDING_MODEL to an enabled, running Atlas embedding endpoint");
  profile.model??=model;
  return checkedEncoder(new Inference(),profile,()=>{
    assert(url===setting("EMBED_URL") && model===setting("EMBEDDING_MODEL") && profile.model===model &&
      booleanSetting("EMBEDDING_DISABLED")===false,"Embedding configuration changed");
  });
}

// This counts original questions with an available vector, including
// cache hits. Intentional omissions such as shared turns are separate.
export function embeddingReport(profile:EmbeddingProfile, questions:readonly {semantic_status:string}[]) {
  const available=questions.filter(q=>q.semantic_status==="available").length;
  const not_requested=questions.filter(q=>q.semantic_status==="not_requested").length;
  assert(profile.model && profile.dimensions && available>0 && available+not_requested===questions.length,
    "Hybrid benchmark requires at least one embedded question and no unavailable embeddings");
  return {model:profile.model,dimensions:profile.dimensions,available,not_requested};
}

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
  return { model, dimensions, memories:records.length, available:0, not_requested:0 };
}

export function checkEmbedding(retrieval:{semantic_status:string; embedding_model:string|null; embedding_ms:number},
    embeddings?:Awaited<ReturnType<typeof indexFixture>>) {
  if (!embeddings) {
    assert(["not_requested","lexical_only"].includes(retrieval.semantic_status));
    assert.equal(retrieval.embedding_ms,0);
    return;
  }
  if (retrieval.semantic_status==="not_requested") {
    embeddings.not_requested++;
    return;
  }
  assert.equal(retrieval.semantic_status,"available","Hybrid benchmark requires a compatible, timely embedding for every semantic request");
  assert.equal(retrieval.embedding_model,embeddings.model);
  embeddings.available++;
}
