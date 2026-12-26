import {expect,test} from "bun:test";
import {replyCases,replyTransferCases,type ReplyCase} from "../scripts/companion-reply-cases.ts";
import {prepareStudy,readStudy,requests,retrievalSummary,reviewReplies,scoreReplies} from "../scripts/companion-reply-study.ts";

const lines=(items:unknown[])=>items.map(row=>JSON.stringify(row)).join("\n");

test("reply study keeps rubric, revision labels and withdrawn sources out of host messages",async()=>{
  const owner=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const cases=await replyCases();
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(owner);
  const study=prepareStudy(cases);
  expect(retrievalSummary(cases)).toMatchObject({turns:28,no_sources_expected:8});
  expect(new Set(study.rows.map(r=>r.seed)).size).toBe(cases.length);
  expect(new Set(study.rows.map(r=>r.id)).size).toBe(cases.length);
  for(const [index,row] of requests(study).entries()) {
    const c=study.rows[index];
    expect(Object.keys(row)).toEqual(["id","seed","messages"]);
    expect(row.messages[0].role).toBe("system");
    expect(row.messages.at(-1)?.role).toBe("user");
    expect(row.messages.at(-1)?.content.endsWith("\n"+c.query)).toBeTrue();
    expect(row.messages.slice(1,-1)).toEqual([...(c.recent_context??[])]);
    const prompt=JSON.stringify(row.messages);
    expect(prompt).not.toContain(c.scene);
    expect(prompt).not.toContain(c.expected);
    for (const source of c.required) expect(prompt).not.toContain(source);
    expect(row.messages[0].content).not.toMatch(/Yara|Noel|Devin|Pilar|Mara|violin case|curtain call|fishing line/);
    if(c.agent_context) {
      expect(row.messages.at(-1)!.content.split(c.agent_context)).toHaveLength(2);
      expect(row.messages[0].content).not.toContain(c.agent_context);
    }
    if(!c.required.length) {
      expect(c.supplied,c.scene).toEqual([]);
      expect(c.agent_context,c.scene).not.toMatch(/Yara|Noel|Devin|Pilar|fishing line|orchestra|silver button|violin case/);
    }
  }
  const lookup=(name:string)=>cases.find(c=>c.scene===name)!;
  expect(lookup("recital/reciprocal").supplied).toEqual(["in/1","out/1"]);
  expect(lookup("recital/corrected").agent_context).not.toContain("Yara");
  expect(lookup("recital/second").supplied).toEqual(["out/1"]);
  expect(lookup("show/assistant-only").supplied).toEqual(["view/1"]);
  for(const scene of ["show/user-only","show/reasons"]) {
    expect(lookup(scene).agent_context).toContain("missed the bows after my costume change");
    expect(lookup(scene).expected).toContain("missed the bows after changing costume");
  }
  expect(lookup("show/incident").supplied).toEqual(["cloth/1"]);
},15_000);

test("transfer stories keep new accounts separate from older equipment, speech and ordinary tasks",async()=>{
  const cases=await replyTransferCases();
  expect(retrievalSummary(cases)).toMatchObject({turns:12,no_sources_expected:6});
  const lookup=(name:string)=>cases.find(c=>c.scene===name)!;
  expect(lookup("equipment/exchange").supplied).toEqual(["lens/1","stand/1"]);
  expect(lookup("equipment/return").agent_context).not.toContain("Cyrus");
  expect(lookup("equipment/rumor").agent_context).not.toContain("Dalia");
  expect(lookup("regatta/lost").agent_context).not.toContain("Trust your stroke");
  const study=prepareStudy(cases),inputs=requests(study);
  for (const [i,row] of inputs.entries()) {
    expect(row.messages[0].content).not.toMatch(/Dalia|Cyrus|Kai|Remy|Noor|turquoise|thirteen lanterns/i);
    expect(JSON.stringify(row.messages)).not.toContain(study.rows[i].expected);
    if (study.rows[i].scene==="fresh/reminder") {
      expect(row.messages.map(r=>r.role)).toEqual(["system","user","assistant","user"]);
      expect(row.messages[1].content).toContain("turquoise");
      expect(row.messages[3].content).not.toContain("turquoise");
    }
  }
},15_000);

// Authored text exercises only the file exchange and scoring. These are
// never supplied to providers or treated as measured model completions.
function fixture(change=false) {
  const cases:ReplyCase[]=[
    {scene:"one",query:"Which color?",required:["a/1"],supplied:["a/1"],agent_context:"Blue",
      turn_instructions:change?"Give one color.":"Answer.",expected:"Blue only."},
    {scene:"two",query:"When?",required:[],supplied:[],agent_context:"",turn_instructions:"",expected:"Unknown."},
    {scene:"three",query:"Who?",required:["b/1"],supplied:change?["b/1"]:[],
      agent_context:change?"Tara":"",turn_instructions:"",expected:"Tara."},
  ];
  const study=prepareStudy(cases);
  const input=lines(requests(study));
  const answers=study.rows.map(({id,scene})=>({id,text:scene==="two"?"Unknown":change?"Second":"First",
    truncated:!change && scene==="three"})).reverse();
  return {study,input,answers,run:readStudy(study,input,lines(answers))};
}

test("reply pairing uses scene and seed even when shuffled and scores all pairs and matched subsets",()=>{
  const before=fixture(),after=fixture(true);
  const {tasks,review}=reviewReplies(before.run,after.run);
  expect(tasks).toHaveLength(3);
  expect(new Set(tasks.map(t=>t.id)).size).toBe(3);
  for(const t of tasks) {
    expect(Object.keys(t).sort()).toEqual(["A","B","expected","gradeA","gradeB","id","notes","query"]);
    expect(t.gradeA).toBeNull();
    expect(t.gradeB).toBeNull();
    t.gradeA=t.A==="First"?"partial":"pass";
    t.gradeB=t.B==="First"?"partial":"pass";
  }
  const counts=scoreReplies(lines(tasks.reverse()),review);
  expect(counts.all).toMatchObject({pairs:3,identical:1,plain:{pass:1,partial:2},atlas:{pass:3},better:{atlas:2,tie:1}});
  expect(counts.exact_before).toBe(2);
  expect(counts.exact_after).toBe(3);
  expect(counts.truncated_before).toBe(1);
  expect(counts.truncated_after).toBe(0);
  expect(counts.exact_sources_both?.pairs).toBe(2);
  expect(counts.supported_both?.pairs).toBe(1);
  expect(counts.no_source_controls?.identical).toBe(1);
  expect(counts.only_guidance_changed?.pairs).toBe(1);
  expect(counts.different_background?.pairs).toBe(1);
  expect(counts.unchanged_prompts?.pairs).toBe(1);
  expect(()=>scoreReplies(lines(tasks.slice(1)),review)).toThrow();
  tasks[0].query+="?";
  expect(()=>scoreReplies(lines(tasks),review)).toThrow();
});

test("reply study rejects partial, mismatched, duplicate and malformed responses and changed inputs",()=>{
  const a=fixture(),b=fixture(true);
  const {study,input,answers}=a;
  for (const bad of [
    answers.slice(1),[...answers,answers[0]],b.answers,
    ...[{text:" "},{truncated:null},{id:"unmatched"}].map(patch=>[{...answers[0],...patch},...answers.slice(1)]),
  ]) expect(()=>readStudy(study,input,lines(bad))).toThrow();
  expect(()=>readStudy(study,b.input,lines(answers))).toThrow();
  for (const patch of [{query:"New"},{expected:"Different"},{required:["unexpected"]},{seed:-1},
      {recent_context:[{role:"user",content:"Changed"}]}]) {
    const run=structuredClone(b.run);
    Object.assign(run.study.rows[0],patch);
    expect(()=>reviewReplies(a.run,run)).toThrow();
  }
});
