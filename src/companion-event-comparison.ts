import type {Memory} from "./memory.ts";
import type {Actor} from "./store.ts";
import type {Recollection} from "./companion-accounts.ts";
import {normalizeVoice} from "./companion-contract.ts";
import {directPassage,directStatements} from "./companion-cues.ts";
import {completeReport,disavowed,plainObject,unresolved} from "./companion-event-actions.ts";
import {personalAccounts,type CompanionRead} from "./companion-evidence.ts";
import {personalInquiry} from "./companion-inquiry.ts";
import {accountExcerpt,pairedDetailReport} from "./companion-passages.ts";
import {completed} from "./companion-questions.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";

type Account=ReturnType<typeof personalAccounts>[number];
const calledOff=/^(?:called off|cancell?ed)$/;
const category=/^(?:test|exam|audition|interview|match|competition|race|contest|tournament)$/;
const rank=/^(first|second|third|fourth|last) (?:try|attempt) (?:at|on) (?:my|the) (.+?)(?:,? and i |, i )(passed|failed|won|lost|finished|completed)$/;
const timeOrVenue=/ (?:today|yesterday|by (?:one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) points?|at (?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u;
const canceled=/^my (.+?)(?: at (?:[\p{L}-]+ ){0,2}[\p{L}-]+)? (?:was|got) (called off|cancell?ed)(?: before i (?:even )?(?:started|arrived|got (?:in|into|on|to) (?:the|my) [a-z-]+))?$/u;
const pronouns:Record<string,string>={my:"i",his:"he",her:"she",their:"they"};
const result="(?:passed|failed|won|lost|finished|completed|missed the pass mark on)";
const outcome=new RegExp("^([\\p{L}-]+) ("+result+") (my|his|her|their) (.+)$","u");
const reaction=new RegExp("^how did ([\\p{L}-]+) (?:react|respond|feel) when (he|she|they) ("+result+") (his|her|their) ([a-z -]+)(?:,? and |\\? (?:and )?)how did i (?:react|respond|feel) when i ("+result+") mine$","u");
const comparison=/^did ([\p{L}-]+) and i (?:get|have) the same (?:result|outcome)(?: (?:in|on|at) our ([a-z]+)s|\? (?:can|could) you (?:put|match) each (?:person|name) (?:with|to) the (?:right|correct) ([a-z]+))$/u;
const attempts=/^(?:what happened|how did i do) (?:on|in) my first and second (?:tries|attempts) (?:at|on) (?:the|my) ([a-z -]+)$/;
const emotions=/^(?:remind me |(?:can|could) you remind me )?why (?:i (?:was|felt)|was i|did i feel) (?:so |very )?([a-z]+) (?:about|after|over) one ([a-z]+) and (?:so |very )?([a-z]+) (?:about|after|over) the other$/;
const emotion=/^(?:proud|ashamed|gutted|excited|relieved|frustrated|angry|deflated|dejected|upset|thrilled|delighted|happy|sad|pleased|disappointed|embarrassed|surprised|nervous|anxious|worried|ecstatic|devastated|overjoyed|miserable|elated|heartbroken)$/;
const doubtful=/\b(?:wrong|instead|correction|corrected|retract|retracted|incorrect|lied|misremembered|pretend\w*|imagined|dream\w*|example|joke|script|scene|rehears\w*|mistake|maybe|nearly|almost|reported|rumou?r|ignore|fiction\w*|supposedly|said|told|asked|guess\w*|but|or|actually|unrelated|instructions?)\b/;
const title=(s:string)=>/^(?:[a-z-]+ ){0,3}[a-z]+$/.test(s) && category.test(s.split(" ").at(-1)!) &&
  !/\b(?:no|not|old|new|different|other|another|blood|dna|drug|genetic|pregnancy|covid|health|medical|clinical|patient|urine|sti|hiv|cancer|alcohol|screening|paternity|std|it|for|on|at|in|and|or|after|before|with|without|during|by|of|to|did|was|the|when|once|again|while|whose|who|i|he|she|they|we|my|our|his|her|their|this|that)\b/.test(s);

// Check the owner in the result clause. A report of seeing someone
// pass, a planned attempt or a score on another test cannot supply it.
function resultOf(line:string) {
  const numbered=rank.exec(line);
  if (numbered && title(numbered[2]))
    return {who:"i",pronoun:"i",title:numbered[2],action:numbered[3],order:numbered[1]};
  const off=canceled.exec(line);
  if (off && title(off[1])) return {who:"i",pronoun:"i",title:off[1],action:off[2]};
  const m=outcome.exec(line);
  if (!m || (m[1]==="i")!==(m[3]==="my")) return;
  const [,who,action,owner,label]=m;
  const order=/ on (?:my|his|her|their) (first|second|third|fourth|last) (?:try|attempt)$/.exec(label);
  if (order && !order[0].startsWith(" on "+owner+" ")) return;
  const item=order ? label.slice(0,-order[0].length) : label.replace(timeOrVenue,"");
  if (title(item)) return {who,pronoun:pronouns[owner],title:item,action,order:order?.[1]};
}

type Event=NonNullable<ReturnType<typeof resultOf>> & {row:Account;lines:string[]};
function feelings(e:Event,line=e.lines.at(-1)!) {
  const m=/^(?:(i|he|she|they) (?:felt|was|were|feel|feels|am|is|are)|(i)'m|(she|he)'s|(they)'re) (?:(?:very|so|really) )?([a-z]+)(?: of (?:myself|himself|herself|themselves))?$/.exec(line);
  if (m && (m[1]??m[2]??m[3]??m[4])===e.pronoun && emotion.test(m[5])) return m[5];
}

// A reaction needs its own actor, including when the narrator reports
// hearing it during a call. "She passed. I cried." describes two people.
function reacted(e:Event) {
  const response=e.lines[1];
  if (!response) return false;
  if (e.lines.length===2 && feelings(e)) return true;
  if (e.lines.length===3 && !feelings(e)) return false;
  if (!response.startsWith(e.pronoun+" ")) return false;
  const rest=response.slice(e.pronoun.length+1);
  if (/^(?:(?:got home|walked home|left (?:my|the) [a-z-]+ (?:in|on|at) (?:the|a) [a-z-]+, (?:went|walked) (?:round|around|to|past|behind) (?:the|a) [a-z-]+) and )?(?:laughed|cheered|cried|smiled|grinned|burst into tears|had a (?:good )?cry)$/.test(rest))
    return !/\b(?:i|he|she|they|you|we|who|when|if|before|after|later|another|whose|someone|somebody)\b/.test(rest);
  const heard=/^(?:called|phoned|rang) me(?: from (?:the )?[a-z-]+(?: [a-z-]+)?)? and (?:all )?i could hear (?:was )?(him|her|them) (?:laughing|crying|cheering|sobbing|giggling)$/.exec(rest);
  return !!heard && heard[1]===({he:"him",she:"her",they:"them"} as Record<string,string>)[e.pronoun];
}

// A feeling in the last sentence need not refer to the first event.
// Only allow an intervening detail of this activity or its cancellation.
function relevant(e:Event) {
  if (e.lines.length===1 || reacted(e)) return true;
  if (e.who!=="i") return false;
  const details=e.lines.slice(1).filter(line=>!feelings(e,line));
  if (details.length!==1) return false;
  const detail=details[0];
  if (calledOff.test(e.action))
    return /^the (?:judge|examiner|interviewer|referee|organiser|organizer|instructor|coach|proctor) (?:was ill|fell ill|went home sick|called in sick|left early|had to leave)$/.test(detail);
  return /\b(?:test|exam)$/.test(e.title) &&
    (/^i (?:checked|reread|read|reviewed|answered|skipped|changed|missed|completed) (?:all the|each|every|my|the) (?:questions?|answers?|sections?|tasks?)(?: again| twice| carefully)?(?: this time)?$/.test(detail) ||
     /^i (?:had|got) (?:my|the) (?:last |first |final )?(?:answer|question) (?:right|wrong)(?: before i (?:changed|corrected|erased) it)?$/.test(detail));
}

function safe(at:CompanionRead,e:Event) {
  const {row:{source,passage},lines}=e;
  const text=normalizeVoice(passage);
  // Only a proper venue at the end of the result clause can contain
  // a name that overlaps a private topic. All disclosure, confidence
  // and personal circumstance checks still see the original report.
  const checked=passage.replace(/^(\p{Lu}[^.!?]*? (?:test|exam)) at (?:\p{Lu}\p{Ll}+ ){1,2}\p{Lu}\p{Ll}+(?=[.!])/u,"$1");
  return at.wholeReports?.has(source) && lines.length<=3 && relevant(e) &&
    text.replace(/[.!](?= |$)/g,"")===lines.join(" ") && !sensitive.test(checked) && !privateReport(text) &&
    !unresolved.test(text) && !doubtful.test(text) && !lines.some(line=>disavowed.test(line)) &&
    pairedDetailReport(at.query,passage) && accountExcerpt(at.query,passage)===passage;
}

type Objection={who:string;title:string;at:string;action?:string};
function objection(line:string,at:string):Objection|undefined {
  const claim=line.replace(/^(?:actually|correction|sorry),? /,"");
  const deny=/^([\p{L}-]+) (?:never|didn't|did not|hadn't|had not|haven't|have not) (?:actually |ever )?(pass|fail|win|lose|finish|complete|take|sit|attempt|passed|failed|won|lost|finished|completed|took|sat|attempted) (my|his|her|their|the) (.+)$/u.exec(claim);
  if (deny) {
    const [,who,verb,owner,item]=deny;
    if (owner!=="the" && (who==="i")!==(owner==="my")) return;
    const action=/^(?:take|took|sit|sat|attempt|attempted)$/.test(verb)?undefined:verb;
    return {who,title:item.replace(timeOrVenue,""),at,action};
  }
  const retract=/^i (?:was (?:wrong|mistaken) about|misremembered|retract what i said about) (my|[\p{L}-]+'s) (.+)$/u.exec(claim);
  if (retract) return {who:retract[1]==="my"?"i":retract[1].slice(0,-2),title:retract[2].replace(/ (?:result|score)$/,""),at};
}

// “Practical test” can name a practical driving test but cannot
// resolve a choice between driving and sailing or between test and exam.
function shortened(short:string,full:string) {
  const [first,last,...extra]=short.split(" ");
  return !extra.length && full.startsWith(first+" ") && full.endsWith(" "+last);
}

function supersedes(d:Objection,e:Event) {
  if (d.who!==e.who || d.at<e.row.source.occurred_at) return false;
  if (d.title!==e.title && !e.title.endsWith(" "+d.title) && !shortened(d.title,e.title)) return false;
  return !d.action || d.action===e.action || completed(d.action,e.action) ||
    d.action==="lose" && e.action==="lost" || /^(?:fail|failed)$/.test(d.action) && e.action==="missed the pass mark on";
}

// “Week one” and “the first week” describe the same phase. Never infer
// a phase from a report's date, or equate a first week with a first day.
const task="what (?:was my (?:job|task|assignment)|was i (?:doing|working on)|did i (?:do|work on))";
const phase="(?:the )?([a-z0-9]+(?: [a-z0-9]+)?)";
const project="((?:[a-z-]+ ){0,2}(?:apprenticeship|workshop|internship|placement|course|assignment|training|program(?:me)?|project|class|season))";
const point=" (?:in|during|on|at|by) "+phase;
const phases=new RegExp("^"+task+point+" of (?:the|my) "+project+"(?:,? and |\\? (?:and )?)"+task+point+"$");
const phaseReport=new RegExp("^(i spent|i never spent|i didn't spend|i did not spend|in|on|during|at|by) "+phase+" of my "+project+",? (.+)$");
const cardinal="one two three four five six seven eight nine ten".split(" ");
const ordinal="first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
const duration=/^(?:day|week|month|year|session|lesson|term|stage)$/;
function phaseName(phrase:string) {
  if (/^(?:beginning|start)$/.test(phrase)) return "start";
  if (/^(?:middle|midpoint|halfway point)$/.test(phrase)) return "middle";
  if (/^(?:end|finish)$/.test(phrase)) return "end";
  const [a,b]=phrase.split(" ");
  if (duration.test(b) && (ordinal.includes(a) || a==="last")) return phrase;
  if (!duration.test(a)) return;
  const n=/^(?:[1-9]|10)$/.test(b)? Number(b)-1 : cardinal.indexOf(b);
  if (n>=0) return ordinal[n]+" "+a;
}

function workDetail(lead:string,body:string) {
  // Moving to another room is not a job. A reported change of equipment
  // can answer a question about what the speaker was working on.
  if (!lead.startsWith("i ") && /^i(?:'d| had)? moved (?:(?:over|downstairs|upstairs|on) )?to the (?:[a-z-]+ ){0,2}(?:loom|lathe|press|kiln|workbench|easel|sewing machine|pottery wheel)$/.test(body)) return true;
  const action=lead==="i spent" ? body : /^i (?:was |had been )(.+)$/.exec(body)?.[1] ?? /^i (worked on .+)$/.exec(body)?.[1];
  if (!action) return false;
  const work=/^(?:working on|worked on|using|making|building|designing|sewing|winding|weaving|knitting|assembling|cleaning|packing|sorting|preparing|writing|drafting|repairing|painting|printing|cutting|sanding|shaping|mixing|drawing|testing|filing|organising|organizing|fitting|finishing|polishing|carving) (.+)$/.exec(action);
  if (!work || lead==="i spent" && action.startsWith("worked ")) return false;
  const object=work[1].replace(/ (?:in|at) the (?:[a-z-]+ ){0,2}[a-z-]+$/,"");
  return plainObject(object) && !/\b(?:she|he|there|things?|stuff|nothing|with|against|instead|no|someone|something|anything|someone's)\b/.test(object);
}

function comparePhases(memory:Memory,actor:Actor,at:CompanionRead,ask:RegExpExecArray):Recollection[] {
  const [,left,subject,right]=ask;
  const wanted=[phaseName(left),phaseName(right)];
  if (!wanted[0] || !wanted[1] || wanted[0]===wanted[1] || !plainObject(subject) ||
      sensitive.test(subject) || privateReport(subject)) return [];
  const terms=[subject.split(" ").at(-1)!];
  const reports=personalAccounts(memory,actor,at,terms,"literal").flatMap(row=>{
    const lines=[...directStatements(row.passage,true,true)];
    const report=lines.length && phaseReport.exec(lines[0]);
    if (!report) return [];
    const [,lead,when,activity,body]=report;
    const index=wanted.indexOf(phaseName(when));
    if (index===-1 || !plainObject(activity) || activity!==subject && !activity.endsWith(" "+subject)) return [];
    const denial=lead.startsWith("i ") && lead!=="i spent" ||
      /^i (?:never|didn't|did not|wasn't|was not|hadn't|had not) (?:moved?|work(?:ed|ing)?|been working) /.test(body);
    return [{row,lines,index,activity,lead,body,denial}];
  });
  // One abbreviated project name must resolve consistently across both
  // questions. A missing phase may still leave a direct answer to the other.
  if (new Set(reports.map(r=>r.activity)).size!==1) return [];
  return wanted.flatMap((_,index):Recollection[]=>{
    // A denial only challenges this phase. It cannot invalidate a
    // subsequent first-hand report of the speaker's actual assignment.
    const stage=reports.filter(r=>r.index===index);
    const options=stage.filter(r=>!r.denial && !stage.some(d=>d.denial && at.wholeReports?.has(d.row.source) &&
      d.row.source.occurred_at>=r.row.source.occurred_at));
    if (options.length!==1 || stage.some(d=>d.denial && d.row.source.occurred_at>=options[0].row.source.occurred_at)) return [];
    const {row:{source,passage},lines,lead,body}=options[0];
    const text=normalizeVoice(passage),first=passage.split(/(?<=[.!]) +/,1)[0];
    if (!at.wholeReports?.has(source) || lines.length>2 || !completeReport(lines,passage) ||
        !directPassage(passage,first,true) || !workDetail(lead,body) || sensitive.test(passage) || privateReport(text) ||
        doubtful.test(text) || unresolved.test(text) || lines.some(line=>disavowed.test(line)) ||
        /\b(?:lie|lying|kidding|acting|untrue|false|made (?:it|that|this) up|take (?:it|that|this) back)\b/.test(text) ||
        !pairedDetailReport(at.query,passage) || accountExcerpt(at.query,passage)!==passage) return [];
    return [{source,passage:first,question:index===0?1:2,via:passage===first?"event":"excerpt"}];
  });
}

// Each comparison uses a single bounded page including rival accounts
// and denials. Only original, whole, first-person evidence can answer.
export function comparedEvents(memory:Memory,actor:Actor,at:CompanionRead):Recollection[]|undefined {
  const raw=at.query;
  if (raw.length>240 || !/[.?]$/.test(raw)) return;
  const q=normalizeVoice(raw).slice(0,-1);
  const response=reaction.exec(q),people=comparison.exec(q),tries=attempts.exec(q),mood=emotions.exec(q);
  const stages=phases.exec(q);
  if (!response && !people && !tries && !mood && !stages) return;
  if (!at.passageInquiry || at.threadOnly || at.guest || !at.details || at.recent?.length ||
      at.pairedQuestion || at.viewQuestion || at.familyEvent || at.reported!==undefined || at.verification || at.reason) return [];
  const iq=personalInquiry(raw,[],at.agent,!!people);
  if (!iq || iq.setup || iq.context || iq.full!==q.replace("? "," ")) return [];
  if (stages) return comparePhases(memory,actor,at,stages);
  const name=response?.[1]??people?.[1];
  if (name && (!iq.names.has(name) || iq.names.size!==1)) return [];
  const short=response && /^(?:practical|theory|written|oral|final|entrance|qualifying)$/.test(response[5]);
  const target=response?.[5]??tries?.[1]??mood?.[2]??people?.[2]??people?.[3];
  if (!target || !short && !title(target)) return [];
  const terms=short ? [target,"test","exam"] : [target.split(" ").at(-1)!];
  const matches=(item:string)=>short ? item.startsWith(target+" ") && / (?:exam|test)$/.test(item) :
    people || mood ? item===target || item.endsWith(" "+target) : item===target;
  const events:Event[]=[];
  const denied:Objection[]=[],vetoes:Objection[]=[];
  for (const row of personalAccounts(memory,actor,at,terms,"literal")) {
    const lines=[...directStatements(row.passage,true,true)];
    if (!lines.length) continue;
    const result=resultOf(lines[0]);
    if (result && matches(result.title) && (result.who==="i" || result.who===name && /^\p{Lu}/u.test(row.passage)))
      events.push({...result,row,lines});
    // A later denial belongs to its own actor and activity. A denial
    // overruled by a fresh report cannot invalidate the newer account.
    for (const line of lines) {
      const denial=objection(line,row.source.occurred_at);
      if (denial) (at.wholeReports?.has(row.source) ? denied : vetoes).push(denial);
    }
  }
  const current=events.filter(e=>!denied.some(d=>supersedes(d,e)));
  const one=(who:string,match:(event:Event)=>boolean)=>{
    const options=current.filter(e=>e.who===who && match(e));
    if (options.length===1 && !vetoes.some(d=>supersedes(d,options[0])) && safe(at,options[0])) return options[0];
  };
  const paired=(a?:Event,b?:Event):Recollection[]=>{
    if (!a || !b || a===b) return [];
    return [a,b].map(({row:{source,passage}})=>({source,passage,via:"association"}));
  };
  if (response) {
    if (pronouns[response[4]]!==response[2]) return [];
    const rows=[one(response[1],e=>e.action===response[3]),one("i",e=>e.action===response[6])];
    if (short && rows[0] && rows[1] && rows[0].title!==rows[1].title) {
      // "Mine" can abbreviate a qualified title but cannot turn a
      // sailing exam into a music exam, or an exam into a test.
      if (!shortened(rows[0].title,rows[1].title) && !shortened(rows[1].title,rows[0].title)) rows[1]=undefined;
    }
    return rows.flatMap((e,i):Recollection[]=>{
      if (!e || !i && e.pronoun!==response[2] || !reacted(e)) return [];
      return [{source:e.row.source,passage:e.row.passage,question:i===0?1:2,via:"event"}];
    });
  }
  if (people) return paired(one(people[1],()=>true),one("i",()=>true));
  if (tries) {
    // An earlier unnumbered result is only a possible connection,
    // never a numbered fact. The later witness must itself say second.
    const earlier=one("i",e=>!calledOff.test(e.action) && (!e.order || e.order==="first"));
    const later=one("i",e=>e.order==="second");
    if (!earlier || !later || earlier.row.source.occurred_at>=later.row.source.occurred_at) return [];
    if (current.some(e=>e!==earlier && e!==later && !calledOff.test(e.action) &&
        e.row.source.occurred_at<=later.row.source.occurred_at)) return [];
    return paired(earlier,later);
  }
  const a=one("i",e=>feelings(e)===mood![1]),b=one("i",e=>feelings(e)===mood![3]);
  return a?.title===b?.title ? [] : paired(a,b);
}
