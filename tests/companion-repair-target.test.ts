import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readExperience, responseTurn } from "../src/companion-cues.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const concern="You broke my trust by revealing my address.";
const ask="How has our relationship changed?";
const others=[
  "We’re okay now that Mom is safe.", "We are good now financially.",
  "We're okay now, financially.", "We’re good now after the insurance payout.",
  "My sister and I had a fight. We’re okay now.", "Max  and  I made up. We’re good now.",
  "I argued with my brother. We're okay now.", "We’re okay now, my sister and I.",
  "We're okay now. I mean my brother and me.", "My cousin forgave me. We're good now.",
  "I’m sorry I hurt my sister.", "I’m sorry I missed my sister’s wedding.",
  "I’m sorry I hurt my sister when you were there.", "Sorry, I lied to Dad.",
  "I’m sorry I let my daughter down.", "I want to make amends. I hurt my brother.",
  "I'm sorry I missed the bus.", "I’m sorry for how I treated my daughter.",
  "I was wrong about the budget.", "I was wrong to blame Dad.",
  "I need to apologize to my brother.", "I apologize to the rest of the team.",
];
function allowed(content:string,object=content) {
  return companionEpisodeAllowed({kind:"episode",subject:"Speaker",predicate:"shared_experience",
    object,scope:"agent:wren",object_entity:false}, {role:"user",author_id:"alex",agent_id:"wren",content});
}

test("regret about another person and reports about a family are not gestures toward the assistant",async()=>{
  const f=companionFixture();
  try {
    for (const text of others) {
      expect(readExperience(text,"user","wren").cues,text).toEqual([]);
      expect(allowed(text),text).toBe(false);
      expect(responseTurn(text).cues,text).toEqual([]);
      const packet=await f.recall(text,at(2));
      expect(packet.companion!.response.posture,text).not.toBe("repair");
      expect(packet.agent_context,text).toBe("");
    }
  } finally {f.store.close()}
});

test("older witnesses about other relationships cannot soften or resolve a complaint",async()=>{
  const f=companionFixture();
  try {
    f.seed("breach",at(1),concern);
    const baseline=await f.state(ask,at(20));
    for (const [i,text] of others.entries()) {
      // Restore the literal witness as it would appear on an older row.
      const {id}=f.seed("unrelated-"+i,at(2,i),text);
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",text,id);
      const now=await f.state(ask,at(20));
      expect(now.relationship,text).toEqual(baseline.relationship);
      expect(now.reflection,text).toEqual(baseline.reflection);
      expect(now.grounding,text).toEqual(baseline.grounding);
    }
    f.seed("apology",at(21),"I'm sorry I snapped at you.");
    const apology=await f.state(ask,at(22));
    expect(apology.relationship.repair).toBe("unresolved");
    expect(apology.reflection!.observations.at(-1)!.signals).toEqual(["apology"]);
    f.seed("repair",at(23),"I forgive you. We’re okay now.");
    expect((await f.state(ask,at(24))).relationship.repair).toBe("healing");
    f.remove("repair");
    expect((await f.state(ask,at(24))).relationship.repair).toBe("unresolved");
  } finally {f.store.close()}
});

test("a clipped reply keeps its participants even beside an independent reconciliation",()=>{
  const reply="We’re okay now.";
  const actual="I forgive you for the typo.";
  const story="My sister and I made up. "+reply+" "+actual;
  expect(allowed(story,reply)).toBe(false);
  expect(allowed(story,actual)).toBe(true);
  const continued="My sister and I argued. We’re good now and I feel relieved.";
  expect(allowed(continued)).toBe(true);
  expect(readExperience(continued,"user","wren").cues).toEqual(["relief"]);
  const followed=reply+" I mean my sister and me. "+actual;
  expect(allowed(followed,reply)).toBe(false);
  expect(allowed(followed,actual)).toBe(true);
  for (const phrase of ["I’m sorry I hurt my sister.","We’re good now that Dad paid the bills."]) {
    const text=phrase+" I feel relieved.";
    expect(readExperience(text,"user","wren").cues).toEqual(["relief"]);
    expect(allowed(text,"I feel relieved.")).toBe(true);
    expect(responseTurn(text+" Please listen.").intent).toBe("listen");
    expect(responseTurn(text+" Don't save this.").intent).toBe("control");
  }
});

test("plain apologies and explicit repair remain available",()=>{
  for (const text of ["I’m sorry I hurt you.","I’m sorry for what I did.","I'm sorry I snapped.",
    "I’m sorry I let you down.","I apologize to you.","I was wrong.","I owe you an apology.",
    "I'm sorry I let it get to me like that.", "I was rude to ya. Sorry.",
    "I'm sorry I blamed you for missing my sister's wedding.", "I'm sorry for being rude."]) {
    expect(allowed(text),text).toBe(true);
    expect(responseTurn(text).cues,text).toContain("apology");
  }
  for(const text of ["We’re good now.", "We're okay now after our talk.", "You and I had a fight. We're okay now.",
    "I forgive you.", "I’m ready to make amends.", "We’re okay now that you apologized."]) {
    expect(allowed(text),text).toBe(true);
    expect(responseTurn(text).cues,text).toContain("repair");
  }
});
