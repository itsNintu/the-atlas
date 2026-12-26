// Export only the host's messages. Keep manifest.json with the operator.
// No model calls, live history or data-dependent system prompt construction.
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { atlasCompanionInstructions } from "../plugins/atlas-companion/client.ts";
import { replyCases, replyTransferCases, replyHoldoutCases, type ReplyCase } from "./companion-reply-cases.ts";
import { prepareReview, scoreReview } from "./companion-agent-blind.ts";

export type RequestRow = {
  id:string;
  seed:number;
  messages:{role:"system"|"user"|"assistant";content:string}[];
};
type StudyRow=ReplyCase & {id:string;seed:number};
type Study={format:"atlas-reply-study-v1";system:string;rows:StudyRow[]};
const system="You are Wren, a conversational AI. Give a natural reply in one or two sentences. Skip boilerplate. "+atlasCompanionInstructions;
const same=(a:unknown,b:unknown)=>Bun.deepEquals(a,b);
const lines=(items:unknown[])=>items.map(item=>JSON.stringify(item)).join("\n")+"\n";

export function requests(study:Study):RequestRow[] {
  return study.rows.map(({id,seed,query,recent_context,agent_context,turn_instructions})=>({
    id,seed,messages:[
      {role:"system",content:[study.system,turn_instructions].filter(Boolean).join(" ")},
      ...(recent_context??[]).map(({role,content})=>({role,content})),
      {role:"user",content:(agent_context?"<background>\n"+agent_context+"\n</background>\n\n":"")+"Current message\n"+query},
    ],
  }));
}
export function prepareStudy(cases:ReplyCase[]):Study {
  const rows=cases.map((row,index)=>({...row,id:randomUUID(),seed:1_414_213+index}));
  assert(rows.length>0 && new Set(rows.map(r=>r.scene)).size===rows.length);
  for(let i=rows.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [rows[i],rows[j]]=[rows[j],rows[i]];
  }
  return {format:"atlas-reply-study-v1",system,rows};
}
export function retrievalSummary(rows:ReplyCase[]) {
  const mismatches=rows.filter(r=>!same(r.required,r.supplied)).map(r=>r.scene).sort();
  return {turns:rows.length,exact_sources:rows.length-mismatches.length,
    no_sources_expected:rows.filter(r=>!r.required.length).length,mismatches};
}
function save(directory:string,files:Record<string,string>) {
  mkdirSync(directory,{mode:0o700});
  for (const [name,content] of Object.entries(files))
    writeFileSync(join(directory,name),content,{flag:"wx",mode:0o600});
}
type Completion={id:string;text:string;truncated:boolean};
type Run={study:Study;answers:Map<string,Completion>};
type Coverage={scene:string;had_answer:boolean;before_exact:boolean;after_exact:boolean;
  packet_changed:boolean;guidance_changed:boolean;before_cut:boolean;after_cut:boolean};
type Review={key:ReturnType<typeof prepareReview>["key"];coverage:Coverage[]};
const filled=(value:unknown):value is string=>typeof value==="string" && !!value.trim();
function parseLines(raw:string) {
  return raw.split(/\r?\n/).filter(filled).map(line=>JSON.parse(line));
}

// Avoid measuring a prefix after a transport failure, silently reusing
// another run's answers, or pairing by line number after a shuffled export.
export function readStudy(study:Study,inputs:string,output:string):Run {
  assert(study.format==="atlas-reply-study-v1" && study.rows.length && filled(study.system));
  const ids=new Set<string>(),scenes=new Set<string>();
  for (const row of study.rows) {
    assert(filled(row.id) && filled(row.scene) && !ids.has(row.id) && !scenes.has(row.scene),
      "Missing or duplicate scene or host ID");
    assert(filled(row.query) && filled(row.expected) && Number.isSafeInteger(row.seed));
    assert(Array.isArray(row.required) && Array.isArray(row.supplied));
    ids.add(row.id);
    scenes.add(row.scene);
  }
  assert(same(parseLines(inputs),requests(study)),"Requests do not match the study");
  const answers=new Map<string,Completion>();
  for (const answer of parseLines(output)) {
    assert(ids.delete(answer?.id),"Unknown or repeated answer ID");
    assert(filled(answer.text) && typeof answer.truncated==="boolean","Empty answer or missing finish status");
    answers.set(answer.id,answer);
  }
  assert(!ids.size,"Missing host answers");
  return {study,answers};
}

export function reviewReplies(before:Run,after:Run) {
  const right=new Map(after.study.rows.map(row=>[row.scene,row]));
  assert(right.size===before.study.rows.length,"Unmatched scenes");
  const coverage:Coverage[]=[];
  const pairs=before.study.rows.map(left=>{
    const row=right.get(left.scene);
    assert(row && row.seed===left.seed && row.query===left.query && row.expected===left.expected &&
      same(row.required,left.required) && same(row.recent_context,left.recent_context),
      "Different dialogue, seed, evidence target or rubric");
    const plain=before.answers.get(left.id)!,atlas=after.answers.get(row.id)!;
    coverage.push({scene:row.scene,had_answer:!!row.required.length,
      before_exact:same(left.required,left.supplied),after_exact:same(row.required,row.supplied),
      packet_changed:row.agent_context!==left.agent_context,
      guidance_changed:row.turn_instructions!==left.turn_instructions || before.study.system!==after.study.system,
      before_cut:plain.truncated,after_cut:atlas.truncated});
    const {scene,seed,query,expected,recent_context}=row;
    return {scene,seed,pair:1,query,expected,recent_context,plain,atlas};
  });
  const {tasks,key}=prepareReview(lines(pairs));
  return {tasks,review:{key,coverage}};
}

export function scoreReplies(graded:string,{key,coverage}:Review) {
  const all=scoreReview(graded,key);
  const labels=new Map(coverage.map(row=>[row.scene,row]));
  assert(labels.size===coverage.length && labels.size===key.links.length &&
    key.links.every(link=>labels.has(link.scene)),"Incomplete coverage");
  const tasks=parseLines(graded);
  const group=(include:(row:Coverage)=>boolean)=>{
    const links=key.links.filter(link=>include(labels.get(link.scene)!));
    if (!links.length) return null;
    const selected=new Set(links.map(link=>link.id));
    return scoreReview(lines(tasks.filter(task=>selected.has(task.id))),{...key,links}).total;
  };
  return {
    plain:"before",atlas:"after",all:all.total,
    exact_sources_both:group(r=>r.before_exact && r.after_exact),
    supported_both:group(r=>r.had_answer && r.before_exact && r.after_exact),
    no_source_controls:group(r=>!r.had_answer),
    different_background:group(r=>r.packet_changed),
    only_guidance_changed:group(r=>!r.packet_changed && r.guidance_changed),
    unchanged_prompts:group(r=>!r.packet_changed && !r.guidance_changed),
    exact_before:coverage.filter(r=>r.before_exact).length,
    exact_after:coverage.filter(r=>r.after_exact).length,
    truncated_before:coverage.filter(r=>r.before_cut).length,
    truncated_after:coverage.filter(r=>r.after_cut).length,
    by_scene:all.by_scene,
  };
}
async function loadRun(directory:string,answers:string) {
  return readStudy(await Bun.file(join(directory,"manifest.json")).json(),
    await Bun.file(join(directory,"requests.jsonl")).text(),await Bun.file(answers).text());
}

if (import.meta.main) {
  const [action,directory,...args]=Bun.argv.slice(2);
  const scenario=action==="export" ? replyCases : action==="transfer" ? replyTransferCases :
    action==="holdout" ? replyHoldoutCases : undefined;
  if(scenario && directory && !args.length) {
    const study=prepareStudy(await scenario());
    save(directory,{"requests.jsonl":lines(requests(study)),"manifest.json":JSON.stringify(study)+"\n"});
    console.log(JSON.stringify(retrievalSummary(study.rows)));
  } else if (action==="prepare" && directory && args.length===4) {
    const [beforeReplies,after,afterReplies,out]=args;
    const {tasks,review}=reviewReplies(await loadRun(directory,beforeReplies),await loadRun(after,afterReplies));
    save(out,{"pairs.jsonl":lines(tasks),"key.json":JSON.stringify(review)+"\n"});
    console.log(JSON.stringify({pairs:tasks.length}));
  } else if (action==="score" && directory && args.length===1) {
    const result=scoreReplies(await Bun.file(args[0]).text(),await Bun.file(join(directory,"key.json")).json());
    console.log(JSON.stringify(result,null,2));
  } else throw Error("Use export, transfer or holdout NEW_DIRECTORY, prepare BEFORE BEFORE_ANSWERS AFTER AFTER_ANSWERS NEW_REVIEW, or score REVIEW GRADED");
}
