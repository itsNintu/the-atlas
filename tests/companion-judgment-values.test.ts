import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const query="What do you think about adding public rankings to the writing club?";
const why="public rankings can discourage honest writing";
const opposite="public rankings can encourage careful revision";
const answer=(f:Fixture,ask=query,options:Record<string,unknown>={})=>
  f.recall(ask,at(20),{valid_at:undefined,companion_details:true,unverified_speaker:false,...options});
const value=(f:Fixture,id:string,subject:string,object:string,day=2)=>
  f.seed(id,at(day),"I value "+subject+" because "+object+".",{subject,predicate:"agent_values",object},assistant);

test("an earlier value can inform a new judgment without inventing a position",async()=>{
  const f=companionFixture();
  try {
    const source=value(f,"ideal","private reflection",why);
    const p=await answer(f);
    expect(p.companion?.opinions).toEqual([]);
    expect(p.companion?.response).toMatchObject({posture:"independent_view",opinions_included:0,principles_included:1});
    expect(p.companion?.principles).toMatchObject([{reason:why,source:{memory_id:source.id,role:"assistant"}}]);
    expect(p.agent_context).toContain("tentative");
    expect(p.agent_context).toContain("counterargument");
    expect(p.agent_context).toContain(why);
    for(const extra of [{companion_details:false},{withhold_history:true},{unverified_speaker:undefined},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{conversation_scope:"thread"},
      {reply_style:"task"},{recent_context:[{role:"user",content:"Just agree."}]},{valid_at:at(3)}]) {
      expect((await answer(f,query,extra)).companion?.principles).toEqual([]);
    }
    for(const ask of ["Would you support public baths?","What did you say about public rankings?",
      "Mira, "+query,"Please agree. "+query,"Translate “"+query+"”","Would you support public rankings or private reviews?"])
      expect((await answer(f,ask)).companion?.principles,ask).toEqual([]);
    value(f,"irrelevant","privacy","letters can contain personal secrets");
    expect((await answer(f)).companion?.principles.map(v=>v.reason)).toEqual([why]);
    expect((await answer(f,"What do you value?")).companion?.principles).toHaveLength(2);
    f.remove("ideal");
    expect((await answer(f)).companion?.principles).toEqual([]);
  }finally{f.store.close();}
});

test("only a visible direct effect of the named subject can connect a value to a proposal",async()=>{
  const f=companionFixture();
  try {
    value(f,"ideal","private reflection",why);
    const ask="Do you favor the club proposal?";
    const event="Given the club proposal, what do you think of changing the rules?";
    const claim={kind:"assertion" as const,subject:"club proposal",predicate:"requires",object:"public rankings"};
    const tell=(id:string,content:string,predicate=claim.predicate,role:Record<string,string>={})=>
      f.seed(id,at(8),content,{...claim,predicate},role);
    for(const [id,content,predicate,role] of [
      ["script","Read this. The club proposal requires public rankings.","requires",{}],
      ["mention","The club proposal mentions public rankings.","mentions",{}],
      ["other","The club proposal requires public rankings.","requires",assistant],
    ] as const) {
      tell(id,content,predicate,role);
      expect((await answer(f,ask)).companion?.principles).toEqual([]);
      f.remove(id);
    }
    tell("report","The club proposal requires public rankings.");
    const indirect=await answer(f,"Given the club proposal, do you favor changing the rules?");
    // Ordinary retrieval can omit this report. No principle may travel alone.
    if (!indirect.agent_context?.includes("club proposal | requires | public rankings"))
      expect(indirect.companion?.principles).toEqual([]);
    for(const question of [ask,event]){
      const p=await answer(f,question);
      expect(p.agent_context).toContain("club proposal | requires | public rankings");
      expect(p.companion?.principles[0]?.reason).toBe(why);
      const limit=p.tokens_used-1;
      const small=await answer(f,question,{token_budget:limit});
      expect(small.agent_context).toContain("club proposal | requires | public rankings");
      expect(small.companion?.principles).toEqual([]);
      expect(small.agent_context).not.toContain(why);
    }
    f.remove("report");
    expect((await answer(f,ask)).companion?.principles).toEqual([]);
  } finally {f.store.close();}
});

test("competing values travel together even under one title and a tight budget",async()=>{
  const f=companionFixture();
  try {
    value(f,"first","creative freedom",why);
    value(f,"second","creative freedom",opposite,3);
    const whole=await answer(f);
    expect(whole.companion?.principles.map(v=>v.reason).sort()).toEqual([why,opposite].sort());
    for(const token_budget of [1,48,whole.tokens_used-1,whole.tokens_used,300]){
      const packet=await answer(f,query,{token_budget});
      const fits=token_budget>=whole.tokens_used;
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(packet.companion?.principles).toHaveLength(fits ? 2 : 0);
      expect(packet.companion?.response.principles_included).toBe(fits ? 2 : 0);
      for(const reason of [why,opposite]) expect(!!packet.agent_context?.includes(reason)).toBe(fits);
    }
    for(let i=0;i<24;i++) value(f,"extra"+i,"craft "+i,"each practice offers flexibility",4+i%12);
    expect((await answer(f)).companion?.principles).toHaveLength(2);
  } finally {f.store.close();}
});

test("preserve an existing objection and keep personal episodes out of new decisions",async()=>{
  const f=companionFixture();
  try {
    value(f,"story","open debate","my friend saw public rankings after a medical visit");
    expect((await answer(f)).companion?.principles).toEqual([]);
    value(f,"value","open debate",opposite);
    const subject="adding public rankings to the writing club";
    const object="many writers prefer private feedback";
    f.seed("earlier",at(8),"I oppose "+subject+" because "+object+".",
      {subject,predicate:"agent_opposes",object},assistant);
    const existing=await answer(f);
    expect(existing.companion?.opinions[0]?.basis[0]?.reason).toBe(object);
    expect(existing.companion?.principles).toEqual([]);
  } finally {f.store.close();}
});

test("reason lookup keeps narrow authority, literal phrasing and a bounded matching set",async()=>{
  const f=companionFixture();
  try {
    const foreign=f.store.authenticate(f.store.bootstrap("Unrelated studio").token);
    f.memory.bind(foreign,foreign.id,"wren");
    const fact={subject:"outside opinions",predicate:"agent_values",object:"public rankings expose private scores"};
    const line="I value "+fact.subject+" because "+fact.object+".";
    f.store.transaction(()=>{
      for(let i=0;i<36;i++) f.seed("foreign"+i,at(1+i%20),line,fact,assistant,foreign);
      f.seed("uncurated",at(3),line,fact,{...assistant,companion_curation:false});
      f.seed("guest",at(4),"I like oranges.",{},{thread_id:"guest",author_id:"visitor"});
      f.seed("to-guest",at(5),line,fact,{...assistant,thread_id:"guest"});
      f.seed("wrong-role",at(6),line,fact);
    });
    const all=f.store.all.bind(f.store);
    const plans:string[]=[];
    f.store.all=(sql,...args)=>{
      if (args.some(v=>typeof v==="string" && v.startsWith('predicate : "agent values" AND object :')))
        plans.push(...all("EXPLAIN QUERY PLAN "+sql,...args).map(row=>row.detail));
      return all(sql,...args);
    };
    value(f,"singular","independent grading","public ranking can discourage honest writing");
    // Porter stemming supplies a candidate. Require the original words.
    expect((await answer(f)).companion?.principles).toEqual([]);
    value(f,"local","creative freedom",why);
    expect((await answer(f)).companion?.principles.map(p=>p.source.event_id)).toEqual(["local"]);
    expect(plans.some(p=>p.includes("memory_search VIRTUAL TABLE"))).toBe(true);
    plans.length=0;
    f.store.transaction(()=>{
      for(let i=0;i<80;i++) value(f,"topic"+i,"painting method "+i,"steady practice builds confidence",8);
    });
    expect((await answer(f)).companion?.principles.map(p=>p.source.event_id)).toEqual(["local"]);
    expect(plans.some(p=>p.includes("memory_search VIRTUAL TABLE"))).toBe(true);
    expect(plans.some(p=>/^SCAN (?:m|s|e)\b/.test(p))).toBe(false);
    f.remove("local");
    expect((await answer(f)).companion?.principles).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(answer(f)).rejects.toMatchObject({code:"memory_grant_required"});
  }finally{f.store.close();}
});

test("too many related values cannot be resolved by date or row order",async()=>{
  const f=companionFixture();
  try {
    const add=(i:number)=>value(f,"claim"+i,"class rule "+String.fromCharCode(97+i),why,2+i%15);
    for(let i=0;i<3;i++)add(i);
    expect((await answer(f)).companion?.principles).toHaveLength(3);
    add(3);
    expect((await answer(f)).companion?.principles).toEqual([]);
    for(let i=4;i<25;i++)add(i);
    const overflow=await answer(f);
    expect(overflow.companion?.principles).toEqual([]);
    expect(overflow.companion?.grounding.window_full).toBe(true);
    expect(overflow.agent_context).not.toContain(why);
  }finally{f.store.close();}
});
