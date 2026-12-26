import { expect, test } from "bun:test";
import { Memory } from "../src/memory.ts";
import { memoryGraph } from "../src/memory-graph.ts";
import { sourceConversation } from "../src/recall-conversation.ts";
import { assistant, at, companionFixture, offline } from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const own={unverified_speaker:false,companion_details:true};
const local={...own,conversation_scope:"thread"};
const guest={unverified_speaker:true,conversation_scope:"thread"};
const vault={thread_id:"vault"};
const other={thread_id:"lobby",author_id:"guest"};
const fact=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
const alias=(label="Selendra",short="Pia")=>({
  ...fact(label,"keeps","the notebook"),entity_aliases:[{canonical:label,aliases:[short]}],
});
const query="Who left the brass key in the cupboard?";
const key=fact("Pia","left","brass key in cupboard");
const capture=(f:Fixture,opts={})=>f.seed("witness",at(1),"Selendra, also called Pia, keeps the notebook.",alias(),opts);
const graph=(f:Fixture,params={})=>memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(20),...params});

test("an erased alias cannot acquire support from the other thread that used it",async()=>{
  const f=companionFixture();
  try {
    capture(f,vault);
    const brief=f.seed("brief",at(2),"Pia left the brass key in the cupboard.",key);
    const target=f.seed("target",at(3),"The telescope belongs to Pia.",
      {...fact("Telescope","belongs_to","Pia"),object_entity:true});
    const dependent=f.seed("dependent",at(4),"The key was in the kitchen.",
      {...fact("Brass key","in","kitchen"),derived_from:[brief.id]},assistant);
    const elsewhere=f.seed("elsewhere",at(5),"The yellow curtains are in the loft.",fact("Curtains","color","yellow"));
    const old=await f.recall(query,at(20),own);
    expect(old.context).toContain("Selendra");
    expect((await f.recall(query,at(20),local)).context).not.toContain("Selendra");
    expect(graph(f,{owner_view:true}).edges.map(edge=>edge.id)).toContain(target.id);
    expect(graph(f,{owner_view:true}).edges.map(edge=>edge.id)).toContain(dependent.id);
    // A second speaker has just the same names and an independent witness.
    f.seed("guest-proof",at(5),"Selendra, also called Pia, keeps the notebook.",alias(),other);
    f.event("witness","",at(6),{...vault,operation:"delete",revision:2});
    // Keep the other conversation intact. Its wording cannot identify Pia.
    expect(f.store.one("SELECT content FROM memory_events WHERE id=?",brief.e.id).content).toBe(brief.e.content);
    const memory=new Memory(f.store,offline);
    for (const recorded_at of [old.recorded_at,undefined]) {
      for (const response_format of ["full","native-v1"]) {
        for (const options of [own,local,{unverified_speaker:false,companion:false}]) {
          for (const q of [query,"Who does the telescope belong to?", "Where was the brass key?"]) {
            const p=await memory.recall(f.actor,{agent_id:"wren",thread_id:"home",query:q,embedding_wait_ms:0,
              valid_at:at(20),companion:true,...options,recorded_at,response_format});
            expect(JSON.stringify(p)).not.toMatch(/Selendra|witness|guest-proof/);
            expect(p.memories.map(m=>m.id)).not.toContain(dependent.id);
          }
        }
      }
      const view=graph(f,{owner_view:true,recorded_at,include_history:true});
      expect(view.edges.map(edge=>edge.id)).toEqual([elsewhere.id]);
      expect(JSON.stringify(view)).not.toContain("Selendra");
    }
    const context=sourceConversation(f.store,brief.e,["agent:wren"]);
    expect(memory.candidates(f.actor.workspace_id,["agent:wren"],"brass key telescope",8,undefined,context)).toEqual([]);
    // A new mention of the long name alone cannot republish the pairing.
    f.seed("long",at(7),"Selendra bought a kite.",fact("Selendra","bought","kite"));
    expect((await f.recall(query,at(20),local)).context).not.toContain("Selendra");
    const fresh=f.seed("fresh",at(8),"Pia has a green umbrella.",fact("Pia","has","green umbrella"));
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",fresh.id).subject).toBe("Pia");
    expect((await f.recall("Who has the green umbrella?",at(20),local)).context).toContain("Pia");
  } finally {f.store.close();}
});

test("another independent alias explanation survives one retirement, then a new binding applies only to new claims",async()=>{
  const f=companionFixture();
  try {
    capture(f);
    f.seed("same",at(2),"Pia is another name for Selendra, who keeps the notebook.",alias());
    const prior=f.seed("brief",at(3),"Pia left the brass key in the cupboard.",key);
    f.remove("witness");
    const current=await f.recall(query,at(5),own);
    expect(current.context).toContain("Selendra");
    f.seed("same",at(6),"Jasira, also called Pia, keeps the notebook.",alias("Jasira"),{revision:2});
    const next=f.seed("future",at(7),"Pia owns a violin.",fact("Pia","owns","violin"));
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",next.id).subject).toBe("Jasira");
    expect((await f.recall("Who owns the violin?",at(8),own)).context).toContain("Jasira");
    for (const recorded_at of [undefined,current.recorded_at]) {
      for(const owner_view of [true,false]) {
        const result=graph(f,{include_history:true,recorded_at,owner_view});
        expect(result.edges.map(edge=>edge.id)).not.toContain(prior.id);
        expect(JSON.stringify(result)).not.toContain("Selendra");
      }
      const packet=await f.recall(query,at(8),{companion:false,recorded_at});
      expect(packet.memories.map(m=>m.id)).not.toContain(prior.id);
      expect(JSON.stringify(packet)).not.toContain("Selendra");
    }
  } finally {f.store.close();}
});

test("guest aliases need their own surviving explanation, including after ordinary raw retention",async()=>{
  const f=companionFixture();
  try {
    capture(f,other);
    f.seed("brief",at(2),"Pia left the brass key in the cupboard.",key,other);
    f.seed("outside",at(3),"Selendra, also called Pia, keeps the notebook.",alias(),{...other,thread_id:"annex"});
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    const read=()=>f.recall(query,at(4),{...guest,thread_id:"lobby"});
    expect((await read()).context).toContain("Selendra");
    f.event("witness","",at(5),{...other,operation:"delete",revision:2});
    expect(JSON.stringify(await read())).not.toContain("Selendra");
    const fresh=f.seed("fresh",at(6),"Pia owns a green umbrella.",fact("Pia","owns","green umbrella"),other);
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",fresh.id).subject).toBe("Pia");
  } finally {f.store.close();}
});

test("a prior identity expansion is proved again at export, including after assembly yields",async()=>{
  const f=companionFixture();
  try {
    const prior=f.seed("short",at(1),"WPF runs the booth.",fact("WPF","runs","booth"),vault);
    const full=f.seed("long",at(2),"WPF stands for West Pier Ferry. They run the booth.",fact("West Pier Ferry","runs","booth"),vault);
    f.worker.applyReconciliation({id:full.receipt.job_id},full.e,full.id,{
      index:0,duplicate_ids:[],candidate_identities:[{id:prior.id,subject:"West Pier Ferry"}],
    },[prior]);
    const later=f.seed("later",at(3),"WPF sells cinnamon tea.",fact("WPF","sells","cinnamon tea"));
    const tea="Who sells cinnamon tea?";
    expect((await f.recall(tea,at(4),own)).context).toContain("West Pier Ferry");
    expect((await f.recall(tea,at(4),local)).context).not.toContain("West Pier Ferry");
    const pending=f.recall(tea,at(4),own);
    f.event("long","",at(5),{...vault,operation:"delete",revision:2});
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    expect(JSON.stringify(await f.recall(tea,at(6),own))).not.toContain("West Pier Ferry");
    for (const owner_view of [true,false]) {
      const view=graph(f,{owner_view,include_history:true});
      expect(view.edges.map(edge=>edge.id)).toContain(prior.id);
      expect(view.edges.map(edge=>edge.id)).not.toContain(later.id);
      expect(JSON.stringify(view)).not.toContain("West Pier Ferry");
    }
  } finally {f.store.close();}
});
