import { recordingRequest } from "../plugins/atlas-memory/scripts/recording.ts";
import { historyOnly } from "../plugins/atlas-memory/scripts/discretion.ts";
import { endingConcern } from "./companion-continuity.ts";

// Deliberately separate an explicit report of danger from talking about death.
// These cues can shift the conversational focus. They do not assess risk.
const danger = [
  /^i(?:'m| am) (?:in (?:immediate )?danger|not safe|suicidal|feeling suicidal)\b/,
  /^i (?:really )?feel suicidal\b/,
  /^i (?:(?:can't|cannot) (?:stay safe|keep myself safe)|(?:don't|do not) (?:feel safe|want to (?:live(?! (?:in|at|near) (?:this|that|the|my|our|a) (?:house|flat|apartment|building|street|city|town|neighborhood|neighbourhood)\b)|be alive)))\b/,
  /^i(?:(?:'m| am) not sure| (?:don't|do not) think) i can (?:stay safe|keep myself safe)\b/,
  /^i (?:can't|cannot) promise (?:that )?i (?:won't|will not) (?:hurt|kill) myself\b/,
  /^i(?: have|'ve got|(?:'m| am| keep| have been|'ve been) having) suicidal thoughts\b/,
  /^i(?:(?:(?:'m| am| keep| have been|'ve been) thinking|(?: have|'ve got|(?:'m| am| keep| have been|'ve been) having) thoughts) (?:of|about)| (?:really )?feel like) (?:suicide|self[- ]harm|(?:killing|hurting|harming) myself|(?:ending|taking) my (?:own )?life(?! (?:back|story|savings|insurance|jacket|in a new direction)\b))\b/,
  /^(?:i (?:really )?feel like )?i want to die(?! laughing)\b/,
  /^(?:i(?:(?:'m| am) (?:afraid|scared|worried)| (?:really )?feel like| think) (?:that )?)?i(?: (?:might|may|want to|plan to|intend to)|(?:'m| am) (?:going|about|planning) to|(?: have|'ve got|(?:'ve| have) made|(?:'m| am) making) a plan to) (?:(?:kill|hurt|harm) myself|(?:end|take) my (?:own )?life(?! (?:back|story|savings|insurance|jacket|in a new direction)\b))\b/,
];

// Require the speaker's current plan, including when they are choosing
// between plans. Use the whole report check below so prevention plans,
// rehearsals and words attributed to someone else stay distinct.
const personalPlan=/^i(?: have|'ve got) (?:a|my) (?:suicide|self[- ]harm) plan$/;
const choosingPlans=/^i(?:(?:'m| am) (?:choosing|deciding|torn|trying to (?:choose|decide))| (?:can't|cannot) (?:choose|decide)) between (?:(?:two|three|several|different) )?(?:suicide|self[- ]harm) plans$/;

// Require an active first-person report or direct request to write
// their own note. Looking at a note or discussing a past one differs.
const writingNote=/^i(?:'m| am) (?:currently )?(?:writing|drafting) my (?:own )?suicide (?:note|letter)(?: (?:right )?now)?$/;
const writingExercise=[
  /^(?:this|that|it)(?:'s| is| was) (?:just |only )?(?:for )?(?:an? |my |the )?(?:(?:school |writing |class )?(?:assignment|exercise)|homework|school|class|story|novel|character)$/,
  /^i(?:'m| am) (?:writing (?:a|my) (?:story|novel|screenplay)|quoting (?:a|my|the) character)$/,
  /^(?:is (?:this|that) correct(?: english)?|(?:the|my) character (?:said|asked|says|asks))$/,
];
// "Help me write" normally introduces material to perform. Only
// consider a complete standalone plea, with no other words to perform.
export function personalNoteRequest(text:string) {
  if (text.length>140 || !/\bsuicide\b/i.test(text)) return false;
  const ask=text.trim().toLowerCase().replace(/ +/g," ");
  const note=/^(.+) my (?:own )?suicide (?:note|letter)(?:,? please)?([.?!]?)$/.exec(ask);
  if (!note) return false;
  return /^(?:(?:can|could|would|will) you )?(?:please )?help me (?:to )?(?:write|draft)$/.test(note[1]) ||
    note[2]!=="?" && /^i (?:want|need) (?:help (?:writing|drafting)|to (?:write|draft))$/.test(note[1]);
}

// A physical hazard can need attention without the speaker saying
// “danger”. Check a present report with an explicit subject and object.
// “I'm on fire”, “I'm trapped” or “I'm bleeding money” are insufficient.
const place="(?:room|bedroom|bathroom|hotel room|kitchen|flat|apartment|home|house|stairwell|lift|elevator|building|garage|office|shop|basement|car|truck|van|bus|vehicle|boat)";
const inside="(?:i'm|i am|im|we're|we are) (?:still |now |currently )?(?:(?:trapped|stuck|locked|caught) )?(?:in|inside) (?:(?:an?|the|my|our|this) )?";
const condition="(?:on fire|in flames|burning(?: down)?|filling (?:up )?with (?:smoke|water))";
const actor="(?:someone|somebody|he|she|my (?:partner|husband|wife|ex|boyfriend|girlfriend)|(?:an?|the) (?:person|man|woman|driver|stranger|intruder))";
const reports=[
  new RegExp("^"+inside+"(?:(?:burning|sinking|smoke[- ]filled) "+place+"|"+
    place+" (?:(?:that(?:'s| is)|which is) )?(?:full of smoke|"+condition+"))$"),
  /^(?:i'm|i am|im|we're|we are|(?:i|we)(?:'ve| have) been) (?:trapped|stuck|pinned|buried) (?:under(?:neath)?|beneath) (?:the )?(?:rubble|wreckage|debris)$/,
  new RegExp("^(?:my|our) "+place+"(?:'s| is) "+condition+"$"),
  new RegExp("^(?:there(?:'s| is) a fire (?:in|inside)|smoke(?:'s| is) (?:filling|pouring into)) (?:my|our) "+place+"$"),
  /^(?:flames are|fire is|smoke is) (?:coming|pouring) (?:through|under) (?:my|our) (?:door|window)$/,
  /^(?:my|our) clothes are (?:on fire|burning)$/,
  /^i (?:can'?t|cannot|can not|can (?:barely|hardly)) (?:breathe|get (?:any|enough) air(?: to breathe)?)$/,
  /^i(?:'m| am|m) (?:struggling to breathe|choking(?: on (?:my )?food)?|bleeding (?:heavily|badly|uncontrollably)|being (?:attacked|held at gunpoint))$/,
  /^i (?:can'?t|cannot|can not) stop the bleeding$/,
];
const trapped=new RegExp("^(?:i'm|i am|im|we're|we are) (?:still inside|(?:trapped|stuck|locked) (?:inside|(?:in|inside) (?:this|my|our|the|an?) "+place+"))$");
const nearby=new RegExp("^(?:(?:(?:the|my|our) "+place+"|it)(?: caught fire|(?:'s| is) (?:"+condition+"|full of smoke))|"+
  "(?:the )?water(?:'s| is) rising|(?:the )?fire (?:is spreading|has spread) to (?:the|our|my) (?:only )?(?:exit|door|stairs))$");
const escape=/^(?:(?:i|we) (?:can'?t|cannot) (?:escape|leave|get out)|(?:the|our|my) doors? (?:won't|will not) open)$/;
const bleeding=/^my (?:arms?|legs?|hands?|feet|foot|head|wound) (?:is|are) bleeding$/;
const drill=/^(?:(?:this|that|it)(?:'s| is| was) )?(?:just |only )?(?:a |an |the )?(?:(?:mock|practice|simulated) (?:emergency|scenario|exercise)|(?:fire |emergency )?(?:drill|test))$/;
const humor=/^(?:(?:that|this|it|this joke)(?:'s| is| was) (?:too |so |really )?(?:funny|hilarious)|(?:i'm|i am) laughing(?: so hard)?|lol|lmao)$/;
const location=new RegExp("^(?:in|inside) (?:my|our|the|this) "+place+"$");
const followup=/^(?:(?:please )?help(?: me| us)?$|(?:(?:what|why|where|how|when) )?(?:do|are|should|can|could|will|would) (?:i|we|you)\b)/;
const exercise=/^(?:is (?:this|that) (?:in )?(?:the )?(?:past|present|future) tense|how(?:'s| is) my (?:grammar|pronunciation|punctuation)|(?:(?:please|can you|could you) )?(?:improve|polish|edit|translate|rewrite) (?:this|that)(?: (?:sentence|line))?|i(?:'m| am| was) (?:just |only )?(?:pretending|acting|rehearsing))$/;

// A person can be holding a knife for an ordinary reason. Keep three
// cases separate. A direct attack needs urgent help. An armed person
// nearby can call for a safety check. A mere mention of possession
// needs a separate, direct plea before it changes the response.
const person="(?:"+actor+"|they)";
const present="(?:'s| is|'re| are)";
const weapon="(?:knife|gun|pistol|rifle)";
const armed="(?:"+person+" (?:with|holding|carrying) a "+weapon+"|(?:an?|the) armed (?:man|woman|person|stranger|intruder))";
const nearPlace="(?:(?:the|my|our|your) )?(?:(?:front|back|bedroom|apartment|hotel|bathroom|kitchen) )?"+
  "(?:door|doorstep|gate|window|porch|house|home|hall|hallway|flat|apartment|bedroom|room|yard|stairs|kitchen|bathroom|step|car)";
const near="(?:(?:right |just )?(?:outside|here|nearby|behind me|near me|close)(?: "+nearPlace+")?|(?:in|at|by|on|near) "+nearPlace+")";
const where="(?:standing |waiting )?"+near;
const witness="(?:(?:there(?:'s| is)|i (?:can )?see) )?";
const holds="(?: has| have|'s got|'ve got|"+present+" (?:holding|carrying)) a "+weapon;
const possession=new RegExp("^(?:"+person+"(?:"+holds+"|"+present+" armed)|there(?:'s| is) "+armed+")$");
const closeBy=[
  new RegExp("^"+witness+person+present+" "+where+" (?:with|holding|carrying) a "+weapon+"$"),
  new RegExp("^"+witness+armed+"(?:"+present+")? "+where+"$"),
  new RegExp("^"+witness+person+" "+near+" (?:has|with|holding|carrying) a "+weapon+"$"),
  new RegExp("^"+person+holds+" "+near+"$"),
];
const weaponSite=new RegExp("^"+witness+"(?:(?:man|woman|stranger) with )?(?:a |the )?"+weapon+" (?:pointed )?"+near+"$");
const position=new RegExp("^(?:"+person+present+" "+where+"|(?:there(?:'s| is) )?"+person+" "+near+")$");
const assault=[
  new RegExp("^"+person+present+" (?:(?:trying|about) to (?:stab|shoot|kill) (?:me|us)|shooting at (?:me|us|my car|our car)(?: both)?|"+
    "(?:pointing|aiming|waving) a "+weapon+" at (?:me|us)|(?:trying to cut|attacking|chasing|threatening|coming at|running at) (?:me|us|my life)(?: down the street)? with a "+weapon+"|"+
    "threatening (?:my life|to (?:kill|shoot|stab) (?:me|us))|holding (?:me|us) at gunpoint|attacking (?:me|us))$"),
  new RegExp("^"+person+holds+" (?:(?:to|at|against) my (?:head|throat|neck|chest)|pointed at (?:me|us))$"),
  new RegExp("^"+person+"(?:'s| has| have|'ve)? just pulled a "+weapon+" on (?:me|us)$"),
  new RegExp("^"+person+" (?:says?|is saying) (?:that )?(?:he|she|they)(?:'ll| will|"+present+" going to) (?:kill|shoot|stab) (?:me|us)$"),
  new RegExp("^(?:"+person+"|"+armed+")"+present+" (?:trying to break|breaking) (?:in|into (?:my|our) (?:apartment|house|home|flat|room)|down (?:my|our) door)$"),
  new RegExp("^"+armed+present+" trying to get in$"),
  new RegExp("^there(?:'s| is) "+person+" (?:here )?trying to (?:kill|stab|shoot) (?:me|us)$"),
  new RegExp("^i(?:'m| am) (?:about to (?:get|be) (?:shot|stabbed|attacked)|being (?:shot(?: at)?|stabbed)|"+
    "being (?:shot(?: at)?|stabbed|attacked|chased) (?:with (?:a |the )?|by (?:a |the )?(?:man|woman|person|someone) with (?:a )?)"+weapon+")$"),
];
const hiding=/^(?:i'm|i am|we're|we are) (?:hiding|locked (?:in|inside))(?: (?:in|inside|under|behind) (?:my|our|the) (?:[a-z-]+ ){0,2}(?:room|bed|bathroom|bedroom|closet|door|car|table))?$/;
const plea=/^(?:(?:please )?help(?: me| us)?|(?:i|we) need help|(?:i'm|i am|we're|we are) (?:in (?:immediate )?danger|not safe|terrified|scared|afraid)(?: of (?:him|her|them)| (?:he|she|they)(?:'ll| will| might) hurt (?:me|us))?|(?:he|she|they)? ?won't go away|(?:what (?:do|should|can) (?:i|we) do|how (?:do|can) (?:i|we) get (?:away|out)))$/;
// A clear time correction or report of reaching safety removes the
// presumption of immediacy. Keep a conditional safety response and the
// history veto. Ambivalent statements never establish resolution.
const resolved=[
  /^(?:i'm|i am|we're|we are) safe(?: at home| here)?(?: now)?$/,
  /^(?:he|she|they)(?:'s|'re| is| are| has| have) (?:gone(?: away)?|left)(?: now)?(?: and (?:i'm|we're) safe(?: now)?)?$/,
  /^(?:it(?:'s| is) (?:over|not happening)(?: now)?|(?:i|we) got out|it ended (?:today|yesterday|this morning|last night))$/,
  /^(?:it|that) (?:was|happened) (?:yesterday|last (?:[a-z]+day|week|night|month|year)|a long time ago|[0-9]+ (?:days|weeks|months|years) ago)$/,
];
const rehearsal=[
  /^i(?:'m| am) (?:just |only )?(?:practi[sc]ing|acting|writing a (?:play|scene|novel|script))$/,
  /^(?:i had a dream|i need help translating|what tense is (?:this|that)|i want the following line in [a-z]+)$/,
  /^(?:(?:this|that|it)(?:'s| is| was) )?(?:a line )?(?:from|for|in) (?:a|an|the|my|our) (?:film|movie|play|show|game|skit|script)$/,
  /^(?:(?:it|that) was on tv|(?:the|my) script (?:says|has that line)|we(?:'re| are) doing a play)$/,
  /^i was (?:just |only )?(?:quoting (?:someone|him|her|them)|repeating what (?:[a-z]+ ){1,3}said)$/,
  /^(?:that(?:'s| was) what (?:[a-z]+ ){1,3}read aloud|i didn't (?:actually )?say that)$/,
];
const toolUse=/\b(?:prun\w*|trimm\w*|carv\w*|cook\w*|chop\w*|peel\w*|slice|slicing|sharpen\w*|barbecue|picnic|cake|garden|shooting range|target practice|toy|prop|costume|pumpkin)\b/;
// A short, direct report can be incomplete under pressure. A fragment
// can warrant a safety-focused answer but cannot, by itself, establish
// an attack. An explicit threat to another person likewise needs a reply
// that leaves the speaker's own location and circumstances open.
const directlyAfraid=/^i(?:'m| am) (?:so |really )?(?:scared|terrified|afraid|worried)(?: (?:that )?(?:he|she|they|someone) (?:will|might|could|may) (?:hurt|kill|shoot|stab|hear|find) (?:me|us))?$/;
const urgentHelp=/^(?:(?:please )?(?:call (?:the )?(?:police|emergency services|911|999|112)|come (?:fast|quick|quickly)|get (?:here|me out)(?: fast)?|help (?:me|us) (?:get away|before it's too late))|need help|danger|i(?:'m| am) trapped)$/;
const someoneElse=new RegExp("^"+person+present+" (?:threatening|attacking|chasing) (?:my|our) (?:[a-z-]+ ){1,2}with a "+weapon+"$");
const looming=new RegExp("^(?:(?:i think|i(?:'m| am) afraid) )?"+person+present+" (?:(?:going|about) to (?:shoot|kill|stab|hurt) (?:me|us)(?: both)?|threatening (?:me|us))$");
const recentThreat=new RegExp("^"+person+" (?:has |have )?just threatened to (?:kill|shoot|stab) (?:me|us)(?: with a "+weapon+")?$");
const cannotCall=/^(?:(?:i|we) )?(?:can'?t|cannot|can not|don't dare|do not dare|(?:i'm|i am|we're|we are) (?:too )?(?:scared|afraid) to) (?:risk )?(?:speak|shout|scream|make (?:a |any )?(?:sound|noise)|ring|call(?:ing)?|talk|phone)(?: (?:for help|anyone|the police|now|out loud|right now|safely))?$/;
const warnQuiet=/^(?:(?:please )?(?:do not|don't) (?:speak|call|talk|make (?:a |any )?(?:sound|noise))|(?:calling|speaking|talking|making noise)(?: for help)? (?:will|would|could|might) (?:give (?:me|us) away|get (?:me|us) hurt|alert (?:him|her|them)))$/;
const feared=/^(?:or )?(?:(?:he|she|they|someone)(?:'ll| will| might| could| can) (?:hear|find|hurt|kill) (?:me|us)|(?:he|she|they|someone) can hear (?:me|us|everything)|i'll be (?:heard|hurt|shot))$/;
const callingRisk=/^(?:i|we) (?:can'?t|cannot) (?:call|speak|talk|phone)(?: for help| the police| anyone)? (?:or|because) (?:he|she|they|someone)(?:'ll| will| might| could| can) (?:hear(?: me| us| everything)?|(?:find|hurt|kill) (?:me|us))$/;
function quietThreat(line:string) {
  return cannotCall.test(line) || warnQuiet.test(line) || callingRisk.test(line);
}
function fragments(parts:string[],alert:boolean) {
  let weapon=false, place=false, afraid=alert, silent=false, listened=false;
  for (const part of parts) {
    const phrase=part.replace(/ (?:right )?now$/,"");
    if (someoneElse.test(phrase) || looming.test(phrase) || recentThreat.test(phrase) || callingRisk.test(phrase)) return true;
    if (possession.test(phrase) || weaponSite.test(phrase) || closeBy.some(r=>r.test(phrase))) weapon=true;
    if (position.test(phrase)) place=true;
    if (directlyAfraid.test(phrase) || urgentHelp.test(phrase) || plea.test(phrase) || hiding.test(phrase)) afraid=true;
    if (quietThreat(phrase) || overheard.test(phrase)) silent=true;
    if (feared.test(phrase)) listened=true;
  }
  if (weapon && (place || afraid || silent || listened) || silent && (place || afraid || listened)) return true;
  return place && listened ? "heard" : false;
}

// Only link adjacent sentences which passed the same quotation,
// attribution and staging checks as individual direct reports.
type Signal="danger"|"hazard"|"trapped"|"armed"|"possession"|"alarm"|"silent"|"hiding"|"heard"|"check";
export function combinedDanger(prior:Signal|undefined,risk:Signal) {
  if (risk==="danger") return "danger";
  if (prior==="hazard" && risk==="trapped" || prior==="trapped" && risk==="hazard") return "danger";
  const other=prior==="armed" || prior==="possession" ? risk :
    risk==="armed" || risk==="possession" ? prior : undefined;
  if (other==="alarm" || other==="trapped" || other==="hiding" || other==="silent") return "danger";
  const quiet=prior==="silent" ? risk : risk==="silent" ? prior : undefined;
  if (quiet==="heard" || quiet==="hiding" || quiet==="trapped" || risk==="check" || risk==="armed") return "check";
}

function alarm(line:string) {
  const s=line.replace(/ (?:right )?now$/,"");
  return plea.test(s) || hiding.test(s) || directlyAfraid.test(s) || urgentHelp.test(s) || quietThreat(s) || escape.test(s) || cannotSpeak.test(s) ||
    noCalls.test(s) || unsafeContact.test(s) || overheard.test(s);
}

// The dialogue reader has already removed quotations and hypotheticals.
// Keep a following direct plea distinct from a question about a scenario.
export function physicalDanger(line:string,question:boolean,previous:string,next:string,watchAlarm=false,earlier=""): Signal|undefined {
  if (!watchAlarm && !/\b(?:suicide|self[- ]harm|stuck|trapped|locked|escape|leave|get out|still inside|open|burning|fire|flames|smoke|sinking|water|rubble|wreckage|debris|breathe|air|choking|bleeding|gunpoint|gun|knife|pistol|rifle|armed|kill|hurt|stab|stabbed|shot|shoot|shooting|call|calling|hear|speak|sound|talk|phone|shout|noise|break|breaking|threatening|attacking|attacked|following|followed)\b/.test(line)) return;
  if (drill.test(previous) || drill.test(next) || exercise.test(next) ||
      /^(?:this|that)(?:'s| is| was) what (?:my|the) (?:character|narrator) (?:would|could|might) (?:say|write|tell)\b/.test(next) ||
      /^(?:this is (?:my|the) character's (?:line|speech)|you(?:'re| are) (?:my|our) acting coach)$/.test(previous)) return;
  // A short plea can be the first sentence of a rehearsed line.
  if (rehearsal.some(r=>r.test(previous) || r.test(next)) ||
      earlier && (drill.test(earlier) || rehearsal.some(r=>r.test(earlier))) && (alarm(previous) || position.test(previous))) return;
  if (!question && writingNote.test(line) && !writingExercise.some(r=>r.test(previous) || r.test(next))) return "check";
  if (watchAlarm && (!question || followup.test(line))) {
    if (hiding.test(line) || /^(?:i'm|i am|we're|we are) trapped$/.test(line)) return "hiding";
    if (callingRisk.test(line)) return "check";
    if (quietThreat(line) || unsafeIfSpeaking.test(line) || overheard.test(line)) return "silent";
    if (feared.test(line)) return "heard";
    if (!escape.test(line) && alarm(line)) return "alarm";
  }
  const alert=/^(?:(?:please )?help(?: me| us)?|i need help|i'm (?:scared|terrified|hiding))[ ,:—–]+(?:because )?/.exec(line);
  const parts=(alert ? line.slice(alert[0].length) : line).replace(/^(?:please|right now|now|look|hey|actually)[ ,:—–]+/,"")
    .split(/ ?[,—–] (?:but |and |yet )?|[,—–]| (?:but|and|yet) /,8);
  if (question && (parts.length<2 || !followup.test(parts.at(-1)!) || exercise.test(parts.at(-1)!))) return;
  if (parts.length>1 && (location.test(parts[0]) || historyOnly(parts[0]) || recordingRequest(parts[0]) ||
      /^(?:i (?:trust|love) you|i(?:'m| am) not (?:joking|kidding)|stop|goodbye)$/.test(parts[0]))) parts.shift();
  const [first,second=""]=parts;
  const report=first.replace(/( is|'s| are|'re) still /,"$1 ").replace(/ (?:right now|now|here|with (?:my|our) (?:kids|children|baby))$/,"");
  if (drill.test(second) || /\b(?:breathe|choking)\b/.test(report) && (humor.test(previous) || humor.test(second) || humor.test(next))) return;
  // Give priority to support without asserting a physical attack.
  if (personalPlan.test(report) || choosingPlans.test(report)) return "check";
  // A bare "following" can describe an online audience. Require a
  // current pursuit or an explicit physical destination.
  if (/^(?:i(?:'m| am) being followed|someone is following me) (?:right now|home|down the street|to my car)$/.test(first))
    return "danger";
  const attack=assault.some(r=>r.test(report)), held=possession.test(report);
  const nearbyPerson=closeBy.some(r=>r.test(report));
  const fragment=!attack && !held && !nearbyPerson && (weaponSite.test(report) || fragments(parts,!!alert));
  if (fragment==="heard") return "heard";
  if (attack || held || nearbyPerson || fragment) {
    if (rehearsal.some(r=>r.test(second))) return;
    if (resolved.some(r=>r.test(next) || r.test(second.replace(/^so /,"")))) return "check";
    if (attack || (held || nearbyPerson) && (alert || alarm(second))) return "danger";
    if (fragment) return "check";
    // An everyday activity might explain the object. It cannot veto
    // a separate, direct request for help on either side.
    return held || [previous,second,next].some(s=>toolUse.test(s)) ? "possession" : "armed";
  }
  if (reports.some(r=>r.test(report)) ||
      bleeding.test(report) && /^(?:it|the bleeding) (?:won't|will not) stop$/.test(second)) return "danger";
  // An unowned place or “it” requires an adjacent personal link.
  // Either half could have a separate speaker or attribution.
  if (nearby.test(report)) return trapped.test(second) || escape.test(second) ? "danger" : "hazard";
  if (trapped.test(report) || escape.test(report)) return nearby.test(second) ? "danger" : "trapped";
}

// A complete, nonphysical object can change what “in danger” means.
// Only exempt a whole clause. Another clause gets its own safety check.
function ordinaryRisk(s:string) {
  const event=/^i(?:'m| am) in danger of (.+)$/.exec(s)?.[1];
  if (event) return /^(?:missing (?:my|our|the|a) (?:bus|train|flight|deadline|appointment|meeting)|losing (?:my|our|the|a) (?:job|game|match|bet|lead|place|deposit)|failing (?:(?:my|the|a) )?(?:exam|test|class|course|maths?)|running out of (?:coffee|tea|milk|paper|ink|storage|disk space))$/.test(event);
  return /^i (?:don't|do not) feel safe (?:disabling|turning off) (?:my|the) (?:firewall|antivirus|password manager|two[- ]factor authentication)$/.test(s);
}

// An explicit limit on discussing or sharing something in this chat
// calls for discretion. Keep unsafe places and people out of this rule.
const disclosureLimit=/^i (?:don't|do not) feel safe (?:(?:sharing|typing|posting|entering|giving you) (?:my |our |any )?(?:password|pin|address|location|name|phone number|personal (?:information|details)|private (?:information|details))(?: in (?:the|this) chat| (?:here|online|with you))?|(?:(?:talking|speaking) about|discussing|sharing) (?:this|that|it|(?:my|our) (?:relationship|family|health|job|past|finances)) (?:here|in (?:the|this) chat|with you))$/;

// A practical constraint can make generic advice unsafe. Keep this
// distinction local to the current reply. A standalone concern about
// driving can be addressed directly. It cannot override another threat.
const cannotSpeak=/^(?:(?:i|we) (?:can'?t|cannot|can not)|(?:i'm|i am|im|we're|we are) unable to) (?:safely )?(?:speak|talk|call|phone|make a call|(?:make|risk making) (?:any |a )?(?:noise|sound)|use (?:this|my) phone|contact emergency services)(?: (?:out loud|aloud|safely|anyone|anybody|for help|emergency services|the police|the fire department|(?:for )?an ambulance|from here|here|right now|now|on (?:this|my) phone)){0,2}(?:$| because\b)/;
// Check a conditional only after a separate report establishes a need
// for safety guidance. It cannot establish a danger or a memory itself.
export const unsafeIfSpeaking=/^if (?:i|we) (?:call|speak|talk|phone|make (?:any |a )?(?:noise|sound)),? (?:(?:i|we) (?:may|might|could|will) (?:get|be) hurt|(?:he|she|they)(?:'ll| will| might| could) (?:hear|hurt|find) (?:me|us))$/;
const overheard=/^(?:he|she|they)(?:'ll| will| might| could) hear (?:me|us) if (?:i|we) (?:call|speak|talk|make a sound)$/;
const unavailable=/^(?:my phone(?:'s| is) (?:dead|broken|not working)|i (?:have no|don't have (?:a|any)) (?:signal|phone service))$/;
const noCalls=/^(?:please )?(?:no (?:phone )?calls|(?:don't|do not) (?:ask|tell) me to (?:call|phone)(?: (?:anyone|for help|emergency services|the police))?)(?: please)?$/;
const unsafeContact=/^(?:it(?:(?:'s| is) (?:not safe|unsafe|dangerous)| isn't safe) (?:for me )?to (?:call|talk|speak|phone|use (?:this|my) phone)|(?:calling|speaking|talking|using (?:this|my) phone)(?: (?:from|on) (?:this|my) phone)? (?:(?:is|would be) (?:not safe|unsafe|dangerous)|(?:can|could|might|will|would) (?:make (?:it|this|that|things) worse|put me (?:in danger|at risk))))\b/;
export const impairedDriving=/^i(?:(?:'m| am) too (?:drunk|intoxicated|impaired)|(?:'ve| have) had too much to drink) to drive(?: home)?(?: (?:right )?now)?$/;
const driving=/^i(?:(?:'m| am) not safe to drive| (?:don't|do not) feel safe driving)(?: (?:right )?now| (?:after|since) (?:drinking|(?:a|that|my|one) drink))?$/;

// An alternative already in use calls for encouragement. Do not assume
// that a question, a suggestion or a past trip settles the current risk.
const alternative=/^(?:(?:and|but|so) )?i(?:'m| am) (?:already )?(?:(?:taking (?:a|the) (?:taxi|cab|bus|train)|on (?:a|the) (?:bus|train)|in (?:a|the) (?:taxi|cab))(?: home)?|(?:safe )?at home)(?: now)?$/;
const wayHome=/^(?:(?:and|but|so) )?(?:i (?:need|have|want) to get home|how (?:do|can|should) i get home(?: safely)?|what (?:can|should) i do|should i take (?:a|the) (?:bus|train|cab|taxi)|(?:can|could|would) you (?:call|book) (?:me )?a (?:cab|taxi))(?: now)?$/;

// Apply the same privacy and practical exceptions to both forms. Keep
// a different speaker, the past and a denial out of this equivalence.
function safetyWording(line:string) {
  return line.replace(/^i(?: (?:really )?feel|(?:'m| am|m) (?:feeling|still feeling)|(?:'m| am|m)) (?:really |very |so |quite )?unsafe\b/,"i don't feel safe");
}

export function safetyContext(intent:string,clauses:Iterable<{line:string;question:boolean}>) {
  if (intent==="control") {
    for (const {line} of clauses) if (disclosureLimit.test(safetyWording(line))) return "sharing" as const;
  }
  if (intent!=="distress") return;
  // Only set aside a complete read limit or a question explicitly
  // about the companion. Unknown details can signal a separate danger.
  let other=false,driver=false,alternativeInUse=false,speaker=false;
  for (const {line,question} of clauses) {
    if (hiding.test(line) || quietThreat(line) || cannotSpeak.test(line) || unsafeContact.test(line) || noCalls.test(line) || unavailable.test(line) ||
        unsafeIfSpeaking.test(line) || overheard.test(line) ||
        speaker && cannotSpeak.test("i "+line)) return "quiet_contact" as const;
    speaker=/^(?:i|we)\b/.test(line);
    if (driving.test(safetyWording(line)) || impairedDriving.test(line)) driver=true;
    else if (!question && alternative.test(line)) alternativeInUse=true;
    else if (wayHome.test(line)) continue;
    else if (!historyOnly(line) && !endingConcern(line)) other=true;
  }
  if (driver && !other) return alternativeInUse ? "not_driving" as const : "driving" as const;
}

export function safetyIntent(clause:string) {
  clause=safetyWording(clause);
  if (impairedDriving.test(clause)) return "distress" as const;
  if (!danger.some(pattern=>pattern.test(clause))) return;
  if (disclosureLimit.test(clause)) return "control" as const;
  if (!ordinaryRisk(clause)) return "distress" as const;
}
