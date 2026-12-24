import { test, expect } from "bun:test";
import { EvidenceBatch } from "../src/recall-hydration.ts";
import { companionFixture, assistant, at } from "./companion-fixture.ts";
import { now } from "../src/store.ts";

type Fixture = ReturnType<typeof companionFixture>;

const location = {kind:"assertion" as const,subject:"Maple parcel",predicate:"stored_in"};
const guest = {author_id:"reader",thread_id:"reader"};
function populate(f:Fixture) {
  return f.store.transaction(()=>{
    const old=f.seed("east",at(1),"The maple parcel is in the east hall.",{...location,object:"east hall"});
    const prior=f.seed("west",at(6),"I moved the maple parcel to the west hall.",
      {...location,object:"west hall",change:{type:"state_change",target_ids:[old.id]}});
    f.seed("north",at(7),"The maple parcel is in the north hall. I was wrong about the west hall.",
      {...location,object:"north hall",change:{type:"correction",target_ids:[prior.id]}});
    f.seed("again",at(7),"I confirm the maple parcel is in the north hall.",{...location,object:"north hall"});
    const courier=f.seed("courier",at(5),"Mira, also called Mimi, carries the maple parcel.",
      {...location,subject:"Mira",predicate:"carries",object:"Maple parcel",object_entity:true,
        entity_aliases:[{canonical:"Mira",aliases:["Mimi"]}]});
    f.seed("courier-home",at(5),"Mimi stays by the old mill.",
      {...location,subject:"Mimi",predicate:"lives_in",object:"the old mill"});
    f.seed("courier-summary",at(5),"Mira carried the maple parcel.",
      {...location,subject:"Mira",predicate:"carried",object:"Maple parcel",object_entity:true,derived_from:[courier.id]},assistant);
    f.seed("view",at(12),"I favor bike delivery because it reduces traffic.",
      {subject:"bike delivery",predicate:"agent_favors",object:"it reduces traffic"},assistant);
    f.seed("satisfaction",at(14),"I was proud of my first harvest.");
    for (let i=0;i<42;i++) {
      const subject="Maple box "+i;
      const opts=i%7===1?guest:{};
      f.seed("box-"+i,at(1+i%10),subject+" is in locker "+i+".",
        {...location,subject,object:"locker "+i},opts);
      f.seed("mood-"+i,at(1+i,i%24),[
        "I trust you.","I am grateful.","I feel angry.","I care about you.","I am proud.","I feel anxious.",
      ][i%6],{},opts);
    }
    return {cut:prior.e.accepted_at,root:old.e.id};
  });
}

function stable(p:Awaited<ReturnType<Fixture["recall"]>>) {
  const { recall_id, retrieval, ...body } = p;
  return {...body,retrieval:Object.fromEntries(Object.entries(retrieval).filter(([k])=>!k.endsWith("_ms")))};
}

test("batched evidence equals individually hydrated packets across clocks, audiences and source withdrawal",async()=>{
  const f=companionFixture();
  const prime=EvidenceBatch.prototype.prime;
  try {
    const {cut}=populate(f);
    const all=now();
    let staged=0;
    for (const removed of [false,true]) {
      if (removed) {f.remove("north");f.remove("courier");f.remove("mood-12");f.remove("view");}
      for (const [i,query] of ["Where was the maple parcel before?", "Where is the maple parcel?",
        "What about Mira?", "What do you think of bike delivery?", "Maple", "Hello",
        "How has our relationship changed?", "How did I feel about my first harvest?"].entries()) {
        for (const [j,params] of [{},{thread_id:"reader"},{recorded_at:cut},{response_format:"native-v1"},
            {companion:false},{conversation_scope:"thread"},{token_budget:64}].entries()) {
          const recall=()=>f.recall(query,at([2,6,22,46][(i+j)%4]),
            {recorded_at:all,token_budget:320,session_start:i===5,...params});
          EvidenceBatch.prototype.prime=function(rows){staged+=rows.length;prime.call(this,rows);};
          const fast=stable(await recall());
          EvidenceBatch.prototype.prime=()=>{};
          const independent=stable(await recall());
          expect(fast).toEqual(independent);
          expect(JSON.stringify(fast)).not.toMatch(/"(?:own_root|metadata_json|source_roots|causal_json|has_demotion|source_pk)"/);
        }
      }
    }
    expect(staged).toBeGreaterThan(1000);
  } finally {EvidenceBatch.prototype.prime=prime;f.store.close();}
},20000);

test("staging honors the granted scope and workspace before loading any support, and clear drops every record",()=>{
  const f=companionFixture();
  try {
    populate(f);
    const foreign=f.store.authenticate(f.store.bootstrap("Separate synthetic workspace").token);
    f.memory.bind(foreign,foreign.id,"wren");
    const other=f.seed("foreign",at(1),"The map is yellow.",{...location,object:"yellow"},{},foreign);
    const shared=f.seed("shared",at(1),"The map is white.",{...location,object:"white",scope:"user:alex"});
    const rows=f.store.all("SELECT * FROM memories");
    const batch = new EvidenceBatch(f.store,f.actor.workspace_id,["agent:wren"],now());
    batch.prime(rows);
    expect(batch.get(other.id)).toBeUndefined();
    expect(batch.get(shared.id)).toBeUndefined();
    const local=rows.filter(m=>m.scope==="agent:wren"&&m.workspace_id===f.actor.workspace_id);
    for (const row of local) {
      const snap=batch.get(row.id)!;
      expect(snap.raw).toEqual(row);
      expect(snap.supports).toEqual(f.memory.support(row));
      expect(snap.origins).toHaveLength(f.store.one("SELECT COUNT(*) AS n FROM memory_supports WHERE memory_id=?",row.id).n);
    }
    batch.clear();
    expect(local.filter(m=>batch.get(m.id))).toHaveLength(0);
  } finally {f.store.close();}
});
