import { expect, test } from "bun:test";
import { AtlasClientError } from "../plugins/atlas-companion/client.ts";
import { openAtlasConversation } from "../plugins/atlas-companion/conversation.ts";
import { App } from "../src/app.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const user={role:"user",message_id:"u",content:"Where is my rain jacket?"} as const;
const reply={role:"assistant",message_id:"a",content:"It's in the cedar chest."} as const;
const recent_context=[{role:"user",content:"It goes with my old blue hat."}] as const;
const noLongerCurrent={code:"transport"};

function setup() {
  const f=companionFixture();
  const app=new App(f.store);
  app.memory=f.memory;
  f.seed("jacket",at(1),"My rain jacket is in the cedar chest.",{
    kind:"assertion",subject:"Rain jacket",predicate:"kept_in",object:"the cedar chest",scope:"user:alex"});
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const map=()=>{process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";};
  map();
  const requests:any[]=[];
  const config={
    endpoint:"https://example.invalid/mcp",agent_id:"wren",workspace_id:f.actor.workspace_id,token:f.owner.token,
    thread_id:"other",fetch:async (r:Request)=>{
      requests.push(await r.clone().json());
      return app.fetch(r);
    },
  };
  const owner={...config,audience:"private" as const,verified_owner:true,capture:true,companion:true};
  const captured=()=>f.store.all("SELECT * FROM memory_events WHERE thread_id='other' ORDER BY role DESC");
  const done=()=>{
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  };
  return {config,owner,requests,captured,done,map};
}

test("opening checks a specific destination and speaker without disclosing the conversation",async()=>{
  const f=setup();
  try {
    for (const extra of [
      {agent_id:"wrong-agent"},{workspace_id:"wrong-workspace"},
    ]) await expect(openAtlasConversation({...f.owner,...extra})).rejects.toMatchObject({code:"binding"});
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    await expect(openAtlasConversation(f.owner)).rejects.toMatchObject({code:"binding"});
    for(const request of f.requests) {
      expect(["ping","status"]).toContain(request.params?.name??request.method);
      expect(request.params?.arguments??{}).toEqual({});
      expect(JSON.stringify(request)).not.toContain("other");
    }
    f.map();
    const chat=await openAtlasConversation(f.config);
    const first=await chat.beforeTurn(user);
    expect(first.packet.retrieval).toMatchObject({conversation_scope:"thread",history_withheld:true});
    expect(first.packet.agent_context).toBe("");
    expect(first.packet.token_budget).toBe(300);
    expect(f.requests.at(-1).params.arguments.embedding_wait_ms).toBe(0);
    chat.setAudience("private");
    const second=await chat.beforeTurn(user);
    expect(second.packet.retrieval.conversation_scope).toBe("thread");
    expect(second.packet.memories).toEqual([]);
    expect(second.packet.retrieval.history_withheld).toBeUndefined();
    expect(await second.afterTurn(reply)).toBeUndefined();
    expect(f.captured()).toHaveLength(0);
  } finally {f.done();}
});

test("a farewell leaves the next visit available, a recording veto in it pauses the session",async()=>{
  const f=setup();
  try {
    for (const companion of [true,false]) {
      const chat=await openAtlasConversation({...f.owner,companion});
      for (const content of ["Well. Lights out. No need to keep me here. Goodnight.",
          "Please don't keep me here. I have to go.","Don't keep us here. We've got a train to catch."]) {
        const goodbye=await chat.beforeTurn({...user,content});
        expect(goodbye.packet.retrieval.capture_paused,content).toBeUndefined();
        if (companion) {
          expect(["let_go","respect_boundary"]).toContain(goodbye.packet.companion!.response.posture);
          expect(goodbye.packet.companion?.response.lookup_only).toBeUndefined();
        }
        expect(chat.capturePaused).toBe(false);
        expect((await chat.beforeTurn(user)).packet.context).toContain("cedar chest");
      }
      const veto=await chat.beforeTurn({...user,content:"No need to keep me here. Don't keep this here. Goodnight."});
      expect(veto.packet.retrieval.capture_paused).toBe(true);
      expect(chat.capturePaused).toBe(true);
      expect((await chat.beforeTurn(user)).packet.context).toBe("");
      expect(await veto.afterTurn(reply)).toBeUndefined();
      chat.close();
    }
    expect(f.captured()).toHaveLength(0);
  } finally {f.done();}
});

test("ping and status use the read timeout unless the host sets a separate handshake limit",async()=>{
  const f=setup();
  let slow="ping";
  const options={...f.config,read_timeout_ms:25,write_timeout_ms:2000,fetch:async (request:Request)=>{
    const response=await f.config.fetch(request);
    const body=f.requests.at(-1);
    if ((body.params?.name ?? body.method)===slow) await Bun.sleep(100);
    return response;
  }};
  try {
    await expect(openAtlasConversation(options)).rejects.toMatchObject({code:"timeout"});
    expect(f.requests.map(r=>r.method)).toEqual(["ping"]);
    expect(f.captured()).toHaveLength(0);
    slow="status";
    await expect(openAtlasConversation(options)).rejects.toMatchObject({code:"timeout"});
    expect(f.requests.map(r=>r.params?.name ?? r.method)).toEqual(["ping","ping","status"]);
    const chat=await openAtlasConversation({...options,handshake_timeout_ms:1000});
    chat.close();
    expect(f.requests.every(r=>!r.params || !Object.keys(r.params.arguments).length)).toBe(true);
  } finally {f.done();}
});

test("a public reply omits earlier messages and has no write capability",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation(f.owner);
    const privateTurn=await chat.beforeTurn(user);
    expect(privateTurn.packet.agent_context).toContain("cedar chest");
    expect(JSON.stringify(privateTurn)).not.toContain("cedar chest");
    chat.setAudience("shared");
    for(const disable_cues of [false,true]) {
      const turn=await chat.beforeTurn(user,{recent_context,disable_cues,withhold_history:false});
      expect(turn.packet.retrieval.history_withheld).toBe(true);
      expect(turn.packet.memories).toEqual([]);
      expect(turn.packet.agent_context).not.toContain("cedar chest");
      expect(f.requests.at(-1).params.arguments).toMatchObject({withhold_history:true,recent_context:[]});
      expect(await turn.afterTurn(reply)).toBeUndefined();
    }
    chat.setAudience("private");
    const again=await chat.beforeTurn(user);
    expect(again.packet.context).toContain("cedar chest");
    expect(privateTurn.signal.aborted).toBe(true);
    expect(()=>privateTurn.packet).toThrow(AtlasClientError);
    await expect(privateTurn.afterTurn(reply)).rejects.toMatchObject(noLongerCurrent);
    chat.close();
    chat.close();
    expect(again.signal.aborted).toBe(true);
    expect(()=>again.packet).toThrow(AtlasClientError);
    expect(()=>chat.setAudience("private")).toThrow(AtlasClientError);
    await expect(chat.beforeTurn(user)).rejects.toMatchObject(noLongerCurrent);
    expect(f.captured()).toHaveLength(0);
  } finally {f.done();}
});

test("an audience change rejects pending responses even when transport ignores cancellation",async()=>{
  const f=setup();
  try {
    const ready=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
    const signals:AbortSignal[]=[];
    const chat=await openAtlasConversation({...f.owner,fetch:async r=>{
      const res=await f.owner.fetch(r);
      if (f.requests.at(-1).params?.name==="recall" && signals.length<2) {
        signals.push(r.signal);
        if(signals.length===2) ready.resolve();
        await release.promise;
      }
      return res;
    }});
    const early=Promise.allSettled([chat.beforeTurn(user),chat.beforeTurn(user)]);
    await ready.promise;
    chat.setAudience("shared");
    chat.setAudience("private");
    release.resolve();
    for (const result of await early) expect(result).toMatchObject({status:"rejected",reason:noLongerCurrent});
    expect(signals.every(s=>s.aborted)).toBe(true);
    expect((await chat.beforeTurn(user)).packet.context).toContain("cedar chest");
    chat.close();
  } finally {f.done();}
});

test("a verified destination requires an audience confirmation on every read",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation({...f.owner,fetch:async r=>{
      const response=await f.owner.fetch(r);
      if (f.requests.at(-1).params?.name!=="recall") return response;
      const data=await response.json() as any;
      delete data.result._meta;
      return Response.json(data);
    }});
    await expect(chat.beforeTurn(user)).rejects.toMatchObject({code:"protocol"});
    expect(f.captured()).toHaveLength(0);
    chat.close();
  } finally {f.done();}
});

test("a direct recording request pauses capture even with no room for companion text",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation(f.owner);
    for (const content of ["Turn off memory.","Forget about me.","Please do not save this.",
        "Keep this off the record.","I don't want you to record what I say."]) {
      for (const hints of [{disable_cues:true},{token_budget:0},{token_budget:1},{withhold_history:true},{}]) {
        const turn=await chat.beforeTurn({...user,content},hints);
        expect(turn.packet.retrieval,content).toMatchObject({capture_paused:true,history_withheld:true});
        expect(await turn.afterTurn(reply)).toBeUndefined();
      }
    }
    for (const content of ["The phrase was “Turn off memory.”","I remember the food.","Please forget the traffic for a minute.",
        "Are there any memories about my uncle?","How do you erase a memory card?","Do not save the files to the desktop."]) {
      const turn=await chat.beforeTurn({...user,content},{disable_cues:true});
      expect(turn.packet.retrieval.capture_paused,content).toBeUndefined();
    }
    expect(f.captured()).toHaveLength(0);
    chat.close();
  } finally {f.done();}
});

test("the host can opt out locally before any settings request or model call",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation(f.owner);
    const first=await chat.beforeTurn(user);
    const before=f.requests.length;
    expect(chat.capturePaused).toBe(false);
    chat.pauseCapture();
    chat.pauseCapture();
    expect(chat.capturePaused).toBe(true);
    expect(first.signal.aborted).toBe(true);
    await expect(first.afterTurn(reply)).rejects.toMatchObject(noLongerCurrent);
    expect(f.requests).toHaveLength(before);
    const next=await chat.beforeTurn(user,{recent_context,withhold_history:false});
    expect(f.requests.at(-1).params.arguments).toMatchObject({recent_context:[],withhold_history:true});
    expect(next.packet.memories).toEqual([]);
    expect(await next.afterTurn(reply)).toBeUndefined();
    expect(f.captured()).toHaveLength(0);
    chat.close();
    expect(()=>chat.pauseCapture()).toThrow(AtlasClientError);
  } finally {f.done();}
});

test("a recording veto retires pending turns and outlasts a return to private conversation",async()=>{
  const f=setup();
  const ready=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  try {
    const chat=await openAtlasConversation({...f.owner,fetch:async r=>{
      const response=await f.owner.fetch(r);
      if (f.requests.at(-1).params?.arguments?.query===user.content) {
        ready.resolve();
        await release.promise;
      }
      return response;
    }});
    const earlier=await chat.beforeTurn({...user,content:"Hello."});
    const pending=Promise.allSettled([chat.beforeTurn(user)]);
    await ready.promise;
    const stop=await chat.beforeTurn({...user,content:"Turn off memory."},{token_budget:0,disable_cues:true});
    release.resolve();
    expect(await pending).toMatchObject([{status:"rejected",reason:noLongerCurrent}]);
    expect(earlier.signal.aborted).toBe(true);
    expect(()=>earlier.packet).toThrow(AtlasClientError);
    await expect(earlier.afterTurn(reply)).rejects.toMatchObject(noLongerCurrent);
    expect(stop.signal.aborted).toBe(false);
    expect(stop.packet.retrieval).toMatchObject({capture_paused:true,history_withheld:true});
    expect(await stop.afterTurn(reply)).toBeUndefined();
    const repeated=await chat.beforeTurn({...user,content:"Keep this off the record."});
    expect(repeated.packet.retrieval.capture_paused).toBe(true);
    expect(repeated.signal).toBe(stop.signal);
    for (const audience of ["private","shared","private"] as const) {
      chat.setAudience(audience);
      const later=await chat.beforeTurn(user,{recent_context,withhold_history:false});
      expect(f.requests.at(-1).params.arguments).toMatchObject({withhold_history:true,recent_context:[]});
      expect(later.packet.retrieval.history_withheld).toBe(true);
      expect(later.packet.agent_context).not.toContain("cedar chest");
      expect(await later.afterTurn(reply)).toBeUndefined();
    }
    expect(f.requests.some(r=>r.params?.name==="remember")).toBe(false);
    expect(f.captured()).toHaveLength(0);
    chat.close();
  } finally {release.resolve();f.done();}
});

test("only an explicit afterTurn stores original dialogue under the fixed speaker",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation({...f.owner,companion_curation:true});
    const changed={...user,content:String(user.content)};
    const reading=chat.beforeTurn(changed);
    changed.content="This was edited after submission.";
    const turn=await reading;
    expect(f.captured()).toHaveLength(0);
    expect(await turn.afterTurn(reply)).toMatchObject({accepted:2});
    expect(await turn.afterTurn(reply)).toMatchObject({accepted:0,unchanged:2});
    const saved=f.captured();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({role:"user",author_id:"alex",content:user.content,companion_curation:1});
    expect(saved[1]).toMatchObject({role:"assistant",author_id:"agent:wren",content:reply.content,companion_curation:1});
    const readOnlyVeto=await chat.beforeTurn({...user,message_id:"alone"},{withhold_history:true});
    expect(readOnlyVeto.packet.retrieval.history_withheld).toBe(true);
    expect(await readOnlyVeto.afterTurn()).toMatchObject({accepted:1});
    const notice=await chat.beforeTurn({...user,content:"Turn off memory.",message_id:"stop"});
    expect(await notice.afterTurn()).toBeUndefined();
    expect(f.captured()).toHaveLength(3);
    chat.close();
    const guest=await openAtlasConversation({...f.config,thread_id:"lobby",capture:true,audience:"private"});
    const last=await guest.beforeTurn(user);
    expect(await last.afterTurn()).toMatchObject({accepted:1});
    const command=f.requests.at(-1).params;
    expect(command.arguments).toEqual({thread_id:"lobby",messages:[user]});
    expect(command._meta["atlas/host-v1"]).toEqual({guest:true,curation:false});
    guest.close();
  } finally {f.done();}
});

test("closing during capture stops unsent messages and makes an in-flight result uncertain",async()=>{
  for (const dispatched of [false,true]) {
    const f=setup();
    try {
      const sent=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
      const chat=await openAtlasConversation({...f.owner,fetch:async r=>{
        const res=await f.owner.fetch(r);
        if(f.requests.at(-1).params?.name==="remember") {
          sent.resolve();
          await release.promise;
        }
        return res;
      }});
      const turn=await chat.beforeTurn(user);
      const saving=turn.afterTurn(reply);
      if(dispatched) await sent.promise;
      chat.close();
      release.resolve();
      await expect(saving).rejects.toMatchObject(noLongerCurrent);
      expect(f.requests.filter(r=>r.params?.name==="remember")).toHaveLength(dispatched ? 1 : 0);
      expect(f.captured()).toHaveLength(dispatched ? 2 : 0);
    } finally {f.done();}
  }
});

test("invalid host options and tool-shaped messages cannot change scope or recording permission",async()=>{
  const f=setup();
  try {
    for (const extra of [
      {thread_id:" "},{verified_owner:1},{audience:"probably"},{capture:"true"},{companion_details:true},
      {companion_curation:true},{unverified_speaker:false},
    ]) await expect(openAtlasConversation({...f.config,...extra} as any)).rejects.toMatchObject({code:"config"});
    expect(f.requests).toHaveLength(0);
    const chat=await openAtlasConversation(f.owner);
    for(const extra of [{thread_id:"home"},{withhold_history:"false"},{capture:true},{companion:true},{query:"other"},{verified_owner:true}])
      await expect(chat.beforeTurn(user,extra as any)).rejects.toMatchObject({code:"input"});
    const requests=f.requests.length;
    for(const extra of [{role:"tool"},{role:"assistant"},{generated_notification:true},{occurred_at:42},{message_id:""},
        {content:"This lookup didn’t delete any Atlas messages."}])
      await expect(chat.beforeTurn({...user,...extra} as any)).rejects.toMatchObject({code:"input"});
    expect(f.requests).toHaveLength(requests);
    const turn=await chat.beforeTurn(user);
    for(const extra of [{role:"tool"},{role:"user"},{generated_notification:true},{message_id:user.message_id}])
      await expect(turn.afterTurn({...reply,...extra} as any)).rejects.toMatchObject({code:"input"});
    expect(()=>chat.setAudience("invalid" as any)).toThrow(AtlasClientError);
    expect(turn.signal.aborted).toBe(true);
    expect((await chat.beforeTurn(user)).packet.retrieval.history_withheld).toBe(true);
    expect(f.captured()).toHaveLength(0);
  } finally {f.done();}
});

test("an ownership mapping change cannot downgrade a running conversation or silently relabel a write",async()=>{
  const f=setup();
  try {
    const chat=await openAtlasConversation(f.owner);
    const turn=await chat.beforeTurn(user);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    await expect(turn.afterTurn(reply)).rejects.toMatchObject({code:"protocol"});
    await expect(chat.beforeTurn(user)).rejects.toMatchObject({code:"protocol"});
    expect(f.captured()).toHaveLength(0);
    chat.close();
  } finally {f.done();}
});

test("withdrawal of consent applies to the full host session even without cues or a content budget",async()=>{
  const f=setup();
  try {
    for (const q of ["I'm not comfortable with this being saved.","No more logging.",
      "I withdraw permission to record this.","Can I talk off the record?","Keep our chat out of your memory."]) {
      const chat=await openAtlasConversation({...f.owner,companion:false});
      const pending=await chat.beforeTurn(user);
      const turn=await chat.beforeTurn({...user,content:"Where is my rain jacket? "+q},{token_budget:0});
      expect(chat.capturePaused,q).toBe(true);
      expect(turn.packet.retrieval,q).toMatchObject({capture_paused:true,history_withheld:true});
      expect(pending.signal.aborted,q).toBe(true);
      expect(await turn.afterTurn(reply)).toBeUndefined();
      chat.setAudience("shared");
      chat.setAudience("private");
      const next=await chat.beforeTurn({...user,content:"Start saving again. Where is my jacket?"});
      expect(next.packet.memories).toEqual([]);
      expect(await next.afterTurn(reply)).toBeUndefined();
      chat.close();
    }
    expect(f.captured()).toEqual([]);
  } finally {f.done();}
});

test("a recent unforwarded user opt-out can still pause capture before clipping", async () => {
  const f = setup();
  try {
    const text = "I don't want my details saved. " + "A long disclosure. ".repeat(70);
    for (const [role, content, pause] of [
      ["assistant", text, false],
      ["user", "A person next to me said “" + text + "”", false],
      ["user", text, true],
    ] as const) {
      const chat = await openAtlasConversation({ ...f.owner, companion: false });
      const turn = await chat.beforeTurn(user, { recent_context: [
        { role, content }, { role: "assistant", content: "OK." },
      ] });
      expect(chat.capturePaused).toBe(pause);
      expect(!!turn.packet.retrieval.capture_paused).toBe(pause);
      if (pause) {
        expect(turn.packet.retrieval.history_withheld).toBe(true);
        expect(await turn.afterTurn(reply)).toBeUndefined();
      }
      chat.close();
    }
    expect(f.captured()).toEqual([]);
  } finally { f.done(); }
});
