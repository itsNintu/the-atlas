import {expect, test} from "bun:test";
import {mkdtempSync, rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {Store} from "../src/store.ts";
import {Memory, memoryTokens} from "../src/memory.ts";
import {at, companionFixture, offline, assistant} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:260};
const ids=(packet:{memories:any[]})=>packet.memories.map(m=>m.supports[0].event_id).sort();
function team(path?:string) {
  const f=companionFixture(path);
  const name=(who="Leena",flags={},link=true,area="Elm",id="usher",role="usher")=>
    f.seed(id,at(1),who+" is the "+role+" at our "+area+" union.",{
      kind:"assertion",subject:"Our "+area+" union",predicate:"has an "+role+" named",object:who,object_entity:link,
    },flags);
  const event=(id="delay",member="Leena",month="August",cause="the engine stalled",flags={})=>
    f.seed(id,at(5),member+" missed the "+month+" parade because "+cause+".",{
      kind:"assertion",subject:member,predicate:"missed the "+month+" parade because",object:cause,
    },flags);
  const extras=()=>{
    name("Ruth",{},true,"Elm","reader","reader");
    event("storm","Ruth","August","there was a storm");
    event("carnival","Leena","June","there was a carnival");
    f.seed("food",at(4),"Leena avoids milk because it makes her ill.",{
      kind:"assertion",subject:"Leena",predicate:"avoids milk because",object:"it makes her ill",
    });
    f.seed("uniform",at(3),"Leena wears a brown uniform.",{
      kind:"assertion",subject:"Leena",predicate:"wears a uniform in",object:"brown",
    });
  };
  const read=async(query:string,extra={})=>{
    const p=await f.recall(query,at(9),{...owner,...extra});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    return p;
  };
  return {...f,name,event,extras,read};
}
const why="Why did the Elm union usher miss the August parade?";

test("an explicit role locates just the requested fields and keeps each person's evidence separate",async()=>{
  const f=team();
  try {
    f.name();
    f.event();
    f.extras();
    f.name("Beren",{},true,"Beech","distant");
    f.event("late","Beren","August","the roads were closed");
    expect(ids(await f.read(why))).toEqual(["delay","usher"]);
    expect(ids(await f.read("Why did the Beech union usher miss the August parade?"))).toEqual(["distant","late"]);
    expect(ids(await f.read("Why did the Elm union usher and reader each miss the August parade?")))
      .toEqual(["delay","reader","storm","usher"]);
    expect(ids(await f.read("What colour of uniform does the usher in our Elm union wear?"))).toEqual(["uniform","usher"]);
    expect(ids(await f.read("What material is the uniform the Elm union usher wears?"))).toEqual(["usher"]);
    expect(ids(await f.read("Is Leena the Elm union usher or the reader?"))).toEqual(["usher"]);
    expect(ids(await f.read("Is Ruth the Elm union usher or the reader?"))).toEqual(["reader"]);
    expect(ids(await f.read("Why did the Elm union usher miss the May parade?"))).toEqual(["usher"]);
    expect(ids(await f.read("Why did the Elm union usher miss the August outing?"))).toEqual(["usher"]);
    expect(ids(await f.read("Why did the Linden union usher miss the August parade?"))).toEqual([]);
    expect(ids(await f.read("Our Elm union fees?"))).toEqual([]);
    expect(ids(await f.read("Who supplied the Elm union uniforms?"))).toEqual([]);
    f.name("Aaron",{},true,"Elm","another");
    expect(ids(await f.read(why))).toEqual([]);
  }finally{f.store.close()}
});

test("a detail requires a live directed identity edge and a complete statement from the owner",async()=>{
  for(const [link,flags] of [[false,{}],[true,{companion_curation:false}],[true,assistant],
    [true,{metadata:{part_index:1,part_count:2}}],[true,{author_id:"visitor",thread_id:"other"}]] as const){
    const f=team();
    try{
      f.name("Leena",{},link);
      f.event(undefined,undefined,undefined,undefined,flags);
      f.extras();
      const result=await f.read(why);
      expect(ids(result)).toEqual(["usher"]);
      expect(result.agent_context).not.toContain("engine");
    }finally{f.store.close()}
  }
});

test("the supporting role and its property travel together across the budget boundary and a change of holder",async()=>{
  const f=team();
  try {
    f.name();f.event();f.extras();
    const full=await f.read(why);
    expect(ids(full)).toEqual(["delay","usher"]);
    for (const token_budget of [0,1,Math.floor(full.tokens_used/2),full.tokens_used-1]){
      const p=await f.read(why,{token_budget});
      expect(ids(p),String(token_budget)).toEqual([]);
      expect(p.agent_context).not.toMatch(/Leena|parade|engine/);
    }
    expect(ids(await f.read(why,{token_budget:full.tokens_used}))).toEqual(["delay","usher"]);
    for(const opts of [{withhold_history:true},{conversation_scope:"thread",thread_id:"elsewhere"},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"elsewhere"}]) {
      const result=await f.read(why,opts);
      expect(ids(result)).toEqual([]);
      expect(result.agent_context).not.toMatch(/Leena|parade|engine/);
    }
    f.name("Vera",{revision:2});
    expect(ids(await f.read(why))).toEqual(["usher"]);
    f.event("update","Vera","August","the boat sank");
    expect(ids(await f.read(why))).toEqual(["update","usher"]);
    f.remove("update");
    expect(ids(await f.read(why))).toEqual(["usher"]);
    f.remove("usher",3);
    expect(ids(await f.read(why))).toEqual([]);
  }finally{f.store.close()}
});

test("an independent WAL change to either end of a role invalidates the whole selection",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-field-pair-"));
  const f=team(join(dir,"pending.db"));
  const writer=new Store(f.store.path);
  try {
    const memory=new Memory(writer,offline);
    const invalidate=(id:string)=>memory.event(writer.authenticate(f.owner.token),{
      client_id:"story",event_id:id,agent_id:"wren",thread_id:"home",revision:2,operation:"delete",
      role:"user",author_id:"alex",occurred_at:at(10),observed_at:at(10),content:"",
    });
    f.name();f.event();f.extras();
    expect(ids(await f.read(why))).toEqual(["delay","usher"]);
    const pending=f.read(why);
    invalidate("delay");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(ids(await f.read(why))).toEqual(["usher"]);
    f.event("again");
    const another=f.read(why);
    invalidate("usher");
    await expect(another).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(ids(await f.read(why))).toEqual([]);
  }finally{writer.close();f.store.close();rmSync(dir,{recursive:true,force:true})}
});
