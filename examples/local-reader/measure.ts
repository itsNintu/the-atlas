// Reproduce the same synthetic MCP exercises with either the default
// path or an explicitly selected reader. No ambient reader configuration.
import assert from "node:assert/strict";
import type {Reader} from "../../src/companion-reader.ts";
import {localReader} from "../../src/local-reader.ts";
import {companionSeasons, isStory, stories} from "../../scripts/companion-agent-seasons.ts";
import {episodeSweep, evidenceScore} from "../../scripts/companion-longitudinal.ts";
import {proposalStudy} from "../../scripts/companion-view-paraphrases.ts";

// Each sample is a complete call. Preserve the first invocation, including
// warm-up, and use nearest rank for the tail of a small set of readings.
export function timings(times:readonly number[]) {
  assert(times.length && times.every(v=>Number.isFinite(v) && v>=0));
  const sorted=[...times].sort((a,b)=>a-b);
  const p=(f:number)=>Number(sorted[Math.ceil(f*sorted.length)-1].toFixed(3));
  return {count:times.length,p50_ms:p(.50),p95_ms:p(.95),p99_ms:p(.99),max_ms:p(1)};
}

function measured(socket:string,wait:number) {
  const samples:{kind:string;ms:number;answered:boolean}[]=[];
  const local=localReader(socket,wait,()=>true);
  const reader:Reader={enabled:local.enabled, async score(request,authorize) {
    const start=performance.now();
    const result=await local.score(request,authorize);
    samples.push({kind:request.kind+request.texts.length,ms:performance.now()-start,answered:!!result});
    return result;
  }};
  function report() {
    const perSize=Array.from(Map.groupBy(samples,s=>s.kind),([kind,items])=>{
      return {kind,unavailable:items.filter(t=>!t.answered).length,...timings(items.map(t=>t.ms))};
    });
    if (samples.length && !samples.some(t=>t.answered)) process.exitCode=1;
    return {wait_ms:wait,comparisons:samples.length,timings:perSize};
  }
  return {reader,report};
}

if (import.meta.main) {
  const [socket,study,...args]=Bun.argv.slice(2);
  const usage="Pass an absolute Unix socket path or off, then stories, proposals or alternatives";
  assert(socket && ["stories","proposals","alternatives"].includes(study),usage);
  const limit=args.filter(a=>a.startsWith("--wait-ms="));
  const wait=limit.length ? Number(limit[0].slice(10)) : 50;
  assert(limit.length<=1 && Number.isInteger(wait) && wait>0 && wait<=500);
  const withdrawals=args.includes("--withdrawals");
  const hybrid=args.includes("--hybrid");
  const selected=args.filter(a=>a!=="--withdrawals" && a!=="--hybrid" && !limit.includes(a));
  assert(selected.every(isStory) && args.length===new Set(args).size);
  const run=socket==="off" ? undefined : measured(socket,wait);
  const record=()=>({reader:run?.report()??"off"});
  if (study==="proposals" || study==="alternatives") {
    assert(!hybrid && !withdrawals && !selected.length);
    const result=await proposalStudy(false,study,run?.reader);
    console.log(JSON.stringify({...result,...record()},null,2));
  } else {
    const all=[],per_story=[],checks=[];
    const reads:number[]=[];
    for(const name of selected.length ? selected : stories) {
      const times:number[]=[];
      const rows=await companionSeasons(name,hybrid,run?.reader,ms=>times.push(ms));
      assert.equal(times.length,rows.length);
      reads.push(...times);
      per_story.push({story:name,...evidenceScore(rows),before_turn:timings(times)});
      all.push(...rows);
      if (withdrawals) checks.push(await episodeSweep(name,rows,hybrid,run?.reader));
    }
    console.log(JSON.stringify({hybrid,total:evidenceScore(all),before_turn:timings(reads),per_story,
      ...(withdrawals?{withdrawals:checks}:{}),...record()},null,2));
  }
}
