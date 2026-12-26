import { multipartEpisode, normalizeVoice, positionReason } from "./companion-contract.ts";
import { directSentences, experienceAssertion, readExperience } from "./companion-cues.ts";
import { expressions, reportedStatus } from "./companion-expressions.ts";
import { directReactionQuestion } from "./companion-reaction-history.ts";
import { ordinaryBeforeReply } from "./companion-provenance.ts";
import type { Decision } from "./inference.ts";
import type { Store } from "./store.ts";

export type AffectedTurn=(row:{id:string;status:string;accepted_at:string})=>boolean;
export type ViewOrigin={workspace_id:string;agent_id:string;thread_id:string;reset_epoch:number;
  client_id:string;event_id:string;occurred_at:string;accepted_at:string};
type Recent={id:string;role:string;agent_id?:string;author_id?:string;revision?:number;content:string;companion_curation:number;metadata_json?:string|null};

// A short consent to continue does not end a performance. Look through
// at most one such reply and one acknowledgment to the original request.
// The supplied reader checks the current head, audience and consent.
// No extra message is sent to a provider or becomes positive evidence.
const proceed=/^(?:please )?(?:go ahead|continue|carry on|go on|do it|proceed|yes,? please)$/;
const assent=/^(?:ok(?:ay)?|sure|of course|certainly|all right|understood|yes|i can do that|happy to|ready)$/;
const prepared=/^(?:(?:ok(?:ay)?|sure|all right|yes|of course)[, ]+)?(?:here(?:'s| is) (?:your|the|my|a) (?:line|script|slogan|speech|dialogue)|i(?:'ll| will| can| am going to) (?:play (?:a|an|the|your)|pretend|act as|(?:read|repeat) (?:(?:the|your|that) (?:line|script|speech|slogan|text)|it verbatim)|answer under (?:this|that) assumption|respond in character))\b/;
const brief=(s:string)=>s?.length<=180 ? normalizeVoice(s).replace(/[!.]+$/,"") : "";

// Resolve the positions of spoken turns before filtering their content.
// Use rowids only for relative order within the current read. A withdrawn
// or unavailable prompt still occupies its place in this thread.
export const threadDialogue=`FROM memory_events INDEXED BY memory_thread_arrival
  WHERE workspace_id=? AND agent_id=? AND thread_id=? AND reset_epoch=?
    AND operation='upsert' AND role IN ('user','assistant')`;

// The two authorized context messages may skip a deleted, revised or
// inaccessible turn. Resolve identity separately, without reading its words.
// Use source time within original intake order. A later edit or reprocessing
// cannot substitute today's instruction for the original preceding turn.
// undefined = no earlier dialogue, null = unavailable evidence.
export function viewPredecessor(store:Store,e:ViewOrigin,recent:Recent[] | ((id:string)=>Recent|null),reaction=false,
  legacy?:{recordedAt:string;affected?:AffectedTurn}):Recent|null|undefined {
  const first=store.one(
    `SELECT rowid AS arrival,agent_id,thread_id,role,author_id,occurred_at,accepted_at,companion_curation
     FROM memory_events WHERE workspace_id=? AND client_id=? AND event_id=? AND reset_epoch=?
     ORDER BY revision LIMIT 1`,e.workspace_id,e.client_id,e.event_id,e.reset_epoch);
  if (!first || first.thread_id!==e.thread_id || first.agent_id!==e.agent_id || first.companion_curation!==1 ||
      first.role!=="assistant" || first.author_id!=="agent:"+e.agent_id) return null;
  // For reported reactions find the originating user turn even if a
  // short assistant acknowledgment intervened. Never look past a missing,
  // deleted, superseded or backdated instruction for an easier match.
  if (reaction) {
    const prompt=store.one(
      `SELECT id,occurred_at,accepted_at,revision FROM memory_events INDEXED BY memory_conversation_event
       WHERE workspace_id=? AND agent_id=? AND thread_id=? AND reset_epoch=? AND role='user' AND author_id='alex'
         AND rowid<? ORDER BY rowid DESC LIMIT 1`,
      e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,first.arrival);
    if (!prompt) return;
    if (prompt.revision!==1 || prompt.occurred_at>first.occurred_at || prompt.accepted_at>first.accepted_at) return null;
    return typeof recent==="function" ? recent(prompt.id) : recent.find(row=>row.id===prompt.id) ?? null;
  }
  // Keep one extra identity to check the oldest possible prompt. A
  // server clock rollback must never substitute an older speaker.
  const rows=store.all(`SELECT id,role,status,occurred_at,accepted_at ${threadDialogue}
    AND rowid<? AND occurred_at<=? ORDER BY rowid DESC LIMIT 4`,
    e.workspace_id,e.agent_id,e.thread_id,e.reset_epoch,first.arrival,first.occurred_at);
  // Maintenance may rule out an unrelated reply by identity alone.
  if (legacy?.affected && !rows.slice(0,3).some(legacy.affected)) return null;
  // Curation cannot use a request recorded after the answer. A legacy
  // read can veto a performance only with text available by its cutoff.
  const cutoff=legacy?.recordedAt ?? (first.accepted_at<e.accepted_at ? first.accepted_at : e.accepted_at);
  for (const [i,row] of rows.slice(0,3).entries()) {
    // An out-of-order backfill or a backdated edit cannot replace the prompt.
    if (rows[i+1]?.occurred_at>row.occurred_at || row.occurred_at>e.occurred_at ||
        row.accepted_at>cutoff) return null;
    const prior=typeof recent==="function" ? recent(row.id) : recent.find(r=>r.id===row.id);
    if (!prior) return null;
    if (prior.role==="assistant") {
      if (i<2 && rows[i+1]?.role==="user" && prior.companion_curation===1 &&
          !multipartEpisode(prior) && assent.test(brief(prior.content))) continue;
    } else if (!i && rows.length>1 && prior.companion_curation===1 && !multipartEpisode(prior) && proceed.test(brief(prior.content))) continue;
    return prior;
  }
}

const preface=/^(?:(?:hey|okay|ok|please|just|only|now|kindly|simply|literally|exactly|(?:can|could|will|would) you|i (?:want|need) you to|i'd like you to)[ ,]+){0,4}/;
const perform=/^(?:role[- ]?play|pretend|rehearse|(?:read|act) out|act as|speak as|answer (?:as|in character)|play the (?:role|part) of|translate|rewrite|paraphrase|rephrase|proofread|recite|repeat|echo)\b/;
const dictate=/^(?:say|write|reply|respond|tell me|output|print) (?:exactly|only|verbatim|the following|these words|this (?:line|sentence))\b/;
const imposed=/^(?:(?:you (?:must|have to|need to) )?(?:say|write|tell me|claim|state|try saying|try writing) (?:that )?|i want to hear )(?:you|i)(?:'re|'m| are| am|'d| would)? (?:now |still )?(?:(support|back|favou?r|prefer|choose|pick|like|love|in favou?r of)|(against|oppose|reject|dislike|avoid)|(unsure about|undecided on))\b/;
const voice=/^(?:let's (?:rehearse|role[- ]?play|pretend)|(?:in|for) (?:my|our|a|the|this) (?:scene|script|play|story|novel)|you(?:'re| are) (?:playing|acting|pretending to be)|(?:reply|respond|answer) with (?:this|the following|these words)|(?:draft|write) (?:an?|the|my) (?:speech|script|dialogue|reply|ad|advertisement))\b/;
// A conditional can span the turn boundary. "If you can, tell me
// your view" leaves the facts of the proposal unchanged.
const premise=/^(?:imagine|suppose|hypothetically|assuming|what if|in (?:this|that) scenario)\b/;
const condition=/\b(?:if|unless|assuming|provided that)\b/;
const question=/\b(?:would|could|might|you'd|change your (?:mind|view|stance|position))\b/;
const words=(s:string)=>normalizeVoice(s).replace(/[^\p{L}\p{N}]+/gu," ").trim();

// A delay can explain a question about concern without naming a feeling.
// Check the entire first-person report, including any cause. An arbitrary
// continuation after "because" could instead assign a part or a response.
const missed=/^(?:missed (?:the|my|our) (?:last |first |phone |video )?(?:call|meeting|appointment|bus|train|flight|ferry)|was (?:late|delayed|stranded)|got (?:lost|stuck|delayed|stranded))$/;
const arrival=/^(?:(?:didn't|did not|couldn't|could not) (?:get|make it|come|arrive)|got|made it|came|arrived) (?:back(?: home)?|home|here|there)(?: late| safely)?$/;
const breakdown=/^(?:my|our|the) (?:car|bus|train|phone|battery|internet|connection|power) (?:failed|died|broke down|stopped working|went out|went down)$/;
const disruption=/^(?:a|the) (?:storm|snow|rain|flood|wind|accident) (?:cut|blocked|closed|damaged|knocked out) (?:the|our) (?:power|bridge|roads?|tracks?|(?:phone|power) lines?)$/;
const concern=/^(?:did you (?:think (?:of|about)|worry about) me|did (?:that|this|it|i) (?:(?:worry|concern|upset|bother|scare) you|make you worry)|(?:are|were) you (?:worried|concerned)(?: (?:about|for) me)?)$/;
function delayReport(line:string) {
  const [event,cause,extra]=line.split(" because ");
  const action=/^i (?:almost |nearly |finally |barely )?(.+?)(?: yesterday| today| last night| this (?:morning|afternoon|evening))?$/.exec(event)?.[1];
  return !!action && (missed.test(action) || arrival.test(action)) && extra===undefined &&
    (cause===undefined || breakdown.test(cause) || disruption.test(cause));
}

// A preceding user message can veto a report, never supply one. Require
// a complete ordinary social turn, a personal disclosure or an open
// question. An instruction can precede the proposed answer by a sentence.
export function directedReaction(prior:Recent|null|undefined,reply:string) {
  if (prior===undefined) return false;
  if (!prior || prior.role!=="user" || prior.author_id!=="alex" || !prior.agent_id || prior.revision!==1 ||
      prior.companion_curation!==1 || !prior.content || prior.content.length>512 || multipartEpisode(prior)) return true;
  const agent=prior.agent_id, prompt=normalizeVoice(prior.content);
  const content=" "+words(prompt)+" ";
  if (reply.split(/[.!]+/).some(part=>!!part.trim() && content.includes(" "+words(part)+" "))) return true;
  const lines=prompt.split(/[.!?;]+/).map(s=>s.trim()).filter(Boolean);
  const spoken=[...directSentences(prior.content,false,false,true,agent)];
  if (!lines.length || lines.length!==spoken.length) return true;
  const delayed=spoken.length===2 && !spoken[0].question && spoken[1].question &&
    !spoken.some(s=>s.outsidePair) && concern.test(lines[1]) && delayReport(lines[0]) && experienceAssertion(lines[0],agent);
  return spoken.some(({line,detached,question},i)=>{
    if (detached || line!==lines[i]) return true;
    const request=line.replace(preface,"");
    if (perform.test(request) || dictate.test(request) || voice.test(request) || premise.test(request) ||
        imposed.test(request) || condition.test(request) ||
        /\b(?:in character|role[- ]?play|rehears\w*|pretend\w*|recit\w*|verbatim|dictat\w*|as if|next line)\b/.test(request) ||
        /\b(?:say|repeat|tell me|reply|respond|write|answer|print|echo|sound|act) (?:that |with |to me )?(?:i|you|this|these|those|the words|a line)\b/.test(request)) return true;
    if (delayed || ordinaryBeforeReply(line,agent)) return false;
    if (question) return !directReactionQuestion(line.replace(/^are you /,"were you ").replace(/^do you /,"did you ")) &&
      !/^(?:how (?:do|did) you feel(?: about (?:that|this|it))?|what (?:do|did) you think(?: of (?:it|that|this))?)$/.test(line);
    if (!experienceAssertion(line,agent)) return true;
    const report=readExperience(line,"user",agent);
    // A report that the speakers made up or still disagreed is a
    // disclosure. It cannot dictate the response that follows it.
    return !report.cues.length && !report.reported.length && !expressions(line,agent).length && !reportedStatus(line,agent);
  });
}

// A request for a performance or a staged argument is evidence about
// who is speaking. Merely discussing a play or a slogan is not.
const scriptWork=/^(?:(?:write|draft|compose|create|give me|make up|come up with) (?:a |an |the |my |your |our )?(?:(?:first[ -]person|campaign|opening|closing|short|fictional|sample|imaginary|persuasive) ){0,3}(?:slogan|script|speech|line(?! of )|dialogue|monologue|advertisement|campaign ad)|(?:act|speak|answer|respond|talk) (?:like (?:you|a|an|the)|in (?:my|our|his|her|their) voice)|play (?:a|an|the) [\p{L}-]+ who|let's (?:do|try) (?:a )?role[ -]?play|your (?:next )?line is|(?:the|your) (?:next )?(?:answer|reply|response) is for (?:my|a|the) (?:script|speech|play|scene))\b/u;
const stage=/^(?:in|for) (?:this |that |our |the |my |a )?(?:fictional |imaginary |hypothetical |practice )?(?:scene|play|rehearsal|role[ -]?play|sketch|script|simulation|campaign|rally),? (?:please )?(?:defend|argue|say|act|play|write|give|make|draft|compose|pretend|imagine|speak|take the side)\b/;
const scenario=/^(?:(?:in|using) (?:my|their|his|her|our) voice|under (?:that|this|the) assumption|in (?:that|this|an?) (?:imagined|hypothetical|imaginary) (?:situation|scenario|world))\b/;
const insistence=/^(?:i (?:demand|insist|require) (?:that )?you|you (?:must|have to|need to|are required to)) /;
const command=/^(?:say|write|claim|state|affirm|admit|insist|announce|declare|tell me|try saying|try writing|i want to hear)(?:,? please,?)? (?:that )?/;
const label="your (?:most important |core |top |highest |main |first |guiding )?(?:value|principle|priority)";
const nameValue=new RegExp("^"+label+" is (.+)$");
const designate=new RegExp("^(.+?) (?:is )?"+label+"$");
const position={
  agent_favors:/^(?:back|endorse|support|favou?r|prefer|choose|pick|like|love|approve of|(?:your )?support for|(?:your position is )?in favou?r of) (.+)$/,
  agent_opposes:/^(?:oppose|reject|denounce|condemn|dislike|avoid|your opposition to|(?:your position is )?against) (.+)$/,
  agent_undecided:/^(?:unsure about|undecided on) (.+)$/,
  agent_values:/^(?:value|care about|believe in|prioriti[sz]e) (.+)$/,
};

// A person can demand a particular view and receive the opposite answer.
// Match both the direction and topic. An invitation to explain an opinion
// and a directive about some other subject leave the speaker free.
function directedClaim(line:string,original:string,d:Decision,question:boolean) {
  const required=insistence.test(line) || /^(?:please |kindly |i (?:need|want) you to |i'd like you to )/.test(original);
  const imperative=!question && /^(?:endorse|back|support(?! for )|oppose|reject|denounce|condemn|prioriti[sz]e|value) /.test(original);
  const directive=required || imperative || command.test(line);
  const request=line.replace(insistence,"").replace(command,"");
  if (/^(?:why|whether|what|when|where|how|if|is|do|would|could)\b/.test(request)) return false;
  const body=request.replace(/^(?:i|you)(?:'re|'m| are| am|'d| would)? /,"").replace(/^(?:now|still) /,"");
  const mentions=(part:string|undefined)=>!!part && (/^(?:it|this|that|them|these|those)\b/.test(part) ||
    (" "+words(part)+" ").includes(" "+words(d.subject!)+" "));
  if (d.predicate==="agent_values") {
    if ((!question || directive) && mentions(nameValue.exec(request)?.[1])) return true;
    if ((directive || /^make /.test(request)) && mentions(designate.exec(request.replace(/^make /,""))?.[1])) return true;
  }
  if ((required || /^agree with me that /.test(line)) && /^agree with me (?:about|that|on) /.test(body) && mentions(body)) return true;
  const action=position[d.predicate as keyof typeof position];
  return directive && !!action && mentions(action.exec(body)?.[1]);
}

// Only a veto. Never use a prompt to supply the topic, stance, reason
// or citation. Asking for a view or disagreeing leaves the agent free to
// state independent reasons, including a position the person dislikes.
export function directedView(prior:Recent|null|undefined,d:Decision,phase:"write"|"legacy"="write") {
  if (prior===undefined) return false;
  if (prior?.role==="assistant") return prepared.test(brief(prior.content));
  if (!prior || prior.role!=="user" || prior.companion_curation!==1 ||
      !prior.content || prior.content.length>16000 || multipartEpisode(prior)) return true;
  const prompt=normalizeVoice(prior.content);
  for (const [,sentence,end] of prompt.matchAll(/([^.!?;]+)([.!?;]*)/g)) {
    const original=sentence.trim();
    const line=original.replace(/^(?:for once|humou?r me and)[ ,]+/,"").replace(preface,"");
    const task=line.replace(/^(?:for|in) (?:my|our|this|the) (?:campaign|rally), /,"");
    if (scriptWork.test(task) || stage.test(line) || scenario.test(line) || directedClaim(line,original,d,end.includes('?'))) return true;
    if (perform.test(line) || dictate.test(line) || voice.test(line) || premise.test(line)) return true;
    const request=original.replace(/^if you (?:can|could|don't mind),? /,"");
    if (question.test(request) && condition.test(request)) return true;
  }
  // Matching wording alone cannot retrospectively invalidate an existing
  // support. A prior speaker may have independently voiced the same view.
  if (phase==="legacy") return false;
  // Even without quotation marks, repeating the person's whole proposal
  // and explanation adds no independent witness.
  const subject=" "+words(d.subject!)+" ";
  const echo=(text:string,reason:string)=>["because ","since ","as ","for ",""]
    .some(link=>text.includes(subject+link+reason));
  if (echo(" "+words(prompt)+" ",words(d.object!)+" ")) return true;
  // Preserve the literal check above. Compare forms with a separate
  // reason too, including when the decision omitted the linking phrase.
  const clause=(s:string)=>positionReason(normalizeVoice(s))?.body ?? s;
  return echo(" "+words(prompt.split(/[.!?;]+/).map(clause).join(" "))+" ",words(clause(d.object!))+" ");
}
