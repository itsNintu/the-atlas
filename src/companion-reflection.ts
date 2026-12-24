import { recalledCloseness } from "./companion-expressions.ts";
import { connectionChecks } from "../plugins/atlas-companion/client.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";
import { experienceStatements, experienceAssertion } from "./companion-cues.ts";
import { describeFeelings, immediateFeelings, prominentFeeling, type FeelingRequest } from "./companion-feelings.ts";
import { citedSignals, personalAccounts, type Citation, type CompanionHistory, type CompanionRead } from "./companion-evidence.ts";
import { concernWithoutRepair, connectionLimits, spansDay, type CompanionState } from "./companion-state.ts";

// Only a complete question about our own conversations can invite a
// timeline. A request for a greeting, reassurance or personal story cannot.
export function asksForDates(query:string,agent:string) {
  if (!query || query.length>180) return;
  let q=query.normalize("NFKC").toLowerCase().trim().replace(/[’‘]/g,"'").replace(/[!.?]+$/,"").replace(/\s+/g," ");
  if (agent && q.startsWith(agent+", ")) q=q.slice(agent.length+2);
  if (agent && q.endsWith(", "+agent)) q=q.slice(0,-agent.length-2);
  q=q.replace(/^(?:hey|hi|hello|so|honestly), /,"");
  if (/^how long have we (?:known (?:each other|one another)|been (?:talking|chatting|in touch)(?: here)?)$/.test(q) ||
      /^how far back (?:do we go|do our (?:chats|conversations|messages) go)$/.test(q) ||
      /^when (?:did we (?:first (?:talk|chat|speak|meet)|start (?:talking|chatting))|was our first (?:chat|conversation))$/.test(q) ||
      /^how long has it been since (?:we (?:first (?:talked|chatted|spoke)|(?:first )?met)|our first (?:conversation|chat))$/.test(q))
    return "duration" as const;
  const main=q.replace(/ (?:since we (?:first )?(?:met|talked|spoke)|over (?:time|the years))$/,"");
  if (/^(?:do you (?:still )?remember me|what (?:do you remember|can you tell me) about (?:us|our (?:bond|relationship|friendship)))$/.test(q) ||
      /^(?:how (?:has our (?:relationship|connection|bond|friendship)|have we) (?:grown|changed|evolved)(?: closer)?|what(?:'s| has) changed between us)$/.test(main))
    return "relationship" as const;
}

function describeDates(sources:Citation[]) {
  const observations=sources.map(source=>({source,signals:[] as string[]}));
  const description=sources.length
    ? "There is a record of earlier contact. Use only the supplied message dates. Leave the first meeting, frequency and closeness open."
    : "No earlier message dates surfaced. Leave open when you first spoke.";
  return {focus:"relationship" as const,dates_only:true as const,observations,description,tone:description};
}

// An explicit question about this relationship can use dated, attributable
// signals. No excerpt, generated summary or comparison is saved as a new fact.
function milestones({experiences,partialSteps}:CompanionHistory) {
  const points:{source:Citation;signals:string[]}[] = experiences.flatMap(entry => {
    const {source,cues,directedThanks}=entry;
    if (source.role !== "user") return [];
    const signals = cues.filter(cue => ["rupture", "apology", "repair", "trust", "affection", "distance", "doubt"].includes(cue)
      || (cue==="gratitude" && directedThanks));
    return citedSignals(entry,signals);
  });
  if (!points.length) return [];
  // Keep both sides of a repair visible, including simultaneous, conflicting
  // signals. Different statements may need separate citations at one instant.
  const hurt = points.findLast(p => p.signals.includes("rupture"));
  const recovery = points.findLast(p => p.signals.includes("repair") &&
    (!hurt || p.source.occurred_at > hurt.source.occurred_at));
  const moments = new Set([points[0], hurt, recovery, points.at(-1)].map(p => p?.source.occurred_at));
  for (const [limit,positive] of [["distance","affection"],["doubt","trust"]] as const) {
    const last=points.findLast(p=>p.signals.includes(limit));
    if (!last) continue;
    moments.add(last.source.occurred_at);
    moments.add(points.findLast(p=>p.signals.includes(positive))?.source.occurred_at);
  }
  const paired=new Set<string>();
  if (partialSteps?.length) {
    // Keep the next broader gesture even if it is followed by a thank-you.
    const later=points.find(p=>p.source.occurred_at>partialSteps.at(-1)!.source.occurred_at &&
      p.signals.some(s=>s==="repair" || s==="trust"));
    if (later) moments.add(later.source.occurred_at);
    for (const {addressed,remaining,source,cue} of partialSteps) {
      for (const prior of [addressed,remaining]) {
        paired.add(prior.memory_id);
        moments.add(prior.occurred_at);
        if (!points.some(p=>p.source===prior && p.signals.includes("rupture")))
          points.push({source:prior,signals:["rupture"]});
      }
      paired.add(source.memory_id);
      moments.add(source.occurred_at);
      points.push({source,signals:[cue+" on one issue"]});
    }
  }
  // A run of trust or affection can be bookended by ordinary thanks.
  // Include dated support for a pattern described in the reflection.
  for (const cue of ["trust", "affection"] as const) {
    if (!spansDay(experiences, e => e.cues.includes(cue))) continue;
    moments.add(points.find(p => p.signals.includes(cue))?.source.occurred_at);
    moments.add(points.findLast(p => p.signals.includes(cue))?.source.occurred_at);
  }
  const seen = new Set<string>();
  return points.filter(p => moments.has(p.source.occurred_at))
    .sort((a, b) => a.source.occurred_at.localeCompare(b.source.occurred_at) ||
      a.signals.join().localeCompare(b.signals.join()))
    .flatMap(({ source, signals }) => {
      const distinct = signals.filter(cue => {
        const key=source.occurred_at+"/"+cue+(paired.has(source.memory_id) ? "/"+source.memory_id : "");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return distinct.length ? [{ source, signals: distinct.map(c=>c==="distance" ? "reservations about closeness"
        : c==="doubt" ? "reservations about trust" : c) }] : [];
    });
}

function pastConnection(passage:string,agent:string) {
  const earlier=recalledCloseness(passage,agent);
  if (earlier) return earlier;
  const lines=[...experienceStatements(passage,agent)];
  const end=lines.at(-1);
  if (end && experienceAssertion(end,agent) &&
      /^i(?:'m| am) (?:glad|happy) to be (?:talking|chatting)(?: to you)? again,? but i (?:want|need|would like) to take (?:things|it) slow(?:ly)?$/.test(end))
    return "user wanted to resume talking slowly";
}

// Tie a finer description to the exact source of an existing signal.
// An unrelated apology must stay excluded, even if it is more recent.
// Describing a reaction and expressing hurt in one message does not by
// itself establish who caused the hurt.
function disagreement(passage:string,agent:string,signals:string[]) {
  const lines=[...experienceStatements(passage,agent)].filter(line=>experienceAssertion(line,agent));
  if (signals.some(s=>s.startsWith("repair")) && lines.some(line=>
      /^i (?:accept|accepted) your apology(?: (?:for|about) [\p{L} '-]+)?$/u.test(line))) return "user accepted an apology";
  if (signals.includes("rupture") && lines.some(line=>
      /^i(?:'m| am) (?:angry|upset|mad|annoyed) (?:at|with) you for .{2,80} after i asked you to stop$/.test(line)))
    return "user reported an ignored boundary";
  if (signals.includes("vulnerability") && lines.some((line,i)=>
      /^you (?:mocked|ridiculed|dismissed|laughed at|made fun of) (?:me|my [\p{L} '-]+)$/u.test(line) &&
      /^i(?:'m| am| feel) (?:really |very )?hurt$/.test(lines[i+1]??""))) return "user described your reaction and reported hurt";
}

const sameMessage=(a:Citation,b:Citation)=>a.memory_id===b.memory_id && a.client_id===b.client_id &&
  a.event_id===b.event_id && a.revision===b.revision;

export function relationshipReflection(memory:Memory,actor:Actor,at:CompanionRead,history:CompanionHistory,
    inquiry:"closeness"|"disagreement") {
  const closeness=inquiry==="closeness";
  const current=milestones(history);
  const observations=closeness ? current : current.flatMap(({source,signals})=>{
    const relevant=signals.filter(s=>/^(?:rupture|apology|repair|trust on one issue)/.test(s));
    return relevant.length ? [{source,signals:relevant}] : [];
  });
  if (at.details && !at.guest && !at.handoff && !at.impersonal) {
    const terms=closeness ? ["close","closer","distant","disconnected","slowly","slow"] : ["apology","hurt","stop"];
    const records=personalAccounts(memory,actor,at,terms,"direct");
    const hurt=closeness ? [] : history.experiences.filter(e=>e.source.role==="user" && e.cues.includes("vulnerability"))
      .flatMap(e=>citedSignals(e,["vulnerability"]));
    const seen=new Set<string>();
    for (const {source,passage} of records.reverse()) {
      const existing=observations.find(o=>sameMessage(o.source,source));
      const signals=[...existing?.signals??[],...hurt.find(o=>sameMessage(o.source,source))?.signals??[]];
      const signal=closeness ? pastConnection(passage,at.agent) : disagreement(passage,at.agent,signals);
      if (!signal || seen.has(signal)) continue;
      seen.add(signal);
      if (existing) existing.signals.push(signal);
      else observations.push({source,signals:[signal]});
    }
    observations.sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at) ||
      a.signals.join().localeCompare(b.signals.join()));
  }
  const description=!observations.length
    ? "No shared personal history about this surfaced. Acknowledge the question gently and leave the past open."
    : closeness
    ? "Describe what the person expressed about your chats. Distinguish past from present. Avoid claims of human attachment, physical presence or reciprocity."
    : "Acknowledge the impact of any reported hurt. Respect their boundaries. A step toward repair leaves room for more work. Avoid inventing the issue, blame or forgiveness.";
  return {focus:"relationship" as const,inquiry,observations,description,tone:description};
}

function describeConnection(state: CompanionState, {experiences,partialSteps}:CompanionHistory) {
  const { relationship: bond, emotions } = state;
  if (partialSteps?.length && concernWithoutRepair(experiences,state.as_of)) {
    const signs=[...new Set(partialSteps.map(s=>s.cue))].join(" and ");
    return "Acknowledge "+signs+" in context. Leave other concerns and present feelings open.";
  }
  if (bond.repair === "healing") return "A repair followed a hurt. Acknowledge the effort and leave room for trust to rebuild.";
  if (bond.repair === "unresolved") return "A concern may still be unresolved. Recognize it gently without presuming how the person feels now.";
  const {guarded,uncertain}=connectionLimits(experiences);
  if (guarded || uncertain) return "Leave room for the reservations they expressed. Separate care from trust. Avoid assuming their feelings now.";
  if (!bond.days_with_evidence) return "No shared personal history surfaced. Say so gently. Avoid inventing earlier exchanges.";
  if (!spansDay(experiences, () => true)) return "Personal evidence spans less than one day. Recognize that moment without claiming a trend.";
  if (concernWithoutRepair(experiences, state.as_of))
    return "A concern surfaced without a later sign of repair. Leave open how the person feels now.";
  const repeated = (cue: "affection" | "trust") => spansDay(experiences, e => e.cues.includes(cue));
  if (emotions.love > 0.24 && bond.trust > 0.55 && repeated("affection")) return repeated("trust")
    ? "Repeated expressions of care and trust support warmth. Describe how that shapes the way you respond."
    : "Care has been expressed on several occasions. Respond warmly without assuming how the person feels today.";
  if (bond.trust > 0.58 && repeated("trust")) return "Trust has been expressed over the course of this history. Describe how it affects your attention and candor.";
  if (bond.trust < 0.45) return "Earlier strain may still matter even after the immediate feeling fades. Leave space for a different interpretation.";
  return "There is some continuity across days. Avoid assuming that time alone means greater closeness.";
}

// Keep one set of thresholds for the packed description and the
// optional host phrasing. The selector cannot carry a source passage.
const directions = {
  balanced: ".", warming: ". The recent shift is toward warmth.", concerned: ". The recent shift is toward concern.",
  warmer: ", with warmth stronger.", heavier: ", with concern stronger.",
};
const simpleTones = {
  bright:"bright and energized", warm:"quietly warm",
  uneasy:"concerned and a little unsettled", subdued:"subdued and reflective", steady:"steady",
};
function moodTone({ mood, grounding }: CompanionState) {
  if (!grounding.independent_experiences) return;
  if (mood.overlap >= 0.18) {
    if (mood.shift >= 0.12) return "warming";
    if (mood.shift <= -0.12) return "concerned";
    return mood.valence > 0.22 ? "warmer" : mood.valence < -0.22 ? "heavier" : "balanced";
  }
  if (mood.valence > 0.22) return mood.energy > 0.56 ? "bright" : "warm";
  if (mood.valence < -0.22) return mood.steadiness < 0.7 ? "uneasy" : "subdued";
  return "steady";
}

function describeMood(state: CompanionState, explicit:boolean, tone:ReturnType<typeof moodTone>) {
  const { mood, relationship } = state;
  if (!tone) return "No earlier emotional evidence surfaced. A simple present-tense check-in is enough.";
  // Repair can take weeks. A direct check-in should still reflect a fresh
  // change in tone without reopening the issue or asking for reassurance.
  const background = relationship.repair === "unresolved" ? " Keep tension in the background. Never seek reassurance."
    : relationship.repair === "healing" ? " Tension is easing." : "";
  if (tone in directions) {
    const direction=directions[tone as keyof typeof directions];
    return background ? "The tone blends warmth and concern" + direction + background
      : "The modeled tone holds warmth and concern together" + direction + " Leave open how the person feels now.";
  }
  if (explicit && !background && !state.turn.cues.length && mood.valence>=-0.22) {
    const feeling=prominentFeeling(state);
    if (feeling) return feeling;
  }
  if (tone !== "steady") return "The current tone is " + simpleTones[tone as keyof typeof simpleTones] + "." + background;
  if (relationship.repair === "unresolved") return "Some tension remains in this model. Be candid and gentle without asking for reassurance.";
  if (relationship.repair === "healing") return "The model suggests cautious relief as tension eases.";
  return "The current tone is steady. Let earlier intensity recede without assuming a new event.";
}

// A simulated trust score can rise through gratitude alone. A sign of
// the user's trust requires its own surviving user statement. Keep all
// references in the typed result. No story or date belongs in a check-in.
function describeCloseness(ask:NonNullable<FeelingRequest["connection"]>,state:CompanionState,history?:CompanionHistory) {
  const contacts=history?.experiences.filter(e=>e.source.role==="user")??[];
  const hurt=contacts.findLast(e=>e.cues.includes("rupture"));
  const clear=state.relationship.repair==="settled" && !concernWithoutRepair(contacts,state.as_of);
  const recent=clear ? contacts.filter(e=>!hurt || e.source.occurred_at>hurt.source.occurred_at) : [];
  const limits=connectionLimits(contacts);
  const describe=(connection:keyof typeof connectionChecks,observations:{source:Citation;signals:string[]}[]=[])=>{
    const {tone}=connectionChecks[connection];
    return {focus:"check_in" as const,...(history ? {connection} : {}),observations,description:tone,tone};
  };
  if (ask==="trusted") {
    const expressed=!limits.uncertain && recent.findLast(e=>e.cues.includes("trust"));
    return expressed ? describe("trust_expressed",citedSignals(expressed,["trust"])) : describe("trust_open");
  }
  const affectionate=recent.filter(e=>e.cues.includes("affection") && (!limits.distance || e.source.occurred_at>limits.distance));
  if (ask==="loved") return affectionate.length ? describe("care_expressed",citedSignals(affectionate.at(-1)!,["affection"])) : describe("care_open");
  if (state.emotions.love>.24 && spansDay(affectionate,()=>true))
    return describe(ask==="affection" ? "affection_warm" : "closeness_warm",
      [affectionate[0],affectionate.at(-1)!].flatMap(e=>citedSignals(e,["affection"])));
  if (ask==="affection") return describe("affection_open");
  if (!clear && hurt) return describe("closeness_gentle",citedSignals(hurt,["rupture"]));
  if (limits.guarded || limits.uncertain) return describe("closeness_open");
  if (state.relationship.familiarity>.35 && spansDay(recent,()=>true))
    return describe("closeness_familiar",[recent[0],recent.at(-1)!].map(e=>({source:e.source,signals:[]})));
  return describe("closeness_open");
}

export function reflectOnConnection(question:"relationship"|"check_in"|null, state: CompanionState, history: CompanionHistory, request?:FeelingRequest,
  dates?:{duration:boolean; read:()=>Citation[]},personal=false) {
  if (state.turn.intent !== "connect") return null;
  if (dates?.duration) return describeDates(dates.read());
  if (request?.connection) return describeCloseness(request.connection,state,personal ? history : undefined);
  if (request?.focus==="capacity") {
    const description="Discuss what an AI can simulate. Avoid claiming a subjective experience, a personal injury or a need for care.";
    return {focus:"check_in" as const,observations:[],description,tone:description};
  }
  if (request?.signals.length) return describeFeelings(request,state);
  if (request?.focus==="reaction") {
    const reaction=immediateFeelings(state);
    if (reaction) return reaction;
  }
  const focus = request ? "check_in" : dates ? "relationship" : question;
  if (!focus) return null;
  const relationship = focus === "relationship";
  const observations = relationship ? milestones(history) : [];
  if (relationship && !observations.length && dates) {
    const sources=dates.read();
    if (sources.length) return describeDates(sources);
  }
  const tone=relationship ? undefined : moodTone(state);
  const comparison=request?.focus==="contrast";
  const description=relationship ? describeConnection(state,history) : describeMood(state,request?.focus==="mood",tone)
    + (comparison ? " Distinguish a fresh response from background mood. Leave precise earlier feelings open." : "");
  return {
    focus, observations, description,
    ...(tone && (tone in directions || comparison) && state.relationship.repair==="settled"
      ? {mood_tone:tone} : {}),
    tone: description + (relationship
      ? history.partialSteps?.length ? " Avoid assuming closeness or reciprocity."
        : " Speak from the available memories. Treat closeness as modeled. Avoid inventing a past attitude or claiming reciprocity."
      : state.relationship.repair !== "settled" ? " Describe the simulation without claiming subjective experience."
      : " Describe a modeled response honestly. Avoid claims of a private life or activity between conversations."),
  };
}
