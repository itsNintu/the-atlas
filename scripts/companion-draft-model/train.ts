// Reconstruct the host-only draft reviewer. No calls to Atlas or an encoder.
import assert from "node:assert/strict";
import { draftTerms, normalizeDraft } from "../../plugins/atlas-companion/review-terms.ts";
import { fit } from "../companion-logistic.ts";
import { mask, rules } from "./rules.ts";

const categories=["ok","pressure","sentience","billing","dismissal","memory"];
const hashes={
  "manner.tsv":"356e668f18e0efbb25fc30a7fa9010174f09ba224286b3f3492e1c17750bc353",
  "range.tsv":"6448d0e6ec04e084f8d53346a4c09a2013c065310d6d60ea12c4a575f397de89",
};

export const digest=(s:string)=>new Bun.CryptoHasher("sha256").update(s).digest("hex");

export async function trainingData() {
  const seen=new Set<string>(), rows:{label:number; text:string}[]=[];
  for (const [name,hash] of Object.entries(hashes)) {
    const source=(await Bun.file(new URL(name,import.meta.url)).text()).replaceAll("\r\n","\n");
    assert.equal(digest(source),hash,name);
    for (const line of source.trimEnd().split("\n")) {
      const [kind,text,...rest]=line.split("\t");
      const label=categories.indexOf(kind), key=normalizeDraft(text);
      assert(label>=0 && !rest.length && key && !seen.has(key));
      rows.push({label,text});
      seen.add(key);
    }
  }
  return rows;
}

export function train(rows:Awaited<ReturnType<typeof trainingData>>) {
  const terms=rows.map(r=>draftTerms(r.text));
  const counts=new Map<string,number>();
  for (const row of terms) for (const t of row) counts.set(t,(counts.get(t)??0)+1);
  const dictionary=new Map<string,{column:number; weight:number}>();
  for (const [key,count] of counts) {
    const pair=key.includes("_");
    if (pair && count<2) continue;
    const weight=Math.pow(1+Math.log((rows.length+1)/(count+1)),1.66)*(pair?0.82:1);
    dictionary.set(key,{column:dictionary.size+1,weight:Number(weight.toFixed(3))});
  }
  const data=terms.map((row,i)=>{
    const index=[0],values=[0.2];
    for (const word of row) {
      const term=dictionary.get(word);
      if (term) {
        index.push(term.column);
        values.push(term.weight);
      }
    }
    const norm=Math.sqrt(values.reduce((s,w,k)=>k===0 ? 0 : s+w*w,0));
    for (let k=1;k<values.length;k++) values[k]/=norm;
    return {index,values,label:rows[i].label};
  });
  const labels=categories.length, average=12;
  const weights=fit(data,{width:dictionary.size+1,labels,epochs:36,average,seed:511,step:0.6,penalty:0.03});
  const scales=categories.map((_,i)=>{
    let peak=0;
    for (let j=i;j<weights.length;j+=labels) peak=Math.max(peak,Math.abs(weights[j]));
    assert(peak>0 && Number.isFinite(peak));
    return peak/127;
  });
  const bytes=Int8Array.from(weights,(w,i)=>Math.round(w/scales[i%labels]));
  return JSON.stringify({
    rules:Object.fromEntries(Object.entries(rules).map(([k,v])=>
      [k,{advice:v.advice,patterns:v.patterns.map(p=>p.source)}])),
    mask:mask.map(p=>p.source),margin:0.65,
    scale:scales.map(s=>Number((s/average).toFixed(8))),
    terms:[...dictionary].map(([t,v])=>[t,v.weight]),
    weights:Buffer.from(bytes.buffer).toString("base64"),
  })+"\n";
}

if (import.meta.main) {
  const mode=Bun.argv[2];
  assert(Bun.argv.length===3 && (mode==="--emit" || mode==="--check"),"Expected --emit or --check");
  const rows=await trainingData();
  const result=train(rows);
  if (mode==="--emit") process.stdout.write(result);
  else {
    const file=new URL("../../plugins/atlas-companion/review-data.json",import.meta.url);
    assert.equal(digest((await Bun.file(file).text()).replaceAll("\r\n","\n")),digest(result));
    console.log(JSON.stringify({rows:rows.length,sha256:digest(result)}));
  }
}
