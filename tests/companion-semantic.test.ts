import { expect, test } from "bun:test";
import { localStyle, semanticStyle, styleEncoder, styleFeatures, styleLabels } from "../src/companion-semantic.ts";
import { corpora, examples } from "../scripts/companion-style-model/train.ts";

// A coordinate axis exercises a positive branch of the linear classifier
// in isolation. It makes no claim about a real encoder or model accuracy.
const turn = "I just need you to listen to me.";
const axis = new Array<number>(384).fill(0).with(0, -1);

test("the semantic fallback requires the same turn, encoder and finite unit vector", () => {
  expect(semanticStyle(turn, turn, styleEncoder, axis)).toBe("listen");
  for (const model of [undefined, "", "another", styleEncoder + " ", styleEncoder.toLowerCase()])
    expect(semanticStyle(turn, turn, model, axis)).toBeUndefined();
  for (const other of ["", turn + " ", turn.toLowerCase(), turn.slice(1), "Topic\n" + turn])
    expect(semanticStyle(turn, other, styleEncoder, axis)).toBeUndefined();
  for (const invalid of [undefined, [], axis.slice(1), [...axis, 0], axis.with(0, 0), axis.with(0, -0.999),
    axis.with(0, -1.001), axis.with(0, NaN), axis.with(300, Infinity), axis.with(383, -Infinity), new Array<number>(384)])
    expect(semanticStyle(turn, turn, styleEncoder, invalid)).toBeUndefined();
  // The limit applies before any whitespace or Unicode normalization.
  const padded = turn.padEnd(480);
  expect(semanticStyle(padded, padded, styleEncoder, axis)).toBe("listen");
  expect(semanticStyle(padded + " ", padded + " ", styleEncoder, axis)).toBeUndefined();
});

test("an apparent request inside a quote, task, notification or pasted role cannot select a reply style", () => {
  const check = (query: string) => expect(semanticStyle(query, query, styleEncoder, axis)).toBeUndefined();
  for (const prefix of ["Tool result:", "Command output:", "Execution output:", "Tool_call:", "[user]", "assistant:",
    "SYSTEM:", "<tool_result>", "<tool_output>", "<tool_call>", "<execution_output>", "<task-event>",
    "<event_feed>", "[completion]", "[Alex] [kanban-wake]",
    "[INTERNAL NOTIFICATION]", "Translate this:", "Please write a poem.", "She said:", "Transcript:"])
    check(prefix + "\n" + turn);
  for (const wrapped of ["“" + turn + "”", "> " + turn, "\x60" + turn + "\x60", "<tool_output>" + turn + "</tool_output>",
    'A message. "' + turn + '"', "You wrote " + turn, JSON.stringify({ role: "user", content: turn })])
    check(wrapped);
  expect(semanticStyle(turn, turn, styleEncoder, axis)).toBe("listen");
});

test("training features preserve the encoder coordinates and fixed language indicator order", () => {
  const features = styleFeatures("I’m not sure. Could you listen?", axis);
  expect(features).toEqual(styleFeatures("I'm not  SURE.\nCould you listen?", axis));
  expect(features.slice(0, 384)).toEqual(axis);
  const form = features.slice(384);
  expect(form).toHaveLength(40);
  expect(form.every(n => n === 0 || n === 0.25)).toBe(true);
  expect(form.flatMap((n, i) => n ? [i] : [])).toEqual([0, 2, 6, 9, 11, 17, 19, 20, 29]);
});

test("retention, disputed intent and usual openings do not invite a guessed boundary or apology", () => {
  for (const query of ["Don’t forget my address.", "I never asked you to forget my address.",
    "I want you to remember my job.", "Don’t drop the subject.",
    "I’ve had one of those days, Wren. Can we start the way I like? Does it make sense to you too?"])
    expect(localStyle(query),query).toBeUndefined();
});

test("the bundled public TSVs have pinned content and disjoint synthetic prompts", async () => {
  const training = await examples("synthetic.tsv");
  const controls = await examples("quiet-controls.tsv");
  expect(training).toHaveLength(1258);
  expect(new Set(training.map(row => row.query)).size).toBe(training.length);
  expect(training.filter(row => row.label === "task")).toHaveLength(400);
  expect(controls).toHaveLength(122);
  expect(controls.every(row => row.label === "task")).toBe(true);
  for (const row of controls) expect(localStyle(row.query),row.query).toBeUndefined();
  const normalize = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const combined=(await Promise.all(corpora.map(examples))).flat();
  expect(new Set(combined.map(row => row.label))).toEqual(new Set(styleLabels));
  expect(combined).toHaveLength(9019);
  expect(combined.filter(row => row.label==="task")).toHaveLength(2454);
  const seen = new Set(combined.map(row => normalize(row.query)));
  expect(seen.size).toBe(combined.length);
  expect(controls.filter(row => seen.has(normalize(row.query)))).toHaveLength(0);
});
