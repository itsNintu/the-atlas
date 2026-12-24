import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { companionFixture } from "./companion-fixture.ts";

test("a strict ES2022 host can compile the copied clients and run the emitted message loop", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-ts-host-"));
  const path = (name: string) => join(dir, name);
  try {
    for (const name of ["client.ts", "conversation.ts", "message-loop.ts", "review.ts", "review-terms.ts", "review-data.json"])
      copyFileSync(join(import.meta.dir, "../plugins/atlas-companion", name), path(name));
    writeFileSync(path("package.json"), JSON.stringify({ type: "module" }));
    // No Atlas, Node or Bun globals. Bun's default project also enables
    // noUncheckedIndexedAccess, which the Atlas project itself does not.
    writeFileSync(path("tsconfig.json"), JSON.stringify({ compilerOptions: {
      target: "ES2022", module: "NodeNext", lib: ["ES2022", "DOM"], types: [],
      strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true,
      resolveJsonModule: true, rewriteRelativeImportExtensions: true,
      skipLibCheck: true, outDir: "dist", noEmitOnError: true,
    }}));
    const check = Bun.spawnSync([process.execPath, "--no-env-file", require.resolve("typescript/bin/tsc")], {
      cwd: dir, env: {}, stdout: "pipe", stderr: "pipe", timeout: 15_000,
    });
    expect(check.exitCode, check.stdout.toString() + check.stderr.toString()).toBe(0);
    const { openMessageLoop } = await import(path("dist/message-loop.js")) as
      typeof import("../plugins/atlas-companion/message-loop.ts");
    const { reviewCompanionDraft } = await import(path("dist/review.js")) as
      typeof import("../plugins/atlas-companion/review.ts");
    expect(reviewCompanionDraft("I’ll remember you forever.").status).toBe("review");

    const fixture = companionFixture(), app = new App(fixture.store);
    app.memory = fixture.memory;
    const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = fixture.actor.workspace_id + "/wren";
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: r => app.fetch(r) });
    try {
      fixture.seed("welcome", new Date(Date.now() - 86_400_000).toISOString(),
        "I was glad we could disagree about the new lamp.", { predicate: "personal_moment" });
      const prompts: string[] = [];
      const loop = await openMessageLoop({
        endpoint: server.url.origin + "/mcp", token: fixture.owner.token, agent_id: "wren",
        workspace_id: fixture.actor.workspace_id, thread_id: "studio", audience: "private",
        verified_owner: true, companion: true, companion_details: true,
      }, {
        async compose(_text, turn) { prompts.push(turn.trusted.join(" ")); return "Draft"; },
        display() { return undefined; },
        showNotice() { throw Error("Unexpected notice"); },
        blockRecording() { throw Error("Unexpected recording veto"); },
        memoryStatus(s) { expect(s).toBe("available"); },
      });
      await loop.onMessage({ message_id: "trust", role: "user", content: "Do you think you can trust me now?" });
      loop.close();
      expect(prompts[0]).toContain("welcomed disagreement");
    } finally {
      if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
      await server.stop(true);
      fixture.store.close();
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20_000);
