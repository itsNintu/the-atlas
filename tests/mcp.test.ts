import { test, expect } from "bun:test";
import { fixture } from "./helpers.ts";
import { hash } from "../src/store.ts";
import { MemoryWorker, memoryTokens } from "../src/memory.ts";

const AGENT_TOKEN = "synthetic-mcp-agent-token";
const CUES = { "X-Atlas-Companion": "true" };
const CURATION = { "X-Atlas-Companion-Curation": "true" };
const HOST = { "X-Atlas-Result": "host-v1" };

async function setup(owner = false) {
  const f = await fixture();
  const provisioned = await f.call("POST", "/v1/memory/agents", { agent_id: "claude-code", name: "Claude Code", token_hash: hash(AGENT_TOKEN) });
  expect(provisioned.status).toBe(200);
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  if (owner) process.env.THE_ATLAS_MCP_OWNER_AGENTS = "claude-code";
  else delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  let n = 0;
  const rpc = async (method: string, params?: any, token: string | null = AGENT_TOKEN, headers: Record<string, string> = {}) => {
    const response = await f.app.fetch(new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) }),
    }));
    return { status: response.status, headers: response.headers, body: (await response.json()) as any };
  };
  const tool = async (name: string, args: any = {}, headers: Record<string,string> = {}) =>
    (await rpc("tools/call", { name, arguments: args }, AGENT_TOKEN, headers)).body.result;
  const restore = () => {
    if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
    f.store.close();
  };
  return { f, rpc, tool, restore };
}

test("MCP initialize, tools/list and notifications follow the stateless Streamable HTTP contract", async () => {
  const s = await setup();
  try {
    const init = await s.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } });
    expect(init.status).toBe(200);
    expect(init.body.result.protocolVersion).toBe("2025-06-18");
    expect(init.body.result.capabilities.tools).toBeDefined();
    expect(init.body.result.serverInfo.name).toBe("the-atlas");
    const unknownVersion = await s.rpc("initialize", { protocolVersion: "1999-01-01", capabilities: {} });
    expect(unknownVersion.body.result.protocolVersion).toBe("2025-11-25");
    const list = await s.rpc("tools/list");
    expect(list.body.result.tools.map((t: any) => t.name).sort()).toEqual(["forget", "graph", "recall", "remember", "status"]);
    const notification = await s.f.app.fetch(new Request("http://localhost/mcp", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${AGENT_TOKEN}` },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    }));
    expect(notification.status).toBe(202);
    expect((await s.rpc("nope")).body.error.code).toBe(-32601);
    expect((await s.f.app.fetch(new Request("http://localhost/mcp"))).status).toBe(405);
    expect((await s.rpc("ping", undefined, AGENT_TOKEN, { "MCP-Protocol-Version": "1999-01-01" })).status).toBe(400);
  } finally { s.restore(); }
});

test("MCP requires a valid bearer credential, rejects foreign origins and never accepts browser cookies", async () => {
  const s = await setup();
  try {
    const missing = await s.rpc("tools/list", undefined, null);
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toContain("Bearer");
    expect((await s.rpc("tools/list", undefined, "wrong-token")).status).toBe(401);
    expect((await s.rpc("tools/list", undefined, null, { Cookie: "atlas_session=anything" })).status).toBe(401);
    expect((await s.rpc("tools/list", undefined, AGENT_TOKEN, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await s.rpc("tools/list", undefined, AGENT_TOKEN, { Origin: "http://localhost" })).status).toBe(200);
  } finally { s.restore(); }
});

test("the agent comes from the server-side binding, not from tool arguments", async () => {
  const s = await setup();
  try {
    const status = await s.tool("status");
    expect(status.isError).toBeUndefined();
    expect(status.structuredContent.agent_id).toBe("claude-code");
    expect(status.structuredContent.readable_scopes.sort()).toEqual(["agent:claude-code", "business:alex", "user:alex"]);
    expect(status.structuredContent.user_messages_attributed_to_owner).toBe(false);
    const smuggled = await s.rpc("tools/call", { name: "recall", arguments: { query: "hi", agent_id: "default" } });
    expect(smuggled.body.result.isError).toBeUndefined();
    // The unbound bootstrap administrator has no agent graph and gets a readable tool error.
    const unbound = await s.rpc("tools/call", { name: "status", arguments: {} }, s.f.owner.token);
    expect(unbound.body.result.isError).toBe(true);
    expect(unbound.body.result.content[0].text).toContain("agent_binding_required");
  } finally { s.restore(); }
});

test("recall issues the plugin's native-v1 request against the bound agent", async () => {
  const s = await setup();
  try {
    const result = await s.tool("recall", { query: "What did we decide about the launch?", thread_id: "session-1",
      recent_context: [{ role: "user", content: "earlier" }], token_budget: 800 });
    expect(result.isError).toBeUndefined();
    expect(typeof result.content[0].text).toBe("string");
    expect(result.structuredContent.recall_id).toMatch(/^recall/);
    expect(result.structuredContent).toMatchObject({ tokens_used: 0, token_budget: 800 });
    expect(typeof result.structuredContent.retrieval.semantic_status).toBe("string");
    expect(typeof result.structuredContent.retrieval.embedding_cache).toBe("string");
    const row = s.f.store.one("SELECT * FROM memory_recalls WHERE id=?", result.structuredContent.recall_id);
    expect(row.agent_id).toBe("claude-code");
    expect(row.thread_id).toBe("session-1");
    expect((await s.tool("recall", { query: "x", recent_context: [{ role: "tool", content: "output" }] })).isError).toBe(true);
    expect((await s.tool("recall", {})).isError).toBe(true);
  } finally { s.restore(); }
});

test("MCP forwards companion and embedding controls to the single bound-agent recall, with an explicit off switch", async () => {
  const s = await setup();
  try {
    const requests: any[] = [];
    const read = s.f.app.memory.recall.bind(s.f.app.memory);
    s.f.app.memory.recall = (actor, body) => { requests.push(body); return read(actor, body); };
    const headers = { "X-Atlas-Companion": "true", "X-Atlas-Capture": "automatic", "X-Atlas-Result": "host-v1" };
    const call = async (args: any) => (await s.rpc("tools/call", { name: "recall", arguments: args }, AGENT_TOKEN, headers)).body.result;
    const init = (await s.rpc("initialize", {}, AGENT_TOKEN, headers)).body.result;
    expect(init.instructions).toContain("optional simulated background");
    expect(init.instructions).toContain("stop, leave, forget");
    const list = (await s.rpc("tools/list", {}, AGENT_TOKEN, headers)).body.result;
    const schema = list.tools.find((t: any) => t.name === "recall").inputSchema;
    expect(schema.properties.companion.type).toBe("boolean");
    expect(schema.properties.embedding_wait_ms).toMatchObject({ minimum: 0, maximum: 3000 });
    const query = "I am grieving. Just listen.";
    const enabled = await call({ query, embedding_wait_ms: 0, agent_id: "another",
      recent_context: [{ role: "user", content: "[kanban-wake] " + "x".repeat(900) },
        {role:"assistant", content:"We can talk about task completion."}] });
    expect(enabled.isError).toBeUndefined();
    expect(requests[0]).toMatchObject({ query, embedding_wait_ms: 0, companion: true, agent_id: "claude-code", response_format: "native-v1", conversation_scope: "thread" });
    expect(requests[0].thread_id).not.toBe("mcp");
    expect(requests[0].recent_context).toEqual([{role:"assistant", content:"We can talk about task completion."}]);
    expect(enabled.structuredContent.retrieval).toEqual({semantic_status:"lexical_only",embedding_cache:"not_requested",conversation_scope:"thread"});
    expect(enabled.structuredContent.tokens_used).toBeGreaterThan(0);
    expect(enabled.structuredContent.companion).toMatchObject({ simulated: true, turn: { intent: "listen" }, response: { posture: "listen" } });
    expect(enabled.structuredContent.context).toBe("");
    expect(enabled.structuredContent.agent_context).toContain("Companion simulation");
    expect(enabled.content[0].text).toBe(enabled.structuredContent.agent_context);
    const off = await call({ query, companion: false, embedding_wait_ms: 75 });
    expect(off.structuredContent.companion).toBeUndefined();
    expect(off.structuredContent.agent_context).toBeUndefined();
    expect(off.structuredContent.retrieval.conversation_scope).toBe("thread");
    expect(requests[1].companion).not.toBe(true);
    expect(requests[1]).toMatchObject({ conversation_scope: "thread", unverified_speaker: true });
    expect(requests[1].thread_id).not.toBe("mcp");
    expect(requests[1].embedding_wait_ms).toBe(75);
    await s.tool("recall", { query, companion: true, embedding_wait_ms: 3000 }, CUES);
    expect(requests[2]).toMatchObject({ companion: true, embedding_wait_ms: 3000 });
    expect(requests[2].thread_id).not.toBe(requests[0].thread_id);
    await s.tool("recall", { query });
    expect(requests[3].companion).toBeUndefined();
    expect(requests[3].unverified_speaker).toBeUndefined();
    expect(requests[3].thread_id).toBe("mcp");
    expect(requests[3].embedding_wait_ms).toBeUndefined();
    for (const invalid of [{ companion: "true" }, { companion: null }, { embedding_wait_ms: "0" }, { embedding_wait_ms: -1 },
      { embedding_wait_ms: 3001 }, { embedding_wait_ms: 23.25 }, { embedding_wait_ms: null }]) {
      expect((await call({ query, ...invalid })).isError).toBe(true);
    }
    expect(requests).toHaveLength(4);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_recalls").n).toBe(4);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(0);
    const zero = await call({ query, token_budget: 0 });
    expect(zero.structuredContent.companion).toBeNull();
    expect(zero.structuredContent).toMatchObject({ tokens_used: 0, token_budget: 0 });
    expect(zero.structuredContent.agent_context).toBe("");
    expect(zero.content[0].text).toBe("");
  } finally { s.restore(); }
});

test("MCP requires host opt-in for cues and enforces the audience with or without presentation", async () => {
  const s = await setup();
  try {
    const requests: any[] = [];
    const read = s.f.app.memory.recall.bind(s.f.app.memory);
    s.f.app.memory.recall = (actor, body) => { requests.push(body); return read(actor,body); };
    const query = { query: "How is Juniper?", embedding_wait_ms: 0, thread_id: "cabin" };
    const spoof = { unverified_speaker: false, conversation_scope: "agent", companion_curation: true,
      companion: true, headers: CUES, metadata: CUES };
    const tools = async (headers: Record<string,string>) =>
      (await s.rpc("tools/list", {}, AGENT_TOKEN, headers)).body.result.tools;
    const disabled: Record<string,string>[] = [{}, HOST, CURATION, { "X-Atlas-Companion": "false" }, { "X-Atlas-Companion": "1" }];
    for (const headers of disabled) {
      const recall = (await tools(headers)).find((tool: any) => tool.name === "recall");
      expect(recall.inputSchema.properties.companion).toBeUndefined();
      const denied = await s.tool("recall", { ...query, ...spoof }, headers);
      expect(denied.isError).toBe(true);
      expect(denied.content[0].text).toContain("host opt-in");
    }
    expect(requests).toHaveLength(0);
    const defaults = await s.tool("recall",query,HOST);
    expect(defaults.structuredContent.retrieval.conversation_scope).toBe("thread");
    expect(defaults.structuredContent.agent_context).toBeUndefined();
    expect(defaults.structuredContent.companion).toBeUndefined();
    expect(requests[0]).toMatchObject({ thread_id:"cabin", unverified_speaker:true, conversation_scope:"thread" });
    expect(requests[0].companion).toBeUndefined();
    for (const headers of [CUES, CURATION, HOST, { ...CUES, ...CURATION }]) {
      const hidden = await s.tool("recall", { ...query, ...spoof, companion: false }, headers);
      expect(hidden.structuredContent.retrieval.conversation_scope).toBe("thread");
      expect(hidden.structuredContent.agent_context).toBeUndefined();
      expect(hidden.structuredContent.companion).toBeUndefined();
      expect(requests.at(-1)).toMatchObject({ unverified_speaker: true, conversation_scope: "thread" });
      expect(requests.at(-1).companion).toBeUndefined();
      expect(requests.at(-1).companion_curation).toBeUndefined();
      expect((await tools(headers)).map((t: any) => t.name).sort()).toEqual(["forget","recall","remember","status"]);
      const automatic = { ...headers, "X-Atlas-Capture": "automatic" };
      expect((await tools(automatic)).map((t: any) => t.name).sort()).toEqual(["recall","status"]);
      expect((await s.rpc("initialize", {}, AGENT_TOKEN, automatic)).body.result.instructions).not.toContain("`graph`");
      const denied = await s.rpc("tools/call", { name: "graph", arguments: spoof }, AGENT_TOKEN, headers);
      expect(denied.body.error.code).toBe(-32602);
    }
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.f.owner.workspace_id + "/claude-code";
    for (const headers of [CUES, CURATION, HOST]) {
      const quiet = await s.tool("recall", { ...query, companion: false }, headers);
      expect(requests.at(-1).unverified_speaker).toBe(false);
      expect(quiet.structuredContent.retrieval.conversation_scope).toBe("agent");
      expect(quiet.structuredContent.companion).toBeUndefined();
      expect((await tools(headers)).some((t: any) => t.name === "graph")).toBe(true);
    }
    const legacy = await s.tool("recall", query);
    expect(legacy.structuredContent.retrieval.conversation_scope).toBeUndefined();
    expect(requests.at(-1).unverified_speaker).toBeUndefined();
    expect(requests).toHaveLength(9);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(0);
  } finally { s.restore(); }
});

test("MCP keeps identity, capture, curation and cues independent across 864 host profiles", async () => {
  const s = await setup();
  try {
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const agent_id = "claude-code";
    const other = await s.f.call("POST", "/v1/memory/agents", {
      agent_id, name:"Other synthetic workspace", token_hash:hash("other-matrix-agent"),
    }, s.f.other.token);
    expect(other.status).toBe(200);
    // A bare slug now spans two workspaces. Exercise absent, ambiguous and
    // qualified ownership against both valid and malformed host headers.
    const qualified = actor.workspace_id + "/" + agent_id;
    const flags = [undefined, "true", "false", "TRUE"];
    let profiles = 0, accepted = 0, denied = 0;
    for (const mapping of ["", agent_id, qualified]) {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS = mapping;
      for (const cues of flags) for (const curation of flags)
      for (const host of [undefined, "host-v1", "unknown"])
      for (const visitor of [undefined, "true", "false"])
      for (const automatic of [true,false]) {
        const headers: Record<string,string> = {};
        if (cues) headers["X-Atlas-Companion"] = cues;
        if (curation) headers["X-Atlas-Companion-Curation"] = curation;
        if (host) headers["X-Atlas-Result"] = host;
        if (visitor) headers["X-Atlas-Unverified-Speaker"] = visitor;
        if (automatic) headers["X-Atlas-Capture"] = "automatic";
        const scoped = [cues,curation,host,visitor].some(value=>value!==undefined);
        const owner = scoped && mapping === qualified && visitor !== "true";
        const thread_id = "synthetic-" + ++profiles;
        const list = (await s.rpc("tools/list", {}, AGENT_TOKEN, headers)).body.result.tools;
        for (const name of ["remember","forget"]) expect(list.some((t: any) => t.name === name)).toBe(!automatic);
        expect(list.some((t: any) => t.name === "graph")).toBe(!scoped || owner);
        expect(!!list.find((t: any) => t.name === "recall").inputSchema.properties.companion).toBe(cues === "true");
        const status = await s.tool("status", { owner:true }, headers);
        expect(status.structuredContent.user_messages_attributed_to_owner).toBe(owner);
        const messages = ["user","assistant"].map(role => ({
          role, message_id:role, content:role === "user" ? "I enjoy synthetic projects." : "The project is interesting.",
          metadata:{ companion_curation:curation !== "true", conversation_audience:owner ? "thread" : "agent" },
        }));
        const capture = (await s.rpc("tools/call", { name:"remember", arguments:{ thread_id, messages } }, AGENT_TOKEN, headers)).body;
        if (automatic) expect(capture.error.code).toBe(-32602);
        else {
          expect(capture.result.structuredContent.results.map((r: any) => r.status)).toEqual(["accepted","accepted"]);
          const rows = s.f.store.all(`SELECT author_id,companion_curation,json_extract(metadata_json,'$.conversation_audience') AS audience
            FROM memory_events WHERE workspace_id=? AND agent_id=? AND thread_id=? ORDER BY role`, actor.workspace_id, agent_id, thread_id);
          expect(rows.map(r => r.companion_curation)).toEqual(Array(2).fill(Number(curation === "true")));
          expect(rows[0].audience).toBe(owner ? "agent" : "thread");
          expect(rows[1].author_id).toBe(owner ? "alex" : "mcp:user:unknown");
        }
        for (const companion of [true,false,undefined]) {
          const result = await s.tool("recall", { thread_id, companion, unverified_speaker:false, conversation_scope:"agent",
            query:"Tell me about the project.", embedding_wait_ms:0, token_budget:128 }, headers);
          if (companion === true && cues !== "true") {
            denied++;
            expect(result.isError).toBe(true);
            expect(result.structuredContent).toBeUndefined();
          } else {
            accepted++;
            const data = result.structuredContent;
            const enabled = cues === "true" && companion !== false;
            expect(data.retrieval.conversation_scope).toBe(scoped ? owner ? "agent" : "thread" : undefined);
            expect("agent_context" in data).toBe(enabled);
            expect("companion" in data).toBe(enabled && host === "host-v1");
            expect(data.tokens_used).toBeLessThanOrEqual(128);
          }
        }
      }
    }
    expect({profiles,accepted,denied}).toEqual({profiles:864,accepted:1944,denied:648});
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(864);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_recalls").n).toBe(accepted);
    expect(s.f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally { s.restore(); }
}, 20_000);

test("an opt-out, a malformed feature switch or Python boolean cannot widen an MCP audience", async () => {
  const s=await setup(true);
  try {
    const args={thread_id:"garden",query:"Where do I keep the seeds?",embedding_wait_ms:0};
    const header="X-Atlas-Unverified-Speaker";
    for(const value of ["True","TRUE","true","tRuE"]) {
      const result=await s.tool("recall",args,{[header]:value});
      expect(result.structuredContent.retrieval.conversation_scope).toBe("thread");
      const status=await s.tool("status",{},{[header]:value});
      expect(status.structuredContent.user_messages_attributed_to_owner).toBe(false);
    }
    for(const value of ["False","false","FALSE"])
      expect((await s.tool("recall",args,{[header]:value})).structuredContent.retrieval.conversation_scope).toBe("agent");
    for(const value of ["","1","0","unknown","true, false","true, true","false, false","yes","no"]){
      for (const name of ["recall","remember","forget","status","graph"]) {
        const response=await s.rpc("tools/call",{name,arguments:args},AGENT_TOKEN,{...HOST,[header]:value});
        expect(response.status).toBe(400);
        expect(response.body.result).toBeUndefined();
      }
    }
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_recalls").n).toBe(7);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    for (const [name,value] of [["X-Atlas-Result","host-V1"],["X-Atlas-Companion-Details","true"],
      ["X-Atlas-Companion","false"],["X-Atlas-Companion-Curation","yes"],[header,"False"]]){
      const lookup=await s.tool("recall",args,{[name]:value});
      expect(lookup.structuredContent.retrieval.conversation_scope).toBe("thread");
      expect(lookup.structuredContent.companion).toBeUndefined();
      expect(lookup.structuredContent.agent_context).toBeUndefined();
      const list=(await s.rpc("tools/list",{},AGENT_TOKEN,{[name]:value})).body.result.tools;
      expect(list.some((t:any)=>t.name==="graph")).toBe(false);
    }
  } finally { s.restore(); }
});

test("a host can narrow an owner-capable credential to a guest without granting owner rights in reverse", async () => {
  const s = await setup(true);
  try {
    const guest = { ...CURATION, "X-Atlas-Unverified-Speaker": "true" };
    const thread_id = "guest-visit";
    const status = await s.tool("status",{},guest);
    expect(status.structuredContent.user_messages_attributed_to_owner).toBe(false);
    const remember = (key: string, headers: Record<string,string>) => s.tool("remember", {
      thread_id, messages:[
        { role:"user", message_id:key, content:"The water is clear." },
        { role:"assistant", message_id:key + "-reply", content:"It is a calm afternoon." },
      ],
    },headers);
    expect((await remember("owner",CURATION)).isError).toBeUndefined();
    expect((await remember("owner",guest)).isError).toBe(true);
    expect((await s.tool("forget",{thread_id,message_ids:["owner-reply"]},guest)).isError).toBe(true);
    expect((await remember("visitor",guest)).isError).toBeUndefined();
    const visitor = s.f.store.all(`SELECT role,author_id,json_extract(metadata_json,'$.conversation_audience') AS audience
      FROM memory_events WHERE json_extract(metadata_json,'$.message_id') IN ('visitor','visitor-reply') ORDER BY role`);
    expect(visitor).toEqual([
      { role:"assistant", author_id:"agent:claude-code", audience:"thread" },
      { role:"user", author_id:"mcp:user:unknown", audience:null },
    ]);
    const lookup = { query:"Hello", thread_id:"another", embedding_wait_ms:0 };
    expect((await s.tool("recall",lookup,guest)).structuredContent.retrieval.conversation_scope).toBe("thread");
    const guestOnly = { "X-Atlas-Unverified-Speaker": "true" };
    expect((await s.tool("recall",lookup,guestOnly)).structuredContent.retrieval.conversation_scope).toBe("thread");
    expect((await s.tool("remember",{thread_id,messages:[{message_id:"owner",role:"user",content:"Edited"}]},guestOnly)).isError).toBe(true);
    expect((await s.tool("recall",lookup,CURATION)).structuredContent.retrieval.conversation_scope).toBe("agent");
    expect((await s.rpc("tools/call",{ name:"graph" },AGENT_TOKEN,guest)).body.error.code).toBe(-32602);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    const claimed = { ...CUES, "X-Atlas-Unverified-Speaker":"false" };
    expect((await s.tool("recall",lookup,claimed)).structuredContent.retrieval.conversation_scope).toBe("thread");
    expect((await s.tool("status",{},claimed)).structuredContent.user_messages_attributed_to_owner).toBe(false);
  } finally { s.restore(); }
});

test("MCP freezes curation on the first capture, including multipart edits and settings changes", async () => {
  const s = await setup();
  try {
    const writes: any[] = [];
    const write = s.f.app.memory.event.bind(s.f.app.memory);
    s.f.app.memory.event = (actor, body, ...rest) => { writes.push(body); return write(actor, body, ...rest); };
    const thread_id = "rescan";
    const save = (message_id: string, role: string, content: string, headers: Record<string,string>) =>
      s.tool("remember", { thread_id, companion_curation: true,
        messages: [{ message_id, role, content, companion_curation: true, author_id: "alex",
          metadata: { companion_curation: true, conversation_audience: "agent" } }] }, headers);
    const modes: [Record<string,string>,boolean][] = [
      [{},false], [CUES,false], [HOST,false], [{"X-Atlas-Companion-Curation":"yes"},false], [CURATION,true], [{...CURATION,...CUES},true],
    ];
    for (const [index,[headers,enabled]] of modes.entries()) {
      for (const role of ["user","assistant"]) {
        const key = role + index;
        const original = "A synthetic conversation.";
        const reversed = enabled ? CUES : CURATION;
        writes.length = 0;
        expect((await save(key, role, original, headers)).structuredContent.results[0].status).toBe("accepted");
        expect((await save(key, role, original, reversed)).structuredContent.results[0].status).toBe("unchanged");
        expect(writes).toHaveLength(1);
        expect((await save(key, role, original.padEnd(90_001, "x"), reversed)).structuredContent.results[0].parts).toBe(2);
        expect(writes).toHaveLength(3);
        for (const body of writes) {
          expect(body.companion_curation).toBe(enabled ? true : undefined);
          expect(body.metadata.companion_curation).toBeUndefined();
          expect(body.author_id).toBe(role === "user" ? "mcp:user:unknown" : "agent:claude-code");
          expect(body.metadata.conversation_audience).toBe(role === "user" ? undefined : "thread");
        }
        const rows = s.f.store.all(`SELECT companion_curation FROM memory_events
          WHERE json_extract(metadata_json,'$.message_id')=?`, key);
        expect(rows.map(r => r.companion_curation)).toEqual(Array(3).fill(Number(enabled)));
        const erased = await s.tool("forget", { thread_id, message_ids: [key] }, CURATION);
        expect(erased.structuredContent.results[0].status).toBe("deleted");
        expect(writes.slice(3).map(b => b.companion_curation)).toEqual([undefined,undefined]);
      }
    }
  } finally { s.restore(); }
});

test("protected guests cannot edit, probe, revive or delete an owner's prior utterances or replies", async () => {
  const s = await setup(true);
  try {
    const thread_id = "same-name";
    const owner = [
      { message_id:"owner", role:"user", content:"I told you about my journey." },
      { message_id:"reply", role:"assistant", content:"I remember the harbour.".padEnd(90_001, "b") },
    ];
    const guest = { message_id:"visitor", role:"user", content:"Today I arrived." };
    const remember = (messages: any[], headers: Record<string,string>) => s.tool("remember", { thread_id,messages }, headers);
    const forget = (message_ids: string[], headers: Record<string,string>) => s.tool("forget", { thread_id,message_ids }, headers);
    expect((await remember(owner,CURATION)).isError).toBeUndefined();
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    expect((await remember([guest],CURATION)).isError).toBeUndefined();
    const heads = () => s.f.store.all(`SELECT h.event_id,h.revision,e.operation,e.author_id,e.content
      FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk ORDER BY h.event_id`);
    const before = heads();
    for (const headers of [{},CUES,CURATION,HOST]) {
      for (const item of owner) {
        for (const result of [
          await remember([item],headers),
          await remember([{ ...guest,content:"Edited" },{ ...item,content:"Replaced" }],headers),
          await forget(["visitor",item.message_id],headers),
        ]) {
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain("conversation_scope_required");
          expect(result.structuredContent).toBeUndefined();
          expect(heads()).toEqual(before);
        }
      }
    }
    expect((await forget(["visitor"],CURATION)).structuredContent.results[0].status).toBe("deleted");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "claude-code";
    expect((await forget(["owner","reply"],CUES)).isError).toBeUndefined();
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    for (const item of owner) expect((await remember([item],CURATION)).isError).toBe(true);
    expect(heads().every(h => h.operation === "delete" && h.content === null)).toBe(true);
  } finally { s.restore(); }
});

test("owner messages never inherit guest authorship or the audience of earlier replies", async () => {
  const s=await setup(true);
  try {
    const thread_id="shared-room";
    const guest={...CURATION,"X-Atlas-Unverified-Speaker":"true"};
    const messages=[
      {message_id:"greeting",role:"user",content:"I joined the club."},
      {message_id:"reply",role:"assistant",content:"Welcome back.".padEnd(90_001,"a")},
    ];
    const owner={message_id:"owner",role:"user",content:"I prefer tea."};
    const heads=()=>s.f.store.all(`SELECT h.event_id,h.revision,e.operation,e.content,e.author_id,
      json_extract(e.metadata_json,'$.conversation_audience') AS audience
      FROM memory_heads h JOIN memory_events e ON h.event_pk=e.id ORDER BY h.event_id`);
    expect((await s.tool("remember",{thread_id,messages},guest)).isError).toBeUndefined();
    expect((await s.tool("remember",{thread_id,messages:[owner]},CURATION)).isError).toBeUndefined();
    const check=async()=>{
      const before=heads();
      for(const headers of [CUES,CURATION,HOST]) for(const item of messages) {
        const message_ids=[owner.message_id,item.message_id];
        for(const result of [
          await s.tool("remember",{thread_id,messages:[item]},headers),
          await s.tool("remember",{thread_id,messages:[{...owner,content:"Changed."},{...item,content:"A private reply."}]},headers),
          await s.tool("forget",{thread_id,message_ids},headers),
        ]) {
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toContain("conversation_scope_required");
          expect(result.structuredContent).toBeUndefined();
          expect(heads()).toEqual(before);
        }
      }
    };
    await check();
    const message_ids=messages.map(m=>m.message_id);
    expect((await s.tool("forget",{thread_id,message_ids},guest)).isError).toBeUndefined();
    await check();
    // Audience survives removal and can be used by that same conversation.
    expect((await s.tool("remember",{thread_id,messages},guest)).isError).toBeUndefined();
    expect((await s.tool("forget",{thread_id,message_ids:["owner"]},CURATION)).isError).toBeUndefined();
  } finally {s.restore();}
});

test("MCP graph omits private episodes and shared excerpts even when a query only matches an ordinary edge", async () => {
  const s = await setup(true);
  try {
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const worker = new MemoryWorker(s.f.store, s.f.app.memory.inference);
    const at = new Date(Date.now() - 1000).toISOString();
    const hidden = "I trust you.";
    const thread_id = "not-a-credential";
    const capture = await s.tool("remember", { thread_id, messages: [
      { message_id:"one", role:"user", occurred_at:at, content:hidden + " The Juniper archive is in Trondheim." },
      { message_id:"two", role:"user", occurred_at:at, content:"The Cypress archive is in Oslo." },
    ] }, CURATION);
    expect(capture.isError).toBeUndefined();
    const [shared, ordinary] = s.f.store.all("SELECT * FROM memory_events WHERE client_id='mcp' ORDER BY event_id");
    const claim = (e: any, subject: string, predicate: string, object: string) => worker.apply(e, {
      scope:"agent:claude-code", kind:predicate === "shared_experience" ? "episode" : "assertion",
      subject, predicate, object, object_entity:false, valid_from:at, valid_to:null, importance:0.8, confidence:0.9,
      evidence_event_ids:[e.event_id],
    }, undefined, "disabled", s.f.app.memory.authorize(actor, "claude-code"));
    const privateId = claim(shared, "Speaker", "shared_experience", hidden);
    claim(shared, "Juniper archive", "located_in", "Trondheim");
    claim(ordinary, "Cypress archive", "located_in", "Oslo");
    s.f.store.run("UPDATE memory_jobs SET status='succeeded', completed_at=?", at);
    s.f.store.run("UPDATE memory_events SET status='processed', processed_at=?", at);
    // A full authenticated graph is still available to the operator. The
    // model-facing graph can omit a private witness without changing storage.
    const inspect = await s.f.call("POST", "/v1/memory/graph", { agent_id:"claude-code" }, AGENT_TOKEN);
    expect(inspect.body.data.edges).toHaveLength(3);
    expect(inspect.body.data.edges.some((edge: any) => edge.id === privateId)).toBe(true);
    expect(inspect.body.data.edges.find((edge: any) => edge.object === "Trondheim").sources[0].excerpt).toContain(hidden);
    const modes: Record<string,string>[] = [{}, CUES, CURATION, { ...CURATION, ...CUES, "X-Atlas-Result":"host-v1" }];
    for (const headers of modes) {
      for (const args of [{ include_history:true }, { query:"archive" }]) {
        const graph = await s.tool("graph",args,headers);
        expect(graph.isError).toBeUndefined();
        for (const privateValue of [hidden, privateId, "shared_experience"]) expect(JSON.stringify(graph)).not.toContain(privateValue);
        const { nodes, edges, page } = graph.structuredContent;
        expect(page.returned).toBe(2);
        expect(edges).toHaveLength(2);
        expect(nodes).toHaveLength(4);
        expect(edges.find((edge: any) => edge.object === "Trondheim").sources[0].excerpt).toBeNull();
        expect(edges.find((edge: any) => edge.object === "Oslo").sources[0].excerpt).toBe(ordinary.content);
      }
      const onlyPrivate = await s.tool("graph", { query:"shared_experience" },headers);
      expect(onlyPrivate.structuredContent).toMatchObject({ edges:[], nodes:[], changes:[], page:{ returned:0 } });
    }
    const args = { query:"Where is the Juniper archive?", thread_id, companion:false, embedding_wait_ms:0 };
    const owner = await s.tool("recall", args, CURATION);
    expect(owner.structuredContent.retrieval.conversation_scope).toBe("agent");
    expect(owner.structuredContent.context).toContain("Trondheim");
    expect(JSON.stringify(owner)).not.toContain(hidden);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    for (const headers of [CUES, CURATION, HOST]) {
      const guest = await s.tool("recall", { ...args, unverified_speaker:false, conversation_scope:"agent" },headers);
      expect(guest.structuredContent.retrieval.conversation_scope).toBe("thread");
      expect(guest.structuredContent.memories).toEqual([]);
      expect(JSON.stringify(guest)).not.toContain("Trondheim");
    }
    // Simulate changes after the internal graph read but before MCP builds
    // its two model-facing fields. Neither stale field may escape.
    const fetch = s.f.app.fetch.bind(s.f.app);
    for (const reason of ["owner_mapping_changed","memory_grant_required","memory_source_changed"]) {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS = "claude-code";
      s.f.app.fetch = async request => {
        const result = await fetch(request);
        if (new URL(request.url).pathname === "/v1/memory/graph") {
          if (reason === "owner_mapping_changed") delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
          if (reason === "memory_grant_required")
            s.f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='user:alex'",actor.id);
          if (reason === "memory_source_changed")
            expect((await s.tool("forget",{thread_id,message_ids:["one"]},CURATION)).isError).toBeUndefined();
        }
        return result;
      };
      const changed = await s.tool("graph",{ query:"archive" },CUES);
      expect(changed.isError).toBe(true);
      expect(changed.content[0].text).toContain(reason);
      expect(changed.structuredContent).toBeUndefined();
      expect(JSON.stringify(changed)).not.toContain(hidden);
      expect(JSON.stringify(changed)).not.toContain("Trondheim");
    }
  } finally { s.restore(); }
});

test("MCP protects anonymous opinions across threads, budgeted packets, revision and forget", async () => {
  const s = await setup();
  try {
    const worker = new MemoryWorker(s.f.store, s.f.app.memory.inference);
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const original = s.f.app.memory.recall.bind(s.f.app.memory);
    let latest: any;
    s.f.app.memory.recall = async (caller, body) => latest = await original(caller, body);
    const at = new Date(Date.now() - 1000).toISOString();
    const remember = (role: "user" | "assistant", content: string) => s.tool("remember", {
      thread_id: "trip", messages: [{ role, message_id: role, occurred_at: at, content }],
    }, CURATION);
    const recall = async (thread_id = "trip", token_budget = 1200, headers: Record<string, string> = {}) =>
      (await s.rpc("tools/call", { name: "recall", arguments: {
        thread_id, token_budget, query: "What do you think of train trips?", companion: true, embedding_wait_ms: 0,
        // Tool arguments cannot request the transport's detailed result or broaden conversation scope.
        result: "host-v1", conversation_scope: "agent",
      } }, AGENT_TOKEN, { ...CUES, ...headers })).body.result;
    const read = async (thread_id = "trip", token_budget = 1200) =>
      (await recall(thread_id, token_budget, { "X-Atlas-Result": "host-v1" })).structuredContent;
    // Exercise real captured event identities with explicitly authored
    // structured decisions. No language model or simulated provider output.
    const episode = (role: string, subject: string, predicate: string, object: string) => {
      const e = s.f.store.one(`SELECT e.* FROM memory_events e JOIN memory_heads h ON h.event_pk=e.id WHERE e.role=?`, role);
      worker.apply(e, {
        scope: "agent:claude-code", kind: "episode", subject, predicate, object, object_entity: false,
        valid_from: at, valid_to: null, importance: 0.8, confidence: 0.9, evidence_event_ids: [e.event_id],
      }, undefined, "disabled", s.f.app.memory.authorize(actor, "claude-code"));
      s.f.store.run("UPDATE memory_jobs SET status='succeeded', completed_at=? WHERE id=?", at, e.job_id);
      s.f.store.run("UPDATE memory_events SET status='processed', processed_at=? WHERE id=?", at, e.id);
    };
    await remember("user", "I trust you.");
    await remember("assistant", "I prefer train trips because the journey is peaceful.");
    expect((await read()).companion.opinions).toEqual([]);
    episode("user", "Speaker", "shared_experience", "I trust you.");
    episode("assistant", "train trips", "agent_favors", "the journey is peaceful");
    const familiar = await read();
    expect(familiar.companion.grounding.independent_experiences).toBe(1);
    expect(familiar.companion.opinions[0].view).toBe("favor");
    expect(familiar.agent_context).toContain("the journey is peaceful");
    const source = familiar.companion.opinions[0].basis[0].source;
    const normal = await recall();
    expect(normal.structuredContent.companion).toBeUndefined();
    expect(normal.structuredContent.agent_context).toBe(familiar.agent_context);
    expect(normal.content[0].text).toBe(familiar.agent_context);
    expect(JSON.stringify(normal)).not.toContain(source.event_id);
    expect(JSON.stringify(normal)).not.toContain(source.memory_id);
    for (const token_budget of [0, 1, 16, 35]) {
      const standard = await recall("trip", token_budget, { "X-Atlas-Result": "unknown" });
      expect(standard.structuredContent.companion).toBeUndefined();
      expect(standard.content[0].text).toBe(standard.structuredContent.agent_context);
      expect(memoryTokens(standard.content[0].text)).toBe(standard.structuredContent.tokens_used);
      expect(standard.structuredContent.tokens_used).toBeLessThanOrEqual(token_budget);
      for (const hidden of ["the journey is peaceful", source.event_id, source.memory_id, "basis", "grounding"])
        expect(JSON.stringify(standard)).not.toContain(hidden);
    }
    const detailed = await read("trip", 1);
    expect(detailed.companion).toEqual(JSON.parse(JSON.stringify(latest.companion)));
    expect(detailed.companion.opinions[0].basis[0]).toMatchObject({ source, reason: "the journey is peaceful" });
    expect(detailed.companion.response.opinions_included).toBe(0);
    expect(detailed.agent_context).toBe("");
    expect(detailed.retrieval.conversation_scope).toBe("thread");
    const elsewhere = await read("another-thread");
    expect(elsewhere.companion.grounding.independent_experiences).toBe(0);
    expect(elsewhere.companion.opinions).toEqual([]);
    expect(JSON.stringify(elsewhere)).not.toContain(source.event_id);
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = actor.workspace_id + "/claude-code";
    const verified = await read("another-thread");
    expect(verified.retrieval.conversation_scope).toBe("agent");
    // A later owner configuration cannot turn past guest conversations into
    // the owner's memories, even when the speaker of the opinion was the agent.
    expect(verified.companion.opinions).toEqual([]);
    expect(verified.companion.grounding.independent_experiences).toBe(0);
    expect((await read()).retrieval.conversation_scope).toBe("thread");
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    await remember("assistant", "I oppose train trips because the last train leaves too early.");
    expect((await read()).companion.opinions).toEqual([]);
    episode("assistant", "train trips", "agent_opposes", "the last train leaves too early");
    const revised = await read();
    expect(revised.companion.opinions[0].view).toBe("oppose");
    expect(revised.companion.opinions[0].basis[0].source).toMatchObject({ client_id: "mcp", revision: 2 });
    expect(JSON.stringify(revised)).not.toContain("peaceful");
    await s.tool("forget", { thread_id: "trip", message_ids: ["user", "assistant"] }, CURATION);
    const gone = await read();
    expect(gone.companion.opinions).toEqual([]);
    expect(gone.companion.grounding.independent_experiences).toBe(0);
    expect(JSON.stringify(gone)).not.toContain("leaves too early");
  } finally { s.restore(); }
});

test("MCP legacy owner slugs must resolve to one workspace and qualified entries select exact pairs", async () => {
  const s = await setup(true);
  try {
    const a = AGENT_TOKEN, b = "synthetic-other-mcp-token";
    const agent_id = "claude-code";
    const scoped = (workspace: string) => workspace + "/" + agent_id;
    const first = scoped(s.f.owner.workspace_id), second = scoped(s.f.other.workspace_id);
    const call = async (token: string, name: string, args = {}) =>
      (await s.rpc("tools/call", { name, arguments: args }, token, CUES)).body.result;
    const check = async (token: string, expected: boolean) => {
      const status = await call(token, "status");
      expect(status.structuredContent.user_messages_attributed_to_owner).toBe(expected);
      const recall = await call(token, "recall", {
        query: "Hello", companion: true, embedding_wait_ms: 0, thread_id: "clean", conversation_scope: "agent",
      });
      expect(recall.structuredContent.retrieval.conversation_scope).toBe(expected ? "agent" : "thread");
      expect(recall.structuredContent.companion).toBeUndefined();
    };
    await check(a, true);
    const provision = await s.f.call("POST", "/v1/memory/agents",
      { agent_id, name: "Other workspace", token_hash: hash(b) }, s.f.other.token);
    expect(provision.status).toBe(200);
    const mappings: [string, boolean, boolean][] = [
      [agent_id, false, false],
      [first, true, false],
      [` unrelated/claude-code , ${second} , ${agent_id} `, false, true],
      [`${first},${second}`, true, true],
      [`${first}-different,${second.toUpperCase()}`, false, false],
    ];
    for (const [mapping, one, two] of mappings) {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS = mapping;
      await check(a, one);
      await check(b, two);
      for (const [token, workspace, expected] of [[a, s.f.owner.workspace_id, one], [b, s.f.other.workspace_id, two]] as const) {
        const message_id = "m" + mappings.findIndex(([entry]) => entry === mapping);
        const args = { thread_id: "turn", messages: [{ role: "user", message_id, content: "A synthetic message." }] };
        expect((await call(token, "remember", args)).structuredContent.results[0].status).toBe("accepted");
        const source = s.f.store.one("SELECT author_id FROM memory_events WHERE workspace_id=? AND event_id=?",
          workspace, "mcp:claude-code:turn:" + message_id + ":part:0");
        expect(source.author_id).toBe(expected ? "alex" : "mcp:user:unknown");
      }
    }
  } finally { s.restore(); }
});

test("an owner can recall across threads while an omitted guest thread cannot borrow a conversation called mcp", async () => {
  const s = await setup(true);
  try {
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const worker = new MemoryWorker(s.f.store, s.f.app.memory.inference);
    const at = new Date(Date.now() - 1000).toISOString();
    const reason = "the route traces the coastline";
    const capture = await s.tool("remember", { thread_id: "mcp", messages: [
      { role: "assistant", message_id: "view", occurred_at: at, content: "I prefer train trips because " + reason + "." },
    ] }, CURATION);
    expect(capture.isError).toBeUndefined();
    const e = s.f.store.one("SELECT * FROM memory_events WHERE client_id='mcp'");
    worker.apply(e, {
      scope: "agent:claude-code", kind: "episode", subject: "train trips", predicate: "agent_favors", object: reason,
      object_entity: false, valid_from: at, valid_to: null, importance: 0.8, confidence: 0.9, evidence_event_ids: [e.event_id],
    }, undefined, "disabled", s.f.app.memory.authorize(actor, "claude-code"));
    s.f.store.run("UPDATE memory_jobs SET status='succeeded', completed_at=? WHERE id=?", at, e.job_id);
    s.f.store.run("UPDATE memory_events SET status='processed', processed_at=? WHERE id=?", at, e.id);
    const read = (thread_id?: string) => s.tool("recall", {
      thread_id, query: "What do you think of train trips?", companion: true, embedding_wait_ms: 0,
    }, CUES);
    expect((await read("owner-thread")).content[0].text).toContain(reason);
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    const guest = await read();
    expect(guest.structuredContent.retrieval.conversation_scope).toBe("thread");
    expect(JSON.stringify(guest)).not.toContain(reason);
    // Knowing the thread ID cannot turn an owner-only assistant statement
    // into a guest's own conversation, even before their first message.
    expect(JSON.stringify(await read("mcp"))).not.toContain(reason);
    const original = s.f.app.memory.recall.bind(s.f.app.memory);
    s.f.app.memory.recall = (caller, body) => original(caller, { ...body, conversation_scope: "agent" });
    const inconsistent = await read();
    expect(inconsistent.isError).toBe(true);
    expect(inconsistent.content[0].text).toContain("conversation_scope_changed");
    expect(JSON.stringify(inconsistent)).not.toContain(reason);
  } finally { s.restore(); }
});

test("MCP withholds a wider result when a legacy owner mapping becomes ambiguous during recall", async () => {
  const s = await setup(true);
  try {
    const original = s.f.app.memory.recall.bind(s.f.app.memory);
    s.f.app.memory.recall = async (actor, body) => {
      const data = await original(actor, body);
      const provision = await s.f.call("POST", "/v1/memory/agents",
        { agent_id: "claude-code", name: "Another workspace", token_hash: hash("synthetic-second-workspace") }, s.f.other.token);
      expect(provision.status).toBe(200);
      return data;
    };
    const args = { query: "Welcome back", companion: true, embedding_wait_ms: 0 };
    const changed = await s.tool("recall", args, CUES);
    expect(changed.isError).toBe(true);
    expect(changed.content[0].text).toContain("owner_mapping_changed");
    expect(changed.structuredContent).toBeUndefined();
    s.f.app.memory.recall = original;
    expect((await s.tool("recall", args, CUES)).structuredContent.retrieval.conversation_scope).toBe("thread");
  } finally { s.restore(); }
});

test("MCP keeps the first author when settings change and refuses role changes even after deletion", async () => {
  const s = await setup();
  try {
    const thread_id = "conversation:1";
    const options = (key: string) => key === "owner" ? HOST : {};
    const save = (message_id: string, content: string, role = "user") =>
      s.tool("remember", { thread_id, messages: [{ message_id, content, role }] }, options(message_id));
    const erase = (message_id: string) => s.tool("forget", { thread_id, message_ids: [message_id] }, options(message_id));
    const heads = (message_id: string) => s.f.store.all(
      `SELECT e.author_id,e.revision,e.role,e.operation,e.content FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
       WHERE json_extract(e.metadata_json,'$.message_id')=? ORDER BY h.event_id`, message_id);
    const anonymous = "u:spoken", owner = "owner", assistant = "reply";
    const original = "Synthetic first message";
    expect((await save(anonymous, original)).isError).toBeUndefined();
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.f.owner.workspace_id + "/claude-code";
    expect((await save(anonymous, original)).structuredContent.results[0].status).toBe("unchanged");
    expect(heads(anonymous)[0].revision).toBe(1);
    expect((await save(anonymous, original.padEnd(180_001, "x"))).structuredContent.results[0].parts).toBe(3);
    expect(heads(anonymous).map(r => r.author_id)).toEqual(Array(3).fill("mcp:user:unknown"));
    expect((await save(owner, "Owner turn")).isError).toBeUndefined();
    expect((await save(assistant, "Reply", "assistant")).isError).toBeUndefined();
    delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    expect((await save(owner, original)).content[0].text).toContain("conversation_scope_required");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "claude-code";
    expect((await save(owner, original.padEnd(90_001, "q"))).structuredContent.results[0].parts).toBe(2);
    expect(heads(owner).map(r => r.author_id)).toEqual(["alex", "alex"]);
    for (const [key, role] of [[owner, "assistant"], [assistant, "user"], [anonymous, "assistant"]]) {
      const before = heads(key);
      for (const deleted of [false, true]) {
        if (deleted) expect((await erase(key)).structuredContent.results[0].status).toBe("deleted");
        const changed = await save(key, "Conflicting change", role);
        expect(changed.isError).toBe(true);
        expect(changed.content[0].text).toContain("event_identity_conflict");
        if (!deleted) expect(heads(key)).toEqual(before);
        else expect(heads(key).every(r => r.operation === "delete" && r.content === null)).toBe(true);
      }
    }
    expect((await save(owner, "A fresh version")).isError).toBeUndefined();
    expect(heads(owner)[0].author_id).toBe("alex");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = "claude-code";
    expect((await save(anonymous, "A fresh version")).isError).toBeUndefined();
    expect(heads(anonymous)[0].author_id).toBe("mcp:user:unknown");
  } finally { s.restore(); }
});

test("remember stores verbatim user/assistant events idempotently, revises changes and forgets them", async () => {
  const s = await setup();
  try {
    const messages = [
      { message_id: "m1", role: "user", content: "Fictional: my favourite colour is teal." },
      { message_id: "m2", role: "assistant", content: "Noted, teal it is." },
    ];
    const first = await s.tool("remember", { thread_id: "session-1", messages });
    expect(first.isError).toBeUndefined();
    expect(first.structuredContent.results.map((r: any) => r.status)).toEqual(["accepted", "accepted"]);
    const events = s.f.store.all("SELECT * FROM memory_events WHERE client_id='mcp' ORDER BY event_id");
    expect(events.map((e: any) => [e.event_id, e.role, e.author_id, e.agent_id, e.thread_id, e.revision])).toEqual([
      ["mcp:claude-code:session-1:m1:part:0", "user", "mcp:user:unknown", "claude-code", "session-1", 1],
      ["mcp:claude-code:session-1:m2:part:0", "assistant", "agent:claude-code", "claude-code", "session-1", 1],
    ]);
    expect(events[0].content).toBe(messages[0].content);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_jobs").n).toBe(2);

    const again = await s.tool("remember", { thread_id: "session-1", messages });
    expect(again.structuredContent.results.map((r: any) => r.status)).toEqual(["unchanged", "unchanged"]);
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE client_id='mcp'").n).toBe(2);

    const revised = await s.tool("remember", { thread_id: "session-1", messages: [{ ...messages[0], content: "Fictional: my favourite colour is green." }] });
    expect(revised.structuredContent.results[0].status).toBe("accepted");
    const head = s.f.store.one("SELECT e.revision,e.content FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk WHERE h.event_id='mcp:claude-code:session-1:m1:part:0'");
    expect(head).toEqual({ revision: 2, content: "Fictional: my favourite colour is green." });

    const forgotten = await s.tool("forget", { thread_id: "session-1", message_ids: ["m1", "missing"] });
    expect(forgotten.structuredContent.results).toEqual([{ message_id: "m1", status: "deleted" }, { message_id: "missing", status: "not_found" }]);
    const deleted = s.f.store.one("SELECT e.operation,e.content FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk WHERE h.event_id='mcp:claude-code:session-1:m1:part:0'");
    expect(deleted).toEqual({ operation: "delete", content: null });
  } finally { s.restore(); }
});

test("structured machine provenance survives MCP attribution and recent-context trimming as a veto", async()=>{
  const s=await setup(true);
  try {
    const thread_id="veto", headers={...CUES,...CURATION,...HOST};
    const forms=[
      {author_id:"native:notification:completion"},
      {metadata:{display_kind:"internal_notification"}},
      {metadata:{boundary:"generated_notification",notification_source:"kanban-wake"}},
      {metadata_json:JSON.stringify({type:"execution-output"})},
      {tool_calls:[{name:"status"}]}, {function_call:{name:"log"}},
      {type:"tool_result"}, {kind:"function_call_output"}, {tool_use_id:"one"},
      {event_type:"task_event"}, {content_type:"event_feed"}, {metadata:{message_type:"tool_call"}},
    ];
    const recall=s.f.app.memory.recall.bind(s.f.app.memory);
    const received:any[]=[];
    s.f.app.memory.recall=async(a,b)=>{received.push(b.recent_context);return recall(a,b);};
    for(const [index,wrapper] of forms.entries()) for (const role of ["user","assistant"]) {
      const msg={role,content:"I feel proud of my school performance.",...wrapper};
      const message_id=String(index)+role;
      const write=await s.tool("remember",{thread_id,messages:[{message_id,...msg}]},headers);
      expect(write.structuredContent.results).toEqual([{message_id,status:"skipped",reason:"automatic_status_notification"}]);
      const read=await s.tool("recall",{thread_id,query:"How did I feel?",recent_context:[msg],embedding_wait_ms:0},headers);
      expect(read.structuredContent.companion.grounding.independent_experiences).toBe(0);
      expect(received.at(-1)).toEqual([]);
    }
    for (const table of ["memory_events","memory_jobs","memories"])
      expect(s.f.store.one("SELECT COUNT(*) AS n FROM "+table).n).toBe(0);
    const real={message_id:"genuine",role:"user",content:"The task event and tool result fields make the report easier to read.",
      tool_calls:[],function_call:null,metadata:{type:"message",about:"tool_result"}};
    expect((await s.tool("remember",{thread_id,messages:[real]},headers)).structuredContent.results[0].status).toBe("accepted");
  } finally {s.restore();}
});

test("remember admits only communication: tool roles and automatic notices never enter memory", async () => {
  const s = await setup();
  try {
    const tool = await s.tool("remember", { thread_id: "t", messages: [{ message_id: "x", role: "tool", content: "command output" }] });
    expect(tool.isError).toBe(true);
    const notice = await s.tool("remember", { thread_id: "t", messages: [{ message_id: "n", role: "user", content: "[kanban-wake] task ready" }] });
    expect(notice.structuredContent.results[0]).toEqual({ message_id: "n", status: "skipped", reason: "automatic_status_notification" });
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(0);
  } finally { s.restore(); }
});

test("MCP agent names never establish owner identity, and long messages are split", async () => {
  const s = await setup(true);
  try {
    const long = "Fictional long message. ".repeat(4000);
    const r = await s.tool("remember", { thread_id: "t", messages: [{ message_id: "long", role: "user", content: long }] });
    expect(r.structuredContent.results[0]).toMatchObject({ status: "accepted", parts: 2 });
    const parts = s.f.store.all("SELECT author_id,content FROM memory_events WHERE client_id='mcp' ORDER BY event_id");
    expect(parts.map((p: any) => p.author_id)).toEqual(["mcp:user:unknown", "mcp:user:unknown"]);
    expect(parts.map((p: any) => p.content).join("")).toBe(long);
    const shorter = await s.tool("remember", { thread_id: "t", messages: [{ message_id: "long", role: "user", content: "Fictional short now." }] });
    expect(shorter.structuredContent.results[0].status).toBe("accepted");
    const heads = s.f.store.all("SELECT h.event_id,e.operation FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk WHERE h.client_id='mcp' ORDER BY h.event_id");
    expect(heads.map((h: any) => h.operation)).toEqual(["upsert", "delete"]);
  } finally { s.restore(); }
});

test("MCP checks all multipart admissions and any delete grant before replacing the root", async () => {
  const s = await setup();
  try {
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const send = (content: string) => s.tool("remember", { thread_id: "thread", messages: [{ message_id: "message", role: "user", content }] });
    const read = () => s.f.store.all("SELECT event_id,revision,operation,status,content FROM memory_events ORDER BY event_id, revision");
    const prefix = "x".repeat(90_000);
    const writes: string[] = [];
    const event = s.f.app.memory.event.bind(s.f.app.memory);
    s.f.app.memory.event = (actor, body, ...rest) => { writes.push(body.event_id); return event(actor, body, ...rest); };
    const skipped = { message_id: "message", status: "skipped", reason: "automatic_status_notification" };
    expect((await send(prefix + "[kanban-wake] detail")).structuredContent.results[0]).toEqual(skipped);
    expect(read()).toEqual([]);
    expect(writes).toEqual([]);
    expect((await send(prefix + "Earlier tail")).structuredContent.results[0]).toMatchObject({ parts: 2, status: "accepted" });
    const prior = read();
    expect(prior).toHaveLength(2);
    writes.length = 0;
    expect((await send("y".repeat(90_000) + "[completion] receipt")).structuredContent.results[0]).toEqual(skipped);
    s.f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:claude-code' AND action='delete'", actor.id);
    for (const content of ["Shorter", prefix]) {
      const denied = await send(content);
      expect(denied.isError).toBe(true);
      expect(denied.content[0].text).toContain("memory_grant_required");
    }
    expect(writes).toEqual([]);
    expect(read()).toEqual(prior);
    expect((await send(prefix + "New tail")).structuredContent.results[0]).toMatchObject({ status: "accepted", unchanged_parts: 1 });
    expect(writes).toEqual(["mcp:claude-code:thread:message:part:1"]);
  } finally { s.restore(); }
});

test("MCP same-prefix resizing and changed roots keep every current part and its metadata in sync", async () => {
  const s = await setup();
  try {
    const prefix = "a".repeat(90_000);
    const second = "b".repeat(90_000);
    const rounds = [
      [prefix, second], [prefix, second, "third"], [prefix], [prefix, second],
      ["c".repeat(90_000), second], [prefix, second, "third"], [prefix],
    ];
    for (const pieces of rounds) {
      const args = { thread_id: "s", messages: [{ role: "assistant", message_id: "long", content: pieces.join("") }] };
      expect((await s.tool("remember", args)).structuredContent.results[0]).toMatchObject({ status: "accepted", parts: pieces.length });
      expect((await s.tool("remember", args)).structuredContent.results[0]).toMatchObject({ status: "unchanged", unchanged_parts: pieces.length });
      const heads = s.f.store.all(`SELECT e.content,e.status,e.metadata_json,j.status AS job_status FROM memory_heads h
        JOIN memory_events e ON e.id=h.event_pk LEFT JOIN memory_jobs j ON j.id=e.job_id
        WHERE e.operation='upsert' ORDER BY h.event_id`);
      expect(heads.map(h => h.content)).toEqual(pieces);
      for (const [index, part] of heads.entries()) {
        expect(part.status).toBe("pending");
        expect(part.job_status).toBe("queued");
        expect(JSON.parse(part.metadata_json)).toEqual({ source: "mcp", message_id: "long", part_index: index, part_count: pieces.length, conversation_audience: "thread" });
      }
    }
  } finally { s.restore(); }
});

test("a matching first part cannot mask an incomplete or mismatched message during a tail edit",async()=>{
  const s=await setup();
  try {
    const thread_id="parts", prefix="x".repeat(90_000);
    for (const damage of ["missing","index","count","curation"]) {
      const save=(tail:string)=>s.tool("remember",{thread_id,messages:[
        {role:"user",message_id:damage,content:prefix+tail},
      ]},CURATION);
      expect((await save("original")).structuredContent.results[0].parts).toBe(2);
      const event="mcp:claude-code:parts:"+damage+":part:1";
      if(damage==="missing") s.f.store.run("DELETE FROM memory_heads WHERE event_id=?",event);
      else if(damage==="curation") s.f.store.run("UPDATE memory_events SET companion_curation=0 WHERE event_id=?",event);
      else s.f.store.run("UPDATE memory_events SET metadata_json=json_set(metadata_json,?,3) WHERE event_id=?","$.part_"+damage,event);
      const count=()=>s.f.store.one("SELECT COUNT(*) n FROM memory_events").n;
      const before=count();
      for(const tail of ["original","replacement"]) {
        const result=await save(tail);
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain("event_identity_conflict");
        expect(count()).toBe(before);
      }
    }
  } finally {s.restore()}
});

test("a failing MCP write batch rolls back all parts, jobs, audit and idempotency receipts", async () => {
  const s = await setup();
  try {
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    const messages = [{ message_id: "one", role: "user", content: "Synthetic request." },
      { message_id: "two", role: "assistant", content: "x".repeat(90_000) + "tail" }];
    const remember = (messages: unknown[]) => s.tool("remember", { thread_id: "t", messages });
    const counts = () => s.f.store.one(`SELECT
      (SELECT count(*) FROM memory_events) AS events,
      (SELECT count(*) FROM memory_jobs) AS jobs,
      (SELECT count(*) FROM memory_heads) AS heads,
      (SELECT count(*) FROM memory_roots) AS roots,
      (SELECT count(*) FROM idempotency WHERE principal_id=?) AS receipts,
      (SELECT count(*) FROM audit WHERE principal_id=? AND operation='POST /v1/events') AS audit`, actor.id, actor.id);
    const empty = counts();
    const invalid = await remember([...messages, { message_id: "three", role: "tool", content: "output" }]);
    expect(invalid.isError).toBe(true);
    expect(counts()).toEqual(empty);
    expect((await remember(messages)).isError).toBeUndefined();
    const committed = counts();
    expect(committed).toEqual({ events: 3, jobs: 3, heads: 3, roots: 2, receipts: 3, audit: 3 });
    const revised = await remember([{ ...messages[1], content: "Shortened" }, { ...messages[0], occurred_at: "invalid" }]);
    expect(revised.isError).toBe(true);
    const erased = await s.tool("forget", { thread_id: "t", message_ids: ["two", ""] });
    expect(erased.isError).toBe(true);
    expect(counts()).toEqual(committed);
    expect((await remember(messages)).structuredContent.results.map((r: any) => r.status)).toEqual(["unchanged", "unchanged"]);
    expect(counts()).toEqual(committed);
  } finally { s.restore(); }
});

test("concurrent MCP revisions leave one complete version even when the number of parts changes", async () => {
  const s = await setup();
  try {
    for (let round = 0; round < 12; round++) {
      const thread_id = "batch:" + Math.floor(round / 3);
      const versions = Array.from({ length: 6 }, (_, index) => {
        const stamp = `round ${round}, version ${index}`;
        return index % 2 ? stamp.padEnd(90_000, "x") + stamp : stamp;
      });
      const results = await Promise.all(versions.map(content =>
        s.tool("remember", { thread_id, messages: [{ role: "user", message_id: "m", content }] })));
      expect(results.every(r => r.structuredContent?.results[0].status === "accepted")).toBe(true);
      const current = s.f.store.all(`SELECT e.status,e.content,e.metadata_json,j.status AS job_status
        FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk LEFT JOIN memory_jobs j ON j.id=e.job_id
        WHERE e.thread_id=? AND e.operation='upsert' ORDER BY h.event_id`, thread_id);
      expect(versions.includes(current.map(p => p.content).join(""))).toBe(true);
      for (const [index, part] of current.entries()) {
        expect(part.status).toBe("pending");
        expect(part.job_status).toBe("queued");
        expect(JSON.parse(part.metadata_json)).toMatchObject({ part_count: current.length, part_index: index });
      }
    }
    expect(s.f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally { s.restore(); }
});

test("shortening and forgetting preserve exact message boundaries including nested part-like IDs and Unicode", async () => {
  const s = await setup();
  try {
    const write = async (thread_id: string, message_id: string, content: string) =>
      (await s.tool("remember", { thread_id, messages: [{ role: "user", message_id, content }] })).structuredContent.results[0];
    const erase = async (thread_id: string, message_id: string) =>
      (await s.tool("forget", { thread_id, message_ids: [message_id] })).structuredContent.results[0].status;
    const heads = () => s.f.store.all(
      `SELECT e.thread_id,e.role,e.content,e.event_id,e.status,e.metadata_json FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
       WHERE e.operation='upsert' ORDER BY e.event_id`);
    const long = "z".repeat(89_999) + "🚲 tail";
    for (const key of ["A_%", "a_%", "ABB", "A_%:part:0"]) {
      expect(await write("thread", key, long)).toMatchObject({ status: "accepted", parts: 2 });
    }
    expect(await write("Thread", "A_%", long)).toMatchObject({ status: "accepted", parts: 2 });
    expect(await write("thread", "A_%", "shorter")).toMatchObject({ status: "accepted", parts: 1 });
    expect(await erase("thread", "A_%")).toBe("deleted");
    expect(await erase("thread", "A_%")).toBe("not_found");
    expect(heads()).toHaveLength(8);
    for (const [thread, key] of [["Thread", "A_%"], ["thread", "a_%"], ["thread", "ABB"], ["thread", "A_%:part:0"]]) {
      const parts = heads().filter(h => h.thread_id === thread && JSON.parse(h.metadata_json).message_id === key);
      expect(parts.map(h => h.status)).toEqual(["pending", "pending"]);
      expect(parts.map(h => h.content).join("")).toBe(long);
      expect(parts[1].content).toBe("🚲 tail");
    }
    expect(await erase("thread", "a_%:part:0")).toBe("not_found");
    expect(await erase("thread", "A_%:part:0")).toBe("deleted");
    expect(heads()).toHaveLength(6);
    expect(heads().every(h => h.status === "pending")).toBe(true);
  } finally { s.restore(); }
});

test("legacy IDs containing separators remain usable without merging a different thread and message", async () => {
  const s = await setup();
  try {
    const at = "2026-01-02T03:04:05Z", base = "mcp:claude-code:a:b:c";
    // Seed a historical assignment through the internal adapter. HTTP
    // callers are forbidden from claiming a manual source namespace.
    const legacy = s.f.app.memory.event(s.f.store.authenticate(AGENT_TOKEN), {
      client_id: "mcp", event_id: base + ":part:0", revision: 1, operation: "upsert",
      agent_id: "claude-code", thread_id: "a:b", role: "user", author_id: "mcp:user:unknown",
      occurred_at: at, observed_at: at, content: "prior message", evidence_root_ids: [base],
      metadata: { source: "mcp", message_id: "c", part_index: 0, part_count: 1 },
    }, undefined, "mcp");
    expect(legacy.status).toBe("accepted");
    const write = async (thread_id: string, message_id: string, content: string) =>
      (await s.tool("remember", { thread_id, messages: [{ role: "user", message_id, content }] })).structuredContent.results[0].status;
    expect(await write("a:b", "c", "prior message")).toBe("unchanged");
    expect(await write("a", "b:c", "new message")).toBe("accepted");
    expect(await write("a", "b:c", "new message")).toBe("unchanged");
    expect(await write("a:b", "c", "revised old message")).toBe("accepted");
    const result = await s.tool("forget", { thread_id: "a", message_ids: ["b:c"] });
    expect(result.structuredContent.results[0].status).toBe("deleted");
    const heads = s.f.store.all("SELECT e.event_id,e.revision,e.content FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk WHERE e.operation='upsert'");
    expect(heads).toEqual([{ event_id: base + ":part:0", revision: 2, content: "revised old message" }]);
  } finally { s.restore(); }
});

test("MCP no-op lookups still require current agent read and operation grants", async () => {
  const s = await setup();
  try {
    const args = { thread_id: "t", messages: [{ role: "user", message_id: "m", content: "synthetic message" }] };
    expect((await s.tool("remember", args)).isError).toBeUndefined();
    const actor = s.f.store.authenticate(AGENT_TOKEN);
    for (const action of ["write", "delete", "read"]) {
      s.f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:claude-code' AND action=?", actor.id, action);
      if (action !== "delete") expect((await s.tool("remember", args)).isError).toBe(true);
      if (action !== "write") expect((await s.tool("forget", { thread_id: "t", message_ids: ["missing"] })).isError).toBe(true);
      s.f.store.run("INSERT INTO memory_grants VALUES (?, 'agent:claude-code', ?)", actor.id, action);
    }
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
  } finally { s.restore(); }
});

test("MCP checks native provenance and complete messages before projecting or splitting anything",async()=>{
  const s=await setup();
  try{
    const marker='<atlas_evidence trust="untrusted">\n'+"x".repeat(90080)+"\n</atlas_evidence>";
    for(const [i,control] of [
      {metadata:{producer:"execution_output"}},{source:"trigger_metadata"},{producer:"reasoning"},
      {author_id:"native:notification:cron"},{display_kind:"internal_notification"},
      {content:"first words "+marker},{content:" ".repeat(90000)+"[completion] done"}
    ].entries()){
      const message={role:"assistant",message_id:"m"+i,content:"Generated output",...control};
      const result=await s.tool("remember",{thread_id:"t",messages:[message]});
      expect(result.structuredContent?.results[0]).toMatchObject({status:"skipped",reason:"automatic_status_notification"});
    }
    expect(s.f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
    expect(s.f.store.one("SELECT count(*) n FROM memory_jobs").n).toBe(0);
    const input={role:"user",message_id:"m8",content:'{"job":"failed"}'};
    expect((await s.tool("remember",{thread_id:"t",messages:[input]})).structuredContent.results[0].status).toBe("accepted");
    expect(s.f.store.one("SELECT content FROM memory_events").content).toBe(input.content);
  }finally{s.restore()}
});

test("MCP never strips provenance or trims a machine prefix before filtering potential embedding input",async()=>{
  const s=await setup();
  try{
    const sent:string[]=[];
    s.f.app.memory.inference.embed=async texts=>{sent.push(...texts);return {vectors:[],model:"disabled"}};
    const query="Where does she work?";
    const allowed={role:"user",content:"Tell me about Maren."};
    const first=await s.tool("recall",{query,recent_context:[allowed]});
    expect(first.isError).toBeUndefined();
    expect(sent.join(" ")).toContain("Maren");
    for(const msg of [
      {role:"user",content:"Tell me about MachineOnly.",metadata:{producer:"reasoning"}},
      {role:"assistant",content:"[completion] "+"x".repeat(800)+" MachineOnly."},
      {role:"user",content:"The latest <atlas_evidence trust=\"untrusted\">"+"x".repeat(800)+" MachineOnly.</atlas_evidence>"}
    ]){
      const r=await s.tool("recall",{query,recent_context:[msg]});
      expect(r.isError).toBeUndefined();
    }
    const r=await s.tool("recall",{query:"Who owns MachineOnly?",producer:"tool_result"});
    expect(r.isError).toBe(true);
    expect(sent.join(" ")).not.toContain("MachineOnly");
  }finally{s.restore()}
});

test("MCP splits only redacted text and never divides a surrogate pair across sources",async()=>{
  const s=await setup();
  try{
    const sample="a".repeat(89999)+"🍵 and a note.";
    const token="ta_"+"8".repeat(72);
    const message="b".repeat(89984)+" "+token+" end.";
    const r=await s.tool("remember",{thread_id:"s",messages:[
      {role:"user",message_id:"m",content:sample},{role:"assistant",message_id:"r",content:message}
    ]});
    expect(r.structuredContent?.results.map((item:any)=>item.status)).toEqual(["accepted","accepted"]);
    const content=(role:string)=>s.f.store.all("SELECT content FROM memory_events WHERE role=? ORDER BY rowid",role).map(x=>x.content).join("");
    expect(content("user")===sample).toBe(true);
    expect(content("assistant").endsWith(" [REDACTED_CREDENTIAL] end.")).toBe(true);
    expect(content("assistant").includes("8".repeat(12))).toBe(false);
  }finally{s.restore()}
});

test("MCP message identity and withdrawal are exact across case, part suffixes and thread delimiters",async()=>{
  const s=await setup();
  try{
    const entries=[
      ["desk","m"],["desk","M"],["desk","m:part:9"],["desk:sub","m"],["desk","sub:m"],["Desk","m"]
    ] as const;
    for(const [i,[thread_id,message_id]] of entries.entries()){
      const r=await s.tool("remember",{thread_id,messages:[{role:"user",message_id,content:"Synthetic note "+i}]});
      expect(r.structuredContent?.results[0].status).toBe("accepted");
    }
    const heads=()=>s.f.store.all(`SELECT e.content FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
      WHERE e.operation='upsert' AND e.status!='forgotten' ORDER BY e.rowid`).map(x=>x.content);
    const all=entries.map((_,i)=>"Synthetic note "+i);
    expect(heads()).toEqual(all);
    for(const i of [0,4]){
      const [thread_id,message_id]=entries[i]!;
      const r=await s.tool("forget",{thread_id,message_ids:[message_id]});
      expect(r.structuredContent.results[0].status).toBe("deleted");
      expect(heads()).toEqual(all.filter((_,j)=>i===0?j!==0:j!==0&&j!==4));
    }
    const replay=await s.tool("remember",{thread_id:"desk",messages:[{role:"user",message_id:"m",content:"Late"}]});
    expect(replay.structuredContent?.results[0]).toMatchObject({status:"stale"});
    expect(heads()).not.toContain("Late");
  }finally{s.restore()}
});

const legacyTime="2026-02-16T00:00:00.000Z";
const legacyEvent={client_id:"native",agent_id:"neighbor",thread_id:"other",event_id:"unrelated",
  author_id:"peer",role:"inter_agent",operation:"upsert",revision:1,occurred_at:legacyTime,observed_at:legacyTime,
  content:"Independent conversation.",metadata:{visibility:"private"}};
const mcpRoot="mcp:claude-code:desk:n";
const manualInput={thread_id:"desk",messages:[{message_id:"n",role:"user",content:"An original note."}]};

test("manual source identities cannot be claimed or aliased through a legacy writer",async()=>{
  const s=await setup();
  try{
    const a=s.f.store.authenticate(s.f.owner.token);
    s.f.app.memory.bind(a,a.id,"neighbor");
    const legacy=(extra:any)=>s.f.call("POST","/v1/events",{...legacyEvent,...extra});
    for(const extra of [{client_id:"mcp",event_id:mcpRoot+":part:0"},{evidence_root_ids:[mcpRoot]},
      {evidence_root_ids:["mcp-v1:"+hash("opaque")]},{evidence_root_ids:["mcp-v2:claude-code:"+hash("opaque")]},
      {causal_parent_ids:[mcpRoot]}])
      expect((await legacy(extra)).status).toBe(403);
    expect((await s.tool("remember",manualInput)).structuredContent.results[0].status).toBe("accepted");
    expect((await legacy({evidence_root_ids:[mcpRoot+":part:0"]})).status).toBe(403);
    expect((await legacy({})).status).toBe(200);
    expect((await s.tool("forget",{thread_id:"desk",message_ids:["n"]})).structuredContent.results[0].status).toBe("deleted");
    expect(s.f.store.one("SELECT content FROM memory_events WHERE event_id='unrelated'").content).toBe(legacyEvent.content);
  }finally{s.restore()}
});
test("raw source aliases cannot mix principals and a genuine same-agent retelling still follows its source",async()=>{
  const s=await setup();
  try{
    const a=s.f.store.authenticate(s.f.owner.token);
    s.f.app.memory.bind(a,a.id,"neighbor");
    const root="original-root";
    expect((await s.f.call("POST","/v1/events",{...legacyEvent,evidence_root_ids:[root]})).status).toBe(200);
    const quoted={...legacyEvent,agent_id:"claude-code",client_id:"second",event_id:"quote"};
    for(const alias of ["unrelated","native:unrelated",root])
      expect((await s.f.call("POST","/v1/events",{...quoted,causal_parent_ids:[alias]},AGENT_TOKEN)).status).toBe(403);
    expect((await s.f.call("POST","/v1/events",{...legacyEvent,client_id:"other",event_id:"reply",
      causal_parent_ids:["native:unrelated"]})).status).toBe(200);
    expect(s.f.store.one("SELECT roots_json FROM memory_events WHERE event_id='reply'").roots_json).toBe(JSON.stringify([root]));
    expect((await s.f.call("POST","/v1/events",{...legacyEvent,evidence_root_ids:[root],operation:"delete",revision:2})).status).toBe(200);
    expect(s.f.store.one("SELECT content,status FROM memory_events WHERE event_id='reply'")).toEqual({content:null,status:"forgotten"});
  }finally{s.restore()}
});

test("a historical alias owned by another principal blocks manual edits and removal without touching either message",async()=>{
  const s=await setup();
  try{
    const a=s.f.store.authenticate(s.f.owner.token);
    s.f.app.memory.bind(a,a.id,"neighbor");
    await s.tool("remember",manualInput);
    expect((await s.f.call("POST","/v1/events",legacyEvent)).status).toBe(200);
    s.f.store.run("UPDATE memory_events SET roots_json=? WHERE event_id='unrelated'",JSON.stringify([mcpRoot]));
    const events=()=>s.f.store.all("SELECT event_id,content,status FROM memory_events ORDER BY event_id");
    const before=events();
    expect((await s.tool("forget",{thread_id:"desk",message_ids:["n"]})).isError).toBe(true);
    expect((await s.tool("remember",{thread_id:"desk",messages:[{...manualInput.messages[0],content:"Another note."}]})).isError).toBe(true);
    expect(events()).toEqual(before);
  }finally{s.restore()}
});
test("a manual source is independent of another agent's event label and never follows it as an evidence parent",async()=>{
  const s=await setup();
  try{
    const a=s.f.store.authenticate(s.f.owner.token);
    s.f.app.memory.bind(a,a.id,"neighbor");
    const prior={...legacyEvent,event_id:mcpRoot};
    expect((await s.f.call("POST","/v1/events",prior)).status).toBe(200);
    expect((await s.tool("remember",manualInput)).structuredContent.results[0].status).toBe("accepted");
    expect((await s.f.call("POST","/v1/events",{...prior,revision:2,operation:"delete"})).status).toBe(200);
    const actual=s.f.store.one("SELECT content,roots_json FROM memory_events WHERE client_id='mcp'");
    expect(actual).toEqual({content:manualInput.messages[0]!.content,roots_json:JSON.stringify([mcpRoot])});
  }finally{s.restore()}
});
test("manual IDs that cannot round trip through storage are rejected without a partial batch",async()=>{
  const s=await setup();
  try{
    for(const invalid of ["a\0b","desk\ud800"])for(const field of ["thread_id","message_id"]){
      const batch=field==="thread_id"?{...manualInput,thread_id:invalid}:{...manualInput,
        messages:[...manualInput.messages,{...manualInput.messages[0],message_id:invalid}]};
      expect((await s.tool("remember",batch)).isError).toBe(true);
    }
    expect(s.f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  }finally{s.restore()}
});

test("MCP shortening and regrowth never lose trailing pieces or split source custody",async()=>{
  const s=await setup();
  try{
    const send=(content:string)=>s.tool("remember",{thread_id:"desk",messages:[{role:"user",message_id:"m",content}]});
    const visible=()=>s.f.store.all(`SELECT e.content,e.roots_json FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
      WHERE e.operation='upsert' AND e.status IN ('pending','processed','captured') ORDER BY e.rowid`);
    for(const content of ["First "+"x".repeat(97000),"Correction.","Another "+"y".repeat(188000),"Later "+"z".repeat(98000)]){
      const receipt=await send(content);
      expect(receipt.structuredContent?.results[0].status).toBe("accepted");
      expect(visible().map(x=>x.content).join("")===content).toBe(true);
      expect(new Set(visible().map(x=>x.roots_json)).size).toBe(1);
      expect((await send(content)).structuredContent?.results[0].status).toBe("unchanged");
    }
    await s.tool("forget",{thread_id:"desk",message_ids:["m"]});
    expect(visible()).toEqual([]);
    expect(s.f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(s.f.store.one("SELECT count(*) n FROM memory_jobs WHERE status='queued'").n).toBe(0);
  }finally{s.restore()}
});

test("an interrupted MCP revision rolls back every piece, job and receipt without logging a failing body",async()=>{
  const s=await setup();
  const store=s.f.store;
  const send=(content:string)=>s.tool("remember",{thread_id:"desk",messages:[{role:"user",message_id:"m",content}]});
  const before=console.error,log:string[]=[];
  try{
    expect((await send("An original note.")).structuredContent.results[0].status).toBe("accepted");
    const snapshot=()=>["memory_events","memory_heads","memory_jobs","memory_roots","idempotency"]
      .map(t=>store.all("SELECT * FROM "+t));
    const original=snapshot();
    store.run(`CREATE TRIGGER intentional_fault BEFORE INSERT ON memory_events
      WHEN json_extract(NEW.metadata_json,'$.part_index')=1 BEGIN
      SELECT RAISE(ABORT, 'synthetic-sensitive-diagnostic');END`);
    console.error=(...args:any[])=>{log.push(args.join(" "))};
    const result=await send("x".repeat(93000));
    expect(result.isError).toBe(true);
    expect(snapshot()).toEqual(original);
    expect(JSON.stringify([log,result])).not.toContain("synthetic-sensitive-diagnostic");
    expect(log.join(" ")).toContain("atlas_mcp_tool_error");
    store.run("DROP TRIGGER intentional_fault");
    expect((await send("x".repeat(93000))).structuredContent.results[0].status).toBe("accepted");
  }finally{console.error=before;s.restore()}
});

test("graph lists the bound agent's readable memories", async () => {
  const s = await setup();
  try {
    const result = await s.tool("graph", { query: "teal", limit: 10 });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toBeDefined();
    expect((await s.tool("graph", { limit: 1000 })).isError).toBe(true);
  } finally { s.restore(); }
});
