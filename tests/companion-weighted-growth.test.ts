import { expect, test } from "bun:test";
import { at, assistant, companionFixture } from "./companion-fixture.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn } from "../src/companion-cues.ts";
import type { Encounter } from "../src/companion-evidence.ts";
import { companionState } from "../src/companion-state.ts";

const care = "I trust you. I love you. I appreciate your help.";
const grief = "I am grieving. I feel vulnerable.";
const hurt = "You broke my trust.";
const repair = "I forgive you.";
const mixed = "I'm thrilled and worried.";
const owner = {companion_details:true, unverified_speaker:false};
const when = (hours: number) => new Date(Date.parse(at(120, 23)) + hours * 3_600_000).toISOString();

test("intervening thanks and quieter repetitions keep earned trust and the way mixed feelings are received", async () => {
  for (const [words, confidence] of [["I appreciate your help.", .9], [care, .51]] as const) {
    const f = companionFixture();
    try {
      const read = (time = 96) => f.state(mixed, when(time), owner);
      for (let i=4; i>=0; i--) f.seed("day-"+i, when(i*24), care);
      const earlier = await read(8), before = await read();
      expect(before.response.acknowledge_both).toBe("candid");
      expect(before.emotions.love).toBeGreaterThan(.24);
      for (let i=0; i<4; i++) {
        const row = f.seed("extra-"+i, when(i*24+12), words, {confidence});
        expect(companionEpisodeAllowed(row.decision, row.e)).toBe(true);
      }
      const after = await read();
      expect(after.grounding.independent_experiences).toBe(9);
      expect(after.relationship).toEqual(before.relationship);
      expect(after.emotions.love).toBe(before.emotions.love);
      expect(after.character).toEqual(before.character);
      expect(after.response.acknowledge_both).toBe("candid");
      // The lasting change is covered, but immediate evidence is still available.
      expect(after.grounding.sources.map(s=>s.event_id)).toContain("extra-3");
      expect(after.mood).not.toEqual(before.mood);
      expect(await read(8)).toEqual(earlier);
      const guest = await f.state(mixed, when(96), {unverified_speaker:true, conversation_scope:"thread", thread_id:"new"});
      expect(guest.relationship.trust).toBe(.5);
      expect(guest.grounding.sources).toHaveLength(0);
      for (let i=0; i<3; i++) f.remove("extra-"+i);
      f.event("extra-3", "I visited the theater.", when(84), {revision:2});
      expect(await read()).toEqual(before);
    } finally { f.store.close(); }
  }
});

test("a reply from the assistant between two disclosures cannot dilute the person's influence", async () => {
  const f = companionFixture();
  try {
    const read = () => f.state("Have I made you more patient?", when(96), owner);
    for (let i=0; i<=4; i++) f.seed("a-"+i, when(i*24), grief);
    const before = await read();
    expect(before.reflection).toMatchObject({focus:"adaptation", comparison:{trait:"patience"}});
    for (let i=0; i<4; i++) f.seed("b-"+i, when(i*24+12), grief, {}, assistant);
    const after = await read();
    expect(after.grounding.independent_experiences).toBe(9);
    expect(after.character.patience).toBe(before.character.patience);
    expect(after.reflection?.observations).toEqual(before.reflection?.observations);
    expect(after.reflection?.observations.every(o=>o.source.role==="user")).toBe(true);
    expect(after.relationship).toEqual(before.relationship);
  } finally { f.store.close(); }
});

test("a faded disclosure and assistant echoes cannot turn one recent report into a learned response", async () => {
  const f = companionFixture();
  try {
    const read = () => f.state(mixed, when(6), owner);
    for (let i=1; i<=18; i++) f.seed("echo-"+i, when(-24*i), grief, {}, assistant);
    f.seed("today", when(0), grief);
    expect((await read()).response.acknowledge_both).toBe("open");
    f.seed("years-ago", when(-24*365*9), grief);
    const old = await read();
    expect(old.character.patience).toBeGreaterThan(.69);
    expect(old.grounding.independent_experiences).toBe(20);
    expect(old.response.acknowledge_both).toBe("open");
    f.seed("another", when(-25), grief);
    expect((await read()).response.acknowledge_both).toBe("patient");
    f.remove("another");
    expect(await read()).toEqual(old);
  } finally { f.store.close(); }
});

test("the earlier declaration of affection still counts when recent evidence is stronger", async () => {
  const f = companionFixture();
  try {
    for (let i=1; i<=14; i++) f.seed("trust-"+i, when(-24*i), "I trust you. I appreciate your help.");
    f.seed("early", when(0), "I love you.", {confidence:.53});
    f.seed("today", when(24), "I love you.");
    const before = await f.state("Hello", when(24));
    f.seed("minute", when(1/60), "I love you.");
    const after = await f.state("Hello", when(24));
    expect(before.emotions.love).toBeGreaterThan(.24);
    expect(after.emotions.love).toBeGreaterThanOrEqual(before.emotions.love);
    f.remove("early");
    expect((await f.state("Hello", when(24))).emotions.love).toBeLessThan(.24);
  } finally { f.store.close(); }
});

test("repeated objections and repairs keep their order, even at nearly equal confidence", async () => {
  for (const [first, second] of [[hurt, repair], [repair, hurt]]) {
    const f = companionFixture();
    try {
      for (let d=2; d<9; d++) f.seed("care-"+d, when(-24*d), care);
      f.seed("initial", when(-12), hurt);
      f.seed("first", when(0), first);
      f.seed("second", when(2), second);
      const read = () => f.state(mixed, when(4), owner);
      const partial = await read();
      f.seed("last", when(4), first);
      const tied = await read();
      expect(tied.relationship.repair).toBe(first===hurt ? "unresolved" : "healing");
      f.seed("last", when(4), first, {confidence:.900001}, {revision:2});
      const close = await read();
      expect(close.relationship).toEqual(tied.relationship);
      expect(close.response.acknowledge_both).toBe(tied.response.acknowledge_both);
      f.remove("last", 3);
      expect(await read()).toEqual(partial);
    } finally { f.store.close(); }
  }
});

test("weaker reports between daily visits preserve growth across different kinds of evidence", () => {
  const turn = readTurn("Hello");
  const project = (experiences: Encounter[]) =>
    companionState({experiences, positions:[], principles:[], bounded:false}, turn, when(102));
  for (const cue of ["trust","affection","curiosity","joy","grief","mortality","rupture","repair"] as const) {
    for (let trial=0; trial<24; trial++) {
      const direct: Encounter[] = [], repeats: Encounter[] = [];
      const row = (hour: number, confidence: number): Encounter => ({
        source:{role:"user", occurred_at:when(hour), client_id:"story", event_id:String(hour), memory_id:"m"+hour, revision:1},
        cues:[cue], confidence,
      });
      if (cue==="repair") direct.push({...row(-24,.9), cues:["rupture"]});
      for (let i=0; i<=4; i++) {
        direct.push(row(24*i, .78 + trial/120));
        if (i===4) continue;
        for (let j=0; j<3; j++) repeats.push(row(24*i + 1 + 8*j + trial%6, .50 + ((i+j+trial)%19)/100));
      }
      const a = project(direct);
      const b = project([...direct, ...repeats].sort((x,y)=>x.source.occurred_at.localeCompare(y.source.occurred_at)));
      expect(b.character, cue).toEqual(a.character);
      expect(b.relationship, cue).toEqual(a.relationship);
      expect(b.emotions.love, cue).toBe(a.emotions.love);
      expect(b.finitude.awareness, cue).toBe(a.finitude.awareness);
    }
  }
});
