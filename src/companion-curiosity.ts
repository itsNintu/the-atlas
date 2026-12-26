import { normalizeVoice } from "./companion-contract.ts";
import { withoutAgentAddress, type CueKind } from "./companion-cues.ts";
import type { Citation, CompanionHistory } from "./companion-evidence.ts";
import { privateReport, sensitive } from "./companion-private-report.ts";
import { characterAt, sustained, welcomeSignals, type CompanionState } from "./companion-state.ts";

// "I wonder" also introduces worries and indirect requests. A physical
// word somewhere in the line cannot distinguish water changing colour
// from an infant changing colour in water. Require an ordinary subject,
// an observation and familiar wording throughout. This deliberately
// misses new vocabulary. It never filters admission, recall, or safety.
const opening=/^(?:i (?:wonder|keep wondering) (?=(?:why|how|where|what makes) )|i marvel at |i(?:'m| am) (?:curious about|fascinated by|amazed by|in awe of) )/;
const words=(lines:string)=>new Set(lines.trim().split(/\s+/));
const subjects=words(`
  sky cloud star planet moon sun sunrise sunset dawn dusk haze rainbow wind rain snow snowflake hail fog mist frost ice dew air
  earth space galaxy comet meteor horizon aurora dust breeze thunder morning evening night twilight daylight sunlight
  lake river stream pond sea ocean wave tide water droplet dewdrop sand stone rock mountain hill valley dune forest field season
  spring summer autumn winter beach cliff coast canyon pebble landscape island meadow waterfall cave crystal moss
  tree leaf leaves seed plant root petal flower sunflower wildflower garden bird crow starling duck whale fish spider bee butterfly
  shell seashell wing nest web grass fern branch vine oak pine maple pollen bark fruit lily rose stem reed acorn cone
  insect beetle moth ant dragonfly snail turtle dolphin penguin owl sparrow swallow goose geese gull eagle flock bat frog
  wood clay glass wool paper silk cotton cloth bread soap sponge bubble bowl pot tile mosaic mural painting ink pen kite clock
  bell cello violin flute drum string music prism balloon sheet mirror lens camera magnet compass boat ship sail crane
  fountain coin watch gear wheel weave yarn thread fabric knot guitar piano harp chord note tune instrument
`);
const qualities=words(`
  color colour shape pattern spiral size texture surface sound pitch tone rhythm light shadow reflection silhouette symmetry layer
  outline curve circle arc angle direction path line stripe spot shade height depth length width distance speed weight balance echo
  loop ripple sparkle glow trail crack edge point tip center centre shimmer brightness warmth radiance silence clarity feather
`);
const processes=words(`
  migrate travel gather pool fly glide find float spin bend move drift ring sing squeak run shrink grow form change open fold rise
  fall sleep hold flow melt freeze crackle shine turn spread shift fade sink dry reflect lift swing flutter flash hover
  bloom sprout curl twist stretch settle swirl circle roll bounce climb dance hum whistle rustle rust sway
  glisten glitter sparkle shimmer twinkle rotate orbit return vanish follow disappear reappear cast glint flap hatch
`);
const modifiers=words(`
  how why what where when way makes can have has is are as it its their a an the this these some single each whole just
  in on of to at by from into with without above between beside around over under through across before after toward near
  up down north south east west even far so well much many long old new small tiny large high deep bright dark
  red blue green yellow orange pink purple silver white black soft quiet loud sharp flat smooth round tall short thin wide
  warm cool cold clear wet dry rough heavy gentle slow fast big little young distant early late different similar same
  right top bottom middle outside inside underground sideways together apart first last more less most next along
  softly quietly slowly quickly smoothly gently suddenly almost always sometimes really often differently
  wooden metal glassy shiny golden pale transparent narrow curved hollow fine thick look looks appears seems than both
  during past beyond towards within moving migrating falling shining turning rising dancing floating flowing drifting
`);

// Recognize common inflections without opening an arbitrary noun slot.
function term(word:string, set:Set<string>) {
  if (set.has(word)) return word;
  if (word.endsWith("s") && set.has(word.slice(0,-1))) return word.slice(0,-1);
  if (word.endsWith("es") && set.has(word.slice(0,-2))) return word.slice(0,-2);
  if (word.endsWith("ies") && set.has(word.slice(0,-3)+"y")) return word.slice(0,-3)+"y";
}

export function observation(text:string, agent:string, cues:CueKind[], prior=false) {
  if (cues.length!==1 || !["curiosity","wonder"].includes(cues[0]) || text.length>160 || sensitive.test(text)) return;
  // A checked earlier observation may locate the subject at a named
  // place. Exclude that name from comparisons and never send it on.
  const plain=prior ? text.replace(/ at [A-Z][a-z]{2,31}(?=(?: [a-z]+)?[.!]?$)/,"") : text;
  const line=withoutAgentAddress(normalizeVoice(plain).replace(/[.!]$/,""),agent);
  const body=line.replace(opening,"");
  if (body===line || !/^[a-z]+(?: [a-z]+){1,15}$/.test(body) || /\b(?:how|what|where) to\b/.test(body) || privateReport(body)) return;
  // Two wordings of the same detail are weak evidence of a pattern.
  // Compare content words without pronouns, modifiers or order.
  const terms=new Set<string>();
  let subject=false,observed=false;
  for (const word of body.split(" ")) {
    const concrete=term(word,subjects), detail=term(word,qualities) ?? term(word,processes);
    if (concrete) {terms.add(concrete);subject=true;}
    else if (detail) {terms.add(detail);observed=true;}
    else if (!modifiers.has(word)) return;
  }
  if (subject && observed) return [...terms].sort().join(" ");
}

// Use a pair of complete, independent user messages already in the source
// list. Require their own projected effect, so a stale observation cannot
// borrow strength from assistant messages, a burst, or unrelated feelings.
export function curiositySources(history:CompanionHistory, state:CompanionState, observations:WeakMap<Citation,string>) {
  if (history.bounded || state.relationship.repair!=="settled" || welcomeSignals(history.experiences,state.as_of).gentle) return;
  const when=Date.parse(state.as_of);
  const baseline=characterAt([],when).curiosity;
  const candidates=history.experiences.filter(e=>observations.has(e.source) && !e.related?.length &&
    state.grounding.sources.includes(e.source) && e.source.occurred_at<state.as_of).reverse();
  for (const last of candidates) for (const first of candidates) {
    if (first.source.occurred_at>=last.source.occurred_at || observations.get(first.source)===observations.get(last.source)) continue;
    const pair=[first,last];
    if (sustained(pair,state.as_of,["curiosity","wonder"]) && characterAt(pair,when).curiosity>=baseline+0.04)
      return pair.map(e=>e.source);
  }
}
