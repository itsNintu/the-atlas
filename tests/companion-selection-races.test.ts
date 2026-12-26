import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Memory, memoryTokens } from "../src/memory.ts";
import { Store } from "../src/store.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false};
const events=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);

test("a relationship used for a short answer must survive packing even when its own line does not fit",async()=>{
  const f=companionFixture();
  try {
    const relation="Alex’s only younger sister, the one who collected stamps as a child while we lived in the city";
    f.seed("relation",at(1),"Tess is "+relation+".",{kind:"assertion",subject:"Tess",predicate:"is",object:relation});
    f.seed("wish",at(2),"Tess wants the yellow plate for her birthday.",
      {kind:"assertion",subject:"Tess",predicate:"wants",object:"the yellow plate"});
    const query="What did my sister want?";
    const full=await f.recall(query,at(3),details);
    expect(events(full)).toEqual(["relation","wish"]);
    const token_budget=memoryTokens(full.context.split("\n")[1]);
    const read=()=>f.recall(query,at(3),{...details,token_budget});
    expect(events(await read())).toEqual(["wish"]);
    const pending=read();
    f.remove("relation");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(events(await read())).toEqual([]);
  } finally { f.store.close(); }
});

test("a WAL deletion can remove the only connection between two packed facts",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-fact-race-"));
  const f=companionFixture(join(dir,"test.sqlite"));
  const writer=new Store(f.store.path);
  try {
    f.seed("relation",at(1),"Ravi is my younger brother.",
      {kind:"assertion",subject:"Ravi",predicate:"is",object:"Alex’s younger brother"});
    f.seed("wish",at(2),"Ravi wants to sell some of the marmalade jars for our local food bank.",
      {kind:"assertion",subject:"Ravi",predicate:"wants",object:"to sell some of the marmalade jars for the food bank"});
    f.seed("offer",at(3),"I want free marmalade jars for our neighbours.",
      {kind:"assertion",subject:"Alex",predicate:"wants",object:"free marmalade jars"});
    const query="What did my brother want us to do and what did I want instead?";
    const full=await f.recall(query,at(5),details);
    expect(events(full)).toEqual(["relation","wish","offer"]);
    const lines=full.context.split("\n");
    const token_budget=memoryTokens(lines[0]+"\n"+lines[2]);
    const read=()=>f.recall(query,at(5),{...details,token_budget,response_format:"native-v1"});
    for (const p of await Promise.all([read(),read()])) expect(events(p)).toEqual(["relation","offer"]);
    const memory=new Memory(writer,offline),actor=writer.authenticate(f.owner.token);
    const pending=read();
    memory.event(actor,{client_id:"story",event_id:"wish",agent_id:"wren",thread_id:"home",
      revision:2,operation:"delete",role:"user",author_id:"alex",content:"",occurred_at:at(25),observed_at:at(25)});
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(events(await read())).toEqual([]);
  } finally { writer.close(); f.store.close(); rmSync(dir,{recursive:true,force:true}); }
});
test("an ordinary search hit kept only through a personal relationship cannot outlive the relationship",async()=>{
  const f=companionFixture();
  try {
    f.seed("relation",at(1),"Samira is my friend.",
      {kind:"assertion",subject:"Samira",predicate:"is",object:"Alex's friend"});
    f.seed("job",at(2),"Samira’s job is librarian.",
      {kind:"assertion",subject:"Samira",predicate:"job",object:"Librarian"});
    const read=()=>f.recall("What is my friend's job?",at(3),details);
    expect(events(await read())).toEqual(["job"]);
    const pending=read();
    f.remove("relation");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(events(await read())).toEqual([]);
    expect((await f.recall("What is Samira's job?",at(3),details)).context).toContain("Librarian");
  } finally { f.store.close(); }
});
