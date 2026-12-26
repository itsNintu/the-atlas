import { join } from "node:path";
import { model, modelRoot, repository, verifyModel } from "./model.ts";

const protocol = "atlas-inference-v1";
const dimensions = 384;
const batchLimit = 24; // maximum decisions per Atlas curation call
const inputLimit = 20_000; // 16k query plus two short context fragments
const requestLimit = 1_000_000;
const concurrency = 4;
type Encode = (texts: string[]) => Promise<number[][]>;
type Envelope = { request_id: string; input: { texts: string[] } };

function valid(body: any): body is Envelope {
  const texts = body?.input?.texts;
  return body?.protocol === protocol && body.operation === "embed" &&
    typeof body.request_id === "string" && /^[\w.:-]{1,128}$/.test(body.request_id) &&
    body.input?.model === model && Array.isArray(texts) && texts.length > 0 &&
    texts.length <= batchLimit &&
    texts.every(t => typeof t === "string" && t.length <= inputLimit && t.trim()) &&
    texts.reduce((sum, t) => sum + t.length, 0) <= 131_072;
}

function verifyOutput(vectors: number[][], count: number) {
  if (!Array.isArray(vectors) || vectors.length !== count ||
      !vectors.every(row => Array.isArray(row) && row.length === dimensions &&
        row.every(Number.isFinite) && Math.abs(row.reduce((sum, x) => sum + x * x, 0) - 1) < 0.001))
    throw Error("Unexpected MiniLM output");
}

function json(value: object, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export function serve(encode: Encode, port = 8789) {
  let active = 0, rows = 0;
  const busy = () => json({ error: "encoder_busy" }, 503);
  const failed = () => json({ error: "encoding_failed" }, 503);
  return Bun.serve({
    hostname: "127.0.0.1", port, development: false,
    idleTimeout: 5, maxRequestBodySize: requestLimit,
    error: failed,
    async fetch(req, server) {
      const host = "127.0.0.1:" + server.port;
      const headers = req.headers;
      if (headers.get("host") !== host || ["origin","referer","sec-fetch-site","authorization","cookie"].some(k => headers.has(k)))
        return json({ error: "local_clients_only" }, 403);
      if (req.url === "http://" + host + "/health" && req.method === "GET")
        return json({ ready: true, model, dimensions });
      if (req.url !== "http://" + host + "/embed") return json({ error: "not_found" }, 404);
      if (req.method !== "POST") return json({ error: "post_required" }, 405);
      if (headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
          headers.has("content-encoding")) return json({ error: "json_required" }, 415);
      if (Number(headers.get("content-length")) > requestLimit) return json({ error: "too_large" }, 413);
      if (active >= concurrency) return busy();
      active++;
      let count = 0;
      try {
        const body: unknown = await req.json().catch(() => null);
        if (!valid(body)) return json({ error: "invalid_embedding_request" }, 400);
        if (rows + body.input.texts.length > batchLimit) return busy();
        count = body.input.texts.length;
        rows += count;
        const vectors = await encode(body.input.texts);
        verifyOutput(vectors, count);
        return json({ protocol, request_id: body.request_id, output: { model, vectors } });
      } catch {
        // Some loader and inference errors include input. Never forward or log them.
        return failed();
      } finally {
        active--;
        rows -= count;
      }
    },
  });
}

async function start() {
  const port = Number(Bun.argv[2] ?? 8789);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid port");
  const packageName = "@huggingface/transformers";
  const manifest = Bun.file(join(import.meta.dir, "node_modules", packageName, "package.json"));
  if (!await manifest.exists() || (await manifest.json()).version !== "3.8.1")
    throw Error("Install the pinned dependencies first");
  await verifyModel();
  // Keep the optional encoder entirely out of the core install and the Worker.
  const { env, pipeline } = await import(packageName);
  env.allowRemoteModels = false;
  env.localModelPath = modelRoot;
  env.useFSCache = env.useBrowserCache = env.useCustomCache = false;
  const extractor = await pipeline("feature-extraction", repository, {
    device: "cpu", dtype: "q8", local_files_only: true,
    session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 },
  });
  // Match the original sentence-transformers model's 256 WordPiece limit.
  // The generic ONNX tokenizer advertises 512, which more than doubles the
  // cost of attention for long batches and can exceed Atlas's 3 s deadline.
  extractor.tokenizer.model_max_length = 256;
  const encode: Encode = async texts => (await extractor(texts, { pooling: "mean", normalize: true })).tolist();
  try {
    verifyOutput(await encode(["Synthetic startup sample"]), 1);
    const server = serve(encode, port);
    console.log(`Ready for ${model} on ${server.url}embed`);
    const stop = async () => {
      await server.stop();
      await extractor.dispose();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } catch (error) {
    await extractor.dispose();
    throw error;
  }
}

if (import.meta.main) {
  try {
    await start();
  } catch {
    console.error("Cannot start local embeddings. Check the pinned install, verified model, CPU runtime and loopback port.");
    process.exitCode = 1;
  }
}
