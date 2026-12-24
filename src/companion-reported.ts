import { normalizeVoice } from "./companion-contract.ts";
import { directStatements } from "./companion-cues.ts";

// A request for someone's words is not itself testimony. Recognize only
// a complete, addressed question. Leave the write-time speech mask intact.
const request=/^(?:what (?:exactly )?were|(?:(?:can|could|would|will) you )?(?:please )?(?:tell me|give me|quote|repeat|remind me of)|(?:do|can|could) you (?:recall|remember)) (his|her|their|(?:my )?[\p{L}-]+'s) (?:exact )?(first|last|final) (?:exact )?words to me(?: (.+))?$/u;
const episode=/^(?:(?:i (?:keep (?:going back to|thinking about|remembering|replaying)|remember|recall|was thinking about)|i(?:'m| am) (?:thinking about|remembering|talking about)) )?my (first|last|final) ((?:phone|telephone|video|voice) call|meeting|conversation|visit) with ((?:my )?[\p{L}-]+)$/u;
const pronouns={
  his:/^(?:dad|father|papa|grandpa|grandfather|grandad|granddad|uncle|brother|husband|son|nephew)$/,
  her:/^(?:mom|mum|mother|grandma|grandmother|granny|nana|aunt|sister|wife|daughter|niece)$/,
  their:/^(?:parent|sibling|partner|friend|child|cousin)$/,
};
const ordinal=(value:string)=>value==="final"?"last":value;

// A medium and an ordinal belong together. A mention of a phone book or
// a prior visit elsewhere in the story cannot help to establish a call.
function occasion(text:string,order:string) {
  if (/^(?:on|over) the (?:tele)?phone$/.test(text)) return "phone call";
  const m=/^(?:on|at|during|in) our (first|final|last) ((?:phone|telephone|video|voice) call|meeting|conversation|visit)$/.exec(text);
  return m && ordinal(m[1])===order ? m[2].replace("telephone","phone") : undefined;
}

// The attribution and the literal quote must occur in a single direct
// clause. Do not mine an answer from the quote, combine adjacent sentences
// or ignore a denial, correction or second version after the quotation.
const attribution=/^(?:(.+?), )?(?:my )?([\p{L}]+)'s (?:exact )?(first|last|final) words to me(?: (.+))? were,? …$/u;
const closing=/^that was (?:all|it|(?:our|the) (?:whole|entire) (?:call|conversation|exchange|meeting|visit|greeting|goodbye|farewell))$/;
const quotation=/ were,? (?:“([^“”"«»]+)”|"([^“”"«»]+)"|‘([^‘’]+)’|'([^']+)'|«([^“”"«»]+)»)(?=[.! ]|$)/u;
function matches(passage:string,who:string,order:string,event:string) {
  const [line,after,...rest]=directStatements(passage,true,true);
  if (!line || rest.length || (after && !closing.test(after))) return false;
  const frame=attribution.exec(line);
  if (!frame) return false;
  const [,before,speaker,position,setting]=frame;
  if (speaker!==who || ordinal(position)!==order || !!before===!!setting ||
      occasion(before || setting,order)!==event) return false;
  const quoted=quotation.exec(passage);
  return !!quoted && quoted.slice(1).some(text=>text && /\p{L}/u.test(text));
}

export type ReportedWords={terms:string[];followup:boolean;matches:(passage:string)=>boolean};

// undefined leaves ordinary recall alone. null withholds a proposed or
// unresolved quotation from approximate fact and story matching.
export function reportedWords(text:string,agent:string,anchor?:string):ReportedWords|null|undefined {
  if (text.length>600) return;
  const query=normalizeVoice(text);
  // A proposed quotation in a personal yes/no question cannot be
  // authenticated by a story sharing only the setting or participants.
  if (/\bsay,? ["“'«]/.test(query)) {
    const spoken=[...directStatements(text)].join(" ");
    const subject=/\bdid (?!i |we |you )((?:[\p{L}'-]+ ){1,4})say,? …/u.exec(spoken)?.[1].trim();
    if (subject && (/\b(?:me|my|our|us)\b/.test(spoken) ||
        Object.values(pronouns).some(role=>role.test(subject)))) return null;
  }
  if (!/\b(?:his|her|their|[\p{L}-]+'s) (?:exact )?(?:first|last|final) (?:exact )?words to me\b/u.test(query)) return;
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text+(anchor??""))) return null;
  const address=agent.toLowerCase();
  let body=query.replace(/[?.]$/,"");
  if (body.startsWith(address+", ")) body=body.slice(address.length+2);
  else if (body.endsWith(", "+address)) body=body.slice(0,-address.length-2);
  const asked=request.exec(body);
  if (!asked) return null;
  const [,owner,position,setting]=asked,order=ordinal(position);
  let who="",event="";
  if (anchor) {
    const prior=episode.exec(normalizeVoice(anchor).replace(/[.!]$/,""));
    if (!prior || ordinal(prior[1])!==order) return null;
    who=prior[3].replace(/^my /,"");
    event=prior[2].replace("telephone","phone");
  }
  if (owner==="his" || owner==="her" || owner==="their") {
    if (!pronouns[owner].test(who)) return null;
  } else {
    const named=owner.slice(0,-2).replace(/^my /,"");
    if (who && named!==who) return null;
    who=named;
  }
  if (setting) {
    const stated=occasion(setting,order);
    if (!stated || event && stated!==event) return null;
    event=stated;
  }
  if (!event || !who || who===address || !/^[\p{L}]{2,40}$/u.test(who)) return null;
  return {terms:[who,"words","to","me","were"],followup:!!anchor,matches:passage=>matches(passage,who,order,event)};
}
