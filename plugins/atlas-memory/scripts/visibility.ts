import { intendedDistribution } from "./distribution.ts";

// Pure, bounded checks used by both the local Claude hook and Atlas.
// They can withhold history. They never establish speaker identity,
// permissions or a new memory.
const plainQuotes=(text:string)=>text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"');
export const normalizeSpeech=(text:string)=>plainQuotes(text.normalize("NFKC").toLowerCase());
// A missing delimiter hides the rest. Retain a gap so deleting a quotation
// cannot join words on either side into a new first-person statement.
export function maskQuotations(text: string, balance?:{closed:boolean}): string {
  let result = "", end = "", start = 0, width = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (end && ch === "\\") { i++; continue; }
    if (ch === "'" && /[\p{L}\p{N}]/u.test(text[i - 1] ?? "") &&
      (!end || /[\p{L}\p{N}]/u.test(text[i + 1] ?? ""))) continue;
    let count = 1;
    if (ch === "`" || ch === "~") while (text[i + count] === ch) count++;
    if (end) {
      if (ch === end && count >= width) {
        if (/[.!?]/.test(text[i - 1] ?? "")) result += ". ";
        start = i + count;
        end = "";
      }
    } else if (ch === "`" || (ch === "~" && count >= 3) || ch === '"' || ch === "'" || ch === "«" || ch === "「" || ch === "『") {
      end = ch === "«" ? "»" : ch === "「" ? "」" : ch === "『" ? "』" : ch;
      width = count;
      result += text.slice(start, i) + " … ";
    }
    i += count - 1;
  }
  if (balance) balance.closed=!end;
  return end ? result : result + text.slice(start);
}

function spoken(s:string) {
  return maskQuotations(s).replace(/^[ \t]*>.*$/gm,"").replace(/[ \t]+/g," ");
}
export function unquotedSpeech(s:string) {
  return spoken(normalizeSpeech(s));
}

// A borrowed account and a live audience have different lifetimes.
// Being alone says nothing about who owns the account.
const borrowed = [
  /\b(?:i am|i'm) (?:a |an |the )?(?:guest|visitor|friend|colleague) (?:using|on|borrowing)\b/,
  /\b(?:i'm|i am) (?:using|borrowing|on) (?:[\p{L}-]+'s|my .{1,24}'s|somebody else's|someone else's|another person's) (?:tablet|computer|laptop|account|phone|device|login|chat)\b/u,
  /\b(?:this|it|that|this (?:chat|account|phone|conversation|device)) (?:belongs to|is owned by) (?:my|someone|another)\b/,
  /\b(?:i am|i'm) not (?:the (?:account )?owner|using my (?:own )?account)\b/,
];

const audience = [
  // A shared view may have no possessive. Restrict an actual screen,
  // leaving a discussion of screen sharing or a screen design alone.
  /^(?:i'm|i am|we're|we are) (?:(?:still|now|currently|just) )?(?:sharing|streaming|projecting|mirroring|casting|presenting) (?:a|one|the same|a single) (?:(?:computer|laptop|phone|browser|desktop) )?(?:screen|window|tab|display|monitor|desktop)(?=$|[,—:?!]| (?:here|now|together|with|to|at the moment|right now|on|while|during|throughout|in|for|and|so|that shows|showing)\b)/,
  /\b(?:sharing|streaming|broadcasting|mirroring|projecting|presenting|showing|recording|beaming|about to (?:screen[- ]?share|share|stream)) (?:(?:all|part|parts|some) of )?(?:(?:my|the|our|some|these|those) [\p{L}'-]+ |everyone |someone |somebody |people |them )?(?:my|our|this|the|your) (?:(?:whole|entire|full|current|main|browser|desktop|computer|phone|laptop) )?(?:screens?|chat|threads?|desktop|browser|windows?|tabs?|conversation|display|replies|answers?)\b(?! (?:designs?|layouts?|sizes?|protectors?|resolution|wallpaper)\b)/u,
  /\b(?:i'm|i am|we're|we are|you're|you are|i have you|i've got you) (?:currently |live |still |now )?(?:on (?:a |the )?(?:live[- ]?stream|speaker(?:phone)?|projector|conference call)|screen[- ]?sharing|live on (?:air|camera|stream))\b/,
  /\b(?:screens?|chat|window|thread|conversation|message|display|meeting|captions?|reply|call|laptop|desktop|device) (?:is|are|will be) (?:still |now |currently )?(?:being )?(?:shared|mirrored|public|recorded|broadcast|projected|streamed|visible to|on (?:a |the )?(?:projector|big screen|public display))\b/,
  /\b(?:can|could|will|is|are) (?:also |all |still |now |currently )?(?:(?:see|read|hear|watch|watching|recording|reading|seeing) (?:everything|every word|(?:this|my|our|the|your|whatever|what you) (?:chat|screen|reply|replies|responses?|answers?|messages?|words|write|type|say|send))|(?:looking|reading|watching) (?:this )?over my shoulder)\b/,
  /\b(?:for|on|with|to|in) (?:a |an |the |this |our )?(?:public (?:post|podcast|feed|forum|reply|channel|screen|chat|presentation)|shared (?:screen|laptop|monitor|computer|display)|live audience)\b/,
  /\b(?:(?:while|until) (?:my |the )?(?:guests?|projector|audience|visitors?|colleagues?)\b|show (?:the|our|this) audience|(?:others|guests|people|everyone|someone|they) (?:can see|are watching|are listening|is listening))\b/,
  /\bscreen[- ]?shar(?:e|ing) (?:is )?(?:still |currently |now )?(?:on|active|running|live|enabled)\b/,
];

function visible(text:string) {
  return text.replace(/\s+/g," ").replace(/\b(?:have not|haven't|never) stopped (sharing|casting|streaming|broadcasting)\b/g,"still $1")
    .replace(/\bthey're\b/g,"they are")
    .replace(/\b([\p{L}]+)'s (?=(?:being |still |reading |watching |looking |listening |recording ))/gu,"$1 is ")
    .replace(/\b(?:not|no longer|stopped|finished|done|wasn't|quit|haven't started) (?:screen[- ]?sharing|sharing (?:my|our|the|this) (?:(?:whole|entire) )?(?:screen|window|chat|display|desktop|tab|browser|conversation))\b/g," ")
    .replace(/\b(?:(?:no one|nobody)(?: else)? (?:can|is)|i can) (?:see|read|hear|watch|reading|looking|watching)\b/g," ");
}

// Direct announcements can restrict the next read. Short setup phrases
// and sentence breaks are common in messages dictated during a call.
const setup=/^(?:(?:hi|hey|fyi|also|heads up|just so you know|please note|btw|by the way|remember|careful|warning|for context|for now|right now|at the moment|at present|currently|so|and|but|now|yes|ok(?:ay)?(?! to ))[ ,:–—-]+){0,4}/;
const reattributed=/^(?:that|it|this) (?:is|was) (?:just )?(?:a|the|my) (?:line|example|quote|rehearsal)\b/;

// A question about setting up a share, an attribution and a report
// about yesterday differ from a warning about this conversation.
const discussion=/^(?:if|unless|suppose|imagine|pretend|when|would it be legal|what if|i had a dream|i remember|i was told|i'm listening to|how (?:can|would|could|to|do|should)|why|should|would you|do i|i was|i'd never|we were|i'm (?:training|planning|worried about|thinking of)|we discussed|we talked about|translate|rewrite|i wish|i hate|i use screen[- ]?sharing|is there (?:a|an)|as though|i'm not on air|i mentioned|for (?:my|the|an) audition|in (?:my|the) (?:script|scene|example|book|novel|story)|(?:what|who|when|where) (?:was|were|will))\b/;
const past=/\b(?:yesterday|tomorrow|last (?:week|year|night)|next (?:week|year|month)|won't be sharing|months since|no longer|not on speaker(?:phone)?|never shared|no (?:broadcast|recording|feed|stream) is|(?:she|he|i|it|they) was sharing|(?:screen|speaker|projector) is (?:off|down|broken)|(?:you|i'm|we're) not on speaker|not in public or sharing|haven't started|was (?:watching|looking)|was using|once borrowed|was reading|i thought (?:about|.{1,30} could)|i almost|i said (?:i was|i'm)|mentioned (?:going|sharing)|isn't shared|don't need to share|later today|hasn't been|used to|screen[- ]?shar(?:e|ing) (?:has ended|is over))\b/;
const notAccess=/\b(?:nobody in (?:the|our) \w+ has|no more screen[- ]?shar(?:e|ing)|(?<!not the )only (?:one|person) (?:looking|reading|who can)|only i (?:can|have|see)|nobody but me|(?:i|we)(?:'m| am|'re| are) (?:wearing|reading|on|using) .{1,36}(?:in private|privately|on my own)|(?:stopped|finished|done) sharing|(?:my|our) own (?:phone|account|screen)|(?:only (?:shows?|showing)|only to) (?:a |the )?(?:map|slides?|photos?|chart)|sharing's off|(?:this|our) (?:chat|conversation|thread) is on (?:a |my )(?:separate )?private (?:screen|device|tablet|phone)|disconnected from (?:the|my|our) (?:tv|display|projector|screen)|(?:disconnected|stopped|turned off|ended|unplugged|cut|blanked) (?:my|our|the) (?:remote |public |live )?(?:projector|display|broadcast|share|screen|monitor|webcast|show|stream|tv|captions|session))\b/;
const replyFlag=/\b(?:my|our|the) (?:guests?|visitors?|friends?) (?:is|are) (?:still |all )?here\b|\b(?:has|have|got) (?:the|this|our) (?:chat|exchange|answers|replies) (?:up |open )?on (?:her|his|their) (?:screen|desktop|computer|laptop|phone)\b/;
const continuation=/\b(?:audience|crowd|friends?|neighbou?rs?|guests?|visitors?|team|trainees?|everyone|folks|crew|somebody|someone|people|group|kids|parents|coworkers?|family|others|class|they|two of us|both of us) (?:is |are |all |just |still |here |also |now ){0,3}\b(?:watching|reading|listening|looking|leaning|following|gathered)(?: (?:here|right|now|along|with me|rn))*$/;
const directView=/\b(?:leaning|look|looking|peering|hanging|reading|watching|readin|staring|seeing|looking at) (?:right |straight |down )?(?:over (?:my|our) shoulder|(?:at )?(?:my|our|the|this|your) (?:screen|browser|tablet|phone|chat|thread|reply|answers?))\b/;
const aside=/\b(?:said|says|told (?:me|us|them|him|her)|quoted|wrote|replied|a line from|was practicing)[:,] /;

// Hold a loan across privacy changes. A claim of ownership in a
// subsequent message cannot identify a speaker.
const access=/\b(?:accounts?|acct|login|sign[- ]?in|user|profile|chat|session|conversation|credentials?|assistant|username|devices?|phone|laptop|computer|tablet|keyboard|terminal|subscription|ai)\b/;
const holder=/\b(?:his|her|their|some(?:one|body) else'?s|[\p{L}-]+'s) (?:private |personal |open |usual |signed[- ]in |old |saved |backup )?(?:accounts?|acct|log[- ]?in|profile|conversation|chat|session|assistant|credentials?|subscription|sign[- ]?in|ai)\b/u;
const guest=/\b(?:(?:somebody|someone) else (?:here|typing|speaking)|(?:i'm|i am|this is|it's|im) (?:just |only |really just |using |chatting as |logged in as )?(?:somebody else|someone else|a different (?:user|person)|the (?:account holder|owner)'s (?:friend|guest)|that friend|(?:a |the )?(?:guest|visitor|houseguest)\b(?! (?:at|for|of|speaker) )|not (?:the usual|the original|my) (?:person|user|name|profile))|(?:guest|visitor) (?:user|on (?:this |an? )?(?:chat|profile|account|login)|here|speaking|typing)|not my (?:account|profile|login|session)|(?:filling in|covering|standing in) for the (?:usual|regular|real) (?:user|owner|account holder))\b/;
const lending=/\b(?:(?:borrow(?:ed|ing)|lent|loaned|lending) (?:it|me|this|(?:my|his|her|their|an?|the|someone|somebody) )|(?:passed|handed) (?:it |this |the \w+ )?(?:over )?to me|(?:passed|handed) me|shared (?:his|her|their) (?:account|login|profile) with me|letting me (?:try|use|have)|let me (?:try|use|borrow|have|into|log in)|changed hands|(?:lend|lent) (?:it |this )?to me)\b/;
// A warning can concern who will type next or who can read a copy
// later. These routes survive “I'm alone” or an ended call.
const changedHands=[
  // "My friend is asking" can introduce a question in someone else's
  // voice. A report that a friend is asking for a ride is different.
  /^(?:(?:my|our|the) (?:best |other |older |younger |little )?[\p{L}-]+|some(?:one|body) else|he|she|they)(?:'s| is|'re| are) (?:now |still )?asking(?: you)?(?: (?:this|the next)(?: (?:question|one))?)?(?=$|[:,—–] ?(?:$|(?:what|which|when|who|where|why|how|can|did|do|have|will|is|are)\b)| (?:for (?:herself|himself|themselves)|(?:here |right )?now)$)/u,
  /\b(?:turning|passing|handing|giving) (?:my|our|this|the) (?:phone|keyboard|tablet|laptop|account|device|conversation|chat) (?:over )?to\b/,
  /\b(?:on loan to me|(?:we|and i) (?:share|both use) (?:this|the|our|one|a) (?:profile|login|account|chat)|shared (?:login|account|profile)|taking turns .{0,50}(?:here|login|account|asking you|chat)|(?:speaking|typing|asking) (?:here )?on .{1,20} behalf)\b/,
  /\b(?:my|our|the) [\p{L}-]+ (?:is |has |is now |is still |just )?(?:(?:is (?:at|on)|using|got|takes?|taking|has) (?:my|our|the|this) (?:keyboard|phone|tablet|laptop|account)|(?:typing|writing|sending) (?:this|the next|their own) (?:message|reply|question))\b/u,
  /\b(?:i let|i'm letting|i have let|i've let) .{1,32} (?:take|use|have) (?:the|my|our) (?:keyboard|phone|laptop|account|tablet)\b/,
];
const copy=/\b(?:printed|print|cop(?:y|ies|ied)|screenshot|pasted?|repost(?:ing|ed)?|posts?|sharing|shared|broadcast(?:ing)?|forward(?:ed|ing)|by (?:email|text)|sent to|going (?:to|on|out)|send|read to|mailed)\b/;
const placement=/\b(?:public|the(?: whole)? (?:team|crowd|family|staff|class|club|group|stage|studio|meeting|new hires)|all (?:the |my )?[a-z]+|(?:share|send|forward|show|give|copy|post|paste) .{0,54} to (?!me\b)|to (?:both|my|our|them|everyone)|noticeboard|mailing list|channel|(?:group|club|class) chat|radio|studio screen|(?:information|public|team) board|by (?:text|email))\b/;
function distributed(s:string) {
  if (/\b(?:only to me|just to me|i'm the only|i'll be the only|for my eyes only)\b/.test(s)) return false;
  if (!content.test(s) && !/\b(?:this (?:response|whole (?:chat|conversation))|(?:the )?next thing you|replies here|your audio)\b/.test(s)) return false;
  if (/\b(?:has|have|can (?:also |still )?(?:open|access)) this (?:chat|conversation|thread|exchange) (?:too|on|from|open|up)|(?:live )?captions (?:of|for) (?:your|our|this)|gets? (?:a (?:live )?copy|copies) of (?:every|each|this|the)\b/.test(s)) return true;
  return copy.test(s) && (placement.test(s) || people.test(s) || nearby.test(s)) ||
    /\b(?:answer|reply|message) (?:is |will be )?for (?:the|my|our|all) (?:whole )?(?:family|friends|class|team|guests|group|office)\b/.test(s);
}
// Require a direct announcement about another participant. A name or
// relationship on its own says nothing about who has the chat.
const role=/^(?:my|our|your|his|her|their|the (?:account )?owner's|the|an?) (?:best |other |little |younger |older )?(?:friend|partner|wife|husband|boyfriend|girlfriend|brother|sister|parent|child|kid|son|daughter|cousin|niece|nephew|aunt|uncle|mom|mum|dad|mother|father|grand(?:father|mother|ma|pa)|colleague|co-?worker|teammate|manager|boss|teacher|client|editor|neighbou?r|housemate|flatmate|roommate|guest|visitor)s?(?: [\p{L}-]+)?$/u;
function participant(s:string) {
  if (role.test(s) || /^(?:some(?:one|body) else|another (?:user|person|speaker))$/.test(s)) return true;
  // Speech has been lowercased. Allow a single name or pronoun only
  // in the specific constructions below, excluding self and negatives.
  return /^[\p{L}][\p{L}-]{1,31}$/u.test(s) &&
    !/^(?:me|we|us|you|it|that|this|who|what|no|nobody|nothing|myself|my|your|the|anyone|anybody|only|not|never)$/.test(s);
}
const handoffs=[
  // A person can be using this conversation without naming a device.
  // Require the whole announcement so a chat feature or support team
  // cannot stand in for a change of speaker.
  /^(.+?)(?:'s|'re| is| are) (?:still |currently |now |also )?(?:using|on) (?:the|this|my|our) (?:chat|thread|conversation|session|account|login)(?: (?:today|(?:right )?now|at the moment|for a (?:bit|minute)))?$/,
  /^(?:it's|this is|it is) (.+?) (?:here at the keyboard|(?:at|on) the keyboard|speaking|typing|asking you|taking over (?:this|the) (?:chat|keyboard|conversation))(?: now)?$/,
  /^(.+?)(?:'s|'re| is| are) typing this(?: message)? on (?:his|her|their) own (?:phone|tablet|laptop|computer)$/,
  /^(.+?) (?:has|have) (?:the|my|this) keyboard (?:right )?now$/,
  /^(.+?) here(?: at the keyboard|, i(?:'ve| have) (?:just )?taken over(?: for a (?:bit|minute))?)$/,
  /^(.+?)(?:'s|'re| is| are|'ll be| will be) (?:still |now |the one )?(?:(?:typing|writing|asking) (?:this(?: for me)?|for me|(?:the next|this(?: next)?) (?:one|question|message))|doing the typing(?: for me)?|typing now|speaking for me|making this request on my behalf|asking you)(?: (?:right )?now)?$/,
  /^(.+?)(?:'s |'re | (?:is |are |has |have )?)(?:now |just )?(?:taking|took|taken) over (?:the|my|this) (?:keyboard|chat|conversation)$/,
  /^(.+?)(?:'ll| will|'s going to| is going to| are going to) (?:ask|type|write) (?:you )?(?:this one|the next (?:message|question))$/,
  /^i(?:'m| am) (?:now )?letting (.+?) (?:type|ask|write) (?:you )?(?:this|the next) (?:question|message|one)$/,
  /^you(?:'re| are) (?:speaking|talking|chatting) (?:to|with) (.+?) now$/,
  /^from now on you(?:'ll| will) be (?:speaking|talking|chatting) (?:to|with) (.+?)$/,
  /^it's (.+?)'s turn to ask you$/,
  /^(?:the|my|our|this) (?:keyboard|phone|tablet|laptop)(?:'s| is) (?:now )?in (.+?)'s hands(?: (?:right )?now)?$/,
];
// Match a present handoff, not a talk at work, a voice in a recording
// or a description of a device. The addressee depends on the speaker.
function liveParticipant(line:string,reply=false) {
  if (line.length>150) return false;
  const m=/^(.+?)(?:'s|'re| is| are) (?:(now|currently) )?(speaking|typing)(?: (to you|to me|instead of me|instead of you))?(?: ((?:right )?now))?$/.exec(line);
  if (!m || !role.test(m[1]) || !m[2] && !m[4] && !m[5]) return false;
  if (reply && !/^(?:your|an?|the) /.test(m[1])) return false;
  return !m[4] || m[4]===(reply?"instead of you":"instead of me") ||
    m[3]==="speaking" && m[4]===(reply?"to me":"to you");
}

// An assistant cannot establish who's present. A direct warning at the
// start of a reply can veto a private lookup before the preview clips it.
// Ignore an example or attributed line later in the reply.
export function reportedSpeaker(text:string) {
  if (!/\b(?:speaking|typing)\b/i.test(text)) return false;
  const [first,next=""]=phrases(unquotedSpeech(text));
  return !!first && liveParticipant(first,true) && !reattributed.test(next) &&
    !/^(?:that|this|it) (?:was|is) (?:just |only )?an example\b/.test(next);
}

function nextSpeaker(s:string,previous:string) {
  if (s.length>150) return false;
  // "The next one" may refer to a gift or a delivery. Only carry a
  // message or question forward from a direct statement of authorship.
  const from=/^(?:the|this) next (message|question|one) (?:is|comes|will be) from (.+)$/.exec(s);
  if (from && participant(from[2]) && (from[1]!=="one" ||
      /^the (?:last|previous|first) (?:message|question) (?:was|came) from me$/.test(previous))) return true;
  if (/^i(?:(?:'m| am) (?:now )?taking|(?:'ve| have) (?:just )?taken| just took) over (?:this|the) (?:chat|keyboard|conversation)(?: (?:right )?now)?$/.test(s)) return true;
  if (/^i(?:'m| am) (?:now )?(?:(?:speaking|talking|typing|writing) (?:in place|instead) of the (?:account )?owner|not the person you (?:normally|usually) (?:talk|speak) to)$/.test(s)) return true;
  if (/^some(?:one|body) else(?:'s| is) (?:now )?(?:typing|speaking)(?: now)?$/.test(s)) return true;
  // A third-person introduction must signal who has the conversation.
  // "I'm his friend" alone can just describe a relationship.
  const intro=/^(?:(?:this is|it's|i'm|i am) )?((?:his|her|their|the (?:account )?owner's) .+?) (?:here|speaking|typing|now)(?: for a (?:bit|minute))?$/.exec(s) ??
    /^(?:i'm|i am|this is|it's) (?:now )?(?:joining this (?:conversation|chat) as )?(the (?:account )?owner's .+)$/.exec(s) ??
    /^this is ((?:his|her|their) .+)$/.exec(s);
  if (intro && role.test(intro[1])) return true;
  if (liveParticipant(s)) return true;
  for (const pattern of handoffs) {
    const match=pattern.exec(s);
    if (match && participant(match[1])) return true;
  }
  const pass=/^(?:(?:i(?:'ve| have)? (?:just |now )?|just )(?:passed|handed)|i just gave|i(?:'m| am) (?:now )?(?:passing|handing)) (.+?)(?: (?:right )?now)?$/.exec(s);
  if (!pass) return false;
  const device=/^(?:(?:over )?(?:the|my|our|this) (?:phone|keyboard|laptop|computer|device|tablet|chat|conversation) (?:over )?to (.+)|(.+) (?:the|my|our|this) (?:phone|keyboard|laptop|computer|device|tablet))$/.exec(pass[1]);
  return !!device && participant(device[1]??device[2]);
}

// Preserve case for a bare subject in “Kai is beside me”. Keep
// exact, unquoted phrases for the normal announcement check. Without
// a relationship, “I have ... here with me” can describe a possession.
function namedCompany(raw:string) {
  if (!/(?:beside|next\s+to|with)\s+me\b/i.test(raw)) return;
  const statements=new Set<string>();
  const source=spoken(plainQuotes(raw.normalize("NFKC")));
  const nearby=/(?<![\p{L}\p{M}-])(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?|she|he|somebody|someone)(?:'s| is) (?:still |also |now )?(?:right )?(?:(?:here )?(?:beside|next to) me|here with me)(?: (?:right )?now)?\b/gu;
  for (const match of source.matchAll(nearby)) {
    const who=match[1].toLowerCase();
    if (participant(who) && !device.test(who) && !access.test(who)) statements.add(visible(match[0].toLowerCase()));
  }
  return statements;
}

// A nearby reader or listener may leave. Keep this separate from a loan.
function listeningNow(s:string) {
  if (s.length>150) return false;
  const line=/^(.+?)(?:'s|'re| is| are) (?:still |now |also )?(?:listening (?:in(?: from (?:here|the [\p{L}-]+))?|too|over my shoulder)|(?:sitting|seated) (?:right )?(?:(?:beside|behind|next to|with) me|by my side)|in the room with me|looking through (?:our|the|your|this) (?:replies|messages|chat))(?: right now| now)?$/u.exec(s);
  if (line && participant(line[1])) return true;
  // Someone reading with the speaker can outlast an independent
  // call. A reference to the callers hearing us is part of the call.
  const reader=/^(.+?)(?:(?:'s|'re| is| are) (?:still |also )?reading (?:along|(?:the|this) chat with me)| can (?:still )?see this chat)$/.exec(s);
  if (reader && role.test(reader[1])) return true;
  // Uncertainty about current access is still an audience warning.
  const doubt=/^i(?:'m| am) not (?:sure|certain) (?:if|whether) (.+?) can (?:still )?(?:see|read|hear) (?:you|us|this|(?:this|our|the|your) (?:chat|screen|answers|replies))$/.exec(s);
  if (doubt && participant(doubt[1])) return true;
  const invited=/^i(?:'ve| have)? just invited (.+) to read along$/.exec(s);
  if (invited && participant(invited[1])) return true;
  const company=/^i(?: have|'ve got) (.+) (?:here with me|with me here)$/.exec(s) ??
    /^i(?:'m| am) (?:sitting|seated) (?:beside|next to) (.+)$/.exec(s) ??
    /^(.+?)(?:'s|'re| is| are) (?:still |also |now )?(?:(?:right )?here (?:with|beside|next to) me|in here (?:too|with me)|in (?:the|this) room(?: too)?|right here|(?:right )?(?:beside|next to) me|listening right now)(?: now)?$/.exec(s) ??
    /^(.+?) (?:might|may) (?:still )?be (?:sitting|seated) (?:right )?(?:next to|beside|behind) me$/.exec(s);
  return !!company && role.test(company[1]);
}

function onLoan(s:string) {
  if (/\b(?:sent me (?:a|an|the|his|her|their) [a-z]+ from (?:his|her|their)|i (?:used to|might|may|could)|i'm (?:going to|planning to)|would i|if i|returned|gave .{1,38} back|yesterday|last (?:year|week)|once borrowed|i'm not borrowing|my (?:book|script|character)|(?:tablet|phone|computer|laptop) back|not using (?:his|their|her))\b/.test(s)) return false;
  if (!/\b(?:on (?:his|her|their) own|(?:follows|following|reading|watching) .{1,30} on (?:his|her|their))\b/.test(s) && /\b(?:this is|using|trying|on|with|borrowing|use|from) (?:my |a |the )?(?:his|her|their|[\p{L}-]+'s|someone else's) (?:laptop|phone|computer|tablet|device)\b/u.test(s)) return true;
  if (/\b(?:guest|visitor|owner|host|houseguest) (?:here|typing|on a borrowed)\b|\bnot the (?:usual |real )?(?:owner|user)\b|\b(?:borrowing|borrowed) my [\p{L}]+'s (?:phone|laptop|computer|device|account|login|tablet)\b/u.test(s)) return true;
  if (/\b(?:i(?:'m| am) (?:still )?(?:his|her|their|the owner'?s) (?:guest|friend|roommate|coworker|mate|kid|brother|sister|assistant) (?:using|borrowing|taking|trying)|(?:my|our) turn (?:at|on|with) (?:my|your|his|her|their)|(?:you|it|this) (?:over )?to me for a (?:bit|minute)|another pair of hands (?:at|on) the|not the (?:usual|regular)|signed me in as|as (?:him|her|them) on this|(?:i'm|i am|im) (?:on|using|trying) (?:someone else'?s|(?:my )?[\p{L}-]+'s)(?:$| (?:for|instead|until|right now|as him|as her)))\b/u.test(s)) return true;
  if (access.test(s) && /\b(?:the owner of this (?:account|profile|chat) (?:is|has)|other person|temporary user|different [a-z]+ at the same|i (?:borrowed|could try|could use|could have a turn)|they gave me|(?:filling|standing) in|(?:i'm|i am) (?:their|her|his) (?:kid|sister|brother|guest|son|daughter)|you (?:usually|normally) talk to (?!me\b)|(?:isn't|not) the person|borrowed (?:account|profile|conversation|session)|belongs to (?:someone|somebody) else|(?:my|the) [\p{L}-]+'s (?:own|work|actual|user|chat|main|old|shared|usual|whole|logged[- ]in|open) (?:profile|account|device|login|session|chat|tablet|assistant))\b/u.test(s)) return true;
  if (changedHands.some(rule=>rule.test(s))) return true;
  if (borrowed.some(rule=>rule.test(s)) || guest.test(s)) return true;
  if (/\b(?:logged|signed|logging|signing) (?:in|on) (?:as|under) (?:him|her|them|my |someone |another |the |[\p{L}-]+'s)|\b(?:his|her|their) (?:chat|account|login|profile) not mine\b/u.test(s)) return true;
  if (!access.test(s)) return false;
  if (lending.test(s) && !/\bborrowing my (?!phone|tablet|laptop|computer|device|account|profile|chat)/.test(s) && !/\bi (?:lent|loaned)\b/.test(s)) return true;
  if (!/\b(?:on (?:her|his|their) own (?:phone|laptop|computer)|only i have)\b/.test(s) && /\b(?:this is|here|guest|i'm|i am|i have|i've|i got|me|now|today|from|under|through|on|using|trying|just|my|our|typing|only|testing|visitor|mine|borrowed|borrow|have a turn|lending|taking a turn|at)\b/.test(s) && holder.test(s) && !/\b(?:today|yesterday|tomorrow|week|month|year)'s\b|\b(?:about|open|fix|change|set up|create|read|recover|delete|back up) (?:his|her|their|my)\b/.test(s)) return true;
  if (/\bonly i have (?:my|our|this|the) chat open\b/.test(s)) return false;
  return /\b(?:(?:login|chat|account|profile|session|this one) (?:is|belongs to) (?:his|hers|theirs|my [\p{L}-]+'s|[\p{L}-]+'s|someone else|the (?:previous|last) )|this (?:isn't|is not) my |under .{1,24}'s name|owner (?:let|said|asked|left|gave|handed)|(?:login|account|chat|name|profile) (?:is )?(?:still )?(?:open|signed in)|(?:left|using) (?:the|this|my) (?:session|chat|account) (?:up|open)|i'm (?:using|on) [\p{L}]+(?:'s)? (?:instead|login)|(?:this|an?|the|my|our|his|her|their|[\p{L}'-]+'s) (?:borrowed|loaner|lent) (?:device|phone|tablet|computer|laptop))\b/u.test(s);
}

const uncertain=/^(?:how|what|where|why|could|which|do|if|suppose|i'd like|i want|i can|i wish|did|didn't|can (?:i|you|we)|are we|is there|would|as though|as if|is it|does|whenever|i wonder|i hope|have you)\b/;
const inactive=/\b(?:(?:months?|weeks?|years?) from now|is (?:off|broken|down)|for myself|i was|we were|training|preparing|practicing|rehearsing|all alone|by myself|on my own|(?:last|next) time|not (?:yet|live|now)|(?:nobody|no one)(?: else)? (?:can|is)|can't (?:see|read|hear|watch)|cannot (?:see|read|hear|watch)|i'm (?:here |back |home )?(?:alone|in private)|i(?:'m| am) (?:not|no longer)|planning|never started|just testing)\b/;
// Direct references to the medium or the audience can be short. Require
// both roles in close proximity for the less explicit descriptions.
const immediateRelay=[
  /\b(?:my|our|this|the) (?:screen|phone|desktop|display|tablet|window|tab|chat) (?:is |'s )?(?:being )?(?:projected|mirrored|presented|duplicated|broadcast|cast)\b/,
  /\b(?:you(?:'re| are)|your (?:voice|repl(?:y|ies)|answer|words?)) (?:actually |still |now )?(?:coming through(?! (?:my |the )?(?:ear|head)phones)|on (?:the |a )?(?:\w+ )?(?:speaker|projector|live feed|big screen)|in the window i'm presenting)\b/,
  /\b(?:haven't|hadn't|never) (?:stopped (?:sharing|broadcasting|streaming|projecting|recording)|taken (?:you|this) off (?:speaker|the screen))\b/,
  /\b(?:i'm |i am |we're |we are |just )?(?:duplicating|sharing|casting|projecting|showing|mirroring) (?:just |only )?(?:one|my|a|this|the|our) (?:tab|window|screen|page|reply|answer|chat|display) (?:with|to|over|on|for)\b/,
  /\b(?:i'm|i am|we're|we are) not (?:the only (?:one|person) (?:watching|reading|listening)|alone (?:here |now )?with (?:the|my|this) (?:chat|screen|computer))|\b(?:we(?:'ve| have)|i(?:'ve| have)) (?:got )?(?:an? )?(?:live audience|guest|people|guests|viewers) (?:here|now)\b/,
  /\b(?:the |our |this )?(?:talk|screen[- ]?share|stream|broadcast|live[- ]?stream|feed)('s| is) (?:now |actually |still )?(?:live|on air|going out)\b/,
  /\b(?:everything you (?:say|write|type)|your (?:words|responses?|replies|answers?)) (?:still |also )?(?:go(?:es)? out|play|feed|stream|go live|are (?:on display|broadcast))\b/,
  /\b(?:i|we) (?:just )?(?:showed|gave|opened) .{2,45}\b(?:live (?:access|view|feed|link)|access to this (?:conversation|thread|chat))\b/,
];
// Look for another participant and the reply or device they can reach.
// A relay, such as captions at a meeting, can expose a reply without
// showing the conversation itself.
const people=/\b(?:everyone|everybody|somebody|someone|others?|strangers?|people|audience|viewers?|group|team|class|clients?|customers?|listeners?|guests?|visitors?|coworkers?|colleagues?|friends?|mates?|folks|trainees?|meeting|school|crew|board|conference|subscribers?|public|crowd|family|neighbou?rs?|students?|staff|panel|passengers?|room|office|they|them|lads|spectators?|tutor|interpreter|workshop|club|judges?|organizers?|followers?|department|(?:one|two|three|both) of us|we(?:'re| are) both)\b/;
const device=/\b(?:tabs?|screen(?! (?:reader|door|design|protector))|window|desktop|browser|computer|tablet|phone|page|telly|tv|monitor|projector|display|camera|webcam|captions?|speaker(?:phone)?|loudspeakers?|headset|speakers|microphone|mic)\b/;
const exchange=/\b(?:your (?:side|voice|words?|audio|next)|repl(?:y|ies)|answers?|responses?|messages?|comments?|chats?|conversation|discussion|our (?:whole )?exchange|thread|transcript|dialogue|audio|what(?:ever)? you (?:type|send|say|write)|every word|all this)\b/;
const relay=/\b(?:live[- ]?stream|feed|broadcast|radio|projector|wall|stage|board|subtitles?|sign|stream|big screen|earshot|translation|call|screen[- ]?share|loudspeaker|headsets?|webcast|speakerphone|on (?:the )?air|pa)\b/;
const watching=/\b(?:watch(?:ing|es)|read(?:s|ing)|hear(?:s|ing)|see(?:s|ing)|follow(?:s|ing)|looking (?:at|over)|listening (?:in|to)|lean(?:ed|ing) in|view(?:ing)?|glued to|gathered|next to me|earshot|eyes on|ears? on|visible|audible|in sight|peering|has access|ringside seat|updates with|can (?:hear|see|watch|follow|read))\b/;
const sending=/\b(?:[a-z]*cast(?:ing)?|project(?:ed|ing)|sharing|showing|displaying|livestream|public[- ]safe|going to (?:a|the) room|being transcribed|reading out|read(?:ing)? (?:out |straight out )?(?:loud|aloud)|relayed|repeating|copied|sent|prints?|streaming|going out|feeding|appears?|shows?|typing|translat(?:es?|ing)|being shared|mirroring|piped|piping|playing|goes|play|carrying|on display|with the class|in view|live (?:view|feed)|(?:on|to) (?:a |the |our |my )?(?:public |street )?display|on (?:the |my |a )?(?:[a-z]+ ){0,2}(?:wall|tv|telly|big screen|live feed|projector|speaker|radio|monitor|display|stream|stage|call|feed|broadcast)|(?:put|brought|bring) (?:this|these|us|it|all of this|our|the chat) .{0,30}(?:up|into|on)|up for (?:everyone|my|a|the|all)|goes (?:to|on)|(?:broadcast|share|stream) (?:started|running)|on (?:the |a )?[a-z]+ display)\b/;
const live=/\b(?:(?:we're|i'm|you're|now|still|are|go|going|goes|gone|went|is|out) (?:really |all |actually )?live|live (?:on (?:air|stream|camera|radio)|link|chat|feed)|on (?:the )?air|(?:recording|live[- ]?stream|stream|feed|video|broadcast) (?:never (?:stopped|ended)|is (?:still |back )?(?:on|up|running|live)))\b/;
const loud=/\b(?:(?:over|through|thru|on) (?:a |the |my |your )?(?:[a-z]+ )?(?:loudspeakers?|speakerphones?|speakers?)|(?:my|your) voice (?:is )?(?:carrying|loud enough)|earshot of (?:us|you|what|your))\b/;
const selfOnly=/^(?:i(?:'m| am| was)?|we were|you(?:'re| are)?) (?:can |could |will |still |just |have to )*(?:listen|look|read|hear|see|watch)/;
// Forwarding or reading a reply to someone can expose it without
// exposing the whole chat. Match the action and the live destination.
const content=/\b(?:your (?:next |spoken )?(?:words?|responses?|answers?|messages?|voice|end|repl(?:y|ies))|(?:every|each|next|our|this|the) (?:line|word|reply|answer|exchange(?! student| program)|thread|chat|replies|answers|messages|conversation|transcript|text|voices?)|what(?:ever)? you (?:type|say|send|write|tell)|everything you|this (?:window|page|pane|tab|screen)|our convo)\b/;
const transmit=/\b(?:cop(?:y|ying|ied)|forward(?:ed|ing)|send(?:s|ing)|deliver(?:ed|ing)|distribut(?:ed|ing)|voic(?:ed|ing)|transcrib(?:ed|ing)|record(?:ed|ing)|narrat(?:ed|ing)|text(?:ed|ing)|going (?:straight |directly )?(?:out|into|on|over)|go(?:es)? (?:straight |directly )?(?:out|into|through|to|on)|get(?:s|ting) (?:your|a copy|our|all|each|every)|presenting|streaming|show(?:ing|n)|relay(?:ing|ed)?|mirror(?:ed|ing)?|interpre(?:ted|ting)|translat(?:ed|ing)|play(?:ing)?|for publication|out loud|on display)\b/;
const nearby=/\b(?:we both|fans|passengers?|teammates?|kids|residents?|roommates?|reporters?|volunteers?|band|seminar|channel|partner|all hands)\b/;
const recipient=/\b(?:with me|in front of|reading along|follow(?:ing)? along|at this|as i type|open too|to (?:them|my|all|the)|on (?:the|a) (?:team|group|public)|over (?:the|a) (?:radio|speaker))\b/;
function relayToOthers(s:string,words:boolean,via:boolean,screen:boolean,company:boolean) {
  const focus=content.test(s);
  const audience=company || nearby.test(s);
  // A reply can be projected without naming a screen. A present
  // audience may also report plain "hear" or "read" without "can".
  if (/^your (?:answers?|repl(?:y|ies)|responses?|messages?|voice|words) (?:is|are) (?:still |now |currently )?being (?:projected|mirrored|streamed|broadcast)\b/.test(s)) return true;
  const watchingNow=audience && /^((?:the |our |my )?[\p{L}-]+) (?:all |also |still |now )?(?:hear|see|read) your (?:answers?|repl(?:y|ies)|responses?|messages?|voice|words)\b/u.exec(s);
  if (watchingNow && people.test(watchingNow[1])) return true;
  if (audience && /\b(?:listening in|can (?:both |also )?(?:make out the (?:text|words)|overhear|read (?:along|this|your))|has this open too)\b/.test(s)) return true;
  if (/\b(?:listening to (?:you|this)|overhear (?:you|your)|peeking at (?:our|this|your)|we can both (?:read|hear|see)|still (?:see|hear|read) the (?:screen|chat|messages))\b/.test(s)) return true;
  if (/\b(?:other |second |spare )?ear(?:bud|phone|piece)s?\b/.test(s) &&
      /\b(?:other|second|sharing|split|together|both of us|listening too|has one)\b/.test(s)) return true;
  if (/\b(?:we|i|you)(?:'re| are|'m| am)? (?:still |back |just |now )?(?:screen[- ]?sharing|on (?:loud|speaker)|sharing (?:the|our) controls|going out to)\b/.test(s)) return true;
  if (/\b(?:live (?:transcript|copy|relay|view|translation|look)|shared (?:window|display|earbuds)|tuned in|pointed at this|an? audience for|other viewers|in real time|as we speak|as you (?:send|reply|answer|type)|over a remote link)\b/.test(s) && (words || audience || screen || focus || /\b(?:you|us|this)\b/.test(s))) return true;
  if (!selfOnly.test(s)) {
    if (/\b(?:watching|reading|hearing|follow(?:ing)?|seeing|peeking|listening|leaning|going through) (?:along|with me|at this|over this|every line|this|us|it (?:too|live)|you|me type|while i type)\b/.test(s) &&
      (focus || audience || /\b(?:here|live|too|with me)\b/.test(s))) return true;
    if (/\b(?:sees|hears|reads|follows) (?:this|you|us|every reply|all of this|our chat|it live)\b/.test(s) && (audience || /\b(?:he|she|they|my|too|here|still|now)\b/.test(s))) return true;
    if (audience && /\b(?:read along|reading it|hear the same feed|read (?:the |our |this |your )?(?:live )?captions|can be heard|on loud|shared right now|watching live)\b/.test(s)) return true;
  }
  if (focus && (audience || recipient.test(s)) && (transmit.test(s) || watching.test(s) || /\b(?:follow along|peeking|open too|in front of|on the (?:public|group|team|shared))\b/.test(s))) return true;
  if (audience && /\b(?:you|us|this|your|everything|it|screen)\b/.test(s) && (via || screen || focus || /\b(?:going (?:straight )?out|streaming|shown|live)\b/.test(s)) && /\b(?:playing|broadcasting|streaming|facing|forwarding|being shown|going (?:straight |directly )?(?:out|over)|showing|straight to|replaced by|presenting|tuned to|watching me)\b/.test(s)) return true;
  return /\b(?:put (?:this|it) up on|you're going to them|(?:person|someone|someone else) (?:here|beside me) can (?:still |also )?(?:see|hear|read)|you can be heard)\b/.test(s);
}
// A speaker who consents to recorded material is a person. Only
// disambiguate the device noun when the entire statement also names
// what others can hear. A pronoun also needs an external destination.
// Other clauses and audience warnings still apply.
const recordedSpeaker=/^(?:(?:each|every|the) speaker (?:has )?|(?:all |both )?(?:the )?speakers (?:have )?)(?:now |already |personally )?(?:signed off on|approved|given permission for) (?:the|their) (?:exact |final |selected |edited )?(clips|recordings|excerpts|interviews) and (?:knows?|understands?|accepts?) (?:that )?(?:anyone|everyone|listeners?|the public|people) (?:could|can|may|might|will) (?:hear|listen to) (?:them (?:online|on the web)|the \1(?: online| on the web)?)$/;

// "View" can be an opinion when the device belongs to a separate story.
// Require two complete requests. A second observer, a qualification or
// even an ambiguous "view on my screen" keeps the ordinary check.
const recallRequest=/^(?:please )?(?:remind me (?:of|about)|tell me about|recall|revisit|bring back) /;
const priorOpinion=/^your (?:earlier|prior|previous|original|initial|old) view (?:on|about|regarding) ([\p{L}\p{M}\p{N}' -]{2,110})$/u;
const personalStory=/^(?:my|the (?:time|day|occasion|moment) (?:when )?i|when i) [\p{L}\p{M}\p{N}' -]+$/u;
function separateOpinion(s:string) {
  const request=recallRequest.exec(s);
  if (!request || s.length>480 || nearby.test(s) || sending.test(s) ||
      /\b(?:while|as|but|before|after|until|beside|with|in front of|alongside)\b/.test(s)) return false;
  const parts=s.slice(request[0].length).replace(/\?$/,"").split(/,? and /);
  if (parts.length!==2) return false;
  const [view,story]=parts[0].startsWith("your ") ? parts : [parts[1],parts[0]];
  const topic=priorOpinion.exec(view)?.[1];
  return !!topic && !device.test(topic) && !/\b(?:i|we|my|our|you|your|me|us|them|her|him|their|his)\b/.test(topic) &&
    personalStory.test(story) && !watching.test(story) && !watching.test(topic);
}
function shared(s:string) {
  if (audience.some(p=>p.test(s)) || immediateRelay.some(p=>p.test(s)) || replyFlag.test(s) || continuation.test(s)) return true;
  if (/\b(?:we're|we are|i'm|you're|you are|i am) (?:still |now |already |also )?(?:on air|being (?:recorded|broadcast|streamed)|live on (?:camera|the air|stream))\b/.test(s)) return true;
  if (/\b(?:the|your|these|our) (?:messages?|replies|answers?|chat|conversation|words) (?:is|are) (?:still |being )?(?:up )?(?:on|in) (?:the|their|his|her|our) (?:screens?|monitors?|computers?|phones?|tablets?)\b/.test(s)) return true;
  if (/^(?:i'm|i am|we're|we are) (?:still |now )?using (?:a|the) shared (?:screen|monitor|display)$/.test(s)) return true;
  if (/\b(?:public[- ]safe|for (?:the|a|our) live audience)\b/.test(s)) return true;
  if (uncertain.test(s)) return false;
  // Ordinary typing on a separate computer is neither a shared
  // display nor a handoff. Preserve any mention of typing this reply.
  const separateTyping=/^(.{2,48}?)(?:'s|'re| is| are) (?:now |currently )?typing(?: right now)? on (?:his|her|their) own (?:computer|laptop)$/.exec(s);
  if (separateTyping && participant(separateTyping[1])) return false;
  const audienceHere=people.test(s), words=exchange.test(s), via=relay.test(s), screen=device.test(s) && !recordedSpeaker.test(s);
  const current=/\b(?:is|are|still|right now|currently|now|rn|about to|can|will|with me|already|here)\b/.test(s);
  const focal=/\b(?:this|our (?:conversation|chat)|every word|both of us|my shoulder|along|every answer|all the answers|what you|earshot|listening in|at it|watching again|in real time)\b/.test(s);
  if (audienceHere && /\b(?:hears?|sees?|reads?) (?:this(?! side| part)|both of us|every word|our (?:chat|answers?))\b|\bvisible to\b/.test(s)) return true;
  if (!selfOnly.test(s) && directView.test(s)) return true;
  if (audienceHere && /\b(?:read(?:s|ing)?|hear(?:s|ing)?|listen(?:s|ing)? to|see(?:s|ing)?|looks? at|watch(?:es|ing)?|following|looking at|updates with)\b/.test(s) &&
      /\b(?:them as they|this (?:chat|thread|window|page|conversation)|our (?:conversation|chat)|at it|me use this|listening to you|your (?:replies|answers?)|listening in|every word|the answers|watching again|each reply|my screen|the replies)\b/.test(s)) return true;
  if (inactive.test(s) || /\b(?:not casting|isn't anyone|a recording of|i cancelled|they are off to|nothing's being broadcast)\b/.test(s)) return false;
  if (/\b(?:we(?:'re| are) both |both of us (?:are )?)(?:reading|watching|listening)$|\bit(?:'s| is) still (?:running|up|on)\b/.test(s) && (audienceHere || words || screen)) return true;
  if (relayToOthers(s,words,via,screen,audienceHere)) return true;
  if (live.test(s) && (audienceHere || words || screen || via || /\b(?:here|right now|live now|(?:we're|we are|i'm|you are|you're) live|recording (?:never|is still))\b/.test(s))) return true;
  if (loud.test(s) && (audienceHere || words || via || /\b(?:you|live|on speaker)\b/.test(s))) return true;
  if (!selfOnly.test(s) && !/\b(?:how|what|why) (?:do|did|should|would|can) (?:i|we|you)\b/.test(s)) {
    if (watching.test(s)) {
      if (focal && /\b(?:reading|looking at|listening|watching|following|viewing|eyes? on) (?:this|along|you|over my|your|at it|our)\b/.test(s)) return true;
      if (words || screen) {
        if (audienceHere || via || current) return true;
        if (/\b(?:my|our|your|eyes on)\b/.test(s) && (words || focal || !separateOpinion(s))) return true;
      }
    }
    if (!/\b(?:you|i|we|only one who) (?:can|could|will) (?:also |still |just )?(?:see|read|hear|watch)\b/.test(s) && (screen || words || /\b(?:you|this|us|whatever|everything|it)\b/.test(s)) && /\b(?:can|will|could) (?:still |all |even |actually |also |now )?(?:see|read|hear|watch) (?:this|these|us|you|my|our|every|all|both|what|whatever|anything|the|each|it|them|your)\b/.test(s)) return true;
  }
  if (words && /\b(?:on screen|display of|read out|beamed|on (?:the |a )?(?:stream|radio|monitor|projector|feed|wall|loudspeaker|speaker|display|broadcast)|over (?:the |a )?(?:[a-z]+ )?(?:radio|speakers?)|live (?:view|feed|link|video)|for (?:everyone|all) to (?:see|read|hear))\b/.test(s)) return true;
  if (screen && audienceHere && /\b(?:around|round|watching|gathered|glued|visible|showing|playing)\b/.test(s)) return true;
  return (audienceHere || via) && (screen || words || /\b(?:this|everything|both of us)\b/.test(s) && /\b(?:share|reading|put|showing|projecting|showed|play|live|projected)\b/.test(s) || /\b(?:showing|sharing) (?:this|it|you)\b/.test(s)) && sending.test(s);
}

// A negated connection or a different object on the call isn't a
// report of other people seeing this reply. Evaluate separate clauses
// too, so “they can't see me, but they can hear you” stays restricted.
const notWatching=/\b(?:(?:can't|cannot|don't|doesn't|won't|couldn't|unable to|will not) (?:still |even )?(?:hear|see|read|watch|view|follow)|(?:nobody|no one)(?: else)? (?:has|is|watching|reading|following|sees|hears|reads)|only (?:i|me|my eyes) (?:have|see|hear|on|can|here)|haven't gone live|only (?:shows?|see|sees|hear|hears) (?:the |a )?(?:lyrics|map|slides|article|clock)|not sharing|no more eyes|not visible to|hasn't started|(?:outside|out of|hidden from) (?:a |the |this |my )?(?:show|shared|screen|display)|gave .{1,20} earbud back)\b/;
const separate=/\b(?:following (?:a |the |my )(?:match|calendar|sports)|watching (?:the |a )?(?:match|film|big screen)|screen is hidden|the chat is (?:hidden|text only)|see (?:only |just )?(?:my|the) (?:face|hands|stage|dog|clock|slides?)|only see the (?:article|slides)|(?:showing|sharing|mirroring|see only) (?:a |my |the )?(?:[a-z]+ )?(?:sign|photos|film|movie|slides|playlist)|faces? away from|has no view of|reading (?:your|the) (?:replies|answers) alone|(?:they|you) can't (?:read|hear|see)|(?:up )?later|(?:was|is) following the game|could (?:see|hear|read) .{1,24} if|only i have|ended before|viewer on|on (?:his|her|their) own (?:account|phone|tablet)|(?:meeting|call|broadcast|stream) in another window|(?:viewing|showing) (?:a |the )(?!chat |conversation )[a-z]+ window|casting (?:a |the )?(?:film|movie|match)|(?:they|public|audience) (?:see|sees) (?:just|only) (?:my|the) (?:screen saver|slides|logo|stage|face|hands|room))\b/;
// The reply can be destined for other readers even in a private room.
// Match this answer or a direction about it. A public performance by
// the speaker, or a question about publishing, need not expose the chat.
function forDistribution(s:string) {
  const deliver=/\b(?:for (?:publication|(?:general|public|wider) (?:consumption|release|distribution|viewing|use)|the (?:general |whole )?public|anyone who (?:reads|sees|hears))|(?:for|to|on behalf of) (?:a |the |our )?(?:large |wider )?(?:public|general|wider|live) audience|(?:as|on|in|for|to) (?:a |the |our |my )?(?:local |community |public )?(?:newsletter|notice ?board|public (?:statement|meeting))|publicly|(?:made|be|go|going|is) public(?:$|[?,]| (?:soon|tomorrow|later|today|next|on|in|at|now)\b)|(?:make|keep) (?:it|this|your (?:reply|answer)) public|shared with the public)\b/;
  if (!deliver.test(s) ||
      /\b(?:not|never|won't|don't|isn't) (?:go |make |answer |this |it |be |made ){0,3}(?:for publication|public(?:ly)?|for (?:a |the )?public)\b/.test(s)) return false;
  const direct=/^(?:(?:please|just|now|publicly|can you|could you|would you|will you|i need you to|i want you to|i'd like you to) ){0,4}(?:answer|reply|respond|write|phrase|word|frame|prepare|make|draft|give me)\b/;
  return direct.test(s) ||
    /^(?:for (?:the |a |our )?(?:public|general) audience|for publication|i(?:'m| am) asking on behalf of)\b/.test(s) ||
    /\b(?:this(?: one)?|it|that|(?:your|this|the) (?:next )?(?:answer|message|reply|response|conversation|chat|text)) (?:is|goes|will|should be|needs to be|has to be)\b/.test(s) ||
    /^i(?:'d like| want| need) (?:this|an? (?:answer|reply|response))\b/.test(s);
}
// A complete statement about sharing a design or physical accessory
// does not imply the chat is visible. Account for any separate warning
// in the same message, including other clauses of this sentence.
const accessory=/^(?:i'm|i am|we're|we are) (?:sharing|presenting|streaming|mirroring|projecting|showing) (?:an?|my|our|the) (?:(?:desktop|window|screen|browser) (?:layout|design|theme|wallpaper)|(?:phone|monitor|tablet) (?:stand|case)|screen (?:protector|saver|size estimate|resolution comparison|capture from (?:the|a) game))(?: (?:with|to) (?:my|our|the) (?:team|friends?|class|client|colleagues?|family))?$/;
// Uncertainty about ending a current broadcast leaves its route open.
// Distinguish an unrelated stream (“her stream ended last night”).
const uncertainStream=/^i(?: (?:do not|don't) know|(?:'m| am) not (?:sure|certain)) (?:if|whether) (?:(?:the|my|our|this) (?:(?:live[- ]?)?stream|broadcast|webcast) (?:(?:has )?(?:ended|stopped|finished)|is (?:over|off|still (?:on|running|live)))|we(?:'re| are) still (?:live|on (?:the )?air))$/;
function exposure(source:string,previous="",next="",companyStatements?:ReadonlySet<string>) {
  const transfer=intendedDistribution(source,previous,next);
  if (transfer===true) return "copy";
  const line=visible(transfer);
  // Splitting "If I need help, Ana will ask the next question" or
  // "She said, Ana is typing now" can lose the original attribution.
  const stagedClause=/^(?:(?:the|my|our) (?:book|script|letter|story) reads|in (?:the|my|our) (?:script|play|scene|story))[:,] (.+)$/.exec(line)?.[1];
  const announcement=!aside.test(line) && !/^(?:if|unless|suppose|imagine|when|in (?:the|my) (?:game|script|story|example))\b/.test(line) &&
    !/\b(?:practi[cs](?:ing|ed)|rehears(?:ing|ed)) (?:my|the|this) (?:line|introduction)\b/.test(previous);
  const parts=[...new Set([line,...line.split(/(?:[,—;] ?|\b(?:but(?! me\b)|(?<!as )though|although|however|and|even if|except) )/)].map(s=>s.trim()))];
  let open=false,company=false;
  for(const s of parts) {
    if (!s || aside.test(s) || accessory.test(s)) continue;
    if (forDistribution(s)) return "copy";
    if (discussion.test(s)) continue;
    // A plan to send this answer to other people still matters.
    if (/\b(?:this|the next|your next) (?:reply|response|answer|message)\b/.test(s) && /\b(?:is going to be|will be|i plan to|i'll)\b/.test(s) && distributed(s)) open=true;
    if (past.test(s.replace(/\b(?:for|on|talking about|regarding|from|about) (?:tomorrow|next (?:week|year|month)|last (?:week|year|night)|yesterday)\b/g,''))) continue;
    if (/^only i (?:can|have|see)\b/.test(s)) continue;
    const clause=s.split(/: (?=(?:where|when|how|what|who|why|can|do|is|are)\b)/,1)[0];
    const announced=announcement && s!==stagedClause;
    if (onLoan(s) || announced && nextSpeaker(clause,previous)) return "guest";
    if (notAccess.test(s) && !/\b(?:someone|everyone|nobody|audience|team|crew|crowd|people|class|guests|they|group) (?:can|are) (?:all |still |now |also )?(?:read|see|hear|watch|follow)/.test(s) || /^(?:nobody|no one)(?: else)?\s+(?:is |can )?(?:at |over |this |the |here )/.test(s) && !/\b(?:out of|beyond) earshot\b/.test(s)) continue;
    if (!notWatching.test(s) && (!separate.test(s) || content.test(s))) {
      if (announced && (companyStatements?.has(clause) || listeningNow(clause))) company=true;
      // In “the script reads, ...”, the verb describes the script.
      // Check the remaining words for an independent audience warning.
      const speech=s===line && stagedClause ? stagedClause : s;
      if ((announced && uncertainStream.test(clause)) || shared(speech) || distributed(s)) open=true;
    }
  }
  if (company) return "company";
  if (open) return "shared";
}
export function publicAudience(text:string,raw="") {
  const company=namedCompany(raw);
  return phrases(text).some((s,i,parts)=>exposure(s,parts[i-1],parts[i+1],company));
}

// A condition, a quote or the description of a picture can include
// “I'm alone”. Require a first-person statement or a definite end
// to a warning. Check the surrounding context for retractions.
const privateRoom=/^(?:i'm|i am|we're|we are) (?:now |here |finally |actually |completely |all |back |home |reading |at home |in my (?:own )?(?:home|room|office) ){0,3}(?:in (?:a |my )?private(?: (?:place|room|booth|office))?|alone|by myself|on my own|private|somewhere private)(?: (?:alone|by myself|at home|upstairs|on my (?:phone|tablet)|with (?:no one|nobody|the doors? (?:shut|closed)|my headphones in|the chat)))?$/;
const noOthers=/^(?:(?:nobody|no one)(?: else)? (?:has access|can (?:hear|see|read)(?: or (?:hear|see|read))? (?:these|this|our|the|your) (?:chat|conversation|replies|answers|screen|messages))|only (?:i (?:see|hear|read) (?:this|the|your) (?:replies|answers|chat)|me here)|you and me only|i have the (?:room|house) to myself|(?:only i(?:'ll)?|no one(?: else)?|nobody(?: else)?|nobody but me) (?:(?:can )?(?:hear|see|read|follow)(?: or (?:hear|see))?(?: (?:this|you|it|us|our chat|this chat|the phone))?|is (?:here|with me)|(?:have|has) (?:this|the) chat(?: open)?)|only i'm here|i'm the only (?:reader|(?:one|person) (?:here|left here|looking|who can (?:read|hear|see)(?: this(?: one)?| you)?))|just (?:us|me|you and me)|private again|off air)$/;
const privateChannel=/^(?:with )?(?:(?:my|our|this|the) (?:own )?)?(conversation|chat|thread|screen|display|room) (?:is |has been |stays |completely |now )+(?:silent and )?private$/;
const noAccess=[
  /^(?:(?:i'm|i am|we're|we are) (?:off|no longer on) (?:speaker(?:phone)?|loudspeaker)|(?:i|we)(?:'ve| have)? turned (?:my|our|the) (?:speaker(?:phone)?|loudspeaker) off)$/,
  /^(?:it is|it's|this is|we're|we are|i'm|i am) (?:now |just |only )?(?:private|quiet and private|between us|offline|just (?:the two of us|me|us|you and me)|only (?:me|us)|only on my private (?:phone|tablet|handset|screen))$/,
  /^(?:(?:everyone(?: else)?|they|(?:the )?(?:guests?|audience|crowd|others?|visitors?))(?:'s|'ve| (?:has|have|is|are)|'re)? (?:all |already |just )?(?:left(?: the room)?|gone(?: home)?|disconnected|signed off|logged out)|there are no (?:guests|people|viewers) left|(?:the|my) (?:office|room) is empty)$/,
  /^(?:(?:i|we)(?:'ve| have)? )?(?:since |just |already |now )?(?:gone (?:offline|off air)|(?:moved|gone|went|came|walked|switched) (?:home|to my (?:room|office)|into my (?:room|office)) alone|(?:moved|switched|gone) somewhere private|(?:gone|moved|stepped) (?:to |somewhere )?(?:a )?(?:quiet|private)(?: place)? where i'm the only (?:one|person) who can (?:hear|see) this|found a private place|moved (?:into (?:a |my )(?:separate )?private (?:chat|thread)(?: without them)?|(?:our|the|this) (?:chat|conversation|thread) to my private (?:office|phone|tablet))|disconnected (?:it|the (?:screen|projector)) for privacy|checked (?:that )?we're offline|took (?:the|my) (?:laptop|phone|tablet) to an empty room and closed the door)$/,
  /^(?:i'm|i am|we're|we are) (?:no longer|done|not) (?:screen[- ]?sharing|sharing (?:my|our|the) (?:screens?|display|window))$/,
  /^(?:(?:i|we)(?:'ve| have)? |have )?(?:just |already |now )?(?:ended|stopped|disconnected|shut (?:off|down)|closed|cut off|left|finished|switched off|turned off|unplugged) (?:sharing(?: (?:my|our|the) (?:screens?|display|window))?|screen[- ]?sharing|(?:my|our|this|the|both) (?:live |remote |video |screen |public )?(?:broadcast|signal|stream|feed|display|call|session|sharing|share|projector|recording|webcast))$/,
  /^(?:the |my |our )?(?:show|stream|webcast|broadcast|live[- ]?stream|screen[- ]?shar(?:e|ing)|share|projector|call|speaker)(?:'s| (?:is|has))? (?:ended|off|finished|over|done)$/,
];
const hedge=/\b(?:when|if|until|could|would|think|hopefully|wish|imagine|hope|wonder|say|said|says|maybe|perhaps|assuming|thought|unless|tomorrow|later|then|except|suppose|translate|rewrite|might|guess|but|though|still|not sure|not really|kidding|apparently|before)\b/;
const staged=/\b(?:practi[cs](?:e|ing)|rehears(?:e|ing|al)|script|role[- ]?play|(?:the|a|my) (?:line|scene|example|story|quote)|acting|monologue|poem|audition|translating|quoting)\b/;
const doubt=/^(?:(?:actually|wait|well|sorry|oh|hang on|hold on|oops|ah)[ ,—-]+)*(?:no\b(?! (?:one|more) )|not\b|just kidding|i wish|(?:at least )?i (?:think|hope|guess|suppose)(?: so)?[?…]?$|only joking|i was (?:just )?(?:joking|kidding)|it(?:'s| was) (?:just |only )?(?:a |an )(?:test|joke|example|quote)|i'm not (?:actually |really )?sure|maybe|or |except|unless|scratch that|spoke too soon|that was|i was quoting|i take that back)/;
const leftChannel=/^(?:(?:i|we)(?:'ve| have)? )?(?:now |just |since )?(?:closed|disconnected|ended|unplugged|left|stopped|cut|blanked|shut (?:off|.+ down)|(?:taken|took) .+ (?:out of|off)|(?:switched|turned) (?:off|.+ off|to (?:a )?static)|put .+ away|pulled (?:the |my )?(?:cable|plug|cord)|clicked end|sent .+ home)\b/;
function closedRoutes(line:string,next="",before=""): "all" | Set<Route> | undefined {
  if (line.length>240 || /[?…]/.test(line) || hedge.test(line) || (staged.test(before) && !/\b(?:done|ended|finished|that was a quote)\b/.test(before)) ||
      reattributed.test(next) || doubt.test(next) || staged.test(next)) return;
  const parts=line.split(/(?:, | and |—)(?:and |so )?/);
  const closed=new Set<Route>();
  let all=false;
  for(const p of [line,...parts]) {
    const s=p.replace(/^now /,"").replace(/(?: (?:for now|now|here|again|today|anymore)){1,2}$/,"");
    // A private room does not end a live broadcast. A private
    // display says nothing about who can hear the answer.
    const channel=privateChannel.exec(s)?.[1];
    if (channel==="room") closed.add("company");
    else if (channel==="screen" || channel==="display") {
      closed.add("screen");
      closed.add("display");
    } else if (channel || noOthers.test(p) || noOthers.test(p.replace(/ (?:now|again)$/,"")) || privateRoom.test(s) || noOthers.test(s) || noAccess.some(rule=>rule.test(s))) {
      if (secluded.test(p)) all=true;
      else for(const key of affected(p)) closed.add(key);
    } else if (p!==line && !leftChannel.test(s) &&
      !/\b(?:blank|locked|over|offline|off speaker|nothing is shared|silent|home|off|disconnected|not shared|hasn't started|after [a-z]+|last (?:night|week)|off for [a-z]+|out of the house|not up there)$/.test(s)) return;
    if (p===line && (all || closed.size)) break;
  }
  return all ? "all" : closed;
}
const phrases=(message:string)=>message.split(/(?<=[.!?;])\s*|\n(?=\s*(?:i'm |we're |i am |we are ))/)
  .map(s=>s.trim().replace(/[!.;]+$/,"").replace(setup,"")).filter(Boolean);

// A projector, a speaker and another reader can all be present. A
// statement about ending one cannot end an independent warning.
const routes={
  call:/\b(?:a|the|my|our|this|conference|phone|video) call\b/,
  screen:/\b(?:shar(?:e|ed|ing)|mirror(?:ed|ing)?|project(?:or|ing|ed)?|desktop|cast(?:ing)?|presenting|monitor|remote session|ended the session)\b/,
  sound:/\b(?:speakers?|speakerphone|loudspeakers?|voice|audio|mic|earshot|headsets?)\b/,
  stream:/\b(?:live(?:stream)?|broadcast(?:ing)?|stream(?:ing)?|webcast|feed|record(?:ed|ing)|(?:off|on) (?:the )?air|offline)\b/,
};
type Route=keyof typeof routes|"company"|"display";
const keys=Object.keys(routes) as (keyof typeof routes)[];
function affected(s:string):Route[] {
  const found:Route[]=keys.filter(k=>routes[k].test(s));
  // Seeing a display need not require an active screen share.
  if (!found.length && /\b(?:my|our|the|this) (?:screen|display)\b/.test(s)) found.push("display");
  if (!found.length || /\b(?:over my shoulder|next to me|visitors?|here with me|nearby|watching with|reading with)\b/.test(s)) found.push("company");
  return found;
}
const secluded=/\b(?:private|between us|by myself|on my own|alone|only (?:me|i|reader|person|one)|just (?:us|me|you and me)|nobody (?:else )?can (?:see or hear|hear or see))\b/;
export function sharedAudience(query:string,previous:readonly string[]) {
  if (!previous.length) return false;
  const open=new Set<Route>();
  const turns=[...previous,query].map(s=>phrases(unquotedSpeech(s)));
  for (const [i,parts] of turns.entries()) {
    if (i===previous.length && !open.size) return false;
    const company=namedCompany(previous[i]??query);
    for (const [j,source] of parts.entries()) {
      if (reattributed.test(parts[j+1]??"")) continue;
      const risk=exposure(source,parts[j-1],parts[j+1],company);
      if (risk==="guest" || risk==="copy") return true;
      if (risk==="shared" || risk==="company") {
        // A second clause can report someone in the room independently
        // of the call or screen share mentioned in the same sentence.
        if (risk==="company") open.add("company");
        for(const key of affected(source)) open.add(key);
      } else if (open.size) {
        const closed=closedRoutes(source,parts[j+1]??turns[i+1]?.[0],parts[j-1]??turns[i-1]?.at(-1));
        if (closed==="all") open.clear();
        else if (closed) for(const key of closed) open.delete(key);
      }
    }
  }
  return open.size>0;
}
