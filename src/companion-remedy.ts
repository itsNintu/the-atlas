import { directStatements } from "./companion-cues.ts";
import { normalizeVoice } from "./companion-contract.ts";
import { ordinaryBeforeReply } from "./companion-provenance.ts";
import { itemPhrase, verbRoot } from "./companion-bindings.ts";

// A proposed remedy may be the part remembered incorrectly. It is
// never a search anchor or evidence of what actually took place.
const action="(?:fix|repair|mend|stop|solve|cure|clear|resolve|eliminate|get rid of)";
const past="(?:fixed|repaired|mended|stopped|solved|cured|cleared|resolved|eliminated|got rid of)";
const modifier="(?:(?:really|actually|finally|eventually) )?";
const personal=new RegExp("^(?:how )?did (i|we) "+modifier+"(?:manage to )?"+action+" ");
const when=new RegExp("^when did (i|we) "+modifier+"(?:manage to )?"+action+" ");
const remembered=new RegExp("^(?:(?:do|can|could) you )?(?:remember|recall|remind me|tell me) how (i|we) "+modifier+past+" ");
const proposal=new RegExp("^did (.+?) "+action+" |^was (?:it )?(.+?) (?:that|what) "+past+" ");
const open=new RegExp("^what "+modifier+past+" ");
const doubt=/,? or (?:am i (?:remembering (?:it|this|that) wrong|mistaken|mixing things up|misremembering(?: (?:it|this|that))?)|did i (?:remember|get) (?:it|that) wrong)$/;
const success=new RegExp("^(i|we)(?:'d| had)? "+modifier+"(?:"+past+"|patched|sealed|managed to "+action+") ");
const target=/^(?:the|that|an?) ([\p{L}\p{N}]+(?: [\p{L}\p{N}]+){0,2}) (on|in|with|from) (my|our|[\p{L}\p{M}-]+'s) ([\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+){0,3}?)(?: ((?:by|with|using) .+))?$/u;
const another=/\b(?:from|on|to|or|but|and|with|for|because|by|using|when|after|before|last|during|under|within|across|over|near|between|past|outside|beside|at|in|if|would|could|should|may|might|unless|that|them|it|there|who|where|why|what|which|we|they|you|he|she|i|me|us|anyone|someone|something|anything|nothing|my|our|your|his|her|their|this|each|all|every|yesterday|today|tonight|later|ago|as|until)\b/;
const uncertain=/\b(?:no|not|never|though|maybe|perhaps|possibly|probably|guess|think|thought|suspect|unlikely|instead|without|wrong|untrue|false|invented|pretend)\b/;
// An action can have a coordinated second step. Check each step in
// full so a new subject, failed attempt or qualification cannot attach.
const component=/^(?:(?:an?|the|some) )?[\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+){0,3}(?: of [\p{L}\p{N}-]+)?$/u;
const vague=/\b(?:trick|method|idea|thing|way|plan|hope|guess|help|others?|permission|alone|twice|thrice|outdoors|indoors|together|\w{4,}ly|\w+day)$/;
const person=/\b(?:help|permission|friend|helper|assistant|somebody|neighbou?r|co-?worker|partner|colleague|relative|stranger|person|people|expert|mechanic|technician)s?\b/;
const namedParticipant=/\b(?:with|using) (?:(?:[\p{L}\p{M}-]+ ){1,4}and )?\p{Lu}[\p{Ll}\p{M}-]+(?=[ .!,?]|$)/u;
const unreal=/\b(?:attempting|trying|planning|intending|hoping|wishing|imagining|guessing|wondering|considering|promising|thinking|expecting|claiming|pretending|wanting|dreaming|watching|asking|telling|saying|reporting|story|fiction|joke|dream)\b/;
function concrete(noun:string) {
  return component.test(noun) && !another.test(noun) && !uncertain.test(noun) &&
    !vague.test(noun) && !person.test(noun) && !unreal.test(noun) && !/^(?:the|a|an|some|of)$/.test(noun);
}
function method(phrase="") {
  const intro=/^(by|with|using) (.+)$/.exec(phrase);
  if (!intro || unreal.test(phrase) || uncertain.test(phrase)) return false;
  const pair=intro[2].split(/ and (?:then )?/);
  if (pair.length>2) return false;
  return pair.every(step=>{
    if (intro[1]==="by") {
      const act=/^([\p{L}-]+ing)(?: on| off| up| down| out| in)? (.+)$/u.exec(step);
      return !!act && !/^(?:some|no|any|every)?thing$/.test(act[1]) && concrete(act[2]);
    }
    // A bare name after "with" could be another participant.
    return (intro[1]!=="with" || /^(?:an?|the) /.test(step) || pair.length===2 && step.includes(" ")) &&
      concrete(step);
  });
}

// An initial diagnosis can accompany the fix in either order. It does
// not establish the outcome. Other clauses might withdraw or qualify it.
const suspected=/^(?:at first |initially )?(i|we)(?:'d| had)? (?:(?:at first |initially )?(?:blamed|suspected|checked|tried)|spent (?:[\p{L}\p{N}-]+ ){1,4}(?:blaming|checking|suspecting)) ((?:a |an |the )?[\p{L}\p{N}-]+(?: [\p{L}\p{N}-]+){0,3})$/u;

// The date belongs to the completed action, never to the diagnostic
// aside. Preserve it in the cited passage, without dating an event by
// the time the speaker happened to mention it.
const dated=/ (?:on (?:mon|tues|wednes|thurs|fri|satur|sun)day|in (?:19|20)\d{2}|today|yesterday|last (?:week|month|year|night))(?= (?:by|with|using) |$)/;
// An unqualified use of a tool for a purpose is not proof of success.
// Only bind the instrument when the same account confirms the result.
const used=new RegExp("^(i|we) used (.+?) to "+action+" (.+)$");
function worked(line:string) {
  const tool=used.exec(line);
  if (tool && method("using "+tool[2])) return completed(tool[1],tool[3],tool[2]);
}

// In "the noise stopped when I ...", the outcome, acting speaker and
// action on a component must be explicit. Merely noticing the noise,
// trying a fix or being nearby cannot supply a method.
const change=/^(?:(?:had|just|finally) )?(?:(?:re|un)?(?:adjusted|aligned|assembled|attached|balanced|calibrated|connected|fastened|fitted|installed|placed|plugged|sealed|set|started|threaded|wired)|added|applied|changed|cleaned|cleared|closed|cut|drained|dried|filled|fixed|flushed|glued|inserted|loosened|lubricated|moved|oiled|opened|patched|removed|repaired|sanded|swapped|switched|taped|tightened|turned|updated|washed|wiped|wrapped)(?: on| off| up| down| out| in)? (.+)$/;
const ceased="(?:stopped|cleared up|went away|disappeared|was gone)";
const effectFirst=new RegExp("^(.+?) "+ceased+" (?:when|after|once|as soon as) (i|we) (.+)$");
const effectLast=new RegExp("^(i|we) (.+?)(?:, which|,? and (?:that|it)) "+past+" (.+)$");
const followed=new RegExp("^(i|we) (.+?),? and (.+?) "+ceased+"$");
const explicitEffect=new RegExp("^(?:that|it) "+past+" (.+)$");
function completed(who:string,detail:string,step?:string) {
  const report=target.exec(detail.replace(dated,""));
  if (!report || report[5] && (step || !method(report[5]))) return;
  return {who,report,step:step??report[5],timing:dated.exec(detail)?.[0]};
}
function intervention(actor:string,step:string,detail:string) {
  const changed=change.exec(step);
  if (changed && concrete(changed[1])) return completed(actor,detail,step);
}
function outcome(line:string) {
  const direct=success.exec(line);
  if (direct) {
    const done=completed(direct[1],line.slice(direct[0].length));
    if (done) return done;
  }
  const leading=/^((?:by|using) [^,]+), (.+)$/.exec(line);
  if (leading && method(leading[1])) {
    const done=success.exec(leading[2]);
    if (done) return completed(done[1],leading[2].slice(done[0].length),leading[1]);
  }
  const explicit=line.replace(/,? and (?:it|that) worked$/,"");
  if (explicit!==line) return worked(explicit);
  const first=effectFirst.exec(line);
  if (first) return intervention(first[2],first[3],first[1]);
  const last=effectLast.exec(line) ?? followed.exec(line);
  if (last) return intervention(last[1],last[2],last[3]);
}
function statements(passage:string) {
  if (namedParticipant.test(passage)) return;
  const lines=[...directStatements(passage,true,true)];
  if (!lines.length || lines.length>2 || normalizeVoice(passage).replace(/[.!]+(?= |$)/g,"")!==lines.join(" ")) return;
  return lines;
}
function account(lines:readonly string[]|undefined) {
  if (!lines) return;
  if (lines.length===2) {
    if (/^(?:it|that) worked$/.test(lines[1])) return worked(lines[0]) ?? outcome(lines[0]);
    const effect=explicitEffect.exec(lines[1]);
    if (effect) {
      const act=/^(i|we) (.+)$/.exec(lines[0]);
      if (act) return intervention(act[1],act[2],effect[1]);
    }
  }
  const initial=outcome(lines[0]);
  const result=initial ?? (lines[1] ? outcome(lines[1]) : undefined);
  if (!result) return;
  const aside=lines[initial ? 1 : 0];
  if (aside && !/^(?:it|that) was a relief$/.test(aside)) {
    const diagnosis=suspected.exec(aside);
    if (diagnosis?.[1]!==result.who || !/\b(?:initially|first|spent|had)\b|'d /.test(aside) ||
        another.test(diagnosis[2]) || uncertain.test(aside)) return;
  }
  return result;
}

// A later explicit denial by the same speaker can veto a recollection
// without creating a corrected fact. Denying one proposed remedy does
// not withdraw an account that names a different one.
const denial=new RegExp("^(i|we) (?:never (?:actually )?"+past+"|did(?:n't| not) (?:actually )?"+action+") (.+)$");
const withdrawn=/^(?:i was (?:wrong|mistaken)|we were (?:wrong|mistaken)|(?:i|we) (?:lied|take (?:that|it) back|made (?:that|it) up)|that (?:was (?:wrong|false|made up)|never happened))$/;
function denied(lines:readonly string[]|undefined) {
  if (!lines) return;
  const [first,next]=lines;
  if (next && withdrawn.test(next)) return outcome(first);
  const retract=/^(i|we) (?:was|were) (?:wrong|mistaken) about (.+)$/.exec(first);
  if (retract && next===retract[1]+" never fixed it") return completed(retract[1],retract[2]);
  if (next && !withdrawn.test(first)) return;
  const line=next??first;
  const negative=denial.exec(line.replace(/^correction: /,""));
  if (negative) return completed(negative[1],negative[2]);
}

function sameStep(positive:string,negative:string) {
  const instrument=/^(?:using|by using|with) /;
  if (positive.replace(instrument,"")===negative.replace(instrument,"")) return true;
  const [verb,...what]=positive.split(" ");
  const [by,gerund,...object]=negative.split(" ");
  return by==="by" && gerund?.endsWith("ing") && verbRoot(verb)===verbRoot(gerund) &&
    what.join(" ")===object.join(" ");
}

function ordinary(line:string,agent:string) {
  if (ordinaryBeforeReply(line,agent)) return true;
  const prior=normalizeVoice(line).replace(/[.!?]$/,"");
  return /^(?:all right|go ahead|(?:do you have|have you got) time for a question|(?:i've|i have) had (?:a|an) \w+ (?:day|week|night)|i (?:can't|don't|cannot) (?:remember|recall) (?:how (?:i|we) did it|what (?:that|the \w+) was))$/.test(prior);
}

// Undefined keeps the ordinary account route. Null prevents a loose
// match on an unsupported qualifier or a staged question.
export function repairQuestion(ask:string,agent:string,recent:readonly string[]=[],original=ask) {
  const timing=when.exec(ask);
  const own=timing ?? personal.exec(ask) ?? remembered.exec(ask);
  const means=!own && proposal.exec(ask);
  const match=own || means || open.exec(ask);
  if (!match) return;
  const part=ask.slice(match[0].length).replace(doubt,"");
  const described=target.exec(own || means ? part : part.replace(/ for (?:me|us)$/,""));
  if (!described) return;
  const [,issue,prep,owner,object,attempt]=described;
  if (means && !/^\p{L}+ing /u.test(means[1]??means[2])) return;
  if (namedParticipant.test(original) || another.test(issue+" "+object) || attempt && (timing || !own || !method(attempt)) ||
      means && !method("by "+(means[1]??means[2])) || !recent.every(line=>ordinary(line,agent))) return null;
  const item=itemPhrase(object);
  const needsMethod=!timing && (!!attempt || !/^did (?:i|we) /.test(ask));
  const matches=([,problem,relation,whose,thing]:RegExpExecArray)=>
    problem===issue && relation===prep && owner===whose && item.matches(thing);
  return {
    firstPerson:!!own,
    terms:(issue+" "+prep+" "+owner+" "+item.prefix).match(/[\p{L}\p{N}]+/gu)!,
    select<T extends {source:{occurred_at:string};passage:string}>(rows:readonly T[]) {
      const reports=rows.map(row=>({row,lines:statements(row.passage)}));
      const hits=reports.flatMap(({row,lines})=>{
        const done=account(lines);
        if (!done || own && own[1]!==done.who || timing && !done.timing ||
            needsMethod && !done.step || !matches(done.report)) return [];
        return [{row,done}];
      });
      if (!hits.length || hits.some(hit=>hit.row.passage!==hits[0].row.passage)) return;
      const {done}=hits[0];
      let withdrawnAt="";
      for (const {row,lines} of reports) {
        if (row.source.occurred_at<=withdrawnAt) continue;
        const no=denied(lines);
        if (no && no.who===done.who && matches(no.report) &&
            (!no.timing || no.timing===done.timing) && (!no.step || done.step && sameStep(done.step,no.step)))
          withdrawnAt=row.source.occurred_at;
      }
      // Use the earliest independent telling that survives the latest
      // withdrawal. Equal timestamps cannot establish a later correction.
      return hits.find(({row})=>row.source.occurred_at>withdrawnAt)?.row;
    }
  };
}

// “How did I fix my radio?” can share every content word with
// “I hoped to fix my radio”. A plan, request or failed attempt alone
// cannot establish that the speaker carried it out. This also applies
// when the question names the faulty item without naming the fault.
// A modal or an infinitive states a possibility or goal. A completed
// action (“I managed to fix …”) can also use an infinitive. Require
// a separate positive clause from the speaker for these cases.
const proposed=new RegExp("(?:\\b(?:to|would|should|could|might|may|will|won't|couldn't|didn't|can't|cannot|did not|could not|never|except)|'d|['’]ll) "+modifier+action+"\\b");
// Match the object of the completed action before admitting the
// passage. A problem may be named as a modifier ("leaking tap") or
// separately ("the leak in my tap"). Preserve every other qualifier.
function sameRepair(subject:string,detail:string) {
  const description=detail.replace(dated,"").split(/ (?:by|using|with) /,1)[0];
  if (itemPhrase(subject).matches(description)) return true;
  const fault=target.exec(detail);
  if (!fault || fault[1].includes(" ") || !subject.startsWith(fault[3]+" ")) return false;
  const [state,...words]=subject.slice(fault[3].length+1).split(" ");
  return (state==="torn" && fault[1]==="tear" || state.endsWith("ing") && verbRoot(state)===verbRoot(fault[1])) &&
    itemPhrase(fault[4]).matches(words.join(" "));
}
const purpose=new RegExp("^(i|we) (?:hoped|wanted|planned|meant|tried|intended) to "+action+" (.+)$");
function onlyProposed(ask:string,passage:string) {
  const question=personal.exec(ask) ?? when.exec(ask) ?? remembered.exec(ask);
  if (!question || !proposed.test(normalizeVoice(passage))) return false;
  const speaker=question[1],subject=ask.slice(question[0].length).replace(doubt,"");
  const lines=[...directStatements(passage,true,true)];
  // A reported instrument needs confirmation that the attempt worked.
  const tool=lines.length===2 && /^(?:it|that) worked$/.test(lines[1]) ? used.exec(lines[0]) : null;
  if (tool && tool[1]===speaker && method("using "+tool[2]) && sameRepair(subject,tool[3])) return false;
  let goal=false;
  for (const line of lines) {
    for (const clause of line.split(/,? (?:but|and then) |, /)) {
      const done=success.exec(clause);
      if (done && done[1]===speaker) {
        const detail=clause.slice(done[0].length);
        if (sameRepair(subject,detail) || goal && /^it (?:by|with|using) /.test(detail)) return false;
      }
      // "It" can only refer to a single matching goal immediately
      // before it. An intervening person or object breaks the link.
      const attempt=purpose.exec(clause);
      goal=!!attempt && attempt[1]===speaker && sameRepair(subject,attempt[2]) &&
        !/\b(?:and|or|but|instead|other|another)\b/.test(attempt[2]);
    }
  }
  return true;
}

// A plain report of how something was repaired does not establish a
// date, place or separate action. Keep accounts with additional detail
// in normal consideration, including an action named by the method.
const embedded=new RegExp("\\b(?:"+action+"|fixing|mending|repairing|solving|resolving) (.+)$");
export function incompleteRepair(ask:string,passage:string) {
  if (onlyProposed(ask,passage)) return true;
  const event=embedded.exec(ask);
  if (!event || !target.test(event[1])) return false;
  const before=ask.slice(0,event.index);
  if (/^(?:should|would|could) (?:i|we) /.test(before)) return true;
  const done=account(statements(passage));
  if (!done) return false;
  if (/^(?:when|where|why|who|what (?:exact )?date) /.test(before) || /^did (?:they|you|he|she) /.test(before)) return true;
  const act=/\bdid (?:i|we) (?:already |only |just )?(\w+) /u.exec(before)?.[1];
  if (!act || !/(?:to|would|while) $/.test(before)) return false;
  const words=done.step?.split(" ")??[];
  const tool=/^(?:what|which) (\w+) did /.exec(ask)?.[1];
  if (act==="use") return !!tool && tool!=="tool" && !words.includes(tool);
  return !words.some(w=>verbRoot(w)===verbRoot(act));
}
