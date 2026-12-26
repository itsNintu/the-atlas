import {eventWord} from "./companion-bindings.ts";
import {completeReport,disavowed,unresolved,unspecified,vagueObject,words,type Check} from "./companion-event-actions.ts";

// An answer must name an actual item. A second actor, occasion or
// action cannot supply a missing object by continuing the clause.
function item(text:string) {
  return text.length>0 && text.length<=100 && /^[\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,11}$/u.test(text) &&
    !unspecified.test(text) && !vagueObject.test(text) && !/^(?:one|some|a few|their|his|hers|herself|myself|ourselves)$/.test(text) &&
    !/\b(?:i|we|he|she|they|you|him|them|it|no|nothing|none|there|one of them|and|but|to|from|at|during|before|after|then|when|because|while|instead|home|gave|brought|traded|returned|left)\b/.test(text);
}

function brought(line:string,actor:string) {
  if (!line.startsWith(actor+" ")) return;
  const action=line.slice(actor.length+1);
  const result=/^(?:brought|took|carried) (?:home (.+)|(.+) home)$/.exec(action);
  return result?.[1]??result?.[2];
}

// "I got home" and "she brought it home" cannot answer what I
// brought. A place can be the origin of one trip and the destination
// of another. Keep the preposition attached to the speaker's action.
function home(ask:string) {
  const q=/^what did (i|we) (?:bring|take|carry) home ((?:from|to) [\p{L}-]+(?: [\p{L}-]+){0,4})$/u.exec(ask);
  if (!q || /\b(?:and|or|when|before|after|while)\b/.test(q[2])) return;
  const [,actor,place]=q;
  const route=" "+place;
  const venue=place.startsWith("from the ") && "at "+place.slice(5);
  return (lines:readonly string[])=>lines.some(line=>{
    if (line.endsWith(route)) {
      const cargo=brought(line.slice(0,-route.length),actor);
      if (cargo && item(cargo)) return true;
    }
    // An immediately preceding visit can give the origin. It cannot
    // supply a destination, or replace one named in the second line.
    if (venue && line===lines[1] && lines[0].startsWith(actor+" ") && lines[0].endsWith(" "+venue) &&
        !/\b(?:after|before|with|and|for|but|while|when|instead)\b/.test(lines[0]) && item(brought(line,actor)??""))
      return true;
    const walk=actor+" ";
    const coming=line.startsWith(walk) && /^(?:came|walked|went|drove|rode) home (.+?) with (.+)$/.exec(line.slice(walk.length));
    return !!coming && coming[1]===place && item(coming[2]);
  });
}

const exchange=/^(?:what|which ([\p{L}-]+)) did (i|we) give ([\p{L}-]+) at the ((?:[\p{L}-]+ ){0,3}(?:swap|exchange|fair|market)),? and (?:what|which(?: ones)?) (?:came home with (me|us)|did (i|we) (?:bring home|(?:get|receive) in return))$/u;

// One explicitly introduced partner can be picked up by a possessive
// in the very next sentence. Mere attendance or a name in a group
// cannot identify the other participant in a trade.
function exchangeDetail(ask:string) {
  const q=exchange.exec(ask);
  if (!q) return;
  const [,category,actor,name,occasion,objectPronoun,returning]=q;
  if (returning && actor!==returning || objectPronoun && (actor==="i")!==(objectPronoun==="me") ||
      /^(?:him|her|them|it|someone|something|away|back|up)$/.test(name)) return;
  const kind=category && eventWord(category);
  const inReturn=ask.endsWith(" in return");
  const contains=(value:string)=>words(value).some(w=>eventWord(w)===kind);
  return (lines:readonly string[])=>{
    // A broad request for "the swap" can refer to a specific
    // swap. A named month must survive even when the event has
    // another word identifying the type of goods exchanged.
    const event=/\bthe ((?:[\p{L}-]+ ){0,4}(?:swap|exchange|fair|market))\b/u.exec(lines[0]);
    if (!event) return false;
    const parts=event[1].split(" ");
    const head=parts.pop()!;
    const qualified=parts.length>0 && (!kind || eventWord(parts.at(-1)!)===kind) &&
      [...parts.slice(0,-1),head].join(" ")===occasion;
    if (event[1]!==occasion && head!==occasion && !qualified) return false;
    const venue="at "+event[0];
    const intro=/^(i|we) (?:went to|arrived at|arrived late for) (.+?) and (?:met|sat beside|sat next to) (?:(?:a (?:man|woman)|someone) (?:named|called) )?([\p{L}-]+)$/u.exec(lines[0]);
    const introduced=lines[0]===actor+" met "+name+" "+venue ||
      !!intro && intro[1]===actor && intro[2]===event[0] && intro[3]===name;
    let line=introduced ? lines[1] : lines[0];
    if (!line || introduced && lines.length!==2) return false;
    if (!introduced) {
      if (line.startsWith(venue+" ") || line.startsWith(venue+", ")) line=line.slice(venue.length).replace(/^,? /,"");
      else if (line.endsWith(" "+venue)) line=line.slice(0,-venue.length-1);
      else return false;
    }
    if (!line.startsWith(actor+" ")) return false;
    const action=line.slice(actor.length+1);
    const trade=/^(?:traded|swapped|exchanged) (.+?) for (.+)$/.exec(action);
    if (trade) {
      if (!introduced && lines.length!==1) return false;
      const other=trade[2].startsWith(name+"'s ") ? trade[2].slice(name.length+3) :
        introduced && /^(?:his|her|their) (.+)$/.exec(trade[2])?.[1];
      return !!other && item(trade[1]) && item(other) && !/\b(?:his|her|their)\b|'s\b/.test(trade[1]) &&
        (!kind || contains(trade[1]) || !!qualified && contains(other));
    }
    if (introduced || !action.startsWith("gave ")) return false;
    const [gift,also,...more]=action.slice(5).split(" and ");
    if (more.length || also && lines.length!==1) return false;
    const sent=gift.startsWith(name+" ") ? gift.slice(name.length+1) :
      gift.endsWith(" to "+name) ? gift.slice(0,-name.length-4) : "";
    const response=also??lines[1]??"";
    const gaveBack=name+" gave "+(actor==="i" ? "me" : "us")+" ";
    const received=inReturn ? response.startsWith(gaveBack) && response.endsWith(" in return") &&
      response.slice(gaveBack.length,-" in return".length) : brought(response,actor);
    return !!received && item(received) && item(sent) && (!kind || contains(sent));
  };
}

export function homeExchange(ask:string):Check|undefined {
  if (ask.length>220) return;
  const pair=exchangeDetail(ask);
  const match=pair??home(ask);
  if (!match) return;
  const check:Check=(lines,passage)=>lines.length>=1 && lines.length<=2 && completeReport(lines,passage) &&
    !lines.some(line=>unresolved.test(line) || disavowed.test(line)) && match(lines);
  if (pair) check.transaction="exchange";
  check.completeEvent=true;
  return check;
}
