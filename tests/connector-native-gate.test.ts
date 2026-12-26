import {test,expect} from "bun:test";
import {mkdtempSync,rmSync,writeFileSync,existsSync,readdirSync,chmodSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";

import {syntheticProviders} from "./native-provider-fixture.ts";

// The release command uses its ordinary HTTP transports and fresh database.
async function harness(){
  const base=mkdtempSync(join(tmpdir(),"atlas-native-test-"));
  const target=join(base,"forbidden.sqlite");
  const {sink,calls,set}=syntheticProviders();
  async function run(...args:string[]){
    const child=Bun.spawn([process.execPath,"--no-env-file",join(import.meta.dir,"../scripts/test-connect-native.ts"),...args],
      {cwd:base,stdin:"ignore",stdout:"pipe",stderr:"pipe",env:{HOME:base,TMPDIR:base,PATH:"/usr/bin:/bin",BUN_RUNTIME_TRANSPILER_CACHE_PATH:"0",
        THE_ATLAS_DB:target,THE_ATLAS_WORKER:"false",OPENAI_API_KEY:"sensitive-test-do-not-print",
        THE_ATLAS_OPENAI_BASE_URL:sink.url.origin+"/forbidden",THE_ATLAS_EMBED_URL:sink.url.origin+"/forbidden",
        THE_ATLAS_CREDENTIAL_FILE:join(base,"missing"),THE_ATLAS_INFERENCE_COMMAND:'["never-run"]'}});
    const [out,err,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
    expect(out).not.toContain("sensitive-test-do-not-print");
    expect(err).toBe("");
    expect(existsSync(target)).toBe(false);
    expect(out).not.toMatch(/bergamot|jasmine|marigold|juniper|proj_fixture|secret|\.sqlite/i);
    return {code,result:JSON.parse(out)};
  }
  return {base,calls,run,local:()=>run("--loopback-fixture",sink.url.origin),set,
    close:async()=>{await sink.stop(true);rmSync(base,{recursive:true,force:true})}};
}

test("native release gate requires isolated, explicitly named credentials and ignores ambient configuration",async()=>{
  const h=await harness();
  try{
    const bad=join(h.base,"unsafe.json");
    writeFileSync(bad,JSON.stringify({purpose:"different",project:"proj_fixture",openai_key:"sensitive-test-do-not-print"}));
    chmodSync(bad,0o644);
    for(const args of [[],["--loopback-fixture","https://example.invalid"],["--approved-isolated",bad],
        ["--approved-isolated","relative.json"],["--loopback-fixture","http://127.0.0.1:7/a"]]){
      const v=await h.run(...args);
      expect(v.code).toBe(2);
      expect(v.result.state).toBe("open");
    }
    chmodSync(bad,0o600);
    expect((await h.run("--approved-isolated",bad)).code).toBe(2);
    expect(h.calls).toEqual([]);
    expect(readdirSync(h.base)).toEqual(["unsafe.json"]);
  }finally{await h.close()}
});

test("native release rehearsal checks actual request and parsed answer, fails on wrong output or provider hold, never claims live verification",async()=>{
  const h=await harness();
  try{
    for(const outcome of ["respond","incorrect","hold"]){
      h.set(outcome);
      const {code,result}=await h.local();
      expect(result.mode).toBe("loopback_fixture");
      expect(result.live).toBe(false);
      if(outcome==="respond"){
        expect(result).toMatchObject({state:"passed_fixture",messages:4,withdrawn:true});
        expect(result.answers).toBe(8);
        expect(result.requests.embeddings).toBeGreaterThanOrEqual(4);
        expect(code).toBe(0);
      }else{
        expect(code).toBe(1);
        expect(result.state).toBe("failed");
      }
      expect(readdirSync(h.base)).toEqual([]);
    }
    expect([...new Set(h.calls)].sort()).toEqual(["/jev","/v1/embeddings","/v1/responses"]);
  }finally{await h.close()}
},20000);

for(const outcome of ["wrong_admission_model","missing_usage","wrong_area_model","wrong_relationship_model","wrong_query_model",
    "different_query_dimensions","different_index_dimensions"])
  test("a successful HTTP response cannot pass the provider check with "+outcome,async()=>{
    const h=await harness();
    try{
      h.set(outcome);
      const {code,result}=await h.local();
      expect(code).toBe(1);
      expect(result).toMatchObject({state:"failed",mode:"loopback_fixture",live:false,withdrawn:false});
      if(outcome==="wrong_admission_model"||outcome==="missing_usage") {
        expect(h.calls).toEqual(["/jev"]);
        expect(result.stage).toBe("preference");
      } else if(outcome==="wrong_query_model"||outcome==="different_query_dimensions") {
        expect(h.calls.at(-1)).toBe("/v1/embeddings");
        expect(result.stage).toBe("paraphrase");
        expect(result.answers).toBe(0);
      } else if(outcome==="different_index_dimensions") {
        expect(h.calls.at(-1)).toBe("/v1/embeddings");
        expect(result.stage).toBe("private");
        expect(result.messages).toBe(2);
      } else expect(h.calls.at(-1)).toBe("/jev");
      expect(readdirSync(h.base)).toEqual([]);
    }finally{await h.close()}
  });
