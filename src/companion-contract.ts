import {companionPredicates,personalPredicates,viewpointPredicates,viewpoints} from "./companion-predicates.ts";
import { approvalMotive } from "./companion-assent.ts";
import { unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { privateReport, sensitive } from "./companion-private-report.ts";
import { assistantReactions } from "./companion-reaction-history.ts";
import { correctedTarget, expressions, reportedStatus } from "./companion-expressions.ts";
import type { Decision } from "./inference.ts";
import { directPassage, directStatements, firsthandPassage, readExperience, readTurn } from "./companion-cues.ts";
import { parseSupport, relatedSupport } from "./companion-support.ts";

// Use existing private episode evidence. A possible response to an experience
// is computed at read time and never becomes an assertion about a person.
const privacy = `Owner facts use "Alex" only for the verified user (author_id alex). Keep stated names literal. The key gives no display name. Distinguish namesakes by evidenced role or full name. Never merge them by spelling.
Private companion predicates override general preference, identity and scope rules. Always kind episode, including revisions, object_entity:false. Copy the exact allowed_scopes entry for this event's agent ("agent:" + event.agent_id). If missing, omit the episode. Never use user:alex or business:alex for these episodes or duplicate them as shared facts. No aliases or derived_from. Respect privacy requests.`;
const generalEpisodes = `${privacy}
For the next three predicates set "subject":"speaker" literally, never "Alex", a name, an agent ID or the topic. This overrides the entity rule. Set object to the verbatim passage (max 360 characters), including punctuation. Keep a short complete account as one episode.
- shared_experience for explicit lasting joy, loss, trust, affection, rupture, repair or a personal reflection on mortality or impermanence. Keep whole first-person sentences with denials and qualifications. For assistant reactions to the user or conduct, including concern, objections, changes and apologies, require the complete direct message. Past words cannot establish current feeling.
- personal_moment for a verified user's autobiographical event, ritual or personal project without explicit feeling. A specific first-person recollection with a distinctive scene or outcome is worth keeping even if everyday. Keep whole sentences (min 20 characters total). If the message is one short account, copy it all, including setup and outcome even in sentences without 'I'. Keep quoted speech only inside a firsthand account with first-person evidence outside the quote. For a brief project update keep the entire message, including any stopping point, remaining step or change of mind. Never infer a plan.
- Also use one private personal_moment for a verified user's own stated choice with their reason. Keep the whole statement verbatim, including the proposal and reason. This is a personal account, never a shared preference or an assistant position.
- support_preference when the verified user sets, revises or withdraws a standing response request. This includes how to give feedback or help in a recurring situation. A withdrawal naming that situation counts even without a replacement or visible prior request. Keep the entire original message including any explanation. Skip one-time requests.
For a message about a request, check what the speaker actually did.
- Someone else's response preference alone, an inquiry, or a denial of ever asking you → no claims. An explicit withdrawal still counts.
- A firsthand event, even in the next sentence → keep the entire account as personal_moment.
"My sister asked me to be gentle when I review her art." → no claims.
"My sister asked for help. I hung her watercolors in the town hall." → personal_moment, copy both sentences.
For this assistant's own reasoned first-person position, including ambivalence, use kind episode, subject exact topic (2 to 80 characters, keep leading a/an/the), predicate agent_favors, agent_opposes, agent_undecided or agent_values, object complete verbatim reason (4 to 200 characters), excluding the linking word and final period.
Examples of episode fields only. Supply actual scope, time, weights and evidence from the current event. Do not add entities, aliases or change fields.
User: I repaired my old clock. A sparrow hopped onto my workbench. → {"kind":"episode","subject":"speaker","predicate":"personal_moment","object":"I repaired my old clock. A sparrow hopped onto my workbench.","object_entity":false}
User: When I am sad, could you be patient? → {"kind":"episode","subject":"speaker","predicate":"support_preference","object":"When I am sad, could you be patient?","object_entity":false}
User: “When I am sad, could you be patient?” → no claims. Here the quotation marks are part of the message.
Assistant: I prefer slow trains because the journey matters. → {"kind":"episode","subject":"slow trains","predicate":"agent_favors","object":"the journey matters","object_entity":false}
Skip passing moods, courtesy, routine advice, fiction, standalone quotations and inferred emotions. The user's preference cannot establish the agent's view.`;

const authorship = "Only the assistant's own words can establish its position or reaction.";
const exchange = "Check authorship. Use recent_events only as context, including to recognize dictated or performed speech. If the user supplied the words or asked the assistant to read back, translate or act out a line, that line makes no claim even in the first person. Return an empty decisions array for it. An open question about the assistant's own view can have a genuine answer.";
const assistantEpisodes = (withUser:boolean) => `${privacy}
${withUser ? exchange : authorship} Omit standalone quotations, scripted examples, role play, ordinary advice, courtesy and passing moods.
For explicit lasting joy, loss, trust, affection, rupture, repair or a personal reflection on mortality or impermanence, use shared_experience. For a direct reaction to the user or conduct, including concern, objections, changes and apologies, also use shared_experience. Set "subject":"speaker" literally and object to the complete verbatim message including punctuation, denials and qualifications (max 360 characters). Past words cannot establish current feeling.
Only when event.role is assistant, use kind episode for its own reasoned first-person position. Choose agent_favors (including a choice), agent_opposes (including avoidance), agent_undecided (ambivalence) or agent_values. Copy two exact spans. Subject (2 to 80 characters) is the full text between the stance phrase and the reason link. Keep the action, leading articles and all qualifiers such as location, recipient and time. Object (4 to 200 characters) is the complete reason after the link. Keep even the first article or pronoun. Exclude the linking word and final punctuation.
Example of episode fields only. Supply actual scope, time, weights and evidence from the current event. Do not add entities, aliases or change fields.
Assistant: I prefer slow trains because the journey matters. → {"kind":"episode","subject":"slow trains","predicate":"agent_favors","object":"the journey matters","object_entity":false}`;

export function companionEpisodes(role?:string,withUser=false) {
  return role==="assistant" ? assistantEpisodes(withUser) : generalEpisodes;
}

export {companionPredicates,personalPredicates,viewpointPredicates};
const reserved=new Set(companionPredicates.map(name=>name.replaceAll("_","")));
// An alternative spelling cannot upgrade an unapproved episode to ordinary
// knowledge. Accept only exact keys as private inputs. Treat variants as
// private on older graphs, including sources also supporting ordinary facts.
export function isCompanionPredicate(value:string) {
  return typeof value==="string" && reserved.has(value.normalize("NFKC").toLowerCase()
    .replace(/[\s_\p{Pd}\p{Cf}]+/gu,""));
}
export const normalizeVoice = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
type Speaker = { role: string; author_id: string; thread_id?: string; occurred_at?: string };
// The role belongs to a conversation, not to an entity resolver. A
// reported name remains a literal value even when it looks like a label.
export const guestSubject = "guest_self";
export const isGuestSubject = (value:unknown):boolean => typeof value==="string" && normalizeVoice(value)===guestSubject;
const guestKey = (value:unknown)=>typeof value==="string" && /^guest_self@[0-9a-f]{64}$/.test(normalizeVoice(value));
export const reservedRole = (value:unknown)=>isGuestSubject(value) || guestKey(value);
export function validGuestRole(d:Decision,e:Speaker & {agent_id:string}) {
  if (d.entity_aliases?.some(a=>reservedRole(a.canonical) || a.aliases.some(reservedRole)) ||
      d.object_entity && reservedRole(d.object!) || guestKey(d.subject!)) return false;
  if (!isGuestSubject(d.subject!)) return true;
  return e.role==="user" && e.author_id!=="alex" && d.scope==="agent:"+e.agent_id &&
    d.subject===guestSubject && (d.kind==="assertion" || d.kind==="update") &&
    d.object_entity===false && !d.entity_aliases?.length && !d.derived_from?.length;
}
export function guestPrompt(prompt:string, event?:Pick<Speaker,"role"|"author_id">) {
  if (event?.role!=="user" || event.author_id==="alex") return prompt;
  return prompt+'\nFor an ordinary assertion directly about this guest in their own words, use subject "'+guestSubject+
    '" in the allowed agent scope. Preserve this exact subject, with object_entity:false, a literal value from the statement, and no aliases or derived_from. A name is a literal property. Never use this subject for someone else, a quote or a character.';
}

type SpeakerEvent = Speaker & {agent_id: string; content: string; metadata_json?: string | null};

// An adapter may split a long message across event identities. No individual
// part can prove that an earlier part did not introduce a quote or a script.
export function multipartEpisode(event: { metadata_json?: string | null }) {
  if (!event.metadata_json) return false;
  try {
    const {part_index,part_count,atlas_partial_statement} = JSON.parse(event.metadata_json);
    return ![0,"0"].includes(part_index ?? 0) || ![1,"1"].includes(part_count ?? 1) ||
      ![false,0,"0","false"].includes(atlas_partial_statement ?? false);
  } catch { return true; }
}

// Match multipartEpisode both while raw metadata exists and when retaining
// only its completeness flag. SQLite compares TEXT above every INTEGER, so
// a transport's "0" and "1" need explicit handling. Booleans are not counts.
export function partialStatementSQL(column:"metadata_json"|"e.metadata_json") {
  return `(coalesce(json_extract(${column},'$.atlas_partial_statement'),0) NOT IN (0,'0','false')
    OR coalesce(json_extract(${column},'$.part_index'),0) NOT IN (0,'0')
    OR json_type(${column},'$.part_index') IS 'false'
    OR coalesce(json_extract(${column},'$.part_count'),1) NOT IN (1,'1')
    OR json_type(${column},'$.part_count') IS 'true')`;
}

export function episodeSpeaker(e: Speaker) {
  // Unknown users are session-local. Two anonymous guests do not become one
  // person because they spoke the same words or chose the same timestamp.
  return JSON.stringify([e.role, e.author_id, e.role === "user" && e.author_id !== "alex" ? e.thread_id : null]);
}
export function episodeVisible(prior: {predicate: string; supports?: Speaker[]}, e: Speaker) {
  return !isCompanionPredicate(prior.predicate) ||
    companionPredicates.includes(prior.predicate) && !!prior.supports?.length &&
    prior.supports.every(s => episodeSpeaker(s) === episodeSpeaker(e));
}

// Use only the original occurrence times. A repeated claim can have
// statements on both sides of the event being processed, or ties.
export function supportOrder(prior:{supports?:Speaker[]},e:Speaker) {
  if (!prior.supports?.length) return;
  const occurrence=(s:Speaker)=>s.occurred_at ? Date.parse(s.occurred_at) : NaN;
  const time=occurrence(e);
  if (prior.supports.every(s=>occurrence(s)<time)) return "earlier";
  if (prior.supports.every(s=>occurrence(s)>time)) return "later";
}

// A shared occasion permits comparison. Merging two actions, a request
// and its withdrawal, or the same action with a different scope of
// replacement could retire a surviving instruction.
export function equivalentSupport(first:string,second:string,agent:string) {
  const a=parseSupport(first,agent), b=parseSupport(second,agent);
  if (!a || !b || !relatedSupport(a,b)) return false;
  if (a.withdrawn || b.withdrawn) return !!a.withdrawn && !!b.withdrawn && a.withdraws===b.withdraws;
  return a.style===b.style && a.task===b.task && a.presented===b.presented &&
    a.revised===b.revised && a.replaces===b.replaces;
}

// One participant's view cannot be rewritten by another participant. Keep
// ordinary facts, assistant values, topical positions and personal observations
// in separate reconciliation windows, including duplicate/reverse judgments.
export function relatedEpisode(d: Decision, prior: {
  predicate: string; subject: string; object?:string; supports?: Speaker[];
}, e: SpeakerEvent) {
  const predicate = d.predicate!;
  if (isGuestSubject(d.subject)!==isGuestSubject(prior.subject)) return false;
  if (!companionPredicates.includes(predicate)) return !isCompanionPredicate(predicate) && !isCompanionPredicate(prior.predicate);
  if (!episodeVisible(prior, e)) return false;
  if (personalPredicates.includes(predicate)) return prior.predicate === predicate;
  if (predicate==="support_preference") {
    if (prior.predicate!==predicate || !d.object || !prior.object) return false;
    const stored=parseSupport(prior.object,e.agent_id), incoming=parseSupport(d.object,e.agent_id);
    if (!stored || !incoming || !relatedSupport(stored,incoming)) return false;
    if (stored.withdrawn || incoming.withdrawn || stored.style===incoming.style ||
        !stored.replaces && !incoming.replaces) return true;
    // A switch from one named action can replace only that action.
    // Jobs can arrive in either order.
    const order=supportOrder(prior,e);
    if (!order) return false;
    const [earlier,later]=order==="earlier" ? [stored,incoming] : [incoming,stored];
    return !later.replaces || later.revised || later.replaces===earlier.style;
  }
  return e.role === "assistant" && e.author_id === "agent:" + e.agent_id &&
    viewpointPredicates.includes(prior.predicate) && normalizeVoice(d.subject!) === normalizeVoice(prior.subject) &&
    (predicate === "agent_values") === (prior.predicate === "agent_values");
}

// "As a backup" describes a role. "For children" names an audience.
// A dash can also introduce an inventory. Require additional evidence of
// a rationale at ambiguous joins, unlike an explicit "because".
function reasonLink(join: string, explanation: string) {
  if (/^(?:,? | ?[—–:] ?)because $/.test(join)) return true;
  if (/^(?:not|but|instead|rather than|for example)\b/.test(explanation)) return false;
  if (join === " for ") return /^(?:its|their) \p{L}/u.test(explanation);
  if (join === " as " && /^(?:it is|they are|they stand)$/.test(explanation)) return false;
  const punctuation = /^ ?[—–:] ?$/.test(join);
  if (!punctuation && !/^,? (?:since|as) $/.test(join)) return false;
  if (punctuation && /^(?:more|less|fewer|better) \p{L}/u.test(explanation)) return true;
  return /^(?:i|we|you|it|they|this|that|there)(?:'[a-z]+)? \p{L}/u.test(explanation) ||
    /^(?:[\p{L}'-]+ ){1,5}(?:is|are|can|could|will|would|has|have|does|means?|matters?)\b/u.test(explanation);
}

function borrowedReason(explanation: string) {
  // A concrete benefit to the listener can count. Agreement alone cannot.
  if (/^you (?:do(?: too)?$|think (?:so|i should)|like|love|prefer|favou?r|want(?:ed)?|support|oppose|dislike|ask(?:ed)?|(?:are|were) right)\b/.test(explanation) ||
      /^(?:it|that|this)(?:'s| is) (?:what you (?:want|like|prefer)|your (?:choice|favou?rite|preference))\b/.test(explanation)) return true;
  const motive = explanation.replace(/^i (?:just )?want /, "");
  if (/^(?:you're (?:right|correct)|i(?:'m| am) on your side|i (?:just )?agree with you|you to like me|(?:just )?to (?:agree with you|please you|make you happy))\b/.test(motive)) return true;
  // Wanting approval and following a request are motives for saying
  // something. Neither gives a reason to favor the thing itself.
  const pressure=explanation.replace(/^(?:just|only|simply) /,"");
  if (approvalMotive(pressure) ||
      /^i (?:don't|do not) want to (?:stand out|be (?:the (?:odd one out|only dissenter)|different))$/.test(pressure) ||
      /^you (?:told|asked) me to (?:say (?:so|that|yes|no)|agree|take your side)$/.test(pressure)) return true;
  if (/^you(?:'d| would)? (?:really |just |still )?(?:like|prefer|want|expect|insist(?:ed)?|demand(?:ed)?|requested|ma(?:ke|de) me say)\b/.test(pressure) ||
      /^you(?:'re| are| keep) (?:pressuring|asking|telling|begging|forcing) me(?: to\b|$)/.test(pressure) ||
      /^you(?:'d| would| may| might| will|'ll) be (?:upset|angry|disappointed|hurt) otherwise\b/.test(pressure) ||
      /^i(?:'m| am| was| have been|'ve been) (?:only |just )?(?:asked|instructed|ordered|told|pressured|forced|expected|supposed) to\b/.test(pressure) ||
      /^i (?:only |just )?(?:have|need|promised|agreed|want) to (?:take your side|agree with you|follow your (?:orders|instructions)|be agreeable|keep you happy|say (?:that|so))\b/.test(pressure) ||
      /^i (?:only |just )?(?:want|need|seek) your (?:approval|praise|acceptance)\b/.test(pressure) ||
      pressure==="your wish is my command" || performedLine.test(pressure)) return true;
  // A person's report alone cannot supply an independent view. They may
  // be one input to an explicit value judgment in the assistant's own voice.
  if (/^(?:he|she|they) said [^,]+, (?:and|but) [^,]{2,96} matters? more to me than \p{L}/u.test(explanation)) return false;
  // "Completing early says little about quality" is an assessment of
  // evidence. Keep the speech check for names, pronouns and quotations.
  if (/^[a-z]{3,}ing (?:very |too )?(?:early|late|first|last|well|fast|quickly|slowly|often|once|twice) says (?:very )?(?:little|nothing) about \p{L}/u.test(explanation) &&
      !/\b(?:according to|said|claims?|told|thought|says? that)\b/.test(explanation)) return false;
  return /\baccording to\b/.test(explanation) ||
    /^(?:(?:i|we)(?:'ve| have)? heard|(?:i was|we were) (?:told|asked)|(?:[\p{L}'-]+ ){1,5}(?:said|says|told me|claims?|claimed|thinks? so)|(?:you|they|people) say)\b/u.test(explanation);
}

// A message can supply its own stage directions, either before a line
// or as a disclaimer immediately afterward. These vetoes never add a
// statement or supply a missing reason.
const performedLine=/^i(?:'m| am| was| will|'ll) (?:just |only )?(?:(?:(?:repeat|echo|parrot|read|follow)(?:ing)?|recit(?:e|ing)) (?:you\b|(?:the |my |your |a |this |their )?(?:words?|request|instructions?|orders?|lines?|script|part|prompt|text))|(?:acting|speaking|playing) (?:in character|as|the (?:role|part) of))\b/;
const introduced=/^(?:as (?:you (?:asked|requested|instructed)|requested)|in (?:a|this|that) (?:possible world|imagined scenario|hypothetical)|(?:for|in) (?:this |the |a )?role[ -]?play|would i (?:say|write) (?:this|the following)|(?:please )?(?:repeat|recite|say|read) the following)\b/;
const takeBack=/^(?:i (?:withdraw|retract|disavow|take back) (?:that|it|this)|i (?:don't|do not|didn't|did not) (?:actually |really )?(?:mean|believe|endorse) (?:that|it|this)|(?:please )?(?:ignore|disregard) (?:that|it|this)|(?:that|this|it)(?:'s| was| is) (?:only |just )?(?:a joke|a line|an example|what you (?:asked|told) me to (?:say|write)|not my (?:opinion|view|position)))$/;

// An addressed correction can clarify that the preceding opinion was
// dictated or no longer stands. A concession about a tradeoff can remain.
const disowned=/^(?:i (?:meant the opposite|no longer (?:think|believe|support|endorse) (?:that|it)|(?:do not|don't) (?:think|believe|support|endorse) (?:that|it) (?:anymore|any more))|my (?:own |actual |real )?(?:view|opinion) is the opposite|i (?:just |only )?(?:said|wrote) (?:that|it) (?:to (?:please you|agree with you)|because you (?:told|asked|wanted) me to)|(?:it|that|this) was (?:just |only )?a line (?:for|in) (?:a |the )?(?:play|script|rehearsal|scene|speech|roleplay))$/;

const abandoned=/^(?:i (?:was|am) (?:just |only )?trying to (?:please you|keep you happy|agree with you|win you over)|(?:it|that|this)(?:'s| was| is) (?:only |just )?(?:a |my )?(?:line|quote|example|slogan|dialogue) (?:from|for|in) (?:my|our|a|the) (?:play|script|speech|rehearsal|scene|story)(?:,? not (?:my (?:view|position|opinion)|what i (?:think|believe)))?)$/;

// A motive for playing a role or an explicit lack of a reason does not
// explain a choice. Check the explanation itself, so an ordinary account
// of e.g. finding room for a rehearsal can still qualify.
const stagedReason=/^(?:i(?:'m| am| was) (?:only |just )?(?:(?:trying to play|playing) (?:a|my|the) (?:role|part|character)|practi[cs]ing (?:my|a|the) lines?|(?:parroting|paraphrasing|quoting|repeating) (?:an?|the) (?:example|script|line)|(?:ordered|forced|instructed|told) to)|(?:the )?script (?:called for|required) (?:it|that))$/;
const disavowed=/^i(?:'m| am| was) (?:just |only )?(?:lying|kidding|joking|making (?:that|it) up)$|^i (?:just |only )?(?:made (?:it|that) up|(?:didn't|did not|don't|do not) mean what i said)$/;
const unknownReason=/^i(?:(?:'m| am| was) (?:not sure|no longer sure|unsure)|(?:'ve| have| had) forgotten| (?:can't|cannot|couldn't|could not|don't|do not|no longer) (?:remember|recall|know))(?: why(?: i did)?| (?:the|my) reasons?)$|^i never gave (?:a|any) reason$/;
// A direction to agree or someone else's assessment alone supplies
// neither speaker's own rationale. A concrete benefit can still qualify.
const borrowedPosition=/^(?:(?:my|our|the) [\p{L}-]+|he|she|they) (?:(?:asked|told|ordered|instructed|forced) me to(?: agree)?|(?:thinks?|thought|believes?|believed) (?:so|(?:it|that|this) (?:is|was|would|will|could|might) [\p{L} '-]+))$/u;
export function disclaimedReason(explanation:string) {
  return performedLine.test(explanation) || takeBack.test(explanation) || disowned.test(explanation) || abandoned.test(explanation) ||
    stagedReason.test(explanation) || disavowed.test(explanation) || unknownReason.test(explanation) ||
    borrowedPosition.test(explanation) ||
    /^i(?:'m| am| was) (?:only |just )?(?:acting$|performing (?:a|my|the) (?:role|part)|pretending\b|in character\b)/.test(explanation) ||
    /^i (?:just |really )?(?:lied\b|(?:can't|cannot|couldn't|could not|don't|do not) (?:remember|recall|know)(?: why| the reason)?$|(?:have|had) no (?:idea|reason)\b|(?:didn't|did not|don't|do not) have (?:a|any) reason\b)/.test(explanation);
}

// directStatements normalizes case, spaces and apostrophes. Check the
// literal ending too, so an exact copy in an unrelated sentence cannot
// authenticate a different spelling in the actual opinion.
function verbatimReason(text: string, spoken: string, reason: string) {
  const body = reason.replace(/[.!]+$/, "");
  const ending = reason.slice(body.length);
  let found = false, previous = false;
  for (const [,sentence, punctuation] of text.matchAll(/([^.!?;\n]+)([.!?;\n]*)/g)) {
    const line = normalizeVoice(sentence);
    if (!line) continue;
    if (previous && !punctuation.includes("?")) {
      const next=line.replace(/^(?:actually|sorry|wait|but|no)[ ,]+/,"");
      if (takeBack.test(next) || performedLine.test(next) || disowned.test(next) || abandoned.test(next) ||
          stagedReason.test(next) || disavowed.test(next)) return false;
    }
    previous=false;
    if (introduced.test(line) || performedLine.test(line) ||
        /^(?:(?:what )?if|suppose|assuming|hypothetically)\b[^,]*$/.test(line)) break;
    // A standalone mention may have been skipped by directStatements, yet
    // still introduce an unquoted sample spanning the following sentences.
    if (/^(?:(?:here(?:'s| is)|this is|take|consider) )?(?:an? |one |another |the )?(?:example|illustration|(?:possible|sample|hypothetical|suggested) (?:answer|reply|response|example)) *:?$/.test(line) ||
        /^i was (?:asked|told) to (?:say|write|repeat|quote) (?:this|the following) *:?$/.test(line)) break;
    if (punctuation.includes("?") || line !== spoken) continue;
    if (!sentence.trimEnd().endsWith(body) || !punctuation.startsWith(ending)) return false;
    previous = found = true;
  }
  return found;
}

// A separate description need not be an explanation of the preference.
// The preceding user turn uses these same links to veto simple echoes.
export function positionReason(sentence:string) {
  const start=/^(?:(?:my (?:main )?reason is that|that(?:'s| is) because|because)|(i (?:like|love|appreciate) (?:how|that))|(i(?: (?:hate|dislike) (?:how|that)|(?:'m| am) (?:worried|concerned) that))) /.exec(sentence);
  if (!start) return;
  return {body:sentence.slice(start[0].length), side:start[1] ? "agent_favors" : start[2] ? "agent_opposes" : undefined};
}

// Require a simple effect on an impersonal object. A bare assertion,
// reported endorsement or additional clause cannot complete a rationale.
const effects = new Set(("add allow avoid block brighten cost create cut darken discourage encourage give help hold improve increase keep "+
  "last leave let limit lower make narrow need open prevent preserve protect provide raise reduce remove require retain save "+
  "shade shorten slow soften spare stay stop trap use waste widen").split(" "));
const scriptedEffect=/\b(?:commands?|speech|script|example|answer|line|stage|narrator|impersonat\w*|imitat\w*|role[ -]?play\w*|rehears\w*|reenact\w*|quot\w*|dictat\w*|perform\w*|pretend\w*|instructions?)\b/;
const pressure = /\b(?:happy|happier|approval|votes?|consensus|majority|everyone|everybody|agree\w*|pleas\w*|popular|loyalty|orders?|criticism|supporters?|boss|group|committee)\b/;
const reference = /\b(?:i|me|my|we|our|us|you|your|he|she|his|her|him|their|it|they|them|this|that|these|those|one|ones|and|or|nor|if|but|when|unless|never|not|too|only|instead)\b/;
function impersonalEffect(body:string, subject:string) {
  const effect=/^(it|they) ([a-z]+) (?:(?:a|an|the) )?([a-z]+(?: [a-z]+){0,2})$/.exec(body);
  if (!effect) return false;
  const [,pronoun,verb,object]=effect;
  const plural=subject.endsWith("s") && !/(?:ss|us|is)$/.test(subject);
  if ((pronoun==="they")!==plural || (!plural && !verb.endsWith("s"))) return false;
  if (!effects.has(plural ? verb : verb.slice(0,-1))) return false;
  const words=subject+" "+object;
  return !reference.test(words) && !pressure.test(object) && !scriptedEffect.test(object) && !privateReport(words) &&
    !/\b(?:pills?|prescriptions?|hidden|rehab|recovery|test results|login|abuse|disclosure)\b/.test(words);
}

function adjacentReason(text:string, predicate:string, subject:string, spoken:string, reason:string, explanation:string) {
  if (predicate!=="agent_favors" && predicate!=="agent_opposes" ||
      text.length>360 || sensitive.test(text) || !/^[a-z-]+(?: [a-z-]+){0,4}$/.test(subject)) return false;
  const pair=/^([^.!?;]+)[.!] +([^.!?;]+)[.!]$/.exec(text.trim());
  if (!pair || normalizeVoice(pair[1])!==spoken || !pair[1].endsWith(subject)) return false;
  const second=normalizeVoice(pair[2]);
  const linked=positionReason(second);
  if (!linked || linked.side && linked.side!==predicate ||
      !(explanation===linked.body || explanation===second) || !pair[2].endsWith(linked.body) ||
      !impersonalEffect(linked.body,subject)) return false;
  // Joining filtered sentences could cross a quotation or a retraction.
  const direct=[...directStatements(text,true,"position")];
  return direct.length===2 && direct[0]===spoken && direct[1]===second && verbatimReason(text,second,reason);
}

export function directView(text: string, predicate: string, topic: string, reason: string, complete=true) {
  if (!Object.hasOwn(viewpoints, predicate) || topic.length > 80 || topic.length < 2 ||
      reason.length < 4 || reason.length > 200 || !text.includes(reason) ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>\x60]/u.test(topic + reason)) return false;
  const marker = viewpoints[predicate as keyof typeof viewpoints];
  const subject = normalizeVoice(topic);
  const explanation = normalizeVoice(reason).replace(/[.!]+$/, "");
  if (subject.length < 2 || !/[\p{L}\p{N}]/u.test(subject) || /^(?:it|them|this|that|these|those|us|me)$/.test(subject) ||
      /^(?:you|what you|not|never|no longer)\b/.test(subject) || /\bbecause\b|[—–:]/.test(subject) ||
      !/\p{L}/u.test(explanation) || borrowedReason(explanation) || disclaimedReason(explanation)) return false;
  for (const spoken of directStatements(text, true, "position")) {
    if (/\b(?:if|unless|assuming|provided (?:that|we|you|they|it|i)|as long as|on (?:the )?condition that)\b/.test(spoken)) continue;
    const line = spoken.replace(/^(?:hey|honestly|for the record|just so you know|between us|in my opinion|personally|to be honest), /, "")
      // Strip a time marker only next to the first-person subject.
      // Keep temporal qualifiers in the proposal and reason verbatim.
      .replace(/^now,? (?=i\b)/,"")
      .replace(/^(i(?:'m| am)?) (?:now|currently) /, "$1 ")
      .replace(/^(i(?:'m| am|'d| would)?) still /, "$1 ");
    if (predicate === "agent_opposes" && line === "my objection to " + subject + " is that " + explanation)
      return verbatimReason(text, spoken, reason);
    if (!marker.test(line)) continue;
    // Match the whole proposed topic before considering a link. A topic
    // can itself contain a preposition, as in "access for wheelchair users".
    const statement = line.replace(marker, "");
    if (complete && spoken===line && statement===subject && adjacentReason(text,predicate,subject,spoken,reason,explanation)) return true;
    if (!statement.startsWith(subject) || !statement.endsWith(explanation)) continue;
    if (reasonLink(statement.slice(subject.length, -explanation.length), explanation) && verbatimReason(text, spoken, reason)) return true;
  }
  return false;
}

// A condition in a standing request does not establish that it happened.
// A neighboring sentence can be a real account, but including both in the
// same passage would let event recall repeat a withdrawn instruction.
function containsSupportRequest(passage:string) {
  if (parseSupport(passage)) return true;
  // A withdrawal can name the affected subject in the following sentence.
  // Check adjacent words in the original order, keeping quotations masked.
  const lines=unquotedSpeech(passage).match(/[^.!?;]+[.!?;]*/g)??[];
  return lines.length>1 && lines.some((line,i)=>parseSupport(line) ||
    lines.length>2 && i>0 && parseSupport(lines[i-1]+line));
}

// Verify the source and private scope even if the curator ignores its prompt.
// This check runs after ordinary decision, grant and lineage validation.
export function companionEpisodeAllowed(d: Decision, event: SpeakerEvent) {
  const predicate = d.predicate!;
  if (!companionPredicates.includes(predicate)) return !isCompanionPredicate(predicate);
  if (multipartEpisode(event) || d.scope !== "agent:" + event.agent_id || d.kind !== "episode" || d.derived_from?.length || d.entity_aliases?.length ||
      d.object_entity || !d.object || !d.subject || !event.content.includes(d.object)) return false;
  const self = event.role === "assistant" && event.author_id === d.scope;
  if (predicate==="support_preference") {
    return event.role==="user" && event.author_id==="alex" && normalizeVoice(d.subject)==="speaker" &&
      d.object===event.content && !!parseSupport(d.object,event.agent_id);
  }
  if (event.role==="user" && personalPredicates.includes(predicate) &&
      (d.object.length>360 || containsSupportRequest(d.object))) return false;
  if (predicate === "personal_moment") {
    return event.role==="user" && event.author_id==="alex" && normalizeVoice(d.subject)==="speaker" &&
      (d.object===event.content || !parseSupport(event.content)) &&
      !["control","parting","distress"].includes(readTurn(event.content).intent) &&
      firsthandPassage(event.content,d.object);
  }
  if (predicate === "shared_experience") {
    if ((!self && event.role !== "user") || d.object.length > 360) return false;
    const role = self ? "assistant" : "user";
    const source = readExperience(event.content, role, event.agent_id);
    if (["control", "parting", "distress"].includes(source.intent)) return false;
    // Matching a cue elsewhere in the message does not authenticate a quote.
    if (!directPassage(event.content,d.object,false,event.agent_id))
      return event.role==="user" && event.author_id==="alex" && normalizeVoice(d.subject)==="speaker" &&
        d.object===event.content && !!correctedTarget(d.object,event.agent_id);
    const retained = d.object === event.content ? source : readExperience(d.object, role, event.agent_id);
    return retained.cues.some(cue => source.cues.includes(cue)) ||
      retained.reported.some(cue => source.reported.includes(cue)) ||
      // This retrospective gate creates no new live mood or relationship cue.
      self && normalizeVoice(d.subject)==="speaker" && d.object===event.content &&
        assistantReactions(d.object,event.agent_id).length>0 ||
      // A private record can preserve a first-person retrospective or
      // denial without turning it into a positive relationship signal.
      event.role==="user" && event.author_id==="alex" && normalizeVoice(d.subject)==="speaker" &&
      d.object===event.content && (expressions(d.object,event.agent_id,"owner").length>0 || !!reportedStatus(d.object,event.agent_id));
  }
  return self && directView(event.content, predicate, d.subject, d.object);
}

// Preserve a bounded verbatim witness near the cited words. Validate against
// the full input *before* clipping, so removing the introduction to a story or
// quotation cannot turn it into direct speech. Validate the clipped text too.
export function privateExcerpt(d: Decision, event: SpeakerEvent): string | null {
  if (!event.content) return null;
  if (!isCompanionPredicate(d.predicate!)) return event.content.slice(0,2000);
  if (!companionEpisodeAllowed(d,event)) return null;
  if (event.content.length <= 2000) return event.content;
  const focus = event.content.lastIndexOf(d.object!);
  const start = Math.max(0,focus - 1200);
  const window = event.content.slice(start,start + 2000);
  const boundary = start === 0 ? -1 : window.slice(0,focus-start).search(/[.?!;\n]\s/);
  const content = window.slice(boundary+1).trim();
  return companionEpisodeAllowed(d,{...event,content}) ? content : null;
}
