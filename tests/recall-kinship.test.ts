import { expect, test } from "bun:test";
import type { Decision } from "../src/inference.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

function circle() {
  const f = companionFixture();
  let serial = 0;
  function add(subject:string, predicate:string, object:string, claim: Partial<Decision> = {}, day=1) {
    const event = "circle-" + ++serial;
    const { id } = f.seed(event, at(day), [subject,predicate,object].join(" "), {
      kind:"assertion", scope:"user:alex", subject, predicate, object, ...claim,
    });
    return {id,event};
  }
  const ask = (query:string,day=20,options:Record<string,unknown>={}) =>
    f.recall(query,at(day),{companion:false,...options});
  const ids = async (...args: Parameters<typeof ask>) => (await ask(...args)).memories.map(m=>m.id);
  return {...f, add, ask, ids};
}

const typed = {object_entity:true};
const details = {companion:true,companion_details:true,unverified_speaker:false};

test("a job in memory never establishes a relationship to the speaker", async()=>{
  const f=circle();
  try {
    const named=f.add("Mei", "job", "Printer");
    expect(await f.ids("What is my friend's job?")).toEqual([]);
    expect(await f.ids("What is my friend's job?",20,details)).toEqual([]);
    const home=f.add("Alex", "works_at", "Bookshop");
    f.add("Friend", "job", "Poet");
    f.add("Alex", "has_colleague", "Mei",typed);
    f.add("Mei", "is", "Robin's friend");
    f.add("Mei", "is", "Alex's friend's daughter");
    f.add("Mei", "met", "Alex's cousin");
    for (const query of [
      "Do you know what my friend's job is?", "What is my friend's job?", "What is my cousin’s profession?", "What does my friend do for a living?",
      "Where does my friend work?", "What's my friend Mei’s job?", "Who is my cousin?",
    ]) {
      expect(await f.ids(query),query).toEqual([]);
      expect(await f.ids(query,20,details),query).toEqual([]);
    }
    expect(await f.ids("What is Mei’s job?")).toEqual([named.id]);
    expect(await f.ids("What is Robin’s friend’s job?")).toEqual([named.id]);
    expect(await f.ids("I forgot to tell my friend where I work. Can you remind me?")).toEqual([home.id]);
  } finally { f.store.close(); }
});

test("identify a unique person before ranking attributes, even if just one friend has a known job", async()=>{
  const f=circle();
  try {
    const first=f.add("Alex","has_friend","Ari Bell",typed);
    const job=f.add("Ari Bell","occupation","Glassblower");
    const place=f.add("Ari Bell","employed_by","Pier Works");
    const other=f.add("Ari","best_friend_of","Alex",typed);
    const bio=f.add("Ari","birth_date","9 July");
    f.add("Ari Bell","birth_date","2 June");
    f.add("Ari Bell","occupation","another scope",{scope:"agent:wren"});
    expect(await f.ids("What is my friend's job?")).toEqual([]);
    expect(await f.ids("Who is my friend?")).toEqual([]);
    expect(await f.ids("What is my friend Ari's job?")).toEqual([]);
    expect(await f.ids("What is my friend Ari Bell's job?")).toEqual([job.id,first.id]);
    expect(await f.ids("Where does my friend Ari Bell work?")).toEqual([place.id,first.id]);
    expect(await f.ids("When is my best friend's birthday?")).toEqual([bio.id,other.id]);
    expect(await f.ids("What's my best friend’s birthdate?")).toEqual([bio.id,other.id]);
    expect(await f.ids("Who is my best friend?")).toEqual([other.id]);
    expect(await f.ids("Do you remember who my best friend is?")).toEqual([other.id]);
    expect(await f.ids("Tell me where my friend Ari Bell works.")).toEqual([place.id,first.id]);
    f.remove(other.event);
    for (const role of ["best friend","only friend","college friend","former friend"])
      expect(await f.ids("What is my "+role+"’s job?"),role).toEqual([]);
    expect(await f.ids("What does my friend do for a living?")).toEqual([job.id,first.id]);
  } finally { f.store.close(); }
});

test("a narrower kinship term needs support in the right direction", async()=>{
  const f=circle();
  try {
    const cases = [
      ["Alex","has_mother","Rey","mom"],
      ["Sai","father_of","Alex","dad"],
      ["Ela","sister_of","Alex","sister"],
      ["Alex","has_cousin","Tobias","cousin"],
      ["Noor","aunt_of","Alex","aunt"],
      ["Alex","has_nephew","Bo","nephew"],
      ["Nyla","grandmother_of","Alex","grandma"],
      ["Alex","parent_of","Lyn","child"],
      ["Alex","married_to","Val","spouse"],
    ];
    for (const [subject,predicate,object,role] of cases) {
      const person=subject==="Alex" ? object : subject;
      const edge=f.add(subject,predicate,object,typed);
      const job=f.add(person,"job_title","Job "+person);
      const q="What's my "+role+"’s job?";
      expect(await f.ids(q),q).toEqual([job.id,edge.id]);
    }
    f.add("Alex","daughter_of","River",typed);
    f.add("Alex","sister_of","Finch",typed);
    f.add("Alex","has_child","Lake",typed);
    for (const role of ["parent","sibling","brother","wife","husband","son","daughter","uncle","niece"])
      expect(await f.ids("Who is my "+role+"?"),role).toEqual([]);
    expect((await f.ask("Who is my sister?")).memories.map(m=>m.subject)).toEqual(["Ela"]);
  } finally { f.store.close(); }
});

test("the relationship's time is distinct from the requested field's time", async()=>{
  const f=circle();
  try {
    const before=f.add("Alex","has_best_friend","Cleo",typed);
    const oldJob=f.add("Cleo","job","Cellist");
    const prior=f.add("June","job","Sailmaker");
    const after=f.add("Alex","has_best_friend","June",{
      ...typed,change:{type:"state_change",target_ids:[before.id]},
    },6);
    const current=f.add("June","job","Sculptor",{change:{type:"state_change",target_ids:[prior.id]}},8);
    const query="What's my best friend's job?";
    expect(await f.ids(query,4)).toEqual([oldJob.id,before.id]);
    expect(await f.ids(query,7)).toEqual([prior.id,after.id]);
    expect(await f.ids(query)).toEqual([current.id,after.id]);
    expect(await f.ids("What was my best friend’s previous job?")).toEqual([prior.id,after.id]);
    expect(await f.ids("What is my former best friend’s job?")).toEqual([oldJob.id,before.id]);
    const past=await f.ask("Who used to be my best friend?");
    expect(past.memories.map(m=>[m.id,m.historical])).toEqual([[before.id,true]]);
    const error=f.add("June","cousin_of","Alex",typed);
    f.add("June","cousin_of","Rey",{...typed,change:{type:"correction",target_ids:[error.id]}},10);
    expect(await f.ids("What was my former cousin's job?")).toEqual([]);
  } finally { f.store.close(); }
});

test("a role cannot traverse a literal, an uncertain claim or an unrelated scope", async()=>{
  const f=circle();
  try {
    const literal=f.add("Alex","has_cousin","Iris");
    f.add("Iris","job","Editor");
    f.add("Iris","may_be_a_friend_of","Alex",typed);
    f.add("Alex","has_aunt","Iris",{...typed,scope:"agent:wren"});
    f.add("Iris","friend_of","Alex");
    expect(await f.ids("Who is my cousin?")).toEqual([literal.id]);
    for (const role of ["cousin","aunt","friend"])
      expect(await f.ids("What's my "+role+"'s job?"),role).toEqual([]);
    const conflict=f.add("Alex","has_niece","Iris",typed);
    f.add("Alex","has_niece","Cora",{...typed,change:{type:"conflict",target_ids:[conflict.id]}},4);
    expect(await f.ids("What's my niece's job?")).toEqual([]);
  } finally { f.store.close(); }
});

test("an exact descriptor binds only its own subject, including when details are enabled",async()=>{
  const f=circle();
  try {
    const scope="agent:wren";
    const edge=f.add("Drew","is","Alex’s cousin",{scope});
    const job=f.add("Drew","job","Surveyor",{scope});
    f.add("Drew Lee","job","Astronomer",{scope});
    const q="What is my cousin's job?";
    for (const opts of [{},details]) expect(await f.ids(q,20,opts)).toEqual([job.id]);
    const pending=f.ask(q);
    f.remove(edge.event);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    for (const opts of [{},details]) expect(await f.ids(q,20,opts)).toEqual([]);
  } finally { f.store.close(); }
});

test("an omitted inverse edge and a new competing friend both invalidate short packets",async()=>{
  const f=circle();
  try {
    const first=f.add("Dara","friend_of","Alex",typed);
    const job=f.add("Dara","job","Baker");
    const query="What's my friend's job?";
    const full=await f.ask(query);
    expect(full.memories.map(m=>m.id)).toEqual([job.id,first.id]);
    const options={token_budget:memoryTokens(full.context.split("\n")[0]),response_format:"native-v1"};
    const read=()=>f.ask(query,20,options);
    expect((await read()).memories.map(m=>m.id)).toEqual([job.id]);
    const adding=read();
    const competitor=f.add("Alex","has_friend","Bo",typed);
    await expect(adding).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await read()).memories).toEqual([]);
    f.remove(competitor.event);
    const forgetting=read();
    f.remove(first.event);
    await expect(forgetting).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await read()).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("two kinds of connection separate similar full names without overriding a named owner",async()=>{
  const f=circle();
  try {
    const friend=f.add("Samira Lee","is_friends_with","Alex",typed);
    const cousin=f.add("Alex","has_cousin","Samira Lees",typed);
    const job=f.add("Samira Lee","job","Bookbinder");
    const other=f.add("Samira Lees","occupation","Photographer");
    const aunt=f.add("Tao Mito","has_aunt","Samira Lee",typed);
    for (const q of [
      "Do you know what my friend's job is?", "Can you remind me what my friend's job is?", "what's my friend samira lee's job?",
      "Can you tell me what my friend does?", "What's the job of my friend?", "I’ve forgotten. What does my friend do for a living?",
    ]) expect(await f.ids(q),q).toEqual([job.id,friend.id]);
    expect(await f.ids("What’s my cousin's job?")).toEqual([other.id,cousin.id]);
    expect(await f.ids("What’s Tao Mito’s aunt’s job?")).toEqual([job.id,aunt.id]);
    expect(await f.ids("What's my cousin Samira Lee's job?")).toEqual([]);
    expect(await f.ids("What is my friend's dream job?")).toEqual([]);
    expect(await f.ids("What is my aunt's job?")).toEqual([]);
  } finally { f.store.close(); }
});

test("the owner and the role must be supported inside the same granted audience", async()=>{
  const f=circle();
  try {
    const edge=f.add("Alex","has_cousin","Pilar",typed);
    const job=f.add("Pilar","works_as","Interpreter");
    const q="What is my cousin's job?";
    expect(await f.ids(q,20,details)).toEqual([job.id,edge.id]);
    const visitor={companion:true,unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"};
    expect(await f.ids(q,20,visitor)).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='user:alex'",f.actor.id);
    expect(await f.ids(q,20,details)).toEqual([]);
  } finally { f.store.close(); }
});

test("shorter unrelated jobs cannot crowd a friend's property out of indexed expansion", async()=>{
  const f=circle();
  try {
    const link=f.add("Alex","has_friend","Tari Bell",typed);
    const answer=f.add("Tari Bell","job","Senior editor of the local radio news");
    f.store.transaction(()=>{
      for (let i=0;i<110;i++) {
        f.add("Client"+i,"job","Title"+i,{importance:0.98});
        f.add("Visitor"+i,"has_friend","Client"+i,{...typed,importance:0.98});
      }
    });
    const q="What is my friend's job?";
    expect(await f.ids(q)).toEqual([answer.id,link.id]);
    f.add("Alex","has_friend","Arden",typed);
    expect(await f.ids(q)).toEqual([]);
  } finally { f.store.close(); }
});

test("identical spellings in separate readable spaces do not share a job or a role", async()=>{
  const f=circle();
  try {
    const other={scope:"agent:wren"};
    const friend=f.add("Alex","has_friend","Samira",typed);
    const cousin=f.add("Samira","cousin_of","Alex",{...typed,...other});
    const first=f.add("Samira","job","Librarian");
    const second=f.add("Samira","job","Stonemason",other);
    expect(await f.ids("What is my friend's job?")).toEqual([first.id,friend.id]);
    expect(await f.ids("What is my cousin's job?")).toEqual([second.id,cousin.id]);
    f.add("Samira","friend_of","Alex",{...typed,...other});
    expect(await f.ids("What's my friend Samira's job?")).toEqual([]);
  } finally { f.store.close(); }
});
