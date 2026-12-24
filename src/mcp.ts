import { setting } from "./config.ts";
import { isCompanionPredicate } from "./companion-contract.ts";
import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import { readTurn } from "./companion-cues.ts";
import { uncertainSpeaker } from "./companion-context.ts";
import { reportedWords } from "./companion-reported.ts";
import { draftLimit } from "./companion-draft.ts";
import { historyReply, pauseRequest } from "./companion-discretion.ts";
import { reconsider } from "./companion-reconsider.ts";
import { historyOnly, priorRestriction } from "../plugins/atlas-memory/scripts/discretion.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { privateWitness, witnessPredicates } from "./memory-corrections.ts";
import { captureParts, maskedPreview, redact } from "../plugins/atlas-memory/scripts/redaction.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import type { memoryGraph } from "./memory-graph.ts";
import { opinionPair } from "./mcp-opinion.ts";
import { watchRead, type OpinionTarget } from "./recall-delivery.ts";
import { ApiError, timestamp } from "./errors.ts";
import { canonical, hash, id, now, type Actor } from "./store.ts";
import type { App } from "./app.ts";
import { atlasCompanionInstructions as COMPANION_GUIDANCE, atlasReplyStyleSchema, isAtlasReplyStyle } from "../plugins/atlas-companion/client.ts";

// Remote MCP adapter (Streamable HTTP, stateless JSON responses). It is a thin
// client of the existing /v1 API, mirroring the Hermes atlas-memory plugin:
// same bearer agent credential, same recall request, same event envelope.
// Reads use App.fetch. A write tool runs the synchronous /v1/events handlers
// together so partial messages and stale tails cannot commit on failure.
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "the-atlas", version: "0.1.0-alpha.1" };
const CLIENT_ID = "mcp";

const INSTRUCTIONS = [
  "The Atlas is long-term memory shared with your other agents.",
  "Call `recall` with the user's latest message before answering when past context could matter.",
  "Call `remember` with the verbatim user and assistant messages of each exchange worth keeping.",
  "Only genuine conversation enters memory: never tool calls, tool results, command output,",
  "file contents, status or delivery notices, summaries or anything you paraphrased or invented.",
].join(" ");
// Sent by the atlas-memory Claude Code plugin, whose hooks already capture the transcript.
const automaticInstructions = (guest: boolean) => [
  "The Atlas is long-term memory shared with your other agents.",
  "This client captures the conversation and recalls memory for each prompt automatically;",
  guest ? "use `recall` only for an extra lookup in this conversation." : "use `recall` or `graph` only for an extra lookup mid-task.",
].join(" ");

const roleSchema = { type: "string", enum: ["user", "assistant"] };
const TOOLS = [
  {
    name: "recall",
    title: "Recall from Atlas memory",
    description:
      "Return a compact, query-specific Atlas memory packet for the user's latest message. " +
      "Pass the user's message verbatim as `query`; pass up to two prior messages as `recent_context` for follow-ups.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The user's latest message, verbatim (up to 16000 characters)." },
        thread_id: { type: "string", description: "Stable conversation/session identifier. Anonymous companion reads need this to retrieve earlier turns." },
        recent_context: {
          type: "array", maxItems: 2,
          items: { type: "object", properties: { role: roleSchema, content: { type: "string" } }, required: ["role", "content"] },
        },
        session_start: { type: "boolean", description: "True for the first message of a conversation." },
        withhold_history: { type: "boolean", description: "Omit stored history for this lookup. A shared audience can still receive cues about the current message." },
        token_budget: { type: "integer", minimum: 0, maximum: 4000, default: 1200 },
        companion: { type: "boolean", description: "Requires host opt-in. False omits the cues for this turn without changing who can access memory. " + COMPANION_GUIDANCE },
        reply_style: atlasReplyStyleSchema,
        embedding_wait_ms: { type: "integer", minimum: 0, maximum: 3000, description: "Maximum wait for a query embedding in milliseconds. Zero selects lexical retrieval without requesting one." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "remember",
    title: "Remember conversation messages",
    description:
      "Store genuine conversation messages in Atlas memory, verbatim. Only user and assistant messages " +
      "exchanged with the person: never tool calls/results, command output, file contents, status notices or paraphrase. " +
      "Re-sending a message with the same message_id is a no-op; changed content revises it.",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "Stable conversation/session identifier." },
        messages: {
          type: "array", minItems: 1, maxItems: 20,
          items: {
            type: "object",
            properties: {
              message_id: { type: "string", description: "Stable unique id of this message within the thread." },
              role: roleSchema,
              content: { type: "string", description: "The exact message text." },
              occurred_at: { type: "string", description: "ISO-8601 time the message was sent; defaults to now." },
            },
            required: ["message_id", "role", "content"],
            additionalProperties: false,
          },
        },
      },
      required: ["thread_id", "messages"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "forget",
    title: "Forget remembered messages",
    description: "Delete previously remembered messages (by thread_id and message_id) and the memories derived from them.",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string" },
        message_ids: { type: "array", minItems: 1, maxItems: 20, items: { type: "string" } },
      },
      required: ["thread_id", "message_ids"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "graph",
    title: "Browse the Atlas memory graph",
    description: "List current memories as subject–predicate–object statements, optionally filtered by a literal text query.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Literal text filter (up to 300 characters)." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
        include_history: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "status",
    title: "Atlas connection status",
    description: "Show which Atlas agent this connection is bound to and the memory scopes it can read.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

class ToolInputError extends Error {}
type Client = {
  signal:AbortSignal;
  automatic: boolean;
  companion: boolean;
  companionCuration: boolean;
  companionDetails: boolean;
  hostResult: boolean;
  // Undefined preserves the existing ordinary memory protocol. For protected
  // clients the server fixes the audience before inspecting any tool arguments.
  unverifiedSpeaker?: boolean;
  opinion?: true | string;
  beforeReply?: () => void;
};
const rpcError = (rpcId: unknown, code: number, message: string) =>
  ({ jsonrpc: "2.0", id: rpcId ?? null, error: { code, message } });
const str = (v: unknown, name: string, max: number) => {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new ToolInputError(`${name} must be a nonempty string up to ${max} characters`);
  return v;
};

export class Mcp {
  constructor(private app: App) {}

  private headers(extra: Record<string, string> = {}) {
    return { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...extra };
  }
  private reply(value: unknown, status = 200, extra: Record<string, string> = {}) {
    return Response.json(value, { status, headers: this.headers(extra) });
  }

  async fetch(request: Request): Promise<Response> {
    // Stateless server: no server-initiated SSE stream and no sessions to delete.
    if (request.method !== "POST")
      return this.reply(rpcError(null, -32000, "Method not allowed; POST JSON-RPC messages"), 405, { Allow: "POST" });
    // DNS-rebinding defence required by the transport spec. Bearer auth also applies.
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      return this.reply(rpcError(null, -32000, "Origin not allowed"), 403);
    const version = request.headers.get("mcp-protocol-version");
    if (version && !MCP_PROTOCOL_VERSIONS.includes(version))
      return this.reply(rpcError(null, -32000, "Unsupported MCP-Protocol-Version"), 400);
    const authorization = request.headers.get("authorization") ?? "";
    let actor: Actor;
    try {
      actor = this.app.store.authenticate(authorization.startsWith("Bearer ") ? authorization.slice(7) : undefined);
      this.app.store.active(actor);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Unauthorized";
      return this.reply(rpcError(null, -32001, message), 401, { "WWW-Authenticate": 'Bearer realm="the-atlas"' });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return this.reply(rpcError(null, -32700, "Content-Type application/json required"), 415);
    const raw = await request.text();
    if (raw.length > 1_000_000) return this.reply(rpcError(null, -32600, "Request exceeds 1 MB"), 413);
    let message: any;
    try { message = JSON.parse(raw); } catch { return this.reply(rpcError(null, -32700, "Parse error"), 400); }
    if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string")
      return this.reply(rpcError(message?.id, -32600, "Invalid JSON-RPC request"), 400);
    // Notifications and client responses carry no id and expect no body.
    if (!("id" in message) || message.id === null) return new Response(null, { status: 202, headers: this.headers() });
    const companion = request.headers.get("x-atlas-companion") === "true";
    const companionCuration = request.headers.get("x-atlas-companion-curation") === "true";
    // A host can narrow an owner-capable credential for a local guest.
    // No client header can confer owner status on an unmapped credential.
    const verification = request.headers.get("x-atlas-unverified-speaker");
    // Several host languages stringify booleans as True/False. Reject
    // ambiguous and repeated values before dispatching any read or write.
    if (verification!==null && !/^(?:true|false)$/i.test(verification))
      return this.reply(rpcError(message.id,-32600,"Invalid X-Atlas-Unverified-Speaker"),400);
    const guest = verification?.toLowerCase() === "true";
    // The portable adapter always asks for a scoped packet, even when the
    // host has opted into neither companion cueing nor companion curation.
    const hostResult = request.headers.get("x-atlas-result") === "host-v1";
    // Explicit opt-outs and unknown feature versions still request a
    // protected audience. Only a client with no such headers uses legacy
    // grants. Enabling cues, details and curation requires exact opt-in.
    const protectedClient = verification!==null || request.headers.has("x-atlas-companion") ||
      request.headers.has("x-atlas-companion-curation") || request.headers.has("x-atlas-companion-details") ||
      request.headers.has("x-atlas-result");
    const agent = protectedClient ? this.boundAgent(actor) : undefined;
    const client:Client = {
      signal:request.signal,
      automatic: request.headers.get("x-atlas-capture") === "automatic",
      companion, companionCuration, hostResult,
      companionDetails: companion && request.headers.get("x-atlas-companion-details")==="true",
      unverifiedSpeaker: protectedClient ? guest || !agent || !this.ownerAgent(actor, agent) : undefined,
    };
    const result = await this.dispatch(actor, authorization, message, client);
    const response=this.reply("error" in result ? { jsonrpc: "2.0", id: message.id, error: result.error } : { jsonrpc: "2.0", id: message.id, result: result.result });
    // Returning from call() and dispatch() crosses two more async boundaries.
    // Check the finished response, even for an empty packet. A failure
    // discards these bytes and emits only the error.
    if ("result" in result && !result.result.isError && client.beforeReply) {
      try { client.beforeReply(); }
      catch (error) {
        const text=error instanceof ApiError ? error.code+": "+error.message : "internal_error: tool call failed";
        return this.reply({jsonrpc:"2.0",id:message.id,result:{content:[{type:"text",text}],isError:true}});
      }
    }
    return response;
  }

  private async dispatch(actor: Actor, authorization: string, m: any, client: Client): Promise<{ result: any } | { error: any }> {
    const { automatic, companion } = client;
    // Automatic capture owns remembering (a relayed copy would duplicate it), and the model
    // never sees hook message ids, so forget-by-message-id cannot work there.
    const guest = client.unverifiedSpeaker === true;
    // Echo the same settings on the first host lookup as on ping. A thread
    // packet alone cannot distinguish a guest from a returning owner.
    const host = client.hostResult ? { _meta: {
      "atlas/host-v1":{guest,curation:client.companionCuration},
    } } : {};
    // Graph inspection covers whole scopes. It cannot represent a guest's
    // thread-limited view, so it must be absent from both discovery and calls.
    const tools = TOOLS.filter(t => !(automatic && ["remember", "forget"].includes(t.name)) && !(guest && t.name === "graph"));
    switch (m.method) {
      case "initialize": {
        const requested = m.params?.protocolVersion;
        return { result: {
          protocolVersion: MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER,
          instructions: (automatic ? automaticInstructions(guest) : INSTRUCTIONS) + (companion ? " " + COMPANION_GUIDANCE : ""),
        } };
      }
      case "ping": {
        // A transport ping can succeed without an agent. A host asking
        // about the audience for a future turn needs a readable binding
        // before sending anything about the conversation.
        if (client.hostResult) {
          try { this.app.memory.authorize(actor,this.boundAgent(actor),"read"); }
          catch (error) {
            if (!(error instanceof ApiError)) throw error;
            return {result:{_meta:{"atlas/host-v1":{unavailable:"binding"}}}};
          }
        }
        return { result: host };
      }
      case "tools/list": return { result: { tools: tools.map(tool => {
        if (companion || tool.name !== "recall") return tool;
        const { companion: _disabled, reply_style: _style, ...properties } = tool.inputSchema.properties;
        return { ...tool, inputSchema: { ...tool.inputSchema, properties } };
      }) } };
      case "tools/call": {
        const name = m.params?.name, args = m.params?.arguments ?? {};
        const required=m.params?._meta?.["atlas/host-v1"];
        // A host can require the same audience and curation it negotiated.
        // This assertion can only deny a call, never authorize one.
        if (required!==undefined && (!client.hostResult || required?.guest!==guest ||
            required?.curation!==client.companionCuration))
          return {error:{code:-32602,message:"Atlas host settings changed"}};
        if (!tools.some((t) => t.name === name)) return { error: { code: -32602, message: `Unknown tool: ${String(name)}` } };
        if (!args || typeof args !== "object" || Array.isArray(args)) return { error: { code: -32602, message: "arguments must be an object" } };
        // Host-only opt-in. Unknown extensions and clients without a
        // confirmed private binding keep ordinary tool behavior.
        const opinion=m.params?._meta?.["atlas/opinion-v1"];
        if (required?.guest===false && required.curation===true && Object.keys(required).length===2 &&
            !automatic && client.companionDetails && !client.signal.aborted &&
            (opinion===true || typeof opinion==="string" && /^[0-9a-f]{64}$/.test(opinion)))
          client.opinion=opinion;
        try {
          const result = await this.call(actor, authorization, name, args, client);
          return { result: name === "recall" && client.hostResult ?
            { ...result, _meta:{...host._meta,...("_meta" in result ? result._meta : {})} } : result };
        } catch (e) {
          // Tool failures are results the model can read, never transport errors.
          const text = e instanceof ToolInputError ? `invalid_arguments: ${e.message}`
            : e instanceof ApiError ? `${e.code}: ${e.message}` : "internal_error: tool call failed";
          if (!(e instanceof ToolInputError) && !(e instanceof ApiError))
            console.error(JSON.stringify({ event: "atlas_mcp_tool_error", tool: name }));
          return { result: { content: [{ type: "text", text }], isError: true } };
        }
      }
      default: return { error: { code: -32601, message: `Method not found: ${m.method}` } };
    }
  }

  /** Server-side binding: the credential decides the agent, never a tool argument. */
  private boundAgent(actor: Actor): string | undefined {
    const binding = this.app.store.one("SELECT agent_id FROM memory_bindings WHERE principal_id=? AND workspace_id=?", actor.id, actor.workspace_id);
    return binding?.agent_id;
  }

  private ownerAgent(actor: Actor, agent: string) {
    const configured = (setting("MCP_OWNER_AGENTS") ?? "").split(",").map(s => s.trim());
    if (configured.includes(`${actor.workspace_id}/${agent}`)) return true;
    // A bare legacy slug can identify an owner only while it belongs to a
    // single workspace. Check the live bindings on every use.
    return configured.includes(agent) && !this.app.store.one(
      "SELECT 1 FROM memory_bindings WHERE agent_id=? AND workspace_id<>? LIMIT 1", agent, actor.workspace_id);
  }

  private guardDelivery(actor:Actor, agent:string, client:Client, confirm:ReturnType<typeof watchRead>) {
    client.beforeReply=()=>{
      // Owner configuration can change independently of database commits.
      if (client.unverifiedSpeaker === false && !this.ownerAgent(actor,agent))
        throw new ApiError(409,"owner_mapping_changed","Owner attribution changed. Retry the lookup.",true);
      confirm(this.app.store);
    };
  }

  /** Same request the plugin makes over HTTP, served in-process by the API. */
  private async api(authorization: string, path: string, body: unknown, permitReader?:()=>boolean, opinion?:OpinionTarget) {
    const request = new Request("http://atlas.internal" + path, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const confirm = watchRead(request,permitReader,opinion);
    const response = await this.app.fetch(request);
    const value: any = await response.json();
    if (!response.ok) throw new ApiError(response.status, value?.error?.code ?? "internal_error", value?.error?.message ?? "Request failed");
    return {data:value.data,confirm};
  }

  private writeEvent(actor: Actor, body: any) {
    return this.app.store.write(
      actor, "atlas-mcp:" + hash(canonical(body)), "POST /v1/events", body, id("req"),
      () => this.app.memory.authorize(actor, body.agent_id, body.operation === "delete" ? "delete" : "write"),
      () => this.app.memory.event(actor, body),
    );
  }

  private deletePart(actor: Actor, agent_id: string, message_id: string, part: any) {
    const at = now();
    this.writeEvent(actor, {
      client_id: CLIENT_ID, event_id: part.event_id, revision: part.revision + 1, operation: "delete",
      agent_id, thread_id: part.thread_id, role: part.role, author_id: part.author_id,
      occurred_at: at, observed_at: at, content: "", causal_parent_ids: [], evidence_root_ids: JSON.parse(part.roots_json),
      metadata: { source: "mcp", message_id, ...(part.conversation_audience ? {conversation_audience:part.conversation_audience} : {}) },
    });
  }

  private async call(actor: Actor, authorization: string, name: string, args: any, client: Client) {
    const agent_id = this.boundAgent(actor);
    if (!agent_id) throw new ApiError(403, "agent_binding_required", "This credential is not bound to an Atlas agent");
    if (name === "status") {
      const scopes = this.app.memory.authorize(actor, agent_id, "read");
      const value = { agent_id, principal: actor.name, workspace_id: actor.workspace_id, readable_scopes: scopes,
        user_messages_attributed_to_owner: !client.unverifiedSpeaker && this.ownerAgent(actor, agent_id) };
      return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value };
    }
    if (name === "recall") {
      const query = typeof args.query === "string" && args.query.length <= 16_000 ? args.query
        : (() => { throw new ToolInputError("query must be text up to 16000 characters"); })();
      const recent = args.recent_context ?? [];
      if (!Array.isArray(recent) || recent.length > 2 || recent.some((x: any) => !x || !["user", "assistant"].includes(x.role) || typeof x.content !== "string"))
        throw new ToolInputError("recent_context must hold at most two user/assistant messages");
      const budget = args.token_budget ?? 1200;
      if (!Number.isInteger(budget) || budget < 0 || budget > 4000) throw new ToolInputError("token_budget must be an integer 0-4000");
      if (args.session_start !== undefined && typeof args.session_start !== "boolean") throw new ToolInputError("session_start must be boolean");
      if (args.withhold_history !== undefined && typeof args.withhold_history !== "boolean") throw new ToolInputError("withhold_history must be boolean");
      if (args.companion !== undefined && typeof args.companion !== "boolean") throw new ToolInputError("companion must be boolean");
      if (args.companion === true && !client.companion) throw new ToolInputError("companion cues require host opt-in");
      const companion = client.companion && args.companion !== false;
      if (args.reply_style!==undefined && (!companion || !isAtlasReplyStyle(args.reply_style)))
        throw new ToolInputError("reply_style requires active companion cues and a supported value");
      const protectedClient = client.unverifiedSpeaker !== undefined;
      // An omitted guest conversation cannot borrow the contents of an
      // actual session named "mcp". It can still use immediate turn cues.
      const threadOnly = client.unverifiedSpeaker === true;
      const thread_id = args.thread_id === undefined ? (threadOnly ? id("mcp-turn") : "mcp") : str(args.thread_id, "thread_id", 512);
      const wait = args.embedding_wait_ms;
      if (wait !== undefined && (!Number.isInteger(wait) || wait < 0 || wait > 3000))
        throw new ToolInputError("embedding_wait_ms must be an integer 0-3000");
      const conversation=recent.filter((x:any)=>!automaticStatusNotification(x));
      // A filtered pair cannot establish an antecedent.
      const partial=companion && conversation.length!==recent.length && (reportedWords(query,agent_id)===null ||
          reconsider(query,agent_id,conversation)!==undefined);
      // Carry only a veto across the clipping boundary. Longer passages
      // need not be sent to the recall API or become search terms.
      const userTurns=conversation.filter((x:any)=>x.role==="user").map((x:any)=>x.content);
      const pause=client.hostResult && (!!recordingRequest(query) ||
        userTurns.some((text:string)=>text.length<=16_000 && recordingRequest(text)));
      // Preserve the 601st character as an overflow signal. A clipped
      // credential or shortened prelude cannot become a complete account.
      const prior=conversation.map((x:any)=>{
        const content=maskedPreview(x.content,companion ? 601 : 600,"tail");
        // A clipped or masked message may have lost the disclosure. Only
        // carry the search veto across that boundary, never more text.
        const omit=(companion || protectedClient) && x.role==="user" && content!==x.content &&
          readTurn(x.content).intent==="distress";
        return {role:x.role,content,...(omit ? {omit_from_search:true} : {})};
      });
      const unsafe=prior.some((item,i)=>!item.content || companion &&
        conversation[i].content.length>600 && item.content.length<=600);
      const withhold=pause || args.withhold_history===true || unsafe ||
        (companion || protectedClient) && (uncertainSpeaker(recent,query,agent_id) || priorRestriction(query,userTurns));
      // A prior editing or rehearsal request may require dropping the
      // dialogue. Keep its veto on a personal reply, never its contents.
      // A history opt-out alone still permits a current answer.
      const staged=companion && withhold &&
        !["safety","let_go","respect_boundary","listen"].includes(args.reply_style) &&
        userTurns.some((s:string)=>s.length>600 || !historyOnly(normalizeSpeech(s).trim().replace(/[.!?]+$/,""))) &&
        (withhold==="limited" && (pauseRequest(query,agent_id,[]) || historyReply(query,agent_id)?.request) ||
          !args.reply_style && draftLimit(query,agent_id));
      const reference=typeof client.opinion==="string" && args.companion===true && wait===0 && budget &&
          args.thread_id!==undefined && !args.session_start && !args.reply_style && !recent.length && !withhold
        ? client.opinion : undefined;
      const opinion=reference ? opinionPair(this.app.memory,actor,agent_id,thread_id,reference,query)?.opinion : undefined;
      const { data,confirm } = await this.api(authorization, "/v1/recall", {
        agent_id, thread_id, query,
        ...(withhold ? {withhold_history:true} : {}),
        // Notice markers may appear only at the beginning of a long message.
        recent_context: partial || withhold ? [] : prior,
        session_start: args.session_start === true, token_budget: budget, response_format: "native-v1",
        ...(companion ? { companion: true,reply_style:staged ? "task" : args.reply_style } : {}),
        ...(companion && client.companionDetails && !threadOnly ? { companion_details:true } : {}),
        ...(protectedClient ? { unverified_speaker: client.unverifiedSpeaker } : {}),
        ...(threadOnly ? { conversation_scope: "thread" } : {}),
        ...(wait !== undefined ? { embedding_wait_ms: wait } : {}),
      },()=>!reference && !client.signal.aborted && client.unverifiedSpeaker===false && this.ownerAgent(actor,agent_id),opinion);
      if (protectedClient && data.retrieval?.conversation_scope !== "thread" &&
          (threadOnly || data.retrieval?.conversation_scope !== "agent"))
        throw new ApiError(409, "conversation_scope_changed", "Recall did not confirm the requested conversation scope");
      if (withhold && data.retrieval?.history_withheld!==true)
        throw new ApiError(409, "memory_context_changed", "Recall did not confirm exclusion of history");
      const grants=this.app.memory.authorize(actor,agent_id,"read");
      if (data.memories?.some((row:any)=>!grants.includes(row.scope)))
        throw new ApiError(403,"memory_grant_required","Recall grants changed during lookup");
      this.guardDelivery(actor,agent_id,client,confirm);
      const context = String(data.context ?? "");
      const packet = companion ? String(data.agent_context ?? context) : context;
      const memories = (data.memories ?? []).map((m: any) => ({ id: m.id, scope: m.scope, historical: m.historical, conflict: m.conflict }));
      return {
        ...(opinion && data.retrieval.conversation_scope==="agent" && !data.retrieval.history_withheld
          ? {_meta:{"atlas/opinion-v1":client.opinion}} : {}),
        content: [{ type: "text", text: companion ? packet : packet || (data.retrieval.history_withheld===true
          ? "Atlas history was withheld for this lookup." : "No relevant Atlas memories for this message.") }],
        structuredContent: {
          recall_id: data.recall_id, context, memories,
          tokens_used: data.tokens_used, token_budget: data.token_budget,
          retrieval: { semantic_status: data.retrieval.semantic_status, embedding_cache: data.retrieval.embedding_cache,
            ...(client.hostResult && data.retrieval.reader_status ? {reader_status:data.retrieval.reader_status} : {}),
            ...(pause ? {capture_paused:true} : {}),
            ...(data.retrieval.history_withheld===true ? {history_withheld:true} : {}),
            ...(client.hostResult && client.unverifiedSpeaker===false && client.companionCuration &&
              companion && !client.automatic && !withhold && !recent.length &&
              data.retrieval.history_withheld_for==="relationship_report"
              ? {history_withheld_for:"relationship_report"} : {}),
            ...(protectedClient ? { conversation_scope: data.retrieval.conversation_scope } : {}) },
          ...(companion && data.agent_context !== undefined ? { agent_context: packet } : {}),
          ...(companion && client.hostResult && data.companion !== undefined ? { companion: data.companion } : {}),
        },
      };
    }
    if (name === "remember") {
      const thread_id = str(args.thread_id, "thread_id", 300);
      if (!Array.isArray(args.messages) || !args.messages.length || args.messages.length > 20)
        throw new ToolInputError("messages must hold 1-20 messages");
      const messages: unknown[] = args.messages;
      let receipt:string|undefined;
      const results = this.app.store.transaction(() => {
        const rows=messages.map(message => this.remember(actor, agent_id, thread_id, message, client));
        if (client.opinion===true && rows.length===2 && rows.every(r=>
            r.status==="accepted" && r.parts===1 && r.unchanged_parts===0))
          receipt=opinionPair(this.app.memory,actor,agent_id,thread_id,messages)?.receipt;
        return rows;
      });
      const stored = results.filter((r) => r.status === "accepted").length;
      return {
        content: [{ type: "text", text: `${stored} stored, ${results.length - stored} unchanged or skipped.\n` + JSON.stringify(results) }],
        ...(receipt ? {_meta:{"atlas/opinion-v1":receipt}} : {}),
        structuredContent: { results },
      };
    }
    if (name === "forget") {
      const thread_id = str(args.thread_id, "thread_id", 300);
      if (!Array.isArray(args.message_ids) || !args.message_ids.length || args.message_ids.length > 20)
        throw new ToolInputError("message_ids must hold 1-20 ids");
      const message_ids = args.message_ids.map((raw: unknown) => str(raw, "message_id", 80)) as string[];
      const results = this.app.store.transaction(() => {
        this.authorizeMessage(actor, agent_id, "delete");
        return message_ids.map(message_id => {
          const base = this.eventBase(actor, agent_id, thread_id, message_id);
          const parts = this.messageParts(actor, agent_id, thread_id, base, client).filter(row => row.operation === "upsert");
          for (const part of parts) this.deletePart(actor, agent_id, message_id, part);
          return { message_id, status: parts.length ? "deleted" : "not_found" };
        });
      });
      return { content: [{ type: "text", text: JSON.stringify(results) }], structuredContent: { results } };
    }
    // graph
    const query = args.query === undefined ? "" : str(args.query, "query", 300);
    const limit = args.limit ?? 30;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ToolInputError("limit must be an integer 1-100");
    if (args.include_history !== undefined && typeof args.include_history !== "boolean") throw new ToolInputError("include_history must be boolean");
    const { data,confirm } = await this.api(authorization, "/v1/memory/graph", {
      agent_id, query, limit, include_history: args.include_history === true,
      ...(client.unverifiedSpeaker===false ? {owner_view:true} : {}),
    });
    const graph = this.modelGraph(actor, agent_id, data);
    this.guardDelivery(actor,agent_id,client,confirm);
    return { content: [{ type: "text", text: JSON.stringify(graph) }], structuredContent: graph };
  }

  // Private episodes are exposed to models only through the budgeted recall
  // packet. A fact can share its source with an episode outside this graph
  // page, so check source jobs as well as the returned predicates.
  private modelGraph(actor: Actor, agent: string, data: ReturnType<typeof memoryGraph>) {
    const grants = this.app.memory.authorize(actor, agent, "read");
    if (!data.scopes.every(scope => grants.includes(scope)))
      throw new ApiError(403, "memory_grant_required", "Graph grants changed during lookup");
    const edges = data.edges.filter(edge => !isCompanionPredicate(edge.predicate));
    const jobs = [...new Set(edges.flatMap(edge => edge.sources.map((source: any) => source.job_id)))];
    const sources = jobs.length ? this.app.store.all(
      `SELECT j.id, ${witnessPredicates} AS predicates FROM json_each(?) ids
       CROSS JOIN memory_jobs j ON j.id=ids.value
       CROSS JOIN memory_events e ON e.id=j.event_pk AND e.workspace_id=? AND e.operation='upsert'
         AND e.status NOT IN ('forgotten','deleted','superseded')
       CROSS JOIN memory_heads h ON h.workspace_id=e.workspace_id AND h.client_id=e.client_id
         AND h.event_id=e.event_id AND h.event_pk=e.id
       WHERE EXISTS (SELECT 1 FROM memory_supports s WHERE s.event_pk=j.event_pk)`,
      JSON.stringify(jobs), actor.workspace_id) : [];
    // A concurrent forget can remove the private support between the API
    // read and projection. Never treat a vanished source as a public excerpt.
    if (sources.length !== jobs.length)
      throw new ApiError(409, "memory_source_changed", "Graph sources changed during lookup. Retry the lookup.", true);
    const privateJobs = new Set(sources.filter(privateWitness).map(row => row.id));
    for (const edge of edges) {
      for (const source of edge.sources) if (privateJobs.has(source.job_id)) source.excerpt = null;
    }
    const visible = new Set(edges.map(edge => edge.id));
    const endpoints = new Set(edges.flatMap(edge => [edge.source, edge.target]));
    const nodes = data.nodes.filter(node => endpoints.has(node.id)).map(node => ({
      ...node, types: node.types.filter((type: any) => visible.has(type.relation_id)),
    }));
    const changes = data.changes.filter(change => visible.has(change.target_id)).map(change => ({
      ...change, replacement_id: visible.has(change.replacement_id) ? change.replacement_id : null,
    }));
    return { ...data, nodes, edges, changes, page: { ...data.page, returned: edges.length } };
  }

  // The adapter reads prior contents and identities to decide whether to write.
  // Check current grants for no-op and missing-message results too.
  private authorizeMessage(actor: Actor, agent: string, action: "write" | "delete") {
    this.app.memory.authorize(actor, agent, action);
    this.app.memory.authorize(actor, agent, "read");
  }

  private eventBase(actor: Actor, agent: string, thread: string, message: string) {
    const original = `mcp:${agent}:${thread}:${message}`;
    if (!thread.includes(":") && !message.includes(":")) return original;
    // Preserve deployed identities. For new IDs containing separators, keep
    // (a:b, c) distinct from (a, b:c) and prevent a nested ID ending in
    // ":part:0" from implicitly referring to another message's evidence root.
    const existing = this.app.store.one(
      `SELECT 1 FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
       WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=? AND e.agent_id=? AND e.thread_id=?`,
      actor.workspace_id, CLIENT_ID, original + ":part:0", agent, thread);
    return existing ? original : `mcp-v2:${agent}:${hash(canonical([thread, message]))}`;
  }

  private messageParts(actor: Actor, agent: string, thread: string, base: string, client: Client) {
    // A binary PK range avoids LIKE case folding and scans only this prefix.
    // Only an exact numbered suffix identifies a part of the given message.
    const prefix = base + ":part:";
    const rows = this.app.store.all(
      `SELECT h.event_id,h.revision,e.operation,e.role,e.author_id,e.thread_id,e.roots_json,e.occurred_at,e.companion_curation,
         json_extract(e.metadata_json,'$.conversation_audience') as conversation_audience
       FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
       WHERE h.workspace_id=? AND h.client_id=? AND h.event_id>=? AND h.event_id<?
       AND e.agent_id=? AND e.thread_id=? ORDER BY h.event_id`,
      actor.workspace_id, CLIENT_ID, prefix, base + ":part;", agent, thread)
      .filter((row) => /^(?:0|[1-9]\d*)$/.test(row.event_id.slice(prefix.length)));
    // The author and assistant audience survive deletion. Check all parts,
    // even for an unchanged replay, before exposing any status or replacing a root.
    // This must work in both directions. An owner's replacement of a
    // guest message would otherwise inherit the guest's audience.
    if (client.unverifiedSpeaker !== undefined) {
      const author=client.unverifiedSpeaker ? "mcp:user:unknown" : "alex";
      const audience=client.unverifiedSpeaker ? "thread" : "agent";
      if (rows.some(part => part.role === "user" ? part.author_id !== author
          : part.role !== "assistant" || part.author_id !== "agent:"+agent || part.conversation_audience !== audience))
        throw new ApiError(403, "conversation_scope_required", "This message is outside the current conversation");
    }
    return rows;
  }

  private remember(actor: Actor, agent_id: string, thread_id: string, message: any, client: Client) {
    if (!message || typeof message !== "object") throw new ToolInputError("each message must be an object");
    const message_id = str(message.message_id, "message_id", 80);
    if (!["user", "assistant"].includes(message.role)) throw new ToolInputError("role must be user or assistant");
    if (typeof message.content !== "string" || !message.content.trim()) throw new ToolInputError("content must be nonempty text");
    const sentAt = message.occurred_at === undefined ? undefined : timestamp(message.occurred_at, "occurred_at");
    this.authorizeMessage(actor, agent_id, "write");
    // Origin fields can veto a machine message. They must never set the
    // accepted author's identity, audience, or curation permissions.
    if (automaticStatusNotification(message))
      return { message_id, status: "skipped", reason: "automatic_status_notification" };
    const base = this.eventBase(actor, agent_id, thread_id, message_id);
    // Source attribution is immutable across edits, including fresh tails
    // and messages whose prior content has been forgotten.
    const previous = this.messageParts(actor, agent_id, thread_id, base, client);
    const companionCuration = previous.length ? previous[0].companion_curation === 1 : client.companionCuration;
    const occurred_at = sentAt ?? previous[0]?.occurred_at ?? now();
    const owner = !client.unverifiedSpeaker && this.ownerAgent(actor, agent_id);
    const audience = message.role === "assistant"
      ? previous[0]?.conversation_audience ?? (owner ? "agent" : "thread")
      : undefined;
    if (previous.some(part => part.role !== message.role || part.author_id !== previous[0].author_id))
      throw new ApiError(409, "event_identity_conflict", "Message role and author must match the original message");
    const author_id = previous[0]?.author_id ?? (message.role === "assistant" ? `agent:${agent_id}`
      : owner ? "alex" : "mcp:user:unknown");
    const content = message.content as string;
    // Preflight all original and masked parts before touching an old
    // root. A shifted boundary cannot turn a refused notice into speech.
    const { pieces, original } = captureParts(content, piece =>
      automaticStatusNotification({ role: message.role, author_id, content: piece }) ||
      automaticStatusNotification({ role: message.role, author_id, content: redact(piece) }));
    const shortened = (original?.length ?? 0) > 1 && pieces.length === 1;
    if (!pieces.length)
      return { message_id, status: "skipped", reason: "automatic_status_notification" };
    // Replacing the first part withdraws all dependent evidence. Check any
    // required delete grant before writing even that first replacement.
    const stale = previous.filter(row => row.operation === "upsert" && Number(row.event_id.slice(base.length + 6)) >= pieces.length);
    if (stale.length) this.authorizeMessage(actor, agent_id, "delete");
    let accepted = 0, unchanged = 0;
    for (const [index, piece] of pieces.entries()) {
      const event_id = `${base}:part:${index}`;
      const head = this.app.store.one(
        `SELECT h.revision,e.content,e.role,e.author_id,e.operation,e.agent_id,e.thread_id,
          json_extract(e.metadata_json,'$.part_index') AS part_index, json_extract(e.metadata_json,'$.part_count') AS part_count,
          coalesce(json_extract(e.metadata_json,'$.atlas_partial_statement'),0) AS partial
         FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk
         WHERE h.workspace_id=? AND h.client_id=? AND h.event_id=?`, actor.workspace_id, CLIENT_ID, event_id);
      if (head && (head.agent_id !== agent_id || head.thread_id !== thread_id))
        throw new ApiError(409, "event_identity_conflict", "Event belongs to a different conversation");
      if (head && head.operation === "upsert" && head.content === redact(piece) && head.role === message.role &&
          head.author_id === author_id && head.part_index === index && head.part_count === pieces.length &&
          head.partial === Number(shortened)) {
        unchanged++; continue;
      }
      const body = {
        client_id: CLIENT_ID, event_id, revision: head ? head.revision + 1 : 1, operation: "upsert",
        agent_id, thread_id, role: message.role, author_id, occurred_at, observed_at: now(), content: piece,
        ...(companionCuration ? { companion_curation: true } : {}),
        causal_parent_ids: [], evidence_root_ids: [base],
        metadata: { source: "mcp", message_id, part_index: index, part_count: pieces.length,
          ...(shortened ? { atlas_partial_statement: 1 } : {}),
          ...(audience ? { conversation_audience: audience } : {}) },
      };
      if (this.writeEvent(actor, body).status === "accepted") accepted++; else unchanged++;
    }
    for (const row of stale) this.deletePart(actor, agent_id, message_id, row);
    return { message_id, status: accepted || stale.length ? "accepted" : "unchanged", parts: pieces.length, unchanged_parts: unchanged };
  }
}
