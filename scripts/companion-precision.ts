// Paired events share places, participants or roles. This frozen synthetic
// challenge exercises the memory path with authored inputs, including
// deletion. It does not measure natural-language extraction.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { at, companionFixture } from "../tests/companion-fixture.ts";
import { storyEncoder } from "./companion-agent-seasons.ts";
import { passages, assertions, tests, rubric } from "./fixtures/companion-neighbor-questions.ts";
import { memoryTokens } from "../src/memory.ts";
import type { MemoryInference } from "../src/inference.ts";
import { syncMemoryVectorBuckets } from "../src/memory-index.ts";

const digest=createHash("sha256").update(JSON.stringify({rubric,passages,assertions,tests},null,2)+"\n").digest("hex");
const expected="c733d8c3df39dc85af8ce249f94d559fa7419c8e85e7e4b37a8000774d132d04";
type Question=typeof tests[number];
type Fixture=ReturnType<typeof companionFixture>;

async function seed(f:Fixture, source:typeof passages[number]|typeof assertions[number],encoder?:MemoryInference) {
  const {id,e,decision}=f.seed(source.id,at(source.day),source.text,
    "subject" in source ? {kind:"assertion",subject:source.subject,predicate:source.predicate,object:source.object}
      : {kind:"episode",subject:"Speaker",predicate:"personal_moment",object:source.text});
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  if (encoder) {
    const {vectors,model}=await encoder.embed([[decision.subject,decision.predicate,decision.object].join(" ")]);
    f.store.run("UPDATE memories SET embedding_model=?, embedding_json=? WHERE id=?",model,JSON.stringify(vectors[0]),id);
    if (typeof f.store.db.function!=="function") syncMemoryVectorBuckets(f.store,id);
  }
  return id as string;
}
const settings={companion_details:true,unverified_speaker:false};
async function read(f:Fixture,t:Question,known:Map<string,string>,hybrid:boolean,date=30) {
  const p=await f.recall(t.query,at(date),{...settings,embedding_wait_ms:hybrid?3000:0,recent_context:t.recent_context,token_budget:360});
  const status=p.retrieval.semantic_status;
  assert(status==="not_requested" || status===(hybrid?"available":"lexical_only"),"Unexpected encoder state "+status);
  const {agent_context="",...other}=p;
  assert.equal(memoryTokens(agent_context),p.tokens_used);
  assert(p.tokens_used<=360);
  const rows=p.companion?.recollections??[];
  const returned=rows.map(({source,via})=>{
    const record=passages.find(s=>s.id===source.event_id);
    assert(record && (via==="event" || via==="association"),"Unknown recollection in "+t.id);
    assert.deepEqual(source,{role:"user",revision:1,client_id:"story",event_id:record.id,
      occurred_at:at(record.day),memory_id:known.get(record.id)});
    return record.id;
  }).sort();
  assert.deepEqual(passages.filter(s=>agent_context.includes(JSON.stringify(s.text))).map(s=>s.id).sort(),returned);
  assert.deepEqual(passages.filter(s=>agent_context.toLowerCase().includes(s.marker)).map(s=>s.id).sort(),returned);
  const background=JSON.stringify(other).toLowerCase();
  assert(!passages.some(s=>background.includes(s.marker)),t.id+" exposed unselected text");
  const ordinary=!t.ordinaryTarget || p.memories.some(m=>m.id===known.get(t.ordinaryTarget!));
  const missed=t.expected.filter(x=>!returned.includes(x));
  const extra=returned.filter(x=>!t.expected.includes(x));
  return {id:t.id,grade:t.grade,returned,missed,extra,ordinary,status};
}

// Put the nearest competing story in the same authorized scope before the
// intended scene exists, then remove the intended scene. Include a past
// valid-time query after physical deletion. Neither should find a substitute.
async function withdrawal(encoder?:MemoryInference) {
  const summary={questions:0,with_target:0,with_neighbor:0,absent:0,deleted:0,historical:0};
  const errors:string[]=[];
  for (const [i,item] of passages.entries()) {
    const f=companionFixture(":memory:",encoder);
    try {
      const known=new Map<string,string>();
      const peer=passages[i^1];
      const questions=tests.filter(t=>t.grade==="useful" && t.id.startsWith(item.id+"."));
      summary.questions+=questions.length;
      const check=async (period:"absent"|"deleted"|"historical")=>{
        for(const t of questions) {
          const {returned}=await read(f,t,known,!!encoder,period==="historical"?24:30);
          assert(!returned.includes(item.id),"Absent source in "+t.id);
          if (returned.length) { summary[period]++; errors.push(period+" "+t.id); }
        }
      };
      known.set(peer.id,await seed(f,peer,encoder));
      await check("absent");
      known.set(item.id,await seed(f,item,encoder));
      for (const t of questions) {
        const {returned}=await read(f,t,known,!!encoder);
        if (returned.includes(item.id)) summary.with_target++;
        if (returned.includes(peer.id)) summary.with_neighbor++;
      }
      f.remove(item.id);
      known.delete(item.id);
      await check("deleted");
      await check("historical");
    } finally { f.store.close(); }
  }
  return {...summary,errors};
}

export async function precisionChallenge(hybrid=false,includeRemoval=true) {
  assert.equal(digest,expected,"Frozen questions or evidence have changed");
  const encoder=hybrid ? storyEncoder() : undefined;
  const f=companionFixture(":memory:",encoder);
  try {
    const known=new Map<string,string>();
    for(const row of [...passages,...assertions]) known.set(row.id,await seed(f,row,encoder));
    const results=[];
    for(const t of tests) results.push(await read(f,t,known,hybrid));
    const grades=Object.fromEntries([...Map.groupBy(results,r=>r.grade)].map(([grade,rows])=>
      [grade,{count:rows.length,exact:rows.filter(r=>!r.extra.length && !r.missed.length && r.ordinary).length,
        unwanted:rows.filter(r=>r.extra.length).length,missed_facts:rows.filter(r=>!r.ordinary).length}]));
    return {digest,hybrid,grades,questions:results.length,encoded:results.filter(r=>r.status==="available").length,
      failures:results.filter(r=>r.extra.length || r.missed.length || !r.ordinary),
      ...(includeRemoval?{withdrawal:await withdrawal(encoder)}:{})};
  } finally {f.store.close();await encoder?.close?.();}
}
if(import.meta.main) {
  const flags=Bun.argv.slice(2);
  assert(flags.every(s=>["--hybrid","--skip-removal"].includes(s)),"Use --hybrid for the configured encoder");
  console.log(JSON.stringify(await precisionChallenge(flags.includes("--hybrid"),!flags.includes("--skip-removal")),null,2));
}
