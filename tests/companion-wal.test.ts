import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { insertReceipt } from "../src/recall-receipts.ts";
import { Store } from "../src/store.ts";
import { at, companionFixture } from "./companion-fixture.ts";
import { at as capturedAt, first, lab, question } from "./connect-lab.ts";

test("Connect offers on a shared WAL record receipt and dependencies together without invalidating sibling reads",async()=>{
  const f=await lab();
  const peer=new Store(join(f.dir,"atlas.sqlite"));
  try {
    const a=await f.bind("portable"), b=await f.bind("hermes");
    a.client.capture({session:"origin",source:"tea",producer:"owner_input",visibility:"shared",text:first,occurred_at:capturedAt});
    expect(await a.client.box.flush()).toBe(1);
    await f.drain();
    const stamp=()=>[f.store.readStamp(),peer.readStamp()];
    const initial=stamp();
    const offer=(turn:string)=>b.client.recall({turn,session:"reading",query:question});
    const d=await offer("one");
    expect(d.state).toBe("ready");
    expect(stamp()).toEqual(initial);
    expect(peer.one("SELECT count(*) n FROM memory_delivery_links WHERE recall_id=?",d.recall_id).n).toBe(1);
    const count=()=>peer.one("SELECT count(*) n FROM memory_recalls").n;
    const before=count();
    peer.db.exec("CREATE TRIGGER refuse_link BEFORE INSERT ON memory_delivery_links BEGIN SELECT RAISE(ABORT,'test interruption'); END");
    expect((await offer("broken")).state).not.toBe("ready");
    expect(count()).toBe(before);
    peer.db.exec("DROP TRIGGER refuse_link");
    const next=stamp();
    expect((await offer("two")).state).toBe("ready");
    expect(stamp()).toEqual(next);
    expect(count()).toBe(before+1);
    a.client.capture({session:"origin",source:"tea",producer:"owner_input",text:"",operation:"delete",revision:2,occurred_at:capturedAt});
    expect(await a.client.box.flush()).toBe(1);
    expect(stamp()).not.toEqual(next);
    expect(peer.one("SELECT count(*) n FROM memory_delivery_links").n).toBe(0);
    expect(await b.client.emit("reading",d,()=>{})).toBe(false);
  } finally {peer.close();f.close();}
});

function fixture(path: string, place: string) {
  const f = companionFixture(path);
  const key = f.seed("key", at(1), "The brass key is in the " + place + ".",
    { kind: "assertion", subject: "Brass key", predicate: "stored_in", object: place }, { author_id: "visitor" });
  const app = new App(f.store);
  app.memory = f.memory;
  async function read() {
    const res = await app.fetch(new Request("https://example.invalid/mcp", {
      method: "POST", headers: { Authorization: "Bearer " + f.owner.token,
        "Content-Type": "application/json", "X-Atlas-Unverified-Speaker": "true",
        "X-Atlas-Companion": "true", "X-Atlas-Result": "host-v1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
        name: "recall", arguments: { query: "Where is the brass key?", thread_id: "home", embedding_wait_ms: 0 },
      } }),
    }));
    return (await res.json() as { result: any }).result;
  }
  return { ...f, app, key, place, read };
}

test("simultaneous WAL services keep each workspace's evidence and receipts separate", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-wal-services-"));
  const services: ReturnType<typeof fixture>[] = [];
  try {
    for (const place of ["cedar chest", "kitchen drawer", "lock box", "pantry"])
      services.push(fixture(join(dir, "shared.sqlite"), place));
    const stamps = services.map(s => s.store.readStamp());
    const ids = new Set<string>();
    for (let round = 0; round < 4; round++) {
      const packets = await Promise.all(services.map(s => s.read()));
      for (const [i, result] of packets.entries()) {
        const service = services[i];
        expect(result.isError).not.toBe(true);
        const p = result.structuredContent;
        ids.add(p.recall_id);
        expect(p.memories.map((m: any) => m.id)).toEqual([service.key.id]);
        expect(p.context).toContain(service.place);
        for (const other of services) if (other !== service) expect(JSON.stringify(p)).not.toContain(other.place);
        const row = services[(i+1) % services.length].store.one("SELECT * FROM memory_recalls WHERE id=?", p.recall_id);
        expect(row.principal_id).toBe(service.actor.id);
        expect(JSON.parse(row.memory_ids_json)).toEqual([service.key.id]);
      }
    }
    expect(ids.size).toBe(16);
    expect(services.map(s => s.store.readStamp())).toEqual(stamps);

    // A deletion committed between two successful reads must still stop
    // an earlier, already packed MCP answer from reaching the caller.
    const [first, second, third] = services;
    const fetch = first.app.fetch.bind(first.app);
    first.app.fetch = async request => {
      const response = await fetch(request);
      if (new URL(request.url).pathname === "/v1/recall" && response.ok) {
        first.app.fetch = fetch;
        expect((await second.read()).structuredContent.context).toContain(second.place);
        third.memory.event(third.store.authenticate(first.owner.token), {
          client_id: "story", agent_id: "wren", thread_id: "home", event_id: "key",
          author_id: "visitor", role: "user", revision: 2, operation: "delete",
          occurred_at: at(25), observed_at: at(25), content: "",
        });
        expect((await second.read()).structuredContent.context).toContain(second.place);
      }
      return response;
    };
    const result = await first.read();
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/memory_source_changed/);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(first.place);
    expect((await first.read()).structuredContent.memories).toEqual([]);
  } finally {
    for (const s of services) s.store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("WAL receipts preserve transactions and detect raw writes, trigger effects and changes after reopen", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-wal-stamps-"));
  const path = join(dir, "shared.sqlite");
  const a = new Store(path);
  const b = new Store(path);
  const other = new Store(join(dir, "different.sqlite"));
  const raw = new Database(path);
  const receipt = (store: Store, key: string) => store.run(insertReceipt, key, "p", "wren", "home", "[]", at(2));
  const count = (s: Store) => s.one("SELECT COUNT(*) AS n FROM memory_recalls").n;
  try {
    raw.exec("CREATE TABLE marker(n INTEGER); INSERT INTO marker VALUES(0)");
    const start = a.readStamp();
    expect(() => b.transaction(() => {
      receipt(b, "rolled-back");
      expect(count(b)).toBe(1);
      expect(count(a)).toBe(0);
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(count(b)).toBe(0);
    receipt(b, "initial");
    expect(a.readStamp()).toBe(start);
    expect(() => receipt(b, "initial")).toThrow();
    expect(a.readStamp()).toBe(start);
    expect(count(other)).toBe(0);

    raw.exec("UPDATE marker SET n=n+1");
    receipt(b, "after-raw");
    expect(a.readStamp()).not.toBe(start);
    raw.exec("CREATE TRIGGER effect AFTER INSERT ON memory_recalls BEGIN UPDATE marker SET n=n+1; END");
    const before = a.readStamp();
    receipt(b, "triggered");
    expect(a.readStamp()).not.toBe(before);
    expect(a.one("SELECT n FROM marker").n).toBe(2);
    raw.exec("DROP TRIGGER effect");
    const after = a.readStamp();
    b.transaction(() => {
      b.run("UPDATE marker SET n=n+1");
      receipt(b, "committed");
    });
    expect(a.readStamp()).not.toBe(after);
    expect(count(a)).toBe(4);
    const last = a.readStamp();
    b.close();
    receipt(a, "remaining");
    expect(a.readStamp()).toBe(last);
    const reopened = new Store(path);
    try {
      const stamp = a.readStamp();
      receipt(reopened, "returned");
      expect(a.readStamp()).toBe(stamp);
      reopened.run("UPDATE marker SET n=n+1");
      expect(a.readStamp()).not.toBe(stamp);
      expect(count(a)).toBe(6);
      expect(count(other)).toBe(0);
    } finally { reopened.close(); }
  } finally {
    raw.close();
    other.close();
    b.close();
    a.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
