import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {readTurn} from "../src/companion-cues.ts";
import {companionState} from "../src/companion-state.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const topic="winter ferries", reason="the port now has an icebreaker", question="How has your view of "+topic+" changed over time?";
function crossing(){
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  const say=(id:string,day:number,object:string,claim={},flags={})=>f.seed(id,at(day),"I favor "+topic+" because "+object+".",
    {subject:topic,predicate:"agent_favors",object,...claim},{...assistant,...flags});
  const read=async(extra={})=>{
    const response=await app.fetch(new Request("https://example.invalid/v1/recall",{method:"POST",
      headers:{authorization:"Bearer "+f.owner.token,"content-type":"application/json"},
      body:JSON.stringify({agent_id:"wren",thread_id:"home",companion:true,unverified_speaker:false,
        companion_details:true,query:question,embedding_wait_ms:0,valid_at:at(3100),token_budget:300,...extra})}));
    expect(response.status).toBe(200);
    const {data}:any=await response.json();
    expect(data.tokens_used).toBe(memoryTokens(data.agent_context));
    return data;
  };
  return {...f,say,read};
}

test("a recent repetition can support a dated change without taking credit for it or voting twice",async()=>{
  const f=crossing();
  try{
    const old=f.seed("old",at(1),"I oppose winter ferries because the bay freezes.",
      {subject:topic,predicate:"agent_opposes",object:"the bay freezes"},assistant);
    const change=f.say("change",2,reason,{change:{type:"state_change",target_ids:[old.id]}});
    const same=f.say("same",3000,reason,{valid_from:at(2)});
    expect(same.id).toBe(change.id);
    const single=await f.read();
    const newer=f.say("newer",3002,reason,{confidence:0.65,valid_to:at(3110)},{thread_id:"away"});
    const packet=await f.read();
    const view=packet.companion.opinions[0];
    expect(view.evidence).toEqual(single.companion.opinions[0].evidence);
    expect(view.basis).toHaveLength(1);
    expect(view.basis[0]).toMatchObject({distant:true,reason,source:{event_id:"change",memory_id:change.id},
      reaffirmed_by:{event_id:"newer",revision:1,role:"assistant",memory_id:newer.id,occurred_at:at(3002)}});
    expect(view.basis[0].source).toEqual(packet.companion.earlier_opinions[0].replaced_by);
    expect(packet.agent_context).toContain('"reaffirmed_for":"'+reason+'"');
    expect(packet.agent_context.split(reason)).toHaveLength(2);
    for(const extra of [{conversation_scope:"thread"},{valid_at:at(3110)},{valid_at:at(3001)}]){
      const current=await f.read(extra);
      expect(current.companion.opinions[0].basis[0].reaffirmed_by.event_id).toBe("same");
    }
    f.remove("newer");
    expect((await f.read()).companion.opinions[0].basis[0].reaffirmed_by.event_id).toBe("same");
    f.remove("same");
    const alone=await f.read();
    expect(alone.companion.opinions[0].basis[0].reaffirmed_by).toBeUndefined();
    expect(alone.agent_context).toContain('"older_for":"'+reason+'"');
    expect(alone.companion.opinions[0].view).toBe("unsettled");
  }finally{f.store.close();}
});

test("an ineligible, withheld, or superseded repetition cannot document a current reason",async()=>{
  const f=crossing();
  try{
    const old=f.seed("old",at(1),"I oppose winter ferries because the bay freezes.",
      {subject:topic,predicate:"agent_opposes",object:"the bay freezes"},assistant);
    f.say("change",2,reason,{change:{type:"state_change",target_ids:[old.id]}});
    for(const [i,flags] of [{companion_curation:false},{author_id:"agent:other"},{role:"user",author_id:"alex"},
      {metadata:{part_count:2,part_index:1}}].entries()) f.say("unusable-"+i,3000+i,reason,{},flags);
    const stale=await f.read();
    expect(stale.companion.opinions[0].view).toBe("unsettled");
    expect(stale.companion.opinions[0].basis[0].reaffirmed_by).toBeUndefined();
    f.say("renewed",3010,reason);
    const proof=(await f.read()).companion.opinions[0].basis[0].reaffirmed_by;
    expect(proof.event_id).toBe("renewed");
    for(const extra of [{withhold_history:true},{companion_details:false},{valid_at:at(3005)},
      {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
      {recent_context:[{role:"user",content:"I'm on speakerphone."}]}]){
      const p=await f.read(extra);
      expect(JSON.stringify(p)).not.toContain("reaffirmed_by");
      expect(JSON.stringify(p)).not.toContain(proof.memory_id);
    }
    f.say("renewed",3011,"the deck has more room",{}, {revision:2});
    const changed=await f.read();
    expect(JSON.stringify(changed)).not.toContain("reaffirmed_by");
    expect(changed.agent_context).toContain("the deck has more room");
  }finally{f.store.close();}
});

test("independent reasons preserve word boundaries and quantities while superficial punctuation adds no vote",async()=>{
  const query="Do you have a view on "+topic+"?";
  for(const [first,second,distinct] of [["the panels are a part","the panels are apart",true],
    ["the queue lasts 1,5 hours","the queue lasts 15 hours",true],
    ["the cost is 1/5 of a flight","the cost is 15 of a flight",true],
    ["the ride is stress free","The ride is stress-free",false],
    ["the route is clear","The route is clear!",false]] as const){
    const f=crossing();
    try{
      for(const [index,object] of [first,second].entries()){
        const row=f.say("reason"+index,3000,object);
        expect(companionEpisodeAllowed(row.decision,row.e),object).toBe(true);
      }
      const view=(await f.read({query})).companion.opinions[0];
      expect(view.basis,second).toHaveLength(distinct?2:1);
      const latest=view.lean;
      f.remove("reason1");
      const alone=(await f.read({query})).companion.opinions[0];
      if(distinct) expect(latest).toBeGreaterThan(alone.lean);
      else expect(latest).toEqual(alone.lean);
    }finally{f.store.close();}
  }
  // The projection also handles decimal points even when the sentence
  // reader conservatively withholds that form of source text.
  const positions=["the queue lasts 1.5 hours","the queue lasts 15 hours"].map((reason,i)=>({
    reason,topic,side:"for" as const,confidence:0.9,disputed:false,
    source:{role:"assistant" as const,client_id:"story",memory_id:"view-"+i,event_id:"e-"+i,revision:1,occurred_at:at(2)}}));
  const state=companionState({positions,experiences:[],principles:[],bounded:false},readTurn(query),at(10),2);
  expect(state.opinions[0].basis).toHaveLength(2);
});
