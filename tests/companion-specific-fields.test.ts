import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const ids=(p:{memories:{supports:{event_id:string}[]}[]})=>p.memories.map(m=>m.supports[0].event_id).sort();

function collection(){
  const f=companionFixture();
  let t=0;
  const add=(event:string,text:string,subject:string,predicate:string,object:string,entity=false)=>
    f.seed(event,at(++t),text,{kind:"assertion",subject,predicate,object,object_entity:entity});
  const read=(q:string,options={})=>f.recall(q,at(20),{...owner,...options});
  return {...f,add,read};
}

test("a person's birthday, birthplace, an item's age and a birthday event have different answers",async()=>{
  const f=collection();
  try{
    f.add("date","I was born on 1990-05-08.","Alex","born_on","1990-05-08");
    f.add("town","I was born in Hull.","Alex","born_in","Hull");
    f.add("trip","I postponed my birthday trip because I had surgery.","Alex","postponed_birthday_trip_because","I had surgery");
    f.add("clock","My brass clock is twelve years old.","Brass clock","age_years","12");
    f.add("lamp","Our brass lamp is 31 years old.","Alex","brass_lamp_age","31");
    f.add("dog","My dog is Kip.","Alex","has_dog","Kip",true);
    f.add("pet","Kip is four years old.","Kip","age","4");
    f.add("sister","My sister is Lila.","Alex","has_sister","Lila",true);
    f.add("lila","Lila's birthday is 8 August.","Lila","birthday","8 August");
    for(const [events,...qs] of [
      ["date","How old am I?","Do you remember when I was born?","When’s my birthday?","What year was I born?"],
      ["town","Where was I born?","Which city was I born in?","What's my place of birth?"],
      ["trip","Why did I postpone my birthday trip?"],
      ["clock","How old is the brass clock?","What is my brass clock’s age?"],
      ["lamp","What's my brass lamp's age?","Do you know how old our brass lamp is?"],
      ["dog pet","How old is my dog?","What's my dog's age?"],
      ["lila sister","When is my sister's birthday?"],
      ["","When is my dog's birthday?","How old is my brass whistle?","What age is my lamp shade?",
        "How old was I on my first day at school?","Which color is my birthday card?",
        "Where did I celebrate my last birthday?","How old is our other brass clock?"],
    ]) for(const q of qs){
      const p=await f.read(q);
      expect(ids(p),q).toEqual(events ? events.split(" ") : []);
      if(events!=="trip") expect(p.agent_context,q).not.toContain("surgery");
    }
    f.remove("date");
    for(const q of ["How old am I?","When’s my birthday?"]) expect(ids(await f.read(q))).toEqual([]);
    expect(ids(await f.read("How old is my dog?"))).toEqual(["dog","pet"]);
    f.remove("dog");
    expect(ids(await f.read("How old is my dog?"))).toEqual([]);
  }finally{f.store.close();}
});

test("a physical location follows the whole item across keeper, subject and field representations",async()=>{
  const f=collection();
  try{
    f.add("bag","I left my red overnight bag next to the bench.","Alex","left","my red overnight bag next to the bench");
    f.add("bell","My red bell is in the attic.","Alex","red_bell_location","in the attic");
    f.add("other","Tara left her red cap in the pantry.","Tara","red_cap_location","in the pantry");
    f.add("bucket","My red bucket is on the patio.","Red bucket","stored_on","the patio");
    f.add("key","I left the back door key by the mirror.","Alex","left","the back door key by the mirror");
    for(const [event,object] of [["bag","red overnight bag"],["bell","red bell"],["bucket","red bucket"]]){
      for(const form of ["Where's my","Where did I leave the","Where can I find my","Where have I put my"]){
        const q=form+" "+object+"?";
        expect(ids(await f.read(q)),q).toEqual([event]);
      }
    }
    for(const form of ["Where would I find my","Where'd I leave my","Can you remind me where I put my",
        "Where should I look for my","Any idea where I left my","Where is my","Where did I say I left my"]){
      for(const name of ["red whistle","other red bell","red bell key","red cap","red overnight bag strap"]){
        const q=form+" "+name+"?";
        const packet=await f.read(q);
        expect(ids(packet),q).toEqual([]);
        expect(packet.agent_context,q).not.toMatch(/mirror|patio|pantry|attic|bench/);
      }
    }
    const q="Where is my red bell?";
    for(const opts of [{token_budget:0},{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread"}])
      expect(ids(await f.read(q,opts))).toEqual([]);
    expect(ids(await f.read("Where do I keep the red bell?"))).toEqual(["bell"]);
    const pending=f.read(q);
    f.remove("bell");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(ids(await f.read(q))).toEqual([]);
  }finally{f.store.close();}
});
