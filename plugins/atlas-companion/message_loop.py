"""Non-streaming host example. Compose from a fresh prompt on each message."""
from dataclasses import dataclass
from datetime import datetime
import re
from threading import Event, RLock
from time import time

from atlas_companion import (AtlasError, INSTRUCTIONS, delivered_assistant_message, open_atlas_conversation,
                             original_user_message, privacy_notice)


# Hold only an opaque receipt, original IDs, times and audience signal.
@dataclass(frozen=True, repr=False)
class _Exchange:
    receipt: str
    ids: tuple
    times: tuple
    at: float
    signal: object


_challenge = re.compile(
    r"^(?:and |but )?(?:what (?:(?:new |specific |kind of )?(?:evidence|information|change) )?"
    r"(?:would|could|might) (?:(?:it take (?:for you )?to |you need to see to |(?:convince|persuade) you to |make you )?"
    r"(?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|(?:reconsider|rethink)(?: (?:it|this|that|them))?)"
    r"|(?:convince|persuade) you otherwise|sway you)"
    r"|(?:would|could|does|will) (?:that|this|it|anything) "
    r"(?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|make you (?:reconsider|rethink)(?: (?:it|this|that|them))?))\?$")
_comparison = re.compile(r"^(?:(?:why|when|how) )?(?:did you change|have you changed) your (?:mind|opinion|view|position|stance)\?$")


def _line(text, agent=""):
    if len(text) > 600 or re.search(r"[^ -~’]", text):
        return ""
    value = re.sub(" +", " ", text.lower().replace("’", "'").strip())
    name = agent.lower()
    if name and value.startswith(name + ", "):
        return value[len(name)+2:]
    if name and value.endswith(", " + name + "?"):
        return value[:-len(name)-3] + "?"
    return value


def _fresh(prior, current=None):
    now = time()
    earliest = now - 300
    if not earliest <= prior.at <= now or current and current["message_id"] in prior.ids:
        return False
    for stamp in (*prior.times, current and current.get("occurred_at")):
        if stamp is None:
            continue
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z", stamp):
            return False
        try:
            # Older Python versions require millisecond precision.
            value = stamp[:-1].ljust(23, "0") if "." in stamp else stamp[:-1]
            stamp = datetime.fromisoformat(value + "+00:00").timestamp()
        except (ValueError, OverflowError, OSError):
            return False
        if not earliest <= stamp <= now:
            return False
        earliest = stamp
    return True


def _reference(prior, current, agent):
    if not prior or len(current["content"]) > 360 or not _fresh(prior, current):
        return
    ask = _line(current["content"], agent)
    if _challenge.fullmatch(ask) or _comparison.fullmatch(ask):
        return prior.receipt


class MessageLoop:
    def __init__(self, host, **options):
        self._host = host
        self._cues = options.get("companion", False)
        self._can_curate = all(options.get(key) is True for key in
                            ("verified_owner", "capture", "companion_curation", "companion"))
        # Keep the pair out of query embeddings.
        self._followups = self._can_curate and options.get("companion_details") is True and not options.get("embedding_wait_ms")
        self._agent = options.get("agent_id")
        self._previous = None
        self._lock = RLock()
        self._active = None
        self._closed = False
        try:
            self._chat = open_atlas_conversation(**options)
        except AtlasError as error:
            if str(error) == "config":
                raise
            self._chat = None

    def _cancel(self):
        self._previous = None
        if self._active is not None:
            self._active.set()

    def set_audience(self, room):
        with self._lock:
            self._cancel()
            if self._chat:
                self._chat.set_audience(room)

    def pause_capture(self):
        with self._lock:
            self._cancel()
            if self._chat and not self._closed:
                self._chat.pause_capture()
            self._host.block_recording()

    def close(self):
        with self._lock:
            self._closed = True
            self._cancel()
            if self._chat:
                self._chat.close()

    def on_message(self, user, withhold_history=False):
        # The host event covers an interrupted lookup and a reply composed
        # without Atlas, even if the room switches straight back to private.
        with self._lock:
            if self._closed or self._active is not None:
                raise RuntimeError("Use one open loop and serialize messages")
            self._active = cancelled = Event()
            # Consume the prior turn before validation, notices or lookup.
            prior, self._previous = self._previous, None
            started = time()
        try:
            # Apply the same input checks even when setup failed. In
            # particular, never compose a reply to a generated notice.
            source = original_user_message(user)
            if type(withhold_history) is not bool:
                raise AtlasError("input")
            return self._answer(source, withhold_history, cancelled, prior, started)
        finally:
            with self._lock:
                self._active = None

    def _answer(self, user, withhold_history, cancelled, prior, started):
        host = self._host
        privacy = privacy_notice(user["content"])
        if privacy:
            with self._lock:
                if not cancelled.is_set():
                    host.memory_status("withheld")
                if not cancelled.is_set():
                    host.show_notice(privacy)
            return
        turn = packet = None
        exchange = {}
        if self._chat:
            try:
                if self._followups and not withhold_history:
                    exchange["previous"] = _reference(prior, user, self._agent)
                    signal = prior.signal if exchange["previous"] else None
                    turn = self._chat._before_turn(user, {}, signal, exchange)
                else:
                    turn = self._chat.before_turn(user, withhold_history=withhold_history)
                packet = turn.packet
                if exchange.get("previous") and not packet.history_withheld and not _fresh(prior, user):
                    packet = None
            except AtlasError as error:
                if str(error) == "input":
                    raise
            if self._chat.capture_paused:
                host.block_recording()

        with self._lock:
            if cancelled.is_set():
                return
            host.memory_status("unavailable" if not packet else "withheld" if packet.history_withheld else "available")
            if cancelled.is_set():
                return
            if packet and (packet.safety_notice or packet.action_notice):
                # Display immediately and prominently, outside dialogue and recording.
                host.show_notice(packet.safety_notice or packet.action_notice)
                return

        trusted = [INSTRUCTIONS, packet.turn_instructions] if self._cues and packet else []
        draft = host.compose(user["content"], trusted=list(filter(bool, trusted)),
                             untrusted=packet.agent_context if packet else "", cancelled=cancelled)
        with self._lock:
            if cancelled.is_set():
                return
            # Synchronous final display returns exactly the assistant message
            # delivered, or None.
            if packet and exchange.get("previous") and not packet.history_withheld and not _fresh(prior, user):
                return
            delivered = host.display(draft)
            if not delivered or not packet or cancelled.is_set():
                return
            if packet.history_withheld:
                approve = getattr(host, "approve_relationship_report", None)
                if (not self._can_curate or withhold_history or packet.history_withheld_for != "relationship_report"
                        or packet.capture_paused or not callable(approve)):
                    return
                delivered_assistant_message(delivered, user["message_id"])
                if approve(user["message_id"], user["content"]) is not True or cancelled.is_set():
                    return
            eligible = self._followups and not packet.history_withheld and packet.conversation_scope == "agent"
            if eligible:
                delivered = delivered_assistant_message(delivered, user["message_id"])
        try:
            receipt, complete = turn._after_turn(None if packet.history_withheld else delivered)
            if eligible and complete and exchange.get("received"):
                reference = _Exchange(exchange["received"], (user["message_id"], delivered["message_id"]),
                                      (user.get("occurred_at"), delivered.get("occurred_at")), started, turn.signal)
                with self._lock:
                    if not cancelled.is_set() and _fresh(reference):
                        self._previous = reference
            return receipt
        except AtlasError as error:
            if str(error) == "input":
                raise
            host.memory_status("capture_uncertain")  # Already displayed. Never retry here.
