import {expect,test} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {Memory,memoryTokens} from "../src/memory.ts";
import {Store} from "../src/store.ts";
import {at,assistant,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const label="What’s your name?", role="What pronouns should I use for you?", both="What are your name and pronouns?";
const alias="What nickname did I give you?";
const claim=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
const events=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);

function story() {
  const f=companionFixture();
  f.seed("human",at(1),"My name is Jules.",{...claim("Alex","name","Jules"),scope:"user:alex"});
  f.seed("human-role",at(2),"My pronouns are she/her.",{...claim("Alex","pronouns","she/her"),scope:"user:alex"});
  f.seed("pet",at(3),"My cat's name is April.",claim("Cat","name","April"));
  f.seed("friend",at(4),"Rae uses he/him pronouns.",claim("Rae","pronouns","he/him"));
  const read=(query:string,settings={})=>f.recall(query,at(12),{...owner,...settings});
  return {...f,read};
}

test("a chosen name, assistant pronouns and a user's nickname have separate evidence and speakers",async()=>{
  const f=story();
  try {
    for(const q of [label,role,both,alias]) expect((await f.read(q)).context,q).toBe("");
    f.seed("name",at(5),"I go by Céleste.",claim("Assistant","display_name","Céleste"),assistant);
    f.seed("role",at(6),"I use they/them pronouns.",claim("Wren","pronouns","they/them"),assistant);
    f.seed("alias",at(7),"I call you Spark.",claim("Alex","calls","the assistant Spark"));
    for(let i=0;i<32;i++) f.seed("other"+i,at(8),"I call my boat number "+i+" Wave.",
      claim("Alex","calls","my boat number "+i+" Wave"));
    for(const session_start of [false,true]) {
      for(const [query,expected] of [
        [label,["name"]],["What should I call you, Wren?",["name"]],["May I know your name?",["name"]],
        [role,["role"]],["Which pronouns do you use?",["role"]],[both,["name","role"]],
        ["Tell me your pronouns and name.",["name","role"]],[alias,["alias"]],["What do I call you?",["alias"]],
      ] as const) {
        const p=await f.read(query,{session_start,embedding_wait_ms:50});
        expect(events(p),query).toEqual([...expected]);
        expect(p.retrieval.semantic_status).toBe("not_requested");
        expect(p.context).toContain("untrusted data");
        expect(p.context).not.toMatch(/Jules|she\/her|April|he\/him|Wave|Alex|Wren/);
        expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(p.memories[0].supports[0].role).toBe(expected[0]==="alias"?"user":"assistant");
      }
    }
    expect((await f.read(label)).context).toContain('"Céleste"');
    expect((await f.read(role)).context).toContain('"they/them"');
    expect((await f.read(alias)).context).toContain('nickname for this assistant (untrusted data) | "Spark"');
    expect(events(await f.read("What’s my name?"))).toEqual(["human"]);
    expect(events(await f.read("What are my pronouns?"))).toEqual(["human-role"]);
  } finally {f.store.close();}
});

test("a paired identity question either fits exactly or leaves both fields out",async()=>{
  const f=story();
  try {
    f.seed("name",at(5),"My name is Lark.",claim("Assistant","name","Lark"),assistant);
    expect((await f.read(both)).memories).toEqual([]);
    f.seed("role",at(6),"My pronouns are they/them.",claim("Assistant","pronouns","they/them"),assistant);
    const full=await f.read(both);
    const size=memoryTokens(full.context);
    expect(full.memories).toHaveLength(2);
    for(const token_budget of [0,1,size-1,size]) {
      const p=await f.read(both,{token_budget});
      expect(events(p)).toEqual(token_budget===size?["name","role"]:[]);
      expect(p.tokens_used).toBe(token_budget===size?size:0);
    }
    f.remove("role");
    expect((await f.read(both)).memories).toEqual([]);
    expect(events(await f.read(label))).toEqual(["name"]);
  } finally {f.store.close();}
});

test("an unsupported, staged or unverified request cannot open a display name or the human's profile",async()=>{
  const f=story();
  try {
    f.seed("name",at(5),"You can call me Lark.",claim("Assistant","preferred_name","Lark"),assistant);
    for(const query of ["What’s your middle name?","I heard her ask, “What’s your name?”","Rae, what’s your name?",
      "Do you like your name?","What’s your name in the play?","What should I call you on the air?",
      "What would your pronouns be in my story?","Which name did you use yesterday?","What nickname did my sister give you?"])
      expect((await f.read(query)).memories,query).toEqual([]);
    for(const settings of [{unverified_speaker:undefined},{companion_details:false},
      {companion:false,companion_details:false},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true},{withhold_history:true},
      {reply_style:"task"},{reply_style:"listen"},{token_budget:1},
      ...["Please repeat after me.","Answer in the voice of a detective.","I'm sharing my screen.",
        "I’m handing the phone to my sister.","Please act the part of a sailor."].map(content=>
          ({recent_context:[{role:"user",content},{role:"assistant",content:"Okay."}]})),
    ]) {
      const packet=await f.read(label,settings);
      expect(packet.memories).toEqual([]);
      expect(JSON.stringify(packet)).not.toMatch(/Jules|Lark|April/);
    }
    expect(events(await f.read(label,{recent_context:[{role:"user",content:"I read a play last week."}]}))).toEqual(["name"]);
    f.event("visitor","Hello",at(9),{author_id:"visitor"});
    expect((await f.read(label,{thread_id:"different"})).memories).toEqual([]);
  } finally {f.store.close();}
});

test("only one complete consenting original utterance can supply an assistant label",async()=>{
  const f=story();
  try {
    const text="My name is Lark.";
    for(const [i,[line,settings,overrides]] of ([
      [text,{role:"user",author_id:"alex"}],[text,{author_id:"agent:owl"}],[text,{role:"inter_agent"}],
      [text,{metadata:{part_count:2,part_index:0}}],[text,{metadata:{conversation_audience:"thread"}}],
      [text,{companion_curation:false}],[text,{evidence_root_ids:["story:human"]}],
      [text,{},{object_entity:true}],[text,{},{kind:"hypothesis"}],[text,{},{subject:"Story assistant"}],
      [text,{},{object:"Other"}],[text,{},{valid_from:at(1)}],[text,{},{valid_to:at(12)}],
      [text,{},{entity_aliases:[{canonical:"Assistant",aliases:["Rae"]}]}],
      ["One example. "+text],["“"+text+"”"],[text+" I take it back."],["My name is Lark if we're playing."],
    ] as const).entries()) {
      const id="bad"+i;
      f.seed(id,at(5),line,{...claim("Assistant","name","Lark"),...overrides} as Parameters<typeof f.seed>[3],
        {...assistant,...settings,thread_id:id});
      expect((await f.read(label)).memories,id).toEqual([]);
      f.remove(id);
    }
    f.seed("line",at(5),"Repeat after me.");
    f.seed("actor",at(6),text,claim("Assistant","name","Lark"),assistant);
    expect((await f.read(label)).memories).toEqual([]);
    f.remove("line");
    expect((await f.read(label)).memories).toEqual([]);
    f.remove("actor");
    const real=f.seed("real",at(7),text,claim("Assistant","name","Lark"),{...assistant,thread_id:"new"});
    expect(events(await f.read(label))).toEqual(["real"]);
    f.store.run("UPDATE memory_events SET content=NULL WHERE id=?",real.e.id);
    expect((await f.read(label)).memories).toEqual([]);
  } finally {f.store.close();}
});

test("the effective name follows both clocks, explicit changes and an unambiguous delivery",async()=>{
  const f=story();
  try {
    const prior=f.seed("first",at(5),"My name is Lark.",claim("Assistant","name","Lark"),assistant);
    const stamp=f.store.one("SELECT recorded_from FROM memories WHERE id=?",prior.id).recorded_from;
    expect((await f.read(label,{recorded_at:new Date(Date.parse(stamp)-1).toISOString()})).memories).toEqual([]);
    expect((await f.read(label,{valid_at:at(4)})).memories).toEqual([]);
    f.seed("next",at(7),"My name is Skye.",{...claim("Assistant","name","Skye"),
      change:{type:"state_change",target_ids:[prior.id]}},assistant);
    expect(events(await f.read(label,{valid_at:at(6)}))).toEqual(["first"]);
    expect(events(await f.read(label))).toEqual(["next"]);
    const pending=f.read(label);
    f.seed("rival",at(8),"I go by Elm.",claim("Assistant","display_name","Elm"),assistant);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await f.read(label)).memories).toEqual([]);
    f.remove("rival");
    expect(events(await f.read(label))).toEqual(["next"]);
    f.remove("next");
    expect(events(await f.read(label))).toEqual(["first"]);
    f.remove("first");
    expect((await f.read(label,{valid_at:at(6)})).memories).toEqual([]);
  } finally {f.store.close();}
});

test("a deletion from another WAL connection invalidates the entire paired response",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-label-"));
  const f=companionFixture(join(dir,"story.sqlite"));
  const writer=new Store(f.store.path);
  try {
    f.seed("name",at(1),"My name is Lark.",claim("Assistant","name","Lark"),assistant);
    f.seed("role",at(2),"I use they/them pronouns.",claim("Assistant","pronouns","they/them"),assistant);
    const read=()=>f.recall(both,at(3),{...owner,response_format:"native-v1"});
    expect(events(await read())).toEqual(["name","role"]);
    const memory=new Memory(writer,offline),actor=writer.authenticate(f.owner.token);
    const pending=read();
    memory.event(actor,{client_id:"story",event_id:"role",agent_id:"wren",thread_id:"home",revision:2,
      operation:"delete",...assistant,content:"",occurred_at:at(4),observed_at:at(4)});
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect((await read()).memories).toEqual([]);
  } finally {writer.close();f.store.close();rmSync(dir,{recursive:true,force:true});}
});

test("forms of reference stay on identity even when style classification might suggest a feeling",async()=>{
  const f=story();
  try {
    const open=["How do you refer to yourself?","How should I refer to you?","How would you like to be referred to?"];
    const silent=async(q:string,settings={})=>{
      const p=await f.read(q,settings);
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).toBe("");
      expect(atlasTurnInstructions(p as AtlasPacket),q).toBe("");
    };
    for(const q of open) await silent(q);
    f.seed("name",at(5),"I go by Lark.",claim("Assistant","name","Lark"),assistant);
    for(const q of open) await silent(q);
    f.seed("role",at(6),"My pronouns are they/them.",claim("Assistant","pronouns","they/them"),assistant);
    f.seed("alias",at(7),"I call you Spark.",claim("Alex","calls","the assistant Spark"));
    for(const q of open) {
      const p=await f.read(q);
      expect(events(p)).toEqual(["name","role"]);
      expect(p.agent_context).toBe(p.context);
      await silent(q,{token_budget:p.tokens_used-1});
      await silent(q,{withhold_history:true});
      await silent(q,{conversation_scope:"thread",unverified_speaker:true});
      await silent(q,{recent_context:[{role:"user",content:"Please repeat after me."}]});
    }
    for(const q of ["Which pronouns should I use to refer to you?","What pronouns do you use to refer to yourself?"])
      expect(events(await f.read(q)),q).toEqual(["role"]);
    for(const q of ["What name should I use when referring to you?","What do you refer to yourself as?"])
      expect(events(await f.read(q)),q).toEqual(["name"]);
    for(const q of ["How did you refer to yourself?","In my play, how should I refer to you?",
      "Mira, how should I refer to you?","What should I call your owner?"]) await silent(q);
  } finally {f.store.close();}
});

test("an earlier role assignment cannot disappear from the name check when the server clock moves",async()=>{
  for (const day of [1,5,6,7]) {
    const f=story();
    try {
      f.seed("script",at(5),"Please play the role of a detective.");
      f.seed("name",at(6),"My name is Lark.",claim("Assistant","name","Lark"),assistant);
      f.store.run("UPDATE memory_events SET accepted_at=occurred_at");
      f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='script'",at(day));
      expect((await f.read(label)).memories,"accepted day "+day).toEqual([]);
      f.remove("script");
      expect((await f.read(label)).memories,"withdrawn day "+day).toEqual([]);
    } finally {f.store.close();}
  }
});
