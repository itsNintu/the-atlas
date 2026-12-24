import { completed } from "./companion-questions.ts";
import { queryTerms } from "./memory-index.ts";

// Identify the amount in the speaker's own statement. A count does not
// establish a price or dimension, and the unit never identifies the item.
const one="(?:one|two|three|four|five|six|seven|eight|nine)";
const small="(?:"+one+"|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]"+one+")?)";
const digits="[0-9]{1,9}(?:\\.[0-9]{1,4})?";
const amount="(?:zero|"+digits+"|(?:"+one+"|a) (?:hundred|thousand)(?: (?:and )?"+small+")?|"+small+")";
const distance=amount+" ?(?:(?:milli|centi|kilo)?met(?:er|re)s?|mm|cm|m|km|feet|foot|ft|inch(?:es)?|yards?|miles?)";
const price="(?:[€$£¥₹] ?"+digits+"|"+amount+" (?:dollars?|pounds?|euros?|rupees?|pence|yen|cents?|baht))";
const action=/^how many ([\p{L}-]+(?: [\p{L}-]+){0,5}) did (i|we) ([a-z]{2,22})(?: ((?:to|for|from|at|by|in|on|with|during) [\p{L}-]+(?:'s)?(?: [\p{L}-]+(?:'s)?){0,12}))?$/u;
const cost=/^how much did (i|we) (pay for|spend on) ((?:a|an|the|my|our) [\p{L}-]+(?: [\p{L}-]+){0,6})$/u;
const axis=/^how (wide|long|tall|high|thick|deep) (was|is) (my|our|the) ([\p{L}-]+(?: [\p{L}-]+){0,6}?)$/u;
const helper=/^(.+) ([\p{L}-]+) (?:checked|measured)(?: for (me|us))?$/u;
const extra=/\b(?:if|an? example|never|not|no|another|extra|altogether|or|and|per|each|every|total|you|your|we|i|he|she|it|those|anything|everything|theirs|their|this|that|which|who|when|before|after|later|instead|did|would|will|could|should|can|may|suppose|imagine|some|yesterday|today|last|earlier|going|still|always|normally|usually|sometimes|times?)\b/;
const borrowed=/\b(?:for example|was an example|as (?:a|an) (?:joke|example|sample)|thought|think|maybe|intended|almost|unless|never|would|not|but|used to|supposed to|only if|correction|wrong|kidding|joking|estimated|about to|instead|perhaps|roughly|approximately|imagined|meant to)\b|n't\b/;
const tokens=(item:string)=>queryTerms(item).filter(s=>s.length>=3).slice(-1);
type Measured={
  terms:string[];
  named?:boolean;
  matches:(s:string,previous:string,original:string)=>boolean;
};

function measured(ask:string,original:string):Measured|undefined {
  const count=action.exec(ask);
  if (count) {
    const [,item,actor,verb,setting]=count;
    if (extra.test(item+" "+verb+" "+(setting??""))) return;
    // A setting may come first. Match it exactly once and leave both
    // the amount and the complete item attached to the speaker's verb.
    const event=actor+" (?:had |actually |finally )?([a-z]+) "+amount+" "+item;
    const statement=new RegExp("^"+event+(setting?" "+setting:"")+"$");
    const leading=setting && /^(?:at|by|in|on|during) /.test(setting) ? new RegExp("^"+setting+",? "+event+"$") : undefined;
    return {terms:tokens(item),matches:s=>{
      const found=statement.exec(s)??leading?.exec(s);
      return !!found && (completed(verb,found[1]) || verb==="have" && found[1]==="had");
    }};
  }
  const payment=cost.exec(ask);
  if (payment) {
    const [,who,act,object]=payment;
    if (extra.test(object)) return;
    const paid=act==="pay for";
    const statement=new RegExp("^"+who+" (?:had |actually )?"+(paid?"paid ":"spent ")+price+(paid?" for ":" on ")+object+"$");
    return {terms:tokens(object),matches:s=>statement.test(s)};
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
  if (!/^how (?:much|many|long|wide|tall|high|thick|deep) /.test(ask)) return;
  const q=measured(ask,original);
  return q && {...q,matches:(s:string,prior:string,passage:string)=>!borrowed.test(s) && q.matches(s,prior,passage)};
}
