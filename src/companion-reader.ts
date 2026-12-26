import {queryTerms} from "./memory-index.ts";
import {eventWord,eventWords} from "./companion-bindings.ts";
import {proposalLanguage,relatedProposal} from "./companion-proposals.ts";

export type ReadRequest = { kind:"account"|"topics"; query:string; texts:readonly string[] };
export type Reader = {
  enabled(workspace:string,agent:string):boolean;
  score(request:ReadRequest,canSend:()=>boolean):Promise<readonly number[]|undefined>;
};

// An array can be present without supplying a score for every option.
// Treat missing entries, including holes in an in-process array, as failures.
export function validReaderScores(request:ReadRequest,scores:unknown):scores is number[] {
  return Array.isArray(scores) && scores.length===request.texts.length &&
    Array.from(scores).every(v=>Number.isFinite(v) && Math.abs(v)<=200);
}

const plain=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/[.!?,]/g," ").replace(/\s+/g," ").trim();
const delimiter=/[`\p{Quotation_Mark}<>{}\[\]\p{C}]/u;
const plainLine=(s:string)=>!delimiter.test(s.normalize("NFKC").replace(/(?<=[\p{L}\p{N}])['’](?=[\p{L}\p{N}])/gu,""));

// In a direct account, “the parents' cabin” can refer to “my parents”
// and “the cabin” in the question. Require both phrases, a single
// possessive and no other quotation marks, allowing ordinary contractions.
// Only inspect a copy. The original account is compared on both passes.
function accountLine(s:string,query:string) {
  if (plainLine(s)) return true;
  const text=s.toLowerCase();
  const pair=/\b(?:the|my|our) ([a-z]{2,31}s)['’] (?=([a-z]{3,32})\b)/.exec(text);
  if (!pair) return false;
  const rest=text.replace(pair[0]," ").replace(/(?<=[a-z])['’](?=(?:t|ve|re|m|ll|d|s)\b)/g,"");
  const q=" "+plain(query)+" ";
  return !delimiter.test(rest.normalize("NFKC")) && q.includes(" the "+pair[2]+" ") &&
    (q.includes(" my "+pair[1]+" ") || q.includes(" our "+pair[1]+" "));
}
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length && a.every((v,i)=>v===b[i]);

function cutoff(query:string,passage:string,existing:boolean) {
  const q=plain(query);
  const wh=q.match(/\b(?:whose|who|why|how|what|which|when|where)\b.*/)?.[0]??"";
  if (/^(?:what|which) (?:kind|type|sort) of\b/.test(wh)) return 9;
  // A noun before an embedded subject can name a requested category.
  // A matching setting and activity alone can confuse two categories.
  if (!existing && /\b(?:remember|recall|tell me|remind me(?: of)?) (?:what|which) (?!did |was |had |do |were |can |could |have |does |day |month |year |time )[a-z]+ (?:i|we) [a-z]+ /.test(q)) return 9;
  const field=!/^what (?:did|do|does|have|has|had|was|were|is|are)\b/.test(wh) &&
    wh.match(/^(?:what|which) (?:[\p{L}-]+ )?([\p{L}-]+) (?:did|do|does|have|has|had|was|were|is|are)\b/u)?.[1];
  if (field && eventWords(plain(passage)).has(eventWord(field))) return 9;
  if (!existing || field || /^what (?:is|was|were|are) (?:in|on|inside|the|my|our)\b/.test(wh)) return 3;
  if (/^(?:why|how (?!(?:much|many|long|old|far|high|often)\b)|what (?:(?:do|did|does|had|have|has)\b|[\p{L}-]+ (?:me|us)\b))/u.test(wh) ||
      /^(?:did|do|does|was|were|is|are|has|have|had)\b.*\bor\b/.test(q)) return -14;
  // A partial account may echo most of a detail question, earning a
  // strong word match without identifying the person, place or time.
  // With this much overlap, withhold the passage if the reader favors
  // no answer. Preserve the ordinary threshold for a paraphrase, or a yes/no
  // question with an incidental clause such as "when we left".
  const polar=/^(?:did|do|does|was|were|is|are|has|have|had|can|could|would|should|will)\b/.test(q);
  if (wh && (!polar || /^[a-z]+ you (?:remember|recall|know|tell me) (?:whose|who|why|how|what|which|when|where)\b/.test(q))) {
    const words=eventWords(plain(passage));
    const asked=[...new Set(queryTerms(q).map(eventWord))];
    const hits=asked.filter(term=>words.has(term)).length;
    if (hits>=3 && asked.length-hits<=1) return 0;
  }
  return -6;
}

// A small comparison can refine a direct owner question. Atlas
// supplies every permitted option. The reader supplies scores only. A
// second projection must independently reproduce the same choices.
export class Review {
  request?:ReadRequest;
  decision?:number;
  ambiguous=false;
  readonly proposal:ReturnType<typeof proposalLanguage>;
  constructor(readonly query:string, private readonly reader:Reader,revisit=false) {
    this.proposal=revisit ? "judgment" : plainLine(query) && !/[.!?].+\p{L}/u.test(query) &&
      query.trimEnd().endsWith("?") ? proposalLanguage(plain(query)) : undefined;
  }
  private choose(kind:ReadRequest["kind"], texts:readonly string[]) {
    if (this.ambiguous) return;
    if (!texts.length || texts.length>(kind==="account"?3:6) || !plainLine(this.query) ||
        texts.some(t=>t.length>(kind==="account"?1000:240) || !t ||
          !(kind==="account" ? accountLine(t,this.query) : plainLine(t)))) {
      if (this.request) this.ambiguous=true;
      return;
    }
    if (!this.request) {
      this.request=Object.freeze({kind,query:this.query,texts:Object.freeze([...texts])});
      return;
    }
    const r=this.request;
    if (r.kind!==kind || !same(r.texts,texts)) {this.ambiguous=true;return;}
    return this.decision;
  }
  comparable(passage:string){return accountLine(passage,this.query)}
  private checked=new WeakSet<object>();
  admit(source:object) { this.checked.add(source) }
  permitted(source:object) { return this.checked.has(source) }
  private initial?:boolean;
  private weak:readonly boolean[]=[];
  account(texts:readonly string[],existing:boolean,weak:readonly boolean[]=[]) {
    if (this.proposal) return;
    // Reprojection has to reproduce the strength of the lexical evidence
    // as well as the order and exact wording of the options.
    if (!this.request) this.weak=Object.freeze([...weak]);
    else if (weak.length!==this.weak.length || weak.some((v,i)=>v!==this.weak[i])) {this.ambiguous=true;return;}
    if (this.initial===undefined) this.initial=existing;
    if (existing!==this.initial) { this.ambiguous=true;return; }
    return this.choose("account",texts);
  }
  topics(titles:readonly string[]) {
    if (!this.proposal || this.proposal==="possible" && !relatedProposal(this.query,titles)) return;
    const index=this.choose("topics",titles);
    return index===undefined ? undefined : index<0 ? [] : [titles[index]];
  }
  get matched() { return this.request?.kind==="topics" && this.decision!=null && this.decision>=0; }
  async score(canSend:()=>boolean) {
    const r=this.request;
    if (!r || this.ambiguous) return false;
    let scores;
    try {
      if (!canSend()) return false;
      scores=await this.reader.score(r,canSend);
    } catch {return false;}
    if (!validReaderScores(r,scores)) return false;
    const [first,second]=scores.map((v,i)=>({v,i})).sort((a,b)=>b.v-a.v);
    if (r.kind==="account"){
      if(this.initial) {
        const initial=scores[0]>=cutoff(r.query,r.texts[0],true);
        // Overriding an ordinary match requires both a stronger absolute
        // score and a clear lead over every other eligible account.
        const changed=first.i>0 && first.v>=Math.max(6,cutoff(r.query,r.texts[first.i],false)) &&
          first.v-second.v>=5;
        this.decision=changed ? first.i : initial ? 0 : -1;
        return this.decision!==0;
      }
      const required=Math.max(this.weak[first.i]?6:0,cutoff(r.query,r.texts[first.i],false));
      this.decision=first.v>=required && (!second || first.v-second.v>=5) ? first.i : -1;
      return this.decision!==-1;
    }
    this.decision=first.v>=(second?9:12) && (!second || first.v-second.v>=6) ? first.i : -1;
    return true;
  }
}
