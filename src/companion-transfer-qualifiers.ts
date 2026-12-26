import {actions,article,plainObject,words} from "./companion-event-actions.ts";

// Some handoffs need more than matching a verb and a pair of nouns.
// Keep the entire requested item with the speaker, the other party,
// and the qualifier on this action. These helpers name a candidate
// for the existing participant check. They never generate a reply.
type Exchange={
  kind:"return"|"delivery"|"care"|"role";
  recipient:(line:string)=>string|undefined;
};

function itemMatches(asked:string,actual:string,described=false) {
  if (!article.test(actual) && !/^(?:his|her|their) /.test(actual)) return false;
  if (/^(?:my|our) /.test(asked) && !actual.startsWith(asked.split(" ")[0]+" ")) return false;
  const item=asked.replace(article,"");
  const thing=actual.replace(/^(?:his|her|their) /,"").replace(article,"");
  return item===thing || described && plainObject(thing) && thing.endsWith(" "+item);
}

// “Back” must apply to the item, never to another action or a
// direction of travel. A gift to a person need not be a return.
function returned(q:string):Exchange|undefined {
  const asked=/^who did (i|we) return ((?:the|my|our|an?) .+) to$/.exec(q);
  if (!asked || !plainObject(asked[2].replace(article,""))) return;
  const [,actor,item]=asked;
  return {kind:"return",recipient:(line)=>{
    for (const verb of ["return","give","bring","take","hand"]) {
      for (const {own,rest} of actions([line],actor,verb)) {
        if (!own) continue;
        let clause=rest.split(/ (?:and|after|before|when|then|while|because|so) /,1)[0];
        if (verb!=="return") {
          const back=/^back | back(?= to |$)/.exec(clause);
          if (!back || clause.slice(0,back.index).includes(" to ")) continue;
          clause=clause.replace(back[0],"");
        }
        const [thing,target,extra]=clause.split(" to ");
        if (target && extra===undefined && itemMatches(item,thing)) return target;
        if (verb!=="give" && verb!=="hand" && verb!=="bring") continue;
        const indirect=/^(.+?) ((?:the|my|our|his|her|their|an?) .+)$/.exec(clause);
        if (indirect && itemMatches(item,indirect[2])) return indirect[1];
      }
    }
  }};
}

// The person named in a delivery, and the day it happened, must be
// in the same clause. Buying a cake for someone does not prove delivery.
function brought(q:string):Exchange|undefined {
  const asked=/^who (?:got|received) ((?:the|my|our|an?) .+?) (i|we) brought over (on (?:mon|tues|wednes|thurs|fri|satur|sun)day)$/.exec(q);
  if (!asked || !plainObject(asked[1].replace(article,""))) return;
  const [,item,actor,day]=asked;
  return {kind:"delivery",recipient:(line)=>{
    const report=words(line).join(" ").split(/ (?:and|so|but|because|after|before|while|then) /,1)[0];
    const dated=report.startsWith(day+" ") ? report.slice(day.length+1) :
      report.endsWith(" "+day) ? report.slice(0,-day.length-1) : "";
    const action=/^(i|we) (?:brought|took) (.+?) over to (.+)$/.exec(dated);
    if (action && action[1]===actor && itemMatches(item,action[2],true) &&
        !/\b(?:for|on|at|in|to|with|from)\b/.test(action[3])) return action[3];
  }};
}

// A holiday can set up a period in someone's care. A second date
// attached to the handoff always takes precedence over that departure.
function caretaker(q:string):Exchange|undefined {
  const asked=/^who did (i|we) leave ((?:the|my|our|an?) .+?) with over (?:the )?(spring|summer|autumn|fall|winter)$/.exec(q);
  if (!asked || !plainObject(asked[2].replace(article,""))) return;
  const [,actor,item,season]=asked;
  return {kind:"care",recipient:(line)=>{
    const text=words(line).join(" ");
    const away=/^(i|we) went (?:away|abroad|north|south|east|west) for (?:the )?(\w+) and (.+)$/.exec(text);
    const action=away ? actor+" "+away[3] : text;
    const period=/ (?:over|throughout|during|for) (?:the )?(\w+)$/.exec(action);
    if (away && away[1]!==actor || (period?.[1]??away?.[2])!==season) return;
    const left=/^(i|we) left (?:all )?(.+?) (?:with (.+)|in (.+)'s care)$/.exec(action.slice(0,period?.index));
    if (!left || actor!==left[1] || !itemMatches(item,left[2])) return;
    const person=left[3]??left[4];
    if (!/\b(?:at|on|in|over|for|during|before|after|throughout|since|until|then|later|when|while|and)\b/.test(person)) return person;
  }};
}

// “Which assistant did I give the keys?” requires a distinction
// among assistants. A role in a separate sentence cannot supply it.
function namedRole(q:string,position:(role:string)=>boolean):Exchange|undefined {
  const asked=/^which ([\p{L}-]+) did (i|we) give ((?:my|our|an?|the) .+)$/u.exec(q);
  if (!asked || !position(asked[1]) || !plainObject(asked[3].replace(article,""))) return;
  const [,role,actor,item]=asked;
  return {kind:"role",recipient:(line)=>{
    for (const {own,lead,rest} of actions([line],actor,"give")) {
      if (!own) continue;
      const direct=/^(.+?) to (.+)$/.exec(rest);
      const indirect=/^(.+) ((?:my|our|the|an?) .+)$/.exec(rest);
      if (!direct && !indirect) continue;
      const thing=direct?direct[1]:indirect![2];
      let person=direct?direct[2]:indirect![1];
      if (!itemMatches(item,thing)) continue;
      if (/^(?:him|her|them)$/.test(person)) {
        const introduced=/^(i|we) [^,]+ for (.+) and$/.exec(lead);
        if (!introduced || introduced[1]!==actor || /\b(?:and|or|but|so|for|with)\b/.test(introduced[2])) continue;
        person=introduced[2];
      }
      const parts=/^(?:([\p{L}-]+) )?(?:our|my|the|an?) (?:(?:new|other|young|senior|junior) )?([\p{L}-]+)(?: ([\p{L}-]+))?$/u.exec(person);
      if (parts && parts[2]===role && !!parts[1]!==!!parts[3]) return parts[1]??parts[3];
    }
  }};
}

export function qualifiedExchange(q:string,position:(role:string)=>boolean) {
  return returned(q) ?? brought(q) ?? caretaker(q) ?? namedRole(q,position);
}
