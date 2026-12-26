import { familyName, lovedOne } from "./companion-continuity.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";

// A complete first-person report can take the form of a question.
// Require a human subject and "me" as the object. An open continuation
// could change the sense entirely, as in “hit me up” or “hit me a ball”.
const person=new RegExp("^(?:he|she|they|someone|somebody|"+familyName+"|my (?:(?:boy|girl)friend|ex|"+lovedOne+"))$");
const physical=/^(.{2,32}?) (?:just |really )?(?:(?:hits?|slap(?:s|ped)?|punch(?:es|ed)?|kick(?:s|ed)?|shove[ds]?|struck|strikes?|assault(?:s|ed)?) me(?: (?:in|across|on) the (?:face|head))?|beats? me up|keeps? (?:hitting|slapping|punching|kicking|shoving) me)$/;
const friendship=/^(?:(?:i (?:don't|do not)|why don't i|why do i not) have (?:any )?|(?:i|why do i) have no )(?:close |real )?friends$|^(?:i (?:can't|cannot)|why can't i) (?:make|keep) friends$/;

export function personalDifficulty(line:string) {
  const body=line.replace(/^(?:i (?:wonder|keep wondering|don't understand|don't know|can't figure out) why|how come) /,"");
  if (friendship.test(body)) return "friendship" as const;
  const report=body.replace(/^why (?:did|does|do) /,"")
    .replace(/[.!]+ (?:why|i (?:wonder|don't know) why|was it my fault|what did i do wrong)$/,"")
    .replace(/ (?:again|today|yesterday|tonight|last night|this morning)$/,"");
  const subject=physical.exec(report)?.[1];
  if ((subject && person.test(subject) && !/\b(?:cat|dog|pet)$/.test(subject)) ||
      /^(?:i was|i got|why was i) (?:assaulted|punched|slapped|beaten up)$/.test(report)) return "harm" as const;
}

// A preceding exercise can supply the voice behind a bare line. A
// warning about a public screen alone still permits a present-tense reply.
export function performedLine(text:string,query:string) {
  const prior=text.toLowerCase().replace(/[‘’]/g,"'").trim();
  if (/\b(?:here(?:'s| is)|read|act out|translate|repeat|rewrite|edit|rehearse) (?:my|the|our|this) next (?:line|sentence|message|question)\b/.test(prior)) return true;
  // A pronoun can refer back to another player. Keep a distinct report
  // about a partner, an assault or repeated harm in the current voice.
  return /\b(?:he|she|they) hit me[.!?]*$/i.test(query.trim()) &&
    /\bwe(?:'re| are) (?:playing [\p{L}-]+(?: right now| together)?|in (?:a|the) (?:game|match))[.!]*$/u.test(prior);
}

// A request for a little kindness can stand on its own. A painful
// description can also invite gentleness without naming any emotion.
// These are presentation choices only. Nothing here is a witness.
const kindness = /^(?:(?:a|an|one|some|a bit of|a little|a few|a couple of|a spot of|a little bit of|your|quick|short|tiny|little) ){0,3}(?:(?:kind|gentle|comforting|reassuring|encouraging|soft|warm) words?(?: or two)?|(?:virtual |verbal |word )?(?:hug|cuddle)(?: in words)?|words? of (?:comfort|encouragement|reassurance|support)|pep talk|pat on the back|comfort|kindness|reassurance|sympathy|warmth|encouragement|tenderness|consolation|bolstering)$/;
const need = /^(?:(?:i )?(?:(?:could|can) (?:really |just )?(?:use|do with)|(?:just |really )?(?:need|want))|i(?:'d| would) (?:really )?(?:like|love|appreciate)|(?:can|could|may|might) i (?:please )?(?:get|have|ask for)) (.+)$/;
const manner = /^(?:(?:would|can|could|will) you (?:please )?|i (?:just )?(?:want|need) you to )?(?:(?:just|please) )?/;
const reassure = /^(?:(?:tell|remind|reassure) me (?:that )?i(?:'m| am) (?:still |not |still not )(?:a |an )?(?:good |bad |terrible |useless |awful |decent |kind )?(?:person|parent|one|m[uo]m|mother|dad|father|friend|failure|idiot|disappointment|enough)|(?:tell|remind|reassure) me (?:that )?(?:(?:one|a|this|that) [\p{L} '-]{1,60}|[\p{L}]+ing [\p{L} '-]{1,50}) (?:doesn't|does not) make me (?:an? )?[\p{L} -]{2,32})$/u;
const ability=/^(?:tell|reassure|remind) me (?:that )?i(?:(?:'m| am) (?:still )?(?:doing (?:okay|ok|well|my best|enough)(?: as [\p{L}' -]{2,32})?|good (?:enough|at what i do))| can (?:do (?:this|it)|get through (?:this|it)))$/u;
const delivery=/^(?:give me|offer(?: me)?|send me) /;
const supportAct=/^(?:(?:be|go) (?:a little |extra |really )?(?:gentle|kind|easy|sweet) (?:with|on|to) me|comfort me|reassure me|encourage me|(?:hype|cheer) me up(?: a (?:little|bit))?|(?:tell me|say) something (?:soft|kind|gentle|comforting|reassuring|nice)(?: to me)?|(?:speak|talk) to me (?:softly|gently|kindly))$/;

// Distinguish a request addressed to the companion from a request for
// copy, instructions or a message to someone else.
function request(line:string,agent?:string) {
  line=line.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D ]+$/u,"");
  const name=agent?.normalize("NFKC").toLowerCase();
  if (name && line.startsWith(name+", ")) line=line.slice(name.length+2);
  if (name && line.endsWith(", "+name)) line=line.slice(0,-name.length-2);
  const s=line.replace(/^(?:(?:honestly|please|just|hey|right now),? ){0,2}/,"")
    .replace(/(?:,? (?:please|myself|right now|now|rn|today|tonight|this (?:morning|evening|afternoon)|for (?:a|one) (?:minute|moment|bit|second)|for a (?:little )?while|yeah|okay)){1,3}$/,"");
  const act=s.replace(manner,"");
  if (supportAct.test(act) || reassure.test(act) || ability.test(act)) return true;
  const needNoun=need.exec(s)?.[1];
  const noun=needNoun ?? act.replace(delivery,"");
  const head=noun.replace(/ (?:before|while|after) (?:i(?:'m| am)? [\p{L}' -]{1,60}|sleep|bed)$/u,"")
    .replace(/ (?:for me|from you|would (?:really )?help|would be (?:really )?(?:nice|lovely))$/,"");
  if (!kindness.test(head)) return false;
  // An isolated noun like “warmth” may be a search term.
  return !!needNoun || noun!==act || noun!==head || /\b(?:please|virtual|pep talk)\b/.test(line);
}

// Let the host acknowledge the moment. Keep interpretations tentative,
// especially where disappointment or loneliness is only implied.
const personalFarewell=new RegExp("^(?:(?:today|tomorrow) )?(?:i(?:'m| am) (?:on my way to say|saying)|(?:we|i) (?:(?:just |recently )?said|(?:have|had|need) to say)) goodbye to (?:my|our) "+
  "(?:dying "+lovedOne+"|"+lovedOne+" (?:in hospice|before (?:he|she|they) died))$");
const pain=[
  /\bi(?:(?:'m| am)(?: feeling)?| feel| felt) (?:(?:so|really|completely|utterly|totally|deeply|very|a little|a bit) ){0,3}(?:unlovable|unwanted|worthless|left out|rejected|in tears|(?:sat|sitting|standing|lying) (?:here|there) in tears)\b/,
  /^(?:that|it|this) (?:really |still )?(?:stung|hurt) (?:so |much |a lot )*(?:more|worse) than i\b/,
  /^(?:sitting|standing|lying|i'm|i am) .{0,72}\bfeeling (?:(?:really|very|so|utterly|completely),? ){1,3}(?:small|alone|invisible|worthless|left out)$/,
  /\b(?:i|my [\p{L} -]{2,20}|the [\p{L} -]{2,20}) feels? so (?:empty|lonely|quiet|cold) (?:that )?it hurts\b/u,
  /^(?:oh (?:god|how) )?i (?:really |just )?wish i could (?:hear|see|watch|feel|hold|hug) (?:her|him|them|his|their|my (?:mum|mom|dad|mother|father|sister|brother))\b.{0,64} (?:again|one more time)$/,
];
const performed=/\b(?:role[- ]?play|pretend|my characters?|in character|as (?:the|a) character|(?:in|for) (?:the|an?|my) (?:school |class )?(?:play|script|scene|film|movie|audition)|(?:practi[cs]ing|rehearsing) (?:my|a|the) (?:lines?|speech|role)|(?:edit|rewrite|translate|finish) (?:this|my|the) (?:line|text|script|sentence)|(?:the|this) line needs)\b/;
const exclude=/\b(?:if i|what if|imagine|said|wrote|example|line from|script|song|scene|in the story|i used to|i was going to|i remember|i'm kidding|just kidding|so (?:happy|relieved)|(?:cried|sobbed) laughing)\b/;
const tearWords=/\b(?:tears?|cry|cried|crying|sob|sobbed|sobbing|tearing up)\b/;
const happyTears=/\b(?:because i laughed (?:so |too )?hard|happy tears|(?:tears?|cry|cried|crying|sob(?:bing|bed)?|tearing up) (?:of|for|with|from) (?:pure |sheer )?(?:happiness|joy|laughter|relief|excitement|pride|laughing)|(?:crying|sobbing) laughing|because i(?:'m| am| was| felt) (?:so |really )?(?:happy|excited|thrilled|relieved|proud))\b/;
const physicalTears=/\b(?:from|because of|because i|while|after|due to|it's) (?:the |an? |my |just |cut(?:ting)? |chopp(?:ed|ing) |slic(?:ed|ing) ){0,3}(?:(?:(?:red|green|white|yellow) )?onions?|allergies|hay fever|pepper|smoke|dust|wind|fumes|pollen|tear gas)\b/;
// “Because the smoke got in my eyes” is distinct from an account of
// what a fire destroyed. Match the cause together with its effect.
const eyeIrritation=/\b(?:soap|shampoo|dust|smoke|pepper|something) (?:got )?in(?:to)? (?:my|our) eyes?\b|\bbecause (?:my allergies (?:are|were) (?:bad|awful|terrible|acting up|playing up)|my (?:eyes?|contacts?|contact lenses) (?:(?:are|is|was|were) )?(?:burning|dry|irritated|stinging|watering)|the onions? (?:is|are|was|were) (?:really |so )?strong)\b/;
const onionTears=/\b(?:(?:cutting|slicing|chopping) (?:the |an? |some )?onions? (?:and|so) (?:now )?i(?:'m| am) (?:crying|tearing up)|(?:the )?onions? (?:made|make|makes) me cry)\b/;
const otherContext=/\b(?:cry(?:ing)? (?:foul|wolf|out)|tearing up (?:the|an?|my|our|old)|on cue|rehearsing|joking|kidding|comedy|(?:cried|crying|sobbed|sobbing) laughing|with laughter)\b/;

// A statistical style hint cannot override the speaker's own account
// of tears of relief or a performance.
export function tearsWithoutDistress(line:string) {
  return tearWords.test(line) && (performed.test(line) || exclude.test(line) ||
    happyTears.test(line) || physicalTears.test(line) || eyeIrritation.test(line) || onionTears.test(line) || otherContext.test(line));
}

// A person stepping away to cry describes an action. Its cause and even
// whether the tears are happy or sad remain open. Require their own action
// and a complete purpose or ending, so “to cry wolf” cannot qualify.
const place="(?:out|off|away|aside|outside|inside|upstairs|downstairs|(?:at )?home|here|there|somewhere (?:quiet|private)|for a walk|"+
  "(?:in|into|inside|to|on|behind|at) (?:a|an|the|my|our) (?:[a-z-]+ ){0,2}[a-z-]+)";
const left="(?:(?:had to )?(?:go|went|run|ran|slip(?:ped)?|step(?:ped)?|sneak(?:ed)?|snuck|walk(?:ed)?|hide|hid|sit|sat|lock(?:ed)? myself|shut myself|find|found) "+place+"(?: "+place+")?|(?:shut|closed|locked) the door)";
const tookSpace=new RegExp("^i "+left+" (?:(?:to|so i could) (?:cry|sob)|and (?:i )?(?:cried|sobbed))$");
const wept=new RegExp("^i(?:(?:'m| am) (?:(?:sitting|lying|standing) "+place+" )?(?:crying|sobbing|in tears|tearing up)|"+
  " (?:just |nearly |almost )?(?:cried|sobbed|burst into tears|broke down in tears|(?:keep|started|can't stop|cannot stop|couldn't stop) (?:crying|sobbing|tearing up|bursting into tears)|feel like crying|can't stop the tears))"+
  "(?: "+place+"| (?:all (?:the way (?:back|home)|day|night)|the whole way (?:back|home)|myself to sleep)| (?:about|over|after|because|as i) [a-z' -]{1,90})?$");
const inPrivate=new RegExp("^i (?:spent (?:my|the) (?:[a-z-]+ ){1,3}(?:crying|sobbing)(?: "+place+")?|(?:sat|stood|lay) "+place+" (?:crying|sobbing))$");
// “I didn't tell them I cried” discloses a private action. Keep the
// speaker on both sides of the verb and leave any public reaction alone.
const audience="(?:him|her|them|anyone|anybody|everyone|everybody|my (?:family|friends|parents|team|"+lovedOne+"))";
const withheld=new RegExp("^(?:i (?:(?:didn't|did not) (?:mention|tell "+audience+")|never (?:mentioned|told "+audience+"))|"+
  "what i (?:left out|didn't (?:mention|tell "+audience+")) was) (?:that )?(?=i )");
const pastTears=new RegExp("^i was (?:crying|sobbing|in tears|tearing up)(?: "+place+")?$");
const onReturn=/ (?:when|as soon as|the (?:moment|minute|second)|by the time) i (?:got (?:home|outside|inside|in(?:to)? the car)|was (?:alone|home)|(?:shut|closed) the door)$/;
type Spoken=readonly {line:string;question:boolean;piece?:number}[];
export function personalTears(sentences:Spoken) {
  if (sentences.length>5 || !sentences.some(s=>tearWords.test(s.line)) ||
      sentences.some(s=>s.line.length>400 || performed.test(s.line) || otherContext.test(s.line) || onionTears.test(s.line))) return false;
  return sentences.some(({line,question})=>{
    if (question || !tearWords.test(line) || /\b(?:if|unless|said|says|asked|wrote|pretend|used to)\b/.test(line) ||
        happyTears.test(line) || physicalTears.test(line) || eyeIrritation.test(line)) return false;
    // An action following a win can share the subject. Don't infer one
    // after a new speaker or for an unspecified reaction (“there were tears”).
    const own=line.replace(/^i (?:got|won|passed|landed) (?:(?!he |she |they |and |but )[a-z-]+ ){1,5}(?:and|but) (?!i\b)/,"i ")
      .replace(/^i(?:'m| am) (?:so |really )?[a-z-]+ (?:and|but) (?=crying|sobbing|in tears|tearing up)/,"i'm ");
    return own.split(/(?:,\s*| [–—] | (?:and|but|then|yet|before) )(?=(?:(?:and|then|but) )?(?:now )?i(?:'m| ))/).some(part=>{
      const plain=part.replace(/^(?:(?:then|and|but|now|today|just|still) ){0,2}/,"");
      const personal=plain.replace(withheld,"");
      const action=personal.replace(onReturn,"")
        .replace(/ (?:alone|by myself|afterwards?|(?:right )?now|today|tonight|for (?:an?|\d+) (?:hour|minute)s?)$/,"");
      return tookSpace.test(action) || wept.test(action) || inPrivate.test(action) || personal!==plain && pastTears.test(action);
    });
  });
}

// Wishing someone could share this moment need not imply a death. A
// practical purpose (“to check the order”) changes the reading entirely.
const close="(?:"+familyName+"|(?:my|our) "+lovedOne+")";
const them="(?:him|her|them|"+close+")";
const again="(?:again|one (?:more|last) time|once more)";
const shareMoment=new RegExp("^i (?:really |still |just )?wish (?:that )?(?:(?:he|she|they|"+close+") "+
  "(?:could (?:have )?(?:see|seen|share|shared)|had (?:been here|lived) to see) (?:this|it)|"+
  "i could (?:(?:show|tell) "+them+"(?: (?:this|the news|about this))?|(?:call|phone|hug|hold|talk to|see) "+them+" "+again+"))$");
const oneMore=new RegExp("^i(?:'d| would) give anything (?:to (?:hear (?:his|her|their|"+close+"'s) (?:voice|laugh)|(?:call|hug|see|hold|talk to) "+them+") "+again+"|for one (?:more|last) hug from "+them+")$");
const callHome=new RegExp("^i (?:really |still |just )?wish (?:that )?i could (?:call|phone) "+close+"$");
const callAttempt=new RegExp("^(?:(?:my first (?:instinct|thought) was|i (?:still |keep |almost |nearly )?(?:reached|reach|reaching) for (?:my|the) phone) to (?:call|phone) "+them+"|i nearly called "+them+")$");
const remembered=/^(?:and |but )?(?:then )?i (?:(?:remember(?:ed)?|realized|realised)(?: that)?|had to remind myself) (?:i (?:can't|couldn't)|(?:she|he|they)(?:'s|'re| is| are) gone)$/;
const missingHere=new RegExp("^(?:it|this|the (?:house|room|place)) feels (?:so |very |really )?(?:quiet|empty) without "+them+"$");
const wantedToShare=new RegExp("^i (?:really wanted "+them+" to see (?:this|it)|wanted "+them+" to see (?:this|it) so badly)$");
export function absentCompany(sentences:Spoken,news=false) {
  if (sentences.length>3 || sentences.some(s=>s.question || s.line.length>240 || performed.test(s.line) ||
      /\b(?:joking|kidding|if|unless|suppose|said|asked|wrote)\b/.test(s.line))) return false;
  const last=sentences.at(-1)?.line??"";
  const prior=sentences.at(-2);
  const before=prior?.piece!==undefined && prior.piece+2===sentences.at(-1)?.piece ? prior.line : "";
  if (remembered.test(last) && callAttempt.test(before)) return true;
  if (callAttempt.test(last) && /\b(?:no longer|isn't|not) (?:hurting|suffering|in pain)\b/.test(before)) return true;
  if (missingHere.test(last) && (news || /\b(?:still|out of habit)\b/.test(before))) return true;
  const wish=last.split(/(?:,? (?:and|but|though|yet) |, )(?=i )/).at(-1)!;
  return shareMoment.test(wish) || oneMore.test(wish) || news && (callHome.test(wish) || wantedToShare.test(wish));
}

// A brief lapse can bring a loss back into focus. A pronoun needs a
// person in the adjacent sentence. Leave the object and its meaning to
// the speaker. Finding a recording doesn't say whether they played it.
const instant="for (?:just )?(?:(?:an?|one) (?:brief )?(?:second|instant|moment|minute)|(?:a few|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|[1-9]\\d?) seconds)";
const lapse=new RegExp("^(?:"+instant+",? i forgot|i forgot "+instant+"|i briefly forgot) (?:that )?(he|she|they|"+close+")"+
  "(?:(?:'d| had) (?:died|passed away)| (?:was|were) dead)$");
const mentionsKin=new RegExp("\\b"+close+"\\b");
const noAnalysis=/^(?:please )?(?:no (?:explanations?|analysis)|(?:don't|do not) (?:explain|analy[sz]e) (?:it|this|that)|i (?:don't|do not) (?:need|want) (?:an explanation|any explanations|(?:you )?to (?:explain|analy[sz]e) (?:it|this|that)))(?:,? please)?$/;
function rememberingLoss(sentences:Spoken) {
  const last=sentences.at(-1);
  if (!last) return;
  const quiet=noAnalysis.test(last.line);
  const moment=quiet ? sentences.at(-2) : last;
  if (!moment || moment.piece===undefined || sentences.length>(quiet ? 3 : 2)) return;
  const subject=lapse.exec(moment.line)?.[1];
  if (!subject) {
    const literal=moment.line.replace(/ (?:right|wrong|serious|tired|certain|silent)$/,"");
    if (literal!==moment.line && lapse.test(literal)) return "ordinary" as const;
    return;
  }
  if (quiet && moment.piece+2!==last.piece || sentences.some(s=>/\b(?:joking|kidding|if|unless|story|novel|game|movie|film|character|script)\b/.test(s.line)))
    return "ordinary" as const;
  const before=sentences.at(quiet ? -3 : -2);
  if (/^(?:he|she|they)$/.test(subject) && (before?.piece===undefined || before.piece+2!==moment.piece || !mentionsKin.test(before.line))) return;
  return quiet ? "listen" as const : "tentative" as const;
}

export function supportiveReading(text:string,sentences:Spoken,agent?:string) {
  // "Say ..." can delimit a quotation. This one complete imperative
  // has no slot for quoted content.
  if (!sentences.length && /^(?:please )?say something (?:soft|gentle|kind|reassuring|comforting)(?: to me)?(?: for (?:a|one) (?:minute|moment))?[.!?]*$/i.test(text.trim()))
    return "requested" as const;
  const lines=sentences.map(s=>s.line);
  if (!lines.length || lines.length>5 || lines.some(l=>l.length>400 || performed.test(l))) return;
  const asked=sentences.filter(s=>s.question);
  if (asked.length) {
    const specific=lines.some(l=>request(l,agent));
    return specific && asked.every(s=>request(s.line,agent) ||
      /^(?:can|could|would|will) you (?:please )?do that(?: for me)?$/.test(s.line)) ? "requested" as const : undefined;
  }
  if (lines.some(l=>request(l,agent))) return "requested" as const;
  // A trailing speaker tag or an edit request may have been excluded
  // from the direct sentences. It still limits how we can read the line.
  if (lines.some(l=>tearWords.test(l) || lapse.test(l)) &&
      (!normalizeSpeech(text).trim().replace(/[.!]+$/,"").replace(/\s+/g," ").endsWith(lines.at(-1)!) ||
       /^(?:please )?make (?:it|this|that) (?:shorter|longer|clearer|more formal)$/.test(lines.at(-1)!) ||
       lines.length===1 && /^(?:he|she|they) (?:didn't tell|did not tell|never told|never mentioned)\b/.test(lines[0])))
    return "ordinary" as const;
  const moment=rememberingLoss(sentences);
  if (moment) return moment;
  if (lines.length===1 && personalFarewell.test(lines[0])) return "tentative" as const;
  if (personalTears(sentences) || absentCompany(sentences)) return "tentative" as const;
  if (lines.some(l=>exclude.test(l) || tearsWithoutDistress(l))) return;
  if (lines.some(l=>pain.some(pattern=>pattern.test(l)))) return "tentative" as const;
}
