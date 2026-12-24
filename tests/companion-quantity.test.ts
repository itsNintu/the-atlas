import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import type {AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

function ledger(){
  const f=companionFixture();
  let calls=0;
  f.memory.reader={enabled:()=>true,async score(request){
    calls++;
    return request.texts.map((_,i)=>i?-50:50);
  }};
  const tell=(key:string,day:number,text:string)=>{
    const item=f.seed(key,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(item.decision,item.e),text).toBe(true);
  };
  const read=async(query:string,expected="",extra={})=>{
    const p=await f.recall(query,at(15),{unverified_speaker:false,companion_details:true,valid_at:undefined,...extra});
    expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(expected?[expected]:[]);
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    return p;
  };
  return {...f,read,tell,calls:()=>calls};
}

const scenarios=[
  ["How many spare towels did we pack for the gym?","We packed eighteen spare towels for the gym.",
    "We packed seventeen spare towels for the gym.","We didn't pack any spare towels for the gym.",
    "I packed eight spare towels for the gym.","We intended to pack eight spare towels for the gym.",
    "We packed eight spare towels for the river.","We sent eight spare towels for the gym."],
  ["How many spools of thread did I buy at the market?","I bought thirty-five spools of thread at the market.",
    "I bought seven spools of thread at the market.","I never bought spools of thread at the market.",
    "I ordered five spools of thread at the market.","I bought five bags of thread at the market.",
    "I bought five spools of wire at the market.","We bought five spools of thread at the market."],
  ["How much did I spend on the lilacs?","I spent £17.65 on the lilacs.",
    "I spent 20 pounds on the lilacs.","I was wrong about the lilacs. That was a guess.",
    "I spent two hours on the lilacs.","I spent €36.05 on the lilacs. That was just my guess.",
    "I spent three dollars on the lilacs and roses.","I spent $32 on the lilacs delivery."],
  ["How much did we pay for the parcel?","We paid forty dollars for the parcel.",
    "We paid $24 for the parcel.","We never paid for the parcel.",
    "We were quoted thirty dollars for the parcel.","We paid $24 for the parcel. In fact I paid twice that much.",
    "We had a budget of $28 for the parcel.","We paid twelve dollars for the parcel. I can't be sure."],
  ["How thick is my walnut plank?","My walnut plank is 2.5 cm thick.",
    "My walnut plank is six inches thick.","I measured the wrong plank.",
    "My walnut plank is 2.5 cm wide.","My walnut plank is 2.5 cm thick in my drawing.",
    "My walnut plank is 7 cm thick. That was a rumour.","My walnut plank is almost 2.5 cm thick."],
  ["How long was the garden hose Casey measured for us?","The gardener is called Casey. They measured the garden hose for us, 12 metres long.",
    "Casey measured the garden hose for us at 15 metres long.","I was mistaken. I was wrong about the hose.",
    "The gardener is called Casey. They measured the garden hose for my friend, 18 metres long.",
    "The gardener is called Arden. They measured the garden hose for us, 18 metres long.",
    "The gardener is called Casey. Mo measured the garden hose for us, 18 metres long.",
    "Casey measured the garage hose for us, 18 metres long."],
] as const;

test("an exact price, count or measurement needs the same actor, action, item and unit",async()=>{
  for (const [q,answer,alternative,withdrawn,...other] of scenarios) {
    const f=ledger();
    try {
      for (const [i,t] of other.entries()) f.tell("other"+i,i+1,t);
      await f.read(q);
      f.tell("answer",6,answer);
      const p=await f.read(q,"answer");
      expect(p.agent_context).toContain(answer);
      for (const t of other) expect(p.agent_context).not.toContain(t);
      f.tell("conflict",7,alternative);
      await f.read(q);
      f.remove("conflict");
      await f.read(q,"answer");
      f.tell("deny",8,withdrawn);
      await f.read(q);
      f.tell("tie",8,answer);
      await f.read(q);
      f.tell("confirmed",9,answer);
      await f.read(q,"confirmed");
      for(const key of ["confirmed","tie","deny","answer"]) f.remove(key);
      await f.read(q);
      expect(f.calls()).toBe(0);
    }finally{f.store.close()}
  }
});

test("history can follow an ordinary greeting without using it as evidence",async()=>{
  const f=ledger();
  try {
    const [q,answer]=scenarios[2];
    f.tell("purchase",2,answer);
    const prior=(content:string)=>({recent_context:[{role:"user",content}]});
    await f.read(q,"purchase",prior("Hello!"));
    for(const opts of [{withhold_history:true},prior("Proofread my next question."),prior("Never use my history."),
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{token_budget:1},{companion_details:false}])
      expect((await f.read(q,"",opts)).agent_context).not.toContain("17.65");
    expect(f.calls()).toBe(0);
  }finally{f.store.close()}
});

test("the name and measurement must stand alone or follow the identification of that person",async()=>{
  const f=ledger();
  try {
    const q=scenarios[5][0];
    const report="Casey measured the garden hose for us at 15 metres long.";
    for(const [i,prefix] of ["I am writing a play.","I saved a sample sentence.",
        "The person from the studio is called Luc.","I dreamed about something."].entries())
      f.tell("line"+i,i+1,prefix+" "+report);
    for(const [i,noun] of ["poem","dog","prototype","film","artist from my play"].entries())
      f.tell("label"+i,i+1,"The "+noun+" is called Casey. "+report.replace("Casey","They"));
    await f.read(q);
    f.tell("witness",7,report);
    const p=await f.read(q,"witness");
    expect(p.companion?.recollections?.[0].via).toBe("event");
    expect(p.agent_context).not.toContain("prototype");
    expect(f.calls()).toBe(0);
  } finally {f.store.close()}
});

test("a high reader score cannot substitute a wrong speaker, assignment, price or unit",async()=>{
  const f=ledger();
  try {
    const [q,answer]=scenarios[2];
    f.tell("time",1,"I spent two hours on the lilacs.");
    const prior=[
      {role:"user",content:"The example comes next."},
      {role:"assistant",content:"Now write your next question."},
      {role:"assistant",content:"Hi!",author_id:"agent:hazel"},
      {role:"user",content:"Hi!",author_id:"other"},
      {role:"user",content:"Hi!",type:"tool_output"},
    ];
    for (const item of prior) await f.read(q,"",{recent_context:[item]});
    f.tell("cost",2,answer);
    for (const item of prior) await f.read(q,"",{recent_context:[item]});
    await f.read(q,"cost",{recent_context:[{role:"user",content:"Hi!",author_id:"alex"}]});
    f.tell("retract",3,"I was wrong about the lilacs. I paid in another currency.");
    await f.read(q);
    expect(f.calls()).toBe(0);
  } finally {f.store.close()}
});

test("MCP retains a speaker or message veto when it removes metadata from the recent exchange",async()=>{
  const f=ledger();
  const was=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    const [query,answer]=scenarios[2];
    const routine="Where do I buy my tea?";
    f.tell("cost",1,answer);
    f.tell("place",2,"I buy my tea from the bakery on Feather Lane.");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const send=async (query:string,prior:Record<string,unknown>)=>{
      const request=new Request("http://localhost/mcp",{method:"POST",headers:{
        "Content-Type":"application/json", Accept:"application/json, text/event-stream",
        "X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true","X-Atlas-Result":"host-v1",
        Authorization:"Bearer "+f.owner.token},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
          params:{name:"recall",arguments:{query,thread_id:"home",embedding_wait_ms:0,recent_context:[prior]}}})});
      const body=await (await app.fetch(request)).json() as {result:{structuredContent:AtlasPacket}};
      return body.result.structuredContent;
    };
    for (const [q,expected] of [[query,"17.65"],[routine,"Feather Lane"]]) {
      const greeting={role:"user",content:"Hi!",author_id:"alex"};
      expect((await send(q,greeting)).agent_context).toContain(expected);
      for(const changed of [{author_id:"visitor"},{role:"assistant",author_id:"agent:hazel"},{type:"tool_output"}]){
        const p=await send(q,{...greeting,...changed});
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.companion?.recollections??[]).toEqual([]);
        expect(p.agent_context).not.toContain(expected);
      }
    }
    expect(f.calls()).toBe(0);
  }finally{
    if (was===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=was;
    f.store.close();
  }
});
