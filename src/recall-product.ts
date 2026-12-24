import type { PersonalQuestion } from "./recall-query.ts";

type Product = { item: string; feature: string; person: string };
type Claim = {
  subject:string; object:string; kind:string; conflict?:boolean; derived?:number;
  supports?:{ role:string; author_id:string; excerpt?:string | null }[];
};

const feature = /^(?:flavor|color|size|scent|brand|format)$/;
const unit = /^(?:(?:a|an) (?:bag|packet|pack|box|bottle|tin|carton|can|tub|pot|cup|pair) of|some|a dozen|more|a|an) (.+)$/;
const person = /^\p{Lu}[\p{L}\p{M}'-]*(?: \p{Lu}[\p{L}\p{M}'-]*){0,3}$/u;
const shopping = /\b(?:get(?:ting)?|got|buy(?:ing)?|bought|bring(?:ing)?|brought|pick(?:ed|ing)? up|shopping|treating)\b/i;
const buying = /^i(?:(?:'m| am) (?:getting|buying|bringing|picking up|treating)| (?:got|bought|brought|picked up)| (?:will|(?:want|plan|need|have) to) (?:get|buy|bring|pick up)) /i;
const favor = /^(.+?) (?:is|was|will be) (?:covering (?:for me|my (?:break|shift|desk))|helping me(?: [\p{Ll}-]+)?|working late),? so (.+)$/u;
const normalized = (s:string) => s.normalize("NFKC").replaceAll("’","'").toLowerCase();
const spelling = (s:string) => s.replace(/\b(flavo|colo)ur\b/g,"$1r");
const validItem = (s:string) => /^[\p{Ll}][\p{Ll}\p{M}-]*(?: [\p{Ll}][\p{Ll}\p{M}-]*){0,3}$/u.test(s) &&
  !/\b(?:and|or|for|with|from|of|to|at|my|your|their|his|her|me|us|them|him|a|an|some)\b/.test(s);

// An offer followed by "Which size would she like?" can ask for a
// preference. Preserve a question boundary so it cannot establish a gift.
export function productFollowup(text:string) {
  const match = /^(.+)([.!?]) ((?:what|which)\b.+)$/i.exec(text);
  if (!match || match[2]!=="?" && !shopping.test(match[1])) return;
  const verb = /^(?:what|which) (\w+) (?:do|does|did|would) (?:she|he|they) (?:like|prefer|enjoy|love|hate|dislike)(?: best| least)?$/i;
  const noun = /^what(?:'s| is| was) (?:her|his|their) (?:favou?rite|preferred) (\w+)$/i;
  const ask = verb.exec(match[3]) ?? noun.exec(match[3]);
  if (ask && feature.test(spelling(normalized(ask[1]))))
    return [text, match[1], match[3].replace(/ would /i," does ")];
}

// Bind the complete item and recipient, independently of which claims
// happen to be available. Null blocks a generic fallback on an ambiguous
// purchase. Undefined leaves unrelated preference questions untouched.
export function productQuestion(query:string, q:PersonalQuestion): Product | null | undefined {
  if (q.field!=="favorite" || q.linked || q.coOwner || !q.about) return;
  const about = spelling(normalized(q.about));
  const named = /^(\w+) of (.+)$/.exec(about);
  const normal = /^(.+) (\w+)$/.exec(about);
  const item = named?.[2] ?? normal?.[1], property = named?.[1] ?? normal?.[2];
  const text = normalized(query).trim().replace(/\s+/g," ");
  if (item && property && feature.test(property) && validItem(item) && q.owner &&
      person.test(q.owner) && text.includes(normalized(q.owner)))
    return { item, feature:property, person:normalized(q.owner) };

  const prior = q.antecedent;
  if (!prior || !feature.test(about)) return;
  const prefix = normalized(prior);
  if (text.startsWith(prefix+"?")) return null;
  if (!shopping.test(prior)) return;
  // Getting married or getting tired is not an offer to buy something.
  if (!buying.test(prior) && /\b(?:get(?:ting)?|got)\b/i.test(prior) && !/\b(?:an?|some|more|for)\b/i.test(prior)) return;
  if (!text.startsWith(prefix+".") && !text.startsWith(prefix+"!")) return null;
  const exchange = favor.exec(prior);
  const frame = exchange?.[2] ?? prior;
  if (!buying.test(frame)) return null;
  const order = frame.replace(buying,"");
  let recipient, parcel;
  if (exchange) {
    const pronoun = /\b(he|his|she|her|they|their)\b/.exec(text.slice(prefix.length+1))?.[1];
    if (!pronoun) return null;
    const target = /^(?:he|his)$/.test(pronoun) ? "him" : /^(?:she|her)$/.test(pronoun) ? "her" : "them";
    if (!order.startsWith(target+" ")) return null;
    recipient = exchange[1];
    parcel = order.slice(target.length+1);
  } else {
    const beneficiary = /^(.+) for (.+)$/.exec(order);
    const buyer = /^(.+?) (\p{Ll}.+)$/u.exec(/ treating /i.test(frame) ? order.replace(" to "," ") : order);
    recipient = beneficiary?.[2] ?? buyer?.[1];
    parcel = beneficiary?.[1] ?? buyer?.[2];
  }
  const label = parcel && (unit.exec(parcel)?.[1] ?? parcel);
  if (!label || !validItem(label) || !recipient || !person.test(recipient) ||
      /^(?:he|she|they|i|we|you|my|your|him|her|them|the|us)\b/i.test(recipient)) return null;
  return { item:label, person:normalized(recipient), feature:about };
}

// A bare item preference may name a flavor, a size, a title or a brand.
// Accept explicit flavor wording, or a lowercase culinary description
// paired with a recognized food or drink. Preserve the real predicate.
const food = /\b(?:crisps?|chips?|snacks?|crackers?|muffins?|cakes?|biscuits?|cookies?|sweets?|candy|popcorn|yogh?urts?|ice cream|bars?|jelly beans|popsicles?|water|juice|soda|tea|coffee)$/;
const ingredient = /^(?:sea salt|salt|vinegar|pepper|chocolate|vanilla|lemon|lime|mint|orange|apple|mango|cherry|strawberry|peach|raspberry|cinnamon|honey|rose|lychee|lemongrass|caramel|blueberry|kiwi|garlic)$/;
function flavor(item:string, value:string) {
  if (/^[\p{Ll}-]+(?: [\p{Ll}-]+){0,3}[ -]flavou?red$/u.test(value)) return true;
  if (!food.test(item)) return false;
  const ingredients = value.split(/ and | & |-/);
  return ingredients.length<=2 && ingredients.every(s => ingredient.test(s));
}

// The predicate alone cannot identify a speaker, a guess or a quotation.
// Require one owner-authored assertion, optionally followed by a short
// sentence about buying or consuming it. Never treat that as a new fact.
const continuation = /^(?:i|we|she|he|they) (?:often |always |usually |also )?(?:brought|brings?|buys?|bought|gets?|got|picks? up|orders?|eats?|drinks?) (?:some|them|it)(?: [\p{Ll}]+){0,9}$/u;
const uncertain = /\b(?:not|never|no|maybe|unless|if|actually|wrong|incorrect|unsure|but|might|suppose|guess|think|perhaps|mistake|confused|changed?|instead|joking|kidding|made it up)\b/;
export function productMatches(request:Product, m:Claim, key:string, negative:boolean, effective:boolean) {
  const { item, feature, person } = request;
  if (normalized(m.subject)!==person) return false;
  const field = spelling(key.replaceAll("_"," "));
  const qualified = field===item+" "+feature || field===feature+" of "+item;
  if (!qualified && (negative || feature!=="flavor" || field!==item)) return false;
  if (!effective) return true;
  const support = m.supports?.[0];
  if (m.kind!=="assertion" || m.conflict || m.derived || m.supports?.length!==1 || !support?.excerpt ||
      support.role!=="user" || support.author_id!=="alex" || support.excerpt.length>360) return false;
  const value = normalized(m.object);
  const [line,more,...rest] = support.excerpt.trim().replace(/[.!]$/,"").split(/[.!] /);
  if (!qualified && (!line.endsWith(" "+value) || !flavor(item,value))) return false;
  if (rest.length || more && !continuation.test(normalized(more)) || uncertain.test(normalized(support.excerpt))) return false;
  const label = negative ? "least favorite" : "favorite";
  return spelling(normalized(line)).replace(/ (?:favourite|preferred) /," favorite ").replace(" are "," is ")===
    person+"'s "+label+" "+field+" is "+value;
}
