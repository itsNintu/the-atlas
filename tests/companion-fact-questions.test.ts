import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const claim=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
function citations(f:ReturnType<typeof companionFixture>) {
  return async (query:string,day=24,options:Record<string,unknown>={})=>{
    const p=await f.recall(query,at(day),{...owner,...options});
    return p.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id)).sort();
  };
}

test("personal titles keep both the author and object through deletion and earlier reads",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    const authors=[["I","Alex","my"],["Mum","Mum","her"],["Dad","Dad","his"]];
    for(const [i,[who,subject,whose]] of authors.entries()) {
      for (const [j,topic] of ["wedding","travel"].entries()) {
        f.seed(who+topic,at(i*2+j+1),who+" gave "+whose+" "+topic+" album the title Album "+i+j+".",
          claim(subject,topic+"_album_title","Album "+i+j));
      }
    }
    f.seed("home",at(7),"Dad moved into Cypress Court.",claim("Dad","home_base","Cypress Court"));
    for(const [who,,whose] of authors) {
      for (const topic of ["wedding","travel","retirement"]) {
        const q="What was the exact title "+who+" gave "+whose+" "+topic+" album?";
        expect(await read(q),q).toEqual(topic==="retirement"?[]:[who+topic]);
      }
    }
    const q="What title did Dad give his travel album?";
    expect(await read(q,3)).toEqual([]);
    expect(await read(q,24,{thread_id:"new",conversation_scope:"thread"})).toEqual([]);
    expect(await read(q,24,{thread_id:"new",conversation_scope:"thread",unverified_speaker:true})).toEqual([]);
    expect(await read(q,24,{token_budget:0})).toEqual([]);
    expect(await read("Where is Dad settled now?")).toEqual(["home"]);
    f.remove("Dadtravel");
    for(const day of [9,27]) expect(await read(q,day)).toEqual([]);
    expect(await read("What title did Dad give his wedding album?")).toEqual(["Dadwedding"]);
    expect(await read("What title did Dad give his moving journal?")).toEqual([]);
    expect(await read("How did Dad feel when I moved upstairs?")).toEqual([]);
  } finally {f.store.close();}
});

test("the subject of an event can be known by a nickname without an invitation to reveal it",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    f.seed("boat",at(1),"My nickname for the harbour boat is Blue Penny.",claim("Alex","harbour_boat_nickname","Blue Penny"));
    f.seed("train",at(2),"My nickname for the station train is Iron Mouse.",claim("Alex","station_train_nickname","Iron Mouse"));
    f.seed("horse",at(3),"My alias for the horse festival is Azure Dawn.",claim("Alex","horse_festival_alias","Azure Dawn"));
    f.seed("kite",at(4),"Dad’s alias for the kite festival is Bluestar.",claim("Dad","kite_festival_alias","Bluestar"));
    expect(await read("What nickname did I give my harbour boat?")).toEqual(["boat"]);
    expect(await read("What did I call the station train?")).toEqual(["train"]);
    expect(await read("What alias did I use for the horse festival?")).toEqual(["horse"]);
    expect(await read("What alias did I use for the kite festival?")).toEqual([]);
    expect(await read("What was Dad's alias for the kite festival?")).toEqual(["kite"]);
    for (const q of ["What's my nickname?", "What's my nickname for the laptop?",
      "What did the harbour boat do when I waved?", "How did I feel on the station train?"])
      expect(await read(q),q).toEqual([]);
    f.remove("train");
    expect(await read("What nickname did I give the station train?")).toEqual([]);
  } finally {f.store.close();}
});

test("an assignment, the place to practice and another person's part stay separate",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    const first=f.seed("lead",at(1),"I play first viola in the quartet.",claim("Alex","plays_in_the_quartet","first viola"));
    f.seed("schedule",at(2),"My usual practice session for viola is in the library before tea.",
      claim("Alex","viola_practice_routine","the library before tea"));
    f.seed("second",at(3),"I switched to second viola in the quartet.",
      {...claim("Alex","plays_in_the_quartet","second viola"),change:{type:"state_change",target_ids:[first.id]}});
    const q="Which viola part should go on my stand these days?";
    expect(await read(q,2)).toEqual(["lead"]);
    expect(await read(q)).toEqual(["second"]);
    expect(await read("Where do I practice viola?")).toEqual(["schedule"]);
    expect(await read("Which violin part should I play?")).toEqual([]);
    expect(await read("Which viola part does my sister play?")).toEqual([]);
    f.seed("tie",at(6),"I play third viola in the orchestra.",claim("Alex","plays_in_the_orchestra","third viola"));
    expect(await read(q)).toEqual([]);
  } finally {f.store.close();}
});

test("a grammatical match alone cannot attach an unrelated assertion",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    f.seed("tea",at(1),"I take my tea black with honey.",claim("Alex","takes_tea","black with honey"));
    f.seed("pier",at(2),"I go to the pier with Pera every Monday.",claim("Alex","monday_ritual","the pier with Pera"));
    f.seed("bag",at(3),"I keep the bag from Pera in a drawer.",claim("Alex","keeps_bag_in","a drawer"));
    expect(await read("How do I take my tea?")).toEqual(["tea"]);
    expect(await read("Where does my Monday ritual take me?")).toEqual(["pier"]);
    expect(await read("What are Pera and I keeping on the calendar now?")).toEqual([]);
  } finally {f.store.close();}
});

test("an old event can evoke today's preference without asking for its retired predecessor",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    const first=f.seed("early",at(1),"After class I prefer a quiet walk.",
      claim("Alex","prefers_after_class","a quiet walk"));
    f.seed("late",at(3),"After class I now prefer puzzle games.",
      {...claim("Alex","prefers_after_class","puzzle games"),change:{type:"state_change",target_ids:[first.id]}});
    for(const what of ["photos","poems","drawings"])
      expect(await read("How do the old class "+what+" fit with what I like to do after class?")).toEqual(["late"]);
    expect(await read("What did I prefer after class before, and which one do I prefer now?")).toEqual(["early","late"]);
  } finally {f.store.close();}
});
