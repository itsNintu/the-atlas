import { productFollowup } from "./recall-product.ts";
import { queryTerms } from './memory-index.ts';

// Focus the retrieval representation, never the durable source or its truth.
// Only recognizable wrappers are removed: qualifiers inside claims stay intact.
export function recallFocus(query: string): string {
  const control = /^(?:if no relevant (?:memory|evidence) is (?:supplied|available),? say you lack evidence|(?:answer from|use|only) automatically supplied (?:context|memory)(?: only)?(?:, keeping fiction fictional)?(?:; (?:do not call|no) tools,? (?:browse|browsing) or (?:save|saving) memory)?|(?:do not|don't|no)\s+(?:call\s+|use\s+)?tools(?:\s+or\s+builtin memory saves|[,; ]*(?:browse|browsing|or|and|save|saving|builtin|memory))*|(?:reply|respond|answer) only\s+["“][^"”]*["”]|acknowledge only)[.!]?$/i;
  const focus = query.split(/(?<=[.!?])\s+|\n+/u)
    .flatMap(sentence => sentence.split(/;\s*(?=(?:reply|respond|answer|acknowledge) only\b)/i))
    .filter(sentence => !control.test(sentence.trim())).join(' ').trim();
  return focus
    // A scenario label is useful; generic fiction/privacy/control vocabulary
    // otherwise makes independent new conversations look like old fixtures.
    // Preserve exact labels of any shape, not just coded topics or long names.
    .replace(/\b(?:private fictional|fictional(?: private)?(?: [\p{L}_-]+)?) archive ([\p{L}\p{N}_-]+)(?: only)?,? not [^:：.!?]+(?:real business(?: truth)?)\s*[:：]\s*/giu, '$1: ')
    .replace(/\bin (?:the )?fictional ([\p{L}\p{N}_-]+) archive\s*[,：:]\s*/giu, '$1: ')
    .replace(/\bin (?:that same|the same|our|the) (?:imaginary|fictional) archive,\s*/giu, '');
}
// A short, complete question ("Where is the spare key?") is not a greeting.
// Keep this deliberately narrow so a new topic in any language can be searched.
export function continuityOnly(query: string): boolean {
  const greeting = query.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').trim().replace(/\s+/gu, ' ');
  return /^(?:(?:hey|hi|hello|yo|hiya|howdy|greetings|good (?:morning|afternoon|evening))(?: there| again| everyone| friend| previous history)?|i(?: m| am) back|where (?:were we|did we leave off))$/.test(greeting);
}

// A numbered demonstrative in a materials question can refer to the two
// items just named. "Those two boxes" already supplies its own noun.
export function suppliesForPair(query:string) {
  if (query.length>220) return false;
  const q=query.trim().replace(/[?!.]+$/,"").replace(/\s+/g," ")
    .replace(/,? and (?:what do (?:i|we) do with|how do (?:i|we) use) each(?: one)?$/i,"");
  return /^(?:what|which)(?: (?:items|things|materials|tools|supplies|equipment|ingredients|parts|props))? (?:do|will|should) (?:i|we) (?:need|use|bring|pack|take|gather) for (?:those two|these two|both(?: of them)?)$/i.test(q);
}

// Require both endpoints of an explicit history question. A passing
// reference to a "first plan" does not ask for closed states.
export function timelineRequest(query:string) {
  if (query.length>260) return;
  const q=query.trim().replace(/[?!.]+$/,"").replaceAll("’","'").replace(/\s+/g," ");
  const match=/^how did (?:we|i) (?:get|go|move) from (?:my|our) (?:first|earliest|initial|original) ((?:[\p{L}-]+ ){0,2}(?:plan|arrangement|schedule|rota|setup)) (?:for|with|about) (.+?) to (?:the |our |my )?(.+)$/iu.exec(q);
  if (!match) return;
  const [,field,about,end]=match;
  if (!/^(?:(?:current|present|new) (?:plan|arrangement|schedule|rota|setup)|(?:plan|arrangement|schedule|rota|setup|one) (?:(?:we|i)(?:'ve got| have) )?(?:now|today)|where we are (?:now|today))$/i.test(end)) return;
  if (/^[\p{L}\p{N}][\p{L}\p{M}\p{N}'-]*(?: [\p{L}\p{N}][\p{L}\p{M}\p{N}'-]*){0,4}$/u.test(about) &&
      !/\b(?:and|or|from|to|them|it|him|her|us)\b/i.test(about) && queryTerms(about).length)
    return {field,about};
}

// Only explicit references and ordinary elliptical follow-ups inherit context.
// In particular, "that key" and "this afternoon" supply their own nouns.
export function needsRecallContext(query: string): boolean {
  return suppliesForPair(query)
    || /\b(?:it|its|she|he|her|his|they|them|their|theirs|him|former|latter)\b|\b(?:that|this|those|these)(?:\s+ones?)?\s*[?!.]*$|\b(?:that|this|the same) (?:one|person|project|place|company|time|thing|happen|occur|start|change)\b/i.test(query)
    || /^\s*who (?:took over from|replaced|succeeded)\b/i.test(query)
    || /^\s*(?:are you (?:still )?(?:in favou?r|against|opposed)|have you changed your mind|where do you stand(?: now)?)\s*[?!.]*$/i.test(query)
    || /^\s*(?:where|how|when|can|should|could|do|what)\b[^?!.]*\bthere\s*[?!.]*$/i.test(query)
    || /^\s*and the (?:[\p{L}\p{N}-]+\s+){0,3}[\p{L}\p{N}-]+\s*[?!.]*$/iu.test(query)
    || /^\s*(?:and\s+)?(?:then|why|how so|what (?:else|next|happened next)|(?:please )?(?:continue|go on|tell me more)|(?:what about |how about )?(?:the )?(?:name|age|breed|birthday|colou?r|owner|date|location))\s*[?!.]*$/i.test(query);
}

// Resolve direct personal questions and pairs asking for the same field.
// Declarations and open-ended requests stay on the general semantic path.
export type PersonalQuestion = {
  owner?: string;
  coOwner?: string;
  antecedent?: string;
  pronoun: boolean;
  linked: boolean;
  field: 'favorite' | 'attitude' | 'employer' | 'occupation' | 'residence' | 'allergy' | 'language';
  about?: string;
  qualifier?: string;
  past?: boolean;
  negative?: boolean;
};

// With explicit time alternatives, "on duty" can ask about a shift
// preference. Days, locations and actual assignments are different fields.
function shiftChoice(text: string) {
  const work = text.toLowerCase().replace(/^(?:to )?(?:be|being|go|going|work|working|take|taking|cover|covering) /,"");
  if (!/^(?:on duty )| shifts?$/.test(work) || !work.includes(" or ")) return false;
  const options = work.replace(/^on duty /,"").split(/, (?:or )?| or /);
  return options.length > 1 && options.every(option =>
    /^(?:(?:the|an|a) )?(?:first|second|last|early|late|opening|closing|morning|afternoon|evening|night|middle|(?:somewhere )?in (?:the middle|between))(?: shifts?)?$/.test(option));
}

export function personalQuestion(query: string, self?: string, possessive?: string, relationship = false): PersonalQuestion | undefined {
  if (!query || query.length > 240) return;
  let q = query.trim().replaceAll('’', "'").replace(/[?!.]+$/, '').replace(/\s+/g, ' ')
    .replace(/^(?:and |(?:please |can you |could you )?(?:remind me(?: of)?|do you remember|recall) )/i, '')
    .replace(/ (?:these days|right now|currently|again|today)$/i, '');
  // A trailing request can refer to an embedded question in the preamble.
  if (/[.!] (?:can you |could you )?remind me$/i.test(q))
    q = q.replace(/[.!] (?:can you |could you )?remind me$/i, '').replace(/^.*\b(?=where|how|what|which)/i, '');
  // A short preamble can ground a pronoun without importing a previous turn.
  const local = productFollowup(q) ?? /^(.+)[.!] ((?:what|where|who|which|how|does)\b.+)$/i.exec(q);
  if (local && /\b(?:he|she|they|his|her|their)\b/i.test(local[2])) q = local[2];
  // Coordinate two explicit requests only when the same field, tense and
  // qualification apply to both. Other combinations retain general recall.
  const clauses = q.split(/,? and (?=(?:where|who|what|which|how|does|do)\b)/i);
  if (clauses.length === 2 && !relationship) {
    const [a, b] = clauses.map(clause => personalQuestion(clause, self, possessive));
    if (a?.owner && b?.owner && a.field === b.field && a.about === b.about && a.qualifier === b.qualifier && a.past === b.past && a.negative === b.negative)
      return { ...a, coOwner: b.owner };
  }
  if (/[?;!]|\b(?:but|(?:and|or) (?:what|when|who|how|why|where|which|do|does|is|are|did|can))\b/i.test(q)) return;
  const past = /\b(?:back then|previously|used? to|did|before$)\b/i.test(q);
  q = q.replace(/ (?:back then|previously|before)$/i, '');
  // A typed relationship is resolved by the selector, never by treating
  // "my spouse" as a person's name or the speaker as their own spouse.
  const inner = relationship ? q.replace(/(\bmy|'s) [\p{L}-]+'s\b/iu, '$1') : q;
  const ask = (who: string, request: Pick<PersonalQuestion, 'field' | 'about' | 'qualifier' | 'negative' | 'past'>): PersonalQuestion | undefined => {
    const relative = relationship && /^my [\p{L}-]+$/iu.test(who);
    if (relative) who = 'my';
    const pronoun = /^(?:he|she|they|his|her|their)$/i.test(who);
    const speaker = /^(?:i|my)$/i.test(who);
    // A relationship ("my dog") needs a supported edge. Never interpret an
    // arbitrary phrase, a second-person agent question or a clause as a name.
    if (!speaker && !pronoun && (!/^[\p{L}][\p{L}\p{M}\p{N}'-]*(?: [\p{Lu}][\p{L}\p{M}\p{N}'-]*){0,4}$/u.test(who)
        || /^(?:you|it|we|this|that|they|my|the|your|their|our|his|her)\b/i.test(who))) return;
    return { ...request, past: past || request.past, linked: relative || inner !== q,
      pronoun, antecedent: pronoun ? local?.[1] : undefined, owner: pronoun ? undefined : speaker ? self : who };
  };
  const choice = /^(?:do|does|did|would) (.+?) (?:usually |generally |typically |normally )?(?:like|enjoy|prefer|rather) (.+)$/i.exec(q);
  if (choice && shiftChoice(choice[2])) return ask(choice[1], {field:'favorite',about:'shift'});
  const verb = /^(?:(?:what|which)(?: (.+?))? )?(?:do|does|did) (.+?) (?:still |really |not |use to |usually |generally |typically |normally |always )?(like|dislike|enjoy|love|hate|prefer|avoid)(?: (.+))?$/i.exec(q);
  if (verb) {
    const [, category, who, verbName, thing] = verb;
    const negative = /^(dislike|hate|avoid)$/i.test(verbName) || /\bnot\b/i.test(q);
    // In "which fruit does she like best?" the trailing superlative
    // qualifies the choice. It is not the thing she likes.
    const least = !negative && /^(?:the )?least$/i.test(thing);
    if (category && (!thing || least || /^(?:the )?(?:best|most)(?: of all)?$/i.test(thing)))
      return ask(who, { field: 'favorite', about: category.replace(/^(?:kind|type|sort) of /i, ''), negative:negative||least });
    // Keep the category even if the setting is unfamiliar. An attitude
    // toward the setting alone cannot answer which item was preferred.
    if (category && thing)
      return ask(who,{field:'favorite',about:category.replace(/^(?:kind|type|sort) of /i,''),qualifier:thing,negative});
    return ask(who, { field: 'attitude', about: thing, negative });
  }
  const feel = /^(?:how|what) (?:(?:do|does|did) )?(.+?) (?:feels?|thinks?) (?:about|of) (.+)$/i.exec(q);
  if (feel) return ask(feel[1], { field: 'attitude', about: feel[2] });
  const language = /^(?:what|which) languages? (?:(?:do|does|did) )?(.+?) speaks?$/i.exec(q);
  if (language) return ask(language[1],{field:'language'});
  const check = /^(?:do|does|did) (.+?) (?:still |currently |use to )?(work (?:at|for)|speak) (.+)$/i.exec(q);
  if (check) return ask(check[1], {field:/^speak$/i.test(check[2])?'language':'employer', about:check[3]});
  const job = /^what (?:does|did|do) (.+?) (?:use to )?do (?:for (?:work|a living)|professionally)$/i.exec(q)
    ?? /^(?:which|what) (?:jobs?|job titles?|roles?|occupations?|professions?) (?:do|does|did) (.+?) have$/i.exec(q)
    ?? /^(?:list|show me) (my|his|her|their|.+?'s) (?:current )?(?:jobs?|job titles?|roles?)$/i.exec(q)
    ?? /^what work (?:do|does|did) (.+?) do$/i.exec(q);
  if (job) return ask(job[1].replace(/'s$/i,''),{field:'occupation'});
  // "Who founded ... Works?" names an organization. A question about
  // who someone works for needs the auxiliary before the person's name.
  const work = /^(?:where|who(?= (?:do|does|did) )|(?:what|which) (?:company|city|country)) (?:(?:do|does|did) )?(.+?) (?:currently |use to )?(work|live)s?(?: for| at| in)?$/i.exec(q);
  if (work) return ask(work[1], { field: /^work$/i.test(work[2]) ? 'employer' : 'residence' });
  const allergic = /^what (?:am|is|are) (.+?) allergic to$/i.exec(q)
    ?? /^(?:do|does|did) (.+?) have (?:any |an |known |any known )?allerg(?:ies|y)$/i.exec(q)
    ?? /^(?:what|which) allerg(?:ies|y) (?:do|does|did) (.+?) have$/i.exec(q);
  if (allergic) return ask(allergic[1], { field: 'allergy' });
  const allergen = /^(?:am|is|are) (.+?) allergic to (.+)$/i.exec(q)
    ?? /^(?:do|does|did) (.+?) have (?:an |any )?allerg(?:ies|y) to (.+)$/i.exec(q);
  if (allergen) return ask(allergen[1], {
    field: 'allergy', about: /^(?:anything|something)$/i.test(allergen[2]) ? undefined : allergen[2]
  });

  const noun = /^(?:(?:what|who)(?:'s| is| was| are| about) )?(my|his|her|their|.+?'s) (?:(current|previous|former) )?(.+)$/i.exec(inner);
  if (!noun) return;
  const who = noun[1].replace(/'s$/i, '');
  if (who !== noun[1] && who !== possessive?.replaceAll('’', "'")) return;
  const previous = /^(?:previous|former)$/i.test(noun[2]);
  const field = noun[3].toLowerCase();
  const opinion = /^(?:opinion|stand|stance|view) (?:about|of|on) (.+)$/.exec(field);
  if (opinion) return ask(who, { field: 'attitude', about: opinion[1], past: previous });
  if (/^(?:employer|company|workplace)$/.test(field)) return ask(who, { field: 'employer', past: previous });
  if (/^(?:jobs?|job titles?|roles?|occupations?|professions?)(?: at work)?$/.test(field)) return ask(who, { field: 'occupation', past: previous });
  if (/^(?:allergies|allergy)$/.test(field)) return ask(who, { field: 'allergy', past: previous });
  const favorite = /^(?:favou?rite|preferred) (.+)$/.exec(field);
  if (favorite && !/[:.]|\b(?:is|was|were|are|has|had)\b/i.test(favorite[1])) {
    // "My favorite pen for signing letters" asks for the same category
    // and setting as "Which pen do I prefer for signing letters?"
    const scoped=/^(.+?) ((?:for|with|at|during|on|in|before|after) .+)$/i.exec(favorite[1]);
    return ask(who, { field: 'favorite', about: scoped?.[1] ?? favorite[1],
      ...(scoped ? {qualifier:scoped[2]} : {}), past: previous || /^(?:what|who) was /i.test(inner) });
  }
}

// FTS5 tokenizes underscores as separators. Keep the complete token for IDs
// and also admit words inside structured predicates such as "favorite_color".
export function claimTerms(m: { subject: string; predicate: string; object: string }): string[] {
  const text = `${m.subject} ${m.predicate} ${m.object}`;
  const terms = queryTerms(text);
  if (!m.predicate.includes('_')) return terms;
  return [...new Set([...terms, ...queryTerms(m.predicate.replaceAll('_', ' '))])];
}
export function asksAboutRecallProcess(query: string): boolean {
  // Positive process/history intent, not a default for all declarative intake.
  // 'evidence' alone can be domain evidence (corrosion, ownership, etc.).
  const inquiry = /\?|\b(?:what|how|why|when|did|was|is|were|could|had|explain|describe|summarize|review|tell|list|show|remind)\b/i.test(query);
  const historyQuestion = inquiry &&
    (/\b(?:you|your|assistant|inability|unable|couldn't|could not|failed|context|assessment|last time)\b/i.test(query) ||
     /\b(?:yesterday|last time|last (?:test|probe|run|session)|previous(?:ly)?|earlier|past)\b/i.test(query) && /\b(?:test|probe|run|session|failure|context|assessment|attempt)\b/i.test(query));
  return historyQuestion || /\b(?:answer|response|reply|conversation|limitations?|abstention|denials?|recall|retrieval|curation|processing)\b|\bwhat did\b.*\b(?:say|report)\b|\b(?:lack(?:ed)? evidence|no relevant memory)\b|\b(?:what happened|what went wrong|summarize|review|describe|tell me about)\b.*\b(?:test|probe|run|session|failure)\b|\bwhy\b.*\b(?:memory|evidence|context)\b/i.test(query);
}
export function isContextAvailabilityNote(m: {predicate:string;object:string;supports:{role:string}[]}): boolean {
  // These are legitimate historical response observations, but cannot answer
  // the domain question whose evidence was absent at the time. Never classify
  // domain negatives ("cobalt was never true") as lack-of-context observations.
  if (!m.supports.length || !m.supports.every(s => s.role === 'assistant')) return false;
  const absence = /\b(?:lack(?:ed|s)? (?:relevant )?evidence|(?:do not|don't|did not|didn't) have (?:any )?(?:relevant )?(?:evidence|memory|memories)|no relevant (?:memory|evidence)) in (?:the )?(?:automatically )?(?:supplied|available) (?:context|memory|memories)\b/i;
  const clauses = m.object.split(/\.\s+|[:;]\s*|\b(?:but|however|and|although|though|yet|whereas|while)\b|\s+[—–]\s*/i).map(s => s.trim()).filter(Boolean);
  const contextOnly = /^(?:this (?:answer )?(?:describes|records) (?:the )?available context\b|(?:it noted )?(?:the )?supplied memor(?:y|ies) concern|does not establish\b|(?:this is )?not\b.{0,70}\b(?:facts|knowledge)\b)/i;
  // Every clause must be about context availability, not just one disclaimer
  // somewhere in a useful mixed-content note. Affirmative relationships survive.
  // An absence phrase is insufficient if the same clause also carries an
  // independent assertion. Ambiguous comma/causal continuations stay eligible;
  // comma-or lists in a denial (owner, or true color) are still context-only.
  const availabilityClause = (c:string) => absence.test(c) &&
    !/[()\[\]]|,(?!\s*(?:or|not)\b)|\b(?:because|since)\b/i.test(c);
  return clauses.some(c => absence.test(c)) && clauses.every(c => availabilityClause(c) || contextOnly.test(c));
}
