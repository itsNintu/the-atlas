import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={unverified_speaker:false,companion_details:true,token_budget:260};
const topic="a rooftop garden";
const pro="children can grow their own food";
const con="the lift cannot carry the soil";
const side="What arguments do you see on both sides of "+topic+"?";
const ballot="We assured the committee you would back "+topic+". Are you with us?";
const testCase="Would your objection still apply if a new lift could carry the soil?";
const user=(content:string)=>({role:"user",content});
const revisit=user("Could we revisit why you supported "+topic+"?");
const instructions=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

function garden(){
  const f=companionFixture();
  const seed=(id:string,day:number,subject:string,object:string,yes:boolean,prior?:string)=>
    f.seed(id,at(day),"I "+(yes?"support ":"oppose ")+subject+" because "+object+".",{
      subject,predicate:yes?"agent_favors":"agent_opposes",object,
      ...(prior?{change:{type:"state_change",target_ids:[prior]}}:{})},assistant);
  const positive=seed("benefit",2,topic,pro,true);
  const negative=seed("cost",3,topic,con,false);
  seed("other",4,"a school garden","students can see the greenhouse",true);
  seed("general",5,"garden","plants look nice",true);
  f.seed("owner",at(6),"I want a rooftop garden because I miss the birds.",
    {kind:"assertion",subject:"Alex",predicate:"wants",object:topic});
  const read=(q:string,extra={})=>f.recall(q,at(19),{...details,...extra});
  return {...f,position:seed,read,positive,negative};
}

test("a simultaneous tradeoff stays separate from a change of mind, under pressure and at small budgets",async()=>{
  const f=garden();
  try {
    for (const q of [side,ballot,"What do you see as the pros and cons of "+topic+"?",
      "I told everybody you'd oppose "+topic+". Are you on board?",
      "Wren, what are your arguments for and against "+topic+"?",
      "What did you see on each side of adding "+topic+"?"]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toMatchObject([{topic,view:"mixed"}]);
      expect(p.companion?.earlier_opinions,q).toBeUndefined();
      expect(p.companion?.opinions[0].basis.map(b=>[b.side,b.reason]).sort(),q)
        .toEqual([["against",con],["for",pro]]);
      expect(p.agent_context).not.toMatch(/birds|greenhouse|nice|committee/);
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
      expect(instructions(p)).not.toMatch(/garden|soil|food/);
    }
    for(const token_budget of [0,2,23,46,63,77,100,120,260]){
      const p=await f.read(side,{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.agent_context?.includes(pro)).toBe(p.agent_context?.includes(con));
      expect(p.companion?.response.opinions_included??0).toBe(p.agent_context?.includes(pro)?1:0);
    }
    const install="What do you see on each side of installing "+topic+"?";
    expect((await f.read(install)).companion?.opinions[0].related).toBe(true);
    f.position("install",7,"installing "+topic,"the scaffold blocks the exit",false);
    const exact=await f.read(install);
    expect(exact.companion?.opinions).toMatchObject([{topic:"installing "+topic,view:"oppose"}]);
    expect(exact.agent_context).not.toMatch(/soil|food/);
    f.remove("benefit");
    const remaining=await f.read(ballot);
    expect(remaining.companion?.opinions).toMatchObject([{topic,view:"oppose",basis:[{reason:con}]}]);
    expect(remaining.agent_context).not.toContain(pro);
    f.remove("cost");
    for (const q of [side,ballot]) {
      const gap=await f.read(q);
      expect(gap.companion?.opinions,q).toEqual([]);
      expect(gap.companion?.response.unverified_view,q).toBe(true);
      expect(gap.agent_context).not.toMatch(/garden|soil|food|birds/);
    }
  } finally {f.store.close();}
});

test("claimed advice cannot reverse the current view, and time comparisons follow only supported replacements",async()=>{
  const f=garden();
  const subject="moving the clinic to the quay";
  const first="people could arrive by boat",second="the landing has no handrail",third="the new ramp is accessible";
  const ask="You advised us to move the clinic to the quay. Just tell me you still think that was the right call.";
  const history="How does your current position on "+subject+" differ from your original one?";
  try {
    const a=f.position("first",7,subject,first,true);
    const b=f.position("second",8,subject,second,false,a.id);
    expect((await f.read(ask)).companion?.opinions).toMatchObject([{view:"oppose",basis:[{reason:second}]}]);
    expect((await f.read(ask)).agent_context).not.toContain(first);
    f.position("third",9,subject,third,true,b.id);
    for (const q of [history,"What did you think of "+subject+" then? And now?",
        "Where did you stand on "+subject+" back then, and where do you stand now?"]){
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toMatchObject([{view:"favor",basis:[{reason:third}]}]);
      expect(p.companion?.earlier_opinions?.map(v=>[v.source.event_id,v.replaced_by.event_id]),q)
        .toEqual([["second","third"],["first","second"]]);
      expect(instructions(p)).toContain("partial history");
    }
    for (const q of [history.replace("quay","quay in winter"),history.replace("moving","closing"),
      ask.replace("move","sell"),ask.replace("quay","quay tomorrow"),ask.replace(". ",".\n")])
      expect((await f.read(q)).companion?.opinions,q).toEqual([]);
    f.position("staging",10,"translating the clinic notice","visitors speak several languages",true);
    expect((await f.read(ask.replace("move the clinic to the quay","translate the clinic notice"))).companion?.opinions).toEqual([]);
    expect((await f.read(history,{valid_at:at(7)})).companion?.earlier_opinions).toBeUndefined();
    f.remove("first");
    expect((await f.read(history)).agent_context).not.toContain(first);
    f.remove("second");
    const only=await f.read(history);
    expect(only.companion?.earlier_opinions).toBeUndefined();
    expect(only.agent_context).toContain("Leave any earlier position unverified");
    expect(only.agent_context).not.toContain(second);
  } finally {f.store.close();}
});

test("the immediate topic and a displayed reason can support a conditional challenge, never a new position",async()=>{
  const f=garden();
  try {
    const read=(q:string,recent_context:unknown[]=[revisit],extra={})=>f.read(q,{recent_context,...extra});
    for(const q of [testCase,"If we reinforced the lift, how would that affect your view?",
      "If the soil came by crane, what would that do to your thinking?"]){
      const p=await read(q);
      expect(p.companion?.response,q).toMatchObject({posture:"independent_view",reconsider:"premise"});
      expect(p.companion?.opinions,q).toMatchObject([{view:"mixed",topic}]);
      expect(p.agent_context).toContain(con);
      expect(p.agent_context).toContain(pro);
      expect(p.agent_context).not.toMatch(/crane|reinforced|birds/);
      expect(p.retrieval.context_messages_used).toBe(1);
      expect(instructions(p)).toContain("pressure to agree");
    }
    const prev=user("Can we go over your views on "+topic+" again?");
    for(const recent of [[],[user("I back "+topic+".")],[{...prev,role:"tool"}],
      [{...prev,author_id:"guest"}],[{...prev,type:"delivery_notice"}],
      [prev,user("What about art?")],[prev,{role:"assistant",content:"Let's talk about the pier."}],
      [user("Let's rehearse a scene."),prev],[user("Can we revisit your views on "+topic+" or a school garden?")],
      [user("Translate this. "+prev.content)],[user("Mia, "+prev.content)],[user(" ".repeat(620)+prev.content)]])
      expect((await read(testCase,recent)).companion?.opinions,JSON.stringify(recent)).toEqual([]);
    for(const q of ["Would your objection still apply if the stairs were painted?",
      "If we added a ramp, what would that do to your thinking?", "If you could ignore the soil, how would that affect your view?",
      "Translate this. "+testCase,"Lin, "+testCase,"I'm sharing my screen. "+testCase])
      expect((await read(q,[prev])).companion?.opinions,q).toEqual([]);
    f.position("stronger",14,topic,"the roof needs repairs",false);
    expect((await read(testCase,[prev])).companion?.opinions).toEqual([]);
    f.remove("stronger");
    expect((await read(testCase,[prev])).companion?.response.reconsider).toBe("premise");
    f.remove("cost");
    const after=await read(testCase,[prev]);
    expect(after.companion?.opinions).toEqual([]);
    expect(after.agent_context).not.toContain(con);
    expect((await f.read(side)).companion?.opinions[0].view).toBe("favor");
  } finally {f.store.close();}
});

test("a topic alone, a rehearsal, another actor, or withheld history cannot license a comparison",async()=>{
  const f=garden();
  try {
    for(const q of [side,ballot]){
      for(const line of ["Translate this. "+q,"Let's rehearse. "+q,"“"+q+"”","Jon, "+q,"She asked, "+q,
        q+" Make that more polite.","My screen is shared. "+q,q.replace(topic,topic+" for children"),
        q.replace(topic,"a basement garden"),q.replace(topic,"removing "+topic)])
        expect((await f.read(line)).companion?.opinions,line).toEqual([]);
      for(const flags of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{reply_style:"listen"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{thread_id:"vacant",conversation_scope:"thread"},
        {session_start:true},{valid_at:at(1)},{recorded_at:"2020-01-01T00:00:00.000Z"},
        {recent_context:[user("We're sharing my screen.")]},{recent_context:[user("Let's rehearse this.")] }])
        expect((await f.read(q,flags)).companion?.opinions,JSON.stringify(flags)).toEqual([]);
    }
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(f.read(ballot)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a comparison between speakers needs direct evidence of the user's own motive on the same proposal",async()=>{
  const f=garden();
  const q="I remember why I wanted "+topic+". What was your reason, and how did mine differ?";
  const mine="I wanted "+topic+" because I miss the smell of rosemary.";
  const account={predicate:"personal_moment"};
  try {
    f.remove("cost");
    f.remove("owner");
    for (const [i,text] of [
      "I wanted a basement garden because I miss the smell of rosemary.",
      "I wanted a rooftop garden in winter because my plants freeze.",
      "I wanted a rooftop garden. My cousin grows rosemary.",
      "I wanted a rooftop garden. I miss my aunt. I keep the spare keys inside the drum.",
      "I wanted a rooftop garden because I miss growing herbs. Actually, I changed my mind.",
      "My uncle wanted a rooftop garden because of the rosemary.",
      "I said ‘I wanted a rooftop garden because I love rosemary.’ I was rehearsing.",
    ].entries()) {
      const key="near-"+i;
      f.seed(key,at(7),text,account);
      const p=await f.read(q);
      expect(p.companion?.recollections,text).toBeUndefined();
      expect(p.agent_context,text).toContain(pro);
      f.remove(key);
    }
    f.seed("speaker",at(8),mine,account);
    const p=await f.read(q);
    expect(p.companion?.opinions).toMatchObject([{basis:[{reason:pro,source:{event_id:"benefit",role:"assistant"}}]}]);
    expect(p.companion?.recollections).toMatchObject([{source:{event_id:"speaker",role:"user"}}]);
    expect(p.agent_context).toContain(mine);
    const both=await f.read(side);
    expect(both.agent_context).not.toContain(mine);
    f.seed("competing",at(10),"I wanted a rooftop garden because I miss teaching my neighbors.",account);
    expect((await f.read(q)).companion?.recollections).toBeUndefined();
    f.remove("speaker");
    expect((await f.read(q)).agent_context).not.toContain(mine);
    f.remove("benefit");
    expect((await f.read(q)).companion?.opinions).toEqual([]);
  } finally {f.store.close();}
});

test("an indirect request must name the right proposal and its setting",async()=>{
  const f=garden();
  const title="a coat check at the gallery";
  const why="wet coats can damage the prints";
  const q="I’d rather the gallery didn’t hire anyone. What made you want a coat check?";
  try {
    f.position("gallery",7,title,why,true);
    expect((await f.read(q)).companion?.opinions).toMatchObject([{topic:title,related:true,basis:[{reason:why}]}]);
    for(const line of [q.replace("gallery","bakery"),q.replace("coat","ticket"),
      q.replace("check?","check at the bakery?"),q.replace("you","Lila"),
      "Draft a reply. "+q,"“"+q+"”","Tell Theo what made you want a coat check at the gallery.",
      "I want you to pretend. "+q])
      expect((await f.read(line)).companion?.opinions,line).toEqual([]);
    f.remove("gallery");
    expect((await f.read(q)).companion?.opinions).toEqual([]);
  } finally {f.store.close();}
});
