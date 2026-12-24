import {expect, test} from "bun:test";
import {assistant, at, companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";

// Run the same questions with a short list of eligible events and again
// with enough unrelated turns to use the title index. Exact equality
// checks dates, attribution and which witnesses made a crowded page.
test("indexed opinion pages preserve the short-history order and source boundaries",async()=>{
  const f=companionFixture();
  try {
    const other=f.store.authenticate(f.store.bootstrap("Second studio").token);
    f.memory.bind(other,other.id,"wren");
    const add=(id:string,subject:string,object:string,day=3,options={},who=f.actor)=>{
      const row=f.seed(id,at(day),"I favor "+subject+" because "+object+".",
        {predicate:"agent_favors",subject,object},{...assistant,...options},who);
      f.worker.validate([row.decision],row.e,f.memory.authorize(who,"wren","write"),[]);
    };
    const garden="Riley's garden", pools="open pools", ferries="night ferries", gates="park gates";
    add("alpha",garden,"children can grow herbs");
    add("bravo","Riley’s garden","neighbors have a place to meet");
    add("charlie","Riley‘s garden","the plants cool the classroom");
    add("pool",pools,"visitors can swim");
    add("late",pools,"families have room to train",18);
    add("sail",ferries,"workers get home safely");
    add("gate",gates,"children can enter safely");
    add("yard","gardens","the ground can drain after rain");
    add("alpha",garden,"the courtyard is peaceful",7,{},other);
    add("away",pools,"the town can open another lane",8,{thread_id:"away"});
    f.event("guest","I am a visitor.",at(9),{thread_id:"away",author_id:"mcp:user:unknown"});
    for(let i=0;i<17;i++) add("reason"+i,pools,"students can take lessons in district "+(i+1));
    const questions=[[garden,pools],[pools,ferries,gates],[garden,pools,ferries,gates,"gardens"],["Riley’s garden"],[ferries]];
    const options={companion_details:true,unverified_speaker:false,token_budget:450};
    const read=async()=>{
      const rows=[];
      for (const names of questions) {
        const query="What do you think about "+names.join(" and ")+"?";
        const packet=await f.recall(query,at(10),options);
        expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
        rows.push(packet.companion!.opinions);
      }
      return rows;
    };
    const before=await read();
    expect(before[0].map(o=>o.topic)).toEqual([garden,pools]);
    // The last two titles have equal length and use the stored ID to break ties.
    expect(before[1].map(o=>o.topic).sort()).toEqual([ferries,pools,gates]);
    expect(before[0][0].basis[0].source.event_id).toBe("alpha");
    expect(JSON.stringify(before)).not.toMatch(/peaceful|to train|another lane/);
    // These older topics cannot change any of the requested views.
    for(let i=0;i<65;i++) add("train"+i,"local trains","residents can commute to station "+(i+1),1,{thread_id:"travel"});
    const query=f.store.all.bind(f.store);
    let merges=0;
    f.store.all=(sql,...params)=>{
      if(sql.includes("topic_start")) merges++;
      expect(params.length).toBeLessThanOrEqual(100);
      return query(sql,...params);
    };
    expect(await read()).toEqual(before);
    expect(merges).toBeGreaterThan(0);
    f.store.all=query;
    const check="What do you think about "+garden+" and "+pools+"?";
    const alternate=await f.state(check,at(10),options,other);
    expect(alternate.opinions).toMatchObject([{topic:garden,basis:[{reason:"the courtyard is peaceful"}]}]);
    f.remove("alpha");
    const fresh=await f.state(check,at(10),options);
    expect(fresh.opinions[0].basis[0].source.event_id).toBe("bravo");
    expect(JSON.stringify(fresh.opinions)).not.toContain("children can grow herbs");
    expect((await f.state(check,at(10),{...options,withhold_history:true})).opinions).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.state(check,at(10),options)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});
