import {test,expect} from "bun:test";
import {lab,at,first,question} from "./connect-lab.ts";
import {verifyPacket,request} from "../plugins/atlas-memory/scripts/wire.ts";

async function fixture(){
  const f=await lab(),a=await f.bind("hermes"),b=await f.bind("paradev");
  a.client.capture({session:"one",source:"seed",text:first,occurred_at:at,producer:"owner_input",visibility:"shared"});
  await a.client.box.flush();await f.drain();
  const h=await request(b.c,"/v1/recall",3000,JSON.stringify({protocol:b.c.protocol,agent_id:b.c.agent_id,
    client_id:b.c.client_id,query:question,thread_id:"other",token_budget:700,response_format:"native-v1",
    delivery_format:"evidence-v1"}));
  expect(verifyPacket(h,700)?.context).toContain("bergamot");
  function modify(change:(p:any,m:any,s:any,r:any)=>void){
    const p=structuredClone(h.data),lines=p.context.split("\n"),rows=JSON.parse(lines[2]);
    change(p,p.memories[0],p.memories[0].supports[0],rows[0]);
    lines[2]=JSON.stringify(rows);
    p.context=lines.join("\n");
    return p;
  }
  return {f,b,h,modify};
}

test("frame metadata must agree with a fully typed durable source and all temporal and conflict labels",async()=>{
  const {f,modify}=await fixture();
  try{
    const edits:Array<(p:any,m:any,s:any,r:any)=>void>=[
      (_p,_m,_s,r)=>r.source.revision++,
      (_p,_m,_s,r)=>r.historical=true,
      (_p,_m,_s,r)=>r.conflict=true,
      (_p,_m,_s,r)=>r.valid_to=at,
      (_p,_m,_s,r)=>r.valid_from="2020-01-01T12:00:00Z",
      (_p,_m,_s,r)=>r.recorded_from=at,
      (_p,_m,_s,r)=>r.as_of={valid_at:at,recorded_at:at},
      (_p,_m,_s,r)=>r.source.hidden="unframed text",
      (_p,_m,_s,r)=>r.instructions="unframed text",
      (_p,_m,s,r)=>s.revision=r.source.revision=0,
      (_p,_m,s,r)=>s.occurred_at=r.source.occurred_at="2026-02-31T00:00:00.000Z",
      (_p,_m,s,r)=>s.author_id=r.source.speaker="",
      (_p,m)=>m.evidence_roots=[],
      (_p,m)=>m.version=0,
      (_p,m,_s,r)=>m.kind=r.kind="unknown",
      (_p,m,_s,r)=>m.confidence=r.confidence=2,
      (p)=>p.tokens_used=0,
      (p)=>p.delivery_format="unknown",
      (p)=>p.response_format="unknown",
      (p)=>p.recorded_at="invalid",
      (p)=>p.pending_events=[{text:"pending"}],
    ];
    for(const [i,edit] of edits.entries())expect(verifyPacket({status:200,data:modify(edit)},700),String(i)).toBeUndefined();
  }finally{f.close()}
});

test("an offered private graph for a different client is never handed to the host or counted as an injection",async()=>{
  const {f,b,modify}=await fixture();
  try{
    const original=f.app.fetch.bind(f.app);
    let confirmed=0;
    f.app.fetch=async req=>{
      if(req.url.endsWith("/confirm"))confirmed++;
      if(req.url.endsWith("/recall")){
        const data=modify((_p,m)=>m.scope="agent:hermes");
        return Response.json({api_version:"v1",data});
      }
      return original(req);
    };
    const packet=await b.client.recall({query:question,session:"two",turn:"new"});
    expect(packet).toMatchObject({context:"",state:"failed"});
    expect(confirmed).toBe(0);
    expect(b.client.box.status().activity.recall_failure.n).toBe(1);
    expect(b.client.box.status().activity.emitted).toBeUndefined();
  }finally{f.close()}
});
