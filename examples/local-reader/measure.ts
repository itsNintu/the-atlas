// Reproduce the same synthetic MCP exercises with either the default
// path or an explicitly selected reader. No ambient reader configuration.
import assert from "node:assert/strict";
import {measureReader,readerCounts,readerReport,timings} from "../../scripts/companion-reader-metrics.ts";
import {localReader} from "../../src/local-reader.ts";
import {embeddingReport, type EmbeddingProfile} from "../../scripts/companion-embedding-eval.ts";
import {companionSeasons, isStory, stories} from "../../scripts/companion-agent-seasons.ts";
import {episodeSweep, evidenceScore} from "../../scripts/companion-longitudinal.ts";
import {proposalStudy} from "../../scripts/companion-view-paraphrases.ts";

export {timings};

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
  const local=socket==="off" ? undefined : localReader(socket,wait,()=>true);
  const run=local && measureReader(local);
  const probes=local && withdrawals ? measureReader(local) : undefined;
  const record=()=>{
    if (!run) return {reader:"off"};
    const reader=readerReport(wait,run.samples,probes?.samples);
    if (!reader.complete) process.exitCode=1;
    return {reader};
  };
  if (study==="proposals" || study==="alternatives") {
    assert(!hybrid && !withdrawals && !selected.length);
    const result=await proposalStudy(false,study,run?.reader);
    console.log(JSON.stringify({...result,...record()},null,2));
  } else {
    const all=[],per_story=[],checks=[];
    const profile:EmbeddingProfile={};
    const reads:number[]=[];
    for(const name of selected.length ? selected : stories) {
      const times:number[]=[];
      const start=run?.samples.length,probeStart=probes?.samples.length;
      const rows=await companionSeasons(name,hybrid,run?.reader,ms=>times.push(ms),profile);
      assert.equal(times.length,rows.length);
      reads.push(...times);
      all.push(...rows);
      if (withdrawals) checks.push(await episodeSweep(name,rows,hybrid,probes?.reader,profile));
      // A timed-out comparison can look like a semantic change after
      // reordering. Locate it without obscuring the incomplete overall run.
      const reader=run && {questions:readerCounts(run.samples.slice(start)),
        withdrawals:probes && readerCounts(probes.samples.slice(probeStart))};
      per_story.push({story:name,...evidenceScore(rows),before_turn:timings(times),reader});
    }
    console.log(JSON.stringify({hybrid,embeddings:hybrid?embeddingReport(profile,all):undefined,
      total:evidenceScore(all),before_turn:timings(reads),per_story,
      ...(withdrawals?{withdrawals:checks}:{}),...record()},null,2));
  }
}
