import { directSentences, directStatements, withoutAgentAddress } from "./companion-cues.ts";
import { plainGreeting } from "./companion-continuity.ts";
import { framedTransfer } from "./companion-transfer-frame.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { queryTerms } from "./memory-index.ts";
import type { Citation } from "./companion-evidence.ts";

type Recent = {role: string; content: string};
export type SourceCheck = {
  target: "user_statement" | "agent_opinion" | "assistant_statement";
  hint: string;
  followup: boolean;
};
export type Verification = {
  target: SourceCheck["target"];
  status: "related_source" | "unverified";
  sources: Citation[];
};

// Only an explicit request to check attribution gets this treatment. The
// words under review are search terms. An assistant repeating an unsupported
// claim cannot become the authority for what a user supposedly said.
const opinion = /\b(?:basis|source|evidence|reason|conversation|explanation|memory|record|support)\b.{0,56}\b(?:(?:that|this|your) (?:opinion|view|stance|position|judgment|judgement)|what you (?:think|believe))\b/;
// A short quoted label can identify the subject of a direct question. Keep
// quotations of the question itself and quoted answers behind the speech mask.
const quotedTopic = /\b((?:opinion|view|stance|position|judg(?:e)?ment|think|believe)(?: of yours)? (?:on|about|of|regarding|towards?)) (["'])([\p{L}\p{M}\p{N} &_+\-]{2,80})\2(?=\s*(?:[.!?;]|$))/giu;
const reference = /^(?:it|that|this|them|these|those|(?:that|this) (?:topic|issue|subject))$/;
const direct = /^(?:where did you (?:get (?:the|that) (?:idea|impression)|hear|read|learn)|what makes you (?:think|say)|when did i (?:ever )?(?:say|tell you|mention)|did i (?:ever |really |actually )?(?:say|tell you|mention)) (?:that )?(.+)$/;
const followup = [
  /^(?:what|which) (?:reasons?|arguments?|explanation|justification) did i (?:ever |actually )?(?:give|offer|share|mention)\b/,
  /\b(?:basis|source|evidence|proof|support|reason|citation|reference|record) (?:of|behind|for) (?:that|this|it|what you (?:said|wrote))\b/,
  /\b(?:where did (?:you (?:get|learn|read|hear|see|find) (?:that|this|it)|(?:this|that|it) come from)|what (?:are you|were you|you're|did you) bas(?:e|ing) (?:that|this|it) on)\b/,
  /\b(?:did i (?:ever |really |actually )?(?:say|tell you|mention) (?:so|that|this)|(?:that|this) (?:something|anything) i (?:told you|said)|what did i (?:actually |ever )?(?:say|tell you|share) (?:that|to)\b|i don't (?:remember|recall) (?:ever )?(?:saying|telling you) (?:this|that))\b/,
  /^(?:can you |please |could you )?(?:show|give|tell) me (?:the |your )?(?:source|evidence|record|citation)(?:s)?(?: for (?:this|that))?$/,
];
const filler = /^(?:(?:that|this|it|so|that to you|anything like that|any of that|such a thing)(?: (?:to you|before))?|what i (?:said|told you))$/;

// A user account can describe the effect of a reply. It cannot establish
// what the assistant said. There is no transcript lookup in companion recall.
const askedReply = [
  /^(?:what|when) (?:exactly |precisely |else )?did you (?:actually |really |ever |just |first |originally |previously )?(?:say|state|tell (?:me|us)|reply|respond|write(?: back| to me| about|$)|answer)\b/,
  /^did you (?:actually |really |ever |just |once )?(?:say|state|tell (?:me|us)|write back|reply)\b/,
  /^what was (?:it (?:that )?you (?:said|wrote|told (?:me|us))|the (?:reply|response|answer) you gave)\b/,
  /^how (?:exactly )?did you (?:reply|respond (?:when|to me)|answer|(?:phrase|word) (?:it|that|this)|put it(?: when| then| again|$))\b/,
  /^(?:what (?:exactly |precisely )?(?:were|was) your (?:own |original |actual |exact |earlier |previous )?(?:words|wording|response|reply|answer)|(?:what|which) (?:exact )?words did you use)\b/,
  /^(?:(?:can|could|would|will|do) you )?(?:please )?(?:repeat|quote|recall|remember|show me|give me|tell me|remind me(?: of)?|i need to know) (?:exactly |precisely )?(?:what you (?:said|told (?:me|us)|wrote|replied|answered)|the (?:exact )?words you used|your (?:exact |own |original |earlier |previous )?(?:words|wording|reply|response|answer))\b/,
];
const preface=/^(?:(?:before (?:we|i) (?:go (?:any )?further|continue|move on|decide)|i (?:can't|cannot|don't) remember|(?:just )?for the record|please|hey|so|okay|wait|sorry|well|actually|honestly)[ ,—–]+){1,3}/;
const mixed=/\b(?:and|or|but) (?:what|when|who|where|how|why|can|could|did|do|would|which|tell me|remind me)\b/;
const script=/\b(?:in|for|from) (?:a|my|that|this|the) (?:script|play|story|novel|screenplay|scene)\b/;
const edit=/[?.!]\s*(?:(?:please|can you|could you|would you) )?(?:rewrite|translate|edit|rephrase|proofread|paraphrase)\b/i;
const reported=/^(?:(?:my|our|the) )?[\p{L}'-]+ (?:just |once )?(?:asked|said|wrote|replied|told me)$/u;

// Match the complete request, before removing quotation marks, editing
// instructions or another question. An opinion can illustrate a topic,
// but cannot identify a recipient, confirm a premise or supply a quotation.
function replyTopic(query:string, agent:string) {
  const line=query.normalize("NFKC").toLowerCase().trim().replace(/[‘’]/g,"'").replace(/\?$/,"").replace(/ +/g," ");
  const topic=/^what did you (?:say|write) about ([\p{L}\p{M}\p{N} '-]{2,80})$/u
    .exec(withoutAgentAddress(line,agent))?.[1];
  if (!topic || reference.test(topic) || !/^[\p{L}\p{N}].*[\p{L}\p{N}]$/u.test(topic) ||
      /\b(?:and|or|but|what|who|when|how|why|i|we|you|my|your|me|us|our|said|told|wrote|quote|exactly|precisely|verbatim|word for word)\b/.test(topic)) return "";
  return topic;
}

// A role assignment or editing request can be split from the line to
// perform. Limit preceding context to simple social turns and independent
// observations. It cannot fill in a topic or supply evidence for the reply.
export function ordinaryBeforeReply(text:string,agent:string) {
  if (plainGreeting(text,agent)) return true;
  const prior=text.normalize("NFKC").toLowerCase().trim().replace(/[‘’]/g,"'").replace(/[.!?]$/,"");
  const [spoken,extra]=directSentences(text,false,false,true,agent);
  if (!spoken || extra || spoken.detached || prior!==spoken.line || prior.length>240) return false;
  if (/^(?:hi there|thanks|thank you|you're welcome|okay|sure|of course|how (?:are|have) you(?: been)?|what are we discussing|what (?:else )?(?:can|shall|should) we (?:discuss|cover|talk about))$/.test(prior)) return true;
  // An apparently factual introduction ("the job is ...", "we have ...")
  // can assign a task or a voice. Require a personal reaction or invitation.
  const personal=/^(?:i (?:liked?|prefer|favou?r|oppose|support|enjoy|think|feel|felt|remember|was (?:just )?thinking about)|i'm (?:feeling|(?:thinking|unsure|undecided) about)|what do you think (?:of|about)|do you think) /;
  return personal.test(prior) && /^[\p{L}\p{M}\p{N} '-]+$/u.test(prior) &&
    !/\b(?:you|your|next|following|below|said|asks?|asked|questions?|answers?|repl(?:y|ies)|text|words?|line|voice|acting|play|scene|script|role|example|prompt|message|exercise|translat\w*|edit\w*|exact|verbatim|quote|instead|only|please)\b/.test(prior.replace(/^(?:what )?do you think /,""));
}

// null suppresses personal matching for an aside to someone else or
// supplied text for editing. Only a direct request gets a source check.
export function assistantStatement(query:string,agent:string):SourceCheck|null|undefined {
  if (query.length>600 || !/\b(?:you|your|yourself)\b/i.test(query) ||
      !/\b(?:say|said|tell|told|write|wrote|reply|replied|respond|response|answer|answered|quote|words|wording|phrase|put)\b/i.test(query)) return;
  if (automaticStatusNotification({role:"user",content:query})) return null;
  // In a direct question, “did you say I…” and “your exact words”
  // describe the requested speech. Keep all delimiters and speaker masks.
  const text=query.replace(/\b(did you (?:ever |really |actually )?)say\b/gi,"$1state")
    .replace(/\bwhen i asked about (?=[^,?.!\n]{1,80}, (?:what|how|when) )/gi,"when i mentioned ")
    .replace(/\bhave you (?:ever )?(said|told me)\b/gi,(_,verb)=>verb.toLowerCase()==="said"?"did you state":"did you tell me")
    .replace(/\byour exact words\b/gi,"your exact wording")
    .replace(/\bthe exact words you used\b/gi,"your exact wording")
    .replace(/\bquote yourself\b/gi,"recall your own words")
    .replace(/[,—–] *(exactly|precisely|verbatim|word for word|please)(?=[?!.]|$)/gi," $1")
    .replace(/\b(?:quote|repeat) (?=(?:exactly )?(?:what you|your (?:exact )?(?:words|wording|reply))\b)/gi,"recall ");
  const lines=[...directSentences(text,false,false,true,agent)];
  const last=lines.at(-1);
  if (!last) return;
  const self=agent.toLowerCase();
  let ask=last.line.replace(preface,"");
  if (ask.startsWith(self) && /^ *[,—–]/.test(ask.slice(self.length))) ask=ask.slice(self.length).replace(/^ *[,—–] */,"");
  ask=ask.replace(/^when (?:we|i) (?:first |last )?(?:talked|discussed|mentioned|spoke) [^,]{1,80}, /,"");
  if (last.detached) ask=ask.replace(/^(?:[\p{L}\p{N}_'-]+ ){0,2}[\p{L}\p{N}_'-]+[,—–] */u,"");
  if (/^what (?:exactly )?did you (?:and|or) (?:[\p{L}'-]+ ){1,3}(?:say|state|tell|reply|write)\b/u.test(ask)) return null;
  if (!askedReply.some(rule=>rule.test(ask))) return;
  if (last.detached || mixed.test(ask) || script.test(ask) || edit.test(query) ||
      /\b(?:state|say|tell me) (?:that )?i (?:said|told|wrote)\b/.test(ask) ||
      lines.slice(0,-1).some(s=>s.question || reported.test(s.line) ||
        /^[\p{L}'-]+$/u.test(s.line) && s.line!==self && !preface.test(s.line+" "))) return null;
  return {target:"assistant_statement",hint:lines.length===1 ? replyTopic(query,agent) : "",followup:false};
}

export function sourceCheck(query:string, recent?:Recent):SourceCheck | undefined {
  // In this narrow interrogative "say" asks about attribution. A quotation
  // or an embedded script still goes through the ordinary source mask.
  const question = query.replace(/^(\s*(?:when )?did i (?:ever |actually |really )?)say\b/i,"$1mention")
    .replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(quotedTopic,"$1 $3");
  const lines = [...directStatements(question)];
  const prior = () => {
    // Do not clip a missing introduction off a quotation or transcript.
    if (recent?.role!=="assistant" || recent.content.length>600) return "";
    return [...directStatements(recent.content,true)].join(" ");
  };
  for (const line of lines) {
    const match = opinion.exec(line);
    if (match) {
      const tail = line.slice(match.index + match[0].length).replace(/^ of yours\b/,"").replace(/,? (?:please|again)$/,"").trim();
      const topic = /^(?:on|about|of|regarding|towards?) (.+)$/.exec(tail)?.[1] ?? "";
      if (!tail || reference.test(topic)) return {target:"agent_opinion",hint:prior(),followup:true};
      // An unanswered named question must stay unanswered. The last reply
      // might concern an entirely different subject, even in this session.
      return {target:"agent_opinion",hint:topic.length<=80 && !topic.includes("…") ? topic : "",followup:false};
    }
    // "Did I tell you who I gave the key to?" leaves the person
    // open. A supplied name, another clause or a quoted line still
    // requires the usual source check for the proposed statement.
    if (/^did i (?:ever )?tell you who (?:i|we) /.test(line) &&
        query.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ")===line+"?" &&
        framedTransfer(line)) continue;
    const explicit = direct.exec(line)?.[1];
    if (explicit && (/\b(?:i|me|my)\b/.test(line)) && !filler.test(explicit) && !/^(?:that|this|it) (?:from|in|at|about)\b/.test(explicit))
      return {target:"user_statement",hint:explicit,followup:false};
  }
  if (lines.some(line=>followup.some(test=>test.test(line))))
    return {target:"user_statement",hint:prior(),followup:true};
}

const literal = (value:string) => " "+(value.normalize("NFKC").toLowerCase()
  .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(" ")+" ";

// A verified author can tell us about somebody who shares the account
// key. Look only at the scoped support, never at a raw source. When a
// name occurs in a literal value, keep it separate from the subject.
function possibleNamesake(excerpt:string|null,value:string) {
  if (!excerpt || !literal(excerpt).includes(" alex ")) return false;
  const clauses=[...directStatements(excerpt,true,true)].flatMap(line=>
    line.split(/(?:, (?=i\b)|,? (?:but|and|while|yet) (?=(?:i|my|our|alex)\b))/)).map(literal)
    .filter(line=>line.includes(value));
  // An ordinary episode may repeat a whole sentence as its value.
  // Removing that value must not erase the named subject of the sentence.
  return !clauses.length || clauses.some(line=>
    line===value && /^ (?:(?:my|our) [\p{L}-]+(?: named| called)? alex|alex (?:my|our) [\p{L}-]+) /u.test(line) ||
    line.replace(value," ").includes(" alex ") ||
    !/ (?:i|we|my|our|mine|me) /.test(line));
}

// Return null to withhold an ambiguous attribution. Undefined retains the
// original label, including an explicit question about somebody named Alex.
export function ownerPresentation(query:string, personal:boolean) {
  const named=literal(query).includes(" alex ");
  const role=/\b(?:my|our) ([\p{L}-]+)(?: named| called)? alex\b/iu.exec(query)?.[1] ??
    /\balex,\s*(?:my|our) ([\p{L}-]+)(?=$|[,?.!])/iu.exec(query)?.[1];
  return (m:any):"User"|"User profile"|null|undefined => {
    if (!/^alex$/i.test(m.subject) || m.derived ||
        !m.supports?.length || !m.supports.every((s:any)=>s.role==="user" && s.author_id==="alex")) return;
    const local=m.scope.startsWith("agent:");
    // Ordinary private episodes can use the same canonical account key
    // as assertions. Keep it on the stored claim and its typed evidence.
    if (m.kind!=="assertion" && !(local && m.kind==="episode")) return;
    if (!local && m.scope!=="user:alex") return;
    const value=literal(m.object);
    const mentioned=local && m.supports.some((s:any)=>possibleNamesake(s.excerpt,value));
    if (role && (!mentioned || !m.supports.every((s:any)=>{
      const words=literal(s.excerpt ?? "").replace(/ (?:called|named) alex /g," alex ");
      return words.includes(literal(role+" alex")) || words.includes(literal("alex my "+role)) ||
        words.includes(literal("alex our "+role));
    }))) return null;
    if (personal && !named && mentioned) return null;
    // The query alone cannot prove that a private episode is about
    // someone named Alex. A place such as Alex City stays in the value.
    if (m.kind==="episode" && named && !mentioned) {
      if (!m.supports.every((s:any)=>s.excerpt && literal(s.excerpt).includes(" alex "))) return null;
      if (value.includes(" alex ") && value!==" alex ") return "User";
    }
    if (!named && !mentioned) return local ? "User" : "User profile";
  };
}

// This can only narrow an already authorized set. Never present an agent
// recap, a near neighbor or a derived summary as the person's own statement.
export function checkStatement(check:SourceCheck,m:any) {
  if (check.target!=="user_statement" || !check.hint || m.derived || m.conflict || m.historical) return false;
  if (!m.supports?.length || !m.supports.every((s:any)=>s.role==="user")) return false;
  const evidence=literal(m.object);
  const hint=literal(check.hint);
  if (evidence==="  " || !hint.includes(evidence)) return false;
  const keys=queryTerms(m.object);
  if (!keys.length) return false;
  // A common one-word object on its own is too ambiguous.
  const subject=literal(m.subject);
  const self=subject===" alex " && m.supports.every((s:any)=>s.author_id==="alex") &&
    (/\b(?:i|you|my|your) (?:usually |often |really |still |once )?(?:am|are|like|love|prefer|enjoy|avoid|hate|dislike|need|live|work|care|value|own|have|want|want to|feel|favorite|favourite)\b/.test(hint) ||
      /\b(?:matter|matters|important) to (?:you|me)\b/.test(hint));
  return self || subject!=="  " && hint.includes(subject);
}

export function statementEvidence(selected:any[]): Citation[] {
  return selected.slice(0,3).flatMap(m=>m.supports.slice(0,1).map((s:any)=>({
    memory_id:m.id,client_id:s.client_id,event_id:s.event_id,revision:s.revision,
    role:s.role,occurred_at:s.occurred_at,
  })));
}

export function verifySource(target:SourceCheck["target"], sources:Citation[]): Verification {
  return {target,status:sources.length?"related_source":"unverified",sources};
}
