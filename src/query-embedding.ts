import type {MemoryInference} from './inference.ts';
import {validateVectors} from './inference.ts';
import {hash,canonical} from './store.ts';
import {ApiError} from './errors.ts';

// Cache inference only, never evidence or packets. A Memory instance belongs to
// one store/deployment; exact private authorization and provider identities are
// additionally part of each digest. No raw query or credential is retained.
export class QueryEmbeddingCache {
  private values=new Map<string,{expires:number,value:{vectors:number[][],model:string}}>();
  private pending=new Map<string,Promise<{vectors:number[][],model:string}>>();
  private identities=new WeakMap<object,number>();
  private sequence=0;
  constructor(private clock=()=>Date.now(),private ttl=60_000,private capacity=128,private maxPending=32) {}
  // A prompt can stop waiting without cancelling a request shared by other
  // callers. A late vector may warm this exact key, never an answer packet.
  async within(inference: MemoryInference, scope: unknown, query: string, waitMs?: number) {
    if (waitMs === undefined) return this.get(inference, scope, query);
    if (waitMs === 0) throw new ApiError(503, "lexical_only", "Embeddings omitted by caller");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError(503, "embedding_deadline", "Query embedding wait expired", true)), waitMs);
      });
      return await Promise.race([this.get(inference, scope, query, true), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  async get(inference:MemoryInference,scope:unknown,query:string,requireSlot=false) {
    for(const identity of [inference,inference.embed])if(!this.identities.has(identity))this.identities.set(identity,++this.sequence);
    const key=hash(canonical([scope,this.identities.get(inference),this.identities.get(inference.embed),inference.embeddingIdentity?.()??'instance-local',query]));
    const at=this.clock();
    for(const [k,v] of this.values)if(v.expires<=at)this.values.delete(k);
    const cached=this.values.get(key);
    const copy=(v:{vectors:number[][],model:string})=>({model:v.model,vectors:v.vectors.map(row=>[...row])});
    if(cached){this.values.delete(key);this.values.set(key,cached);return {...copy(cached.value),cache:'hit'};}
    const existing=this.pending.get(key);
    if(existing)return {...copy(await existing),cache:'coalesced'};
    const retain=this.pending.size<this.maxPending;
    if (requireSlot && !retain)
      throw new ApiError(503, "embedding_busy", "All bounded query embedding slots are occupied", true);
    const work=(async()=>{
      const result=await inference.embed([query]);
      // Disabled/empty results are not successful semantics and are never kept.
      if(!result.vectors.length)return result;
      const value=copy(validateVectors(result,1));
      if(retain){
        while(this.values.size>=this.capacity)this.values.delete(this.values.keys().next().value!);
        this.values.set(key,{expires:this.clock()+this.ttl,value});
      }
      return value;
    })();
    if(retain)this.pending.set(key,work);
    try{return {...copy(await work),cache:retain?'miss':'bypass'};}
    finally{if(retain)this.pending.delete(key);}
  }
}
