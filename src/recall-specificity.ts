import type { RecallPlan } from "./entity-model.ts";
import { queryTerms } from "./memory-index.ts";
import { suppliesForPair, timelineRequest } from "./recall-query.ts";

type Claim = {
  id: string; scope: string; subject_id: string; subject: string; predicate: string;
  object: string; conflict?: boolean; historical?: boolean; semantic?: number;
  valid_to?: string | null;
  changes?: {type:string; effective_at:string; replacement_id?:string | null}[];
};
type Lookup = {
  self?: string;
  semanticMin: number;
  visiblePredicates: ReadonlySet<string>;
  contextSubject: (claim: Claim) => boolean;
  target: (claim: Claim) => string | undefined;
  dependsOn: (claim: Claim, edge: Claim, binding?: "target" | "sibling" | "inverse") => void;
};

// Inflections are useful on open predicates. Always compare entity labels
// literally so e.g. a person's name is never stemmed to another person's.
export function inflection(word: string) {
  if (!/^[a-z]{4,40}$/.test(word)) return word;
  return word.replace(/ies$/, "y").replace(/(ch|sh|ss|x|z)es$/, "$1")
    .replace(/([^siu])s$/, "$1").replace(/(at)(?:or|ion|ed|es|ing|e)$/, "$1")
    .replace(/^(\w{2,})([ntpr])\2(?:ed|ing)$/, "$1$2")
    .replace(/^(.{3,})(?:ing|ed)$/, "$1");
}
const terms = (s: string) => queryTerms(s.replaceAll("_", " ")).map(inflection);
const label = (s: string) => (s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(" ");

// These related words only disambiguate a relation on a grounded subject.
// They never add people or projects by themselves.
const relations: [RegExp, string[]][] = [
  [/^(?:who (?:supplies|supplied|provides|provided)|where (?:do|did) (?:i|we) (?:source|buy))\b/, ["supplier","supply","supplied","provider","provided","sourced"]],
  [/\b(?:borrow(?:s|ed|ing)?|loan(?:s|ed)?|lent|lend(?:ing)?)\b/, ["borrow", "loan", "lent", "lend"]],
  [/\b(?:fee|price|charge|cost|fare)s?\b/, ["fee", "price", "charge", "cost", "fare"]],
  [/^who (?:founded|established)\b/, ["founder", "cofounder", "founded", "established"]],
  [/\bwhat(?:'s| is| are) (?:in|inside)\b|\bwhat.{0,32} contain\b/, ["contain", "contents", "inventory"]],
  [/\bwhere\b.*\b(?:host(?:ing|ed)?|meet(?:ing)?|held|take place)\b/, ["venue", "location", "site", "address"]],
  [/\b(?:can|may|allowed|permitted)\b.*\bbring\b|\b(?:accept|allow|permit)(?:ed|s)?\b/, ["accept", "decline", "allow", "permit", "exclude", "prohibit", "ban"]],
  [/\b(?:start|begin)(?:s|ning|ing)?\b/, ["start", "begin"]],
  [/\b(?:end|finish)(?:s|es)?\b/, ["end", "finish"]],
  [/\b(?:cyclists?|bicycles?|bikes?)\b/, ["bike", "bicycle", "cycling"]],
];

const generic = new Set(["prefer", "time", "day", "date", "current", "previous", "former", "old", "ever", "now", "use", "before", "after", "then", "much", "many"]);
function requestedWords(query: string) {
  const keywords = new Set(terms(query).filter(word => !generic.has(word)));
  const related = new Set<string>();
  for (const [pattern, additions] of relations) if (pattern.test(query)) {
    for (const word of additions) related.add(inflection(word));
  }
  return { keywords, related };
}

// Resolve only the most specific whole names in a question. A shorter label
// remains valid when mentioned separately ("North Wing and Wing").
function explicitSubjects(text: string, labels: string[]) {
  const matches = new Set<string>();
  for (const name of [...new Set(labels)].sort((a,b) => b.length - a.length)) {
    if (!text.includes(" " + name + " ")) continue;
    matches.add(name);
    text = text.replaceAll(" " + name + " ", "  ");
  }
  return matches;
}

// Resolve singular pronouns only against records already in context. Use
// the latest explicit mention. A separate mention of a shorter name
// ("the recorder and the field recorder") keeps the reference ambiguous.
export function singleContextSubject<T extends {subject:string}>(rows: T[], context: string[]) {
  const names = rows.map(m => label(m.subject));
  for (let i = context.length - 1; i >= 0; i--) {
    const text = label(context[i]);
    const references = explicitSubjects(" " + text + " ", names);
    if (!references.size) continue;
    if (references.size > 1) break;
    // A shorter, eligible label cannot stand in for a missing full name
    // ("that red portrait" with evidence only for "portrait"). Avoid
    // consulting ineligible claims, including those from a later date.
    const name = [...references][0];
    if (text.endsWith(" " + name)) {
      const prefix = text.slice(0,-name.length-1);
      const modifiers = /\b(?:that|this|the|my|our) ((?:\S+ ){0,4}\S+)$/.exec(prefix)?.[1];
      if (modifiers && !/\b(?:the|my|our|is|was|are|were|and|in|on|at|for|from|with|to|of|by)\b/.test(modifiers)) break;
    }
    return rows.filter(m => references.has(label(m.subject)));
  }
  return [];
}

// A title is a property of the complete subject. "What was the school
// play called?" cannot use a different play's name, its author, or a
// sentence merely containing "called". Personal and pet questions retain
// their usual typed relationship lookup.
function titleQuestion(query: string, plan: RecallPlan, lookup: Lookup) {
  if (plan.question || plan.requiredType || plan.topics.includes("family") ||
      /[?;!]|\b(?:and|or|but)\b/.test(query)) return;
  const q = query.replace(/^(?:(?:can|could|would|do) you )?(?:please )?(?:remind me |remember |tell me )?/, "")
    .replace(/ (?:again|now|today|currently|before|previously|formerly)$/, "");
  const named = /^what(?:'s| is| was| are| were) (.+?) (?:called|named|titled|billed as|known as)$/.exec(q)
    ?? /^what (.+?) (?:is|was|are|were) (?:called|named|titled|billed as|known as)$/.exec(q)
    ?? /^what (?:did|do) (?:i|we) (?:call|name|title) (.+)$/.exec(q)
    ?? /^what (?:name|title) did (?:i|we) give (.+)$/.exec(q)
    ?? /^what(?:'s| is| was) (?:the )?(?:title|name) of (.+)$/.exec(q)
    ?? /^what(?:'s| is| was) (its) (?:name|title)$/.exec(q)
    ?? /^what(?:'s| is| was) (.+?)'s (?:name|title)$/.exec(q);
  if (!named) return;
  const subject = label(named[1].replace(/^(?:the|our|my|this|that) /, ""));
  const contextual = /^(?:it|its|that|this|them)$/.test(subject);
  if (!contextual && (!queryTerms(subject).length || /\b(?:you|your|his|her|their|he|she|that|which)\b/.test(subject))) return;
  const past = / (?:before|previously|formerly)$/.test(query);
  function candidate(m: Claim) {
    if (contextual ? !lookup.contextSubject(m) : label(m.subject).replace(/^the /,"") !== subject) return false;
    return /^(?:title|has title|titled|entitled|billed as|known as|name|named|has name|called|goes by|preferred name|nickname)$/.test(label(m.predicate));
  }
  function select<T extends Claim>(rows: T[]) {
    const matches = rows.filter(m => candidate(m) && Boolean(m.historical) === past);
    return contextual ? singleContextSubject(matches,plan.context) : matches;
  }
  return {candidate,select};
}

// Explicit "the <field> of <subject>" questions supply both boundaries.
// Matching just the head noun in a different field is insufficient.
function namedField(q: string, names:Set<string>) {
  if (/\b(?:and|or)\b/.test(q)) return;
  const noun = /^what(?:'s| is| are| was| were) (?:the )?(.+)$/.exec(q)?.[1];
  if (!noun) return;
  const parts = /^([^,]+?) (?:for|of) (?:the )?(.+)$/.exec(noun);
  const first = [...names].find(name => label(noun).startsWith(name + " "));
  const entity = parts?.[2] ?? first;
  if (!entity || /\b(?:in|on|at|of|for|with|about|from|that|when|if|during)\b/.test(entity)) return;
  const subject = label(entity.replace(/ (?:now|today|again|currently)$/, ""));
  // A ticket or archive reference in the "for" phrase can occur in the
  // evidence rather than as a graph subject. Do not misread the names in
  // the preceding description as a subject constraint in that case.
  if (parts && !names.has(subject) && /\b(?=[\p{L}\p{N}_-]*\p{N})[\p{L}\p{N}]+[_-][\p{L}\p{N}_-]+\b/u.test(entity)) return;
  const attributes = terms(parts?.[1] ?? label(noun).slice(entity.length)).filter(t => !generic.has(t));
  if (subject && attributes.length && attributes.length <= 5) return { subject, attributes };
}

// A requested measurement needs evidence of the requested dimension. A
// shared event name alone can give every other field a high cosine score.
// Recognize the role in a field or in prose, including a full time interval.
const opening = /\b(?:start(?:s|ed|ing)?|begins?|began|beginning|open(?:s|ed|ing)?)\b/;
const closing = /\b(?:end(?:s|ed|ing)?|finish(?:es|ed|ing)?|clos(?:e|es|ed|ing)|conclud(?:e|es|ed|ing)|until)\b/;
const appointment = /^(?:scheduled (?:for|at|on)|scheduled|event time|takes place (?:at|on))$/;
export function calendarValue(value:string, unit:string) {
  if (unit==="day" && /^(?:mon|tues|wednes|thurs|fri|satur|sun)days?(?:[ _](?:morning|afternoon|evening|night)s?)?$/i.test(value)) return true;
  return (unit==="day" || unit==="date") && /^\d{4}[-_]\d\d[-_]\d\d$/.test(value);
}
function measurementQuestion(q: string) {
  if (/\b(?:and|or)\b/.test(q)) return;
  const clock = /\b(?:when|what time|which (?:day|time|date))\b/.test(q);
  if (clock && opening.test(q) !== closing.test(q)) {
    const role = opening.test(q) ? opening : closing;
    return (m:Claim) => {
      const time = m.object.toLowerCase();
      const field = label(m.predicate);
      return role.test(field) ||
        role===opening && appointment.test(field) && /^(?:\d{1,2}:\d\d(?:\s*[ap]m)?|\d{1,2}\s*[ap]m|noon|midnight)(?:\s+[a-z]{2,5})?$/.test(time) ||
        role.test(time) && /\d|\b(?:noon|midnight|dawn|dusk)\b/.test(time) ||
        /\d(?::\d\d)?\s*(?:[ap]m)?\s*(?:[-–—]|to)\s*\d{1,2}(?::\d\d|\s*[ap]m)\b/.test(time);
    };
  }
  const date = /\bwhich (day|date) (?:is|was|are|were)\b/.exec(q);
  if (date) return (m:Claim) => {
    const field = label(m.predicate);
    return (appointment.test(field) || /^(?:(?:usual|event|scheduled|regular) )?(?:day|date)$/.test(field)) &&
      calendarValue(m.object,date[1]);
  };
  const count = /\bhow many (.+?) (?:are|were|does|did|do|can|will|at|in|on|have)\b/.exec(q);
  if (!count) return;
  const dimension = terms(count[1]);
  if (!dimension.length || dimension.length > 4) return;
  const occupancy = dimension.length === 1 && /^(?:seat|guest|attendee|person|people)$/.test(dimension[0]);
  return (m:Claim) => {
    const p = label(m.predicate);
    const keys = terms(p);
    if (occupancy && /^(?:(?:maximum|max|seating|room|guest|total) )?(?:capacity|occupancy|occupancy limit)$/.test(p)) return true;
    const value = terms(m.object);
    const quantity = /\d|\b(?:none|no|zero|one|two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand)\b/i.test(m.object);
    return dimension.every(word => keys.includes(word) || quantity && value.includes(word)) &&
      (quantity || keys.every(word => dimension.includes(word) || /^(?:count|number|total|quantity|capacity)$/.test(word)));
  };
}

// Keep a requested value distinct from the name of its holder. Questions
// about one action should not collect every other value of that action.
function singleAction(q: string) {
  if (/\b(?:and|or)\b/.test(q)) return;
  const subject = /^what (?:did|does) (?:the )?(.+?) ([a-z]{3,})$/.exec(q);
  const object = /^who ([a-z]{3,}(?:s|ed)) (?:the )?(.+)$/.exec(q);
  if (!subject && !object) return;
  const value = label(subject?.[1] ?? object![2]);
  const verb = subject?.[2] ?? object![1];
  if (/\b(?:you|your|our|my|about|for|from|that|when|if|during|before|after)\b/.test(value) ||
      !queryTerms(verb).length || value.split(" ").length > 4) return;
  return {value, subject: Boolean(subject), pronoun: /^(?:she|he|they|it)$/.test(value), verb:inflection(verb)};
}

// "Which camera did the ceramics teacher borrow?" identifies a person by
// their role. Look for incoming edges to that person, not every camera in
// the graph. Index expansion supplies relation words only.
export function describedActor(query: string) {
  if (query.length > 240) return;
  const q = label(query);
  const ask = /^(?:which|what)(?: (\w+))? (?:did|does) (?:the |our )(.+?) ([a-z]{3,}(?:er|or)) ([a-z]{3,})$/.exec(q);
  if (!ask || /\b(?:and|or)\b/.test(ask[2])) return;
  const [, kind, description, role, verb] = ask;
  const actions = verb === "borrow" ? ["borrow", "lend", "loan", "lent"] : [verb];
  const item = kind && !/^(?:item|thing|object)$/.test(kind) ? kind : undefined;
  return { item, description, role, actions };
}

function incoming(assertion: NonNullable<ReturnType<typeof describedActor>>, lookup: Lookup) {
  const {item, description, role, actions} = assertion;
  const actorWords = [role, role.slice(0,-1), role.slice(0,-2)].map(inflection);
  const verbs = actions.map(inflection);
  const actor = (m:Claim) => m.object.length <= 120 && label(m.object) === description &&
    !/_by$/.test(m.predicate) && terms(m.predicate).some(t => actorWords.includes(t));
  const answer = (m:Claim) => /_(?:to|by)$/.test(m.predicate) &&
    (!item || terms(m.subject).includes(inflection(item))) &&
    terms(m.predicate).some(t => verbs.includes(t));
  function select<T extends Claim>(rows:T[]) {
    const descriptors = rows.filter(m => !m.conflict && actor(m));
    if (descriptors.length !== 1) return [];
    const source = descriptors[0];
    const items = rows.filter(m => m.scope === source.scope && answer(m) && lookup.target(m) === source.subject_id);
    for (const m of items) lookup.dependsOn(m, source, "inverse");
    return items.length ? [...items,source] : [];
  }
  return {candidate:(m:Claim) => actor(m) || answer(m), select};
}

// A description can identify the subject without supplying its full name.
// Require a field and a value on the identifying claim, then follow only
// a sibling of that exact entity. A literal value never becomes a link.
function describedLocation(q: string, plan: RecallPlan, lookup: Lookup) {
  const clause = /(?:^|[.!]\s+)where(?:'s| is| are| can (?:i|we) find) (?:the |our |my )?(.+?) (?:which|that) (\w+) (.+)$/.exec(q);
  if (!clause) return;
  const [, kind, verb, value] = clause;
  const type = label(kind);
  const relative = /^(?:it|them|those|that)$/.test(value);
  const clue = relative ? q.slice(0, clause.index) || plan.context.at(-1) || "" : value;
  const wants = terms(clue).filter(t => !/^(?:need|want|find|look|borrow|get|some)$/.test(t));
  if (!type || !wants.length) return;
  const locator = /^(?:(?:is_)?(?:stored|placed|located|kept|hidden|left|based)(?:_|$)|(?:storage_)?location$|is_(?:in|at|under|on)$)/;
  const sibling = (m: Claim) => (" " + label(m.subject) + " ").includes(" " + type + " ");
  const describes = (m: Claim) => {
    if (!sibling(m) || !terms(m.predicate).includes(inflection(verb))) return false;
    const has = terms(m.object);
    return relative ? wants.some(t => has.includes(t)) : wants.every(t => has.includes(t));
  };
  const place = (m: Claim) => locator.test(m.predicate) && sibling(m);
  function select<T extends Claim>(rows:T[]) {
    const matches = rows.filter(m => !m.conflict && describes(m));
    if (matches.length !== 1) return [];
    const edge = matches[0];
    const answers = rows.filter(m => m.scope === edge.scope && m.subject_id === edge.subject_id && place(m));
    for (const m of answers) lookup.dependsOn(m,edge,"sibling");
    return answers.length ? [...answers, edge] : [];
  }
  return { candidate:(m: Claim) => place(m) || describes(m), select };
}

// Only resolve a pair in one recent, coordinated mention. A short label
// such as "windmill" for "windmill sails" must identify just one subject.
// Use the context for names alone. Supplies come from the supported claims.
function pairSupplies(context:string[]) {
  const message=(context.at(-1)??"").trim().toLowerCase().replaceAll("’","'")
    .replace(/[.!?]+$/,"").replace(/\s+/g," ")
    .replace(/^(?:it(?:'s| is)|they(?:'re| are)|(?:i|we) (?:need|have|want|picked|chose)|(?:i'm|we're) (?:doing|making|preparing)|let's (?:do|make|prepare)) /,"");
  const parts=message.split(/,? (?:and(?: then)?|plus|then) /);
  const pair=parts.length===2 ? parts.map(s=>label(s.replace(/^(?:the|our|my) /,"")
    .replace(/ (?:for|in|at|on) (?:today|tonight|tomorrow|this week)\b.*$| (?:today|tonight|tomorrow)$/,""))) : [];
  const matches=(name:string,ref:string) => ref===name || (ref.length>=5 && name.startsWith(ref+" ") &&
    !name.slice(ref.length+1).includes(" "));
  const candidate=(m:Claim)=>pair.some(ref=>matches(label(m.subject),ref));
  function select<T extends Claim>(rows:T[]) {
    if (pair.length!==2 || !pair.every(ref=>queryTerms(ref).length)) return [];
    const choices=pair.map(ref=>{
      const potential=rows.filter(m=>matches(label(m.subject),ref));
      const exact=potential.filter(m=>label(m.subject)===ref);
      const subjects=exact.length ? exact : potential;
      if (new Set(subjects.map(m=>m.scope+"\n"+m.subject_id)).size!==1) return [];
      return subjects.filter(m=>!m.conflict && !m.historical &&
        /^(?:made (?:with|from|of)|built (?:with|from)|uses|requires|needs|ingredients|parts|(?:required )?(?:materials|supplies|equipment|tools))$/.test(label(m.predicate)));
    });
    const [first,second]=choices;
    if (!first?.length || !second?.length || first[0].subject_id===second[0].subject_id) return [];
    // A partial reference needs an independent, complete name alongside
    // it in the same scope. Two guessed expansions cannot anchor each other.
    const complete=choices.filter(([m],i)=>label(m.subject)===pair[i]).length;
    if (!complete || complete===1 && first[0].scope!==second[0].scope) return [];
    return [first[0],second[0],...first.slice(1),...second.slice(1)];
  }
  return {candidate,select};
}

// "Alex runs on Friday" can just as easily describe exercise. In a plan,
// require a duty or an allocation of days between different people. Avoid
// binding a project name like "Friday Market" to the weekday.
const weekday=/^(?:mon|tues|wednes|thurs|fri|satur|sun)day$/;
function assignsDay(value:string, day:string, holder:string) {
  if (value.length>480) return false;
  const duties=value.toLowerCase().split(/[,;.]| and /).flatMap(part=>{
    const entry=/^([\p{L}\p{M}'-]+(?: [\p{L}\p{M}'-]+){0,3}) (works?|covers?|runs?|takes?|handles?|is on duty) (?:on )?(?:every (?:other )?|alternate |all |the )?(\w+)(?: (?:alone|solo|(?:alongside|with) .+))?$/u.exec(part.trim());
    if (!entry) return [];
    const slot=entry[3].replace(/s$/,"");
    return weekday.test(slot) || slot==="rest" ? [{person:label(entry[1]),action:entry[2],slot}] : [];
  });
  const people=new Set(duties.map(d=>d.person));
  return people.has(holder) && duties.some(d=>d.slot===day) &&
    (people.size>1 || duties.some(d=>/^(?:works?|covers?|is on duty)$/.test(d.action)));
}

// Keep the entire assertion intact so the host can distinguish alternate
// from every week.
function weeklySchedule(q:string, self?:string) {
  if (!self) return;
  const question=q.replace(/ (?:now|these days|currently)$/,"");
  const match=/^do i (?:get|have) (?:every (?:other )?|alternate |all )?(\w+) off$/.exec(question)
    ?? /^(?:am i (?:off|on duty|scheduled|working)|do i work) (?:on |every (?:other )?|alternate )?(\w+)$/.exec(question);
  if (!match) return;
  const day=match[1].replace(/s$/,"");
  if (!weekday.test(day)) return;
  const holder=label(self);
  const candidate=(m:Claim)=>{
    if (label(m.subject)!==holder || !terms(m.object).includes(day)) return false;
    const p=label(m.predicate);
    if (/^(?:(?:work|duty|shift|staff|assigned) schedule|(?:(?:work|duty|weekly|staff|assigned) )?(?:rota|roster|shifts?)|(?:work|working|assigned) days?|days? off|on duty)$/.test(p)) return true;
    if (p==="works on") return terms(m.object).every(t=>weekday.test(t) || /^(?:alternate|every|other|all|only)$/.test(t));
    return /(?:^| )(?:plan|schedule)$/.test(p) && assignsDay(m.object,day,holder);
  };
  return {candidate,select:<T extends Claim>(rows:T[])=>rows.filter(m=>!m.historical && candidate(m))};
}

// Closed states can explain a change only along a supported, same-field
// sequence of actual replacements. A shared keyword or dates alone cannot
// connect them. Fence the chain even if the budget fits just one line.
function timeline(request:NonNullable<ReturnType<typeof timelineRequest>>, lookup:Lookup) {
  const field=" "+label(request.field);
  const about=" "+label(request.about)+" ";
  const candidate=(m:Claim)=> !!lookup.self && label(m.subject)===label(lookup.self) &&
    (" "+label(m.predicate)).endsWith(field);
  function select<T extends Claim>(rows:T[]) {
    const eligible=rows.filter(m=>candidate(m) && !m.conflict);
    const earlier=new Map<string,T[]>();
    for (const row of eligible) if (row.historical) {
      for (const change of row.changes??[]) {
        // Transitive later replacements do not count as the first closure.
        if (change.type!=="state_change" || !change.replacement_id || change.effective_at!==row.valid_to) continue;
        const id=change.replacement_id;
        if (!earlier.has(id)) earlier.set(id,[]);
        earlier.get(id)!.push(row);
      }
    }
    function chain(current:T) {
      const path=[current];
      while (earlier.has(path[0].id)) {
        const prior=earlier.get(path[0].id)!.filter(m=>m.scope===current.scope && m.subject_id===current.subject_id &&
          m.predicate===current.predicate);
        if (prior.length!==1 || path.includes(prior[0]) || path.length===12) return [];
        path.unshift(prior[0]);
      }
      return path;
    }
    const paths=eligible.filter(m=>!m.historical).map(chain)
      .filter(path=>path.length>1 && (" "+label(path[0].object)+" ").includes(about));
    if (paths.length!==1) return [];
    const path=paths[0];
    // The delivery fence visits each ID once. Closing the loop checks the
    // whole proof even if a later stage was the only line that fit.
    for (const [i,row] of path.entries()) lookup.dependsOn(row,path[(i+1)%path.length],"sibling");
    return path;
  }
  return {candidate,select};
}

// The normal recall path handles open discussion, semantic paraphrases,
// existing personal and work slots, and compound question paragraphs.
export function specificRecallFocus(query: string, plan: RecallPlan, lookup: Lookup) {
  const q = query.trim().normalize("NFKC").toLowerCase().replaceAll("’", "'").replace(/[?!.]+$/, "");
  if (q.length <= 240) {
    if (suppliesForPair(q)) return pairSupplies(plan.context);
    const schedule=weeklySchedule(q,lookup.self);
    if (schedule) return schedule;
    const title = titleQuestion(q,plan,lookup);
    if (title) return title;
  }
  const history=plan.includeHistory && timelineRequest(q);
  if (history) return timeline(history,lookup);
  if (q.length <= 320 && plan.mode === "general") {
    if (plan.actor) return incoming(plan.actor,lookup);
    const location = describedLocation(q,plan,lookup);
    if (location) return location;
  }
  const request = plan.mode === "general" && !plan.facets.length && q.length <= 320 &&
    (!plan.topics.length || plan.topics.every(topic => topic === "vehicle") && /\bpark(?:ing)?\b/.test(q)) &&
    /^(?:(?:(?:can|could|would) you )?(?:please )?(?:remind me |tell me )?)?(?:what|where|when|who|which|how|compare|and|is there|are there)\b/.test(q) &&
    !/[?;!]|\band (?:who|whom|what|which|how|when|where)\b/.test(q);
  if (!request) return {candidate: () => false, select: () => null};

  const text = " " + label(q) + " ";
  const self = lookup.self && /\b(?:i and|and i|both of us|my own)\b/.test(q) ? label(lookup.self) : null;
  const { keywords, related } = requestedWords(q);
  const action = singleAction(q);
  // A just-rejected homonym can still establish that the verb is a
  // structured field. Only consider predicates of visible, effective
  // claims. Never fall back to another field on the requested person.
  const knownAction = (verb:string) =>
    [...lookup.visiblePredicates].some(p=>terms(p).includes(verb));
  const measured = /\b(?:how many|when|what time|which (?:day|time|date))\b/.test(q);
  const measurements = new Map<string,ReturnType<typeof measurementQuestion>>();
  function measurement(subject:string) {
    if (!measured) return;
    if (!measurements.has(subject))
      measurements.set(subject, measurementQuestion(text.replaceAll(" " + subject + " ", " ")));
    return measurements.get(subject);
  }
  const fields = new Map<string,string[]>();
  const field = (m: Claim) => {
    if (!fields.has(m.predicate)) fields.set(m.predicate, terms(m.predicate));
    return fields.get(m.predicate)!;
  };
  function relation(m: Claim) {
    // Matching a subject's name inside a predicate is not independent evidence
    // for the field, especially for short location or organization labels.
    const subject = terms(m.subject);
    return field(m).some(term => (keywords.has(term) && !subject.includes(term)) || related.has(term));
  }
  const named = (m: Claim) => m.subject.length <= 100 && text.includes(" " + label(m.subject) + " ") && queryTerms(m.subject).length > 0;
  const candidate = (m: Claim) => (named(m) || lookup.contextSubject(m) || self === label(m.subject)) &&
    (relation(m) || measured && Boolean(measurement(label(m.subject))?.(m)));
  function select<T extends Claim>(rows: T[]): T[] | null {
    const semantic = () => rows.filter(m => (m.semantic ?? 0) >= lookup.semanticMin);
    const names = explicitSubjects(text, rows.filter(named).map(m => label(m.subject)));
    if (self) names.add(self);
    if (!names.size && plan.context.length) {
      const anchors = rows.filter(lookup.contextSubject).map(m => label(m.subject));
      for (const message of [...plan.context].reverse()) {
        const resolved = explicitSubjects(" " + label(message) + " ", anchors);
        if (!resolved.size) continue;
        if (resolved.size > 1 && !/\b(?:they|their|both|those)\b/.test(q)) return [];
        for (const name of resolved) names.add(name);
        break;
      }
    }
    if (action?.subject) {
      if (action.pronoun && !names.size) return [];
      // When a verb is independently grounded as a structured field, a
      // different owner of that same field cannot answer this question.
      // Unclassified paraphrases can still use ordinary semantic evidence.
      if (!action.pronoun && !names.has(action.value))
        return knownAction(action.verb) ? [] : semantic();
      if (!action.pronoun) {
        names.clear();
        names.add(action.value);
      }
    }
    if (action && !action.subject && !action.pronoun) {
      const literal = " " + action.value + " ";
      const matches = rows.filter(m => field(m).includes(action.verb) &&
        ((" " + label(m.object) + " ").includes(literal) || label(m.subject) === action.value));
      if (matches.length) return matches;
    }
    if (!names.size) return null;
    const namedRequest = namedField(q,names);
    const addressed = rows.filter(m => names.has(label(m.subject)));
    const dimension = measured && names.size === 1 && measurement([...names][0]);
    if (dimension) return addressed.filter(dimension);
    if (namedRequest) {
      const {subject,attributes} = namedRequest;
      const direct = addressed.filter(m => {
        if (label(m.subject) !== subject) return false;
        const data = [...field(m),...terms(m.object)];
        return attributes.every(t => data.includes(t)) || attributes.length === 1 && relation(m);
      });
      if (direct.length) return direct;
      // Shared modifiers of different fields (e.g. price vs deadline) do
      // not establish the whole requested property.
      if (attributes.length > 1 && addressed.some(m => field(m).some(t => attributes.includes(t)))) return [];
      return semantic().filter(m => label(m.subject) === subject);
    }
    const schedule = /^(when|where)(?:'s| is| are| was| were) (?:the )?(.+)$/.exec(q);
    if (schedule && names.has(label(schedule[2]))) {
      const property = schedule[1] === "when"
        ? /^(?:date|day|time|scheduled|starts?|ends?|begins?|finishes|opens?|closes?|occurs?)(?:_|$)/
        : /^(?:location|venue|site|address|place|held_at|hosted_at)(?:_|$)/;
      const matches = addressed.filter(m => property.test(m.predicate));
      return matches.length ? matches : semantic();
    }
    const direct = addressed.filter(relation);
    if (!direct.length) {
      if (action?.subject && knownAction(action.verb)) return [];
      // Asking for an absent number or time is a common source of unrelated
      // answers. Preserve configured semantic matches and free-text evidence.
      if (action || /^(?:how (?:many|late)|what time|when|which (?:date|day|time))\b/.test(q))
        return addressed.filter(m => (m.semantic ?? 0) >= lookup.semanticMin ||
          terms(m.object).some(t => keywords.has(t) && !terms(m.subject).includes(t)));
      return null;
    }
    // Keep an explicitly requested property of a typed relation, such as the
    // availability of the person who owns an event. The parent remains a
    // delivery dependency even if only the child's line fits the token budget.
    const selected = new Set(direct);
    for (const edge of direct) {
      const target = !edge.conflict && lookup.target(edge);
      if (!target) continue;
      for (const item of rows) {
        if (selected.has(item) || item.scope !== edge.scope || item.subject_id !== target || !relation(item)) continue;
        lookup.dependsOn(item, edge);
        selected.add(item);
      }
    }
    return [...selected];
  }
  return { candidate, select };
}
