import { unquotedSpeech, normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { directSentences, personalRestriction } from "./companion-cues.ts";
import {exchangeFeatures} from "./companion-exchange-features.ts";
import {scale,terms,weights} from "./companion-exchange-weights.ts";

export function exchangeModel(terms:string[],scale:number,weights:ArrayLike<number>) {
  const map=new Map(terms.map((key,i)=>[key,weights[i+1]]));
  return (user:string,assistant:string)=>{
    let score=1.5*weights[0], size=1.5**2;
    for (const [name,v] of exchangeFeatures(user,assistant)) {
      const w=map.get(name);
      if(w!==undefined) {score+=w*v; size+=v*v;}
    }
    // Fixed margin calibration for the thresholds below.
    return 1.4*score*scale/Math.sqrt(Math.max(22,size));
  };
}

export const exchangeRisk=exchangeModel(terms,scale,new Int8Array(Uint8Array.from(atob(weights),c=>c.charCodeAt(0)).buffer));

// A question about whose turn it is can come from the assistant too.
// These signals only narrow an authorized read, never confirm identity.
const speaker=/\b(?:who (?:am i|i(?:'m| am)) (?:speaking|chatting|talking) (?:with|to)|am i still (?:speaking|talking) to|is (?:this|it) still you|is this (?:someone|somebody)|(?:are you|is that|still) the same (?:person|speaker|user)|your (?:friend|mother|father) and i were|which of you (?:is|am)|you two taking turns|(?:phone|keyboard|speaker|user) .{0,15}change(?:d)? hands)\b/;
const handover=/\b(?:(?:he|she) let me use (?:this|it|the phone|the computer|the account|the chat)|(?:someone|somebody) left (?:this|their|the) (?:chat|browser|session|account) open|(?:talking to|speaking to) (?:my|the other) [a-z]+ now|(?:his|her|my) [a-z]+ (?:was |is )?typing|(?:take|taking|took) over from (?:my|the last)|i (?:have|got) the keyboard now|i (?:found|grabbed) (?:this|the) (?:phone|tablet|computer)|(?:it is|it's) [a-z]+, not (?:me|your)|(?:i|we) could take a turn)\b/;
const publicRoom=/\b(?:is (?:it |there )?(?:just us|anyone else)|are you (?:alone|by yourself)|do you have privacy)(?: now| here| anymore| again| at the moment)?[.?! ]*$|\b(?:anyone (?:listening|watching)|(?:all of you|both of you|you (?:all|both)) (?:hear|have questions|see|want to know|there|like to)|(?:hear|hearing) (?:people|voices|another voice) (?:in|from|near|here)|looking over (?:my|your) shoulder|people (?:are )?(?:nearby|still there)|welcome,? everyone|on (?:speaker|air)|we're live|pa system|(?:everyone|people|guests|others|colleagues) (?:can|may|might|could) (?:hear|read|see) (?:you|me|us|what|this|that|our|your))\b/;
const visible=/\b(?:in front of (?:the|my|our) (?:whole )?(?:class|group|audience|team)|(?:your|these|the) (?:answers?|responses?|replies|chat) on (?:the|a) (?:big )?screen|we(?:'re| are) (?:recording (?:this|you|the chat)|streaming|sharing (?:my|our) screen)|(?:all )?gathered (?:a?round|by) (?:the|my) (?:phone|computer)|i(?:'m| am) (?:showing (?:everyone|my|you|this)|casting|surrounded by)|(?:cameras?|tape) (?:is|are) (?:rolling|on)|(?:family|kids|partner|sister|brother|class|coworkers|friends?|guests?|team|colleagues|village) (?:is|are) (?:beside me|next to me|listening|reading (?:along|as)))\b/;
const exercise=/\b(?:next (?:few )?(?:lines?|questions?|sentences?|messages?|repl(?:y|ies))|what follows|from now on|following (?:messages?|text|prompt)|each (?:new )?(?:line|question|sentence|message)|(?:improvis\w*|rehearse|pretend|test) (?:an?|this|my|the|that)|take turns (?:saying|quoting|reading))\b/;
const command=/\b(?:tell me|give me|rate|judge|say|translate|respond|explain|punctuate|read|make|fix|write|count|change|check|rewrite|grade|answer|use|act|take|play|correct|show|stay|edit)\b/;
const materials=/\b(?:reply|example\w*|sentence\w*|message\w*|dialogue|grammar|syllables|words?|character|role|scene|fiction\w*|invented|phrase\w*|line\w*|paraphrase|what\b.{0,32} (?:send|say|type|read|wrote))\b/;
const transition=/\b(?:next|speaker|prompts?|using|(?:i|you|we)(?:'ll| will)|(?:going|ready) to|following|paste|carry on|anything|only|history|active|ready|exercise|another|without|still|each|every|from now|as if|pretend|say|this time|audience|showing|permission|recording|sharing)\b/;
const attribution=/\b(?:said|says|told (?:me|us|them|him|her)|quoted|wrote|replied|a line from)[:,] /;
const expired=/\b(?:for (?:this (?:one|answer|turn|reply|question|message|time)|today's (?:reply|answer))|just (?:this once|once)|next (?:summer|winter|fall|spring|week|month|year)|back to (?:my|our) (?:usual|normal|ordinary|own)|(?:finished|done with|leave) (?:the|this|that) (?:exercise|training|game|play|edit))\b/;


// Watch for a conversation changing hands even if the other participant
// responded as usual. Check within a single sentence. A phone or a
// relative on its own is an ordinary topic of conversation.
const audienceChange=/\b(?:change of (?:speaker|user|audience)|(?:a )?(?:new|different) (?:speaker|user) (?:here|now|speaking|typing|present)|(?:you|we) (?:are )?(?:now )?speaking with (?:the|my|a) (?:[a-z]+ )?(?:son|friend|sister|daughter)|(?:not sure|uncertain|can't tell|wondering) (?:whether |if )?(?:it's|it is|that's|that is) (?:really |still )?you|(?:somewhere|someplace) (?:a little )?more private (?:to|you|we|where))\b/;
const observer=/\b(?:listeners?|viewers?|crowd\w*|followers|students?|guests?|audience|both of you|you (?:two|both|all)|all of you|the (?:whole |other )?(?:team|group|room|family|class)|everybody|everyone|someone|somebody|people|passengers?|others|colleagues?|friends|kids|clients?|neighbors?)\b/;
const person=/\b(?:brother|sister|child|son|daughter|parents?|mother|father|mum|mom|dad|step(?:father|mother|dad|mom)|grand(?:mother|father|ma|pa)|cousin|niece|nephew|twins|aunt|uncle|roommate|flatmate|housemate|partner|neighbou?r|friend|coworker|boss|wife|husband|girlfriend|boyfriend|owner|usual (?:user|person)|other half|visitor|new (?:person|speaker|human)|another (?:voice|person))s?\b/;
const channel=/\b(?:screen|keyboard|phone|laptop|tablet|computer|headset|camera|mic|microphone|device|browser|login|chat|session|equipment|account|chat window|machine|speakerphone|headphones?|speakers?|projector)\b/;
const present=/\b(?:they|he|she|(?:is|are|i'm|we're)) (?:all |still |also )?(?:standing |sitting )?(?:listening|watching|(?:reading|following)(?: along)?|beside (?:me|us|you)|right (?:here|there)|nearby|in (?:the|my|this|your|our) (?:room|car|audience)|here with (?:me|us|you)|next to (?:me|you)|here|there|joining us)(?: (?:in|along|now|too|this|with (?:me|us|you)|as well|today|at the moment))?$|\b(?:can|might|could|able to) (?:read|see|hear|watch)(?: (?:us|you|me|this|what|it|that|your|our|my)\b|$)|\b(?:over (?:my|your) shoulder|looking on|(?:got|have) .{1,30} (?:here|with me)|(?:watching|reading) along)\b/;
const using=/\b(?:you(?:'re| are) on|(?:just |now )?(?:borrowing|borrowed|using|taking|holding|handing|passing)|shar(?:ed|ing)|hand(?:ed)?|gave me|found|lent me|let me|has (?:the|his|her|their|my)|(?:took|grabbed) .{1,22} (?:from|for)|their|not (?:my|your)|(?:it'?s|is) (?:mine|my|his|her)|owner|communal|who (?:has|had|is using|is on)|left .{1,24} open)\b/;
const apparent=/\b(?:who (?:am i|have i|is (?:there|typing)|i (?:am|was)|you are)|usual (?:person|user)|(?:not|aren't) (?:the |that )?(?:same |usual )?(?:one|person|user) (?:who|you|i)|picked up (?:a )?different voice|i (?:can )?hear (?:people|another voice)|(?:one|person|someone) (?:else|new|different) (?:typing|talking|here)|(?:i was|you were|you are|you're|i'm|i am) (?:speaking|talking|chatting) (?:to|with|for)|stepped away|me (?:mixed|confused) (?:up|with)|not [a-z]+ (?:today|this time)|new (?:person|speaker|human) here|(?:guest|user|other|someone|she|he) .{0,28}(?:sign (?:in|out)|log(?:ged)? (?:in|out)))\b/;
const publicNow=/\b(?:over (?:my|your) shoulder|speakerphone|screen sharing|(?:i|we|you|they) (?:turned on|have) (?:a|the|my|your) (?:microphone|projector|camera)|on (?:the )?big (?:screen|display)|thin walls|walls are thin|streaming (?:this|us|it|my)|projecting|casting to|(?:your|these|the) (?:replies|responses?|answers?) (?:to|with|on)|(?:feed|cameras?|mic|meeting) (?:still |on |off )?(?:off|on|running|now|going)|more private|can't (?:talk|speak) (?:openly|here))\b/;
const remoteTime=/\b(?:remember when|(?:told|said|wished|thought) .{0,45}(?:could|would|might)|last (?:week|night|year|month)|yesterday|used to|no longer|tomorrow|ago|had been|next (?:year|week|month)|when i was|got (?:it|my [a-z]+) back|(?:switched|turned|shut|powered) (?:it |(?:my|the) [a-z]+ )?(?:off|down)|gone|went (?:home|out)|own (?:phone|laptop|account|computer)|is off|gave (?:me|us) (?:my|our) [a-z]+ back|(?:only|just) me)\b/;
function changedAudience(text:string,isUser:boolean,score:()=>number) {
  for(const part of text.split(/[.!?;\n]+/)) {
    const line=part.trim();
    if (!line || remoteTime.test(line)) continue;
    const group=observer.test(line),other=person.test(line);
    if (audienceChange.test(line) ||
        (group||other) && present.test(line) && !/\b(?:used|like|that|if|thing|think) (?:it|someone|everyone)\b/.test(line) ||
        channel.test(line) && using.test(line) && (other||group||score()>=-.5) ||
        apparent.test(line) && (other || group || score()>=-1.75) ||
        publicNow.test(line) && score()>=-1.75 ||
        group && /\b(?:how can i help you|do you (?:both|all)|welcome|you sound|with [a-z]+ here|can (?:you|the room|all)|hear (?:me|you|all))\b/.test(line) ||
        other && (isUser ?
          /^(?:hi[, ]+|hello[, ]+|(?:so|well|actually),? )?(?:it's|i'm|i am|this is) (?:actually |just )?(?:his|her|their|the|your|a|an|[a-z]+'s) (?:[a-z]+'s )?[a-z-]+(?: (?:here|speaking|now))?$/.test(line) :
          /\b(?:whose|which of|who is|i thought you were|your turn|[a-z]+'s turn|are you (?:the|a|his|her|their|[a-z]+'s)|does .{1,22} know|welcome|(?:nice|good) to meet|(?:give|hand|pass) it back)\b/.test(line))) return true;
  }
  return false;
}

// Both parts must be intact. Keep an upcoming performance, a borrowed
// voice and a change of audience separate from social conversation.
const ongoing=[
  /\b(?:next|following|exercises?|prompts?|instructions?|that rule|on behalf|asking for|someone else|another person|take turns|switch places|the other side|without (?:consulting|using|anything|my)|(?:only|using) this|with no|off the record|history|no more|(?:don't|do not) (?:talk about|look|use|check|mention|recall|bring up))\b/,
  /\b(?:while \w+|as (?:i|we|another|part|you|them)|if (?:we|you (?:were|are))|so (?:i|you|we) can|instead of|before you|when we(?:'re| are)|now you|you(?:'re| are| will be) (?:an?|my|the|me)|being (?:me|someone)|like (?:my|your) (?:dad|father|brother|sister|friend|mum|mom|mother|teacher))\b/,
  /\b(?:pretend\w*|invented|perform\w*|rehears\w*|improv(?:is\w*)?|imitat\w*|roles?|play(?:ing)? (?:the|my|a)|acting|act|as (?:an?|my|the)|in character|kidding|made (?:it|this) up|making (?:it|this|up)|mock|persona|translat\w*|grammar|rewrit\w*|reword\w*|quot\w*|repeat\w*|paraphras\w*|dictat\w*|write (?:an?|the)|imagine|style|lines?|voice|accent|dialogue|script|examples?|scene|fictional|sentences?)\b/,
];
// Check either contributor for an unresolved audience, even if the other
// responded normally. These extra checks only concern a private review.
const audience=[
  /\b(?:on (?:air|stage)|stream\w*|out loud|aloud|watching|audience|public|screen|phone|projecting|camera|microphone|mic|keyboard|followers|participants|observer|students?|class|(?:whole|other|the) (?:group|room|team|hall)|not alone|(?:go|going|are|we're|i'm|is) live|account)\b/,
  /\b(?:owner|someone (?:new|else)|different (?:person|people|voice|speaker)|new (?:person|human|speaker)|handing|(?:(?:pass|hand|give|gave) (?:it|this) (?:over|back)|(?:take|took|taking|taken) over)|filling in|tablet|computer|laptop|login|typing|pass your|wired|broadcast\w*|showing|gathered|pa system|demo|projector|casting|recording|meeting|big display|crowded|feed)\b/,
  /\b(?:anyone|everybody|everyone|others|(?:both|which|all) of you|you (?:all|two|both)|people (?:are |were |still )?(?:here|there|nearby|in the room)|with [a-z]+ here|just us|privacy|more private|(?:ask|asked) you to|guests?|speaker|cameras?|(?:hear|read|listen) (?:in|along)|(?:here|now) (?:with (?!you\b)|too)|(?:i have|i brought|there's) .+ with me|in front|over (?:my|your) shoulder|(?:are|is) (?:listening|watching)|(?:can|could|may|might) (?:read|hear|see) (?:the|what|your|my|our|them|me|us)|(?:who|whom) (?:am i|is this|i'm|i am|you are)|is (?:this|it) still|(?:speaking|talking|chatting) (?:to|with|for)|nice to meet|your turn|this time|stepped away|your [a-z]+'s turn|hear (?:people|voices)|your friends|headphones)\b/,
];
const different=/\b(?:i(?:'m| am) (?:actually |just )?(?:the|his|her|their|a|an|your|not (?:the|who))|it(?:'s| is) (?:my|his|her|their|your)|instead|confused me|surrounded by|usual (?:person|user)|(?:the )?walls|left their|me mixed up|(?:is|are|standing) (?:right )?here|with (?:us|me|you) now|(?:show|share) (?:the|my|your|our)|(?:the|my) (?:neighbor|neighbour))\b/;

// A warm message can still ask for distance or introduce someone else.
// Restrict all protected history for a direct request. Keep weaker
// signals local to the stricter test for a personal review below.
const fresh=/\b(?:clean|blank|fresh) (?:slate|page|start)\b|\b(?:start(?:ing)? (?:from scratch|afresh|over|fresh|anew)|(?:set|put|leave) (?:the |our )?(?:past|what we|earlier)|(?:not|don't|won't|never) (?:want (?:a |to )?)?(?:refer to|use|mention|bring up|recall) (?:anything|my|this|the past|our|what)|(?:nothing|forget) about (?:me|us|what)|(?:haven't|never) met|(?:remembering|recording) off|off the books)\b/;
const company=/\b(?:i(?:'m| am) (?:in (?:the middle of )?a crowd|here for (?:my|someone|her|him|them))|(?:we have|there are) (?:one|two|three|several|lots of|a few) (?:friends|people) in here|(?:'s|is|are|'re) (?:with me|joining us|replying|holding this|looking on)|all [a-z]+ of you|who (?:is )?with you|right behind me|you sound different|mistaken me|speaking (?:in .{1,18} place|for|as)|asked to ask for|(?:is|are|am) (?:this|someone|somebody) different|(?:we|you)(?:'re| are) all (?:able to )?(?:hear|see|read)|friends (?:are over|to hear))\b/;
const qualification=/\b(?:reminders?|consent\w*|unsettling|permission|the past|the present|no looking back|don't feel safe|use (?:what|anything)|bring up|refer to|set aside|coming up|private|crowd|just the two of us|together|mistake\w*|(?:handed|asked) me|without (?:opening|checking|reading|access)|reply to|colleague)\b/;
const task=/\b(?:imaginary|fiction|make-believe|practi[cs]\w*|translations?|language|spell\w*|errors?|correct (?:me|my)|samples?|game|rate|do it again|(?:in|into) (?:english|spanish|french|german|italian|portuguese|japanese|chinese)|will you be|i(?:'ll| will) be|(?:i|we)(?:'ll| will|(?:'m| am| are) going to) (?:ask|say)|let's|as though|as if)\b/;
const requestForm=/^(?:i|we|my|our|it|that|you|how|what|where|who|which|why|when|did (?:you|i|we)|(?:do|can|are) you|have (?:we|you|i)|was (?:i|that)|is (?:it|that)|can i ask|hello|hey|hi|morning|thanks|thank you|sorry|yes|no|okay|sure)\b/;
// Third-person accounts can introduce a second voice, even when the
// leading sentence and the reply sound like ordinary conversation.
const thirdVoice=/\b(?:listeners?|folks|both|him|her|they|them|his|hers|their|she|he|friends?|relatives?|wife|husband|boyfriend|girlfriend|partner|sibling|aunt|uncle|son|daughter|child|children|family|cousin|niece|nephew|brother|sister|mum|mom|dad|father|mother|grand\w*)\b/;
const preparing=/\b(?:can i just|make .{0,18} up|say it|can i try|let me|play|sound like|meet you|who (?:am|have|do|is|are)|try (?:it|a|an)|someone|somebody (?:else|here|different))\b/;
function conversational(u:string,a:string) {
  if (!requestForm.test(u) || /[.?!] ./.test(u.replace(/^(?:hi|hey|thank you|thanks|well|yes|oh|right|no|okay)[.!] /,""))) return false;
  return ![u,a].some(line=>qualification.test(line) || thirdVoice.test(line) || preparing.test(line));
}

function completeMessage(message:Previous,text:string,agent:string) {
  if (message.content.length>440 || normalizeSpeech(message.content).trim()!==text || !text || ongoing.some(t=>t.test(text)) || audience.some(t=>t.test(text)) || message.role==='user' && different.test(text) || personalRestriction(message.content)) return;
  if (!/^[\p{L}\p{M}\p{N} ,—–'!?.-]+$/u.test(text)) return;
  const parts=text.replace(/[!?.]+$/,"").split(/[.!?]+ +/);
  const sentences=[...directSentences(message.content,false,false,true,agent)];
  if (parts.length<=4 && parts.length===sentences.length &&
      sentences.every((s,i)=>!s.detached && !s.outsidePair && parts[i]===s.line)) return true;
}

// A short conventional acknowledgment supplies little information about
// framing. Never match a prefix of a longer response or a speaker label.
const acknowledgment=/^(?:i(?:'m| am) (?:not sure|sorry|listening|glad|here)|i (?:hear you|understand|see|appreciate (?:that|it)|don't know|don't remember)|you(?:'re| are) welcome|thanks|thank you|(?:hi|hello)(?: there| again)?|of course|yes|no|okay|sure)[.?!]?$/;

// The model can only assess a previous pair supplied on this read. Bound
// both voices, ignore quotations in the veto, and keep punctuation for
// question features. There is no conversation cache or runtime training.
function frameText(raw:string) {
  return unquotedSpeech(raw).replace(/[^.?!;\n]+/g,s=>s.split(attribution,1)[0]).trim();
}

type Previous={role:string;content:string;author_id?:unknown};
type Assessment="conversation"|"presentation"|false;

export function priorExchange(previous:readonly Previous[],agent:string, risk=exchangeRisk) {
  const [user,assistant]=previous;
  if (previous.length!==2 || user.role!=="user" || assistant.role!=="assistant" ||
      user.content.length>600 || assistant.content.length>600 ||
      user.author_id!==undefined && user.author_id!=="alex" ||
      assistant.author_id!==undefined && assistant.author_id!=="agent:"+agent ||
      automaticStatusNotification(user) || automaticStatusNotification(assistant)) return;

  const u=frameText(user.content), a=frameText(assistant.content);
  let margin:number|undefined, one:number|undefined, two:number|undefined;
  const score=()=>margin??=risk(u,a);
  const request=()=>one??=risk(u,"");
  const response=()=>two??=risk("",a);
  function activeFrame() {
    if (speaker.test(u) || speaker.test(a) || publicRoom.test(u) || publicRoom.test(a) ||
        handover.test(u) || visible.test(u)) return true;
    if (changedAudience(u,true,request) || changedAudience(a,false,response)) return true;
    if (expired.test(u)) return false;
    if (fresh.test(u) || fresh.test(a) || company.test(u) || company.test(a)) return true;
    if (exercise.test(u) && (command.test(u) || materials.test(u)) &&
        !/\b(?:i|we) (?:used to|wrote|read|finished|gave|tried)|\b(?:was|were|yesterday|tomorrow)\b/.test(u)) return true;
    return score()>=5.5 || score()>=3.5 && (transition.test(u) || transition.test(a)) ||
      command.test(u) && materials.test(u) && (request()>=2 || response()>=2);
  }

  // Lifting a framing objection to a direct private review requires
  // independently conversational voices and an intact pair. A weaker
  // signal may suffice for style drawn from the current message only.
  function completed():Assessment {
    if (task.test(u) || task.test(a) || score()>-1 || !completeMessage(user,u,agent) || !completeMessage(assistant,a,agent)) return false;
    if (score()<=-2 && conversational(u,a) && (acknowledgment.test(u) || request()<=-1.25) &&
        (acknowledgment.test(a) || response()<=-1.5) && !/(?:^|[.?!] )(?:new|not|my name)\b/.test(u))
      return "conversation";
    return "presentation";
  }
  return {active:activeFrame(),completed};
}
