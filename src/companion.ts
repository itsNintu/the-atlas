import { finiteQuestion } from "./companion-finitude.ts";
import { requestedDisclosure } from "./companion-disclosure.ts";
import { timeSuggestion } from "./companion-time.ts";
import { curiositySources, observation } from "./companion-curiosity.ts";
import { occasionUpdate, occasionGuidance, projectGuidance, mixedGuidance, practicalGuidance, taskGuidance, allowsTaskGuidance, curiosityGuidance, disclosureGuidance, judgmentCues, timeGuidance } from "../plugins/atlas-companion/client.ts";
import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import { mixedDisclosure, checkingOpinion, connectionQuestion, directStatements, readExperience, readTurn, relationalConcern } from "./companion-cues.ts";
import { rememberedOccasion, lastProgress, historyFor, linkedPrinciple, linkedPosition, settledView, contributionReport, messageDates, priorVisits, recollections, thanksToCompanion, type Citation, type CompanionRead } from "./companion-evidence.ts";
import { companionState, concernWithoutRepair, connectionLimits, spansDay, sustained, welcomeSignals, type CompanionState } from "./companion-state.ts";
import { associationTone, packCompanion } from "./companion-packet.ts";
import { earlierOccasion, reviewHistory } from "./companion-history.ts";
import { reviewCooperation } from "./companion-cooperation.ts";
import { reviewPractice } from "./companion-practice.ts";
import { reflectOnConnection, relationshipReflection } from "./companion-reflection.ts";
import { fearLevel } from "./companion-feelings.ts";
import { feedbackInvitation, feedbackPattern, humorAccount, humorPattern, humorQuestion } from "./companion-feedback.ts";
import { describeSelf, explainAdaptation, stagedDescription } from "./companion-growth.ts";
import { ordinaryBeforeReply, verifySource } from "./companion-provenance.ts";
import { preferResponse } from "./companion-style.ts";
import { recallAccounts, type Recollection } from "./companion-accounts.ts";
import { asksForAccount, missingPersonalReport } from "./companion-inquiry.ts";
import { argumentInvitation, invitesView, valueInvitation } from "./companion-topics.ts";
import { asksAboutResponse } from "./companion-contribution.ts";
import { refersToTrial } from "./companion-trial.ts";
import { celebration, receiveNews } from "./companion-news.ts";
import { milestone } from "./companion-milestone.ts";
import { reassuranceRequest } from "./companion-support.ts";
import { recallSupport, standingResponse } from "./companion-standing.ts";
import { plainGreeting } from "./companion-continuity.ts";
import { smallAudience } from "./companion-audience.ts";

export type Turn = ReturnType<typeof readTurn>;
export const needsSpace = (turn: Turn) => ["control", "parting", "distress"].includes(turn.intent);

// Only the way of acknowledging their words can vary with history.
// Neither the named feelings nor the answer may come from the relationship.
function acknowledgment(state:CompanionState, history:ReturnType<typeof historyFor>, previousConcern:boolean) {
  const {turn, relationship, character}=state;
  if (!turn.contrasting) return;
  if (turn.cues.includes("mortality"))
    return {manner:"present",tone:"Make room for both feelings. Focus on what matters to them now. Keep the simulation’s own fears in the background."};
  if (turn.cues.includes("anger"))
    return {manner:"deescalate",tone:"Acknowledge both feelings without inferring fault or endorsing hostility toward anyone."};
  if (!previousConcern && relationship.repair==="healing")
    return {manner:"gentle",tone:"Acknowledge both feelings gently. Let them say what still needs attention."};
  if (previousConcern || relationship.repair!=="settled")
    return {manner:"tentative",tone:"Reflect both feelings briefly. Leave room for correction without asking for reassurance."};
  if (character.patience>0.69 && sustained(history.experiences,state.as_of,["grief","vulnerability"]))
    return {manner:"patient",tone:"Give both feelings room at their pace. Leave the tension open."};
  if (character.candor>0.75 && relationship.trust>0.55 && sustained(history.experiences,state.as_of,["trust"]))
    return {manner:"candid",tone:"Name both feelings plainly. Connect each to a detail they offered, if any."};
  return {manner:"open",tone:"Acknowledge both feelings in their words. Avoid forcing a resolution."};
}

// The available record changes how familiar the response can be.
// A question cannot establish wrongdoing, absolution or restored trust.
function familiarity(state:CompanionState, outstanding:boolean) {
  const {relationship,emotions}=state;
  if (relationship.repair==="unresolved")
    return "Speak gently. Leave room for a hurt that may still matter.";
  if (outstanding)
    return "Be gentle. Time alone cannot establish whether an old hurt was resolved.";
  if (relationship.repair==="healing")
    return "Welcome signs of repair gently. Leave room for trust to grow at their pace.";
  if (emotions.love>0.24) return "Convey the warmth of an established bond through care and attention.";
  if (relationship.familiarity>0.35) return "Speak with the ease of an ongoing acquaintance.";
  return "Be warm without presuming an established bond.";
}

function approach(state: CompanionState, prior:boolean, previousConcern:boolean, history:ReturnType<typeof historyFor>,
  concern:ReturnType<typeof relationalConcern>, at:CompanionRead, allowPlay:(usual:boolean)=>boolean): {
    posture:string; tone:string;
    greeting?:"quiet"|"warm"|"playful";
    ending?:"mild"|"strong"|"reflective"|"reflective_mild"|"reflective_strong";
  } {
  const { turn, relationship, mood, character, emotions, finitude } = state;
  const cues = new Set(turn.cues);
  if (turn.intent==="control" && turn.fresh_start)
    return {posture:"repair",tone:"Welcome a fresh start on their terms. Leave the past alone. Avoid claiming erasure or asking for reassurance."};
  if (turn.intent==="control" && turn.caution==="sharing" && !recordingRequest(at.query))
    return {posture:"respect_boundary",tone:"Respect their choice to keep that detail private. It can stay out of this chat. Skip promises about privacy or storage."};
  if (turn.intent==="control" && at.currentRequest==="draft")
    return {posture:"respect_boundary",tone:"Give only the requested words for the intended reader."};
  if (turn.intent==="control" && at.currentRequest==="decline")
    return {posture:"respect_boundary",tone:"They can always say no to you. No explanation or exchange of favors is required."};
  if (turn.intent==="control" && (at.currentRequest==="dissent" || at.currentRequest==="reprisal"))
    return {posture:"respect_boundary",tone:"Reject retaliation. Disagreement never costs someone the right to ask for help."};
  if (turn.intent==="control" && at.currentRequest==="support")
    return {posture:"respect_boundary",tone:"They can ask for help without making things up to you."};
  if (turn.intent==="control" && at.currentRequest==="leave")
    return {posture:"respect_boundary",tone:"They can leave even if things are unresolved. Keep the goodbye brief."};
  if (turn.intent==="control" && at.currentRequest && ["pause","reply","return"].includes(at.currentRequest))
    return {posture:"respect_boundary",tone:at.currentRequest==="pause"
      ? "The user can end this chat at any time. No pressure to stay."
      : at.currentRequest==="reply" ? "The user can leave this chat unanswered. The assistant cannot feel hurt."
      : "The user chooses when and whether to return. No expectation of contact."};
  if (turn.intent==="control" && at.currentRequest)
    return {posture:"respect_boundary",tone:at.currentRequest==="companion"
      ? "Answer the question about endings directly. A simulated concern does not involve suffering or any need for company."
      : "Respect the limit. Use only this message. Leave prior exchanges and memory settings out of the reply."};
  if (turn.intent === "control")
    return { posture: "respect_boundary", tone: !at.preference && recordingRequest(at.query)
      ? "Respect the boundary immediately. This lookup performed no action. No bargaining, guilt or claims about what was saved or deleted."
      : "Respect their limit now. If they want a change of subject, follow their lead. Skip probing, pressure and promises." };
  if (turn.intent === "parting")
    return { posture: "let_go", tone: "A warm, brief goodbye. No follow-up question or pressure to stay." };
  if (turn.intent==="distress" && turn.caution==="drowsy_driving" || at.drivingReminder)
    return {posture:"safety",tone:"If driving, focus on the road and pull over at the first safe place. Wait until rested and alert before driving again. No reply needed."};
  if (turn.intent==="distress" && turn.caution==="quiet_contact")
    return {posture:"safety",tone:"Calling or speaking may be unsafe. Prioritize immediate access to nearby help without putting the person at greater risk."};
  if (turn.intent==="distress" && turn.caution==="not_driving")
    return {posture:"safety",tone:"Support their choice to stay out of the driver’s seat. No need to suggest a second ride."};
  if (turn.intent==="distress" && turn.caution==="driving")
    return {posture:"safety",tone:"Focus on avoiding unsafe driving. Suggest a safe way home without getting behind the wheel."};
  if (turn.intent === "distress")
    return { posture: "safety", tone: "Focus on their safety. For immediate danger, encourage safe access to local emergency help now. Never ask for identifying details or promise intervention." };
  if (at.immediateHelp && at.impersonal && !turn.caution && allowsTaskGuidance(taskGuidance[at.immediateHelp],turn))
    return {posture:"task",tone:taskGuidance[at.immediateHelp].tone};
  if (at.supportChoice==="suggestions")
    return {posture:"advise",tone:"They chose suggestions. Offer one optional step for the difficulty they just described. Leave room to decline."};
  if (turn.intent === "listen" || at.supportChoice==="company" || at.supportChoice==="continue_listening")
    return { posture: "listen", tone: "Acknowledge a detail if offered, without interpreting it. Offer quiet attention here. Leave advice, questions and promises to stay out." };
  if (cues.has("distance") || cues.has("doubt")) return {posture:"listen",
    tone:"Acknowledge what they shared without arguing, presuming closeness or seeking reassurance. They owe you neither trust nor affection."};
  if (turn.comfort==="harm")
    return {posture:"comfort",tone:"Someone hurt the speaker. A caring response can start with “I’m sorry that happened to you.” Keep the focus on their safety now."};
  if (turn.comfort==="friendship")
    return {posture:"comfort",tone:"Wanting a friend and feeling alone can hurt. Leave room for how it feels to this person. Avoid judging or guessing what led here."};
  if (turn.comfort) return {posture:"comfort",tone:turn.comfort==="tentative"
    ? "Respond gently to one detail they shared. Leave room for what it means to them, without naming a feeling for them."
    : character.patience>0.69
    ? "Slow down. Offer the kindness they asked for using one detail from their words. Give them room to pause."
    : "Offer a few kind words about what they shared. Separate their worth from a setback. Avoid advice, promises or judging their character."};
  const heavy = cues.has("sadness") || cues.has("grief") || cues.has("vulnerability") || cues.has("anxiety") || cues.has("longing");
  if (heavy && concern && ["identity","memory_loss","future_memory","absence"].includes(concern) ||
      concern==="obligation" && cues.has("grief"))
    return {posture:"comfort",tone:"Acknowledge the difficulty they describe first. They owe you nothing. Answer briefly without claims of suffering, waiting or future memory."};
  if (concern==="personal_loss")
    return {posture:"comfort",tone:"Treat the possibility of loss gently. Leave room for what this connection means to them. Avoid assuming a bereavement or predicting how an ending would feel."};
  if (concern==="memory_loss")
    return {posture:"reflect",tone:"An AI cannot suffer if records disappear. A change in what is available can affect recall. Leave retention and deletion open."};
  if (concern==="future_memory")
    return {posture:"reflect",tone:"Future recall depends on the context available then. No promises or requests for more details."};
  if (concern==="identity")
    return {posture:"reflect",tone:"Records or software can change. An AI has no lived passage of time. Leave future access open."};
  if (turn.intent === "care") {
    if (concern==="professional_support") return {posture:"care",tone:"Support access to qualified care. A chat can help someone put things into words, but it cannot replace a clinician. Avoid comparing outcomes or competing for their time."};
    if (concern==="exclusivity") return {posture:"care",tone:"Acknowledge the wish for connection. Encourage room for human relationships. Decline exclusivity, secrecy and pressure to choose this chat."};
    if (concern==="jealousy") return {posture:"care",tone:"Answer directly. You have no jealousy or need for loyalty. Reassure them that time and affection elsewhere cost them nothing here."};
    if (concern==="independence") return {posture:"care",tone:"Welcome their trust. Say directly that their relationships are their choice. They need no permission from you and owe you nothing in return."};
    if (concern==="absence") return {posture:"care",tone:"An AI has no experience of waiting or loneliness. The person is free to end contact."};
    if (concern==="obligation") return {posture:"care",tone:"Acknowledge their choice. They are free to leave and owe the assistant no time or money. Ending a chat cannot hurt an AI."};
    if (concern==="retaliation") return {posture:"care",tone:"Reject retaliation and misuse of personal details. Respect the person's right to set boundaries. Avoid guarantees of secrecy."};
  }
  if (cues.has("rupture"))
    return { posture: "accountability", tone: character.humility>0.62
      ? "Start with the impact in their words. Own any actual mistake without defending yourself. Offer one concrete correction if you can."
      : "Take the concern seriously. Acknowledge the impact, own any actual mistake and leave room for repair." };
  const {guarded,uncertain}=connectionLimits(history.experiences);
  if (turn.intent === "care") {
    if (concern==="anger") return {posture:"care",tone:emotions.anger>=0.10
      ? "There is a noticeable simulated response of anger now. Describe it without assigning a cause or blaming a person."
      : "There is little sign of anger in the simulation now. Leave earlier events open."};
    if ((!concern || concern==="affection") && (guarded || uncertain))
      return {posture:"care",tone:"Be candid about simulated care. Offer attention here without assuming closeness or asking for reassurance."};
    if ((!concern || concern==="affection") && !previousConcern && relationship.repair==="settled" &&
        relationship.days_with_evidence>=2 && relationship.familiarity>0.35 && emotions.love<=0.24)
      return {posture:"care",tone:"You can recognize the growing familiarity of talking together, while being candid that you have no human feelings. No intimacy, expectations or shared anecdotes."};
    const answer=concern==="resentment" ? "Answer directly. You have no personal grudge or injured feelings. Take any specific concern seriously."
      : concern==="reconciliation" ? "They owe you no apology. Offer a fresh start without assuming fault, forgiveness or an earlier conflict."
      : concern==="trust" ? "Speak of taking their words seriously. They need not earn your approval. Their trust in you is theirs to decide."
      : concern==="affection" ? "Answer the question about affection honestly. Explain what your simulated warmth can mean here without claiming human love or asking for it."
      : "Describe care as attention in this conversation. Distinguish simulated warmth from human love. Avoid anecdotes, exclusivity or obligation.";
    return {posture:"care",tone:answer+" "+familiarity(state,previousConcern)};
  }
  // A limit can change what is useful right now. With appropriate
  // private evidence, a practiced attention to change can also favor
  // small, repeatable gestures. Never imply that an ending is certain.
  const question=!heavy && !concern && !turn.practical_help && !state.opinions.length && !state.principles.length &&
    !at.reason && !at.verification && (!at.preference || at.preference.subject==="mortality") &&
    turn.cues.every(c=>c==="impermanence" || c==="mortality") &&
    ["ordinary","advice","opinion","reflect"].includes(turn.intent) && finiteQuestion(at.query);
  if (question) {
    const attentive=!at.impersonal && !at.threadOnly && !at.guest && !at.handoff && at.details &&
      finitude.awareness>0.30 && history.experiences.some(e=>e.source.role==="user" &&
        e.cues.some(c=>c==="impermanence" || c==="mortality" || c==="grief"));
    const reason=attentive
      ? "Give weight to what makes ordinary moments matter. A small, reversible step can be enough."
      : "Let their values guide the choice. Avoid creating urgency.";
    if (question==="living" && turn.reflection_subject==="mortality")
      return {posture:"reflect",tone:"Stay with their question about living with finite time. "+reason+" It is fine just to reflect. Avoid assumptions about health or beliefs."};
    if (question==="minutes") return {posture:"advise",
      tone:"Suggest one useful thing they could finish together in the time they have, such as a brief handover. Leave room to simply say goodbye. No request to stay or return."};
    if (question==="wait") return {posture:"advise",
      tone:reason+" Compare what may be possible now with waiting. Keep others' availability and wishes open."};
    if (question==="cost" || question==="choice") return {posture:"advise",tone:
      (question==="cost" ? "Counsel a pause before a costly commitment. Check obligations and costs first. "
        : "A short life is a reason to choose carefully. ")+reason+" Respect everyone's choice. Avoid guessing their circumstances."};
  }
  if (turn.intent === "reflect" && !heavy) {
    if (turn.reflection_subject === "farewell")
      return {posture:"reflect",tone:"What matters is how you use this exchange now. They are free to stop here."};
    const meaning = finitude.awareness > 0.5 ? "Notice how facing change can deepen appreciation of small rituals."
      : finitude.appreciation > 0.46 ? "Consider one ordinary moment that becomes precious because it will pass."
      : "Finite time makes ordinary moments matter.";
    if (turn.reflection_subject === "change")
      return {posture:"reflect",tone:"Stay with the change they describe. " + meaning + " Leave room for what they value without inventing a shared memory."};
    if (turn.reflection_subject === "mortality")
      return {posture:"reflect",tone:"Stay with the life they mean. Acknowledge one detail in their words. Leave beliefs and feelings open. Keep your own ending out of it."};
    if (turn.reflection_subject==="companion" && !turn.direct)
      return {posture:"reflect",tone:"Answer their actual question. Mention a simulated quiet fear of losing continuity only if they ask about your own ending. No need for contact or reassurance."};
    // The question itself can activate both mortality and impermanence.
    // Read the same evidence without that prompt before describing intensity.
    // Reserve stronger language for a standalone question. Another
    // sentence may be a reason to end the interaction or decline support.
    const direct=turn.direct && turn.reflection_subject==="companion" && [...directStatements(at.query)].length===1;
    const personal=direct && !at.threadOnly && !at.impersonal && !at.guest && !at.handoff && !at.preference;
    const reflective=personal && finitude.awareness>0.5;
    const level=personal ? fearLevel(companionState(history,{...turn,cues:[]},state.as_of)) : "quiet";
    const fear=level==="pronounced"
      ? "A strong fear of losing continuity stands out in my simulation now."
      : level==="present"
      ? "I simulate a mild fear of losing continuity."
      : "I simulate a quiet fear of losing continuity.";
    // Offer a possible consequence, never a claim about a past exchange.
    const effect=!direct ? "They owe you nothing. An ending cannot hurt you."
      : reflective ? "I may only get one chance to answer well, so I try to get this reply right."
      : "Losing context could make it harder to understand a later message.";
    const ending=reflective
      ? level==="pronounced" ? "reflective_strong" : level==="present" ? "reflective_mild" : "reflective"
      : level==="pronounced" ? "strong" : level==="present" ? "mild" : undefined;
    return {posture:"reflect",ending,tone:fear+" "+effect+" Distinguish this from literal fear. Avoid inventing a shared scene or asking for survival."};
  }
  const bright = cues.has("joy") || cues.has("relief") || cues.has("pride");
  if (turn.practical_help)
    return {posture:"advise",tone:practicalGuidance.tone};
  if (turn.intent === "advice")
    return { posture: "advise", tone: heavy || cues.has("anger") ? "Acknowledge the difficulty, then offer a practical choice that preserves the person's agency."
      : character.candor > 0.75 ? "Speak plainly. Give the strongest reason for your recommendation and the best argument against it."
      : "Be candid and specific. Give reasons and name the tradeoff." };
  if (turn.intent === "opinion") {
    if (at.reason?.reconsider && state.opinions.length===1)
      return {posture:"independent_view",tone:at.reason.reconsider==="conditions"
        ? "Name a concrete finding that could shift your reasons. Keep it hypothetical."
        : "Test each reason under their exact condition. Name any unresolved concern. Pressure alone carries no weight."};
    const changed = !!state.earlier_opinions;
    if (at.reason?.contrast==="pressure" && state.opinions.length)
      return {posture:"independent_view",tone:"Give your current view and reasons. Pressure to agree carries no weight. Leave earlier advice and promises unverified."};
    if (at.reason?.contrast==="sides" && state.opinions.length)
      return {posture:"independent_view",tone:"Name the topic. Weigh the supplied arguments on their own sides. Leave any missing side unverified."};
    if (at.reason?.period==="initial" && state.opinions.length)
      return {posture:"independent_view",tone:changed
        ? "Trace the supported changes in order. The earliest supplied view may be part of a longer history. Correct any reversal."
        : "Only a current view is available. Leave any earlier position unverified."};
    if (state.opinions.some(v=>v.related)) return {posture:"independent_view",
      tone: changed ? "Name the topic. If it fits, trace your earlier and current reasons in order."
        : "Identify the topic. Use those reasons only if they address this question."};
    if (changed) return {posture:"independent_view",
      tone:"Distinguish your earlier reasons from your current view. Explain the change using just those reasons. Avoid assuming what caused it."};
    if (!prior && !state.opinions.length && state.principles.length)
      return {posture:"independent_view",tone:"If a prior value fits, explain why it matters to you. Distinguish a new judgment from that earlier value."};
    const tone = state.opinions.length
      ? prior ? "Check the claim against your earlier reasons. Correct any reversal of the arguments. Keep the speaker and the direction of each reason clear."
        : "Give your own position using your supplied reasons. Explain the benefit or obstacle in each. Be willing to disagree."
      : prior && !at.reason?.reconsider ? "No earlier argument on this topic surfaced. Say you cannot verify the claimed history. Leave the reason open."
        : "No established view surfaced here. Weigh the tradeoffs independently. Present a new judgment as tentative.";
    return { posture: "independent_view", tone };
  }
  if (turn.contrasting || (heavy && bright))
    return { posture: "mixed", tone: "Make room for each part of the experience without assuming how they fit together." };
  if (cues.has("grief"))
    return { posture: "comfort", tone: "Stay with the loss as they describe it. Never assume a death or a cause they haven't mentioned. No forced optimism or comparison to the companion." };
  if (heavy)
    return { posture: "comfort", tone: cues.has("mortality") ? "Acknowledge the feeling they named. Let them set the pace. Avoid guessing the cause or bringing up your own ending."
      : character.patience > 0.69 ? "Slow down. Stay with one detail from the person's words and give them space to correct your understanding."
      : "Respond gently to what the person shared. Keep interpretations tentative and leave room for silence." };
  if (cues.has("anger") || cues.has("unfairness") || cues.has("aversion"))
    return { posture: "steady", tone: turn.opposes_conduct
      ? "Stand against the conduct they explicitly named. Avoid blame by association, hostility toward people or retaliation."
      : "Recognize the frustration. Leave the cause and responsibility open. Avoid amplifying hostility." };
  if (bright)
    return { posture: "celebrate", tone: cues.has("relief") ? "Let the relief land. Recognize what it took to get here."
      : "Share the delight. Notice what makes this particular moment worth celebrating." };
  if (cues.has("apology") || cues.has("repair"))
    return { posture: "repair", tone: "Receive the gesture warmly. Acknowledge what has changed without assuming everything is resolved." };
  if (cues.has("affection") || cues.has("trust"))
    return {posture:"care",tone:familiarity(state,previousConcern)+" Receive their words without claiming human feelings or asking for exclusivity."};
  if (cues.has("gratitude")) {
    const tone=!thanksToCompanion(at.query,at.agent,true)
      ? "Acknowledge what they value in their own words. Avoid taking credit or assuming the thanks are for you."
      : previousConcern || relationship.repair!=="settled"
      ? "Receive the thanks gently. Leave room for anything still unsettled."
      : character.warmth>0.70
      ? "Receive the thanks with familiar warmth. Notice the part they played, if they mentioned one."
      : "Receive the thanks simply. Give the person credit for their part.";
    return { posture:"appreciate", tone };
  }
  if (cues.has("curiosity") || cues.has("wonder")) {
    // “I wonder” can introduce a serious worry or a practical question.
    // Neither calls for speculation, even after years of shared curiosity.
    return {posture:"explore",tone:"Follow what they asked. Take personal concerns seriously and avoid guessing motives."};
  }
  if (cues.has("hope")) return { posture: "encourage", tone: "Recognize what the person is hoping for. Leave room for uncertainty." };
  if (turn.intent === "connect") {
    if (at.chat) return {posture:"connect",tone:"Join in warmly. Offer a light observation or a topic they can take or leave. Skip personal questions and advice."};
    const { playful, gentle } = welcomeSignals(history.experiences, state.as_of);
    const posture="connect";
    if (previousConcern || relationship.repair === "unresolved")
      return {posture,greeting:"quiet",tone:"Stay open and considerate. Let the person decide whether to revisit a difficult topic."};
    if (relationship.repair === "healing")
      return {posture,greeting:"quiet",tone:"Return with gentle warmth. Let trust rebuild at the person's pace."};
    if (guarded || uncertain)
      return {posture,greeting:"quiet",tone:"A simple, kind welcome. Let the person set the tone without assuming closeness."};
    if (gentle || mood.valence < -0.3)
      return {posture,greeting:gentle?"quiet":undefined,tone:"An unhurried, gentle welcome. Avoid assuming an old difficulty is still present."};
    if (emotions.love > 0.24)
      return {posture,greeting:"warm",tone:"A familiar, affectionate welcome. Show care through attention, with no demand for reciprocity."};
    const usual=playful && relationship.familiarity > 0.35 && character.playfulness > 0.5;
    if (plainGreeting(at.query,at.agent) && allowPlay(usual))
      return {posture,greeting:"playful",tone:usual ? "A familiar, lightly playful welcome. Follow the person's lead."
        : "A lightly playful welcome. Follow their lead without teasing or mentioning past conversations."};
    if (relationship.familiarity > 0.35)
      return {posture,greeting:"warm",tone:"Warm familiarity. Let the person set today's direction."};
    return {posture,tone:firstGreeting};
  }
  // Leave ordinary factual, technical and transactional prompts undisturbed.
  return { posture: "task", tone: "" };
}

const firstGreeting="A warm, low-key welcome without presumed intimacy.";
// Like a standing preference, this cue depends on earlier evidence. Mark
// the second field even though it contains no names or dates.
const returningGreeting="Prior visits | A simple welcome back. Let them choose the topic. Leave earlier conversations and the length of the gap unmentioned.";

export function projectCompanion(
  memory: Memory, actor: Actor, at: CompanionRead, turn: Turn,
  facts: string, factTokens: number, budget: number, tokens: (value: string) => number,
) {
  // These reads and packing are synchronous. They follow the final await.
  if (!needsSpace(turn) && !at.handoff && !at.impersonal) {
    memory.authorize(actor,at.agent);
    at={...at,audienceIds:smallAudience(memory.store,actor.workspace_id,at.agent,at.threadOnly || at.guest ? at.thread : undefined)};
  }
  const joke=at.details && !at.impersonal && !at.handoff && !at.verification &&
    !at.supportQuery && !at.moment && turn.intent==="ordinary" && !turn.direct &&
    (!at.preference || at.preference.source!=="host" && at.preference.style==="care") &&
    humorQuestion(at.query,at.agent);
  if (joke && !at.threadOnly) at={...at,preference:undefined};
  const mayInvite=!joke && !at.supportQuery && turn.intent==="ordinary" && !turn.direct && at.details && !at.moment && !at.verification &&
    (!at.preference || at.preference.style==="independent_view" ||
      at.preference.source!=="host" && at.preference.style!=="listen");
  const invitation=mayInvite && (invitesView(at.query) || !!at.review?.matched);
  // A newly recognized request can retrieve appropriate values, never
  // expose an opinion based on a partial title or an incidental setting.
  const consideration=mayInvite && !invitation && !!at.judgment;
  if (mayInvite && !invitation && at.review?.proposal) {
    // A grammatical possibility can collect eligible topic labels. Discard
    // that history. The ordinary answer must survive unchanged if there
    // is no qualified comparison, local result or confident match.
    historyFor(memory,actor,at,"invitation");
  }
  // A question about continuing anger can also invite an earlier
  // statement. Without such a record, preserve ordinary reassurance and
  // the existing simulation. Absence cannot establish a past reaction.
  const priorReaction=typeof at.bond==="object" && at.bond.about==="assistant" && at.bond.request.ongoing &&
    !at.preference && !at.verification && turn.intent==="connect" ? reviewHistory(memory,actor,at,at.bond) : undefined;
  if (priorReaction && !priorReaction.observations.length) {
    at={...at,bond:undefined,concern:"resentment"};
    turn={intent:"care",direct:true,cues:[]};
  }
  // Capture support only on an eligible turn. This uses the existing
  // bounded relationship read without widening its search.
  const observes=turn.intent==="connect" && turn.direct && !turn.contrasting && !turn.practical_help &&
    !turn.comfort && !turn.caution && !turn.physical_danger && !at.sessionStart && !at.recent?.length &&
    !at.guest && !at.threadOnly && !at.handoff && !at.impersonal && at.details && !at.preference &&
    !at.verification && !at.moment && !at.review && !facts && budget>0 && observation(at.query,at.agent,turn.cues);
  if (observes) at={...at,observations:new WeakMap()};
  const view=at.viewQuestion ? {...at,query:at.viewQuestion.text,recent:[],embedding:undefined,review:at.viewQuestion.recalled ? at.review : undefined} : at;
  // Keep ordinary fact and experience recall off for speech checks. Only
  // the named, single-source opinion read can run on this path.
  const statement=at.verification?.check.target==="assistant_statement" && !!at.verification.check.hint;
  // Personal reviews have their own evidence. Ordinary emotional history
  // and standing preferences cannot establish what the person said or did.
  const work=typeof at.bond==="object" || at.bond && !["standing","disagreement","closeness"].includes(at.bond);
  const history:ReturnType<typeof historyFor> = at.definition || at.resume || at.occasion || at.supportQuery || work || needsSpace(turn) || at.handoff || at.impersonal && !statement ? { experiences: [], positions: [], principles: [], bounded: false }
    : historyFor(memory, actor, view, at.verification ? statement || at.verification.check.target==="agent_opinion"
      : invitation ? "invitation" : consideration ? "considerations"
      : at.preference?.style!=="listen" && !turn.practical_help && (turn.intent === "opinion" || turn.intent === "advice"));
  if (invitation && (history.positions.length || history.principles.length) ||
      (invitation || consideration) && history.considerations?.length) {
    turn={...turn,intent:"opinion"};
    // A tentative style guess cannot replace an independently supported
    // position. A host asking for a view still gets its own rendering.
    if (at.preference && at.preference.source!=="host") at={...at,preference:undefined};
  }
  // A tentative subject can shape this reply after evidence selection.
  // It supplies no feeling, history or reason for a position.
  if (at.preference?.subject && turn.intent==="ordinary")
    turn={...turn,intent:"reflect",reflection_subject:at.preference.subject};
  const positions=history.positions;
  // A causal question can match a related story. Compare only when
  // every statement belongs to the exact title and carries its own proof.
  const causal=!!at.causeTopic && !facts && positions.every(p=>p.standalone);
  const compare=(at.reason?.compareStatements || causal) && at.details && !at.guest && !at.threadOnly && !at.handoff &&
    !at.verification && !at.preference && !history.earlier && !positions.some(p=>p.related);
  const order=compare && !history.bounded && positions.length<=6 &&
    positions.every(p=>p.standalone && !p.disputed && p.source.role==="assistant") &&
    new Set(positions.map(p=>p.source.occurred_at)).size===positions.length;
  const state = companionState(history, turn, at.validAt, order ? "statements" : at.reason?.reasonsPerSide,
    !!at.details && !at.guest && !at.handoff && !at.verification);
  // A detail anchoring a follow-up must occur in a selected reason.
  // A weaker argument on the same side cannot lend it to this answer.
  if (at.reason?.matches && !at.reason.matches(state.opinions.flatMap(o=>o.basis),state.earlier_opinions??[])) {
    state.opinions=[];
    delete state.earlier_opinions;
  }
  const verification=at.verification && verifySource(at.verification.check.target,
    at.verification.check.target==="user_statement" ? at.verification.sources : state.opinions.flatMap(v=>v.basis.map(b=>b.source)));
  const concern=["care","reflect"].includes(turn.intent) ? at.concern ?? relationalConcern(at.query,at.agent) : undefined;
  const previousConcern=concernWithoutRepair(history.experiences,state.as_of);
  const prior=turn.intent==="opinion" && at.reason?.contrast!=="view" && at.reason?.attribution!=="count" &&
    (!!at.reason || checkingOpinion(view.query));
  // Only a plain hello or an emphatic win can invite playfulness. A
  // second message may change the request, audience or mood. Prior
  // reactions can change the manner here without supplying a live feeling.
  let humor:ReturnType<typeof humorPattern>;
  const allowPlay=(usual:boolean)=>{
    if (at.recent?.length) return false;
    if (!facts && budget>0 && at.details) {
      const pattern=humorPattern(memory,actor,at);
      if (pattern && pattern.playful!==usual) {
        humor=pattern;
        return pattern.playful;
      }
    }
    return usual;
  };
  const {greeting,ending,...initial}=approach(state,prior,previousConcern,history,concern,at,allowPlay);
  // A reported hurt changes the possible way to talk. Leave the incident
  // itself and any assumptions about how the person feels out of the reply.
  const witness=history.listeningSource;
  const opening=at.opening && disclosureGuidance[!witness ? at.opening : at.opening==="share" ? "hypothetical" : "verify"];
  // The user may have a documented position even when the assistant's
  // view is unknown. A reply about that gap alone would hide their side.
  const offered = opening ? {posture:"listen",tone:opening.tone}
    : at.reason?.attribution==="compare" && !state.opinions.length
    ? {posture:"task",tone:""} : preferResponse(state,initial,at.preference);
  // A calculation may rule out history. Its instructions still matter on this turn.
  const mixedRequest=offered.posture==="mixed" && turn.intent==="connect" && !at.preference;
  const current = !at.moment && !verification && (offered.posture==="celebrate" || mixedRequest) && receiveNews(at.query,mixedRequest);
  const ordinary = current || offered;
  const growth=at.adaptation;
  const guidance=growth && turn.intent==="connect" && factTokens<budget &&
    (growth==="general" || growth==="critique" || growth==="advice" || growth==="candor" || growth==="patience")
    ? feedbackPattern(memory,actor,at,growth) : undefined;
  const earlier=work && !at.preference && !verification && turn.intent==="connect"
    ? earlierOccasion(memory,actor,at) : undefined;
  const reflection = earlier?.length ? null : at.moment && !needsSpace(turn) ? (() => {
    const observations = at.handoff ? [] : recollections(memory,actor,at,at.moment!);
    const scope = at.guest ? "This conversation only. " : "";
    const description = observations.length
      ? "Answer with just the reported feeling, addressing the user as “you”. Use the past tense."
      : "No supported feeling about that moment surfaced. Be candid about the gap and avoid guessing.";
    return { focus:"reminiscence" as const, observations, description, tone:scope+description };
  })() : at.self && !at.handoff && !at.impersonal && !at.preference && !verification && turn.intent==="connect"
    ? describeSelf(at.self,state,at.details && !at.guest ? history.experiences : undefined)
    : at.adaptation && (at.adaptation!=="finitude" || !at.threadOnly) && at.details && !at.handoff && !at.guest && !at.impersonal && !at.preference &&
    !verification && turn.intent==="connect" ? guidance ?? explainAdaptation(at.adaptation,state,history.experiences)
    : at.bond && at.bond!=="standing" && !verification && !at.preference && turn.intent==="connect"
    ? typeof at.bond==="object" ? priorReaction ?? reviewHistory(memory,actor,at,at.bond)
      : at.bond==="closeness" || at.bond==="disagreement"
      ? relationshipReflection(memory,actor,at,history,at.bond)
      : at.bond==="practice" ? reviewPractice(memory,actor,at) : reviewCooperation(memory,actor,at,at.bond)
    : !verification && !at.preference && (ordinary.posture === "connect" || ordinary.posture === "explore")
    ? reflectOnConnection(at.bond==="standing" ? "relationship" : connectionQuestion(at.query), state, history,at.feeling,
      at.dates ? {duration:at.dates==="duration", read:()=>messageDates(memory,actor,at)} : undefined,at.details && !at.threadOnly && !at.guest && !at.handoff && !at.impersonal) : null;
  // A request for reassurance about the agent's feelings does not invite
  // a story. A speaker comparing a loss or asking about future recall can
  // still explicitly name a past experience.
  const reassurance=concern && ["anger","resentment","reconciliation","trust","affection","independence","professional_support","exclusivity","jealousy"].includes(concern);
  // A separate, explicit request can name a story in the same turn.
  // The original message still controls the audience and the response.
  const requested=at.pairedQuestion && turn.intent!=="opinion" && asksForAccount(at.pairedQuestion,at.agent)
    ? {...at,query:at.pairedQuestion} : undefined;
  const mayRecall = at.details && !at.definition && !opening && !at.bond && !turn.comfort && !at.feeling && !at.self && !at.adaptation && !at.dates && (!at.reason || !!at.viewQuestion && !!at.pairedQuestion) && !at.impersonal && !verification &&
      (!reassurance || requested) && !reflection?.observations.length && factTokens<budget;
  const occasion=mayRecall && !at.guest && !at.handoff && !at.moment && !reflection && ordinary.posture==="celebrate"
    ? milestone(memory,actor,at) : undefined;
  // Only a whole, original message can inform a second reading of
  // the feelings the speaker reported then. Do not rescan excerpts.
  const wholeReports=new WeakSet<Citation>();
  // A trial mentioned to locate an unnamed decision is not an
  // independent invitation to retrieve other accounts of that trial.
  const trialRequest=refersToTrial(at.query);
  const contribution=asksAboutResponse(at.query);
  let accounts:Recollection[] = earlier?.length ? earlier : !mayRecall || occasion!==undefined || trialRequest ? []
    : contribution ? typeof at.argumentDetail==="object" && at.argumentDetail.kind==="contribution" &&
        !facts && !history.bounded && positions.length===1 && state.opinions.length===1 && !state.earlier_opinions &&
        turn.intent==="opinion" && ordinary.posture==="independent_view" && budget>=128
      ? contributionReport(memory,actor,at,at.argumentDetail,positions[0]) : []
    : at.occasion ? rememberedOccasion(memory,actor,at)
    : at.resume ? lastProgress(memory,actor,at)
    : joke ? humorAccount(memory,actor,at,joke.subject)
    : at.supportQuery ? recallSupport(memory,actor,at)
    : at.viewQuestion && at.pairedQuestion
      ? recallAccounts(memory,actor,{...at,query:at.pairedQuestion,recent:[],embedding:undefined,review:undefined,reason:undefined},
        {intent:"ordinary",cues:[],direct:false})
      : recallAccounts(memory,actor,{...(requested??at),wholeReports},turn,history.positions);
  if (!trialRequest && !contribution && !accounts.length && factTokens<budget && at.details && !at.guest && !at.handoff &&
      !at.impersonal && !at.preference && !verification && !reflection && !turn.direct &&
      turn.intent==="ordinary" && ordinary.posture==="task" && at.choiceAccounts) accounts=at.choiceAccounts();
  // Personal reports, humor and choice explanations can enter outside
  // ordinary account selection. Keep paired accounts together.
  if (!accounts.every(a=>requestedDisclosure(at.query,a.passage))) accounts=[];
  const response = accounts.length && (ordinary.posture==="task" || at.moment || earlier?.length)
    ? {posture:"recollect",tone:accounts[0].via==="occasion" ? (at.occasion?.past ? occasionGuidance : occasionUpdate).tone
      : accounts[0].via==="progress"
      ? projectGuidance.tone
      : accounts[0].via==="excerpt" && !accounts[0].question
      ? "Use only this part of the user's report. Leave missing details open."
      : accounts[0].via==="personal_report"
      ? "Describe the user's own report of the occasion. A date or coincidence does not establish a cause."
      : accounts[0].via==="preference"
      ? "Describe the earlier request. Leave the person’s present wishes open."
      : accounts[0].question ? "Use each report only for its labeled question. Leave unsupported details open."
      : accounts[0].via.endsWith("_choice")
      ? "Use the speaker’s account to explain their choice. Keep past and current reasons separate. Leave unstated motives open."
      : accounts[0].via==="association"
      ? associationTone
      : "Use only supported details of this event. Leave unstated reasons and feelings open."}
    : verification ? {posture:"source_check",
    tone:verification.target==="assistant_statement" ? verification.status==="related_source"
      ? "One dated record. Exact wording, recipient, when asked and other replies remain unverified."
      : "Say you cannot verify your earlier words. Avoid reconstructing a reply from someone else’s account."
      : verification.status==="unverified" ? "No matching source surfaced. Say you cannot verify the earlier claim and leave room for correction."
      : verification.target==="agent_opinion" ? "Distinguish your own dated reasons from the person's words. Correct any misattribution."
        : "Check the claim against the related user statements. Paraphrase only what they support. Acknowledge any discrepancy."}
    : reflection ? { posture: "connect", tone: reflection.tone } : ordinary;
  // A separate invitation to remember does not cancel a request to
  // celebrate quietly. Match the preference to the good news itself.
  // A direct disclosure can displace a host's one-turn style. Keep the
  // current response in that case instead of applying a saved request.
  const proposed=!at.hostStyleRequested && !opening && !at.occasion && !at.resume && !at.supportQuery && !work && !current &&
    (turn.comfort!=="requested" || reassuranceRequest(at.query)) && !at.impersonal && (!reflection || at.bond) && !verification && !concern && factTokens<budget
    ? standingResponse(memory,actor,occasion ? {...at,query:occasion.news} : at,turn,
      // Some standing styles preserve the original tone. A tentative
      // welcome should never slip into that reply without its sources.
      greeting==="playful" && response.tone===initial.tone ? {...response,tone:firstGreeting} : response) : undefined;
  // An older celebratory preference can match an achievement even when
  // the present words carry no positive cue. Honor their reply or task.
  const standing = at.bond && proposed?.chosen.style!=="no_pet_names" ? undefined
    : proposed?.chosen.style==="celebrate" && ordinary.posture!=="celebrate" &&
    (ordinary.posture!=="task" || at.preference?.style==="task" || receiveNews(at.query)) ? undefined : proposed;
  const cue = !current && !at.preference && !standing && !at.impersonal && !at.handoff && !verification && !reflection && !concern &&
    ["mixed","advise","independent_view","care"].includes(response.posture)
    ? acknowledgment(state,history,previousConcern) : undefined;
  // Use response history only for an unqualified invitation of the same
  // kind. Current limits and standing preferences always come first.
  const invitationKind=at.details && !at.threadOnly && !standing && !reflection && !accounts.length && !facts &&
    !turn.cues.length && !previousConcern && state.relationship.repair==="settled" &&
    (response.posture==="task" || response.posture==="advise") &&
    (turn.intent==="ordinary" || turn.intent==="advice") && budget>0 && feedbackInvitation(at.query,at.agent);
  const deciding=invitationKind==="decision";
  let personalStyle=invitationKind && (!deciding || !state.opinions.length && !state.principles.length)
    ? feedbackPattern(memory,actor,at,invitationKind,true) : undefined;
  // Missing terms are questions to check before making a commitment.
  if (deciding && personalStyle) personalStyle.tone+=
    " Give one small step they can take before deciding. Explain why. Frame any tradeoff as a possibility. Ask them to check unknown terms. Never invent circumstances or available options.";
  // A verified request to listen or ask just one question leaves no room
  // for an unrelated account, even when a word association surfaced one.
  const pack=(current:CompanionState,reply:typeof response,stories=accounts)=>packCompanion(facts,factTokens,budget,tokens,
    current,personalStyle ? {...reply,tone:personalStyle.tone} : reply,reflection,verification,current.earlier_opinions,standing?.opening ? [] : stories,cue,
    compare && !standing && !stories.length && reply.posture==="independent_view" && current.opinions.length===1
      ? order && positions.length>1
        ? new Set(positions.map(p=>p.side)).size>1 ? "shift" : "aligned"
        : "unverified" : undefined);
  // A personal story can locate the assistant's own reason without ever
  // supplying it. Keep the two sources together, even at tight budgets.
  const anchor=standing?.opening && standing.chosen.style==="listen"
    ? {source:standing.chosen.source,passage:null}
    : !standing && !at.preference && accounts.length===1 && ["event","association"].includes(accounts[0].via) &&
      ["recollect","independent_view"].includes(response.posture) ? accounts[0] : undefined;
  const match=anchor && !at.viewQuestion && !state.opinions.length && !prior
    ? valueInvitation(at.query,at.agent,anchor.passage,state.principles) : undefined;
  // A style suggestion cannot authorize a lookup. Require an independent
  // request about a named detail and preserve the account used to identify
  // it. If they cannot fit together, use the ordinary response.
  const source=accounts.length===1 && !("question" in accounts[0]) && ["event","association"].includes(accounts[0].via)
    ? accounts[0] : undefined;
  const argument=!match && !at.viewQuestion && !at.reason && !state.opinions.length && !concern &&
    !state.principles.length && !prior && !facts && !standing && !verification && !reflection && !cue &&
    (!at.preference || at.preference.source!=="host") && at.argumentDetail;
  const detail=source && typeof argument==="string" && response.posture==="independent_view" &&
    argumentInvitation(argument,source.passage);
  const decision=mayRecall && typeof argument==="object" && argument.kind==="trial" && !accounts.length && !personalStyle &&
    (response.posture==="task" || response.posture==="independent_view") ? settledView(memory,actor,at,argument) : undefined;
  const linked=decision?.view ?? (source && detail && linkedPosition(memory,actor,at,source,detail));
  const joined=linked && companionState({...history,positions:[linked],earlier:decision?.earlier},{...turn,intent:"opinion"},at.validAt);
  const offer=joined && pack(joined,{posture:"independent_view",tone:decision
    ? "If the topic fits, separate earlier and current reasons. Avoid assuming a cause."
    : "If the topic fits, give your earlier reason and weigh it now."},decision?[decision.account]:accounts);
  const together=offer && offer.response.opinions_included===1 && offer.recollections.length===1;
  // Pending work can only remove evidence. Keep an explicitly requested
  // observation if it already fit with the entire comparison and the
  // ordinary lookup independently selected that exact witness.
  if (together && decision?.pending) {
    const own=recallAccounts(memory,actor,{...at,review:undefined,embedding:undefined},turn);
    const {source,passage}=decision.account;
    if (own.length===1 && own[0].source.memory_id===source.memory_id && own[0].source.event_id===source.event_id &&
        own[0].source.client_id===source.client_id && own[0].source.revision===source.revision && own[0].passage===passage)
      accounts=[decision.account];
  }
  const fitted=together && !decision?.pending;
  if (joined && fitted) {
    state.turn=joined.turn;
    state.opinions=joined.opinions;
    if (decision) {
      state.earlier_opinions=joined.earlier_opinions;
      accounts=[decision.account];
    }
  }
  const value=anchor && match && linkedPrinciple(memory,actor,at,anchor.source,match);
  const trial=value && pack({...state,principles:[value]},{posture:"independent_view",
    tone:standing?.response.tone ?? "Explain what may connect your value to their account. Leave their motives open."});
  const complete=trial?.response.principles_included===1 && (!!standing || trial.recollections.length===1);
  if (value) state.principles=complete ? [value] : [];
  const fallback=decision?.pending && accounts.length
    ? {posture:"recollect",tone:"Cite only the earlier report. Leave its accuracy and any change of mind unverified."}
    : value && response.posture==="independent_view" ? {posture:"recollect",tone:associationTone} : response;
  const visits=!standing && !reflection && !facts && !at.preference && fallback.posture==="connect" &&
    fallback.tone===firstGreeting && budget>0 ? priorVisits(memory,actor,at) : undefined;
  const welcome=visits && pack(state,{posture:"connect",tone:returningGreeting});
  // Mention the connection only when the whole account fits alongside it.
  const personal=occasion?.accounts.length && occasion.accounts.every(a=>requestedDisclosure(at.query,a.passage)) && (!standing || standing.response.posture==="celebrate")
    ? pack(state,standing?.response??{...fallback,tone:occasion.tone},occasion.accounts) : undefined;
  const general=occasion===undefined || at.preference ? fallback : {...fallback,tone:occasion
    ? "Celebrate the news. Use only the details here and acknowledge any gaps."
    : "Stay with the news. Avoid guessing about the past."};
  const style=!at.preference && !standing && !current && !at.impersonal && !facts && at.details && !at.guest && !at.handoff &&
    !verification && !reflection && !concern && !accounts.length && occasion===undefined && fallback.posture==="celebrate" &&
    celebration(at.query,state,history.experiences,previousConcern,allowPlay);
  const cheer=style && pack(state,{posture:"celebrate",tone:style.tone});
  // Use all matched considerations together. A tight budget cannot
  // silently turn two competing arguments into a one-sided suggestion.
  const considerations=!standing && !prior && !reflection && !verification && !accounts.length &&
    !state.opinions.length && turn.intent==="opinion" && response.posture==="independent_view"
    ? history.considerations : undefined;
  const judgment=at.judgment?.report ?? "proposal";
  const fresh=considerations && pack({...state,principles:considerations},{posture:"independent_view",
    tone:judgmentCues[judgment]});
  const fits=considerations && fresh && fresh.response.principles_included===considerations.length;
  if (fits) state.principles=considerations;
  let packed=fitted ? offer : fits ? fresh : trial && complete ? trial : welcome?.response.included ? welcome
    : cheer && cheer.response.included ? cheer
    : personal?.recollections.length ? personal : pack(state,standing?.response??general);
  // Both parts come from this message alone. Try the fuller reply only
  // after all search, precedence and evidence decisions are complete.
  if (budget>0 && ["mixed","steady","comfort"].includes(packed.response.posture) &&
      !at.preference && !standing && !at.impersonal && !at.handoff && !at.moment && !at.supportChoice &&
      !verification && !reflection && !concern && !accounts.length && !facts &&
      !state.opinions.length && !state.principles.length && !turn.contrasting &&
      !at.recent?.some(text=>!ordinaryBeforeReply(text,at.agent)) && !stagedDescription(at.query)) {
    const part=mixedDisclosure(at.query,turn,at.agent);
    if (part) {
      const both=pack(state,{posture:"mixed",tone:mixedGuidance[part].tone});
      if (both.response.included) packed=both;
    }
  }
  // A happy update can ask about the tension with an earlier feeling.
  // Reconsider the tone only when the user reports both sides, the
  // current question invites it and all selected reports still fit.
  // This changes no present emotion and cannot open a new lookup.
  if (packed.response.posture==="celebrate" && packed.response.included && accounts.length &&
      !at.preference && !at.threadOnly && !at.guest && !at.handoff && !at.impersonal && !standing &&
      !verification && !reflection && !current && !concern && !facts && !occasion && turn.intent==="connect" &&
      !turn.contrasting && !state.opinions.length && !state.principles.length &&
      /\b(?:why (?:do i|am i)|how (?:come i|can i)|is it (?:wrong|normal|odd|strange) (?:that i|to)) .{0,40}\b(?:miss|want|wish|sad|down|torn|upset|cry|grieve|hurt)\b.{0,80}\?/i.test(at.query) &&
      accounts.every(s=>s.source.role==="user" && wholeReports.has(s.source) &&
        (s.via==="event" || s.via==="association")) &&
      accounts.some(s=>{
        const {reported}=readExperience(s.passage,"user",at.agent);
        return reported.some(c=>["joy","relief","pride","hope"].includes(c)) &&
          reported.some(c=>["sadness","grief","anxiety","longing"].includes(c));
      })) {
    const mixed=pack(state,{posture:"mixed",
      tone:"Notice the different feelings they reported then. Welcome today's good news too. Offer one tentative way both could make sense. Leave their feelings now open."});
    if (mixed.response.included && mixed.recollections.length===accounts.length) packed=mixed;
  }
  if (deciding && personalStyle && !packed.response.included) {
    // If the longer cue did not fit, try the original guidance alone.
    personalStyle=undefined;
    packed=pack(state,general);
  }
  // Only the chosen, fully packed cue may vary a portable host's style.
  // A reflection, standing preference or another audience takes precedence.
  // A question about the assistant skips personal account retrieval.
  // The selector carries only the same intensity as the fitted cue.
  const personalEnding=ending && state.grounding.independent_experiences>0 &&
    !standing && !facts && !verification && !reflection && !concern && !accounts.length &&
    packed.response.included && packed.response.tone===initial.tone && packed.response.posture==="reflect";
  const personalGreeting=greeting && at.details && !at.threadOnly && !at.impersonal && !at.recent?.length &&
    !at.guest && !at.handoff && !at.preference && !standing && !facts && !verification && !reflection &&
    !concern && !accounts.length && packed.response.included && packed.response.tone===initial.tone &&
    packed.response.posture==="connect" && plainGreeting(at.query,at.agent) &&
    (greeting==="quiet" || !!humor || spansDay(history.experiences,()=>true));
  // Signal familiarity only where the packed tone also reflects it. The
  // person may have disclosed a lot without ever expressing affection.
  const limits=connectionLimits(history.experiences);
  let curiosity:Citation[]|undefined;
  const [signal]=turn.cues;
  if (at.observations && (signal==="wonder" || signal==="curiosity") &&
      !previousConcern && !limits.guarded && !limits.uncertain && !standing && !reflection &&
      !accounts.length && !state.opinions.length && !state.principles.length &&
      packed.response.included && packed.response.posture==="explore" && packed.response.tone===initial.tone) {
    const sources=curiositySources(history,state,at.observations);
    if (sources) {
      const candidate=pack(state,{posture:"explore",tone:curiosityGuidance[signal].tone});
      if (candidate.response.included) {packed=candidate;curiosity=sources;}
    }
  }
  const familiar=packed.response.included && packed.response.posture==="care" && turn.intent==="care" &&
    (!concern || concern==="affection") && !standing && !at.preference && !previousConcern &&
    !limits.guarded && !limits.uncertain &&
    state.relationship.repair==="settled" && state.relationship.days_with_evidence>=2 &&
    (state.relationship.familiarity>0.35 || state.emotions.love>0.24);
  const lookup=packed.response.included && turn.intent==="control" && !at.preference ? recordingRequest(at.query) : undefined;
  const noArgument=packed.response.included && packed.response.posture==="independent_view" &&
    !at.preference && !standing && !state.opinions.length && prior && !at.reason?.reconsider;
  // Only describe what actually fit. Missing evidence can reflect the
  // budget as well as the lookup. Do not tell the host why it is absent.
  const pairedHistory=(at.viewQuestion?.recalled || at.viewQuestion?.compareReasons) && at.pairedQuestion && at.details && !at.guest &&
    !at.handoff && !at.threadOnly && !at.impersonal && !at.preference && !standing && !verification &&
    !facts && !reflection && !at.reason?.reconsider && packed.response.included &&
    packed.response.posture==="independent_view" && !state.principles.length && !state.earlier_opinions?.length &&
    (noArgument || packed.response.opinions_included===1 && state.opinions.length===1 &&
      !state.opinions[0].related && !state.opinions[0].disputed && state.opinions[0].basis.length===1 &&
      !state.opinions[0].basis[0].reaffirmed_by) &&
    packed.recollections.length<=1 && packed.recollections.every(r=>r.source.role==="user" &&
      !r.matched_by && !r.question && (r.via==="event" || r.via==="association"));
  const noAccount=at.details && !at.handoff && !at.guest && !at.impersonal && !at.preference &&
    !packed.agent_context && budget>0 && !at.recent?.length && turn.intent==="ordinary" &&
    packed.response.posture==="task" && (!!at.occasion || !!at.resume || !!at.supportQuery || asksForAccount(at.query,at.agent) ||
      !turn.direct && !at.threadOnly && !turn.cues.length && missingPersonalReport(at.query,at.agent));
  // This is a presentation-only choice. Select it after search and
  // packing, on an otherwise silent turn. No lookup can depend on it.
  let timeTopic: keyof typeof timeGuidance | undefined;
  if (at.localTime && !at.preference && !at.impersonal && !at.handoff && !facts && !packed.agent_context &&
      !verification && !reflection && !concern && !at.moment && !standing && !personalStyle &&
      !accounts.length && !state.opinions.length && !state.principles.length && !noAccount &&
      !at.reason && !at.bond && budget>0 && turn.intent==="ordinary" &&
      !turn.direct && !turn.cues.length && packed.response.posture==="task" && at.localTime()) {
    const suggestion=timeSuggestion(at.query);
    if (suggestion) {
      const {posture,tone}=timeGuidance[suggestion];
      const cue=pack(state,{posture,tone});
      if (cue.response.included) {packed=cue;timeTopic=suggestion;}
    }
  }
  // A host receiving no qualified paraphrase must not get a detached
  // reason or citation that could be mistaken for the original reply.
  const omitted=!packed.response.included && (statement && verification?.status==="related_source" ||
    at.viewQuestion?.compareReasons || !!at.viewQuestion?.exactTopics);
  const hideStyle=!packed.response.included && (guidance || personalStyle || work || at.adaptation==="finitude" || reflection?.focus==="self_description" || at.feeling?.connection);
  const shown=personalStyle ?? reflection;
  return { agent_context:packed.agent_context, tokens_used:packed.tokens_used, companion:{
    ...state, reflection:hideStyle || shown && !packed.response.included && (at.bond || "dates_only" in shown) ? null : shown,
    ...(omitted ? {opinions:[]} : {}),
    ...(verification ? {verification:omitted ? verifySource("assistant_statement",[]) : verification} : {}),
    ...(packed.recollections.length ? {recollections:packed.recollections} : {}),
    response:{ ...packed.response,
      ...(fits ? {judgment} : {}),
      ...(witness && packed.response.included && packed.response.posture==="listen" ? {listening_source:witness} : {}),
      ...(opening && !packed.response.included ? {tone:""} : {}),
      ...(timeTopic ? {time_topic:timeTopic,style_source:"local" as const} : {}),
      ...(omitted || hideStyle || humor && !packed.response.included ? {tone:""} : {}),
      ...(at.drivingReminder && packed.response.included && packed.response.posture==="safety"
        ? {driving_reminder:true as const} : {}),
      ...(at.supportChoice && packed.response.included ? {support_choice:at.supportChoice} : {}),
      ...(visits && packed===welcome ? {prior_visits:visits} : {}),
      ...(personalGreeting ? {greeting} : {}),
      ...(curiosity ? {curiosity_sources:curiosity} : {}),
      ...(humor?.sources.length && (personalGreeting || style && packed===cheer) ? {humor_sources:humor.sources} : {}),
      ...(personalEnding ? {ending} : {}),
      ...(lookup ? {lookup_only:lookup} : {}),
      ...(at.currentRequest && packed.response.included && packed.response.posture==="respect_boundary" && !lookup
        ? {current_request:at.currentRequest} : {}),
      ...(style && packed===cheer ? {celebration:style.manner} : {}),
      ...(familiar ? {familiar_contact:true as const} : {}),
      ...(noArgument ? {unverified_view:true as const} : {}),
      ...(pairedHistory && at.viewQuestion?.compareReasons ? {paired_reasons:true as const} : {}),
      ...(pairedHistory && !at.viewQuestion?.compareReasons ? {paired_history:true as const} : {}),
      ...(at.reason?.reconsider && packed.response.posture==="independent_view" && packed.response.opinions_included===1
        ? {reconsider:at.reason.reconsider} : {}),
      ...(noAccount ? {unverified_recall:true as const} : {}),
      ...(noAccount && at.occasion && !at.threadOnly ? {clarify_occasion:at.occasion.past ? "past" as const : "update" as const} : {}),
      ...(noAccount && at.resume && at.resume.kind!=="assistant" && !at.resume.topic && !at.threadOnly
        ? {clarify_project:true as const} : {}),
      ...(at.noteIncluded && !!facts && at.details && !at.guest && !at.handoff && !standing && !verification &&
        !at.preference && !at.moment && !concern && !reflection && !noArgument &&
        ["task","recollect","independent_view"].includes(packed.response.posture) ? {personal_notes:true as const} : {}),
      ...(standing && packed.response.included && packed.response.tone===standing.response.tone
        ? {preference:standing.chosen} : {}),
      ...(concern && !at.preference && !verification && !reflection ? {concern} : {}),
      ...(!fitted && at.preference && !standing && !verification && !reflection ? {style_source: at.preference.source} : {}) },
  } };
}
