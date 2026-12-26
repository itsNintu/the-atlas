"""Offline v1 handover report on stopped, consistent copies. No network or replay."""
import argparse
import hashlib
import json
import sqlite3
import time
from collections import Counter
from contextlib import closing
from pathlib import Path

if __package__:
    from .native import project
else:
    from native import project


def snapshot(path):
    original = Path(path)
    path = original.resolve(strict=True)
    if (original.is_symlink() or not path.is_file() or path.stat().st_nlink != 1
            or path.name in ("state.db", "outbox.sqlite")
            or any(Path(str(path)+s).exists() for s in ("-wal", "-journal", "-shm"))):
        raise ValueError("use_stopped_snapshot")
    conn = sqlite3.connect(path.as_uri()+"?mode=ro&immutable=1", uri=True)
    conn.execute("PRAGMA trusted_schema=OFF")
    conn.execute("PRAGMA query_only=ON")
    return conn


def key(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=True).encode()).digest()


def tables(conn):
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND sql NOT LIKE 'CREATE VIRTUAL%'")}


def legacy_counts(path, days, hidden, overrides):
    # Count payloads in SQL. Never retrieve envelopes, pending bodies or tokens.
    with closing(snapshot(path)) as conn:
        if not {"outbox","session_tombstones","platform_pending","feedback_queue","platform_overrides"} <= tables(conn):
            raise ValueError("missing_outbox")
        for (session,) in conn.execute("SELECT session FROM session_tombstones"):
            hidden.add(key(session))
        # v1 names a logical source native:<profile>:<uid>. A separately
        # supplied per-profile copy may supersede even a matching native
        # snapshot. Never open the override content or pending payload.
        for event, action in conn.execute("SELECT id,operation FROM platform_overrides"):
            parts=event.split(":",2) if isinstance(event,str) else []
            if len(parts)==3 and parts[0]=="native" and parts[1] and parts[2]:
                uid=key(parts[2])
                if overrides.get(uid)!="platform_deleted_heads":
                    overrides[uid]="platform_deleted_heads" if action=="platform_delete" else "platform_edited_heads"
        def count(sql, *args):
            return conn.execute("SELECT count(*) FROM "+sql,args).fetchone()[0]
        return dict(unacknowledged=count("outbox WHERE acked=0"),
                    past_retention=count("outbox WHERE acked=1 AND created<? AND body!='{}'",time.time()-86400*days),
                    platform_pending=count("platform_pending WHERE handled=0"),
                    overrides=count("platform_overrides"),feedback_pending=count("feedback_queue WHERE sent=0"),
                    tombstones=count("session_tombstones"))


def match_row(conn, r, columns, sessions):
    # Compare in the snapshot, without reading a second conversation body.
    # This is a current-row match only. It cannot approve speaker, account,
    # platform delivery or privacy for export.
    if type(r.get("id")) is not int or not isinstance(r.get("content"),str) or "message_uid" not in r:
        return "unverified_heads"
    fields=[k for k in ("session_id","message_uid","role","content","display_kind","display_metadata",
                        "platform_message_id","_compressed_summary","active","compacted")
            if k in columns and k in r]
    filters=[k+" IS ?" for k in fields]
    args=[r[k] for k in fields]
    if "id" in sessions:
        checks=["s.id=m.session_id"]
        for column, snapshot_key in (("user_id","native_user_id"),("source","native_source")):
            if column in sessions and snapshot_key in r:
                checks.append("s."+column+" IS ?")
                args.append(r[snapshot_key])
        filters.append("EXISTS(SELECT 1 FROM sessions s WHERE "+" AND ".join(checks)+")")
    matched = conn.execute("SELECT (active=1 OR compacted=1) AND "+" AND ".join(filters)+
                           " FROM messages m WHERE m.id=?", (*args,r["id"])).fetchone()
    if not matched:
        return "missing_heads"
    return "matching_current_heads" if matched[0] else "changed_heads"


def review_copy(path, outbox_copy=None, retention_days=30):
    if not 1 <= retention_days <= 3650:
        raise ValueError("invalid_retention_days")
    counts = Counter(pending=0,quarantined=0,candidate_heads=0,delete_heads=0,session_excluded_heads=0)
    heads, controls, tombstones = {}, {}, set()
    seen, ambiguous, overrides, archived, rows = {}, set(), {}, set(), {}
    quarantined = []
    legacy = legacy_counts(outbox_copy,retention_days,tombstones,overrides) if outbox_copy else None
    with closing(snapshot(path)) as conn:
        names = tables(conn)
        if "atlas_capture_v1" not in names:
            raise ValueError("missing_journal")
        columns={row[1] for row in conn.execute("PRAGMA table_info(messages)")} if "messages" in names else set()
        sessions={row[1] for row in conn.execute("PRAGMA table_info(sessions)")} if "sessions" in names else set()
        native={"id","message_uid","role","session_id","active","compacted","content"} <= columns
        if native:
            for (uid,) in conn.execute("""SELECT message_uid FROM messages WHERE message_uid IS NOT NULL
                    GROUP BY message_uid HAVING count(*)>1"""):
                ambiguous.add(key(uid))
        if {"id","archived"} <= sessions:
            for (session,) in conn.execute("SELECT id FROM sessions WHERE archived=1"):
                archived.add(key(session))
        row_field="CASE WHEN typeof(row_id)='integer' THEN row_id END" if any(
            row[1]=="row_id" for row in conn.execute("PRAGMA table_info(atlas_capture_v1)")) else "NULL"
        for seq, row_id, operation, raw in conn.execute(f"""SELECT sequence,{row_field},
                CASE WHEN length(CAST(operation AS BLOB))<=64 THEN CAST(operation AS BLOB) END,
                CASE WHEN length(CAST(snapshot AS BLOB))<=4000000 THEN CAST(snapshot AS BLOB) END
                FROM atlas_capture_v1 WHERE exported=0 ORDER BY sequence"""):
            counts["pending"] += 1
            # A corrupt update can still invalidate an earlier preview. Recover
            # only its known identity, never a previous body as a replacement.
            identity = rows.get(row_id)
            try:
                if raw is None or not isinstance(seq,int) or seq < 1:
                    raise ValueError("invalid_snapshot")
                r = json.loads(raw.decode("utf-8"))
                if not isinstance(r,dict) or not isinstance(r.get("session_id"),str) or not r["session_id"]:
                    raise ValueError("invalid_snapshot")
                session = key(r["session_id"])
                if operation in (b"session_delete",b"session_archive",b"session_restore"):
                    op=operation.decode("ascii")
                    counts["session_controls"] += 1
                    if op == "session_delete":
                        tombstones.add(session)
                    else:
                        controls[session] = op
                    continue
                uid = r.get("message_uid") or ("row:"+str(r["id"]) if type(r.get("id")) is int else None)
                if not isinstance(uid,str) or not uid:
                    raise ValueError("missing_identity")
                uid=key(uid)
                if seen.setdefault(uid,session)!=session:
                    ambiguous.add(uid)
                if row_id is not None:
                    if row_id!=r.get("id") or identity and identity!=(session,uid):
                        raise ValueError("identity_mismatch")
                    rows[row_id]=(session,uid)
                identity=(session,uid)
                if operation is None:
                    raise ValueError("invalid_operation")
                op=operation.decode("utf-8")
                state, _ = project(r,op)
                check = match_row(conn,r,columns,sessions) if native and state=="eligible" else "unverified_heads"
                counts[state+"_snapshots"] += 1
                if heads.get(identity,("",))[0] != "delete":
                    heads[identity] = (state,session,check)
            except (ValueError,TypeError,RecursionError,OverflowError,sqlite3.InterfaceError,sqlite3.ProgrammingError):
                counts["quarantined"] += 1
                if identity is None:
                    counts["quarantined_without_identity"] += 1
                elif heads.get(identity,("",))[0] != "delete":
                    heads[identity] = ("quarantined",identity[0],None)
                if type(seq) is int and seq>0 and len(quarantined)<32:
                    quarantined.append(seq)
    for (_,uid),(state,session,check) in heads.items():
        if state == "eligible":
            counts["eligible_heads_before_session_controls"] += 1
        if state == "delete":
            counts["delete_heads"] += 1
        elif session in tombstones or session in archived or controls.get(session)=="session_archive":
            counts["session_excluded_heads"] += 1
        elif uid in ambiguous:
            counts["ambiguous_identity_heads"] += 1
        elif uid in overrides:
            counts[overrides[uid]] += 1
        elif state == "eligible":
            counts["candidate_heads"] += 1
            counts[check] += 1
    return {**counts,"quarantine_sample":quarantined,"legacy":legacy,"checked_current_rows":native,
            "privacy_review_required":True,"delivery_attempts":0}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stopped-copy",required=True)
    parser.add_argument("--outbox-copy")
    parser.add_argument("--retention-days",type=int,default=30)
    args = parser.parse_args()
    try:
        print(json.dumps(review_copy(args.stopped_copy,args.outbox_copy,args.retention_days),sort_keys=True))
    except (sqlite3.Error,OSError,ValueError,TypeError,RecursionError):
        raise SystemExit("Cannot review this snapshot. Use consistent standalone v1 copies.") from None
