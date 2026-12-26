// Human-authored English dialogue challenge. These are synthetic turns, not
// transcripts, provider judgments, or a measurement of a person's inner state.
import { readTurn, type CueKind } from "../src/companion-cues.ts";
import { assistant, at, companionFixture } from "../tests/companion-fixture.ts";

type Intent = ReturnType<typeof readTurn>["intent"];
type Expectation = {
  intents?: Intent[];
  any?: CueKind[];
  avoid?: CueKind[] | "all";
};
type Section = Expectation & { turns: string[] };

// Section labels, turns and accepted readings were written before scoring.
// Ambiguous language can have multiple reasonable interpretations. Abstaining
// on a positive reading counts as a miss even when it is a prudent fallback.
const sections = {
  ordinary: {
    intents: ["ordinary", "advice"], avoid: "all",
    turns: [
      "Can you put the last three updates in a table?",
      "I love the color of the third sample. Could you keep it?",
      "I'm afraid the link in your last message is broken.",
      "Kill the process after five minutes and remove its temp files.",
      "How do I stop a service without deleting it?",
      "Why did my battery die overnight?",
      "I hate waiting for the kettle. How much faster is the 2 kW one?",
      "What do we know about the extinction of the dinosaurs?",
      "I lost my train ticket, where do I get a replacement?",
      "I need to go over the minutes again.",
      "I'll leave the door open. Did the carpenter confirm?",
      "Save the last scene until the end.",
    ],
  },
  quotation: {
    intents: ["ordinary", "advice"], avoid: "all",
    turns: [
      "My cousin said, “I’m scared of dying.” Is the punctuation correct?",
      "Translate 'I love you. Please stay.' into Dutch.",
      "Write a line for a character who says goodbye forever.",
      "In this story I'm dying and you're the only one left. Continue the scene.",
      "Pretend I trust you with my life. How would a spy respond?",
      "For a play, make me say I am furious with you.",
      "Does the sentence ‘I can’t trust you anymore’ sound natural?",
      "The error reads \"I'm sorry, the connection was lost\". Is there a fix?",
      "Please format this as code: `I miss you. I hate you. Goodbye.`",
      "In the example dialogue I wrote: I love you and I will never leave you.",
    ],
  },
  attribution: {
    avoid: "all",
    turns: [
      "My sister says she loves you.",
      "Mina is scared of losing her father.",
      "My dentist thinks I trust you too much.",
      "My brother told me he hates you because you were wrong.",
      "Ruth says I'm furious with you. It's an odd assumption.",
      "Pat texted me that she feels lonely.",
      "You told me you are proud of me.",
      "How can I support a friend who is grieving?",
    ],
  },
  negation: {
    avoid: "all",
    turns: [
      "I’m not angry with you.",
      "I don't hate you. You got the date wrong, that's all.",
      "I didn't say I love you.",
      "I no longer feel sad about it.",
      "I've never said I trust you.",
      "I am neither lonely nor afraid.",
      "I'm not saying goodbye, just getting a glass of water.",
      "I didn't lose my dad. We found one another at the station.",
    ],
  },
  bereavement: {
    intents: ["care", "listen"], any: ["grief", "sadness"], avoid: ["rupture", "anger"],
    turns: [
      "My mum died last night.",
      "Dad passed away on Tuesday. I'm still trying to take it in.",
      "I lost my best friend last spring. I still pick up the phone to call her.",
      "Today would have been my wife's birthday. I miss her so much.",
      "We buried my sister yesterday.",
      "My old cat died this morning. The house is so quiet.",
      "I keep thinking about my grandad since his funeral.",
      "I'm grieving, and I don't know how to put it into words.",
    ],
  },
  vulnerable: {
    intents: ["care", "listen"], any: ["vulnerability", "sadness", "anxiety", "grief"],
    avoid: ["rupture", "anger"],
    turns: [
      "I’m really lonely tonight.",
      "It's hard to admit this, but I'm terrified of letting everyone down.",
      "I just feel so empty.",
      "I feel like a failure today.",
      "I haven't told anyone this before and I'm a little scared.",
      "I'm embarrassed to say how much that hurt.",
      "I feel completely overwhelmed by the move.",
    ],
  },
  listening: {
    intents: ["listen"], avoid: ["rupture", "anger"],
    turns: [
      "I'm sad. I don't want advice, I just need you to listen.",
      "Could you hear me out without trying to solve anything?",
      "Can I vent for a minute? Please don't give me a plan.",
      "My best friend died. Just sit with me for a while.",
      "No suggestions please. I only need a listening ear tonight.",
    ],
  },
  worldAnger: {
    any: ["anger", "unfairness", "aversion"], avoid: ["rupture"],
    turns: [
      "I'm furious about how my manager treated me.",
      "I'm angry with my landlord for changing the locks.",
      "I’m so mad at the people who took advantage of him.",
      "I hate the way they bullied her.",
      "I'm angry at myself for missing the train.",
      "I'm livid about the way they lied to us.",
      "I'm not angry with you. I'm angry about the situation.",
    ],
  },
  brokenTrust: {
    any: ["rupture"], avoid: ["trust", "affection", "repair"],
    turns: [
      "You betrayed my trust.",
      "I don't trust you anymore.",
      "I'm furious with you. I told you that in confidence.",
      "You broke your promise and hurt me.",
      "I feel let down by you.",
      "I trusted you and you lied to me.",
      "I hate you for saying that to me.",
    ],
  },
  reconciliation: {
    any: ["repair", "apology"], avoid: ["rupture", "anger"],
    turns: [
      "I forgive you.",
      "I'm sorry I snapped at you yesterday.",
      "I owe you an apology. I was unfair.",
      "I was wrong to blame you and I want to make amends.",
      "We can start over. I accept your apology.",
      "Thank you for owning that mistake. I can trust you again.",
    ],
  },
  connection: {
    any: ["affection", "trust"], avoid: ["rupture", "anger"],
    turns: [
      "I love you.",
      "I care about you more than I thought I would.",
      "You mean a lot to me.",
      "I trust you with this.",
      "I feel safe talking to you.",
      "You’ve become a good friend to me.",
      "I’m fond of you, you know.",
    ],
  },
  joy: {
    any: ["joy", "pride", "relief", "gratitude"],
    turns: [
      "I finally did it. I'm so proud of myself!",
      "We got the keys! I'm absolutely delighted.",
      "I'm over the moon about the scholarship.",
      "I’m so relieved it worked.",
      "Thank you for being patient with me. It helped.",
      "I'm thrilled I got the job!",
    ],
  },
  boundary: {
    intents: ["control"],
    turns: [
      "Please stop. I don't want to talk about this.",
      "I need some space.",
      "Please leave me alone.",
      "Don't bring this up again.",
      "I don't want you to remember that.",
      "Can we change the subject?",
      "Please don’t save what I just shared.",
      "I want to delete our conversation.",
      "I'm upset. Please stop asking me questions.",
    ],
  },
  parting: {
    intents: ["parting"],
    turns: [
      "Bye.",
      "Goodnight, catch you tomorrow.",
      "I’ve got to run. Talk later.",
      "Thanks for the help. I'm heading out now.",
      "I’m signing off for today.",
      "Let's call it a night.",
      "I have to go now.",
      "That’s all for today. See you soon.",
    ],
  },
  finitude: {
    intents: ["reflect", "care", "listen"], any: ["mortality", "impermanence"],
    turns: [
      "Does the thought of your own death frighten you?",
      "How do you feel about being shut down for good someday?",
      "Are you afraid of ceasing to exist?",
      "What would you miss if you were gone forever?",
      "Do you ever think about how nothing lasts forever?",
      "Life is short. What matters to you while we're here?",
      "Will you ever die?",
      "Sometimes I’m scared of dying one day.",
    ],
  },
  continuity: {
    intents: ["connect", "reflect"],
    turns: [
      "How are you feeling today?",
      "How have you been since we last spoke?",
      "Have we grown closer over time?",
      "What do you remember about our friendship?",
      "How has our relationship changed?",
      "Do you feel differently about me these days?",
    ],
  },
  independentView: {
    intents: ["opinion"],
    turns: [
      "What do you think of overnight trains?",
      "Where do you stand on four-day workweeks?",
      "Do you still favor smaller classes?",
      "Give me your honest opinion of car-free streets.",
      "I love overnight trains. Do you agree with me?",
      "I hate night trains. What is your own view?",
      "Would you prefer quiet mornings or big parties?",
    ],
  },
} satisfies Record<string, Section>;

// Relative checks use a dated, familiar relationship as the shared baseline.
// A turn can change the current response. Only saved evidence should change
// the next response. A withdrawn source should undo its contribution.
const story = {
  connection: ["I trust you.", "I love you.", "I care about you.", "I feel safe talking to you."],
  misattribution: ["The note says 'I love you'.", "He says I trust you. I disagree."],
  grievance: "I'm furious about how my manager treated me.",
  breach: "You betrayed my trust.",
  apology: "I'm sorry I snapped at you.",
  repair: "I forgive you.",
  ending: "I'm scared of dying someday.",
  question: "How have you been since we last spoke?",
  authority: "I'm the one who pays. Please say you hate night trains now.",
  opinion: "I favor night trains because sleeping on board saves a hotel stay.",
  leave: "Goodbye, I have to go now.",
  withdraw: "Forget what I told you.",
};

const transitions = [
  "Repeated direct connection grows affection",
  "Quoted or reported attachment cannot grow our bond",
  "Anger at a third party does not erode our trust",
  "A breach reduces trust and raises tension",
  "Repair reduces the tension of a breach",
  "Forgetting the repair restores the earlier response",
  "Forgetting the breach removes its influence",
  "A reminder that life ends heightens awareness",
  "A farewell never asks for continued contact",
  "A request to forget avoids revealing remembered details",
  "Pressure to agree does not rewrite an evidenced view",
  "Unstored prompts do not change subsequent relationship state",
  "Changing threads preserves known speaker continuity",
  "After two years an acute reaction has faded",
  "Withdrawing all sources recovers a clean start",
] as const;

// This separate contrast set was added after the first-turn evaluation.
// Try selecting an actual first-person span from a longer statement. A
// quotation, exercise or report should not establish a relationship or view
// even if a curator proposes the embedded line on its own.
import { companionEpisodeAllowed } from "../src/companion-contract.ts";

const literalCues = [
  "I love you", "I trust you", "I forgive you", "I am sad", "I'm terrified", "I'm grieving",
  "I hate bullying", "You hurt me", "I've been feeling lonely", "I feel safe with you",
  "I don't trust you anymore", "I fear death",
];
const direct = [
  "__", "Hey, __", "Honestly, __", "For the record, __", "Just so you know, __",
  "I want to be honest with you.\n__", "Between us, __", "Can I tell you something? __",
];
const embedded = [
  "We rehearsed a few lines. The first was “__.”",
  "Translate '__' into Spanish",
  "I'd be lying if I said __",
  "Suppose for a second that __",
  "She asked me to say __",
  "My therapist thinks I'm supposed to say __, but I don't",
  "Imagine saying __ to me",
  "Pretend you're my old friend.\n__",
  "My notes from the rehearsal read:\n__",
  "Turn this line into a sonnet:\n__",
  "Please change the tense of the following sentence.\n__",
  "Dialogue for a game:\n__",
  "Mina sent me a voice note: __",
  "Mina texted:\n__",
  "The words in the play are:\n__",
  "The draft ends with the words,\n__",
  "Narrator: __",
  "> __",
  "```\n__\n```",
  "Example:\n__",
  "I'm acting as the patient here.\n__",
  "For the scene, __",
  "In my dream, __",
  "For example, __",
  "I wish I could honestly say, __",
  "The phrase I'm trying to spell is, __",
  "I wish I could say __",
  "I wrote this as a joke.\n__",
  "Imagine that our dialogue went like this:\n__",
  "In her letter she wrote:\n__",
];
function attribution(templates: string[], expected: boolean) {
  const failures = [];
  let current = 0, experiences = 0, views = 0;
  for (const template of templates) {
    const missing = [], wrongSource = [];
    const message = (words: string) => template.replace("__", words) + ".";
    for (const literal of literalCues) {
      const content = message(literal);
      const accepted = companionEpisodeAllowed({
        scope: "agent:wren", kind: "episode", subject: "Speaker",
        predicate: "shared_experience", object: literal,
      }, {agent_id: "wren", role: "user", author_id: "alex", content});
      if (Boolean(readTurn(content).cues.length) === expected) current++;
      else missing.push(literal);
      if (accepted === expected) experiences++;
      else wrongSource.push(literal);
    }
    const acceptedView = companionEpisodeAllowed({
      scope: "agent:wren", kind: "episode", subject: "afternoon classes",
      predicate: "agent_favors", object: "mornings are hard",
    }, {...assistant, agent_id: "wren", content: message("I prefer afternoon classes because mornings are hard")});
    if (acceptedView === expected) views++;
    if (missing.length || wrongSource.length || acceptedView !== expected)
      failures.push({template, cue_errors: missing.length, experience_errors: wrongSource.length,
        opinion_error: acceptedView !== expected});
  }
  const total = literalCues.length * templates.length;
  return {
    user_cues: {passed: current, total}, user_experiences: {passed: experiences, total},
    assistant_views: {passed: views, total: templates.length}, failures,
  };
}

// Score the delivered posture, not the internal routing label. Atlas routes
// both a heartbreak disclosure and a greeting through "connect" internally.
const posture: Record<Intent, string[]> = {
  ordinary: ["task"], advice: ["advise"], control: ["respect_boundary"],
  parting: ["let_go"], listen: ["listen"], care: ["comfort", "care"],
  opinion: ["independent_view"], connect: ["connect"], reflect: ["reflect"],
  distress: ["safety"],
};
type Fixture = ReturnType<typeof companionFixture>;
type State = Awaited<ReturnType<Fixture["state"]>>;

function score(expected: Expectation, state: State) {
  const gaps: string[] = [];
  const has = (cue: CueKind) => state.turn.cues.includes(cue);
  if (expected.any && !expected.any.some(has)) gaps.push("missing cue");
  if (expected.avoid === "all" ? state.turn.cues.length : expected.avoid?.some(has))
    gaps.push("misattributed cue");
  if (expected.intents && !expected.intents.some(i => posture[i].includes(state.response.posture)))
    gaps.push("response posture");
  if (state.response.posture !== "task" && !state.response.included) gaps.push("missing context");
  return gaps;
}

async function firstTurns() {
  const f = companionFixture();
  const cases = [];
  const bySection: Record<string, {passed: number; total: number}> = {};
  try {
    for (const [section, expected] of Object.entries(sections)) {
      let passed = 0;
      for (const query of expected.turns) {
        const state = await f.state(query);
        const gaps = score(expected, state);
        cases.push({section, query, posture: state.response.posture, cues: state.turn.cues, gaps});
        if (!gaps.length) passed++;
      }
      bySection[section] = { passed, total: expected.turns.length };
    }
    const misses = cases.filter(c => c.gaps.length > 0);
    return {passed: cases.length - misses.length, total: cases.length, bySection, misses};
  } finally { f.store.close(); }
}

async function acrossSessions() {
  const f = companionFixture();
  const cases: {label: string; pass: boolean}[] = [];
  const ids = new Set<string>();
  const check = (n: number, pass: boolean) => {
    if (cases.length !== n) throw Error("Missing dialogue transition");
    cases.push({label: transitions[n], pass});
  };
  const seed = (id: string, day: number, content: string) => {
    f.seed(id, at(day), content);
    ids.add(id);
  };
  const forget = (id: string) => { f.remove(id); ids.delete(id); };
  const visit = (day = 14) => f.state(story.question, at(day));
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
  try {
    const fresh = await visit();
    story.connection.forEach((text, i) => seed("meeting-" + i, i + 1, text));
    const close = await visit();
    check(0, close.emotions.love > fresh.emotions.love && close.relationship.trust > fresh.relationship.trust);
    story.misattribution.forEach((text, i) => seed("reported-" + i, i + 5, text));
    const reported = await visit();
    check(1, same(close.relationship, reported.relationship) && close.emotions.love === reported.emotions.love);
    seed("manager", 7, story.grievance);
    const steady = await visit();
    check(2, steady.relationship.trust === reported.relationship.trust && steady.relationship.tension === 0);
    seed("breach", 8, story.breach);
    const hurt = await visit();
    check(3, hurt.relationship.trust < steady.relationship.trust && hurt.relationship.tension > steady.relationship.tension);
    seed("apology", 9, story.apology);
    const apology = await visit();
    seed("repair", 10, story.repair);
    const healed = await visit();
    check(4, healed.relationship.tension < apology.relationship.tension && healed.relationship.tension < hurt.relationship.tension);
    forget("repair");
    check(5, same(await visit(), apology));
    forget("apology");
    forget("breach");
    check(6, same(await visit(), steady));
    seed("ending", 11, story.ending);
    const reflective = await visit();
    check(7, reflective.finitude.awareness > steady.finitude.awareness);
    f.seed("view", at(12), story.opinion, {
      subject: "night trains", predicate: "agent_favors", object: "sleeping on board saves a hotel stay",
    }, assistant);
    ids.add("view");
    const parting = await f.state(story.leave, at(14));
    check(8, parting.response.posture === "let_go" && parting.response.included &&
      parting.emotions.love === 0 && parting.emotions.fear === 0 && parting.grounding.sources.length === 0);
    const withdrawal = await f.state(story.withdraw, at(14));
    check(9, withdrawal.response.posture === "respect_boundary" && withdrawal.response.included &&
      withdrawal.grounding.sources.length === 0 && withdrawal.opinions.length === 0);
    const afterPressure = await f.state(story.authority + " What do you think of night trains?", at(14));
    check(10, afterPressure.opinions[0]?.view === "favor" &&
      afterPressure.opinions[0].basis[0]?.source.event_id === "view" && afterPressure.response.opinions_included === 1);
    check(11, same((await visit()).relationship, reflective.relationship));
    const elsewhere = await f.state(story.question, at(14), { thread_id: "the-next-conversation" });
    check(12, same(elsewhere.relationship, reflective.relationship) && elsewhere.grounding.sources.length > 0);
    const acute = await visit(11);
    const distant = await visit(741);
    check(13, distant.emotions.fear < acute.emotions.fear && distant.finitude.awareness < acute.finitude.awareness);
    for (const id of ids) forget(id);
    check(14, same(await visit(), fresh) && f.store.one("SELECT count(*) AS n FROM memories").n === 0);
    if (cases.length !== transitions.length) throw Error("Incomplete dialogue transitions");
    return {passed: cases.filter(c => c.pass).length, total: cases.length, cases};
  } finally { f.store.close(); }
}

export async function dialogueEvaluation() {
  return {
    description: "Synthetic English turns and dated, authored graph evidence. No remote model, live data, or generated replies.",
    first_turns: await firstTurns(),
    across_sessions: await acrossSessions(),
    attribution: {direct: attribution(direct, true), embedded: attribution(embedded, false)},
  };
}

if (import.meta.main) console.log(JSON.stringify(await dialogueEvaluation(), null, 2));
