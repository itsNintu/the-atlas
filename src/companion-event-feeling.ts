import {directStatements} from "./companion-cues.ts";
import {relation} from "./companion-bindings.ts";
import {actions,type Check,completeReport,disavowed,plainObject,unresolved,unspecified,vagueObject,words} from "./companion-event-actions.ts";
import {queryTerms} from "./memory-index.ts";

const question=/^why (?:did i feel|was i(?: feeling)?) (?:(?:so|very|really|quite|a bit|a little) )?([a-z]+) about (.+)$/;
const feeling=/^(?:awful|bad|terrible|guilty|ashamed|embarrassed|sorry|upset|sad|unhappy|angry|frustrated|disappointed|worried|scared|afraid|anxious|nervous|uneasy|relieved|excited|happy|proud|pleased|hopeful)$/;
const bad=/^(?:bad|awful|terrible)$/;
const reaction=/^i (felt|was(?: feeling)?|never felt|didn't feel|did not feel|(?:wasn't|was not|was never)(?: feeling)?) (?:(?:so|very|really|quite|a bit|a little) )?([a-z]+)(?: about (.+))?$/;
const uncertain=/\b(?:unclear|not certain|i (?:think|guess|suppose|wonder)|what caused it|a mystery|just kidding|a joke|dream|dreamt|pretended|rumou?r|unknown|no (?:idea|clue)|(?:can't|cannot|don't|didn't) (?:remember|recall|know)|not sure|that was a lie|the reason|some reason|actually|in fact|instead|retract|misremembered)\b/;

// A reason for *doing* something is not a reason for feeling a certain
// way about it. Keep the entire topic between the feeling and its cause.
function explained(lines:readonly string[],scene:ReturnType<typeof occasion>,withdrawn:boolean) {
  const [line,next]=lines;
  const first=/^because ([^,]+), (i .+)$/.exec(line);
  const [claim,rest,another]=(first?.[2]??line).split(/,? because /);
  const following=next?.match(/^(?:it was because|that was because|because|the reason was) (.+)$/)?.[1];
  if (next && !following || [first,rest,following,another].filter(Boolean).length>1) return;
  const stated=reaction.exec(claim.replace(/^(?:actually,? )?i (?:actually )?(?=(?:never|didn't|did not|wasn't|was not|was never) )/,"i "));
  if (stated) {
    const denied=withdrawn || unresolved.test(stated[1]);
    if (scene.topics.includes(stated[3]) || denied && scene.broader?.includes(stated[3]) ||
        stated[1].includes("never") && scene.untimed?.includes(stated[3]))
      return {stated,cause:first?.[1]??rest??following};
    return;
  }
  // A completed action can also introduce its own reaction, as in
  // “I missed the train and felt guilty because …”.
  if (!scene.event || !rest) return;
  const done=/^(i .+?),? and (?:i )?(.+)$/.exec(claim) ?? /^when (i .+?), i (.+)$/.exec(claim);
  if (!done || !scene.event(done[1])) return;
  const response=reaction.exec("i "+done[2]);
  if (response && !response[3]) return {stated:response,cause:rest};
}

function reason(cause:string,topic:string,mood:string) {
  const detail=cause.replace(/^of /,"");
  if (detail===topic || vagueObject.test(detail) || unspecified.test(detail) || uncertain.test(detail) ||
      /\b(?:but|except|or|whether|presumably|maybe|probably|perhaps|possibly|if|unsure|apparently|supposedly|joking|lied|mistaken|wrong)\b/.test(detail)) return false;
  const known=words(topic);
  return queryTerms(detail).some(w=>w.length>=3 && w!==mood && !(bad.test(mood) && bad.test(w)) &&
    !/^(?:our|her|his|there|because|reasons?|felt|feel|feeling|way|things?|happened|just|really|very|that|same|usual|forget|forgot|not|never|don|didn|wasn|any|nothing)$/.test(w) && !known.includes(w));
}

// Match the owner's completed action, including its object and time.
// A lockout can be related to a request about getting back in, but
// it cannot establish that the speaker actually got back inside.
const returnTo=/^(?:getting|going|coming) back (?:into|inside) ((?:my|the|our) [\p{L}]+(?: [\p{L}]+){0,2}?)( (?:after|before|during|on) [\p{L}]+(?: [\p{L}]+){0,3})?$/u;
const phrase=(s:string)=>words(s).slice(0,4).join(" ");
function occasion(topic:string) {
  const activity=/^([a-z]+ing) (.+)$/.exec(topic);
  if (!activity) return {terms:[phrase(topic)],topics:[topic]};
  const [,verb,rest]=activity;
  const event=(line:string)=>!line.startsWith("i "+verb+" ") &&
    actions([line],"i",verb).some(a=>a.own && a.lead==="i" && a.rest===rest);
  const request=returnTo.exec(topic);
  if (!request || !plainObject(request[1]) || /\b(?:before|after|during|on)\b/.test(request[1]))
    return {terms:[phrase(rest)],topics:[topic],event};
  const [,place,when=""]=request;
  const home=/^(my|our) (place|home|house|flat|apartment)$/.exec(place);
  const generic=home && /^(?:place|home)$/.test(home[2]);
  const names=generic ? ["place","home","house","flat","apartment"].map(p=>home[1]+" "+p) : [place];
  const topicFor=(p:string)=>topic.replace(place+when,p+when);
  // A general denial can apply to the stated residence. A general
  // description cannot by itself confirm a specific house or flat.
  const wider=home && !generic ? [home[1]+" place",home[1]+" home"] : [];
  const lockout=(line:string)=>{
    const location=/^i (?:locked myself|was locked|got locked) out of (.+)$/.exec(line)?.[1];
    return names.find(p=>location===p+when);
  };
  const terms=[...names,...wider];
  const untimed=when ? terms.map(p=>topic.replace(place+when,p)) : [];
  const deniedLockout=(line:string)=>{
    const location=/^i (?:never (?:locked myself|got locked)|was never locked|wasn't locked|was not locked|(?:didn't|did not) (?:lock myself|get locked)) out of (.+)$/.exec(line)?.[1];
    if (!location) return;
    const target=terms.find(p=>location===p+when || line.includes(" never ") && location===p);
    if (!target) return;
    return /^(?:my|our) (?:home|place)$/.test(target) ? names : [target];
  };
  // Another residence can make "my place" ambiguous even if only
  // one account explains how the speaker felt. Check the occasion too.
  const residence=generic ? (line:string)=>{
    const [claim]=line.split(/,? (?:because|and|but|so) /);
    const entered=/^i (?:got|came|went) back (?:into|inside) (.+)$/.exec(claim)?.[1];
    const described=reaction.exec(claim)?.[3];
    return lockout(claim) ?? names.find(p=>entered===p+when || described===topicFor(p));
  } : undefined;
  return {terms,topics:names.map(topicFor),broader:wider.map(topicFor),untimed,event,lockout,deniedLockout,residence};
}

// A second sentence can identify a responder and report the owner's
// reaction to involving that person. A pronoun by itself is insufficient.
const responder=/^((?:the|my|our|an?) (?:[\p{L}-]+ ){0,2}[\p{L}-]+) (?:came (?:up|over|out|down|by|round|to help)|arrived|answered the door|let me (?:back )?in|opened the door)(?: in (his|her|their) [\p{L}-]+(?: [\p{L}-]+)?)?,? and (i .+)$/u;
const role=/^(?:manager|caretaker|superintendent|landlord|landlady|guard|concierge|porter|locksmith|mechanic|technician|assistant|coach|teacher|driver|clerk|receptionist|owner)$/;
const disturbance=/^(?:waking|bothering|disturbing|interrupting|inconveniencing|troubling|calling) (him|her|them)(?: up)?$/;
function linkedReaction(lines:readonly string[],scene:ReturnType<typeof occasion>) {
  if (lines.length!==2 || !scene.event?.(lines[0]) && !scene.lockout?.(lines[0])) return;
  if (words(lines[0]).some(w=>relation.test(w) || role.test(w) || /^(?:him|her|them|someone|somebody)$/.test(w))) return;
  const response=responder.exec(lines[1]);
  if (!response || !plainObject(response[1])) return;
  const [,person,possessive,claim]=response;
  const identity=words(person).at(-1)!;
  if (!role.test(identity) && !relation.test(identity)) return;
  const stated=reaction.exec(claim);
  const target=stated?.[3] && disturbance.exec(stated[3])?.[1];
  if (!target || target!=="them" && identity.endsWith("s") && relation.test(identity.slice(0,-1))) return;
  if (possessive && (possessive==="his"?"him":possessive==="their"?"them":"her")!==target) return;
  return stated;
}

export function feelingQuestion(ask:string) {
  if (ask.length>220) return;
  const q=question.exec(ask);
  if (!q || !feeling.test(q[1]) || bad.test(q[1]) && /^why was i (?!feeling )/.test(ask)) return;
  const [,asked,topic]=q;
  if (!/^[\p{L}]+(?: [\p{L}]+){0,13}$/u.test(topic) || unresolved.test(topic) || unspecified.test(topic) ||
      /\b(?:and|or|but|why|how|who|what|which|because|it|that|this|you|them|there|whether)\b/.test(topic)) return;
  const scene=occasion(topic);
  const report=(lines:readonly string[],passage:string)=>{
    if (!lines.length || lines.length>3 || !completeReport(lines,passage)) return;
    const last=lines.at(-1)!;
    const withdrawn=disavowed.test(last) || /^(?:that never happened|i take that back|i(?:'m| am) (?:only |just )?(?:joking|kidding))$/.test(last);
    const story=withdrawn?lines.slice(0,-1):lines;
    if (!story.length || story.length>2 || story.some(s=>disavowed.test(s))) return;
    const direct=explained(story,scene,withdrawn);
    const stated=direct?.stated??linkedReaction(story,scene);
    if (!stated || stated[2]!==asked && !(bad.test(asked) && bad.test(stated[2]))) return;
    if (stated[1]==="was" && bad.test(stated[2])) return;
    const denied=unresolved.test(stated[1]);
    if (denied && withdrawn) return;
    if (direct && !denied && !withdrawn && (!direct.cause || !reason(direct.cause,stated[3]??topic,stated[2]))) return;
    return {denied:denied||withdrawn};
  };
  const matches:Check=(lines,passage)=>report(lines,passage)?.denied===false;
  matches.completeEvent=true;
  return {
    terms:scene.terms,matches,
    related(lines:readonly string[]) {
      if (linkedReaction(lines,scene)) return true;
      const named=scene.residence && explained(lines,scene,false)?.stated[3];
      return !!named && named!==topic;
    },
    // Preserve repeated reports until every dated denial has been
    // checked. Never choose between different causes by word overlap.
    select<T extends {source:{occurred_at:string};passage:string}>(rows:T[]) {
      let denied="";
      const reports=rows.map(row=>{
        const lines=[...directStatements(row.passage,true,true)];
        const claim=report(lines,row.passage),at=row.source.occurred_at;
        if (claim?.denied && at>denied) denied=at;
        const first=lines.length && completeReport(lines,row.passage) ? lines[0] : "";
        const place=scene.residence?.(first),lockout=scene.lockout?.(first);
        const correction=lines.length===1 ? scene.deniedLockout?.(first) : undefined;
        return {claim,row,at,place,lockout,correction};
      });
      // Denying a lockout can veto the link to a responder. It says
      // nothing about a separately stated reason for returning home.
      const active=reports.filter(item=>item.at>denied && !reports.some(other=>
        other.at>=item.at && item.lockout && other.correction?.includes(item.lockout)));
      const live=active.filter(item=>item.claim);
      if (!live.length || live.some(item=>item.row.passage!==live[0].row.passage)) return [];
      if (new Set(active.map(item=>item.place).filter(Boolean)).size>1) return [];
      return [live[0].row];
    },
  };
}
