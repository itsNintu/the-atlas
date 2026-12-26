import { generalValuesQuestion, withoutAgentAddress, type CueKind } from "./companion-cues.ts";
import { citedSignals, type Encounter } from "./companion-evidence.ts";
import { awarenessAt, characterAt, concernWithoutRepair, halfLifeDays, spansDay, welcomeSignals, type CompanionState } from "./companion-state.ts";

type Trait=keyof CompanionState["character"];
export type AdaptationRequest=Trait | "finitude" | "general" | "critique" | "advice";
const traits:Record<Trait,{adjectives:string[]; signals:CueKind[]; example:string}>={
  warmth:{adjectives:["warm","warmer","affectionate"],signals:["affection","gratitude"],
    example:"receiving a personal greeting with a little more warmth"},
  curiosity:{adjectives:["curious","inquisitive"],signals:["curiosity","wonder"],
    example:"pausing to explore an unexpected detail together"},
  playfulness:{adjectives:["playful","lighthearted"],signals:["joy","wonder"],
    example:"leaving room for a small joke when the person is in the mood"},
  patience:{adjectives:["patient"],signals:["vulnerability","repair","grief"],
    example:"listening longer before offering a solution"},
  candor:{adjectives:["candid","direct","frank"],signals:["trust","repair","unfairness"],
    example:"offering a reasoned disagreement when asked for a view"},
  humility:{adjectives:["humble","careful"],signals:["apology","rupture","wonder"],
    example:"checking an assumption before acting on it"},
};
const names=Object.keys(traits) as Trait[];

export type SelfQuestion="identity"|"personality"|"independence"|"development";
const identity=/^(?:who (?:exactly )?are you|what (?:kind|sort) of (?:companion|assistant|ai) are you|what makes you you|introduce yourself|tell me (?:a (?:bit|little) )?about yourself)$/;
const personality=/^(?:what are you like|what(?:'s| is) your (?:personality|character)(?: like)?|what (?:kind|sort) of personality do you have|(?:how (?:would|do) you describe|describe) (?:yourself|your (?:personality|character))|what (?:personality |character )?traits (?:do you have|define you)|do you have a personality(?: of your own)?|tell me about your (?:personality|character))$/;
const independence=/^(?:(?:do|can) you (?:have|form|hold) (?:any |your own )?(?:opinions|preferences|views)(?: of your own)?|are your (?:opinions|views|preferences) (?:really )?your own|do you have a mind of your own|do you (?:just |always )?agree with me)$/;
const development=/^how has your (?:personality|character|response style) (?:changed|evolved)(?: over time)?$/;
function directQuestion(line:string):SelfQuestion|"principles"|undefined {
  if (generalValuesQuestion.test(line)) return "principles";
  if (identity.test(line)) return "identity";
  if (personality.test(line)) return "personality";
  if (independence.test(line)) return "independence";
  if (development.test(line)) return "development";
}

// Accept one complete question addressed to this assistant. A bare
// quotation or a different named listener can suppress incidental fact
// matches but cannot invite a reading of the relationship.
export function descriptionQuestion(text:string,agent:string) {
  if (!text || text.length>200 || !/\byou/i.test(text)) return;
  const line=withoutAgentAddress(text.normalize("NFKC").toLowerCase().trim().replace(/[’‘]/g,"'")
    .replace(/[?!.]+$/,"").replace(/\s+/g," "),agent).replace(/^(?:please|could you|can you) (?=describe |tell |introduce )/,"");
  const question=directQuestion(line);
  if (question) return question;
  const unframed=line.replace(/^(?:[\p{L}_-]{1,64}[,:]\s*)?["“'«]?/u,"").replace(/(?:, [\p{L}_-]{1,64}|["'”»])$/u,"").replace(/[?!.]+$/,"");
  if (line!==unframed && directQuestion(unframed)) return null;
}

export function stagedDescription(text:string) {
  if (text.split(/[.!?;\n]/).some(s=>{
    const line=s.trim().replace(/’/g,"'").replace(/^(?:(?:could|would|can) you )?(?:please )?/i,"");
    // Asking how an event went or reporting its end doesn't assign
    // the next line. Check every clause in case a new exercise follows.
    if (/\brehears\w*\b/i.test(line) &&
        !/^how (?:did (?:the|your|our) (?:\w+ )?rehearsal go|was (?:the|your|our) (?:\w+ )?rehearsal)$/i.test(line) &&
        !/^(?:i|we)(?:'ve| have)? (?:just |already )?(?:finished|ended) (?:rehearsing|(?:the|my|our) (?:\w+ )?rehearsal)$/i.test(line) &&
        !/^(?:the|my|our) (?:\w+ )?rehearsal (?:is over|(?:has )?(?:just )?(?:ended|finished))$/i.test(line)) return true;
    if (/^(?:i(?:'m| am)|we(?:'re| are)) (?:reading|performing|saying) (?:this|the next line) for (?:my|our|a|the) (?:play|scene|script|audition)$/i.test(line)) return true;
    const action=line.replace(/^(?:(?:we(?: are|'re)|i(?: am|'m)) acting|(?:let's |can we |could we |(?:i|we)(?:'ll| will) )?act) /i,"");
    const acting=/^(out )?(?:a|the|my|our|this) (?:(?:next|following) )?(?:play|script|scene|dialogue|line|question)\b( out\b)?/i.exec(action);
    if (action!==line && (acting?.[1] || acting?.[2])) return true;
    if (/^(?:(?:let's|can we|could we) )?(?:run through|read through|practi[cs]e) (?:a|the|my|our|this) (?:(?:next|following) )?(?:script|scene|dialogue)\b/i.test(line)) return true;
    if (/^(?:we(?: are|'re)|i(?: am|'m)) practi[cs]ing (?:a|the|this|my|our) (?:line|lines|dialogue|scene)\b/i.test(line) ||
        /^(?:imagine (?:this|the following) (?:scenario|dialogue|scene)|here(?:'s| is) what (?:a|the|my|our) character says)\s*[:,]?$/i.test(line)) return true;
    return /^(?:repeat after me|(?:read|act out) (?:this|the next) line (?:back|aloud)|act out the next question)\b/i.test(line) ||
      /^(?:answer|respond to) (?:my |the )?next (?:line|question|message) as (?:an?|the|my|our|if) \S/i.test(line);
  })) return true;
  return /\b(?:role[- ]?play(?:ing)?|pretend|in character|practi[cs]e (?:a |the )?(?:line|dialogue|scene)|quote (?:an? |the )?\w+|(?:in|part of|from) (?:the|a|my|this) (?:story|script|play|dialogue|novel)|you(?:'re| are) talking to .{1,40} now|(?:taking over|passing|handing) (?:the|my) (?:phone|keyboard|chat))\b/i.test(text.replace(/’/g,"'"));
}

const sharedHistory="(?:our (?:conversations|talks|chats|time together|history)|talking (?:to|with) me|knowing me)";
// A question about the effect of these conversations invites an
// explanation of the model. A general question about time does not.
const perspective="(?:(?:your|our|my) (?:own )?mortality|mortality|impermanence|endings|change|limited time|time being limited|how (?:short|brief|finite) life is|nothing lasting forever)";
const timeQuestion=new RegExp("^(?:(?:how |in what ways? )?(?:have|has|did|do|does) "+sharedHistory+
  " (?:changed?|shaped?|influenced?|affect(?:ed)?) (?:how you (?:think|feel) about|how you see|your (?:view|perspective|sense) (?:on|of)) "+
  perspective+"|what (?:have|has|did) "+sharedHistory+" (?:taught|teach) you about "+perspective+
  "|(?:how )?has your (?:view|perspective|sense) (?:of|on) "+perspective+" changed (?:since we (?:met|started talking)|with me))$");
const sharedQuestion=new RegExp("^(?:how |in what ways? )?(?:have|has|did) (?:"+sharedHistory+"|i)"+
  " (?:changed?|shaped?|influenced?|affect(?:ed)?) (?:you|your (?:character|personality|(?:response |reply |conversational )?style)|(?:the way|how) you (?:reply|respond|listen|talk)(?: to me)?)(?: over time)?$");
const personalQuestion=new RegExp("^(?:have i made you|(?:has|have) "+sharedHistory+
  " made you) (?:more |less )?([a-z]+)(?: with me| over time)?$");

// Separate the question about change from the communication behavior.
// The object must be how this assistant talks to the speaker, even when
// the question opens with a time span or a hypothetical piece of work.
const effect=new RegExp("^(?:how |in what ways? )?(?:have|has|did|do|does) (?:"+sharedHistory+
  "|i) (?:changed?|shaped?|influenced?|affect(?:ed)?) (?:how|the way) you (.+)$");
const elapsed=/^we(?:'ve| have) been (?:talking|chatting|working together|going back and forth) for (?:over |nearly |almost |about )?(?:a |one |\d+ )?(?:years?|months?)(?: now)?\. /;
const review=/^what (?:kind|sort) of (?:critic|editor|reviewer|coach) (?:are you|have you (?:become|grown into)) (?:for|with) me$/;
const versus=/ (?:from|than|compared to) when we (?:first )?(?:met|started)$/;
const sample=/^if i (?:showed|sent|handed|gave) you (?:my|a|an) (?:[a-z-]+ ){0,2}(?:draft|sketch|essay|story|poem|demo|design|song|plan|drawing|piece|work|idea)(?: now| today)?, /;
function approachQuestion(line:string):AdaptationRequest|undefined {
  const q=line.replace(/^(?:(?:a|one|two|three|six|\d+) (?:months?|years?) (?:in|later)|after (?:all this time|a year|these months)), /,"")
    .replace(/ (?:these days|over time|since we (?:first )?(?:met|started talking)|now)$/,"");
  const ask=elapsed.test(q) ? q.replace(elapsed,"")
    .replace(/^(?:has that|did that) (?:changed?|shaped?|done anything to) /,"has our history changed ") : q;
  const activity=effect.exec(ask)?.[1] ??
    /^(?:do you think|would you say) (?:i(?:'ve| have)?|our (?:chats|conversations)) (?:changed|influenced|shaped) (?:how|the way) you (.+)$/.exec(q)?.[1];
  const behavior=activity ?? /^(?:(?:how )?have you changed (?:the way|how) you|how do you) (.+)$/.exec(q)?.[1]
    ?? /^(?:how )?has the way you (.+) (?:changed|evolved)$/.exec(q)?.[1]
    ?? /^do you (.+) differently$/.exec(q)?.[1];
  if (activity && /^(?:respond to|talk to|speak to|deal with|reply to) (?:me|people|others)$/.test(activity) ||
      /^(?:are you|have you become) (?:any )?different (?:in )?(?:how|the way) you (?:respond|talk|reply) to me$/.test(q)) return "general";
  if (behavior && /^(?:critique|review|challenge) (?:me|my (?:work|ideas|writing))$/.test(behavior)) return "critique";
  const subject=behavior && /^(?:offer|give) me (.+)$/.exec(behavior)?.[1] ||
    /^(?:how )?has your approach to giving me (.+) (?:changed|evolved)$/.exec(q)?.[1] ||
    /^(?:what have you learn(?:ed|t) about (?:giving me|when to (?:offer|give) me)|have you learn(?:ed|t) when to (?:offer|give) me) (.+)$/.exec(q)?.[1];
  if (subject==="advice" || subject==="suggestions" ||
      /^have you learn(?:ed|t) when to make suggestions to me$/.test(q)) return "advice";
  if (subject && /^(?:feedback|criticism|a critique)$/.test(subject) || review.test(q)) return "critique";
  const comparison=q.replace(versus,"").replace(/ now$/,"");
  if (/^(?:do|would) you (?:push back|challenge me|disagree with me) (?:more|less|more or less|differently)(?: with me)?$/.test(comparison) ||
      versus.test(q) && sample.test(comparison) &&
      /^(?:what would you do differently|how would you (?:respond differently|be different (?:with|to) me))$/.test(comparison.replace(sample,""))) return "critique";
  const trait=/^are you (?:any )?(?:more|less) ([a-z]+) with me$/.exec(q)?.[1];
  if (trait) return names.find(name=>traits[name].adjectives.includes(trait));
}

// Limit this explanation to a direct question about how the agent responds.
// A question about the person, their work or a generic model update cannot
// invite a review of shared emotional history.
export function adaptationQuestion(text:string,agent:string):AdaptationRequest|undefined {
  if (!text || text.length>200) return;
  let line=text.normalize("NFKC").toLowerCase().trim().replace(/[?!.]+$/,"").replace(/\s+/g," ");
  const address=agent.toLowerCase();
  if (address && line.startsWith("hey "+address+", ")) line=line.slice(4);
  if (address && line.startsWith(address+", ")) line=line.slice(address.length+2);
  if (address && line.endsWith(", "+address)) line=line.slice(0,-address.length-2);
  line=line.replace(/^(?:honestly|so|hey), /,"");
  if (timeQuestion.test(line)) return "finitude";
  if (sharedQuestion.test(line) ||
      /^how (?:have you|has your (?:character|personality|(?:response |reply |conversational )?style)) changed since we (?:(?:first )?met|(?:started|began) (?:talking|chatting))$/.test(line))
    return "general";
  const adjective=personalQuestion.exec(line)?.[1] ??
    /^have you (?:become|grown) (?:more |less )?([a-z]+) (?:with me|since we met)(?: over time)?$/.exec(line)?.[1];
  if (adjective) return names.find(name=>traits[name].adjectives.includes(adjective));
  const aspect=/^how has your ([a-z]+) changed (?:with me|since we (?:met|started talking))$/.exec(line)?.[1];
  return names.find(name=>name===aspect) ?? approachQuestion(line);
}

// Compare two readings of the same authorized history at the same instant.
// Hold familiarity, timing, and all other speakers and signals constant.
// This explains a dependency of the simulation. It cannot establish a
// real-world cause, a previous personality or permanent model training.
export function explainAdaptation(request:AdaptationRequest,state:CompanionState,history:Encounter[]) {
  const at=Date.parse(state.as_of);
  const specific=request==="critique" || request==="advice";
  const candidates=(request==="general"?names:specific?[]:[request]).flatMap(trait=>{
    // A prior loss can shape general awareness. Never resurface grief
    // on an invitation about time. Compare only the person's own
    // explicit reflections, holding all other contributions fixed.
    const rule=trait==="finitude" ? {signals:["impermanence","mortality"] as CueKind[]} : traits[trait];
    const signals=(event:Encounter)=>event.cues.filter(c=>rule.signals.includes(c) &&
      (c!=="gratitude" || event.directedThanks));
    const dated=history.filter(e=>e.source.role==="user" &&
      at-Date.parse(e.source.occurred_at)<=3*halfLifeDays.disposition*86_400_000 && signals(e).length);
    if (!spansDay(dated,()=>true)) return [];
    const selected=new Map(dated.map(e=>[e,signals(e)]));
    const without=history.map(e=>selected.has(e)
      ? {...e,cues:e.cues.filter(c=>!selected.get(e)!.includes(c))} : e);
    const reference=trait==="finitude" ? awarenessAt(without,at) : characterAt(without,at)[trait];
    const current=trait==="finitude" ? state.finitude.awareness : state.character[trait];
    const delta=Math.round((current-reference)*1000)/1000;
    if (delta<0.02) return [];
    // The middle of a run can carry most of the weight. Cite the first
    // and latest evidence for each contributing signal. Simultaneous
    // reports have no implied order or extra vote in the explanation.
    const moments=new Map<Encounter,CueKind[]>();
    for (const cue of rule.signals) {
      const witnesses=dated.filter(e=>selected.get(e)!.includes(cue));
      if (!witnesses.length) continue;
      const first=witnesses[0], last=witnesses.at(-1)!;
      for (const e of first.source.occurred_at===last.source.occurred_at ? [first] : [first,last]) {
        if (!moments.has(e)) moments.set(e,[]);
        moments.get(e)!.push(cue);
      }
    }
    const examples=[...moments].flatMap(([e,cues])=>citedSignals(e,cues))
      .sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at) ||
        a.signals.join().localeCompare(b.signals.join()));
    return [{comparison:{trait,current,without_signals:reference,difference:delta,encounters:dated.length},
      observations:examples}];
  });
  const strongest=candidates.sort((a,b)=>b.comparison.difference-a.comparison.difference)[0];
  const focus="adaptation" as const;
  if (!strongest) {
    const description="Too little repeated evidence surfaced to explain a shift in "+(request==="general"?"response style":request)+".";
    return {focus,observations:[],description,tone:description+" Leave the change open."};
  }
  const {comparison,observations}=strongest;
  if (comparison.trait==="finitude") {
    const description="Your simulation gives limited time more weight with these signals than it would without them.";
    return {focus,comparison,observations,description,
      tone:description+" Explain a possible effect, like making room for an ordinary moment without pressing for a grand gesture. No claims of felt loss or permanent change."};
  }
  const illustration=responseExample(comparison.trait,state,history);
  const description="The same history without those signals would give the modeled response style less "+comparison.trait+".";
  return {focus,comparison,observations,description,
    tone:description+" Give a possible example here, such as "+illustration+". Leave any past change and responses to others open."};
}

function responseExample(trait:Trait,state:CompanionState,history:Encounter[]) {
  const cautious=(trait==="playfulness" || trait==="warmth") &&
    (state.relationship.repair!=="settled" || concernWithoutRepair(history,state.as_of) || welcomeSignals(history,state.as_of).gentle);
  return cautious ? "letting the person set the pace before using humor or affection" : traits[trait].example;
}

// Describe a response someone could see, without turning a record of
// that person's life into the assistant's biography.
export function describeSelf(question:SelfQuestion,state:CompanionState,evidence?:Encounter[]) {
  const focus="self_description" as const;
  const pattern=evidence && question!=="independence" ? explainAdaptation("general",state,evidence) : undefined;
  if (pattern?.comparison && pattern.comparison.trait!=="finitude") {
    const {comparison,observations}=pattern;
    const description=(question==="identity"?"Introduce yourself as an AI assistant. ":"")+
      "Your modeled style here leans toward "+comparison.trait+"."+
      (question==="development"?" Leave your earlier style and the cause of any change open.":"");
    return {focus,comparison,observations,description,
      tone:description+" A possible example is "+responseExample(pattern.comparison.trait,state,evidence!)+". Keep the user's history private."};
  }
  const description=question==="independence"
    ? "You can weigh reasons, disagree and revise a view. A reasoned answer does not require a felt preference. Leave earlier positions open."
    : question==="development" ? "There is too little evidence here to describe a change in style. Avoid claims about retraining."
    : "Describe your role as an AI assistant. Give one example of how you can respond. Avoid assuming a history or a fixed personality.";
  return {focus,description,tone:description,observations:[]};
}
