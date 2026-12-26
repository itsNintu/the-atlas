import {actions,article,type Check,disavowed,plainObject,startsWithItem,unconfirmedAction,unresolved,unspecified,vagueObject,words} from "./companion-event-actions.ts";
import {spatialDetail} from "./companion-questions.ts";

// An explicit question about a missing detail can repeat every other
// fact in the account. Require the detail on the relevant object or
// action before comparing candidates, even when there's only one.
type Evidence=(line:string,prior:string,passage:string)=>boolean;
const fact=(text:string)=>!!text && !unspecified.test(text) && !vagueObject.test(text) &&
  !/^(?:there|this|that|they|no idea|a mystery|the same|some reason|a reason|one|a few|a while)$/.test(text);
const boundary=/ (?:and|but|when|while|before|after|then|because|so|during) /;
const speculative=(lead:string)=>unconfirmedAction(lead) ||
  /\b(?:(?:heard|claimed|believed|rumou?red|reported)(?: that)?|(?:planned|hoped|meant|intended|tried|failed) to)$/.test(lead);
const determiner=/^(?:this|that|the|an?|my|our|his|her|their) /;

// A sentence can name the same object twice, first to introduce it
// and then to describe it. Inspect both occurrences independently.
function refers(line:string,item:string,match:(before:string,after:string)=>boolean) {
  const source=" "+line+" ",label=" "+item+" ";
  for (let at=source.indexOf(label);at>=0;at=source.indexOf(label,at+item.length+1)) {
    if (match(line.slice(0,at).trimEnd(),line.slice(at+item.length+1))) return true;
  }
  return false;
}

// Carrying a box supplies no contents. Displaying a picture does
// not tell us what it showed. Keep a description on its own object.
const photo=/\b(?:picture|photo|photograph|snapshot)\b/g;
function contents(q:string):Evidence|undefined {
  const ask=/^what was (in|inside|on) (?:this|that|the|an?|my|our) ((?:[\p{L}-]+ ){0,2}?(box|envelope|bag|jar|case|package|parcel|drawer|basket|poster|banner|sign|notice|billboard|placard|picture|photo|photograph|snapshot|painting|sketch|drawing))\b/u.exec(q);
  if (!ask) return;
  const [,prep,name,head]=ask;
  const display=/^(?:poster|banner|sign|notice|billboard|placard)$/.test(head);
  if ((prep==="on")!==display) return;
  const image=/^(?:picture|photo|photograph|snapshot|painting|sketch|drawing)$/.test(head);
  const same=(s:string)=>image ? s.replace(photo,"picture") : s;
  const target=same(name.replace(/^(?:little|tiny|small) /,""));
  const relative=q.slice(ask[0].length).trim();
  const expression=image ? /^(?:showed|depicted|featured|pictured|portrayed|captured|of|was of) (.+)$/ :
    display ? /^(?:read|said|showed|displayed|featured|depicted|had) (.+)$/ :
    /^(?:held|contained|had|was full of|was filled with|of) (.+)$/;
  const states=(tail:string)=>{
    const value=expression.exec(tail)?.[1];
    if (!value || !fact(value) || /^had to /.test(tail)) return false;
    return !image || !/^(?:(?:my|our|its|some) (?:age|wear|damage)|signs of (?:wear|damage|age)|(?:poor|good|low|high) quality|mine|ours|hers|his|theirs)\b/.test(value);
  };
  const introduced=(line:string)=>refers(line,target,(lead,rest)=>
    !/\b(?:and|or|with|another|other)\b/.test(lead) &&
    (!rest || /^(?:at|on|in|during|before|after) (?:the|my|our) [\p{L}-]+(?: [\p{L}-]+)?$/u.test(rest)));
  return (line,prior)=>{
    line=same(line);
    prior=same(prior);
    // Bind “it” only to a single, immediately preceding object.
    const [first,second]=line.split(" and it ");
    if (second && introduced(first) && states(second)) return true;
    if (introduced(prior) && (line.startsWith("it ") && states(line.slice(3)) ||
        !display && !image && fact(/^(?:inside|in it) (?:was|were|i found) (.+)$/.exec(line)?.[1]??""))) return true;
    return refers(line,target,(before,tail)=>{
      if (relative && (tail+" ").startsWith(relative+" ")) tail=tail.slice(relative.length+1);
      if (states(tail)) {
        // "The sign beside the photo showed ..." describes the sign.
        if (image && !tail.startsWith("of ") && !/^(?:the|my|our|an?|that|this)(?: [\p{L}-]+){0,2}$/u.test(before)) return false;
        return !speculative(before.replace(/ (?:the|an?|my|our)$/,""));
      }
      const lead=before.replace(/ (?:little|small|tiny)$/,"");
      const placement=/(?:^| )(on|in|inside)(?: (?:the|an?|my|our|this|that))?$/.exec(lead);
      if (!placement || (placement[1]==="on")!==display) return false;
      if (fact(/^(?:was|were|there was|there were|i found|we found|i saw|we saw) (.+)$/.exec(tail)?.[1]??"")) return true;
      if (tail && !startsWithItem(target+" "+tail,target)) return false;
      const text=lead.slice(0,placement.index).split(boundary).at(-1)!;
      const action=image ? /\b(?:saw|could see|spotted|noticed|there was|there were) (.+)$/.exec(text) :
        /\b(?:found|saw|put|left|hid|kept|printed|painted|wrote|drew|there was|there were) (.+)$/.exec(text);
      if (action && speculative(text.slice(0,action.index).trimEnd())) return false;
      if (action && image) return fact(action[1]);
      const item=action?.[1] ?? /^(.+) (?:was|were|lay|sat|hung)$/.exec(text)?.[1];
      return !!item && fact(item) && determiner.test(item);
    });
  };
}

function cause(q:string):Evidence|undefined {
  const damage=/^what made (?:the|a) (hole|tear|dent|stain|scratch|mark|crack) in (.+)$/.exec(q);
  const ask=damage ?? /^what caused (?:the|my|our) (.+)$/.exec(q);
  if (!ask) return;
  const subject=(s:string)=>s.split(boundary,1)[0].split(/ (?:in|at|on|with|from|to|i|we) /,1)[0];
  const effect=subject(ask[1]),object=damage && subject(damage[2]);
  if (!plainObject(effect) || object && !plainObject(object)) return;
  const event=effect+(object?" in "+object:"");
  return line=>refers(line,event,(lead,tail)=>{
    const active=/^(.+) (?:caused|made|triggered|started|led to|left|created|resulted in) (?:the|my|our|an?)$/.exec(lead) ??
      /\b(?:i|we) (?:saw|watched) (.+) (?:cause|make|trigger|start|create) (?:the|my|our|an?)$/.exec(lead);
    if (active && (!tail || startsWithItem(event+" "+tail,event) || /^(?:i|we) /.test(tail))) {
      return fact(active[1]) && !speculative(active[1]) && !/\b(?:what|who|which|that|it|this)$/.test(active[1]);
    }
    return fact(/^(?:(?:was |is )?(?:caused|made|triggered) by|(?:was )?due to|came from|resulted from|happened because) (.+)$/.exec(tail)?.[1]??"");
  });
}

function purpose(q:string):Evidence|undefined {
  const ask=/^what did (i|we) need (?:the|my|our|an?) (.+?) for(?: |$)/.exec(q);
  if (!ask || !plainObject(ask[2])) return;
  return line=>{
    const use=/\b(i|we) (?:needed|used|had to [a-z]+) (.+)$/.exec(line);
    if (!use || use[1]!==ask[1] || speculative(line.slice(0,use.index).trimEnd())) return false;
    const rest=use[2].replace(article,"");
    if (!startsWithItem(rest,ask[2])) return false;
    const reason=/^ (?:to (?!the |an? |my |our |his |her |their )|for |so |because |in order to )(.+)$/.exec(rest.slice(ask[2].length))?.[1];
    return !!reason && fact(reason) && !/^(?:a while|(?:a|a few|the|\d+) (?:days?|weeks?|minutes?|hours?|nights?))\b/.test(reason);
  };
}

// “I baked all afternoon” supplies a duration. “I baked a tray of
// rolls” supplies an object. Keep the entire noun phrase on one action.
function namedItem(text:string) {
  if (!fact(text) || /^(?:at|in|on|for|to|by|with|from|no|it|them|there|all|before|after)\b/.test(text) ||
      /\b(?:again|instead|alone|things?|stuff|hours?|minutes?|days?|morning|afternoon|evening|night|today|yesterday|quickly|slowly|carefully|briefly)$/.test(text)) return false;
  const noun=text.replace(article,"").replace(/^some /,"");
  const parts=noun.split(" of ");
  return parts.length<=2 && parts.every(part=>plainObject(part) && !/\b(?:but|as|for|on|off|by|at|the|an?|not|nothing)\b/.test(part)) &&
    !/^(?:some|more|one|two|a few|several|a lot|once|twice|another)$/.test(noun);
}

// A question can already name both the purpose and its subject. A
// separate action involving that subject is insufficient. “Use to”
// questions can also describe a habit and are handled independently.
function means(q:string):Evidence|undefined {
  const ask=/^what did (i|we) (bake|cook|make|build|construct|design|create|sew|knit|draw|paint|write|use|remove|take) (.+)$/.exec(q);
  if (!ask) return;
  const [,actor,verb,rest]=ask;
  const role=verb==="use" && /^(?:as|for) ((?:[a-z-]+ ){1,2}(?:on|in) (?:the|my|our|an?) )(.+)$/.exec(rest);
  const removal=/^(?:remove|take)$/.test(verb) && /^from ((?:the|my|our|an?) .+?) (?:in order )?to (.+)$/.exec(rest);
  const goal=/^(?:in order )?to ([a-z]+) ((?:the|my|our|an?) (.+))$/.exec(rest.split(boundary,1)[0]);
  let links:string[],source:string|undefined;
  if (role) {
    const item=role[2].split(/ (?:i|we|that|which|when|after|before) /,1)[0];
    if (!plainObject(item)) return;
    const label=role[1]+item;
    links=["for "+label,"as "+label];
  } else if (removal) {
    source=removal[1];
    if (!plainObject(source.replace(article,""))) return;
    links=["to "+removal[2]];
  } else {
    if (!goal || /^(?:use|remove|take)$/.test(verb) || !plainObject(goal[3])) return;
    links=["to "+goal[1]+" "+goal[2]];
  }
  return line=>{
    line=line.replace(/\bin order to /g,"to ");
    const verbs=source ? ["remove","take"] : [verb];
    for (const action of verbs) {
      for (const {own,before,lead,rest} of actions([line],actor,action)) {
        if (!own || line.startsWith(lead+" using ")) continue;
        let item=rest;
        if (source) {
          const part=/^(.+?) (?:from|off|out of) (.+)$/.exec(rest);
          if (!part || !startsWithItem(part[2],source)) continue;
          item=part[1]+part[2].slice(source.length);
        }
        for (const link of links) {
          if (before===link && !/\b(?:and|but)\b/.test(lead) && namedItem(item.split(boundary,1)[0])) return true;
          const at=item.indexOf(" "+link);
          if (at>0 && startsWithItem(item.slice(at+1),link) && namedItem(item.slice(0,at))) return true;
        }
      }
    }
    // “We tested the kiln by making a bowl” reverses the two actions.
    if (!goal || source || role) return false;
    const prefix=goal[2]+" by "+(verb==="knit"?"knitt":verb.replace(/e$/,""))+"ing ";
    return actions([line],actor,goal[1]).some(({own,rest})=>own && rest.startsWith(prefix) &&
      namedItem(rest.slice(prefix.length).split(boundary,1)[0]));
  };
}

// First-person placement has an independent action and location
// check. For a named actor, keep the place on their action instead
// of accepting a location mentioned by a bystander.
function destination(q:string):Evidence|undefined {
  const ask=/^where did ((?:the |my |our )?[\p{L}-]+) (travel|keep|write|turn in)(?: (.+))?$/u.exec(q);
  if (!ask || /^(?:i|we|you|he|she|they|it)$/.test(ask[1])) return;
  const [,actor,verb,tail=""]=ask;
  const object=tail.split(/ (?:before|after|when|while|during|that|i|we|i'd|we'd|at|on|for) /,1)[0];
  const item=object.replace(determiner,"");
  const owner=/^(?:my|our|his|her|their) /;
  if (verb!=="travel" && (!determiner.test(object) || !plainObject(item))) return;
  const action=verb==="travel" ? /^(?:travelled|traveled|went|flew|drove|took a trip|went on a work trip) / :
    verb==="keep" ? /^(?:kept|hid|stored|stashed|put|left) / : verb==="write" ? /^(?:wrote|scribbled|jotted) / :
    /^(?:(?:found|spotted|picked up) (?:it|them)\b.*? and )?(?:turned in|handed in|handed|gave|returned) /;
  return (line,prior,passage)=>refers(line,actor,(before,after)=>{
    if (speculative(before)) return false;
    const event=action.exec(after);
    let rest=event && after.slice(event[0].length);
    if (!rest) {
      // A message on an item returned by the borrower can specify
      // the writing surface without repeating a subject and verb.
      if (verb!=="write" || !/\blent$/.test(before) || !after.includes(" came back ")) return false;
      const message=/\bwith (.+?) written (.+)$/.exec(after);
      if (!message || message[1].replace(article,"")!==item) return false;
      rest=message[2];
    } else if (verb==="travel") {
      if (tail.startsWith("for work")) {
        rest=rest.replace(/^for work /,"");
        if (/^to work\b/.test(rest)) return false;
      }
    } else {
      if (object!==tail && rest.startsWith(tail+" ")) rest=object+rest.slice(tail.length);
      const noun=rest.replace(determiner,"");
      if (startsWithItem(noun,item)) {
        if (owner.test(object) && (owner.test(rest) || /^(?:my|our) /.test(object)) &&
            !rest.startsWith(object+" ")) return false;
        rest=noun.slice(item.length).trimStart();
      } else if (/^(?:it|them) /.test(noun) && refers(prior,item,(_,s)=>!s ||
          !/\b(?:and|or|with|another|other)\b/.test(s) && startsWithItem(item+" "+s,item))) {
        rest=noun.slice(noun.indexOf(" ")+1);
      } else return false;
      // “To a clerk” names a recipient. “To a clerk at the counter”
      // supplies a place. The next action cannot supply either one.
      if (verb==="turn in") rest=rest.replace(/^(?:in |to (?:me|us|(?:a|an|the) [\p{L}-]+) )(?=(?:at|in|on|near|by|behind) )/u,"");
    }
    const place=/^(next to|[a-z]+) (.+)$/.exec(rest.split(boundary,1)[0]);
    if (!place || place[1]==="to" && verb!=="travel") return false;
    const prep=place[1],target=place[2].split(/ (?:for|until) /,1)[0];
    if (!fact(target) || (q+" ").includes(" "+prep+" "+target+" ")) return false;
    // A writing surface can be a material with no determiner.
    if (verb==="write" && prep==="on" && /^(?:[\p{L}-]+ )?(?:paper|cardboard|parchment|canvas|glass|wood)$/u.test(target)) return true;
    const named=(s:string)=>{
      const offset=passage.toLowerCase().indexOf(" "+prep+" "+s);
      return offset>=0 && /^\p{Lu}/u.test(passage.slice(offset+prep.length+2));
    };
    // “Her jacket” has a determiner. “With her” is just a pronoun.
    return spatialDetail(prep,target.replace(/^her /,"the "),named,true);
  });
}

export function eventAnswer(q:string):Check|undefined {
  const accepts=contents(q) ?? cause(q) ?? purpose(q) ?? means(q) ?? destination(q);
  if (!accepts) return;
  return (lines,passage)=>lines.some((text,i)=>{
    if (unresolved.test(text) || disavowed.test(lines[i+1]??"")) return false;
    const prior=lines[i-1]??"";
    return accepts(words(text).join(" "),unresolved.test(prior)?"":words(prior).join(" "),passage);
  });
}
