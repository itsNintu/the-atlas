import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,valid_at:undefined};
const fact=(predicate:string,object:string,scope="agent:wren")=>
  ({kind:"assertion" as const,subject:"Alex",scope,predicate,object});

test("the stored account key supplies no display name to protected owner recall",async()=>{
  const f=companionFixture();
  try {
    const name=f.seed("name",at(1),"My name is Priya.",fact("name","Priya"));
    f.seed("home",at(2),"I live in Jakarta.",fact("lives_in","Jakarta","user:alex"));
    f.seed("work",at(3),"I am working on Tulip.",fact("working_on","Tulip","user:alex"));
    for (const settings of [owner,{...owner,companion_details:false},{...owner,companion:false,companion_details:false}]) {
      const answer=await f.recall("What is my name?",at(8),settings);
      expect(answer.context).toContain("User | name | Priya");
      expect(answer.memories[0]).toMatchObject({id:name.id,subject:"Alex",scope:"agent:wren"});
      expect(answer.memories[0].supports[0].author_id).toBe("alex");
      const greeting=await f.recall("Hello",at(8),{...settings,session_start:true});
      expect(greeting.context).toContain("User profile | lives_in | Jakarta (LAST REPORTED RESIDENCE; source 2026-01-02");
      expect(greeting.context).not.toContain("Alex");
      expect(greeting.tokens_used).toBe(memoryTokens(greeting.agent_context??greeting.context));
    }
    const ordinary=await f.recall("What is my name?",at(8),{companion:false});
    expect(ordinary.context).toContain("Alex | name | Priya");
    const tiny=await f.recall("Where do I live?",at(8),{...owner,token_budget:1});
    expect(tiny.memories).toEqual([]);
    expect((await f.recall("What is my name?",at(8),{...owner,withhold_history:true})).memories).toEqual([]);
  } finally {f.store.close();}
});

test("the speaker’s account of a namesake cannot supply personal facts or a source for a self claim",async()=>{
  const f=companionFixture();
  try {
    const home=f.seed("mine",at(1),"My neighbor Alex lives in Paris, but I live in Cavan.",fact("lives_in","Cavan"));
    const other=f.seed("other",at(2),"My neighbor Alex lives in Paris.",fact("lives_in","Paris"));
    f.seed("name",at(3),"My neighbor Alex is called Sandy.",fact("nickname","Sandy"));
    f.seed("taste",at(4),"Alex, my neighbor, prefers quiet weekends.",fact("prefers","quiet weekends"));
    const read=(query:string)=>f.recall(query,at(10),owner);
    expect((await read("Where do I live?")).memories.map(m=>m.id)).toEqual([home.id]);
    expect((await read("What is my nickname?")).memories).toEqual([]);
    const claim=await read("When did I say I prefer quiet weekends?");
    expect(claim.memories).toEqual([]);
    expect(claim.companion?.verification).toMatchObject({status:"unverified",sources:[]});
    const neighbor=await read("Where does my neighbor Alex live?");
    expect(neighbor.memories.map(m=>m.id)).toEqual([other.id]);
    expect(neighbor.context).toContain("Alex");
    expect(neighbor.context).not.toContain("about the user");
    expect((await read("Did I say Alex prefers quiet weekends?")).companion?.verification?.status).toBe("related_source");
    f.remove("other");
    expect((await read("Where does my neighbor Alex live?")).memories).toEqual([]);
  } finally {f.store.close();}
});

test("an owner named Alex keeps their actual name, literal objects, history and correction excerpts",async()=>{
  const f=companionFixture();
  try {
    f.seed("name",at(1),"My name is Alex.",fact("name","Alex"));
    const old=f.seed("old",at(2),"I am Alex and I live in Lima.",fact("lives_in","Lima"));
    const account="I was wrong, I live in Alex City and never lived in Lima.";
    f.seed("correction",at(3),account,{...fact("lives_in","Alex City"),change:{type:"correction",target_ids:[old.id]}});
    expect((await f.recall("What is my name?",at(9),owner)).context).toContain("User | name | Alex");
    expect((await f.recall("What is Alex's name?",at(9),owner)).context).toContain("Alex | name | Alex");
    const result=await f.recall("Where do I live?",at(9),owner);
    expect(result.context).toContain("User | lives_in | Alex City");
    expect(result.context).toContain("User | lives_in | Lima");
    expect(result.context).toContain(account);
    expect(result.memories[0].corrections[0]).toMatchObject({target_id:old.id,subject:"Alex",excerpt:account});
    expect(result.tokens_used).toBe(memoryTokens(result.agent_context!));
    f.remove("correction");
    expect((await f.recall("Where do I live?",at(9),owner)).context).toContain("User | lives_in | Lima");
  } finally {f.store.close();}
});

test("protected reads present private episodes without turning an account key into a name",async()=>{
  const f=companionFixture();
  try {
    const content="I learned to fly a glider near the estuary with my aunt.";
    const lesson=f.seed("outing",at(1),content,{subject:"Alex",predicate:"glider_lesson"});
    const query="What did I tell you about the glider?";
    for (const settings of [owner,{...owner,companion_details:false},{...owner,companion:false,companion_details:false},
        {...owner,valid_at:at(10)},{...owner,response_format:"native-v1"}]) {
      const p=await f.recall(query,at(10),settings);
      expect(p.context).toContain("User | glider_lesson | "+content);
      expect(p.agent_context??p.context).not.toContain("Alex");
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??p.context));
      expect(p.memories[0].id).toBe(lesson.id);
      expect(p.memories[0].supports[0]).toMatchObject({event_id:"outing",role:"user",author_id:"alex"});
      if (!("response_format" in settings)) expect(p.memories[0]).toMatchObject({subject:"Alex",kind:"episode"});
    }
    expect((await f.recall(query,at(10),{companion:false})).context).toContain("Alex | glider_lesson");
    expect((await f.recall("Who is Alex?",at(10),owner)).memories).toEqual([]);
    const person=f.seed("other",at(2),"My neighbor Alex runs a bicycle repair shop.",{
      subject:"Alex",predicate:"runs",object:"a bicycle repair shop"});
    for (const q of ["What does my neighbor Alex run?", "Who is Alex, my neighbor?", "What can you tell me about Alex?"]) {
      const p=await f.recall(q,at(10),owner);
      expect(p.memories.map(m=>m.id)).toEqual([person.id]);
      expect(p.context).toContain("Alex | runs | a bicycle repair shop");
    }
    f.remove("other");
    expect((await f.recall("Who is Alex, my neighbor?",at(10),owner)).memories).toEqual([]);
    const story=f.seed("sentence",at(3),"My neighbor Alex runs a diving school.",{
      subject:"Alex",predicate:"runs"});
    const question=await f.recall("Who is my neighbor Alex?",at(10),owner);
    expect(question.memories.map(m=>m.id)).toEqual([story.id]);
    expect(question.context).toContain("Alex | runs | My neighbor Alex runs a diving school.");
  } finally {f.store.close();}
});
