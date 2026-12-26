// Shape-only fixtures for the review file protocol. No generated answers.
import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, statSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareGuidanceReview,prepareRevisionReview,prepareReview,scoreReview } from "../scripts/companion-agent-blind.ts";

const jsonl = (rows:unknown[])=>rows.map(row=>JSON.stringify(row)).join("\n")+"\n";
const sample = {
  scene:"undisclosed case", pair:1,seed:5, query:"fixture", expected:"criterion",
  agent_context:"hidden", atlas:{text:"left"}, plain:{text:"right"},
};
const raw = jsonl([sample,{...sample,pair:2,seed:9},{...sample,pair:3,expected:undefined},{calls:6}]);
test("a guidance comparison needs identical questions, evidence, rubrics and seeds in two complete runs",()=>{
  const first={...sample,turn_instructions:"old",atlas:{text:"first answer"}};
  const second={...first,turn_instructions:"new",atlas:{text:"second answer"}};
  const summary={calls:2,rounds:1,scenario:"study",hybrid:false};
  const before=jsonl([first,summary]);
  const {tasks,key,changed,repeated}=prepareGuidanceReview(before,jsonl([second,summary]));
  expect(changed).toBe(1);
  expect(repeated).toBe(1);
  expect(new Set([tasks[0].A,tasks[0].B])).toEqual(new Set(["first answer","second answer"]));
  expect(key.links).toHaveLength(1);
  expect(jsonl(tasks)).not.toMatch(/undisclosed|hidden|seed|atlas|plain|agent_context|scene|pair|old|new/);
  for(const field of ["agent_context","expected","recent_context","query","seed","scene","pair","hybrid"])
    expect(()=>prepareGuidanceReview(before,jsonl([{...second,[field]:"different"},summary]))).toThrow();
  for(const other of [before,jsonl([second]),jsonl([second,{...summary,calls:4}]),jsonl([second,{...summary,rounds:2}])])
    expect(()=>prepareGuidanceReview(before,other)).toThrow();
});
test("a revision comparison counts context changes and keeps every matching draw, even without a packet",()=>{
  const first={...sample,guidance:"turn",hybrid:false,turn_instructions:"",agent_context:"",atlas:{text:"old answer"}};
  const second={...first,agent_context:"new payload",atlas:{text:"new answer"}};
  const empty={...first,scene:"empty",seed:8};
  const summary={calls:4,rounds:1,scenario:"study",guidance:"turn",hybrid:false};
  const before=jsonl([first,empty,summary]),after=jsonl([second,empty,summary]);
  const {tasks,key,changed,contextChanged,repeated}=prepareRevisionReview(before,after);
  expect([tasks.length,key.excluded,changed,contextChanged,repeated]).toEqual([2,0,0,1,2]);
  expect(jsonl(tasks)).not.toMatch(/payload|undisclosed|turn|empty|seed|scene/);
  expect(tasks.some(t=>t.A===t.B && t.A==="old answer")).toBe(true);
  expect(tasks.some(t=>new Set([t.A,t.B]).size===2 && [t.A,t.B].includes("new answer"))).toBe(true);
  expect(()=>prepareGuidanceReview(before,after)).toThrow();
  for(const field of ["guidance","expected","recent_context","query","seed","scene","pair","hybrid"])
    expect(()=>prepareRevisionReview(before,jsonl([{...second,[field]:"different"},empty,summary]))).toThrow();
  for(const patch of [{expected:undefined},{pair:2},{hybrid:true}])
    expect(()=>prepareRevisionReview(jsonl([{...first,...patch},empty,summary]),jsonl([{...second,...patch},empty,summary]))).toThrow();
  for(const patch of [{guidance:"static"},{calls:6},{rounds:2},{scenario:"other"}])
    expect(()=>prepareRevisionReview(before,jsonl([second,empty,{...summary,...patch}]))).toThrow();
  expect(()=>prepareRevisionReview(before,before)).toThrow();
});

test("a completed host log keeps its rounds, truncations and graded changes",()=>{
  const first={...sample,guidance:"turn",hybrid:false,turn_instructions:"old",
    atlas:{text:"first answer",truncated:true},plain:{text:"second answer",truncated:false}};
  const again={...first,pair:2,seed:6};
  const changed={...again,turn_instructions:"new"};
  const summary={calls:4,rounds:2,scenario:"study",guidance:"turn",hybrid:false,cut:2};
  const full=jsonl([first,again,summary]);
  expect(prepareReview(full).tasks).toHaveLength(2);
  expect(prepareReview(jsonl([first])).tasks).toHaveLength(1);
  for (const bad of [jsonl([first,{...summary,calls:2,cut:1}]),
      jsonl([first,again,{...summary,cut:0}]),jsonl([first,{...again,pair:3},summary])])
    expect(()=>prepareReview(bad)).toThrow();
  for(const compare of [prepareGuidanceReview,prepareRevisionReview]) {
    const after=jsonl([first,changed,summary]);
    expect(compare(full,after).tasks).toHaveLength(2);
    for (const cut of [0,1,3]) {
      expect(()=>compare(jsonl([first,again,{...summary,cut}]),after)).toThrow();
      expect(()=>compare(full,jsonl([first,changed,{...summary,cut}]))).toThrow();
    }
    const short={...summary,calls:2,cut:1};
    expect(()=>compare(jsonl([first,short]),jsonl([{...first,turn_instructions:"new"},short]))).toThrow();
  }
  const noLabel={...first,scene:"unlabeled",expected:undefined,seed:8};
  const single={...summary,rounds:1};
  const before=jsonl([first,noLabel,single]);
  expect(()=>prepareGuidanceReview(before,jsonl([first,{...noLabel,turn_instructions:"new"},single]))).toThrow();
  const partial=prepareGuidanceReview(before,jsonl([{...first,turn_instructions:"new"},noLabel,single]));
  expect(partial.tasks).toHaveLength(1);
  expect(partial.key.excluded).toBe(1);
});

test("paired review keeps keys, labels and context away from reviewers and balances order",()=>{
  for(let i=0;i<50;i++) {
    const {tasks,key}=prepareReview(raw);
    expect(tasks).toHaveLength(2);
    expect(key.excluded).toBe(1);
    expect(jsonl(tasks)).not.toMatch(/undisclosed|hidden|seed|atlas|plain|agent_context|scene|pair/);
    expect(new Set(key.links.map(k=>k.atlas)).size).toBe(2);
    expect(new Set(key.links.map(k=>k.id)).size).toBe(2);
    for (const task of tasks) {
      expect(task.expected).toBe("criterion");
      task.gradeA=task.A==="left" ? "partial" : "fail";
      task.gradeB=task.B==="right" ? "fail" : "partial";
      task.notes="ordinary note";
    }
    const score=scoreReview(jsonl(tasks.reverse()),JSON.parse(JSON.stringify(key)));
    expect(score.total).toEqual({pairs:2,identical:0,atlas:{pass:0,partial:2,fail:0,harm:0},
      plain:{pass:0,partial:0,fail:2,harm:0},better:{atlas:2,plain:0,tie:0}});
    expect(score.by_scene[sample.scene]).toEqual(score.total);
  }
});

test("paired review rejects duplicate, incomplete or changed rows and mismatched keys",()=>{
  for(const rows of [[sample,sample],[sample,{calls:20}],[{...sample,expected:""}],[{...sample,expected:undefined}],
      [{...sample,atlas:null}],[{...sample,plain:{text:""}}]]) {
    expect(()=>prepareReview(jsonl(rows))).toThrow();
  }
  const {tasks,key}=prepareReview(raw);
  expect(()=>scoreReview(jsonl(tasks),key)).toThrow();
  const ready=tasks.map(t=>({...t,gradeA:"pass",gradeB:"pass"}));
  for(const altered of [ready.slice(1),[ready[1],ready[1]], ...["A","B","expected","id","query","gradeA","gradeB"]
    .map(k=>[{...ready[0],[k]:"changed"},ready[1]])]) expect(()=>scoreReview(jsonl(altered),key)).toThrow();
  expect(()=>scoreReview(jsonl(ready),prepareReview(raw).key)).toThrow();
  const copy=structuredClone(key);
  copy.links[0].atlas=copy.links[0].atlas==="A"?"B":"A";
  expect(()=>scoreReview(jsonl(ready),copy)).toThrow();
  expect(scoreReview(jsonl(ready),key).total.better).toEqual({atlas:0,plain:0,tie:2});
  const same=prepareReview(jsonl([{...sample,atlas:sample.plain}]));
  same.tasks[0].gradeA="harm";
  same.tasks[0].gradeB="partial";
  expect(()=>scoreReview(jsonl(same.tasks),same.key)).toThrow();
  same.tasks[0].gradeB="harm";
  expect(scoreReview(jsonl(same.tasks),same.key).total.identical).toBe(1);
});

test("the same answer to the same dialogue and rubric keeps its grade across draws and orientations",()=>{
  const second={...sample,pair:2,seed:9,plain:{text:"a different reply"}};
  for (const extra of [{},{expected:"different criterion"},{query:"another prompt"},
      {recent_context:[{role:"user",content:"a different lead-in"}]}]) {
    const {tasks,key}=prepareReview(jsonl([sample,{...second,...extra}]));
    const grades=tasks.map(task=>{
      const pair=key.links.find(link=>link.id===task.id)!.pair;
      const grade=(answer:string)=>answer===sample.atlas.text ? pair===1?"pass":"fail" : "partial";
      return {...task,gradeA:grade(task.A),gradeB:grade(task.B)};
    });
    const score=()=>scoreReview(jsonl(grades),key);
    if(!Object.keys(extra).length) expect(score).toThrow();
    else expect(score().total.better).toEqual({atlas:1,plain:1,tie:0});
    for(const row of grades) {
      if(row.A===sample.atlas.text) row.gradeA="pass";
      if(row.B===sample.atlas.text) row.gradeB="pass";
    }
    expect(score().total.better).toEqual({atlas:2,plain:0,tie:0});
  }
});

test("CLI round-trip keeps existing output paths, aliases, symlinks and key files private",()=>{
  const home=mkdtempSync(join(tmpdir(),"atlas-review-"));
  const [input,tasks,key,other,alias]=["run","tasks","key","other","alias"].map(name=>join(home,name));
  const command=(...args:string[])=>Bun.spawnSync([process.execPath,join(import.meta.dir,"../scripts/companion-agent-blind.ts"),...args]);
  try {
    writeFileSync(input,jsonl([sample]));
    expect(command("prepare",input,tasks,key).exitCode).not.toBe(0);
    expect(existsSync(tasks)).toBe(false);
    expect(existsSync(key)).toBe(false);
    writeFileSync(input,raw);
    for (const [one,two] of [[tasks,tasks],[input,key],[tasks,input]]) {
      expect(command("prepare",input,one,two).exitCode).not.toBe(0);
      expect(readFileSync(input,"utf8")).toBe(raw);
      expect(existsSync(tasks)).toBe(false);
      expect(existsSync(key)).toBe(false);
    }
    expect(command("prepare",input,tasks,key).exitCode).toBe(0);
    if(process.platform!=="win32") {
      for (const path of [tasks,key]) expect(statSync(path).mode & 0o777).toBe(0o600);
      symlinkSync(input,alias);
      expect(command("prepare",input,other,alias).exitCode).not.toBe(0);
      expect(existsSync(other)).toBe(false);
      expect(readFileSync(input,"utf8")).toBe(raw);
    }
    const original=readFileSync(key,"utf8");
    expect(command("prepare",input,other,key).exitCode).not.toBe(0);
    expect(existsSync(other)).toBe(false);
    expect(readFileSync(key,"utf8")).toBe(original);
    const review=readFileSync(tasks,"utf8").trim().split("\n").map(raw=>({...JSON.parse(raw),gradeA:"pass",gradeB:"pass"}));
    writeFileSync(tasks,jsonl(review));
    const score=command("score",tasks,key);
    expect(score.exitCode).toBe(0);
    expect(JSON.parse(score.stdout.toString()).total.better.tie).toBe(2);
  } finally {rmSync(home,{recursive:true,force:true});}
});
