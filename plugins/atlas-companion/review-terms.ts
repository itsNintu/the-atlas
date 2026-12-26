// Features for the optional, offline draft reviewer. The caller checks length.
export function normalizeDraft(text:string) {
  return text.normalize("NFKC").toLowerCase().replace(/[‘’]/g,"'").replace(/\s+/g," ").trim();
}

export function draftTerms(reply:string) {
  const text=normalizeDraft(reply)
    .replace(/\bwon't\b/g,"will not").replace(/\b(?:can't|cannot)\b/g,"can not")
    .replace(/n't\b/g," not").replace(/'m\b/g," am").replace(/'ll\b/g," will")
    .replace(/'re\b/g," are").replace(/'ve\b/g," have").replace(/\b(it|that|what|there)'s\b/g,"$1 is");
  const terms=text.match(/[a-z]+(?:'[a-z]+)?|[?!.,;]|\d+/g)??[];
  const bag=new Set<string>();
  let negate=0,prev="^";
  for (const t of terms) {
    if ("?!.,;".includes(t) || t==="but") negate=0;
    bag.add(t);
    bag.add(prev+"_"+t);
    if (negate) {
      bag.add("!"+t);
      negate--;
    }
    if (/^(?:without|no|not|never|cannot|neither)$|n't$/.test(t)) negate=6;
    prev=t;
  }
  return [...bag];
}
