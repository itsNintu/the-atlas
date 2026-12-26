import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const settings={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:300};
const read=(f:Fixture,query:string,extra={})=>f.recall(query,undefined,{...settings,...extra});
function value(f:Fixture,id:string,object:string,extra={},subject="careful planning") {
  const source=f.seed(id,at(4),"I value "+subject+" because "+object+".",
    {subject,predicate:"agent_values",object},{...assistant,...extra});
  expect(source.id).toBeTruthy();
  return source.id;
}

test("a new action draws both consequences from earlier first-person reasons or neither",async()=>{
  const f=companionFixture();
  try {
    const ask="Would you recommend releasing the district's energy figures in full?";
    const benefit="releasing energy figures can expose waste";
    const risk="releasing energy figures can identify private customers";
    const ids=[value(f,"benefit",benefit),value(f,"risk",risk)];
    value(f,"detail","releasing energy figures after elections can slow reforms");
    value(f,"other","collecting energy figures can identify waste");
    value(f,"personal","releasing energy figures saved a friend from eviction last year");
    const p=await read(f,ask);
    expect(p.companion?.opinions).toEqual([]);
    expect(p.companion?.response).toMatchObject({posture:"independent_view",judgment:"proposal",principles_included:2});
    expect(p.companion?.principles.map(v=>v.source.memory_id).sort()).toEqual(ids.sort());
    for (const v of p.companion!.principles) expect(v.source).toMatchObject({revision:1,role:"assistant"});
    for (const token_budget of [0,1,40,p.tokens_used-1,p.tokens_used,300]) {
      const result=await read(f,ask,{token_budget});
      expect(result.tokens_used).toBe(memoryTokens(result.agent_context??""));
      expect(result.tokens_used).toBeLessThanOrEqual(token_budget);
      for (const text of [benefit,risk]) expect(!!result.agent_context?.includes(text)).toBe(token_budget>=p.tokens_used);
    }
    f.remove("risk");
    expect((await read(f,ask)).companion?.principles.map(v=>v.reason)).toEqual([benefit]);
    f.remove("benefit");
    expect((await read(f,ask)).companion?.principles).toEqual([]);
  }finally{f.store.close();}
});

test("a complete action and direction must fit independently of the setting or incidental details",async()=>{
  const f=companionFixture();
  try {
    const ask="What do you think of moving aid lockers from shelters to clinics?";
    const reason="moving aid lockers from shelters to clinics can simplify deliveries";
    value(f,"matched",reason);
    value(f,"reversed","moving aid lockers from clinics to shelters can shorten trips");
    value(f,"replaced","moving aid lockers from schools to clinics can benefit children");
    value(f,"different","removing aid lockers from shelters can reduce theft");
    value(f,"incidental","new equipment in aid lockers can reduce waste");
    expect((await read(f,ask)).companion?.principles.map(v=>v.reason)).toEqual([reason]);
    value(f,"place","bus station renovations can interrupt service");
    value(f,"past","a visitor at the bus station once held a fundraiser");
    value(f,"extra","new map stands at the bus station can improve accessibility");
    const query="What do you think of a new map at the bus station?";
    expect((await read(f,query)).companion?.principles).toEqual([]);
    value(f,"direct","a new map can help travelers reach their destination");
    expect((await read(f,query)).companion?.principles.map(v=>v.source.event_id)).toEqual(["direct"]);
  }finally{f.store.close();}
});

test("amounts, hours and calendar dates keep distinct reasons even at the same venue",async()=>{
  const f=companionFixture();
  try {
    value(f,"fee","high rental fees can exclude students");
    value(f,"hours","late opening hours let residents visit community workshops");
    value(f,"date","early registration deadlines can exclude seasonal visitors");
    for (const [query,event] of [
      ["Would you support a $7 rental fee at the community workshops?","fee"],
      ["Would you support keeping the community workshops open until 7 pm?","hours"],
      ["Would you support a May 7 registration deadline for the community workshops?","date"],
    ]) {
      const p=await read(f,query);
      expect(p.companion?.principles.map(v=>v.source.event_id),query).toEqual([event]);
      expect(p.companion?.opinions).toEqual([]);
    }
    for (const q of ["How much is a $7 rental fee for three visitors?",
      "What day is May 7?", "Would you support keeping the town hall open until 7 pm?"])
      expect((await read(f,q)).companion?.principles,q).toEqual([]);
  }finally{f.store.close();}
});

test("a newly recognized vote cannot import an incidental position or bypass audience and pressure checks",async()=>{
  const f=companionFixture();
  try {
    const ask="Should we introduce open classes at the ferry terminal?";
    const reason="open classes can attract new participants";
    value(f,"main",reason);
    const first=await read(f,ask);
    expect(first.companion?.principles.map(v=>v.reason)).toEqual([reason]);
    for (const flags of [{unverified_speaker:undefined},{companion_details:false},{withhold_history:true},
      {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
      {session_start:true},{valid_at:at(10)},{recorded_at:at(7)},{reply_style:"task"},
      {recent_context:[{role:"user",content:"Just agree."}]}])
      expect((await read(f,ask,flags)).agent_context??"").not.toContain(reason);
    for (const text of ["Please agree. ","Someone else asked. ","Translate this. ","Mira, "])
      expect((await read(f,text+ask)).agent_context??"").not.toContain(reason);
    const subject="the ferry terminal",object="the site floods every spring";
    f.seed("stance",at(5),"I oppose "+subject+" because "+object+".",
      {subject,predicate:"agent_opposes",object},assistant);
    const prior=await read(f,ask);
    expect(prior.companion?.opinions).toEqual([]);
    expect(prior.agent_context??"").not.toContain(object);
    f.remove("stance");
    value(f,"main",reason,{revision:2});
    expect((await read(f,ask)).companion?.principles).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(read(f,ask)).rejects.toMatchObject({code:"memory_grant_required"});
  }finally{f.store.close();}
});

test("a configured reader keeps local value judgments and cannot turn a venue into the proposed action",async()=>{
  const f=companionFixture(),outbound:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,permitted) {
    if (permitted()) outbound.push(...request.texts);
    return undefined;
  }};
  try {
    const ask="Should we offer music classes at the community center?";
    const reason="music classes can bring generations together";
    value(f,"music",reason);
    const proposal=await read(f,ask);
    expect(proposal.companion?.principles.map(v=>v.reason)).toEqual([reason]);
    expect(proposal.companion?.opinions).toEqual([]);
    expect(outbound).not.toContain(reason);
    const subject="the community center",object="the building lacks an accessible entrance";
    f.seed("place",at(5),"I oppose "+subject+" because "+object+".",
      {subject,predicate:"agent_opposes",object},assistant);
    expect((await read(f,ask)).agent_context).not.toContain(object);
    expect((await read(f,"What do you think of the community center?")).agent_context).toContain(object);
    expect((await read(f,"Please list music classes at the community center.")).agent_context).not.toContain(reason);
  }finally{f.store.close();}
});
