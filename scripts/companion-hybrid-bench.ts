// Explicit opt-in. Never probe the default remote API or a real graph.
import assert from "node:assert/strict";
import { Inference } from "../src/inference.ts";
import { setting } from "../src/config.ts";
import { evaluateTransfer } from "./companion-transfer.ts";
import { evaluateCompanion } from "./companion-recall-bench.ts";

assert(setting("EMBED_URL") && setting("EMBEDDING_MODEL") && setting("EMBEDDING_DISABLED")!=="true",
  "Set THE_ATLAS_EMBED_URL and THE_ATLAS_EMBEDDING_MODEL to an enabled, running Atlas embedding endpoint");
const inference=new Inference();
try {
  const {rows,...report}=await evaluateTransfer(inference);
  const transfer={...report,misses:rows.filter(row=>!row.exact)};
  const {results}=await evaluateCompanion(Number(Bun.argv[2]??640),Number(Bun.argv[3]??1),300,inference);
  console.log(JSON.stringify({mode:"hybrid, explicit synthetic decisions, 3000 ms wait for every uncached embedding", transfer, companion:results},null,2));
}finally{await inference.close();}
