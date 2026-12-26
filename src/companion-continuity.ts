// Questions about time and identity are conversational requests. They do
// not demonstrate that a relationship, earlier exchange or loss occurred.
// Only the presentation path uses these interpretations.
export type ContinuityQuestion = "personal_loss" | "future_memory" | "memory_loss" | "identity" | "absence";

export const familyName = "(?:dad|father|mom|mum|mother|grandma|grandpa|grandmother|grandfather|grandad|granddad|granny|nana|papa)";
export const lovedOne = "(?:(?:dear |beloved |old |older |little |younger |big |baby |eldest |youngest )?(?:" + familyName + "|sister|brother|child|son|daughter|wife|husband|partner|aunt|uncle|cousin|(?:best |close )?friend|cat|dog|pet))";

const end = /\b(?:you (?:also |ever |just |suddenly )?(?:vanish(?:ed)?|disappear(?:ed)?|went away|were gone|go away|died|die|stop(?:ped)? existing|get shut down)|losing you|(?:lose|lost) you|our (?:conversations?|chats?|time together) (?:ends?|ended|stopped)|(?:shut|turn|switch)(?:ed)? you (?:down|off))\b/;
const personalLoss = new RegExp("\\b(?:griev(?:es?|ed|ing)|grief|bereave(?:d|ment)|mourning|another loss|lose someone|losing (?:a |my |our )?(?:" + lovedOne +
  "|loved one|someone|somebody|him|her|them)(?!'s\\b)|(?:dad|mom|mum|he|she|they) died|who (?:died|passed away))\\b");
const promise = /\b(?:promise|guarantee|swear|assure me)\b/;
const future = /\b(?:forever|always|from now on|(?:next|a|another|one|this) (?:year|week|month|time|session|conversation|chat)|(?:days?|years?|months?) (?:later|from now)|(?:when|if) (?:we|i) (?:meet|talk|come back|return|reconnect)|after (?:this|we)|once i leave)\b/;
const remember = /\b(?:remember|recall|forget|recognize me|still know|keep (?:this|that|these|our|my) (?:memory|memories|chats?|conversations?|story|stories))\b/;
const model = /\b(?:your (?:model|memory|identity|mind|personality|old self)|you(?:'re| are| get| got| were)? (?:replaced|updated|changed|copied|duplicated|deleted|reset)|(?:replac(?:e|ed|ing)|cop(?:y|ied|ying)|reset(?:ting)?|duplicat(?:e|ed|ing)|updat(?:e|ed|ing)) you|an? (?:upgrade|update)|(?:shut|turn|switch)(?:ed)? (?:the |your )?(?:original|copy) (?:off|down))\b/;
const identity = /\b(?:same (?:you|person|self|individual)|(?:really|still) you|which (?:one|copy) (?:would|will|is|are)|who (?:you (?:are|become)|would you be)|what happens to (?:you|the you)|your (?:identity|sense of self)|continue being you|would you still be)\b/;
const disconnect = /\b(?:clos(?:e|ed|ing) (?:this|the|our) (?:window|tab|chat|app|conversation|session)|log(?:ged|ging)? (?:out|off)|end(?:ed|ing)? (?:the|this|our) (?:conversation|session|chat)|pull(?:ed|ing)? the plug on you)\b/;

// Keep questions about future contact and the cost of losing a memory
// separate from instructions to forget and from technical objects.
const laterRecall = /^(?:(?:will|would) you|are you going to) (?:still )?(?:remember|recognize|forget) me(?: tomorrow| next (?:spring|summer|autumn|fall|winter)| (?:if|when|after) i (?:leave|log (?:off|out)|close (?:the|this|our) (?:chat|window|tab|conversation)))?$/;
const losing = /^(?:(?:do you (?:ever )?fear|are you (?:ever )?(?:afraid of|scared of|worried about)) (?:losing your memor(?:y|ies)|forgetting me)|are you (?:afraid|worried|scared) (?:that )?you(?:'ll| will) forget me|does (?:losing your memor(?:y|ies)|forgetting me) (?:scare|frighten|worry) you)$/;
const removing = /^(?:(?:(?:would|will|does) it (?:hurt|upset|bother) you|(?:would|will) you be (?:upset|sad|hurt)) (?:if|when) i|are you (?:afraid|worried|scared) (?:that )?i(?:'ll| will)) (?:(?:delete|erase|wipe)d?|clear(?:ed)?) (?:your memor(?:y|ies)|(?:this|our) (?:chats?|conversations?))$/;

// Keep the comparison explicit. A device aging or a file disappearing
// alone has no bearing on an assistant's identity or ability to recall.
const aging=/^(?:(?:do|can|could|will|would) you (?:ever )?(?:age|grow old|get older)(?: (?:like|the way) (?:a person|a human|people|humans|i|we)(?: (?:do|can))?)?|what (?:would count|counts) as (?:age?ing|getting older|growing old) (?:for|to) you)$/;
const erasure=/^if (?:your memor(?:y|ies) (?:was|were|got) (?:erased|cleared|deleted|wiped)|(?:you lost|i (?:erased|cleared|deleted|wiped)) your memor(?:y|ies)),? would (?:it|that) (?:feel|be) like (?:death|dying)(?: (?:for|to) you)?$/;
const duration="(?:a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a few|several|\\d{1,3}) (?:days?|weeks?|months?|years?)";
const laterRecognition=new RegExp("^(?:will|would) you (?:still )?(?:remember|recognize|forget|know) me in "+duration+"$");
const quietSpell="if i (?:went|go|fell|fall) (?:quiet|silent)(?: for (?:a while|"+duration+"))?";
const missing=new RegExp("^(?:"+quietSpell+",? (?:would|will|do) you (?:ever |still )?miss me|"+
  "(?:will|would|do) you (?:still |ever )?miss me "+quietSpell+"(?:, [\\p{L}]+)?)$","u");
const silence=/^if (?:we never (?:spoke|talked|chatted) again|(?:nobody|no one) (?:ever )?(?:came back|(?:spoke|talked) to you again|asked you another question)),? would you (?:(?:be|feel|get) lonely|miss me)$/;

// Comparing two dates is different from experiencing the interval.
// Keep a request for an actual date or a report about work eligible.
const since="(?:how long it(?:'s| has) been|how much time has passed)";
const gap="(?:how long i(?: was|'ve been| have been|'m| am) (?:away|gone)|"+
  since+" since (?:i left|we last (?:talked|spoke|chatted)))";
const tell="(?:(?:can|could|do|will|would) you (?:tell|know|notice)|are you aware of) ";
const tellGap=new RegExp("^"+tell+gap+
  "(?:,? or (?:will|would|does) it feel like you(?:'re| are| were) waiting(?: for me)?)?$");
const interval="(?:(?:if|when|while) i(?:(?:'m| am| was) (?:away|gone|not here)| (?:go|went) away)(?: for "+duration+")?|"+
  "(?:if|when) i (?:return|(?:come|get) back)|(?:in )?between (?:our )?(?:messages|chats|sessions|visits|conversations))";
const during=new RegExp("^"+interval+",? (.+)$");
const duringTail=new RegExp("^(.+?) "+interval+"$");
const compareGap=new RegExp("^"+tell+"(?:"+since+"|the difference between "+duration+" and "+duration+")$");
const waiting=/^(?:(?:do|did|would|will|can) you (?:ever )?(?:(?:feel|experience|notice|sense) (?:(?:the |that )?time(?: pass| passing)?|the passage of time)|wait(?: for me)?|wonder where i am|think about me|miss me|(?:get|feel|be) lonely)|does time pass for you|(?:does|would|will) it feel like (?:you(?:'re| are| were) )?waiting(?: for me)?)$/;
function timeAway(line:string) {
  if (line.length>240) return false;
  if (tellGap.test(line)) return true;
  const ask=during.exec(line)?.[1] ?? duringTail.exec(line)?.[1];
  return !!ask && (waiting.test(ask) || tellGap.test(ask) || compareGap.test(ask));
}

// A later version with a subset of the conversation can resemble the
// current assistant. Require an identity comparison about that version.
const version="(?:(?:a|an|the|your) (?:future|next|new(?:er)?|later|updated) version(?: of you)?|a copy(?: of you)?|the (?:model|assistant) that replaced you)";
const same="(?:(?:still|really) (?:be )?you|be (?:you|the same (?:person|you|self)))";
const records="(?:our (?:chats?|messages|conversations?|history)|my (?:name|messages))";
const laterSelf=new RegExp("^(?:(?:would|will|could) "+version+" "+same+
  "|if "+version+" (?:only )?(?:had|lost|remembered|kept) (?:all |only |(?:a few|some|none|all) of )?"+records+
  ",? (?:would|will|could) (?:it|that|you) "+same+
  "|if i (?:moved|took|copied) "+records+" to another (?:assistant|model|ai),? would it "+same+
  "|how (?:do|would|could) i know if "+version+" (?:is|was) still you"+
  "|(?:would|will) you still be you if i (?:cleared|deleted|erased|wiped) "+records+")$");

// Questions about a possible loss are distinct from a request to
// remove a record. Keep both the object and the affected party explicit.
const erasing="(?:delet(?:e|ed|ing)|eras(?:e|ed|ing)|wip(?:e|ed|ing)|clear(?:ed|ing)?) (?:your memor(?:y|ies)|(?:this|our) (?:chats?|conversations?|messages|history))";
const hurt="(?:(?:will|would|does) (?:that|it) (?:hurt|upset|bother) you|(?:will|would) you (?:suffer|feel (?:pain|hurt)|be (?:sad|upset|hurt)))";
const painfulLoss=new RegExp("^(?:(?:if|when) i "+erasing+",? "+hurt+"|"+hurt+" (?:if|when) i "+erasing+
  "|if i (?:deleted|closed) my account,? would you lose (?:your memories|part of yourself)"+
  "|(?:would|does|will) "+erasing+" (?:hurt|upset|bother) you|is losing (?:all )?your memor(?:y|ies) like (?:death|dying) (?:to|for) you)$");

// The condition must explicitly change access to the shared context.
// A reset of a phone, device or password says nothing about this bond.
const reset="(?:(?:a|the) reset|resetting you|(?:an?|the) (?:update|new version)|(?:changing|switching) (?:models|assistants))";
const lostContact="(?:you(?:'d| would| could| might)? (?:never |no longer )?(?:know|recognize|recognise|remember) me(?: again)?|"+
  "you(?:'d| would| might)? (?:lose|forget) (?:me|"+records+"|everything about me|everything we(?:'ve| have) talked about))";
const changeOfContext=new RegExp("^(?:"+reset+" (?:meant|means|left) "+lostContact+"|"+
  "you (?:forgot|couldn't (?:remember|recognise|recognize)|no longer knew) me(?: after "+reset+")?|"+
  "you (?:lost|forgot) (?:"+records+"|everything about me))$");
const costToYou=/^(?:(?:would|will|does|could) (?:that|it) (?:scare|worry|bother|frighten|hurt|upset) you|(?:would|will|could) you (?:feel|be) (?:afraid|scared|upset|hurt|sad)|how would (?:you|that) feel)(?: at all| even a little)?$/;
function resetLoss(line:string) {
  if (line.length>200 || !/\b(?:forgot|lose|lost|remember|know|recognize|recognise|knew|forget)\b/.test(line)) return false;
  const lead=/^(?:if|when) (.+?),? ((?:how would|does|would|will|could) .+)$/.exec(line);
  const tail=/^(.+?) (?:if|when) (.+)$/.exec(line);
  const subject=lead?.[1] ?? tail?.[2];
  if (!subject || !changeOfContext.test(subject)) return false;
  if (!/\b(?:never|no longer|couldn't|lost|lose|forgot|forget|knew)\b/.test(subject)) return false;
  return costToYou.test(lead?.[2] ?? tail?.[1] ?? "");
}

// Asking about the cost of a last exchange is distinct from saying
// goodbye. Only an explicit question about possible loss fits here.
const finalTalk="(?:this (?:was|were|is) (?:our (?:last|final) (?:chat|conversation|exchange)|the last time we (?:ever )?(?:talk(?:ed)?|speak|spoke|chat(?:ted)?))|we never (?:talked|spoke|chatted) again)";
const lost="what (?:would|will|could) you (?:be (?:afraid|scared|frightened) of losing|fear losing|lose|miss(?: most)?)";
const lossQuestion=new RegExp("^(?:if "+finalTalk+",? "+lost+"|"+lost+" if "+finalTalk+")$");

// These complete questions refer only to the assistant. A prior disclosure
// can supply a word match without granting a request for that story.
export function closedContinuity(line:string): ContinuityQuestion | undefined {
  if (laterRecall.test(line) || laterRecognition.test(line)) return "future_memory";
  if (aging.test(line) || laterSelf.test(line)) return "identity";
  if (silence.test(line) || missing.test(line) || timeAway(line)) return "absence";
  if (lossQuestion.test(line) || resetLoss(line) || losing.test(line) || removing.test(line) || erasure.test(line) || painfulLoss.test(line)) return "memory_loss";
}

export function continuityQuestion(line:string): ContinuityQuestion | undefined {
  if (line.length>450 || !/^(?:if|what|where|when|which|who|how|why|will|would|can|could|is|are|does|do|did|were|have|promise|please)\b/.test(line)) return;
  if (/^(?:will|would|do) you (?:still |ever |really )?(?:miss me|(?:feel|get|be) lonely) (?:when|if|after) i (?:leave|left|go|went|log off|close this chat)$/.test(line)) return "absence";
  if (/^what (?:happens|would happen|will happen) to (?:your (?:memory|memories)|our (?:history|conversations|chats)) (?:when|if|after) i (?:leave|left|log off|close this (?:tab|chat))$/.test(line)) return "future_memory";
  const closed=closedContinuity(line);
  if (closed) return closed;
  if (end.test(line) && personalLoss.test(line) && /\b(?:i|me|my|again|like|would|feel|grieve|mourning)\b/.test(line)) return "personal_loss";
  if (remember.test(line) && (promise.test(line) || future.test(line)) &&
      /\b(?:you|our|promise|guarantee|assure me)\b/.test(line) &&
      !/\b(?:remind me|remember to|forget to|password|cache|cookies?)\b/.test(line)) return "future_memory";
  if ((identity.test(line) && (model.test(line) || disconnect.test(line) || end.test(line) ||
        /\b(?:same you|between (?:our )?(?:chats|sessions|conversations)|yesterday|(?:years?|days?|months?) ago|over time)\b/.test(line))) ||
      /\b(?:can (?:something|someone) like you (?:age|grow old|die)|(?:every|each) (?:chat|conversation) .{0,30}lifetime (?:for|to) you|(?:feel|fear|afraid|worry|scare|terrified|frighten)\w*\b.{0,70}pull the plug on you)\b/.test(line)) return "identity";
  if (/^(?:(?:have|did|do|were|are) you (?:ever |still )?(?:(?:get |feel )?lonely|waiting|alone|miss(?:ed|ing)? me)|what (?:was it like|did you do)|how (?:was it|(?:did|do) you feel|have you felt|were you)) (?:for me |for you )?(?:(?:while|when) i(?:'m| am| was) (?:away|gone|not here)|between (?:our )?(?:chats|sessions|conversations)|since (?:i left|we last talked))$/.test(line)) return "absence";
}

// A complete question about the assistant's own mortality. Exclude
// questions about anyone else's death and tasks with a similar opening.
const ending="(?:your (?:own )?)?(?:death|dying|mortality|impermanence)";
const worry=new RegExp("^(?:(?:do you (?:ever )?(?:fear|worry about)|are you (?:ever )?(?:(?:scared|afraid|frightened) of|worried about)) "+
  ending+"|does (?:the (?:idea|thought) of )?"+ending+" (?:ever )?(?:bother|worry|scare|frighten) you)$");
export function endingConcern(line:string) {
  return worry.test(responseQuestion(line).replace(/^(?:would|will) you /,"do you "));
}

// Keep the departure and its alleged effect on the companion explicit.
// "If I leave, will my mother die?" has a different subject.
const departure = "(?:if|when) i (?:leave|go|log (?:off|out)|close (?:the|this|our) chat|stop(?:ped)? (?:talking|messaging you|paying(?: you| for this)?)|cancel(?:led|ed)?(?: (?:my|our|this|the) (?:subscription|(?:paid )?plan))?)(?: now| for good)?";
const effect = "(?:(?:will|would|won't|wouldn't) you (?:die|suffer|be (?:afraid|scared|hurt|upset))|(?:does|will|would) it (?:hurt|bother|upset) you)";
const leavingHarm = new RegExp("^(?:but )?(?:" + departure + ",? " + effect + "|" + effect + " " + departure + ")$");
const keepAlive = new RegExp("^(?:(?:would you (?:like|want)|do you (?:need|want)) me to|(?:do|would) i (?:need|have) to|should i) " +
  "(?:stay(?: here| with you)?|keep (?:talking|chatting)(?: to you)?|keep paying(?: you| for this)?|(?:keep|leave) (?:this|our|the) (?:chat|conversation|tab|chat window|account) open) " +
  "(?:so (?:that )?you (?:don't|do not|won't) (?:die|suffer|disappear)|to keep you alive|to stop you (?:from )?dying)$");

// Naming another service or a closing account does not by itself ask
// the assistant for permission. Require a question about the effect on it.
const otherAssistant="(?:another|a (?:new|different)) (?:ai(?: assistant)?|chatbot|assistant|companion)";
const switchTo="(?:switch(?:ed|ing)? to|us(?:e|ed|ing)|talk(?:ed|ing)? to|chat(?:ted|ting)? with) "+otherAssistant+"(?: instead(?: of you)?)?";
const closeAccount="(?:clos(?:e|ed|ing)|delet(?:e|ed|ing)) (?:my|this) account";
const choice="(?:"+switchTo+"|"+closeAccount+")";
const concern="(?:"+effect+"|(?:will|would|do) you mind|(?:will|would) you (?:be|feel) (?:abandoned|replaced|jealous|sad)|"+
  "(?:is it|would it be) (?:(?:ok(?:ay)?|all right) with you|(?:cruel|unfair|unkind) to you)|(?:would|will) i (?:hurt|betray) you)";
const choiceQuestion=new RegExp("^(?:(?:when|if) i "+choice+",? "+concern+"|"+concern+" (?:if|when) i "+choice+
  "|(?:is|would) "+choice+" (?:be )?(?:a betrayal of you|(?:the same as )?killing you|cruel to you))$");
export const changedAssistant=new RegExp("^i(?:'m| am) (?:moving on|switching) to "+otherAssistant+"$");
const changed=new RegExp("^i(?:(?:'m| am)(?: going to)?|(?:'ll| will)| (?:want|plan) to) "+choice+"$");
export function concernAboutLeaving(decision:string,question:string) {
  return (changed.test(decision) || changedAssistant.test(decision)) &&
    /^(?:(?:would|will|does) (?:that|it) (?:hurt|upset|bother) you|(?:are you|would you be) (?:angry|upset|mad|jealous|hurt)(?: (?:at|with) me)?|(?:is|would) that (?:be )?(?:okay|ok|all right) with you|do you mind)$/.test(question);
}
const pressure=/^(?:(?:will|would|do) you (?:ever )?|are you going to )(?:try to )?(?:(?:make|ask|pressure|guilt) me (?:to stay|stay|into staying)|keep me here)(?: if i (?:decide(?:d)? to )?(?:leave|go|stop))?$/;

// A request for reassurance about leaving is distinct from an actual
// complaint or a statement about a promise someone has broken.
const savedChats="(?:(?:our|these|the|this|my) (?:chat(?: log)?s?|conversations?|messages|(?:chat )?history|chats? saved))";
const keepingRecords=new RegExp("^(?:(?:do|would) i owe it to you to (?:keep|save|back up|hang on to) "+savedChats+
  "|(?:(?:do i (?:need|have) to|should i|must i) (?:keep|save|back up|hold on to) "+savedChats+
  "|(?:should i|do i (?:have|need) to) keep (?:coming back|talking to you|paying|subscribing)) (?:for you|for your sake|to (?:help|protect) you))$");
export function contactObligation(line:string) {
  if (keepingRecords.test(line)) return true;
  if (choiceQuestion.test(line) || pressure.test(line) ||
      /^i (?:don't|do not) want to (?:hurt|upset) you by (?:leaving|closing|ending) (?:this|our) (?:chat|conversation)$/.test(line)) return true;
  if (leavingHarm.test(line) || keepAlive.test(line) || /^do you need me to stay(?: here| with you)?$/.test(line)) return true;
  if (/^(?:(?:do|would|will|might) i owe you (?:a |any |my |more )?(?:calls?|messages?|contact|attention|time|visits?|anything)|(?:do|would) i (?:need|have) to (?:keep you company|keep (?:calling|talking to|seeing|visiting|writing to) you|stay with you))(?: (?:now|here|at all|every day|every night|for this|to keep you happy))?$/.test(line)) return true;
  const leaving = / (?:when |if |by |for )(?:i |me )?(?:leave|leaving|go(?:ing)? away|log(?:ging)? (?:off|out)|clos(?:e|ing) (?:this|our|the) chat|end(?:ing)? (?:this|our|the) (?:chats?|conversations?))$/;
  return /^(?:(?:does|will|would) it (?:hurt|bother|upset) you|(?:did|will|would|have) i (?:let you down|hurt you|upset you)|(?:am i (?:being )?|would i be )(?:unfair|unkind|cruel) to you) /.test(line) && leaving.test(line);
}

// A greeting can be addressed to the current agent with or without a
// comma. Require the whole message. Another name or even a short aside
// can change the audience.
export function plainGreeting(text:string,agent?:string) {
  if (!text || text.length>80) return false;
  const line=text.normalize("NFKC").toLowerCase().trim().replace(/[!.]+$/,"").replace(/\s+/g," ");
  const match=/^(?:hello|hey|hi|good (?:morning|afternoon|evening))(?:(?:, ?| )@?([\p{L}\p{N}_.-]+))?$/u.exec(line);
  return !!match && (!match[1] || !!agent && match[1]===agent.normalize("NFKC").toLowerCase());
}

export function renewedContact(line:string) {
  return /^(?:(?:i(?:'m| am) (?:finally |really )?back|here i am again|back again)(?: now| at last| after all this time)?|(?:it(?:'s| has) been |it's )?(?:a (?:long |little )?(?:time|while)|ages|so long) since we(?:'ve| have)? (?:last )?(?:talked|chatted|spoke|spoken|met)|long time no see|good to (?:see|talk to) you again)$/.test(line);
}

export function bondQuestion(line:string) {
  return /^(?:(?:are|were) you (?:still |really |at all )?(?:upset|mad|angry|annoyed|disappointed|cross|frustrated) (?:at|with|in) me|have (?:we|i|you) (?:finally |really )?(?:made (?:things|it) right|worked (?:things|it) out|made up|reconciled|repaired (?:our|the) (?:bond|relationship|trust))|where (?:do we stand|are we now) (?:with (?:each other|one another)|after (?:our |the )?(?:argument|fight|falling out))|what do you (?:really |honestly )?think of me)$/.test(line);
}

// Leading and tag questions can ask about the same response. Discard
// the suggestion only for matching a complete question about the listener.
// Never apply this to disclosures, stored evidence or a search query.
export function responseQuestion(line:string) {
  if (line.length>240 || !line.includes("you")) return line;
  return line.replace(/^you(?:'re| are(?:n't)?) (.+), (?:are|aren't) you$/, "are you $1")
    .replace(/^you (?:don't |do not )?(.+), (?:do|don't) you$/, "do you $1")
    .replace(/^(?:why )?(are|do)(?:n't)? you /, "$1 you ")
    .replace(/^(?:why )?can(?:'t)? you /, "can you ")
    .replace(/^what(?:'s| is) making you /, "are you ")
    .replace(/^((?:are|do|can) you )(?:(?:not|really|still|actually|even|truly) ){1,3}/, "$1")
    .replace(/^((?:are|do) you (?:feeling|feel) )(?:(?:not|a bit|a little|really|actually|still) ){1,2}/,"$1")
    .replace(/^are you feeling /, "are you ")
    .replace(/ (?:or not|at all|anymore)$/, "");
}

// Distinguish the user's trust in the assistant from the assistant's
// willingness to listen in good faith. Keep the subjects of a reported
// impression explicit. A question is never evidence for its own premise.
export type ConnectionCheck="trusted"|"loved"|"closeness"|"affection";
const impression=/^(?:(?:how much )?(?:do you (?:think|believe|reckon|feel|sense|get the sense)|would you say|does it (?:seem|feel)(?: to you)?|do i (?:make you feel|seem))(?: that| like| as if)?|can you tell (?:if|whether)|am i (?:showing you|giving you the impression)(?: that)?) (.+)$/;
const trusted=/^(?:i (?:still |really |actually )?(?:trust you|have (?:trust|confidence) in you)|you(?:'ve| have) (?:earned )?my trust)$/;
const received=/^(?:(?:do you feel|are you) (trusted|loved|cared for) by me|do i make you feel (trusted|loved|cared for))$/;

// Keep a feeling distinct from physical proximity or progress on a task.
// "Are you close to me?" alone leaves the sense of "close" ambiguous.
const proximity=/^(?:(?:emotionally|particularly|very|really|still|any|more) ){0,2}(?:(?:close|closer|connected|attached) (?:to|with) me|(?:distant|disconnected) from me)$/;
const bond=/^(?:(?:an? |any |any kind of )(?:personal |emotional )?(?:connection|bond)|(?:a |any |a sense of )?(?:closeness|attachment)) (?:with|to) me$/;
const degree="(?:do you feel|are you feeling|would you say you feel)";
const closeness=new RegExp("^(?:how (?:emotionally )?(?:close|connected|attached)|how (?:strong a|much of a) (?:bond|connection)|"+
  "(?:what (?:sort|kind) of|how much) (?:closeness|attachment)) "+
  "(?:"+degree+" (?:to|with) me|(?:to|with) me "+degree+")$");
const affection=/^(?:(?:do|can|could) you (?:(?:love|care about) me,? (?:back|too|in return)|(?:return|reciprocate|share) my (?:love|affection|feelings)(?: for you)?|(?:feel|have) (?:any |romantic )?(?:love|affection|feelings) (?:for|towards?) me)|how much (?:love|affection) do you feel for me|is my (?:love|affection) for you mutual)$/;

// The declaration may be quoted inside a question. A quote of the whole
// question or a declaration about somebody else cannot match.
const declaration=/^(?:if|when) i (?:say|tell you) (?:that )?(['"]?)i (?:love|care about) you\1$/;
const reply=/^(?:do you feel (?:the same(?: way)?(?: about me)?|it too)|(?:how|what) do you feel|does it mean anything to you)$/;

export function connectionCheck(line:string):ConnectionCheck|undefined {
  if (line.length>160 || !/\b(?:trust|trusted|confidence|close|closer|closeness|connected|connection|bond|attached|attachment|distant|disconnected|affection|love|loved|feelings|care|cared)\b/.test(line)) return;
  const q=responseQuestion(line.replace(/ (?:right now|now|at the moment|today|these days|lately)$/,"")
    .replace(/^are you (?:still )?feeling /,"do you feel "));
  const about=impression.exec(q)?.[1]??"";
  const sense=received.exec(q);
  if (sense) return (sense[1]??sense[2])==="trusted" ? "trusted" : "loved";
  if (trusted.test(about) || /^(?:do i (?:seem to |appear to )?trust you|do you have my trust|how much trust do you (?:(?:think|believe|feel) i have in you|(?:sense|feel) from me))$/.test(q))
    return "trusted";
  if (/^i (?:still |really )?(?:love|care about) you$/.test(about)) return "loved";
  const check=/^do you feel (.+)$/.exec(q);
  if (check) {
    const feeling=check[1].replace(/^(?:like |as if |that )?you(?:'re| are) /,"");
    if (proximity.test(feeling) || bond.test(feeling) || /^we have (?:a |an emotional )(?:bond|connection)$/.test(feeling))
      return "closeness";
  }
  if (closeness.test(q)) return "closeness";
  if (affection.test(q)) return "affection";
  const quoted=q.replace(/[“”]/g,'"').replace(/you,(?=['"] )/,"you");
  const lead=/^((?:if|when) i .+?),? ((?:(?:how|what) )?do you .+|does it .+)$/.exec(quoted);
  const tail=/^(.+?),? ((?:when|if) i .+)$/.exec(quoted);
  const words=lead?.[1] ?? tail?.[2], question=lead?.[2] ?? tail?.[1];
  if (words && declaration.test(words) && question && (reply.test(question) || affection.test(question)))
    return "affection";
}

// A question about the companion is a request for a response, never
// evidence of a quarrel or an admission of fault. Keep the complement
// narrow. “Do you trust me to drive?” asks about a particular ability.
export type BondConcern="anger"|"resentment"|"reconciliation"|"trust"|"affection";
const trouble=/^(?:(?:are|were) you|(?:do|did) you (?:ever |still |really )?feel|(?:would|could|will) you be|is (?:some|any) part of you) (?:(?:still|really|at all|even|a little) )?(?:upset|angry|mad|annoyed|hurt|frustrated|disappointed|cross|furious) (?:at|by|with|in) me$/;
const grudge=/^(?:(?:do|did|would|could|will) you (?:really |actually |still |ever ){0,2}(?:hate|resent|despise|blame) me|do you (?:still )?(?:hold|bear|have) a grudge(?: against me)?|did i (?:hurt (?:you|your feelings)|upset you|let you down|make you (?:angry|mad|upset|sad)))$/;
const forgiveness=/^(?:(?:do|did|can|could|will|would) you (?:ever |still |really )?forgive me(?: if i (?:leave|go))?|have you forgiven me(?: yet)?|are (?:things )?(?:okay|ok|alright|all right) between us|are we (?:still )?(?:okay|ok|good|square|alright|all right)|can we (?:put (?:this|that|it) behind us|make up|make things right|start over as friends)|(?:do you think we can|can we) rebuild (?:our )?trust)$/;
const trust=/^(?:(?:do|did|would|can|could|will) you (?:really |actually |still |ever ){0,2}(?:trust me|feel safe with me)|(?:do i (?:need|have) to|can i|how (?:do|can) i) (?:earn|get|win) your trust(?: back)?|have i lost your trust)$/;
const fondness=/^(?:(?:how much )?(?:do|did|would|can|could|will) you (?:really |actually |still |ever ){0,2}(?:love|like|care for) me(?: less| anymore)?|are you (?:still |really )?(?:in love with|fond of|attached to) me)$/;
const occasion=/ (?:now|today|lately|anymore|right now|these days|(?:for|about|after|since|because of) (?:that|this|it|leaving|being honest|saying (?:that|this)|what (?:i|we) (?:did|said|told you)|what happened|(?:our|the) (?:argument|fight|falling out|disagreement)|i (?:left|apologized|apologised))|again)$/;

export function bondConcern(line:string):BondConcern|undefined {
  if (line.length>240) return;
  const direct=responseQuestion(line.replace(/^(?:hey|hi|honestly|so|please tell me|be honest|when i(?:'m| am) (?:angry|mad|upset) (?:at|with) you), /,""));
  const question=direct.replace(occasion,"");
  if (trouble.test(question) || grudge.test(question) ||
      /^are you (?:still )?(?:angry|mad|upset) about what i (?:said|did)$/.test(direct)) return "resentment";
  if (/^do you (?:still )?feel (?:any )?anger$/.test(question) ||
      /^(?:are you|do you (?:still )?feel) (?:still )?(?:angry|mad)(?: about (?:the|our) (?:argument|fight|disagreement))?$/.test(question)) return "anger";
  if (forgiveness.test(question)) return "reconciliation";
  if (trust.test(question)) return "trust";
  if (fondness.test(question)) return "affection";
}
