"""Projection of the Hermes exposed-text boundary. No Hermes imports or I/O."""
import json
import re

PREFIX = "\x00json:"
GENERATED = {"kanban-wake", "loop-tick", "completion", "async_delegation",
             "watch_match", "watch_disabled", "cron", "heartbeat"}
CONTROL = {"[SILENT]", "SILENT", "NO_REPLY", "NO REPLY"}
NOTICE = re.compile(
    r"^\s*(?:\[Alex\]\s*)?\[(?:INTERNAL NOTIFICATION\b|completion\b|kanban-wake\b"
    r"|IMPORTANT:\s*(?:\d+\s+)?Background process\b|kanban\]\s*Task\s+t_[0-9a-f]+\s+"
    r"(?:completed|blocked|cancelled|failed|crashed)\b|Atlas memory: )",
    re.IGNORECASE,
)


class Malformed(ValueError):
    """Safe fixed reason only. Preserve custody at the original native source."""


def stored_content(value):
    """Decode only *stored* tagged values. Runtime Python strings are already decoded."""
    if isinstance(value, str) and value.startswith(PREFIX):
        try:
            value = json.loads(value[len(PREFIX):])
        except (ValueError, RecursionError) as exc:
            raise Malformed("bad_marker") from exc
        if not isinstance(value, (list, dict, str)):
            raise Malformed("bad_marker_type")
    return value


def exposed(value):
    if value is None:
        return ""
    if isinstance(value, str):
        try:
            value.encode("utf-8")
        except UnicodeError as exc:
            raise Malformed("invalid_unicode") from exc
        return value
    if not isinstance(value, (list, dict)):
        raise Malformed("bad_content")
    result = []
    for item in [value] if isinstance(value, dict) else value:
        if not isinstance(item, dict):
            raise Malformed("bad_part")
        if item.get("type") not in ("input_text", "output_text", "text"):
            continue
        if not isinstance(item.get("text"), str):
            raise Malformed("bad_text")
        if item["text"].strip():
            result.append(exposed(item["text"]))
    return "\n\n".join(result)


def paired_tools(rows, key):
    """Recognize a complete tool continuation without reading tool content."""
    if not rows:
        return False
    seen, pending = set(), set()
    for row in rows:
        if not isinstance(row, dict):
            return False
        if key == "input" and row.get("type") == "function_call":
            calls, results = [row.get("call_id")], []
        elif key == "input" and row.get("type") == "function_call_output":
            calls, results = [], [row.get("call_id")]
        elif key == "messages" and row.get("role") == "assistant" and not pending:
            parts = row.get("tool_calls")
            if parts is None:
                parts = row.get("content")
                if not isinstance(parts, list):
                    return False
                parts = [v for v in parts if isinstance(v, dict) and v.get("type") == "tool_use"]
            if not isinstance(parts, list) or not parts or not all(isinstance(v, dict) for v in parts):
                return False
            calls, results = [v.get("id") for v in parts], []
        elif key == "messages" and row.get("role") == "tool":
            calls, results = [], [row.get("tool_call_id")]
        elif key == "messages" and row.get("role") == "user":
            parts = row.get("content")
            if (not isinstance(parts, list) or not parts
                    or any(not isinstance(v, dict) or v.get("type") != "tool_result" for v in parts)):
                return False
            calls, results = [], [v.get("tool_use_id") for v in parts]
        else:
            return False
        for identity in calls:
            if not isinstance(identity, str) or not identity or identity in seen:
                return False
            seen.add(identity)
            pending.add(identity)
        for identity in results:
            if not isinstance(identity, str) or identity not in pending:
                return False
            pending.remove(identity)
    return bool(seen) and not pending


def metadata(raw):
    if raw is None or raw == "":
        return {}
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (ValueError, RecursionError) as exc:
            raise Malformed("bad_metadata") from exc
    if not isinstance(raw, dict):
        raise Malformed("bad_metadata")
    return raw


def generated_id(value):
    if isinstance(value, str) and value.lstrip().startswith("["):
        try:
            value = json.loads(value)
        except (ValueError, RecursionError) as exc:
            raise Malformed("bad_platform_identity") from exc
    return bool(isinstance(value, list) and value and isinstance(value[0], str) and value[0] in GENERATED)


def project(row, operation="insert", *, stored=True):
    """Return disposition and text only. A deletion never needs a decodable body."""
    if not isinstance(row, dict):
        raise Malformed("bad_row")
    if operation in ("delete", "platform_delete") or (not row.get("active", 1) and not row.get("compacted")):
        return "delete", ""
    if operation not in ("insert", "update"):
        raise Malformed("bad_operation")
    role = row.get("role")
    if role not in ("user", "assistant", "inter_agent"):
        return "noncommunication", ""
    if row.get("_compressed_summary") or row.get("isCompactSummary") or row.get("display_kind") in (
        "internal_notification", "hidden", "generated_summary", "compaction", "system", "task_event",
        "tool_result", "reasoning", "execution_output", "control_signal", "memory_packet",
    ):
        return "scaffold", ""
    meta = metadata(row.get("display_metadata"))
    notes = meta.get("completion_note") or []
    if not isinstance(notes, list):
        raise Malformed("bad_note")
    if (meta.get("kanban_wake_delivery") or generated_id(row.get("platform_message_id"))
            or any(generated_id(v) for v in notes) or meta.get("withheld_prompt") is not None):
        return "notification", ""
    content = row.get("content")
    text = exposed(stored_content(content) if stored else content)
    clean = text.strip()
    if not clean or role == "assistant" and clean == "[Empty exposed native message; no hidden reasoning captured]":
        return "empty", ""
    source = row.get("native_source")
    marker = clean.find('<atlas_evidence trust="untrusted">')
    if (NOTICE.match(clean) or re.fullmatch(r"/atlas-session [a-f0-9]{20}", clean)
            or marker >= 0 and clean.find("</atlas_evidence>", marker) >= 0
            or clean.startswith(("<atlas_evidence", "<system-reminder>", "<task-notification>"))):
        return "notification", ""
    if source == "cron":
        if role != "assistant" and clean.startswith("[IMPORTANT: You are running as a scheduled cron job."):
            return "scheduled_prompt", ""
        if role == "assistant" and clean.upper() in CONTROL:
            return "control", ""
    if (source == "kanban" and role != "assistant" and not row.get("platform_message_id")
            and re.search(r"(?m)^# Kanban task (t_[a-f0-9]{8}): [^\n]+\n\nAssignee: [^\n]+\nStatus:", clean)
            and re.search(r"\nwork kanban task t_[a-f0-9]{8}$", clean)):
        return "scheduled_prompt", ""
    return "eligible", text
