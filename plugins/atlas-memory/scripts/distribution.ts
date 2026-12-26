// A copy of a reply can outlast a call or a screen share. Only inspect
// unquoted user speech. Resolve the actor, the reply and its destination
// together, before looking for the looser clues of a live audience.
const plan=/^(?:(?:my|our) plan is to|(?:i|we)(?: (?:really|actually|do))?(?:(?:'ll| will)(?: (?:have|need) to)?| (?:intend|want|need|hope|ought|have(?: got)?) to|'ve got to| must| plan (?:to|on)|'d (?:like|love) to)|(?:i'm|i am|we're|we are)(?: (?:going|planning|intending|about|hoping|supposed|required|expected|obliged) to| planning on| thinking of)?) (?:be |also |just |then |only ){0,3}/;
const permission=/^(?:(?:can|may|could|might) (?:i|we)|(?:(?:would|do) you )?mind (?:if (?:i|we)|me|us)|(?:(?:is it|would it be) )?(?:ok(?:ay)?|all right|alright|fine) (?:if (?:i|we)|(?:for (?:me|us) )?to)|(?:can|could|would|will) you let (?:me|us)|do (?:i|we) have (?:your )?permission to) /;
const request=/^(?:(?:(?:can|could|would|will) you|please|just|kindly|i (?:want|need) you to|i'd like you to) ){0,3}/;
const scheduled=/^(?:(?:later(?: today)?|now|tomorrow|tonight|next (?:week|month)|afterwards|then|instead|first|also|so)[ ,]+){0,2}/;
const hypothetical=/^(?:if|suppose|imagine|pretend|what if|how (?:do|can|could|should)|would it be legal|in (?:my|the) (?:story|play|script|novel)|(?:please )?(?:translate|edit|rewrite|proofread))\b/;
const reported=/\b(?:said|says|wrote|asked|asks|told me|told us|words are|line is)[:,] (?!…)/;
const attribution=/^(?:(?:that|it|this) (?:is|was) (?:just )?(?:a|the|my|her|his|their) (?:line|example|quote|question|rehearsal)|those (?:are|were) (?:her|his|their) words)\b/;
const denied=/^(?:(?:(?:i|we) )?(?:won't|will not|would never|don't|do not|didn't|did not|must not|mustn't|never|have no plans to|decided against)|(?:i'm|i am|we're|we are) (?:not|never)|(?:i|we)'d rather not) (?:(?:be|(?:going|planning|intend|plan|want|have|need|supposed|required|expected|obliged) to|ever) ){0,2}/;

const indirect=/^(?:(?:i|we) had to|(?:i|we) never said (?:i|we)'d|(?:he|she|they|[\p{L}'-]+) (?:asked|told) (?:me|us) to|(?:i'm|i am|we're|we are) (?:learning|discussing) how to) /u;

const publish=/^(?:publish(?:ed|ing)?|broadcast(?:ing)?|publici[sz](?:e|ed|ing)|circulat(?:e|ed|ing)|distribut(?:e|ed|ing))$/;
const quote=/^(?:quot(?:e|ed|ing)|cit(?:e|ed|ing))$/;
const deliver=/^(?:address(?:ed|ing)?|send(?:ing)?|sent|relay(?:ed|ing)?|pass(?:ed|ing)?|forward(?:ed|ing)?|(?:e-?)?mail(?:ed|ing)?|text(?:ed|ing)?|giv(?:e|en|ing)|gave|show(?:ed|n|ing)?|tell(?:ing)?|told|repeat(?:ed|ing)?|read(?:ing)?|shar(?:e|ed|ing)|cop(?:y|ied|ying))$/;
const include=/^(?:post(?:ed|ing)?|repost(?:ed|ing)?|print(?:ed|ing)?|us(?:e|ed|ing)|play(?:ed|ing)?|includ(?:e|ed|ing)|reproduc(?:e|ed|ing)|put(?:ting)?|past(?:e|ed|ing)|run(?:ning)?|upload(?:ed|ing)?|featur(?:e|ed|ing))$/;
const isTransfer=(verb:string)=>publish.test(verb)||quote.test(verb)||deliver.test(verb)||include.test(verb);

const alternative=/^(?:the answers? to (?:an?|the|our|your) (?:[\p{L}]+ ){1,5}to|(?:you )?(?:my|his|her|their) (?:reply|answer|response|message)|(?:a )?(?:page|quote|passage|excerpt) from (?:my|his|her|the|a) [\p{L}'-]+)\b/u;
const output=/^(?:(?:a |the )?(?:part|copy|screenshot|recording|printout|summary|excerpt|photo) of )?(?:(?:your|this|the next|our) (?:(?:whole|entire|spoken|exact|next|full|current) )?(?:repl(?:y|ies)|responses?|answers?|messages?|words?|opinions?|views?|thoughts?|comments?|take|position|suggestions?|recommendations?|chat|thread|conversation|exchange|transcript)|(?:a )?quote from you|(?:what(?:ever)?|anything|everything) you (?:just |will )?(?:say|said|write|wrote|think|remember|send|suggest|decide|recall|tell me|told me)(?! in (?:your|that|the) (?:article|essay|book|report|story|paper)\b))\b/;
const pronoun=/^(?:it|that|this)(?=$|[?,]| (?:to|with|for|in|on|at|over|into|along|out|online|publicly|is|will|goes|was)\b)/;
// In “post your reply” the post is a verb, so “it” can still refer to the reply.
const document=/\b(?:article|story|essay|letter|book|paper|report|brochure|document|speech|editorial|painting|photo|poem|file|draft|video|slide|picture|post(?! (?:your|this) (?:next )?(?:answer|response|reply)\b))\b/;
const question=/^(?:who|what|when|where|why|how|do|does|did|can|could|would|tell|remind|give|describe)\b.*\b(?:i|my|me|our|we|you|your)\b/;
function reference(words:string,previous:string,verb:string) {
  if (quote.test(verb) && /^you\b/.test(words)) return "you";
  const named=output.exec(words);
  if (named) return named[0];
  if (deliver.test(verb) && !document.test(previous)) {
    const definite=/^the (?:answer|reply|response)\b(?! to (?:an?|the|our|your) (?:[\p{L}]+ ){1,5}to )/u.exec(words);
    if (definite) return definite[0];
  }
  const short=pronoun.exec(words);
  if (!short || document.test(previous)) return;
  if (short[0]==="this" || question.test(previous) || /\b(?:your|this) (?:next )?(?:reply|response|answer)\b/.test(previous)) return short[0];
}

// A recipient need not be a name we recognize. Check each grammatical
// recipient, including lists that start with the speaker or their inbox.
const self=/^(?:me|myself|my (?:own |private |work |personal ){0,2}(?:inbox|mailbox|email|address|phone|computer|tablet|account|notes|notebook|diary|records|files|journal|clipboard|research|reference|use|archive))\b/;
const recipient=/^(?!(?:i|we|you|us|no|nobody|not|please|thanks|to|see|check|keep|use|save|remember|understand|make|help)(?:$|[ ,]))[\p{L}][\p{L}'-]*/u;
const venue=/^(?:online|publicly|(?:in|into|for|on|at|over|via|through) (?:(?!about |to |of )[\p{L}'-]+ ){0,5}(?:zine|journal|publication|newsletter|newspaper|paper|magazine|press|blog|article|essay|speech|page|board|post|site|website|web(?: page)?|podcast|forum|channel|chat|group|show|program(?:me)?|bulletin|broadcast|social media|feed|mailing list|column|edition|op-ed|yearbook|meeting|event|readers|audience|public|panel|class|talk|presentation|radio|conference|book))\b/u;
function recipients(dest:string) {
  let local=false;
  for (const part of dest.split(/(?:, | (?:and|plus|except|apart from|as well as|along with|then) )/)) {
    const s=part.replace(/^(?:(?:then|also|to|and|with|just|only) ){0,3}/,"");
    if (self.test(s) || /^(?:i|nobody|no one)\b/.test(s)) local=true;
    else if (recipient.test(s)) return true;
  }
  if (local) return false;
}
function destination(rest:string,verb:string) {
  const s=rest.replace(/^(?:(?:straight|directly|on|out|along|out loud|aloud|just|only|later|tomorrow) ){0,4}(?=to |with |in |on |at |for |online|publicly)/,"");
  if (/^(?:privately|in private|on my own|for myself)$/.test(s)) return false;
  const route=/^(?:to|with) (.+)$/.exec(s);
  if (route && (!include.test(verb) || /^(?:post|upload|put)/.test(verb))) return recipients(route[1]);
  if (/^(?:in|for|into|on) /.test(s) && (self.test(s.slice(s.indexOf(" ")+1)) || /\bfor my eyes only\b/.test(s))) return false;
  const letter=/^(?:in|for) (?:[\p{L}'-]+ ){0,4}(?:letter|report|message|email|text|memo) (?:to|for) (.+)$/u.exec(s);
  if (letter) return recipients(letter[1]);
  if (venue.test(s) || publish.test(verb)) return true;
  if (/^for (?:my|our|him|her|them|everyone|the whole)\b/.test(s)) return recipients(s.slice(4));
}

type Transfer={outside?:boolean, matched:string};
function active(words:string,previous:string,directed:boolean):Transfer|undefined {
  const [verb]=words.split(" ",1);
  if (!isTransfer(verb)) return;
  const body=words.slice(verb.length+1).replace(/^(?:along|on|out loud|out|aloud|exactly) /,"");
  const start=words.length-body.length;
  const subject=reference(body,previous,verb);
  if (subject) {
    const rest=body.slice(subject.length).trim();
    if (directed && /^what you (?:said|wrote)/.test(subject) && /\b(?:yesterday|last (?:week|month|night|year)|before)$/.test(rest)) return;
    return {outside:destination(rest,verb),matched:words.slice(0,start+subject.length)};
  }
  // "Show her your reply" and "tell my friend what you remember".
  if (!/^(?:send|give|mail|e-?mail|text|forward|tell|show|read|pass)/.test(verb)) return;
  const unrelated=alternative.exec(body);
  if (unrelated) {
    const rest=body.slice(unrelated[0].length);
    const another=/^ (?:and|plus|as well as) (.+)$/.exec(rest);
    const second=another && output.exec(another[1]);
    if (second && another) return {outside:destination(another[1].slice(second[0].length).trim(),verb),matched:words};
    return {outside:false,matched:words.slice(0,start+unrelated[0].length)};
  }
  let offset=0;
  for(let count=0;count<5;count++){
    const space=body.indexOf(" ",offset);
    if (space<0 || space>64) break;
    const person=body.slice(0,space),message=body.slice(space+1);
    if (!/^[\p{L}' -]+$/u.test(person) || /\b(?:to|if|about|that|when|whether|why|what|for)\b/.test(person)) break;
    const object=reference(message,previous,verb) ?? (directed && /^(?:tell|show)$/.test(verb) &&
      /^(?:what|where|when|why|how|whether|who) (?:i|we|my|our|you)\b/.exec(message)?.[0]);
    if (object) return {outside:recipients(person),matched:words.slice(0,start+space+1+object.length)};
    offset=space+1;
  }
}
function passive(words:string,previous:string) {
  const wanted=words.replace(/^(?:i|we) (?:need|want) /,"");
  const subject=reference(wanted,previous,"");
  if (!subject) {
    const receiving=/^([\p{L}' -]{1,48}) (?:will|is going to|are going to) (?:get|receive|see|read|hear) (.+)$/u.exec(words);
    if (receiving && output.test(receiving[2])) return recipients(receiving[1]);
    return;
  }
  const rest=wanted.slice(subject.length).trim();
  const predicate=/^(?:(?:is|are) (?:going to be|going|meant)|(?:will(?: have to)?|must|needs? to|ha(?:s|ve) to) (?:be|go)|will end up|goes|is|are) /.exec(rest);
  if (!predicate && words===wanted) return;
  const action=rest.slice(predicate?.[0].length??0);
  const [verb]=action.split(" ",1);
  if (isTransfer(verb)) return destination(action.slice(verb.length+1),verb);
  if (predicate && /^(?:is|are) $/.test(predicate[0]) && !action.startsWith("for ")) return;
  return destination(action,"");
}

// A request can state both the intended reply and how it will be used.
function requestedVersion(words:string) {
  const ask=/^(?:give me|i (?:need|want)|write|prepare|draft) (?:an?|the) (?:answer|response|reply|version) (?:i can|we can|to) ([a-z]+) (.+)$/.exec(words);
  if (!ask || !isTransfer(ask[1])) return;
  if (/^(?:show|tell|send|give)$/.test(ask[1])) return recipients(ask[2]);
  return destination(ask[2],ask[1]);
}


// A newly requested message may have its own audience. The object
// is the draft, even when “reply” never appears. Require both a
// composition request and a recipient or place of distribution.
const compose=/^(?:help (?:me|us) )?(?:write|draft|prepare|compose|create|put together|make|give me)(?: (?:me|us))? /;
// Asking for a note names a new draft. Merely writing one can be
// background to a private lookup, such as the name of its recipient.
const need=/^(?:i|we)(?:'d like| would like| want| need|(?:'ll| will) need) (?=(?:an?|the|this|our|my) )/;
const writing=/^(?:i'm|i am|we're|we are) (?:writing|drafting|preparing|composing|creating|putting together|making) /;
const documentType=/^(?:(?:an?|the|this|our|my) )?(?:(?!(?:to|for|from|about|on|in|of|with) )[\p{L}'-]+ ){0,3}?(?:welcome|intro(?:duction)?|bio(?:graphy)?|announcement|note|message|invitation|letter|e-?mail|memo|speech|post|reply|response|update|summary|text|caption|notice|blurb|toast|greeting|line|paragraph)\b/u;
function draftRequest(action:string,source=action) {
  const direct=compose.exec(action);
  const ordered=direct ?? need.exec(source);
  const prefix=ordered ?? writing.exec(source);
  if (!prefix) return;
  const text=(direct ? action : source).slice(prefix[0].length);
  const type=documentType.exec(text);
  if (type) return {rest:text.slice(type[0].length),direct:!!direct,bySpeaker:!ordered};
}
const addressee=/^(?:my|our|your|his|her|their|the) (?:[\p{L}'-]+ ){0,2}(?:friend|partner|brother|sister|aunt|uncle|child|son|daughter|mom|mum|dad|mother|father|wife|husband|coach|instructor|teacher|supervisor|manager|colleague|customer|client|doctor|therapist|neighbor|neighbour)\b/u;
const audience=/^(?:[\p{L}'-]+ ){0,4}(?:group|team|club|class|company|everyone|staff|audience|crew|cast|volunteers|friends|family|guests|readers|members|participants|neighbors|neighbours|parents|clients|customers|colleagues|coworkers|co-workers|chat|channel|room|board|wall)\b/u;
// An announcement or press release is meant to circulate. Require a
// complete request for a new text. A lookup for an existing release,
// a rehearsal or a description of the user's own work is different.
const publication=/^an? (?:(?:new|short|brief|quick|formal|official|public|one[- ]sentence) ){0,2}(?:announcement|press release)(?:,? please)?$/;
function requestedDraft(words:string,previous:string,source:string) {
  if (source.includes("announcement") || source.includes("press release")) {
    const order=source.replace(request,"");
    const head=compose.exec(order) ?? need.exec(order);
    if (head && publication.test(order.slice(head[0].length))) return true;
  }
  const draft=draftRequest(words,source);
  if (draft) {
    const route=/^ (for|to|on|in|into) (.+)$/.exec(draft.rest);
    if (route) {
      const dest=route[2];
      if (self.test(dest) || /^(?:(?:my|our) (?:own|private|future self)|later|practice|my eyes only|personal use)\b/.test(dest))
        return /\b(?:and|plus|as well as) (?:to |for )?/.test(dest) && recipients(dest);
      // When the speaker is the writer, look for a whole audience
      // or venue. A club instructor is one person, unlike a club.
      const place=route[1]+" "+dest;
      if (draft.bySpeaker) return venue.exec(place)?.[0]===place ||
        (route[1]==="to" || route[1]==="for") && audience.exec(dest)?.[0]===dest;
      // “I need an update on the team” describes a subject. Likewise,
      // “I need an email to sign in” has a purpose, not a recipient.
      if (venue.test(place)) return true;
      if (!draft.direct && route[1]!=="for" && route[1]!=="to") return;
      if (audience.test(dest) || addressee.test(dest)) return true;
      if (route[1]==="to" && !/^(?:myself|my future self|us)\b/.test(dest) &&
          (draft.direct || /^(?:(?:my|our|the) |[\p{L}'-]+$)/u.test(dest))) return recipients(dest);
    }
  }
  const transfer=/^(?:it|this|that)(?:'ll| will) (?:go|be sent|be posted) (?:straight |directly )?(?:in|to|on|into) (.+)$/.exec(source);
  if (transfer && draftRequest(previous.replace(request,"")) && !self.test(transfer[1]))
    return audience.test(transfer[1]) || venue.test("in "+transfer[1]);
  // A public draft can also be introduced by its author before they
  // ask for a detail. A past publication is not a new audience.
  return /^(?:i'm|i am|we're|we are) (?:writing|drafting|publishing|posting|putting|preparing) (?:an?|the|our|my|this) (?:[\p{L}'-]+ ){0,3}(?:note|text|piece|intro(?:duction)?|post|announcement|bio|article|message|blurb)\b.{0,88} (?:for|into|on|in) (?:a |the |my |our )?public (?:program(?:me)?|website|publication|post|chat|newsletter|forum|blog|feed|channel|board)\b/u.test(source);
}

// A negative or self-addressed transfer can otherwise look like a live
// relay. Remove only its verb and object from that check. Keep unrelated
// warnings in the same sentence, and never close an earlier warning.
function distribution(raw:string,previous:string,example:boolean) {
  const s=raw.replace(scheduled,"").replace(/\?$/,"");
  const negative=denied.exec(s) ?? indirect.exec(s);
  const actor=negative ?? permission.exec(s) ?? plan.exec(s);
  const action=actor ? s.slice(actor[0].length) : s.replace(request,"");
  const transfer=active(action,previous,!actor);
  const except=negative && !example && /\b(?:except|apart from) (.+)$/.exec(action);
  if (transfer && except && recipients(except[1])) return true;
  if (transfer && (negative || example || transfer.outside===false))
    return raw.replace(transfer.matched," … ");
  if (!example && !negative && (transfer?.outside || passive(s,previous) || requestedVersion(action) || requestedDraft(action,previous,s))) return true;
  if (pronoun.test(s) && document.test(previous)) return raw.replace(pronoun," … ");
  return raw;
}

export function intendedDistribution(sentence:string,previous="",next="") {
  let example=hypothetical.test(sentence) || reported.test(sentence) || attribution.test(next);
  const clauses=sentence.split(/((?:,? (?:but|then|and|so) |, |—)(?=(?:(?:then|now) )?(?:i[' ]|we[' ]|can |may |please |could |will |would |won't |send |share |show |forward |tell )))/);
  for (let i=0;i<clauses.length;i+=2) {
    if (i && /\bbut\b/.test(clauses[i-1])) example=false;
    const result=distribution(clauses[i],previous,example);
    if (result===true) return true;
    previous=clauses[i];
    clauses[i]=result;
  }
  return clauses.join("");
}
