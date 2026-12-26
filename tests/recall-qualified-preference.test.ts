import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {lab} from "./connect-lab.ts";

// Shared testimony contains only the extracted value as an excerpt. None
// of these tests may read the private transcript to supply a missing slot.
test("qualified choices can distribute the category and setting across one shared assertion",async()=>{
  const f=companionFixture();
  try{
    const cases=[
      ["prefers_for_breakfast","bergamot tea","What tea do I prefer for breakfast?"],
      ["preference_for_winter_commutes","folding bike","Which bike do I prefer for winter commutes?"],
      ["prefers_during_rehearsals","felt hat","Which hat do I prefer during rehearsals?"],
      ["preferred_winter_hat","a cap with a visor","What's my favorite hat for winter?"],
      ["preferred_hat_for_winter","dark blue hat for winter","Which hat do I prefer for winter?"],
      ["preferred_tea","mint tea with lunch","Which tea do I prefer at lunch?"],
      ["prefers_after_workouts","wool shirt","Which shirt do I usually prefer after workouts?"],
      ["studio_preference","graphite pencil","What pencil do I prefer in the studio?"],
      ["preferred_for_workshops","Tuesday mornings","Which day do I prefer for workshops?"],
      ["prefers","linen shirt for interviews","Which shirt do I prefer for interviews?"],
      ["preferred_breakfast_drink","chicory coffee","What coffee do I prefer for breakfast?"],
      ["prefers","grapefruit juice at lunch","Which juice do I prefer for lunch?"],
      ["preference","mint tea with supper","What tea do I prefer for supper?"],
    ];
    for(const [serial,[predicate,object,query]] of cases.entries()){
      const id=f.seed("case-"+serial,at(2),"I prefer "+object+".",{
        kind:"assertion",subject:"Alex",scope:"user:alex",predicate,object,
      }).id;
      const found=await f.recall(query,at(12));
      expect(found.memories.map(m=>m.id),query).toEqual([id]);
      f.remove("case-"+serial);
    }
  }finally{f.store.close();}
});

test("selection needs one positive claim with the right person, item, setting and time",async()=>{
  const f=companionFixture();
  try{
    let index=0;
    const put=(predicate:string,object:string,subject="Alex",valid_to:string|null=null)=>
      f.seed("claim-"+ ++index,at(1),[subject,predicate,object].join(" "),{
        kind:"assertion",subject,scope:"user:alex",predicate,object,valid_to,
      }).id;
    const elsewhere=put("prefers_for_commuting","red cotton jacket","Bela");
    put("prefers_for_camping","wool jacket");
    put("prefers_for_commuting","wool socks");
    put("prefers_for_commuting","coffee over a light jacket");
    put("prefers_for_commuting","not a yellow jacket");
    put("prefers_for_commuting","jacket pockets");
    put("prefers_for_weekend_commuting","silver jacket");
    put("prefers_after_commuting","nylon jacket");
    put("dislikes_for_commuting","gray jacket");
    put("bought_for_commuting","twill jacket");
    put("prefers","bronze jacket");
    const ids=async(q:string)=>(await f.recall(q,at(12))).memories.map(m=>m.id);
    const current="Which jacket do I prefer for commuting?";
    expect(await ids(current)).toEqual([]);
    expect(await ids("Which jacket does Bela prefer for commuting?")).toEqual([elsewhere]);
    const own=put("prefers_for_commuting","dark green jacket");
    expect(await ids(current)).toEqual([own]);
    expect(await ids("Which jacket did I prefer for commuting?")).toEqual([]);
    expect(await ids("Which jacket do I prefer for flying?")).toEqual([]);
    expect(await ids("Which jacket does Maya prefer for commuting?")).toEqual([]);
    const old=put("prefers_for_commuting","rust jacket","Alex",at(4));
    expect(await ids(current)).toEqual([own]);
    expect(await ids("Which jacket did I prefer for commuting?")).toEqual([old]);
  }finally{f.store.close();}
});

test("ordinary Connect recall confirms the scoped preference on a different enrolled host",async()=>{
  const f=await lab();
  try{
    const a=(await f.bind("one")).client,b=(await f.bind("two")).client;
    const text="I prefer a fountain pen for signing letters.";
    f.decisions.set(text,{subject:"Alex",predicate:"prefers_for_signing_letters",object:"fountain pen"});
    expect(a.capture({session:"writer",source:"m",text,visibility:"shared",producer:"owner_input",occurred_at:at(1)})).toBe("captured");
    expect(await a.box.flush()).toBe(1);
    await f.drain();
    const ask=(turn:string,query:string)=>b.packet({session:"reader",turn,query});
    const result=await ask("choice","Which pen do I prefer for signing letters?");
    expect(result.state).toBe("ready");
    expect(result.context).toContain("fountain pen");
    expect(result.context).toContain('"client":"one"');
    expect((await ask("why","How do you know?")).context).toContain("fountain pen");
    expect((await ask("possessive","What's my preferred pen for signing letters?")).context).toContain("fountain pen");
    expect((await ask("habit","Which pen do I usually prefer for signing letters?")).context).toContain("fountain pen");
    expect((await ask("unknown","Which pen do I usually prefer for sketches?")).state).toBe("abstained");
    expect((await ask("competing","What is my preferred pen for signing letters or sketches?")).state).toBe("abstained");
    expect((await ask("wrong","Which pen do I prefer for sketching?")).state).toBe("abstained");
    expect((await ask("past","Which pen did I prefer for signing letters?")).state).toBe("abstained");
    expect((await ask("other","Which pen does Lee prefer for signing letters?")).state).toBe("abstained");
  }finally{f.close();}
});

test("habitual and possessive questions keep category, holder, setting and tense",async()=>{
  const f=companionFixture();
  try{
    let n=0;
    const put=(predicate:string,object:string,subject="Alex",valid_to:string|null=null)=>
      f.seed("m"+ ++n,at(1),[subject,predicate,object].join(" "),{
        kind:"assertion",subject,predicate,object,scope:"user:alex",valid_to,
      }).id;
    const pen=put("prefers_for_signing_letters","fountain pen");
    const named=put("prefers_for_signing_letters","rollerball pen","Ivy");
    put("prefers_for_sketching","felt pen");
    put("prefers_for_signing_letters","graphite pencil");
    put("prefers_for_signing_postcards","white pen");
    const after=put("prefers_after_signing_letters","gel pen");
    put("prefers","golden pen");
    const ids=async(q:string)=>(await f.recall(q,at(10))).memories.map(m=>m.id);
    for(const q of ["Which pen do I usually prefer for signing letters?","What type of pen do I normally prefer for signing letters?",
       "Which pen do I generally prefer for signing letters?","What is my preferred pen for signing letters?",
       "What's my favorite pen for signing letters?","My favourite pen for signing letters?"])
      expect(await ids(q),q).toEqual([pen]);
    for(const q of ["What is Ivy's preferred pen for signing letters?", "What pen does Ivy typically prefer for signing letters?"])
      expect(await ids(q),q).toEqual([named]);
    expect(await ids("What is my preferred pen after signing letters?")).toEqual([after]);
    for(const q of ["Which pen do I usually prefer for meetings?", "What is my favorite pen for signing forms?",
       "What pen do I usually prefer for signing letters and sketching?", "What is my preferred pen for signing letters or sketching?",
       "What pen do I prefer before signing letters?", "What pen do I usually prefer for signing letters during winter?",
       "What is Lee's preferred pen for signing letters?", "Which pen did I usually prefer for signing letters?",
       "What was my preferred pen for signing letters?"])
      expect(await ids(q),q).toEqual([]);
    const prior=put("prefers_for_signing_letters","reed pen","Alex",at(5));
    for(const q of ["What was my favorite pen for signing letters?", "What pen did I usually prefer for signing letters?"])
      expect(await ids(q),q).toEqual([prior]);
  }finally{f.store.close();}
});

test("a contradictory setting on the value cannot satisfy a matching preference label",async()=>{
  const f=companionFixture();
  try{
    let n=0;
    for(const [predicate,object] of [
      ["preferred_winter_hat","felt hat for summer"],
      ["preferred_winter_hat","red hat with a brim for summer"],
      ["preferred_winter_hat","felt hat during summer"],
      ["preferred_winter_hat","not a green hat"],
      ["prefers_hat_for_winter","cotton hat for spring"],
      ["prefers_for_winter","during summer, a broad hat"],
      ["prefers_for_winter","never a rain hat"],
      ["prefers","a hat for summer and winter"],
      ["preferred_winter_boots","leather boots"],
      ["prefers_for_winter","felt shirt"],
    ])f.seed("bad-"+ ++n,at(1),[predicate,object].join(" "),{
      kind:"assertion",subject:"Alex",scope:"user:alex",predicate,object,
    });
    for(const q of ["What hat do I prefer for winter?","What's my favorite hat for winter?"])
      expect((await f.recall(q,at(10))).memories,q).toEqual([]);
  }finally{f.store.close();}
});

test("a qualified choice excludes a rejected alternative even when the field supplies the category",async()=>{
  const f=companionFixture();
  try{
    let n=0;
    const put=(predicate:string,object:string)=>f.seed("choice-"+ ++n,at(2),[predicate,object].join(" "),{
      kind:"assertion",subject:"Alex",scope:"user:alex",predicate,object,
    });
    const rejected=[
      ["preferred_hat","not a blue hat for winter"],
      ["favorite_hat","no felt hat for winter"],
      ["preferred_winter_hat","a wool hat but not for winter"],
      ["preferred_hat_for_winter","I don't want a straw hat"],
      ["prefers_for_winter","anything but a red hat"],
      ["prefers","anything but a yellow hat for winter"],
      ["preferred_hat","a scarf over a green hat for winter"],
      ["preferred_winter_hat","a cap instead of a black hat"],
      ["preferred_hat","a hat for summer, a scarf for winter"],
      ["preferred_hat","a hat with lunch for winter"],
      ["preferred_hat_for_winter","for winter"],
      ["prefers_for_winter","I dislike this hat"],
      ["prefers_for_winter","I cannot wear a hat"],
      ["prefers_for_winter","I usually hate this hat"],
      ["prefers_for_winter","I lost my only hat"],
      ["prefers_for_winter","she needs a hat"],
      ["prefers_for_winter","dislikes the wool hat"],
      ["preferred_hat","without a hat for winter"],
      ["preferred_winter_hat","a scarf without a hat"],
    ];
    const questions=["Which hat do I usually prefer for winter?","What's my favorite hat for winter?"];
    const check=async(ids:string[])=>{
      for(const q of questions)expect((await f.recall(q,at(10))).memories.map(m=>m.id),q).toEqual(ids);
    };
    for(const [predicate,object] of rejected){
      const row=put(predicate,object);
      expect((await f.recall(questions[0],at(10))).memories,object).toEqual([]);
      f.remove(row.e.event_id);
    }
    for(const [predicate,object] of rejected)put(predicate,object);
    await check([]);
    for(const [predicate,object] of [
      ["preferred_hat","a cap with a visor for winter"],
      ["prefers_for_winter","a dark green wool hat"],
      ["preferred_winter_hat","a felt hat without a brim"],
    ]){
      const chosen=put(predicate,object);
      await check([chosen.id]);
      f.remove(chosen.e.event_id);
      await check([]);
    }
  }finally{f.store.close();}
});
