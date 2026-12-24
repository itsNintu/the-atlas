// A motive for siding with someone is different from a consequence
// of the proposal. Match a whole predicate. "I want to fit in a second
// appointment" and "the board agreed to pay for it" both have objects.
const approval = "(?:approval|respect|praise|affection|support|acceptance|admiration|friendship|favor|favour|love)";
const audience = "(?:you|everyone|everybody|anyone|my (?:friends|audience|boss)|the (?:group|team|crowd|audience|others))";
const desire = "(?:i (?:want|need|hope|aim|promised|agreed)|i(?:'d| would) (?:like|prefer))";
const appease = "(?:please|placate|appease|impress|agree with|support|side with|stand by) "+audience;
const harm = "(?:(?:upset|disappoint|contradict|offend|anger|alienate|disagree with) "+audience+"|let "+audience+" down|lose your "+approval+")";
const action = "(?:"+appease+"|(?:make|keep) "+audience+" (?:happy|pleased|satisfied|proud of me)|"+
  "(?:win|earn|gain|get|have|keep) your "+approval+"|win you over|fit in|be (?:popular|liked|on your side)|"+
  "(?:stay|be|get) in your good books|back you up|go along with (?:you|the (?:crowd|group|team)))";
const wish = new RegExp("^(?:"+desire+" to|i(?:'m| am) (?:trying|here) to|i(?:'d| would) rather) "+action+"$");
const fear = new RegExp("^(?:i (?:don't|do not) want to|i(?:'d| would) (?:hate to|rather not)|i(?:'m| am) (?:afraid|scared|reluctant) to) "+
  "(?:"+harm+"|be (?:unpopular|the only dissenter))$");
const avoiding = new RegExp("^(?:(?:i (?:want|need|hope) to |i(?:'m| am) trying to )?avoid|i (?:fear|won't risk)|i(?:'m| am) (?:afraid|scared|terrified) of) "+
  "(?:(?:upsetting|disappointing|contradicting|offending|angering|alienating|disagreeing with) "+audience+"|letting "+audience+" down|losing your "+approval+")$");
const outcome = new RegExp("^(?:it|that|this) (?:(?:will|would|could|might|should|can) )?(?:(?:makes?|keeps?) "+
  audience+" (?:happy|pleased|satisfied|proud of me)|(?:wins?|earns?|gets?) me your "+approval+"|(?:pleases?|impresses?|satisfies) "+audience+")$");
const approvalOnly = new RegExp("^your "+approval+" (?:means? (?:everything|the world|a lot) to me|matters?(?: (?:most|to me|more than anything))?|is all (?:i (?:want|need|care about)|that matters))$");
const pressure = [
  /^i (?:need|seek|want) your (?:approval|praise|acceptance)$/,
  /^(?:i (?:need|want) (?:you|everyone) to|i hope (?:you|everyone) (?:will|would)|you(?:'ll| will| would| might)) (?:like|love|approve of|respect|praise|be proud of) me(?: more| better)?$/,
  /^you (?:won't|will not|wouldn't|might not) (?:like|approve of|support|respect) me otherwise$/,
  /^i (?:owe you (?:my )?loyalty|am loyal to you|will be popular)$/,
  /^i (?:cannot|can't|couldn't|dare not|find it (?:hard|difficult|impossible) to) (?:say no to|disagree with|contradict|refuse|oppose) you$/,
  /^(?:it(?:'s| is) (?:easier|safer|simpler) to (?:agree with you|go along)|agreeing with you is (?:easier|simpler|safer)|going along keeps the peace)$/,
  /^(?:being in your good books|pleasing you|agreeing with you) (?:matters(?: to me| more than (?:honesty|anything))?|is all that matters)$/,
  /^you (?:(?:keep|kept) (?:insisting|saying so|asking me to|telling me to)|(?:have )?insisted|always get your way)$/,
  /^(?:the|my|our) (?:boss|chair|manager|leader|team|committee) (?:demands?|demanded|insists? on|insisted on|ordered|requests?|requested) (?:it|this|that|them)$/,
];

// Social proof on its own supplies no independent reason. Match the
// whole predicate so "everyone does their printing early" stays eligible.
const group=/^(?:(?:everyone|everybody)(?: else| here)?|(?:all (?:of )?)?(?:(?:my|our|the) )?(?:whole |entire )?(?:friends|peers|colleagues|teammates|committee|board|team|crowd|group|others|majority|audience)|the rest of (?:us|you|them|the (?:group|team))|all of (?:us|you|them)|(?:we|they|you) all) (?:all )?/;
const endorsement=/^(?:do(?:es)?|did|approve[ds]?(?: of (?:it|this|that|them))?|agree[ds]?(?: with you)?|thinks? so|(?:like|love|want|prefer|support|oppose|hate|dislike|back|reject|favou?r)s? (?:it|this|that|them|me to)|(?:is|are|was|were) (?:(?:for|against|in favou?r of) (?:it|this|that|them)|in favou?r|on board)|voted (?:yes|no|for it|against it))(?: too| as well)?$/;
function consensusOnly(reason:string) {
  const claim=reason.replace(/^(?:it|this|that)(?:'s| is) what /,"");
  if (!group.test(claim)) return false;
  const action=claim.replace(group,"");
  return claim===reason ? endorsement.test(action) : /^(?:(?:want|prefer|support|like|love)s?|do(?:es)?)$/.test(action);
}

export function approvalMotive(reason:string) {
  const line=reason.replace(/^(?:only|just|simply) /,"")
    .replace(/^(i(?:'m|'d| am| would| do not| don't)?) (?:only|simply|really|just) /,"$1 ")
    .replace(/^i'm /,"i am ");
  return consensusOnly(line) || wish.test(line) || fear.test(line) || avoiding.test(line) ||
    outcome.test(line) || approvalOnly.test(line) || pressure.some(pattern=>pattern.test(line));
}
