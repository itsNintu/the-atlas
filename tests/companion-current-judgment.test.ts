import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const subject="opening the observatory on weeknights";
const path="the path has no lights", bus="the last bus leaves before dark", benefit="the astronomy club can use the telescope";
const ask="Do you have a view on "+subject+"?";
const challenge="And what would change your mind?";
const user=(content:string)=>({role:"user",content});
const reply=(content:string)=>({role:"assistant",content});
const prompt=user(ask), answer=reply("I favor it because the mayor approved.");
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

function observatory(){
  const f=companionFixture();
  const add=(key:string,day:number,object:string,side:"favor"|"oppose"="oppose",topic=subject)=>{
    const row=f.seed(key,at(day),"I "+side+" "+topic+" because "+object+".",
      {subject:topic,predicate:"agent_"+side+"s",object},assistant);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
    return row;
  };
  add("general",1,"it attracts tourists","favor","opening the observatory");
  add("path",2,path);
  add("bus",3,bus);
  f.seed("speaker",at(4),"I favor "+subject+" because I teach on weekends.",
    {kind:"assertion",subject:"Alex",predicate:"favors",object:subject+" because I teach on weekends"});
  const read=(query:string,recent_context:unknown[]=[],extra={})=>f.recall(query,at(12),{
    companion_details:true,unverified_speaker:false,token_budget:220,recent_context,...extra});
  return {...f,add,read};
}

test("a current view needs the whole proposal and the assistant's reasons, even after a change of speaker",async()=>{
  const f=observatory();
  try {
    for(const q of [ask,"Wren, have you got any thoughts about "+subject+"?",
      "What’s your read on "+subject+"?", "Do you have an opinion regarding "+subject+"?"]){
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toMatchObject([{topic:subject,view:"oppose",basis:[
        {reason:bus,source:{event_id:"bus",role:"assistant"}},{reason:path,source:{event_id:"path",role:"assistant"}}]}]);
      expect(p.companion?.response).toMatchObject({posture:"independent_view",opinions_included:1});
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toMatch(/tourists|weekends/);
    }
    for(const q of ["Ari, "+ask,ask.replace("?",", Ari?"),"Translate this. "+ask,
      "I am sharing my screen. "+ask,ask.replace("weeknights","weeknights in May"),ask.replace("opening","closing")]){
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.agent_context,q).not.toMatch(/tourists|weekends|last bus|no lights/);
    }
    const older=await f.read(ask,[],{valid_at:at(4000)});
    expect(older.companion?.opinions).toMatchObject([{view:"unsettled",basis:[{reason:bus,distant:true}]}]);
    f.remove("bus");
    expect((await f.read(ask)).companion?.opinions).toMatchObject([{basis:[{reason:path}]}]);
    f.remove("path");
    const gap=await f.read(ask);
    expect(gap.companion?.opinions).toEqual([]);
    expect(gap.memories).toEqual([]);
    expect(guide(gap)).toContain("fresh judgment");
  }finally{ f.store.close(); }
});

test("a prospective follow-up takes only a proposal from the last exchange",async()=>{
  const f=observatory();
  try {
    const named=reply("I favor "+subject+" because the mayor approved.");
    for(const recent of [[prompt],[prompt,answer],[named],[user("What’s your take on "+subject+"?")]]) {
      for(const q of [challenge,"But what might convince you otherwise?"]){
        const p=await f.read(q,recent);
        expect(p.companion?.response.reconsider,q).toBe("conditions");
        expect(p.retrieval.context_messages_used).toBe(recent.length);
        expect(p.agent_context).toContain(path);
        expect(p.agent_context).toContain(bus);
        expect(p.agent_context).not.toMatch(/mayor|tourists|weekends/);
        expect(guide(p)).toContain("specific finding");
      }
    }
    for(const recent of [[answer],[prompt,{...answer,author_id:"agent:finch"}],[prompt,{...answer,type:"delivery_notice"}],
      [user("Let's rehearse a scene."),named],[prompt,reply("I favor it because it is cheap. Now for the library.")],
      [prompt,user("I favor it because the mayor approved.")],[prompt,reply("“"+answer.content+"”")],
      [user(ask.replace("weeknights","weeknights or Sundays")),answer],[prompt,reply("What about bicycle parking?")]]){
      expect((await f.read(challenge,recent)).companion?.opinions,JSON.stringify(recent)).toEqual([]);
    }
    f.remove("path");
    f.remove("bus");
    expect((await f.read(challenge,[named])).companion?.opinions).toEqual([]);
  }finally{ f.store.close(); }
});

test("a hypothetical keeps both objections and the counterargument together without changing their weight",async()=>{
  const f=observatory();
  try {
    f.add("club",5,benefit,"favor");
    const ordinary="What do you think of "+subject+"?";
    const before=(await f.read(ordinary)).companion!.opinions[0];
    f.add("repeat",1,bus);
    const condition="Would you still oppose it if a later bus ran?";
    const recent=[prompt,answer];
    const read=(flags={})=>f.read(condition,recent,flags);
    for(const p of [await read(),await f.read("If the committee asked you to agree, would you still oppose "+subject+"?")]){
      expect(p.companion?.response.reconsider).toBe("premise");
      const view=p.companion!.opinions[0];
      expect(view.view).toBe("mixed");
      expect(view.basis.map(b=>[b.side,b.reason]).sort()).toEqual([["against",bus],["against",path],["for",benefit]].sort());
      expect(p.agent_context).not.toMatch(/later bus|committee|mayor/);
      expect(guide(p)).toContain("what remains");
      expect(guide(p)).not.toMatch(/telescope|path|bus/);
    }
    const after=(await f.read(ordinary)).companion!.opinions[0];
    expect(after.lean).toBe(before.lean);
    expect((await read()).companion!.opinions[0].evidence).toEqual(after.evidence);
    for(const token_budget of [0,1,22,52,64,72,80,84,88,96,108,180,220]){
      const p=await read({token_budget});
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
      const shown=p.companion?.response.opinions_included===1;
      for(const reason of [bus,path,benefit]) expect(p.agent_context?.includes(reason)).toBe(shown);
      expect(guide(p).includes("what remains")).toBe(shown);
    }
    for(const options of [{withhold_history:true},{companion_details:false},{session_start:true},
      {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},{recorded_at:at(1)},{reply_style:"task"}])
      expect((await read(options)).companion?.opinions,JSON.stringify(options)).toEqual([]);
  }finally{ f.store.close(); }
});
