import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { halfLifeDays } from "../src/companion-state.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const close = "I trust you. I love you. I appreciate your help.";
const bright = "I am happy. I feel in awe.";
const loss = "I am grieving. I put away the little blue thimble.";
const care = "Do you care about me?";
const relationship = "How has our relationship changed?";
type Story = ReturnType<typeof companionFixture>;

function visits(f: Story, n: number, text: string, first = 1, role: Record<string, unknown> = {}) {
  f.store.transaction(() => {
    for (let day = first; day < first + n; day++) {
      const row = f.seed("visit-" + day, at(day), text, {}, { ...role, thread_id: "visit-" + day });
      expect(companionEpisodeAllowed(row.decision, row.e)).toBe(true);
    }
  });
}

test("a busy history can sustain warmth without making the relationship immune to a long break", async () => {
  const f = companionFixture();
  try {
    visits(f, 48, close);
    const first = await f.state("Hello", at(48));
    expect(first.response.tone).toContain("affectionate");
    const familiar = await f.state("Hello", at(48 + halfLifeDays.familiarity));
    expect(familiar.relationship.familiarity).toBeCloseTo(first.relationship.familiarity / 2, 2);
    expect(familiar.response.tone).toContain("Warm familiarity");
    const later = await f.state(care, at(48 + 2 * halfLifeDays.familiarity));
    expect(later.response.tone).not.toMatch(/established bond through|ongoing acquaintance/);
    expect(later.relationship.days_with_evidence).toBe(48);
    expect(later.emotions.love).toBeLessThan(0.01);
    expect(later.character.warmth).toBeLessThan(familiar.character.warmth);
    expect((await f.state(relationship, at(1200))).reflection?.observations.map(o => o.source.event_id))
      .toEqual(["visit-1", "visit-48"]);
    // A single return cannot undo years of quiet. New independent contact can.
    visits(f, 8, close, 1200);
    const back = await f.state("I'm back.", at(1200));
    expect(back.response.tone).not.toContain("affectionate");
    const renewed = await f.state("Hello", at(1207));
    expect(renewed.emotions.love).toBeGreaterThan(back.emotions.love);
    expect(renewed.response.tone).toContain("affectionate");
    for (let day = 1200; day < 1208; day++) f.remove("visit-" + day);
    expect(await f.state("Hello", at(48))).toEqual(first);
    expect((await f.state("Hello", at(1207))).response.tone).not.toContain("affectionate");
  } finally { f.store.close(); }
});

test("tension can settle in silence without increasing affection or supplying a repair", async () => {
  const f = companionFixture();
  try {
    visits(f, 20, close);
    f.seed("hurt", at(21), "You broke my trust by sharing the secret.");
    const hurt = await f.state("Hello", at(21));
    let prior = hurt;
    for (const gap of [1, 7, 14, 42, 63, 120, 365, 544, 730]) {
      const state = await f.state("Hello", at(21 + gap));
      expect(state.relationship.tension).toBeLessThanOrEqual(prior.relationship.tension);
      expect(state.emotions.love).toBeLessThanOrEqual(prior.emotions.love);
      expect(state.response.tone).not.toMatch(/affectionate|playful/);
      prior = state;
    }
    expect(prior.relationship.repair).toBe("settled");
    const without = await f.state(relationship, at(127));
    expect(without.reflection?.description).toContain("without a later sign of repair");
    f.seed("repair", at(23), "I forgive you for sharing the secret.");
    const healing = await f.state("Hello", at(24));
    expect(healing.relationship.repair).toBe("healing");
    expect(healing.response.tone).toContain("gentle");
    visits(f, 10, close, 115);
    const resumed = await f.state("Hello", at(127));
    expect(resumed.emotions.love).toBeGreaterThan(hurt.emotions.love);
    expect(resumed.response.tone).toContain("affectionate");
    for (let day = 115; day < 125; day++) f.remove("visit-" + day);
    f.remove("repair");
    expect(await f.state(relationship, at(127))).toEqual(without);
  } finally { f.store.close(); }
});

test("a playful character needs shared evidence for a familiar greeting", async () => {
  const f = companionFixture();
  try {
    visits(f, 16, bright, 1, assistant);
    const alone = await f.state("Hello", at(17));
    expect(alone.character.playfulness).toBeGreaterThan(0.5);
    expect(alone.relationship.days_with_evidence).toBe(0);
    expect(alone.response.tone).not.toMatch(/familiar|playful/);
    visits(f, 10, "I trust you. I appreciate your help.", 18);
    f.seed("one", at(28), "I love you.");
    f.seed("copy", at(29), "I love you.", {}, { evidence_root_ids: ["story:one"] });
    expect((await f.state("Hello", at(30))).response.tone).not.toMatch(/affectionate|playful/);
    expect((await f.state(care, at(30))).response.tone).not.toContain("established bond");
    f.seed("again", at(31), "I love you.");
    expect((await f.state(care, at(32))).response.tone).toContain("established bond");
    f.remove("again");
    expect((await f.state(care, at(32))).response.tone).not.toContain("established bond");
  } finally { f.store.close(); }
});

test("a long-ago expression stays citable without turning one fresh expression into an established pattern", async () => {
  const f = companionFixture();
  try {
    f.seed("old", at(1), "I love you. I feel happy.");
    visits(f, 24, "I trust you. I appreciate your help.", 3650);
    f.seed("new", at(3675), "I love you. I feel happy.");
    const when = at(3676);
    const before = await f.state(care, when);
    expect(before.response.tone).not.toContain("established bond");
    expect((await f.state(relationship, when)).reflection?.observations.map(o => o.source.event_id)).toContain("old");
    f.remove("old");
    expect((await f.state(care, when)).response).toEqual(before.response);
    expect((await f.state(relationship, when)).reflection?.observations.map(o => o.source.event_id)).not.toContain("old");
  } finally { f.store.close(); }
});

test("a new loss can invite care without supplying evidence of a closer bond", async () => {
  const f = companionFixture();
  try {
    visits(f, 4, "I trust you. I love you.");
    const baseline = await f.state(care, at(5));
    expect(baseline.emotions.love).toBeGreaterThan(0);
    f.seed("difficulty", at(5), loss);
    const now = await f.state(care, at(5));
    expect(now.emotions.empathy).toBeGreaterThan(baseline.emotions.empathy);
    expect(now.relationship.familiarity).toBeGreaterThan(baseline.relationship.familiarity);
    expect(now.emotions.love).toBe(baseline.emotions.love);
    expect(now.response.tone).not.toContain("established bond");
    f.remove("difficulty");
    expect(await f.state(care, at(5))).toEqual(baseline);
    f.seed("concern", at(5), "You broke my trust.");
    expect((await f.state(care, at(5))).emotions.love).toBeLessThan(baseline.emotions.love);
  } finally { f.store.close(); }
});

test("a fresh loss tempers a familiar greeting yet keeps the person's choices and the past private", async () => {
  for (const visitsText of [bright, close]) {
    const f = companionFixture();
    try {
      visits(f, 18, visitsText);
      const before = await f.state("Hello", at(20));
      expect(before.response.tone).toMatch(/playful|affectionate/);
      f.seed("loss", at(19), loss);
      f.seed("together", at(19), "I feel relieved. I am happy.");
      f.seed("own", at(19, 13), "I am happy.", {}, assistant);
      const packet = await f.recall("Hello", at(20));
      const now = packet.companion!;
      expect(now.mood.overlap).toBeGreaterThan(0.18);
      expect(now.response.tone).toContain("gentle");
      expect(packet.agent_context).not.toMatch(/grief|grieving|thimble|playful|affectionate/);
      expect(memoryTokens(packet.agent_context!)).toBe(packet.tokens_used);
      const short = await f.recall("Hello", at(20), {token_budget:packet.tokens_used - 1});
      expect(short.agent_context).toBe("");
      expect(short.companion?.response.included).toBe(false);
      expect((await f.state("I am excited.", at(20))).response.posture).toBe("celebrate");
      expect((await f.state("Please just listen.", at(20))).response.posture).toBe("listen");
      expect((await f.state("Goodbye.", at(20))).grounding.sources).toEqual([]);
      expect((await f.recall("How does SQL work?", at(20))).agent_context).toBe("");
      const guest = await f.state("Hello", at(20), { thread_id: "visitor", unverified_speaker: true, conversation_scope: "thread" });
      expect(guest.grounding.independent_experiences).toBe(0);
      expect(guest.response.tone).not.toContain("gentle");
      expect((await f.state("Hello", at(24))).response.tone).toBe(before.response.tone);
      f.seed("change", at(20), "I am happy.");
      expect((await f.state("Hello", at(20))).response.tone).toBe(before.response.tone);
      f.remove("change");
      expect(await f.state("Hello", at(20))).toEqual(now);
      f.remove("loss");
      expect((await f.state("Hello", at(20))).response.tone).toBe(before.response.tone);
      f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'", f.actor.id);
      await expect(f.state("Hello", at(20))).rejects.toMatchObject({code:"memory_grant_required"});
    } finally { f.store.close(); }
  }
});
