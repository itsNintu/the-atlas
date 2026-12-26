import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { MemoryWorker } from "../src/memory.ts";
import { ATLAS_RESPONSES_URL } from "../src/native-luna.ts";
import { hash } from "../src/store.ts";
import { fixture } from "./helpers.ts";

type Change = "near_expiry" | "expired_during_admission" | "account_changed_during_admission" | "renewed_during_admission" | 401 | 403;

async function trial(change: Change) {
  const { app, store, call } = await fixture();
  const home = mkdtempSync(join(tmpdir(), "atlas-subscription-"));
  let current = "";
  const signIn = (seconds: number, account = "first") => {
    const payload = Buffer.from(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + seconds,
      "https://api.openai.com/auth": { chatgpt_account_id: account },
    })).toString("base64url");
    current = "local." + payload + ".fixture";
    writeFileSync(join(home, "auth.json"), JSON.stringify({ tokens: {
      access_token: current, refresh_token: "synthetic", account_id: account,
    } }), { mode: 0o600 });
  };
  const env = {
    THE_ATLAS_WORKER: "true", THE_ATLAS_NATIVE_WORKER: "true", THE_ATLAS_OPENAI_ROUTE: "subscription",
    THE_ATLAS_OAUTH_READ_ONLY: "true", THE_ATLAS_CODEX_HOME: home, THE_ATLAS_EMBEDDING_DISABLED: "true",
    THE_ATLAS_JEV_API_KEY: "synthetic-jev-key", THE_ATLAS_JEV_URL: "http://127.0.0.1:1/jev",
    THE_ATLAS_MCP_OWNER_AGENTS: "wren", OPENAI_API_KEY: "synthetic-ambient-key",
  };
  const previous = Object.keys(env).map(key => [key, process.env[key]] as const);
  const original = globalThis.fetch;
  const requests: string[] = [];
  try {
    Object.assign(process.env, env);
    signIn(3600);
    // Reject all network dispatches. An unavailable admission normally
    // continues to native extraction. No provider answer is manufactured.
    globalThis.fetch = (async (url: unknown, init?: RequestInit): Promise<Response> => {
      if (String(url) === env.THE_ATLAS_JEV_URL) {
        requests.push("jev");
        if (change === "expired_during_admission") signIn(-1);
        if (change === "account_changed_during_admission") signIn(3600, "second");
        if (change === "renewed_during_admission") signIn(7200);
      } else if (url === ATLAS_RESPONSES_URL) {
        const renewed = new Headers(init?.headers).get("authorization") === "Bearer " + current;
        requests.push(renewed ? "subscription" : "stale");
        if (typeof change==="number") return new Response(null,{status:change});
      } else requests.push("other");
      throw Error("offline");
    }) as typeof fetch;
    const token = crypto.randomUUID(), agent_id = "wren";
    const provision = await call("POST", "/v1/memory/agents", { agent_id, name: "Wren", token_hash: hash(token) });
    expect(provision.status).toBe(200);
    const client = atlasCompanion({ endpoint: "http://localhost/mcp", token, companion: true, companion_curation: true,
      fetch: request => app.fetch(request) });
    await client.verifyAgent(agent_id, provision.body.data.workspace_id);
    const worker = new MemoryWorker(store,app.memory.inference);
    await worker.runOnce();
    const receipt = await client.remember({ thread_id: "one", messages: [
      { role: "user", message_id: "tea", content: "I drink green tea every morning." },
      { role: "user", message_id: "cup", content: "I broke my favorite teacup yesterday." },
    ] });
    expect(receipt.accepted).toBe(2);
    async function jobs() {
      const result = await call("GET", "/v1/memory/jobs?agent_id=wren", undefined, token);
      expect(result.status).toBe(200);
      return result.body.data as { id: string; status: string; attempts: number }[];
    }
    const ids = (await jobs()).map(j => j.id).sort();
    expect(ids).toHaveLength(2);
    if (change === "near_expiry") signIn(10);
    await worker.runOnce();
    if (change === "renewed_during_admission") {
      expect(requests).toEqual(["jev", "subscription"]);
      return;
    }
    const diagnostics=async (ready:boolean)=>{
      const status=await call("GET","/v1/status",undefined,token);
      const discovery=await call("GET","/v1/memory/connector",undefined,token);
      expect(status.status).toBe(200);
      expect(discovery.status).toBe(200);
      const digestion=ready?"configured":"native_auth_required";
      const luna={state:ready?"available":"not_configured"};
      expect(status.body.memory_inference).toMatchObject({digestion,availability:{luna}});
      expect(discovery.body.data).toMatchObject({digestion,providers:{luna}});
      for (const secret of [home,current,"synthetic-ambient-key","synthetic-jev-key"])
        expect(JSON.stringify([status.body,discovery.body])).not.toContain(secret);
    };
    await diagnostics(false);
    // The first job must still go first, even when it is due immediately.
    store.run("UPDATE memory_jobs SET available_at=0");
    await worker.runOnce();
    const after = await jobs();
    expect(after.map(j => j.id).sort()).toEqual(ids);
    expect({
      requests,
      pending: after.filter(j => ["queued", "retry"].includes(j.status)).length,
      attempts: after.map(j => j.attempts),
    }).toEqual({ requests: change === "near_expiry" ? [] : typeof change==="number" ? ["jev","subscription"] : ["jev"],
      pending: 2, attempts: [0, 0] });
    requests.length=0;
    signIn(7200);
    await diagnostics(true);
    expect(requests).toEqual([]);
    // Use the original admission after a renewal. Even a failed dispatch
    // proves only the original job resumes and the successor stays queued.
    expect(await worker.runOnce()).toBe(true);
    expect(requests).toEqual(change==="near_expiry"?["jev","subscription"]:["subscription"]);
    expect((await jobs()).map(j=>j.id).sort()).toEqual(ids);
    expect(store.one("SELECT j.attempts,j.status FROM memory_jobs j JOIN memory_events e ON e.id=j.event_pk WHERE e.content=?","I broke my favorite teacup yesterday."))
      .toEqual({attempts:0,status:"queued"});
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    store.close();
    rmSync(home, { recursive: true, force: true });
  }
}

test("read-only subscription expiry defers existing jobs before sending dialogue to JEV",
  () => trial("near_expiry"));
test("read-only subscription expiry during admission preserves the current job and its successor",
  () => trial("expired_during_admission"));
test("switching the subscription account during the first admission blocks dispatch and preserves jobs",
  () => trial("account_changed_during_admission"));
test("same-account renewal during admission lets the worker use the renewed sign-in",
  () => trial("renewed_during_admission"));
for (const status of [401,403] as const)
  test("a rejected read-only sign-in waits for renewal after HTTP "+status,()=>trial(status));
