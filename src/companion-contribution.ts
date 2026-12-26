import {normalizeVoice} from "./companion-contract.ts";
import {directStatements} from "./companion-cues.ts";
import {privateReport,sensitive} from "./companion-private-report.ts";

// In "the response to mine", the action, subject and kind of work
// come from the proposal. An isolated mention of a reply has no subject.
export function asksAboutResponse(text:string) {
  return /\b(?:what do you think|how do you feel|where do you stand)\b/i.test(text) &&
    /\b(?:posting|going up)\b/i.test(text) &&
    /\b(?:response|feedback|reaction|replies|comments?) (?:to|on) mine\b/i.test(text);
}
const invitation=/^(?:what do you think(?: now)? (?:of|about)|how do you feel(?: now)? about|where do you stand(?: now)? on) ([a-z ]{6,74}),? and did the (?:response|feedback|reaction|replies|comments?) (?:to|on) mine (?:bear (?:that|it) out|back (?:that|it) up|support (?:that|it|your view)|change your (?:thinking|view))$/;
const work=/^([a-z]{3,}(?: [a-z]{3,}){0,2}) (clips|recordings|photos|videos|pictures|articles|sketches|drawings|designs)$/;
const unsuitable=/\b(?:the|but|and|for|from|with|without|that|those|some|after|before|about|another|now|mine|our|your|his|her|their|why|how|who|what|not|never|other|only|first|last|online|public|posting|draft|script|roleplay)\b/;
const reply=/^(?:the (?:first |only )?(?:reply|response|comment|reaction) (?:said|asked|suggested|was (?:an?|one) [a-z]+ (?:saying|asking|suggesting|writing))|(?:a|one) (?:reader|viewer|listener|visitor|person) (?:(?:wrote|responded|replied|commented) that|asked (?:where|why|for|how))) [a-z' -]{5,104}$/;
const redirection=/\b(?:and|but|another|different|else|posted|uploaded|published|instead|their|his|hers|ours|mine|me|(?:to|about|on) (?:the|an?|her|[a-z]+'s))\b/;
const edit=/^(?:i )?(?:(?:left|kept) (?:a|an|the) (?:[a-z]+ ){1,3}in|(?:edited|cut|trimmed) (?:a|an|the) (?:[a-z]+ ){1,3}out)(?: too)?$/;
const refusal=/\b(?:actually|unrelated|except|elsewhere|somebody else's|someone else's|instead|forget|wrong|mistake|never|not|untrue|imagined|pretend|made (?:it )?up|lied|retract|correction|if|unless|without|you|your|ignore|please)\b|n't\b/;

export function contributionQuestion(ask:string) {
  const request=invitation.exec(ask)?.[1];
  if (!request) return;
  const title=/^posting (.+) online$/.exec(request)?.[1] ?? /^(.+) going up(?: online)?$/.exec(request)?.[1];
  const object=title && work.exec(title);
  if (!object || unsuitable.test(title) || sensitive.test(title) || privateReport(title)) return;
  const [,focus,kind]=object;
  const single=kind.slice(0,kind==="sketches"?-2:-1);
  const posted=new RegExp("^i (?:posted|published|uploaded) my "+focus+" "+single+"(?: online)?$");
  // A clip may be called part of a longer event. Require both the
  // speaker's part in it and an explicit description of an edit.
  const excerpt=kind==="clips" && new RegExp("^i (?:posted|uploaded) (?:a|the) (?:bit|part|segment|excerpt|clip) of (?:the|my|our) (?:[a-z]+ )?"+focus+" where i [a-z' -]{4,70}$");
  const candidate=new RegExp("\\b(?:"+focus+"|"+single+"|"+kind+")\\b");
  const medium=new RegExp("\\b(?:"+single+"|"+kind+")\\b");
  const mentions=(passage:string)=>{
    const text=normalizeVoice(passage);
    // Denials may use the bare verb. A correction about the event
    // alone does not identify a competing publication.
    return candidate.test(text) && (/\b(?:posted|uploaded|published)\b/.test(text) ||
      refusal.test(text) && (medium.test(text) || /\b(?:post|upload|publish)\b/.test(text)));
  };
  const matches=(passage:string)=>{
    const text=normalizeVoice(passage);
    if (sensitive.test(passage) || privateReport(text) || refusal.test(text)) return false;
    const lines=[...directStatements(passage,true,true)];
    const last=lines.at(-1);
    if (!last || lines.length<2 || lines.length>3 || lines.join(" ")!==text.replace(/[.!]/g,"") ||
        !reply.test(last) || redirection.test(last)) return false;
    const edited=lines.length===3 && edit.test(lines[1]);
    return (lines.length===2 || edited) && posted.test(lines[0]) ||
      !!excerpt && edited && excerpt.test(lines[0]) && !/\b(?:and|but|or|then)\b/.test(lines[0]);
  };
  return {kind:"contribution" as const,topic:"posting "+title+" online",terms:[focus,single,"posted","uploaded","published"],mentions,matches};
}
export type Contribution=NonNullable<ReturnType<typeof contributionQuestion>>;
