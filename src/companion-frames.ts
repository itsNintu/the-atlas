// Work on normalized, unquoted sentences. A label has to identify the
// words themselves. A writing project, a plan or a work of fiction can
// still be the subject of a genuine account.
type Reading = "evidence" | "moment" | "risk";
type Scope = "following" | "next" | "previous" | "earlier" | "self";

const invented=/^(?:made[- ]up|invented|imaginary|imagined|fictional|fictitious|hypothetical|fake|fabricated|simulated|pretend)(?: (?:personal |childhood |shared )?(?:memory|event|experience|recollection|account|example|anecdote|scenario|statement|story|tale|incident|exchange|conversation|line|dialogue|scene|case|reply|answer|message|passage|situation|role|detail))?$/;
const denial=/^(?:fiction|pure fiction|a fabrication|a lie|not (?:real|true)|untrue|false|incorrect|acting)$/;
const admission=/^(?:i(?:'ve| have)? (?:just |only |completely |entirely )?(?:made (.+?) up|(?:made up|invented|fabricated|imagined) (.+))|i(?:'m| am| was) (?:just |only )?(?:making (.+?) up|(?:inventing|fabricating) (.+)))$/;
const reference=/^(?:(?:(?:this|that) (?:(?:previous|next|last|following) )?|the (?:previous|next|last|following) )(?:sentence|line|statement|memory|event|account|story|passage|experience|part|one|whole thing)|this|that|it|the following|all (?:of )?this)$/;
const oneLine=/^(?:(?:somebody|someone) else's line|(?:a |the )?translated (?:line|sentence)|(?:a |the )?line (?:from|for) (?:the |my |a )?(?:script|book|story|play))$/;

function label(s:string) {
  return invented.test(s.replace(/^(?:an?|another|the|my|our) /,"").replace(/^(?:completely|entirely|purely) /,""));
}

function target(key:string,before:boolean,after:boolean):Scope|undefined {
  if (/^(?:here|everything (?:below|that follows)|what follows)$/.test(key)) return "following";
  if (/^(?:all (?:of )?(?:that|it)|everything i just (?:said|wrote|told you)|(?:this|the) whole thing|(?:it|that) all)$/.test(key)) return "earlier";
  if (!reference.test(key)) return;
  if (/\b(?:next|following) (?:line|sentence|statement)$/.test(key)) return "next";
  if (/^(?:that|it)\b|\b(?:previous|last)\b/.test(key)) return "previous";
  if (/\b(?:next|following|follows)\b/.test(key)) return "following";
  return before && (key==="this" || !after) ? "previous" : "following";
}

// A retraction must refer to the words or the event itself. Regret
// ("that was a mistake") or being wrong about something else can
// still be part of a genuine memory.
const recants=/^(?:i (?:lied|was lying|was pretending)(?: about (?:that|it|what i just said))?|i was (?:wrong|mistaken) about (?:that|it)|i (?:retract|withdraw|misremembered) (?:that|it|what i just said))$/;
const mistaken=/^(?:(?:maybe |perhaps )?i (?:(?:may|might|must|could) have )?(?:just )?(?:imagined|dreamed|dreamt|invented) (?:that|it)|i (?:might|must|may|could) be (?:imagining|dreaming) (?:that|it))$/;
const unreal=/^(?:(?:this|that|it) (?:might|may|must|could) have been (?:just |only )?(?:a dream|my imagination|a mistake|made up)|(?:that|this|it) (?:is|was)(?:n't| not) what (?:really |actually )?happened)$/;
const performed=/^(this|that|it)(?:'s| is| was) (?:just |only )?my (?:line|part|role) (?:from|in|for) (?:a|the|our|my) (?:play|script|film|movie|show|rehearsal)$/;

// A full narrative can honestly say it was a dream or that a detail
// is in doubt. The first sentence alone cannot prove a real event.
export function qualifiesPrevious(line:string) {
  return /^(?:(?:(?:actually|but|sorry)[ ,]+)?(?:that|this|it) (?:was|is) (?:all |just |only )?(?:a dream|my imagination)|(?:wait|actually)[ ,]+i was (?:wrong|mistaken)|(?:please )?take that back)$/.test(line);
}

function framing(line:string,before:boolean,after:boolean,reading:Reading):Scope|undefined {
  if (line.length>180) return;
  const s=line.replace(/^(?:actually|wait|sorry|but|(?:it )?turns out)[ ,]+/,"").replace(/[‐‑]/g,"-");
  if (/^(?:(?:somebody|someone) else's words|(?:the )?stage directions(?: are)?)$/.test(s)) return "following";
  if (/^none of (?:that|this) (?:ever |actually )?happened$/.test(s)) return "earlier";
  if (/^(?:(?:this|that|it) (?:never (?:actually )?(?:happened|took place)|did(?:n't| not) (?:really |actually )?(?:happen|take place))|i never did that)$/.test(s)) return "previous";
  if (/^none of (?:that|this|it) (?:is|was) (?:really |actually )?(?:true|real|accurate)$/.test(s)) return "earlier";
  // Needing confirmation before recall does not make a present danger
  // safe to ignore. Doubt about the event is different from explicitly
  // describing it as invented, a performance or a dream.
  if (reading==="risk" && (/^(?:maybe|perhaps)\b|\b(?:might|may|could|must)\b/.test(s) ||
      /^(?:please )?take that back$|^i was (?:wrong|mistaken)(?: about (?:that|it))?$/.test(s))) return;
  if (reading!=="moment" && qualifiesPrevious(line)) return "previous";
  if (recants.test(s) || mistaken.test(s) || unreal.test(s)) return "previous";
  const part=performed.exec(s);
  if (part) return target(part[1],before,after);
  const claim=/^(.+?)('s| is| was| isn't| wasn't) (.+)$/.exec(s);
  if (claim) {
    let description=claim[3].replace(/^(?:just |only |entirely |completely |purely |all )/,"");
    if (claim[2].endsWith("n't")) description="not "+description;
    if (denial.test(description) || label(description)) return target(claim[1],before,after);
  }
  const made=admission.exec(s.replace(/ (?:for (?:an?|the|my) (?:exercise|game|play|book|story)|as (?:a joke|an example|fiction))$/,""));
  if (made) return target(made[1] ?? made[2] ?? made[3] ?? made[4],before,after);
  if (oneLine.test(s)) return "next";
  const heading=s.replace(/^here(?:'s| is) /,"").replace(/ follows$/,"");
  if (label(heading) || heading==="a fabrication") return "following";
}

// Keep original piece numbers so a clipped statement cannot take the
// place of a genuine sentence with the same words.
export function inventedSpeech(text:string,pieces:string[],reading:Reading="evidence") {
  const account=reading==="moment" && /\b(?:that|it(?:'s)?|this|those|these|here|next|previous|following|above|speaking|last|grammar|dictated|quoting|paraphrasing|repeating|passing on|reading out|translating|respond|reply|act|script|play|movie|novel)\b/.test(text);
  if (!account && !/\b(?:fabricat\w*|made|making|invent(?:ed|ing)|imaginar\w*|imagined|fict\w*|hypothetical|fake|simulated|pretend(?:ing)?|untrue|incorrect|false|true|real|lie[ds]?|lying|mistaken|mistake|wrong|dream(?:ed|ing|t)?|imagination|accurate|part|role|retract|withdraw|misremembered|took place|take place|take that back|happen\w*|translated|line|words|directions|acting|did that)\b/.test(text)) return;
  let hidden:Set<number>|undefined, previous=-1;
  for (let i=0;i<pieces.length;i+=2) {
    if (!pieces[i].trim()) continue;
    const line=pieces[i].trim().replace(/\s+/g," ");
    const head=line.split(/ *[:—–] */,1)[0];
    const borrowed=account && borrowedNarrative(head);
    if (borrowed || !pieces[i+1]?.includes("?")) {
      let next=i+2;
      while (next<pieces.length && !pieces[next].trim()) next+=2;
      const inline=head!==line && !!line.slice(head.length).replace(/^ *[:—–] */,"");
      const before=previous>=0 && head===line;
      const after=inline || next<pieces.length;
      let scope=framing(head,before,after,reading);
      if (borrowed && before && /\b(?:the above|whole thing|none of that)\b/.test(line)) scope="earlier";
      else if (!scope && borrowed) {
        if (/\bthe next (?:line|sentence)\b/.test(line)) scope="next";
        else if (before && (!after || /^(?:that|those|it|i was(?:n't)?|we were(?:n't)?)\b|\bthat(?: aloud)?$|\b(?:that|previous|last) (?:line|sentence)\b/.test(line))) scope="previous";
        else scope="following";
      }
      // An outcome can fail to happen while the plan or fear was real.
      if (scope==="previous" && previous>=0 && /\b(?:happen(?:ed)?|(?:take|took) place|did that)$/.test(line) &&
          /\b(?:plan(?:ned)?|intend(?:ed)?|promised|hope[ds]?|wish(?:ed)?|fear(?:ed)?|worried|afraid|scared|thought|would|might|going to)\b/.test(pieces[previous])) scope="self";
      if (!scope && /[,—–]| but /.test(line)) {
        const tail=line.split(/ *[,—–] *| but /).at(-1)!;
        const post=framing(tail,true,false,reading);
        if (post==="previous" || post==="earlier" || account && borrowedNarrative(tail)) scope="self";
      }
      if (scope) {
        hidden??=new Set<number>();
        hidden.add(i);
        if (scope==="previous" && previous>=0) hidden.add(previous);
        if (scope==="earlier") for(let j=0;j<i;j+=2) hidden.add(j);
        if (scope==="next" && !inline) hidden.add(next);
        if (scope==="following") {
          for(let j=i+2;j<pieces.length;j+=2) hidden.add(j);
          break;
        }
      }
    }
    previous=i;
  }
  return hidden;
}

// "I" can belong to a speaker identified just outside the passage.
// Match a complete reference. "The end of the story" can describe
// supplied words, while "the end of the day" is ordinary narration.
const otherVoice=/^(?:one of )?(?:(?:[\p{L}'-]+ ){0,3}[\p{L}'-]+'s|her|his|their) (?:own |exact |direct )?(?:words|voice|lines?|quotes?|story|account|experience|memory)(?: in (?:his|her|their) (?:memoir|book|letter|diary))?$/u;
const quotedText=/^(?:an? |the )?(?:direct |practice |hypothetical |fictional )?(?:example|demonstration|sample|quotations?|quotes?|translation|lines?)$/;
const writtenWork=/(?:^| )(?:novel|memoir|diary|book|play|script|poem|film|movie|screenplay|song|monologue|story|transcript|letter|e-?mail|note)$/;
const relay=/^(?:(?:a|the|my|our) )?[\p{L}'-]+ (?:dictated|(?:asked|told) (?:me|us) to (?:say|repeat|read|type|write)) (?:that|this|the (?:next|previous|following) (?:sentence|line|paragraph))(?: aloud)?$/u;
function attributedText(label:string) {
  if (otherVoice.test(label) || quotedText.test(label)) return true;
  const attribution=/^(?:an? |the )?((?:opening |final )?lines?|opening|start|end|passage|quotation|quote|words) (?:from|of) ((?:[\p{L}'-]+ ){0,5}[\p{L}'-]+)$/u.exec(label);
  return !!attribution && (writtenWork.test(attribution[2]) || /^(?:quote|quotation)$/.test(attribution[1]));
}

function borrowedNarrative(raw:string) {
  if (raw.length>200) return false;
  const s=raw.replace(/^(?:actually|wait|sorry|but)[, ]+/,"");
  const heading=/^(?:here(?:'s| is| are)|(?:that|this|it)(?:'s| is| was)|(?:these|those) (?:are|were)|the (?:next|previous|following) (?:part|line|sentence) (?:is|was)) (?:just |only )?(.+)$/.exec(s)?.[1];
  if (heading && (attributedText(heading) || /^what (?:my |our |the )?\p{L}+ dictated to (?:me|us)$/u.test(heading))) return true;
  if (/^(?:this|that|it)(?:'s not| (?:is|was)(?:n't| not)) (?:me(?: speaking| talking| who did (?:this|that))?|mine|my (?:voice|story|memory|account|experience)|what i (?:said|wrote))$/.test(s) ||
      /^(?:these|those)(?: words)? (?:are|were)(?:n't| not) (?:mine|my (?:words|experiences|memories))$/.test(s) ||
      /^(?:(?:literally )?none of (?:this|that) happened(?: to me)?|i did(?:n't| not) (?:do|experience) (?:this|that)|i (?:can't|cannot) claim (?:this|that) happened to me)$/.test(s)) return true;
  if (/^(?:[\p{L}'-]+ (?:[\p{L}'-]+ )?(?:wrote|said|told me) (?:that )?)?(?:this|that) happened to (?:someone else|him|her|them)$/u.test(s) ||
      /^i (?:(?:won't|will not) be|wasn't|was not) speaking for myself$/.test(s)) return true;
  const telling=/^(?:i(?:'m| am| was)|we(?:'re| are| were)) (?:only |just )?(.+)$/.exec(s)?.[1];
  if (telling && (/^(?:quoting|paraphrasing|repeating what|speaking as (?:my|our)|telling (?:this|that) in) (?:[\p{L}'-]+ ){0,5}[\p{L}'-]+$/u.test(telling) ||
      otherVoice.test(/^(?:passing on|reading out) (.+)$/.exec(telling)?.[1]??"") ||
      /^(?:translating (?:[\p{L}'-]+ ){0,3}\p{L}+'s|reading (?:this|that) from) (.+)$/u.test(telling) && writtenWork.test(telling))) return true;
  if (relay.test(s) || /^i (?:was|am) (?:asked|told|instructed) to (?:say|repeat|read|type|write) (?:this|that)$/.test(s)) return true;
  const request=s.replace(/^(?:(?:please|can you|could you|will you|would you) ){1,2}/,"");
  return /^(?:act out|repeat|proofread|rewrite|edit|translate|paraphrase|forget|remove) (?:this|that|the following|(?:all of )?the above|the (?:previous|next|last) (?:sentence|line|paragraph))(?: (?:into|to) \p{L}+| from memory)?$/u.test(request) ||
    /^(?:respond|reply|act|write this) as (?:(?:a |the |another )?(?:character|person|narrator)|(?:my|our) \p{L}+)$/u.test(request) ||
    /^(?:fix my grammar|is my grammar correct|i (?:invented|fabricated) (?:this|that) whole thing|in the (?:play|script|novel|movie)(?:, of course)?|it belongs to a story i(?:'m| am) writing)$/.test(request);
}
