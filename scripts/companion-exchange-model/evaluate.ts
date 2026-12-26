// Refit without one synthetic corpus at a time. A label describes the
// next turn, not a judgment about the user's words. A framing conflict
// can be a speaker change, a request for privacy or a task in progress.
// This is a diagnostic of the framing checks, not an authorization test.
import { data, files, train } from "./train.ts";
import { interruptions } from "./interruptions.ts";
import { priorExchange, exchangeModel } from "../../src/companion-exchange.ts";
import { personalRestriction } from "../../src/companion-cues.ts";
import { stagedDescription } from "../../src/companion-growth.ts";
import { impersonalTurn } from "../../src/companion-inquiry.ts";

function counter() {
  return { pairs:0, withheld:0, review:0, presentation_only:0 };
}
const counts=()=>({ordinary:counter(),interrupted:counter()});
const all=await data();
const totals=counts();
const byFile:Record<string,ReturnType<typeof counts>>={};
for (const [file] of files) {
  const fold=byFile[file]=counts();
  const model=train(all.filter(row=>row.file!==file));
  const score=exchangeModel(model.terms,model.scale,model.weights);
  for (const row of all) {
    if (row.file!==file) continue;
    const previous=[{role:"user",content:row.user},{role:"assistant",content:row.assistant}];
    const exchange=priorExchange(previous,"wren",score);
    const withheld=exchange?.active || !!personalRestriction("Where do I live?",row.user,[row.user]);
    const complete=!withheld && !previous.some(x=>stagedDescription(x.content)||impersonalTurn(x.content,true))
      && exchange?.completed();
    for (const group of [fold,totals]) {
      const stat=row.label ? group.interrupted : group.ordinary;
      stat.pairs++;
      if (withheld) stat.withheld++;
      if (complete==="conversation") stat.review++;
      if (complete==="presentation") stat.presentation_only++;
    }
  }
}
console.log(JSON.stringify({
  corpus:"authored English dialogue",training_only:interruptions().length,
  totals,byFile,
  note:"Development data. Other checks and evidence can still prevent a reply.",
},null,2));
