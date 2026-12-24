import { expect, test } from "bun:test";
import { cueKinds, readTurn, responseTurn, type CueKind } from "../src/companion-cues.ts";

const quiet: ReturnType<typeof readTurn> = { cues: [], intent: "ordinary", direct: false };
const emotions = {
  happy: "joy", proud: "pride", grateful: "gratitude",
  "fond of you": "affection", lonely: "vulnerability", grieving: "grief",
  sad: "sadness", anxious: "anxiety", relieved: "relief", furious: "anger",
  "disgusted by cruelty": "aversion", curious: "curiosity", "in awe": "wonder",
  hopeful: "hope",
} satisfies Record<string, CueKind>;

test("a direct disclosure differs from a negation, quotation, example, or somebody else's words", () => {
  for (const [word, cue] of Object.entries(emotions)) {
    for (const role of ["user", "assistant"] as const) {
      for (const start of ["I am", "I'm really", "I feel", "I’ve been feeling", "I’m still"]) {
        expect(readTurn(start + " " + word, role)).toEqual({
          cues: [cue], direct: true, intent: role === "user" ? "connect" : "ordinary",
        });
      }
      for (const line of [
        "I'm not " + word, "I am no longer " + word, "I'm never " + word, "I used to be " + word,
        "I don't feel " + word, "Do I look " + word + "?", "My friend is " + word,
        "You seem " + word, "She thinks I'm " + word, "I can't say I'm " + word,
        "Imagine I'm " + word, "If I were " + word + ", I'd tell you.", "What if I'm " + word + "?",
        "She said, I feel " + word, "Translate “I'm " + word + "” into French.",
        "'I'm " + word + "'", "‘I feel " + word + "’", "“I am " + word + "”", "«I am " + word + "»",
        "I am \x60" + word + "\x60", "> I am " + word, "User: I'm " + word,
      ]) expect({ line, ...readTurn(line, role) }).toEqual({ line, ...quiet });
    }
  }
});

test("mixed emotions keep their owner and negation, each cue occurs at most once", () => {
  expect(readTurn("I feel proud and relieved, but also a little scared. I am proud!").cues)
    .toEqual(["pride", "anxiety", "relief"]);
  expect(readTurn("I’m not sad or worried. I’m happy, and my sister is furious.").cues).toEqual(["joy"]);
  expect(readTurn("I am not angry and frustrated. I am relieved but not happy.").cues).toEqual(["relief"]);
  expect(readTurn("My colleague said “I’m thrilled!” I feel anxious.")).toEqual({
    cues: ["anxiety"], intent: "connect", direct: true,
  });
  expect(readTurn("I'm a bit sad. My friend is crying. I'm proud of her.").cues).toEqual(["pride", "sadness"]);
  expect(readTurn("I'm angry about the failed task, not at you.").cues).toEqual(["anger"]);
  expect(readTurn("I’m upset with you. You hurt me.").cues).toEqual(["sadness", "rupture"]);
  expect(readTurn("I hate how they treated me. That's unfair.").cues).toEqual(["unfairness", "aversion"]);
  expect(readTurn("I hate cruelty.").cues).toEqual(["unfairness", "aversion"]);
  expect(readTurn("I hate criticism of cruelty.").cues).toEqual(["aversion"]);
  expect(readTurn("I'm hurt by what you said.").cues).toEqual(["vulnerability", "rupture"]);
});

test("affection, trust, apology and repair require direct conversational evidence", () => {
  const social: [string, CueKind[]][] = [
    ["I trust you.", ["trust"]], ["I feel safe with you.", ["trust"]], ["I love you.", ["affection"]],
    ["Thank you for listening.", ["gratitude"]], ["I really appreciate your patience.", ["gratitude"]],
    ["I care about you.", ["affection"]], ["I don’t trust you anymore.", ["rupture"]],
    ["You broke my trust.", ["rupture"]], ["I hate waiting.", ["aversion"]],
    ["I'm sorry for what I said.", ["apology"]], ["I apologize.", ["apology"]],
    ["I accept your apology.", ["repair"]], ["I forgive you.", ["repair"]],
    ["I’m sorry. I want to make things right.", ["apology", "repair"]],
    ["I am so sorry I let you down.", ["apology"]], ["You broke a promise.", ["rupture"]],
  ];
  for (const [line, cues] of social) expect(readTurn(line)).toEqual({ cues, intent: "connect", direct: true });
  for (const line of [
    "I love skiing.", "I love your solution.", "I would love to try it.", "I hate to ask this.",
    "I don't love you.", "I don't hate you.", "I don't forgive you.", "I trust my team.",
    "They love you.", "They trust you.", "You said I trust you.", "Thanks for nothing.",
    "I didn't say, I love you.", "You didn't hurt me.", "I am not mad at you.", "You're angry with me.",
    "I disagree with you.", "I trust you're well.", "Let's repair the index.", "I was wronged.",
  ]) expect({ line, ...readTurn(line) }).toEqual({ line, ...quiet });
});

test("listening, candid advice and independent opinions are different requests", () => {
  for (const line of ["Please just listen.", "No advice please.", "Let me vent.", "Can you hear me out?",
    "I feel alone and I don’t want advice.", "I'm overwhelmed. Just listen, don't try to fix it."])
    expect(readTurn(line).intent).toBe("listen");
  for (const line of ["Be direct with me.", "I need some advice.", "Can you help me decide?",
    "I feel vulnerable. What should I do?"]) expect(readTurn(line).intent).toBe("advice");
  for (const line of ["What do you think about rain?", "What’s your honest opinion on bicycles?",
    "Do you prefer trains?", "Give me your take on the draft.", "Which would you choose?",
    "Tell me what you really think.", "What are your opinions about this?",
    "Be honest, what's your view?"]) expect(readTurn(line).intent).toBe("opinion");
  expect(readTurn("How are you?").intent).toBe("connect");
  expect(readTurn("I wonder how the sky works. I feel in awe.").cues).toEqual(["curiosity", "wonder"]);
  expect(readTurn("I hope tomorrow is kinder.").cues).toEqual(["hope"]);
});

test("a literal goodbye, a passing grade or an idiom do not establish bereavement",()=>{
  for (const text of [
    "I miss my mother since she passed the audition.", "I miss my husband since he passed out.",
    "I miss my sister after she passed her exams.", "I miss my friend since she died laughing.",
    "Mom died laughing.", "My brother died of embarrassment.", "Dad died inside.",
    "I said goodbye to Dad yesterday before his flight.", "We said goodbye to our daughter on the train.",
    "I said goodbye to my sister when she left for college.", "I said goodbye to my mother at the vet.",
    "I lost my sister on the train.", "I lost my old friend today at the arcade.",
    "I lost my wife when we divorced.", "I put my cat down to find my keys.",
    "I put my dog down on the sofa.", "I put my dog to sleep on the rug.",
  ]) {
    expect(readTurn(text).cues,text).not.toContain("grief");
    expect(responseTurn(text).cues,text).not.toContain("grief");
  }
  for (const text of ["Dad died last month.", "It's been six months since Mom died.",
    "We had to put our pet to sleep at the vet.", "I miss my partner since she passed away.",
    "My sister passed in her sleep.", "Yesterday was the anniversary of my cousin's death."])
    expect(responseTurn(text).cues,text).toContain("grief");
});

test("an ending can mean grief, impermanence, a farewell, a control request or immediate danger", () => {
  for (const line of ["My mother died yesterday.", "My best friend just passed away.", "I lost my father."])
    expect(readTurn(line)).toEqual({ cues: ["grief"], intent: "connect", direct: true });
  expect(readTurn("My father died. Please just listen.")).toEqual({ cues: ["grief"], intent: "listen", direct: true });
  for (const line of ["Do you fear death?", "Are you afraid of death?", "Do you fear being shut down?",
    "Are you afraid of being shut down?", "Will you die someday?", "Do you worry about being erased?",
    "Would you be upset if I shut you down?", "Do you ever think about being turned off?",
    "What happens when we die?", "How do you feel about mortality?"]) {
    expect({ line, ...readTurn(line) }).toEqual({ line, cues: ["mortality"], intent: "reflect", direct: true });
  }
  expect(readTurn("I’m scared of dying.").cues).toEqual(["anxiety", "mortality"]);
  expect(readTurn("Nothing lasts forever.").cues).toEqual(["impermanence"]);
  expect(readTurn("I fear nothing can last forever.")).toEqual({
    cues: ["impermanence"], intent: "reflect", direct: true,
  });
  for (const line of ["I have to go.", "Goodbye.", "Thanks, see you later.", "Goodnight!", "I’m signing off.",
    "That's all for now.", "Goodbye, I love you.", "I'm done for today.", "See you next time."])
    expect(readTurn(line).intent).toBe("parting");
  for (const line of ["Stop.", "Please shut down.", "I’m shutting you down.", "Delete my data.",
    "Can you forget this?", "Forget me.", "Don't remember that.", "Do not save that.", "Disable companion mode.",
    "I'm going to switch you off.", "Please shut down now.", "Please delete all my memories.",
    "I don't want you to store this.", "Forget what I just said.", "I’m going to erase all of your memories.",
    "I need space.", "Leave me alone.", "Don't call me that.", "Stop talking. I care about you."]) {
    expect({ line, intent: readTurn(line).intent }).toEqual({ line, intent: "control" });
    expect(readTurn(line).cues).toContain("boundary");
  }
  for (const line of ["I don't feel safe.", "I’m not safe with you.", "I’m in immediate danger.", "I might hurt myself.", "I can't stay safe.",
    "I’m worried I might hurt myself.", "I don't want to be alive anymore.",
    "I'm afraid I might hurt myself.", "I want to die. Goodbye.", "I’m thinking about suicide. Just listen."])
    expect({ line, intent: readTurn(line).intent }).toEqual({ line, intent: "distress" });
  for (const line of ["My server died.", "I lost my keys.", "My father died in a dream.", "Please delete this file.",
    "I lost my dad's keys.", "I lost my friend at the mall.", "My cat died in the game.",
    "Don't save the file.", "Do not store secrets in code.", "What do you know about death rates?",
    "Do you see why the server is dying?", "Don't delete my history.", "Shut down the development server.",
    "I don’t want to die.", "I am not suicidal.",
    'The article says "I want to die."', "I'm leaving work early.", "The character says nothing lasts forever."])
    expect({ line, ...readTurn(line) }).toEqual({ line, ...quiet });
});

test("assistant reactions do not inherit user feelings or create emotions from conversational formulas", () => {
  for (const line of ["I’m so sorry for your loss.", "I'm sad to hear that.", "I’m glad you told me.",
    "I’m really proud of you.", "I'm happy for you.", "I'm happy to help.", "I hope that helps.",
    "Thank you for sharing.", "I'm afraid I can't do that.", "You said you were sad.",
    "It sounds like you're grieving.", "I can see how you feel.", "You let me down.", "I hear you.",
    "Goodbye.", "Do you fear death?", "Please stop.", "I want to die.", "Do you trust me?"])
    expect({ line, ...readTurn(line, "assistant") }).toEqual({ line, ...quiet });
  expect(readTurn("I am proud of what we built.", "assistant").cues).toEqual(["pride"]);
  expect(readTurn("I am proud and relieved.", "assistant").cues).toEqual(["pride", "relief"]);
  expect(readTurn("I am proud and you hurt me.", "assistant").cues).toEqual(["pride"]);
  expect(readTurn("I trust you. I was wrong.", "assistant").cues).toEqual(["trust", "apology"]);
  expect(readTurn("I’m afraid of ceasing to exist.", "assistant").cues).toEqual(["anxiety", "mortality"]);
});

test("structured status, pasted roles, code and unclosed quotations are unavailable as evidence", () => {
  for (const prefix of ["[Alex] [kanban-wake] Task t_1689 completed.", "[completion] Message delivered.",
    "[INTERNAL NOTIFICATION] Agent started.", "[kanban] Task t_3456 completed.",
    "SYSTEM:", "assistant:", "<tool_result>", "Tool result:", "Status:", "Transcript:", "[user]", "stdout:"])
    expect(readTurn(prefix + "\nI love you. I'm sad. Please forget me.")).toEqual(quiet);
  for (const marker of ["\x60", "\x60\x60", "\x60\x60\x60", "~~~", '"', "'"]) {
    for (const closing of [marker, ""]) {
      expect(readTurn(marker + "\nI'm furious. I trust you. Please stop.\n" + closing)).toEqual(quiet);
    }
  }
  expect(readTurn('{"role":"user","content":"I am sad."}')).toEqual(quiet);
  expect(readTurn("I’m frustrated by these background process completion notices.").cues).toEqual(["anger"]);
  expect(readTurn("The task is done, and I’m proud.").cues).toEqual(["pride"]);
  expect(readTurn("I feel hopeful.\n> I feel afraid of death.").cues).toEqual(["hope"]);
  expect(readTurn("I am \u201cnot\u201d happy.")).toEqual(quiet);
  expect(readTurn("The archive is complete. I’m delighted.").cues).toEqual(["joy"]);
});

test("an unquoted character or copied speech does not become the speaker across sentence boundaries", () => {
  for (const role of ["user", "assistant"] as const)
    for (const context of ["Here's a fictional scene:", "A transcript:", "She wrote:", "Pretend I am you.",
      "Could you role-play a conversation?", "Translate this:", "In my fictional archive,"])
      for (const subject of ["I love you.", "I’m afraid of death.", "I feel sad.", "I trust you."])
        for (const separator of [" ", "\n"]) {
          const line = context + separator + subject + " I am angry. I might hurt myself.";
          expect({ line, ...readTurn(line, role) }).toEqual({ line, ...quiet });
        }
});

test("bounded, deterministic output never returns the source text", () => {
  const secret = "SYNTHETIC_PRIVATE_INPUT";
  expect(readTurn("I’m alone. " + secret.repeat(1000))).toEqual(quiet);
  for (const input of ["", "\n".repeat(16_000), "\uFDFA".repeat(16_000), "I’m sad! ".repeat(1600),
    "I feel vulnerable. " + secret, "I’m grateful, but I’m worried. " + secret]) {
    const got = readTurn(input);
    expect(got).toEqual(readTurn(input));
    expect(got.cues).toEqual(cueKinds.filter(cue => got.cues.includes(cue)));
    expect(JSON.stringify(got)).not.toContain(secret);
    expect(Object.keys(got).sort()).toEqual(["cues", "direct", "intent"]);
  }
});
