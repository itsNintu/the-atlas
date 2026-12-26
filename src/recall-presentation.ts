import { productQuestion, productMatches } from "./recall-product.ts";
import {queryTerms} from './memory-index.ts';
import {relativeEdge} from './recall-kinship.ts';
import {calendarValue, inflection} from './recall-specificity.ts';
import {
  textTopics, prospectivePredicate, normalizedPredicate, predicateSignature, matchesRequestedFacet, PERSONAL_FIELDS,
  type MemoryEntityInfo, type RecallPlan,
} from './entity-model.ts';

const words=(s:string)=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[];
// Match complete labels. A discussion of Willow must not bind "Will".
export function recallMentions(text: string) {
 const normalized = ` ${words(text).join(' ')} `;
 return (label: string) => {
  if (label.length > 100) return false;
  const name = words(label).join(' ');
  return Boolean(name) && normalized.includes(` ${name} `);
 };
}

type Claim = { id: string; kind: string; derived?: number; scope: string; subject_id: string; subject: string; predicate: string; object: string; conflict?: boolean; historical?: boolean };
type PersonalLookup = {
  self?: string;
  info: (m: Claim) => MemoryEntityInfo;
  contextSubject: (m: Claim) => boolean;
  target: (m: Claim) => string | undefined;
  dependsOn: (m: Claim, edge: Claim, binding?: 'target' | 'sibling') => void;
};

const category = (s: string) => words(s).join('_').replace(/(^|_)colour(?=_|$)/g, '$1color');
// A generic "prefers" relation may name a variety followed by its category.
// A word in the modifier or comparison position has a different role. The
// subject of "jasmine tea" is tea, but the subject of "tea sets" is sets.
function categoryValue(value:string, wanted:string) {
  const object=category(value);
  if (object===wanted) return true;
  const label=value.split(/\s*(?:[:=|–—]|\s+-\s+)\s*/,2);
  if (label.length===2 && category(label[0])===wanted && label[1]) return true;
  if (!object.endsWith("_"+wanted)) return false;
  const description=object.slice(0,-wanted.length-1).split("_");
  return description.length<=5 && !description.some(w=>
    /^(?:than|without|not|never|except|over|versus|vs|to|with|and|or|for|in|on|from|no|avoid|avoids|of|by|at|during|before|after)$/.test(w));
}
// One relation may store the complete setting in its predicate and the
// requested category in its value. Never assemble these parts from separate
// claims, or from a matching word in a different subject's source.
function qualifiedChoice(qualifier:string,items:string[],negative:boolean) {
  const setting=/^(for|with|at|during|on|in|before|after) (?:the )?([\p{L}\p{M}\p{N} -]+)$/iu.exec(qualifier);
  if(!setting)return ()=>false;
  const prep=setting[1].toLowerCase(),context=category(setting[2]);
  const relative=prep==="before" || prep==="after";
  const phrase=category(qualifier);
  const phrases=new Set([phrase,phrase.replace(/^([a-z]+)_the_/,"$1_")]);
  // "at lunch" and "for lunch" refer to the same meal. Outside a meal,
  // prepositions distinguish, for instance, a place from a beneficiary.
  const meal=/^(?:breakfast|brunch|lunch|dinner|supper)$/;
  const atMeal=meal.test(context) && /^(?:at|for|with|during)$/.test(prep);
  if(atMeal)for(const word of ["at","for","with","during"])phrases.add(word+"_"+context);
  // Check the entire value before trusting either a named field or
  // a matching suffix. "Not a blue hat for winter" has both the right
  // item and occasion, but cannot supply the requested choice.
  const consistent=(value:string)=>{
    // A clause such as "I lost my hat" can end with the right noun.
    // Require a value that stands on its own as a choice.
    if(!value || phrases.has(value) || /^(?:i|we|you|he|she|they)_/.test(value) ||
       /(?:^|_)(?:not|never|no|none|neither|nor|cannot|[a-z]+n_t|avoid(?:s|ed|ing)?|(?:dislik|hat)(?:e[ds]?|ing)|but|except|instead|than|over|versus|vs|or)(?:_|$)/.test(value))return false;
    const setting=/(?:^|_)((?:for|at|during|on|in|before|after)_.+)$/.exec(value);
    if(setting && !phrases.has(setting[1]))return false;
    const choice=setting ? value.slice(0,setting.index) : value;
    // A hat without a brim can be a choice of hat. A scarf without
    // a hat cannot, even if the predicate supplies the category.
    const omitted=/(?:^|_)without_(.+)$/.exec(choice)?.[1];
    if(omitted && items.some(item=>omitted===item || omitted.endsWith("_"+item)))return false;
    // "with a brim" can describe an item. It does not change the occasion.
    const withWhat=/(?:^|_)with_(.+)$/.exec(choice)?.[1];
    return !withWhat || (prep!=="with" && !meal.test(withWhat)) || phrases.has("with_"+withWhat);
  };
  return (predicate:string,key:string,object:string)=>{
    const generic=!negative && /^(?:prefers?|preferred|preference|favou?rite)$/.test(predicate);
    const field=!negative && predicate.startsWith("preference_") ? predicate.slice("preference_".length) : key;
    const named=field!==predicate;
    if(!generic && !named)return false;
    const value=category(object);
    if(!consistent(value))return false;
    return items.some(item=>{
      if(named && !relative && field===context+"_"+item)return true;
      // A complete value must name the category itself, not a comparison
      // or an incidental modifier such as "pencil cases".
      const matches=(choice:string)=>calendarValue(choice,item) || categoryValue(choice,item);
      const scoped=(!relative && field===context) || phrases.has(field);
      const beverage=atMeal && (field===context+"_drink" || field===context+"_beverage");
      if(named && !negative && (scoped || beverage) && matches(value))return true;
      for(const phrase of phrases){
        if(named && field===item+"_"+phrase)return true;
        if(!value.endsWith("_"+phrase))continue;
        if(named && field===item)return true;
        const choice=value.slice(0,-phrase.length-1);
        if(generic && matches(choice))return true;
        if(named && calendarValue(choice,item) &&
          field.split("_").map(inflection).join("_")===context.split("_").map(inflection).join("_"))return true;
      }
      return false;
    });
  };
}
function requestedClaim(plan: RecallPlan, query:string) {
  const request = plan.question!;
  const product = productQuestion(query, request);
  const about = (request.about ?? '').split(/\s+(?:and|or)\s+/i).map(category).filter(Boolean);
  const qualified=request.qualifier && qualifiedChoice(request.qualifier,about,!!request.negative);
  const alternatives = about.length > 1
    ? about.map(a => a.replace(/^(?:an?|the)_/, '').split('_').map(inflection).join('_')) : [];
  const referent = about.length === 1 && /^(?:it|this|that|them|those|these)$/.test(about[0]);
  const mentioned = recallMentions(plan.context.at(-1) ?? '');
  const matches = (m: Claim, effective = false) => {
    const raw = normalizedPredicate(m.predicate);
    const p = raw.replace(/^(?:former|formerly|previous|past|used_to)_/, '').replace(/^worked_/, 'works_').replace(/^lived_/, 'lives_');
    // The historical flag is only available after the effective-time read.
    if (effective && Boolean(request.past) !== Boolean(m.historical || raw !== p)) return false;
    if (request.field === 'favorite') {
      const normalized = category(p);
      const key = request.negative
        ? normalized.replace(/^(?:least_favou?rite|disliked|hated|avoided)_/, '')
        : normalized.replace(/^(?:favou?rite|preferred|prefers)_|_preference$/, '');
      if (qualified) return qualified(normalized,key,m.object);
      if (product !== undefined) {
        // Shared supports publish the value alone. Keep exact named fields
        // readable, without consulting a private source or inferring more.
        if (request.owner && !m.scope.startsWith("agent:")) return key !== normalized && about.includes(key);
        return product !== null && key !== normalized && productMatches(product, m, key, !!request.negative, effective);
      }
      return (key !== normalized && about.includes(key))
        || !request.negative && /^(?:prefers|preference|favou?rite)$/.test(p) && about.some(a => categoryValue(m.object,a));
    }
    if ((request.field === 'employer' || request.field === 'language') && request.about)
      return PERSONAL_FIELDS[request.field].includes(p) && normalizedPredicate(request.about)===normalizedPredicate(m.object);
    if (request.field === 'allergy' && about.length) {
      if (!PERSONAL_FIELDS.allergy.includes(p)) return false;
      if (referent) return mentioned(m.object);
      const value = '_' + words(m.object).map(inflection).join('_') + '_';
      return about.some(a => value.includes('_' + a.split('_').map(inflection).join('_') + '_'));
    }
    if (request.field !== 'attitude') return PERSONAL_FIELDS[request.field].includes(p);
    const negative = /^(?:dislikes?|hates?|avoids?|opposes?|does_not_like|least_favou?rite)(?:_|$)/.test(p);
    if (!negative && !/^(?:likes?|enjoys?|loves?|prefers?|preferred|preference|favou?rite|fond_of|favou?rs?|supports?|opinion|view)(?:_|$)/.test(p)) return false;
    // A yes/no question about an item calls for evidence on either side. A
    // general "what do I dislike?" explicitly requests the negative side.
    if (!about.length) return Boolean(request.negative) === negative;
    if (referent) return mentioned(m.object);
    const text = '_' + category(p + ' ' + m.object) + '_';
    if (about.some(a => text.includes('_' + a + '_'))) return true;
    if (!alternatives.length) return false;
    const value = '_' + words(m.object).map(inflection).join('_') + '_';
    return alternatives.some(a => value.includes('_' + a + '_'));
  };
  return { matches, referent, product };
}

// Resolve the whole label before a shared component ("Ina Ruiz" vs "Ruiz").
// A second independent mention makes a singular pronoun ambiguous. Only
// inspect effective candidates in the latest grounded message.
function namedSubjects<T extends Claim>(rows: T[], context: string[], plural = false) {
  const label = (m: T) => words(m.subject).join(' ');
  const names = [...new Set(rows.map(label))].sort((a, b) => b.length - a.length);
  for (const message of [...context].reverse()) {
    let text = ' ' + words(message).join(' ') + ' ';
    const found = new Set<string>();
    for (const name of names) {
      if (!text.includes(' ' + name + ' ')) continue;
      if (found.size && !plural) return [];
      found.add(name);
      text = text.replaceAll(' ' + name + ' ', ' ');
    }
    if (found.size) return rows.filter(m => found.has(label(m)));
  }
  return [];
}

// “How old is my piano?” asks about the piano. The possessive alone
// cannot make the speaker's date of birth the answer. Keep relative,
// pet and other linked-person questions on the normal graph reader.
const birthField=/^(?:(?:date|day|year|month)_of_birth|birth(?:_?(?:day|date|year|month))?|born(?:_on)?|dob)$/;
const ageField=/^age(?:_in_years|_years)?$/;
const placeOfBirth=/^(?:born_(?:in|at)|birth_?place|place_of_birth|(?:city|country|town|state)_of_birth)$/;
function specificAge(query:string,plan:RecallPlan,self?:string) {
  if (plan.requiredType || plan.relative || plan.question || plan.facets.length!==1 ||
      plan.facets[0]!=="birth" || plan.mode==="profile" || query.length>260) return;
  const raw=query.normalize("NFKC").trim().toLowerCase().replaceAll("’","'")
    .replace(/[?!.]+$/,"").replace(/\s+/g," ").replace(/ (?:now|again|today)$/,"");
  const text=raw
    .replace(/^(?:(?:could|can|do|would) you |please )?(?:tell me |remind me |remember |recall |know )/,"")
    .replace(/^what do you (?:remember|know) about (my (?:birth ?day|birth ?date|age|birth ?place))$/,"$1")
    .replace(/^how old's /,"how old is ")
    .replace(/^how old i am$/,"how old am i")
    .replace(/^(when|where) i was born$/,"$1 was i born")
    .replace(/^how old ((?:my|our|the) .+) (is|are)$/,"how old $2 $1")
    .replace(/^(when|where|what) (my .+) is$/,"$1 is $2");
  if (/[?;!]|\b(?:and|or|but)\b/.test(text)) return;
  const age=/\b(?:old|age)\b/.test(text);
  const place=/\b(?:where|city|town|country|birth ?place|place of birth)\b/.test(text);
  const matches=(p:string)=>place ? placeOfBirth.test(p) : birthField.test(p) || age && ageField.test(p);
  const short=text!==raw && /^my (?:birth ?day|birth ?date|date of birth|age|birth ?place|place of birth)$/.test(text);
  if (self && (short || /^(?:how old am i|what age am i|(?:where|when|(?:on |in )?(?:what|which) (?:year|month|day|date|city|town|country)) was i born(?: in| on)?|(?:when|what|where)(?:'s| is| (?:day|date) is) my (?:birth ?day|birth ?date|date of birth|age|birth ?place|place of birth))$/.test(text))) {
    const person=category(self);
    return (m:Claim)=>category(m.subject)===person && matches(normalizedPredicate(m.predicate));
  }
  const name=/^(?:how old (?:is|are)|what age (?:is|are)|what(?:'s| is) the age of) (?:my|our|the) (.+)$/.exec(text)?.[1]
    ?? /^what(?:'s| is) (?:my|our|the) (.+?)'s age$/.exec(text)?.[1];
  if (!name || !/^[\p{L}\p{M}\p{N}' -]+$/u.test(name)) return;
  const target=category(name);
  return (m:Claim)=>{
    const subject=category(m.subject),p=normalizedPredicate(m.predicate);
    if (subject.replace(/^(?:my|our|the)_/,"")===target) return matches(p);
    return !!self && subject===category(self) && p.startsWith(target+"_") && matches(p.slice(target.length+1));
  };
}

// A birthday can identify an event or an object in a question. It does
// not by itself request a private birth record. In particular, a birth
// date alone cannot establish a person's age at an undated event.
function birthEventFilter(query:string,plan:RecallPlan) {
  if (!plan.facets.includes("birth") || plan.relative || plan.question || plan.mode==="profile" ||
      /[?].*\p{L}|\b(?:and|or|also)\b/iu.test(query)) return;
  const line=query.toLowerCase().replaceAll("’","'");
  const event=/\bbirthday (?!of\b|for\b|on\b|is\b|was\b|again\b|today\b|please\b)([\p{L}-]+)/u.exec(line)?.[1];
  const incidental=event || /\b(?:on|at|for|before|after|during|since|celebrat\w*) (?:my |our |the |her |his |their )?(?:last |next |\d+\w* )?birthday\b|\bhow old (?:was|were) .+? (?:on|at|when|during|before|after|in) /u.test(line);
  if (!incidental) return;
  const cause=/\b(?:why|how come|what (?:made|caused)|reason)\b/.test(line);
  return (m:Claim)=>{
    if (m.kind!=="assertion") return true;
    const p=normalizedPredicate(m.predicate);
    if (birthField.test(p) || placeOfBirth.test(p) || ageField.test(p)) return false;
    if (!p.split("_").includes("birthday")) return true;
    return (!event || p.split("_").includes(normalizedPredicate(event))) &&
      (cause || !/(?:^|_)(?:reason|because|due_to)(?:_|$)/.test(p));
  };
}

// A personal question can ask for an attribute of a named person, of the
// speaker, or of a person/pet reached through a relationship. Exact fields
// may be searchable by synonyms without admitting everybody else's answer.
// Work over the bounded candidate pool and keep scope in every link key.
export function personalRecallFocus(query: string, plan: RecallPlan, lookup: PersonalLookup) {
  const age=specificAge(query,plan,lookup.self);
  if (age) return {exactAttribute:true,candidate:age,select:<T extends Claim>(rows:T[])=>rows.filter(age)};
  const mentions = recallMentions(query);
  const person = (label: string) => normalizedPredicate(label.replaceAll('’', "'"));
  const owner = plan.owner && person(plan.owner);
  const owners = new Set([owner, plan.question?.coOwner && person(plan.question.coOwner)]);
  const owned = (m: Claim) => owners.has(person(m.subject));
  const request = plan.question && requestedClaim(plan,query);
  const attributes = plan.facets.filter(f => ['birth','color','breed','name'].includes(f));
  const relatives = plan.facets.filter(f => ['parent','spouse','child','sibling'].includes(f));
  const pronoun = plan.question?.pronoun ?? (!owner && attributes.length > 0 && /\b(?:he|she|they|his|her|their|its)\b/i.test(query));
  const plural = !request && /\b(?:and|both)\b.+\btheir\b/i.test(query);
  const local = plan.question?.antecedent ?? (plural ? query : undefined);
  const anchor = local ? recallMentions(local) : undefined;
  const grounded = (m: Claim) => anchor ? anchor(m.subject) : lookup.contextSubject(m);
  const addressed = (m: Claim) => owner ? owned(m) : pronoun ? grounded(m) : !request && mentions(m.subject);
  const personal = plan.mode !== 'profile' && plan.mode !== 'domain'
    && plan.facets.length === attributes.length + relatives.length
    && plan.topics.every(t => ['family','pet','vehicle'].includes(t));
  const linked = owner && (plan.question?.linked ?? (personal && (plan.requiredType || relatives.length)));
  const attribute = { ...plan, facets: attributes, owner: undefined, requiredType: undefined };
  const relative = { ...plan, facets: relatives };
  const asksPlace = /\b(?:where|birth ?place|place of birth)\b/i.test(query);
  const field = (m: Claim) => {
    if (attributes.length === 1 && attributes[0] === 'birth') {
      const predicate=normalizedPredicate(m.predicate);
      if (/\bbirthday [\p{L}-]+/iu.test(query) && !/\bbirthday (?:of|for|on|is|was|again|today|please)\b/i.test(query)) {
        const event=/\bbirthday ([\p{L}-]+)/iu.exec(query)![1];
        return predicate.split("_").includes("birthday") && predicate.split("_").includes(normalizedPredicate(event));
      }
      return asksPlace ? placeOfBirth.test(predicate) :
        birthField.test(predicate) || /\b(?:age|how old)\b/i.test(query) && ageField.test(predicate);
    }
    return matchesRequestedFacet(m, attribute, lookup.info(m));
  };
  const ownership = (m: Claim) => {
    const info = lookup.info(m);
    return Boolean(plan.requiredType && info.objectTypes.includes(plan.requiredType)
      && (info.signature.ownership || info.signature.topics.includes('vehicle')));
  };
  const sibling = relatives.length === 1 && relatives[0] === 'sibling' &&
    !/\b(?:sibling|and|or)\b/i.test(query) && query.match(/\b(sister|brother)\b/i)?.[1].toLowerCase();
  const link = (m: Claim) => owned(m) && (sibling
    ? normalizedPredicate(m.predicate) === 'has_' + sibling
    : relatives.length ? matchesRequestedFacet(m, relative, lookup.info(m)) : ownership(m));
  const viaRelative = Boolean(relatives.length === 1 && plan.requiredType && /['’]s\s+[\p{L}-]+(?:['’]s)?\b/iu.test(query));
  const queryWords = new Set(queryTerms(query).map(inflection));
  const predicateMatch = (m: Claim) => queryTerms(m.predicate.replaceAll('_', ' ')).some(term =>
    queryWords.has(inflection(term)) && (!linked || !/^(?:sibling|sister|brother|child|parent|father|mother|wife|husband|spouse|dog|cat|pet)$/.test(term)));
  const property = (m: Claim, effective = false) => request ? request.matches(m, effective)
    : plan.relative?.field ? normalizedPredicate(m.predicate) === normalizedPredicate(plan.relative.field)
    : plan.relative?.action ? queryTerms(m.predicate.replaceAll('_',' ')).map(inflection).includes(inflection(plan.relative.action))
    : attributes.length ? field(m) : predicateMatch(m);
  const plainOwner = owner && personal && !plan.facets.length && !plan.topics.length;
  const candidate = (m: Claim) => {
    if (plan.relative) return Boolean(relativeEdge(plan.relative,m)) || property(m);
    if (!request && !personal) return false;
    if (linked) return link(m) || (viaRelative && ownership(m)) || property(m);
    if (pronoun) return grounded(m);
    if (request) return addressed(m) && property(m);
    if (attributes.length) return addressed(m) && field(m);
    return Boolean(plainOwner && owned(m) && predicateMatch(m));
  };
  // Only call with effective, supported claims. Null retains the normal
  // lexical/semantic selection. An empty array means the slot was unfilled.
  function select<T extends Claim>(rows: T[]): T[] | null {
    if (plan.relative) {
      // Resolve the person before inspecting their attributes. A second
      // eligible friend without a job on file is still a second friend.
      const people = new Map<string, {edge:T, binding:"target"|"sibling"|"descriptor"}>();
      for (const edge of rows) {
        const binding = relativeEdge(plan.relative, edge, true);
        if (!binding) continue;
        const target = lookup.target(edge);
        if (binding === "sibling" && !target || binding === "descriptor" && target) continue;
        // A directly asserted literal can answer a name question, never
        // serve as a graph target for another property.
        const id = binding === "target" ? target ?? edge.id : edge.subject_id;
        const key = edge.scope + "\n" + id;
        if (!people.has(key) || people.get(key)?.binding === "descriptor") people.set(key, {edge,binding});
      }
      if (people.size !== 1) return [];
      const [[id,{edge,binding}]] = people;
      if (plan.relative.identity) return [edge];
      const answers = rows.filter(m => m.id !== edge.id && m.scope + "\n" + m.subject_id === id && property(m,true));
      for (const m of answers) lookup.dependsOn(m, edge, binding === "target" ? "target" : "sibling");
      // Keep exact subject descriptions as internal proof. Structured
      // relationship edges can also help the caller interpret the answer.
      if (answers.length && binding !== "descriptor") answers.push(edge);
      return answers;
    }
    if (pronoun) rows = namedSubjects(rows.filter(grounded), local ? [local] : plan.context, plural);
    if (request && !linked) {
      const direct = rows.filter(m => addressed(m) && property(m, true));
      if (request.product && direct.length > 1) {
        const field = request.product.feature;
        const explicit = direct.filter(m => category(m.predicate).replaceAll("flavour","flavor").split("_").includes(field));
        return explicit.length === 1 ? explicit : [];
      }
      if (request.referent && new Set(direct.map(m => normalizedPredicate(m.object))).size > 1) return [];
      return direct;
    }
    if (!personal && !linked) return null;
    if (linked) {
      const parents = new Map<T, T>();
      function follow(edges: T[], matches: (row: T) => boolean) {
        const targets = new Map<string, T>();
        for (const edge of edges) {
          const id = !edge.conflict && lookup.target(edge);
          if (id) targets.set(edge.scope + '\n' + id, edge);
        }
        return rows.filter(m => {
          const parent = targets.get(m.scope + '\n' + m.subject_id);
          if (!parent || !matches(m)) return false;
          parents.set(m, parent);
          return true;
        });
      }
      let links = rows.filter(link);
      if (viaRelative) links = follow(links, ownership);
      // A direct typed relation may supply the name even without separate
      // properties. Literal labels can be read but never traversed.
      const identity = !request && attributes.length === 1 && attributes[0] === 'name';
      const related = identity ? links : follow(links, m => property(m, true));
      const answers = new Set(related.length || request || attributes.length ? related : links);
      for (const row of answers) {
        const edge = parents.get(row);
        if (!edge) continue;
        lookup.dependsOn(row, edge);
        answers.add(edge);
      }
      return [...answers];
    }
    if (attributes.length) {
      const direct = rows.filter(m => addressed(m) && field(m));
      // An explicit question about a missing attribute stays unanswered.
      // A keyword search can still locate an open predicate or paraphrase.
      const asks = /\?|\b(?:what|which|whose|when|how|who|tell me|remind me)\b/i.test(query);
      return direct.length || owner || pronoun || asks && rows.some(m => mentions(m.subject)) ? direct : null;
    }
    if (plainOwner) {
      const requested = rows.filter(predicateMatch);
      const direct = requested.filter(owned);
      if (direct.length) return direct;
      if (requested.length && !rows.some(m => mentions(m.subject))) return [];
    }
    return null;
  }
  // A typed path to a relative or pet already proves both the subject
  // and the field. A second search on the owner's words can lose the
  // answer or substitute an unrelated age.
  const exactAttribute=Boolean(linked && attributes.length===1 && attributes[0]==="birth");
  return { candidate, select, exactAttribute, eventFilter:birthEventFilter(query,plan) };
}

const personalFields = new Set(Object.values(PERSONAL_FIELDS).flat());

// A topic can find candidates but cannot identify whose facts to supply.
// Require a complete request. "Tell me about work permits" asks for a
// different answer from "tell me about my work".
export function topicRecallFocus(query: string, plan: RecallPlan, self: string | undefined, lookup: {
  context: (m: Claim) => boolean;
  target: PersonalLookup['target'];
  dependsOn: PersonalLookup['dependsOn'];
  legacyFollowup: boolean;
  semanticMin?: number;
}) {
  const q = query.normalize('NFKC').trim().toLowerCase().replaceAll('’', "'")
    .replace(/[?!.]+$/, '').replace(/\s+/g, ' ')
    .replace(/^(?:let's talk about work[.!?]+ |(?:can|would|could) you )?(?:please )?/, '')
    .replace(/ (?:now|today|again|these days|right now)$/, '');
  const topic = q
    .replace(/^(?:(?:give me )?(?:an? )?(?:overview|summary) of|(?:let's )?talk about|tell me about|discuss|summari[sz]e|remind me (?:of|about)|list|show me) /, '')
    .replace(/^(?:what|how) (?:do you (?:know|remember)|did i (?:tell you|say)|have i (?:said|told you)) about /, '')
    .replace(/^do you (?:remember|know) /, '');
  const requested = topic.replace(/^(?:what|who)(?:'s| is| are| was| were| about)(?: in)? /, '');
  const field = /^(?:my|our) (?:(?:current|active|daily|main|previous|former) ){0,2}(\w+)(?: like| on it)?$/.exec(requested);
  const overview = /^(?:my|our) (?:current |active )?work(?: overview| details| projects| history)?$/.test(requested)
    || /^(?:work overview|work details|what am i (?:currently )?(?:working on|building|developing))$/.test(q)
    || topic!==q && topic==='work';
  const namedWork = /^what is (.+?) (?:currently )?(?:working on|building|developing)$/.exec(q)?.[1];
  const own = overview || !!field && textTopics(field[1]).some(t=>plan.topics.includes(t))
    || /^who am i married to$|^where (?:am|was) i (?:at )?(?:in|with) (?:my )?work\b/.test(q)
    || plan.facets.includes('name') && !!plan.requiredType && !plan.owner;
  const mentioned = recallMentions(query);
  const owner = plan.owner && mentioned(plan.owner) ? normalizedPredicate(plan.owner) : undefined;
  const contextual = plan.facets.length || /^(?:his|her|their|its)\b/.test(requested);
  const specific = new Set(queryTerms(q).filter(t=>!textTopics(t).length));
  function matches(m: Claim & {lexical?:number;semantic?:number}) {
    const subject = normalizedPredicate(m.subject);
    if (owner) return subject===owner;
    if (namedWork) return subject===normalizedPredicate(namedWork);
    if (own && subject===self || contextual && lookup.context(m)) return true;
    const named = mentioned(m.subject);
    if (named && plan.facets.length) return true;
    // A public task can match an open predicate on independent evidence.
    // "Printer jobs" can refer to a queue without inviting anyone's employer.
    if (predicateSignature(m.predicate).topics.length || personalFields.has(normalizedPredicate(m.predicate))) return false;
    return named || lookup.semanticMin!==undefined && (m.semantic??0)>=lookup.semanticMin
      || (m.lexical??0)>=0.34 && queryTerms(m.predicate.replaceAll('_',' ')+' '+m.object).some(t=>specific.has(t));
  }
  function select<T extends Claim & {semantic?:number}>(rows:T[]) {
    const selected = new Set(rows.filter(matches));
    // A work overview may also need a project's decisions or responsibilities.
    // Keep the same-scope proof even when only the dependent line will fit.
    const projects = new Map<string,T>();
    if (overview || namedWork) for (const edge of selected) {
      if (edge.conflict || edge.historical || predicateSignature(edge.predicate).facet!=='project') continue;
      const target = lookup.target(edge);
      if (target) projects.set(edge.scope+'\n'+target, edge);
    }
    // Legacy unscoped follow-ups can lack an explicit owner name. Don't
    // resolve them across multiple candidates or an agent-private scope.
    if (lookup.legacyFollowup && !selected.size) {
      const shared = rows.filter(m=>!m.scope.startsWith('agent:'));
      if (new Set(shared.map(m=>m.scope+'\n'+m.subject_id)).size===1) for (const m of shared) selected.add(m);
    }
    return rows.filter(m=>{
      if (selected.has(m)) return true;
      const proof = projects.get(m.scope+'\n'+m.subject_id);
      if (!proof) return false;
      const {facet} = predicateSignature(m.predicate);
      if (facet==='decision' || facet==='responsibility') {
        lookup.dependsOn(m,proof);
        return true;
      }
      return false;
    });
  }
  return { matches, select, summary:overview || !!field && /^(?:family|pets|languages|job|company|employer)$/.test(field[1]) };
}

const phrase=(text:string,label:string)=>{
 const needle=words(label).join(' ');
 return Boolean(needle)&&` ${words(text).join(' ')} `.includes(` ${needle} `);
};

// A named operational/entity question must not widen to every fact sharing the
// owner or a generic domain. Derive labels only from authorized, effective
// candidates. Declarations, broad profiles and ungrounded semantic aliases keep
// ordinary semantic admission; topic identifiers are still ranking hints only.
export function usesNamedRecallFocus(query:string){
 return /\b(?:check|inspect|verify|health|relationship\s+with)\b|\bworking\s+(?:as expected|properly|correctly|well|fine|at all)\b/i.test(query);
}
export function namedRecallFocus(query:string,rows:any[],owner?:string){
 if(!usesNamedRecallFocus(query))return [] as string[];
 const labels=new Set<string>();
 for(const row of rows)for(const label of [row.subject,...(row.objectEntity?[row.object]:[])]){
  if(typeof label!=='string'||label.length>100||words(label).length>6||!queryTerms(label).length)continue;
  if(owner&&words(owner).join(' ')===words(label).join(' '))continue;
  if(phrase(query,label))labels.add(label);
 }
 // Prefer the complete mentioned entity over a coincidentally matching suffix.
 return [...labels].filter(label=>![...labels].some(other=>other!==label&&phrase(other,label)));
}
export function matchesNamedRecallFocus(row:any,labels:string[]){
 return !labels.length||labels.some(label=>phrase(row.subject,label)||phrase(row.object,label));
}

// Observation time qualifies a plan; an open valid interval does not prove it
// was fulfilled or remains pending. This presentation never closes/retracts a
// source-backed relation or guesses which stage superseded another.
export function recallTemporalQualifier(m:any){
 if(m.historical||m.conflict)return null;
 const dates=(m.supports??[]).map((s:any)=>s.occurred_at).filter((s:any)=>typeof s==='string').sort();
 const date=String(dates.at(-1)??m.valid_from??'unknown').slice(0,10);
 if(prospectivePredicate(m.predicate)&&(predicateSignature(m.predicate).facet==='company'||normalizedPredicate(m.predicate)==='hopes_to_transition_to'))return `PLAN/EXPECTATION as of ${date}; fulfillment unverified`;
 if(/^(?:interviewing_with|discussing_compensation_with)$/.test(normalizedPredicate(m.predicate)))return `REPORTED STAGE as of ${date}; current status unverified`;
 if(/^(?:worked_at|interviewed_with|completed_interviews_with|received_offer_from)$/.test(normalizedPredicate(m.predicate)))return `PAST EVENT reported ${date}; not current status`;
 return null;
}
