import { expect, test } from "bun:test";
import { join } from "node:path";
import { openMessageLoop } from "../plugins/atlas-companion/message-loop.ts";
import { App } from "../src/app.ts";
import { insertDeliveryLink, insertReceipt } from "../src/recall-receipts.ts";
import { hash } from "../src/store.ts";
import { assistant, companionFixture } from "./companion-fixture.ts";

const topic="quiet carriages", reason="commuters can rest between shifts";
const question="What do you think about quiet carriages?";
const statement="I oppose quiet carriages because the ticket costs more.";
const follow="What would change your mind?";
const user=(message_id:string, content:string)=>({role:"user" as const,message_id,content});
const ago=(seconds:number)=>new Date(Date.now()-seconds*1000).toISOString();

// Exercise the Python host against the actual MCP packets from these
// exchanges. Neither loop receives a model answer or opens a socket.
const python=String.raw`
import json, sys
from unittest.mock import patch
sys.path.insert(0,sys.argv[1])
import message_loop
from email.message import Message
import atlas_companion
clock = message_loop.time

# Keep Python's actual metadata encoding and receipt checks. Only the
# socket is replaced. The two setup replies carry no conversation.
class Replay:
    status = 200
    headers = Message()
    headers["Content-Type"] = "application/json"
    def __init__(self, *args, **kwargs):
        self.sock = object()
    def connect(self): pass
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def getresponse(self): return self
    def request(self, method, path, body, headers):
        envelope = json.loads(body)
        self.params, self.number = envelope["params"], envelope["id"]
    def read(self, _):
        name, args = self.params["name"], self.params["arguments"]
        binding = self.params["_meta"]["atlas/host-v1"]
        owner = not binding["guest"]
        if name == "status":
            result = dict(structuredContent=dict(agent_id="wren", user_messages_attributed_to_owner=owner))
        elif name == "recall" and not args["query"]:
            packet = dict(retrieval=dict(conversation_scope="agent" if owner else "thread"),
                          context="", tokens_used=0, token_budget=0, recall_id="probe")
            result = dict(structuredContent=packet, _meta={"atlas/host-v1": binding})
        else:
            expected, result = calls.pop(0)
            assert self.params == expected, key
        return json.dumps(dict(jsonrpc="2.0", id=self.number, result=result)).encode()
    def close(self):
        if key=="capture-race" and self.params["name"]=="remember":
            loop.set_audience("shared")
            loop.set_audience("private")
        if (key=="late-write" and self.params["name"]=="remember" or key=="late-read" and
                self.params["arguments"].get("query")==last["content"]):
            message_loop.time = lambda: clock() + 301
atlas_companion.HTTPConnection = Replay

class Host:
    def compose(self, text, trusted, untrusted, **_):
        assert [text, trusted, untrusted] == prompts.pop(0), key
        return "unpublished draft"
    def display(self, _):
        return reply
    def memory_status(self, status):
        pass
    def show_notice(self, text):
        assert key == "local"
    def block_recording(self):
        pass

rows = json.load(sys.stdin)
for key, opts, first, reply, last, calls, prompts in rows:
    message_loop.time = clock
    loop = message_loop.MessageLoop(Host(), token="example", url="http://localhost", **opts)
    receipt = loop.on_message(first)
    if key in ("named","pronoun","premise","race"):
        assert receipt == {"ask":"accepted","reply":"accepted"}
    if loop._previous:
        assert first["content"] not in str(vars(loop._previous))
        assert reply["content"] not in str(vars(loop._previous))
    reply = dict(role="assistant",message_id="answer",content="That would depend on the evidence.") if key in ("recorded","veto","late-read") else None
    if key == "local":
        loop.on_message(dict(role="user", message_id="notice", content="Can I tell you a secret?"))
    if key == "switch":
        loop.set_audience("shared")
        loop.set_audience("private")
    if key == "pause":
        loop.pause_capture()
    if key == "race":
        # Switch after selecting the pair but before binding the new read.
        select = message_loop._reference
        def switch(*args):
            pair = select(*args)
            assert len(pair) == 64
            loop.set_audience("shared")
            loop.set_audience("private")
            return pair
        with patch.object(message_loop, "_reference", switch):
            loop.on_message(last)
        assert len(calls) == 1 and len(prompts) == 1
    else:
        loop.on_message(last, withhold_history=(key == "veto"))
        if key == "recorded":
            reply = None
            loop.on_message(dict(last,message_id="third"))
        assert not calls and not prompts, key
    assert loop._previous is None
    loop.close()
`;

const reference="atlas/opinion-v1";
const mcp=(app:App, token:string, name:string, args:object, opinion?:unknown, options:Record<string,string>={})=>
  app.fetch(new Request("https://example.invalid/mcp",{method:"POST",headers:{"Content-Type":"application/json",
    Authorization:"Bearer "+token,"X-Atlas-Result":"host-v1","X-Atlas-Companion":"true",
    "X-Atlas-Companion-Curation":"true","X-Atlas-Companion-Details":"true",...options},
    body:JSON.stringify({jsonrpc:"2.0",method:"tools/call",id:1,params:{name,arguments:args,
      _meta:{"atlas/host-v1":{guest:false,curation:true},[reference]:opinion}}})}))
  .then(async r=>(await r.json() as any).result);

test("both loops send only a fresh private receipt and never replay the original messages",async()=>{
  const f=companionFixture(), app=new App(f.store), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  app.memory=f.memory;
  const replay:unknown[][]=[], clock=Date.now;
  try {
    f.seed("view",ago(86_400),"I favor "+topic+" because "+reason+".",
      {subject:topic,predicate:"agent_favors",object:reason},assistant);
    for(const key of ["named","recorded","pronoun","premise","other","shared","guest","no-details","no-curation","veto",
        "switch","pause","local","expired","reversed","edit","ambiguous","changed","clipped","assigned","mixed",
        "skipped","parts","unchanged","capture-race","old-server","bad-receipt","missing-ack","wrong-ack",
        "late-write","late-read","forgot-user","forgot-reply","edit-user","edit-reply","interrupted","withdrawn"]) {
      Date.now=clock;
      const opts={agent_id:"wren",thread_id:key,audience:key==="shared"?"shared" as const:"private" as const,
        verified_owner:key!=="guest",companion:true,companion_details:!["guest","no-details"].includes(key),
        capture:true,companion_curation:key!=="no-curation"};
      const first=user("ask",key==="ambiguous"?"What do you think of quiet carriages or cheaper meals?":question);
      const answer=key==="pronoun"?"I support them because reading is easier.":key==="changed"?
        "I oppose morning ferries because of the fog.":key==="clipped"?" ".repeat(610)+statement:
        key==="assigned"?"I favor quiet carriages because you told me to.":key==="mixed"?statement+" What about luggage?":statement;
      const reply={message_id:"reply",role:"assistant" as const,content:answer,
        ...(key==="expired"||key==="reversed"?{occurred_at:ago(key==="expired"?3600:5)}:{})};
      const last={...user(key==="edit"?"ask":"again",key==="other"?"What would change your mind about meals?":
        key==="pronoun"?"And what might convince you otherwise?":key==="premise"?"Would that change your mind?":follow),
        ...(key==="reversed"?{occurred_at:ago(60)}:{})};
      const calls:any[]=[], prompts:any[]=[];
      const answerMessage={message_id:"answer",role:"assistant" as const,content:"That would depend on the evidence."};
      let deliver:typeof reply|undefined=reply;
      const loop:Awaited<ReturnType<typeof openMessageLoop>>=await openMessageLoop({...opts,endpoint:"https://example.invalid/mcp",token:f.owner.token,
        async fetch(request:Request){
          const {params}=await request.clone().json() as any, response=await app.fetch(request);
          if (!["remember","recall"].includes(params?.name)) return response;
          const body=await response.json() as any, packet=body.result.structuredContent;
          if(params.name==="remember"){
            if (key==="capture-race") {loop.setAudience("shared");loop.setAudience("private");}
            if (key==="old-server") delete body.result._meta;
            if (key==="bad-receipt") body.result._meta[reference]="not a reference";
            if (key==="late-write") Date.now=()=>clock()+301_000;
            if (key==="parts") packet.results[1].parts=2;
            if (key==="skipped" || key==="unchanged") packet.results[1].status=key;
          }
          if(params.arguments.query===last.content) {
            if(key==="late-read") Date.now=()=>clock()+301_000;
            if(key==="missing-ack") delete body.result._meta[reference];
            if(key==="wrong-ack") body.result._meta[reference]="0".repeat(64);
          }
          calls.push([params,body.result]);
          return Response.json(body);
        }},{
          async compose(text,{trusted,untrusted}){prompts.push([text,trusted,untrusted]);return "unpublished draft";},
          display(){return deliver;},memoryStatus(){},blockRecording(){},
          showNotice(){expect(key).toBe("local");},
        });
      await loop.onMessage(first);
      deliver=["recorded","veto","late-read"].includes(key) ? answerMessage : undefined;
      if (key==="local") await loop.onMessage(user("notice","Can I tell you a secret?"));
      if (key==="switch") {loop.setAudience("shared");loop.setAudience("private");}
      if (key==="pause") loop.pauseCapture();
      if (key==="withdrawn") f.remove("view");
      if (key.startsWith("forgot-"))
        await mcp(app,f.owner.token,"forget",{thread_id:key,message_ids:[key==="forgot-user"?"ask":"reply"]});
      if (key.startsWith("edit-") || key==="interrupted") {
        const message=key==="interrupted"?user("interruption","A new question."):key==="edit-user"?
          user("ask","What do you think of quiet carriages?"):{...reply,content:"I oppose quiet carriages because tickets cost more."};
        await mcp(app,f.owner.token,"remember",{thread_id:key,messages:[message]});
      }
      await loop.onMessage(last,key==="veto");
      const [params,result]=calls.at(-1-(key==="recorded"?1:0)), request=params.arguments, packet=result.structuredContent;
      const sent=["named","recorded","pronoun","premise","withdrawn","forgot-user","forgot-reply","edit-user","edit-reply",
        "interrupted","late-read","missing-ack","wrong-ack"].includes(key);
      expect(request.query).toBe(last.content);
      expect(request.recent_context,key).toEqual([]);
      expect(JSON.stringify(params)).not.toContain(first.content);
      expect(JSON.stringify(params)).not.toContain(answer);
      const ref=params._meta[reference];
      if (sent) {
        expect(ref,key).toMatch(/^[0-9a-f]{64}$/);
        expect(ref).toBe(calls[1][1]._meta[reference]);
      } else expect(ref,key).toBeUndefined();
      if (["named","recorded","pronoun","premise"].includes(key)) {
        expect(result._meta[reference]).toBe(ref);
        expect(packet.companion.opinions).toMatchObject([{topic,view:"favor",basis:[{reason,source:{role:"assistant",event_id:"view"}}]}]);
        expect(packet.companion.response.reconsider).toBe(key==="premise"?"premise":"conditions");
        expect(prompts[1][2]).toContain(reason);
        expect(prompts[1][2]).not.toMatch(/ticket costs|reading is easier/);
        expect(prompts[1][1].join(" ")).not.toContain(reason);
      } else expect(prompts.at(-1)[2],key).not.toContain(reason);
      if (deliver) {
        const stored=f.store.all("SELECT content FROM memory_events WHERE thread_id=? ORDER BY rowid",key);
        expect(stored.map(x=>x.content)).toEqual([first.content,reply.content,...(key==="recorded"?[last.content,answerMessage.content]:[])]);
        if (key==="recorded") {
          deliver=undefined;
          await loop.onMessage({...last,message_id:"third"});
          expect(calls.at(-1)[0]._meta[reference]).toBeUndefined();
          expect(prompts.at(-1)[2]).not.toContain(reason);
        }
      }
      loop.close();
      replay.push([key,opts,first,reply,last,calls,prompts]);
    }
    const interpreter=Bun.which("python3");
    if (interpreter) {
      replay.push(["race",...replay[0].slice(1)]);
      const child=Bun.spawnSync([interpreter,"-I","-B","-c",python,join(import.meta.dir,"../plugins/atlas-companion")],
        {stdin:Buffer.from(JSON.stringify(replay)),stdout:"pipe",stderr:"pipe",timeout:8000});
      expect(child.exitCode,child.stderr.toString()).toBe(0);
    }
  } finally {
    Date.now=clock;
    if(prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

const messages=[user("a:sk",question),{role:"assistant",message_id:"reply",content:statement}];
const read={thread_id:"room:alpha",query:follow,companion:true,embedding_wait_ms:0,token_budget:300,recent_context:[]};

test("an opinion receipt is private to the current bound owner, thread and consent, never evidence",async()=>{
  const f=companionFixture(), app=new App(f.store), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    const second=f.store.bootstrap("Other studio");
    f.memory.bind(f.store.authenticate(second.token),second.principal_id,"wren");
    const other="synthetic-alternate-agent";
    f.memory.provision(f.actor,{name:"Robin",agent_id:"robin",token_hash:hash(other)});
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=[f.actor.workspace_id+"/wren",second.workspace_id+"/wren",f.actor.workspace_id+"/robin"].join(",");
    const capture=async(thread_id:string,token=f.owner.token)=>
      (await mcp(app,token,"remember",{thread_id,messages},true))._meta?.[reference];
    const ref=await capture(read.thread_id);
    expect(ref).toMatch(/^[a-f0-9]{64}$/);
    expect(await capture(read.thread_id)).toBeUndefined();
    // Even an authored decision awaiting final processing cannot be
    // cited. Only the separate, processed opinion below may surface.
    const source=f.store.one("SELECT * FROM memory_events WHERE role='assistant' AND thread_id=?",read.thread_id);
    f.worker.apply(source,{kind:"episode",subject:topic,predicate:"agent_opposes",object:"the ticket costs more",
      valid_from:source.occurred_at,valid_to:null,scope:"agent:wren",object_entity:false,
      importance:0.6,confidence:0.9,evidence_event_ids:[source.event_id]},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    const pending=await mcp(app,f.owner.token,"recall",read,ref);
    expect(pending._meta[reference]).toBe(ref);
    expect(pending.structuredContent.companion.opinions).toEqual([]);
    expect(JSON.stringify(pending)).not.toMatch(/quiet carriages|ticket costs|room:alpha|a:sk/);
    const topicProof="I favor "+topic+" because "+reason+".";
    f.seed("independent",ago(86400),topicProof,{subject:topic,predicate:"agent_favors",object:reason},assistant);
    let transfers=0;
    f.memory.reader={enabled:()=>true,score:async()=>{transfers++;throw Error("unexpected comparison");}};
    const confirmed=await mcp(app,f.owner.token,"recall",read,ref);
    expect(confirmed.structuredContent.agent_context).toContain(reason);
    expect(JSON.stringify(confirmed)).not.toContain("ticket costs");
    expect(confirmed.structuredContent.retrieval).toMatchObject({embedding_cache:"not_requested",conversation_scope:"agent"});
    expect(transfers).toBe(0);
    for (const [thread,token] of [["other",f.owner.token],[read.thread_id,second.token],[read.thread_id,other]]) {
      const own=await capture(thread,token);
      expect(own).toMatch(/^[a-f0-9]{64}$/);
      expect(own).not.toBe(ref);
      const denied=await mcp(app,token,"recall",{...read,thread_id:thread},ref);
      expect(denied._meta?.[reference]).toBeUndefined();
      expect(JSON.stringify(denied)).not.toContain(reason);
    }
    const rotated=f.store.issueKey(f.actor.id);
    expect((await mcp(app,rotated.token,"recall",read,ref))._meta?.[reference]).toBeUndefined();
    for (const value of [null,undefined,[],true,{},ref+"x","0".repeat(64)]) {
      const result=await mcp(app,f.owner.token,"recall",read,value);
      expect(result._meta?.[reference]).toBeUndefined();
      expect(JSON.stringify(result)).not.toContain(reason);
    }
    for (const opts of [{withhold_history:true},{session_start:true},{reply_style:"task"},{token_budget:0},
      {companion:false},{query:"What would change your mind about dinner?"},{query:"Please stop recording."}]) {
      const result=await mcp(app,f.owner.token,"recall",{...read,...opts},ref);
      expect(result._meta?.[reference]).toBeUndefined();
      if (opts.withhold_history) expect(result.structuredContent.retrieval.history_withheld).toBe(true);
    }
    for(const header of ["Companion-Details","Companion-Curation","Result","Unverified-Speaker","Capture"]) {
      const result=await mcp(app,f.owner.token,"recall",read,ref,
        {["X-Atlas-"+header]:header==="Unverified-Speaker"?"true":header==="Capture"?"automatic":"false"});
      expect(result?._meta?.[reference]).toBeUndefined();
      expect(JSON.stringify(result??{})).not.toContain(reason);
    }
    const explicit={...read,recent_context:messages.map(({role,content})=>({role,content}))};
    const direct=await mcp(app,f.owner.token,"recall",explicit);
    const both=await mcp(app,f.owner.token,"recall",explicit,ref);
    expect(both._meta[reference]).toBeUndefined();
    expect(both.structuredContent.agent_context).toBe(direct.structuredContent.agent_context);
    expect(direct.structuredContent.agent_context).toContain(reason);
    const clock=Date.now;
    try {
      const first=f.store.one("SELECT min(occurred_at) AS at FROM memory_events WHERE thread_id=?",read.thread_id);
      const end=Date.parse(first.at)+300_000;
      Date.now=()=>end;
      expect((await mcp(app,f.owner.token,"recall",read,ref))._meta[reference]).toBe(ref);
      Date.now=()=>end+1;
      expect((await mcp(app,f.owner.token,"recall",read,ref))._meta?.[reference]).toBeUndefined();
    } finally { Date.now=clock; }
    for (const field of ["content=NULL","companion_curation=0","metadata_json=NULL"]) {
      const thread_id="retention-"+field;
      const recent=await capture(thread_id);
      expect(recent).toBeDefined();
      f.store.run("UPDATE memory_events SET "+field+" WHERE thread_id=? AND role='user'",thread_id);
      expect((await mcp(app,f.owner.token,"recall",{...read,thread_id},recent))._meta?.[reference]).toBeUndefined();
    }
    const thread_id="revised";
    const previous=await capture(thread_id);
    const edits=[user("a:sk","What do you think of quiet carriages?"),
      {...messages[1],content:"I favor quiet carriages because people can rest."}];
    const revised=await mcp(app,f.owner.token,"remember",{thread_id,messages:edits},true);
    expect(revised.structuredContent.results.map((r:any)=>r.status)).toEqual(["accepted","accepted"]);
    expect(revised._meta?.[reference]).toBeUndefined();
    expect((await mcp(app,f.owner.token,"recall",{...read,thread_id},previous))._meta?.[reference]).toBeUndefined();
    f.event("guest","Hello",ago(5),{thread_id:read.thread_id,author_id:"visitor"});
    expect((await mcp(app,f.owner.token,"recall",read,ref))._meta?.[reference]).toBeUndefined();
  } finally {
    if(prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

type Fixture=ReturnType<typeof companionFixture>;
async function withPrivateView(check:(f:Fixture,app:App,view:ReturnType<Fixture["seed"]>)=>Promise<void>) {
  const f=companionFixture(), app=new App(f.store), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const view=f.seed("view",ago(86400),"I favor "+topic+" because "+reason+".",
      {subject:topic,predicate:"agent_favors",object:reason},assistant);
    await check(f,app,view);
  } finally {
    if(prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
}

test("both original messages must still be private communication with current delivery dependencies",()=>
  withPrivateView(async(f,app)=>{
    for(const role of ["user","assistant"]) for(const change of ["excluded","shared","notice","withdrawn","expired"]) {
      const thread_id=role+"-"+change;
      const ref=(await mcp(app,f.owner.token,"remember",{thread_id,messages},true))._meta[reference];
      expect(ref).toMatch(/^[a-f0-9]{64}$/);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE thread_id=? AND role=?",thread_id,role);
      if (change==="notice")
        f.store.run("UPDATE memory_events SET metadata_json=json_set(metadata_json,'$.message_type','automatic_status') WHERE id=?",id);
      else if (change==="excluded" || change==="shared")
        expect(f.store.run("UPDATE memory_event_controls SET visibility=? WHERE event_pk=?",change,id).changes).toBe(1);
      else {
        f.store.run(insertReceipt,thread_id,f.actor.id,"wren",thread_id,"[]",ago(60));
        if (change==="expired") f.store.run(insertDeliveryLink,thread_id,"dependency",f.actor.id,"agent:wren",ago(10));
        f.store.run("INSERT INTO memory_reply_receipts VALUES(?,?)",id,thread_id);
      }
      const denied=await mcp(app,f.owner.token,"recall",{...read,thread_id},ref);
      expect(denied._meta?.[reference],thread_id).toBeUndefined();
      expect(JSON.stringify(denied),thread_id).not.toContain(reason);
    }
  }));

test("a later write in the same thread invalidates a receipt even when the server clock goes backwards",()=>
  withPrivateView(async(f,app)=>{
    for (const role of ["user","assistant","inter_agent"]) {
      const thread_id="delayed-"+role;
      const pair=messages.map((m,i)=>({...m,occurred_at:ago(50-i*10)}));
      const ref=(await mcp(app,f.owner.token,"remember",{thread_id,messages:pair},true))._meta[reference];
      expect(ref).toMatch(/^[a-f0-9]{64}$/);
      // A clock tie within the pair or a later write elsewhere is harmless.
      f.store.run("UPDATE memory_events SET accepted_at=? WHERE thread_id=?",ago(20),thread_id);
      f.event("other-"+role,"This is a separate conversation.",ago(35),{thread_id:"other"});
      const confirmed=await mcp(app,f.owner.token,"recall",{...read,thread_id},ref);
      expect(confirmed._meta[reference]).toBe(ref);
      expect(confirmed.structuredContent.agent_context).toContain(reason);
      f.event("late-"+role,"Let's talk about luggage.",ago(35),{thread_id,role,
        author_id:role==="user"?"alex":role==="assistant"?"agent:wren":"agent:heron"});
      f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id=?",ago(30),"late-"+role);
      const denied=await mcp(app,f.owner.token,"recall",{...read,thread_id},ref);
      expect(denied._meta?.[reference],role).toBeUndefined();
      expect(JSON.stringify(denied),role).not.toContain(reason);
    }
  }));

for(const type of ["state_change","correction","retraction"] as const)
  test("a fresh opinion receipt follows independent evidence through "+type+" and withdrawal",()=>
    withPrivateView(async(f,app,view)=>{
      const copy=f.seed("copy",view.e.occurred_at,view.e.content,{subject:topic,predicate:"agent_favors",object:reason},assistant);
      expect(copy.id).toBe(view.id);
      f.seed("other",ago(86400),"I favor weekend quiet carriages because families can read.",
        {subject:"weekend quiet carriages",predicate:"agent_favors",object:"families can read"},assistant);
      const related=await mcp(app,f.owner.token,"recall",{...read,query:"What do you think about weekend quiet carriages?"});
      expect(related.structuredContent.agent_context).toContain("families can read");
      const ref=(await mcp(app,f.owner.token,"remember",{thread_id:read.thread_id,messages},true))._meta[reference];
      expect(ref).toMatch(/^[a-f0-9]{64}$/);
      const lookup=async(query:string)=>{
        const result=await mcp(app,f.owner.token,"recall",{...read,query},ref);
        expect(result._meta[reference]).toBe(ref);
        expect(JSON.stringify(result)).not.toContain("families can read");
        return result.structuredContent.companion;
      };
      const cited=(await lookup(follow)).opinions[0].basis[0].source.event_id;
      const kept=cited==="copy"?"view":"copy";
      f.remove(cited);
      expect((await lookup(follow)).opinions).toMatchObject([{view:"favor",basis:[{source:{event_id:kept}}]}]);
      // A delayed decision from an earlier exchange can change what is
      // supported while the immediately preceding answer is still pending.
      f.seed("later",ago(3600),statement,{subject:topic,predicate:"agent_opposes",object:"the ticket costs more",
        change:{type,target_ids:[view.id]}},assistant);
      const current=await lookup(follow), earlier=await lookup("Did you change your mind?");
      expect(current.opinions).toMatchObject([{view:"oppose",basis:[{source:{event_id:"later"}}]}]);
      expect(current.earlier_opinions).toBeUndefined();
      if (type==="state_change")
        expect(earlier.earlier_opinions).toMatchObject([{reason,source:{event_id:kept},replaced_by:{event_id:"later"}}]);
      else expect(JSON.stringify(earlier)).not.toContain(reason);
      f.remove(kept);
      expect((await lookup("Did you change your mind?")).earlier_opinions).toBeUndefined();
      f.remove("later");
      expect((await lookup(follow)).opinions).toEqual([]);
    }));

test("source changes before REST and after packing both invalidate the in-flight opinion",async()=>{
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS, clock=Date.now;
  for (const phase of ["before","after"]) for (const change of ["edit","delete","grants","owner","reset","expired"]) {
    const f=companionFixture(), app=new App(f.store);
    app.memory=f.memory;
    try {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
      f.seed("independent",ago(86400),"I favor "+topic+" because "+reason+".",
        {subject:topic,predicate:"agent_favors",object:reason},assistant);
      const thread_id=read.thread_id;
      const ref=(await mcp(app,f.owner.token,"remember",{thread_id,messages},true))._meta[reference];
      const send=app.fetch.bind(app);
      app.fetch=async request=>{
        if (!request.url.endsWith("/v1/recall")) return send(request);
        const input=await request.clone().text();
        expect(input).not.toMatch(/quiet carriages|ticket costs/);
        expect(input).not.toContain(ref);
        const reply=phase==="after" ? await send(request) : undefined;
        if (change==="delete") await mcp(app,f.owner.token,"forget",{thread_id,message_ids:["reply"]});
        if (change==="edit") await mcp(app,f.owner.token,"remember",{thread_id,messages:[user("a:sk","What do you think of quiet carriages?")]});
        if (change==="grants") f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='write'",f.actor.id);
        if (change==="owner") delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
        if (change==="reset") f.store.run("UPDATE derived_brain_reset_state SET epoch=epoch+1");
        if (change==="expired") Date.now=()=>clock()+301_000;
        return reply ?? send(request);
      };
      const result=await mcp(app,f.owner.token,"recall",read,ref);
      expect(result.isError,phase+" "+change).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(JSON.stringify(result)).not.toMatch(/commuters|quiet carriages|ticket costs/);
    } finally {
      Date.now=clock;
      if(prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
      f.store.close();
    }
  }
});
