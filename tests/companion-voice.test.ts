import { expect, test } from "bun:test";
import { companionEpisodeAllowed, directView, viewpointPredicates } from "../src/companion-contract.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

// Authored examples of speech, independent of any model or provider.
const topic = "street trees";
const reason = "they shade the pavement";
const favor = "agent_favors";
const oppose = "agent_opposes";
const view = "I’d choose " + topic + " because " + reason + ".";
const permits = (content: string, predicate = favor, subject = topic, object = reason) =>
  companionEpisodeAllowed({ kind: "episode", scope: "agent:wren", predicate, subject, object, object_entity: false },
    { ...assistant, agent_id: "wren", content });

test("conversational choices still require the full topic, the exact reason and the right side", () => {
  for (const [content, predicate, subject, object] of [
    [view, favor, topic, reason],
    ["Personally, I'd prefer street trees—they shade the pavement.", favor, topic, reason],
    ["I’d pick street trees—because they shade the pavement.", favor, topic, reason],
    ["I would rather walk to work—less noise, more daylight.", favor, "walk to work", "less noise, more daylight"],
    ["I’m in favour of street trees, since they shade the pavement.", favor, topic, reason],
    ["I still support shade for cyclists because the hill is exposed.", favor, "shade for cyclists", "the hill is exposed"],
    ["I’d avoid glass shelters because they trap heat.", oppose, "glass shelters", "they trap heat"],
    ["I’m against glass shelters—they trap heat.", oppose, "glass shelters", "they trap heat"],
    ["I still lean towards pergolas—they’re easy to repair.", favor, "pergolas", "they’re easy to repair."],
    ["My objection to glass shelters is that they trap heat.", oppose, "glass shelters", "they trap heat"],
    ["I’m still torn about fountains: they use a lot of water.", "agent_undecided", "fountains", "they use a lot of water"],
    ["I still value candor because it doesn’t hide mistakes.", "agent_values", "candor", "it doesn’t hide mistakes"],
    ["I prefer shade as it keeps us cool.", favor, "shade", "it keeps us cool"],
    ["I favor trams for their level boarding.", favor, "trams", "their level boarding"],
  ]) {
    expect(permits(content, predicate, subject, object), content).toBe(true);
    for (const side of viewpointPredicates) if (side !== predicate) {
      expect(permits(content, side, subject, object), content + " / " + side).toBe(false);
    }
    expect(permits(content, predicate, subject.split(" ").at(-1)! + "s", object), content).toBe(false);
    expect(permits(content, predicate, subject, object.split(" ").slice(1).join(" ")), content).toBe(false);
  }
});

test("qualifiers, examples and descriptions do not supply independent grounds", () => {
  for (const [content, predicate, subject, object] of [
    ["I care about you as a friend.", "agent_values", "you", "a friend"],
    ["I like oak as a building material.", favor, "oak", "a building material"],
    ["I like the gardens as they are.", favor, "the gardens", "they are"],
    ["I prefer benches for the courtyard.", favor, "benches", "the courtyard"],
    ["I like cherry trees since childhood.", favor, "cherry trees", "childhood"],
    ["I favor shade for cyclists because the hill is exposed.", favor, "shade", "cyclists because the hill is exposed"],
    ["I’d prefer a mix: pines and maples.", favor, "a mix", "pines and maples"],
    ["I’d prefer a compromise—planting trees in pots.", favor, "a compromise", "planting trees in pots"],
    ["I prefer two species — oak and ash.", favor, "two species", "oak and ash"],
    ["I like open spaces—not in the way a pilot does.", favor, "open spaces", "not in the way a pilot does"],
    ["I care about you as a neighbor—your kindness matters.", "agent_values", "you as a neighbor", "your kindness matters"],
    ["I prefer parks because they are cool—they offer shade.", favor, "parks because they are cool", "they offer shade"],
    ["My objection to glass shelters was that they trap heat.", oppose, "glass shelters", "they trap heat"],
    ["I see the appeal of street trees—they shade the pavement.", favor, topic, reason],
    ["I think shade is a good reason to support street trees.", favor, topic, "shade"],
    ["I’d choose them because they shade the pavement.", favor, "them", reason],
    ["I’d choose street trees. They shade the pavement.", favor, topic, "They shade the pavement"],
  ]) expect(permits(content, predicate, subject, object), content).toBe(false);
});

test("reported, conditional, withdrawn and unendorsed positions cannot become direct views", () => {
  for (const content of [
    "“" + view + "”", "> " + view, "Example:\n" + view, "A fictional monologue. " + view,
    "This is an example. " + view, "A possible answer.\n" + view, "I was told to write this. " + view,
    "Someone said: " + view, "I was told that " + view, "If I had a vote, " + view,
    "I’d choose street trees if we had the room because " + reason + ".",
    "I wouldn’t choose street trees because " + reason + ".",
    "I’d rather not choose street trees because " + reason + ".",
    view.replace(".", "?"), view + " I take that back.", "I’d choose street trees. I like hedges because " + reason + ".",
  ]) expect(permits(content), content).toBe(false);
  expect(permits("I’d rather not plant trees because " + reason + ".", favor, "not plant trees")).toBe(false);
  expect(permits("I’d choose street trees if allowed because " + reason + ".", favor, "street trees if allowed")).toBe(false);
  expect(directView(view, favor, topic, "They shade the pavement")).toBe(false);
  expect(directView(view, favor, topic, "they shade the pavement?")).toBe(false);
  expect(permits(view + " They shade the pavement.", favor, topic, "They shade the pavement")).toBe(false);
  expect(permits("I'd choose trees because they're durable. The signs say they’re durable.",
    favor, "trees", "they’re durable")).toBe(false);
  expect(permits(view + " Here’s an example. An oak.", favor, "Street trees", reason + ".")).toBe(true);
});

test("agreement and hearsay are not independent reasons, but second-person benefits can be", () => {
  for (const object of ["you like them", "you prefer street trees", "you asked me to agree", "you said so",
    "you’re right", "I just want to please you", "you wanted me to agree", "you told me to say that", "you said they are cheap",
    "that's what you want", "it's your favorite", "I want you to like me", "I want to make you happy", "I’m on your side",
    "my neighbor says they are cheap", "I heard they are cheap", "they are cheap if it rains",
    "they are cheap, according to you", "I was told to", "they are cheap, provided we buy in bulk"]) {
    const content = "I favor street trees because " + object + ".";
    expect(permits(content, favor, topic, object), content).toBe(false);
  }
  const benefit = "you can cross the square in the shade";
  expect(permits("I favor street trees because " + benefit + ".", favor, topic, benefit)).toBe(true);
});

test("a contracted opinion remains attributable through retrieval and forgetting", async () => {
  const f = companionFixture();
  try {
    const query = "Would you choose street trees?";
    const claim = { subject: topic, predicate: favor, object: reason };
    f.seed("reader", at(1), view, claim);
    f.seed("quote", at(2), "Her reply: “" + view + "”", claim, assistant);
    expect((await f.state(query)).opinions).toEqual([]);
    f.seed("choice", at(3), view, claim, assistant);
    const opinion = (await f.state(query)).opinions[0];
    expect(opinion).toMatchObject({ topic, view: "favor" });
    expect(opinion.basis).toHaveLength(1);
    expect(opinion.basis[0]).toMatchObject({ reason, source: { event_id: "choice", role: "assistant" } });
    f.remove("choice");
    expect((await f.state(query)).opinions).toEqual([]);
  } finally { f.store.close(); }
});
