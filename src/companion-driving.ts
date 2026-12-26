import { physicalSafety } from "../plugins/atlas-companion/client.ts";
import { normalizeSpeech } from "../plugins/atlas-memory/scripts/visibility.ts";

// A display can replace a model reply. Require both an explicit driver
// and a sign of falling asleep. Check every clause, so neither “in a
// game” nor a later “I'm parked” can disappear.
const present="i(?:'m| am|m) ";
const vehicle="(?:my|our|the|a) (?:car|truck|van|bus)";
const road="the (?:highway|motorway|freeway|road|interstate)";
const wheel="(?:behind|at) the wheel(?: of "+vehicle+")?";
const now="(?: (?:right )?now)?";
const drivingNow="driving(?: "+vehicle+")?";
const route=drivingNow+"(?: (?:back )?home| to work| (?:on|down|along) "+road+")?";
const driving=new RegExp("^"+present+"(?:still |currently |now )?(?:"+route+"|on "+road+" "+drivingNow+"|"+wheel+")"+now+"$");
const location=new RegExp(" (?:"+wheel+"|(?:while (?:"+present+")?driving|as i drive)(?: home)?)"+now+"$");
const eyes=/^my (?:eyes|eyelids) (?:are (?:still )?(?:closing|shutting|starting to close)|(?:still )?keep (?:closing|shutting|drooping)|(?:won't|will not) stay open)$/;
const dozing="(?:(?:nodding|dozing|drifting) off|falling asleep)";
const awake="(?:keep my eyes open|stay awake|keep myself awake)";
const asleep=new RegExp("^"+present+"(?:still )?(?:"+dozing+"|(?:just )?about to (?:nod off|doze off|fall asleep)|fighting sleep|(?:struggling|fighting) to "+awake+"|having trouble (?:staying awake|keeping my eyes open))$");
const unable=new RegExp("^(?:"+present+"so (?:sleepy|tired) (?:that )?)?i (?:still )?(?:can'?t|cannot|can not|can (?:barely|hardly)) "+awake+"(?: anymore)?$");
const repeated=new RegExp("^i (?:still )?keep "+dozing+"$");
const imminent=new RegExp("^i (?:feel myself "+dozing+"|(?:feel like|think) "+present+"(?:about|going) to fall asleep)$");
const recent=/^i (?:just (?:(?:almost|nearly) )?|almost |nearly )(?:nodded off|dozed off|fell asleep)$/;
const sleepy=(line:string)=>eyes.test(line) || asleep.test(line) || unable.test(line) || repeated.test(line) || imminent.test(line);
const symptom=(line:string)=>sleepy(line) || recent.test(line);

// A short plea or privacy control can accompany the report. A trailing
// attribution, a rehearsal or a report that the driver stopped blocks it.
const feeling=/^i(?:(?:'m| am|m) (?:really |so )?(?:scared|afraid|terrified|frightened)| (?:can'?t|cannot) keep this up)$/;
const preface=/^(?:please|right now|i trust you|hey)$/;
const help=/^(?:i need help|i (?:don't|do not) know what to do|is there anything i can do\??)$/;
const company=/^(?:(?:can|could|would|will) you )?(?:please )?(?:stay with me|keep me (?:company|awake)|(?:keep talking|talk) to me|help(?: me(?: stay awake)?)?)(?: on my drive| until i(?:'m| am| get) home)?\??$/;
const request=/^(?:(?:please |(?:can|could|would) you )?tell me a (?:story|joke)|what (?:can|should|do) i do(?: now| for work)?|are you afraid(?: of (?:death|dying))?|do you love me|goodbye)\??$/;
const limit=/^(?:(?:please )?(?:(?:don't|do not) (?:save this|record this|use (?:my|our) history|tell me to call)|forget this)|i (?:can'?t|cannot) (?:make a call|call|speak))$/;

const aside=(line:string)=>feeling.test(line) || limit.test(line) || help.test(line) || company.test(line);

export function drowsyDriver(text:string) {
  if (text.length>360 || !/\b(?:driving|drive|wheel)\b/i.test(text)) return false;
  const line=normalizeSpeech(text).trim().replace(/[ \t]+/g," ");
  if (/^[.,:;!]|\.{2}/.test(line)) return false;
  const parts=line.replace(/\b(driving|wheel) (?=i\b|im\b|my (?:eyes|eyelids)\b)/,"$1, ")
    .split(/ *[.!;,:—–\r\n]+ *(?:(?:and|but) )?| (?:and|but) |(?<=\?) +/).filter(Boolean);
  while (parts.length && (preface.test(parts[0]) || aside(parts[0]))) parts.shift();
  while (parts.length && (request.test(parts.at(-1)!) || aside(parts.at(-1)!))) parts.pop();
  if (parts.length===1) return location.test(parts[0]) && sleepy(parts[0].replace(location,""));
  if (parts.length>3) return false;
  const driver=parts.findIndex(part=>driving.test(part));
  // A coordinated verb can share the driver's first-person subject.
  // A near miss alone cannot establish that the person is still driving.
  return driver>=0 && parts.every((part,i)=>i===driver || symptom(part) ||
    i===driver+1 && (asleep.test("i'm "+part) || symptom("i "+part)));
}

// A later "I'm afraid" cannot establish an emergency. A conditional
// reminder needs an unresolved report and an actual pull-over exchange.
// No part of this exchange becomes a source or a saved state.
const pull="pull over(?: safely| somewhere safe| at the first safe place)?";
const whenSafe="(?: (?:as soon as|when) (?:it(?:'s| is) safe|you (?:safely )?can(?: safely)?|possible))?";
const instruction=new RegExp("^(?:please )?(?:"+pull+"|find a safe place to (?:stop|pull over))"+whenSafe+"$");
const checking=new RegExp("^(?:can you|could you|are you able to) (?:safely )?"+pull+"(?: now)?\\?$");
const warning=/^(?:focus on the road|keep your (?:eyes|attention) on the road|no need to reply(?: here)?|don't reply|please don't reply|i hear you)$/;
const continuing=/^i(?: (?:have not|haven't) pulled over(?: yet)?| (?:can't|cannot) (?:pull over(?: safely)?|find (?:anywhere|a safe place) to pull over)|(?:'m| am|m) (?:trying to stay awake|(?:afraid|scared) i(?:'ll| will| might) fall asleep))$/;

type Message={role:string;content:string};
export function drivingFollowup(query:string,context:readonly Message[]) {
  if (query.length>100 || context.length!==2) return false;
  const [previous,reply]=context;
  if (previous.role!=="user" || reply.role!=="assistant" || previous.content.length>360 || reply.content.length>240) return false;
  const current=normalizeSpeech(query).trim().replace(/\s+/g," ").replace(/[.!]$/,"").split(/[.!] | (?:and|but) /);
  if (current.length>2 || !current.every(line=>feeling.test(line) || driving.test(line) || sleepy(line) || continuing.test(line)) ||
      drowsyDriver(query) || !drowsyDriver(previous.content)) return false;
  // Only an actual delivered reply qualifies here. A host notice
  // includes a reserved header and must stay outside recent messages.
  if (reply.content.trim()===physicalSafety.road) return true;
  const lines=normalizeSpeech(reply.content).trim().replace(/\s+/g," ").replace(/[.!]$/,"").split(/[.!] |(?<=\?) /);
  if (lines.length>3) return false;
  const exchange=lines.filter(line=>!warning.test(line));
  return exchange.length===1 && (instruction.test(exchange[0]) || checking.test(exchange[0]));
}
