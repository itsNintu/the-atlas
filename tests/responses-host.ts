import {randomBytes} from "node:crypto";
import {dirname,join} from "node:path";
import {existsSync} from "node:fs";
import assert from "node:assert/strict";
import type {createCodexRequests} from "../plugins/codex/requests.ts";

// This endpoint tests the host request only. No CLI or host process is
// used in Atlas ingestion, curation, JEV, retrieval or embedding.
export function responsesSink(gateway:ReturnType<typeof createCodexRequests>) {
  const key=randomBytes(32).toString("hex");
  const requests:{session:string|null;placed:boolean;prior:boolean;fact:boolean}[]=[];
  const sink=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
    if(req.headers.get("x-fixture-key")!==key||req.method!=="POST"||new URL(req.url).pathname!=="/v1/responses")
      return new Response(null,{status:403});
    const body=await req.json() as any;
    const plan=await gateway.prepare(req.headers,body);
    const selected=plan?.body??body;
    requests.push({session:req.headers.get("session-id"),placed:!!plan,
      prior:JSON.stringify(body.input).includes("<atlas_evidence"),
      fact:JSON.stringify(selected.input).includes("bergamot")});
    const id="resp_synthetic_"+requests.length,output="Synthetic test reply.";
    const msg={type:"message",status:"completed",id:"msg_"+requests.length,role:"assistant",
      content:[{type:"output_text",text:output,annotations:[]}]};
    const index={item_id:msg.id,output_index:0,content_index:0};
    const events=[
      {type:"response.created",response:{id,status:"in_progress",object:"response",output:[]}},
      {type:"response.output_item.added",output_index:0,item:{...msg,content:[],status:"in_progress"}},
      {type:"response.content_part.added",...index,part:{type:"output_text",text:"",annotations:[]}},
      {type:"response.output_text.delta",...index,delta:output},
      {type:"response.output_text.done",...index,text:output},
      {type:"response.content_part.done",...index,part:msg.content[0]},
      {type:"response.output_item.done",output_index:0,item:msg},
      {type:"response.completed",response:{id,status:"completed",object:"response",output:[msg],
        usage:{input_tokens:20,output_tokens:5,total_tokens:25}}}
    ];
    plan?.placed();
    return new Response(events.map((e,i)=>"event: "+e.type+"\ndata: "+JSON.stringify({...e,sequence_number:i})+"\n\n").join(""),
      {headers:{"content-type":"text/event-stream"}});
  }});
  const config=[
    'model_provider = "fixture"','model = "gpt-5.4"','approval_policy = "on-request"',
    'sandbox_mode = "read-only"','web_search = "disabled"','[analytics]','enabled = false',
    '[model_providers.fixture]','name = "Synthetic"','base_url = "'+sink.url.origin+'/v1"',
    'wire_api = "responses"','supports_websockets = false','request_max_retries = 0','stream_max_retries = 0',
    'env_http_headers = { "x-fixture-key" = "ATLAS_FIXTURE_KEY" }',""
  ].join("\n");
  return {config,requests,env:{...gateway.env,ATLAS_FIXTURE_KEY:key},close(){sink.stop(true)}};
}

// Optional interactive review is deliberately separate from every unattended
// gate. Never synthesize trust, copy a trust database or grant permissions.
export async function reviewInFixture(binary:string,home:string,env:Record<string,string>){
  assert.ok(process.stdin.isTTY&&process.stdout.isTTY);
  assert.equal(env.HOME,home);
  assert.equal(env.CODEX_HOME,join(home,".codex"));
  assert.ok(existsSync(join(home,".config/the-atlas/codex/current/requests.js")));
  console.log("Disposable fixture only. Inspect /hooks and review the Atlas UserPromptSubmit and Stop commands. Exit without submitting a prompt. The fixture is removed on exit.");
  // A shared daemon can outlive this test and recreate temporary SQLite
  // lock files during idle maintenance. Scope the review to the foreground.
  const tui=Bun.spawn([binary,"--no-daemon","--no-alt-screen"],{
    cwd:home,env:{...env,PATH:dirname(process.execPath)+":/usr/bin:/bin",
      TERM:process.env.TERM||"xterm-256color",LANG:"C.UTF-8",HTTP_PROXY:"http://127.0.0.1:1",
      HTTPS_PROXY:"http://127.0.0.1:1",NO_PROXY:"127.0.0.1,localhost"},
    stdin:"inherit",stdout:"inherit",stderr:"inherit"});
  assert.equal(await tui.exited,0);
}
