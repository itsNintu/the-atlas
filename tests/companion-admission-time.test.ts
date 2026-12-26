import { expect, setSystemTime, test } from "bun:test";
import { memoryGraph } from "../src/memory-graph.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const key = { subject: "Brass key", predicate: "stored_in", kind: "assertion" as const, scope: "user:alex" };
const current = "Where is the brass key?";
const history = "Where was the brass key before?";

for (const state of ["unknown start", "open", "correction"] as const)
  test("demotion fences graph history and recall with " + state, async () => {
    const f = companionFixture();
    try {
      setSystemTime(new Date(at(11)));
      const old = f.seed("old", at(9), "The brass key is in the velvet drawer.", { ...key, object: "velvet drawer" });
      if (state !== "open") f.seed("new", at(10), "The brass key is kept in the pocket.", {
        ...key, object: "pocket", valid_from: at(5),
        change: { type: state === "correction" ? "correction" : "state_change", target_ids: [old.id] },
      });
      setSystemTime(new Date(at(12)));
      const review = f.memory.reviewAdmission(f.actor, "wren", old.receipt.job_id, old.id, 1, "session_local_owner_correction");
      expect(review.demoted).toBe(true);
      setSystemTime();
      for (const day of [11, 12]) {
        const recorded_at = at(day);
        const before = day === 11;
        const graph = memoryGraph(f.memory, f.actor, {
          agent_id: "wren", valid_at: at(15), recorded_at, include_history: true,
        });
        expect(graph.edges.some(e => e.id === old.id)).toBe(before);
        if (before && state === "unknown start")
          expect(graph.edges.find(e => e.id === old.id)?.historical_start_unknown).toBe(true);
        for (const response_format of ["full", "native-v1"]) {
          const read = (q: string) => f.recall(q, at(15), { recorded_at, response_format });
          const packet = await read(state === "unknown start" ? history : current);
          expect(packet.context.includes("velvet drawer")).toBe(before);
          expect(JSON.stringify(packet.memories).includes(old.id)).toBe(before);
          if (state === "correction") {
            expect(packet.context).toContain("pocket");
            expect((await read("velvet drawer")).memories.length).toBe(before ? 1 : 0);
          }
        }
      }
      expect(f.memory.support({ id: old.id },at(11))).toHaveLength(1);
      expect(f.memory.support({ id: old.id })).toEqual([]);
      expect(f.store.all("SELECT event_pk FROM memory_supports WHERE memory_id=?",old.id)).toEqual([{event_pk:old.e.id}]);
    } finally { setSystemTime(); f.store.close(); }
  });

test("an independent restoration does not rewrite the intervening demoted snapshot", async () => {
  const f = companionFixture();
  try {
    const claim = { ...key, valid_from: at(9), object: "velvet drawer" };
    const first = "The brass key is in the velvet drawer.";
    setSystemTime(new Date(at(11)));
    const old = f.seed("old", at(9), first, claim);
    f.seed("new", at(10), "The brass key moved to the pocket on the fifth.", {
      ...key, object: "pocket", valid_from: at(5), change: { type: "state_change", target_ids: [old.id] },
    });
    setSystemTime(new Date(at(12)));
    f.memory.reviewAdmission(f.actor, "wren", old.receipt.job_id, old.id, 1, "session_local_owner_correction");
    setSystemTime(new Date(at(13)));
    expect(f.seed("confirmed", at(13), first, claim).id).toBe(old.id);
    setSystemTime();
    for (const day of [11, 12, 13]) {
      const recorded_at = at(day);
      const p = await f.recall(history, at(15), { recorded_at });
      expect(p.context.includes("unknown start")).toBe(day !== 12);
      const g = memoryGraph(f.memory, f.actor, { agent_id: "wren", valid_at: at(15), recorded_at, include_history: true });
      expect(g.edges.some(e => e.id === old.id)).toBe(day !== 12);
    }
    f.remove("confirmed");
    expect((await f.recall(history, at(15), { recorded_at: at(13) })).context).toBe("");
  } finally { setSystemTime(); f.store.close(); }
});
