import {test,expect} from "bun:test";
import {at,first,lab,tea} from "./connect-lab.ts";
import {memoryGraph} from "../src/memory-graph.ts";
import {now} from "../src/store.ts";

const summary="My breakfast tea routine includes a warm cup of bergamot.";
const detail="For breakfast I keep a porcelain cup for the warm tea routine.";
const ask="Which porcelain cup is in the breakfast tea routine?";

async function chain(expiry?:string){
  const f=await lab();
  try{
    const a=await f.bind("hermes");
    const actor=()=>f.store.authenticate(a.c.token);
    const utter=async(text:string,source:string,session=source)=>{
      expect(a.client.capture({session,source,producer:"owner_input",visibility:"shared",occurred_at:at,text})).toBe("captured");
      expect(await a.client.box.flush()).toBe(1);
      await f.drain();
      return a.client.box.get("last_job");
    };
    f.decisions.set(first,{...tea,valid_to:expiry??null});
    const job=await utter(first,"root");
    const byPredicate=(p:string)=>f.store.one("SELECT * FROM memories WHERE predicate=?",p);
    const root=byPredicate(tea.predicate);
    f.decisions.set(summary,{subject:"Breakfast tea routine",predicate:"serving_temperature",object:"warm bergamot",derived_from:[root.id]});
    await utter(summary,"middle");
    const middle=byPredicate("serving_temperature");
    expect(middle?.derived).toBe(1);
    f.decisions.set(detail,{subject:"Breakfast tea routine",predicate:"cup_material",object:"porcelain cup",derived_from:[middle.id]});
    await utter(detail,"tip");
    const tip=byPredicate("cup_material");
    expect(tip?.derived).toBe(1);
    const graph=(recorded_at=now())=>memoryGraph(f.app.memory,actor(),{agent_id:"hermes",include_history:true,recorded_at});
    const demote=()=>f.app.memory.reviewAdmission(actor(),"hermes",job,root.id,1,"session_local_owner_correction");
    expect(graph().edges).toHaveLength(3);
    return {f,a,job,root,middle,tip,actor,graph,demote,utter};
  }catch(e){f.close();throw e}
}

for(const reason of ["generated","demotion","missing","version"]){
  test("support for a consolidation follows every parent in historical views, curation and doctor after "+reason,async()=>{
    const {f,a,job,root,tip,actor,graph,demote,utter}=await chain();
    try{
      const before=now();await Bun.sleep(3);
      if(reason==="demotion")await demote();
      if(reason==="generated")f.store.run("UPDATE memory_events SET role='tool' WHERE job_id=?",job);
      if(reason==="missing")f.store.run("DELETE FROM memory_lineage WHERE parent_id=?",root.id);
      if(reason==="version")f.store.run("UPDATE memories SET version=version+1 WHERE id=?",root.id);
      f.restart();
      const surviving=reason==="version"||reason==="missing"?[root.id]:[];
      expect(graph().edges.map(x=>x.id)).toEqual(surviving);
      expect(graph(before).edges).toHaveLength(reason==="demotion"?3:surviving.length);
      expect(f.app.memory.support(tip)).toHaveLength(0);
      expect(f.app.memory.effective(tip,now(),now())).toBeNull();
      expect((await a.client.doctor()).latest?.owner_input?.learned).toBe(0);
      expect((await f.call("POST","/v1/memory/inspect",{agent_id:"hermes",memory_id:tip.id},a.c.token)).status).toBe(404);
      expect(f.app.memory.candidates(actor().workspace_id,["user:alex"],ask).map(r=>r.id)).toEqual(surviving);
      await utter(ask,"probe","tip");
      expect(JSON.stringify(f.seen.at(-1).candidates)).not.toContain(tip.id);
      expect(f.store.one("SELECT COUNT(*) n FROM memory_supports").n).toBe(3);
    }finally{f.close()}
  });
}

test("restored direct evidence cites only the independent later source and excludes the demoted interval",async()=>{
  const {f,a,root,job,demote,utter,graph}=await chain();
  try{
    await demote();
    const during=now();
    await Bun.sleep(3);
    const restored=await utter(first,"new");
    const sources=f.app.memory.support(root);
    expect(sources.map(x=>x.job_id)).toEqual([restored]);
    expect(graph(during).edges).toHaveLength(0);
    expect(graph().edges.map(e=>e.id)).toEqual([root.id]);
    expect(graph().edges.find(x=>x.id===root.id)?.sources.map((x:any)=>x.job_id)).toEqual([restored]);
    expect((await f.call("GET","/v1/memory/jobs/"+job,undefined,a.c.token)).body.data.learned).toBe(0);
    expect((await a.client.doctor()).latest?.owner_input?.learned).toBe(1);
    const inspect=await f.call("POST","/v1/memory/inspect",{agent_id:"hermes",memory_id:root.id},a.c.token);
    expect(inspect.status).toBe(200);
    expect(inspect.body.data.support_count).toBe(1);
  }finally{f.close()}
});

test("the shortest parent interval also closes derived placement leases",async()=>{
  const expiry=new Date(Date.now()+3600_000).toISOString();
  const {f,a,tip}=await chain(expiry);
  try{
    const packet=await a.client.recall({session:"check",turn:"before",query:ask});
    expect(packet.context).toContain("porcelain cup");
    expect(f.store.one("SELECT valid_to FROM memory_delivery_links WHERE memory_id=? AND recall_id=?",tip.id,packet.recall_id).valid_to).toBe(expiry);
    expect(f.app.memory.effective(tip,expiry,now())).toBeNull();
  }finally{f.close()}
});
