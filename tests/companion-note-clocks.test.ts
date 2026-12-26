import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

function notes(){
  const f=companionFixture();
  const a=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
  const stamp=(object:string)=>a("My pots","are marked with a",object);
  const made=(object:string)=>a("Our village pie","is made from",object);
  const record=(subject:string,object:string)=>a(subject,"parcel arrived on",object);
  const old=f.seed("before",at(1),"I marked my pots with a wax dot.",stamp("wax dot"));
  f.seed("after",at(4),"As of today my pots are marked with a silver coin.",{
    ...stamp("silver coin"),change:{type:"state_change",target_ids:[old.id]},
  });
  const error=f.seed("error",at(2),"Our village pie is made from rice.",made("rice"));
  f.seed("fix",at(3),"Our village pie was always made from rye. It was never rice.",{
    ...made("rye"),change:{type:"correction",target_ids:[error.id]},
  });
  f.seed("blue",at(6),"The parcel Sapphire arrived on November 12.",record("Sapphire","November 12"));
  f.seed("red",at(5),"The parcel Ruby arrived on November 15.",record("Ruby","November 15"));
  const read=async(query:string,extra={})=>{
    const p=await f.recall(query,at(12),{valid_at:undefined,companion_details:true,unverified_speaker:false,...extra});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    return p;
  };
  return {...f,read};
}

test("the order of reporting cannot add an arrival year or displace an explicit date",async()=>{
  const f=notes();
  try{
    const q="Which parcel arrived first and what date was it?";
    const p=await f.read(q);
    expect(p.companion?.response.personal_notes).toBe(true);
    expect(p.agent_context).toContain("November 12");
    expect(p.agent_context).toContain("November 15");
    expect(p.agent_context).not.toContain("2026");
    expect(p.memories.map(m=>[m.subject,m.valid_from,m.supports[0].occurred_at]).sort())
      .toEqual([["Ruby",at(5),at(5)],["Sapphire",at(6),at(6)]]);
    for(const options of [{valid_at:at(12)},{recorded_at:new Date().toISOString()}]){
      const timeline=await f.read(q,options);
      expect(timeline.context).toContain("since 2026-01-06");
      expect(timeline.companion?.response.personal_notes).toBeUndefined();
    }
    expect((await f.read("Since when did I mark my pots with a silver coin?")).context)
      .toContain("since 2026-01-04");
    expect((await f.read(q,{withhold_history:true})).agent_context).not.toContain("November");
  }finally{f.store.close()}
});

test("a requested transition labels both values, in order, and packs both or neither",async()=>{
  const f=notes();
  try{
    const q="How did I mark my pots originally and how do I mark them now?";
    const p=await f.read(q);
    expect(p.memories.map(m=>m.supports[0].event_id)).toEqual(["before","after"]);
    expect(p.context).toMatch(/^Earlier value \(HISTORICAL\).*wax dot\nCurrent value .*silver coin$/);
    expect(p.memories[0].valid_to).toBe(at(4));
    expect(p.memories[1].valid_from).toBe(at(4));
    for(const token_budget of [0,1,p.tokens_used-1]){
      const small=await f.read(q,{token_budget});
      expect(small.memories).toEqual([]);
      expect(small.agent_context).not.toMatch(/wax dot|silver coin/);
      expect(small.companion?.response.personal_notes).toBeUndefined();
    }
    expect((await f.read(q,{token_budget:p.tokens_used})).context).toBe(p.context);
    const past=await f.read("How were my pots marked before the change?");
    expect(past.context).toMatch(/^Earlier value \(HISTORICAL\).*wax dot$/);
    expect(past.context).not.toContain("silver coin");
  }finally{f.store.close()}
});

test("a correction disclaims the mistake before the answer and preserves the full evidence",async()=>{
  const f=notes();
  try{
    const q="Was our village pie made from rice after all?";
    const p=await f.read(q);
    expect(p.context).toMatch(/^\(never-true, not a former state: .*rice\)\nCorrected value .*rye$/);
    expect(p.context).not.toContain("HISTORICAL");
    expect(p.memories).toHaveLength(1);
    expect(p.memories[0].corrections).toMatchObject([{
      meaning:"never_true_not_former_state",source:{event_id:"fix",occurred_at:at(3)},
    }]);
    expect((await f.read(q,{token_budget:p.tokens_used-1})).agent_context).not.toMatch(/rye|rice/);
    f.remove("error");
    expect((await f.read(q)).agent_context).not.toContain("rice");
  }finally{f.store.close()}
});
