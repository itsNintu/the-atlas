import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { historyFor } from "../src/companion-evidence.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

type Story = ReturnType<typeof companionFixture>;
const time = (day: number, minute = 0) => new Date(Date.UTC(2025, 0, day, 8, minute)).toISOString();
const question = "How has our relationship changed?";
const hurt = "You broke my trust. I'm angry with you.";
const repair = "I forgive you. We are okay now.";
const warmth = "I trust you. I love you. I'm grateful.";

test("a crowded afternoon leaves room for a distinct earlier feeling, until its source is removed",async()=>{
  const f=companionFixture();
  const read=(minute:number)=>historyFor(f.memory,f.actor,{
    workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:"How are you?",
    validAt:time(120,minute),recordedAt:at(1000),
  },false);
  const add=(id:string,minute:number,line:string)=>{
    const {e,decision}=f.seed(id,time(120,minute),line);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  };
  try {
    f.store.transaction(()=>{
      for(let i=1;i<=80;i++) f.seed("past-"+i,time(i),warmth);
      for(let i=0;i<40;i++) add("morning-"+i,i,"I'm curious about exhibit "+i+".");
      add("trust",43,"I trust you with my calendar.");
      add("friend",44,"I care about you.");
      add("return",45,"I'm relieved, but I miss him.");
      add("opposition",46,"I abhor cruelty.");
      for(let i=50;i<=300;i++) add("busy-"+i,i,i%2
        ? "I'm curious about exhibit "+i+"." : "I was terrified before interview "+i+".");
      f.seed("visitor",time(120,224),"I'm grieving.",{},{author_id:"visitor",thread_id:"guest"});
    });
    const plans:string[]=[];
    const run=f.store.all.bind(f.store);
    f.store.all=(sql,...args)=>{
      if(sql.includes("INDEXED BY memory_experience_mood_v2"))
        plans.push(...run("EXPLAIN QUERY PLAN "+sql,...args).map(row=>row.detail));
      return run(sql,...args);
    };
    expect(read(42).experiences.some(e=>e.source.event_id==="return")).toBe(false);
    for (const minute of [103,121,200,301]) {
      const h=read(minute);
      expect(h.bounded).toBe(true);
      expect(h.experiences.length).toBeLessThanOrEqual(64);
      const ids=h.experiences.map(e=>e.source.event_id);
      expect(ids).toEqual(expect.arrayContaining(["trust","friend","return","opposition"]));
      expect(ids).not.toContain("visitor");
      expect(h.experiences.some(e=>e.cues.includes("anxiety"))).toBe(false);
    }
    expect(plans.some(row=>/SEARCH m USING INDEX memory_experience_mood_v2.*<expr>=/.test(row))).toBe(true);
    const active=await f.state("How are you?",time(120,301));
    expect(active.mood.overlap).toBeGreaterThan(0.18);
    expect(active.emotions.hate).toBeGreaterThan(0);
    f.remove("return");
    expect((await f.state("How are you?",time(120,301))).mood.overlap).toBe(0);
    f.remove("opposition");
    expect((await f.state("How are you?",time(120,301))).emotions.hate).toBe(0);
    expect(f.store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally { f.store.close(); }
});

test("a busy day still represents distinct firsthand idioms without promoting past reports",()=>{
  const f=companionFixture();
  try {
    const selected=["I'm homesick.", "I feel on edge.", "I'm feeling dejected.", "I'm seething.", "I feel on top of the world."];
    f.store.transaction(()=>{
      for(const [i,line] of selected.entries()) f.seed("feeling-"+i,time(1,i),line);
      for(let i=10;i<=120;i++) f.seed("noise-"+i,time(1,i),i%2
        ? "I've felt uneasy before audition "+i+"." : "I'm curious about exhibit "+i+".");
    });
    const h=historyFor(f.memory,f.actor,{
      workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:"How are you?",
      validAt:time(1,125),recordedAt:at(1000),
    },false);
    expect(h.experiences.length).toBeLessThanOrEqual(64);
    expect(h.experiences.map(e=>e.source.event_id)).toEqual(expect.arrayContaining(selected.map((_,i)=>"feeling-"+i)));
    expect(h.experiences.filter(e=>e.cues.includes("anxiety"))).toHaveLength(1);
  } finally { f.store.close(); }
});

test("one more unrelated message cannot make a breach of trust disappear at the window boundary", async () => {
  const f = companionFixture();
  try {
    f.store.transaction(() => {
      for (let i = 0; i < 20; i++) f.seed("visit-" + i, time(i * 7 + 1), warmth);
      f.seed("hurt", time(142), hurt);
      for (let i = 1; i <= 320; i++) {
        f.seed("exhibit-" + i, time(142, i), "I'm curious about exhibit " + i + ".", {}, i % 2 ? {} : assistant);
      }
    });
    const plans: string[] = [];
    const run = f.store.all.bind(f.store);
    f.store.all = (sql, ...args) => {
      if (sql.includes("INDEXED BY memory_experience_pattern_v1"))
        plans.push(...run("EXPLAIN QUERY PLAN " + sql, ...args).map(row => row.detail));
      return run(sql, ...args);
    };
    const original = await f.state(question, time(142, 43));
    expect(original.grounding.window_full).toBe(false);
    expect(plans).toEqual([]);
    for (const n of [44, 64, 128, 256, 320]) {
      const state = await f.state(question, time(142, n));
      expect(state.grounding.window_full).toBe(true);
      expect(state.grounding.independent_experiences).toBeLessThanOrEqual(64);
      expect(state.relationship.repair).toBe("unresolved");
      expect(state.relationship.trust).toBeCloseTo(original.relationship.trust, 2);
      expect(state.reflection?.observations.map(o => o.source.event_id)).toContain("hurt");
    }
    expect(plans.some(detail => /SEARCH m USING INDEX memory_experience_pattern_v1.*<expr>=/.test(detail))).toBe(true);
    const when = time(142, 330);
    const before = await f.state(question, when);
    // Insert an older, independently dated repair well outside the newest 64.
    f.seed("repair", time(142, 2), repair);
    const after = await f.state(question, when);
    expect(after.relationship.repair).toBe("healing");
    expect(after.reflection?.observations.map(o => o.source.event_id)).toEqual(expect.arrayContaining(["hurt", "repair"]));
    f.remove("repair");
    expect(await f.state(question, when)).toEqual(before);
    f.remove("hurt");
    const forgotten = await f.state(question, when);
    expect(forgotten.relationship.repair).toBe("settled");
    expect(forgotten.reflection?.observations.map(o => o.source.event_id)).not.toContain("hurt");
    expect(f.store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally { f.store.close(); }
});

test("a fresh rupture after an attempted repair stays visible under months of changing activity", async () => {
  const f = companionFixture();
  const cycles = 6, interval = 120;
  try {
    f.store.transaction(() => {
      for (let cycle = 0; cycle < cycles; cycle++) {
        const day = interval * cycle + 1;
        f.seed("hurt-" + cycle, time(day), hurt);
        f.seed("repair-" + cycle, time(day, 4), repair);
        f.seed("again-" + cycle, time(day, 8), "You let me down.");
        for (let i = 0; i < 70; i++) f.seed("visit-" + cycle + "-" + i, time(day + 1, i),
          i % 3 ? "I feel safe with you." : "I'm curious about this exhibit.");
      }
    });
    for (let cycle = 0; cycle < cycles; cycle++) {
      const when = time(interval * cycle + 3);
      const stillHurt = await f.state(question, when);
      expect(stillHurt.relationship.repair).toBe("unresolved");
      expect(stillHurt.reflection?.observations.map(o => o.source.event_id)).toContain("again-" + cycle);
      f.remove("again-" + cycle);
      const healing = await f.state(question, when);
      expect(healing.relationship.repair).toBe("healing");
      expect(healing.reflection?.observations.map(o => o.source.event_id)).toContain("repair-" + cycle);
    }
  } finally { f.store.close(); }
});

test("gratitude can be personal without being addressed to the assistant", () => {
  const f = companionFixture();
  try {
    const direct = ["Thank you.", "I appreciate you.", "I'm grateful for your help.", "I am thankful to you."];
    const general = ["I'm grateful for my mother's patience.", "I'm grateful for the orchard.", "I appreciate this.",
      "I'm grateful for your sister's help."];
    for (const [i, text] of [...direct, ...general].entries()) f.seed("thanks-" + i, at(i + 1), text);
    f.seed("assistant", at(10), "I am grateful for your help.", {}, assistant);
    const passage = "I'm grateful for the garden. I appreciate you.";
    const first = f.seed("both", at(11), passage, { object: "I'm grateful for the garden." });
    f.worker.apply(first.e, { ...first.decision, object: "I appreciate you." }, undefined, "disabled",
      f.memory.authorize(f.actor, "wren"));
    const { experiences } = historyFor(f.memory, f.actor, {
      workspace: f.actor.workspace_id, agent: "wren", thread: "home", query: question,
      validAt: at(12), recordedAt: at(2000),
    }, false);
    expect(experiences).toHaveLength(direct.length + general.length + 2);
    expect(experiences.every(e => e.cues.includes("gratitude"))).toBe(true);
    expect(experiences.filter(e => e.directedThanks).map(e => e.source.event_id))
      .toEqual(["thanks-0", "thanks-1", "thanks-2", "thanks-3", "both"]);
  } finally { f.store.close(); }
});

function view(f: Story, id: string, day: number, subject: string, object: string,
  verb: "favor" | "oppose" | "value" = "favor", source: Record<string, unknown> = {}) {
  return f.seed(id, at(day), "I " + verb + " " + subject + " because " + object + ".",
    { subject, predicate: "agent_" + verb + "s", object }, { ...assistant, ...source });
}

test("retellings cannot refresh opinions or values and one popular topic cannot silence another", async () => {
  const f = companionFixture();
  try {
    const ask = "Would you choose night trains or coach?";
    const reason = "the sunrise is worth the journey";
    const value = "people deserve a choice";
    view(f, "near", 1, "coach", "the route comes closer to home");
    view(f, "seats", 2, "coach", "the seats lack space", "oppose");
    view(f, "sunrise", 3, "night trains", reason);
    view(f, "timetable", 4, "night trains", "timetables are generous");
    view(f, "choice", 5, "autonomy", value, "value");
    const original = await f.state(ask, at(180));
    f.store.transaction(() => {
      for (let i = 0; i < 50; i++) {
        view(f, "copy-" + i, i + 6, "night trains", reason, "favor", { evidence_root_ids: ["story:sunrise"] });
        view(f, "echo-" + i, i + 6, "autonomy", value, "value", { evidence_root_ids: ["story:choice"] });
      }
    });
    const copies = await f.state(ask, at(180));
    expect(copies.opinions).toEqual(original.opinions);
    expect(copies.principles).toEqual(original.principles);
    expect(copies.principles[0].source.event_id).toBe("choice");
    f.store.transaction(() => {
      for (let i = 0; i < 40; i++) {
        view(f, "train-" + i, 60 + i, "night trains", "they stop at station " + i);
        view(f, "doubt-" + i, 60 + i, "night trains", "they skip station " + i, "oppose");
      }
    });
    const comparison = await f.state(ask, at(180));
    expect(comparison.opinions.map(v => [v.topic, v.view])).toEqual([["night trains", "mixed"], ["coach", "mixed"]]);
    expect(comparison.opinions[1].basis.map(b => b.source.event_id).sort()).toEqual(["near", "seats"]);
    f.remove("choice");
    expect((await f.state(ask, at(180))).principles).toEqual([]);
  } finally { f.store.close(); }
});

test("assistant audience markers are checked before sampling opinions", async () => {
  const f = companionFixture();
  try {
    const ask = "What do you think of cycling?";
    const address = (conversation_audience: string) => ({ metadata: { conversation_audience } });
    view(f, "private", 1, "cycling", "it takes me outside", "favor", address("agent"));
    for (let i = 0; i < 20; i++)
      view(f, "guest-" + i, i + 2, "cycling", "I can reach park " + i, "favor", address("thread"));
    const owner = await f.state(ask, at(24));
    expect(owner.opinions[0].basis[0].source.event_id).toBe("private");
    const visitor = { conversation_scope: "thread", unverified_speaker: true };
    const guest = await f.state(ask, at(24), visitor);
    expect(guest.opinions[0].basis[0].source.event_id).toBe("guest-19");
    f.seed("owner", at(25), "I am curious.");
    expect((await f.state(ask, at(21), visitor)).opinions).toEqual([]);
  } finally { f.store.close(); }
});
