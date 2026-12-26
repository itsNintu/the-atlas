// This guard has no imports. Both admission and presentation check the same source language.
export const sensitive=/\b(?:secret|private|confidential|privately|password|passcode|address|phone|email|diagnos\w*|medical|tumou?r|illness|health|surgery|cancer|therap\w*|clinic|hospital|disease|disorder|medication|trauma|divorce|custody|loan|debt|salary|bank|mortgage|insurance|pension|gambling|ssn|passport|pin|credit card)\b|[<>@#`"“”«»\p{C}]|\d{4}/iu;

// Even a losing reader option discloses a whole passage. When the
// speaker explicitly identified a confidence, a name, a promise or a
// shared setting is not a sufficient reason to bring it up again.
// Distinguish the act of confiding from “confident”, a private venue
// or a discussion of privacy as a general principle.
const entrusted=/\b(?:sw(?:ore|orn) [\p{L} '-]{1,36} to secrecy|(?:had|held) a private (?:conversation|chat|discussion|talk) (?:with|about)|(?:keep|kept|keeping) quiet about)\b/u;
const confidential=[
  entrusted,
  /\b(?:asked|begged|asking|begging) (?:me |us )?for (?:some |strict |complete )?privacy\b/,
  /\b(?:in (?:strict |the strictest )?confidence|in secret|confidential(?:ly)?|confid(?:e[ds]?|ing)|opened up to [^.?!;]{1,48} about|sworn to secrecy|under wraps)\b/,
  /\b(?:keep|keeping|kept|stay|stays|stayed|remain|remains) (?:[^.?!;]{1,64} )?(?:between (?:us|the two of us|you and me)|in the family|private|secret|to (?:myself|yourself|ourselves))\b/,
  /\b(?:(?:this|that|it)(?:'s| is| was) (?:just |strictly |only )?(?:between us|private|a secret)|just between (?:us|you and me))\b/,
  /\b(?:(?:do not|don't|never|not to) (?:tell|repeat|discuss|share|mention|divulge|spread)|(?:never|hasn't|haven't|has not|have not) told anyone)\b/,
];
const money=/\b(?:mortgage|loans?|debts?|arrears|borrow\w*|lend|lent|repay\w*|repaid)\b/;
const topics=[
  /\b(?:diagnos\w+|illness|disorder|disease|cancer|treatment|medical|medication|medicine|health|insulin|diabetes)\b/,
  /\b(?:anxiety|therap\w+|panic attacks?|depression|psychiatr\w*|mental health)\b/,
  /\b(?:hospital|clinic|surgery|operation|biopsy)\b/,
  /\b(?:pregnan\w+|miscarri\w+|fertility|abortion)\b/,
  /\b(?:residency|visa|immigration|deport\w+)\b/,
  /\b(?:pay (?:cut|rise|raise|rate|grade|check|stub)|paycheck|salary|wages|income|pension|earnings)\b/,
  money,
  /\b(?:gambl\w+|betting)\b/,
  /\b(?:divor\w+|separat(?:ing|ion|ed)|split up|breaking up|broke up)\b/,
  /\b(?:evict\w*|homeless\w*)\b/,
];
const privateSpeech=/\b(?:told|said|shared|discussed|talked|spoke|whispered|admitted|confessed|mentioned|revealed|confided|disclosed|asked)\b/;

// An attributable condition can be incidental to an otherwise ordinary
// story. A place, a general topic or a feeling alone isn't such a report.
// Match the specific detail, not just another word from the same domain.
const matter="diagnosis|illness|cancer|diabetes|chemotherapy|chemo|biopsy|medication|surgery|operation|transplant|hospitali[sz]ation|eating disorder|pregnancy|miscarriage|abortion|divorce|bankruptcy|eviction|deportation|debts?";
const owner="(?:my|our|your|his|her|their|[\\p{L}-]+'s) (?:(?:recent|new|first|last|second|upcoming) )?";
const event="(?:had|has|needed|underwent|scheduled|started|began|received|filed for) (?:an? |the )?";
export const reportedMatter="(?:(?:medical|dental|breast|lung|skin|heart|kidney|knee|eye|shoulder) )?("+matter+")";
const person=new RegExp("\\b(?:"+owner+"|"+event+")"+reportedMatter+"\\b","gu");
// A disease can modify an activity or institution instead of describing
// its organizer. Limit this exception to an adjacent public purpose.
const activity=/^ (?:manual|planning|guide|law|research|rotation|awareness|prevention|(?:(?:relief|support|charity|fundraising) )?(?:fundrais(?:er|ing)|charity|campaign|lecture|presentation|seminar|conference|class|department|auction|walk))\b/;
const care=/\b(?:was|were|am|are|is|been|went|going|checked|checking|got|i'm|she's|they're|began|started) (?:(?:in(?:to)?|to) (?:a )?(rehab|rehabilitation)|(?:already |still )?(pregnant)|(?:being )?(?:diagnosed with|treated for|treatment for) (?:an? |the )?(?:rare |chronic )?([a-z-]+))\b/g;
function personalDetails(text:string) {
  const details=Array.from(text.matchAll(care),m=>m[1]??m[2]??m[3]);
  for (const m of text.matchAll(person)) if (!activity.test(text.slice(m.index+m[0].length))) details.push(m[1]);
  return details;
}


// Bind an adverse event to its participant. A health-care setting,
// a public discussion about insurance or paying rent on time is not
// such a disclosure. An unrelated question must not carry the event
// to a reader even as a losing alternative.
const personalLoss=/\b(?:lost|losing|about to lose|at risk of losing|had to give up) (?:my|our|your|his|her|their|the family) (job|home|house|apartment|flat)\b(?! (?:key|number|phone|address|plants?|sale|title|offer|application|interview|listing|insurance)\b)/g;
const payment=/\b(?:(?:fell|falling|was|were|am|are|got) behind (?:with|on)|(?:couldn't|could not|could no longer|can't|cannot|can no longer|unable to|struggling to) (?:afford|(?:keep up with|make|pay)(?: the payments? on)?)|miss(?:ed|ing)|owe[ds]?) (?:(?:the|my|our|your|his|her|their) )?(?:(?:a|one|two|three|four|five|six|several|multiple|another|\d+) )?(rent|mortgage|loan|payments?|bills?)\b(?! (?:class|lecture|seminar|meeting|debate|proposal|notice|letter|deadline|date)\b)/g;
const insured=/\b(?:my|our|your|his|her|their|[\p{L}-]+'s) (?:(health|medical|dental|life|home|car) )?(insurance(?: claim| coverage)?|coverage|benefits|disability claim) (?:(?:had|has|have) been |was |were |is |got |gets? )?(?:denied|cancelled|canceled|rejected|refused|withdrawn|terminated|cut off|lapsed)\b/gu;
const circumstances:[RegExp,RegExp][]=[
  [/\b(?:(?:am|is|are|was|were|became|tested|i'm|he's|she's|they're) (?:tested )?(?:hiv[- ](?:positive|negative)|positive for hiv)|(?:have|has|had|got|living with|diagnosed with) hiv)\b(?! (?:training|awareness|research|testing|outreach)\b)/,/\bhiv\b/],
  [/\b(?:was|were|been|getting|got|being|am|is) (?:just |recently )?(?:laid off|made redundant|let go from (?:my|our|his|her|their) job)\b/,/\b(?:layoffs?|laid off|redundan(?:t|cy)|lost (?:my|our|his|her|their) job)\b/],
  [/\b(?:was|were|been|getting|got|being|am|is|facing) (?:just |recently )?(?:evicted|eviction|foreclosure|homeless)\b/,/\b(?:evict\w*|foreclos\w*|homeless\w*)\b/],
  [/\b(?:admitted to|rushed to|ended up in|discharged from|stuck in|taken to) (?:the |a )?(?:hospital|emergency room|intensive care|icu)\b/,/\b(?:hospital\w*|emergency room|intensive care|icu)\b/],
];
function personalEvents(text:string,ask?:string) {
  for (const [event,request] of circumstances) if (event.test(text) && (!ask || !request.test(ask))) return true;
  for (const m of text.matchAll(personalLoss))
    if (!ask || !/\b(?:lost|loss|losing|give up|gave up|evict\w*|foreclos\w*)\b/.test(ask) ||
        !(" "+ask+" ").includes(" "+m[1]+" ")) return true;
  for (const m of text.matchAll(payment))
    if (!ask || !(" "+ask+" ").includes(" "+m[1]+" ")) return true;
  for (const m of text.matchAll(insured))
    if (!ask || !m[2].split(" ").some(word=>(" "+ask+" ").includes(" "+word+" "))) return true;
  return false;
}

export function protectedReport(text:string) {
  if (/\b(?:in private|privately)\b/.test(text) && (privateSpeech.test(text) || topics.some(t=>t.test(text)))) return true;
  // Keeping a possession in the family can be the purpose of buying
  // or repairing it. Only disregard that idiom in a single account of
  // the transaction without any words of disclosure or protected topic.
  if (/^i (?:bought|repaired|restored|paid for|rescued|inherited) [\p{L}' -]{3,84} to keep (?:my|our|the) [\p{L}' -]{3,52} in the family[.!]?$/u.test(text) &&
      !privateSpeech.test(text) && !topics.some(t=>t.test(text)) &&
      !/\b(?:news|secret|silence|story|information|details|affair|matter|promise|agreement)\b/.test(text))
    text=text.replace(/ in the family[.!]?$/,"");
  return confidential.some(pattern=>pattern.test(text));
}

// A complete account used to distinguish two otherwise ambiguous
// events must not bring along a confidence or a sensitive aside.
export function reportedCircumstance(text:string) {
  return personalDetails(text).length>0 || personalEvents(text);
}

export function privateReport(text:string) {
  return protectedReport(text) || reportedCircumstance(text) || topics.some(topic=>topic.test(text));
}

export { entrusted, topics, privateSpeech, personalDetails, personalEvents, activity as publicActivity };
