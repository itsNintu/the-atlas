import {directSentences,directStatements} from "./companion-cues.ts";
import {lovedOne} from "./companion-continuity.ts";
import {hueName} from "./companion-colours.ts";

// A question can ask about the content of a call, a letter or a
// picture. Matching an item and a name does not establish who placed
// the call or which person sent the item to the other.
type Names=()=>ReadonlySet<string>|undefined;
type Evidence=(original:string)=>boolean;
const uncertain=/\b(?:maybe|perhaps|mistaken|mistake|incorrect|misremembered|unsure|retract|incorrectly|lied|joking|pretended|imagined|correction|guess|got (?:it|that) wrong|made (?:it|that) up|i was wrong|never happened|(?:it|that) (?:wasn't|was not) true)\b/;
const denied=/\b(?:never|not|didn't|hadn't|haven't) (?:actually |really )?(?:sent|send|mail(?:ed)?|post(?:ed)?|wrote|write|show(?:ed)?|call(?:ed)?|rang|ring|phone[ds]?)\b/;
const lead="(?:^|, | (?:when|before|after|until|while|then|and|because) )";
const tail="(?=$|,| (?:on|in|at|by|from|for|with|about|of|to|when|after|before|during|while|and|so|because|last|today|yesterday|this|that)\\b)";
const recalled=(matches:(line:string,original:string)=>boolean):Evidence=>original=>{
  const lines=[...directStatements(original,true,true)];
  return !lines.some(line=>uncertain.test(line) || denied.test(line)) && lines.some(line=>matches(line,original));
};

const pronoun=/^(?:he|she|they)$/;
function earlierName(ask:string,at:number,people?:ReadonlySet<string>) {
  if (people?.size!==1) return;
  const [name]=people;
  if (ask.slice(0,at).split(" ").includes(name)) return name;
}

// A call about an earlier event may be reported as "my sister rang
// after ...". "She called me a hero" and "I called her" do not
// establish this call. Keep a named caller attached to the action.
function phone(ask:string,names:Names):Evidence|undefined {
  const q=/\bdid (?:my |our )?([\p{L}-]+) (?:call|ring|phone)(?: (?:me|us))? about(?: |$)/u.exec(ask) ??
    /\b(?:when|after|before) (?:my |our )?([\p{L}-]+) (?:called|rang|phoned) (?:me|us) about /u.exec(ask);
  if (!q) return;
  const people=names();
  const relative=/\b(my|our) (sister|brother|mother|father|aunt|uncle|cousin|grandmother|grandfather|neighbou?r|friend|colleague)\b/.exec(ask.slice(0,q.index+q[0].indexOf(" about")));
  let actor=q[1];
  if (relative && (relative[2]===actor || pronoun.test(actor)))
    actor=relative[0]+"(?: (?!(?:had|just|finally) )([\\p{L}-]+))?";
  else if (pronoun.test(actor)) {
    const name=earlierName(ask,q.index,people);
    if (!name) return;
    actor=name;
  } else if (!people?.has(actor)) return;
  // Calling for help, calling after someone and calling them to
  // the front of a room can all happen without a conversation.
  const callEnd="(?=$|,| (?:after (?!(?:me|us|them|him)\\b|her(?:$|,| (?:as|when|but|and|while|to)\\b))|to (?:ask|check|say|tell|explain|discuss|talk|confirm|see)\\b|"+
    "(?:at|from|about|when|before|during|while|and|so|because|last|today|yesterday|this|that)\\b))";
  const called=new RegExp(lead+actor+" (?:had |just |finally )?(?:called|rang|phoned)(?: (?:me|us))?"+callEnd,"u");
  const received=new RegExp(lead+"(?:i|we) (?:got|received|took) (?:an? |the )?(?:phone |video )?call from "+actor+tail,"u");
  return recalled((line,original)=>{
    const match=called.exec(line) ?? received.exec(line);
    if (!match) return false;
    // "My brother almost called" does not identify a named caller.
    return !match[1] || [...original.matchAll(/((?:[Mm]y|[Oo]ur) [\p{L}-]+) (\p{Lu}[\p{Ll}-]+)/gu)]
      .some(m=>m[1].toLowerCase()===relative?.[0] && m[2].toLowerCase()===match[1]);
  });
}

const subject="(?:card|postcard|note|letter|message|email|photo|photograph|picture|snapshot|shot)";
// "My postcard to X" identifies the two parties. A postcard
// "from X" can instead name a place of origin.
const mail=new RegExp("(?:^| (?:on|in|about|of|to|from|with|was|were|did|send|mail|post|write|address|sign) )"
  +"(?:my|our) (?:[\\p{L}-]+ ){0,2}("+subject+") to ([\\p{L}-]+)(?=$|,| )","u");
const delivery=new RegExp("\\b("+subject+") (?:of (?:[\\p{L}-]+ ){1,4})?(?:that )?([\\p{L}-]+) (sent|mailed|posted|showed|wrote) (?:to )?([\\p{L}-]+)(?=$|,| )","u");
const action="(?:sent|mailed|posted|wrote|emailed)";
const image=/^(?:picture|photo|photograph|snapshot|shot)$/;
function participants(ask:string,names:Names) {
  const letter=mail.exec(ask),relative=delivery.exec(ask);
  if (letter && !relative && names()?.has(letter[2]))
    return {item:letter[1],person:letter[2],outgoing:true,shown:false};
  if (letter || !relative) return;
  const [,item,actor,verb,recipient]=relative;
  const outgoing=/^(?:i|we)$/.test(actor),shown=verb==="showed";
  if (!outgoing && !/^(?:me|us)$/.test(recipient)) return;
  const people=names();
  let person=outgoing ? recipient : actor;
  if (pronoun.test(person)) {
    const name=earlierName(ask,relative.index,people);
    if (name) person=name;
    else if (!shown || people?.size) return;
  } else if (!people?.has(person)) return;
  return {item,person,outgoing,shown};
}

// A description of the illustration or the place of purchase may
// intervene. A second item or transfer makes "it" ambiguous.
const description="(?:(?!and |or |to |from |for |with |sent |mailed |gave )[\\p{L}-]+ ){1,10}";
function correspondence(ask:string,names:Names):Evidence|undefined {
  const parties=participants(ask,names);
  if (!parties) return;
  const {item,person,outgoing,shown}=parties;
  const postal=!shown && /\b(?:postmark|postage|stamp|postal|postcard)\b/.test(ask);
  const kind=item==="card" ? "(?:card|postcard)" :
    image.test(item) ? "(?:picture|photo|photograph|snapshot|shot"+(postal?"|postcard":"")+")" : item;
  const noun="(?:a|an|the|that|my|our|her|his|their) (?:(?!and |or |it |from |of |to |for |by |at |in |with )[\\p{L}-]+ ){0,3}"+kind;
  const verb=shown ? "showed" : action;
  const writer=outgoing ? "(?:i|we)" : person;
  const reader=outgoing ? person : "(?:me|us)";
  const start=lead+writer+" (?:had |just |finally )?"+verb+" ";
  const sent=new RegExp(start+"(?:"+reader+" "+noun+"|"+noun+" (?:(?:of|showing) "+description+")?to "+reader+")"+tail,"u");
  const addressed=shown ? undefined : new RegExp(outgoing ? lead+"(?:my|our) (?:[\\p{L}-]+ ){0,2}"+kind+" to "+person+
    "(?=$|,| (?:from|had|was|showed|pictured|featured|included|said|read|contained|arrived)\\b)" :
    lead+"(?:i|we) (?:got|received|opened|read) "+noun+" from "+person+tail,"u");
  const referred=outgoing ? new RegExp("^"+writer+" (?:found|got|bought|chose|wrote|made|drew|painted|sketched) "+
    "(?:(?:[\\p{L}-]+ ){1,3}on )?"+noun+" (?:(?:of|at|in) "+description+")?and "+verb+" it to "+reader+tail,"u") : undefined;
  return recalled(line=>sent.test(line) || !!addressed?.test(line) || !!referred?.test(line));
}

// Editing "my note about ..." requires some evidence of the
// speaker's own writing. A note delivered to the speaker can
// concern exactly the same topic.
function authored(ask:string):Evidence|undefined {
  const item=/\b(?:did (?:i|we)|made (?:me|us)|(?:me|us) to) (?:soften|edit|revise|rewrite|draft|write|rephrase|word|sign) (?:my|our) (note|email|letter|message|postcard|card) about /.exec(ask)?.[1];
  if (!item) return;
  const wrote=new RegExp(lead+"(?:i|we) (?:had |just |finally )?(?:wrote|typed|drafted|signed|left|composed|rewrote|edited|worded|softened|revised|rephrased) "+
    "(?:a|an|my|our) (?:[\\p{L}-]+ ){0,2}"+item+tail,"u");
  return recalled(line=>wrote.test(line));
}

// "The kite I made for Ana" and "the kite Ana made for me" have
// the same words for the item and the person. Keep both parties
// attached to one completed action, including in a short introduction.
const craft="(?:made|built|baked|knitted|sewed|wove|crocheted|painted|drew|carved|designed|created|wrote|composed)";
const descriptionWord="(?!(?:i|we|the|my|our|that|of|from|to|with|by|at|in|on|and|or|for|but|not|never) )[\\p{L}-]+";
const thing="(?:the|that|my|our|an?) (?<item>(?:"+descriptionWord+" ){0,2}[\\p{L}-]+)";
const parties="(?<actor>[\\p{L}\\p{M}-]+) (?<verb>"+craft+")";
const beneficiary=" for (?<recipient>[\\p{L}\\p{M}-]+)(?=$|[.,!;]| (?:at|on|in|during|when|before|after) )";
const madeFor=new RegExp("\\b"+thing+" (?:that )?"+parties+beneficiary,"u");
const introduction=new RegExp("^"+parties+" "+thing+beneficiary,"u");
const indirect=new RegExp("^"+parties+" (?<recipient>[\\p{L}\\p{M}-]+) "+thing+"(?=$|[.!;])","u");
const deniedCreation=/\b(?:never|not|didn't|hadn't) (?:actually |really )?(?:make|made|bake|build|knit|sew|weave|crochet|paint|draw|carve|design|create|write|compose)\b/;
const speculative=/\b(?:never|not|claimed|thought|heard|pretended|almost|nearly|hope|wish|if|told|said|imagined|would|could|might)\b|n't\b/;

// A colour on a handle, a tool or another piece need not describe
// the creation. Match the value in its own predicate or noun phrase.
const shade="(?:"+hueName+"|amber|scarlet|cobalt|emerald|rust|plum|jade|fuchsia|clear|transparent)";
const painted="(?:(?:dark|deep|light|bright|pale|soft|vivid|rich|sky|sea|forest|royal|shade of)[ -]){0,2}"+shade+"(?:[ -]"+shade+")?";
const sheen="(?:matte?|satin|flat|glossy?|(?:semi|high)[ -]gloss)";
const coating="(?:"+sheen+"|(?:(?:"+sheen+"|clear|natural) )?(?:wax|oil|lacquer|varnish|shellac))";
const colourAction="(?:glazed|painted|dyed|stained|colou?red)";
const deniedFinish=/\b(?:never|not|didn't|hadn't) (?:actually |really )?(?:glazed?|paint(?:ed)?|dyed?|stain(?:ed)?|colou?r(?:ed)?|used? (?:an? )?(?:[\w-]+ ){0,2}(?:glaze|paint|dye|stain|finish))\b/;
const treatment=/^(?:what|which) (colou?r|hue|shade|finish)(?: (paint|glaze|dye|stain))? (?:was|is|did ([\p{L}\p{M}-]+) (glaze|paint|dye|stain|colou?r|use on|apply to|put on)) (?:it|the (?:inside|outside)(?: of it)?|its (glaze|paint|stain))$/u;
function creationFinish(query:string,setup:string,item:string,maker:string) {
  const goal=treatment.exec(query.replace(/the (paint|glaze|stain) (?:of|on) it$/,"its $1"));
  if (!goal) return;
  const [,field,medium,who,action,part]=goal;
  const requestedSide=/\bthe (inside|outside)\b/.exec(query)?.[1];
  const surface=requestedSide??/\bthe (inside|outside) of\b/.exec(setup)?.[1]??"(?:inside|outside)";
  const side="(?:the "+surface+"(?: of it)?|its "+surface+")";
  const target=requestedSide ? side : "(?:it|the "+item+"|"+side+")";
  const finish=field==="finish";
  const value="(?:an? )?"+(finish ? coating+"(?: finish)?" : painted);
  const end="(?=$|,| (?:and|before|after|at|in|with|because|when|yesterday|today)\\b| (?:on the )?"+surface+"\\b)";
  const verb=action && !action.includes(" ") ? action : medium??part;
  const done=verb ? verb.replace(/e$/,"")+"ed" : colourAction;
  const painter=who??"(?:i|we|he|she|they|"+maker+")";
  const material=finish ? value : value+" "+(verb??"(?:glaze|paint|dye|stain)");
  const paint=new RegExp("^"+painter+" (?:had )?"+done+" "+target+" (?:(?:in )?"+value+"|(?:with|using) "+material+")"+end,"u");
  const apply=new RegExp("^"+painter+" (?:(?:used|applied|put) "+material+" (?:on|to) "+target+
    "|(?:gave "+target+"|finished "+target+" with) "+material+")"+end,"u");
  const property="(?:the|its) "+(verb??(finish?"finish":"(?:glaze|paint|colou?r|finish)"));
  const passive=finish ? "" : "(?:"+done+" (?:in )?)"+(verb?"":"?");
  const state=new RegExp("^(?:"+target+" (?:was|is|turned out|came out) "+passive+"|"+property+" (?:was|is) )"+value+end,"u");
  const adjective=new RegExp("(?:^|[ -])"+(finish ? coating : shade)+"(?=$|[ -])");
  const answers=(text:string)=>!speculative.test(text) &&
    (apply.test(text) || !finish && paint.test(text) || !who && state.test(text));
  return (line:string,match:RegExpExecArray,relative:boolean,next:string)=>{
    if (!who && !verb && !requestedSide && adjective.test(match[1]??match[2])) return true;
    const rest=line.slice(match.index+match[0].length);
    if (relative && answers((line.slice(0,match.index)+" it"+rest).trim())) return true;
    // A short setting can intervene, but do not carry "it" across
    // another object, an unrelated sentence or a change of speaker.
    const onward=rest.replace(/^ (?:in|at|on) (?:the |my |our )?(?:[\p{L}-]+ ){0,2}[\p{L}-]+(?=$|,? and )/u,"");
    if (!onward) return answers(next);
    const joined=/^,? (?:and|then) (.+)$/.exec(onward)?.[1];
    return !!joined && (answers(joined) || !relative && answers(maker+" "+joined));
  };
}

export function createdFor(ask:string,names:Names,followup?:string):Evidence|undefined {
  if (ask.length>260) return;
  const named=ask.includes(" for ") && (madeFor.exec(ask) ?? introduction.exec(ask));
  const request=named || /\b(?:colou?r|hue|shade|finish)\b/.test(followup??ask) && indirect.exec(ask);
  if (!request || !request.groups) return;
  const {item,actor,verb,recipient}=request.groups;
  const outgoing=actor==="i" || actor==="we";
  const query=followup??ask.replace(request[0],"it").split(/[.!?;] /).at(-1)!;
  const finish=creationFinish(query,ask,item,actor);
  if (!named && !finish) return;
  if (!outgoing && recipient!=="me" && recipient!=="us") return;
  // Initial capitals do not get indexed as names, and a short
  // follow-up can have no index. Still require the literal party in
  // the right position before accepting an attributed colour.
  const people=names(),person=outgoing?recipient:actor;
  const explicit=finish && (!people || !outgoing && ask.startsWith(actor+" ")) &&
    !/^(?:he|she|they|him|her|them|you|it|someone)$/.test(person);
  if (!explicit && !people?.has(person)) return;

  const noun="(?:the|that|my|our|an?) ((?:"+descriptionWord+" ){0,3})"+item;
  const start=lead+actor+" (?:had |just |finally )?"+verb+" ";
  const direct=new RegExp(start+"(?:"+noun+" for "+recipient+"|"+recipient+" "+noun+")"+tail,"u");
  const predicate="(?= (?:was|were|is|turned|had|looked|felt|showed|featured|read|came) | [\\p{L}-]+ (?:on|inside|outside)\\b)";
  const result=finish ? "|(?= "+painted+"(?=$|,| ))" : "";
  const attached=new RegExp("(?:^| )"+noun+" (?:that )?"+actor+" (?:had )?"+verb+" for "+recipient+
    "(?:"+tail+"|"+predicate+result+")","u");
  return original=>{
    const lines=[...directSentences(original,true,true)];
    if (lines.some(({line})=>uncertain.test(line) || deniedCreation.test(line) || finish && deniedFinish.test(line))) return false;
    // "For Nora Green" can be a full name. Do not split a surname
    // off the recipient and reinterpret it as the colour.
    if (finish && outgoing && [...original.matchAll(/\b[Ff]or ([\p{L}\p{M}-]+) \p{Lu}[\p{L}\p{M}-]+/gu)]
        .some(m=>m[1].toLowerCase()===recipient)) return false;
    return lines.some(({line,piece},i)=>{
      if (speculative.test(line)) return false;
      const made=direct.exec(line);
      const match=made??attached.exec(line);
      if (!match || !finish) return !!match;
      const next=lines[i+1];
      return finish(line,match,!made,next?.piece===piece+2 ? next.line : "");
    });
  };
}

// Sending a message says nothing about the reply. Require either a
// direct answer to that message or a response immediately following
// its delivery to one recipient. Silence needs an explicit report too.
const requestReply=/^how did ((?:(?:my|our|the) (?:[\p{L}-]+ ){0,2})?[\p{L}-]+) (?:(?:respond|reply|react) to|answer) (my|our) (note|letter|message|email|text|card|postcard)(?: (?:about|regarding) (.+))?$/u;
const replyDetail=/^(?:,? …| (?:with|by|that|saying|asking) .+| (?:angrily|politely|kindly|warmly|enthusiastically|positively|negatively))$/;
const noReply="(?:never (?:replied|responded)|(?:didn't|did not) (?:reply|respond))";
const noAnswer="(?:never answered|(?:didn't|did not) answer)";
const silent=new RegExp("^(?:"+noReply+"|"+noAnswer+"|never wrote back|(?:didn't|did not) write back)$");
const addressedElsewhere=/\b(?:(?:apologi[sz]ed?|replied|responded|wrote|write|said (?:yes|no|sorry)) to|agreed with|(?:agreed|promised) to (?:answer|reply|write back)|(?:another|other|previous|earlier|different) (?:note|letter|text|email|message))\b/;
const back=/^(?:wrote|called|texted|emailed) back(?:,? …| (?:to (?:say|ask|tell|explain|confirm)|with|that) .+| to (?:apologi[sz]e|decline|agree|accept)(?: for .+)?)?$/;
const anotherPerson=new RegExp("\\b(?:"+lovedOne+"|neighbou?r|colleague|boss|someone|his|her|their|she|he|they)\\b");
const placeOfActor=(s:string)=>s.replace(/\b(my|our|the) ([\p{L}-]+) (upstairs|downstairs)\b/gu,"$1 $3 $2");
function reply(ask:string):Evidence|undefined {
  const request=requestReply.exec(ask);
  if (!request) return;
  const [,who,owner,kind,topic=""]=request;
  if (pronoun.test(who) || /^(?:you|i|we|it)$/.test(who)) return;
  const actor=placeOfActor(who);
  const subject=owner==="my" ? "i" : "we", object=subject==="i" ? "me" : "us";
  const words=(s:string):string[]=>s.match(/[\p{L}\p{N}-]+/gu)??[];
  const key=words(topic).filter(w=>!/^(?:an?|the|in|on|at|of|my|our|after|before)$/.test(w));
  const matches=(s:string)=>{
    const terms=words(s);
    // An activity can be shortened to a subject and time. Do not
    // accept a time alone or drop a modifier of the subject.
    return key.every((w,i)=>terms.includes(w) || i>=2 && i===key.length-1 && w.endsWith("ing"));
  };
  const item="(?:an?|"+owner+") "+kind;
  const sentVerb=kind==="text" ? "texted" : kind==="email" ? "emailed" : kind==="message" ? "messaged" : "";
  const answerTo=new RegExp("^"+actor+" ("+noReply+" to|"+noAnswer+"|(?:responded|replied|reacted) to|answered) "+owner+" "+kind+"(.*)$","u");
  const delivery="(?:had |just )?(?:sent|left|mailed|posted|wrote|gave|handed|delivered) (?:"+
    actor+" "+item+"|"+item+" (?:to|for) "+actor+")"+(sentVerb?"|"+sentVerb+" "+actor:"");
  const exchange=new RegExp("^"+subject+" (?:"+delivery+"|(got a reply from "+actor+" to "+owner+" "+kind+"))(?=$| (?:about|regarding) )","u");
  const notSent=new RegExp("\\b"+subject+" (?:actually |really )?"+denied.source);
  const silence=new RegExp("^"+subject+" (?:(?:never heard|heard nothing) back|(?:never got|didn't get|did not get) a (?:reply|response|answer))(?: from "+actor+")?$","u");
  const pronouns=actor.includes(" ") && actor.endsWith("s")?"they":"he|she|they";
  const subjectOfReply=new RegExp("^(?:"+actor+"|"+pronouns+") (.+)$","u");
  const toWriter=new RegExp("^ to "+object+"\\b");
  const detail=(value:string,matter:string,original:string,received:boolean)=>{
    // A different person in the subject of the letter can take over
    // a pronoun. Require the addressee to be stated again in that case.
    if (pronoun.test(value.split(" ",1)[0]) && matter) {
      const at=original.toLowerCase().indexOf(matter);
      if (at<0 || anotherPerson.test(matter) ||
          /\p{Lu}/u.test(original.slice(at,at+matter.length))) return false;
    }
    if (silence.test(value)) return !received;
    const action=subjectOfReply.exec(value)?.[1];
    if (!action) return false;
    if (silent.test(action) || action==="never got back to "+object || action==="didn't get back to "+object) return !received;
    if (action==="apologized to "+object || action==="apologised to "+object) return true;
    const response=/^(?:replied|responded|reacted|answered)(.*)$/.exec(action);
    if (response) return replyDetail.test(response[1].replace(toWriter,""));
    if (addressedElsewhere.test(action)) return false;
    return /^(?:apologi[sz]ed|agreed|declined|refused|promised)(?: |$)/.test(action) ||
      back.test(action) || /^said(?:,? …| (?:she|he|they|yes|no|sorry)\b)/.test(action) ||
      action.startsWith("told "+object+" ") || action==="called "+object+" back";
  };
  return original=>{
    const lines=[...directSentences(original,true,true)];
    if (lines.some(({line})=>uncertain.test(line) || notSent.test(line)) ||
        /["'“‘«「『][\s.?!…]*["'”’»」』]/u.test(original)) return false;
    return lines.some(({line,piece},i)=>{
      const text=placeOfActor(line);
      const answer=answerTo.exec(text);
      if (answer) {
        const rest=answer[2];
        const about=/^ (?:about|regarding) (.+?)(?= (?:with|by|that|saying|asking) |,? …|$)/.exec(rest)?.[0]??"";
        return matches(about) && (silent.test(answer[1].replace(/ to$/,"")) ? rest===about : replyDetail.test(rest.slice(about.length)));
      }
      const [first,response,extra]=text.split(/,? (?:and|but|then|so) /);
      const addressed=exchange.exec(first);
      if (!addressed || extra) return false;
      const matter=first.slice(addressed[0].length);
      if (!matches(matter)) return false;
      const next=lines[i+1];
      const continuation=response ?? (next && next.piece===piece+2 ? placeOfActor(next.line) : "");
      return detail(continuation,matter,original,!!addressed[1]);
    });
  };
}

export function requestedInteraction(ask:string,names:Names):Evidence|undefined {
  if (ask.length>260 || !/\b(?:what|which|when|where|how|why)\b/.test(ask) ||
      /\b(?:and|or) (?:what|where|how|when|why|who|whose|which)\b/.test(ask)) return;
  const answer=reply(ask);
  if (answer) return answer;
  if (/\b(?:call|ring|phone|called|rang|phoned|sent|mailed|posted|wrote|showed|to|from|about)\b/.test(ask)) {
    const contact=phone(ask,names) ?? correspondence(ask,names) ?? authored(ask);
    if (contact) return contact;
  }
  return createdFor(ask,names);
}
