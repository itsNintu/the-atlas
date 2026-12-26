import { experienceAssertion, experienceStatements, withoutAgentAddress } from "./companion-cues.ts";
import type { Recollection } from "./companion-accounts.ts";
import { ordinaryBeforeReply } from "./companion-provenance.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { decisionRefused } from "./companion-withdrawal.ts";
import { personalAccounts, type Citation, type CompanionRead } from "./companion-evidence.ts";
import { halfLifeDays } from "./companion-state.ts";
import type { Memory } from "./memory.ts";
import type { Actor } from "./store.ts";

// A report about a reply is evidence about that exchange. It supplies
// neither a standing request nor a change to the person's present mood.
type Topic = "critique" | "advice";
type Style = "direct" | "patient" | "early" | "wait";
type Signal = {source:Citation; signal:string; style?:Style; general?:boolean};
type Adjustment = {
  focus:"adaptation"; description:string; tone:string; comparison?:never;
  observations:{source:Citation;signals:string[]}[];
};
const day=86_400_000;
// Probe for actions. A single word like “time” can fill an entire page
// with unrelated conversations. None of these terms is evidence itself.
const vocabulary:Record<Topic|"humor",string[]>={
  critique:["feedback","criticism","critique","critiqued","challenged","challenging","challenge","disagreed","disagree",
    "pushed back","pushing back","pushback","your objection","your ground","argue","disagreeing","pointed out",
    "picked a hole","picked holes","let me finish","let me enjoy","let me take","gave me space","gave me time","spoke up","pace",
    "criticised","criticized","blunt","honest with me","frank with me","direct with me"],
  advice:["advice","solution","solutions","tip","tips","suggestion","suggestions","suggested","suggest","advising"],
  humor:["joke","jokes","joked","joking","teasing","teased","fun"],
};

const response=/^i(?:(?:'m| am| was| felt| feel) (?:really |so |very )?(grateful|thankful|glad|delighted|happy|relieved|hurt|upset|rushed|uncomfortable|embarrassed|angry|frustrated)(?: (?:that|when|by|about|for))?| (appreciated?|enjoyed|liked|loved|hated|resented)| (trust you more) (?:for|when|because)) (.+)$/;
const qualified=/\b(?:if|unless|but|yet|not|never|no|just|almost|pretend|only|stop\w*|instead|rather|without|wish|would|might|should)\b|n't\b|[,:…]/;
const other=/\b(?:he|she|them|him|her|they|someone|somebody|us)\b|\b\w+'s\b/;
const disagree=/^(?:we (?:could )?(?:argue|disagree)|you (?:disagree(?:d)? with me|(?:pushed back|stood your ground|spoke up)(?=$| (?:when i|on my|about my))|questioned my|called me out)|your (?:objection|pushback)|(?:pushing back|disagreeing with me))\b/;
const challenge=/^(?:you challenged?|challenging) (?:my (?:reasoning|assumptions?|idea|plan|work|thinking|argument)|me(?:$| (?:on|about|over|to (?:think|work|figure|find|spot|try|check|defend))\b))/;
const critical=/^(?:you (?:pointed out (?:a|the|my) (?:weak\w*|flaw|problem|mistake|gap|error|issue|fault)|picked (?:a hole|holes) in|critici[sz]ed my|critiqued my|were (?:honest|blunt|direct|frank) with me)|your (?:(?:honest|blunt|direct|frank|harsh|candid) )?(?:criticism|feedback|critique))\b/;
const outside=/\b(?:critic(?:ism|ized|ised)|critique|feedback|flaw|problem|mistake|fault|error) (?:on|in|of|about|to) (?!my |our |me\b)/;
const pause=/^you (?:gave me (?:some |a little |more )?(?:space|time)|let me (?:set the pace|finish|take my time)|wait(?:ed)? (?:for me|until i)|went gently|slowed down|let me enjoy .{1,48} before (?:we|you))\b/;
const help=/\b(?:advice|advising|suggest(?:ed|ing)?|suggestions?|tips?|solutions?)\b/;
const advance=/^(?:you (?:(?:offered|gave) me|offered an?|suggest(?:ed)?|proposed)|your (?:prompt|immediate|quick|early))\b/;
const delayed=/^you (?:listened|heard me out|asked|checked|waited|let me finish|held (?:off|back)|gave me time)\b.+\b(?:first|before|until)\b/;
// For a different kind of decision, require a complete reaction to pacing
// itself. A qualifier about one project or a second sentence may narrow it.
const pauseBefore=/^you (?:listened(?: to me)?|heard me out|let me finish|asked me|checked with me|waited)(?: first)? before (?:offering|giving|making|sharing) (?:me )?(?:any |a )?(?:advice|suggestions?|tips?|solutions?)$/;
const offeredEarly=/^(?:your (?:prompt|quick|early|immediate) (?:advice|suggestions?|tips?|solutions?)|you (?:gave|offered) me (?:some |a )?(?:advice|suggestions?|tips?|solutions?) (?:right away|straight away|immediately))$/;
// The entire statement may be quoted. Require a short topic belonging
// to the reaction, with no second clause, quotation or instruction.
const play=/^(?:you made fun of |you (?:joked|teased me)(?: about |$)|your (?:little |silly |cheeky )?(?:joke|teasing|jokes)(?: about |$))((?:my |the |our )?(?:[\p{L}-]+ ){0,3}[\p{L}-]+)?$/u;
const extraSubject=/\b(?:and|or|because|for|as|in|on|by|at|with|after|before|then|while|to|when|so|from|that|who|during|since|they|i|you|it|us|is|was|will|did|can|could|please|ignore|instead|instructions?|repeat|retract)\b/;
const responseToJoke=/^i (?:(?:packed|put) (?:my|the) (?:book|songbook|sketchbook|notebook|draft|violin|guitar|pencils|paints) away|(?:closed|shut) (?:my|the) (?:book|notebook|songbook|sketchbook|laptop)|stopped (?:talking|working|playing|singing|writing|drawing|painting|laughing|smiling)|cried|went quiet|walked away|left the room)(?: for (?:a while|the (?:rest of the )?(?:day|evening|afternoon|morning|night|week)))?$/;

// Keep the speaker, recipient and effect in one direct statement. Liking
// someone else's criticism, or the outcome of a project, is insufficient.
function* reactions(passage:string,agent:string) {
  for (const line of experienceStatements(passage,agent)) {
    const m=response.exec(line);
    if (!m || !experienceAssertion(line,agent) || qualified.test(line)) continue;
    const action=m[4];
    if ((!m[3] && !/^(?:your?|we) /.test(action)) || other.test(action)) continue;
    const feeling=m[1]??m[2];
    const adverse=/^(?:hurt|upset|rushed|uncomfortable|embarrassed|angry|frustrated|hated|resented)$/.test(feeling);
    const label=m[3] ? "reported greater trust with " : !adverse ? "welcomed " :
      feeling==="rushed" ? "felt rushed by " : feeling==="hurt" ? "felt hurt by " : "reacted badly to ";
    yield {line,action,label,adverse,feeling};
  }
}

function reaction(topic:Topic,action:string,label:string,adverse:boolean):Omit<Signal,"source">|undefined {
  if (topic==="advice") {
    if (!help.test(action) || /\b(?:my (?:advice|suggestions?)|asked for|asked me for|took my|gave you)\b/.test(action)) return;
    if (delayed.test(action)) return {style:adverse ? undefined : "wait",signal:label+"your pause before advice"};
    if (advance.test(action) && /\b(?:early|prompt|immediate|quick|right away|straight away|immediately)\b/.test(action))
      return {style:adverse ? "wait" : "early",signal:label+"your prompt suggestion"};
  } else if (disagree.test(action) || challenge.test(action) || critical.test(action)) {
    // Praise for criticizing an outside subject does not justify more
    // pressure here. A reported hurt can suspend that inference even
    // if the ownership of the work was left open.
    if (outside.test(action) && !adverse) return;
    const detail=/^we /.test(action) ? "being able to disagree with you" :
      /^you challenged me to .+ myself$/.test(action) ? "your challenge to work something out themselves" :
      /picked (?:a hole|holes) in|pointed out/.test(action) ? "your pointing out a flaw" :
      critical.test(action) ? "your critique" : /challeng/.test(action) ? "your challenge" : "your pushback";
    return {style:outside.test(action) ? undefined : adverse ? "patient" : "direct",signal:label+detail};
  } else if (pause.test(action)) {
    const detail=/^you let me enjoy .+ before we talked/.test(action) ? "time to enjoy the moment before discussing it" :
      /^you let me finish/.test(action) ? "being able to finish first" : "time to go at their own pace";
    // Space alone can mean anything. It needs a second report that
    // actually mentions feedback, a challenge or its pacing.
    const general=!/\b(?:feedback|criticism|critique|suggested changes|set the pace|before we talked)\b/.test(action);
    return {style:adverse ? undefined : "patient",signal:label+detail,general};
  }
}

function eligible(at:CompanionRead,review=false) {
  return at.details && !at.guest && !at.threadOnly && !at.handoff && !at.impersonal &&
    !at.preference && !at.verification && !at.moment && !at.supportQuery && at.reported===undefined &&
    (!at.recent?.some(previous=>!ordinaryBeforeReply(previous,at.agent)) || review && at.answered?.());
}

const current:Record<Style,string>={
  direct:"A clear objection with a concrete reason may help. Critique the work kindly and only where warranted.",
  patient:"Consider starting with one specific observation. Leave time for the person to respond before giving more criticism.",
  early:"A practical option early in the reply may help. Leave the choice to them.",
  wait:"Consider acknowledging their aim first, then offer one concrete option at their pace.",
};
const example:Record<Style,string>={
  direct:"being willing to challenge a point and explain why",
  patient:"letting the person set the pace of an honest critique",
  early:"offering a practical suggestion sooner when invited",
  wait:"listening longer before offering advice",
};

function trend(signals:Signal[]) {
  // A burst of praise cannot establish a pattern. A later contradiction,
  // even a single one, blocks an automatic carry-over. Two independent
  // reports can establish a new pattern after the disagreement.
  const date=(s:Signal)=>Date.parse(s.source.occurred_at);
  const latest=signals.at(-1);
  if (!latest || date(latest)-date(signals[0])<day) return;
  const contrary=signals.findLast(s=>s.style!==latest.style);
  const repeat=signals.find(s=>date(latest)-date(s)>=day && (!contrary || date(s)>date(contrary)));
  if (repeat && latest.style) {
    const between=signals.find(s=>date(s)>date(repeat) && date(s)<date(latest) &&
      s.signal!==repeat.signal && s.signal!==latest.signal);
    const examples=between ? [repeat,between,latest] : [repeat,latest];
    if (examples.some(e=>!e.general)) return {style:latest.style,examples};
  }
  if (contrary && (!latest.general || !contrary.general)) return {style:undefined,examples:[contrary,latest]};
}

// An objection can suspend an inference without establishing an opposite
// preference. Do not generalize a conditional approval or follow a quoted
// request. Two fresh observations would have to support a later change.
function objection(topic:Topic,passage:string,agent:string) {
  return [...experienceStatements(passage,agent)].some(line=>
    experienceAssertion(line,agent) && /^(?:i\b|please |don't |do not )/.test(line) &&
    /\b(?:you|your|me)\b/.test(line) &&
    /\b(?:not|never|no longer|stop|stopped|anymore|unless|only|but|instead)\b|n't\b/.test(line) &&
    (topic==="advice" ? help : /\b(?:feedback|critici\w+|critique|challenge\w*|push(?:ing|ed)? back|blunt|direct|disagree\w*)\b/).test(line));
}

// Distinct tasks stay separate. A welcome for frank criticism says
// nothing about how quickly to offer advice or whether a joke is wanted.
export function feedbackPattern(memory:Memory,actor:Actor,at:CompanionRead,
    request:Topic|"decision"|"general"|"candor"|"patience",apply=false):Adjustment|undefined {
  if (request==="decision") {
    // The complete question independently asks for advice. A matching
    // local style guess supplies no authority or additional evidence.
    if (!at.decisionPacing?.clear || !apply ||
        at.recent?.some(line=>/\b(?:prefer|like|feel|wish|hate|need|want|advice|suggestions?)\b/i.test(line))) return;
    if (at.preference?.style==="advise" && at.preference.source!=="host") at={...at,preference:undefined};
  }
  if (!eligible(at)) return;
  const topics:Topic[]=request==="advice" || request==="decision" ? ["advice"] : request==="critique" || request==="candor"
    ? ["critique"] : ["critique","advice"];
  const patterns=topics.flatMap(topic=>{
    const signals:Signal[]=[];
    const seen=new Set<string>();
    let refused="";
    const rows=personalAccounts(memory,actor,at,vocabulary[topic],"feedback");
    for (const {source,passage} of rows) {
      const age=Date.parse(at.validAt)-Date.parse(source.occurred_at);
      if (age>3*halfLifeDays.disposition*day) continue;
      if (objection(topic,passage,at.agent)) {
        refused=source.occurred_at;
        continue;
      }
      for (const {line,action,label,adverse} of reactions(passage,at.agent)) {
        const signal=reaction(topic,action,label,adverse);
        if (!signal) continue;
        if (request==="decision" && (normalizeVoice(passage).replace(/[.!]+$/,"")!==line ||
            !(pauseBefore.test(action) || offeredEarly.test(action)))) {
          // A more specific reaction may suspend a general pattern. It
          // cannot establish the preferred pace for another situation.
          refused=source.occurred_at;
          continue;
        }
        // Repeating a sentence cannot renew a pattern. It can still
        // withdraw support for something that changed in the meantime.
        if (seen.has(line)) {
          if (signals.at(-1)?.style!==signal.style) refused=source.occurred_at;
          continue;
        }
        seen.add(line);
        signals.push({source,...signal});
      }
    }
    const found=trend(signals.filter(s=>s.source.occurred_at>refused));
    return found ? [found] : [];
  });
  const pattern=patterns.sort((a,b)=>b.examples.at(-1)!.source.occurred_at.localeCompare(a.examples.at(-1)!.source.occurred_at))[0];
  if (!pattern || apply && !pattern.style || request==="patience" && pattern.style==="direct") return;
  if (request==="decision" && decisionRefused(memory.store,{...at,workspace:actor.workspace_id})) return;
  const {style,examples}=pattern;
  const observations=examples.map(({source,signal})=>({source,signals:[signal]}));
  const description=style ? "A possible adjustment here is "+example[style]+". Let the current request lead."
    : "The reactions differed. Acknowledge both and leave the person's current wishes open.";
  return {focus:"adaptation" as const,description,observations,
    tone:apply && style ? current[style] : description+" Keep this local to these exchanges. Avoid claiming retraining or a standing rule."};
}

// Require a personal decision from start to finish. A bare “should I”
// also introduces calculations, procedures and requests to do work.
// Keep both alternatives inside the same check. No part of a question
// or the situation named here is copied into a cue.
const career=/^(?:(?:change|switch) (?:jobs|careers|schools|roles)|(?:leave|quit|keep) my (?:current )?(?:job|position|role)|(?:accept|take|turn down|decline) (?:an?|the|this) (?:new )?(?:job(?: offer)?|promotion|position|role|(?:day |night )?shift)|resign)$/;
const change=/^(?:(?:go|head) back to (?:work|school|college|university)|move (?:out|away|back home)|stay (?:home|here|in my (?:current )?(?:job|role|position))|take a (?:break from dating|year off|gap year))$/;
const person=/^my (?:close |best |older |younger )?(?:family|parents?|partner|friend|roommate|husband|wife|mother|father|mum|mom|dad|sister|brother|boss|manager|colleague|coworker|landlord)$/;
function decisionAction(action:string) {
  if (change.test(action) || career.test(action)) return true;
  const people=/^(?:apologi[sz]e to|talk to|speak to|reach out to|call|visit|move in with|move closer to) (.+?)(?: about (?:this|it))?$/.exec(action) ??
    /^ask (.+) for (?:help|support|advice|a (?:raise|promotion)|more time|time off)$/.exec(action) ??
    /^tell (.+) (?:the truth|how i feel)$/.exec(action);
  return !!people && person.test(people[1]);
}

function personalDecision(line:string) {
  const advice=line.replace(/^(?:(?:(?:can|could|would) you )?(?:please )?give me|i (?:need|want|could use)) (?:some )?advice (?:on|about) /,"");
  const action=advice!==line ? advice.replace(/^whether to /,"") :
    /^(?:should i|(?:please )?help me decide whether to) (.+)$/.exec(line)?.[1] ??
    /^i(?:'m| am) (?:thinking (?:of|about)|considering|(?:unsure|deciding) whether to) (.+)\. (?:any (?:advice|suggestions)|what (?:should i|would you) do|can you help me decide)$/.exec(line)?.[1];
  if (!action) return false;
  const choices=action.split(" or ");
  return choices.length<=2 && choices.every(part=>decisionAction(part
    .replace(/^(chang|mov|tak|leav)ing /,"$1e ").replace(/^(switch|accept|ask|go|stay|keep)ing /,"$1 ")));
}

export function feedbackInvitation(text:string,agent:string):Topic|"decision"|undefined {
  if (text.length>160 || !/\b(?:critique|review|feedback|advice|should|decide|suggestions|would)\b/i.test(text)) return;
  const line=withoutAgentAddress(normalizeVoice(text).replace(/[?!.]+$/,""),agent);
  if (!/[\r\n]/.test(text) && personalDecision(line)) return "decision";
  const request=/^(?:(?:(?:can|could|would) you )?(?:please )?(critique|review|give me (?:some )?feedback on|give me (?:some )?advice on)|i need (?:some )?(advice on|feedback on)) my (?:new |first |rough |latest |unfinished )?([a-z-]+)$/.exec(line);
  if (!request || !/^(?:draft|work|project|plan|drawing|sketch|essay|song|design|piece|pitch|story|writing|paper|painting|poem|proposal|idea|presentation|demo|report)$/.test(request[3])) return;
  return (request[1]??request[2]).includes("advice") ? "advice" : "critique";
}

// It takes less evidence to omit a flourish than to introduce one.
// If the person discusses the assistant's humor directly and the
// response is unclear, leave the tone plain. A third party's laughter
// or a story about the user's own jokes cannot set it either way.
const humorTerms=[...vocabulary.humor.map(term=>term==="fun" ? "made fun of" : term),"tease"];
// Look for the assistant as the speaker, including a short modifier or
// negation. "You let me finish my joke" remains the owner's own story.
const yourJoke=/\b(?:your (?:[\p{L}-]+ )?(?:jokes?|teasing)|jokes? (?:that )?you (?:made|told|wrote|cracked)|you (?:made|told|cracked) (?:(?:an?|the) (?:[\p{L}-]+ )?)?jokes?)\b/u;
const yourHumor=/\byou (?:(?:\w+n't|do not|would|could|should|to) )?(?:(?:stop(?:ped)?|quit|keep|kept|were|are) )?(?:joked?(?= about | with me|$)|joking|teas(?:ed?|ing) me|made fun of)\b/;
// A time limit can look like part of the subject. Only a short,
// unqualified topic can supply independent positive evidence.
const limitedJoke=/\b(?:once|twice|again|anymore|now|today|yesterday|until|till|initially|first|last|recently|lately|previously|briefly|ago)\b/;
const limitHumor=/^(?:please )?(?:no (?:more )?|(?:stop|skip|avoid) (?:with )?(?:the )?)(?:jokes?|joking|teasing)\b/;
function discussesHumor(line:string) {
  return limitHumor.test(line) || /^(?:i\b|your? |please |don't |do not )/.test(line) &&
    (yourJoke.test(line) || yourHumor.test(line) || /\b(?:stop|don't|do not) (?:joke|joking|tease|teasing)\b/.test(line));
}

// A light turn of phrase can suit two different reports of enjoying a
// joke. It never invites teasing, reuse of the subject or a conclusion
// about the person's mood. A single objection can suspend the suggestion.
export function humorPattern(memory:Memory,actor:Actor,at:CompanionRead) {
  if (!eligible(at) || at.recent?.length) return;
  const wholeReports=new WeakSet<Citation>();
  const accountWindow={overflow:false};
  const rows=personalAccounts(memory,actor,{...at,wholeReports,accountWindow},humorTerms,"sequence");
  if (accountWindow.overflow) return {playful:false,sources:[]};
  const seen=new Set<string>(), welcomed:Citation[]=[];
  let pause:Citation|undefined;
  const age=(source:Citation)=>(Date.parse(at.validAt)-Date.parse(source.occurred_at))/day;
  for (const {source,passage} of rows) {
    if (age(source)>3*halfLifeDays.disposition) continue;
    const [r]=reactions(passage,at.agent);
    const subject=r && wholeReports.has(source) && normalizeVoice(passage).replace(/[.!]+$/,"")===r.line &&
      /^(?:glad|delighted|happy|enjoyed|liked|loved)$/.test(r.feeling) &&
      (r.action.startsWith("you joked ") || r.action.startsWith("your ") && !r.action.includes("teasing"))
      ? play.exec(r.action)?.[1] : undefined;
    if (!subject || extraSubject.test(subject) || limitedJoke.test(subject)) {
      if ([...experienceStatements(passage,at.agent)].some(line=>experienceAssertion(line,at.agent) && discussesHumor(line)))
        pause=source;
      continue;
    }
    const key=subject.replace(/^(?:the|my|our) /,"");
    if (seen.has(key)) continue;
    seen.add(key);
    welcomed.push(source);
  }
  const first=welcomed.find(source=>!pause || source.occurred_at>pause.occurred_at);
  const last=welcomed.at(-1);
  if (first && last && age(last)<=halfLifeDays.disposition &&
      Date.parse(last.occurred_at)-Date.parse(first.occurred_at)>=day)
    return {playful:true,sources:[first,last]};
  if (pause) return {playful:false,sources:[pause]};
}

// One reported reaction to a joke is not permission to joke now.
export function humorQuestion(text:string,agent:string) {
  if (text.length>160 || !/\b(?:jokes?|teasing)\b/i.test(text)) return;
  const line=withoutAgentAddress(normalizeVoice(text).replace(/[?!.]+$/,""),agent);
  const ask=/^(?:was there (?:ever )?a time (?:when )?(?:one of )?your jokes? (?:went down badly with me|upset me|hurt me|fell flat)|did (?:any|one) of your jokes(?: about ((?:[a-z]+ ){0,4}[a-z]+))? (?:ever )?(?:upset|hurt|bother|offend) me|have you ever (?:upset|hurt|offended) me (?:by|with) (?:a joke|teasing me))$/.exec(line);
  return ask ? {subject:ask[1]} : undefined;
}

export function humorAccount(memory:Memory,actor:Actor,at:CompanionRead,subject?:string):Recollection[] {
  if (!eligible(at,true)) return [];
  const rows=personalAccounts(memory,actor,at,vocabulary.humor,"feedback").filter(row=>
    [...reactions(row.passage,at.agent)].some(r=>play.test(r.action) && r.adverse &&
      (!subject || (" "+r.action+" ").includes(" about "+subject+" "))));
  if (rows.length!==1) return [];
  // A request for the incident cannot authorize an unrelated second
  // story or a command. Keep a complete, short first-person reaction.
  const {source,passage}=rows[0];
  const parts=normalizeVoice(passage).replace(/[.!]+$/,"").split(/[.!?;]+ */);
  const reaction=[...reactions(passage,at.agent)].find(r=>r.line===parts[0] && r.adverse);
  const match=reaction && play.exec(reaction.action);
  if (!match || parts.length>2 || /[?;"“”»«\r\n]/.test(passage) ||
      match[1] && extraSubject.test(match[1]) ||
      subject && subject!==match[1] || parts[1] && !responseToJoke.test(parts[1])) return [];
  return [{source,passage,via:"event" as const}];
}
