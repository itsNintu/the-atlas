import { ApiError } from "./errors.ts";
import type { Memory } from "./memory.ts";
import { MCP_PROTOCOL_VERSIONS } from "./mcp.ts";
import { callHostedTool, hostedInstructions, hostedTools, toolOutput, type HostedAccess } from "./hosted-mcp-tools.ts";
export { hostedDocument } from "./hosted-mcp-tools.ts";

interface OAuth {
  challenge: string;
  authenticate(request: Request): Promise<HostedAccess>;
}

const current = "2026-07-28";
const versions = [current, ...MCP_PROTOCOL_VERSIONS];
const protocol = "io.modelcontextprotocol/protocolVersion";
const capabilities = "io.modelcontextprotocol/clientCapabilities";
const server = { name: "the-atlas", version: "0.1.0-alpha.1" };
const description = { capabilities: { tools: {} }, instructions: hostedInstructions };
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
type Id = string | number | null;

function error(id: Id, status: number, code: number, message: string, extra = {}, data?: unknown) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message, data } }, { status, headers: { ...headers, ...extra } });
}

function record(value: unknown): value is Record<string, any> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const maxBytes = 64 * 1024;
const maxRecallBytes = 12 * 1024;
async function readMessage(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes)
    return error(null, 413, -32600, "Request too large");
  const reader = request.body?.getReader();
  if (!reader) return error(null, 400, -32700, "Missing JSON body");
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0, raw = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return error(null, 413, -32600, "Request too large");
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode()) as unknown;
  } catch {
    return error(null, 400, -32700, "Invalid JSON body");
  } finally {
    reader.releaseLock();
  }
}

function headerName(raw: string | null) {
  if (!raw || !/^[\x20-\x7e]+$/.test(raw)) return;
  if (!raw.startsWith("=?base64?")) return raw;
  if (!/^=\?base64\?[A-Za-z0-9+/]+={0,2}\?=$/.test(raw)) return;
  try {
    const bytes = Uint8Array.from(atob(raw.slice(9, -2)), c => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return; }
}

// Stateless Streamable HTTP. Legacy clients negotiate via initialize, newer
// clients provide their protocol version and capabilities on each request.
export class HostedMcp {
  constructor(private memory: Memory, private oauth: OAuth) {}

  async fetch(request: Request): Promise<Response> {
    const origin = request.headers.get("origin");
    if (origin !== null && origin !== new URL(request.url).origin)
      return error(null, 403, -32000, "Origin not allowed");
    if (request.method !== "POST")
      return error(null, 405, -32000, "POST required", { Allow: "POST" });

    let id: Id = null;
    try {
      const access = await this.oauth.authenticate(request);
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return error(null, 415, -32700, "Content-Type application/json required");
      const message = await readMessage(request);
      if (message instanceof Response) return message;
      if (!record(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string" ||
          !message.method || "result" in message || "error" in message ||
          ("id" in message && typeof message.id !== "string" && !Number.isSafeInteger(message.id)))
        return error(null, 400, -32600, "Invalid JSON-RPC request");
      id = message.id ?? null;
      const { method, params = {} } = message;
      if (!record(params) || ("_meta" in params && !record(params._meta)))
        return error(id, 400, -32602, "Invalid params");
      const meta = params._meta ?? {};
      const version = request.headers.get("mcp-protocol-version");
      const modern = version === current || protocol in meta || capabilities in meta || method === "server/discover";
      if (version !== null && !versions.includes(version))
        return error(id, 400, -32022, "Unsupported protocol version", {}, { requested: version, supported: versions });
      if (modern && (typeof meta[protocol] !== "string" || !record(meta[capabilities])))
        return error(id, 400, -32602, "Protocol version and client capabilities required");
      const name = request.headers.get("mcp-name");
      const mirrored = request.headers.get("mcp-method");
      const expected = method === "tools/call" || method === "prompts/get" ? params.name
        : method === "resources/read" ? params.uri : undefined;
      if ((modern && version !== meta[protocol]) ||
          ((modern || mirrored !== null) && mirrored !== method) ||
          ((modern || name !== null) && (expected === undefined ? name !== null : headerName(name) !== expected)))
        return error(id, 400, -32020, "MCP headers do not match the request");
      if (id === null) {
        if (!modern && method.startsWith("notifications/")) return new Response(null, { status: 202, headers });
        return error(null, 400, -32600, "A request id is required");
      }

      const stamp = this.memory.store.readStamp();
      let result;
      if (method === "initialize" && !modern) {
        const requested = params.protocolVersion;
        result = { ...description, serverInfo: server,
          protocolVersion: MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0] };
      } else if (method === "server/discover") result = { ...description, supportedVersions: versions };
      else if (method === "ping") result = {};
      else if (method === "tools/list") result = { tools: hostedTools };
      else if (method === "tools/call") {
        if (typeof params.name !== "string" || ("arguments" in params && !record(params.arguments)) ||
            Object.keys(params).some(key => !["name", "arguments", "_meta"].includes(key)))
          return error(id, 400, -32602, "Invalid tool request");
        result = callHostedTool(this.memory, access, params.name, params.arguments ?? {});
        if (!result) return error(id, modern ? 400 : 200, -32602, "Unknown tool");
      } else return error(id, modern ? 404 : 200, -32601, "Method not found");

      const serialize = (value: object) => JSON.stringify({
        jsonrpc: "2.0", id, result: modern
          ? { ...value, resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": server } }
          : value,
      });
      let body = serialize(result);
      let recallCount: number | undefined;
      if (method === "tools/call" && params.name === "recall") {
        // Include the escaped text mirror, protocol metadata and caller-supplied id.
        // Drop whole lower-ranked citations so both representations stay in sync.
        const rows = "structuredContent" in result && record(result.structuredContent)
          ? result.structuredContent.results : undefined;
        while (Buffer.byteLength(body) > maxRecallBytes) {
          if (!Array.isArray(rows) || rows.length <= 1)
            return error(null, 400, -32600, "Use a shorter request id");
          rows.pop();
          body = serialize(toolOutput({ results: rows }));
        }
        if (Array.isArray(rows)) recallCount = rows.length;
      }
      const response = new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
      // Recheck the grant and the evidence after serialization. No async gap
      // between this check and returning the finished response.
      access.confirm();
      if (stamp !== this.memory.store.readStamp())
        return error(id, 409, -32000, "Memory changed during lookup. Retry the request.");
      // A live tail can verify delivery size without logging queries, identifiers or content.
      if (access.grokBot && recallCount !== undefined) {
        console.info(JSON.stringify({ event: "atlas_grok_recall", results: recallCount, bytes: Buffer.byteLength(body),
          private_only: access.scopes.length === 1 && access.scopes[0] === "agent:" + access.agent }));
      }
      return response;
    } catch (cause) {
      if (cause instanceof ApiError) {
        if (cause.status === 401 || cause.status === 403)
          return error(id, cause.status, -32001, "Atlas authorization required", { "WWW-Authenticate": this.oauth.challenge });
        if (cause.status === 429) return error(id, 429, -32000, "Too many requests");
        if (cause.status === 503) return error(id, 503, -32000, "Atlas authorization temporarily unavailable");
      }
      return error(id, 500, -32603, "Unable to process request");
    }
  }
}
