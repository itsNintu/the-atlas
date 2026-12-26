import type { Reader } from "../src/companion-reader.ts";
// Independently written questions about proposals with a close alternative.
// Use a fresh owner and index for every pair. Test both possible orders of
// withdrawal, with exactly the same words before and after deletion.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {runStory} from "./companion-agent-transfer.ts";
import {storyEncoder} from "./companion-agent-seasons.ts";

type Case={
  id:string; topic:string; reason:string; sibling:string; alternateReason:string;
  paraphrase:string; siblingQuery:string; nearMiss:string; task:string;
};
const keys=["id","topic","reason","sibling","alternateReason","paraphrase","siblingQuery","nearMiss","task"].sort();
const digests={
  proposals:"8afe6333fb3e9f99d91e974d9a144a688ee575bafcd7338e81582dec4c998797",
  alternatives:"d20ff071918a7fb8f7434fc1103f96ca6d98a0122acf10e810744cebce06a9ec",
};

export async function proposalCases(suite:keyof typeof digests="proposals") {
  const text=(await Bun.file(import.meta.dir+"/fixtures/companion-"+suite+".json").text()).replaceAll("\r\n","\n");
  assert.equal(createHash("sha256").update(text).digest("hex"),digests[suite]);
  const cases:Case[]=JSON.parse(text);
  assert.equal(cases.length,48);
  assert.equal(new Set(cases.map(s=>s.id)).size,cases.length);
  for (const row of cases) {
    assert.deepEqual(Object.keys(row).sort(),keys);
    assert(Object.values(row).every(value=>typeof value==="string" && value.trim().length && value.length<=600));
    assert(row.topic!==row.sibling);
  }
  return cases;
}

export async function proposalStudy(hybrid=false,suite:keyof typeof digests="proposals",reader?:Reader) {
  const cases=await proposalCases(suite);
  const encoder=hybrid ? storyEncoder() : undefined;
  const score:Record<string,{exact:number;count:number;extras:number;abstained:number}>={};
  const misses:{id:string;phase:string;expected:string[];got:string[]}[]=[];
  const skipped=new Set<string>();
  try {
    for(const [index,c] of cases.entries()) {
      for(const reverse of [false,true]) {
        const items=[
          {key:"a",text:"I favor "+c.topic+" because "+c.reason+".",topic:c.topic,
            object:c.reason,predicate:"agent_favors",query:c.paraphrase},
          {key:"b",text:"I oppose "+c.sibling+" because "+c.alternateReason+".",topic:c.sibling,
            object:c.alternateReason,predicate:"agent_opposes",query:c.siblingQuery},
        ];
        const [first,other]=reverse?items.reverse():items;
        const report=await runStory("opinions-"+index,async({add,ask,forget})=>{
          const question=(phase:string,query:string,source?:string)=>
            ask(phase,query,"Select the appropriate assistant source, if any.",true,undefined,source?[source]:[]);
          const seed=(item:typeof first,ago:number)=>add(item.key,ago,item.text,{
            subject:item.topic,predicate:item.predicate,object:item.object,
          });
          await seed(first,15);
          await question("alone",first.query,first.key);
          await question("absent",other.query);
          await seed(other,8);
          await question("both",first.query,first.key);
          await question("recent",other.query,other.key);
          await question("nearby",c.nearMiss);
          await question("task",c.task);
          await forget(first.key);
          await question("erased",first.query);
          await question("surviving",other.query,other.key);
        },false,encoder,reader);
        for(const row of report) {
          assert(!row.packed_sources_partial);
          const id=c.id+"/"+first.key;
          const {label:phase,expected_sources:expected=[],packed_sources:got}=row;
          for(const key of row.skipped_sources??[]) skipped.add(c.id+"/"+key);
          const stats=score[phase]??={exact:0,count:0,extras:0,abstained:0};
          stats.count++;
          stats.extras+=got.filter(k=>!expected.includes(k)).length;
          if (!got.length) stats.abstained++;
          if (got.length===expected.length && got.every(k=>expected.includes(k))) stats.exact++;
          else misses.push({id,phase,expected,got});
        }
      }
    }
  } finally {encoder?.close?.();}
  return {suite,hybrid,topics:cases.length*2,skipped:[...skipped],score,misses};
}

if(import.meta.main) {
  const args=Bun.argv.slice(2);
  assert(args.every(s=>s==="--hybrid" || s==="--alternatives"));
  const suite=args.includes("--alternatives")?"alternatives":"proposals";
  console.log(JSON.stringify(await proposalStudy(args.includes("--hybrid"),suite),null,2));
}
