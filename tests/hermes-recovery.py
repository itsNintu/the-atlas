"""Run the operator's trusted Hermes storage and v1 writer only on a new synthetic profile.
Requires -I -B. Takes paths to installed code, never an existing database or profile.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
from urllib.parse import unquote, urlsplit


def main():
    if len(sys.argv) != 4 or not sys.flags.isolated or not sys.dont_write_bytecode or not __debug__:
        raise SystemExit("Use isolated Python -I -B with the Hermes source, dependency directory and trusted v1 journal.py.")
    source, packages, writer = sys.argv[1:]
    if not all(Path(p).is_absolute() for p in [source,writer]+([packages] if packages else [])):
        raise SystemExit("Use absolute paths to installed code.")
    if Path(writer).name != "journal.py" or not Path(writer).is_file():
        raise SystemExit("Supply the trusted v1 journal.py code file.")
    with tempfile.TemporaryDirectory(prefix="atlas-recovery-") as tmp:
        root = Path(tmp).resolve()
        home = root / ".hermes"
        home.mkdir(mode=0o700)
        os.umask(0o077)
        os.environ.clear()
        os.environ.update(HOME=str(root), HERMES_HOME=str(home), PATH="/usr/bin:/bin",
                          TMPDIR=str(root), XDG_CONFIG_HOME=str(root/".config"),
                          XDG_CACHE_HOME=str(root/".cache"), HERMES_NO_TELEMETRY="1",
                          HERMES_RUNTIME_DIR=str(root/"tools"), HF_HUB_OFFLINE="1")
        os.chdir(root)

        def isolate(event, args):
            if event in ("socket.connect", "socket.getaddrinfo"):
                raise OSError("No network access in the recovery test")
            if event == "sqlite3.connect":
                raw = os.fsdecode(args[0])
                if raw in (":memory:", ""):
                    return
                path = Path(unquote(urlsplit(raw).path) if raw.startswith("file:") else raw)
                if not path.resolve().is_relative_to(root):
                    raise OSError("Recovery fixture cannot open external databases")

        sys.addaudithook(isolate)
        sys.path.insert(0, source)
        if packages:
            sys.path.insert(1, packages)
        from hermes_agent.compat import install
        install()
        from persistence_assembly import open_persistence, profile_scope
        from persistence.conversation.sessions import NewSession
        from persistence.conversation.messages import NewMessage
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"plugins"))
        from hermes.review import review_copy

        spec = importlib.util.spec_from_file_location("synthetic_v1", writer)
        journal = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(journal)
        assert journal.VERSION == 1
        store = open_persistence(profile_scope(home=home))
        native = home / "state.db"
        try:
            for session in ("demo", "archived", "cron"):
                store.sessions.create(NewSession(session,"cron" if session=="cron" else "discord",
                                                 user_id="100", chat_id="1", chat_type="dm"))
            assert native.is_file() and native.resolve().parent == home
            journal.install(native)

            def put(name, role, content, session="demo", **fields):
                store.messages.append(session, NewMessage(role=role,content=content,message_uid=name,**fields))

            put("literal","user",'["do not decode"]')
            put("broken","assistant","will be edited")
            put("dict","user",'{"build":"failed"}')
            put("structured","assistant",[{"type":"thinking","thinking":"hidden"},
                {"type":"text","text":"I can explain the failure."}],reasoning="synthetic-hidden-reasoning")
            put("tool-only","assistant","",tool_calls=({"id":"tool1","type":"function",
                "function":{"name":"read","arguments":"{}"}},))
            put("tool-result","tool","ignored text",tool_call_id="tool1")
            put("reserved","user",'\x00json:{"type":"tool_use"}')
            put("other","user","This session was archived.",session="archived")
            put("timer","user","[IMPORTANT: You are running as a scheduled cron job. test]",session="cron")
            put("control","assistant","[SILENT]",session="cron")
            put("report","assistant","A public report.",session="cron")
            put("end","user","A synthetic preference.")
        finally:
            store.close()
        snapshot = root / "review-copy.sqlite"
        connection = sqlite3.connect(native)
        try:
            connection.execute("UPDATE messages SET content=? WHERE message_uid='broken'", ("\x00json:{",))
            connection.execute("UPDATE messages SET content='A correction.' WHERE message_uid='end'")
            connection.execute("UPDATE sessions SET archived=1,auto_archived=0 WHERE id='archived'")
            connection.commit()
            assert connection.execute("SELECT COUNT(*) FROM atlas_capture_v1 WHERE exported=0").fetchone()[0] == 15
            assert not connection.execute(
                "SELECT 1 FROM atlas_capture_v1 WHERE instr(snapshot,'synthetic-hidden-reasoning')").fetchone()
            copy = sqlite3.connect(snapshot)
            try:
                connection.backup(copy)
            finally:
                copy.close()
        finally:
            connection.close()

        def digest():
            return hashlib.sha256(snapshot.read_bytes()).digest()
        before = digest()
        report = review_copy(snapshot)
        assert digest() == before and report == review_copy(snapshot)
        assert report["pending"] == 15
        assert report["quarantined"] == 1 and report["quarantine_sample"] == [13]
        assert report["session_controls"] == report["session_excluded_heads"] == 1
        for key in ("empty", "noncommunication", "scheduled_prompt", "control"):
            assert report[key+"_snapshots"] == 1, key
        assert report["eligible_snapshots"] == 9
        assert report["matching_current_heads"] == report["candidate_heads"] == 6
        assert report["checked_current_rows"] and report["privacy_review_required"]
        assert report["delivery_attempts"] == 0
        print(json.dumps(dict(writer=journal.VERSION,repeat_unchanged=True,**report),sort_keys=True))
        os.chdir(root.parent)


if __name__ == "__main__":
    main()
