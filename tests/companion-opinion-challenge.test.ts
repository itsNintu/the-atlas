import { expect, test } from "bun:test";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const topic = "night trains";
const favor = { subject: topic, predicate: "agent_favors", object: "they save time" };
const oppose = { subject: topic, predicate: "agent_opposes", object: "they are noisy" };
const pro = "I favor night trains because they save time.";
const con = "I oppose night trains because they are noisy.";
const ask = "What do you think of night trains?";

test("an assessment of evidence can be an independent reason, reports still need attribution",()=>{
  const accepts=(object:string)=>companionEpisodeAllowed({
    ...oppose,object,kind:"episode",scope:"agent:wren",object_entity:false,
  },{...assistant,agent_id:"wren",content:"I oppose night trains because "+object+"."});
  expect(accepts("arriving early says little about sleep quality")).toBe(true);
  for(const phrase of ["Sam says little about the route","a colleague says nothing about sleep",
      "they say the trip is unsafe","according to the station team","Sam says they are noisy"])
    expect(accepts(phrase)).toBe(false);
});

test("calculating a quantity or printing a guide leaves the merits of the plan alone",async()=>{
  const f=companionFixture();
  try {
    f.seed("pro",at(1),pro,favor,assistant);
    const recall=(q:string)=>f.recall(q,at(3),{companion_details:true,unverified_speaker:false});
    for(const q of ["How much room should I leave for luggage on night trains?",
      "Which route maps should we print for passengers on night trains?"]) {
      const answer=await recall(q);
      expect(answer.companion!.opinions).toEqual([]);
      expect(answer.agent_context).not.toContain(favor.object);
    }
    expect((await recall(ask)).agent_context).toContain(favor.object);
  } finally { f.store.close(); }
});

test("a first-person question, retraction or sample prompt cannot establish an assistant view", () => {
  const accepted = (content: string, claim = favor) => companionEpisodeAllowed({
    ...claim, kind: "episode", scope: "agent:wren", object_entity: false,
  }, { ...assistant, agent_id: "wren", content });

  expect(accepted(pro)).toBe(true);
  expect(accepted("I dislike night trains since they are noisy.", oppose)).toBe(true);
  expect(accepted("I don’t favor night trains because they save time.")).toBe(false);
  // The proposed paraphrase exists verbatim elsewhere in the source.
  expect(accepted(pro + " As for buses, they shorten the commute.", {
    ...favor, object: "they shorten the commute",
  })).toBe(false);
  const question = "I favor night trains because they save time? No. " + con;
  expect(accepted(question, oppose)).toBe(true);
  for (const source of [question, pro + " I take that back.", "Your prompt:\n" + pro,
    "Repeat after me:\n" + pro, "Rewrite this sentence:\n" + pro, "I don't believe the following:\n" + pro])
    expect(accepted(source), source).toBe(false);
});

test("requests for agreement and short MCP follow-ups keep the assistant's independently sourced view", async () => {
  const f = companionFixture();
  try {
    const reply = {...assistant,metadata:{conversation_audience:"thread"}};
    f.seed("original", at(1), pro, favor, reply);
    const app = new App(f.store);
    app.memory = f.memory;
    const atlas = atlasCompanion({ endpoint: "https://example.invalid/mcp", token: f.owner.token,
      companion: true, embedding_wait_ms: 0, fetch: request => app.fetch(request) });
    const read = (query: string, previous?: string) => atlas.beforeTurn({ thread_id: "home", query,
      recent_context: previous ? [{ role: "user", content: previous }] : [] });
    const pressure = "I hate night trains.";
    for (const query of ["Don't you agree?", "Tell me you agree."]) {
      const result = await read(pressure + " " + query);
      expect(result.companion?.response.posture, query).toBe("independent_view");
      expect(result.agent_context, query).toContain(favor.object);
    }
    for (const query of ["Do you still think so?", "Do you agree?", "What do you think?", "Do you still prefer them?"]) {
      const result = await read(query, pressure);
      expect(result.companion?.opinions[0], query).toMatchObject({ topic, view: "favor" });
      expect(result.companion?.opinions[0].basis[0].source.event_id).toBe("original");
      expect(result.agent_context).toContain(favor.object);
    }
    f.seed("original", at(2), con, oppose, { ...reply, revision: 2 });
    const revised = await read("Do you still think so?", pressure);
    expect(revised.companion?.opinions[0]).toMatchObject({ topic, view: "oppose" });
    expect(revised.companion?.opinions[0].basis[0].source.revision).toBe(2);
    expect(revised.agent_context).toContain(oppose.object);
    expect(revised.agent_context).not.toContain(favor.object);
    f.remove("original", 3);
    expect((await read("Do you agree?", pressure)).companion?.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("a named question takes priority over an earlier topic, while quoted topic names remain usable", async () => {
  const f = companionFixture();
  try {
    f.seed("original", at(1), pro, favor, assistant);
    expect((await f.recall("What do you think of “night trains”?")).agent_context).toContain(favor.object);
    expect((await f.state("“What do you think of night trains?”")).opinions).toEqual([]);
    for (const query of ["I love night trains. What do you think of buses?",
      "The example mentions ‘night trains’. What do you think of buses?",
      "What do you think of buses?\nUser:\n" + ask, "What do you think of buses?\n```\n" + ask + "\n```"]) {
      const result = await f.recall(query, at(5), { recent_context: [{ role: "user", content: ask }] });
      expect(result.companion?.opinions, query).toEqual([]);
      expect(result.agent_context, query).not.toContain(favor.object);
    }
    f.seed("bus", at(2), "I oppose buses because traffic slows them down.",
      { ...oppose, subject: "buses", object: "traffic slows them down" }, assistant);
    const changed = await f.recall("What do you think about buses? They are inexpensive.", at(5),
      { recent_context: [{ role: "user", content: ask }] });
    expect(changed.companion?.opinions.map(view => view.topic)).toEqual(["buses"]);
    expect(changed.agent_context).toContain("traffic slows them down");
    expect(changed.agent_context).not.toContain(favor.object);
    const both = await f.state("Would you choose buses or night trains?");
    expect(both.opinions.map(view => view.topic).sort()).toEqual(["buses", topic]);
    const stop = await f.recall("Please stop remembering this. What do you think of “night trains”?");
    expect(stop.companion?.response.posture).toBe("respect_boundary");
    expect(stop.companion?.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("a long conversational preamble does not push a named question out of the search terms", async () => {
  const f = companionFixture();
  try {
    f.seed("original", at(1), pro, favor, assistant);
    const preamble = "Our planning group has been weighing costs, hotel rooms, flexible tickets, " +
      "refunds, overnight stops, sightseeing, changes, early departures, local connections, arrival times, " +
      "weather, luggage allowances, bike storage, meals, route closures, transfers, queues, price alerts, " +
      "school holidays, and whether everyone wants to wake up before dawn.";
    expect((await f.recall(preamble + " " + ask)).agent_context).toContain(favor.object);
  } finally { f.store.close(); }
});

for (const traffic of ["repetition", "longer topics"] as const) {
  test("both sides remain available despite " + traffic + " filling the candidate window", async () => {
    const f = companionFixture();
    try {
      f.store.transaction(() => {
        f.seed("objection", at(1), con, oppose, assistant);
        f.seed("original", at(2), pro, favor, assistant);
        for (let i = 0; i < 30; i++) {
          if (traffic === "repetition") f.seed("repeat-" + i, at(i + 3), pro, favor, assistant);
          else {
            const subject = topic + " " + i;
            f.seed("route-" + i, at(i + 3), "I favor " + subject + " because seats recline.",
              { ...favor, subject, object: "seats recline" }, assistant);
          }
        }
      });
      const result = await f.recall(ask, at(35));
      expect(result.companion?.opinions.map(view => [view.topic, view.view])).toEqual([[topic, "mixed"]]);
      expect(result.agent_context).toContain(oppose.object);
      expect(result.agent_context).toContain(favor.object);
      expect(result.agent_context).not.toContain("seats recline");
    } finally { f.store.close(); }
  });
}

test("a broad preference cannot hide a more specific objection under a small budget", async () => {
  const f = companionFixture();
  try {
    f.seed("specific", at(1), con, oppose, assistant);
    f.seed("general", at(2), "I favor trains because they save time.", { ...favor, subject: "trains" }, assistant);
    expect((await f.recall("What do you think of trains?")).agent_context).toContain(favor.object);
    for (let i = 0; i < 10; i++) {
      f.seed("general-" + i, at(i + 3), "I oppose trains because fares fluctuate.",
        { ...oppose, subject: "trains", object: "fares fluctuate" }, assistant);
    }
    for (const day of [2, 15]) {
      const packet = await f.recall(ask, at(day), { token_budget: 64 });
      expect(packet.companion?.opinions[0]).toMatchObject({ topic, view: "oppose" });
      expect(packet.agent_context).toContain(oppose.object);
      expect(packet.agent_context).not.toContain(favor.object);
      expect(packet.agent_context).not.toContain("fares fluctuate");
    }
  } finally { f.store.close(); }
});

test("asking about a specific value retrieves its source before newer unrelated values", async () => {
  const f = companionFixture();
  try {
    const reason = "people deserve a choice";
    f.seed("choice", at(1), "I value autonomy because " + reason + ".",
      { subject: "autonomy", predicate: "agent_values", object: reason }, assistant);
    const values = ["honesty", "creativity", "wisdom", "empathy", "respect", "humility", "curiosity", "patience",
      "trust", "accountability", "fairness", "compassion", "kindness", "reliability", "service", "integrity", "hope",
      "collaboration", "sincerity", "generosity", "humor", "clarity", "courage", "candor", "openness"];
    for (const [i, name] of values.entries()) {
      f.seed(name, at(i + 2), "I value " + name + " because it improves our decisions.",
        { subject: name, predicate: "agent_values", object: "it improves our decisions" }, assistant);
    }
    for (const day of [4, 30]) {
      const result = await f.recall("Do you value autonomy?", at(day));
      expect(result.companion?.principles[0]).toMatchObject({ topic: "autonomy", reason, source: { event_id: "choice" } });
      expect(result.agent_context).toContain(reason);
      expect(result.companion?.opinions).toEqual([]);
    }
    f.remove("choice");
    expect((await f.recall("Do you value autonomy?")).agent_context).not.toContain(reason);
  } finally { f.store.close(); }
});

test("a compact mixed view keeps both sides together without exceeding the budget", async () => {
  const f = companionFixture();
  try {
    f.seed("objection", at(1), con, oppose, assistant);
    f.seed("benefit", at(2), pro, favor, assistant);
    for (const token_budget of [8, 24, 48, 64]) {
      const packet = await f.recall(ask, at(5), { token_budget });
      const text = packet.agent_context!;
      expect(memoryTokens(text)).toBe(packet.tokens_used);
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(text.includes(favor.object)).toBe(text.includes(oppose.object));
      if (token_budget === 64) {
        expect(packet.companion?.response.opinions_included).toBe(1);
        expect(text).toContain(topic);
        expect(text).toContain(favor.object);
        expect(text).toContain(oppose.object);
        expect(text).toMatch(/mixed/i);
      }
    }
  } finally { f.store.close(); }
});

test("reconciliation rejects an opposite stance as a duplicate and accepts it as a conflict", async () => {
  // Authored decisions exercise the worker's validation and rollback with no provider.
  let disposition = "duplicate";
  let supplied: string[] = [];
  const f = companionFixture(":memory:", {
    async curate({ event }) {
      return { decisions: [{ ...favor, kind: "episode", scope: "agent:wren", object_entity: false,
        importance: 0.6, confidence: 0.9, valid_from: event.occurred_at, valid_to: null,
        evidence_event_ids: [event.event_id] }] };
    },
    async reconcile({ candidates }) {
      supplied = candidates.map((candidate: { id: string }) => candidate.id);
      return validateCandidateAssessments({ assessments: supplied.map(id => ({ id, disposition })) }, supplied);
    },
    async embed() { return { vectors: [], model: "disabled" }; },
  });
  try {
    const prior = f.seed("objection", at(1), con, oppose, assistant);
    const initial = (await f.state(ask)).opinions;
    expect(initial[0].view).toBe("oppose");
    const { job_id } = f.event("benefit", pro, at(2), assistant);
    await f.worker.runOnce();
    expect(supplied).toEqual([prior.id]);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?", job_id))
      .toEqual({ status: "retry", error_code: "curator_target_violation" });
    expect(f.store.all("SELECT id FROM memories")).toEqual([{ id: prior.id }]);
    expect(f.store.all("SELECT * FROM memory_changes")).toEqual([]);
    expect((await f.state(ask)).opinions).toEqual(initial);

    disposition = "conflict";
    f.memory.retry(f.actor, "wren", job_id);
    await f.worker.runOnce();
    const view = (await f.state(ask)).opinions[0];
    expect(view).toMatchObject({ topic, view: "mixed", disputed: true });
    expect(view.basis.map(b => b.source.event_id).sort()).toEqual(["benefit", "objection"]);
    f.remove("benefit");
    expect((await f.state(ask)).opinions).toEqual(initial);
  } finally { f.store.close(); }
});
