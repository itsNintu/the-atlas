import {expect,test} from "bun:test";
import {evaluateTransfer} from "../scripts/companion-transfer.ts";
import {evaluateCompanion} from "../scripts/companion-recall-bench.ts";
import {checkedEncoder, embeddingReport, type EmbeddingProfile} from "../scripts/companion-embedding-eval.ts";
import {storyEncoder} from "../scripts/companion-agent-seasons.ts";
import {offline} from "./companion-fixture.ts";

// A single request can return valid vectors that are still incompatible
// with the index. Ordinary recall ignores such a comparison.
for(const [name,evaluate] of [
  ["transfer",evaluateTransfer],
  ["companion",(input:typeof offline)=>evaluateCompanion(0,1,300,input)],
] as const) {
  test(name+" hybrid scoring rejects a query with the wrong dimensions",async()=>{
    let indexed=false,queried=false;
    const encoder={...offline, async embed(texts:string[],signal?:AbortSignal) {
      if (signal) queried=true;
      else indexed=true;
      return {model:"synthetic",vectors:texts.map(()=>signal?[1,2]:[1,2,3,4])};
    }};
    await expect(evaluate(encoder)).rejects.toThrow(/timely embedding/);
    expect(indexed && queried).toBe(true);
  },20_000);
}

test("one model and dimension must hold across separate stories and their withdrawal probes",async()=>{
  const profile:EmbeddingProfile={};
  const next=(model:string,vector:number[])=>checkedEncoder({...offline,
    async embed(texts) { return {model,vectors:texts.map(()=>vector)}; },
  },profile).embed(["Synthetic input"]);
  await next("a",[1,2]);
  await next("a",[2,3]);
  expect(profile).toEqual({model:"a",dimensions:2});
  await expect(next("b",[1,2])).rejects.toThrow(/model changed/);
  await expect(next("a",[1,2,3])).rejects.toThrow(/incompatible embedding/);
  const available={semantic_status:"available"},skipped={semantic_status:"not_requested"};
  expect(embeddingReport(profile,[available,skipped,available])).toEqual({
    model:"a",dimensions:2,available:2,not_requested:1,
  });
  expect(()=>embeddingReport(profile,[skipped])).toThrow(/one embedded question/);
  expect(()=>embeddingReport(profile,[available,{semantic_status:"lexical_only"}])).toThrow(/unavailable embeddings/);
  expect(()=>embeddingReport({},[available])).toThrow();
});

test("the hybrid command rejects disabled or invalid embedding settings before opening a store",()=>{
  const keys=["THE_ATLAS_EMBED_URL","THE_ATLAS_EMBEDDING_MODEL","THE_ATLAS_EMBEDDING_DISABLED"];
  const before=keys.map(k=>process.env[k]);
  try {
    process.env.THE_ATLAS_EMBED_URL="http://127.0.0.1:1/embed";
    process.env.THE_ATLAS_EMBEDDING_MODEL="synthetic";
    for(const disabled of ["1"," TRUE ","yes",""]) {
      process.env.THE_ATLAS_EMBEDDING_DISABLED=disabled;
      expect(()=>storyEncoder()).toThrow(/enabled/);
    }
  } finally {
    for(const [i,key] of keys.entries()) {
      if (before[i]===undefined) delete process.env[key];
      else process.env[key]=before[i];
    }
  }
});

test("hybrid transfer counts only original questions with a requested and available vector",async()=>{
  const {score,embeddings}=await evaluateTransfer({...offline,
    async embed(texts) { return {model:"synthetic",vectors:texts.map(()=>[1,2,3,4])}; },
  });
  expect(embeddings?.model).toBe("synthetic");
  expect(embeddings?.dimensions).toBe(4);
  expect(embeddings!.available).toBeGreaterThan(0);
  expect(embeddings!.available + embeddings!.not_requested).toBe(score.questions);
},20_000);
