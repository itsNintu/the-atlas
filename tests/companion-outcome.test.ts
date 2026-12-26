import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

function history() {
  const f=companionFixture();
  const add=(id:string,day:number,content:string,options={})=>{
    const claim={kind:"episode" as const,subject:"Speaker",predicate:"personal_moment",
      object:content,object_entity:false,scope:"agent:wren"};
    expect(companionEpisodeAllowed(claim,{role:"user",agent_id:"wren",author_id:"alex",content}),content).toBe(true);
    return f.seed(id,at(day),content,claim,options);
  };
  const read=async(query:string,expected="",extra={})=>{
    const result=await f.memory.recall(f.actor,{agent_id:"wren",thread_id:"home",companion:true,
      companion_details:true,unverified_speaker:false,embedding_wait_ms:0,query,...extra});
    expect(result.companion?.recollections?.map(r=>r.source.event_id)??[],query+" / "+JSON.stringify(extra))
      .toEqual(expected?[expected]:[]);
    expect(result.tokens_used).toBe(memoryTokens(result.agent_context??""));
    return result;
  };
  return {...f,add,read};
}

const request="Who ended up leading the walk at my reunion?";
const proposed="I asked Asha to lead the walk at my reunion.";
const completed="At the reunion I led the walk myself because Asha had to leave.";
const choice="Did I go through with my recital at the festival?";
const signed="I put my name down for a recital in the spring festival.";
const declined="I pulled out of the recital after all. I helped put the chairs away instead.";

test("an invitation or signup identifies the event but never proves what happened",async()=>{
  for (const [query,plan,actual] of [[request,proposed,completed],[choice,signed,declined],
    ["Who finally built the float for our parade?","We agreed to build the float for our parade.",
     "We built the float for the parade."],
    ["Did we follow through on our workshop at the conference?","We signed up for a workshop at the autumn conference.",
      "We went through with the workshop after all."]]) {
    const f=history();
    try {
      f.add("plan",2,plan);
      await f.read(query);
      f.add("result",6,actual);
      const full=await f.read(query,"result");
      expect(full.companion?.recollections).toMatchObject([{matched_by:{event_id:"plan"},via:"association"}]);
      expect(full.agent_context).toContain(actual);
      expect(full.agent_context).not.toContain(plan);
      f.remove("result");
      await f.read(query);
      f.add("again",7,actual);
      await f.read(query,"again");
      f.remove("plan");
      await f.read(query);
    } finally { f.store.close(); }
  }
});

test("the actor, action, complete item and occasion have to agree",async()=>{
  const f=history();
  try {
    f.add("suggestion",1,proposed);
    f.add("different",3,"Asha led the walk at my fundraiser.");
    f.add("other",4,"I planned the walk at my reunion.");
    f.add("similar",5,"I led the dawn walk at my reunion.");
    await f.read(request);
    f.add("actual",6,"Suri led the walk at my reunion.");
    for (const q of [request,"Who led the walk at my reunion in the end?",
      "Who actually led the walk at my reunion?","Did Suri end up leading the walk at my reunion?"])
      expect((await f.read(q,"actual")).companion?.recollections?.[0].matched_by).toBeUndefined();
    for (const q of ["Did I end up leading the walk at my reunion?",
      "Did we end up leading the walk at my reunion?","Did Asha end up leading the walk at my reunion?",
      "Who ended up leading the walk at our reunion?","Who ended up leading the guided walk at my reunion?"])
      await f.read(q);
    f.add("disputed",8,"Noor led the walk at my reunion.");
    await f.read(request);
    f.remove("disputed");
    await f.read(request,"actual");
    f.add("other-actor",9,"I didn't lead the walk at my reunion.");
    await f.read("Did I end up leading the walk at my reunion?","other-actor");
  } finally { f.store.close(); }
});

test("ambiguous or later signups and uncertain accounts cannot settle an outcome",async()=>{
  const f=history();
  try {
    f.add("none",1,"I nearly pulled out of the recital after all.");
    f.add("first",2,signed);
    f.add("same-day",6,"I registered for a recital in the winter festival.");
    f.add("later",8,"I signed up for a recital in the music festival.");
    f.add("other",3,"Kai pulled out of the recital at my festival.");
    f.add("unrelated",4,"I completed my recital at the theatre.");
    f.add("hesitation",5,"I pulled out of the recital. I might be misremembering.");
    await f.read(choice);
    f.add("drop",6,declined);
    await f.read(choice);
    f.remove("first");
    await f.read(choice);
    f.remove("later");
    await f.read(choice);
    f.add("earlier",3,signed);
    f.remove("same-day");
    await f.read(choice,"drop");
    f.add("correction",9,"I was wrong about the recital.");
    await f.read(choice);
    f.remove("correction");
    await f.read(choice,"drop");
  } finally { f.store.close(); }
});

test("withdrawal wins a tie, fresh support restores an answer, and erasure rechecks both",async()=>{
  const f=history();
  const q="Who ended up carrying the banner at our march?";
  try {
    f.add("initial",1,"I carried the banner at our march.");
    await f.read(q,"initial");
    f.add("withdraw",5,"I was wrong about the banner.");
    await f.read(q);
    f.add("tie",5,"Cora carried the banner at our march.");
    await f.read(q);
    f.add("next",6,"Omar carried the banner at our march.");
    await f.read(q,"next");
    f.remove("next");
    await f.read(q);
    f.remove("tie");
    f.remove("withdraw");
    await f.read(q,"initial");
    f.event("initial","I was on crutches at our march.",at(8),{revision:2});
    await f.read(q);
  } finally { f.store.close(); }
});

test("only an eligible private current read can return a complete outcome",async()=>{
  const f=history();
  try {
    f.add("planned",2,proposed);
    f.add("done",4,completed);
    const full=await f.read(request,"done");
    for (const extra of [
      {token_budget:0},{token_budget:full.tokens_used-1},{companion_details:false},
      {withhold_history:true},{session_start:true},{conversation_scope:"thread"},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
      {reply_style:"task"},{valid_at:at(10)},{recorded_at:full.recorded_at},
      {recent_context:[{role:"user",content:"Proofread the next question."}]},
      {recent_context:[{role:"user",content:"I'm screen sharing."}]},
    ]) expect(JSON.stringify(await f.read(request,"",extra))).not.toContain(completed);
    await f.read(request,"done",{token_budget:full.tokens_used});
    for(const frame of ["Translate this. ","I am sharing my screen. ","Don't use my history. "])
      await f.read(frame+request);
    f.store.run("UPDATE memory_events SET content=NULL WHERE event_id='done'");
    await f.read(request);
  } finally {f.store.close();}
});

test("incomplete evidence, overfull source windows and extra private sentences fail closed",async()=>{
  const f=history();
  try {
    f.add("offer",1,proposed);
    f.add("aside",2,"I led the walk at my reunion. I gave my aunt a lift to the clinic.");
    f.add("maybe",3,"I led the walk at my reunion. I might be mixing up the occasions.");
    await f.read(request);
    f.add("result",4,"I led the walk at my reunion.");
    await f.read(request,"result");
    for(let i=0;i<25;i++) f.add("more"+i,6,"I took a walk near marker "+i+" on the beach.");
    await f.read(request);
  } finally {f.store.close();}
});

test("unrelated details or a competing report prevent disclosure",async()=>{
  const f=history();
  try {
    f.add("plan",1,proposed);
    for(const [i,passage] of [
      "I led the walk at my reunion because my cousin has cancer.",
      "I led the walk at my reunion because Asha had surgery.",
      "I led the walk at my reunion because Asha had to leave because of an accident.",
      "I led the walk at my reunion. I paid a therapist instead.",
      "I led the walk at my reunion. I gave her the money and sent it by post.",
    ].entries()) {
      const id="extra"+i;
      f.add(id,2,passage);
      expect(JSON.stringify(await f.read(request))).not.toContain(passage);
      f.remove(id);
    }
    f.add("clean",3,"My sister led the walk at my reunion.");
    await f.read(request,"clean");
    f.add("other",4,"Noor led the walk at my reunion. She handled the maps.");
    await f.read(request);
    f.remove("other");
    await f.read(request,"clean");
  } finally {f.store.close();}
});

test("a competing proposal or a later correction defeats a partial association",async()=>{
  const f=history();
  try {
    f.add("earlier",1,proposed);
    f.add("competitor",2,"I asked Lee to lead a walk at our barn.");
    f.add("short",3,"In the end I led the walk.");
    await f.read(request);
    f.remove("competitor");
    await f.read(request,"short");
    for(const [i,correction] of [
      "I completely misremembered who led the walk.",
      "I got the walk wrong.",
      "Actually I remembered the walk incorrectly.",
      "I retract my claim about the walk.",
    ].entries()) {
      const id="reset"+i;
      f.add(id,4,correction);
      await f.read(request);
      f.remove(id);
      await f.read(request,"short");
    }
  } finally {f.store.close();}
});

test("later corrections can change the actor or repudiate an earlier result",async()=>{
  const f=history();
  const whose="Did I end up leading the walk at my reunion?";
  try {
    f.add("report",1,"I led the walk at my reunion.");
    f.add("separate",2,"Actually, Noor led the walk at my fundraiser.");
    for(const q of [request,whose]) await f.read(q,"report");
    for(const [i,content] of [
      "Actually, Noor led the walk at my reunion.",
      "No, Noor led the walk at my reunion.",
      "I made a mistake about the walk.",
      "I wasn't the one who led the walk.",
      "My story about the walk was wrong.",
    ].entries()) {
      const id="changed"+i;
      f.add(id,3,content);
      for(const q of [request,whose]) await f.read(q);
      f.remove(id);
      await f.read(request,"report");
    }
  } finally {f.store.close();}
});

test("a later denial of a commitment can refer to the event by its verb",async()=>{
  const f=history();
  const q="Did I go through with my performance at the exhibition?";
  try {
    f.add("report",1,"I completed my performance at the exhibition.");
    f.add("other",2,"I did not perform at the fundraiser.");
    f.add("unrelated",3,"I did not sing at the exhibition.");
    await f.read(q,"report");
    for(const [i,content] of [
      "Actually, I cancelled my performance at the exhibition.",
      "I did not perform at the exhibition.",
      "My earlier statement about the performance was incorrect.",
      "It turns out I never did the performance at the exhibition.",
    ].entries()) {
      const id="later"+i;
      f.add(id,4,content);
      await f.read(q);
      f.remove(id);
      await f.read(q,"report");
    }
  } finally {f.store.close();}
});
