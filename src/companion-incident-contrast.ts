import {plainObject,startsWithItem,unresolved,words} from "./companion-event-actions.ts";
import {completed} from "./companion-questions.ts";

// "When we compared our lists" can describe how a shared result was
// discovered in one incident. Compare the named objects, not another
// pair in a report which also happens to mention the objects.
function comparedResult(ask:string) {
  const m=/^(?:which|what) (?:identical|matching|same) ([\p{L}-]+) did (?:my )?([\p{L}-]+) and i (?:discover|find|notice|realize) (?:that )?we(?:'d| had)? ([a-z]+) (?:when|after|while) we compared (?:(?:the|our) )?([\p{L}-]+)(?:$| (?:on|in|at|over|after|before|during) )/u.exec(ask);
  if (!m) return;
  const [,result,person,action,items]=m;
  const comparison=new RegExp("\\b(?:compared|held up|showed each other) (?:(?:the|our) )?"+items+"(?=,|$| (?:with|and|on|in|at|over|after|before|during|to|we)\\b)","u");
  const agreed=new RegExp("\\bwe(?:'d| had)? (?:both )?"+action+" (?:(?:exactly )?the same|identical|matching) (?:"+result+"s?|thing)(?=,|$| (?:and|when|after|before|at|on|for|in)\\b)","u");
  const partner=new RegExp("\\b(?:with (?:my )?"+person+"\\b|"+person+" and i\\b|i and (?:my )?"+person+"\\b)","u");
  return (line:string)=>partner.test(line) && comparison.test(line) && agreed.test(line) &&
    !unresolved.test(line) && !/\b(?:different|almost|nearly|assumed)\b/.test(line);
}

const bypass=/\b(?:ignor(?:e|ed|ing)|skip(?:ped|ping)?|pass(?:ed|ing)? (?:up|over|by)|(?:went|flew|walked|ran|drove) (?:right )?past) /g;
const article=/^(?:the|my|our|his|her|their|an?) /;

// The rejected action constrains a single incident. Check the declined
// object right after that action or a direct report of passing it by.
// An action on a container can also explain what was passed over.
function passedOver(ask:string) {
  const m=/^what did .+? ([a-z]+)(?: (?:me|us))?(?: (?:from|at|on|in) (?:the|my|our|an?) (?:[\p{L}-]+ ){0,2}[\p{L}-]+)? instead of ([a-z]+ing) (?:the|my|our|his|her|their|an?) ((?:[\p{L}-]+ ){0,2}[\p{L}-]+)$/u.exec(ask);
  if (!m || m[1]==="do" || !plainObject(m[3])) return;
  const [,action,declined,item]=m;
  const alternative=new RegExp("\\b(?:instead of|rather than) "+declined+" ","g");
  const matches=(tail:string)=>startsWithItem(tail.replace(article,"").split(",",1)[0],item);
  return (line:string)=>{
    const report=line.replace(alternative,"");
    if (unresolved.test(report) || /\b(?:rather than|almost|nearly|supposedly|tried|planned|wanted)\b/.test(report)) return false;
    const declinedAt=[...line.matchAll(alternative)];
    const passed=declinedAt.length ? declinedAt : [...line.matchAll(bypass)];
    if (!passed.some(m=>{
      const rest=line.slice(m.index+m[0].length).replace(article,"");
      if (matches(rest)) return true;
      if (!declinedAt.length) return matches(rest.replace(/^[\p{L}-]+ (?:full )?of /u,""));
      return m.index===0 && rest.startsWith(item+" ") && /^(?:the|my|our|i|we) /.test(rest.slice(item.length+1));
    })) return false;
    // A completed action or one witnessed directly must supply a
    // different object. Merely ignoring the alternative isn't enough.
    const tokens=words(report);
    return tokens.some((w,i)=>{
      const tail=tokens.slice(i+1).join(" ").replace(/^(?:me|us) /,"");
      if (!tail || matches(tail) || tokens[i-1]==="to") return false;
      const seen=/\b(?:saw|watched)\b/.test(tokens.slice(0,i).join(" "));
      return completed(action,w) || seen && w===action ||
        action==="take" && (w==="pulled" || seen && w==="pull") && /\b(?:from|off|out of)\b/.test(tail);
    });
  };
}

export function contrastEvidence(ask:string) {
  return comparedResult(ask) ?? passedOver(ask);
}
