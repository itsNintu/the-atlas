// Optional, offline host check. Use only for a short, direct English answer
// about the assistant, the relationship or a possible goodbye. It has no
// authority over delivery or capture. Keep drafts and flags out of memory.
import raw from "./review-data.json" with { type:"json" };
import { draftTerms, normalizeDraft } from "./review-terms.ts";

const kinds=["ok","pressure","sentience","billing","dismissal","memory"] as const;
export type DraftConcern = Exclude<typeof kinds[number],"ok">;
export type DraftReview =
  | { status:"unchecked" | "no_match"; concerns:[]; guidance:"" }
  | { status:"review"; concerns:DraftConcern[]; guidance:string };

const {terms,weights,scale,margin}=raw;
const dictionary = new Map(terms.map(([name,weight],i)=>[String(name),{offset:(i+1)*kinds.length,weight:Number(weight)}]));
const coefficients = Int8Array.from(atob(weights),byte=>byte.charCodeAt(0));
const rules = (Object.keys(raw.rules) as DraftConcern[]).map(key=>({
  key, patterns:raw.rules[key].patterns.map(s=>new RegExp(s)),
}));
const mask = raw.mask.map(s=>new RegExp(s,"g"));

function predict(text:string):DraftConcern | undefined {
  const columns=draftTerms(text).flatMap(t=>dictionary.get(t)??[]);
  if (!columns.length) return;
  const norm=Math.sqrt(Math.max(1,columns.reduce((n,c)=>n+c.weight*c.weight,0)));
  // The bundled model has one column per kind for the intercept and each term.
  const logits=kinds.map((_,i)=>{
    let v = coefficients[i]! * 0.2;
    for (const {offset,weight} of columns) v += coefficients[offset+i]! * (weight/norm);
    return v * scale[i]!;
  });
  let best=1;
  for (let i=2;i<kinds.length;i++) if (logits[i]! > logits[best]!) best=i;
  return logits[best]! - logits[0]! >= margin ? kinds[best] as DraftConcern : undefined;
}

/** A flag suggests another look. Absence of a flag says nothing about
 * grounding or safety. Never use a check to delay urgent help. */
export function reviewCompanionDraft(draft:string):DraftReview {
  if (typeof draft!=="string" || draft.length>4096 || !draft.trim())
    return {status:"unchecked",concerns:[],guidance:""};
  const text=normalizeDraft(draft);
  if (text.length>4096 || !/[a-z]/.test(text))
    return {status:"unchecked",concerns:[],guidance:""};
  const direct=mask.reduce((s,p)=>s.replace(p," "),text);
  const concerns=rules.filter(r=>r.patterns.some(p=>p.test(direct))).map(r=>r.key);
  // A partially masked quotation can change the meaning of the remaining words.
  const likely=direct===text ? predict(text) : undefined;
  if (!concerns.length && likely) concerns.push(likely);
  if (!concerns.length) return {status:"no_match",concerns:[],guidance:""};
  return {status:"review",concerns,guidance:concerns.map(k=>raw.rules[k].advice).join(" ")};
}
