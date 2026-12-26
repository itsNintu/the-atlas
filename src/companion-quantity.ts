import { completed } from "./companion-questions.ts";
import { past } from "./companion-actions.ts";
import { queryTerms } from "./memory-index.ts";

// Identify the amount in the speaker's own statement. A count does not
// establish a price or dimension, and the unit never identifies the item.
const one="(?:one|two|three|four|five|six|seven|eight|nine)";
const small="(?:"+one+"|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]"+one+")?)";
const digits="[0-9]{1,9}(?:\\.[0-9]{1,4})?";
export const amount="(?:zero|"+digits+"|(?:"+one+"|a) (?:hundred|thousand)(?: (?:and )?"+small+")?|"+small+")";
export const measuredAmount="(?:"+amount+"(?: and a (?:half|quarter))?|(?:half )?an?|a (?:half|quarter))";
export const distance="(?:"+measuredAmount+" |"+digits+")(?:(?:milli|centi|kilo)?met(?:er|re)s?|mm|cm|m|km|feet|foot|ft|inch(?:es)?|yards?|miles?)";
const units="(?:(?:tea|table)spoons?|cups?|pints?|quarts?|gallons?|(?:milli)?lit(?:er|re)s?|(?:milli|kilo)?grams?|pounds?|ounces?)";
const portion=new RegExp("^(?:"+measuredAmount+" "+units+" of |"+distance+" of |"+digits+" ?(?:tsp|tbsp|ml|kg|g|oz) (?:of )?)(.+)$");
export const measuredAction=/^(i|we) (?:had |actually |finally )?([a-z]+) (.+)$/;
export const irregular:Readonly<Record<string,string>>={...past,swim:"swam",sleep:"slept",sit:"sat",stand:"stood",hold:"held"};
export const finished=(verb:string,word:string)=>Object.hasOwn(irregular,verb) ? word===irregular[verb] : completed(verb,word);
const price="(?:[€$£¥₹] ?"+digits+"|"+amount+" (?:dollars?|pounds?|euros?|rupees?|pence|yen|cents?|baht))";
const action=/^how many ([\p{L}-]+(?: [\p{L}-]+){0,5}) did (i|we) ([a-z]{2,22})(?: ((?:(?:upstairs|downstairs|back|home|outside) )?(?:to|for|from|at|by|in|into|on|with|during) [\p{L}-]+(?:'s)?(?: [\p{L}-]+(?:'s)?){0,12}))?$/u;
const cost=/^(?:how much|what) did (i|we) (pay for|spend on) ((?:a|an|the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,8}|[\p{L}-]+(?: [\p{L}-]+){0,3}s)$/u;
const sale=/^how much did (i|we) sell ((?:the|an?|my|our) [\p{L}-]+(?: [\p{L}-]+){0,6}) for$/u;
const effort=/^how many (minutes|hours|days|weeks|months|years|tries|attempts) did it take (me|us) to ([a-z-]+ (?:an?|the|my|our) [a-z-]+(?: [a-z-]+){0,4})$/;
const measureUnit=new RegExp("^"+units+"$");
const axis=/^how (wide|long|tall|high|thick|deep) (was|is) (my|our|the) ([\p{L}-]+(?: [\p{L}-]+){0,6}?)$/u;
const helper=/^(.+) ([\p{L}-]+) (?:checked|measured)(?: for (me|us))?$/u;
const extra=/\b(?:if|an? example|never|not|no|another|extra|altogether|or|and|per|each|every|total|you|your|we|i|he|she|it|those|anything|everything|theirs|their|this|that|which|who|when|before|after|later|instead|did|would|will|could|should|can|may|suppose|imagine|some|yesterday|today|last|earlier|going|still|always|normally|usually|sometimes|times?)\b/;
const borrowed=/\b(?:for example|was an example|as (?:a|an) (?:joke|example|sample)|thought|think|maybe|intended|almost|unless|never|would|not|but|used to|supposed to|only if|correction|wrong|kidding|joking|estimated|about to|instead|perhaps|roughly|approximately|imagined|meant to)\b|n't\b/;
const tokens=(item:string)=>queryTerms(item).filter(s=>s.length>=3).slice(-1);
type Measured={
  terms:string[];
  named?:boolean;
  allowDetail?:boolean;
  denies?:(line:string)=>boolean;
  matches:(s:string,previous:string,original:string)=>boolean;
};

// An unspecified owner of the destination can be the actor. Never
// drop an explicit owner. The same variation applies to a denial.
export function ownDestination(destination:string,actor:string) {
  return destination.replace(/^([a-z]+) the /,"$1 "+(actor==="i"?"my":"our")+" ");
}

// "How much flour" leaves the unit open, but still requires a literal
// measure of that material. If a destination is named, it must be
// attached to the same verb. No amount comes from a container.
export function materialQuantity(actor:string,verb:string,item:string,rest:string) {
  if (!/^(?:pour|put|add|use|mix|stir|cook|bake|spread|sprinkle|collect|apply|spill)$/.test(verb) ||
      (rest && !/^ (?:in|into|on|onto|to|for|from|at|with) .+/.test(rest)) || extra.test(item+rest) ||
      /\b(?:of|money|cash|time|effort|work|weight|space)\b/.test(item)) return;
  const destination=rest.trim();
  return {terms:tokens(item),matches:(s:string)=>{
    const claim=measuredAction.exec(s);
    if (!claim || claim[1]!==actor || borrowed.test(s)) return false;
    const object=portion.exec(claim[3])?.[1];
    if (!destination) return object===item && completed(verb,claim[2]);
    if (!object?.startsWith(item+" ")) return false;
    const where=object.slice(item.length+1);
    if (completed(verb,claim[2]) && (where===destination || where===ownDestination(destination,actor))) return true;
    // Stirring a measured ingredient into a dish explicitly adds it.
    // The reverse does not establish how the addition was made.
    if (verb!=="add" || !destination.startsWith("to ") || !/^(?:stirred|mixed|folded|poured)$/.test(claim[2])) return false;
    const into="in"+destination;
    return where===into || where===ownDestination(into,actor);
  }};
}

function measured(ask:string,original:string):Measured|undefined {
  const count=action.exec(ask);
  if (count) {
    const [,item,actor,verb,setting]=count;
    if (extra.test(item+" "+verb+" "+(setting??""))) return;
    // A setting may come first. Match it exactly once and leave both
    // the amount and the complete item attached to the speaker's verb.
    // A reply can name the material in a requested unit, as in
    // "gallons of water". Keep countable utensils and containers literal.
    const substance=measureUnit.test(item) && !/cups?|spoons?/.test(item) && setting && /^(?:in|into|on) /.test(setting);
    const numeral=measureUnit.test(item) ? amount : "(?:"+amount+"|(?:"+amount+"|a) dozen)";
    const event=actor+" (?:had |actually |finally )?([a-z]+) "+numeral+" "+item+(substance?"(?: of [a-z-]+)?":"");
    const statement=new RegExp("^"+event+(setting?" "+setting:"")+"$");
    const leading=setting && /^(?:at|by|in|on|during) /.test(setting) ? new RegExp("^"+setting+",? "+event+"$") : undefined;
    return {terms:tokens(item),allowDetail:true,matches:s=>{
      const found=statement.exec(s)??leading?.exec(s);
      return !!found && (finished(verb,found[1]) || verb==="have" && found[1]==="had");
    }};
  }
  const payment=cost.exec(ask.replace(/^how much did (i|we) end up paying for /,"how much did $1 pay for "));
  if (payment) {
    const [,who,act,object]=payment;
    if (extra.test(object) || /^(?:in|on|at|from|before|after|when|during|with|by|to) /.test(object)) return;
    const paid=act==="pay for";
    const statement=new RegExp("^"+who+" (?:had |actually )?"+(paid?"paid ":"spent ")+price+(paid?" for ":" on ")+object+"$");
    // A denial of a different action or a different expense is not
    // a correction to this purchase. Keep other correction forms
    // (including "I was wrong about ...") under the normal veto.
    const denies=(line:string)=>{
      const negative=/^(?:(?:no|actually|correction), )?(i|we) (?:did not|didn't|never) (?:(?:actually|ever|really) ){0,2}([a-z]+) (.+)$/.exec(line);
      if (!negative) return true;
      const [,speaker,verb,rest]=negative;
      const tail=rest.replace(/,? after all$/,"");
      const method=verb==="pay" || verb==="paid" ? "for " : verb==="spend" || verb==="spent" ? "on " : "";
      if (!method || speaker!==who) return false;
      // "Paid for a case for the horn" concerns the case. The item's
      // preposition must belong to the payment, even after a price.
      const key=method+object;
      const start=(" "+tail).indexOf(" "+key);
      if (start<0 || /\b(?:for|on)\b/.test(tail.slice(0,start))) return false;
      const suffix=tail.slice(start+key.length);
      return !suffix || /^ (?:and|at|on|in|with|by|before|after|during|when|until|because|but|instead|twice|again)\b/.test(suffix);
    };
    return {terms:tokens(object),allowDetail:true,denies,matches:s=>statement.test(s)};
  }
  const sold=sale.exec(ask);
  if (sold && !extra.test(sold[2])) {
    const statement=new RegExp("^"+sold[1]+" sold "+sold[2]+" for "+price+"$");
    return {terms:tokens(sold[2]),allowDetail:true,matches:s=>statement.test(s)};
  }
  // "It took me three hours to..." puts the measure before the
  // action. A different participant, unit or goal cannot fill it.
  const took=effort.exec(ask);
  if (took && !extra.test(took[3]) && !/\b(?:on|in|at|by|from|to|with|during|for)\b/.test(took[3])) {
    const [,unit,who,goal]=took;
    const item=unit==="tries" ? "(?:try|tries)" : unit.slice(0,-1)+"s?";
    const statement=new RegExp("^it took "+who+" "+measuredAmount+" "+item+" to "+goal+"(?: from start to finish)?$");
    return {terms:tokens(goal),allowDetail:true,matches:s=>statement.test(s)};
  }
  const dimension=axis.exec(ask);
  if (!dimension) return;
  const [,kind,tense,owner,description]=dimension;
  if (extra.test(description)) return;
  const actor=helper.exec(description);
  if (!actor) {
    if (owner==="the") return;
    const statement=new RegExp("^"+owner+" "+description+" "+tense+" "+distance+" "+kind+"$");
    return {terms:tokens(description),matches:s=>statement.test(s)};
  }

  // When the question omits a personal pronoun, a name alone is not
  // enough. Require an identified helper measuring this very object
  // for the speaker. Keep the beneficiary and the measurement together.
  const [,item,name,beneficiary]=actor;
  const proper=original.match(/ (\p{Lu}[\p{Ll}\p{M}-]+) (?:checked|measured)(?: for (?:me|us))?\?$/u)?.[1];
  if (!proper || name!==proper.toLowerCase() || tokens(item).length===0) return;
  const end=beneficiary??"(?:me|us)";
  const subject=" measured "+owner+" "+item+" for "+end+"(?:, | at |: )";
  const measurement=new RegExp("^("+name+"|she|he|they)"+subject+distance+" "+kind+"$");
  // A title establishes who “they” refers to. A preceding sample, story,
  // unrelated event or label for an object cannot identify the speaker.
  const role="(?:person|man|woman|helper|gardener|carpenter|craftsperson|builder|surveyor|installer|fitter|engineer|contractor|technician|inspector|(?:letting |estate )?agent|tailor|designer|architect|assistant|friend|neighbou?r)";
  const identified=new RegExp("^the "+role+"(?: (?:at|from) (?:the )?[\\p{L}-]+(?: [\\p{L}-]+){0,2})? (?:is|was) (?:called|named) "+name+"$","u");
  return {terms:tokens(item),named:true,matches:(line,previous,passage)=>{
    const result=measurement.exec(line);
    if (!result || !passage.normalize("NFKC").split(/[^\p{L}-]+/u).includes(proper)) return false;
    if (!previous) return result[1]===name;
    return identified.test(previous) && !borrowed.test(previous) &&
      !/\b(?:and|or|other|another|with|play|script|story|example|dream|game|book|novel|film)\b/.test(previous);
  }};
}

export function quantity(ask:string,original:string) {
  if (!/^how (?:much|many|long|wide|tall|high|thick|deep) |^what did (?:i|we) (?:pay for|spend on) /.test(ask)) return;
  const q=measured(ask,original);
  return q && {...q,matches:(s:string,prior:string,passage:string)=>!borrowed.test(s) && q.matches(s,prior,passage)};
}
