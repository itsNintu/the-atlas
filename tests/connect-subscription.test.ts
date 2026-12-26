import {test,expect} from "bun:test";
import {chmodSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {connectLifecycle,progress} from "../scripts/test-connect-subscription.ts";
import type {MemoryInference} from "../src/inference.ts";

// The assertions below are explicitly authored. No transport, provider or
// billing claims can be made by calling the lifecycle directly.
const examples=new Map<string,[string,string,string]>([
  ["I always prefer bergamot tea for breakfast.",["Alex","prefers_for_breakfast","bergamot tea"]],
  ["I chose marigold glazing for my private Pomelo project.",["Pomelo","glazing","marigold glazing"]],
  ["Correction to my breakfast tea preference. My earlier mention of bergamot was a mistake. I always prefer jasmine tea.",
    ["Alex","prefers_for_breakfast","jasmine tea"]],
]);
function authored(failure?:string):MemoryInference{
  return {
    async audit(){
      return {model:"authored",choice:failure==="admission"?"unavailable":"durable_candidate",confidence:1,elapsed_ms:0};
    },
    async curate({event,allowed_scopes}){
      const [subject,predicate,object]=examples.get(event.content)!;
      return {decisions:[{kind:"assertion",scope:allowed_scopes[0],
        subject:failure==="subject"?"sensitive-person":subject,
        predicate:failure==="subject"?"sensitive-relation":failure==="unqualified"?"prefers":predicate,
        object:failure==="wrong"?"unsupported":object,confidence:.95,importance:.9,
        valid_from:event.occurred_at,valid_to:null,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates,incoming}){
      const targets=candidates.filter((c:any)=>failure!=="correction" &&
        incoming[0].object==="jasmine tea" && c.object==="bergamot tea").map((c:any)=>c.id);
      return [{index:0,duplicate_ids:[],unaffected_ids:candidates.map((c:any)=>c.id).filter((id:string)=>!targets.includes(id)),
        ...(targets.length?{change:{type:"correction",target_ids:targets}}:{})}];
    },
    async embed(){return {model:"disabled",vectors:[]};}
  };
}

test("authored Connect assertions exercise actual enrolled hosts, source proofs, withdrawal and revocation",async()=>{
  const p=progress();
  await connectLifecycle(authored(),p,origin=>expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/));
  expect(p.diagnostic).toBeUndefined();
  expect(p).toMatchObject({failures:0,enrolled:2,learned:3,confirmed:5,abstained:3,
    shared:true,followup:true,negative:true,isolated:true,corrected:true,withdrawn:true,revoked:true});
});
for(const failure of ["admission","wrong","correction"]){
  test("a successful job cannot substitute for evidence in Connect after a failed "+failure,async()=>{
    const p=progress();
    await expect(connectLifecycle(authored(failure),p,()=>{})).rejects.toThrow("trial_failed");
    expect(p.corrected).toBe(false);
    expect(p.revoked).toBe(false);
    expect(p.learned).toBe(failure==="correction"?3:0);
  });
}

test("a current but unselected claim reveals only the check, counts and allowlisted classifications",async()=>{
  for(const failure of ["subject","unqualified"]){
    const p=progress();
    await expect(connectLifecycle(authored(failure),p,()=>{})).rejects.toThrow("trial_failed");
    expect(p).toMatchObject({stage:"shared",learned:1,confirmed:0});
    expect(p.diagnostic).toEqual({check:"selection",state:"abstained",count:0,effective:true,
      claim:{kind:"assertion",subject:failure==="subject"?"other":"owner",
        field:failure==="subject"?"other":"generic",value:"item"}});
    expect(JSON.stringify(p)).not.toMatch(/sensitive|bergamot|breakfast|prefers|memory_|user:|portable/);
  }
});

// Only the synthetic, network-disabled child process gets these credentials.
// Every production transport attempt ends in failure. The only HTTP request
// that may leave the preload is one to the ephemeral loopback Connect server.
function harness(){
  const home=mkdtempSync(join(tmpdir(),"atlas-synthetic-"));
  const auth=join(home,"auth.json"),key=join(home,"jev.env"),guard=join(home,"offline.ts");
  const jevKey="offline-test-jev-key",refresh="offline-test-refresh";
  const signIn=(seconds=3600)=>{
    const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+seconds,
      "https://api.openai.com/auth":{chatgpt_account_id:"offline-account"}})).toString("base64url");
    writeFileSync(auth,JSON.stringify({tokens:{access_token:"offline."+payload+".synthetic",refresh_token:refresh}}),{mode:0o600});
  };
  const writeKey=(value=jevKey)=>writeFileSync(key,"THE_ATLAS_JEV_API_KEY="+value+"\n",{mode:0o600});
  signIn();
  writeKey();
  writeFileSync(guard,`
    const original=globalThis.fetch;
    let count=0;
    globalThis.fetch=async(input,options)=>{
      if(options?.proxy!==false || options.verbose!==false || options.redirect!=="manual")process.exit(77);
      if(typeof input==="string" && /^http:\\/\\/127\\.0\\.0\\.1:\\d+\\/v1\\//.test(input))return original(input,options);
      if(options.tls?.rejectUnauthorized!==true || options.method!=="POST")process.exit(77);
      const headers=new Headers(options.headers),body=JSON.parse(options.body),failure=process.env.PROBE_FAILURE;
      count++;
      if(String(input)==="https://api.typesafe.ai/v1/systemone"){
        if(count!==1 || !failure || headers.get("Authorization")!=="Bearer offline-test-jev-key" ||
           headers.has("ChatGPT-Account-ID") || body.model!=="jev-1.14.0" ||
           body.state.latest.content!=="I always prefer bergamot tea for breakfast.")process.exit(77);
        if(failure==="transport")throw Error("sensitive upstream error");
        if(failure==="redirect")return new Response("sensitive redirect",{status:307,headers:{Location:"https://other.invalid/"}});
        if(failure==="invalid")return new Response("sensitive invalid decision");
        const probabilities=Object.fromEntries(Object.keys(body.questions.decision.criteria)
          .map(key=>[key,Number(key==="durable_candidate")]));
        return Response.json({model:failure==="model"?"sensitive":body.model,usage:{input_tokens:1,output_tokens:1},
          answers:{decision:{type:"choice",choice:"durable_candidate",confidence:1,probabilities}}});
      }
      if(input!=="https://chatgpt.com/backend-api/codex/responses" || count!==2 ||
        !headers.get("Authorization")?.startsWith("Bearer offline.") || headers.get("ChatGPT-Account-ID")!=="offline-account" ||
        headers.has("OpenAI-Project") || body.model!=="gpt-6-luna" || body.store!==false ||
        body.stream!==true || body.tools.length!==0 || !body.input[0].content[0].text.includes("bergamot"))process.exit(77);
      if(failure==="stream")return new Response("sensitive invalid stream");
      if(failure==="denied")return new Response("sensitive refusal",{status:401});
      process.exit(77);
    };
  `,{mode:0o600});
  const run=async(args:string[],failure?:string)=>{
    const before=readFileSync(auth,"utf8");
    const child=Bun.spawn([process.execPath,"--no-env-file","--no-install","--preload",guard,
      join(import.meta.dir,"../scripts/test-connect-subscription.ts"),...args],{
      cwd:home,stdin:"ignore",stdout:"pipe",stderr:"pipe",env:{
        PATH:process.env.PATH,HOME:home,TMPDIR:home,BUN_RUNTIME_TRANSPILER_CACHE_PATH:"0",PROBE_FAILURE:failure,
        THE_ATLAS_DB:join(home,"forbidden.sqlite"),OPENAI_API_KEY:"sensitive-openai-key",
        THE_ATLAS_PROVIDER_API_KEY:"sensitive-atlas-key",THREADATLAS_PROVIDER_API_KEY:"sensitive-legacy-key",
        THE_ATLAS_JEV_API_KEY:"sensitive-other-key",THE_ATLAS_JEV_URL:"https://other.invalid/jev",
        THE_ATLAS_OPENAI_BASE_URL:"https://other.invalid/v1",THE_ATLAS_EMBEDDING_DISABLED:"false",
        THE_ATLAS_OAUTH_READ_ONLY:"false",THE_ATLAS_OPENAI_ROUTE:"default",HTTPS_PROXY:"http://127.0.0.1:1",
      }});
    const [exit,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect(err).toBe("");
    expect(exit).not.toBe(77);
    expect(readFileSync(auth,"utf8")).toBe(before);
    expect(readdirSync(home).sort()).toEqual(["auth.json","jev.env","offline.ts"]);
    expect(out).not.toMatch(/sensitive|offline[-.]|bergamot|jasmine|marigold|other\.invalid|\.sqlite|memory_|recall_/i);
    expect(out).not.toContain(home);
    return {exit,row:JSON.parse(out)};
  };
  return {home,key,auth,signIn,writeKey,refresh,run,close:()=>rmSync(home,{recursive:true,force:true})};
}

test("subscription Connect requires explicit separate credentials and leaves the sign-in untouched",async()=>{
  const h=harness(),check="--subscription-check",live="--subscription-service";
  try{
    const blocked=async(args:string[],stage:string)=>{
      const {exit,row}=await h.run(args);
      expect(exit).toBe(2);
      expect(row).toMatchObject({state:"not_run",stage,requests:{subscription:0,jev:0},enrolled:0});
    };
    for(const args of [[],[live,h.home],[live,h.home,h.key,"extra"],[live,h.home,"relative"],["--other",h.home,h.key]])
      await blocked(args,"configuration");
    chmodSync(h.key,0o644);
    await blocked([live,h.home,h.key],"jev");
    chmodSync(h.key,0o600);
    for(const duplicate of [h.refresh,"sensitive-openai-key","sensitive-atlas-key","sensitive-legacy-key"]){
      h.writeKey(duplicate);
      await blocked([live,h.home,h.key],"jev");
    }
    h.writeKey();
    h.signIn(20);
    await blocked([live,h.home,h.key],"oauth");
    h.signIn();
    chmodSync(h.auth,0o644);
    await blocked([live,h.home,h.key],"oauth");
    chmodSync(h.auth,0o400);
    const {exit,row}=await h.run([check,h.home,h.key]);
    expect(exit).toBe(0);
    expect(row).toMatchObject({state:"configured_offline",stage:"complete",requests:{subscription:0,jev:0},enrolled:0});
  }finally{h.close();}
},20000);

test("subscription Connect stops on invalid decisions or transport failures without billing fallback or redirects",async()=>{
  const h=harness();
  try{
    for(const failure of ["redirect","transport","invalid","model","denied","stream"]){
      const {exit,row}=await h.run(["--subscription-service",h.home,h.key],failure);
      const subscription=Number(["denied","stream"].includes(failure));
      expect(exit).toBe(1);
      expect(row).toMatchObject({state:"failed",stage:"preference",mode:"subscription_connect",failures:1,
        enrolled:2,learned:0,confirmed:0,embeddings:false,requests:{subscription,jev:1},
        usage:{subscription:0,jev:subscription}});
      if(failure==="redirect")expect(row.failure).toEqual({provider:"jev",http_status:307});
      if(failure==="denied")expect(row.failure).toEqual({provider:"subscription",http_status:401});
    }
  }finally{h.close();}
},20000);
