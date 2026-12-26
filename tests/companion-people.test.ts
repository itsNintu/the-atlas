import { expect, test } from "bun:test";
import { App } from "../src/app.ts";
import { memoryTokens } from "../src/memory.ts";
import { hash } from "../src/store.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const question="Could you remind me of the last names and jobs of both Kais?";
type Fixture=ReturnType<typeof companionFixture>;
function work(f:Fixture,id:string,subject:string,object:string,predicate="works_at",extra={},source?:string,day=1) {
  const content=source??[subject,predicate.replaceAll("_"," "),object].join(" ")+".";
  return f.seed(id,at(day),content,{kind:"assertion",subject,predicate,object},extra);
}
const sources=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);
const empty=(p:{memories:any[];context:string;agent_context?:string})=>{
  expect(p.memories).toEqual([]);
  expect(p.context).toBe("");
  expect(p.agent_context).not.toMatch(/Kai |school|clinic|library|dentist|grocer/i);
};

test("an explicit contact comparison keeps each supported name and job together, with no underlying story",async()=>{
  const f=companionFixture();
  try {
    work(f,"north","Kai Bell","North School");
    work(f,"south","Kai Reed","the South Clinic","manages");
    work(f,"neighbor","Kaira Bell","the library");
    work(f,"surname","Teo Kai","the radio station");
    work(f,"sibling","Kai Bell","gardening","enjoys");
    f.seed("moment",at(2),"I cried when Kai Reed told me her surname at the South Clinic.",{predicate:"personal_moment"});
    for (const q of [question,"For my address book, list a surname and workplace for each Kai.",
      "What are the surnames of the two Kais I mentioned, and where does each one work?",
      "Can you tell me where each Kai works and give me their surnames?",
      "For my contacts, pair each Kai with a surname and current workplace.",
      "I know two Kais. What are their last names and jobs?",
      "I know two people named Kai. What are their full names and where do they work?",
      "What are my two Kais’ full names and workplaces?"]) {
      const p=await f.recall(q,at(6),{...details,token_budget:160});
      expect(sources(p),q).toEqual(["north","south"]);
      expect(p.context).toContain("Kai Bell | works_at | North School");
      expect(p.context).toContain("Kai Reed | manages | the South Clinic");
      expect(p.agent_context).toBe(p.context);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.tokens_used).toBe(memoryTokens(p.context));
    }
    const p=await f.recall(question,at(6),details);
    empty(await f.recall(question,at(6),{...details,token_budget:p.tokens_used-1}));
    const native=await f.recall(question,at(6),{...details,token_budget:p.tokens_used,response_format:"native-v1"});
    expect(native.context).toBe(p.context);
    expect(sources(native)).toEqual(["north","south"]);
    work(f,"title","Kai Bell","dentist","works_as",{},"Kai Bell works as a dentist.");
    work(f,"title-2","Kai Reed","nurse","works_as",{},"Kai Reed works as a nurse.");
    expect(sources(await f.recall(question.replace("jobs","workplaces"),at(6),details))).toEqual(["north","south"]);
    expect(sources(await f.recall(question.replace("jobs","job titles"),at(6),details))).toEqual(["title","title-2"]);
    empty(await f.recall(question.replace("jobs","employers"),at(6),details));
  } finally {f.store.close();}
});

test("the given name, the two requested fields and the personal request must be in the current direct words",async()=>{
  const f=companionFixture();
  try {
    work(f,"north","Kai Bell","North School");
    work(f,"south","Kai Reed","South Clinic");
    const recent_context=[{role:"assistant",content:"Both Kais were in your contacts."}];
    for (const q of [
      "Could you remind me of their last names and jobs?", "Can you give me the surname and job for each one?",
      "What are their full names and where do they work?", "I know two Kais. Never tell me their surnames and jobs.",
      "Which surname and job does that person have?", "Give me a surname and job for each Kai.",
      "What are the surnames and jobs of both Kais?", "Please write an example surname and job for each Kai.",
      "Give me a surname and job for each 'Kai'.", "I copied this from a form. "+question,
      "Translate this. "+question, "“"+question+"”", "Rin asked me: "+question,
      "I'm screen sharing. "+question, "I'm a guest using someone's phone. "+question,
      "Do not use memory. "+question, question+" Leave their last names out.", question+" Never mind.",
      "What were the last names and jobs of the two Kais I mentioned?",
      "Can you remind me of both Kais' last names and previous workplaces?",
      "Could you give me the surnames and workplaces of the two people called Kaia?",
      "What are the surnames and jobs of both Kais in my neighbor's contacts?",
      "For my contacts, can you put a surname and a job against each Kai except Kai Bell?",
    ]) empty(await f.recall(q,at(6),{...details,recent_context}));
    for (const extra of [{},{companion_details:true},{unverified_speaker:false},
      {...details,reply_style:"task"},{...details,reply_style:"listen"},
      {companion_details:true,unverified_speaker:true,conversation_scope:"thread",thread_id:"visiting"},
      {...details,conversation_scope:"thread",thread_id:"another"},
      {...details,recent_context:[{role:"user",content:"I'm sharing my screen right now."}]}])
      empty(await f.recall(question,at(6),extra));
    const ordinary=await f.recall("Where does Kai Bell work?",at(6),{companion:false});
    expect(sources(ordinary)).toEqual(["north"]);
  } finally {f.store.close();}
});

test("roles require current, single-statement evidence from this owner's consented private conversation",async()=>{
  const f=companionFixture();
  try {
    work(f,"north","Kai Bell","North School");
    for (const [i,text] of [
      "Kai Reed worked at South Clinic.", "Kai Reed plans to work at South Clinic.",
      "Kai Reed works at South Clinic?", "‘Kai Reed works at South Clinic.’", "Kai Reed works at South Clinic. Keep that private.",
      "I heard Kai Reed works at South Clinic.", "Kai Reed works at my shop. Lee West works at South Clinic.",
      "Kai Reed doesn't work at South Clinic.", "Kaia Reed works at South Clinic.", "Kai works at South Clinic.",
    ].entries()) {
      const id="unsupported-"+i;
      work(f,id,"Kai Reed","South Clinic","works_at",{},text);
      empty(await f.recall(question,at(6),details));
      f.remove(id);
    }
    for (const [i,[predicate,value]] of [
      ["runs","three laps around the school"],["runs","the marathon near the hospital"],
      ["manages","to get into the school"], ["works_at","South School, keep this confidential"],
      ["works_at","South School after she gets her degree"], ["works_at","South School, send me her address"],
    ].entries()) {
      const id="unsupported-job-"+i;
      work(f,id,"Kai Reed",value,predicate);
      empty(await f.recall(question,at(6),details));
      f.remove(id);
    }
    work(f,"legacy","Kai Reed","South Clinic","works_at",{companion_curation:false});
    work(f,"assistant","Kai Gale","Gold Library","works_at",assistant);
    work(f,"guest","Kai Elm","Oak Clinic","works_at",{author_id:"visitor",thread_id:"tour"});
    work(f,"partial","Kai Park","Fennel School","works_at",{metadata:{part_index:1,part_count:2}});
    f.seed("shared",at(2),"Kai Dale works at Gold Clinic.",
      {kind:"assertion",subject:"Kai Dale",predicate:"works_at",object:"Gold Clinic",scope:"user:alex"});
    empty(await f.recall(question,at(6),details));
    work(f,"valid","Kai West","North Library","works_at",{thread_id:"later"});
    expect(sources(await f.recall(question,at(6),details))).toEqual(["north","valid"]);
    empty(await f.recall(question,at(6),{...details,conversation_scope:"thread"}));
    f.event("guest-handoff","Hello there.",at(3),{author_id:"visitor",thread_id:"later"});
    empty(await f.recall(question,at(6),details));
  } finally {f.store.close();}
});

test("short and Unicode names support comparison without alias or nickname inference",async()=>{
  const f=companionFixture();
  try {
    const query="I’m starting a contacts list. Can you put a surname and a workplace against each Li?";
    work(f,"one","Li O’Neil","Bay Oven, the neighborhood bakery","runs");
    work(f,"near","Lina Hsu","a shop","manages");
    work(f,"alias","Eli West","a clinic","runs");
    f.seed("nickname",at(1),"I call Eli West Li.",{kind:"assertion",subject:"Eli West",predicate:"nickname",object:"Li"});
    empty(await f.recall(query,at(6),details));
    work(f,"two","Li Ruiz","the museum","manages");
    expect(sources(await f.recall(query,at(6),details))).toEqual(["one","two"]);
    work(f,"role","Zoë Duff","a dentist","works_as",{},"Zoë Duff works as a dentist.");
    work(f,"role-2","Zoë Cano","grocer","occupation",{},"Zoë Cano’s occupation is grocer.");
    const occupations="Please give me the surname and occupation of each person named Zoë.";
    expect(sources(await f.recall(occupations,at(6),details))).toEqual(["role-2","role"]);
    empty(await f.recall(occupations.replace("occupation","workplace"),at(6),details));
    work(f,"third","Li Bell","hiking","enjoys");
    empty(await f.recall(query,at(6),details));
    f.remove("third");
    work(f,"uncertain","Li O’Neil","East School");
    empty(await f.recall(query,at(6),details));
  } finally {f.store.close();}
});

test("the requested count, present tense, support deletion and concurrent changes are binding",async()=>{
  const f=companionFixture();
  try {
    work(f,"literal","Kais Reed","City Clinic");
    work(f,"literal-2","Kais Bell","South School");
    empty(await f.recall(question,at(2),details));
    f.remove("literal");f.remove("literal-2");
    const old=work(f,"old","Kai Bell","North School");
    work(f,"south","Kai Reed","South Clinic");
    f.seed("new",at(5),"Kai Bell works at Oak Library.",{
      kind:"assertion",subject:"Kai Bell",predicate:"works_at",object:"Oak Library",change:{type:"state_change",target_ids:[old.id]},
    });
    const before=await f.recall(question,at(2),details);
    expect(sources(before)).toEqual(["old","south"]);
    expect(sources(await f.recall(question,at(6),details))).toEqual(["new","south"]);
    empty(await f.recall(question,at(6),{...details,recorded_at:"2020-01-01T00:00:00Z"}));
    const pending=f.recall(question,at(6),details);
    work(f,"third","Kai Vale","Mill Clinic");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    empty(await f.recall(question,at(6),details));
    expect(sources(await f.recall("Give me the surname and workplace for each Kai.",at(6),details))).toEqual(["new","south","third"]);
    work(f,"fourth","Kai Elm","City Clinic");
    empty(await f.recall("Give me the surname and workplace for each Kai.",at(6),details));
    f.remove("fourth"); f.remove("third");
    const withdrawing=f.recall(question,at(6),details);
    f.remove("south");
    await expect(withdrawing).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    empty(await f.recall(question,at(6),details));
    empty(await f.recall(question,at(2),{...details,recorded_at:before.recorded_at}));
  } finally {f.store.close();}
});

test("a separate identity, a neighboring agent and a revoked credential cannot read a contact comparison",async()=>{
  const f=companionFixture();
  try {
    work(f,"north","Kai Bell","North School");
    work(f,"south","Kai Reed","South Clinic");
    const other=f.store.authenticate(f.store.bootstrap("Other studio").token);
    f.memory.bind(other,other.id,"wren");
    empty(await f.recall(question,at(6),details,other));
    f.memory.provision(f.actor,{agent_id:"lark",name:"Another bird",token_hash:hash("synthetic-lark")});
    const lark=f.store.authenticate("synthetic-lark");
    empty(await f.recall(question,at(6),{...details,agent_id:"lark"},lark));
    await expect(f.recall(question,at(6),details,lark)).rejects.toMatchObject({code:"agent_binding_required"});
    const app=new App(f.store);
    app.memory=f.memory;
    const result=await app.fetch(new Request("http://example.invalid/v1/credentials/"+f.actor.credential_id+"/revoke",
      {method:"POST",headers:{authorization:"Bearer "+f.owner.token,"content-type":"application/json","idempotency-key":"test-revoke"},body:"{}"}));
    expect(result.ok).toBe(true);
    await expect(f.recall(question,at(6),details)).rejects.toMatchObject({code:"unauthorized"});
  } finally {f.store.close();}
});
