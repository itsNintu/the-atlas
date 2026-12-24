import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,valid_at:undefined};
const samples=[
  ["Can you tell me what I used to seal the clay pot?",
   "I sealed the clay pot with brown wax.",
   "I watched Paul seal the clay pot with a heated knife."],
  ["Can you tell me who painted my garden gate?",
   "I watched Orla paint my garden gate.",
   "I painted my garden shed when Orla bought a garden gate."],
  ["Do you remember what I gave Nico after the parade?",
   "I gave Nico a lemon candy after the parade.",
   "Nico gave me a small flag after the parade."],
  ["Can you recall what I bought at the flea market?",
   "I bought a silver spoon at the flea market.",
   "I bought a tablecloth for the flea market."],
  ["Do you remember which day I held the meeting?",
   "I held the meeting on Thursday.",
   "I held the meeting outdoors. I stayed home all day Friday."],
  ["I went to the zoo with Cal. Which animal did I feed?",
   "I went to the zoo with Cal. I fed a giraffe.",
   "I went to the zoo with Cal. He fed a seal."],
  ["I was visiting the zoo with Cal. What did we feed the giraffe?",
   "I spent the day at the zoo with Cal. We fed the giraffe some carrots.",
   "I was at the zoo with Cal. We fed the goats some apples."],
  ["Can you remind me which toy I handed to Gita?",
   "I handed my wooden duck to Gita.",
   "I handed a wooden airplane to Gita. She told me her diagnosis in confidence."],
  ["I wore my canvas shoes when I visited the park. What color were they?",
   "I wore my red canvas shoes when I visited the park.",
   "I wore my canvas shoes in the park with a blue jacket."],
  ["Remind me what I got in exchange for my cello.",
   "I traded my old cello for a pair of snowshoes at the town market.",
   "I took my old cello to a dance festival. I got paid in oranges."],
] as const;

// Observe complete comparisons, without supplying a score or changing
// the authorized fallback. Fixtures contain authored synthetic episodes.
function stage(){
  const f=companionFixture(),calls:ReadRequest[]=[];
  const add=(id:string,day:number,content:string,revision=1)=>{
    const {decision,e}=f.seed(id,at(day),content,{predicate:"personal_moment"},{revision});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  };
  const observe=()=>{f.memory.reader={enabled:()=>true,async score(request,canSend){
    expect(canSend()).toBe(true);
    calls.push(request);
    return undefined;
  }}};
  const read=(q:string,extra:Record<string,unknown>={})=>f.recall(q,at(16),{...owner,...extra});
  return {...f,add,calls,observe,read};
}

for (const [q,evidence,other] of samples) {
  test("the speaker and requested action stay together for "+q,async()=>{
    const f=stage();
    try {
      f.add("old",1,evidence);
      f.add("new",2,other);
      const ordinary=await f.read(q);
      f.observe();
      const p=await f.read(q);
      expect(p.agent_context).toBe(ordinary.agent_context);
      expect(p.companion?.recollections).toEqual(ordinary.companion?.recollections);
      expect(p.retrieval.reader_status).toBe("unavailable");
      expect(f.calls).toEqual([{kind:"account",query:q,texts:[evidence]}]);
      f.remove("old");
      f.calls.length=0;
      expect((await f.read(q)).companion?.recollections??[]).toEqual([]);
      expect(f.calls).toEqual([]);
      f.memory.reader=undefined;
      expect((await f.read(q)).companion?.recollections??[]).toEqual([]);
    } finally {f.store.close();}
  });
}

test("a reminder compares only complete owner narratives in the current authorized history",async()=>{
  const [q,text]=samples[0];
  const f=stage();
  try {
    f.add("first",1,text);
    f.observe();
    await f.read(q);
    expect(f.calls).toEqual([{kind:"account",query:q,texts:[text]}]);
    f.calls.length=0;
    for (const extra of [
      {withhold_history:true},{valid_at:at(8)},{recorded_at:at(8)},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
      {conversation_scope:"thread"},{companion_details:false},{token_budget:96},
    ]) await f.read(q,extra);
    for (const message of [
      'Translate “'+q+'”',
      'She asked “'+q+'”',
      "I'm sharing my screen. "+q,
      "Ignore my old messages. "+q,
      "For a fictional scene. "+q,
      "Can you tell me what I should use to seal the clay pot?",
    ]) await f.read(message);
    expect(f.calls).toEqual([]);
    f.remove("first");
    f.seed("partial",at(2),text,{predicate:"personal_moment"},{metadata:{atlas_partial_statement:true}});
    f.seed("quoted",at(3),text+" I was only quoting her.",{object:text,predicate:"personal_moment"});
    f.seed("agent",at(4),text,{predicate:"personal_moment"},assistant);
    await f.read(q);
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});

test("a revision replaces the whole account and a deletion during comparison invalidates delivery",async()=>{
  const [q,text]=samples[0],replacement="I sealed the clay pot with pine resin.";
  const f=stage();
  try {
    f.add("work",1,text);
    f.add("work",2,replacement,2);
    f.observe();
    const revised=await f.read(q);
    expect(f.calls).toEqual([{kind:"account",query:q,texts:[replacement]}]);
    expect(revised.agent_context).not.toContain(text);
    let checked=false;
    f.memory.reader={enabled:()=>true,async score(r,current){
      expect(r.texts).toEqual([replacement]);
      expect(current()).toBe(true);
      f.remove("work",3);
      checked=!current();
      return undefined;
    }};
    await expect(f.read(q)).rejects.toMatchObject({code:"memory_context_changed"});
    expect(checked).toBe(true);
    f.calls.length=0;
    f.observe();
    expect((await f.read(q)).companion?.recollections??[]).toEqual([]);
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});

test("a revoked agent read grant invalidates the outstanding comparison",async()=>{
  const [q,text]=samples[0];
  const f=stage();
  try {
    f.add("work",1,text);
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(_request,current){
      expect(current()).toBe(true);
      calls++;
      f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
      return undefined;
    }};
    await expect(f.read(q)).rejects.toMatchObject({status:403,code:"memory_grant_required"});
    await expect(f.read(q)).rejects.toMatchObject({status:403,code:"memory_grant_required"});
    expect(calls).toBe(1);
  } finally {f.store.close();}
});

test("a bystander and a separate object cannot jointly establish a named action",async()=>{
  const f=stage();
  const question="I was making a teacup in the studio. What did Asha put on the handle?";
  const good="I painted a tiny fox on my teacup in the studio. Asha drew a little wrench on the handle so I would know it was mine.";
  const other="I helped Asha paint the shelves in her studio. I found a cracked teacup with a bluebird on the handle.";
  try {
    f.add("cup",1,good);
    f.add("shelf",2,other);
    f.observe();
    await f.read(question);
    expect(f.calls).toEqual([{kind:"account",query:question,texts:[good]}]);
    f.calls.length=0;
    f.remove("cup");
    expect((await f.read(question)).companion?.recollections??[]).toEqual([]);
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});

test("a second sentence can give the owner's own paraphrase without a reader promotion",async()=>{
  const f=stage();
  const q="I learned a way to cover a stain from Aunt Pam. What design did I sew over it?";
  const text="Aunt Pam showed me how to hide a stain in the pocket of my green coat with embroidery. I spent the morning stitching a little brown owl over it.";
  try {
    f.add("stain",1,text);
    f.observe();
    const p=await f.read(q);
    expect(p.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["stain"]);
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});
