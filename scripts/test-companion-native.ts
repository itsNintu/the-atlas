// Synthetic-only subscription and JEV diagnostics. Run as its own process.
// No host SDK, production Atlas endpoint, transcript or model-supplied text
// can select the test data, credential, provider, model, budget or output.
import {isAbsolute} from "node:path";
import {jevAPIKey,jevURL,TYPESAFE_JEV_URL as jevEndpoint,validJevTrialKey} from "../src/config.ts";
import {ATLAS_RESPONSES_URL,NativeLunaWorker,inspectReadOnlySignIn,nativeTokenIdentity} from "../src/native-luna.ts";
import {ApiError} from "../src/errors.ts";
import {readJevKeyFile} from "../src/jev-key-file.ts";
import {JevClient,admissionQuestion,graphAreaQuestion,relationshipQuestion} from "../src/jev.ts";
import {auditorState,automaticStatusNotification,communicationRole} from "../src/memory-admission.ts";
import {extractPrompt} from "../src/memory-reconciliation.ts";
import {validateDecisions} from "../src/inference.ts";
import {message,extractionTrials,scoreDecisions,extractionSummary,trialCases,followupCases,controlCases,reasonCases,nonprivateClaims} from "./companion-native-cases.ts";
import {contextCases} from "./fixtures/companion-native-context.ts";
import {contrastCases} from "./fixtures/companion-native-contrast.ts";
import {detailCases} from "./fixtures/companion-native-details.ts";
import {supportCases} from "./fixtures/companion-native-support.ts";

const jevModel="jev-1.14.0";
// A personal incident, a reasoned assistant position and a courtesy reply.
const admissionCases=[trialCases[0],trialCases[1],trialCases[7]] as const;

// A fixed earlier statement supplies the candidate, never a previous
// probe's output. The three questions can each be checked in isolation.
export function routingQuestions() {
  const view=reasonCases[1],prior=message(view,0),latest=message(reasonCases[0],1);
  if ([prior,latest].some(e=>!communicationRole(e.role) || automaticStatusNotification(e))) throw Error("invalid_probe");
  const state={...auditorState(latest,[prior]),companion_curation:true};
  const candidate={id:"earlier",scope:"agent:wren",subject:view.topic,predicate:view.predicate,
    object:view.reason,valid_from:prior.occurred_at,valid_to:null};
  const areas=[{id:"area_0",label:candidate.scope+": "+candidate.subject+" (episode)"}];
  return [
    {kind:"admission",state,question:admissionQuestion(true)},
    {kind:"graph_area",state,question:graphAreaQuestion(areas)},
    {kind:"relationship",state:{...state,candidate},question:relationshipQuestion()},
  ] as const;
}

const model="gpt-6-luna";
const result={
  state:"not_run",mode:"unconfigured",stage:"configuration",model:undefined as string|undefined,embeddings:false,
  requests:{subscription:0,jev:0},tokens:{input:0,output:0},elapsed_ms:0,
  failure:undefined as {provider:"subscription"|"jev";http_status:number|null}|undefined,
  failures:0,metrics:{} as Record<string,unknown>,
};

// The owner can replace a sign-in between preflight and the first worker
// request, including during JEV admission. Check the actual credentials at
// dispatch. Renewed tokens for the same account can still be used.
export function trialProvider(input:unknown,init:RequestInit|undefined,account:string|undefined,jev?:string) {
  if (init?.method!=="POST" || init.redirect!=="manual") return;
  try {
    const headers=new Headers(init.headers);
    const auth=headers.get("Authorization");
    if (account && input===ATLAS_RESPONSES_URL) {
      const token=/^Bearer (\S+)$/.exec(auth??"")?.[1];
      if (!token || token===jev || headers.get("ChatGPT-Account-ID")!==account) return;
      const identity=nativeTokenIdentity(token);
      if (identity.accountId===account && identity.expiresAt>Date.now()+60_000) return "subscription";
    } else if (jev && (input===jevEndpoint || input instanceof URL && input.href===jevEndpoint) &&
        auth==="Bearer "+jev && !headers.has("ChatGPT-Account-ID")) return "jev";
  } catch { return; }
}

const modes=[
  {flag:"--jev-check",mode:"jev_configuration",suite:"admission",service:false},
  {flag:"--jev-admission",mode:"jev_admission",suite:"admission",service:false},
  {flag:"--jev-routing",mode:"jev_routing",suite:"routing",service:false},
  {flag:"--subscription-signin-check",mode:"subscription_signin_configuration",suite:"incident",service:false},
  {flag:"--subscription-check",mode:"subscription_configuration",suite:"incident",service:true},
  {flag:"--subscription-extract",mode:"subscription_extraction_only",suite:"incident",service:false},
  {flag:"--subscription-context",mode:"subscription_context",suite:"context",service:false},
  {flag:"--subscription-support",mode:"subscription_support",suite:"support",service:false},
  {flag:"--subscription-contrast",mode:"subscription_contrast",suite:"contrast",service:false},
  {flag:"--subscription-details",mode:"subscription_details",suite:"details",service:false},
  {flag:"--subscription-reasons",mode:"subscription_reasons",suite:"reasons",service:false},
  {flag:"--subscription-private-reasons",mode:"subscription_private_reasons",suite:"reasons",service:false},
  {flag:"--subscription-service",mode:"subscription_service",suite:"incident",service:true},
  {flag:"--subscription-reasons-service",mode:"subscription_reasons_service",suite:"reasons",service:true},
  {flag:"--subscription-support-service",mode:"subscription_support_service",suite:"support",service:true},
] as const;

// An explicit file belongs to the isolated trial. When no file is
// named, use the worker's JEV selection only for the pinned endpoint.
function trialJevKey(path?:string) {
  if (path!==undefined) return readJevKeyFile(path);
  if (jevURL()?.href===jevEndpoint) return jevAPIKey();
}

async function inspect() {
  const [mode,...paths]=process.argv.slice(2);
  const trial=modes.find(t=>t.flag===mode);
  if (!trial) return;
  const {service,suite}=trial;
  const jevOnly=suite==="admission" || suite==="routing",needsJev=service || jevOnly;
  if (!jevOnly) result.model=model;
  const home=jevOnly ? undefined : paths.shift();
  if ((!jevOnly && (!home || !isAbsolute(home))) || paths.length>(needsJev?1:0)) return;
  const reasons=suite==="reasons";
  result.mode=trial.mode;
  let account:string|undefined;
  const key=needsJev ? trialJevKey(paths[0]) : undefined;
  const otherKeys=[process.env.THE_ATLAS_PROVIDER_API_KEY,process.env.THREADATLAS_PROVIDER_API_KEY,process.env.OPENAI_API_KEY];
  if (home) {
    result.stage="oauth";
    const signIn=await inspectReadOnlySignIn(home,key).catch(()=>undefined);
    if (!signIn || signIn.expiresAt<=Date.now()+60_000) return;
    account=signIn.accountId;
    if (signIn.jevConflict) {result.stage="jev";return;}
  }
  result.stage="jev";
  // Catch a copied credential before it can reach a different provider.
  if (needsJev && (!validJevTrialKey(key) || otherKeys.includes(key))) return;
  // Every listed check stops before changing settings or allowing requests.
  if (trial.flag.endsWith("-check")) {
    result.state="configured_offline";
    result.stage="complete";
    return;
  }
  for(const name of Object.keys(process.env))
    if (/^(?:THE_ATLAS_|THREADATLAS_|ATLAS_|OPENAI_|CODEX_|(?:HTTP|HTTPS|ALL)_PROXY$|BUN_CONFIG_VERBOSE_FETCH)/i.test(name))
      delete process.env[name];
  if (home) Object.assign(process.env,{
    THE_ATLAS_NATIVE_WORKER:"true",THE_ATLAS_WORKER:"true",THE_ATLAS_CODEX_HOME:home,
    THE_ATLAS_OPENAI_ROUTE:"subscription",
    THE_ATLAS_OAUTH_READ_ONLY:"true",THE_ATLAS_EXTRACTION_MODEL:model,
    THE_ATLAS_CODEX_REASONING_EFFORT:"low",THE_ATLAS_EMBEDDING_DISABLED:"true",
    THE_ATLAS_INFERENCE_TIMEOUT_MS:"60000",
  });
  if (key) Object.assign(process.env,{THE_ATLAS_JEV_API_KEY:key,THE_ATLAS_JEV_URL:jevEndpoint,THE_ATLAS_JEV_MODEL:jevModel});
  const original=globalThis.fetch;
  const start=performance.now();
  const examples=reasons ? reasonCases : suite==="context" ? contextCases : suite==="support" ? supportCases :
    suite==="contrast" ? contrastCases : suite==="details" ? detailCases : [...trialCases,...followupCases,...controlCases];
  const budget=service ? 48 : suite==="routing" ? 3 : suite==="admission" ? admissionCases.length :
    suite==="context" ? 24 : examples.length;
  result.state="failed";
  globalThis.fetch=(async(input:unknown,init?:RequestInit)=>{
    const provider=trialProvider(input,init,account,key);
    if (!provider || result.failures || result.requests.subscription+result.requests.jev>=budget) {
      result.failures++;
      throw Error("blocked_request");
    }
    result.requests[provider]++;
    try {
      // Bun can inherit proxy settings and disabled certificate checks.
      const response=await original(input as string,{...init,verbose:false,proxy:false,tls:{rejectUnauthorized:true}});
      if (!response.ok) {
        result.failures++;
        result.failure??={provider,http_status:response.status};
      }
      return response;
    } catch {
      result.failures++;
      result.failure??={provider,http_status:null};
      throw Error("request_failed");
    }
  }) as typeof fetch;
  try {
    if (jevOnly) {
      const client=new JevClient();
      const rows:({example:string;admission:string}|{kind:string;choice:string;elapsed_ms:number})[]=[];
      result.metrics={rows};
      const probes=suite==="routing" ? routingQuestions() : admissionCases.map((example,index)=>{
        const event=message(example,index);
        if (!communicationRole(event.role) || automaticStatusNotification(event)) throw Error("invalid_probe");
        return {kind:"admission",example:example.key,state:{...auditorState(event,[]),companion_curation:true}};
      });
      for (const probe of probes) {
        result.stage=probe.kind;
        const answer="question" in probe ? await client.decide(probe.state,probe.question) :
          await client.auditAdmission(probe.state);
        if (answer.model!==jevModel) throw new ApiError(503,"jev_model_mismatch","Unexpected JEV model");
        result.tokens.input+=answer.usage.input_tokens;
        result.tokens.output+=answer.usage.output_tokens;
        rows.push("example" in probe ? {example:probe.example,admission:answer.choice} :
          {kind:probe.kind,choice:answer.choice,elapsed_ms:Math.round(answer.elapsed_ms)});
      }
      if (rows.length!==budget || result.requests.jev!==rows.length || result.requests.subscription) throw Error("invalid_trial");
    } else if (service) {
      result.stage="isolated_service";
      const {serviceTrial}=await import("./companion-native-service.ts");
      const report=await serviceTrial(result,suite);
      const verified=report.verified && result.requests.jev>0 && result.requests.subscription>0 &&
        report.usage.jev===result.requests.jev && report.usage.subscription===result.requests.subscription;
      result.metrics={...report,verified};
      if (!verified) return;
    } else {
      result.stage="extraction";
      const worker=new NativeLunaWorker({home,readOnly:true});
      const rows:ReturnType<typeof scoreDecisions>[]=[];
      // Only the original stress test offers a choice of scopes. The
      // private variant uses the same scope as the manual MCP worker.
      const scopes=mode==="--subscription-reasons" ? ["agent:wren","user:alex","business:alex"] : ["agent:wren"];
      let nonprivate=0;
      result.metrics={rows};
      try {
        for (const {example,input} of extractionTrials(examples,scopes)) {
          const {event,recent_events}=input;
          const {output,usage}=await worker.structured(input,extractPrompt(true,event.role,recent_events));
          result.tokens.input+=usage.inputTokens;
          result.tokens.output+=usage.outputTokens;
          const {decisions}=validateDecisions(output);
          const row=scoreDecisions(example,event,decisions,recent_events);
          rows.push(row);
          nonprivate+=nonprivateClaims(decisions);
        }
        result.metrics={rows,...extractionSummary(suite,rows),nonprivate_claims:nonprivate};
      } finally {await worker.close();}
    }
    if (result.failures) return;
    result.state=jevOnly?"measured_"+suite:service?"passed_service":"measured_extraction";
    result.stage="complete";
  } finally {
    globalThis.fetch=original;
    delete process.env.THE_ATLAS_JEV_API_KEY;
    result.elapsed_ms=Math.round(performance.now()-start);
  }
}

if (import.meta.main) {
  try {await inspect();}
  catch(error) {
    // Never print raw outputs, paths, event text, auth headers or provider errors.
    if (result.state==="failed") result.failures ||= 1;
    if (error instanceof ApiError && /^(?:native_[a-z_]+|invalid_curation|jev_[a-z_]+)$/.test(error.code))
      result.stage=error.code;
  }
  console.log(JSON.stringify(result));
  if (result.stage!=="complete") process.exitCode=result.state==="not_run"?2:1;
}
