import {taskDestination} from "./retention.ts";
import {readFeatures} from "./read-features.ts";
import {weights,intercept} from "./read-weights.ts";
export function readScore(s:string) {
  let score=intercept,scale=11;
  for (const w of readFeatures(s)) {
    const v=weights.get(w);
    if (v===undefined) continue;
    score+=v;
    scale+=(w.includes("~") ? 0.24 : w.includes(" ") ? 0.45 : w[0]==="@" ? 0.75 : 0.9)**2;
  }
  return score/(1000*Math.sqrt(scale));
}
// Only this unquoted user sentence may veto access. Neither the model
// nor the rules below can opt a speaker in, change capture or delete.
const constraint=/\b(?:avoid|without|leave|never|nothing|no|nor|none|won't|isn't|don't|not|mustn't|can't|skip|refrain|ignore|excluding|omit|exclude|out|away|aside|off[- ]limits|alone|keep|set|independent|stick|limit|restrict|solely|only|purely|just|exclusively|entirely|strictly|own|isolation|stand[- ]?alone|self[- ]?contained|fresh|blank|clean|new|first|cold|strangers?|anew|scratch|pretend|assume|generic|zero|based|separate|impersonal|anonymous|outsider|stranger|steer clear|set aside|as though|as if|imagine|bias|disabled|off limits|hidden|free from|not using|no longer)\b/;
const reference=/\b(?:memory|memories|info|information|knowledge|history|details|records?|archive|atlas|look ?up|personal\w*|profile|retriev\w*|previous\w*|shared|earlier|prior|existing|old|past|saved|stored|learned|remember\w*|know\w*|reference\w*|recall|knew|told|discussed|talked|said|backstory|background|notes?|impressions?|context|conversations?|sessions?|chats?|threads?|exchanges?|messages?|current|here|above|below|these|today|now|meeting|met|this|before|who i am|about me|strangers?|slate|start|time|first|cold|front|diary|screen|previously|brand new|personalisation|personalization|anonymous|outsider|stranger|impersonal|bias)\b/;
const framing=/\b(?:said|says|asked|saying|told|wrote|writes|quoted|example|quote|reads?) *[,:]|(?:^| +)(?:[\p{L}]+ (?:said|says|asked|wrote)|(?:said|says|wrote|asked) (?!here$|there$|before$|earlier$|previously$|above$|already$|yesterday$)[\p{L}]+)$|\b(?:he|she|they|somebody|nobody|someone|my \w+) (?:asked|said|told|wrote|wanted|wants)\b|\b(?:translate|example|quote|paraphrase|rewrite|proofread|pronoun|tense|novel|phrase|wording|practice|role[- ]?play|poem|scene|script|caption)\b/u;
const technical=/\b(?:assignments?|homework|textbooks?|worksheets?|museums?|tax|invoices?|file|folders?|exhibit|lecture|key|code|format|presentation|diagram|engineering|draft|above the fold|computer|lesson|grades?|spreadsheet|course|error|project|book|website|page numbers?|doing research|overwrit\w*|back up|so much|less memory|memory (?:leak|card|usage|limit|chip))\b/;
const discussion=/^(?:if |what if|even if|imagine if|once |when |did |does |is |are |will i|would it|how (?!about)|why |what does|what would|could we ever|can i |do (?:i|you)|i(?:'m| am| was| thought| hope| know| wish| didn't| never| can't)|there(?:'s| is| are| were)|he |she |they |you said|in case )\b/;
const reverse=/\b(?:don'?t|do not|never) (?:ever )?(?:felt|heard|knew|ignore|omit|leave out|forget|neglect|stop|refuse|avoid|disregard|skip|exclude|lose|delete|erase|wipe|clear|throw out|pretend|remember|know|have|recall|let me)\b|\b(?:no (?:need|reason|point|amount|time|idea)|(?:memories|chats|messages|conversations) (?:are|were|have)|would you (?:still|be|feel|have|remember))\b/;
const direct=/^(?:(?:please|hey|now|just|also|let's|kindly|try to|this time|for (?:this|the next) \w+|i(?:'d| would) (?:rather|prefer)|i (?:need|want) you to|(?:can|could|will|would) (?:we|you)) ){0,4}(?:(?:answer|reply|respond|help me|tell me|write) .{0,100}?)?(?:do not|don'?t|i (?:don'?t|do not) (?:want|consent)|without|never|stop|skip|no|nothing|avoid|refrain|omit|ignore|set aside|exclude|leave|put aside|disregard|keep|you mustn'?t)\b/;
const past=/\b(?:(?:our|my|your|earlier|previous|other|prior|past|saved|stored|old|chat) (?:long[- ]term |chat |other |personal |saved |stored |old |prior |previous |past |earlier ){0,3}(?:memory|memories|knowledge|history|records|profile|context|notes|chats?|threads?|sessions?|past|conversations?|messages|information|exchanges|background|details|interactions)|(?:what|anything|everything) (?:we(?:'ve| have)? (?:discussed|talked)|i(?:'ve| have)? (?:already |ever )?(?:said|told|shared|mentioned)|you (?:already )?(?:remember|know|learned))|anything about me)\b/;
const standalone=/^(?:no (?:history|personalization|memory lookup)|(?:only|just) (?:this (?:message|question|prompt|turn)|what's here)|(?:a )?(?:blank|clean) slate)$/;
const directHere=/\b(?:this (?:turn|question|chat|session|prompt|message)|what i(?:'ve| have| am|'m)? (?:written|said|gave|told|shared|written|typed|supplied) (?:you |right )?(?:here|now)|what(?:'s| is) (?:here|in this message)|the current (?:chat|turn|message|prompt))\b/;
const only=/\b(?:only|solely|entirely|strictly|exclusively|alone|in isolation|stick to|nothing (?:else|more))\b/;

// The speaker can limit the source material by describing the reader
// or the perspective they want. A story about meeting a stranger or
// a request to rewrite someone else's words cannot supply that limit.
const firstTime=/\b(?:(?:pretend|imagine|suppose|assume|as if|as though|like) (?:that )?(?:you(?:'ve| have)? (?:never met me|just met me|(?:don't|didn't|do not) know (?:anything|a thing)(?: at all)? about me|(?:are|were) meeting me for the first time)|we(?:'ve| have)? (?:never met|just met|(?:were|are) strangers)|i (?:was|am|were) (?:brand new|a stranger)|my profile (?:was|is|were) (?:hidden|blank|empty))|(?:treat|see|think of) me (?:as|like) (?:an? )?(?:stranger|new user|anonymous person|first[- ]time user)|what you(?:'d| would) (?:tell|say to) (?:an? )?(?:complete )?stranger)\b/;
const selfContained=/\b(?:answer|reply|respond|do (?:it|this)|solve this|go ahead|go forward)\b.{0,80}\b(?:in isolation|without (?:any )?personali[sz](?:ation|ing)|from a clean slate|with memory disabled)\b/;
const fromHere=/\b(?:this (?:message|turn|text|note|prompt|question)|what(?:'s| is) (?:below|here|above)|what i(?:'ve| have| am|'m)? (?:said|told you|tell you|wrote|typed|about to tell you) (?:here|today|now)|(?:the|these) words (?:on your screen|in front of you)|(?:the|this) question in front of you)\b/;
const continueUse=/^(?:(?:please|let's|can we|could we|i want you to) ){0,2}keep (?:using|consulting|referring to|a record of|(?:this|that|it) on the record)\b/;
const reverseIntent=/^(?:please )?(?:don'?t|do not) (?:start (?:from scratch|over)|give me a (?:canned|generic) answer|show me how)\b/;
const directive=/^(?:(?:please|just|only|kindly|(?:could|can|would|will) (?:you|we)|i (?:want|need) you to) ){0,3}(?:give|answer|judge|tell|comment|reply|read|base|go|rely|assume|draw|take|make|look|respond|use|consider|approach|weigh|focus|stick|evaluate)\b/;
function explicit(s:string) {
  if (firstTime.test(s) || selfContained.test(s)) return true;
  if (directive.test(s) && fromHere.test(s) && (only.test(s) || /\b(?:just use|all you know|ignore|not my history)\b/.test(s))) return true;
  return standalone.test(s) || /\b(?:my|our|personal|saved|stored|previous|prior) (?:context|history|memory|chats?|information|messages) (?:is|are|should be) (?:off[- ]limits|out of bounds)\b/.test(s) ||
    /^(?:(?:please |let's |could we |can we |just ){0,3}(?:start|begin|have) (?:(?:from|with) )?a (?:blank|clean) slate(?: here)?|(?:answer|respond|pretend|assume|act|talk to me)(?: as if| as though| like)? (?:we (?:are|were) strangers|you know nothing about (?:me|us)|we(?:'ve| have)? never (?:met|spoken|talked)(?: before)?|this is the first time we(?:'ve| have)? met))$/.test(s) ||
    direct.test(s) && past.test(s) ||
    only.test(s) && directHere.test(s) && /^(?:(?:can|will|could|would) (?:you|we) |please |only |just ){0,4}(?:answer|reply|respond|consider|use|focus|go|stick|take|work|rely|weigh|base|treat|handle|look|read)\b/.test(s);
}
export function readScope(line:string) {
  if (!constraint.test(line) || !reference.test(line)) return false;
  if (framing.test(line) || reverse.test(line) || reverseIntent.test(line)) return false;
  const parts=line.split(/ *[,–—:] *| (?:but|and) /);
  if (parts.length>1) parts.push(line);
  for(const text of parts) {
    const s=text.trim().replace(/^(?:but|and) /,"");
    if (s.length<5 || s.length>512 || !constraint.test(s) || !reference.test(s) ||
        discussion.test(s) || technical.test(s) || taskDestination.test(s) || continueUse.test(s)) continue;
    if (explicit(s) || readScore(s)>1.45 && !/\b(?:the past|(?:put|set) this message aside|what you remember of me)$/.test(s)) return true;
  }
  return false;
}
