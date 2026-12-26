import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";

const claim=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
function citations(f:ReturnType<typeof companionFixture>) {
  return async (query:string,day=18,options:Record<string,unknown>={})=>{
    const p=await f.recall(query,at(day),{unverified_speaker:false,companion_details:true,...options});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
    return [...p.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id)),
      ...p.companion?.recollections?.map(r=>r.source.event_id)??[]].sort();
  };
}
const restricted=[
  {thread_id:"another",conversation_scope:"thread"},
  {thread_id:"visitor",conversation_scope:"thread",unverified_speaker:true},
  {withhold_history:true},{token_budget:1},{recent_context:[{role:"user",content:"My screen is public."}]},
];

test("a preference keeps both its owner and its subject across changes and withdrawal",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    f.seed("sauce",at(1),"My coach likes hot pepper in her sauce.",claim("My coach","likes_in_sauce","hot pepper"));
    f.seed("label",at(2),"Mina likes red pepper in her soup.",claim("Mina","likes_in_soup","red pepper"));
    const early=f.seed("early",at(3),"Our coach likes green pepper in her soup.",claim("Our coach","likes_in_soup","green pepper"));
    f.seed("late",at(6),"Our coach likes smoked pepper in her soup now.",
      {...claim("Our coach","likes_in_soup","smoked pepper"),change:{type:"state_change",target_ids:[early.id]}});
    const q="Do you remember what pepper our coach likes in her soup?";
    for (const question of [q,"What pepper does our coach like in her soup?",
      "What kind of pepper did I say our coach likes in her soup?"]) {
      expect(await read(question,2),question).toEqual([]);
      expect(await read(question,4),question).toEqual(["early"]);
      expect(await read(question),question).toEqual(["late"]);
    }
    for (const wrong of ["my coach","our rowing coach","our assistant coach","our tutor","Rei"])
      expect(await read(q.replace("our coach",wrong)),wrong).toEqual([]);
    expect(await read(q.replace("our coach","Mina"))).toEqual(["label"]);
    expect(await read(q.replace("soup","sauce"))).toEqual([]);
    for (const options of restricted) expect(await read(q,18,options)).toEqual([]);
    expect(await read("I'm sharing my screen. "+q)).toEqual([]);
    f.remove("late");
    f.remove("early");
    expect(await read(q)).toEqual([]);
    expect(await read(q,4)).toEqual([]);
  } finally {f.store.close();}
});

test("a shared surname or a different favorite cannot supply someone's preference",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    f.seed("bread",at(1),"Jamie Lee likes rye bread in her sandwich.",claim("Jamie Lee","likes_in_sandwich","rye bread"));
    f.seed("cup",at(1),"Jamie Lee likes her tea with lemon.",claim("Jamie Lee","likes_in_tea","lemon"));
    f.seed("bun",at(1),"Robin Lee likes a toasted bun in her sandwich.",claim("Robin Lee","likes_in_sandwich","toasted bun"));
    const q="Do you remember what bread Jamie Lee likes in her sandwich?";
    expect(await read(q)).toEqual(["bread"]);
    for (const wrong of ["Lee","Robin Lee","Jamie","Jamie Liu"])
      expect(await read(q.replace("Jamie Lee",wrong)),wrong).toEqual([]);
    f.remove("bread");
    expect(await read(q)).toEqual([]);
  } finally {f.store.close();}
});

test("a role holder's name and their actual remarks require different evidence",async()=>{
  const f=companionFixture(),read=citations(f);
  try {
    f.seed("other",at(1),"Mae is my piano tutor.",claim("Alex","piano_tutor","Mae"));
    const early=f.seed("early",at(2),"Rei is my brass tutor.",claim("Alex","brass_tutor","Rei"));
    f.seed("late",at(5),"My brass tutor is Arlo now.",
      {...claim("Alex","brass_tutor","Arlo"),change:{type:"state_change",target_ids:[early.id]}});
    f.seed("performance",at(6),"I was proud of my brass solos.",{predicate:"personal_moment"});
    f.seed("crossed",at(7),"My brass tutor said I was late. I was worried about my scales.",{predicate:"personal_moment"});
    const name="Can you remind me of my brass tutor’s name?";
    const speech="What did my brass tutor say about my solos?";
    for (const question of [name,"Who is my brass tutor?","What's the name of my brass tutor?","What's my current brass tutor called?"]) {
      expect(await read(question,1),question).toEqual([]);
      expect(await read(question,3),question).toEqual(["early"]);
      expect(await read(question),question).toEqual(["late"]);
      expect(await read(question.replace("brass","dance")),question).toEqual([]);
    }
    expect(await read(speech)).toEqual([]);
    f.seed("remark",at(8),"My brass tutor said my solos were ready to perform.",
      claim("My brass tutor","said_about_my_solos","ready to perform"));
    expect(await read(speech)).toEqual(["remark"]);
    expect(await read("Do you remember what my brass tutor said about my solos?")).toEqual(["remark"]);
    for (const q of [speech.replace("tutor","examiner"),speech.replace("solos","scales"),
      "What did I do with Mae at the brass recital?","Who is my brass examiner?"])
      expect(await read(q),q).toEqual([]);
    for (const q of [name,speech]) for (const options of restricted) expect(await read(q,18,options)).toEqual([]);
    f.remove("remark");
    expect(await read(speech)).toEqual([]);
    expect(await read(name)).toEqual(["late"]);
    f.remove("late");
    f.remove("early");
    expect(await read(name)).toEqual([]);
    expect(await read(name,3)).toEqual([]);
  } finally {f.store.close();}
});
