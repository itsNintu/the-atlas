import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const field={kind:"assertion" as const,subject:"Striped wooden whistle",predicate:"kept_on",object:"the window sill"};
const text="I keep my striped wooden whistle on the window sill.";
const short="Where did I say I keep that striped whistle?";
const full="Where did I say I keep my striped wooden whistle?";
const place="Where's the striped wooden whistle supposed to go now?";
const ids=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);

function shelf() {
  const f=companionFixture();
  const item=f.seed("instrument",at(1),text,field);
  f.seed("spare",at(2),"I put Leila's striped wooden flute in the sideboard.",
    {...field,subject:"Leila's striped wooden flute",predicate:"kept_in",object:"the sideboard"});
  const read=(q=short,day=20,options={})=>f.recall(q,at(day),{...owner,...options});
  return {...f,item,read};
}

test("a shortened label preserves the owner, first qualifier and head noun",async()=>{
  const f=shelf();
  try {
    for (const q of [short,full,place,"I'm about to start rehearsal. "+short,"Where did I put my striped wooden whistle?"]) {
      const p=await f.read(q);
      expect(ids(p),q).toEqual(["instrument"]);
      expect(p.agent_context).toContain("window sill");
      expect(p.agent_context).not.toMatch(/Leila|sideboard/);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    }
    expect(ids(await f.read("Where did I put Leila's striped wooden flute?"))).toEqual(["spare"]);
    expect(ids(await f.read("What did I tell you about the striped wooden whistle?"))).toContain("instrument");
    for (const q of [short.replace("striped ",""),short.replace("striped","wooden"),
        short.replace("striped","spotted"),short.replace("I say I","we say we"),short.replace("that","Leila's"),
        "How about my striped wooden bell, where did that end up?", "How did I repair Leila's striped wooden flute?",
        "Who gave me the striped wooden whistle?", "Why did I buy my striped wooden whistle?",
        "For a poster, "+full,"In my play, "+short,"I'm translating the following. "+full,
        "I'm sharing my screen. "+short,"Leave my inventory out. "+full]) {
      expect(ids(await f.read(q)),q).toEqual([]);
    }
    f.seed("second",at(3),"I keep my striped metal whistle on the desk.",
      {...field,subject:"Striped metal whistle",object:"the desk"});
    expect(ids(await f.read())).toEqual([]);
    expect(ids(await f.read(full))).toEqual(["instrument"]);
    f.remove("second");
    expect(ids(await f.read())).toEqual(["instrument"]);
    f.remove("instrument");
    for (const q of [short,full,place]) expect((await f.read(q)).agent_context).not.toMatch(/sideboard|sill/);
  } finally {f.store.close();}
});

test("only a whole firsthand account with a matching spatial relation can identify a stored object",async()=>{
  for (const [s,options,claim] of [
    [text.replace(" on "," below "),{},{}], [text,{}, {predicate:"kept_inside"}],
    [text.replace("I keep","We keep"),{},{}], [text.replace("my","Arun’s"),{},{}],
    ["If I have a lesson, "+text,{},{}], ["The note reads “"+text+"”",{},{}],
    [text+" Not anymore.",{},{}], [text+" It was stolen.",{},{}],
    [text+" I moved it into the garden.",{},{}], [text+" Scratch that.",{},{}],
    [text+" I was practicing my lines.",{},{}], [text+" I also keep a hat nearby.",{},{}],
    [text+" Please keep that private.",{},{}], [text,assistant,{}],
    [text,{metadata:{part_index:1,part_count:2}},{}], [text,{companion_curation:false},{}],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("item",at(1),s,{...field,...claim},options);
      for (const q of [short,full]) expect(ids(await f.recall(q,at(20),owner)),s).toEqual([]);
    } finally {f.store.close();}
  }
  for (const scope of ["user:alex","business:alex"]) {
    const f=companionFixture();
    try {
      f.seed("shared",at(1),text,{...field,scope});
      expect(ids(await f.recall(full,at(20),owner))).toEqual([]);
      expect(ids(await f.recall(place,at(20),owner))).toEqual(["shared"]);
      expect(ids(await f.recall("Where do I keep my striped wooden whistle?",at(20),owner))).toEqual(["shared"]);
      f.seed("different",at(2),text.replace("the window sill","the mantelpiece"),
        {...field,object:"the mantelpiece"});
      for (const q of [short,full,place]) expect(ids(await f.recall(q,at(20),owner)),q).toEqual([]);
    } finally {f.store.close();}
  }
});

test("an indexed personal location survives unrelated activity and follows both clocks, retention and revisions",async()=>{
  const f=shelf();
  try {
    for (let i=0;i<75;i++) f.seed("book-"+i,at(3),"I keep book "+i+" in the bookcase.",
      {...field,subject:"book "+i,predicate:"kept_in",object:"the bookcase"});
    expect(ids(await f.read())).toEqual(["instrument"]);
    f.seed("moved",at(6),"I've moved my striped wooden whistle to the music stand.",{
      ...field,object:"the music stand",change:{type:"state_change",target_ids:[f.item.id]}});
    const now=await f.read();
    expect(ids(now)).toEqual(["moved"]);
    expect(ids(await f.read(place))).toEqual(["moved"]);
    expect(ids(await f.read(short,4))).toEqual(["instrument"]);
    expect(ids(await f.read(short,1))).toEqual([]);
    const recorded_at=new Date(Date.parse(now.memories[0].recorded_from)-1).toISOString();
    expect(ids(await f.read(short,20,{recorded_at}))).toEqual(["instrument"]);
    for (const settings of [{token_budget:1},{withhold_history:true},{conversation_scope:"thread",thread_id:"other"},
      {conversation_scope:"thread",unverified_speaker:true,thread_id:"guest"}])
      expect(ids(await f.read(short,20,settings))).toEqual([]);
    f.store.run("UPDATE memory_events SET content=NULL");
    expect(ids(await f.read())).toEqual(["moved"]);
    f.remove("moved");
    expect(ids(await f.read())).toEqual(["instrument"]);
    for (let i=0;i<25;i++) f.seed("case-"+i,at(8),"I keep my striped whistle case "+i+" in the drawer.",
      {...field,subject:"striped whistle case "+i,predicate:"kept_in",object:"the drawer"});
    expect(ids(await f.read())).toEqual([]);
    expect(ids(await f.read(full))).toEqual(["instrument"]);
    f.event("instrument","I no longer own the whistle.",at(12),{revision:2});
    expect(ids(await f.read(full))).toEqual([]);
  } finally {f.store.close();}
});

test("the MCP delivery fence rechecks a shortened location after a withdrawal",async()=>{
  const f=shelf(),app=new App(f.store),before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const request=async()=>{
      const res=await app.fetch(new Request("https://example.invalid/mcp",{
        method:"POST",headers:{Authorization:"Bearer "+f.owner.token,"Content-Type":"application/json",
          "X-Atlas-Result":"host-v1","X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true"},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
          params:{name:"recall",arguments:{query:short,thread_id:"home",embedding_wait_ms:0}}}),
      }));
      return (await res.json() as {result:any}).result;
    };
    expect(JSON.stringify(await request())).toContain("window sill");
    const fetch=app.fetch.bind(app);
    app.fetch=async req=>{
      const res=await fetch(req);
      if (new URL(req.url).pathname==="/v1/recall" && res.ok) {
        app.fetch=fetch;
        f.remove("instrument");
      }
      return res;
    };
    const stale=await request();
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent).toBeUndefined();
    expect(JSON.stringify(stale)).not.toMatch(/window sill|sideboard/);
    expect(JSON.stringify(await request())).not.toMatch(/window sill|sideboard/);
  } finally {
    if (before===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=before;
    f.store.close();
  }
});
