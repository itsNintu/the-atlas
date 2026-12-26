import {test,expect} from "bun:test";
import {lab,at,first,question,tea} from "./connect-lab.ts";
import {Client} from "../plugins/atlas-memory/scripts/client.ts";
import {request} from "../plugins/atlas-memory/scripts/wire.ts";
import {memoryGraph} from "../src/memory-graph.ts";
import {relay,toolsAccess} from "../plugins/atlas-memory/scripts/tools.ts";

const root={session:"origin",source:"one",producer:"owner_input" as const,visibility:"shared" as const,
  occurred_at:at,text:first};
const answer="For breakfast I suggest bergamot tea, given your preference.";
const reply=(source:string,turn:string)=>({session:"reading",source,producer:"assistant_reply" as const,reply_to:turn,
  occurred_at:"2026-02-02T00:00:00.000Z",text:answer});
async function setup(){
  const f=await lab(),a=await f.bind("hermes"),b=await f.bind("paradev");
  a.client.capture(root);await a.client.box.flush();await f.drain();
  f.decisions.set(answer,{...tea,scope:"agent:paradev",kind:"hypothesis",object:"the suggestion of bergamot tea for breakfast"});
  const ask=(turn:string)=>b.client.recall({session:"reading",turn,query:question});
  const read=await ask("first");
  expect(await b.client.emit("reading",read,()=>{})).toBe(true);
  const delivered=read.recall_id!;
  const prior=f.store.one("SELECT id FROM memories").id;
  const graph=()=>memoryGraph(f.app.memory,f.store.authenticate(b.c.token),{agent_id:b.c.agent_id,include_history:true});
  return {f,a,b,ask,read,delivered,prior,graph};
}
for(const action of ["forget","correction","revoke"]){
  test(action+" invalidates already digested echoes, late answers and undelivered packets",async()=>{
    const {f,a,b,ask,delivered,prior,graph}=await setup();
    try{
      b.client.capture(reply("sent","first"));
      const pending=(b.client.box.db.query("SELECT body FROM deliveries").get() as any).body;
      expect(JSON.parse(pending).context_id).toBe(delivered);
      expect(await b.client.box.flush()).toBe(1);
      await f.drain();
      const later=await ask("second");
      b.client.capture(reply("late","second"));
      if(action==="forget"){
        a.client.capture({...root,text:"",operation:"delete",revision:2});await a.client.box.flush();
      }else if(action==="correction"){
        const r=await request(a.c,"/v1/memory/inspect",2000,JSON.stringify({agent_id:"hermes",memory_id:prior}));
        const corrected=await request(a.c,"/v1/memory/correct",3000,JSON.stringify({agent_id:"hermes",protocol:a.c.protocol,
          client_id:a.c.client_id,scope:"user:alex",memory_id:prior,expected_sha256:r.data.proof_sha256,change:"correction",
          statement:"My choice was jasmine tea.",object:"jasmine tea"}),"correct");
        expect(corrected.status).toBe(200);
      }else{
        expect((await f.call("POST","/v1/memory/grants",{principal_id:b.binding.principal_id,scope:"user:alex",actions:[]})).status).toBe(200);
      }
      f.restart();
      let output="";
      expect(await b.client.emit("reading",later,s=>output=s)).toBe(false);
      expect(output).toBe("");
      const restarted=new Client(b.c,b.state);
      try{await restarted.box.flush();expect(restarted.box.status().outbox.stale).toBe(1)}
      finally{restarted.close()}
      await f.drain();
      expect(f.seen.filter(i=>i.event.content===answer)).toHaveLength(1);
      expect(graph().edges.every(row=>row.scope!=="agent:paradev")).toBe(true);
      expect(f.app.store.one("SELECT COUNT(*) n FROM memory_events WHERE content=?",answer).n).toBe(0);
      const packet=await ask("third");
      if(action!=="correction")expect(packet.count).toBe(0);
      else{expect(packet.count).toBe(1);expect(packet.context).toContain("jasmine tea")}
    }finally{f.close()}
  });
}
test("packet cannot be moved between sessions, changed in place, revived, or consumed twice",async()=>{
  const {f,b,read,ask}=await setup();
  try{
    let emissions=0;
    const send=(d:any,session="reading")=>b.client.emit(session,d,()=>{emissions++});
    expect(await send(read)).toBe(false);
    const fresh=await ask("second");
    expect(await send(fresh,"wrong")).toBe(false);
    expect(await send({...fresh,context:"altered"})).toBe(false);
    expect(await send(fresh)).toBe(true);
    expect(await send(fresh)).toBe(false);
    const paused=await ask("third");
    b.client.box.privacy("session","reading",true);b.client.box.privacy("session","reading",false);
    expect(await send(paused)).toBe(false);
    expect(emissions).toBe(1);
  }finally{f.close()}
});

test("a server clock rollback cannot extend delivery, continuation or delayed answer authorization",async()=>{
  const {f,b,ask,delivered}=await setup();
  try{
    const live=await ask("second");
    const later=new Date(Date.now()+600_000).toISOString();
    f.store.run("UPDATE memory_recalls SET created_at=?",later);
    let placed=false;
    expect(await b.client.emit("reading",live,()=>{placed=true})).toBe(false);
    expect(placed).toBe(false);
    expect(await b.client.continuing("reading","first",0,delivered)).toBe(false);
    b.client.capture(reply("delayed","first"));
    await b.client.box.flush();
    expect(b.client.box.status().outbox.stale).toBe(1);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE role='assistant'").n).toBe(0);
  }finally{f.close()}
});

test("withdrawing the required agent read grant permanently retires shared deliveries, even across a fast regrant",async()=>{
  const {f,b,ask,delivered,graph}=await setup();
  try{
    b.client.capture(reply("accepted","first"));
    await b.client.box.flush();await f.drain();
    expect(graph().edges.some(row=>row.scope==="agent:paradev")).toBe(true);
    const held=await ask("in-flight");
    const grant=(actions:string[])=>f.call("POST","/v1/memory/grants",{
      principal_id:b.binding.principal_id,scope:"agent:paradev",actions});
    expect((await grant(["write","delete"])).status).toBe(200);
    expect((await grant(["read","write","delete"])).status).toBe(200);
    f.restart();
    expect(await b.client.emit("reading",held,()=>{})).toBe(false);
    expect(await b.client.continuing("reading","first",0,delivered)).toBe(false);
    expect(graph().edges.every(row=>row.scope!=="agent:paradev")).toBe(true);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content=?",answer).n).toBe(0);
    const current=await b.client.doctor();
    expect(current.reauthorization_required).toBe(true);
    b.client.box.authorize(current.capture_epoch!);
    const fresh=await ask("fresh-approval");
    expect(await b.client.emit("reading",fresh,()=>{})).toBe(true);
  }finally{f.close()}
});

for(const boundary of ["offline","embedding","placement","tool approval"]){
  test("restored grants cannot silently renew a connector "+boundary,async()=>{
    const {f,b,ask}=await setup();
    try{
      async function regrant(){
        for(const actions of [["read"],["read","write","delete"]]){
          const change=await f.call("POST","/v1/memory/grants",
            {principal_id:b.binding.principal_id,scope:"user:alex",actions});
          expect(change.status).toBe(200);
        }
      }
      const receipts=()=>f.store.one("SELECT COUNT(*) n FROM memory_recalls").n;
      if(boundary==="embedding"){
        let triggered=0;
        f.synthetic.embed=async()=>{
          triggered++;await regrant();return {vectors:[],model:"disabled"};
        };
        expect((await ask("during")).context).toBe("");
        expect(triggered).toBe(1);
        f.synthetic.embed=async()=>({vectors:[],model:"disabled"});
        expect(receipts()).toBe(1);
      }else if(boundary==="placement"){
        const d=await ask("held");
        expect(d.count).toBe(1);
        await regrant();
        expect(await b.client.emit("reading",d,()=>{throw Error("unexpected placement")})).toBe(false);
      }else if(boundary==="tool approval"){
        const lookup=()=>relay(b.client,"reading","sandbox",{jsonrpc:"2.0",id:3,
          method:"tools/call",params:{name:"recall",arguments:{query:question,thread_id:"ignored"}}});
        toolsAccess(b.client,"reading","sandbox",true);
        expect(JSON.stringify(await lookup())).toContain("bergamot");
        await regrant();
        expect(JSON.stringify(await lookup())).not.toContain("bergamot");
      }else{
        await regrant();
        f.restart();
        let embedded=0;
        f.synthetic.embed=async()=>{embedded++;return {vectors:[],model:"disabled"}};
        expect((await ask("offline")).context).toBe("");
        expect(embedded).toBe(0);
        expect(receipts()).toBe(1);
      }
      expect(b.client.box.status().blocked).toBe("grant_denied");
      const status=await b.client.doctor();
      expect(status.reauthorization_required).toBe(true);
      b.client.box.authorize(status.capture_epoch!);
      expect((await b.client.packet({session:"reading",turn:"reauthorized",query:question})).context).toContain("bergamot");
    }finally{f.close()}
  });
}

for(const withdrawn of [false,true]){
  test("an expired local offer still binds a late reply to its "+(withdrawn?"withdrawn":"current")+" evidence",async()=>{
    const {f,a,b,delivered}=await setup();
    try{
      if(withdrawn){
        a.client.capture({...root,text:"",operation:"delete",revision:2});
        expect(await a.client.box.flush()).toBe(1);
      }
      b.client.box.db.run("UPDATE local_state SET v=json_set(v,'$.expires',1) WHERE k GLOB 'answer:*'");
      b.client.box.db.run("UPDATE turns SET created=1");
      f.restart();
      const late=new Client(b.c,b.state);
      try{
        expect(await late.continuing("reading","first",0,delivered)).toBe(false);
        expect(late.injected("reading","first",delivered)).toBe(false);
        expect(late.capture(reply("delayed","first"))).toBe("captured");
        const pending=(late.box.db.query("SELECT body FROM deliveries WHERE body IS NOT NULL").get() as any).body;
        expect(JSON.parse(pending).context_id).toBe(delivered);
        expect(await late.box.flush()).toBe(withdrawn?0:1);
        expect((await late.packet({session:"reading",turn:"first",query:question})).state).toBe("duplicate");
        expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content=?",answer).n).toBe(withdrawn?0:1);
        const data=late.box.db.query("SELECT v FROM local_state").all();
        expect(JSON.stringify(data)).not.toContain("bergamot");
      }finally{late.close()}
    }finally{f.close()}
  });
}

for(const event of ["demoted","expired"]){
  test("a "+event+" delivery cannot legitimize itself as a new independent source",async()=>{
    const {f,a,b,ask,prior,graph}=await setup();
    try{
      b.client.capture(reply("sent","first"));await b.client.box.flush();await f.drain();
      expect(graph().edges.some(row=>row.scope==="agent:paradev")).toBe(true);
      const second=await ask("second");
      const current=f.store.one("SELECT job_id FROM memory_events WHERE role='user'");
      if(event==="demoted"){
        f.app.memory.reviewAdmission(f.store.authenticate(a.c.token),"hermes",current.job_id,prior,1,"session_local_owner_correction");
      }else{
        // Simulate the clock crossing the end time on two in-flight packets.
        f.store.run("UPDATE memory_delivery_links SET valid_to=? WHERE memory_id=?",at,prior);
        f.store.run("UPDATE memories SET valid_to=? WHERE id=?",at,prior);
      }
      f.restart();
      expect(await b.client.emit("reading",second,()=>{})).toBe(false);
      expect(graph().edges.every(row=>row.scope!=="agent:paradev")).toBe(true);
      const topic="Is the breakfast tea suggestion still relevant?";
      expect((await b.client.recall({session:"reading",query:topic,turn:"third"})).context).toBe("");
      expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content=?",answer).n).toBe(1);
      b.client.capture({...reply("recent","third"),text:"Additional unrelated words."});
      await b.client.box.flush();await f.drain();
      expect(JSON.stringify(f.seen.at(-1).recent_events)).not.toContain(answer);
      expect(JSON.stringify(f.seen.at(-1).candidates)).not.toContain(answer);
    }finally{f.close()}
  });
}
