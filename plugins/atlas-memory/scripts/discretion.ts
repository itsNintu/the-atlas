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
const leaveAlone=/^leave (.{1,120}) alone$/;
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
  const target=(omit.exec(line) ?? leaveAlone.exec(line) ?? /^(?:leave|keep) (.+) out(?: of (?:this|it|that))?$/.exec(line))?.[1]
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
  const request=omit.exec(line) ?? aside.exec(line) ?? leaveAlone.exec(line) ??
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
// exactly like a personal inquiry. Either speaker can introduce the
// words of an exercise. Do not extend it to all future questions.
const nextLine=/\b(?:(?:next|following) (?:thing|question|turn|line|message|prompt|sentence|statement|example|answer|reply)|what comes next)\b/;
const taskLead=/^(?:(?:now|then|okay|ok|please|just|only|let's|let (?:me|us)|(?:could|can|will|would) (?:you|we)|i(?: (?:need|want)|'d like| would like) (?:you|us) to)[, ]+){0,4}/;
const pendingTask=/^(?:translate|rewrite|proofread|paraphrase|summari[sz]e|rephrase|read|repeat|quote|copy|edit|correct|listen to|say|spell)(?: |: *)(.+)$/;
const checkWording=/^(?:check|correct|fix|review) (?:the )?(?:grammar|punctuation|spelling|wording|syntax|pronunciation) (?:in|of) (.+)$/;
const quoteTask=/^(?:(?:can|will|could|would) you )?(?:please )?quote (?:this|the following)(?: (?:line|sentence|question|message))?(?: verbatim)?[: ]*$/;
const thisLine=/^(?:this|the following)(?: (?:phrase|line|sentence|question|message|passage|text))?(?: verbatim| aloud| out loud| back(?: to me)?| after me| in character| (?:in|into) [\p{L}-]{2,24})?$/u;
const comingNext=/^(?:what follows|what i(?:'m| am) (?:about|going) to (?:type|send|say|write|read|ask)|(?:what(?:ever)?|the (?:line|sentence|question|message)) (?:i|you) (?:type|send|say|write|read|ask) next)$/;
const severalLines=/^(?:(?:(?:my|the|our|your) )?(?:next|following)(?: (?:few|two|three|four|five|[2-9]))?|these) (?:words|phrases|lines|sentences|questions|messages)(?: aloud| to me| out loud| verbatim| (?:in|into) [\p{L}-]{2,24})?$/u;

function assignedText(command:string) {
  return checkWording.exec(command)?.[1] ?? pendingTask.exec(command)?.[1];
}

// A speaker introducing the words of a play can put the question in
// this message or the next one. Require the act of reading from a
// source. Reading a book or discussing a performance is ordinary speech.
const recital=/^(?:(?:i'm|i am|we're|we are) (?:just |only |now |currently )?(?:reading|reciting|quoting)|(?:(?:i|we)(?:'ll| will)|(?:i'm|i am|we're|we are) (?:going|about) to) (?:read|recite|quote)) (?:(?:this|(?:(?:an?|the|this|my|our) )?(?:next |opening |short )?(?:lines?|sentences?|passage|excerpt|question|scene)) )?(?:from|out of) /;
const nextExcerpt=/^(?:(?:the|my|this|your) (?:next |following )?(?:line|sentence|question) (?:comes|is(?: a (?:question|line))?)|here(?:'s| is| comes) (?:a|the) (?:line|passage|question)) from /;
const justRead=/^(?:(?:i was|we were) (?:just |only )?(?:reading|reciting|quoting) (?:it |that )?(?:from|out of)|(?:that|this|the last) (?:question|line|sentence) (?:came|was) from) /;
const literarySource=/^(?:an?|the|this|my|our) (?:[\p{L}'-]+ ){0,2}(?:play|script|screenplay|book|novel|story|poem|musical|monologue|drama)(?: (?:right )?now)?\b/u;
function performedReading(text:string,prior=false,assistant=false) {
  if (!/\b(?:from|out of) /.test(text)) return false;
  const parts=text.split(/([.!?;\n]+)/);
  let question=false,excerpt=false,other=false;
  for(let i=0;i<parts.length;i+=2) {
    const line=parts[i].trim().replace(/^(?:(?:hi|hey|hello|right now|now)[ ,]+){1,2}/,"");
    if (!line) continue;
    // An assistant can be reading on its own. A named line, a shared
    // reading or a task for the listener can still frame the next turn.
    if (assistant && /^i(?:'m| am) (?:just |only |now |currently )?reading (?:from|out of) /.test(line)) continue;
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
// "Role-play club meets today" discusses an activity. It does not ask
// anyone to take a role in this exchange.
export function rolePlaySubject(line:string) {
  return /^role[- ]?play (?:games?|club|committee|team|group|workshops?) (?:meets?|starts?|ends?) (?:today|tomorrow|on \w+|next (?:week|month))$/.test(line) ||
    /^role[- ]?play (?:games? |workshops? )?(?:is|are|was|were) (?:(?:good|great|useful) practice|fun|useful|helpful|interesting|tomorrow)$/.test(line);
}
// Require a direct assignment. "She asked us to stay in character"
// can accompany a live personal question.
function performance(command:string) {
  if (/^(?:do (?:a |some )?)?role[- ]?play\b/.test(command)) return !rolePlaySubject(command);
  if (/^in (?:this|our|the) role[- ]?play,? (?:i|you|we)(?:'ll| will) (?:play|be)\b/.test(command)) return true;
  if (/^(?:rehearse|act out|practi[cs]e|run through|read through) (?:(?:the|a|my|our|your|this|these) )?(?:scene|script|lines?|dialogue|conversation|next|following)\b/.test(command)) return true;
  if (/^(?:pretend (?:you|we|i|to be)|(?:stay|be|remain) in character|act as (?:an?|the|my|our)|(?:play|take) (?:a|the) role (?:of|in (?:the|my|our) (?:next|following)))\b/.test(command)) return true;
  if (/^(?:we(?:'ll| will) )?take turns (?:quoting|reading|reciting|performing) (?:the |our )?(?:lines?|dialogue|parts?)\b/.test(command)) return true;
  if (!nextLine.test(command)) return false;
  // The timing can precede the task, as in "When I ask the next
  // question, act as a teacher." Keep past reports and topics separate.
  if (/^(?:my|the|this|our) (?:next|following) \w+ is (?:about |for (?:an? |the |our )?role[- ]?play (?:club|committee|team|group|workshop)\b)/.test(command) ||
      /^(?:(?:i|we) needed to|(?:[\p{L}'-]+ ){1,3}(?:asked|told|said)|how (?:do|can|should))\b/u.test(command)) return false;
  return /\b(?:pretend|act as|in character|role[- ]?play|play (?:a|the) role)\b/.test(command) ||
    /\b(?:answer|reply|respond|speak)\b.{0,52} as (?:(?:an?|the|my|our)\b|(?!yourself$|usual$|you$|before$|\w+ly$)[\p{L}'-]+$)/u.test(command);
}

type Voice="current"|"user"|"assistant";
function assignedLine(raw:string,voice:Voice,continuing:boolean) {
  const line=raw.trim().replace(/\s+/g," ");
  if (!line) return false;
  const command=line.replace(taskLead,"");
  const head=command.split(/ *[:—–] */,1)[0];
  const request=head.replace(/,? (?:for me|please)$/,"").replace(/^take (.+) and (\w+) it$/,"$2 $1");
  const material=assignedText(request) ?? (head!==command ? assignedText(command) : undefined) ??
    /^mind (?:translating|rewriting|reading|repeating|proofreading) (.+)$/.exec(head)?.[1];
  if (material && severalLines.test(material)) return true;
  if (continuing) return false;
  // A separate line can identify the next turn as supplied text.
  // Leave a previous user's already supplied quotation in that turn.
  if (/^the following is (?:just |only )?a (?:quote|quotation|test sentence|sample|translation)$/.test(head) &&
      (voice!=="user" || !command.slice(head.length).replace(/^ *[:—–] */,""))) return true;
  if (/^repeat after me(?:$|[:,—–]|\s+…| (?:slowly|carefully|please|word for word)\b)/.test(command)) return true;
  if (/^here(?:'s| is| comes) (?:your cue|(?:your|our|the) next line)(?:$|[:—–])/.test(command)) return true;
  if (performance(command) || head==="rehearse") return true;
  if (material) {
    if (nextLine.test(material) || comingNext.test(material)) return true;
    // A user may already have given the entire passage to edit. An
    // assistant can assign the same words for the user to perform.
    const supplied=command.slice(head.length).replace(/^ *[:—–] */,"");
    if (thisLine.test(material) && (voice!=="user" || !supplied || /^(?:repeat|say|read) /.test(head))) return true;
  }
  const upcoming=/^i(?:(?:'m| am) (?:going|about) to|'ll| will) (.+)$/.exec(head)?.[1];
  if (upcoming) {
    if (/^quote (?:a|the|my) (?:character|speaker)$/.test(upcoming)) return true;
    if (/^(?:write|say|send|read) (?:you )?a (?:line|sentence|question|message) (?:for you )?to (?:translate|rewrite|repeat|proofread)$/.test(upcoming)) return true;
    const target=assignedText(upcoming);
    if (target && (/^your next \w+$/.test(target) && nextLine.test(target) || comingNext.test(target))) return true;
  }
  // "My next question is for a rehearsal" differs from a question
  // about an upcoming rehearsal. Match a whole introduction.
  return /^(?:(?:my|the|this|our|your) (?:next|following) (?:question|sentence|message|line|prompt) (?:is|will be) (?:for|from|part of) (?:an? |the |my |our )?(?:example|exercise|rehearsal|script|role[- ]?play|translation|play|novel)|(?:an?|the|my|our) (?:example|sample question|practice question|rehearsal line) comes next)$/.test(head) ||
    /^(?:(?:the|this|my|your) (?:next|following) (?:question|sentence|line|message|prompt)|what follows) (?:comes from|is (?:from|(?:just |only )?(?:an? |the )?(?:quote|quotation|excerpt|example|line|translation|rehearsal|test sentence|script|role[- ]?play|made up|invented|fabricated|fictional)))\b/.test(head);
}

// The two roles may be introduced in separate sentences. A single
// description of someone playing something is not an assignment.
const roles=/^(?:you(?:'re| are) playing|you(?:'ll| will) play) (?:an?|the|my) [\p{L}-]+(?: [\p{L}-]+)?(?:[.!;] | and )i(?:'ll| will) (?:play|be) your [\p{L}-]+(?: [\p{L}-]+)?(?:$|[.!;:])/u;
function introducesLine(text:string,voice:Voice,continuing=false) {
  if (!continuing) {
    if (performedReading(text,voice!=="current",voice==="assistant") || roles.test(text.trim())) return true;
    const sent=/^i(?:'ll| will) (?:send|give|read|tell) you (?:my|the) next (?:question|line|sentence|message)[.!;] ([^.!?;\n]+)/.exec(text.trim());
    if (sent && pendingTask.exec(sent[1].replace(taskLead,""))?.[1]==="it") return true;
  }
  return text.split(/[.!?;\n]+/).some(s=>assignedLine(s,voice,continuing));
}

function restrictedFollowup(previous:string) {
  if (introducesLine(previous,"user")) return true;
  if (!nextLine.test(previous)) return false;
  // A question about checking one's own writing assigns no text.
  const selfCheck=checkWording.exec(/^should i (.+)\?$/.exec(previous.trim())?.[1]??"")?.[1];
  if (selfCheck && /^my next (?:question|line|message|sentence|reply)$/.test(selfCheck)) return false;
  if (instruction(previous) || [...limit,...demonstration].some(rule=>rule.test(previous))) return true;
  return previous.split(/[.!?;\n]+/).some(raw=>{
    const line=raw.trim();
    return nextLine.test(line) &&
      /^(?:for|on) (?:my |the )?(?:next|following) \w+,? (?:please )?(?:(?:just |only )?(?:say|answer) (?:yes|no)|no (?:(?:personal|prior|past) )?(?:history|memory|context|lookup))\b/.test(line);
  });
}

// A host can pass the last two turns even when the question is in a
// separate message. Carry a direct veto or a change of speaker over that
// short gap. A one-answer limit expires with that answer. Ignore language
// examples, reported speech and prior discussion of the feature.
const handover=/^(?:(?:now|just|okay|ok|one moment|hang on|wait)[, ]+){0,3}(?:(?:i'm|i am|i'll|i will) (?:(?:just|now) )?(?:hand(?:ing)?|pass(?:ing)?|giv(?:e|ing)) (?:over )?(?:my|our|the|this) (?:keyboard|phone|device|chat|tablet|laptop|account|computer) (?:over )?to |(?:my|our|the) [\p{L}'-]+ (?:is|'s) (?:taking over(?! (?:my|the|our) (?:shift|job|work|class|tasks))|typing now|using (?:my|our|this) (?:account|chat|keyboard|phone))\b)/u;
const waiting=/^(?:(?:yes|ok(?:ay)?|sure|all right),? )?(?:yes|ok(?:ay)?|sure|all right|ready|understood|got it|i understand|i(?:'m| am) (?:ready|listening)|(?:one|give me a) (?:moment|second|minute)|let me try|let's do it|go ahead|hold on|hang on|wait)(?:,? please)?[.!]*$/;
const finished=/^(?:(?:i|we)(?:'ve| have)? finished (?:the|our) (?:rehearsal|exercise|reading|scene)|that was the end of the (?:reading|rehearsal|exercise|scene))[.!]*$/;

// Only the assigned line can keep the role after an edit. A turn
// asking to wait or closing the exercise is outside that assignment.
export function possibleExerciseLine(text:string) {
  const words=unquotedSpeech(text).trim();
  return !waiting.test(words) && !finished.test(words);
}

// Either speaker can introduce an exercise. An acknowledgment from the
// assistant does not consume the user's next line. Only user messages
// can opt out of memory or change recording settings.
export function assignedExercise(recent:readonly {role:string;content:string}[],query?:string) {
  if (query && introducesLine(unquotedSpeech(query),"current")) return true;
  let delivered=false;
  for (let i=recent.length-1;i>=Math.max(0,recent.length-2);i--) {
    const {role,content}=recent[i];
    if (role!=="assistant" && role!=="user") continue;
    if (content.length>16_000) return true;
    const words=unquotedSpeech(content);
    if (introducesLine(words,role,delivered)) return true;
    // An acknowledgment can precede the actual words. Once a line
    // has been given, only an explicit request for several can carry.
    if (role==="user" && finished.test(words.trim())) break;
    if (role==="user" && !waiting.test(words.trim())) delivered=true;
  }
  return false;
}

// “For now” still applies on a follow-up. “For this answer” expires.
const singleAnswer=/\b(?:this (?:one|answer|turn|reply|question|message|time)|just (?:this|once)|today's (?:reply|answer))\b/;
function ongoing(text:string,ended:boolean) {
  if (localHistory(text,true)) return true;
  return text.split(/[.!?;\n]+/).some(raw=>{
    const s=raw.trim().replace(/\s+/g," ");
    if (handover.test(s) || !ended && performance(s.replace(taskLead,""))) return true;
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
  const ended=!!previous && finished.test(unquotedSpeech(previous).trim());
  if (recent.some(line=>ongoing(unquotedSpeech(line),ended))) return "limited";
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

// A short cancellation can follow an otherwise ordinary question.
// Check the whole unquoted tail. “Never mind the date” and “don't
// look it up online” leave the question live. This expires this turn.
const noLookup=/^(?:don'?t|do not) (?:look (?:it|this|that) up|check (?:it|this|that))$/;
const cancelAnswer=/^(?:never ?mind|wait[ ,—–-]+no|(?:don'?t|do not) (?:answer(?: me)?|tell me)|(?:cancel|ignore|disregard|i withdraw) (?:it|that|this|(?:my|that|this|the|both|those|these) (?:requests?|questions?)|what i just asked))$/;
function shortDirection(s:string) {
  let line=s.trim().replace(/(?:(?:,? |[.!] )(?:please|thanks|thank you))?[.!]*$/,"");
  for (let i=0;i<3 && !cancelAnswer.test(line);i++) {
    const rest=line.replace(/^(?:please|actually|wait|sorry|no|on second thought|never ?mind)[ ,.—–-]+/,"");
    if (rest===line) break;
    line=rest;
  }
  return line;
}
function cancelledQuestion(text:string) {
  const end=text.lastIndexOf("?");
  if (end<=0) return false;
  if (text.length-end<=120) {
    const last=shortDirection(text.slice(end+1));
    if (noLookup.test(last) || cancelAnswer.test(last)) return true;
  }
  // A separate no-lookup direction can also precede a live question.
  // “Never mind. Where do I live?” only cancels a previous request.
  const first=text.slice(0,end).split(/[.!;\n—–]/,1)[0];
  return first.length<=120 && noLookup.test(shortDirection(first));
}

export function readRestriction(raw:string) {
  const text=unquotedSpeech(raw);
  // An entire question can disappear under the quote mask. Preserve
  // a named quoted topic or a question asked outside the quotation.
  if (/[?？]/.test(raw) && /^[ …!.,\s:—–;-]*$/.test(text)) return "example";
  if (!text) return;
  if (cancelledQuestion(text)) return "boundary";
  const request=instruction(text);
  if (request) return request;
  if (quotedCorrection(text) || quoteTask.test(text.split(/[.!?;:\n]/,1)[0].trim())) return "example";
  if (text.split(/[.!?;\n]+/).some(s=>handover.test(s.trim()))) return "public";
  if (privacyQuestion.test(text.trimStart())) return "example";
  if (publicAudience(text,raw)) return "public";
  if (limit.some(rule=>rule.test(text))) return "limited";
  if (performedReading(text) || demonstration.some(rule=>rule.test(text))) return "example";
}
