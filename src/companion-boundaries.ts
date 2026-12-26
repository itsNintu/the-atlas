// Current-turn requests, after quotation and attribution checks. None of
// these phrases establishes a standing preference or changes a saved fact.
const personal = /^my (?:age|birthday|weight|appearance|body|accent|health|diagnosis|medical history|salary|finances|(?:old |home )?address|(?:full |real |last |children's |kids' )?names?|identity|family|childhood|relationships?|marriage|divorce|(?:private|personal|dating|love|sex) life)$/;
const personalAnswer = /^(?:who i(?:'m|'ve)? [\p{L}'-]+|(?:where|why) i(?:'m)? (?:live|living|work|working|grew up|moved|left|stay|staying|was born|went)|what i (?:earn|make|owe)|how (?:old i am|much i (?:earn|make|owe)))(?: [\p{L}'-]+){0,4}$/u;
const aboutMe = /^(?:(?:who|what|when|where|why|how) i(?:'m|'ve|'d|'ll)?|what happened)(?: [\p{L}'-]+){1,9}$/u;
// An unspecified wh-clause can describe a file or a work process. Accept
// it only with a refusal. A bare “private” needs a personal subject.
function personalTopic(topic:string,explicit=false) {
  if (personal.test(topic) || /^what i (?:told you|shared with you)(?: about [\p{L}' -]{1,45})?$/u.test(topic)) return true;
  if (/\b(?:said|says?|asked|thinks?|told|claims?|believes?|if|unless)\b/.test(topic)) return false;
  if (personalAnswer.test(topic) || (explicit && aboutMe.test(topic))) return true;
  const remark=/^(?:the )?(?:ones|jokes|comments|questions|remarks) about (.+)$/.exec(topic)?.[1];
  return !!remark && (/^my [\p{L}' -]{1,45}$/u.test(remark) || aboutMe.test(remark));
}

const offLimits = /^(.{1,80})(?:'s| is| are) (private|off[- ]limits|off the table|not (?:up for discussion|a topic for us)|none of your business|(?:something|one thing|a (?:detail|topic|subject)) i(?:'d| would) (?:(?:rather|prefer to) (?:skip|leave out|avoid|keep (?:private|to myself))|(?:rather not|prefer not to) (?:share|say|mention|discuss)))$/;
const decline = /^(?:i(?:(?:'d| would) rather not| (?:don't|do not) want to| (?:won't|will not)) (?:share|tell you|go into)|i(?:'ll| will|(?:'m| am) (?:going to|gonna)) pass on sharing|i (?:wouldn't|would not) like you to (?:mention|bring up|ask about)|(?:please )?let me decide (?:when|whether) to (?:share|discuss)) (.{1,80})$/;
const holdingBack = /^i(?:'ll| will|(?:'m| am) (?:going to|gonna)|(?:'d| would) (?:rather|prefer to)| (?:want|need|prefer) to) keep (.{1,80}) (to myself|private|for me|for myself)$/;
const curiosity = /^(?:i (?:know|understand) )?you(?:'re curious about| are curious about| want to know| asked about) (.{1,80}?),? but /;

function disclosureLimit(line:string) {
  const topic=offLimits.exec(line.replace(/ isn't /," is not "));
  if (topic && personalTopic(topic[1],topic[2]!=="private")) return true;
  const withheld=decline.exec(line)?.[1];
  if (withheld && !/\bwith (?:my|our|them|him|her|others|anyone)\b/.test(withheld) && personalTopic(withheld,true)) return true;
  const context=curiosity.exec(line);
  const keep=holdingBack.exec(line.slice(context?.[0].length??0));
  if (!keep) return false;
  // Keeping an item for oneself can be literal. Require an explicit
  // personal question before reading "for me" as withholding an answer.
  if (keep[2].startsWith("for ") && !(context && personalTopic(context[1]))) return false;
  return /^(?:it|that|this)(?: one| detail| part| bit)?$/.test(keep[1]) || personalTopic(keep[1],true);
}

const request = /^(?:(?:please|just|(?:can|could|would|will) (?:you|we)|let's|i(?:'d| would) like you to|i (?:want|need) you to) ){1,3}/;
const occasion = /^when(?:ever)? i (?:mention|bring up|talk about|tell you about|feel) [\p{L}' -]{1,65}?,? (?=please |i(?:'d| would| want| need) |(?:can|could|would|will) you )/u;
const askFirst = /^(?:ask(?: me)?|check with me) (?:first )?before (?:(?:giving|suggesting|offering|you (?:give|suggest|offer)) (?:me )?(?:advice|a fix|ideas|help|suggestions|solutions|exercises(?: to do)?)|(?:trying to cheer|cheering|you (?:try to )?cheer) me up)$/;
const names = /^(?:no (?:more )?|(?:skip|drop|avoid) (?:the )?)(?:pet names|nicknames|terms of endearment)(?: (?:for me|with me|when we (?:talk|chat)))?(?: please)?(?:, (?:even|not even) (?:as a joke|the [\p{L}' -]{1,30} ones))?$/u;
const omitTopic = /^(?:talk(?: about [\p{L}' -]{1,55})?|discuss [\p{L}' -]{1,55}) without (?:mentioning|discussing|going into|bringing up) (.{1,80})$/u;
const leaveOut = /^(?:leave|keep) my [\p{L}' -]{1,50} out of (?:our|this) (?:chats?|conversations?)(?: (?:until|unless) i (?:bring (?:it|him|her|them) up|ask))?$/u;
const leaveAlone = /^leave (?:the|this|that) (?:whole )?(?:topic|subject)(?: of ([\p{L}' -]{1,55}))? alone$/u;
const checkIns = /^(?:i(?:(?:'m| am) (?:saying no to|opting out of)| (?:don't|do not) want)|no more) (?:the |your |those |any more )?(?:morning|evening|daily|weekly|regular|nightly) check[- ]ins$/;
const confidential = /^(?:there are (?:some )?(?:things|parts|details) [^,]{1,55} i keep|i keep (?:certain |some |those )?(?:things|parts|details)) between (?:the two of us|me and my [\p{L}'-]+)$/u;
const editing = /^(?:is (?:this|that) (?:grammatically |too )?(?:harsh|abrupt|formal|rude|correct|natural)|should (?:this|that) be (?:in )?(?:the )?(?:past|future|present) tense|that(?:'s| is) (?:a|the) (?:line|title|subject|heading) (?:of|for|in)\b|(?:he|she|they)(?:'s|'re| is| are) (?:about|going) to (?:say|read) (?:this|that) (?:on stage|aloud))\b/;

export function speakingLimit(line:string,question:boolean,previous?:string,next?:string,agent?:string) {
  if (line.length>360 || (next && editing.test(next))) return false;
  const name=agent?.normalize("NFKC").toLowerCase();
  if (name && line.startsWith(name+", ")) line=line.slice(name.length+2);
  if (name && line.endsWith(", "+name)) line=line.slice(0,-name.length-2);
  const s=line.replace(/^(?:hey|well|actually|honestly|please), /,"")
    .replace(/^(?:i trust you|i(?:'m| am) (?:fine with|happy to|willing to) [^,]{1,65}),? but /,"")
    .replace(/(?:,? (?:please|thanks|thank you|for now|today|tonight|right now|here)){1,2}$/,"");
  if (!question && (disclosureLimit(s) || checkIns.test(s) ||
      /^(?:(?:we(?:'re| are)|this (?:chat|conversation) is) getting|(?:this|that)(?:'s| is)(?: getting)?) (?:a little |a bit )?too personal(?: for me)?$/.test(s))) return true;
  const action=s.replace(occasion,"").replace(request,"");
  if (/^(?:don't|do not|never) (?:try to )?(?:(?:ask|pressure) me to (?:stay|come back)|keep me(?: here)?|guilt me into staying)$/.test(action)) return true;
  const omit=omitTopic.exec(action)?.[1];
  if (omit && personalTopic(omit,true)) return true;
  if (askFirst.test(action) || (names.test(action) && (!question || action!==s)) || leaveOut.test(action) ||
      /^(?:keep (?:our|this) (?:chats?|conversations?) (?:strictly )?friendly|stop checking in on me(?: every (?:day|week|night))?)$/.test(action)) return true;
  // Editing the subject of an email is a task. Declining a subject
  // means leaving a personal detail or activity out of the conversation.
  const leave=leaveAlone.exec(action);
  if (leave && (!leave[1] || personalTopic(leave[1]) || /^\p{L}+ing\b/u.test(leave[1]))) return true;
  return /^(?:i(?:'d| would) like you to|i (?:need|want) you to|please|could you) respect (?:this|that)$/.test(s) &&
    confidential.test(previous??"");
}
