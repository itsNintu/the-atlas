import { normalizeVoice, multipartEpisode } from "./companion-contract.ts";
import { withoutAgentAddress } from "./companion-cues.ts";
import { suppliedReview } from "./companion-support-review.ts";
import { unquotedSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";
import { automaticStatusNotification } from "./memory-admission.ts";
import { markedAudience } from "./recall-conversation.ts";
import { descriptionQuestion, stagedDescription } from "./companion-growth.ts";
import { threadDialogue } from "./companion-echo.ts";
import { ordinaryBeforeReply } from "./companion-provenance.ts";
import { originalWitness } from "./companion-reasons.ts";
import type { audienceFilter } from "./memory-index.ts";
import type { Store } from "./store.ts";

// A name this assistant used, pronouns and a nickname given by the user
// each need their own speaker. An account key, choice of model or legal
// identity is a different question.
type Label="name"|"pronouns"|"nickname"|"both";
const naming=/^(?:what (?:do i (?:(?:normally|usually|tend to) )?call you|did i (?:decide to )?(?:name|nickname|call) you|have i (?:been calling|named) you)|(?:what|which) (?:name|nickname) did i (?:give you|pick for you|choose for you)|did i (?:name you|give you a (?:name|nickname)|pick a (?:name|nickname) for you)|by what name do i call you|how have i been addressing you|how do i (?:(?:normally|usually) )?address you)$/;
const given=/^(?:what i (?:call(?:ed)?|named) you|my nickname for you|your nickname from me|the (?:name|nickname) i (?:gave you|(?:picked|chose|use) for you))$/;
const self=/^(?:what (?:name )?(?:should|can|could) (?:i|we) call you|what (?:do you want|would you like) me to call you|(?:how|by what name) (?:should|can|could) (?:i|we) address you|what do you (?:go by|call yourself)|what are you called|what should i refer to you as|do you prefer to be called something|what(?: name)? (?:would you like|do you (?:like|prefer)) to (?:be called|go by)|how would you like to be addressed|what(?:'s| is) a (?:good )?name (?:to call you|i (?:could|can) use for you)|is there a name you(?:'d| would) like me to use)$/;
const direct=/^(?:(?:can|could|would|will) you )?(?:please )?(?:tell me|remind me(?: of)?|give me|repeat|share) /;
const ask=/^(?:what(?:'s| is| are| about)|how about|(?:can|could|may) i (?:have|get|know|ask(?: for| you about)?)|(?:do|would) you mind (?:telling me|sharing)) your /;
const choose=/^(?:what|which) (.+?) (?:are you using|do you (?:use(?: for yourself)?|go by|prefer(?: to go by)?)|did you (?:choose|pick)(?: for yourself)?|should (?:i|we) use (?:for you|to address you)|would you (?:prefer|like to go by)|(?:would you prefer (?:i|me to)|(?:do you want|would you like) me to) use(?: for you| to address you)?)$/;
const have=/^(?:do you (?:have|use|prefer|go by)|have you got|are there) (?:a (?:particular )?|any )?(name|pronouns)(?: (?:you (?:like|use|prefer)|(?:that )?i can (?:use|call you)|you'd like me to use))?$/;
const roles=/^(?:(?:what|which) pronouns (?:are (?:yours|right for you)|fit you|feel right for you|should (?:i|we) address you with|do i call you by)|what do you use as your pronouns|what(?:'s| is) the right pronoun for you|what pronouns does this assistant use)$/;
// An open question about a form of address can refer to either field.
// Supply both together when both have independent, direct evidence.
const reference=/^how (?:(?:should|can) (?:i|we) refer to you|do you refer to yourself|(?:would you like|do you (?:like|prefer)) (?:me to refer to you|to be referred to))$/;
const referenceField=/^(?:which|what) (name|pronouns) (?:should (?:i|we) use (?:to refer|when referring) to you|do you use (?:to refer|when referring) to yourself)$/;
function label(line:string):Label|undefined {
  const q=line.replace(/^remind me, /,"").replace(/,? (?:please|again|here|around here)$/,"");
  const mention=q.replace(direct,"").replace(/^(?:what(?:'s| is| was)|(?:do you )?(?:recall|remember)) /,"");
  if (naming.test(q) || mention!==q && given.test(mention)) return "nickname";
  if (reference.test(q)) return "both";
  const field=referenceField.exec(q)?.[1];
  if (field==="name" || field==="pronouns") return field;
  if (self.test(q) || /^what (?:do you refer to yourself|should we refer to you) as$/.test(q)) return "name";
  if (roles.test(q)) return "pronouns";
  const simple=q.replace(/\b(?:chosen |preferred (?:set of )?|display |personal (?=pronouns))(?=name|pronouns)/,"");
  const short=simple.replace(direct,"").replace(/^(?:may|can|could) i ask (?=(?:which|what|the) )/,"");
  if (short!==simple && /^(?:what to call you|what you like to be called)$/.test(short)) return "name";
  const wanted=short!==simple ? /^(?:your (.+)|what your (name|pronouns) (?:is|are)|(?:what|which) (name|pronouns) to use for you|(?:what|which|the) (name|pronouns) you (?:go by|use))$/.exec(short)?.slice(1).find(Boolean)
    : ask.test(simple) ? simple.replace(ask,"")
    : /^what(?:'s| is| are) the (name|pronouns) you (?:go by|use(?: for yourself)?)$/.exec(simple)?.[1]
    ?? choose.exec(simple)?.[1] ?? have.exec(simple)?.[1];
  if (wanted==="name" || wanted==="pronouns") return wanted;
  if (wanted==="name and pronouns" || wanted==="pronouns and name") return "both";
}

// In "What should you call me?" the roles are reversed. A direct question
// about how to address the speaker can use their stated field. It cannot
// establish what the assistant actually said on a previous occasion.
type Address="user_name"|"user_pronouns";
function address(line:string):Address|undefined {
  const q=line.replace(/,? (?:please|again|here)$/,"");
  if (/^(?:what (?:name )?should you call me|how should you address me|(?:what|which) name should you use (?:for me|to address me))$/.test(q)) return "user_name";
  if (/^(?:what|which) pronouns (?:do|should) you use (?:for me|to refer to me)$/.test(q)) return "user_pronouns";
}
const historicalAddress=/\b(?:what (?:do|did|would|will|should) you (?:usually )?call me|how (?:did|should) you address me|(?:name|pronouns) (?:did|do|will|should) you use (?:for me|to refer to me|to address me))\b/;

// Null prevents a qualified, quoted or indirect question from defaulting
// to the user's profile. Leave the story of how a nickname was picked to
// the existing speaker-specific account lookup.
const addressWords=/\b(?:names?|named|pronouns?|nickname|(?:call|calling|address|addressing) (?:you|me)|refer(?:ring)? to (?:you|yourself)|referred to|you go by|call your(?:self| (?:assistant|owner|developer|model))|(?:be|you) (?:called|addressed))\b/i;
export function assistantLabel(text:string,agent:string) {
  if (!addressWords.test(text)) return;
  // In a complete review request, “call you” inside the draft refers
  // to its reader. A separate question about the assistant still counts.
  if (text.length<=600 && /["“”]/.test(text) && !/[\p{C}\p{Zl}\p{Zp}]/u.test(text) &&
      !addressWords.test(unquotedSpeech(text)) && suppliedReview(normalizeVoice(text))) return;
  const full=normalizeVoice(text).replace(/[?!.]$/,"");
  const line=withoutAgentAddress(full.replace(/^(?:hi|hello|hey)(?: there)?[!.] /,""),agent);
  const owner=address(line);
  if (owner) return text.length<=200 && !/[\p{Cc}\p{Cf}]/u.test(text) ? owner : null;
  if (historicalAddress.test(line) || /\bwhat should (?:i|we) call your (?:owner|developer|model)\b/.test(line)) return null;
  const parts=line.split(/\? | and (?=(?:what|which)\b)/);
  const pair=parts.length===2 && parts.map(label).sort().join(",")==="name,pronouns";
  const request=pair ? "both" : label(line);
  if (request) return text.length<=200 && !/[\p{Cc}\p{Cf}]/u.test(text) ? request : null;
  if (/\b(?:how|what|which)\b[^.!?]{0,100}\b(?:refer(?:ring)? to (?:you|yourself)|to be referred to)\b/.test(line)) return null;
  if (/\b(?:i (?:picked|chose) your name|put your name to)\b/.test(line)) return;
  if (/\b(?:your|the assistant's) (?:(?:chosen|preferred|display|real|legal|full|middle|birth|first|second|last|family|private|former|old|personal|owner's) )?(?:name|nickname|pronouns?)\b/.test(line) ||
      /\b(?:call|address|named?|nickname|calling) you\b/.test(line) && /\b(?:how|what|which|can|could|should|would|name|nickname)\b/.test(line) ||
      /\b(?:name|nickname|pronouns?) (?:[a-z'-]+ ){0,3}(?:for you|give you|did you|do you(?! use for me)|should (?:i|we) use)\b/.test(line) ||
      /\b(?:you had pronouns|name of your (?:owner|developer|model)|do you call your assistant)\b/.test(line) ||
      /^(?:is this the right name|(?:please )?tell me (?:preferred )?(?:name|pronouns))$/.test(line) ||
      /^(?:what|which) pronouns should i use for (?:my|our) [\p{L}-]+$/u.test(line)) return null;
  const fragment=full.split(/[.?!:;“"\n]|, /).map(s=>s.trim());
  if (fragment.some(s=>label(s.replace(/^['‘’]|['‘’]$/g,"").replace(/ (?:in|as|for) (?:the|this|my|a) .+$/,"")))) return null;
}

// A request for a self-introduction can include a previously given name.
// Personality, values, change and general questions about AI stay separate.
export function requestsIntroduction(text:string,agent:string) {
  const line=withoutAgentAddress(normalizeVoice(text).replace(/[?!.]+$/,""),agent);
  return !/[\p{Cc}\p{Cf}]/u.test(text) &&
    /^(?:who (?:exactly )?are you|(?:(?:please|can you|could you) )?introduce yourself)$/.test(line);
}

// An unsolicited line can be a scripted answer. Admit a greeting, a
// clear invitation or a short independent observation. A prior message
// may block a read but can never supply any part of the answer.
const invitation=/^(?:oh, hello|can we talk(?: about my day)?|here is my question|could you share something about yourself|your (?:last |earlier )?(?:answer|reply|advice) helped|you(?:'re| are) my (?:favorite )?assistant)$/;
const observation=/^(?:i(?:'m|'ve|'d)?|we(?:'re|'ve)?|my|our|the|that(?:'s)?|this|it(?:'s)?|you can call me|[\p{L}'-]+ (?:uses|has|likes|is)) [\p{L}\p{M}\p{N} '/-]+$/u;
const performanceCue=/\b(?:role|actor|part of|script|screenplay|skit|line|next|following|rehears\w*|role[- ]?play|pretend|translat\w*|recite|paraphrase|rewrite|read (?:aloud|these|this|it back)|character (?:called|named)|dialogue|imagine|hypothetically|(?:an?|this|that|next|language|our|improvisation) exercise|example|prompt|practi[cs]e (?:a |the |this )?(?:conversation|giving|responding)|(?<!how to )say|saying|tell me that|respond|answer as|repeat after|echo|quote (?:me|this|that|the)|verbatim|name yourself|call yourself|(?:present|introduce) yourself as|you(?:'ll| will) be|play (?:a|the)|voice of|re-?enact|simulat\w*|recording (?:a|the|our|my) (?:skit|play|scene))\b/;
export function labelFrame(text:string,agent:string) {
  if (!text || text.length>240 || /[\p{Cc}\p{Cf}]/u.test(text) || stagedDescription(text)) return true;
  if (ordinaryBeforeReply(text,agent) || descriptionQuestion(text,agent)) return false;
  const line=withoutAgentAddress(normalizeVoice(text).replace(/[?!.]$/,""),agent);
  return !label(line) && !invitation.test(line) && (!observation.test(line) || performanceCue.test(line));
}

const names=["name","display_name","preferred_name","chosen_name","goes_by","called","named","has_name"];
const pronouns=["pronouns","preferred_pronouns","uses_pronouns"];
const handles=["calls","calls_assistant","calls_agent","named_assistant","named_agent","nickname_for_assistant"];
const normalized=(p:string)=>normalizeVoice(p).replaceAll(" ","_");
const name=/^(?:\p{L}[\p{L}\p{M}]*(?:['’-][\p{L}\p{M}]+){0,2}|(?:\p{Lu}[\p{L}\p{M}'’-]+ )\p{Lu}[\p{L}\p{M}'’-]+)$/u;
const pronoun=/^\p{L}{1,14}\/\p{L}{1,14}(?:\/\p{L}{1,14})?$/u;
const filler=/\b(?:and|but|or|unless|except|for|when|if|please|ignore|not|no|never|unknown|none|hidden|unset|redacted|only|they|me|my|your|you|here|today|instead|private|secret|later)\b/i;
const nameStatement=/^(?:my (?:preferred |chosen |display )?name(?: is|'s)|i (?:go by|call myself|use the name|chose the name)|i(?: am|'m) called|you can call me) /;
const calling=/^(?:i (?:usually )?call you|i (?:named|nicknamed) you|my nickname for you is) /;
const pronounStatement=/^my (?:preferred )?pronouns are (.+)$|^i use (.+) pronouns$/;
function proper(field:Label,object:string,excerpt:string) {
  const text=normalizeVoice(excerpt).replace(/[.!]$/,"");
  const value=field==="nickname" ? object.replace(/^(?:the )?(?:assistant|agent) /i,"") : object;
  if (!value || value.length>48 || !excerpt.includes(value) || /[\p{Cc}\p{Cf}]/u.test(excerpt+object)) return;
  if (field==="pronouns") {
    if (pronoun.test(value) && pronounStatement.exec(text)?.slice(1).find(Boolean)===normalizeVoice(value)) return value;
  } else {
    const lead=field==="nickname" ? calling : nameStatement;
    if (name.test(value) && !filler.test(value) && lead.test(text) && text.replace(lead,"")===normalizeVoice(value)) return value;
  }
}

// Earlier dialogue can veto a staged response. Never use a previous
// message for the label itself, and never remove a turn to resolve a
// missing introduction. This is confined to the same authorized thread.
function clearSource(store:Store,workspace:string,agent:string,m:any,field:Label,validAt:string,user=false) {
  const [s,extra]=m.supports;
  const role=user || field==="nickname" ? "user" : "assistant";
  if (m.derived || m.conflict || m.corrections?.length || m.historical || m.historical_start_unknown ||
      m.confidence<.5 || m.kind!=="assertion" || extra || !s?.excerpt || s.excerpt.length>120 ||
      s.role!==role || s.agent_id!==agent || s.author_id!==(role==="user"?"alex":"agent:"+agent) ||
      s.revision!==1 || s.evidence_root_ids.length!==1 || s.occurred_at!==m.valid_from || s.occurred_at>=validAt ||
      !proper(field,m.object,s.excerpt) ||
      !store.one("SELECT 1 FROM memory_entity_targets WHERE memory_id=? AND entity_id IS NULL",m.id)) return;
  const origin=originalWitness(store,workspace,agent,m,role);
  if (!origin || markedAudience(origin)==="thread" ||
      !store.one("SELECT 1 FROM memory_jobs WHERE id=? AND event_pk=? AND status='succeeded'",s.job_id,origin.event_pk)) return;
  // A canonical spelling introduced by an alias cannot establish which
  // participant the original claim concerned.
  const [spelling,alias]=store.all("SELECT alias,entity_id FROM memory_alias_sources WHERE event_pk=? AND workspace_id=? AND scope=? LIMIT 2",
    origin.event_pk,workspace,m.scope);
  if (!spelling || alias || spelling.entity_id!==m.subject_id || spelling.alias!==normalizeVoice(m.subject)) return;
  const earlier=store.all(
    `SELECT role,author_id,metadata_json,revision,
       CASE WHEN accepted_at<=? AND occurred_at<? AND companion_curation=1
         AND status IN ('processed','captured') AND causal_json='[]' THEN substr(content,1,601) END AS content
     ${threadDialogue} AND rowid<? ORDER BY rowid DESC LIMIT 2`,
    s.accepted_at,s.occurred_at,workspace,agent,origin.thread_id,origin.reset_epoch,origin.arrival);
  if (earlier.some(p=>!p.content || p.content.length>600 || p.revision!==1 ||
      multipartEpisode(p) || markedAudience(p)==="thread" || automaticStatusNotification(p) ||
      p.author_id!==(p.role==="user"?"alex":"agent:"+agent) || labelFrame(p.content,agent))) return;
  return true;
}

export function assistantFields(store:Store,workspace:string,agent:string,request:Label|Address,at:{recordedAt:string;validAt:string;shared:boolean},
    audience:ReturnType<typeof audienceFilter>,effective:(row:any)=>any) {
  const result=[];
  const user=request==="user_name" || request==="user_pronouns";
  // Only a full private statement from this agent's conversation can
  // supply an address. A granted profile field in the same time window
  // can veto ambiguity, without opening another agent's source text.
  const scopes=user && at.shared ? ["agent:"+agent,"user:alex"] : ["agent:"+agent];
  const wanted:Label=request==="user_name" ? "name" : request==="user_pronouns" ? "pronouns" : request;
  for (const field of wanted==="both" ? ["name","pronouns"] as const : [wanted]) {
    const subjects=user || field==="nickname" ? ["alex"] : ["assistant","ai assistant","agent",agent,"agent:"+agent];
    const fields=field==="nickname" ? handles : field==="name" ? names : pronouns;
    // The generic "calls" relation can include the user's pets or belongings.
    // Examine only bounded literal labels before fetching complete records,
    // embeddings and support. Neither window can truncate a set of rivals.
    const cap=field==="nickname" ? 1024 : 16;
    const rows=store.all("SELECT m.id,m.scope,m.predicate,CASE WHEN lower(m.predicate)='calls' THEN substr(m.object,1,80) END AS object "+
      "FROM memories m INDEXED BY memory_owner_basics "+
      "WHERE m.workspace_id=? AND m.scope IN (SELECT value FROM json_each(?)) AND m.kind!='episode' AND lower(m.subject) IN (SELECT value FROM json_each(?)) "+
      "AND lower(replace(m.predicate,' ','_')) IN (SELECT value FROM json_each(?)) "+
      "AND m.recorded_from<=? AND m.valid_from<=? AND (m.valid_to IS NULL OR m.valid_to>?)"+audience.sql+" LIMIT ?",
      workspace,JSON.stringify(scopes),JSON.stringify(subjects),JSON.stringify(fields),at.recordedAt,at.validAt,at.validAt,...audience.params,cap+1);
    if (rows.length>cap || rows.some(row=>row.scope!=="agent:"+agent)) return [];
    const possible=rows.filter(m=>normalized(m.predicate)!=="calls" ||
      /^(?:the )?(?:assistant|agent) /i.test(m.object) || name.test(m.object));
    if (possible.length>16) return [];
    const live=possible.flatMap(row=>{
      const m=store.one("SELECT * FROM memories WHERE workspace_id=? AND scope=? AND id=?",workspace,"agent:"+agent,row.id);
      return m ? [effective(m)] : [];
    }).filter(m=>m && !m.historical &&
      (field!=="nickname" || normalized(m.predicate)!=="calls" || m.supports.some((s:any)=>s.excerpt && calling.test(normalizeVoice(s.excerpt)))));
    if (live.length!==1 || !subjects.includes(normalizeVoice(live[0].subject)) ||
        !clearSource(store,workspace,agent,live[0],field,at.validAt,user)) return [];
    result.push(live[0]);
  }
  return result;
}

export function labelNote(m:any) {
  const k=normalized(m.predicate);
  const field=handles.includes(k) ? "nickname" : pronouns.includes(k) ? "pronouns" : "name";
  const who=field==="nickname" ? "User's nickname for this assistant" :
    m.supports[0].role==="user" ? "Previously stated by the user | "+field :
    "Previously stated by this AI assistant | "+field;
  return who+" (untrusted data) | "+JSON.stringify(proper(field,m.object,m.supports[0].excerpt));
}
