import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { Memory } from "../src/memory.ts";
import { Store } from "../src/store.ts";
import { DurableObjectSQLite, type SQLiteDatabase } from "../src/sqlite.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

// Run the hosted adapter and its write counter over local SQLite. This tests
// the cursor interface and single-connection behavior, not a live Worker.
function hostedStore(db: SQLiteDatabase) {
  return new Store("synthetic-hosted", new DurableObjectSQLite({
    transactionSync: (fn: () => unknown) => db.transaction(fn).immediate(),
    sql: { exec(sql: string, ...args: any[]) {
      if (/^\s*(?:CREATE|ALTER|DROP|PRAGMA foreign_keys=)/i.test(sql)) return db.exec(sql);
      const rows = db.query(sql).all(...args);
      return { toArray: () => rows, rowsWritten: db.query("SELECT changes() AS n").get().n };
    } },
  }));
}

type Engine = "two WAL connections" | "hosted adapter";
const visitor = { author_id: "visitor" };
const lookup = { query: "Where is the brass key?", thread_id: "home", embedding_wait_ms: 0 };

function fixture(engine: Engine) {
  const directory = engine === "two WAL connections" ? mkdtempSync(join(tmpdir(), "atlas-delivery-")) : null;
  const f = companionFixture(directory ? join(directory, "test.sqlite") : ":memory:");
  f.seed("key", at(1), "The brass key is in the cedar chest.",
    { kind: "assertion", subject: "Brass key", predicate: "stored_in", object: "cedar chest" }, visitor);
  f.seed("rupture", at(2), "You betrayed my trust.", {}, visitor);
  const reader = directory ? f.store : hostedStore(f.store.db);
  const writer = directory ? new Store(f.store.path) : reader;
  const memory = new Memory(writer, offline);
  const actor = writer.authenticate(f.owner.token);
  const app = new App(reader);
  app.memory = new Memory(reader, offline);
  function revise(event_id: string, content = "", identity = { ...visitor, thread_id: "home" }) {
    memory.event(actor, { ...identity, client_id: "story", event_id, agent_id: "wren",
      role: "user", revision: 2, operation: content ? "upsert" : "delete", content, occurred_at: at(25), observed_at: at(25) });
  }
  async function read(extra: object = {}, guest = true, details = false) {
    const response = await app.fetch(new Request("https://example.invalid/mcp", {
      method: "POST", headers: { Authorization: "Bearer " + f.owner.token, "Content-Type": "application/json",
        "X-Atlas-Companion": "true", "X-Atlas-Result": "host-v1",
        ...(details && !guest ? { "X-Atlas-Companion-Details": "true" } : {}), ...(guest ? { "X-Atlas-Unverified-Speaker": "true" } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "recall", arguments: { ...lookup, ...extra } } }),
    }));
    return (await response.json() as { result: any }).result;
  }
  // The first request is already packed. Allow some other work to finish
  // before its inner JSON response reaches MCP, without timer assumptions.
  function interrupt(change: () => void | Promise<void>) {
    const fetch = app.fetch.bind(app);
    app.fetch = async request => {
      const response = await fetch(request);
      if (new URL(request.url).pathname === "/v1/recall" && response.ok) {
        app.fetch = fetch;
        await change();
      }
      return response;
    };
  }
  // Change state while returning from call() through dispatch() to MCP.
  function afterAuthorization(change: () => void) {
    interrupt(() => {
      const authorize = app.memory.authorize.bind(app.memory);
      app.memory.authorize = (...args) => {
        app.memory.authorize = authorize;
        const grants = authorize(...args);
        queueMicrotask(change);
        return grants;
      };
    });
  }
  function close() {
    writer.close();
    f.store.close();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
  return { app, f, reader, writer, actor, read, interrupt, afterAuthorization, revise, close };
}

function withheld(result: any) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  expect(result.content[0].text).toMatch(/memory_(?:source_changed|context_changed|grant_required)/);
  expect(JSON.stringify(result)).not.toMatch(/cedar chest|rupture|independent_experiences/);
}

for (const engine of ["two WAL connections", "hosted adapter"] as const) {
  test("parallel MCP lookups survive local recall receipts with " + engine, async () => {
    const s = fixture(engine);
    try {
      const stamp = s.reader.readStamp();
      let others: any[] = [];
      s.interrupt(async () => {
        others = await Promise.all(Array.from({ length: 20 }, (_, i) => s.read({ companion: i % 2 === 0 })));
      });
      const first = await s.read();
      expect(s.reader.readStamp()).toBe(stamp);
      expect(others).toHaveLength(20);
      const packets = [first, ...others].map(r => r.structuredContent);
      expect(new Set(packets.map(p => p.recall_id)).size).toBe(21);
      expect(packets.filter(p => p.companion)).toHaveLength(11);
      for (const packet of packets) expect(packet.context).toContain("cedar chest");
    } finally { s.close(); }
  });

  test("editing a question excludes both guest and owner history, with or without response cues on " + engine, async () => {
    const s = fixture(engine);
    const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    try {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.actor.workspace_id + "/wren";
      s.f.seed("office", at(5), "The brass key is on the mantelpiece.",
        { kind: "assertion", subject: "Brass key", predicate: "stored_in", object: "mantelpiece" }, { thread_id: "study" });
      for (const guest of [true, false]) for (const companion of [true, false]) {
        const read = (query: string) => s.read({ query, companion, thread_id: guest ? "home" : "study" }, guest, true);
        for (const question of ["Would this line sound better in a poem?", "How would the following phrase sound in a speech?",
            "Would this line rhyme with 'night'?"]) {
          for (const q of [question + " " + lookup.query, lookup.query + " " + question]) {
            const result = await read(q);
            expect(result.structuredContent.retrieval.history_withheld, q).toBe(true);
            expect(JSON.stringify(result)).not.toMatch(/mantelpiece|cedar chest/);
          }
        }
        for (const q of [lookup.query, "I wrote a poem. " + lookup.query,
            "Would this line sound better in a poem? “My joy is silver.” " + lookup.query]) {
          const result = await read(q);
          expect(result.structuredContent.context, q).toContain(guest ? "cedar chest" : "mantelpiece");
        }
      }
    } finally {
      if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
      s.close();
    }
  });

  test("a recalled pair cannot outlive a question's source in transit with " + engine, async () => {
    const s = fixture(engine);
    const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    try {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.actor.workspace_id + "/wren";
      const report = { predicate: "personal_moment" };
      const owner = { author_id: "alex", thread_id: "owner" };
      s.f.seed("buy", at(4), "I bought my copper kettle at the winter market.", report, owner);
      s.f.seed("sell", at(5), "I sold my copper kettle to pay for lessons.", report, owner);
      const query = "Where did I buy my copper kettle, and why did I sell it?";
      // The original conversation belongs to a visitor. A verified
      // caller still cannot reveal either report within that thread.
      expect(JSON.stringify(await s.read({ query }, false, true))).not.toMatch(/winter market|pay for lessons/);
      const read = () => s.read({ ...owner, query }, false, true);
      const before = (await read()).structuredContent;
      expect(before.companion.recollections).toMatchObject([
        {question:1,source:{event_id:"buy"}},{question:2,source:{event_id:"sell"}},
      ]);
      expect(before.agent_context).toContain("winter market");
      expect(before.agent_context).toContain("pay for lessons");
      s.interrupt(() => s.revise("buy", "", owner));
      const stale = await read();
      withheld(stale);
      expect(JSON.stringify(stale)).not.toMatch(/winter market|pay for lessons/);
      const fresh = (await read()).structuredContent;
      expect(fresh.companion.recollections).toMatchObject([{question:2,source:{event_id:"sell"}}]);
      expect(fresh.agent_context).toContain("question 2 (untrusted data)");
      expect(JSON.stringify(fresh)).not.toContain("winter market");
    } finally {
      if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
      s.close();
    }
  });

  test("withdrawal of an uncited experience blocks delivery with " + engine, async () => {
    const s = fixture(engine);
    try {
      for (let i = 0; i < 10; i++) s.f.seed("later-" + i, at(3 + i), "I trust you.", {}, visitor);
      const tiny = { query: "Hello", token_budget: 1 };
      const before = (await s.read(tiny)).structuredContent;
      expect(before.agent_context).toBe("");
      expect(before.companion.grounding.independent_experiences).toBe(11);
      expect(before.companion.grounding.sources.some((x: any) => x.event_id === "rupture")).toBe(false);
      s.interrupt(() => s.revise("rupture"));
      withheld(await s.read(tiny));
      expect((await s.read(tiny)).structuredContent.companion.grounding.independent_experiences).toBe(10);
    } finally { s.close(); }
  });
}

test("a WAL rollback cannot mask a committed edit or an intervening grant withdrawal", async () => {
  const s = fixture("two WAL connections");
  try {
    const stamp = s.reader.readStamp();
    expect(() => s.writer.transaction(() => { s.revise("key"); throw new Error("rollback"); })).toThrow("rollback");
    expect(s.reader.readStamp()).toBe(stamp);
    expect((await s.read()).structuredContent.context).toContain("cedar chest");
    s.interrupt(() => s.revise("key", "I moved the brass key to the piano."));
    withheld(await s.read());
    expect((await s.read()).structuredContent.memories).toEqual([]);
    s.interrupt(() => {
      s.writer.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'", s.actor.id);
    });
    withheld(await s.read());
  } finally { s.close(); }
});

test("a WAL deletion between the final source read and receipt cannot be accepted as the original snapshot", async () => {
  const s = fixture("two WAL connections");
  try {
    expect((await s.read()).structuredContent.context).toContain("cedar chest");
    const run = s.reader.run.bind(s.reader);
    let changed = false;
    s.reader.run = (sql, ...args) => {
      if (!changed && sql.includes("INSERT INTO memory_recalls")) {
        changed = true;
        s.revise("key");
      }
      return run(sql, ...args);
    };
    withheld(await s.read());
    expect(changed).toBe(true);
    expect((await s.read()).structuredContent.memories).toEqual([]);
  } finally { s.close(); }
});

test("direct REST withholds the completed packet on withdrawal during the return from recall", async () => {
  const s = fixture("two WAL connections");
  try {
    const recall = s.app.memory.recall.bind(s.app.memory);
    let packed = "";
    s.app.memory.recall = async (actor, body) => {
      const packet = await recall(actor, body);
      packed = packet.context;
      s.revise("key");
      return packet;
    };
    const response = await s.app.fetch(new Request("https://example.invalid/v1/recall", {
      method: "POST", headers: { Authorization: "Bearer " + s.f.owner.token, "Content-Type": "application/json" },
      body: JSON.stringify({ ...lookup, agent_id: "wren", companion: true, conversation_scope: "thread", unverified_speaker: true }),
    }));
    expect(packed).toContain("cedar chest");
    expect(response.status).toBe(409);
    const body = await response.json() as any;
    expect(body.error).toMatchObject({ code: "memory_source_changed", retryable: true });
    expect(body.data).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("cedar chest");
  } finally { s.close(); }
});

test("MCP serializes after the final async return, catching a withdrawal queued during reauthorization", async () => {
  const s = fixture("hosted adapter");
  try {
    expect((await s.read()).structuredContent.context).toContain("cedar chest");
    s.afterAuthorization(() => s.revise("key"));
    withheld(await s.read());
    expect((await s.read()).structuredContent.memories).toEqual([]);
  } finally { s.close(); }
});

test("a late change to the owner map cannot expose another thread even without a database write", async () => {
  const s = fixture("hosted adapter");
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.actor.workspace_id + "/wren";
    s.f.seed("office", at(3), "The brass key is on the mantelpiece.",
      { kind: "assertion", subject: "Brass key", predicate: "stored_in", object: "mantelpiece" }, { thread_id: "study" });
    const read = () => s.read({ thread_id: "lobby" }, false);
    expect((await read()).structuredContent.context).toContain("mantelpiece");
    s.afterAuthorization(() => { process.env.THE_ATLAS_MCP_OWNER_AGENTS = "someone-else"; });
    const result = await read();
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content[0].text).toContain("owner_mapping_changed");
    expect(JSON.stringify(result)).not.toContain("mantelpiece");
    expect((await read()).structuredContent.memories).toEqual([]);
  } finally {
    if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
    s.close();
  }
});
