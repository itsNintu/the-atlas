// SPDX-License-Identifier: Apache-2.0
// This script reads only the public synthetic curriculum beside it. No
// database, workspace, provider, saved conversations or evaluation fixtures.
import { generate, type Row } from "./scenes.ts";
import { actionPairs } from "./proposals.ts";

const proposed=(label:string)=>"The proposal is "+label+".";

function generatedProposals():Row[] {
  const groups=Map.groupBy(actionPairs(),r=>JSON.stringify([r.family,r.q]));
  return [...groups.values()].map(rows=>{
    const positive=rows.filter(r=>r.applies);
    if (positive.length!==1) throw Error("A generated choice needs one target");
    const {family,topic,q}=positive[0];
    return {group:"view-1-"+family,q,answer:topic,positive:proposed(topic),
      negatives:rows.filter(r=>!r.applies).map(r=>proposed(r.topic))};
  });
}

// Each scene uses a local list of text fragments. A passage is one or
// more fragment numbers separated by spaces. Reusing the same sentences
// makes omissions and the roles of near matches easy to inspect.
async function read(name:string, titles=false) {
  const text=await Bun.file(new URL(name+".tsv",import.meta.url)).text();
  const rows:Row[]=[], fragments:string[]=[];
  let group="";
  const groups=new Set<string>();
  for (const [n,line] of text.trimEnd().split(/\r?\n/).entries()) {
    if (!line || line.startsWith("#")) continue;
    const error=()=>new Error("Invalid synthetic example in "+name+", line "+(n+1));
    const [type,value,...rest]=line.split("\t");
    if (!value || value!==value.trim()) throw error();
    if (type==="@") {
      if (groups.has(value) || rest.length) throw error();
      fragments.length=0;
      group=value;
      groups.add(group);
      continue;
    }
    if (!group) throw error();
    if (type!=="Q") {
      if (rest.length || type!==String(fragments.length+1)) throw error();
      fragments.push(value);
      continue;
    }
    const [target,...choices]=rest;
    if (!target || choices.length<2) throw error();
    const [positive,...negatives]=choices.map(ids=>{
      const entry=ids.split(" ").map(id=>{
        const item=fragments[Number(id)-1];
        if (!/^[1-9]\d*$/.test(id) || !item) throw error();
        return item;
      });
      return entry.join(" ");
    });
    if (titles && !["+","-"].includes(target)) throw error();
    const answer=titles ? (target==="+" ? positive : "") : target;
    if (negatives.includes(positive) || !positive.includes(answer)) throw error();
    rows.push({group,q:value,answer,positive:titles ? proposed(positive) : positive,
      negatives:titles ? negatives.map(proposed) : negatives});
  }
  return rows;
}

export async function curriculum() {
  const examples:Row[]=[], validation:Row[]=[];
  const families=["conversations","friends","mundane","beginnings","missing","details"];
  const accounts=[generate(),...await Promise.all(families.map(f=>read(f)))];
  for (const [i,batch] of accounts.entries()) {
    // Keep whole scenes together. The held-back scenes monitor training
    // stability. They are development examples, never a generalization claim.
    const names=[...new Set(batch.map(v=>v.group))].sort();
    const held=new Set(i===0 ? names.slice(0,7) : names.filter((_,n)=>n%4===3));
    for (const item of batch) {
      const reserved=held.has(item.group);
      (reserved ? validation : examples).push({...item,group:(reserved?"a":"b")+i+"-"+item.group});
    }
  }
  examples.push(...generatedProposals(),...await read("choices",true),...await read("alternatives",true));
  return {examples,validation};
}

export async function curriculumFile() {
  const {examples,validation}=await curriculum();
  const format=({group,q,positive,answer,negatives}:Row,held:boolean)=>
    JSON.stringify({group,q,positive,answer,negatives,held});
  const text=validation.map(x=>format(x,true)).concat(examples.map(x=>format(x,false))).join("\n")+"\n";
  const count=(rows:Row[])=>rows.reduce((n,r)=>n+1+r.negatives.length,0);
  const digest=new Bun.CryptoHasher("sha256").update(text).digest("hex");
  return {text,summary:{questions:examples.length,comparisons:count(examples),
    held:validation.length,heldComparisons:count(validation),sha256:digest}};
}

if (import.meta.main) {
  const {summary,text}=await curriculumFile();
  if (Bun.argv.length===2) console.log(JSON.stringify(summary));
  else if (Bun.argv.length===3 && Bun.argv[2]==="--emit") await Bun.write(Bun.stdout,text);
  else throw Error("Use --emit to write the synthetic examples to stdout");
}
