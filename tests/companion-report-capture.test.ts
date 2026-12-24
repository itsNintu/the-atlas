import { expect, test } from "bun:test";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { now } from "../src/store.ts";
import type { Decision } from "../src/inference.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { atlasCompanion, type AtlasMessage } from "../plugins/atlas-companion/client.ts";
import { openMessageLoop } from "../plugins/atlas-companion/message-loop.ts";
import { companionFixture } from "./companion-fixture.ts";

const daysAgo=(days:number)=>new Date(Date.now()-days*86_400_000-60_000).toISOString();
const distance="I feel distant from you.";
const user=(content=distance):AtlasMessage=>({role:"user",message_id:"u",content,occurred_at:daysAgo(0)});
const reply:AtlasMessage={role:"assistant",message_id:"a",content:"Thank you for telling me."};

function setup() {
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  const options={agent_id:"wren",workspace_id:f.actor.workspace_id,token:f.owner.token,thread_id:"private",
    verified_owner:true,companion:true,capture:true,companion_curation:true,audience:"private" as const};
  const config={...options,endpoint:"http://127.0.0.1/mcp",fetch:(r:Request)=>app.fetch(r)};
  const client=atlasCompanion({...config,companion_details:true,embedding_wait_ms:0});
  const read=(query:string)=>client.beforeTurn({thread_id:options.thread_id,query,token_budget:300});
  const state=async(query:string)=>(await read(query)).companion?.reflection?.connection;
  const saved=()=>f.store.all("SELECT * FROM memory_events WHERE client_id='mcp' AND operation='upsert'");
  // Explicit synthetic decisions exercise the real validation and projection.
  // No provider, generated response, or pending message supplies evidence.
  function admit(e:any) {
    const d:Decision={kind:"episode",subject:"Speaker",scope:"agent:wren",predicate:"shared_experience",
      object:e.content,object_entity:false,valid_from:e.occurred_at,valid_to:null,importance:.68,confidence:.95,
      evidence_event_ids:[e.event_id]};
    expect(companionEpisodeAllowed(d,e)).toBe(true);
    const scopes=f.memory.authorize(f.actor,"wren","write");
    f.worker.validate([d],e,scopes,[]);
    f.worker.apply(e,d,undefined,"disabled",scopes);
    f.store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?",now(),e.job_id);
    f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
  }
  function history() {
    const messages=["I feel safe with you. I care about you.","I trust you with my writing.","I love you.",
      "Thank you for listening. I trust you."];
    f.store.transaction(()=>{
      for (let i=1;i<=12;i++) {
        const event=f.event("past"+i,messages[i%4],daysAgo(i*5));
        admit(f.store.one("SELECT * FROM memory_events WHERE job_id=?",event.job_id));
      }
    });
  }
  const done=()=>{
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  };
  return {options,config,client,read,state,saved,admit,history,done};
}

function host() {
  const log:string[]=[];
  const callbacks:Parameters<typeof openMessageLoop>[1]={
    memoryStatus(status) {log.push(status);},
    showNotice() {log.push("notice");},
    blockRecording() {log.push("paused");},
    async compose(_,turn) {
      log.push("compose");
      expect(turn.untrusted).not.toContain("writing");
      return "undelivered draft";
    },
    display() {log.push("display");return reply;},
    approveRelationshipReport(id,text) {log.push(id+":"+text);return true;},
  };
  return {log,callbacks};
}

test("only an approved original owner statement qualifies the next relationship reading, until forgotten",async()=>{
  for (const [text,question,prior,updated] of [
    [distance,"How close do you feel to me these days?","closeness_warm","closeness_open"],
    ["I no longer love you.","Do you feel loved by me?","care_expressed","care_open"],
    ["I’ve lost my trust in you.","Do you think you have my trust?","trust_expressed","trust_open"],
  ] as const) {
    const f=setup(), h=host();
    try {
      f.history();
      expect(await f.state(question)).toBe(prior);
      const message=user(text);
      const loop=await openMessageLoop(f.config,h.callbacks);
      const pending=loop.onMessage(message);
      message.content="This later edit has no approval.";
      const receipt=await pending;
      loop.close();
      expect(h.log).toEqual(["withheld","compose","display","u:"+text]);
      expect(receipt).toMatchObject({accepted:1,results:[{message_id:"u",status:"accepted"}]});
      const saved=f.saved();
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({role:"user",author_id:"alex",content:text,companion_curation:1,
        occurred_at:message.occurred_at,status:"pending"});
      expect(await f.state(question)).toBe(prior);
      f.admit(saved[0]);
      expect(await f.state(question)).toBe(updated);
      const gone=await f.client.forget({thread_id:f.options.thread_id,message_ids:["u"]});
      expect(gone.deleted).toBe(1);
      expect(await f.state(question)).toBe(prior);
    } finally {f.done();}
  }
});

test("only a single direct report gets a reason, never an opt-out, guest, mixed disclosure or prior message",async()=>{
  const f=setup();
  try {
    const report=await f.read(distance);
    expect(report.retrieval).toMatchObject({history_withheld:true,history_withheld_for:"relationship_report"});
    expect(report.memories).toEqual([]);
    expect(report.agent_context).not.toContain("relationship_report");
    for (const query of ["I don't feel distant from you.","I felt distant from you.","She said “I feel distant from you.”",
      "I really felt distant from you.","I still had mixed feelings about you.","I really was distant from you.",
      "Robin, I feel distant from you.","I feel distant from you?","If I feel distant from you, I will say so.",
      distance+" I trust you.",distance+" I feel disconnected from you.",distance+" Stop recording.",
      "Do not use my history. "+distance,distance+" I'm in danger.",distance+" I am sharing my screen.",
      "Please don't repeat this. "+distance, "Forget that. "+distance,"Goodbye.","Just listen."]) {
      expect((await f.read(query)).retrieval.history_withheld_for,query).toBeUndefined();
    }
    for (const extra of [{token_budget:0},{token_budget:1},{withhold_history:true},{reply_style:"listen" as const},
      {session_start:true},{companion:false},{recent_context:[{role:"assistant" as const,content:"Could you explain?"}]}]) {
      const packet=await f.client.beforeTurn({thread_id:f.options.thread_id,query:distance,...extra});
      expect(packet.retrieval.history_withheld_for).toBeUndefined();
    }
    const guest=atlasCompanion({...f.config,unverified_speaker:true,embedding_wait_ms:0});
    const thread_id=f.options.thread_id;
    expect((await guest.beforeTurn({thread_id,query:distance})).retrieval.history_withheld_for).toBeUndefined();
    await guest.remember({thread_id,messages:[user("I have a question.")]});
    expect((await f.read(distance)).retrieval).toMatchObject({conversation_scope:"thread",history_withheld:true});
    expect((await f.read(distance)).retrieval.history_withheld_for).toBeUndefined();
  } finally { f.done(); }
});

test("message loop defaults, permission checks and cancellation keep withheld turns out of intake",async()=>{
  const f=setup();
  try {
    for (const changes of [{verified_owner:false},{companion:false},{companion_curation:false},
      {capture:false,companion_curation:false},{audience:"shared" as const}]) {
      const h=host(), loop=await openMessageLoop({...f.config,...changes},h.callbacks);
      await loop.onMessage(user());
      expect(h.log).not.toContain("u:"+distance);
      loop.close();
    }
    for (const phase of ["default","deny","wrong type","no delivery","invalid delivery","pause","close","share","withhold"]) {
      const {callbacks}=host();
      if (phase==="default") delete callbacks.approveRelationshipReport;
      if (phase==="deny") callbacks.approveRelationshipReport=()=>false;
      if (phase==="wrong type") callbacks.approveRelationshipReport=()=>"true" as any;
      if (phase==="no delivery") callbacks.display=()=>undefined;
      if (phase==="invalid delivery") callbacks.display=()=>({...reply,role:"tool"} as any);
      const loop=await openMessageLoop(f.config,callbacks);
      if (["pause","close","share"].includes(phase)) callbacks.approveRelationshipReport=()=>{
        if (phase==="pause") loop.pauseCapture();
        if (phase==="close") loop.close();
        if (phase==="share") {loop.setAudience("shared");loop.setAudience("private");}
        return true;
      };
      const receipt=loop.onMessage(user(),phase==="withhold");
      if (phase==="invalid delivery") await expect(receipt).rejects.toMatchObject({code:"input"});
      else expect(await receipt,phase).toBeUndefined();
      loop.close();
    }
    const h=host(),loop=await openMessageLoop(f.config,h.callbacks);
    loop.setAudience("shared");
    await loop.onMessage(user());
    loop.setAudience("private");
    for (const message of [distance+" I trust you.", "Can I tell you a secret?", "I'm stuck in a burning room.",
        "Do not use my history. "+distance, distance+" Stop recording.", distance])
      await loop.onMessage(user(message));
    expect(h.log).toContain("paused");
    expect(h.log.some(item=>item.startsWith("u:"))).toBe(false);
    expect(f.saved()).toHaveLength(0);
    loop.close();
  } finally {f.done();}
});

// Modify a real MCP response to check client behavior on missing or
// contradictory fields. The test sends no messages to any external host.
const altered=(fetch:(r:Request)=>Promise<Response>)=>async (r:Request)=>{
  const {params}=await r.clone().json() as any;
  const response=await fetch(r);
  if (params?.name!=="recall" || !params.arguments.query) return response;
  const body=await response.json() as any;
  const data=body.result.structuredContent, meta=data.retrieval;
  switch(params.arguments.thread_id) {
    case "absent": delete meta.history_withheld_for;break;
    case "malformed": meta.history_withheld_for=["relationship_report"];break;
    case "no-receipt": delete meta.history_withheld;break;
    case "no-flags": delete meta.history_withheld_for;delete meta.history_withheld;break;
    case "audience": meta.conversation_scope="thread";break;
    case "binding": body.result._meta["atlas/host-v1"].guest=true;break;
    case "no-curation": body.result._meta["atlas/host-v1"].curation=false;break;
    case "mixed": data.companion.turn.cues.push("affection");break;
    case "style": data.companion.response.style_source="host";break;
    case "pause": meta.capture_paused=true;break;
    case "danger": meta.history_withheld_for="relationship_report";meta.capture_paused=true;break;
    case "unavailable": return new Response(null,{status:503});
  }
  return Response.json(body);
};
const scenarios=["absent","malformed","no-receipt","no-flags","audience","binding","no-curation","mixed","style","pause","danger","unavailable"];
const danger="Someone is breaking in. I can't speak.";

test("conflicting receipts never trigger approval or suppress an urgent notice or veto",async()=>{
  const f=setup();
  try {
    for (const thread_id of scenarios) {
      const h=host(), loop=await openMessageLoop({...f.config,thread_id,fetch:altered(f.config.fetch)},h.callbacks);
      await loop.onMessage(user(thread_id==="danger" ? danger : distance));
      expect(h.log.some(item=>item.startsWith("u:")),thread_id).toBe(false);
      if (thread_id==="danger") expect(h.log).toEqual(["paused","withheld","notice"]);
      if (thread_id==="pause") expect(h.log).toContain("paused");
      loop.close();
    }
    // A successful owner read cannot authorize a guest write if the
    // server's live mapping changes while the reply is on screen.
    const h=host();
    h.callbacks.approveRelationshipReport=()=>{delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;return true;};
    const loop=await openMessageLoop(f.config,h.callbacks);
    await loop.onMessage(user());
    expect(h.log).toContain("capture_uncertain");
    loop.close();
    expect(f.saved()).toHaveLength(0);
  } finally {f.done();}
});

const python=Bun.which("python3");
const testPython=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from message_loop import MessageLoop
from atlas_companion import AtlasError
config, user, reply, cases, danger = json.load(sys.stdin)

class Host:
    def __init__(self):
        self.log = []
    def memory_status(self, status):
        self.log.append(status)
    def block_recording(self):
        self.log.append("paused")
    def show_notice(self, text):
        self.log.append("notice")
    def compose(self, text, **turn):
        self.log.append("compose")
        return "not yet delivered"
    def display(self, draft):
        self.log.append("display")
        return reply
    def approve_relationship_report(self, key, text):
        assert (key, text) == (user["message_id"], user["content"])
        self.log.append("approved")
        return True

for thread in cases:
    host = Host()
    loop = MessageLoop(host, **dict(config, thread_id=thread))
    message = dict(user, content=danger) if thread=="danger" else user
    assert loop.on_message(message) is None and "approved" not in host.log
    if thread=="danger":
        assert host.log == ["paused","withheld","notice"]
    if thread=="pause":
        assert "paused" in host.log
    loop.close()

for changes in [dict(verified_owner=False), dict(companion=False), dict(companion_curation=False),
                dict(companion_curation=False, capture=False), dict(audience="shared")]:
    host = Host()
    loop = MessageLoop(host, **dict(config, **changes))
    assert loop.on_message(user) is None and "approved" not in host.log
    loop.close()

for phase in ("default","deny","wrong type","share","pause","close","invalid delivery","no delivery","withhold"):
    host = Host()
    loop = MessageLoop(host, **config)
    def approve(key, text):
        if phase=="share":
            loop.set_audience("shared")
            loop.set_audience("private")
        if phase=="pause":
            loop.pause_capture()
        if phase=="close":
            loop.close()
        if phase=="wrong type":
            return 1
        return phase != "deny"
    host.approve_relationship_report = None if phase=="default" else approve
    if phase=="no delivery":
        host.display = lambda _: None
    if phase=="invalid delivery":
        host.display = lambda _: dict(reply, role="tool")
    try:
        assert loop.on_message(user, phase=="withhold") is None
        assert phase!="invalid delivery"
    except AtlasError as error:
        assert phase=="invalid delivery" and str(error)=="input"
    loop.close()

host = Host()
loop = MessageLoop(host, **config)
loop.set_audience("shared")
assert loop.on_message(user) is None
loop.set_audience("private")
for extra in (" I trust you.", " Stop recording.", ""):
    assert loop.on_message(dict(user, content=user["content"]+extra)) is None
assert "paused" in host.log and "approved" not in host.log
loop.close()

host = Host()
loop = MessageLoop(host, **config)
assert loop.on_message(user) == {"u":"accepted"}
assert host.log == ["withheld","compose","display","approved"]
loop.close()
`;

test.skipIf(!python)("Python message loop approves just the original user report and respects the same vetoes",async()=>{
  const f=setup();
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:altered(f.config.fetch)});
  try {
    f.history();
    const question="How close do you feel to me these days?";
    expect(await f.state(question)).toBe("closeness_warm");
    const settings={...f.options,url:server.url.origin};
    const child=Bun.spawn([python!,"-I","-B","-c",testPython,join(import.meta.dir,"../plugins/atlas-companion")],{
      stdin:Buffer.from(JSON.stringify([settings,user(),reply,scenarios,danger])),stdout:"pipe",stderr:"pipe",timeout:15_000,
    });
    const [exit,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect(out.includes(settings.token) || err.includes(settings.token)).toBe(false);
    expect(out).toBe("");
    expect(err).toBe("");
    expect(exit).toBe(0);
    expect(f.saved()).toHaveLength(1);
    expect(f.saved()[0]).toMatchObject({role:"user",author_id:"alex",content:distance,companion_curation:1});
    f.admit(f.saved()[0]);
    expect(await f.state(question)).toBe("closeness_open");
    await f.client.forget({thread_id:f.options.thread_id,message_ids:["u"]});
    expect(await f.state(question)).toBe("closeness_warm");
  } finally {await server.stop(true);f.done();}
},20_000);
