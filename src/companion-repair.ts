import { experienceAssertion, experienceStatements, readTurn, reservationStatements } from "./companion-cues.ts";
import { verbRoot } from "./companion-bindings.ts";
import { concernWithoutRepair } from "./companion-state.ts";
import type { Citation, Encounter } from "./companion-evidence.ts";

// Private text is used only during projection. Never put a speaker's words
// or the topic of a breach in the structured relationship, even for an owner.
export type RepairSource = Encounter & { passage:string; excerpt:string };
const markers = {
  rupture:/\b(?:trust you|rely on you|count on you|hate you|hurt me|lied to me|let me down|betrayed me|by you|(?:with|at) you|in confidence|(?:my|your|our|a) (?:trust|boundar(?:y|ies)|agreement|request|promise))\b/,
  repair:/\b(?:forgive you|accept your apology|trust you again|make (?:it right|things right|amends|up)|(?:okay|good) now)\b/,
  apology:/\b(?:apology|apologi[sz]e|sorry|wrong)\b/,
  trust:/\b(?:trust you|count on you|earned my trust|(?:with|to) you)\b/,
};
type Act = keyof typeof markers;
const steps = ["trust","repair","apology"] as const;
const objections = [
  /\b(?:issue|harm|privacy|breach|concern|matter|damage|problem|hurt|argument|dispute)\b.{0,120}\b(?:(?:is|remains?|seems?|feels?|still) (?:still )?(?:open|unresolved|unsettled)|(?:isn't|is not|not yet) (?:resolved|settled|fixed|over))\b/,
  /\bi (?:still )?(?:do not|don't|did not|didn't|can't|cannot|haven't|have not|would never|will never|won't|am not ready to) (?:trust|forgive|forgiven) you\b/,
  /\b(?:i'm not ready to (?:trust|forgive) you|we(?:'re| are) (?:still )?not (?:good|okay)|we aren't (?:good|okay))\b/,
  /\bnot (?:for|about|when it comes to)\b/,
];
function withheld(row:RepairSource, agent:string) {
  for (const line of reservationStatements(row.excerpt,agent))
    if (objections.some(pattern=>pattern.test(line))) return true;
  return false;
}
const generic = /^(?:it|this|that|everything|general|all of (?:this|it|that)|what (?:you|we|i) (?:did|said)|what happened|the way (?:i|you) (?:acted|behaved))$/;
const disclosure = /^(?:you )?(?:reveal(?:ing|ed)|shar(?:ing|ed)|disclos(?:ing|ed)|leak(?:ing|ed)) /;
const action = /^(?:(?:you )?(?:miss(?:ing|ed)|skip(?:ping|ped)) |(?:a |the )?(?:fight|argument|dispute) (?:over|about) )/;
const filler = new Set("the a an of to by you i we is are was were be for about with again still earlier at on in it this that from".split(" "));

// The same action can be described in the past tense when reporting
// a hurt and as a gerund when acknowledging it. Compare both arguments
// intact. Neither the owner, destination nor a numbered item can change.
const act=/^(?:you ([a-z]{2,24}ed|put|sent|wrote|sold|brought|told)|([a-z]{2,24}ing)) (.+)$/;
const subjectAndPlace=/^((?:my|our|the) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4}?) (in|on|into|to|from|at|with|for) ((?:the|my|our|a|an) [\p{L}\p{N}'-]+(?: [\p{L}\p{N}'-]+){0,4})$/u;
const permission=/ (?:without (?:asking(?: me)?|(?:my |our )?(?:permission|consent))|after i (?:asked|told) you (?:not to|to (?:leave|keep) (?:it|that) out))$/;
function incidentKey(subject:string) {
  if (disclosure.test(subject)) return;
  const clause=act.exec(subject);
  if (!clause) return;
  const terms=subjectAndPlace.exec(clause[3].replace(permission,""));
  if (!terms || /\b(?:another|else|someone|i|you|they|he|she|and|or|but|because|while|if|not|never|again|then)\b/.test(terms[0])) return;
  const verb=(clause[1]??clause[2]).replace(/^used$/,"using").replace(/^told$/,"telling").replace(/ied$/,"ying");
  return ["",verbRoot(verb),terms[1],terms[2],terms[3]].join("|");
}

// Require a literal issue when the person names one. Differences in owner,
// number or qualifier matter. Vague references address the open concern
// only if there is one issue they could refer to.
function key(subject:string) {
  const detail=incidentKey(subject);
  if (detail) return detail;
  const clean=subject.replace(disclosure,"disclosure ").replace(action,"");
  return (clean.match(/[\p{L}\p{N}']+/gu)??[]).filter(s=>!filler.has(s)).join(" ");
}
function references(issue:string) {
  // A bare reference to a disclosure can omit the action. Keep the entire
  // object and its qualifiers, e.g. a work address stays distinct from home.
  if (!issue.startsWith("disclosure ")) return [issue];
  const object=issue.slice("disclosure ".length);
  return object.startsWith("my ") ? [issue,object,object.slice(3)] : [issue,object];
}
function matchingIssue(issue:string, subjects:Map<string,Citation>) {
  for (const name of references(issue)) if (subjects.has(name)) return subjects.get(name);
}
function scopes(rows:RepairSource[], cue:Act, agent:string,loss?:Map<string,Citation>) {
  const subjects=new Map<string,Citation>();
  for (const row of rows) {
    if (!row.cues.includes(cue)) continue;
    const lines=[...experienceStatements(row.passage,agent)].filter(s=>experienceAssertion(s,agent));
    for (const sentence of lines) {
      // A vocative can interrupt or follow a specific issue. Remove only
      // the verified recipient here so “Wren, for the typo” stays specific.
      const line=sentence.replace(/ *[,–—] *@?([\w-]+)(?= *[,–—]|$)/g,
        (whole,name:string)=>name===agent ? "" : whole);
      for (const part of line.split(/(?:,? (?:but|and|yet) |[,\u2014\u2013] *)(?=(?:i|you|we|he|she|they)\b)/)) {
        const found=markers[cue].exec(part);
        if (!found) continue;
        // One direct statement cannot authenticate a target inside a
        // different speaker's clause, a hypothetical or a denial.
        if ((lines.length>1 || part!==line || /[,\u2014\u2013]| (?:but|and|yet) /.test(part)) &&
            !readTurn(part).cues.includes(cue)) continue;
        const rest=part.slice(found.index+found[0].length).replace(/^[ ,—]+/,"");
        const named=/^(?:(?:but|just|only|specifically|again|this once|now) ){0,4}(?:for|with|about|on|over|after|when|by|because|regarding|as to|to|at|in|during|concerning|around|as|when it comes to) (.+)$/.exec(rest)?.[1];
        if (named) {
          const issue=generic.test(named) ? "?" : key(named)||"?";
          subjects.set(issue,row.source);
          if (issue!=="?" && /^i (?:don't|do not|can't|cannot|no longer) trust you with /.test(part))
            loss?.set(issue,row.source);
        }
      }
    }
  }
  return subjects;
}

// An abbreviated reference needs more than overlapping words. Require
// an explicit, unqualified return of trust alongside the person's own
// forgiveness of a single prior action. An omitted adjective can leave
// the same object. A new adjective, owner, destination or number cannot.
function shorter(full:string,short:string) {
  if (full===short) return true;
  const [owner,...noun]=full.split(" ");
  const [same,word,more]=short.split(" ");
  if (owner!==same || more || !word || noun.length<2 ||
      /\b(?:first|second|third|last|next|other|another|former|current|new|previous|\w*\d\w*)\b/.test(full)) return false;
  // A name can have a value after it. Keep that value if it is
  // included in the later reference and do not confuse it with an owner.
  return noun.at(-1)===word || /^(?:name|nickname|pseudonym|alias|title)$/.test(word) && noun.at(-2)===word;
}
function renewedIncident(subjects:Map<string,Citation>,known:Map<string,Encounter>,rows:RepairSource[],agent:string) {
  if (subjects.size!==1) return;
  const [[short,source]]=subjects;
  if (!short.startsWith("|") || known.has(short)) return;
  const prior=[...known.keys()].filter(name=>name.startsWith("|"));
  if (prior.length!==1) return;
  const [,action,item,relation,where]=prior[0].split("|");
  const [,verb,object,prep,location]=short.split("|");
  if (action!==verb || prep!==relation || !shorter(item,object) || !shorter(where,location)) return;
  const row=rows.find(v=>v.source===source);
  if (!row?.cues.includes("trust")) return;
  const statements=[...experienceStatements(row.passage,agent)].filter(s=>experienceAssertion(s,agent));
  if (statements.some(line=>/^i (?:forgive you|accept your apology) for /.test(line)) &&
      statements.includes("i trust you again")) subjects.set(prior[0],source);
}

// An explicit step on one issue followed by “I trust you” is not a
// blanket pardon. Apply that trust to the same issue. A loss of confidence
// reported as part of that same account can also be acknowledged, never
// another incident merely because it appeared in the same turn.
function renewedTrust(repair:Map<string,Citation>,open:Set<string>|Map<string,Encounter>,known:Map<string,Encounter>,loss:Map<string,Citation>) {
  const resolved=new Set<Citation>();
  for (const issue of open.keys()) if (matchingIssue(issue,repair)) resolved.add(known.get(issue)!.source);
  return (issue:string)=>!!matchingIssue(issue,repair) ||
    (open.size===1 && repair.has("?")) ||
    (resolved.has(known.get(issue)!.source) && loss.get(issue)===known.get(issue)!.source);
}

type Outcome = { cue:typeof steps[number]; entry:Encounter; handles:string[]; subjects:Map<string,Citation> };
export type PartialStep = { cue:"repair"|"trust"; source:Citation; addressed:Citation; remaining:Citation };

// A gesture can matter for one concern without resolving a different
// one. Keep the actual passages' citations, even when another part of
// the same message also supplied a signal. Ambiguous references do not
// establish a second concern.
function partial({cue,handles,subjects}:Outcome, pending:Set<string>, known:Map<string,Encounter>) {
  if (cue==="apology" || !handles.length || !pending.size) return;
  const named=(issue:string)=>!!issue && issue!=="?";
  const newest=(a:string,b:string)=>known.get(b)!.source.occurred_at.localeCompare(known.get(a)!.source.occurred_at)
    || a.localeCompare(b);
  const issue=handles.filter(named).sort(newest)[0];
  if (!issue) return;
  const source=matchingIssue(issue,subjects);
  const names=references(issue);
  const other=[...pending].filter(named).sort(newest).find(key=>!references(key).some(s=>names.includes(s)));
  if (source && other) return {cue,source,addressed:known.get(issue)!.source,remaining:known.get(other)!.source};
}

// Keep the usual interpretation of unqualified forgiveness. A repair or a
// renewed expression of trust specifically about a different topic cannot
// also close this concern. If only some issues were addressed, continue to
// leave room for the others. Simultaneous replies have no implied ordering.
export function relationshipEvidence(groups:RepairSource[][], agent:string, retrospective=false, listeningAt?:string) {
  const joined:{rows:RepairSource[];entry:Encounter}[]=groups.map(rows=>{
    const cues=[...new Set(rows.flatMap(v=>v.cues))];
    const directedThanks=rows.some(v=>v.directedThanks && v.cues.includes("gratitude"));
    const opposesConduct=rows.some(v=>v.opposesConduct && v.cues.includes("aversion"));
    const treatedUnfairly=rows.some(v=>v.treatedUnfairly && v.cues.includes("unfairness"));
    const signalSources=rows.length===1 ? undefined : Object.fromEntries(cues.map(c=>[
      c,rows.find(r=>r.cues.includes(c) && (c!=="gratitude" || !directedThanks || r.directedThanks)
        && (c!=="unfairness" || !treatedUnfairly || r.treatedUnfairly)
        && (c!=="aversion" || !opposesConduct || r.opposesConduct))!.source,
    ]));
    return {rows,entry:{
      source:rows[0].source, related:rows.slice(1).map(v=>v.source),
      cues, signalSources, confidence:Math.min(...rows.map(v=>v.confidence)),directedThanks,opposesConduct,treatedUnfairly,
    }};
  });
  // Only a direct acknowledgement can close a concern. The other topics
  // remain useful briefly so a later, unrelated apology cannot hasten healing.
  const pending=new Set<string>();
  const known=new Map<string,Encounter>();
  const loss=new Map<string,Citation>();
  const progress:PartialStep[]=[];
  for (const [date,group] of Map.groupBy(joined,x=>x.entry.source.occurred_at)) {
    const updates:Outcome[]=[], next=new Map<string,Encounter>();
    for (const {entry,rows} of group) {
      if (entry.source.role!=="user") continue;
      if (entry.cues.includes("rupture")) {
        const topics=scopes(rows,"rupture",agent,loss);
        if (!topics.size) topics.set("",entry.source);
        for (const [issue,source] of topics) {
          const prior=next.get(issue);
          if (!prior || prior.confidence<entry.confidence) next.set(issue,{...entry,source});
        }
      }
      if (!known.size || !steps.some(c=>entry.cues.includes(c) && (c!=="trust" || pending.size))) continue;
      // Don't let a distant concern block new trust forever. Apply the same
      // time rule as a direct question about the relationship.
      if (!retrospective) for (const [issue,prior] of known) if (!concernWithoutRepair([prior],date)) {
        known.delete(issue);
        pending.delete(issue);
      }
      if (!known.size) continue;
      const veto=rows.some(row=>withheld(row,agent));
      const open=pending.size ? pending : known;
      const repair=entry.cues.includes("repair") ? scopes(rows,"repair",agent) : undefined;
      if (!veto && repair) renewedIncident(repair,known,rows,agent);
      for (const cue of steps) {
        if (!entry.cues.includes(cue) || (!pending.size && cue==="trust")) continue;
        const subjects=cue==="repair" ? repair! : scopes(rows,cue,agent);
        const limited=cue==="trust" && !subjects.size && repair?.size ? renewedTrust(repair,open,known,loss) : undefined;
        const handles = veto ? [] : [...open.keys()].filter(limited ?? (issue=>!subjects.size ||
          (open.size===1 && subjects.has("?")) || (!!issue && issue!=="?" && !!matchingIssue(issue,subjects))));
        updates.push({cue,entry,handles,subjects});
      }
    }
    for (const {cue,handles} of updates) if (cue!=="apology") for (const issue of handles) pending.delete(issue);
    // Reserve partial steps for explicit reflection. They cannot increase
    // general trust or affection. A new or simultaneous hurt takes priority.
    if (next.size && !retrospective) progress.length=0;
    for (const update of updates) {
      const {entry,cue,handles}=update;
      const step=!next.size && partial(update,pending,known);
      if (step) progress.push(step);
      // With a named match and an unnamed concern still pending, it
      // is safe to mention the matching step in a dated account. It
      // still cannot raise trust or close another issue in the model.
      if (!handles.length || (!retrospective && cue!=="apology" && pending.size))
        entry.cues=entry.cues.filter(c=>c!==cue);
    }
    for (const [issue,entry] of next) {
      pending.add(issue);
      known.set(issue,entry);
    }
  }
  // Bookend a longer series. Ties depend on signals and dates, never IDs.
  progress.sort((a,b)=>a.source.occurred_at.localeCompare(b.source.occurred_at) ||
    a.cue.localeCompare(b.cue) || a.addressed.occurred_at.localeCompare(b.addressed.occurred_at) ||
    a.remaining.occurred_at.localeCompare(b.remaining.occurred_at));
  // A later, resolved incident cannot stand in for the still-open one.
  // Keep only its citation and apply the same age limit as a welcome.
  let listeningSource:Citation|undefined;
  if (listeningAt) for (const issue of pending) {
    const entry=known.get(issue)!;
    const source=issue ? entry.source : entry.signalSources?.rupture ?? entry.source;
    if ((!listeningSource || source.occurred_at>listeningSource.occurred_at) && concernWithoutRepair([entry],listeningAt))
      listeningSource=source;
  }
  return {experiences:joined.map(v=>v.entry),...(listeningSource ? {listeningSource} : {}),
    partialSteps:!retrospective && progress.length>2 ? [progress[0],progress.at(-1)!] : progress};
}
