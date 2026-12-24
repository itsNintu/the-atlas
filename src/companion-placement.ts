import { eventWord, soughtObject } from "./companion-bindings.ts";
import { spatialDetail } from "./companion-questions.ts";

// A question about placing an item needs more than an account of
// receiving it. Bind the speaker, object and a spatial complement in
// one action. Only the preceding clause may supply a missing noun.
const action=/\b(i|we)(?:'d| (?:had|have|once|just|first|finally|also|always|usually|normally|still|now|then|actually|last|accidentally|carefully)){0,2} (put|left|keep|kept|hid|hidden|stored|stashed|placed|tucked|pinned|hung|slipped|stuffed|stuck|wedged|pressed|slid|inserted|fastened|attached|packed|set|laid|dropped|wrote|parked|stowed|buried|locked) /g;
const boundary=/,\s*| (?:while|but|and|or|when|because|although|unless|so|then) /;
const spatial=/ (?:back |up |down |away )?(next to|in|at|on|by|near|under|into|beside|behind|inside|outside|beneath|above|with|underneath|between|among|alongside|against|onto|below|over|across) (.+)$/;
const direction=/ (?:upstairs|downstairs|outside|inside|indoors|outdoors|up top|down below)(?:$| (?:before|after|during|on|in|at|when|last|this|yesterday|today)\b)/;
const condition=/\b(?:if|maybe|perhaps|suppose|think|thought|wish|dream|pretend|whether|where|imagine|wonder|forgot|forget)\b/;
const words=(text:string)=>text.match(/[\p{L}\p{M}]+/gu)??[];
const contains=(text:string,object:string)=>words(text).some(w=>eventWord(w)===object);
function refersTo(prior:string|undefined,item:string|undefined) {
  if (!prior) return false;
  const terms=words(prior.replace(/ (?:and|then|so)$/,""));
  const index=item ? terms.findLastIndex(w=>eventWord(w)===item) : -1;
  if (item && index<0) return false;
  // A different item introduced after the named object makes “it”
  // ambiguous, even when the original object has a distinctive name.
  return !terms.slice(index+1).some(w=>/^(?:and|or|but|another|instead|other|different|with|except)$/.test(w));
}

export function placementEvidence(ask:string) {
  const request=/\bwhere (?:did|do|had) (i|we) (?:put|leave|keep|hide|store|stash|place|tuck|hang|park) /.exec(ask);
  if (!request || /\b(?:and|or) (?:what|when|who|how|why|where|which)\b/.test(ask)) return;
  const target=soughtObject(ask);
  return (lines:readonly string[],passage:string,paraphrase=false)=>{
    // A reader can recognize a different name for the object. When
    // the noun occurs literally it still has to be the one placed.
    const item=target && !(paraphrase && !lines.some(s=>contains(s,target))) ? target : undefined;
    for (const [i,line] of lines.entries()) {
      if (/\b(?:i think|so i thought|i guess|i thought|not sure|i forget|might have|i was wrong)\b/.test(line)) continue;
      for (const match of line.matchAll(action)) {
        const lead=line.slice(0,match.index);
        if (condition.test(lead) || request[1]!==match[1]) continue;
        const tail=line.slice(match.index+match[0].length).split(boundary,1)[0];
        const fixed=/^(?:pinned|stuck|fastened|attached)$/.test(match[2]);
        const where=(fixed && / (to) (.+)$/.exec(tail)) || spatial.exec(tail);
        const point=where ?? direction.exec(tail);
        if (!point) continue;
        const noun=tail.slice(0,point.index);
        if (/\b(?:was|were|i|we|she|he|they|is|will|never|not|without|instead|when|but)\b/.test(noun)) continue;
        if (/^(?:it|them)$/.test(noun)) {
          if (!refersTo(lead.trim() || lines[i-1],item)) continue;
        } else if (item && !contains(noun.split(/ (?:of|about|to|for|from) /,1)[0],item)) continue;
        if (!where) return true;
        const [,prep,place]=where;
        const label=place.split(/ (?:last|this|after|before|during|until|since|for) /,1)[0]
          .replace(/ (?:today|yesterday|tonight)$/,"");
        const named=(s:string)=>{
          const offset=passage.toLowerCase().indexOf(" "+prep+" "+s);
          return offset>=0 && /^\p{Lu}/u.test(passage.slice(offset+prep.length+2));
        };
        if (spatialDetail(prep,label,named,true)) return true;
      }
    }
    return false;
  };
}
