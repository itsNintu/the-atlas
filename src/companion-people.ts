import { normalizeVoice } from "./companion-contract.ts";
import { directSentences } from "./companion-cues.ts";
import { PERSONAL_FIELDS, normalizedPredicate } from "./entity-model.ts";

const surname=/\b(?:surnames?|(?:last|family|full) names?)\b/i;
const work=/\b(?:workplaces?|places? of work|job titles?|jobs?|occupations?|professions?|roles?|employers?|works?)\b/i;
const group=/\b(?:both|each|two|three|every|their|those|these|them|they|(?:that|this) (?:person|one)|people|named|called)\b/i;
const name=/^(?=.{2,40}$)\p{Lu}[\p{L}\p{M}]*(?:['-][\p{L}\p{M}]+)?$/u;
const contacts="(?:contacts? list|contacts?|list of contacts|address book|phone book)";
const setup=new RegExp("^(?:(?:i'm|i am|we're|we are) (?:starting|making|filling (?:in|out)|putting together|organi[zs]ing|updating) (?:a |an |my |our )?"+contacts+"[.,] |for (?:my|our) "+contacts+",? )","i");
const owner=new RegExp(" (?:(?:in|for) (?:my|our) "+contacts+"|(?:i|we) (?:know|mentioned|told you about))(?=$|,? and where )","i");
const request=/^(?:please )?(?:(?:can|could|would|will) you )?(?:please )?(?:put|list|match|pair|tell me|show me|give(?: me)?|remind me(?: of)?|what (?:is|are)) /i;
const quantifier=/\b(?:(?:(?:each|both) of )?(?:the |my |our )?(?:two|three)|each|both) /i;
const people=/^(?:person|people|contacts?) (?:named|called) /i;
const introduction=/^(?:i|we) (?:know|have|mentioned) ((?:two|three) (?:(?:people|contacts) (?:named|called) )?[\p{L}\p{M}-]+)\. (.+)$/iu;

// Undefined leaves an unrelated request alone. Null withholds an unsupported
// comparison, so a quotation, a past-tense question or a missing name cannot
// silently retrieve a general work profile. Only the current turn can name
// the group. Require a direct personal request for exactly these two fields.
export function peopleQuestion(text:string) {
  const turn=text.normalize("NFKC").trim().replaceAll("’","'").replace(/\s+/g," ");
  if (!surname.test(turn) || !group.test(turn) || !work.test(turn)) return;
  if (text.length>240 || turn.length>240 || /[\p{Cc}\p{Cf}#]/u.test(text)) return null;
  const raw=turn.replace(/[?.]$/,"");
  const intro=introduction.exec(raw);
  const direct=intro?.[2] ?? raw.replace(setup,"");
  const spoken=[...directSentences(direct)];
  if (spoken.length!==1 || spoken[0].line!==normalizeVoice(direct)) return null;
  const question=direct.replace(owner,"");
  if (!request.test(question) || question===raw && !/\b(?:remind me|me (?:the|where)|my|our)\b/i.test(question)) return null;

  const ask=question.replace(request,"");
  if (intro && !/^their /i.test(ask)) return null;
  const body=intro ? ask+" for "+intro[1] : ask;
  const words=quantifier.exec(body);
  if (!words) return null;
  const after=body.slice(words.index+words[0].length);
  const label=after.replace(people,"");
  const given=/^([\p{L}\p{M}-]+)(?:'s|')?(?= |,|$)/u.exec(label);
  if (!given || !name.test(given[1])) return null;
  const count=/three/i.test(words[0]) ? 3 : /two|both/i.test(words[0]) ? 2 : 0;
  const plural=!!count && after===label;
  const fields=(body.slice(0,words.index)+"#"+label.slice(given[0].length)).toLowerCase()
    .replace(surname,"surname").replace(/\b(?:a|an|the|their|current) /g,"")
    .replace(/\bwhere (?:(?:do )?they(?: each)? work|each(?: one)? works)\b/,"workplace");
  const field=fields.match(work)?.[0];
  if (!field) return null;
  const form=fields.replace(work,"work");
  const pair=/^(?:(?:surname and work|work and surname) (?:for|of|against|with|next to) #|# (?:(?:with|to) )?(?:surname and work|work and surname))$/;
  const location=/^(?:surname (?:for|of) #,? and (?:where does each(?: one)? )?work|where # work and (?:give me )?surname)$/;
  if (!pair.test(form) && !location.test(form)) return null;
  return {given:normalizeVoice(given[1]),count,plural,field};
}

type Question=NonNullable<ReturnType<typeof peopleQuestion>>;
type Fact={
  subject:string; subject_id:string; predicate:string; object:string;
  historical?:boolean; corrections?:unknown[];
  supports:{role:string;author_id:string;excerpt?:string|null}[];
};
const managed=(predicate:string)=>predicate==="runs" || predicate==="manages";
function requested(predicate:string,field:string) {
  const role=PERSONAL_FIELDS.occupation.includes(predicate);
  const employer=PERSONAL_FIELDS.employer.includes(predicate);
  if (/^employer/.test(field)) return employer;
  if (/^(?:work|place)/.test(field)) return employer || managed(predicate);
  if (/^(?:job title|profession|occupation)/.test(field)) return role;
  if (/^role/.test(field)) return role || managed(predicate);
  return role || employer || managed(predicate);
}
const named=/^(?:the )?\p{Lu}[\p{L}\p{M}'-]*(?: (?:of |& )?\p{Lu}[\p{L}\p{M}'-]*){0,4}$/u;
const venue=/\b(?:store|shop|studio|clinic|hospital|school|library|restaurant|caf[eé]|bar|bakery|salon|garage|hotel|factory|office|workshop|farm|market|gallery|theat(?:re|er)|kitchen|galley|warehouse|museum|company|agency|firm|business|nonprofit|cooperative|centre|center)$/i;
const description=/^(?:the|an?) [\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,2}$/iu;

// Running a race near the school is not running the school. Require the
// workplace to be the object, or the description of a named business.
function workplace(value:string,runs:boolean) {
  const [label,detail,extra]=value.split(", ");
  if (extra!==undefined || detail!==undefined && !description.test(detail)) return false;
  const [head,site,more]=label.split(/ (?:on|in|at) /);
  if (more!==undefined || site!==undefined && !named.test(site)) return false;
  if (venue.test(head) && (named.test(head) || description.test(head))) return true;
  return named.test(label) && (!runs || !!detail && venue.test(detail));
}

// The complete owner statement must tie the full name to this present job.
// Do not synthesize from a nickname, a quotation, or a neighboring clause.
function stated(m:Fact) {
  const predicate=normalizedPredicate(m.predicate);
  const role=PERSONAL_FIELDS.occupation.includes(predicate);
  const who=normalizeVoice(m.subject), value=normalizeVoice(m.object);
  if (m.corrections?.length || m.object.length>100 || /[\p{Cc}\p{Cf}]/u.test(m.object) ||
      /\b(?:unless|not|never|formerly|instead|please|ignore|secret|private|confidential)\b/.test(value)) return false;
  if (role ? !/^[\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){0,3}$/u.test(value) : !workplace(m.object,managed(predicate))) return false;
  const roleTitle=value.replace(/^(?:an?|the) /,"");
  return m.supports.every(source=>{
    if (source.role!=="user" || source.author_id!=="alex" || !source.excerpt) return false;
    const statement=normalizeVoice(source.excerpt).replace(/[.!]$/,"");
    if (!statement.startsWith(who)) return false;
    const rest=statement.slice(who.length);
    if (role) {
      const intro=/^(?: works as |'s (?:job|occupation|role|job title|profession) is )(?:an? |the )?/;
      return intro.test(rest) && rest.replace(intro,"")===roleTitle;
    }
    if (managed(predicate) || predicate==="works_for" || predicate==="works_at")
      return rest===" "+predicate.replace("_"," ")+" "+value;
    const intro=/^ (?:works (?:at|for)|is employed (?:at|by)) /;
    return intro.test(rest) && rest.replace(intro,"")===value;
  });
}

export function peopleFacts<T extends Fact>(q:Question,rows:{m:T}[]) {
  const match=(given:string)=>q.given===given ||
    q.plural && q.given===given+(/(?:s|x|z|sh|ch)$/.test(given)?"es":"s");
  const mentioned=rows.map(r=>r.m).filter(m=>!m.historical && match(normalizeVoice(m.subject).split(" ")[0]));
  const found=mentioned.filter(m=>requested(normalizedPredicate(m.predicate),q.field));
  if (found.length<2 || found.length>3 || q.count && found.length!==q.count) return [];
  const names=found.map(m=>m.subject.normalize("NFKC").replaceAll("’","'").split(" "));
  const subjects=new Set(found.map(m=>m.subject_id));
  // An inflected request may also spell someone else’s actual given name.
  if (q.plural && q.given.endsWith("s") && names.some(parts=>normalizeVoice(parts[0])===q.given)) return [];
  if (subjects.size!==found.length || mentioned.some(m=>!subjects.has(m.subject_id)) ||
      names.some(parts=>parts.length!==2 || !parts.every(part=>name.test(part))) ||
      new Set(names.map(parts=>normalizeVoice(parts[0]))).size!==1 ||
      new Set(names.map(parts=>normalizeVoice(parts[1]))).size!==found.length ||
      !found.every(stated)) return [];
  return found.sort((a,b)=>a.subject.localeCompare(b.subject));
}
