import {relation} from "./companion-bindings.ts";
import {normalizeVoice} from "./companion-contract.ts";
import {directStatements} from "./companion-cues.ts";
import {completeReport,disavowed,imaginedIncident,nextAction,timeShift,unresolved,unspecified,words} from "./companion-event-actions.ts";
import {requestedIncidentDetails} from "./companion-disclosure.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";
import {performedHandoff} from "./companion-transfer-detail.ts";
import {calendarParticipant} from "./companion-incident-time.ts";

// A question with one participant missing has two distinct shapes.
// "Who did I call?" puts a name after the action. "Who taught me?"
// puts it before. Swap the speakers only for reciprocal descriptions.
type Form={left:string; right:string; denied:boolean; nobodyOnly?:boolean};
type Claim={person:string; denied:boolean};
const contact=/^who did (i|we) (call|phone|ring|text|message|email)(?=$| (?:first|last|about|to|from|for|when|while|after|before|at|during|on|in)\b)/;
const incoming=/^who (called|phoned|rang|texted|messaged|emailed) (me|us)\b/;
const message=/^who (got|received) (my|our) (message|voicemail|text|email)\b/;
const lesson=/^who (showed|taught) (me|us) (how to |to |(?=the |an? ))/;
const exchange=/^who (took over (?:the (?:[\p{L}-]+ ){1,4})?(?:from|for)|(?:switched|swapped|traded) (?:places|seats|shifts) with|filled in for|covered for) (me|us)\b/u;
const duty=/^who (took over|covered|took) (my|our) (?=(?:[\p{L}-]+ ){0,3}(?:shift|watch|round|duties|place|spot|post|role)\b)/u;
const beside=/^who (sat|stood|was sitting|was standing|was) (?:right )?(?:next to|beside|alongside) (me|us)\b/;
const side=/^who (sat|stood|was sitting|was standing|was) on (my|our) (left|right)\b/;
const joined=/^who ((?:came|went) (?:along )?with|accompanied|joined|(?:walked|rode|ran|drove) (?:home )?with) (me|us)\b/;
const along=/^who (came along) (?=when (i|we) )/;
const together=/^who did (i|we) ((?:sit|stand) (?:right )?(?:beside|next to|alongside)|(?:go|come) (?:along )?with|(?:swap|switch|trade) (?:places|seats|shifts) with|take along)\b/;
const trip=/^who did (i|we) ((?:walk|ride|run|drive) (?:(?:home|to (?:the |my |our )?(?:[\p{L}-]+ ){0,3}[\p{L}-]+) )?with|go [\p{L}-]+ing with)\b/u;
const recipient=/^who did (i|we) (leave (?:a|the) (?:voicemail|message|note) for|learn (?:how )?to (?:[\p{L}'-]+ ){1,7}from)\b/u;
const past:Record<string,string>={call:"called",phone:"phoned",ring:"rang",text:"texted",message:"messaged",email:"emailed",
  show:"showed",teach:"taught",take:"took",switch:"switched",swap:"swapped",fill:"filled",cover:"covered",
  sit:"sat",stand:"stood",go:"went",come:"came",accompany:"accompanied",join:"joined",trade:"traded",
  walk:"walked",ride:"rode",run:"ran",drive:"drove",leave:"left",learn:"learned",get:"got",receive:"received"};
const baseForm=Object.fromEntries(Object.entries(past).map(([base,word])=>[word,base]));
const role=/^(?:teacher|tutor|instructor|guide|coach|trainer|classmate|teammate|roommate|flatmate|boss|manager|supervisor|volunteer|driver|conductor|passenger|nurse|doctor|medic|guard|usher|librarian|plumber|electrician|mechanic|beekeeper|artist|student|assistant|clerk|cashier|worker|colleague|partner|organizer|organiser|mentor|chef|baker|waiter|waitress|passer-by)$/;
const name=/^\p{Lu}[\p{Ll}\p{M}'-]+(?: \p{Lu}[\p{Ll}\p{M}'-]+)?$/u;
function participant(original:string) {
  const value=original.toLowerCase();
  if (!/^[\p{L}\p{M}'-]+(?: [\p{L}\p{M}'-]+){0,4}$/u.test(original) ||
      /'s\b/.test(value) || unspecified.test(value) || unresolved.test(value) ||
      /\b(?:he|she|they|him|her|them|his|their|it|us|we|me|i|you|this|anybody|everyone|something|no|one|who|then|later|unknown|stranger|person|people|other|and|or|but|from|in|out|at|for|to|by|that|there|next|first|last|when|while|nearly|almost|only|else|instead|back|someone|some|if|about)\b/.test(value)) return false;
  if (name.test(original) && !/^(?:my|our|the|an?|yesterday|today|before|after|during|on|with|nobody|another)\b/.test(value)) return true;
  const tokens=value.split(" ");
  // Keep a title and its modifiers together. A second noun phrase
  // ("my sister saw the nurse") cannot stand in for one participant.
  if (!/^(?:my|our|the|an?) /.test(value) ||
      /\b(?:my|our|the|an?|of|with|on|before|after|during|as|was|were|is|said|saw|told|watched|noticed|called)\b/.test(tokens.slice(1).join(" "))) return false;
  const head=tokens.at(-1)!;
  if (relation.test(head) || role.test(head)) return true;
  const title=tokens.at(-2)!;
  return (relation.test(title) || role.test(title)) && name.test(original.split(" ").at(-1)!);
}

// The recipient of a call cannot be its caller. A seat beside
// somebody, on the other hand, can be described from either side.
function forms(q:string) {
  q=q.replace(/^who was it (?:(?:that|who) )?/,"who ")
    .replace(/^who (i|we) ((?:first |last )?)([a-z]+)\b/,(word,actor,order,verb)=>
      Object.hasOwn(baseForm,verb) ? "who did "+actor+" "+order+baseForm[verb] : word)
    .replace(/^who (was i|were we) (sitting|standing)\b/,(_,actor,verb)=>
      "who did "+actor.split(" ")[1]+" "+(verb==="sitting"?"sit":"stand"))
    .replace(/^who did (i|we) (first|last) (call|phone|ring|text|message|email)\b/,"who did $1 $3 $2")
    .replace(/^who (first|last) (called|phoned|rang|texted|messaged|emailed) (me|us)\b/,"who $2 $3 $1");
  const kind=[contact,incoming,message,lesson,exchange,duty,beside,side,joined,together,trip,along,recipient].find(re=>re.test(q));
  if (!kind) return;
  const request=kind.exec(q)!;
  const reverse=request[0].startsWith("who did ");
  const person=reverse?request[1]:request[2];
  const singular=/^(?:i|me|my)$/.test(person);
  const subject=singular?"i":"we",object=singular?"me":"us";
  const action=reverse?request[2]:request[1];
  const [verb,...parts]=action.split(" ");
  const base=baseForm[verb]??verb;
  const result:Form[]=[],terms=new Set<string>();
  const remainder=q.slice(request[0].length).trim();
  const order=kind===contact || kind===incoming ? /^(first|last)(?=$| (?:about|to|from|for|when|while|after|before|at|during|on|in) )/.exec(remainder)?.[1] : undefined;
  const tail=order ? remainder.slice(order.length).trim() : remainder;
  const add=(before:boolean,base:string,rest="",after="")=>{
    const form=(verb:string,denied=false,mark=order,nobodyOnly=false)=>{
      const phrase=[verb,rest].filter(Boolean).join(" ");
      const left=before?"":subject+" "+phrase+" ";
      const right=[before?phrase:"",after,mark].filter(Boolean).join(" ");
      result.push({left,right:right?" "+right:"",denied,nobodyOnly});
    };
    const aux=before || singular?"was":"were";
    if (base==="be" || base==="sit" || base==="stand") {
      const activity=base==="sit"?"sitting":base==="stand"?"standing":"";
      const suffix=activity?" "+activity:"";
      terms.add(activity || rest);
      form(aux+suffix);
      form(aux+" not"+suffix,true);
      form(aux+"n't"+suffix,true);
      if (!activity) return;
    }
    terms.add(base);
    terms.add(past[base]);
    form(past[base]);
    // Denying the contact altogether rules out any place in the
    // sequence. Denying a different place does not.
    for (const denial of ["never "+past[base],"didn't "+base,"did not "+base]) {
      form(denial,true);
      if (order) form(denial,true,"");
    }
    if (order) {
      // "Nobody called" also rules out a first or last caller.
      // An unordered positive report cannot establish that rank.
      if (before) form(past[base],false,"",true);
      form(order+" "+past[base],false,"");
      form("didn't "+order+" "+base,true,"");
      form("did not "+order+" "+base,true,"");
    }
  };
  const reciprocal=(word:string,link:string)=>{
    add(true,word,link+" "+object);
    add(false,word,link);
  };
  if (kind===contact || kind===incoming) {
    for (const word of /^(?:call|phone|ring)$/.test(base)?["call","phone","ring"]:[base])
      add(!reverse,word,reverse?"":object);
  } else if (kind===message) {
    for (const word of ["get","receive"]) add(true,word,person+" "+request[3]);
  } else if (kind===lesson) {
    if (!request[3]) add(true,base,object);
    else {
      add(true,base,object+" how to");
      if (base==="teach") add(true,base,object+" to");
    }
  } else if (kind===beside || kind===side || base==="sit" || base==="stand") {
    const positions=action==="was"?["sit","stand","be"]:[/\b(?:sat|sit|sitting)\b/.test(action)?"sit":"stand"];
    for (const word of positions) {
      if (kind===side) add(true,word,"on "+person+" "+request[3]);
      else for (const link of ["beside","next to","right next to","right beside","alongside"]) reciprocal(word,link);
    }
  } else if (/^(?:swap|switch|trade)$/.test(base)) {
    for (const word of ["swap","switch","trade"]) reciprocal(word,parts.join(" "));
  } else if (kind===duty || kind===exchange) {
    add(true,base,[...parts,person].join(" "));
  } else if (kind===recipient || base==="drive") {
    // Driving with a passenger does not make the passenger the driver.
    const link=parts.join(" ");
    add(!reverse,base,reverse?link:link+" "+object);
  } else if (kind===along) {
    add(true,base,"along");
  } else if (base==="take") {
    add(false,base,"","along");
  } else if ((base==="go" || base==="come" || base==="accompany") && !parts[0]?.endsWith("ing")) {
    for (const word of ["go","come"]) {
      reciprocal(word,"with");
      reciprocal(word,"along with");
    }
    add(true,"accompany",object);
  } else if (base==="join") {
    add(true,base,object);
  } else {
    reciprocal(base,parts.join(" "));
  }
  return {options:result,terms:[...terms],tail,kind};
}

const scope=/^(?:when|while|after|before|during|at|in|on|near|outside|by) /;
const correction=/^(?:(?:actually|correction),? |no, )/;
const withdrawn=/^(?:(?:i was|we were) (?:mistaken|wrong)|(?:i|we) (?:got (?:it|that) wrong|misremembered|retract that|take (?:it|that) back)|(?:that|it) (?:never happened|was (?:a mistake|a lie|false|incorrect)))$/;
const unsupported=/\b(?:actually|correction|(?:i|we) meant|(?:sorry|no|wait)(?=,)|claimed|reportedly|nearly|almost|supposedly|heard|misremembered|retracted|take (?:it|that) back|mistake|joking|lied|dream|dreamed|dreamt|pretended|imagined|made (?:it|that) up|going to say|or|but|instead)\b/;
const staged=/\b(?:script|scene|rehears\w*|fiction|in character|role[- ]?play\w*|(?:assigned|repeating|reciting|reading) (?:my |our |a |the )?lines?|(?:asked|told) to say (?:this|that|it)|(?:was|were) (?:only |just )?(?:acting|(?:doing )?a (?:translation|joke|drill)|my (?:role|line)))\b/;

// Occasions can lead or follow the action. Never match one by
// combining the tail of a different action with an unqualified name.
function placements(tail:string,lead:string) {
  const places=[{start:lead,end:tail}];
  if (lead) places.push({start:"",end:[tail,lead].filter(Boolean).join(" ")});
  else for (const match of tail.matchAll(/(?:^| )(?=(?:when|while|after|before|during|at|in|on|near|outside|by) )/g)) {
    const left=tail.slice(0,match.index),right=tail.slice(match.index).trim();
    places.push({start:right,end:left});
    if (scope.test(left) && /^(?:when|while|after|before) /.test(right)) places.push({start:left,end:right});
  }
  return places;
}

function sameOccasion(next:string,end:string) {
  // Only an immediate shared reaction can connect a seating report
  // to the following sentence. "We both left" is another event.
  if (!end.startsWith("when ") || !next.startsWith("we both ") || !next.endsWith(" "+end)) return false;
  const reaction=next.slice("we both ".length,-end.length-1);
  if (timeShift(reaction)) return false;
  return /^(?:laughed|cried|cheered|clapped|smiled|gasped|flinched|jumped|stumbled|ducked|screamed|froze|applauded)$/.test(reaction) ||
    /^got (?:tangled|caught|wrapped|soaked|splashed|covered)(?: up)?(?: (?:in|with) [a-z-]+)?$/.test(reaction);
}

// An incidental detail may follow the complete requested phrase.
// Never strip an extra participant, a task's object, a requested
// qualifier, or a qualification that limits the scope of a denial.
function supplementary(text:string,kind:RegExp) {
  if (unresolved.test(text)) return text;
  if (kind===contact || kind===incoming)
    return text.replace(/ (?:from (?:the|my|our|an?) (?:[\p{L}-]+ ){0,2}[\p{L}-]+|to [a-z]+ (?:my|our) (?:[\p{L}-]+ ){0,2}[\p{L}-]+|as soon as (?:i|we) (?:got|came|went|returned|arrived)(?: [a-z]+){0,2}|on (?:my|our) way (?:home|out|back))$/u,"");
  if (kind===lesson)
    return text.replace(/ (?:by (?:hand|ear|sight)|(?:at|in|on) (?:the|my|our|an?) (?:[\p{L}-]+ ){0,2}[\p{L}-]+(?: (?:near|by) (?:the|my|our) [\p{L}-]+)?)$/u,"");
  if (kind===exchange || kind===duty) return text.replace(/ (?:just|right) (?:before|after) (?:the )?[\p{L}-]+$/u,"");
  if (kind===joined || kind===together || kind===trip) return text.replace(/ for (?:myself|ourselves)$/,"");
  return text;
}

function eventLines(lines:readonly string[],i:number,start:string,end:string,kind:RegExp,original:string,terms:string[]) {
  let text=i===0?lines[i].replace(correction,""):lines[i];
  if (kind===lesson) text=text.replace(/^(?:i|we) (?:(?:still )?(?:remember|recall) the (?:time|day|morning|afternoon|evening|night)(?: when)?|(?:finally )?(?:understood|got|mastered) (?:the [a-z]+ of )?it when) /,"");
  if (start) {
    if (text.startsWith(start+" ") || text.startsWith(start+", ")) text=text.slice(start.length).replace(/^,? /,"");
    else if (!start.startsWith("when ") || lines[i-1]!==start.slice(5)) return;
  }
  const offset=lines[i].length-text.length;
  // "I called Sue and Jo" has two participants. Only strip an
  // independent continuation after the action is already complete.
  const joined=/,? and (?:then )?([a-z]+)\b/.exec(text);
  if (joined) {
    const verb=joined[1];
    const position=offset+joined.index+joined[0].length-verb.length;
    if (!nextAction(verb) || original[position]!==verb[0] || words(text.slice(joined.index)).some(w=>terms.includes(w))) return;
    text=text.slice(0,joined.index);
  }
  if (!end || !text.endsWith(" "+end)) text=supplementary(text,kind);
  if (end) {
    if (text.endsWith(" "+end)) text=text.slice(0,-end.length-1);
    else {
      const occasion=/^(?:(.+) )?(when .+)$/.exec(end);
      if (joined || !(terms.includes("sit") || terms.includes("stand")) ||
          !occasion || !sameOccasion(lines[i+1]??"",occasion[2])) return;
      if (occasion[1]) {
        if (!text.endsWith(" "+occasion[1])) return;
        text=text.slice(0,-occasion[1].length-1);
      }
    }
  }
  return {text,offset};
}

function evidence(text:string,original:string,{left,right,denied,nobodyOnly}:Form):Claim|undefined {
  if (!text.startsWith(left) || !text.endsWith(right)) return;
  const target=original.slice(left.length,text.length-right.length);
  if (denied ? /^(?:anyone|anybody)$/i.test(target) : /^(?:nobody|no one)$/i.test(target)) return {person:"",denied:true};
  if (!nobodyOnly && participant(target)) return {person:target.toLowerCase(),denied};
}

export function participantInquiry(query:string) {
  if (query.length<=240 && /\bwho\s/i.test(query) && query.endsWith("?")) return personQuestion(normalizeVoice(query).slice(0,-1));
}

// Tied denials apply within a message as well as across reports.
// A different participant's surviving claim remains a conflict.
function unique<T extends Claim>(claims:T[],date:(c:T)=>string) {
  const live=claims.filter(c=>!c.denied && !claims.some(d=>d.denied &&
    (!d.person || d.person===c.person) && date(d)>=date(c)));
  if (!live.length || live.some(c=>c.person!==live[0].person)) return;
  return live.reduce((a,b)=>date(a)>date(b)?a:b);
}

// Use the same condition for ordinary selection and passage comparison.
// Every affirmative report needs one unambiguous identified participant.
export function personQuestion(ask:string) {
  if (ask.length>220 || !ask.includes("who ") || /[.?!;:"]|\b(?:and|or|if|instead|except|never|not)\b/.test(ask) ||
      calendarParticipant(ask)) return;
  const clean=ask.replace(/^(?:(?:do|can|could) you )?(?:remember|recall|remind me) /,"");
  const front=scope.test(clean) && /^([^,]+), (who .+)$/.exec(clean);
  const action=forms(front?front[2]:clean);
  if (!action) return;
  const {options,terms,tail,kind}=action;
  const lead=front?front[1]:"";
  const places=placements(tail,lead);
  // A call outside a rehearsal can be real. Ignore only the exact
  // before/after phrase supplied in the question when checking for
  // performance instructions. Keep it for the occasion match below.
  const occasion=clean.match(/\b(?:before|after) (?:the|my|our) rehearsal\b/)?.[0];
  const reports=(lines:readonly string[],passage:string)=>{
    if (!completeReport(lines,passage) || imaginedIncident(normalizeVoice(passage))) return [];
    const retract=lines.length===2 && withdrawn.test(lines[1]);
    if (retract) lines=lines.slice(0,1);
    if (lines.some((s,i)=>unsupported.test(i===0?s.replace(correction,""):s) || disavowed.test(s) ||
        staged.test(occasion ? s.replace(occasion,"") : s) || performedHandoff(s))) return [];
    const original=passage.normalize("NFKC").replace(/[‘’]/g,"'").replace(/\s+/g," ").trim().split(". ");
    const found:Claim[]=[];
    const denialOnly=lines[0]?.startsWith("no, ");
    for (let i=0;i<lines.length;i++) {
      let denial=false;
      // An absolute denial of contact needs no date. Match the
      // entire statement without stripping any other occasion.
      const absolute=(kind===contact || kind===incoming) && /\bnever\b/.test(lines[i]);
      for (const {start,end} of absolute ? [{start:"",end:""},...places] : places) {
        const stripped=i===0 ? lines[i].replace(correction,"") : lines[i];
        const event=absolute && !start && !end ? {text:stripped,offset:lines[i].length-stripped.length} :
          eventLines(lines,i,start,end,kind,original[i],terms);
        if (!event) continue;
        const {text,offset}=event;
        const source=original[i].slice(offset,offset+text.length);
        if (source.toLowerCase()!==text) continue;
        for (const form of options) {
          const match=evidence(text,source,form);
          if (match?.denied) denial=true;
          if (match && (!denialOnly || match.denied) &&
              !found.some(x=>x.person===match.person && x.denied===match.denied)) found.push(match);
        }
      }
      if (!denial && unresolved.test(lines[i])) return [];
    }
    return retract ? found.filter(c=>!c.denied).map(c=>({...c,denied:true})) : found;
  };
  // The selected witness may include a second sentence. A participant
  // question is no invitation to display someone's private details.
  // Check after conflict resolution so a hidden rival cannot elect a
  // different person by elimination.
  const display=(passage:string)=>{
    const text=normalizeVoice(passage);
    if (!requestedIncidentDetails(ask,passage)) return false;
    // Exclude only the stated setting and object. An invited
    // condition ("after my sister had surgery") or email remains
    // subject to the complete actor and setting check above.
    const rest=[lead,tail].reduce((s,phrase)=>phrase ? s.replace(phrase,"") : s,text);
    const incidental=kind===message ? rest.replace(/\b(?:got|received) (?:my|our) email\b/,"") : rest;
    return !privateReport(incidental) && !sensitive.test(incidental);
  };
  return {ask,terms,
    // Selection has checked the entire account, including disavowals.
    // A sentence about the caller or their conversation can contain a
    // separate disclosure. Retain a short logistical continuation only.
    excerpt(passage:string) {
      const sentences=passage.split(/(?<=[.!])\s+/);
      if (sentences.length<2) return;
      const answers=sentences.filter(s=>unique(reports([...directStatements(s,true,true)],s),()=>"") && display(s));
      if (answers.length!==1) return;
      if (sentences.length===2 && answers[0]===sentences[0] &&
          /^(?:We (?:arranged|agreed|planned) to (?:meet|gather) (?:by|near|at)|(?:I|We) (?:brought|took|carried) home) (?:the|a|an|some) (?:[a-z-]+ ){0,2}[a-z-]+[.!]?$/.test(sentences[1])) return;
      return answers[0];
    },
    matches(lines:readonly string[],passage:string) {
      return display(passage) && !!unique(reports(lines,passage),()=>"");
    },
    select<T extends {source:{occurred_at:string};passage:string}>(rows:T[],independent:(row:T)=>boolean) {
      const claims=rows.flatMap(row=>reports([...directStatements(row.passage,true,true)],row.passage)
        .map(claim=>({...claim,row})));
      const date=(c:typeof claims[number])=>c.row.source.occurred_at;
      const row=unique(claims,date)?.row;
      if (!row || !independent(row) || !display(row.passage)) return;
      // A dependent denial can veto a statement, but cannot clear a
      // competing statement to make another participant the winner.
      if (unique(claims.filter(c=>!c.denied || independent(c.row)),date)?.row===row) return row;
    },
  };
}
