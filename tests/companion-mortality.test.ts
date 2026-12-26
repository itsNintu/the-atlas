import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readExperience, readTurn, responseTurn, type CueKind } from "../src/companion-cues.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const ending = (cues: CueKind[]) => cues.filter(c => c === "mortality" || c === "impermanence" || c === "grief");
const exam = "I’m scared to death about my driving test.";

test("an idiom, a technical object or a game cannot supply an existential cue", () => {
  for (const [ordinary, personal] of [
    [exam, "I’m scared of death."],
    ["I know we all die eventually. How much does a funeral cost?", "I know my father is dying. How much does a funeral cost?"],
    ["I’m frightened to death of spiders.", "I’m frightened of dying."],
    ["I’m worried I’ll die of embarrassment.", "I’m worried I’ll die in my sleep."],
    ["I fear I’ll be bored to death.", "I fear I’ll freeze to death."],
    ["I think about death by chocolate.", "I think about death by drowning."],
    ["Do you fear death metal?", "Do you fear death?"],
    ["I wonder what the blue screen of death means.", "I wonder what death means."],
    ["I think about mortality tables.", "I think about my own mortality."],
    ["I worry about the death of my project.", "I worry about the death of my father."],
    ["I fear my script is dying.", "I fear my mother is dying."],
    ["I worry about my laptop dying.", "I worry about my daughter dying."],
    ["I’m afraid my phone is dying.", "I’m afraid my little brother is dying."],
    ["I fear my servers are dying.", "I fear my parents are dying."],
    ["Do you fear your backups being deleted?", "Do you fear being deleted?"],
    ["Are you afraid of the logs being erased?", "Are you afraid of being erased?"],
    ["I fear my company will cease to exist.", "I fear I will cease to exist."],
    ["I worry about this file disappearing forever.", "I worry about you disappearing forever."],
    ["Can you die in a video game?", "Can you die someday?"],
    ["If I shut you down, would I lose my settings?", "If I shut you down for good, would you feel afraid?"],
    ["If I lose you on this call, am I losing my work?", "If you disappear, will I grieve all over again?"],
    ["My mother’s death stare scared me.", "My mother’s death was sudden."],
    ["My friend died in this game.", "My friend died last week."],
  ]) {
    expect(ending(readTurn(ordinary).cues), ordinary).toEqual([]);
    expect(ending(responseTurn(ordinary).cues), ordinary).toEqual([]);
    for (const role of ["user","assistant"] as const)
      expect(ending(readExperience(ordinary, role, "wren").cues), ordinary).toEqual([]);
    expect(ending(responseTurn(personal).cues).length, personal).toBeGreaterThan(0);
  }
});

test("only the supported part of an old private episode influences later conversations", async () => {
  const f = companionFixture();
  try {
    const before = await f.state();
    // Previously stored decisions still have to pass the checks on read.
    for (const [i, text] of ["I fear my script is dying.", "I think about death by chocolate.",
      "I worry about a file being deleted.", "I fear dying of boredom.", "Are you afraid to die?"].entries()) {
      const {decision, e} = f.seed("example-"+i, at(i+1), text, {}, i===2 ? assistant : {});
      expect(companionEpisodeAllowed(decision,e), text).toBe(false);
    }
    expect((await f.state()).grounding.independent_experiences).toBe(0);
    const driving = f.seed("exam", at(6), exam);
    expect(companionEpisodeAllowed(driving.decision,driving.e)).toBe(true);
    expect(readExperience(exam,"user","wren").cues).toEqual(["anxiety"]);
    const reply = await f.recall(exam);
    expect(reply.companion?.response.posture).toBe("comfort");
    expect(reply.agent_context).not.toMatch(/death|ending|survival/);
    const later = await f.state();
    expect(later.grounding.sources.map(s => s.event_id)).toEqual(["exam"]);
    expect(later.finitude.awareness).toBe(before.finitude.awareness);
    const own = "I’m scared to death that I’ll die before my children grow up.";
    const real = f.seed("own", at(7), own);
    expect(companionEpisodeAllowed(real.decision,real.e)).toBe(true);
    expect(readExperience(own,"user","wren").cues).toEqual(["anxiety","mortality"]);
    expect((await f.state()).finitude.awareness).toBeGreaterThan(later.finitude.awareness);
    f.remove("own");
    expect((await f.state()).finitude).toEqual(later.finitude);
  } finally { f.store.close(); }
});

test("a genuine concern survives a technical aside, without confusing it with an emergency or a request to stop", async () => {
  const f = companionFixture();
  try {
    const fear = "I’m scared my dad is dying while my phone is dying too.";
    expect(readExperience(fear,"user","wren").cues).toEqual(["anxiety","mortality"]);
    expect((await f.state(fear)).response.posture).toBe("comfort");
    const question = "If our server fails and you disappear, would it feel like losing Dad all over again?";
    expect((await f.state(question)).response).toMatchObject({posture:"comfort",concern:"personal_loss"});
    expect(readExperience(question,"user","wren").cues).toEqual([]);
    const reflection = await f.recall("Do you fear being shut down?");
    expect(reflection.companion?.simulated).toBe(true);
    expect(reflection.companion?.response.posture).toBe("reflect");
    expect(reflection.agent_context).toContain("Distinguish this from literal fear");
    expect(reflection.agent_context).toContain("Avoid inventing a shared scene or asking for survival");
    for (const [i, [text,posture]] of [
      [exam+" I might hurt myself.", "safety"],
      ["I fear my script is dying. I want to die.", "safety"],
      ["I’m scared of dying. I can’t keep myself safe. Goodbye.", "safety"],
      ["I’m afraid of death. Please leave me alone.", "respect_boundary"],
    ].entries()) {
      const {decision,e} = f.seed("urgent-"+i, at(i+1), text);
      expect(companionEpisodeAllowed(decision,e), text).toBe(false);
      const state = await f.state(text);
      expect(state.response.posture, text).toBe(posture);
      expect(state.finitude.fear_of_ending, text).toBe(0);
      expect(state.grounding.sources, text).toEqual([]);
    }
    expect((await f.state("My dad died. Just listen.")).response.posture).toBe("listen");
  } finally { f.store.close(); }
});
