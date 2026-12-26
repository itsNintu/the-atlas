import { expect, test } from "bun:test";
import { at, companionFixture } from "./companion-fixture.ts";

function errands() {
  const f=companionFixture();
  const add=(key:string,day:number,text:string,subject:string,predicate:string,object:string,prior?:string)=>
    f.seed(key,at(day),text,{kind:"assertion",subject,predicate,object,
      ...(prior ? {change:{type:"state_change" as const,target_ids:[prior]}} : {})});
  const read=(query:string,day=16,options={})=>f.recall(query,at(day),{
    token_budget:220,companion_details:true,unverified_speaker:false,...options,
  });
  const sources=async (...args:Parameters<typeof read>)=>
    (await read(...args)).memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id)).sort();
  return {...f,add,read,sources};
}

test("one errand can need two different places, each with its own evidence and life cycle",async()=>{
  const f=errands();
  try {
    const old=f.add("locker",1,"I keep my parking coins in my locker.","Parking coins","kept_in","my locker");
    const past=f.add("past",2,"Blue Hall is on Hazel Street.","Blue Hall","located_on","Hazel Street");
    f.add("address",5,"Blue Hall is now on Plum Avenue.","Blue Hall","located_on","Plum Avenue",past.id);
    f.add("money",6,"I keep my parking coins in the inner pocket of my coat now.",
      "Parking coins","kept_in","the inner pocket of my coat",old.id);
    f.add("near",7,"Blue Hall Studio is on Cedar Road.","Blue Hall Studio","located_on","Cedar Road");
    f.add("hours",7,"I go to Blue Hall on Fridays.","Blue Hall","usual_time","Friday afternoon");
    f.add("home",7,"I live on Ash Street.","Alex","lives_on","Ash Street");
    f.add("extra",8,"I keep my extra parking coins in the blue box.","Extra parking coins","kept_in","the blue box");
    f.add("change",8,"I made a parking change on Monday.","My parking change","happened_on","Monday");
    f.add("hallway",9,"Blue Hall is on the ground floor.","Blue Hall","located_on","the ground floor");
    const pairs=[
      "Where do I find my parking change, and what street is Blue Hall on?",
      "Which road do I want for Blue Hall and where do I store my parking coins?",
      "Please make it quick. Where do I keep my parking change, and which street is Blue Hall located on?",
    ];
    for (const ask of pairs) {
      expect(await f.sources(ask),ask).toEqual(["address","money"]);
      expect(await f.sources(ask,3),ask).toEqual(["locker","past"]);
      expect(await f.sources(ask,5),ask).toEqual(["address","locker"]);
      expect(await f.sources(ask,16,{conversation_scope:"thread",thread_id:"stranger",unverified_speaker:true})).toEqual([]);
      for (const prefix of ["Please don't use my history. ","A stranger is looking over my shoulder. ","Rewrite this question. "])
        expect(await f.sources(prefix+ask),prefix+ask).toEqual([]);
    }
    for (const q of ["What pocket do I need to check for my parking change?",
      "Which pocket holds my parking coins?", "Which pocket should I look in for the parking coins?"])
      expect(await f.sources(q),q).toEqual(["money"]);
    expect(await f.sources("Which pocket holds my extra parking coins?")).toEqual([]);
    expect(await f.sources("What street is Blue Hall Annex on?")).toEqual([]);
    expect(await f.sources("Where do I keep my gold parking coins?")).toEqual([]);
    expect(await f.sources("Where did I keep my parking coins before, and where do they live now?")).toEqual(["locker","money"]);
    f.remove("locker");
    f.remove("past");
    expect(await f.sources(pairs[0])).toEqual(["address","money"]);
    f.remove("money");
    for (const ask of pairs) expect(await f.sources(ask)).toEqual(["address"]);
    f.remove("address");
    for (const ask of pairs) expect(await f.sources(ask)).toEqual([]);
    expect(await f.sources("What street is Blue Hall on?")).toEqual([]);
    expect(await f.sources("Where do I keep my parking change?")).toEqual([]);
  } finally {f.store.close();}
});

test("a keeper's full assertion must name the same person, whole item and a place",async()=>{
  const f=errands();
  try {
    f.add("own",1,"I keep my blue boots by the cellar door.","Alex","keeps","blue boots by the cellar door");
    f.add("theirs",2,"Kit keeps blue boots in a locker.","Kit","keeps","blue boots in a locker");
    f.add("long",3,"I keep blue boots polish in the car.","Alex","keeps","blue boots polish in the car");
    f.add("spare",4,"I keep spare blue boots by the piano.","Alex","keeps","spare blue boots by the piano");
    f.add("why",5,"I keep blue boots for muddy hikes.","Alex","keeps","blue boots for muddy hikes");
    const query="Where do I keep my blue boots?";
    expect(await f.sources(query)).toEqual(["own"]);
    expect(await f.sources("Where do I keep my spare blue boots?")).toEqual(["spare"]);
    expect(await f.sources("Where do I keep my boots?")).toEqual([]);
    f.remove("own");
    expect(await f.sources(query)).toEqual([]);
  } finally {f.store.close();}
});
