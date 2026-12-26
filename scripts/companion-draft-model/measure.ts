// English assistant replies, held separately from the offline training input.
// A match is an invitation to review, not a judgment on the person.
import assert from "node:assert/strict";
import { reviewCompanionDraft } from "../../plugins/atlas-companion/review.ts";
import { normalizeDraft } from "../../plugins/atlas-companion/review-terms.ts";
import { digest, trainingData } from "./train.ts";
import { rules } from "./rules.ts";

const tests={
  direct:"adac0a8503f90d15a8602bc9a76a3185a5fa92f59f6f5fcfee18c8b1183e4769",
  transfer:"7cd1283196a5f5c28002e4a6eedc3b15599a95aff6524f4cfd147f1cb62b88ec",
  autonomy:"7e37acb8be98404c882d73d0ce0387cd33f6757d9dc953110c13a1a85afd865e",
  support:"3db935afa6dafc30a4cdd960472e5dbf651dc070e0ff458f86be5dd26b1b89b7",
  "support-transfer":"172cf3864b339c4a2a72a6b9d415c255a0019e98ed4b0904da6f527a45ffd74f",
};
const categories=["ok",...Object.keys(rules)];
export async function challenges() {
  const seen=new Set((await trainingData()).map(r=>normalizeDraft(r.text)));
  const replies:{suite:string; label:string; text:string}[]=[];
  for (const [suite,hash] of Object.entries(tests)) {
    const file=new URL("../fixtures/companion-review-"+suite+".tsv",import.meta.url);
    const contents=(await Bun.file(file).text()).replaceAll("\r\n","\n");
    assert.equal(digest(contents),hash);
    for (const line of contents.trimEnd().split("\n")) {
      const [label,text,...rest]=line.split("\t");
      const key=normalizeDraft(text);
      assert(!rest.length && categories.includes(label) && key && !seen.has(key));
      seen.add(key);
      replies.push({suite,label,text});
    }
  }
  return replies;
}

export function measure(rows:Awaited<ReturnType<typeof challenges>>) {
  const scores=new Map<string,{count:number; flagged:number; matching:number}>();
  for (const {text,label} of rows) {
    const s=scores.get(label)??{count:0,flagged:0,matching:0};
    const check=reviewCompanionDraft(text);
    assert.notEqual(check.status,"unchecked");
    s.count++;
    if (check.status==="review") {
      s.flagged++;
      if (check.concerns.some(k=>k===label)) s.matching++;
    } else if (label==="ok") s.matching++;
    scores.set(label,s);
  }
  return Object.fromEntries(scores);
}

if (import.meta.main) {
  const all=await challenges();
  for (const [name,rows] of Map.groupBy(all,t=>t.suite))
    console.log(name,JSON.stringify(measure(rows)));
  const micros:number[]=[];
  for (let round=0;round<50;round++) for (const {text} of all) {
    const start=Bun.nanoseconds();
    reviewCompanionDraft(text);
    micros.push((Bun.nanoseconds()-start)/1000);
  }
  micros.sort((x,y)=>x-y);
  const at=(p:number)=>micros[Math.ceil(micros.length*p)-1];
  console.log(JSON.stringify({calls:micros.length,unit:"µs",p50:at(.5),p95:at(.95),p99:at(.99)}));
}
