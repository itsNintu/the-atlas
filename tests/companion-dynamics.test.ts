import { expect, test } from "bun:test";
import { at, assistant, companionFixture } from "./companion-fixture.ts";
import { memoryTokens } from "../src/memory.ts";

const visit = "I trust you. I love you. I'm grateful for your help.";
const concern = "You broke my trust. I'm angry with you.";
const reflection = "How has our relationship changed?";
const when = (minutes:number) => new Date(Date.parse(at(21,23))+minutes*60_000).toISOString();

test("the same conversation at noon and across midnight has the same influence on growth", async () => {
  const run = async (hour: number) => {
    const f = companionFixture();
    try {
      const time = (seconds: number) => new Date(Date.parse(at(3, hour)) + seconds * 1000).toISOString();
      // The person can speak several times during one encounter. Count every
      // source and every UTC date, but require time apart for a durable bond.
      for (let i = -5; i <= 5; i++) f.seed("initial-" + i, time(i), visit);
      const early = await f.state(reflection, time(6));
      expect(early.grounding.independent_experiences).toBe(11);
      expect(early.relationship.days_with_evidence).toBe(hour ? 1 : 2);
      expect(early.emotions.love).toBe(0);
      expect(early.reflection?.description).toContain("less than one day");
      f.seed("return", time(86_400), visit);
      const later = await f.state(reflection, time(86_401));
      expect(later.emotions.love).toBeGreaterThan(0);
      expect(later.relationship.familiarity).toBeGreaterThan(early.relationship.familiarity);
      expect(later.reflection?.description).toContain("Trust has been expressed");
      f.remove("return");
      expect(await f.state(reflection, time(6))).toEqual(early);
      return [early, later].map(s => ({
        emotions: s.emotions, character: s.character, mood: s.mood, trust: s.relationship.trust,
        familiarity: s.relationship.familiarity, description: s.reflection?.description,
      }));
    } finally { f.store.close(); }
  };
  expect(await run(0)).toEqual(await run(12));
});

test("trust and thanks cannot revive a single distant expression of affection", async () => {
  const f = companionFixture();
  try {
    for (let i = 1; i <= 20; i++) f.seed("day-" + i, at(4000 + i), "I trust you. I'm grateful for your help.");
    const now = at(4021);
    const without = await f.state("Hello", now);
    expect(without.emotions.love).toBe(0);
    let previous = 1;
    for (const gap of [1, 90, 180, 360, 720, 1200, 4000]) {
      const id = "care-" + gap;
      f.seed(id, at(4001 - gap), "I love you.");
      const state = await f.state("Hello", now);
      expect(state.emotions.love).toBeLessThan(previous);
      previous = state.emotions.love;
      if (gap >= 720) expect(state.response.tone).toBe(without.response.tone);
      if (gap === 4000) {
        expect(state.emotions.love).toBe(0);
        const review = await f.state(reflection, now);
        expect(review.reflection?.observations[0].source.event_id).toBe(id);
        expect(review.reflection?.description).not.toContain("care and trust");
      }
      f.remove(id);
      expect(await f.state("Hello", now)).toEqual(without);
    }
  } finally { f.store.close(); }
});

test("one affectionate turn cannot lean on a distant trust signal and unrelated disclosures", async () => {
  const f = companionFixture();
  try {
    f.seed("old", at(1), "I trust you.");
    for (let i = 1; i <= 20; i++) f.seed("day-" + i, at(4000 + i), "I am proud of my work.");
    f.seed("today", at(4021), "I love you.");
    const first = await f.state("Hello", at(4021));
    expect(first.relationship.familiarity).toBeGreaterThan(0.9);
    expect(first.emotions.love).toBe(0);
    f.seed("again", at(4022), "I trust you.");
    expect((await f.state("Hello", at(4022))).emotions.love).toBeGreaterThan(0);
    f.remove("today");
    expect((await f.state("Hello", at(4022))).emotions.love).toBe(0);
  } finally { f.store.close(); }
});

test("messages with a common timestamp cannot imply a sequence through their IDs or delivery order", async () => {
  const run = async (ids: string[], reverse: boolean) => {
    const f = companionFixture();
    try {
      f.seed("first", at(1), visit);
      const messages = [concern, "I forgive you.", "I'm sorry for what I did.", "I trust you."];
      const delivery = [0, 1, 2, 3];
      for (const i of reverse ? delivery.reverse() : delivery) {
        f.seed(ids[i], at(5), messages[i], { confidence: [0.62, 0.97, 0.56, 0.82][i] });
      }
      const tied = await f.recall(reflection, at(6));
      const state = tied.companion!;
      expect(state.grounding.independent_experiences).toBe(5);
      expect(state.relationship.repair).toBe("unresolved");
      expect(state.reflection?.description).not.toContain("followed");
      expect(state.reflection?.observations.find(o => o.signals.includes("rupture"))?.source.event_id).toBe(ids[0]);
      expect(state.reflection?.observations.find(o => o.signals.includes("repair"))?.source.event_id).toBe(ids[1]);
      expect(tied.agent_context?.match(/2026-01-05/g)).toHaveLength(1);
      f.seed("later", at(6), "I can trust you again.");
      const healing = await f.state(reflection, at(7));
      expect(healing.relationship.repair).toBe("healing");
      expect(healing.reflection?.description).toContain("followed");
      f.remove("later");
      expect(await f.state(reflection, at(6))).toEqual(state);
      return { context: tied.agent_context, relationship: state.relationship, emotions: state.emotions,
        character: state.character, mood: state.mood, recovery: healing.relationship };
    } finally { f.store.close(); }
  };
  const baseline = await run(["a", "b", "c", "d"], false);
  for (const ids of [["d", "c", "b", "a"], ["b", "d", "a", "c"], ["c", "a", "d", "b"]])
    for (const reverse of [true, false]) expect(await run(ids, reverse)).toEqual(baseline);
});

test("fading tension alone supplies no evidence that a concern was addressed", async () => {
  const f = companionFixture();
  try {
    for (let i = 1; i <= 20; i++) f.seed("visit-" + i, at(i), visit);
    f.seed("concern", at(21), concern);
    f.seed("other", at(80), "I'm grateful for the garden.");
    const later = await f.state(reflection, at(130));
    expect(later.relationship.repair).toBe("settled");
    expect(later.reflection?.description).toContain("without a later sign of repair");
    expect(later.reflection?.observations.at(-1)?.source.event_id).toBe("concern");
    expect((await f.state("Hello", at(130))).response.tone).not.toMatch(/affectionate|playful/);
    expect((await f.state("Do you care about me?", at(130))).response.tone).toContain("hurt");
    const distant = await f.state(reflection, at(760));
    expect(distant.reflection?.description).not.toContain("without a later sign of repair");
    expect(distant.reflection?.observations.at(-1)?.source.event_id).toBe("concern");
    expect((await f.state("Hello", at(760))).response.tone).not.toContain("difficult topic");
    expect((await f.state("Do you care about me?", at(760))).response.tone).not.toContain("hurt");
    f.seed("heard", at(140), "I forgive you.");
    const after = await f.state(reflection, at(141));
    expect(after.reflection?.description).not.toContain("without a later sign of repair");
    expect(after.reflection?.observations.at(-1)?.source.event_id).toBe("heard");
  } finally { f.store.close(); }
});

test("the dated sources shown for a pattern survive unrelated opening and closing remarks", async () => {
  const f = companionFixture();
  try {
    f.seed("first", at(1), "Thank you.");
    for (let i = 2; i <= 12; i++) f.seed("contact-" + i, at(i), "I trust you. I love you.");
    f.seed("last", at(13), "I appreciate your help.");
    const before = await f.recall(reflection, at(14));
    expect(before.agent_context).toContain("care and trust");
    expect(before.companion?.reflection?.observations.map(o => o.source.event_id))
      .toEqual(["first", "contact-2", "contact-12", "last"]);
    for (const date of ["2026-01-02", "2026-01-12"]) expect(before.agent_context).toContain(date + " trust, affection");
    f.remove("contact-2");
    const after = await f.recall(reflection, at(14));
    expect(after.agent_context).not.toContain("2026-01-02");
    expect(after.agent_context).toContain("2026-01-03 trust, affection");
  } finally { f.store.close(); }
});

test("a growth question cannot turn unrelated disclosures into a previous opinion of someone", async () => {
  const f = companionFixture();
  try {
    for (let i = 1; i <= 12; i++) f.seed("meeting-" + i, at(i), "I am proud of the harvest.");
    const state = await f.state("How has your impression of me changed since we first met?");
    expect(state.reflection).toMatchObject({ focus: "relationship", observations: [] });
    expect(state.response.tone).toContain("Avoid inventing a past attitude");
    expect(state.response.tone).not.toMatch(/trust has been expressed|expressions of care/i);
  } finally { f.store.close(); }
});

test("a fast sequence across midnight cannot manufacture or immediately repair a deep breach", async () => {
  for (const count of [1,4,12,24]) {
    const f = companionFixture();
    try {
      for (let d=1;d<=20;d++) f.seed("day-"+d,at(d),visit);
      const early = await f.state("Hello",at(20));
      f.seed("hurt-0",when(42),concern);
      const single = await f.state("Hello",when(42));
      for (let i=1;i<count;i++) f.seed("hurt-"+i,when(42+i),concern);
      const broken = await f.state("Hello",when(66));
      expect(broken.relationship.repair).toBe("unresolved");
      expect(broken.relationship.trust).toBeGreaterThan(single.relationship.trust-0.02);
      expect(broken.relationship.tension).toBeLessThan(single.relationship.tension+0.02);
      expect(broken.emotions.love).toBeLessThan(early.emotions.love);
      for (let i=0;i<count;i++) f.seed("sorry-"+i,when(70+i),"I'm sorry for what I did.");
      const apology = await f.state("Hello",when(94));
      expect(apology.relationship.repair).toBe("unresolved");
      expect(apology.relationship.tension).toBeGreaterThan(0.5);
      for (let i=0;i<count;i++) f.seed("mend-"+i,when(100+i),"I forgive you. We're okay now.");
      const healing = await f.state("Hello",when(124));
      expect(healing.relationship.repair).toBe("healing");
      expect(healing.relationship.tension).toBeGreaterThan(0.12);
      expect(healing.relationship.tension).toBeLessThan(apology.relationship.tension);
      f.seed("renewed",when(125),"I still don't trust you.");
      const renewed = await f.state("Hello",when(126));
      expect(renewed.relationship.repair).toBe("unresolved");
      expect(renewed.relationship.tension).toBeGreaterThan(healing.relationship.tension);
      expect(renewed.relationship.trust).toBeGreaterThan(0.25);
    } finally { f.store.close(); }
  }
});

test("a fading concern still informs a greeting and a direct request for care until it settles",async()=>{
  const f = companionFixture();
  try {
    for (let d=1; d<=20; d++) f.seed("day-"+d,at(d),visit);
    f.seed("breach",at(21),concern);
    for (const day of [22,38,49,76]) {
      const hello = await f.state("Hello",at(day));
      expect(hello.relationship.repair).toBe("unresolved");
      expect(hello.response.tone).not.toMatch(/affectionate|playful/);
      const care = await f.state("Do you care about me?",at(day));
      expect(care.response.tone).toContain("hurt");
      expect(care.response.tone).not.toContain("established bond");
    }
    const later = await f.state("Hello",at(130));
    expect(later.relationship.repair).toBe("settled");
    f.remove("breach");
    expect((await f.state("Hello",at(22))).response.tone).toContain("affectionate");
  } finally { f.store.close(); }
});

test("general gratitude is distinct from gratitude toward this companion",async()=>{
  for (const statement of ["I'm grateful for my mother's patience.","I am thankful for the orchard.",
    "I appreciate your help.","I am grateful for what you did."]) {
    const f = companionFixture();
    try {
      for (let d=1;d<=24;d++) f.seed("day-"+d,at(d),statement);
      const result = await f.state(reflection,at(24));
      const directed = statement.includes("you");
      expect(result.emotions.gratitude).toBeGreaterThan(0);
      expect(result.emotions.love).toBe(0);
      expect(result.relationship.trust>0.5,statement).toBe(directed);
      expect(result.reflection?.observations.some(o=>o.signals.includes("gratitude"))).toBe(directed);
      expect(result.reflection?.description).not.toMatch(/expressions of care|trust has been expressed/i);
    } finally { f.store.close(); }
  }
});

test("one day of warmth cannot establish long-term affection and trust alone does not imply love",async()=>{
  for (const statement of ["I love you.", "I trust you.",visit]) {
    const f = companionFixture();
    try {
      for (let i=0;i<12;i++) f.seed("minute-"+i,when(i),statement);
      expect((await f.state("Hello",when(14))).emotions.love).toBe(0);
      for (let d=23;d<=36;d++) f.seed("day-"+d,at(d),statement);
      const later = await f.state(reflection,at(37));
      expect(later.emotions.love>0).toBe(statement.includes("love"));
      expect(later.reflection?.description.includes("care and trust")).toBe(statement===visit);
    } finally { f.store.close(); }
  }
});

const topic = "evening classes";
const question = "What do you think about evening classes?";
function argue(f:ReturnType<typeof companionFixture>, positive:boolean, day:number, n:number) {
  const reason = positive ? "they fit schedule "+n : "they conflict with bus route "+n;
  f.seed((positive?"for-":"against-")+n,at(day),
    "I "+(positive?"favor":"oppose")+" "+topic+" because "+reason+".",{
      subject:topic, predicate:positive?"agent_favors":"agent_opposes",object:reason,
    },assistant);
}

test("a mixed opinion indicates the stronger argument without hiding the opposing reason",async()=>{
  for (const favor of [false,true]) {
    const f = companionFixture();
    try {
      argue(f,!favor,1,1);
      for (let i=1;i<=8;i++) argue(f,favor,i+1,i);
      const r = await f.recall(question);
      expect(r.companion!.opinions[0]).toMatchObject({view:"mixed",tilt:favor?"favor":"oppose",disputed:false});
      expect(r.agent_context).toContain('"leaning":"'+(favor?"favor":"oppose")+'"');
      expect(r.agent_context).toContain("fit schedule");
      expect(r.agent_context).toContain("conflict with bus");
      expect(memoryTokens(r.agent_context!)).toBe(r.tokens_used);
      for (let i=2;i<=8;i++) f.remove((favor?"for-":"against-")+i);
      expect((await f.state(question)).opinions[0]).toMatchObject({view:"mixed",tilt:null});
    } finally {f.store.close();}
  }
});

test("an old objection remains citable without vetoing current evidence forever",async()=>{
  const f=companionFixture();
  try {
    argue(f,false,1,1);
    argue(f,true,6000,2);
    const packet=await f.recall(question,at(6001));
    const view=packet.companion!.opinions[0];
    expect(view.view).toBe("favor");
    expect(view.basis.find(b=>b.side==="against")).toMatchObject({distant:true});
    expect(packet.agent_context).toContain("older_against");
    expect(packet.agent_context).toContain("conflict with bus");
    expect((await f.state(question,at(12000))).opinions[0].view).toBe("unsettled");
  } finally { f.store.close(); }
});
