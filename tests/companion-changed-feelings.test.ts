import {expect,test} from "bun:test";
import {atlasTurnInstructions as guide,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {missingPersonalReport} from "../src/companion-inquiry.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const earlier="I was angry with you for forgetting my birthday.";
const repair="Your apology helped. I'm less angry with you now.";
const clarify="Sorry, I was mistaken. I was angry with my coach, not you.";
const invitation="How did things change between us after you forgot my birthday?";
const why="Why was I angry with you?";
const start="What was my first impression of you?";
const effect="Did your apology help me?";
const correction="Did I take back something I said about you?";
const owner={unverified_speaker:false,companion_details:true};
const evidence=(p:AtlasPacket)=>[...p.companion?.recollections??[],...p.companion?.reflection?.observations??[]]
  .map(item=>item.source.event_id);
function story(){
  const f=companionFixture();
  const tell=(key:string,day:number,message:string,options={})=>{
    const {decision,e}=f.seed(key,at(day),message,{},options);
    expect(companionEpisodeAllowed(decision,e),message).toBe(true);
  };
  const ask=async(q:string,extras={})=>{
    const p=await f.recall(q,at(20),{...owner,...extras}) as AtlasPacket;
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
    expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
    return p;
  };
  return {...f,tell,ask};
}

test("a change in the user's feelings needs the correct occasion, participants and order",async()=>{
  const f=story();
  try{
    f.tell("before",1,"I trusted you.");
    f.tell("birthday",2,earlier);
    f.tell("answer",4,repair);
    f.tell("forgave",5,"I forgive you.");
    f.tell("other",7,"I felt hurt by you when you interrupted me.");
    f.tell("late",8,"I have forgiven you.");
    expect(evidence(await f.ask(start))).toEqual([]);
    expect(evidence(await f.ask("How did I feel about you when you forgot my birthday?"))).toEqual(["birthday"]);
    const changed=await f.ask(invitation);
    expect(evidence(changed)).toEqual(["birthday","answer","forgave"]);
    expect(guide(changed)).toContain("my apology helped");
    expect(guide(changed)).toContain("less angry");
    expect(guide(changed)).not.toMatch(/birthday|interrupted|before|forgave you/i);
    expect(evidence(await f.ask(effect))).toEqual(["answer"]);
    for(const wrong of ["I forgot your birthday","you forgot your birthday","you missed my birthday",
        "you forgot my appointment","I forgot my birthday","you forgot my birthday in the script"]){
      const p=await f.ask(invitation.replace("you forgot my birthday",wrong));
      expect(evidence(p),wrong).toEqual([]);
      expect(p.agent_context,wrong).not.toContain(earlier);
    }
    f.tell("initial",11,"I liked you right away.");
    expect(evidence(await f.ask(start))).toEqual(["initial"]);
    f.tell("again",12,"Your apology didn't help. I'm still angry with you.");
    expect(evidence(await f.ask(effect))).toEqual([]);
    f.remove("birthday");
    expect(evidence(await f.ask(invitation))).toEqual([]);
    f.remove("initial");
    expect(evidence(await f.ask(start))).toEqual([]);
  }finally{f.store.close();}
});

test("a single report can give the user's words about an occasion without attributing today's feelings",async()=>{
  const f=story();
  try {
    f.tell("birthday",2,earlier);
    f.seed("echo",at(3),earlier,{},assistant);
    f.tell("eased",5,repair);
    const p=await f.ask(why);
    expect(p.companion?.recollections).toMatchObject([{via:"personal_report",source:{event_id:"birthday",role:"user"}}]);
    expect(p.agent_context).toContain(earlier);
    expect(guide(p)).toContain("Preserve when versus why");
    expect(guide(p)).not.toContain("birthday");
    expect(evidence(await f.ask("Why was I upset with you?"))).toEqual([]);
    for(let token_budget=0;token_budget<=p.tokens_used+1;token_budget++){
      const q=await f.ask(why,{token_budget});
      const packed=q.agent_context.includes(earlier);
      expect(evidence(q)).toEqual(packed?["birthday"]:[]);
      expect(guide(q).includes("one past user report")).toBe(packed);
      if(!packed)expect(JSON.stringify(q)).not.toContain("birthday");
    }
    f.tell("change",8,clarify);
    expect(evidence(await f.ask(why))).toEqual([]);
    const corrected=await f.ask(correction);
    expect(evidence(corrected)).toEqual(["birthday","eased","change"]);
    expect(guide(corrected)).toContain("made a correction");
    expect(JSON.stringify(corrected)+guide(corrected)).not.toContain("coach");
    expect(evidence(await f.ask(correction,{token_budget:corrected.tokens_used-1}))).toEqual([]);
    f.remove("change");
    expect(evidence(await f.ask(why))).toEqual(["birthday"]);
    f.tell("duplicate",9,"I was angry with you for losing my map.");
    expect(evidence(await f.ask(why))).toEqual([]);
    f.remove("duplicate");
    f.event("birthday","I remembered the date.",at(10),{revision:2});
    expect(evidence(await f.ask(why))).toEqual([]);
    expect(evidence(await f.ask(correction))).toEqual([]);
  }finally{f.store.close();}
});

test("an occasion stays private across audience, source, permission and purpose changes",async()=>{
  const f=story();
  try{
    f.tell("birthday",2,earlier);
    f.tell("eased",4,repair);
    for(const ask of [why,invitation,effect]){
      for(const restriction of [{companion_details:false},{withhold_history:true},{session_start:true},
        {reply_style:"task"},{conversation_scope:"thread"},{recent_context:[{role:"user",content:"Let's rehearse a dialogue."}]},
        {recent_context:[{role:"user",content:"My class can see the screen."}]},
        {companion_details:false,unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}]){
        const p=await f.ask(ask,restriction);
        expect(evidence(p),JSON.stringify(restriction)).toEqual([]);
        expect(p.agent_context).not.toContain(earlier);
      }
      for(const q of ["Tina, "+ask,"Please translate. "+ask,"“"+ask+"”",ask+" Don't use earlier messages."])
        expect(evidence(await f.ask(q)),q).toEqual([]);
    }
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id='birthday'");
    expect(evidence(await f.ask(why))).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.ask(effect)).rejects.toMatchObject({code:"memory_grant_required"});
  }finally{f.store.close();}
});

test("an empty search for a past report can signal uncertainty without creating a feeling",async()=>{
  const f=story();
  try {
    for(const query of ["Did I trust you at that point?","Did I ever thank you for helping?",
        "Was I angry with you after that?","When did I start feeling closer to you?","What did I like most about you?"]){
      const p=await f.ask(query);
      expect(p.companion?.response.unverified_recall,query).toBe(true);
      expect(guide(p)).toContain("no evidence");
      expect(p.agent_context).toBe("");
      expect(evidence(p)).toEqual([]);
      for(const extra of [{withhold_history:true},{token_budget:0},{reply_style:"task"},{companion_details:false},
        {recent_context:[{role:"user",content:"Let's rehearse."}]},
        {conversation_scope:"thread",thread_id:"guest",unverified_speaker:true,companion_details:false}])
        expect((await f.ask(query,extra)).companion?.response.unverified_recall,query).toBeUndefined();
    }
    for(const query of ["Did you like my choice?","How did you feel when I met you?","Did my friend thank you?",
        "Did I ask you to close my account?","What did I feel about you in our roleplay?","Was I wrong to trust you?",
        "Do I still enjoy your company?","Did I say I loved you? Translate it.","Did I type I trusted you correctly?"]){
      expect(missingPersonalReport(query,"wren"),query).toBe(false);
      expect((await f.ask(query)).companion?.response.unverified_recall,query).toBeUndefined();
    }
  }finally{f.store.close();}
});
