import {directSentences, directStatements} from "./companion-cues.ts";

// "That photo of …" can refer to an earlier story without a first-person
// pronoun. This is a reference to the owner's account, never an image
// lookup. Require a second, named detail and a direct question about it.
const detail=/^(?:why (?:is|was) there (?:a|an|the)|what(?:'s| is| was) (?:a|an|the|that)|what(?:'s| is| was) the story behind (?:a|an|the|that)) ((?:[\p{L}-]{2,24} ){0,2}[\p{L}-]{3,24}) in that (?:photo|photograph|snapshot|picture) of ([\p{L}]{2,32})$/u;
const stop=/\b(?:he|she|me|it|him|her|on|in|by|this|or|and|without|no|not|my|our|your|another|other|second|missing|new|old)\b/;
const account=/^(?:i|we) (?:took|made|got|kept|have|had|saved|framed|found|shared|printed) (?:a|the|this|that|an|my|our) (?:photo|picture|snapshot|photograph) of (?:my|our) ([\p{L}-]+) ([\p{L}]+)\b/u;
const doubt=/\b(?:not|never|nobody|nothing|instead|without|maybe|perhaps|dream|dreamed|story|invented|imaginary|pretend|another|different|else|either|someone|except|unrelated|forget|forgot|sorry|wish|would|could|might|possibly|if|probably|but|didn't|wasn't|weren't|isn't|guess|unsure|uncertain)\b/;

export function photoQuestion(text:string,agent:string) {
  if (text.length>200 || !/\b(?:photo|photograph|snapshot|picture) of /i.test(text)) return;
  const raw=text.normalize("NFKC").trim().replace(/’/g,"'");
  if (!/ of \p{Lu}[\p{Ll}\p{M}]{1,31}\?$/u.test(raw)) return;
  const [q,more]=directSentences(raw,false,false,true,agent);
  if (!q?.question || q.detached || more || q.line+"?"!==raw.toLowerCase()) return;
  const parts=detail.exec(q.line);
  if (!parts || parts[2]===agent.toLowerCase()) return;
  const name=parts[2],item=parts[1].replace(/ doing$/,"");
  if (q.line.startsWith("what") && !q.line.includes(" story behind ") && item===parts[1]) return;
  if (!item || stop.test(item) || /^(?:photo|picture|person|thing|something|object|number|name|detail|place|one|there|that)$/.test(item)) return;
  const terms=[name,...item.split(/[ -]/)];
  return {terms,followup:false,via:"association" as const,matches(passage:string){
    const lines=[...directStatements(passage,true,true)];
    if (lines.length<1 || lines.length>2 || /[“”"‘:;!?]/.test(passage)) return false;
    const whole=lines.join(" ");
    if (whole!==passage.toLowerCase().replace(/’/g,"'").replace(/\./g,"").trim() || doubt.test(whole)) return false;
    const lead=account.exec(lines[0]);
    if (!lead || lead[2]!==name ||
        !/^(?:(?:step|grand)?(?:mother|father|son|daughter|sister|brother)|aunt|uncle|cousin|friend|partner|wife|husband|dog|puppy|cat|kitten|rabbit|horse|bird|pet)$/.test(lead[1])) return false;
    const frame=lines[0].slice(lead[0].length);
    if (/\b(?:photo|photograph|snapshot|picture|instead of|out of frame)\b/.test(frame+" "+(lines[1]??""))) return false;
    // A reason elsewhere in the account might describe another object.
    // Require an explicit link from the pictured detail to an explanation.
    const phrase=" "+item;
    const seen=frame.indexOf(phrase);
    if (seen<0) {
      // A prize might first be named in the following sentence. The
      // recipient must refer back to the sole subject of the photograph.
      if (!lines[1] || !/^ (?:at|on|the day|when) /.test(frame) ||
          /\b(?:of my|and|with|his|her|their|for|another)\b/.test(frame) ||
          /\b(?:my|our|your|his|and|told|said|not)\b/.test(lines[1])) return false;
      const prize=/\b(?:they|we|i) (?:gave|awarded) (?:him|her|them) (?:the|an?) ((?:[\p{L}-]+ ){0,3}[\p{L}-]+) for ([\p{L}]+ing)\b/u.exec(lines[1]);
      return !!prize && (" "+prize[1]).endsWith(phrase);
    }
    const left=frame.slice(0,seen),after=frame.slice(seen+phrase.length);
    if (!/^ (?:[\p{L}-]+ ){0,5}(?:with|holding|wearing|carrying|next to) (?:the|an?)$/u.test(left) ||
        /\b(?:and|or|who|whose|with .+ with|said|for|because|gave|standing next to .+ with)\b/.test(left)) return false;
    if (/^ (?:because |for [\p{L}]+ing |so (?:that|we|i|he|she|they) )/u.test(after)) return !lines[1];
    return /^(?: [\p{L}-]+){0,3}$/u.test(after) && !/\b(?:and|or|who|with|by|after)\b/.test(after) &&
      /^(?:i|we|he|she|they) (?:used|made|brought|kept|carried|wore|needed) (?:it|that|this) to [\p{L}]+/u.test(lines[1]??"");
  }};
}
