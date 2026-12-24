import {askedOwner,eventBinding,eventWord,eventWords,followupActor,requestedExchange,verbRoot} from "./companion-bindings.ts";
import {directSentences} from "./companion-cues.ts";
import {personalInquiry} from "./companion-inquiry.ts";
import {consistentIncident,followupDetail,newAdvice} from "./companion-constraints.ts";
import {incidentTime} from "./companion-incident-time.ts";
import {linkVocabulary,specificAnswer} from "./companion-links.ts";
import {pastAction} from "./companion-questions.ts";

const recall=/^(?:(?:do you|i|we) )?(?:remember|recall) /;
const association=/\breminds? me of something\b/;
const uncertain=/\b(?:either|or|if|would|should|will|might|can|could|suppose|imagine|perhaps|maybe|rather|instead|else|without|not|never|both|each|between|another|almost|suspect|assumed|lied|pretended|wished|tried to|but)\b|n't\b/;
const boundary=/^(?:at|near|in|by|on|after|before|during|outside|inside|from|to|for|with|up|over|under|of|and|when|where|the|my|our|that|who|was|were|had|i|we|he|she|they|it)$/;
const has=(s:string,phrase:string)=>(" "+s+" ").includes(" "+phrase+" ");
const past=(w:string)=>pastAction.test(w) || /^(?:found|met|saw|had|was|were)$/.test(w);

// Keep modifiers with their noun and an explicit owner with the object.
// A second object elsewhere in the account cannot supply its description.
function descriptions(scene:string,names:Set<string>) {
  const words=scene.split(" ");
  return words.flatMap((word,i)=>{
    if (!/^(?:my|our|the|an?)$/.test(word)) return [];
    let j=i+1;
    while (j<words.length && !boundary.test(words[j]) &&
        (j===i+1 || !names.has(words[j]) && !(/(?:ing|ed)$/.test(words[j]) && boundary.test(words[j+1])))) j++;
    const start=/^(?:my|our)$/.test(word) ? i : i+1;
    return j===i+1 ? [] : [words.slice(start,j).join(" ")];
  });
}

// A short declarative subject can introduce an answer, but a bystander
// or second named object would leave the referent in doubt.
const subject=/^(?:(?:the|an?|my|our) (?:[\p{L}-]+ ){0,2})?[\p{L}-]+$/u;
const shift=/\b(?:and|while|because|after|before|instead|about|said|thought|heard|think|know)\b/;
const starts=(line:string,verb:string)=>{
  const at=(line+" ").indexOf(" "+verb+" ");
  const prefix=line.slice(0,at);
  return at>0 && subject.test(prefix) && !shift.test(prefix);
};

// An explicit condition applies to the association itself. The owner
// might use the same object in different states on the same day.
function continued(ask:string,topic:string[],condition:string) {
  if (/^what (?:is|was) it$/.test(ask)) {
    const state=/^ when (?:it's|it (?:is|was)|they (?:are|were)) ([\p{L}-]+) (inside|outside)$/u.exec(condition);
    if (condition && !state) return;
    return (s:string)=>{
      const m=/\b([\p{L}]+) reminds? me of .+/u.exec(s);
      if (!m) return false;
      if (!state) return /^(?:it|that|this)$/.test(m[1]) || topic.includes(m[1]);
      const before=s.slice(0,m.index);
      return state[2]===m[1] && (has(before,state[1]) ||
        state[1]==="wet" && /\b(?:water|rain|moisture)\b/.test(before) ||
        state[1]==="bright" && /\b(?:sun|sunlight|daylight)\b/.test(before));
    };
  }
  // A transformation can answer a shape question. The same verb
  // alone is insufficient for a question about material or colour.
  const changes=/^(?:what|which) (?:shape|form) (?:had|was|were) (it|they) (?:been )?(\w+) (into|in)$/.exec(ask);
  if (changes) {
    const [,object,verb,prep]=changes;
    const pattern=new RegExp("\\b"+object+" (?:(?:had been|was|were) )?"+verb+" "+prep+" (?!something|anything).+");
    return (s:string)=>pattern.test(s);
  }
  const field=/^what (\w+) (?:was|were) (it|they)$/.exec(ask);
  if (field) return (s:string)=>eventWords(s).has(eventWord(field[1])) &&
    (s.startsWith(field[2]+" ") || topic.some(w=>has(s,w)));
  const returned=/^who (\w+ (?:it|them)(?: back)?)$/.exec(ask);
  if (returned) return (s:string)=>starts(s,returned[1]);
  const action=/^what did (i|we) (\w+)$/.exec(ask);
  if (action) return (s:string)=>[...s.matchAll(/\b(i|we) (\w+) (?:the|an?|our|my|it|them)\b/g)]
    .some(m=>m[1]===action[1] && verbRoot(m[2])===verbRoot(action[2]));
  const event=/^what (\w+) (?:(up|off|out) (?:(down|up) )?)?(in|into|on|down|through) the ([\p{L}-]+)(?: at the (first|last) ([\p{L}-]+))?$/u.exec(ask);
  if (event && pastAction.test(event[1])) {
    const [,verb,particle,direction,prep,place,order,signal]=event;
    if (!particle && !order) return (s:string)=>starts(s,verb+" "+prep+" the "+place);
    if (!particle) return;
    // The particle can belong to a different verb. Require the setting
    // and any stated order. This case always needs the reader.
    const where=new RegExp("\\b"+prep+" (?:the )?(?:[\\p{L}-]+ ){0,2}"+place+"\\b","u");
    const sound="(?:bang|boom|burst|blast|explosion)";
    const cue=order && new RegExp("\\b"+order+" "+(new RegExp("^"+sound+"$").test(signal) ? sound : signal)+"\\b","u");
    return (s:string)=>(has(s,verb+" "+particle) || verb==="went" && particle==="off" && has(s,"set off")) &&
      where.test(s) && (!cue || cue.test(s)) && (!direction || has(s,direction) || has(s,direction==="up" ? "above" : "below"));
  }
}

// The opening introduces a familiar object, a named maker, or one
// outing. A literal continuation must state both ends of that link.
function introduced(scene:string,names:Set<string>,phrases:string[],ask:string,reminder:boolean) {
  const joint=/^([\p{L}]+) and i were (?:at|in|on|by|up) the /u.exec(scene)?.[1];
  if (joint) {
    const together=new RegExp("^"+joint+" and i (?:visited|went to|reached|were (?:in|at|on|by)|walked through) (?:the )?");
    const beside=new RegExp("^i [\\p{L}]+ .{1,60} with (?:(?:my|our) [\\p{L}]+ )?"+joint+"\\b","u");
    return (s:string)=>phrases.every(p=>has(s,p)) &&
      (together.test(s) || beside.test(s) && past(s.split(" ")[1]));
  }
  if (reminder) {
    const relative=/\b([\p{L}]+) (\w+)$/u.exec(scene);
    if (relative && names.has(relative[1]) && pastAction.test(relative[2])) {
      const [,person,action]=relative;
      const given=new RegExp("^"+person+" (?:gave|handed|brought|sent|showed) me (?:the |an? )?"+phrases[0]+
        " (?:he|she|they) "+action+"(?:$| (?:in|at|from|during) [\\p{L} -]+$)","u");
      return (s:string)=>given.test(s) && !shift.test(s);
    }
    return (s:string)=>has(s,scene);
  }
  const group=/^(?:my|our) /.test(scene);
  if (group && /^what did (?:i|we) \w+$/.test(ask))
    return (s:string)=>["on","at","during","in"].some(prep=>s.startsWith(prep+" "+scene+" "+ask.split(" ")[2]+" "));
  const action=/^(i|we) (\w+) (?:my|our) /.exec(scene);
  if (action) return (s:string)=>s.startsWith(scene);
  if (group) return (s:string)=>{
    // The place may precede the subject. Keep the active subject and
    // complete possession in one clause, with no subsequent object.
    const actor=/^(?:(?:at|by|near|on|in) the (?:[\p{L}-]+ ){1,3})?(i|we) (\w+) (?:up |down )?(my|our) /u.exec(s);
    const other=/^(?:somebody|someone|(?:an?|the) [\p{L}-]+)(?: (?:at|in|by) the (?:[\p{L}-]+ )?[\p{L}-]+)? (\w+) (?:my|our) /u.exec(s);
    const verb=actor?.[2]??other?.[1];
    return !!verb && past(verb) && has(s,phrases[0]) && !shift.test(s) &&
      !/\b(?:with|beside|alongside) (?:my|our|an?|the) /.test(s);
  };
}

// Resolve an anaphoric question in exactly two direct sentences. Never
// let a recent exchange supply a missing participant, clue or answer.
export function passageFollowup(text:string,agent:string,reference:string,keys:(s:string)=>string[],relation:RegExp) {
  if (text.length>320 || !/^[\p{L}\p{M}\p{N}'’ -]+[.?!] [\p{L}\p{M}\p{N}'’ -]+\?$/u.test(text)) return;
  const spoken=[...directSentences(text,false,false,true,agent)];
  if (spoken.length!==2 || spoken.some(s=>s.detached || s.outsidePair) || !spoken[1].question) return;
  const [setup,ask]=spoken.map(s=>s.line);
  if (setup+" "+ask!==text.normalize("NFKC").toLowerCase().replace(/\u2019/g,"'").replace(/[.?!]/g,"").replace(/\s+/g," ").trim()) return;
  const scene=setup.replace(recall,"");
  const reminder=association.test(scene) && /^what (?:is|was) it$/.test(ask);
  if (spoken[0].question && scene===setup || !reminder && scene===setup && !scene.split(" ").some(past) ||
      !/\b(?:i|my|me|we|our|us)\b/.test(scene) || /^what (?:is|was) it$/.test(ask) && !reminder ||
      /\b(?:you|your|today|tomorrow|future)\b/.test(scene+" "+ask) ||
      uncertain.test(scene+" "+ask) || newAdvice(ask) || specificAnswer.test(ask)) return;
  // Check the ordinary task, reported speech and privacy restrictions
  // on the complete message with its personal framing already resolved.
  const iq=personalInquiry(text,[],agent,true);
  if (!iq || iq.full!==setup+" "+ask || iq.primary!==ask) return;
  const names=new Set(iq.mentioned);
  const joint=/^([\p{L}]+) and i /u.exec(scene)?.[1];
  if (joint) names.add(joint);
  const inquiry={...iq,setup,ask,names,mentioned:names};
  const [opening,condition=""]=reminder ? scene.split(association) : [scene];
  const description=opening.trim();
  const topic=keys(description), answer=continued(ask,topic,condition);
  const phrases=descriptions(description,names);
  if (topic.length<2 || !phrases.length || !answer) return;
  // A bare qualifier such as "after practice" or "in winter" never
  // appears in the noun phrases above. Keep its relation to the event.
  // A joint outing and a second companion need distinct participants.
  if (joint && /\bwith\b/.test(description)) return;
  const cues=description+" "+condition.replace(/^ when (?:it's|it (?:is|was)|they (?:are|were)) /,"");
  const circumstances=[...cues.matchAll(/\b(?:(?:after|before|during|when|while|since|until) (?:(?:the|an?|my|our) )?|(?:in|at|by|near|from|to|on|under|inside|outside|with|for|around|across|over|through) (?!(?:the|an?|my|our) ))[\p{L}\p{M}\p{N}'-]+/gu)].map(m=>m[0]);
  for (const m of description.matchAll(/\b(near|by|on|under|inside|outside|over|around|beneath|above|behind|across|through) (?:the|an?|my|our) [\p{L}\p{M}\p{N}'-]+/gu))
    circumstances.push(m[0]);
  const required=topic.filter(w=>!/(?:ed|ing)$/.test(w) && !boundary.test(w));
  const start=introduced(description,names,phrases,ask,reminder);
  if (!start) return;
  const agreement=eventBinding(scene,names), fits=eventBinding(ask,names);
  const owner=askedOwner(scene,names), speaker=followupActor(inquiry,relation);
  const detail=!reminder && followupDetail(ask,scene,topic,keys(ask));
  const timing=incidentTime(scene+" . "+ask,reference);
  const exchange=requestedExchange(scene,names,topic.filter(w=>relation.test(w)));
  const consistent=consistentIncident(scene);
  const opener={...inquiry,ask:""};
  const anchor=phrases.reduce((a,b)=>a.length>=b.length ? a : b);
  const literal=(lines:string[])=>{
    if (condition || /^(?:what|who) \w+ (?:up|off|out) /.test(ask)) return false;
    if (reminder) return lines.length===2 && /^(?:it|that) reminds me of /.test(lines[1]);
    if (joint) return lines.length===2 && lines[0].startsWith(joint+" and i ") && lines[1].endsWith(ask.slice(4));
    const material=scene.replace(/ (?:was|were) /," ");
    if (has(lines[0],material)) return true;
    const place=material.slice(phrases[0].length+1);
    return phrases.length===2 && material.startsWith(phrases[0]+" ") && /^(?:at|near|on|in|by) the /.test(place) &&
      lines[0].startsWith(place+" ") && lines[0].endsWith(phrases[0]);
  };
  return {inquiry,timing,anchor,literal,matches:(lines:string[],original:string)=>{
    if (!lines.length || lines.length>2 || !start(lines[0]) || !answer(lines.at(-1)!)) return false;
    const line=lines.join(" "),words=eventWords(line);
    if (uncertain.test(line) || !agreement(line,original) || !fits(line,original) || owner && !owner(line,words) ||
        detail && !detail(line,words,lines) || speaker && !speaker(lines) || consistent && !consistent(line,words) ||
        exchange && exchange(lines)!=="requested") return false;
    if (required.some(w=>!words.has(eventWord(w))) ||
        [...phrases,...circumstances].some(phrase=>!lines.some(s=>has(s,phrase)))) return false;
    return linkVocabulary(opener,[line],s=>s)[0].precise.length>=2;
  }};
}
