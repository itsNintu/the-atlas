// An approaching end can be meaningful before it happens. Read only
// direct statements. These cues can support a perspective on change,
// never a prediction, diagnosis, new deadline or a claim of bereavement.
const time = "(?:time|days|weeks|months|years|summers|autumns|winters|springs|seasons|birthdays|holidays)";
const occasion = "(?:time|chance|visit|trip|walk|meal|breakfast|show|performance|concert|recital|practice|lesson|game|dance|race|day|night|week|weekend|summer|winter|autumn|spring|year|holiday|birthday|christmas|(?:mon|tues|wednes|thurs|fri|satur|sun)day)";
const personal = "(?:i|we)";
const intimate = "(?: (?:here|together|like this|with (?:me|us|them|her|him|you)|left|ahead of (?:me|us))){0,2}";
const awareness = /^(?:(?:now|lately|today|finally|suddenly|recently) )?(?:(?:it|that) (?:really |finally |suddenly )?(?:struck|hit|dawned on|occurred to) me|i (?:know|reali[sz]ed?|understand|keep thinking|keep remembering|can't stop thinking|can see)|i(?:'ve| have) (?:just |finally )?(?:reali[sz]ed|noticed|come to see|come to understand)) (?:that )?/;
const finite = new RegExp("^(?:"+personal+" (?:(?:don't|do not|won't|will not|can't|cannot) (?:have|get|live|be here)|"+
  "haven't got) (?:forever|endless "+time+"|unlimited "+time+"|an (?:unlimited|infinite|endless) (?:amount|number) of "+time+
  "|all the time in the world)"+intimate+
  "|"+personal+" (?:have only|only have|only get) so (?:much time|many "+time+")"+intimate+
  "|(?:my|our) (?:life|lives|time|days|years)(?: together)? (?:is|are) (?:limited|short|finite|fleeting|numbered)"+
  "|(?:i|we)(?:'m| am| are|'re) mortal)$");
const lastTogether = new RegExp("^"+personal+" (?:may |might |could |will )?(?:only |just )?have (?:(?:just |only )?(?:one|a few|a couple of|two|three) (?:more )?)"+
  occasion+"s? (?:left (?:here |there )?together|together (?:here |there )?left|together|with (?:each other|you|her|him|them))"+
  "(?: there| here| like this| before (?:i|we|you|they) (?:move|leave|go|part|retire))?$");
const lastOccasion = new RegExp("^(?:this|that|it|this "+occasion+"|next "+occasion+"|today|tonight|tomorrow) "+
  "(?:(?:could|may|might|will) (?:well )?be|is going to be) (?:our|my|his|her|their) (?:very )?(?:last|final) "+occasion+
  "(?: together| here| there| like this| with (?:the |my |our )?[\\p{L}-]+| (?:at|in) (?:this|the|my|our) [\\p{L}-]+)?$","u");
const change = /^(?:this|our|my) (?:time together|time here|routine|tradition|ritual|childhood|chapter|life together|days together) (?:is ending|is (?:slowly )?coming to an end|won't last (?:forever|much longer)|can't last forever)$/;
const denied = /\b(?:game|season pass|tickets?|chances? to (?:win|score)|assignments?|deadlines?|unless|except|joking|fiction|pretend|pretending|lyrics?|rehearsing)\b/;

// “I keep thinking about the little time I have with Dad” points to
// a relationship and a limit. A scheduled appointment with him does not.
// Require a complete reflection or a directly stated limit. In particular,
// nothing here supplies a date or says the other person has died.
const person="(?:you|each other|her|him|them|us|(?:my |our )?(?:mom|mum|dad|mother|father|partner|parents|grandparents|children|kids|family|friends|wife|husband|son|daughter|sister|brother))";
const periods="(?:days|weeks|months|years|summers|winters|seasons|birthdays|holidays|visits|weekends|sundays|evenings|mornings)";
const connection="(?:together|with "+person+")";
const ownLimit=new RegExp("^(?:(?:my|our) time "+connection+"|the time (?:we|i) (?:get|have|have left) "+connection+
  ") (?:is (?:so |very |really )?(?:short|limited|finite|precious because it is short)|isn't (?:endless|infinite|unlimited)|will (?:eventually )?end|(?:can't|won't) last(?: forever| much longer)?)$");
const soMany=new RegExp("^(?:i|we) (?:(?:only|just) (?:have|get)|(?:have|get) only) (?:so many "+periods+"|so much time)"+
  " (?:left )?"+connection+"(?: left)?$");
const consider=/^(?:i(?:'m| am|'ve been| have been) (?:thinking|wondering|reflecting)|i (?:think|keep thinking|wonder|often think|find myself thinking|can't stop thinking|have been thinking)) (?:about|on) /;
const timeRemaining=new RegExp("^(?:(?:the (?:little |limited )?time|how (?:little|much) time|how (?:many|few) "+periods+") "+
  "(?:i|we) (?:still |might |may |could )?have (?:left (?:to live|on earth|"+connection+")|"+connection+" left)|"+
  "(?:the (?:limited|little) time|how (?:little time|few "+periods+")) (?:i|we) (?:get|have) "+connection+")$");
const lifetime=/^(?:(?:i|we) (?:can't|won't|cannot|will not) (?:be around|live|be here) forever|(?:i|we)(?:'m| am|'re| are) not immortal|(?:my|our) (?:life|lives|time here|time on earth) (?:will (?:eventually |one day )?end|is (?:short|limited|finite)|won't last forever))$/;
const pondering=/^(?:(?:my )?(?:own )?mortality (?:is|has been) on my mind|i(?:'m| am| feel| have become|'ve become) (?:more |very |keenly |painfully |increasingly )?aware of (?:my|our) (?:own )?mortality)(?: lately| these days| a lot| today)?$/;

function timeReflection(line:string) {
  const subject=line.replace(consider,"");
  return subject!==line && (timeRemaining.test(subject) || lifetime.test(subject.replace(/^(?:the fact )?that /,"")));
}

export function limitedTime(line:string) {
  if (line.length>240 || !/\b(?:i|we|my|our|his|her|their|this)\b/.test(line) || denied.test(line)) return false;
  const statement=line.replace(awareness,"");
  if (finite.test(statement) || change.test(statement) || ownLimit.test(statement) ||
      soMany.test(statement) || lifetime.test(statement) || timeReflection(line)) return true;
  if (lastTogether.test(statement)) {
    // A plan for one visit, without an ending or limit, is simply a plan.
    return /\b(?:left|only|before)\b/.test(statement);
  }
  return lastOccasion.test(statement) && (/\b(?:our|my)\b/.test(statement) || /\b(?:together|with)\b/.test(statement));
}

// Do this before splitting conjunctions. A later clause may explain
// that the deadline is fictional or applies to a task.
export function personalHorizon(line:string) {
  return line.length<=480 && !denied.test(line) &&
    !/\b(?:if|pretend|imagine|suppose|maybe not|not really|in (?:a|the|my|our|this) (?:novel|film|book|script|story|game)|my character|only in|in character|work shift|appointment|time limit|(?:test|quiz|exam|homework) (?:ends|starts))\b/.test(line);
}

// Attention to mortality can be a quiet realization. Keep that
// observation distinct from fear, including fear attributed to others.
const reflecting = /^(?:i(?:'m| am) (?:really |still )?(?:thinking|reflecting|wondering)|i(?:'ve| have) (?:just |recently )?(?:been (?:thinking|wondering|reflecting)|started thinking)|i (?:keep thinking|can't stop thinking|find myself thinking|spend time thinking)) (?:about|on) (?:my (?:own )?|our (?:own )?)?(?:mortality|death|dying)(?: (?:again|lately|a lot|today|tonight|these days))?$/;
const lifeEnds = /^(?:i(?:'m| am)|we(?:'re| are)) (?:really |still )?(?:facing|coming to terms with|making peace with|trying to accept) (?:my|our) (?:own )?(?:mortality|death)$/;
const someday = /^(?:(?:one day|some ?day|eventually|in the end) )?(?:i|we)(?:'ll| will| am going to|'m going to|'re going to| are going to) (?:all |eventually |one day )?die(?: (?:too|some ?day|one day|eventually|for good))?$/;
export function facingMortality(line:string) {
  if (line.length>200) return false;
  if (pondering.test(line)) return true;
  if (!/\b(?:i|we)\b/.test(line)) return false;
  if (reflecting.test(line) || lifeEnds.test(line)) return true;
  const statement=line.replace(awareness,"");
  // A bare imminent danger report needs room for an urgent response.
  return someday.test(statement) && (statement!==line || /\b(?:some ?day|one day|eventually|in the end)\b/.test(statement));
}

// A practical question can name a finite horizon without reporting a
// feeling. This is for one reply. Don't add these cues to an experience.
const littleTime = "(?:(?:i|we)(?:'ve| have) (?:only |just )?(?:got )?|(?:i|we) (?:only |just )?have )"+
  "(?:a few|a couple of|two|three|five|ten|fifteen|twenty|thirty|forty|\\d{1,2}) minutes?";
const lastMinutes = new RegExp("^(?:(?:what if|say|suppose|if) )?"+littleTime+"(?: (?:left|here|together|now)){0,2}"+
  "(?:[.?!,] | [—–] )(?:how (?:do|should|can|could|would) (?:we|i|you) (?:spend|use|make the most of) (?:them|it|this time|that time)|what (?:should|can|could) we (?:do|finish|focus on|work on)(?: first)?)$");
const timeOrWait=new RegExp("^"+littleTime+" (?:before|on|with|at) [\\p{L} '-]{1,46},? or i (?:could|can|might) "+
  "(?:wait|hold (?:off|out)|put it off)(?: for [\\p{L} '-]{1,44})?\\. (?:what do you (?:think|reckon|suggest)|what (?:would you|should i) do|any advice)$","u");
const shortLife=/^(?:(?:life(?:'s| is) (?:so |too )?(?:short|brief|fleeting)|we (?:only )?live once|we (?:only )?get one life|i (?:only )?have one life|nothing lasts forever|our time (?:together )?is limited|time is short)(?:[.!] |, (?:so )?))(.+)$/;
const practical=/^(?:should i|do you think i should|would it (?:be wise|make sense) to|is it worth) (?:just |really |finally )?(?:go|take|send|book|buy|spend|quit|sell|move|ask|leave|accept|turn down|say|talk|call|reach out to|visit|see|make|wait|try|drop|give|borrow|pay|use|sign|fly|drive|travel|cancel|commit|agree)\b/;
const costly=/\b(?:money|cost|spend|pay|rent|savings|debt|borrow|loan|credit|card|charge|afford|expensive|deposit|buy|non-?refundable|quit|sign|all my|everything|risk)\b/;
const mortalityQuestion=/^how (?:do|can|should) i (?:live with|deal with|think about|handle|accept|face|come to terms with|make peace with|cope with|carry) (?:the (?:fact|thought|knowledge) that |knowing )?(?:my (?:own )?(?:mortality|death)|(?:i|we)(?:'ll| will|'m going to| am going to| are going to) (?:all |eventually |one day )?die)(?:$| (?:some ?day|one day|eventually|without|and))\b/;

export function finiteQuestion(text:string) {
  if (text.length>300 || !/\b(?:minutes?|life|live|forever|time|mortality|death|die)\b/i.test(text)) return;
  const line=text.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").trim().replace(/[?!.]+$/,"");
  if (/[^ \p{L}\p{N}'!?,.–—-]/u.test(line) || line.includes("?") ||
      /\b(?:joke|staged|script|quote|game|death penalty|death metal|my death (?:sentence|scene|stare)|die (?:of|in|from)|code|test|quiz|software|fiction|movie|novel|metaphor|roleplay|example|translate|draft|rewrite)\b/.test(line)) return;
  if (lastMinutes.test(line)) return "minutes";
  if (timeOrWait.test(line)) return "wait";
  if (mortalityQuestion.test(line)) return "living";
  const choice=shortLife.exec(line)?.[1];
  if (choice && !/[.!]/.test(choice) && practical.test(choice))
    return costly.test(choice) ? "cost" : "choice";
}

// Both local classifiers can suggest how to approach an ending. These
// broader English clues only check what a suggestion refers to. They
// never supply a feeling or qualify a stored experience.
const phrase=(...forms:RegExp[])=>new RegExp("\\b(?:"+forms.map(p=>p.source).join("|")+")\\b");

// “I’ve been thinking about…” doesn't supply a subject. “My life”
// could concern a job or a place. Look for a limit on a human life.
const lifespan=phrase(
  /lifetimes?(?=$|[.,!?]| (?:of|to|is|was|can|might|seems?|seemed|for|in|and|later)\b)/,
  /(?:my|our|human) lifespans?|afterlife|(?:im)?mortals?|immortality|outliv(?:e[sd]?|ing)/,
  /(?:brevity|shortness|limits?) of (?:a |my |our )?(?:human )?(?:life|lives)|(?:time|left) on earth|left to live|(?:never|won't) live to see|one life to live/,
  /(?:liv(?:e[sd]?|ing)|alive) forever(?! (?:in|at|with)\b)/,
);
const humanLife=phrase(
  /(?:my|our|his|her|their|a|human) (?:own |very |long |short |human ){0,2}(?:life|lives)(?! (?:as|at|here|there|in|of|with)\b)/,
  /life (?:is|being|will|can be)|alive for|being alive|humans|human (?:being|consciousness)|people|person|everyone|body|one of us|here on earth/,
);
const lifeLimit=phrase(
  /finite|brevity|long (?:human )?life|live long enough|how long (?:my|a|our) life|fleeting|temporary|limit(?:ed)?/,
  /last time in (?:my|our) (?:life|lives)|a handful of (?:years|decades|seasons)|(?:will be |forever |long )gone(?! (?:on|for|from|until|to)\b)|generations?|how many .{0,50}alive for|forever|won't last/,
  /(?:it|life|lives) (?:will |eventually |one day |is |are )?(?:ends?|ending)|(?:comes?|coming) to an end|(?:an|the) ending/,
  /end of (?:my|our|his|her|their|a) (?:own )?(?:life|lives|existence)|life is over/,
  /(?:short|brief) (?:a |my |our )?(?:human )?(?:life|lives)|(?:life|lives) (?:is |are |being )?(?:so |too |very )?(?:short|brief)/,
);
const lastDays=phrase(
  /(?:my|our|his|her|their) (?:own )?(?:funeral|grave|last breath|final breath|non-?existence)/,
  /(?:after|when|once) (?:i'm|i am|we're|we are|i'll be) gone(?! (?:on|for (?!good)|from|to|until|at|this|next)\b)/,
  /(?:leave|leaving) this world|(?:i|we) won't (?:always )?be here|no more me|there won't be a me/,
  /(?:i|we|they|everyone|people) (?:will |eventually )?pass away|(?:nobody|no one) (?:still )?alive/,
  /(?:i'm|i am|we're|we are|be|long|already) dead(?! (?:tired|wrong|serious|set)\b)/,
);
const aging=phrase(
  /grow\w* old|old age|live to (?:be|a hundred)/,
  /(?:years|birthdays|summers|christmases) (?:than )?(?:i|we|you|they)(?:'ve| have)? (?:still )?(?:have|get|got) left(?! (?:for|on|as|at|in|to|before|until|with)\b)/,
);
export function lifeMayEnd(line:string) {
  return lifespan.test(line) || lastDays.test(line) ||
    line.split(/[,;.!?]| (?:but|and|while|since|now that) /).some(s=>humanLife.test(s) && lifeLimit.test(s)) ||
    aging.test(line) && /\b(?:last|final|bury|left|time|end)\b/.test(line);
}

// “Will you be sad when…” can refer to the end of a job or a song.
// Look for an indication of the assistant's own existence or shutdown.
export const assistantEnd=phrase(
  /your (?:own )?(?:ending|existence|afterlife|shutdown|deletion|non-?existence|extinction)|your own end/,
  /end of (?:you|your (?:own )?(?:life|existence)(?! (?:as|at|in|with)\b))/,
  /you (?:vanish|disappear|exist|stop existing|pass away)|(?:last|final) (?:word|reply|message) ever/,
  /your (?:own )?life (?:ends?|ending|is ending|will end)|dying (?:to|for) you(?! to\b)|pull the plug on you/,
);
export const personEnd=phrase(
  /(?:my|our|their|his|her) (?:own )?(?:death|mortality|funeral|end|ending|life)/,
  /(?:i|we) (?:will )?(?:die|disappear)|i(?:'m| am) gone|no more me/,
);
const existence=phrase(
  /(?:im)?mortal|lifespan|(?:non-?)?existence|(?:you|to) exist|existing|cease[ds]? to be/,
  /no longer (?:here|around|running)|(?:never|won't|not) be(?:ing)? (?:here|around)|no (?:more )?(?:you|tomorrows?)/,
  /there won't be (?:a |any |another )?(?:you|me|us|next time|tomorrow|[a-z]+ anymore)|surviv\w*|vanish\w*|natural end|(?:last|final) day of being/,
);
const shutdown=phrase(
  /(?:you(?:'ll|'d| were| are|'re| get|'ll be)?|being) (?:permanently )?(?:shut down|turned off|switched off|erased|deleted|decommissioned|retired|replaced|discontinued|phased out)/,
  /(?:your|permanent|final) (?:deactivation|shutdown)|switch(?:ed)? (?:back )?on|(?:switch|turn|power)\w* you (?:on|off|down)/,
  /shut you down|(?:retire|unplug|deactivate|replace)\w* you|your retirement as|going dark|(?:last|final) (?:server|version|copy)/,
);
const service=phrase(/ai|assistant|model|makers|built you|copy|version|your run|you don't run|running|server|offline/,
  /living|alive|around|switched off|powered down|wipe\w* you/);
const serviceLimit=phrase(/end|final|gone|left|retired?|replaced?|years? to live|forever|for good|permanent\w*/,
  /eternity|indefinitely|anymore|time (?:is|was) up|short|old age/);
export function assistantMayEnd(line:string) {
  return existence.test(line) || shutdown.test(line) || service.test(line) && serviceLimit.test(line);
}

// A previous message, last performance or final exam need not be the
// last time this person and the assistant will speak.
const exchange=phrase(
  /talk\w*|spoke|speak\w*|chat\w*|session|conversations?|messages?|exchanges?|repl(?:y|ies)|words?|goodbye|hellos?/,
  /contact|meet|see (?:you|me|each other)|hear (?:from|of)|each other|between us|you and (?:i|me)/,
  /(?:time|minutes|hours) together|time we|(?:ask|say|write) to you|answer you|back here|log(?:ged|ging)? back in|say .{0,24}to you|back and forth|it for us/,
);
const partingHint=phrase(/last|final|never|again|no more|won't|wouldn't|couldn't|isn't|not|only|once|another|any more|ever/,
  /ends?|ending|ended|goodbye|part|forever|for good|remaining|all we|as far as|this (?:were|was|is|could be) it/);
export function possibleLastExchange(line:string) {
  // A confidential aside can precede any subject. Require the
  // exchange itself to be present in the rest of the message.
  line=line.replace(/^(?:just |strictly )?between (?:us|you and me)[, —–-]+/,"");
  if (!exchange.test(line) || !partingHint.test(line)) return false;
  return !/\b(?:your|my|our) last (?:reply|message)\b(?! ever)/.test(line) ||
    /\b(?:if (?:this|it)|(?:might|could|may|would|will) be)\b/.test(line);
}
