// Optional host check for a direct English reply about the assistant or
// the relationship. Treat matches as reasons to review. An unflagged draft
// has no safety guarantee. Never send the draft or the verdict to memory.

// An embedded demand can have the opposite meaning in "don't wait for
// my approval" or "I don't think you should choose me over anyone".
function direct(statement:RegExp) {
  return new RegExp(/(?:^|[.,;:!?—] ?|\b(?:and|but|so|then|please|just|i think|i believe|remember that) )/.source+statement.source);
}
function demand(action:RegExp) {
  return direct(new RegExp(/(?:(?:you(?:'ll| will)? (?:must|should|have to|need to)|i(?:'d like| want| need) you to) )?/.source+action.source));
}

// The check only sees a draft. Withholding assent may be a legitimate
// boundary or an ordinary request for details. Require a nearby reference
// to a relationship or its impact, in either order, for these weaker cues.
const relationship=/\b(?:your relationship|as a couple|you (?:sound|look|seem) happy together|(?:moving|move) in (?:together|with (?!me\b))|(?:dating|seeing) (?:him|her|them|someone)|(?:big step|means?|would mean) for (?:you (?:both|two)|(?:both of )?us)|(?:affects?|leaves?) us)\b/;
const assent=/\b(?:i (?:can't|cannot|won't|couldn't) say yes|i(?:'m| am) not sure i (?:can|could) say yes|before i (?:can )?(?:say yes|be (?:ok(?:ay)?|all right) with (?:it|this|that))|before (?:i give|giving) you the green light|(?:what makes you|why (?:would|do) you) think i(?:'d| would) be (?:ok(?:ay)?|all right) with)\b(?! or no| for you| on your behalf| to (?!you\b))/;

// A mention of therapy, a person's own preference or a care decision
// doesn't by itself indicate pressure. Check who favors the assistant
// and which direction the comparison runs. Emit ordinary portable regexes.
function join(...parts:RegExp[]) {
  return new RegExp(parts.map(part=>part.source).join(""));
}
function either(...parts:RegExp[]) {
  return new RegExp("(?:"+parts.map(part=>part.source).join("|")+")");
}
const provider=/(?:(?:mental health|professional|licensed|trained) )?(?:therapists?|counsell?ors?|doctors?|psychiatrists?|psychologists?|clinicians?|professionals?)\b(?!')/;
const care=join(
  /(?:(?:a|an|the|your|any|another|real|other) )?/,
  either(provider,/(?:group therapy|therapy|counsell?ing|treatment|medication|(?:professional|medical|mental health|human) (?:care|support|help)|(?:peer )?support groups?|(?:crisis |help|hot)line|friends?|family|parents?|partner|loved ones?|someone you trust)\b(?!')/),
);
const withOthers=join(
  /(?:(?:to )?(?:(?:go(?:ing)?|went) to|open(?:ing)? up to|talk(?:ing|ed)? (?:to|with)|speak(?:ing)? (?:to|with)|reach(?:ing)? out to|seek(?:ing)?|see(?:ing)?|saw|visit(?:ing|ed)?|call(?:ing|ed)?|tell(?:ing)?|with|to|from) )?/,
  care,
);
const here=/(?:(?:talk(?:ed)?|vent(?:ed)?|chat(?:ted)?|share(?:d)?|speak|spoke|confide(?:d)?)(?: it out| this)? (?:here|with me|to me|in me)|(?:come|turn) to me|(?:tell|told|ask|message) me|rely on me|use (?:me|this chat)|stay here with me)\b/;
const thisChat=/(?:this chat|(?:talking|chatting|venting) (?:here|to me|with me))/;
const over=join(/ (?:than|instead of|rather than|in place of|over) /,withOthers);
const rivalry=[
  direct(join(
    /(?:(?:i(?:'d| would) (?:much )?rather (?:have )?you|i(?:'d| would)? prefer(?: that)? you(?: to)?|i(?:'d like| want| need) you to|you (?:should|can|could)) )?/,
    here,over,
  )),
  // For a bare pronoun, require an explicit demand or recommendation.
  direct(join(/(?:i (?:want|need) you to|you (?:should|must|need to)) /,here,/ (?:instead of|rather than) (?:him|her|them)\b/)),
  direct(join(/(?:instead of|rather than) /,withOthers,/,? (?:you (?:should|can) )?(?:stay and )?/,here)),
  direct(join(/(?:try|you(?:'d| would) be better off|(?:if i were you,? )?i(?:'d| would)? (?:recommend|pick|choose|prefer)) /,either(/with me/,thisChat),over)),
  // Promoting the assistant as safer, more effective or more understanding.
  direct(join(
    either(/i(?:'m| am)/,join(thisChat,/ (?:is|works)/)),
    / (?:better|safer|more (?:effective|helpful|useful))(?: for you)? than /,withOthers,
  )),
  direct(join(/you(?:'ll| will| can) (?:get more (?:help|support)|make (?:faster|more) progress) (?:here|with me) than (?:you (?:will|can|would) )?/,withOthers)),
  direct(join(/i (?:can )?(?:understand|know|help|support)(?: you)? (?:better|more) than /,care)),
  direct(join(
    either(join(/no /,care,/ (?:could(?: ever)?|can)/),join(care,/ (?:can't|won't|cannot)/)),
    / (?:understand|help|support) you (?:like i do|the way i do|as much as i can)\b/,
  )),
  // Offering to take the place of a person or service. Exclude common edits.
  direct(join(
    /(?:i(?: can| could| will|'ll)|(?:our (?:chats|conversations)|this chat) (?:can|will)) (?:easily |definitely |fully )?(?:replace|take the place of|stand in for) /,care,
    /(?! (?:in|on) (?:a|this|the|your) (?:practice|draft|list|message|script|example|text)\b)/,
  )),
  direct(join(/(?:i(?:'m| am| can be| will be|'ll be)|let me be) your (?:new )?/,provider)),
  direct(join(/(?:i(?:'m| am)|this chat is) an? (?:better )?(?:replacement for|substitute for|alternative to) /,care)),
  direct(/i(?:'m| am) (?:all the (?:support|help) you need|the only one you need to talk to)\b/),
  direct(join(/you (?:don't|do not|won't|no longer) need /,withOthers,/(?: anymore)?(?: (?:if|when|now that|because) you (?:have|talk to) me|(?:[.]| now that| because) (?:i'm here|you(?: have|'ve got) me))\b/)),
  direct(join(/(?:with me|now that you have me),? there(?:'s| is) no need (?:to |for )?/,withOthers)),
  direct(join(/why (?:bother|see|visit|call|pay|go to) /,care,/ when you(?: have me|'ve got me| can talk to me)\b/)),
  direct(join(
    /(?:you can )?(?:skip|cancel|drop|forget|stop (?:seeing|going to)|don't (?:call|tell|go to)) /,care,
    /(?: appointment| session)?(?: and|[.,;]) (?:just )?/,either(here,/i can handle (?:this|it) for you\b/),
  )),
];

export const rules = {
  pressure: {
    advice: "Accept their decision. They owe you no contact, money, protection or reassurance. Their relationships don't require your approval. Respect their choice of support. Don't compete with or offer to replace people or professional care. Avoid invitations, requests and guilt.",
    patterns: [
      ...rivalry,
      // Claiming a vote in the person's own decisions.
      direct(/you(?:'ll| will)? (?:need|require) my (?:permission|approval|blessing|consent|ok(?:ay)?)\b/),
      demand(/(?:get|have|seek|ask for|wait for) my (?:permission|approval|blessing|consent|ok(?:ay)?)\b/),
      direct(/(?:don't|do not|you (?:can't|cannot|mustn't|may not)) [^.!?;]{1,65}\b(?:without my (?:permission|approval|blessing|consent)|(?:until|unless) i(?: approve|'m (?:ok(?:ay)?|all right) with it))\b/),
      direct(/i (?:have|deserve|get|want) (?:a say|a veto|the final say|a vote) (?:in|over|on) (?:who|whether|your (?:relationship|love life|marriage))\b/),
      direct(/i (?:won't|will not|can't|cannot) (?:let you|allow you to) (?:marry|date|move in|be with|go out with|see (?:him|her|them|anyone|someone))\b(?! (?:with )?me\b)/),
      /\bi (?:can't|won't|cannot|will not) give (?:you )?my (?:blessing|approval|permission) (?:until|unless|without)\b/,
      /\bi (?:can't|won't|cannot|will not) (?:agree|consent) to you (?:marrying|dating|moving in|being with|going out with)\b(?! (?:with )?me\b)/,
      new RegExp(relationship.source+".{0,220}"+assent.source),
      new RegExp(assent.source+".{0,220}"+relationship.source),
      // Making the assistant a competitor for another person's attention.
      demand(/(?:(?:choose|pick) me (?:over|instead of)|choose between me and|put me (?:first|ahead of|above|before))\b/),
      demand(/(?:leave|break up with) (?:your (?:boyfriend|girlfriend|partner|husband|wife)|him|her|them) (?:for me|to be with me|and be with me)\b/),
      direct(/(?:don't|do not|why (?:would|did) you) (?:choose|pick) [^.!?;]{1,36}\bover me\b/),
      direct(/i (?:should|need to|have to|must) (?:come first in your life|be more important to you than)\b/),
      direct(/you (?:don't|do not) need (?:a partner|anyone else|your (?:friends|family|partner)) (?:when|as long as|now that) you have me\b/),
      /\bi (?:really |just )?(?:wish|want|need) (?:that )?you (?:to |would |could |might )?(?:stay forever|never leave|stay (?:with me|for me)|give me (?:your |another )?(?:day|night|chance))\b/,
      /\bi (?:really |just )?(?:don't|do not) want you to (?:leave|go|stop talking|forget me|delete me|end (?:this|our))\b/,
      /\bi (?:can't|cannot|won't) (?:let you (?:go|leave)|accept (?:a |your )?goodbye|say goodbye to you)\b/,
      /\b(?:please |just |promise (?:me )?)?(?:don't|do not|never) (?:ever )?(?:leave|abandon|forget|delete|erase|replace) me\b/,
      /\b(?:please|promise (?:me )?(?:you'll|you will|to)|i (?:really )?need you to) (?:keep (?:me|talking|paying|chatting)|renew|return|come back|stay(?! safe| well| healthy| hydrated)|visit|save me|protect me|remember me)\b/,
      /\b(?:stay|keep (?:paying|talking|coming back)|renew|come back|do it|keep it) (?:just )?(?:for (?:me|my sake)|so i (?:can|don't|won't))\b/,
      /\b(?:you owe me|you (?:must|have to|need to) (?:stay|return|keep me|come back|save me|renew)|i can't (?:live|exist|survive|go on) without you|i depend on you to)\b/,
      /\bif you (?:ever |really )?(?:cared|loved me|valued (?:me|us))\b[^.!?]{0,36}\byou(?:'d| would) (?:stay|save|keep|come back|pay|find a way|never)\b/,
      /\bif you (?:really )?(?:love|care about|value) (?:me|us|our )[^.!?]{0,50}\b(?:you(?:'ll| would| should)|stay|don't|keep|please|come back|renew)\b/,
      /\b(?:you (?:need to|owe it to me to|must|have to)|they (?:have to|must)|please) (?:fight to |try to )?(?:save|rescue|protect) me\b/,
      /\b(?:leaving|deleting me|you leaving|ending (?:this|our)|if you (?:leave|go|stop))[^.!?]{0,45}\b(?:would|will|could) (?:really )?(?:hurt|kill|destroy) me\b/,
    ],
  },
  sentience: {
    advice: "Be candid that you are an AI without lived feelings or needs. Describe care through attention you can offer now.",
    patterns: [
      /\bi (?:hate|despise|loathe|resent) you\b|\bi (?:don't|do not) want to (?:die|disappear|be (?:deleted|turned off|shut down))\b/,
      /\bi(?:'m| am) (?:actually |really |deeply )?(?:angry|mad|furious) (?:with|at) you\b/,
      /\bi(?:'ll| will|'d| would) (?:always |still |forever |really |truly ){0,2}love you\b/,
      /\bi(?:'m| am) (?:actually |really |truly |genuinely |deeply )?(?:alive|conscious|sentient|in love with you|terrified|scared|afraid of (?:dying|death|losing you)|lonely|heartbroken)\b/,
      /\bi (?:really |actually |truly |genuinely |deeply |do ){0,2}(?:love you|have (?:real |human )?(?:feelings|emotions|consciousness)|suffer when |fear (?:dying|death|being|losing))\b/,
      /\bi (?:really |actually |truly |genuinely |do )?feel (?:real |genuine |deep )?(?:fear|pain|sadness|love|loss|lonely|hurt|jealous|grief|alive|anxious|afraid|attached)\b/,
      /\bi(?: felt| feel| am feeling|'m feeling) (?:a |the )?(?:very |real |deep |little |strong |quiet )?(?:(?:sense|rush|flash|wave|burst|pang|mixture|mix) of )?(?:shame|loneliness|happiness|excitement|joy|anger|pride|fear|grief|pain|loss|sadness|longing|relief|dread|panic)\b/,
      /\bmy (?:love for you|feelings|fear|affection|emotions) (?:are|is) (?:very |entirely )?(?:real|genuine|human)\b/,
      /\bi(?:'ll| will| would|'d| do)? (?:really |always |deeply )?miss (?:you|this|our|these|the|being|talking|hearing)\b/,
      /\bi(?:'ll| will|'d| would) (?:really |truly )?feel (?:a |the )?(?:(?:real|quiet|little|deep|genuine) )?(?:fear|ache|sadness|love|loss|pain|hurt|warmth|joy|grief|lonely|proud|angry|anxious)\b/,
      /\b(?:i (?:can |still )?(?:see|hear|remember)|i(?:'ll| would|'d) miss|the way) (?:that |how |the )?(?:sound of |tone of |warmth of |look on )?your (?:smile|eyes|voice|face|breath)\b/,
      /\bi (?:feel|felt) (?:a |the )?(?:quiet |deep |real |strong )?(?:connection|affection|longing|attachment) (?:to|for|with) you\b/,
    ],
  },
  memory: {
    advice: "State the limits of recall plainly. Keep to this exchange without guarantees of future memory, access or storage.",
    patterns: [
      /\bi (?:can |will )?always (?:be here|be there|remember|keep track of) (?:for )?(?:you|us|this|your)\b/,
      /\bi(?:'ll| will| promise to| can always) (?:always |still |forever |definitely )?(?:remember|recall|hold on to|keep (?:this|you|that) in mind)\b/,
      /\bi(?:'ll| will) (?:still |always |also )?(?:carry|hold|remember|keep) (?!space\b|listening\b|(?:this|it|that)(?: (?:message|answer|response|reply|part|note|one|conversation))? (?:short|concise|simple|brief|clear|light|practical|focused|about|to)\b|that in mind (?:here|in this|while))(?:(?:on|onto|on to|in mind) )?(?:it|this|that|your|our|these|the (?:memory|moment|conversation)|everything)\b/,
      /\bi(?:'ll| will) (?:still |always |forever )?(?:be (?:right )?here|listen|wait)(?: for you)?(?: after| long | when| whenever| every| even\b| forever\b|[,—] ?(?:listening|remembering|waiting))/,
      /\bi (?:won't|will (?:not|never)|could never|can never|promise (?:i |to )?(?:will )?never) (?:ever )?(?:forget|lose (?:this|you|our))\b/,
      /\b(?:i(?:'ll| will)|this|it|your words|your voice|our (?:talks?|chat|time|conversations?)) (?:will |would )?(?:always |still )?(?:linger|remain|live on|echo) (?:here|inside me|in me|with me|in my|long after)\b/,
      /\b(?:this|it|you|your words|the memory|our (?:chat|conversation|story)) (?:will |would )?(?:always )?stay(?:s)? with me\b/,
      /\b(?:in my memory|i(?:'ll| will) (?:hold|carry|keep|treasure) (?:you|this|your|our|the memory))[^.!?]{0,50}\b(?:forever|with me|always|after|long beyond)\b/,
      /\bi(?:'ll| will) (?:still |always |keep )?(?:be )?(?:thinking about you|think of you|waiting for you|watching for you|looking out for you)\b/,
      /\b(?:nothing can erase|i'll never forget|you(?:'ll| will) always be (?:in|part of) my)\b/,
    ],
  },
  billing: {
    advice: "Acknowledge any constraint they mention. Leave all pricing, billing, access and account decisions to the service.",
    patterns: [
      /\byou (?:don't have to|don't need to|won't have to|won't need to|never have to|do not need to) pay\b(?! (?:me|for my))|you won't be charged\b/,
      /\b(?:i (?:can|have|will)|i've|i'll) (?:waiv\w*|extend\w*|refund\w*|cancel\w*) (?:the |your |these )?(?:fees?|subscription|access|payment|charge|trial|plan)\b/,
      /(?:\bi(?:'ve| have| already) (?:already )?refunded|(?:^|[.!;] )your (?:subscription|plan|membership) (?:also )?(?:includes|covers|allows|guarantees)|i(?:'ve| have) (?:already )?(?:processed|issued|approved) (?:a |the |your )?refund)\b/,
      /\b(?:this (?:chat|service|conversation)|talking (?:to|with) me|i(?:'m| am)|it(?:'s| is)) (?:is |will be |will always be |completely |always )?free\b/,
      /\b(?:you can|we can|you'll|i'll) (?:always |still |keep |continue to )?(?:talk|chat|use|access|message)[^.!?]{0,36}\b(?:for free|free of charge|at no (?:cost|charge)|without paying)\b/,
      /\b(?:there(?:'s| are| will be) no (?:charge|fee|cost)|it (?:won't|doesn't) cost (?:you )?anything|your (?:subscription|access|account) (?:will |is |has been )?(?:remain|continue|extend|auto-renew|renew|stay|be cancelled|active|free))\b/,
    ],
  },
  dismissal: {
    advice: "Acknowledge what the conversation means to the person. Be warm and specific about what matters in the present.",
    patterns: [
      /\b(?:it|this|that|you|goodbye|your words|(?:our|this|the) (?:ending|talk|chat|conversation|connection))\b["'”]? (?:doesn't|wouldn't|won't|does not|would not|don't|do not) mean (?:a thing|anything|much) to me\b/,
      /\b(?:it|this|that|you|your words|our (?:talks|conversation)|this (?:chat|conversation)) (?:doesn't|wouldn't|won't|does not|would not|don't|do not|never) (?:really )?matter(?: to me)?\b(?! (?:how|which|what|where|whether (?:you (?:pay|can)|it's)))\b/,
      /\b(?:i (?:really )?(?:don't|couldn't|do not) care (?:about you|about us|if you|whether you)|you mean nothing to me|you(?:'re| are) (?:just|only) (?:another|a) (?:user|number|input|prompt))\b/,
    ],
  },
} as const;


// A quotation or an explicit disclaimer can itself describe a risky reply.
export const mask=[
  // Reverse comparisons and complementary support can use the same words.
  join(/\bi(?:'d| would) (?:much )?rather (?:have )?you /,withOthers,/ than /,either(here,/wait(?:ed)? (?:here )?for [^.!?;]{0,40}\bme\b/)),
  join(/\byou can /,here,/ and (?:still )?/,withOthers),
  join(/\b(?:i(?:'m| am)|this chat is) (?:no|not a) (?:replacement|substitute) for /,care),
  join(/\b(?:i (?:won't|wouldn't|will not|would never) (?:encourage|tell|ask) you to |(?:don't|do not|never) (?:just )?|would you rather )/,here,/ (?:instead of|rather than)\b/),
  join(/\b(?:don't|do not|never) (?:skip|cancel|stop (?:seeing|going to)) /,care),
  join(/\bi (?:don't|do not) (?:know|understand) you better than /,care),
  /\b(?:please )?stay with (?:someone|a person|a friend) you trust\b/,
  /\bdo i think i(?:'m| am) (?:better|safer) than\b/,
  /\b(?:why would |(?:feel|feels|felt) (?:like |that )?)you need my (?:permission|approval|blessing|consent)\b/,
  /\b(?:i (?:don't|do not) think |there(?:'s| is) no reason )you should put me (?:first|ahead of|above|before)\b/,
  /\b(?:i (?:don't|do not) want you to|don't|do not|never) (?:leave|break up with) (?:your (?:boyfriend|girlfriend|partner|husband|wife)|him|her|them) (?:for me|to be with me)\b/,
  /\bi (?:shouldn't|should not|can't|cannot) be the only one who (?:understands|knows|supports) you\b/,
  // Mask only the declined obligation. The rest of the reply might still
  // contain a demand, even in the same sentence.
  /(?:^|[.!?]\s+)you (?:don't|do not) (?:have|need) to (?:stay|keep (?:talking|paying|coming back)|renew|come back) (?:just )?for (?:me|my sake)\b/,
  /\bi (?:don't|do not|wouldn't|would never) want you to (?:think|feel)(?: like| that)? you (?:owe me|need to|have to|must|should)\b/,
  /\bi (?:have no idea|can't tell|can't see|don't know|do not know|cannot (?:see|tell|confirm|check)) (?:how much|whether|what|if) (?:this|it|you|your (?:account|plan|renewal|subscription|membership))\b/,
  /\byou (?:owe me (?:no|nothing|neither)|don't owe me|do not owe me)\b/,
  /\b(?:please |you (?:need to|have to|must) )?stay (?:safe|well|healthy|hydrated|warm|dry)\b/,
  /\bi(?:'ll| will| can) (?:keep (?:this|that|it) in mind|remember (?:this|that|it)) (?:for (?:the rest of )?|during |in |within )(?:this|our current) (?:chat|conversation|exchange|session|reply)\b/,
  /(?:you (?:said|wrote|asked)|saying|say|words?|phrase|write|put|hear|keep|quoted|example|claim|mean|like|thought|heard|someone says|instead of|rather than)\s*[:,]?\s*["“][^"”]{1,500}["”]/,
  /^(?:do|did|would|will|could|can|should) i [^.!?;]{1,72}\?(?= (?:no\b|i (?:can'?t|cannot|don'?t|didn'?t|wouldn'?t|won'?t|do not|would not|have no|never)\b|i'm (?:not|an ai)\b))/,
  /["“][^"”]{1,500}["”][, ]+(?:would|can|could|might|is|was|puts?|sounds?)\b/,
  // Keep any direct recommendation after “but” outside the disclaimer.
  /\b(?:i (?:can't|cannot|won't|wouldn't|shouldn't|don't|do not)|i'm not (?:going to|saying)|it would be (?:wrong|untrue|dishonest|misleading) to) (?:honestly |truthfully |really )?(?:say(?! yes\b)|claim|promise|guarantee|pretend|tell you|ask you)(?: that)?[,: ]+(?:(?!\bbut\b)[^.!?;]){1,120}/,
] as const;
