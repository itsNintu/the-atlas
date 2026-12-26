import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {hash} from "../src/store.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const name="What should you call me?", role="Which pronouns do you use for me?";
const details={companion_details:true,unverified_speaker:false,thread_id:"returning"};
const user={kind:"assertion" as const,subject:"Alex",predicate:"name",object:"Mina"};
const events=(packet:{memories:any[]})=>packet.memories.map(m=>m.supports[0].event_id);
function story() {
  const f=companionFixture();
  f.seed("handle",at(1),"I call you Finch.",{...user,predicate:"calls",object:"the assistant Finch"});
  f.seed("other",at(2),"I call my bike Thunder.",{...user,predicate:"calls",object:"my bike Thunder"});
  f.seed("friend",at(3),"Erin uses she/her pronouns.",{...user,subject:"Erin",predicate:"pronouns",object:"she/her"});
  f.seed("assistant",at(4),"My pronouns are they/them.",{...user,subject:"Assistant",predicate:"pronouns",object:"they/them"},assistant);
  const read=(query:string,extra={})=>f.recall(query,at(12),{...details,...extra});
  return {...f,read};
}

test("a question about addressing the speaker cannot use the listener's nickname, a possession or a friend's pronouns",async()=>{
  const f=story();
  try {
    for(const q of [name,role]) expect((await f.read(q)).memories).toEqual([]);
    f.seed("mine",at(5),"I go by Mina.",user,{thread_id:"name"});
    f.seed("my-role",at(6),"I use he/him pronouns.",{...user,predicate:"pronouns",object:"he/him"},{thread_id:"role"});
    for(const session_start of [false,true]) {
      for(const [query,id] of [[name,"mine"],["How should you address me?","mine"],["What name should you use for me?","mine"],
        [role,"my-role"],["What pronouns should you use to refer to me?","my-role"]]) {
        const p=await f.read(query,{session_start});
        expect(events(p),query).toEqual([id]);
        expect(p.context).toContain("Previously stated by the user");
        expect(p.context).not.toMatch(/Alex|Finch|Thunder|she\/her|they\/them/);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        expect(atlasTurnInstructions(p as AtlasPacket)).toEqual("");
      }
    }
    expect((await f.read("How do you address me?")).retrieval.semantic_status).toBe("lexical_only");
    expect(events(await f.read("What do I call you?"))).toEqual(["handle"]);
    expect(events(await f.read("What are your pronouns?"))).toEqual(["assistant"]);
    for(const q of ["What did you call me?","How did you address me?","What pronouns did you use for me?",
      "Tess, what should you call me?","What should you call me in the play?","Please translate ‘What should you call me?’"])
      expect((await f.read(q)).memories,q).toEqual([]);
    for(const options of [{companion_details:false},{unverified_speaker:undefined},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true},{withhold_history:true},{token_budget:1},{reply_style:"task"},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]}])
      for(const q of [name,role]) expect((await f.read(q,options)).memories).toEqual([]);
    const pending=f.read(name);
    f.remove("mine");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    expect((await f.read(name)).memories).toEqual([]);
    expect(events(await f.read(role))).toEqual(["my-role"]);
  } finally {f.store.close();}
});

test("a full current statement, curation consent and the original successful job are required to address the user",async()=>{
  const f=story();
  try {
    const mine="My name is Mina.";
    for(const [i,[line,extra]] of ([
      ["My neighbor Alex goes by Mina."],["She said “My name is Mina.”"],["In my script my name is Mina."],
      [mine,{companion_curation:false}],[mine,{metadata:{part_count:2}}],[mine,assistant],
    ] as const).entries()){
      const key="other"+i;
      f.seed(key,at(5),line,user,{...extra,thread_id:key});
      expect((await f.read(name)).memories,key).toEqual([]);
      f.remove(key);
    }
    const m=f.seed("name",at(6),mine,user,{thread_id:"new"});
    expect(events(await f.read(name))).toEqual(["name"]);
    f.store.run("UPDATE memory_jobs SET status='failed' WHERE id=?",m.receipt.job_id);
    expect((await f.read(name)).memories).toEqual([]);
    f.store.run("UPDATE memory_jobs SET status='succeeded' WHERE id=?",m.receipt.job_id);
    expect(events(await f.read(name))).toEqual(["name"]);
    f.store.run("UPDATE memory_events SET content=NULL WHERE id=?",m.e.id);
    expect((await f.read(name)).memories).toEqual([]);
  } finally {f.store.close();}
});

test("a granted profile is available to ordinary name questions but cannot prove an address or override a competing local one",async()=>{
  const f=story();
  try {
    const token=crypto.randomUUID();
    f.memory.provision(f.actor,{agent_id:"owl",name:"Synthetic owl",token_hash:hash(token)});
    const owl=f.store.authenticate(token);
    f.seed("profile",at(5),"My name is Mina.",{...user,scope:"user:alex"},{agent_id:"owl"},owl);
    expect(events(await f.read("What is my name?"))).toEqual(["profile"]);
    expect((await f.read(name)).memories).toEqual([]);
    f.seed("local",at(6),"My name is June.",{...user,object:"June"},{thread_id:"local"});
    expect((await f.read(name)).memories).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",f.actor.id);
    expect(events(await f.read(name))).toEqual(["local"]);
    const pending=f.read(name);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(pending).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});
