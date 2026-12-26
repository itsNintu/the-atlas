import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { companionStory } from "../examples/companion.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const question="How has our relationship changed?";

test("a relationship question has a dated, revocable answer without disclosing the underlying dialogue", async () => {
  const f = companionFixture();
  try {
    const empty = await f.recall(question);
    expect(empty.companion?.reflection).toMatchObject({focus:"relationship", observations:[]});
    expect(empty.agent_context).toContain("No shared personal history surfaced");
    f.seed("trust",at(2),"I trust you. I found the violet postcard.");
    f.seed("other",at(3),"I love you.",{}, {author_id:"guest",thread_id:"other"});
    f.seed("echo",at(4),"I love you.",{}, assistant);
    f.seed("break",at(5),"You betrayed my trust. We discussed the violet postcard.");
    f.seed("repair",at(7),"I can trust you again.");
    const alone = await f.recall(question,at(3));
    expect(alone.agent_context).toContain("one day");
    const strained = await f.recall(question,at(6));
    expect(strained.agent_context).toContain("unresolved");
    const now = await f.recall(question,at(8));
    expect(now.companion?.reflection?.observations.map(m=>m.source.event_id)).toEqual(["trust","break","repair"]);
    expect(now.companion?.response.milestones_included).toBe(true);
    expect(now.agent_context).toContain("2026-01-05 rupture");
    expect(now.agent_context).toContain("2026-01-07 repair");
    expect(JSON.stringify(now)).not.toMatch(/violet|postcard|You betrayed|I love you|I trust you/i);
    expect(now.agent_context).not.toMatch(/\bevent_|\bmemory_|guest/);
    expect(now.memories).toHaveLength(0);
    for (const token_budget of [0,1,8,32,64,80,100,101,128,220]) {
      const r = await f.recall(question,at(8),{token_budget});
      const text = r.agent_context!;
      expect(r.tokens_used).toBe(memoryTokens(text));
      expect(r.tokens_used).toBeLessThanOrEqual(token_budget);
      // A clipped sequence must not leave the hurt without the repair.
      expect(text.includes("2026-01-05")).toBe(text.includes("2026-01-07"));
    }
    f.remove("repair");
    expect((await f.recall(question,at(8))).agent_context).toEqual(strained.agent_context);
    f.remove("break");
    f.remove("trust");
    expect((await f.recall(question)).agent_context).toEqual(empty.agent_context);
  } finally { f.store.close(); }
});

test("a check-in describes a temporary response. A greeting, quote and factual question stay distinct", async () => {
  const f=companionFixture();
  try {
    f.seed("mood",at(1),"I'm thrilled about the surprise. I feel proud.");
    const immediate=await f.recall("How are you feeling today?",at(1,13));
    expect(immediate.companion?.reflection).toMatchObject({focus:"check_in",observations:[]});
    expect(immediate.companion?.mood.valence).toBeGreaterThan(0.22);
    expect(immediate.agent_context).not.toContain("surprise");
    const later=await f.recall("How have you been since we last spoke?",at(90));
    expect(later.companion?.mood.valence).toBe(0);
    expect(later.agent_context).not.toEqual(immediate.agent_context);
    for(const q of ['Hello', 'Where is the surprise?', 'He asked me, “How are you feeling?”',
      'Write a scene. How has our relationship changed?', 'What is the relationship between mass and gravity?']) {
      expect((await f.state(q)).reflection,q).toBeNull();
    }
    for(const q of ["Let's call it a day.", "Can we change the subject?", "Stop saving my messages."]) {
      const r=await f.recall(q);
      expect(r.companion?.reflection).toBeNull();
      expect(r.companion?.grounding.sources).toEqual([]);
    }
  } finally { f.store.close(); }
});

test("the public portable MCP example gets real packets from an empty database through final erasure",async()=>{
  const steps=await companionStory();
  expect(steps.length).toBeGreaterThanOrEqual(16);
  expect(steps.find(s=>s.scene==="Looking back")?.source_messages).toContain("breach");
  expect(steps.filter(s=>s.view).map(s=>s.view)).toEqual(["favor","mixed","oppose"]);
  expect(steps.every(s=>s.tokens<=220 && s.tokens===memoryTokens(s.agent_context))).toBe(true);
  expect(steps.at(-1)?.source_messages).toEqual([]);
});
