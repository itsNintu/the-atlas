"""Exercise installed Hermes discovery, persistence, lifecycle and user-context placement.
Only the parent test creates the disposable profile, session and fixtures.
"""
import asyncio
import json
import os
import sys
import time
from urllib.parse import urlsplit
from pathlib import Path
from types import SimpleNamespace

profile = Path(os.environ["HERMES_HOME"]).resolve()
assert profile.parent == Path.home().resolve() and (profile / ".atlas-synthetic-test").is_file()
assert profile.parent.parent.name == "devices" and profile.parent.parent.parent.name.startswith("connect-lab-")

def isolate(event, args):
    if event == "socket.connect" and isinstance(args[1], tuple) and args[1][0] not in ("127.0.0.1", "::1"):
        raise OSError("Only loopback traffic is allowed in the fixture")
    if event == "socket.getaddrinfo" and args[0] not in ("localhost", "127.0.0.1", "::1", None):
        raise OSError("Only local addresses are available in the fixture")

sys.addaudithook(isolate)
source = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(source))
if len(sys.argv) > 2:
    sys.path.insert(1, str(Path(sys.argv[2]).resolve()))

from hermes_agent.compat import install
install()
from agent.turn_context import _collect_pre_llm_call_context, compose_user_api_content
from hermes_cli.plugins import discover_plugins, get_plugin_manager
from hermes_cli.lifecycle import invoke_hook
from hermes_cli.middleware import apply_llm_request_middleware
from gateway.session import SessionSource
from gateway.config import GatewayConfig, Platform
from gateway.platforms.event import MessageEvent
from gateway.run import GatewayRunner
from gateway.run_inbound import discord_triggering_note
from gateway.message_timestamps import render_user_content_with_timestamp
from persistence_assembly import open_persistence, profile_scope
from persistence.conversation.sessions import NewSession
from persistence.conversation.messages import NewMessage

data = json.load(sys.stdin)
store = open_persistence(profile_scope())
manager = get_plugin_manager()
report = []
# Use the installed allowlist and platform dispatch code without starting a
# transport, live gateway, agent fleet or account. All IDs are fictional.
gateway = GatewayRunner.__new__(GatewayRunner)
gateway.config = GatewayConfig()
gateway.adapters = {}


async def ingress(event, platform, sender, message, text, chat):
    # Real installed ingress hook dispatch before and after authorization.
    source = SessionSource(Platform(platform), chat, user_id=sender, chat_type=event.get("type","dm"),
                           thread_id=event.get("thread_id"),
                           is_bot=event.get("bot",False), shared_session=event.get("shared",False))
    packet = MessageEvent(text=text, source=source, message_id=message, internal=event.get("internal",False))
    result = await gateway._hm_pre_gateway_dispatch_hook(packet, source)
    assert result is packet
    if not gateway._is_user_authorized_for_source(source) or event.get("denied"):
        return
    packet.text = event.get("rewrite",text)
    handled, reply = await gateway._hm_post_admission_consume(packet, source, "local-test")
    assert not handled and reply is None


def change_privacy(session):
    import subprocess
    command = profile / "atlas" / "connector"
    for hidden in (True, False):
        subprocess.run([str(command / "bun"),str(command / "current" / "connect.js"),
                        "pause" if hidden else "resume",str(profile.parent / "client.json"),
                        str(command / "state"), "session",session],
                       env={"HOME":str(profile.parent)}, check=True,stdout=subprocess.PIPE)


def conversation(event, session, sender, message, platform, chat):
    from run_agent import AIAgent
    origin = event["origin"]
    parsed = urlsplit(origin)
    assert parsed.hostname == "127.0.0.1" and parsed.scheme == "http" and parsed.port
    agent = AIAgent(base_url=origin+"/v1",api_key="synthetic-local-only",provider="custom",
                    model="synthetic-loopback",api_mode="chat_completions",enabled_toolsets=["file"],
                    platform=platform,user_id=sender,chat_id=chat,chat_type="dm",
                    session_id=session,persistence=store,skip_memory=True,skip_background_review=True,
                    skip_context_files=True,quiet_mode=True,save_trajectories=False,
                    max_iterations=3,run_budget_seconds=15,cwd=str(profile.parent))
    try:
        result = agent.run_conversation(event["text"],system_message="Local synthetic test.",
                                        persist_user_platform_id=message,task_id="local-fixture")
        assert result.get("final_response") == "Synthetic loopback answer.", "local host turn failed"
        assert "atlas_evidence" not in str(result.get("messages",[]))
        return {"accepted":True}
    finally:
        agent.close()

try:
    discover_plugins()
    plugin = manager._plugins.get("atlas-memory")
    if not plugin or not plugin.enabled or plugin.error:
        raise RuntimeError("Synthetic profile did not load atlas-memory: " + str(plugin.error if plugin else "missing")[:180])
    for event in data:
        op = event.get("op", "turn")
        session, sender = event.get("session", "alpha"), event.get("sender","100")
        message, turn = event.get("id","m1"), event.get("turn","t1")
        platform, chat = event.get("platform","discord"),event.get("chat","1")
        if op == "erase":
            invoke_hook("on_session_delete", session_id=session, reason="delete")
            continue
        if op in ("message_edited","message_deleted"):
            source=SessionSource(Platform(platform),chat,user_id=sender,chat_type="dm")
            assert gateway._is_user_authorized_for_source(source) == (sender in ("100","200"))
            # The installed normalized edit payload does not include author.
            # The gateway checks source.user_id before publishing that payload.
            payload={"chat_id":chat,"message_id":message,"thread_id":None}
            if op == "message_deleted":
                payload.update(author_id=sender)
            else:
                payload.update(text=event.get("text"),edited_at=event.get("edited_at"))
            asyncio.run(gateway._handle_gateway_platform_event(
                {"platform":platform,"event_type":op,"payload":payload},source))
            continue
        text=event["text"]
        if not store.sessions.get(session):
            store.sessions.create(NewSession(session, platform, user_id=sender, chat_id=chat, chat_type=event.get("type","dm")))
        ts=event.get("at",time.time())
        displayed=event.get("display")
        if platform in ("telegram","discord") and not event.get("no_ingress"):
            asyncio.run(ingress(event,platform,sender,message,event.get("posted",text),chat))
        if op == "conversation":
            report.append(conversation(event, session, sender, message, platform, chat))
            continue
        store.messages.append(session, NewMessage(role="user",content=text,timestamp=ts,
                              display_kind=displayed, platform_message_id=message))
        wire = text
        if event.get("routing"):
            wire = render_user_content_with_timestamp(discord_triggering_note(message)+"\n\n"+text, ts)
        item={"role":"user","content":wire,"timestamp":ts,"display_kind":displayed,"platform_message_id":message}
        agent=SimpleNamespace(session_id=session,model="synthetic-local-only",platform=platform,
                              _user_id=sender,_parent_session_id=event.get("parent",""))
        context=_collect_pre_llm_call_context(agent,effective_task_id="task",turn_id=turn,original_user_message=event.get("original",text),
                                              messages=[item],conversation_history=[])
        assert not context and compose_user_api_content(text,"",context) is None
        key=event.get("key","messages")
        if event.get("pause"):
            change_privacy(session)
        sent=event.get("sent",wire)
        request={key:[{"role":"user","content":sent}]}
        outgoing=apply_llm_request_middleware(request,session_id=session,turn_id=turn,platform=platform)
        assert outgoing.original_payload==request and request[key][0]["content"]==sent
        assert not apply_llm_request_middleware(request,session_id=session,turn_id=turn,platform=platform).changed
        assert not apply_llm_request_middleware(request,session_id=session,turn_id=turn+"x",platform=platform).changed
        report.append({"injected":bool(outgoing.changed and "atlas_evidence" in str(outgoing.payload)),
                       "has_fact":event.get("needle","NEVER") in str(outgoing.payload),
                       "context":outgoing.changed,"original_unchanged":item["content"]==wire})
        if event.get("tools"):
            suffix = ([{"role":"assistant","tool_calls":[{"type":"function","id":"first","function":{"name":"example"}}]},
                       {"role":"tool","tool_call_id":"first","content":"excluded-tool"}] if key == "messages" else
                      [{"type":"function_call","call_id":"first","name":"example","arguments":"{}"},
                       {"type":"function_call_output","call_id":"first","output":"excluded-tool"}])
            def follow(extra, start=request[key], target=platform):
                copy = {key:[*start,*extra]}
                packet = apply_llm_request_middleware(copy,session_id=session,turn_id=turn,platform=target)
                assert packet.original_payload == copy and "atlas_evidence" not in str(copy)
                return packet.changed and event["needle"] in str(packet.payload)

            assert not follow(suffix[:1])
            assert not follow([*suffix,{"role":"user","content":"other"}])
            assert not follow([suffix[0],{**suffix[1],"tool_call_id":"other","call_id":"other"}])
            assert not follow(suffix,[{"role":"user","content":"other"}])
            assert not follow(suffix,target="different")
            assert follow(suffix), "authorized evidence missing from post-tool request"
            if event.get("pause_after"):
                change_privacy(session)
                assert not follow(suffix)
        if "interim" in event:
            invoke_hook("on_interim_message", session_id=session,turn_id=turn,surface=platform,
                        iteration=0, text=event["interim"])
        if "reply" in event:
            reply=event["reply"]
            store.messages.append(session,NewMessage(role="assistant",content=reply,reasoning="secret-test-reasoning"))
            invoke_hook("post_llm_call",session_id=session,turn_id=turn,platform=platform,
                        assistant_response=reply,conversation_history=[item,{"role":"assistant","content":reply}])
        invoke_hook("on_session_end",session_id=session,turn_id=turn,platform=platform,
                    completed="reply" in event,interrupted="reply" not in event,failed=False)
        if event.get("tools"):
            assert not follow(suffix)
    print(json.dumps({"loaded":plugin.manifest.version,"turns":report}))
finally:
    manager.unload()
    store.close()
