import { normalizeVoice } from "./companion-contract.ts";
import type { personalInquiry } from "./companion-inquiry.ts";
import { requestedRoleName } from "./companion-bindings.ts";
import { PERSONAL_FIELDS } from "./entity-model.ts";

type Inquiry=NonNullable<ReturnType<typeof personalInquiry>>;
type Fact={
  subject:string; predicate:string; object:string;
  historical?:boolean; corrections?:unknown[];
  supports:{role:string; author_id:string; excerpt?:string|null}[];
};
type Row={m:Fact; statements:string[]};
type Role={name:string; past:boolean};
type Request=
  | {kind:"home"|"work"; venue?:string}
  | {kind:"job"; person:string; venue:string}
  | {kind:"people"; roles:Role[]; names:string[]; status?:boolean};

const home=["lives_at","resides_at","residence","building_name","apartment_building"];
const work=["works_at","employed_at","workplace","work_location"];
const label=/^\p{Lu}[\p{L}\p{M}'’-]*(?: (?:of |& )?\p{Lu}[\p{L}\p{M}'’-]*){0,4}$/u;
const person=/^[\p{L}][\p{L}\p{M}'-]*(?: [\p{L}][\p{L}\p{M}'-]*){0,3}$/u;
const roleHead=/\b(?:partner|spouse|wife|husband|girlfriend|boyfriend|friend|mother|father|parent|aunt|uncle|niece|nephew|sister|brother|sibling|daughter|son|cousin|colleague|coworker|co-worker|manager|boss|supervisor|mentor|teacher|instructor|coach|tutor|doctor|dentist|neighbor|roommate|flatmate|housemate|landlord|landlady)$/;
const cleanRole=(role:string)=>role.replace(/neighbour$/,"neighbor").replace(/^current /,"");
const validRole=(role:string)=>/^[\p{L}-]+(?: [\p{L}-]+){0,3}$/u.test(role) && roleHead.test(role) &&
  !/\b(?:my|his|her|their|the|your|our|and|or|to|of|not|never|no|was|is|first|last|new|next|other)\b/.test(role);
const present=/ (?:now|again|these days|currently)$/;
const previous=/^(?:what was|who (?:was|used to be)|where was) |\b(?:former|previous|before|previously|use[sd]? to|did i)\b/;
const lead=/^(?:(?:can|could|will|would|do) you )?(?:please )?(?:remember|recall|tell me|remind me(?: of)?) /;
const article=(name:string)=>name.replace(/^the /i,"");

function placeRequest(ask:string):Request|undefined {
  const phrase=/^(?:what(?:'s| is| was) )?(?:the )?name of (.+)$/.exec(ask)?.[1]
    ?? /^what(?:'s| is| was)? (.+?)(?: is| was)? (?:called|named)$/.exec(ask)?.[1]
    ?? /^what(?:'s| is| was) (.+?)'s name$/.exec(ask)?.[1]
    ?? ask.replace(/^(?:what|which) (.+?) (?:do|did) i (?:use to )?(live in|work at)$/,"the $1 i $2");
  if (/^where (?:am|was) i employed$/.test(ask)) return {kind:"work"};
  const item=phrase.replace(/^my (?:current|previous|former) /,"my ");
  if (/^(?:my (?:apartment |residential )?building|the (?:apartment )?building (?:where i live|i live in))$/.test(item))
    return {kind:"home"};
  if (/^my (?:workplace|place of work)$/.test(item)) return {kind:"work"};
  const venue=/^the ([\p{L}-]+(?: [\p{L}-]+)?) (?:where i work|i work at)$/u.exec(item)?.[1];
  if (venue) return {kind:"work",venue:venue==="place"?undefined:venue};
}

// In an identity question the two names restrict the answers. Never
// infer either relationship from the other by elimination.
function peopleRequest(q:Inquiry,ask:string):Request|undefined {
  const toMe=/^who(?:'s| is) (.+) to me$/.exec(ask)?.[1];
  if (toMe && person.test(toMe)) return {kind:"people",names:[toMe],roles:[]};
  const check=/^(?:is (.+?)(?: still)?|do i still have (.+?) down as) (my .+|the person living (?:above|below) me)$/.exec(ask);
  if (check && !/\b(?:and|or)\b/.test(ask)) {
    const role=cleanRole(check[3].replace(/^my /,"").replace(/^the person living above me$/,"upstairs neighbor")
      .replace(/^the person living below me$/,"downstairs neighbor"));
    if (validRole(role)) return {kind:"people",roles:[{name:role,past:false}],names:[check[1]??check[2]],status:true};
  }
  // An immediate singular pronoun can reuse the recipient in this
  // message. A name from earlier dialogue never fills the role.
  if (askingName.test(ask)) {
    const recipient=/^(?:i'm|i am) (?:writing|sending|addressing) (?:an? (?:[\p{L}-]+ ){0,2}(?:card|letter|note|email) )?to my (.+)$/u.exec(q.setup);
    if (!recipient || !q.full.startsWith(q.setup+" ")) return;
    const role=cleanRole(recipient[1]);
    if (validRole(role)) return {kind:"people",roles:[{name:role,past:false}],names:[]};
    return;
  }
  return roleRequest(ask);
}

function roleRequest(ask:string):Request|undefined {
  const choice=/^which (?:one )?of (.+ and .+) is my (.+)$/.exec(ask)
    ?? /^is (.+ or .+) my (.+)$/.exec(ask);
  const [body,options]=choice ? ["who is my "+choice[2],choice[1]] : ask.split(/, (?=[^,]+ (?:or|and) [^,]+$)/);
  if (!/\b(?:my|me)\b/.test(body)) return;
  const names=options ? options.split(/ (?:and|or) /) : [];
  if (names.length && (names.length!==2 || names[0]===names[1] || !names.every(name=>person.test(name)))) return;
  const parts=body.split(/,? and (?=(?:who|which)\b)/);
  if (parts.length>2) return;
  const roles:Role[]=[];
  for (const part of parts) {
    const line=part.replace(/^what was /,"what is ").replace(/^which(?: one)?/,"who").replace(/^who(?:'s| is) the /,"who is my ")
      .replace(/^who (?:was|used to be) my /,"who is my ").replace(/ (?:before|previously)$/,"");
    const activity=/^who(?:'s| is) teaching me (?:how )?to ([a-z]+)(?: professionally)?$/.exec(line)?.[1];
    const role=activity ? activity.replace(/([^e])e$/,"$1")+"ing instructor"
      : requestedRoleName(line.replace(/\bmy (?:previous|former) /,"my "));
    if (!role || !validRole(cleanRole(role))) return;
    roles.push({name:cleanRole(role),past:previous.test(part)});
  }
  return {kind:"people",roles,names};
}

function jobRequest(ask:string):Request|undefined {
  const frame=/^what(?:'s| is) (.+?)'s (?:job|role|occupation|job title) at (.+)$/.exec(ask)
    ?? /^what does (.+?) do at (.+)$/.exec(ask);
  if (frame && person.test(frame[1]) && frame[1]!=="alex")
    return {kind:"job",person:frame[1],venue:article(frame[2])};
}

// The speaker can frame a comparison with their own task or a short
// reminder. A quote, staged scene, further instruction or other recipient
// must never supply a personal question.
const sorting=/^i(?:'m| am) (?:(?:trying|going) to )?(?:label(?:l?ing)?|sort(?:ing)?|organi[sz](?:e|ing)|match(?:ing)?) (?:my|these|the) (?:names|contacts|photos|pictures|cards)$/;
const reminder=/^i(?:'ve| have)? (?:mentioned|told you) (?:both|the two) names(?:, i think)?$/;
const askingName=/^what(?:'s| is) (?:his|her|their) name$/;

// An unsupported comparison must not fall through to a match on one
// shared name. The host passes false when personal detail is disabled.
// Ordinary single graph questions remain available independently.
export function withholdIdentity(text:string,details?:boolean) {
  if (text.length>600 || !/\b(?:who|which|is)\b/i.test(text)) return false;
  const raw=normalizeVoice(text);
  const parts=raw.replace(/[.?!]$/,"").split(/[.!?] /);
  for (const part of parts) {
    const ask=part.replace(lead,"").replace(present,"");
    if (/^who(?:'s| is) .+ to me$/.test(ask)) return parts.length>1;
    if (/^who(?:'s| is| was) my [\p{L}-]+'s /u.test(ask) && roleHead.test(cleanRole(ask))) return true;
    if (!/^(?:who(?:'s| is| was)|which(?: one)?(?:'s| is| of)|is .+ or .+ my) /.test(ask) ||
        !/\b(?:and (?:who|which)|or)\b|^which (?:one )?of .+ and .+ is my /.test(ask) ||
        !ask.split(/, | (?:and|or) /).some(p=>roleHead.test(cleanRole(p)))) continue;
    return details===false || raw.length>280 || parts.length>2 || !roleRequest(ask) ||
      parts.some(s=>s!==part && !sorting.test(s) && !reminder.test(s));
  }
  return false;
}

// A full personal question about the name of a thing is different
// from a mention of the word “name”. Preserve the original tense.
export function familiarQuestion(text:string,q:Inquiry) {
  const original=normalizeVoice(text).replace(/[.!?]+(?= |$)/g,"");
  if (text.length>280 || q.primary!==q.ask || original.replace(/^what (?:is|was) the name of /,"what's the name of ")!==q.full) return;
  const ask=(original.startsWith("what was the name of ") ? original : q.ask).replace(lead,"").replace(present,"");
  const request=placeRequest(ask) ?? jobRequest(ask) ?? peopleRequest(q,ask);
  if (!request) return;
  const past=request.kind==="people" ? request.roles.some(role=>role.past) : previous.test(original);
  const fields=request.kind==="home" ? home : request.kind==="work" ? work :
    request.kind==="people" ? request.roles.flatMap(({name})=>[name,"has "+name].map(s=>s.replaceAll(" ","_"))) : [];
  const blocked=!!q.setup && !(request.kind==="people" &&
    (askingName.test(ask) || sorting.test(q.setup) || reminder.test(q.setup)));
  return {request,past,fields,blocked,selected:new Set<Fact>()};
}

type Lookup=NonNullable<ReturnType<typeof familiarQuestion>>;
const qualification=/\b(?:not|never|no longer|wrong|instead|if|unless|fictional|imaginary|pretend|dream|secret|confidential|private|mistake|maybe|might|possibly|perhaps|unsure|kidding|joking|but|except|or)\b/;
function affirmed({m,statements}:Row) {
  return !m.corrections?.length && m.supports.length===1 && m.supports[0].role==="user" &&
    m.supports[0].author_id==="alex" && statements.length<=2 && !statements.some(line=>qualification.test(line)) &&
    !!m.supports[0].excerpt && normalizeVoice(m.supports[0].excerpt).replace(/[.!]+(?= |$)/g,"")===statements.join(" ");
}

const atHome=/^(?:(?:i|we) (?:now |currently )?(?:live|reside) at|i(?:'m| am) (?:now |officially )?(?:a tenant|living) at|my (?:apartment )?building is (?:called|named)) /;
const atWork=/^(?:i (?:now |currently )?work at|i(?:'m| am) (?:now |currently )?(?:employed|working)(?: the (?:[\p{L}-]+ ){0,2}(?:desk|counter|shift))? at|my (?:workplace|place of work) is(?: called| named)?) /u;
function place(q:Lookup,row:Row) {
  const {m,statements}=row, request=q.request;
  const value=article(normalizeVoice(m.object));
  if (request.kind==="job" || request.kind==="people" || normalizeVoice(m.subject)!=="alex" ||
      !q.fields.includes(normalizeVoice(m.predicate).replaceAll(" ","_")) || !label.test(article(m.object))) return false;
  if (request.venue && !(" "+value).endsWith(" "+request.venue)) return false;
  // A city alone cannot establish the name of a building.
  const intro=request.kind==="home" ? atHome : atWork;
  return statements.some(line=>intro.test(line) && article(line.replace(intro,"").replace(/ now$/,""))===value);
}

function employed(q:Extract<Request,{kind:"job"}>,{m,statements}:Row) {
  if (normalizeVoice(m.subject)!==q.person || !label.test(m.subject) ||
      !PERSONAL_FIELDS.occupation.includes(normalizeVoice(m.predicate).replaceAll(" ","_"))) return false;
  const value=normalizeVoice(m.object);
  const title=/^(?:an? |the )?([\p{L}-]+(?: [\p{L}-]+){0,3}) at (?:the )?(.+)$/u.exec(value);
  if (!title || title[2]!==q.venue) return false;
  return statements.some(line=>{
    if (!line.startsWith(q.person)) return false;
    const rest=line.slice(q.person.length);
    return /^(?:'s | is | works as )/.test(rest) && rest.replace(/^(?:'s | is | works as )(?:an? |the )?/,"")===value.replace(/^(?:an? |the )?/,"");
  });
}

// A name can occupy either end of the assertion. Treat an explicit
// “former” in an open assertion as a current status, never a closed
// historical record or proof of a current relationship.
function introduced({m,statements}:Row) {
  const predicate=normalizeVoice(m.predicate.replaceAll("_"," "));
  const owner=normalizeVoice(m.subject)==="alex";
  const named=predicate==="name" && /^my /i.test(m.subject);
  const descriptor=!owner && /^(?:is|relation|relationship)$/.test(predicate) && /^my /i.test(m.object);
  const name=owner || named ? m.object : m.subject;
  const role=owner ? predicate.replace(/^has /,"") : named ? normalizeVoice(m.subject).slice(3)
    : descriptor ? normalizeVoice(m.object).slice(3) : "";
  const person=normalizeVoice(name);
  if (!label.test(name) || !validRole(cleanRole(role)) || person==="alex") return;
  const words=statements.map(s=>s.replace(/ now$/,""));
  const intro="my "+role;
  const direct=words.some(line=>line===person+" is "+intro || line===person+"'s "+intro ||
    line===intro+" is "+person || line===intro+"'s name is "+person || line.startsWith(intro+" "+person+" is "));
  if (!direct) {
    // A singular pronoun may refer back to one explicitly named actor
    // in the immediately preceding sentence of the same statement.
    const first=m.supports[0].excerpt!.split(/[.!]/,1)[0];
    if (words.length!==2 || !/^(?:he|she|they)(?:'s| is|'re| are) my /.test(words[1]) ||
        words[1].replace(/^\S+(?: is| are)? /,"")!==intro ||
        !words[0].startsWith("it was "+person+" who ") ||
        !/^[\p{Ll} -]+$/u.test(first.slice(("it was "+name+" who ").length)) ||
        /\b(?:and|he|she|they|her|him|them|my|our|his|their|another)\b/.test(words[0])) return;
  }
  const former=role.startsWith("former ");
  return {m,person,former,role:cleanRole(role.replace(/^former /,""))};
}

function identify(q:Extract<Request,{kind:"people"}>,rows:Row[]) {
  const links=rows.flatMap(row=>introduced(row)??[]).filter(link=>
    (!q.names.length || q.names.includes(link.person)) && (!link.former || q.status || !q.roles.length));
  const result:typeof links=[];
  for (const {name,past} of q.roles.length ? q.roles : [{name:"",past:false}]) {
    const selected=links.filter(link=>!!link.m.historical===past && (!name || link.role===name ||
      name==="neighbor" && /^(?:upstairs|downstairs|next[- ]door) neighbor$/.test(link.role)));
    if (selected.length!==1 || result.some(link=>link.person===selected[0].person)) return [];
    result.push(selected[0]);
  }
  return result.map(link=>link.m);
}

export function familiarFacts(q:Lookup,available:Row[]) {
  const request=q.request;
  const rows=available.filter(row=>(request.kind==="people" || !!row.m.historical===q.past) && affirmed(row));
  const facts=request.kind==="people" ? identify(request,rows)
    : rows.filter(row=>request.kind==="job"? employed(request,row) : place(q,row)).map(row=>row.m);
  if (request.kind!=="people" && facts.length!==1) return [];
  for(const fact of facts) q.selected.add(fact);
  return facts;
}
