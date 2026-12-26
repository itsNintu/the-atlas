import {eventWord,verbRoot} from "./companion-bindings.ts";
import {completed} from "./companion-questions.ts";
import {queryTerms} from "./memory-index.ts";

const broad=/^(?:that|those|this|these|with|from|when|where|which|about|after|before|during|while|for|the|what|was|were|have|had|his|her|our|she|they|you|who|why|how|did|there|something|things?|other|both|only|some|then|into|doing|little|big|very|old|new|just|still|out|over|under|down|back|way|time|end|do|get|make|give|use|take)$/;
const clues=(text:string)=>queryTerms(text).filter(w=>w.length>=3&&!broad.test(w));
type Support=(line:string,terms:ReadonlySet<string>)=>boolean;

// A high-overlap setting can hide the absence of the object, action
// or destination asked about. These checks only veto a candidate.
function predicate(word:string):Support {
  const key=eventWord(word),root=verbRoot(word);
  return (line,terms)=>terms.has(key) || line.split(/[^a-z]+/).some(w=>verbRoot(w)===root || completed(word,w));
}
const sight=/\b(?:noticed|observed|spotted|saw|watched|seen|viewed|glimpsed|sighted|sighting)\b/;
export function activityFocus(q:string):Support|undefined {
  // Relative clauses can disambiguate otherwise identical scenes.
  // Keep the subject of an ordered action, the vantage point, or the
  // object of the main task independent of the following activity.
  const frame=/\b(?:where|when|while) (?:we|i) [a-z]+ (?:the|my|our) ((?:[a-z]+ ){0,2}[a-z]+) (?:first|last)$/.exec(q) ??
    /\bfrom (?:the|my|our) ((?:[a-z]+ ){0,2}[a-z]+) (?:with|by|through|using) (?:my|the|our|an?) /.exec(q) ??
    /\b(?:to|did i|did we) [a-z]+ (?:up |out |on |off )?with (?:the|my|our) ([a-z]+) (?:while |when |[a-z]+ing )/.exec(q);
  if (frame) {
    const anchors=clues(frame[1]).map(eventWord);
    if (anchors.length) return (_,terms)=>anchors.some(w=>terms.has(w));
  }
  // An invitation or a deliberate trip can be mentioned without the
  // requested action. Leave open-ended “what did they ask me to do”
  // questions alone.
  const task=/^(?:what|where|why|how) (?:was|were) (?:i|we) ([a-z]+ing)(?: (?:to|about|for|on|at))? (?:when|as|before|after|while|during) /.exec(q) ??
    /\b(?:ask|asked|told|tell|wanted|want|invited|invite|persuaded|persuade) (?:me|us) to ([a-z]+) (?:when|as|before|after|while|during) /.exec(q) ??
    /^(?:where|why|how) did (?:we|i) [a-z]+ to (?:help|let|make) (?:the|my|our) [a-z]+ ([a-z]+) /.exec(q);
  if (task && !broad.test(task[1])) return predicate(task[1]);
  if (/^what (?:[a-z]+ )?did (?:i|we) (?:end up (?:liking|loving|enjoying|appreciating)|like|love|enjoy|appreciate) /.test(q))
    return line=>/\b(?:lik(?:ed|ing)|lov(?:ed|ing)|enjoy(?:ed|ing)|appreciat(?:ed|ing)|admir(?:ed|ing)|best|favou?rite|happy|fond|pleased|delighted|impressed|glad|grateful)\b/.test(line);
  if (/^what was left (?:in|on|behind|inside|at) .+ (?:when|after|before) /.test(q))
    return line=>/\b(?:left|remained|stayed|behind|remaining|still|residue|imprint)\b/.test(line);

  // A person can be mentioned as the opponent or the owner of a
  // different object. Keep that distinct from acting on the speaker's.
  const opponent=/^where did ([\p{L}-]+) [a-z]+ .+ to (?:beat|defeat|stop|catch|block) (?:me|us) /u.exec(q)?.[1];
  if (opponent && !/^(?:i|we)$/.test(opponent))
    return line=>{
      const tokens=line.split(/[^\p{L}-]+/u);
      return !tokens.includes(opponent) || tokens.some((word,i)=>word===opponent && tokens[i-1]!=="against");
    };
  const owned=/^who [a-z]+ (my|our) ([a-z]+) (?:out of|off|up|from|down|back|away) /.exec(q);
  if (owned) return line=>{
    const text=" "+line+" ",item=" "+owned[2]+" ";
    return text.includes(" "+owned[1]+item) || !["his","her","their","your"].some(p=>text.includes(" "+p+item));
  };
  const actor=/^(?:what|where|how|why) did (?:the|my|our) ((?:[a-z]+ )?[a-z]+) ([a-z]+) (?:me|us) (?:as|for) /.exec(q);
  if (actor) {
    const roles=clues(actor[1]).map(eventWord),action=predicate(actor[2]);
    if (roles.length) return (line,terms)=>roles.some(w=>terms.has(w)) || action(line,terms);
  }

  // Match the action outside a description of its subject. In "what
  // did the toy in my backpack play", "backpack" is part of the setup.
  const subject=/^what did (?:the|my|our) [\p{L}-]+ (?:from|inside|in|on|by|at|near|under) (?:the|my|our) (?:[\p{L}-]+ ){1,4}([a-z]+)$/u.exec(q);
  if (subject && !broad.test(subject[1])) return predicate(subject[1]);
  const view=/^what (?:[a-z]+ )?did (?:i|we) (see|hear|smell|feel) (?:through|from|over|under|behind|beside|outside|inside|across) /.exec(q);
  if (view) {
    const sense=predicate(view[1]);
    return (line,terms)=>sense(line,terms) || view[1]==="see" && sight.test(line);
  }
  const active=/^where did (?:i|we) ([a-z]+) .+ while [a-z]+ing /.exec(q);
  if (active) return predicate(active[1]);
  const goal=/^what did (?:i|we|(?:(?:the|my|our) )?(?:[a-z]+ ){1,3}and i) (?:do to|use for) (.+?) (?:at|on|in|behind|during|before|after|while|when) /.exec(q);
  const target=goal && clues(goal[1]);
  if (target && target.length>=2) return (_,terms)=>terms.has(eventWord(target.at(-1)!));
  const result=/^how did (?:the|my|our) [a-z]+ keep (?:the|my|our) [a-z]+ ([a-z]+) (?:at|during|while|from|over|when|after|before|in) /.exec(q);
  if (result) {
    const keep=predicate("keep"),state=eventWord(result[1]);
    return (line,terms)=>keep(line,terms) || terms.has(state);
  }
  const action=/^what .+? made (?:me|us) (.+?) (?:at|on|in|during|before|after|while|when) /.exec(q);
  const purpose=/^(?:why|where|how) did (?:i|we) [a-z]+ ((?:the|our|my) .+?) (?:off |down |up |out )?to [a-z]+ (?:an?|the|my|our) (.+?) (?:at|on|in|before|after|during) /.exec(q);
  const caused=action ? clues(action[1]) : purpose && clues(purpose[1]+" "+purpose[2]);
  if (caused && caused.length>=2) return (_,terms)=>caused.some(w=>terms.has(eventWord(w)));

  // The first item in a list cannot name a second one. An origin or
  // destination likewise requires some evidence of the relationship.
  const extra=/^(?:what|which) [a-z]+ (?:besides|apart from|other than) ([a-z-]+) /.exec(q);
  if (extra) return (line,terms)=>terms.has(eventWord(extra[1])) && /\b(?:and|plus|also|with|as well|besides|alongside|included)\b|,/.test(line);
  if (/^which [a-z]+ did (?:i|we) (?:switch|move|transfer|change) to (?:after|before|during|when|while) /.test(q))
    return line=>/\b(?:changed|moved|switched|transferred|went|took|ended up|settled|chose|picked|replaced|stepped|sat)\b/.test(line);
  const source=/^(?:what|which) (?:kind|sort|type|breed) of ([a-z]+) did (?:the|my|our) .+ come from$/.exec(q);
  if (source) return (line,terms)=>terms.has(eventWord(source[1])) || /\b(?:from|came off|belongs? to|grew on|fell off)\b/.test(line);
}
