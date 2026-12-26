import { needsRecallContext, personalQuestion, timelineRequest, type PersonalQuestion } from './recall-query.ts';
import { relativeQuestion } from './recall-kinship.ts';
import { describedActor } from './recall-specificity.ts';

// Bounded, source-qualified entity/relation vocabulary shared by graph reads and recall.
// This is deliberately an open triple model: unknown predicates/types remain valid.
export const ENTITY_TYPE_PREDICATES = new Set(['is_a','instance_of','entity_type','has_type','type']);
const norm=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s-]+/g,'_').replace(/^_+|_+$/g,'');
const tokens=(value:string)=>new Set(value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_]+/gu)??[]);
const TYPE_ALIASES:Record<string,string>={
 dog:'dog',dogs:'dog',doggo:'dog',doggos:'dog',puppy:'dog',puppies:'dog',pooch:'dog',pooches:'dog',
 cat:'cat',cats:'cat',kitty:'cat',kitties:'cat',kitten:'cat',kittens:'cat',
 pet:'pet',pets:'pet',person:'person',people:'person',human:'person',humans:'person',
 car:'vehicle',cars:'vehicle',vehicle:'vehicle',vehicles:'vehicle',motorcycle:'vehicle',motorcycles:'vehicle',bike:'vehicle',bikes:'vehicle',
};
const TYPE_PARENTS:Record<string,string[]>={dog:['pet'],cat:['pet']};
export function canonicalEntityType(value:string){const n=norm(value);return TYPE_ALIASES[n]??n;}
function withParents(types:Iterable<string>){const out=new Set<string>();for(const type of types){if(!type)continue;out.add(type);for(const parent of TYPE_PARENTS[type]??[])out.add(parent);}return [...out];}
const SIBLINGS=new Set(['has_sibling','has_brother','has_sister','sibling_of','brother_of','sister_of']);
const FAMILY=new Set(['is_married_to','married_to','spouse_of','partner_of','parent_of','has_child','child_of','son_of','daughter_of','has_parent','has_mother','has_father',...SIBLINGS,'family_member','member_of_family']);
const WORK_ROLE=new Set(['job_title','role','current_role','occupation','works_at','works_for','works_in','typically_works_with','is_interviewing_for','employed_by','employer','company','current_company']);
const WORK_COMPANY=new Set(['on_trial_with','on_work_trial_with','trial_with','works_at','works_for','employed_by','employer','company','current_company','interviewing_with','interviewed_with','completed_interviews_with','received_offer_from','offer_from','worked_at','has_final_call_with','plans_work_trial_with','planned_work_trial_with','discussing_compensation_with','expects_work_trial_with','expects_remote_work_trial_with','expects_future_onsite_with']);
const WORK_PROJECT=new Set(['maintains','builds','building','develops','developing','working_on','leads','leading','contributes_to','active_project','has_project','current_project','project','aspires_to_build']);
const WORK_RESPONSIBILITY=new Set(['responsibility','responsibilities','responsible_for','duties','duty','scope_of_work']);
const WORK_DECISION=new Set(['decision','has_decision','active_decision','decided','goal','has_goal','active_goal','objective','priority','priorities','plan']);
const LANGUAGES=new Set(['knows_basic','speaks','language','languages','fluent_in','reads']);
const VEHICLES=new Set(['drives','owns_vehicle','has_car','has_motorcycle','motorcycle','vehicle']);
const OWNERSHIP=new Set(['owns','owner_of','has','possesses']);
const NAME=new Set(['name','named','called','has_name','pet_name','preferred_name','goes_by','nickname']);
export type PredicateSignature={topics:string[];facet?:string;subjectTypes:string[];objectTypes:string[];ownership:boolean;typeRelation:boolean};
export function predicateSignature(predicate:string):PredicateSignature{
 const p=norm(predicate),dynamic=/^has_(dog|cat|pet)$/.exec(p)?.[1];
 const family=FAMILY.has(p),workRole=WORK_ROLE.has(p)||WORK_COMPANY.has(p)||/^(?:work_arrangement_at_|has_final_call_to_discuss$|expects_(?:remote_)?work_trial|expects_future_onsite|prefers_work_location|may_travel_to)/.test(p),workProject=WORK_PROJECT.has(p),workResponsibility=WORK_RESPONSIBILITY.has(p),workDecision=WORK_DECISION.has(p);
 const work=workRole||workProject||workResponsibility||workDecision;
 const topics=[...new Set([dynamic||p==='pet_of'?'pet':'',family?'family':'',work?'work':'',LANGUAGES.has(p)?'language':'',VEHICLES.has(p)?'vehicle':''].filter(Boolean))];
 const facet=NAME.has(p)?'name':WORK_COMPANY.has(p)?'company':workRole?'role':workProject?'project':workResponsibility?'responsibility':workDecision?'decision':family?'family':dynamic?'pet':undefined;
 return {topics,facet,
  subjectTypes:dynamic||family||workRole?['person']:[],
  objectTypes:dynamic?[canonicalEntityType(dynamic)]:family?['person']:WORK_COMPANY.has(p)?['organization']:workProject?['project']:[],
  ownership:OWNERSHIP.has(p)||Boolean(dynamic),typeRelation:ENTITY_TYPE_PREDICATES.has(p)};
}
export function textTopics(value:string){
 // Functional health wording is not a request for the person's work domain.
 const t=tokens(value.replace(/\bworking\s+(?:as expected|properly|correctly|well|fine|at all)\b/gi,'')),has=(words:string[])=>words.some(w=>t.has(w)),topics:string[]=[];
 if(has(['pet','pets','dog','dogs','doggo','doggos','puppy','puppies','cat','cats','kitty','kitten','kittens']))topics.push('pet');
 if(has(['family','spouse','wife','husband','married','child','children','son','daughter','sibling','siblings','brother','sister','parent','parents','mother','father','mom','mum','dad']))topics.push('family');
 if(has(['work','working','building','developing','job','jobs','employment','employer','company','companies','business','role','roles','responsibility','responsibilities','decision','decisions','goal','goals','objective','objectives','interview','interviews','interviewing','offer','offers','trial','remote','onsite','compensation','relocation','travel']))topics.push('work');
 if(has(['language','languages','speak','speaks','fluent']))topics.push('language');
 if(has(['car','cars','vehicle','vehicles','motorcycle','motorcycles','bike','bikes']))topics.push('vehicle');
 return topics;
}
export type MemoryEntityInfo={subjectTypes:string[];objectTypes:string[];topics:string[];signature:PredicateSignature;objectEntity:boolean};
export function memoryEntityInfo(m:any,explicitSubject:string[]=[],explicitObject:string[]=[],objectEntity=false):MemoryEntityInfo{
 const signature=predicateSignature(m.predicate),subjectTypes=withParents([...explicitSubject,...signature.subjectTypes].map(canonicalEntityType)),objectTypes=withParents([...explicitObject,...signature.objectTypes].map(canonicalEntityType));
 const topics=new Set<string>(signature.topics);
 for(const topic of textTopics(`${m.subject} ${m.predicate} ${m.object}`))topics.add(topic);
 if(subjectTypes.some(t=>['dog','cat','pet'].includes(t))||objectTypes.some(t=>['dog','cat','pet'].includes(t)))topics.add('pet');
 if(objectTypes.includes('vehicle'))topics.add('vehicle');
 return {subjectTypes,objectTypes,topics:[...topics],signature,objectEntity};
}
export type RecallMode='narrow'|'domain'|'profile'|'general';
export type RecallPlan={mode:RecallMode;topics:string[];recentTopics:string[];entityTypes:string[];requiredType?:string;facets:string[];owner?:string;question?:PersonalQuestion;relative?:ReturnType<typeof relativeQuestion>;actor?:ReturnType<typeof describedActor>;topicShift:boolean;includeHistory:boolean;context:string[]};
// Current employment is narrower than the company facet, which also covers
// interviews, historical stages, proposed trials and unaccepted offers.
export const PERSONAL_FIELDS = {
  employer: ['employer','current_employer','company','current_company','works_for','works_at','employed_by','employed_at','workplace','work_location'],
  occupation: ['job','job_title','role','current_role','occupation','profession','works_as'],
  language: ['speaks','language','languages','fluent_in','native_language'],
  residence: ['lives_in','lives_at','resides_in','resides_at','based_in','current_city','residence'],
  allergy: ['allergic_to','allergy','allergies','has_allergy','has_allergies','has_allergy_to','not_allergic_to','no_known_allergies'],
  attitude: ['likes','dislikes','enjoys','prefers','loves','hates','avoids','preference'],
  favorite: ['favorite','favourite','preferred','preference'],
};
const NOT_OWNER = new Set(
  'what where when why how who whose it he she here there that let today yesterday tomorrow name spouse husband wife child son daughter brother sister sibling mom mum dad mother father parent'.split(' ')
);
function possessiveOwner(query: string) {
  // Contractions can precede the actual possessor ("What's Ana's cat's name?").
  for (const match of query.matchAll(/([\p{L}][\p{L}\p{M}\p{N}_-]*(?:['’][\p{L}\p{M}]+)*)['’]s(?![\p{L}\p{M}\p{N}])/giu)) {
    let label = match[1];
    if (NOT_OWNER.has(label.toLowerCase()) || ['dog','cat','pet','vehicle'].includes(canonicalEntityType(label))) continue;
    // Preserve contiguous proper names. Treating "Ana María" as "María"
    // would silently select someone else's property.
    if (/^\p{Lu}/u.test(label)) {
      const preceding = query.slice(0, match.index).trimEnd().split(/\s+/).slice(-4).reverse();
      for (const part of preceding) {
        if (!/^\p{Lu}[\p{L}\p{M}-]*$/u.test(part) || /^(?:is|are|did|does|has|do|can|about|and|or|remember|please|tell|my|ask|of|on|for)$/i.test(part) || NOT_OWNER.has(part.toLowerCase())) break;
        label = part + ' ' + label;
      }
    }
    return label;
  }
}
function queryFacets(query:string){
 const q=query.normalize('NFKC').toLowerCase().replaceAll('_',' '),facets:string[]=[];
 if(/\b(?:spouse|wife|husband|married)\b/.test(q))facets.push('spouse');
 if(/\b(?:child|children|son|daughter)\b/.test(q))facets.push('child');
 if(/\b(?:parent|parents|mother|father|mum|mom|dad)\b/.test(q))facets.push('parent');
 if(/\b(?:sibling|siblings|brother|sister)\b/.test(q))facets.push('sibling');
 if(/\brelationship\s+with\b/.test(q))facets.push('relationship');
 if(/\b(?:name|named|called)\b/.test(q))facets.push('name');
 if(/\b(?:breed|species)\b/.test(q))facets.push('breed');
 if(/\b(?:color|colour)\b/.test(q))facets.push('color');
 if(/\b(?:birthdays?|birth ?date|date of birth|birth ?place|place of birth|born|age|how old)\b/.test(q))facets.push('birth');
 if(/\b(?:owner|owns|belongs to)\b/.test(q))facets.push('owner');
 if(/\b(?:responsibility|responsibilities|duties|responsible for)\b/.test(q))facets.push('responsibility');
 if(/\b(?:decision|decisions|goal|goals|objective|objectives|priority|priorities)\b/.test(q))facets.push('decision');
 if(/\b(?:company|employer)\b/.test(q))facets.push('company');
 if(/\b(?:job title|role|occupation)\b/.test(q))facets.push('role');
 if(/\b(?:project|projects|working on|building|developing|maintains)\b/.test(q))facets.push('project');
 return [...new Set(facets)];
}
export function analyzeRecallQuery(query:string,recent:string[]=[],self?:string):RecallPlan{
 const q=query.normalize('NFKC'),topics=textTopics(q),recentTopics=[...new Set(recent.flatMap(textTopics))];
 const profile=/\b(?:what do you (?:know|remember) about me|tell me (?:everything |more )?about me|my (?:profile|background|details)|summari[sz]e me)\b|\bwho am i(?: again)?\s*[?.!]*$/i.test(q);
 const facets=queryFacets(q),workOverview=topics.includes('work')&&(/\b(?:talk about work|currently working|current (?:work|projects?|role|goals?|decisions?)|work details|what am i working on|active (?:projects?|goals?|decisions?)|work overview)\b/i.test(q)||!facets.length&&/\b(?:tell me about|what'?s happening in|discuss)\b/i.test(q));
 const types=[...new Set([...tokens(q)].map(canonicalEntityType).filter(t=>['dog','cat','pet','person','vehicle'].includes(t)))];
 const requiredType=types.includes('dog')?'dog':types.includes('cat')?'cat':types.includes('vehicle')?'vehicle':types.includes('pet')?'pet':undefined;
 const relationship=Boolean(requiredType)||facets.some(f=>['parent','spouse','sibling','child'].includes(f));
 const possessive=possessiveOwner(q),relative=relativeQuestion(q,self,possessive);
 const question=relative ? relative.question : personalQuestion(q,self,possessive,relationship);
 const owner=relative?relative.owner:question?question.owner:possessive??(/\b(?:my|mine|(?:am|was|do|did|have|can|should) i)\b/i.test(q)?self:undefined);
 const shiftMarker=/\b(?:back to|let'?s talk about|switch(?:ing)? to|change(?:d)? topic|instead)\b/i.test(q);
 const topicShift=Boolean(topics.length&&(shiftMarker||(!question?.pronoun&&recentTopics.length&&!topics.some(t=>recentTopics.includes(t)))));
 const includeHistory=Boolean(relative?.former || question?.past || timelineRequest(q))||/\b(?:former|formerly|previous|past|first job|used to|history|used_to|changed|changes since|historical|back then)\b/i.test(q);
 const needsContext=!question?.antecedent&&needsRecallContext(q);
 const context=!topicShift&&needsContext?recent.filter((message,index)=>{
  if(!topics.length||question?.pronoun)return true;const mt=textTopics(message);return !mt.length||mt.some(t=>topics.includes(t))||index===recent.length-1&&facets.length>0;
 }):[];
 const contextTopics=context.map(textTopics).reverse().find(t=>t.length)??[];
 const mode:RecallMode=profile?'profile':question||relative?'narrow':workOverview||topics.includes('work')&&!facets.length?'domain':facets.length&&topics.length?'narrow':facets.some(f=>['name','breed','color','birth','owner','relationship'].includes(f))?'narrow':facets.length&&contextTopics.length?'narrow':'general';
 const contextTypes=types.length?types:context.length?[...new Set([...tokens(context.join(' '))].map(canonicalEntityType))]:[];
 const inheritedType=requiredType??contextTypes.find(t=>['dog','cat','vehicle','pet'].includes(t));
 const actor = mode === 'general' ? describedActor(q) : undefined;
 return {mode,topics:topics.length?topics:context.length?contextTopics:[],recentTopics,entityTypes:types,requiredType:inheritedType,facets,owner,question,relative,actor,topicShift,includeHistory,context};
}
export function recallQueryExpansion(plan:RecallPlan){
 if(plan.relative)return [plan.owner,...plan.relative.terms,...(plan.question ? PERSONAL_FIELDS[plan.question.field] : [])].join(' ');
 if(plan.question&&!plan.question.linked)return [plan.owner,plan.question.coOwner,...PERSONAL_FIELDS[plan.question.field]].join(' ');
 const terms=new Set<string>(plan.actor?.actions);
 if(plan.topics.includes('pet'))for(const term of ['pet','pets','dog','doggo','doggos','puppy','cat','kitty','kitten','has_pet','has_dog','has_cat','owns','name','named','called'])terms.add(term);
 if(plan.topics.includes('family'))for(const term of ['family','married','is_married_to','spouse','wife','husband','parent','parent_of','child','child_of','son_of','daughter_of','has_parent','has_mother','has_father','sibling',...SIBLINGS,'member_of_family'])terms.add(term);
 if(plan.topics.includes('work'))for(const term of ['work','job','job_title','role','employment','employed_by','employer','company','business','project','projects','maintains','builds','develops','working_on','responsibility','responsibilities','responsible_for','decision','active_decision','goal','objective','priority'])terms.add(term);
 if(plan.topics.includes('language'))for(const term of ['language','languages','speaks','knows_basic','fluent_in'])terms.add(term);
 if(plan.topics.includes('vehicle'))for(const term of ['vehicle','car','motorcycle','bike','drives','owns_vehicle'])terms.add(term);
 if(plan.facets.includes('company'))for(const term of ['company','employer','interviewing_with','completed_interviews_with','received_offer_from','offer','interviews'])terms.add(term);
 if(plan.facets.includes('name'))for(const term of ['name','named','called','has_name','goes_by','nickname'])terms.add(term);
 if(plan.facets.includes('birth'))for(const term of ['birthday','birth_date','date_of_birth','born','birthplace','place_of_birth','age'])terms.add(term);
 if(plan.facets.includes('color'))for(const term of ['color','colour','shade','hue','tint'])terms.add(term);
 for(const facet of plan.facets)terms.add(facet);
 if(plan.owner)terms.add(plan.owner);
 return [...terms].join(' ');
}
function typeMatches(actual:string[],required?:string){return !required||actual.includes(required)||required==='pet'&&actual.some(t=>['dog','cat','pet'].includes(t));}
export function directNameAnswer(m:any,plan:RecallPlan,info:MemoryEntityInfo){
 if(!plan.facets.includes('name'))return false;
 if(plan.owner&&norm(m.subject)!==norm(plan.owner))return false;
 const p=norm(m.predicate),sig=info.signature;
 if(NAME.has(p))return plan.requiredType?!plan.owner&&typeMatches(info.subjectTypes,plan.requiredType):true;
 if(!plan.requiredType)return false;
 if(!sig.ownership&&!sig.topics.includes('pet'))return false;
 // Generic ownership needs explicit type evidence; has_dog/has_cat carries its own.
 if(!sig.topics.includes('pet')&&!info.objectTypes.length)return false;
 return typeMatches(info.objectTypes,plan.requiredType)&&(!plan.requiredType||info.objectEntity||sig.topics.includes('pet'));
}
export function matchesRequestedFacet(m:any,plan:RecallPlan,info:MemoryEntityInfo){
 if(!plan.facets.length)return false;
 return plan.facets.some(facet=>{
  if(facet==='name')return directNameAnswer(m,plan,info);
  if(facet==='responsibility'||facet==='project'||facet==='role'||facet==='company'||facet==='decision')return info.signature.facet===facet;
  const p=norm(m.predicate);
  if(plan.owner&&['spouse','child','parent','sibling','relationship'].includes(facet)&&norm(m.subject)!==norm(plan.owner))return false;
  if(facet==='spouse')return ['is_married_to','married_to','spouse_of','partner_of'].includes(p);
  if(facet==='child')return ['parent_of','has_child'].includes(p);
  if(facet==='parent')return ['child_of','daughter_of','son_of','has_parent','has_mother','has_father'].includes(p);
  if(facet==='sibling')return SIBLINGS.has(p);
  if(facet==='relationship')return FAMILY.has(p)||WORK_COMPANY.has(p)||p==='hopes_to_transition_to'||/^trial_duration_(?:at|with)_/.test(p);
  if(facet==='breed')return /(?:^|_)(?:breed|species)(?:_|$)/.test(p);
  if(facet==='color')return /(?:^|_)colou?r(?:_|$)|^(?:shade|hue|tint)$/.test(p);
  if(facet==='birth')return /(?:^|_)(?:birth|birthday|birthdate|birthplace|born|age)(?:_|$)/.test(p);
  if(facet==='owner')return info.signature.ownership||/owner/.test(p);
  return false;
 });
}
export function topicCompatible(plan:RecallPlan,info:MemoryEntityInfo){
 if(!plan.topics.length)return true;
 // Task prose mentioning a family/parent is not a family relation. Unknown
 // predicates stay valid and searchable; they just cannot fill this domain slot.
 if(plan.topics.length===1&&plan.topics[0]==='family'&&!info.signature.topics.includes('family'))return false;
 for(const exclusive of ['pet','family'])if(info.topics.includes(exclusive)&&!plan.topics.includes(exclusive))return false;
 if(plan.requiredType){
  const actual=[...info.subjectTypes,...info.objectTypes],known=actual.filter(t=>['dog','cat','vehicle'].includes(t));
  if(known.length&&!typeMatches(known,plan.requiredType))return false;
 }
 return !info.topics.length||info.topics.some(t=>plan.topics.includes(t));
}
export function metaNarrative(m:any){return /^(?:reported_|recommends_|should_|learns_from|answered_from_)/.test(norm(m.predicate));}
export function diverseSelection(rows:any[],limit:number,plan:RecallPlan,info:(m:any)=>MemoryEntityInfo){
 const priority=(m:any)=>{
  const i=info(m),p=norm(m.predicate);
  if(plan.mode==='profile')return (m.scope.startsWith('user:')?4:0)+(i.signature.facet?3:0)+(/^(?:lives_in|birth_date|grew_up_in|born_in)$/.test(p)?2:0);
  return plan.topics.includes('work')&&i.signature.topics.includes('work')?4:0;
 };
 const relationshipRank=(m:any)=>!plan.facets.includes('relationship')?0:/^(?:on_(?:work_)?trial_with|trial_with|works_at|works_for|employed_by|current_company)$/.test(norm(m.predicate))?3:prospectivePredicate(m.predicate)?0:1;
 const sorted=[...rows].sort((a,b)=>(Number(matchesRequestedFacet(b,plan,info(b)))-Number(matchesRequestedFacet(a,plan,info(a))))||relationshipRank(b)-relationshipRank(a)||priority(b)-priority(a)||Number(!metaNarrative(b))-Number(!metaNarrative(a))||(b.score??0)-(a.score??0)||a.id.localeCompare(b.id));
 const selected:any[]=[],seen=new Set<string>(),facets=new Set<string>();
 // First preserve requested facets and distinct predicates/topics; later passes may
 // use remaining allocation, but cannot turn a narrow query into a broad packet.
 for(const m of sorted){
  const i=info(m),key=norm(m.predicate);
  if(selected.length<limit&&(!facets.has(key)||matchesRequestedFacet(m,plan,i))){selected.push(m);seen.add(m.id);facets.add(key);}
 }
 for(const m of sorted)if(selected.length<limit&&!seen.has(m.id)){selected.push(m);seen.add(m.id);}
 return selected;
}
export function historicalPredicate(predicate:string){return /^(?:first_|formerly_|previous_|past_|used_to_)/.test(norm(predicate));}
export function prospectivePredicate(predicate:string){return /^(?:plans?_|planned_|expects?_|expected_|hopes?_|intends?_|has_final_call_)/.test(norm(predicate));}
export function normalizedPredicate(predicate:string){return norm(predicate);}
export function statusReport(m:{predicate?:string}){
 const p=norm(String(m.predicate??''));
 return metaNarrative({predicate:p})||/(?:^|_)(?:assistant|reported|observed|stated|assessed|included|activation|content|status)(?:_|$)|_status$|^status$/.test(p);
}
export function continuityProfile(m:{scope?:string;predicate?:string},info:MemoryEntityInfo){
 if(!String(m.scope??'').startsWith('user:')||statusReport(m))return false;
 const facet=info.signature.facet;
 return facet==='name'||facet==='pet'||facet==='family'||facet==='role'||facet==='company'||info.topics.includes('pet')||info.topics.includes('family');
}
export function continuityProfileRank(m:{predicate?:string},info:MemoryEntityInfo){
 const p=norm(String(m.predicate??'')),facet=info.signature.facet;
 if(facet==='name')return 100;
 if(facet==='pet'||facet==='family'||info.topics.includes('pet')||info.topics.includes('family'))return 80;
 if(['job_title','works_in','current_role','occupation','works_at','works_for','employed_by','employer','current_company','on_trial_with','on_work_trial_with','trial_with'].includes(p))return 70;
 return facet==='role'?40:0;
}
export function continuityTopic(m:{kind?:string;scope?:string;predicate?:string;subject?:string;object?:string;historical?:boolean},info:MemoryEntityInfo){
 if(statusReport(m)||m.historical)return false;
 const p=norm(String(m.predicate??''));
 if(['aspires_to_build','wants','wants_to_be'].includes(p))return false;
 if(/\b(?:do not|don't|never mention|switch to|as a fallback|regression case|implementation card|test case)\b/i.test(`${m.subject??''} ${m.object??''}`))return false;
 if(info.signature.facet==='project'||info.signature.facet==='decision')return true;
 if(/^(?:requested_|wants_resolved|working_on|has_goal)/.test(p))return true;
 return false;
}
export function continuityTopicRank(m:{predicate?:string},info:MemoryEntityInfo){
 return info.signature.facet==='project'||info.signature.facet==='decision'||['has_goal','working_on','maintains','builds','current_project'].includes(norm(String(m.predicate??'')))?100:10;
}
export function topicLabel(m:{subject?:string;object?:string}){
 const clean=(value:unknown)=>String(value??'').replace(/\bt_[0-9a-f]{6,}\b/gi,'').replace(/\d{17,}/g,'').replace(/\s{2,}/g,' ').trim();
 const subject=clean(m.subject),object=clean(m.object);
 const generic=/^(?:alex|builder|agent|assistant|user)$/i.test(subject)||subject.length<8;
 const label=generic&&object.length>=8?object:subject;
 return label.slice(0,120);
}
