import {expect,test} from "bun:test";
import {chmodSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {message,reasonCases,trialCases} from "../scripts/companion-native-cases.ts";
import {routingQuestions} from "../scripts/test-companion-native.ts";
import {admissionQuestion,graphAreaQuestion,relationshipQuestion,JevClient,type JevQuestion} from "../src/jev.ts";
import {auditorState} from "../src/memory-admission.ts";

const latest=message(reasonCases[0],1),prior=message(reasonCases[1],0);
const state={...auditorState(latest,[prior]),companion_curation:true};

test("only companion curation asks JEV to consider everyday firsthand events",async()=>{
  const event=auditorState(message(trialCases[2],0),[]);
  const questions:JevQuestion[]=[];
  const client=new JevClient();
  // Inspect the actual question at dispatch. No network or simulated classification.
  client.decide=async(_,question)=>{questions.push(question);throw new Error("inspection only");};
  for(const input of [event,{...event,companion_curation:"true"},{...event,companion_curation:true}])
    await expect(client.auditAdmission(input)).rejects.toThrow("inspection only");
  const [standard,invalid,companion]=questions;
  expect(standard).toEqual(admissionQuestion());
  expect(invalid).toEqual(standard);
  const {durable_candidate:ordinary,...other}=standard.criteria;
  const {durable_candidate:personal,...remaining}=companion.criteria;
  expect(remaining).toEqual(other);
  expect(personal).toContain(ordinary);
  for(const term of ["firsthand account","ordinary","quotation","hypothetical","rehearsal"]) {
    expect(personal).toContain(term);
    expect(ordinary).not.toContain(term);
  }
});

test("the JEV routing probe asks three independent worker questions about a single exchange",()=>{
  const candidate={id:"earlier",scope:"agent:wren",subject:"a later bus",predicate:"agent_favors",
    object:"night workers need a way home",valid_from:prior.occurred_at,valid_to:null} as const;
  const areas=[{id:"area_0",label:"agent:wren: a later bus (episode)"}];
  expect(routingQuestions()).toEqual([
    {kind:"admission",state,question:admissionQuestion(true)},
    {kind:"graph_area",state,question:graphAreaQuestion(areas)},
    {kind:"relationship",state:{...state,candidate},question:relationshipQuestion()},
  ]);
});

// Only a preloaded, network-disabled subprocess receives the synthetic
// credential. These tests cannot produce a successful provider decision.
function trial() {
  const dir=mkdtempSync(join(tmpdir(),"atlas-jev-"));
  const guard=join(dir,"offline.ts"),file=join(dir,"jev.env");
  const expected={
    model:"jev-1.14.0",
    state:{...auditorState(message(trialCases[0],0),[]),companion_curation:true},
    questions:{decision:admissionQuestion(true)},
  };
  writeFileSync(guard,`
    let called=false;
    const expected=${JSON.stringify(expected)};
    if (process.argv[2]==="--jev-routing") expected.state=${JSON.stringify(state)};
    globalThis.fetch=async (input,init)=>{
      const headers=new Headers(init.headers);
      if (called || String(input)!=="https://api.typesafe.ai/v1/systemone" ||
          init.method!=="POST" || init.redirect!=="manual" || init.verbose!==false ||
          init.proxy!==false || init.tls?.rejectUnauthorized!==true ||
          headers.get("Authorization")!=="Bearer offline-jev-example" || headers.has("ChatGPT-Account-ID") ||
          !Bun.deepEquals(JSON.parse(init.body),expected)) process.exit(77);
      called=true;
      switch (process.env.PROBE_FAILURE) {
        case "transport": throw Error("sensitive upstream error");
        case "redirect": return new Response("sensitive redirect",{status:307,headers:{Location:"https://other.invalid/"}});
        case "malformed": return new Response("sensitive invalid payload");
        case "unexpected": return Response.json({model:"sensitive-model",answers:{decision:{type:"choice",choice:"sensitive"}}});
        default: process.exit(77);
      }
    };
    if (process.env.PROBE_KEY) process.env.THE_ATLAS_JEV_API_KEY=process.env.PROBE_KEY;
    Object.assign(process.env,JSON.parse(process.env.PROBE_SETTINGS));
    delete process.env.PROBE_SETTINGS;
  `,{mode:0o600});
  async function run(mode:string,paths:string[]=[],key?:string,failure?:string,settings:Record<string,string|undefined>={}) {
    const p=Bun.spawn([process.execPath,"--no-env-file","--preload",guard,
      "scripts/test-companion-native.ts",mode,...paths],{
      env:{PATH:process.env.PATH,HOME:dir,THE_ATLAS_CODEX_HOME:dir,OPENAI_API_KEY:"other-api-credential",
        THE_ATLAS_JEV_MODEL:"ambient-model",PROBE_SETTINGS:JSON.stringify(settings),
        PROBE_FAILURE:failure,PROBE_KEY:key},stdin:"ignore",stdout:"pipe",stderr:"pipe"});
    const [exit,stdout,stderr]=await Promise.all([p.exited,new Response(p.stdout).text(),new Response(p.stderr).text()]);
    expect(stderr).toBe("");
    for(const text of [dir,"offline-jev-example","other-api-credential","sensitive","other.invalid",
      "jev-1.14.0","gpt-6-luna",trialCases[0].content,latest.content,prior.content]) expect(stdout).not.toContain(text);
    const row=JSON.parse(stdout);
    expect(row).not.toHaveProperty("model");
    expect(row.requests).toEqual({subscription:0,jev:failure?1:0});
    expect(row.tokens).toEqual({input:0,output:0});
    if (failure) {
      expect(exit).toBe(1);
      expect(row).toMatchObject({state:"failed",mode:mode.slice(2).replace("-","_"),failures:1,metrics:{rows:[]}});
    } else {
      expect(exit).toBe(row.stage==="complete"?0:2);
      expect(row.state).toBe(row.stage==="complete"?"configured_offline":"not_run");
      expect(row.failures).toBe(0);
    }
    return row;
  }
  const fromWorker=(mode:string,settings:Record<string,string|undefined>,failure?:string)=>
    run(mode,[],undefined,failure,settings);
  return {run,fromWorker,file,close:()=>rmSync(dir,{recursive:true,force:true})};
}

test("JEV configuration is independent of a subscription and never falls back from a bad file",async()=>{
  const {run,file,close}=trial();
  const mode="--jev-check",key="offline-jev-example";
  try {
    expect((await run(mode)).stage).toBe("jev");
    expect((await run("--jev-admission")).stage).toBe("jev");
    expect((await run("--jev-routing")).stage).toBe("jev");
    expect((await run("--jev-routing",[],"other-api-credential")).stage).toBe("jev");
    expect((await run(mode,[],"other-api-credential")).stage).toBe("jev");
    expect(await run(mode,[],key)).toMatchObject({mode:"jev_configuration",stage:"complete"});
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY="+key+"\n",{mode:0o600});
    expect((await run(mode,[file])).stage).toBe("complete");
    expect((await run("--jev-admission",[file,file],key)).stage).toBe("configuration");
    expect((await run("--jev-routing",[file,file],key)).stage).toBe("configuration");
    expect((await run("--jev-admission",["relative"],key)).stage).toBe("jev");
    symlinkSync(file,file+".link");
    expect((await run("--jev-admission",[file+".link"],key)).stage).toBe("jev");
    chmodSync(file,0o644);
    expect((await run("--jev-admission",[file],key)).stage).toBe("jev");
    chmodSync(file,0o600);
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY="+key+"\nOTHER=sensitive");
    expect((await run("--jev-admission",[file],key)).stage).toBe("jev");
  } finally {close();}
});

test.skipIf(process.platform!=="linux")("JEV trials without a path respect the worker's choice of credential source",async()=>{
  const {run,fromWorker,file,close}=trial();
  const key="offline-jev-example";
  try {
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY="+key+"\n",{mode:0o600});
    for (const settings of [
      {THE_ATLAS_JEV_API_KEY_FILE:file},
      {THREADATLAS_JEV_API_KEY_FILE:file},
      {THREADATLAS_JEV_API_KEY:key},
    ]) {
      expect((await fromWorker("--jev-check",settings)).stage).toBe("complete");
      // Only the network-disabled subprocess can reach this point. It
      // checks the selected key at the dispatch boundary and stops.
      expect((await fromWorker("--jev-routing",settings,"transport")).stage).toBe("jev_unavailable");
    }
    for (const settings of [
      {THE_ATLAS_JEV_API_KEY:key,THREADATLAS_JEV_API_KEY_FILE:""},
      {THREADATLAS_JEV_API_KEY:key,THE_ATLAS_JEV_API_KEY_FILE:file},
    ]) {
      expect((await fromWorker("--jev-check",settings)).stage).toBe("jev");
      expect((await fromWorker("--jev-admission",settings)).stage).toBe("jev");
    }
    // An explicit trial file remains independent of worker settings.
    const ignored={THE_ATLAS_JEV_API_KEY_FILE:"",THE_ATLAS_JEV_URL:"https://other.invalid/"};
    expect((await run("--jev-check",[file],"other-api-credential",undefined,ignored)).stage).toBe("complete");
    expect((await run("--jev-routing",[file],"other-api-credential","transport",ignored)).stage).toBe("jev_unavailable");
    chmodSync(file,0o644);
    expect((await fromWorker("--jev-check",{THE_ATLAS_JEV_API_KEY_FILE:file})).stage).toBe("jev");
  } finally {close();}
},15_000);

test("a worker credential for another endpoint cannot be used for a TypeSafe trial",async()=>{
  const {fromWorker,file,close}=trial();
  const key="offline-jev-example";
  try {
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY="+key+"\n",{mode:0o600});
    for (const setting of ["THE_ATLAS_JEV_URL","THREADATLAS_JEV_URL"]) {
      for (const url of ["", "https://other.invalid/", "https://api.typesafe.ai/v1/systemone?scope=other"]) {
        const direct={[setting]:url,THE_ATLAS_JEV_API_KEY:key};
        const byFile={[setting]:url,THE_ATLAS_JEV_API_KEY_FILE:file};
        expect((await fromWorker("--jev-check",direct)).stage).toBe("jev");
        expect((await fromWorker("--jev-routing",direct)).stage).toBe("jev");
        expect((await fromWorker("--jev-admission",byFile)).stage).toBe("jev");
      }
      const normalized={[setting]:"https://API.TYPESAFE.AI:443/v1/systemone",THE_ATLAS_JEV_API_KEY:key};
      expect((await fromWorker("--jev-check",normalized)).stage).toBe("complete");
    }
  } finally {close();}
},15_000);

test("JEV measurements send one typed synthetic question per request and stop at the first failure",async()=>{
  const {run,file,close}=trial();
  try {
    writeFileSync(file,"THE_ATLAS_JEV_API_KEY=offline-jev-example\n",{mode:0o600});
    const mode="--jev-admission";
    expect((await run(mode,[file],undefined,"transport")).stage).toBe("jev_unavailable");
    expect(await run(mode,[],"offline-jev-example","redirect")).toMatchObject({
      stage:"jev_http_error",failure:{provider:"jev",http_status:307}});
    for (const failure of ["malformed","unexpected"])
      expect((await run(mode,[file],undefined,failure)).stage).toBe("jev_invalid_response");
    expect((await run("--jev-routing",[file],undefined,"unexpected")).stage).toBe("jev_invalid_response");
    expect(await run("--jev-routing",[],"offline-jev-example","redirect")).toMatchObject({
      stage:"jev_http_error",failure:{provider:"jev",http_status:307}});
  } finally {close();}
});
