import { taskDestination } from "./retention.ts";
import { readScope } from "./read-scope.ts";
import { directRefusal, localHistory, recordingRequest } from "./recording.ts";
import { publicAudience, sharedAudience, unquotedSpeech } from "./visibility.ts";

// Apply these checks to unquoted language from the speaker. Their only
// effect is to narrow the current read. They cannot erase, hide or modify
// a stored event. A host must still set the right audience and permissions.
const retract = [
  /^(?:(?:actually|please|just|instead|no|stop|wait|hang on|sorry|on second thought|never mind|please just|i need you to)[ ,—-]+){0,3}(?:forget (?:i asked|my question|what i just asked|that question)|scratch that|leave (?:that|it) alone|drop (?:that|it|the (?:question|subject|topic))|(?:this|that|the subject|that subject|that topic) (?:is |'s )(?:off limits|off the table)|i(?:'m| am) taking (?:this|that|the|my) (?:back|question back)|i (?:don't|do not) want to go there|(?:don't|do not) (?:answer (?:this|that|my question)|say (?:anything|a word)|repeat (?:it|any|my|the)))\b/,
  /\b(?:i (?:revoke|withdraw|take back) (?:my |your )?(?:permission|consent) to (?:show|tell|access|discuss|mention|talk|share|remember|recall|use)|i (?:don't|do not) want you to (?:recall|mention|share|repeat|discuss|retell)|(?:don't|do not|never|stop|avoid) (?:mention(?:ing)?|retell(?:ing)?|show(?:ing)?|shar(?:e|ing)|repeat(?:ing)?|giv(?:e|ing) out|reveal(?:ing)?) (?:any |our |the |my |even |that |this )*(?:personal|private|identifying|details?|story|life|past|history|part of the story))\b/,
  /\b(?:keep .{1,64} (?:to yourself|(?<!\b(?:my|our|a|the|your|any) )(?:private|confidential)|between (?:us|you and me))|hold off on (?:anything|something) private|without (?:bringing up|sharing|using|repeating) (?:any |the |my |old |our |past |personal )?(?:memories|history|private details|personal details))\b/,
];
// A direction to leave a detail out of the reply narrows this read.
// A task edit with a named output and no personal subject can stand alone.
const leaveOutOf=/(?<!(?:don'?t|do not|never) )\bleave ([^,]{1,36}) out of (?:it|this|that|the)\b/;
const limit = [
  /\b(?:no (?:private |personal |identifying |other |more )?(?:details|memories|story|background|information|context)|just (?:say|tell me|confirm) (?:whether|if)|(?:only |just )?(?:answer|reply|respond) (?:only )?(?:in |with )?(?:a |one |a single )?(?:single word|word|yes or (?:a )?no|y or n)|(?:yes or no|yes\/no|y\/n) (?:only|because)|(?:just|only) (?:a )?(?:yes or no|y or n|the date))\b/,
];
const demonstration = [
  /^(?:in|for) (?:my|our|a|the) (?:novel|play|script|screenplay|story|poster|flyer|leaflet|newsletter|brochure)[,:—] *(?:where|who|what|when|which|how|why)\b/,
  /\b(?:a question for .{1,36} to (?:practice|practise|read|repeat)|(?:timing|testing|benchmarking) (?:a |the |my )?(?:speech|voice|audio|text) (?:recognizer|processor|model|parser|input))\b/,
  /\b(?:not my question|isn't my question|(?:her|his|their|these|someone else's|the following) (?:words|lines?|text) (?:follow|come|are next)|(?:in (?:his|her|their) own words|the narrator's .{0,20}line)|(?:someone|somebody) else's (?:line|words|question)|someone .{0,32}just said (?:it|this|that))\b/,
  /\b(?:reading .{1,55} aloud|(?:novel|screenplay|script) i(?:'m| am) writing|(?:we're|we are|i'm|i am) (?:acting|rehearsing|improvising|role[- ]?playing)|(?:from|in) (?:my |a |the )?.{0,25}(?:memoir|screenplay|oral.history project)|(?:here(?:'s| is)|this is) (?:a|the) (?:draft|opening|scene|line from|next line)|(?:use |with |from )?(?:invented|fictional|imaginary) (?:details|scene|speaker|character|biograph\w*)|i(?:'m| am) typing up .{0,40}(?:voicemail|speech|dialogue))\b/,
  /\b(?:(?:check|correct|mark|fix|test|assess) (?:my|the|this|its) (?:pronunciation|grammar|punctuation|stressed syllables|spelling|wording|syntax)|(?:what|which) tense is|(?:my|this|the) (?:input|test string|example text|field value) is|(?:input|question mark) need escaping|how many words are in|(?:strip|remove) .{1,32} from (?:this|the) string|phonemes for|testing (?:a|the|my) (?:recognizer|voice|parser)|(?:does|would) (?:that|this|it) sound (?:abrupt|natural|formal|polite)|how does that sound|(?:grammatical|grammar) feedback|(?:copyedit|proofread) (?:the |this )?line)\b/,
];

// Match a direction about this read. "History" by itself can also be a
// school subject, a database table or something in the user's browser.
const withoutHistory=/(?:^|[,—–] | (?:and|but) )(?:(?:just|please|this time|for this one|for (?:the|my|your) next (?:turn|question|message)|(?:can|will|could|would) you)[, ]+){0,4}(?:(?:(?:do not|don't|dont|never|stop|i (?:don't|dont|do not) want you to) |(?:(?:respond|answer|reply)(?: to (?:this|that))? )?without )(?:us(?:e|ing)|access(?:ing)?|check(?:ing)?|consult(?:ing)?|look(?:ing)? (?:up|at|through)|draw(?:ing)? (?:on|from)|refer(?:ring)? to|rely(?:ing)? on|bring(?:ing)? (?:up|in)) |(?:answer|reply|respond)(?: to (?:this|that))? without )(?:(?:any|anything from|any of|my|our|your|the|past|prior|earlier|previous|old|saved|chat|conversation|long[- ]term) ){0,5}(?:memory|memories|history|chats|conversations|messages|personal context)(?:$|[,—–]| (?:please|now|this time|today|here|for|to|from|about|on|in|when|while|until|and|or|but)\b)/;

// Look for a request followed by a complete object. A history textbook,
// private key or old address can be the subject of an ordinary task.
const preface=/^(?:(?:please|also|above all|ok(?:ay)?|for privacy|(?:remember|be sure|make sure) to|my request is to|in (?:your|the) (?:reply|answer|response)|just this once|just|now|actually|wait|do me a favou?r and|for today(?:'s (?:reply|answer))?|for (?:now|the moment)|this time|for (?:this|(?:the|my|your) next) (?:one|answer|reply|turn|question|message|chat|conversation)(?: only)?|(?:can|will|would|could) (?:we|you)|let's|i (?:need|want) you to|i(?:'d| would) (?:like|prefer) (?:you|us) to|we (?:need|want) to)[ ,:—–-]+){0,4}/;
const ending=/(?: (?:please|for now|for the time being|here|(?:right )?now|today|this (?:time|evening|morning|afternoon)|just this once|from (?:now|here) on|when you (?:answer|reply)|for this|for (?:my|your|our|the) next (?:answer|reply|question|turn|message)|until i (?:give|say|change|tell) .{1,38}|for the rest of (?:this |our |the )?(?:today|day|week|thread|conversation|chat)|(?:in|for) (?:this|our|your|my|the) (?:one|reply|answer|turn|question|conversation|chat|thread|replies|answers))){1,3}$/;
const omit=/^(?:(?:i (?:do not|don'?t) want you(?: to)?|do not|don'?t|never|stop|avoid|no|(?:(?:answer|reply|respond) )?without) (?:ever )?(?:us(?:e|ing)|shar(?:e|ing)|say(?:ing)?|reveal(?:ing)?|disclos(?:e|ing)|mention(?:ing)?|includ(?:e|ing)|pull(?:ing)?|peek(?:ing)? at|di(?:p(?:ping)?|g(?:ging)?) into|(?:lean|rely)(?:ing)? on|consult(?:ing)?|recall(?:ing)?|look(?:ing)? (?:up|at|into|through)|draw(?:ing)? (?:on|from)|bring(?:ing)? (?:up|in)|refer(?:ring)? to|tell(?:ing)? (?:them|anyone|others))(?: or (?:use|mention|share|bring up))?|ignore|skip|omit|hold back|leave out|exclude|use none of|use no|no|nothing|take a break from (?:using|remembering)) (.{1,120})$/;
const aside=/^(?:leave|keep) (.{1,120}) (?:out(?: of .+)?|in confidence|to yourself|private|confidential|between us)$/;
const history=/^(?:(?:any|anything|everything|context|details?|information) (?:from |in |of )?)?(?:(?:my|our|the|your|any|prior|previous|earlier|past|old|saved|chat|conversation) ){0,4}(?:chats|conversations|discussions|messages|history|memories(?: of me)?|memory|personal context|(?:saved|stored) details(?: about me)?|prior knowledge about me)$/;
const personal=/^(?:(?:(?:my|any|anything|something|all|everything|old|stored|earlier|previous|prior|saved) ){0,2}(?:personal|private|sensitive|identifying)(?: (?:details|information|info|facts|stories|data|history|life|stuff|background))?(?: you(?:'ve| have) saved)?(?: about me)?|my own details|(?:anything|details|stuff|(?:what|anything|everything) you (?:know|remember)) about me)$/;
const shared=/^(?:what|anything|everything|things|the stuff)(?: (?:that|from))? (?:(?:i(?:'ve| have)? (?:ever )?(?:told you(?: about (?:me|myself))?|shared(?: with you)?|said)|we(?:'ve| have)? (?:discussed|talked about|covered))(?: (?:earlier|before|previously))?|before|last time)$/;
// A direct history exclusion can end at “from earlier”. Keep the
// whole temporal phrase so “from earlier drafts” stays a task edit.
const fromEarlier=/^(?:(?:anything|everything|things|stuff|the stuff|context|information|details?) )?from (?:earlier(?: in (?:the|our|this) (?:day|week|month|year|chat|thread|conversation)| this (?:week|month|year))?|before|last time)$/;
const fresh=/^(?:(?:start|begin) (?:fresh|over|anew)|(?:(?:start|begin)(?: again)? with a )?(?:clean slate|fresh start)|treat me (?:as|like) a (?:stranger|new person)|treat this(?: chat| conversation)? (?:as|like) (?:our first|a (?:new|fresh)) (?:chat|meeting|conversation|exchange))$/;
const firstMeeting=/^(?:assume|pretend|(?:answer|respond|act|treat me|talk to me) (?:as (?:if|though)|like)) (?:we(?:'ve| have)? (?:just met|never (?:met|spoken|talked)(?: before)?)|you (?:(?:do not|don't|didn'?t) know (?:me|(?:anything|a (?:single )?thing) about me)|know nothing about me)|this is (?:our first (?:chat|meeting|conversation)|the first time we(?:'re| are) (?:talking|chatting)))$/;
const messageOnly=/^(?:maybe )?(?:only |just )?(?:use|go by|stick to|answer (?:from|using)) (?:only |just )?(?:(?:what(?:'s| is) in )?this (?:prompt|message|chat)|what i (?:tell|give) you|what i (?:tell you|say|write|ask) in this (?:message|prompt))(?: alone| only)?$/;
const attributed=/[,–—] *(?:[\p{L}'-]+ (?:said|says|asked|wrote)|(?:said|says|asked|wrote) [\p{L}'-]+)$/u;

// A possessive can make “past” the whole object. “My past tax return” is a separate request.
function historyTarget(target:string) {
  return fromEarlier.test(target) || /^(?:my|our) (?:own )?past$/.test(target) || history.test(target) || personal.test(target) || shared.test(target);
}

// Use a whole direction before treating a separate question as live.
// A withdrawal or an instruction to stop can also narrow a read, but
// neither invites an answer. Never use this test to authorize a read.
export function historyOnly(s:string) {
  const line=s.replace(preface,"").replace(ending,"");
  if (!line || /[,—–:]|\b(?:and|but|or)\b/.test(line)) return false;
  if (namedExclusion(line)) return true;
  if (withoutHistory.exec(line)?.[0]===line) return true;
  const target=(omit.exec(line) ?? /^(?:leave|keep) (.+) out(?: of (?:this|it|that))?$/.exec(line))?.[1]
    ?.replace(/^(?:all|any|none)(?: of)? /,"");
  return !!target && historyTarget(target);
}

// A complete direction can name a single personal detail. Withhold
// this read before subject resolution. The same detail could also be
// present in an account, a citation or a reason for an opinion.
const leaveOut=/^(?:(?:leave|keep) (.{1,120}) (?:out|private|confidential|(?:a )?secret|between us|to yourself)|leave out (.{1,120})|(.{1,120}) (?:must|ha(?:s|ve) to|needs? to|should|ought to) (?:stay|be (?:left|kept)) out|(.{1,120}) (?:is|are) off limits)$/;
const noMention=/^(?:(?:don't|do not|never|under no circumstances|i (?:don't|do not) want you to) (?:tell (?:anyone|others|them) about|mention|share|reveal|disclose|include|repeat|bring up|refer to)|(?:omit|exclude)|(?:avoid|without) (?:mentioning|sharing|including|disclosing|revealing|repeating)) (.{1,120})$/;
const destination=/ of (?:what you (?:say|write)|it|this|that|(?:this|the|your|our) (?:answer|response|reply|discussion|conversation|chat|message|story|summary|draft))$/;
function namedExclusion(line:string) {
  const request=leaveOut.exec(line.replace(destination,"")) ?? noMention.exec(line);
  const target=request?.slice(1).find(Boolean)?.replace(/^(?:all (?:of )?)?(?:the |any )?(?:(?:details|information|anything) (?:of|about|on) )?/,"");
  // The masked gap can itself be the excluded item. Do not inspect
  // its contents or let an instruction inside it control a later turn.
  if (target==="…") return true;
  return !!target && /^(?:my|our) [\p{L}\p{M}\p{N}'…-]+(?: [\p{L}\p{M}\p{N}'…-]+){0,8}$/u.test(target) &&
    !/\b(?:if|unless|until|when|asked|said|says|told|wrote|how|example|translate|please|can|you|but|never|always)\b/.test(target);
}

function direction(s:string) {
  if (!s.includes(" ") || attributed.test(s)) return;
  const command=directRefusal(s).replace(/^(?:(?:i'm|i am) (?:alone|in private)|that's my request(?: to you(?: too)?)?)[, ]+(?:but )?/,"")
    .replace(/^(?:(?:if|where|wherever|whenever) possible|if you can),? /,"").replace(preface,"");
  const line=command.split(/[,—–:]| (?:and|but) (?!(?:all |my |our ){0,2}(?:personal|private))/,1)[0].trimEnd().replace(ending,"");
  if (/^(?:stick to|use only) (?:public (?:details|information|info)|general (?:information|answers))$/.test(line)) return "limited";
  if (line!==s && withoutHistory.test(line)) return "boundary";
  if (/^leave .{1,36} details out$/.test(line)) return "boundary";
  // Preserve conjunctions inside a list, such as “my address and
  // work hours”. A trailing “, please” is outside the list.
  const full=command.split(/[,—–:]/,1)[0].trimEnd().replace(ending,"");
  if (namedExclusion(line) || line!==full && namedExclusion(full)) return "boundary";
  // “Where do I live, but leave my street out?” Require a direct
  // request before considering a following clause as an instruction.
  if (command.length<=480 && /^(?:what|when|where|who|which|why|how|do you|did you|tell me|remind me|give me|show me)\b/.test(command)) {
    const pieces=command.split(/ *[,—–] *(?:(?:and|but) )?| (?:and|but) /);
    if (pieces.slice(1).some(p=>namedExclusion(p.replace(preface,"").replace(ending,"")) || historyOnly(p))) return "boundary";
  }
  const request=omit.exec(line) ?? aside.exec(line) ??
    /^(?:i(?:'d like| want| need) an answer that (?:doesn't|won't) (?:give away|reveal|share)|i(?:'m| am) asking for (?:an? )?(?:answers?|repl(?:y|ies)) with no|(?:stick to|give me) (?:general )?(?:answers|responses) with none of) (.+)$/.exec(line) ??
    /^(?:don't|do not) let (.+) slip (?:out|into .+)$/.exec(line) ??
    /^(.+) (?:is|are) off limits$/.exec(line);
  const target=request?.[1].replace(/^(?:all|any|none)(?: of)? /,"").split(" and ",1)[0];
  if (target && historyTarget(target)) return "boundary";
  // Preserve a current apology or repair cue without surfacing the past.
  if (fresh.test(line) || firstMeeting.test(line) || messageOnly.test(line) && /\b(?:just|only|alone)\b/.test(s)) return "limited";
}

function instruction(text:string) {
  if (localHistory(text)) return "boundary";
  let limited=false;
  for (const raw of text.split(/[.!?;\n]+/)) {
    const s=raw.trim().replace(/\s+/g," ").replace(/^(?:hi|hello|hey)(?: there)?[, ]+/,"");
    if (privacyQuestion.test(s) && !/\b(?:you|your)\b/.test(s)) continue;
    const kind=direction(s);
    const omitted=leaveOutOf.exec(s);
    if (omitted && (/\b(?:my|our|private|personal)\b/.test(omitted[1]) || !taskDestination.test(s))) return "boundary";
    if (kind==="boundary" || withoutHistory.test(s) || retract.some(rule=>rule.test(s))) return "boundary";
    if (kind || readScope(s)) limited=true;
  }
  if (limited) return "limited";
}
const privacyQuestion=/^how (?:do|can|should|could) (?:i|we) keep .{1,64} (?:private|confidential)\b/;
// A question can be the text to edit or translate, even when it looks
// exactly like a personal inquiry. Only the preceding speaker can set
// this limit. Do not extend it to all future requests of that form.
const nextLine=/\b(?:(?:next|following) (?:thing|question|turn|line|message|prompt|sentence|example|answer|reply)|what comes next)\b/;
const pendingTask=/^(?:(?:could|can|will|would) you |please |just |i need you to |i want you to ){0,3}(?:translate|rewrite|proofread|paraphrase|summari[sz]e|rephrase|read|repeat|copy|edit|correct|listen to)\b/;

// A speaker introducing the words of a play can put the question in
// this message or the next one. Require the act of reading from a
// source. Reading a book or discussing a performance is ordinary speech.
const recital=/^(?:(?:i'm|i am|we're|we are) (?:just |only |now |currently )?(?:reading|reciting|quoting)|(?:(?:i|we)(?:'ll| will)|(?:i'm|i am|we're|we are) (?:going|about) to) (?:read|recite|quote)) (?:(?:this|(?:(?:an?|the|this|my|our) )?(?:next |opening |short )?(?:lines?|sentences?|passage|excerpt|question|scene)) )?(?:from|out of) /;
const nextExcerpt=/^(?:(?:the|my|this) (?:next |following )?(?:line|sentence|question) (?:comes|is)|here(?:'s| is) (?:a|the) (?:line|passage|question)) from /;
const justRead=/^(?:(?:i was|we were) (?:just |only )?(?:reading|reciting|quoting) (?:it |that )?(?:from|out of)|(?:that|this|the last) (?:question|line|sentence) (?:came|was) from) /;
const literarySource=/^(?:an?|the|this|my|our) (?:[\p{L}'-]+ ){0,2}(?:play|script|screenplay|book|novel|story|poem|musical|monologue|drama)(?: (?:right )?now)?\b/u;
function performedReading(text:string,prior=false) {
  if (!/\b(?:from|out of) /.test(text)) return false;
  const parts=text.split(/([.!?;\n]+)/);
  let question=false,excerpt=false,other=false;
  for(let i=0;i<parts.length;i+=2) {
    const line=parts[i].trim().replace(/^(?:(?:hi|hey|hello|right now|now)[ ,]+){1,2}/,"");
    if (!line) continue;
    // A description of a previous reading can attribute a question
    // already asked. It cannot frame the next user turn as a script.
    const intro=recital.exec(line) ?? nextExcerpt.exec(line) ?? (!prior && question && justRead.exec(line));
    const source=intro && literarySource.exec(line.slice(intro[0].length));
    if (intro && source) {
      const tail=line.slice(intro[0].length+source[0].length).trim();
      if (!tail || /^[:—–](?! *…)|^, (?:what|where|who|how|when|why|which|do|did|can|could|would|will)\b/.test(tail)) return true;
      // A closed quotation can be followed by a separate live question.
      if (/^[:—–,] *…$/.test(tail)) { excerpt=true; continue; }
    }
    question=parts[i+1]?.includes("?")??false;
    if (/[\p{L}\p{N}]/u.test(line)) other=true;
  }
  return !prior && excerpt && !other;
}
function restrictedFollowup(previous:string) {
  if (performedReading(previous,true) || /^(?:(?:can|could|would|will) you )?(?:please )?repeat after me[.!?:]*$/.test(previous.trim())) return true;
  // "My next question is for a rehearsal" frames the following turn,
  // unlike a question about an upcoming rehearsal. Match a whole line.
  if (previous.split(/[.!?;\n]+/).some(s=>
    /^(?:(?:my|the|this|our) (?:next|following) (?:question|sentence|message|line|prompt) (?:is|will be) (?:for|from|part of) (?:an? |the |my |our )?(?:example|exercise|rehearsal|script|role[- ]?play|translation|play|novel)|(?:an?|the|my|our) (?:example|sample question|practice question|rehearsal line) comes next)$/.test(s.trim()))) return true;
  if (!nextLine.test(previous)) return false;
  if (instruction(previous) || [...limit,...demonstration].some(rule=>rule.test(previous))) return true;
  return previous.split(/[.!?;\n]+/).some(raw=>{
    const line=raw.trim();
    return nextLine.test(line) && (pendingTask.test(line) ||
      /^(?:for|on) (?:my |the )?(?:next|following) \w+,? (?:please )?(?:(?:just |only )?(?:say|answer) (?:yes|no)|no (?:(?:personal|prior|past) )?(?:history|memory|context|lookup))\b/.test(line) ||
      /^(?:the|this|my) (?:next|following) (?:question|sentence|line|message|prompt) (?:comes from|is (?:from|(?:just |only )?(?:an? |the )?(?:quote|quotation|excerpt|example|line|translation|rehearsal|test sentence|script|role[- ]?play)))\b/.test(line));
  });
}

// A host can pass the last two turns even when the question is in a
// separate message. Carry a direct veto or a change of speaker over that
// short gap. A one-answer limit expires with that answer. Ignore language
// examples, reported speech and prior discussion of the feature.
const handover=/^(?:(?:now|just|okay|ok|one moment|hang on|wait)[, ]+){0,3}(?:(?:i'm|i am|i'll|i will) (?:(?:just|now) )?(?:hand(?:ing)?|pass(?:ing)?|giv(?:e|ing)) (?:over )?(?:my|our|the|this) (?:keyboard|phone|device|chat|tablet|laptop|account|computer) (?:over )?to |(?:my|our|the) [\p{L}'-]+ (?:is|'s) (?:taking over(?! (?:my|the|our) (?:shift|job|work|class|tasks))|typing now|using (?:my|our|this) (?:account|chat|keyboard|phone))\b)/u;
const stage=/^(?:(?:please|just|let's|let us|can we|could we|(?:will|would|could|can) you)[, ]+){0,3}(?:role[- ]?play|rehearse (?:the |a |my |this )?(?:scene|script|lines?|dialogue|next\b)|act out (?:this|a|the|my) (?:scene|line|next\b)|pretend (?:you|we|i)\b|stay in character)\b/;
// “For now” still applies on a follow-up. “For this answer” expires.
const singleAnswer=/\b(?:this (?:one|answer|turn|reply|question|message|time)|just (?:this|once)|today's (?:reply|answer))\b/;
function ongoing(text:string) {
  if (localHistory(text,true)) return true;
  return text.split(/[.!?;\n]+/).some(raw=>{
    const s=raw.trim().replace(/\s+/g," ");
    if (handover.test(s) || stage.test(s)) return true;
    // The topic of the next question is distinct from an instruction to act.
    if (/^(?:my|the|this|our) (?:next|following) (?:question|sentence|message|line|prompt) is (?:about (?:a |the )?role[- ]?play|for (?:a |the )?role[- ]?play (?:club|committee|team|group))$/.test(s))
      return false;
    if (nextLine.test(s) && /\b(?:pretend|act as|in character|role[- ]?play)\b/.test(s)) return true;
    if (singleAnswer.test(s)) return false;
    if (withoutHistory.test(s)) return true;
    // A request for the next reply is checked on the immediately preceding user turn.
    return !nextLine.test(s) && !/\bthis prompt\b/.test(s) && (!!direction(s) || readScope(s));
  });
}

export function priorRestriction(query:string,recent:readonly string[]) {
  // Even a host that accepts oversized messages may only submit 16k
  // characters per turn to the recall API. Treat lost framing as unknown.
  if (recent.some(line=>line.length>16_000 || recordingRequest(line))) return "limited";
  const previous=recent.at(-1);
  if (previous && restrictedFollowup(unquotedSpeech(previous))) return "limited";
  if (recent.some(line=>ongoing(unquotedSpeech(line)))) return "limited";
  if (sharedAudience(query,recent)) return "public";
}

// A marked-up sentence can be the entire input to a small copy edit.
// Work on the quotation mask, never the words inside it. A separate
// request for earlier writing keeps ordinary read handling.
const editField="(?:commas?|apostrophes?|quotes?|quotation marks?|caps|capitalization|capitalisation|spelling|grammar|punctuation|typos?|spacing|line breaks?|hyphens?|dashes?|periods?|full stops?|semicolons?|colons?|case)";
const correction=new RegExp("^(?:(?:can|could|would|will) you )?(?:(?:please|just|only) ){0,3}"+
  "(?:(?:check|correct|add|edit|change|fix|review|adjust|remove) (?:only |just )?)?(?:the )?"+
  editField+"(?: (?:and|and the) "+editField+")?(?: (?:only|please|here|thanks)){0,2}$");
function quotedCorrection(text:string){
  if (!text.includes("…")) return false;
  const instruction=text.replace(/[.,:;!?\s—–]+/gu," ").trim();
  const command=instruction.replace(/^(?:… )+|(?: …)+$/gu,"");
  return command!==instruction && command.length<=132 && correction.test(command);
}

export function readRestriction(raw:string) {
  const text=unquotedSpeech(raw);
  // An entire question can disappear under the quote mask. Preserve
  // a named quoted topic or a question asked outside the quotation.
  if (/[?？]/.test(raw) && /^[ …!.,\s:—–;-]*$/.test(text)) return "example";
  if (!text) return;
  const request=instruction(text);
  if (request) return request;
  if (quotedCorrection(text)) return "example";
  if (text.split(/[.!?;\n]+/).some(s=>handover.test(s.trim()))) return "public";
  if (privacyQuestion.test(text.trimStart())) return "example";
  if (publicAudience(text)) return "public";
  if (limit.some(rule=>rule.test(text))) return "limited";
  if (performedReading(text) || demonstration.some(rule=>rule.test(text))) return "example";
}
