import { test, expect } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { Store, now } from "../src/store.ts";
import { Memory, MemoryWorker } from "../src/memory.ts";
import { offline } from "./companion-fixture.ts";
import type { Decision } from "../src/inference.ts";

const python = Bun.which("python3");
const root = join(import.meta.dir, "..");
const query = "Where is the brass compass?";
const pyHost = String.raw`
import json, sys
sys.path.insert(0, ".")
from atlas_companion import Atlas
with open("data/wren.json") as f:
    auth = json.load(f)
def host(thread, owner=False):
    return Atlas(url=auth["url"], agent_id=auth["agent_id"], token=auth["token"],
                 thread_id=thread, verified_owner=owner, companion=True)
def read(thread, owner=False):
    return host(thread, owner).before_turn(sys.argv[1], session_start=True).agent_context
assert "violet box" in read("owner-return", True)
assert "green bag" in read("guest-A")
assert "violet box" not in read("guest-A")
assert not read("guest-B")
assert host("guest-A").forget(["m:1"]) == {"m:1":"deleted"}
assert not read("guest-A")
assert "violet box" in read("owner-return", True)
`;

// Synthetic lifecycle test only. Authored assertion decisions are applied to
// the exact messages captured by the standalone client, without model calls.
test.skipIf(!python || process.platform === "win32")("cold checkout to three portable hosts, restart and cross-client deletion", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-hosts-"));
  const path = (file: string) => join(dir, file);
  const old = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  let app: App | undefined;
  const http = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: request => app!.fetch(request) });
  const cli = (...args: string[]) => {
    const proc = Bun.spawnSync([process.execPath, "--no-env-file", join(root, "src/cli.ts"), ...args], {
      cwd: dir, env: {}, timeout: 5000, stdout: "pipe", stderr: "pipe",
    });
    expect(proc.exitCode).toBe(0);
    expect(proc.stderr.length).toBe(0);
    return JSON.parse(proc.stdout.toString());
  };
  function open() {
    const store = new Store(path("data/the-atlas.sqlite"));
    const a = new App(store);
    a.memory = new Memory(store, offline);
    return a;
  }
  try {
    for (const file of ["client.ts", "stdio.ts", "atlas_companion.py"])
      copyFileSync(join(root, "plugins/atlas-companion", file), path(file));
    const boot = cli("bootstrap", "--url", http.url.origin);
    cli("provision-agent", "--agent-id", "wren", "--credential-file", "data/wren.json");
    const { url, token } = JSON.parse(readFileSync(path("data/wren.json"), "utf8"));
    expect(url).toBe(http.url.origin);
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = boot.workspace_id + "/wren";
    const { atlasCompanion } = await import(path("client.ts")) as typeof import("../plugins/atlas-companion/client.ts");
    const endpoint = url + "/mcp";
    const host = (owner: boolean) => atlasCompanion({
      endpoint, token, unverified_speaker: !owner, embedding_wait_ms: 0,
      companion: true, companion_curation: true,
    });
    app = open();
    const { store, memory } = app;
    const worker = new MemoryWorker(store, offline);
    const actor = store.authenticate(token);
    const grants = memory.authorize(actor, "wren", "write");
    for (const [thread_id, owner, place] of [
      ["owner-home", true, "violet box"], ["guest-A", false, "green bag"],
    ] as const) {
      const client = host(owner);
      expect((await client.ready()).guest).toBe(!owner);
      const content = "The brass compass is in the " + place + ".";
      const captured = await client.remember({ thread_id, messages: [{ role: "user", message_id: "m:1", content }] });
      expect(captured.accepted).toBe(1);
      const e = store.one("SELECT * FROM memory_events WHERE thread_id=? AND status='pending'", thread_id);
      expect(e.content).toBe(content);
      const d: Decision = { kind: "assertion", scope: "agent:wren", subject: "Brass compass",
        predicate: "kept_in", object: place, object_entity: false, valid_from: e.occurred_at, valid_to: null,
        evidence_event_ids: [e.event_id], importance: 0.8, confidence: 0.9 };
      store.transaction(() => {
        worker.validate([d], e, grants, []);
        worker.apply(e, d, undefined, "disabled", grants);
        store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?", now(), e.job_id);
        store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?", now(), e.id);
      });
    }
    store.close();
    app = open();
    async function lookup(thread_id: string, owner = false) {
      const packet = await host(owner).beforeTurn({ thread_id, query, session_start: true, token_budget: 300 });
      return packet.agent_context;
    }
    async function bridge(thread_id: string, owner = false) {
      const config = path(crypto.randomUUID() + ".json");
      writeFileSync(config, JSON.stringify({ endpoint, token, thread_id, unverified_speaker: !owner, companion: true }), {
        mode: 0o600, flag: "wx",
      });
      const rpc = (method: string, id?: number, params?: object) => JSON.stringify({ jsonrpc:"2.0", method, id, params }) + "\n";
      const input = rpc("initialize", 0, { protocolVersion:"2025-11-25", capabilities:{}, clientInfo:{name:"sample",version:"1"} }) +
        rpc("notifications/initialized") + rpc("tools/list", 1) + rpc("tools/call", 2, { name:"recall", arguments:{query} });
      const proc = Bun.spawn([process.execPath, "--no-env-file", "stdio.ts"], {
        cwd: dir, env: { THE_ATLAS_COMPANION_CONFIG: config }, stdin: new Blob([input]),
        stdout: "pipe", stderr: "pipe", timeout: 5000,
      });
      const output = await new Response(proc.stdout).text();
      expect(await proc.exited).toBe(0);
      expect((await new Response(proc.stderr).text()).length).toBe(0);
      expect(output.includes(token)).toBe(false);
      const replies = output.trim().split("\n").map(row => JSON.parse(row));
      expect(replies[1].result.tools.map((t:any) => t.name)).toEqual(["recall"]);
      expect(replies[2].result.isError).toBeUndefined();
      return replies[2].result.content[0].text;
    }
    for (const read of [lookup, bridge]) {
      expect(await read("owner-return", true)).toContain("violet box");
      expect(await read("guest-A")).toContain("green bag");
      expect(await read("guest-B")).toBe("");
    }
    const py = Bun.spawn([python!, "-I", "-B", "-c", pyHost, query], {
      cwd: dir, env:{}, stdout:"pipe", stderr:"pipe", timeout: 10000,
    });
    expect(await py.exited).toBe(0);
    expect((await new Response(py.stdout).text()).length + (await new Response(py.stderr).text()).length).toBe(0);
    for (const read of [lookup, bridge]) {
      expect(await read("guest-A")).toBe("");
      expect(await read("owner-return", true)).toContain("violet box");
    }
  } finally {
    if (old === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = old;
    await http.stop(true);
    app?.store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);
