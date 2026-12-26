import {test,expect} from "bun:test";
import {lab,at,first,second,question} from "./connect-lab.ts";
import {keyOf,request} from "../plugins/atlas-memory/scripts/wire.ts";

async function parts(){
  const f=await lab(),origin=await f.bind("hermes"),other=await f.bind("paradev");
  const prefix=keyOf("multi")+":part:";
  async function event(index:number,text:string,revision=1,extra={}){
    const c=origin.c;
    return request(c,"/v1/events",3000,JSON.stringify({client_id:c.client_id,agent_id:c.agent_id,
      protocol:c.protocol,thread_id:"source-thread",event_id:prefix+index,operation:"upsert",revision,visibility:"shared",
      producer:"owner_input",occurred_at:at,observed_at:at,content:text,...extra}),crypto.randomUUID());
  }
  async function ask(){
    return other.client.packet({session:"other",turn:crypto.randomUUID(),query:question});
  }
  return {...f,get store(){return f.store},origin,other,prefix,event,ask};
}

test("withdrawal preview spans the same multi-part owner input and fences delayed unseen pieces",async()=>{
  const f=await parts();
  try{
    expect((await f.event(0,first)).status).toBe(200);
    expect((await f.event(1,second)).status).toBe(200);
    await f.drain();
    expect(f.store.one("SELECT COUNT(*) n FROM memories").n).toBe(2);
    const id=f.store.one("SELECT id FROM memories WHERE subject='Willow project'").id;
    const c=f.other.c;
    const b={agent_id:c.agent_id,memory_id:id};
    const preview=(await request(c,"/v1/memory/inspect",2000,JSON.stringify(b))).data;
    expect(preview.withdrawal.sources).toBe(2);
    expect(preview.withdrawal.claims.map((x:any)=>x.relation).sort()).toEqual(["history","same_source"]);
    const forgotten=await request(c,"/v1/memory/forget",2000,JSON.stringify({...b,client_id:c.client_id,protocol:c.protocol,
      expected_sha256:preview.proof_sha256,scope:preview.scope}),crypto.randomUUID());
    expect(forgotten.data.forgotten).toBe(2);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    f.restart();
    for(const n of [0,1,2,77])expect((await f.event(n,first,7)).data.status).toBe("stale");
    await f.drain();
    expect((await f.ask()).context).toBe("");
  }finally{f.close()}
});

test("owner edit retires prior pieces immediately, validates immutable anchors and rejects late chunks before inference",async()=>{
  const f=await parts();
  try{
    expect((await f.event(1,first)).status).toBe(409);
    expect((await f.event(0,first,1,{event_id:f.prefix+"00"})).status).toBe(400);
    expect((await f.event(0,"Introduction")).status).toBe(200);
    for(const extra of [{thread_id:"other"},{occurred_at:"2026-02-01T01:00:00.000Z"},{producer:"assistant_reply"},{visibility:"private"}])
      expect((await f.event(1,first,1,extra)).status).toBe(409);
    expect((await f.event(1,first,2)).status).toBe(409);
    expect((await f.event(1,first)).status).toBe(200);
    await f.drain();
    expect((await f.ask()).context).toContain("bergamot");
    expect((await f.event(0,"Replacement",2)).status).toBe(200);
    expect((await f.ask()).context).toBe("");
    expect((await f.event(3,first)).data.status).toBe("stale");
    expect((await f.event(1,first,2)).status).toBe(200);
    expect((await f.event(0,"",3,{operation:"delete"})).status).toBe(200);
    expect((await f.event(4,first,4)).data.status).toBe("stale");
    await f.drain();
    expect((await f.ask()).context).toBe("");
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect(f.seen.filter(x=>x.event.content===first)).toHaveLength(1);
  }finally{f.close()}
});

test("the live-part limit counts one revision and a later withdrawal also purges superseded pieces",async()=>{
  const f=await parts();
  try{
    // Writers can restart without having seen a preceding version. The head
    // changes before the late sibling tombstones can be delivered.
    for(let v=1;v<=10;v++){
      expect((await f.event(0,"Opening paragraph",v)).status).toBe(200);
      for(let n=1;n<=7;n++)expect((await f.event((v-1)*64+n,"Paragraph "+n,v)).status).toBe(200);
    }
    f.restart();
    const live=f.store.one("SELECT COUNT(*) n FROM memory_events WHERE status='pending'").n;
    expect(live).toBe(8);
    expect((await f.event(0,"",11,{operation:"delete"})).status).toBe(200);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    await f.drain();
    expect(f.seen).toHaveLength(0);
  }finally{f.close()}
});
