import { personalQuestion } from "./recall-query.ts";

// A narrower role entails its group, never the reverse. The other end of
// "daughter of" is a parent, with no evidence of a more specific role.
const group = new Map<string, string>();
const converse = new Map<string, string>();
for (const [family, inverse, ...roles] of [
  ["sibling", "sibling", "brother", "sister"],
  ["parent", "child", "mother", "father"],
  ["child", "parent", "son", "daughter"],
  ["grandparent", "grandchild", "grandmother", "grandfather"],
  ["grandchild", "grandparent", "grandson", "granddaughter"],
  ["spouse", "spouse", "wife", "husband"],
  ["cousin", "cousin"], ["friend", "friend"], ["partner", "partner"],
  ["aunt"], ["uncle"], ["niece"], ["nephew"], ["girlfriend"], ["boyfriend"], ["fiancé"], ["fiancée"],
]) {
  for (const role of [family,...roles]) group.set(role, family);
  if (inverse) converse.set(family, inverse);
}
const alias = new Map(Object.entries({
  mom:"mother", mum:"mother", dad:"father", grandma:"grandmother", granny:"grandmother",
  grandpa:"grandfather", granddad:"grandfather", auntie:"aunt", fiance:"fiancé", fiancee:"fiancée",
}));
const words = [...group.keys(), ...alias.keys()];
const rolePhrase = new RegExp("^(?:(former|previous|ex)[ -])?(only )?(?:(\\p{L}+(?: \\p{L}+)?) )??" +
  "(?:(step|half|great)[ -]?)?(" + words.join("|") + ")([ -]in[ -]law)?(?= |'s\\b|$)", "iu");
const normalize = (s:string) => s.normalize("NFKC").toLowerCase().replaceAll("’","'").replace(/\s+/g," ").trim();

function roleAtStart(s:string) {
  const match = rolePhrase.exec(s.toLowerCase());
  if (!match) return;
  const [,prior,only,qualifier,prefix,word,suffix] = match;
  const role = [prefix,alias.get(word) ?? word,suffix && "in law"].filter(Boolean).join(" ");
  return { role, word, qualifier, only:Boolean(only), former:Boolean(prior), length:match[0].length };
}

// Replace just the possessor phrase with # in the question template, then
// pass its head noun to the ordinary personal-field parser.
// A passing mention, as in "I told my friend where I work", is not a slot.
export function relativeQuestion(query:string, self?:string, possessive?:string) {
  if (query.length > 240) return;
  const q = query.replaceAll("’","'").trim().replace(/[?!.]+$/,"").replace(/\s+/g," ")
    .replace(/^.*[.!]\s+(?=(?:can|could|do|what|where|when|who|how)\b)/i,"")
    .replace(/^(?:(?:hey|hi|hello),? |and )?(?:(?:please |(?:can|could|do|would) you )?(?:remind me(?: of)?|tell me|know|remember|recall),? )?/i,"")
    .replace(/ (?:right now|today|now|again|currently|these days)$/i,"");
  const mine = /\bmy /i.exec(q);
  const owner = mine ? self : possessive?.replaceAll("’","'");
  const index = mine?.index ?? (owner ? q.indexOf(owner + "'s ") : -1);
  if (index < 0) return;
  const start = index + (mine ? mine[0].length : owner!.length + 3);
  const r = roleAtStart(q.slice(start));
  if (!r) return;
  let tail = q.slice(start + r.length);
  // “And who’s …” introduces another role. Without this check,
  // the possessive-name pattern below can consume “and who”.
  if (/^,? and who's my /i.test(tail)) return;
  const named = /^ (?:named |called )?([\p{L}\p{M}'-]+?(?: [\p{L}\p{M}'-]+?){0,3})(?='s\b)/u.exec(tail)
    ?? /^ (?:named |called )?(\p{Lu}[\p{L}\p{M}'-]*(?: \p{Lu}[\p{L}\p{M}'-]*){0,3})(?= [a-z]|$)/u.exec(tail);
  if (named) tail = tail.slice(named[0].length);

  // Preserve each qualifier on the correct side of the possessive. The
  // previous job of a current friend differs from a former friend's job.
  const frame = (q.slice(0,index) + "#" + tail).toLowerCase()
    .replace(/^(what|who)(?:'s| is| was) (?:the )?(.+) of #$/, "$1 is #'s $2")
    .replace(/^(what|who) #'s (.+) (is|was)$/, "$1 $3 #'s $2")
    .replace(/^what(?:'s| is) (?:the )?company # works for$/, "where does # work")
    .replace(/^what age is #$/, "how old is #")
    .replace(/^what # does( |$)/,"what does # do$1")
    .replace(/^where # (work|live)s$/, "where does # $1")
    .replace(/^who # is$/, "who is #")
    .replace(/^what(?: work)? does # (?:do|work as)$/,"what is #'s job")
    .replace(/^(?:where|who) is # (?:working|employed)(?: by)?$/,"where does # work");
  const request = personalQuestion(frame.replace("#",r.word), undefined, r.word);
  const question = request?.owner === r.word ? {...request, owner, linked:true} : undefined;
  const former = /^who (?:used to be #|was # (?:before|previously))$/.test(frame);
  const identity = former || /^(?:who(?:'s| is) #|what(?:'s| is) (?:#'s name|# called)|#'s name)$/.test(frame);
  const birth = /^(?:(?:(?:when|what)(?:'s| is| was) )?#'s (?:birthday|birth ?date|birth ?place|date of birth|place of birth|age)|(?:when|where) (?:was|is) # born|how old (?:is|was) #)$/.test(frame);
  const action = /^what(?: \w+)? does # (\w+)$/.exec(frame)?.[1];
  const field = /^(?:(?:what|who|where|when)(?:'s| is| was) )?#'s (\w+(?: \w+){0,3})$/.exec(frame)?.[1];
  if (!question && !identity && !birth && !action && !field) return;
  const terms = words.filter(w => {
    const role = alias.get(w) ?? w;
    return role===r.role || group.get(role)===r.role || converse.get(group.get(role)!)===r.role;
  });
  if (r.role==="spouse") terms.push("married");
  return {role:r.role, qualifier:r.qualifier, only:r.only, owner, question, identity, action, field:birth ? undefined : field, terms,
    former:former || r.former, name:named && normalize(named[1])};
}
type Relative = NonNullable<ReturnType<typeof relativeQuestion>>;
type Edge = {
  subject:string; predicate:string; object:string; kind:string; derived?:number;
  historical?:boolean; conflict?:boolean;
};

// Only a direct assertion can identify a person. A descriptor binds the
// subject of that assertion. It never turns a literal object into an entity.
export function relativeEdge(r:Relative, m:Edge, effective = false) {
  if (!r.owner || m.kind!=="assertion" || m.derived || m.conflict) return;
  const owner = normalize(r.owner), subject = normalize(m.subject), object = normalize(m.object);
  const p = normalize(m.predicate).replace(/[-_]+/g," ").replace(/^is (?:a |an |the )?/,"");
  const descriptor = /^(?:is|relation|relationship)$/.test(p);
  const forward = subject===owner;
  // One endpoint must be the owner. Descriptors carry the owner in the text.
  if (descriptor ? forward : forward===(object===owner)) return;
  if (r.name && r.name!==(forward ? object : subject)) return;
  // "has daughter" describes the object. "daughter of" describes
  // the subject. Resolve the owner first, then check the other endpoint.
  let value = p, fromSubject = true;
  if (descriptor) {
    if (object.startsWith(owner + "'s ")) value = object.slice(owner.length + 3).replace(/\.$/,"");
    else if (object.endsWith(" of " + owner)) value = object.slice(0,-owner.length-4).replace(/^an? /,"");
    else return;
  } else if (p.startsWith("has ")) {
    value = p.slice(4).replace(/^an? /,"");
    fromSubject = false;
  } else if (p.endsWith(" of")) value = p.slice(0,-3);
  else if (p==="married to") value = "spouse";
  else if (/(?:^| )friends with$/.test(p)) {
    value = p.replace(/friends with$/,"friend");
    fromSubject = subject!==owner;
  } else fromSubject = false;
  const actual = roleAtStart(value);
  if (!actual || actual.length!==value.length || effective && Boolean(actual.former || m.historical)!==r.former) return;
  if (actual.qualifier && !/^(?:best|close|closest|good|old|childhood|school|college|younger|older|eldest|youngest|oldest|little|big|paternal|maternal)$/.test(actual.qualifier)) return;
  if (r.only && !actual.only) return;
  const family = group.get(actual.role);
  if ((fromSubject ? subject : object) === owner) {
    if (!family || converse.get(family)!==r.role || r.qualifier || r.only) return;
  } else if ((r.role!==actual.role && r.role!==family) || r.qualifier && r.qualifier!==actual.qualifier) return;
  return descriptor ? "descriptor" : forward ? "target" : "sibling";
}
