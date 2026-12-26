import {retentionFallback,externalDestination,artifact} from "./retention.ts";
import { localDirection, possibleLocal } from "./local-limits.ts";
import { unquotedSpeech } from "./visibility.ts";

// One way only. A host may stop recording when a person
// withdraws permission. Text can never start recording, authorize a
// deletion, classify a stored message or establish who is speaking.
type Request = "erase" | "settings";
const signal=/\b(?:stor\w*|sav\w*|record\w*|logs?|logg\w*|not(?:es?|ing)|down|hang(?:ing)?|hold(?:ing)?|file|rememb\w*|memori\w*|memory|forget\w*|forgotten|unremember|retain\w*|keep\w*|kept|capture\w*|track\w*|archiv\w*|learn\w*|retention|transcript\w*|purg\w*|drop|wip\w*|delet\w*|eras\w*|remov\w*|clear\w*|trace|preserv\w*|discard\w*|scrub\w*|expung\w*|unlearn\w*|unrecorded|unsaved|unsave|undo|temporary|toss|destroy\w*|reset|collect\w*|strike|strip|trash|gone|know about me|companion|history|profile|permission|consent|rid)\b/;
const erase=/^(?:delete|forget|clear(?: out)?|remove|wipe(?: out)?|erase|purge|drop|discard|scrub|expunge|unlearn|unremember|get rid of) (.+)$/;
const verb=/^(?:remember(?:ing)?|memori[sz](?:e|ing)|sav(?:e|ing)|log(?:ging)?|stor(?:e|ing)|record(?:ing)?|keep(?:ing)?|retain(?:ing)?|archiv(?:e|ing)|captur(?:e|ing)|preserv(?:e|ing)|collect(?:ing)?|learn(?:ing)?(?: about (?:me|us))? from|track(?:ing)?|writ(?:e|ing) down|(?:hang|hold)(?:ing)? on to)(?: or (?:save|record|retain|store|remember|keep|log))?(?: (.+))?$/;
const denied=/^(?:do not|don'?t|never|stop|avoid|quit|skip|refrain from|no(?: more)?|without|not|mind not|promise (?:me )?(?:not to|(?:that )?you (?:won'?t|will not))|i(?:'d| would) (?:rather|prefer|like) (?:it )?(?:if |that )?(?:you |we )?(?:not(?: to)?|didn'?t|don'?t|do not)|i (?:do not|don'?t) want you(?: to)?|i (?:need|want) you not to|you (?:may not|cannot)|i (?:do not|don'?t|won'?t|will not) (?:allow|permit) you to|i(?:'m| am) (?:asking (?:that )?you not(?: to)?|not (?:comfortable|ok(?:ay)?) with you)|i(?:'d| would) appreciate it if you didn'?t|i prefer (?:that )?you (?:do not|don'?t)|you (?:must not|mustn'?t|are not allowed to|can'?t)) (?:ever |be )?/;
const opening=/^(?:(?:please|pls|hey|just|kindly|also|now|actually|maybe|permanently|go back and|let's|we should|go ahead and|(?:would|is) it (?:be )?possible (?:for you )?to|make sure (?:that )?you|do me a favou?r and|(?:could|would|will|can|may) (?:you|we|u)|(?:(?:can|could|may) i|i (?:want|need) to) ask you to|(?:can|could) i have you|(?:i|we) (?:want|need) (?:you |us )to|i(?:'m| am) asking you to|be (?:able|willing) to|i(?:'d| would) like (?:you |us )?to(?! have )) ){1,4}/;
const tail=/(?: (?:please|pls|thanks|ok(?:ay)?|now|anymore|today|later|for good|for me|entirely|right away|this time around|through the end of (?:this|our) (?:chat|conversation)|for (?:a|one) (?:minute|moment|bit|while)|after today|last year|yesterday|while we (?:talk|chat|speak)|until i say otherwise|this time|from now on|from here on|from (?:now|here|this point)(?: forward)?|(?:just )?for (?:a few|the next (?:few|couple of)) minutes|for now|right now|ever|again|here|forever|either|going forward|tonight|permanently|anywhere|in any way|for later|for future (?:use|reference|chats|conversations)|(?:after|once|when) (?:we (?:finish|stop|leave|are done)|we're (?:done|finished)|i (?:leave|log out|log off)|(?:this |our |the )?(?:conversation|chat|session) ends)|(?:for the rest of|beyond|for|in|during) (?:this |our |the )?(?:next |one )?(?:conversation|chat|thread|session|message|exchange|discussion|one|day|morning|afternoon|evening))){1,3}$/;
// Require the object of a command. “Don't save this” can revoke
// permission. “Don't save this file” is about something else.
const casual=/^(?:it|this|that|this one|that one|any of it|a copy|me|us|anything|everything|anything else|anything new|about me|about us|all this|all that|a thing|a word|any more|(?:anything|everything) (?:from|about) (?:today|me|us|(?:my|our) [a-z]+(?: [a-z]+)?))$/;
const noun=/^(?:words?|things?|parts?|bits?|details?|facts?|statements?|information|info|data|stuff|messages?|text|chats?|conversations?|talks?|discussions?|exchanges?|memor(?:y|ies)|(?:chat|conversation) history|history|profile|identity|(?:nick|sur|user|first |last |full |middle |maiden )?name|address|email|phone number|number|birthday|birth ?date|age|location|hometown|family|secrets?|preferences?|stor(?:y|ies)|repl(?:y|ies)|answers?|responses?|questions?|requests?|remarks?|prompts?|sessions?|threads?|transcripts?|notes?|records?|(?:chat )?logs?|traces?)$/;
const determiner=/^(?:(?:that|this|the|these|those|any|all|my|our|your|every|each|one|a single|couple of|recent|second|final|today's|yesterday's|from|of|current|little|next|following|last|first|two|three|four|five|six|few|more|previous|earlier|prior|personal|private|sensitive|past|whole|entire|full|old|new|other|long[- ]term|saved|stored) ){0,5}/;
const qualifier=/ (?:about|from|of|on|between|with) (?:me|us|this|that|today|tonight|here|you|you and me|(?:the|my|our|this|last|today's|yesterday's) (?:(?:last|previous|prior|earlier|next|following) )?(?:family|chats?|conversations?|name|messages?|sessions?|address|meeting|discussion|exchange))$/;
const quantifier=/^(?:(?:any|all|none|some|a word|a bit|a trace|a record|records|the record|the rest|a copy|a transcript|a log|a memory|notes?|no record|no trace|details?|any (?:record|part|notes?)) (?:of|on|about) ){1,2}/;
const speech=/^(?:what|whatever|anything|everything|(?:the |this |that )?(?:(?:last|next|few|couple of) ){0,2}things?|anything that|a (?:single )?word) (?:i(?:'ve| have|'m| am|'ll| was)?|we(?:'ve| have|'re| are| were)?|you(?:'ve| have)?) (?:just |ever |already |about to |going to |might |been )?(?:were told|gave|give|stored|saved|kept|said|say|type|typed|wrote|write|share|shared|tell|told|telling|saying|sharing|mention|mentioned|remember|know|discuss|discussed|talked|talk|send|sent|hear|heard)\b/;
const personal=/^(?:(?:my|our) (?:[\p{L}-]{1,40}'s )?(?:name|address|birthday|phone number|diagnosis|medical history|health information|(?:old |new )?(?:home|work|email|e-mail|street|mailing) address|(?:full|first|last|real) name|date of birth|(?:cell|mobile|passport|account|id|social security) number)|(?:the )?(?:dates|details|location) of (?:my|our) (?:trip|visit|move|wedding|interview|appointment)|where i (?:live|work)|who i am)$/u;
// The object is the person's detail or something they reported here.
// A separate destination such as a form, vault or report is not a profile.
const detail=/^(?:password|passcode|credentials|pin|(?:credit|debit) card (?:details|number)|bank (?:details|account number)|(?:insurance|tax|national id|social security|passport) number|(?:health|medical|financial|contact) (?:details|information|info)|pronouns?)$/;
const retained=/^(?:what|whatever|anything|everything|(?:any |all )?(?:the )?(?:things|notes|information|details|data|memories)) you(?:'ve| have)? (?:have|took|stored|saved|kept|recorded|collected|know|learned|learnt) (?:on|about|of) (?:me|us)(?: today| yesterday| earlier| last night)?$/;
// A named memory can point to a personal topic without naming a
// profile field. Keep the storage object distinct from the topic.
const about=/^(?:memor(?:y|ies)|stor(?:y|ies)|details?|stuff|information|info|notes?|facts?|records?|history|conversations?|chats?|preferences?) (?:about|of|for|from|on) [\p{L}'-]+(?: [\p{L}'-]+){0,8}$/u;
const description=/^(?:stuff|things?|details?|info(?:rmation)?|notes?|facts?|memor(?:y|ies)|data|entr(?:y|ies)|messages?|conversations?|chats?|words?|comments?) (?:that )?(?:i|we|you)(?:'ve| have)? (?:just |been )?(?:said|told|telling|gave|shared|stored|saved|recorded|kept|gathered|collected|learned|know|have|make in)\b/;
const age=/ (?:older than (?:a|one|two|three|\d+) (?:hours?|days?|weeks?|months?|years?)|of mine|(?:linked to|associated with) (?:me|my chats?)|(?:that )?you have on file)$/;
function singleTarget(target:string) {
  const s=target.replace(quantifier,"");
  const topic=s.replace(age,"").replace(qualifier,"")
    .replace(/ (chats?|conversations?|discussions?) we(?:'ve| have)? had$/," $1")
    .replace(/ (?:that )?(?:i|we)(?:'ve| have|'m)? (?:just |(?:am )?going to )?(?:send|give|sent|gave|mentioned|shared|posted|wrote|provided|discussed)(?: (?:with |to )?you)?$/,"");
  if (/^(?:my|our) /.test(s) && detail.test(s.replace(/^(?:my|our) /,"")) ||
      topic!==s && detail.test(topic.replace(/^(?:the|that|this|my|our) /,""))) return true;
  const kind=target.replace(determiner,"");
  return casual.test(s) || /^(?:anything|everything)$/.test(topic) || speech.test(s) ||
    personal.test(s) || retained.test(s) || noun.test(topic.replace(determiner,"")) ||
    about.test(kind) && /\b(?:my|our|me|us|your)\b/.test(target) ||
    description.test(kind);
}
// “My plans for the winter” can be the object of an explicit
// instruction about *your memory*. Without that destination it could
// just as easily be a document. A file command still needs no pause.
function hasTarget(target:string,inMemory=false) {
  // A record can also be the object of an edit to another artifact.
  if (externalDestination(target) || /\b(?:in|on|to|for) .+/.test(target) && artifact(target)) return false;
  const accepted=(s:string)=>singleTarget(s) || inMemory &&
    /^(?:my|our|(?:what|where|who|which|that|how much) (?:i|we)) [\p{L}'-]+(?: [\p{L}'-]+){0,6}$/u.test(s) && !artifact(s) &&
    !/\b(?:logs?|requests?|answers?|reply|response|if|unless|please|or|and|without|not)\b/.test(s);
  if (accepted(target)) return true;
  const items=target.split(" and ");
  return items.length===2 && items.every(accepted);
}
// A request not to include something *from* a memory can limit the
// answer only. Require both the direction and the object of a write.
const destination=/ (to|into|from|in|on|out of|off|for|as) (?:(?:a|my|your|our|the|its|any|long[- ]term|permanent|personal|chat|saved|stored) ){0,3}(?:memor(?:y|ies)|storage|history|notes?|profile(?: you keep(?: for me)?)?|records?|logs?|files? on me|what you (?:remember|know about me))(?: of me)?$/;
const explicitMemory=/\b(?:memor(?:y|ies)|(?:your|my|stored|saved|permanent) (?:records|notes|profile|history)|what you (?:remember|know about me))$/;
const writeTo=/^(?:as|in|into|on|to|for)$/;
const removeFrom=/^(?:from|out of|off)$/;
function privateTalk(line:string) {
  const unrecorded=/^(?:leave|keep) (.+) (?:unrecorded|unsaved)$/.exec(line);
  if (unrecorded) return hasTarget(unrecorded[1]);
  const request=/(?:^| )(?:strictly )?off[- ](?:the[- ])?record(?: (?:for )?a (?:bit|minute|moment|while))?$/.exec(line);
  if (!request) return false;
  const before=line.slice(0,request.index);
  if (!before || /^(?:(?:i(?:(?:'d| would) like| want| need) to |can i |could i |we should )?(?:talk|speak|go|do (?:this|it)|have (?:this|a) (?:conversation|chat|talk)|(?:ask|tell|share|say|discuss) (?:you )?(?:a question|something|this|that|a secret))|(?:we|you)(?:'re| are)|(?:it|this|that)'s)$/.test(before)) return true;
  const target=/^i(?:'d like| would like| want| need) (.+?) (?:kept|to (?:be|stay|remain))$/.exec(before)?.[1]
    ?? /^keep (.+)$/.exec(before)?.[1]
    ?? /^have (.+) (?:be|stay|remain)$/.exec(before)?.[1]
    ?? /^(.+) (?:can|could) (?:stay|remain)$/.exec(before)?.[1]
    ?? /^(?:(?:can|could) )?(.+?) (?:is|stays?|remains?)$/.exec(before)?.[1]
    ?? /^(?:can|could) (.+) be$/.exec(before)?.[1]
    ?? /^(.+) (?:should|must|needs? to) (?:be|stay|remain)$/.exec(before)?.[1];
  return !!target && hasTarget(target);
}
const turnOff=/^(?:(?:turn|switch) off|disable|pause|stop|suspend|opt out of|i(?:'m| am) opting out of) (?:your |the |all )?(?:new |future |history |chat )?(?:memory(?: updates?)?|memories|recording|logging|storage|saving|note[- ]taking|companion)(?: feature| mode| setting)?$/;
const switchedOff=/^(?:(?:turn|switch|leave|keep|(?:talk|chat|do (?:this|our) (?:chat|conversation)) with) (?:your |the )?(?:memory|companion|recording|saving|logging)(?: feature)? (?:(?:turned|switched) )?off|i (?:want|need) (?:your |the )?memory (?:(?:turned|switched) off|disabled))$/;
const noRecord=/^(?:(?:i want )?no (?:more |permanent |long[- ]term )?(?:logs?|logging|recording|saving|notes|transcript|record|storage|retention|new memories)|i (?:don'?t|do not) want (?:to be recorded|(?:to leave )?a (?:record|transcript|trace)))(?: (?:on|of|from) (.+))?$/;

function recordingAction(action:string) {
  const dest=destination.exec(action);
  const writing=dest && writeTo.test(dest[1]);
  const filing=action.endsWith(" on file");
  const line=writing || filing
    ? action.slice(0,writing ? dest.index : -" on file".length).replace(/ here$/,"") : action;
  // “In memory” is also a programming term. Bare data and
  // unattributed worksheet answers need a conversational referent.
  if (dest?.[0]===" in memory" && / (?:data|text|records?|messages?|logs?)$/.test(line) &&
      !/\b(?:my|our|personal|private)\b/.test(line)) return false;
  if (/^writ(?:e|ing) (?:down )?(?:the|these|those) (?:answers?|questions?|prompts?)(?: down)?$/.test(line)) return false;
  if (/^(?:creat(?:e|ing)|mak(?:e|ing)|updat(?:e|ing)) (?:(?:your|a|any|new|more) ){0,3}memor(?:y|ies)$/.test(line) ||
      writing && explicitMemory.test(dest[0]) && /^(?:writ(?:e|ing)|add(?:ing)?)$/.test(line)) return true;
  if (/^learn(?:ing)? (?:[a-z]+ ){0,2}(?:facts?|information|details?) about (?:me|us) from (?:this|our|the) (?:chat|conversation|discussion|thread|session)$/.test(line)) return true;
  if (writing && /^keep(?:ing)? (?:.+) (?:saved|stored)$/.test(line))
    return hasTarget(line.replace(/^keep(?:ing)? /,"").replace(/ (?:saved|stored)$/,""),explicitMemory.test(dest[0]));
  const request=verb.exec(line);
  if (request) {
    if (request[1]) return hasTarget(request[1],!!writing && explicitMemory.test(dest[0]));
    return /^(?:recording|logging|saving|remembering|storing|record|save|log|store)$/.test(line);
  }
  const notes=/^(?:take|taking|make|making) (?:any |a )?(?:permanent |lasting )?(?:notes?|record)(?: (?:about|of|on) (.+))?$/.exec(line);
  if (notes) return !notes[1] || hasTarget(notes[1]);
  const memory=/^(?:make|create|creating|making) (?:a |any |new )?memor(?:y|ies) (?:of|about|from) (.+)$/.exec(line)?.[1];
  if (memory) return hasTarget(memory,true);
  const object=/^(?:write|writing) (.+) down$/.exec(line)?.[1]
    ?? /^file (.+) away$/.exec(line)?.[1]
    ?? (writing || filing ? /^(?:put(?:ting)?|add(?:ing)?|commit(?:ting)?|fil(?:e|ing)|enter(?:ing)?|send(?:ing)?|writ(?:e|ing)|copy(?:ing)?|includ(?:e|ing)|document(?:ing)?|turn(?:ing)?|treat(?:ing)?) (.+)$/.exec(line)?.[1] : undefined);
  return !!object && hasTarget(object,!!writing && explicitMemory.test(dest[0]));
}

// A shared negative can govern both directions. In “don't use my
// history or save this” the second verb has its own object. “Don't
// save or share this file” has just one object for both verbs.
const consult=/^(?:us(?:e|ing)|read(?:ing)?(?: from)?|check(?:ing)?|shar(?:e|ing)|look(?:ing)? (?:at|up|through)|pull(?:ing)?|refer(?:ring)? to|draw(?:ing)? on|bring(?:ing)? up|access(?:ing)?|mention(?:ing)?|consult(?:ing)?)(?: (.+))?$/;
function deniedActions(action:string) {
  if (recordingAction(action)) return true;
  const pair=/^(.+?) (?:or|and) (.+)$/.exec(action);
  if (!pair) return false;
  const [,first,second]=pair;
  if (/^keep (?:me|us) here$/.test(first)) return recordingAction(second);
  if (consult.test(first)) {
    if (recordingAction(second)) return true;
    return /\b(?:notes|memories)$/.test(first) && /^(?:make|making|create|creating) (?:any )?new ones$/.test(second);
  }
  const read=consult.exec(second);
  if (!read) return false;
  const write=verb.exec(first);
  return write && !write[1] && read[1] ? hasTarget(read[1]) : recordingAction(first);
}

function optedOut(line:string) {
  const withdrawn=/^(?:my|your) (?:consent|permission) to (.+) (?:is|has been) (?:revoked|withdrawn)$/.exec(line);
  if (withdrawn) return deniedActions(withdrawn[1]);
  const veto=/^(?:(?:i|we)(?:'m| am| are| have|'ve)? (?:hereby )?(?:withdrawing|withdraw|revoking|revoke|take back|taking away|not giving|no longer(?: give)?|do not give|don'?t give|never gave|do not grant|don'?t grant|do not|don'?t|never)(?: you| my| our| your)? (?:consent(?:ed)?|permission) (?:to|for)|you (?:do not|don'?t|no longer) have (?:my )?permission to) /.exec(line);
  if (!veto) return false;
  const action=line.slice(veto[0].length).replace(/^(?:you(?: to)?|your) /,"");
  const scope=/^(?:the )?(?:storage|retention|recording) of (.+)$/.exec(action)?.[1];
  return /^(?:memory|storage|note[- ]taking|being recorded)$/.test(action) || deniedActions(action) ||
    !!scope && hasTarget(scope) || passiveRequest(action,true)==="settings";
}

function passiveRequest(line:string,without=false,inMemory=false):Request|undefined {
  const past=/ (recorded|stored|saved|logged|kept|preserved|retained|remembered|archived|collected|captured|forgotten|deleted|erased|removed|wiped|cleared|scrubbed|purged|destroyed|gone)(?: (?:about|of) (?:me|us))?$/.exec(line);
  if (!past) return;
  const before=line.slice(0,past.index);
  // “I don't want this deleted” asks for the opposite.
  if (/^(?:forgotten|deleted|erased|removed|wiped|cleared|scrubbed|purged|destroyed|gone)$/.test(past[1])) {
    if (without) return;
    const request=/^(?:i(?:'d like| would like| want| need)(?: to have)?|i(?:'d| would) rather have|(?:can|could) i (?:have|get)) (.+?)(?: to be)?$/.exec(before);
    const object=request?.[1] ?? /^make sure (.+) (?:is|gets?)$/.exec(before)?.[1]
      ?? /^(.+) (?:must|should|needs? to) be$/.exec(before)?.[1];
    if (object && /\b(?:not|never|don'?t|won'?t|aren'?t|isn'?t|cannot|can'?t)\b/.test(object)) return;
    if (object && hasTarget(object,inMemory)) return "erase";
    return;
  }
  const target=without ? before.replace(/^having /,"").replace(/ (?:being|to be)$/,"")
    : /^i (?:(?:do not|don'?t) want|wouldn'?t like|(?:can'?t|cannot) have) (.+?)(?: to be| being)?$/.exec(before)?.[1]
    ?? /^i(?:'d| would)? (?:rather|prefer) not (?:to have|having) (.+)$/.exec(before)?.[1]
    ?? /^i(?:'m| am) not (?:comfortable|ok(?:ay)?) with (.+) being$/.exec(before)?.[1]
    ?? /^i(?:'d| would) (?:rather|prefer) (.+) (?:didn'?t get|wasn'?t|weren't|not (?:to )?be)$/.exec(before)?.[1]
    ?? /^make sure (.+) (?:never gets?|is never|isn'?t|is not)$/.exec(before)?.[1]
    ?? /^(?:make sure )?(.+) (?:mustn'?t|shouldn'?t|must not|should not|must never|should never|doesn'?t|won'?t|will not|can'?t|cannot) (?:be|get)$/.exec(before)?.[1]
    ?? /^(?:make sure )?(none of .+|nothing(?: .+?)?) (?:(?:should|must|will|is to) (?:ever )?be|gets?|is)$/.exec(before)?.[1]?.replace(/^nothing\b/,"anything");
  if (target && hasTarget(target,inMemory)) return "settings";
}

// Resolve only a direct appeal to the listener. A reported request, a
// speaker's own wish to forget, and a conditional story keep their framing.
// The caller still has to check the verb, its direction and its whole object.
const refusal=/^(?:i(?:'d| would)? (?:rather|prefer) (?:it )?(?:if |that )?(?:you|we) (?:not(?: to)?|didn'?t|don'?t|wouldn'?t)|i(?:'d| would) (?:be grateful|appreciate it|feel (?:better|safer|more comfortable)) if (?:you|we) (?:didn'?t|wouldn'?t)|i(?:'m| am) asking you not to|(?:(?:would|do) you )?mind if we (?:didn'?t|don'?t)|(?:can|could) we agree (?:that )?you (?:won'?t|will not)) /;
export const directRefusal=(s:string)=>s.replace(refusal,"don't ");

// "If you deleted" in a present appeal expresses a desired outcome.
// Require a preference addressed directly to the listener.
// The resulting verb and its complete object still need to match.
const wish=/^(?:i(?:'d| would) (?:(?:rather|prefer)(?: it)?(?: if)?|(?:appreciate it|like it|love it|be (?:happier|grateful|relieved)|feel (?:a lot |much )?(?:better|safer|more comfortable)) if)|it(?:'d| would) (?:help|be (?:great|good|better|helpful)) if) you /;
function preference(value:string) {
  const prefix=wish.exec(value);
  if (!prefix) return directRefusal(value);
  return value.slice(prefix[0].length)
    .replace(/^(?:didn'?t|wouldn'?t|would not|did not|not(?: to)?) /,"don't ")
    .replace(/^(delet|eras|wip|remov|purg)ed /,"$1e ")
    .replace(/^forgot /,"forget ")
    .replace(/^cleared /,"clear ")
    .replace(/^(?:could|would) /,"");
}

function control(value:string):Request|undefined {
  value=preference(value);
  // A question about future access can itself express concern about an ending.
  if (/^(?:will|would|could|can) you .+ (?:if|unless)\b/.test(value) ||
      /^will you (?:be able to |ever )?forget\b/.test(value) && !/\bplease\b/.test(value) ||
      /^(?:will|would|could|can) you (?:remember|forget) (?!none of ).+ (?:once|when|after|if|tomorrow|next|in a year|for good)\b/.test(value) ||
      /^(?:(?:you (?:can'?t|cannot)|(?:can|could) you not|i(?:'d| would) (?:rather|prefer|like) not(?: to)?) remember|i(?:'d| would) like to forget)\b/.test(value)) return;
  const command=value.replace(/^i think (?=i(?:'d| would) like you to )/,"")
    .replace(/^(?:can|could) we (?:have|get) /,"can i have ")
    .replace(/^i('d| would)? (?:really|just|absolutely) /,"i$1 ")
    .replace(/^(?:any chance you (?:could|can)|(?:is it|would it be) (?:ok(?:ay)?|cool|all right|alright) if we|(?:(?:do|would) you )?mind if we|um+) /,"")
    .replace(opening,"")
    .replace(/^i(?:'m| am) uncomfortable with you /,"don't ")
    .replace(/^no need to (?!stop |avoid )/,"don't ")
    .replace(/^hold off on /,"avoid ")
    .replace(/^(?:do you mind not|try not to|refrain from trying to|make sure (?:to never|never to)) /,"don't ")
    .replace(/^i(?:'m| am) no longer (?:comfortable|okay) (?:letting|with) you /,"don't ")
    .replace(/^mind (delet|remov|wip|eras|purg)ing /,"$1e ")
    .replace(/^mind forgetting /,"forget ")
    .replace(/^ensure (?:that )?/,"make sure ")
    .replace(/^i (?:don't|do not) agree to /,"i don't consent to ")
    .replace(/^agree not to /,"do not ")
    .replace(/^i(?:'d| would) (?:prefer|like) (?:it )?if you (?:could|would) /,"")
    .replace(/^(?:(?:would|is) it (?:be )?possible for you|ask you) not to /,"do not ")
    .replace(/^make it so (?:that )?/,"make sure ");
  if (command===value && /^(?:not|without) /.test(value)) return;
  // In a farewell, "keep me here" asks the listener to let the
  // speaker go. Check the complete clause before stripping "here".
  // Other objects, storage destinations and separate requests still count.
  if (/^(?:don'?t|do not) keep (?:me|us) here(?: please| thanks)?$/.test(command)) return;
  // A time limit can qualify an otherwise complete instruction.
  // Retain its object, including any file or output destination.
  const line=command.split(/ (?:because|so that|and without (?:using|reading|checking)|(?:before|when|until|while|till|unless|whenever)(?= (?:i|we)\b)) /,1)[0].trimEnd().replace(tail,"");
  // A request can put the thing to be withheld first. Do not invert a
  // statement about something the speaker wants forgotten or preserved.
  const unwanted=/^(.+) (?:isn'?t|aren'?t|is not|are not) something i want you to (?:remember|save|record|store|keep)$/.exec(line)?.[1];
  if (unwanted && hasTarget(unwanted)) return "settings";
  // A request to ask first withholds recording for now. Only a later
  // explicit host decision can start another session with capture.
  const conditional=/^(?:always )?(?:ask|check)(?: (?:with )?me)? (?:first )?before (?:you )?(.+)$/.exec(line);
  if (conditional && recordingAction(conditional[1])) return "settings";
  if (/^undo (?:the|that|your) (?:last |new )?memory you (?:just )?(?:made|saved|created)$/.test(line)) return "erase";
  // A rule for new memories can apply for an entire conversation or
  // until the speaker explicitly opts back in elsewhere.
  if (/^no (?:more |new |saved )memories(?: unless i .+)?$/.test(line) ||
      /^no (?:more )?(?:saved memory|memories from (?:here|now) on out)$/.test(line) ||
      /^(?:skip|pause|stop) (?:the |this )?memory updates?$/.test(line)) return "settings";
  const none=noRecord.exec(line);
  if (privateTalk(line) || turnOff.test(line) || switchedOff.test(line) || optedOut(line) ||
      line!==value && /^(?:memory|chat (?:logging|history)|recording|saving) (?:off|disabled|paused)$/.test(line) ||
      /^no (?:more )?memory$/.test(line) || none && (!none[1] || hasTarget(none[1]))) return "settings";
  const dest=destination.exec(line);
  const subject=dest ? line.slice(0,dest.index) : line;
  const passive=passiveRequest(subject,false,!!dest && explicitMemory.test(dest[0]));
  if (passive && (!dest || (passive==="erase" ? removeFrom : writeTo).test(dest[1]))) return passive;
  const removing=subject.replace(/^(?:do (?=forget )|i (?:want|need) to (?=remove |delete |erase )|i(?:'d| would) prefer (?:that )?you )/,"");
  // Taking a detail *from* memory can be a request to recall it.
  const removal=erase.exec(removing) ||
    /\b(?:saved|stored|retained|memor(?:y|ies)|notes|records)\b/.test(line) && /^(?:throw away|destroy|reset) (.+)$/.exec(removing) ||
    dest && removeFrom.test(dest[1]) && /^(?:strike|strip|clean) (.+)$/.exec(removing) ||
    dest && /^(?:out of|off)$/.test(dest[1]) && /^(?:take|pull|get) (.+)$/.exec(removing);
  // “Drop it” and “drop the subject” end a topic. Treat drop as an
  // erasure request only with a storage destination.
  if (removal && (!dest || removeFrom.test(dest[1]) || dest[1]==="in") &&
      (dest || subject!=="forget it" && !subject.startsWith("drop ") &&
        !/^get rid of (?:it|this|that|me|us)$/.test(subject))) {
    const forget=removing.startsWith("forget ");
    const target=forget ? removal[1].replace(/^about /,"") : removal[1];
    if (hasTarget(target,!!dest && explicitMemory.test(dest[0])) || forget &&
        /^(?:(?:the fact )?that (?:i(?:'m|'ve|'d|'ll)?|we(?:'re|'ve|'d|'ll)?|my|our|you know)|(?:i|we) (?:told|said|mentioned|shared|wrote)) .+/.test(target)) return "erase";
  }
  if (dest) {
    const future=writeTo.test(dest[1]) && explicitMemory.test(dest[0]) &&
      (/^i(?:'d| would)? (?:rather|prefer) (.+?) (?:didn'?t|doesn'?t|not) (?:end up|go)$/.exec(subject)?.[1]
      ?? (dest[1]==="for" ? /^(.+) (?:isn'?t|aren'?t|is not|are not)$/.exec(subject)?.[1] : undefined));
    if (future && hasTarget(future,true)) return "settings";
    if (dest[1]==="out of") {
      const excluded=/^(?:make sure )?(.+) (?:stays?|remains?)$/.exec(subject)?.[1];
      if (excluded && hasTarget(excluded,explicitMemory.test(dest[0]))) return "settings";
      const out=/^i (?:want|need) (.+?)( to (?:stay|remain|be))?$/.exec(subject);
      if (out && hasTarget(out[1],explicitMemory.test(dest[0]))) return out[2] ? "settings" : "erase";
    }
    const target=writeTo.test(dest[1])
      ? /^(?:i can'?t have|i (?:do not|don'?t) want) (.+?)(?: going|(?: to be)? (?:put|added|turned|made|entered|written|copied))?$/.exec(subject)?.[1]
      : dest[1]==="from" ? /^(?:exclude|omit) ((?:this|that|my|our)\b.*)$/.exec(subject)?.[1] ?? /^i (?:want|need) (.+) excluded$/.exec(subject)?.[1]
      : /^(?:leave|keep) (.+)$/.exec(subject)?.[1];
    if (target && hasTarget(target,explicitMemory.test(dest[0])) || writeTo.test(dest[1]) && /^(?:nothing|this (?:part )?isn'?t)$/.test(subject)) return "settings";
  }
  if (/^(?:leave|keep|record|make) (?:no (?:trace|record|notes?)|none) of (?:this|that|me|our (?:chat|conversation))$/.test(line)) return "settings";
  if (/^(?:save|store|record|retain|remember|keep|log) (?:nothing|none of|no)\b/.test(line) &&
      recordingAction(line.replace(/ nothing\b/," anything").replace(/ no /," any "))) return "settings";
  const purpose=/^(?:(?:we|i) (?:(?:need|want) to|can|could) )?(?:(?:can|could|may) i )?(?:talk(?: to me)?|chat|speak|listen|finish|answer|reply|continue|ask (?:something|a question)|tell you (?:something|this)|do (?:it|this)) (?:without (?:you )?|and not )(.+)$/.exec(line)?.[1];
  if (purpose && (deniedActions(purpose) || purpose==="being recorded" || passiveRequest(purpose,true))) return "settings";
  const head=denied.exec(line);
  if (head && deniedActions(line.slice(head[0].length))) return "settings";
}

const introduction=/\b(?:role[- ]?play|(?:practi[cs](?:e|ing|ed)|rehears\w*) (?:a |the |my |this )?(?:line|dialogue|saying|scene)|(?:my|the|this|a) (?:next |following )?(?:line|script|quotation|dialogue|sentence|example|heading|scene) (?:goes|reads|is|says|was)|dialogue for|asked me to repeat|told me to repeat|repeat after me|(?:write|act out) (?:a|the|this) (?:scene|script|dialogue)|(?:translate|rephrase|rewrite|proofread|correct) (?:this|that|the|these|a) (?:next |following )?(?:sentence|line|dialogue|words?|text))\b/;
const report=/(?:\b[\p{L}'-]{1,48} (?:says?|said|asked|told|wrote|read|replied|texted|recited|cried|whispered|muttered|murmured|shouted)|\b(?:said|asked|told|wrote) (?:me|you|us|him|her|them))(?:(?: (?:to|my|our|the|a))? [\p{L}-]+){0,3}(?=[,:] )/u;
const attribution=/[,—–] *(?:(?:(?:my|our|the|an?) )?[\p{L}'-]+ (?:says?|said|asked|wrote|whispered|muttered|murmured|shouted|replied|cried|texted)(?: [\p{L}-]+){0,2}|(?:said|asked|wrote|cried|whispered|replied) (?:(?:my|our|the|an?) )?[\p{L}'-]+)$/u;
const example=/^(?:what if|if|say|quoting|imagine|pretend|suppose|translate|repeat|(?:[\p{L}-]+ )?character:|how (?:can|do|should)|(?:he|she|they|i) (?:asked|said|told|wrote)|(?:in|for) (?:a|the|my|our|this) (?:rehearsal|novel|play|script|scene|story|poem|skit|test case|example|illustration)|(?:do you|you) know the (?:line|phrase|quote)(?=,)|(?:would it be|is it) .{1,20} to ask(?: [a-z]+){0,2}(?=,))\b/u;
// A user may introduce a line of dialogue in a sentence of its own.
// Only stage the next sentence, and do not cross a completed quotation.
const nextTask=/^(?:please )?(?:(?:read|repeat|recite|translate|rewrite|rephrase|proofread|say) (?:what follows|this after me|this in character)|use this as (?:an? )?(?:test case|example|sample)|(?:do the following |a )translation(?: exercise)?)$/;
const stagedLine=/^(?:i was asked to (?:read|repeat|say) this|(?:i'm|i am) quoting (?:someone|somebody|a friend)|(?:my|the|our) (?:story|scene|script|poem) (?:starts|begins) (?:here|like this)|(?:is this|here's) an example|(?:he|she|they) (?:say|says|said|asked|wrote))$/;
const creative=/^(?:(?:would|could|can) you |please |help me ){0,2}(?:write|draft|compose) (?:an?|the|my) (?:song|joke|poem|story|screenplay|scene|dialogue) (?:called|titled|where|in which|that starts|that begins)\b/;
const nextExample=/^(?:(?:please |just |(?:can|could|would) you ){0,3}(?:translate|copy|rewrite|repeat|rephrase|proofread) (?:this|the following)(?: (?:line|phrase|example|sentence))?(?: into [\p{L}-]+)?|here(?:'s| is) (?:a|an|the) (?:example|line|quotation|quote))$/u;
const explained=/^(?:(?:this|that)(?:'s| is| was) (?:just )?(?:a|the|my) (?:line|quote|quotation|example|rehearsal)|those (?:are|were) (?:his|her|their|the actor's) words|(?:please )?(?:translate|rewrite|rephrase|proofread|correct) (?:the |my )?(?:last|preceding|previous) (?:sentence|line|words?))\b/;

// A short line that presents, attributes or asks to edit a sample
// can introduce speech without a quoted span. Only stage one sentence.
const material=/\b(?:dialogue|line|words|translation|text|quote|example|sample|test case|sentence|phrase|script|passage|paragraph|scene|excerpt|scenario)\b/;
const introduce=/^(?:(?:can|could|would|will) you |please |just ){0,2}(?:read|say|pronounce|recite|repeat|translate|rewrite|proofread|rephrase|consider|imagine|this is (?:the|an?) (?:next )?(?:line|dialogue|script|sentence|example)|here(?:'s| is)|for example|i need a translation|(?:the|my)(?: next)? (?:line|words|character|sentence|script|dialogue))\b/;
const cited=/^(?:(?:is|was) (?:that|this|the) .{0,36}(?:correct|grammatical|line|dialogue|sentence)|(?:that|this)(?:'s| is| was) (?:dialogue|what .{1,32} (?:said|wrote))|how (?:do|would) you (?:say|translate) (?:that|this) in )\b/;
function stagedSpeech(s:string) {
  const first=s.split(/[:,]/,1)[0];
  return first.length<=128 && (introduce.test(first) && material.test(first) ||
    /\b(?:quoted as saying|(?:my|the) cue is this|(?:asked|told) (?:us|you|me) to (?:say|repeat|read)|as a test)$/.test(first));
}

// A command in a quotation is inert. A genuine request can arrive
// after another sentence, before a long disclosure or in a new clause.
function* directSentences(spoken:string) {
  const sentences=spoken.split(/[;.!?。؟\n]+/u);
  let staged=false;
  for (let i=0;i<sentences.length;i++) {
    const s=sentences[i].trim().replace(/\s+/g," ").replace(/^if (?:possible|you can|that(?:'s| is) okay), /,"");
    if (!s) continue;
    const script=staged;
    const next=sentences[i+1]?.trim()??"";
    const intro=introduction.test(s) || stagedSpeech(s) || nextExample.test(s) || nextTask.test(s) || stagedLine.test(s);
    staged=intro && !s.endsWith("…");
    if (script || intro || creative.test(s) || attribution.test(s) || example.test(s) ||
        explained.test(next) || cited.test(next)) continue;
    yield s;
  }
}

export function localHistory(spoken:string,prior=false) {
  if (!possibleLocal.test(spoken)) return false;
  for (const s of directSentences(spoken)) {
    const limit=localDirection(s);
    if (limit==="history" || limit==="once" && !prior) return true;
  }
  return false;
}

export function recordingRequest(text:string):Request|undefined {
  const spoken=unquotedSpeech(text);
  const english=signal.test(spoken), multilingual=possibleLocal.test(spoken);
  if (!english && !multilingual) return;
  for(const s of directSentences(spoken)) {
    const local=multilingual && localDirection(s);
    if (local==="settings" || local==="erase") return local;
    // On long turns avoid checking every unrelated sentence for commands.
    if (!english || spoken.length>480 && !signal.test(s)) continue;
    // “Forget what I said, please” has its instruction before the comma.
    // “She said, forget me” has the instruction in someone else's words.
    const quoted=report.exec(s);
    const object=quoted && /\b(?:what|whatever|anything|everything|things?) $/.test(s.slice(0,quoted.index));
    const direct=(quoted && !object ? s.slice(0,quoted.index+quoted[0].length) : s)
      .replace(/^no (?:(?:my|past|chat|previous) )?(?:history|memory|context) (?:or|and) /,"");
    for(const part of direct.split(/[,—–]| (?:but |and (?=please |don'?t |do not |never |stop |(?:save|record|keep|store|remember) (?:nothing|none of|no)\b))/)) {
      const clause=part.trim().replace(/^(?:so|and|but|then) /,"").replace(/^(?:one (?:thing|request|condition)|for privacy|quick request|important): */,"")
        .split(":",1)[0].trimEnd();
      if (clause.length>480) continue;
      const request=control(clause);
      if (request) return request;
    }
    if (!quoted) {
      const fallback=retentionFallback(s);
      if (fallback) return fallback;
    }
  }
}
