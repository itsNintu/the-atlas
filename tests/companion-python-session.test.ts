import { expect, test } from "bun:test";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const python = Bun.which("python3");
const host = String.raw`
import json, sys
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from threading import Event, current_thread
from unittest.mock import patch
sys.path.insert(0, sys.argv[1])
from atlas_companion import AtlasError, open_atlas_conversation

settings = json.load(sys.stdin)
def chat(**options):
    return open_atlas_conversation(**dict(settings, **options))

def fails(code, task, *args, **kwargs):
    try:
        task(*args, **kwargs)
    except AtlasError as error:
        assert str(error) == code and settings["token"] not in repr(error)
        return
    raise AssertionError("expected rejection")

def user(key, text="Where is the brass compass?"):
    return dict(role="user", message_id=key, content=text)

for option in [dict(verified_owner=1), dict(capture=1), dict(audience="public"),
               dict(companion_curation=True), dict(companion=True, companion_details=True)]:
    fails("config", chat, **option)
fails("binding", chat, workspace_id="elsewhere")
fails("binding", chat, agent_id="nightingale")
fails("binding", chat, thread_id="missing-echo")
fails("binding", chat, thread_id="wrong-echo")
guest = chat(thread_id="guest")
shared = guest.before_turn(user("first"), withhold_history=False,
                           recent_context=[dict(role="user", content="Do not transmit this.")])
assert not shared.packet.agent_context and shared.packet.conversation_scope == "thread"
assert not shared.signal.aborted and not shared.signal.wait(0)
guest.set_audience("private")
assert shared.signal.aborted and shared.signal.wait(0)
fails("transport", lambda: shared.packet)
view = guest.before_turn(user("second"))
assert "garden shed" in view.packet.agent_context and "blue case" not in view.packet.agent_context
assert view.after_turn() is None
guest.close()
fails("transport", guest.set_audience, "private")
fails("transport", guest.before_turn, user("later"))
fails("transport", lambda: view.packet)

owner = chat(verified_owner=True, audience="private", capture=True, companion=True, companion_curation=True)
for msg in [dict(user("bad"), role="assistant"), dict(user("bad"), tool_calls=[]),
            dict(user("bad"), generated_notification=True), user(""), user("bad", " ")]:
    fails("input", owner.before_turn, msg)
fails("input", owner.before_turn, user("bad"), thread_id="elsewhere")
fails("input", owner.before_turn, user("bad"), withhold_history=0)
source = dict(user("saved"), occurred_at="2026-01-05T09:20:10.000Z")
active = owner.before_turn(source)
source["content"] = "A substituted summary."
assert "blue case" in active.packet.agent_context
assert settings["token"] not in repr(owner) + repr(active)
assert "blue case" not in repr(active) + repr(active.packet)
owner.set_audience("private")
reply = dict(role="assistant", message_id="delivered", content="It's in the blue case.")
fails("input", active.after_turn, user("bad"))
fails("input", active.after_turn, dict(reply, message_id="saved"))
fails("input", active.after_turn, dict(reply, tool_calls=[]))
assert active.after_turn(reply) == {"saved": "accepted", "delivered": "accepted"}
assert active.after_turn(reply) == {"saved": "unchanged", "delivered": "unchanged"}
private = owner.before_turn(user("without", "I finished my pottery class."), withhold_history=True)
assert private.packet.history_withheld and not private.packet.capture_paused
assert private.after_turn() == {"without": "accepted"}

# An invalid change retires all pending replies and leaves the room shared.
fails("config", owner.set_audience, "maybe")
fails("transport", active.after_turn, reply)
for index in range(5):
    protected = owner.before_turn(user("public"), withhold_history=False, disable_cues=bool(index % 2),
                                  recent_context=[dict(role="assistant", content="Do not transmit this.")])
    assert "blue case" not in protected.packet.agent_context
    assert protected.after_turn(reply) is None
owner.set_audience("private")
fails("transport", protected.after_turn)
fails("transport", lambda: active.packet)

# Pausing recording also cancels earlier turns, and survives audience changes.
prior = owner.before_turn(user("prior"))
assert "blue case" in prior.packet.agent_context
notice = owner.before_turn(user("erase", "Please forget about me."))
assert notice.packet.action_notice and notice.after_turn(reply) is None
assert owner.capture_paused
assert prior.signal.aborted and not notice.signal.aborted
fails("transport", lambda: prior.packet)
fails("transport", prior.after_turn)
for config in (dict(disable_cues=True), dict(token_budget=0), dict(token_budget=1)):
    paused = owner.before_turn(user("pause", "Please do not remember this."), **config)
    assert paused.signal is notice.signal
    assert paused.packet.capture_paused and paused.packet.history_withheld
    assert paused.after_turn(reply) is None
owner.set_audience("shared")
owner.set_audience("private")
assert notice.signal.aborted
later = owner.before_turn(user("later"), withhold_history=False,
                          recent_context=[dict(role="user", content="Do not transmit this.")])
assert later.packet.history_withheld and "blue case" not in later.packet.agent_context
assert later.after_turn(reply) is None

local = chat(verified_owner=True, audience="private", capture=True)
first = local.before_turn(user("local"))
assert not local.capture_paused and "blue case" in first.packet.agent_context
local.pause_capture()
local.pause_capture()
assert local.capture_paused and first.signal.aborted
fails("transport", first.after_turn, reply)
second = local.before_turn(user("local2"), withhold_history=False,
                           recent_context=[dict(role="user", content="Do not transmit this.")])
assert second.packet.history_withheld and not second.packet.agent_context
assert second.after_turn(reply) is None
local.close()
fails("transport", local.pause_capture)

# Pause the real client between TCP setup and sending the request, or
# after receiving the response headers. No sleeps or fake Atlas packets.
with ThreadPoolExecutor(max_workers=1) as pool:
    caller = current_thread()
    for change in ("share", "close", "pause"):
        for operation in ("read", "capture"):
            for phase in ("connect", "getresponse"):
                session = chat(verified_owner=True, audience="private", capture=True, thread_id="race")
                current = session.before_turn(user("race-" + change, "How have we been doing?"))
                reached, release = Event(), Event()
                original = getattr(HTTPConnection, phase)
                def pause(conn):
                    result = original(conn)
                    if current_thread() is not caller:
                        reached.set()
                        assert release.wait(4)
                    return result
                with patch.object(HTTPConnection, phase, pause):
                    pending = pool.submit(session.before_turn, user("pending")) if operation == "read" else pool.submit(current.after_turn)
                    try:
                        assert reached.wait(4)
                        if change == "close":
                            session.close()
                        elif change == "pause":
                            veto = session.before_turn(user("stop", "Turn off memory."), token_budget=0)
                            assert veto.packet.capture_paused and not veto.signal.aborted
                            assert veto.after_turn(reply) is None
                        else:
                            session.set_audience("shared")
                            session.set_audience("private")
                        assert current.signal.aborted
                    finally:
                        release.set()
                    fails("transport", pending.result, 4)
                fails("transport", current.after_turn)
                fails("transport", lambda: current.packet)
                session.close()
owner.close()
`;

test.skipIf(!python)("Python isolates guest and private turns across audience, consent and pending requests", async () => {
  const f = companionFixture(), app = new App(f.store);
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory = f.memory;
  let shared = 0, racedReads = 0, racedWrites = 0, leaked = false;
  const server = Bun.serve({
    hostname:"127.0.0.1", port:0,
    async fetch(request) {
      const {params:{name, arguments:args}} = await request.clone().json() as any;
      if (name==="recall" && args.withhold_history===true) shared++;
      if (args.recent_context?.length) leaked=true;
      if (args.thread_id==="race") {
        if (args.query==="Where is the brass compass?") racedReads++;
        if (name==="remember") racedWrites++;
      }
      const response = await app.fetch(request);
      if (args.thread_id==="missing-echo" || args.thread_id==="wrong-echo") {
        const body = await response.json() as any;
        if (args.thread_id==="missing-echo") delete body.result._meta;
        else body.result._meta["atlas/host-v1"].curation = true;
        return Response.json(body);
      }
      return response;
    },
  });
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = f.actor.workspace_id+"/wren";
    const fact={kind:"assertion" as const,subject:"Brass compass",predicate:"kept_in"};
    f.seed("home",at(1),"The brass compass is in the blue case.",{...fact, object:"blue case"});
    f.seed("shed",at(2),"The brass compass is in the garden shed.",{...fact, object:"garden shed"},
      {author_id:"guest",thread_id:"guest"});
    const child = Bun.spawn([python!, "-I", "-B", "-c", host, join(import.meta.dir,"../plugins/atlas-companion")], {
      stdin:"pipe", stdout:"pipe", stderr:"pipe", timeout:18000,
    });
    child.stdin.write(JSON.stringify({url:server.url.origin,agent_id:"wren",thread_id:"home",
      workspace_id:f.actor.workspace_id,token:f.owner.token}));
    await child.stdin.end();
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(out.includes(f.owner.token) || err.includes(f.owner.token)).toBe(false);
    expect(out).toBe("");
    expect(err).toBe("");
    expect(exit).toBe(0);
    expect([shared, leaked]).toEqual([12, false]);
    // Only the requests paused *after* dispatch can reach the server.
    expect([racedReads, racedWrites]).toEqual([3, 3]);
    const first = f.store.one("SELECT author_id,companion_curation,occurred_at FROM memory_events WHERE client_id='mcp' AND thread_id='home' ORDER BY rowid LIMIT 1");
    expect(first).toMatchObject({ author_id:"alex", companion_curation:1, occurred_at:"2026-01-05T09:20:10.000Z" });
    expect(f.store.all("SELECT role,content FROM memory_events WHERE client_id='mcp' AND thread_id='home' ORDER BY rowid"))
      .toEqual([{role:"user",content:"Where is the brass compass?"},
        {role:"assistant",content:"It's in the blue case."},{role:"user",content:"I finished my pottery class."}]);
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    await server.stop(true);
    f.store.close();
  }
}, 20_000);
