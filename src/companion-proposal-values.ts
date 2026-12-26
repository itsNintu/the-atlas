// Match only a subject at the start of an approved assistant reason.
// An indexed phrase is a way to find candidates, never evidence by itself.
const boundary=/\b(?:as|at|to|for|through|by|before|after|in|on|into|during|from|along|with|without|per|about|above|behind|beside|of|near|over|under|outside|around|across|within|between|among|until|towards?)\b/;
const introduction=/^(?:adding|introducing|offering|installing|expanding|allowing|providing|setting up|starting) /;
const article=/^(?:the|an?) /;
const simple=(s:string)=>s.replaceAll("-"," ").replace(/\s+/g," ").replace(article,"").trim();
const literal=(s:string)=>s.replace(/\b(?:the|an?) /g,"").trim();
const finite=/^(?:can|could|will|would|may|might|must|should|is|are|has|have|does|do) /;
const personal=/\b(?:saw|met|heard|went|came|i|me|my|mine|we|us|our|ours|you|your|he|she|him|his|her|hers|once|yesterday|ago|was|were|had|(?:last|every) (?:week|month|year|night|day)|(?:a|one) (?:friend|neighbou?r|relative))\b/;

function predicate(tail:string,subject:string) {
  if (finite.test(tail)) return true;
  // A bare present verb normally agrees with the subject. Reject
  // extensions such as "public rankings software can ...".
  const verb=/^([a-z]{3,}) (.+)$/.exec(tail);
  if (!verb || boundary.test(verb[1]) || /ed$/.test(verb[1]) ||
      /\b(?:can|could|may|might|will|would|should|must|are|is) /.test(verb[2])) return false;
  // An -ing word can head an action or modify a plural noun.
  if (verb[1].endsWith("s")) return !subject.endsWith("s") || /^[a-z]+ing /.test(subject);
  return subject.endsWith("s");
}

// Keep a named condition or route in its original direction. An
// unqualified reason can still bear on a more specific application.
function about(reason:string,subject:string,condition:string) {
  if (!reason.startsWith(subject+" ")) return false;
  const tail=reason.slice(subject.length+1);
  if (predicate(tail,subject)) return true;
  if (!condition) return false;
  if (tail.startsWith(condition+" ") && predicate(tail.slice(condition.length+1),subject)) return true;
  // A setting can have a state ("in a moving vehicle"). Preserve
  // the same noun and require an explicitly conditional consequence.
  const setting=/^(?:on|in) ([a-z]+)$/.exec(condition);
  const state=/^(?:in|on) [a-z]+ing ([a-z]+) (.+)$/.exec(tail);
  return !!setting && !!state && setting[1]===state[1] && finite.test(state[2]);
}

// A numeric proposal can name the same scale as a prior caution.
// Keep the units distinct. No threshold or polarity is assumed.
const scales={
  price:/^(?:high|higher|low|lower|cash|steep) /,
  date:/^(?:early|earlier|late|later|fixed) /,
  hours:/^(?:early|earlier|late|later|extended|longer|shorter) /,
};
type Scale=keyof typeof scales | "duration";
const amount="(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|(?:thir|four|fif|six|seven|eigh|nine)(?:teen|ty))";
const price=new RegExp("(?:of )?(?:[$£€]\\d+|\\b"+amount+" (?:euros?|dollars?|pounds?)\\b)");
const reportYear=new RegExp("^(?:"+amount+" )?\\d{4} ");
const date=/\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d{1,2}\b/;
const duration=new RegExp("^"+amount+" (?:hours?|minutes?|days?) ");

export function proposedSubjects(descriptions:string[],actor?:string) {
  const pairs=new Set<string>();
  const tests:((s:string)=>boolean)[]=[];
  const topics=new Set([literal(simple(descriptions[0]))]);
  function subject(name:string,condition:string,scale?:Scale,required="") {
    const words=name.split(" ");
    if (words.length<2) return;
    const key=words.slice(-2).join(" ");
    if (key.length<7 || !/^[a-z]{2,32} [a-z]{2,32}$/.test(key)) return;
    pairs.add(key);
    const title=literal(name);
    if (!required && !scale) topics.add(title);
    tests.push(s=>{
      if (required && !(" "+s+" ").includes(" "+required+" ")) return false;
      const reason=scale && scale!=="duration" ? s.replace(scales[scale],"") : s;
      return about(reason,title,condition) || !!scale && about(reason,title+"s",condition);
    });
  }
  for (const [i,raw] of descriptions.entries()) {
    // A report may contain quantities or a year. Keep its complete
    // statement in the packet. Neither counts as a matching noun.
    const text=simple(i ? raw.replace(reportYear,"") : raw);
    const schedule=/^(?:keeping|leaving) (.+) open (?:until|to) \d{1,2} (?:pm|am)$/.exec(text);
    if (schedule) {
      // A late opening is relevant only when that same service or
      // place is explicitly affected. Do not infer whether a time is late.
      subject("opening hours","","hours",literal(schedule[1]));
      continue;
    }
    const scale=price.test(text) ? "price" : date.test(text) || /\b\d+(?:st|nd|rd|th)\b/.test(text) ? "date" : undefined;
    const body=text.replace(price,"").replace(date,"").replace(/ +/g," ").trim();
    const cut=body.search(boundary);
    const core=cut<0 ? body : body.slice(0,cut).trim();
    const condition=cut<0 ? "" : literal(body.slice(cut));
    const phrase=core.replace(/^([a-z]+ing) (?:the )?(?:[a-z]+ ){0,3}[a-z]+'s /,"$1 ");
    const noun=simple(phrase.replace(introduction,"").replace(/^moving (?=.+ (?:date|deadline)$)/,""));
    subject(phrase,condition,scale);
    if (phrase!==noun) subject(noun,condition,scale);
    if (scale && actor && /^\w+ \w+$/.test(noun))
      subject(noun.replace(" "," "+actor+" "),condition,scale);
    if (duration.test(core)) {
      const head=core.split(" ").at(-1)!;
      for (const word of ["long","longer","short","shorter"]) subject(word+" "+head,condition,"duration");
    }
    // "A deadline for applications" and "an application deadline"
    // can name the same measure. Keep the object of the measure.
    const purpose=/^for (?:[a-z]+ ){0,4}([a-z]{5,})$/.exec(condition)?.[1];
    if (purpose && scale) {
      const object=purpose.replace(/s$/,"");
      if (/^(?:[a-z]+ )?(?:deadline|fee|deposit|charge)$/.test(noun)) {
        const head=noun.split(" ").at(-1)!;
        subject(object+" "+head,"",scale);
        subject(head+"s for "+object,"",scale);
        subject(head+"s for "+object+"s","",scale);
      }
    }
    // The same charge can be described from the payer's perspective.
    const charge=scale==="price" && /^charging for ([a-z]+) (?:to|for) (?:[a-z]+ ){0,3}([a-z]+)$/.exec(literal(body));
    if (charge) subject("paying for "+charge[2]+" "+charge[1],"");
  }
  const matches=(topic:string,reason:string)=>{
    const body=reason.replace(/[.!]$/,"");
    if (!/^[a-z -]+$/.test(topic) || !/^[a-z '-]+$/.test(body) || personal.test(topic+" "+body)) return false;
    // Only a possessive already named in the question can recur.
    if (body.includes("'") && body.replace(/([a-z]+)'s\b/g,(term,owner)=>
        descriptions[0].split(" ").includes(owner) ? owner : term).includes("'")) return false;
    const statement=literal(simple(body));
    return topics.has(literal(simple(topic))) || tests.some(test=>test(statement));
  };
  return {pairs:[...pairs],matches};
}
