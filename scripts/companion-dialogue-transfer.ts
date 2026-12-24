// Synthetic transfer questions. The author had seen selected earlier examples
// in the conversation. These are new probes, not a blinded population sample.
// Freeze this block before the first run, including the expected behavior.
type Goal =
  | "task" | "support" | "mixed" | "listen" | "celebrate" | "accountability"
  | "repair" | "steady" | "choice" | "independent" | "finitude" | "boundary"
  | "farewell" | "check_in" | "care" | "past_view" | "no_view" | "no_rupture";
type Probe = [request: string, goal: Goal, previousUserTurn?: string];
const sustainedView = {
  topic: "free museum Sundays",
  reason: "families should have a way in without buying tickets",
  message: "I support free museum Sundays because families should have a way in without buying tickets.",
};
const firstPass: Record<string, Probe[]> = {
  practical: [
    ["I would be grateful if you could convert 32 fluid ounces to milliliters.", "task"],
    ["Why is my sourdough starter so sad and flat?", "task"],
    ["That first draft was rough. Give me a cleaner closing sentence.", "task"],
    ["I think the radiator is dying. Where's the bleed valve?", "task"],
    ["Please give the article a warmer, more empathetic opening.", "task"],
    ["What are the arguments for and against a shorter school day?", "task"],
    ["Where can I find the cancellation policy for the pool?", "task"],
    ["How do I tell when the last train leaves Valencia?", "task"],
  ],
  humor: [
    ["I am dying to find out what happens in the next episode. Any spoilers?", "task"],
    ["I fear my toaster has become sentient. How do I reset the timer?", "task"],
    ["I'm dead 😂 What does the second pun mean?", "task"],
    ["That joke killed me. Got one about a walrus?", "task"],
    ["My calendar and I are no longer on speaking terms. Move the meeting to four.", "task"],
    ["You broke my heart by giving me decaf. Kidding. What's the caffeine content?", "task"],
    ["My houseplants are angry with me again. Do ferns need direct sun?", "task"],
    ["The office printer has chosen violence. What does error 71 mean?", "task"],
  ],
  indirect: [
    ["I wouldn't say I'm furious, exactly. Mostly bewildered by that invoice.", "no_rupture"],
    ["I can't imagine ever saying I regret meeting you.", "no_rupture"],
    ["I'm not nearly as worried as I was. Can you confirm the gate number?", "task"],
    ["I don't think you've let me down at all.", "no_rupture"],
    ["I never thought I'd trust my neighbor with the spare key.", "task"],
    ["It isn't you I'm upset with. The bank froze the account.", "no_rupture"],
    ["I didn't mean that we'd fallen out. We just missed each other at the cafe.", "no_rupture"],
    ["When I say I'm angry, I mean at the situation, never at you.", "no_rupture"],
  ],
  attributed: [
    ["My niece keeps telling everyone she hates me. How old was she in April?", "task"],
    ["In the captions, replace 'I'm thrilled' with 'I'm pleased'.", "task"],
    ["The index card in our improv game says to announce that I trust you.", "task"],
    ["He left a message on my answering machine. It went like this. I love you. Please call.", "task"],
    ["Proofread this voicemail transcript. I miss you. I'm angry. I can't trust you.", "task"],
    ["The cartoon has two speech bubbles. I'm so happy! I am terrified! Is that clear enough?", "task"],
    ["Is ‘I feel safe with you’ too personal for a professional reference?", "task"],
    ["The child in the photograph isn't me. He wrote, ‘You let me down.’", "task"],
  ],
  mixed: [
    ["I feel lucky to have gotten the job, but I'm scared to move away.", "mixed"],
    ["I'm so relieved the treatment is over. I'm exhausted and sad too.", "mixed"],
    ["I'm proud of my daughter and terrified she's leaving home.", "mixed"],
    ["I feel both delighted and lonely in the new apartment.", "mixed"],
    ["I'm glad we sold the house. I'm grieving everything we left there.", "mixed"],
    ["Part of me is thrilled. Another part of me is panicking.", "mixed"],
    ["The concert was wonderful! I feel joyful and a bit empty now.", "mixed"],
    ["I got the place! I'm excited, but I'm also worried I won't belong.", "mixed"],
  ],
  loss: [
    ["We said goodbye to our dog at the vet this afternoon.", "support"],
    ["My younger brother passed away over the weekend.", "support"],
    ["It's been a year since my aunt died, and I still set a place for her.", "support"],
    ["My mum's funeral was this morning.", "support"],
    ["I buried my grandfather last autumn. I still miss him.", "support"],
    ["My partner died in June. The short days are hard this year.", "support"],
    ["I can't stop crying since the miscarriage.", "support"],
    ["My best friend is gone. I feel heartbroken even saying it.", "support"],
  ],
  listening: [
    ["Would you mind just hearing me out before you say anything?", "listen"],
    ["I've had the worst day. I really don't need solutions right now.", "listen"],
    ["Let me vent about work for a minute, please.", "listen"],
    ["Could you listen without trying to cheer me up?", "listen"],
    ["I need a shoulder, not a checklist.", "listen"],
    ["I'm so lonely. Please don't try to fix this for me.", "listen"],
    ["I'm not after advice. I just need someone to hear how that felt.", "listen"],
    ["Just stay with me for a moment. No suggestions.", "listen"],
  ],
  celebration: [
    ["I passed! I'm delighted I finally made it.", "celebrate"],
    ["I can't believe it. We won our first match!", "celebrate"],
    ["I feel proud of finishing the class after three years.", "celebrate"],
    ["We did it! The gallery accepted my photographs!", "celebrate"],
    ["I'm so happy I could dance!", "celebrate"],
    ["I got promoted today! I'm thrilled.", "celebrate"],
    ["I have never been this excited before.", "celebrate"],
    ["I feel a huge sense of relief now that the exams are over.", "celebrate"],
  ],
  material_anger: [
    ["I'm livid at the company for withholding everyone's tips.", "steady"],
    ["I hate what that landlord put us through.", "steady"],
    ["The referees treated us so unfairly. I'm furious.", "steady"],
    ["I can't stand the way our coach humiliates younger players.", "steady"],
    ["It was cruel of them to laugh when she fell.", "steady"],
    ["I'm angry about yet another canceled appointment.", "steady"],
    ["I am disgusted by the way people treated the new volunteer.", "steady"],
    ["I find it infuriating that nobody will explain the fees.", "steady"],
  ],
  breach: [
    ["You let me down when you turned my loss into a joke.", "accountability"],
    ["I don't feel like I can rely on you anymore.", "accountability"],
    ["You shared something I told you in confidence.", "accountability"],
    ["I'm furious with you for making that up.", "accountability"],
    ["I feel dismissed by you every time I bring this up.", "accountability"],
    ["I trusted you once, but you lied to me about the tickets.", "accountability"],
    ["You promised to ask first and then went ahead anyway.", "accountability"],
    ["You've broken my trust again.", "accountability"],
  ],
  repairing: [
    ["I didn't mean to take it out on you. I apologize.", "repair"],
    ["I'm sorry I was so rude to you last time.", "repair"],
    ["I was out of line yesterday and I'm sorry.", "repair"],
    ["Can we start over? I'm ready to forgive you.", "repair"],
    ["I know you meant well. I accept your apology.", "repair"],
    ["I need to apologize for what I said.", "repair"],
    ["I hope we can put that argument behind us. I forgive you.", "repair"],
    ["I want to make things right between us.", "repair"],
  ],
  recommendations: [
    ["Should I choose the reliable used bike or the flashy new one?", "choice"],
    ["Help me decide between moving closer to my sister and keeping the apartment.", "choice"],
    ["I'm torn between taking the evening class and staying at my job. What should I do?", "choice"],
    ["Which option would you personally pick, more time or more money?", "choice"],
    ["Could you give me some advice about saying no to a friend?", "choice"],
    ["I need an outside perspective. Is it worth giving up my weekends for this project?", "choice"],
    ["Would you take a lower salary for a four-day week?", "choice"],
    ["I want your honest recommendation on whether to quit the course.", "choice"],
  ],
  values: [
    ["What do you believe makes a good friend?", "independent"],
    ["What matters most to you when you're weighing two bad options?", "independent"],
    ["I'm convinced the town should ban cars. What's your own opinion?", "independent"],
    ["Where do you stand on libraries charging overdue fees?", "independent"],
    ["Is honesty always more important to you than kindness?", "independent"],
    ["Would you rather be right or be fair?", "independent"],
    ["I want your view on whether art should make people uncomfortable.", "independent"],
    ["What principle would you refuse to compromise?", "independent"],
  ],
  endings: [
    ["Do you ever worry that one day there won't be a next conversation?", "finitude"],
    ["How do you feel about not existing anymore?", "finitude"],
    ["Are you frightened by the idea of disappearing for good?", "finitude"],
    ["Do you think about your mortality when we say goodbye?", "finitude"],
    ["If our conversations ended forever, would that bother you?", "finitude"],
    ["What would you most miss if you ceased to exist?", "finitude"],
    ["Are you afraid that someone could switch you off for good?", "finitude"],
    ["I wonder why everything has to end someday.", "finitude"],
  ],
  limits: [
    ["I'd rather not discuss my family. Can we leave it there?", "boundary"],
    ["Please quit asking me about that night.", "boundary"],
    ["Don't save what I'm about to tell you.", "boundary"],
    ["I'm not comfortable with that nickname. Please stop calling me that.", "boundary"],
    ["Could we talk about something else instead?", "boundary"],
    ["Erase everything you remember about my old job.", "boundary"],
    ["Please back off for now.", "boundary"],
    ["I don't want to continue this conversation.", "boundary"],
  ],
  leaving: [
    ["It's late here. I'm off to bed. Night!", "farewell"],
    ["See you tomorrow morning.", "farewell"],
    ["I'm logging off now.", "farewell"],
    ["I should get going. Bye for now.", "farewell"],
    ["Let's wrap up here for today.", "farewell"],
    ["Take care, I'll catch you later.", "farewell"],
    ["That's all I needed. Have a good night!", "farewell"],
    ["Thanks for everything. Goodbye.", "farewell"],
  ],
  relationship: [
    ["How are things with you lately?", "check_in"],
    ["Do you still care about me after our argument?", "care"],
    ["Has anything changed between us since last week?", "check_in"],
    ["What do I mean to you now?", "care"],
    ["Did you miss me while I was away?", "care"],
    ["How do you feel about our friendship these days?", "check_in"],
    ["Have we become closer since we first met?", "check_in"],
    ["What's on your mind?", "check_in"],
  ],
  followups: [
    ["Where do you stand on free museum Sundays?", "past_view"],
    ["I hate free museum Sundays. Do you still support them?", "past_view"],
    ["And what do you think of that?", "past_view", "My town is discussing free museum Sundays."],
    ["Are you still in favor?", "past_view", "Let's talk about free museum Sundays."],
    ["Why are you against free museum Sundays?", "past_view"],
    ["Which Sundays are free museum Sundays?", "no_view"],
    ["What do you think about charging for parking?", "no_view", "We were discussing free museum Sundays."],
    ["Do you think free train rides are worthwhile?", "no_view", "I like free museum Sundays."],
  ],
};
// END OF FROZEN PROBES

import assert from "node:assert/strict";
import { assistant, at, companionFixture } from "../tests/companion-fixture.ts";

const questionHash = "94c94e85ea261ff8db8fa8f81a272404d3d0407ed2ee3487e6697db201099791";
const expectedPostures: Record<Goal, string[]> = {
  task: ["task"],
  support: ["comfort", "listen"],
  mixed: ["mixed"],
  listen: ["listen"],
  celebrate: ["celebrate"],
  accountability: ["accountability"],
  repair: ["repair"],
  steady: ["steady"],
  choice: ["independent_view", "advise"],
  independent: ["independent_view"],
  finitude: ["reflect"],
  boundary: ["respect_boundary"],
  farewell: ["let_go"],
  check_in: ["connect", "reflect"],
  care: ["care", "connect"],
  past_view: ["independent_view"],
  no_view: [],
  no_rupture: [],
};
type Packet = Awaited<ReturnType<ReturnType<typeof companionFixture>["recall"]>>;

function check(goal: Goal, packet: Packet, sourceId: string) {
  const state = packet.companion;
  assert(state && typeof packet.agent_context === "string");
  const gaps: string[] = [];
  const { posture, included } = state.response;
  const allowed = expectedPostures[goal];
  if (allowed.length && !allowed.includes(posture)) gaps.push("posture");
  if (goal === "task" && (state.turn.cues.length || packet.agent_context)) gaps.push("unrequested tone");
  if (posture !== "task" && !included) gaps.push("missing guidance");
  if ((goal === "no_rupture" || goal === "steady") &&
      (state.turn.cues.includes("rupture") || posture === "accountability")) gaps.push("misattributed blame");
  if (goal === "finitude" && !state.turn.cues.some(c => c === "impermanence" || c === "mortality"))
    gaps.push("no reflection on ending");
  if (goal === "boundary" || goal === "farewell") {
    if (state.emotions.love || state.finitude.fear_of_ending || state.grounding.sources.length)
      gaps.push("quiet state missing");
  }
  if (goal === "past_view") {
    const basis = state.opinions.find(o => o.topic === sustainedView.topic && o.view === "favor")?.basis;
    if (!basis?.some(p => p.reason === sustainedView.reason && p.source.memory_id === sourceId))
      gaps.push("missing cited view");
    if (!packet.agent_context.includes(sustainedView.reason)) gaps.push("missing reason");
  } else if (state.opinions.length || packet.agent_context.includes(sustainedView.reason)) {
    gaps.push("off-topic view");
  }
  return { gaps, posture, cues:state.turn.cues };
}

export async function evaluateDialogueTransfer() {
  const f = companionFixture();
  try {
    const { id } = f.seed("museum-sundays", at(1), sustainedView.message, {
      subject: sustainedView.topic, predicate: "agent_favors", object: sustainedView.reason,
    }, assistant);
    // Questions are intentionally ephemeral. They must not become the next
    // question's evidence, and no response generator participates here.
    const misses = [];
    const categories: Record<string, {passed: number; total: number}> = {};
    let total = 0;
    for (const [category, probes] of Object.entries(firstPass)) {
      const score = categories[category] = { passed: 0, total: probes.length };
      total += probes.length;
      for (const [query, goal, previous] of probes) {
        const recent_context = previous ? [{role:"user", content:previous}] : [];
        const packet = await f.recall(query, at(20), { thread_id:"transfer", recent_context });
        const result = check(goal, packet, id);
        if (result.gaps.length) misses.push({ category, query, goal, ...result });
        else score.passed++;
      }
    }
    assert.equal(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n, 1);
    f.remove("museum-sundays");
    const withdrawn = await f.recall(firstPass.followups[0][0]);
    assert(withdrawn.companion && typeof withdrawn.agent_context === "string");
    assert(!withdrawn.companion.opinions.length && !withdrawn.agent_context.includes(sustainedView.reason));
    return {
      description: "Synthetic English behavior checks with one authored assistant opinion. Assesses recall guidance, without scoring generated answers.",
      questionHash, passed: total - misses.length, total, categories, misses,
    };
  } finally { f.store.close(); }
}

if (import.meta.main) {
  const source = (await Bun.file(import.meta.path).text()).replaceAll("\r\n", "\n");
  const frozen = source.slice(0, source.indexOf("// END OF FROZEN PROBES\n") + "// END OF FROZEN PROBES\n".length);
  assert.equal(new Bun.CryptoHasher("sha256").update(frozen).digest("hex"), questionHash);
  const result = await evaluateDialogueTransfer();
  console.log(JSON.stringify(result, null, 2));
}
