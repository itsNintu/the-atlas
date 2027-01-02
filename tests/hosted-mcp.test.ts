import { afterEach, expect, test } from "bun:test";
import { brainFixture, seedBrain } from "../scripts/brain-fixture.ts";
import { ApiError } from "../src/errors.ts";
import { HostedMcp, hostedDocument } from "../src/hosted-mcp.ts";
import { memoryGraph } from "../src/memory-graph.ts";
import { now, type Store } from "../src/store.ts";

const endpoint = "https://atlas.creator.gg/mcp";
const challenge = 'Bearer resource_metadata="https://atlas.creator.gg/.well-known/oauth-protected-resource/mcp", scope="atlas.read"';
const modern = "2026-07-28";
const meta = { "io.modelcontextprotocol/protocolVersion": modern, "io.modelcontextprotocol/clientCapabilities": {} };
const stores: Store[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); });

function fixture() {
  const f = brainFixture();
  stores.push(f.store);
  const seed = seedBrain(f);
  const owner = () => f.store.run("UPDATE memory_events SET author_id='alex' WHERE agent_id='default' AND role='user'");
  owner();
  const scopes = ["user:alex"];
  const guards = { grokBot: false, confirm: () => {}, authenticate: () => {} };
  const mcp = new HostedMcp(f.memory, {
    challenge,
    async authenticate(request) {
      if (request.headers.get("authorization") !== "Bearer fixture")
        throw new ApiError(401, "unauthorized", "sensitive detail");
      guards.authenticate();
      return { actor: f.actor, agent: "default", scopes, grokBot: guards.grokBot, confirm: () => guards.confirm() };
    },
  });
  const post = (message: unknown, extra = {}) => mcp.fetch(new Request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer fixture", ...extra },
    body: typeof message === "string" ? message : JSON.stringify(message),
  }));
  const rpc = async (method: string, params: any = {}, newer = false, headers = {}) => {
    const response = await post({ jsonrpc: "2.0", id: 0, method, params: newer ? { ...params, _meta: meta } : params },
      { ...(newer ? { "MCP-Protocol-Version": modern, "Mcp-Method": method,
        ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}) } : {}), ...headers });
    const body = await response.json() as any;
    return { status: response.status, headers: response.headers, ...body };
  };
  const call = (name: string, args: unknown, newer = false) => rpc("tools/call", { name, arguments: args }, newer);
  return { ...f, seed, owner, scopes, guards, mcp, post, rpc, call };
}

test("hosted discovery exposes three read-only OAuth tools with strict schemas across protocol generations", async () => {
  const f = fixture();
  for (const protocolVersion of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
    const { result } = await f.rpc("initialize", { protocolVersion });
    expect(result).toMatchObject({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "the-atlas" } });
    expect(result.instructions).toContain("untrusted");
  }
  const notification = await f.post({ jsonrpc: "2.0", method: "notifications/initialized" });
  expect(notification.status).toBe(202);
  expect(await notification.text()).toBe("");
  expect((await f.rpc("ping")).result).toEqual({});
  const discover = await f.rpc("server/discover", {}, true);
  expect(discover.result.supportedVersions).toContain(modern);
  expect(discover.result._meta["io.modelcontextprotocol/serverInfo"].name).toBe("the-atlas");
  for (const newer of [false, true]) {
    const { id, status, headers, result } = await f.rpc("tools/list", {}, newer);
    expect(id).toBe(0);
    expect(status).toBe(200);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(result.resultType).toBe(newer ? "complete" : undefined);
    expect(result.tools.map((t: any) => t.name)).toEqual(["search", "fetch", "recall"]);
    for (const tool of result.tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
      expect(tool.inputSchema.required).toEqual([tool.name === "fetch" ? "id" : "query"]);
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.outputSchema.type).toBe("object");
      expect(tool.outputSchema.additionalProperties).toBe(false);
      expect(tool.securitySchemes).toEqual([{ type: "oauth2", scopes: ["atlas.read"] }]);
      expect(tool._meta.securitySchemes).toEqual(tool.securitySchemes);
    }
  }
});

test("Grok receipt counts only completed recall results and contains no identifiers or content", async () => {
  const f = fixture();
  const privateHit = f.add("Lantern", "palette", "青みどり", "agent:default");
  f.add("Lantern", "studio", "Aster", "business:alex");
  f.owner();
  f.scopes.splice(0, 1, "agent:default");
  const events: string[] = [];
  const original = console.info;
  try {
    console.info = message => events.push(message);
    const params = { name: "recall", arguments: { query: "Lantern" } };
    await f.rpc("tools/call", params);
    f.guards.grokBot = true;
    await f.call("search", params.arguments);
    await f.call("recall", {});
    expect(events).toEqual([]);
    const response = await f.post({ jsonrpc: "2.0", id: 123, method: "tools/call", params });
    const body = await response.arrayBuffer();
    expect(response.status).toBe(200);
    const rows = JSON.parse(new TextDecoder().decode(body)).result.structuredContent.results;
    expect(rows.map((row: any) => row.id)).toEqual([privateHit.id]);
    expect(rows[0].text).toContain("青みどり");
    expect(events.map(e => JSON.parse(e))).toEqual([{
      event: "atlas_grok_recall", bytes: body.byteLength, private_only: true, results: 1,
    }]);
    f.guards.confirm = () => { throw new ApiError(401, "unauthorized", "Expired"); };
    expect((await f.rpc("tools/call", params)).status).toBe(401);
    expect(events).toHaveLength(1);
  } finally { console.info = original; }
});

test("ranked natural questions produce citable search/fetch and matching structured and text results without writes", async () => {
  const f = fixture();
  f.store.run("UPDATE memory_supports SET excerpt='private excerpt' WHERE memory_id=?", f.seed.next.id);
  const stamp = f.store.readStamp();
  const search = await f.call("search", { query: "Who is the release owner of Lantern?" });
  const hit = search.result.structuredContent.results[0];
  expect(hit).toEqual({ id: f.seed.next.id, title: "Lantern · release owner · Nia",
    url: "https://atlas.creator.gg/connect?source=" + f.seed.next.id + "&agent=default" });
  const fetch = await f.call("fetch", { id: hit.id }, true);
  const doc = fetch.result.structuredContent;
  expect(doc).toMatchObject({ ...hit, metadata: { source: "user", kind: "assertion" } });
  expect(doc.text).toContain("Nia");
  expect(hostedDocument(f.memory, f.actor, "default", f.scopes, hit.id)).toEqual(doc);
  const recall = await f.call("recall", { query: "Where is Lantern based?" }, true);
  expect(recall.result.structuredContent.results[0].text).toContain("Porto");
  const preferences = await f.call("recall", { query: "What are Mira's preferences?" });
  expect(preferences.result.structuredContent.results[0].text).toContain("short, specific updates");
  for (const { result } of [search, fetch, recall]) {
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify(result.structuredContent) }]);
    expect(JSON.stringify(result)).not.toMatch(/private excerpt|user:alex|Ivo|brain-fiction|fixture_|agent:|recorded_from/);
  }
  for (const query of ["quasar zephyr", "what and why", "%_%%", "___"]) {
    expect((await f.call("search", { query })).result.structuredContent).toEqual({ results: [] });
  }
  expect(f.store.readStamp()).toBe(stamp);
  expect(f.store.one("SELECT COUNT(*) n FROM memory_recalls").n).toBe(0);
});

test("recall bounds both wire formats and preserves ranked citations for full fetch", async () => {
  const f = fixture();
  for (const [word, unit] of [["Ivory", "界"], ["Amber", '"\\'], ["Violet", "🌱"]]) {
    const full = unit.repeat(4096 / unit.length);
    for (let n = 1; n <= 10; n++) {
      f.add(word + " " + n, "description", full);
      if (![1, 5, 10].includes(n)) continue;
      f.owner();
      const stamp = f.store.readStamp();
      const hits = (await f.call("search", { query: word })).result.structuredContent.results;
      expect(hits).toHaveLength(n);
      for (const newer of [false, true]) {
        const params = { name: "recall", arguments: { query: word }, ...(newer ? { _meta: meta } : {}) };
        const response = await f.post({ jsonrpc: "2.0", id: 3, method: "tools/call", params },
          newer ? { "MCP-Protocol-Version": modern, "Mcp-Method": "tools/call", "Mcp-Name": "recall" } : {});
        expect(response.status).toBe(200);
        const body = await response.arrayBuffer();
        expect(body.byteLength).toBeLessThanOrEqual(12 * 1024);
        const { result } = JSON.parse(new TextDecoder().decode(body));
        const rows = result.structuredContent.results;
        if (newer) {
          expect(result.resultType).toBe("complete");
          expect(result._meta["io.modelcontextprotocol/serverInfo"].name).toBe("the-atlas");
        }
        expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.length).toBeLessThanOrEqual(Math.min(n, 5));
        if (word === "Violet" && n >= 5) expect(rows.length).toBeLessThan(5);
        for (const [index, row] of rows.entries()) {
          expect(row).toMatchObject(hits[index]);
          expect(Array.from(row.text).length).toBeLessThanOrEqual(192);
          expect(row.text).toEndWith("…");
          expect(row.text).not.toMatch(/[\ud800-\udfff]/u);
          const doc = (await f.call("fetch", { id: row.id })).result.structuredContent;
          expect(doc.url).toBe(row.url);
          expect(doc.metadata).toEqual(row.metadata);
          expect(doc.text).toContain(full);
          expect(doc.text.startsWith(row.text.slice(0, -1))).toBe(true);
        }
      }
      expect(f.store.readStamp()).toBe(stamp);
    }
  }
});

test("recall counts escaped text and the RPC id before returning a result", async () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) f.add("Teal " + i, "description", "short");
  f.owner();
  const send = (id: string) => f.post({ jsonrpc: "2.0", id, method: "tools/call",
    params: { name: "recall", arguments: { query: "Teal" } } });
  const small = await send("normal");
  expect((await small.json() as any).result.structuredContent.results).toHaveLength(5);
  const id = '"'.repeat(5200);
  const tight = await send(id);
  const bytes = await tight.arrayBuffer();
  expect(bytes.byteLength).toBeLessThanOrEqual(12 * 1024);
  const reply = JSON.parse(new TextDecoder().decode(bytes));
  expect(reply.id).toBe(id);
  expect(reply.result.structuredContent.results.length).toBeGreaterThan(0);
  expect(reply.result.structuredContent.results.length).toBeLessThan(5);
  expect(JSON.parse(reply.result.content[0].text)).toEqual(reply.result.structuredContent);
  const oversized = await send("x".repeat(13000));
  expect(oversized.status).toBe(400);
  expect(await oversized.json()).toMatchObject({ id: null, error: { code: -32600 } });
});

test("connector grants, owner audience and current supporting evidence apply equally to search and direct citation reads", async () => {
  const f = fixture();
  const companion = f.add("speaker", "personal_moment", "Lantern keepsake", "agent:default", { kind: "episode" });
  const a = f.add("Lantern", "stage", "withdrawn"), b = f.add("Lantern", "stage", "ready");
  f.change(a, b, "retraction");
  const conflict = f.add("Lantern", "stage", "contested");
  f.change(conflict, b, "conflict");
  const profile = f.add("Alex", "prefers", "password=fictional-masked-value");
  f.owner();
  const guest = f.add("Guest", "mentions", "Lantern guest memory", "agent:default");
  f.scopes.push("agent:default");
  const output = await f.call("recall", { query: "Lantern" });
  expect(output.result.structuredContent.results.some((m: any) => m.id === b.id)).toBe(true);
  expect(JSON.stringify(output)).not.toMatch(/withdrawn|guest memory|keepsake|contested/);
  const hidden = [a, conflict, companion, guest, f.seed.old, f.seed.business];
  const unavailable = (await f.call("fetch", { id: "missing" })).result;
  expect(unavailable.isError).toBe(true);
  for (const m of hidden) {
    expect((await f.call("fetch", { id: m.id })).result).toEqual(unavailable);
    expect(hostedDocument(f.memory, f.actor, "default", f.scopes, m.id)).toBeUndefined();
  }
  const profileDoc = (await f.call("fetch", { id: profile.id })).result.structuredContent;
  expect(profileDoc.title).toContain("User profile");
  expect(JSON.stringify(profileDoc)).not.toMatch(/Alex|fictional-masked-value/);
  expect((await f.call("search", { query: "Orchid Studio" })).result.structuredContent.results).toHaveLength(0);
  f.event(b.event.event_id, "", f.actor, { revision: 2, operation: "delete", author_id: "alex" });
  expect((await f.call("fetch", { id: b.id })).result).toEqual(unavailable);
});

test("exact server-only graph lookups are distinct from wire fields and scope-qualified", () => {
  const f = fixture();
  const body = { agent_id: "default", scopes: f.scopes, owner_view: true, id: "untrusted", limit: 1 };
  expect(memoryGraph(f.memory, f.actor, body).edges[0]?.id).toBe(f.seed.next.id);
  expect(memoryGraph(f.memory, f.actor, body, { id: f.seed.a.id }).edges[0]?.id).toBe(f.seed.a.id);
  expect(memoryGraph(f.memory, f.actor, body, { id: f.seed.business.id }).edges).toHaveLength(0);
});

test("invalid, revoked or changed access never releases prepared content", async () => {
  const f = fixture();
  const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
  const noAuth = await f.post(ping, { Authorization: "" });
  expect(noAuth.status).toBe(401);
  expect(noAuth.headers.get("www-authenticate")).toBe(challenge);
  expect(await noAuth.text()).not.toContain("sensitive detail");
  const call = () => f.call("fetch", { id: f.seed.next.id });
  f.guards.confirm = () => { throw new ApiError(401, "revoked", "sensitive detail"); };
  const refused = await call();
  expect(refused.status).toBe(401);
  expect(refused.headers.get("www-authenticate")).toBe(challenge);
  expect(JSON.stringify(refused)).not.toMatch(/Lantern|Nia|sensitive detail/);
  f.guards.confirm = () => { f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex'", f.actor.id); };
  expect((await call()).status).toBe(409);
  expect((await call()).status).toBe(403);
  f.store.run("UPDATE credentials SET revoked_at=? WHERE id=?", now(), f.boot.credential_id);
  expect((await call()).status).toBe(401);
});

test("only the declared arguments are admitted and data cannot be written or scoped by clients", async () => {
  const f = fixture();
  const stamp = f.store.readStamp();
  for (const args of [{}, { query: "" }, { query: "q".repeat(1025) }, { query: "\ud800" }, { query: 5 },
    { query: "Lantern", scopes: ["business:alex"] }, { query: "Lantern", agent_id: "builder" },
    { query: "Lantern", speaker: "alex" }, { query: "Lantern", include_history: true }]) {
    expect((await f.call("search", args)).result.isError).toBe(true);
  }
  expect((await f.call("fetch", { id: f.seed.next.id, scopes: [] })).result.isError).toBe(true);
  for (const name of ["remember", "forget", "graph", "status", "constructor"])
    expect((await f.call(name, {})).error.code).toBe(-32602);
  expect(f.store.readStamp()).toBe(stamp);
});

test("modern per-request metadata, mirrored headers and strict HTTP framing", async () => {
  const f = fixture();
  const call = { name: "search", arguments: { query: "Lantern" } };
  for (const bad of [{ "Mcp-Name": "fetch" }, { "Mcp-Method": "ping" }, { "MCP-Protocol-Version": "2025-11-25" }]) {
    expect(await f.rpc("tools/call", call, true, bad)).toMatchObject({ status: 400, error: { code: -32020 } });
  }
  const encoded = await f.rpc("tools/call", call, true, { "Mcp-Name": "=?base64?" + btoa("search") + "?=" });
  expect(encoded.result.resultType).toBe("complete");
  expect((await f.rpc("tools/list", {}, false, { "MCP-Protocol-Version": modern })).error.code).toBe(-32602);
  expect((await f.rpc("tools/list", { _meta: meta })).error.code).toBe(-32020);
  expect(await f.rpc("custom", {}, true)).toMatchObject({ status: 404, error: { code: -32601 } });
  const unsupported = await f.rpc("tools/list", {}, false, { "MCP-Protocol-Version": "1900-01-01" });
  expect(unsupported.error.data.supported).toContain(modern);
  expect(unsupported.error.code).toBe(-32022);
  expect((await f.mcp.fetch(new Request(endpoint))).status).toBe(405);
  expect((await f.post({}, { "Content-Type": "text/plain" })).status).toBe(415);
  expect((await f.post({}, { Origin: "https://untrusted.invalid" })).status).toBe(403);
  expect((await f.post("x".repeat(65537))).status).toBe(413);
  for (const message of ["{", [], {}, { jsonrpc: "2.0", id: null, method: "ping" },
    { jsonrpc: "2.0", id: {}, method: "ping" }, { jsonrpc: "2.0", method: "tools/call" }])
    expect((await f.post(message)).status).toBe(400);
});
