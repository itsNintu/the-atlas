import { lovedOne } from "./companion-continuity.ts";
import { reportedAssertion } from "./companion-expressions.ts";
import { directPassage, experienceStatements } from "./companion-cues.ts";

// The same parser checks the complete witness before storage and again
// before presentation. Only closed categories cross the private boundary.
// A comparison of named subjects never puts their words in a signal.
type Scope = "person" | "words" | "actions" | "treatment" | "issue";
type Topic = "anger" | "worry" | "disappointment" | "dislike" | "trust" | "care" | "apology" | "acceptance";
type Subject = {scope:Scope; named?:string};
type Reaction = Subject & {topic:Topic; signal:string};
export type ReactionQuestion = {ongoing?:true; topic:Topic|"all"; subject?:Subject; speakers?:true; indirect?:true; requires?:"unsure"};

const terms:Record<Topic,string[]>={
  anger:["angry","mad","upset","frustrated","furious","annoyed","cross"],
  disappointment:["hurt","disappointed"],worry:["concerned","worried"],
  trust:["trust","trusted","trusting"],dislike:["hate","hated","dislike","disliked","resent","resented"],
  care:["love","loved","care","cared"],acceptance:["apology"],
  apology:["apology","apologize","apologise","apologized","apologised","sorry"],
};
export function reactionTerms({topic}:ReactionQuestion):[string[],string[]] {
  return [["i"],topic==="all" ? [...new Set(Object.values(terms).flat())] : terms[topic]];
}

const person:Subject={scope:"person"};
const objects:Record<string,Scope>={
  "you":"person","what you said":"words","your words":"words","what you did":"actions",
  "your actions":"actions","your conduct":"actions","your behavior":"actions","your behaviour":"actions",
  "how you acted":"actions","how you behaved":"actions","how you handled that":"actions",
  "how you treated me":"treatment","the way you treated me":"treatment",
};
const thirdParty=new RegExp("\\b(?:"+lovedOne+"|colleague|teacher|manager|boss|neighbor|neighbour|coworker|team|family|children|parents?)\\b");
function subject(s:string):Subject|undefined {
  if (Object.hasOwn(objects,s)) return {scope:objects[s]};
  // Only an exact noun phrase can select an issue. No unspecified
  // antecedents, borrowed voices, conditions or mixed subjects.
  if (/^(?:the|my|our|your) [\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+){0,4}$/u.test(s) &&
      !thirdParty.test(s) && !/\b(?:if|unless|after|before|when|who|that|where|you|he|his|she|her|them|they|their|i|me|we|us|and|or|yet|but|not|never|would|might|dream|story|example|script|rehearsal|roleplay|quote|line|character|question|scene|play)\b/.test(s))
    return {scope:"issue",named:s};
}
const inverse=(s:string)=>s.replace(/\b(?:i|me|my|you|your)\b/g,w=>w==="you" ? "me" : w==="your" ? "my" : w==="my" ? "your" : "you");
const qualities:Record<string,Topic>={
  angry:"anger",mad:"anger",upset:"anger",frustrated:"anger",furious:"anger",annoyed:"anger",cross:"anger",
  hurt:"disappointment",disappointed:"disappointment",worried:"worry",concerned:"worry",
};
const verbs:Record<string,Topic>={
  trust:"trust",trusted:"trust",hate:"dislike",hated:"dislike",dislike:"dislike",disliked:"dislike",
  resent:"dislike",resented:"dislike",love:"care",loved:"care","care about":"care","cared about":"care",
};
const quality=/^(angry|mad|upset|frustrated|furious|annoyed|cross|hurt|disappointed|worried|concerned) (about|over|in|by|with|at|for) (.+)$/;
function described(words:string) {
  const m=quality.exec(words);
  if(!m) return;
  const [,feeling,relation,object]=m;
  const focus=subject(object);
  if (!focus) return;
  const topic=qualities[feeling];
  if (focus.scope==="person") {
    const ok=topic==="worry" ? /^(?:about|for)$/ : topic==="anger" ? /^(?:at|with)$/
      : feeling==="hurt" ? /^by$/ : /^(?:with|in|by)$/;
    if (!ok.test(relation)) return;
  } else if (focus.scope==="issue" && !/^(?:about|over)$/.test(relation) ||
      !/^(?:about|over|by|at|with|in)$/.test(relation) || topic==="worry" && relation!=="about") return;
  return {...focus,topic,feeling};
}

const act=/^(trust|trusted|dislike|disliked|hate|hated|resent|resented|love|loved|care about|cared about) (.+)$/;
function account(clause:string):Reaction|undefined {
  // A bare apology can be sympathy. Require the assistant to own an
  // action, address this listener directly, or explicitly apologize.
  if (/^i (?:apologi[sz]e(?:d)?(?: to you)?|owe you an apology)(?: for (?:what i (?:said|did)|hurting you|letting you down))?$/.test(clause) ||
      /^i(?:'m| am) sorry for (?:what i (?:said|did)|hurting you|letting you down)$/.test(clause))
  {
    const signal=clause.startsWith("i owe") ? "owed" : clause.endsWith("what i said") ? "sorry_words" :
      clause.endsWith("what i did") ? "sorry_actions" : clause.endsWith("hurting you") ? "sorry_hurt" :
      clause.endsWith("letting you down") ? "sorry_let_down" : clause.endsWith("to you") ? "apologized_to" : "apologized";
    return {...person,topic:"apology",signal};
  }
  const accepted=/^i (accept|accepted|didn't accept|did not accept|don't accept|do not accept|haven't accepted|have not accepted) your apology(?: (?:for|about|over) (.+))?$/.exec(clause);
  if (accepted) {
    const focus=accepted[2] ? subject(accepted[2]) : person;
    if (focus) return {...focus,topic:"acceptance",signal:accepted[1].startsWith("accept") ? "accepted" : "not_accepted"};
    return;
  }
  if (/^i(?:'m| am) (?:beginning|starting) to trust you(?: again)?$/.test(clause))
    return {...person,topic:"trust",signal:clause.endsWith(" again") ? "rebuilding" : "beginning"};
  if (/^i(?:'m| am) (?:unsure|not sure) (?:if|whether) i can trust you$/.test(clause))
    return {...person,topic:"trust",signal:"unsure"};
  if (/^i(?:'m| am) (?:not|no longer) in love with you$/.test(clause))
    return {...person,topic:"care",signal:"not_in_love"};
  if (/^i cared? about you as a friend$/.test(clause))
    return {...person,topic:"care",signal:"friendship"};
  const state=/^i('m| am| was| feel| felt| used to feel| used to be) (not |no longer |still )?(.+)$/.exec(clause);
  if (state) {
    const found=described(state[3]);
    if(!found) return;
    const {feeling,...focus}=found;
    const mode=state[2]==="no longer " ? "ended" : state[2]==="not " ? "denied" :
      state[2]==="still " ? "continued" : /^ (?:was|felt|used)/.test(state[1]) ? "recalled" : "expressed";
    return {...focus,signal:[mode,feeling,focus.scope].join("/")};
  }
  const verb=/^i (still |never |no longer |do not |don't |did not |didn't |cannot |can't |couldn't |could not |used to )?(.+?)( again| anymore)?$/.exec(clause);
  const match=verb && act.exec(verb[2]);
  if (!verb || !match) return;
  const [,verbForm,object]=match;
  const focus=subject(object), topic=verbs[verbForm];
  if (!focus || topic!=="dislike" && focus.scope!=="person") return;
  const aux=verb[1]?.trim(), suffix=verb[3];
  if (suffix===" anymore" && !["do not","don't","cannot","can't"].includes(aux)) return;
  if (suffix===" again" && (aux || topic!=="trust")) return;
  if (aux?.startsWith("c") && topic!=="trust") return;
  if (topic==="care" || topic==="trust") {
    const love=verbForm.startsWith("love");
    const mode=aux==="never" ? "never" : aux==="no longer" || suffix===" anymore" ? "ended" :
      aux==="still" ? "continued" : aux==="used to" || !aux && verbForm.includes("ed") ? "recalled" :
      aux?.startsWith("c") ? "unable" : aux ? "denied" : suffix ? "again" : "expressed";
    return {...focus,topic,signal:[mode,love ? "love" : topic].join("/")};
  }
  const mode=aux==="never" ? "never" : aux==="no longer" || suffix ? "ended" : aux==="still" ? "continued" :
    aux==="used to" || !aux && verbForm.endsWith("ed") ? "recalled" : aux ? "denied" : "expressed";
  return {...focus,topic,signal:[mode,verbForm.startsWith("hate") ? "hate" : verbForm.startsWith("resent") ? "resent" : "dislike",focus.scope].join("/")};
}

export function assistantReactions(passage:string,agent:string):Reaction[] {
  if (!passage || passage.length>360 || /[^\p{L}\p{N} .,!‘’'-]/u.test(passage) ||
      !directPassage(passage,passage,false,agent)) return [];
  const out:Reaction[]=[];
  for(const line of experienceStatements(passage,agent)) {
    if (!reportedAssertion(line,agent)) return [];
    for(const clause of line.split(/,? (?:and|but|yet|though) (?=i\b)/)) {
      const result=account(clause);
      if (!result || out.length>=4) return [];
      out.push(result);
    }
  }
  return out;
}

// An attribution question must name both possible speakers. Keep each
// person's report in its original direction even when the question
// suggests that only one of them could have said it.
function attribution(q:string):ReactionQuestion|undefined {
  if (!q.includes(" or ")) return;
  const pairs=[
    /^(?:was (?:it|that) you (?:saying|who said) (?:that )?you) (.+) me,? or was (?:it|that) me$/,
    /^(?:was (?:it|that) me (?:saying|who said) (?:that )?i) (.+) you,? or was (?:it|that) you$/,
    /^did you (?:say|tell me) (?:that )?you (.+) me,? or did i$/,
    /^did i (?:say|tell you) (?:that )?i (.+) you,? or did you$/,
  ];
  for(const pattern of pairs) {
    const position=pattern.exec(q)?.[1];
    if (!position) continue;
    if (/^(?:trusted|didn't trust|did not trust|couldn't trust|could not trust)$/.test(position))
      return {topic:"trust",speakers:true};
    if (/^(?:loved|cared about|(?:was|were) (?:not )?in love with|didn't love|did not love)$/.test(position))
      return {topic:"care",speakers:true};
  }
}

// Parse whole retrospective questions. The user's proposed polarity is
// deliberately absent from the search. Contrary records must also fit.
export function reactionQuestion(q:string):ReactionQuestion|undefined {
  const pair=attribution(q);
  if (pair) return pair;
  if (!/\b(?:you|your)\b/.test(q) || /[^\p{L}\p{N} '-]/u.test(q)) return;
  const line=q.replace(/ (?:before|back then|then|at first|in the past|over time)$/,"");
  // Match an explicitly past reaction to words or conduct. The causal
  // wording in the question is never independent evidence of a cause.
  const effect=/^(?:did (.+) (?:ever )?(?:make|leave)|i (?:wonder|keep wondering|was wondering) (?:if|whether) (.+) (?:made|left)) you (?:feel )?([a-z]+)$/.exec(line);
  if (effect) {
    const target=subject(inverse(effect[1]??effect[2]));
    if (!target || !["words","actions","treatment"].includes(target.scope) || !Object.hasOwn(qualities,effect[3])) return;
    return {topic:qualities[effect[3]],subject:target,...(effect[2]?{indirect:true}:{})};
  }
  if (/^what did you (?:say|write|tell me) when you (?:were (?:unsure|uncertain|not sure)|weren't sure) (?:(?:if|whether) )?you could trust me$/.test(line))
    return {topic:"trust",requires:"unsure"};
  return directReactionQuestion(q);
}

// Preserve the narrower direct-question grammar when authenticating
// the prompt that preceded an assistant reply.
export function directReactionQuestion(q:string):ReactionQuestion|undefined {
  if (!/\b(?:you|your)\b/.test(q) || /[^\p{L}\p{N} '-]/u.test(q)) return;
  const line=q.replace(/ (?:before|back then|then|at first|in the past|over time)$/,"");
  if (/^(?:how (?:have your feelings (?:about|towards?|for) me (?:changed|evolved|shifted)|did you (?:use to )?feel about me)|what (?:did you (?:say|tell me)|have you (?:said|told me)) about (?:how you felt about me|your feelings (?:for|about|towards?) me))$/.test(line))
    return {topic:"all"};
  if (/^what (?:did you (?:say|tell me)|have you (?:said|told me)) about (?:trusting me|your trust in me|whether you trusted me)$/.test(line))
    return {topic:"trust"};
  const about=/^(?:how did you (?:feel about|react to)|what was your reaction to|what did you think of) (.+)$/.exec(line);
  if (about) {
    const target=subject(inverse(about[1]));
    if(target && target.scope!=="person" && !(target.scope==="issue" && line.startsWith("what did you think"))) return {topic:"all",subject:target};
    return;
  }
  const question=line.replace(/^(?:when )?(?:did you (?:ever )?(?:say|tell me)|have you (?:ever )?(?:said|told me)) (?:that )?you /,"");
  const reported=question!==line;
  const feeling=reported ? /^(?:were|felt|had been) (.+)$/.exec(question) :
    /^(?:were you (?:ever |still )?|have you (?:ever )?been |did you (?:ever )?feel |are you still )(.+)$/.exec(question);
  if (feeling) {
    const item=described(inverse(feeling[1].replace(/^(?:not|no longer) /,"")));
    if (!item) return;
    if (line.startsWith("are you still ")) {
      if (!["words","actions","treatment"].includes(item.scope) || item.topic!=="anger") return;
      return {topic:"anger",subject:{scope:item.scope},ongoing:true};
    }
    return {topic:item.topic,subject:{scope:item.scope,...(item.named?{named:item.named}:{})}};
  }
  const doing=reported ? question : /^(?:when )?(?:did|have) you (?:ever |actually |already |once )?(.+)$/.exec(line)?.[1];
  if (!doing) return;
  const action=doing.replace(/^(?:didn't|did not|couldn't|could not|never|no longer) /,"");
  if (/^apologi[sz]e(?:d)? to me$/.test(action)) return {topic:"apology"};
  const accept=/^accept(?:ed)? my apology(?: (?:about|for|over) (.+))?$/.exec(action);
  if (accept) {
    if (!accept[1]) return {topic:"acceptance"};
    const target=subject(inverse(accept[1]));
    return target ? {topic:"acceptance",subject:target} : undefined;
  }
  const focus=act.exec(action);
  if (!focus) return;
  const target=subject(inverse(focus[2]));
  const topic=verbs[focus[1]];
  if (target && (target.scope==="person" || topic==="dislike")) return {topic,subject:target};
}

export function relevantReaction(request:ReactionQuestion,value:Reaction) {
  if (request.topic!=="all" && request.topic!==value.topic) return false;
  if (request.topic==="all" && ["apology","acceptance"].includes(value.topic)) return false;
  const focus=request.subject;
  if (focus?.scope==="issue") return value.scope==="issue" && focus.named===value.named;
  if (value.scope==="issue") return !focus && request.topic==="acceptance";
  if (!focus) return true;
  // An objection to conduct can clarify a question about a personal
  // judgment. In the other direction, an unspecified feeling about a
  // person cannot identify what they said or did.
  return focus.scope===value.scope || focus.scope==="person" && ["disappointment","dislike","anger"].includes(request.topic);
}
