import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";

function sequence() {
  const f=companionFixture();
  const put=(subject:string, predicate:string, object:string, day:number, prior?:string, correction=false) =>
    f.seed(object, at(day), subject+" "+predicate+" "+object,{
      kind:"assertion",scope:"user:alex",subject,predicate,object,
      ...(prior?{change:{type:correction?"correction" as const:"state_change" as const,target_ids:[prior]}}:{}),
    }).id;
  const origin=put("East Harbor", "led_by", "Sasha",1);
  const middle=put("East Harbor", "led_by", "River",4,origin);
  const latest=put("East Harbor", "led_by", "Morgan",11,middle);
  put("East Harbor","painted_by","Cass",13);
  put("Harbor","led_by","Reed",14);
  put("East Harbor West","led_by","Nico",15);
  return {...f, put,origin,middle,latest};
}

test("three handovers bind a named successor to the actual supported transition",async()=>{
  const f=sequence();
  try{
    for(const [query,expected] of [
      ["Who ran East Harbor before River?",f.origin],
      ["Whom did Morgan replace at East Harbor?",f.middle],
      ["Who was River’s predecessor at East Harbor?",f.origin],
      ["Who manages East Harbor now?",f.latest],
      ["Who is in charge of East Harbor?",f.latest],
    ]){
      const reply=await f.recall(query);
      expect(reply.memories.map(m=>m.id),query).toEqual([expected]);
      expect(reply.context.includes("HISTORICAL"),query).toBe(expected!==f.latest);
    }
    expect((await f.recall("Who led East Harbor before Ava?")).memories).toEqual([]);
    expect((await f.recall("Who ran East Harbor before Morgan?", at(5))).memories).toEqual([]);
    expect((await f.recall("Who leads East Harbor?",at(5))).memories.map(m=>m.id)).toEqual([f.middle]);
    const earlier=await f.recall("Who ran it before?",at(14),{recent_context:[{role:"assistant",content:"Morgan leads East Harbor."}]});
    expect(earlier.memories.map(m=>m.id)).toEqual([f.middle,f.origin]);
    f.remove("Morgan");
    expect((await f.recall("Who ran East Harbor before Morgan?")).memories).toEqual([]);
    expect((await f.recall("Who leads East Harbor?")).memories.map(m=>m.id)).toEqual([f.middle]);
  }finally{f.store.close();}
});

test("a correction never creates a predecessor, including when two unrelated people share a name",async()=>{
  const f=sequence();
  try{
    const wrong=f.put("South Hall","managed_by","Gray",1);
    f.put("South Hall","managed_by","Blue",10,wrong,true);
    expect((await f.recall("Who was Blue’s predecessor at South Hall?")).memories).toEqual([]);
    expect((await f.recall("Who was Blue’s predecessor at East Harbor?")).memories).toEqual([]);
    const active=await f.recall("Who manages South Hall?");
    expect(active.memories.map(m=>m.object)).toEqual(["Blue"]);
    expect(active.memories[0].corrections).toHaveLength(1);
  }finally{f.store.close();}
});

test("a storage question grounds the complete item without filling the packet with its other properties",async()=>{
  const f=sequence();
  try{
    const first=f.put("Spare lantern","kept_in","garden shed",1);
    const last=f.put("Spare lantern","kept_in","green cupboard",14,first);
    f.put("Spare lantern","purchased_from","local market",16);
    f.put("Lantern","kept_in","orange cupboard",17);
    for(const [query,id] of [
      ["I am heading outside. Do you remember where I left the spare lantern?",last],
      ["Where is my spare lantern now?",last],
      ["Where did I use to keep my spare lantern?",first],
      ["Where was my spare lantern before I moved it?",first],
      ["What was the spare lantern's former location?",first],
    ]){
      expect((await f.recall(query)).memories.map(m=>m.id),query).toEqual([id]);
    }
  }finally{f.store.close();}
});
