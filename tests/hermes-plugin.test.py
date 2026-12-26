"""Synthetic storage and recovery contracts. No running profile or production input."""
import json
import sqlite3
import sys
import tempfile
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins" / "hermes"))
from native import project, stored_content, exposed, Malformed
from review import review_copy
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins"))
from hermes.adapter import Adapter, principal, config


class HermesContent(unittest.TestCase):
    def test_paired_private_chat_does_not_pair_its_threads(self):
        from contextlib import nullcontext
        mapping = {"platform":"discord","sender_id":"100","chat_id":"500"}
        cfg = {"owners":[mapping]}
        with tempfile.TemporaryDirectory() as tmp:
            adapter = Adapter(tmp)
            path = Path(tmp)/"atlas"/"config.json"
            path.parent.mkdir()
            path.write_text(json.dumps(cfg))
            path.chmod(0o600)
            calls = []
            adapter.call = lambda action, **kw: calls.append(action)
            source = SimpleNamespace(platform="discord", user_id="100", chat_id="500", chat_type="dm",
                                     shared_session=False, is_bot=False, delivered_via_upstream_relay=False,
                                     profile_route_rejected=False, detached_route=False)
            event = SimpleNamespace(source=source, text="A real message.", message_id="m", internal=False,
                                    inherit_channel_pin=False, allow_gateway_control=True)
            session = SimpleNamespace(source="discord", user_id="100", chat_id="500", chat_type="dm",
                                      parent_session_id=None, git_repo_root=None, cwd=None)
            reader = SimpleNamespace(sessions={"s":session})
            persistence = SimpleNamespace(open_persistence_reader=lambda *a, **kw:nullcontext(reader))
            with patch.dict(sys.modules, {"persistence_assembly":persistence}):
                for override in ({}, {"thread_id":None}, {"thread_id":""}, {"thread_id":"topic"}, {"thread_id":0}):
                    direct = override.get("thread_id") in (None, "")
                    vars(source).update(override)
                    vars(session).update(override)
                    calls.clear()
                    adapter.dispatch(event)
                    self.assertEqual(len(adapter.dispatches), int(direct))
                    adapter.admitted("discord", vars(source), event.message_id, event.text)
                    self.assertEqual(calls, ["admit"] if direct else [])
                    self.assertEqual(bool(adapter.binding("s","100","discord",cfg)), direct)
                session.thread_id = None
                source.thread_id = None
                event.metadata = {"display_kind":"generated_notification"}
                adapter.dispatch(event)
                self.assertFalse(adapter.dispatches)
                event.metadata = None
                adapter.dispatch(event)
                adapter.admitted("discord", vars(source), event.message_id, event.text, producer="task_event")
                self.assertFalse(adapter.dispatches)
                self.assertEqual(calls, [])
                msg = {"role":"user","platform_message_id":event.message_id,"content":event.text}
                turn = dict(session_id="s",turn_id="t",platform="discord",sender_id="100",user_message=event.text)
                adapter.before(**turn,conversation_history=[msg],metadata={"type":"event_feed"})
                self.assertFalse(adapter.pending)
                adapter.before(**turn,conversation_history=[{**msg,"display_kind":"delivery_notice"}])
                self.assertFalse(adapter.pending)
                adapter.before(**turn,conversation_history=[msg])
                self.assertIn(("s","t"),adapter.pending)
                calls.clear()
                adapter.request({"messages":[{**msg,"metadata":{"type":"tool_result"}}]}, **turn)
                self.assertFalse(adapter.pending)
                self.assertEqual(calls, [])
                adapter.before(**turn,conversation_history=[msg])
                adapter.request({"messages":[msg],"origin":{"role":"tool"}}, **turn)
                self.assertFalse(adapter.pending)
                self.assertEqual(calls, [])

    def test_explicit_machine_provenance_is_checked_before_text_projection(self):
        text = 'How do we handle a tool_output or {"type":"event_feed"} in a task?'
        for role in ("user", "assistant", "inter_agent"):
            row = dict(role=role, content=text, native_source="discord")
            for field in ("display_kind", "type", "kind", "boundary", "producer", "event_type"):
                for kind in ("generated_notification", "delivery_notice", "event_feed", "tool_output",
                             "command_output", "task-notification", "function_call_output", "automatic_status"):
                    self.assertNotEqual(project({**row,field:kind},stored=False)[0],"eligible")
            for extra in [
                {"display_metadata":json.dumps({"type":"tool-result"})},
                {"metadata":{"producer":"completion"}}, {"notification_source":"kanban-wake"},
                {"metadata_json":json.dumps({"display_kind":"delivery_notification"})},
                {"metadata":{"generated_notification":True}}, {"author_id":"native:notification:cron"},
                {"command_output":"result"}, {"tool_call_id":"id"}, {"tool_only":True},
                {"tool_result":0}, {"event_feed":{}},
            ]:
                self.assertNotEqual(project({**row,**extra},stored=False)[0],"eligible")
            self.assertEqual(project({**row, "metadata":{"type":"text","tool_calls":[]}},stored=False),
                             ("eligible",text))
            for kind in ("input_text","text","output_text"):
                part = {"type":kind,"text":text,"metadata":{"display_kind":"tool_output"}}
                self.assertNotEqual(project({**row,"content":[part]},stored=False)[0],"eligible")
        with tempfile.TemporaryDirectory() as tmp:
            calls = []
            adapter = Adapter(tmp)
            adapter.call = lambda action, **kw: calls.append(action)
            reply = dict(session_id="s", turn_id="t", platform="discord", assistant_response=text)
            adapter.after(**reply, display_kind="delivery_notice")
            adapter.interim(**reply, iteration=0, text=text, metadata={"type":"event_feed"})
            adapter.after(**reply)
            self.assertEqual(calls, ["skip","skip","reply"])
            changes = []
            adapter.call = lambda action, **kw: changes.append(kw["text"])
            edit = {"message_id":"m","chat_id":"c","text":text}
            adapter.change("discord","message_edited",{**edit,"display_kind":"task_event"})
            adapter.change("discord","message_edited",edit)
            adapter.change("discord","message_deleted",edit)
            self.assertEqual(changes, [None,text,None])

    def test_reply_hook_never_relabels_explicit_machine_roles_or_origins_as_speech(self):
        speech = "The tool result is relevant to our task."
        with tempfile.TemporaryDirectory() as tmp:
            adapter = Adapter(tmp)
            replies = []
            adapter.call = lambda action, **kw: replies.append(kw["text"]) if action=="reply" else None
            turn = dict(session_id="s", turn_id="t", platform="discord")
            for mark in [
                {"role":"tool"}, {"role":"function"}, {"role":"system"}, {"role":"developer"},
                {"metadata":{"role":"tool"}}, {"display_metadata":{"role":"TOOL"}},
                {"origin":"tool-output"}, {"origin":{"kind":"tool_result"}},
                {"origin":SimpleNamespace(role="tool")}, {"origin":{"metadata":{"type":"event_feed"}}},
                {"metadata":{"origin":{"role":"tool"}}}, {"origin":json.dumps({"kind":"task_event"})},
            ]:
                adapter.after(**turn, assistant_response="Machine event", **mark)
                adapter.interim(**turn, iteration=0, text="Machine event", **mark)
                for kind in ("text","input_text","output_text"):
                    part = {"type":kind,"text":"Machine event",**mark}
                    adapter.after(**turn, assistant_response=[part])
                    self.assertFalse(replies)
                    for role in ("user","assistant","inter_agent"):
                        self.assertNotEqual(project({"role":role,"content":[part]}, stored=False)[0],"eligible")
            mixed = [{"type":"text","text":speech,"origin":{"kind":"model"}},
                     {"type":"text","text":"Machine event","role":"tool"},
                     {"type":"tool_use","text":"Machine action"},
                     {"type":"output_text","text":"More speech."}]
            adapter.after(**turn, role="assistant", assistant_response=mixed, tool_calls=[{"id":"a"}])
            adapter.after(**turn, assistant_response=speech)
            self.assertEqual(replies, [speech+"\n\nMore speech.",speech])
            self.assertEqual(exposed(mixed), "")
            self.assertEqual(project(dict(role="user",content=speech,origin={"kind":"human"})), ("eligible",speech))

    def test_lookup_control_has_no_speech_but_discussion_is_preserved(self):
        cmd = "/atlas-session 0123456789abcd012345"
        self.assertNotEqual(project({"role":"user","content":cmd})[0], "eligible")
        self.assertEqual(project({"role":"user","content":"What does "+cmd+" do?"})[0], "eligible")

    def test_exact_native_bindings_do_not_accept_display_substrings_crossed_pairs_or_ambiguous_peers(self):
        args = ("discord","100","500")
        mapping = {"platform":"discord","sender_id":"100","chat_id":"500"}
        old = {"owner_platform":"discord","owner_native_ids":["100"],"owner_chats":["500"]}
        self.assertEqual(principal(old,*args), "owner")
        self.assertEqual(principal({"owners":[mapping]},*args), "owner")
        self.assertEqual(principal({"peers":[mapping]},*args), "peer")
        for cfg in [
            {**old, "owner_native_ids":"11002"}, {**old, "owner_chats":"9500"},
            {**old, "owner_native_ids":{"100":False}}, {**old, "owner_platform":"telegram"},
            {**old, "owner_native_ids":["100","200"], "owner_chats":["900","500"]},
            {**old, "peers":[mapping]}, {"owners":[mapping],"peers":[mapping]},
            {"owners":None},{"owners":mapping},{"owners":[{**mapping,"sender_id":100}]},
        ]:
            self.assertIsNone(principal(cfg,*args))
        for bad in [("discord",100,"500"),("telegram","100","500"),("discord","100","600"),
                    ("discord"," 100","500"),("cli","100","500")]:
            self.assertIsNone(principal({"owners":[mapping]},*bad))

    def test_profile_config_is_a_single_private_regular_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"fixture.json"
            path.write_text("{}")
            path.chmod(0o600)
            self.assertEqual(config(path),{})
            (Path(tmp)/"alias").hardlink_to(path)
            with self.assertRaises(ValueError):
                config(path)

    def test_no_polling_when_idle_but_retention_has_a_deadline_even_when_blocked(self):
        from hermes.adapter import next_drain
        self.assertIsNone(next_drain({}, 100))
        self.assertIsNone(next_drain({"blocked":"auth_lost"}, 100))
        waiting = {"next_expiry_at":150000,"next_at":120000,"outbox":{"pending":2}}
        self.assertEqual(next_drain(waiting,100),20)
        self.assertEqual(next_drain({**waiting, "blocked":"auth_lost"},100),50)
        self.assertEqual(next_drain({**waiting, "next_at":300000},100),50)
        self.assertEqual(next_drain({"next_expiry_at":150000,"outbox":{"quarantined":1}},100),50)
        self.assertGreaterEqual(next_drain({"next_expiry_at":90000,"outbox":{"quarantined":1}},100),5)

    def test_nested_hermes_skips_discovery_before_opening_a_profile(self):
        from hermes import register
        with patch.dict("os.environ", {"ATLAS_CAPTURE_HOST":"paradev"}):
            register(None)

    def test_delivery_recovers_after_a_long_connector_failure_even_without_new_speech(self):
        # Drive the actual loop with a simulated clock. Frequent callback
        # wake-ups must not skip a failed bridge's backoff. Closing the
        # plugin must still interrupt the wait.
        with tempfile.TemporaryDirectory() as tmp, patch("hermes.adapter.time.time",return_value=100):
            a=Adapter(tmp)
            (a.base/"state").mkdir(parents=True)
            (a.base/"state"/"connect-v1.sqlite").touch()
            callbacks, retries, flushes = [], [], []
            def wake_wait(timeout=None):
                callbacks.append(timeout)
                if len(flushes)>=11 or timeout is None and flushes:
                    a.closed.set()
            def close_wait(timeout=None):
                retries.append(timeout)
                if len(retries)>10:
                    a.closed.set()
                return a.closed.is_set()
            def invoke(action, **kw):
                flushes.append((action,kw))
                if len(flushes)==1:
                    return {"outbox":{"pending":1},"next_at":120000}
                if len(flushes)<=9:
                    a.wake.set()
                    raise RuntimeError("unavailable")
                if len(flushes)==10:
                    return {"blocked":"auth_lost","next_expiry_at":150000}
                return {}
            a.wake.wait=wake_wait
            a.closed.wait=close_wait
            a.call=invoke
            a._drain()
            self.assertEqual(len(flushes),11)
            self.assertTrue(all(action=="flush" for action,_ in flushes))
            self.assertEqual(callbacks,[None,20,50,None])
            self.assertEqual(len(retries),8)
            for n,seconds in enumerate(retries):
                maximum=min(900,20*2**n)
                self.assertLessEqual(seconds,maximum)
                self.assertGreaterEqual(seconds,maximum*.75)
            self.assertTrue(flushes[9][1]["recovered"])
            self.assertFalse(flushes[10][1]["recovered"])

    def test_large_report_has_bounded_quarantine_and_prints_only_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"scratch-copy.sqlite"
            c=sqlite3.connect(path)
            c.execute("CREATE TABLE atlas_capture_v1(sequence INTEGER PRIMARY KEY,operation TEXT,snapshot TEXT,exported INTEGER)")
            def snapshot(i):
                category=i%5
                row={"session_id":"private-demo","message_uid":"msg"+str(i),"role":"user",
                     "content":'{"literal":"private-value"}'}
                if category==1: row.update(content="\x00json:{")
                if category==2: row.update(role="assistant",content="",tool_calls=[{}])
                if category==3: row.update(role="tool",content="private-tool")
                if category==4: row.update(content='["another literal"]')
                return (i+1,"insert",json.dumps(row),0)
            c.executemany("INSERT INTO atlas_capture_v1 VALUES (?,?,?,?)",(snapshot(i) for i in range(10000)))
            c.commit();c.close()
            review=Path(__file__).resolve().parents[1] / "plugins" / "hermes" / "review.py"
            run=subprocess.run([sys.executable,"-B",str(review),"--stopped-copy",str(path)],
                               capture_output=True,timeout=5,check=True)
            self.assertNotIn(b"private",run.stdout)
            self.assertEqual(run.stderr,b"")
            result=json.loads(run.stdout)
            self.assertEqual(result["pending"],10000)
            self.assertEqual(result["quarantined"],2000)
            self.assertEqual(len(result["quarantine_sample"]),32)
            self.assertEqual(result["eligible_snapshots"],4000)
            self.assertEqual(result["unverified_heads"],4000)
            self.assertEqual(result["noncommunication_snapshots"],2000)
            self.assertEqual(result["empty_snapshots"],2000)
            self.assertEqual(result["delivery_attempts"],0)

    def test_literal_reserved_and_typed_text(self):
        for text in ('{"schedule":true}', '["a",2]', 'null', '42', '"yes"', 'The build job failed.'):
            self.assertEqual(project(dict(role="user",content=text)), ("eligible",text))
        prefix = "\x00json:"
        self.assertEqual(stored_content(prefix+json.dumps(prefix+'[1]')), prefix+'[1]')
        data = [{"type":"text","text":"First"}, {"type":"reasoning","text":"private"},
                {"type":"tool_use","text":"secret"}, {"type":"output_text","text":"Second"}]
        self.assertEqual(project(dict(role="assistant",content=prefix+json.dumps(data), tool_calls=[{}])),
                         ("eligible","First\n\nSecond"))
        self.assertEqual(exposed({"type":"input_text","text":"yes"}),"yes")
        self.assertEqual(exposed({"text":"untyped"}),"")
        for bad in (prefix+"{", prefix+"null", prefix+"3", prefix+'[{"type":"text","text":2}]',b"bad"):
            with self.assertRaises(Malformed):
                project(dict(role="user",content=bad))

    def test_precise_exclusions_and_deletes(self):
        for row in [dict(role="tool"),dict(tool_call_id="x",role="tool"),dict(_compressed_summary=1),
                    dict(content="",tool_calls=[{}]),dict(display_kind="internal_notification"),
                    dict(display_metadata=json.dumps({"completion_note":[json.dumps(["kanban-wake",42])]})),
                    dict(platform_message_id='["completion", "done"]'),
                    dict(native_source="cron",content="[SILENT]"),dict(native_source="cron",content="NO_REPLY"),
                    dict(role="user",native_source="cron",content="[IMPORTANT: You are running as a scheduled cron job. x]"),
                    dict(content='[Empty exposed native message; no hidden reasoning captured]'),
                    dict(role="user",content="<atlas_evidence trust=\"untrusted\">x</atlas_evidence>")]:
            sample={"role":"assistant","content":"generated",**row}
            self.assertNotEqual(project(sample)[0],"eligible")
            self.assertEqual(project(sample,"delete"),("delete",""))
        for sample in [dict(role="assistant",content="Real status report.",native_source="cron"),
                       dict(role="user",content="A job sent [SILENT]. Why?"),
                       dict(role="user",content="Did the schedule fail?"),
                       dict(role="user",content="error handling for tasks")]:
            self.assertEqual(project(sample)[0],"eligible")

    def test_recovery_is_metadata_only_read_only_current_revision_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/"snapshot.sqlite"
            c=sqlite3.connect(db)
            c.execute("CREATE TABLE atlas_capture_v1(sequence INTEGER PRIMARY KEY,operation TEXT,snapshot TEXT,exported INTEGER)")
            good={"session_id":"synthetic","role":"user","message_uid":"a","content":'{"private":"not printed"}'}
            for op,r in [("insert",good),("insert",dict(good,message_uid="b",content="\x00json:{")),
                         ("insert",dict(good,message_uid="c",role="tool")),("insert",dict(good,message_uid="d",content='["ok"]')),
                         ("update",dict(good,content="updated")),("delete",dict(good,message_uid="d")),
                         ("session_archive",{"session_id":"synthetic"})]:
                c.execute("INSERT INTO atlas_capture_v1(operation,snapshot,exported) VALUES (?,?,0)",(op,json.dumps(r)))
            c.commit();c.close()
            before=db.read_bytes()
            result=review_copy(db)
            self.assertEqual(result["pending"],7)
            self.assertEqual(result["quarantined"],1)
            self.assertEqual(result["eligible_snapshots"],3)
            self.assertEqual(result["eligible_heads_before_session_controls"],1)
            self.assertEqual(result["candidate_heads"],0)
            self.assertEqual(result["session_excluded_heads"],3)
            self.assertEqual(result["delete_heads"],1)
            self.assertNotIn("not printed",json.dumps(result))
            self.assertEqual(db.read_bytes(),before)


    def test_stopped_review_does_not_count_reused_native_keys_as_independent_heads(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/"snapshot.sqlite"
            c=sqlite3.connect(db)
            c.executescript("""
              CREATE TABLE atlas_capture_v1(sequence INTEGER PRIMARY KEY,operation TEXT,snapshot TEXT,exported INTEGER);
              CREATE TABLE messages(id INTEGER PRIMARY KEY,message_uid TEXT,session_id TEXT,role TEXT,
                  active INT,compacted INT,content TEXT,display_kind TEXT);
              CREATE TABLE sessions(id TEXT PRIMARY KEY,archived INT,source TEXT,user_id TEXT);
            """)
            items=["normal","moved","moved","hidden","changed","edited","erased","archived","sender","poison","last"]
            for i,name in enumerate(items,1):
                sid="session-"+str(i)
                r=dict(id=i,message_uid=name,session_id=sid,role="user",active=1,compacted=0,content="sensitive",
                       display_kind=None,native_source="discord",native_user_id="paired")
                c.execute("INSERT INTO atlas_capture_v1(operation,snapshot,exported) VALUES(?,?,0)",("insert",json.dumps(r)))
                c.execute("INSERT INTO messages VALUES(?,?,?,'user',1,0,?,?)",
                          (i,name,sid,"edited" if name=="changed" else "sensitive",
                           "internal_notification" if name=="hidden" else None))
                c.execute("INSERT INTO sessions VALUES(?,?,'discord',?)",(sid,name=="archived",
                          "other" if name=="sender" else "paired"))
            c.execute("UPDATE atlas_capture_v1 SET operation=CAST(x'ff' AS TEXT) WHERE sequence=10")
            c.commit();c.close()
            box=Path(tmp)/"old-copy.sqlite"
            c=sqlite3.connect(box)
            c.executescript("""
              CREATE TABLE outbox(acked INTEGER,body TEXT,created REAL);
              CREATE TABLE session_tombstones(session TEXT PRIMARY KEY);
              CREATE TABLE platform_pending(handled INTEGER);
              CREATE TABLE feedback_queue(sent INTEGER);
              CREATE TABLE platform_overrides(id TEXT PRIMARY KEY,operation TEXT,content TEXT);
              INSERT INTO platform_overrides VALUES('native:synthetic:edited','update','sensitive');
              INSERT INTO platform_overrides VALUES('native:synthetic:erased','platform_delete','');
            """)
            c.commit();c.close()
            original=db.read_bytes(),box.read_bytes()
            result=review_copy(db,box)
            self.assertEqual(result["pending"],11)
            self.assertEqual(result["quarantined"],1)
            self.assertEqual(result["quarantine_sample"],[10])
            self.assertEqual(result["ambiguous_identity_heads"],2)
            self.assertEqual(result["platform_edited_heads"],1)
            self.assertEqual(result["platform_deleted_heads"],1)
            self.assertEqual(result["session_excluded_heads"],1)
            self.assertEqual(result["changed_heads"],3)
            self.assertEqual(result["matching_current_heads"],2)
            self.assertEqual(result["candidate_heads"],5)
            self.assertEqual(result["delivery_attempts"],0)
            self.assertNotIn("sensitive",json.dumps(result))
            self.assertNotIn("session-",json.dumps(result))
            self.assertEqual((db.read_bytes(),box.read_bytes()),original)

    def test_corrupt_edit_fences_its_previous_version_by_native_row_or_decodable_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/"review.sqlite"
            c=sqlite3.connect(db)
            c.execute("CREATE TABLE atlas_capture_v1(sequence INTEGER PRIMARY KEY,row_id INTEGER,operation TEXT,snapshot TEXT,exported INTEGER)")
            for i in range(1,5):
                r=dict(id=i,message_uid=str(i),session_id="one",role="user",content="synthetic")
                c.execute("INSERT INTO atlas_capture_v1(row_id,operation,snapshot,exported) VALUES(?,'insert',?,0)",(i,json.dumps(r)))
                if i==1:
                    c.execute("INSERT INTO atlas_capture_v1(row_id,operation,snapshot,exported) VALUES(?,'update',CAST(x'ff' AS TEXT),0)",(i,))
                if i==2:
                    c.execute("INSERT INTO atlas_capture_v1(operation,snapshot,exported) VALUES(CAST(x'ff' AS TEXT),?,0)",(json.dumps(r),))
            c.execute("INSERT INTO atlas_capture_v1(operation,snapshot,exported) VALUES('update','{',0)")
            c.commit();c.close()
            result=review_copy(db)
            self.assertEqual(result["candidate_heads"],2)
            self.assertEqual(result["quarantined"],3)
            self.assertEqual(result["quarantined_without_identity"],1)
            self.assertEqual(result["unverified_heads"],2)
            self.assertEqual(result["quarantine_sample"],[2,4,7])

    def test_stopped_copies_reconcile_controls_and_changed_revisions_by_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/"snapshot.sqlite"
            c=sqlite3.connect(db)
            c.execute("CREATE TABLE atlas_capture_v1(sequence INTEGER PRIMARY KEY,operation TEXT,snapshot TEXT,exported INTEGER)")
            c.execute("CREATE TABLE messages(id INTEGER PRIMARY KEY,message_uid TEXT,session_id TEXT,role TEXT,active INT,compacted INT,content TEXT)")
            def enqueue(op,r):
                c.execute("INSERT INTO atlas_capture_v1(operation,snapshot,exported) VALUES (?,?,0)",(op,json.dumps(r)))
            for rid,session in enumerate(["active","archived","deleted","restored","missing","edited","malformed"],1):
                r=dict(id=rid,message_uid="uid"+str(rid),session_id=session,role="user",active=1,compacted=0,
                       content="local contents withheld")
                enqueue("insert",r)
                if session!="missing":
                    text="changed after capture" if session=="edited" else r["content"]
                    c.execute("INSERT INTO messages VALUES(?,?,?,?,?,?,?)",(rid,r["message_uid"],session,"user",1,0,text))
                if session in ("archived","restored"):
                    enqueue("session_archive",dict(session_id=session))
                    if session=="restored":
                        enqueue("session_restore",dict(session_id=session))
                if session=="deleted":
                    enqueue("session_delete",dict(session_id=session))
                if session=="malformed":
                    enqueue("update",dict(r,content="\x00json:{"))
            c.commit();c.close()
            box=Path(tmp)/"pending-copy.sqlite"
            c=sqlite3.connect(box)
            c.executescript("""
              CREATE TABLE outbox (acked INTEGER,body TEXT,created REAL);
              INSERT INTO outbox VALUES(1,'{}',1),(0,'private pending body',1),(1,'body past retention',1);
              CREATE TABLE session_tombstones (session TEXT PRIMARY KEY);
              INSERT INTO session_tombstones VALUES('active');
              CREATE TABLE platform_overrides (id TEXT PRIMARY KEY,operation TEXT);
              INSERT INTO platform_overrides VALUES('old','platform_delete');
              CREATE TABLE platform_pending (handled INTEGER);
              INSERT INTO platform_pending VALUES(1),(0);
              CREATE TABLE feedback_queue (sent INTEGER);
              INSERT INTO feedback_queue VALUES(0);
            """)
            c.commit();c.close()
            before=(db.read_bytes(),box.read_bytes())
            result=review_copy(db,box)
            self.assertEqual(result["pending"],12)
            self.assertEqual(result["quarantined"],1)
            self.assertEqual(result["session_excluded_heads"],3)
            self.assertEqual(result["candidate_heads"],3)
            self.assertEqual(result["matching_current_heads"],1)
            self.assertEqual(result["missing_heads"],1)
            self.assertEqual(result["changed_heads"],1)
            self.assertEqual(result["legacy"],dict(unacknowledged=1,past_retention=1,platform_pending=1,
                                                    overrides=1,feedback_pending=1,tombstones=1))
            self.assertEqual((db.read_bytes(),box.read_bytes()),before)
            self.assertEqual(result["delivery_attempts"],0)
            self.assertNotIn("local contents",json.dumps(result))
            self.assertNotIn("private pending",json.dumps(result))
            Path(str(box)+"-wal").touch()
            with self.assertRaises(ValueError):
                review_copy(db,box)
            with self.assertRaises(ValueError):
                review_copy(box)
            bogus=Path(tmp)/"symlink.sqlite"
            bogus.symlink_to(db)
            with self.assertRaises(ValueError):
                review_copy(bogus)

if __name__=="__main__":unittest.main()
