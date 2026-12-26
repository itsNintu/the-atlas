import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const opts={token_budget:180,unverified_speaker:false,companion_details:true,session_start:true,thread_id:"return"};
type Fixture=ReturnType<typeof companionFixture>;
function tell(f:Fixture,day:number,hour=12) {
  return f.seed("visit-"+day+"-"+hour,at(day,hour),
    "I tied violet ribbon number "+day+" to the bamboo frame of my kite at "+hour+" o'clock.",
    {predicate:"personal_moment"});
}
const hello=(f:Fixture,query="Hello",extra={},day=24)=>f.recall(query,at(day),{...opts,...extra});

test("a returning speaker can be welcomed without imputing a feeling to a neutral account",async()=>{
  const f=companionFixture();
  try {
    const first=(await hello(f)).companion!;
    for(const day of [7,14,21]) {
      tell(f,day);
      expect(!!(await hello(f)).companion!.response.prior_visits).toBe(day===21);
    }
    for(const query of ["Hello","Good morning!","hi Wren","hey, wren!","HI, @WREN.","Good evening, Wren","Good afternoon"]) {
      const p=await hello(f,query), state=p.companion!;
      expect(state.response.prior_visits?.map(x=>x.event_id),query).toEqual(["visit-7-12","visit-14-12","visit-21-12"]);
      expect(state.relationship).toEqual(first.relationship);
      expect(state.emotions).toEqual(first.emotions);
      expect(state.character).toEqual(first.character);
      expect(state.grounding).toEqual(first.grounding);
      expect(state.reflection).toBeNull();
      expect(p.memories).toEqual([]);
      expect(p.agent_context).toContain("welcome back");
      expect(p.agent_context).not.toContain("2026");
      expect(JSON.stringify(p)).not.toMatch(/violet|bamboo|kite/i);
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("welcome back");
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    }
    f.remove("visit-14-12");
    expect((await hello(f)).companion).toEqual(first);
  } finally { f.store.close(); }
});

test("the welcome uses separated, recent encounters and respects both clocks",async()=>{
  const f=companionFixture();
  try {
    tell(f,1,23);
    tell(f,2,0);
    tell(f,3,0);
    expect((await hello(f)).companion!.response.prior_visits).toBeUndefined();
    tell(f,4,0);
    const read=async(day:number,extra={})=>!!(await hello(f,"Hi",extra,day)).companion?.response.prior_visits;
    expect(await read(3)).toBe(false);
    expect(await read(4)).toBe(true);
    expect(await read(25,{recorded_at:"2000-01-01T00:00:00Z"})).toBe(false);
    expect(await read(185)).toBe(false);
    tell(f,530);
    expect(await read(531)).toBe(true);
    expect(await read(550)).toBe(false);
  } finally { f.store.close(); }
});

test("a private greeting needs room, a verified owner, approved details and no audience change",async()=>{
  const f=companionFixture();
  try {
    for(const day of [3,8,14]) tell(f,day);
    const baseline=await hello(f);
    expect(baseline.companion!.response.prior_visits?.length).toBe(3);
    for(const token_budget of [0,1,4,14,baseline.tokens_used-1,baseline.tokens_used,100]) {
      const p=await hello(f,"Hello",{token_budget});
      const enough=token_budget>=baseline.tokens_used;
      expect(!!p.companion?.response.prior_visits).toBe(enough);
      expect(!!p.agent_context?.includes("welcome back")).toBe(enough);
      expect(atlasTurnInstructions(p as AtlasPacket).includes("welcome back")).toBe(enough);
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
    }
    for(const query of ["Hi Mina","Hey, Mina","Hello everyone","Good night","Hi! It's Mina.",
        "Hello, Wren and Mina", "Write 'Hello' on the poster.", "Translate good evening.", "‘Hello’",
        "Hello! No memories today.", "How are you?", "Hi, can we talk?", "Hi, please forget that."]) {
      expect((await hello(f,query)).companion?.response.prior_visits,query).toBeUndefined();
    }
    for(const extra of [{companion_details:false},{companion:false,companion_details:undefined},{unverified_speaker:undefined},
        {conversation_scope:"thread",unverified_speaker:true,thread_id:"home"},
        {conversation_scope:"thread",thread_id:"home"},{reply_style:"task"},{reply_style:"listen"},
        {reply_style:"respect_boundary"},{reply_style:"let_go"},{reply_style:"safety"},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]}]) {
      const p=await hello(f,"Hello",extra);
      expect(p.companion?.response.prior_visits,JSON.stringify(extra)).toBeUndefined();
      expect(p.agent_context??"").not.toContain("welcome back");
    }
  } finally { f.store.close(); }
});

test("an unresolved objection takes priority over a routine welcome",async()=>{
  const f=companionFixture();
  try {
    for(const day of [1,3,7])tell(f,day);
    f.seed("objection",at(21),"You broke my trust.");
    const p=await hello(f);
    expect(p.companion!.response.prior_visits).toBeUndefined();
    expect(p.companion!.relationship.repair).toBe("unresolved");
  } finally { f.store.close(); }
});
