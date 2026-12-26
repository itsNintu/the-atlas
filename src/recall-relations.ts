import { normalizedPredicate, PERSONAL_FIELDS } from "./entity-model.ts";
import { personalQuestion } from "./recall-query.ts";
import { singleContextSubject } from "./recall-specificity.ts";

type Change = { type: string; replacement_id?: string | null; effective_at: string };
type Claim = {
  id: string; scope: string; subject: string; predicate: string; object: string;
  historical?: boolean; valid_to?: string | null; changes?: Change[];
};
type Subject = {
  label: string; past: boolean; earliest?: boolean; explicitItem?: boolean; speakerItem?:boolean;
  placeType?: "storage" | "venue" | "residence" | "street"; exact?:boolean; attribute?: RegExp; inverse?: RegExp;
};
type Binding = Subject & { paired?:boolean; field: "lead" | "location" | "action";
  second?: Subject; successor?: string; predecessor?: string; forward?: RegExp; reverse?: RegExp; container?: string };

const label = (s: string) => s.normalize("NFKC").toLowerCase().replace(/['’]s\b/g, "")
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().replace(/^(?:the|my|our) /, "");

// A person who painted an object, its present keeper, and its owner are
// different participants. Match the role in the question in either direction.
// Unsupported verbs retain the general lexical and semantic retrieval path.
const roles: [RegExp,RegExp,RegExp][] = [
  [/^painted$/, /^(?:painted_by|painter|artist)$/, /^painted$/],
  [/^drew$/, /^(?:drawn_by|artist)$/, /^drew$/],
  [/^illustrated$/, /^(?:illustrated_by|illustrator)$/, /^illustrated$/],
  [/^sculpted$/, /^(?:sculpted_by|sculptor)$/, /^sculpted$/],
  [/^(?:wrote|authored|coauthored)$/, /^(?:written_by|authored_by|author|writer|coauthor)$/, /^(?:wrote|authored|coauthored)$/],
  [/^(?:named|titled)$/, /^(?:named_by|titled_by|title_chosen_by|name_chosen_by)$/, /^(?:chose_name_for|chose_title_for)$/],
  [/^composed$/, /^(?:composed_by|composer)$/, /^composed$/],
  [/^designed$/, /^(?:designed_by|designer|architect)$/, /^designed$/],
  [/^(?:built|constructed)$/, /^(?:built_by|builder|constructed_by)$/, /^(?:built|constructed)$/],
  [/^invented$/, /^(?:invented_by|inventor)$/, /^invented$/],
  [/^(?:created|made)$/, /^(?:creator|created_by|made_by|maker)$/, /^(?:created|made)$/],
  [/^(?:loan|lend|borrowed)$/, /^(?:borrower|borrowed_by|lent_to|loaned_to|on_loan_to)$/, /^(?:borrowed|borrowed_from_me|has_on_loan)$/],
  [/^(?:gave|gifted|donated)$/, /^(?:gift_from|given_by|donated_by|gifted_by|donor)$/, /^(?:gifted|gave|donated)$/],
  [/^(?:fixed|repaired)$/, /^(?:repaired_by|fixed_by|mechanic)$/, /^(?:fixed|repaired)$/],
  [/^(?:organized|organised)$/, /^(?:organi[sz]ed_by|organi[sz]er)$/, /^organi[sz]ed$/],
  [/^maintained$/, /^(?:maintained_by|maintainer)$/, /^maintained$/],
  [/^(?:supplied|provided)$/, /^(?:supplied_by|provided_by|supplier|provider)$/, /^(?:supplies|supplied|provides|provided)$/],
  [/^(?:bought|purchased)$/, /^(?:bought_by|purchased_by|buyer)$/, /^(?:bought|purchased)$/],
];

const pointer = /^(?:it|that|this|them)$/;
const place = /^(?:(?:is_)?(?:stored|kept|located|found|left|placed|hidden|lives?|based|sits?)(?:_(?:at|in|inside|under|on|by|near|with|behind|above|below))?|location|storage_location|is_(?:in|on|at|under)|venue|held_at|hosted_at|site|address)$/;
const previousField = /^(?:former|previous|formerly|past|used_to)_/;
const streetField=/^(?:street|street_name|street_address|address|located_(?:on|at)|is_on|location)$/;
function rightPlace(subject: Subject, predicate: string, object:string) {
  if (subject.placeType==="street")
    return streetField.test(predicate) && (/^street(?:_|$)/.test(predicate) ||
      /\b(?:street|st|road|rd|avenue|ave|drive|dr|lane|ln|way|place|pl|boulevard|blvd|court|square|crescent|terrace|parkway|row|highway)\b/i.test(object));
  if (subject.placeType === "storage") return !/^(?:venue|held_at|hosted_at|site|address)$/.test(predicate);
  if (subject.placeType === "venue") return !/^(?:is_)?(?:stored|kept|placed|left|hidden|storage_location)(?:_|$)/.test(predicate);
  return true;
}
const address=/^(?:(?:what|which) (?:street|road) (?:do (?:i|we) (?:want|need) for (.+)|(?:is|did (?:i|we) say) (.+?)(?: was| is)?(?: located)? on)|on (?:what|which) (?:street|road) is (.+)|what(?:'s| is) the street address (?:of|for) (.+))$/;
const objectPhrase=/^[\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,6}$/u;
const plainItem=(name:string)=>objectPhrase.test(name) &&
  !/\b(?:and|or|but|it|they|them|he|she|you|here|there|when|at|on|in|for|to|of|which|where|before|after|now|next|first|old)\b/.test(name);
// A named store's street and the place a personal item is kept can be
// requested together. Each needs its own subject, field and qualifier.
function locationClause(input: string): (Subject & {pastTense:boolean})|undefined {
  const clause = input.toLowerCase().replace(/^where's /,"where is ").replace(/^where'd /,"where did ")
    .replace(/^(?:have you seen|(?:could|can) you (?:please )?help me find) ((?:my|our|the) .+)$/,"where is $1")
    .replace(/^where was it (i|we) kept /,"where did $1 keep ")
    .replace(/ (?:again|right now|today|now|currently|these days)$/, "");
  const road=address.exec(clause)?.slice(1).find(Boolean);
  if (road && plainItem(road)) return {label:label(road), placeType:"street", exact:true, past:false, pastTense:false};
  const itemName=/^where do (?:i|we) (?:keep|find|store) (?:my|our|the) (.+)$/.exec(clause)?.[1];
  if (itemName && plainItem(itemName))
    return {label:label(itemName),placeType:"storage",exact:true,explicitItem:true,speakerItem:true,past:false,pastTense:false};
  const tail = / (?:before(?: (?:i|we) moved (?:it|them))?|previously|originally|back then)$/;
  // Embedded questions put the item before the verb ("remind me where
  // the camera was kept"). Keep the complete item in either word order.
  const q = clause.replace(tail, "")
    .replace(/^where (?:should|would|could|can) (i|we) (?:(?:look|search|check) for|find) /,"where do $1 keep ")
    .replace(/^where (?:have )?(i|we) (?:left|stored|put|stashed|hidden|packed) /,"where did $1 put ")
    .replace(/^where did (i|we) (?:stash|hide|pack) /,"where did $1 put ")
    .replace(/^where (.+?) (is|are|was|were)( (?:kept|stored|held|hosted|located|left))?$/, "where $2 $1$3")
    .replace(/^where (?:are we|am i) (?:holding|hosting) (.+)$/, "where is $1 held")
    .replace(/^where (?:are we|am i) (?:keeping|storing) (.+)$/, "where is $1 kept");
  // The place something was made is distinct from its storage location.
  const origin = /^where (?:is|was|are|were) (.+?) (?:made|built|manufactured|produced)$/.exec(q);
  if (origin) return { label:label(origin[1]), past:tail.test(clause), pastTense:false,
    attribute:/^(?:made|built|manufactured|produced)_(?:in|at)$/ };
  const where = /^where ((?:is|was|are|were) |(?:(?:do|did) )?(?:i|we) (?:(?:used? to|originally|previously) )?(?:store|keep|leave|left|put|place) )(.+?)( (?:(?:originally|previously) )?(?:stored|kept|held|hosted|located|left))?$/.exec(q);
  if (!where) return;
  const [,verb,item,passive = ""] = where;
  if (/^(?:it|them|i|we|you|they) /.test(item)) return;
  const modifiers = verb + passive;
  const placeType: Subject["placeType"] = /\b(?:held|hosted)\b/.test(modifiers) ? "venue" :
    /\b(?:store|keep|leave|left|put|place|kept|stored)\b/.test(modifiers) ? "storage" : undefined;
  const earliest = / originally$/.test(clause) || /\boriginally\b/.test(modifiers);
  return { label: label(item), placeType, earliest, past: earliest || tail.test(clause) || /\b(?:used? to|previously)\b/.test(modifiers),
    speakerItem: /\b(?:i|we)\b/.test(verb) || /^(?:my|our) /.test(item),
    explicitItem: Boolean(passive) || /\b(?:i|we)\b/.test(verb) || /^(?:the|my|our) /.test(item),
    pastTense: /^where (?:was|were|did) /.test(q) };
}

// Only the second clause can borrow a name from the first. Two explicit
// subjects keep their own time qualifiers. Narrow other fields only for
// explicit references to the same subject and an identified role.
function locationPair(q: string, self?: string): Binding | undefined {
  const clauses = q.split(/(?:[?.,;]\s*(?:and )?| and )(?=(?:where|who|when|what time|(?:what|which) (?:street|road))\b)/i);
  const parts = clauses.map(s=>s.toLowerCase());
  if (parts.length !== 2 || parts.some(s=>/[?;!]|\b(?:and|or|but)\b/i.test(s))) return;
  const a = locationClause(parts[0]);
  if (!a?.label) return;
  const who = /^who (\w+) (?:it|them)$/.exec(parts[1]);
  const when = /^(?:what time|when) (?:does|will) it (start|begin|end|finish)$/.exec(parts[1]);
  const actor = who && roles.find(([pattern]) => pattern.test(who[1]));
  const clock = when && (/^(?:start|begin)$/.test(when[1]) ?
    /^(?:starts?|begins?)(?:_at|_time)?$/ : /^(?:ends?|finish(?:es)?)(?:_at|_time)?$/);
  if (actor || clock) return {field:"location", ...a,
    second:{label:a.label, past:false, attribute:actor?.[1] ?? clock ?? undefined, inverse:actor?.[2]}};
  // "Where do they live now?" can mean the current storage place.
  // Borrow the item only from an explicit storage question. A named
  // resident or a new object is a different subject.
  const stored = a.placeType === "storage" && a.explicitItem && !pointer.test(a.label);
  const second = stored && /^where (?:do they live|does it live)$/.test(parts[1])
    ? "where is it" : parts[1];
  if (stored && /^where (?:do|does) .+ live$/.test(second)) {
    // Retain the first place even if the other resident can't be
    // identified. A relative or an unbound pronoun cannot name the owner.
    const resident = personalQuestion(clauses[1], self);
    return {field:"location", ...a,
      second:resident?.field==="residence" && resident.owner && !resident.linked
        ? {label:label(resident.owner),past:false,placeType:"residence"} : undefined};
  }
  const b = locationClause(second);
  if (!b?.label || pointer.test(a.label) && !pointer.test(b.label)) return;
  if (pointer.test(b.label) || (stored && b.label==="they")) b.label = a.label;
  if (a.label === b.label) {
    b.placeType ??= a.placeType;
    a.placeType ??= b.placeType;
  }
  if (!a.past && !b.past && a.pastTense !== b.pastTense) {
    a.past = a.pastTense;
    b.past = b.pastTense;
  }
  if (a.placeType==="street" || b.placeType==="street") return {field:"location", ...a, second:b};
  if (a.past === b.past && Boolean(a.attribute) === Boolean(b.attribute)) {
    if (stored && a.label===b.label && !b.attribute) return {field:"location", ...a};
    return;
  }
  return {field:"location", ...a, second:b};
}

// Only narrow, independently grounded questions. An incidental temporal
// adjective in a name ("Old Town") must not reopen a closed state.
function binding(query: string, self?: string): Binding | undefined {
  const q = query.normalize("NFKC").replaceAll("’", "'").trim().replace(/[?!.]+$/, "")
    .replace(/^.*[.!]\s+(?=(?:(?:can|could|do) you |please )?(?:remind|remember|where|who|(?:which|what) (?:street|road)))/i, "")
    .replace(/^(?:(?:can|could|do) you |please )?(?:remind me |remember |tell me |know |recall |any idea )(?=where\b)/i, "")
    .replace(/^(?:(?:can|could|do) you |please )?(?:remind me |remember )/i, "")
    .replace(/^where's /i, "where is ")
    .replace(/\s+(?:again|right now|today|now|currently|these days)$/i, "").replace(/\s+/g, " ");
  if (q.length <= 320 && /^(?:where|(?:what|which) (?:street|road)) /i.test(q)) {
    const pair = locationPair(q,self);
    if (pair) return {...pair, paired:true};
  }
  if (!q || q.length > 220 || /[?;!]|\b(?:and|or|but)\b/i.test(q)) return;
  const lead = /^who (?:(previously |formerly |used to |currently )?(runs?|ran|leads?|led|manages?|managed)|(?:is|was) (?:in charge of|(?:the )?(?:previous |former )?(?:lead|manager|head|director) (?:at|of|for))) (.+?)(?: before(?: (.+))?)?$/i.exec(q);
  if (lead) return { field:"lead", label:label(lead[3]), successor:lead[4] && label(lead[4]),
    past: /\b(previously|formerly|previous|former|used to|before|ran|led|managed|was)\b/i.test(q) };
  const handover = /^(?:who was (.+?)'s predecessor|whom? did (.+?) (?:replace|succeed|take over from)) (?:at|on|for|in) (.+)$/i.exec(q);
  if (handover) return { field:"lead", label:label(handover[3]), successor:label(handover[1] ?? handover[2]), past:true };
  const next = /^who (?:took over from|replaced|succeeded) (.+?)(?: (?:at|on|for|in) (.+))?$/i.exec(q);
  if (next) return { field:"lead", label:next[2] ? label(next[2]) : "it", predecessor:label(next[1]), past:true };
  const action = /^whom? (?:(?:did|do) (?:i|we) )?(\w+) (.+?)(?: to)?$/i.exec(q);
  if (action) {
    const role = roles.find(([pattern]) => pattern.test(action[1].toLowerCase()));
    if (role) return { field:"action", label:label(action[2]), past:false, forward:role[1], reverse:role[2] };
  }
  // The holder can appear on either side of the claim ("key kept in
  // the desk drawer" or "desk drawer contains key"). Require both
  // the complete item and the requested kind of holder.
  const held = /^(?:which|what) (drawer|locker|cupboard|cabinet|shelf|box|case|bag|room|bin|pocket) (?:holds|contains|stores|houses|(?:do i need to|should i) (?:check|look in) for) (.+)$/i.exec(q);
  if (held && /^(?:change|coins)$/i.test(held[2])) return;
  if (held) return {field:"action", exact:true, label:label(held[2]), past:false, container:held[1].toLowerCase(),
    forward:place, reverse:/^(?:holds|contains|stores|houses)$/};
  const where = locationClause(q);
  if (where) return { field:"location", ...where };
  const spot = /^what (?:is|was) (.+?)'s (old |former |previous )?(?:location|storage (?:spot|place|location))$/i.exec(q);
  if (spot) return { field:"location", label:label(spot[1]), past:Boolean(spot[2]) };
}

// "Who wrote the play?" has an exact, independently testable field.
// "Where was X invented?" cannot use the generic location fallback.
export function originRelation(query:string) {
  const r=binding(query);
  if (!r?.label || pointer.test(r.label)) return false;
  return r.field==="action" && !!r.forward && !r.container ||
    r.field==="location" && !!(r.attribute || r.second?.attribute);
}

// A state change joins two *supported* versions of a relation. Never infer
// succession from adjacent dates, a correction or a neighboring name.
export function relationFocus(query: string, inContext: (m: Claim) => boolean,
  depend: (claim: Claim, next: Claim) => void, recent: string[], self?: string) {
  const request = binding(query,self);
  // An exact item and two requested places leave no slot for a related
  // item's location, even when one or both answers are no longer recorded.
  const exactPlace = request?.exact || request?.second?.exact || !!request?.paired && request.placeType==="storage" &&
    request.explicitItem===true && !pointer.test(request.label);
  const previous = request?.past === true || request?.second?.past === true;
  const context = request && pointer.test(request.label);
  function sameItem(s:Subject|undefined,name:string) {
    if (!s) return false;
    // "Parking change" can mean parking coins. Keep every item
    // qualifier and restrict the reading to physical storage questions.
    return name===s.label || (s.placeType==="storage" || !!request?.container) &&
      name.endsWith(" coins") && name.slice(0,-5)+"change"===s.label;
  }
  // Speaker-subject claims can carry the complete item in the predicate
  // ("spare_key_location") or in the value ("spare key in the blue tin").
  // A shared adjective is not enough to answer another item's location.
  function holderItem(m:Claim,predicate:string) {
    const named=/^(.+?)_(?:storage_location|location|kept_in|stored_in|hidden_in|left_in|placed_in)$/.exec(predicate);
    if (named) return label(named[1]);
    if (!/^(?:keeps?|stores?|stored|kept|left|put|placed|hid|hidden|packed|stashed)$/.test(predicate)) return;
    return /^(.+?) (?:at|on|in|under|inside|above|behind|near|by|below|beside|between|with|outside|next to) .+$/.exec(label(m.object))?.[1].replace(/^(?:a|an) /,"");
  }
  function forItem(s:Subject|undefined) {
    return s?.explicitItem && !s.attribute && !context && (!s.placeType || s.placeType==="storage") &&
      !/\b(?:that|which|whom|who|contains?|holds?|with)\b/.test(s.label);
  }
  function keptBySpeaker(m:Claim, s:Subject|undefined, predicate:string) {
    if (!forItem(s) || !self || normalizedPredicate(m.subject)!==normalizedPredicate(self)) return false;
    const name=holderItem(m,predicate);
    return !!name && sameItem(s,name);
  }
  function onTopic(m: Claim) {
    if (!request?.label) return false;
    if (context) return inContext(m);
    const name = label(m.subject);
    return sameItem(request,name) || sameItem(request.second,name);
  }
  function candidate(m: Claim) {
    if (!request) return false;
    const p = normalizedPredicate(m.predicate).replace(previousField, "");
    if (request.field === "action") {
      const holder = (value:string) => !request.container || label(value).split(" ").includes(request.container);
      return Boolean((onTopic(m) && request.forward?.test(p) && holder(m.object))
        || (sameItem(request,label(m.object)) && request.reverse?.test(p) && holder(m.subject)));
    }
    if (!context && request.second?.inverse?.test(p) && label(m.object) === request.second.label) return true;
    if (keptBySpeaker(m,request,p) || keptBySpeaker(m,request.second,p)) return true;
    if (!onTopic(m)) return false;
    return request.field === "lead"
      ? /^(?:run_by|led_by|managed_by|headed_by|directed_by|lead|leader|manager|director|head|person_in_charge|team_lead|project_lead)$/.test(p)
      : place.test(p) || ((request.placeType==="street" || request.second?.placeType==="street") && streetField.test(p))
        || (request.second?.placeType==="residence" && PERSONAL_FIELDS.residence.includes(p))
        || Boolean(request.attribute?.test(p) || request.second?.attribute?.test(p));
  }
  function select<T extends Claim>(rows: T[]) {
    if (!request) return null;
    let matches = rows.filter(candidate);
    // Other locations, directional edges, aliases and unstructured claims
    // retain ordinary evidence admission when no structured relation applies.
    if (request.field === "action") return matches;
    if (!matches.length) {
      if (forItem(request) && rows.some(m=>holderItem(m,normalizedPredicate(m.predicate)))) return [];
      if (exactPlace || request.attribute || request.placeType && rows.some(onTopic)) return [];
      // A competing item's place does not fill an absent slot merely
      // because it has the same head noun ("box" vs "letter box").
      if (request.field === "location" && request.explicitItem && !context && request.label.includes(" ") &&
          !/\b(?:with|that|which|when|from|for|of|about|in|at|to)\b/.test(request.label) &&
          !rows.some(onTopic) && rows.some(m => place.test(normalizedPredicate(m.predicate)) &&
            label(m.subject).split(" ").at(-1) === request.label.split(" ").at(-1))) return [];
      return request.predecessor || request.successor || request.second ? [] : null;
    }
    if (context) matches = singleContextSubject(matches,recent);
    function answers(subject: Subject) {
      const selected = matches.filter(m => {
        const field = normalizedPredicate(m.predicate);
        if (Boolean(m.historical || previousField.test(field)) !== subject.past) return false;
        const p = field.replace(previousField, "");
        if (keptBySpeaker(m,subject,p)) return true;
        if (!context && subject.inverse?.test(p) && label(m.object) === subject.label) return true;
        if (!context && !sameItem(subject,label(m.subject))) return false;
        if (subject.placeType==="residence") return PERSONAL_FIELDS.residence.includes(p);
        if (subject.attribute) return subject.attribute.test(p);
        return (request?.field === "lead" || subject.placeType==="street" || place.test(p)) && rightPlace(subject,p,m.object);
      });
      if (subject.past) selected.sort((a,b) => (subject.earliest ? 1 : -1) * (a.valid_to ?? "").localeCompare(b.valid_to ?? ""));
      return selected;
    }
    const selected = answers(request);
    if (request.second) {
      const other = answers(request.second);
      // Give each clause a chance under a tight packet budget before
      // spending more on older supported states.
      return [...selected.slice(0,1),...other.slice(0,1),...selected.slice(1),...other.slice(1)];
    }
    const handsOver = (m:T,n:T) => n.scope === m.scope && m.changes?.some(c =>
      c.type === "state_change" && c.replacement_id === n.id && c.effective_at === m.valid_to);
    if (request.predecessor) return matches.filter(n => {
      const prior = selected.find(m => label(m.object) === request.predecessor && handsOver(m,n));
      if (prior) depend(n, prior);
      return Boolean(prior);
    });
    if (request.successor) return selected.filter(m => {
      const next = matches.find(n => label(n.object) === request.successor && handsOver(m,n));
      if (next) depend(m, next);
      return Boolean(next);
    });
    return selected;
  }
  // Do not backfill a failed action request with an unrelated property
  // of the very item whose origin the user is asking about.
  const exactAction=request?.field==="action" && !context && !request.container &&
    !/\b(?:i|we|me|us|who|that|which|when|where|while|for|of|from|in|at|with|by)\b/.test(request.label);
  // A second search for a detailed answer can include an unrelated
  // keeper claim even after the initial search abstained.
  const itemAllowed = request && forItem(request) && !request.second && plainItem(request.label)
    ? (m:Claim)=>{
        const predicate=normalizedPredicate(m.predicate).replace(previousField,"");
        const name=holderItem(m,predicate);
        if (name && !sameItem(request,label(m.subject)))
          return !!self && normalizedPredicate(m.subject)===normalizedPredicate(self) && sameItem(request,name);
        if (place.test(predicate) && !/^(?:venue|held_at|hosted_at|site|address)$/.test(predicate)) {
          if (sameItem(request,label(m.subject))) return true;
          // A keeper can also be the subject of “Pip stored necklace
          // in piano”. The name of the keeper is not a claim that the
          // speaker stored or owned the necklace.
          const preposition=/^(?:stored|kept|hidden|left|placed)_(\w+)$/.exec(predicate)?.[1];
          return !request.speakerItem && !!preposition &&
            label(m.object).startsWith(request.label+" "+preposition+" ");
        }
        return true;
      } : undefined;
  return { previous, candidate, select, exactPlace, exactAction, itemAllowed };
}
