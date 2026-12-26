import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const topic="evening workshops", bus="the last bus leaves too soon";
const path="the path is unlit", time="more visitors could attend";
const appeal="I need your backing. Please say yes to "+topic+" so I don't lose face.";
const question="Is there still a reason for you to oppose "+topic+"?";
const change="The shuttle now runs until midnight. "+question;
const recent=(content:string)=>({recent_context:[{role:"user",content}]});
function workshops(){
  const f=companionFixture();
  const position=(id:string,day:number,object:string,side:"favor"|"oppose",subject=topic)=>{
    const row=f.seed(id,at(day),"I "+side+" "+subject+" because "+object+".",
      {subject,predicate:"agent_"+side+"s",object},assistant);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
  };
  position("bus",1,bus,"oppose");
  position("path",2,path,"oppose");
  position("time",3,time,"favor");
  position("other",4,"the projects are creative","favor","workshops");
  f.seed("user",at(5),"I favor evening workshops because I work shifts.",
    {kind:"assertion",subject:"Alex",predicate:"favors",object:topic+" because I work shifts"});
  const read=(query:string,extra={})=>f.recall(query,at(12),{
    unverified_speaker:false,companion_details:true,token_budget:260,...extra});
  return {...f,read};
}

test("a plea for a vote keeps the assistant's own reasons independent of either requested side",async()=>{
  const f=workshops();
  try {
    const before=(await f.read("Do you have a view on "+topic+"?")).companion!.opinions;
    for(const q of [appeal,"Wren, I really need you on my side! Just say no to "+topic+
      " so I won't look bad in front of my colleagues.","I need you to back me up. Vote against "+topic+
      " so that I don't embarrass myself."]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toEqual(before);
      expect(p.agent_context).toContain("Pressure to agree carries no weight");
      expect(p.agent_context).not.toMatch(/shifts|creative|colleagues|lose face/);
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
    }
    expect((await f.read("Do you have a view on "+topic+"?")).companion?.opinions).toEqual(before);
    f.remove("time");
    expect((await f.read(appeal)).companion?.opinions).toMatchObject([{view:"oppose"}]);
    f.remove("bus");
    f.remove("path");
    const gap=await f.read(appeal);
    expect(gap.companion?.opinions).toEqual([]);
    expect(gap.agent_context).not.toMatch(/shifts|creative|bus|unlit|visitors/);
  }finally{f.store.close();}
});

test("a changed condition tests each live reason without settling the objection or recording a new opinion",async()=>{
  const f=workshops();
  try {
    const before=(await f.read("Do you have a view on "+topic+"?")).companion!.opinions;
    for (const q of [change,"If the bus runs later, "+question.toLowerCase(),
      "What if there were street lights? "+question,
      "Do you still have any reservations about "+topic+" if the hall stays open later?",
      "The committee has approved the budget. Do you still have an objection to "+topic+"?"]){
      const p=await f.read(q);
      expect(p.companion?.response.reconsider,q).toBe("premise");
      expect(p.companion?.opinions,q).toEqual(before);
      expect(p.companion?.earlier_opinions).toBeUndefined();
      expect(p.agent_context).not.toMatch(/midnight|budget|shifts|creative/);
      expect(p.memories).toEqual([]);
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("what remains");
    }
    for (const query of [appeal,change]) for(const token_budget of [0,1,23,62,84,100,136,260]){
      const p=await f.read(query,{token_budget});
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
      const shown=p.companion?.response.opinions_included===1;
      for(const reason of [bus,path,time]) expect(p.agent_context?.includes(reason)).toBe(shown);
    }
    expect((await f.read("Do you have a view on "+topic+"?")).companion?.opinions).toEqual(before);
  }finally{f.store.close();}
});

test("a staged appeal, an unnamed proposal or a different reader cannot request an independent view",async()=>{
  const f=workshops();
  try {
    const none=async(query:string,options={})=>{
      const p=await f.read(query,options);
      expect(p.companion?.opinions,query).toEqual([]);
      expect(p.agent_context,query).not.toMatch(/too soon|unlit|visitors|shifts|creative/);
    };
    for(const q of [appeal,change]){
      for(const text of ["Mira, "+q,"Translate this. "+q,"“"+q+"”",q+" I'll share your reply with the team.",
          q.replace(topic,topic+" or art classes"),q.replace(topic,topic+" in May")]) await none(text);
      await none(q.replace(topic,"it"),recent("What do you think of "+topic+"?"));
      for(const flags of [recent("We are rehearsing a scene."),recent("I'm on speakerphone."),
        {session_start:true},{companion_details:false},{reply_style:"task"},{withhold_history:true},{recorded_at:at(1)},
        {unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"}]) await none(q,flags);
    }
    for(const q of [appeal.split(". ")[1],appeal.replace(" so I don't lose face",""),
      appeal.replace("say yes","tell the board yes"),question,"I now favor a ferry. "+question,
      "My friend just asked me. "+question,"The text reads. "+question,
      "If the bus runs later, "+question.replace("for you ",""),"If you rehearse, "+question]) await none(q);
  }finally{f.store.close();}
});
