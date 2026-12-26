// Explicit opt-in. Never probe the default remote API or a real graph.
import assert from "node:assert/strict";
import { storyEncoder } from "./companion-embedding-eval.ts";
import { evaluateTransfer } from "./companion-transfer.ts";
import { evaluateCompanion } from "./companion-recall-bench.ts";

const inference=storyEncoder();
try {
  const {rows,...report}=await evaluateTransfer(inference);
  const transfer={...report,misses:rows.filter(row=>!row.exact)};
  const {results}=await evaluateCompanion(Number(Bun.argv[2]??640),Number(Bun.argv[3]??1),300,inference);
  assert(transfer.embeddings?.available && results.embeddings?.available,"Each hybrid benchmark needs an embedded query");
  console.log(JSON.stringify({mode:"hybrid, explicit synthetic decisions, 3000 ms wait for every uncached embedding", transfer, companion:results},null,2));
}finally{await inference.close?.();}
