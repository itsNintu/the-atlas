import { cueKinds, type CueKind, type readTurn } from "./companion-cues.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { queryTerms } from "./memory-index.ts";
import { inflection } from "./recall-specificity.ts";
import type { Citation, CompanionHistory, Encounter, Position } from "./companion-evidence.ts";

type Turn = ReturnType<typeof readTurn>;
type Signals = Record<CueKind, number>;
const neutral = Object.fromEntries(cueKinds.map(key => [key, 0])) as Signals;
const empty = (): Signals => ({ ...neutral });
const day = 86_400_000;
const age = (time: number, when: string) => Math.max(0, time - Date.parse(when)) / day;
const fade = (days: number, halfLife: number) => Math.pow(0.5, days / halfLife);
const rounded = (n: number) => Math.round(n * 1000) / 1000;
const unit = (n: number) => rounded(Math.max(0, Math.min(1, n)));
const saturate = (n: number) => 1 - Math.exp(-Math.max(0, n));
const dispositionGain = 0.28;
const familiarityGain = 0.2;
const moodGain = 0.72;
const settled = 0.035;
const unfairnessWeight = 0.66;

// A visit fills a fraction of the remaining room at that time. By the
// read date even a full state at that visit has faded to 'retained'.
const reinforce = (value: number, gain: number, retained: number) =>
  value + (retained - value) * saturate(gain);

// These are design parameters for a simulation. They are not measurements
// of a person's psychology. A short reaction, slower mood and durable
// relationship are projections of the same evidence at the requested time.
export const halfLifeDays = { reaction: 1 / 16, mood: 1.5, tension: 14, disposition: 180, familiarity: 540, opinion: 365 };

// The evidence reader orders encounters by occurrence time. Calendar dates
// are useful for citations, but crossing midnight is no evidence of growth.
export function spansDay(history: Encounter[], matches: (e: Encounter) => boolean) {
  const personal = (e: Encounter) => e.source.role === "user" && matches(e);
  const first = history.find(personal), last = history.findLast(personal);
  return !!first && !!last && Date.parse(last.source.occurred_at) - Date.parse(first.source.occurred_at) >= day;
}

// A style learned from shared moments needs recent user evidence on
// more than one occasion. An old event remains citable long after its
// present influence has faded, including when the assistant repeats it.
export function sustained(history: Encounter[], asOf: string, cues: CueKind[]) {
  const time = Date.parse(asOf);
  return spansDay(history, e => cues.some(c => e.cues.includes(c)) &&
    saturate(dispositionGain * e.confidence) * fade(age(time, e.source.occurred_at), halfLifeDays.disposition) >= settled);
}

// A quiet interval can settle immediate tension without supplying evidence
// of repair. Let the effect on a welcome recede with the longer disposition.
export function concernWithoutRepair(history: Encounter[], asOf: string) {
  const time = Date.parse(asOf);
  const hurt = history.findLast(e => e.source.role === "user" && e.cues.includes("rupture") &&
    saturate(dispositionGain * e.confidence * fade(age(time, e.source.occurred_at), halfLifeDays.disposition)) >= settled);
  return !!hurt && !history.some(e => e.source.role === "user" && e.source.occurred_at > hurt.source.occurred_at &&
    (e.cues.includes("repair") || e.cues.includes("trust")));
}

// A person can trust the assistant with work while feeling less close,
// or care about it while questioning trust. Only a later statement on
// the same subject can supply fresh support. A tie establishes no order.
export function connectionLimits(history:Encounter[]) {
  const last=(cue:CueKind)=>history.findLast(e=>e.source.role==="user" && e.cues.includes(cue))?.source.occurred_at;
  const distance=last("distance"), doubt=last("doubt");
  const guarded=!!distance && (last("affection")??"")<=distance;
  const renewed=doubt ? history.find(e=>e.source.role==="user" && e.source.occurred_at>doubt && e.cues.includes("trust")) : undefined;
  const uncertain=!!doubt && !renewed;
  return {distance,doubt,guarded,uncertain,renewed:renewed?.source.occurred_at};
}

// A quiet welcome leaves the person free to move on without revisiting a
// loss. Neither the assistant's cheer nor a simultaneous mixed disclosure
// establishes a change in how the person wants to be greeted.
export function welcomeSignals(history: Encounter[], asOf: string) {
  const time = Date.parse(asOf);
  const lastHurt = history.findLast(e => e.source.role === "user" &&
    (e.treatedUnfairly || e.cues.some(c => ["grief", "sadness", "longing", "vulnerability", "anxiety", "anger"].includes(c))));
  const gentle = !!lastHurt && age(time, lastHurt.source.occurred_at) < 2 * halfLifeDays.mood &&
    !history.some(e => e.source.role === "user" && e.source.occurred_at > lastHurt.source.occurred_at &&
      e.cues.includes("joy"));
  const playful = sustained(history, asOf, ["joy", "wonder"]);
  return { playful, gentle };
}

function moodSignals(s:Signals, anger:number) {
  const warm = s.joy + s.gratitude + s.relief + s.affection + s.hope + 0.6 * (s.pride + s.wonder);
  const heavy = s.grief + s.longing + s.sadness + s.anxiety + anger + s.rupture + s.vulnerability;
  return {warm, heavy, total:warm + heavy};
}

// The requested contribution, its source time and the last opposing
// signal (if any). Only weight is applied to the lasting projection.
type Impact = { amount: number; at: number; since: number; weight: number };

// Each confidence band gets one full contribution on first encounter,
// then at most one more per day. A weaker signal cannot restart the
// stronger one's clock. Separate bands keep near ties continuous.
function weigh(items: Impact[]) {
  if (items.every((item,i) => i === 0 || item.at - items[i-1].at >= day)) {
    for (const item of items) item.weight = item.amount;
    return;
  }
  // A burst within one day needs only the first and last witness of
  // each band. Moving inward from both ends keeps this common case linear.
  let left = 0, right = items.length - 1;
  if (items[right].at - items[left].at <= day && items[left].since === items[right].since) {
    let covered = 0;
    while (left <= right) {
      const first = items[left], last = items[right];
      if (first.amount <= covered) { left++; continue; }
      if (last.amount <= covered) { right--; continue; }
      const level = Math.min(first.amount, last.amount);
      first.weight += level - covered;
      last.weight += (level - covered) * (last.at - first.at) / day;
      covered = level;
    }
    return;
  }
  // The history reader caps the sample at 64. Each distinct level
  // needs one pass. Many sequences share a single confidence.
  const levels = items.every(item => item.amount === items[0].amount)
    ? [items[0].amount]
    : Array.from(new Set(items.map(item => item.amount))).sort((a,b) => a-b);
  let previous = 0;
  for (const level of levels) {
    const band = level - previous;
    let prior: Impact | undefined;
    let anchor = 0;
    for (const item of items) {
      if (item.amount < level) continue;
      const gap = prior ? item.at - prior.at : Infinity;
      if (!prior || gap >= day || prior.since !== item.since) {
        // Settle a partial day before a long gap or a change of direction.
        if (prior) prior.weight += band * (prior.at - anchor) / day;
        item.weight += band * Math.min(1, gap / day);
        anchor = item.at;
      } else if (item.at - anchor >= day) {
        // A day completed between reports. Split its credit between
        // the witnesses according to how close they were to that time.
        anchor += day;
        prior.weight += band * (item.at - anchor) / gap;
        item.weight += band * (anchor - prior.at) / gap;
      }
      prior = item;
    }
    if (prior) prior.weight += band * (prior.at - anchor) / day;
    previous = level;
  }
}

// Fractional gains act on what remains. Compose their logarithms so
// that two half-strength updates close the same gap as one full update.
const logGain = (gain: number) => gain ? -Math.log1p(-gain) : 0;
const appliedGain = (effect: Impact) => effect.weight ? -Math.expm1(-effect.weight) : 0;

function accumulate(history: Encounter[], time: number) {
  const reaction = empty(), mood = empty(), disposition = empty();
  const recentEvidence = {warm:0,total:0}, moodEvidence = {warm:0,total:0};
  let shiftStrength = 0, moodFromAnger = 0;
  const days = new Set<string>();
  const signals = new Map<string, Impact[]>();
  const none: Impact = { amount:0, at:0, since:0, weight:0 };
  function impact(key: string, amount: number, at: number, since = 0): Impact {
    if (!amount) return none;
    let items = signals.get(key);
    if (!items) signals.set(key, items = []);
    const prior = items.at(-1);
    if (prior?.at === at) {
      prior.amount = Math.max(prior.amount, amount);
      return none;
    }
    const current = { amount, at, since, weight:0 };
    items.push(current);
    return current;
  }
  // Look for support at least a day before the latest direct connection.
  // Even this earlier support fades. An isolated expression today cannot
  // borrow the full weight of a connection that ended many years ago.
  const connects = (e: Encounter) => e.source.role === "user" &&
    (e.cues.includes("trust") || e.cues.includes("affection") || !!e.directedThanks);
  const beforeLast = (last?: Encounter) => last ? Date.parse(last.source.occurred_at) - day : -Infinity;
  const limits=connectionLimits(history);
  const after=limits.distance;
  const renewedCare=!after || spansDay(history,e=>e.source.occurred_at>after && e.cues.includes("affection"));
  const priorThrough = beforeLast(history.findLast(connects));
  const affectionThrough = beforeLast(history.findLast(e => e.source.role === "user" && e.cues.includes("affection")));
  let priorContact = 0, affectionSupport = 0, familiarity = 0;
  let trust = 0, tension = 0, clock = 0, repaired = false;
  // Some hosts timestamp a whole exchange at once. Keep each source and
  // both feelings. A repair must be strictly later than the hurt to resolve it.
  let lastHurt = -Infinity, lastSupport = -Infinity;
  const visits = Array.from(Map.groupBy(history, e => e.source.occurred_at), ([when, group]) => {
    const next = Date.parse(when);
    const elapsed = Math.max(0, time - next) / day;
    const retained = fade(elapsed, halfLifeDays.disposition);
    const retainedFamiliarity = fade(elapsed, halfLifeDays.familiarity);
    const retainedReaction = fade(elapsed, halfLifeDays.reaction);
    const retainedMood = fade(elapsed, halfLifeDays.mood);
    const moment = empty();
    let confidence = 0, rupture = 0, repair = 0, apology = 0, positive = 0;
    let connection = 0, affection = 0;
    const traits: { cue:CueKind; effect:Impact }[] = [];
    for (const encounter of group) {
      const { source, cues } = encounter;
      const user = source.role === "user";
      // A reservation can qualify an earlier signal. It supplies no
      // positive contact, familiarity, mood or fear of its own.
      if (cues.length && cues.every(c=>c==="distance" || c==="doubt")) continue;
      const weight = encounter.confidence * (user ? 1 : 0.55);
      for (const cue of cues) {
        // A companion expressing trust or affection cannot establish reciprocity.
        if (!user && ["affection", "trust", "gratitude", "repair", "rupture"].includes(cue)) continue;
        // Disliking a person or thing carries no evidence of harmful conduct.
        // A separate complaint, even in the same turn, cannot supply its target.
        if (cue === "aversion" && !encounter.opposesConduct) continue;
        // Reinforce at the time of the encounter. Capping the sum only
        // after decay can keep one busy hour at peak intensity for days.
        reaction[cue] = reinforce(reaction[cue], weight, retainedReaction);
        mood[cue] = reinforce(mood[cue], weight * moodGain, retainedMood);
        // Opposition alone can support a simulated response of anger.
        // Only a report of unfair treatment can also temper the mood.
        if (cue!=="unfairness" || encounter.treatedUnfairly) moment[cue] += weight;
        // Gratitude for someone else can brighten the conversation. It
        // carries no evidence about this particular relationship.
        if (cue === "gratitude" && !encounter.directedThanks) continue;
        traits.push({cue, effect:impact("trait/" + cue, weight, next)});
        if (cue === "affection" && next <= affectionThrough) affection = Math.max(affection, weight);
      }
      if (!user) continue;
      // Any firsthand disclosure can add familiarity. A disclosure of
      // grief, for example, is no evidence of greater affection.
      if (next <= priorThrough && connects(encounter))
        connection = Math.max(connection, weight);
      confidence = Math.max(confidence, weight);
      if (cues.includes("rupture")) rupture = Math.max(rupture, weight);
      if (cues.includes("repair")) repair = Math.max(repair, weight);
      if (cues.includes("apology")) apology = Math.max(apology, weight);
      const gain = cues.includes("trust") ? 0.23 : cues.includes("repair") ? 0.12 :
        encounter.directedThanks || cues.includes("affection") ? 0.07 : 0;
      positive = Math.max(positive, gain * weight);
    }
    // If the person reports anger and unfair treatment together, count
    // the stronger signal once. Later expressions still have their own time.
    const anger = Math.max(moment.anger, unfairnessWeight * moment.unfairness);
    moodFromAnger = reinforce(moodFromAnger, moodGain * anger, retainedMood);
    const {warm,total} = moodSignals(moment,anger);
    recentEvidence.warm += warm * retainedReaction;
    recentEvidence.total += total * retainedReaction;
    moodEvidence.warm += warm * retainedMood;
    moodEvidence.total += total * retainedMood;
    // A busy hour cannot prolong the shift overnight.
    shiftStrength = reinforce(shiftStrength, total, retainedReaction);
    const healing = lastHurt > -Infinity && !rupture ? Math.max(0.64 * repair, 0.17 * apology) : 0;
    // Do not move part of an objection across a repair, or support
    // across a breach. The cap still holds across those boundaries.
    if (rupture) lastHurt = next;
    else if (healing || positive) lastSupport = next;
    return {
      when, next, retained, retainedFamiliarity, traits, repair,
      contact:impact("contact", confidence, next), connection:impact("connection", connection, next, lastHurt),
      affection:impact("affection", affection, next),
      rupture:impact("rupture", rupture, next, lastSupport),
      strain:impact("strain", logGain(0.82 * rupture), next, lastSupport),
      doubt:impact("doubt", logGain(0.55 * rupture), next, lastSupport),
      distance:impact("distance", logGain(0.65 * rupture), next, lastSupport),
      healing:impact("healing", logGain(healing), next, lastHurt),
      positive:impact("trust", rupture ? 0 : logGain(positive), next, lastHurt),
    };
  });
  for (const items of signals.values()) weigh(items);
  // Apply the final weights in occurrence order. Coverage changes no
  // timestamp, cannot turn a repeated objection into a sign of repair,
  // and never mutes the immediate reaction.
  for (const { when, next, retained, retainedFamiliarity, traits, repair, contact, connection,
    affection, rupture, strain, doubt, distance, healing, positive } of visits) {
    for (const {cue,effect} of traits) {
      disposition[cue] = reinforce(disposition[cue], dispositionGain * effect.weight, retained);
    }
    // Doubt can suspend confidence even without another disclosure.
    // It is no evidence of misconduct. Keep earlier damage separate.
    if (when===limits.doubt) trust=Math.min(0,trust);
    if (!contact.amount) continue;
    // Recent signals cannot give or take credit for earlier expressions
    // a full day before the most recent connection or declaration.
    // Keep shared familiarity. Evidence of closeness from before an
    // explicit change cannot be renewed by thanks, silence or a tie.
    if (!limits.distance || when>limits.distance) {
      affectionSupport = Math.min(retained, affectionSupport + retained * affection.weight);
      priorContact = reinforce(priorContact, familiarityGain * connection.weight, retainedFamiliarity);
    }
    days.add(when.slice(0, 10));
    familiarity = reinforce(familiarity, familiarityGain * contact.weight, retainedFamiliarity);
    const gap = Math.max(0, next - clock) / day;
    tension *= fade(gap, halfLifeDays.tension);
    trust *= fade(gap, halfLifeDays.disposition);
    clock = next;
    if (rupture.amount) {
      // A fresh objection can interrupt a repair. Repeating an objection
      // several times in one conversation cannot destroy months of trust.
      tension = Math.max(0.48 * rupture.amount, tension + (1 - tension) * appliedGain(strain));
      // Keep the fixed loss even below neutral. Above neutral this is
      // the usual (0.28 + 0.55 * trust) loss for one full objection.
      trust -= Math.max(0.28 * rupture.weight, (trust + 0.28 / 0.55) * appliedGain(doubt));
      // Temper the earlier connection when a breach occurs. Tension can
      // ease in silence, but only new direct evidence can rebuild closeness.
      priorContact *= 1 - appliedGain(distance);
      repaired = false;
    } else {
      // Apologies acknowledge harm. Explicit repair supplies more evidence
      // than an apology and recovery still takes time.
      if (tension > 0) {
        tension *= 1 - appliedGain(healing);
        if (repair) repaired = true;
      }
      trust += (1 - trust) * (1 - 0.6 * tension) * appliedGain(positive);
    }
    trust = Math.max(-1, Math.min(1, trust));
    if (limits.doubt && when>=limits.doubt && (!limits.renewed || when<limits.renewed)) trust=Math.min(0,trust);
  }
  tension *= fade(Math.max(0, time - clock) / day, halfLifeDays.tension);
  trust *= fade(Math.max(0, time - clock) / day, halfLifeDays.disposition);
  // Compare raw shares so simultaneous mixed cues never imply a
  // sequence, and a recurring mix stays steady as individual cues fill.
  const share = (s:typeof recentEvidence) => s.total ? s.warm / s.total : 0;
  const shift = rounded((share(recentEvidence) - share(moodEvidence)) * shiftStrength) || 0;
  return { reaction, mood, moodFromAnger, shift, disposition, familiarity, days: days.size,
    continuity: !renewedCare || limits.uncertain ? 0 : priorContact, affectionSupport, tension, trust, repaired };
}

const liveReason = 0.04;
// Keep word boundaries and punctuation in quantities. A hyphen or
// comma between words need not give the same argument another vote.
const wording = (p: Position) => normalizeVoice(p.reason).replace(/[.!]+$/, "").trim();
const argumentKey = (p: Position) => p.side + "/" +
  wording(p).replace(/(?<=\p{L})\s*[,\p{Pd}]\s*(?=\p{L})/gu, " ");

// A shared detail suggests dependence. It never establishes equivalence,
// changes a citation or links two different proposals. Keep one-digit
// identifiers and punctuation in quantities even when queryTerms drops them.
function reasonTerms(p: Position) {
  const text = wording(p);
  const words = new Set(queryTerms(text).map(inflection));
  return { words, first: words.size >= 3 ? words.values().next().value : undefined,
    quantities: text.match(/\p{N}+(?:[-.,:/]\p{N}+)*/gu)?.join(" ") };
}
type ReasonTerms = ReturnType<typeof reasonTerms>;
function sharedDetail(a: ReasonTerms, b: ReasonTerms) {
  if (a.quantities && b.quantities && a.quantities !== b.quantities) return false;
  if (!a.words.size || !b.words.size) return true;
  // The same opening subject can have different consequences.
  const opening = a.first === b.first ? a.first : undefined;
  for (const word of a.words) if (word !== opening && b.words.has(word)) return true;
  return false;
}

// Compare two readings of one speaker's reasons. Give most weight to the
// strongest set without shared details. Allow some credit for the full set
// because a common word needn't mean that the considerations are the same.
function sideMass(ranked: Position[], strength: (p: Position) => number, terms: (p: Position) => ReasonTerms) {
  const peak = strength(ranked[0]);
  if (ranked.length === 1) return peak;
  // The reader supplies at most eight candidates per side. Keep this local
  // search bounded to 256 subsets too. A greedy choice of the first reason
  // could hide two separate concerns that both occur in that one message.
  const rows = ranked.slice(0, 8).map(p => ({ terms: terms(p), weight: strength(p) }));
  const overlaps = rows.map((a,i) => rows.reduce((mask,b,j) =>
    j > i && sharedDetail(a.terms,b.terms) ? mask | (1 << j) : mask, 0));
  function best(start: number, excluded: number): number {
    let weight = 0;
    for (let i = start; i < rows.length; i++) {
      if (excluded & (1 << i)) continue;
      weight = Math.max(weight, rows[i].weight + best(i + 1, excluded | overlaps[i]));
    }
    return weight;
  }
  // Keep the strongest reason intact. Even an entirely different wording
  // has diminishing returns. With equally strong recent evidence on both
  // sides, this limits the effect of extra arguments to a lean below 0.2.
  // The floor preserves the small residual influence of distant reasons.
  const limit = Math.max(0.4, (1 + 2 * peak) / 4);
  const bonus = (extra: number) => limit * extra / (limit + extra);
  const total = rows.reduce((sum,row) => sum + row.weight, 0);
  return peak + 0.8 * bonus(best(0, 0) - peak) + 0.2 * bonus(total - peak);
}

// One memory can have several witnesses. The history must connect to
// the same topic and source revision that the comparison actually cites.
const witness = (topic: string, s: Citation) => JSON.stringify([normalizeVoice(topic),
  s.memory_id, s.client_id, s.event_id, s.revision, s.role, s.occurred_at]);

function opinions(positions: Position[], time: number, earlier: CompanionHistory["earlier"], reasonsPerSide:1|2|"statements", repeatProof:boolean) {
  const topics = Map.groupBy(positions, p => normalizeVoice(p.topic));
  return [...topics.values()].slice(0, 3).map(items => {
    // Reuse only within this topic and read. Similar wording never
    // entitles one observation to another observation's freshness.
    const weights = new Map(items.map(p =>
      [p, p.confidence * fade(age(time, p.source.occurred_at), halfLifeDays.opinion)]));
    const strength = (p: Position) => weights.get(p)!;
    const terms = new Map<Position,ReasonTerms>();
    const describe = (p: Position) => {
      if (!terms.has(p)) terms.set(p,reasonTerms(p));
      return terms.get(p)!;
    };
    const rank = (a: Position, b: Position) => strength(b) - strength(a) ||
      b.source.occurred_at.localeCompare(a.source.occurred_at) ||
      a.source.client_id.localeCompare(b.source.client_id) || a.source.event_id.localeCompare(b.source.event_id);
    items.sort(rank);
    // Repetition adds no independent weight. Count the strongest expression
    // of each argument even if a comparison needs a different citation.
    const reasons = new Map<string, Position>();
    for (const item of items) {
      const key = argumentKey(item);
      if (reasons.has(key)) continue;
      reasons.set(key, item);
    }
    const citations = earlier?.length ? new Map(items.map(p => [witness(p.topic, p.source), p])) : undefined;
    const successors = earlier?.map(p => citations?.get(witness(p.topic, p.replaced_by)));
    const sides = Map.groupBy(reasons.values(), p => p.side);
    const mass = { for: 0, against: 0, open: 0 };
    for (const [side,ranked] of sides) mass[side] = sideMass(ranked, strength, describe);
    const reaffirmation = (p: Position) => repeatProof && strength(p) < liveReason &&
      !p.disputed && successors?.includes(p) ? items
        .filter(r => !r.disputed && r.side === p.side && r.source.role === "assistant" &&
          r.source.occurred_at > p.source.occurred_at && strength(r) >= liveReason && wording(r) === wording(p))
        .sort((a,b) => b.source.occurred_at.localeCompare(a.source.occurred_at))[0] : undefined;
    // A short sequence may return to a previous position. Preserve
    // each occasion for comparison, without adding votes to the balance.
    const basis = reasonsPerSide==="statements" ? items : [...sides].flatMap(([side, ranked]) => {
      const first = successors?.find(p => p?.side === side) ?? ranked[0];
      // Keep a dated successor with its predecessor. It cannot borrow
      // freshness from another argument or use up the only live slot.
      if (reasonsPerSide === 1 && strength(first) >= liveReason) return [first];
      const key = argumentKey(first);
      const available = ranked.filter(p => strength(p) >= liveReason && argumentKey(p) !== key);
      if (available.length > 1 && strength(first) >= liveReason) {
        // Prefer a different consideration for the second slot when it
        // carries at least half the strength of a closer restatement.
        const seen = describe(first);
        const minimum = strength(available[0]) / 2;
        const other = available.find(p => strength(p) >= minimum && !sharedDetail(seen, describe(p)));
        if (other) return [first, other];
      }
      if (available.length) return [first, available[0]];
      // Loose punctuation matching can limit weight without proving a
      // reaffirmation. Keep a live variant under its own citation.
      if (repeatProof && !first.disputed && !ranked[0].disputed && strength(first) < liveReason &&
          strength(ranked[0]) >= liveReason && !reaffirmation(first))
        return [first, ranked[0]];
      return [first];
    });
    // Ordinary current views still order their citations by strength.
    if (reasonsPerSide === 2 && !earlier?.length) basis.sort(rank);
    const disputed = items.some(item => item.disputed);
    const denominator = 1 + mass.for + mass.against + mass.open;
    const net = (mass.for - mass.against) / denominator;
    // Old reasons retain their diminishing influence on the balance.
    // No number of distant citations makes a side current on its own.
    const live = (side: Position["side"]) => {
      const best = sides.get(side)?.[0];
      return !!best && strength(best) >= liveReason;
    };
    const undecided = !live(net > 0 ? "for" : "against") ||
      mass.open > Math.max(mass.for, mass.against) || Math.abs(net) < 0.08;
    const view = disputed || (live("for") && live("against")) ? "mixed" : undecided ? "unsettled"
      : net > 0 ? "favor" : "oppose";
    const tilt:"favor"|"oppose"|null = view === "mixed" && !disputed && Math.abs(net) >= 0.16
      ? (net > 0 ? "favor" : "oppose") : null;
    return {
      topic: items[0].topic, view, disputed, tilt, lean: rounded(net),
      ...(items.some(item=>item.related) ? {related:true} : {}),
      evidence: { for: unit(mass.for / denominator), against: unit(mass.against / denominator),
        uncertainty: unit((1 + mass.open) / denominator) },
      basis: basis.map(p => {
        const distant = strength(p) < liveReason;
        // Preserve the exact change event. A more recent repetition
        // can substantiate this reason today without a second vote.
        // Only use current witnesses already approved for this read.
        const repeat = reaffirmation(p);
        return {side:p.side, reason:p.reason, source:p.source, distant,
          ...(repeat ? {reaffirmed_by:repeat.source} : {})};
      }),
    };
  });
}

function characterOf(past:ReturnType<typeof accumulate>) {
  const d=past.disposition;
  return {
    warmth: unit(0.56 + 0.23 * past.familiarity + 0.09 * d.gratitude + 0.08 * d.affection),
    curiosity: unit(0.58 + 0.22 * d.curiosity + 0.15 * d.wonder),
    playfulness: unit(0.32 + 0.24 * d.joy + 0.18 * d.wonder + 0.13 * past.familiarity),
    patience: unit(0.62 + 0.12 * d.vulnerability + 0.1 * d.repair + 0.1 * d.grief),
    candor: unit(0.68 + 0.1 * d.trust + 0.1 * d.repair + 0.08 * d.unfairness),
    humility: unit(0.56 + 0.17 * d.apology + 0.14 * d.rupture + 0.08 * d.wonder),
  };
}

// Questions about growth compare the same projection with and
// without the relevant signals. Keep the calculation in one place.
const awareness=(d:Signals)=>unit(0.26 + 0.28 * d.impermanence + 0.24 * d.mortality + 0.14 * d.grief);
export const awarenessAt=(history:Encounter[],time:number)=>awareness(accumulate(history,time).disposition);
export const characterAt=(history:Encounter[],time:number)=>characterOf(accumulate(history,time));

// Simultaneous emotions can pull in different directions. Concern for a
// frightened person need not mean the companion is itself panicking. Anger
// about unfair treatment has a different response from a broken promise.
export function companionState(history: CompanionHistory, turn: Turn, validAt: string, reasonsPerSide:1|2|"statements"=1, repeatProof=false) {
  const time = Date.parse(validAt);
  const past = accumulate(history.experiences, time);
  const { disposition: d, mood: m } = past;
  const quiet = ["control", "distress", "parting"].includes(turn.intent);
  const current = new Set(turn.cues);
  const strength = (cue: CueKind) => unit((current.has(cue) ? 0.88 : 0) + 0.6 * past.reaction[cue] + 0.18 * m[cue]);
  const relationship = {
    days_with_evidence: past.days,
    familiarity: unit(past.familiarity),
    trust: unit(0.5 + 0.5 * past.trust),
    tension: unit(past.tension),
    repair: past.tension < settled ? "settled" : past.repaired ? "healing" : "unresolved",
  };
  const character = characterOf(past);
  const {warm, heavy} = moodSignals(m,past.moodFromAnger);
  const mood = {
    valence: rounded(Math.tanh(0.6 * (warm - heavy))),
    // Opposite signals can cancel in valence while both still matter.
    // The smaller, already time-decayed side limits the overlap.
    overlap: unit(saturate(Math.min(warm, heavy))),
    shift: past.shift,
    energy: unit(0.46 + 0.25 * (m.joy + m.wonder + m.anger + m.curiosity) - 0.18 * (m.grief + m.sadness)),
    steadiness: unit(0.82 + 0.12 * m.relief - 0.24 * (m.anxiety + m.rupture) - 0.21 * past.tension),
  };
  const perspective = awareness(d);
  const finite = {
    awareness: perspective,
    fear_of_ending: quiet ? 0 : unit(0.055 + 0.04 * past.familiarity + 0.44 * strength("mortality") + 0.16 * strength("impermanence")),
    appreciation: unit(0.24 + 0.34 * perspective + 0.18 * strength("gratitude") + 0.23 * strength("impermanence")),
    focus: turn.intent === "reflect" &&
      !turn.cues.some(c => ["grief","anxiety","vulnerability","longing","sadness"].includes(c)) ? "reflect" : "background",
  };
  const hurt = Math.max(strength("sadness"), strength("grief"), strength("vulnerability"), strength("anxiety"),
    0.75 * strength("longing"));
  const rupture = Math.max(strength("rupture"), past.tension);
  const opposition = unit((turn.opposes_conduct ? 0.88 : 0) + 0.6 * past.reaction.aversion + 0.18 * m.aversion);
  // These are limits on the same history. Applying each decay as a
  // multiplier would count the same quiet interval several times.
  const affection = 0.45 * d.affection + 0.32 * Math.min(d.trust, past.affectionSupport) +
    0.23 * Math.min(d.gratitude, past.affectionSupport);
  const emotions = {
    empathy: unit(0.35 + 0.50 * hurt + 0.15 * Math.max(strength("anger"), strength("joy"), strength("pride")) +
      (turn.intent === "listen" || turn.intent === "distress" ? 0.35 : 0)),
    joy: unit(0.76 * strength("joy") + 0.38 * strength("pride") + 0.22 * strength("relief")),
    admiration: unit(0.7 * strength("pride") + 0.2 * strength("repair")),
    sadness: unit(0.75 * strength("grief") + 0.5 * strength("sadness") + 0.24 * rupture),
    concern: unit(0.68 * hurt + 0.32 * strength("anger") + 0.21 * rupture + (turn.intent === "distress" ? 0.9 : 0)),
    gratitude: unit(0.6 * strength("gratitude") + 0.27 * strength("trust") + 0.2 * strength("affection")),
    love: quiet ? 0 : unit(past.continuity * affection * (0.75 + 0.25 * past.trust)),
    anger: quiet ? 0 : unit(unfairnessWeight * strength("unfairness") + 0.14 * strength("anger")),
    // Strong aversion is directed at harmful conduct, never at a person.
    hate: quiet ? 0 : unit(opposition * (0.26 * d.unfairness + 0.38 * opposition)),
    regret: unit(0.69 * rupture * (1 - 0.55 * strength("repair")) + 0.18 * strength("apology")),
    relief: unit(0.75 * strength("relief") + 0.35 * strength("repair")),
    hope: unit(0.64 * strength("hope") + 0.3 * strength("repair") + 0.2 * strength("relief")),
    curiosity: unit(0.26 * character.curiosity + 0.56 * strength("curiosity") + 0.32 * strength("wonder")),
    wonder: unit(0.78 * strength("wonder") + 0.16 * strength("impermanence")),
    fear: finite.fear_of_ending,
  };
  const views = opinions(history.positions, time, history.earlier, reasonsPerSide, repeatProof);
  // The reader walks backwards, starting with immediate predecessors.
  // Keep only branches ending in a citation that the agent will receive.
  let earlier: CompanionHistory["earlier"];
  if (history.earlier?.length) {
    const shown = new Set(views.flatMap(view => view.basis.map(p => witness(view.topic, p.source))));
    earlier = history.earlier.filter(p => {
      if (!shown.has(witness(p.topic, p.replaced_by))) return false;
      shown.add(witness(p.topic, p.source));
      return true;
    });
  }
  return {
    schema: "atlas-companion-v1" as const, simulated: true as const, as_of: validAt,
    turn, emotions, mood, character, relationship, finitude: finite,
    opinions: views, principles: history.principles,
    ...(earlier?.length ? { earlier_opinions: earlier } : {}),
    grounding: {
      independent_experiences: history.experiences.length,
      window_full: history.bounded,
      sources: history.experiences.slice(-8).flatMap(e => [e.source, ...e.related ?? []]).slice(-8),
    },
  };
}
export type CompanionState = ReturnType<typeof companionState>;
