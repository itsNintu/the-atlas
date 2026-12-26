import {eventWord,verbRoot} from "./companion-bindings.ts";
import {dimension,namedKind,shade,travelMode} from "./companion-event-values.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";
import {completedAction,spatialDetail} from "./companion-questions.ts";
import {
  actions,article,type Check,completeReport,disavowed,plainObject,unresolved,unspecified,vagueObject,words,
} from "./companion-event-actions.ts";

// A short report can repeat every word of the question while leaving
// the answer implicit. Look for the extra phrase on the right action,
// with its own subject and setting, before counting matching words.
const unlikely=/\b(?:dream|dreamed|dreamt|imaginary|fiction|script|pretended|almost|nearly|mistake|retract|apparently|guess|rumou?r|claimed|wrong|kidding|uncertain|unsure|correction|actually no|made (?:it|that) up)\b/;
const ambiguous=/\b(?:instead|or|another|other|different|same|either|neither|usual|favorite|favourite|one|ones|no|none|nothing|thing|stuff|there|some|else|whatever)\b/;
const end=/ (?:and|but|then|so|because) /;
const said=(s:string)=>words(s).join(" ");
type Match=(line:string,previous:string,passage:string,continued:string)=>boolean;

function evidence(match:Match,category?:string):Check {
  const check:Check=(lines,passage)=>{
    if (!completeReport(lines,passage) || sensitive.test(passage) || privateReport(lines.join(" ")) ||
        lines.some(s=>unresolved.test(s) || disavowed.test(s) || unlikely.test(s))) return false;
    return lines.filter((s,i)=>{
      const spoken=said(s);
      const first=spoken.split(end,1)[0];
      const next=spoken.slice(first.length);
      return match(first,said(lines[i-1]??""),passage,next.startsWith(" and ")?next.slice(5):"");
    }).length===1;
  };
  check.completeEvent=true;
  check.requiresOriginal=true;
  if (category) check.describes=category;
  return check;
}

function described(value:string,category?:string) {
  const phrase=value.replace(article,"");
  if (!plainObject(phrase) || !phrase || vagueObject.test(value) || unspecified.test(value) || ambiguous.test(phrase) ||
      /\b(?:that|which|the|a|an|he|she|is|was|were|has|had|just|still|first|last|at|on|by|for|after|before|during|while|when|how|what|where|until)\b/.test(phrase)) return false;
  return !category || eventWord(phrase)!==eventWord(category) &&
    !(phrase.includes(" "+category+" ") || phrase.startsWith(category+" "));
}

// Keep the complete time relation. “After leaving the room” can
// describe the speaker's departure, unlike “before I left the room”.
function occasions(frame:string,actor:string) {
  const match=/^(after|before) (i|we) ([a-z]+) (.+)$/.exec(frame);
  if (match && match[2]===actor && completedAction(match[3])) {
    const [,link,,verb,rest]=match;
    const root=verbRoot(verb);
    const alternate=(where:string)=>{
      const part=where.split(" ")[1]??"";
      return where===link+" "+part+" "+rest && part.endsWith("ing") && verbRoot(part)===root;
    };
    return (where:string)=>where===frame || alternate(where);
  }
  return (where:string)=>where===frame;
}

export const sensoryQuestion=/^(?:which|what) [\p{L}-]+ could (?:we|i) (?:see|hear|smell|taste|feel) from (?:the|my|our) (?:[\p{L}-]+ ){1,3}(?:during|on|at) (?:my|our|the) (?:[\p{L}-]+ ){0,3}[\p{L}-]+$/u;

function object(ask:string,q:string):Check|undefined {
  const match=/^(?:what|which) ([\p{L}-]+) (did|could) (i|we) ([a-z]+)(?: (.+))?$/u.exec(q);
  if (!match) return;
  const [,category,aux,actor,verb,tail=""]=match;
  const frame=ask.match(/^((?:before|after|when|while|during|at|on|in) [^,]+), /)?.[1]??"";
  const sensory=aux==="could";
  if (sensory && !sensoryQuestion.test(ask)) return;
  const as=/^((?:up |down |out )?as) (for .+|at .+|during .+)$/.exec(tail);
  const source=/^(from (?:the|my|our) (?:[\p{L}-]+ ){1,3})((?:after|before|during|at|on) .+)$/u.exec(tail);
  if (!as && !source && !(frame && (!tail || /^(?:first|last)$/.test(tail)))) return;
  if (/^(?:name|way|direction|year|month|day|time|price|number|age|color|colour|person|part|kind|type|side)$/.test(category)) return;
  const occasion=occasions(frame,actor);
  return evidence((line,prior)=>{
    // A perception under "could" belongs to a specific vantage
    // point. A question, prediction or proposed trip is no evidence.
    const predicate=actor+" could "+verb+" ";
    const at=(" "+line).indexOf(" "+predicate);
    const events=sensory
      ? at<0 ? [] : [{own:true,before:line.slice(0,at).trim(),rest:line.slice(at+predicate.length)}]
      : actions([line],actor,verb);
    return events.some(({own,before,rest})=>{
      if (!own) return false;
      let item=rest;
      const moved=source && before===source[2];
      if (!frame && before && !moved && before!==as?.[2]) return false;
      const where=moved ? source[1].trim() : as?.[2]??tail;
      if (where) {
        if (item.endsWith(" "+where)) item=item.slice(0,-where.length-1);
        else if (before!==where) return false;
      }
      if (as) {
        if (!item.startsWith(as[1]+" ")) return false;
        item=item.slice(as[1].length+1);
      }
      if (frame && !occasion(before) && !(frame.startsWith("when ") && !before && prior===frame.slice(5))) {
        if (before && !/^(?:i was|we were) .+ when$/.test(before)) return false;
        const start=item.search(/ (?:before|after|when|during|at|on|in) /);
        if (start<1 || !occasion(item.slice(start+1))) return false;
        item=item.slice(0,start);
      }
      if (!described(item,category)) return false;
      const noun=item.replace(article,"");
      if (noun.endsWith(" "+category)) return true;
      return namedKind(category,noun) && (as ? article.test(item) : !!source);
    });
  },category);
}

// “A visitor came into the shop while I was unpacking” and
// “I was unpacking when a visitor came into the shop” describe the
// same episode. A place on the first verb cannot qualify the second.
function subject(q:string):Check|undefined {
  const match=/^(?:what|which) (?:kind|sort|type|species|breed) of ([\p{L}-]+) ([a-z]+) ((?:into|in|on|from|through|at|under|near|over) (?:my|our|the) [\p{L} -]+?) (?:when|while) ((?:i|we) (?:was|were) [a-z]+ing .+)$/u.exec(q);
  if (!match) return;
  const [,category,verb,place,activity]=match;
  const event=" "+verb+" "+place;
  return evidence(line=>{
    const [first,last,more]=line.split(/ while | when /);
    if (more) return false;
    const clause=first===activity ? last : last===activity ? first : "";
    if (!clause?.endsWith(event)) return false;
    const who=clause.slice(0,-event.length);
    return article.test(who) && described(who,category) && namedKind(category,who.replace(article,""));
  },category);
}

function instrument(q:string):Check|undefined {
  const match=/^(?:which|what) ([\p{L}-]+) (?:did )?(i|we) (?:use|used) (?:when|while) (i|we) ((?:finally |just )?[a-z]+ (?:my|our|the) .+)$/u.exec(q);
  if (!match || match[2]!==match[3]) return;
  const [,category,actor,,event]=match;
  const act=actor+" "+event;
  const identifies=(item:string)=>described(item,category) &&
    (item.replace(article,"").endsWith(" "+category) || namedKind(category,item));
  return evidence(line=>{
    const [before,after,other]=line.split(" with ");
    if (before===act && after) return !other && identifies(after);
    const hit=actions([line],actor,"use");
    return hit.some(({own,before,rest})=>own && ["when ","while "].some(link=>{
      const occasion=link+act;
      return before===occasion && identifies(rest) ||
        rest.endsWith(" "+occasion) && identifies(rest.slice(0,-occasion.length-1));
    }));
  },category);
}

// “I left my scarf” and “my left wrist” do not show which way I
// turned. Keep the direction in the same clause as the motion.
const movement=/^(?:what direction|which (?:way|direction)) did (i|we) (turn|head|look|move|run|walk|dive|drive|face|sail|ride|cycle|fly|jump|swim)\b/;
const motion:Record<string,string>={
  run:"ran",dive:"(?:dove|dived)",drive:"drove",ride:"rode",fly:"flew",swim:"swam",
};
const bearing=/^(?:(?:straight|further|directly|quickly|slightly|a little|hard|sharp|sharply|all the way|off|back|to (?:the|my|our)) ){0,3}(?:right|left|(?:(?:north|south)(?:-?(?:east|west))?|east|west)(?:wards?|bound)?|forwards?|backwards?|around|ahead|straight|uphill|downhill|upstream|downstream|upwards?|downwards?|sideways|clockwise|(?:anti|counter)clockwise|home(?:wards?)?)$/;
const heading=/^(?:towards?|away from|in the direction of|back to|up|down|past|through|into|across|along|over|under|onto|to) ((?:an?|the|my|our) .+)$/;
export function lacksBearing(ask:string,passage:string) {
  const match=movement.exec(ask);
  if (!match) return false;
  const [,who,verb]=match;
  const past=motion[verb]??verb+(verb.endsWith("e")?"d":"ed");
  const frame=ask.slice(match[0].length).trim();
  const action=new RegExp("^"+who+" (?:had |finally |then |quickly |slowly ){0,2}"+past+" (.+)$");
  // Keep both the landmark and its enclosing location on the action.
  // “At the corner in town” can also be “In town ... at the corner”.
  const split=frame.search(/ (?:in|on|at|during) /);
  const clauses=passage.toLowerCase().split(/[.!?;]/);
  if (clauses.some(s=>unresolved.test(s) || disavowed.test(s.trim()) || unlikely.test(s) || /\bor\b/.test(s))) return true;
  return clauses.filter(clause=>{
    const line=said(clause).split(end,1)[0];
    const event=during(line,frame) || (split>0 && line.startsWith(frame.slice(split+1)+" ")
      ? during(line.slice(frame.length-split),frame.slice(0,split)) : "");
    const rest=action.exec(event)?.[1];
    if (!rest) return false;
    if (bearing.test(rest)) return true;
    const goal=heading.exec(rest);
    return !!goal && described(goal[1]);
  }).length!==1;
}

// Strip a known occasion in either position, without borrowing a
// place from that occasion or from an activity later in the report.
function during(line:string,scene:string) {
  if (!scene) return line;
  if (line.startsWith(scene+" ")) return line.slice(scene.length+1);
  if (line.endsWith(" "+scene)) return line.slice(0,-scene.length-1);
  return "";
}

function place(q:string):Check|undefined {
  if (movement.test(q)) return evidence(line=>!lacksBearing(q,line));
  // A goal in a time clause belongs on the same visit. A later
  // sentence about completing it cannot qualify an earlier journey.
  const visit=/^where did (i|we) ([a-z]+) ((?:my|our|the) .+?) (when (?:i|we) went to (?:get|have) (?:my|our|the) .+? [a-z]+ed)$/.exec(q);
  if (visit && plainObject(visit[3].replace(article,""))) {
    const [,actor,verb,item,occasion]=visit;
    return evidence(line=>actions([during(line,occasion)],actor,verb).some(({own,before,rest})=>{
      if (!own || before || !rest.startsWith(item+" ")) return false;
      const where=/^(next to|[a-z]+) (.+)$/.exec(rest.slice(item.length+1));
      return !!where && spatialDetail(where[1],where[2],()=>false,true);
    }));
  }
  const ongoing=/^where (was|were) (i|we) ([a-z]+ing) ((?:when|while) .+)$/.exec(q);
  if (ongoing) {
    const [,aux,actor,activity,scene]=ongoing;
    const lead=actor+" "+aux+" "+activity+" ";
    return evidence((line,_,passage)=>{
      const event=during(line,scene);
      const pos=(" "+event).indexOf(" "+lead);
      if (pos<0) return false;
      const phrase=pos===0 ? event.slice(lead.length) : event.endsWith(" "+lead.trim()) ? event.slice(0,pos).trim() : "";
      const where=/^(next to|[a-z]+) (.+)$/.exec(phrase);
      return !!where && !unspecified.test(phrase) && spatialDetail(where[1],where[2],name=>{
        const at=passage.toLowerCase().indexOf(" "+name);
        return at>=0 && /^\p{Lu}/u.test(passage.slice(at+1));
      });
    });
  }
  // "On the case" repeats the question. "On the inside flap of
  // the case" identifies a surface on that particular object.
  const part=/^where (on|in|inside) ((?:my|our|the) .+?) did (i|we) ([a-z]+) ((?:my|our|the) .+?)( (?:after|before|when|during|while) .+)?$/.exec(q);
  if (!part || !plainObject(part[2].replace(article,"")) || !plainObject(part[5].replace(article,""))) return;
  const [,prep,whole,actor,verb,item,occasion]=part;
  return evidence(line=>actions([during(line,occasion?.trim()??"")],actor,verb).some(({own,rest,before})=>{
    if (!own) return false;
    const where=before && rest===item ? before : !before && rest.startsWith(item+" ") ? rest.slice(item.length+1) : "";
    const on=where.replace(/^onto /,"on ").replace(/^(?:inside|into) /,"in ");
    const prefix=(prep==="inside"?"in":prep)+" ";
    const tail=" of "+whole;
    return on.startsWith(prefix) && on.endsWith(tail) && described(on.slice(prefix.length,-tail.length));
  }));
}

// A result can be an attribute placed after the affected object or
// a separate predicate on that object at the specified time.
function result(q:string):Check|undefined {
  const degree=/^how (deep|high|tall|wide|thick|long|heavy|hot|cold|fast|slow|bright|loud) (was|were) ((?:my|our|the) .+?) (when|while) ((?:i|we) .+)$/.exec(q);
  if (degree && plainObject(degree[3].replace(article,""))) {
    const [,attribute,aux,item,link,scene]=degree;
    const start=item+" "+aux+" ";
    return evidence((line,_,__,next)=>{
      const statement=line===scene ? next : during(line,link+" "+scene);
      if (!statement.startsWith(start)) return false;
      const value=statement.slice(start.length).replaceAll("-"," ");
      if (!value.endsWith(" "+attribute) || unspecified.test(value)) return false;
      const measure=value.slice(0,-attribute.length-1);
      return dimension(measure,attribute);
    });
  }
  const attribute=/^(?:what|which) colou?r did (i|we) (?:end up )?([a-z]+) ((?:my|our|the) .+?) ((?:when|while|after|before|during) .+)$/.exec(q);
  const naming=/^what (?:did )?(i|we) (name|named|call|called|title|titled) ((?:the|my|our) [\p{L} -]+? (?:i|we) [a-z]+ (?:at|during|in|for|on) .+)$/u.exec(q);
  const query=attribute??naming;
  if (!query) return;
  const [,actor,verb,target,scene=""]=query;
  const object=target+" ";
  return evidence((line,_,passage)=>{
    const event=during(line,scene).replace(/^(i|we) ended up ([a-z]+ing) /,"$1 $2 ");
    return actions([event],actor,verb).some(({own,before,rest})=>{
      if (!own || before || !rest.startsWith(object)) return false;
      const answer=rest.slice(object.length);
      if (!described(answer) || /\b(?:up|down|out|back|again|today|yesterday|late|alone|together|too|[a-z]+ly)\b/.test(answer)) return false;
      if (!naming) return shade(answer);
      const mark=passage.toLowerCase().indexOf(" "+object+answer);
      return mark>=0 && /^\p{Lu}/u.test(passage.slice(mark+object.length+1));
    });
  });
}

// The maker and the contents belong to the same object. A reference
// to the object alone is insufficient, even from its maker.
function composition(q:string):Check|undefined {
  const request=/^what went (?:in|into) (?:the|my|our) (.+?) (i|we) ([a-z]+) ((?:for|at|during|on) .+)$/.exec(q);
  if (!request || !plainObject(request[1]) || !completedAction(request[3])) return;
  const [,item,actor,verb,scene]=request;
  const start=actor+" "+verb+" ";
  return evidence((line,_,__,next)=>{
    if (!line.startsWith(start)) return false;
    const rest=line.slice(start.length).replace(article,"");
    const object=item+" "+scene;
    const fill=rest===object && /^(?:i |we )?(?:filled|packed|stuffed|topped|mixed|lined) (?:it|them) with (.+)$/.exec(next);
    const contents=fill && !next.startsWith((actor==="i"?"we":"i")+" ") ? fill[1] :
      rest.startsWith(object+" with ") ? rest.slice(object.length+6) : "";
    return !!contents && contents.split(" and ").every(x=>described(x));
  });
}

// Require a means linked to the requested journey or outcome. A
// second actor or an action on a different object cannot supply it.
function method(q:string):Check|undefined {
  const travel=/^how did (i|we) (?:get|travel|go) to ((?:my|our|the) .+?) ((?:when|while|after|before|during) .+)$/.exec(q);
  if (travel && plainObject(travel[2].replace(article,""))) {
    const [,actor,where,scene]=travel;
    return evidence(line=>{
      const event=during(line,scene);
      const trip=/^(i|we) (?:got|went|traveled|travelled) to (.+)$/.exec(event);
      if (!trip || trip[1]!==actor || !trip[2].startsWith(where+" ")) return false;
      const means=trip[2].slice(where.length+1);
      if (means==="on foot") return true;
      const ride=/^(?:(?:by|via) |(?:in|on) (?:the (?:back|rear|seat) of )?(?:my|our|the|an?) )(.+)$/.exec(means);
      return !!ride && described(ride[1]) && travelMode(ride[1]);
    });
  }
  const request=/^how did (i|we) stop ((?:my|our|the) .+?) (?:from )?([a-z]+ing) ((?:during|when|while|after|before) .+)$/.exec(q);
  if (!request || !plainObject(request[2].replace(article,""))) return;
  const [,actor,item,action,setting]=request;
  const occasion=setting.replace(/ that /," the ");
  return evidence((line,prior,_,next)=>{
    const main=during(line,occasion);
    const target=actor+" stopped "+item+" "+action;
    if (main.startsWith(target+" by ")) return /^[a-z]+ing .+/.test(main.slice(target.length+4));
    const cause=during(prior,occasion);
    if (![" kept "," was "," started "].some(link=>cause===item+link+action)) return false;
    if (!/^(?:that|this) stopped (?:it|that)$/.test(next) || !line.startsWith(actor+" ")) return false;
    const [verb,...rest]=words(line).slice(1);
    return (completedAction(verb) || /^(?:tied|hid|hung|stood|sat|drew|lit)$/.test(verb)) && rest.includes("it") && rest.length>=2;
  });
}

export function qualifiedEvent(ask:string,q:string):Check|undefined {
  if (/\b(?:or|and|but|if|instead|without|not|never)\b|n't\b/.test(ask)) return;
  return object(ask,q) ?? subject(q) ?? instrument(q) ?? place(q) ?? result(q) ?? composition(q) ?? method(q);
}
