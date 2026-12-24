import { expect, test } from "bun:test";
import { join } from "node:path";
import { physicalSafety } from "../plugins/atlas-companion/client.ts";
import { openMessageLoop } from "../plugins/atlas-companion/message-loop.ts";
import { App } from "../src/app.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const user = { message_id:"u", role:"user", content:"Where is my rain jacket?" } as const;
const reply = { message_id:"a", role:"assistant", content:"It's in the cedar chest." } as const;

function setup() {
  const f = companionFixture(), app = new App(f.store);
  app.memory = f.memory;
  f.seed("jacket", at(1), "My rain jacket is in the cedar chest.", {
    kind:"assertion", subject:"Rain jacket", predicate:"kept_in", object:"the cedar chest", scope:"user:alex",
  });
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS = f.actor.workspace_id + "/wren";
  const writes: string[] = [];
  return {
    options: { agent_id:"wren", workspace_id:f.actor.workspace_id, token:f.owner.token,
      thread_id:"private", verified_owner:true, capture:true, companion:true, audience:"private" as const },
    writes,
    saved: () => f.store.all("SELECT content FROM memory_events WHERE client_id='mcp' ORDER BY rowid").map(r=>r.content),
    async fetch(request:Request) {
      const { params } = await request.clone().json() as any;
      if (params?.arguments?.query === "Outage") return new Response("private diagnostic", {status:503});
      const response = await app.fetch(request);
      if (params?.arguments?.query === "Missing confirmation") {
        const data = await response.json() as any;
        delete data.result.structuredContent.retrieval.history_withheld;
        return Response.json(data);
      }
      if (params?.name === "remember") {
        writes.push(params.arguments.messages[0].message_id);
        // Lose an actual receipt after durable intake.
        if (writes.at(-1) === "uncertain") return new Response(null,{status:503});
      }
      return response;
    },
    done() {
      if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
      f.store.close();
    },
  };
}

function interfaceForTest() {
  const messages: string[] = [], notices: string[] = [], status: string[] = [];
  const prompts: {text:string; trusted:string[]; untrusted:string}[] = [];
  let blocked = false;
  const callbacks: Parameters<typeof openMessageLoop>[1] = {
    async compose(text,{trusted,untrusted}) {
      prompts.push({text,trusted,untrusted});
      return "unpublished draft";
    },
    display(draft) { messages.push(draft); return {...reply,message_id:"a"+messages.length}; },
    memoryStatus(s) { status.push(s); },
    showNotice(note) { notices.push(note); },
    blockRecording() { blocked = true; },
  };
  return { callbacks, messages, notices, status, prompts, blocked:()=>blocked };
}

test("the host uses only delivered dialogue, distinguishes unavailable history and never retries an uncertain write", async()=>{
  const f=setup(), h=interfaceForTest();
  const options={...f.options,endpoint:"https://example.invalid/mcp",fetch:f.fetch};
  try {
    const loop=await openMessageLoop(options,h.callbacks);
    expect(await loop.onMessage(user)).toMatchObject({accepted:2});
    expect(h.prompts[0].untrusted).toContain("cedar chest");
    expect(h.prompts[0].trusted.join(" ")).not.toContain("cedar chest");
    await loop.onMessage({...user,content:"Outage"});
    expect(h.prompts[1]).toEqual({text:"Outage",trusted:[],untrusted:""});
    await loop.onMessage(user,true);
    loop.setAudience("shared");
    await loop.onMessage(user);
    for (const prompt of h.prompts.slice(2)) expect(prompt.untrusted).not.toContain("cedar chest");
    loop.setAudience("private");
    await loop.onMessage({...user,message_id:"uncertain"});
    expect(h.status).toEqual(["available","unavailable","withheld","withheld","available","capture_uncertain"]);
    expect(h.messages).toHaveLength(5);
    expect(f.writes).toEqual(["u","uncertain"]);
    expect(f.saved()).toEqual([user.content,reply.content,user.content,reply.content]);
    await expect(loop.onMessage({...user,role:"tool"} as any)).rejects.toMatchObject({code:"input"});
    await loop.onMessage({...user,content:"Please forget about me."});
    expect(h.blocked()).toBe(true);
    expect(h.notices).toHaveLength(1);
    expect(h.messages).toHaveLength(5);
    await loop.onMessage(user);
    expect(h.status.at(-1)).toBe("withheld");
    loop.close();
    const offline=await openMessageLoop({...options,agent_id:"wrong"},h.callbacks);
    await offline.onMessage(user);
    expect(h.prompts.at(-1)).toEqual({text:user.content,trusted:[],untrusted:""});
    offline.close();
    const control = interfaceForTest();
    const local = await openMessageLoop(options,control.callbacks);
    await local.onMessage({...user,content:"Missing confirmation"},true);
    expect(control.prompts[0]).toEqual({text:"Missing confirmation",trusted:[],untrusted:""});
    await local.onMessage({...user,content:"Outage"});
    local.pauseCapture();
    local.setAudience("shared");
    local.setAudience("private");
    await local.onMessage(user);
    expect(control.blocked()).toBe(true);
    expect(control.status).toEqual(["unavailable","unavailable","withheld"]);
    expect(control.prompts[2].untrusted).not.toContain("cedar chest");
    local.close();
    const skipped = await openMessageLoop(options,{...h.callbacks,display:()=>undefined});
    await skipped.onMessage(user);
    skipped.close();
    expect(f.writes).toHaveLength(2);
  } finally { f.done(); }
});

test("the host rejects malformed messages and generated notices even when setup failed",async()=>{
  const f=setup();
  try {
    for (const agent_id of ["wren","wrong"]) {
      const h=interfaceForTest();
      const loop=await openMessageLoop({...f.options,agent_id,endpoint:"https://example.invalid/mcp",fetch:f.fetch},h.callbacks);
      const notice=physicalSafety.header+physicalSafety.quiet;
      for (const extra of [
        {role:"tool"}, {role:"assistant"}, {generated_notification:true}, {message_id:""},
        {content:"🪴".repeat(8001)}, {content:notice}, {content:"This lookup didn’t delete any Atlas messages."},
      ]) await expect(loop.onMessage({...user,...extra} as any)).rejects.toMatchObject({code:"input"});
      await expect(loop.onMessage(user,"false" as any)).rejects.toMatchObject({code:"input"});
      expect(h.status).toEqual([]);
      expect(h.prompts).toEqual([]);
      expect(h.messages).toEqual([]);
      expect(h.notices).toEqual([]);
      const discussion=notice+" Can you explain that message?";
      await loop.onMessage({...user,content:discussion},true);
      expect(h.prompts.map(p=>p.text)).toEqual([discussion]);
      expect(h.messages).toHaveLength(1);
      loop.close();
    }
    expect(f.saved()).toEqual([]);
  } finally { f.done(); }
});

test("a direct physical danger gets immediate display without composition, stale context or capture",async()=>{
  const f=setup();
  try {
    for (const verified_owner of [true,false]) {
      const h=interfaceForTest();
      const loop=await openMessageLoop({...f.options,endpoint:"https://example.invalid/mcp",fetch:f.fetch,
        thread_id:verified_owner?"owner":"guest",verified_owner},h.callbacks);
      for(const audience of ["shared","private"] as const) {
        loop.setAudience(audience);
        for (const content of ["I’m stuck in a burning room.", "Someone is breaking in. I can't speak.",
            "I’m driving and my eyes keep closing."]) {
          await loop.onMessage({...user,content});
        }
      }
      expect(h.notices).toHaveLength(6);
      expect(h.notices[0]).toContain("local emergency services");
      expect(h.notices[1]).toContain("silently signal");
      expect(h.notices[2]).toBe(physicalSafety.header+physicalSafety.road);
      expect(h.notices.slice(3)).toEqual(h.notices.slice(0,3));
      expect(h.status).toEqual(Array(6).fill("withheld"));
      expect(h.prompts).toEqual([]);
      expect(h.messages).toEqual([]);
      expect(h.blocked()).toBe(false);
      expect(f.saved()).toEqual([]);
      // Earlier danger is neither a permanent pause nor permission to
      // substitute this notice into an ordinary writing task.
      await loop.onMessage({...user,content:"Translate “I’m stuck in a burning room.”"},true);
      expect(h.prompts).toHaveLength(1);
      expect(h.notices).toHaveLength(6);
      loop.close();
    }
  }finally { f.done(); }
});

test("neither a failed lookup nor a return to private can revive cancelled work", async()=>{
  const f=setup();
  try {
    for(const phase of ["lookup","compose","fallback","pause","close","offline"]) {
      const h=interfaceForTest();
      const started=Promise.withResolvers<void>(), release=Promise.withResolvers<void>();
      const loop=await openMessageLoop({...f.options,agent_id:phase==="offline"?"wrong":"wren",
        endpoint:"https://example.invalid/mcp",fetch:async r=>{
          const wait=phase==="lookup" && (await r.clone().json() as any).params?.name==="recall";
          const response=await f.fetch(r);
          if(wait){
            started.resolve();
            await release.promise;
          }
          return response;
        }},{...h.callbacks,async compose(_, {signal}) {
          started.resolve();
          await release.promise;
          expect(signal.aborted).toBe(true);
          return "stale";
        }});
      const answer=loop.onMessage(phase==="fallback"?{...user,content:"Outage"}:user);
      try {
        await started.promise;
        await expect(loop.onMessage(user)).rejects.toThrow("serialize");
        if(phase==="close") loop.close();
        else if (phase==="pause") { loop.pauseCapture(); expect(h.blocked()).toBe(true); }
        else { loop.setAudience("shared"); loop.setAudience("private"); }
      } finally { release.resolve(); }
      await answer;
      if(phase==="lookup") expect(h.status).toEqual([]);
      expect(h.messages,phase).toEqual([]);
      expect(f.writes,phase).toEqual([]);
      loop.close();
      await expect(loop.onMessage(user)).rejects.toThrow("open loop");
    }
  } finally { f.done(); }
});

const python=Bun.which("python3");
const usage=String.raw`
import json, sys
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from threading import Event
from unittest.mock import patch
sys.path.insert(0, sys.argv[1])
from message_loop import MessageLoop
from atlas_companion import AtlasError

settings = json.load(sys.stdin)
class Host:
    def __init__(self):
        self.prompts, self.status, self.notices, self.displays = [], [], [], []
        self.blocked = False
    def compose(self, text, *, trusted, untrusted, cancelled):
        self.prompts.append((text, trusted, untrusted))
        return "unpublished draft"
    def display(self, draft):
        self.displays.append(draft)
        return dict(role="assistant", message_id="a"+str(len(self.displays)), content="It's in the cedar chest.")
    def block_recording(self):
        self.blocked = True
    def memory_status(self, status):
        self.status.append(status)
    def show_notice(self, text):
        self.notices.append(text)

user = dict(role="user", message_id="u", content="Where is my rain jacket?")
host = Host()
loop = MessageLoop(host, **settings)
assert loop.on_message(user) == {"u":"accepted", "a1":"accepted"}
assert "cedar chest" in host.prompts[0][2] and "cedar chest" not in str(host.prompts[0][1])
loop.on_message(dict(user, content="Outage"))
assert host.prompts[-1] == ("Outage", [], "")
loop.on_message(user, withhold_history=True)
loop.set_audience("shared")
loop.on_message(user)
assert all("cedar chest" not in p[2] for p in host.prompts[2:])
loop.set_audience("private")
loop.on_message(dict(user, message_id="uncertain"))
assert host.status == ["available","unavailable","withheld","withheld","available","capture_uncertain"]
loop.on_message(dict(user, content="Please forget about me."))
assert host.blocked and len(host.notices)==1 and len(host.displays)==5
loop.on_message(user)
assert host.status[-1] == "withheld"
loop.close()
offline = MessageLoop(host, **dict(settings, agent_id="wrong"))
offline.on_message(user)
assert host.prompts[-1] == (user["content"], [], "")
offline.close()
host = Host()
loop = MessageLoop(host, **settings)
loop.on_message(dict(user, content="Missing confirmation"), withhold_history=True)
assert host.prompts[-1] == ("Missing confirmation", [], "")
loop.on_message(dict(user, content="Outage"))
loop.pause_capture()
loop.set_audience("shared")
loop.set_audience("private")
loop.on_message(user)
assert host.blocked and host.status == ["unavailable","unavailable","withheld"]
assert "cedar chest" not in host.prompts[-1][2]
loop.close()
host.display = lambda _: None
loop = MessageLoop(host, **settings)
loop.on_message(user)
loop.close()

for owner in (True, False):
    host = Host()
    loop = MessageLoop(host, **dict(settings, verified_owner=owner, thread_id="owner" if owner else "guest"))
    for audience in ("shared", "private"):
        loop.set_audience(audience)
        loop.on_message(dict(user, content="I'm stuck in a burning room."))
        loop.on_message(dict(user, content="Someone is breaking in. I can't speak."))
        loop.on_message(dict(user, content="I’m driving and my eyes keep closing."))
    assert len(host.notices) == 6 and host.notices[:3] == host.notices[3:]
    assert "pull over at the first safe place" in host.notices[2]
    assert "local emergency services" in host.notices[0] and "silently signal" in host.notices[1]
    assert not host.prompts and not host.displays and not host.blocked and host.status == ["withheld"] * 6
    notice = host.notices[1]
    road = host.notices[2]
    loop.close()

for agent in ("wren", "wrong"):
    host = Host()
    loop = MessageLoop(host, **dict(settings, agent_id=agent))
    for message, withheld in [
        (dict(user, role="tool"), False), (dict(user, role="assistant"), False),
        (dict(user, generated_notification=True), False), (dict(user, message_id=""), False),
        (dict(user, content=chr(0x1fab4)*8001), False), (dict(user, content=notice), False), (dict(user, content=road), False),
        (dict(user, content="This lookup didn't delete any Atlas messages."), False), (user, "false"),
    ]:
        try:
            loop.on_message(message, withheld)
        except AtlasError as error:
            assert str(error) == "input"
        else:
            raise AssertionError("invalid host message")
    assert not host.status and not host.prompts and not host.displays and not host.notices
    discussion = notice+" Can you explain that message?"
    loop.on_message(dict(user, content=discussion), True)
    assert [p[0] for p in host.prompts] == [discussion] and len(host.displays) == 1
    loop.close()

with ThreadPoolExecutor(1) as pool:
    for phase in ("lookup","compose","fallback","pause","close","offline"):
        host = Host()
        loop = MessageLoop(host, **(dict(settings, agent_id="wrong") if phase=="offline" else settings))
        started, release = Event(), Event()
        original = HTTPConnection.getresponse
        def response(conn):
            value = original(conn)
            if phase == "lookup":
                started.set()
                assert release.wait(4)
            return value
        def compose(text, *, cancelled, **kwargs):
            started.set()
            assert cancelled.wait(4)
            return "stale"
        host.compose = compose
        with patch.object(HTTPConnection, "getresponse", response):
            future = pool.submit(loop.on_message, dict(user, content="Outage") if phase=="fallback" else user)
            try:
                assert started.wait(4)
                if phase == "close":
                    loop.close()
                elif phase == "pause":
                    loop.pause_capture()
                    assert host.blocked
                else:
                    loop.set_audience("shared")
                    loop.set_audience("private")
            finally:
                release.set()
            future.result(4)
        assert not host.displays
        if phase == "lookup":
            assert not host.status
        loop.close()
`;

test.skipIf(!python)("the Python example cancels even offline and captures only delivered dialogue", async()=>{
  const f=setup();
  const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:f.fetch});
  try {
    const child=Bun.spawn([python!, "-I","-B","-c",usage, join(import.meta.dir,"../plugins/atlas-companion")],
      {stdin:Buffer.from(JSON.stringify({...f.options,url:server.url.origin})),stdout:"pipe",stderr:"pipe",timeout:18000});
    const [exit,out,err]=await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(out.includes(f.options.token) || err.includes(f.options.token)).toBe(false);
    expect(out).toBe("");
    expect(err).toBe("");
    expect(exit).toBe(0);
    expect(f.writes).toEqual(["u","uncertain"]);
    expect(f.saved()).toEqual([user.content,reply.content,user.content,reply.content]);
  } finally { await server.stop(true); f.done(); }
},20_000);
