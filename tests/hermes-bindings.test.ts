import {expect,test} from "bun:test";
import {hermes} from "../plugins/hermes/bridge.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";
import {at,first,lab,question} from "./connect-lab.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";

const owner={platform:"discord",sender_id:"100",chat_id:"500"};
const cfg={share_owner:true,owners:[owner]},none={share_owner:true,owners:[]};
const native={protocol:PROTOCOL,platform:owner.platform,sender:owner.sender_id,chat:owner.chat_id,
  message:"1",kind:"owner",text:first,thread:"",session:"s",turn:"t",project:"hermes:discord",at:Date.parse(at)};
const change={change:"message_edited",edited_at:"2026-02-04T00:00:00Z",text:"Now I prefer toast."};
test("Hermes admits matching private DMs only and rejects threaded speech and edits",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  const invoke=(action:string,thread:unknown,extra:any={})=>
    hermes(c.client,{...native,action,thread,...extra},cfg) as Promise<any>;
  try{
    for(const thread of ["topic"," ",0,false]){
      expect((await invoke("admit",thread)).state).toBe("ignored");
      expect((await invoke("begin",thread)).state).toBe("unattested");
    }
    expect(c.client.box.status().spool.n).toBe(0);
    for(const [i,thread] of [undefined,null,""].entries()){
      const item={message:"m"+i,turn:"t"+i};
      expect((await invoke("admit",thread,item)).state).toBe("admitted");
      expect((await invoke("begin","",item)).state).toBe("captured");
      for(const other of ["topic",0])
        expect((await invoke("change",other,{...item,...change})).state).toBe("withheld");
    }
    await c.client.box.flush();
    expect(f.store.all("SELECT content FROM memory_events").map(e=>e.content)).toEqual([first,first,first]);
  }finally{f.close()}
});

for(const cut of ["current","deleted","offline","changed platform","revoked","pause","deadline"]){
  test("Hermes rechecks evidence at final middleware placement across processes when "+cut,async()=>{
    const f=await lab(),c=await f.bind("hermes"),p=await f.bind("portable");
    try{
      const input={session:"desk",source:"initial",producer:"owner_input" as const,occurred_at:at,
        visibility:"shared" as const,text:first};
      p.client.capture(input);await p.client.box.flush();await f.drain();
      const request={...native,text:question};
      await hermes(c.client,{...request,action:"admit"},cfg);
      const offer:any=await hermes(c.client,{...request,action:"begin"},cfg);
      expect(offer.context).toContain("bergamot");
      if(cut==="deleted"){
        p.client.capture({...input,operation:"delete",text:"",revision:2});
        await p.client.box.flush();
      }
      if(cut==="revoked")await f.call("POST","/v1/memory/grants",{
        principal_id:c.binding.principal_id,scope:"user:alex",actions:[]});
      if(cut==="offline")f.setOnline(false);
      if(cut==="pause")c.client.box.privacy("session","s",true);
      if(cut==="deadline")c.client.box.db.run(
        "UPDATE local_state SET v=json_set(v,'$.offer.deadline',1) WHERE k GLOB 'answer:*'");
      f.restart();
      const next=new Client(c.c,c.state);
      try{
        const place=()=>hermes(next,{...request,action:"placed",text:undefined,recall_id:offer.recall_id,
          platform:cut==="changed platform"?"telegram":native.platform},cfg);
        const [result,duplicate]=await Promise.all([place(),place()]);
        expect(duplicate).toMatchObject({ok:false});
        expect(result).toMatchObject({ok:cut==="current"});
        if(cut==="offline")f.setOnline(true);
        expect(await place()).toMatchObject({ok:false});
        expect(next.box.status().activity.emitted?.n??0).toBe(Number(cut==="current"));
        expect(next.box.status().activity.placed?.n??0).toBe(Number(cut==="current"));
        const stored=JSON.stringify(next.box.db.query("SELECT * FROM local_state").all());
        expect(stored).not.toContain("bergamot");
      }finally{next.close()}
    }finally{f.close()}
  });
}
test("connector recovery is visible independently of delivery and never pretends to be a capture",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  try{
    for(const recovered of [false,true,false]){
      const result=await hermes(c.client,{protocol:PROTOCOL,action:"flush",recovered},cfg);
      expect(result).toMatchObject({delivered:0,signal:"unseen"});
    }
    expect((await c.client.doctor()).local.activity.bridge_recovered.n).toBe(1);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  }finally{f.close()}
});
test("a malformed pairing list or disabled scheduler cannot authorize a late callback",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  const invoke=(action:string,options:any,b:any={})=>hermes(c.client,{...native,action,...b},options) as Promise<any>;
  try{
    for(const peers of [null,false,{},0,""])
      expect((await invoke("admit",{...cfg,peers})).state).toBe("sender_mismatch");
    const cron={platform:"cron",kind:"report"};
    expect((await invoke("begin",{capture_reports:true},cron)).state).toBe("report");
    expect((await invoke("reply",{capture_reports:false},{...cron,id:"final",text:"A new report."})).state).toBe("withheld");
    expect(c.client.box.status().spool.n).toBe(0);
  }finally{f.close()}
});
test("profile removes a native mapping between ingress, execution, reply and edit, while deletion remains possible",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  const invoke=(action:string,options:any=cfg,b:any={})=>hermes(c.client,{...native,action,...b},options) as Promise<any>;
  try{
    expect((await invoke("admit",none)).state).toBe("sender_mismatch");
    expect((await invoke("admit",{...cfg,peers:[owner]})).state).toBe("sender_mismatch");
    expect((await invoke("admit",cfg,{sender:"10"})).state).toBe("sender_mismatch");
    expect((await invoke("admit",cfg,{kind:"peer"})).state).toBe("sender_mismatch");
    expect((await invoke("admit")).state).toBe("admitted");
    expect((await invoke("begin",none)).state).toBe("sender_mismatch");
    expect((await invoke("begin")).state).toBe("unattested");
    expect((await invoke("admit")).state).toBe("admitted");
    expect((await invoke("begin")).state).toBe("captured");
    expect((await invoke("reply",none,{id:"final",text:"A reply."})).state).toBe("withheld");
    await c.client.box.flush();await f.drain();
    expect((await invoke("change",none,change)).state).toBe("sender_mismatch");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
    expect((await invoke("change",none,{change:"message_deleted"})).state).toBe("captured");
    await c.client.box.flush();
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect((await invoke("change",cfg,change)).state).toBe("stale");
  }finally{f.close()}
});

test("native edits use the stable platform key and respect a newly private sharing policy",async()=>{
  const f=await lab(),c=await f.bind("hermes");
  const options={owner_platform:"discord",owner_native_ids:["100"],owner_chats:["500"],share_owner:true};
  const invoke=(action:string,conf:any=options,b:any={})=>hermes(c.client,{...native,action,...b},conf) as Promise<any>;
  try{
    expect((await invoke("admit", {...options,owner_native_ids:"01001"})).state).toBe("sender_mismatch");
    expect((await invoke("admit")).state).toBe("admitted");
    expect((await invoke("begin")).state).toBe("captured");
    await c.client.box.flush();await f.drain();
    expect((await invoke("change",{...options,share_owner:false},change)).state).toBe("captured");
    expect(await c.client.box.flush()).toBe(1);
    expect(f.store.one(`SELECT c.visibility FROM memory_event_controls c JOIN memory_heads h ON h.event_pk=c.event_pk`))
      .toEqual({visibility:"private"});
    expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(0);
  }finally{f.close()}
});
