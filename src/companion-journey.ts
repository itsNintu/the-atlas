import {relation} from "./companion-bindings.ts";
import {directStatements} from "./companion-cues.ts";
import {spatialDetail} from "./companion-questions.ts";

// A correction can identify another setting. A change of color, date
// or the location of a separate action need not qualify the destination.
const area="(?:city|town|village|neighbou?rhood|county|region|province|state|country|district|place|location|part of (?:the )?(?:town|city))";
const moved="(?:in|at) (?:(?:another|the (?:other|next)|(?:an?|the) (?:[a-z]+ly )?different) (?:[a-z-]+ )?"+area+"|the "+area+" next door)";
const correction=/^(?:actually,? (?:it|that|this) was|(?:it|that|this) was (?:really|actually)) (the [a-z-]+)$/;
const other=/^(?:(?:it|this|that) was (?:a different|the other) one|actually,? i went to the other one)$/;

// Check the whole complement. “With my sister” names a companion,
// “with my sister's camera” and “with a photo of my sister” do not.
const role=(word:string)=>relation.test(word) || /^(?:family|people|(?:teacher|manager|classmate|group|person|travell?er|spouse|(?:girl|boy)friend)s?|coach(?:es)?)$/.test(word);
function traveler(phrase:string,original:string) {
  const who=phrase.replace(/ of mine$/,"").replace(/^(?:a (?:[a-z]+ )?(?:group|couple)|two|three|some) of /,"");
  if (/^(?:he|she|they|him|her|them|you|someone|somebody|(?:a|my|our|the) (?:(?:tour|family|local) )?guide)$/.test(who)) return true;
  const words=who.split(" ");
  if (words.length>5 || /,|'s\b|s'(?= |$)|\b(?:of|about|no|nobody|none|later|next|if|when|with)\b/.test(who)) return false;
  if (role(words.at(-1)!)) return true;
  const name=words.length>1 && role(words.at(-2)!) ? words.at(-1)! : who;
  const start=original.toLowerCase().indexOf(" "+who);
  const end=start+1+who.length;
  return start>=0 && /^\p{Lu}[\p{L}\p{M}'-]+(?: \p{Lu}[\p{L}\p{M}'-]+)?$/u.test(original.slice(end-name.length,end));
}

// Only an explicit change of traveler can displace an ordinary
// personal trip. A solo trip also rules out a stated companion.
const journeyNoun="(?:trip|visit|journey|ride|flight|voyage|walk|hike)";
export const journeyTitle=new RegExp("^(?:(?:do|can|could|would) you )?(?:tell me about|remind me of|remember|recall) "+
  "((?:my|our) (?:[a-z-]+ ){0,3}"+journeyNoun+")$");
const action="(?:went|visited|travell?ed|walked|hiked|rode|flew|sailed)";
const instead=new RegExp("^(?:(?:it|this|that) was (?!me |us ).+ who|.+ was the one who) "+action+"$| "+action+" instead$");
const alone=new RegExp(" "+action+" alone$");
const belongs=new RegExp("^(?:it|that|this) was (?:her|his|their|(?:my|our) [\\p{L}-]+'s) (?:solo )?"+journeyNoun+"$","u");
const correctedTrip=new RegExp("^(.+?) (?:made|did|took) (?:that|the|my|our) (?:first |last )?(?:(family|group) )?"+journeyNoun+"(?: instead)?$");
const joined=new RegExp("^(.+?) (?:had )?(?:(?:came|went|visited),? (?:too|along(?: too)?|with me)|(?:was|were) (?:there )?with me|"+
  "(?:joined|accompanied) me(?: (?:for|on) the "+journeyNoun+")?)$");
const group=new RegExp("^(?:we(?: all)?|.+ and i|\\w+ of us) (?:"+action+"|came|took the "+journeyNoun+") (?:together|as a group)$");
const denial=new RegExp("^(?:i (?:had company|was accompanied by|(?:wasn't|was not|didn't go|did not go) alone)|"+
  "it (?:was a (?:family|group)|(?:wasn't|was not) a solo) "+journeyNoun+")\\b");
const company=new RegExp("^i (?:"+action+"|was) with (.+)$");
function conflicts(clause:string,original:string,solo:boolean) {
  const line=clause.replace(/\b(?:actually|really),? /,"");
  if (!/^(?:i|we) /.test(line) && (instead.test(line) || belongs.test(line) || line!==clause && alone.test(line))) return true;
  if (line!==clause || line.endsWith(" instead")) {
    const trip=correctedTrip.exec(line);
    if (trip && (solo && trip[2] || traveler(trip[1],original))) return true;
  }
  if (!solo) return false;
  if (denial.test(line) || group.test(line)) return true;
  const person=joined.exec(line) ?? company.exec(line) ??
    /^(?:i )?(?:brought|took) (.+?)(?: along| with me)?$/.exec(line);
  return !!person && traveler(person[1],original);
}

// Only the short, validated setting and journey in a paired “there”
// request enter these expressions. Keep the full destination attached
// to the traveler's own action before considering further details.
export function locatedReport(prep:string,venue:string,journey?:string) {
  const context=prep+" "+venue.replace(/^the /,"(?:the|an?) ");
  const elsewhere=new RegExp("\\b(?:"+context+"|(?:it|that|this|"+venue+") was(?: actually| the one)?|i meant the one) "+moved+"\\b");
  const solo=!!journey?.includes(" solo ");
  const trip=journey ? new RegExp("^"+(journey.startsWith("my ")?"i":"we")+" (?:took|made|went on|started|began|finished|completed|enjoyed) "+
    journey+" "+prep+" "+venue+"(?=$| (?:on|in|at|by|with|after|before|during|and|last|yesterday)\\b)") : undefined;
  return (passage:string)=>{
    const original=passage.normalize("NFKC").replace(/[‘’]/g,"'").replace(/\s+/g," ");
    let matched=!trip;
    for(const line of directStatements(passage,true,true)) {
      const change=correction.exec(line);
      if (elsewhere.test(line) || other.test(line) || change && change[1]!==venue && spatialDetail("at",change[1],()=>false)) return false;
      if (!trip) continue;
      const claim=trip.exec(line);
      if (claim) {
        matched=true;
        const tail=line.slice(claim[0].length).split(/ (?:and|after|before|during|because) /,1)[0];
        const who=/ with (.+?)(?:,| (?:at|on|in|by|for|last|that|yesterday|from)\b|$)/.exec(tail);
        if (solo && who && traveler(who[1],original)) return false;
      }
      // “My sister and I went together” has a joint subject. Check
      // that clause intact before looking for a second action.
      const rest=claim ? / and (.+)$/.exec(line)?.[1] : line;
      if (rest && (conflicts(rest,original,solo) ||
          rest.split(/,? and /).slice(1).some(part=>conflicts(part,original,solo)))) return false;
    }
    return matched;
  };
}
