"""Consume only newly delivered, authorized lifecycle events. Never scan a transcript."""
import hashlib
import json
import math
import os
import random
import stat
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

from .native import Malformed, excluded_origin, exposed, paired_tools, project


def millis(value=None):
    if value is None:
        return int(time.time()*1000)
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    if not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
        raise Malformed("bad_time")
    return int(value if value > 1_000_000_000_000 else value*1000)


def platform_id(platform):
    return str(getattr(platform, "value", platform) or "").lower()


def principal(cfg, platform, sender, chat):
    def valid(value):
        return isinstance(value, str) and 0 < len(value) <= 512 and value.strip() == value
    if (platform not in ("discord", "telegram") or not valid(sender) or not valid(chat)
            or not isinstance(cfg, dict) or not all(isinstance(cfg.get(k, []), list) for k in ("owners", "peers"))):
        return
    binding = {"platform":platform, "sender_id":sender, "chat_id":chat}
    # A single legacy sender and chat can be paired unambiguously. Multiple
    # senders require explicit tuples, never a cross-product of two lists.
    owner = binding in cfg.get("owners", []) or (
        cfg.get("owner_platform") == platform and cfg.get("owner_native_ids") == [sender]
        and cfg.get("owner_chats") == [chat])
    peer = binding in cfg.get("peers", [])
    if owner != peer:
        return "owner" if owner else "peer"


def fingerprint(platform, sender, chat, thread, message, text):
    fields = [platform, sender, chat, thread or "", message, text]
    return hashlib.sha256(json.dumps(fields, ensure_ascii=False).encode("utf-8")).digest()


def next_drain(status, now):
    """Sleep until a queued attempt or local expiry. An empty store has no timer."""
    waits = []
    if status.get("next_expiry_at"):
        waits.append(max(5, status["next_expiry_at"]/1000 - now))
    if not status.get("blocked") and (status.get("pending_erasures") or status.get("outbox", {}).get("pending")):
        due = status.get("next_at") or 0
        waits.append(max(0.5 if status.get("delivered") else 5, due/1000 - now))
    return min(waits) if waits else None


def config(path):
    desc = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(desc, "r", encoding="utf-8") as file:
        st = os.fstat(desc)
        if (not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_mode & 0o077 or st.st_uid != os.getuid()
                or st.st_size > 65536):
            raise ValueError("unsafe_config")
        value = json.load(file)
        if not isinstance(value, dict):
            raise ValueError("invalid_config")
        return value


class Adapter:
    def __init__(self, home):
        self.home = Path(home)
        self.base = self.home / "atlas" / "connector"
        self.wake = threading.Event()
        self.closed = threading.Event()
        self.worker = None
        self.pending = {}
        self.live = {}
        self.dispatches = {}
        self.lock = threading.Lock()

    def start(self):
        self.worker = threading.Thread(target=self._drain, name="atlas-delivery", daemon=True)
        self.worker.start()
        self.wake.set()

    def close(self):
        self.closed.set()
        with self.lock:
            self.pending.clear()
            self.live.clear()
            self.dispatches.clear()
        self.wake.set()
        if self.worker:
            self.worker.join(timeout=1.7)

    def call(self, action, timeout=0.9, **body):
        payload = json.dumps(dict(protocol="atlas-connect-v1", action=action, **body),
                             ensure_ascii=False, allow_nan=False).encode("utf-8")
        if len(payload) > 4_000_000:
            raise Malformed("oversize")
        result = subprocess.run([str(self.base / "bun"), "--no-env-file", str(self.base / "current/bridge.js"), str(self.base)],
                                input=payload, cwd=self.base, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                env={"PATH":"/usr/bin:/bin", "HOME":str(self.home)}, timeout=timeout, check=False)
        if result.returncode or len(result.stdout) > 131072:
            raise RuntimeError("connector_unavailable")
        return json.loads(result.stdout)

    def _drain(self):
        # Wake on new communication. No one-second rescan or catch-up on old history.
        wait = None
        failures = 0
        while not self.closed.is_set():
            if failures and wait is not None:
                # A broken bridge also triggers wake on hook exceptions.
                # Only plugin shutdown interrupts this bounded backoff.
                self.closed.wait(timeout=wait)
            else:
                self.wake.wait(timeout=wait)
            self.wake.clear()
            if self.closed.is_set():
                break
            try:
                status = self.call("flush", timeout=1.6, recovered=failures>0)
                wait = next_drain(status, time.time())
                failures = 0
            except Exception:
                failures = min(7, failures+1)
                wait = min(900, 10*2**failures) * random.uniform(.8, 1)
                # A configured store can still owe delivery or retention,
                # even after a long local outage. If it never existed,
                # wait for the next real callback after initial attempts.
                if failures == 7:
                    try:
                        (self.base / "state" / "connect-v1.sqlite").stat()
                    except FileNotFoundError:
                        wait = None
                    except OSError:
                        pass

    def guard(self, method):
        def hook(**kw):
            if self.closed.is_set():
                return
            try:
                return method(**kw)
            except (ValueError, TypeError, OverflowError, RecursionError):
                try:
                    self.skip(kw, "malformed")
                except Exception:
                    pass
            except Exception:
                # Hook failure must neither block the host nor log its arguments.
                self.wake.set()
        return hook

    def skip(self, kw, reason):
        self.call("skip", reason=reason, session=kw.get("session_id"), turn=kw.get("turn_id"))

    def dispatch(self, event, **kw):
        # Before authorization: no writes, reads of history, log lines or
        # message bodies retained. is_bot is deliberately absent from the
        # later source.to_dict() snapshot, so verify it on the native object.
        try:
            if not excluded_origin(kw, "user"):
                self._observe(event)
        except Exception:
            return

    def _observe(self, event):
        source = event.source
        platform = platform_id(source.platform)
        if (platform not in ("telegram", "discord") or source.chat_type != "dm"
                or getattr(source, "thread_id", None) not in (None, "")
                or source.shared_session or event.internal or event.inherit_channel_pin
                or not event.allow_gateway_control or not event.message_id
                or source.delivered_via_upstream_relay or source.profile_route_rejected
                or source.detached_route or not isinstance(event.text, str)
                or not event.text.strip() or len(event.text) > 2_000_000
                or excluded_origin(event, "user") or excluded_origin(source, "user")):
            return
        cfg = config(self.home / "atlas/config.json")
        kind = principal(cfg, platform, source.user_id, source.chat_id)
        if not kind or (kind == "owner" and source.is_bot is not False):
            return
        key = fingerprint(platform, source.user_id, source.chat_id, "",
                          str(event.message_id), event.text)
        with self.lock:
            now = time.monotonic()
            self.dispatches = {k:v for k,v in self.dispatches.items() if v[0] > now}
            if len(self.dispatches) < 128:
                self.dispatches[key] = (now+120, kind)

    def admitted(self, platform, source, message_id, text, **kw):
        # After gateway auth and dispatch. Persist a short-lived, single-use
        # hash so an admitted message can survive a separate execution process.
        if (not isinstance(source, dict) or source.get("chat_type") != "dm" or source.get("shared_session")
                or source.get("thread_id") not in (None, "")
                or not isinstance(text, str) or not text.strip() or not message_id):
            return
        sender, chat, thread = source.get("user_id"), source.get("chat_id"), source.get("thread_id") or ""
        message = str(message_id)
        key = fingerprint(platform, sender, chat, thread, message, text)
        with self.lock:
            staged = self.dispatches.pop(key, None)
        if (not staged or staged[0] < time.monotonic()
                or excluded_origin(source, "user") or excluded_origin(kw, "user")):
            return
        self.call("admit", platform=platform, sender=sender, chat=chat, thread=thread,
                  message=message, kind=staged[1], text=text)

    def binding(self, session, sender, platform, cfg):
        # Hermes' owned read-only handle. Only the active session's routing fields
        # are inspected. No message table or local auth state is used for identity.
        from persistence_assembly import open_persistence_reader
        with open_persistence_reader(self.home, patience_s=0.12) as reader:
            s = reader.sessions.get(session)
            if (not s or s.source != platform or not sender or s.user_id != sender or not s.chat_id
                    or s.chat_type not in ("dm", "direct", "private") or s.parent_session_id
                    or getattr(s, "thread_id", None) not in (None, "")):
                return
            kind = principal(cfg, platform, sender, s.chat_id)
            if not kind:
                return
            return dict(kind=kind, chat=s.chat_id, thread="",
                        project=s.git_repo_root or s.cwd or ("hermes:"+platform))

    def before(self, **kw):
        session, turn = kw.get("session_id"), kw.get("turn_id")
        with self.lock:
            self.pending.pop((session,turn),None)
            self.live.pop((session,turn),None)
        platform = platform_id(kw.get("platform"))
        sender = kw.get("sender_id")
        if not session or not turn or kw.get("parent_session_id"):
            return self.skip(kw, "unattested")
        cfg = config(self.home / "atlas/config.json")
        if platform == "cron" and cfg.get("capture_reports") is True:
            self.call("begin", session=session, turn=turn, kind="report", platform=platform, project="hermes:cron")
            return
        history = kw.get("conversation_history")
        msg = history[-1] if isinstance(history, list) and history else None
        if not isinstance(msg, dict) or msg.get("role") != "user":
            return self.skip(kw, "unattested")
        reason = excluded_origin(kw, "user")
        if reason:
            return self.skip(kw, reason)
        state, text = project({**msg, "native_source":platform, "content":kw.get("user_message")}, stored=False)
        if state != "eligible":
            return self.skip(kw, state)
        message = str(msg.get("platform_message_id") or "")
        if platform == "cli":
            routing = dict(kind="ticket",project=cfg.get("project") or "hermes:cli")
        elif (platform in ("discord", "telegram") and isinstance(sender, str) and sender
              and 0 < len(message) <= 256 and not message.startswith(("bot:", "[", "{"))):
            routing = self.binding(session, sender, platform, cfg)
        else:
            routing = None
        if not routing:
            return self.skip(kw, "sender_mismatch")
        # Preserve the clean platform message separately from Hermes' native
        # timestamp and routing decorations. Never use a role label to turn
        # an unrelated, substituted prompt into a recall query.
        wire = exposed(msg.get("content"))
        if wire != text:
            from gateway.message_timestamps import strip_leading_message_timestamps
            clean, _ = strip_leading_message_timestamps(wire)
            if platform == "discord":
                from gateway.run_inbound import strip_discord_triggering_note
                clean = strip_discord_triggering_note(SimpleNamespace(message_id=message), clean)
            if platform == "cli" or clean != text:
                return self.skip(kw, "mismatched_turn")
        # Hermes persists pre_llm_call context as api_content (or as a
        # multimodal text part). Stage only an authorized current input in RAM
        # until veto checks finish. Never return evidence on that channel.
        with self.lock:
            now = time.monotonic()
            self.pending = {k:v for k,v in self.pending.items() if v[0] > now}
            if len(self.pending) >= 32 or len(text) > 2_000_000:
                raise Malformed("stage_full")
            self.pending[(session,turn)] = (now+90, dict(session=session, turn=turn, text=text,
                sender=sender, platform=platform, message=message, at=millis(msg.get("timestamp")), **routing),wire)

    def request(self, request, session_id="", turn_id="", **kw):
        identity = (session_id, turn_id)
        with self.lock:
            pending = self.pending.pop(identity, None)
            live = self.live.get(identity)
        if not (pending or live) or (pending or live)[0] < time.monotonic():
            return
        platform = platform_id(kw.get("platform"))
        key = "messages" if isinstance(request.get("messages"), list) else "input"
        messages = request.get(key)
        if not isinstance(messages, list) or not messages:
            return
        # The middleware receives a defensive copy from Hermes. Never mutate
        # api_content, the session transcript, or a historical message.
        index = len(messages)-1
        if live:
            _, original_key, index, original_platform, digest, context, receipt = live
            if (platform != original_platform or key != original_key
                    or not paired_tools(messages[index+1:], key)):
                return
        last = messages[index]
        if (not isinstance(last, dict) or last.get("role") != "user" or excluded_origin(last, "user")
                or excluded_origin(request, "user") or excluded_origin(kw, "user")):
            return
        content = last.get("content")
        if not isinstance(content, (list, str)) or (isinstance(content, list) and any(
            not isinstance(v,dict) or v.get("type") not in ("text","input_text") for v in content
        )):
            return
        current = exposed(content)
        if live:
            if hashlib.sha256(current.encode("utf-8")).digest() != digest:
                return
        else:
            wire = pending[2]
            sidecar = current.removeprefix(wire)
            prefetched = (current.startswith(wire) and sidecar.startswith("\n\n<memory-context>\n")
                          and sidecar.endswith("</memory-context>") and sidecar.count("</memory-context>") == 1)
            if platform != pending[1]["platform"] or (current != wire and not prefetched):
                self.skip(dict(session_id=session_id,turn_id=turn_id), "mismatched_turn")
                return
            result = self.call("begin", timeout=2.3, **pending[1])
            self.wake.set()
            context = result.get("context")
            if not context:
                return
            receipt = result["recall_id"]
            digest = hashlib.sha256(current.encode("utf-8")).digest()
        if isinstance(content, str):
            augmented = context+"\n\n"+content
        else:
            kind = "input_text" if key == "input" else "text"
            augmented = [{"type":kind, "text":context}, *content]
        rewritten = [*messages[:index], {**last,"content":augmented}, *messages[index+1:]]
        placed = self.call("continuation" if live else "placed", timeout=1.1, session=session_id,
                           turn=turn_id, platform=platform, recall_id=receipt)
        if not placed.get("ok"):
            return
        with self.lock:
            if self.closed.is_set() or (live and self.live.get(identity) is not live):
                return
            if not live:
                now = time.monotonic()
                self.live = {k:v for k,v in self.live.items() if v[0] > now}
                if len(self.live) >= 32:
                    self.live.pop(next(iter(self.live)))
                self.live[identity] = (now+3600,key,index,platform,digest,context,receipt)
        return {"request":{**request,key:rewritten},"source":"atlas-memory","reason":"current user evidence"}

    def verify_request(self, session_id="", turn_id="", request_messages=None, platform="", **kw):
        # Observe only the placement and the original input fingerprint at the
        # post-middleware boundary. No prompt, history or tool content is sent.
        with self.lock:
            live = self.live.get((session_id,turn_id))
        if not live or live[0] <= time.monotonic() or not isinstance(request_messages, list):
            return
        _, _, index, expected, digest, context, receipt = live
        if platform_id(platform) != expected or index >= len(request_messages):
            return
        msg = request_messages[index]
        if not isinstance(msg,dict) or msg.get("role") != "user":
            return
        text = exposed(msg.get("content"))
        if not text.startswith(context+"\n\n") or hashlib.sha256(text[len(context)+2:].encode()).digest()!=digest:
            return
        self.call("injected", session=session_id, turn=turn_id, platform=expected, recall_id=receipt)

    def _reply(self, kw, text, identity):
        if not kw.get("session_id") or not kw.get("turn_id"):
            return
        # The hook supplies a default role only when the host omitted
        # one. It cannot turn tool output into an assistant reply.
        if kw.get("role") not in (None, "", "assistant"):
            return self.skip(kw, "noncommunication")
        platform = platform_id(kw.get("platform") or kw.get("surface"))
        state, visible = project(dict(kw, role="assistant",content=text,native_source=platform),
                                 stored=False)
        if state != "eligible":
            return self.skip(kw, state)
        self.call("reply", session=kw["session_id"], turn=kw["turn_id"], text=visible,
                  id=identity, at=millis(), platform=platform)
        self.wake.set()

    def after(self, **kw):
        self._reply(kw, kw.get("assistant_response"), "final")

    def interim(self, **kw):
        if isinstance(kw.get("iteration"), int):
            self._reply(kw, kw.get("text"), "interim:"+str(kw["iteration"]))

    def finish(self, **kw):
        with self.lock:
            self.pending.pop((kw.get("session_id"),kw.get("turn_id")),None)
            self.live.pop((kw.get("session_id"),kw.get("turn_id")),None)
        if kw.get("session_id") and kw.get("turn_id"):
            self.call("finish", session=kw["session_id"], turn=kw["turn_id"])
        self.wake.set()

    def change(self, platform, event_type, payload, **kw):
        platform = platform_id(platform)
        if (event_type not in ("message_edited", "message_deleted") or platform not in ("telegram", "discord")
                or not isinstance(payload, dict) or not payload.get("chat_id") or not payload.get("message_id")):
            return
        # Never forward machine payloads. A known edit without admissible
        # speech follows the bridge's existing missing-content review path.
        text = None
        if event_type == "message_edited" and not excluded_origin(payload, "user") and not excluded_origin(kw, "user"):
            text = payload.get("text")
        self.call("change", platform=platform, change=event_type, chat=str(payload["chat_id"]),
                  message=str(payload["message_id"]), thread=payload.get("thread_id"),
                  author=payload.get("author_id"), edited_at=payload.get("edited_at"), text=text)
        self.wake.set()

    def erase(self, session_id="", deleted_ids=None, reason="", **kw):
        if reason == "archive":
            return
        for session in deleted_ids or [session_id]:
            if session:
                self.call("erase", session=session)
        self.wake.set()
