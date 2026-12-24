import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const details = {companion_details:true, unverified_speaker:false};
function register() {
  const f = companionFixture();
  const put = (event:string, subject:string, predicate:string, object:string, source:string, link=false, scope="agent:wren") =>
    f.seed(event, at(1), source, {kind:"assertion",subject,predicate,object,object_entity:link,scope});
  const events = async (query:string, options:Record<string,unknown> = details) =>
    (await f.recall(query,at(7),options)).memories.map(m=>m.supports[0].event_id).sort();
  return {...f,put,events};
}

test("a shared topic alone cannot supply personal facts on public or unrelated turns",async()=>{
  const f = register();
  try {
    f.put("sam","Sam Smithe","works_at","Parish Hospital","Sam Smithe works at Parish Hospital.");
    f.put("short","Sam","job","Clerk","Sam is a clerk.");
    f.put("sami","Sami Johnson","works_at","East School","Sami Johnson works at East School.");
    f.put("jo","Jo Hill","works_at","Wild Sea","Jo Hill works at Wild Sea.");
    f.put("title","Kira","job_title","Field operator","Kira is a field operator.");
    f.put("home","Alex","works_for","Bell Paper","I work for Bell Paper.",false,"user:alex");
    f.put("family","Alex","married_to","Devin","I am married to Devin.",true);
    f.put("child","Jo Hill","parent_of","Robin","Jo Hill is Robin’s parent.",true);
    f.put("dog","Alex","has_dog","Pip","My dog is Pip.",true);
    f.put("ride","Jo Hill","drives","Blue hatchback","Jo Hill drives a blue hatchback.");
    f.put("speech","Alex","speaks","Italian","I speak Italian.");
    f.put("goal","Alex","goal","Open a cafe","I want to open a cafe.");
    f.put("printer","Office bulletin","notice","Printer jobs are released at the kiosk","Printer jobs are released at the kiosk.");
    for (const options of [details, {}, {companion:false}, {companion:false,unverified_speaker:false}]) {
      expect(await f.events("How do I release printer jobs at the kiosk?",options)).toEqual(["printer"]);
      expect(await f.events("How does it work?",{...options,recent_context:[{role:"user",content:"I saw Jo Hill."}]})).toEqual([]);
      for (const query of [
        "What jobs does Kim have?", "Which Sam changed jobs?", "Are workplace jobs regulated?",
        "What jobs are open at the company?", "How can I do my job?", "How does SQL work?",
        "Tell me about job applications.", "What is a decision tree?", "I had a rough day at work.",
        "Do dogs bark?", "How many children can fit in a van?", "Tell me about family law.",
        "Are bikes safe?", "What is the official language of Japan?", "How do I speak Spanish?",
      ]) {
        const answer=await f.recall(query,at(7),{...options,token_budget:8000});
        expect(answer.memories.map(m=>m.subject),query).toEqual([]);
        expect(answer.context,query).toBe("");
        expect(answer.agent_context??"",query).not.toMatch(/Parish Hospital|Bell Paper|Devin|East School|Wild Sea|Field operator|Italian/);
      }
    }
  } finally { f.store.close(); }
});

test("occupations, employers and spoken languages bind the whole name and requested value",async()=>{
  const f=register();
  try {
    f.put("clerk","Jo Hill","job_title","Clerk","Jo Hill works as a clerk.");
    f.put("guide","Jo Hill","occupation","Tour guide","Jo Hill is also a tour guide.");
    f.put("shop","Jo Hill","works_at","Wild Sea","Jo Hill works at Wild Sea.");
    f.put("villa","Jo","works_at","Garden Villa","Jo works at Garden Villa.");
    f.put("cook","Jo","job_title","Cook","Jo is a cook.");
    f.put("coach","Alex","job_title","Coach","I am a coach.");
    f.put("it","Jo","speaks","Italian","Jo speaks Italian.");
    f.put("fr","Jo Hill","speaks","French","Jo Hill speaks French.");
    f.put("nl","Alex","speaks","Dutch","I speak Dutch.");
    for (const q of ["What jobs does Jo Hill have?", "What are Jo Hill’s jobs?", "List Jo Hill's current jobs."])
      expect(await f.events(q),q).toEqual(["clerk","guide"]);
    expect(await f.events("What are my jobs?")).toEqual(["coach"]);
    expect(await f.events("What jobs does Jo Hall have?")).toEqual([]);
    expect(await f.events("Where does Jo Hill work?")).toEqual(["shop"]);
    expect(await f.events("Does Jo Hill work at Wild Sea?")).toEqual(["shop"]);
    expect(await f.events("Does Jo Hill work at Garden Villa?")).toEqual([]);
    expect(await f.events("Does Jo Hill speak Italian?")).toEqual([]);
    expect(await f.events("What languages do I speak?")).toEqual(["nl"]);
    expect(await f.events("What languages does Jo Hill speak?")).toEqual(["fr"]);
    expect(await f.events("What jobs does she have?",{...details,recent_context:[{role:"user",content:"I meant Jo Hill."}]}))
      .toEqual(["clerk","guide"]);
    f.remove("clerk");
    expect(await f.events("What jobs does Jo Hill have?")).toEqual(["guide"]);
  } finally { f.store.close(); }
});

test("work overviews retain the speaker and supported project details within their scope",async()=>{
  const f=register();
  try {
    f.put("own","Alex","works_for","Moor Studio","I work for Moor Studio.",false,"user:alex");
    f.put("role","Alex","job_title","Sculptor","I am a sculptor.");
    f.put("project","Alex","maintains","Beacon","I maintain Beacon.",true);
    f.put("duty","Beacon","responsibility","Polish the brass","Beacon requires brass polishing.");
    f.put("goal","Beacon","goal","Reopen in May","The Beacon goal is to reopen in May.");
    f.put("cross","Beacon","decision","Use glass","Beacon will use glass.",false,"business:alex");
    f.put("other","Jo","works_for","River Gallery","Jo works for River Gallery.");
    f.put("unrelated","Marsh","goal","Sell the farm","The goal for Marsh is to sell the farm.");
    f.put("home","Alex","married_to","Devin","I am married to Devin.",true,"user:alex");
    for (const q of ["Tell me about my work.", "What am I currently working on?", "Give me an overview of my work."])
      expect(await f.events(q),q).toEqual(["duty","goal","own","project","role"]);
    expect(await f.events("Tell me about my family.")).toEqual(["home"]);
    expect(await f.events("What do you know about me?")).toEqual(expect.arrayContaining(["home","own"]));
    f.remove("project");
    expect(await f.events("Tell me about my work.")).toEqual(["own","role"]);
  } finally { f.store.close(); }
});

test("a project detail cannot outlive its omitted work link during packing",async()=>{
  const f=register();
  try {
    f.put("project","Alex","maintains","Beacon","I maintain Beacon.",true);
    f.seed("goal",at(2),"Beacon aims to open.",{kind:"assertion",subject:"Beacon",predicate:"goal",object:"Open",importance:1});
    const query="Tell me about my work.";
    const full=await f.recall(query,at(7),{companion:false});
    const token_budget=memoryTokens(full.context.split("\n").find(line=>line.includes(" | goal | "))!);
    const read=()=>f.recall(query,at(7),{companion:false,token_budget});
    expect((await read()).memories.map(m=>m.predicate)).toEqual(["goal"]);
    const pending=read();
    f.remove("project");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await read()).memories).toEqual([]);
  } finally { f.store.close(); }
});
