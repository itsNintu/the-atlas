import {directStatements} from "./companion-cues.ts";
import {relation} from "./companion-bindings.ts";
import {article,type Check,completeReport,disavowed,plainObject,unresolved,unspecified,vagueObject,words} from "./companion-event-actions.ts";
import {answerDetail,completed,completedAction} from "./companion-questions.ts";

const item=(s:string)=>article.test(s) && plainObject(s.replace(article,""));
function earlierEvent(event:string) {
  const speaker=/^(?:i|we) ([a-z]+)(?: (?:at|in|near|on|by|inside|outside) (.+))?$/.exec(event);
  if (speaker) return completedAction(speaker[1]) && (!speaker[2] || item(speaker[2]));
  const change=/^(.+) ([a-z]+)$/.exec(event);
  if (!change || !completedAction(change[2])) return false;
  const parts=change[1].split(/ (?:of|on|in) /);
  return parts.length<=2 && parts.every(item);
}

// The action on either side of "after" must concern the same event.
// Keep a separate sentence only with an explicit forward link.
function actionAfter(lines:readonly string[],event:string) {
  if (lines.length===2 && lines[0]===event) {
    if (lines[1].startsWith("then ")) return lines[1].slice(5);
    if (/^(?:i|we) then /.test(lines[1])) return lines[1];
  }
  if (lines.length!==1) return;
  const line=lines[0];
  for (const prefix of ["after ","once "]) {
    const occasion=prefix+event;
    if (line.startsWith(occasion+" ") || line.startsWith(occasion+", "))
      return line.slice(occasion.length).replace(/^,? /,"");
    if (line.endsWith(" "+occasion)) return line.slice(0,-occasion.length-1);
  }
}

const vague=/\b(?:and|or|but|while|when|because|after|before|then|except|unless|no|nothing|actually|trying|attempting|planning|pretending|imagining|guessing)\b/;
const participant=/\b(?:help|permission|helper|assistant|stranger|person|people|expert|mechanic|technician|coach|instructor)s?$/;
function means(prep:string,answer:string,passage:string):string|undefined {
  if (!answer || unresolved.test(answer) || unspecified.test(answer) || vagueObject.test(answer) || vague.test(answer)) return;
  const named=()=>{
    const source=" "+passage.normalize("NFKC").replace(/\s+/g," ");
    const offset=source.toLowerCase().indexOf(" "+prep+" "+answer);
    return offset<0 || /^\p{Lu}/u.test(source.slice(offset+prep.length+2));
  };
  if (!answerDetail("how"," "+(prep==="used"?"using":prep)+" "+answer,named)) return;
  if (prep==="by") {
    if (answer==="hand") return "by hand";
    if (answer.startsWith("using ")) return means("using",answer.slice(6),passage);
    const action=/^([a-z]+ing)(?: (?:it|them))?(?: (?:with |from )?(.+))?$/.exec(answer);
    if (action && action[1]!=="doing" && (!action[2] || plainObject(action[2].replace(article,""))))
      return "by "+answer;
    return;
  }
  const label=answer.replace(article,"");
  if (!plainObject(label) || words(label).some(w=>relation.test(w)) || participant.test(label) ||
      /\b(?:an?|the|one|stuff|hers?|his|he|she|things?|way|method|trick|what|how)$/.test(label)) return;
  // Compare "with a hammer" and "using the hammer" as the same means.
  // Retain possessives and every qualifier, including the kind of tool.
  return "with "+answer.replace(/^(?:an?|the) /,"");
}

// “How did we fix the gate after the hinge broke?” needs the means
// on the repair. A tool beside the earlier failure or a method on
// another task cannot answer it, even with an exact match on the scene.
export function methodQuestion(ask:string) {
  if (ask.length>220) return;
  const question=ask.replace(/^(?:after|once) ([^,]+), (how did .+)$/,"$2 after $1");
  const match=/^how did (i|we) ([a-z]+) ((?:the|my|our) .+?) (?:after|once) (.+)$/.exec(question);
  if (!match) return;
  const [,actor,verb,object,event]=match;
  const parts=object.split(" of ");
  if (parts.length>2 || !parts.every(item) || !earlierEvent(event)) return;
  const opening=/^(?:start|begin|open)$/.test(verb) && /\b(?:lecture|talk|speech|presentation|reading)$/.test(object);
  const report=(lines:readonly string[],passage:string)=>{
    if (!completeReport(lines,passage)) return;
    const retract=lines.length===2 && (disavowed.test(lines[1]) || /^(?:we were (?:wrong|mistaken)|that never happened)$/.test(lines[1]));
    const worked=lines.length===2 && /^(?:it|that) worked$/.test(lines[1]);
    // "Never" can also deny the whole action without naming a date.
    const action=actionAfter(retract || worked ? [lines[0]] : lines,event) ??
      (lines.length===1 && lines[0].startsWith(actor+" never ") ? lines[0] : undefined);
    if (!action) return;
    const first=/^(using|by|with) ([^,]+), /.exec(action);
    const claim=/^(i|we) (?:(never|didn't|did not) )?(?:(?:finally|then|just) )?([a-z]+) (.+)$/.exec(action.slice(first?.[0].length??0));
    if (!claim || actor!==claim[1] || unresolved.test(event)) return;
    const [,,negative,said,rest]=claim;
    if (unresolved.test(rest) || negative && retract) return;
    // An instrument used for a purpose need not have achieved it.
    const goal=" to "+verb+" "+object;
    if (said==="used" && worked && !first && !negative && rest.endsWith(goal)) {
      const method=means("used",rest.slice(0,-goal.length),passage);
      return method ? {method,denied:false} : undefined;
    }
    const base=negative && negative!=="never";
    const same=base ? said===verb : completed(verb,said);
    if (!same && !(opening && (base ? /^(?:start|begin|open)$/ : /^(?:started|opened|began)$/).test(said))) return;
    const denied=!!negative || retract;
    if (denied && !first && rest===object) return {denied,method:undefined};
    const detail=first ? rest===object && first : rest.startsWith(object) && /^ (with|by|using) (.+)$/.exec(rest.slice(object.length));
    const method=detail && means(detail[1],detail[2],passage);
    if (method) return {denied,method};
  };
  const matches:Check=(lines,passage)=>report(lines,passage)?.denied===false;
  matches.completeEvent=true;
  return {
    object,terms:object.match(/[\p{L}\p{N}]+/gu)!,matches,
    // Use the bounded chronological lookup before deduplicating tellings.
    // Denying a different instrument does not undo this particular method.
    select<T extends {source:{occurred_at:string};passage:string}>(rows:T[]) {
      const reports=rows.flatMap(row=>{
        const evidence=report([...directStatements(row.passage,true,true)],row.passage);
        return evidence ? [{...evidence,row,at:row.source.occurred_at}] : [];
      });
      const current=reports.filter(item=>!item.denied && !reports.some(other=>other.denied &&
        other.at>=item.at && (!other.method || other.method===item.method)));
      if (!current.length || current.some(item=>item.method!==current[0].method)) return [];
      return [current.reduce((a,b)=>a.at<=b.at?a:b).row];
    },
  };
}
