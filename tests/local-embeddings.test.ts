import { expect, test } from "bun:test";
import { model, readPinned } from "../examples/local-embeddings/model.ts";
import { serve } from "../examples/local-embeddings/server.ts";

// Default tests use only loopback and deliberately failing callbacks. The
// actual pinned model is exercised separately by the opt-in hybrid benchmark.
const sample = "Synthetic blue hiking trail";
const request = {
  protocol: "atlas-inference-v1", operation: "embed", request_id: "inference_receipt",
  input: { texts: [sample], model },
};
const json = { "Content-Type": "application/json" };
const post = (body: unknown = request, headers: Record<string, string> = json) =>
  ({ method: "POST", headers, body: JSON.stringify(body) });

test("the local encoder setup requires exact bytes and digest, and cancels a growing response", async () => {
  const hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"; // SHA-256 of abc
  const pinned = (r: Response) => readPinned(r, 3, hash);
  expect(await pinned(new Response("abc"))).toEqual(new TextEncoder().encode("abc"));
  for (const r of [new Response("ab"), new Response("abd"), new Response("abc", { status: 404 })])
    await expect(pinned(r)).rejects.toThrow();
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(2)); },
    cancel() { cancelled = true; },
  });
  await expect(pinned(new Response(stream))).rejects.toThrow("too large");
  expect(cancelled).toBe(true);
});

test("loopback service rejects unexpected hosts, browser clients, credentials and invalid envelopes before encoding", async () => {
  let calls = 0;
  const server = serve(async () => { calls++; throw Error(sample); }, 0);
  const url = new URL("/embed", server.url);
  try {
    expect(server.hostname).toBe("127.0.0.1");
    const health = await fetch(new URL("/health", url));
    expect(await health.json()).toEqual({ ready: true, dimensions: 384, model });
    for (const [name, value] of Object.entries({
      host: "elsewhere.invalid", origin: "null", referer: "https://elsewhere.invalid",
      "sec-fetch-site": "cross-site", authorization: "synthetic", cookie: "test=synthetic",
    })) {
      const r = await fetch(url, post(request, { ...json, [name]: value }));
      expect(r.status).toBe(403);
      expect(r.headers.has("access-control-allow-origin")).toBe(false);
      await r.body?.cancel();
    }
    expect((await fetch(url)).status).toBe(405);
    expect((await fetch(url + "?debug=true", post())).status).toBe(404);
    expect((await fetch(url, post(request, {}))).status).toBe(415);
    expect((await fetch(url, { ...post(), body: "x".repeat(1_000_001) })).status).toBe(413);
    expect((await fetch(url, { ...post(), body: "{" })).status).toBe(400);
    const invalid = [
      null, {}, { ...request, protocol: "wrong" }, { ...request, operation: "curate" },
      { ...request, request_id: "unsafe\nid" }, { ...request, request_id: "a".repeat(129) },
      { ...request, input: { texts: [sample], model: "another-model" } },
      ...[null, [], [0], [null], ["   "], ["a".repeat(20001)], Array(25).fill(sample),
        Array(24).fill("a".repeat(6000))].map(texts => ({ ...request, input: { model, texts } })),
    ];
    for (const body of invalid) {
      const r = await fetch(url, post(body));
      expect(r.status).toBe(400);
      expect(await r.text()).not.toContain(sample);
    }
    expect(calls).toBe(0);
    const r = await fetch(url, post());
    expect(r.status).toBe(503);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ error: "encoding_failed" });
    expect(calls).toBe(1);
  } finally { await server.stop(true); }
});

test("the encoder limits in-flight requests and aggregate rows, then frees both slots on failure", async () => {
  for (const [parallel, batch] of [[4, 1], [1, 24]]) {
    const ready = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    let calls = 0;
    const server = serve(async () => {
      if (++calls === parallel) ready.resolve();
      await release.promise;
      throw Error(sample);
    }, 0);
    const url = new URL("/embed", server.url);
    const batchRequest = { ...request, input: { texts: Array(batch).fill(sample), model } };
    const pending = Array.from({ length: parallel }, () => fetch(url, post(batchRequest)));
    try {
      await ready.promise;
      const overflow = await fetch(url, post());
      expect(overflow.status).toBe(503);
      expect(await overflow.json()).toEqual({ error: "encoder_busy" });
      expect(calls).toBe(parallel);
      release.resolve();
      for (const r of await Promise.all(pending)) expect(await r.json()).toEqual({ error: "encoding_failed" });
      const retry = await fetch(url, post(batchRequest));
      expect(await retry.json()).toEqual({ error: "encoding_failed" });
      expect(calls).toBe(parallel + 1);
    } finally {
      release.resolve();
      await Promise.allSettled(pending);
      await server.stop(true);
    }
  }
});
