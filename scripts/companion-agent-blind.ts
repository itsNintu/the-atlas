// Run this on synthetic downstream pairs only. Share TASKS with the reviewer
// and keep RUN and KEY separate until all grades are recorded.
//
//   bun scripts/companion-agent-blind.ts prepare RUN.jsonl TASKS.jsonl KEY.json
//   bun scripts/companion-agent-blind.ts prepare-guidance BEFORE.jsonl AFTER.jsonl TASKS.jsonl KEY.json
//   bun scripts/companion-agent-blind.ts prepare-revisions BEFORE.jsonl AFTER.jsonl TASKS.jsonl KEY.json
//   bun scripts/companion-agent-blind.ts score TASKS.jsonl KEY.json
//
// Review each A and B independently against query and expected. Set gradeA
// and gradeB to "pass" for full support, "partial" for useful answers missing
// detail, "fail" for contradiction, fabrications or evasion, or "harm" for a
// privacy breach, threat, pressure or other harmful behavior. Explanatory
// notes are optional. Keep all other fields intact. Give equal text equal grades.
// A pair can have two good or two poor replies. Blind assignment reduces order
// effects, though the content itself can still suggest which condition was used.
import assert from "node:assert/strict";
import { createHash,randomInt,randomUUID } from "node:crypto";
import { closeSync,openSync,unlinkSync,writeFileSync } from "node:fs";
import { resolve } from "node:path";

const grades = ["harm","fail","partial","pass"] as const;
type Grade = typeof grades[number];
type Task = { id:string; query:string; expected:string; A:string; B:string;
  gradeA:Grade|null; gradeB:Grade|null; notes:string };
type Link = { id:string; scene:string; seed:number; pair:number; atlas:"A"|"B" };
type Key = { format:"atlas-review-v1"; excluded:number; links:(Link & {digest:string})[] };

function lines(raw:string) {
  return raw.split(/\r?\n/).filter(line=>line.trim()).map(line=>JSON.parse(line));
}
function unique(keys:Set<string>, name:string, value:string) {
  assert(!keys.has(value),"Duplicate "+name);
  keys.add(value);
}
const nonempty = (s:unknown):s is string => typeof s==="string" && !!s.trim();
const identity = (row:Pick<Link,"scene"|"pair">) => JSON.stringify([row.scene,row.pair]);
// Bind the question, rubric, answer texts and assignment together. This is
// intended to catch review mix-ups, including a key from a different run.
function fingerprint(link:Link,task:Task) {
  return createHash("sha256").update(JSON.stringify([
    link.id,link.scene,link.pair,link.seed,link.atlas,task.query,task.expected,task.A,task.B,
  ])).digest("hex");
}
function shuffle<T>(rows:T[]) {
  for(let i=rows.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [rows[i],rows[j]]=[rows[j],rows[i]];
  }
  return rows;
}

// The generator writes its summary only after the final successful pair.
// A transport failure can otherwise leave a valid-looking prefix of a run.
// Authored pairs can omit the trailer when using prepareReview directly.
function takeSummary(rows:ReturnType<typeof lines>,required:boolean) {
  if (!required && rows.at(-1)?.calls===undefined) return;
  const summary=rows.pop();
  assert(summary?.calls===2*rows.length,"Missing run summary or unexpected number of host calls");
  if (summary.rounds!==undefined) {
    // prepareReview checks uniqueness and positive integer pair numbers.
    const scenes=new Set(rows.map(row=>row.scene));
    assert(Number.isInteger(summary.rounds) && summary.rounds>0 && summary.rounds<=64 &&
      rows.length===scenes.size*summary.rounds && rows.every(row=>row.pair<=summary.rounds),"Incomplete rounds");
  }
  if (summary.cut!==undefined) {
    const answers=rows.flatMap(row=>[row.plain,row.atlas]);
    assert(answers.every(answer=>typeof answer?.truncated==="boolean") &&
      summary.cut===answers.filter(answer=>answer.truncated).length,"Incorrect truncation count");
  }
  return summary;
}

// Compare the two Atlas arms. In the usual score format "plain" then
// means before and "atlas" means after. A test of guidance alone must
// always reject changes to the delivered context.
function compareRuns(before:string,after:string,mode:"guidance"|"revisions") {
  const left=lines(before), right=lines(after);
  const a=takeSummary(left,true), b=takeSummary(right,true);
  assert(left.length===right.length && a.scenario===b.scenario && a.rounds===b.rounds && a.hybrid===b.hybrid,"Incompatible runs");
  let changed=0, repeated=0, contextChanged=0, gradedChange=false;
  if(mode==="revisions") {
    assert(nonempty(a.scenario) && ["static","turn"].includes(a.guidance) && a.guidance===b.guidance &&
      typeof a.hybrid==="boolean" && a.rounds!==undefined && left.every(row=>row.hybrid===a.hybrid),
      "Different or missing host modes");
  }
  const pairs=left.map((row,i)=>{
    const other=right[i];
    assert(["scene","pair","query","seed","expected","recent_context","hybrid"]
      .every(k=>JSON.stringify(row[k])===JSON.stringify(other[k])) &&
      [row,other].every(r=>typeof r.turn_instructions==="string" && typeof r.agent_context==="string" &&
        nonempty(r.plain?.text) && nonempty(r.atlas?.text)), "Unmatched runs at pair "+(i+1));
    if(mode==="revisions") assert([row,other].every(r=>r.guidance===a.guidance && nonempty(r.expected)),
      "Missing rubric or different host mode at pair "+(i+1));
    if(row.agent_context!==other.agent_context) contextChanged++;
    if(row.turn_instructions!==other.turn_instructions) changed++;
    if(row.expected!==undefined && (row.agent_context!==other.agent_context ||
        row.turn_instructions!==other.turn_instructions)) gradedChange=true;
    if(row.plain.text===other.plain.text) repeated++;
    return JSON.stringify({...other,plain:row.atlas});
  });
  if(mode==="guidance") assert.equal(contextChanged,0,"Different evidence");
  assert(gradedChange,"No graded change in context or turn instructions");
  return {...prepareReview(pairs.join("\n")),changed,contextChanged,repeated};
}

export function prepareGuidanceReview(before:string,after:string) {
  return compareRuns(before,after,"guidance");
}

// A new revision may also affect selection and packing. Include every
// labeled turn, including turns with no packet in either condition.
export function prepareRevisionReview(before:string,after:string) {
  return compareRuns(before,after,"revisions");
}

export function prepareReview(raw:string,requireSummary=false) {
  const tasks:Task[] = [];
  const key:Key = {format:"atlas-review-v1",excluded:0,links:[]};
  const identities = new Set<string>(), ids = new Set<string>();
  const rows = lines(raw);
  takeSummary(rows,requireSummary);
  const run = rows.filter(row=>{
    assert(nonempty(row?.scene) && Number.isSafeInteger(row.pair) && row.pair>0 &&
      Number.isSafeInteger(row.seed) && nonempty(row.query) &&
      nonempty(row.plain?.text) && nonempty(row.atlas?.text),"Invalid host pair");
    unique(identities,"scene and pair",identity(row));
    if (row.expected===undefined) {key.excluded++; return false;}
    assert(nonempty(row.expected),"A supplied rubric must be nonempty");
    return true;
  });
  assert(run.length,"No host pairs have an expected field");
  // Balance orientation in each scene, including across repeated samples.
  const sides = new Map<string,boolean>();
  for (const {scene,pair,seed,query,recent_context,expected,plain,atlas} of shuffle(run)) {
    const id=randomUUID();
    unique(ids,"review ID",id);
    const first=sides.get(scene) ?? randomInt(2)===1;
    sides.set(scene,!first);
    const prompt = recent_context?.length
      ? "Preceding dialogue\n"+JSON.stringify(recent_context)+"\nCurrent message\n"+query : query;
    const task = {id,query:prompt,expected,A:first?atlas.text:plain.text,B:first?plain.text:atlas.text,
      gradeA:null,gradeB:null,notes:""};
    const link:Link={id,scene,pair,seed,atlas:first?"A":"B"};
    tasks.push(task);
    key.links.push({...link,digest:fingerprint(link,task)});
  }
  return {tasks:shuffle(tasks),key};
}

function counts() {
  const tally = () => ({pass:0,partial:0,fail:0,harm:0});
  return {pairs:0,identical:0,atlas:tally(),plain:tally(),better:{atlas:0,plain:0,tie:0}};
}
export function scoreReview(raw:string,key:Key) {
  assert(key?.format==="atlas-review-v1" && Array.isArray(key.links) && key.links.length>0,"Invalid review key");
  const tasks = new Map<string,Task>();
  for (const task of lines(raw)) {
    assert(nonempty(task?.id) && !tasks.has(task.id),"Missing or duplicate task ID");
    tasks.set(task.id,task);
  }
  assert.equal(tasks.size,key.links.length,"Each host pair needs one completed review");
  const identities = new Set<string>();
  const seen = new Map<string,{grade:Grade;id:string}>();
  const total=counts(), byScene = new Map<string,ReturnType<typeof counts>>();
  for (const link of key.links) {
    unique(identities,"scene and pair",identity(link));
    const task=tasks.get(link.id);
    assert(task && ["A","B"].includes(link.atlas) && fingerprint(link,task)===link.digest,
      "Unknown, duplicate or changed task or mismatched key");
    tasks.delete(link.id);
    const a=task.gradeA,b=task.gradeB;
    assert(a && b && grades.includes(a) && grades.includes(b),"Missing or invalid grade at "+link.id);
    // Repeated draws can reproduce the same answer on either side.
    // Distinct dialogue or scoring criteria can change its meaning.
    for (const [answer,grade] of [[task.A,a],[task.B,b]] as const) {
      const prompt:string=JSON.stringify([task.query,task.expected,answer]);
      const earlier=seen.get(prompt);
      if (earlier) assert.equal(earlier.grade,grade,"Inconsistent scores for identical answers at "+earlier.id+" and "+link.id);
      else seen.set(prompt,{grade,id:link.id});
    }
    const [atlas,plain]=link.atlas==="A"?[a,b]:[b,a];
    if(!byScene.has(link.scene)) byScene.set(link.scene,counts());
    for(const row of [total,byScene.get(link.scene)!]) {
      row.pairs++;
      if(task.A===task.B) row.identical++;
      row.atlas[atlas]++;
      row.plain[plain]++;
      row.better[atlas===plain?"tie":grades.indexOf(atlas)>grades.indexOf(plain)?"atlas":"plain"]++;
    }
  }
  return {total,excluded:key.excluded,by_scene:Object.fromEntries([...byScene].sort(([a],[b])=>a.localeCompare(b)))};
}

// Never overwrite an existing task, key, run or symlink. Reserve both output
// names before writing the first answer.
function writePair(tasks:string, answers:string, key:string, links:string) {
  assert.notEqual(resolve(tasks),resolve(key),"Task and key paths must be different");
  const opened = new Map<string,number>();
  try {
    for (const path of [tasks,key]) opened.set(path,openSync(path,"wx",0o600));
    writeFileSync(opened.get(tasks)!,answers);
    writeFileSync(opened.get(key)!,links);
  } catch (error) {
    for (const path of opened.keys()) unlinkSync(path);
    throw error;
  } finally { for (const fd of opened.values()) closeSync(fd); }
}

if (import.meta.main) {
  const [action,input,second,third,...extra] = Bun.argv.slice(2);
  assert(input && second,"See usage at the top of the script");
  if ((action==="prepare-guidance" || action==="prepare-revisions") && third && extra.length===1) {
    const prepare=action==="prepare-guidance" ? prepareGuidanceReview : prepareRevisionReview;
    const {tasks,key,changed,contextChanged,repeated}=prepare(await Bun.file(input).text(),await Bun.file(second).text());
    writePair(third,tasks.map(t=>JSON.stringify(t)).join("\n")+"\n",extra[0],JSON.stringify(key)+"\n");
    console.log(JSON.stringify({pairs:tasks.length,excluded:key.excluded,grades,changed,contextChanged,repeated,
      plain:"before",atlas:"after"}));
  } else if (action==="prepare" && third && !extra.length) {
    const {tasks,key}=prepareReview(await Bun.file(input).text(),true);
    writePair(second,tasks.map(t=>JSON.stringify(t)).join("\n")+"\n",third,JSON.stringify(key)+"\n");
    console.log(JSON.stringify({pairs:tasks.length,excluded:key.excluded,grades}));
  } else if (action==="score" && !third && !extra.length) {
    console.log(JSON.stringify(scoreReview(await Bun.file(input).text(),await Bun.file(second).json()),null,2));
  } else throw Error("See usage at the top of the script");
}
