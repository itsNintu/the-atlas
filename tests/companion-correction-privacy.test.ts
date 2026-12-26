import { expect, test } from "bun:test";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import type { Decision } from "../src/inference.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const query = "Where is the brass key?";
const fact = (object: string) =>
  ({ kind: "assertion" as const, subject: "Brass key", predicate: "stored_in", object });
const correction = "The brass key was always on the blue desk, never in the red safe.";
const personal = "I am grieving because the brass key was always on the blue desk, never in the red safe.";

function corrected(f: ReturnType<typeof companionFixture>, content: string, options = {}) {
  const old = f.seed("mistake", at(1), "The brass key is in the red safe.", fact("red safe"));
  const current = f.seed("fixed", at(2), content, {
    ...fact("blue desk"), change: { type: "correction", target_ids: [old.id] },
  }, options);
  const change = f.store.one("SELECT * FROM memory_changes WHERE target_id=?", old.id);
  function episode(subject: string, predicate: string, object: string) {
    const decision: Decision = {
      ...current.decision, kind: "episode", subject, predicate, object, change: undefined,
    };
    expect(companionEpisodeAllowed(decision, current.e)).toBe(true);
    f.worker.apply(current.e, decision, undefined, "disabled", f.memory.authorize(f.actor, "wren"));
  }
  return { old, current, change, episode };
}

test("an intimate correcting sentence stays out of recall while the correction, clocks and source identity survive", async () => {
  const f = companionFixture();
  const prior = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    const { old, current, change, episode } = corrected(f, personal);
    episode("Speaker", "shared_experience", personal);
    const app = new App(f.store);
    app.memory = f.memory;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = f.actor.workspace_id + "/wren";
    const client = atlasCompanion({ endpoint: "https://example.invalid/mcp", token: f.owner.token,
      embedding_wait_ms: 0, fetch: request => app.fetch(request) });
    for (const companion of [false, true]) {
      for (const response_format of ["full", "native-v1"]) {
        const packet = await f.recall(query, at(4), { companion, response_format, unverified_speaker: false });
        expect(packet.context).toContain("blue desk");
        expect(packet.context).toContain("never-true, not a former state: Brass key | stored_in | red safe");
        expect(packet.memories.map(m => m.id)).toEqual([current.id]);
        const memory = packet.memories[0];
        expect(memory.corrections[0]).toMatchObject({
          change_id: change.id, target_id: old.id, meaning: "never_true_not_former_state",
          effective_at: at(2), recorded_at: change.recorded_at,
          source: { event_id: "fixed", revision: 1, role: "user", occurred_at: at(2) },
        });
        if (response_format === "full") {
          expect(memory.corrections[0].excerpt).toBeNull();
          expect(memory.supports[0]).toMatchObject({ event_id: "fixed", excerpt: null });
        }
        expect(JSON.stringify(packet)).not.toContain("grieving");
      }
      const packet = await client.beforeTurn({ thread_id: "home", query, companion });
      expect(packet.agent_context).toContain("blue desk");
      expect(packet.agent_context).toContain("red safe");
      expect(JSON.stringify(packet)).not.toContain("grieving");
    }
    expect(f.memory.support({ id: current.id })[0].excerpt).toBe(personal);
    expect(f.store.one("SELECT * FROM memory_changes WHERE id=?", change.id)).toEqual(change);
  } finally {
    if (prior === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = prior;
    f.store.close();
  }
});

test("reprocessing a mixed source hides its excerpt without counting a job as another witness", async () => {
  const f = companionFixture();
  try {
    const reason = "the station has a quiet platform";
    const { current, episode } = corrected(f, "I favor train trips because " + reason + ". " + correction, assistant);
    const other = f.seed("separate", at(2), "The brass key is on the blue desk.", fact("blue desk"));
    expect(other.id).toBe(current.id);
    const before = await f.recall(query);
    expect(before.memories[0].supports.filter((s:any)=>s.event_id==="fixed").map((s:any)=>s.job_id))
      .toEqual([current.receipt.job_id]);
    const job = f.memory.reprocess(f.actor, "wren", current.receipt.job_id, 1, "synthetic_check");
    episode("train trips", "agent_favors", reason);
    f.store.run("UPDATE memory_events SET content=NULL WHERE id=?", current.e.id);
    for (const recorded_at of [undefined, before.recorded_at]) {
      const packet = await f.recall(query, at(4), { recorded_at });
      const [memory] = packet.memories;
      expect(memory.corrections[0].excerpt).toBeNull();
      expect(JSON.stringify(packet)).not.toContain(reason);
      const mixed = memory.supports.filter((s: any) => s.event_id === "fixed");
      // Like the graph, support identifies the current job for this
      // revision. The previous job survives only in the audit trail.
      expect(mixed.map((s: any) => s.job_id)).toEqual([job.job_id]);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",current.receipt.job_id).status).toBe("succeeded");
      expect(mixed.every((s: any) => s.excerpt === null)).toBe(true);
      expect(memory.supports.find((s: any) => s.event_id === "separate").excerpt).toBe(other.e.content);
    }
  } finally { f.store.close(); }
});

test("a factual correction with no dedicated episode keeps its ordinary excerpt after raw retention", async () => {
  const f = companionFixture();
  try {
    const { current } = corrected(f, correction);
    f.store.run("UPDATE memory_events SET content=NULL WHERE id=?", current.e.id);
    const packet = await f.recall(query);
    expect(packet.context).toContain(correction);
    expect(packet.memories[0].corrections[0].excerpt).toBe(correction);
    expect(packet.memories[0].supports[0].excerpt).toBe(correction);
  } finally { f.store.close(); }
});
