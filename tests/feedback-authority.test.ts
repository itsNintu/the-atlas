import {test,expect} from "bun:test";
import {lab,at,first,question} from "./connect-lab.ts";

async function sample(){
  const f=await lab();
  const a=await f.bind("hermes"),b=await f.bind("paradev");
  a.client.capture({session:"one",source:"m1",text:first,producer:"owner_input",visibility:"shared",occurred_at:at});
  expect(await a.client.box.flush()).toBe(1);
  await f.drain();
  const agent_id=b.c.agent_id;
  const ask=await f.call("POST","/v1/recall",{agent_id,query:question,thread_id:b.client.box.thread("two")},b.c.token);
  const {recall_id,memories}=ask.body.data;
  expect(memories).toHaveLength(1);
  const publish=async(text:string)=>{
    b.client.capture({session:"two",source:"r",producer:"assistant_reply",text,occurred_at:at});
    expect(await b.client.box.flush()).toBe(1);
    await f.drain();
  };
  await publish("The breakfast preference is in the previous message.");
  const e=f.store.one("SELECT * FROM memory_events WHERE agent_id=?",agent_id);
  const use={agent_id,recall_id,used_memory_ids:[memories[0].id],outcome_event_id:e.event_id};
  const post=(key?:string)=>f.call("POST","/v1/feedback",use,b.c.token,key);
  const grants=async(actions:string[])=>expect((await f.call("POST","/v1/memory/grants",{
    principal_id:b.binding.principal_id,scope:"user:alex",actions})).status).toBe(200);
  return {f,a,e,post,grants};
}

test("utility requires both read and write grants to every reinforced scope, including after restart and on replay",async()=>{
  const {f,post,grants}=await sample();
  try{
    await grants(["read"]);
    f.restart();
    expect((await post()).status).toBe(403);
    await grants(["write"]);
    expect((await post()).status).toBe(403);
    expect(f.store.one("SELECT use_count FROM memories").use_count).toBe(0);
    await grants(["read","write"]);
    expect((await post("first")).body.data.reinforced).toBe(1);
    expect((await post("first")).body.data.idempotent_replay).toBe(true);
    await grants([]);
    expect((await post("first")).status).toBe(403);
    expect(f.store.one("SELECT use_count FROM memories").use_count).toBe(1);
  }finally{f.close()}
});
test("a receipt cannot reinforce deleted evidence or supply an excluded output for feedback",async()=>{
  const {f,a,e,post}=await sample();
  try{
    f.store.run("UPDATE memory_event_controls SET visibility='excluded' WHERE event_pk=?",e.id);
    expect((await post()).status).toBe(400);
    f.store.run("UPDATE memory_event_controls SET visibility='private' WHERE event_pk=?",e.id);
    expect(a.client.capture({session:"one",source:"m1",text:"",producer:"owner_input",operation:"delete",
      revision:2,occurred_at:at})).toBe("captured");
    expect(await a.client.box.flush()).toBe(1);
    expect((await post()).status).toBe(400);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_feedback").n).toBe(0);
  }finally{f.close()}
});
