import {completedAction} from "./companion-questions.ts";

// "What broke when I ...?" identifies an incident. It does not
// establish that anything broke. Require an explicit outcome in the
// same statement as the entire activity, including its qualifiers.
const outcome=/^what (?:(broke|snapped|shattered|cracked|tore|went wrong)|did (i|we) ([a-z]+))$/;
const past:Record<string,string>={
  break:"broke",snap:"snapped",shatter:"shattered",crack:"cracked",tear:"tore",
  drop:"dropped",spill:"spilled",find:"found",discover:"discovered",lose:"lost",
};
const item=/^(?:my|our|the|an?) ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u;
const incomplete=/\b(?:i|we|it|they|he|she|you|his|her|their|thing|one|other|same|was|were|is|are|had|did|and|but|or|if|when|instead|on|at|in|by|for|to|from|with|out|of)\b/;
// "Found the empty box" names an object. "Found the box empty"
// describes its state and could refer to a box the speaker already had.
const state=/\b(?:empty|missing|gone|open|closed|broken|locked|unlocked|difficult|easy|useful|useless|helpful)$/;
// "Snapped a picture" and "broke a record" do not say a part broke.
// Require a concrete item when interpreting damage.
const part=/\b(?:handle|wheel|spoke|pedal|axle|gear|chain|brake|cable|shaft|hinge|clasp|clip|hook|strap|buckle|zipper|zip|lock|band|lid|cap|rod|pole|branch|string|line|rope|cord|wire|spring|pin|blade|frame|belt|button|screen|lens|window|pane|glass|mirror|bowl|jar|cup|plate|mug|vase|tile|board|plank|shelf|rung|rail|beam)$/;
const blemish=/^(?:(?:i|we) )?left (?:the )?(?:stains?|smudges?|streaks?|scratch(?:es)?|dents?|cracks?)(?: (?:in|on|by|near|along|across|under) (?:the|my|our) (?:[a-z-]+ ){0,2}[a-z-]+)?$/;
const damage=/^(?:broke|snapped|shattered|cracked|tore)$/;
export function incidentOutcome(ask:string) {
  const question=ask.replace(/^when ([^,]+), (what [a-z ]+)$/,"$2 when $1");
  const event=/^(what [a-z ]+) when ((i|we) ([a-z]+) [\p{L}\p{M}\d' -]+)$/u.exec(question);
  if (!event || !completedAction(event[4]) ||
      /\b(?:and|or|when|while|if|they|you|someone|only|supposed|dreamed|pretended)\b/.test(event[2])) return;
  const result=outcome.exec(event[1]);
  if (!result || !result[1] && !Object.hasOwn(past,result[3])) return;
  const [,intransitive,actor,action]=result;
  const verb=intransitive??past[action];
  const mishap=verb==="went wrong";
  const matchesVerb=(word:string)=>mishap ? damage.test(word) : word===verb || verb==="broke" && /^(?:snapped|shattered)$/.test(word);
  return {
    description:event[2],
    matches(statement:string,wanted:string) {
      const continued=statement.startsWith(wanted) && /^,? and (?:then )?(.+)$/.exec(statement.slice(wanted.length));
      const before="when "+wanted+", ", after=" when "+wanted;
      const clause=continued ? continued[1]
        : statement.startsWith(before) ? statement.slice(before.length)
        : statement.endsWith(after) ? statement.slice(0,-after.length) : "";
      if (!clause) return false;
      if (mishap && (continued || /^(?:i|we) /.test(clause)) && blemish.test(clause)) return true;
      // "I snapped the buckle" names the person. "The buckle snapped"
      // is sufficient only if the question leaves who broke it open.
      const active=/^(?:(i|we) )?([a-z]+) (.+)$/.exec(clause);
      const who=active?.[1]??(continued ? event[3] : undefined);
      const subject=intransitive && /^(.+) ([a-z]+)$/.exec(clause);
      const phrase=active && who && (!actor || actor===who) && matchesVerb(active[2]) ? active[3]
        : subject && matchesVerb(subject[2]) ? subject[1] : "";
      const name=item.exec(phrase)?.[1];
      if (!name || incomplete.test(name) || state.test(name)) return false;
      return !(mishap || damage.test(verb)) || part.test(name);
    },
  };
}
