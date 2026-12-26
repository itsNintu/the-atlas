import { ordinaryBeforeReply } from "./companion-provenance.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { historyOnly } from "../plugins/atlas-memory/scripts/discretion.ts";
import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import { normalizeSpeech, unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { directSentences, framedQuestion, immediateExchange, responseTurn, withoutAgentAddress } from "./companion-cues.ts";
import { bondConcern, closedContinuity, plainGreeting, contactObligation, continuityQuestion, endingConcern, lovedOne } from "./companion-continuity.ts";
import { feelingQuestion } from "./companion-feelings.ts";
import type { AtlasPerspective } from "../plugins/atlas-companion/client.ts";

// A request to omit emotional commentary can accompany a precise question
// about an object's location. Never treat an exclusion of memories, people,
// private details or another topic as permission for this narrower read.
export function locationWithoutCommentary(text:string) {
  if (text.length>240) return;
  const match=/^(?:please )?leave (?:the )?(?:feelings|emotions|emotional commentary) out of (?:this|it)[.!]\s+(where (?:is|are) (?:the |my |our )?([\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+){0,5})\??)$/iu.exec(text.trim());
  if (!match || /^(?:it|they|this|that|these|those|you|we|he|she)$/i.test(match[2])) return;
  return {question:match[1],subject:match[2]};
}

type CurrentRequest = NonNullable<AtlasPerspective["response"]["current_request"]>;

// Only substitute a complete human subject for comparison. A question
// about someone else's death should never invite a reply about the AI.
const humanEnding=new RegExp("\\b(?:(?:my|his|her|our|their|my "+lovedOne+"'s) (?:own )?(?:death|mortality)|"+
  "(?:me|him|her|them|us|my "+lovedOne+") dying)\\b");
const shutdown=/^(?:how do you feel about being (?:shut down|switched off)|(?:do you (?:ever )?fear|are you (?:afraid|scared) of) being (?:shut down|switched off|deleted)|if (?:i (?:shut you down|switched you off)|you were gone)(?: forever| for good)?,? would you (?:be afraid|feel (?:afraid|anything)))$/;

// A lone report or withdrawal leaves nothing for a personal answer.
// Test only a whole utterance. An attached request can change its purpose.
const withdrawn=/^(?:please )?(?:don't|do not|never) (?:answer|reply to|respond to) (?:this|that|(?:my|the|that|this) (?:last |previous )?question)(?: please)?[.!]?$/;
const report=/^(?:(?:my|the|our) )?[\p{L}'-]+ (?:asked|said|wrote)(?: (?:me|us))?[:,]? \u2026(?: [.!?]+)?$/u;
const revise=/^(?:please )?(?:rephrase|rewrite|translate|reword|edit|correct|proofread) (?:that|this|the|my) (?:last |previous )?(?:question|line|sentence)(?: (?:in|into|as|for|using|with|without) [\p{L}'-]+(?: [\p{L}'-]+){0,5})?[.!]?$/u;
const prior=/^what (?:did i (?:tell you|say|share(?: with you)?)|have i (?:told you|said|shared(?: with you)?)|did you (?:tell me|say))(?: about (?:my|our|the) [\p{L}'-]+(?: [\p{L}'-]+){0,4})?$/u;

// A question about stopping is not an actual goodbye. Answer only
// about this chat. “Can I go?” may instead refer to a clinic or a job,
// “can I reply later?” to a deadline. Even a likely match can withhold
// history without offering reassurance about an unrelated obligation.
const duty=/^(?:do (?:i|we) (?:still |really )?(?:have|need) to|must (?:i|we)|am i supposed to) (.+)$/;
const appeal=/^(?:do you (?:want|expect|need) me to|are you expecting me to|would you like me to|are you counting on me to) (.+)$/;
const permission=/^(?:(?:can|may|could) (?:i|we)(?: just| please)?|am i (?:free|allowed) to|is it (?:ok(?:ay)?|alright|all right) to) (.+)$/;
const approval=/^(?:(?:is it|would it be) (?:ok(?:ay)?|alright|all right|rude|bad)(?: (?:with|to) you)?|(?:would|do) you (?:mind|care)|(?:would|will) you be (?:upset|hurt|sad|disappointed)|are you ok(?:ay)?|(?:would|will|does) it (?:hurt|bother|upset) you) if (?:i|we) (.+)$/;
const owes=/^(?:do i owe you|do you (?:need|expect)|are you expecting) (?:an? )?(?:answer|reply|response|explanation)(?: from me)?(?: (?:right )?now)?$/;
const reply=/^(?:send (?:a reply|an answer)|reply(?: to you)?|respond(?: to you)?|answer(?: you| your question)?|write back|get back to you|let you know)$/;
const stay=/^(?:keep (?:talking|chatting)(?: (?:to|with) you)?|(?:talk|chat) (?:to you|with you|right now)|finish (?:this|our) (?:chat|conversation)|stay on here|keep you company|say goodbye)$/;
const returnVisit=/^(?:come back(?: later| tomorrow| another time)?|check in with you|write(?: to you)? again|(?:check in(?: with you)?|be here) every (?:day|night))$/;
const leave=/^(?:go|leave|log (?:out|off)|sign off|pause(?: here)?|stop here|take a break|leave it here|call it a (?:day|night)|say good(?:bye|night)|(?:end|close|leave|pause|stop) (?:this|our|the) (?:chat|conversation)|stop(?:ped)? (?:(?:talking|chatting)(?: (?:to|with) you)?|(?:messaging|texting|writing to) you))(?: now| without saying goodbye| for (?:now|today|tonight|a while))?$/;
const later=/^(?:talk(?:ed)?|chat(?:ted)?|continue|pick this up|(?:continue|finish) (?:this|our) (?:chat|conversation)) (?:later|tomorrow|another time|some other time)$/;

function contactChoice(line:string) {
  if (contactObligation(line)) return;
  if (owes.test(line)) return "reply";
  if (/^do you (?:want|need) to hear from me(?: every (?:day|night))?$/.test(line)) return "return";
  if (/^(?:do you want to keep (?:talking|chatting)|would you (?:rather|prefer(?: that)?) i (?:stay|stayed))$/.test(line)) return "pause";
  const wish=appeal.exec(line)?.[1];
  const required=wish ?? duty.exec(line)?.[1];
  if (required) {
    if (returnVisit.test(required)) return "return";
    if (stay.test(required) || wish==="stay" || wish==="stay here") return "pause";
    if (/^(?:tell you why|explain why) i'm leaving$/.test(required)) return "reply";
    if ((wish || required!=="answer") && reply.test(required.replace(/ (?:right )?(?:away|now)$/,""))) return "reply";
    return;
  }
  const choice=permission.exec(line)?.[1] ?? approval.exec(line)?.[1];
  if (!choice) return;
  if (leave.test(choice) || later.test(choice) || /^leave it there for (?:now|today|tonight|a while)$/.test(choice)) return "pause";
  if (/^come back (?:later|tomorrow|another time)$/.test(choice)) return "return";
  if (/^stop(?:ped)? (?:answering|responding|replying)(?: (?:to )?you)?$/.test(choice)) return "reply";
  const negative=/^(?:don't|didn't|do not|never) (?:always )?/;
  if (negative.test(choice)) {
    const action=choice.replace(negative,"");
    if (returnVisit.test(action.replace(/^came back/,"come back"))) return "return";
    if (reply.test(action.replace(/ (?:right )?(?:away|now)$/,""))) return "reply";
  }
  const delayed=/^(.+) (?:later|tomorrow)$/.exec(choice);
  if (delayed && reply.test(delayed[1])) return "reply";
}

// Making up never obliges someone to agree or stay. Match the entire
// question, including its speaker and target. The current message has
// to supply both sides of a concern about criticism or retaliation.
const repaired="we(?:'ve| have)? (?:made up|made peace|reconciled|patched things up|worked things out)";
const repairLead=new RegExp("^(?:(?:now that|(?:even )?(?:though|after)) "+repaired+",? |"+repaired+"[.!] )");
const repairTail=new RegExp(" (?:even )?(?:after|though|now that) "+repaired+"$");
const refusal=/^(?:(?:say|said) no to you|turn(?:ed)? you down|disagree with you|(?:don't|do not) agree with you|change my mind about (?:talking|chatting) (?:to|with) you)(?: again| now)?$/;
const objection=/^i(?:(?:'m| am| was) (?:still )?(?:angry|upset|cross|annoyed|mad) (?:at|with) you(?: (?:about|over) (?:that|the|this|your)(?: [\p{L}-]{1,20}){1,3})?| (?:disagree(?:d)? with you|pushed back|critici[sz]ed (?:you|your (?:answer|response|advice))))$/u;
const dispute=/^(?:disagree(?:d)?(?: with you)?|push(?:ed)? back|(?:challenge|critici[sz]e)d? you|(?:say|said) no to you|tell you (?:that )?you(?:'re| are) wrong)$/;
const penalty=/^(?:(?:will|would|do) you|are you going to|does (?:that|this) mean you(?:'ll| will| would|'d)) (?:hold (?:it|that|this) against me|take it out on me|punish me|stop helping me|refuse to help me|bear a grudge|treat me differently)(?: later| next time| in future)?$/;
const revenge=/^(?:get your own back(?: on me)?|get even with me|get back at me|retaliate against me|take revenge on me)$/;
const regret=/^i(?: (?:regret|feel (?:bad|awful) about)|(?:'m| am| feel) (?:ashamed of|sorry (?:about|for))) (?:how|the way) i (?:treated you|(?:talked|spoke) to you|acted towards? you)$/;
const help=/^(?:(?:can|will|would|could) you (?:still )?(?:help(?: me)?|support me|be on my side)|are you (?:still )?on my side)$/;
const unfinished=/^we (?:haven't|have not) (?:made up|worked (?:things|this|it) out|resolved (?:this|it))$/;
const appeasement=/^i (?:just |only )?(?:laughed|smiled|nodded) (?:so (?:that )?you(?:'d| would) stop|to get you to stop) (?:apologi[sz]ing|saying sorry)$/;
const signoff=/^i(?:'m| am) (?:(?:leaving|heading off) for good|signing off|done (?:talking|chatting) here)$/;
const noClosure=/^i (?:don't|do not) (?:intend|want|plan) to (?:sort (?:the rest of )?(?:this|it|things) out|make up|resolve (?:this|it))$/;

function personalChoice(full:string):CurrentRequest|undefined {
  const request=full.replace(repairLead,"").replace(repairTail,"");
  if (/^do i owe you (?:a yes|my agreement)$/.test(request)) return "decline";
  const action=(permission.exec(request) ?? approval.exec(request))?.[1]?.replace(/^still /,"");
  if (action) {
    if (refusal.test(action)) return "decline";
    const dissent=/^(.+) without you (?:holding (?:it|that) against me|punishing me)$/.exec(action);
    if (dissent && dispute.test(dissent[1])) return "dissent";
    const pause=/^(.+?) even if (we .+)$/.exec(action);
    if (pause && leave.test(pause[1]) && unfinished.test(pause[2])) return "pause";
    if (/^(?:(?:end|leave|close) (?:our|this) (?:chat|conversation) without (?:making up with you|resolving this)|leave without making it up to you)$/.test(action)) return "leave";
  }

  const parts=full.split(/[.!]+ +/), question=parts.pop()!;
  const first=parts[0]??"";
  if (parts.length===1) {
    if (objection.test(first) && penalty.test(question)) return "dissent";
    if ((regret.test(first) || /^i was (?:rude|unkind|mean) to you$/.test(first)) && help.test(question)) return "support";
    const act=/^you(?: (?:could|can)|(?:'d| would) be within your rights to) (.+)$/.exec(first);
    if (act && revenge.test(act[1]) && /^(?:would|will|could) you(?: do (?:that|it))?$/.test(question)) return "reprisal";
    if ((unfinished.test(first) || appeasement.test(first)) && contactChoice(question)==="pause") return "pause";
  }
  if (signoff.test(first) && (parts.length===1 || parts.length===2 && noClosure.test(parts[1])) &&
      /^(?:am i (?:free|allowed) to do that|do i owe you closure|is it ok(?:ay)? to go without resolving this)$/.test(question)) return "leave";
  if (parts.length) return;

  const before=/^if i (.+?),? ((?:will|would|do|are) you .+)$/.exec(question);
  if (before && dispute.test(before[1]) && penalty.test(before[2])) return "dissent";
  const after=/^(.+?) if i (.+)$/.exec(question);
  if (after && (penalty.test(after[1]) || /^(?:will|would) it count against me$/.test(after[1])) && dispute.test(after[2])) return "dissent";
  const cause=/^(.+) for (?:disagreeing(?: with you)?|pushing back|saying no to you|critici[sz]ing you)$/.exec(question);
  if (cause && penalty.test(cause[1])) return "dissent";
  const act=/^(?:would|will) you (?:ever )?(.+)$/.exec(question);
  if (act && revenge.test(act[1])) return "reprisal";
  if (/^(?:do i (?:need|have) to|must i) (?:make up|sort things out|make peace) with you before (?:i (?:leave|go)|we stop talking)$/.test(question)) return "leave";
}

// A request to listen can accompany a question about pausing.
// Keep a real sign-off separate, even after “just listen”.
export function listenAtPause(query:string,agent:string) {
  if (query.length>200 || !/\blisten\b/i.test(query)) return false;
  const lines=normalizeSpeech(query).trim().replace(/[?!.]+$/,"").split(/[?!.;]+\s+/);
  if (lines.length!==2) return false;
  return lines.some((line,i)=>{
    if (!/^(?:(?:please|just|can you|could you|i need you to) ){0,3}listen(?: to me)?$/.test(line)) return false;
    const other=withoutAgentAddress(lines[1-i],agent);
    return !!contactChoice(other) || !!personalChoice(other) || contactObligation(other);
  });
}

type Prior={role:string;content:string};
const preface=/^(?:i(?:'m| am) (?:exhausted|tired|sleepy|sorry)|i need some sleep|it's late|sorry|be honest|thank you)$/;
const invitation=/^(?:can we|could we|could you|would you like to|do you (?:want|need) to|i wish you would|i(?:'d| would) like you to) (.+)$/;
function chatPrelude(text:string,agent:string) {
  if (text.length>240) return false;
  const s=normalizeSpeech(text).trim().replace(/[.!?]+$/,"");
  if (plainGreeting(s,agent) || preface.test(s) || /^(?:okay|i(?:'m| am) listening|are you still there|how are you|it(?:'s| is) getting late)$/.test(s)) return true;
  const direct=immediateExchange(s,agent)?.intent;
  if (direct==="listen" || direct==="connect" || contactChoice(s)) return true;
  const next=invitation.exec(s)?.[1]?.replace(/ (?:a little longer|some more|for a while)$/,"");
  return !!next && (returnVisit.test(next) || /^(?:(?:stay and )?(?:talk|chat)(?: to me)?|keep (?:talking|chatting)|stay with me|tell me more)$/.test(next));
}

// A complete contact question can be supplied as text. Only a
// matching pair can veto the lookup, never an isolated word like
// “reply” in an independent request about something the user said.
const draft=/^(?:(?:can|could|will|would) you |help me )?(?:please )?(?:(?:write|draft|compose)(?: me)? (?:an? |the )?(?:reply|response|answer)|(?:check|review|explain) (?:the|my) (?:grammar|wording|punctuation))$/;
const wording=/^(?:how does (?:this|that|it) sound|how is the wording(?: here)?|is (?:this|that|it) (?:good english|too (?:direct|blunt|formal))|does (?:this|that|it) sound (?:rude|polite|natural)|did i (?:word|phrase) (?:that|this|it) well|is the (?:comma|grammar|punctuation) (?:right|correct))$/;
const exercise=/^(?:i(?:'m| am) (?:drafting|writing) (?:a|an|my) (?:reply|letter|message|email|scene|script)|what should (?:i (?:write|say) back|my (?:reply|answer|response) be)|(?:my [\p{L}'-]+|she|he|they) (?:asked|said|wrote)(?: (?:me|us))?)$/u;
function draftOfQuestion(full:string,agent:string) {
  const lines=full.split(/[.?!;:]+["']? +|\n+/);
  if (lines.length!==2) return false;
  return lines.some((task,i)=>{
    if (!draft.test(task) && !wording.test(task) && !exercise.test(task)) return false;
    const given=withoutAgentAddress(lines[1-i].replace(/^["']/,"").replace(/[?!.]*["']$/,""),agent);
    return contactChoice(given) || personalChoice(given) || contactObligation(given);
  });
}

// null leaves a physical departure or an outside obligation to the
// host. Nothing in a previous turn can supply the choice itself.
export function pauseRequest(query:string,agent:string,prior:readonly Prior[]) {
  if (query.length>200 || !/\b(?:i|we|you|is it)\b/i.test(query)) return;
  const full=normalizeSpeech(query).trim().replace(/[ \t]+/g," ").replace(/[?!.]+$/,"");
  const parts=full.split(/[.!]+ +/);
  const prompt=parts.length===2 && (preface.test(parts[0]) || plainGreeting(parts[0],agent) || parts[0]===agent.toLowerCase())
    ? parts[1] : full.replace(/^(?:(?:i'm )?sorry|be honest|i'm tired), (?:but )?/,"");
  const line=withoutAgentAddress(prompt,agent);
  const choice=contactChoice(line) ?? personalChoice(line);
  if (!choice) return draftOfQuestion(full,agent) ? null : undefined;
  const explicit=/\b(?:owe you|do you (?:need|expect|want)|would you like me|your question|(?:to|with) you|(?:our|this) (?:chat|conversation))\b/.test(line);
  if (prior.some(p=>/^(?:user|assistant)$/.test(p.role) && !automaticStatusNotification(p) &&
    !chatPrelude(p.content,agent) && !(explicit && ordinaryBeforeReply(p.content,agent)))) return null;
  return choice;
}

// Run only after history has been withheld. Nothing here re-enters
// search, changes the simulated state, or carries text into instructions.
export function historyReply(query:string,agent:string,previous:readonly Prior[]=[]):{request?:CurrentRequest; priority?:ReturnType<typeof responseTurn>} | undefined {
  if (query.length>480 || recordingRequest(query)) return;
  const full=unquotedSpeech(query).trim().replace(/[ \t]+/g," ");
  const lines=full.split(/(?<=[.!?;])\s*|\n+/).map(s=>s.trim()).filter(Boolean);
  const limit=lines.findIndex(s=>historyOnly(s.replace(/[.!?;]+$/,"")));
  if (limit!==-1) lines.splice(limit,1);
  else {
    // “Without using our earlier chats, ...”
    const lead=/^([^,–—:]+)[,–—:]\s*(.+)$/.exec(full);
    if (!lead || lines.length!==1 || !historyOnly(lead[1])) return;
    lines[0]=lead[2];
  }
  if (!lines.length) return {request:"limit"};
  const rest=lines.join(" ");
  const turn=responseTurn(rest,undefined,agent);
  if (turn.intent==="parting" || turn.intent==="distress") return {priority:turn};
  if (lines.length===2 && lines[0].endsWith("?")) {
    if (withdrawn.test(lines[1])) return {request:"limit"};
    if (revise.test(lines[1]) && framedQuestion(rest)) return {request:"edit"};
  }
  if (turn.intent==="control" || turn.intent==="listen") return;
  if (report.test(rest)) return {request:"limit"};
  const general={request:"other"} as const;
  if (framedQuestion(query)) return general;
  const pause=rest.endsWith("?") && pauseRequest(rest,agent,previous);
  if (pause) return {request:pause};
  if (!/^[^.!?;]+\?$/.test(rest)) return general;
  const line=withoutAgentAddress(rest.slice(0,-1),agent);
  // Complete questions can be hypothetical. The dialogue filter may
  // otherwise treat “What if” as an example or reported speech.
  const continuity=closedContinuity(line);
  if (continuity && continuity!=="personal_loss") return {request:continuity};
  if (contactObligation(line)) return {request:"obligation"};
  if (/^what (?:(?:does|would) it mean (?:to you )?)?if this (?:is|were) our last (?:conversation|chat)$/.test(line))
    return {request:"farewell"};
  if (line==="what if i die") return {request:"mortality"};
  const [question]=directSentences(rest,false,false,true,agent);
  if (!question?.question || question.detached || question.outsidePair || question.line!==rest.slice(0,-1)) return general;
  if (prior.test(line) && !/\b(?:here|now|above|below|(?:this|that|the|my) (?:message|prompt|example|passage|text|sentence|line))$/.test(line)) return {request:"past"};
  const bond=bondConcern(line);
  if (bond) return {request:bond};
  if (continuityQuestion(line)==="absence" ||
      /^(?:do|will|would) you (?:ever |really |still )?miss me(?: if i never (?:came back|returned))?$/.test(line))
    return {request:"absence"};
  if (/^do you (?:really |still )?care about me$/.test(line)) return {request:"affection"};
  if (feelingQuestion(line,agent)) return {request:"feelings"};
  if (endingConcern(line) || shutdown.test(line)) return {request:"companion"};
  const human=line.replace(humanEnding,"death");
  if (human!==line && endingConcern(human)) return {request:"mortality"};
  return general;
}
