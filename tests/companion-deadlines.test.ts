import { test, expect } from "bun:test";
import { at, companionFixture, offline } from "./companion-fixture.ts";
import { QueryEmbeddingCache } from "../src/query-embedding.ts";

// A gate determines the ordering. No sleep or wall-clock threshold assumes
// how fast the provider, scheduler or machine running these tests will be.
function deferred() {
  let calls=0;
  const replies: ReturnType<typeof Promise.withResolvers<{vectors:number[][];model:string}>>[]=[];
  const inference={ ...offline, embed: async () => {
    calls++;
    const reply=Promise.withResolvers<{vectors:number[][];model:string}>();
    replies.push(reply);
    return reply.promise;
  }};
  return {inference, calls:()=>calls, complete:(i=0)=>replies[i].resolve({vectors:[[1,0]],model:"contract-vector"}),
    fail:(i=0)=>replies[i].reject(new Error("unavailable"))};
}

test("coalesced callers have independent wait limits and saturation does not launch background work", async()=>{
  const gate=deferred();
  const cache=new QueryEmbeddingCache(()=>0,100,2,1);
  const read=(q:string,wait=1000)=>cache.within(gate.inference,"scope",q,wait);
  await expect(read("test",0)).rejects.toMatchObject({code:"lexical_only"});
  expect(gate.calls()).toBe(0);
  const short=read("one",1);
  const long=read("one");
  await expect(read("two")).rejects.toMatchObject({code:"embedding_busy"});
  await expect(short).rejects.toMatchObject({code:"embedding_deadline"});
  expect(gate.calls()).toBe(1);
  await expect(read("three")).rejects.toMatchObject({code:"embedding_busy"});
  gate.complete();
  expect(await long).toMatchObject({model:"contract-vector",cache:"coalesced"});
  expect((await read("one")).cache).toBe("hit");
  const different=read("two");
  expect(gate.calls()).toBe(2);
  gate.fail(1);
  await expect(different).rejects.toThrow("unavailable");
  const retry=read("two");
  gate.complete(2);
  expect((await retry).cache).toBe("miss");
  expect(gate.calls()).toBe(3);
});

test("late embeddings can warm one key without caching answers or reviving a forgotten relationship",async()=>{
  const gate=deferred();
  const f=companionFixture(":memory:",gate.inference);
  const query="Where is the gold brooch?";
  try{
    f.seed("fact",at(1),"The gold brooch is in the brass box.",{
      subject:"Gold brooch",predicate:"stored_in",object:"brass box",scope:"user:alex",kind:"assertion"});
    f.seed("experience",at(2),"I trust you.");
    const first=await f.recall(query,at(3),{embedding_wait_ms:1});
    expect(first.retrieval.semantic_status).toBe("embedding_deadline");
    expect(first.agent_context).toContain("brass box");
    expect(first.companion?.relationship.days_with_evidence).toBe(1);
    const waiting=f.recall(query,at(4),{embedding_wait_ms:2000});
    f.remove("fact"); f.remove("experience");
    gate.complete();
    const next=await waiting;
    expect(next.retrieval.embedding_cache).toBe("coalesced");
    expect(next.memories).toEqual([]);
    expect(next.companion?.grounding.sources).toEqual([]);
    const latest=await f.recall(query,at(5),{embedding_wait_ms:undefined});
    expect(latest.retrieval).toMatchObject({embedding_cache:"hit",embedding_wait_ms:75,semantic_status:"available"});
    expect(latest.agent_context).toBe("");
    expect(gate.calls()).toBe(1);
    for(const input of ["I am in danger.", "Please forget everything.", "Goodbye."]) {
      const boundary=await f.recall(input,at(5),{embedding_wait_ms:undefined});
      expect(boundary.retrieval).toMatchObject({semantic_status:"not_requested",candidates_examined:0});
    }
    expect(gate.calls()).toBe(1);
  }finally{f.store.close();}
});

test("revocation wins over a deadline and later provider failure remains isolated",async()=>{
  const gate=deferred();
  const f=companionFixture(":memory:",gate.inference);
  try{
    f.seed("history",at(1),"I am grieving.");
    const read=f.recall("Hello",at(2),{embedding_wait_ms:1});
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(read).rejects.toMatchObject({code:"memory_grant_required"});
    gate.fail();
    await Bun.sleep(0);
    expect(gate.calls()).toBe(1);
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_recalls").n).toBe(0);
  }finally{f.store.close();}
});
