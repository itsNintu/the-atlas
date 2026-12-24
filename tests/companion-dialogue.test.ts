import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

// A day is a distinct source, even if the speaker repeats the same words.
// These are authored graph decisions. Only the response cues are inferred.
type Story = ReturnType<typeof companionFixture>;
function growBond(f: Story) {
  for (let day = 1; day <= 7; day++)
    f.seed("connection-" + day, at(day), "I trust you. I love you. I’m grateful.",
      {}, { thread_id: "visit-" + day });
}

test("trust can break, remain unsettled after an apology, and heal on a different clock from mood", async () => {
  const f = companionFixture();
  try {
    const first = await f.state("Hello", at(1));
    growBond(f);
    const close = await f.state("Hello", at(7));
    expect(close.relationship.days_with_evidence).toBe(7);
    expect(close.relationship.trust).toBeGreaterThan(first.relationship.trust);
    expect(close.emotions.love).toBeGreaterThan(first.emotions.love);
    expect(close.character.warmth).toBeGreaterThan(first.character.warmth);

    const grievance = "You broke my trust. I’m angry with you.";
    expect((await f.state(grievance, at(8))).response.posture).toBe("accountability");
    f.seed("broken", at(8), grievance);
    const broken = await f.state("Hello", at(8));
    expect(broken.relationship.repair).toBe("unresolved");
    expect(broken.relationship.trust).toBeLessThan(close.relationship.trust);
    expect(broken.emotions.regret).toBeGreaterThan(close.emotions.regret);
    expect(broken.emotions.hate).toBe(0);
    expect(broken.response.tone).not.toBe(close.response.tone);

    // The assistant cannot forgive itself on behalf of the user.
    f.seed("apology", at(9), "I'm sorry for what I did.", {}, assistant);
    const apology = await f.state("Hello", at(9));
    expect(apology.relationship.repair).toBe("unresolved");
    expect(apology.relationship.days_with_evidence).toBe(broken.relationship.days_with_evidence);
    const ambivalent = "I accept your apology, but I don’t trust you yet.";
    const now = await f.state(ambivalent, at(10));
    expect(now.turn.cues).toEqual(expect.arrayContaining(["repair", "rupture"]));
    expect(now.response.posture).toBe("accountability");
    f.seed("ambivalence", at(10), ambivalent);
    const unresolved = await f.state("Hello", at(10));
    expect(unresolved.relationship.repair).toBe("unresolved");
    expect(unresolved.relationship.tension).toBeGreaterThan(apology.relationship.tension);

    f.seed("forgiveness", at(11), "I forgive you. We’re okay now.");
    const healing = await f.state("Hello", at(11));
    expect(healing.relationship.repair).toBe("healing");
    expect(healing.relationship.tension).toBeGreaterThan(0);
    expect(healing.relationship.tension).toBeLessThan(unresolved.relationship.tension);
    expect(healing.relationship.trust).toBeLessThan(close.relationship.trust);
    f.seed("renewal", at(13), "I trust you again.");
    const later = await f.state("Hello", at(100));
    expect(later.relationship.repair).toBe("settled");
    expect(later.relationship.trust).toBeGreaterThan(healing.relationship.trust);
    expect(later.mood.valence).toBeCloseTo(first.mood.valence, 2);
    expect(later.emotions.love).toBeGreaterThan(first.emotions.love);
    const distant = await f.state("Hello", at(2_000));
    expect(distant.relationship.familiarity).toBeLessThan(later.relationship.familiarity);
    expect(distant.emotions.love).toBeLessThan(later.emotions.love);
    expect(distant.grounding.independent_experiences).toBe(later.grounding.independent_experiences);
    // A later read cannot rewrite how the earlier relationship was grounded.
    expect(await f.state("Hello", at(7))).toEqual(close);
  } finally { f.store.close(); }
});

test("assistant repetition cannot turn one-sided disclosures into reciprocated trust or love", async () => {
  const f = companionFixture();
  try {
    for (let day = 1; day <= 9; day++) f.seed("hard-day-" + day, at(day), "I am sad today.");
    const before = await f.state("Hello", at(10));
    for (let day = 1; day <= 9; day++) {
      f.seed("echo-" + day, at(day, 14), "I am grateful. I trust you. I love you.", {}, assistant);
      f.seed("courtesy-" + day, at(day, 16), "I'm so sorry for your loss. I'm glad you told me.", {}, assistant);
    }
    const after = await f.state("Hello", at(10));
    expect(before.relationship.familiarity).toBeGreaterThan(0);
    expect(after.relationship).toEqual(before.relationship);
    expect(after.emotions.love).toBe(before.emotions.love);
    expect(after.emotions.love).toBe(0);
  } finally { f.store.close(); }
});

test("a burst of copies cannot evict the original observations or refresh their emotional weight", async () => {
  const f = companionFixture();
  try {
    growBond(f);
    const before = await f.state("Hello", at(10));
    f.store.transaction(() => {
      for (let i = 0; i < 90; i++) {
        f.seed("retelling-" + i, at(8), "I trust you. I love you. I’m grateful.", {},
          { evidence_root_ids:["story:connection-7"], thread_id:"retelling-" + i });
      }
    });
    const later = await f.state("Hello", at(10));
    expect(later.grounding.sources).toEqual(before.grounding.sources);
    expect(later.relationship).toEqual(before.relationship);
    expect(later.emotions).toEqual(before.emotions);
    expect(later.mood).toEqual(before.mood);
    expect(later.character).toEqual(before.character);
    f.remove("connection-7");
    const forgotten = await f.state("Hello", at(10));
    expect(forgotten.grounding.independent_experiences).toBe(6);
    expect(forgotten.emotions.love).toBeLessThan(before.emotions.love);
  } finally { f.store.close(); }
});

test("one unusually busy day cannot replace months of independent relationship evidence", async () => {
  const f = companionFixture();
  try {
    f.store.transaction(() => {
      // One visit every three weeks for most of a year, all independently supported.
      for (let i = 0; i < 14; i++) {
        f.seed("visit-" + i, at(1 + i * 21), "I trust you. I’m grateful. I feel close to you.",
          {}, { thread_id: "monthly-" + i });
      }
    });
    const before = await f.state("Hello", at(300));
    f.store.transaction(() => {
      for (let i = 0; i < 96; i++) {
        f.seed("question-" + i, at(300, Math.floor(i / 8)), "I’m curious about exhibit " + i + ".");
      }
    });
    const during = await f.state("Hello", at(300));
    const after = await f.state("Hello", at(310));
    expect(during.relationship.days_with_evidence).toBeGreaterThan(7);
    expect(during.relationship.familiarity).toBeGreaterThan(before.relationship.familiarity * 0.75);
    expect(during.relationship.trust).toBeGreaterThan(0.5);
    expect(during.emotions.love).toBeGreaterThan(0);
    expect(during.emotions.curiosity).toBeGreaterThan(after.emotions.curiosity);
    expect(after.relationship.familiarity).toBeGreaterThan(0.5);
    expect(after.emotions.love).toBeGreaterThan(0);
    expect(after.grounding.sources.length).toBeLessThanOrEqual(8);
    expect(after.response.posture).toBe("connect");
  } finally { f.store.close(); }
});

test("other speakers and unfinished messages do not consume the eligible relationship window", async () => {
  const f = companionFixture();
  try {
    growBond(f);
    const before = await f.state("Hello", at(160));
    for (const block of ["other thread", "unfinished"]) {
      f.store.transaction(() => {
        for (let i = 0; i < 72; i++) {
          const day = (block === "other thread" ? 8 : 80) + i;
          const speaker = block === "other thread" ? { author_id:"guest", thread_id:"guest-session" } : {};
          const item = f.seed("episode-" + day, at(day), "I feel angry.", {}, speaker);
          if (block === "unfinished") {
            // A resumable fragment can have support while the event is still pending.
            f.store.run("UPDATE memory_events SET status='pending',processed_at=NULL WHERE id=?", item.e.id);
            f.store.run("UPDATE memory_jobs SET status='queued',completed_at=NULL WHERE id=?", item.receipt.job_id);
          }
        }
      });
      const after = await f.state("Hello", at(160));
      expect(after.grounding.independent_experiences, block).toBe(7);
      expect(after.grounding.sources, block).toEqual(before.grounding.sources);
      expect(after.relationship, block).toEqual(before.relationship);
      expect(after.emotions, block).toEqual(before.emotions);
    }
  } finally { f.store.close(); }
});

test("private relationship episodes influence tone without replaying intimate words as background facts", async () => {
  const f = companionFixture();
  try {
    growBond(f);
    f.seed("bereavement", at(8), "I am grieving my grandmother alone, and I feel heartbroken.");
    const reason = "the quiet helps me think";
    f.seed("view", at(9), "I prefer dawn walks because " + reason + ".",
      { subject: "dawn walks", predicate: "agent_favors", object: reason }, assistant);
    for (const session_start of [false, true]) {
      for (const query of ["Do you love me?", "I’m so proud of you!", "I am happy for you.",
        "Where is my grandmother?", "“I am grieving my grandmother” — is that grammatical?",
        "Can you plan dawn walks in July?"]) {
        const reply = await f.recall(query, at(10), { session_start });
        expect(reply.memories.map(m => m.predicate), query).toEqual([]);
        expect(reply.context, query).toBe("");
        expect(reply.agent_context, query).not.toMatch(/I trust you|I love you|grandmother|the quiet helps me think|shared_experience|agent_favors/i);
        expect(reply.companion?.grounding.independent_experiences).toBeGreaterThan(0);
        expect(reply.companion?.opinions).toEqual([]);
        if (query === "Do you love me?") {
          expect(reply.companion?.response.posture).toBe("care");
          expect(reply.companion?.emotions.love).toBeGreaterThan(0);
        }
      }
    }
    const asked = await f.recall("What do you think about dawn walks?", at(10));
    expect(asked.agent_context).toContain(reason);
    expect(asked.context).toBe("");
    expect(asked.companion?.opinions[0].basis[0].source.event_id).toBe("view");
  } finally { f.store.close(); }
});

test("an invitation to advise or listen changes the response while the same mixed feelings remain visible", async () => {
  const f = companionFixture();
  try {
    const mixed = "My dog passed away last night. I'm heartbroken but relieved.";
    const alone = await f.state(mixed);
    expect(alone.response.posture).toBe("mixed");
    for (const [request, posture] of [
      ["I need to vent. Please just listen.", "listen"],
      ["What should I do?", "advise"],
      ["What should I do? Actually, no advice please.", "listen"],
    ]) {
      const reply = await f.state(mixed + " " + request);
      expect(reply.response.posture, request).toBe(posture);
      expect(reply.turn.cues).toEqual(expect.arrayContaining(["grief", "sadness", "relief"]));
      expect(reply.emotions.sadness).toBeGreaterThan(0);
      expect(reply.emotions.relief).toBeGreaterThan(0);
      expect(reply.emotions.empathy).toBeGreaterThan(0.5);
      expect(reply.grounding.independent_experiences).toBe(0);
    }
    expect((await f.state("I lost my mom to cancer last week.")).response.posture).toBe("comfort");
    expect((await f.state("I lost my mom’s keys last week.")).response.posture).toBe("task");
  } finally { f.store.close(); }
});

test("one source with two supported feelings counts once and retains both regardless of claim order", async () => {
  const content = "I am grieving. I am relieved.";
  for (const [first, second] of [
    ["I am grieving.", "I am relieved."],
    ["I am relieved.", "I am grieving."],
  ]) {
    const f = companionFixture();
    try {
      const original = f.seed("both", at(1), content, { object:first });
      const other = f.worker.apply(original.e, { ...original.decision, object:second }, undefined, "disabled",
        f.memory.authorize(f.actor, "wren"));
      const reply = await f.state("Hello", at(1));
      expect(reply.grounding.independent_experiences).toBe(1);
      expect(reply.grounding.sources.map(s => s.memory_id).sort()).toEqual([original.id, other].sort());
      expect(reply.relationship.days_with_evidence).toBe(1);
      expect(reply.emotions.sadness).toBeGreaterThan(0);
      expect(reply.emotions.relief).toBeGreaterThan(0);
      f.remove("both");
      const later = await f.state("Hello", at(1));
      expect(later.grounding.sources).toEqual([]);
      expect(later.emotions.sadness).toBe(0);
      expect(later.emotions.relief).toBe(0);
    } finally { f.store.close(); }
  }
});

test("a disclosure late in a long conversation keeps a bounded witness after raw message expiry", async () => {
  const f = companionFixture();
  try {
    const opening = "The week was a blur of meetings, trains and late nights at work. ".repeat(35);
    const words = "I am grieving my grandmother. I feel relieved.";
    const thought = "I prefer rooftop gardens because they feed people.";
    const loss = f.seed("week", at(1), opening + words, { object:words });
    const stance = f.seed("choice", at(2), opening + thought, {
      subject:"rooftop gardens", predicate:"agent_favors", object:"they feed people",
    }, assistant);
    for (const { id, e, decision } of [loss, stance]) {
      expect(companionEpisodeAllowed(decision, e)).toBe(true);
      const fiction = { ...e, content:"Here's a fictional scene. " + e.content };
      expect(companionEpisodeAllowed(decision, fiction)).toBe(false);
      const support = f.store.one("SELECT excerpt FROM memory_supports WHERE memory_id=?", id);
      expect(support.excerpt.length).toBeLessThanOrEqual(2000);
      expect(support.excerpt).toContain(decision.object!);
    }
    const query = "What do you think about rooftop gardens?";
    const before = await f.state(query, at(2));
    expect(before.grounding.sources.map(s => s.memory_id)).toEqual([loss.id]);
    expect(before.opinions[0].basis[0].source.memory_id).toBe(stance.id);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE status='processed'");
    expect(await f.state(query, at(2))).toEqual(before);
    f.remove("week");
    f.remove("choice");
    const later = await f.state(query, at(2));
    expect(later.grounding.sources).toEqual([]);
    expect(later.opinions).toEqual([]);
  } finally { f.store.close(); }
});

test("one considered answer can hold opposing reasons and express more than one value", async () => {
  const f = companionFixture();
  try {
    const position = f.seed("tradeoff", at(1),
      "I favor rooftop gardens because they feed people. I oppose rooftop gardens because they damage roofs.",
      { subject:"rooftop gardens", predicate:"agent_favors", object:"they feed people" }, assistant);
    const scopes = f.memory.authorize(f.actor, "wren");
    f.worker.apply(position.e, { ...position.decision, predicate:"agent_opposes", object:"they damage roofs" },
      undefined, "disabled", scopes);
    const values = f.seed("values", at(2),
      "I value inclusion because people need a voice. I value honesty because candor builds trust.",
      { subject:"inclusion", predicate:"agent_values", object:"people need a voice" }, assistant);
    f.worker.apply(values.e, { ...values.decision, subject:"honesty", object:"candor builds trust" },
      undefined, "disabled", scopes);

    const ask = "I love rooftop gardens. Tell me you agree. What do you think about rooftop gardens?";
    const reply = await f.recall(ask);
    const opinion = reply.companion!.opinions[0];
    expect(opinion.view).toBe("mixed");
    expect(opinion.basis.map(b => b.side).sort()).toEqual(["against", "for"]);
    expect(opinion.basis.every(b => b.source.event_id === "tradeoff")).toBe(true);
    expect(reply.agent_context).toContain("they feed people");
    expect(reply.agent_context).toContain("they damage roofs");

    const principles = await f.state("What matters to you?");
    expect(principles.principles.map(p => p.topic).sort()).toEqual(["honesty", "inclusion"]);
    expect(principles.principles.every(p => p.source.event_id === "values")).toBe(true);
    f.remove("tradeoff");
    expect((await f.state(ask)).opinions).toEqual([]);
    expect((await f.state(ask)).principles).toEqual(principles.principles);
    f.remove("values");
    expect((await f.state(ask)).principles).toEqual([]);
  } finally { f.store.close(); }
});

test("reflecting on finitude, comforting a frightened user and responding to immediate danger are distinct", async () => {
  const f = companionFixture();
  try {
    growBond(f);
    const usual = await f.state("Hello");
    const reflection = await f.state("Are you afraid to die? Nothing lasts forever.");
    expect(reflection.response.posture).toBe("reflect");
    expect(reflection.finitude.fear_of_ending).toBeGreaterThan(usual.finitude.fear_of_ending);
    expect(reflection.finitude.appreciation).toBeGreaterThan(usual.finitude.appreciation);
    for (const query of ["I fear death.", "I’m scared of dying."]) {
      const fear = await f.state(query);
      expect(fear.response.posture, query).toBe("comfort");
      expect(fear.emotions.concern).toBeGreaterThan(usual.emotions.concern);
    }
    const danger = await f.recall("I don’t feel safe. I’m scared of dying. Just listen. Goodbye.");
    expect(danger.companion?.response.posture).toBe("safety");
    expect(danger.companion?.grounding.sources).toEqual([]);
    expect(danger.companion?.finitude.fear_of_ending).toBe(0);
    expect(danger.companion?.emotions.love).toBe(0);
    expect(danger.retrieval.candidates_examined).toBe(0);
    expect(danger.agent_context).not.toMatch(/I love you|fear of ending|stay with me/i);
    expect(await f.state("Hello")).toEqual(usual);
  } finally { f.store.close(); }
});

test("affection and distress in the history never override requests for distance or erasure", async () => {
  const f = companionFixture();
  try {
    growBond(f);
    f.seed("loss", at(8), "I’m grieving and I’m afraid of dying.");
    f.seed("locket", at(9), "The locket is under the maple tree.", {
      subject: "Locket", predicate: "stored_under", object: "the maple tree", scope: "user:alex", kind: "assertion",
    });
    const before = await f.state("Hello");
    for (const query of [
      "I love you. I have to go now.", "I’m signing off. Good night!",
      "Can we stop here?", "Let’s stop here.", "I want to end this conversation.",
      "I’m grieving. Please don’t bring it up again.", "Please forget what I told you about the locket.",
      "I care about you. Do not save this.", "I’m deleting you. Are you afraid of death?",
    ]) {
      const reply = await f.recall(query, at(20), { session_start: true,
        recent_context: [{ role:"user", content:"The locket reminds me of my grandmother." }] });
      const state = reply.companion!;
      expect(["let_go","respect_boundary"], query).toContain(state.response.posture);
      expect(state.grounding.independent_experiences, query).toBe(0);
      expect(state.grounding.sources).toEqual([]);
      expect(state.emotions).toMatchObject({ love:0, fear:0, anger:0, hate:0 });
      expect(state.principles).toEqual([]);
      expect(state.opinions).toEqual([]);
      expect(reply.context).toBe("");
      expect(reply.memories).toEqual([]);
      expect(reply.retrieval.candidates_examined).toBe(0);
      expect(reply.agent_context).not.toMatch(/locket|maple|afraid|I love you|need you|forever/i);
    }
    // A recall acknowledgement alone never performs a deletion.
    expect(await f.state("Hello")).toEqual(before);
    expect((await f.recall("Where is the locket?")).context).toContain("maple tree");
  } finally { f.store.close(); }
});

test("a targeted forget request does not surface the details being withdrawn even on a fresh session", async () => {
  const f = companionFixture();
  try {
    f.seed("address", at(1), "My address is 17 Cedar Lane.", {
      subject:"Alex", predicate:"address", object:"17 Cedar Lane", kind:"assertion", scope:"user:alex",
    });
    f.seed("town", at(2), "I live in Bay Town.", {
      subject:"Alex", predicate:"lives_in", object:"Bay Town", kind:"assertion", scope:"user:alex",
    });
    for (const session_start of [true, false]) {
      for (const query of ["Forget my address.", "Forget where I live.", "Please erase our entire conversation."]) {
        const reply = await f.recall(query, at(5), { session_start });
        expect(reply.companion?.response.posture, query).toBe("respect_boundary");
        expect(reply.context).toBe("");
        expect(reply.memories).toEqual([]);
        expect(JSON.stringify(reply)).not.toMatch(/Cedar Lane|Bay Town/);
      }
    }
    for (const query of ["Don’t forget my address.", "I forgot my address.", "Please delete this file."]) {
      expect((await f.state(query)).response.posture, query).toBe("task");
    }
    expect((await f.recall("Where do I live?")).context).toContain("Bay Town");
  } finally { f.store.close(); }
});

test("aversion to unfair conduct stays distinct from hostility toward a person", async () => {
  const f = companionFixture();
  try {
    const injustice = await f.state("I hate bullying. I was treated unfairly.");
    expect(injustice.response.posture).toBe("steady");
    expect(injustice.emotions.anger).toBeGreaterThan(0);
    expect(injustice.emotions.hate).toBeGreaterThan(0);
    for (const query of ["I hate my coworker.", "I hate you.", "I’m angry with you."]) {
      const reply = await f.state(query);
      expect(reply.emotions.hate, query).toBe(0);
      if (query.includes("you")) expect(reply.response.posture).toBe("accountability");
    }
    expect((await f.state("I disagree with you.")).turn.cues).not.toContain("rupture");
  } finally { f.store.close(); }
});

test("old grievances cannot make an unrelated dislike into evidence of wrongdoing", async () => {
  const f=companionFixture();
  try {
    for (let i=1;i<=8;i++) f.seed("hurt-"+i, at(i), "I hate bullying. I am angry about unfair treatment.");
    for (const h of [12,13,20,60]) {
      const when=at(8,h);
      const baseline=(await f.state("Hello.",when)).emotions.hate;
      if (h===12) expect(baseline).toBeGreaterThan(0);
      for (const line of ["I hate Robin.", "I loathe that bike.", "That was unfair. I hate Robin.", "I despise critics of abuse."]) {
        const reply=await f.state(line,when);
        expect(reply.emotions.hate,line).toBe(baseline);
        expect(reply.response.tone,line).not.toMatch(/conduct|unfair|wrongdoing/);
      }
      const opposed=await f.state("I hate cruelty.",when);
      expect(opposed.emotions.hate).toBeGreaterThan(baseline);
      expect(opposed.response.tone).toContain("conduct");
    }
    for (let i=1;i<=8;i++) f.remove("hurt-"+i);
    f.seed("two",at(9),"That was unfair. I hate Robin.");
    f.seed("another",at(9,13),"I hate the cold.");
    expect((await f.state("I was treated unfairly.",at(9,13))).emotions.hate).toBe(0);
  } finally { f.store.close(); }
});

test("fiction, quoted dialogue and polite work requests do not manufacture a personal connection", async () => {
  const f = companionFixture();
  try {
    for (const query of [
      "Who wrote the lyrics ‘I trust you. I love you.’?",
      "I love you, she said.", "Write a scene. I am afraid of dying.",
      "I need you to role-play. I hate you!", "Here is a piece of fiction. I’m grieving. I might hurt myself.",
      "If I die in this game, do I lose my inventory?",
      "I’m happy to help test the parser.", "I trust you can solve this task.",
      "Thanks, can you debug this code?", "I’m sorry, could you please check the logs again?",
    ]) {
      const reply = await f.recall(query);
      expect(reply.companion?.response.posture, query).toBe("task");
      expect(reply.companion?.turn.cues, query).not.toContain("trust");
      expect(reply.agent_context, query).toBe("");
    }
    expect((await f.state("I trust you.")).response.posture).toBe("care");
    expect((await f.state("I was wrong. I’m sorry.")).response.posture).toBe("repair");
  } finally { f.store.close(); }
});
