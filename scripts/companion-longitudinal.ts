import type { Reader } from "../src/companion-reader.ts";
// Long conversations with explicit synthetic inputs. Score the evidence
// delivered to the host. Text quality requires a separate response review.
import assert from "node:assert/strict";
import { runStory, type TransferScene } from "./companion-agent-transfer.ts";
import { companionSeasons, isStory, longitudinalStories, playStep, stories, storyEncoder, storySteps, type Step, type Story } from "./companion-agent-seasons.ts";
import type { MemoryInference } from "../src/inference.ts";
import {embeddingReport, type EmbeddingProfile} from "./companion-embedding-eval.ts";

export function evidenceScore(rows:TransferScene[]) {
  const score={questions:rows.length, labeled:0, positives:0, exact_positive:0, complete_positive:0,
    required:0, retrieved:0, extra:0, negative:0, abstained:0, unlabeled_with_context:0};
  for(const row of rows) {
    assert(!row.packed_sources_partial,"Incomplete source tally in "+row.scene);
    const expected=row.expected_sources;
    const got=row.packed_sources;
    if (!expected) {
      if (row.agent_context) score.unlabeled_with_context++;
      continue;
    }
    assert.equal(new Set(expected).size,expected.length);
    assert.equal(new Set(got).size,got.length);
    score.labeled++;
    const hits=expected.filter(k=>got.includes(k)).length;
    score.required+=expected.length;
    score.retrieved+=hits;
    score.extra+=got.length-hits;
    if (!expected.length) {
      score.negative++;
      if (!got.length) score.abstained++;
    } else {
      score.positives++;
      if (hits===expected.length) {
        score.complete_positive++;
        if (hits===got.length) score.exact_positive++;
      }
    }
  }
  return score;
}

type Question=Extract<Step,{action:"ask"}>;
type Evidence=Extract<Step,{action:"add"}>;
const sameSet=(a:string[],b:string[])=>a.length===b.length && a.every(key=>b.includes(key));

// Preserve the occurrence date but delay one source. Check three reads of
// the same question in an isolated store. Reject linked edits here because
// changing an edit chain would change more than one piece of evidence.
async function contrast(story:Story,prefix:Step[],question:Question,target:Evidence,inference?:MemoryInference,reader?:Reader) {
  assert(!target.replaces && !prefix.some(s=>s.action==="forget" && s.key===target.key ||
    s.action==="add" && s.replaces===target.key),"Target is part of a change history");
  return runStory(story,async actions=>{
    for(const step of prefix)
      if (step.action!=="ask" && step!==target) await playStep(actions,step);
    const read=(scene:string)=>playStep(actions,{...question,scene});
    await read("absent");
    await playStep(actions,target);
    await read("present");
    await actions.forget(target.key);
    await read("deleted");
  },false,inference,reader);
}

export async function episodeSweep(story:Story,rows:TransferScene[],hybrid=false,reader?:Reader,profile?:EmbeddingProfile) {
  const steps=await storySteps(story);
  const inference=hybrid ? storyEncoder(profile) : undefined;
  try {
    const findings=[];
    let probes=0, present_hits=0, reordered=0, absent_extras=0, deleted_extras=0, changed_after_deletion=0;
    for (const row of rows) {
      if (!row.expected_sources?.length) continue;
      const pos=steps.findIndex(s=>s.action==="ask" && s.scene===row.scene);
      assert(pos>=0);
      const ask=steps[pos];
      assert(ask.action==="ask");
      const prefix=steps.slice(0,pos);
      const expected=row.expected_sources;
      for (const key of expected) {
        const target=prefix.find(s=>s.action==="add" && s.key===key);
        assert(target?.action==="add");
        if (target.role!=="user" || target.kind!=="episode" || row.skipped_sources?.includes(key)) continue;
        const [absent,present,deleted]=await contrast(story,prefix,ask,target,inference,reader);
        for (const sample of [absent,present,deleted]) assert(!sample.packed_sources_partial);
        for (const sample of [absent,deleted]) {
          assert(!sample.source_messages.includes(key),"Unexpected citation of "+key);
          assert(!sample.packed_sources.includes(key),"Unexpected pack of "+key);
        }
        probes++;
        const unrelated=(sample:TransferScene)=>sample.packed_sources.filter(k=>!expected.includes(k));
        const before=unrelated(absent),after=unrelated(deleted);
        absent_extras+=before.length;
        deleted_extras+=after.length;
        if (present.packed_sources.includes(key)) present_hits++;
        const orderChange=!sameSet(present.packed_sources,row.packed_sources);
        const afterChange=!sameSet(absent.packed_sources,deleted.packed_sources);
        if (orderChange) reordered++;
        if (afterChange) changed_after_deletion++;
        // The rubric may differ from the original answer. Keep the actual
        // source keys for each read so both comparisons can be inspected.
        if (before.length || after.length || orderChange || afterChange)
          findings.push({story,scene:row.scene,withheld:key,expected,absent_extras:before,
            deleted_extras:after,original:row.packed_sources,absent:absent.packed_sources,
            live:present.packed_sources,deleted:deleted.packed_sources,orderChange,afterChange});
      }
    }
    return {story,probes,present_hits,reordered,changed_after_deletion,
      any_extras:findings.filter(f=>f.absent_extras.length || f.deleted_extras.length).length,
      absent_extras,deleted_extras,findings};
  } finally { await inference?.close?.(); }
}

if (import.meta.main) {
  const args=Bun.argv.slice(2);
  const hybrid=args.includes("--hybrid"),withdraw=args.includes("--withdrawals");
  const names=args.filter(a=>a!=="--hybrid" && a!=="--withdrawals");
  assert(names.every(isStory) && new Set(args).size===args.length,
    "Usage: bun run bench:companion:stories ["+stories.join("|")+"]... [--hybrid] [--withdrawals]");
  const all=[], per_story=[], withdrawals=[];
  const profile:EmbeddingProfile={};
  for (const name of names.length ? names : longitudinalStories) {
    assert(isStory(name));
    const rows=await companionSeasons(name,hybrid,undefined,undefined,profile);
    per_story.push({story:name,...evidenceScore(rows)});
    all.push(...rows);
    if (withdraw) withdrawals.push(await episodeSweep(name,rows,hybrid,undefined,profile));
  }
  console.log(JSON.stringify({hybrid,embeddings:hybrid?embeddingReport(profile,all):undefined,
    total:evidenceScore(all),per_story,...(withdraw ? {withdrawals} : {})},null,2));
}
